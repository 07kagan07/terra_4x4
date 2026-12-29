import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { OPEN, type SosTree } from '../../server/sos.mjs';
import type { Obstacle } from '../physics/tireContactTypes';
import type { VehiclePhysics } from '../physics/vehiclePhysics';
import type { WinchAnchor } from '../world/testBenchTerrain';
import type { GameWorld } from '../world/worldTypes';

/** Turning force that the root holds back (N m), and how slowly the trunk follows the rest */
const HOLD = 7000, DRAG = 480000, FASTEST = 0.05;
/** Where it comes to rest beside the road: turned by so much, and so far out (m) */
const REST = 1.45, OUT = 2.3;

const tint = (g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry => {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
};
const noise = (i: number, k: number): number => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };

/** Lies along +z, the root at 0 */
function model(len: number): THREE.BufferGeometry {
  const o: THREE.BufferGeometry[] = [tint(new THREE.CylinderGeometry(0.17, 0.36, len, 12, 5).rotateX(Math.PI / 2).translate(0, 0.34, len / 2), 0x5a4331)];
  // The torn-out root plate
  o.push(tint(new THREE.CylinderGeometry(1, 0.8, 0.35, 11).rotateX(Math.PI / 2).translate(0, 0.62, -0.15), 0x3b2c20));
  for (let i = 0; i < 9; i++) { const a = i * 0.7; o.push(tint(new THREE.CylinderGeometry(0.03, 0.08, 0.9, 5).rotateZ(a).translate(-Math.sin(a) * 1.1, 0.62 + Math.cos(a) * 1.1, -0.2), 0x4a3728)); }
  // The crown: ragged whorls of boughs, pressed flat below, with snow on what looks up
  const green = new THREE.Color(0x2b4a31), dark = new THREE.Color(0x1d3323), snow = new THREE.Color(0xeef2f5), c = new THREE.Color(), RIM = 34, N = 17;
  for (let k = 0; k < N; k++) {
    const t = 0.24 + (k / N) * 0.76, r = (1.5 * (1.12 - t) + 0.24) * (0.82 + noise(k, 5) * 0.36), h = r * 0.62 + 0.2, z = t * len, pos: number[] = [], col: number[] = [];
    const rim = Array.from({ length: RIM }, (_, i) => { const v = (i / RIM) * Math.PI * 2 + noise(k, 9), far = r * (i & 1 ? 0.6 + noise(i, k + 20) * 0.15 : 0.75 + noise(i, k) * 0.4), y = Math.cos(v) * far; return [Math.sin(v) * far * 1.12, Math.max(-0.3, y * 0.92), (i & 1 ? 0.2 : -0.12) * r]; });
    for (let i = 0; i < RIM; i++) {
      const p = rim[i], q = rim[(i + 1) % RIM], up = (p[1] + q[1]) / 2 / r;
      pos.push(0, 0, h, p[0], p[1], p[2], q[0], q[1], q[2]);
      const white = up > 0.35 && noise(i >> 1, k + 40) > 0.55;
      for (const [x, y] of [[0, 0], p, q]) { c.copy(white && (x || y) ? snow : y < 0 ? dark : green).offsetHSL(0, 0, (noise(i + k * 7, 3) - 0.5) * 0.05); col.push(c.r, c.g, c.b); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    o.push(g.translate(0, 0.4, z - h * 0.3));
  }
  return mergeGeometries(o, false)!;
}

/** A tree across the road that swings aside around its root when a winch pulls at it */
export class FallenTree {
  readonly anchor: WinchAnchor;
  readonly solid: Obstacle[] = [];
  readonly len: number;
  readonly root: { x: number; z: number };
  /** Turned by so much: signed, 0 = as it fell */
  angle = 0;
  /** Drawn angle, follows softly what friends do */
  private shown = 0;
  /** 0 = on the road .. 1 = rolled down beside it */
  private roll = 0;
  private readonly out: { x: number; z: number };
  private readonly mesh: THREE.Mesh;
  private readonly start: number;
  private readonly tip = new THREE.Vector3();
  private readonly hook = new THREE.Vector3();

  constructor(private readonly scene: THREE.Scene, private readonly world: GameWorld, readonly def: SosTree, readonly i: number) {
    const [x, z, heading, hw, side] = def, nx = Math.cos(heading) * side, nz = -Math.sin(heading) * side, off = hw + 1.7;
    this.root = { x: x + nx * off, z: z + nz * off };
    this.out = { x: nx * OUT, z: nz * OUT };
    this.start = Math.atan2(-nx, -nz);
    this.len = off + hw + 1.6;
    this.anchor = { id: `sos-${i}`, position: new THREE.Vector3(), kind: 'tree' };
    this.mesh = new THREE.Mesh(model(this.len), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }));
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    scene.add(this.mesh);
    for (let d = 0.2; d < this.len; d += 0.62) this.solid.push({ x: 0, z: 0, yMin: 0, yMax: 0, radius: 0.36 - 0.14 * (d / this.len), hx: 0, hz: 0, cos: 1, sin: 0 });
    world.winchAnchors.push(this.anchor);
    this.place();
  }

  /** Middle of the road beside it */
  get at(): { x: number; z: number } { return { x: this.def[0], z: this.def[1] }; }

  private place(): void {
    const e = this.roll * this.roll * (3 - 2 * this.roll), a = this.start + this.shown + (Math.sign(this.shown) * REST - this.shown) * e, rx = this.root.x + this.out.x * e, rz = this.root.z + this.out.z * e, sx = Math.sin(a), sz = Math.cos(a), y = (d: number): number => this.world.sampleGround(rx + sx * d, rz + sz * d).height;
    const y0 = y(0.3), y1 = y(this.len * 0.95), ym = y(this.len * 0.5), lift = Math.max(0, ym - (y0 + y1) / 2);
    this.mesh.position.set(rx, y0 + lift - 0.04, rz);
    this.mesh.rotation.set(-Math.atan2(y1 - y0, this.len), a, 0, 'YXZ');
    this.solid.forEach((o, k) => { const d = 0.2 + k * 0.62, h = y0 + lift + ((y1 - y0) * d) / this.len; o.x = rx + sx * d; o.z = rz + sz * d; o.yMin = h - 0.6; o.yMax = h + 0.8; });
    const d = this.len * 0.86;
    this.anchor.position.set(rx + sx * d, y0 + lift + ((y1 - y0) * d) / this.len + 0.4, rz + sz * d);
  }

  /** What the rope of this truck turns in this time (rad); `blocked` = this one of the points stands in the way of the trunk, -1 = none */
  pull(dt: number, p: VehiclePhysics, trucks: ReadonlyArray<{ x: number; z: number }>): { d: number; blocked: number } {
    const w = p.winch;
    if (!w.active || w.anchor !== this.anchor || w.tensionN < 200) return { d: 0, blocked: -1 };
    p.getHookWorldPos(w.hookEnd, this.hook);
    const a = this.start + this.angle, f = this.tip.copy(this.hook).sub(this.anchor.position).normalize(), turn = (f.x * Math.cos(a) - f.z * Math.sin(a)) * w.tensionN * this.len * 0.86;
    if (Math.abs(turn) <= HOLD) return { d: 0, blocked: -1 };
    const s = Math.sign(turn), d = s * Math.min(FASTEST, (Math.abs(turn) - HOLD) / DRAG) * dt;
    if (Math.abs(this.angle) >= OPEN) return { d: 0, blocked: -1 };
    for (const [k, t] of trucks.entries()) {
      const dx = t.x - this.root.x, dz = t.z - this.root.z, along = dx * Math.sin(a) + dz * Math.cos(a), off = dx * Math.cos(a) - dz * Math.sin(a);
      if (along > 0 && along < this.len + 0.5 && Math.abs(off) < 1.5 && Math.sign(off) === s) return { d: 0, blocked: k };
    }
    return { d, blocked: -1 };
  }

  /** Off the road now, or on the way there */
  get off(): boolean { return Math.abs(this.angle) >= OPEN; }

  update(dt: number): void {
    const go = this.off && this.roll < 1;
    if (!go && Math.abs(this.angle - this.shown) < 1e-4) return;
    if (go) this.roll = Math.min(1, this.roll + dt / 1.8);
    this.shown += (this.angle - this.shown) * Math.min(1, dt * 7);
    this.place();
  }

  dispose(p: VehiclePhysics): void {
    const l = this.world.winchAnchors, i = l.indexOf(this.anchor);
    if (i >= 0) l.splice(i, 1);
    if (p.winch.anchor === this.anchor) p.releaseWinch();
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
