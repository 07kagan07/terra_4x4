import type { Obstacle } from '../physics/tireContactTypes';
import type { Biome, KonyaaltiMapJson, WorldTheme } from './konyaaltiMapWorld';
import { valueNoise, type NearBase } from './nearGround';
import type { WinchAnchor } from './testBenchTerrain';
import type { RegionNet } from './regionNet';
import type { MapId } from './worldTypes';
import type { StreamFix } from './riverValley';
import type * as THREE from 'three';

/** What every course laid out in code has in common: the way itself and where on it a point lies. */

export interface TrailSection<K extends string = string> {
  id: string;
  name: string;
  kind: K;
  /** 1 fun .. 4 very hard */
  level: 1 | 2 | 3 | 4;
  tip: string;
  from: number;
  to: number;
}

export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
export const smooth = (a: number, b: number, v: number): number => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const bell = (v: number, w: number): number => Math.exp(-((v / w) ** 2));
export const hash = (a: number, b: number): number => { let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/** Half width of the way at the camp and at the finish. Everywhere else see `widthOf`. */
export const CAMP_W = 3.3;
/** Half width of a place where two trucks can pass */
export const PASS_W = 2.8;
/** Metres between two passing places */
export const PASS_EVERY = 165;
/** Metres between two points of the course */
export const STEP = 6;
export interface CourseSpec<K extends string> {
  /** Corner points of the way, x and z in metres. North is negative z. */
  loop: number[];
  /** Order of the stretches: kind, name, share of the way, level, tip */
  plan: Array<[K, string, number, 1 | 2 | 3 | 4, string]>;
  /** Height of the land before the way is cut into it */
  land: (x: number, z: number) => number;
  widthOf: Record<K, number>;
  /** Waves along the way: height (m) and length (m) */
  waveOf: Partial<Record<K, [number, number]>>;
  /** Steepest mean slope of a kind, up and down; 0.19 if missing */
  gentle: Partial<Record<K, number>>;
  /** Steepest uphill after the waves were added; 0.19 if missing. The ground decides what can still be driven. */
  upTo: Partial<Record<K, number>>;
  /** Kinds that need level ground because water stands on them */
  still: K[];
  /** Kinds without any cross-slope. 'side' leans hard, 'flow' has banked bends, the rest leans a little. */
  upright: K[];
  snowLine?: number;
  /** Part of a road network: both ends lie exactly on their points at these heights, and it is driven both ways. */
  pin?: [number, number];
  /** The way runs dead straight around this distance, as a bridge needs it */
  straight?: number;
  /** Height of the level stretches, by number; the mean of the land if missing */
  levels?: Record<number, number>;
  /** The way winds from bend to bend; says how freely it may at a place, 0 = straight on .. 1 */
  wind?: (x: number, z: number) => number;
}

/** Stretches that live from a straight run */
const STRAIGHT = new Set(['salt', 'lake', 'jumps', 'crevasse', 'ice', 'bridge', 'ford', 'swamp', 'bog', 'slush', 'plough', 'canyon', 'slot']);

/** Lays bends of 18 to 45 m radius over a smooth line, so that no road can be driven flat out. */
function winding(P: Array<[number, number]>, spec: CourseSpec<string>): Array<[number, number]> {
  const run = [0];
  for (let i = 1; i < P.length; i++) run.push(run[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const whole = run[run.length - 1], total = spec.plan.reduce((v, r) => v + r[2], 0), seed = Math.abs(P[0][0] * 0.37 + P[P.length - 1][1] * 0.61) % 90;
  const kindAt = (s: number): string => { let v = (s / whole) * total; for (const r of spec.plan) { v -= r[2]; if (v <= 0) return r[0]; } return spec.plan[spec.plan.length - 1][0]; };
  let phase = seed, calm = 0;
  return P.map(([x, z], i) => {
    const s = run[i], a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ds = i ? s - run[i - 1] : 0;
    const long = 92 + 78 * valueNoise(s * 0.006 + seed, 3.7), radius = 17 + 24 * valueNoise(s * 0.009 + seed, 8.3);
    phase += (6.2832 * ds) / long;
    const want = (STRAIGHT.has(kindAt(s)) ? 0.12 : 1) * spec.wind!(x, z);
    calm += (want - calm) * Math.min(1, ds / 30);
    const o = Math.min(24, (long * long) / (39.5 * radius)) * Math.sin(phase) * calm * smooth(35, 130, Math.min(s, whole - s));
    return [x - ((b[1] - a[1]) / l) * o, z + ((b[0] - a[0]) / l) * o];
  });
}

/** `hw` half width of the way, `cb` cross-slope: rise per metre towards positive `lat` */
export interface Station { x: number; z: number; y: number; s: number; tx: number; tz: number; hw: number; cb: number }

/** Lays the way through the land: position, height, cross-slope and width every few metres. */
export interface Laid<K extends string> { st: Station[]; length: number; sections: TrailSection<K>[] }
export function layCourse<K extends string>(spec: CourseSpec<K>): Laid<K> {
  const { loop: LOOP, plan: PLAN, land, widthOf, waveOf, gentle, upTo } = spec, SNOW_LINE = spec.snowLine ?? 1e6, still = new Set<string>(spec.still), upright = new Set<string>(spec.upright), pin = spec.pin;
  // Smooth curve through the corner points, then points at equal distances
  let P: Array<[number, number]> = [];
  const n = LOOP.length / 2, at = (i: number): [number, number] => [LOOP[clamp(i, 0, n - 1) * 2], LOOP[clamp(i, 0, n - 1) * 2 + 1]];
  for (let i = 0; i + 1 < n; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < 60; k++) {
      const t = k / 60, q = (j: 0 | 1): number => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t);
      P.push([q(0), q(1)]);
    }
  }
  P.push(at(n - 1));
  if (spec.wind) P = winding(P, spec as CourseSpec<string>);
  // Small bends that a digger would leave around big trees
  const st: Station[] = [];
  const whole = pin ? P.reduce((v, p, i) => (i ? v + Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) : 0), 0) : Infinity;
  let run = 0, next = 0;
  for (let i = 0; i + 1 < P.length; i++) {
    const [ax, az] = P[i], [bx, bz] = P[i + 1], l = Math.hypot(bx - ax, bz - az);
    while (next <= run + l) {
      const t = (next - run) / l, w = Math.min(1, next / 120, (whole - next) / 120), tx = (bx - ax) / l, tz = (bz - az) / l, o = (valueNoise(next * 0.013, 5.5) - 0.5) * 26 * w;
      st.push({ x: ax + (bx - ax) * t - tz * o, z: az + (bz - az) * t + tx * o, y: 0, s: next, tx, tz, hw: CAMP_W, cb: 0 });
      next += STEP;
    }
    run += l;
  }
  if (pin) { const [x, z] = P[P.length - 1], l = st[st.length - 1]; if (Math.hypot(l.x - x, l.z - z) < 2) st.pop(); st.push({ ...l, x, z }); }
  if (spec.straight !== undefined) {
    const m = Math.round(spec.straight / STEP), k = Math.round(16 / STEP), a = st[m - k], b = st[m + k], l = Math.hypot(b.x - a.x, b.z - a.z), cx = (a.x + b.x) / 2, cz = (a.z + b.z) / 2, tx = (b.x - a.x) / l, tz = (b.z - a.z) / l;
    for (const p of st) {
      const d = p.s - spec.straight, w = 1 - smooth(22, 75, Math.abs(d));
      if (w > 0) { p.x += (cx + tx * d - p.x) * w; p.z += (cz + tz * d - p.z) * w; }
    }
  }
  let s = 0;
  for (let i = 0; i < st.length; i++) {
    const a = st[Math.max(0, i - 1)], b = st[Math.min(st.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    if (i) s += Math.hypot(st[i].x - a.x, st[i].z - a.z);
    st[i].s = s;
    st[i].tx = (b.x - a.x) / l;
    st[i].tz = (b.z - a.z) / l;
  }
  const total = PLAN.reduce((v, p) => v + p[2], 0), sections: TrailSection<K>[] = [];
  let from = 0;
  PLAN.forEach(([kind, name, len, level, tip], i) => { const to = from + (len / total) * s; sections.push({ id: `b${i}`, name, kind, level, tip, from, to }); from = to; });

  // Height: the land along the way, smoothed, never steeper than the stretch allows
  for (const p of st) p.y = land(p.x, p.z);
  const kindAt = (v: number): K => (sections.find((q) => v < q.to) ?? sections[sections.length - 1]).kind;
  const kinds = st.map((p) => kindAt(p.s)), y = st.map((p) => p.y);
  const blur = (passes: number) => { for (let k = 0; k < passes; k++) for (let i = 1; i + 1 < y.length; i++) y[i] = (y[i - 1] + 2 * y[i] + y[i + 1]) / 4; };
  blur(60);
  // Water needs level ground: these stretches keep one height and the way on both sides adapts.
  const fixed = kinds.map((k) => still.has(k));
  for (const [n, q] of sections.entries()) if (still.has(q.kind)) {
    const own = st.map((p, i) => i).filter((i) => kinds[i] === q.kind && st[i].s >= q.from && st[i].s < q.to), mean = spec.levels?.[n] ?? own.reduce((v, i) => v + y[i], 0) / own.length;
    for (const i of own) y[i] = mean;
  }
  if (pin) st.forEach((p, i) => { if (p.s < 25 || p.s > s - 25) { fixed[i] = true; y[i] = pin[p.s < 25 ? 0 : 1]; } });
  // Both loops below run thousands of times, so the limits are looked up once
  const mild = kinds.map((k) => gentle[k] ?? 0.19), most = kinds.map((k) => upTo[k] ?? 0.19), run6 = st.map((p, i) => (i + 1 < st.length ? st[i + 1].s - p.s : 0)), snowy = spec.snowLine !== undefined;
  for (let k = 0; k < 4000; k++) {
    let bad = 0;
    for (let i = 0; i + 1 < y.length; i++) {
      const g = mild[i];
      const m = g * run6[i], d = y[i + 1] - y[i], over = Math.abs(d) - m;
      if (over > 1e-3) { const e = over * Math.sign(d), a = fixed[i] ? 0 : fixed[i + 1] ? 1 : 0.5; y[i] += e * a; if (!fixed[i + 1]) y[i + 1] -= e * (1 - a); bad = Math.max(bad, over); }
    }
    if (bad < 0.01) break;
  }
  blur(3);
  // Ups and downs on top of that. They die away before water, logs and both ends of the course.
  const soft = (v: number[], passes: number): number[] => { for (let k = 0; k < passes; k++) v = v.map((c, i) => (v[Math.max(0, i - 1)] + 2 * c + v[Math.min(v.length - 1, i + 1)]) / 4); return v; };
  const ends = (v: number, r: number): number => smooth(r, r + 60, v) * (1 - smooth(s - r - 60, s - r, v));
  const amp = soft(st.map((p, i) => (waveOf[kinds[i]]?.[0] ?? 0) * (0.7 + 0.6 * valueNoise(p.s * 0.011, 6.2)) * ends(p.s, 60)), 6);
  let phase = 0;
  st.forEach((p, i) => {
    if (i) phase += (6.2832 * (p.s - st[i - 1].s)) / ((waveOf[kinds[i]]?.[1] ?? 80) * (0.85 + 0.3 * valueNoise(p.s * 0.008, 2.4)));
    y[i] += fixed[i] ? 0 : amp[i] * Math.sin(phase);
  });
  // Uphill the ground decides what can still be driven; downhill may be steeper.
  for (let k = 0; k < 4000; k++) {
    let bad = 0;
    for (let i = 0; i + 1 < y.length; i++) {
      const slick = snowy ? smooth(SNOW_LINE - 60, SNOW_LINE + 10, y[i]) : 0, g = Math.min(most[i], 0.30 - 0.19 * slick);
      const rise = y[i + 1] - y[i], over = rise - g * run6[i];
      // The other way round this is uphill, too.
      const back = pin ? -rise - g * run6[i] : 0;
      if (back > 1e-3) { const a = fixed[i] ? 0 : fixed[i + 1] ? 1 : 0.5; y[i] -= back * a; if (!fixed[i + 1]) y[i + 1] += back * (1 - a); bad = Math.max(bad, back); }
      if (over > 1e-3) { const a = fixed[i] ? 0 : fixed[i + 1] ? 1 : 0.5; y[i] += over * a; if (!fixed[i + 1]) y[i + 1] -= over * (1 - a); bad = Math.max(bad, over); }
    }
    if (bad < 0.01) break;
  }
  st.forEach((p, i) => { p.y = fixed[i] ? y[i] : (y[Math.max(0, i - 1)] + 2 * y[i] + y[Math.min(y.length - 1, i + 1)]) / 4; });

  // Cross-slope: the hillside stretches lean the way the mountain does, bends are banked, the rest is never quite level.
  const lean = (p: Station): number => land(p.x - p.tz * 14, p.z + p.tx * 14) - land(p.x + p.tz * 14, p.z - p.tx * 14);
  const cross = st.map((p, i) => {
    const k: string = kinds[i], q = sections.find((v) => p.s < v.to) ?? sections[sections.length - 1], a = st[Math.max(0, i - 2)], b = st[Math.min(st.length - 1, i + 2)];
    if (still.has(k) || upright.has(k)) return 0;
    if (k === 'side') {
      // One direction for about 130 m, then the other side of the hill may come
      const n = Math.max(1, Math.round((q.to - q.from) / 130)), w = (q.to - q.from) / n, block = q.from + Math.floor((p.s - q.from) / w) * w;
      let sum = 0;
      for (const o of st) if (o.s >= block && o.s < block + w) sum += lean(o);
      return Math.sign(sum || 1) * (0.29 + 0.09 * valueNoise(p.s * 0.03, 4.4)) * smooth(q.from + 6, q.from + 34, p.s) * (1 - smooth(q.to - 34, q.to - 6, p.s));
    }
    if (k === 'flow') return clamp(-(((b.tx - a.tx) * -p.tz + (b.tz - a.tz) * p.tx) / (b.s - a.s || 1)) * 9, -0.15, 0.15);
    return (valueNoise(p.s * 0.017, 7.9) - 0.5) * (k === 'snow' || k === 'deepsnow' || k === 'icedown' ? 0.16 : k === 'climb' ? 0.22 : 0.30);
  });
  // On snow spinning wheels slide down any slope, so the way is nearly level there.
  const level = soft(cross, 3);
  st.forEach((p, i) => { p.cb = fixed[i] ? 0 : level[i] * ends(p.s, 40) * (1 - 0.88 * smooth(SNOW_LINE - 60, SNOW_LINE + 5, p.y)); });

  // Width: one truck wide, with a passing place at every start of a stretch and now and then in between
  const bendAt = (i: number): number => { const a = st[Math.max(0, i - 1)], b = st[Math.min(st.length - 1, i + 1)]; return Math.abs(a.tx * b.tz - a.tz * b.tx); };
  const wide = st.map((p, i) => {
    if (p.s < 60 || p.s > s - 60) return CAMP_W;
    const q = sections.find((v) => p.s < v.to) ?? sections[sections.length - 1], v = p.s - q.from, n = Math.max(1, Math.round((q.to - q.from) / PASS_EVERY)), gap = (q.to - q.from) / n, near = Math.abs(v - Math.round(v / gap) * gap);
    const own = widthOf[kinds[i]] + (valueNoise(p.s * 0.035, 1.2) - 0.5) * 0.3;
    return own + (Math.max(own, PASS_W) - own) * (1 - smooth(9, 21, near)) + (spec.wind ? 0.55 * smooth(0.12, 0.34, bendAt(i)) : 0);
  });
  soft(wide, 1).forEach((w, i) => { st[i].hw = w; });
  return { st, length: s, sections };
}

/** Bicubic lookup on a regular height grid */
export class Heights {
  readonly v: Float32Array;
  constructor(readonly x0: number, readonly z0: number, readonly cell: number, readonly n: number, f: (x: number, z: number) => number) {
    this.v = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) this.v[j * n + i] = f(x0 + i * cell, z0 + j * cell);
  }
  at(x: number, z: number): number {
    const n = this.n, u = clamp((x - this.x0) / this.cell, 1, n - 3.001), w = clamp((z - this.z0) / this.cell, 1, n - 3.001), ix = u | 0, iz = w | 0, fx = u - ix, fz = w - iz, V = this.v;
    const c = (a: number, b: number, d: number, e: number, t: number): number => b + 0.5 * t * (d - a + t * (2 * a - 5 * b + 4 * d - e + t * (3 * (b - d) + e - a)));
    const row = (j: number): number => { const o = (iz + j) * n + ix; return c(V[o - 1], V[o], V[o + 1], V[o + 2], fx); };
    return c(row(-1), row(0), row(1), row(2), fz);
  }
}

/** `d` distance to the middle of the way, `lat` the same with a sign, `hw` half width of the way there */
export interface TrailFix { s: number; lat: number; d: number; hw: number }

/** A course as the open world, the timing and the menu see it */
export abstract class TrailCourse<K extends string = string> implements WorldTheme {
  abstract readonly mapId: MapId;
  /** Name for the map screen */
  abstract readonly title: string;
  abstract readonly dem: KonyaaltiMapJson['dem'];
  abstract readonly pines: number;
  abstract readonly snowLine: number;
  readonly length: number;
  readonly sections: TrailSection<K>[];
  readonly winchAnchors: WinchAnchor[] = [];
  readonly obstacles: Obstacle[] = [];
  /** Trees close beside the course: x, z, yaw, scale */
  readonly edgeTrees: Array<[number, number, number, number]> = [];
  protected readonly st: Station[];
  private readonly grid = new Map<number, number[]>();

  /** `net` = the network of roads when the course is a region instead of one way round */
  constructor(spec: CourseSpec<K> | Laid<K>, readonly net: RegionNet<any> | null = null) {
    const { st, length, sections } = 'st' in spec ? spec : layCourse(spec);
    this.st = st;
    this.length = length;
    this.sections = sections;
    st.forEach((p, i) => {
      for (let j = Math.floor((p.z - 20) / 32); j <= Math.floor((p.z + 20) / 32); j++) for (let k = Math.floor((p.x - 20) / 32); k <= Math.floor((p.x + 20) / 32); k++) {
        const key = (k + 512) * 1024 + j + 512, l = this.grid.get(key);
        if (l) l.push(i); else this.grid.set(key, [i]);
      }
    });
    net?.bind(this);
  }

  abstract height(x: number, z: number): number;
  abstract biome(x: number, z: number, y: number, slope: number, b: Biome): void;
  abstract shape(x: number, z: number, out: NearBase): void;
  abstract cover(x: number, z: number, y: number): number;
  /** Distance to the open ground of a camp or a place, negative inside */
  abstract campGap(x: number, z: number): number;
  abstract decorate(group: THREE.Group, top: (x: number, z: number) => number, water: THREE.Material): { geos: THREE.BufferGeometry[]; mats: THREE.Material[]; textures: THREE.Texture[] };

  /** The river next to this place; the result is reused by the next call */
  waterAt(x: number, z: number): StreamFix | null { return this.net?.river?.fix(x, z) ?? null; }
  /** Room beside the way for several trucks */
  open(s: number): boolean { return s < 60; }

  /** Share of the bank beside the way: none at the ends */
  protected rim(s: number): number { return this.net ? this.net.rim(s) : smooth(50, 80, s) * (1 - smooth(this.length - 80, this.length - 50, s)); }
  /** Between two roads of a network the count jumps */
  mireAt(x: number, z: number): number { return this.net ? this.net.inMire(x, z) * this.net.hard : 0; }
  slickAt(x: number, z: number): number { return this.net ? this.net.inSlick(x, z) : 0; }
  gap(s: number): boolean { return this.net !== null && this.net.gap(s); }

  sectionAt(s: number): TrailSection<K> {
    const S = this.sections;
    let a = 0, b = S.length - 1;
    while (a < b) { const m = (a + b) >> 1; if (s < S[m].to) b = m; else a = m + 1; }
    return S[a];
  }

  pointAt(s: number, lat = 0): { x: number; z: number; y: number; heading: number } {
    const S = this.st;
    let a = 0, b = S.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (S[m].s <= s) a = m; else b = m; }
    const p = S[a], q = S[b], t = clamp((s - p.s) / (q.s - p.s || 1), 0, 1);
    return { x: p.x + (q.x - p.x) * t - p.tz * lat, z: p.z + (q.z - p.z) * t + p.tx * lat, y: p.y + (q.y - p.y) * t, heading: Math.atan2(p.tx, p.tz) };
  }

  /** Half width of the way at `s` */
  widthAt(s: number): number {
    const S = this.st;
    let a = 0, b = S.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (S[m].s <= s) a = m; else b = m; }
    return S[a].hw + (S[b].hw - S[a].hw) * clamp((s - S[a].s) / (S[b].s - S[a].s || 1), 0, 1);
  }

  /** Where on the course a point lies; null further than about 20 m from it. */
  fix(x: number, z: number): TrailFix | null {
    const l = this.grid.get((Math.floor(x / 32) + 512) * 1024 + Math.floor(z / 32) + 512);
    if (!l) return null;
    const S = this.st;
    let best = -1, bd = 26 * 26;
    for (const i of l) { const d = (S[i].x - x) ** 2 + (S[i].z - z) ** 2; if (d < bd) { bd = d; best = i; } }
    if (best < 0) return null;
    let out: TrailFix | null = null;
    for (const i of [best - 1, best]) {
      const a = S[i], b = S[i + 1];
      // Between two roads of a network the count jumps
      if (!a || !b || b.s - a.s > 100) continue;
      const dx = b.x - a.x, dz = b.z - a.z, L = dx * dx + dz * dz, t = clamp(((x - a.x) * dx + (z - a.z) * dz) / L, 0, 1), ex = x - a.x - dx * t, ez = z - a.z - dz * t, d = Math.sqrt(ex * ex + ez * ez);
      if (!out || d < out.d) out = { s: a.s + (b.s - a.s) * t, d, hw: a.hw + (b.hw - a.hw) * t, lat: ((z - a.z) * dx - (x - a.x) * dz) / Math.sqrt(L) };
    }
    return out;
  }

  /** Strength of the current stretch here: fades in along the way and out beside the track */
  protected strength(q: TrailSection<K>, f: TrailFix, wide = 0.6): number {
    return smooth(q.from, q.from + 14, f.s) * (1 - smooth(q.to - 14, q.to, f.s)) * (1 - smooth(f.hw + wide, f.hw + wide + 1.8, f.d));
  }

  /** Map data in the form the open world reads */
  mapData(): KonyaaltiMapJson {
    const route: number[] = [], w: number[] = [], c: number[] = [];
    for (let i = 0; i < this.st.length; i += 2) { const p = this.st[i]; route.push(p.x, p.y, p.z); w.push(p.hw); c.push(p.cb); }
    const last = this.st[this.st.length - 1];
    route.push(last.x + last.tx * 3, last.y, last.z + last.tz * 3);
    w.push(last.hw);
    c.push(0);
    return {
      meta: { title: this.title, source: '', originLat: 0, originLon: 0, totalKm: this.length / 1000, roadCount: 1, routeVerts: w.length, generatedAt: '' },
      dem: this.dem, route, routeW: w, routeC: c, roads: [],
      checkpoints: this.sections.map((q, i) => {
        const p = this.pointAt(i === 0 ? 4 : q.from + 3);
        return { id: i === 0 ? 'kamp' : q.id, nameTr: q.name, x: p.x, y: p.y, z: p.z, headingRad: p.heading, distKm: q.from / 1000, altM: Math.round(p.y) };
      })
    };
  }
}

/** Entries of the menu: the start line first, then every stretch with its level */
export const spawnList = (plan: CourseSpec<string>['plan'], start: string): Array<[string, string]> =>
  plan.map(([, name, , level], i) => [i ? `b${i}` : 'kamp', `${['', '🟢', '🟡', '🟠', '🔴'][level]} ${i ? name : start}`]);
