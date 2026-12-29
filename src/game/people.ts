import * as THREE from 'three';
import { ARM, B, BONES, C, EYE_Y, FORE, REST, SHIN, SLOTS, THIGH, UPPER, buildBody, type Body, type Build } from './peopleShape';

export interface PersonLook { coat: number; trousers: number; hair: number; skin: number; hat?: 'beanie' | 'cap' | 'none'; hatColor?: number; outfit?: 'winter' | 'doctor' | 'overall'; beard?: boolean; woman?: boolean; height?: number }
export type PersonMood = 'talk' | 'listen' | 'work' | 'idle';

/**
 * One material for everybody. The bones are applied here and not on the graphics card, so a person needs no shader of its
 * own: a hidden triangle with this material in the scene and nothing has to be compiled when somebody appears.
 */
export const PEOPLE_MATERIAL = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
/** Keep one of these in the scene from the start: compiling the scene then covers everybody */
export function warmPerson(): THREE.Mesh {
  const g = new THREE.BufferGeometry(), z = (): THREE.BufferAttribute => new THREE.BufferAttribute(new Float32Array(9), 3);
  g.setAttribute('position', z()); g.setAttribute('normal', z()); g.setAttribute('color', z());
  const m = new THREE.Mesh(g, PEOPLE_MATERIAL);
  m.castShadow = true;
  m.visible = false;
  return m;
}

const bodies = new Map<string, Body>();
const bodyOf = (b: Build): Body => { const k = `${b.outfit}/${b.hat}/${b.beard}/${b.woman}/${b.outfit === 'winter' ? b.cut : 0}`; let g = bodies.get(k); if (!g) bodies.set(k, (g = buildBody(b))); return g; };
const buildOf = (l: PersonLook, seed: number): Build => ({ outfit: l.outfit ?? 'winter', hat: l.hat ?? 'beanie', beard: Boolean(l.beard), woman: Boolean(l.woman), cut: Math.abs(Math.floor(seed)) % 3 });

function palette(l: PersonLook, seed: number): Float32Array {
  const out = new Float32Array(SLOTS * 3), c = new THREE.Color(), pick = (a: number[]): number => a[Math.abs(Math.floor(seed)) % a.length], doctor = l.outfit === 'doctor', overall = l.outfit === 'overall';
  const put = (slot: number, hex: number, k = 1): void => { c.set(hex).multiplyScalar(k); out.set([c.r, c.g, c.b], slot * 3); };
  put(C.skin, l.skin); put(C.hair, l.hair); put(C.coat, l.coat); put(C.trim, l.coat, 0.5); put(C.trousers, l.trousers);
  put(C.boot, overall ? 0x2b2622 : pick([0x4a3526, 0x2c2a2a, 0x5a4632, 0x33302e])); put(C.sole, 0x191817);
  put(C.hat, l.hatColor ?? pick([0x7a2f2a, 0x2f4a5e, 0x4d5a3a, 0x3a3a40])); put(C.glove, pick([0x2b2d33, 0x4a3a2c, 0x5a2b2b, 0x39434a]));
  put(C.scarf, pick([0xb8874a, 0x8c3b3b, 0x4c6c86, 0xc9c2b2, 0x55703f])); put(C.white, 0xe9e9e4); put(C.eye, 0xd9d3ca); put(C.iris, pick([0x3a2415, 0x2e1c10, 0x4a3a1c, 0x35505c])); put(C.dark, 0x15120f);
  c.set(l.skin).multiply(new THREE.Color(l.woman ? 0xe89a98 : 0xe6b4ab)); out.set([c.r, c.g, c.b], C.lip * 3);
  put(C.metal, doctor ? 0xb9c0c4 : 0x9aa0a4); put(C.mark, 0xc01c20); put(C.fur, pick([0xb39a78, 0x8d7660, 0xcfc4ae])); put(C.rag, 0xa8553c);
  return out;
}
function paint(b: Body, pal: Float32Array): Float32Array {
  const out = new Float32Array(b.n * 3);
  for (let v = 0; v < b.n; v++) for (let c = 0; c < 3; c++) out[v * 3 + c] = pal[b.slot[v] * 3 + c] * b.tint[v * 3 + c];
  return out;
}

/** A head alone with half closed eyes, around the point between the eyes, for somebody who lies in bed */
export function restingHead(look: PersonLook, seed = 0, shut = 0.75): THREE.BufferGeometry {
  const b = bodyOf(buildOf({ ...look, outfit: 'winter' }, seed * 3 + 1)), col = paint(b, palette(look, seed)), P: number[] = [], N: number[] = [], K: number[] = [], c = Math.cos(shut * 0.95), s = Math.sin(shut * 0.95), ly = REST[B.lid * 3 + 1], lz = REST[B.lid * 3 + 2];
  const on = (v: number): boolean => b.a[v] >= B.head && b.a[v] <= B.brow && b.pos[v * 3 + 1] > EYE_Y - 0.14;
  for (let t = 0; t < b.index.length; t += 3) {
    const f = [b.index[t], b.index[t + 1], b.index[t + 2]];
    if (!f.every(on)) continue;
    for (const v of f) {
      let y = b.pos[v * 3 + 1], z = b.pos[v * 3 + 2];
      if (b.a[v] === B.lid) { const dy = y - ly, dz = z - lz; y = ly + dy * c - dz * s; z = lz + dy * s + dz * c; }
      P.push(b.pos[v * 3], y - EYE_Y, z); N.push(b.nor[v * 3], b.nor[v * 3 + 1], b.nor[v * 3 + 2]); K.push(col[v * 3], col[v * 3 + 1], col[v * 3 + 2]);
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [name, a] of [['position', P], ['normal', N], ['color', K]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(a, 3));
  return g;
}

// ---------------------------------------------------------------- poses of an arm
/**
 * Wrist (3), direction of the fingers (3), where the palm looks (3), where the elbow points (3), bend of the four fingers
 * and the thumb (5), 1 = the hand may touch the body (1). x counts away from the middle of the body, for both arms.
 */
type Arm = number[];
const arm = (at: number[], finger: number[], palm: number[], elbow: number[], bend: number | number[], touch = 0): Arm => [...at, ...finger, ...palm, ...elbow, ...(typeof bend === 'number' ? [bend, bend * 1.05, bend * 1.1, bend * 1.15, bend * 0.6] : bend), touch];
const DOWN = arm([0.275, 0.885, 0.035], [0, -1, 0.14], [-1, 0, -0.25], [0.35, 0, -1], 0.36);
const OPEN = arm([0.245, 1.1, 0.29], [0.28, 0.12, 1], [-0.15, 1, 0.1], [0.75, -0.5, -0.7], 0.16);
const FRONT = arm([0.05, 0.955, 0.225], [-0.8, -0.55, 0.12], [0, -0.25, -1], [0.9, -0.1, -0.5], 0.42, 0.6);
const FRONT2 = arm([0.045, 0.965, 0.262], [-0.75, -0.62, 0.05], [0, -0.2, -1], [0.9, -0.1, -0.5], 0.4, 0.4);
const CHEST = arm([0.115, 1.235, 0.195], [-0.93, 0.32, -0.02], [0, 0.05, -1], [0.9, -0.65, -0.1], 0.14, 1);
const POINT = arm([0.27, 1.34, 0.44], [0.25, 0.08, 1], [-0.35, -1, 0], [0.6, -0.9, -0.2], [0.02, 0.92, 0.98, 1, 0.75]);
const SIZE = arm([0.17, 1.14, 0.33], [-0.06, 0.28, 1], [-1, 0.05, 0], [0.8, -0.6, -0.5], 0.14);
const PRESS = arm([0.19, 1.13, 0.32], [-0.08, 0.05, 1], [-0.05, -1, 0.08], [0.9, -0.4, -0.4], 0.1);
const CHOP = arm([0.12, 1.17, 0.33], [-0.12, 0.2, 1], [-1, 0, 0], [0.8, -0.7, -0.4], 0.07);
const PLATE = arm([0.08, 1.06, 0.29], [-0.45, 0.05, 0.9], [0, 1, 0], [0.8, -0.6, -0.5], 0.12);
const HIPS = arm([0.215, 1.0, 0.085], [-0.45, -0.35, 0.8], [-1, 0, -0.35], [1, 0.05, -0.75], 0.3, 1);
const POCKET = arm([0.155, 1.0, 0.115], [-0.28, -0.95, 0.1], [-0.3, 0, -1], [0.75, 0, -0.9], 0.3, 1);
const FOLD_LOW = arm([-0.075, 1.15, 0.205], [-0.97, 0.12, -0.28], [0, 0.1, -1], [0.75, -0.75, 0.35], 0.35, 1);
const FOLD_HIGH = arm([-0.065, 1.195, 0.262], [-0.9, -0.05, -0.5], [-0.35, 0, -1], [0.75, -0.75, 0.35], 0.42, 1);
const RUB = arm([0.026, 1.13, 0.255], [-0.1, 0.8, 0.6], [-1, 0, 0], [0.9, -0.5, -0.2], 0.1, 0.6);
const BLOW = arm([0.05, 1.375, 0.185], [-0.32, 0.9, 0.2], [-0.45, 0.15, -1], [0.7, -0.9, 0.1], 0.5, 0.6);
const CHIN = arm([0.075, 1.385, 0.16], [-0.42, 0.9, -0.02], [-0.3, 0.1, -1], [0.35, -1, 0.35], [0.45, 0.75, 0.85, 0.9, 0.15], 1);
const PROP = arm([-0.05, 1.155, 0.2], [-1, 0.05, 0], [0, 0.15, -1], [0.7, -0.8, 0.2], 0.3, 1);
const BACK = arm([0.045, 0.94, -0.185], [-0.75, -0.6, -0.1], [0, 0.1, -1], [0.9, 0, -0.35], 0.45, 1);
const GRIP = arm([0.16, 1.1, 0.31], [-0.45, 0.02, 0.9], [-0.7, -0.4, -0.3], [0.8, -0.6, -0.5], [0.8, 0.82, 0.85, 0.9, 0.6]);
const WIPE = arm([0.05, 1.08, 0.29], [-0.6, 0.15, 0.8], [-0.7, 0.2, -0.5], [0.85, -0.55, -0.35], 0.62, 0.4);
const at = (p: Arm, x: number, y: number, z: number): Arm => { const q = p.slice(); q[0] += x; q[1] += y; q[2] += z; return q; };
const SIZE_OF = DOWN.length;

/** What the arms do for a while. `live` moves the goals: t since it began, 0..1 through it */
interface Act { l: Arm; r: Arm; long: number; /** Speed of the hands */ quick: number; /** Nods of the hands with the words (m) */ beat?: number; lean?: number; turn?: number; shrug?: number; bow?: number; live?: (t: number, k: number, l: Arm, r: Arm) => void; begin?: () => void }

const TAU = Math.PI * 2;
const { hypot, sin, cos, abs, min, max } = Math;
const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);

// One set of work space for all: people are moved one after another
const M = new Float64Array(BONES * 12), G = new Float64Array(BONES * 12), Q = new Float64Array(9), S = new Float64Array(9);
const euler = (yaw: number, pitch: number, roll: number, o = Q): Float64Array => {
  const a = cos(yaw), b = sin(yaw), c = cos(pitch), d = sin(pitch), e = cos(roll), f = sin(roll);
  o[0] = a * e + b * d * f; o[1] = -a * f + b * d * e; o[2] = b * c;
  o[3] = c * f; o[4] = c * e; o[5] = -d;
  o[6] = -b * e + a * d * f; o[7] = b * f + a * d * e; o[8] = a * c;
  return o;
};
/** Bone `b` on bone `p`, turned by R; (x, y, z) moves its joint */
function hang(b: number, p: number, R: Float64Array, x = 0, y = 0, z = 0): void {
  const i = b * 12, j = p * 12, dx = REST[b * 3] - REST[p * 3] + x, dy = REST[b * 3 + 1] - REST[p * 3 + 1] + y, dz = REST[b * 3 + 2] - REST[p * 3 + 2] + z;
  for (let r = 0; r < 3; r++) {
    const a = M[j + r * 3], c = M[j + r * 3 + 1], d = M[j + r * 3 + 2];
    for (let k = 0; k < 3; k++) M[i + r * 3 + k] = a * R[k] + c * R[k + 3] + d * R[k + 6];
    M[i + 9 + r] = a * dx + c * dy + d * dz + M[j + 9 + r];
  }
}
/** Bone `b` at a point, with its axes: x and y as given */
function set(b: number, px: number, py: number, pz: number, xx: number, xy: number, xz: number, yx: number, yy: number, yz: number): void {
  const i = b * 12;
  M[i] = xx; M[i + 3] = xy; M[i + 6] = xz; M[i + 1] = yx; M[i + 4] = yy; M[i + 7] = yz;
  M[i + 2] = xy * yz - xz * yy; M[i + 5] = xz * yx - xx * yz; M[i + 8] = xx * yy - xy * yx;
  M[i + 9] = px; M[i + 10] = py; M[i + 11] = pz;
}
/** Two bones from a joint to a goal; the knee or elbow goes towards `e`. Returns where the chain ends. */
const END = [0, 0, 0];
function reach(b: number, la: number, lb: number, sx: number, sy: number, sz: number, tx: number, ty: number, tz: number, ex: number, ey: number, ez: number, knee: number): void {
  let dx = tx - sx, dy = ty - sy, dz = tz - sz, L = hypot(dx, dy, dz) || 1e-6;
  dx /= L; dy /= L; dz /= L;
  L = clamp(L, abs(la - lb) + 0.02, (la + lb) * 0.9985);
  const k = ex * dx + ey * dy + ez * dz;
  ex -= dx * k; ey -= dy * k; ez -= dz * k;
  const m = hypot(ex, ey, ez) || 1;
  ex /= m; ey /= m; ez /= m;
  const ca = (la * la + L * L - lb * lb) / (2 * la * L), al = la * ca, up = la * Math.sqrt(max(0, 1 - ca * ca)), mx = sx + dx * al + ex * up, my = sy + dy * al + ey * up, mz = sz + dz * al + ez * up;
  END[0] = sx + dx * L; END[1] = sy + dy * L; END[2] = sz + dz * L;
  const hx = (dy * ez - dz * ey) * knee, hy = (dz * ex - dx * ez) * knee, hz = (dx * ey - dy * ex) * knee;
  set(b, sx, sy, sz, hx, hy, hz, (sx - mx) / la, (sy - my) / la, (sz - mz) / la);
  set(b + 1, mx, my, mz, hx, hy, hz, (mx - END[0]) / lb, (my - END[1]) / lb, (mz - END[2]) / lb);
}

/** Somebody who stands there and lives: breathes, shifts the weight, looks around, talks with both hands */
export class Person {
  readonly root = new THREE.Group();
  mood: PersonMood = 'idle';
  /** World point looked at, null = ahead */
  lookAt: THREE.Vector3 | null = null;
  /** World point shown with the hand now and then while talking */
  pointAt: THREE.Vector3 | null = null;
  readonly mesh: THREE.Mesh;
  private readonly body: Body;
  private readonly pos: THREE.BufferAttribute;
  private readonly nor: THREE.BufferAttribute;
  private readonly overall: boolean;
  private rnd: number;
  private t: number;
  private was: PersonMood | null = null;
  private act: Act = { l: DOWN, r: DOWN, long: 0, quick: 6 };
  private since = 0;
  private lastAct = '';
  /** Where the arms are, how fast they move, where they want to go: left, right */
  private readonly now = [new Float64Array(SIZE_OF), new Float64Array(SIZE_OF)];
  private readonly vel = [new Float64Array(SIZE_OF), new Float64Array(SIZE_OF)];
  private readonly goal: Arm[] = [DOWN.slice(), DOWN.slice()];
  /** Slow parts of the body, each with a speed: weight, turn, bow, shrug, head yaw, head pitch, head tilt, chest follows the look, brows */
  private readonly s = new Float64Array(9);
  private readonly sv = new Float64Array(9);
  private weight = 0;
  private weightAt = 0;
  private readonly foot = [{ x: 0.108, z: 0.01, yaw: 0.2, fx: 0.108, fz: 0.01, fy: 0.2, tx: 0.108, tz: 0.01, ty: 0.2, k: 1 }, { x: -0.108, z: 0, yaw: -0.2, fx: -0.108, fz: 0, fy: -0.2, tx: -0.108, tz: 0, ty: -0.2, k: 1 }];
  private stepAt = 0;
  private blink = 0;
  private blinkAt = 1;
  private nodAt = 2;
  private nod = 9;
  private nodBig = 1;
  private glance = [0, 0];
  private glanceAt = 0;
  private tiltTo = 0;
  private mouth = 0;
  private phrase = 0;
  private phraseAt = 0;
  private ragIn = false;
  private toolIn = false;
  private readonly tmp = new THREE.Vector3();

  constructor(look: PersonLook, seed = 0) {
    this.overall = look.outfit === 'overall';
    this.rnd = (Math.imul(Math.floor(seed * 1000) | 0, 2654435761) ^ 0x5bd1e995) >>> 0;
    for (let i = 0; i < 4; i++) this.random();
    const b = (this.body = bodyOf(buildOf(look, seed))), g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(b.pos), 3).setUsage(THREE.DynamicDrawUsage);
    this.nor = new THREE.BufferAttribute(new Float32Array(b.nor), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    g.setAttribute('normal', this.nor);
    g.setAttribute('color', new THREE.BufferAttribute(paint(b, palette(look, seed)), 3));
    g.setIndex(new THREE.BufferAttribute(b.index, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.25);
    this.mesh = new THREE.Mesh(g, PEOPLE_MATERIAL);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    const h = look.height ?? 1.75 * (look.woman ? 0.94 : 1) * (0.975 + 0.05 * this.random()), k = h / 1.75, wide = k * (0.97 + 0.09 * this.random());
    this.mesh.scale.set(wide, k, wide);
    this.root.add(this.mesh);
    this.t = this.random() * 100;
    this.weight = this.random() < 0.5 ? -1 : 1;
    this.blinkAt = this.random() * 3;
    for (const [i, f] of this.foot.entries()) { const s = i ? -1 : 1; f.x = f.tx = s * this.between(0.095, 0.145); f.z = f.tz = this.between(-0.05, 0.08); f.yaw = f.ty = s * this.between(0.08, 0.42); }
    for (const i of [0, 1]) this.now[i].set(DOWN);
    // Already at ease when first seen
    for (let i = 0; i < 40; i++) this.think(0.05);
    this.pose();
  }

  dispose(): void {
    this.root.removeFromParent();
    this.mesh.geometry.dispose();
  }

  /** Where the eyes are, in the world */
  eyes(out: THREE.Vector3): THREE.Vector3 { return out.set(0, EYE_Y, 0.05).applyMatrix4(this.mesh.matrixWorld); }

  update(dt: number): void {
    if (dt <= 0) return;
    dt = min(dt, 0.1);
    for (let n = Math.ceil(dt / 0.034), i = 0; i < n; i++) this.think(dt / n);
    this.pose();
  }

  private random(): number { this.rnd = (Math.imul(this.rnd, 1664525) + 1013904223) >>> 0; return ((this.rnd >>> 8) & 0xffffff) / 0x1000000; }
  private between(a: number, b: number): number { return a + (b - a) * this.random(); }
  /** Slow aimless drift, -1..1 */
  private drift(f: number, p: number): number { const t = this.t * f; return (sin(t + p) + 0.6 * sin(t * 1.73 + p * 2.3) + 0.35 * sin(t * 2.91 + p * 0.7)) / 1.95; }
  private toLocal(p: THREE.Vector3): THREE.Vector3 { this.mesh.updateWorldMatrix(true, false); return this.mesh.worldToLocal(this.tmp.copy(p)); }

  // ---------------------------------------------------------------- what to do next
  private choose(): Act {
    const m = this.mood, name = (list: Array<[string, number]>): string => {
      const left = list.filter((q) => q[0] !== this.lastAct);
      let v = this.random() * left.reduce((s, q) => s + q[1], 0);
      for (const q of left) if ((v -= q[1]) <= 0) return (this.lastAct = q[0]);
      return (this.lastAct = left[0][0]);
    };
    if (m === 'talk') return this.speak(name([['open', 3], ['one', 2.4], ['point', 2.6], ['count', 1.6], ['chest', 1.4], ['size', 1.5], ['press', 1.6], ['chop', 1.8], ['sweep', 2], ['low', 1.3], ['hip', 1.2]]));
    if (m === 'work') return this.labour(name([['wipe', 2], ['turn', 1.6], ['look', 1.4], ['tap', 1]]));
    return this.stand(name(this.overall ? [['down', 1.5], ['front', 1.2], ['folded', 2], ['hip', 1.6]] : m === 'idle' ? [['down', 1.6], ['front', 1.6], ['pocket', 2], ['rub', 0.8], ['back', 0.8], ['folded', 0.8]] : [['folded', 2.4], ['pocket', 2], ['front', 1.6], ['rub', 1.7], ['blow', 0.9], ['chin', 1.2], ['down', 0.8], ['hip', 0.6]]));
  }

  private speak(n: string): Act {
    const left = this.random() < 0.42, side = (l: Arm, r: Arm): Pick<Act, 'l' | 'r'> => (left ? { l: r, r: l } : { l, r }), calm = this.random(), rest = calm < 0.45 ? DOWN : calm < 0.75 ? at(FRONT, 0.05, 0.06, 0.02) : HIPS, sg = left ? 1 : -1;
    switch (n) {
      case 'open': { const w = this.between(-0.03, 0.09); return { l: at(OPEN, w, this.between(-0.04, 0.05), 0), r: at(OPEN, w, this.between(-0.04, 0.05), 0), long: this.between(1.5, 2.8), quick: 8, beat: 0.035, shrug: this.random() < 0.4 ? 0.022 : 0, bow: 0.05 }; }
      case 'one': return { ...side(rest, at(OPEN, 0.02, 0.06, 0.03)), long: this.between(1.4, 2.6), quick: 8, beat: 0.045, turn: -sg * 0.08 };
      case 'point': return this.show(rest, left);
      case 'count': {
        // One finger after the other of one hand, the other hand names them
        const many = this.random() < 0.5 ? 3 : 2, hold = arm([0.075, 1.2, 0.3], [-0.25, 0.95, 0.12], [-0.15, 0, -1], [0.75, -0.85, -0.2], [0.98, 0.98, 0.98, 0.98, 0.75]), tap = arm([0.115, 1.285, 0.335], [-0.97, 0.2, -0.02], [-0.1, -0.5, -1], [0.95, -0.4, -0.1], [0.12, 0.85, 0.9, 0.95, 0.35]);
        const long = many * this.between(0.85, 1.05) + 0.5;
        return { ...side(hold, tap), long, quick: 10, bow: 0.06, live: (_t, k, l, r) => {
          const h = left ? r : l, q = left ? l : r, now = min(many - 1, Math.floor(k * many * 1.02)), f = k * many * 1.02 - now;
          for (let i = 0; i < 4; i++) h[12 + i] = i <= now ? 0.04 : 0.95;
          q[0] = tap[0] - now * 0.016; q[1] = tap[1] + 0.045 * Math.exp(-(((f - 0.02) / 0.14) ** 2)) - now * 0.006;
        } };
      }
      case 'chest': return { ...side(calm < 0.6 ? DOWN : at(OPEN, 0, -0.06, -0.03), CHEST), long: this.between(1.3, 2.2), quick: 7, beat: 0.008, bow: 0.07 };
      case 'size': { const a = this.between(0.0, 0.05), b = this.between(0.17, 0.27); return { l: SIZE, r: SIZE, long: this.between(1.8, 2.6), quick: 8, live: (t, _k, l, r) => { const w = a + (b - a) * clamp((t - 0.45) / 0.6, 0, 1), y = 0.012 * sin(t * 7) * clamp(t - 1, 0, 1); for (const q of [l, r]) { q[0] = SIZE[0] - 0.07 + w; q[1] = SIZE[1] + 0.03 + w * 0.25 + y; } } }; }
      case 'press': return { l: PRESS, r: PRESS, long: this.between(1.6, 2.4), quick: 8, bow: 0.04, live: (t, _k, l, r) => { const y = 0.05 * Math.pow(max(0, cos(t * 5.2)), 2); l[1] = PRESS[1] + y; r[1] = PRESS[1] + y * 0.9; } };
      case 'chop': return { ...side(this.random() < 0.6 ? PLATE : rest, CHOP), long: this.between(1.6, 2.6), quick: 12, bow: 0.06, live: (t, _k, l, r) => { const q = left ? l : r, a = t * 4.6; q[1] = CHOP[1] + 0.09 * Math.pow(max(0, sin(a)), 1.5) + (abs(sin(a / 4)) - 0.5) * 0.03; } };
      case 'sweep': { const a = arm([0.0, 1.17, 0.35], [-0.2, 0.15, 1], [-0.5, 0.75, -0.2], [0.8, -0.6, -0.3], 0.12), b = arm([0.4, 1.25, 0.24], [0.75, 0.2, 0.75], [0.1, 0.9, 0.4], [0.6, -0.9, -0.5], 0.08); return { ...side(rest, a), long: this.between(1.9, 2.5), quick: 7.5, turn: sg * 0.3, live: (t, _k, l, r) => { const q = left ? l : r, e = clamp((t - 0.45) / 0.8, 0, 1), w = e * e * (3 - 2 * e); for (let i = 0; i < 12; i++) q[i] = a[i] + (b[i] - a[i]) * w; q[1] += 0.04 * sin(w * Math.PI); } }; }
      case 'hip': return { ...side(HIPS, at(OPEN, 0.0, 0.02, 0.02)), long: this.between(1.8, 2.8), quick: 7, beat: 0.04, lean: -sg };
      default: return { l: at(FRONT, 0, 0.09, 0.03), r: at(FRONT2, 0, 0.09, 0.03), long: this.between(1, 1.9), quick: 6, beat: 0.012 };
    }
  }

  /** Points at the place, with the arm on that side */
  private show(rest: Arm, left: boolean): Act {
    let x = this.between(0.15, 0.9) * (left ? 1 : -1), z = 1, y = 0.06;
    if (this.pointAt) { const p = this.toLocal(this.pointAt), l = hypot(p.x, p.z) || 1; x = p.x / l; z = p.z / l; y = clamp((p.y - 1.3) / l, -0.15, 0.3); left = x > 0; if (z < -0.25) { z = -0.25; x = Math.sign(x || 1) * 0.97; } }
    const o = left ? x : -x, l = hypot(o, y, z), a = arm([0.185 + (o / l) * 0.45, 1.385 + (y / l) * 0.45, 0.02 + (z / l) * 0.45], [o, y, z], [-z * 0.3, -1, o * 0.3], [0.5, -1, -0.3], [0.02, 0.9, 0.98, 1, 0.7]);
    return { l: left ? a : rest, r: left ? rest : a, long: this.between(1.6, 2.6), quick: 8.5, beat: 0.022, turn: (left ? 1 : -1) * clamp(Math.atan2(o, z), 0, 1.4) * 0.35 };
  }

  private stand(n: string): Act {
    const flip = this.random() < 0.5, side = (l: Arm, r: Arm): Pick<Act, 'l' | 'r'> => (flip ? { l: r, r: l } : { l, r }), long = this.between(4.5, 11);
    switch (n) {
      case 'folded': return { ...side(FOLD_LOW, FOLD_HIGH), long: long + 3, quick: 4.6 };
      case 'pocket': return { l: POCKET, r: this.random() < 0.75 ? POCKET : DOWN, long, quick: 4.5, shrug: 0.012 };
      case 'front': return { ...side(FRONT, FRONT2), long, quick: 4.5 };
      case 'back': return { ...side(BACK, at(BACK, 0, 0.02, -0.035)), long, quick: 3.8 };
      case 'chin': return { ...side(PROP, CHIN), long: this.between(4, 7), quick: 4.5, bow: 0.03 };
      case 'hip': return { ...side(HIPS, this.random() < 0.5 ? HIPS : DOWN), long, quick: 4.5 };
      case 'rub': { const f = this.between(9, 13); return { l: RUB, r: RUB, long: this.between(2.4, 4.5), quick: 9, shrug: 0.018, bow: 0.05, live: (t, _k, l, r) => { const a = 0.021 * sin(t * f) * (sin(t * 1.3) > -0.75 ? 1 : 0.1); for (const [q, k] of [[l, 1], [r, -1]] as const) { q[1] = RUB[1] + a * k * 0.8; q[2] = RUB[2] + a * k * 0.6; } } }; }
      case 'blow': return { l: BLOW, r: at(BLOW, 0.004, -0.008, 0.012), long: this.between(1.9, 3), quick: 5.5, shrug: 0.02, bow: 0.1 };
      default: return { l: DOWN, r: DOWN, long: long * 0.7, quick: 4 };
    }
  }

  private labour(n: string): Act {
    const rag = n === 'wipe';
    // First to the pocket for the other thing
    if (rag !== this.ragIn || rag === this.toolIn) {
      const pocketL = arm([0.18, 0.97, -0.14], [-0.2, -0.95, 0.1], [-0.6, 0, 0.8], [0.8, 0.1, -0.8], 0.6, 1), pocketR = arm([0.255, 0.87, 0.02], [-0.1, -1, 0.1], [-1, 0, 0], [0.7, 0.1, -0.8], 0.6, 1);
      this.lastAct = '';
      return { l: this.ragIn !== rag ? pocketL : DOWN, r: this.toolIn === rag ? pocketR : DOWN, long: 0.75, quick: 9, live: (t) => { if (t > 0.55) { this.ragIn = rag; this.toolIn = !rag; } } };
    }
    switch (n) {
      case 'wipe': { const f = this.between(5, 7.5); return { l: WIPE, r: at(WIPE, 0, 0.02, 0.03), long: this.between(3, 5.5), quick: 10, bow: 0.12, live: (t, _k, l, r) => { const a = t * f, k = sin(t * 0.9) > -0.6 ? 1 : 0.15; l[0] = WIPE[0] + 0.016 * sin(a) * k; l[1] = WIPE[1] + 0.02 * cos(a) * k; r[0] = WIPE[0] - 0.02 * sin(a) * k; r[1] = WIPE[1] + 0.02 - 0.024 * cos(a) * k; r[4] = 0.15 + 0.5 * sin(t * 1.7); } }; }
      // Turning a nut that somebody holds in the other hand
      case 'turn': return { l: at(PLATE, 0.01, 0.0, 0.02), r: GRIP, long: this.between(2.6, 4.4), quick: 9, bow: 0.16, live: (t, _k, _l, r) => { const a = 0.5 + 0.5 * sin(t * 4.2); r[0] = 0.08 + 0.09 * a; r[1] = 1.13 + 0.07 * a; r[3] = -0.9 + 0.9 * a; r[4] = 0.3 - 0.4 * a; } };
      case 'tap': return { l: at(PLATE, 0, -0.01, 0), r: at(GRIP, -0.03, 0.04, 0), long: this.between(1.8, 3), quick: 13, live: (t, _k, _l, r) => { r[1] = GRIP[1] + 0.02 + 0.05 * max(0, sin(t * 6)); } };
      default: return { l: this.random() < 0.5 ? HIPS : at(PLATE, 0.03, 0.12, 0), r: at(GRIP, 0, 0.15, -0.02), long: this.between(2, 3.6), quick: 6, bow: 0.06, live: (t, _k, _l, r) => { r[3] = -0.45 + 0.4 * sin(t * 1.8); r[4] = 0.25 + 0.3 * cos(t * 1.8); } };
    }
  }

  private spring(i: number, to: number, w: number, dt: number): void { const a = (to - this.s[i]) * w * w - 2 * w * this.sv[i]; this.sv[i] += a * dt; this.s[i] += this.sv[i] * dt; }

  private think(dt: number): void {
    this.t += dt;
    this.since += dt;
    const t = this.t, talk = this.mood === 'talk', work = this.mood === 'work';
    if (this.was !== this.mood) { if (this.was !== null) this.act.long = min(this.act.long, this.since + this.random() * (talk ? 0.15 : 0.9)); this.was = this.mood; }
    if (this.since >= this.act.long) {
      this.act = this.choose();
      this.since = 0;
      if (this.act.lean) this.weight = this.act.lean;
    }
    const A = this.act, k = min(1, this.since / A.long);
    for (let c = 0; c < SIZE_OF; c++) { this.goal[0][c] = A.l[c]; this.goal[1][c] = A.r[c]; }
    A.live?.(this.since, k, this.goal[0], this.goal[1]);
    // Words come in phrases with a breath between them
    if (t > this.phraseAt) { this.phrase = talk ? (this.phrase > 0 ? (this.random() < 0.75 ? 0 : 0.6) : this.between(0.7, 1)) : 0; this.phraseAt = t + (this.phrase > 0 ? this.between(0.9, 2.6) : this.between(0.12, 0.4)); }
    const vowel = 0.5 + 0.5 * sin(t * 17 + 3 * sin(t * 3.1)), loud = 0.55 + 0.45 * sin(t * 6.3 + 2 * sin(t * 2.3));
    this.mouth += (this.phrase * (0.12 + 0.88 * vowel * loud) - this.mouth) * min(1, dt * 26);
    const stress = Math.pow(max(0, sin(t * 4.9 + 1.4 * sin(t * 1.1))), 3) * this.phrase;
    for (const i of [0, 1]) {
      const p = this.now[i], v = this.vel[i], g = this.goal[i];
      g[0] += 0.006 * this.drift(1.1, i * 5 + 1); g[1] += 0.007 * this.drift(0.9, i * 3 + 2) - (A.beat ?? 0) * (stress - 0.3); g[2] += 0.006 * this.drift(1.3, i * 7 + 4);
      for (let c = 0; c < SIZE_OF; c++) {
        // The fingers trail behind a little
        const w = A.quick * (c < 3 ? 1 : c < 12 ? 1.15 : 0.95) * (i ? 1 : 0.94);
        v[c] += ((g[c] - p[c]) * w * w - 1.9 * w * v[c]) * dt;
        p[c] += v[c] * dt;
      }
      // Around the body, not through it
      const free = 1 - clamp(p[17], 0, 1);
      if (free > 0.02 && p[1] < 1.45) { const q = hypot(p[0] / 0.25, p[2] / 0.19); if (q < 1) { const e = 1 + (1 / max(q, 0.35) - 1) * free; p[0] *= e; p[2] *= e; } }
    }
    // Weight from one leg to the other; the free foot finds a new place
    if (t > this.weightAt) { this.weightAt = t + (talk ? this.between(1.8, 4.5) : this.between(3.5, 9)); this.weight = this.random() < 0.1 ? 0 : (this.weight > 0 ? -1 : 1) * this.between(0.65, 1); }
    if (t > this.stepAt) {
      const free = abs(this.s[0]) > 0.4;
      if (free) { const i = this.s[0] > 0 ? 1 : 0, s = i ? -1 : 1, f = this.foot[i]; if (f.k >= 1) { f.fx = f.x; f.fz = f.z; f.fy = f.yaw; f.tx = s * this.between(0.09, 0.165); f.tz = this.between(-0.08, 0.13); f.ty = s * this.between(0.08, 0.5); f.k = 0; } }
      this.stepAt = t + (!free ? 0.5 : talk ? this.between(1.8, 4.5) : this.between(5, 13));
    }
    for (const f of this.foot) if (f.k < 1) { f.k = min(1, f.k + dt / 0.42); const e = f.k * f.k * (3 - 2 * f.k); f.x = f.fx + (f.tx - f.fx) * e; f.z = f.fz + (f.tz - f.fz) * e; f.yaw = f.fy + (f.ty - f.fy) * e; }
    // The look: eyes first, then the head, then the shoulders
    let yaw = 0, pitch = 0.04;
    if (this.lookAt) { const p = this.toLocal(this.lookAt), d = hypot(p.x, p.z); yaw = Math.atan2(p.x, p.z); pitch = Math.atan2(EYE_Y - p.y, d); }
    if (work) { pitch = 0.36 + 0.08 * this.drift(0.7, 3); yaw = yaw * 0.15 + 0.12 * this.drift(0.5, 1); }
    if (t > this.glanceAt) { this.glanceAt = t + this.between(0.5, 2.6); this.glance = this.random() < 0.55 ? [0, 0] : [this.between(-0.13, 0.13), this.between(-0.05, 0.08)]; this.tiltTo = this.between(-0.07, 0.07); }
    yaw = clamp(yaw, -1.5, 1.5);
    if (t > this.nodAt) { this.nodAt = t + (this.mood === 'listen' ? this.between(2.2, 7) : talk ? this.between(1.2, 3.2) : this.between(8, 20)); this.nod = 0; this.nodBig = this.between(0.6, 1.15); }
    this.nod += dt;
    const nod = this.nod < 1.1 ? 0.115 * this.nodBig * sin(this.nod * 10.5) ** 2 * Math.exp(-this.nod * 1.7) : 0;
    this.spring(0, this.weight, 2.7, dt);
    this.spring(1, (A.turn ?? 0) + (talk ? 0.09 : 0.03) * this.drift(0.8, 2), 4.2, dt);
    this.spring(2, (A.bow ?? 0) + 0.02 * this.drift(0.5, 5) + (talk ? 0.035 * stress : 0), 4.5, dt);
    this.spring(3, (A.shrug ?? 0) + 0.004 * sin(t * 1.5), 6, dt);
    this.spring(4, yaw, talk ? 6.5 : 5, dt);
    this.spring(5, clamp(pitch, -0.5, 0.75) + nod + (talk ? 0.07 * stress + 0.03 * this.drift(1.6, 4) : 0.02 * this.drift(0.4, 4)), 8, dt);
    this.spring(6, this.tiltTo * (talk ? 1.2 : 1), 3, dt);
    this.spring(7, yaw * 0.3, 3, dt);
    this.spring(8, talk ? stress * 0.9 + 0.25 * this.drift(0.9, 6) : 0, 11, dt);
    this.blink += dt;
    if (this.blink > this.blinkAt) { this.blink = 0; this.blinkAt = this.random() < 0.15 ? 0.32 : this.between(1.8, 5.5); }
  }

  // ---------------------------------------------------------------- from the numbers to the bones to the skin
  private pose(): void {
    const s = this.s, t = this.t, breath = sin(t * 1.55), w = s[0], yaw = s[4], turn = s[1] + s[7], hx = w * 0.05, bow = s[2];
    // The hips sink until both feet reach the ground
    let hy = 0.95;
    const roll = w * 0.06, legs = (THIGH + SHIN) * 0.9965, ankles: number[][] = [];
    for (const i of [0, 1]) {
      const f = this.foot[i], sg = i ? -1 : 1, lift = f.k < 1 ? 0.028 * sin(f.k * Math.PI) : 0, a = [f.x, 0.08 + lift, f.z], jx = hx + sg * REST[B.leg * 3], jy = -0.03 + sg * REST[B.leg * 3] * sin(roll), dx = a[0] - jx, dz = a[2] - 0.0;
      ankles.push(a);
      if (f.k >= 1 && !(w * sg < -0.35)) hy = min(hy, a[1] + Math.sqrt(max(0.3, legs * legs - dx * dx - dz * dz)) - jy);
    }
    hy -= 0.002 + 0.002 * breath;
    euler(turn * 0.35, 0.02 + bow * 0.25, roll);
    M.set(Q, 0); M[9] = hx; M[10] = hy; M[11] = -bow * 0.05;
    hang(B.spine, B.hips, euler(turn * 0.25, bow * 0.35, -roll * 0.9));
    hang(B.chest, B.spine, euler(turn * 0.4, bow * 0.4 - 0.012 * breath, -roll * 0.55 + 0.012 * this.drift(0.45, 9)));
    // The head keeps looking there however the body turns
    const left = yaw - turn, down = s[5] - bow * 0.85;
    hang(B.neck, B.chest, euler(left * 0.38, down * 0.35, s[6] * 0.5 + roll * 0.2));
    hang(B.head, B.neck, euler(left * 0.62, down * 0.65, s[6] * 0.5 + roll * 0.25));
    hang(B.jaw, B.head, euler(0, this.mouth * 0.15, 0), 0, 0, 0);
    const shut = this.blink < 0.17 ? sin((this.blink / 0.17) * Math.PI) : 0, gx = this.glance[0], gy = this.glance[1];
    hang(B.lid, B.head, euler(0, clamp(gy * 0.5 + max(0, down) * 0.12 + shut * 0.95, -0.08, 0.98), 0));
    hang(B.eyeL, B.head, euler(gx, gy, 0));
    hang(B.eyeR, B.head, euler(gx, gy, 0));
    hang(B.brow, B.head, euler(0, 0, 0), 0, 0.0042 * s[8], 0);
    for (const i of [0, 1]) this.limb(i, i ? -1 : 1, s[3] + 0.0025 * breath);
    for (const i of [0, 1]) {
      const b = B.leg + i * 3, f = this.foot[i], a = ankles[i], h = 0, dx = REST[b * 3] - REST[h], dy = REST[b * 3 + 1] - REST[h + 1], dz = REST[b * 3 + 2] - REST[h + 2], fx = sin(f.yaw), fz = cos(f.yaw), heel = f.k < 1 ? sin(f.k * Math.PI) : 0;
      reach(b, THIGH, SHIN, M[0] * dx + M[1] * dy + M[2] * dz + M[9], M[3] * dx + M[4] * dy + M[5] * dz + M[10], M[6] * dx + M[7] * dy + M[8] * dz + M[11], a[0], a[1], a[2], fx, 0.02, fz, -1);
      euler(f.yaw, 0.35 * heel, 0);
      // The sole stays flat on the ground even where the leg does not quite reach
      M.set(Q, (b + 2) * 12);
      M[(b + 2) * 12 + 9] = END[0]; M[(b + 2) * 12 + 10] = max(a[1], min(END[1], a[1] + 0.02)); M[(b + 2) * 12 + 11] = END[2];
    }
    if (this.overall) this.things();
    this.skin();
  }

  private limb(i: number, s: number, shrug: number): void {
    const p = this.now[i], b = B.arm + i * ARM, c = B.chest * 12, cx = REST[B.chest * 3], cy = REST[B.chest * 3 + 1], cz = REST[B.chest * 3 + 2];
    const px = (x: number, y: number, z: number, r: number): number => M[c + r * 3] * (x - cx) + M[c + r * 3 + 1] * (y - cy) + M[c + r * 3 + 2] * (z - cz) + M[c + 9 + r], dir = (x: number, y: number, z: number, r: number): number => M[c + r * 3] * x + M[c + r * 3 + 1] * y + M[c + r * 3 + 2] * z;
    // A raised arm lifts the shoulder with it
    const up = clamp((p[1] - 1.1) * 0.06, 0, 0.022), sx = REST[b * 3] - s * up * 0.5, sy = REST[b * 3 + 1] + shrug + up, sz = REST[b * 3 + 2] + clamp(p[2] * 0.05, -0.01, 0.022);
    reach(b, UPPER, FORE, px(sx, sy, sz, 0), px(sx, sy, sz, 1), px(sx, sy, sz, 2), px(s * p[0], p[1], p[2], 0), px(s * p[0], p[1], p[2], 1), px(s * p[0], p[1], p[2], 2), dir(s * p[9], p[10], p[11], 0), dir(s * p[9], p[10], p[11], 1), dir(s * p[9], p[10], p[11], 2), 1);
    // Fingers: as asked, but never bent further from the forearm than a wrist allows
    const f = (b + 1) * 12, ax = -M[f + 1], ay = -M[f + 4], az = -M[f + 7];
    let fx = dir(s * p[3], p[4], p[5], 0), fy = dir(s * p[3], p[4], p[5], 1), fz = dir(s * p[3], p[4], p[5], 2), l = hypot(fx, fy, fz) || 1;
    fx /= l; fy /= l; fz /= l;
    const d = fx * ax + fy * ay + fz * az;
    if (d < 0.58) { const k = Math.sqrt((1 - 0.58 * 0.58) / max(1e-4, 1 - d * d)); fx = ax * 0.58 + (fx - ax * d) * k; fy = ay * 0.58 + (fy - ay * d) * k; fz = az * 0.58 + (fz - az * d) * k; }
    let nx = -s * dir(s * p[6], p[7], p[8], 0), ny = -s * dir(s * p[6], p[7], p[8], 1), nz = -s * dir(s * p[6], p[7], p[8], 2);
    const e = nx * fx + ny * fy + nz * fz;
    nx -= fx * e; ny -= fy * e; nz -= fz * e;
    l = hypot(nx, ny, nz);
    if (l < 1e-3) { nx = M[f]; ny = M[f + 3]; nz = M[f + 6]; l = 1; }
    set(b + 2, END[0], END[1], END[2], nx / l, ny / l, nz / l, -fx, -fy, -fz);
    for (let q = 0; q < 4; q++) { const a = clamp(p[12 + q], -0.05, 1.05); hang(b + 3 + q * 2, b + 2, euler(0, 0, -s * a * 1.35)); hang(b + 4 + q * 2, b + 3 + q * 2, euler(0, 0, -s * a * 1.6)); }
    const a = clamp(p[16], 0, 1);
    hang(b + 11, b + 2, euler(0, a * 0.35, -s * a * 0.75));
    hang(b + 12, b + 11, euler(0, a * 0.5, -s * a * 0.7));
  }

  /** Rag and spanner: in the hand or in the pocket */
  private things(): void {
    const put = (b: number, p: number, x: number, y: number, z: number, R: Float64Array): void => { const j = p * 12, i = b * 12, dx = x - REST[p * 3], dy = y - REST[p * 3 + 1], dz = z - REST[p * 3 + 2]; for (let r = 0; r < 3; r++) M[i + 9 + r] = M[j + r * 3] * dx + M[j + r * 3 + 1] * dy + M[j + r * 3 + 2] * dz + M[j + 9 + r]; M.set(R, i); };
    const L = B.arm + 2, R = B.arm + ARM + 2, l = [REST[L * 3], REST[L * 3 + 1], REST[L * 3 + 2]], r = [REST[R * 3], REST[R * 3 + 1], REST[R * 3 + 2]];
    // Cloth hangs down whatever the hand does
    if (this.ragIn) put(B.rag, L, l[0] - 0.024, l[1] - 0.09, l[2], euler(0.5, 0.12 * this.drift(3, 1), 0.15 * this.drift(2.6, 4), S));
    else put(B.rag, B.hips, 0.13, 0.955, -0.15, euler(0.25, -0.1, 0, S));
    if (this.toolIn) { const j = R * 12; put(B.tool, R, r[0] + 0.027, r[1] - 0.09, r[2] + 0.055, M.subarray(j, j + 9) as Float64Array); }
    else put(B.tool, B.hips, -0.185, 0.905, 0.04, euler(0, -1.45, 0.05, S));
  }

  private skin(): void {
    for (let b = 0; b < BONES; b++) {
      const i = b * 12, x = REST[b * 3], y = REST[b * 3 + 1], z = REST[b * 3 + 2];
      for (let k = 0; k < 9; k++) G[i + k] = M[i + k];
      for (let r = 0; r < 3; r++) G[i + 9 + r] = M[i + 9 + r] - M[i + r * 3] * x - M[i + r * 3 + 1] * y - M[i + r * 3 + 2] * z;
    }
    const b = this.body, P = b.pos, N = b.nor, W = b.w, p = this.pos.array as Float32Array, n = this.nor.array as Float32Array;
    for (let v = 0, o = 0; v < b.n; v++, o += 3) {
      const i = b.a[v] * 12, w = W[v], x = P[o], y = P[o + 1], z = P[o + 2], q = N[o], r = N[o + 1], s = N[o + 2];
      if (w > 0.999) {
        p[o] = G[i] * x + G[i + 1] * y + G[i + 2] * z + G[i + 9]; p[o + 1] = G[i + 3] * x + G[i + 4] * y + G[i + 5] * z + G[i + 10]; p[o + 2] = G[i + 6] * x + G[i + 7] * y + G[i + 8] * z + G[i + 11];
        n[o] = G[i] * q + G[i + 1] * r + G[i + 2] * s; n[o + 1] = G[i + 3] * q + G[i + 4] * r + G[i + 5] * s; n[o + 2] = G[i + 6] * q + G[i + 7] * r + G[i + 8] * s;
        continue;
      }
      const j = b.b[v] * 12, u = 1 - w;
      for (let c = 0; c < 3; c++) {
        const e = c * 3, m0 = G[i + e] * w + G[j + e] * u, m1 = G[i + e + 1] * w + G[j + e + 1] * u, m2 = G[i + e + 2] * w + G[j + e + 2] * u;
        p[o + c] = m0 * x + m1 * y + m2 * z + G[i + 9 + c] * w + G[j + 9 + c] * u;
        n[o + c] = m0 * q + m1 * r + m2 * s;
      }
    }
    this.pos.needsUpdate = this.nor.needsUpdate = true;
  }
}

/** Everybody in the village and in the crew looks different, but the same on every screen */
export function anyLook(seed: number): PersonLook {
  const q = (k: number, n: number): number => { let h = Math.imul(seed * 31 + k * 977 + 7, 374761393); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) % n; }, woman = q(1, 10) < 3;
  return {
    coat: [0x2f5d8a, 0x54704a, 0x8a6a35, 0x39424e, 0x7c3f2c, 0x4a5f6b, 0x6b5a7a, 0xa3702e, 0x2e4f49][(seed + q(2, 3) * 3) % 9], trousers: [0x2a2d33, 0x3b4048, 0x4a4236, 0x2c3a4c, 0x3f3a35][q(3, 5)],
    hair: woman ? [0x2a1a12, 0x4a2c18, 0x6b4526, 0x1c1614][q(4, 4)] : [0x1c1614, 0x2a1d15, 0x3d2a1c, 0x6d6a66, 0x55402c][q(4, 5)], skin: [0xd9a583, 0xcf9874, 0xe0b090, 0xc48a66][q(5, 4)],
    hat: woman ? (q(6, 3) ? 'beanie' : 'none') : (['beanie', 'cap', 'beanie', 'none'] as const)[q(6, 4)], hatColor: [0x7a2f2a, 0x2f4a5e, 0x4d5a3a, 0x3a3a40, 0x9a6a2c, 0x5a4636][q(7, 6)], beard: !woman && q(8, 5) < 2, woman
  };
}
