import * as THREE from 'three';
import type { Shot } from '../ui/sosFilm';
import type { TrailCourse } from '../world/trailCourse';
import type { GameWorld } from '../world/worldTypes';
import { Person, anyLook, type PersonLook } from './people';

interface Spot { x: number; z: number }
export const SELIM: PersonLook = { coat: 0xa32c22, trousers: 0x2b323d, hair: 0x8b8782, skin: 0xd9a583, hat: 'none', outfit: 'doctor', height: 1.8 };
const { sin, cos, hypot, min, max, abs, PI } = Math;
const ease = (v: number): number => { const t = min(1, max(0, v)); return t * t * (3 - 2 * t); };
/** A share for number `k` that is the same on every screen */
const share = (seed: number, k: number): number => { let h = Math.imul((seed | 0) + k * 7919, 374761393); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/** Doctor Selim tells what has happened, the crew stands around him in a half circle */
export class Council {
  spot = { x: 0, z: 0, heading: 0 };
  /** The mission was closed while they were talking */
  gone = false;
  private doctor: Person | null = null;
  private readonly crew: Person[] = [];
  private readonly glance: number[] = [];
  /** Place of each listener: angle from where the doctor looks, distance */
  private ring: Array<{ a: number; r: number }> = [];
  private toWhom = 0;
  private until = 0;
  private t = 0;
  private readonly eye = new THREE.Vector3();
  private readonly aims: THREE.Vector3[] = [];

  constructor(private readonly scene: THREE.Scene, private readonly world: GameWorld, private readonly course: TrailCourse | null, private readonly camp: Spot, private readonly seed: number) {}

  /**
   * Level free ground a little away from where the trucks stop. The doctor has the camp and the trucks behind him.
   * Only things that are the same for everybody count: buildings, roads, the ground, and where all the trucks are.
   */
  static find(w: GameWorld, course: TrailCourse | null, camp: Spot, trucks: ReadonlyArray<Spot>): { x: number; z: number; heading: number } {
    let best = { x: camp.x, z: camp.z + 20, heading: 0 }, least = Infinity;
    for (const r of [20, 23, 26, 29, 33, 37]) for (let i = 0; i < 20; i++) {
      const a = (i / 20) * 2 * PI, x = camp.x + sin(a) * r, z = camp.z + cos(a) * r, dx = sin(a), dz = cos(a), g = w.sampleGround(x, z), y = g.height;
      let bad = r * 0.02;
      // The half circle, and the ground from which it is filmed
      const seen: Array<[number, number, number]> = [[x, z, 3.2], [x + dx * 3, z + dz * 3, 2.6], [x + dz * 2.8, z - dx * 2.8, 1.6], [x - dz * 2.8, z + dx * 2.8, 1.6], [x + dx * 6.5, z + dz * 6.5, 1.8], [x + dx * 6 + dz * 3.4, z + dz * 6 - dx * 3.4, 1.4], [x - dx * 3, z - dz * 3, 1.2]];
      const cars = w.traffic?.near() ?? [], solid = (w.obstaclesNear?.(x, z) ?? course?.obstacles ?? []).filter((o) => !cars.includes(o));
      for (const [px, pz, free] of seen) {
        const q = w.sampleGround(px, pz), f = course?.fix(px, pz);
        bad += max(0, abs(q.height - y) - 0.12) * 14 + (q.waterDepth > 0.02 ? 40 : 0);
        if (f) bad += max(0, f.hw + free * 0.6 - f.d) * 6;
        for (const o of solid) if (o.yMax > q.height + 0.15 && o.yMin < q.height + 2.6) bad += max(0, free + 0.5 - hypot(o.x - px, o.z - pz) + max(o.radius, min(o.hx, o.hz) * 0.5 + max(o.hx, o.hz) * 0.5)) * 9;
        for (const c of trucks) bad += max(0, free + 3.2 - hypot(c.x - px, c.z - pz)) * 9;
      }
      if (bad < least) { least = bad; best = { x, z, heading: a }; }
    }
    return best;
  }

  /** One more person of those that are missing; false = all are there. Bodies take some milliseconds, so not all at once. */
  prepare(n: number): boolean {
    if (!this.doctor) { this.doctor = this.stand(new Person(SELIM, 5)); return true; }
    if (this.crew.length >= n) return false;
    this.crew.push(this.stand(new Person(anyLook((this.seed % 997) + this.crew.length * 5), (this.seed % 89) + this.crew.length + 1)));
    this.glance.push(0);
    this.aims.push(new THREE.Vector3());
    return this.crew.length < n;
  }
  private stand(p: Person): Person { p.root.visible = false; this.scene.add(p.root); return p; }

  private put(p: Person, x: number, z: number, heading: number): void {
    p.root.position.set(x, this.world.sampleGround(x, z).height - 0.012, z);
    p.root.rotation.y = heading;
    p.root.updateMatrixWorld(true);
  }

  /** Everybody to their places; `far` = where the trouble is */
  begin(n: number, far: Spot, trucks: ReadonlyArray<Spot>): void {
    this.spot = Council.find(this.world, this.course, this.camp, trucks);
    while (this.prepare(n));
    while (this.crew.length > n) this.crew.pop()!.dispose();
    const s = this.spot, step = n > 1 ? min(0.68, 2.75 / (n - 1)) : 0, D = this.doctor!;
    this.ring = this.crew.map((_, i) => ({ a: n === 1 ? 0.5 : (i - (n - 1) / 2) * step + (share(this.seed, i) - 0.5) * min(0.14, step * 0.25), r: 2.62 + 0.085 * n + (share(this.seed, i + 20) - 0.5) * 0.4 }));
    this.put(D, s.x, s.z, s.heading);
    D.root.visible = true;
    D.pointAt = new THREE.Vector3(far.x, this.world.sampleGround(s.x, s.z).height + 6, far.z);
    this.crew.forEach((p, i) => {
      const { a, r } = this.ring[i], h = s.heading + a;
      this.put(p, s.x + sin(h) * r, s.z + cos(h) * r, h + PI + (share(this.seed, i + 40) - 0.5) * 0.3);
      p.root.visible = true;
      p.mood = 'listen';
      this.glance[i] = 2 + share(this.seed, i + 60) * 7;
    });
  }

  update(dt: number, talk: boolean): void {
    const D = this.doctor;
    if (!D || this.gone) return;
    this.t += dt;
    D.mood = talk ? 'talk' : 'idle';
    // He speaks to one after the other
    if (this.t > this.until && this.crew.length) { this.until = this.t + 1.1 + share(this.seed, Math.floor(this.t * 7)) * 2.2; this.toWhom = (this.toWhom + 1 + Math.floor(share(this.seed, Math.floor(this.t * 11) + 5) * max(1, this.crew.length - 1))) % this.crew.length; }
    const to = this.crew[this.toWhom];
    if (to) D.lookAt = to.eyes(D.lookAt ?? new THREE.Vector3());
    D.eyes(this.eye);
    this.crew.forEach((p, i) => {
      // Mostly at him, now and then at a neighbour
      if (this.t > this.glance[i] + 1.4) this.glance[i] = this.t + 3 + share(this.seed, i * 13 + Math.floor(this.t * 5)) * 8;
      const other = this.t > this.glance[i] ? this.crew[i + (share(this.seed, i + Math.floor(this.glance[i])) < 0.5 ? 1 : -1)] : undefined;
      if (other) other.eyes(this.aims[i]); else this.aims[i].copy(this.eye);
      p.lookAt = this.aims[i];
      p.update(dt);
    });
    D.update(dt);
  }

  /** A gap between two listeners, as an angle from where the doctor looks */
  private get gap(): number { const n = this.ring.length; return n === 1 ? 0.2 : n % 2 ? (this.ring[(n - 1) / 2].a + this.ring[(n + 1) / 2].a) / 2 : (this.ring[n / 2 - 1].a + this.ring[n / 2].a) / 2; }
  private from(out: THREE.Vector3, a: number, r: number, y: number): THREE.Vector3 {
    const s = this.spot, h = s.heading + a, x = s.x + sin(h) * r, z = s.z + cos(h) * r, g = this.world.sampleGround;
    return out.set(x, max(g.call(this.world, s.x, s.z).height + y, g.call(this.world, x, z).height + min(y, 1.3)), z);
  }

  /** Sinks from above the half circle down between two shoulders */
  arrive: NonNullable<Shot['view']> = (k, wide, eye, look) => {
    const e = ease(k * 1.08), n = this.ring.length, side = this.gap;
    this.from(eye, side + (n === 1 ? -0.62 : 0.62) * (1 - e), 8.2 - 3.4 * e + n * 0.05, 3.3 - 1.5 * e);
    this.from(look, 0, 0.5 * (1 - e), 1.02 + 0.3 * e);
    return wide ? 42 : 56 - 12 * e;
  };
  /** First the faces over his shoulder, then close to him with the crew at the edges */
  last: NonNullable<Shot['view']> = (k, wide, eye, look) => {
    const cut = 0.4, n = this.ring.length;
    if (k < cut) {
      const e = k / cut;
      this.from(eye, PI - 0.62 + 0.14 * e, 2.5 + n * 0.05, 1.86);
      this.from(look, wide ? 0.05 : n === 1 ? 0.45 : 0.1, 2.5, 1.32);
      return wide ? 46 : 58;
    }
    const e = ease((k - cut) / (1 - cut));
    this.from(eye, this.gap - 0.03 + 0.05 * e, 4.8 - (n > 3 ? 0.35 : 0.8) * e + n * 0.06, 1.72);
    this.from(look, 0, 0, 1.4 - 0.02 * e);
    return wide ? 28 - 2 * e : 36;
  };

  dispose(): void {
    this.gone = true;
    this.doctor?.dispose();
    for (const p of this.crew) p.dispose();
    this.doctor = null;
    this.crew.length = 0;
  }
}
