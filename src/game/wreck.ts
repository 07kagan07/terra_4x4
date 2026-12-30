import * as THREE from 'three';
import { VehiclePhysics, type ExternalWinchConstraint, type RemoteVehicleCollider } from '../physics/vehiclePhysics';
import type { WreckNetState } from '../net/remoteWreck';
import { VEHICLE_SPECS, type VehicleId } from '../vehicles/specs';
import { createVehicleVisual, type VehicleVisualRig } from '../vehicles/vehicleModels';
import type { WinchAnchor } from '../world/testBenchTerrain';
import type { GameWorld } from '../world/worldTypes';

/** A stranded truck without front drive. Somebody sits at the wheel, steers after the rope and helps with a little gas. */
export class Wreck {
  readonly physics: VehiclePhysics;
  readonly visual: VehicleVisualRig;
  readonly front: WinchAnchor = { id: 'wreck:front', position: new THREE.Vector3(), kind: 'post' };
  readonly rear: WinchAnchor = { id: 'wreck:rear', position: new THREE.Vector3(), kind: 'post' };
  readonly collider: RemoteVehicleCollider;
  private readonly link: ExternalWinchConstraint = { linkId: 'wreck', localHook: 'front', remotePoint: new THREE.Vector3(), remoteVelocity: new THREE.Vector3(), mode: 'tether', restLength: 10, isPeerLink: true };
  private readonly links: ExternalWinchConstraint[] = [];
  private readonly me: RemoteVehicleCollider[];
  private readonly ctrl = { throttle: 0, brake: 0, steer: 0, handbrake: true };
  private readonly fwd = new THREE.Vector3();
  private rest = 0;
  /** Trucks that have to pull before it leaves a mire, and how many have a rope on it */
  need = 1;
  ropes = 0;
  /** Sits fast until enough ropes are on */
  held = false;
  /** What is broken besides the front axle: no brakes, loose steering, a flat tyre on the right */
  fault: 'fren' | 'yon' | 'lastik' | null = null;

  constructor(private readonly scene: THREE.Scene, private readonly world: GameWorld, private readonly player: VehiclePhysics, id: VehicleId, x: number, z: number, heading: number, paint = '#b9a13a') {
    const spec = VEHICLE_SPECS[id];
    this.physics = new VehiclePhysics(spec);
    this.physics.tirePsi = 12;
    this.physics.resetAt(x, z, heading, world);
    this.physics.setDriveMode('4L');
    this.physics.axles.broken = 3;
    this.physics.axles.delicacy = 0;
    this.visual = createVehicleVisual(spec, paint, { disableSpotLights: true, isRemote: true });
    this.visual.setLights(true);
    scene.add(this.visual.root);
    const p = this.physics, half = (s: typeof spec) => ({ halfLength: s.length / 2, halfWidth: s.width / 2 });
    this.collider = { id: 'wreck', position: p.position, quaternion: p.quaternion, velocity: p.velocity, ...half(spec) };
    this.me = [{ id: 'me', position: player.position, quaternion: player.quaternion, velocity: player.velocity, ...half(player.spec) }];
    world.winchAnchors.push(this.front, this.rear);
    this.sync();
  }

  get root(): THREE.Object3D { return this.visual.root; }
  /** Moves and leans with the vehicle */
  get body(): THREE.Object3D { return this.visual.bodyGroup; }
  get linked(): boolean { return this.player.winch.active && (this.player.winch.anchor === this.front || this.player.winch.anchor === this.rear); }

  /** Together with every step of the player's truck */
  step(dt: number, others: ReadonlyArray<ExternalWinchConstraint> = []): void {
    const p = this.physics, w = this.player.winch, on = this.linked, c = this.ctrl;
    this.links.length = 0;
    this.ropes = others.length + (on ? 1 : 0);
    this.held = this.ropes < this.need && (this.world.mireAt?.(p.position.x, p.position.z) ?? 0) > 0.2;
    if (this.held) { p.velocity.set(0, 0, 0); p.angularVelocity.set(0, 0, 0); this.sync(); return; }
    if (on) {
      const front = w.anchor === this.front, k = this.link;
      k.localHook = front ? 'front' : 'rear';
      k.mode = w.mode;
      k.restLength = w.restLength;
      k.maxForceN = this.player.spec.winchStallN * 1.25;
      this.player.getHookWorldPos(w.hookEnd, k.remotePoint);
      k.remoteVelocity.copy(this.player.velocity);
      w.isPeerTarget = true;
      w.peerTargetVelocity.copy(p.velocity);
      this.links.push(k);
    }
    for (const o of others) this.links.push(o);
    const k = this.links[0];
    if (k) {
      const front = k.localHook === 'front';
      this.fwd.set(0, 0, front ? 1 : -1).applyQuaternion(p.quaternion);
      const a = Math.atan2(this.fwd.z, this.fwd.x) - Math.atan2(k.remotePoint.z - p.position.z, k.remotePoint.x - p.position.x), e = Math.atan2(Math.sin(a), Math.cos(a));
      c.steer = Math.max(-1, Math.min(1, e * 1.7)) * (front ? 1 : -1);
      // The driver brakes softly before running into the tow truck
      const gap = k.remotePoint.distanceTo(front ? this.front.position : this.rear.position), slack = gap < k.restLength - 0.4;
      const v = p.velocity.length();
      c.brake = slack && v > 0.6 ? 0.2 : 0;
      c.throttle = front && !slack && (!on || w.tensionN > 600) && v < 2.6 ? 0.55 : 0;
    } else { c.steer = c.brake = c.throttle = 0; }
    c.handbrake = this.ropes === 0 && this.fault !== 'fren';
    if (this.fault === 'fren') c.brake = 0;
    else if (this.fault === 'yon') c.steer *= 0.28;
    else if (this.fault === 'lastik' && p.velocity.lengthSq() > 0.2) c.steer = Math.max(-1, Math.min(1, c.steer - 0.24));
    // Standing still far away it needs no physics
    const d = p.position.distanceToSquared(this.player.position);
    if (!this.ropes && p.velocity.lengthSq() < 0.01) this.rest += dt; else this.rest = 0;
    if (this.rest > 3 && d > 64) return;
    p.step(dt, c, this.world, this.me, this.links);
    this.sync();
  }

  private sync(): void {
    this.physics.getFrontHookWorldPos(this.front.position);
    this.physics.getRearHookWorldPos(this.rear.position);
  }

  /** For the other players */
  report(): WreckNetState {
    const { position: p, quaternion: q } = this.physics, r = (v: number) => Math.round(v * 1000) / 1000;
    return [this.physics.spec.id, r(p.x), r(p.y), r(p.z), r(q.x), r(q.y), r(q.z), r(q.w)];
  }

  draw(): void {
    const p = this.physics;
    this.visual.syncFromPhysics(p, this.ctrl.brake > 0, false, this.world.sampleGround(p.position.x, p.position.z).height);
  }

  dispose(): void {
    const l = this.world.winchAnchors;
    for (const a of [this.front, this.rear]) { const i = l.indexOf(a); if (i >= 0) l.splice(i, 1); }
    if (this.linked) this.player.releaseWinch();
    this.scene.remove(this.visual.root);
    this.visual.dispose();
  }
}
