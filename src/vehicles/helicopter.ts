import * as THREE from 'three';
import type { VehicleSpec } from './specs';
import { helicopterModel } from './helicopterModel';

/** Metres from the middle of the helicopter down to its hook, and from the ring of the slings down to the middle of the truck */
export const BELLY = 1.75;
export const RING = 4.3;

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
  private readonly rotor: THREE.Group;
  private readonly tail: THREE.Group;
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
    const steel = new THREE.MeshStandardMaterial({ color: 0x4d5256, roughness: 0.5, metalness: 0.7 }), lamp = new THREE.MeshBasicMaterial({ color: 0xff2a1a }), bulb = new THREE.SphereGeometry(0.1, 10, 8);
    this.own.push(steel, lamp, bulb);
    const m = helicopterModel();
    this.rotor = m.rotor;
    this.tail = m.tail;
    this.beacon = new THREE.Mesh(bulb, lamp);
    this.beacon.position.set(0, -1.36, 1.6);
    this.root.add(m.hull, m.rotor, m.tail, this.beacon);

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
