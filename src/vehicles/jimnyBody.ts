import { Kit, lerp, Look, rounded, Surface, V2, V3 } from './panelMesher';
import { AMBER, BodySinks, bowlLamp, CHROME, flip, GAP, GLOSS, PLASTIC, PLASTIC_DARK, RUBBER, SATIN, well } from './truckBody';
import { halfAt, J, jimnyArch, pillarZ } from './jimnyShape';
import type { TruckShape } from './truckShape';
import type { TruckAtlas } from './truckMaterials';

const LEFT: V3 = [1, 0, 0], FRONT: V3 = [0, 0, 1], BACK: V3 = [0, 0, -1], UP: V3 = [0, 1, 0];
const WINDOW: Look = { color: 0x04080b, rough: 0.02, metal: 0, alpha: 0.42 };

/** Corner of the body seen from above: a quarter round of 6 cm at both ends */
const corner = (z: number): number => { const c = Math.min(1, Math.max(0, J.tail + 0.06 - z, z - J.nose + 0.06) / 0.06); return 0.06 * (1 - Math.sqrt(1 - c * c)); };
const side: Surface = (z, h, o) => { o[0] = halfAt(h) - corner(z); o[1] = h; o[2] = z; };
const bonnetH = (z: number): number => 1.048 - 0.034 * Math.max(0, (z - 0.55) / 1.05);
const shoulderH = (z: number): number => bonnetH(z) - 0.050;
/** Clamshell bonnet: flat, rolling over the edge down to the side of the wing */
const bonnet: Surface = (x, z, o) => {
  const a = Math.abs(x), e = Math.max(0, a - 0.655) / 0.08, f = Math.max(0, z - J.nose + 0.05) / 0.05;
  o[0] = x; o[2] = z;
  o[1] = bonnetH(z) + 0.012 * (1 - (a / 0.7) ** 2) + 0.010 * Math.max(0, 1 - ((a - 0.36) / 0.05) ** 2) * Math.min(1, Math.max(0, (J.nose - 0.1 - z) / 0.1)) - 0.05 * e * e - 0.035 * f * f;
};
const roof: Surface = (x, z, o) => {
  const e = Math.max(0, Math.abs(x) - 0.57) / 0.075, f = Math.max(0, z - 0.19) / 0.08, r = Math.max(0, J.tail + 0.06 - z) / 0.06;
  o[0] = x; o[2] = z;
  o[1] = J.roof + 0.022 * (1 - (x / 0.65) ** 2) - 0.03 * (e * e + f * f + r * r);
};
const screen: Surface = (x, h, o) => { o[0] = x; o[1] = h; o[2] = pillarZ(h) + 0.01 + 0.05 * (1 - Math.min(1, Math.abs(x) / (halfAt(h) - 0.05)) ** 2); };
const face: Surface = (x, h, o) => { o[0] = x; o[1] = h; o[2] = J.nose - 0.004 - 0.035 * (x / 0.7) ** 4 - 0.03 * (0.95 - h); };
const tailZ = (h: number): number => J.tail + 0.045 * Math.max(0, h - J.belt);
const tail: Surface = (x, h, o) => { o[0] = x; o[1] = h; o[2] = tailZ(h) - 0.012 * (1 - (x / 0.7) ** 2); };

/** Upright, square and short: own body, shared interior. Returns after the outside is written. */
export function jimnyOutside(k: Kit, S: BodySinks, T: TruckShape, A: TruckAtlas): void {
  const arch = (zc: number, grow: number, from: number, n = 30, to = from): V2[] => jimnyArch(T.hub, zc, grow, from, n, to);
  k.sym(() => sides(k, S, T, arch));

  // --- Bonnet, cowl, windscreen, roof ---
  k.to(S.paint).panel(bonnet, rounded([[-0.734, 0.535], [0.734, 0.535], [0.734, J.nose - 0.004, 0.03], [-0.734, J.nose - 0.004, 0.03]], 4), { du: 0.045, dv: 0.09, gap: 0.002, r: 0.004, depth: 0.03, out: UP, fineV: [[J.nose - 0.06, J.nose, 0.012]] });
  k.to(S.parts, PLASTIC_DARK).patch(8, 2, (u, v, o) => { const x = lerp(-0.69, 0.69, u); o[0] = x; o[1] = lerp(1.050, 1.092, v); screen(x, J.belt, SCR); o[2] = lerp(0.60, SCR[2] + 0.002, v); }, UP);
  for (const x of [0.10, -0.42]) k.tube([[x, 1.075, 0.575], [x + 0.10, 1.115, 0.575], [x + 0.50, 1.150, 0.545]], 0.007, 6);
  const ws: V2[] = rounded([[-0.655, J.belt + 0.012, 0.03], [0.655, J.belt + 0.012, 0.03], [0.590, 1.640, 0.05], [-0.590, 1.640, 0.05]], 5);
  k.to(S.glass, WINDOW).panel(screen, ws, { du: 0.12, dv: 0.1, r: 0, depth: 0, off: 0, out: FRONT });
  k.to(S.parts, RUBBER).bead(screen, ws, 0.026, 0.006, { closed: true, off: 0.002, out: FRONT, step: 0.09 });
  k.to(S.paint);
  k.panel(screen, [[-0.605, 1.652], [0.605, 1.652], [0.600, 1.688], [-0.600, 1.688]], { du: 0.15, dv: 0.03, r: 0.003, depth: 0.02, out: FRONT });
  k.to(S.parts, GLOSS).panel(roof, rounded([[-0.645, J.tail + 0.002, 0.05], [0.645, J.tail + 0.002, 0.05], [0.645, 0.268, 0.05], [-0.645, 0.268, 0.05]], 4), { du: 0.09, dv: 0.14, r: 0.004, depth: 0.02, out: UP, fineU: [[-0.65, -0.56, 0.02], [0.56, 0.65, 0.02]] });

  front(k, S, A);
  rear(k, S, A);
}
const SCR: V3 = [0, 0, 0];

function sides(k: Kit, S: BodySinks, T: TruckShape, arch: (zc: number, grow: number, from: number, n?: number, to?: number) => V2[]): void {
  const { zF, zR } = T, d1 = J.doorFront, d2 = J.doorRear, top = J.belt - 0.002, zn = J.nose - 0.004;
  const g = { du: 0.10, dv: 0.07, r: 0.005, depth: 0.03, out: LEFT };
  k.to(S.paint);
  // Wing: up to the edge of the clamshell, cut out for the wheel
  const line: V2[] = [];
  for (let i = 0; i <= 10; i++) { const z = lerp(d1, zn, i / 10); line.push([z, Math.min(top, shoulderH(z) + 0.05 * Math.max(0, 1 - (z - d1) / 0.05))]); }
  k.panel(side, [[d1, J.sill], ...line, [zn, 0.62], ...arch(zF, 0, 0.62, 34, J.sill)], { ...g, gap: GAP, fineU: [[J.nose - 0.06, J.nose, 0.012]] });
  // Door with its long flat face, two shallow lines pressed into it
  const door: Surface = (z, h, o) => { side(z, h, o); const e = Math.min(1, Math.max(0, (z - d2) / 0.05, 0) , Math.max(0, (d1 - z) / 0.05)); for (const c of [0.70, 0.965]) o[0] -= 0.006 * Math.exp(-(((h - c) / 0.014) ** 2)) * e; };
  k.panel(door, rounded([[d2, top], [d2, J.sill + 0.05, 0.03], [d1, J.sill + 0.05, 0.03], [d1, top]]), { ...g, gap: GAP, fineV: [[0.67, 0.73, 0.010], [0.935, 0.995, 0.010]] });
  k.panel(side, [[d2, J.sill], [d1, J.sill], [d1, J.sill + 0.05], [d2, J.sill + 0.05]], { ...g, gap: GAP });
  // Rear quarter
  k.panel(side, [[d2, J.sill], [d2, top], [J.tail + 0.003, top], [J.tail + 0.003, 0.56], ...arch(zR, 0, J.sill, 34, 0.56).reverse()], { ...g, gap: GAP, fineU: [[J.tail, J.tail + 0.07, 0.012]] });
  // Upper body: one pressing with two window openings
  const front: V2[] = [];
  for (let i = 0; i <= 10; i++) { const h = lerp(J.belt, 1.668, i / 10); front.push([pillarZ(h), h]); }
  const w0 = J.belt + 0.022, w1 = 1.600;
  const doorGlass = rounded([[d2 + 0.045, w0, 0.02], [pillarZ(w0) - 0.075, w0, 0.02], [pillarZ(w1) - 0.070, w1, 0.05], [d2 + 0.045, w1, 0.03]], 5);
  const rearGlass = rounded([[J.tail + 0.14, w0 + 0.02, 0.04], [d2 - 0.050, w0 + 0.02, 0.02], [d2 - 0.050, w1, 0.03], [J.tail + 0.16, w1, 0.05]], 5);
  k.panel(side, [...front, [J.tail + 0.003 + 0.02, 1.668], [J.tail + 0.003, J.belt]], { holes: [doorGlass, rearGlass], du: 0.12, dv: 0.09, r: 0.004, depth: 0.03, out: LEFT, fineU: [[J.tail, J.tail + 0.07, 0.012]] });
  for (const w of [doorGlass, rearGlass]) {
    k.to(S.glass, WINDOW).panel(side, w, { du: 0.2, dv: 0.12, r: 0, depth: 0, off: -0.014, out: LEFT, step: 0.09 });
    k.to(S.parts, RUBBER).bead(side, w, 0.018, 0.006, { closed: true, off: -0.006, out: LEFT, step: 0.09 });
  }
  // Shut line of the door up to the roof, gutter along the roof, black sill
  k.use(PLASTIC_DARK);
  k.bead(side, [[d2, J.belt], [d2, 1.628], [pillarZ(1.628) - 0.03, 1.628], [pillarZ(J.belt) - 0.03, J.belt]], 0.0055, 0.0008, { out: LEFT, step: 0.1 });
  k.use(GLOSS).bead(side, [[pillarZ(1.665), 1.668], [J.tail + 0.05, 1.668]], 0.020, 0.016, { out: LEFT, step: 0.2 });
  k.use(PLASTIC).at(halfAt(0.44) - 0.004, 0.425, (zF - 0.42 + zR + 0.42) / 2, () => k.pillow(0.075, 0.075, zF - zR - 0.86, 0.02, 1));
  // Handle, hinges, keyhole
  k.at(halfAt(0.9) + 0.016, 0.900, d2 + 0.14, () => k.pillow(0.022, 0.034, 0.150, 0.010, 1));
  for (const h of [0.60, 0.94]) k.box(0.018, 0.035, 0.05, J.W + 0.002, h, d1 + 0.012, 0.005);
  // Mirror on two arms
  k.at(J.W + 0.105, 1.185, 0.385, () => k.pillow(0.150, 0.190, 0.075, 0.024, 2));
  k.tube([[J.W - 0.03, 1.115, 0.40], [J.W + 0.05, 1.13, 0.39]], 0.013, 8);
  k.use(CHROME).patch(1, 1, (u, v, o) => { o[0] = J.W + 0.105 + lerp(-0.060, 0.060, u); o[1] = 1.185 + lerp(-0.078, 0.078, v); o[2] = 0.3465; }, BACK);
  k.use(AMBER).box(0.014, 0.030, 0.055, J.W + 0.004, 0.90, zF + 0.36, 0.005);
  // Black flares standing 8 cm off the body
  for (const [zc, low0, low1] of [[zF, 0.50, J.sill], [zR, J.sill, 0.50]]) {
    const n = 40, rings = ([[0.070, 0.002], [0.062, 0.050], [0.035, 0.078], [0.006, 0.080], [0.0, 0.066], [-0.002, -0.05]] as V2[]).map(([grow, out]) => ({ p: arch(zc, grow, low0, n, low1), out }));
    k.use(PLASTIC);
    for (let r = 0; r + 1 < rings.length; r++) {
      const a = rings[r], b = rings[r + 1], m = Math.min(a.p.length, b.p.length) - 1;
      k.patch(1, m, (u, v, o) => {
        const q = Math.min(1, Math.max(0, v)) * m, i = Math.min(m - 1, Math.floor(q)), f = q - i, w = Math.min(1, Math.max(0, u));
        const za = lerp(a.p[i][0], a.p[i + 1][0], f), ha = lerp(a.p[i][1], a.p[i + 1][1], f), zb = lerp(b.p[i][0], b.p[i + 1][0], f), hb = lerp(b.p[i][1], b.p[i + 1][1], f);
        o[0] = J.W - corner(lerp(za, zb, w)) * 0.5 + lerp(a.out, b.out, w); o[1] = lerp(ha, hb, w); o[2] = lerp(za, zb, w);
      }, r < 3 ? [1, 0.2, 0] : r === 3 ? [0.4, -1, 0] : [0, -1, 0]);
    }
  }
  // Wheel housing
  k.use(PLASTIC_DARK);
  for (const zc of [zF, zR]) {
    const p = arch(zc, 0.004, J.sill, 20), m = p.length - 1;
    k.patch(1, m, (u, v, o) => { const q = Math.min(1, Math.max(0, v)) * m, i = Math.min(m - 1, Math.floor(q)), f = q - i; o[0] = lerp(J.W - 0.01, 0.50, u); o[1] = lerp(p[i][1], p[i + 1][1], f); o[2] = lerp(p[i][0], p[i + 1][0], f); }, null);
  }
}

function front(k: Kit, S: BodySinks, A: TruckAtlas): void {
  // Black face with round lamps and five upright slots
  const lamp = (x: number, h: number, r: number): V2[] => Array.from({ length: 28 }, (_, i): V2 => [x + Math.cos((i / 28) * 6.2832) * r, h + Math.sin((i / 28) * 6.2832) * r]);
  const slots: V2[][] = [];
  for (let i = -2; i <= 2; i++) slots.push(rounded([[i * 0.122 - 0.043, 0.755, 0.014], [i * 0.122 + 0.043, 0.755, 0.014], [i * 0.122 + 0.043, 0.915, 0.014], [i * 0.122 - 0.043, 0.915, 0.014]], 4));
  const eyes = [lamp(0.535, 0.835, 0.108), flip(lamp(0.535, 0.835, 0.108))];
  k.to(S.parts, PLASTIC).panel(face, rounded([[-0.725, 0.665, 0.03], [0.725, 0.665, 0.03], [0.725, 0.968, 0.03], [-0.725, 0.968, 0.03]], 4), { holes: [...slots, ...eyes], du: 0.07, dv: 0.06, r: 0.006, depth: 0.05, out: FRONT });
  k.use(PLASTIC_DARK);
  for (const s of slots) well(k, face, s, 0.05, FRONT);
  for (const s of slots) k.bead(face, s, 0.007, 0.004, { closed: true, off: 0.001, out: FRONT });
  for (const e of eyes) well(k, face, e, 0.075, FRONT);
  k.sym(() => {
    const p: V3 = [0, 0, 0];
    face(0.535, 0.835, p);
    k.at(p[0], p[1], p[2] - 0.022, () => {
      bowlLamp(k, S, 0.088);
      k.to(S.glass, { color: 0xcfe2f5, rough: 0.02, metal: 0, alpha: 0.14 }).lathe([[0, 0.034], [0.045, 0.030], [0.092, 0.012], [0.102, 0.0]], 28);
      k.to(S.parts, CHROME).lathe([[0.107, 0.020], [0.101, 0.024], [0.095, 0.012]], 32);
    });
    face(0.695, 0.905, p);
    k.to(S.parts, AMBER).at(p[0] - 0.012, 0.922, p[2] + 0.004, () => k.lathe([[0, 0.012], [0.017, 0.010], [0.022, 0]], 18));
  });
  k.to(S.paint).panel(face, [[-0.726, 0.971], [0.726, 0.971], [0.728, 0.992], [-0.728, 0.992]], { du: 0.1, dv: 0.02, r: 0.003, depth: 0.02, out: FRONT });

  // Bumper: high ends for the tyres to climb, a sump plate below, lamps and a light bar in it
  k.to(S.parts, PLASTIC);
  k.at(0, 0.545, J.nose + 0.015, () => k.pillow(1.50, 0.235, 0.21, 0.035, 3, (q) => { const e = Math.abs(q[0]) / 0.75; q[2] -= 0.11 * e ** 5; if (q[1] < 0) q[1] *= 1 - 0.55 * Math.max(0, e - 0.45) / 0.55; }));
  k.use(SATIN).at(0, 0.425, J.nose - 0.005, () => k.pillow(0.62, 0.012, 0.20, 0.005, 1), 0.65);
  k.use(PLASTIC_DARK).at(0, 0.485, J.nose + 0.118, () => k.pillow(0.50, 0.050, 0.02, 0.008, 1));
  k.to(S.bar);
  for (let i = -5; i <= 5; i++) k.box(0.036, 0.028, 0.006, i * 0.042, 0.485, J.nose + 0.130, 0.002);
  k.sym(() => {
    k.to(S.parts, PLASTIC_DARK).at(0.53, 0.560, J.nose + 0.098, () => k.lathe([[0.058, 0.004], [0.050, 0.008], [0.046, -0.012]], 22));
    k.at(0.53, 0.560, J.nose + 0.096, () => bowlLamp(k, S, 0.040));
    k.to(S.parts, { color: 0xb01418, rough: 0.4, metal: 0.4, dirt: 0.5 }).tube([[0.27, 0.43, J.nose + 0.06], [0.27, 0.43, J.nose + 0.13], [0.27, 0.475, J.nose + 0.13], [0.27, 0.475, J.nose + 0.06]], 0.011, 8);
  });
  plate(k, S, A.plate, 0, 0.590, J.nose + 0.127, 1, 0.44, 0.100);
}

function plate(k: Kit, S: BodySinks, atlas: [number, number, number, number], x: number, h: number, z: number, dir: 1 | -1, w: number, t: number): void {
  k.to(S.parts, PLASTIC_DARK).box(w + 0.02, t + 0.016, 0.012, x, h, z - dir * 0.006, 0.003);
  const f: Surface = (u, v, o) => { o[0] = x + u; o[1] = h + v; o[2] = z + dir * 0.0018; };
  k.to(S.decal).panel(f, [[-w / 2, -t / 2], [w / 2, -t / 2], [w / 2, t / 2], [-w / 2, t / 2]], { du: 1, dv: 1, r: 0, depth: 0, out: [0, 0, dir], uvRect: [(-w / 2) * dir, -t / 2, (w / 2) * dir, t / 2], atlas });
}

function rear(k: Kit, S: BodySinks, A: TruckAtlas): void {
  const door = rounded([[-0.590, 0.625, 0.03], [0.590, 0.625, 0.03], [0.545, 1.640, 0.05], [-0.545, 1.640, 0.05]], 5);
  const pane = rounded([[-0.500, 1.150, 0.03], [0.500, 1.150, 0.03], [0.470, 1.575, 0.05], [-0.470, 1.575, 0.05]], 5);
  const rim: V2[] = [];
  for (let i = 0; i <= 8; i++) { const h = lerp(0.56, 1.668, i / 8); rim.push([halfAt(h) - 0.057, h]); }
  k.to(S.paint).panel(tail, [...rim, ...flip(rim).reverse()], { holes: [door], du: 0.12, dv: 0.1, r: 0.004, depth: 0.03, out: BACK });
  k.panel(tail, door, { holes: [pane], du: 0.12, dv: 0.09, gap: GAP, r: 0.005, depth: 0.03, out: BACK });
  k.to(S.glass, WINDOW).panel(tail, pane, { du: 0.2, dv: 0.12, r: 0, depth: 0, off: -0.012, out: BACK });
  k.to(S.parts, RUBBER).bead(tail, pane, 0.020, 0.006, { closed: true, off: -0.004, out: BACK, step: 0.09 });
  k.use(PLASTIC_DARK);
  for (const h of [0.74, 1.05]) k.box(0.09, 0.045, 0.030, -0.590, h, J.tail - 0.014, 0.006);
  k.at(0.50, 0.985, J.tail - 0.030, () => k.pillow(0.13, 0.036, 0.026, 0.010, 1));
  k.tube([[0.02, 1.150, J.tail - 0.018], [0.24, 1.175, J.tail - 0.020]], 0.007, 6);
  // Spare wheel under a hard cover
  k.use(PLASTIC_DARK).cyl(0.10, 0.10, -0.03, 0.935, J.tail - 0.05, 'z', 14);
  k.at(-0.03, 0.935, J.tail - 0.155, () => {
    k.use(RUBBER).lathe([[0.18, 0.095], [0.315, 0.100], [0.338, 0.085], [0.348, 0.05], [0.348, -0.05], [0.338, -0.078], [0.322, -0.088]], 40);
    for (let i = 0; i < 36; i++) { const a = (i / 36) * 6.2832; k.at(Math.cos(a) * 0.350, Math.sin(a) * 0.350, i & 1 ? 0.03 : -0.03, () => k.box(0.010, 0.030, 0.075, 0, 0, 0, 0.003), 0, 0, a); }
    k.use(GLOSS).lathe([[0, 0.110], [0.18, 0.108], [0.27, 0.100], [0.312, 0.090], [0.325, 0.075]], 40);
    k.use(CHROME).lathe([[0.246, 0.106], [0.238, 0.1085], [0.230, 0.107]], 40);
  }, 0, Math.PI);
  // Bumper with the lamps in it
  k.use(PLASTIC).at(0, 0.520, J.tail - 0.015, () => k.pillow(1.50, 0.215, 0.17, 0.030, 3, (q) => { const e = Math.abs(q[0]) / 0.75; q[2] += 0.07 * e ** 6; if (q[1] < 0) q[1] *= 1 - 0.4 * Math.max(0, e - 0.5) * 2; }));
  k.sym(() => {
    k.to(S.brake).box(0.150, 0.062, 0.014, 0.535, 0.545, J.tail - 0.095, 0.004);
    k.to(S.parts, AMBER).box(0.055, 0.062, 0.014, 0.430, 0.545, J.tail - 0.098, 0.004);
    k.to(S.reverse).box(0.050, 0.062, 0.014, 0.374, 0.545, J.tail - 0.098, 0.004);
    k.to(S.parts, GLOSS).box(0.300, 0.084, 0.014, 0.483, 0.545, J.tail - 0.088, 0.006);
  });
  k.to(S.brake).box(0.20, 0.018, 0.012, 0, 1.612, tailZ(1.612) - 0.018, 0.003);
  plate(k, S, A.plate, 0, 0.545, J.tail - 0.104, -1, 0.46, 0.104);
  // Badge
  const f: Surface = (u, v, o) => { tail(0.44 + u, 0.72 + v, o); o[2] -= 0.0015; };
  k.to(S.decal).panel(f, [[-0.10, -0.05], [0.10, -0.05], [0.10, 0.05], [-0.10, 0.05]], { du: 1, dv: 1, r: 0, depth: 0, out: BACK, uvRect: [0.10, -0.05, -0.10, 0.05], atlas: A.badge });
}

/** Dark inner skin: closes the shut lines and throws the shadow. */
export function jimnyUnderlay(k: Kit, S: BodySinks, T: TruckShape): void {
  const { zF, zR } = T, cut = { r: 0, depth: 0, off: -0.03, du: 0.2, dv: 0.15, out: LEFT } as const;
  k.to(S.shell);
  k.sym(() => {
    const a = (zc: number, from: number, to: number): V2[] => jimnyArch(T.hub, zc, 0.012, from, 16, to);
    k.panel(side, [[zF - 0.43, J.sill], [zF - 0.43, 0.97], [J.nose - 0.03, 0.95], [J.nose - 0.03, 0.62], ...a(zF, 0.62, J.sill)], cut);
    k.panel(side, [[zF - 0.43, J.sill], [zF - 0.43, J.belt - 0.01], [J.tail + 0.04, J.belt - 0.01], [J.tail + 0.04, 0.56], ...a(zR, J.sill, 0.56).reverse()], cut);
    // Pillars and cant rail
    k.panel(side, [[pillarZ(J.belt) - 0.06, J.belt - 0.03], [pillarZ(J.belt) - 0.01, J.belt - 0.03], [pillarZ(1.66) - 0.01, 1.66], [J.tail + 0.05, 1.66], [J.tail + 0.05, J.belt - 0.03], [J.tail + 0.12, J.belt - 0.03], [J.tail + 0.15, 1.612], [J.doorRear - 0.03, 1.612], [J.doorRear - 0.03, J.belt - 0.03], [J.doorRear + 0.03, J.belt - 0.03], [J.doorRear + 0.03, 1.612], [pillarZ(1.61) - 0.06, 1.612]], cut);
  });
  const sheet = (f: (u: number, v: number) => V3): void => k.patch(6, 6, (u, v, o) => { const p = f(u, v); o[0] = p[0]; o[1] = p[1]; o[2] = p[2]; }, null);
  const w = J.W - 0.05;
  sheet((u, v) => { const x = lerp(-w + 0.04, w - 0.04, u), z = lerp(0.52, J.nose - 0.06, v); return [x, bonnetH(z) - 0.03, z]; });
  sheet((u, v) => { const x = lerp(-0.60, 0.60, u), z = lerp(J.tail + 0.05, 0.20, v); return [x, J.roof - 0.010, z]; });
  sheet((u, v) => [lerp(-0.68, 0.68, u), lerp(0.45, 0.97, v), J.nose - 0.105]);
  sheet((u, v) => [lerp(-0.66, 0.66, u), lerp(0.45, 1.12, v), J.tail + 0.045]);
  // Floor, raised over the wheels
  for (const [z0, z1, h, x] of [[zR + 0.42, zF - 0.42, J.sill + 0.03, w], [J.tail + 0.05, zR + 0.42, 0.82, w], [zF - 0.42, J.nose - 0.1, 0.84, w]]) sheet((u, v) => [lerp(-x, x, u), h, lerp(z0, z1, v)]);
  sheet((u, v) => [lerp(-w, w, u), lerp(J.sill, 0.84, v), zF - 0.42]);
  sheet((u, v) => [lerp(-w, w, u), lerp(J.sill, 0.82, v), zR + 0.42]);
  sheet((u, v) => [lerp(-0.5, 0.5, u), lerp(J.sill + 0.42, J.belt - 0.03, v), zF - 0.30]);
}
