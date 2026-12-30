import * as THREE from 'three';
import { weatherSurface } from '../render/atmosphere';
import { hash } from './trailCourse';

/**
 * Buildings and props outside the towns. Everything is made of a few primitives that carry a surface (a layer of one
 * array texture), a colour, their height above the ground for the dirt, and a gloss. So a whole village is one mesh with
 * one material. Small parts (ropes, rafters, gutters, handles) lie at the end of the index and are drawn from nearby only.
 */

/** Order must match LAYERS in scripts/bakeBuildTextures.py */
const LAYERS = ['plain', 'wood', 'boards', 'bark', 'end', 'plaster', 'stone', 'tile', 'shingle', 'sheet', 'cloth', 'concrete', 'clay', 'glass', 'snow', 'paint', 'straw', 'rock', 'gravel'] as const;
export type Surf = (typeof LAYERS)[number];
/** Metres one picture covers, depth of its relief (m), gloss (1 = dull) */
const OF: Record<Surf, [number, number, number]> = {
  plain: [2, 0.002, 0.6], wood: [1.5, 0.007, 0.86], boards: [1.6, 0.014, 0.85], bark: [1.1, 0.03, 0.95], end: [1, 0.006, 0.9], plaster: [3, 0.012, 0.92], stone: [2, 0.05, 0.9], tile: [2, 0.07, 0.82], shingle: [2, 0.035, 0.9],
  sheet: [2, 0.04, 0.45], cloth: [1.7, 0.012, 0.88], concrete: [2.6, 0.005, 0.9], clay: [2.6, 0.03, 0.95], glass: [1, 0, 0.07], snow: [2.6, 0.05, 0.8], paint: [1.8, 0.004, 0.5], straw: [1, 0.03, 0.97], rock: [2.4, 0.09, 0.9], gravel: [1.5, 0.05, 0.96]
};
/** These run along the piece; the others stand upright */
const GRAINED = new Set<Surf>(['wood', 'boards', 'bark', 'straw']);

// --- texture and material -------------------------------------------------------------------------------------------------

const atlas = new THREE.DataArrayTexture(new Uint8Array(LAYERS.length * 4).fill(149), 1, 1, LAYERS.length);
atlas.format = THREE.RGBAFormat;
atlas.colorSpace = THREE.SRGBColorSpace;
atlas.needsUpdate = true;

/** Until it has arrived the surfaces are plain. Nobody has to wait for it. */
export async function loadBuildTextures(): Promise<void> {
  const strip = async (n: string): Promise<ImageBitmap> => {
    const r = await fetch(`/textures/build_${n}.webp`);
    if (!r.ok) throw new Error(`${n}: HTTP ${r.status}`);
    return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none' });
  };
  const [color, height] = await Promise.all([strip('albedo'), strip('height')]), src = color.width, N = LAYERS.length;
  const size = window.matchMedia('(pointer: coarse)').matches ? src / 2 : src, step = size * size * 4, data = new Uint8Array(step * N), g = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true })!;
  // The top of a picture is the top of the wall
  g.setTransform(1, 0, 0, -1, 0, size);
  for (let k = 0; k < N; k++) {
    g.drawImage(color, 0, k * src, src, src, 0, 0, size, size);
    data.set(g.getImageData(0, 0, size, size).data, k * step);
    g.drawImage(height, 0, k * src, src, src, 0, 0, size, size);
    const h = g.getImageData(0, 0, size, size).data;
    for (let i = 0, o = k * step + 3; i < step; i += 4, o += 4) data[o] = h[i];
  }
  color.close();
  height.close();
  atlas.dispose();
  atlas.image = { data, width: size, height: size, depth: N };
  atlas.wrapS = atlas.wrapT = THREE.RepeatWrapping;
  atlas.magFilter = THREE.LinearFilter;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  atlas.generateMipmaps = true;
  atlas.anisotropy = 4;
  atlas.needsUpdate = true;
}

const clock = { value: 0 };
/** `mud`: colour of what splashes up from the ground, how much of it, and how high (m) */
export function buildMaterial(mud = 0x4b3d2c, much = 0.62, high = 0.85): THREE.MeshStandardMaterial {
  const m = weatherSurface(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 })), soil = { value: new THREE.Color(mud) }, dirt = { value: new THREE.Vector2(much, high) };
  m.customProgramCacheKey = () => 'build-kit';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uBuild: { value: atlas }, uSoil: soil, uDirt: dirt, uClock: clock });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aSurf; attribute vec4 aTint; varying vec4 vSurf; varying vec3 vTint; varying vec2 vBuv; uniform float uClock;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vBuv = uv; vTint = aTint.rgb * aTint.rgb; vSurf = aSurf * vec4(255.0, 12.75, 1.0, 0.1);
        // Flags: both faces swing to the same side
        if (aTint.a > 0.0) transformed += normal * (normal.x * 0.62 + normal.z * 0.78 < 0.0 ? -1.0 : 1.0) * sin(uClock * 3.4 - aTint.a * 6.0 + dot(position.xz, vec2(0.7, 0.4))) * aTint.a * 0.13;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform mediump sampler2DArray uBuild; uniform vec3 uSoil; uniform vec2 uDirt; varying vec4 vSurf; varying vec3 vTint; varying vec2 vBuv;')
      .replace('#include <color_fragment>', `
        float bL = floor(vSurf.x + 0.5); vec4 bT = texture(uBuild, vec3(vBuv, bL));
        diffuseColor.rgb = vTint * bT.rgb * 3.3333;
        diffuseColor.rgb = mix(diffuseColor.rgb, uSoil * (0.55 + 0.9 * bT.a), uDirt.x * (1.0 - smoothstep(0.0, uDirt.y, vSurf.y + (bT.a - 0.4) * 0.45)));`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurf.z;')
      .replace('#include <normal_fragment_maps>', `{
        vec2 bx = dFdx(vBuv), by = dFdy(vBuv);
        vec2 bh = (vec2(texture(uBuild, vec3(vBuv + bx, bL)).a, texture(uBuild, vec3(vBuv + by, bL)).a) - bT.a) * vSurf.w;
        vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), r1 = cross(py, normal), r2 = cross(normal, px); float det = dot(px, r1);
        normal = normalize(abs(det) * normal - sign(det) * (bh.x * r1 + bh.y * r2));
      }`);
  };
  return m;
}

// --- shapes ---------------------------------------------------------------------------------------------------------------

export type P3 = [number, number, number];
interface Store { pos: number[]; nrm: number[]; uv: number[]; surf: number[]; tint: number[]; idx: number[] }
const store = (): Store => ({ pos: [], nrm: [], uv: [], surf: [], tint: [], idx: [] });
export interface BoxLook { /** Axis the grain runs along; the longest one if left out */ grain?: 'x' | 'y' | 'z'; /** Brightness at the bottom and at the top */ shade?: [number, number]; yaw?: number; pitch?: number; roll?: number; /** Leave out the face that nobody sees */ open?: 'bottom' }
const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: P3): P3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const UP = new THREE.Vector3(0, 1, 0), ONE = new THREE.Vector3(1, 1, 1);

/** One thing, built around its own origin on the ground, front to +z */
export class Build {
  private readonly parts = [store(), store()];
  private S = this.parts[0];
  private M = new THREE.Matrix4();
  private surf: Surf = 'plain';
  private rough = 0.6;
  private rgb: P3 = [1, 1, 1];
  private k = 1;
  private swing = 0;
  private piece = 0;
  constructor(readonly seed = 1) {}

  use(surf: Surf, hex: number | THREE.Color, rough = OF[surf][2]): this {
    const c = typeof hex === 'number' ? new THREE.Color(hex) : hex;
    this.surf = surf; this.rough = rough; this.rgb = [c.r, c.g, c.b]; this.k = 1;
    return this;
  }
  /** The next pieces in a lighter or darker shade of the same colour */
  tone(k: number): this { this.k = k; return this; }
  rnd(n: number): number { return hash(this.seed * 13 + 7, n); }
  /** Seen from nearby only */
  fine(draw: () => void): this { const s = this.S; this.S = this.parts[1]; draw(); this.S = s; return this; }
  /** Draws in a frame that is moved and turned */
  at(x: number, y: number, z: number, yaw: number, draw: () => void, pitch = 0, roll = 0): this {
    const old = this.M;
    this.M = old.clone().multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ')).setPosition(x, y, z));
    draw();
    this.M = old;
    return this;
  }

  private vert(p: P3, n: P3, u: number, v: number, shade = 1, layer = LAYERS.indexOf(this.surf)): number {
    const s = this.S, e = this.M.elements, i = s.pos.length / 3, y = e[1] * p[0] + e[5] * p[1] + e[9] * p[2] + e[13], b = (x: number): number => Math.max(0, Math.min(255, Math.round(x * 255)));
    s.pos.push(e[0] * p[0] + e[4] * p[1] + e[8] * p[2] + e[12], y, e[2] * p[0] + e[6] * p[1] + e[10] * p[2] + e[14]);
    s.nrm.push(e[0] * n[0] + e[4] * n[1] + e[8] * n[2], e[1] * n[0] + e[5] * n[1] + e[9] * n[2], e[2] * n[0] + e[6] * n[1] + e[10] * n[2]);
    s.uv.push(u, v);
    s.surf.push(layer, b(y / 12.75), b(this.rough), b(OF[this.surf][1] * 10));
    const k = this.k * shade;
    s.tint.push(b(Math.sqrt(this.rgb[0] * k)), b(Math.sqrt(this.rgb[1] * k)), b(Math.sqrt(this.rgb[2] * k)), b(this.swing));
    return i;
  }
  /** Shift of the picture, so that neighbouring pieces do not look alike */
  private shift(): [number, number] { const n = this.piece++; return [this.rnd(n * 2 + 101), GRAINED.has(this.surf) && this.surf !== 'boards' ? this.rnd(n * 2 + 102) : 0]; }

  /** Flat face with corners counter-clockwise as seen from outside, texture coordinates in metres */
  face(c: P3[], uv: Array<[number, number]>, shade: number[] = [], n = unit(cross(sub(c[1], c[0]), sub(c[2], c[0])))): this {
    const z = OF[this.surf][0], at = c.map((p, i) => this.vert(p, n, uv[i][0] / z, uv[i][1] / z, shade[i] ?? 1));
    for (let i = 2; i < c.length; i++) this.S.idx.push(at[0], at[i - 1], at[i]);
    return this;
  }

  /** `y` is its bottom */
  box(w: number, h: number, d: number, x: number, y: number, z: number, o: BoxLook = {}): this {
    if (o.yaw || o.pitch || o.roll) return this.at(x, y + h / 2, z, o.yaw ?? 0, () => this.box(w, h, d, 0, -h / 2, 0, { ...o, yaw: 0, pitch: 0, roll: 0 }), o.pitch, o.roll);
    const S = [w / 2, h / 2, d / 2], C: P3 = [x, y + h / 2, z], [su, sv] = this.shift(), Z = OF[this.surf][0], along = GRAINED.has(this.surf) ? (o.grain ? 'xyz'.indexOf(o.grain) : w >= h && w >= d ? 0 : h >= d ? 1 : 2) : -1, [lo, hi] = o.shade ?? [1, 1];
    for (let a = 0; a < 3; a++) for (const e of [-1, 1]) {
      if (o.open && a === 1 && e < 0) continue;
      const n: P3 = [0, 0, 0], b = (a + 1) % 3, c = (a + 2) % 3;
      n[a] = e;
      // Which of the two directions in the face is u
      const uAxis = along >= 0 && along !== a ? along : a === 1 ? 0 : 3 - a - 1, vAxis = 3 - a - uAxis, at: number[] = [];
      for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const p: P3 = [...C];
        p[a] += e * S[a]; p[b] += i * S[b]; p[c] += j * S[c];
        at.push(this.vert(p, n, (p[uAxis] - C[uAxis]) / Z + su, (p[vAxis] - (vAxis === 1 ? y : C[vAxis])) / Z + sv, p[1] > C[1] ? hi : lo));
      }
      if (e > 0) this.S.idx.push(at[0], at[1], at[2], at[0], at[2], at[3]); else this.S.idx.push(at[0], at[2], at[1], at[0], at[3], at[2]);
    }
    return this;
  }

  /** Round bar from a to b */
  rod(a: P3, b: P3, r0: number, r1 = r0, seg = 7, caps = true): this {
    const d = sub(b, a), l = Math.hypot(...d), q = new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(...d).normalize()), old = this.M;
    this.M = old.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(...a), q, ONE));
    this.turn([[r0, 0], [r1, l]], seg);
    if (caps) { this.disc(r1, l, 1, seg); this.disc(r0, 0, -1, seg); }
    this.M = old;
    return this;
  }
  /** Shape turned around the y axis; radius and height from the bottom up. `bend` moves the axis, `rough` makes it uneven. */
  turn(line: Array<[number, number]>, seg = 16, uneven = 0, from = 0, to = Math.PI * 2): this {
    const [su, sv] = this.shift(), Z = OF[this.surf][0], grained = GRAINED.has(this.surf), wide = Math.max(...line.map((q) => q[0])), at: number[][] = [], n0 = this.piece * 31;
    let way = 0;
    line.forEach(([r, y], j) => {
      const p = line[Math.max(0, j - 1)], q = line[Math.min(line.length - 1, j + 1)], nr = q[1] - p[1], ny = p[0] - q[0], nl = Math.hypot(nr, ny) || 1;
      if (j) way += Math.hypot(r - line[j - 1][0], y - line[j - 1][1]);
      at.push(Array.from({ length: seg + 1 }, (_, i) => {
        const t = from + ((to - from) * i) / seg, k = uneven ? 1 + (this.rnd(n0 + (i % seg) * 7 + j * 3) - 0.5) * uneven : 1, round = (((to - from) * i) / seg) * wide;
        return this.vert([Math.sin(t) * r * k, y, Math.cos(t) * r * k], [(Math.sin(t) * nr) / nl, ny / nl, (Math.cos(t) * nr) / nl], (grained ? way : round) / Z + su, (grained ? round : way) / Z + sv);
      }));
    });
    for (let j = 0; j + 1 < at.length; j++) for (let i = 0; i < seg; i++) { const a = at[j][i], b = at[j][i + 1], c = at[j + 1][i], d = at[j + 1][i + 1]; if (line[j][0] > 1e-4) this.S.idx.push(a, b, d); if (line[j + 1][0] > 1e-4) this.S.idx.push(a, d, c); }
    return this;
  }
  /** Round lid at height y; `e` = which way it looks. The rings of a log are centred. */
  disc(r: number, y: number, e: number, seg = 12, surf?: Surf): this {
    const old = this.surf, Z = OF[(this.surf = surf ?? old)][0], rings = this.surf === 'end', at = Array.from({ length: seg }, (_, i) => { const t = (i / seg) * Math.PI * 2, x = Math.sin(t), z = Math.cos(t); return this.vert([x * r, y, z * r], [0, e, 0], rings ? 0.5 + x * 0.49 : (x * r) / Z, rings ? 0.5 + z * 0.49 : (z * r) / Z); });
    for (let i = 2; i < seg; i++) if (e > 0) this.S.idx.push(at[0], at[i - 1], at[i]); else this.S.idx.push(at[0], at[i], at[i - 1]);
    this.surf = old;
    return this;
  }

  /** Curved sheet; `f(u, v)` gives points for 0..1. Seen from the side to which (du x dv) points, or from both. `swing`: how far a point moves in the wind. */
  patch(nu: number, nv: number, f: (u: number, v: number) => P3, o: { both?: boolean; shade?: (u: number, v: number) => number; swing?: (u: number) => number; /** Grain along v */ turn?: boolean; /** u closes on itself */ loop?: boolean } = {}): this {
    const P: P3[] = [], U: number[] = [], V: number[] = [], w = nu + 1, [su, sv] = this.shift(), Z = OF[this.surf][0];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const p = f(i / nu, j / nv), k = P.length;
      U.push(i ? U[k - 1] + Math.hypot(...sub(p, P[k - 1])) : 0);
      V.push(j ? V[k - w] + Math.hypot(...sub(p, P[k - w])) : 0);
      P.push(p);
    }
    for (const e of o.both ? [1, -1] : [1]) {
      const at = P.map((p, k) => {
        const i = k % w, j = (k / w) | 0, du = sub(P[i < nu ? k + 1 : o.loop ? k - nu + 1 : k], P[i ? k - 1 : o.loop ? k + nu - 1 : k]), dv = sub(P[j < nv ? k + w : k], P[j ? k - w : k]);
        // Where all points of a row fall together the neighbouring row tells the direction
        const near = (row: number): P3 => sub(P[row * w + Math.min(nu, i + 1)], P[row * w + Math.max(0, i - 1)]), n = unit(cross(Math.hypot(...du) > 1e-5 ? du : near(j ? j - 1 : 1), dv));
        this.swing = o.swing ? o.swing(i / nu) : 0;
        return this.vert(p, [n[0] * e, n[1] * e, n[2] * e], (o.turn ? V[k] : U[k]) / Z + su, (o.turn ? U[k] : V[k]) / Z + sv, (o.shade ? o.shade(i / nu, j / nv) : 1) * (e < 0 ? 0.72 : 1));
      });
      this.swing = 0;
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = at[j * w + i], b = at[j * w + i + 1], c = at[(j + 1) * w + i], d = at[(j + 1) * w + i + 1]; if (e > 0) this.S.idx.push(a, b, d, a, d, c); else this.S.idx.push(a, d, b, a, c, d); }
    }
    return this;
  }

  /** Any other shape; the picture is laid on from the side each face looks at. Colours of the shape are kept, brighter or darker by `k`. */
  geo(g: THREE.BufferGeometry, k: P3 | null = null): this {
    const q = g.index ? g.toNonIndexed() : g, p = q.attributes.position, n = q.attributes.normal, c = k ? q.attributes.color : undefined, Z = OF[this.surf][0], old = this.rgb, [su, sv] = this.shift();
    for (let i = 0; i < p.count; i += 3) {
      const v = [0, 1, 2].map((j): P3 => [p.getX(i + j), p.getY(i + j), p.getZ(i + j)]), f = cross(sub(v[1], v[0]), sub(v[2], v[0])), [ax, ay, az] = f.map(Math.abs);
      for (let j = 0; j < 3; j++) {
        const [x, y, z] = v[j], flat = ay > ax && ay > az;
        if (c && k) this.rgb = [c.getX(i + j) * k[0], c.getY(i + j) * k[1], c.getZ(i + j) * k[2]];
        this.S.idx.push(this.vert(v[j], [n.getX(i + j), n.getY(i + j), n.getZ(i + j)], (flat || az >= ax ? x : z) / Z + su, (flat ? z : y) / Z + sv));
      }
    }
    this.rgb = old;
    g.dispose();
    if (q !== g) q.dispose();
    return this;
  }

  // --- wood -------------------------------------------------------------------------------------------------------------

  /** Felled trunk with bark along z, a little crooked, sawn ends */
  log(len: number, r: number, x = 0, y = r, z = 0, bark = 0x6b5848, bare = false): this {
    const n = this.piece * 17 + 3, seg = 9, bend = (this.rnd(n) - 0.5) * r * 0.5, k = 0.82 + this.rnd(n + 1) * 0.36, taper = 0.9 + this.rnd(n + 2) * 0.08;
    return this.at(x, y, z, 0, () => {
      this.use(bare ? 'wood' : 'bark', bark).tone(k);
      const R = (t: number, i: number): number => r * (t < 0.5 ? 1 : taper) * (1 + (this.rnd(n + 5 + i * 3 + Math.round(t * 2) * 29) - 0.5) * 0.12);
      this.patch(seg, 2, (u, v) => { const a = u * Math.PI * 2, i = Math.round(u * seg) % seg; return [Math.cos(a) * R(v, i), Math.sin(a) * R(v, i) + bend * (1 - (2 * v - 1) ** 2), (v - 0.5) * len]; }, { turn: true, loop: true });
      this.use('end', this.rnd(n + 6) > 0.5 ? 0xa98a62 : 0x957a5c).tone(0.75 + this.rnd(n + 3) * 0.4);
      for (const e of [-1, 1]) this.at(0, 0, (e * len) / 2, 0, () => { this.at(0, 0, 0, this.rnd(n + 4) * 6, () => { this.disc(r * (e < 0 ? 1.01 : taper * 1.01), 0, 1, seg); }); }, (e * Math.PI) / 2);
    });
  }

  /** Where the panes of the windows are, for a light behind them */
  readonly panes: Array<{ m: THREE.Matrix4; w: number; h: number }> = [];
  mark(x: number, y: number, w: number, h: number): void { this.panes.push({ m: this.M.clone().multiply(new THREE.Matrix4().makeTranslation(x, y + h / 2, 0.018)), w, h }); }

  /** For raise() */
  get tiers(): readonly Store[] { return this.parts; }
}

/** A finished thing and where it stands */
export interface Placed { b: Build; m: THREE.Matrix4 }
export const placed = (b: Build, x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0): Placed => ({ b, m: new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ')).setPosition(x, y, z) });

/** From here on the small parts are left out (m); in shadows earlier */
const CLOSE = 85, CLOSE_SHADE = 30;

/** One mesh of many things. Its own origin lies in their middle, so nothing trembles far from the middle of the map. */
export function raise(list: Placed[], mat: THREE.Material, name: string): THREE.Mesh {
  let nv = 0, ni = 0, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, y0 = 1e9;
  for (const { b, m } of list) { for (const s of b.tiers) { nv += s.pos.length / 3; ni += s.idx.length; } const e = m.elements; x0 = Math.min(x0, e[12]); x1 = Math.max(x1, e[12]); z0 = Math.min(z0, e[14]); z1 = Math.max(z1, e[14]); y0 = Math.min(y0, e[13]); }
  if (!list.length) x0 = x1 = z0 = z1 = y0 = 0;
  const ox = (x0 + x1) / 2, oz = (z0 + z1) / 2, pos = new Float32Array(nv * 3), nrm = new Int8Array(nv * 4), uv = new Float32Array(nv * 2), surf = new Uint8Array(nv * 4), tint = new Uint8Array(nv * 4), idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let v = 0, k = 0, coarse = 0;
  for (const tier of [0, 1]) {
    for (const { b, m } of list) {
      const s = b.tiers[tier], e = m.elements, n = s.pos.length / 3;
      for (let i = 0; i < n; i++) {
        const x = s.pos[i * 3], y = s.pos[i * 3 + 1], z = s.pos[i * 3 + 2], a = s.nrm[i * 3], c = s.nrm[i * 3 + 1], d = s.nrm[i * 3 + 2], o = v + i;
        pos[o * 3] = e[0] * x + e[4] * y + e[8] * z + e[12] - ox; pos[o * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13] - y0; pos[o * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14] - oz;
        nrm[o * 4] = (e[0] * a + e[4] * c + e[8] * d) * 127; nrm[o * 4 + 1] = (e[1] * a + e[5] * c + e[9] * d) * 127; nrm[o * 4 + 2] = (e[2] * a + e[6] * c + e[10] * d) * 127;
      }
      uv.set(s.uv, v * 2); surf.set(s.surf, v * 4); tint.set(s.tint, v * 4);
      for (const i of s.idx) idx[k++] = v + i;
      v += n;
    }
    if (!tier) coarse = k;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 4, true));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('aSurf', new THREE.BufferAttribute(surf, 4, true));
  g.setAttribute('aTint', new THREE.BufferAttribute(tint, 4, true));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  const o = new THREE.Mesh(g, mat), c = new THREE.Vector3(), eye = new THREE.Vector3();
  const pick = (cam: THREE.Camera, end: number): void => { c.copy(g.boundingSphere!.center).applyMatrix4(o.matrixWorld); g.setDrawRange(0, eye.setFromMatrixPosition(cam.matrixWorld).distanceTo(c) - g.boundingSphere!.radius < end ? ni : coarse); };
  o.onBeforeRender = (_r, _s, cam) => { clock.value = (performance.now() / 1000) % 3600; pick(cam, CLOSE); };
  o.onBeforeShadow = (_r, _o, cam) => pick(cam, CLOSE_SHADE);
  o.position.set(ox, y0, oz);
  o.name = name;
  o.castShadow = o.receiveShadow = true;
  return o;
}

/** Many things spread over a whole course: one mesh per `size` metres of land, so that what is out of sight costs nothing */
export function raiseCells(list: Placed[], mat: THREE.Material, name: string, size = 160): THREE.Mesh[] {
  const cells = new Map<string, Placed[]>();
  for (const p of list) { const k = `${Math.floor(p.m.elements[12] / size)},${Math.floor(p.m.elements[14] / size)}`, c = cells.get(k); if (c) c.push(p); else cells.set(k, [p]); }
  return [...cells.values()].map((c) => raise(c, mat, name));
}
/** One thing drawn at once */
export const make = (seed: number, draw: (b: Build) => unknown): Build => { const b = new Build(seed); draw(b); return b; };
