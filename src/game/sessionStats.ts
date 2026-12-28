import * as THREE from 'three';
import type { VehiclePhysics } from '../physics/vehiclePhysics';
import type { TruckCondition } from './condition';
import type { Jobs } from './jobs';

/** What is counted, in the order of the numbers that go over the net */
export const STATS = [
  { icon: '🔩', name: 'Kırılan aks', title: 'Aks düşmanı' },
  { icon: '🛞', name: 'Patlayan lastik', title: 'Lastik katili' },
  { icon: '🙃', name: 'Takla', title: 'Takla şampiyonu' },
  { icon: '💥', name: 'Sert çarpma', title: 'Önüne bakmayan' },
  { icon: '📦', name: 'Düşürülen yük', title: 'Sakar nakliyeci' },
  { icon: '🪝', name: 'Vinç', title: 'Vinç ustası' },
  { icon: '💼', name: 'Biten iş', title: 'En çalışkan' },
  { icon: '🛣️', name: 'Yol', title: 'Yol kurdu' }
] as const;
const AXLE = 0, FLAT = 1, ROLL = 2, CRASH = 3, LOST = 4, WINCH = 5, JOB = 6, METRES = 7;

export interface StatRow { id: number; name: string; color: string; n: number[] }

const bits = (v: number): number => { let n = 0; for (; v; v &= v - 1) n++; return n; };

/** Counts what happens to the own truck from the first start to the end of the session. */
export class SessionStats {
  own: number[] = STATS.map(() => 0);
  /** Everybody in the room, as the server last told */
  readonly rows = new Map<number, StatRow>();
  /** The own line among them */
  id = 0;
  private room: string | null = null;
  private broken = 0;
  private flats = 0;
  private winch = false;
  private lost = false;
  private jobs = 0;
  private over = 0;
  private armed = true;
  private crashWait = 0;
  private readonly was = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private sent = '';
  private sentAt = 0;

  constructor(private readonly send: (n: number[]) => void) {}

  /** Once per frame while driving, before the impact is cleared */
  update(dt: number, p: VehiclePhysics, c: TruckCondition, jobs: Jobs): void {
    const o = this.own;
    o[AXLE] += bits(p.axles.broken & ~this.broken);
    o[FLAT] += bits(c.flats & ~this.flats);
    this.broken = p.axles.broken;
    this.flats = c.flats;
    if (p.winch.active && !this.winch) o[WINCH]++;
    this.winch = p.winch.active;
    const lost = jobs.phase === 'lost' && jobs.active !== null;
    if (lost && !this.lost) o[LOST]++;
    this.lost = lost;
    o[JOB] += jobs.finished - this.jobs;
    this.jobs = jobs.finished;
    // On its side or roof for a moment; counts again only after it has stood on its wheels
    const up = this.up.set(0, 1, 0).applyQuaternion(p.quaternion).y;
    this.over = up < 0.3 ? this.over + dt : 0;
    if (up > 0.75) this.armed = true;
    if (this.over > 0.7 && this.armed) { o[ROLL]++; this.armed = false; }
    this.crashWait -= dt;
    if (p.impactSpeed > 4.5) {
      if (this.crashWait <= 0) o[CRASH]++;
      this.crashWait = 1.5;
    }
    // Set down somewhere else is not driven
    const d = this.was.distanceTo(p.position);
    if (d < 4 && p.velocity.lengthSq() > 0.04) o[METRES] += d;
    this.was.copy(p.position);
    this.tell();
  }

  /** Events go out at once, the distance every few seconds */
  private tell(): void {
    const t = performance.now(), key = this.own.slice(0, METRES).join();
    if (!this.id && !this.own.some((v) => v >= 1)) return;
    if (t - this.sentAt < (key === this.sent ? 5000 : 300)) return;
    this.sent = key;
    this.sentAt = t;
    this.send(this.own.map(Math.round));
  }

  /** `rows`: what the room has counted so far, `id`: the line this player had there before */
  join(room: string, rows: StatRow[], id: number): void {
    if (room !== this.room) this.clear();
    this.room = room;
    this.rows.clear();
    for (const r of rows) this.rows.set(r.id, r);
    this.id = id;
    const mine = this.rows.get(id);
    if (mine) this.own = this.own.map((v, i) => Math.max(v, mine.n[i] ?? 0));
    this.sentAt = 0;
    this.sent = '-';
  }

  /** The table for the end; the own numbers are fresher here than in the room */
  table(name: string, color: string, rows = [...this.rows.values()]): StatRow[] {
    if (!this.id && !this.own.some((v) => v >= 1)) return rows;
    return [...rows.filter((r) => r.id !== this.id), { id: this.id, name, color, n: this.own.map(Math.round) }];
  }

  clear(): void {
    this.own = STATS.map(() => 0);
    this.rows.clear();
    this.id = 0;
    this.room = null;
    this.sent = '-';
  }

  /** The next session in the same room starts at nought */
  restart(): void {
    const room = this.room;
    this.clear();
    this.room = room;
  }
}
