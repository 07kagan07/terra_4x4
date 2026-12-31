/**
 * Bodies of the wild animals, without anything of the graphics library: a worker cuts them out (see beastWorker.ts). A four-legged one is a few round cones melted into one skin, cut out of a grid once and
 * then bent by its bones here and not on the graphics card, so it needs no shader of its own (see game/people.ts).
 */

type P3 = [number, number, number];
const { sin, cos, min, max, abs, hypot, sqrt, exp, atan2, PI } = Math;
const TAU = PI * 2;
const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const ease = (a: number, b: number, x: number): number => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Bones: hips, chest, two of the neck, head, tail, then three for each leg (left/right hind, left/right front) */
const HIPS = 0, CHEST = 1, NECK = 2, NAPE = 3, HEAD = 4, TAIL = 5, LEG = 6, BONES = 18;

type Paint = (x: number, y: number, z: number, up: number, part: string, S: Spec) => number;
interface Spec {
  /** Height of the back over the shoulder and the hips, from the shoulder to the hips (m) */
  wither: number; croup: number; long: number;
  /** Radius of chest, belly and rump; how flat the body is from the side */
  chest: number; belly: number; rump: number; flat: number;
  /** Neck: length, rise (rad), radius below and above */
  neck: number; rise: number; n0: number; n1: number;
  /** Head: length, tilt downwards, radius of the skull and of the muzzle */
  head: number; tilt: number; h0: number; h1: number;
  ear: [number, number, number]; tail: [number, number, number];
  /** Radius of thigh, shank and foot; height of the hock and the wrist as part of the leg; length of a paw */
  thigh: number; shank: number; foot: number; hock: number; wrist: number; paw: number;
  horn?: 'antler' | 'rein' | 'ibex' | 'gazelle' | 'tusk';
  /** Hump over the shoulder, mane or beard */
  hump?: number; beard?: number;
  coat: Paint;
  /** How it runs: 0 gallop, 1 leaps */
  leap: number; stride: number;
}

const mixHex = (a: number, b: number, t: number): number => {
  const k = clamp(t, 0, 1), f = (s: number): number => Math.round(lerp((a >> s) & 255, (b >> s) & 255, k));
  return (f(16) << 16) | (f(8) << 8) | f(0);
};
/** Back, flank and belly in one go, darker legs, and what is different at the head and the tail */
const coat = (back: number, side: number, under: number, legs: number, face: number, tail: number, rump?: number): Paint => (_x, y, z, up, part, S) => {
  const c = mixHex(mixHex(side, back, ease(0.1, 0.9, up)), under, ease(-0.25, -0.8, up));
  if (part === 'foot') return y < S.wither * 0.055 ? 0x1b1714 : legs;
  if (part === 'shank') return mixHex(legs, c, ease(0.3, 0.62, y / S.wither));
  if (part === 'head') return mixHex(c, face, ease(0.15, 0.7, (z - S.long / 2) / (S.neck + S.head)));
  if (part === 'ear') return mixHex(back, face, 0.3);
  if (part === 'tail') return tail;
  if (rump !== undefined && z < -S.long / 2 - S.rump * 0.42 && y > S.croup * 0.6) return rump;
  return c;
};

const DEER: Spec = { wither: 1.22, croup: 1.2, long: 0.92, chest: 0.235, belly: 0.215, rump: 0.215, flat: 0.68, neck: 0.62, rise: 0.92, n0: 0.135, n1: 0.078, head: 0.34, tilt: 0.42, h0: 0.088, h1: 0.042, ear: [0.17, 0.034, 0.95], tail: [0.13, 0.034, -1.1],
  thigh: 0.125, shank: 0.042, foot: 0.024, hock: 0.46, wrist: 0.42, paw: 0, leap: 0.35, stride: 1, coat: coat(0x6d4b2f, 0x8c6340, 0xb09674, 0x665040, 0x5c4633, 0xc0a57c, 0xcdb68e) };

export const SPECS = {
  geyik: DEER,
  boga: { ...DEER, wither: 1.36, croup: 1.3, long: 1.02, chest: 0.275, belly: 0.235, n0: 0.18, n1: 0.105, rise: 0.8, h0: 0.098, h1: 0.047, horn: 'antler', beard: 0.05, coat: coat(0x4d3422, 0x6e4a2c, 0x8b6f50, 0x4a3524, 0x3f2d20, 0xb89c72, 0xc6ad82) },
  ren: { ...DEER, wither: 1.12, croup: 1.1, long: 0.98, chest: 0.27, belly: 0.26, rump: 0.235, flat: 0.76, neck: 0.56, rise: 0.42, n0: 0.17, n1: 0.115, head: 0.36, h0: 0.092, h1: 0.058, thigh: 0.13, shank: 0.052, foot: 0.032, horn: 'rein', beard: 0.09, leap: 0.05,
    coat: ((x, y, z, up, part, S) => (part === 'neck' ? mixHex(0xd9d3c6, 0x9b8c78, ease(0.75, 0.1, (z - S.long / 2) / S.neck)) : coat(0x4b4138, 0x6b5f52, 0xb9b0a2, 0x3b332c, 0x5a4e43, 0xe6e1d6, 0xd8d2c6)(x, y, z, up, part, S))) as Paint },
  ceylan: { ...DEER, wither: 0.74, croup: 0.77, long: 0.58, chest: 0.14, belly: 0.12, rump: 0.13, flat: 0.68, neck: 0.38, rise: 1.02, n0: 0.075, n1: 0.045, head: 0.21, h0: 0.054, h1: 0.026, ear: [0.13, 0.022, 0.9], tail: [0.13, 0.02, -1.2], thigh: 0.076, shank: 0.024, foot: 0.014,
    horn: 'gazelle', leap: 0.75, stride: 1.25, coat: ((x, y, z, up, part, S) => (part === 'body' && up > -0.52 && up < -0.2 ? 0x6b4527 : coat(0xb98a58, 0xc99b69, 0xf0e8da, 0xd9bb92, 0xe2cdb0, 0x33261c, 0xf2ece0)(x, y, z, up, part, S))) as Paint },
  keci: { ...DEER, wither: 0.82, croup: 0.84, long: 0.66, chest: 0.2, belly: 0.185, rump: 0.175, flat: 0.72, neck: 0.36, rise: 0.8, n0: 0.12, n1: 0.078, head: 0.25, tilt: 0.55, h0: 0.074, h1: 0.04, ear: [0.12, 0.024, 1.1], tail: [0.1, 0.022, 0.4], thigh: 0.1, shank: 0.042, foot: 0.027,
    horn: 'gazelle', leap: 0.55, coat: coat(0x7b6248, 0x937859, 0xd6c8ae, 0x3d3027, 0x6a533d, 0x2c231c) },
  teke: { ...DEER, wither: 0.97, croup: 0.93, long: 0.74, chest: 0.245, belly: 0.215, rump: 0.2, flat: 0.74, neck: 0.4, rise: 0.75, n0: 0.155, n1: 0.095, head: 0.28, tilt: 0.55, h0: 0.086, h1: 0.046, ear: [0.13, 0.026, 1.15], tail: [0.12, 0.026, 0.4], thigh: 0.115, shank: 0.05, foot: 0.032,
    horn: 'ibex', beard: 0.15, leap: 0.5, coat: ((x, y, z, up, part, S) => ((part === 'body' && (up > 0.93 || z > S.long / 2 + 0.06)) || (part === 'neck' && up < 0) ? 0x2b221c : coat(0x6f6152, 0x8f8170, 0xcfc6b4, 0x2e2620, 0x4a3c30, 0x231c17)(x, y, z, up, part, S))) as Paint },
  domuz: { wither: 0.86, croup: 0.74, long: 0.72, chest: 0.27, belly: 0.245, rump: 0.21, flat: 0.72, neck: 0.3, rise: -0.12, n0: 0.24, n1: 0.16, head: 0.42, tilt: 0.42, h0: 0.14, h1: 0.052, ear: [0.13, 0.04, 0.5], tail: [0.2, 0.014, -1.2], thigh: 0.125, shank: 0.05, foot: 0.03, hock: 0.36, wrist: 0.36, paw: 0, horn: 'tusk', hump: 0.07, leap: 0, stride: 0.75,
    coat: coat(0x241e1a, 0x3a3029, 0x4a3f35, 0x1d1815, 0x3e342c, 0x1d1815) },
  yavru: { wither: 0.36, croup: 0.36, long: 0.32, chest: 0.11, belly: 0.105, rump: 0.1, flat: 0.8, neck: 0.12, rise: 0, n0: 0.095, n1: 0.07, head: 0.18, tilt: 0.35, h0: 0.062, h1: 0.026, ear: [0.055, 0.018, 0.5], tail: [0.09, 0.008, -1], thigh: 0.055, shank: 0.022, foot: 0.014, hock: 0.36, wrist: 0.36, paw: 0, leap: 0.2, stride: 0.7,
    // Striped, as young boars are
    coat: ((x, y, z, up, part, S) => (part === 'body' ? (sin(atan2(up, abs(x) / S.chest + 0.01) * 9) > 0.1 ? 0xc49a63 : 0x5e3f25) : coat(0x6d4a2c, 0x8a6139, 0xb18a5a, 0x5a3f28, 0x6d4a2c, 0x5a3f28)(x, y, z, up, part, S))) as Paint },
  ayi: { wither: 1.12, croup: 1.02, long: 0.94, chest: 0.32, belly: 0.325, rump: 0.315, flat: 0.86, neck: 0.33, rise: 0.05, n0: 0.26, n1: 0.205, head: 0.33, tilt: 0.34, h0: 0.178, h1: 0.082, ear: [0.115, 0.062, 0.75], tail: [0.08, 0.045, -1], thigh: 0.18, shank: 0.092, foot: 0.066, hock: 0.17, wrist: 0.17, paw: 0.14, hump: 0.11, leap: 0.1, stride: 0.8,
    coat: coat(0x5b3d22, 0x4d3220, 0x33210f, 0x2b1c10, 0x6e4c2b, 0x3b2614) },
  ayicik: { wither: 0.56, croup: 0.54, long: 0.46, chest: 0.18, belly: 0.19, rump: 0.185, flat: 0.88, neck: 0.18, rise: 0.25, n0: 0.15, n1: 0.125, head: 0.185, tilt: 0.3, h0: 0.12, h1: 0.05, ear: [0.075, 0.042, 0.9], tail: [0.05, 0.03, -1], thigh: 0.1, shank: 0.058, foot: 0.046, hock: 0.17, wrist: 0.17, paw: 0.08, leap: 0.3, stride: 0.8,
    coat: coat(0x4f351d, 0x55371f, 0x3a2714, 0x2e1f12, 0x8a663c, 0x3b2614) },
  kurt: { wither: 0.8, croup: 0.77, long: 0.68, chest: 0.175, belly: 0.14, rump: 0.145, flat: 0.68, neck: 0.33, rise: 0.38, n0: 0.145, n1: 0.105, head: 0.29, tilt: 0.16, h0: 0.094, h1: 0.034, ear: [0.105, 0.034, 0.32], tail: [0.42, 0.055, -1.0], thigh: 0.098, shank: 0.036, foot: 0.027, hock: 0.28, wrist: 0.24, paw: 0.05, leap: 0.3, stride: 1.05,
    coat: coat(0x3f3d3a, 0x77706a, 0xb8afa1, 0x9a8b76, 0x8d8375, 0x4c4844) },
  tilki: { wither: 0.4, croup: 0.39, long: 0.38, chest: 0.088, belly: 0.075, rump: 0.076, flat: 0.74, neck: 0.17, rise: 0.42, n0: 0.07, n1: 0.053, head: 0.17, tilt: 0.14, h0: 0.054, h1: 0.015, ear: [0.085, 0.024, 0.28], tail: [0.4, 0.056, -0.55], thigh: 0.05, shank: 0.019, foot: 0.014, hock: 0.28, wrist: 0.26, paw: 0.025, leap: 0.4, stride: 1.15,
    coat: ((x, y, z, up, part, S) => (part === 'tail' ? (z < -S.long / 2 - S.rump - 0.27 ? 0xeee7dc : 0xa8521f) : part === 'ear' ? 0x33211a : coat(0xa34c1c, 0xb95f26, 0xe8ded0, 0x2a1d18, 0xc9763a, 0)(x, y, z, up, part, S))) as Paint },
  tavsan: { wither: 0.23, croup: 0.28, long: 0.21, chest: 0.066, belly: 0.084, rump: 0.1, flat: 0.84, neck: 0.05, rise: 0.85, n0: 0.06, n1: 0.05, head: 0.078, tilt: 0.42, h0: 0.05, h1: 0.033, ear: [0.165, 0.017, 0.2], tail: [0.05, 0.026, 0.9], thigh: 0.058, shank: 0.02, foot: 0.014, hock: 0.2, wrist: 0.24, paw: 0.055, leap: 1, stride: 1.35,
    coat: coat(0x6b5539, 0x8d7450, 0xd8cdb8, 0x9b835d, 0x87704d, 0xeee8dc) }
} satisfies Record<string, Spec>;

const white = (base: keyof typeof SPECS, a: number, b: number, tip: number): Spec => ({ ...(SPECS[base] as Spec), coat: (_x, y, _z, up, part, S) => (part === 'ear' ? mixHex(a, tip, 0.65) : part === 'foot' && y < S.wither * 0.05 ? b : mixHex(b, a, ease(-0.5, 0.6, up))) });
const EXTRA = {
  karTavsani: white('tavsan', 0xf2f3f3, 0xd6d9dc, 0x2a2623), karTilkisi: white('tilki', 0xf0f1f0, 0xd3d6d8, 0xc6c6c4),
  colTilkisi: { ...(SPECS.tilki as Spec), ear: [0.125, 0.032, 0.42] as P3, coat: coat(0xb08a5c, 0xc6a273, 0xeee2cd, 0xb39468, 0xdac09a, 0x8d7049) },
  bozkurt: { ...(SPECS.kurt as Spec), coat: coat(0x8d8f90, 0xbfc0bd, 0xe6e5e0, 0xcfccc4, 0xcfcdc6, 0x9b9c9b) }
};
export type Beast = keyof typeof SPECS | keyof typeof EXTRA;
const ALL = { ...SPECS, ...EXTRA } as Record<string, Spec>, specOf = (b: Beast): Spec => ALL[b];

interface Cone { a: P3; b: P3; ra: number; rb: number; wx: number; bone: number; part: string; k: number }
interface Leg { /** Joints of the leg as it stands: hip, knee, ankle, ground */ j: P3[]; l1: number; l2: number; l3: number; t: number[]; front: boolean }
export interface Body {
  S: Spec; n: number; pos: Float32Array; nor: Float32Array; a: Uint8Array; b: Uint8Array; w: Float32Array; index: Uint16Array; color: Float32Array;
  rest: P3[]; legs: Leg[]; /** How far the neck must sink until the mouth is at the ground */ graze: number; reach: number;
}

function skeleton(S: Spec): { cones: Cone[]; rest: P3[]; legs: Leg[]; eye: P3; muzzle: P3; poll: P3; dir: P3 } {
  const cones: Cone[] = [], zf = S.long / 2, zb = -S.long / 2, yc = S.wither - S.chest, yr = S.croup - S.rump, ym = lerp(yc, yr, 0.5) - 0.03 * S.wither;
  const put = (a: P3, b: P3, ra: number, rb: number, bone: number, part: string, wx = 1, k = 0.05): void => { cones.push({ a, b, ra, rb, wx, bone, part, k: k * S.wither }); };
  put([0, yr, zb], [0, ym, 0], S.rump, S.belly, HIPS, 'body', S.flat, 0.12);
  put([0, ym, 0], [0, yc, zf - S.chest * 0.25], S.belly, S.chest, CHEST, 'body', S.flat, 0.12);
  if (S.hump) put([0, yc + S.chest * 0.55, zf - S.long * 0.22], [0, yc + S.chest * 0.5, zf], S.chest * 0.45 + S.hump, S.chest * 0.45 + S.hump * 0.6, CHEST, 'body', S.flat * 0.8, 0.12);
  const n0: P3 = [0, yc + S.chest * 0.32, zf + S.chest * 0.12], c = cos(S.rise), s = sin(S.rise), mid: P3 = [0, n0[1] + s * S.neck * 0.5, n0[2] + c * S.neck * 0.5], poll: P3 = [0, n0[1] + s * S.neck, n0[2] + c * S.neck];
  put(n0, mid, S.n0, lerp(S.n0, S.n1, 0.55), NECK, 'neck', 0.8, 0.1);
  put(mid, poll, lerp(S.n0, S.n1, 0.55), S.n1, NAPE, 'neck', 0.85, 0.06);
  if (S.beard) put([0, mid[1] - S.n0 * 0.75, mid[2]], [0, n0[1] - S.n0 * 0.6 - S.beard * 0.4, n0[2] + S.n0 * 0.55], S.beard * 0.45, S.beard * 0.8, NECK, 'neck', 0.6, 0.07);
  const dir: P3 = [0, -sin(S.tilt), cos(S.tilt)], muzzle: P3 = [0, poll[1] + dir[1] * S.head, poll[2] + dir[2] * S.head], brow: P3 = [0, poll[1] + dir[1] * S.head * 0.32, poll[2] + dir[2] * S.head * 0.32];
  put(poll, brow, S.h0 * 0.9, S.h0, HEAD, 'head', 0.82, 0.05);
  put(brow, muzzle, S.h0 * 0.8, S.h1, HEAD, 'head', 0.86, 0.04);
  for (const m of [-1, 1]) {
    const e: P3 = [m * S.h0 * 0.55, poll[1] + S.h0 * 0.55, poll[2] - S.h0 * 0.1], [len, r, out] = S.ear;
    put(e, [e[0] + m * sin(out) * len, e[1] + cos(out) * len, e[2] - len * 0.28], r * 0.7, r * 0.55, HEAD, 'ear', 1, 0.012);
    put([lerp(e[0], e[0] + m * sin(out) * len, 0.5), e[1] + cos(out) * len * 0.5, e[2] - len * 0.14], [e[0] + m * sin(out) * len * 0.6, e[1] + cos(out) * len * 0.6, e[2] - len * 0.17], r, r * 0.95, HEAD, 'ear', 1, 0.012);
  }
  const t0: P3 = [0, yr + S.rump * 0.5, zb - S.rump * 0.72], [tl, tr, ta] = S.tail;
  put(t0, [0, t0[1] + sin(ta) * tl * 0.55, t0[2] - cos(ta) * tl * 0.55], tr * 0.6, tr, TAIL, 'tail', 1, 0.02);
  put([0, t0[1] + sin(ta) * tl * 0.55, t0[2] - cos(ta) * tl * 0.55], [0, t0[1] + sin(ta) * tl, t0[2] - cos(ta) * tl], tr, tr * 0.35, TAIL, 'tail', 1, 0.02);
  const rest: P3[] = [[0, yr, zb], [0, ym, 0], n0, mid, poll, t0], legs: Leg[] = [];
  for (let i = 0; i < 4; i++) {
    const front = i > 1, m = i % 2 ? -1 : 1, H = front ? yc : yr, z = front ? zf - S.chest * 0.2 : zb, x = m * (front ? S.chest : S.rump) * S.flat * 0.62, xf = x * 0.88, cr = i === 0 || i === 3 ? 0.012 : -0.012;
    const top: P3 = [x, H, z], knee: P3 = front ? [x, H * 0.7, z - 0.1 * H] : [x * 1.05, H * 0.68, z + 0.16 * H];
    const ank: P3 = front ? [xf, H * S.wrist + 0.01, z - 0.015 * H + cr] : [xf, H * S.hock + 0.01, z - (S.paw ? 0.1 : 0.12) * H + cr], sole: P3 = [xf, S.foot * 0.8, front ? z + cr : z - 0.05 * H + cr], b = LEG + i * 3;
    const T = S.thigh * (front ? 0.82 : 1);
    put([top[0] * 0.92, top[1], top[2]], knee, T, T * 0.55, b, 'body', front ? 0.62 : 0.68, 0.08);
    put(knee, ank, T * 0.5, S.shank * 0.82, b + 1, 'shank', 0.9, 0.05);
    put(ank, sole, S.shank * 0.82, S.foot * 0.92, b + 2, 'foot', 1, 0.02);
    put([xf, S.foot * 0.75, sole[2]], [xf, S.foot * 0.55, sole[2] + S.paw + S.foot * 0.5], S.foot * 1.12, S.foot * (S.paw ? 1 : 0.8), b + 2, 'foot', 1.05, 0.02);
    rest.push(top, knee, ank);
    const l = (p: P3, q: P3): number => hypot(p[1] - q[1], p[2] - q[2]), th = (p: P3, q: P3): number => atan2(q[2] - p[2], p[1] - q[1]);
    legs.push({ j: [top, knee, ank, [sole[0], 0, sole[2]]], l1: l(top, knee), l2: l(knee, ank), l3: l(ank, [0, 0, sole[2]]), t: [th(top, knee), th(knee, ank), th(ank, [0, 0, sole[2]])], front });
  }
  const eye: P3 = [S.h0 * 0.74, brow[1] + S.h0 * 0.34, brow[2] + S.h0 * 0.1];
  return { cones, rest, legs, eye, muzzle, poll, dir };
}

const away = (c: Cone, x: number, y: number, z: number): number => {
  const ax = c.a[0] / c.wx, bx = c.b[0] / c.wx - ax, by = c.b[1] - c.a[1], bz = c.b[2] - c.a[2], px = x / c.wx - ax, py = y - c.a[1], pz = z - c.a[2];
  const t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz + 1e-9), 0, 1), dx = px - bx * t, dy = py - by * t, dz = pz - bz * t;
  return (sqrt(dx * dx + dy * dy + dz * dz) - (c.ra + (c.rb - c.ra) * t)) * min(1, c.wx + 0.15);
};

const hash = (x: number, y: number, z: number): number => { const s = sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };

const line = (v: number): number => (v < 0.04045 ? v * 0.0773993808 : ((v + 0.055) / 1.055) ** 2.4);
/** Colour of the screen as the light adds it up, times `k` */
const tint = (out: number[], hex: number, k: number): void => { for (const s of [16, 8, 0]) out.push(line(((hex >> s) & 255) / 255) * k); };
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: P3): P3 => { const l = hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

function build(S: Spec, coarse: boolean): Body {
  const { cones, rest, legs, eye, muzzle, poll } = skeleton(S), h = (S.long * 1.15 + S.neck + S.wither + S.belly * 2.4) * (coarse ? 0.025 : 0.0125);
  // Nothing thinner than the grid can catch
  const solid = cones.map((c) => ({ ...c, ra: max(c.ra, h * 0.62), rb: max(c.rb, h * 0.62) }));
  // Only the cones close to a place matter there
  let round: Cone[] = solid;
  const gather = (x: number, y: number, z: number, reach: number): void => { const D = solid.map((c) => away(c, x, y, z)), m = min(...D) + reach * 2.6; round = solid.filter((c, i) => D[i] < m + c.k); };
  const f = (x: number, y: number, z: number): number => {
    let d = 1e9;
    for (const c of round) { const e = away(c, x, y, z), k = c.k, g = max(k - abs(d - e), 0); d = min(d, e) - (g * g * 0.25) / k; }
    return d;
  };
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const c of solid) for (const [p, r] of [[c.a, c.ra], [c.b, c.rb]] as const) for (let i = 0; i < 3; i++) { lo[i] = min(lo[i], p[i] - r - h * 2); hi[i] = max(hi[i], p[i] + r + h * 2); }
  const B = 4, nx = Math.ceil((hi[0] - lo[0]) / h / B) * B + 1, ny = Math.ceil((hi[1] - lo[1]) / h / B) * B + 1, nz = Math.ceil((hi[2] - lo[2]) / h / B) * B + 1, F = new Float32Array(nx * ny * nz).fill(1), at = (i: number, j: number, k: number): number => i + nx * (j + ny * k);
  // Most of the box is empty air: whole blocks far from the skin are passed over
  const far = h * B * 0.5 * 1.7321 * 1.25;
  for (let k = 0; k < nz - 1; k += B) for (let j = 0; j < ny - 1; j += B) for (let i = 0; i < nx - 1; i += B) {
    round = solid;
    const mx = lo[0] + (i + B / 2) * h, my = lo[1] + (j + B / 2) * h, mz = lo[2] + (k + B / 2) * h, d = f(mx, my, mz), skip = abs(d) > far;
    if (!skip) gather(mx, my, mz, far);
    for (let c = 0; c <= B; c++) for (let b = 0; b <= B; b++) for (let a = 0; a <= B; a++) {
      const n = at(i + a, j + b, k + c);
      if (skip) { if (F[n] === 1) F[n] = d; } else F[n] = f(lo[0] + (i + a) * h, lo[1] + (j + b) * h, lo[2] + (k + c) * h);
    }
  }
  const P: number[] = [], id = new Int32Array(nx * ny * nz).fill(-1), I: number[] = [];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const v: number[] = [];
    let s = 0;
    for (let q = 0; q < 8; q++) { const d = F[at(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2))]; v.push(d); if (d < 0) s++; }
    if (s === 0 || s === 8) continue;
    let x = 0, y = 0, z = 0, m = 0;
    for (const [a, b] of E) if (v[a] < 0 !== v[b] < 0) { const t = v[a] / (v[a] - v[b]); x += lerp(a & 1, b & 1, t); y += lerp((a >> 1) & 1, (b >> 1) & 1, t); z += lerp(a >> 2, b >> 2, t); m++; }
    id[at(i, j, k)] = P.length / 3;
    P.push(lo[0] + (i + x / m) * h, lo[1] + (j + y / m) * h, lo[2] + (k + z / m) * h);
  }
  const quad = (a: number, b: number, c: number, d: number, turn: boolean): void => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (turn) I.push(a, c, b, a, d, c); else I.push(a, b, c, a, c, d); };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const o = F[at(i, j, k)] < 0;
    if (o !== F[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !o);
    if (o !== F[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !o);
    if (o !== F[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !o);
  }
  const N: number[] = [], C: number[] = [], A: number[] = [], Bb: number[] = [], W: number[] = [], n = P.length / 3, w = new Float64Array(BONES);
  for (let v = 0; v < n; v++) {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], e = h * 0.5;
    gather(x, y, z, h);
    let gx = f(x + e, y, z) - f(x - e, y, z), gy = f(x, y + e, z) - f(x, y - e, z), gz = f(x, y, z + e) - f(x, y, z - e);
    const g = hypot(gx, gy, gz) || 1;
    gx /= g; gy /= g; gz /= g;
    N.push(gx, gy, gz);
    w.fill(0);
    let near = 1e9, part = 'body';
    for (const c of cones) {
      const d = away(c, x, y, z), s = exp(-max(0, d) / (0.4 * (c.ra + c.rb) * 0.5 + 0.004 * S.wither));
      if (s > w[c.bone]) w[c.bone] = s;
      if (d < near - (part === 'body' ? 0 : 0.002)) { near = d; part = c.part; }
    }
    let a = 0, b = -1;
    for (let i = 1; i < BONES; i++) if (w[i] > w[a]) a = i;
    for (let i = 0; i < BONES; i++) if (i !== a && (b < 0 || w[i] > w[b])) b = i;
    const wa = w[a] ** 2, wb = w[b] ** 2;
    A.push(a); Bb.push(b); W.push(wa / (wa + wb + 1e-12));
    let hex = S.coat(x, y, z, gy, part, S);
    if (part === 'head' && hypot(y - muzzle[1], z - muzzle[2] - S.h1 * 0.7, x) < S.h1 * 0.85) hex = 0x17120f;
    // Tufts, and less light from the sky where the belly and the legs are
    const tuft = 0.86 + 0.26 * hash(Math.round(x / h / 1.5), Math.round(y / h / 3), Math.round(z / h / 1.5)), shade = tuft * (0.7 + 0.3 * ease(-1, 0.35, gy));
    tint(C, hex, shade);
  }
  /** A stiff part of the head: antlers, tusks, eyes */
  const tube = (pts: P3[], r: number[], hex: number, sides = coarse ? 3 : 6): void => {
    const base = P.length / 3;
    pts.forEach((p, i) => {
      const q = pts[min(i + 1, pts.length - 1)], o = pts[max(i - 1, 0)], t = unit([q[0] - o[0], q[1] - o[1], q[2] - o[2]]), u = unit(cross([0.31, 0.2, 0.93], t)), s = cross(t, u);
      for (let k = 0; k < sides; k++) {
        const c = cos((k / sides) * TAU), d = sin((k / sides) * TAU), x = u[0] * c + s[0] * d, y = u[1] * c + s[1] * d, z = u[2] * c + s[2] * d;
        P.push(p[0] + x * r[i], p[1] + y * r[i], p[2] + z * r[i]); N.push(x, y, z); A.push(HEAD); Bb.push(HEAD); W.push(1);
        tint(C, hex, 0.8 + 0.4 * hash(i, k, pts.length));
        if (i > 0) { const a = base + (i - 1) * sides, l = (k + 1) % sides; I.push(a + k, a + l, base + i * sides + l, a + k, base + i * sides + l, base + i * sides + k); }
      }
    });
  };
  for (const m of [-1, 1]) {
    const r = S.h0 * 0.2;
    if (!coarse) for (const [o, q, hex] of [[0, r, 0x0c0908]] as const) tube([[m * (eye[0] - r * 0.6) + o, eye[1], eye[2]], [m * eye[0], eye[1], eye[2]], [m * (eye[0] + r * 0.55), eye[1], eye[2]], [m * (eye[0] + r * 0.62), eye[1], eye[2]]], [q, q, q * 0.6, 0.0005], hex);
    const b: P3 = [m * S.h0 * 0.42, poll[1] + S.h0 * 0.72, poll[2] + S.h0 * 0.25], go = (x: number, y: number, z: number): P3 => [b[0] + m * x, b[1] + y, b[2] + z];
    if (S.horn === 'antler') {
      const beam = [b, go(0.1, 0.16, -0.1), go(0.24, 0.36, -0.2), go(0.32, 0.6, -0.16), go(0.27, 0.86, -0.06)];
      tube(beam, [0.024, 0.02, 0.018, 0.015, 0.004], 0x6b5136);
      for (const [i, x, y, z] of [[0, 0.06, 0.12, 0.24], [1, 0.2, 0.26, 0.14], [2, 0.4, 0.44, 0.02], [3, 0.44, 0.8, -0.2]] as const) tube([beam[i], [(beam[i][0] + b[0] + m * x) / 2, (beam[i][1] + b[1] + y) / 2 - 0.02, (beam[i][2] + b[2] + z) / 2], go(x, y, z)], [0.016, 0.012, 0.003], 0x8a6f4d);
    } else if (S.horn === 'rein') {
      const beam = [b, go(0.1, 0.14, -0.18), go(0.22, 0.34, -0.34), go(0.28, 0.62, -0.26), go(0.2, 0.84, -0.02)];
      tube(beam, [0.02, 0.017, 0.015, 0.013, 0.004], 0x7d6a52);
      for (const [i, x, y, z] of [[0, 0.03, 0.06, 0.26], [2, 0.26, 0.42, -0.5], [3, 0.36, 0.84, -0.3], [4, 0.24, 0.94, 0.12]] as const) tube([beam[i], go(x, y, z)], [0.013, 0.004], 0x94806a);
    } else if (S.horn === 'ibex') {
      const pts: P3[] = [], r: number[] = [];
      for (let i = 0; i <= (coarse ? 5 : 14); i++) { const t = i / (coarse ? 5 : 14), a = t * 2.35; pts.push(go(0.03 + t * 0.2, 0.42 * sin(a), 0.02 - 0.36 * (1 - cos(a)))); r.push((0.036 * (1 - t) + 0.005) * (i % 2 ? 1 : 0.86)); }
      tube(pts, r, 0x5a4a38);
    } else if (S.horn === 'gazelle') {
      const k = S.wither / 0.74, pts: P3[] = [], r: number[] = [];
      for (let i = 0; i <= (coarse ? 3 : 8); i++) { const t = i / (coarse ? 3 : 8); pts.push(go((0.02 + 0.05 * sin(t * PI)) * k, 0.22 * t * k, (-0.1 * sin(t * PI * 0.8)) * k)); r.push((0.013 * (1 - t) + 0.002) * k * (i % 2 ? 1 : 0.85)); }
      tube(pts, r, 0x2d251d);
    } else if (S.horn === 'tusk') tube([[m * S.h1 * 0.7, muzzle[1] - S.h1 * 0.5, muzzle[2] - 0.05], [m * S.h1 * 1.5, muzzle[1] + 0.01, muzzle[2] - 0.035], [m * S.h1 * 1.45, muzzle[1] + 0.075, muzzle[2] - 0.05]], [0.012, 0.01, 0.002], 0xe4dcc4);
  }
  const all = P.length / 3, body: Body = {
    S, n: all, pos: new Float32Array(P), nor: new Float32Array(N), a: new Uint8Array(A), b: new Uint8Array(Bb), w: new Float32Array(W),
    index: new Uint16Array(I), color: new Float32Array(C), rest, legs, graze: 0, reach: S.long + S.neck + S.head
  };
  // Lower the neck until the mouth touches the grass
  const p = newPose(), nose = [muzzle[0], muzzle[1] - S.h1, muzzle[2] + S.h1 * 0.4];
  p.graze = 1;
  let low = 1e9, g = 0;
  for (body.graze = 0.2; body.graze < 2.9 && low > 0.015 * S.wither; body.graze += 0.05) { bones(body, p); const o = HEAD * 12, y = M[o + 3] * nose[0] + M[o + 4] * nose[1] + M[o + 5] * nose[2] + M[o + 10]; if (y < low) { low = y; g = body.graze; } }
  body.graze = g;
  return body;
}

export const makeBody = (b: Beast, coarse: boolean): Body => build(specOf(b), coarse);

/** Everything that decides how an animal looks at one moment */
export interface Pose {
  x: number; y: number; z: number; yaw: number; /** Size */ s: number;
  /** Speed (m/s, at size 1) and where in the step it is, 0..1 */
  v: number; step: number;
  /** 0..1: mouth in the grass, head high, up on the hind legs */
  graze: number; alert: number; rear: number;
  /** Turn of the head; slope of the ground forwards and to the left (m per m) */
  look: number; gz: number; gx: number;
  /** Lean into a bend */ lean: number;
  t: number;
}
export const newPose = (): Pose => ({ x: 0, y: 0, z: 0, yaw: 0, s: 1, v: 0, step: 0, graze: 0, alert: 0, rear: 0, look: 0, gz: 0, gx: 0, lean: 0, t: 0 });

/** From this distance on the simpler body will do */
export const farFrom = (b: Beast): number => clamp(specOf(b).wither * 19, 7, 24);

/** Metres of one round of the legs at this speed */
export const strideOf = (b: Beast, v: number): number => { const S = specOf(b), H = S.croup; return H * S.stride * (1.05 + clamp((v / sqrt(9.8 * H)) * 0.95, 0, 2.6)); };

export const M = new Float64Array(BONES * 12), R = new Float64Array(9);
const turn = (yaw: number, pitch: number, roll: number): void => {
  const a = cos(yaw), b = sin(yaw), c = cos(pitch), d = sin(pitch), e = cos(roll), f = sin(roll);
  R[0] = a * e + b * d * f; R[1] = -a * f + b * d * e; R[2] = b * c; R[3] = c * f; R[4] = c * e; R[5] = -d; R[6] = -b * e + a * d * f; R[7] = b * f + a * d * e; R[8] = a * c;
};
/** Bone `i` on bone `p`, turned about its own joint; the matrix takes points of the body at rest */
function hang(B: Body, i: number, p: number, yaw: number, pitch: number, roll = 0, up = 0): void {
  turn(yaw, pitch, roll);
  const o = i * 12, q = p * 12, j = B.rest[i];
  const jx = p < 0 ? j[0] : M[q] * j[0] + M[q + 1] * j[1] + M[q + 2] * j[2] + M[q + 9], jy = (p < 0 ? j[1] : M[q + 3] * j[0] + M[q + 4] * j[1] + M[q + 5] * j[2] + M[q + 10]) + up, jz = p < 0 ? j[2] : M[q + 6] * j[0] + M[q + 7] * j[1] + M[q + 8] * j[2] + M[q + 11];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) M[o + r * 3 + c] = p < 0 ? R[r * 3 + c] : M[q + r * 3] * R[c] + M[q + r * 3 + 1] * R[c + 3] + M[q + r * 3 + 2] * R[c + 6];
  M[o + 9] = jx - (M[o] * j[0] + M[o + 1] * j[1] + M[o + 2] * j[2]);
  M[o + 10] = jy - (M[o + 3] * j[0] + M[o + 4] * j[1] + M[o + 5] * j[2]);
  M[o + 11] = jz - (M[o + 6] * j[0] + M[o + 7] * j[1] + M[o + 8] * j[2]);
}

/** Beginning of the step of each leg: walk, trot, gallop, leaps */
const WALK = [0, 0.5, 0.25, 0.75], TROT = [0, 0.5, 0.5, 0], RUN = [0, 0.1, 0.42, 0.54], LEAP = [0, 0.03, 0.4, 0.44];
const joint = [0, 0, 0];

/** Puts the bones where the pose wants them, into `M` */
export function bones(B: Body, p: Pose): void {
  const S = B.S, H = S.croup, fr = p.v / sqrt(9.8 * H), trot = S.leap > 0.9 ? 0 : ease(0.32, 0.5, fr), run = S.leap > 0.9 ? ease(0.05, 0.2, fr) : ease(0.95, 1.25, fr), go = ease(0, 0.12, fr), ph = p.step * TAU, leap = S.leap;
  const lift = run * H * (0.05 + 0.1 * leap) * (0.5 + 0.5 * sin(ph - 2.2)) + trot * (1 - run) * H * 0.018 * cos(ph * 2) - go * 0.025 * H;
  const flex = run * sin(ph + 0.5) * 0.2, sway = (1 - run) * go * sin(ph) * 0.035, breath = sin(p.t * 1.7) * 0.004 * H, slope = Math.atan(p.gz) * 0.85, up = p.rear;
  // On the hind legs the hips come forward over the feet
  hang(B, HIPS, -1, sway, -slope - flex * 0.55 - up * 1.15, p.lean, lift + breath + up * H * 0.06 - p.gz * S.long * 0.5);
  hang(B, CHEST, HIPS, -sway * 2, flex * 1.25 + up * 0.08 + p.graze * 0.13, 0);
  const g = p.graze * B.graze, nod = go * (1 - run) * sin(ph * 2) * 0.05 + run * sin(ph - 0.6) * 0.09, chew = p.graze * sin(p.t * 5) * 0.02, high = p.alert * (1 - p.graze), reach = run * 0.32 * S.rise, still = 1 - up;
  hang(B, NECK, CHEST, p.look * 0.3, g * 0.52 + slope * (1 - p.graze) * 0.5 - high * 0.2 + reach - nod + up * 0.55);
  hang(B, NAPE, NECK, p.look * 0.35, g * 0.4 - high * 0.1 + reach * 0.4 + up * 0.3);
  hang(B, HEAD, NAPE, p.look * 0.35, -g * 0.12 + chew + high * 0.24 - reach * 1.15 * still + nod * 0.6 + up * 0.3, p.look * 0.08);
  hang(B, TAIL, HIPS, sin(p.t * 2.1 + ph) * (0.12 + 0.1 * go), run * 0.55 + high * 0.35 + sin(p.t * 1.3) * 0.05);
  const Sd = strideOfSpec(S, p.v), duty = lerp(lerp(0.64, 0.5, trot), 0.3 - 0.06 * leap, run), sweep = min(Sd * duty, H * 1.15) * go;
  for (let i = 0; i < 4; i++) {
    const L = B.legs[i], off = lerp(lerp(WALK[i], TROT[i], trot), lerp(RUN[i], LEAP[i], leap), run), u = (p.step + off) % 1, on = u < duty, q = on ? u / duty : (u - duty) / (1 - duty), k = on ? 0 : sin(q * PI);
    const fz = (on ? 0.5 - q : -0.5 + ease(0, 1, q)) * sweep, fold = k * go * (L.front ? 1.15 : 0.75) * (0.55 + 0.45 * run + 0.3 * trot), o = (L.front ? CHEST : HIPS) * 12, h = L.j[0];
    joint[0] = M[o] * h[0] + M[o + 1] * h[1] + M[o + 2] * h[2] + M[o + 9]; joint[1] = M[o + 3] * h[0] + M[o + 4] * h[1] + M[o + 5] * h[2] + M[o + 10]; joint[2] = M[o + 6] * h[0] + M[o + 7] * h[1] + M[o + 8] * h[2] + M[o + 11];
    const s = L.j[3], tz = s[2] + fz + (L.front ? run * 0.1 * H : 0), ground = p.gz * tz + p.gx * s[0];
    let y = ground + k * go * H * (0.1 + 0.16 * run + 0.05 * trot), z = tz + (L.front ? 0 : up * S.long * 0.12), t3 = L.t[2] - fold + clamp((fz / H) * 0.35, -0.3, 0.3);
    if (L.front && up > 0) { y = lerp(y, joint[1] - L.l1 * 0.75 - L.l2 * 0.35 - L.l3 * 0.6, up); z = lerp(z, joint[2] + 0.2 * H, up); t3 = lerp(t3, L.t[2] + 0.25, up); }
    // Ankle over the foot, then the knee between hip and ankle
    let ay = y + cos(t3) * L.l3, az = z - sin(t3) * L.l3, dy = joint[1] - ay, dz = az - joint[2], d = hypot(dy, dz);
    const most = (L.l1 + L.l2) * 0.995, least = abs(L.l1 - L.l2) + 0.02 * H;
    if (d > most) { dy *= most / d; dz *= most / d; d = most; } else if (d < least) { dy *= least / d; dz *= least / d; d = least; }
    ay = joint[1] - dy; az = joint[2] + dz;
    const a = Math.acos(clamp((L.l1 * L.l1 + d * d - L.l2 * L.l2) / (2 * L.l1 * d), -1, 1)), t1 = atan2(dz, dy) + (L.front ? -a : a), ky = joint[1] - cos(t1) * L.l1, kz = joint[2] + sin(t1) * L.l1, t2 = atan2(az - kz, ky - ay);
    const b = LEG + i * 3;
    limb(B, b, joint[0], joint[1], joint[2], L.t[0] - t1); limb(B, b + 1, joint[0] + L.j[1][0] - h[0], ky, kz, L.t[1] - t2); limb(B, b + 2, joint[0] + L.j[2][0] - h[0], ay, az, L.t[2] - t3);
  }
}
const strideOfSpec = (S: Spec, v: number): number => S.croup * S.stride * (1.05 + clamp((v / sqrt(9.8 * S.croup)) * 0.95, 0, 2.6));
function limb(B: Body, i: number, x: number, y: number, z: number, a: number): void {
  const o = i * 12, j = B.rest[i], c = cos(a), s = sin(a);
  M[o] = 1; M[o + 1] = M[o + 2] = M[o + 3] = M[o + 6] = 0; M[o + 4] = c; M[o + 5] = -s; M[o + 7] = s; M[o + 8] = c;
  M[o + 9] = x - j[0]; M[o + 10] = y - (c * j[1] - s * j[2]); M[o + 11] = z - (s * j[1] + c * j[2]);
}

