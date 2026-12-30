import * as THREE from 'three';
import type { UpgradeId } from '../game/upgrades';
import { Kit, lerp, Look, Sink, smooth, V2, V3 } from './panelMesher';
import { VEHICLE_SPECS, type VehicleId } from './specs';
import { truckShape } from './truckShape';
import { BEAM } from './truckChassis';

/**
 * The parts from the workshop as they are seen on a truck. Everything is placed by measuring the finished body, so a new
 * vehicle gets them without further work. Three meshes per truck at most: parts on the body and lamp glass, and one skinned
 * mesh for what moves with the suspension. They borrow the materials of the truck, so mud and X-ray work on them as well.
 */

const BLACK: Look = { color: 0x15171a, rough: 0.5, metal: 0.35, dirt: 0.5 };
const RUBBER: Look = { color: 0x0e0f11, rough: 0.85, metal: 0, dirt: 0.6 };
const ALLOY: Look = { color: 0xb9bfc5, rough: 0.34, metal: 0.9, dirt: 0.5 };
const STEEL: Look = { color: 0x8a9198, rough: 0.36, metal: 0.9, dirt: 0.5 };
const CHROME: Look = { color: 0xe6eaee, rough: 0.12, metal: 1, dirt: 0.2 };
const ROPE: Look = { color: 0xf06a08, rough: 0.8, metal: 0, dirt: 0.3 };
const RED: Look = { color: 0xc4160f, rough: 0.35, metal: 0.15, dirt: 0.35 };
const ORANGE: Look = { color: 0xe8480c, rough: 0.35, metal: 0.25, dirt: 0.35 };
const GREEN: Look = { color: 0x3fae14, rough: 0.32, metal: 0.3, dirt: 0.35 };

const BLUE: Look = { color: 0x1257c8, rough: 0.35, metal: 0.25, dirt: 0.35 };
const GOLD: Look = { color: 0xd9a21c, rough: 0.28, metal: 0.75, dirt: 0.35 };
const YELLOW: Look = { color: 0xf2c200, rough: 0.32, metal: 0.25, dirt: 0.35 };
const OLIVE: Look = { color: 0x4d5a34, rough: 0.6, metal: 0.2, dirt: 0.5 };
const SMOKE: Look = { color: 0x3d5870, rough: 0.12, metal: 0.1, dirt: 0.2 };

type Range = [number, number];
interface PartSet { solid: THREE.BufferGeometry; moving: THREE.BufferGeometry; lens: THREE.BufferGeometry; at: Map<UpgradeId, [Range, Range, Range]> }

/** Outermost point of the body along an axis: `side` +1 / -1, (u, v) = the two other coordinates in the order x, y, z. */
type Feel = (axis: 0 | 1 | 2, side: 1 | -1, u: number, v: number, none: number) => number;

function feeler(meshes: THREE.Mesh[]): Feel {
  const soup = meshes.map((m) => ({ p: m.geometry.attributes.position.array as Float32Array, i: m.geometry.index!.array }));
  // Triangles sorted into 5 cm slices across, one set of slices per direction, made when first asked for
  const slices: Array<Map<number, number[]> | undefined> = [];
  const slice = (axis: 0 | 1 | 2): Map<number, number[]> => {
    const a = axis === 0 ? 1 : 0, m = new Map<number, number[]>();
    soup.forEach(({ p, i }, s) => {
      for (let k = 0; k < i.length; k += 3) {
        const x = p[i[k] * 3 + a], y = p[i[k + 1] * 3 + a], z = p[i[k + 2] * 3 + a], hi = Math.floor(Math.max(x, y, z) * 20);
        for (let c = Math.floor(Math.min(x, y, z) * 20); c <= hi; c++) { let l = m.get(c); if (!l) m.set(c, (l = [])); l.push(s, k); }
      }
    });
    return m;
  };
  return (axis, side, u, v, none) => {
    const a = axis === 0 ? 1 : 0, b = axis === 2 ? 1 : 2, near = (slices[axis] ??= slice(axis)).get(Math.floor(u * 20)) ?? [];
    let best = -Infinity;
    for (let n = 0; n < near.length; n += 2) {
      const { p, i } = soup[near[n]], k = near[n + 1], A = i[k] * 3, B = i[k + 1] * 3, C = i[k + 2] * 3;
      const u0 = p[A + a] - u, u1 = p[B + a] - u, u2 = p[C + a] - u, v0 = p[A + b] - v, v1 = p[B + b] - v, v2 = p[C + b] - v;
      const w0 = u1 * v2 - u2 * v1, w1 = u2 * v0 - u0 * v2, w2 = u0 * v1 - u1 * v0, s = w0 + w1 + w2;
      if (Math.abs(s) < 1e-12 || !((w0 >= 0 && w1 >= 0 && w2 >= 0) || (w0 <= 0 && w1 <= 0 && w2 <= 0))) continue;
      best = Math.max(best, (side * (w0 * p[A + axis] + w1 * p[B + axis] + w2 * p[C + axis])) / s);
    }
    return best === -Infinity ? none : best * side;
  };
}

/** Block letters from straight strokes, 1 high and about 0.7 wide, lying in the x-y plane. */
const FONT: Record<string, Array<[number, number, number, number]>> = {
  T: [[0, 1, 0.7, 1], [0.35, 0, 0.35, 1]],
  U: [[0, 0.1, 0, 1], [0, 0, 0.62, 0], [0.62, 0.1, 0.62, 1]],
  R: [[0, 0, 0, 1], [0, 1, 0.6, 1], [0.6, 0.95, 0.6, 0.52], [0, 0.47, 0.6, 0.47], [0.28, 0.45, 0.64, 0]],
  B: [[0, 0, 0, 1], [0, 1, 0.55, 1], [0, 0.5, 0.6, 0.5], [0, 0, 0.6, 0], [0.6, 0.94, 0.6, 0.56], [0.62, 0.44, 0.62, 0.06]],
  O: [[0, 0.04, 0, 0.96], [0.62, 0.04, 0.62, 0.96], [0, 1, 0.62, 1], [0, 0, 0.62, 0]]
};

function badge(k: Kit, s: Sink, w: number): void {
  const h = w * 0.2;
  k.to(s, { color: 0xa80f12, rough: 0.25, metal: 0.2, dirt: 0.2 }).box(w * 1.12, h * 1.7, 0.008, 0, 0, 0.002, 0.003);
  k.use(CHROME);
  for (const e of [-1, 1]) k.box(w * 1.12, h * 0.12, 0.012, 0, e * h * 0.8, 0.003, 0.002);
  const word = 'TURBO', step = (w * 0.98) / word.length, t = h * 0.21;
  [...word].forEach((c, n) => {
    for (const [x0, y0, x1, y1] of FONT[c]) {
      const q = (x: number, y: number): V2 => [-w * 0.49 + step * (n + 0.13) + x * step * 0.98 + (y - 0.5) * h * 0.14, (y - 0.5) * h * 0.86];
      const a = q(x0, y0), b = q(x1, y1), l = Math.hypot(b[0] - a[0], b[1] - a[1]) + t * 0.9;
      k.box(l, t, 0.010, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0.009, 0.0015, 0, 0, Math.atan2(b[1] - a[1], b[0] - a[0]));
    }
  });
}

/** Unit coil along Y between 0 and 1, or centred */
const coil = (k: Kit, r: number, wire: number, turns: number, y0: number): void =>
  k.tube(Array.from({ length: turns * 14 + 1 }, (_, j): V3 => { const t = j / (turns * 14), a = t * turns * Math.PI * 2; return [Math.cos(a) * r, y0 + t, Math.sin(a) * r]; }), wire, 6);

function build(id: VehicleId, feel: Feel): PartSet {
  const spec = VEHICLE_SPECS[id], T = truckShape(spec), cg = spec.cgHeight, Y = (h: number): number => h - cg;
  // The shape of the four-door is drawn from the dashboard, the axles come from the specification
  const zF = spec.wheelbase * (1 - spec.frontWeightBias), zR = -spec.wheelbase * spec.frontWeightBias, nose = zF + spec.frontOverhang, tail = zR - spec.rearOverhang;
  const hub = Y(spec.tireRadius), belly = Y(spec.groundClearance), beam = !!spec.frontSpringBase, coils = !!spec.rearCoils, Q = spec.wheelbase < 2.6 ? 0.7 : 1;
  const solid = new Sink({ color: true, prm: true }), lens = new Sink({}), moving = new Sink({ color: true, prm: true, bone: true });
  const k = new Kit([solid, moving, lens]), at: PartSet['at'] = new Map();
  const part = (u: UpgradeId, fn: () => void): void => {
    const a = [solid, moving, lens].map((s) => s.idx.length);
    fn();
    at.set(u, [solid, moving, lens].map((s, i): Range => [a[i], s.idx.length]) as [Range, Range, Range]);
  };
  const front = (x: number, y: number): number => feel(2, 1, x, y, nose - 0.2), roof = (x: number, z: number): number => feel(1, 1, x, z, Y(T.roofH)), under = (x: number, z: number): number => feel(1, -1, x, z, Y(T.sill));
  /** A flat thing on the side (sx = 1 left, -1 right) or, sx = 0, on the tail, turned into the panel under it */
  const stick = (sx: number, a: number, h: number, w: number, fn: () => void): void => {
    const y = Y(h), out = (d: number, e: number): number => (sx ? sx * feel(0, sx as 1 | -1, y + e, a - sx * d, sx * T.inner) : -feel(2, -1, a - d, y + e, tail));
    const l = out(-w / 2, 0), r = out(w / 2, 0), c = Math.max(out(0, 0), (l + r) / 2), up = out(0, 0.03), dn = out(0, -0.03), yaw = -Math.atan((r - l) / w), tilt = -Math.atan((dn - up) / 0.06);
    if (sx) k.at(sx * (c + 0.002), y, a, fn, tilt, (sx * Math.PI) / 2 + yaw);
    else k.at(a, y, -c - 0.002, fn, tilt, Math.PI + yaw);
  };

  // --- Winch: where the physics hangs the rope, in front of the bumper ---
  const wy = belly + 0.28, wz = Math.max(...[-0.28, -0.12, 0, 0.12, 0.28].flatMap((x) => [-0.07, 0, 0.07].map((y) => front(x, wy + y)))) + 0.004;
  for (const two of [false, true]) part(two ? 'winch2' : 'winch', () => {
    k.to(solid, BLACK);
    k.box(0.62, 0.012, 0.165, 0, wy - 0.090, wz + 0.080, 0.004);
    k.box(0.66, 0.15, 0.012, 0, wy - 0.02, wz, 0.004);
    if (two) k.use(ALLOY);
    k.sym(() => k.tube([[0.325, wy - 0.10, wz - 0.02], [0.33, wy - 0.085, wz + 0.13], [0.33, wy - 0.01, wz + 0.175], [0.32, wy + 0.10, wz + 0.145], [0.27, wy + 0.225, wz + 0.05], [0, wy + 0.245, wz + 0.05]], 0.019, 10, { smooth: 18, cap: false }));
    k.at(0, wy, wz + 0.092, () => {
      // Motor, gearbox, tie bars, then the drum with its rope in layers
      k.use(BLACK).at(0.225, 0, 0, () => k.pillow(0.15, 0.158, 0.158, 0.03, 2));
      k.at(-0.215, 0, 0, () => k.pillow(0.135, 0.158, 0.158, 0.03, 2));
      if (two) {
        // A second motor on top, with its cable box
        k.use(ALLOY).cyl(0.052, 0.24, 0.06, 0.128, -0.012, 'x', 18);
        for (const x of [-0.03, 0.02, 0.07, 0.12]) k.cyl(0.058, 0.012, x, 0.128, -0.012, 'x', 18);
        k.use(BLACK).box(0.13, 0.085, 0.10, -0.16, 0.125, -0.012, 0.012);
      }
      k.use(two ? BLUE : RED);
      k.cyl(0.05, 0.012, 0.303, 0, 0, 'x', 18);
      k.cyl(0.05, 0.012, -0.286, 0, 0, 'x', 18);
      k.box(0.10, 0.014, 0.11, 0.225, 0.078, 0, 0.004);
      k.box(0.09, 0.014, 0.11, -0.215, 0.078, 0, 0.004);
      k.use(STEEL);
      for (const y of [-0.066, 0.066]) k.cyl(0.010, 0.32, 0, y, -0.052, 'x', 8);
      for (const x of [-0.143, 0.146]) k.cyl(0.074, 0.010, x, 0, 0, 'x', 22);
      k.use(two ? BLUE : ROPE).at(-0.138, 0, 0, () => {
        const n = 13, w = 0.278 / n, prof: V2[] = [];
        for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) { const a = ((j + 0.5) / 4) * Math.PI; prof.push([0.052 + Math.sin(a) * 0.012, (i + 0.5 - Math.cos(a) * 0.5) * w]); }
        k.lathe(prof.reverse(), 22);
      }, 0, Math.PI / 2);
    });
    // Fairlead, rope and hook
    const fz = wz + 0.205;
    k.use(ALLOY);
    for (const e of [-1, 1]) { k.box(0.27, 0.026, 0.028, 0, wy + e * 0.034 - 0.005, fz, 0.012); k.box(0.055, 0.094, 0.028, e * 0.108, wy - 0.005, fz, 0.012); }
    k.use(STEEL);
    for (const e of [-1, 1]) k.cyl(0.011, 0.012, e * 0.108, wy - 0.005, fz + 0.016, 'z', 6);
    k.use(two ? BLUE : ROPE).tube([[0.02, wy + 0.045, wz + 0.11], [0.01, wy + 0.006, fz - 0.03], [0, wy - 0.005, fz + 0.02], [0, wy - 0.018, fz + 0.045]], 0.0105, 8, { smooth: 10 });
    k.use(RED).tube([[0, wy - 0.015, fz + 0.038], [0, wy - 0.055, fz + 0.045], [0.030, wy - 0.085, fz + 0.045], [0.034, wy - 0.125, fz + 0.045], [0, wy - 0.150, fz + 0.045], [-0.032, wy - 0.128, fz + 0.045], [-0.028, wy - 0.10, fz + 0.045]], 0.0115, 8, { smooth: 22 });
    k.cyl(0.024, 0.026, 0, wy - 0.030, fz + 0.045, 'z', 14);
  });

  // --- Skid plate: hangs in front of and under the lower lip of the nose ---
  for (const two of [false, true]) part(two ? 'skid2' : 'skid', () => {
    const yT = wy - 0.105, xs = [0, 0.18, 0.32], lip = Math.max(...xs.flatMap((x) => [0, -0.04, -0.08, -0.12].map((y) => front(x, yT + y)))) + 0.014;
    const zE = beam ? zF + 0.21 : zF - 0.42, yE = Math.min(belly - 0.012, beam ? belly + 0.02 : hub - 0.145), zM = lip - 0.17;
    let yM = Math.min(yT - 0.11, ...xs.map((x) => under(x, zM) - 0.012), ...xs.map((x) => under(x, zM + 0.06) - 0.012));
    yM = Math.max(yM, yE + 0.02);
    const run: V2[] = [[lip - 0.004, yT], [lip, yT - 0.035], [lerp(lip, zM, 0.35), lerp(yT, yM, 0.62)], [zM, yM], [lerp(zM, zE, 0.5), lerp(yM, yE, 0.62)], [zE, yE]];
    const line = new THREE.CatmullRomCurve3(run.map(([z, y]) => new THREE.Vector3(0, y, z)), false, 'centripetal'), p = new THREE.Vector3(), half = (v: number): number => lerp(0.48, 0.33, smooth(0.15, 0.9, v)) - 0.05 * smooth(0.12, 0, v);
    const face = (off: number) => (u: number, v: number, o: V3): void => { line.getPoint(v, p); const x = lerp(-1, 1, u), e = Math.max(0, Math.abs(x) - 0.86) / 0.14; o[0] = x * half(v) * (two ? 1.14 : 1); o[1] = p.y + off + 0.028 * e * e; o[2] = p.z - 0.012 * e * e; };
    k.to(solid, two ? RED : ALLOY).patch(14, 14, face(0), [0, -1, 0.6]);
    k.use(BLACK).patch(6, 6, face(0.008), [0, 1, -0.6]);
    // Ribs pressed into it, drain slots, bolts
    const on = (x: number, v: number): V3 => { line.getPoint(v, p); return [x, p.y, p.z]; };
    k.use(STEEL);
    for (const x of [-0.17, 0, 0.17]) k.tube([0.16, 0.3, 0.45, 0.6, 0.78].map((v) => on(x, v)), 0.013, 6, { smooth: 14 });
    k.use(RUBBER);
    for (const v of [0.34, 0.40]) for (const x of [-0.25, -0.085, 0.085, 0.25]) { const q = on(x, v), r = on(x, v + 0.02); k.box(0.085, 0.006, 0.020, q[0], q[1], q[2], 0.002, Math.atan2(q[1] - r[1], q[2] - r[2]) * -1); }
    k.use(CHROME);
    for (const x of [-0.36, 0.36]) for (const v of [0.07, 0.3]) { const q = on(x * (v < 0.1 ? 1 : 0.95), v); k.cyl(0.014, 0.012, q[0], q[1] + (v < 0.1 ? 0 : -0.004), q[2] + 0.004, v < 0.1 ? 'z' : 'y', 6); }
    if (two) {
      // Second plate from the axle back to the gearbox, on two rails
      const z0 = zF - 0.36, L = 0.95;
      k.use(RED).box(0.74, 0.012, L, 0, belly - 0.016, z0 - L / 2, 0.005);
      k.use(STEEL);
      for (const x of [-0.26, 0, 0.26]) k.box(0.03, 0.014, L * 0.9, x, belly - 0.028, z0 - L / 2, 0.005);
      k.use(BLACK);
      for (const x of [-0.34, 0.34]) k.box(0.05, 0.06, L, x, belly + 0.014, z0 - L / 2, 0.008);
    }
  });

  // --- Lamps on the front edge of the roof ---
  for (const two of [false, true]) part(two ? 'lamps2' : 'lamps', () => {
    const z = T.zA(T.hr) - 0.13, half = Math.min(0.5, T.inner * 0.58), y0 = Math.max(roof(0, z), roof(half, z), roof(half * 0.5, z)), y = y0 + 0.118, r = 0.079, n = 5;
    k.to(solid, BLACK).tube([[-half - 0.06, y0 + 0.032, z - 0.02], [half + 0.06, y0 + 0.032, z - 0.02]], 0.017, 10);
    k.sym(() => {
      for (const x of [half + 0.01]) { const f = roof(x, z - 0.02); k.use(BLACK).box(0.05, y0 + 0.04 - f, 0.075, x, (y0 + 0.04 + f) / 2, z - 0.02, 0.008); k.use(RUBBER).box(0.07, 0.014, 0.10, x, f + 0.006, z - 0.02, 0.005); }
    });
    if (two) {
      // One long bar: ribs behind, a row of cells in front
      const W = half * 2 + 0.10, n2 = Math.round(W / 0.075);
      k.to(solid, BLACK).box(W, 0.085, 0.075, 0, y - 0.03, z, 0.012);
      for (let i = 0; i <= n2; i++) k.box(0.008, 0.095, 0.05, lerp(-W / 2, W / 2, i / n2), y - 0.03, z - 0.045, 0.003);
      k.to(lens).box(W - 0.03, 0.056, 0.006, 0, y - 0.03, z + 0.039, 0.002);
      k.to(solid, BLACK).box(W - 0.02, 0.006, 0.006, 0, y - 0.03, z + 0.043, 0.002);
      for (let i = 1; i < n2; i++) k.box(0.006, 0.058, 0.006, lerp(-W / 2, W / 2, i / n2), y - 0.03, z + 0.043, 0.002);
      return;
    }
    for (let i = 0; i < n; i++) {
      const x = lerp(-half, half, i / (n - 1)) * (2 * half < 0.88 ? 1.02 : 1);
      k.at(x, y, z, () => {
        k.to(solid, BLACK).lathe([[r * 0.35, -0.075], [r * 0.80, -0.045], [r, -0.004], [r * 1.03, 0.022], [r * 1.03, 0.022], [r * 0.93, 0.030], [r * 0.93, 0.030], [r * 0.90, 0.012]].reverse() as V2[], 20);
        k.lathe([[0, -0.075], [r * 0.35, -0.075]].reverse() as V2[], 12);
        k.use(CHROME).lathe([[r * 0.85, 0.026], [r * 0.90, 0.031], [r * 0.95, 0.026]], 20);
        k.box(0.026, 0.05, 0.03, 0, -r - 0.012, -0.012, 0.005);
        k.to(lens).lathe([[0, 0.031], [r * 0.45, 0.029], [r * 0.9, 0.018]], 20);
        // Guard across the glass
        k.to(solid, BLACK).box(r * 1.8, 0.007, 0.006, 0, 0, 0.034, 0.002);
        k.box(0.007, r * 1.8, 0.006, 0, 0, 0.034, 0.002);
      });
    }
  });

  // --- Snorkel up the right pillar ---
  for (const two of [false, true]) part(two ? 'snorkel2' : 'snorkel', () => {
    const z0 = T.doorFront + 0.16, x0 = -(id === 'rubicon' ? 0.765 : spec.width / 2 - 0.115), top = Y(spec.height);
    const pts: V3[] = [[x0 + 0.03, Y(0.98), z0 + 0.11], [x0 - 0.025, Y(1.08), z0 + 0.06], [x0 + 0.03, Y(1.22), z0 - 0.14], [x0 + 0.14, top - 0.24, z0 - 0.52], [x0 + 0.165, top - 0.02, z0 - 0.62]];
    const end = pts[4];
    k.to(solid, BLACK).tube(pts, 0.043, 12, { smooth: 26, sy: 1.1 });
    if (two) k.at(end[0], end[1] + 0.10, end[2], () => {
      // Cyclone: the dust stays in the see-through bowl under the cap
      k.cyl(0.050, 0.10, 0, -0.06, 0, 'y', 14);
      k.use(SMOKE).at(0, 0, 0, () => k.lathe([[0.100, 0.125], [0.100, 0.055], [0.092, 0.012], [0.050, 0]], 22), -Math.PI / 2);
      k.use(BLACK);
      for (let i = 0; i < 10; i++) k.box(0.007, 0.11, 0.007, Math.cos(i * 0.6283) * 0.101, 0.07, Math.sin(i * 0.6283) * 0.101, 0.002);
      k.at(0, 0, 0, () => k.lathe([[0, 0.195], [0.085, 0.185], [0.122, 0.145], [0.118, 0.125]], 22), -Math.PI / 2);
      k.use(RED).cyl(0.104, 0.012, 0, 0.122, 0, 'y', 22);
    });
    else k.at(end[0], end[1] + 0.09, end[2] + 0.015, () => { k.pillow(0.115, 0.17, 0.135, 0.03, 2); k.use(RUBBER); for (let i = -2; i <= 2; i++) k.box(0.088, 0.010, 0.008, 0, i * 0.026, 0.069, 0.002); });
    k.use(STEEL).at(pts[3][0], pts[3][1] - 0.02, pts[3][2] + 0.02, () => k.cyl(0.050, 0.018, 0, 0, 0, 'y', 16), -0.55);
    // Moulded foot on the wing
    k.use(BLACK).at(x0 + 0.005, Y(1.04), z0 + 0.10, () => k.pillow(0.055, 0.13, 0.23, 0.026, 2), 0.35);
  });

  // --- Long-range tank: one drum-ended alloy tank under each side ---
  for (const two of [false, true]) part(two ? 'tank2' : 'tank', () => {
    // It hangs under the sill, and under the step where there is one
    const gap = spec.wheelbase - 2 * spec.tireRadius, L = two ? Math.min(1.6, gap - 0.24) : Math.min(1.3, gap - 0.42), z = (zF + zR) / 2 - 0.02, w = 0.25, x = Math.min(spec.width / 2 - 0.03, T.inner + 0.08) - w / 2;
    const yTop = Math.min(Y(T.sill + 0.03), ...[-0.4, 0, 0.4].flatMap((f) => [-0.45, 0, 0.42].map((e) => under(x + e * w, z + f * L)))) - 0.006, h = Math.min(0.22, Math.max(0.15, yTop - belly + 0.055)) + (two ? 0.03 : 0), y = yTop - h / 2;
    k.sym(() => {
      k.to(solid, two ? OLIVE : ALLOY).at(x, y, z, () => k.pillow(w, h, L, 0.075, 4));
      k.use(STEEL);
      for (const f of [-0.30, 0.30]) {
        k.at(x, y, z + f * L, () => k.pillow(w + 0.014, h + 0.014, 0.045, 0.075, 4));
        k.use(ORANGE).box(0.012, 0.05, 0.052, x + w / 2 + 0.008, y, z + f * L, 0.003);
        k.use(BLACK).box(0.05, 0.10, 0.05, x - w * 0.2, y + h / 2 + 0.03, z + f * L, 0.006);
        k.use(STEEL);
      }
      // Pressed ribs, filler cap, warning label
      for (const f of [-0.12, 0, 0.12]) k.box(0.008, h * 0.62, 0.016, x + w / 2 + 0.001, y, z + f * L, 0.003);
      k.use(RED).cyl(0.036, 0.030, x + w * 0.30, y + h * 0.30, z + 0.42 * L, 'x', 16);
      k.box(0.006, 0.055, 0.11, x + w / 2 + 0.001, y, z - 0.42 * L, 0.002);
    });
  });

  // --- Turbo badges: left on the tailgate and on both front wings ---
  for (const two of [false, true]) part(two ? 'chip2' : 'chip', () => {
    const boxy = id === 'jimny' || id === 'rubicon', w = boxy ? 0.17 : 0.24;
    stick(0, boxy ? 0.50 : 0.54, id === 'rubicon' ? T.belt(0) - 0.29 : boxy ? T.belt(0) - 0.22 : T.railH - 0.15, w, () => badge(k, solid, w));
    const z = T.doorFront + (id === 'rubicon' ? -0.32 : boxy ? 0.10 : 0.12), h = T.shoulder(z) - (boxy ? 0.05 : 0.085); // the wing of the four-door is full of badges
    for (const s of [1, -1]) stick(s, z, h, 0.17, () => badge(k, solid, 0.17));
    if (two) {
      // Air scoop on the bonnet, lying on its slope
      const zc = lerp(T.doorFront, nose, 0.55), w2 = id === 'rubicon' || id === 'jimny' ? 0.38 : 0.44, top = (x: number, e: number): number => roof(x, zc + e);
      const yc = Math.max(top(0, 0), top(w2 * 0.3, 0)), tilt = Math.atan((top(0, -0.16) - top(0, 0.16)) / 0.32);
      k.at(0, yc, zc, () => {
        k.to(solid, BLACK).at(0, -0.008, 0, () => k.pillow(w2, 0.145, 0.46, 0.036, 3));
        k.use(RUBBER).box(w2 * 0.80, 0.040, 0.02, 0, 0.034, 0.224, 0.006);
        k.use(RED).box(w2 * 0.86, 0.008, 0.012, 0, 0.060, 0.226, 0.003);
        k.use(ALLOY);
        for (let i = -2; i <= 2; i++) k.box(0.008, 0.040, 0.012, i * w2 * 0.15, 0.034, 0.232, 0.002);
      }, tilt);
    }
  });

  // --- What moves with the axles; bone numbers as in truckChassis ---
  k.plainRounds = true;
  k.to(moving);
  for (const two of [false, true]) part(two ? 'springs2' : 'springs', () => {
    for (const b of [18, 23]) {
      if (coils) { k.onBone(b, () => { k.use(two ? BLUE : RED); coil(k, two ? 0.070 : 0.066, two ? 0.0195 : 0.0155, 5, 0); }); continue; }
      for (const [bone, dir] of [[b, -1], [b + 1, 1]]) k.onBone(bone, () => {
        k.use(two ? BLUE : RED);
        (two ? [1, 0.94, 0.86, 0.76, 0.64, 0.52, 0.38] : [1, 0.86, 0.70, 0.54, 0.38]).forEach((l, i) => k.box(0.076, l, 0.0145, 0, 1 - l / 2, dir * (0.001 + i * 0.0165), 0.003));
        k.use(two ? GOLD : BLACK);
        for (const y of [0.36, 0.62]) k.box(0.086, 0.032, two ? 0.094 : 0.062, 0, y, dir * (two ? 0.036 : 0.022), 0.004);
      });
    }
  });
  for (const two of [false, true]) part(two ? 'shafts2' : 'shafts', () => {
    const cover = (): void => {
      k.use(two ? BLUE : ORANGE).lathe([[0, 0.062], [0.066, 0.056], [0.104, 0.034], [0.116, 0.012], [0.140, 0.012], [0.140, 0.012], [0.140, -0.012]], 24);
      for (let i = -2; i <= 2; i++) k.box(0.012, 0.17 - Math.abs(i) * 0.022, 0.05, i * 0.036, 0, 0.038, 0.003);
      k.use(two ? GOLD : CHROME);
      for (let i = 0; i < 10; i++) k.cyl(0.0085, 0.012, Math.cos(i * 0.6283) * 0.128, Math.sin(i * 0.6283) * 0.128, 0.017, 'z', 6);
    };
    const sleeve = (from: number, to: number): void => {
      k.use(two ? BLUE : ORANGE).cyl(0.056, to - from, (from + to) / 2, 0, 0, 'x', 18);
      k.use(STEEL);
      for (const x of [from + 0.02, to - 0.02]) k.cyl(0.064, 0.022, x, 0, 0, 'x', 18);
    };
    k.onBone(17, () => {
      k.at(0, 0, -0.142, () => cover(), 0, Math.PI);
      const e = spec.trackRear * 0.44 - 0.02;
      k.sym(() => sleeve(0.15, e));
      // Truss over the axle tube
      k.use(two ? BLUE : ORANGE).tube([[-e * 0.72, 0.045, 0.03], [-0.17, 0.145, 0.03], [0.17, 0.145, 0.03], [e * 0.72, 0.045, 0.03]], 0.014, 8);
    });
    if (beam) k.onBone(29, () => {
      const e = spec.trackFront * 0.5 - 0.26, X = BEAM.diffX;
      k.at(X, 0, 0.126, () => cover());
      sleeve(X + 0.14, e); sleeve(-e, X - 0.14);
    });
    else for (const b of [8, 16]) k.onBone(b, () => {
      k.use(two ? BLUE : ORANGE).tube([[0, 0.24, 0], [0, 0.76, 0]], 0.029, 14);
      k.use(STEEL);
      for (const y of [0.05, 0.95]) k.cyl(0.056, 0.05, 0, y, 0, 'y', 16);
    });
  });
  for (const two of [false, true]) part(two ? 'lift2' : 'lift', () => {
    const frameY = belly + 0.13, t = two ? 0.09 : 0.05;
    const shock = (body: number, len: number, r: number, side: number): void => k.onBone(body, () => {
      k.use(two ? YELLOW : GREEN).cyl(r, len, 0, len / 2 + 0.01, 0, 'y', 16);
      k.use(ALLOY);
      for (const y of [0.02, len]) k.cyl(r * 1.16, 0.022, 0, y, 0, 'y', 16);
      // Reservoir beside the damper
      k.use(two ? RED : ALLOY).cyl(two ? 0.028 : 0.023, len * 0.62, side * (r + 0.030), len * 0.45, 0, 'y', 12);
      k.use(BLACK);
      for (const y of [0.24, 0.66]) k.box(0.085, 0.016, 0.054, side * (r * 0.5 + 0.014), len * y, 0, 0.004);
    });
    ([1, -1] as const).forEach((s, i) => {
      const b = 1 + i * 8;
      k.onBone(b + 3, () => { k.use(two ? YELLOW : GREEN); coil(k, beam ? 0.064 : 0.061, 0.0135, beam ? 7 : 6, -0.5); });
      if (beam) shock(b + 4, 0.33, 0.036, -s);
      shock([21, 26][i], 0.25, 0.036, -s);
      k.onBone(0, () => {
        // Spacers: above the front struts, over the rear coils, under the body mounts
        k.use(two ? YELLOW : GREEN);
        k.cyl(0.082, t, s * (beam ? BEAM.coilX : 0.45), hub + (beam ? 0.330 : 0.355) + 0.025 - t / 2, zF, 'y', 20);
        if (coils) k.cyl(0.082, t, s * BEAM.rearCoilX, frameY + 0.210 - t / 2, zR, 'y', 20);
        for (const z of [0.55, -0.35, -1.0]) k.cyl(0.046, 0.056, s * 0.58, frameY + 0.085, z * Q, 'y', 14);
      });
      if (!coils) k.onBone(17, () => { k.use(two ? YELLOW : GREEN).box(0.108, 0.062, 0.156, s * 0.55, 0.050, 0, 0.008); });
    });
  });
  return { solid: solid.toGeometry(), moving: moving.toGeometry(), lens: lens.toGeometry(), at };
}

const sets = new Map<VehicleId, PartSet>();
const cuts = new Map<string, THREE.BufferGeometry | null>();

/** The triangles of the owned parts, sharing the buffers of all parts */
function cut(id: VehicleId, which: 0 | 1 | 2, own: ReadonlySet<UpgradeId>): THREE.BufferGeometry | null {
  const s = sets.get(id)!, all = [s.solid, s.moving, s.lens][which];
  const names = [...s.at].filter(([u, r]) => own.has(u) && !own.has(`${u}2` as UpgradeId) && r[which][1] > r[which][0]).map(([u]) => u), key = `${id}${which}${names.join()}`;
  let g = cuts.get(key);
  if (g !== undefined) return g;
  if (!names.length) g = null;
  else {
    const ranges = names.map((u) => s.at.get(u)![which]), idx = new (all.index!.array.constructor as Uint32ArrayConstructor)(ranges.reduce((n, r) => n + r[1] - r[0], 0));
    let o = 0;
    for (const [a, b] of ranges) { idx.set(all.index!.array.subarray(a, b) as Uint32Array, o); o += b - a; }
    g = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(all.attributes)) g.setAttribute(name, a);
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.boundingSphere = all.boundingSphere;
    g.userData.shared = true;
  }
  cuts.set(key, g);
  return g;
}

/** Parts that are meshes on the body; the tyres are another matter. */
export class TruckParts {
  private readonly meshes: Array<THREE.Mesh | null> = [null, null, null];
  private readonly tyres: Array<{ mesh: THREE.Mesh; road: THREE.BufferGeometry }> = [];
  constructor(private readonly body: THREE.Group, private readonly id: VehicleId, wheels: readonly THREE.Object3D[] = []) {
    // The rubber is the mesh with a shadow of its own, see deformableTire
    for (const w of wheels) { const mesh = w.children.find((o) => (o as THREE.Mesh).customDepthMaterial) as THREE.Mesh | undefined; if (mesh) this.tyres.push({ mesh, road: mesh.geometry }); }
  }

  set(own: ReadonlySet<UpgradeId>): void {
    for (const t of this.tyres) t.mesh.geometry = own.has('mudTires') ? mudTyre(this.id) : own.has('atTires') ? mudTyre(this.id, true) : t.road;
    const kids = this.body.children as THREE.Mesh[], mech = kids.find((m) => (m as THREE.SkinnedMesh).isSkinnedMesh) as THREE.SkinnedMesh | undefined;
    if (!mech) return;
    if (!sets.has(this.id)) {
      if (![...own].some((u) => u !== 'mudTires' && u !== 'atTires')) return;
      sets.set(this.id, build(this.id, feeler(kids.filter((m) => m.isMesh && (m.renderOrder === -10 || m.renderOrder === -9)))));
    }
    for (const i of [0, 1, 2] as const) {
      const g = cut(this.id, i, own);
      let m = this.meshes[i];
      if (g && !m) {
        if (i === 1) {
          const s = new THREE.SkinnedMesh(g, mech.material);
          s.bind(mech.skeleton, mech.bindMatrix);
          s.boundingSphere = mech.boundingSphere;
          m = s;
        } else {
          m = new THREE.Mesh(g, i === 0 ? kids.find((o) => o.isMesh && o.renderOrder === -9)!.material : lampMaterial(this.body));
          m.castShadow = i === 0;
        }
        m.receiveShadow = i < 2;
        m.renderOrder = -8;
        m.name = 'Parts';
        this.meshes[i] = m;
        this.body.add(m);
      }
      if (!m) continue;
      m.visible = !!g;
      if (g) m.geometry = g;
    }
  }
}

/** The glass of the truck's own light bar: it glows with the lights */
function lampMaterial(body: THREE.Group): THREE.Material {
  const glow = (body.children as THREE.Mesh[]).filter((m) => m.isMesh && m.name !== 'Parts').map((m) => m.material as THREE.MeshStandardMaterial).filter((m) => m.emissive && m.emissive.getHex() > 0);
  return glow[1] ?? glow[0];
}

const treads = new Map<string, THREE.BufferGeometry>();

/**
 * Mud terrain tyre: deep open tread with separate blocks and claws over the shoulder. It takes the place of the road tyre in the same mesh, so
 * the shader that flattens the tyre, its mud and its shadow go on working. No point lies outside the original radius.
 * The all-terrain tyre is made the same way: half as deep, more and tighter blocks, small claws only.
 * X = axle, seen along the tyre from +X: tread v 0.5, see the textures in deformableTire.
 */
export function mudTyre(id: VehicleId, allTerrain = false): THREE.BufferGeometry {
  const key = `${id}${allTerrain}`, hit = treads.get(key), AT = allTerrain ? 0.5 : 1;
  if (hit) return hit;
  const { tireRadius: R, tireWidth, rimRadius: rim } = VEHICLE_SPECS[id], H = (tireWidth / 2) * 1.04, wall = R - rim;
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const put = (x: number, r: number, a: number, nx: number, nr: number, na: number, u: number, v: number): number => {
    const s = Math.sin(a), c = Math.cos(a), l = Math.hypot(nx, nr, na) || 1;
    pos.push(x, s * r, c * r);
    nor.push(nx / l, (s * nr + c * na) / l, (c * nr - s * na) / l);
    uv.push(u, v);
    return pos.length / 3 - 1;
  };
  // Carcass from the +X bead over the bare tread to the other bead; [texture v, radius, x]
  const half: Array<[number, number, number]> = [
    [0, rim - 0.045 * wall, 0.78], [0.0526, rim + 0.005 * wall, 0.87], [0.105, rim + 0.2 * wall, 0.99], [0.158, rim + 0.44 * wall, 1.055], [0.20, rim + 0.66 * wall, 1.04],
    [0.20, rim + 0.66 * wall, 1.04], [0.5, R - 0.052 * AT, 0.96], [0.5, R - 0.034 * AT, 0.84], [0.5, R - 0.027 * AT, 0.45], [0.5, R - 0.026 * AT, 0]
  ];
  const ring = [...half, ...half.slice(0, -1).reverse().map(([v, r, x]): [number, number, number] => [1 - v, r, -x])], n = ring.length, seg = 88;
  for (let i = 0; i <= seg; i++) {
    const t = i / seg, a = t * Math.PI * 2;
    for (let j = 0; j < n; j++) {
      const near = (d: number): [number, number, number] => { let q = j + d; while (ring[q] && ring[q][1] === ring[j][1] && ring[q][2] === ring[j][2]) q += d; return ring[q] ?? ring[j]; };
      const p = near(-1), q = near(1), [v, r, x] = ring[j];
      // Both halves of the wall show the size; the other legend names a road tyre
      put(x * H, r, a, q[1] - p[1], (p[2] - q[2]) * H, 0, v > 0.2 && v < 0.8 ? t : (v < 0.5 ? 0.5 : 0) + (t % 0.5), v);
      if (i < seg && j < n - 1 && !(ring[j][1] === ring[j + 1][1] && ring[j][2] === ring[j + 1][2])) { const o = i * n + j; idx.push(o, o + n, o + 1, o + 1, o + n, o + n + 1); }
    }
  }
  // Blocks: stations across the tyre with [x / H, top radius, foot radius, half length, shift along the tread, x / H of the foot].
  // Every foot lies inside the carcass: a block that stands off it is hollow and shows what is behind the tyre
  type Station = [number, number, number, number, number, number?];
  const block = (a0: number, st: Station[], v: number): void => {
    const u = (Math.floor((a0 / (Math.PI * 2)) * 24) + 0.55) / 24, quad = (q: Array<[number, number, number]>, nx: number, nr: number, na: number): void => {
      const o = q.map(([x, r, a], i) => put(x, r, a, nx, nr, na, u + (i & 1) * 0.004, v + (i >> 1) * 0.004));
      // Wind towards the normal
      const P = (i: number): THREE.Vector3 => new THREE.Vector3().fromArray(pos, o[i] * 3), f = P(1).sub(P(0)).cross(P(2).sub(P(0)));
      if (f.dot(new THREE.Vector3().fromArray(nor, o[0] * 3)) > 0) idx.push(o[0], o[1], o[2], o[0], o[2], o[3]); else idx.push(o[0], o[2], o[1], o[0], o[3], o[2]);
    };
    // Outward is the same side all the way, also where the claw bends back in down the wall
    const sg = Math.sign(st[1][0] - st[0][0]);
    for (let j = 0; j < st.length; j++) {
      const [x, top, foot, h, s, f = x] = st[j], c = a0 + s / R, X = x * H, F = f * H;
      if (j < st.length - 1) {
        const [x1, top1, foot1, h1, s1, f1 = x1] = st[j + 1], c1 = a0 + s1 / R, X1 = x1 * H, F1 = f1 * H, dx = X1 - X, dr = top1 - top, g = 0.004;
        quad([[X, top, c - h / R], [X, top, c + h / R], [X1, top1, c1 + h1 / R], [X1, top1, c1 - h1 / R]], -dr * sg, dx * sg, 0);
        for (const e of [-1, 1]) quad([[X, top, c + (e * h) / R], [X1, top1, c1 + (e * h1) / R], [F1, foot1, c1 + (e * (h1 + g)) / R], [F, foot, c + (e * (h + g)) / R]], 0, 0.25, e);
      }
      if (j === 0 || j === st.length - 1) {
        const o = j ? sg : -sg, claw = F !== X, E = claw ? F : X + o * 0.003;
        quad([[X, top, c - h / R], [X, top, c + h / R], [E, foot, c + h / R], [E, foot, c - h / R]], claw ? 0 : o, claw ? -1 : 0.2, 0);
      }
    }
  };
  const count = Math.round((Math.PI * 2 * R) / (allTerrain ? 0.092 : 0.148) / 2) * 2, step = (Math.PI * 2) / count, L = step * R;
  for (let i = 0; i < count; i++) {
    const long = i % 2 === 0, down = long ? 0.46 : 0.64;
    // On a low wall the claw would fold back over itself: its end always goes below the shoulder
    const low = Math.min(rim + wall * (down + 0.08), R - 0.068), tip = Math.min(rim + wall * down, R - 0.082);
    for (const e of [1, -1]) {
      const a = (i + (e > 0 ? 0 : 0.5)) * step, h = L * (allTerrain ? 0.36 : 0.27), foot = R - 0.036 * AT;
      if (allTerrain) {
        const end = Math.min(rim + wall * (long ? 0.62 : 0.72), R - 0.052);
        block(a, [[e * 0.56, R - 0.0005, foot, h * 0.9, 0.008 * e], [e * 0.78, R - 0.002, foot - 0.002, h, 0], [e * 0.95, R - 0.006, R - 0.028, h, 0, e * 0.88], [e * 1.045, R - 0.020, R - 0.040, h * 0.96, 0, e * 0.92], [e * 1.085, R - 0.036, R - 0.046, h * 0.8, 0, e * 0.94], [e * 1.075, end, end - 0.004, h * 0.6, 0, e * 0.96]], e > 0 ? 0.42 : 0.575);
        block(a + step * 0.5, [[e * 0.50, R - 0.0005, foot + 0.003, h * 0.8, -0.010 * e], [e * 0.29, R, foot + 0.003, h, 0.002 * e]], e > 0 ? 0.464 : 0.581);
        if (e > 0) block(a + step * 0.1, [[0.23, R, foot + 0.003, h * 0.9, 0.012], [0, R, foot + 0.003, h, 0], [-0.23, R, foot + 0.003, h * 0.9, -0.012]], 0.5);
        continue;
      }
      block(a, [[e * 0.47, R - 0.0005, foot + 0.004, h * 0.86, 0.012 * e], [e * 0.74, R - 0.002, foot, h, 0.004 * e], [e * 0.96, R - 0.006, R - 0.050, h, 0, e * 0.90], [e * 1.10, R - 0.022, R - 0.060, h * 0.97, 0, e * 0.92], [e * 1.17, R - 0.050, R - 0.072, h * 0.86, 0, e * 0.94], [e * 1.165, low, low - 0.004, h * 0.62, 0, e * 0.92], [e * 1.07, tip, tip - 0.004, h * 0.42, 0, e * 0.98]], e > 0 ? 0.42 : 0.575);
      // Middle blocks lie across each other like the teeth of a zip
      block(a + step * 0.5, [[e * 0.40, R - 0.0005, foot + 0.005, h * 0.66, -0.016 * e], [e * 0.20, R, foot + 0.006, h * 0.88, -0.002 * e], [e * -0.03, R, foot + 0.006, h * 0.62, 0.014 * e]], e > 0 ? 0.464 : 0.581);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  g.boundingSphere!.radius += 0.1;
  g.userData.shared = true;
  treads.set(key, g);
  return g;
}
