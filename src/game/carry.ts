import * as THREE from 'three';
import type { VehicleSpec } from '../vehicles/specs';
import type { TrailerKind } from './vans';

/** A truck on the low loader of a friend: [whose trailer, 1 = up and tied down, 1 = tail to the front] */
export type RideNetState = [string, number, number];
/** Name of the owner asks with: the friend that shall come up, or with a "-" in front the one that shall come down */
export const rideOf = (v: unknown): RideNetState | null =>
  Array.isArray(v) && v.length === 3 && typeof v[0] === 'string' && Number.isFinite(v[1]) && Number.isFinite(v[2]) ? v as RideNetState : null;

/** Height of the ball over the ground, as in trailer.ts */
const BALL = 0.5;
/** Length of the ramps on the ground (m) */
const RAMP = 0.85;
/** How near the friend has to stand, and how fast the winch pulls (m/s) */
export const REACH = 13;
const PULL = 0.82;
/** What a truck weighs on the trailer: a little less than on paper, the rescue shall be possible with any truck */
export const RIDE_WEIGHT = 0.8;

const smooth = (t: number): number => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };
const Y = new THREE.Vector3(0, 1, 0), HALF_TURN = new THREE.Quaternion().setFromAxisAngle(Y, Math.PI);

/** Truck tied down on the deck of a trailer that is drawn at `root` */
export function seatOn(root: THREE.Object3D, kind: TrailerKind, spec: VehicleSpec, turned: boolean, pos: THREE.Vector3, quat: THREE.Quaternion): void {
  const mid = spec.wheelbase * (0.5 - spec.frontWeightBias);
  // The straps pull it down into its springs a little
  pos.set(0, kind.deck - BALL + spec.cgHeight - 0.045, -kind.long - 0.05 - (turned ? -mid : mid)).applyQuaternion(root.quaternion).add(root.position);
  quat.copy(root.quaternion);
  if (turned) quat.multiply(HALF_TURN);
}

/** The way of the player's own truck up the ramps and down again */
export class Ride {
  /** 'up' = on the winch, 'on' = tied down, 'down' = rolling off */
  phase: 'up' | 'on' | 'down' = 'up';
  readonly turned: boolean;
  /** Metres rolled in this frame, for the wheels */
  rolled = 0;
  private t = 0;
  private readonly line: number;
  private readonly first: number;
  private readonly from = new THREE.Vector3();
  private readonly fromQ = new THREE.Quaternion();
  /** Middle of the axles at the start, seen from the axles of the trailer */
  private readonly x0: number;
  private readonly z0: number;
  private readonly p = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly n = new THREE.Vector3();
  private readonly start: number;
  private last = 0;

  constructor(readonly owner: string, private readonly root: THREE.Object3D, private readonly kind: TrailerKind, private readonly spec: VehicleSpec, pos: THREE.Vector3, quat: THREE.Quaternion, private readonly ground: (x: number, z: number) => number) {
    this.from.copy(pos);
    this.fromQ.copy(quat);
    const f = this.n.set(0, 0, 1).applyQuaternion(quat), yaw = root.rotation.y;
    this.turned = f.x * Math.sin(yaw) + f.z * Math.cos(yaw) < 0;
    const mid = spec.wheelbase * (0.5 - spec.frontWeightBias), at = this.local(pos.x + f.x * mid, pos.z + f.z * mid);
    this.x0 = at[0]; this.z0 = at[1];
    // Where it stands straight behind the ramps
    this.start = -kind.length / 2 - RAMP - spec.wheelbase / 2 - spec.tireRadius - 0.2;
    this.first = Math.min(7, Math.max(0.6, Math.hypot(this.x0, this.z0 - this.start) / 1.3));
    this.line = -this.start / PULL;
  }

  /** The owner's trailer may be built anew while the truck stands on it */
  hang(root: THREE.Object3D): void { (this as unknown as { root: THREE.Object3D }).root = root; }
  /** 0..1 on the way up */
  get done(): number { return Math.min(1, this.t / (this.first + this.line)); }
  get seconds(): number { return Math.max(0, Math.ceil(this.first + this.line - this.t)); }
  /** Where the truck stands when it is down again */
  get foot(): { x: number; z: number; heading: number } { const w = this.world(0, this.start), m = this.spec.wheelbase * (0.5 - this.spec.frontWeightBias), h = this.root.rotation.y + (this.turned ? Math.PI : 0); return { x: w.x - Math.sin(h) * m, z: w.z - Math.cos(h) * m, heading: h }; }

  private local(x: number, z: number): [number, number] {
    const s = Math.sin(this.root.rotation.y), c = Math.cos(this.root.rotation.y), dx = x - this.root.position.x, dz = z - this.root.position.z;
    return [dx * c - dz * s, dx * s + dz * c + this.kind.long];
  }
  private world(x: number, z: number): { x: number; z: number } {
    const s = Math.sin(this.root.rotation.y), c = Math.cos(this.root.rotation.y), l = z - this.kind.long;
    return { x: this.root.position.x + x * c + l * s, z: this.root.position.z - x * s + l * c };
  }
  /** What an axle stands on: ground, ramp or deck */
  private under(x: number, z: number): number {
    const w = this.world(x, z), g = this.ground(w.x, w.z), end = -this.kind.length / 2, k = (z - end + RAMP) / RAMP;
    if (k <= 0) return g;
    const d = this.p.set(x, this.kind.deck - BALL, Math.max(z, end) - this.kind.long).applyQuaternion(this.root.quaternion).y + this.root.position.y;
    return k >= 1 ? d : g + (d - g) * k;
  }

  /** One frame; true when it has reached the deck or the ground */
  step(dt: number, pos: THREE.Vector3, quat: THREE.Quaternion): boolean {
    this.rolled = 0;
    if (this.phase === 'on') { seatOn(this.root, this.kind, this.spec, this.turned, pos, quat); return false; }
    this.t += this.phase === 'up' ? dt : -dt * 1.5;
    const t = this.t - this.first, k = smooth(this.t / this.first), up = Math.max(0, t) * PULL, z = t > 0 ? Math.min(0, this.start + up) : this.z0 + (this.start - this.z0) * k, x = t > 0 ? 0 : this.x0 * (1 - k);
    const dir = this.turned ? -1 : 1, half = this.spec.wheelbase / 2;
    this.rolled = (z - this.last) * dir * (this.last ? 1 : 0);
    this.last = z;
    const a = this.under(x, z + half), b = this.under(x, z - half), w = this.world(x, z), h = this.root.rotation.y, pitch = -Math.atan2(a - b, half * 2);
    const roll = this.root.rotation.z * smooth((z - this.start) / -this.start);
    quat.setFromEuler(new THREE.Euler(pitch, h, roll, 'YXZ'));
    if (this.turned) quat.multiply(HALF_TURN);
    const mid = this.spec.wheelbase * (0.5 - this.spec.frontWeightBias) * dir;
    this.n.copy(Y).applyQuaternion(quat);
    pos.set(w.x - Math.sin(h) * mid, (a + b) / 2, w.z - Math.cos(h) * mid).addScaledVector(this.n, this.spec.cgHeight - 0.045);
    pos.y += Math.sin(pitch) * mid;
    if (t < 0 && this.phase === 'up') {
      // From however it stood or lay to straight behind the ramps
      const r = smooth(this.t / this.first);
      this.q.slerpQuaternions(this.fromQ, quat, r);
      quat.copy(this.q);
      pos.y = Math.max(pos.y, this.from.y + (pos.y - this.from.y) * r);
      if (this.t < 0.5) pos.lerpVectors(this.from, this.p.copy(pos), smooth(this.t / 0.5));
    }
    if (this.phase === 'up') { if (t >= this.line) { this.phase = 'on'; return true; } return false; }
    return t <= 0;
  }
  /** Off again */
  off(): void { if (this.phase === 'on') this.t = this.first + this.line; this.phase = 'down'; }
  /** End of the rope on the front wall of the trailer */
  rope(out: THREE.Vector3): THREE.Vector3 { return out.set(0, this.kind.deck - BALL + 0.34, this.kind.length / 2 - 0.05 - this.kind.long).applyQuaternion(this.root.quaternion).add(this.root.position); }
}
