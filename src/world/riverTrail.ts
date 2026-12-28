import * as THREE from 'three';
import type { Biome, KonyaaltiMapJson } from './konyaaltiMapWorld';
import { valueNoise, type NearBase } from './nearGround';
import type { MapId } from './worldTypes';
import { PLAN, SPEC, forgetValley, valley, type Kind } from './riverPlan';
import { BASIN, FALL, Stream, bedAt, type StreamFix, type Valley } from './riverValley';
import { dressValley } from './riverProps';
import type { RegionNet } from './regionNet';
import { TrailCourse, Heights, bell, clamp, hash, smooth, spawnList, type CourseSpec, type Laid, type Station, type TrailFix, type TrailSection } from './trailCourse';

/**
 * The rainy valley: up along a river, through it and in it to a waterfall, over a highland pasture and back down past
 * a logging site, a landslide and tea terraces. Everything that makes a stretch easy or hard is part of the ground itself.
 */

/** Starting points for the menu */
export const RIVER_SPAWNS = spawnList(PLAN, 'Kamp (süreli tur)');

/** A bridge over a gully: `beams` 2 = one beam per wheel track, 1 = a full deck */
export interface Bridge { s: number; half: number; y: number; beams: 1 | 2; x: number; z: number; heading: number }
export interface Pool { x: number; z: number; r: number; level: number; depth: number; tx: number; tz: number; long: number }
export interface Leafy { x: number; z: number; yaw: number; size: number; kind: 0 | 1; lean?: number }

/** Half the distance between the two wheel tracks and half the width of a beam */
export const TRACK = 0.8, BEAM = 0.52;

/** What differs between the maps made of this valley */
export interface RiverPlan {
  course: CourseSpec<Kind> | Laid<Kind>;
  valley: () => Valley;
  /** Northern edge of the fine heights */
  z0: number;
  /** Radius of level ground around a place of the way, 0 = the usual */
  flat: (p: Station, kind: Kind, length: number) => number;
  /** Stretches with a landscape of their own, by number; the tea gardens reach from one to another */
  marks: { tea: [number, number]; logging: number; shelf: number; scar: number | null };
  /** Middle of the highland pasture */
  pasture: [number, number];
}
const RAINY: RiverPlan = {
  course: SPEC, valley: () => { const v = valley(); forgetValley(); return v; }, z0: -4350, marks: { tea: [24, 25], logging: 20, shelf: 13, scar: 21 }, pasture: [1560, -2520],
  flat: (p, k, length) => (p.s < 90 || p.s > length - 60 ? 70 : k === 'bog' ? 46 : k === 'meadow' ? 26 : k === 'side' ? 20 : 0)
};

export class RiverTrail extends TrailCourse<Kind> {
  readonly mapId: MapId = 'nehir_parkuru';
  readonly title: string = 'Yağmur Vadisi';
  readonly dem: KonyaaltiMapJson['dem'];
  readonly pines = 21000;
  readonly snowLine = 0;
  readonly lush = true;
  readonly valley: Valley;
  /** Small water: brook, trickles under the bridges, the stream above the waterfall */
  readonly brooks: Stream[] = [];
  readonly bridges: Bridge[] = [];
  readonly pools: Pool[] = [];
  readonly leafy: Leafy[] = [];
  /** Roots and terrace steps: where on the way, height, slant */
  readonly roots: Array<{ s: number; h: number; slant: number }> = [];
  readonly steps: Array<{ s: number; h: number }> = [];
  private readonly outer: Heights;
  private readonly inner: Heights;
  /** Rough distance to the way */
  private readonly reach: Heights;

  private readonly z0: number;
  readonly marks: RiverPlan['marks'];
  private readonly green: [number, number];

  constructor(plan = RAINY, net: RegionNet<Kind> | null = null) {
    super(plan.course, net);
    this.valley = plan.valley();
    this.z0 = plan.z0;
    this.marks = plan.marks;
    this.green = plan.pasture;
    const { land } = this.valley, { st, length } = this;
    this.layBrooks();
    // The roads of a region have their heights already
    if (!net) this.fitHeights();
    this.outer = new Heights(-8000, -9300, 64, 251, land);
    const some = st.filter((_, i) => i % 40 === 0);
    this.reach = new Heights(-8000, -9300, 200, 81, (x, z) => { let d = 1e12; for (const p of some) d = Math.min(d, (p.x - x) ** 2 + (p.z - z) ** 2); return Math.sqrt(d); });
    // Fine heights around the course; the hillside leans gently towards it.
    const n = 470, cell = 12, x0 = -2500, z0 = plan.z0, near = new Float32Array(n * n).fill(1e9), who = new Int32Array(n * n);
    for (const [si, p] of st.entries()) {
      const R = 9, ci = Math.round((p.x - x0) / cell), cj = Math.round((p.z - z0) / cell);
      for (let j = Math.max(0, cj - R); j <= Math.min(n - 1, cj + R); j++) for (let i = Math.max(0, ci - R); i <= Math.min(n - 1, ci + R); i++) {
        const d = Math.hypot(x0 + i * cell - p.x, z0 + j * cell - p.z), o = j * n + i;
        if (d < near[o]) { near[o] = d; who[o] = si; }
      }
    }
    this.inner = new Heights(x0, z0, cell, n, (x, z) => {
      const o = Math.round((z - z0) / cell) * n + Math.round((x - x0) / cell), h = land(x, z);
      if (near[o] > 108) return h;
      // In and beside the river the bed decides, see height().
      const p = st[who[o]], w = this.valley.river.fix(p.x, p.z), lat = clamp((z - p.z) * p.tx - (x - p.x) * p.tz, -30, 30);
      if (!net && w && w.d < w.w + 5) return h;
      const own = p.y + p.cb * (lat + 0.35 * Math.sign(lat) * Math.max(0, Math.abs(lat) - p.hw - 2)), diff = Math.abs(h - own), flat = Math.max(p.hw + 7, plan.flat(p, this.sectionAt(p.s).kind, length));
      return own + (h - own) * smooth(flat, Math.min(107, flat + 14 + diff * 2.2), near[o]);
    });
    this.dem = { minX: -8000, maxX: 8000, minZ: -9300, maxZ: 6700, nx: 251, nz: 251, heights: Array.from(this.outer.v) };
    this.layFeatures();
    this.layTrees();
  }

  // --- water ----------------------------------------------------------------------------------------------------------------

  private stream(line: Array<[number, number]>, width: number, cut: (s: number, whole: number) => number, end?: number): Stream {
    const b = new Stream(line, 4), { land } = this.valley, P = b.pts, whole = P[P.length - 1].s;
    let y = 1e9;
    for (const p of P) {
      y = Math.min(y - 0.004 * b.step, land(p.x, p.z) - cut(p.s, whole));
      if (end !== undefined) y = Math.max(y, end);
      p.level = y;
      p.w = width * (0.8 + 0.4 * valueNoise(p.s * 0.05, width));
      p.depth = 0.24;
      p.bank = 0.55;
    }
    // Little falls instead of steps between two points
    for (let k = 0; k < 6; k++) for (let i = 1; i + 1 < P.length; i++) P[i].level = Math.min(P[i].level, (P[i - 1].level + 2 * P[i].level + P[i + 1].level) / 4);
    this.brooks.push(b);
    return b;
  }

  private layBrooks(): void {
    if (this.net) { this.layLip(); return; }
    const { river, pool } = this.valley, mid = (i: number, f: number) => this.pointAt(this.sections[i].from + (this.sections[i].to - this.sections[i].from) * f);
    const by = (k: Kind, n: number) => this.sections.map((q, i) => i).filter((i) => this.sections[i].kind === k)[n];
    const across = (i: number, f: number, e: number, r: number): Array<[number, number]> => { const p = mid(i, f), tx = Math.sin(p.heading), tz = Math.cos(p.heading); return [-r, -r * 0.35, r * 0.35, r].map((v) => [p.x - tz * v * e, p.z + tx * v * e]); };
    // Two brooks from the eastern mountains: one under the big bridge, one through the last ford; they meet above the river
    const big = by('bridge', 1), last = by('ford', 3), close = (S: Stream, x: number, z: number) => S.pts.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a));
    const join = close(river, -330, -385), cut = (s: number, whole: number) => 1.7 - 0.6 * smooth(whole - 150, whole, s);
    const A = this.stream([[2500, -1150], [2150, -980], [1880, -760], ...across(big, 0.5, this.sideTo(mid(big, 0.5), 1300, -700), 24), [1340, -720], [1130, -800], [960, -830], [760, -800], [560, -700], [340, -540], [130, -430], [-110, -400], [join.x, join.z]], 2.3, cut, join.level);
    const meet = close(A, 300, -520);
    this.stream([[1900, 420], [1500, 230], [1150, 190], [820, 190], ...across(last, 0.5, this.sideTo(mid(last, 0.5), 480, -200), 24), [480, -170], [410, -330], [meet.x, meet.z]], 1.9, cut, meet.level);
    // Trickles in the gullies of the first bridge stretch
    const g = by('bridge', 0);
    for (const f of [0.2, 0.5, 0.8]) {
      const p = mid(g, f), tx = Math.sin(p.heading), tz = Math.cos(p.heading), { land } = this.valley, down = land(p.x - tz * 40, p.z + tx * 40) < land(p.x + tz * 40, p.z - tx * 40) ? 1 : -1;
      this.stream(across(g, f, down, 62), 0.8, (s, whole) => 2.0 * smooth(0, 34, s) * (1 - smooth(whole - 34, whole, s)) - 0.05);
    }
    this.layLip();
  }

  /** The stream above the waterfall */
  private layLip(): void {
    const { pool } = this.valley, ux = -pool.tx, uz = -pool.tz, at = (r: number, o: number): [number, number] => [pool.x + ux * r - uz * o, pool.z + uz * r + ux * o];
    const up = this.stream([at(460, 60), at(330, -30), at(210, 24), at(110, -8), at(BASIN + 14, 0), at(BASIN + 1.5, 0)], 3.2, () => 1.2);
    // Its last metres lie exactly on the lip.
    const lip = pool.level + FALL;
    up.pts.forEach((p) => { const r = Math.hypot(p.x - pool.x, p.z - pool.z); p.level = lip + Math.max(0, r - BASIN - 1) * 0.045; });
  }

  /** 1 if the point (x, z) lies on the side of positive `lat` */
  private sideTo(p: { x: number; z: number; heading: number }, x: number, z: number): number { return (z - p.z) * Math.sin(p.heading) - (x - p.x) * Math.cos(p.heading) > 0 ? 1 : -1; }

  /** The way takes the height of the river bed where it runs in it, and level decks over the gullies. */
  private fitHeights(): void {
    const { st, valley: { river, land } } = this, y = st.map((p) => p.y), pin = new Uint8Array(st.length), up = SPEC.upTo, down: Partial<Record<Kind, number>> = { hills: 0.26, climb: 0.14, side: 0.13, ford: 0.13, bed: 0.12, bridge: 0.15, terrace: 0.13, clay: 0.14 }, kinds = st.map((p) => this.sectionAt(p.s).kind);
    st.forEach((p, i) => {
      const f = river.fix(p.x, p.z);
      if (f && f.d < f.w + 14) { const b = f.d < f.w ? f.level - 0.3 : bedAt(f, p.x, p.z), h = land(p.x, p.z); y[i] = b + (h - b) * smooth(f.w + 6, f.w + 14, f.d); pin[i] = 1; }
    });
    for (const b of this.brooks) {
      for (let k = 0; k + 1 < b.pts.length; k++) {
        const a = b.pts[k], c = b.pts[k + 1], f = this.fix(a.x, a.z), g = this.fix(c.x, c.z);
        if (!f || !g || f.lat * g.lat > 0 || Math.abs(f.s - g.s) > 8) continue;
        const s = f.s + (g.s - f.s) * (Math.abs(f.lat) / (Math.abs(f.lat) + Math.abs(g.lat) || 1)), kind = this.sectionAt(s).kind, level = a.level;
        if (kind === 'ford') {
          for (const p of b.pts) { const near = 1 - smooth(12, 30, Math.hypot(p.x - a.x, p.z - a.z)); p.level += (level - p.level) * near * 0.8; p.w += near * 2.4; p.depth += near * 0.02; p.bank += (0.11 - p.bank) * near; }
          st.forEach((p, i) => { const r = Math.abs(p.s - s); if (r < 14) { y[i] = level + (r < 5 ? -0.25 : 0.11 * (r - 4.7)); pin[i] = 1; } });
        } else {
          const top = level + 1.85, half = b.pts[k].w + 1.95 / b.pts[k].bank + 0.5, p = this.pointAt(s);
          this.bridges.push({ s, half, y: top, beams: this.bridges.length % 2 ? 1 : 2, x: p.x, z: p.z, heading: p.heading });
          st.forEach((q, i) => { if (Math.abs(q.s - s) < half + 4) { y[i] = top; pin[i] = 1; } });
        }
      }
    }
    const most = Float64Array.from(st, (p, i) => (up[kinds[i]] ?? 0.19) * ((st[i + 1]?.s ?? p.s) - p.s)), least = Float64Array.from(st, (p, i) => (down[kinds[i]] ?? 0.17) * ((st[i + 1]?.s ?? p.s) - p.s));
    for (let k = 0; k < 6000; k++) {
      let bad = 0;
      for (let i = 0; i + 1 < y.length; i++) {
        const d = y[i + 1] - y[i], free = (pin[i] ? 0 : 1) + (pin[i + 1] ? 0 : 1);
        const over = d > 0 ? d - most[i] : d + least[i];
        if (!free || (d > 0 ? over <= 1e-3 : over >= -1e-3)) continue;
        if (!pin[i]) y[i] += over / free;
        if (!pin[i + 1]) y[i + 1] -= over / free;
        bad = Math.max(bad, Math.abs(over));
      }
      if (bad < 0.01) break;
    }
    for (let k = 0; k < 4; k++) for (let i = 1; i + 1 < y.length; i++) if (!pin[i]) y[i] = (y[i - 1] + 2 * y[i] + y[i + 1]) / 4;
    const calm = st.map((_, i) => { for (let k = -5; k <= 5; k++) if (pin[clamp(i + k, 0, st.length - 1)]) return Math.max(0, (Math.abs(k) - 2) / 4); return 1; });
    st.forEach((p, i) => { p.y = y[i]; p.cb *= calm[i]; });
    for (const b of this.bridges) { const p = this.pointAt(b.s); b.x = p.x; b.z = p.z; b.heading = p.heading; }
  }

  // --- heights --------------------------------------------------------------------------------------------------------------

  /** Hill with the river, the brooks and the waterfall cut into it */
  height(x: number, z: number): number {
    const e = Math.min(x + 2380, 3020 - x, z - this.z0 - 120, this.z0 + 5520 - z);
    let h = this.outer.at(x, z);
    if (e > 0) h += (this.inner.at(x, z) - h) * smooth(0, 200, e);
    return this.carve(x, z, this.terraced(x, z, h));
  }

  /** River bed, gullies and the cliff, laid over the height `h`. Never touches the way outside the water. */
  private carve(x: number, z: number, h: number, onWay = false): number {
    const { river, pool } = this.valley, dx = x - pool.x, dz = z - pool.z, r = dx * dx + dz * dz;
    if (r < 130 * 130 && !onWay) h = this.cliff(x, z, Math.sqrt(r), h);
    // In a region the net cuts the bed of the river
    const f = this.net ? null : river.fix(x, z);
    if (f && f.d < f.w + 18) { const b = bedAt(f, x, z); h = b + (h - b) * smooth(f.w + 6, f.w + 18, f.d); }
    for (const b of this.brooks) {
      const g = b.fix(x, z);
      if (!g || g.d > g.w + 14) continue;
      h = Math.min(h, bedAt(g, x, z));
    }
    return h;
  }

  private cliff(x: number, z: number, r: number, h: number): number {
    const { pool } = this.valley, up = -((x - pool.x) * pool.tx + (z - pool.z) * pool.tz) / (r || 1), ang = Math.atan2(z - pool.z, x - pool.x);
    let k = smooth(-0.30, 0.28, up) * (1 - smooth(70, 128, r));
    if (k <= 0) return h;
    const f = this.fix(x, z);
    if (f) k *= smooth(f.hw + 3, f.hw + 15, f.d);
    const edge = BASIN + (valueNoise(ang * 5, 3.3) - 0.5) * 9 * smooth(0.02, 0.2, 1 - up), wall = smooth(edge - 1, edge + 5.5, r);
    const ledge = 0.13 * Math.sin(wall * 9.4) * wall * (1 - wall) * 4;
    const own = pool.level + 0.5 + (FALL - 0.4 + (valueNoise(x * 0.06, z * 0.06) - 0.5) * 3 * smooth(0.02, 0.1, 1 - up)) * clamp(wall + ledge, 0, 1);
    return h + (own - h) * k * (r < edge - 1 ? smooth(BASIN - 22, BASIN - 10, r) * 0.6 : 1);
  }

  /** Height in tea strips before they are cut */
  teaLine(x: number, z: number): number { return this.inner.at(x, z) / TEA_STEP; }

  /** Tea gardens: the slope is cut into level strips, up to about 60 m from the way. */
  private terraced(x: number, z: number, h: number): number {
    const k = this.teaAt(x, z);
    if (k <= 0) return h;
    const t = h / TEA_STEP, i = Math.floor(t);
    return h + ((i + smooth(0.72, 0.98, t - i)) * TEA_STEP - h) * k * 0.85;
  }

  private teaBox: [number, number, number, number, number, number] | null = null;
  /** 1 in the tea gardens, 0 outside and on the way itself */
  teaAt(x: number, z: number): number {
    if (!this.teaBox) {
      const a = this.sections[this.marks.tea[0]].from + 20, b = this.sections[this.marks.tea[1]].to - 60;
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const p of this.st) if (p.s >= a && p.s <= b) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
      this.teaBox = [x0 - 70, x1 + 70, z0 - 70, z1 + 70, a, b];
      for (const p of this.st) if (p.s >= a && p.s <= b) this.teaPts.push(p.x, p.z);
    }
    const B = this.teaBox;
    if (x < B[0] || x > B[1] || z < B[2] || z > B[3]) return 0;
    let d = 1e9;
    for (let i = 0; i < this.teaPts.length; i += 6) d = Math.min(d, (this.teaPts[i] - x) ** 2 + (this.teaPts[i + 1] - z) ** 2);
    d = Math.sqrt(d);
    const f = this.fix(x, z);
    let k = (1 - smooth(46, 66, d + (valueNoise(x * 0.03, z * 0.03) - 0.5) * 26)) * (f ? smooth(f.hw + 2.6, f.hw + 5.5, f.d) : 1);
    if (k > 0) for (const b of this.brooks) { const g = b.fix(x, z); if (g) k *= smooth(g.w + 6, g.w + 14, g.d); }
    return k;
  }
  private readonly teaPts: number[] = [];

  /** Distance to the open camp ground, negative inside */
  campGap(x: number, z: number): number { return Math.hypot(x - 62, z - 14) - 50; }

  /** Open pasture around the huts */
  pasture(x: number, z: number): number {
    const d = Math.hypot((x - this.green[0]) / 1.0, (z - this.green[1]) / 1.25);
    return 1 - smooth(330, 430, d + (valueNoise(x * 0.012, z * 0.012) - 0.5) * 160);
  }

  private readonly slip: number[] = [];
  /** The scar of the landslide: 1 where the grass is gone, 0 outside */
  scar(x: number, z: number): number {
    if (this.marks.scar === null) return 0;
    if (!this.slip.length) { const q = this.sections[this.marks.scar], len = q.to - q.from; for (let s = q.from + len * 0.14; s < q.from + len * 0.88; s += 9) { const p = this.pointAt(s); this.slip.push(p.x, p.z); } }
    let d = 1e9;
    for (let i = 0; i < this.slip.length; i += 2) d = Math.min(d, (this.slip[i] - x) ** 2 + (this.slip[i + 1] - z) ** 2);
    return 1 - smooth(27, 47, Math.sqrt(d) + (valueNoise(x * 0.05, z * 0.05) - 0.5) * 34);
  }

  private site: { x: number; z: number } | null = null;
  /** The felled area around the logging site */
  felled(x: number, z: number): number {
    const p = this.site ??= this.pointAt((this.sections[this.marks.logging].from + this.sections[this.marks.logging].to) / 2);
    return 1 - smooth(130, 165, Math.hypot(x - p.x, z - p.z) + (valueNoise(x * 0.02, z * 0.02) - 0.5) * 60);
  }

  /** 1 in the middle of a pool, 0 at its shore, negative outside */
  private inPool(p: Pool, x: number, z: number): number {
    const dx = x - p.x, dz = z - p.z, u = (dx * p.tx + dz * p.tz) / p.long, v = -dx * p.tz + dz * p.tx;
    return 1 - Math.hypot(u, v) / p.r - (valueNoise(x * 0.17, z * 0.17) - 0.5) * 0.35;
  }

  // --- things laid out along the way ---------------------------------------------------------------------------------------

  private layFeatures(): void {
    for (const q of this.sections) {
      const len = q.to - q.from;
      if (q.kind === 'roots') for (let s = q.from + 16, i = 0; s < q.to - 14; s += 3.2 + hash(i, 4) * 2.6, i++) this.roots.push({ s, h: 0.11 + 0.09 * hash(i, 5), slant: (hash(i, 6) - 0.5) * 0.7 });
      if (q.kind === 'terrace') for (let s = q.from + 24, i = 0; s < q.to - 20; s += 13 + hash(i, 7) * 6, i++) this.steps.push({ s, h: 0.26 + 0.12 * hash(i, 8) });
      if (q.kind === 'bog') for (const [f, lat, r, depth] of [[0.12, 1.2, 9, 0.38], [0.30, -1.8, 13, 0.50], [0.50, 1.4, 14, 0.52], [0.68, -1.0, 11, 0.50], [0.86, 0.8, 12, 0.46]]) {
        const p = this.pointAt(q.from + len * f, lat);
        this.pools.push({ x: p.x, z: p.z, r, level: p.y - 0.10, depth, tx: Math.sin(p.heading + f * 5), tz: Math.cos(p.heading + f * 5), long: 1.4 });
      }
    }
  }

  /** Room for something with radius `r` beside way, water and camp */
  clear(x: number, z: number, r: number, water = 2.5): boolean {
    const f = this.fix(x, z);
    if (f && f.d < f.hw + r) return false;
    if (this.campGap(x, z) < r - 1 || (this.net && !this.net.free(x, z))) return false;
    const w = this.valley.river.fix(x, z);
    if (w && w.d < w.w + water) return false;
    const p = this.valley.pool;
    if (Math.hypot(x - p.x, z - p.z) < BASIN + 9) return false;
    for (const b of this.brooks) { const g = b.fix(x, z); if (g && g.d < g.w + 1.6) return false; }
    return !this.pools.some((o) => Math.abs(o.x - x) < 40 && Math.abs(o.z - z) < 40 && this.inPool(o, x, z) > -0.15);
  }

  private layTrees(): void {
    let i = 0, anchor = 0;
    for (let s = 34; s < this.length - 30; s += 4.6) for (const side of [-1, 1]) {
      i++;
      if (this.gap(s)) continue;
      const k = this.sectionAt(s), open = k.kind === 'meadow' || k.kind === 'bog' ? 0.93 : k.kind === 'machine' ? 0.86 : k.kind === 'terrace' || k.kind === 'slide' || (k.kind === 'flow' && k.name === 'Çay Bahçesi') ? 0.9 : k.kind === 'hills' ? 0.6 : k.kind === 'fern' ? 0.12 : 0.24;
      if (hash(i, 1) < open) continue;
      const along = s + hash(i, 2) * 4, lat = side * (this.widthAt(along) + 2.3 + hash(i, 3) ** 1.6 * 14), p = this.pointAt(along, lat);
      if (!this.clear(p.x, p.z, 1.9)) continue;
      const leaf = hash(i, 9) < 0.62, h = this.height(p.x, p.z);
      if (leaf) {
        const size = 0.75 + hash(i, 6) * 0.55;
        this.leafy.push({ x: p.x, z: p.z, yaw: hash(i, 5) * 6.28, size, kind: hash(i, 10) < 0.55 ? 0 : 1 });
        this.obstacles.push({ x: p.x, z: p.z, yMin: h - 1, yMax: h + 6 * size, radius: 0.24 * size, hx: 0, hz: 0, cos: 1, sin: 0 });
      } else this.edgeTrees.push([p.x, p.z, hash(i, 5) * 6.28, 0.72 + hash(i, 6) * 0.6]);
      // Trees a winch cable can reach, closer together where people get stuck
      const f = this.fix(p.x, p.z);
      if (s > anchor && k.level >= 2 && f && f.d < 12 && Math.abs(f.s - s) < 8) {
        this.winchAnchors.push({ id: `tree-${i}`, position: new THREE.Vector3(p.x, h + 0.9, p.z), kind: 'tree' });
        anchor = s + (k.level >= 3 ? 11 : 24);
      }
    }
    // A second row of broad-leaved trees further back, so the spruce forest is not all there is
    for (let s = 30; s < this.length - 20; s += 7) for (const side of [-1, 1]) {
      i++;
      if (this.gap(s)) continue;
      const lat = side * (14 + hash(i, 3) * 34), p = this.pointAt(s + hash(i, 2) * 6, lat), f = this.fix(p.x, p.z);
      if ((f && f.d < 13) || hash(i, 1) > this.cover(p.x, p.z) * 0.9 || !this.clear(p.x, p.z, 3) || this.scar(p.x, p.z) > 0.3) continue;
      const size = 0.85 + hash(i, 6) * 0.6, h = this.height(p.x, p.z);
      this.leafy.push({ x: p.x, z: p.z, yaw: hash(i, 5) * 6.28, size, kind: hash(i, 10) < 0.5 ? 0 : 1 });
      this.obstacles.push({ x: p.x, z: p.z, yMin: h - 1, yMax: h + 6 * size, radius: 0.24 * size, hx: 0, hz: 0, cos: 1, sin: 0 });
    }
    // On the bog and the pasture there are no trees: posts to winch from
    for (const q of this.sections) if (q.kind === 'bog') for (let s = q.from + 8, n = 0; s < q.to; s += 13, n++) {
      const p = this.pointAt(s, (n & 1 ? 1 : -1) * (this.widthAt(s) + 3.6)), h = this.height(p.x, p.z);
      this.posts.push([p.x, p.z]);
      this.obstacles.push({ x: p.x, z: p.z, yMin: h - 1, yMax: h + 1.5, radius: 0.16, hx: 0, hz: 0, cos: 1, sin: 0 });
      this.winchAnchors.push({ id: `post-${n}`, position: new THREE.Vector3(p.x, h + 0.7, p.z), kind: 'tree' });
    }
  }
  /** Stout posts beside the bog that a cable can hold on to */
  readonly posts: Array<[number, number]> = [];

  // --- soils ----------------------------------------------------------------------------------------------------------------

  biome(x: number, z: number, y: number, slope: number, b: Biome): void {
    const n1 = valueNoise(x * 0.021, z * 0.021), n2 = valueNoise(x * 0.083 + 9.1, z * 0.083), patch = smooth(0.32, 0.68, n1 * 0.6 + n2 * 0.4), rocky = smooth(0.5, 0.85, slope);
    b.grass = 0.62 + patch * 0.35; b.litter = 0.26 * (1 - patch); b.dirt = 0.05; b.rock = rocky * 1.1; b.sand = b.snow = 0;
    const bog = smooth(0.68, 0.80, valueNoise(x * 0.034 + 41.7, z * 0.034 - 13.2)) * (1 - smooth(0.12, 0.24, slope));
    b.mud = bog * 1.1; b.wet = 0.12 + bog * 0.7;
    const past = y > 640 || this.net ? this.pasture(x, z) : 0;
    if (past > 0) { b.litter *= 1 - past; b.mud *= 1 - past; b.wet *= 1 - past * 0.7; b.grass += past * 0.3; }
    // Slopes nobody gets to are drawn without trees, so they take the dark tone of a wood seen from above.
    if (y > 560) { const k = smooth(1100, 1700, this.reach.at(x, z)) * (1 - rocky); b.grass += (0.8 - b.grass) * k; b.litter += (0.3 - b.litter) * k; b.dirt *= 1 - k; b.mud *= 1 - k; b.wet += (1 - b.wet) * k; }
    const camp = 1 - smooth(-14, 4, this.campGap(x, z));
    if (camp > 0) { b.dirt += camp * 0.9; b.grass *= 1 - camp * 0.5; b.mud *= 1 - camp; b.wet *= 1 - camp; }
    const f = this.fix(x, z), q = f ? this.sectionAt(f.s) : null;
    if (y > 600 && Math.abs(x - 1230) < 420 && Math.abs(z + 1450) < 420) {
      const sc = this.scar(x, z);
      if (sc > 0) { b.dirt += sc * 1.5; b.grass *= 1 - sc * 0.85; b.litter *= 1 - sc; b.mud += sc * 0.35 * n2; b.rock += sc * 0.2; }
    }
    if (f && q && f.d < f.hw + 5) {
      const on = 1 - smooth(f.hw - 0.3, f.hw + 1.5, f.d);
      // Bare soil on the bank beside the way
      b.dirt += 0.35 * bell(f.d - f.hw - 0.75, 0.7);
      b.dirt += on * 1.3; b.grass *= 1 - on * 0.85; b.litter *= 1 - on * 0.75; b.mud *= 1 - on;
      b.wet = b.wet * (1 - on) + on * 0.28;
      const k = this.strength(q, f, 1.2);
      if (k > 0) {
        const wave = smooth(0.25, 0.6, valueNoise(f.s * 0.045, 3.3));
        const m = q.kind === 'mud' ? 0.35 + 0.65 * wave : q.kind === 'machine' ? 0.55 + 0.35 * wave : q.kind === 'bog' ? 1 : q.kind === 'clay' ? 0.16 + 0.42 * wave : q.kind === 'slide' ? 0.30 * wave : q.kind === 'roots' ? 0.18 * wave : q.kind === 'shelf' ? 0.2 * wave : 0;
        b.mud += m * k * 2.4; b.wet = Math.max(b.wet, m * k * 0.9); b.dirt *= 1 - m * k * 0.7;
        if (q.kind === 'rocks') { b.rock += k * 1.3; b.grass += k * 0.25; b.dirt *= 1 - k * 0.4; }
        if (q.kind === 'meadow') { b.grass += k * 0.55; b.dirt *= 1 - k * 0.35; }
        if (q.kind === 'climb') { b.rock += k * 0.35; b.sand += k * 0.12; }
        if (q.kind === 'terrace') b.rock += k * 0.25;
      }
    }
    this.wetBiome(this.valley.river.fix(x, z), x, z, b, 1);
    for (const s of this.brooks) this.wetBiome(s.fix(x, z), x, z, b, 0.45);
    if (Math.hypot(x - this.valley.pool.x, z - this.valley.pool.z) < BASIN + 26 && slope > 0.5) { b.rock += 1.2; b.wet = 0.7; }
    if (f && q?.kind === 'bridge' && f.d < f.hw + 0.8) { b.mud = 0; b.dirt = Math.max(b.dirt, 1.6); b.rock = b.sand = 0; b.wet = 0.2; }
    for (const p of this.pools) {
      if (Math.abs(p.x - x) > 60 || Math.abs(p.z - z) > 60) continue;
      const k = smooth(-0.6, 0.05, this.inPool(p, x, z));
      b.mud += k * 1.5; b.wet = Math.max(b.wet, k); b.grass *= 1 - k * 0.7; b.litter *= 1 - k;
    }
  }

  /** Gravel in and beside running water; `size` 1 = river, less for a brook */
  private wetBiome(f: StreamFix | null, x: number, z: number, b: Biome, size: number): void {
    if (!f || f.d > f.w + 11 * size) return;
    const e = f.d - f.w + (valueNoise(x * 0.12, z * 0.12) - 0.5) * 6 * size, g = 1 - smooth(2.5 * size, 9 * size, e), tone = valueNoise(x * 0.3, z * 0.3);
    if (g <= 0) return;
    const keep = 1 - g;
    b.grass = b.grass * keep + g * 0.05; b.litter *= keep; b.mud *= keep;
    b.dirt = b.dirt * keep + g * 0.62; b.rock = b.rock * keep + g * (0.42 + 0.18 * tone); b.sand = b.sand * keep + g * (0.22 - 0.16 * tone);
    b.wet = b.wet * keep + g * (0.25 + 0.6 * (1 - smooth(-0.5, 2.5, f.d - f.w)));
  }

  // --- ground the tyres feel --------------------------------------------------------------------------------------------------

  /** Everything the wheels should notice. `o.height` holds the plain way or hillside. */
  shape(x: number, z: number, o: NearBase): void {
    const f = this.fix(x, z);
    let water: StreamFix | null = this.valley.river.fix(x, z);
    const deep = water && water.d < water.w + 18 ? water : null;
    // Never quite zero on the way: a road without any dirt counts as tarmac.
    o.dirtRoad *= 0.06 + 0.94 * (1 - smooth(0.4, 1.2, o.mud)) * (deep ? smooth(deep.w + 2, deep.w + 9, deep.d) : 1);
    if (f) for (const b of this.bridges) if (Math.abs(f.s - b.s) < b.half + 1) o.dirtRoad *= 0.06;
    if (f && f.d < f.hw + 4) {
      const q = this.sectionAt(f.s), k = this.strength(q, f), v = f.s - q.from;
      if (k > 0) o.height += k * this.feature(q, f, v, x, z);
      if (!deep) o.height += this.edge(q, f, x, z);
    }
    if (o.height > 600 && Math.abs(x - 1230) < 420 && Math.abs(z + 1450) < 420) {
      const sc = this.scar(x, z) * (f ? smooth(f.hw + 0.6, f.hw + 5, f.d) : 1);
      if (sc > 0) o.height += sc * ((valueNoise(x * 0.14, z * 0.14) - 0.45) * 1.7 + (valueNoise(x * 0.4, z * 0.4) - 0.5) * 0.5);
    }
    // The rough ground of the open world must not reach into the water, so the bed is laid once more.
    o.height = this.carve(x, z, o.height, true);
    if (deep && deep.d < deep.w + 3.4) o.waterY = deep.level;
    else for (const b of this.brooks) { water = b.fix(x, z); if (water && water.d < water.w + 0.8) o.waterY = water.level; }
    for (const p of this.pools) {
      if (Math.abs(p.x - x) > 60 || Math.abs(p.z - z) > 60) continue;
      const k = this.inPool(p, x, z);
      if (k < -0.7) continue;
      const bed = p.level - p.depth * smooth(0, 0.55, k) + 0.02;
      o.height += (Math.min(bed + 0.10 * (1 - smooth(0, 0.2, k)), o.height) - o.height) * smooth(-0.55, 0.02, k);
      if (k > -0.25) o.waterY = p.level;
    }
  }

  /** The way is worn down by wheels, and the digger that cut it left the soil in a bank along both sides. */
  private edge(q: TrailSection<Kind>, f: TrailFix, x: number, z: number): number {
    let on = this.rim(f.s);
    for (const b of this.bridges) on *= smooth(b.half - 1, b.half + 5, Math.abs(f.s - b.s));
    if (q.kind === 'bog') on *= 1 - this.strength(q, f, 9);
    if (q.kind === 'shelf') on *= 1 - this.strength(q, f, 9) * 0.6;
    if (q.kind === 'meadow') on *= 0.6;
    if (on <= 0) return 0;
    const worn = -0.13 * (1 - smooth(f.hw - 0.45, f.hw + 0.25, f.d));
    const side = f.lat > 0 ? 31.7 : 0, size = 0.17 + 0.23 * smooth(0.22, 0.72, valueNoise(f.s * 0.06 + side, 9.4 + side)) + 0.07 * (valueNoise(x * 0.8, z * 0.8) - 0.5);
    const out = f.d - f.hw - 0.75;
    return on * (worn + size * Math.exp(-((out / (out < 0 ? 0.55 : 1.0)) ** 2)));
  }

  /** Shapes a 0.75 m grid can carry; the sharp ones are in detail(). */
  private feature(q: TrailSection<Kind>, f: TrailFix, v: number, x: number, z: number): number {
    const lat = f.lat;
    switch (q.kind) {
      case 'whoops': return 0.17 * (1 - Math.cos((v * 6.2832) / 8.5)) * (0.55 + 0.45 * smooth(0, 60, v)) - 0.1;
      case 'meadow': {
        // Table tops: ramp, flat, long landing
        const c = v % 92, top = 0.35 + 0.45 * hash(Math.floor(v / 92), 9);
        return v > 60 ? top * smooth(12, 22, c) * (1 - smooth(27, 44, c)) : 0;
      }
      case 'mud': return -0.10 * smooth(0.35, 0.7, valueNoise(f.s * 0.045, 3.3)) - 0.10 * (bell(lat - 0.85, 0.3) + bell(lat + 0.85, 0.3)) * valueNoise(f.s * 0.06, 8.8);
      case 'bog': return (valueNoise(x * 0.4, z * 0.4) - 0.6) * 0.72;
      case 'clay': {
        const g = Math.sin(v * 0.05) * (f.hw - 0.4);
        return -0.20 * bell(lat - g, 0.45) - 0.07 * (bell(lat - 0.85, 0.35) + bell(lat + 0.85, 0.35)) + (valueNoise(x * 0.9, z * 0.9) - 0.5) * 0.10;
      }
      case 'climb': return -0.10 * bell(lat - Math.sin(v * 0.04) * (f.hw - 0.3), 0.5) * smooth(0.35, 0.6, valueNoise(v * 0.02, 5.1)) + (valueNoise(x * 0.6, z * 0.6) - 0.5) * 0.07;
      case 'slide': {
        // Slumped earth: long humps lying askew, so one corner of the truck hangs lower than the other
        const u = v * 0.86 + lat * 0.9, w = v * 0.8 - lat * 1.1;
        return 0.30 * Math.sin(u * 0.62) * valueNoise(v * 0.05, 2.5) + 0.20 * Math.sin(w * 0.93 + 1) + (valueNoise(x * 0.7, z * 0.7) - 0.5) * 0.14;
      }
      case 'shelf': return -this.collapse(q, f, v);
      default: return 0;
    }
  }

  /** Where the outer half of the way broke off: how far the ground has dropped (m) */
  private collapse(q: TrailSection<Kind>, f: TrailFix, v: number): number {
    const down = this.shelfSide, lat = f.lat * down, bite = smooth(0.25, 0.6, valueNoise(v * 0.022, 6.6));
    // Something firm of 2.2 m is left at the hillside, less where the rain has bitten into it.
    const edge = 0.80 - 0.50 * bite + 0.25 * (valueNoise(v * 0.16, 1.1) - 0.5);
    return bite <= 0 ? 0 : (0.20 + 0.36 * bite) * smooth(edge, edge + 1.35, lat) + 1.1 * bite * smooth(f.hw + 0.2, f.hw + 3, lat);
  }
  private shelfDown = 0;
  /** 1 or -1: the side of the way that lies lower */
  get shelfSide(): number {
    if (!this.shelfDown) {
      const q = this.sections[this.marks.shelf], { land } = this.valley;
      let d = 0;
      for (let s = q.from; s < q.to; s += 10) { const a = this.pointAt(s, 14), b = this.pointAt(s, -14); d += land(b.x, b.z) - land(a.x, a.z); }
      this.shelfDown = d >= 0 ? 1 : -1;
    }
    return this.shelfDown;
  }

  /** The sharp shapes, on the 19 cm grid under the wheels: roots, steps, ruts, cracks, cobbles and bridge decks */
  detail(x: number, z: number, h: number, wayDist: number): number {
    if (wayDist > 7) return h;
    const f = this.fix(x, z);
    if (!f || f.d > f.hw + 2.5) return h;
    const q = this.sectionAt(f.s), v = f.s - q.from, lat = f.lat;
    if (q.kind === 'bridge') {
      for (const b of this.bridges) {
        const u = Math.abs(f.s - b.s);
        if (u > b.half + 1.2) continue;
        const top = b.y - 0.02, on = b.beams === 1 ? f.d < 1.75 : Math.abs(f.d - TRACK) < BEAM - 0.06;
        // Between the beams of the first kind lies a sunken filling, so a slipped wheel is stuck but not lost.
        if (on && u < b.half + 1) return Math.max(h, top);
        if (b.beams === 2 && f.d < TRACK) return Math.max(h, top - 0.5 * smooth(b.half + 1, b.half - 1, u));
        return h;
      }
      return h;
    }
    const k = this.strength(q, f, 0.3);
    if (k <= 0) return h;
    switch (q.kind) {
      case 'roots': {
        // Each root holds the soil behind it back: a small step, taller where the root is
        const R = this.roots;
        let a = 0, b = R.length;
        while (a < b) { const m = (a + b) >> 1; if (R[m].s < f.s - 1.2) a = m + 1; else b = m; }
        for (; a < R.length && R[a].s < f.s + 1.2; a++) {
          const u = f.s - R[a].s - lat * R[a].slant - 0.12 * Math.sin(lat * 2.1 + a);
          h += k * (R[a].h * bell(u, 0.17) + 0.5 * R[a].h * (1 - smooth(-0.1, 0.25, u)) * smooth(-1.1, -0.2, u));
        }
        return h;
      }
      case 'terrace': {
        for (const p of this.steps) {
          const u = f.s - p.s;
          if (u < -9 || u > 9) continue;
          // Filled up behind the wall, then the drop
          h += k * p.h * smooth(-9, -1, u) * (1 - smooth(0, 0.75, u)) - k * p.h * 0.45 * smooth(0, 0.75, u) * (1 - smooth(1, 9, u));
        }
        return h;
      }
      case 'machine': {
        // Ruts of a skidder, wide apart as a truck's wheels, crossing over now and then
        const w = Math.sin(v * 0.05) * 0.55 + Math.sin(v * 0.021 + 1) * 0.3, r = bell(lat - 0.86 - w, 0.3) + bell(lat + 0.86 - w, 0.3), lug = 0.8 + 0.2 * Math.sin(v * 5.2);
        return h + k * (-0.36 * Math.min(1, r) * (0.55 + 0.45 * valueNoise(v * 0.07, 1.7)) * lug + 0.05 * (bell(lat - 1.45 - w, 0.3) + bell(lat + 1.45 - w, 0.3)));
      }
      case 'slide': {
        // Cracks across the way where the ground has torn
        const c = Math.floor(v / 9.5), at = (c + 0.3 + 0.4 * hash(c, 3)) * 9.5, u = v - at - lat * (hash(c, 4) - 0.5) * 1.3 - 0.22 * Math.sin(lat * 2.4 + c);
        return h - k * (0.20 + 0.12 * hash(c, 5)) * bell(u, 0.24 + 0.1 * hash(c, 6)) - k * 0.07 * smooth(0, 0.5, u) * (1 - smooth(0.6, 3.5, u));
      }
      case 'rocks': return h + k * this.stones(x, z, 1.75, 0.11, 0.27, 0.25) * (lat > 0 ? 0.75 : 1);
      case 'bed': case 'ford': {
        const w = this.valley.river.fix(x, z);
        return w && w.d < w.w + 6 ? h + this.stones(x, z, 0.62, 0.02, 0.055, 0.2) + (q.kind === 'bed' ? this.stones(x + 40, z, 2.6, 0.06, 0.12, 0.55) : 0) : h;
      }
      default: return h;
    }
  }

  /** Rounded stones, one per cell of size `C`; `skip` = share of empty cells */
  private stones(x: number, z: number, C: number, low: number, more: number, skip: number): number {
    let h = 0;
    const cx = Math.floor(x / C), cz = Math.floor(z / C);
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const a = cx + i, b = cz + j;
      if (hash(a + 7, b) < skip) continue;
      const r = C * (0.26 + hash(a, b) * 0.28), d = Math.hypot(x - (a + 0.2 + hash(a, b + 3) * 0.6) * C, z - (b + 0.2 + hash(a, b + 5) * 0.6) * C) / r;
      if (d < 1) h = Math.max(h, (low + more * hash(a, b + 9)) * Math.sqrt(1 - d * d));
    }
    return h;
  }

  /** Share of tree places that carry a tree */
  cover(x: number, z: number): number {
    if (this.campGap(x, z) < 3 || this.teaAt(x, z) > 0) return 0;
    const w = this.valley.river.fix(x, z), P = this.valley.pool;
    if ((w && w.d < w.w + 5) || Math.hypot(x - P.x, z - P.z) < BASIN + 6) return 0;
    for (const b of this.brooks) { const g = b.fix(x, z); if (g && g.d < g.w + 2) return 0; }
    const stand = valueNoise(x * 0.009 + 5.5, z * 0.009);
    let c = 0.42 + stand * 0.75;
    c *= 1 - 0.97 * this.pasture(x, z);
    c *= 1 - 0.95 * this.felled(x, z);
    if (Math.abs(x - 1230) < 420 && Math.abs(z + 1450) < 420) c *= 1 - this.scar(x, z);
    return c;
  }

  crag(x: number, z: number): boolean { return this.cover(x, z) > 0.05 && this.clear(x, z, 9, 9); }

  decorate(group: THREE.Group, top: (x: number, z: number) => number): { geos: THREE.BufferGeometry[]; mats: THREE.Material[]; textures: THREE.Texture[] } {
    return dressValley(this, group, top);
  }
}

/** Height of one strip of the tea gardens */
export const TEA_STEP = 1.5;
