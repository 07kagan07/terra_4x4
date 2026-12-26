import type { BakeSet, BakedSound } from './bake';
import { SR } from './dsp';

interface RawSound { sound: BakedSound; buffer: AudioBuffer | null }

/**
 * Bakes sounds in a Worker (works on plain http, unlike AudioWorklet) and hands out AudioBuffers.
 * Without workers it bakes on the main thread, one sound per timer tick.
 */
export class SoundBank {
  private readonly sounds = new Map<string, RawSound>();
  private readonly requested = new Set<BakeSet>();
  private readonly done = new Set<BakeSet>();
  private worker: Worker | null = null;
  private pending = 0;

  request(set: BakeSet): void {
    if (this.requested.has(set)) return;
    this.requested.add(set);
    this.pending++;
    if (!this.worker) {
      try {
        const w = new Worker(new URL('./bakeWorker.ts', import.meta.url), { type: 'module' });
        w.onmessage = (e: MessageEvent<BakedSound[] | BakeSet>) => {
          if (typeof e.data === 'string') this.finish(e.data);
          else this.store(e.data);
        };
        w.onerror = () => { w.terminate(); this.worker = null; this.fallback(); };
        this.worker = w;
      } catch {
        this.fallback();
        return;
      }
    }
    this.worker.postMessage(set);
  }

  ready(set: BakeSet): boolean {
    return this.done.has(set);
  }

  rpmOf(name: string): number {
    return this.sounds.get(name)?.sound.rpm ?? 1;
  }

  /** AudioBuffer for a sound, created on first use; null until baked. */
  get(ctx: BaseAudioContext, name: string): AudioBuffer | null {
    const s = this.sounds.get(name);
    if (!s) return null;
    if (!s.buffer) {
      const d = s.sound.data;
      s.buffer = ctx.createBuffer(d.length, d[0].length, SR);
      for (let c = 0; c < d.length; c++) s.buffer.copyToChannel(d[c] as Float32Array<ArrayBuffer>, c);
      s.sound.data = [];
    }
    return s.buffer;
  }

  private store(list: BakedSound[]): void {
    for (const s of list) if (!this.sounds.has(s.name)) this.sounds.set(s.name, { sound: s, buffer: null });
  }

  private finish(set: BakeSet): void {
    this.done.add(set);
    // An idle worker keeps its heap; let it go once nothing is queued.
    if (--this.pending === 0) { this.worker?.terminate(); this.worker = null; }
  }

  private fallback(): void {
    void import('./bake').then(({ bakeJobs }) => {
      const queue: Array<() => void> = [];
      for (const set of this.requested) {
        if (this.done.has(set)) continue;
        for (const job of bakeJobs(set)) queue.push(() => this.store(job()));
        queue.push(() => this.finish(set));
      }
      const tick = (): void => { const f = queue.shift(); if (f) { f(); setTimeout(tick, 15); } };
      tick();
    });
  }
}
