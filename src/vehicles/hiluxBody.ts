import { curve, Kit, lerp, Look, rounded, smooth, Surface, V2, V3 } from './panelMesher';
import {
  AMBER, bashPlate, BodySinks, bowlLamp, bumperBadge, CHROME, facing, flip, GLOSS, headlamp, lettering, PLASTIC, PLASTIC_DARK, pointOn, projector,
  RUBBER, SATIN, tailLamp, well
} from './truckBody';
import { TruckAtlas } from './truckMaterials';
import { TruckShape } from './truckShape';

/** Nose and tail of the Toyota Hilux (2020 facelift): one tall grille from the bonnet to the skid plate, slim lamps beside it. */

const RED_LENS: Look = { color: 0x8e0f0f, rough: 0.15, metal: 0, dirt: 0.3 };
const FRAME: Look = { color: 0x565b61, rough: 0.30, metal: 0.9, dirt: 0.5 };

/** Three ovals: a wide one, an upright one and a small flat one inside. */
function ovals(k: Kit, S: BodySinks, f: Surface, h: number, a: number, off: number, sgn: 1 | -1): void {
  const p = pointOn(f, 0, h), q = pointOn(f, 0, h + 0.05), z = (y: number): number => lerp(p[2], q[2], (y - h) / 0.05) + sgn * off;
  k.to(S.parts, CHROME);
  const ring = (rx: number, ry: number, dy: number, r: number): void =>
    k.tube(Array.from({ length: 30 }, (_, i): V3 => { const t = (i / 30) * 6.2832, y = h + dy + Math.sin(t) * ry; return [Math.cos(t) * rx, y, z(y)]; }), r, 6, { closed: true });
  ring(a, a * 0.66, 0, a * 0.085);
  ring(a * 0.30, a * 0.62, a * 0.01, a * 0.070);
  ring(a * 0.70, a * 0.235, a * 0.36, a * 0.070);
}

const both = (l: V2[]): V2[] => [...l, ...flip(l).reverse()];

export function hiluxFront(k: Kit, S: BodySinks, T: TruckShape, A: TruckAtlas): void {
  const F: V3 = [0, 0, 1], P = T.plan;
  const sBack = P.sAtZ(T.zF + 0.50), sLow = P.sAtZ(T.zF + 0.575);
  const sArch = P.sAtZ(T.zF + T.archR + 0.004), sTop = P.sAtZ(T.zF + T.archR + 0.028);
  const bo = (s: number, h: number): number => 0.058 * smooth(0.46, 0.57, h) * smooth(1.00, 0.78, h) * smooth(sLow + 0.05, sLow - 0.40, s) + 0.002;
  const bmp = T.wrap(bo);
  // Waisted: as wide as the gap between the lamps above, drawn in under them, widest above the skid plate
  const edge = curve([[0.46, 0.560], [0.53, 0.622], [0.62, 0.650], [0.72, 0.618], [0.84, 0.572], [0.92, 0.575], [1.06, 0.585]]);
  const lampLow = (s: number): number => 0.948 - 0.024 * smooth(0.62, 0.86, s);

  // --- Painted corners with a black fog lamp housing ---
  const pod = rounded([[0.712, 0.548, 0.02], [0.800, 0.572, 0.03], [0.838, 0.770, 0.02], [0.752, 0.700, 0.04]], 5);
  const cheek: V2[] = [];
  for (let i = 0; i <= 16; i++) { const h = lerp(lampLow(0.6) - 0.004, 0.492, i / 16); cheek.push([edge(h) + 0.012, h]); }
  for (let i = 1; i <= 12; i++) { const s = lerp(edge(0.492) + 0.012, sArch, i / 12); cheek.push([s, 0.492 + 0.020 * smooth(0.6, sArch, s)]); }
  cheek.push(...T.arch(T.zF, 0.016, 0.512, 24).filter((p) => p[0] > T.zF && p[1] < 0.82).map((p): V2 => [P.sAtZ(p[0]) + 0.002, p[1]]));
  cheek.push([sTop, 0.872]);
  for (let i = 0; i <= 12; i++) { const s = lerp(sLow, edge(0.94) + 0.014, i / 12); cheek.push([s, lampLow(s) - 0.004]); }
  k.sym(() => {
    k.to(S.paint);
    k.panel(bmp, cheek, { holes: [pod], du: 0.06, dv: 0.04, gap: 0.002, r: 0.008, depth: 0.045, seg: 2, out: F, fineU: [[sArch - 0.10, sArch, 0.022]] });
    k.to(S.parts, PLASTIC);
    well(k, bmp, pod, 0.045, F);
    k.bead(bmp, pod, 0.016, 0.007, { closed: true, off: -0.001, out: F });
    // Bright blade up the outer side of the housing
    k.use(SATIN).bead(T.wrap((s, h) => bo(s, h) - 0.012), [[0.796, 0.590], [0.822, 0.745]], 0.016, 0.014, { out: F, step: 0.03 });
    const c = pointOn(T.wrap((s, h) => bo(s, h) - 0.028), 0.757, 0.620);
    facing(k, c, 0.34, 0, () => bowlLamp(k, S, 0.037));
    facing(k, c, 0.34, 0, () => k.to(S.glass, { color: 0xcfe2f5, rough: 0.02, metal: 0, alpha: 0.14 }).lathe([[0, 0.020], [0.02, 0.0185], [0.039, 0.012]], 16));
  });

  // --- Grille ---
  const shield = T.wrap((s, h) => bo(s, h) - 0.004);
  const rim = (g: number, h0: number, h1: number): V2[] => { const l: V2[] = []; for (let i = 0; i <= 18; i++) { const h = lerp(h0, h1, i / 18); l.push([edge(h) - g, h]); } return both(l); };
  const mouth = rim(0.030, 0.505, 1.036);
  k.to(S.parts, GLOSS).panel(shield, rim(-0.010, 0.478, 1.058), { holes: [mouth], du: 0.07, dv: 0.05, r: 0.006, depth: 0.045, out: F });
  k.use(PLASTIC_DARK);
  well(k, shield, mouth, 0.075, F);
  // Broad metallic frame round all of it
  k.use(FRAME).bead(shield, rim(0.010, 0.488, 1.049), 0.030, 0.016, { closed: true, out: F, step: 0.05 });
  const bar = (h: number, w: number, d: number, off: number, look: Look, n = 14): void => {
    const e = edge(h) - 0.032;
    k.use(look).bead(shield, Array.from({ length: n + 1 }, (_, i): V2 => [lerp(-e, e, i / n), h]), w, d, { off, out: F, step: 0.1 });
  };
  // Upper half: heavy horizontal blades; lower half: a finer grid
  for (const h of [0.878, 0.921, 0.964, 1.007]) bar(h, 0.026, 0.026, -0.044, GLOSS);
  bar(0.826, 0.046, 0.030, -0.030, FRAME);
  for (const h of [0.540, 0.576, 0.612, 0.648, 0.684, 0.720, 0.756, 0.786]) bar(h, 0.012, 0.014, -0.056, PLASTIC);
  k.use(PLASTIC);
  for (let i = -8; i <= 8; i++) { const x = i * 0.068; k.bead(shield, [[x, 0.512], [x, 0.798]], 0.009, 0.010, { off: -0.060, out: F, step: 0.12 }); }
  k.use(PLASTIC_DARK).at(0, 0.944, pointOn(shield, 0, 0.944)[2] - 0.020, () => k.pillow(0.250, 0.150, 0.030, 0.012, 2, (q) => { const e = Math.abs(q[0]) / 0.125; q[1] *= Math.sqrt(1 - 0.62 * e * e); }));
  ovals(k, S, shield, 0.944, 0.084, 0.002, 1);
  bumperBadge(k, S, shield, 0.722, A, 1, F);
  // Work light bar low in the grille
  const zl = pointOn(shield, 0, 0.575)[2] - 0.030;
  k.to(S.parts, PLASTIC_DARK).at(0, 0.574, zl, () => k.pillow(0.50, 0.044, 0.050, 0.010, 1));
  k.to(S.bar);
  for (let i = -5; i <= 5; i++) k.at(i * 0.043, 0.574, zl + 0.026, () => k.box(0.036, 0.026, 0.004, 0, 0, 0, 0.002));

  // --- Skid plate and painted lip above ---
  k.to(S.parts, SATIN);
  const val = T.wrap((s, h) => 0.052 * smooth(0.39, 0.48, h) * smooth(sLow, sLow - 0.35, s) - 0.012), vl: V2[] = [];
  for (let i = 0; i <= 24; i++) { const s = lerp(-0.74, 0.74, i / 24); vl.push([s, 0.398 + 0.085 * smooth(0.38, 0.74, Math.abs(s))]); }
  for (let i = 24; i >= 0; i--) { const s = lerp(-0.74, 0.74, i / 24); vl.push([s, 0.488 + 0.010 * smooth(0.5, 0.74, Math.abs(s))]); }
  k.panel(val, vl, { du: 0.08, dv: 0.03, r: 0.006, depth: 0.03, out: F });
  bashPlate(k, S, T, 0.42, 0.442);

  // Painted strip closing the gap to the bonnet
  k.to(S.paint);
  const strip: V2[] = [], se = 0.86;
  for (let i = 0; i <= 30; i++) strip.push([lerp(-se, se, i / 30), 1.062]);
  for (let i = 30; i >= 0; i--) { const q = lerp(-se, se, i / 30); strip.push([q, 1.094 - 0.006 * smooth(0.5, se, Math.abs(q))]); }
  k.panel(T.wrap(), strip, { du: 0.08, dv: 0.03, r: 0.004, depth: 0.03, out: F });

  // --- Headlamps: a long slim wedge, two square projectors over a stepped light guide ---
  const low: V2[] = [];
  for (let i = 0; i <= 8; i++) { const s = lerp(0.606, sLow - 0.03, i / 8); low.push([s, lampLow(s) + 0.002]); }
  const lamp = [...low, ...rounded([[sLow - 0.004, 0.924, 0.02], [sBack - 0.004, 1.046, 0.02], [0.84, 1.061, 0.10], [0.602, 1.058, 0.012], [0.600, 0.985]], 5)];
  k.sym(() => headlamp(k, S, T, lamp, () => {
    const at = (s: number, h: number, d: number): V3 => pointOn(T.wrap(() => -d), s, h);
    facing(k, at(0.686, 1.012, 0.046), 0.14, 0, () => projector(k, S, 0.026, true));
    facing(k, at(0.782, 1.008, 0.046), 0.28, 0, () => projector(k, S, 0.026, true));
    k.to(S.head);
    k.bead(T.wrap(() => -0.018), rounded([[0.622, 1.045], [0.622, 0.968, 0.015], [0.74, 0.956, 0.04], [0.84, 0.944, 0.04], [sLow - 0.035, 0.944, 0.03], [sBack - 0.045, 1.025]], 5), 0.013, 0.010, { out: [0.2, 0, 1], step: 0.03 });
    k.to(S.parts, CHROME);
    k.bead(T.wrap(() => -0.030), [[0.64, 1.047], [0.84, 1.048], [sBack - 0.06, 1.035]], 0.010, 0.008, { out: [0.2, 0, 1], step: 0.04 });
    k.use(AMBER);
    k.panel(T.wrap(() => -0.038), rounded([[0.858, 0.962, 0.008], [sLow - 0.052, 0.960, 0.008], [sLow - 0.066, 0.990, 0.008], [0.860, 0.992, 0.008]], 3), { r: 0.004, depth: 0.02, out: [0.6, 0, 1] });
  }));
}

export function hiluxRear(k: Kit, S: BodySinks, T: TruckShape, A: TruckAtlas): void {
  const B: V3 = [0, 0, -1], P = T.plan, L = P.length, tl = T.zR - T.tailLen, w = 0.708, hTop = T.railH - 0.008;
  // Tailgate: plain face, one broad pressed band across it, a spoiler lip on top
  const gate = T.tail((u, h) => {
    const band = smooth(0.645, 0.620, Math.abs(u)) * smooth(0.835, 0.858, h) * smooth(1.020, 0.997, h);
    return -0.013 * band + 0.007 * smooth(1.13, 1.155, h) + 0.016 * smooth(1.235, 1.28, h);
  });
  k.to(S.paint);
  k.panel(gate, rounded([[-w, 0.772, 0.012], [w, 0.772, 0.012], [w, hTop, 0.012], [-w, hTop, 0.012]], 3), {
    du: 0.10, dv: 0.05, gap: 0.004, r: 0.006, depth: 0.05, out: B,
    fineU: [[0.61, 0.655, 0.0125], [-0.655, -0.61, 0.0125]], fineV: [[0.825, 0.865, 0.0125], [0.99, 1.03, 0.0125], [1.12, 1.165, 0.0125], [1.23, 1.285, 0.0125]]
  });
  // Handle in a black garnish, the emblem above the band
  const hh = 1.196;
  k.to(S.parts, GLOSS).at(0, hh, pointOn(gate, 0, hh)[2] - 0.004, () => k.pillow(0.300, 0.058, 0.026, 0.012, 2));
  k.use(PLASTIC_DARK).at(0, hh - 0.014, pointOn(gate, 0, hh)[2] - 0.016, () => k.pillow(0.200, 0.016, 0.012, 0.004, 1));
  ovals(k, S, gate, 1.088, 0.062, 0.006, -1);
  k.to(S.parts, { color: 0x1a1c1f, rough: 0.35, metal: 0.4, dirt: 0.4 });
  lettering(k, gate, 'HILUX', 0.112, 0.072, 0.152, 0.006, (x, y) => [0 - x, 0.927 + y], B, 0.002);
  k.to(S.decal).panel(gate, [[-0.61, 1.055], [-0.41, 1.055], [-0.41, 1.153], [-0.61, 1.153]], { du: 0.2, dv: 0.2, r: 0, depth: 0, off: 0.002, out: B, uvRect: [-0.41, 1.055, -0.61, 1.153], atlas: A.badge });

  const s0 = P.sAtZ(tl + 0.185) + 0.004, s1 = L - 0.716, lo = 0.826, hi = T.railH - 0.014;
  const lamp = rounded([[s0 + 0.004, lo, 0.02], [s0, hi, 0.02], [s1, hi, 0.02], [s1, lo, 0.02]], 4);
  k.sym(() => {
    tailLamp(k, S, T, lamp, s0, s1, lo, hi);
    k.to(S.paint);
    k.panel(T.wrap(), [[P.sAtZ(tl + 0.10), 0.745], [P.sAtZ(tl + 0.10), lo - 0.004], [s1, lo - 0.004], [s1, 0.745]], { du: 0.03, dv: 0.05, gap: 0.0015, r: 0.005, depth: 0.02, out: [0.5, 0, -1] });
  });

  // --- Bumper: dark metal ends, a low step cut into the middle ---
  const bt = 0.752, near = (s: number): number => smooth(P.sAtZ(tl + 0.42), P.sAtZ(tl + 0.18), s);
  const bo = (s: number, h: number): number => (0.060 + 0.016 * (1 - ((h - 0.665) / 0.12) ** 2)) * near(s);
  const bmp = T.wrap(bo), sb = P.sAtZ(tl + 0.40), sm = P.sAtX(0.46, true);
  k.sym(() => {
    k.to(S.parts, FRAME);
    k.panel(bmp, rounded([[sb, 0.590, 0.03], [sb, bt, 0.02], [sm, bt, 0.01], [sm + 0.04, 0.545, 0.02], [sm - 0.10, 0.535, 0.05]], 5), { du: 0.04, dv: 0.025, r: 0.010, depth: 0.05, seg: 2, out: B });
    k.use(PLASTIC);
    k.panel(T.wrap((s, h) => bo(s, h) - 0.012), rounded([[sm + 0.002, bt - 0.012], [L, bt - 0.012], [L, 0.530], [sm + 0.042, 0.530]], 3), { du: 0.06, dv: 0.03, r: 0.006, depth: 0.05, out: B });
    k.patch(22, 1, (u, v, o) => {
      const s = lerp(sb + 0.02, L, u), p = pointOn(bmp, s, bt), q = pointOn(T.wrap(() => -0.05), s, bt);
      o[0] = lerp(p[0], q[0], v * 0.98 + 0.02);
      o[1] = bt + 0.001 - 0.012 * smooth(sm - 0.02, sm + 0.02, s);
      o[2] = lerp(p[2], q[2], v * 0.98 + 0.02);
    }, [0, 1, 0]);
    k.use(RUBBER);
    for (let i = 0; i < 3; i++) k.box(0.30, 0.008, 0.014, 0.64, bt + 0.004, tl + 0.022 + i * 0.024, 0.003);
    k.use(RED_LENS);
    k.panel(bmp, rounded([[P.sAtX(0.80, true), 0.575, 0.008], [P.sAtX(0.80, true), 0.607, 0.008], [P.sAtX(0.64, true), 0.607, 0.008], [P.sAtX(0.64, true), 0.575, 0.008]], 3), { r: 0.002, depth: 0.003, off: 0.004, out: B });
  });
  bumperBadge(k, S, T.tail((u, h) => bo(L - Math.abs(u), h) - 0.006), 0.655, A, -1, B);
}
