import * as THREE from 'three';
import type { Obstacle } from '../physics/tireContactTypes';
import type { RemoteVehicleCollider, VehiclePhysics } from '../physics/vehiclePhysics';
import type { GameWorld } from '../world/worldTypes';
import type { WinchAnchor } from '../world/testBenchTerrain';
import { cargoKind, isHeavy, trailerMesh, type CargoId } from './cargo';

/** Position of the ball on the truck [x, y, z], yaw, pitch, roll, goods */
export type TrailerNetState = [number, number, number, number, number, number, string];
/** Ball to the middle of the axles, ground to ball, half track (m) and its own weight (kg) */
const LONG = 3.35, BALL = 0.5, HALF = 0.92, TARE = 320;
/** Height of the middle of goods and trailer over the ground, for tipping */
const HIGH = 1.05;
/** Where a friend's rope is tied: behind the axles, over the ground */
const TAIL = 1.7, HOOK = 0.55;
/** Heat the brakes of the truck take before they fade (J), and how fast it leaves them (1/s) */
const HOT = 0.95e6, COOL = 1 / 55;
/** Hitch as a stiff spring */
const K = 260000, C = 21000, MOST = 70000;
const ROLL: Record<string, number> = { asphalt: 0.014, rock: 0.025, packed_dirt: 0.03, gravel: 0.035, forest_soil: 0.05, grass: 0.05, snow: 0.04, sand: 0.06, mud: 0.055, soupy_bog: 0.08 };
const Y = new THREE.Vector3(0, 1, 0);

/** Two axles close together, drawbar, wheels that turn, goods on the deck. Origin: the ball on the truck. */
class TrailerVisual {
  readonly root = new THREE.Group();
  private readonly wheels: THREE.Object3D[] = [];
  private spin = 0;
  constructor(private readonly scene: THREE.Scene, goods: CargoId) {
    const m = trailerMesh(goods, LONG, BALL);
    this.root.add(m.body);
    for (const w of m.wheels) { this.root.add(w); this.wheels.push(w); }
    this.root.rotation.order = 'YXZ';
    scene.add(this.root);
  }
  set(x: number, y: number, z: number, yaw: number, pitch: number, roll: number, moved: number): void {
    this.root.position.set(x, y, z);
    this.root.rotation.set(pitch, yaw, roll);
    this.spin += moved / 0.36;
    for (const w of this.wheels) w.rotation.x = this.spin;
  }
  dispose(): void { this.scene.remove(this.root); }
}

/** A loaded trailer behind the player's truck: a body of its own on wheels, tied to the truck by the ball. */
export class Trailer {
  /** Middle between the axles */
  x = 0; z = 0; y = 0; yaw = 0; pitch = 0; roll = 0;
  vx = 0; vz = 0; w = 0;
  /** 1 = about to fall over */
  tip = 0;
  fallen = false;
  /** Hardest knock against something since the last look (m/s) */
  hit = 0;
  /** Ropes of friends on the tail */
  ropes: Array<{ from: THREE.Vector3; v: THREE.Vector3; rest: number }> = [];
  /** Pull of those ropes (N) */
  held = 0;
  /** 0 = cold brakes, from 1 on they fade */
  heat = 0;
  private over = 0;
  private readonly mass: number;
  private readonly visual: TrailerVisual;
  private readonly ball = new THREE.Vector3();
  private readonly back = new THREE.Vector3();
  private readonly f = new THREE.Vector3();
  private readonly arm = new THREE.Vector3();
  private readonly turn = new THREE.Vector3();
  private readonly inv = new THREE.Quaternion();

  constructor(scene: THREE.Scene, private readonly truck: VehiclePhysics, private readonly world: GameWorld, readonly goods: CargoId, kg: number) {
    this.mass = TARE + kg;
    this.visual = new TrailerVisual(scene, goods);
    this.place();
  }

  get root(): THREE.Object3D { return this.visual.root; }
  /** Where the rope of a friend is tied */
  tail(out: THREE.Vector3): THREE.Vector3 { return out.set(this.x - Math.sin(this.yaw) * TAIL, this.y + HOOK, this.z - Math.cos(this.yaw) * TAIL); }

  /** Straight behind the truck */
  place(): void {
    const p = this.truck, f = this.f.set(0, 0, 1).applyQuaternion(p.quaternion);
    this.yaw = Math.atan2(f.x, f.z);
    p.getRearHookWorldPos(this.ball);
    this.x = this.ball.x - Math.sin(this.yaw) * LONG;
    this.z = this.ball.z - Math.cos(this.yaw) * LONG;
    this.vx = p.velocity.x; this.vz = p.velocity.z; this.w = 0;
    this.over = this.tip = 0;
    this.fallen = false;
    this.settle(1);
  }

  /** Height and lean from the ground under the wheels */
  private settle(k: number): void {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), W = this.world, sink = 0.1 * Math.min(1.5, W.mireAt?.(this.x, this.z) ?? 0);
    const l = W.sampleGround(this.x + c * HALF, this.z - s * HALF).height, r = W.sampleGround(this.x - c * HALF, this.z + s * HALF).height, y = (l + r) / 2 - sink;
    this.y += (y - this.y) * k;
    this.roll += (Math.atan2(l - r, 2 * HALF) - this.roll) * k;
    this.pitch = -Math.atan2(this.ball.y - BALL - this.y, LONG);
  }

  step(dt: number): void {
    const p = this.truck, W = this.world, m = this.mass, ball = p.getRearHookWorldPos(this.ball);
    if (Math.hypot(ball.x - this.x, ball.z - this.z) > LONG + 1.6 || Math.abs(ball.y - BALL - this.y) > 2.6) this.place();
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), I = m * 1.9;
    // Ball of the truck against the coupling of the trailer
    const cx = this.x + s * LONG, cz = this.z + c * LONG;
    this.arm.copy(ball).sub(p.position);
    const bv = this.back.crossVectors(p.angularVelocity, this.arm).add(p.velocity);
    let fx = (ball.x - cx) * K + (bv.x - this.vx - this.w * LONG * c) * C, fz = (ball.z - cz) * K + (bv.z - this.vz + this.w * LONG * s) * C;
    const all = Math.hypot(fx, fz);
    if (all > MOST) { fx *= MOST / all; fz *= MOST / all; }

    // Wheels: they roll along and hold sideways
    const g = W.sampleGround(this.x, this.z), mire = W.mireAt?.(this.x, this.z) ?? 0, along = this.vx * s + this.vz * c, side = this.vx * c - this.vz * s;
    const drag = ((ROLL[g.surface] ?? 0.05) + 0.1 * mire) * m * 9.81 + 40 * Math.max(0, g.waterDepth) * along * along;
    const hold = 0.65 * m * 9.81, fr = -Math.max(-drag, Math.min(drag, along * m * 12)), fs = -Math.max(-hold, Math.min(hold, side * m * 30));
    // Downhill it pushes, uphill it hangs on the truck
    const n = g.normal, gx = m * 9.81 * n.x * n.y, gz = m * 9.81 * n.z * n.y;
    this.vx += ((fx + fr * s + fs * c + gx) / m) * dt;
    this.vz += ((fz + fr * c - fs * s + gz) / m) * dt;
    this.w += ((LONG * (c * fx - s * fz)) / I - this.w * 1.2) * dt;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.yaw += this.w * dt;

    // A friend behind holds it back, or pulls the tail out of the ditch
    this.held = 0;
    for (const r of this.ropes) {
      const tx = this.x - s * TAIL, tz = this.z - c * TAIL, dx = r.from.x - tx, dz = r.from.z - tz, dy = r.from.y - this.y - HOOK, d = Math.hypot(dx, dy, dz);
      if (d <= r.rest || d > 44) continue;
      const ux = dx / d, uz = dz / d, away = (r.v.x - this.vx + this.w * TAIL * c) * ux + (r.v.z - this.vz - this.w * TAIL * s) * uz, n = Math.max(0, Math.min(30000, (d - r.rest) * 26000 + away * 3600));
      this.vx += (ux * n / m) * dt;
      this.vz += (uz * n / m) * dt;
      this.w += ((-TAIL * (c * ux - s * uz) * n) / I) * dt;
      this.held += n;
    }
    // The truck brakes for both: on a long slope that is more than its brakes can take
    this.heat = Math.max(0, this.heat + (p.brakeHeatW / HOT - this.heat * COOL) * dt);
    p.brakeFade = 1 - 0.62 * Math.max(0, Math.min(1, (this.heat - 0.85) / 0.45));

    // Folded up behind the truck: the drawbar lies against the bumper
    const fw = this.f.set(0, 0, 1).applyQuaternion(p.quaternion), bend = Math.atan2(Math.sin(this.yaw - Math.atan2(fw.x, fw.z)), Math.cos(this.yaw - Math.atan2(fw.x, fw.z)));
    let lock = 0;
    if (Math.abs(bend) > 1.15) {
      lock = Math.max(-26000, Math.min(26000, (Math.abs(bend) - 1.15) * Math.sign(bend) * 90000 + (this.w - p.angularVelocity.y) * 6000));
      this.w -= (lock / I) * dt;
    }
    const near = W.obstaclesNear?.(this.x, this.z);
    if (near) this.bump(near);
    this.settle(Math.min(1, dt * 14));

    // The same force back on the truck, and a tenth of the weight on the ball
    const up = fx * s + fz * c, F = this.f.set(-fx, -up * Math.tan(-this.pitch) - m * 0.08 * 9.81, -fz), q = p.quaternion, J = (p as unknown as { invInertiaBody: THREE.Vector3 }).invInertiaBody;
    p.velocity.addScaledVector(F, dt / (p.spec.massKg + p.loadKg));
    this.turn.crossVectors(this.arm, F);
    this.turn.y += lock;
    this.turn.applyQuaternion(this.inv.copy(q).invert()).multiply(J).applyQuaternion(q);
    p.angularVelocity.addScaledVector(this.turn, dt);

    // Too quick round a bend or too steep a slope to the side
    const lean = Math.sin(this.roll) + (along * this.w) / 9.81;
    this.tip = Math.abs(lean) / ((HALF / HIGH) * 0.72);
    this.over = this.tip > 1 ? this.over + dt : Math.max(0, this.over - dt * 2);
    if (this.over > 0.45) this.fallen = true;
  }

  /** Trunks, rocks and walls push the deck aside */
  private bump(list: ReadonlyArray<Obstacle>): void {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), R = 0.98;
    for (const o of list) {
      const far = 4 + (o.radius || Math.hypot(o.hx, o.hz));
      if ((o.x - this.x) ** 2 + (o.z - this.z) ** 2 > far * far || this.y + 0.35 > o.yMax || this.y + 1.2 < o.yMin) continue;
      for (const a of [0.85, -0.85]) {
        const px = this.x + s * a, pz = this.z + c * a;
        let dx = px - o.x, dz = pz - o.z, reach = R + o.radius;
        if (!(o.radius > 0)) {
          const lx = dx * o.cos - dz * o.sin, lz = dx * o.sin + dz * o.cos, ox = lx - Math.max(-o.hx, Math.min(o.hx, lx)), oz = lz - Math.max(-o.hz, Math.min(o.hz, lz));
          dx = ox * o.cos + oz * o.sin; dz = -ox * o.sin + oz * o.cos; reach = R;
        }
        const d = Math.hypot(dx, dz);
        if (d >= reach || d < 1e-4) continue;
        const nx = dx / d, nz = dz / d, push = Math.min(0.06, (reach - d) * 0.5), into = this.vx * nx + this.vz * nz;
        this.x += nx * push; this.z += nz * push;
        if (into < 0) { this.vx -= nx * into * 1.05; this.vz -= nz * into * 1.05; this.hit = Math.max(this.hit, -into); }
        this.w += (c * nx - s * nz) * a * push * 1.5;
      }
    }
  }

  /** Hung on the truck as it is drawn */
  draw(pos: THREE.Vector3, quat: THREE.Quaternion, dt: number): void {
    const p = this.truck, b = this.back.copy(p.getRearHookWorldPos(this.back)).sub(p.position).applyQuaternion(this.inv.copy(p.quaternion).invert()).applyQuaternion(quat).add(pos);
    this.visual.set(b.x, b.y, b.z, this.yaw, this.pitch, this.roll, (this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw)) * dt);
  }

  /** For the other players */
  report(): TrailerNetState {
    const r = (v: number): number => Math.round(v * 1000) / 1000, b = this.truck.getRearHookWorldPos(this.back);
    return [r(b.x), r(b.y), r(b.z), r(this.yaw), r(this.pitch), r(this.roll), this.goods];
  }

  dispose(): void { this.truck.brakeFade = 1; this.visual.dispose(); }
}

/** The trailer of a friend: seen and bumped into */
export class RemoteTrailer {
  readonly collider: RemoteVehicleCollider;
  private readonly visual: TrailerVisual;
  private at: number[] | null = null;
  private readonly was = new THREE.Vector3();

  /** Null for anything that is not a proper trailer: it comes from the network */
  static valid(t: unknown): TrailerNetState | null {
    return Array.isArray(t) && t.length === 7 && t.slice(0, 6).every((v) => Number.isFinite(v)) && isHeavy(cargoKind(t[6])?.id) ? t as TrailerNetState : null;
  }

  get root(): THREE.Object3D { return this.visual.root; }
  /** Everybody can hold it back with a rope, only its owner's game moves it */
  readonly tail: WinchAnchor;

  constructor(scene: THREE.Scene, id: string, readonly goods: CargoId, private readonly world: GameWorld | null = null) {
    this.tail = { id: `trail@${id}`, position: new THREE.Vector3(0, -100, 0), kind: 'post' };
    world?.winchAnchors.push(this.tail);
    this.visual = new TrailerVisual(scene, goods);
    this.collider = { id: `trailer:${id}`, position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), velocity: new THREE.Vector3(), halfLength: 1.9, halfWidth: 1 };
  }

  /** `ball`: where the hook of the friend's truck is drawn, so that both stay together */
  update(dt: number, t: TrailerNetState, ball: THREE.Vector3): void {
    const a = this.at, c = this.collider;
    if (!a || Math.hypot(ball.x - this.was.x, ball.z - this.was.z) > 6) this.at = [t[3], t[4], t[5]];
    else for (let i = 0; i < 3; i++) { const e = (t[3 + i] as number) - a[i]; a[i] += Math.atan2(Math.sin(e), Math.cos(e)) * (1 - Math.exp(-dt * 10)); }
    const [yaw, pitch, roll] = this.at!, moved = a ? (ball.x - this.was.x) * Math.sin(yaw) + (ball.z - this.was.z) * Math.cos(yaw) : 0;
    this.visual.set(ball.x, ball.y, ball.z, yaw, pitch, roll, Math.abs(moved) < 3 ? moved : 0);
    const x = ball.x - Math.sin(yaw) * LONG, z = ball.z - Math.cos(yaw) * LONG;
    if (a && dt > 0) c.velocity.set((x - c.position.x) / dt, 0, (z - c.position.z) / dt); else c.velocity.set(0, 0, 0);
    if (c.velocity.lengthSq() > 1600) c.velocity.set(0, 0, 0);
    c.position.set(x, ball.y + 0.3, z);
    c.quaternion.setFromAxisAngle(Y, yaw);
    this.was.copy(ball);
    this.tail.position.set(x - Math.sin(yaw) * TAIL, ball.y - BALL + LONG * Math.sin(pitch) + HOOK, z - Math.cos(yaw) * TAIL);
  }

  dispose(): void { this.visual.dispose(); const l = this.world?.winchAnchors, i = l?.indexOf(this.tail) ?? -1; if (i >= 0) l!.splice(i, 1); }
}
