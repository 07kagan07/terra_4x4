import * as THREE from 'three';
import type { VehicleSpec } from './specs';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Metres from the middle of the helicopter down to its hook, and from the ring of the slings down to the middle of the truck */
export const BELLY = 1.75;
export const RING = 4.3;
const ROTOR_Y = 2.55, ROTOR_R = 10.6, BLADES = 5;

/** [z, middle y, half width, half height] */
type Ring = [number, number, number, number];
/** A closed skin over oval rings; u runs along z, v around, beginning at the bottom */
function loft(rings: Ring[], power: number, round = 40): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], z0 = rings[rings.length - 1][0], z1 = rings[0][0];
  for (const [z, y, w, h] of rings) for (let k = 0; k <= round; k++) {
    const a = (k / round) * Math.PI * 2 - Math.PI / 2, c = Math.cos(a), s = Math.sin(a), e = 2 / power;
    pos.push(Math.sign(c) * Math.abs(c) ** e * w, y + Math.sign(s) * Math.abs(s) ** e * h, z);
    uv.push((z - z0) / (z1 - z0), k / round);
  }
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < round; k++) {
    const a = i * (round + 1) + k, b = a + round + 1;
    idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const at = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry =>
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));

const HULL: Ring[] = [
  [6.32, -0.62, 0.02, 0.02], [6.26, -0.6, 0.34, 0.3], [6.05, -0.52, 0.66, 0.6], [5.7, -0.4, 0.92, 0.88], [5.2, -0.24, 1.1, 1.1], [4.5, -0.08, 1.21, 1.24], [3.6, 0, 1.25, 1.3],
  [1.5, 0, 1.25, 1.3], [-1, 0, 1.25, 1.3], [-3, 0.02, 1.24, 1.28], [-4, 0.2, 1.08, 1.08], [-5, 0.48, 0.78, 0.8], [-6, 0.7, 0.54, 0.57], [-8, 0.86, 0.42, 0.44], [-11.2, 1.04, 0.27, 0.3], [-11.6, 1.06, 0.02, 0.05]
];

/** Paint, windows and door lines, unrolled like the skin */
function paint(): THREE.CanvasTexture {
  const c = document.createElement('canvas'), W = (c.width = 2048), H = (c.height = 1024), g = c.getContext('2d')!;
  const X = (z: number): number => ((z + 11.6) / 17.92) * W, Y = (v: number): number => (1 - v) * H;
  g.fillStyle = '#e9e6de'; g.fillRect(0, 0, W, H);
  // Belly dark, a red band along both sides; v = .25 and .75 are the middle of the sides
  g.fillStyle = '#3b4248'; g.fillRect(0, Y(0.13), W, H); g.fillRect(0, 0, W, Y(0.87));
  g.fillStyle = '#b3261c'; g.fillRect(0, Y(0.225), W, H * 0.095); g.fillRect(0, Y(0.87), W, H * 0.095);
  g.fillRect(X(-9.6), 0, X(-8.9) - X(-9.6), H);
  const pane = (z: number, w: number, v0: number, v1: number, r = 14): void => {
    for (const [a, b] of [[v0, v1], [1 - v1, 1 - v0]]) {
      g.beginPath(); g.roundRect(X(z), Y(b), (w / 17.92) * W, (b - a) * H, r);
      const s = g.createLinearGradient(0, Y(b), 0, Y(a)); s.addColorStop(0, '#2b3a45'); s.addColorStop(1, '#10171c');
      g.fillStyle = s; g.fill(); g.strokeStyle = '#6c7378'; g.lineWidth = 3; g.stroke();
    }
  };
  // The unrolled sides mirror each other around v = .5 (the roof)
  for (let i = 0; i < 5; i++) pane(-2.6 + i * 1.05, 0.55, 0.285, 0.365, 26);
  pane(3.35, 0.85, 0.26, 0.38); pane(4.4, 0.75, 0.24, 0.385); pane(5.28, 0.72, 0.25, 0.375);
  g.fillStyle = '#17212a'; g.fillRect(X(4.55), Y(0.605), X(6.02) - X(4.55), H * 0.21);
  g.fillStyle = '#c8c5bd'; for (const v of [0.46, 0.5, 0.54]) g.fillRect(X(4.55), Y(v) - 4, X(6.02) - X(4.55), 8);
  g.strokeStyle = 'rgba(40,46,50,.55)'; g.lineWidth = 3;
  for (const v of [0.18, 0.62]) g.strokeRect(X(2), Y(v + 0.2), X(3.2) - X(2), H * 0.2);
  for (let z = -11; z < 6; z += 1.6) { g.globalAlpha = 0.22; g.beginPath(); g.moveTo(X(z), 0); g.lineTo(X(z), H); g.stroke(); }
  g.globalAlpha = 1;
  g.fillStyle = '#fff'; g.font = '700 62px "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('TERRA HAVA', X(-0.6), Y(0.178));
  g.save(); g.translate(X(-0.6), Y(0.822)); g.rotate(Math.PI); g.fillText('TERRA HAVA', 0, 0); g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Where the four slings are fastened to a truck, in the world */
export function slingPoints(s: VehicleSpec, p: THREE.Vector3, q: THREE.Quaternion, out: THREE.Vector3[]): THREE.Vector3[] {
  out.forEach((v, i) => v.set((i & 1 ? 1 : -1) * (s.width / 2 - 0.02), s.groundClearance - s.cgHeight + 0.3, i & 2 ? s.wheelbase * (1 - s.frontWeightBias) - 0.5 : 0.5 - s.wheelbase * s.frontWeightBias).applyQuaternion(q).add(p));
  return out;
}

/** Where it is: height counts from the middle of the cabin */
export interface HeliPose { x: number; y: number; z: number; yaw: number; pitch: number; roll: number; /** Metres of rope that are out */ rope: number }

/** A transport helicopter with a rope, a ring and four slings. Nose along +z like the trucks. */
export class Helicopter {
  readonly root = new THREE.Group();
  private readonly rotor = new THREE.Group();
  private readonly tail = new THREE.Group();
  private readonly beacon: THREE.Mesh;
  private readonly rope: THREE.Mesh;
  private readonly ring: THREE.Mesh;
  private readonly legs: THREE.Mesh[] = [];
  private readonly parts: THREE.Object3D[] = [];
  private readonly own: Array<{ dispose(): void }> = [];
  private time = 0;
  readonly hook = new THREE.Vector3();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private static readonly DOWN = new THREE.Vector3(0, -1, 0);

  constructor(private readonly scene: THREE.Scene) {
    const map = paint();
    const skin = new THREE.MeshStandardMaterial({ map, roughness: 0.42, metalness: 0.15 });
    const grey = new THREE.MeshStandardMaterial({ color: 0x2a2e31, roughness: 0.7, metalness: 0.3 });
    const red = new THREE.MeshStandardMaterial({ color: 0xb3261c, roughness: 0.45, metalness: 0.15 });
    const white = new THREE.MeshStandardMaterial({ color: 0xe9e6de, roughness: 0.45, metalness: 0.15 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x4d5256, roughness: 0.5, metalness: 0.7 });
    const blur = new THREE.MeshBasicMaterial({ color: 0x15181a, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false });
    const lamp = new THREE.MeshBasicMaterial({ color: 0xff2a1a });
    this.own.push(map, skin, grey, red, white, steel, blur, lamp);
    const add = (to: THREE.Object3D, g: THREE.BufferGeometry | THREE.BufferGeometry[], m: THREE.Material, shadow = true): THREE.Mesh => {
      let one: THREE.BufferGeometry;
      if (Array.isArray(g)) { const flat = g.map((q) => (q.index ? q.toNonIndexed() : q)); one = mergeGeometries(flat)!; for (const q of [...g, ...flat]) q.dispose(); } else one = g;
      const mesh = new THREE.Mesh(one, m);
      mesh.castShadow = shadow;
      this.own.push(one);
      to.add(mesh);
      return mesh;
    };
    const box = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);
    const rod = (r: number, l: number, n = 10): THREE.BufferGeometry => new THREE.CylinderGeometry(r, r, l, n);

    add(this.root, loft(HULL, 2.6), skin);
    // Engines over the cabin, fin and stabiliser
    add(this.root, [
      loft([[3.5, 1.5, 0.1, 0.1], [3.3, 1.5, 0.62, 0.34], [2.6, 1.55, 0.8, 0.5], [0, 1.6, 0.8, 0.56], [-1.8, 1.5, 0.68, 0.5], [-3.6, 1.15, 0.3, 0.3], [-3.8, 1.1, 0.02, 0.02]], 2.8, 24),
      at(box(3.6, 0.09, 0.8), 0, 1, -9.9)
    ], white);
    add(this.root, at(box(0.2, 2.7, 1.05), 0, 2.15, -11.65, -0.42), red);
    add(this.root, [
      // Intakes, exhausts, mast, wheels and their struts, frame of the hook
      ...[-1, 1].flatMap((s) => [
        at(rod(0.27, 0.14, 18), s * 0.42, 1.6, 3.42, Math.PI / 2), at(rod(0.17, 0.5, 14), s * 0.88, 1.7, -0.6, 0, 0, Math.PI / 2 - s * 0.3),
        at(rod(0.42, 0.3, 18), s * 1.75, -1.75, -1.6, 0, 0, Math.PI / 2), at(rod(0.055, 1.05), s * 1.42, -1.25, -1.6, 0, 0, s * 0.75), at(rod(0.05, 0.9), s * 1.4, -1.6, -1.1, 0.5, 0, s * 1.2),
        at(rod(0.27, 0.16, 16), s * 0.16, -1.92, 3.9, 0, 0, Math.PI / 2)
      ]),
      at(rod(0.06, 0.8), 0, -1.55, 3.9), at(rod(0.17, 0.6, 14), 0, 2.3, 0), at(rod(0.42, 0.2, 18), 0, ROTOR_Y - 0.03, 0), at(rod(0.12, 0.45), 0, -1.45, 0)
    ], grey);
    for (const s of [-1, 1]) add(this.root, at(new THREE.CapsuleGeometry(0.36, 2.6, 6, 14), s * 1.42, -0.72, 0.4, Math.PI / 2), white);

    const blades: THREE.BufferGeometry[] = [];
    for (let i = 0; i < BLADES; i++) {
      const g = box(0.5, 0.045, ROTOR_R - 0.6);
      at(g, 0, 0, ROTOR_R / 2 + 0.3, -0.045);
      blades.push(at(g, 0, 0, 0, 0, (i / BLADES) * Math.PI * 2));
    }
    this.rotor.position.y = ROTOR_Y;
    add(this.rotor, blades, grey);
    add(this.rotor, at(new THREE.CircleGeometry(ROTOR_R, 48), 0, 0.22, 0, -Math.PI / 2), blur, false);
    this.root.add(this.rotor);
    this.tail.position.set(0.32, 3.15, -12.1);
    add(this.tail, [0, 1, 2].map((i) => at(box(0.04, 3.7, 0.22), 0, 0, 0, (i / 3) * Math.PI)), grey);
    add(this.tail, at(new THREE.CircleGeometry(1.86, 28), 0, 0, 0, 0, Math.PI / 2), blur, false);
    this.root.add(this.tail);
    this.beacon = add(this.root, at(new THREE.SphereGeometry(0.1, 10, 8), 0, -1.36, 1.6), lamp, false);

    // Rope and slings live in the world, not in the frame of the helicopter
    const line = new THREE.CylinderGeometry(1, 1, 1, 6);
    this.own.push(line);
    const strand = (r: number): THREE.Mesh => { const m = new THREE.Mesh(line, steel); m.scale.set(r, 1, r); m.frustumCulled = false; this.parts.push(m); return m; };
    this.rope = strand(0.035);
    for (let i = 0; i < 4; i++) this.legs.push(strand(0.026));
    const ring = new THREE.TorusGeometry(0.2, 0.05, 8, 18);
    this.own.push(ring);
    this.ring = new THREE.Mesh(ring, steel);
    this.parts.push(this.ring);
    scene.add(this.root, ...this.parts);
  }

  private span(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3): void {
    this.b.subVectors(b, a);
    const l = this.b.length();
    m.position.addVectors(a, b).multiplyScalar(0.5);
    m.scale.y = l;
    m.quaternion.setFromUnitVectors(Helicopter.DOWN, this.b.multiplyScalar(1 / Math.max(1e-4, l)));
  }

  /** `ring` is where the rope ends; `corners` hold the slings when a truck hangs on them */
  update(dt: number, p: HeliPose, ring: THREE.Vector3, corners: THREE.Vector3[] | null): void {
    this.time += dt;
    this.root.position.set(p.x, p.y, p.z);
    this.root.rotation.set(p.pitch, p.yaw, p.roll, 'YXZ');
    // Slower than in life on purpose: a real one would only flicker on a screen
    this.rotor.rotation.y = this.time * 17;
    this.tail.rotation.x = this.time * 41;
    this.beacon.visible = this.time % 1 < 0.12;
    this.root.updateMatrixWorld();
    this.hook.set(0, -BELLY, 0).applyMatrix4(this.root.matrixWorld);
    this.span(this.rope, this.hook, ring);
    this.ring.position.copy(ring);
    this.ring.rotation.y = p.yaw;
    this.legs.forEach((l, i) => {
      // Without a truck they hang down together
      if (corners) this.a.copy(corners[i]);
      else this.a.set(ring.x + (i & 1 ? 0.09 : -0.09), ring.y - 2.2, ring.z + (i & 2 ? 0.09 : -0.09));
      this.span(l, ring, this.a);
    });
  }

  dispose(): void {
    this.scene.remove(this.root, ...this.parts);
    for (const o of this.own) o.dispose();
  }
}
