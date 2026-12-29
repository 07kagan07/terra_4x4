import * as THREE from 'three';
import { THROUGH } from '../render/foliage';
import type { GameWorld } from '../world/worldTypes';

type Rand = () => number;
type V3 = THREE.Vector3;
const v3 = (x = 0, y = 0, z = 0): V3 => new THREE.Vector3(x, y, z);
const UP = v3(0, 1, 0);

function rng(seed: number): Rand {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const lattice = (x: number, y: number, z: number): number => { const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return v - Math.floor(v); };
const CELLS = Float32Array.from({ length: 4096 }, (_, i) => lattice(i, 0, 0));
const cell = (i: number, j: number, k: number): number => CELLS[(Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(k, 1274126177)) >>> 20];
/** Smooth noise in space, 0..1 */
function lump(x: number, y: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), f = (t: number): number => t * t * (3 - 2 * t), u = f(x - i), v = f(y - j), w = f(z - k), m = (a: number, b: number, t: number): number => a + (b - a) * t;
  const at = (c: number): number => m(m(cell(i, j, c), cell(i + 1, j, c), u), m(cell(i, j + 1, c), cell(i + 1, j + 1, c), u), v);
  return m(at(k), at(k + 1), w);
}

/** Collects triangles with a colour for every corner point */
class Shape {
  private readonly p: number[] = [];
  private readonly n: number[] = [];
  private readonly t: number[] = [];
  private readonly c: number[] = [];
  private readonly i: number[] = [];
  private readonly h: number[] = [];
  /** Share of the snow that stays on the points to come: thin things carry little */
  holds = 1;
  get count(): number { return this.p.length / 3; }
  add(p: V3, u: number, v: number, c: THREE.Color, dim = 1, n: V3 = UP, whole = 1): number {
    this.p.push(p.x, p.y, p.z); this.n.push(n.x, n.y, n.z); this.t.push(u, v); this.c.push(c.r * dim, c.g * dim, c.b * dim, whole); this.h.push(this.holds);
    return this.count - 1;
  }
  tri(a: number, b: number, c: number): void { this.i.push(a, b, c); }
  quad(a: number, b: number, c: number, d: number): void { this.i.push(a, b, c, b, d, c); }
  /** `snow` = 0..1, lies here all year round; `holds` = this share of any snow stays on it */
  build(ownNormals: boolean, snow: number, holds: number): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry(), f = (a: number[], n: number): THREE.BufferAttribute => new THREE.Float32BufferAttribute(a, n);
    g.setAttribute('position', f(this.p, 3)); g.setAttribute('normal', f(this.n, 3)); g.setAttribute('uv', f(this.t, 2)); g.setAttribute('color', f(this.c, 4));
    g.setAttribute('snowy', f(Array.from({ length: this.count * 2 }, (_, i) => (i & 1 ? holds * this.h[i >> 1] : snow)), 2));
    g.setIndex(this.i);
    if (!ownNormals) g.computeVertexNormals();
    return g;
  }
}

/** A round limb along `path`; `r` = radius at 0..1, `rough` = uneven by this share */
function limb(o: Shape, path: V3[], r: (s: number) => number, sides: number, c: THREE.Color, rough = 0, cut?: THREE.Color, turns = 1): void {
  const side = v3(), over = v3(), dir = v3(), p = v3(), rows: number[] = [];
  let run = 0;
  o.holds = THREE.MathUtils.clamp(r(0) * 16, 0.35, 1);
  dir.copy(path[1]).sub(path[0]).normalize();
  side.crossVectors(dir, Math.abs(dir.y) > 0.9 ? v3(1, 0, 0) : UP).normalize();
  path.forEach((q, k) => {
    dir.copy(path[Math.min(k + 1, path.length - 1)]).sub(path[Math.max(0, k - 1)]).normalize();
    side.addScaledVector(dir, -side.dot(dir)).normalize();
    over.crossVectors(dir, side);
    if (k) run += q.distanceTo(path[k - 1]);
    rows.push(o.count);
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2, x = Math.cos(a), y = Math.sin(a), w = r(k / (path.length - 1)) * (rough ? 1 + rough * (lump(x * 2.3 + 9, y * 2.3 + 9, run * 1.6 + 3) - 0.5) * 2 : 1);
      p.copy(q).addScaledVector(side, x * w).addScaledVector(over, y * w);
      o.add(p, (i / sides) * turns, run * 0.7, c, 0.75 + 0.5 * lump(p.x * 3, p.y * 3, p.z * 1.7));
    }
  });
  for (let k = 1; k < rows.length; k++) for (let i = 0; i < sides; i++) o.quad(rows[k - 1] + i, rows[k] + i, rows[k - 1] + i + 1, rows[k] + i + 1);
  if (!cut) return;
  // Splintered wood where it broke
  const q = path[path.length - 1], w = r(1), from = o.count;
  for (let i = 0; i <= sides; i++) { const a = (i / sides) * Math.PI * 2; o.add(p.copy(q).addScaledVector(side, Math.cos(a) * w).addScaledVector(over, Math.sin(a) * w).addScaledVector(dir, (lattice(i % sides, run, 2) - 0.2) * w * 2.2), 0.5, 0.5, cut); }
  const mid = o.add(p.copy(q).addScaledVector(dir, w * 0.4), 0.5, 0.52, cut, 0.8);
  for (let i = 0; i < sides; i++) o.tri(from + i, mid, from + i + 1);
}

const BARK = new THREE.Color(1.3, 1.45, 1.6), TWIG = new THREE.Color(0.8, 0.86, 0.92), ROOT = new THREE.Color(1.0, 1.0, 0.98), WOOD = new THREE.Color(5.2, 4.1, 2.9);
const EARTH = new THREE.Color(0x6d543b), DAMP = new THREE.Color(0x443325), CLAY = new THREE.Color(0x8f7353), STONE = new THREE.Color(0x7d7a74), LEAF = new THREE.Color(1, 1, 1), DRY = new THREE.Color(1.5, 0.95, 0.7);

let ball: THREE.BufferAttribute | null = null;
/** A lump of earth or a stone */
function clod(o: Shape, at: V3, size: number, c: THREE.Color, r: Rand): void {
  const p = (ball ??= new THREE.IcosahedronGeometry(1, 0).attributes.position as THREE.BufferAttribute), q = v3(), sx = 0.8 + r() * 0.5, sy = 0.6 + r() * 0.4, off = r() * 50, turn = r() * 6;
  for (let i = 0; i < p.count; i += 3) {
    const k = [0, 1, 2].map((e) => { q.fromBufferAttribute(p, i + e); const w = 0.75 + 0.5 * lattice(Math.round(q.x * 9) + off, Math.round(q.y * 9), Math.round(q.z * 9)); q.multiplyScalar(w * size); q.x *= sx; q.y *= sy; q.applyAxisAngle(UP, turn).add(at); return o.add(q, q.x * 1.1 + q.y, q.z * 1.1 + q.y * 0.6, c, 0.85 + r() * 0.3); });
    o.tri(k[0], k[1], k[2]);
  }
}

export interface TreeShape { wood: THREE.BufferGeometry; soil: THREE.BufferGeometry; needles: THREE.BufferGeometry }

/** A spruce that the storm has thrown: lies along +z on y = 0, the root at 0 */
export function treeShape(len: number, seed: number, snow: number): TreeShape {
  const r = rng(seed), wood = new Shape(), soil = new Shape(), leaf = new Shape(), bend = (r() - 0.5) * 0.34, wave = r() * 6;
  const thick = (t: number): number => 0.045 + 0.275 * (1 - t) ** 0.85 + 0.12 * Math.max(0, 1 - t * 9) ** 2;
  // The root plate holds its foot up, the crushed boughs its top
  const axis = (t: number): V3 => v3(Math.sin(t * Math.PI) * bend + Math.sin(t * 7 + wave) * 0.03, 0.3 + 0.2 * Math.max(0, 1 - t * 3) ** 2 + 0.1 * t + Math.sin(t * 5 + wave) * 0.025, t * len);
  const span = (n: number, f: (s: number) => V3): V3[] => Array.from({ length: n + 1 }, (_, i) => f(i / n));
  limb(wood, span(26, (s) => axis(0.004 + s * 0.99)), (s) => thick(s), 16, BARK, 0.13, undefined, 3);

  // ---- root plate: a slab of earth, thick in the middle and torn at the rim
  const off = r() * 40, RIM = 40, RINGS = 8, C = axis(0), cx = C.x, cy = 0.5;
  const reach = (a: number): number => { const x = Math.cos(a), y = Math.sin(a); return (0.72 + 0.62 * lump(x * 1.5 + off, y * 1.5 + 7, 3) + 0.34 * (lump(x * 5 + off, y * 5, 9) - 0.5)) * (1 + 0.22 * Math.max(0, -y)) * (1 + 0.16 * Math.abs(x)); };
  const col = new THREE.Color(), q = v3();
  for (const face of [1, -1]) {
    const rows: number[] = [];
    for (let k = 0; k <= RINGS; k++) {
      rows.push(soil.count);
      for (let i = 0; i <= RIM; i++) {
        const a = ((i % RIM) / RIM) * Math.PI * 2, f = k / RINGS, d = f * reach(a), x = Math.cos(a) * d, y = Math.sin(a) * d, n = lump(x * 2.6 + off, y * 2.6, face * 4), m = lump(x * 7 + off, y * 7, face * 5);
        const full = (1 - f ** 2.4), z = face > 0 ? 0.03 + full * (0.10 + 0.24 * n) + 0.3 * Math.max(0, 1 - d * 2.2) + (m - 0.5) * 0.1 * full : -0.12 - full * (0.12 + 0.42 * n) - (m - 0.5) * 0.16 * full;
        // Leans back a little, and both faces meet at the rim
        q.set(cx + x, cy + y, (k === RINGS ? -0.05 + (n - 0.5) * 0.1 : z) - y * 0.12);
        col.copy(EARTH).lerp(DAMP, THREE.MathUtils.clamp(1.5 - n * 1.6 - (face > 0 ? 0.25 : 0), 0, 1)).lerp(CLAY, m > 0.62 ? (m - 0.62) * 2.2 : 0);
        soil.add(q, x * 1.1 + 0.3 * z, y * 1.1 + 0.3 * z, col, 0.75 + 0.5 * m);
      }
    }
    for (let k = 1; k <= RINGS; k++) for (let i = 0; i < RIM; i++) { const [a, b] = face > 0 ? [rows[k - 1], rows[k]] : [rows[k], rows[k - 1]]; soil.quad(a + i, b + i, a + i + 1, b + i + 1); }
  }
  const onPlate = (a: number, f: number, back: number): V3 => { const d = reach(a) * f, y = Math.sin(a) * d; return v3(cx + Math.cos(a) * d, cy + y, back - y * 0.12); };
  for (let i = 0; i < 34; i++) { const a = r() * 6.283, f = 0.25 + r() * 0.75, s = 0.05 + r() * r() * 0.14; clod(soil, onPlate(a, f, (r() < 0.7 ? -0.2 - (1 - f) * 0.25 : 0.08)), s, i % 4 ? col.copy(EARTH).lerp(DAMP, r()) : STONE, r); }

  // Strong roots run from the stem over the plate and break off outside of it
  const root = (from: V3, dir: V3, L: number, w: number, sag: number, fork: number, cut: boolean): void => {
    const p = from.clone(), d = dir.clone().normalize(), path = [p.clone()], n = Math.max(4, Math.round(L / 0.16)), turn = v3();
    for (let k = 0; k < n; k++) {
      turn.set(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(0.75);
      d.add(turn); d.y -= (sag * (k + 1)) / n; d.normalize();
      p.addScaledVector(d, L / n);
      path.push(p.clone());
      if (fork > 0 && k > 0 && r() < 0.42) root(p.clone(), d.clone().add(v3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(1.7)), L * (0.3 + r() * 0.35), w * (1 - k / n) * 0.55 + 0.004, sag * 1.4, fork - 1, false);
    }
    limb(wood, path, (s) => w * (1 - s * (cut ? 0.55 : 0.88)) + 0.002, w > 0.05 ? 7 : w > 0.02 ? 5 : 3, ROOT, w > 0.04 ? 0.2 : 0, cut ? WOOD : undefined);
  };
  const N = 9;
  for (let i = 0; i < N; i++) {
    const a = ((i + r() * 0.7) / N) * Math.PI * 2, x = Math.cos(a), y = Math.sin(a), w = 0.06 + r() * 0.07, far = reach(a), z0 = 0.62 + r() * 0.25;
    // Buttress: out of the trunk, down to the plate and along it
    const c = axis(z0 / len), s0 = thick(z0 / len) * 0.5;
    const path = [v3(c.x + x * s0, c.y + y * s0, z0), onPlate(a, 0.36, 0.36), onPlate(a + 0.06, 0.62, 0.2), onPlate(a + (r() - 0.5) * 0.25, 0.9, 0.07)];
    const curve = new THREE.CatmullRomCurve3(path);
    limb(wood, span(8, (s) => curve.getPoint(s)), (s) => w * (0.45 + 1.0 * Math.min(1, s * 3) - 0.8 * s), 7, ROOT, 0.22);
    if (y > -0.45) root(path[3], v3(x, y, -0.25 + (r() - 0.5) * 0.7), 0.35 + r() * 0.75, w * 0.62, 0.35, 2, r() < 0.55);
    else if (far > 1) root(path[3], v3(x * 1.4, 0.1, -0.5), 0.3 + r() * 0.3, w * 0.5, 0.1, 1, false);
  }
  for (let i = 0; i < 26; i++) {
    const a = -0.5 + r() * 4.1, f = 0.4 + r() * 0.6;
    root(onPlate(a, f, -0.14 - (1 - f) * 0.3), v3(Math.cos(a) * 1.2, Math.sin(a) * 1.2, -0.5 - r() * 0.8), 0.2 + r() * 0.6, 0.008 + r() * 0.022, 0.9, r() < 0.4 ? 1 : 0, false);
  }

  // ---- crown: boughs that bend where they meet the ground
  const crown = 0.23, wide = Math.min(2.1, 0.5 + len * 0.165), BOUGHS = Math.round(56 + len * 6.5), d = v3(), across = v3(), other = v3(), n = v3(), mid = v3();
  const bough = (t: number, a: number, L: number, w: number, lean: number, snapped: boolean): void => {
    const c = axis(t), k0 = thick(t) * 0.7, STEPS = 6, p = v3(c.x + Math.cos(a) * k0, c.y + Math.sin(a) * k0, c.z), path = [p.clone()], floor = 0.03 + r() * 0.07;
    d.set(Math.cos(a), Math.sin(a), lean).normalize();
    for (let k = 0; k < STEPS; k++) {
      d.y -= 0.075 + (snapped ? 0.1 : 0);
      d.z += 0.05;
      d.normalize();
      if (p.y + (d.y * L) / STEPS < floor) {
        // Pressed flat: slides sideways instead
        const flat = Math.hypot(d.x, d.z);
        d.y = (floor - p.y) / (L / STEPS);
        if (Math.abs(d.x) < 0.35) d.x += (d.x < 0 || (d.x === 0 && a > 4.7) ? -0.5 : 0.5) * (1 - flat * 0.5);
        const h = Math.sqrt(Math.max(0.05, 1 - Math.min(0.9, d.y * d.y))) / Math.hypot(d.x, d.z);
        d.x *= h; d.z *= h;
      }
      p.addScaledVector(d, L / STEPS);
      path.push(p.clone());
    }
    limb(wood, path.slice(0, 6), (s) => w * (1 - 0.8 * s) + 0.004, 4, TWIG);
    const dead = r() < 0.09, tone = 0.8 + r() * 0.35, roll = (r() - 0.5) * 1.5, var2 = r() < 0.5 ? 0 : 0.5, from = 0.1 + r() * 0.08;
    for (let s = 0; s < 2; s++) {
      const W = Math.min(0.85, L * (s ? 0.44 : 0.56)) * (0.8 + r() * 0.35), ROWS = 5, rows: number[] = [], low = path.reduce((m, e) => m + e.y, 0) / path.length < 0.24;
      for (let k = 0; k <= ROWS; k++) {
        const f = from + (k / ROWS) * (1.04 - from), g = Math.min(STEPS - 1e-3, f * STEPS), i = Math.floor(g);
        mid.copy(path[i]).lerp(path[i + 1], g - i);
        d.copy(path[i + 1]).sub(path[i]).normalize();
        if (f > 1) mid.addScaledVector(d, (f - 1) * L);
        across.crossVectors(d, low ? UP : v3(0, 0, 1)).normalize();
        other.crossVectors(d, across);
        const e = low ? (s ? 0.55 : -0.25) + roll * 0.4 : roll + s * 1.45, x = Math.cos(e), y = Math.sin(e);
        across.multiplyScalar(x).addScaledVector(other, y);
        rows.push(leaf.count);
        for (const h of [-1, 0, 1]) {
          // The spray hangs from its stem like a roof
          q.copy(mid).addScaledVector(across, (h * W) / 2);
          q.y = Math.max(-0.04 + 0.05 * lattice(k, h, t * 90), q.y - Math.abs(h) * W * 0.13);
          const cc = axis(Math.min(1, q.z / len));
          n.set(q.x - cc.x, (q.y - 0.05) * 0.8 + 0.35, 0.25);
          const out = Math.min(1, Math.hypot(q.x - cc.x, q.y - cc.y) / (wide * (1.05 - t) + 0.35));
          n.normalize();
          leaf.add(q, var2 + 0.25 + h * 0.245, 0.01 + (k / ROWS) * 0.98, dead ? DRY : LEAF, tone * (0.3 + 0.75 * out) * (0.72 + 0.28 * Math.min(1, q.y / 0.8)) * (0.9 + 0.2 * lattice(t * 77, a, 1)), n);
        }
      }
      for (let k = 1; k <= ROWS; k++) for (const h of [0, 1]) leaf.quad(rows[k - 1] + h, rows[k - 1] + h + 1, rows[k] + h, rows[k] + h + 1);
    }
  };
  for (let i = 0; i < BOUGHS; i++) {
    const f = (i + r() * 0.8) / BOUGHS, t = crown + (0.965 - crown) * f ** 0.92, a = i * 2.399 + r() * 0.7, x = Math.cos(a), y = Math.sin(a), L = (wide * (1 - (t - crown) / (1 - crown)) ** 0.8 + 0.3) * (0.45 + r() * 0.8) * (y > 0.5 ? 0.86 : 1);
    if (lump(t * 9 + off, x * 1.3 + 5, y * 1.3 + 5) < 0.24) continue;
    bough(t, a, L, 0.012 + 0.018 * (1 - t) + L * 0.006, 0.2 + r() * 0.85 + t * 0.5, r() < 0.12);
  }
  // The leader at the very top
  for (let i = 0; i < 4; i++) bough(0.97, i * 1.6 + r(), 0.5 + r() * 0.2, 0.012, 2.6, false);
  // Dead stubs on the bare stem, and boughs of the crown that broke off short
  for (let i = 0; i < 16; i++) {
    const low = i < 11, t = low ? 0.1 + r() * 0.17 : 0.26 + r() * 0.5, a = low ? -0.6 + r() * 4.3 : 0.3 + r() * 2.5, c = axis(t), k0 = thick(t) * 0.8, L = low ? 0.08 + r() * r() * 0.6 : 0.2 + r() * r() * 0.8, x = Math.cos(a), y = Math.sin(a), b = -0.15 + r() * 0.9, bow = (r() - 0.4) * 0.5;
    limb(wood, span(4, (s) => v3(c.x + x * (k0 + s * L), c.y + y * (k0 + s * L) - bow * s * s * L, c.z + s * L * b)), (s) => (0.012 + (low ? 0.02 : 0.022) * (0.5 + L)) * (1 - 0.45 * s), 5, TWIG, 0.12, WOOD);
  }
  return { wood: wood.build(false, snow, 1), soil: soil.build(false, snow, 0.8), needles: leaf.build(true, snow, 0.9) };
}

/** What stays where it fell: the hole of the root with loose earth, and torn-off twigs. In world coordinates. */
export function scarShape(world: GameWorld, x0: number, z0: number, turn: number, len: number, seed: number, snow: number): { soil: THREE.BufferGeometry; needles: THREE.BufferGeometry } {
  const r = rng(seed + 5), soil = new Shape(), leaf = new Shape(), sx = Math.sin(turn), cx = Math.cos(turn), off = r() * 30, col = new THREE.Color(), q = v3();
  // `a` across the trunk, `b` along it
  const put = (a: number, b: number, up: number): V3 => { const x = x0 + cx * a + sx * b, z = z0 - sx * a + cx * b; return v3(x, world.sampleGround(x, z).height + up, z); };
  const RIM = 36, RINGS = 8, rows: number[] = [];
  for (let k = 0; k <= RINGS; k++) {
    rows.push(soil.count);
    for (let i = 0; i <= RIM; i++) {
      const w = ((i % RIM) / RIM) * Math.PI * 2, f = k / RINGS, d = f * (1.1 + 0.8 * lump(Math.cos(w) * 1.6 + off, Math.sin(w) * 1.6, 1) + 0.45 * lump(Math.cos(w) * 5 + off, Math.sin(w) * 5, 2)), a = Math.cos(w) * d * 1.15, b = -0.75 + Math.sin(w) * d * 0.85, n = lump(a * 2.4 + off, b * 2.4, 6);
      // A rim of thrown-up earth around the dark middle
      const wall = Math.exp(-(((f - 0.5) / 0.16) ** 2));
      put(a, b, 0.09 - 0.05 * f + wall * (0.05 + 0.17 * n)).toArray().forEach((v, e) => q.setComponent(e, v));
      col.copy(DAMP).multiplyScalar(0.45 + 0.55 * THREE.MathUtils.smoothstep(f, 0.2, 0.5)).lerp(EARTH, wall * n);
      // It crumbles away towards the outside
      soil.add(q, a * 1.1, b * 1.1, col, 0.8 + 0.4 * n, UP, 1 - 0.8 * THREE.MathUtils.smoothstep(f, 0.55, 1));
    }
  }
  for (let k = 1; k <= RINGS; k++) for (let i = 0; i < RIM; i++) soil.quad(rows[k] + i, rows[k - 1] + i, rows[k] + i + 1, rows[k - 1] + i + 1);
  for (let i = 0; i < 26; i++) { const w = r() * 6.283, d = 0.9 + r() * 1.3; clod(soil, put(Math.cos(w) * d * 1.2, -0.75 + Math.sin(w) * d, 0.03), 0.04 + r() * r() * 0.13, i % 5 ? col.copy(EARTH).lerp(DAMP, r()) : STONE, r); }
  const n = v3(0, 1, 0);
  for (let i = 0; i < 16; i++) {
    const a = (r() - 0.5) * 3.4, b = len * (0.25 + r() * 0.75), w = r() * 6.283, L = 0.3 + r() * 0.45, W = L * 0.55, ca = Math.cos(w), sa = Math.sin(w), u = r() < 0.5 ? 0 : 0.5, k = [[-1, 0], [1, 0], [-1, 1], [1, 1]].map(([h, f]) => leaf.add(put(a + ca * h * W * 0.5 + sa * f * L, b - sa * h * W * 0.5 + ca * f * L, 0.035 + f * 0.03), u + 0.25 + h * 0.245, 0.01 + f * 0.98, LEAF, 0.85, n));
    leaf.quad(k[0], k[1], k[2], k[3]);
  }
  return { soil: soil.build(false, snow, 0.55), needles: leaf.build(true, snow, 0.7) };
}

/** Two flat boughs of spruce, stem at the bottom */
function boughPicture(): THREE.DataTexture {
  const S = 512, r = rng(77), cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  g.lineCap = 'round';
  const line = (x: number, y: number, X: number, Y: number, w: number, c: string): void => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.lineTo(X, Y); g.stroke(); };
  /** A twig with needles all around, the dark ones below first; young ones at the tip are lighter */
  const twig = (x: number, y: number, a: number, L: number, need: number, lit: number): void => {
    const n = Math.max(4, Math.round(L / 2.1)), droop = (r() - 0.5) * 0.7;
    for (let pass = 0; pass < 2; pass++) {
      let X = x, Y = y, A = a;
      for (let i = 0; i < n; i++) {
        const x0 = X, y0 = Y;
        A += droop / n;
        X += (Math.cos(A) * L) / n; Y += (Math.sin(A) * L) / n;
        if (!pass) line(x0, y0, X, Y, 1.7, '#46342a');
        for (const s of [-1, 1]) {
          const b = A + s * (0.4 + r() * 0.7) * (i > n - 3 ? 0.5 : 1), l = need * (0.6 + r() * 0.6), v = ((pass ? 28 : 15) + r() * 13) * lit * (0.75 + (0.55 * i) / n);
          line(X, Y, X + Math.cos(b) * l, Y + Math.sin(b) * l, pass ? 1.15 : 1.7, `hsl(${75 + r() * 25} ${24 + r() * 14}% ${v}%)`);
        }
      }
    }
  };
  for (const k of [0, 1]) {
    const cx = S / 4 + (k * S) / 2;
    g.save();
    g.beginPath(); g.rect((k * S) / 2 + 2, 0, S / 2 - 4, S); g.clip();
    const n = k ? 13 : 15, stem = (f: number): number => cx + Math.sin(f * 4 + k * 2) * 9;
    for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
      if (r() < 0.1) continue;
      const f = 0.05 + ((i + r() * 0.8) / n) * 0.88, y0 = S - 6 - f * (S - 30), L = 112 * Math.sin(Math.PI * Math.min(1, 0.22 + f * 0.76)) ** 0.8 * (0.5 + r() * 0.6) + 18, a = -Math.PI / 2 + s * (1.1 - f * 0.4 + (r() - 0.5) * 0.5), lit = 0.85 + r() * 0.35;
      // Side twigs of the side twig
      for (let e = 0.25; e < 0.9 && L > 45; e += 0.2) for (const o of [-1, 1]) if (r() < 0.8) twig(stem(f) + Math.cos(a) * L * e, y0 + Math.sin(a) * L * e, a + o * (0.55 + r() * 0.4), L * (0.44 - e * 0.32) + 8, 9, lit * 0.85);
      twig(stem(f), y0, a, L, 10, lit);
    }
    for (let i = 0; i < 20; i++) line(stem(i / 20), S - 4 - (i / 20) * (S - 34), stem((i + 1) / 20), S - 4 - ((i + 1) / 20) * (S - 34), 5 * (1 - i / 22), '#463428');
    for (const o of [-0.35, 0, 0.3]) twig(stem(0.93), 42, -Math.PI / 2 + o, 32, 10, 1.1);
    g.restore();
  }
  // Clear points keep the green of the needles, and smaller copies keep as much foliage as the large one
  const px = new Uint8Array(g.getImageData(0, 0, S, S).data.buffer), flip = new Uint8Array(px.length), sum = [0, 0, 0];
  let full = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 200) { full++; for (let e = 0; e < 3; e++) sum[e] += px[i + e]; }
  for (let y = 0; y < S; y++) flip.set(px.subarray(y * S * 4, (y + 1) * S * 4), (S - 1 - y) * S * 4);
  for (let i = 0; i < flip.length; i += 4) if (flip[i + 3] < 40) for (let e = 0; e < 3; e++) flip[i + e] = sum[e] / full;
  const cover = (d: Uint8Array, k: number): number => { let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] * k > 92) n++; return (n * 4) / d.length; };
  const want = cover(flip, 1), maps: Array<{ data: Uint8Array; width: number; height: number }> = [{ data: flip, width: S, height: S }];
  for (let s = S / 2, a = flip; s >= 1; s /= 2) {
    const b = new Uint8Array(s * s * 4), w = s * 2;
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) for (let e = 0; e < 4; e++) { const i = (y * 2 * w + x * 2) * 4 + e; b[(y * s + x) * 4 + e] = (a[i] + a[i + 4] + a[i + w * 4] + a[i + w * 4 + 4] + 2) >> 2; }
    a = b;
    const o = b.slice();
    let k = 1;
    while (k < 4 && cover(o, k) < want) k += 0.08;
    for (let i = 3; i < o.length; i += 4) o[i] = Math.min(255, o[i] * k);
    maps.push({ data: o, width: s, height: s });
  }
  const t = new THREE.DataTexture(flip, S, S, THREE.RGBAFormat);
  t.mipmaps = maps as unknown as typeof t.mipmaps;
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Crumbly earth: grey, repeats */
function earthPicture(): THREE.DataTexture {
  const S = 128, d = new Uint8Array(S * S * 4), r = rng(3), h = new Float32Array(S * S).fill(0.52);
  for (let k = 0; k < 900; k++) {
    const x = r() * S, y = r() * S, w = 1 + r() * r() * 7, v = (r() - 0.45) * 0.5, m = Math.ceil(w);
    for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) { const f = 1 - Math.hypot(i, j) / w; if (f > 0) { const e = (((y + j) | 0) & (S - 1)) * S + (((x + i) | 0) & (S - 1)); h[e] += (v - (h[e] - 0.52) * 0.5) * Math.min(1, f * 2.5); } }
  }
  for (let i = 0; i < S * S; i++) { const v = Math.max(30, Math.min(255, (h[i] + (r() - 0.5) * 0.14) * 330)); d.set([v, v, v, THREE.MathUtils.clamp(h[i] * 330, 130, 255)], i * 4); }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/**
 * Rain, and snow in clumps on what looks up: the one that lies up here all year and the freshly fallen. The common code
 * of the weather would bury the tree and needs a second program, which has to be compiled while the snow begins.
 */
function snowy(mat: THREE.MeshStandardMaterial, leaf = false): THREE.MeshStandardMaterial {
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 snowy; varying vec3 vFell; varying vec2 vSnowy;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFell = (modelMatrix * vec4(transformed, 1.0)).xyz; vSnowy = snowy;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFell; varying vec2 vSnowy;')
      .replace('#include <normal_fragment_begin>', `${leaf ? 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;' : '#include <normal_fragment_begin>'}
        diffuseColor.rgb *= 1.0 - 0.35 * uWx.x;
        float lies = max(vSnowy.x, uWx.z * smoothstep(-60.0, 60.0, vFell.y - uWx.w)) * vSnowy.y;
        if (lies > 0.002) {
          float up = inverseTransformDirection(normal, viewMatrix).y, clump = wxNoise(vFell.xz * 3.3 + vFell.y * 1.7) * 0.5 + wxNoise(vFell.xz * 8.0 - vFell.y * 5.0) * 0.32 + wxNoise(vFell.xz * 31.0 + vFell.y * 19.0) * 0.18;
          float edge = 1.02 - ${leaf ? '0.62' : '0.8'} * lies;
          lies = smoothstep(edge, edge + 0.12, clump + ${leaf ? '0.35 * (up - 0.8)' : '0.9 * (up - 0.72)'}) * smoothstep(0.05, 0.35, up);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.85, 0.91) * ${leaf ? 'min(1.0, 0.45 + 0.6 * vColor.r)' : '1.0'}, lies * 0.95);
        }`);
    if (leaf) s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${THROUGH}`);
  };
  mat.customProgramCacheKey = () => `fallen-${leaf}`;
  return mat;
}

export interface TreeLook { wood: THREE.Material; soil: THREE.Material; needles: THREE.Material }
let look: (TreeLook & { users: number; own: THREE.Texture[] }) | null = null;

/** Materials that all fallen trees share; give them back with `dropLook` */
export function takeLook(world: GameWorld): TreeLook {
  if (look) { look.users++; return look; }
  // The bark of the standing pines
  const pine = (world.group.getObjectByName('PoolPineTrunks') as THREE.Mesh | undefined)?.material as THREE.MeshStandardMaterial | undefined, bough = boughPicture(), earth = earthPicture(), bark = pine?.map ?? earth;
  const needles = new THREE.MeshStandardMaterial({ map: bough, vertexColors: true, alphaTest: 0.36, side: THREE.DoubleSide, alphaToCoverage: true, roughness: 1, envMapIntensity: 0.55 });
  look = {
    users: 1, own: [bough, earth],
    wood: snowy(new THREE.MeshStandardMaterial({ map: bark, bumpMap: bark, bumpScale: 2.5, vertexColors: true, roughness: 1, envMapIntensity: 0.6 })),
    soil: snowy(new THREE.MeshStandardMaterial({ map: earth, bumpMap: earth, bumpScale: 3, vertexColors: true, alphaTest: 0.5, roughness: 1, envMapIntensity: 0.5 })),
    needles: snowy(needles, true)
  };
  return look;
}

export function dropLook(): void {
  if (!look || --look.users > 0) return;
  for (const m of [look.wood, look.soil, look.needles]) m.dispose();
  for (const t of look.own) t.dispose();
  look = null;
}
