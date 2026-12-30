import * as THREE from 'three';
import { Build, type P3, type Surf } from './buildKit';
import { valueNoise } from './nearGround';

/** Things that stand around a camp, a yard or a village. Each is drawn into a Build, around its own origin on the ground. */

export const SNOW = 0xe4ebf2, IRON = 0x33383c, STEEL = 0x9aa1a5, ROPE = 0xb8a684, TIMBER = [0x7a6048, 0x8a7052, 0x6a5240];
const TAU = Math.PI * 2;

/** Outline in the x-y plane (convex, counter-clockwise), given a thickness along z */
export function slab(b: Build, line: Array<[number, number]>, depth: number, z = 0): Build {
  const n = line.length, z0 = z - depth / 2, z1 = z + depth / 2;
  b.face(line.map(([x, y]): P3 => [x, y, z1]), line);
  b.face([...line].reverse().map(([x, y]): P3 => [x, y, z0]), [...line].reverse().map(([x, y]): [number, number] => [-x, y]));
  for (let i = 0; i < n; i++) { const p = line[i], q = line[(i + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]); b.face([[p[0], p[1], z1], [p[0], p[1], z0], [q[0], q[1], z0], [q[0], q[1], z1]], [[0, 0], [depth, 0], [depth, l], [0, l]]); }
  return b;
}

/** Broken stone with flat sides; `r` = half its width */
export function stone(b: Build, seed: number, r: number, hex: number, x = 0, y = 0, z = 0, detail = r > 0.6 ? 2 : 1, snow = false): Build {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, rnd = (n: number): number => { const v = Math.sin(n * 91.7 + seed * 37.3) * 43758.5; return v - Math.floor(v); };
  // A few planes cut the ball into blocks
  const cuts = Array.from({ length: 9 }, (_, i) => { const a = rnd(i) * TAU, u = rnd(i + 20) * 1.7 - 0.85, c = Math.sqrt(1 - u * u); return [Math.cos(a) * c, u, Math.sin(a) * c, 0.62 + rnd(i + 40) * 0.26]; });
  for (let i = 0; i < p.count; i++) {
    let v: P3 = [p.getX(i), p.getY(i), p.getZ(i)];
    for (const [a, c, d, q] of cuts) { const o = v[0] * a + v[1] * c + v[2] * d - q; if (o > 0) v = [v[0] - a * o * 0.9, v[1] - c * o * 0.9, v[2] - d * o * 0.9]; }
    const k = 1 + (valueNoise(v[0] * 3 + seed, v[1] * 3 + v[2] * 2) - 0.5) * 0.14;
    p.setXYZ(i, v[0] * k * (1.05 + rnd(60) * 0.3), v[1] * k * 0.92, v[2] * k * (0.95 + rnd(61) * 0.2));
  }
  g.computeVertexNormals();
  g.scale(r * 1.12, r * 1.12, r * 1.12);
  return b.at(x, y, z, seed * 1.7, () => {
    b.use('rock', hex).tone(0.82 + rnd(70) * 0.36).geo(g);
    if (snow && r > 0.35) b.use('snow', SNOW).patch(8, 3, (u, v) => { const a = u * TAU, k = [0.86, 0.72, 0.4, 0][Math.round(v * 3)] * (0.85 + 0.3 * rnd(Math.round(u * 8) % 8 + 80)); return [Math.sin(a) * r * k, r * (0.50 + 0.52 * Math.sqrt(1 - k * k * 0.8)), Math.cos(a) * r * k]; }, { loop: true });
  });
}

/** Rope from a to b that hangs through a little */
export function rope(b: Build, p: P3, q: P3, r = 0.009, sag = 0.02): void {
  const m: P3 = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2 - sag * Math.hypot(q[0] - p[0], q[2] - p[2]), (p[2] + q[2]) / 2];
  b.rod(p, m, r, r, 4, false).rod(m, q, r, r, 4, false);
}
const guy = (b: Build, p: P3, q: P3): void => { b.use('plain', 0xd8c9a0, 0.9); rope(b, p, [q[0], 0.1, q[2]]); const l = Math.hypot(p[0] - q[0], p[2] - q[2]) || 1, dx = (q[0] - p[0]) / l, dz = (q[2] - p[2]) / l; b.use('wood', 0x8a7050).rod([q[0] - dx * 0.05, -0.1, q[2] - dz * 0.05], [q[0] + dx * 0.05, 0.16, q[2] + dz * 0.05], 0.018, 0.022, 5); };

/** Canvas tent with two poles, 3 m wide and 3.2 m long. One half of the door is tied back. */
export function ridgeTent(b: Build, hex: number, o: { w?: number; l?: number; h?: number; snow?: boolean } = {}): Build {
  const W = (o.w ?? 3) / 2, L = o.l ?? 3.2, H = o.h ?? 1.8, base = new THREE.Color(hex);
  // Sun and rain have bleached the top
  const old = base.clone().lerp(new THREE.Color(0xb5ab96), 0.14);
  const dip = (u: number): number => 0.09 * Math.sin(Math.PI * u), wave = (u: number, n: number): number => 0.035 * Math.cos(u * TAU * n);
  const P = (e: number, u: number, v: number, off = 0): P3 => {
    const belly = 0.13 * Math.sin(Math.PI * u) * Math.sin(Math.PI * v) - off, x = W * (1 - v), hem = v < 0.01 ? 0.05 + wave(u, 4) : 0;
    return [e * (x - belly * 0.75 + (v < 0.01 ? 0.05 : 0)), H * v - belly * 0.6 - dip(u) * v + hem, (u - 0.5) * (L + 0.24 * v)];
  };
  // Point on the cloth as it is drawn: straight between its rows
  const on = (e: number, u: number, v: number, off: number): P3 => { const k = Math.min(5, Math.floor(v * 6 + 1e-6)), t = v * 6 - k, i = Math.min(7, Math.floor(u * 8 + 1e-6)), q = u * 8 - i, mix = (a: P3, c: P3, w: number): P3 => [a[0] + (c[0] - a[0]) * w, a[1] + (c[1] - a[1]) * w, a[2] + (c[2] - a[2]) * w], p = mix(mix(P(e, i / 8, k / 6), P(e, (i + 1) / 8, k / 6), q), mix(P(e, i / 8, (k + 1) / 6), P(e, (i + 1) / 8, (k + 1) / 6), q), t); return [p[0] + e * off * 0.77, p[1] + off * 0.64, p[2]]; };
  for (const e of [-1, 1]) {
    b.use('cloth', old).patch(8, 6, (u, v) => P(e, e > 0 ? 1 - u : u, v), { both: true, shade: (_, v) => 0.86 + 0.18 * v });
    // Reinforced edge along the ground and a seam in the middle
    b.use('cloth', base).tone(0.72);
    b.patch(8, 1, (u, v) => on(e, e > 0 ? 1 - u : u, v * 0.055, 0.008));
    b.fine(() => { for (const s of [0.33, 0.67]) b.patch(1, 6, (u, v) => on(e, s + (e > 0 ? 0.5 - u : u - 0.5) * 0.011, v, 0.006)); });
  }
  b.use('cloth', base).tone(0.75).patch(8, 2, (u, v) => { return on(v < 0.5 ? 1 : -1, 1 - u, v === 0.5 ? 1 : 0.95, 0.01); });
  // Back wall, and the ground sheet
  b.use('cloth', old).tone(0.86).patch(4, 4, (u, v) => [(0.5 - u) * 2 * W * (1 - v) * 0.985, H * v * 0.985, -L / 2 + 0.05 - 0.06 * v + 0.05 * Math.sin(Math.PI * u) * (1 - v)], { both: true });
  b.use('cloth', 0x4a4f45).face([[-W + 0.1, 0.05, L / 2 - 0.1], [W - 0.1, 0.05, L / 2 - 0.1], [W - 0.1, 0.05, -L / 2 + 0.1], [-W + 0.1, 0.05, -L / 2 + 0.1]], [[0, 0], [W * 2, 0], [W * 2, L], [0, L]], [0.7, 0.7, 0.3, 0.3]);
  // Front: the left half hangs closed, the right one is rolled up to the side
  const Z = L / 2 - 0.03;
  b.use('cloth', old).tone(0.93).patch(5, 4, (u, v) => [(-1 + u) * W * (1 - v) * 0.985 + 0.05 * u * (1 - v), H * v * 0.985, Z + 0.10 * v + 0.05 * Math.sin(u * 9) * (1 - v)], { both: true });
  b.patch(5, 4, (u, v) => { const a = 0.62 + 0.38 * v; return [(a + (1 - a) * u) * W * (1 - v) * 0.985 + 0.02, H * v * 0.985, Z + 0.1 * v + (1 - u) * 0.13 * (1 - v) + 0.045 * Math.sin(u * 12)]; }, { both: true });
  b.use('wood', 0x8f7450);
  for (const e of [-1, 1]) b.rod([0, 0, e * (L / 2 + 0.03)], [0, H + 0.11, e * (L / 2 + 0.1)], 0.026, 0.022, 7);
  b.fine(() => {
    for (const e of [-1, 1]) {
      for (const f of [-1, 1]) guy(b, [0, H + 0.06, e * (L / 2 + 0.1)], [f * 0.65, 0, e * (L / 2 + 1.15)]);
      for (const u of [0, 0.5, 1]) {
        // The rope is tied to a patch sewn onto the cloth
        b.use('cloth', base).tone(0.6).patch(1, 1, (q, v) => on(e, Math.max(0, Math.min(1, u + (e > 0 ? 0.5 - q : q - 0.5) * 0.05)), 0.125 + v * 0.085, 0.01));
        guy(b, on(e, u, 1 / 6, 0.004), [e * (W + 0.62), 0, (u - 0.5) * L * 1.05]);
      }
    }
    // Sleeping bag and a rucksack seen through the door
    b.use('cloth', 0x9a4a2c).at(0.45, 0.14, 0.1, 0.1, () => { b.patch(7, 6, (u, v) => { const a = u * Math.PI; return [Math.cos(a) * 0.32, Math.sin(a) * (0.17 + 0.02 * Math.sin(v * 25)) - 0.08, (0.5 - v) * 1.9]; }); });
    b.use('cloth', 0x54603c).turn([[0.13, 0.06], [0.19, 0.2], [0.18, 0.5], [0.11, 0.62], [0, 0.66]], 8, 0.12);
  });
  if (o.snow) for (const e of [-1, 1]) b.use('snow', SNOW).patch(8, 3, (u, v) => { const s = e > 0 ? 1 - u : u, q = P(e, s, 0.42 + 0.1 * Math.sin(s * 11) + v * (0.58 - 0.1 * Math.sin(s * 11)), 0.02 + 0.09 * Math.min(1, v * 3) * Math.min(1, Math.min(s, 1 - s) * 8 + 0.2)); return q; });
  return b;
}

/** Tent on two bent poles, with panels pulled in between them */
export function domeTent(b: Build, hex: number, o: { r?: number; h?: number; snow?: boolean } = {}): Build {
  const R = o.r ?? 1.5, H = o.h ?? 1.5, base = new THREE.Color(hex), pale = base.clone().lerp(new THREE.Color(0xc4c0b2), 0.55);
  const at = (a: number, v: number, off = 0): P3 => { const q = (Math.PI / 2) * v, bow = 1 - 0.085 * Math.cos(2 * a) ** 2 * Math.sin(Math.PI * Math.min(1, v * 1.15 + 0.05)), r = (R * Math.cos(q) ** 0.8 + off) * bow; return [Math.sin(a) * r, 0.03 + (H * Math.sin(q) + off) * (0.97 + 0.03 * bow), Math.cos(a) * r]; };
  b.use('cloth', base).patch(24, 7, (u, v) => at(u * TAU, v), { loop: true, both: false, shade: (_, v) => 0.84 + 0.2 * v });
  // Door with zip, window, skirt
  b.use('cloth', 0x23262a).patch(6, 5, (u, v) => { const w = 0.40 * Math.sqrt(Math.max(0, 1 - v * v)), a = (u - 0.45) * 2 * w; return at(a, 0.03 + v * 0.56, 0.012); });
  b.use('cloth', pale).patch(3, 5, (u, v) => { const w = 0.42 * Math.sqrt(Math.max(0, 1 - v * v)); return at(-w + u * 0.16 * (1 - v * 0.6), 0.03 + v * 0.57, 0.03 + 0.05 * Math.sin(u * Math.PI)); }, { both: true });
  b.use('cloth', pale).tone(0.8).patch(24, 1, (u, v) => { const q = at(u * TAU, 0, 0.09 * (1 - v)); q[1] = v * 0.16; return q; }, { loop: true });
  b.fine(() => {
    b.use('plain', 0xd0a83a, 0.5);
    for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + (k * Math.PI) / 2; for (let i = 0; i < 6; i++) b.rod(at(a, i / 6, 0.012), at(a, (i + 1) / 6, 0.012), 0.012, 0.012, 5, false); const p = at(a, 0.45), l = R * 1.55; guy(b, p, [Math.sin(a) * l, 0, Math.cos(a) * l]); }
  });
  if (o.snow) b.use('snow', SNOW).patch(18, 3, (u, v) => at(u * TAU, 0.6 + 0.07 * Math.sin(u * TAU * 3 + 1) + v * (0.4 - 0.07 * Math.sin(u * TAU * 3 + 1)), 0.015 + 0.08 * Math.min(1, v * 3)), { loop: true });
  return b;
}

/** Stones in a ring, ash, half burnt wood, a pot on three legs; logs to sit on at the given angles */
export function campfire(b: Build, seats: number[] = [], pot = true, hex = 0x85807a, out = 3): Build {
  b.use('gravel', 0x2c2a28).patch(14, 3, (u, v) => { const a = u * TAU, r = (1 - v) * 0.8; return [Math.sin(a) * r, 0.03 + 0.09 * v, Math.cos(a) * r]; }, { loop: true });
  b.use('gravel', 0x8d8a85).patch(10, 2, (u, v) => { const a = u * TAU, r = (1 - v) * (0.42 + 0.08 * Math.sin(a * 3)); return [Math.sin(a) * r, 0.085 + 0.07 * v, Math.cos(a) * r]; }, { loop: true });
  for (let i = 0; i < 12; i++) stone(b, i + 5, 0.17 + 0.07 * b.rnd(i), hex, Math.cos(i * 0.5236) * 0.9, 0.05, Math.sin(i * 0.5236) * 0.9, 1);
  for (let i = 0; i < 6; i++) { const a = i * 1.05 + b.rnd(i + 20) * 0.4, l = 0.62 + b.rnd(i + 30) * 0.2; b.use('bark', 0x1d1815).rod([Math.cos(a) * l, 0.10, Math.sin(a) * l], [Math.cos(a) * 0.12, 0.42 + 0.1 * b.rnd(i), Math.sin(a) * 0.12], 0.055, 0.04, 7); b.use('bark', 0x5a4a3c).rod([Math.cos(a) * (l + 0.24), 0.02, Math.sin(a) * (l + 0.24)], [Math.cos(a) * l, 0.1, Math.sin(a) * l], 0.06, 0.056, 7); }
  if (pot) b.fine(() => {
    b.use('plain', 0x2a2c2e, 0.5);
    for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.5; b.rod([Math.cos(a) * 1.05, 0, Math.sin(a) * 1.05], [-Math.cos(a) * 0.05, 1.7, -Math.sin(a) * 0.05], 0.016, 0.014, 5); }
    b.rod([0, 0.98, 0], [0, 1.62, 0], 0.006, 0.006, 4, false).at(0, 0.68, 0, 0, () => { b.turn([[0.02, 0], [0.13, 0.02], [0.17, 0.1], [0.165, 0.26], [0.165, 0.26], [0.18, 0.27], [0.03, 0.31], [0, 0.32]], 12); });
  });
  for (const a of seats) b.at(Math.cos(a) * out, 0, Math.sin(a) * out, -a, () => {
    b.log(2.2, 0.24, 0, 0.27, 0);
    // Hewn flat to sit on
    b.use('wood', 0x9a7c55).patch(1, 6, (u, v) => [(0.5 - u) * 0.3 * -1, 0.485 + 0.008 * Math.sin(v * 9), (0.5 - v) * 2.1], { turn: true });
    for (const e of [-0.75, 0.75]) b.log(0.62, 0.09, 0, 0.05, e).tone(1);
  });
  return b;
}

/** Pile of trunks on two sleepers, held by stakes */
export function logPile(b: Build, rows: number, wide: number, len: number, snow = false): Build {
  const D = 0.55;
  for (const e of [-1, 1]) b.use('wood', 0x5b4533).box(wide * D + 0.4, 0.12, 0.16, 0, -0.03, e * len * 0.32);
  for (let r = 0; r < rows; r++) for (let i = 0; i < wide - r; i++) { const q = 0.245 + 0.035 * b.rnd(i * 9 + r); b.log(len * (0.95 + 0.07 * b.rnd(i + r * 17 + 40)), q, (i - (wide - r - 1) / 2) * D, 0.33 + r * 0.46, (((i + r) % 3) - 1) * 0.11, [0x6b5848, 0x7a6552, 0x5d4a3c][(i * 2 + r) % 3]); }
  b.use('wood', 0x5b4a3b);
  for (const e of [-1, 1]) for (const z of [-0.32, 0.32]) b.rod([e * (wide * D * 0.5 + 0.1), -0.2, z * len], [e * (wide * D * 0.5 + 0.16), 0.55 + rows * 0.22, z * len], 0.05, 0.045, 7);
  b.fine(() => { for (let i = 0; i < 9; i++) { const x = (b.rnd(i + 90) - 0.5) * wide * D * 1.3, z = (b.rnd(i + 100) - 0.5) * len * 1.25; b.use('bark', 0x7a6048).at(x, 0.02, z, b.rnd(i + 110) * 6, () => { b.patch(2, 2, (u, v) => [(u - 0.5) * 0.24, 0.05 - 0.1 * (u - 0.5) ** 2 * 4 * 0.4, (0.5 - v) * 0.12], { both: true }); }); } });
  if (snow) { const n = wide - rows + 1; b.use('snow', SNOW).patch(Math.max(4, n * 3), 5, (u, v) => { const x = (u - 0.5) * (n * D + 0.16), z = (0.5 - v) * len * 0.94, k = Math.min(1, Math.min(u, 1 - u) * 5 + 0.1) * Math.min(1, Math.min(v, 1 - v) * 9 + 0.2); return [x, 0.33 + (rows - 1) * 0.46 + 0.2 + 0.13 * k + 0.05 * Math.cos((x / D + (n & 1 ? 0 : 0.5)) * TAU), z]; }); }
  return b;
}

/** Pole with a flag that moves in the wind (`w` x `h` metres of cloth) */
export function flag(b: Build, hex: number, high: number, w: number, h: number): Build {
  b.use('stone', 0x8f8b83).turn([[0.24, -0.1], [0.22, 0.12], [0.1, 0.18], [0.02, 0.19]], 9);
  b.use('plain', 0xc4c9cc, 0.35).turn([[0.055, 0.1], [0.036, high], [0.036, high], [0.06, high + 0.03], [0.05, high + 0.09], [0, high + 0.11]], 8);
  const y1 = high - 0.12, f = b.rnd(1) * 6;
  b.use('cloth', hex, 0.75).patch(14, 5, (u, v) => { const k = u ** 0.8; return [0.045 + u * w * 0.95, y1 - h + v * h - 0.16 * u * u * h * (1.2 - 0.4 * v), (0.13 * Math.sin(u * 8.5 + f + v * 0.9) + 0.05 * Math.sin(u * 17 + f * 2 - v * 2)) * k]; }, { both: true, swing: (u) => u, shade: (u) => 0.93 + 0.14 * Math.cos(u * 8.5 + f) });
  b.fine(() => { b.use('plain', 0xe6e0d0, 0.8); for (const v of [y1, y1 - h]) b.rod([0, v, 0], [0.06, v, 0], 0.012, 0.012, 4); b.rod([0.07, 1.2, 0.02], [0.05, high - 0.1, 0.01], 0.005, 0.005, 4, false); });
  return b;
}

/** Steel drum of 200 l, foot at (x, y, z) */
export function drum(b: Build, x: number, z: number, y: number, hex: number, lying = 0): Build {
  const body = (): void => {
    const r = 0.29;
    b.use('paint', hex).tone(0.9 + 0.2 * b.rnd(Math.round(x * 31 + z * 17 + y * 7))).turn([[r + 0.008, 0], [r + 0.008, 0.03], [r, 0.04], [r, 0.28], [r + 0.014, 0.3], [r, 0.32], [r, 0.57], [r + 0.014, 0.59], [r, 0.61], [r, 0.85], [r + 0.008, 0.86], [r + 0.008, 0.885], [r + 0.008, 0.885], [r - 0.012, 0.885]], 14).turn([[r - 0.012, 0.885], [r - 0.014, 0.865]], 14).disc(r - 0.012, 0.866, 1, 14);
    if (lying) b.disc(r, 0, -1, 14);
    b.fine(() => { b.use('plain', 0x8a8e90, 0.4); for (const [a, q] of [[0.4, 0.035], [3.5, 0.02]]) b.at(Math.cos(a) * 0.2, 0.866, Math.sin(a) * 0.2, 0, () => { b.turn([[q, 0], [q, 0.02], [q, 0.02], [0, 0.022]], 7); }); });
  };
  return lying ? b.at(x, y + 0.3, z, lying, body, Math.PI / 2) : b.at(x, y, z, b.rnd(Math.round(x * 13 + z * 5)) * 6, body);
}

/** Crate of planks with battens */
export function crate(b: Build, w: number, h: number, l: number, x: number, y: number, z: number, hex: number, yaw = 0): Build {
  return b.at(x, y, z, yaw, () => {
    b.use('boards', hex).box(w - 0.05, h - 0.03, l - 0.05, 0, 0.03, 0, { grain: 'x', shade: [0.8, 1] });
    b.use('wood', hex).tone(1.12);
    for (const e of [-1, 1]) for (const f of [-1, 1]) {
      b.box(0.09, h, 0.03, e * (w / 2 - 0.045), 0, f * (l / 2 - 0.012), { grain: 'y' }).box(0.03, h, 0.09, e * (w / 2 - 0.012), 0, f * (l / 2 - 0.055), { grain: 'y' });
      b.fine(() => b.box(w - 0.18, 0.09, 0.028, 0, e > 0 ? h - 0.09 : 0, f * (l / 2 - 0.012)).box(0.028, 0.09, l - 0.18, f * (w / 2 - 0.012), e > 0 ? h - 0.09 : 0, 0));
    }
  });
}

/** Hay around a pole, combed down by the rain */
export function haystack(b: Build, hex: number, r = 1.3, h = 2.4, snow = false): Build {
  const n = 18, R = (v: number): number => [0.92, 1.02, 1, 0.86, 0.6, 0.3, 0.05][Math.round(v * 6)], Y = (v: number): number => [0, 0.16, 0.38, 0.62, 0.82, 0.95, 1.02][Math.round(v * 6)];
  b.use('straw', hex).patch(n, 6, (u, v) => { const a = u * TAU, k = r * R(v) * (0.9 + 0.2 * valueNoise(Math.sin(a) * 2.2 + b.seed, Math.cos(a) * 2.2 + v * 3)); return [Math.sin(a) * k, h * Y(v) - 0.05, Math.cos(a) * k]; }, { loop: true, turn: true, shade: (_, v) => [0.55, 0.8, 0.95, 1.05, 1.1, 1.05, 0.9][Math.round(v * 6)] });
  b.use('wood', 0x6b5540).rod([0, h * 0.9, 0], [0.04, h + 0.75, 0.02], 0.045, 0.035, 6);
  b.use('straw', hex).tone(0.85).patch(n, 1, (u, v) => { const a = u * TAU, k = r * (0.95 + (1 - v) * (0.04 + 0.32 * valueNoise(Math.sin(a) * 3, Math.cos(a) * 3 + b.seed))); return [Math.sin(a) * k, 0.01 + v * 0.16, Math.cos(a) * k]; }, { loop: true, turn: true, shade: (_, v) => 0.6 + 0.2 * v });
  // Straws that stand off
  b.fine(() => { for (let i = 0; i < 46; i++) { const a = b.rnd(i + 200) * TAU, v = b.rnd(i + 300), k = r * (1 - 0.75 * v * v) * 0.96, y = h * v * 0.95, q = 0.14 + b.rnd(i + 400) * 0.16, d = b.rnd(i + 500) - 0.5; b.tone(0.8 + 0.5 * b.rnd(i + 600)).face([[Math.sin(a) * k, y, Math.cos(a) * k], [Math.sin(a + 0.03) * k, y - 0.01, Math.cos(a + 0.03) * k], [Math.sin(a + d * 0.3) * (k + q * 0.6), y - q, Math.cos(a + d * 0.3) * (k + q * 0.6)]], [[0, 0], [0.03, 0], [0, 0.2]]); } });
  if (snow) b.use('snow', SNOW).patch(14, 3, (u, v) => { const a = u * TAU, k = r * [0.8, 0.62, 0.32, 0][Math.round(v * 3)] * (0.92 + 0.2 * b.rnd(Math.round(u * 14) % 14 + 700)); return [Math.sin(a) * k, h * [0.72, 0.9, 1.02, 1.08][Math.round(v * 3)], Math.cos(a) * k]; }, { loop: true });
  return b;
}

export function well(b: Build, stoneHex: number, roofHex: number, snow = false): Build {
  b.use('stone', stoneHex).turn([[1.02, -0.1], [0.98, 0.8]], 18, 0.03).tone(0.7).patch(18, 1, (u, v) => { const a = -u * TAU; return [Math.sin(a) * 0.72, 0.3 + v * 0.5, Math.cos(a) * 0.72]; }, { loop: true, shade: (_, v) => 0.3 + 0.7 * v });
  b.use('concrete', 0xa09a8c).turn([[0.7, 0.8], [0.7, 0.93], [0.7, 0.93], [1.06, 0.93], [1.06, 0.93], [1.06, 0.8]].reverse() as Array<[number, number]>, 18, 0.03);
  b.use('plain', 0x0d1518, 0.08).disc(0.74, 0.34, 1, 16);
  b.use('wood', 0x6b523a);
  for (const e of [-1, 1]) b.box(0.15, 2.35, 0.15, e * 0.9, 0, 0, { shade: [0.8, 0.9] }).box(0.09, 0.09, 1.25, e * 0.9, 2.02, 0);
  for (const e of [-1, 1]) {
    b.use('shingle', roofHex).patch(4, 2, (u, v) => [(e > 0 ? u - 0.5 : 0.5 - u) * 2.5, 2.05 + 0.55 * v, e * 0.78 * (1 - v)]);
    b.use('boards', 0x6b523a).tone(0.6).patch(1, 1, (u, v) => [(e > 0 ? 0.5 - u : u - 0.5) * 2.5, 2.0 + 0.55 * v, e * 0.78 * (1 - v)]);
    b.use('wood', 0x6b523a).box(2.5, 0.07, 0.05, 0, 2.01, e * 0.78);
    b.use('boards', 0x7a6046); b.at(e * 0.98, 0, 0, (e * Math.PI) / 2, () => { b.face([[-0.7, 2.05, 0], [0.7, 2.05, 0], [0, 2.56, 0]], [[0, 0], [0, 1.4], [0.5, 0.7]]); });
    if (snow) b.use('snow', SNOW).patch(6, 2, (u, v) => [(e > 0 ? u - 0.5 : 0.5 - u) * 2.54, 2.08 + 0.55 * v + 0.13 * Math.min(1, v * 2 + 0.2), e * 0.81 * (1 - v)]);
  }
  b.use('bark', 0x7a6048).rod([-0.98, 1.45, 0], [0.98, 1.45, 0], 0.09, 0.09, 8);
  b.fine(() => {
    b.use('plain', IRON, 0.5).rod([0.98, 1.45, 0], [1.14, 1.45, 0], 0.018, 0.018, 5).rod([1.14, 1.45, 0], [1.14, 1.2, 0.12], 0.018, 0.018, 5).rod([1.14, 1.2, 0.12], [1.32, 1.2, 0.12], 0.022, 0.022, 5);
    b.use('plain', ROPE, 0.95).at(-0.13, 1.45, 0, 0, () => { b.turn([[0.11, 0], [0.115, 0.03], [0.11, 0.06], [0.115, 0.09], [0.11, 0.12], [0.115, 0.15], [0.11, 0.18], [0.115, 0.21]], 8); }, 0, -Math.PI / 2).rod([0, 1.4, 0.11], [0, 1.22, 0.11], 0.012, 0.012, 5, false);
    b.at(0, 0.94, 0.12, 0, () => { b.use('wood', 0x8a6a48).turn([[0.12, 0], [0.155, 0.28], [0.155, 0.28], [0.135, 0.28], [0.12, 0.06]], 10).disc(0.12, 0.05, 1, 10); b.use('plain', IRON, 0.5); for (const h of [0.05, 0.21]) b.turn([[0.128 + h * 0.13, h], [0.132 + h * 0.13, h + 0.03]], 10); });
  });
  return b;
}

/** Lying fuel tank, 6 m long, on two saddles */
export function fuelTank(b: Build, hex: number, band: number, snow = false): Build {
  const R = 1.35, L = 6;
  b.use('concrete', 0x8b8780);
  for (const z of [-2, 2]) slab(b, [[-1.25, -0.5], [1.25, -0.5], [1.18, 1.5], [-1.18, 1.5]], 0.4, z);
  b.at(0, 2.2, 0, 0, () => {
    b.use('paint', hex).turn([[0, -L / 2 - 0.32], [0.7, -L / 2 - 0.24], [1.15, -L / 2 - 0.08], [R, -L / 2 + 0.12], [R, -L / 2 + 0.12], [R, -0.26], [R, 0.26], [R, L / 2 - 0.12], [R, L / 2 - 0.12], [1.15, L / 2 + 0.08], [0.7, L / 2 + 0.24], [0, L / 2 + 0.32]], 26);
    b.use('paint', band).turn([[R + 0.006, -0.26], [R + 0.006, 0.26]], 26);
    b.use('paint', hex).tone(0.82); for (const y of [-2, -1, 1, 2]) b.turn([[R, y - 0.03], [R + 0.018, y - 0.025], [R + 0.018, y + 0.025], [R, y + 0.03]], 26);
  }, Math.PI / 2);
  b.use('paint', hex).tone(0.9).at(0, 3.5, 0.9, 0, () => { b.turn([[0.32, 0], [0.32, 0.2], [0.32, 0.2], [0.38, 0.2], [0.38, 0.26], [0.38, 0.26], [0, 0.29]], 14); });
  b.fine(() => {
    b.use('plain', STEEL, 0.4);
    // Ladder, walkway with railing
    for (const e of [-0.22, 0.22]) { b.rod([R + 0.28, 0, -0.9 + e], [R + 0.28, 3.4, -0.9 + e], 0.024, 0.024, 6).rod([R + 0.28, 3.4, -0.9 + e], [0.5, 3.66, -0.9 + e], 0.024, 0.024, 6); }
    for (let i = 1; i < 12; i++) b.rod([R + 0.28, i * 0.29, -1.12], [R + 0.28, i * 0.29, -0.68], 0.014, 0.014, 5);
    b.box(0.8, 0.05, 3.2, 0, 3.58, -0.6); for (const e of [-1, 1]) { b.rod([e * 0.4, 4.4, -2.2], [e * 0.4, 4.4, 1], 0.018, 0.018, 5); for (const z of [-2.2, -1.1, 0, 1]) b.rod([e * 0.4, 3.6, z], [e * 0.4, 4.4, z], 0.016, 0.016, 5); }
    b.rod([0, 0.85, 2.6], [0, 0.45, 2.6], 0.07, 0.07, 8).rod([0, 0.45, 2.6], [0, 0.45, 3.7], 0.05, 0.05, 8); b.use('plain', 0xb8392b, 0.4).at(0, 0.62, 3.4, 0, () => { b.turn([[0.10, 0], [0.13, 0.015], [0.10, 0.03]], 12); });
  });
  if (snow) b.use('snow', SNOW).patch(8, 10, (u, v) => { const a = (u - 0.5) * 1.5, k = Math.min(1, Math.min(u, 1 - u) * 4) * Math.min(1, Math.min(v, 1 - v) * 8); return [Math.sin(a) * (R + 0.02 + 0.16 * k), 2.2 + Math.cos(a) * (R + 0.02 + 0.16 * k), (0.5 - v) * 5.9]; });
  return b;
}

/** Fuel pump under a roof on two posts */
export function pumpStand(b: Build, snow = false, red = true): Build {
  b.use('concrete', 0x8b8780).box(1.7, 0.36, 1.1, 0, -0.18, 0);
  b.use('paint', 0xb93a2c).box(0.7, 1.62, 0.48, 0, 0.18, 0);
  b.use('paint', 0xd9d7cf).box(0.74, 0.3, 0.52, 0, 1.6, 0).box(0.6, 0.5, 0.02, 0, 0.45, 0.245);
  b.use('plain', 0x0f1a16, 0.12).box(0.52, 0.32, 0.03, 0, 1.14, 0.24);
  b.fine(() => {
    b.use('plain', 0xd8e0d6, 0.5); for (const v of [1.2, 1.32]) b.box(0.34, 0.06, 0.01, -0.03, v, 0.257);
    b.use('plain', 0x141618, 0.6); const h: P3[] = [[0.36, 1.45, 0.05], [0.52, 1.2, 0.12], [0.56, 0.7, 0.15], [0.48, 0.42, 0.14], [0.42, 0.62, 0.12], [0.42, 1.0, 0.1]]; for (let i = 0; i < 5; i++) b.rod(h[i], h[i + 1], 0.02, 0.02, 6, false);
    b.use('plain', STEEL, 0.3).rod([0.42, 1, 0.1], [0.4, 1.12, 0.1], 0.025, 0.02, 6).rod([0.4, 1.1, 0.1], [0.4, 1.0, 0.26], 0.014, 0.012, 5);
  });
  for (const e of [-1, 1]) { b.use('concrete', 0x8b8780).box(0.4, 0.4, 0.4, e * 1.6, -0.18, 0); b.use('paint', 0xb5babd).box(0.16, 3.25, 0.16, e * 1.6, 0.2, 0); }
  b.use('paint', 0xd9d6cc).box(5.4, 0.32, 3.6, 0, 3.42, 0); b.use('sheet', 0x8d9498).box(5.2, 0.02, 3.4, 0, 3.4, 0).face([[-2.7, 3.745, 1.8], [2.7, 3.745, 1.8], [2.7, 3.745, -1.8], [-2.7, 3.745, -1.8]], [[0, 0], [5.4, 0], [5.4, 3.6], [0, 3.6]]);
  if (red) b.use('paint', 0xb93a2c).box(5.44, 0.13, 3.64, 0, 3.5, 0);
  if (snow) b.use('snow', SNOW).patch(10, 7, (u, v) => { const k = Math.min(1, Math.min(u, 1 - u) * 14 + 0.05) * Math.min(1, Math.min(v, 1 - v) * 10 + 0.05); return [(u - 0.5) * 5.46, 3.74 + 0.24 * k, (0.5 - v) * 3.66]; });
  return b;
}

/** Saw bench under a roof of sheets */
export function sawmill(b: Build, snow = false): Build {
  b.use('wood', 0x6b523a);
  for (const x of [-3.2, 0, 3.2]) for (const z of [-1.9, 1.9]) { if (x === 0 && z > 0) continue; b.box(0.2, 3.3, 0.2, x, -0.3, z, { shade: [0.8, 0.8] }); for (const e of x ? [-Math.sign(x)] : [-1, 1]) b.at(x + e * 0.36, 2.55, z, 0, () => { b.box(0.11, 1.05, 0.09, 0, -0.52, 0); }, 0, -e * 0.78); }
  for (const z of [-1.9, 1.9]) b.box(7, 0.22, 0.16, 0, 2.86, z); for (let i = 0; i < 6; i++) b.box(0.1, 0.16, 4.9, -3 + i * 1.2, 3.06, 0, { pitch: 0.08 });
  b.at(0, 3.3, 0, 0, () => { b.use('sheet', 0x8a5a44).face([[-3.75, 0, 2.5], [3.75, 0, 2.5], [3.75, 0, -2.5], [-3.75, 0, -2.5]], [[0, 0], [7.5, 0], [7.5, 5], [0, 5]]).tone(0.5).face([[-3.75, -0.03, -2.5], [3.75, -0.03, -2.5], [3.75, -0.03, 2.5], [-3.75, -0.03, 2.5]], [[0, 0], [7.5, 0], [7.5, 5], [0, 5]]); if (snow) b.use('snow', SNOW).patch(12, 7, (u, v) => { const k = Math.min(1, Math.min(u, 1 - u) * 16 + 0.06) * Math.min(1, Math.min(v, 1 - v) * 11 + 0.06); return [(u - 0.5) * 7.6, 0.01 + 0.24 * k, (0.5 - v) * 5.1]; }); }, 0.08);
  // Bench with blade, rails, a trunk half sawn, planks, sawdust
  b.use('paint', 0x47606a).box(5.6, 0.14, 0.8, 0, 0.86, 0).box(0.9, 0.6, 0.62, 0.5, 0.24, 0); b.use('plain', IRON, 0.5); for (const x of [-2.5, -0.9, 1.6, 2.6]) for (const z of [-0.32, 0.32]) b.box(0.08, 0.88, 0.08, x, 0, z);
  b.use('plain', 0xb9c0c4, 0.25).at(0.4, 1.12, 0, 0, () => { b.disc(0.56, 0.006, 1, 28).disc(0.56, -0.006, -1, 28); }, Math.PI / 2);
  b.fine(() => { b.use('plain', 0xb9c0c4, 0.25); for (let i = 0; i < 28; i++) { const a = (i / 28) * TAU; b.face([[0.4 + Math.cos(a) * 0.55, 1.12 + Math.sin(a) * 0.55, 0], [0.4 + Math.cos(a + 0.2) * 0.55, 1.12 + Math.sin(a + 0.2) * 0.55, 0], [0.4 + Math.cos(a + 0.19) * 0.61, 1.12 + Math.sin(a + 0.19) * 0.61, 0]], [[0, 0], [0.1, 0], [0, 0.1]]); } b.use('plain', STEEL, 0.35); for (const z of [-0.3, 0.3]) b.rod([-2.7, 1.02, z], [2.7, 1.02, z], 0.025, 0.025, 6); });
  b.at(-1.45, 1.26, 0, Math.PI / 2, () => { b.log(2.6, 0.23, 0, 0, 0); });
  for (let i = 0; i < 5; i++) b.use('wood', 0xb8925e).tone(0.85 + 0.3 * b.rnd(i)).box(3, 0.045, 0.26, 1.2 + b.rnd(i + 5) * 0.3, 0.05 + i * 0.055, 1.35 + (b.rnd(i + 9) - 0.5) * 0.08);
  b.use('gravel', 0xc9a468).patch(14, 3, (u, v) => { const a = u * TAU, r = (1 - v) * (0.85 + 0.12 * Math.sin(a * 3)); return [0.5 + Math.sin(a) * r * 1.3, 0.02 + 0.3 * v * v + 0.1 * v, -0.55 + Math.cos(a) * r * 0.75]; }, { loop: true });
  return b;
}

/** Lattice mast, 34 m, red and white, with dishes */
export function mast(b: Build, H = 34): Build {
  const leg = (y: number): number => 1.5 - (y / H) * 1.15, Q = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  b.use('concrete', 0x8b8780); for (const [i, j] of Q) b.box(0.8, 0.7, 0.8, i * 1.5, -0.45, j * 1.5);
  for (let k = 0; k < 17; k++) {
    const y0 = k * 2, y1 = y0 + 2, a = leg(y0), c = leg(y1);
    b.use('paint', ((y0 / 6) | 0) & 1 ? 0xdedcd4 : 0xb5342a);
    Q.forEach(([i, j], q) => {
      const [m, n] = Q[(q + 1) % 4];
      b.rod([i * a, y0, j * a], [i * c, y1, j * c], 0.06, 0.06, 6, false).rod([i * a, y0, j * a], [m * c, y1, n * c], 0.026, 0.026, 5, false).rod([m * a, y0, n * a], [i * c, y1, j * c], 0.026, 0.026, 5, false).rod([i * a, y0, j * a], [m * a, y0, n * a], 0.024, 0.024, 5, false);
    });
  }
  b.use('plain', STEEL, 0.45).rod([0, H - 0.2, 0], [0, H + 0.2, 0], 0.05, 0.03, 6);
  for (const [y, yaw, r, x] of [[24, 0, 0.9, 0], [28, 2.2, 0.7, 0.2], [20.5, 4, 0.6, 0]]) b.at(x, y, 0, yaw, () => {
    b.use('paint', 0xdadcd8).at(0, 0, 0.75 + r * 0.2, 0, () => { b.turn([[0, 0], [r * 0.5, 0.05], [r, 0.2], [r, 0.2], [r, 0.42]], 20).turn([[r, 0.42], [0, 0.46]], 20); }, Math.PI / 2);
    b.use('plain', STEEL, 0.45).rod([0, 0, 0.1], [0, 0, 0.8 + r * 0.2], 0.05, 0.05, 6);
  });
  // Ladder, cables, a cabinet at the foot
  b.fine(() => { b.use('plain', STEEL, 0.45); for (const e of [-0.18, 0.18]) b.rod([e, 0.2, 1.42], [e, 12, 1.05], 0.02, 0.02, 5, false); for (let i = 1; i < 34; i++) b.rod([-0.18, i * 0.35, 1.43 - i * 0.0109], [0.18, i * 0.35, 1.43 - i * 0.0109], 0.012, 0.012, 4, false); b.use('plain', 0x1b1d1f, 0.7); for (const e of [0.3, 0.36]) b.rod([e, 0, 1.4], [e, 12, 1.02], 0.018, 0.018, 5, false); });
  b.use('paint', 0xa9afb0).box(0.7, 1.2, 0.45, 0.9, 0.05, 0.2, { shade: [0.85, 1] });
  return b;
}

/** Tracked excavator with its arm lowered, 5.5 m reach to +z */
export function excavator(b: Build, hex = 0xcf9a22, grab = false): Build {
  const Y = (k = 1): Build => b.use('paint', hex).tone(k), dark = (k = 1): Build => b.use('plain', 0x24272a, 0.8).tone(k);
  for (const e of [-1, 1]) b.at(e * 1.1, 0, 0, Math.PI / 2, () => {
    const line: Array<[number, number]> = []; for (let i = 0; i <= 6; i++) line.push([1.45 + Math.sin((i / 6) * Math.PI) * 0.38, 0.4 - Math.cos((i / 6) * Math.PI) * 0.38]); for (let i = 0; i <= 6; i++) line.push([-1.45 - Math.sin((i / 6) * Math.PI) * 0.38, 0.4 + Math.cos((i / 6) * Math.PI) * 0.38]);
    dark(); slab(b, line, 0.52); Y(0.7).box(2.7, 0.3, 0.56, 0, 0.26, 0);
    b.fine(() => { dark(0.7); for (let i = 0; i < 24; i++) { const x = -1.5 + i * 0.13; b.box(0.05, 0.05, 0.56, x, -0.02, 0).box(0.05, 0.05, 0.56, x, 0.77, 0); } for (const x of [-1.45, -0.7, 0, 0.7, 1.45]) b.use('plain', 0x55595c, 0.5).at(x, Math.abs(x) > 1 ? 0.4 : 0.2, 0, 0, () => { b.turn([[Math.abs(x) > 1 ? 0.25 : 0.13, -0.29], [Math.abs(x) > 1 ? 0.25 : 0.13, 0.29]], 10).disc(Math.abs(x) > 1 ? 0.25 : 0.13, 0.29, 1, 10).disc(Math.abs(x) > 1 ? 0.25 : 0.13, -0.29, -1, 10); }, Math.PI / 2); });
  });
  dark().turn([[0.75, 0.55], [0.75, 0.9]], 16).box(1.7, 0.3, 1.6, 0, 0.42, 0);
  // Upper part: engine at the back, cab at the front left
  Y().at(0, 0, 0, -Math.PI / 2, () => { slab(b, [[-1.75, 0.95], [1.1, 0.88], [1.15, 1.15], [1.15, 1.35], [-0.2, 1.95], [-1.65, 1.95], [-1.95, 1.6], [-1.95, 1.15]], 2.5); });
  dark().box(2.52, 0.32, 0.6, 0, 1.0, -1.55); Y(0.8); b.fine(() => { for (const e of [-1, 1]) for (let i = 0; i < 6; i++) dark().box(0.03, 0.035, 0.6, e * 1.255, 1.35 + i * 0.07, -1.05); b.use('plain', 0x3a3d40, 0.6).rod([0.7, 1.9, -1.2], [0.7, 2.45, -1.2], 0.06, 0.06, 8); });
  b.at(-0.72, 0, 0.45, -Math.PI / 2, () => { b.use('plain', 0x121b20, 0.08); slab(b, [[-0.68, 1.3], [0.66, 1.3], [0.7, 1.75], [0.42, 3.1], [-0.68, 3.1]], 0.98); Y(); slab(b, [[-0.72, 3.1], [0.46, 3.1], [0.4, 3.2], [-0.66, 3.2]], 1.06); for (const f of [-0.5, 0.5]) { b.rod([0.68, 1.75, f], [0.42, 3.1, f], 0.045, 0.045, 5).rod([-0.68, 1.3, f], [-0.68, 3.1, f], 0.05, 0.05, 5).rod([-0.05, 1.3, f], [-0.05, 3.1, f], 0.04, 0.04, 5).rod([0.66, 1.3, f], [0.7, 1.75, f], 0.045, 0.045, 5); b.box(1.36, 0.42, 0.04, 0, 1.25, f * 0.99); } });
  // Arm: boom with a bend, stick, bucket, rams
  b.at(0.45, 0, 0, -Math.PI / 2, () => {
    Y(); slab(b, [[0.75, 1.35], [1.05, 1.3], [2.35, 3.3], [1.95, 3.45]], 0.36); slab(b, [[1.95, 3.45], [2.35, 3.3], [4.05, 3.75], [4.0, 3.98], [2.25, 3.8]], 0.34);
    slab(b, [[3.75, 4.2], [4.05, 4.3], [4.98, 1.35], [4.78, 1.3]].reverse() as Array<[number, number]>, 0.26);
    if (grab) {
      // Two curved claws for logs
      dark(1.5).box(0.34, 0.45, 0.34, 4.9, 1.05, 0); for (const e of [-1, 1]) for (const z of [-0.24, 0.24]) b.patch(1, 6, (u, v) => { const a = v * 2.3; return [4.9 + e * (0.12 + Math.sin(a) * 0.5), 1.1 - (1 - Math.cos(a)) * 0.36, z + (u - 0.5) * 0.1]; }, { both: true });
    } else {
      dark(1.4); slab(b, [[4.65, 1.45], [4.75, 0.62], [5.35, 0.45], [5.5, 0.6], [5.2, 1.4]], 0.85); b.fine(() => { for (let i = 0; i < 5; i++) b.box(0.24, 0.05, 0.08, 4.75, 0.55, -0.36 + i * 0.18, { roll: 0.35 }); });
    }
    b.use('plain', 0xc3c8ca, 0.2); const ram = (p: P3, q: P3): void => { const m = p.map((v, i) => v + (q[i] - v) * 0.6) as P3; dark(1.2).rod(p, m, 0.075, 0.075, 8); b.use('plain', 0xc3c8ca, 0.2).rod(m, q, 0.04, 0.04, 7); };
    ram([1.15, 1.25, 0.24], [2.2, 3.0, 0.24]); ram([1.15, 1.25, -0.24], [2.2, 3.0, -0.24]); ram([2.35, 3.95, 0], [3.75, 4.25, 0]); ram([4.15, 3.55, 0], [4.98, 1.65, 0]);
  });
  return b;
}

/** Container or cabin of ribbed steel, 2.6 x 2.6 x 6.2 m, standing on feet */
export function cabin(b: Build, hex: number, snow = false): Build {
  const W = 1.3, L = 3.1, Y = 0.5, H = 2.6;
  b.use('sheet', hex);
  for (const [x, z, yaw, w] of [[0, L, 0, W], [W, 0, Math.PI / 2, L], [0, -L, Math.PI, W], [-W, 0, -Math.PI / 2, L]]) b.at(x - Math.sin(yaw) * 0.05, 0, z - Math.cos(yaw) * 0.05, yaw, () => { b.use('sheet', hex).face([[-w, Y, 0], [w, Y, 0], [w, Y + H, 0], [-w, Y + H, 0]], [[0, 0], [w * 2, 0], [w * 2, H], [0, H]], [0.85, 0.85, 1, 1]); });
  b.use('paint', hex).tone(0.85);
  for (const x of [-1, 1]) for (const z of [-1, 1]) b.box(0.16, H, 0.16, x * (W - 0.08), Y, z * (L - 0.08));
  for (const y of [Y, Y + H - 0.14]) for (const e of [-1, 1]) b.box(0.12, 0.14, L * 2 - 0.3, e * (W - 0.06), y, 0).box(W * 2 - 0.3, 0.14, 0.12, 0, y, e * (L - 0.06));
  b.use('sheet', 0x8a9194).face([[-W, Y + H, L], [W, Y + H, L], [W, Y + H, -L], [-W, Y + H, -L]], [[0, 0], [0, 2.6], [6.2, 2.6], [6.2, 0]]);
  b.use('concrete', 0x77736c); for (const x of [-1, 1]) for (const z of [-2.6, 0, 2.6]) b.box(0.32, 0.75, 0.32, x, -0.25, z);
  b.use('paint', 0xd6d2c6).at(0.5, 0, L, 0, () => { b.box(1.05, 2.1, 0.06, 0, Y + 0.08, -0.01).tone(0.8).box(0.9, 1.95, 0.05, 0, Y + 0.12, 0.02); b.use('plain', 0x101a20, 0.1).box(0.4, 0.45, 0.02, 0, Y + 1.35, 0.05); b.use('plain', IRON, 0.4).box(0.03, 0.18, 0.05, 0.36, Y + 1, 0.06); });
  b.use('sheet', 0x7d8487).box(1.3, 0.05, 0.9, 0.5, Y, L + 0.45).box(1.1, 0.05, 0.3, 0.5, Y - 0.25, L + 1.0);
  b.fine(() => { b.use('plain', STEEL, 0.4); for (const e of [-0.6, 0.6]) b.rod([0.5 + e, Y, L + 0.85], [0.5 + e, Y + 1, L + 0.85], 0.02, 0.02, 5).rod([0.5 + e, Y + 1, L + 0.85], [0.5 + e, Y + 1, L], 0.02, 0.02, 5); b.use('paint', 0xc9ccca).box(0.35, 0.55, 0.75, -W - 0.12, Y + 0.5, -1.7); });
  for (const e of [-1, 1]) b.at(e * (W - 0.02), 0, -e * 0.8, (e * Math.PI) / 2, () => { b.use('plain', 0x101a20, 0.08).box(1.35, 0.68, 0.03, 0, 1.62, 0.0); b.use('paint', 0xd6d2c6); for (const y of [1.56, 2.28]) b.box(1.5, 0.07, 0.07, 0, y, 0.02); for (const x of [-0.71, 0, 0.71]) b.box(0.07, 0.68, 0.07, x, 1.62, 0.02); if (snow) b.use('snow', SNOW).box(1.46, 0.05, 0.08, 0, 1.63, 0.04); });
  if (snow) b.use('snow', SNOW).patch(6, 12, (u, v) => { const k = Math.min(1, Math.min(u, 1 - u) * 7 + 0.05) * Math.min(1, Math.min(v, 1 - v) * 14 + 0.05); return [(u - 0.5) * 2.66, Y + H + 0.01 + (0.24 + 0.09 * Math.sin(v * 9 + b.seed)) * k, (0.5 - v) * 6.26]; });
  return b;
}

/** Dome of triangular panels, 8 m across, with a lobby */
export function geoDome(b: Build, hex = 0xd9ddda, edge = 0xb8531f, snow = false): Build {
  const g = new THREE.IcosahedronGeometry(4, 3).toNonIndexed(), p = g.attributes.position, keep: number[] = [];
  for (let i = 0; i < p.count; i += 3) { const y = [0, 1, 2].map((k) => p.getY(i + k)); if (Math.max(...y) > 0.05) for (let k = 0; k < 3; k++) keep.push(p.getX(i + k), Math.max(-0.3, y[k]), p.getZ(i + k)); }
  const d = new THREE.BufferGeometry(); d.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3)); d.computeVertexNormals(); g.dispose();
  const seen = new Set<string>(), lines: Array<[P3, P3]> = [];
  for (let i = 0; i < keep.length; i += 9) for (let k = 0; k < 3; k++) { const a = keep.slice(i + k * 3, i + k * 3 + 3) as P3, c = keep.slice(i + ((k + 1) % 3) * 3, i + ((k + 1) % 3) * 3 + 3) as P3, key = [a, c].map((q) => q.map((v) => v.toFixed(2)).join()).sort().join('|'); if (!seen.has(key)) { seen.add(key); lines.push([a, c]); } }
  b.use('cloth', hex, 0.6).geo(d);
  b.fine(() => { b.use('plain', 0x9aa0a2, 0.5); for (const [a, c] of lines) b.rod(a, c, 0.022, 0.022, 4, false); });
  b.use('paint', edge).turn([[4.02, -0.3], [4.06, 0.32], [4.06, 0.32], [3.95, 0.4]], 30);
  b.at(0, 0, 3.7, 0, () => { b.use('paint', edge).box(1.6, 2.3, 1.3, 0, -0.1, 0, { shade: [0.8, 1] }); b.use('paint', 0xd6d2c6).box(1.06, 2.02, 0.05, 0, 0.05, 0.64); b.use('plain', 0x101a20, 0.1).box(0.5, 0.6, 0.02, 0, 1.25, 0.67); b.use('plain', IRON, 0.4).box(0.03, 0.18, 0.06, 0.4, 1, 0.68); });
  if (snow) b.use('snow', SNOW).patch(20, 4, (u, v) => { const a = u * TAU, q = [0.72, 0.62, 0.45, 0.22, 0][Math.round(v * 4)] * (0.85 + 0.25 * valueNoise(Math.sin(a) * 2 + 3, Math.cos(a) * 2)), r = 4.03 + 0.13 * Math.min(1, v * 3); return [Math.sin(a) * Math.sin(q) * r, Math.cos(q) * r, Math.cos(a) * Math.sin(q) * r]; }, { loop: true });
  return b;
}

/** Big dish on a pillar */
export function dish(b: Build): Build {
  b.use('concrete', 0x8b8780).turn([[0.75, -0.3], [0.72, 0.22], [0.72, 0.22], [0, 0.24]], 14);
  b.use('paint', 0x8d969d).turn([[0.3, 0.2], [0.2, 3], [0.2, 3], [0.28, 3.02], [0.28, 3.3], [0, 3.32]], 12);
  b.at(0, 3.9, 0.35, 0, () => {
    const R = 2.05, D = 0.75, y = (r: number): number => D * (r / R) ** 2, line = [0, 0.7, 1.3, 1.75, R].map((r): [number, number] => [r, y(r)]);
    b.use('paint', 0xdcdedb).patch(26, 4, (u, v) => { const a = -u * TAU, [r, h] = line[Math.round((1 - v) * 4)]; return [Math.sin(a) * r, h + 0.03, Math.cos(a) * r]; }, { loop: true });
    b.tone(0.8).turn([[0, 0], ...line.slice(1)] as Array<[number, number]>, 26); b.turn([[R, D], [R + 0.05, D + 0.02], [R, D + 0.05]], 26);
    b.use('plain', IRON, 0.5); for (let i = 0; i < 3; i++) { const a = i * 2.094; b.rod([Math.cos(a) * R * 0.8, y(R * 0.8), Math.sin(a) * R * 0.8], [Math.cos(a) * 0.1, 1.75, Math.sin(a) * 0.1], 0.025, 0.025, 5); }
    b.use('paint', 0xc9ccca).at(0, 1.6, 0, 0, () => { b.turn([[0.07, 0], [0.17, 0.04], [0.17, 0.34], [0, 0.36]], 10); });
    b.fine(() => { b.use('plain', 0x7a8185, 0.5); for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU; b.rod([Math.cos(a) * 0.3, -0.12, Math.sin(a) * 0.3], [Math.cos(a) * 1.8, y(1.8) - 0.05, Math.sin(a) * 1.8], 0.02, 0.02, 4, false); } });
  }, 0.7);
  b.use('paint', 0x8d969d).rod([0, 3.15, 0], [0, 3.85, 0.3], 0.16, 0.2, 9);
  return b;
}

/** Wooden fishing boat, 5 m, on trestles; the bow looks to +z */
export function boat(b: Build, hex: number, snow = false): Build {
  const half = (t: number, v: number): number => 0.92 * (t < 0.25 ? 0.74 + 0.26 * Math.sin((t / 0.25) * Math.PI / 2) : Math.max(0.015, 1 - ((t - 0.25) / 0.75) ** 2.6)) * (0.18 + 0.82 * Math.sin(v * Math.PI / 2) ** 0.8), keel = (t: number): number => 0.5 + 0.42 * t ** 4, rim = (t: number): number => 1.32 + 0.4 * t ** 2.2;
  const P = (e: number, t: number, v: number, k = 1): P3 => [e * half(t, v) * k, keel(t) + (rim(t) - keel(t)) * v, -2.4 + t * (4.7 + 0.35 * v)];
  for (const e of [-1, 1]) {
    b.use('boards', hex).patch(12, 5, (u, v) => P(e, e > 0 ? 1 - u : u, v), { shade: (_, v) => 0.75 + 0.3 * v });
    b.use('boards', 0x9a8262).tone(0.7).patch(12, 4, (u, v) => { const q = P(e, e > 0 ? u : 1 - u, v, 0.94); q[1] += 0.05; return q; });
    b.use('paint', 0xdcd8cc).patch(12, 1, (u, v) => { const q = P(e, e > 0 ? 1 - u : u, 0.86 + v * 0.1); q[0] += e * 0.012; return q; });
    b.use('wood', 0x7a5c3e); for (let i = 0; i < 12; i++) b.rod(P(e, i / 12, 1), P(e, (i + 1) / 12, 1), 0.04, 0.04, 5, false);
  }
  b.use('boards', hex).patch(4, 4, (u, v) => { const w = half(0, v); return [(0.5 - u) * 2 * w, keel(0) + (rim(0) - keel(0)) * v, -2.4]; }, { both: true });
  b.use('wood', 0x8f7450); for (const t of [0.22, 0.48, 0.72]) b.box(half(t, 0.75) * 1.9, 0.04, 0.26, 0, rim(t) - 0.24, -2.4 + t * 4.8);
  b.use('boards', 0x7a6248).face([[-0.6, 0.68, 0.9], [0.6, 0.68, 0.9], [0.6, 0.68, -2.3], [-0.6, 0.68, -2.3]], [[0, 0], [0, 1.2], [3.2, 1.2], [3.2, 0]], [0.6, 0.6, 0.6, 0.6]);
  b.use('wood', 0x5b4533); for (const z of [-1.4, 1.2]) { b.box(1.7, 0.16, 0.18, 0, 0.36, z); for (const e of [-1, 1]) { b.box(0.13, 0.5, 0.13, e * 0.62, -0.08, z).box(0.12, 0.5, 0.1, e * 0.7, 0.5, z, { roll: -e * 0.35 }); } }
  b.fine(() => { b.use('wood', 0xa88c62); for (const e of [-0.3, 0.32]) b.rod([e, rim(0.3) - 0.14, -1.7], [e * 0.6, rim(0.8) + 0.02, 1.6], 0.022, 0.022, 6).box(0.13, 0.02, 0.5, e, rim(0.3) - 0.16, -1.85); b.use('plain', 0x4f7a62, 0.95).at(0.1, 0.72, -1.5, 0, () => { b.turn([[0.42, 0], [0.4, 0.1], [0.25, 0.2], [0, 0.22]], 10, 0.3); }); b.use('plain', 0xcf6a2a, 0.5); for (let i = 0; i < 4; i++) b.at(0.1 + Math.cos(i * 1.6) * 0.25, 0.9, -1.5 + Math.sin(i * 1.6) * 0.25, 0, () => { b.turn([[0, 0], [0.055, 0.03], [0.055, 0.08], [0, 0.11]], 7); }); });
  if (snow) b.use('snow', SNOW).patch(4, 8, (u, v) => { const t = 0.04 + (1 - v) * 0.9; return [(u - 0.5) * half(t, 0.8) * 1.85, rim(t) - 0.2 + 0.16 * Math.sin(u * Math.PI), -2.4 + t * 4.85]; }, {});
  return b;
}

/** Frame with fish hung up to dry */
export function fishRack(b: Build): Build {
  for (const z of [-2.2, 0, 2.2]) { for (const x of [-0.9, 0.9]) b.use('bark', 0x75604a).rod([x * 1.15, -0.2, z], [x, 2.35, z], 0.06, 0.05, 7); b.rod([-1, 2.2, z], [1, 2.2, z], 0.045, 0.045, 6); }
  for (const x of [-0.9, 0, 0.9]) b.use('bark', 0x8a7052).rod([x, 2.27, -2.5], [x + 0.03, 2.27, 2.5], 0.04, 0.036, 6);
  for (const x of [-0.9, 0, 0.9]) for (let i = 0; i < 15; i++) { const k = b.rnd(i + x * 40 + 50), z = -2.2 + i * 0.315, l = 0.4 + k * 0.14; b.use('plain', [0xb7a48b, 0x9a8a76, 0xc4b59e][Math.round(k * 9) % 3], 0.55).at(x, 2.2, z, (k - 0.5) * 0.9, () => { b.patch(4, 4, (u, v) => { const a = u * TAU, r = [0.012, 0.055, 0.065, 0.045, 0.015][Math.round(v * 4)]; return [Math.sin(a) * r * 0.4, -l * (1 - v), Math.cos(a) * r]; }, { loop: true }); b.face([[0, -l, -0.01], [0, -l - 0.09, 0.06], [0, -l - 0.09, -0.06]], [[0, 0], [0.1, 0], [0, 0.1]]).face([[0, -l, 0.01], [0, -l - 0.09, -0.06], [0, -l - 0.09, 0.06]], [[0, 0], [0.1, 0], [0, 0.1]]); }); }
  return b;
}

/** Market stall with a striped awning */
export function stall(b: Build, hex: number, snow = false): Build {
  b.use('boards', 0x8a6c4a).box(3, 0.85, 1.05, 0, 0, 0, { grain: 'y', shade: [0.75, 1] }); b.use('wood', 0x9a7c56).box(3.15, 0.06, 1.25, 0, 0.85, 0);
  b.use('wood', 0x6b523a); for (const x of [-1.55, 1.55]) { b.box(0.09, 2.5, 0.09, x, -0.1, -0.75).box(0.09, 2.15, 0.09, x, -0.1, 1.15).box(0.07, 0.07, 1.9, x, 2.24, 0.2, { pitch: 0.16 }); }
  for (let i = 0; i < 8; i++) { const F = (u: number, v: number): P3 => { const x = -1.72 + ((i + u) / 8) * 3.44; return [x, v < 0.01 ? 1.92 : 2.1 + 0.36 * ((v - 0.2) / 0.8) - 0.07 * Math.sin(((v - 0.2) / 0.8) * Math.PI), v < 0.01 ? 1.34 : 1.32 - ((v - 0.2) / 0.8) * 2.2]; }; b.use('cloth', i & 1 ? 0xddd6c4 : hex).patch(1, 5, F, { both: true }); }
  [0xa8402c, 0xc79a4a, 0x5a7a3a, 0xb86a34].forEach((c, i) => { const x = -1.1 + i * 0.73; b.use('wood', 0x9a7a50).box(0.6, 0.2, 0.62, x, 0.91, 0.08, { shade: [0.8, 1] }); b.use('plain', 0x2a221a).box(0.54, 0.02, 0.56, x, 1.1, 0.08); for (let k = 0; k < 12; k++) b.use('plain', c, 0.5).tone(0.8 + 0.4 * b.rnd(k + i * 20)).at(x - 0.2 + (k % 4) * 0.133, 1.08 + 0.015 * b.rnd(k), -0.12 + ((k / 4) | 0) * 0.19, 0, () => { b.turn([[0, 0], [0.07, 0.04], [0.065, 0.1], [0, 0.13]], 7); }); });
  if (snow) b.use('snow', SNOW).patch(8, 4, (u, v) => [(u - 0.5) * 3.46, 2.12 + 0.36 * v - 0.07 * Math.sin(v * Math.PI) + 0.13 * Math.min(1, Math.min(u, 1 - u) * 10 + 0.1) * Math.min(1, Math.min(v, 1 - v) * 6 + 0.15), 1.33 - v * 2.2]);
  return b;
}

/** Steel silo, 4 m wide */
export function silo(b: Build, snow = false): Build {
  b.use('concrete', 0x8b8780).turn([[2.3, -0.6], [2.3, 0.2], [2.3, 0.2], [1.9, 0.22]], 26);
  b.use('sheet', 0xb4babd).turn([[2, 0.2], [2, 7]], 28); b.use('plain', 0x9aa0a3, 0.4); for (let i = 0; i < 7; i++) b.turn([[2, 1.1 * i + 0.25], [2.03, 1.1 * i + 0.27], [2.03, 1.1 * i + 0.32], [2, 1.1 * i + 0.34]], 28);
  b.use('sheet', 0x9aa1a5).turn([[2.14, 6.95], [0.3, 8.0], [0.3, 8.0], [0.3, 8.2], [0, 8.25]], 28).tone(0.5).turn([[1.9, 7.0], [2.14, 6.95]], 28);
  b.fine(() => { b.use('plain', 0x6d7276, 0.45); for (const e of [-0.24, 0.24]) b.rod([e, 0.2, 2.16], [e, 7.3, 2.16], 0.022, 0.022, 5); for (let i = 1; i < 23; i++) b.rod([-0.24, i * 0.31, 2.16], [0.24, i * 0.31, 2.16], 0.013, 0.013, 4); for (let i = 0; i < 6; i++) b.patch(8, 1, (u, v) => { const a = (u - 0.5) * 3.4; return [Math.sin(a) * 0.42, 2.4 + i * 0.9 + v * 0.05, 2.1 + Math.cos(a) * 0.42 + 0.16]; }, { both: true }); });
  b.use('paint', 0x74818a).at(1.75, 0, 0.95, 1.05, () => { b.box(0.8, 1.5, 0.12, 0, 0.3, 0.02); });
  if (snow) b.use('snow', SNOW).patch(26, 3, (u, v) => { const a = u * TAU, r = 2.12 - 1.75 * v; return [Math.sin(a) * r, 6.98 + 1.02 * v + 0.16 * Math.min(1, v * 3 + 0.1), Math.cos(a) * r]; }, { loop: true });
  return b;
}

/** Workshop of sheets with a rolling gate: 9 x 6.4 m, eaves at 4 m */
export function shed(b: Build, hex: number, snow = false): Build {
  const W = 4.5, L = 3.2, H = 4, R = 0.9;
  b.use('concrete', 0x8b8780).box(9.3, 1.1, 6.7, 0, -0.95, 0, { open: 'bottom' });
  for (const [x, z, yaw, w] of [[0, L, 0, W], [W, 0, Math.PI / 2, L], [0, -L, Math.PI, W], [-W, 0, -Math.PI / 2, L]]) b.at(x, 0, z, yaw, () => {
    b.use('sheet', hex); for (const [a, c, s, t] of [[0.15, 0.8, 0.8, 1], [0.8, 3.3, 1, 0.95], [3.3, H, 0.95, 0.6]]) b.face([[-w, a, 0], [w, a, 0], [w, c, 0], [-w, c, 0]], [[0, a], [w * 2, a], [w * 2, c], [0, c]], [s, s, t, t]);
    if (w === W) b.face([[-w, H, 0], [w, H, 0], [0, H + R, 0]], [[0, H], [w * 2, H], [w, H + R]], [0.6, 0.6, 0.7]);
    b.use('paint', 0xc9c6bc); for (const e of [-1, 1]) b.box(0.16, H, 0.04, e * (w - 0.07), 0.1, 0.02);
    if (w === L) for (const e of [-1.3, 1.3]) { b.use('plain', 0x1a262c, 0.1).box(1.4, 0.7, 0.03, e, 2.5, 0.01); b.use('paint', 0xc9c6bc); for (const y of [2.44, 3.18]) b.box(1.54, 0.07, 0.06, e, y, 0.03); for (const q of [-0.73, 0, 0.73]) b.box(0.06, 0.7, 0.06, e + q, 2.5, 0.03); }
  });
  const k = Math.hypot(W, R), a = Math.atan2(R, W);
  for (const e of [-1, 1]) b.at((e * W) / 2, H + R / 2 + 0.08, 0, 0, () => { const w = k / 2 + 0.2; b.use('sheet', 0x59636a).face([[-w, 0, 3.55], [w, 0, 3.55], [w, 0, -3.55], [-w, 0, -3.55]], [[0, 0], [0, w * 2], [7.1, w * 2], [7.1, 0]]).tone(0.45).face([[-w, -0.05, -3.55], [w, -0.05, -3.55], [w, -0.05, 3.55], [-w, -0.05, 3.55]], [[0, 0], [w * 2, 0], [w * 2, 7.1], [0, 7.1]]); b.use('paint', 0xc9c6bc); for (const f of [-1, 1]) b.box(w * 2, 0.2, 0.05, 0, -0.17, f * 3.55); b.box(0.05, 0.12, 7.1, e * w, -0.1, 0); if (snow) b.use('snow', SNOW).patch(8, 11, (u, v) => { const q = Math.min(1, Math.min(v, 1 - v) * 15 + 0.05) * Math.min(1, (e > 0 ? 1 - u : u) * 10 + 0.05); return [(u - 0.5) * w * 2.02, 0.01 + 0.26 * q, (0.5 - v) * 7.16]; }); }, 0, -e * a);
  b.at(0, 0, L, 0, () => {
    b.use('sheet', 0x6a7074).tone(0.75).face([[-1.7, 0.15, 0.03], [1.7, 0.15, 0.03], [1.7, 3.35, 0.03], [-1.7, 3.35, 0.03]], [[0, 0], [0, 3.4], [3.2, 3.4], [3.2, 0]]);
    b.use('paint', 0xc89a24); for (const e of [-1, 1]) b.box(0.16, 3.35, 0.1, e * 1.78, 0.12, 0.05); b.box(3.9, 0.3, 0.26, 0, 3.4, 0.13);
    b.use('concrete', 0x8b8780).box(4, 0.24, 1, 0, -0.12, 0.5, { shade: [0.8, 1] });
    b.fine(() => { b.use('paint', 0x4a565e).box(0.95, 2.05, 0.05, 3.2, 0.15, 0.02); b.use('plain', IRON, 0.5).box(0.04, 0.16, 0.06, 3.55, 1.1, 0.06); });
  });
  return b;
}

/** Two rails between posts, 4.2 m long, along x */
export function fence(b: Build, snow = false): Build {
  for (const x of [-2, 0, 2]) b.use('wood', 0x75634f).rod([x, -0.3, 0], [x + (b.rnd(x + 5) - 0.5) * 0.1, 1.2 + b.rnd(x + 9) * 0.12, (b.rnd(x + 7) - 0.5) * 0.08], 0.075, 0.065, 7);
  for (const h of [0.42, 0.84]) { const e = (b.rnd(h * 10) - 0.5) * 0.1; b.use('wood', 0x8a765e).rod([-2.12, h + e, 0.09], [2.12, h - e, 0.09], 0.05, 0.042, 6); if (snow) b.use('snow', SNOW).rod([-2.05, h + e + 0.05, 0.09], [2.05, h - e + 0.05, 0.09], 0.035, 0.03, 5); }
  return b;
}
/** Post of round wood, painted band on top, with the wear of the rope */
export function winchPost(b: Build): Build {
  b.use('wood', 0x6b563f).turn([[0.21, -0.45], [0.19, 1.15]], 10, 0.08); b.use('wood', 0x8a6e4c).turn([[0.183, 0.62], [0.172, 0.68], [0.172, 0.86], [0.183, 0.92]], 10);
  b.use('paint', 0xd09c1e).turn([[0.192, 1.14], [0.19, 1.38]], 10).use('wood', 0x6b563f).turn([[0.185, 1.38], [0.18, 1.52]], 10, 0.05).use('end', 0xb08c5e).disc(0.18, 1.52, 1, 10);
  return b;
}

/** Hall with a tower: 16 x 9 m */
export function hall(b: Build, wall: number, roof: number, snow = false): Build {
  const block = (w: number, l: number, h: number, y: number, foot: Surf): void => { for (const [x, z, yaw, W] of [[0, l / 2, 0, w / 2], [w / 2, 0, Math.PI / 2, l / 2], [0, -l / 2, Math.PI, w / 2], [-w / 2, 0, -Math.PI / 2, l / 2]]) b.at(x, y, z, yaw, () => { b.use('plaster', wall); for (const [a, c, s, t] of [[0, 0.7, 0.9, 1], [0.7, h - 0.6, 1, 0.95], [h - 0.6, h, 0.95, 0.55]]) b.face([[-W, a, 0], [W, a, 0], [W, c, 0], [-W, c, 0]], [[0, y + a], [W * 2, y + a], [W * 2, y + c], [0, y + c]], [s, s, t, t]); b.use(foot, 0xa09a8c); for (const e of [-1, 1]) for (let i = 0; i * 0.44 < h - 0.1; i++) b.box(i & 1 ? 0.38 : 0.58, 0.4, 0.05, e * (W - (i & 1 ? 0.17 : 0.27)), i * 0.44, 0.012); }); };
  /** Hipped roof with a cornice below it */
  const hip = (w: number, l: number, y: number, rise: number): void => { const x = w / 2 + 0.5, z = l / 2 + 0.5, r = Math.max(0, x - z); b.use('concrete', 0xc9c2b0).box(w + 0.5, 0.16, l + 0.5, 0, y - 0.2, 0).box(w + 0.9, 0.12, l + 0.9, 0, y - 0.04, 0); const q = Math.max(0, z - x); for (const [f, c, W, R] of [[0, z, x, r], [Math.PI, z, x, r], [Math.PI / 2, x, z, q], [-Math.PI / 2, x, z, q]]) b.at(0, y + 0.08, 0, f, () => { b.use('tile', roof).patch(6, 3, (u, v) => [(u - 0.5) * 2 * (W + (R - W) * v), rise * v, c - (c - (f === 0 || f === Math.PI ? q : r)) * v]); if (snow) b.use('snow', SNOW).patch(10, 4, (u, v) => { const k = [1.01, 1.0, 0.8, 0.4, 0][Math.round(v * 4)], t = 1 - k; return [(u - 0.5) * 2 * (W + (R - W) * t) * 1.004, rise * t + [0.03, 0.2, 0.26, 0.26, 0.24][Math.round(v * 4)], c - (c - (f === 0 || f === Math.PI ? q : r)) * t]; }); }); };
  b.use('stone', 0x8f8a80).box(16.4, 1.6, 9.4, 0, -1.2, 0, { shade: [0.8, 1], open: 'bottom' });
  block(16, 9, 4.7, 0.3, 'stone'); hip(16, 9, 5.05, 1.7);
  block(4.4, 4.4, 2.6, 5.6, 'stone'); hip(4.4, 4.4, 8.25, 1.5);
  const arch = (x: number, y: number, w: number, h: number): void => { b.use('glass', 0xffffff).face([[x - w / 2, y, 0.015], [x + w / 2, y, 0.015], [x + w / 2, y + h, 0.015], [x - w / 2, y + h, 0.015]], [[0, 0], [1, 0], [1, 1], [0, 1]]); b.use('concrete', 0xcfc8b6); for (const e of [-1, 1]) b.box(0.16, h + 0.1, 0.12, x + e * (w / 2 + 0.06), y - 0.05, 0.03); b.box(w + 0.6, 0.14, 0.24, x, y - 0.16, 0.08).box(w + 0.44, 0.2, 0.16, x, y + h, 0.05); b.fine(() => { b.use('wood', 0xdcd8cc).box(0.06, h, 0.04, x, y, 0.03).box(w, 0.05, 0.04, x, y + h * 0.62, 0.03); if (snow) b.use('snow', SNOW).box(w + 0.5, 0.06, 0.2, x, y - 0.02, 0.09); }); };
  b.at(0, 0, 4.5, 0, () => { for (const x of [-6.2, -3.7, 3.7, 6.2]) arch(x, 1.6, 1.3, 1.75); });
  for (const e of [-1, 1]) b.at(e * 8, 0, 0, (e * Math.PI) / 2, () => { for (const x of [-2.4, 0, 2.4]) arch(x, 1.6, 1.2, 1.75); }); b.at(0, 0, -4.5, Math.PI, () => { for (const x of [-6, -3, 0, 3, 6]) arch(x, 1.6, 1.2, 1.75); });
  for (let k = 0; k < 4; k++) b.at(0, 0, 0, (k * Math.PI) / 2, () => { b.at(0, 0, 2.2, 0, () => arch(0, 6.3, 1, 1.4)); });
  // Entrance: stairs, two columns, a gable
  b.at(0, 0, 4.5, 0, () => {
    b.use('boards', 0x5a3c26).box(2.2, 2.7, 0.08, 0, 0.3, 0.02, { grain: 'y' }); b.use('concrete', 0xcfc8b6); for (const e of [-1, 1]) b.box(0.24, 2.85, 0.18, e * 1.22, 0.3, 0.06); b.box(2.9, 0.26, 0.24, 0, 3.05, 0.08); b.use('plain', 0x2a1c12).box(0.04, 2.6, 0.02, 0, 0.34, 0.07);
    b.use('concrete', 0x9d988d); for (let i = 0; i < 2; i++) b.box(4 + i * 0.6, 0.15 * (2 - i) + 0.3, 0.7 + i * 0.35, 0, -0.3, (0.7 + i * 0.35) / 2);
    b.fine(() => { b.use('plain', 0xb08a3a, 0.35); for (const e of [-0.12, 0.12]) b.rod([e, 1.2, 0.1], [e, 1.5, 0.1], 0.018, 0.018, 6); });
  });
  return b;
}
/** Monument for a finished town */
export function monument(b: Build, wall: number, roof: number, snow = false): Build {
  b.use('stone', 0xa39d90).box(3.8, 0.6, 3.8, 0, -0.35, 0).box(3.2, 0.5, 3.2, 0, 0.25, 0).box(2.6, 0.5, 2.6, 0, 0.75, 0); b.use('concrete', 0xb9b3a4).box(2.2, 0.16, 2.2, 0, 1.2, 0);
  for (let k = 0; k < 4; k++) b.at(0, 0, 0, (k * Math.PI) / 2, () => { b.use('stone', wall).face([[-0.8, 1.36, 0.8], [0.8, 1.36, 0.8], [0.68, 8.0, 0.68], [-0.68, 8.0, 0.68]], [[0, 0], [1.6, 0], [1.5, 6.6], [0.1, 6.6]], [0.9, 0.9, 1, 1]); b.use('plain', 0x7a5a2c, 0.35).box(0.95, 0.7, 0.04, 0, 2.0, 0.79, { pitch: -0.02 }); });
  b.use('concrete', 0xc9c2b0).box(1.9, 0.18, 1.9, 0, 7.95, 0).box(1.6, 0.2, 1.6, 0, 8.13, 0); b.use('plain', roof, 0.6).box(1.3, 0.2, 1.3, 0, 8.33, 0);
  b.use('plain', 0xb98a2a, 0.25).at(0, 9.3, 0, 0, () => { b.turn([[0, -0.8], [0.4, -0.69], [0.69, -0.4], [0.8, 0], [0.69, 0.4], [0.4, 0.69], [0, 0.8]], 20); }); if (snow) b.use('snow', SNOW).turn([[0.52, 9.93], [0.36, 10.1], [0, 10.2]], 14);
  return b;
}
/** Heap of loose stone or sand */
export function heap(b: Build, r: number, hex: number, snow = false): Build {
  const f = (u: number, v: number, k = 1): P3 => { const a = u * TAU, d = (1 - v) * r * (0.92 + 0.2 * valueNoise(Math.sin(a) * 1.7 + b.seed, Math.cos(a) * 1.7)) * k, t = 1 - v; return [Math.sin(a) * d, r * 0.62 * (1 - t ** 1.25) * (0.94 + 0.12 * valueNoise(Math.sin(a) * t * 4 + 7, Math.cos(a) * t * 4)) - 0.1, Math.cos(a) * d]; };
  b.use('gravel', hex).patch(26, 7, f, { loop: true });
  for (let i = 0; i < 12; i++) { const a = b.rnd(i) * TAU, d = r * (0.85 + 0.3 * b.rnd(i + 20)); stone(b, i + b.seed, 0.12 + 0.2 * b.rnd(i + 40) ** 2, hex, Math.sin(a) * d, 0.05, Math.cos(a) * d, 1); }
  if (snow) b.use('snow', SNOW).patch(20, 4, (u, v) => { const q = f(u, 0.35 + 0.08 * Math.sin(u * TAU * 3) + v * (0.65 - 0.08 * Math.sin(u * TAU * 3))); q[1] += 0.02 + 0.08 * Math.min(1, v * 4); return q; }, { loop: true });
  return b;
}
/** Black tent of goat hair on poles, open to the front, with woven side walls and carpets; ridge along x */
export function nomadTent(b: Build, w: number): Build {
  const X = w * 0.625, sheet = (u: number, v: number): P3 => { const x = u * 2 - 1, z = v * 2 - 1; return [x * X, 2.08 - 0.8 * Math.abs(z) ** 1.35 - 0.34 * x * x + 0.17 * Math.cos(x * 9.4) * (1 - Math.abs(z)) - 0.05 * Math.sin(u * 25) * Math.abs(z), -z * 2.15]; };
  b.use('cloth', 0x3a2c26).patch(18, 8, sheet, { both: true }); b.use('cloth', 0x6a4a38).fine(() => { for (const v of [0.2, 0.36, 0.64, 0.8]) b.patch(18, 1, (u, q) => { const p = sheet(u, v + (q - 0.5) * 0.018); p[1] += 0.008; return p; }); });
  // Back wall of striped cloth, walls at the sides
  for (let i = 0; i < 10; i++) b.use('cloth', [0xa3402c, 0xd3c29c, 0x5a3426, 0xd3c29c][i & 3]).patch(2, 3, (u, v) => { const t = (i + u) / 10, x = (0.5 - t) * 2; return [x * X * 0.97, 0.02 + v * (1.27 - 0.32 * x * x), -2.0 - 0.1 * (1 - v) + 0.04 * Math.sin(t * 40)]; }, { both: true });
  for (const e of [-1, 1]) b.use('cloth', 0x5a4030).patch(6, 3, (u, v) => { const z = (u - 0.5) * 2 * -e; return [e * X * 0.97 + e * 0.12 * (1 - v), 0.02 + v * (1.7 - 0.78 * Math.abs(z) ** 1.35), z * 1.95 + 0.03 * Math.sin(u * 20)]; }, { both: true });
  b.use('wood', 0x8a6a48); for (const x of [-0.8, 0, 0.8]) { b.rod([x * X, 0, 0], [x * X, sheet((x + 1) / 2, 0.5)[1] + 0.1, 0], 0.05, 0.045, 6).rod([x * X, 0, 2.1], [x * X, 1.5, 1.95], 0.042, 0.036, 6); }
  b.use('cloth', 0x8f3426).patch(4, 3, (u, v) => [(u - 0.5) * w * 0.95, 0.05, 0.1 + (0.5 - v) * 2.6]); b.use('cloth', 0xc9a45c).fine(() => { for (const x of [-0.3, 0, 0.3]) b.box(0.5, 0.012, 1.5, x * w, 0.05, 0.1); for (const x of [-0.36, -0.12, 0.14, 0.36]) b.use('cloth', x > 0 ? 0x2f5566 : 0xa85a2c).at(x * w, 0.18, -1.45, 0, () => { b.turn([[0.0, -0.36], [0.13, -0.32], [0.16, 0], [0.13, 0.32], [0, 0.36]], 8); }, 0, Math.PI / 2); });
  b.fine(() => { for (const x of [-0.95, -0.4, 0.4, 0.95]) for (const e of [-1, 1]) { const p = sheet((x + 1) / 2, e > 0 ? 0 : 1); guy(b, p, [p[0] * 1.08, 0, p[2] + e * 1.3]); } b.use('plain', 0xb08a4a, 0.3).at(0.4, 0.06, 1.1, 0, () => { b.turn([[0.16, 0], [0.17, 0.02], [0.05, 0.04], [0.09, 0.12], [0.1, 0.2], [0.04, 0.28], [0, 0.32]], 10); }); });
  return b;
}

/** Small hut for fishing through the ice, on runners */
export function iceHut(b: Build, hex: number): Build {
  const X = 1.3, Z = 1.1, Y = 0.2, H = 2.0, slope = 0.12;
  b.use('wood', 0x4a3a2c); for (const z of [-0.8, 0.8]) { b.box(2.9, 0.15, 0.14, 0, 0, z).box(0.36, 0.1, 0.13, 1.5, 0.09, z, { roll: 0.5 }); }
  for (const [x, z, yaw, w] of [[0, Z, 0, X], [X, 0, Math.PI / 2, Z], [0, -Z, Math.PI, X], [-X, 0, -Math.PI / 2, Z]]) b.at(x, 0, z, yaw, () => {
    const top = (u: number): number => Y + H + (yaw === 0 ? u : yaw === Math.PI ? -u : Math.sign(yaw) * X) * slope;
    b.use('boards', hex).face([[-w, Y, 0], [w, Y, 0], [w, top(w), 0], [-w, top(-w), 0]], [[0, 0], [0, w * 2], [top(w) - Y, w * 2], [top(-w) - Y, 0]], [0.8, 0.8, 0.75, 0.75]);
    b.use('paint', 0xd6d2c4); for (const e of [-1, 1]) b.box(0.1, H - 0.1, 0.03, e * (w - 0.04), Y, 0.014); b.box(w * 2, 0.1, 0.035, 0, Y, 0.016);
  });
  b.at(-0.5, 0, Z, 0, () => { b.use('boards', 0xb9b2a0).box(0.75, 1.6, 0.05, 0, Y + 0.06, 0.01, { grain: 'y' }); b.use('wood', 0x7a6a54).box(0.72, 0.09, 0.03, 0, 0.55, 0.04).box(0.72, 0.09, 0.03, 0, 1.5, 0.04); b.use('plain', IRON, 0.5).box(0.03, 0.14, 0.05, 0.28, 1, 0.05); });
  for (const [x, z, yaw] of [[0.7, Z, 0], [X, 0, Math.PI / 2]]) b.at(x, 0, z, yaw, () => { b.use('plain', 0x18242b, 0.08).box(0.62, 0.48, 0.03, 0, 1.3, 0.005); b.use('paint', 0xd6d2c4); for (const y of [1.24, 1.76]) b.box(0.76, 0.07, 0.06, 0, y, 0.02); for (const e of [-0.34, 0, 0.34]) b.box(0.06, 0.5, 0.05, e, 1.29, 0.02); });
  b.at(0, Y + H + 0.03, 0, 0, () => { b.use('sheet', 0x5b6468).box(3, 0.05, 2.7, 0, 0, 0); b.use('snow', SNOW).patch(8, 7, (u, v) => { const k = Math.min(1, Math.min(u, 1 - u) * 9 + 0.05) * Math.min(1, Math.min(v, 1 - v) * 9 + 0.05); return [(u - 0.5) * 3.04, 0.05 + (0.2 + 0.05 * Math.sin(u * 7 + b.seed)) * k, (0.5 - v) * 2.74]; }); }, 0, slope);
  b.use('paint', 0x4a4f52).rod([0.9, 2.2, -0.6], [0.9, 3.15, -0.6], 0.06, 0.06, 8); b.at(0.9, 3.15, -0.6, 0, () => { b.turn([[0.12, 0.05], [0.01, 0.14]], 8); });
  return b;
}
/** Hole in the ice with a rod on a stick and a bucket */
export function iceHole(b: Build, hex: number): Build {
  b.use('plain', 0x07161c, 0.05).disc(0.3, 0.015, 1, 16);
  b.use('snow', SNOW).patch(16, 3, (u, v) => { const a = u * TAU, q = 0.32 + (1 - v) * (0.3 + 0.1 * b.rnd(Math.round(u * 16) % 16)); return [Math.sin(a) * q, [0, 0.12, 0.1, 0.01][Math.round(v * 3)], Math.cos(a) * q]; }, { loop: true });
  b.at(0.75, 0, 0.2, 0, () => { b.use('paint', hex).turn([[0.12, 0], [0.165, 0.34], [0.165, 0.34], [0.15, 0.34], [0.12, 0.05]], 12).disc(0.14, 0.22, 1, 12); b.use('plain', STEEL, 0.4).rod([-0.16, 0.33, 0], [-0.1, 0.44, 0.02], 0.007, 0.007, 4).rod([-0.1, 0.44, 0.02], [0.16, 0.33, 0], 0.007, 0.007, 4); });
  b.use('wood', 0x5b4533).rod([0.62, 0.02, -0.1], [0.02, 0.75, -0.02], 0.016, 0.008, 5).rod([0.45, 0, -0.25], [0.42, 0.34, -0.08], 0.014, 0.014, 5); b.use('plain', 0xdadada, 0.4).rod([0.02, 0.75, -0.02], [0, 0.02, 0], 0.003, 0.003, 3, false);
  return b;
}
/** Tracked machine that smooths the piste; the blade looks to +z */
export function groomer(b: Build): Build {
  const red = 0xa82c1c, P = (hex: number, k = 1): Build => b.use('paint', hex).tone(k), dark = (k = 1): Build => b.use('plain', 0x1d2022, 0.8).tone(k);
  for (const e of [-1, 1]) b.at(e * 1.65, 0, 0, Math.PI / 2, () => {
    const line: Array<[number, number]> = []; for (let i = 0; i <= 5; i++) { const a = (i / 5) * Math.PI; line.push([2.05 + Math.sin(a) * 0.42, 0.62 - Math.cos(a) * 0.42]); } for (let i = 0; i <= 5; i++) { const a = (i / 5) * Math.PI; line.push([-2.05 - Math.sin(a) * 0.42, 0.62 + Math.cos(a) * 0.42]); }
    dark(); slab(b, line, 1.05); b.use('plain', 0x8d969d, 0.4); for (let i = 0; i < 17; i++) b.box(0.05, 0.07, 1.12, -2.05 + i * 0.256, 1.02, 0).box(0.05, 0.07, 1.12, -2.05 + i * 0.256, 0.15, 0);
    b.fine(() => { for (const x of [-1.95, -1.15, -0.35, 0.45, 1.25, 2.0]) for (const f of [-1, 1]) b.use('plain', 0x4b5155, 0.6).at(x, 0.56, f * 0.535, 0, () => { b.turn([[0.3, 0], [0.3, 0.03], [0.3, 0.03], [0.1, 0.05], [0, 0.05]], 12); }, (f * Math.PI) / 2); });
  });
  P(red).at(0, 0, 0, -Math.PI / 2, () => { slab(b, [[-2.3, 0.95], [2.2, 0.85], [2.35, 1.2], [2.2, 1.7], [1.75, 1.85], [-2.3, 1.85]], 2.25); });
  // Cab with slanted panes
  b.at(0, 0, 0, -Math.PI / 2, () => { b.use('plain', 0x141e24, 0.08); slab(b, [[0.0, 1.85], [1.85, 1.8], [1.55, 3.05], [0.1, 3.05]], 2.0); P(red); slab(b, [[-0.05, 3.05], [1.62, 3.05], [1.5, 3.2], [0.05, 3.2]], 2.15); for (const f of [-1, 1]) { for (const [p, q] of [[[1.85, 1.8], [1.55, 3.05]], [[0, 1.85], [0.08, 3.05]], [[0.85, 1.85], [0.85, 3.05]]]) b.rod([p[0], p[1], f], [q[0], q[1], f], 0.05, 0.05, 6); b.box(1.9, 0.12, 0.05, 0.92, 1.8, f * 1.01); } b.rod([1.72, 2.4, 0], [1.7, 2.42, 0], 0.01, 0.01, 4); });
  // Engine deck, lights, beacon, exhaust, snow
  P(red, 0.85).box(2.05, 0.45, 2.1, 0, 1.85, -1.2); b.fine(() => { for (const e of [-1, 1]) for (let i = 0; i < 6; i++) dark().box(0.02, 0.03, 1.3, e * 1.03, 1.92 + i * 0.06, -1.2); b.use('plain', IRON, 0.5); for (const e of [-1, 1]) b.rod([e * 1.05, 2.1, 1.7], [e * 1.35, 2.35, 1.9], 0.015, 0.015, 5).box(0.06, 0.34, 0.2, e * 1.38, 2.2, 1.9); });
  b.use('plain', 0x3a3d40, 0.5).rod([0.8, 2.3, -0.5], [0.8, 3.0, -0.5], 0.06, 0.06, 8); b.use('plain', 0xd0761c, 0.3).rod([0.6, 3.2, 0.5], [0.6, 3.38, 0.5], 0.075, 0.06, 9);
  for (const e of [-1, 1]) { b.use('plain', 0xe9e4cf, 0.15).box(0.26, 0.17, 0.05, e * 0.75, 1.35, 2.33); b.use('plain', 0xe9e4cf, 0.15).box(0.18, 0.12, 0.06, e * 0.7, 3.2, 1.45); }
  b.use('snow', SNOW).patch(6, 6, (u, v) => { const k = Math.min(1, Math.min(u, 1 - u) * 6 + 0.1) * Math.min(1, Math.min(v, 1 - v) * 6 + 0.1); return [(u - 0.5) * 2, 2.3 + 0.22 * k, -1.2 + (0.5 - v) * 2.1]; }).patch(6, 5, (u, v) => { const k = Math.min(1, Math.min(u, 1 - u) * 6 + 0.1) * Math.min(1, Math.min(v, 1 - v) * 6 + 0.1); return [(u - 0.5) * 2.1, 3.2 + 0.15 * k, 0.78 + (0.5 - v) * 1.45]; });
  // Blade with curved face, arms and rams; tiller behind
  P(0xc08f1c).patch(8, 5, (u, v) => [(0.5 - u) * -4.9, 0.12 + v * 1.2, 3.55 - 0.42 * Math.sin(v * Math.PI) - (Math.abs(u - 0.5) > 0.4 ? -0.18 : 0)], { both: true }); b.use('plain', STEEL, 0.35).box(4.9, 0.14, 0.05, 0, 0.05, 3.56);
  for (const e of [-0.7, 0.7]) { P(red, 0.8).rod([e, 0.75, 2.1], [e, 0.65, 3.2], 0.1, 0.1, 7); b.use('plain', 0xc3c8ca, 0.2).rod([e * 0.6, 1.25, 2.2], [e * 0.6, 1.0, 3.15], 0.045, 0.045, 7); }
  dark(1.3).box(4.4, 0.34, 0.6, 0, 0.45, -3.05).box(0.3, 0.2, 0.9, 0, 0.7, -2.6); b.use('plain', 0x16181a, 0.9); for (let i = 0; i < 9; i++) b.patch(1, 3, (u, v) => [-2.1 + i * 0.48 + u * 0.42, 0.5 - v * 0.42, -3.35 - v * 0.55], { both: true });
  return b;
}
/** Small old aeroplane, nose to +z, one wing broken off; the origin is the middle of the body */
export function wreckedPlane(b: Build): Build {
  const skin = 0xb0b6b8, red = 0x9c3226, dark = 0x12191d;
  b.at(0, 0, 0, 0, () => {
    b.use('paint', skin).turn([[0.0, -9.0], [0.2, -8.9], [0.42, -8.0], [0.72, -6.2], [1.0, -4.2], [1.13, -2.4], [1.13, -1.85]], 20).use('paint', red).turn([[1.135, -1.85], [1.135, -1.35]], 20).use('paint', skin).turn([[1.13, -1.35], [1.14, 1.2], [1.12, 2.4], [1.08, 3.0]], 20).use('paint', red).turn([[1.085, 3.0], [1.02, 3.6], [0.84, 4.2], [0.5, 4.65], [0.18, 4.82], [0, 4.85]], 20);
    b.use('paint', skin).tone(0.78); b.fine(() => { for (const y of [-5.2, -3.3, -0.4, 0.9, 2.2]) { const r = y < -4 ? 0.86 : y < -3 ? 1.08 : 1.145; b.turn([[r + 0.012, y - 0.02], [r + 0.014, y + 0.02]], 20); } });
  }, Math.PI / 2);
  b.use('plain', dark, 0.08); for (const [z0, z1, y0, y1] of [[2.5, 3.5, 0.72, 1.12]]) b.patch(8, 3, (u, v) => { const a = (u - 0.5) * 1.9, r = 1.16 - 0.32 * v; return [Math.sin(a) * r, Math.cos(a) * r * 1.02 + 0.03 - 0.2 * v * v * 0 + (y0 - y1) * 0, z0 + (z1 - z0) * v]; });
  b.use('paint', skin); for (const a of [-0.48, 0, 0.48]) b.rod([Math.sin(a) * 1.18, Math.cos(a) * 1.2 + 0.02, 2.48], [Math.sin(a) * 0.87, Math.cos(a) * 0.9 + 0.02, 3.52], 0.03, 0.03, 5);
  for (let k = 0; k < 6; k++) for (const e of [-1, 1]) b.at(0, 0, 1.75 - k * 0.82, 0, () => { b.use('plain', dark, 0.08).patch(3, 3, (u, v) => { const a = e > 0 ? 1.15 + v * -0.36 + 0.2 : -(1.15 + v * -0.36 + 0.2); return [Math.sin(a) * 1.152, Math.cos(a) * 1.152, (e > 0 ? 0.5 - u : u - 0.5) * 0.4]; }); b.use('plain', 0xd8d6cc, 0.5); for (const a of [0.96, 1.38]) b.rod([e * Math.sin(a) * 1.152, Math.cos(a) * 1.152, -0.23], [e * Math.sin(a) * 1.152, Math.cos(a) * 1.152, 0.23], 0.022, 0.022, 4, false); });
  // Wings with a rounded leading edge; `x0`..`x1` along the wing
  const foil: Array<[number, number]> = [[-1.0, 0.0], [-0.2, -0.07], [0.6, -0.1], [0.92, -0.06], [1.02, 0.02], [0.9, 0.11], [0.5, 0.17], [-0.2, 0.12]];
  const wing = (x0: number, x1: number, hex: number, k0: number, k1: number): void => { b.use('paint', hex); const n = foil.length, at = (u: number, i: number): P3 => { const [c, h] = foil[i % n], k = k0 + (k1 - k0) * u; return [x0 + (x1 - x0) * u, h * k, c * k]; }; b.patch(6, n, (u, v) => at(x1 > x0 ? 1 - u : u, Math.round(v * n)), { both: true, turn: true }); for (const u of [0, 1]) b.use('plain', 0x3f4447).face(foil.map((_, i) => at(u, i)), foil).face([...foil].reverse().map((_, i) => at(u, n - 1 - i)), foil); };
  b.at(0, -0.35, 0.8, 0.14, () => { wing(0.8, 7.7, skin, 1.12, 0.86); wing(7.7, 9.1, red, 0.86, 0.72); b.use('paint', skin).tone(0.7).box(3.2, 0.02, 0.06, 4.6, 0.115, -0.42); }); b.at(-0.9, -0.42, 0.7, -0.3, () => { wing(-0.2, -4.2, skin, 1.05, 0.9); b.fine(() => { b.use('plain', 0x6d7276, 0.5); for (let i = 0; i < 6; i++) b.rod([-4.15, 0.02, -0.6 + i * 0.25], [-4.5 - 0.25 * b.rnd(i), 0.05 - 0.2 * b.rnd(i + 9), -0.6 + i * 0.25], 0.018, 0.006, 4); }); }, 0, 0.35);
  // Engine with a bent propeller
  b.at(4.2, -0.3, 1.3, 0, () => { b.use('paint', 0x7d868b).turn([[0.3, -0.9], [0.5, -0.4], [0.56, 0.6], [0.5, 1.0], [0.5, 1.0], [0.36, 1.02]], 16); b.use('plain', 0x15181a).disc(0.4, 0.98, 1, 14); b.use('plain', 0x8d9295, 0.3).turn([[0.12, 1.0], [0.1, 1.25], [0, 1.36]], 9); for (const a of [0.4, 2.5, 4.6]) b.use('plain', 0x34383b, 0.5).patch(1, 5, (u, v) => { const r = 0.1 + v * 1.0, w = (u - 0.5) * 0.18 * (1 - 0.4 * v); return [Math.cos(a) * r - Math.sin(a) * w, 1.18 - 0.55 * v * v, Math.sin(a) * r + Math.cos(a) * w]; }, { both: true }); }, Math.PI / 2);
  // Tail
  b.at(0, 0.3, -8.0, 0, () => { const fin: Array<[number, number]> = [[0.75, 0.1], [0.55, 1.5], [0.15, 2.5], [-0.75, 2.45], [-0.95, 0.1]]; b.at(0, 0, 0, -Math.PI / 2, () => { b.use('paint', red); slab(b, fin, 0.13); }); b.at(0, 0.2, 0, 0, () => { wing(0.1, 2.25, skin, 0.6, 0.45); wing(-0.1, -2.25, skin, 0.6, 0.45); }); });
  b.use('snow', SNOW).patch(8, 12, (u, v) => { const a = (u - 0.5) * 1.5, z = 1.6 - v * 6, r = (z < -2.4 ? 1.13 + (z + 2.4) * 0.09 : 1.14) + 0.015 + 0.15 * Math.min(1, Math.min(u, 1 - u) * 5) * Math.min(1, Math.min(v, 1 - v) * 9); return [Math.sin(a) * r, Math.cos(a) * r, z]; }).patch(10, 4, (u, v) => [1.4 + u * 6.4, -0.2 + 0.15 * Math.min(1, Math.min(u, 1 - u) * 9) * Math.min(1, Math.min(v, 1 - v) * 4), 1.1 - 0.9 * u * 0 - v * 1.3 - u * 0.95]);
  // Drift that has swallowed the root of the left wing
  b.patch(18, 5, (u, v) => { const a = u * TAU, r = 1 - v; return [-1.6 + Math.sin(a) * r * 3.3, -1.5 + 1.15 * (1 - r * r) + 0.1 * Math.sin(a * 3) * r, -2.3 + Math.cos(a) * r * 3.8]; }, { loop: true });
  return b;
}
/** Stones piled up as a mark */
export function cairn(b: Build, k: number, hex: number, snow = true): Build {
  for (let i = 0; i < 8; i++) { const r = (0.5 - i * 0.052) * k; b.at((b.rnd(i) - 0.5) * 0.14 * k, (0.08 + i * 0.255) * k, (b.rnd(i + 9) - 0.5) * 0.14 * k, i * 1.3, () => { stone(b, i * 3 + b.seed, r, new THREE.Color(hex).multiplyScalar(0.8 + 0.4 * b.rnd(i + 20)).getHex(), 0, 0, 0, 1); }, (b.rnd(i + 30) - 0.5) * 0.12); }
  for (let i = 0; i < 6; i++) { const a = i * 1.05; stone(b, i + 40, (0.2 + 0.12 * b.rnd(i + 50)) * k, hex, Math.cos(a) * 0.52 * k, 0.03, Math.sin(a) * 0.52 * k, 1); }
  if (snow) b.use('snow', SNOW).at(0, (0.08 + 7 * 0.255 + 0.1) * k, 0, 0, () => { b.turn([[0.17 * k, 0], [0.11 * k, 0.07 * k], [0, 0.09 * k]], 9, 0.2); });
  return b;
}
export function snowman(b: Build): Build {
  b.use('snow', 0xe9eff5); for (const [r, h] of [[0.72, 0.52], [0.5, 1.42], [0.34, 2.08]]) b.at(0, h, 0, h, () => { b.turn(Array.from({ length: 9 }, (_, i): [number, number] => { const a = (i / 8 - 0.5) * Math.PI; return [Math.cos(a) * r, Math.sin(a) * r * 0.96]; }), 16, 0.05); });
  b.use('cloth', 0x191b1e).at(0.02, 2.33, 0, 0.3, () => { b.turn([[0.42, 0], [0.42, 0.04], [0.42, 0.04], [0.27, 0.05], [0.27, 0.05], [0.25, 0.42], [0.25, 0.42], [0, 0.44]], 16); b.use('cloth', 0x8a2a20).turn([[0.274, 0.06], [0.27, 0.14]], 16); }, 0.05, 0.08);
  b.use('plain', 0xcf6320, 0.7).rod([-0.3, 2.08, 0], [-0.72, 2.05, 0], 0.055, 0.008, 7); b.use('plain', 0x15171a, 0.8); for (const e of [-0.12, 0.12]) stone(b, 3, 0.045, 0x15171a, -0.31, 2.18, e, 1); for (let i = 0; i < 3; i++) stone(b, i + 5, 0.045, 0x15171a, -0.5 + 0.04 * i, 1.62 - i * 0.19, 0, 1);
  b.use('cloth', 0xa82a20).at(0, 1.78, 0, 0, () => { b.turn([[0.36, 0], [0.42, 0.06], [0.38, 0.13]], 16, 0.06); b.patch(2, 5, (u, v) => [-0.40 - 0.1 * v, 0.05 - v * 0.6, 0.12 + (u - 0.5) * 0.2], { both: true }); });
  b.use('wood', 0x4a3828); for (const e of [-1, 1]) b.rod([0, 1.5, e * 0.45], [-0.15, 1.95, e * 1.15], 0.025, 0.015, 5).rod([-0.11, 1.83, e * 0.97], [-0.05, 2.05, e * 1.02], 0.012, 0.007, 4);
  return b;
}

/** Roof of canvas on four posts, with a table and two benches: 4.8 x 3.4 m between the posts */
export function shelter(b: Build): Build {
  b.use('wood', 0x6b523a); for (const u of [-2.4, 2.4]) { for (const v of [-1.7, 1.7]) b.rod([u, -0.3, v], [u, 2.72, v], 0.1, 0.085, 8); b.rod([u, 2.62, -2.1], [u, 2.62, 2.1], 0.06, 0.06, 7).rod([u, 2.6, 0], [u, 3.42, 0], 0.05, 0.05, 6); }
  b.rod([-2.95, 3.42, 0], [2.95, 3.42, 0], 0.06, 0.055, 7); for (const v of [-1.7, 1.7]) b.rod([-2.6, 2.72, v], [2.6, 2.72, v], 0.055, 0.055, 7);
  for (const e of [-1, 1]) b.use('cloth', 0x7c4032).patch(12, 5, (u, v) => { const t = 1 - v, x = (e > 0 ? u - 0.5 : 0.5 - u) * 5.9; return [x, 3.49 - 0.86 * t - 0.09 * Math.sin(Math.PI * t) * (1 - 0.5 * Math.cos(u * 18)) - (t > 0.99 ? 0.02 * Math.sin(u * 40) : 0), e * t * 2.3]; }, { both: true });
  b.use('wood', 0x8a6b48); for (let i = 0; i < 5; i++) b.tone(0.85 + 0.25 * b.rnd(i)).box(3, 0.05, 0.17, 0, 0.74, (i - 2) * 0.182, { grain: 'x' });
  for (const e of [-1, 1]) { for (let i = 0; i < 2; i++) b.tone(0.85 + 0.25 * b.rnd(i + 8)).box(3, 0.05, 0.17, 0, 0.43, e * (0.77 + i * 0.18), { grain: 'x' }); b.tone(0.85).box(0.08, 0.08, 1.9, e * 1.15, 0.35, 0).box(0.08, 0.08, 0.9, e * 1.15, 0.66, 0); for (const f of [-1, 1]) b.at(e * 1.15, 0.36, f * 0.5, 0, () => { b.box(0.07, 0.9, 0.08, 0.075, -0.45, 0); }, -f * 0.38); }
  b.fine(() => { b.use('plain', 0x8d3326, 0.35).at(0.5, 0.79, 0.1, 0, () => { b.turn([[0.09, 0], [0.11, 0.06], [0.08, 0.15], [0.03, 0.17], [0, 0.19]], 10).rod([0.1, 0.08, 0], [0.19, 0.14, 0], 0.016, 0.01, 5); }); b.use('plain', 0xd9d5c8, 0.4); for (const [x, z] of [[-0.3, 0.2], [0.1, -0.22], [-0.8, -0.1]]) b.at(x, 0.79, z, 0, () => { b.turn([[0.03, 0], [0.04, 0.09]], 8).turn([[0.036, 0.09], [0.028, 0.01]], 8); }); });
  return b;
}
/** Two poles and a beam that carry a banner over the way: `W` to each side, beam at height H; `y` = ground at the poles */
export function gate(b: Build, W: number, H: number, y: [number, number]): Build {
  b.use('wood', 0x745a40); [-1, 1].forEach((e, i) => { b.at(e * W, 0, 0, 0, () => { b.turn([[0.21, y[i] - 0.6], [0.17, H + 0.45], [0.17, H + 0.45], [0.05, H + 0.52]], 10, 0.05); }); });
  b.rod([-W - 0.6, H + 0.1, 0], [W + 0.6, H + 0.1, 0], 0.13, 0.11, 9);
  for (const e of [-1, 1]) b.at(e * W, 0, 0, 0, () => { b.rod([0, H - 0.95, 0], [-e * 0.95, H + 0.05, 0], 0.07, 0.065, 7); b.fine(() => { b.use('plain', ROPE, 0.95); for (let k = 0; k < 4; k++) b.turn([[0.185, H - 0.02 + k * 0.05], [0.2, H + 0.005 + k * 0.05], [0.185, H + 0.03 + k * 0.05]], 9); b.use('wood', 0x745a40); }); });
  return b;
}

/** Water tank of old sheets on a timber tower, 7 m high */
export function waterTower(b: Build): Build {
  b.use('wood', 0x7a5e42); for (const x of [-1, 1]) for (const z of [-1, 1]) b.rod([x * 1.25, -0.3, z * 1.25], [x * 1.0, 4.25, z * 1.0], 0.11, 0.095, 8);
  for (let k = 0; k < 4; k++) b.at(0, 0, 0, (k * Math.PI) / 2, () => { for (const y of [1.4, 3.2]) b.box(2.5, 0.12, 0.08, 0, y, 1.17 - y * 0.055); for (const e of [-1, 1]) b.rod([e * 1.12, 1.46, 1.12], [-e * 1.04, 3.26, 1.04], 0.03, 0.03, 5); });
  for (let i = 0; i < 9; i++) b.tone(0.8 + 0.35 * b.rnd(i)).box(3.2, 0.08, 0.33, 0, 4.24, -1.42 + i * 0.355);
  for (const e of [-1, 1]) b.tone(0.8).box(0.14, 0.18, 3.1, e * 1, 4.06, 0);
  b.use('sheet', 0x9aa09c).turn([[1.48, 4.32], [1.5, 6.45]], 22); b.use('plain', 0x4a4038, 0.6); for (const y of [4.55, 5.4, 6.25]) b.turn([[1.5, y], [1.525, y + 0.02], [1.525, y + 0.06], [1.5, y + 0.08]], 22);
  b.use('sheet', 0x7d5038).turn([[1.68, 6.4], [0.1, 7.15], [0, 7.18]], 22); b.use('plain', 0x8d969d, 0.45).rod([0, 4.3, 0], [0, 0, 0], 0.07, 0.07, 8);
  b.fine(() => {
    b.use('wood', 0x8a6e50); for (const e of [-0.2, 0.2]) b.rod([1.62, 0, e], [1.62, 6.5, e], 0.03, 0.03, 5);
    for (let i = 1; i < 21; i++) b.rod([1.62, i * 0.3, -0.2], [1.62, i * 0.3, 0.2], 0.017, 0.017, 4);
    b.use('plain', 0x55595c, 0.4).rod([0, 0.7, 0], [0.4, 0.7, 0.3], 0.03, 0.03, 6);
  });
  return b;
}

/** Railing at a viewpoint with two benches; it looks out to -z */
export function viewpoint(b: Build): Build {
  for (let i = -4; i <= 4; i++) b.use('wood', 0x86684a).tone(0.85 + 0.3 * b.rnd(i + 9)).rod([i * 1.5, -0.35, -2.6], [i * 1.5 + (b.rnd(i + 20) - 0.5) * 0.08, 1.16, -2.6], 0.085, 0.07, 8);
  for (const y of [0.55, 1.0]) for (let i = -4; i < 4; i++) b.use('wood', 0x96774f).tone(0.85 + 0.3 * b.rnd(i + y * 40)).rod([i * 1.5 - 0.1, y + (b.rnd(i + 31) - 0.5) * 0.05, -2.52], [i * 1.5 + 1.6, y + (b.rnd(i + 41) - 0.5) * 0.05, -2.52], 0.05, 0.042, 6);
  for (const x of [-3, 2.4]) {
    b.use('wood', 0x96774f); for (let i = 0; i < 3; i++) b.tone(0.85 + 0.3 * b.rnd(i + x)).box(1.9, 0.07, 0.14, x, 0.45, -1.26 + i * 0.16, { grain: 'x' });
    for (const e of [-0.7, 0.7]) b.log(0.44, 0.13, x + e, 0.12, -1.1).use('wood', 0x6f5338).box(0.13, 0.3, 0.38, x + e, 0.16, -1.1);
  }
  return b;
}

/** Old lorry left in the sand; nose to +z */
export function oldLorry(b: Build): Build {
  const blue = 0x55706e, rust = 0x74422a, P = (hex: number, k = 1): Build => b.use('paint', hex).tone(k), dark = (k = 1): Build => b.use('plain', 0x1c1816, 0.85).tone(k);
  // Bonnet, cab, windows and wings, drawn as side views
  b.at(0, 0, 0, -Math.PI / 2, () => {
    slab(P(blue), [[2.2, 1.0], [3.7, 1.05], [3.78, 1.75], [3.6, 1.98], [2.2, 2.08]], 1.5); slab(P(blue, 0.92), [[0.75, 0.95], [2.3, 0.95], [2.3, 2.12], [2.2, 2.2], [0.75, 2.2]], 2.1);
    slab(b.use('plain', 0x0f1416, 0.12), [[0.85, 2.2], [2.18, 2.2], [1.92, 2.86], [0.88, 2.86]], 1.85); slab(P(rust), [[0.72, 2.86], [1.98, 2.86], [1.85, 2.98], [0.85, 2.98]], 2.0);
    for (const f of [-1, 1]) {
      P(blue).rod([2.18, 2.2, f * 0.95], [1.92, 2.86, f * 0.95], 0.05, 0.05, 6).rod([0.85, 2.2, f * 0.95], [0.88, 2.86, f * 0.95], 0.05, 0.05, 6);
      b.at(2.75, 0.62, f * 0.92, 0, () => { b.patch(8, 1, (u, v) => { const a = (f > 0 ? 1 - u : u) * Math.PI; return [Math.cos(a) * 0.72, Math.sin(a) * 0.66, (v - 0.5) * 0.46]; }, { both: true }); });
      b.use('plain', 0x3a2a20).box(0.04, 1.0, 0.02, 1.45, 1.05, f * 1.056);
    }
  });
  dark().box(1.12, 0.62, 0.05, 0, 1.18, 3.77); b.use('paint', 0x8a8078); for (let i = 0; i < 7; i++) b.box(0.035, 0.62, 0.05, -0.51 + i * 0.17, 1.18, 3.79);
  P(rust, 0.8).box(2.2, 0.17, 0.14, 0, 0.78, 3.9); dark().box(0.1, 0.14, 0.7, -0.42, 0.8, 3.6).box(0.1, 0.14, 0.7, 0.42, 0.8, 3.6);
  for (const x of [-0.78, 0.78]) b.at(x, 1.5, 3.68, 0, () => { b.use('paint', 0x7c6a5c).turn([[0.12, -0.1], [0.19, 0.08], [0.17, 0.09]], 12); b.use('plain', 0xb9b6a4, 0.15).disc(0.17, 0.085, 1, 12); }, Math.PI / 2);
  // Flat bed: some planks gone, low sides, frame
  dark(1.3).box(0.16, 0.24, 7.2, -0.42, 0.83, 0).box(0.16, 0.24, 7.2, 0.42, 0.83, 0);
  for (let i = 0; i < 9; i++) if (i !== 3 && i !== 6) b.use('wood', 0x8a7458).tone(0.75 + 0.4 * b.rnd(i)).box(0.24, 0.06, 4.4, -1.02 + i * 0.255, 1.2, -1.6);
  P(rust, 0.8); for (const z of [-3.5, -2.2, -0.9, 0.3]) b.box(2.25, 0.1, 0.1, 0, 1.1, z);
  for (const e of [-1, 1]) { P(rust).box(0.06, 0.62, 4.4, e * 1.13, 1.26, -1.6); P(rust, 0.8); for (let i = 0; i < 5; i++) b.box(0.05, 0.66, 0.09, e * 1.18, 1.24, -3.7 + i * 1.05); }
  P(rust).box(2.3, 0.62, 0.06, 0, 1.26, -3.8);
  for (const z of [2.75, -2.4]) for (const x of [-1, 1]) b.at(x * 0.94, 0.6, z, 0, () => { dark(1.2).turn([[0.28, -0.16], [0.46, -0.17], [0.52, -0.1], [0.52, 0.1], [0.46, 0.17], [0.28, 0.16]], 16); P(rust).turn([[0.28, 0.1], [0.12, 0.03], [0, 0.05]], 12).turn([[0, -0.05], [0.28, -0.1]], 12); }, 0, (-x * Math.PI) / 2);
  return b;
}
