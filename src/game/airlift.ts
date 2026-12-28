import * as THREE from 'three';
import { BELLY, RING, type HeliPose } from '../vehicles/helicopter';

export type LiftPhase = 'off' | 'come' | 'hook' | 'lift' | 'fly' | 'lower' | 'free' | 'leave';
export interface LiftGoal { x: number; z: number; heading: number; name: string }

const ROPE = 12.5, SHORT = 1.6;
/** Metres the truck keeps above the land on its way, and the steepest climb */
const CLEAR = 26, SLOPE = 0.22, STEP = 15;
const COME = 9, HOOK = 4.6, FREE = 2.6, LEAVE = 10;
const VMAX = 44, ACC = 2.6, G = 9.81;
const smooth = (t: number): number => { const x = Math.max(0, Math.min(1, t)); return x * x * (3 - 2 * x); };
const turn = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** The flight of a truck on a rope: comes, hooks up, lifts, carries, sets down and leaves. Knows nothing about money or pictures. */
export class Airlift {
  phase: LiftPhase = 'off';
  goal: LiftGoal | null = null;
  readonly heli: HeliPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, rope: SHORT };
  readonly ring = new THREE.Vector3();
  /** Speed of the truck through the air */
  readonly velocity = new THREE.Vector3();
  /** The hook is in: may the flight begin? */
  onHook: (() => boolean) | null = null;
  /** Where exactly the truck will stand, asked when it is above the place */
  onLower: ((goal: LiftGoal) => { p: THREE.Vector3; q: THREE.Quaternion }) | null = null;
  onDown: (() => void) | null = null;

  private t = 0;
  private readonly from = new THREE.Vector3();
  private readonly q0 = new THREE.Quaternion();
  private readonly end = new THREE.Vector3();
  private readonly q1 = new THREE.Quaternion();
  private dir = 0;
  private yaw0 = 0;
  private truckYaw = 0;
  private dist = 0;
  private vmax = 0;
  private profile: number[] = [];
  private liftTime = 0;
  private lowerTime = 0;
  private topY = 0;
  /** Swing of the load: tangent of the angle, forward and to the side of the world axes */
  private readonly sway = new THREE.Vector2();
  private readonly swayV = new THREE.Vector2();
  private readonly lastV = new THREE.Vector2();
  private readonly lastP = new THREE.Vector3();
  private fresh = true;
  private readonly down = new THREE.Vector3();
  private readonly hang = new THREE.Vector3();
  private readonly qh = new THREE.Quaternion();
  private readonly qy = new THREE.Quaternion();
  private static readonly UP = new THREE.Vector3(0, 1, 0);

  constructor(private readonly ground: (x: number, z: number) => number) {}

  /** The truck hangs on the rope and obeys no other force */
  get holds(): boolean { return this.phase === 'lift' || this.phase === 'fly' || this.phase === 'lower'; }
  /** The driver has to wait */
  get busy(): boolean { return this.holds || this.phase === 'come' || this.phase === 'hook'; }
  get metresLeft(): number { return this.phase === 'fly' ? Math.max(0, this.dist - this.along(this.t).s) : this.phase === 'lower' ? 0 : this.dist; }

  start(p: THREE.Vector3, goal: LiftGoal): void {
    this.goal = goal;
    this.phase = 'come';
    this.t = 0;
    this.from.copy(p);
    this.dist = Math.hypot(goal.x - p.x, goal.z - p.z);
    this.dir = Math.atan2(goal.x - p.x, goal.z - p.z);
    this.heli.yaw = this.dir;
    this.heli.rope = SHORT;
    this.fresh = true;
    this.sway.set(0, 0);
    this.swayV.set(0, 0);
    this.velocity.set(0, 0, 0);
  }

  /** Not hooked up yet, or the player left the map: it turns away */
  cancel(): void { if (this.phase === 'come' || this.phase === 'hook') { this.phase = 'leave'; this.t = 0; this.from.set(this.heli.x, this.heli.y, this.heli.z); } }
  stop(): void { this.phase = 'off'; this.goal = null; }

  /** Heights of the truck on the way: over everything, never steep */
  private plan(): void {
    const n = Math.max(2, Math.ceil(this.dist / STEP)), sx = Math.sin(this.dir), cz = Math.cos(this.dir), h: number[] = [];
    for (let i = 0; i <= n; i++) {
      const s = (i / n) * this.dist, x = this.from.x + sx * s, z = this.from.z + cz * s;
      let top = -Infinity;
      for (const o of [-18, 0, 18]) top = Math.max(top, this.ground(x + cz * o, z - sx * o));
      h.push(top + CLEAR);
    }
    const g = SLOPE * (this.dist / n);
    for (let i = 1; i <= n; i++) h[i] = Math.max(h[i], h[i - 1] - g);
    for (let i = n - 1; i >= 0; i--) h[i] = Math.max(h[i], h[i + 1] - g);
    this.profile = h.map((_, i) => { let v = 0, k = 0; for (let j = Math.max(0, i - 4); j <= Math.min(n, i + 4); j++) { const w = 5 - Math.abs(i - j); v += h[j] * w; k += w; } return v / k; });
  }
  private heightAt(s: number): number {
    const n = this.profile.length - 1, f = Math.max(0, Math.min(n, (s / this.dist) * n)), i = Math.min(n - 1, Math.floor(f)), P = this.profile;
    // Rounded, so that the climb has no corners
    const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(n, i + 2)], u = f - i;
    return b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)));
  }
  /** Way flown after `t` seconds: the speed swells and fades softly */
  private along(t: number): { s: number; done: boolean } {
    const ramp = this.vmax / ACC, T = this.dist / this.vmax + ramp, part = (x: number): number => this.vmax * ramp * (x ** 3 - x ** 4 / 2);
    if (t >= T) return { s: this.dist, done: true };
    if (t < ramp) return { s: part(t / ramp), done: false };
    if (t > T - ramp) return { s: this.dist - part((T - t) / ramp), done: false };
    return { s: this.vmax * (ramp / 2 + t - ramp), done: false };
  }

  /** Moves everything on; while it `holds`, `p` and `q` of the truck are written, otherwise read */
  update(dt: number, p: THREE.Vector3, q: THREE.Quaternion): void {
    if (this.phase === 'off' || dt <= 0) return;
    this.t += dt;
    const h = this.heli, sx = Math.sin(this.dir), cz = Math.cos(this.dir), up = RING + ROPE + BELLY;
    switch (this.phase) {
      case 'come': {
        const u = Math.min(1, this.t / COME), back = 300 * (1 - u) ** 2;
        this.from.copy(p);
        h.x = p.x - sx * back;
        h.z = p.z - cz * back;
        h.y = Math.max(p.y + up + 46 * (1 - smooth(u * 1.05)), this.ground(h.x, h.z) + CLEAR);
        h.rope = SHORT;
        if (u >= 1) this.next('hook');
        break;
      }
      case 'hook': {
        const u = Math.min(1, this.t / HOOK);
        h.x += (p.x - h.x) * Math.min(1, dt * 3);
        h.z += (p.z - h.z) * Math.min(1, dt * 3);
        h.y += (p.y + up - h.y) * Math.min(1, dt * 3);
        h.rope = SHORT + (ROPE - SHORT) * smooth(u * 1.15);
        if (u < 1) break;
        if (this.onHook && !this.onHook()) { this.cancel(); break; }
        this.from.copy(p);
        this.q0.copy(q);
        this.down.set(0, 0, 1).applyQuaternion(q);
        this.yaw0 = this.truckYaw = Math.atan2(this.down.x, this.down.z);
        this.dist = Math.max(1, Math.hypot(this.goal!.x - p.x, this.goal!.z - p.z));
        this.dir = Math.atan2(this.goal!.x - p.x, this.goal!.z - p.z);
        this.vmax = Math.min(VMAX, Math.sqrt(ACC * this.dist));
        this.plan();
        this.liftTime = 2.5 + (this.profile[0] - p.y) / 5;
        this.fresh = true;
        this.next('lift');
        break;
      }
      case 'lift': {
        const u = Math.min(1, this.t / this.liftTime);
        h.x = this.from.x;
        h.z = this.from.z;
        h.y = this.from.y + up + (this.profile[0] - this.from.y) * smooth(u);
        h.yaw += turn(this.dir - h.yaw) * Math.min(1, dt);
        this.carry(dt, p, q, smooth(this.t / 3), 0.6);
        if (u >= 1) this.next('fly');
        break;
      }
      case 'fly': {
        const { s, done } = this.along(this.t);
        h.x = this.from.x + sx * s;
        h.z = this.from.z + cz * s;
        h.y = this.heightAt(s) + up;
        h.yaw += turn(this.dir - h.yaw) * Math.min(1, dt);
        this.truckYaw = this.yaw0 + turn(this.dir - this.yaw0) * smooth(this.t / 9);
        this.carry(dt, p, q, 1, 0.35);
        if (!done) break;
        const to = this.onLower!(this.goal!);
        this.end.copy(to.p);
        this.q1.copy(to.q);
        this.from.set(h.x, h.y, h.z);
        this.yaw0 = this.truckYaw;
        this.topY = h.y;
        this.lowerTime = 4 + (h.y - up - this.end.y) / 5;
        this.next('lower');
        break;
      }
      case 'lower': {
        const u = Math.min(1, this.t / this.lowerTime), k = smooth(this.t / Math.max(3, this.lowerTime * 0.6));
        h.x = this.from.x + (this.end.x - this.from.x) * k;
        h.z = this.from.z + (this.end.z - this.from.z) * k;
        // Quick at first, the last metres slowly
        h.y = this.end.y + up + (this.topY - this.end.y - up) * (1 - smooth(u)) ** 1.25;
        this.down.set(0, 0, 1).applyQuaternion(this.q1);
        this.truckYaw = this.yaw0 + turn(Math.atan2(this.down.x, this.down.z) - this.yaw0) * k;
        this.carry(dt, p, q, 1, 1.4);
        const land = smooth((u - 0.8) / 0.2);
        p.lerp(this.hang.set(this.end.x, p.y, this.end.z), land);
        p.y = Math.max(p.y, this.end.y);
        q.slerp(this.q1, land);
        this.ringAt(p, q);
        if (u < 1) break;
        p.copy(this.end);
        q.copy(this.q1);
        this.velocity.set(0, 0, 0);
        this.from.set(h.x, h.y, h.z);
        this.next('free');
        this.onDown?.();
        break;
      }
      case 'free':
        h.rope = ROPE + (SHORT - ROPE) * smooth(this.t / FREE);
        h.y = this.from.y + 3 * smooth(this.t / FREE);
        if (this.t >= FREE) { this.from.y = h.y; this.next('leave'); }
        break;
      case 'leave': {
        const s = 2.4 * this.t * this.t;
        h.rope = Math.max(SHORT, h.rope - 8 * dt);
        h.x = this.from.x + Math.sin(h.yaw) * s;
        h.z = this.from.z + Math.cos(h.yaw) * s;
        h.y = Math.max(h.y, this.from.y + 0.5 * this.t * this.t, this.ground(h.x, h.z) + CLEAR);
        if (this.t >= LEAVE) this.stop();
        break;
      }
    }
    this.lean(dt);
    if (!this.holds) this.ring.set(h.x, h.y - BELLY - h.rope, h.z);
  }

  private next(phase: LiftPhase): void { this.phase = phase; this.t = 0; }

  /** Nose down to pull away, nose up to brake */
  private lean(dt: number): void {
    const h = this.heli;
    if (this.fresh) { this.fresh = false; this.lastP.set(h.x, h.y, h.z); this.lastV.set(0, 0); if (this.phase === 'come') this.lastV.set(Math.sin(this.dir) * 66, Math.cos(this.dir) * 66); return; }
    const vx = (h.x - this.lastP.x) / dt, vz = (h.z - this.lastP.z) / dt, k = Math.min(1, dt * 2.5);
    const ax = (vx - this.lastV.x) / dt, az = (vz - this.lastV.y) / dt, s = Math.sin(h.yaw), c = Math.cos(h.yaw), lim = (v: number): number => Math.max(-0.3, Math.min(0.3, v));
    // A little of the lean only holds the speed against the air
    h.pitch += (lim((ax * s + az * c) / G + (vx * s + vz * c) * 0.0022) - h.pitch) * k;
    h.roll += (lim(-(ax * c - az * s) / G) - h.roll) * k;
    this.lastP.set(h.x, h.y, h.z);
    this.lastV.set(vx, vz);
  }

  /** Lets the truck hang below the helicopter; `k` = 0 while it still stands on the ground */
  private carry(dt: number, p: THREE.Vector3, q: THREE.Quaternion, k: number, damp: number): void {
    const h = this.heli, L = ROPE + RING, vx = this.fresh ? 0 : (h.x - this.lastP.x) / dt, vz = this.fresh ? 0 : (h.z - this.lastP.z) / dt;
    const ax = this.fresh ? 0 : (vx - this.lastV.x) / dt, az = this.fresh ? 0 : (vz - this.lastV.y) / dt, v = Math.hypot(vx, vz) * 0.0007;
    for (let i = 0; i < 2; i++) {
      this.swayV.x += (-(G / L) * this.sway.x - damp * this.swayV.x - (ax + v * vx) / L) * dt / 2;
      this.swayV.y += (-(G / L) * this.sway.y - damp * this.swayV.y - (az + v * vz) / L) * dt / 2;
      this.sway.addScaledVector(this.swayV, dt / 2);
    }
    this.down.set(this.sway.x, -1, this.sway.y).normalize();
    this.hang.set(h.x, h.y - BELLY, h.z).addScaledVector(this.down, L);
    this.qh.setFromUnitVectors(Airlift.UP, this.down.negate());
    this.qh.multiply(this.qy.setFromAxisAngle(Airlift.UP, this.truckYaw));
    const x = p.x, y = p.y, z = p.z;
    p.x = this.from.x + (this.hang.x - this.from.x) * k;
    p.z = this.from.z + (this.hang.z - this.from.z) * k;
    p.y = this.hang.y;
    if (k < 1) q.slerpQuaternions(this.q0, this.qh, k); else q.copy(this.qh);
    this.velocity.set((p.x - x) / dt, (p.y - y) / dt, (p.z - z) / dt);
    this.ringAt(p, q);
  }

  private ringAt(p: THREE.Vector3, q: THREE.Quaternion): void { this.ring.set(0, RING, 0).applyQuaternion(q).add(p); }
}
