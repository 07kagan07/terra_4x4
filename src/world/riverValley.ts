import { valueNoise } from './nearGround';
import { Heights, clamp, layCourse, smooth, type CourseSpec } from './trailCourse';

/**
 * The land of the rainy valley. The river comes first: its line is laid along the way where that runs in the water and
 * straight across it at the fords, its level only ever falls, and the hills are built up from that level. So the water
 * lies in its bed everywhere by construction.
 */

/** `w` half width of the water, `depth` in the middle, `calm` 1 where the way is close and the bed is kept shallow,
 * `bank` slope beside the water, `isle` 1 where a gravel island splits it */
interface Drop { x: number; z: number; s: number; level: number; w: number; depth: number; bank: number; calm: number; isle: number; tx: number; tz: number }
export interface StreamFix { d: number; lat: number; s: number; level: number; w: number; depth: number; bank: number; calm: number; isle: number }

/** One watercourse, points in the direction it flows */
export class Stream {
  readonly pts: Drop[] = [];
  private readonly grid = new Map<number, number[]>();
  private x0 = 1e9;
  private x1 = -1e9;
  private z0 = 1e9;
  private z1 = -1e9;
  constructor(line: Array<[number, number]>, readonly step = 6) {
    // Smooth curve through the corner points, then points at equal distances
    const P: Array<[number, number]> = [], n = line.length, at = (i: number) => line[clamp(i, 0, n - 1)];
    for (let i = 0; i + 1 < n; i++) {
      const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
      // Knots by distance: the corners are unevenly spaced and would overshoot otherwise.
      const t1 = Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])) || 1e-3, t2 = t1 + (Math.sqrt(Math.hypot(c[0] - b[0], c[1] - b[1])) || 1e-3), t3 = t2 + (Math.sqrt(Math.hypot(d[0] - c[0], d[1] - c[1])) || 1e-3);
      const m = (k: 0 | 1, t: number): number => {
        const A1 = a[k] * (t1 - t) / t1 + b[k] * t / t1, A2 = b[k] * (t2 - t) / (t2 - t1) + c[k] * (t - t1) / (t2 - t1), A3 = c[k] * (t3 - t) / (t3 - t2) + d[k] * (t - t2) / (t3 - t2);
        const B1 = A1 * (t2 - t) / t2 + A2 * t / t2, B2 = A2 * (t3 - t) / (t3 - t1) + A3 * (t - t1) / (t3 - t1);
        return B1 * (t2 - t) / (t2 - t1) + B2 * (t - t1) / (t2 - t1);
      };
      for (let k = 0; k < 40; k++) P.push([m(0, t1 + ((t2 - t1) * k) / 40), m(1, t1 + ((t2 - t1) * k) / 40)]);
    }
    P.push(at(n - 1));
    let run = 0, next = 0;
    for (let i = 0; i + 1 < P.length; i++) {
      const [ax, az] = P[i], [bx, bz] = P[i + 1], l = Math.hypot(bx - ax, bz - az);
      while (next <= run + l && l > 0) {
        const t = (next - run) / l;
        this.pts.push({ x: ax + (bx - ax) * t, z: az + (bz - az) * t, s: next, level: 0, w: 7, depth: 1, bank: 0.12, calm: 0, isle: 0, tx: (bx - ax) / l, tz: (bz - az) / l });
        next += step;
      }
      run += l;
    }
    const p = this.pts;
    for (let i = 0; i < p.length; i++) {
      const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      p[i].tx = (b.x - a.x) / l;
      p[i].tz = (b.z - a.z) / l;
    }
    for (const q of p) { this.x0 = Math.min(this.x0, q.x - 36); this.x1 = Math.max(this.x1, q.x + 36); this.z0 = Math.min(this.z0, q.z - 36); this.z1 = Math.max(this.z1, q.z + 36); }
    p.forEach((q, i) => {
      for (let j = Math.floor((q.z - 36) / 32); j <= Math.floor((q.z + 36) / 32); j++) for (let k = Math.floor((q.x - 36) / 32); k <= Math.floor((q.x + 36) / 32); k++) {
        const key = (k + 512) * 1024 + j + 512, l = this.grid.get(key);
        if (l) l.push(i, q.x, q.z); else this.grid.set(key, [i, q.x, q.z]);
      }
    });
  }

  private lastX = NaN;
  private lastZ = NaN;
  private last = -1;
  private readonly out: StreamFix = { d: 0, lat: 0, s: 0, level: 0, w: 0, depth: 0, bank: 0, calm: 0, isle: 0 };
  /** Nearest place of the water, null further than about 35 m from it. The result is reused by the next call. */
  fix(x: number, z: number): StreamFix | null {
    if (x < this.x0 || x > this.x1 || z < this.z0 || z > this.z1) return null;
    const l = this.grid.get((Math.floor(x / 32) + 512) * 1024 + Math.floor(z / 32) + 512);
    if (!l) return null;
    const S = this.pts;
    // Height, soil and plants of one place are asked for one after the other.
    let best = x === this.lastX && z === this.lastZ ? this.last : -1, bd = 36 * 36;
    if (best < 0) for (let k = 0; k < l.length; k += 3) { const u = l[k + 1] - x, v = l[k + 2] - z, d = u * u + v * v; if (d < bd) { bd = d; best = l[k]; } }
    if (best < 0) return null;
    this.lastX = x; this.lastZ = z; this.last = best;
    const o = this.out;
    let got = false;
    for (let i = best - 1; i <= best; i++) {
      const a = S[i], b = S[i + 1];
      if (!a || !b) continue;
      const dx = b.x - a.x, dz = b.z - a.z, L = dx * dx + dz * dz, t = clamp(((x - a.x) * dx + (z - a.z) * dz) / L, 0, 1), d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
      if (got && d >= o.d) continue;
      got = true;
      o.d = d;
      o.lat = ((z - a.z) * dx - (x - a.x) * dz) / Math.sqrt(L);
      o.s = a.s + (b.s - a.s) * t;
      o.level = a.level + (b.level - a.level) * t;
      o.w = a.w + (b.w - a.w) * t;
      o.depth = a.depth + (b.depth - a.depth) * t;
      o.bank = a.bank + (b.bank - a.bank) * t;
      o.calm = a.calm + (b.calm - a.calm) * t;
      o.isle = a.isle + (b.isle - a.isle) * t;
    }
    return got ? o : null;
  }
}

/** Water, gravel and foot of the bank: height of the ground across a stream */
export function bedAt(f: StreamFix, x: number, z: number): number {
  const rough = (valueNoise(x * 0.55, z * 0.55) - 0.5) * (0.10 + 0.22 * (1 - f.calm)) + (valueNoise(x * 0.16 + 4, z * 0.16) - 0.5) * 0.16;
  if (f.d < f.w) {
    const u = f.d / f.w, h = Math.min(f.level - 0.02 * (1 - u), f.level - f.depth * Math.pow(1 - u * u, 0.7) + rough * (1 - u * u));
    return f.isle > 0 ? h + f.isle * (f.level + 0.3 - h) * (1 - smooth(1.2, 4.6, f.d + rough * 3)) : h;
  }
  const e = f.d - f.w;
  return f.level + f.bank * e + (rough + 0.1) * 0.35 * smooth(1.5, 4, e);
}

export interface Knot { at?: [number, number]; cross?: [number, number, number, number?]; bed?: [number, number, number]; isle?: boolean }

export interface Valley { river: Stream; land: (x: number, z: number) => number; pool: { x: number; z: number; level: number; tx: number; tz: number } }

/** Height of the step the waterfall drops over */
export const FALL = 19;
/** From the foot of the waterfall to the middle of the pool (m) */
const POOL = 27;
/** Radius of the rock basin around the pool below it */
export const BASIN = 34;

/**
 * `knots` in the direction of the flow. `cross: [section, share, side, skew]` runs across the way there, turned by `skew` radians, `bed: [section, from, to]`
 * follows it. The first knot is the pool under the waterfall.
 */
export function buildValley<K extends string>(spec: CourseSpec<K>, knots: Knot[]): Valley {
  const flat = layCourse({ ...spec, land: () => 0, waveOf: {} }), S = flat.st, near = (s: number) => S[clamp(Math.round((s / flat.length) * (S.length - 1)), 0, S.length - 1)];
  const line: Array<[number, number]> = [];
  for (const k of knots) {
    if (k.at) line.push(k.at);
    else if (k.cross) {
      const q = flat.sections[k.cross[0]], p = near(q.from + (q.to - q.from) * k.cross[1]), e = k.cross[2], a = Math.atan2(p.tx * e, -p.tz * e) + (k.cross[3] ?? 0);
      for (const r of [-40, -14, 14, 40]) line.push([p.x + Math.cos(a) * r, p.z + Math.sin(a) * r]);
    } else if (k.bed) {
      // The way wanders from one shore to the other.
      const q = flat.sections[k.bed[0]], a = q.from + (q.to - q.from) * k.bed[1], b = q.from + (q.to - q.from) * k.bed[2], n = Math.round(Math.abs(b - a) / 26);
      for (let i = 0; i <= n; i++) { const s = a + ((b - a) * i) / n, p = near(s), o = Math.sin(i * 1.05) * 3.6 * Math.min(1, i / 3, (n - i) / 3); line.push([p.x - p.tz * o, p.z + p.tx * o]); }
    }
  }
  // The pool under the waterfall: the river begins at the foot of the rock.
  { const [a, b] = line, l = Math.hypot(a[0] - b[0], a[1] - b[1]); line.unshift([a[0] + ((a[0] - b[0]) / l) * POOL, a[1] + ((a[1] - b[1]) / l) * POOL]); }
  const river = new Stream(line), R = river.pts, split = flat.sections.map((q, i) => [q, knots.find((k) => k.cross?.[0] === i && k.isle)] as const).filter((v) => v[1]).map(([q]) => near((q.from + q.to) / 2));
  // How close the way comes, and from that how shallow and how flat the river has to be
  for (const p of R) {
    let d = 1e9;
    for (const q of S) d = Math.min(d, (q.x - p.x) ** 2 + (q.z - p.z) ** 2);
    d = Math.sqrt(d);
    p.calm = 1 - smooth(14, 44, d);
    const n = valueNoise(p.s * 0.012, 2.2), m = valueNoise(p.s * 0.035, 8.1);
    const start = smooth(POOL * 1.2, POOL * 2.2, p.s);
    p.w = (6.2 + 2.6 * n + 1.6 * m) * start + (4.5 + 13 * Math.sin(Math.PI * clamp(p.s / (POOL * 2), 0, 0.6))) * (1 - start) + p.calm * 0.8;
    p.depth = (0.30 + 0.11 * m) * p.calm + (0.75 + 0.7 * n) * (1 - p.calm);
    p.bank = 0.12;
    for (const q of split) p.isle = Math.max(p.isle, 1 - smooth(20, 44, Math.hypot(q.x - p.x, q.z - p.z)));
    p.w += p.isle * 5.5;
  }
  // The level rises upstream, hardly at all where trucks drive in the water, in rapids elsewhere.
  let y = LOW;
  for (let i = R.length - 1; i >= 0; i--) {
    const p = R[i];
    if (i + 1 < R.length) y += (R[i + 1].s - p.s) * (p.s < 90 ? 0 : p.calm * 0.007 + (1 - p.calm) * (0.012 + 0.030 * smooth(0.5, 0.75, valueNoise(p.s * 0.009, 5.5))) * (p.z > 700 ? 0.55 : 1));
    p.level = y;
  }
  const top = R[Math.round(POOL / river.step)], pool = { x: top.x, z: top.z, level: top.level, tx: top.tx, tz: top.tz };
  // Level of the valley floor and distance from the river, everywhere
  const some = R.filter((_, i) => i % 7 === 0), x0 = -8000, z0 = -9300, cell = 64, n = 251, far = new Float32Array(n * n);
  const floor = new Heights(x0, z0, cell, n, (x, z) => {
    let a = 0, b = 0, d = 1e12;
    for (const p of some) { const q = (p.x - x) ** 2 + (p.z - z) ** 2, w = 1 / ((q + 900) * (q + 900)); a += w; b += w * p.level; if (q < d) d = q; }
    far[Math.round((z - z0) / cell) * n + Math.round((x - x0) / cell)] = Math.sqrt(d);
    return b / a;
  });
  const dist = new Heights(x0, z0, cell, n, (x, z) => far[Math.round((z - z0) / cell) * n + Math.round((x - x0) / cell)]);
  const g = (x: number, z: number, cx: number, cz: number, r: number): number => Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (2 * r * r));
  const land = (x: number, z: number): number => {
    const d = Math.max(0, dist.at(x, z)), L = floor.at(x, z), hill = smooth(45, 420, d);
    const ridge = (f: number, o: number): number => 1 - Math.abs(valueNoise(x * f + o, z * f - o) * 2 - 1);
    let h = L + 1.75 + 205 * smooth(50, 1750, d) + 26 * smooth(60, 260, d);
    h += hill * ((valueNoise(x * 0.0019 + 7.7, z * 0.0019) - 0.5) * 58 + (valueNoise(x * 0.0061, z * 0.0061 + 3.1) - 0.5) * 15) + smooth(35, 160, d) * (valueNoise(x * 0.015 + 1.9, z * 0.015) - 0.5) * 9;
    // The yayla: a broad, gently rolling shoulder
    const flat2 = smooth(0.25, 0.75, g(x, z, YAYLA[0], YAYLA[1], 420));
    h += (YAYLA_Y + (valueNoise(x * 0.007, z * 0.007 + 1.4) - 0.5) * 13 + (valueNoise(x * 0.021 + 2, z * 0.021) - 0.5) * 3 - h) * flat2;
    // The step the waterfall drops over, around the pool and open downstream
    const r = Math.hypot(x - pool.x, z - pool.z);
    if (r < 330) h += (FALL * 0.4) * smooth(BASIN + 14, BASIN + 60, r) * smooth(-0.35, 0.3, -((x - pool.x) * pool.tx + (z - pool.z) * pool.tz) / (r || 1)) * (1 - smooth(60, 330, r));
    // High ranges all around keep the end of the map out of sight; the river leaves through a gorge.
    const wall = smooth(2500, 5600, Math.hypot(x - 300, z + 1700)) * smooth(70, 900, d);
    return h + wall * (330 + 620 * ridge(0.00042, 11.3) + 260 * ridge(0.0013, 4.1));
  };
  return { river, land, pool };
}

/** Level of the river where it leaves the map */
const LOW = 400;
/** Middle of the highland pasture and its height */
export const YAYLA: [number, number] = [1520, -2560];
export const YAYLA_Y = 690;
