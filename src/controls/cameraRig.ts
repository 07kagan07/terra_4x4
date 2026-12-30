import * as THREE from 'three';
import type { Obstacle } from '../physics/tireContactTypes';
import type { VehiclePhysics } from '../physics/vehiclePhysics';
import type { GameWorld } from '../world/worldTypes';

const wrap = (a: number): number => {
  const r = (a + Math.PI) % (Math.PI * 2);
  return (r < 0 ? r + Math.PI * 2 : r) - Math.PI;
};
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const ease = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

/** Height of the chase boom, rad. */
export const CHASE_PITCH = 0.12;
/** The same from further up: more of the road ahead, less of the sky */
export const HIGH_PITCH = 0.46;

/** What the player asks of the camera. `pitch` is the height of the boom in the chase view, a downward glance in the cab. */
export interface LookInput {
  yaw: number;
  pitch: number;
  /** right stick, -1..1 */
  stickX: number;
  stickY: number;
}

/** Field of view that keeps a usable width on tall screens. */
export function fitFov(vertical: number, aspect: number, minWidth: number): number {
  const need = (2 * Math.atan(Math.tan((minWidth * Math.PI) / 360) / Math.max(0.2, aspect)) * 180) / Math.PI;
  return Math.min(86, Math.max(vertical, need));
}

/**
 * Chase and cockpit cameras. Nothing here lags in world space: the truck's drawn pose is the anchor and only offsets are
 * smoothed, so speed never turns into judder.
 */
export class CameraRig {
  /** Zoom of the chase view, metres. */
  chaseDist = 6.5;
  fov = 46;

  // Chase
  private heading = 0;
  private headingRate = 0;
  private slope = 0;
  private anchorY = 0;
  private slowSpeed = 0;
  private surge = 0;
  private pace = 0;
  private boomScale = 1;
  private groundLift = 0;
  private stickYaw = 0;
  private stickPitch = 0;

  // Cockpit
  private readonly headPos = new THREE.Vector3();
  private readonly headVel = new THREE.Vector3();
  private readonly lastVel = new THREE.Vector3();
  private readonly gaze = new THREE.Quaternion();
  private primed = false;
  private turnLook = 0;

  /** A trailer hangs on the truck: 0..1, further back */
  long = 0;
  /** The higher chase view: longer boom, and the eye rests on the road before the truck */
  high = false;
  private readonly fwd = new THREE.Vector3();
  private readonly pos = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly nrm = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly qi = new THREE.Quaternion();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');

  /** After a teleport or a change of view: start from rest. */
  reset(heading: number, y: number): void {
    this.heading = heading;
    this.headingRate = 0;
    this.anchorY = y;
    this.slope = this.groundLift = 0;
    this.boomScale = 1;
    this.slowSpeed = this.surge = this.pace = 0;
    this.stickYaw = this.stickPitch = 0;
    this.primed = false;
  }

  private ground(world: GameWorld, x: number, z: number): number {
    return world.sampleGround(x, z, this.nrm).height;
  }

  chase(cam: THREE.PerspectiveCamera, p: THREE.Vector3, q: THREE.Quaternion, phys: Pick<VehiclePhysics, 'forwardSpeedMs'>, world: GameWorld, look: LookInput, dt: number): void {
    const f = this.fwd.set(0, 0, 1).applyQuaternion(q);
    const flat = Math.hypot(f.x, f.z);
    const v = phys.forwardSpeedMs;
    this.pace += (Math.abs(v) - this.pace) * (dt === 0 ? 1 : ease(4, dt));
    const fast = smooth(3, 24, this.pace);

    // Heading follows on a critically damped spring: the tail swings before the camera does
    if (flat > 0.15) {
      const w = lerp(3.4, 6.5, fast);
      const err = wrap(Math.atan2(f.x, f.z) - this.heading);
      if (dt > 0) {
        // Implicit step, stable for any frame time
        this.headingRate = (this.headingRate + dt * w * w * err) / (1 + 2 * w * dt + w * w * dt * dt);
        this.heading = wrap(this.heading + this.headingRate * dt);
      } else {
        this.heading = wrap(this.heading + err);
        this.headingRate = 0;
      }
    }
    // Part of the hill's slope tilts the boom, so that the view neither stares at the sky nor at the bonnet
    this.slope += (Math.asin(Math.max(-1, Math.min(1, f.y))) - this.slope) * ease(1.6, dt);
    // The body bounces, the camera floats
    this.anchorY += (p.y - this.anchorY) * ease(7, dt);
    const drop = p.y - this.anchorY;
    if (Math.abs(drop) > 0.35) this.anchorY = p.y - Math.sign(drop) * 0.35;

    // Pulling away stretches the boom, braking lets the truck come closer: speed against its own running mean
    this.slowSpeed += (v - this.slowSpeed) * ease(1.7, dt);
    // A crash stops the truck within a frame; the camera takes a moment to run up to it
    this.surge += (Math.tanh((v - this.slowSpeed) * 0.16) * 0.75 - this.surge) * ease(6, dt);

    this.stickYaw += (look.stickX * -2.4 - this.stickYaw) * ease(7, dt);
    this.stickPitch += (look.stickY * 0.55 - this.stickPitch) * ease(7, dt);
    const pitch = Math.max(-0.05, Math.min(1.3, look.pitch + 0.2 * this.long + this.stickPitch + 0.10 * fast - this.slope * 0.55));
    const yaw = this.heading + Math.PI + look.yaw + this.stickYaw;
    const dist = this.chaseDist * (1 + 0.12 * fast) * (this.high ? 1.3 : 1) + this.surge + 3.4 * this.long;

    // Aim ahead of the truck, further with speed, and never past its nose while looking at it from the front
    const ahead = ((this.high ? 1.1 : 0.55) + (this.high ? 2.4 : 1.9) * fast) * Math.max(0, Math.cos(look.yaw + this.stickYaw));
    const px = p.x;
    const py = this.anchorY + 0.36;
    const pz = p.z;
    this.look.set(px + f.x * ahead, py - (this.high ? 0.8 : 0.12) + Math.sin(this.slope) * ahead * 0.8, pz + f.z * ahead);

    const dx = Math.sin(yaw) * Math.cos(pitch);
    const dy = Math.sin(pitch);
    const dz = Math.cos(yaw) * Math.cos(pitch);

    // Solid things between truck and camera shorten the boom. Two feelers to the sides see them coming, so that it is
    // already moving in by the time the camera itself would touch
    const list = world.obstaclesNear?.(px, pz);
    const free = this.clearLength(list, px, py, pz, dx, dy, dz, dist);
    let soon = free;
    for (let s = -1; s <= 1; s += 2) {
      const c = 0.982;
      const n = 0.19 * s;
      soon = Math.min(soon, this.clearLength(list, px, py, pz, dx * c - dz * n, dy, dx * n + dz * c, dist));
    }
    const want = Math.max(0.32, soon / dist);
    this.boomScale += (want - this.boomScale) * ease(want < this.boomScale ? 7 : 1.5, dt);
    if (dt === 0) this.boomScale = want;
    const d = dist * Math.min(this.boomScale, Math.max(0.32, free / dist));

    this.pos.set(px + dx * d, py + dy * d + 0.22, pz + dz * d);
    // Hills: the boom must clear the ground along its whole length and the lens needs room around it
    let need = 0;
    for (let i = 1; i <= 4; i++) {
      const t = i / 4;
      const x = lerp(px, this.pos.x, t);
      const z = lerp(pz, this.pos.z, t);
      if (d * t < 2.6) continue; // under the truck
      need = Math.max(need, this.ground(world, x, z) + 0.30 + 0.25 * t - lerp(py, this.pos.y, t));
    }
    const r = 0.45;
    let near = -1e9;
    for (let i = 0; i < 4; i++) near = Math.max(near, this.ground(world, this.pos.x + (i < 2 ? r : -r), this.pos.z + (i % 2 ? r : -r)));
    need = Math.max(need, near + 0.50 - this.pos.y);
    this.groundLift += (need - this.groundLift) * ease(need > this.groundLift ? 11 : 2.2, dt);
    if (dt === 0) this.groundLift = need;
    this.pos.y += Math.max(0, this.groundLift);
    if (this.pos.y < near + 0.26) this.pos.y = near + 0.26;

    this.lens(cam, fitFov(46 + 9 * fast, cam.aspect, 40), dt);
    cam.position.copy(this.pos);
    cam.lookAt(this.look);
  }

  /** How far the camera can stand off along a direction before it meets a wall or a trunk. */
  private clearLength(list: ReadonlyArray<Obstacle> | undefined, px: number, py: number, pz: number, dx: number, dy: number, dz: number, dist: number): number {
    if (!list) return dist;
    let best = dist;
    const pad = 0.38;
    const h = Math.hypot(dx, dz) || 1;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      const ox = px - o.x;
      const oz = pz - o.z;
      const reach = dist + (o.radius > 0 ? o.radius : Math.hypot(o.hx, o.hz)) + pad;
      if (ox * ox + oz * oz > reach * reach) continue;
      let t0: number;
      let t1: number;
      if (o.radius > 0) {
        const R = o.radius + pad;
        const b = (ox * dx + oz * dz) / h;
        const disc = b * b - (ox * ox + oz * oz - R * R);
        if (disc <= 0) continue;
        const s = Math.sqrt(disc);
        t0 = (-b - s) / h;
        t1 = (-b + s) / h;
      } else {
        // Into the box's own axes
        const lx = ox * o.cos - oz * o.sin;
        const lz = ox * o.sin + oz * o.cos;
        const vx = dx * o.cos - dz * o.sin;
        const vz = dx * o.sin + dz * o.cos;
        t0 = -1e9;
        t1 = 1e9;
        const hx = o.hx + pad;
        const hz = o.hz + pad;
        if (Math.abs(vx) < 1e-6) { if (Math.abs(lx) > hx) continue; }
        else { const a = (-hx - lx) / vx; const b = (hx - lx) / vx; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
        if (Math.abs(vz) < 1e-6) { if (Math.abs(lz) > hz) continue; }
        else { const a = (-hz - lz) / vz; const b = (hz - lz) / vz; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
        if (t0 >= t1) continue;
      }
      if (t1 <= 0 || t0 <= 0 || t0 >= dist) continue;
      // A trunk that merely stands between is seen past; only one at the lens matters
      const thin = o.radius > 0 && o.radius < 0.45;
      if (thin && t1 < dist - 0.25) continue;
      const y = py + dy * t0;
      if (y > o.yMax + 0.3 || y < o.yMin - 0.3) continue;
      best = Math.min(best, t0);
    }
    return best;
  }

  /**
   * Driver's eye. The head hangs on a damped spring pushed by the cab's changes of speed, and the gaze trails fast
   * rotations a little, the way a neck does. `motion` 0 fixes the head to the cab.
   */
  cockpit(
    cam: THREE.PerspectiveCamera, eye: THREE.Vector3, p: THREE.Vector3, q: THREE.Quaternion, phys: VehiclePhysics,
    look: LookInput, steer: number, motion: number, fov: number, dt: number
  ): void {
    this.qi.copy(q).invert();
    // Velocity of the head's mount in the cab
    this.tmp.copy(eye).applyQuaternion(q);
    this.pos.crossVectors(phys.angularVelocity, this.tmp).add(phys.velocity);
    if (!this.primed || dt <= 0) {
      this.primed = true;
      this.headPos.set(0, 0, 0);
      this.headVel.set(0, 0, 0);
      this.gaze.copy(q);
      this.turnLook = 0;
    } else {
      // The change of speed itself is the push, whatever the frame rate; a knock is capped
      this.tmp.subVectors(this.pos, this.lastVel).applyQuaternion(this.qi);
      const push = this.tmp.length();
      if (push > 1.2) this.tmp.multiplyScalar(1.2 / push);
      this.headVel.sub(this.tmp);
      const w = 13;
      const z = 0.62;
      const k = 1 / (1 + 2 * z * w * dt + w * w * dt * dt);
      this.headVel.addScaledVector(this.headPos, -w * w * dt).multiplyScalar(k);
      this.headPos.addScaledVector(this.headVel, dt);
      this.gaze.slerp(q, ease(11, dt));
      const lag = this.gaze.angleTo(q);
      if (lag > 0.07) this.gaze.slerp(q, 1 - 0.07 / lag);
      this.turnLook += (Math.max(-0.10, Math.min(0.10, steer * 0.28)) - this.turnLook) * ease(3, dt);
    }
    this.lastVel.copy(this.pos);

    this.stickYaw += (look.stickX * -2.2 - this.stickYaw) * ease(9, dt);
    this.stickPitch += (look.stickY * -0.7 - this.stickPitch) * ease(9, dt);
    const yaw = Math.max(-2.7, Math.min(2.7, look.yaw + this.stickYaw + this.turnLook * motion));
    const pitch = Math.max(-0.95, Math.min(0.75, -0.095 - look.pitch + this.stickPitch - 0.25 * Math.asin(Math.max(-1, Math.min(1, this.fwd.set(0, 0, 1).applyQuaternion(q).y)))));

    const soft = (v: number, lim: number): number => lim * Math.tanh(v / lim);
    const hx = soft(this.headPos.x * 0.9, 0.045) * motion;
    const hy = soft(this.headPos.y * 0.9, 0.040) * motion;
    const hz = soft(this.headPos.z * 0.9, 0.055) * motion;
    // Looking over the shoulder moves the head towards the window or the centre, clear of the head restraint
    const side = Math.sin(yaw) * smooth(0.5, 1.9, Math.abs(yaw));
    this.pos.set(eye.x + hx + side * 0.10, eye.y + hy, eye.z + hz + 0.06 * Math.abs(side)).applyQuaternion(q).add(p);

    // Leaning goes with the shift of the head: a nod under braking, a tilt in bends
    this.euler.set(pitch - hz * 0.55, Math.PI + yaw, -hx * 0.9);
    this.q.copy(q).slerp(this.gaze, motion);
    cam.quaternion.setFromEuler(this.euler).premultiply(this.q);
    cam.position.copy(this.pos);
    this.lens(cam, fitFov(fov, cam.aspect, 50), 0);
  }

  /** Sets the lens; with a frame time it eases there. */
  lens(cam: THREE.PerspectiveCamera, fov: number, dt: number): void {
    this.fov = dt > 0 ? this.fov + (fov - this.fov) * ease(3, dt) : fov;
    if (Math.abs(cam.fov - this.fov) < 0.01) return;
    cam.fov = this.fov;
    cam.updateProjectionMatrix();
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
