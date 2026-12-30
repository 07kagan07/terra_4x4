import * as THREE from 'three';
import type { VehiclePhysics } from '../physics/vehiclePhysics';

/** Metres between the rope and the sill the truck turns over, and how fast it may turn (rad/s) */
const ARM = 1.55, QUICK = 1.35;

/**
 * A truck on its side or roof comes back onto its wheels when a rope pulls it from the side. The rope would lie over the body;
 * the hook sits at the bumper, so what the rope does over the body is added here.
 */
export class Righting {
  /** It lies: on its side or on its roof */
  lying = false;
  /** The rope pulls, but along the truck instead of across it */
  along = false;
  /** Seconds a rope has turned it lately */
  helped = 0;
  private wasLying = false;
  private catch = 0;
  /** Seconds the last pull still holds while the rope hangs slack for a moment, and how that pull was */
  private hold = 0;
  private lastSide = 0;
  private lastSign = 1;
  private readonly at = new THREE.Vector3();
  private readonly rot = new THREE.Quaternion();
  private readonly up = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly hook = new THREE.Vector3();
  private readonly turn = new THREE.Vector3();
  private readonly inv = new THREE.Quaternion();
  private readonly arm = new THREE.Vector3();
  private readonly line = new THREE.Vector3();

  /** `ropes`: ends of the ropes on this truck, with the pull on each (N) */
  step(dt: number, p: VehiclePhysics, ropes: ReadonlyArray<{ end: THREE.Vector3; hook: 'front' | 'rear'; n: number }>): void {
    // Set down somewhere else: that was no rope
    if (this.at.distanceToSquared(p.position) > 1 || Math.abs(this.rot.dot(p.quaternion)) < 0.97) this.reset();
    this.at.copy(p.position);
    this.rot.copy(p.quaternion);
    const up = this.up.set(0, 1, 0).applyQuaternion(p.quaternion);
    this.lying = up.y < 0.72;
    if (up.y < 0.4) this.wasLying = true;
    this.along = false;
    // Set down gently: it must not roll on over to the other side
    if (up.y > 0.5 && (this.helped > 0 || this.catch > 0)) {
      const f = this.fwd.set(0, 0, 1).applyQuaternion(p.quaternion);
      p.angularVelocity.addScaledVector(f, p.angularVelocity.dot(f) * (Math.exp(-5 * dt) - 1));
    }
    this.catch = Math.max(0, this.catch - dt);
    if (up.y > (this.helped > 0 ? 0.88 : 0.7) || !ropes.length || !this.wasLying) { this.helped = Math.max(0, this.helped - dt * 0.4); return; }
    const f = this.fwd.set(0, 0, 1).applyQuaternion(p.quaternion), J = (p as unknown as { invInertiaBody: THREE.Vector3 }).invInertiaBody;
    // Several ropes work together: they agree on one way round, and are not stronger than one good winch
    let pull = 0, side = 0, over = 0, own = 0;
    for (const r of ropes) {
      if (r.n < 600) continue;
      const d = this.to.copy(r.end).sub(p.getHookWorldPos(r.hook, this.hook));
      this.line.copy(d).normalize();
      d.y = 0;
      const far = d.length();
      if (far < 0.5) continue;
      d.divideScalar(far);
      const flat = Math.hypot(f.x, f.z) || 1, across = (d.x * f.z - d.z * f.x) / flat;
      if (Math.abs(across) < 0.45) { this.along = true; continue; }
      pull += r.n;
      side = Math.min(1, side + Math.abs(across));
      over += across * r.n;
      own += this.arm.copy(this.hook).sub(p.position).cross(this.line).dot(f) * r.n;
    }
    const slack = pull <= 0 && this.hold > 0;
    this.hold = pull > 0 ? 1.5 : Math.max(0, this.hold - dt);
    if (pull > 0 || slack) {
      // As if the rope lay round the middle: it may not swing the truck in line with itself
      p.angularVelocity.y *= Math.exp(-25 * dt);
      // Up again the short way; from the roof towards whoever pulls
      const short = f.x * up.z - f.z * up.x, turning = p.angularVelocity.dot(f);
      const sign = slack ? this.lastSign : up.y > -0.8 ? (short < 0 ? 1 : -1) : Math.abs(turning) > 0.15 ? Math.sign(turning) : over > 0 ? -1 : 1;
      if (slack) side = this.lastSide;
      this.lastSide = side;
      this.lastSign = sign;
      this.helped = Math.min(3, this.helped + dt);
      const speed = turning * sign;
      if (speed > QUICK) return;
      // The rope lies over the body: what it does at the bumper must not hold the truck down
      const against = Math.min(60000, Math.max(0, -own * sign));
      this.turn.copy(f).multiplyScalar(sign * (Math.max(Math.min(38000, pull) * ARM, p.spec.massKg * 15) * side + against) * (1 - Math.max(0, speed) / QUICK));
      this.turn.applyQuaternion(this.inv.copy(p.quaternion).invert()).multiply(J).applyQuaternion(p.quaternion);
      p.angularVelocity.addScaledVector(this.turn, dt);
    }
  }

  /** True once when a rope has brought it back onto its wheels */
  righted(p: VehiclePhysics): boolean {
    if (!this.wasLying || this.up.set(0, 1, 0).applyQuaternion(p.quaternion).y < 0.86) return false;
    const by = this.helped > 0.25;
    this.wasLying = false;
    this.helped = 0;
    if (by) this.catch = 1.5;
    return by;
  }

  reset(): void { this.wasLying = this.lying = this.along = false; this.helped = this.catch = this.hold = 0; }
}
