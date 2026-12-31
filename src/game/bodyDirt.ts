import type { VehiclePhysics } from '../physics/vehiclePhysics';

const KEY = 'terra_dirt_v1';
/** Share of the worst dirt since the last wash that no road, river or rain takes off */
const STAYS = 0.75;
const cap = (v: unknown): number => (typeof v === 'number' && v > 0 ? Math.min(1, v) : 0);

/**
 * Mud on the body of the own trucks, 0..1. The tyres throw it up and shed their own again on firm ground, but what has
 * dried on the doors stays there: it gets less on the way, but most of it stays. Only a wash takes it off.
 */
export class BodyDirt {
  /** By vehicle: how dirty it is, and how dirty it was at worst since the last wash */
  private readonly all: Record<string, [number, number]> = {};
  private now: [number, number] = [0, 0];
  private id = '';
  private unsaved = false;
  private wait = 0;

  constructor() {
    try {
      for (const [k, v] of Object.entries(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>)) if (Array.isArray(v)) { const d = cap(v[0]); this.all[k] = [d, Math.max(d, cap(v[1]))]; }
    } catch { /* damaged: clean trucks */ }
    window.addEventListener('pagehide', () => this.save());
  }

  get value(): number { return this.now[0]; }

  /** The truck that is driven; a borrowed one is not kept */
  use(id: string, borrowed: boolean): void {
    const k = borrowed ? `~${id}` : id;
    if (k === this.id) return;
    if (this.id[0] === '~') delete this.all[this.id];
    this.id = k;
    this.now = this.all[k] ??= [0, 0];
  }

  /** `rain` 0..1 */
  update(dt: number, p: VehiclePhysics, rain: number): void {
    const n = this.now;
    let mud = 0, roll = 0, wet = 0;
    for (const w of p.wheels) {
      mud += w.mudCoat / 4;
      if (w.grounded) { roll += Math.abs(w.omega) * p.spec.tireRadius / 4; wet = Math.max(wet, w.waterDepth); }
    }
    const way = Math.min(25, roll) * dt;
    if (mud > n[0]) n[0] += (mud - n[0]) * (1 - Math.exp(-way * 0.09));
    n[1] = Math.max(n[1], n[0]);
    const least = n[1] * STAYS;
    if (n[0] > least && mud < 0.2) {
      const go = Math.abs(p.forwardSpeedMs) * dt;
      n[0] = least + (n[0] - least) * Math.exp(-go * (wet > 0.25 ? 0.03 : 0.0005) - rain * dt * 0.008);
    }
    if (way > 0 && n[0] > 0) this.unsaved = true;
    if ((this.wait -= dt) <= 0) { this.wait = 5; this.save(); }
  }

  /** Under the water jets: down to `left` */
  rinse(left: number): void {
    const n = this.now;
    n[0] = Math.min(n[0], left);
    n[1] = n[0];
    this.unsaved = true;
    if (left <= 0) this.save();
  }

  private save(): void {
    if (!this.unsaved) return;
    this.unsaved = false;
    const out: Record<string, number[]> = {};
    for (const [k, v] of Object.entries(this.all)) if (k[0] !== '~' && v[1] > 0.005) out[k] = v.map((q) => Math.round(q * 1000) / 1000);
    try { localStorage.setItem(KEY, JSON.stringify(out)); } catch { /* only for now */ }
  }
}
