import { curve, Kit, lerp, Look, rounded, smooth, Surface, V2, V3 } from './panelMesher';
import {
  AMBER, bashPlate, BodySinks, bowlLamp, bumperBadge, CHROME, facing, flip, GLOSS, headlamp, lettering, PLASTIC, PLASTIC_DARK, pointOn, projector,
  RUBBER, SATIN, tailLamp, well
} from './truckBody';
import { TruckAtlas } from './truckMaterials';
import { TruckShape } from './truckShape';

/** Nose and tail of the Mitsubishi L200 (2019 facelift): the "Dynamic Shield" face and tall upright rear lamps. */

const RED_LENS: Look = { color: 0x8e0f0f, rough: 0.15, metal: 0, dirt: 0.3 };

/** Three diamonds meeting at a point. */
function diamonds(k: Kit, S: BodySinks, f: Surface, h: number, a: number, off: number, out: V3): void {
  k.to(S.parts, CHROME);
  const c = Math.cos(Math.PI / 6);
  for (const t of [0, (Math.PI * 2) / 3, (-Math.PI * 2) / 3]) {
    const e = a * 0.035;
    const p: V2[] = [[0, e], [a * 0.5, a * c], [0, 2 * a * c - e], [-a * 0.5, a * c]];
    k.panel(f, p.map(([x, y]): V2 => [x * Math.cos(t) - y * Math.sin(t), h + x * Math.sin(t) + y * Math.cos(t)]), {
      du: 9, dv: 9, step: 9, r: 0.0025, depth: 0.012, seg: 2, off, out
    });
  }
}

/** Mirrors only the left half of a face onto the right one. */
const both = (l: V2[]): V2[] => [...l, ...flip(l).reverse()];

export function l200Front(k: Kit, S: BodySinks, T: TruckShape, A: TruckAtlas): void {
  const F: V3 = [0, 0, 1];
  const base = T.wrap();
  const P = T.plan;
  const sBack = P.sAtZ(T.zF + 0.50);
  const sLow = P.sAtZ(T.zF + 0.545);
  const sArch = P.sAtZ(T.zF + T.archR + 0.004);
  const sTop = P.sAtZ(T.zF + T.archR + 0.028);
  const blend = (s: number): number => smooth(sLow + 0.05, sLow - 0.36, s);
  const bo = (s: number, h: number): number => 0.052 * smooth(0.43, 0.54, h) * smooth(0.95, 0.74, h) * blend(s) + 0.002;
  const bmp = T.wrap(bo);
  // The black centre narrows from the lamps down to the skid plate
  const edge = curve([[0.44, 0.452], [0.52, 0.470], [0.62, 0.512], [0.74, 0.556], [0.86, 0.592], [0.94, 0.604], [1.03, 0.606]]);
  const lampLow = (s: number): number => 0.872 + 0.052 * smooth(0.80, 0.62, s);

  // --- Painted cheeks with an upright lamp housing in each ---
  const pod = rounded([[0.648, 0.535, 0.025], [0.782, 0.555, 0.03], [0.828, 0.800, 0.03], [0.702, 0.812, 0.025]], 5);
  const cheek: V2[] = [];
  for (let i = 0; i <= 14; i++) { const h = lerp(lampLow(0.6) - 0.004, 0.462, i / 14); cheek.push([edge(h), h]); }
  for (let i = 1; i <= 12; i++) { const s = lerp(edge(0.462), sArch, i / 12); cheek.push([s, 0.462 + 0.022 * smooth(0.6, sArch, s)]); }
  cheek.push(...T.arch(T.zF, 0.016, 0.484, 24).filter((p) => p[0] > T.zF && p[1] < 0.80).map((p): V2 => [P.sAtZ(p[0]) + 0.002, p[1]]));
  cheek.push([sTop, 0.842]);
  for (let i = 0; i <= 12; i++) { const s = lerp(sLow, 0.615, i / 12); cheek.push([s, lampLow(s) - 0.004]); }
  k.sym(() => {
    k.to(S.paint);
    k.panel(bmp, cheek, { holes: [pod], du: 0.06, dv: 0.04, gap: 0.002, r: 0.008, depth: 0.045, seg: 2, out: F, fineU: [[sArch - 0.10, sArch, 0.022]] });
    k.to(S.parts, GLOSS);
    well(k, bmp, pod, 0.045, F);
    k.bead(bmp, pod, 0.014, 0.006, { closed: true, off: -0.001, out: F });
    const at = (s: number, h: number): V3 => pointOn(T.wrap((a, b) => bo(a, b) - 0.026), s, h);
    // Indicator above, fog lamp below
    k.to(S.parts, AMBER);
    k.panel(T.wrap((s, h) => bo(s, h) - 0.024), rounded([[0.712, 0.715, 0.015], [0.790, 0.712, 0.015], [0.802, 0.782, 0.015], [0.718, 0.790, 0.015]], 3), { r: 0.006, depth: 0.02, out: F });
    k.use(CHROME).bead(T.wrap((s, h) => bo(s, h) - 0.014), [[0.690, 0.697], [0.796, 0.690]], 0.008, 0.008, { out: F });
    const c = at(0.733, 0.626);
    facing(k, c, 0.36, 0, () => bowlLamp(k, S, 0.040));
    facing(k, c, 0.36, 0, () => k.to(S.glass, { color: 0xcfe2f5, rough: 0.02, metal: 0, alpha: 0.14 }).lathe([[0, 0.020], [0.02, 0.0185], [0.042, 0.012]], 16));
  });

  // --- Shield: gloss black, grille above, intake below ---
  const shield = T.wrap((s, h) => bo(s, h) - 0.010);
  const side: V2[] = [];
  for (let i = 0; i <= 14; i++) { const h = lerp(0.458, 1.030, i / 14); side.push([edge(h) + 0.012, h]); }
  const mouth = rounded(([[-0.505, 0.835, 0.02], [0.505, 0.835, 0.02], [0.560, 1.008, 0.02], [-0.560, 1.008, 0.02]]), 4);
  const intake = rounded([[-0.395, 0.505, 0.02], [0.395, 0.505, 0.02], [0.462, 0.668, 0.025], [-0.462, 0.668, 0.025]], 5);
  k.to(S.parts, GLOSS);
  k.panel(shield, both(side), { holes: [mouth, intake], du: 0.07, dv: 0.05, r: 0.006, depth: 0.045, out: F });
  k.use(PLASTIC_DARK);
  well(k, shield, mouth, 0.055, F);
  well(k, shield, intake, 0.075, F);
  k.use(PLASTIC);
  for (let i = 0; i < 4; i++) {
    const h = 0.535 + i * 0.034;
    const w = lerp(0.395, 0.462, (h - 0.505) / 0.163) - 0.008;
    k.bead(shield, [[-w, h], [w, h]], 0.013, 0.018, { off: -0.042, out: F, step: 0.09 });
  }
  // Work light bar tucked into the intake
  k.use(PLASTIC_DARK);
  const zl = pointOn(shield, 0, 0.605)[2] - 0.020;
  k.at(0, 0.604, zl, () => k.pillow(0.50, 0.044, 0.050, 0.010, 1));
  k.to(S.bar);
  for (let i = -5; i <= 5; i++) k.at(i * 0.043, 0.604, zl + 0.026, () => k.box(0.036, 0.026, 0.004, 0, 0, 0, 0.002));
  // Grille: two bright bars that run out into the lamps, dark slats in between
  const bar = (h: number, w: number, d: number, off: number, look: Look, from = 0): void => {
    k.to(S.parts, look);
    const e = lerp(0.505, 0.560, (h - 0.835) / 0.173) + 0.006;
    for (const g of [-1, 1]) {
      const p: V2[] = [];
      for (let i = 0; i <= 9; i++) p.push([g * lerp(from, e, i / 9), h]);
      k.bead(shield, p, w, d, { off, out: F, step: 0.08 });
    }
  };
  for (const h of [0.862, 0.921, 0.945, 0.996]) bar(h, 0.010, 0.012, -0.032, PLASTIC_DARK);
  bar(0.892, 0.021, 0.016, -0.010, CHROME, 0.068);
  bar(0.971, 0.021, 0.016, -0.010, CHROME, 0.050);
  // Emblem on its own carrier
  const eh = 0.920;
  k.use(GLOSS).panel(shield, rounded([[-0.062, 0.848, 0.02], [0.062, 0.848, 0.02], [0.078, 0.905, 0.02], [0.036, 1.004, 0.02], [-0.036, 1.004, 0.02], [-0.078, 0.905, 0.02]], 4), { du: 0.1, dv: 0.1, r: 0.006, depth: 0.05, off: -0.004, out: F });
  diamonds(k, S, shield, eh, 0.043, 0.008, F);
  bumperBadge(k, S, shield, 0.748, A, 1, F);

  // --- Chrome blades: out of the lamps, down and inwards along the shield ---
  k.sym(() => {
    k.to(S.parts, CHROME);
    const N = 26;
    const w = (h: number): number => lerp(0.016, 0.046, smooth(0.50, 0.80, h)) * smooth(0.985, 0.90, h) + 0.004;
    const f: Surface = (u, v, o) => {
      const h = lerp(0.478, 0.925, v);
      const a = edge(h) - 0.004;
      const m = 1 - (2 * u - 1) ** 2;
      T.wrap((s, y) => bo(s, y) + 0.004 + 0.013 * m)(a + w(h) * u, h, o);
    };
    k.patch(6, N, f, [0.3, 0, 1]);
  });

  // Skid plate
  k.to(S.parts, SATIN);
  const val = T.wrap((s, h) => 0.044 * smooth(0.36, 0.45, h) * smooth(sLow, sLow - 0.35, s) - 0.016);
  const vl: V2[] = [];
  for (let i = 0; i <= 24; i++) { const s = lerp(-0.78, 0.78, i / 24); vl.push([s, 0.366 + 0.085 * smooth(0.40, 0.78, Math.abs(s))]); }
  for (let i = 24; i >= 0; i--) { const s = lerp(-0.78, 0.78, i / 24); vl.push([s, 0.470 + 0.006 * smooth(0.5, 0.78, Math.abs(s))]); }
  k.panel(val, vl, { du: 0.08, dv: 0.03, r: 0.006, depth: 0.03, out: F });
  bashPlate(k, S, T, 0.42, 0.412);

  // Painted strip closing the gap to the bonnet
  k.to(S.paint);
  const strip: V2[] = [];
  const se = 0.88;
  for (let i = 0; i <= 30; i++) { const q = lerp(-se, se, i / 30); strip.push([q, 1.032 + 0.006 * smooth(0.55, 0.62, Math.abs(q))]); }
  for (let i = 30; i >= 0; i--) { const q = lerp(-se, se, i / 30); strip.push([q, 1.064 - 0.006 * smooth(0.5, se, Math.abs(q))]); }
  k.panel(base, strip, { du: 0.08, dv: 0.03, r: 0.004, depth: 0.03, out: F });

  // --- Headlamps: slim, swept back, set high ---
  const low: V2[] = [];
  for (let i = 0; i <= 8; i++) { const s = lerp(0.618, sLow - 0.03, i / 8); low.push([s, lampLow(s) + 0.002]); }
  const lamp = [...low, ...rounded([[sLow - 0.004, 0.874, 0.02], [sBack - 0.005, 1.012, 0.025], [0.86, 1.033, 0.10], [0.612, 1.030, 0.012], [0.612, 0.960]], 5)];
  k.sym(() => headlamp(k, S, T, lamp, () => {
    const at = (s: number, h: number, d: number): V3 => pointOn(T.wrap(() => -d), s, h);
    facing(k, at(0.800, 0.958, 0.044), 0.30, 0, () => projector(k, S, 0.033, true));
    facing(k, at(0.692, 0.972, 0.046), 0.14, 0, () => projector(k, S, 0.027, true));
    // Daytime light along the lower edge
    k.to(S.head);
    k.bead(T.wrap(() => -0.020), rounded([[0.632, 0.946], [0.71, 0.912, 0.05], [0.80, 0.894, 0.05], [sLow - 0.035, 0.900, 0.03], [sBack - 0.045, 0.985]], 5), 0.012, 0.010, { out: [0.2, 0, 1], step: 0.03 });
    k.to(S.parts, CHROME);
    k.bead(T.wrap(() => -0.030), [[0.625, 1.012], [0.86, 1.014], [sBack - 0.06, 1.0]], 0.014, 0.008, { out: [0.2, 0, 1], step: 0.04 });
    k.use(AMBER);
    k.panel(T.wrap(() => -0.040), rounded([[0.885, 0.925, 0.012], [sLow - 0.055, 0.925, 0.012], [sBack - 0.07, 0.985, 0.012], [0.890, 0.992, 0.012]], 3), { r: 0.004, depth: 0.02, out: [0.6, 0, 1] });
  }));
}

export function l200Rear(k: Kit, S: BodySinks, T: TruckShape, A: TruckAtlas): void {
  const B: V3 = [0, 0, -1];
  const P = T.plan;
  const L = P.length;
  const tl = T.zR - T.tailLen;
  const w = 0.700;
  const hTop = T.railH - 0.008;
  // Tailgate: a flat centre between two creases, with a lip that ends as a spoiler
  const gate = T.tail((u, h) => {
    const x = Math.abs(u);
    const field = smooth(0.655, 0.615, x) * smooth(0.790, 0.830, h) * smooth(1.085, 1.055, h);
    return -0.014 * field + 0.006 * smooth(1.090, 1.110, h) + 0.016 * smooth(1.205, 1.250, h);
  });
  k.to(S.paint);
  k.panel(gate, rounded([[-w, 0.742, 0.012], [w, 0.742, 0.012], [w, hTop, 0.012], [-w, hTop, 0.012]], 3), {
    du: 0.10, dv: 0.05, gap: 0.004, r: 0.006, depth: 0.05, out: B,
    fineU: [[0.60, 0.67, 0.0125], [-0.67, -0.60, 0.0125]], fineV: [[0.78, 0.84, 0.0125], [1.045, 1.120, 0.0125], [1.195, 1.25, 0.012]]
  });
  k.to(S.parts, CHROME);
  const hh = 1.158;
  k.at(0, hh, pointOn(gate, 0, hh)[2] - 0.004, () => k.pillow(0.225, 0.050, 0.024, 0.012, 2));
  k.use(PLASTIC_DARK);
  k.at(0, hh - 0.016, pointOn(gate, 0, hh)[2] - 0.014, () => k.pillow(0.180, 0.014, 0.012, 0.004, 1));
  diamonds(k, S, gate, 0.965, 0.052, 0.006, B);
  k.to(S.parts, CHROME);
  lettering(k, gate, 'L200', 0.062, 0.056, 0.080, 0.006, (x, y) => [0.43 - x, 0.868 + y], B, 0.0018);
  k.to(S.decal).panel(gate, [[-0.585, 0.822], [-0.385, 0.822], [-0.385, 0.920], [-0.585, 0.920]], { du: 0.2, dv: 0.2, r: 0, depth: 0, off: 0.002, out: B, uvRect: [-0.385, 0.822, -0.585, 0.920], atlas: A.badge });

  // --- Tall lamps down the corners ---
  const s0 = P.sAtZ(tl + 0.200) + 0.004;
  const s1 = L - 0.708;
  const lo = 0.800;
  const lamp = rounded([[s0 + 0.012, lo, 0.02], [s0, T.railH - 0.014, 0.02], [s1, T.railH - 0.014, 0.02], [s1, lo, 0.02]], 4);
  k.sym(() => {
    tailLamp(k, S, T, lamp, s0, s1, lo, T.railH - 0.014);
    k.to(S.paint);
    k.panel(T.wrap(), [[P.sAtZ(tl + 0.10), 0.742], [P.sAtZ(tl + 0.10), lo - 0.004], [s1, lo - 0.004], [s1, 0.742]], { du: 0.03, dv: 0.05, gap: 0.0015, r: 0.005, depth: 0.02, out: [0.5, 0, -1] });
  });

  // --- Step bumper: painted corners, black step in the middle ---
  const bt = 0.728;
  const near = (s: number): number => smooth(P.sAtZ(tl + 0.42), P.sAtZ(tl + 0.18), s);
  const bo = (s: number, h: number): number => (0.055 + 0.020 * (1 - ((h - 0.640) / 0.12) ** 2)) * near(s);
  const bmp = T.wrap(bo);
  const sb = P.sAtZ(tl + 0.40);
  const sm = P.sAtX(0.60, true);
  k.sym(() => {
    k.to(S.paint);
    k.panel(bmp, rounded([[sb, 0.560, 0.03], [sb, bt, 0.02], [sm, bt], [sm + 0.05, 0.508], [sm - 0.05, 0.508, 0.05]], 5), { du: 0.04, dv: 0.025, r: 0.010, depth: 0.05, seg: 2, out: B });
    k.to(S.parts, PLASTIC);
    k.panel(T.wrap((s, h) => bo(s, h) - 0.004), rounded([[sm + 0.002, bt], [L, bt], [L, 0.500], [sm + 0.052, 0.500]], 3), { du: 0.06, dv: 0.03, r: 0.006, depth: 0.05, out: B });
    k.patch(22, 1, (u, v, o) => {
      const p = pointOn(bmp, lerp(sb + 0.02, L, u), bt);
      const q = pointOn(T.wrap(() => -0.05), lerp(sb + 0.02, L, u), bt);
      o[0] = lerp(p[0], q[0], v * 0.98 + 0.02);
      o[1] = bt + 0.001;
      o[2] = lerp(p[2], q[2], v * 0.98 + 0.02);
    }, [0, 1, 0]);
    k.use(RUBBER);
    for (let i = 0; i < 3; i++) k.box(0.42, 0.008, 0.014, 0.50, bt + 0.004, tl + 0.012 + i * 0.024, 0.003);
    k.use(RED_LENS);
    k.panel(bmp, rounded([[P.sAtX(0.80, true), 0.560, 0.008], [P.sAtX(0.80, true), 0.592, 0.008], [P.sAtX(0.66, true), 0.592, 0.008], [P.sAtX(0.66, true), 0.560, 0.008]], 3), { r: 0.002, depth: 0.003, off: 0.004, out: B });
  });
  bumperBadge(k, S, T.tail((u, h) => bo(L - Math.abs(u), h) + 0.004), 0.622, A, -1, B);
}
