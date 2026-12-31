import * as THREE from 'three';
import { PEOPLE_MATERIAL } from '../game/people';
import { M, bones, makeBody, type Beast, type Body, type Pose } from './beastBody';

/** The wild animals and birds as things in the scene. Their bones are applied here and not on the graphics card, so no shader of their own is needed (see game/people.ts). */

type P3 = [number, number, number];
const { sin, cos, min, max, hypot, PI } = Math;
const TAU = PI * 2;
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const hash = (x: number, y: number, z: number): number => { const s = sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
const mixHex = (a: number, b: number, t: number): number => { const k = Math.min(1, Math.max(0, t)), f = (s: number): number => Math.round(lerp((a >> s) & 255, (b >> s) & 255, k)); return (f(16) << 16) | (f(8) << 8) | f(0); };

const bodies = new Map<string, Body>(), asked = new Set<string>(), parts = new Map<Body, { color: THREE.BufferAttribute; index: THREE.BufferAttribute }>();
const shared = (B: Body): { color: THREE.BufferAttribute; index: THREE.BufferAttribute } => { let s = parts.get(B); if (!s) parts.set(B, (s = { color: new THREE.BufferAttribute(B.color, 3), index: new THREE.BufferAttribute(B.index, 1) })); return s; };
const bodyOf = (b: Beast, coarse: boolean): Body => { const k = b + (coarse ? '-' : '+'); let g = bodies.get(k); if (!g) bodies.set(k, (g = makeBody(b, coarse))); return g; };
let maker: Worker | null | undefined, open = 0;
/** Has the body of this animal been made? If not, a worker begins with it. Without workers it is made on the spot */
export function ready(b: Beast): boolean {
  if (bodies.has(`${b}+`) && bodies.has(`${b}-`)) return true;
  if (maker === null) { bodyOf(b, false); bodyOf(b, true); return true; }
  if (asked.has(b)) return false;
  asked.add(b);
  try {
    if (!maker) {
      maker = new Worker(new URL('./beastWorker.ts', import.meta.url), { type: 'module' });
      maker.onmessage = (e: MessageEvent<{ b: Beast; near: Body; far: Body }>) => {
        bodies.set(`${e.data.b}+`, e.data.near); bodies.set(`${e.data.b}-`, e.data.far);
        if (--open === 0) { maker?.terminate(); maker = undefined; }
      };
      maker.onerror = () => { maker?.terminate(); maker = null; };
    }
    open++;
    maker.postMessage(b);
  } catch { maker = null; }
  return false;
}

/** One animal in the scene; it keeps two bodies, for near and far */
export class BeastModel {
  readonly root = new THREE.Group();
  private readonly skins: Array<{ mesh: THREE.Mesh; B: Body; p: THREE.BufferAttribute; n: THREE.BufferAttribute } | null> = [null, null];
  constructor(readonly kind: Beast) {}

  private skin(coarse: boolean): NonNullable<(typeof this.skins)[0]> {
    const i = coarse ? 1 : 0;
    let s = this.skins[i];
    if (!s) {
      const B = bodyOf(this.kind, coarse), g = new THREE.BufferGeometry(), p = new THREE.BufferAttribute(new Float32Array(B.n * 3), 3), n = new THREE.BufferAttribute(new Float32Array(B.n * 3), 3);
      p.setUsage(THREE.DynamicDrawUsage); n.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('position', p); g.setAttribute('normal', n); g.setAttribute('color', shared(B).color); g.setIndex(shared(B).index);
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, B.S.wither * 0.7, 0), B.reach * 1.1);
      const mesh = new THREE.Mesh(g, PEOPLE_MATERIAL);
      mesh.receiveShadow = true;
      this.root.add(mesh);
      this.skins[i] = s = { mesh, B, p, n };
    }
    return s;
  }

  /** `coarse` for far away, `bend` = false leaves the limbs as they were */
  show(p: Pose, coarse: boolean, bend: boolean, shadow: boolean): void {
    const s = this.skin(coarse), o = this.skins[coarse ? 0 : 1];
    if (!s.mesh.visible || !s.mesh.userData.bent) bend = true;
    s.mesh.visible = true; s.mesh.userData.bent = true; s.mesh.castShadow = shadow;
    if (o) o.mesh.visible = false;
    this.root.visible = true;
    this.root.position.set(p.x, p.y, p.z); this.root.rotation.y = p.yaw; this.root.scale.setScalar(p.s);
    if (!bend) return;
    const { B } = s, P = s.p.array as Float32Array, N = s.n.array as Float32Array;
    bones(B, p);
    for (let v = 0, i = 0; v < B.n; v++, i += 3) {
      const a = B.a[v] * 12, b = B.b[v] * 12, w = B.w[v], u = 1 - w, x = B.pos[i], y = B.pos[i + 1], z = B.pos[i + 2], nx = B.nor[i], ny = B.nor[i + 1], nz = B.nor[i + 2];
      if (w > 0.97) {
        // Most of the skin follows one bone alone
        P[i] = M[a] * x + M[a + 1] * y + M[a + 2] * z + M[a + 9]; P[i + 1] = M[a + 3] * x + M[a + 4] * y + M[a + 5] * z + M[a + 10]; P[i + 2] = M[a + 6] * x + M[a + 7] * y + M[a + 8] * z + M[a + 11];
        N[i] = M[a] * nx + M[a + 1] * ny + M[a + 2] * nz; N[i + 1] = M[a + 3] * nx + M[a + 4] * ny + M[a + 5] * nz; N[i + 2] = M[a + 6] * nx + M[a + 7] * ny + M[a + 8] * nz;
        continue;
      }
      for (let r = 0; r < 3; r++) {
        const c = r * 3, m0 = M[a + c] * w + M[b + c] * u, m1 = M[a + c + 1] * w + M[b + c + 1] * u, m2 = M[a + c + 2] * w + M[b + c + 2] * u;
        P[i + r] = m0 * x + m1 * y + m2 * z + M[a + 9 + r] * w + M[b + 9 + r] * u;
        N[i + r] = m0 * nx + m1 * ny + m2 * nz;
      }
    }
    s.p.needsUpdate = s.n.needsUpdate = true;
  }

  dispose(): void { for (const s of this.skins) if (s) { s.mesh.geometry.deleteAttribute('color'); s.mesh.geometry.setIndex(null); s.mesh.geometry.dispose(); } this.root.removeFromParent(); }
}

// ------------------------------------------------------------------------------------------------ birds

interface BirdSpec {
  /** Length and radius of the body; neck: length and how upright; beak; from tip to tip; depth of the wing; tail; legs */
  len: number; r: number; neck: number; beak: number; span: number; chord: number; tail: number; legs: number;
  back: number; under: number; head: number; bill: number; wing: number; tip: number; leg: number;
  /** Beats a second; 0..1 how much it glides; fingers at the tip of the wing */
  beat: number; glide: number; fingers?: boolean;
}
export const BIRDS = {
  karga: { len: 0.32, r: 0.075, neck: 0.06, beak: 0.07, span: 0.95, chord: 0.2, tail: 0.17, legs: 0.12, back: 0x15161a, under: 0x1a1b1f, head: 0x141519, bill: 0x1c1c1e, wing: 0x16171b, tip: 0x0f1013, leg: 0x19191b, beat: 4, glide: 0.15, fingers: true },
  serce: { len: 0.13, r: 0.034, neck: 0.012, beak: 0.018, span: 0.26, chord: 0.065, tail: 0.06, legs: 0.03, back: 0x6f5235, under: 0xb9a88d, head: 0x7a5a3a, bill: 0x3b332c, wing: 0x64492f, tip: 0x40301f, leg: 0x8a6a4c, beat: 11, glide: 0.1 },
  keklik: { len: 0.27, r: 0.092, neck: 0.055, beak: 0.026, span: 0.5, chord: 0.15, tail: 0.08, legs: 0.09, back: 0x8f8574, under: 0xc9a375, head: 0xb7ab98, bill: 0xb5311f, wing: 0x857a69, tip: 0x5b4f41, leg: 0xb5311f, beat: 10, glide: 0.4 },
  karKekligi: { len: 0.29, r: 0.096, neck: 0.055, beak: 0.024, span: 0.56, chord: 0.15, tail: 0.09, legs: 0.07, back: 0xf0f1f1, under: 0xe4e6e8, head: 0xf0f1f1, bill: 0x1d1b1a, wing: 0xf2f3f3, tip: 0xdfe2e5, leg: 0xdadcdc, beat: 10, glide: 0.4 },
  ordek: { len: 0.4, r: 0.1, neck: 0.12, beak: 0.06, span: 0.88, chord: 0.15, tail: 0.09, legs: 0, back: 0x7d7469, under: 0xb5aca0, head: 0x14492f, bill: 0xc9a227, wing: 0x6f675d, tip: 0x3f3a35, leg: 0xd3681f, beat: 7, glide: 0.05 },
  ordekDisi: { len: 0.38, r: 0.096, neck: 0.11, beak: 0.055, span: 0.84, chord: 0.15, tail: 0.08, legs: 0, back: 0x6d5438, under: 0x9a7f5c, head: 0x7a6144, bill: 0x9c6a33, wing: 0x66502f, tip: 0x3f3020, leg: 0xc9641f, beat: 7, glide: 0.05 },
  leylek: { len: 0.55, r: 0.13, neck: 0.42, beak: 0.2, span: 1.95, chord: 0.36, tail: 0.16, legs: 0.52, back: 0xeeebe3, under: 0xe8e5dc, head: 0xf0ede6, bill: 0xc23a1c, wing: 0xeeebe3, tip: 0x17171a, leg: 0xc23a1c, beat: 2.3, glide: 0.5, fingers: true },
  balikcil: { len: 0.5, r: 0.1, neck: 0.46, beak: 0.15, span: 1.75, chord: 0.33, tail: 0.13, legs: 0.48, back: 0x7f8a94, under: 0xc6cbcf, head: 0xd9dcde, bill: 0xc9a13c, wing: 0x87929c, tip: 0x2d333a, leg: 0x6f6547, beat: 2.2, glide: 0.35, fingers: true },
  marti: { len: 0.36, r: 0.085, neck: 0.06, beak: 0.055, span: 1.3, chord: 0.17, tail: 0.13, legs: 0.09, back: 0xc3cad0, under: 0xf2f3f2, head: 0xf4f4f2, bill: 0xd9a720, wing: 0xb4bdc6, tip: 0x202327, leg: 0xd8a06a, beat: 2.8, glide: 0.6 },
  kartal: { len: 0.62, r: 0.13, neck: 0.1, beak: 0.07, span: 2.15, chord: 0.42, tail: 0.32, legs: 0, back: 0x3f2c1c, under: 0x4a3522, head: 0x8a6432, bill: 0x35302b, wing: 0x46311f, tip: 0x241910, leg: 0xc9a02c, beat: 2, glide: 0.95, fingers: true },
  akbaba: { len: 0.75, r: 0.16, neck: 0.16, beak: 0.08, span: 2.65, chord: 0.52, tail: 0.24, legs: 0, back: 0x8a7050, under: 0x9b8262, head: 0xe8e0d2, bill: 0x4b463f, wing: 0x8c7354, tip: 0x231d18, leg: 0x6d665c, beat: 1.6, glide: 0.97, fingers: true },
  baykus: { len: 0.36, r: 0.12, neck: 0.03, beak: 0.02, span: 1.25, chord: 0.27, tail: 0.14, legs: 0.03, back: 0x6e5636, under: 0xa88b62, head: 0x7f6543, bill: 0x2a251f, wing: 0x755c3a, tip: 0x493822, leg: 0x9d8157, beat: 2.6, glide: 0.5, fingers: true }
} satisfies Record<string, BirdSpec>;
export type Bird = keyof typeof BIRDS;

/** Parts of a bird: body, head with neck, wing from the shoulder and its outer half (left, right), legs, wings laid on the back */
interface Fowl { S: BirdSpec; pos: number[]; nor: number[]; col: number[]; part: number[]; index: number[]; n: number }
const fowls = new Map<Bird, Fowl>();
function fowlOf(kind: Bird): Fowl {
  let F = fowls.get(kind);
  if (F) return F;
  const S = BIRDS[kind] as BirdSpec, pos: number[] = [], nor: number[] = [], col: number[] = [], part: number[] = [], index: number[] = [], c = new THREE.Color();
  const vert = (p: P3, n: P3, hex: number, q: number, k = 1): number => { const l = hypot(...n) || 1; pos.push(...p); nor.push(n[0] / l, n[1] / l, n[2] / l); c.set(hex).multiplyScalar(k * (0.9 + 0.2 * hash(p[0] * 9, p[1] * 9, p[2] * 9))); col.push(c.r, c.g, c.b); part.push(q); return part.length - 1; };
  /** Round thing along a line: points with radius, flattened by `fy` */
  const pod = (pts: Array<[number, number, number, number]>, q: number, tint: (i: number, up: number) => number, sides = 8, fx = 1): void => {
    const base = part.length;
    pts.forEach(([x, y, z, r], i) => {
      const o = pts[max(0, i - 1)], w = pts[min(pts.length - 1, i + 1)], dy = w[1] - o[1], dz = w[2] - o[2], l = hypot(dy, dz) || 1, tilt = (o[3] - w[3]) / l;
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * TAU, u = cos(a), v = sin(a);
        vert([x + u * r * fx, y + v * r * (dz / l), z - v * r * (dy / l)], [u / fx, v * (dz / l) + tilt * (dy / l), -v * (dy / l) + tilt * (dz / l)], tint(i, v), q, 0.82 + 0.18 * v);
        if (i > 0) { const e = base + (i - 1) * sides, f = (k + 1) % sides, g = e + sides; index.push(e + k, e + f, g + f, e + k, g + f, g + k); }
      }
    });
  };
  const { len: L, r } = S, body = (_: number, v: number): number => (v > -0.1 ? S.back : S.under);
  pod([[0, 0.01, -L * 0.52, 0.002], [0, 0, -L * 0.4, r * 0.45], [0, -0.004, -L * 0.15, r * 0.92], [0, 0, L * 0.12, r], [0, r * 0.12, L * 0.34, r * 0.7], [0, r * 0.25, L * 0.46, r * 0.42]], 0, body);
  const nl = S.neck, hr = kind === 'baykus' ? r * 0.72 : max(r * 0.44, 0.02 + nl * 0.03), ny = r * 0.25, nz = L * 0.42, slim = nl > 0.3 ? 0.24 : 0.42, head: P3 = [0, ny + nl * 0.85, nz + nl * 0.5 + hr * 0.4];
  pod([[0, ny, nz, r * slim * 1.3], [0, ny + nl * 0.5, nz + nl * (nl > 0.3 ? 0.42 : 0.2), r * slim], [0, head[1], head[2] - hr * 0.7, hr * 0.75], [0, head[1] + hr * 0.12, head[2], hr], [0, head[1], head[2] + hr * 0.75, hr * 0.55], [0, head[1] - hr * 0.1, head[2] + hr * 0.95, 0.002]], 1, (i, v) => (i < 2 ? (nl > 0.05 && v < 0 ? S.under : i ? S.head : S.back) : S.head), 7);
  pod([[0, head[1] - hr * 0.08, head[2] + hr * 0.7, hr * 0.32], [0, head[1] - hr * 0.2, head[2] + hr * 0.7 + S.beak, 0.003]], 1, () => S.bill, 5, kind.startsWith('ordek') ? 1.4 : 0.8);
  for (const m of [-1, 1]) pod([[m * hr * 0.72, head[1] + hr * 0.2, head[2] + hr * 0.35, hr * 0.2], [m * hr * 0.9, head[1] + hr * 0.2, head[2] + hr * 0.38, 0.001]], 1, () => 0x0a0807, 5, 0.5);
  /** Thin plate seen from above and below: a row of points in front, one behind */
  const plate = (front: P3[], rear: P3[], q: number, hex: (i: number, back: boolean) => number): void => {
    for (const s of [1, -1]) {
      const a = front.map((p, i) => vert([p[0], p[1] + s * 0.004, p[2]], [0, s, 0], hex(i, false), q, s > 0 ? 1 : 0.8)), b = rear.map((p, i) => vert([p[0], p[1] + s * 0.001, p[2]], [0, s, 0], hex(i, true), q, s > 0 ? 0.95 : 0.76));
      for (let i = 1; i < front.length; i++) { const flip = (front[i][0] - front[i - 1][0]) * s > 0; if (flip) index.push(a[i - 1], a[i], b[i], a[i - 1], b[i], b[i - 1]); else index.push(a[i - 1], b[i], a[i], a[i - 1], b[i - 1], b[i]); }
    }
  };
  const tw = r * (kind === 'karga' || S.fingers ? 0.95 : 0.6);
  plate([[-r * 0.3, 0.012, -L * 0.36], [0, 0.016, -L * 0.36], [r * 0.3, 0.012, -L * 0.36]], [[-tw, 0, -L * 0.4 - S.tail * 0.9], [0, 0.006, -L * 0.4 - S.tail], [tw, 0, -L * 0.4 - S.tail * 0.9]], 0, (_, b) => (b ? S.tip : S.wing));
  const half = S.span / 2, x0 = r * 0.55, x1 = lerp(x0, half, 0.46), C = S.chord, zw = L * 0.2, y = r * 0.5;
  for (const m of [1, -1]) {
    const q = m > 0 ? 2 : 4;
    plate([[m * x0, y, zw], [m * lerp(x0, x1, 0.5), y + 0.01, zw + C * 0.14], [m * x1, y, zw + C * 0.2]], [[m * x0, y, zw - C * 0.92], [m * lerp(x0, x1, 0.5), y, zw - C * 0.95], [m * x1, y, zw - C * 0.82]], q, (_, b) => (b ? mixHex(S.wing, S.tip, 0.8) : S.wing));
    const X = (t: number): number => m * lerp(x1, half, t), f: P3[] = [[m * x1, y, zw + C * 0.2], [X(0.35), y, zw + C * 0.16], [X(0.68), y, zw], [X(0.86), y, zw - C * 0.14]], b: P3[] = [[m * x1, y, zw - C * 0.82], [X(0.35), y, zw - C * 0.74], [X(0.62), y, zw - C * 0.68], [X(0.8), y, zw - C * 0.6]];
    plate(f, b, q + 1, (i, back) => mixHex(S.wing, S.tip, back ? 0.9 : i * 0.3));
    if (S.fingers) for (let i = 0; i < 4; i++) { const t = i / 3, a: P3 = [X(lerp(0.8, 0.86, 1 - t)), y, zw - C * lerp(0.14, 0.56, t)], e: P3 = [X(lerp(1, 0.94, t)), y + 0.02 * (1 - t), zw - C * lerp(0.3, 0.95, t)]; plate([a, [e[0], e[1], e[2] + C * 0.03]], [[a[0], a[1], a[2] - C * 0.13], [e[0], e[1], e[2] - C * 0.03]], q + 1, () => S.tip); }
    else plate([f[3], [X(1), y, zw - C * 0.45]], [b[3], [X(0.99), y, zw - C * 0.5]], q + 1, () => S.tip);
    if (S.legs) { const lx = m * r * 0.35, th = max(0.004, S.legs * 0.018); pod([[lx, -r * 0.7, -L * 0.02, th * 2.2], [lx, -r * 0.8 - S.legs * 0.5, -L * 0.05, th], [lx, -r * 0.8 - S.legs, 0, th]], 6, () => S.leg, 4); pod([[lx, -r * 0.8 - S.legs + th, -r * 0.2, th], [lx, -r * 0.8 - S.legs + th, r * 0.5, th * 0.5]], 6, () => S.leg, 4, 2); }
    pod([[m * r * 0.62, r * 0.3, L * 0.3, 0.004], [m * r * 0.72, r * 0.22, L * 0.16, r * 0.5], [m * r * 0.66, r * 0.2, -L * 0.15, r * 0.52], [m * r * 0.42, r * 0.16, -L * 0.45, r * 0.26], [m * r * 0.2, r * 0.08, -L * 0.45 - S.tail * 0.55, 0.004]], 7, (i, v) => (i > 2 ? S.tip : v > 0.4 ? S.back : S.wing), 6, 0.55);
  }
  F = { S, pos, nor, col, part, index, n: part.length };
  fowls.set(kind, F);
  return F;
}
/** Height of the middle of a standing bird over the ground */
export const standing = (b: Bird): number => { const S = BIRDS[b] as BirdSpec; return S.legs ? S.r * 0.8 + S.legs : S.r * 0.35; };

export interface BirdPose { kind: Bird; x: number; y: number; z: number; yaw: number; pitch: number; roll: number; s: number; /** Phase of the wings (rad), how strong they beat 0..1, 0 = on the ground .. 1 = in the air */ flap: number; beat: number; air: number; /** 0..1 pecks */ peck: number }

/** All birds of the neighbourhood in one mesh */
export class BirdFlock {
  readonly mesh: THREE.Mesh;
  private readonly most = 24000;
  private readonly p = new THREE.BufferAttribute(new Float32Array(this.most * 3), 3).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
  private readonly n = new THREE.BufferAttribute(new Float32Array(this.most * 3), 3).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
  private readonly c = new THREE.BufferAttribute(new Float32Array(this.most * 3), 3);
  private readonly i = new THREE.BufferAttribute(new Uint16Array(this.most * 6), 1);
  private sign = '';
  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', this.p); g.setAttribute('normal', this.n); g.setAttribute('color', this.c); g.setIndex(this.i);
    g.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(g, PEOPLE_MATERIAL);
    this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.visible = false;
  }

  /** Lays the birds out anew around a point near the camera */
  show(list: BirdPose[], ox: number, oy: number, oz: number): void {
    const P = this.p.array as Float32Array, N = this.n.array as Float32Array;
    let v = 0, sign = '', used = 0;
    for (const b of list) { const F = fowlOf(b.kind); if (v + F.n > this.most) break; v += F.n; sign += `${b.kind};`; used++; }
    this.mesh.visible = used > 0;
    if (!used) return;
    this.mesh.position.set(ox, oy, oz);
    if (sign !== this.sign) {
      this.sign = sign;
      let at = 0, e = 0;
      for (let k = 0; k < used; k++) { const F = fowlOf(list[k].kind); (this.c.array as Float32Array).set(F.col, at * 3); for (const j of F.index) (this.i.array as Uint16Array)[e++] = at + j; at += F.n; }
      this.mesh.geometry.setDrawRange(0, e);
      this.c.needsUpdate = this.i.needsUpdate = true;
    }
    v = 0;
    for (let k = 0; k < used; k++) {
      const b = list[k], F = fowlOf(b.kind), S = F.S, folded = b.air < 0.5, up = sin(b.flap), a1 = lerp(0.12, up * 0.75 + 0.1, b.beat), a2 = lerp(-0.04, sin(b.flap - 0.9) * 0.55 - 0.05, b.beat), x1 = lerp(S.r * 0.55, S.span / 2, 0.46), x0 = S.r * 0.55, y0 = S.r * 0.5, ny = S.r * 0.25, nz = S.len * 0.42;
      const cy = cos(b.yaw), sy = sin(b.yaw), cp = cos(b.pitch), sp = sin(b.pitch), cr = cos(b.roll), sr = sin(b.roll), c1 = cos(a1), s1 = sin(a1), c2 = cos(a1 + a2), s2 = sin(a1 + a2);
      // In flight a long neck stretches out, on the ground it dips to peck
      const nod = folded ? b.peck * (S.neck > 0.3 ? 2.1 : 1.5) : S.neck > 0.05 ? 0.75 : 0.2, cn = cos(nod), sn = sin(nod), bob = b.air > 0.5 ? -up * b.beat * S.r * 0.35 : 0;
      for (let j = 0, i = 0; j < F.n; j++, i += 3, v++) {
        let x = F.pos[i], y = F.pos[i + 1], z = F.pos[i + 2], nx = F.nor[i], n1 = F.nor[i + 1], n2 = F.nor[i + 2], q = F.part[j];
        if (q === 1) { const dy = y - ny, dz = z - nz; y = ny + dy * cn - dz * sn; z = nz + dy * sn + dz * cn; const e = n1; n1 = e * cn - n2 * sn; n2 = e * sn + n2 * cn; }
        else if (q >= 2 && q <= 5) {
          if (folded) { x = 0; y = 0; z = 0; }
          else {
            const m = q < 4 ? 1 : -1, out = q % 2 === 1, d = m * x, ex = n1;
            if (out) { x = m * (x0 + (x1 - x0) * c1 + (d - x1) * c2); y = y0 + (x1 - x0) * s1 + (d - x1) * s2 + (y - y0); nx = -m * s2 * ex; n1 = c2 * ex; }
            else { x = m * (x0 + (d - x0) * c1); y = y0 + (d - x0) * s1 + (y - y0); nx = -m * s1 * ex; n1 = c1 * ex; }
          }
        } else if (q === 6 && !folded) { if (S.legs > 0.3) { const dy = y + S.r * 0.7, dz = z; y = -S.r * 0.3 + dz * 0.1; z = -S.len * 0.2 + dy; } else { x = y = z = 0; } }
        else if (q === 7 && !folded) { x = y = z = 0; }
        y += bob;
        let X = x * cr - y * sr, Y = x * sr + y * cr, Z = z, A = nx * cr - n1 * sr, D = nx * sr + n1 * cr, E = n2;
        const y2 = Y * cp - Z * sp, z2 = Y * sp + Z * cp, d2 = D * cp - E * sp, e2 = D * sp + E * cp;
        Y = y2; Z = z2; D = d2; E = e2;
        P[v * 3] = b.x - ox + (X * cy + Z * sy) * b.s; P[v * 3 + 1] = b.y - oy + Y * b.s; P[v * 3 + 2] = b.z - oz + (-X * sy + Z * cy) * b.s;
        N[v * 3] = A * cy + E * sy; N[v * 3 + 1] = D; N[v * 3 + 2] = -A * sy + E * cy;
      }
    }
    this.p.clearUpdateRanges(); this.n.clearUpdateRanges();
    this.p.addUpdateRange(0, v * 3); this.n.addUpdateRange(0, v * 3);
    this.p.needsUpdate = this.n.needsUpdate = true;
  }
}
