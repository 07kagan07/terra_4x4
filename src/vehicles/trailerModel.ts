import * as THREE from 'three';
import type { TrailerId, TrailerKind } from '../game/vans';
import { Kit, lerp, Look, Sink, smooth, V2, V3 } from './panelMesher';
import { AMBER, CHROME, PLASTIC, PLASTIC_DARK, REFLECTOR, RUBBER, SATIN } from './truckBody';
import { createContactShadowTexture } from '../world/terrainMaterial';
import { createTrailerMaterials, type TrailerMaterials } from './truckMaterials';
import { SKIN, trailerSkin } from './trailerSkin';
import { tyreGeometry, tyreSkin } from './tyreModel';
import { MUD, ROAD, type TreadKind } from './treads';

/**
 * The trailers, built with the kit of the trucks: pressed sides with real paint, galvanised frame, springs, coupling,
 * lamps, tyres with tread. A trailer is six draw calls: paint, small parts, pictures, lamps, tyres, rims.
 */

const GALV: Look = { color: 0x9ba2a7, rough: 0.44, metal: 0.82, dirt: 1 };
const BLACK: Look = { color: 0x17191c, rough: 0.5, metal: 0.4, dirt: 0.9 };
const CAST: Look = { color: 0x4a4f55, rough: 0.55, metal: 0.75, dirt: 0.8 };
const RED: Look = { color: 0x9c0b08, rough: 0.2, metal: 0, dirt: 0.3 };
const WHITE: Look = { color: 0xd8dde0, rough: 0.25, metal: 0.1, dirt: 0.3 };
const PICTURE: Look = { color: 0xffffff, rough: 0.5, metal: 0, dirt: 0.8 };
const WOOD: Look = { color: 0xffffff, rough: 0.86, metal: 0, dirt: 0.5 };
const PLY: Look = { color: 0xffffff, rough: 0.42, metal: 0, dirt: 0.5 };
const CHEQUER: Look = { color: 0xffffff, rough: 0.36, metal: 0.9, dirt: 0.5 };

interface Design { paint: number; frame: Look; tread: TreadKind; tyre: number; rim: number; size: string; out: number }
/** `out`: how far the wheels stand outside of what the physics calls half the track */
const DESIGN: Record<TrailerId, Design> = {
  single: { paint: 0x174a8f, frame: GALV, tread: ROAD, tyre: 0.185, rim: 0.205, size: '185/80 R14', out: 0.1 },
  twin: { paint: 0x9a1512, frame: GALV, tread: ROAD, tyre: 0.185, rim: 0.205, size: '185/80 R14', out: 0.1 },
  trail: { paint: 0x5c6a42, frame: BLACK, tread: MUD, tyre: 0.27, rim: 0.215, size: '265/75 R16', out: 0.07 },
  lowbed: { paint: 0xe27600, frame: BLACK, tread: ROAD, tyre: 0.215, rim: 0.185, size: '215/60 R14C', out: 0.08 }
};

interface Shape { paint: THREE.BufferGeometry; parts: THREE.BufferGeometry; skin: THREE.BufferGeometry; lamp: THREE.BufferGeometry; tyre: THREE.BufferGeometry; rim: THREE.BufferGeometry; rubber: THREE.MeshStandardMaterial; still: THREE.Matrix4[]; /** Ramps of the low loader: paint, parts, pictures, seen from their hinge */ ramps: THREE.BufferGeometry[] }
const shapes = new Map<TrailerId, Shape>();

/** Square bar from a to b */
function beam(k: Kit, a: V3, b: V3, w: number, h: number, r = 0.008): void {
  const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2], l = Math.hypot(x, y, z);
  k.at((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, () => k.box(w, h, l, 0, 0, 0, r), -Math.asin(y / l), Math.atan2(x, z));
}
/** U-section lying on its side: open towards the middle, the way a chassis rail is rolled */
function channel(k: Kit, x: number, y: number, z0: number, z1: number, h: number, w: number): void {
  const l = z1 - z0, z = (z0 + z1) / 2, s = Math.sign(x);
  k.box(0.012, h, l, x - s * 0.006, y, z, 0.004);
  for (const e of [-1, 1]) k.box(w, 0.012, l, x - s * w * 0.5, y + e * (h / 2 - 0.006), z, 0.004);
}
/** A picture on a flat spot, read from where `yaw` looks to */
const sign = (k: Kit, x: number, y: number, z: number, w: number, h: number, yaw: number, c: readonly number[]): void =>
  k.at(x, y, z, () => k.patch(1, 1, (u, v, o) => { o[0] = (u - 0.5) * w; o[1] = (v - 0.5) * h; o[2] = 0; }, [0, 0, 1], c as [number, number, number, number]), 0, yaw);
function tiles(k: Kit, x0: number, x1: number, z0: number, z1: number, y: number, size: number, c: readonly number[]): void {
  const nx = Math.max(1, Math.round((x1 - x0) / size)), nz = Math.max(1, Math.round((z1 - z0) / size));
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) k.patch(1, 1, (u, v, o) => { o[0] = lerp(x0, x1, (i + u) / nx); o[1] = y; o[2] = lerp(z0, z1, (j + v) / nz); }, [0, 1, 0], c as [number, number, number, number]);
}
function ring(k: Kit, x: number, y: number, z: number, r: number, t: number, rx = 0, ry = 0): void {
  k.at(x, y, z, () => k.tube(Array.from({ length: 12 }, (_, i): V3 => [Math.cos((i / 12) * Math.PI * 2) * r, Math.sin((i / 12) * Math.PI * 2) * r, 0]), t, 6, { closed: true }), rx, ry);
}
function chain(k: Kit, a: V3, b: V3, sag: number, n: number): void {
  const at = (t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t) - sag * 4 * t * (1 - t), lerp(a[2], b[2], t)];
  for (let i = 0; i < n; i++) {
    const p = at(i / n), q = at((i + 1) / n), dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2], l = Math.hypot(dx, dy, dz);
    k.at((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2, () => k.at(0, 0, 0, () => k.tube([[-0.009, 0, -l * 0.45], [0.009, 0, -l * 0.45], [0.011, 0, 0], [0.009, 0, l * 0.45], [-0.009, 0, l * 0.45], [-0.011, 0, 0]], 0.0042, 4, { closed: true }), 0, 0, i & 1 ? Math.PI / 2 : 0), -Math.asin(dy / l), Math.atan2(dx, dz));
  }
}
/** Mudguard over one, two or three wheels: arc, flat top, arc, with a rolled edge */
function guard(k: Kit, paint: Sink, dress: Sink, inner: Sink, x: number, w: number, cy: number, r: number, zF: number, zB: number, low: number, edge: Look): void {
  const arc = (Math.PI / 2 - low) * r, all = arc * 2 + (zF - zB);
  const line = (s: number, d: number): V2 => {
    if (s < arc) { const a = Math.PI - low - s / r; return [zB + Math.cos(a) * (r + d), cy + Math.sin(a) * (r + d)]; }
    if (s < arc + zF - zB) return [zB + s - arc, cy + r + d];
    const a = Math.PI / 2 - (s - arc - zF + zB) / r;
    return [zF + Math.cos(a) * (r + d), cy + Math.sin(a) * (r + d)];
  };
  const skin = (in_: number) => (u: number, v: number, o: V3): void => {
    const e = Math.abs(2 * v - 1), p = line(u * all, 0.014 * (1 - e * e) - 0.02 * smooth(0.86, 1, e) - in_);
    o[0] = x + (v - 0.5) * w; o[1] = p[1]; o[2] = p[0];
  };
  const steps: number[] = [], n = 9;
  for (let i = 0; i <= n; i++) steps.push(((i / n) * arc) / all);
  for (let i = 0; i <= n; i++) steps.push((all - arc + (i / n) * arc) / all);
  const us = steps.filter((v, i) => !i || v - steps[i - 1] > 1e-4), vs = [0, 0.04, 0.08, 0.15, 0.3, 0.5, 0.7, 0.85, 0.92, 0.96, 1];
  k.to(paint).patch(0, 0, skin(0), [0, 1, 0], undefined, us, vs);
  k.to(inner, PLASTIC_DARK);
  k.occ = 0.6;
  k.patch(0, 0, skin(0.005), [0, -1, 0], undefined, us, [0, 0.08, 0.5, 0.92, 1]);
  k.occ = 1;
  k.to(dress, edge);
  for (const v of [0, 1]) k.tube(us.map((u): V3 => { const o: V3 = [0, 0, 0]; skin(0)(u, v, o); return o; }), 0.0075, 6);
  // Flap behind the last wheel
  const end = line(0, -0.004);
  k.use(RUBBER).box(w - 0.02, 0.17, 0.006, x, end[1] - 0.06, end[0] + 0.012, 0.002);
  k.use(SATIN);
  for (const e of [-1, 0, 1]) k.cyl(0.008, 0.006, x + e * w * 0.32, end[1] + 0.018, end[0] - 0.013, 'z', 6);
}
/** Pressed side board: a plane with two flutes. `f` maps (along, up, out) to the trailer. */
function board(k: Kit, S: Sinks, len: number, h: number, yaw: number, x: number, y: number, z: number, cap: Look): void {
  const flute = (v: number): number => smooth(0.12, 0.17, v) - smooth(0.36, 0.41, v) + smooth(0.59, 0.64, v) - smooth(0.83, 0.88, v);
  const vs = [0, 0.1, 0.12, 0.13, 0.145, 0.16, 0.17, 0.2, 0.33, 0.36, 0.37, 0.385, 0.4, 0.41, 0.43, 0.57, 0.59, 0.6, 0.615, 0.63, 0.64, 0.67, 0.8, 0.83, 0.84, 0.855, 0.87, 0.88, 0.9, 1];
  k.at(x, y, z, () => {
    k.to(S.paint).patch(0, 0, (u, v, o) => { o[0] = (u - 0.5) * len; o[1] = v * h; o[2] = 0.014 - 0.011 * flute(v) * smooth(0, 0.03, Math.min(u, 1 - u)); }, [0, 0, 1], undefined, [0, 0.008, 0.015, 0.022, 0.03, 0.5, 0.97, 0.978, 0.985, 0.992, 1], vs);
    k.patch(1, 1, (u, v, o) => { o[0] = (u - 0.5) * len; o[1] = v * h; o[2] = -0.012; }, [0, 0, -1]);
    k.to(S.parts, cap).box(len, 0.03, 0.036, 0, h, 0, 0.009);
    k.box(len, 0.014, 0.034, 0, 0.002, 0, 0.005);
    k.use(SATIN);
    for (const e of len > 2 ? [-0.36, 0.36] : [-0.3, 0.3]) { k.cyl(0.011, 0.09, e * len, -0.004, 0.022, 'x', 10); k.box(0.055, 0.06, 0.005, e * len, 0.03, 0.018, 0.002); }
  }, 0, yaw);
}
function post(k: Kit, x: number, y: number, z: number, h: number): void {
  k.use(GALV).box(0.05, h, 0.05, x, y + h / 2, z, 0.008);
  k.use(PLASTIC).box(0.052, 0.012, 0.052, x, y + h + 0.004, z, 0.005);
}
/** Over-centre catch: plate, hook, red lever */
function latch(k: Kit, x: number, y: number, z: number): void {
  const s = Math.sign(x);
  k.use(SATIN).box(0.006, 0.075, 0.034, x, y, z, 0.002);
  k.tube([[x + s * 0.012, y + 0.05, z - 0.01], [x + s * 0.016, y, z - 0.012], [x + s * 0.016, y, z + 0.012], [x + s * 0.012, y + 0.05, z + 0.01]], 0.0035, 5);
  k.use(BLACK).box(0.012, 0.075, 0.022, x + s * 0.012, y - 0.03, z, 0.004);
}
function tailLamp(k: Kit, S: Sinks, x: number, y: number, z: number): void {
  const s = Math.sign(x), slab = (sink: Sink, look: Look, w: number, h: number): void => k.to(sink, look).pillow(w, h, 0.026, 0.011);
  k.sink = S.parts;
  k.at(x, y, z, () => {
    k.use(PLASTIC_DARK).box(0.32, 0.12, 0.04, 0, 0, 0, 0.012);
    k.at(s * 0.105, 0, -0.022, () => slab(S.parts, AMBER, 0.085, 0.096));
    k.at(-s * 0.005, 0, -0.022, () => slab(S.lamp, RED, 0.12, 0.096));
    k.at(-s * 0.112, 0.026, -0.022, () => slab(S.parts, WHITE, 0.08, 0.044));
    k.at(-s * 0.112, -0.026, -0.022, () => slab(S.parts, RED, 0.08, 0.044));
    k.to(S.parts, CHROME);
    for (const e of [-1, 1]) k.cyl(0.006, 0.006, e * 0.151, 0, -0.022, 'z', 8);
  });
}
function wheel(k: Kit, k2: Design): void {
  const H = k2.tyre / 2, r = k2.rim, off = k2.tread === MUD, silver: Look = off ? { color: 0x16181b, rough: 0.36, metal: 0.55, dirt: 0.8 } : { color: 0xb4babe, rough: 0.32, metal: 0.92, dirt: 0.8 };
  // z of the kit is the axle, outside is +x of the trailer
  k.at(0, 0, 0, () => {
    k.use(silver).lathe([[r * 0.8, -H * 0.86], [r + 0.012, -H * 0.86], [r + 0.012, -H * 0.8], [r * 0.93, -H * 0.72], [r * 0.93, -H * 0.72], [r * 0.9, H * 0.3], [r * 0.9, H * 0.3], [r * 0.93, H * 0.66], [r * 0.985, H * 0.74], [r + 0.012, H * 0.8], [r + 0.012, H * 0.86], [r + 0.002, H * 0.88], [r - 0.006, H * 0.85]], 36);
    // Pressed disc with real holes
    const n = off ? 8 : 10, hole = r * (off ? 0.105 : 0.075), at = r * 0.69, circle = (cx: number, cy: number, q: number, seg: number, long = 1): V2[] => Array.from({ length: seg }, (_, i): V2 => { const a = (i / seg) * Math.PI * 2, c = Math.atan2(cy, cx), u = Math.cos(a) * q * long, v = Math.sin(a) * q; return [cx + u * Math.cos(c + Math.PI / 2) + v * Math.cos(c), cy + u * Math.sin(c + Math.PI / 2) + v * Math.sin(c)]; });
    const dish = (u: number, v: number, o: V3): void => { const q = Math.hypot(u, v) / r; o[0] = u; o[1] = v; o[2] = H * (0.36 + 0.24 * smooth(0.28, 0.52, q) - 0.3 * smooth(0.78, 0.94, q)); };
    k.panel(dish, circle(0, 1e-6, r * 0.93, 40), { holes: Array.from({ length: n }, (_, i) => circle(Math.cos((i / n) * Math.PI * 2) * at, Math.sin((i / n) * Math.PI * 2) * at, hole, 12, off ? 1.5 : 1.35)), du: r / 7, dv: r / 7, r: 0.003, depth: 0.012, seg: 1, step: 9, out: [0, 0, 1] });
    // Drum and hub behind and in front of the disc
    k.use(CAST).cyl(r * 0.8, H * 0.7, 0, 0, -H * 0.28, 'z', 24);
    k.use(off ? BLACK : GALV).lathe([[0, H * 0.36 + 0.052], [0.03, H * 0.36 + 0.05], [0.036, H * 0.36 + 0.044], [0.038, H * 0.36], [0.038, H * 0.36], [0.05, H * 0.36 - 0.002]], 18);
    k.use(CHROME);
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + 0.3; k.cyl(0.0105, 0.022, Math.cos(a) * 0.056, Math.sin(a) * 0.056, H * 0.36 + 0.009, 'z', 6); }
    if (off) for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; k.use(SATIN).cyl(0.0065, 0.01, Math.cos(a) * r * 0.985, Math.sin(a) * r * 0.985, H * 0.86, 'z', 6); }
    k.use(RUBBER).cyl(0.005, 0.03, r * 0.84, 0, H * 0.7, 'z', 6);
  }, 0, Math.PI / 2);
}

interface Sinks { paint: Sink; parts: Sink; skin: Sink; lamp: Sink }

function build(kind: TrailerKind, ball: number): Shape {
  const D = DESIGN[kind.id], { long, deck, half, wheel: R, axles, length: L, id } = kind, low = id === 'lowbed', off = id === 'trail', twin = id === 'twin';
  const S: Sinks = { paint: new Sink({ prm: true }), parts: new Sink({ color: true, prm: true }), skin: new Sink({ uv: true, color: true, prm: true }), lamp: new Sink({}) };
  const k = new Kit([S.paint, S.parts, S.skin, S.lamp]), P = S.parts, X = half + D.out, E = L / 2, y0 = deck - 0.028, rail = low ? 0.16 : off ? 0.13 : 0.115, yr = y0 - rail / 2, side = 0.868, F = D.frame;
  const ramp = { paint: new Sink({ prm: true }), parts: new Sink({ color: true, prm: true }), skin: new Sink({ uv: true, color: true, prm: true }) }, q2 = new Kit([ramp.paint, ramp.parts, ramp.skin]);
  k.to(P, F);
  k.push(new THREE.Matrix4().makeTranslation(0, -ball, -long), () => {
    // Frame: rails, cross members, two inner beams
    k.occ = 0.75;
    const crossing = Math.round(L / 0.55);
    for (let i = 1; i < crossing; i++) k.to(P, F).box(1.7, rail * 0.6, 0.04, 0, y0 - rail * 0.3 - 0.004, -E + (i / crossing) * L, 0.006);
    k.sym(() => k.box(0.06, rail, L - 0.1, 0.5, yr - 0.012, 0, 0.008));
    k.occ = 1;
    const railSink = low || off ? S.paint : P;
    k.to(railSink, F).sym(() => channel(k, side, yr, -E, E, rail, 0.05));
    for (const e of [-1, 1]) k.at(0, yr, e * (E - 0.006), () => { k.box(side * 2 - 0.02, rail, 0.012, 0, 0, 0, 0.004); for (const f of [-1, 1]) k.box(side * 2 - 0.02, 0.012, 0.05, 0, f * (rail / 2 - 0.006), -e * 0.02, 0.004); });

    // Deck
    if (low || id === 'single') {
      const n = low ? 8 : 12, w = 1.71 / n;
      for (let i = 0; i < n; i++) {
        const x = (i + 0.5) * w - 0.855, c = SKIN.planks[(i * 3 + 1) % 4], turn = i & 1;
        k.to(P, { color: 0x5b4632, rough: 0.9, metal: 0, dirt: 0.6 }).box(w - 0.006, 0.026, L - 0.03, x, deck - 0.0145, 0, 0.003);
        k.to(S.skin, { ...WOOD, color: [0xffffff, 0xe8e2da, 0xf6efe6, 0xdcd8d2][(i * 5) % 4] }).patch(1, 1, (u, v, o) => { o[0] = x + (u - 0.5) * (w - 0.01); o[1] = deck; o[2] = (v - 0.5) * (L - 0.034) * (turn ? -1 : 1); }, [0, 1, 0], c as [number, number, number, number]);
      }
      if (low) { // Steel where the wheels drive on
        k.to(S.skin, CHEQUER);
        tiles(k, -0.855, 0.855, -E + 0.01, -E + 0.42, deck + 0.004, 0.2, SKIN.chequer);
        k.to(P, SATIN).box(1.71, 0.006, 0.012, 0, deck + 0.002, -E + 0.425, 0.002);
      }
    } else {
      k.to(P, PLASTIC).box(1.72, 0.024, L - 0.02, 0, deck - 0.0145, 0, 0.003);
      k.to(S.skin, off ? CHEQUER : PLY);
      tiles(k, -0.857, 0.857, -E + 0.012, E - 0.012, deck, off ? 0.21 : 0.24, off ? SKIN.chequer : SKIN.ply);
      k.to(P, SATIN);
      if (twin) for (const z of [-0.8, 0, 0.8]) k.box(1.71, 0.003, 0.03, 0, deck + 0.001, z, 0.001);
    }

    // What holds the goods
    const top = 0.3, base = deck + 0.014;
    if (!low) {
      const sides = off ? 1 : 2, sl = (L - 0.14 - (sides - 1) * 0.05) / sides;
      for (const e of [-1, 1]) {
        for (let i = 0; i < sides; i++) board(k, S, sl, top, (e * Math.PI) / 2, e * (side - 0.012), base, (i - (sides - 1) / 2) * (sl + 0.05), F);
        k.to(P);
        for (const z of [-E + 0.035, E - 0.035]) { post(k, e * (side - 0.012), y0, z, top + 0.06); latch(k, e * (side + 0.014), base + top - 0.05, z); }
        if (sides > 1) { post(k, e * (side - 0.012), y0, 0, top + 0.06); latch(k, e * (side + 0.014), base + top - 0.05, 0); }
      }
      board(k, S, side * 2 - 0.12, top, 0, 0, base, E - 0.03, F);
      if (!twin) board(k, S, side * 2 - 0.12, top, Math.PI, 0, base, -E + 0.03, F);
      k.to(P);
      // Cord hooks under the edge
      k.use(BLACK).sym(() => { for (let z = -0.9; z < 1; z += 0.45) k.tube([[side + 0.002, yr + 0.02, z], [side + 0.02, yr + 0.016, z], [side + 0.022, yr - 0.014, z]], 0.0045, 5); });
    }
    if (twin) {
      // Ladder rack at the front, mesh ramp standing up at the tail
      k.use(GALV).sym(() => k.tube([[side - 0.05, base + top, E - 0.03], [side - 0.05, base + 0.92, E - 0.03], [side - 0.13, base + 1.0, E - 0.03], [0, base + 1.0, E - 0.03]], 0.02, 10));
      k.tube([[-side + 0.05, base + 0.62, E - 0.03], [side - 0.05, base + 0.62, E - 0.03]], 0.014, 8);
      for (const x of [-0.42, 0, 0.42]) k.tube([[x, base + top, E - 0.03], [x, base + 1.0, E - 0.03]], 0.012, 8);
      const zr = -E - 0.012, h = 0.92;
      k.at(0, base - 0.02, zr, () => {
        k.use(GALV).sym(() => k.box(0.04, h, 0.03, 0.8, h / 2, 0, 0.006));
        for (const y of [0.02, h * 0.5, h - 0.02]) k.box(1.6, 0.04, 0.03, 0, y, 0, 0.006);
        // Expanded metal
        for (let i = -9; i <= 9; i++) for (const s of [-1, 1]) {
          const x = i * 0.13, clip = (y: number): V3 => [x + s * (y - h / 2) * 0.62, y, s * 0.003];
          let a = 0.03, b = h - 0.03;
          const lim = 0.785, q = (X_: number): number => h / 2 + (s * (X_ - x)) / 0.62, lo = Math.min(q(-lim), q(lim)), hi = Math.max(q(-lim), q(lim));
          a = Math.max(a, lo); b = Math.min(b, hi);
          if (b - a > 0.04) k.tube([clip(a), clip(b)], 0.0048, 4, { cap: false });
        }
        k.use(SATIN);
        for (const e of [-0.62, 0.62]) k.cyl(0.016, 0.12, e, -0.012, 0, 'x', 10);
      });
      k.use(BLACK).sym(() => k.tube([[0.8, base + 0.8, zr], [side - 0.012, base + top + 0.04, -E + 0.2]], 0.009, 7));
    }
    if (off) {
      // Tubular rail all round, on bent uprights
      const y = base + top + 0.17, x = side - 0.02;
      k.use(BLACK).tube([[x, y, E - 0.2], [x, y, -E + 0.2], [x - 0.12, y, -E + 0.04], [-x + 0.12, y, -E + 0.04], [-x, y, -E + 0.2], [-x, y, E - 0.2], [-x + 0.12, y, E - 0.04], [x - 0.12, y, E - 0.04]], 0.019, 10, { closed: true });
      for (const e of [-1, 1]) for (const z of [-E + 0.24, -0.5, 0.5, E - 0.24]) k.tube([[e * x, base + top, z], [e * x, y, z]], 0.014, 8);
      for (const z of [-E + 0.04, E - 0.04]) for (const v of [-0.4, 0.4]) k.tube([[v, base + top, z], [v, y, z]], 0.014, 8);
      // Stone guards on the corners, stands under them
      k.to(S.skin, CHEQUER);
      for (const e of [-1, 1]) for (const z of [-E + 0.17, E - 0.17]) k.at(e * (side + 0.0175), base + 0.012, z, () => tiles(k, 0, 0.2, -0.1, 0.1, 0, 0.2, SKIN.chequer), 0, 0, e * -Math.PI / 2);
      k.to(P, SATIN).sym(() => { for (const z of [-E + 0.12]) { k.box(0.05, 0.05, 0.34, 0.74, y0 - rail - 0.03, z + 0.12, 0.007); k.box(0.12, 0.09, 0.012, 0.74, y0 - rail - 0.035, z - 0.055, 0.005); } });
    }
    if (low) {
      // Front wall with lattice, stake pockets, lashing rings
      const h = 0.27;
      k.to(S.paint).box(side * 2, 0.05, 0.06, 0, deck + h, E - 0.03, 0.012);
      k.sym(() => k.box(0.06, h, 0.06, side - 0.03, deck + h / 2, E - 0.03, 0.012));
      for (const x of [-0.42, 0, 0.42]) k.box(0.045, h, 0.04, x, deck + h / 2, E - 0.03, 0.008);
      k.box(side * 2, 0.16, 0.03, 0, deck + 0.08, E - 0.03, 0.008);
      for (const e of [-1, 1]) for (let i = 0; i < 6; i++) {
        const z = -E + 0.35 + (i * (L - 0.7)) / 5;
        k.to(P, BLACK).box(0.03, 0.1, 0.11, e * (side + 0.014), yr + 0.02, z, 0.006);
        k.use(SATIN); ring(k, e * (side + 0.034), yr - 0.03, z, 0.036, 0.0075, 0.25 * e, Math.PI / 2);
      }
      // Ramps folded up at the tail: two rails, rungs, spring, hinge
      for (const e of [-1, 1]) q2.at(e * 0.64, 0, 0, () => {
        const H = 0.98, k = q2;
        k.to(ramp.paint); for (const s of [-1, 1]) k.box(0.035, H, 0.07, s * 0.215, H / 2, 0, 0.007);
        k.to(ramp.skin, PICTURE); sign(k, 0, 0.61, -0.08, 0.4, 0.13, Math.PI, SKIN.chevron);
        k.to(ramp.parts, SATIN); for (let i = 0; i < 10; i++) k.box(0.4, 0.016, 0.055, 0, 0.06 + i * 0.096, 0, 0.004, 0.5);
        k.use(CAST).cyl(0.02, 0.52, 0, -0.005, 0.005, 'x', 12);
        k.use(BLACK); for (const s of [-1, 1]) k.tube(Array.from({ length: 41 }, (_, i): V3 => [s * 0.13 + i * 0.0025 * s, -0.005 + Math.cos(i * 1.2) * 0.03, 0.005 + Math.sin(i * 1.2) * 0.03]), 0.0045, 4);
      }, 0.06);
      // Hydraulics for the ramps, box for chains
      k.sink = P;
      k.at(0, yr - 0.03, -E + 0.35, () => { k.use(CAST).cyl(0.032, 0.42, -0.2, 0, 0, 'x', 14); k.use(CHROME).cyl(0.016, 0.36, 0.18, 0, 0, 'x', 12); });
    }

    // Wheels: guards, springs, axle, hubs
    const zF = Math.max(...axles), zB = Math.min(...axles), gw = D.tyre + 0.075, gr = R + (off ? 0.1 : 0.06);
    for (const e of [-1, 1]) {
      const plain = twin || id === 'single';
      if (plain) { // black plastic guards like on every trailer of this size
        k.use(PLASTIC);
        const b = new Sink({});
        guard(k, b, P, P, e * X, gw, R, gr, zF, zB, 0.12, PLASTIC);
        merge(P, b);
      } else guard(k, S.paint, P, P, e * X, gw, R, gr, zF, zB, 0.16, BLACK);
      k.to(P, F);
      for (const z of [zF + gr * 0.62, zB - gr * 0.62]) beam(k, [e * (side - 0.03), yr, z], [e * (X - gw * 0.25), Math.min(yr + 0.03, R + gr * 0.72), z], 0.035, 0.035);
      if (off || low) for (let z = zB; z <= zF + 0.01; z += 0.25) k.use(SATIN).cyl(0.009, 0.006, e * (X - gw * 0.3), R + gr + 0.012, z, 'y', 6);
    }
    k.occ = 0.7;
    for (const z of axles) {
      const y = R;
      k.to(P, F === GALV ? GALV : CAST).box(X * 2 - D.tyre, 0.06, 0.06, 0, y, z, 0.01);
      k.sym(() => {
        k.use(CAST).cyl(0.045, 0.1, X - D.tyre * 0.5 - 0.02, y, z, 'x', 14);
        const xs = 0.7, up = y0 - rail - 0.005, span = axles.length > 1 ? Math.min(0.32, Math.abs(axles[0] - axles[1]) * 0.44) : 0.42;
        k.use(CAST);
        for (let i = 0; i < 4; i++) { const l = span * (1 - i * 0.2); k.tube([[xs, up - 0.02 - i * 0.013, z - l], [xs, y + 0.075 - i * 0.013, z], [xs, up - 0.02 - i * 0.013, z + l]].map((p, j): V3 => (j === 1 ? [p[0], Math.min(p[1], up - 0.05 - i * 0.013), p[2]] : [p[0], p[1] - (i ? (1 - l / span) * 0.05 : 0), p[2]])), 0.006, 6, { smooth: 8, sy: 4.4 }); }
        k.use(GALV).box(0.075, 0.018, 0.11, xs, y + 0.045, z, 0.004);
        for (const s of [-1, 1]) { k.use(SATIN).tube([[xs - 0.034, y - 0.05, z + s * 0.036], [xs - 0.034, y + 0.08, z + s * 0.036], [xs + 0.034, y + 0.08, z + s * 0.036], [xs + 0.034, y - 0.05, z + s * 0.036]], 0.006, 5); k.use(CAST).box(0.06, 0.07, 0.03, xs, up - 0.005, z + s * span, 0.006); }
        if (off) { k.use({ color: 0xc8371b, rough: 0.3, metal: 0.4, dirt: 0.4 }).tube([[0.6, y + 0.02, z - 0.1], [0.62, up + 0.02, z - 0.2]], 0.026, 12); k.use(CHROME).tube([[0.592, y - 0.04, z - 0.075], [0.6, y + 0.03, z - 0.105]], 0.012, 8); }
      });
    }
    k.occ = 1;

    // Drawbar
    const nose = long - 0.3, yb = 0.5, from = E - 0.35;
    const barSink = low || off ? S.paint : P;
    k.to(barSink, F).sym(() => beam(k, [0.5, yr - 0.03, from], [0.055, yb - 0.01, nose], low ? 0.08 : 0.06, low ? 0.12 : 0.09, 0.012));
    k.box(0.3, 0.07, 0.05, 0, yb - 0.015, nose - 0.32, 0.008);
    k.to(P, F).box(0.17, 0.012, 0.42, 0, yb + 0.045, nose - 0.02, 0.004);
    coupling(k, nose, yb, long, kind.brakes);
    // Safety chains with hooks, plug lead
    k.use(SATIN).sym(() => chain(k, [0.07, yb - 0.04, nose - 0.02], [0.13, yb + 0.03, long + 0.1], 0.12, 13));
    k.use(RUBBER).tube([[-0.06, yb + 0.05, nose - 0.4], [-0.07, yb + 0.09, nose], ...Array.from({ length: 36 }, (_, i): V3 => [-0.09 + Math.cos(i * 1.05) * 0.017, yb + 0.1 - Math.sin((i / 35) * Math.PI) * 0.05 + Math.sin(i * 1.05) * 0.017, nose + 0.05 + i * 0.0075]), [-0.13, yb + 0.05, long + 0.1]], 0.0052, 5);
    // Jockey wheel
    const jx = 0.13 + (low ? 0.04 : 0), jz = nose - 0.42;
    k.use(GALV).box(0.1, 0.07, 0.07, jx - 0.03, yb + 0.02, jz, 0.01);
    k.cyl(0.03, 0.44, jx, yb + 0.12, jz, 'y', 16);
    k.use(CHROME).cyl(0.022, 0.2, jx, yb - 0.15, jz, 'y', 14);
    k.use(GALV); for (const s of [-1, 1]) k.box(0.006, 0.13, 0.05, jx + s * 0.036, yb - 0.26, jz - 0.01, 0.002);
    k.box(0.078, 0.008, 0.05, jx, yb - 0.2, jz - 0.005, 0.002);
    k.use(RUBBER).at(jx, yb - 0.29, jz - 0.015, () => k.lathe([[0.05, 0.028], [0.078, 0.026], [0.086, 0.016], [0.088, 0], [0.086, -0.016], [0.078, -0.026], [0.05, -0.028]], 20), 0, Math.PI / 2);
    k.use(SATIN).at(jx, yb - 0.29, jz - 0.015, () => k.lathe([[0, 0.03], [0.052, 0.03], [0.052, -0.03], [0, -0.03]], 16), 0, Math.PI / 2);
    k.use(BLACK).tube([[jx, yb + 0.33, jz], [jx, yb + 0.37, jz], [jx, yb + 0.37, jz - 0.12], [jx, yb + 0.44, jz - 0.12]], 0.008, 7);
    k.use(PLASTIC).cyl(0.014, 0.07, jx, yb + 0.44, jz - 0.12, 'y', 10);
    k.use(BLACK).tube([[jx - 0.06, yb + 0.03, jz + 0.04], [jx - 0.14, yb + 0.1, jz + 0.06]], 0.007, 6);

    // Lamps, reflectors, plate
    const zt = -E - (low ? 0.03 : 0.024), yl = yr - (low ? 0.01 : 0.035);
    k.to(P, low ? BLACK : F).box(side * 2 - 0.02, 0.11, 0.02, 0, yl - 0.02, -E - 0.006, 0.006);
    for (const e of [-1, 1]) {
      tailLamp(k, S, e * 0.665, yl - 0.02, zt - 0.008);
      k.to(P, RED).at(e * 0.41, yl - 0.02, zt, () => k.cyl(0.062, 0.012, 0, 0, 0, 'z', 3), 0, 0, Math.PI / 2);
      // Side markers and the white ones on rubber arms at the front
      for (const z of low ? [-1.88, 1.88] : off ? [-1.09, 1.09] : [-1.04, 1.04]) { k.use(PLASTIC_DARK).box(0.012, 0.045, 0.1, e * (side + 0.006), yr, z, 0.004); k.use(AMBER).box(0.012, 0.032, 0.084, e * (side + 0.013), yr, z, 0.005); }
      k.use(RUBBER).tube([[e * (side - 0.01), yr - 0.02, E - 0.05], [e * (side + 0.07), yr - 0.01, E - 0.05]], 0.012, 7);
      k.use(WHITE).at(e * (side + 0.085), yr - 0.01, E - 0.045, () => k.pillow(0.036, 0.06, 0.03, 0.012));
      k.to(S.lamp).at(e * (side + 0.085), yr - 0.01, E - 0.068, () => k.pillow(0.034, 0.056, 0.02, 0.009));
      // Red and white tape along the rail
      k.to(S.skin, PICTURE); for (const z of [-1.36, 1.36]) sign(k, e * (side + 0.0025), yr - rail * 0.2, z, 0.38, 0.046, (e * Math.PI) / 2, SKIN.tape);
      k.sink = P;
    }
    k.to(P, PLASTIC_DARK).box(0.5, 0.115, 0.012, 0, yl - 0.02, zt, 0.004);
    k.use(REFLECTOR); for (const e of [-0.1, 0.1]) k.at(e, yl + 0.048, zt - 0.012, () => k.pillow(0.07, 0.022, 0.03, 0.008));
    k.to(S.skin, PICTURE);
    sign(k, 0, yl - 0.022, zt - 0.0075, 0.47, 0.104, Math.PI, SKIN.plate);
    const nr = ['single', 'twin', 'trail', 'lowbed'].indexOf(id);
    if (low) {
      for (const e of [-1, 1]) sign(k, e * (side + 0.003), yr + 0.035, 0.0, 0.42, 0.07, (e * Math.PI) / 2, SKIN.dealer);
      sign(k, 0.63, deck + 0.085, E - 0.0135, 0.36, 0.066, 0, SKIN.kg[nr]);
    } else {
      for (const e of [-1, 1]) { sign(k, e * (side + 0.0045), base + top * 0.5, off ? 0.9 : L * 0.25, 0.52, 0.054, (e * Math.PI) / 2, SKIN.dealer); sign(k, e * (side + 0.0045), base + top * 0.5, off ? -1.0 : -L * 0.25, 0.26, 0.05, (e * Math.PI) / 2, SKIN.kg[nr]); }
      if (!twin) sign(k, 0, base + top * 0.5, -E + 0.0135, 0.62, 0.056, Math.PI, SKIN.dealer);
    }
    sign(k, 0.5, yr, E + 0.002, 0.11, 0.075, 0, SKIN.type);

    if (off || low) {
      // Tool box of chequer plate on the drawbar
      const z = E + (off ? 0.72 : 0.42), w = off ? 0.62 : 0.8, h = 0.26, l = 0.34, y = yb + 0.06;
      k.to(P, { color: 0xb9bec2, rough: 0.4, metal: 0.9, dirt: 0.7 }).box(w, h, l, 0, y + h / 2, z, 0.012);
      k.box(w + 0.02, 0.035, l + 0.02, 0, y + h + 0.012, z, 0.01);
      k.to(S.skin, CHEQUER); tiles(k, -w / 2 + 0.008, w / 2 - 0.008, z - l / 2 + 0.008, z + l / 2 - 0.008, y + h + 0.0305, 0.2, SKIN.chequer);
      k.at(0, y + h / 2 - 0.004, z + l / 2 + 0.001, () => tiles(k, -w / 2 + 0.014, w / 2 - 0.014, -h / 2 + 0.02, h / 2 - 0.02, 0, 0.2, SKIN.chequer), Math.PI / 2);
      k.to(P, BLACK); for (const e of [-0.3, 0.3]) { k.box(0.05, 0.07, 0.014, e * w, y + h - 0.02, z + l / 2 + 0.008, 0.005); }
      k.use(CHROME); for (const e of [-0.3, 0.3]) k.cyl(0.009, 0.01, e * w, y + h - 0.03, z + l / 2 + 0.018, 'z', 10);
    }
    if (off) for (const e of [-1, 1]) {
      // Fuel cans beside the spare wheel
      const x = e * 0.66, z = E + 0.1, y = deck + 0.02;
      k.to(P, BLACK).box(0.38, 0.025, 0.21, x, y - 0.012, z, 0.006); k.box(0.38, 0.03, 0.012, x, y + 0.2, z + 0.1, 0.004);
      const can: Look = { color: 0x35402a, rough: 0.42, metal: 0.25, dirt: 0.6 };
      k.use(can).at(x, y + 0.23, z, () => {
        k.pillow(0.33, 0.45, 0.16, 0.035);
        for (const s of [-1, 1]) for (const f of [-1, 1]) beam(k, [-0.11 * f, -0.15, s * 0.082], [0.11 * f, 0.15, s * 0.082], 0.022, 0.008, 0.003);
        for (const s of [-0.04, 0, 0.04]) k.tube([[-0.07, 0.215, s], [-0.06, 0.25, s], [0.06, 0.25, s], [0.07, 0.215, s]], 0.008, 6);
        k.use(BLACK).at(0.12, 0.22, 0, () => k.cyl(0.025, 0.05, 0, 0.01, 0, 'y', 12), 0, 0, -0.5);
      });
    }
    if (off) { k.to(P, BLACK).box(0.1, 0.36, 0.06, 0, deck + 0.24, E + 0.02, 0.008); k.use(CAST).cyl(0.02, 0.2, 0, deck + 0.36, E + 0.12, 'z', 10); }
    if (low) { // Hand winch on the front wall
      k.to(P, CAST).box(0.2, 0.012, 0.18, 0, yb + 0.06, E + 0.72, 0.004); for (const e of [-1, 1]) k.box(0.008, 0.13, 0.15, e * 0.075, yb + 0.12, E + 0.72, 0.003);
      k.use({ color: 0xc9b13a, rough: 0.7, metal: 0, dirt: 0.4 }).cyl(0.045, 0.12, 0, yb + 0.13, E + 0.72, 'x', 16);
      k.use(SATIN).tube([[0.08, yb + 0.13, E + 0.72], [0.12, yb + 0.13, E + 0.72], [0.13, yb + 0.27, E + 0.66]], 0.008, 7); k.use(PLASTIC).cyl(0.013, 0.08, 0.17, yb + 0.27, E + 0.66, 'x', 10);
    }
  });

  const w = new Sink({ color: true, prm: true }), q = new Kit([w]);
  q.to(w);
  wheel(q, D);
  const skin = tyreSkin(D.tread, R, D.size, true), rubber = new THREE.MeshStandardMaterial({ ...skin, vertexColors: true, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.92, metalness: 0 });
  rubber.userData.shared = true;
  // The spare of the off-road trailer hangs on its front wall
  const still = off ? [new THREE.Matrix4().compose(new THREE.Vector3(0, deck + 0.36 - ball, E + 0.2 - long), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -Math.PI / 2, 0)), new THREE.Vector3(1, 1, 1))] : [];
  return { paint: S.paint.toGeometry(), parts: S.parts.toGeometry(), skin: S.skin.toGeometry(), lamp: S.lamp.toGeometry(), tyre: tyreGeometry(D.tread, R, D.tyre, D.rim, false), rim: w.toGeometry(), rubber, still, ramps: low ? [ramp.paint.toGeometry(), ramp.parts.toGeometry(), ramp.skin.toGeometry()] : [] };
}

/** Puts one store behind another, for parts that are written as paint but wear plastic */
function merge(to: Sink, from: Sink): void {
  const n = to.count;
  for (const key of ['pos', 'nor', 'uv', 'col', 'prm', 'bone'] as const) for (const v of from[key]) to[key].push(v);
  for (const i of from.idx) to.idx.push(i + n);
}

/** Ball head, with the overrun brake behind it on trailers that brake */
function coupling(k: Kit, nose: number, y: number, long: number, brakes: boolean): void {
  const l = long - nose, housing: Look = { color: 0x1b1d20, rough: 0.42, metal: 0.5, dirt: 0.6 };
  if (brakes) {
    k.use(CAST).box(0.12, 0.1, 0.24, 0, y + 0.05, nose + 0.0, 0.014);
    // Rubber bellows
    k.use(RUBBER).at(0, y + 0.055, nose + 0.115, () => k.lathe(Array.from({ length: 13 }, (_, i): V2 => [i & 1 ? 0.036 : 0.048, 0.1 - i * 0.0083]), 16));
    // Hand brake
    k.use(BLACK).tube([[-0.05, y + 0.08, nose - 0.02], [-0.05, y + 0.2, nose - 0.08], [-0.05, y + 0.36, nose - 0.13]], 0.012, 8);
    k.use({ color: 0xa51510, rough: 0.5, metal: 0 }).tube([[-0.05, y + 0.32, nose - 0.118], [-0.05, y + 0.44, nose - 0.155]], 0.017, 10);
    k.use(CAST).box(0.014, 0.1, 0.13, -0.05, y + 0.1, nose - 0.03, 0.004);
  } else k.use(GALV).box(0.075, 0.07, l * 0.75, 0, y + 0.04, nose + l * 0.3, 0.01);
  k.use(housing).at(0, y + 0.045, long - 0.055, () => k.pillow(0.1, 0.085, 0.2, 0.034, 2, (p) => { const t = smooth(-0.1, 0.1, p[2]); p[0] *= 0.72 + 0.36 * t; p[1] *= 0.8 + 0.25 * t; }));
  k.at(0, y + 0.018, long, () => k.lathe([[0.024, 0.045], [0.05, 0.04], [0.054, 0.01], [0.054, -0.022], [0.05, -0.028], [0.034, -0.028]], 20), -Math.PI / 2);
  k.use(CHROME).at(0, y, long, () => k.lathe([[0, 0.026], [0.015, 0.021], [0.024, 0.008], [0.024, -0.006], [0.015, -0.022], [0.012, -0.03]], 14), -Math.PI / 2);
  // Grip
  k.use(housing).tube([[0, y + 0.085, long - 0.03], [0, y + 0.14, long - 0.06], [0, y + 0.145, long - 0.15], [0, y + 0.1, long - 0.17]], 0.012, 8, { smooth: 12 });
  k.use({ color: 0x1f9a3c, rough: 0.4, metal: 0 }).cyl(0.006, 0.008, 0.045, y + 0.07, long - 0.09, 'x', 8);
}

/** Sets of materials that no trailer wears right now: kept, because making a new one can cost a frame */
const wardrobe = new Map<TrailerId, TrailerMaterials[]>();
let shade: { map: THREE.Texture; flat: THREE.BufferGeometry } | null = null;
const UNIT = new THREE.Vector3(1, 1, 1), MUDDY = new THREE.Color(3.4, 2.5, 1.7), CLEAN = new THREE.Color(1, 1, 1);

/** One trailer to look at. Origin: the ball on the truck, `ball` over the ground; the middle of the axles is `kind.long` behind it. */
export class TrailerModel {
  readonly root = new THREE.Group();
  private readonly mats: TrailerMaterials;
  private readonly wheels: THREE.InstancedMesh[];
  private readonly rubber: THREE.MeshStandardMaterial;
  /** Soft dark ground below it and, denser, under each tyre */
  private readonly under: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly e = new THREE.Euler();
  constructor(private readonly kind: TrailerKind, private readonly ball: number) {
    let s = shapes.get(kind.id);
    if (!s) shapes.set(kind.id, (s = build(kind, ball)));
    const T = trailerSkin(), z = -kind.long;
    this.mats = wardrobe.get(kind.id)?.pop() ?? createTrailerMaterials(DESIGN[kind.id].paint, T.map, T.normalMap, kind.deck - 0.16 - ball, z + Math.max(...kind.axles), z + Math.min(...kind.axles));
    this.rubber = s.rubber.clone();
    const add = (g: THREE.BufferGeometry, m: THREE.Material, cast: boolean): void => { const o = new THREE.Mesh(g, m); o.castShadow = cast; o.receiveShadow = true; this.root.add(o); };
    add(s.paint, this.mats.paint, true); add(s.parts, this.mats.parts, true); add(s.skin, this.mats.skin, false); add(s.lamp, this.mats.lamp, false);
    if (s.ramps.length) {
      const g = (this.flaps = new THREE.Group()), M = [this.mats.paint, this.mats.parts, this.mats.skin];
      s.ramps.forEach((r, i) => { const o = new THREE.Mesh(r, M[i]); o.castShadow = i < 2; o.receiveShadow = true; g.add(o); });
      g.position.set(0, kind.deck + 0.01 - ball, z - kind.length / 2 - 0.035);
      this.root.add(g);
      this.ramps(0, 1);
    }
    const n = kind.axles.length * 2 + s.still.length;
    this.wheels = [new THREE.InstancedMesh(s.tyre, this.rubber, n), new THREE.InstancedMesh(s.rim, this.mats.rim, n)];
    this.wheels[0].castShadow = true;
    for (const w of this.wheels) { w.receiveShadow = true; s.still.forEach((m, i) => w.setMatrixAt(n - 1 - i, m)); this.root.add(w); }
    shade ??= { map: createContactShadowTexture(), flat: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2) };
    this.under = new THREE.InstancedMesh(shade.flat, new THREE.MeshBasicMaterial({ map: shade.map, transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), kind.axles.length * 2 + 1);
    const still = new THREE.Quaternion(), D = DESIGN[kind.id];
    this.under.setMatrixAt(0, this.m.compose(this.p.set(0, 0.03 - ball, z), still, new THREE.Vector3(2.7, 1, kind.length + 0.7)));
    kind.axles.forEach((a, i) => [1, -1].forEach((s, j) => this.under.setMatrixAt(1 + i * 2 + j, this.m.compose(this.p.set(s * (kind.half + D.out), 0.035 - ball, z + a), still, new THREE.Vector3(D.tyre * 2.4, 1, kind.wheel * 2)))));
    this.root.add(this.under);
    this.turn(0);
    for (const w of this.wheels) w.computeBoundingSphere();
    this.mud(0);
    this.brake(false);
  }
  private flaps: THREE.Group | null = null;
  /** 0 = up, 1 = down on the ground, 2 = pushed in under the deck, because the tail of a truck hangs over them */
  private flap = -1;
  ramps(to: 0 | 1 | 2, k: number): void {
    const g = this.flaps;
    if (!g || Math.abs(this.flap - to) < 1e-3) return;
    this.flap += (to - this.flap) * k;
    if (Math.abs(this.flap - to) < 0.01) this.flap = to;
    const f = this.flap, down = Math.min(1, f), away = Math.max(0, f - 1), y = this.kind.deck + 0.01 - this.ball, z = -this.kind.long - this.kind.length / 2 - 0.035;
    g.rotation.x = -0.06 - down * 2.07 + away * 0.56;
    g.position.set(0, y - away * 0.13, z + away * 1.05);
  }
  /** Wheels turned by this angle */
  turn(a: number): void {
    const { kind, m, q, p, e } = this, X = kind.half + DESIGN[kind.id].out;
    let i = 0;
    for (const z of kind.axles) for (const s of [1, -1]) {
      // XYZ: first turned to its side of the trailer, then rolled
      m.compose(p.set(s * X, kind.wheel - this.ball, z - kind.long), q.setFromEuler(e.set(a, s > 0 ? 0 : Math.PI, 0)), UNIT);
      for (const w of this.wheels) w.setMatrixAt(i, m);
      i++;
    }
    for (const w of this.wheels) w.instanceMatrix.needsUpdate = true;
  }
  /** 0 = clean … 1 */
  mud(v: number): void { this.mats.uniforms.uMud.value = v; this.rubber.color.lerpColors(CLEAN, MUDDY, Math.min(1, v * 1.2)); }
  /** Off the ground there is nothing to darken */
  lift(up: boolean): void { this.under.visible = !up; }
  brake(on: boolean): void { this.mats.lamp.emissiveIntensity = on ? 2.4 : 0.4; }
  dispose(): void {
    for (const w of [...this.wheels, this.under]) w.dispose();
    (this.under.material as THREE.Material).dispose();
    this.rubber.dispose();
    const l = wardrobe.get(this.kind.id) ?? [];
    l.push(this.mats);
    wardrobe.set(this.kind.id, l);
  }
}
