/**
 * What the built-up area looks like from the ground's point of view: where the town is, how high the land lies between
 * its streets, and what is paved. Everything else about the town (houses, pavements, furniture) reads it from here.
 */

/** public/maps/konyaalti_city.json; coordinates in decimetres. */
export interface CityJson {
  /** lanes of `roads[i]` / of every route point; negative = one-way */
  roadLanes: Record<string, number>;
  routeLanes: number[];
  service: number[][];
  /** k: 0 flats, 1 house, 2 greenhouse, 3 industrial, 4 mosque, 5 public, 6 retail, 7 canopy */
  buildings: Array<{ p: number[]; h: number; k: number; hotel?: 1 }>;
  /** x, z: middle of the shop front; nx, nz: outward normal x 1000; g: 1 pharmacy 2 bank 3 food 4 grocery 5 other */
  shops: Array<{ x: number; z: number; nx: number; nz: number; w: number; n: string; g: number }>;
  crossings: Array<[number, number, number]>;
  pts: Record<'signal' | 'tree' | 'bench' | 'fountain' | 'playground' | 'taxi', number[]>;
  stops: Array<{ x: number; z: number; n: string }>;
  fuel: Array<{ x: number; z: number; n: string }>;
  areas: Array<{ k: AreaKind; p: number[] }>;
  paths: number[][];
}
export type AreaKind = 'park' | 'parking' | 'plaza' | 'pitch' | 'court' | 'playground' | 'pool' | 'orchard' | 'island';

export interface CityBuilding {
  /** outline in metres, x0 z0 x1 z1 ... ; the outward normal of an edge (dx, dz) is (dz, -dx) */
  p: Float32Array;
  h: number;
  k: number;
  hotel: boolean;
  cx: number;
  cz: number;
  r: number;
  id: number;
}

interface CityArea { k: AreaKind; p: Float32Array; x0: number; z0: number; x1: number; z1: number }

/** Height of a kerb above the tarmac (m) */
export const KERB = 0.13;
const MASK_CELL = 40;
const LIFT_CELL = 16;
const HASH = 32;
/** Paved strip around every house (m) */
export const APRON = 1.5;

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Width of the pavement beside a road of this class (m) */
export function walkWidth(roadClass: number): number {
  return roadClass === 0 ? 3 : roadClass === 1 ? 2.5 : roadClass === 2 ? 1.6 : 0;
}

/** Bilinear lookup table on a regular grid; 0 outside. */
class Field {
  readonly nx: number;
  readonly nz: number;
  readonly v: Float32Array;
  constructor(readonly x0: number, readonly z0: number, x1: number, z1: number, readonly cell: number) {
    this.nx = Math.ceil((x1 - x0) / cell) + 1;
    this.nz = Math.ceil((z1 - z0) / cell) + 1;
    this.v = new Float32Array(this.nx * this.nz);
  }
  at(x: number, z: number): number {
    const u = (x - this.x0) / this.cell, w = (z - this.z0) / this.cell;
    if (u < 0 || w < 0 || u >= this.nx - 1 || w >= this.nz - 1) return 0;
    const ix = u | 0, iz = w | 0, fx = u - ix, fz = w - iz, o = iz * this.nx + ix, V = this.v;
    return (V[o] * (1 - fx) + V[o + 1] * fx) * (1 - fz) + (V[o + this.nx] * (1 - fx) + V[o + this.nx + 1] * fx) * fz;
  }
  add(x: number, z: number, a: number): void {
    const ix = Math.round((x - this.x0) / this.cell), iz = Math.round((z - this.z0) / this.cell);
    if (ix >= 0 && iz >= 0 && ix < this.nx && iz < this.nz) this.v[iz * this.nx + ix] += a;
  }
  blur(passes: number): void {
    const t = new Float32Array(this.v.length), { nx, nz, v } = this;
    for (let p = 0; p < passes; p++) {
      for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
        const o = z * nx + x;
        t[o] = v[o] * 0.5 + (v[z * nx + Math.max(0, x - 1)] + v[z * nx + Math.min(nx - 1, x + 1)]) * 0.25;
      }
      for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
        const o = z * nx + x;
        v[o] = t[o] * 0.5 + (t[Math.max(0, z - 1) * nx + x] + t[Math.min(nz - 1, z + 1) * nx + x]) * 0.25;
      }
    }
  }
}

export class CityPlan {
  buildings: CityBuilding[] = [];
  /** Shop fronts, moved along with their houses */
  readonly shops: CityJson['shops'];
  readonly bounds: { x0: number; z0: number; x1: number; z1: number };
  private readonly mask: Field;
  private readonly lifts: Field;
  private readonly areas: CityArea[] = [];
  private readonly areaGrid = new Map<number, number[]>();
  private readonly houseGrid = new Map<number, number[]>();

  constructor(readonly data: CityJson) {
    this.shops = data.shops.map((s) => ({ ...s }));
    const b = { x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
    data.buildings.forEach((s, id) => {
      const p = Float32Array.from(s.p, (v) => v / 10), n = p.length / 2;
      let cx = 0, cz = 0, r = 0;
      for (let i = 0; i < n; i++) { cx += p[i * 2] / n; cz += p[i * 2 + 1] / n; }
      for (let i = 0; i < n; i++) r = Math.max(r, Math.hypot(p[i * 2] - cx, p[i * 2 + 1] - cz));
      this.buildings.push({ p, h: s.h / 10, k: s.k, hotel: s.hotel === 1, cx, cz, r, id });
      b.x0 = Math.min(b.x0, cx); b.x1 = Math.max(b.x1, cx); b.z0 = Math.min(b.z0, cz); b.z1 = Math.max(b.z1, cz);
      this.register(this.houseGrid, id, cx - r - 6, cz - r - 6, cx + r + 6, cz + r + 6);
    });
    this.bounds = { x0: b.x0 - 300, z0: b.z0 - 300, x1: b.x1 + 300, z1: b.z1 + 300 };
    const q = this.bounds;
    this.mask = new Field(q.x0, q.z0, q.x1, q.z1, MASK_CELL);
    this.lifts = new Field(q.x0, q.z0, q.x1, q.z1, LIFT_CELL);
    for (const h of this.buildings) if (h.k !== 2 && h.k !== 7) this.mask.add(h.cx, h.cz, h.k === 1 ? 0.7 : 1);
    for (const a of data.areas) {
      const p = Float32Array.from(a.p, (v) => v / 10);
      const c: CityArea = { k: a.k, p, x0: Infinity, z0: Infinity, x1: -Infinity, z1: -Infinity };
      for (let i = 0; i < p.length; i += 2) {
        c.x0 = Math.min(c.x0, p[i]); c.x1 = Math.max(c.x1, p[i]); c.z0 = Math.min(c.z0, p[i + 1]); c.z1 = Math.max(c.z1, p[i + 1]);
      }
      this.register(this.areaGrid, this.areas.length, c.x0, c.z0, c.x1, c.z1);
      this.areas.push(c);
    }
  }

  private key(ix: number, iz: number): number { return (ix + 4096) * 8192 + iz + 4096; }

  private register(grid: Map<number, number[]>, id: number, x0: number, z0: number, x1: number, z1: number): void {
    for (let iz = Math.floor(z0 / HASH); iz <= Math.floor(z1 / HASH); iz++) {
      for (let ix = Math.floor(x0 / HASH); ix <= Math.floor(x1 / HASH); ix++) {
        const k = this.key(ix, iz), l = grid.get(k);
        if (l) l.push(id); else grid.set(k, [id]);
      }
    }
  }

  /** Signed distance from a point to the outline of a house, and the nearest point on it. */
  private wall(b: CityBuilding, x: number, z: number): [number, number, number] {
    const p = b.p;
    let d2 = Infinity, px = 0, pz = 0;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const dx = p[i] - p[j], dz = p[i + 1] - p[j + 1], t = clamp(((x - p[j]) * dx + (z - p[j + 1]) * dz) / (dx * dx + dz * dz || 1), 0, 1), qx = p[j] + dx * t, qz = p[j + 1] + dz * t, e = (x - qx) ** 2 + (z - qz) ** 2;
      if (e < d2) { d2 = e; px = qx; pz = qz; }
    }
    return [inside(p, x, z) ? -Math.sqrt(d2) : Math.sqrt(d2), px, pz];
  }

  /**
   * Streets and houses come from different surveys and overlap by a few metres here and there: such houses step back
   * from the road, and one with nowhere to go is left out. `need` is the room each point of a road asks for.
   */
  clearRoads(points: Array<{ x: number; z: number; need: number }>): void {
    const grid = new Map<number, number[]>();
    points.forEach((p, i) => this.register(grid, i, p.x, p.z, p.x, p.z));
    const gone = new Set<number>();
    for (const b of this.buildings) {
      if (b.k === 7) continue;
      const near = new Set<number>();
      const R = b.r + 20;
      for (let z = b.cz - R; z <= b.cz + R + HASH; z += HASH) for (let x = b.cx - R; x <= b.cx + R + HASH; x += HASH) for (const i of grid.get(this.key(Math.floor(x / HASH), Math.floor(z / HASH))) ?? []) near.add(i);
      if (!near.size) continue;
      let sx = 0, sz = 0, worst = 0;
      for (let k = 0; k < 24; k++) {
        let mx = 0, mz = 0;
        worst = 0;
        for (const i of near) {
          const q = points[i];
          if (Math.hypot(q.x - b.cx, q.z - b.cz) > b.r + q.need) continue;
          const [d, px, pz] = this.wall(b, q.x, q.z), miss = q.need - d;
          if (miss <= worst) continue;
          worst = miss;
          const dx = d < 0 ? b.cx - q.x : px - q.x, dz = d < 0 ? b.cz - q.z : pz - q.z, l = Math.hypot(dx, dz) || 1;
          mx = (dx / l) * Math.min(miss + 0.05, 2.5);
          mz = (dz / l) * Math.min(miss + 0.05, 2.5);
        }
        if (worst < 0.05) break;
        for (let i = 0; i < b.p.length; i += 2) { b.p[i] += mx; b.p[i + 1] += mz; }
        b.cx += mx; b.cz += mz; sx += mx; sz += mz;
      }
      if (worst > 0.7 || Math.hypot(sx, sz) > 11) gone.add(b.id);
      if (sx === 0 && sz === 0) continue;
      for (const s of this.shops) {
        const x = s.x / 10, z = s.z / 10;
        if (Math.hypot(x + sx - b.cx, z + sz - b.cz) > b.r + 2 || Math.abs(this.wall(b, x + sx, z + sz)[0]) > 0.6) continue;
        if (gone.has(b.id)) s.w = 0; else { s.x += sx * 10; s.z += sz * 10; }
      }
    }
    this.buildings = this.buildings.filter((b) => !gone.has(b.id));
    this.houseGrid.clear();
    this.buildings.forEach((b, i) => { b.id = i; this.register(this.houseGrid, i, b.cx - b.r - 6, b.cz - b.r - 6, b.cx + b.r + 6, b.cz + b.r + 6); });
  }

  /**
   * Finishes the plan once the roads are known. `route` is the road everything is levelled to (x, y, z, one-way) and
   * `raw` the height of the bare terrain model.
   */
  level(route: Array<{ x: number; y: number; z: number; main: boolean }>, raw: (x: number, z: number) => number): void {
    const M = this.mask, L = this.lifts;
    for (const p of route) if (p.main) M.add(p.x, p.z, 0.5);
    M.blur(2);
    for (let i = 0; i < M.v.length; i++) M.v[i] = smooth(0.08, 0.3, M.v[i]);
    M.blur(1);

    // The terrain model is 220 m wide per cell and disagrees with the surveyed boulevard by a metre or two, which put
    // every street in a trench. The difference is carried from the boulevard into the blocks around it.
    const sum = new Float32Array(L.v.length), R = 420, k = Math.ceil(R / LIFT_CELL);
    for (const p of route) {
      const diff = p.y - raw(p.x, p.z), ix = Math.round((p.x - L.x0) / LIFT_CELL), iz = Math.round((p.z - L.z0) / LIFT_CELL);
      if (ix < -k || iz < -k || ix > L.nx + k || iz > L.nz + k) continue;
      for (let z = Math.max(0, iz - k); z <= Math.min(L.nz - 1, iz + k); z++) {
        for (let x = Math.max(0, ix - k); x <= Math.min(L.nx - 1, ix + k); x++) {
          const d2 = (L.x0 + x * LIFT_CELL - p.x) ** 2 + (L.z0 + z * LIFT_CELL - p.z) ** 2;
          if (d2 > R * R) continue;
          const w = (1 / (d2 + 200) ** 1.5) * (1 - d2 / (R * R)) ** 2, o = z * L.nx + x;
          sum[o] += w;
          L.v[o] += w * diff;
        }
      }
    }
    const w0 = 1e-8;
    for (let i = 0; i < sum.length; i++) L.v[i] /= sum[i] + w0;
  }

  /** 0 open country .. 1 town */
  urban(x: number, z: number): number { return this.mask.at(x, z); }

  /** Correction of the terrain model (m), without regard to urban() */
  lift(x: number, z: number): number { return this.lifts.at(x, z); }

  /** Mapped area at this point. A pool or pitch wins over the park around it. */
  areaAt(x: number, z: number): AreaKind | null {
    const l = this.areaGrid.get(this.key(Math.floor(x / HASH), Math.floor(z / HASH)));
    if (!l) return null;
    let best: AreaKind | null = null;
    for (const id of l) {
      const a = this.areas[id];
      if (x < a.x0 || x > a.x1 || z < a.z0 || z > a.z1 || !inside(a.p, x, z)) continue;
      if (best === null || best === 'park' || best === 'orchard') best = a.k;
    }
    return best;
  }

  allAreas(): ReadonlyArray<{ k: AreaKind; p: Float32Array; x0: number; z0: number; x1: number; z1: number }> { return this.areas; }

  /** Distance to the nearest wall (m), negative inside a house; 6 when there is none nearby. */
  houseGap(x: number, z: number): number {
    const l = this.houseGrid.get(this.key(Math.floor(x / HASH), Math.floor(z / HASH)));
    let best = 6;
    if (!l) return best;
    for (const id of l) {
      const b = this.buildings[id];
      if (Math.hypot(b.cx - x, b.cz - z) > b.r + best) continue;
      const p = b.p, n = p.length;
      let d2 = Infinity, odd = false;
      for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
        const ax = p[j], az = p[j + 1], bx = p[i], bz = p[i + 1], dx = bx - ax, dz = bz - az;
        const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        d2 = Math.min(d2, (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2);
        if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) odd = !odd;
      }
      const d = odd ? -Math.sqrt(d2) : Math.sqrt(d2);
      if (d < best) best = d;
    }
    return best;
  }
}

export function inside(p: ArrayLike<number>, x: number, z: number): boolean {
  let odd = false;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
    if (p[i + 1] > z !== p[j + 1] > z && x < ((p[j] - p[i]) * (z - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) odd = !odd;
  }
  return odd;
}
