import * as THREE from 'three';
import { Build, type P3, type Surf } from './buildKit';
import { valueNoise } from './nearGround';

/** Houses and huts. Front to +z, ground at y = 0; the walls stand exactly on the given outline, only eaves and sills reach over it. */

export type Walls = 'log' | 'board' | 'plaster' | 'sheet';
export interface HouseLook {
  /** Outline (m) and height of the walls above the plinth */
  w: number; l: number; h: number;
  walls: Walls; wall: number; roof: number;
  cover?: 'tile' | 'shingle' | 'sheet';
  snow?: boolean;
  seed: number;
  /** How far the foundation reaches into the ground on a slope (m) */
  deep?: number;
  /** Ground in front of the door, metres below the origin; more than half a metre asks for stairs */
  drop?: number;
  /** Colour of frames and corner boards */
  trim?: number;
}
const PLINTH = 0.42, STONE = 0x8a867d, SNOW = 0xe4ebf2, IRON = 0x3a3f43, OAK = 0x5d4731;
const SHUT = [0x3f6350, 0x4a6a80, 0x7a3a2c, 0x6b5a3c];

/** Frame around an opening whose lower left corner is (x, y), standing out of a wall that looks to +z */
function ring(b: Build, x: number, y: number, w: number, h: number, t: number, d: number): void {
  const o: Array<[number, number]> = [[x - t, y - t], [x + w + t, y - t], [x + w + t, y + h + t], [x - t, y + h + t]], i: Array<[number, number]> = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  for (let k = 0; k < 4; k++) {
    const n = (k + 1) % 4, L = k & 1 ? h : w, P = (p: [number, number], z: number): P3 => [p[0], p[1], z];
    b.face([P(o[k], d), P(o[n], d), P(i[n], d), P(i[k], d)], [[0, 0], [L + 2 * t, 0], [L + t, t], [t, t]]);
    b.face([P(o[n], d), P(o[k], d), P(o[k], 0), P(o[n], 0)], [[0, 0], [L, 0], [L, d], [0, d]], [0.85, 0.85, 0.7, 0.7]);
    b.face([P(i[k], d), P(i[n], d), P(i[n], 0), P(i[k], 0)], [[0, 0], [L, 0], [L, d], [0, d]], [0.7, 0.7, 0.45, 0.45]);
  }
}

/** Glass, frame, bars, sill, and shutters if a colour is given */
export function pane(b: Build, x: number, y: number, w: number, h: number, frame: number, o: { shut?: number; snow?: boolean; surf?: Surf; bars?: number } = {}): void {
  const x0 = x - w / 2;
  b.mark(x, y, w, h);
  b.use('glass', 0xffffff).face([[x0, y, 0.012], [x0 + w, y, 0.012], [x0 + w, y + h, 0.012], [x0, y + h, 0.012]], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  b.use(o.surf ?? 'wood', frame);
  ring(b, x0, y, w, h, 0.075, 0.085);
  b.fine(() => {
    for (let k = 1; k <= (o.bars ?? 1); k++) b.box(0.045, h, 0.03, x0 + (w * k) / ((o.bars ?? 1) + 1), y, 0.028);
    b.box(w, 0.035, 0.03, x, y + h * 0.64, 0.027);
    b.box(w + 0.3, 0.05, 0.17, x, y - 0.13, 0.085, { grain: 'x' });
    if (o.snow) b.use('snow', SNOW).patch(4, 1, (u, v) => [x + (u - 0.5) * (w + 0.26), y - 0.08 + (v ? 0.075 : 0) * (0.6 + 0.4 * Math.sin(u * 3.1)), v ? 0.09 : 0.175]);
  });
  if (o.shut !== undefined) for (const e of [-1, 1]) {
    b.use('boards', o.shut).box(w * 0.52, h + 0.1, 0.035, x + e * (w * 0.76 + 0.1), y - 0.05, 0.05, { grain: 'y', roll: 0 });
    b.fine(() => { for (const v of [0.18, 0.76]) b.tone(0.82).box(w * 0.46, 0.07, 0.02, x + e * (w * 0.76 + 0.1), y + h * v, 0.075); b.tone(1); });
  }
}

/** Boarded door with frame, iron and a step; foot at (x, y) */
export function door(b: Build, x: number, y: number, w: number, h: number, leaf: number, frame: number, o: { step?: boolean; surf?: Surf; pane?: boolean; deep?: number } = {}): void {
  b.use(o.surf ?? 'boards', leaf).tone(0.9).face([[x - w / 2, y, 0.02], [x + w / 2, y, 0.02], [x + w / 2, y + h, 0.02], [x - w / 2, y + h, 0.02]], (o.surf ?? 'boards') === 'boards' ? [[0, 0], [0, w], [h, w], [h, 0]] : [[0, 0], [w, 0], [w, h], [0, h]], [0.8, 0.8, 0.9, 0.9]);
  b.use('wood', frame);
  ring(b, x - w / 2, y, w, h, 0.09, 0.1);
  if (o.pane) b.use('glass', 0xffffff).face([[x - w * 0.3, y + h * 0.55, 0.03], [x + w * 0.3, y + h * 0.55, 0.03], [x + w * 0.3, y + h * 0.88, 0.03], [x - w * 0.3, y + h * 0.88, 0.03]], [[0.3, 0.2], [0.7, 0.2], [0.7, 0.8], [0.3, 0.8]]);
  b.fine(() => {
    if (!o.pane) { b.use('wood', leaf).tone(0.72); for (const v of [0.14, 0.5, 0.84]) b.box(w * 0.94, 0.11, 0.03, x, y + h * v, 0.035); }
    b.use('plain', IRON, 0.45).box(0.035, 0.16, 0.02, x + w * 0.38, y + h * 0.47, 0.055).rod([x + w * 0.38, y + h * 0.52, 0.05], [x + w * 0.38, y + h * 0.52, 0.1], 0.012, 0.012, 6).rod([x + w * 0.4, y + h * 0.52, 0.1], [x + w * 0.26, y + h * 0.515, 0.1], 0.011, 0.011, 6);
    for (const v of [0.18, 0.88]) b.box(w * 0.42, 0.045, 0.015, x - w * 0.27, y + h * v, 0.06);
  });
  if (o.step === false) return;
  const g = o.deep ?? 0.04;
  if (g < 0.5) { b.use('concrete', 0x8f8b83).box(w + 0.5, y - 0.04 + g, 0.42, x, -g, 0.3, { shade: [0.75, 1] }).box(w + 0.7, Math.max(0.1, y * 0.5) + g, 0.36, x, -g, 0.6, { shade: [0.7, 1] }); return; }
  // On a slope: a landing of planks and stairs along the wall, down into the ground
  const n = Math.ceil((y + g) / 0.2), x1 = x + w / 2 + 0.25;
  b.use('wood', 0x7a6248).box(w + 0.6, 0.09, 1, x, y - 0.12, 0.52, { grain: 'x' });
  for (const [px, pz] of [[x - w / 2 - 0.2, 0.95], [x1 - 0.05, 0.95]]) b.box(0.12, y + g + 0.95, 0.12, px, -g, pz);
  b.box(w + 0.6, 0.07, 0.07, x, y + 0.85, 0.95).box(w + 0.6, 0.06, 0.05, x, y + 0.42, 0.95);
  for (let i = 1; i < n; i++) b.tone(0.85 + b.rnd(i + 70) * 0.3).box(0.29, 0.05, 0.86, x1 + i * 0.26 - 0.13, y - 0.06 - i * 0.2, 0.52);
  const run = n * 0.26, fall = n * 0.2, k = Math.hypot(run, fall), a = -Math.atan2(fall, run);
  b.tone(0.8); for (const z of [0.1, 0.94]) b.box(k, 0.2, 0.06, x1 + run / 2, y - 0.2 - fall / 2, z, { roll: a });
  b.box(k, 0.07, 0.07, x1 + run / 2, y + 0.85 - fall / 2, 0.95, { roll: a }); for (let i = 3; i < n; i += 4) b.box(0.08, 1, 0.08, x1 + i * 0.26, y - 0.06 - i * 0.2, 0.95);
}

/** Snow that has slid together along the foot of a wall `len` metres long */
function drift(b: Build, len: number, seed: number): void {
  b.use('snow', SNOW).patch(Math.max(4, Math.round(len * 1.2)), 2, (u, v) => {
    const n = valueNoise(u * len * 0.8 + seed, 3.3), H = (0.18 + 0.34 * n) * Math.min(1, u * 7, (1 - u) * 7), k = 1 - v;
    return [(u - 0.5) * (len + 0.3), (H + 0.12) * k * k - 0.1, 0.02 + v * (0.35 + 0.45 * n)];
  }, { turn: true });
}

/** Two slopes over a ridge along z, from `y` at the walls. Returns the height of the ridge. */
function roof(b: Build, w: number, l: number, y: number, rise: number, o: { cover: Surf; hex: number; under: number; trim: number; snow?: boolean; eave: number; gable: number; seed: number; sag: number }): number {
  // `y0` = underside at the eaves; the slope passes just over the outer edge of the wall
  const half = w / 2 + o.eave, top = y + rise, L = l + 2 * o.gable, T = 0.1, drop = (z: number): number => o.sag * (1 - (2 * Math.abs(z) / L) ** 2) * Math.min(1, 1), len = Math.hypot(half, rise), nx = rise / len, ny = half / len, N = o.sag > 0.03 ? 6 : 2;
  for (const e of [-1, 1]) {
    const P = (d: number, z: number, t: number): P3 => d < 1e-6 ? [0, top + t / ny - drop(z), z] : [e * (half * d + nx * t), top - rise * d + ny * t - drop(z) * (1 - d * 0.75), z];
    b.use(o.cover, o.hex);
    // v runs up the slope, so that tiles and ribs lie the right way
    b.patch(N, 3, (u, v) => P(1 - v, (e > 0 ? 0.5 - u : u - 0.5) * L, T), { shade: (_, v) => 0.9 + 0.1 * v });
    b.use('boards', o.under).tone(0.62).patch(1, 1, (u, v) => P(1 - v, (e > 0 ? u - 0.5 : 0.5 - u) * L, 0), { turn: false });
    // Edges: along the eaves and up the gables
    b.use(o.cover === 'sheet' ? 'plain' : 'wood', o.cover === 'sheet' ? o.hex : o.under).tone(0.8);
    b.patch(N, 1, (u, v) => P(1, (e > 0 ? 0.5 - u : u - 0.5) * L, v * T));
    // Barge board along the gable: it hides the end of the roof and hangs a hand below it
    for (const f of [-1, 1]) {
      const z = (f * L) / 2, run = (u: number): number => (e * f > 0 ? u : 1 - u), low = T + 0.03 - 0.24;
      b.use(o.cover === 'sheet' ? 'plain' : 'wood', o.cover === 'sheet' ? o.hex : o.trim);
      b.patch(1, 1, (u, v) => { const p = P(run(u), z, low + 0.24 * v); p[2] += f * 0.045; return p; });
      b.patch(1, 1, (u, v) => { const p = P(run(u), z, T + 0.03); p[2] += f * (0.045 - 0.09 * v); return p; }).tone(0.7);
      b.patch(1, 1, (u, v) => { const p = P(run(u), z, low); p[2] += f * (-0.005 + 0.05 * v); return p; });
      b.patch(1, 1, (u, v) => { const p = P(run(1 - u), z, low + 0.24 * v); p[2] -= f * 0.005; return p; });
    }
    if (o.snow) {
      // A blanket with a rounded edge that hangs over the eaves, thinner where the wind takes it
      const D = (z: number, d: number): number => (0.17 + 0.16 * valueNoise(z * 0.7 + o.seed * 3, d * 2.5 + e * 4)) * Math.min(1, (L / 2 - Math.abs(z)) * 5 + 0.25), M = Math.round(L * 1.1);
      b.use('snow', SNOW).patch(M, 5, (u, v) => {
        const z = (e > 0 ? 0.5 - u : u - 0.5) * (L + 0.1), d = [1.035, 1.045, 1.02, 0.72, 0.35, 0][Math.round(v * 5)], k = [0.05, 0.55, 0.9, 1, 1, 1.05][Math.round(v * 5)];
        return P(d + (v < 0.5 ? 0.02 * Math.sin(z * 3 + o.seed) : 0), z, T + 0.01 + D(z, d) * k);
      });
      for (const f of [-1, 1]) b.patch(4, 1, (u, v) => { const z = (f * (L + 0.1)) / 2, dd = e * f > 0 ? u : 1 - u; return P(dd, z, T + v * (0.01 + D(z, dd) * 1)); });
    }
  }
  if (!o.snow) {
    const r = o.cover === 'tile' ? 0.12 : 0.09;
    if (o.cover === 'tile') { b.use('plain', o.hex, 0.85).tone(0.85); for (let k = 0, n = Math.round(L / 0.42); k < n; k++) { const z = -L / 2 + (L * (k + 0.5)) / n; b.fine(() => b.rod([0, top + 0.075 - drop(z), z - L / n / 2 - 0.02], [0, top + 0.09 - drop(z), z + L / n / 2], r * 1.08, r * 0.95, 6, false)); } b.patch(2, N, (u, v) => [(u - 0.5) * 2 * r, top + 0.06 + (u === 0.5 ? r : 0) - drop((0.5 - v) * L), (0.5 - v) * L]); }
    else b.use(o.cover === 'sheet' ? 'plain' : 'wood', o.hex).tone(0.85).patch(2, N, (u, v) => [(u - 0.5) * 0.42, top + 0.135 - (u === 0.5 ? 0 : 0.42 * 0.5 * (rise / half)) - drop((0.5 - v) * L), (0.5 - v) * L]);
  }
  // Ends of rafters under the eaves, purlins under the gables
  b.fine(() => {
    b.use('wood', o.under).tone(0.75);
    const a = Math.atan2(rise, half);
    for (let z = -l / 2 + 0.1; z <= l / 2; z += (l - 0.2) / Math.round(l / 0.75)) for (const e of [-1, 1]) b.box(o.eave + 0.25, 0.12, 0.08, e * (half - o.eave / 2 - 0.08), top - rise * (1 - (o.eave / 2 + 0.08) / half) - 0.18, z, { roll: -e * a });
    for (const f of [-1, 1]) for (const d of [0, 0.5, 0.93]) for (const e of d ? [-1, 1] : [1]) b.box(0.12, 0.14, o.gable + 0.05, e * half * d, top - rise * d - 0.2, f * (l / 2 + o.gable / 2 - 0.03));
  });
  return top;
}

function chimney(b: Build, x: number, z: number, y: number, top: number, snow: boolean, brick: number): void {
  b.use('stone', brick).box(0.56, top - y, 0.56, x, y, z, { shade: [0.75, 0.95] });
  b.use('concrete', 0x8b8780).box(0.72, 0.09, 0.72, x, top, z);
  b.use('paint', 0x4a3a32).tone(0.8).turn([[0.13, top + 0.08], [0.12, top + 0.36], [0.16, top + 0.38]], 8).disc(0.12, top + 0.36, 1, 8);
  if (snow) b.use('snow', SNOW).box(0.74, 0.11, 0.74, x, top + 0.085, z);
}

/** `side` of the house as a frame: x along the wall, z out of it. `draw` gets the length of the wall. */
const sides = (b: Build, w: number, l: number, draw: (W: number, k: number) => void): void => { [[0, l / 2, 0, w], [w / 2, 0, Math.PI / 2, l], [0, -l / 2, Math.PI, w], [-w / 2, 0, -Math.PI / 2, l]].forEach(([x, z, yaw, W], k) => b.at(x, 0, z, yaw, () => draw(W, k))); };

export function house(o: HouseLook): Build {
  const b = new Build(o.seed), { w, l, h } = o, two = h > 4, y0 = PLINTH, deep = o.deep ?? 1.1, y1 = y0 + h, sheet = o.walls === 'sheet', tone = new THREE.Color(o.roof).lerp(new THREE.Color(0x6b5f55), 0.3).getHex(), cover: Surf = o.cover ?? (sheet ? 'sheet' : o.walls === 'log' ? 'shingle' : 'tile');
  const trim = o.trim ?? (o.walls === 'log' ? 0x4c3a29 : o.walls === 'board' ? 0xd9d5c8 : sheet ? 0x5a6268 : 0x6a4f35), snow = !!o.snow, r = (n: number): number => b.rnd(n + 500), rise = w * (sheet ? 0.24 : 0.40), eave = sheet ? 0.3 : 0.48, gable = sheet ? 0.3 : 0.5, sag = o.walls === 'log' ? 0.07 : o.walls === 'plaster' ? 0.045 : 0;
  // Foundation: deep enough for a slope
  if (sheet) b.use('concrete', 0x8a877f).box(w + 0.24, y0 + deep, l + 0.24, 0, -deep, 0, { shade: [0.7, 1], open: 'bottom' });
  else b.use('stone', STONE).tone(0.9 + r(1) * 0.2).box(w + 0.2, y0 + deep, l + 0.2, 0, -deep, 0, { shade: [0.7, 1], open: 'bottom' });
  const split = two && o.walls === 'plaster' ? y0 + 2.45 : 0;
  sides(b, w, l, (W, k) => {
    const x = W / 2, rows = [y0, y0 + 0.5, ...(split ? [split] : [(y0 + y1) / 2]), y1 - 0.55, y1 + 0.02], dark = [0.86, 1, 1, 0.94, 0.5];
    const strip = (a: number, c: number, sa: number, sc: number): void => { const up = o.walls === 'board'; b.face([[-x, a, 0], [x, a, 0], [x, c, 0], [-x, c, 0]], up ? [[a, k * 3], [a, k * 3 + W], [c, k * 3 + W], [c, k * 3]] : [[k * 5, a], [k * 5 + W, a], [k * 5 + W, c], [k * 5, c]], [sa, sa, sc, sc]); };
    if (o.walls === 'log') {
      const n = Math.round(h / 0.27), H = h / n, R = H * 0.56;
      for (let i = 0; i < n; i++) {
        const y = y0 + (i + 0.5) * H, odd = (i + k) & 1, e = odd ? 0.17 : 0;
        b.use('wood', o.wall).tone(0.80 + 0.36 * r(i * 5 + k));
        const s = 1 - 0.45 * Math.max(0, (i - n + 3) / 3), out = [0, 0.7, 1, 0.7, 0].map((q) => q * 0.085 + 0.002), up = [-0.5, -0.36, 0, 0.36, 0.5];
        b.patch(1, 4, (u, v) => [(u - 0.5) * (W + 2 * e), y + up[Math.round(v * 4)] * H, out[Math.round(v * 4)]], { shade: (_, v) => s * [0.35, 0.85, 1, 1.05, 0.5][Math.round(v * 4)] });
        // Notched corners
        if (odd) for (const f of [-1, 1]) b.fine(() => b.at(f * (x + e), y, -R * 0.35, 0, () => { const q = R * (0.92 + 0.14 * r(i * 3 + k * 17 + f)), c = i * 11 + k * 5 + f; b.use('end', [0x8a6f50, 0x7b6652, 0x967853, 0x6f5c49][Math.floor(r(c) * 4)]).tone(0.72 + 0.34 * r(c + 60)).at((f * (r(c + 40) - 0.5)) * 0.09, 0, 0, (f * Math.PI) / 2, () => b.at(0, 0, 0, 0, () => b.at(0, 0, 0, r(c + 80) * 6.3, () => { b.disc(q, 0, 1, 9); }), Math.PI / 2)); b.use('wood', o.wall).rod([f * 0.045, 0, 0], [-f * 0.19, 0, 0], q * 0.995, q * 0.995, 9, false); }));
      }
    } else if (sheet) { b.use('sheet', o.wall); rows.slice(1).forEach((c, i) => strip(rows[i], c, dark[i], dark[i + 1])); b.use('plain', trim); for (const e of [-1, 1]) b.box(0.08, h, 0.03, e * (x - 0.03), y0, 0.012); b.box(W, 0.07, 0.04, 0, y0, 0.02); }
    else {
      rows.slice(1).forEach((c, i) => { if (split && c <= split) b.use('stone', 0x9a9486); else b.use(o.walls === 'board' ? 'boards' : 'plaster', o.wall); strip(rows[i], c, dark[i], dark[i + 1]); });
      if (o.walls === 'board') { b.use('paint', trim); for (const e of [-1, 1]) b.box(0.13, h, 0.035, e * (x - 0.055), y0, 0.016, { grain: 'y', shade: [1, 0.7] }); b.box(W, 0.14, 0.04, 0, y0 - 0.02, 0.02); }
      if (split) {
        // Upper floor in a frame of oak, filled and plastered
        b.use('wood', OAK).box(W + 0.06, 0.2, 0.09, 0, split - 0.08, 0.04);
        const n = Math.max(2, Math.round(W / 1.7)), H = y1 - split - 0.1;
        for (let i = 0; i <= n; i++) b.tone(0.85 + 0.3 * r(i + k * 7)).box(0.14, H, 0.05, -x + 0.06 + ((W - 0.12) * i) / n, split + 0.1, 0.02, { shade: [1, 0.6] });
        b.box(W, 0.13, 0.05, 0, y1 - 0.42, 0.018, { shade: [0.8, 0.7] });
        for (const e of [-1, 1]) { const d = (W - 0.12) / n; b.at(e * (x - 0.06 - d / 2), split + 0.1 + (H - 0.4) / 2, 0.022, 0, () => { b.box(0.12, Math.hypot(d, H - 0.4) - 0.1, 0.04, 0, -Math.hypot(d, H - 0.4) / 2 + 0.05, 0); }, 0, e * Math.atan2(d, H - 0.4)); }
      }
    }
    // Openings; between round logs they need a deeper frame
    b.at(0, 0, o.walls === 'log' ? 0.085 : 0, 0, () => {
    const shut = o.walls === 'plaster' && !split && r(3) > 0.3 ? SHUT[Math.floor(r(4) * 4)] : undefined, win = (px: number, py: number, pw: number, ph: number): void => pane(b, px, py, pw, ph, o.walls === 'plaster' ? 0xe4e0d4 : trim, { shut: pw < 1.1 ? shut : undefined, snow, surf: sheet ? 'plain' : o.walls === 'log' ? 'wood' : 'paint', bars: sheet ? 1 : pw > 1.1 ? 2 : 1 });
    const upper = split ? split + 0.85 : y0 + 3.35;
    if (k === 0) {
      door(b, 0, y0, 0.98, 2, sheet ? 0x4a565e : [0x5a3c26, 0x4b5a48, 0x6b3a28, 0x3f4f5c][Math.floor(r(2) * 4)], trim, { surf: sheet ? 'paint' : 'boards', pane: r(6) > 0.5 && !sheet, deep: Math.max(0.04, o.drop ?? deep - 0.7) });
      if (W > 4) for (const e of [-1, 1]) win(e * W * 0.32, y0 + 0.98, 0.86, 0.95);
      if (two) for (const e of W > 6 ? [-0.32, 0, 0.32] : [-0.27, 0.27]) win(e * W, upper, 0.8, 1.05);
      // Little roof over the door
      if (o.walls !== 'plaster' || !two) {
        const W2 = 1.7, out = 0.74, up = 0.34, a = Math.atan2(up, out), k = Math.hypot(up, out), y = y0 + 2.24;
        b.at(0, y + up / 2, out / 2, 0, () => {
          b.use('boards', OAK).tone(0.75).box(W2, 0.035, k, 0, -0.018, 0, { grain: 'x' });
          b.use(cover, tone).face([[-W2 / 2 - 0.03, 0.05, k / 2 + 0.03], [W2 / 2 + 0.03, 0.05, k / 2 + 0.03], [W2 / 2 + 0.03, 0.05, -k / 2], [-W2 / 2 - 0.03, 0.05, -k / 2]], [[0, 0], [W2, 0], [W2, k], [0, k]]);
          b.use('wood', o.walls === 'log' ? 0x6b5138 : trim).box(W2 + 0.08, 0.13, 0.04, 0, -0.08, k / 2 + 0.03); for (const e of [-1, 1]) b.box(0.04, 0.13, k, e * (W2 / 2 + 0.03), -0.08, 0);
        }, a);
        // Ledger on the wall, and brackets of post, arm and brace that stand on the wall itself
        b.use('wood', o.walls === 'log' ? 0x6b5138 : OAK).box(W2, 0.12, 0.06, 0, y + up - 0.12, 0.03);
        for (const e of [-0.7, 0.7]) b.box(0.08, 0.72, 0.07, e, y - 0.52, 0.03).box(0.075, 0.08, out - 0.04, e, y - 0.06, (out - 0.04) / 2).at(e, y - 0.24, 0.3, 0, () => { b.box(0.06, 0.07, 0.66, 0, -0.035, 0); }, -0.7);
        if (snow) b.use('snow', SNOW).patch(6, 3, (u, v) => { const t = [0, 0.03, 0.5, 1][Math.round(v * 3)], k = Math.min(1, Math.min(u, 1 - u) * 9 + 0.1); return [(u - 0.5) * 1.74, y0 + 2.29 + 0.34 * t + [0, 0.1, 0.13, 0.12][Math.round(v * 3)] * k * (0.85 + 0.25 * Math.sin(u * 7)), 0.78 - 0.76 * t]; });
      }
    } else if (k !== 2) {
      const at = W > 6.4 ? [-0.24, 0.24] : [0];
      for (const e of at) { win(e * W, y0 + 0.98, 0.95, 0.95); if (two) win(e * W, upper, 0.8, 1.05); }
    } else if (two) win(0, upper, 0.8, 1.05); else if (r(7) > 0.5) win(W * 0.2, y0 + 1.15, 0.6, 0.6);
    });
  });
  // Gables
  for (const e of [-1, 1]) b.at(0, 0, (e * l) / 2, e > 0 ? 0 : Math.PI, () => {
    const t = y1 + rise * (w / 2) / (w / 2 + eave), W = w / 2, up = !sheet && o.walls !== 'plaster';
    b.use(sheet ? 'sheet' : up ? 'boards' : 'plaster', o.wall).tone(up ? 0.92 : 1).face([[-W, y1, 0], [W, y1, 0], [0, t + 0.06, 0]], up ? [[0, 0], [0, w], [t - y1, W]] : [[0, 0], [w, 0], [W, t - y1]], [0.95, 0.95, 0.55]);
    if (up) b.use('wood', trim).box(w + 0.02, 0.16, 0.07, 0, y1 - 0.08, 0.035);
    if (w > 4.4 && !sheet) pane(b, 0, y1 + rise * 0.22, 0.5, 0.5, trim, { snow });
  });
  const k = (w / 2) / (w / 2 + eave), top = roof(b, w, l, y1 - rise * (1 - k) - 0.03, rise + 0.03, { cover, hex: tone, under: sheet ? 0x5a6268 : OAK, trim: o.walls === 'log' ? 0x6b5138 : trim, snow, eave, gable, seed: o.seed, sag });
  if (sheet) { const x = w * 0.26, z = -l * 0.2; b.use('paint', 0x55595c, 0.45).rod([x, y1, z], [x, top + 0.75, z], 0.085, 0.085, 9).turn([[0.17, top + 0.74], [0.02, top + 0.9]], 9); }
  else chimney(b, w * 0.22, -l * 0.2, top - rise * 0.5 - 0.2, top + 0.42, snow, r(8) > 0.5 ? 0x9a5a44 : 0x8a857b);
  // Gutters with a pipe at the corner
  if (o.walls === 'plaster' || sheet) b.fine(() => {
    b.use('plain', 0x7a7f82, 0.4);
    const x = w / 2 + eave + 0.07, y = y1 - rise * (1 - k) - 0.06;
    for (const e of [-1, 1]) { b.patch(4, 1, (u, v) => { const a = Math.PI * (1 + u); return [e * x + Math.cos(a) * 0.075 * e, y + Math.sin(a) * 0.075, (v - 0.5) * e * (l + 2 * gable)]; }, { both: true }); b.rod([e * x, y - 0.06, l / 2 + 0.05], [e * (w / 2 + 0.05), y - 0.55, l / 2 + 0.05], 0.035, 0.035, 6).rod([e * (w / 2 + 0.05), y - 0.55, l / 2 + 0.05], [e * (w / 2 + 0.05), 0.1, l / 2 + 0.05], 0.035, 0.035, 6); }
  });
  // Life around the house, close to the wall
  const e = r(10) > 0.5 ? 1 : -1;
  if (!sheet && r(11) > 0.35) b.at(e * (w / 2 + 0.16), 0, -l * 0.22, Math.PI / 2, () => b.fine(() => { for (let j = 0; j < 5; j++) for (let i = 0; i < 9; i++) { const q = 0.075 + 0.03 * r(i * 9 + j); b.use('end', 0xb89465).tone(0.7 + 0.4 * r(i + j * 13)).at(-0.8 + i * 0.2, 0.12 + j * 0.17, 0.0, 0, () => { for (const f of [-1, 1]) b.at(0, 0, f * 0.15, 0, () => { b.disc(q, 0, 1, 6); }, (f * Math.PI) / 2); }); b.use('bark', 0x6b5848).rod([-0.8 + i * 0.2, 0.12 + j * 0.17, -0.15], [-0.8 + i * 0.2, 0.12 + j * 0.17, 0.15], q, q, 6, false); } }));
  if (o.walls === 'plaster' && r(12) > 0.4) b.fine(() => b.at(-e * (w / 2 + 0.1), y1 - 0.9, l * 0.3, 0, () => { b.use('plain', 0xc9ccca, 0.5).at(-e * 0.28, 0.16, 0.12, 0.5, () => { b.patch(8, 4, (u, v) => { const a = u * 6.283, q = v * 0.36; return [Math.cos(a) * q, Math.sin(a) * q, 0.35 * q * q * 2]; }, { both: true, loop: true }); b.rod([0, -0.33, 0.05], [0, 0, 0.36], 0.012, 0.012, 5); }, -0.55); b.use('plain', IRON).rod([0, 0, 0.1], [-e * 0.26, 0.12, 0.1], 0.02, 0.02, 5); }));
  if (snow) sides(b, w + 0.2, l + 0.2, (W, i) => { if (i) drift(b, W, o.seed + i * 5); else for (const f of [-1, 1]) b.at(f * (W / 4 + 0.5), 0, 0, 0, () => drift(b, W / 2 - 1, o.seed + f)); });
  return b;
}

/** House of mud bricks: soft corners, walls that lean in a little, an uneven parapet around the flat roof, ends of beams */
export function clayHouse(o: { w: number; l: number; h: number; wall: number; seed: number; blue?: number }): Build {
  const b = new Build(o.seed), r = (n: number): number => b.rnd(n + 700), blue = o.blue ?? [0x2f5f78, 0x3f6a58, 0x5a4330, 0x2f5f78][Math.floor(r(1) * 4)];
  const block = (w: number, l: number, h: number, y0: number, edge: number): void => {
    // Round the outline: corners in three steps
    const R = 0.22, ring: Array<[number, number]> = [];
    for (const [sx, sz, a0] of [[1, 1, 0], [1, -1, 1], [-1, -1, 2], [-1, 1, 3]]) for (let i = 0; i < 4; i++) { const a = (a0 + i / 3) * (Math.PI / 2); ring.push([sx * (w / 2 - R) + Math.sin(a) * R, sz * (l / 2 - R) + Math.cos(a) * R]); }
    const more: Array<[number, number]> = [];
    ring.forEach((p, i) => { const q = ring[(i + 1) % ring.length], n = Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.9)); for (let k = 0; k < n; k++) more.push([p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]); });
    const n = more.length, top = y0 + h + edge, lift = (i: number): number => (valueNoise(i * 0.7 + o.seed, y0) - 0.5) * 0.16;
    // Foot, wall, lip, inside of the parapet: [height, shift inwards, shade]
    const rows: P3[] = [[y0, -0.05, 0.8], [y0 + 0.7, -0.02, 1], [y0 + h * 0.6, 0.01, 1], [top - 0.08, 0.03, 0.96], [top, 0.1, 1.05], [top - 0.02, 0.24, 1], [y0 + h + 0.02, 0.3, 0.6]];
    const at = (i: number, k: number): P3 => { const p = more[i % n], [y, d] = rows[k], s = 1 - d / Math.max(Math.abs(p[0]), 0.4), t = 1 - d / Math.max(Math.abs(p[1]), 0.4), wob = (valueNoise(i * 0.9, k + o.seed) - 0.5) * 0.035; return [p[0] * (Math.abs(p[0]) > w / 2 - R - 0.01 ? s : 1) + wob, y + (k > 2 && k < 6 ? lift(i % n) : 0), p[1] * (Math.abs(p[1]) > l / 2 - R - 0.01 ? t : 1) + wob]; };
    b.use('clay', o.wall).patch(n, rows.length - 1, (u, v) => at(Math.round(u * n), Math.round(v * (rows.length - 1))), { loop: true, shade: (_, v) => rows[Math.round(v * (rows.length - 1))][2] });
    b.tone(0.82).face([[-w / 2 + 0.25, y0 + h + 0.03, l / 2 - 0.25], [w / 2 - 0.25, y0 + h + 0.03, l / 2 - 0.25], [w / 2 - 0.25, y0 + h + 0.03, -l / 2 + 0.25], [-w / 2 + 0.25, y0 + h + 0.03, -l / 2 + 0.25]], [[0, 0], [w, 0], [w, l], [0, l]]);
  };
  const { w, l, h } = o;
  b.at(0, 0, 0, 0, () => { block(w, l, h + 0.95, -0.9, 0.5); });
  b.use('stone', 0x9a7a5c).box(w + 0.14, 1.05, l + 0.14, 0, -0.9, 0, { shade: [0.7, 0.95], open: 'bottom' });
  if (w > 5.6) b.at(-w * 0.2, 0, -l * 0.2, 0, () => { block(w * 0.52, l * 0.52, 2.15, h + 0.06, 0.28); b.at(w * 0.1, 0, l * 0.26, 0, () => door(b, 0, h + 0.1, 0.8, 1.75, blue, 0x4a3423, { step: false })); });
  // Ends of the beams that carry the roof
  b.use('wood', 0x6a4a30);
  for (let i = 0, n = Math.round(w / 0.75); i < n; i++) { const x = (i / (n - 1) - 0.5) * (w - 0.8); b.rod([x, h - 0.1 + r(i) * 0.05, l / 2 - 0.1], [x + (r(i + 9) - 0.5) * 0.06, h - 0.12, l / 2 + 0.28 + r(i + 20) * 0.16], 0.075, 0.07, 7); }
  b.fine(() => { for (let i = 0; i < 5; i++) for (const e of [-1, 1]) b.rod([e * (w / 2 - 0.1), h - 0.1, (i / 4 - 0.5) * (l - 1)], [e * (w / 2 + 0.24 + r(i + 30) * 0.12), h - 0.12, (i / 4 - 0.5) * (l - 1)], 0.07, 0.065, 6); });
  b.at(0, 0, l / 2 + 0.03, 0, () => {
    door(b, 0, 0.14, 0.98, 2.02, blue, 0x4a3423);
    for (const e of [-1, 1]) { pane(b, e * w * 0.32, 1.25, 0.66, 0.78, blue); b.use('wood', 0x5b4128).box(1, 0.13, 0.1, e * w * 0.32, 2.12, 0.03); }
    b.use('wood', 0x5b4128).box(1.5, 0.15, 0.12, 0, 2.28, 0.04);
  });
  for (const e of [-1, 1]) b.at(e * (w / 2 + 0.03), 0, 0, (e * Math.PI) / 2, () => { pane(b, 0, 1.4, 0.6, 0.62, blue); b.use('wood', 0x5b4128).box(0.95, 0.12, 0.09, 0, 2.1, 0.03); });
  // Rain spouts, a ladder to the roof, jars
  b.fine(() => {
    b.use('wood', 0x7a5a3c); for (const e of [-1, 1]) b.box(0.13, 0.08, 0.7, e * w * 0.42, h + 0.18, l / 2 + 0.2, { grain: 'z', pitch: 0.12 });
    const x = w * 0.44; for (const e of [-0.2, 0.2]) b.rod([x + e, 0, l / 2 + 0.34], [x + e, h + 1.1, l / 2 + 0.05], 0.03, 0.026, 6);
    for (let i = 0; i < 9; i++) { const t = (i + 0.7) / 10; b.rod([x - 0.24, t * (h + 1.1), l / 2 + 0.34 - 0.29 * t], [x + 0.24, t * (h + 1.1), l / 2 + 0.34 - 0.29 * t], 0.018, 0.018, 5); }
    b.use('clay', 0xa8603c); for (const [px, q] of [[-0.78, 1], [-1.02, 0.7]]) b.at(px, 0, l / 2 + 0.22, 0, () => { b.turn([[0.1 * q, 0], [0.2 * q, 0.2 * q], [0.19 * q, 0.36 * q], [0.09 * q, 0.52 * q], [0.12 * q, 0.58 * q], [0.07 * q, 0.55 * q]], 12); });
  });
  return b;
}
