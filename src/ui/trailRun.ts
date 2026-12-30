import type { TrailCourse, TrailSection } from '../world/trailCourse';

export interface TrailRival { name: string; color: string; s: number; time: number; done: boolean }
type Phase = 'free' | 'ready' | 'run' | 'done';

const LEVELS = ['', 'EĞLENCE', 'ORTA', 'ZOR', 'ÇOK ZOR'], COLORS = ['', '#4ade80', '#facc15', '#fb923c', '#f87171'];
export const clock = (t: number): string => { const m = Math.floor(t / 60); return `${m}:${(t - m * 60).toFixed(1).padStart(4, '0')}`; };

/** Timing, gates and standings on the forest course. */
export class TrailRun {
  onFinish: ((time: number, record: boolean) => void) | null = null;
  private phase: Phase = 'free';
  private time = 0;
  private gate = 0;
  private splits: number[] = [];
  private s = 0;
  private section: TrailSection | null = null;
  private uiTimer = 0;
  private missed = 0;
  private readonly gates: number[];
  private readonly root: HTMLDivElement;
  private readonly el: Record<'name' | 'level' | 'tip' | 'time' | 'best' | 'bar' | 'rivals', HTMLElement>;

  constructor(readonly trail: TrailCourse, private readonly say: (msg: string, level: 'warn' | 'danger' | 'success', ms: number) => void) {
    this.gates = [...trail.sections.slice(1).map((q) => q.from), trail.length - 12];
    this.root = document.createElement('div');
    this.root.className = 'trail-panel hidden';
    this.root.innerHTML = '<div class="tr-top"><b data-k="name"></b><span data-k="level"></span></div><div class="tr-tip" data-k="tip"></div><div class="tr-bar"><i data-k="bar"></i></div><div class="tr-time"><strong data-k="time"></strong><span data-k="best"></span></div><div class="tr-rivals" data-k="rivals"></div>';
    const get = (k: string): HTMLElement => this.root.querySelector(`[data-k="${k}"]`)!;
    this.el = { name: get('name'), level: get('level'), tip: get('tip'), time: get('time'), best: get('best'), bar: get('bar'), rivals: get('rivals') };
    (document.getElementById('hud') ?? document.body).appendChild(this.root);
  }

  show(on: boolean): void { this.root.classList.toggle('hidden', !on); }

  get finished(): boolean { return this.phase === 'done'; }
  /** Seconds of the running lap, null while none is running */
  get running(): number | null { return this.phase === 'run' ? this.time : null; }

  dispose(): void { this.root.remove(); }

  /** Called when the truck was put somewhere: only the start line begins a timed run. */
  placed(spawnId: string): void {
    this.phase = spawnId === 'kamp' ? 'ready' : 'free';
    this.time = 0;
    this.gate = 0;
    this.splits = [];
    this.missed = 0;
  }

  private key(vehicle: string): string { return this.trail.mapId === 'orman_parkuru' ? `offroad.trail.v2.${vehicle}` : `offroad.trail.${this.trail.mapId}.v1.${vehicle}`; }
  private best(vehicle: string): { total: number; splits: number[] } | null {
    try { const b = JSON.parse(localStorage.getItem(this.key(vehicle)) ?? 'null'); return b && Number.isFinite(b.total) && Array.isArray(b.splits) ? b : null; } catch { return null; }
  }

  /** What the others in the room get to see: metres done, seconds, finished or not */
  report(): [number, number, number] { return [Math.round(this.s), Math.round(this.time * 10) / 10, this.phase === 'done' ? 1 : 0]; }

  update(dt: number, x: number, z: number, vehicle: string, rivals: () => TrailRival[], uiDt = dt): void {
    const f = this.trail.fix(x, z);
    if (f) {
      if (this.phase === 'ready' && f.s > 14 && f.s < 120) {
        this.phase = 'run';
        this.say('🏁 Süre başladı! Kapıları sırayla geç.', 'success', 2600);
      }
      if (this.phase !== 'run' || Math.abs(f.s - this.s) < 160) this.s = f.s;
      const q = this.trail.sectionAt(f.s);
      if (q !== this.section) {
        this.section = q;
        this.el.name.textContent = q.name;
        this.el.level.textContent = LEVELS[q.level];
        this.el.level.style.color = COLORS[q.level];
        this.el.tip.textContent = q.tip;
      }
    }
    if (this.phase === 'run') {
      this.time += dt;
      const g = this.gates[this.gate];
      if (f && Math.abs(f.s - g) < 9 && f.d < 11) this.pass(vehicle);
      else if (f && f.s > g + 45 && this.time - this.missed > 6) {
        this.missed = this.time;
        this.say(`↩️ Bir kapıyı kaçırdın: "${this.trail.sections[this.gate + 1]?.name ?? 'Finiş'}" girişine dön.`, 'warn', 3500);
      }
    }
    this.uiTimer += uiDt;
    if (this.uiTimer < 0.1) return;
    this.uiTimer = 0;
    const b = this.best(vehicle);
    this.el.time.textContent = this.phase === 'free' ? 'Serbest sürüş' : this.phase === 'ready' ? 'Hazır' : clock(this.time);
    this.el.best.textContent = this.phase === 'free' ? 'Süre için kamptan başla' : b ? `En iyi ${clock(b.total)}` : 'Henüz derece yok';
    this.el.bar.style.width = `${Math.round((this.s / this.trail.length) * 1000) / 10}%`;
    const list = rivals();
    if (!list.length) { if (this.el.rivals.childElementCount) this.el.rivals.textContent = ''; return; }
    const me: TrailRival = { name: 'Sen', color: '#ffffff', s: this.s, time: this.time, done: this.phase === 'done' };
    const rows = [me, ...list].sort((a, c) => (a.done !== c.done ? (a.done ? -1 : 1) : a.done ? a.time - c.time : c.s - a.s)).slice(0, 8);
    this.el.rivals.replaceChildren(...rows.map((r, i) => {
      const d = document.createElement('div'), n = document.createElement('span'), v = document.createElement('span');
      n.textContent = `${i + 1}. ${r.name}`;
      n.style.color = r.color;
      v.textContent = r.done ? `🏁 ${clock(r.time)}` : `${(r.s / 1000).toFixed(1)} km`;
      if (r === me) d.className = 'me';
      d.append(n, v);
      return d;
    }));
  }

  private pass(vehicle: string): void {
    const b = this.best(vehicle), i = this.gate++;
    this.splits.push(this.time);
    const diff = b && b.splits[i] !== undefined ? this.time - b.splits[i] : null, gap = diff === null ? '' : ` (${diff > 0 ? '+' : '−'}${Math.abs(diff).toFixed(1)} sn)`;
    if (this.gate < this.gates.length) {
      const q = this.trail.sections[this.gate];
      this.say(`${q.level >= 3 ? '⚠️' : '✅'} ${q.name} • ${LEVELS[q.level]}${gap}`, q.level >= 4 ? 'danger' : 'success', 2600);
      return;
    }
    this.phase = 'done';
    const record = !b || this.time < b.total;
    if (record) try { localStorage.setItem(this.key(vehicle), JSON.stringify({ total: this.time, splits: this.splits })); } catch { /* private window: no record kept */ }
    this.say(`🏆 Finiş! ${clock(this.time)}${record ? ' • YENİ REKOR' : gap}`, 'success', 8000);
    this.onFinish?.(this.time, record);
  }
}
