import * as THREE from 'three';
import type { RemoteVehicleCollider } from '../physics/vehiclePhysics';
import { VEHICLE_SPECS, type VehicleId } from '../vehicles/specs';
import { createVehicleVisual, type RemoteVehicleVisualPose, type VehicleVisualRig } from '../vehicles/vehicleModels';
import type { WinchAnchor } from '../world/testBenchTerrain';
import type { GameWorld } from '../world/worldTypes';
import type { Actor } from '../game/replay';

/** Vehicle, position [x, y, z], quaternion [x, y, z, w] */
export type WreckNetState = [string, number, number, number, number, number, number, number];

/** The stranded truck of somebody else's rescue job: seen and bumped into, but only its owner can move it. */
export class RemoteWreck {
  readonly collider: RemoteVehicleCollider;
  private readonly visual: VehicleVisualRig;
  private readonly pose: RemoteVehicleVisualPose;
  private readonly at = new THREE.Vector3();
  private readonly to = new THREE.Quaternion();
  private readonly was = new THREE.Vector3();
  private fresh = true;
  /** Everybody can tie a rope to it, not only its owner */
  readonly front: WinchAnchor;
  readonly rear: WinchAnchor;

  /** Null for anything that is not a proper wreck: it comes from the network */
  static valid(w: unknown): WreckNetState | null {
    return Array.isArray(w) && w.length === 8 && typeof w[0] === 'string' && Object.hasOwn(VEHICLE_SPECS, w[0])
      && w.slice(1).every(Number.isFinite) && Math.hypot(w[4], w[5], w[6], w[7]) > 0.5 ? w as WreckNetState : null;
  }

  constructor(private readonly scene: THREE.Scene, peerId: string, readonly vehicle: string, private readonly world: GameWorld, paint = '#b9a13a') {
    this.front = { id: `wreck@${peerId}:front`, position: new THREE.Vector3(0, -100, 0), kind: 'post' };
    this.rear = { id: `wreck@${peerId}:rear`, position: new THREE.Vector3(0, -100, 0), kind: 'post' };
    world.winchAnchors.push(this.front, this.rear);
    const spec = VEHICLE_SPECS[vehicle as VehicleId], hub = spec.tireRadius - spec.cgHeight;
    this.visual = createVehicleVisual(spec, paint, { disableSpotLights: true, isRemote: true });
    scene.add(this.visual.root);
    const position = new THREE.Vector3(), quaternion = new THREE.Quaternion();
    this.pose = {
      position, quaternion, hubLocalY: [hub, hub, hub, hub], steerAngle: 0, spinAngle: [0, 0, 0, 0], mudCoat: [0.4, 0.4, 0.4, 0.4],
      tireDeflection: [0.03, 0.03, 0.03, 0.03], tirePsi: 12, braking: false, inReverse: false, lightsOn: true, groundY: 0, driveshaftAngle: 0, brokenAxles: 3
    };
    this.collider = { id: `wreck:${peerId}`, position, quaternion, velocity: new THREE.Vector3(), halfLength: spec.length / 2, halfWidth: spec.width / 2 };
  }

  update(dt: number, w: WreckNetState, world: GameWorld, camera: THREE.Camera): void {
    const p = this.pose;
    this.at.set(w[1], w[2], w[3]);
    this.to.set(w[4], w[5], w[6], w[7]).normalize();
    const k = this.fresh || this.at.distanceToSquared(p.position) > 25 ? 1 : 1 - Math.exp(-dt * 9);
    this.was.copy(p.position);
    p.position.lerp(this.at, k);
    p.quaternion.slerp(this.to, k);
    if (k === 1 || dt <= 0) this.collider.velocity.set(0, 0, 0);
    else this.collider.velocity.copy(p.position).sub(this.was).divideScalar(dt);
    // It gets towed: the wheels roll with the way it goes
    const e = this.collider.velocity, fx = 2 * (p.quaternion.x * p.quaternion.z + p.quaternion.w * p.quaternion.y), fz = 1 - 2 * (p.quaternion.x ** 2 + p.quaternion.y ** 2);
    const turn = (e.x * fx + e.z * fz) * dt / VEHICLE_SPECS[this.vehicle as VehicleId].tireRadius;
    for (let i = 0; i < 4; i++) p.spinAngle[i] += turn;
    if (this.fresh || this.was.distanceToSquared(p.position) > 1e-8) p.groundY = world.sampleGround(p.position.x, p.position.z).height;
    this.fresh = false;
    p.skipTireDeform = camera.position.distanceToSquared(p.position) > 484;
    this.visual.syncFromRemotePose(p);
    this.hook('front', this.front.position);
    this.hook('rear', this.rear.position);
  }

  get root(): THREE.Object3D { return this.visual.root; }
  /** Moves and leans with the vehicle */
  get body(): THREE.Object3D { return this.visual.bodyGroup; }
  /** For the replay */
  actor(id: string): Actor {
    const p = this.pose;
    return { id: `wreck-${id}`, name: '', v: this.vehicle as VehicleId, color: '#b9a13a', p: p.position.toArray(), q: p.quaternion.toArray(), h: [...p.hubLocalY], sp: [...p.spinAngle], mc: [...p.mudCoat], st: 0, psi: p.tirePsi, brake: false, rev: false, lights: true, axles: 3, cargo: null, parts: 0, trailer: null };
  }

  /** Where the rope is tied */
  hook(end: 'front' | 'rear', out: THREE.Vector3): THREE.Vector3 {
    const s = VEHICLE_SPECS[this.vehicle as VehicleId], front = end === 'front';
    return out.set(0, s.groundClearance - s.cgHeight + (front ? 0.28 : 0.25), front ? s.wheelbase * (1 - s.frontWeightBias) + s.frontOverhang : -s.wheelbase * s.frontWeightBias - s.rearOverhang)
      .applyQuaternion(this.pose.quaternion).add(this.pose.position);
  }

  dispose(): void {
    const l = this.world.winchAnchors;
    for (const a of [this.front, this.rear]) { const i = l.indexOf(a); if (i >= 0) l.splice(i, 1); }
    this.scene.remove(this.visual.root);
    this.visual.dispose();
  }
}
