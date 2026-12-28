import { Kit, lerp, Look, rounded, smooth, Surface, V2, V3 } from './panelMesher';
import { AMBER, BodySinks, bowlLamp, CHROME, flip, GAP, GLOSS, pointOn, PLASTIC, PLASTIC_DARK, projector, RUBBER, SATIN, well } from './truckBody';
import { halfAt, halfW, pillarZ, RB } from './rubiconShape';
import type { TruckShape } from './truckShape';
import type { TruckAtlas } from './truckMaterials';

/** Jeep Wrangler Rubicon, four doors: narrow flat-sided tub, seven slots, flat shelves over the wheels, black hardtop. */

const LEFT: V3 = [1, 0, 0], FRONT: V3 = [0, 0, 1], BACK: V3 = [0, 0, -1], UP: V3 = [0, 1, 0];
const WINDOW: Look = { color: 0x04080b, rough: 0.02, metal: 0, alpha: 0.42 };
const TOP: Look = { color: 0x131417, rough: 0.62, metal: 0, dirt: 0.5 };
const RED: Look = { color: 0xb01418, rough: 0.4, metal: 0.4, dirt: 0.5 };
/** wheel centres */
const ZF = 3.008 * 0.48, ZR = -3.008 * 0.52;

const corner = (z: number): number => { const c = Math.min(1, Math.max(0, RB.tail + 0.05 - z) / 0.05); return 0.05 * (1 - Math.sqrt(1 - c * c)); };
const side: Surface = (z, h, o) => { o[0] = halfAt(z, h) - corner(z); o[1] = h; o[2] = z; };
const hoodH = (z: number): number => 1.238 - 0.075 * Math.max(0, (z - RB.cowl) / (RB.nose - RB.cowl)) ** 1.25;
const shoulderH = (z: number): number => hoodH(z) - 0.055;
const bonnet: Surface = (x, z, o) => {
  const ax = Math.abs(x), a = ax / halfW(z), e = Math.max(0, a - 0.90) / 0.10, f = Math.max(0, z - RB.nose + 0.07) / 0.07;
  o[0] = x; o[2] = z;
  // A raised dome in the middle that narrows towards the grille
  o[1] = hoodH(z) + 0.016 * (1 - a * a) + 0.020 * smooth(lerp(0.43, 0.34, (z - 0.7) / 1.2), lerp(0.31, 0.22, (z - 0.7) / 1.2), ax) * smooth(RB.nose - 0.02, RB.nose - 0.22, z) - 0.055 * e * e - 0.038 * f * f;
};
const face: Surface = (x, h, o) => { o[0] = x; o[1] = h; o[2] = RB.nose - 0.006 - 0.040 * (x / 0.64) ** 2 - 0.05 * Math.max(0, h - 0.98) / 0.16; };
const tailZ = (h: number): number => RB.tail + 0.055 * Math.max(0, h - RB.belt) / 0.56;
const tail: Surface = (x, h, o) => { const e = Math.max(0, Math.abs(x) - (halfAt(0, h) - 0.05)) / 0.05; o[0] = x; o[1] = h; o[2] = tailZ(h) + 0.05 * (1 - Math.sqrt(Math.max(0, 1 - Math.min(1, e) ** 2))); };
const roof: Surface = (x, z, o) => {
  const e = Math.max(0, Math.abs(x) - 0.60) / 0.080, f = Math.max(0, z - 0.33) / 0.07, r = Math.max(0, RB.tail + 0.12 - z) / 0.07;
  o[0] = x; o[2] = z;
  o[1] = RB.roof + 0.022 + 0.022 * (1 - (x / 0.68) ** 2) - 0.030 * (e * e + f * f + Math.min(1, r) ** 2);
};
const screen: Surface = (x, h, o) => { o[0] = x; o[1] = h; o[2] = pillarZ(h) + 0.012 + 0.035 * (1 - Math.min(1, Math.abs(x) / (halfAt(0, h) - 0.05)) ** 2); };

/** Opening over a wheel, walked from the front to the back: a flat top between two straight legs */
const opening = (front: boolean): V2[] => {
  const t = RB.flareH, z = front ? ZF : ZR;
  const p: Array<[number, number, number?]> = front ? [[z + 0.470, 0.885], [z + 0.405, t, 0.10], [z - 0.375, t, 0.13], [z - 0.600, 0.600]] : [[z + 0.560, 0.575], [z + 0.365, t, 0.13], [z - 0.350, t, 0.13], [z - 0.500, 0.720]];
  const l = rounded(p, 6), out: V2[] = [];
  for (let i = 0; i + 1 < l.length; i++) { const n = Math.max(1, Math.round(Math.hypot(l[i + 1][0] - l[i][0], l[i + 1][1] - l[i][1]) / 0.12)); for (let j = 0; j < n; j++) out.push([lerp(l[i][0], l[i + 1][0], j / n), lerp(l[i][1], l[i + 1][1], j / n)]); }
  out.push(l[l.length - 1]);
  return out;
};
/** The same line further out (g > 0) */
const grown = (l: V2[], g: number): V2[] => l.map((p, i) => {
  const a = l[Math.max(0, i - 1)], b = l[Math.min(l.length - 1, i + 1)], d = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return [p[0] - ((b[1] - a[1]) / d) * g * -1, p[1] + ((b[0] - a[0]) / d) * g * -1];
});

export function rubiconOutside(k: Kit, S: BodySinks, _T: TruckShape, A: TruckAtlas): void {
  k.sym(() => { sides(k, S); flares(k, S); });
  bonnetAndScreen(k, S);
  decals(k, S, A);

  // --- Hardtop: black, with the seams of its removable front panels ---
  k.to(S.parts, TOP).panel(roof, rounded([[-0.678, RB.tail + 0.056, 0.05], [0.678, RB.tail + 0.056, 0.05], [0.678, 0.398, 0.05], [-0.678, 0.398, 0.05]], 4), { du: 0.10, dv: 0.16, r: 0.004, depth: 0.02, out: UP, fineU: [[-0.69, -0.59, 0.022], [0.59, 0.69, 0.022]], fineV: [[0.32, 0.40, 0.022]] });
  k.use(PLASTIC_DARK).bead(roof, [[-0.62, RB.doorSplit + 0.02], [0.62, RB.doorSplit + 0.02]], 0.010, 0.002, { out: UP });
  k.bead(roof, [[0, RB.doorSplit + 0.03], [0, 0.34]], 0.010, 0.002, { out: UP });
  k.sym(() => { for (const z of [-0.85, -1.35, -1.85]) k.bead(roof, [[0.08, z], [0.56, z]], 0.030, 0.007, { out: UP, step: 0.2 }); });

  front(k, S, A);
  rear(k, S, A);
}

function sides(k: Kit, S: BodySinks): void {
  const { doorFront: d1, doorSplit: d2, doorRear: d3, sill, belt } = RB, top = belt - 0.002, g = { du: 0.12, dv: 0.09, r: 0.005, depth: 0.03, out: LEFT, gap: GAP };
  const fr = opening(true), re = opening(false);
  k.to(S.paint);
  // Engine bay side: from the door to the grille, between the bonnet and the shelf over the wheel
  const line: V2[] = [];
  for (let i = 0; i <= 10; i++) { const z = lerp(d1, RB.nose - 0.012, i / 10); line.push([z, i === 0 ? top : Math.min(top, shoulderH(z))]); }
  k.panel(side, [[d1, sill], ...line, [RB.nose - 0.012, 0.98], ...fr.filter((p) => p[0] < RB.nose - 0.06), [ZF - 0.63, sill]], g);
  // Doors: flat, with one shallow step below the glass
  const door: Surface = (z, h, o) => { side(z, h, o); o[0] -= 0.007 * smooth(1.135, 1.150, h) * smooth(d3, d3 + 0.03, z) * smooth(d1, d1 - 0.03, z); };
  const dg = { ...g, fineV: [[1.125, 1.16, 0.0125]] as V3[] };
  k.panel(door, rounded([[d2, top], [d2, sill + 0.015, 0.06], [d1, sill + 0.015, 0.06], [d1, top]]), dg);
  k.panel(door, rounded([[d3, top], [d3, 1.02, 0.05], [ZR + 0.625, sill + 0.015, 0.06], [d2, sill + 0.015, 0.05], [d2, top]]), dg);
  // Rear quarter over the wheel
  const cut = re.filter((p) => p[0] > RB.tail + 0.02);
  k.panel(side, [[d3, top], [d3, 1.02], [ZR + 0.625, sill], ...cut, [RB.tail + 0.002, 0.700], [RB.tail + 0.002, top]], { ...g, fineU: [[RB.tail, RB.tail + 0.06, 0.012]] });
  k.panel(side, [[ZR + 0.625, sill], [d1, sill], [d1, sill + 0.015], [ZR + 0.625, sill + 0.015]], { ...g, gap: 0 });

  // --- Door frames in body colour, glass ---
  const w0 = belt + 0.024, wt = 1.690, ft = 1.735, sash: V2[] = [];
  for (let i = 0; i <= 8; i++) { const h = lerp(belt, ft, i / 8); sash.push([pillarZ(h) - 0.012, h]); }
  const g1 = rounded([[d2 + 0.045, w0, 0.02], [pillarZ(w0) - 0.070, w0, 0.02], [pillarZ(wt) - 0.066, wt, 0.05], [d2 + 0.045, wt, 0.03]], 5);
  const g2 = rounded([[d3 + 0.050, w0, 0.02], [d2 - 0.045, w0, 0.02], [d2 - 0.045, wt, 0.03], [d3 + 0.050, wt, 0.05]], 5);
  const g3 = rounded([[RB.tail + 0.150, w0 + 0.010, 0.04], [d3 - 0.050, w0 + 0.010, 0.04], [d3 - 0.050, wt, 0.04], [RB.tail + 0.185, wt, 0.05]], 5);
  const fg = { du: 0.16, dv: 0.11, r: 0.004, depth: 0.03, out: LEFT, gap: 0.002 };
  k.panel(side, [[d2, belt], ...sash, [d2, ft]], { ...fg, holes: [g1] });
  k.panel(side, [[d3, belt], [d2, belt], [d2, ft], [d3, ft]], { ...fg, holes: [g2] });
  // Hardtop side: behind the doors and as a rail over them
  k.to(S.parts, TOP);
  k.panel(side, [[RB.tail + 0.004, belt], [d3, belt], [d3, ft], [pillarZ(ft) - 0.010, ft], [pillarZ(RB.roof) - 0.004, RB.roof - 0.002], [RB.tail + 0.060, RB.roof - 0.002]], { ...fg, holes: [g3] });
  for (const w of [g1, g2, g3]) {
    k.to(S.glass, WINDOW).panel(side, w, { du: 0.3, dv: 0.14, r: 0, depth: 0, off: -0.014, out: LEFT, step: 0.09 });
    k.to(S.parts, RUBBER).bead(side, w, 0.018, 0.006, { closed: true, off: -0.006, out: LEFT, step: 0.1 });
  }
  k.use(PLASTIC_DARK).bead(side, [[RB.tail + 0.05, belt + 0.001], [d1 + 0.02, belt + 0.001]], 0.012, 0.005, { out: LEFT, step: 0.25 });

  // --- What everybody knows it by: open hinges, handles, bonnet catches ---
  k.to(S.paint);
  for (const z of [d1, d2]) for (const h of [0.72, 1.085]) {
    k.at(RB.W + 0.004, h, z + 0.004, () => { k.pillow(0.022, 0.050, 0.105, 0.007, 1); k.cyl(0.0135, 0.062, 0.014, 0, 0.012, 'y', 10); });
  }
  k.to(S.parts, PLASTIC_DARK);
  for (const z of [d2 + 0.115, d3 + 0.120]) {
    k.at(RB.W + 0.030, 1.065, z, () => k.pillow(0.018, 0.034, 0.165, 0.008, 1, (q) => { q[0] -= 0.020 * smooth(0.055, 0.082, Math.abs(q[2])); }));
    k.at(RB.W - 0.002, 1.065, z, () => k.pillow(0.012, 0.062, 0.120, 0.005, 1));
    k.use(CHROME).cyl(0.011, 0.012, RB.W + 0.010, 1.065, z + 0.105, 'x', 10);
    k.use(PLASTIC_DARK);
  }
  const zc = 1.62, xc = halfW(zc);
  k.at(xc + 0.006, shoulderH(zc) - 0.012, zc, () => { k.pillow(0.022, 0.085, 0.036, 0.008, 1); k.use(RUBBER).box(0.012, 0.030, 0.050, 0.012, 0.022, 0, 0.004); });
  // Mirror: a square block on a short arm
  k.use(PLASTIC).at(RB.W + 0.120, 1.330, 0.445, () => k.pillow(0.185, 0.175, 0.085, 0.024, 2, (q) => { q[2] -= 0.02 * smooth(0, 0.09, q[0]); }));
  k.box(0.09, 0.05, 0.05, RB.W + 0.010, 1.262, 0.450, 0.012);
  k.use(CHROME).patch(1, 1, (u, v, o) => { o[0] = RB.W + 0.120 + lerp(-0.078, 0.078, u); o[1] = 1.330 + lerp(-0.070, 0.070, v); o[2] = 0.4010 - 0.02 * smooth(0, 0.09, lerp(-0.078, 0.078, u)); }, BACK);

  // --- Rock rail along the sill ---
  const r0 = ZR + 0.620, r1 = ZF - 0.665;
  k.use(PLASTIC_DARK).at(0.792, 0.497, (r0 + r1) / 2, () => k.pillow(0.105, 0.082, r1 - r0, 0.022, 2, (q) => { q[0] -= 0.06 * smooth((r1 - r0) / 2 - 0.10, (r1 - r0) / 2, Math.abs(q[2])) * smooth(-0.05, 0.05, q[0]); }));
  k.use(PLASTIC).box(0.060, 0.008, r1 - r0 - 0.34, 0.800, 0.5405, (r0 + r1) / 2, 0.003);
}

/** Flat shelves over the wheels, the tyre wells under them and the lamps in their front edge. */
function flares(k: Kit, S: BodySinks): void {
  for (const front of [true, false]) {
    const base = opening(front), m = base.length - 1, X = RB.flareX;
    // From the body over the top, round the edge and back underneath
    const rings: Array<{ p: V2[]; x: (z: number) => number }> = [
      { p: grown(base, 0.046), x: (z) => halfW(z) - 0.012 }, { p: grown(base, 0.040), x: () => X - 0.040 }, { p: grown(base, 0.028), x: () => X - 0.012 },
      { p: grown(base, 0.008), x: () => X }, { p: grown(base, -0.018), x: () => X - 0.002 }, { p: grown(base, -0.022), x: () => X - 0.016 },
      { p: grown(base, 0.000), x: () => X - 0.030 }, { p: grown(base, 0.004), x: (z) => halfW(z) - 0.020 }
    ];
    k.to(S.parts, PLASTIC);
    for (let r = 0; r + 1 < rings.length; r++) {
      const a = rings[r], b = rings[r + 1];
      k.patch(1, m, (u, v, o) => {
        const q = Math.min(1, Math.max(0, v)) * m, i = Math.min(m - 1, Math.floor(q)), f = q - i, w = Math.min(1, Math.max(0, u));
        const za = lerp(a.p[i][0], a.p[i + 1][0], f), ha = lerp(a.p[i][1], a.p[i + 1][1], f), zb = lerp(b.p[i][0], b.p[i + 1][0], f), hb = lerp(b.p[i][1], b.p[i + 1][1], f);
        o[0] = lerp(a.x(za), b.x(zb), w); o[1] = lerp(ha, hb, w); o[2] = lerp(za, zb, w);
      }, r < 2 ? [0.1, 1, 0] : r < 4 ? [1, 0.1, 0] : r === 4 ? [0.2, -1, 0] : r === 5 ? [-1, -0.2, 0] : [0, -1, 0]);
    }
    // Closed ends
    for (const e of [0, m]) k.patch(1, 1, (u, v, o) => { const p = rings[0].p[e], q = rings[4].p[e], z = lerp(p[0], q[0], v); o[0] = lerp(halfW(z) - 0.012, X - 0.012, u); o[1] = lerp(p[1], q[1], v); o[2] = z; }, null);
    // Tunnel from the opening to the frame
    k.to(S.shell);
    const inner = front ? 0.405 : 0.560, w = grown(base, 0.006);
    if (!front) { w[0] = [w[0][0], RB.sill]; w[m] = [w[m][0] - 0.03, 0.62]; }
    k.patch(m, 1, (u, v, o) => { const q = Math.min(1, Math.max(0, u)) * m, i = Math.min(m - 1, Math.floor(q)), f = q - i, z = lerp(w[i][0], w[i + 1][0], f); o[0] = lerp(halfW(z) - 0.008, inner, v); o[1] = lerp(w[i][1], w[i + 1][1], f); o[2] = z; }, null);
    k.panel((u, v, o) => { o[0] = inner; o[1] = v; o[2] = u; }, front ? [[ZF + 0.44, 0.66], ...w, [ZF - 0.58, 0.60]] : w, { du: 2, dv: 2, r: 0, depth: 0, out: LEFT });
  }
  // Daytime light and indicator across the front end of the shelf
  const z = ZF + 0.462, x = 0.800;
  k.to(S.parts, GLOSS).at(x, 0.968, z, () => k.pillow(0.235, 0.110, 0.070, 0.014, 2, (q) => { q[2] -= 0.05 * smooth(0, 0.12, q[0]) + 0.40 * q[1]; }));
  k.to(S.head).at(x - 0.004, 0.988, z + 0.030, () => k.box(0.190, 0.020, 0.012, 0, 0, 0, 0.004, 0, 0.12));
  k.to(S.parts, AMBER).at(x - 0.004, 0.950, z + 0.046, () => k.box(0.180, 0.034, 0.012, 0, 0, 0, 0.005, 0, 0.12));
  k.use(AMBER).box(0.012, 0.026, 0.070, RB.flareX + 0.001, RB.flareH + 0.006, ZF + 0.24, 0.005);
  // Mud flaps
  k.use(RUBBER).box(0.25, 0.20, 0.012, 0.79, 0.50, ZR - 0.525, 0.004, 0.10);
}

function bonnetAndScreen(k: Kit, S: BodySinks): void {
  const l: V2[] = [];
  for (let i = 0; i <= 12; i++) { const z = lerp(RB.cowl + 0.01, RB.nose - 0.004, i / 12); l.push([halfW(z) - 0.001, z]); }
  k.to(S.paint).panel(bonnet, [...l, ...flip(l).reverse()], { du: 0.075, dv: 0.11, gap: 0.002, r: 0.005, depth: 0.03, out: UP, fineV: [[RB.nose - 0.07, RB.nose, 0.014]], fineU: [[0.25, 0.42, 0.024], [-0.42, -0.25, 0.024], [0.58, 0.78, 0.022], [-0.78, -0.58, 0.022]] });
  k.sym(() => {
    // Heat vents beside the dome, washer nozzles, rubber stops
    k.to(S.parts, PLASTIC_DARK);
    const y = (x: number, z: number): number => pointOn(bonnet, x, z)[1];
    k.panel(bonnet, rounded([[0.405, 1.06, 0.02], [0.520, 1.06, 0.02], [0.500, 1.33, 0.02], [0.405, 1.33, 0.02]], 3), { du: 0.2, dv: 0.2, r: 0.003, depth: 0.008, off: 0.003, out: UP });
    k.use(PLASTIC);
    for (let i = 0; i < 6; i++) k.box(0.092, 0.006, 0.020, 0.457, y(0.457, 1.09 + i * 0.043) + 0.006, 1.09 + i * 0.043, 0.002, 0.35);
    k.use(RUBBER);
    for (const z of [0.86, 1.02]) k.box(0.030, 0.020, 0.030, 0.545, y(0.545, z) + 0.008, z, 0.006);
  });
  // Scuttle
  k.to(S.parts, PLASTIC_DARK).patch(12, 2, (u, v, o) => { const x = lerp(-0.735, 0.735, u), s = pointOn(screen, Math.max(-0.68, Math.min(0.68, x)), RB.belt); o[0] = x; o[1] = lerp(1.215, 1.246, v); o[2] = lerp(RB.cowl + 0.03, s[2] + 0.004, v); }, UP);
  // Windscreen in a painted frame that could fold down
  const h0 = RB.belt + 0.040, h1 = 1.715, half = (h: number): number => halfAt(0, h) - 0.012;
  const ws: V2[] = rounded([[-half(h0) + 0.075, h0, 0.03], [half(h0) - 0.075, h0, 0.03], [half(h1) - 0.070, h1, 0.05], [-half(h1) + 0.070, h1, 0.05]], 5);
  const rim: V2[] = [];
  for (let i = 0; i <= 8; i++) { const h = lerp(RB.belt + 0.004, RB.roof - 0.006, i / 8); rim.push([half(h), h]); }
  k.to(S.paint).panel(screen, [...rim, ...flip(rim).reverse()], { holes: [ws], du: 0.14, dv: 0.10, r: 0.006, depth: 0.045, out: FRONT });
  k.to(S.glass, WINDOW).panel(screen, ws, { du: 0.14, dv: 0.12, r: 0, depth: 0, off: -0.004, out: FRONT });
  k.to(S.parts, RUBBER).bead(screen, ws, 0.024, 0.006, { closed: true, off: 0.0, out: FRONT, step: 0.1 });
  // Hinges at the foot of the frame, wipers
  k.sym(() => k.to(S.paint).at(0.655, 1.262, 0.665, () => k.pillow(0.055, 0.070, 0.040, 0.010, 1), -0.45));
  k.to(S.parts, PLASTIC_DARK);
  for (const x of [0.06, -0.54]) k.tube([[x, 1.252, 0.715], [x + 0.10, 1.285, 0.690], [x + 0.47, 1.300, 0.665]], 0.0072, 6);
  // Inside mirror foot
  k.at(0, 1.690, pillarZ(1.69) + 0.010, () => k.pillow(0.075, 0.060, 0.030, 0.012, 1));
}

function decals(k: Kit, S: BodySinks, A: TruckAtlas): void {
  const right: Surface = (u, v, o) => { side(u, v, o); o[0] = -o[0]; };
  k.to(S.decal);
  const put = (z0: number, z1: number, h0: number, h1: number, cell: [number, number, number, number]): void => {
    for (const s of [1, -1]) k.panel(s > 0 ? side : right, [[z0, h0], [z1, h0], [z1, h1], [z0, h1]], { du: 0.14, dv: 0.2, r: 0, depth: 0, off: 0.0016, out: [s, 0, 0], uvRect: s > 0 ? [z1, h0, z0, h1] : [z0, h0, z1, h1], atlas: cell });
  };
  put(0.865, 1.465, 1.094, 1.180, A.side); // RUBICON along the bonnet
  put(0.635, 0.795, 0.965, 1.045, A.badge); // Jeep beside the door
  put(0.655, 0.755, 0.735, 0.835, A.emblem); // trail badge
}

function front(k: Kit, S: BodySinks, A: TruckAtlas): void {
  const ring = (x: number, h: number, r: number): V2[] => Array.from({ length: 28 }, (_, i): V2 => [x + Math.cos((i / 28) * 6.2832) * r, h + Math.sin((i / 28) * 6.2832) * r]);
  // Seven slots, the lamps standing so close that they nip the outer ones
  const slots: V2[][] = [];
  for (let i = -3; i <= 3; i++) slots.push(rounded([[i * 0.098 - 0.031, 0.800, 0.020], [i * 0.098 + 0.031, 0.800, 0.020], [i * 0.098 + 0.033, 1.055, 0.024], [i * 0.098 - 0.033, 1.055, 0.024]], 4));
  const X = 0.462, H = 0.962, eyes = [ring(X, H, 0.112), flip(ring(X, H, 0.112))];
  k.to(S.paint).panel(face, rounded([[-0.520, 0.725, 0.03], [0.520, 0.725, 0.03], [0.628, 0.860, 0.05], [0.634, 1.122, 0.03], [-0.634, 1.122, 0.03], [-0.628, 0.860, 0.05]], 4), { holes: [...slots, ...eyes], du: 0.08, dv: 0.07, r: 0.007, depth: 0.05, out: FRONT });
  k.to(S.parts, PLASTIC_DARK);
  for (const s of slots) well(k, face, s, 0.055, FRONT);
  // Grey inserts, as only the Rubicon has them
  k.use({ color: 0x5b6066, rough: 0.38, metal: 0.7, dirt: 0.4 });
  for (const s of slots) k.bead(face, s, 0.008, 0.005, { closed: true, off: -0.004, out: FRONT, step: 0.08 });
  k.use(PLASTIC_DARK);
  for (const e of eyes) well(k, face, e, 0.070, FRONT);
  k.sym(() => {
    const p = pointOn(face, X, H);
    k.at(p[0], p[1], p[2] - 0.012, () => {
      projector(k, S, 0.046, true);
      k.to(S.parts, GLOSS).lathe([[0.062, 0.004], [0.084, -0.006], [0.104, -0.012]], 28);
      // Ring of daytime light
      k.to(S.head).lathe([[0.083, 0.004], [0.089, 0.010], [0.097, 0.010], [0.101, 0.002]], 32);
      k.to(S.glass, { color: 0xcfe2f5, rough: 0.02, metal: 0, alpha: 0.12 }).lathe([[0, 0.034], [0.050, 0.030], [0.095, 0.015], [0.108, 0.004]], 28);
    });
    k.to(S.parts, PLASTIC_DARK).bead(face, ring(X, H, 0.114), 0.010, 0.006, { closed: true, out: FRONT, step: 0.05 });
    // Side of the grille shell back to the wing
    k.to(S.paint).patch(2, 4, (u, v, o) => { const h = lerp(0.870, 1.115, v), q = pointOn(face, 0.630, h); o[0] = 0.634 + 0.004 * u; o[1] = h; o[2] = lerp(q[2] - 0.004, RB.nose - 0.10, u); }, LEFT);
  });
  k.to(S.parts, PLASTIC_DARK).patch(1, 1, (u, v, o) => { o[0] = lerp(-0.60, 0.60, u); o[1] = lerp(0.60, 0.735, v); o[2] = RB.nose - 0.05; }, FRONT);

  // --- Steel bumper: straight, short at the ends, with winch, tow hooks and lamps ---
  const zb = ZF + 0.715 - 0.115;
  k.use(PLASTIC).at(0, 0.655, zb, () => k.pillow(1.66, 0.165, 0.215, 0.020, 3, (q) => { const e = Math.max(0, Math.abs(q[0]) - 0.50) / 0.33; q[2] -= 0.085 * e * e; if (q[1] < 0) q[1] *= 1 - 0.62 * e; }));
  k.use(PLASTIC_DARK).at(0, 0.758, zb - 0.045, () => k.pillow(0.86, 0.045, 0.150, 0.012, 1));
  k.sym(() => {
    k.box(0.055, 0.14, 0.20, 0.43, 0.655, zb - 0.16, 0.01);
    const x = 0.600, z = zb + 0.088;
    k.use(GLOSS).at(x, 0.662, z, () => k.lathe([[0.066, 0.006], [0.058, 0.011], [0.054, -0.010]], 22), 0, 0.14);
    k.at(x, 0.662, z + 0.002, () => { bowlLamp(k, S, 0.046); k.to(S.glass, { color: 0xcfe2f5, rough: 0.02, metal: 0, alpha: 0.14 }).lathe([[0, 0.022], [0.03, 0.019], [0.050, 0.010]], 16); }, 0, 0.14);
    // Hooks bolted to the top
    const hx = 0.330, hz = zb + 0.070;
    k.to(S.parts, RED).tube([[hx, 0.752, hz - 0.080], [hx, 0.768, hz + 0.020], [hx, 0.762, hz + 0.075], [hx, 0.735, hz + 0.088], [hx, 0.722, hz + 0.060]], 0.0145, 8, { smooth: 14, sy: 1.0 });
    k.box(0.050, 0.014, 0.060, hx, 0.745, hz - 0.060, 0.004);
    k.use(PLASTIC_DARK);
  });
  // Winch drum behind a fairlead
  k.use(PLASTIC_DARK).at(0, 0.655, zb + 0.108, () => k.pillow(0.260, 0.070, 0.020, 0.010, 1));
  k.use({ color: 0x0a0b0c, rough: 0.5, metal: 0.4, dirt: 0.4 }).box(0.180, 0.026, 0.006, 0, 0.655, zb + 0.119, 0.002);
  k.use(PLASTIC_DARK).cyl(0.042, 0.30, 0, 0.800, zb - 0.050, 'x', 16);
  k.use(PLASTIC);
  for (const s of [-1, 1]) k.at(s * 0.205, 0.803, zb - 0.050, () => k.pillow(0.125, 0.095, 0.105, 0.024, 2));
  k.use({ color: 0x9aa0a6, rough: 0.55, metal: 0.8, dirt: 0.6 }).cyl(0.036, 0.23, 0, 0.800, zb - 0.050, 'x', 16);
  // Slim light bar under the hooks' line
  k.use(PLASTIC_DARK).at(0, 0.596, zb + 0.104, () => k.pillow(0.52, 0.040, 0.026, 0.008, 1));
  k.to(S.bar);
  for (let i = -5; i <= 5; i++) k.box(0.036, 0.024, 0.006, i * 0.043, 0.596, zb + 0.118, 0.002);
  plate(k, S, A.plate, 0, 0.700, zb + 0.121, 1, 0.42, 0.090);
  // Skid plate under the nose
  k.to(S.parts, SATIN).patch(6, 3, (u, v, o) => { o[0] = lerp(-0.34, 0.34, u) * (1 - 0.1 * v); o[1] = lerp(0.572, 0.440, v ** 0.8); o[2] = lerp(zb + 0.06, zb - 0.42, v); }, [0, -1, 0.5]);
}

function plate(k: Kit, S: BodySinks, atlas: [number, number, number, number], x: number, h: number, z: number, dir: 1 | -1, w: number, t: number): void {
  k.to(S.parts, PLASTIC_DARK).box(w + 0.02, t + 0.016, 0.012, x, h, z - dir * 0.006, 0.003);
  const f: Surface = (u, v, o) => { o[0] = x + u; o[1] = h + v; o[2] = z + dir * 0.0018; };
  k.to(S.decal).panel(f, [[-w / 2, -t / 2], [w / 2, -t / 2], [w / 2, t / 2], [-w / 2, t / 2]], { du: 1, dv: 1, r: 0, depth: 0, out: [0, 0, dir], uvRect: [(-w / 2) * dir, -t / 2, (w / 2) * dir, t / 2], atlas });
}

function rear(k: Kit, S: BodySinks, A: TruckAtlas): void {
  const tl = RB.tail, B = RB.belt;
  // --- Tub: two corners and a swing gate; above it the glass of the hardtop ---
  const gate = rounded([[-0.595, 0.700, 0.05], [0.595, 0.700, 0.05], [0.595, B - 0.004, 0.012], [-0.595, B - 0.004, 0.012]], 5);
  const gateF: Surface = (x, h, o) => { tail(x, h, o); o[2] += 0.010 * smooth(0.535, 0.520, Math.abs(x)) * smooth(0.760, 0.775, h) * smooth(1.165, 1.150, h); };
  const out: V2[] = [];
  for (let i = 0; i <= 6; i++) { const h = lerp(0.690, B - 0.002, i / 6); out.push([halfAt(0, h) - 0.047, h]); }
  k.to(S.paint).panel(tail, [...out, ...flip(out).reverse()], { holes: [gate], du: 0.16, dv: 0.12, r: 0.004, depth: 0.03, out: BACK });
  k.panel(gateF, gate, { du: 0.14, dv: 0.10, gap: GAP, r: 0.005, depth: 0.03, out: BACK, fineU: [[0.50, 0.55, 0.013], [-0.55, -0.50, 0.013]], fineV: [[0.75, 0.785, 0.013], [1.145, 1.175, 0.013]] });
  const cap: V2[] = [];
  for (let i = 0; i <= 6; i++) { const h = lerp(B + 0.002, RB.roof - 0.004, i / 6); cap.push([halfAt(0, h) - 0.047, h]); }
  const pane = rounded([[-0.585, B + 0.045, 0.03], [0.585, B + 0.045, 0.03], [0.535, 1.705, 0.05], [-0.535, 1.705, 0.05]], 5);
  k.to(S.parts, TOP).panel(tail, [...cap, ...flip(cap).reverse()], { holes: [pane], du: 0.16, dv: 0.12, r: 0.004, depth: 0.03, out: BACK });
  k.to(S.glass, WINDOW).panel(tail, pane, { du: 0.2, dv: 0.14, r: 0, depth: 0, off: -0.006, out: BACK });
  k.to(S.parts, RUBBER).bead(tail, pane, 0.022, 0.006, { closed: true, off: 0, out: BACK, step: 0.1 });
  k.use(PLASTIC_DARK);
  k.sym(() => k.box(0.085, 0.042, 0.030, 0.40, 1.720, tailZ(1.72) - 0.014, 0.006));
  k.tube([[0.03, 1.665, tailZ(1.66) - 0.022], [0.26, 1.605, tailZ(1.6) - 0.022]], 0.0072, 6);
  k.cyl(0.024, 0.034, 0.03, 1.668, tailZ(1.66) - 0.012, 'z', 12);
  // Gate hinges on the right, handle on the left
  for (const h of [0.790, 1.120]) k.to(S.paint).at(-0.560, h, tl - 0.018, () => k.pillow(0.180, 0.050, 0.032, 0.008, 1));
  k.to(S.parts, PLASTIC_DARK).at(0.520, 1.070, tl - 0.020, () => k.pillow(0.090, 0.040, 0.030, 0.010, 1));

  // --- Spare wheel, uncovered, with the high brake light over it ---
  const sx = -0.01, sy = 1.035, sz = tl - 0.165;
  k.use(PLASTIC_DARK).cyl(0.12, 0.11, sx, sy, tl - 0.045, 'z', 14);
  k.at(sx, sy, sz, () => {
    k.use(RUBBER).lathe([[0.215, 0.112], [0.250, 0.126], [0.330, 0.130], [0.385, 0.112], [0.404, 0.080], [0.404, -0.080], [0.385, -0.108], [0.330, -0.120]], 40);
    for (let i = 0; i < 34; i++) { const a = (i / 34) * 6.2832; k.at(Math.cos(a) * 0.404, Math.sin(a) * 0.404, i & 1 ? 0.052 : -0.052, () => k.box(0.022, 0.046, 0.090, 0, 0, 0, 0.003), 0, 0, a); }
    for (let i = 0; i < 17; i++) { const a = (i / 17) * 6.2832; k.at(Math.cos(a) * 0.385, Math.sin(a) * 0.385, 0.106, () => k.box(0.040, 0.040, 0.026, 0, 0, 0, 0.003, 0, -0.5), 0, 0, a); }
    const DARK: Look = { color: 0x24282d, rough: 0.36, metal: 0.8, dirt: 0.5 };
    k.use(DARK).lathe([[0.150, 0.010], [0.196, 0.030], [0.212, 0.104], [0.222, 0.112]], 32);
    k.use({ color: 0x9ea4aa, rough: 0.3, metal: 0.95, dirt: 0.5 });
    for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.2832 + 0.3142; k.at(Math.cos(a) * 0.135, Math.sin(a) * 0.135, 0.062, () => k.pillow(0.165, 0.072, 0.034, 0.010, 1), 0, 0, a); }
    k.use(DARK).lathe([[0, 0.090], [0.040, 0.088], [0.064, 0.074], [0.070, 0.02]], 20);
    k.use(CHROME);
    for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.2832 + 0.942; k.cyl(0.011, 0.03, Math.cos(a) * 0.092, Math.sin(a) * 0.092, 0.040, 'z', 6); }
  }, 0, Math.PI);
  k.use(PLASTIC_DARK).tube([[sx, 1.22, tl - 0.04], [sx, 1.43, tl - 0.075], [sx, 1.485, tl - 0.105]], 0.013, 8);
  k.at(sx, 1.492, tl - 0.110, () => k.pillow(0.200, 0.040, 0.044, 0.012, 1));
  k.to(S.brake).box(0.165, 0.020, 0.006, sx, 1.492, tl - 0.133, 0.002);

  // --- Square lamps standing off the corners ---
  k.sym(() => {
    const x = 0.700, h = 1.055, z = tl - 0.022;
    k.to(S.parts, GLOSS).at(x, h, z, () => k.pillow(0.150, 0.250, 0.100, 0.016, 2));
    const L = z - 0.051;
    // A square C open towards the outside, indicator and reversing lamp in it
    k.to(S.brake);
    k.box(0.020, 0.200, 0.010, x - 0.052, h, L, 0.004);
    k.box(0.118, 0.022, 0.010, x + 0.003, h + 0.093, L, 0.004);
    k.box(0.118, 0.022, 0.010, x + 0.003, h - 0.093, L, 0.004);
    k.box(0.074, 0.058, 0.008, x + 0.018, h + 0.044, L, 0.004);
    k.box(0.008, 0.180, 0.050, x + 0.0755, h, z + 0.005, 0.003);
    k.to(S.parts, AMBER).box(0.074, 0.038, 0.008, x + 0.018, h - 0.012, L, 0.004);
    k.to(S.reverse).box(0.074, 0.034, 0.008, x + 0.018, h - 0.054, L, 0.004);
    k.to(S.glass, { color: 0x6d0207, rough: 0.03, metal: 0, alpha: 0.42 }).box(0.142, 0.240, 0.004, x, h, L - 0.008, 0.002);
  });

  // --- Steel bumper with step pads and rings ---
  const zb = ZR - 0.92 + 0.105;
  k.to(S.parts, PLASTIC).at(0, 0.625, zb, () => k.pillow(1.60, 0.150, 0.210, 0.020, 3, (q) => { const e = Math.max(0, Math.abs(q[0]) - 0.52) / 0.28; q[2] += 0.05 * e * e; if (q[1] < 0) q[1] *= 1 - 0.55 * e; }));
  k.use(PLASTIC_DARK).box(1.30, 0.035, 0.14, 0, 0.690, zb + 0.060, 0.008);
  k.sym(() => {
    k.use(RUBBER);
    for (let i = 0; i < 3; i++) k.box(0.26, 0.007, 0.014, 0.62, 0.702, zb - 0.050 + i * 0.030, 0.002);
    k.use(RED).tube([[0.40, 0.590, zb - 0.095], [0.40, 0.590, zb - 0.150], [0.40, 0.640, zb - 0.150], [0.40, 0.640, zb - 0.095]], 0.012, 8);
    k.use({ color: 0x8e0f0f, rough: 0.15, metal: 0, dirt: 0.3 }).box(0.110, 0.028, 0.008, 0.700, 0.578, zb - 0.080, 0.003);
  });
  plate(k, S, A.plate, 0.585, 0.640, zb - 0.108, -1, 0.300, 0.070);
}

/** Dark inner skin: closes the shut lines and throws the shadow. */
export function rubiconUnderlay(k: Kit, S: BodySinks, _T: TruckShape): void {
  const cut = { r: 0, depth: 0, off: -0.030, du: 0.25, dv: 0.18, out: LEFT } as const, B = RB.belt, r = opening(false);
  k.to(S.shell);
  k.sym(() => {
    k.panel(side, [[RB.doorFront - 0.03, RB.sill], [RB.doorFront - 0.03, B - 0.01], [ZF + 0.40, shoulderH(1.8) - 0.03], [ZF + 0.40, 1.03], [ZF - 0.36, 1.03], [ZF - 0.60, RB.sill]], cut);
    k.panel(side, [[RB.doorFront - 0.03, RB.sill], [RB.doorFront - 0.03, B - 0.01], [RB.tail + 0.04, B - 0.01], [RB.tail + 0.04, 0.72], ...grown(r, 0.012).reverse(), [ZR + 0.60, RB.sill]], cut);
    k.panel(side, [[pillarZ(B) - 0.07, B - 0.03], [pillarZ(B) - 0.02, B - 0.03], [pillarZ(1.77) - 0.02, 1.77], [RB.tail + 0.08, 1.77], [RB.tail + 0.05, B - 0.03], [RB.tail + 0.13, B - 0.03], [RB.tail + 0.17, 1.70], [RB.doorRear - 0.03, 1.70], [RB.doorRear - 0.03, B - 0.03], [RB.doorRear + 0.03, B - 0.03], [RB.doorRear + 0.03, 1.70], [RB.doorSplit - 0.03, 1.70], [RB.doorSplit - 0.03, B - 0.03], [RB.doorSplit + 0.03, B - 0.03], [RB.doorSplit + 0.03, 1.70], [pillarZ(1.70) - 0.07, 1.70]], cut);
  });
  const sheet = (f: (u: number, v: number) => V3, n = 4): void => k.patch(n, n, (u, v, o) => { const p = f(u, v); o[0] = p[0]; o[1] = p[1]; o[2] = p[2]; }, null);
  sheet((u, v) => { const z = lerp(0.68, RB.nose - 0.08, v), x = lerp(-1, 1, u) * (halfW(z) - 0.05); return [x, hoodH(z) - 0.045, z]; }, 6);
  sheet((u, v) => { const x = lerp(-0.62, 0.62, u); return [x, RB.roof + 0.002, lerp(RB.tail + 0.10, 0.32, v)]; }, 6);
  sheet((u, v) => [lerp(-0.60, 0.60, u), lerp(0.56, 1.08, v), RB.nose - 0.115]);
  sheet((u, v) => [lerp(-0.70, 0.70, u), lerp(0.62, B - 0.02, v), RB.tail + 0.045]);
  // Floor: low between the axles, over the wheels behind
  const w = RB.W - 0.04;
  for (const [z0, z1, h, x] of [[ZR + 0.56, ZF - 0.62, RB.sill - 0.01, w], [RB.tail + 0.05, ZR + 0.56, 0.86, 0.565], [ZF - 0.62, RB.nose - 0.12, 0.84, 0.40]]) sheet((u, v) => [lerp(-x, x, u), h, lerp(z0, z1, v)], 1);
  sheet((u, v) => [lerp(-w, w, u), lerp(RB.sill - 0.01, 0.86, v), ZR + 0.56], 1);
  sheet((u, v) => [lerp(-w, w, u), lerp(RB.sill - 0.01, 1.17, v), ZF - 0.60], 1);
  k.sym(() => sheet((u, v) => [lerp(0.55, w, u), 1.060, lerp(RB.tail + 0.05, ZR + 0.40, v)], 1));
}
