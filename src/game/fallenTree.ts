import * as THREE from 'three';
import { OPEN, type SosTree } from '../../server/sos.mjs';
import type { Obstacle } from '../physics/tireContactTypes';
import type { VehiclePhysics } from '../physics/vehiclePhysics';
import type { WinchAnchor } from '../world/testBenchTerrain';
import type { GameWorld } from '../world/worldTypes';
import { dropLook, scarShape, takeLook, treeShape } from './fallenTreeModel';

/** Turning force that the root holds back (N m), and how slowly the trunk follows the rest */
const HOLD = 7000, DRAG = 480000, FASTEST = 0.05;
/** Where it comes to rest beside the road: turned by so much, and so far out (m) */
const REST = 1.45, OUT = 2.3;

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
  private readonly mesh = new THREE.Group();
  /** Hole and torn twigs: they stay where the tree fell */
  private readonly scar = new THREE.Group();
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
    // Every place grows its own tree
    const seed = Math.round(Math.abs(x * 31 + z * 17)) + i * 7919, white = [[nx, nz], [-nx, -nz]].some(([p, q]) => world.sampleGround(x + p * (hw + 1.7), z + q * (hw + 1.7)).surface === 'snow') ? 0.9 : 0;
    const look = takeLook(world), tree = treeShape(this.len, seed, white), scar = scarShape(world, this.root.x, this.root.z, this.start, this.len, seed, white);
    const add = (to: THREE.Group, g: THREE.BufferGeometry, m: THREE.Material, casts: boolean): void => { const o = new THREE.Mesh(g, m); o.castShadow = casts; o.receiveShadow = true; to.add(o); };
    add(this.mesh, tree.wood, look.wood, true);
    add(this.mesh, tree.soil, look.soil, true);
    add(this.mesh, tree.needles, look.needles, true);
    add(this.scar, scar.soil, look.soil, false);
    add(this.scar, scar.needles, look.needles, false);
    scene.add(this.mesh, this.scar);
    for (let d = 0.2; d < this.len; d += 0.62) this.solid.push({ x: 0, z: 0, yMin: 0, yMax: 0, radius: 0.36 - 0.14 * (d / this.len), hx: 0, hz: 0, cos: 1, sin: 0 });
    world.winchAnchors.push(this.anchor);
    this.place();
  }

  /** Middle of the road beside it */
  get at(): { x: number; z: number } { return { x: this.def[0], z: this.def[1] }; }

  private place(): void {
    const e = this.roll * this.roll * (3 - 2 * this.roll), a = this.start + this.shown + (Math.sign(this.shown) * REST - this.shown) * e, rx = this.root.x + this.out.x * e, rz = this.root.z + this.out.z * e, sx = Math.sin(a), sz = Math.cos(a), y = (d: number): number => this.world.sampleGround(rx + sx * d, rz + sz * d).height;
    const y0 = y(0.3), y1 = y(this.len * 0.95), ym = y(this.len * 0.5), lift = Math.max(0, ym - (y0 + y1) / 2);
    this.mesh.position.set(rx, y0 + lift - 0.04 - 0.16 * e, rz);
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
    this.scene.remove(this.mesh, this.scar);
    for (const o of [...this.mesh.children, ...this.scar.children]) (o as THREE.Mesh).geometry.dispose();
    dropLook();
  }
}
