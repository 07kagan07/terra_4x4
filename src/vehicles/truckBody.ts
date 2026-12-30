import * as THREE from 'three';
import { Kit, lerp, Look, rounded, Sink, smooth, Surface, V2, V3, clamp, bump, curve } from './panelMesher';
import { TruckShape } from './truckShape';
import { TruckAtlas } from './truckMaterials';
import { l200Front, l200Rear } from './l200Body';
import { hiluxFront, hiluxRear } from './hiluxBody';
import { jimnyOutside, jimnyUnderlay } from './jimnyBody';
import { squeezer } from './jimnyShape';
import { rubiconOutside, rubiconUnderlay } from './rubiconBody';

export interface BodySinks {
  paint: Sink;
  parts: Sink;
  shell: Sink;
  glass: Sink;
  decal: Sink;
  head: Sink;
  bar: Sink;
  brake: Sink;
  reverse: Sink;
  mech: Sink;
}

// === Finishes ===
export const PLASTIC: Look = { color: 0x1b1d20, rough: 0.74, metal: 0, dirt: 1 };
export const PLASTIC_DARK: Look = { color: 0x0e0f11, rough: 0.82, metal: 0, dirt: 0.8 };
export const GLOSS: Look = { color: 0x08090b, rough: 0.16, metal: 0, dirt: 0.2 };
export const RUBBER: Look = { color: 0x0a0b0c, rough: 0.9, metal: 0, dirt: 0.4 };
export const CHROME: Look = { color: 0xdfe3e7, rough: 0.09, metal: 1, dirt: 0.5 };
export const SATIN: Look = { color: 0xa9afb6, rough: 0.34, metal: 1, dirt: 0.7 };
export const REFLECTOR: Look = { color: 0xd5dade, rough: 0.2, metal: 1, dirt: 0 };
const HOUSING: Look = { color: 0x15171a, rough: 0.35, metal: 0.2, dirt: 0 };
export const AMBER: Look = { color: 0xd8720c, rough: 0.3, metal: 0, dirt: 0.2 };
const BOLT: Look = { color: 0x4b5057, rough: 0.35, metal: 1, dirt: 0.5 };
const CABIN: Look = { color: 0x24272b, rough: 0.86, metal: 0, dirt: 0 };
const CABIN_DARK: Look = { color: 0x131517, rough: 0.85, metal: 0, dirt: 0 };
const HEADLINER: Look = { color: 0x6b6963, rough: 0.95, metal: 0, dirt: 0 };

export const GAP = 0.0032;

export const flip = (l: V2[]): V2[] => l.map((p) => [-p[0], p[1]]);

/** Blocky extruded capitals, one unit wide and high. */
const GLYPHS: Record<string, { o: V2[]; h?: V2[] }> = {
  F: { o: [[0, 0], [0.28, 0], [0.28, 0.36], [0.8, 0.36], [0.8, 0.6], [0.28, 0.6], [0.28, 0.76], [1, 0.76], [1, 1], [0, 1]] },
  O: { o: [[0.16, 0], [0.84, 0], [1, 0.18], [1, 0.82], [0.84, 1], [0.16, 1], [0, 0.82], [0, 0.18]], h: [[0.3, 0.24], [0.7, 0.24], [0.73, 0.28], [0.73, 0.72], [0.7, 0.76], [0.3, 0.76], [0.27, 0.72], [0.27, 0.28]] },
  R: { o: [[0, 0], [0.27, 0], [0.27, 0.34], [0.44, 0.34], [0.69, 0], [1, 0], [0.75, 0.37], [0.95, 0.47], [1, 0.58], [1, 0.84], [0.86, 1], [0, 1]], h: [[0.27, 0.56], [0.7, 0.56], [0.73, 0.6], [0.73, 0.74], [0.7, 0.78], [0.27, 0.78]] },
  D: { o: [[0, 0], [0.78, 0], [1, 0.22], [1, 0.78], [0.78, 1], [0, 1]], h: [[0.27, 0.24], [0.66, 0.24], [0.73, 0.33], [0.73, 0.67], [0.66, 0.76], [0.27, 0.76]] },
  A: { o: [[0, 0], [0.27, 0], [0.34, 0.2], [0.66, 0.2], [0.73, 0], [1, 0], [0.67, 1], [0.33, 1]], h: [[0.41, 0.4], [0.59, 0.4], [0.5, 0.7]] },
  N: { o: [[0, 0], [0.25, 0], [0.25, 0.58], [0.72, 0], [1, 0], [1, 1], [0.75, 1], [0.75, 0.42], [0.28, 1], [0, 1]] },
  G: { o: [[0.16, 0], [1, 0], [1, 0.56], [0.54, 0.56], [0.54, 0.35], [0.73, 0.35], [0.73, 0.24], [0.3, 0.24], [0.27, 0.28], [0.27, 0.72], [0.3, 0.76], [1, 0.76], [1, 1], [0.16, 1], [0, 0.82], [0, 0.18]] },
  H: { o: [[0, 0], [0.27, 0], [0.27, 0.38], [0.73, 0.38], [0.73, 0], [1, 0], [1, 1], [0.73, 1], [0.73, 0.62], [0.27, 0.62], [0.27, 1], [0, 1]] },
  I: { o: [[0.34, 0], [0.66, 0], [0.66, 1], [0.34, 1]] },
  U: { o: [[0.16, 0], [0.84, 0], [1, 0.18], [1, 1], [0.73, 1], [0.73, 0.28], [0.7, 0.24], [0.3, 0.24], [0.27, 0.28], [0.27, 1], [0, 1], [0, 0.18]] },
  X: { o: [[0, 0], [0.3, 0], [0.5, 0.32], [0.7, 0], [1, 0], [0.66, 0.5], [1, 1], [0.7, 1], [0.5, 0.68], [0.3, 1], [0, 1], [0.34, 0.5]] },
  E: { o: [[0, 0], [1, 0], [1, 0.24], [0.28, 0.24], [0.28, 0.38], [0.86, 0.38], [0.86, 0.62], [0.28, 0.62], [0.28, 0.76], [1, 0.76], [1, 1], [0, 1]] },
  M: { o: [[0, 0], [0.2, 0], [0.2, 0.62], [0.5, 0.2], [0.8, 0.62], [0.8, 0], [1, 0], [1, 1], [0.8, 1], [0.5, 0.56], [0.2, 1], [0, 1]] },
  L: { o: [[0, 0], [1, 0], [1, 0.24], [0.28, 0.24], [0.28, 1], [0, 1]] },
  2: { o: [[0, 0], [1, 0], [1, 0.24], [0.42, 0.24], [0.94, 0.56], [1, 0.68], [1, 0.85], [0.85, 1], [0.15, 1], [0, 0.85], [0, 0.66], [0.27, 0.66], [0.31, 0.76], [0.69, 0.76], [0.72, 0.68], [0, 0.24]] },
  0: { o: [[0.16, 0], [0.84, 0], [1, 0.18], [1, 0.82], [0.84, 1], [0.16, 1], [0, 0.82], [0, 0.18]], h: [[0.3, 0.24], [0.7, 0.24], [0.73, 0.28], [0.73, 0.72], [0.7, 0.76], [0.3, 0.76], [0.27, 0.72], [0.27, 0.28]] },
  K: { o: [[0, 0], [0.26, 0], [0.26, 0.34], [0.4, 0.48], [0.7, 0], [1, 0], [0.59, 0.64], [0.97, 1], [0.64, 1], [0.26, 0.64], [0.26, 1], [0, 1]] }
};

/** Letters standing proud of a surface. `map` turns text space (metres from the text centre) into the surface's u, v. */
export function lettering(k: Kit, f: Surface, text: string, w: number, h: number, pitch: number, depth: number, map: (x: number, y: number) => V2, out: V3, bevel = 0.0025): void {
  [...text].forEach((ch, i) => {
    const g = GLYPHS[ch];
    if (!g) return;
    const x0 = (i - (text.length - 1) / 2) * pitch - w / 2;
    const put = (l: V2[]): V2[] => l.map((p) => map(x0 + p[0] * w, (p[1] - 0.5) * h));
    k.panel(f, put(g.o), { holes: g.h ? [put(g.h)] : undefined, off: depth, r: bevel, depth, seg: 1, du: 9, dv: 9, step: 9, out });
  });
}

/** Side walls of a recess (outline going in by `depth`), facing inwards. */
export function well(k: Kit, f: Surface, outline: V2[], depth: number, out: V3, floor = true, draft = 0): void {
  k.panel(f, outline, { off: -depth, r: 0, depth: 0, du: 0.08, dv: 0.08, out, edgeOnly: !floor });
  const N = outline.length;
  let cu = 0;
  let cv = 0;
  for (const p of outline) {
    cu += p[0] / N;
    cv += p[1] / N;
  }
  const a: V3 = [0, 0, 0];
  const b: V3 = [0, 0, 0];
  const c: V3 = [0, 0, 0];
  const n: V3 = [0, 0, 0];
  const ids: number[] = [];
  f(cu, cv, c);
  for (let i = 0; i < N; i++) {
    const [u, v] = outline[i];
    f(u, v, a);
    f(u + 0.002, v, b);
    f(u, v + 0.002, n);
    const ax = b[0] - a[0], ay = b[1] - a[1], az = b[2] - a[2];
    const bx = n[0] - a[0], by = n[1] - a[1], bz = n[2] - a[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const s = (nx * out[0] + ny * out[1] + nz * out[2] < 0 ? -1 : 1) / (Math.hypot(nx, ny, nz) || 1);
    nx *= s; ny *= s; nz *= s;
    const dx = c[0] - a[0], dy = c[1] - a[1], dz = c[2] - a[2];
    ids.push(k.vert(a[0], a[1], a[2], dx, dy, dz));
    k.vert(a[0] - nx * depth + dx * draft, a[1] - ny * depth + dy * draft, a[2] - nz * depth + dz * draft, dx, dy, dz);
  }
  for (let i = 0; i < N; i++) {
    const p = ids[i];
    const q = ids[(i + 1) % N];
    // Two-sided: recess walls are only ever seen from inside, but the winding depends on the outline.
    k.quad(p, q, q + 1, p + 1);
    k.quad(p, q, q + 1, p + 1, true);
  }
}

/** A profile in (z, height) pulled across the truck. */
function sweepX(k: Kit, prof: V2[], x0: number, x1: number, out: V3, nx = 1, bend?: (x: number, p: V3) => void): void {
  const len = [0];
  for (let i = 1; i < prof.length; i++) len.push(len[i - 1] + Math.hypot(prof[i][0] - prof[i - 1][0], prof[i][1] - prof[i - 1][1]));
  const T = len[len.length - 1];
  const vs: number[] = [];
  for (let i = 0; i < prof.length; i++) {
    const t = len[i] / T;
    if (i > 0 && i < prof.length - 1) vs.push(Math.max(0, t - 0.004), Math.min(1, t + 0.0005));
    else vs.push(t);
  }
  k.patch(
    nx,
    1,
    (u, v, o) => {
      const s = clamp(v, 0, 1) * T;
      let i = 0;
      while (i < len.length - 2 && len[i + 1] < s) i++;
      const t = (s - len[i]) / (len[i + 1] - len[i] || 1);
      o[0] = lerp(x0, x1, u);
      o[1] = lerp(prof[i][1], prof[i + 1][1], t);
      o[2] = lerp(prof[i][0], prof[i + 1][0], t);
      if (bend) bend(o[0], o);
    },
    out,
    undefined,
    undefined,
    vs
  );
}

/** Frame looking along `yaw` from the nose: parts inside lamps are built facing +z. */
export function facing(k: Kit, p: V3, yaw: number, pitch: number, fn: () => void): void {
  k.at(p[0], p[1], p[2], fn, pitch, yaw, 0);
}

export function pointOn(f: Surface, u: number, v: number): V3 {
  const o: V3 = [0, 0, 0];
  f(u, v, o);
  return o;
}

export function projector(k: Kit, S: BodySinks, r: number, lit: boolean): void {
  k.to(S.parts, REFLECTOR).lathe([[r * 1.36, 0.004], [r * 1.30, 0.012], [r * 1.18, 0.012], [r * 1.06, -0.012], [r, -0.022]], 24);
  k.use(GLOSS).lathe([[r * 1.36, 0.004], [r * 1.40, -0.03]], 24);
  // Bulging glass lens; the hot core sits behind it
  k.to(lit ? S.head : S.parts, REFLECTOR).lathe([[0, -0.012], [r * 0.16, -0.013], [r * 0.24, -0.016]], 16);
  k.to(S.parts, { color: 0x1a222c, rough: 0.08, metal: 0.9, dirt: 0 }).lathe([[r * 0.22, -0.015], [r * 0.55, -0.010], [r * 0.80, -0.016], [r * 0.98, -0.026]], 24);
  // Cooling fins round the lens
  k.use({ color: 0x0c0e10, rough: 0.5, metal: 0.4, dirt: 0 });
  for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; k.at(Math.cos(a) * r * 1.21, Math.sin(a) * r * 1.21, 0.013, () => k.box(r * 0.16, r * 0.045, 0.004, 0, 0, 0, 0.001), 0, 0, a); }
  k.to(S.glass, { color: 0x7fb0e6, rough: 0.02, metal: 0, alpha: 0.22 }).lathe([[0, 0.016], [r * 0.3, 0.0145], [r * 0.55, 0.009], [r * 0.8, 0.0], [r, -0.02]], 24);
}

export function bowlLamp(k: Kit, S: BodySinks, r: number): void {
  k.to(S.parts, REFLECTOR).lathe([[r * 1.08, 0.012], [r, 0.012], [r * 0.93, -0.004], [r * 0.72, -0.024], [r * 0.4, -0.036], [r * 0.16, -0.038]], 24);
  k.use(CHROME).lathe([[r * 1.10, 0.0], [r * 1.08, 0.012]], 24);
  // Facets of the reflector, the bulb behind its shield
  k.use({ color: 0x9aa1a8, rough: 0.16, metal: 1, dirt: 0 });
  for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2; k.at(Math.cos(a) * r * 0.66, Math.sin(a) * r * 0.66, -0.024, () => k.box(r * 0.52, r * 0.028, 0.004, 0, 0, 0, 0.001, 0, -0.5), 0, 0, a); }
  k.to(S.head).lathe([[0, -0.016], [r * 0.13, -0.020], [r * 0.16, -0.038]], 12);
  k.to(S.parts, CHROME).lathe([[0, -0.004], [r * 0.10, -0.006], [r * 0.12, -0.014]], 12);
}

// =====================================================================================================================

/** Returns how many indices of `parts` and `decal` belong to the outside; the interior follows them. */
export function buildBody(k: Kit, S: BodySinks, T: TruckShape, A: TruckAtlas): { parts: number; decal: number } {
  const squeeze = squeezer(T.id);
  if (squeeze) {
    const J = T.id === 'jimny';
    (J ? jimnyOutside : rubiconOutside)(k, S, T, A);
    const outside = { parts: S.parts.idx.length, decal: S.decal.idx.length }, from = S.parts.pos.length;
    interior(k, S, T, A);
    for (let i = from; i < S.parts.pos.length; i += 3) S.parts.pos[i] = squeeze(S.parts.pos[i]);
    (J ? jimnyUnderlay : rubiconUnderlay)(k, S, T);
    return outside;
  }
  const R = T.isRanger;
  k.sym(() => sidePanels(k, S, T));
  // Fuel flap, left side only
  const fz = T.bedFront;
  const fh = T.railH - 0.010;
  k.to(S.parts, PLASTIC_DARK);
  k.bead(T.flank, rounded([[fz - 0.235, fh - 0.265, 0.025], [fz - 0.075, fh - 0.265, 0.025], [fz - 0.075, fh - 0.115, 0.025], [fz - 0.235, fh - 0.115, 0.025]], 4), 0.0036, 0.0016, { closed: true, off: 0.0010, out: [1, 0, 0], step: 0.025 });
  if (R) {
    // Badges on the bed sides; the right one is not a mirror image
    const u0 = T.zR - 1.23 + 0.345;
    const u1 = u0 + 0.27;
    const right: Surface = (u, v, o) => { T.side(u, v, o); o[0] = -o[0]; };
    k.to(S.decal);
    for (const s of [1, -1]) {
      k.panel(s > 0 ? T.side : right, [[u0, 1.028], [u1, 1.028], [u1, 1.16], [u0, 1.16]], {
        du: 0.1, dv: 0.04, r: 0, depth: 0, off: 0.0015, out: [s, 0, 0], uvRect: s > 0 ? [u1, 1.028, u0, 1.16] : [u0, 1.028, u1, 1.16], atlas: A.side
      });
    }
  }
  hoodAndCowl(k, S, T);
  greenhouse(k, S, T);
  bed(k, S, T);
  if (R) {
    rangerFront(k, S, T, A);
    rangerRear(k, S, T, A);
  } else if (T.id === 'l200') {
    l200Front(k, S, T, A);
    l200Rear(k, S, T, A);
  } else if (T.id === 'hilux') {
    hiluxFront(k, S, T, A);
    hiluxRear(k, S, T, A);
  } else {
    amarokFront(k, S, T, A);
    amarokRear(k, S, T, A);
  }
  const outside = { parts: S.parts.idx.length, decal: S.decal.idx.length };
  interior(k, S, T, A);
  underlay(k, S, T);
  return outside;
}

function sidePanels(k: Kit, S: BodySinks, T: TruckShape): void {
  const R = T.isRanger;
  const M = T.id === 'l200', H = T.id === 'hilux', up = H ? 0.03 : 0;
  const LEFT: V3 = [1, 0, 0];
  const d1 = T.doorFront;
  const d2 = T.doorSplit;
  const d3 = T.doorRear;
  const hTop = T.hb + 0.002;
  const lampRear = R ? { top: 1.106, low: 0.985, z: T.zF + 0.475, zl: T.zF + 0.555 } : H ? { top: 1.050, low: 0.922, z: T.zF + 0.50, zl: T.zF + 0.575 } : { top: 1.018, low: 0.872, z: T.zF + 0.50, zl: T.zF + 0.545 };
  const tTop = (z: number): number => T.shoulder(z) + 0.032 + T.topRoll;
  const reach = R ? 0.112 : H ? 0.092 : 0.09;
  /** Distance outside the opening of a wheel */
  const archD = (z: number, h: number, zc: number): number => (((Math.abs(z - zc) / T.archR) ** T.archN + (Math.max(0, h - T.hub) / T.archH) ** T.archN) ** (1 / T.archN) - 1) * (T.archR + T.archH) * 0.5;
  const shade = (z: number, h: number): number => 1 - 0.34 * smooth(reach + 0.13, reach - 0.02, Math.min(archD(z, h, T.zF), archD(z, h, T.zR)));
  const grid = { du: 0.08, dv: 0.055, shade };

  // --- Front fender ---
  k.to(S.paint);
  const crownLine: V2[] = [];
  const zTip = hoodCorner(T) - 0.004;
  for (let i = 0; i <= 14; i++) {
    const z = lerp(d1, zTip, i / 14);
    crownLine.push([z, tTop(z) - 0.001]);
  }
  const archFrom = R ? 0.76 : 0.80;
  const archCut = R ? 0 : 0.020;
  const fender: V2[] = [
    ...rounded([[d1, T.sill + 0.005], [d1, tTop(d1)]]),
    ...crownLine,
    [zTip, lampRear.top + (R ? 0.008 : 0.014)],
    [lampRear.z, lampRear.top],
    [lampRear.zl, lampRear.low],
    [T.zF + (R ? 0.56 : T.archR + 0.028), R ? 0.965 : 0.845 + up],
    [T.zF + (R ? 0.56 : T.archR + 0.020), archFrom],
    ...T.arch(T.zF, archCut, archFrom, 34, T.sill)
  ];
  k.panel(T.side, fender, { ...grid, gap: GAP, r: 0.005, depth: 0.03, out: LEFT, fineV: [[1.0, 1.2, 0.024]] });

  // --- Doors ---
  const doorPanel = (z0: number, z1: number, handleZ: number): void => {
    const lo = T.doorLow;
    k.to(S.paint);
    const hs = T.shoulder(handleZ) - 0.042;
    k.panel(T.flank, rounded([[z0, hTop], [z0, lo, 0.03], [z1, lo, 0.03], [z1, hTop]]), {
      du: 0.12, dv: 0.055, gap: GAP, r: 0.0045, depth: 0.03, out: LEFT, step: 0.06,
      fineU: [[handleZ - 0.085, handleZ + 0.085, 0.0243]],
      shade: (z, h) => shade(z, h) * (1 - 0.5 * Math.exp(-(((z - handleZ) / 0.075) ** 4) - ((h - hs + 0.004) / 0.024) ** 2)),
      fineV: [[hs - 0.036, hs + 0.084, 0.012], [T.sill + (R ? 0.22 : 0.14), T.sill + (R ? 0.39 : M ? 0.36 : 0.31), 0.013]]
    });
    // Strap handle over its finger recess, with a keyhole on the front door
    const p = pointOn(T.flank, handleZ, hs);
    k.to(R ? S.paint : S.paint);
    k.at(p[0] + 0.031, hs + 0.004, handleZ, () => {
      k.pillow(0.020, 0.034, 0.226, 0.009, 3, (q) => {
        const e = Math.abs(q[2]) / 0.113;
        q[0] -= 0.016 * e ** 4;
        q[1] *= 1 - 0.30 * e ** 5;
        q[1] -= 0.004 * (1 - e * e);
      });
    });
    k.to(S.parts, PLASTIC_DARK);
    for (const s of [-1, 1]) k.at(p[0] + 0.006, hs + 0.003, handleZ + s * 0.094, () => k.pillow(0.036, 0.028, 0.030, 0.008, 1));
    // Keyhole beside the handle of the front door
    if (z1 === d1) k.use(SATIN).cyl(0.0085, 0.008, p[0] + 0.004, hs + 0.004, handleZ - 0.132, 'x', 14);
    if (!R) {
      k.use(CHROME).box(0.004, 0.006, 0.180, p[0] + 0.0410, hs + 0.001, handleZ, 0.0015);
    }
  };
  doorPanel(d2, d1, d2 + 0.155);
  doorPanel(d3, d2, d3 + 0.165);

  // Sill below the doors and the cab corner that carries on into the C-pillar
  k.to(S.paint);
  k.panel(T.flank, [[T.cabEdge(T.sill), T.sill], [d1, T.sill], [d1, T.doorLow], [d3, T.doorLow], [T.cabEdge(T.sill), T.doorLow]], { du: 0.12, dv: 0.03, gap: GAP, r: 0.004, depth: 0.03, out: LEFT });

  // --- Uniside: C-pillar, cant rail and A-pillar as one pressing around the door openings ---
  const top = T.roofH - 0.004;
  const winTop = T.roofH - 0.078;
  const aFront: V2[] = [];
  for (let i = 0; i <= 12; i++) {
    const h = lerp(T.hb + 0.002, top, i / 12);
    aFront.push([T.zA(h), h]);
  }
  const zcBack: V2[] = [];
  for (let i = 0; i <= 10; i++) {
    const h = lerp(top, T.hb, i / 10);
    zcBack.push([T.zC(h), h]);
  }
  // The cab side ends where the bed begins: straight down, or swept forward
  const sweep: V2[] = [];
  if (M) for (let i = 0; i <= 12; i++) { const h = lerp(1.13, 0.80, i / 12); sweep.push([T.cabEdge(h), h]); }
  const frameA = (h: number): number => T.zA(h) - 0.052;
  const doorRearTop = d3 + (R ? 0.185 : 0.125);
  const innerA: V2[] = [];
  for (let i = 0; i <= 10; i++) {
    const h = lerp(winTop, hTop - 0.012, i / 10);
    innerA.push([frameA(h), h]);
  }
  const doorTopR: V2[] = rounded([[d3, hTop - 0.01], [doorRearTop, winTop, 0.07], [d2, winTop + 0.004]], 6).slice(0, -1).slice(1);
  const uniside: V2[] = [
    ...aFront,
    ...zcBack,
    ...sweep,
    [T.cabEdge(T.sill), T.doorLow],
    [d3, T.doorLow],
    [d3, hTop - 0.01],
    ...doorTopR,
    [d2, winTop + 0.004],
    ...innerA
  ];
  k.panel(T.cab, uniside, { du: 0.12, dv: 0.08, gap: 0.001, r: 0.004, depth: 0.022, out: LEFT, fineV: [[winTop + 0.01, top, 0.0165]] });

  // --- Door window frames ---
  const g = GAP;
  const frame = (o: V2[], glass: V2[], tint: number): void => {
    k.to(S.paint);
    k.panel(T.cab, o, { holes: [glass], du: 0.2, dv: 0.11, gap: g, r: 0.004, depth: 0.018, off: -0.002, out: LEFT, step: 0.09 });
    k.to(S.glass, { color: 0x04080b, rough: 0.02, metal: 0, alpha: tint });
    k.panel(T.cab, glass, { step: 0.09, du: 0.2, dv: 0.11, r: 0, depth: 0, off: -0.012, out: LEFT });
    k.to(S.parts, RUBBER);
    k.bead(T.cab, glass, 0.016, 0.006, { closed: true, off: -0.008, out: LEFT, step: 0.09 });
  };
  const fw = 0.034;
  const cw = R ? 0.004 : 0.004;
  const fo: V2[] = [[d2, hTop], ...innerA.slice().reverse().map((p): V2 => [p[0], Math.max(p[1], hTop)]), [d2, winTop + 0.004]];
  const zs0 = frameA(hTop) - 0.012;
  const fg = rounded(
    [[d2 + 0.040, hTop + cw], [zs0 - 0.150, hTop + cw, 0.02], [frameA(hTop + 0.155) - fw, hTop + 0.155, 0.03], [frameA(winTop - fw) - fw * 0.9, winTop - fw, 0.05], [d2 + 0.040, winTop - fw + 0.003, 0.02]], 5
  );
  frame(fo, fg, 0.44);
  const ro: V2[] = [[d3, hTop], [d2, hTop], [d2, winTop + 0.004], ...doorTopR.slice().reverse()];
  // The waist of the Hilux kicks up under the rear window
  const rg = rounded(H
    ? [[d3 + 0.066, hTop + 0.105, 0.02], [d3 + 0.215, hTop + cw + 0.012, 0.07], [d3 + 0.30, hTop + cw, 0.04], [d2 - 0.040, hTop + cw], [d2 - 0.040, winTop - fw + 0.003, 0.02], [doorRearTop + 0.036, winTop - fw, 0.055]]
    : [[d3 + 0.058, hTop + cw], [d2 - 0.040, hTop + cw], [d2 - 0.040, winTop - fw + 0.003, 0.02], [doorRearTop + 0.036, winTop - fw, 0.075]], 6);
  frame(ro, rg, 0.72); // darker glass for the back seat
  // Gloss-black B-pillar covers
  k.to(S.parts, GLOSS);
  for (const [a, b] of [[d2 + 0.006, d2 + 0.034], [d2 - 0.034, d2 - 0.006]]) {
    k.panel(T.cab, rounded([[a, hTop + 0.004], [b, hTop + 0.004], [b, winTop - 0.004], [a, winTop - 0.004]]), { du: 1, dv: 0.09, r: 0.0015, depth: 0.003, seg: 1, off: 0.0005, out: LEFT });
  }
  // Mirror sail in the front corner of the window
  k.use(PLASTIC);
  k.panel(T.cab, rounded([[zs0 - 0.140, hTop + 0.004, 0.012], [zs0 + 0.008, hTop + 0.004, 0.01], [frameA(hTop + 0.145) - 0.014, hTop + 0.150, 0.012]]), { du: 0.1, dv: 0.06, r: 0.003, depth: 0.012, off: 0.002, out: LEFT });
  // Waist rail
  k.use(R || H ? RUBBER : CHROME);
  k.bead(T.cab, [[d3 + 0.006, T.hb + 0.004], [d2 - 0.002, T.hb + 0.004]], 0.018, 0.010, { out: LEFT, off: 0.001 });
  k.bead(T.cab, [[d2 + 0.002, T.hb + 0.004], [zs0 + 0.010, T.hb + 0.004]], 0.018, 0.010, { out: LEFT, off: 0.001 });

  // A-pillar corner: from the door side round to the windscreen
  const corner = (zf: (h: number) => number, gl: Surface, half: (h: number) => number, h0: number, h1: number, dir: number): void => {
    k.to(S.paint);
    k.patch(4, 10, (u, v, o) => {
      const h = lerp(h0, h1, v);
      const p0 = pointOn(T.cab, zf(h), h);
      const x2 = half(h);
      const p2 = pointOn(gl, x2, h);
      const cx = p0[0] - 0.002;
      const cz = p2[2] + dir * 0.004;
      const q = 1 - u;
      o[0] = q * q * p0[0] + 2 * q * u * cx + u * u * p2[0];
      o[1] = h;
      o[2] = q * q * p0[2] + 2 * q * u * cz + u * u * p2[2];
    }, [1, 0, dir * 0.5]);
  };
  corner(T.zA, T.glassFront, T.wsHalf, T.hb + 0.002, T.roofH - 0.006, 1);
  corner(T.zC, T.glassRear, (h) => pointOn(T.cab, T.zC(h), h)[0] - 0.034, 0.90, T.roofH - 0.006, -1);

  // --- Bed side ---
  const bedTop = T.railH - 0.010;
  const b0 = T.bedFront;
  const tail = T.zR - T.tailLen;
  const lz = tail + (R ? 0.245 : H ? 0.185 : M ? 0.200 : 0.225);
  const lampLow = M ? 0.796 : H ? 0.822 : 0.868;
  const bedLow = R ? 0.60 : 0.555;
  const bumperTop = R ? 0.80 : 0.735;
  k.to(S.paint);
  const bedOutline: V2[] = [
    [T.cabEdge(T.sill) + b0 - T.cabRear, T.sill + 0.03],
    ...sweep.slice().reverse().map((p): V2 => [p[0] + b0 - T.cabRear, p[1]]),
    [b0, bedTop],
    [lz, bedTop],
    [lz, lampLow],
    [tail + 0.10, lampLow],
    [tail + 0.10, bumperTop],
    [tail + 0.34, bumperTop],
    [tail + 0.39, bedLow],
    ...T.arch(T.zR, archCut, bedLow, 34, T.sill + 0.03).reverse()
  ];
  k.panel(T.flank, bedOutline, { ...grid, gap: GAP * 0.6, r: 0.005, depth: 0.03, out: LEFT, fineV: [[T.shoulder(T.zR) - 0.05, T.shoulder(T.zR) + 0.06, 0.016]] });

  // Rail cap
  k.to(S.parts, PLASTIC);
  sweepRail(k, T, b0, lz);

  // --- Wheel arches: liner tunnel ---
  k.to(S.shell);
  for (const zc of [T.zF, T.zR]) {
    const path = T.arch(zc, 0.045, T.sill + 0.02, 18);
    const inner = zc > 0 ? 0.50 : 0.565;
    const xo = H ? 0.862 : M ? 0.872 : 0.905;
    const N = path.length - 1;
    k.patch(N, 1, (u, v, o) => {
      const t = clamp(u, 0, 1) * N;
      const i = Math.min(N - 1, Math.floor(t));
      o[0] = lerp(xo, inner, v);
      o[1] = lerp(path[i][1], path[i + 1][1], t - i);
      o[2] = lerp(path[i][0], path[i + 1][0], t - i);
    }, null);
    if (zc < 0) k.panel((u, v, o) => { o[0] = inner; o[1] = v; o[2] = u; }, path, { du: 2, dv: 2, r: 0, depth: 0, out: LEFT });
  }

  // Front bay: inner wall above the arms, so there is no view through the truck
  const bay = T.arch(T.zF, 0.045, 0.70, 14);
  k.panel((u, v, o) => { o[0] = 0.497; o[1] = v; o[2] = u; }, bay, { du: 2, dv: 2, r: 0, depth: 0, out: LEFT });

  if (R) rangerFlares(k, S, T);
  else if (H) hiluxFlares(k, S, T);
  else amarokArches(k, S, T);

  // Mud flaps
  k.to(S.parts, RUBBER);
  const xw = R ? 0.88 : M || H ? 0.775 : 0.82;
  k.box(0.27, 0.25, 0.012, xw - 0.01, T.sill - 0.045, T.zF - T.archR - 0.035, 0.004, 0.10);
  k.box(0.29, 0.30, 0.012, xw - 0.01, T.sill - 0.02, T.zR - T.archR - 0.045, 0.004, 0.10);

  // --- Side steps ---
  const s0 = T.zR + T.archR + 0.10;
  const s1 = T.zF - T.archR - 0.10;
  const hs = T.sill - 0.075;
  steps(k, S, T, s0, s1, hs);

  // --- Mirrors ---
  mirror(k, S, T, zs0 - 0.055, hTop + 0.075);
}

/** Where the bonnet's side shut line meets its leading edge. */
function hoodCorner(T: TruckShape): number {
  let z = 2.1;
  for (let i = 0; i < 12; i++) z = T.hoodFront(T.hoodX(z));
  return z;
}

function sweepRail(k: Kit, T: TruckShape, z0: number, z1: number): void {
  const prof: V2[] = [[0.010, -0.034], [0.011, -0.012], [0.004, 0.0], [-0.012, 0.006], [-0.075, 0.006], [-0.098, 0.002], [-0.106, -0.010], [-0.106, -0.05]];
  k.patch(16, 1, (u, v, o) => {
    const z = lerp(z0 - 0.004, z1 + 0.002, u);
    const t = clamp(v, 0, 1) * (prof.length - 1);
    const i = Math.min(prof.length - 2, Math.floor(t));
    const p = pointOn(T.side, z, T.railH - 0.02);
    o[0] = p[0] + lerp(prof[i][0], prof[i + 1][0], t - i);
    o[1] = T.railH + lerp(prof[i][1], prof[i + 1][1], t - i);
    o[2] = z;
  }, [0, 1, 0], undefined, undefined, Array.from({ length: (prof.length - 1) * 2 + 1 }, (_, i) => i / ((prof.length - 1) * 2)));
}

/** Black overfenders: a broad flat band with a sharp outer edge, lower and squarer than pocket flares. */
function hiluxFlares(k: Kit, S: BodySinks, T: TruckShape): void {
  const D = curve([[0, 0.092], [0.10, 0.086], [0.22, 0.076], [0.45, 0.050], [0.74, 0.014], [0.86, 0.002], [0.94, -0.004], [1, -0.002]]);
  const O = curve([[0, -0.004], [0.10, 0.008], [0.22, 0.026], [0.45, 0.034], [0.74, 0.038], [0.86, 0.030], [0.94, 0.012], [1, -0.020]]);
  const vs = [0, 0.07, 0.13, 0.20, 0.27, 0.45, 0.66, 0.78, 0.86, 0.93, 1];
  for (const zc of [T.zF, T.zR]) {
    const front = zc > 0;
    archBand(k, T, S.parts, T.arch(zc, 0, front ? 0.50 : T.sill + 0.032, 30, front ? T.sill + 0.004 : 0.557), D, O, vs, (z, h) => pointOn(T.side, z, h)[0] + (front ? 0.004 * smooth(0.86, 0.80, h) * smooth(zc, zc + 0.3, z) : 0));
  }
}

function steps(k: Kit, S: BodySinks, T: TruckShape, s0: number, s1: number, hs: number): void {
  const zc = (s0 + s1) / 2;
  const L = s1 - s0;
  if (T.isRanger) {
    k.at(0, 0, 0, () => {
      k.to(S.parts, PLASTIC);
      k.at(0.90, hs, zc, () => {
        k.pillow(0.19, 0.05, L, 0.018, 2, (q) => {
          q[1] -= 0.014 * smooth(0.02, 0.095, q[0]);
          const e = smooth(L / 2 - 0.18, L / 2, Math.abs(q[2]));
          q[0] -= 0.05 * e * smooth(-0.095, 0.095, q[0]);
        });
        k.use(SATIN).box(0.018, 0.010, L - 0.24, 0.078, 0.014, 0, 0.004);
        k.use(RUBBER);
        for (let i = 0; i < 4; i++) k.box(0.012, 0.008, L - 0.34, -0.045 + i * 0.028, 0.0265, 0, 0.003);
      });
    });
  } else if (T.id === 'hilux') {
    // Flat black board with a bright tread
    k.to(S.parts, PLASTIC).at(0.862, hs + 0.006, zc, () => {
      k.pillow(0.165, 0.052, L + 0.06, 0.016, 2, (q) => { q[1] -= 0.012 * smooth(0.02, 0.08, q[0]); q[0] -= 0.055 * smooth(L / 2 - 0.12, L / 2 + 0.03, Math.abs(q[2])) * smooth(-0.08, 0.08, q[0]); });
      k.use(SATIN).box(0.075, 0.008, L - 0.36, 0.004, 0.026, 0, 0.003);
      k.use(RUBBER);
      for (let i = -1; i <= 1; i++) k.box(0.010, 0.008, L - 0.42, 0.004 + i * 0.022, 0.0305, 0, 0.002);
    });
  } else {
    k.to(S.parts, SATIN);
    const x = T.id === 'l200' ? 0.918 : 0.955;
    k.tube([[x - 0.16, hs + 0.05, s0 - 0.02], [x - 0.04, hs + 0.004, s0 + 0.05], [x, hs, s0 + 0.16], [x, hs, s1 - 0.16], [x - 0.04, hs + 0.004, s1 - 0.05], [x - 0.16, hs + 0.05, s1 + 0.02]], 0.036, 14, { smooth: 28 });
    k.use(PLASTIC);
    for (const z of [lerp(s0, s1, 0.27), lerp(s0, s1, 0.74)]) k.box(0.052, 0.012, 0.34, x, hs + 0.034, z, 0.005);
  }
  k.to(S.parts, PLASTIC_DARK);
  for (const t of [0.14, 0.5, 0.86]) k.box(0.34, 0.034, 0.05, 0.72, hs - 0.012, lerp(s0, s1, t), 0.006, 0, 0, -0.10);
}

function mirror(k: Kit, S: BodySinks, T: TruckShape, z: number, h: number): void {
  const R = T.isRanger;
  const x0 = pointOn(T.cab, z, h)[0];
  const w = R ? 0.225 : 0.215;
  const hh = R ? 0.215 : 0.185;
  const cx = x0 + 0.075 + w / 2;
  k.to(S.parts, PLASTIC);
  // Arm
  k.tube([[x0 - 0.01, h - 0.035, z + 0.005], [x0 + 0.05, h - 0.040, z + 0.012], [x0 + 0.13, h - 0.030, z + 0.010]], 0.026, 10, { smooth: 6, sy: 1.5 });
  k.at(cx, h + 0.035, z + 0.02, () => {
    const shell = (q: V3): void => {
      const f = smooth(-0.05, 0.07, q[2]);
      // Tapers towards the front and the outer top corner
      q[0] *= 1 - 0.20 * f;
      q[1] *= 1 - 0.26 * f;
      q[1] -= 0.020 * smooth(0.0, w / 2, q[0]) * smooth(0, hh / 2, q[1]);
      q[2] -= 0.030 * smooth(0, w / 2, q[0]);
    };
    // Lower body in grained plastic, cap in chrome or paint
    k.use(PLASTIC).pillow(w, hh, 0.13, 0.045, 3, (q) => { shell(q); });
    const cap = (q: V3): void => {
      shell(q);
      q[0] *= 1.018;
      q[1] = q[1] * 1.02 + 0.001;
      q[2] = q[2] * 1.015 + 0.004;
      const low = -0.022;
      if (q[1] < low) q[1] = low + (q[1] - low) * 0.02;
    };
    if (R) k.to(S.parts, CHROME);
    else k.to(S.paint);
    k.pillow(w, hh, 0.128, 0.045, 3, (q) => { cap(q); });
    // Turn signal blade
    k.to(S.parts, AMBER);
    k.at(0.034, -0.030, 0.050, () => k.pillow(0.115, 0.012, 0.022, 0.005, 1), 0, -0.24, 0);
    // Glass
    k.use(PLASTIC_DARK);
    const face: Surface = (u, v, o) => { o[0] = u; o[1] = v; o[2] = -0.0665 - 0.030 * smooth(0, w / 2, u); };
    k.use({ color: 0xb8c2cc, rough: 0.03, metal: 1, dirt: 0 });
    k.panel(face, rounded([[-w * 0.42, -hh * 0.40, 0.03], [w * 0.42, -hh * 0.38, 0.03], [w * 0.41, hh * 0.32, 0.03], [-w * 0.42, hh * 0.40, 0.03]], 4), { du: 0.06, dv: 0.2, r: 0.002, depth: 0.012, off: 0.012, seg: 1, out: [0, 0, -1] });
  });
}

function rangerFlares(k: Kit, S: BodySinks, T: TruckShape): void {
  // Pocket-style flares: distance outside the opening, and how far they stand off the body
  const D = curve([[0, 0.112], [0.12, 0.106], [0.30, 0.078], [0.50, 0.046], [0.68, 0.014], [0.80, -0.003], [0.90, -0.007], [1, -0.002]]);
  const O = curve([[0, -0.006], [0.12, 0.018], [0.30, 0.056], [0.50, 0.084], [0.68, 0.098], [0.80, 0.092], [0.90, 0.074], [1, 0.030]]);
  const vs = [0, 0.06, 0.13, 0.22, 0.34, 0.48, 0.6, 0.69, 0.77, 0.84, 0.91, 1];
  for (const zc of [T.zF, T.zR]) {
    const from = zc > 0 ? 0.545 : T.sill + 0.02;
    const to = zc > 0 ? T.sill + 0.0 : 0.60;
    k.to(S.parts, PLASTIC);
    const f = archBand(
      k, T, S.parts, T.arch(zc, 0, from, 30, to), D, O, vs,
      (z, h, v) => lerp(0.934, pointOn(T.side, z, h)[0], smooth(0.45, 0.05, v)),
      (u) => 1 - 0.10 * (smooth(0.10, 0, u) + smooth(0.90, 1, u))
    );
    // Bolts sunk into round pockets, a rubber lip where the flare meets the paint
    for (let i = 0; i < 9; i++) {
      const u = 0.07 + (i / 8) * 0.86, p = pointOn(f, u, 0.42), q = pointOn(f, u, 0.36), r = pointOn(f, u, 0.48);
      const dr = Math.hypot(r[1] - q[1], r[2] - q[2]) || 1, tilt = Math.atan2(r[0] - q[0], dr), a = Math.atan2(q[1] - r[1], q[2] - r[2]);
      // +z of the bolt looks out of the flare
      const n = new THREE.Vector3(Math.cos(tilt), Math.sin(tilt) * Math.sin(a), Math.sin(tilt) * Math.cos(a));
      k.push(new THREE.Matrix4().compose(new THREE.Vector3(p[0], p[1], p[2]), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n), new THREE.Vector3(1, 1, 1)), () => {
        k.use(PLASTIC_DARK).lathe([[0.0085, 0.0005], [0.0125, 0.0022], [0.0165, 0.0002]], 14);
        k.use(BOLT).lathe([[0, 0.0045], [0.0055, 0.0040], [0.0075, 0.0010]], 10);
      });
    }
    k.use(RUBBER);
    const lip: V3[] = [];
    for (let i = 0; i <= 34; i++) { const p = pointOn(f, i / 34, 0.02); lip.push([p[0] + 0.003, p[1], p[2]]); }
    k.tube(lip, 0.0055, 6);
  }
}

/** Pressed arch lips: a flat band standing proud of the fender, rolled into the wheel well. */
function amarokArches(k: Kit, S: BodySinks, T: TruckShape): void {
  const D = curve([[0, 0.090], [0.12, 0.080], [0.24, 0.068], [0.40, 0.050], [0.75, 0.010], [0.86, 0.000], [0.94, -0.004], [1, -0.002]]);
  const O = curve([[0, -0.004], [0.12, 0.003], [0.24, 0.016], [0.40, 0.0205], [0.75, 0.0225], [0.86, 0.017], [0.94, 0.004], [1, -0.022]]);
  const vs = [0, 0.09, 0.15, 0.20, 0.26, 0.36, 0.55, 0.75, 0.82, 0.88, 0.94, 1];
  for (const zc of [T.zF, T.zR]) {
    const from = zc > 0 ? 0.484 : T.sill + 0.032;
    const to = zc > 0 ? T.sill + 0.004 : 0.557;
    archBand(k, T, S.paint, T.arch(zc, 0, from, 30, to), D, O, vs, (z, h) => pointOn(T.side, z, h)[0] + (zc > 0 ? 0.004 * smooth(0.86, 0.80, h) * smooth(zc, zc + 0.3, z) : 0));
  }
}

/** Sweeps a section (distance outside the opening, stand-off) along a wheel arch. */
function archBand(k: Kit, T: TruckShape, sink: Sink, P: V2[], D: (v: number) => number, O: (v: number) => number, vs: number[], body: (z: number, h: number, v: number) => number, end: (u: number) => number = () => 1): Surface {
  const M = P.length - 1;
  const f: Surface = (u, v, o) => {
    const t = clamp(u, 0, 1) * M;
    const i = Math.min(M - 1, Math.floor(t));
    const a = P[Math.max(0, i - 1)];
    const b = P[i];
    const c = P[i + 1];
    const e = P[Math.min(M, i + 2)];
    const w = t - i;
    const tx = lerp(c[0] - a[0], e[0] - b[0], w);
    const ty = lerp(c[1] - a[1], e[1] - b[1], w);
    const l = Math.hypot(tx, ty) || 1;
    const d = D(v);
    const z = lerp(b[0], c[0], w) + (ty / l) * d;
    const h = lerp(b[1], c[1], w) - (tx / l) * d;
    o[0] = body(z, Math.min(h, T.shoulder(z) + 0.03), v) + O(v) * end(u);
    o[1] = h;
    o[2] = z;
  };
  k.to(sink);
  k.patch(M, 1, f, [1, 0, 0], undefined, undefined, vs);
  // Back of the lip: runs on into the wheel well, so that nobody looks out between flare and body from behind
  const look = k.look;
  k.to(k.sinks[1], PLASTIC_DARK);
  k.patch(M, 2, (u, v, o) => {
    const a = pointOn(f, u, 0.97), b = pointOn(f, u, 0.45), l = Math.hypot(b[1] - a[1], b[2] - a[2]) || 1, w = clamp(v, 0, 1);
    // Straight in from the lip, half a centimetre inside the opening: it hides the folded edge of the panel as well
    o[0] = lerp(a[0] - 0.003, 0.72, w);
    o[1] = a[1] - ((b[1] - a[1]) / l) * 0.005 * smooth(0, 0.2, w);
    o[2] = a[2] - ((b[2] - a[2]) / l) * 0.005 * smooth(0, 0.2, w);
  }, null);
  k.use(look);
  return f;
}

function hoodAndCowl(k: Kit, S: BodySinks, T: TruckShape): void {
  const R = T.isRanger;
  const UP: V3 = [0, 1, 0];
  // Bonnet
  const left: V2[] = [];
  const zr = T.hoodRear(0.80);
  const zfEnd = hoodCorner(T);
  for (let i = 0; i <= 16; i++) {
    const z = lerp(Math.max(zr - 0.03, 0.86), zfEnd, i / 16);
    left.push([T.hoodX(z), z]);
  }
  const front: V2[] = [];
  const xf = T.hoodX(zfEnd);
  for (let i = 1; i <= 21; i++) {
    const x = lerp(xf, -xf, i / 22);
    front.push([x, T.hoodFront(x)]);
  }
  const rear: V2[] = [];
  const xr = T.hoodX(left[0][1]) - 0.015;
  for (let i = 0; i <= 22; i++) {
    const x = lerp(-xr, xr, i / 22);
    rear.push([x, Math.max(T.hoodRear(x), 0.86)]);
  }
  k.to(S.paint);
  k.panel(T.hood, [...left, ...front, ...flip(left).reverse(), ...rear], {
    du: 0.075, dv: 0.055, gap: GAP, r: 0.006, depth: 0.03, out: UP,
    fineV: [[zfEnd - 0.10, 2.35, 0.018]],
    fineU: R ? [[0.32, 0.56, 0.020], [-0.56, -0.32, 0.020]] : [[0.46, 0.64, 0.0129], [-0.64, -0.46, 0.0129]]
  });

  // Closes the corner where bonnet, fender tip and lamp meet
  const H = T.id === 'hilux', hc = R ? 1.096 : H ? 1.090 : 1.060;
  k.sym(() => k.patch(10, 3, (u, v, o) => {
    T.wrap()(lerp(T.id === 'l200' || H ? 0.64 : R ? 0.68 : 0.70, 0.92, u), hc - 0.004, o);
    o[1] = hc - 0.004 + (R ? 0.010 : 0.014) * v;
    o[2] -= 0.002 + (R ? 0.105 : 0.075) * v;
  }, UP));

  // Cowl: black scuttle panel between bonnet and glass, with louvres
  const h0 = T.hb - 0.012;
  k.to(S.parts, PLASTIC);
  k.patch(16, 4, (u, v, o) => {
    const x = lerp(-0.86, 0.86, u);
    const a = pointOn(T.hood, x, T.hoodRear(x) + 0.03);
    const w = Math.min(Math.abs(x), T.wsHalf(T.hb) + 0.02) * Math.sign(x);
    const b = pointOn(T.glassFront, w, T.hb + 0.015);
    o[0] = x;
    o[1] = lerp(a[1] - 0.035, b[1], v) - 0.012 * Math.sin(v * Math.PI);
    o[2] = lerp(a[2], b[2] - 0.006, v);
  }, UP);
  k.use(PLASTIC_DARK);
  for (let i = -7; i <= 7; i++) {
    const x = i * 0.095;
    const z = lerp(T.hoodRear(x) + 0.01, pointOn(T.glassFront, x, T.hb)[2], 0.5);
    k.box(0.07, 0.006, 0.018, x, h0 + 0.006, z, 0.002, 0.3);
  }

  // Windscreen
  const pane: V2[] = [];
  const H0 = T.hb - 0.004;
  const H1 = T.roofH - 0.022;
  for (let i = 0; i <= 12; i++) {
    const h = lerp(H0, H1, i / 12);
    pane.push([T.wsHalf(h) - 0.004, h]);
  }
  const ring = [...pane, ...flip(pane).reverse()];
  k.to(S.glass, { color: 0x04080a, rough: 0.02, metal: 0, alpha: 0.30 });
  k.panel(T.glassFront, ring, { du: 0.12, dv: 0.06, r: 0, depth: 0, out: [0, 0.5, 1] });
  // Ceramic edge, sun strip and rubber
  k.to(S.parts, GLOSS);
  const inner: V2[] = [];
  for (let i = 0; i <= 12; i++) {
    const h = lerp(H0 + 0.045, H1 - 0.05, i / 12);
    inner.push([T.wsHalf(h) - 0.036, h]);
  }
  k.panel(T.glassFront, ring, { holes: [[...inner, ...flip(inner).reverse()]], du: 0.14, dv: 0.08, r: 0, depth: 0, off: 0.0012, out: [0, 0.5, 1], step: 0.08 });
  k.use(RUBBER);
  k.bead(T.glassFront, ring, 0.014, 0.005, { closed: true, off: 0.0, out: [0, 0.5, 1], step: 0.09 });
  // Sensor housing behind the glass
  k.use(PLASTIC_DARK);
  const m = pointOn(T.glassFront, 0, T.roofH - 0.10);
  k.box(0.10, 0.09, 0.05, 0, m[1], m[2] - 0.045, 0.012, -0.9);

  // Wipers, parked low on the glass
  const wiper = (x0: number, x1: number, hPark: number): void => {
    const on = (x: number, h: number, d: number): V3 => {
      const p = pointOn(T.glassFront, x, h);
      return [p[0], p[1] + d * 0.7, p[2] + d * 0.7];
    };
    k.use(PLASTIC_DARK);
    const piv = on(x0, T.hb - 0.02, 0.02);
    k.cyl(0.017, 0.03, piv[0], piv[1], piv[2], 'y', 10);
    const mid = lerp(x0, x1, 0.56);
    k.tube([piv, on(lerp(x0, mid, 0.5), lerp(T.hb, hPark, 0.4), 0.034), on(mid, hPark, 0.026)], 0.0065, 6, { smooth: 6 });
    const bl: V3[] = [];
    for (let i = 0; i <= 8; i++) {
      const x = lerp(x0 + (x1 - x0) * 0.10, x1, i / 8);
      bl.push(on(x, hPark + 0.012 * (i / 8) - 0.006, 0.012 + 0.006 * Math.sin((i / 8) * Math.PI)));
    }
    k.tube(bl, 0.0062, 6, { sy: 1.6 });
    k.use(RUBBER).tube(bl.map((p): V3 => [p[0], p[1] - 0.007, p[2] - 0.006]), 0.003, 5);
  };
  wiper(0.60, 0.02, T.hb + 0.050);
  wiper(-0.05, -0.62, T.hb + 0.045);
}

function greenhouse(k: Kit, S: BodySinks, T: TruckShape): void {
  const R = T.isRanger;
  const UP: V3 = [0, 1, 0];
  const BACK: V3 = [0, 0, -1];
  // --- Roof ---
  const xe = pointOn(T.cab, -0.3, T.roofH)[0] - 0.012;
  const zf = (x: number): number => pointOn(T.glassFront, x, T.roofH - 0.018)[2] - 0.002;
  const zb = (x: number): number => pointOn(T.glassRear, x, T.roofH - 0.01)[2] - 0.004;
  const f: V2[] = [];
  const b: V2[] = [];
  for (let i = 0; i <= 16; i++) {
    const x = lerp(xe, -xe, i / 16);
    f.push([x, zf(x)]);
    b.push([-x, zb(x)]);
  }
  k.to(S.paint);
  k.panel(T.roof, [...f, ...b], {
    du: 0.05, dv: 0.09, r: 0.004, depth: 0.02, out: UP,
    fineV: [[zf(0) - 0.24, zf(0), 0.022], [zb(0), zb(0) + 0.10, 0.025]]
  });
  // Drip channel strips
  k.to(S.parts, RUBBER);
  k.sym(() => {
    k.tube([[xe + 0.003, T.roofH - 0.004, zf(xe) - 0.02], [xe + 0.004, T.roofH + 0.004, 0], [xe + 0.003, T.roofH - 0.003, zb(xe) + 0.02]], 0.0048, 6, { smooth: 10 });
  });

  // --- Rear wall with its window ---
  const half = (h: number): number => pointOn(T.cab, T.zC(h), h)[0] - 0.034;
  const wall: V2[] = [];
  for (let i = 0; i <= 12; i++) {
    const h = lerp(0.90, T.roofH - 0.012, i / 12);
    wall.push([half(h), h]);
  }
  const wb = T.hb + 0.055;
  const wt = T.roofH - 0.115;
  const win = rounded([[-0.635, wb, 0.05], [0.635, wb, 0.05], [0.565, wt, 0.06], [-0.565, wt, 0.06]], 6);
  k.to(S.paint);
  k.panel(T.glassRear, [...wall, ...flip(wall).reverse()], { holes: [win], du: 0.12, dv: 0.08, r: 0.004, depth: 0.02, out: BACK });
  k.to(S.glass, { color: 0x030506, rough: 0.02, metal: 0, alpha: 0.74 });
  k.panel(T.glassRear, win, { du: 0.15, dv: 0.15, r: 0, depth: 0, off: -0.006, out: BACK });
  k.to(S.parts, RUBBER);
  k.bead(T.glassRear, win, 0.026, 0.008, { closed: true, off: -0.002, out: BACK });
  // Slider rails
  for (const x of [-0.20, 0.20]) k.bead(T.glassRear, [[x, wb + 0.01], [x, wt - 0.01]], 0.018, 0.006, { off: -0.004, out: BACK });
  // High brake light
  const ch = T.roofH - 0.062;
  const stop = rounded([[-0.13, ch - 0.016, 0.012], [0.13, ch - 0.016, 0.012], [0.12, ch + 0.016, 0.012], [-0.12, ch + 0.016, 0.012]], 4);
  k.use(PLASTIC_DARK).panel(T.glassRear, stop.map((p): V2 => [p[0] * 1.08, (p[1] - ch) * 1.35 + ch]), { r: 0.003, depth: 0.012, off: 0.006, out: BACK, du: 0.1 });
  k.to(S.brake).panel(T.glassRear, stop, { r: 0.002, depth: 0.004, off: 0.009, out: BACK, du: 0.1 });

  // --- Roof furniture ---
  const zr0 = zb(0.5) + 0.12;
  const zr1 = zf(0.5) - 0.14;
  if (T.id !== 'hilux') k.sym(() => {
    const x = xe - 0.052;
    const y = (z: number): number => pointOn(T.roof, x, z)[1];
    if (R) {
      k.to(S.parts, SATIN);
      const pts: V3[] = [];
      for (let i = 0; i <= 12; i++) {
        const t = i / 12;
        const z = lerp(zr0, zr1, t);
        pts.push([x, y(z) + 0.046 * Math.min(1, Math.sin(Math.PI * t) * 2.2) + 0.004, z]);
      }
      k.tube(pts, 0.0155, 10, { smooth: 24, sy: 1.15 });
      k.use(PLASTIC);
      for (const [z, r] of [[zr0 + 0.05, -0.35], [zr1 - 0.05, 0.35]]) k.at(x, y(z) + 0.014, z, () => k.pillow(0.040, 0.044, 0.15, 0.016, 2), r);
    } else {
      k.to(S.parts, SATIN);
      k.at(x, y(0) + 0.034, (zr0 + zr1) / 2, () => k.pillow(0.030, 0.026, zr1 - zr0, 0.010, 2, (q) => { q[1] -= 0.024 * smooth(0.40, 0.5, Math.abs(q[2]) / (zr1 - zr0)); }));
      k.use(PLASTIC);
      for (const z of [zr0 + 0.06, (zr0 + zr1) / 2, zr1 - 0.06]) k.at(x, y(z) + 0.008, z, () => k.pillow(0.036, 0.036, 0.10, 0.012, 1));
    }
  });
  k.to(S.parts, PLASTIC);
  if (R) {
    const z = zf(0) - 0.17;
    const y = pointOn(T.roof, 0, z)[1];
    k.at(0, y + 0.006, z, () => k.pillow(0.040, 0.026, 0.070, 0.012, 2));
    k.tube([[0, y + 0.012, z], [0, y + 0.18, z - 0.17], [0, y + 0.30, z - 0.30]], 0.0028, 5);
    k.cyl(0.006, 0.03, 0, y + 0.028, z - 0.014, 'y', 8);
  } else {
    const z = zb(0) + 0.20;
    const y = pointOn(T.roof, 0, z)[1];
    k.at(0, y + 0.024, z, () => k.pillow(0.040, 0.066, 0.15, 0.018, 3, (q) => {
      const t = (q[1] + 0.033) / 0.066;
      q[0] *= 1 - 0.75 * t;
      q[2] = q[2] * (1 - 0.72 * t) - 0.045 * t;
    }));
    if (T.id === 'l200' || T.id === 'hilux') return;
    // Slim LED bar on low mounts at the front edge of the roof
    const zl = zf(0) - 0.13;
    const bx = (x: number): number => zl - 0.05 * (x / 0.55) ** 2;
    const yb = pointOn(T.roof, 0, zl)[1] + 0.040;
    k.to(S.parts, PLASTIC);
    k.patch(14, 1, (u, v, o) => {
      const x = lerp(-0.55, 0.55, u);
      const a = v * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      o[0] = x;
      o[1] = yb + 0.021 * Math.sign(s) * Math.abs(s) ** 0.45;
      o[2] = bx(x) + 0.030 * Math.sign(c) * Math.abs(c) ** 0.45;
    }, null, undefined, undefined, Array.from({ length: 21 }, (_, i) => i / 20));
    for (const x of [-0.552, 0.552]) k.box(0.014, 0.046, 0.066, x, yb, bx(x), 0.006);
    for (const x of [-0.42, 0.42]) k.box(0.03, 0.05, 0.05, x, yb - 0.030, bx(x) - 0.01, 0.006);
    k.to(S.bar);
    const lens: Surface = (x, h, o) => { o[0] = x; o[1] = h; o[2] = bx(x) + 0.0315; };
    k.panel(lens, rounded([[-0.53, yb - 0.014, 0.01], [0.53, yb - 0.014, 0.01], [0.53, yb + 0.014, 0.01], [-0.53, yb + 0.014, 0.01]], 3), { du: 0.12, dv: 1, r: 0.002, depth: 0.003, out: [0, 0, 1] });
    k.to(S.parts, PLASTIC_DARK);
    for (let i = -9; i <= 9; i++) k.box(0.003, 0.028, 0.004, i * 0.0555, yb, bx(i * 0.0555) + 0.032, 0.001);
  }
}

function bed(k: Kit, S: BodySinks, T: TruckShape): void {
  const R = T.isRanger;
  const UP: V3 = [0, 1, 0];
  const LINER: Look = { color: 0x17191b, rough: 0.86, metal: 0, dirt: 0.35 };
  const z0 = T.bedFront - 0.035;
  const z1 = T.zR - T.tailLen + 0.115;
  const M = T.id === 'l200';
  const xi = R ? 0.775 : M ? 0.765 : T.id === 'hilux' ? 0.755 : 0.805;
  const fl = T.bedFloor;
  const top = T.railH - 0.03;
  k.to(S.parts, LINER);
  // Ribbed floor
  const ribs: number[] = [];
  const P = 0.092;
  const prof = (x: number): number => {
    const a = Math.abs((((x / P + 0.5) % 1) + 1) % 1 - 0.5) * P;
    return 0.011 * smooth(0.031, 0.022, a);
  };
  for (let i = -8; i <= 8; i++) for (const d of [-0.031, -0.022, 0.022, 0.031]) ribs.push(i * P + d);
  const us = [-xi, ...ribs.filter((x) => Math.abs(x) < xi - 0.01), xi].map((x) => (x + xi) / (2 * xi));
  k.patch(1, 3, (u, v, o) => { const x = lerp(-xi, xi, u); o[0] = x; o[1] = fl + prof(x); o[2] = lerp(z1, z0, v); }, UP, undefined, us);
  // Walls with upright ribs
  const wallRibs = (len: number, n: number): { us: number[]; f: (t: number) => number } => {
    const p = len / n;
    const u: number[] = [0];
    for (let i = 0; i < n; i++) for (const d of [0.30, 0.38, 0.62, 0.70]) u.push((i + d) / n);
    u.push(1);
    return { us: u, f: (t) => { const a = Math.abs((((t * n) % 1) + 1) % 1 - 0.5) * p; return 0.012 * smooth(0.20 * p, 0.12 * p, a); } };
  };
  const wr = wallRibs(z0 - z1, 13);
  const tubF = Math.min(T.zR + T.archR + 0.06, z0 - 0.002);
  const tubR = T.zR - T.archR - 0.06;
  const tubH = R ? 1.095 : 1.045;
  const tubX = R ? 0.555 : 0.545;
  k.sym(() => {
    k.patch(1, 3, (u, v, o) => {
      o[2] = lerp(z1, z0, u);
      o[1] = lerp(fl, top, v);
      o[0] = xi + 0.012 * v - wr.f(u) * smooth(0, 0.06, v) * smooth(1, 0.9, v);
    }, [-1, 0, 0], undefined, wr.us, [0, 0.06, 0.5, 0.9, 1]);
    // Wheel tub
    k.at((xi + tubX) / 2 + 0.01, (fl + tubH) / 2 - 0.03, (tubF + tubR) / 2, () =>
      k.pillow(xi - tubX + 0.03, tubH - fl + 0.06, tubF - tubR, 0.07, 2, (q) => { q[2] *= 1 - 0.12 * smooth(-0.1, 0.17, q[1]); })
    );
    // Tie-down loops
    k.use(SATIN);
    for (const z of [z0 - 0.12, z1 + 0.16]) {
      k.box(0.010, 0.05, 0.05, xi - 0.004, fl + 0.30, z, 0.004);
      k.tube([[xi - 0.01, fl + 0.29, z - 0.02], [xi - 0.045, fl + 0.265, z - 0.018], [xi - 0.045, fl + 0.265, z + 0.018], [xi - 0.01, fl + 0.29, z + 0.02]], 0.005, 6, { smooth: 10 });
    }
    k.use(LINER);
  });
  const fr = wallRibs(2 * xi, 15);
  for (const [z, d] of [[z0, -1], [z1, 1]]) {
    k.patch(1, 3, (u, v, o) => {
      o[0] = lerp(-xi, xi, u) * (1 + 0.015 * v);
      o[1] = lerp(fl, top, v);
      o[2] = z + d * fr.f(u) * smooth(0, 0.06, v) * smooth(1, 0.9, v);
    }, [0, 0, d], undefined, fr.us, [0, 0.06, 0.5, 0.9, 1]);
  }
  // Header rail and tailgate cap
  k.use(PLASTIC);
  k.at(0, T.railH - 0.012, T.bedFront - 0.018, () => k.pillow(2 * xi + 0.20, 0.034, 0.062, 0.010, 1));
  const zt = pointOn(T.tail(), 0, T.railH)[2];
  k.at(0, T.railH - 0.012, zt + 0.047, () => k.pillow(2 * xi + 0.02, 0.034, 0.096, 0.012, 2));

  if (T.id === 'amarok') amarokGear(k, S, T, z0, z1);
  if (T.id === 'hilux' || R) hiluxHoop(k, S, T);
  if (M) {
    // Roll-up cover: narrow slats under a soft top, held by side rails
    k.to(S.parts, { color: 0x0f1012, rough: 0.78, metal: 0, dirt: 0.6 });
    const y = T.railH + 0.010;
    const slats = 15;
    const vs: number[] = [0];
    for (let i = 0; i < slats; i++) for (const d of [0.04, 0.12, 0.88, 0.96]) vs.push((i + d) / slats);
    vs.push(1);
    k.patch(10, 1, (u, v, o) => {
      const x = lerp(-1, 1, u);
      const a = Math.abs((((v * slats) % 1) + 1) % 1 - 0.5) * 2;
      o[0] = x * (xi + 0.045);
      o[1] = y + 0.022 * (1 - x ** 4) - 0.005 * smooth(0.78, 0.94, a);
      o[2] = lerp(z1 + 0.012, z0 + 0.004, v);
    }, UP, undefined, undefined, vs);
    k.use(SATIN);
    k.sym(() => k.at(xi + 0.040, y + 0.004, (z0 + z1) / 2, () => k.pillow(0.030, 0.020, z0 - z1 - 0.02, 0.006, 1)));
    k.use(PLASTIC);
    k.at(0, y + 0.030, z0 - 0.07, () => k.pillow(2 * xi + 0.02, 0.040, 0.15, 0.018, 2));
  }
}

/** Black sports bar behind the cab: flat section, laid back, with a wing along the bed rail. */
function hiluxHoop(k: Kit, S: BodySinks, T: TruckShape): void {
  const zh = T.bedFront - 0.10, top = T.railH + 0.40, x = T.isRanger ? 0.805 : 0.785;
  if (T.isRanger) {
    // Bright inlay along the wings, as on the top trim level
    k.to(S.parts, SATIN);
    k.sym(() => k.tube(Array.from({ length: 9 }, (_, i): V3 => { const t = 0.10 + i * 0.045; return [x - 0.150 * t * t + 0.029, T.railH + 0.002 + t * 0.42, zh - 0.62 * (1 - t) ** 2.4 - 0.10]; }), 0.006, 6, { smooth: 14 }));
  }
  k.to(S.parts, GLOSS);
  const bar = (p: V3[], w: number, t: number): void => k.tube(p, t, 10, { smooth: 26, sy: w / t });
  bar([[x - 0.150, top, zh - 0.10], [0, top + 0.010, zh - 0.095], [-x + 0.150, top, zh - 0.10]], 0.034, 0.055);
  k.sym(() => {
    // Upright and wing are one sheet between two curves
    const N = 12;
    for (const s of [0.026, -0.026]) k.patch(N, 3, (u, v, o) => {
      const h = lerp(T.railH + 0.002, top + 0.030, u), t = (h - T.railH) / 0.43;
      const f = zh + 0.030 - 0.055 * t, r = zh - 0.62 * Math.max(0, 1 - t) ** 2.4 - 0.155 - 0.02 * t;
      o[0] = x - 0.150 * t * t + s; o[1] = h; o[2] = lerp(f, r, v);
    }, [s, 0, 0]);
    const edge = (g: (t: number) => number): void => k.tube(Array.from({ length: 11 }, (_, i): V3 => { const t = i / 10; return [x - 0.150 * t * t, T.railH + 0.002 + t * 0.42, g(t)]; }), 0.027, 8);
    edge((t) => zh + 0.026 - 0.055 * t);
    edge((t) => zh - 0.62 * (1 - t) ** 2.4 - 0.151 - 0.02 * t);
    k.use(PLASTIC).at(x, T.railH + 0.008, zh - 0.36, () => k.pillow(0.085, 0.020, 0.86, 0.008, 1));
    k.use(GLOSS);
  });
}

function amarokGear(k: Kit, S: BodySinks, T: TruckShape, z0: number, z1: number): void {
  const fl = T.bedFloor + 0.011;
  // Stainless styling bar
  k.to(S.parts, CHROME);
  const top = T.railH + 0.47;
  const zh = T.bedFront - 0.17;
  const x = 0.80;
  k.tube([[x, T.railH - 0.02, zh - 0.05], [x - 0.012, T.railH + 0.25, zh - 0.035], [x - 0.07, top - 0.045, zh - 0.015], [x - 0.17, top, zh], [0, top + 0.012, zh + 0.006], [-x + 0.17, top, zh], [-x + 0.07, top - 0.045, zh - 0.015], [-x + 0.012, T.railH + 0.25, zh - 0.035], [-x, T.railH - 0.02, zh - 0.05]], 0.036, 16, { smooth: 60 });
  k.sym(() => {
    k.use(CHROME);
    k.tube([[x - 0.055, top - 0.055, zh - 0.02], [x - 0.012, T.railH + 0.24, zh - 0.42], [x, T.railH - 0.01, zh - 0.86]], 0.030, 14, { smooth: 16 });
    k.use(PLASTIC);
    k.at(x, T.railH + 0.012, zh - 0.05, () => k.pillow(0.10, 0.026, 0.13, 0.010, 1));
    k.at(x, T.railH + 0.012, zh - 0.85, () => k.pillow(0.10, 0.026, 0.15, 0.010, 1));
  });
  // Recovery boards
  const ORANGE: Look = { color: 0xc2410c, rough: 0.66, metal: 0, dirt: 0.6 };
  const bz = (z0 + z1) / 2 - 0.02;
  for (let i = 0; i < 2; i++) {
    k.to(S.parts, ORANGE);
    k.at(0.27, fl + 0.022 + i * 0.044, bz, () => {
      k.pillow(0.31, 0.030, 1.10, 0.012, 1, (q) => { q[1] += 0.03 * smooth(0.38, 0.55, Math.abs(q[2])); });
      if (i) for (let j = -7; j <= 7; j++) for (const a of [-0.09, 0, 0.09]) k.box(0.045, 0.016, 0.026, a, 0.018, j * 0.062, 0.005);
    });
  }
  k.use(PLASTIC_DARK);
  for (const z of [bz - 0.34, bz + 0.34]) k.box(0.33, 0.012, 0.036, 0.27, fl + 0.105, z, 0.003);
  // Jerrycan
  const RED: Look = { color: 0x7f1717, rough: 0.5, metal: 0.1, dirt: 0.5 };
  k.at(-0.40, fl + 0.215, z0 - 0.20, () => {
    k.to(S.parts, RED).pillow(0.165, 0.40, 0.33, 0.030, 3);
    for (const s of [-1, 1]) for (const a of [0.72, -0.72]) k.box(0.012, 0.30, 0.022, s * 0.081, -0.01, 0, 0.005, a);
    for (const a of [-0.045, 0, 0.045]) k.tube([[a, 0.19, -0.11], [a, 0.235, -0.085], [a, 0.235, 0.05], [a, 0.19, 0.075]], 0.008, 6, { smooth: 10 });
    k.use(PLASTIC_DARK).cyl(0.026, 0.05, 0, 0.215, 0.125, 'y', 12);
  });
  // Tool case
  k.at(-0.02, fl + 0.12, z0 - 0.24, () => {
    k.to(S.parts, PLASTIC).pillow(0.50, 0.23, 0.36, 0.022, 2);
    k.use(PLASTIC_DARK).box(0.51, 0.010, 0.37, 0, 0.055, 0, 0.003);
    k.use(SATIN);
    for (const a of [-0.15, 0.15]) k.box(0.05, 0.05, 0.012, a, 0.05, -0.184, 0.004);
  });
}

// =====================================================================================================================

export function bumperBadge(k: Kit, S: BodySinks, f: Surface, h: number, A: TruckAtlas, sgn: 1 | -1, out: V3): void {
  k.to(S.parts, PLASTIC_DARK);
  const p: V2[] = [[-0.265, h - 0.062], [0.265, h - 0.062], [0.265, h + 0.062], [-0.265, h + 0.062]];
  k.panel(f, rounded(p.map((q): [number, number, number] => [q[0], q[1], 0.008]), 2), { du: 0.2, dv: 0.2, r: 0.003, depth: 0.012, off: 0.006, out });
  const a = pointOn(f, 0, h);
  const b = pointOn(f, 0, h + 0.05);
  const flat: Surface = (u, v, o) => { o[0] = u; o[1] = v; o[2] = lerp(a[2], b[2], (v - h) / 0.05) + sgn * 0.012; };
  k.to(S.decal);
  k.panel(flat, [[-0.255, h - 0.054], [0.255, h - 0.054], [0.255, h + 0.054], [-0.255, h + 0.054]], { du: 1, dv: 1, r: 0, depth: 0, off: 0, out, uvRect: [-0.255 * sgn, h - 0.054, 0.255 * sgn, h + 0.054], atlas: A.plate });
}

function rangerFront(k: Kit, S: BodySinks, T: TruckShape, A: TruckAtlas): void {
  const F: V3 = [0, 0, 1];
  const base = T.wrap();
  const P = T.plan;
  const sEnd = P.sAtZ(T.zF + 0.555);
  const sBack = P.sAtZ(T.zF + 0.475);
  // Bumper stands proud and blends back into the fender at its ends
  const bo = (s: number, h: number): number => (0.050 * smooth(0.49, 0.60, h) + 0.010 * bump(h, 0.74, 0.05)) * smooth(sEnd + 0.02, sEnd - 0.42, s) + 0.004;
  const bmp = T.wrap(bo);

  const top = (s: number): number => 0.822 + 0.105 * smooth(0.40, 0.56, s) + 0.045 * smooth(0.56, sEnd, s);
  const low = (s: number): number => 0.500 + 0.070 * smooth(0.55, sEnd, s);
  const outline: V2[] = [];
  for (let i = 0; i <= 40; i++) {
    const s = lerp(-sEnd, sEnd, i / 40);
    outline.push([s, low(Math.abs(s))]);
  }
  outline.push([sEnd - 0.002, 0.76]);
  for (let i = 40; i >= 0; i--) {
    const s = lerp(-sEnd, sEnd, i / 40);
    outline.push([s, top(Math.abs(s))]);
  }
  const intake = rounded([[-0.40, 0.562, 0.02], [0.40, 0.562, 0.02], [0.475, 0.682, 0.022], [-0.475, 0.682, 0.022]], 5);
  const fogL = rounded([[0.585, 0.578, 0.02], [0.795, 0.602, 0.03], [0.825, 0.715, 0.025], [0.655, 0.735, 0.02]], 5);
  k.to(S.paint);
  k.panel(bmp, outline, { holes: [intake, fogL, flip(fogL)], du: 0.07, dv: 0.04, gap: 0.002, r: 0.007, depth: 0.05, seg: 2, out: F });

  // Lower intake: deep black opening with a mesh and two blades
  k.to(S.parts, PLASTIC_DARK);
  well(k, bmp, intake, 0.075, F);
  k.use(PLASTIC);
  for (const h of [0.602, 0.642]) k.bead(bmp, [[-0.43, h], [0.43, h]], 0.014, 0.016, { off: -0.05, out: F });
  for (let i = -9; i <= 9; i++) k.bead(bmp, [[i * 0.046, 0.567], [i * 0.046, 0.678]], 0.006, 0.008, { off: -0.055, out: F, step: 1 });

  // Fog lamp pockets
  k.sym(() => {
    k.to(S.parts, PLASTIC);
    well(k, bmp, fogL, 0.045, F);
    k.use(SATIN).bead(bmp, fogL, 0.012, 0.005, { closed: true, off: -0.002, out: F });
    const c = pointOn(T.wrap((s, h) => bo(s, h) - 0.030), 0.705, 0.655);
    facing(k, c, 0.42, 0, () => bowlLamp(k, S, 0.037));
    facing(k, c, 0.42, 0, () => k.to(S.glass, { color: 0xcfe2f5, rough: 0.02, metal: 0, alpha: 0.14 }).lathe([[0, 0.020], [0.02, 0.0185], [0.038, 0.012]], 16));
  });
  bumperBadge(k, S, bmp, 0.752, A, 1, F);

  // Valance, bash plate and recovery hooks
  k.to(S.parts, PLASTIC);
  const val = T.wrap((s, h) => 0.030 * smooth(0.40, 0.50, h) * smooth(sEnd, sEnd - 0.4, s) - 0.02);
  const vl: V2[] = [];
  for (let i = 0; i <= 24; i++) { const s = lerp(-0.86, 0.86, i / 24); vl.push([s, 0.415 + 0.07 * smooth(0.5, 0.86, Math.abs(s))]); }
  for (let i = 24; i >= 0; i--) { const s = lerp(-0.86, 0.86, i / 24); vl.push([s, 0.515 + 0.02 * smooth(0.55, 0.86, Math.abs(s))]); }
  k.panel(val, vl, { du: 0.08, dv: 0.03, r: 0.005, depth: 0.03, out: F });
  bashPlate(k, S, T, 0.44, 0.475);
  k.use({ color: 0xb01818, rough: 0.42, metal: 0.1, dirt: 0.6 });
  k.sym(() => {
    const z = pointOn(val, 0.5, 0.47)[2];
    k.tube([[0.50, 0.485, z - 0.06], [0.50, 0.480, z + 0.040], [0.50, 0.455, z + 0.062], [0.50, 0.430, z + 0.040], [0.50, 0.428, z - 0.05]], 0.0105, 8, { smooth: 18 });
  });

  // --- Grille: hexagonal surround, honeycomb, block letters ---
  const surround = rounded([[-0.40, 0.838, 0.03], [0.40, 0.838, 0.03], [0.545, 0.905, 0.03], [0.560, 0.955, 0.03], [0.512, 1.106, 0.035], [-0.512, 1.106, 0.035], [-0.560, 0.955, 0.03], [-0.545, 0.905, 0.03]], 5);
  const mouth = rounded([[-0.385, 0.866, 0.02], [0.385, 0.866, 0.02], [0.505, 0.920, 0.025], [0.518, 0.955, 0.02], [0.478, 1.078, 0.025], [-0.478, 1.078, 0.025], [-0.518, 0.955, 0.02], [-0.505, 0.920, 0.025]], 5);
  k.to(S.parts, PLASTIC);
  k.panel(base, surround, { holes: [mouth], du: 0.08, dv: 0.06, r: 0.009, depth: 0.05, seg: 3, off: 0.014, out: F });
  k.use(PLASTIC_DARK);
  well(k, base, mouth, 0.06, F);
  honeycomb(k, base, 0.0255, (x, h) => {
    const w = h < 0.92 ? lerp(0.385, 0.505, (h - 0.866) / 0.054) : lerp(0.518, 0.478, (h - 0.955) / 0.123);
    return h > 0.862 && h < 1.082 && Math.abs(x) < w + 0.006;
  }, 0.866, 1.078, 0.52, -0.030, -0.012, F);
  // Badge carrier and letters
  k.use(PLASTIC);
  const ch = 0.978;
  k.panel(base, rounded([[-0.50, ch - 0.052, 0.012], [0.50, ch - 0.052, 0.012], [0.490, ch + 0.052, 0.012], [-0.490, ch + 0.052, 0.012]], 3), { du: 0.09, dv: 0.06, r: 0.006, depth: 0.03, off: -0.004, out: F });
  k.use({ color: 0xaeb4ba, rough: 0.30, metal: 1, dirt: 0.2 });
  lettering(k, base, 'FORD', 0.165, 0.080, 0.232, 0.013, (x, y) => [x, ch + y], F, 0.004);

  // --- Headlamps ---
  const seat: V2[] = [];
  for (let i = 1; i <= 7; i++) { const s = lerp(0.60, sEnd - 0.05, i / 8); seat.push([s, top(s) + 0.004]); }
  const lamp = rounded([[0.548, top(0.548) + 0.004, 0.012], ...seat, [sEnd - 0.004, top(sEnd) + 0.006, 0.02], [sBack - 0.005, 1.101, 0.02], [0.80, 1.102, 0.08], [0.522, 1.106, 0.018], [0.572, 0.958, 0.02]], 5);
  k.sym(() => headlamp(k, S, T, lamp, () => {
    const at = (s: number, h: number, d: number): V3 => pointOn(T.wrap(() => -d), s, h);
    facing(k, at(0.775, 1.022, 0.040), 0.30, 0, () => projector(k, S, 0.040, true));
    facing(k, at(0.645, 1.028, 0.045), 0.12, 0, () => bowlLamp(k, S, 0.046));
    // Light guide tracing the lower and inner edge
    k.to(S.head);
    k.bead(T.wrap(() => -0.022), rounded([[0.548, 1.086], [0.588, 0.962, 0.02], [0.72, 0.966, 0.05], [0.88, 0.994, 0.05], [sEnd - 0.03, 1.012]], 5), 0.011, 0.010, { out: [0.2, 0, 1], step: 0.03 });
    k.to(S.parts, CHROME);
    k.bead(T.wrap(() => -0.026), [[0.560, 1.092], [0.80, 1.096], [sBack - 0.05, 1.094]], 0.010, 0.008, { out: [0.2, 0, 1], step: 0.04 });
    k.use(AMBER);
    k.panel(T.wrap(() => -0.040), rounded([[0.865, 1.010, 0.015], [sEnd - 0.03, 1.024, 0.015], [sBack - 0.045, 1.080, 0.015], [0.875, 1.082, 0.015]], 3), { r: 0.004, depth: 0.02, out: [0.6, 0, 1] });
  }));

  // Ditch lights on the bonnet corners
  k.sym(() => {
    const z = T.zF - 0.40;
    const p = pointOn(T.hood, 0.80, z);
    k.at(0.815, p[1] + 0.058, z, () => {
      k.to(S.parts, PLASTIC).pillow(0.078, 0.074, 0.055, 0.010, 1);
      for (let i = -2; i <= 2; i++) k.box(0.070, 0.004, 0.020, 0, i * 0.014, -0.034, 0.001);
      k.box(0.040, 0.050, 0.008, 0, -0.045, 0, 0.002);
      k.to(S.bar);
      for (const x of [-0.017, 0.017]) for (const y of [-0.016, 0.016]) k.at(x, y, 0.028, () => k.lathe([[0, 0.003], [0.010, 0.002], [0.0145, -0.001]], 10));
    }, 0, 0.10, 0);
  });
}

export function bashPlate(k: Kit, S: BodySinks, T: TruckShape, half: number, h0: number): void {
  const z1 = pointOn(T.wrap(), 0, h0)[2] - 0.02;
  k.to(S.parts, { color: 0x8d949b, rough: 0.42, metal: 1, dirt: 1 });
  const f: Surface = (x, t, o) => {
    const e = smooth(half - 0.10, half, Math.abs(x));
    o[0] = x * (1 + 0.10 * t);
    o[1] = h0 - 0.02 - 0.115 * t + 0.030 * smooth(0.12, 0, t) + 0.030 * e + 0.008 * bump(Math.abs(x), 0.20, 0.022) + 0.008 * bump(x, 0, 0.022);
    o[2] = z1 - 0.52 * t;
  };
  const out: V3 = [0, -1, 0.3];
  const slots: V2[][] = [];
  for (const x of [-0.27, -0.09, 0.09, 0.27]) slots.push(rounded([[x - 0.045, 0.30, 0.02], [x + 0.045, 0.30, 0.02], [x + 0.045, 0.37, 0.02], [x - 0.045, 0.37, 0.02]], 3));
  k.panel(f, rounded([[-half, 0.0, 0.03], [half, 0.0, 0.03], [half, 1, 0.03], [-half, 1, 0.03]], 4), { holes: slots, du: 0.055, dv: 0.09, r: 0.004, depth: 0.004, seg: 1, out });
  k.use(PLASTIC_DARK);
  k.panel(f, [[-half + 0.03, 0.02], [half - 0.03, 0.02], [half - 0.03, 0.98], [-half + 0.03, 0.98]], { du: 0.3, dv: 0.3, r: 0, depth: 0, off: -0.012, out });
}

function honeycomb(k: Kit, f: Surface, r: number, inside: (x: number, h: number) => boolean, h0: number, h1: number, w: number, o0: number, o1: number, out: V3): void {
  const dx = r * Math.sqrt(3);
  const dy = r * 1.5;
  const p: V3 = [0, 0, 0];
  let row = 0;
  for (let y = h0; y <= h1 + r; y += dy, row++) {
    for (let x = -w - (row % 2 ? dx / 2 : 0); x <= w + dx; x += dx) {
      if (!inside(x, y)) continue;
      const a: number[] = [];
      for (let i = 0; i < 6; i++) {
        const t = (i / 6) * Math.PI * 2 + Math.PI / 6;
        const c = Math.cos(t);
        const s = Math.sin(t);
        for (const [q, off, nn, nz] of [[1.0, o1 - 0.002, 0.25, 1], [0.80, o1, -0.35, 1], [0.74, o0, -1, 0.15]] as number[][]) {
          f(x + c * r * q, y + s * r * q, p);
          a.push(k.vert(p[0], p[1], p[2] + off, c * nn, s * nn, nz * out[2]));
        }
      }
      for (let i = 0; i < 6; i++) {
        const b = a[i * 3];
        const d = a[((i + 1) % 6) * 3];
        k.quad(b, d, d + 1, b + 1, false);
        k.quad(b + 1, d + 1, d + 2, b + 2, false);
      }
    }
  }
}

export function headlamp(k: Kit, S: BodySinks, T: TruckShape, lamp: V2[], inside: () => void): void {
  const out: V3 = [0.4, 0, 1];
  const base = T.wrap();
  k.to(S.parts, HOUSING);
  well(k, base, lamp, 0.085, out);
  // Stepped inner bezel
  k.use({ color: 0x24282d, rough: 0.3, metal: 0.6, dirt: 0 });
  k.bead(T.wrap(() => -0.05), lamp, 0.03, 0.012, { closed: true, out, step: 0.05 });
  inside();
  k.to(S.parts, RUBBER).bead(base, lamp, 0.008, 0.002, { closed: true, off: -0.003, out, step: 0.04 });
  k.to(S.glass, { color: 0xb9d2e6, rough: 0.02, metal: 0, alpha: 0.10 });
  k.panel(base, lamp, { du: 0.05, dv: 0.04, gap: 0.002, r: 0.005, depth: 0.006, off: 0.001, out });
}

function rangerRear(k: Kit, S: BodySinks, T: TruckShape, A: TruckAtlas): void {
  const B: V3 = [0, 0, -1];
  const P = T.plan;
  const L = P.length;
  const tl = T.zR - 1.23;
  // Tailgate with a wide pressed panel
  const gate = T.tail((u, h) => {
    const x = Math.abs(u);
    const recess = smooth(0.66, 0.635, x) * smooth(0.845, 0.875, h) * smooth(1.232, 1.205, h);
    const plateau = smooth(0.62, 0.59, x) * smooth(0.99, 1.012, h) * smooth(1.215, 1.19, h);
    return -0.011 * recess + 0.007 * plateau + 0.010 * smooth(1.245, 1.30, h);
  });
  const w = 0.698;
  const hTop = T.railH - 0.008;
  const handle = rounded([[-0.115, 1.215, 0.015], [0.115, 1.215, 0.015], [0.115, 1.285, 0.015], [-0.115, 1.285, 0.015]], 3);
  k.to(S.paint);
  k.panel(gate, rounded([[-w, 0.80, 0.012], [w, 0.80, 0.012], [w, hTop, 0.012], [-w, hTop, 0.012]], 3), {
    holes: [handle], du: 0.10, dv: 0.05, gap: 0.004, r: 0.006, depth: 0.05, out: B,
    fineU: [[0.58, 0.67, 0.0125], [-0.67, -0.58, 0.0125]], fineV: [[0.84, 0.88, 0.0125], [0.98, 1.02, 0.0125], [1.18, 1.31, 0.0125]]
  });
  // Handle: chrome escutcheon, dark pull and the camera
  k.to(S.parts, PLASTIC_DARK);
  well(k, gate, handle, 0.03, B);
  k.use(CHROME);
  k.at(0, 1.252, pointOn(gate, 0, 1.25)[2] - 0.006, () => k.pillow(0.208, 0.034, 0.022, 0.009, 2));
  k.use(CHROME).bead(gate, handle, 0.012, 0.005, { closed: true, out: B });
  k.use(PLASTIC_DARK);
  k.at(0, 1.222, pointOn(gate, 0, 1.22)[2] - 0.004, () => k.pillow(0.036, 0.018, 0.020, 0.006, 1));
  // Oval, trim level and block letters
  const flat = (u0: number, u1: number, h0: number, h1: number, cell: [number, number, number, number], off: number): void => {
    k.to(S.decal).panel(gate, [[u0, h0], [u1, h0], [u1, h1], [u0, h1]], { du: 0.1, dv: 0.1, r: 0, depth: 0, off, out: B, uvRect: [u1, h0, u0, h1], atlas: cell });
  };
  const oval: V2[] = [];
  for (let i = 0; i < 28; i++) oval.push([Math.cos((i / 28) * Math.PI * 2) * 0.096, 1.108 + Math.sin((i / 28) * Math.PI * 2) * 0.039]);
  k.to(S.parts, CHROME).panel(gate, oval, { du: 1, dv: 1, r: 0.004, depth: 0.006, off: 0.007, out: B, step: 1 });
  flat(-0.100, 0.100, 1.058, 1.158, A.emblem, 0.0082);
  flat(-0.60, -0.40, 1.066, 1.166, A.badge, 0.003);
  k.to(S.parts, { color: 0x1a1c1f, rough: 0.4, metal: 0.3, dirt: 0.4 });
  lettering(k, gate, 'RANGER', 0.128, 0.068, 0.186, 0.008, (x, y) => [-x, 0.935 + y], B, 0.0025);

  // --- Tail lamps, wrapping round the corner ---
  const s0 = P.sAtZ(tl + 0.245) + 0.004;
  const s1 = L - 0.706;
  const lamp = rounded([[s0, 0.872, 0.02], [s0, T.railH - 0.014, 0.02], [s1, T.railH - 0.014, 0.02], [s1, 0.872, 0.03]], 4);
  k.sym(() => {
    tailLamp(k, S, T, lamp, s0, s1, 0.872, T.railH - 0.014);
    k.to(S.paint);
    k.panel(T.wrap(), [[P.sAtZ(tl + 0.10), 0.800], [P.sAtZ(tl + 0.10), 0.868], [s1, 0.868], [s1, 0.800]], { du: 0.03, dv: 0.05, gap: 0.0015, r: 0.005, depth: 0.02, out: [0.5, 0, -1] });
  });

  // --- Step bumper ---
  const bt = 0.792;
  const bo = (s: number, h: number): number => 0.058 * smooth(P.sAtZ(tl + 0.42), P.sAtZ(tl + 0.18), s) - 0.012 * smooth(0.62, 0.52, h) + 0.010 * smooth(0.70, 0.74, h);
  const bmp = T.wrap(bo);
  const sb = P.sAtZ(tl + 0.40);
  k.to(S.parts, PLASTIC);
  k.sym(() => {
    const step = rounded([[sb, 0.60, 0.02], [sb, bt, 0.02], [L, bt], [L, 0.535], [L - 0.5, 0.535, 0.1]], 5);
    k.panel(bmp, step, { du: 0.05, dv: 0.03, r: 0.012, depth: 0.05, seg: 2, out: B });
    // Tread on top of the bumper
    k.patch(22, 1, (u, v, o) => {
      const p = pointOn(bmp, lerp(sb + 0.02, L, u), bt);
      const q = pointOn(T.wrap(() => -0.05), lerp(sb + 0.02, L, u), bt);
      o[0] = lerp(p[0], q[0], v);
      o[1] = bt - 0.001;
      o[2] = lerp(p[2], q[2], v);
    }, [0, 1, 0]);
    k.use(RUBBER);
    for (let i = 0; i < 3; i++) k.box(0.42, 0.008, 0.014, 0.50, bt + 0.003, tl + 0.012 + i * 0.024, 0.003);
    // Parking sensors and fog reflector
    k.use(PLASTIC_DARK);
    for (const x of [0.34, 0.72]) {
      const p = pointOn(bmp, P.sAtX(x, true), 0.70);
      k.at(p[0], p[1], p[2], () => k.lathe([[0, 0.003], [0.011, 0.002], [0.013, 0]], 10), 0, Math.PI, 0);
    }
    k.use({ color: 0x8e0f0f, rough: 0.15, metal: 0, dirt: 0.3 });
    k.panel(bmp, rounded([[P.sAtX(0.80, true), 0.60, 0.01], [P.sAtX(0.80, true), 0.635, 0.01], [P.sAtX(0.62, true), 0.635, 0.01], [P.sAtX(0.62, true), 0.60, 0.01]], 3), { r: 0.002, depth: 0.003, off: 0.003, out: B });
    k.use(PLASTIC);
  });
  bumperBadge(k, S, T.tail((u, h) => bo(L - Math.abs(u), h) - 0.004), 0.665, A, -1, B);
}

/** Rear lamp: dark tub, glowing light guides, chrome cells and a deep red lens over it all. */
export function tailLamp(k: Kit, S: BodySinks, T: TruckShape, lamp: V2[], s0: number, s1: number, h0: number, h1: number): void {
  const R = T.id !== 'amarok';
  const out: V3 = [0.5, 0, -1];
  const base = T.wrap();
  k.to(S.parts, { color: 0x2a0606, rough: 0.35, metal: 0.3, dirt: 0 });
  well(k, base, lamp, 0.05, out);
  const sm = T.plan.sAtZ(T.zR - T.tailLen + 0.10);
  const deep = T.wrap(() => -0.030);
  const mid = T.wrap(() => -0.020);
  const cell = (a: number, b: number, c: number, d: number, sink: Sink, look?: Look, r = 0.012, f = deep): void => {
    k.to(sink, look ?? k.look);
    k.panel(f, rounded([[a, c, r], [b, c, r], [b, d, r], [a, d, r]], 3), { du: 0.014, dv: 0.05, r: 0.003, depth: 0.012, out });
    // Fluted lens: fine upright ribs break the light up
    k.to(S.parts, { color: 0x3a1214, rough: 0.18, metal: 0.5, dirt: 0 });
    const n = Math.max(3, Math.round((b - a) / 0.016));
    for (let i = 1; i < n; i++) { const s = lerp(a, b, i / n); k.bead(f, [[s, c + 0.006], [s, d - 0.006]], 0.0032, 0.0035, { out, step: 0.2 }); }
  };
  const H = h1 - h0;
  if (T.id === 'hilux') {
    // One bracket over the whole height, open towards the tailgate, with the cells stacked inside
    k.to(S.brake);
    k.bead(mid, rounded([[s1 - 0.022, h1 - 0.028], [s0 + 0.034, h1 - 0.028, 0.025], [s0 + 0.034, h0 + 0.032, 0.025], [s1 - 0.022, h0 + 0.032]], 5), 0.017, 0.011, { out, step: 0.025 });
    cell(sm - 0.015, s1 - 0.030, h0 + H * 0.62, h0 + H * 0.86, S.brake);
    cell(sm - 0.015, s1 - 0.030, h0 + H * 0.375, h0 + H * 0.57, S.parts, AMBER);
    cell(sm - 0.015, s1 - 0.030, h0 + H * 0.13, h0 + H * 0.32, S.reverse);
    k.to(S.parts, GLOSS);
    for (const t of [0.35, 0.595]) k.bead(mid, [[s0 + 0.05, h0 + H * t], [s1 - 0.015, h0 + H * t]], 0.012, 0.010, { out, step: 0.03 });
  } else if (R) {
    // Vertical light guide on the outside, brake block, indicator and reversing lamp stacked
    k.to(S.brake);
    k.bead(mid, rounded([[s1 - 0.03, h0 + H * 0.60], [s1 - 0.03, h1 - 0.035, 0.02], [s0 + 0.035, h1 - 0.035, 0.03], [s0 + 0.035, h0 + 0.04]], 5), 0.018, 0.010, { out, step: 0.025 });
    cell(sm - 0.02, s1 - 0.055, h0 + H * 0.62, h1 - 0.075, S.brake);
    cell(sm - 0.02, s1 - 0.025, h0 + H * 0.38, h0 + H * 0.56, S.parts, AMBER);
    cell(sm - 0.02, s1 - 0.025, h0 + H * 0.10, h0 + H * 0.32, S.reverse);
    k.to(S.parts, CHROME);
    for (const t of [0.35, 0.59]) k.bead(mid, [[sm - 0.03, h0 + H * t], [s1 - 0.015, h0 + H * t]], 0.010, 0.008, { out, step: 0.03 });
  } else {
    // Amarok: nested C-shaped guides around the reversing lamp
    k.to(S.brake);
    k.bead(mid, rounded([[s1 - 0.022, h1 - 0.030], [s0 + 0.032, h1 - 0.030, 0.03], [s0 + 0.032, h0 + 0.034, 0.03], [s1 - 0.022, h0 + 0.034]], 5), 0.020, 0.012, { out, step: 0.025 });
    k.bead(mid, rounded([[s1 - 0.030, h1 - 0.078], [s0 + 0.085, h1 - 0.078, 0.02], [s0 + 0.085, h0 + 0.082, 0.02], [s1 - 0.030, h0 + 0.082]], 5), 0.012, 0.009, { out, step: 0.025 });
    cell(sm - 0.02, s1 - 0.028, h0 + H * 0.54, h0 + H * 0.75, S.parts, AMBER);
    cell(sm - 0.02, s1 - 0.028, h0 + H * 0.25, h0 + H * 0.46, S.reverse);
    k.to(S.parts, CHROME).bead(mid, [[sm - 0.03, h0 + H * 0.50], [s1 - 0.02, h0 + H * 0.50]], 0.008, 0.008, { out, step: 0.03 });
  }
  k.to(S.glass, { color: 0x6d0207, rough: 0.03, metal: 0, alpha: 0.58 });
  const split = R ? h0 + H * 0.345 : 0;
  const clear = rounded(R
    ? [[sm - 0.03, h0 + H * 0.075, 0.015], [sm - 0.03, split, 0.015], [s1 - 0.012, split, 0.015], [s1 - 0.012, h0 + H * 0.075, 0.015]]
    : [[sm - 0.03, h0 + H * 0.23, 0.015], [sm - 0.03, h0 + H * 0.77, 0.015], [s1 - 0.018, h0 + H * 0.77, 0.015], [s1 - 0.018, h0 + H * 0.23, 0.015]], 3);
  k.panel(base, lamp, { holes: [clear], du: 0.03, dv: 0.06, gap: 0.0025, r: 0.006, depth: 0.012, off: 0.002, out });
  k.to(S.glass, { color: 0x7a2a2a, rough: 0.03, metal: 0, alpha: 0.30 });
  k.panel(base, clear, { du: 0.03, dv: 0.06, r: 0, depth: 0, off: 0.002, out });
}

// =====================================================================================================================

function vwBadge(k: Kit, S: BodySinks, f: Surface, h: number, r: number, off: number, sgn: 1 | -1, out: V3): void {
  k.to(S.parts, GLOSS);
  const disc: V2[] = [];
  for (let i = 0; i < 32; i++) disc.push([Math.cos((i / 32) * Math.PI * 2) * r, h + Math.sin((i / 32) * Math.PI * 2) * r]);
  k.panel(f, disc, { du: 1, dv: 1, r: 0.003, depth: 0.012, off, out, step: 1 });
  k.use(CHROME);
  const p = pointOn(f, 0, h);
  const z = p[2] + sgn * (off + 0.001);
  const ring: V3[] = [];
  for (let i = 0; i < 32; i++) ring.push([Math.cos((i / 32) * Math.PI * 2) * r * 0.95, h + Math.sin((i / 32) * Math.PI * 2) * r * 0.95, z]);
  k.tube(ring, r * 0.075, 8, { closed: true });
  const flat: Surface = (u, v, o) => { o[0] = u; o[1] = v; o[2] = z; };
  const stroke = (pts: V2[], w: number): void => {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const nx = (-(b[1] - a[1]) / l) * w * 0.5;
      const ny = ((b[0] - a[0]) / l) * w * 0.5;
      const ex = ((b[0] - a[0]) / l) * w * 0.32;
      const ey = ((b[1] - a[1]) / l) * w * 0.32;
      k.panel(flat, [[a[0] + nx - ex, a[1] + ny - ey], [a[0] - nx - ex, a[1] - ny - ey], [b[0] - nx + ex, b[1] - ny + ey], [b[0] + nx + ex, b[1] + ny + ey]].map((q): V2 => [q[0] * r, h + q[1] * r]), { du: 9, dv: 9, r: r * 0.03, depth: r * 0.09, off: r * 0.09, seg: 1, out, step: 9 });
    }
  };
  const w = 0.15;
  stroke([[-0.36, 0.80], [-0.03, 0.10]], w);
  stroke([[0.36, 0.80], [0.03, 0.10]], w);
  stroke([[-0.82, 0.38], [-0.40, -0.72], [-0.10, -0.06]], w);
  stroke([[0.82, 0.38], [0.40, -0.72], [0.10, -0.06]], w);
  stroke([[-0.12, -0.04], [0.12, -0.04]], w * 0.8);
}

function amarokFront(k: Kit, S: BodySinks, T: TruckShape, A: TruckAtlas): void {
  const F: V3 = [0, 0, 1];
  const base = T.wrap();
  const P = T.plan;
  const sBack = P.sAtZ(T.zF + 0.50);
  const sLow = P.sAtZ(T.zF + 0.545);
  const sArch = P.sAtZ(T.zF + T.archR + 0.004);
  const bo = (s: number, h: number): number => (0.045 * smooth(0.43, 0.53, h) - 0.006 * smooth(0.74, 0.79, h)) * smooth(sLow + 0.05, sLow - 0.36, s) + 0.002;
  const bmp = T.wrap(bo);
  const top = (s: number): number => 0.876 - 0.006 * smooth(0.5, 0.6, s);

  // --- Bumper: tall, body coloured, with a trapezoidal lower grille ---
  const outline: V2[] = [];
  for (let i = 0; i <= 40; i++) {
    const s = lerp(-sArch, sArch, i / 40);
    outline.push([s, 0.448 + 0.030 * smooth(0.6, sArch, Math.abs(s))]);
  }
  const archEdge = T.arch(T.zF, 0.016, 0.478, 24).filter((p) => p[0] > T.zF && p[1] < 0.80).map((p): V2 => [P.sAtZ(p[0]) + 0.002, p[1]]);
  outline.push(...archEdge);
  const sTop = P.sAtZ(T.zF + T.archR + 0.028);
  outline.push([sTop, 0.842], [sLow, top(1)]);
  for (let i = 40; i >= 0; i--) {
    const s = lerp(-sLow, sLow, i / 40);
    outline.push([s, top(Math.abs(s))]);
  }
  outline.push([-sTop, 0.842], ...flip(archEdge).reverse());
  const intake = rounded([[-0.47, 0.515, 0.025], [0.47, 0.515, 0.025], [0.575, 0.700, 0.025], [-0.575, 0.700, 0.025]], 5);
  const fog = rounded([[0.605, 0.525, 0.02], [0.845, 0.545, 0.03], [0.870, 0.668, 0.03], [0.690, 0.688, 0.02]], 5);
  k.to(S.paint);
  k.panel(bmp, outline, { holes: [intake, fog, flip(fog)], du: 0.07, dv: 0.04, gap: 0.002, r: 0.007, depth: 0.045, seg: 2, out: F, fineU: [[sArch - 0.10, sArch, 0.022], [-sArch, -sArch + 0.10, 0.022]] });
  k.to(S.parts, PLASTIC_DARK);
  well(k, bmp, intake, 0.08, F);
  k.use(PLASTIC);
  for (let i = 0; i < 5; i++) {
    const h = 0.545 + i * 0.033;
    const w = lerp(0.47, 0.575, (h - 0.515) / 0.185) - 0.01;
    k.bead(bmp, [[-w, h], [w, h]], 0.017, 0.020, { off: -0.045, out: F, step: 0.09 });
  }
  k.use(CHROME).bead(bmp, [[-0.545, 0.690], [0.545, 0.690]], 0.009, 0.007, { off: -0.004, out: F, step: 0.06 });
  k.sym(() => {
    k.to(S.parts, PLASTIC);
    well(k, bmp, fog, 0.05, F);
    for (const h of [0.565, 0.60, 0.635]) k.bead(bmp, [[0.65 + (h - 0.56) * 0.35, h], [0.735, h + 0.002]], 0.012, 0.012, { off: -0.035, out: F });
    k.use(CHROME).bead(bmp, rounded([[0.700, 0.675], [0.856, 0.656, 0.03], [0.833, 0.555, 0.03], [0.66, 0.540]], 5), 0.013, 0.007, { off: -0.004, out: F });
    const c = pointOn(T.wrap((s, h) => bo(s, h) - 0.032), 0.785, 0.606);
    facing(k, c, 0.40, 0, () => bowlLamp(k, S, 0.036));
    facing(k, c, 0.40, 0, () => k.to(S.glass, { color: 0xcfe2f5, rough: 0.02, metal: 0, alpha: 0.14 }).lathe([[0, 0.020], [0.02, 0.0185], [0.038, 0.012]], 16));
  });
  bumperBadge(k, S, bmp, 0.785, A, 1, F);
  // Silver under-guard
  k.to(S.parts, SATIN);
  const val = T.wrap((s, h) => 0.040 * smooth(0.36, 0.45, h) * smooth(sLow, sLow - 0.35, s) - 0.018);
  const vl: V2[] = [];
  for (let i = 0; i <= 24; i++) { const s = lerp(-0.80, 0.80, i / 24); vl.push([s, 0.372 + 0.07 * smooth(0.45, 0.80, Math.abs(s))]); }
  for (let i = 24; i >= 0; i--) { const s = lerp(-0.80, 0.80, i / 24); vl.push([s, 0.462 + 0.008 * smooth(0.5, 0.80, Math.abs(s))]); }
  k.panel(val, vl, { du: 0.08, dv: 0.03, r: 0.005, depth: 0.03, out: F });
  bashPlate(k, S, T, 0.46, 0.415);

  // --- Grille: gloss black between the lamps, two pairs of chrome blades ---
  const g0 = 0.884;
  const g1 = 1.020;
  const mouth: V2[] = rounded([[-0.560, g0, 0.012], [0.560, g0, 0.012], [0.575, g1, 0.012], [-0.575, g1, 0.012]], 3);
  k.to(S.parts, GLOSS);
  well(k, base, mouth, 0.05, F);
  k.bead(base, mouth, 0.012, 0.006, { closed: true, out: F, step: 0.05 });
  const blade = (h: number, w: number, d: number, off: number, look: Look): void => {
    k.use(look);
    for (const s of [-1, 1]) {
      const p: V2[] = [];
      for (let i = 0; i <= 9; i++) p.push([s * lerp(0.070, 0.563, i / 9), h]);
      k.bead(base, p, w, d, { off, out: F, step: 0.08 });
    }
  };
  for (const h of [0.952]) blade(h, 0.020, 0.012, -0.020, PLASTIC_DARK);
  blade(g0 + 0.024, 0.015, 0.011, -0.004, CHROME);
  blade(g0 + 0.046, 0.009, 0.009, -0.006, CHROME);
  blade(g1 - 0.046, 0.009, 0.009, -0.006, CHROME);
  blade(g1 - 0.024, 0.015, 0.011, -0.004, CHROME);
  vwBadge(k, S, base, 0.952, 0.079, 0.016, 1, F);
  // V6 badge on the driver-side grille
  k.to(S.decal).panel(base, [[-0.50, 0.916], [-0.33, 0.916], [-0.33, 0.996], [-0.50, 0.996]], { du: 0.2, dv: 0.2, r: 0, depth: 0, off: 0.010, out: F, uvRect: [-0.50, 0.916, -0.33, 0.996], atlas: A.badge });
  // Painted strip above the grille closes the gap to the bonnet
  k.to(S.paint);
  const strip: V2[] = [];
  const se = 0.90;
  const lo = (x: number): number => 1.028 + 0.010 * smooth(0.55, 0.62, x);
  for (let i = 0; i <= 30; i++) { const q = lerp(-se, se, i / 30); strip.push([q, lo(Math.abs(q))]); }
  for (let i = 30; i >= 0; i--) { const q = lerp(-se, se, i / 30); strip.push([q, 1.064 - 0.006 * smooth(0.5, se, Math.abs(q))]); }
  k.panel(base, strip, { du: 0.08, dv: 0.03, r: 0.004, depth: 0.03, out: F });

  // --- Headlamps: rectangular, twin projectors over an L-shaped light guide ---
  const lamp = rounded([[0.588, 0.875, 0.012], [sLow - 0.004, 0.874, 0.02], [sBack - 0.005, 1.012, 0.025], [0.90, 1.034, 0.10], [0.592, 1.026, 0.015]], 5);
  k.sym(() => headlamp(k, S, T, lamp, () => {
    const at = (s: number, h: number, d: number): V3 => pointOn(T.wrap(() => -d), s, h);
    facing(k, at(0.835, 0.965, 0.042), 0.30, 0, () => projector(k, S, 0.036, true));
    facing(k, at(0.700, 0.965, 0.046), 0.10, 0, () => projector(k, S, 0.036, true));
    k.to(S.head);
    k.bead(T.wrap(() => -0.020), rounded([[0.612, 1.006], [0.612, 0.904, 0.02], [0.80, 0.902, 0.05], [sLow - 0.035, 0.905, 0.03], [sBack - 0.045, 0.985]], 5), 0.013, 0.010, { out: [0.2, 0, 1], step: 0.03 });
    k.to(S.parts, CHROME);
    k.bead(T.wrap(() => -0.034), [[0.63, 1.010], [0.88, 1.012], [sBack - 0.06, 1.0]], 0.012, 0.008, { out: [0.2, 0, 1], step: 0.04 });
    k.use(AMBER);
    k.panel(T.wrap(() => -0.040), rounded([[0.915, 0.925, 0.012], [sLow - 0.055, 0.925, 0.012], [sBack - 0.07, 0.985, 0.012], [0.92, 0.992, 0.012]], 3), { r: 0.004, depth: 0.02, out: [0.6, 0, 1] });
  }));
}

function amarokRear(k: Kit, S: BodySinks, T: TruckShape, A: TruckAtlas): void {
  const B: V3 = [0, 0, -1];
  const P = T.plan;
  const L = P.length;
  const tl = T.zR - 1.24;
  const w = 0.722;
  const hTop = T.railH - 0.008;
  // Tailgate: broad pressed field with a sharp upper crease
  const gate = T.tail((u, h) => {
    const x = Math.abs(u);
    const field = smooth(0.672, 0.650, x) * smooth(0.775, 0.800, h) * smooth(1.112, 1.090, h);
    return -0.012 * field + 0.009 * smooth(1.125, 1.140, h) + 0.008 * smooth(1.19, 1.235, h);
  });
  k.to(S.paint);
  k.panel(gate, rounded([[-w, 0.742, 0.012], [w, 0.742, 0.012], [w, hTop, 0.012], [-w, hTop, 0.012]], 3), {
    du: 0.10, dv: 0.05, gap: 0.004, r: 0.006, depth: 0.05, out: B,
    fineU: [[0.64, 0.68, 0.0125], [-0.68, -0.64, 0.0125]], fineV: [[0.765, 0.805, 0.0125], [1.085, 1.145, 0.010], [1.18, 1.24, 0.015]]
  });
  k.to(S.parts, GLOSS);
  const hh = 1.166;
  k.at(0, hh, pointOn(gate, 0, hh)[2] - 0.004, () => k.pillow(0.215, 0.046, 0.026, 0.012, 2));
  k.use(CHROME);
  k.at(0, hh + 0.012, pointOn(gate, 0, hh)[2] - 0.018, () => k.pillow(0.185, 0.008, 0.006, 0.0025, 1));
  vwBadge(k, S, gate, 1.008, 0.070, 0.010, -1, B);
  // Name on the left, engine on the right (seen from behind)
  k.to(S.parts, CHROME);
  lettering(k, gate, 'AMAROK', 0.050, 0.046, 0.066, 0.005, (x, y) => [0.44 - x, 0.845 + y], B, 0.0015);
  k.to(S.decal).panel(gate, [[-0.60, 0.800], [-0.40, 0.800], [-0.40, 0.898], [-0.60, 0.898]], { du: 0.2, dv: 0.2, r: 0, depth: 0, off: 0.002, out: B, uvRect: [-0.40, 0.800, -0.60, 0.898], atlas: A.badge });

  const s0 = P.sAtZ(tl + 0.225) + 0.004;
  const s1 = L - 0.730;
  const lamp = rounded([[s0, 0.872, 0.02], [s0, T.railH - 0.014, 0.02], [s1, T.railH - 0.014, 0.02], [s1, 0.872, 0.02]], 4);
  k.sym(() => {
    tailLamp(k, S, T, lamp, s0, s1, 0.872, T.railH - 0.014);
    // Painted corner below the lamp
    k.to(S.paint);
    k.panel(T.wrap(), [[P.sAtZ(tl + 0.10), 0.742], [P.sAtZ(tl + 0.10), 0.868], [s1, 0.868], [s1, 0.742]], { du: 0.03, dv: 0.05, gap: 0.0015, r: 0.005, depth: 0.02, out: [0.5, 0, -1] });
  });

  // --- Chrome step bumper with a black tread ---
  const bt = 0.728;
  const bo = (s: number, h: number): number => 0.058 * smooth(P.sAtZ(tl + 0.42), P.sAtZ(tl + 0.18), s) + 0.026 * (1 - ((h - 0.645) / 0.12) ** 2) * smooth(P.sAtZ(tl + 0.42), P.sAtZ(tl + 0.18), s);
  const bmp = T.wrap(bo);
  const sb = P.sAtZ(tl + 0.40);
  k.sym(() => {
    k.to(S.parts, CHROME);
    k.panel(bmp, rounded([[sb, 0.545, 0.03], [sb, bt, 0.02], [L, bt], [L, 0.50], [L - 0.50, 0.50, 0.1]], 5), { du: 0.05, dv: 0.025, r: 0.012, depth: 0.05, seg: 2, out: B });
    k.use(PLASTIC);
    k.patch(22, 1, (u, v, o) => {
      const p = pointOn(bmp, lerp(sb + 0.02, L, u), bt);
      const q = pointOn(T.wrap(() => -0.05), lerp(sb + 0.02, L, u), bt);
      o[0] = lerp(p[0], q[0], v * 0.98 + 0.02);
      o[1] = bt + 0.001;
      o[2] = lerp(p[2], q[2], v * 0.98 + 0.02);
    }, [0, 1, 0]);
    k.use(RUBBER);
    for (let i = 0; i < 3; i++) k.box(0.42, 0.008, 0.014, 0.52, bt + 0.004, tl + 0.012 + i * 0.024, 0.003);
    k.use(PLASTIC);
    k.panel(T.wrap((s, h) => bo(s, h) + 0.004), rounded([[P.sAtX(0.80, true), 0.52, 0.02], [P.sAtX(0.83, true), 0.575, 0.02], [L, 0.575], [L, 0.505]], 4), { du: 0.06, dv: 0.03, r: 0.006, depth: 0.012, out: B });
    k.use({ color: 0x8e0f0f, rough: 0.15, metal: 0, dirt: 0.3 });
    k.panel(bmp, rounded([[P.sAtX(0.74, true), 0.532, 0.008], [P.sAtX(0.74, true), 0.560, 0.008], [P.sAtX(0.58, true), 0.560, 0.008], [P.sAtX(0.58, true), 0.532, 0.008]], 3), { r: 0.002, depth: 0.003, off: 0.007, out: B });
  });
  bumperBadge(k, S, T.tail((u, h) => bo(L - Math.abs(u), h) + 0.012), 0.628, A, -1, B);
}

// =====================================================================================================================

function interior(k: Kit, S: BodySinks, T: TruckShape, A: TruckAtlas): void {
  const R = T.isRanger;
  k.occ = 0.80;
  const fl = T.sill + 0.06;
  const zf = T.zF - 0.42;
  const zb = T.cabRear + 0.045;
  const up: V3 = [0, 1, 0];
  const CLOTH: Look = { color: R ? 0x2b2e33 : 0x23262b, rough: 0.92, metal: 0, dirt: 0 };
  const INSERT: Look = { color: R ? 0x3a3f46 : 0x3b4047, rough: 0.95, metal: 0, dirt: 0 };
  const STITCH: Look = { color: R ? 0xc26a10 : 0x5b7fa6, rough: 0.8, metal: 0, dirt: 0 };

  k.to(S.parts, CABIN_DARK);
  k.occ = 0.5;
  // Floor, firewall, back wall
  sweepX(k, [[zf + 0.10, 1.0], [zf, fl + 0.12], [zf - 0.25, fl], [zb, fl], [zb, T.hb + 0.04]], -T.inner, T.inner, up);
  k.occ = 0.72;
  // Headliner and pillars seen from inside
  k.use(HEADLINER);
  k.patch(8, 8, (u, v, o) => {
    const x = lerp(-1, 1, u) * (pointOn(T.cab, -0.3, T.roofH - 0.05)[0] - 0.035);
    const z = lerp(T.zC(T.roofH) + 0.03, pointOn(T.glassFront, x, T.roofH - 0.05)[2] - 0.03, v);
    o[0] = x;
    o[1] = T.roofH - 0.050 - 0.045 * Math.abs(lerp(-1, 1, u)) ** 6 + 0.020 * (1 - lerp(-1, 1, u) ** 2);
    o[2] = z;
  }, [0, -1, 0]);
  k.sym(() => {
    const liner = (a: (h: number) => number, b: (h: number) => number, h0: number, h1: number): void =>
      k.patch(2, 5, (u, v, o) => {
        const h = lerp(h0, h1, v);
        const z = lerp(a(h), b(h), u);
        o[0] = pointOn(T.cab, z, h)[0] - 0.040 - 0.012 * Math.sin(u * Math.PI);
        o[1] = h;
        o[2] = z;
      }, [-1, 0, 0]);
    k.use(HEADLINER);
    const top = T.roofH - 0.06;
    liner((h) => T.zA(h) - 0.095, (h) => T.zA(h) - 0.004, T.hb, top);
    liner(() => T.doorSplit - 0.055, () => T.doorSplit + 0.055, T.hb, top);
    liner((h) => T.zC(h) + 0.01, (h) => T.doorRear + 0.05 + (h - T.hb) * 0.30, T.hb, top);
    // Door cards
    k.use(CABIN);
    for (const [z0, z1] of [[T.doorSplit + 0.03, T.doorFront - 0.02], [T.doorRear, T.doorSplit - 0.03]]) {
      k.patch(8, 10, (u, v, o) => {
        const z = lerp(z0, z1, u);
        const h = lerp(fl, T.hb + 0.004, v);
        o[1] = h;
        o[2] = z;
        o[0] = 0.835 - 0.055 * smooth(0.95, 0.99, h) * smooth(1.045, 1.02, h) * smooth(0, 0.15, u) * smooth(1, 0.7, u) + 0.030 * smooth(T.hb - 0.06, T.hb, h);
      }, [-1, 0, 0], undefined, undefined, [0, 0.4, 0.55, 0.6, 0.64, 0.68, 0.72, 0.76, 0.9, 0.96, 1]);
      const zm = lerp(z0, z1, 0.62);
      k.use(SATIN).tube([[0.775, 1.075, zm], [0.765, 1.08, zm + 0.05], [0.775, 1.075, zm + 0.10]], 0.007, 6);
      k.use(CABIN);
    }
    k.use(CABIN_DARK).patch(1, 1, (u, v, o) => { o[0] = Math.max(T.inner, 0.845); o[1] = lerp(fl, T.hb, v); o[2] = lerp(zb, zf, u); }, [-1, 0, 0]);
  });

  // --- Dashboard ---
  const zd = T.zF - (R ? 0.50 : 0.49);
  const hd = T.hb;
  k.to(S.parts, CABIN);
  sweepX(k, [[zd + 0.30, hd - 0.02], [zd + 0.02, hd + 0.012], [zd - 0.10, hd + 0.004], [zd - 0.155, hd - 0.03], [zd - 0.165, hd - 0.075], [zd - 0.125, hd - 0.12], [zd - 0.120, hd - 0.24], [zd - 0.03, hd - 0.36]], -0.82, 0.82, [0, 0.6, -1], 12, (x, p) => {
    p[2] = Math.min(p[2] + 0.05 * (x / 0.82) ** 4, pointOn(T.glassFront, x, hd + 0.01)[2] - 0.02);
  });
  k.use(R ? SATIN : GLOSS).box(1.36, 0.016, 0.02, 0, hd - 0.098, zd - 0.142, 0.005);
  // Instrument hood and gauges in front of the driver (left)
  const dx = 0.385;
  k.use(CABIN_DARK);
  k.at(dx, hd + 0.042, zd - 0.075, () => k.pillow(0.40, 0.10, 0.20, 0.040, 2, (q) => { q[1] -= 0.03 * smooth(0.05, 0.1, q[2]); }));
  const tilt = 0.25;
  const plane = (w: number, h: number, cell: [number, number, number, number]): void => {
    const f: Surface = (u, v, o) => { o[0] = -u; o[1] = v; o[2] = 0; };
    k.to(S.decal).panel(f, [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]], { du: 1, dv: 1, r: 0, depth: 0, out: [0, 0, -1], uvRect: [-w / 2, -h / 2, w / 2, h / 2], atlas: cell });
  };
  k.at(dx, hd + 0.036, zd - 0.1775, () => plane(0.29, 0.075, A.gauges));
  k.to(S.parts, GLOSS);
  k.at(0, hd - (R ? 0.035 : 0.045), zd - 0.165, () => {
    k.pillow(R ? 0.235 : 0.245, R ? 0.150 : 0.140, 0.03, 0.010, 1);
    k.at(0, 0, -0.0165, () => plane(R ? 0.210 : 0.215, R ? 0.125 : 0.118, A.screen));
    k.to(S.parts, CABIN_DARK);
  }, 0.12);
  // Vents, climate controls
  k.to(S.parts, PLASTIC_DARK);
  for (const x of [-0.70, -0.185, 0.185, 0.70]) {
    k.use(PLASTIC_DARK).box(0.105, 0.070, 0.018, x, hd - 0.052, zd - 0.166 + 0.05 * (x / 0.82) ** 4, 0.008, -0.1);
    k.use(SATIN);
    for (const y of [-0.016, 0, 0.016]) k.box(0.092, 0.003, 0.006, x, hd - 0.052 + y, zd - 0.177 + 0.05 * (x / 0.82) ** 4, 0.001);
  }
  k.use(SATIN);
  for (const x of [-0.07, 0, 0.07]) k.cyl(0.017, 0.022, x, hd - 0.165, zd - 0.132, 'z', 12);

  // Steering wheel
  k.at(dx, hd - 0.045, zd - 0.315, () => {
    k.to(S.parts, CABIN_DARK);
    const ring: V3[] = [];
    for (let i = 0; i < 28; i++) ring.push([Math.cos((i / 28) * Math.PI * 2) * 0.178, Math.sin((i / 28) * Math.PI * 2) * 0.178, 0]);
    k.tube(ring, 0.0155, 8, { closed: true });
    k.pillow(0.125, 0.105, 0.05, 0.022, 2);
    k.use(CABIN);
    k.at(0.10, 0, 0.004, () => k.pillow(0.13, 0.034, 0.024, 0.009, 1));
    k.at(-0.10, 0, 0.004, () => k.pillow(0.13, 0.034, 0.024, 0.009, 1));
    k.use(SATIN);
    k.at(0, -0.10, 0.004, () => k.pillow(0.034, 0.12, 0.020, 0.008, 1));
    for (const x of [-0.098, 0.098]) k.box(0.05, 0.020, 0.006, x, 0.002, -0.012, 0.003);
    k.use(CABIN_DARK).cyl(0.03, 0.24, 0, -0.01, 0.13, 'z', 10);
    for (const x of [-0.12, 0.12]) k.box(0.15, 0.014, 0.018, x, 0.03, 0.045, 0.005);
  }, 0.42);

  // Console, selector, hand brake
  k.to(S.parts, CABIN);
  k.at(0, fl + 0.17, zd - 0.42, () => k.pillow(0.235, 0.34, 0.66, 0.03, 2, (q) => { q[1] += 0.055 * smooth(-0.1, 0.33, q[2]); }));
  k.use(CABIN_DARK);
  k.at(0, fl + 0.37, zd - 0.78, () => k.pillow(0.225, 0.075, 0.30, 0.025, 2));
  k.use(SATIN).tube([[0, fl + 0.36, zd - 0.36], [0, fl + 0.46, zd - 0.375]], 0.008, 6);
  k.use(CABIN_DARK);
  k.at(0, fl + 0.485, zd - 0.38, () => k.pillow(0.048, 0.075, 0.055, 0.02, 2));

  // --- Seats ---
  const seat = (x: number, z: number): void => {
    const cy = fl + 0.33;
    const cush = (q: V3): void => { q[1] += 0.030 * smooth(0.14, 0.24, Math.abs(q[0])) * smooth(-0.02, 0.05, q[1]); };
    k.to(S.parts, CLOTH);
    k.at(x, cy, z + 0.14, () => k.pillow(0.50, 0.15, 0.50, 0.055, 2, cush), -0.08);
    k.use(INSERT);
    k.at(x, cy + 0.016, z + 0.15, () => k.pillow(0.28, 0.14, 0.46, 0.04, 2), -0.08);
    k.use(CLOTH);
    k.at(x, cy + 0.36, z - 0.135, () => {
      k.pillow(0.485, 0.62, 0.14, 0.055, 2, (q) => {
        q[2] += 0.045 * smooth(0.13, 0.23, Math.abs(q[0])) * smooth(0.0, 0.05, q[2]) * smooth(0.28, 0.1, q[1]);
        q[0] *= 1 - 0.16 * smooth(0.02, 0.31, q[1]);
      });
      k.use(INSERT);
      k.at(0, -0.02, 0.012, () => k.pillow(0.265, 0.52, 0.135, 0.04, 2));
      k.use(STITCH);
      for (const s of [-1, 1]) k.tube([[s * 0.136, -0.24, 0.080], [s * 0.136, 0.0, 0.083], [s * 0.130, 0.23, 0.076]], 0.0035, 4);
      k.use(SATIN);
      for (const s of [-0.05, 0.05]) k.cyl(0.006, 0.10, s, 0.33, 0, 'y', 6);
      k.use(CLOTH);
      k.at(0, 0.425, 0.012, () => k.pillow(0.27, 0.175, 0.11, 0.045, 2));
    }, -0.24);
    k.use(CABIN_DARK).box(0.42, 0.16, 0.44, x, fl + 0.13, z + 0.08, 0.02);
  };
  const zs = T.doorSplit + 0.075;
  k.sym(() => seat(0.385, zs));
  // Rear bench
  k.to(S.parts, CLOTH);
  k.at(0, fl + 0.33, zb + 0.36, () => k.pillow(1.36, 0.15, 0.48, 0.05, 2), -0.05);
  k.at(0, fl + 0.64, zb + 0.10, () => k.pillow(1.34, 0.58, 0.14, 0.05, 2), -0.12);
  k.use(INSERT);
  for (const x of [-0.42, 0.42]) {
    k.at(x, fl + 0.63, zb + 0.112, () => k.pillow(0.34, 0.50, 0.14, 0.04, 2), -0.12);
    k.at(x, fl + 0.345, zb + 0.37, () => k.pillow(0.34, 0.14, 0.44, 0.04, 2), -0.05);
  }
  k.use(CLOTH);
  for (const x of [-0.42, 0, 0.42]) k.at(x, fl + 0.985, zb + 0.075, () => k.pillow(0.25, x ? 0.14 : 0.09, 0.09, 0.035, 2));
  // Rear-view mirror and visors
  const m = pointOn(T.glassFront, 0, T.roofH - 0.13);
  k.use(PLASTIC_DARK);
  k.at(0, m[1] - 0.012, m[2] - 0.095, () => k.pillow(0.235, 0.064, 0.030, 0.014, 2), 0.1);
  k.use(HEADLINER);
  for (const x of [-0.36, 0.36]) k.at(x, T.roofH - 0.082, pointOn(T.glassFront, x, T.roofH - 0.06)[2] - 0.14, () => k.pillow(0.38, 0.016, 0.16, 0.007, 1), 0.12);
  k.occ = 1;
}

/** Dark inner skin: closes the view through the shut lines and is the only part of the body that casts shadows. */
function underlay(k: Kit, S: BodySinks, T: TruckShape): void {
  const M = T.id === 'l200';
  const wi = T.inner;
  k.to(S.shell);
  const cut = { r: 0, depth: 0 } as const;
  const L: V3 = [1, 0, 0];
  k.sym(() => {
    const top = (z: number): number => T.shoulder(z) + 0.15;
    // Behind fender and doors
    k.panel(T.side, [[T.cabEdge(T.sill) + 0.01, T.sill + 0.01], [T.zF - T.archR - 0.01, T.sill + 0.01], ...T.arch(T.zF, 0.012, 0.75, 12, T.sill + 0.02).reverse(), [T.zF + 0.52, 0.94], [T.zF + 0.46, 1.03], [T.zF + 0.40, top(1.8)], [T.doorFront, top(1)], [T.doorFront - 0.09, T.hb - 0.02], [T.cabRear + 0.01, T.hb - 0.02], ...(M ? [[T.cabRear + 0.01, 1.13], [T.cabEdge(0.80) + 0.01, 0.80]] as V2[] : [])], { ...cut, du: 0.16, dv: 0.10, off: -0.028, out: L, step: 0.12 });
    const tail = T.zR - T.tailLen;
    const wheel = T.arch(T.zR, 0.012, T.sill + 0.05, M ? 30 : 12, 0.62).filter((p) => p[0] < T.bedFront - 0.02);
    k.panel(T.side, [[T.bedFront - 0.01, M ? wheel[0][1] : T.sill + 0.05], ...wheel, [tail + 0.30, 0.64], [tail + 0.30, T.railH - 0.02], [T.bedFront - 0.01, T.railH - 0.02]], { ...cut, du: 0.16, dv: 0.12, off: -0.024, out: L, step: 0.12 });
    // Cant rail and pillars
    k.panel(T.cab, [[T.zA(T.hb) - 0.075, T.hb - 0.04], [T.zA(T.hb) - 0.01, T.hb - 0.04], [T.zA(T.roofH) - 0.005, T.roofH - 0.01], [T.zC(T.roofH) + 0.01, T.roofH - 0.01], [T.zC(T.hb) + 0.01, T.hb - 0.04], [T.doorRear + 0.04, T.hb - 0.04], [T.doorRear + 0.21, T.roofH - 0.10], [T.doorSplit - 0.03, T.roofH - 0.10], [T.doorSplit - 0.03, T.hb - 0.04], [T.doorSplit + 0.03, T.hb - 0.04], [T.doorSplit + 0.03, T.roofH - 0.10], [T.zA(T.roofH - 0.10) - 0.075, T.roofH - 0.10]], { ...cut, du: 0.25, dv: 0.14, off: -0.022, out: L, step: 0.15 });
  });
  // Bonnet, nose, roof, tail
  k.patch(8, 8, (u, v, o) => { const x = lerp(-0.80, 0.80, u); T.hood(x, lerp(1.0, T.hoodFront(x) - 0.11, v), o); o[1] -= 0.035; }, null);
  k.patch(6, 6, (u, v, o) => { const x = lerp(-0.62, 0.62, u); T.roof(x, lerp(T.cabRear + 0.16, T.zA(T.roofH) - 0.02, v), o); o[1] -= 0.012; }, null);
  const nose = T.wrap(() => -0.10);
  const e = T.plan.sAtZ(T.zF + 0.56);
  k.patch(16, 3, (u, v, o) => nose(lerp(-e, e, u), lerp(T.sill + 0.02, T.hoodH(2.1) - 0.05, v), o), null);
  const back = T.tail(() => -0.055);
  k.patch(12, 3, (u, v, o) => back(lerp(-0.98, 0.98, u), lerp(T.sill + 0.10, T.railH - 0.03, v), o), null);
  // Bed floor and cab floor
  for (const [z0, z1, h] of [[T.cabRear, T.zR + T.archR, T.bedFloor - 0.02], [T.zR - T.archR, T.zR - T.tailLen + 0.035, T.bedFloor - 0.02], [T.zR + T.archR, T.zR - T.archR, T.bedFloor - 0.02]]) {
    const w = z0 > T.zR && z1 < T.zR ? 0.56 : wi;
    k.patch(1, 1, (u, v, o) => { o[0] = lerp(-w, w, u); o[1] = h; o[2] = lerp(z0, z1, v); }, null);
  }
  // Blocks the view across the truck between cab and bed
  k.patch(1, 1, (u, v, o) => { o[0] = 0; o[1] = lerp(T.sill, T.railH - 0.05, v); o[2] = lerp(T.bedFront - 0.10, T.cabRear + 0.08, u); }, null);
  k.patch(1, 1, (u, v, o) => { o[0] = lerp(-wi, wi, u); o[1] = T.sill + 0.03; o[2] = lerp(T.cabRear, T.zF - T.archR, v); }, null);
  k.patch(1, 1, (u, v, o) => { o[0] = lerp(-wi - 0.02, wi + 0.02, u); o[1] = lerp(T.sill + 0.02, T.sill + 0.42, v); o[2] = T.zF - T.archR - 0.05; }, null);
  // Its upper half stands clear of the dashboard, whose lit faces would otherwise pick up shadow noise
  k.patch(1, 1, (u, v, o) => { o[0] = lerp(-0.60, 0.60, u); o[1] = lerp(T.sill + 0.42, T.hb - 0.03, v); o[2] = T.zF - T.archR + 0.12; }, null);
  // Cab glass does not cast; the seats and dash block enough light by themselves
}
