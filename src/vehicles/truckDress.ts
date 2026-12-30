import * as THREE from 'three';
import { SAYINGS, styleAt } from '../game/style';
import { halfAt as jimnyHalf } from './jimnyShape';
import { Kit, lerp, Sink, smooth, type Look, type V3 } from './panelMesher';
import { halfAt as rubiconHalf } from './rubiconShape';
import { VEHICLE_SPECS, type VehicleId } from './specs';
import { BLACK, feeler, type Feel } from './truckParts';
import { truckShape } from './truckShape';
import type { VehicleVisualRig } from './vehicleModels';

/** What the shop puts on a truck only for its looks. Placed by measuring the finished body, like the parts. */

const RUBBER: Look = { color: 0x101113, rough: 0.85, metal: 0, dirt: 0.5 };
const CHROME: Look = { color: 0xe6eaee, rough: 0.1, metal: 1, dirt: 0.25 };
const STEEL: Look = { color: 0x17191c, rough: 0.55, metal: 0.45, dirt: 0.5 };
const RED: Look = { color: 0xc4160f, rough: 0.35, metal: 0.15, dirt: 0.35 };
const OLIVE: Look = { color: 0x4d5a34, rough: 0.55, metal: 0.15, dirt: 0.3 };
const CANVAS: Look = { color: 0x3b4a3f, rough: 0.9, metal: 0, dirt: 0.25 };
const WOOD: Look = { color: 0x9c6f3e, rough: 0.6, metal: 0, dirt: 0.2 };
const BONE: Look = { color: 0xe9dfc6, rough: 0.38, metal: 0, dirt: 0.2 };
const HAIR: Look = { color: 0x5b2f14, rough: 0.55, metal: 0, dirt: 0.15 };
const plain = (color: number, rough = 0.12): Look => ({ color, rough, metal: 0.05, dirt: 0.15 });

/** A rod that changes its thickness: horns, a moustache */
function taper(k: Kit, pts: V3[], r: (t: number) => number, flat = 1, seg = 12, steps = 26): void {
  const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal'), p = new THREE.Vector3(), t = new THREE.Vector3(), n = new THREE.Vector3(), b = new THREE.Vector3();
  const at = (u: number, v: number, o: V3): void => {
    const w = Math.min(0.9999, Math.max(0, v)), a = u * Math.PI * 2;
    c.getPoint(w, p); c.getTangent(w, t);
    // Every horn and hair lies more or less across the truck, so "forward" never runs along it
    b.set(0, 0, 1).addScaledVector(t, -t.z).normalize(); n.crossVectors(b, t);
    const R = Math.max(0.0008, r(w)), x = Math.cos(a) * R, y = Math.sin(a) * R * flat;
    o[0] = p.x + n.x * x + b.x * y; o[1] = p.y + n.y * x + b.y * y; o[2] = p.z + n.z * x + b.z * y;
  };
  const mid: V3 = [0, 0, 0], side: V3 = [0, 0, 0];
  at(0.5, 0.5, side); at(0, 0.5, mid);
  k.patch(seg, steps, at, [side[0] - mid[0], side[1] - mid[1], side[2] - mid[2]]);
}

interface Place { solid: THREE.BufferGeometry; /** the staff of the flag */ mast: V3 | null; /** how much higher the top of the roof is */ top: number }

function build(id: VehicleId, feel: Feel, guard: number, nose: number, roof: number, flag: number): Place {
  const s = VEHICLE_SPECS[id], T = truckShape(s), Y = (h: number): number => h - s.cgHeight, zF = s.wheelbase * (1 - s.frontWeightBias), bow = zF + s.frontOverhang, belly = Y(s.groundClearance);
  const front = (x: number, y: number): number => feel(2, 1, x, y, bow - 0.5), top = (x: number, z: number): number => feel(1, 1, x, z, Y(T.roofH));
  const sink = new Sink({ color: true, prm: true }), k = new Kit([sink]).to(sink);
  const suv = id === 'jimny' || id === 'rubicon', wy = belly + 0.28;
  // The lip of the bonnet: the highest place that still reaches forward
  // (the bumper of the four-door stands far out in front of its grille)
  const recess = id === 'rubicon' ? 0.42 : 0.16;
  let lip = Y(T.hb);
  while (lip > wy + 0.2 && front(0, lip) < bow - recess) lip -= 0.01;
  const reach = (x: number, a: number, b: number): number => { let z = -9; for (let i = 0; i <= 8; i++) z = Math.max(z, front(x, lerp(a, b, i / 8))); return z; };

  if (guard === 1) {
    // Polished hoop in front of the grille, wide enough for the winch
    const X = 0.41, z = Math.max(reach(X, wy - 0.1, lip - 0.15), reach(0, wy, lip - 0.15), reach(0.2, wy, lip - 0.15)) + 0.062, h = lip - 0.17;
    k.use(CHROME).tube([[X, wy - 0.14, z - 0.10], [X, wy - 0.06, z], [X, lerp(wy, h, 0.55), z + 0.005], [X - 0.03, h - 0.05, z - 0.004], [X - 0.12, h, z - 0.008], [0, h + 0.012, z - 0.010], [-X + 0.12, h, z - 0.008], [-X + 0.03, h - 0.05, z - 0.004], [-X, lerp(wy, h, 0.55), z + 0.005], [-X, wy - 0.06, z], [-X, wy - 0.14, z - 0.10]], 0.030, 16, { smooth: 60 });
    k.sym(() => {
      k.use(BLACK).box(0.012, 0.13, 0.16, X - 0.028, wy - 0.10, z - 0.085, 0.004);
      k.use(CHROME).tube([[X + 0.01, lerp(wy, h, 0.45), z], [X + 0.12, lerp(wy, h, 0.5), z - 0.035], [X + 0.21, lerp(wy, h, 0.38), z - 0.10], [X + 0.22, wy - 0.03, z - 0.16]], 0.021, 12, { smooth: 18 });
    });
  } else if (guard === 2) {
    // Two steel wings that leave the middle to the winch
    const W = s.width / 2 - 0.07, zs = Array.from({ length: 13 }, (_, i) => reach(lerp(0.36, W, i / 12), wy - 0.09, wy + 0.09)), most = Math.max(...zs), H = suv ? 0.115 : 0.135;
    const face = (u: number): number => { const f = Math.min(11.999, Math.max(0, u * 12)), i = Math.floor(f); return Math.max(lerp(zs[i], zs[i + 1], f - i), most - 0.02 - 0.26 * u ** 2.2) + 0.045; };
    k.sym(() => {
      k.use(STEEL).patch(22, 26, (u, v, o) => {
        // Section with flat faces and narrow bevels, tapered towards the wheel
        const a = v * Math.PI * 2, c = Math.cos(a), q = Math.sin(a), e = (Math.abs(c) ** 5 + Math.abs(q) ** 5) ** (-1 / 5), end = 1 - 0.35 * smooth(0.55, 1, u);
        const shut = Math.min(1, Math.min(u, 1 - u) * 40 + 0.02);
        o[0] = lerp(0.36, W, u); o[1] = wy + q * e * H * end * (0.75 + 0.25 * shut) + 0.03 * smooth(0.6, 1, u); o[2] = face(u) + (c * e - 0.55) * 0.085 * shut;
      }, [0, 1, 0]);
      // Fog lamp, recovery ring, step pads
      const uL = (0.62 - 0.36) / (W - 0.36), zL = face(uL) + 0.034;
      k.at(0.62, wy + 0.012, zL, () => { k.use(BLACK).lathe([[0.062, 0.012], [0.066, 0.004], [0.066, -0.02]], 24); k.use(plain(0xf4e6b0, 0.08)).lathe([[0, 0.012], [0.04, 0.010], [0.056, 0.004]], 24); k.use(CHROME).lathe([[0.055, 0.004], [0.059, 0.013], [0.062, 0.012]], 24); }, 0, 0.28);
      const zR = face((0.455 - 0.36) / (W - 0.36)) + 0.036;
      k.use(STEEL).box(0.024, 0.07, 0.06, 0.455, wy - 0.045, zR + 0.02, 0.006);
      k.use(RED).tube([[0.417, wy - 0.045, zR + 0.034], [0.413, wy - 0.085, zR + 0.05], [0.432, wy - 0.125, zR + 0.062], [0.455, wy - 0.135, zR + 0.066], [0.478, wy - 0.125, zR + 0.062], [0.497, wy - 0.085, zR + 0.05], [0.493, wy - 0.045, zR + 0.034]], 0.0125, 10, { smooth: 24 });
      k.use(CHROME).cyl(0.012, 0.115, 0.455, wy - 0.045, zR + 0.034, 'x', 10);
      for (const u of [0.3, 0.72, 0.9]) k.cyl(0.008, 0.008, lerp(0.36, W, u), wy + H * 0.72 * (u > 0.8 ? 0.8 : 1), face(u) + 0.036, 'z', 6);
    });
    // Low hoop over the winch, and the beam behind it
    const z0 = most + 0.02;
    k.use(STEEL).box(0.76, 0.07, 0.05, 0, wy - 0.11, most, 0.008);
    k.tube([[0.40, wy + 0.08, z0], [0.385, wy + 0.22, z0 + 0.03], [0.30, wy + 0.30, z0 + 0.035], [0, wy + 0.31, z0 + 0.035], [-0.30, wy + 0.30, z0 + 0.035], [-0.385, wy + 0.22, z0 + 0.03], [-0.40, wy + 0.08, z0]], 0.024, 12, { smooth: 36 });
  }

  if (nose === 1) {
    const y = lip - 0.075, z = reach(0, y - 0.05, y + 0.05) + 0.012;
    k.at(0, y, z, () => {
      const disc = (r: number, e: number, c: number): void => { k.use(plain(c, 0.06)).lathe([[0, e + 0.006], [r * 0.6, e + 0.0045], [r * 0.92, e + 0.001], [r, e - 0.003], [r, e - 0.008]], 36); };
      disc(0.075, 0.004, 0x0a2a9c); disc(0.050, 0.0125, 0xf6f8fa); disc(0.034, 0.0195, 0x57b6ea); disc(0.018, 0.026, 0x07080c);
      k.use(plain(0x0a2a9c, 0.06)).lathe([[0.075, 0.004], [0.079, -0.004], [0.075, -0.012], [0, -0.012]], 36);
      k.use(CHROME).tube([[0, 0.078, -0.002], [0.010, 0.088, -0.004], [0, 0.098, -0.008], [-0.010, 0.088, -0.004], [0, 0.078, -0.002]], 0.0025, 6, { smooth: 14 });
    });
  } else if (nose === 2) {
    const z = reach(0, lip - 0.06, lip) - 0.075, y = Math.max(top(0, z), top(0.12, z), top(0, z - 0.05)) + 0.030;
    k.use({ color: 0x4a2a17, rough: 0.8, metal: 0, dirt: 0.2 }).cyl(0.036, 0.26, 0, y, z, 'x', 18);
    k.use(CHROME);
    for (const x of [-0.10, 0.10]) k.cyl(0.0385, 0.014, x, y, z, 'x', 18);
    k.use(BLACK).box(0.12, 0.04, 0.05, 0, y - 0.026, z, 0.008);
    k.sym(() => {
      k.use(BONE);
      taper(k, [[0.11, y, z], [0.24, y + 0.008, z + 0.02], [0.37, y + 0.055, z + 0.045], [0.455, y + 0.15, z + 0.045], [0.475, y + 0.265, z + 0.02], [0.445, y + 0.345, z - 0.01]], (t) => 0.034 * (1 - t) ** 0.62, 1, 14, 30);
      k.use(plain(0x2a211b, 0.25));
      taper(k, [[0.472, y + 0.262, z + 0.021], [0.466, y + 0.305, z + 0.006], [0.444, y + 0.352, z - 0.012]], (t) => 0.0195 * (1 - t) ** 0.7 + 0.0006, 1, 12, 10);
    });
  } else if (nose === 3) {
    const y = lip - 0.125, z = Math.max(reach(0, y - 0.05, y + 0.05), reach(0.2, y - 0.05, y + 0.05), reach(0.36, y - 0.04, y + 0.1)) + 0.036;
    k.use(HAIR).sym(() => {
      taper(k, [[-0.004, y + 0.012, z], [0.09, y + 0.004, z + 0.006], [0.20, y - 0.038, z + 0.002], [0.31, y - 0.030, z - 0.006], [0.385, y + 0.040, z - 0.014], [0.372, y + 0.108, z - 0.012], [0.325, y + 0.112, z - 0.008]], (t) => 0.050 * Math.sin(Math.PI * Math.min(1, 0.22 + t * 0.62)) ** 1.1 * (1 - smooth(0.42, 1, t) * 0.88), 0.55, 16, 40);
      // Strands
      for (const [d, w] of [[0.021, 0.0055], [0, 0.0065], [-0.021, 0.0055]]) taper(k, [[0.03, y + 0.010 + d, z + 0.020], [0.10, y + 0.002 + d, z + 0.027], [0.20, y - 0.038 + d, z + 0.021], [0.30, y - 0.030 + d * 0.6, z + 0.008], [0.37, y + 0.030 + d * 0.3, z - 0.002]], (t) => w * Math.sin(Math.PI * Math.min(0.98, t + 0.03)) + 0.001, 1, 6, 18);
    });
  }

  // --- Roof ---
  const zA = T.zA(T.hr) - 0.44, zB = suv ? zA - (id === 'jimny' ? 1.25 : 1.5) : T.zC(T.hr) + 0.10, zm = (zA + zB) / 2, L = zA - zB, hw = Math.min(0.56, T.inner * 0.64);
  let up = 0;
  if (roof) {
    let y0 = -9;
    for (const x of [0, 0.25, hw]) for (const f of [0, 0.5, 1]) y0 = Math.max(y0, top(x, lerp(zA, zB, f)));
    const foot = (z: number): void => k.sym(() => { const f = top(hw - 0.02, z); k.use(STEEL).box(0.035, y0 + 0.05 - f, 0.05, hw - 0.02, (y0 + 0.05 + f) / 2, z, 0.006); k.use(RUBBER).box(0.06, 0.012, 0.08, hw - 0.02, f + 0.005, z, 0.004); });
    for (const z of [zA - 0.07, zB + 0.07]) foot(z);
    if (roof < 3) {
      const y = y0 + 0.055, r = 0.0135;
      k.use(STEEL);
      const loop = (h: number, g: number): void => k.tube([[hw + g, h, zB + 0.09 - g], [hw + g, h, zA - 0.09 + g], [hw - 0.09 + g, h, zA + g], [-hw + 0.09 - g, h, zA + g], [-hw - g, h, zA - 0.09 + g], [-hw - g, h, zB + 0.09 - g], [-hw + 0.09 - g, h, zB - g], [hw - 0.09 + g, h, zB - g]], r, 8, { closed: true });
      loop(y, 0); loop(y + 0.105, 0.012);
      for (let i = 1; i < 9; i++) k.box(hw * 2, 0.012, 0.045, 0, y, lerp(zB, zA, i / 9), 0.003);
      for (const f of [0.06, 0.35, 0.65, 0.94]) k.sym(() => k.tube([[hw, y, lerp(zB, zA, f)], [hw + 0.012, y + 0.105, lerp(zB, zA, f)]], 0.009, 6));
      for (const x of [-0.6, 0, 0.6]) for (const [z, g] of [[zA, 0.012], [zB, -0.012]]) k.tube([[x * hw, y, z], [x * hw, y + 0.105, z + g]], 0.009, 6);
      up = 0.012 + y - y0;
      if (roof === 2) {
        const f = y + 0.008, zC = zB + 0.27;
        // Two cans, a chest, a rolled sleeping mat and a shovel
        for (const [x, l] of [[-hw + 0.13, OLIVE], [-hw + 0.33, RED]] as Array<[number, Look]>) k.at(x, f + 0.165, zC, () => {
          k.use(l).pillow(0.165, 0.33, 0.40, 0.032, 3);
          for (const e of [-1, 1]) for (const a of [-0.72, 0.72]) k.box(0.006, 0.012, 0.34, e * 0.084, 0, 0, 0.002, a);
          for (const e of [-0.045, 0, 0.045]) k.tube([[e, 0.16, -0.11], [e, 0.198, -0.09], [e, 0.198, 0.05], [e, 0.16, 0.07]], 0.008, 6, { smooth: 10 });
          k.use(STEEL).cyl(0.027, 0.04, 0, 0.175, 0.145, 'y', 14);
        });
        k.use(WOOD).box(0.50, 0.20, 0.36, 0.18, f + 0.10, zC, 0.008);
        k.use(STEEL);
        for (const e of [-1, 1]) k.box(0.03, 0.208, 0.368, 0.18 + e * 0.18, f + 0.10, zC, 0.004);
        k.box(0.05, 0.04, 0.012, 0.18, f + 0.15, zC + 0.184, 0.003);
        if (L > 0.9) {
          k.use(CANVAS).cyl(0.105, hw * 1.5, -0.05, f + 0.105, zA - 0.17, 'x', 22);
          k.use({ color: 0xc98a2b, rough: 0.7, metal: 0, dirt: 0.2 });
          for (const x of [-0.30, 0.18]) k.cyl(0.108, 0.03, x, f + 0.105, zA - 0.17, 'x', 22);
        }
        k.use(WOOD).tube([[hw - 0.05, y + 0.128, zB + 0.05], [hw - 0.05, y + 0.128, zA - 0.28]], 0.015, 10);
        k.use(BLACK).patch(8, 8, (u, v, o) => { const x = (2 * u - 1) * 0.095 * (1 - 0.75 * Math.max(0, v - 0.55) ** 1.2 * 1.6); o[0] = hw - 0.05 + x; o[1] = y + 0.128 + x * x * 2.2; o[2] = zA - 0.29 + v * 0.25; }, [0, 1, 0]);
        up = 0.21 + y - y0;
      }
    } else {
      // Folded tent on two bars, under its cover
      k.use(STEEL);
      for (const z of [zA - 0.07, zB + 0.07]) k.box(hw * 2 + 0.06, 0.035, 0.05, 0, y0 + 0.055, z, 0.01);
      const l = Math.min(L + 0.06, 1.3), y = y0 + 0.075;
      k.use({ color: 0xaab0b5, rough: 0.35, metal: 0.85, dirt: 0.3 }).box(hw * 2 + 0.10, 0.028, l, 0, y + 0.014, zm, 0.006);
      k.use(CANVAS).at(0, y + 0.028 + 0.12, zm, () => k.pillow(hw * 2 + 0.08, 0.24, l - 0.03, 0.055, 4, (p) => { p[1] += (p[1] > 0.05 ? 1 : 0) * (0.010 * Math.sin(p[0] * 9) * Math.cos(p[2] * 7) + 0.018 * (1 - (p[0] / hw) ** 2)); }));
      k.use(BLACK);
      for (const f of [-0.29, 0.29]) k.at(0, y + 0.028 + 0.12, zm + f * l, () => k.pillow(hw * 2 + 0.092, 0.262, 0.04, 0.055, 3, (p) => { if (p[1] > 0.05) p[1] += 0.022 * (1 - (p[0] / hw) ** 2); }));
      k.box(hw * 2 + 0.094, 0.012, l - 0.02, 0, y + 0.075, zm, 0.004);
      k.use(CHROME);
      k.sym(() => { for (const f of [-0.29, 0.29]) k.box(0.008, 0.05, 0.05, hw + 0.047, y + 0.10, zm + f * l, 0.003); });
      // The ladder rides on top
      k.use({ color: 0xaab0b5, rough: 0.35, metal: 0.85, dirt: 0.2 });
      for (const x of [-0.17, 0.17]) k.box(0.028, 0.03, l * 0.78, x, y + 0.31, zm, 0.006);
      for (let i = 0; i < 5; i++) k.cyl(0.011, 0.34, 0, y + 0.31, zm + (i / 4 - 0.5) * l * 0.68, 'x', 10);
      up = 0.325 + y - y0;
    }
  }

  let mast: V3 | null = null;
  if (flag) {
    const z = suv ? zB - 0.12 : T.bedFront - 0.09, side = suv ? hw - 0.02 : T.inner + 0.01, y = suv ? top(side, z) : Math.max(top(side, z), Y(T.railH) - 0.05), end = Y(s.height) + (suv ? 0.72 : 0.80);
    k.use(BLACK).box(0.05, 0.03, 0.05, side, y + 0.012, z, 0.008);
    k.use(CHROME).cyl(0.013, 0.05, side, y + 0.045, z, 'y', 12);
    k.use(BLACK).tube([[side, y + 0.06, z], [side, end, z]], 0.0062, 8);
    k.use(CHROME).at(side, end, z, () => k.lathe([[0, 0.014], [0.010, 0.010], [0.014, 0], [0.010, -0.010], [0, -0.014]], 14), -Math.PI / 2);
    mast = [side, end - 0.03, z];
  }
  return { solid: sink.toGeometry(), mast, top: up };
}

// --- Pictures ---

const pictures = new Map<string, THREE.CanvasTexture>();
function picture(key: string, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  let t = pictures.get(key);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.userData.shared = true;
  pictures.set(key, t);
  return t;
}
const poly = (g: CanvasRenderingContext2D, color: string, pts: number[]): void => { g.fillStyle = color; g.beginPath(); for (let i = 0; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.closePath(); g.fill(); };
const FACE = '"Arial Black", "Segoe UI Black", Impact, Arial, sans-serif';
function words(g: CanvasRenderingContext2D, text: string, x: number, y: number, high: number, wide: number, color: string, edge: string, font = `900 100px ${FACE}`): void {
  g.save();
  g.font = font;
  const m = g.measureText(text).width, k = Math.min(high / 74, wide / m);
  g.translate(x, y); g.scale(k, k);
  g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round';
  g.lineWidth = 9; g.strokeStyle = edge; g.strokeText(text, 0, 36);
  g.fillStyle = color; g.fillText(text, 0, 36);
  g.restore();
}

/** Side sticker, front of the truck at the left; W x H pixels */
function sideArt(n: number, g: CanvasRenderingContext2D, W: number, H: number): void {
  if (n === 1) {
    // Three stripes that run along the sill and climb to the rear
    ['#f2b11d', '#e8641b', '#b3231a'].forEach((c, i) => {
      const t = H * 0.105, y = H * 0.52 + i * t * 1.18, d = H * 0.42;
      g.strokeStyle = c; g.lineWidth = t; g.lineJoin = 'round';
      g.beginPath(); g.moveTo(-9, y); g.lineTo(W * 0.52 + i * t * 0.5, y); g.quadraticCurveTo(W * 0.60 + i * t * 0.5, y, W * 0.66 + i * t * 0.5, y - d * 0.35); g.quadraticCurveTo(W * 0.73 + i * t * 0.5, y - d, W * 0.82, y - d); g.lineTo(W + 9, y - d); g.stroke();
    });
  } else if (n === 2) {
    const q = H / 6;
    for (let i = 0; i < W / q; i++) for (let j = 0; j < 6; j++) {
      const f = i * q / W, gone = (Math.sin(i * 12.9 + j * 78.2) * 43758.5) % 1;
      if ((i + j) % 2 || Math.abs(gone) > f * 1.5 - 0.12) continue;
      g.fillStyle = (i * 3 + j) % 5 ? '#f1f2f0' : '#d42a1c'; g.fillRect(i * q, j * q, q + 0.5, q + 0.5);
    }
  } else if (n === 3) {
    const ridge = (seed: number, low: number, high: number, color: string, snow: string | null): void => {
      const pts: number[] = [], N = 11;
      for (let i = 0; i <= N; i++) { const p = i % 2 ? 1 : 0; pts.push((i / N) * W, H * (low - (p ? high * (0.62 + 0.38 * Math.abs(Math.sin(i * seed))) : high * 0.12 * Math.abs(Math.sin(i * seed * 2))))); }
      poly(g, color, [...pts, W, H * 0.97, 0, H * 0.97]);
      if (snow) for (let i = 1; i < N; i += 2) { const x = pts[i * 2], y = pts[i * 2 + 1], s = W / N, d = Math.min(H * 0.17, (H * low - y) * 0.45), l = (pts[i * 2 - 1] - y) / s, r = (pts[i * 2 + 3] - y) / s; poly(g, snow, [x, y, x - d / l, y + d, x - (d / l) * 0.45, y + d * 0.72, x - (d / l) * 0.1, y + d * 1.12, x + (d / r) * 0.4, y + d * 0.7, x + d / r, y + d]); }
    };
    ridge(1.7, 0.80, 0.62, '#7c8792', '#f4f6f7'); ridge(2.9, 0.93, 0.44, '#23282e', null);
    g.fillStyle = '#e8641b'; g.fillRect(0, H * 0.945, W, H * 0.05);
  } else if (n === 4) {
    const flame = (grow: number, color: string): void => {
      g.fillStyle = color; g.beginPath(); g.moveTo(-9, H * (0.5 - 0.42 * grow));
      const tongues: Array<[number, number, number]> = [[0.42, 0.12, 0.20], [0.66, 0.26, 0.36], [0.95, 0.44, 0.50], [0.74, 0.62, 0.66], [0.50, 0.84, 0.82]];
      let y0 = 0.5 - 0.42 * grow;
      for (const [x, y, back] of tongues) {
        const yy = 0.5 + (y - 0.5) * grow, xx = x * W * (0.55 + 0.45 * grow), b = 0.5 + (back - 0.5) * grow, root = W * 0.17 * (0.5 + 0.5 * grow);
        g.bezierCurveTo(xx * 0.45, H * (y0 - 0.02), xx * 0.6, H * (yy + 0.10), xx, H * yy);
        g.bezierCurveTo(xx * 0.72, H * (yy + 0.13), root * 1.4, H * (b - 0.03), root, H * (b + 0.045));
        y0 = b + 0.045;
      }
      g.lineTo(-9, H * (0.5 + 0.44 * grow)); g.closePath(); g.fill();
    };
    flame(1.06, '#7a0f0a'); flame(1, '#d8230f'); flame(0.80, '#f36b12'); flame(0.56, '#fbc21b');
  } else if (n === 5) {
    g.transform(1, 0, -0.16, 1, H * 0.08, 0);
    words(g, 'TERRA 4×4', W / 2, H * 0.44, H * 0.50, W * 0.84, '#f4f4f1', '#16181b');
    poly(g, '#e8641b', [W * 0.10, H * 0.80, W * 0.90, H * 0.80, W * 0.90, H * 0.87, W * 0.10, H * 0.87]);
  } else {
    // The plate of the shop, with a spanner
    const x = W * 0.08, w = W * 0.84, y = H * 0.16, h = H * 0.66;
    g.fillStyle = '#f3f1ea'; g.beginPath(); g.roundRect(x, y, w, h, H * 0.08); g.fill();
    g.fillStyle = '#c4160f'; g.beginPath(); g.roundRect(x + H * 0.03, y + H * 0.03, w - H * 0.06, h - H * 0.06, H * 0.06); g.fill();
    words(g, 'AHMET BAYIK OTO', W / 2, H * 0.40, H * 0.24, w * 0.86, '#ffffff', '#7e0c08');
    words(g, 'TAMİR • LASTİK • BOYA • MUHABBET', W / 2, H * 0.665, H * 0.095, w * 0.84, '#ffe08a', '#7e0c08', 'bold 100px Arial, sans-serif');
  }
}

function flagArt(n: number, g: CanvasRenderingContext2D): void {
  // 384 x 256, staff at the left
  const G = 256;
  if (n === 1) {
    g.fillStyle = '#e30a17'; g.fillRect(0, 0, 384, G);
    const disc = (x: number, r: number, c: string): void => { g.fillStyle = c; g.beginPath(); g.arc(x * G, G / 2, r * G, 0, 7); g.fill(); };
    disc(0.5, 0.25, '#fff'); disc(0.5625, 0.2, '#e30a17');
    const cx = 0.6958 * G + 0.125 * G, r = 0.125 * G, p: number[] = [];
    for (let i = 0; i < 10; i++) { const a = Math.PI + (i * Math.PI) / 5, q = i % 2 ? r * 0.382 : r; p.push(cx + Math.cos(a) * q, G / 2 + Math.sin(a) * q); }
    poly(g, '#fff', p);
  } else if (n === 2) for (let i = 0; i < 9; i++) for (let j = 0; j < 6; j++) { g.fillStyle = (i + j) % 2 ? '#111214' : '#f3f3f1'; g.fillRect(i * 42.7, j * 42.7, 43, 43); }
  else if (n === 3) {
    g.fillStyle = '#0d0e10'; g.fillRect(0, 0, 384, G);
    g.strokeStyle = '#efece2'; g.lineWidth = 20; g.lineCap = 'round';
    for (const e of [-1, 1]) { g.beginPath(); g.moveTo(192 - e * 82, 150); g.lineTo(192 + e * 82, 220); g.stroke(); for (const s of [-1, 1]) for (const d of [-9, 9]) { g.fillStyle = '#efece2'; g.beginPath(); g.arc(192 + s * 84 , (s * e > 0 ? 221 : 149) + d, 12, 0, 7); g.fill(); } }
    g.fillStyle = '#efece2'; g.beginPath(); g.ellipse(192, 100, 62, 60, 0, 0, 7); g.fill(); g.beginPath(); g.roundRect(158, 135, 68, 46, 12); g.fill();
    g.fillStyle = '#0d0e10';
    for (const e of [-1, 1]) { g.beginPath(); g.ellipse(192 + e * 25, 104, 17, 19, 0, 0, 7); g.fill(); g.fillRect(190 + e * 13, 156, 4, 22); }
    poly(g, '#0d0e10', [192, 122, 183, 142, 201, 142]); g.fillRect(190, 156, 4, 22);
  } else { g.fillStyle = '#ff6a00'; g.fillRect(0, 0, 384, G); g.fillStyle = '#ffd9b8'; g.fillRect(0, 108, 384, 40); }
}

/** Time for the cloth, one for all flags */
const wind = { value: 0 };
const cloths = new Map<number, THREE.MeshStandardMaterial>();
let cloth: THREE.BufferGeometry | null = null;
function clothMaterial(n: number): THREE.MeshStandardMaterial {
  let m = cloths.get(n);
  if (m) return m;
  m = new THREE.MeshStandardMaterial({ map: picture(`flag${n}`, 384, 256, (g) => flagArt(n, g)), side: THREE.DoubleSide, roughness: 0.85, metalness: 0 });
  m.customProgramCacheKey = () => 'truck-flag';
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = wind;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWind;')
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        float far = -position.z, ph = uWind * 9.0 + position.z * 13.0 + position.y * 3.0;
        objectNormal = normalize(vec3(1.0, 0.0, -0.75 * cos(ph) * min(1.0, far * 4.0)));`)
      .replace('#include <begin_vertex>', 'vec3 transformed = position + vec3(sin(ph) * 0.13 * far, -far * far * 0.22 + sin(ph * 0.7) * 0.03 * far, 0.0);');
  };
  m.userData.shared = true;
  cloths.set(n, m);
  return m;
}
function clothShape(): THREE.BufferGeometry {
  if (cloth) return cloth;
  const s = new Sink({ uv: true }), k = new Kit([s]).to(s);
  k.patch(18, 4, (u, v, o) => { o[0] = 0; o[1] = (v - 1) * 0.29; o[2] = -u * 0.435; }, [1, 0, 0], [0, 0, 1, 1]);
  return (cloth = s.toGeometry());
}

const places = new Map<string, Place>();
const flat = new Map<string, THREE.BufferGeometry | null>();

/** The free metal between the wheel arches: [z front, z rear, low, high] and how far out it lies */
function flank(id: VehicleId): { box: [number, number, number, number]; x: (z: number, h: number) => number } {
  const s = VEHICLE_SPECS[id], T = truckShape(s), zF = s.wheelbase * (1 - s.frontWeightBias), zR = -s.wheelbase * s.frontWeightBias, o: V3 = [0, 0, 0], gap = id === 'rubicon' ? 0.13 : 0.075;
  const box: [number, number, number, number] = [zF - T.archR - gap, zR + T.archR + gap, id === 'rubicon' ? 0.62 : T.sill + 0.12, id === 'jimny' ? 0.96 : id === 'rubicon' ? 1.10 : T.shoulder(0) - 0.085];
  return { box, x: id === 'jimny' ? (_, h) => jimnyHalf(h) : id === 'rubicon' ? rubiconHalf : (z, h) => { T.flank(z, h, o); return o[0]; } };
}

type Skin = { setRim: (kind: number, color: number) => void };

/** Looks of one truck, the player's own or a friend's */
export class TruckDress {
  private solid: THREE.Mesh | null = null;
  private readonly flat: Array<THREE.Mesh | null> = [null, null, null];
  private feel: Feel | null = null;
  constructor(private readonly body: THREE.Group, private readonly id: VehicleId, private readonly rig: Pick<VehicleVisualRig, 'setPaint' | 'setFilm'> | undefined, private readonly tyres: readonly THREE.Mesh[]) {}

  /** `loaded` = goods lie on the roof, where the basket would be */
  set(style: string, loaded: boolean): void {
    const at = (id: string): number => styleAt(style, id), rim = at('rim'), rc = at('rimColor');
    for (const t of this.tyres) (t.userData as Skin).setRim(rim, rc);
    this.rig?.setPaint(at('paint'));
    this.rig?.setFilm(at('film'));
    const kids = this.body.children as THREE.Mesh[], own = kids.filter((m) => m.isMesh && (m.renderOrder === -10 || m.renderOrder === -9));
    const g = at('guard'), n = at('nose'), r = loaded ? 0 : at('roof'), f = at('flag'), key = `${this.id}/${g}${n}${r}${f}`;
    let p = places.get(key);
    if (!p && g + n + r + f) places.set(key, (p = build(this.id, (this.feel ??= feeler(own)), g, n, r, f)));
    if (p && !this.solid) {
      this.solid = new THREE.Mesh(p.solid, own.find((m) => m.renderOrder === -9)!.material);
      this.solid.castShadow = this.solid.receiveShadow = true;
      this.solid.renderOrder = -8;
      this.solid.name = 'Parts';
      this.body.add(this.solid);
    }
    if (this.solid) { this.solid.visible = !!p; if (p) this.solid.geometry = p.solid; }
    // The duck wants to sit on top of whatever is up there
    this.body.userData.roofTop = p?.top ?? 0;
    this.sticker(0, at('side'));
    this.sticker(1, at('saying'));
    let c = this.flat[2];
    if (f && !c) {
      c = this.flat[2] = new THREE.Mesh(clothShape(), clothMaterial(f));
      c.name = 'Parts';
      c.renderOrder = -8;
      c.onBeforeRender = () => { wind.value = (performance.now() / 1000) % 698.13; };
      this.body.add(c);
    }
    if (c) { c.visible = f > 0; if (f) { c.material = clothMaterial(f); c.position.set(...p!.mast!); } }
  }

  private sticker(which: 0 | 1, n: number): void {
    let m = this.flat[which];
    if (!n) { if (m) m.visible = false; return; }
    const cut = which ? this.pane(n) : this.doors(n);
    if (!cut) return;
    if (!m) {
      const decal = (this.body.children as THREE.Mesh[]).map((o) => o.material as THREE.MeshStandardMaterial).find((q) => q?.polygonOffset && q.map && q.customProgramCacheKey() === 'truck-decal')!, mat = decal.clone();
      // clone() leaves the shader behind; with it the sticker gets as dirty as the door
      mat.onBeforeCompile = decal.onBeforeCompile;
      mat.customProgramCacheKey = decal.customProgramCacheKey;
      mat.opacity = 1;
      m = this.flat[which] = new THREE.Mesh(cut.shape, mat);
      m.name = 'Parts';
      m.receiveShadow = true;
      m.renderOrder = which ? 3 : 1;
      this.body.add(m);
    }
    m.visible = true;
    m.geometry = cut.shape;
    (m.material as THREE.MeshStandardMaterial).map = cut.art;
  }

  private doors(n: number): { shape: THREE.BufferGeometry; art: THREE.Texture } {
    const { box: [z0, z1, y0, y1], x } = flank(this.id), text = n > 4, key = `${this.id}/side/${text}`, wide = Math.round(((z0 - z1) / (y1 - y0)) * 256);
    let g = flat.get(key);
    if (!g) {
      const s = new Sink({ uv: true }), k = new Kit([s]).to(s), cg = VEHICLE_SPECS[this.id].cgHeight;
      // Pictures point forward on both sides, words read from left to right on both
      for (const e of [1, -1]) k.patch(40, 14, (u, v, o) => { const z = lerp(z0, z1, u), h = lerp(y0, y1, v); o[0] = e * (x(z, h) + 0.0022); o[1] = h - cg; o[2] = z; }, [e, 0, 0], e < 0 && text ? [1, 0, 0, 1] : [0, 0, 1, 1]);
      flat.set(key, (g = s.toGeometry()));
    }
    return { shape: g, art: picture(`side${n}/${wide}`, wide * 2, 512, (c) => { c.scale(2, 2); sideArt(n, c, wide, 256); }) };
  }

  /** Across the rear window, found by feeling for the glass */
  private pane(n: number): { shape: THREE.BufferGeometry; art: THREE.Texture } | null {
    const key = `${this.id}/pane`;
    let g = flat.get(key);
    if (g === undefined) {
      const s = VEHICLE_SPECS[this.id], T = truckShape(s), glass = (this.body.children as THREE.Mesh[]).find((m) => m.isMesh && m.renderOrder === 2);
      if (!glass) return null;
      const feel = feeler([glass]), z = (x: number, h: number): number => feel(2, -1, x, h - s.cgHeight, 9), hit = (h: number): boolean => [0.02, 0.2, -0.2, 0.36, -0.36].every((x) => z(x, h) < -0.3);
      let hi = T.roofH, lo: number;
      while (hi > T.hb && !hit(hi)) hi -= 0.01;
      for (lo = hi; hit(lo - 0.01) && lo > hi - 0.6; lo -= 0.01);
      let half = 0.36;
      while (half < 0.62 && z(half + 0.02, (lo + hi) / 2) < -0.3 && z(-half - 0.02, (lo + hi) / 2) < -0.3) half += 0.02;
      if (hi - lo < 0.12) g = null;
      else {
        // On the tall cars above the spare wheel
        const W = Math.min(0.54, half - 0.03), H = W * 0.32, mid = this.id === 'jimny' || this.id === 'rubicon' ? hi - H / 2 - 0.035 : lo + Math.max(H / 2 + 0.03, (hi - lo) * 0.36), q = new Sink({ uv: true }), k = new Kit([q]).to(q);
        const row = Array.from({ length: 13 }, (_, i) => z(lerp(-W, W, i / 12), mid)), a = z(0.02, mid - H * 0.3), b = z(0.02, mid + H * 0.3), lean = (b - a) / (H * 0.6);
        k.patch(12, 2, (u, v, o) => { const f = Math.min(11.999, u * 12), i = Math.floor(f), y = (v - 0.5) * H; o[0] = lerp(-W, W, u); o[1] = mid + y - s.cgHeight; o[2] = lerp(row[i], row[i + 1], f - i) + lean * y - 0.004; }, [0, 0, -1], [1, 0, 0, 1]); // seen from behind, left is +x
        g = q.toGeometry();
      }
      flat.set(key, g);
    }
    if (!g) return null;
    return { shape: g, art: picture(`say${n}`, 1024, 164, (c) => {
      const t = SAYINGS[n - 1], i = t.length > 18 ? t.indexOf(', ') : -1, F = 'bold italic 100px Georgia, "Times New Roman", serif';
      if (i < 0) words(c, t, 512, 82, 96, 960, '#ffffff', '#20242a', F);
      else { words(c, t.slice(0, i + 1), 512, 42, 58, 960, '#ffffff', '#20242a', F); words(c, t.slice(i + 2), 512, 122, 58, 960, '#ffffff', '#20242a', F); }
    }) };
  }
}
