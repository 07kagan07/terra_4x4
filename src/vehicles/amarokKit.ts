import * as THREE from 'three';
import { clamp, curve, Kit, lerp, rounded, smooth, type Look, type Surface, type V2, type V3 } from './panelMesher';
import { archBand, CHROME, lettering, PLASTIC, PLASTIC_DARK, pointOn, RUBBER, SATIN, type BodySinks } from './truckBody';
import type { TruckShape } from './truckShape';

/** The Amarok as a touring truck: black flares, bonnet scoop, two roof platforms, sheet-steel sports bar and steel bumpers. */
export const STEEL: Look = { color: 0x121417, rough: 0.5, metal: 0.35, dirt: 0.6 };
const SCOOP: Look = { color: 0x15171a, rough: 0.42, metal: 0.1, dirt: 0.5 };
const COVER: Look = { color: 0x0b0c0d, rough: 0.88, metal: 0, dirt: 0.4 };
const WHITE: Look = { color: 0xd9dcdf, rough: 0.45, metal: 0.2, dirt: 0.2 };
const SCREW: Look = { color: 0x5a6067, rough: 0.35, metal: 1, dirt: 0.4 };
const FLARE: Look = { color: 0x111316, rough: 0.40, metal: 0.05, dirt: 0.7 };
const BUTTON: Look = { color: 0xd3d8dd, rough: 0.2, metal: 1, dirt: 0.15 };
const MAKER = 'AQM4WD';

/** Wheels with a low offset: how much further out they sit than the hubs, so that the tyres just pass the flares (front, rear) */
export const WHEEL_OUT = [0.070, 0.060] as const;

/** Cut sheet metal, to be seen from both sides */
function sheet(k: Kit, f: Surface, outline: V2[], holes: V2[][], out: V3): void {
  for (const s of [1, -1]) k.panel(f, outline, { holes, du: 0.3, dv: 0.3, r: 0.002, depth: 0.004, off: 0.004, step: 0.3, seg: 1, out: [out[0] * s, out[1] * s, out[2] * s] });
}
const slot = (u: number, v: number, w: number, h: number, lean = 0): V2[] => [[u - w / 2 - lean, v - h / 2], [u + w / 2 - lean, v - h / 2], [u + w / 2 + lean, v + h / 2], [u - w / 2 + lean, v + h / 2]];

export function amarokFlares(k: Kit, S: BodySinks, T: TruckShape): void {
  const D = curve([[0, 0.112], [0.12, 0.106], [0.30, 0.080], [0.50, 0.048], [0.68, 0.014], [0.80, -0.003], [0.90, -0.007], [1, -0.002]]);
  const O = curve([[0, -0.006], [0.12, 0.016], [0.30, 0.037], [0.50, 0.053], [0.68, 0.060], [0.80, 0.055], [0.90, 0.042], [1, 0.010]]);
  const vs = [0, 0.06, 0.13, 0.22, 0.34, 0.48, 0.6, 0.69, 0.77, 0.84, 0.91, 1];
  for (const zc of [T.zF, T.zR]) {
    const front = zc > 0;
    k.to(S.parts, FLARE);
    const f = archBand(k, T, S.parts, T.arch(zc, 0, front ? 0.50 : T.sill + 0.02, 30, front ? T.sill : 0.57), D, O, vs, (z, h, v) => {
      const x = pointOn(T.side, z, Math.min(h, 0.93))[0];
      return lerp(x, pointOn(T.side, z, h)[0], smooth(0.45, 0.05, v));
    });
    for (let i = 0; i < 8; i++) pocketScrew(k, S, f, 0.065 + (i / 7) * 0.87, 0.45);
  }
}

/** Allen screw in its moulded pocket, lying on the flare `f` at (u, v) */
function pocketScrew(k: Kit, S: BodySinks, f: Surface, u: number, v: number): void {
  const at = (a: number, b: number): THREE.Vector3 => new THREE.Vector3(...pointOn(f, a, b)), e = 0.012;
  const du = at(u + e, v).sub(at(u - e, v)).divideScalar(2 * e), dv = at(u, v + e).sub(at(u, v - e)).divideScalar(2 * e), lu = du.length(), lv = dv.length();
  /** The flare in metres round the pocket: along the arch, and from the body outwards */
  const g: Surface = (p, q, o) => f(u + p / lu, v + q / lv, o);
  const ring = (w: number, h: number, r: number): V2[] => rounded([[-w, -h, r], [w, -h, r], [w, h, r], [-w, h, r]], 4);
  const out: V3 = [1, 0, 0], open = k.occ;
  k.to(S.parts, FLARE).panel(g, ring(0.0215, 0.0310, 0.010), { holes: [ring(0.0150, 0.0245, 0.007)], du: 0.02, dv: 0.02, off: 0.0050, r: 0.0035, depth: 0.006, seg: 2, out });
  k.occ = 0.45;
  k.use(PLASTIC_DARK).panel(g, ring(0.0160, 0.0255, 0.007), { du: 0.02, dv: 0.02, off: 0.0010, r: 0, depth: 0, out });
  k.occ = open;
  const y = dv.clone().normalize(), n = du.clone().cross(y).normalize();
  if (n.x < 0) n.negate();
  const c = new THREE.Vector3(...pointOn(g, 0, 0.006)).addScaledVector(n, 0.0012), m = new THREE.Matrix4().makeBasis(y.clone().cross(n), y, n).setPosition(c);
  k.push(m, () => {
    k.use(BUTTON).lathe([[0.0045, 0.0062], [0.0068, 0.0054], [0.0092, 0.0030], [0.0102, 0]], 16);
    k.use(PLASTIC_DARK).lathe([[0, 0.0040], [0.0045, 0.0040], [0.0046, 0.0060]], 6);
  });
}

export function amarokBonnet(k: Kit, S: BodySinks, T: TruckShape): void {
  const UP: V3 = [0, 1, 0], on = (x: number, z: number): number => pointOn(T.hood, x, z)[1];
  // Scoop: two humps that run out towards the grille, louvres in the hollow between them
  const zb = T.hoodRear(0) + 0.045, len = 0.80, half = (v: number): number => lerp(0.375, 0.285, v);
  const rise = (s: number, v: number): number => {
    const a = Math.abs(s), edge = smooth(1, 0.90, a) * smooth(0, 0.05, v) * smooth(1, 0.93, v);
    return 0.003 + edge * (0.010 + (0.034 * smooth(0.96, 0.78, a) * smooth(0.30, 0.44, a) + 0.012) * smooth(1.02, 0.35, v));
  };
  const top = (s: number, v: number): V3 => { const x = s * half(v), z = zb + v * len; return [x, on(x, z) + rise(s, v), z]; };
  k.to(S.parts, SCOOP).patch(48, 26, (u, v, o) => { const p = top(clamp(u, 0, 1) * 2 - 1, clamp(v, 0, 1)); o[0] = p[0]; o[1] = p[1]; o[2] = p[2]; }, UP);
  k.use(PLASTIC_DARK);
  for (let i = 0; i < 7; i++) { const p = top(0, 0.12 + i * 0.066); k.box(0.20, 0.007, 0.030, 0, p[1] + 0.008, p[2], 0.002, -0.42); }

  // Stone guard along the leading edge of the bonnet
  const w = T.wrap(), N = 40;
  const rail = (s: number, v: number): V3 => {
    const p = pointOn(w, s, 1.045), e = smooth(0.90, 0.80, Math.abs(s)), y = (d: number): number => on(clamp(p[0], -0.80, 0.80), p[2] - d);
    const c: V3[] = [[p[0], y(0.125) + 0.006, p[2] - 0.125], [p[0], y(0.09) + 0.010 + 0.022 * e, p[2] - 0.085], [p[0], y(0.05) + 0.016 + 0.026 * e, p[2] - 0.030], [p[0], 1.068 + 0.010 * e, p[2] + 0.012 + 0.010 * e], [p[0], 1.026, p[2] + 0.010 + 0.008 * e]];
    const t = clamp(v, 0, 1) * 4, i = Math.min(3, Math.floor(t));
    return [lerp(c[i][0], c[i + 1][0], t - i), lerp(c[i][1], c[i + 1][1], t - i), lerp(c[i][2], c[i + 1][2], t - i)];
  };
  k.to(S.parts, SCOOP).patch(N, 12, (u, v, o) => { const p = rail(lerp(-0.89, 0.89, u), v); o[0] = p[0]; o[1] = p[1]; o[2] = p[2]; }, [0, 0.7, 0.7]);
  k.use(SCREW);
  for (const s of [-0.62, 0, 0.62]) { const p = rail(s, 0.62); k.at(p[0], p[1] + 0.002, p[2], () => k.lathe([[0, 0.006], [0.008, 0.005], [0.011, 0]], 10), -0.7); }
}

/** Black tube under the bumper with a toothed skid plate, a second short one at each corner */
export function amarokNudgeBar(k: Kit, S: BodySinks, T: TruckShape): void {
  const w = T.wrap(() => 0.085), at = (s: number, h: number): V3 => pointOn(w, s, h);
  k.to(S.parts, STEEL);
  const p: V3[] = [];
  for (let i = 0; i <= 14; i++) { const s = lerp(-0.70, 0.70, i / 14), q = at(s, 0.45); p.push([q[0], 0.452, q[2]]); }
  const back = (q: V3, m: number): V3 => [q[0] + m * 0.03, q[1] - 0.03, q[2] - 0.13];
  k.tube([back(p[0], -1), ...p, back(p[14], 1)], 0.036, 14, { smooth: 40 });
  k.sym(() => { const a = at(0.60, 0.40), b = at(0.86, 0.40); k.tube([[a[0] - 0.04, 0.385, a[2] - 0.07], [a[0] + 0.04, 0.382, a[2] - 0.02], [b[0], 0.388, b[2] - 0.02], [b[0] + 0.02, 0.395, b[2] - 0.10]], 0.032, 12, { smooth: 18 }); });
  for (let i = -3; i <= 3; i++) { const q = at(i * 0.155, 0.45); k.box(0.085, 0.075, 0.016, q[0], 0.402, q[2] - 0.018, 0.004, 0.35); }
  k.box(1.02, 0.014, 0.16, 0, 0.372, at(0, 0.45)[2] - 0.11, 0.004, 0.10);
}

/** Flat platform of a roof rack: slotted sides, cross slats, the maker's name on the side that `face` looks to */
function platform(k: Kit, z0: number, z1: number, y: number, hw: number, face: 1 | -1): void {
  const h = 0.062, end = face > 0 ? z1 : z0, other = face > 0 ? z0 : z1, L = z1 - z0;
  k.use(STEEL);
  k.sym(() => {
    const n = Math.max(3, Math.round(L / 0.085)), holes = Array.from({ length: n - 1 }, (_, i) => slot(z0 + (i + 1) * (L / n), y + h / 2 + 0.004, 0.022, 0.030, 0.006));
    sheet(k, (u, v, o) => { o[0] = hw; o[1] = v; o[2] = u; }, [[z0, y], [z1, y], [z1, y + h], [z0, y + h]], holes, [1, 0, 0]);
    k.box(0.030, 0.012, L, hw - 0.012, y + 0.004, (z0 + z1) / 2, 0.003);
  });
  const ends: V2[][] = [];
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) ends.push(slot(s * (hw - 0.05 - i * 0.034), y + h / 2, 0.015, 0.034, 0.005 * s));
  sheet(k, (u, v, o) => { o[0] = u; o[1] = v; o[2] = end; }, [[-hw, y], [hw, y], [hw, y + h], [-hw, y + h]], ends, [0, 0, 1]);
  sheet(k, (u, v, o) => { o[0] = u; o[1] = v; o[2] = other; }, [[-hw, y], [hw, y], [hw, y + h * 0.6], [-hw, y + h * 0.6]], [], [0, 0, 1]);
  const m = Math.round(L / 0.115);
  for (let i = 1; i < m; i++) k.box(hw * 2 - 0.01, 0.012, 0.040, 0, y + 0.012, z0 + (i / m) * L, 0.003);
  for (const x of [-0.5, 0, 0.5]) k.box(0.035, 0.012, L, x * hw, y + 0.001, (z0 + z1) / 2, 0.003);
  k.use(WHITE);
  lettering(k, (u, v, o) => { o[0] = u; o[1] = v; o[2] = end + face * 0.005; }, MAKER, 0.040, 0.026, 0.050, 0.002, (x, q) => [x * face, y + h / 2 + q], [0, 0, face], 0.0006);
}

export function amarokRoof(k: Kit, S: BodySinks, T: TruckShape): void {
  const zf = T.zA(T.hr), zb = T.zC(T.hr), roof = (x: number, z: number): number => pointOn(T.roof, x, z)[1], y = roof(0, (zf + zb) / 2) + 0.072;
  const z1 = zf - 0.25, z0 = zb + 0.02;
  k.to(S.parts, STEEL);
  platform(k, z0, z1, y, 0.60, 1);
  k.sym(() => { k.use(STEEL); for (const f of [0.08, 0.5, 0.92]) { const z = lerp(z0, z1, f), g = roof(0.56, z); k.box(0.040, y - g + 0.01, 0.075, 0.56, (y + g) / 2, z, 0.006); } });
  // Awning in its bag, strapped down on the front half
  const l = (z1 - z0) * 0.52, zc = z1 - l / 2 - 0.05;
  k.use(COVER).at(0, y + 0.085, zc, () => k.pillow(1.00, 0.135, l, 0.05, 4, (q) => { if (q[1] > 0) q[1] += 0.012 * Math.sin(q[0] * 11 + 1) * Math.cos(q[2] * 9) - 0.03 * Math.abs(q[0]); }));
  k.use(RUBBER);
  for (const x of [-0.27, 0.27]) k.at(x, y + 0.085, zc, () => k.pillow(0.035, 0.142, l + 0.012, 0.05, 3));
  // Black brow over the windscreen with two flat LED lamps
  const zl = zf - 0.115, brow = (x: number): number => zl - 0.05 * (x / 0.6) ** 2;
  k.use(SCOOP).patch(30, 8, (u, v, o) => {
    const x = lerp(-0.63, 0.63, u), a = Math.abs(x), e = smooth(0.63, 0.56, a), z = brow(x) + lerp(-0.10, 0.035, v);
    o[0] = x; o[2] = z; o[1] = roof(x, z) + 0.004 + 0.044 * e * Math.sin(Math.PI * Math.min(1, 0.06 + v * 0.80)) * (0.45 + 0.55 * smooth(0.22, 0.30, a));
  }, [0, 1, 0]);
  for (const s of [-1, 1]) {
    const x = s * 0.42, z = brow(x) + 0.035, g = roof(x, z) + 0.032;
    k.to(S.parts, PLASTIC_DARK).box(0.27, 0.046, 0.05, x, g, z - 0.012, 0.006);
    k.to(S.bar).panel((u, v, o) => { o[0] = u; o[1] = v; o[2] = z + 0.0145; }, rounded([[x - 0.122, g - 0.015, 0.005], [x + 0.122, g - 0.015, 0.005], [x + 0.122, g + 0.015, 0.005], [x - 0.122, g + 0.015, 0.005]], 2), { du: 0.1, dv: 1, r: 0.002, depth: 0.003, out: [0, 0, 1] });
    k.to(S.parts, PLASTIC_DARK);
    for (let i = -3; i <= 3; i++) k.box(0.003, 0.030, 0.004, x + i * 0.0345, g, z + 0.016, 0.001);
  }
}

export function amarokSportsBar(k: Kit, S: BodySinks, T: TruckShape): void {
  const zb = T.bedFront - 0.045, r = T.railH + 0.012, top = T.roofH + 0.040, H = top - r;
  const X = (h: number): number => 0.815 - 0.215 * clamp((h - r) / H, 0, 1) ** 1.25;
  k.to(S.parts, STEEL);
  k.sym(() => {
    // Laid-back side plates with windows, as wide as the wing on the bed rail
    const side: V2[] = rounded([[zb - 0.66, r, 0.01], [zb - 0.66, r + 0.085, 0.02], [zb - 0.47, r + 0.125, 0.04], [zb - 0.30, top - 0.05, 0.03], [zb - 0.27, top, 0.02], [zb - 0.045, top, 0.02], [zb - 0.11, r, 0.01]], 3);
    const holes: V2[][] = [
      [[zb - 0.36, r + 0.17], [zb - 0.15, r + 0.17], [zb - 0.135, r + 0.24], [zb - 0.325, r + 0.24]],
      [[zb - 0.30, r + 0.29], [zb - 0.125, r + 0.29], [zb - 0.11, r + 0.36], [zb - 0.265, r + 0.36]],
      [[zb - 0.40, r + 0.05], [zb - 0.20, r + 0.05], [zb - 0.185, r + 0.115], [zb - 0.385, r + 0.115]],
      [[zb - 0.61, r + 0.03], [zb - 0.46, r + 0.03], [zb - 0.46, r + 0.065], [zb - 0.61, r + 0.065]]
    ];
    for (const d of [0.016, -0.016]) sheet(k, (z, h, o) => { o[0] = X(h) + d; o[1] = h; o[2] = z; }, side, holes, [Math.sign(d), 0, 0]);
    const rim = (a: V2[]): void => k.tube(a.map((p): V3 => [X(p[1]), p[1], p[0]]), 0.018, 8, { smooth: 18 });
    rim([[zb - 0.112, r], [zb - 0.085, r + H * 0.45], [zb - 0.047, top]]);
    rim([[zb - 0.655, r + 0.085], [zb - 0.47, r + 0.125], [zb - 0.40, r + 0.25], [zb - 0.30, top - 0.05], [zb - 0.27, top]]);
    // Rail along the bed
    k.box(0.075, 0.020, 1.36, 0.815, T.railH + 0.006, zb - 0.70, 0.005);
    k.tube([[0.815, r + 0.012, zb - 0.70], [0.815, r + 0.050, zb - 0.76], [0.815, r + 0.050, zb - 1.26], [0.815, r + 0.012, zb - 1.32]], 0.016, 10, { smooth: 16 });
    // Gas struts that hold up the rear platform
    k.use(SATIN).tube([[0.755, r + 0.10, zb - 0.62], [0.585, top + 0.035, zb - 0.66]], 0.0075, 8);
    k.use(STEEL);
  });
  for (const z of [zb - 0.065, zb - 0.255]) k.tube([[X(top), top, z], [0, top + 0.010, z], [-X(top), top, z]], 0.022, 10, { smooth: 12 });
  // Mesh behind the rear window
  for (let i = 0; i < 4; i++) { const h = top - 0.055 - i * 0.045, x = X(h) - 0.02; k.box(2 * x, 0.008, 0.006, 0, h, zb - 0.075, 0.002); }
  for (let i = -6; i <= 6; i++) k.box(0.008, 0.16, 0.006, i * 0.09, top - 0.12, zb - 0.078, 0.002, 0, 0, i % 2 ? 0.35 : -0.35);
  platform(k, zb - 0.72, zb - 0.03, top + 0.022, 0.57, -1);
}

/** Tubular step with a wide ribbed tread */
export function amarokSteps(k: Kit, S: BodySinks, s0: number, s1: number, hs: number): void {
  const L = s1 - s0, zc = (s0 + s1) / 2;
  k.to(S.parts, STEEL).at(0.925, hs + 0.004, zc, () => {
    k.pillow(0.170, 0.050, L + 0.02, 0.014, 2, (q) => { q[0] -= 0.06 * smooth(L / 2 - 0.14, L / 2, Math.abs(q[2])) * smooth(-0.08, 0.08, q[0]); });
    k.use(PLASTIC_DARK);
    for (const f of [-0.235, 0.235]) for (let i = 0; i < 11; i++) k.box(0.105, 0.012, 0.022, 0.006, 0.028, f * L + (i / 10 - 0.5) * L * 0.37, 0.003);
  });
}

/** Steel rear bumper: folded wings, slots, lamps and recovery rings */
export function amarokRearBumper(k: Kit, S: BodySinks, T: TruckShape, tl: number): void {
  const B: V3 = [0, 0, -1], z = tl - 0.105;
  const back = (x: number): number => z + 0.20 * smooth(0.50, 1.0, Math.abs(x)) ** 1.3;
  const low = (x: number): number => 0.505 + 0.095 * smooth(0.55, 0.98, Math.abs(x)), hi = 0.735, W = 0.985;
  const lean = (x: number, h: number): number => back(x) + 0.055 * Math.abs((h - 0.63) / 0.12) ** 1.6;
  const face: Surface = (x, h, o) => { o[0] = x; o[1] = h; o[2] = lean(x, h); };
  const line: V2[] = [];
  for (let i = 0; i <= 30; i++) { const x = lerp(-W, W, i / 30); line.push([x, low(x)]); }
  for (let i = 30; i >= 0; i--) line.push([lerp(-W, W, i / 30), hi]);
  const holes: V2[][] = [];
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) holes.push(slot(s * (0.44 + i * 0.075), 0.695, 0.032, 0.036, 0.007 * s));
  k.to(S.parts, STEEL).panel(face, line, { holes, du: 0.06, dv: 0.03, r: 0.006, depth: 0.03, seg: 2, out: B });
  k.use(PLASTIC_DARK).panel((x, h, o) => { face(x, h, o); o[2] += 0.028; }, line, { du: 0.1, dv: 0.06, r: 0, depth: 0, out: B });
  // Top plate runs to the body, the ends fold round the corner
  k.use(STEEL).patch(30, 3, (u, v, o) => { const x = lerp(-W, W, u); o[0] = x; o[1] = hi; o[2] = lerp(lean(x, hi) + 0.004, tl + 0.05 + 0.22 * smooth(0.62, 0.98, Math.abs(x)), v); }, [0, 1, 0]);
  k.sym(() => {
    k.use(STEEL).patch(8, 3, (u, v, o) => { const a = lean(W, lerp(low(W), hi, v)); o[0] = W - 0.05 * u; o[1] = lerp(low(W), hi, v); o[2] = lerp(a, tl + 0.44, u); }, [1, 0, 0]);
    k.use(RUBBER);
    for (let i = 0; i < 3; i++) k.box(0.36, 0.007, 0.013, 0.56, hi + 0.003, tl - 0.018 + i * 0.022, 0.002);
    // Lamp in its frame, four LEDs
    const zl = lean(0.66, 0.60) - 0.006;
    k.at(0.66, 0.603, zl, () => {
      k.use(PLASTIC_DARK).box(0.125, 0.082, 0.030, 0, 0, 0, 0.008);
      k.use(CHROME).box(0.082, 0.056, 0.006, 0, 0, -0.016, 0.004);
      k.use({ color: 0xf3f0de, rough: 0.1, metal: 0.1, dirt: 0.1 });
      for (const a of [-0.020, 0.020]) for (const b of [-0.013, 0.013]) k.box(0.030, 0.019, 0.005, a, b, -0.019, 0.003);
    }, 0, 0.30);
    // Recovery ring
    const zr = lean(0.44, 0.56);
    k.use(STEEL).box(0.026, 0.085, 0.085, 0.44, 0.560, zr - 0.020, 0.006);
    k.tube([[0.402, 0.560, zr - 0.045], [0.396, 0.515, zr - 0.052], [0.415, 0.470, zr - 0.056], [0.44, 0.458, zr - 0.058], [0.465, 0.470, zr - 0.056], [0.484, 0.515, zr - 0.052], [0.478, 0.560, zr - 0.045]], 0.0135, 10, { smooth: 22 });
    k.use(SCREW).cyl(0.012, 0.125, 0.44, 0.560, zr - 0.045, 'x', 10);
    // Number plate lamps
    k.use(WHITE).box(0.018, 0.050, 0.012, 0.335, 0.632, lean(0.335, 0.632) - 0.004, 0.004);
  });
  k.use(PLASTIC).box(0.075, 0.075, 0.12, 0, 0.470, z + 0.05, 0.008);
}
