import * as THREE from 'three';
import type { Obstacle } from '../physics/tireContactTypes';
import type { RemoteVehicleCollider, VehiclePhysics } from '../physics/vehiclePhysics';
import type { GameWorld } from '../world/worldTypes';
import type { WinchAnchor } from '../world/testBenchTerrain';
import { TrailerModel } from '../vehicles/trailerModel';
import { cargoKind, cargoMesh, isHeavy, type CargoId } from './cargo';
import { trailerKind, TRAILERS, type TrailerKind } from './vans';

/** Position of the ball on the truck [x, y, z], yaw, pitch, roll, goods ('' = empty), kind */
export type TrailerNetState = [number, number, number, number, number, number, string, string?];
/** Ground to ball (m); everything else comes with the kind */
const BALL = 0.5;
/** Where a friend's rope is tied: just behind the deck, over the ground */
const tailOf = (k: TrailerKind): number => k.length / 2 + 0.05, HOOK = 0.55;
const GROUND_SOFT = new Set(['mud', 'soupy_bog', 'snow', 'sand', 'forest_soil', 'grass']);
/** Heat the brakes of the truck take before they fade (J), and how fast it leaves them (1/s) */
const HOT = 0.95e6, COOL = 1 / 55;
/** Hitch as a stiff spring */
const K = 260000, C = 21000, MOST = 70000;
const ROLL: Record<string, number> = { asphalt: 0.014, rock: 0.025, packed_dirt: 0.03, gravel: 0.035, forest_soil: 0.05, grass: 0.05, snow: 0.04, sand: 0.06, mud: 0.055, soupy_bog: 0.08 };
const Y = new THREE.Vector3(0, 1, 0);

/** How fast the ground makes it dirty per metre, and how dirty at most. Hard ground shakes the mud off again. */
const DIRT: Record<string, [number, number]> = { mud: [0.05, 1], soupy_bog: [0.09, 1], forest_soil: [0.006, 0.4], grass: [0.004, 0.3], packed_dirt: [0.004, 0.35], gravel: [0.003, 0.25], sand: [0.004, 0.2] };

/** The model with its goods and the mud of the way. Origin: the ball on the truck. */
export class TrailerVisual {
  readonly root = new THREE.Group();
  private readonly model: TrailerModel;
  private spin = 0;
  private way = 0;
  constructor(private readonly scene: THREE.Scene, private readonly kind: TrailerKind, goods: CargoId | null, private readonly world: GameWorld | null = null, public mud = 0) {
    this.model = new TrailerModel(kind, BALL);
    this.root.add(this.model.root);
    if (goods) { const m = cargoMesh(goods); m.position.set(0, kind.deck - BALL, -kind.long); this.root.add(m); }
    this.root.rotation.order = 'YXZ';
    if (mud) this.model.mud(mud);
    scene.add(this.root);
  }
  set(x: number, y: number, z: number, yaw: number, pitch: number, roll: number, moved: number): void {
    this.root.position.set(x, y, z);
    this.root.rotation.set(pitch, yaw, roll);
    this.model.lift(pitch < -0.4);
    this.model.ramps(this.flaps, 0.08);
    if (!moved) return;
    this.spin = (this.spin + moved / this.kind.wheel) % (Math.PI * 2);
    this.model.turn(this.spin);
    if (!this.world || (this.way += Math.abs(moved)) < 0.7) return;
    const L = this.kind.long, tx = x - Math.sin(yaw) * L, tz = z - Math.cos(yaw) * L, g = this.world.sampleGround(tx, tz), [per, most] = (this.world.mireAt?.(tx, tz) ?? 0) > 0.2 ? DIRT.mud : DIRT[g.surface] ?? [0, 0];
    this.mud = g.waterDepth > 0.15 ? Math.max(0, this.mud - this.way * 0.08) : this.mud < most ? Math.min(most, this.mud + this.way * per) : this.mud - (this.mud - most) * this.way * 0.0015;
    this.way = 0;
    this.model.mud(this.mud);
  }
  /** See TrailerModel.ramps */
  flaps: 0 | 1 | 2 = 0;
  soil(v: number): void { this.model.mud((this.mud = v)); }
  brake(on: boolean): void { this.model.brake(on); }
  /** On this floor with the middle of its deck here, for the shop */
  stand(x: number, z: number, yaw: number, floor: (x: number, z: number) => number): void {
    const s = Math.sin(yaw), c = Math.cos(yaw), L = this.kind.long, H = this.kind.half, f = floor(x + s * 0.8, z + c * 0.8), b = floor(x - s * 0.8, z - c * 0.8), l = floor(x + c * H, z - s * H), r = floor(x - c * H, z + s * H), pitch = -Math.atan2(f - b, 1.6);
    this.set(x + s * L, (f + b + l + r) / 4 + BALL - Math.sin(pitch) * L, z + c * L, yaw, pitch, Math.atan2(l - r, 2 * H), 0);
  }
  dispose(): void { this.scene.remove(this.root); this.model.dispose(); }
}

let sample: THREE.Object3D | null = null;
/**
 * Draws up all trailers behind the loading picture and gives one to be compiled with the map: otherwise the game stood
 * still for two seconds when the first one came into sight, say behind the truck of a friend.
 */
export async function trailerSample(): Promise<THREE.Object3D> {
  if (sample) return sample;
  const g = new THREE.Group();
  for (const k of TRAILERS) { g.add(new TrailerModel(k, BALL).root); await new Promise((r) => setTimeout(r, 0)); }
  g.add(cargoMesh('tank'));
  g.visible = false;
  return (sample = g);
}

/** The trailer behind the player's truck: a body of its own on wheels, tied to the truck by the ball. */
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
  /** Yaw, pitch and roll one step ago: drawn between the steps like the truck */
  private readonly was = [0, 0, 0];
  mass: number;
  goods: CargoId | null = null;
  /** Weight of the goods */
  private kg = 0;
  private visual: TrailerVisual;
  private readonly ball = new THREE.Vector3();
  private readonly back = new THREE.Vector3();
  private readonly f = new THREE.Vector3();
  private readonly arm = new THREE.Vector3();
  private readonly turn = new THREE.Vector3();
  private readonly inv = new THREE.Quaternion();

  private readonly scene: THREE.Scene;

  constructor(scene: THREE.Scene, private readonly truck: VehiclePhysics, private readonly world: GameWorld, readonly kind: TrailerKind) {
    this.scene = scene;
    this.mass = kind.tare;
    this.visual = new TrailerVisual(scene, kind, null, world);
    this.place();
  }

  /** Goods go onto the deck, or off it */
  fill(goods: CargoId | null, kg = 0): void {
    if (goods !== this.goods) {
      const was = this.visual;
      this.visual = new TrailerVisual(this.scene, this.kind, goods, this.world, was.mud);
      this.visual.root.visible = was.root.visible;
      was.dispose();
    }
    this.goods = goods;
    this.kg = kg;
    this.mass = this.kind.tare + kg;
    this.heat = this.hit = 0;
  }

  get root(): THREE.Object3D { return this.visual.root; }
  /** Mud on it, for the car wash */
  get mud(): number { return this.visual.mud; }
  soil(v: number): void { this.visual.soil(v); }
  /** The truck of a friend on the deck (kg), and what the ramps do meanwhile */
  loading = false;
  carry(kg: number, flaps: 0 | 1 | 2): void {
    this.loading = flaps === 1;
    this.visual.flaps = flaps;
    if (this.goods || kg === this.kg) return;
    this.kg = kg;
    this.mass = this.kind.tare + kg;
    this.heat = 0;
  }
  /** Where the rope of a friend is tied */
  tail(out: THREE.Vector3): THREE.Vector3 { const TAIL = tailOf(this.kind); return out.set(this.x - Math.sin(this.yaw) * TAIL, this.y + HOOK, this.z - Math.cos(this.yaw) * TAIL); }

  /** Straight behind the truck */
  place(): void {
    const LONG = this.kind.long, p = this.truck, f = this.f.set(0, 0, 1).applyQuaternion(p.quaternion);
    this.yaw = Math.atan2(f.x, f.z);
    p.getRearHookWorldPos(this.ball);
    this.x = this.ball.x - Math.sin(this.yaw) * LONG;
    this.z = this.ball.z - Math.cos(this.yaw) * LONG;
    this.vx = p.velocity.x; this.vz = p.velocity.z; this.w = 0;
    this.over = this.tip = 0;
    this.fallen = false;
    this.settle(1);
    this.was[0] = this.yaw; this.was[1] = this.pitch; this.was[2] = this.roll;
  }

  /** Under the helicopter: it swings in behind the truck and hangs down from the hook */
  hang(dt: number): void {
    const p = this.truck, f = this.f.set(0, 0, 1).applyQuaternion(p.quaternion), k = 1 - Math.exp(-dt * 2.2), turn = Math.atan2(f.x, f.z) - this.yaw, b = p.getRearHookWorldPos(this.ball), L = this.kind.long;
    this.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * k;
    // Close to the ground its wheels stand on it
    this.pitch = Math.max(this.pitch + (-0.55 - this.pitch) * k, -Math.atan2(b.y - BALL - this.world.sampleGround(this.x, this.z).height, L));
    this.roll -= this.roll * k;
    this.x = b.x - Math.sin(this.yaw) * L; this.z = b.z - Math.cos(this.yaw) * L; this.y = b.y - BALL + Math.sin(this.pitch) * L;
    this.vx = this.vz = this.w = 0;
    this.was[0] = this.yaw; this.was[1] = this.pitch; this.was[2] = this.roll;
  }

  /** Height and lean from the ground under the wheels */
  private settle(k: number): void {
    const LONG = this.kind.long, HALF = this.kind.half, s = Math.sin(this.yaw), c = Math.cos(this.yaw), W = this.world, sink = 0.1 * this.kind.soft * Math.min(1.5, W.mireAt?.(this.x, this.z) ?? 0);
    const l = W.sampleGround(this.x + c * HALF, this.z - s * HALF).height, r = W.sampleGround(this.x - c * HALF, this.z + s * HALF).height, y = (l + r) / 2 - sink;
    this.y += (y - this.y) * k;
    this.roll += (Math.atan2(l - r, 2 * HALF) - this.roll) * k;
    this.pitch = -Math.atan2(this.ball.y - BALL - this.y, LONG);
  }

  step(dt: number): void {
    this.was[0] = this.yaw; this.was[1] = this.pitch; this.was[2] = this.roll;
    const LONG = this.kind.long, TAIL = tailOf(this.kind), p = this.truck, W = this.world, m = this.mass, ball = p.getRearHookWorldPos(this.ball);
    if (Math.hypot(ball.x - this.x, ball.z - this.z) > LONG + 1.6 || Math.abs(ball.y - BALL - this.y) > 2.6) this.place();
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), I = m * 1.9;
    // Ball of the truck against the coupling of the trailer
    const cx = this.x + s * LONG, cz = this.z + c * LONG;
    this.arm.copy(ball).sub(p.position);
    const bv = this.back.crossVectors(p.angularVelocity, this.arm).add(p.velocity);
    const J = (p as unknown as { invInertiaBody: THREE.Vector3 }).invInertiaBody, D = C + K * dt;
    const ex = (ball.x - cx) * K + (bv.x - this.vx - this.w * LONG * c) * D, ez = (ball.z - cz) * K + (bv.z - this.vz + this.w * LONG * s) * D;
    // The force as it is at the end of the step. Taken from its beginning, a spring this stiff throws a light trailer to
    // and fro with every step: it trembled. (A00, A01, A11) = how far both ends give way to a force in the plane
    const give = 1 / m + 1 / (p.spec.massKg + p.loadKg) + this.arm.y * this.arm.y * J.x, tw = (LONG * LONG) / I, ax = this.arm.x, az = this.arm.z, e = D * dt;
    const A00 = 1 + e * (give + tw * c * c + J.y * az * az), A11 = 1 + e * (give + tw * s * s + J.y * ax * ax), A01 = -e * (tw * c * s + J.y * ax * az), det = A00 * A11 - A01 * A01;
    let fx = (A11 * ex - A01 * ez) / det, fz = (A00 * ez - A01 * ex) / det;
    const all = Math.hypot(fx, fz);
    if (all > MOST) { fx *= MOST / all; fz *= MOST / all; }

    // Wheels: they roll along and hold sideways
    const g = W.sampleGround(this.x, this.z), mire = W.mireAt?.(this.x, this.z) ?? 0, along = this.vx * s + this.vz * c, side = this.vx * c - this.vz * s;
    const soft = GROUND_SOFT.has(g.surface) ? this.kind.soft : 1, braked = this.kind.brakes && p.brakeHeatW > 800 ? 0.28 : 0;
    const drag = ((ROLL[g.surface] ?? 0.05) * soft + 0.1 * mire * this.kind.soft + braked) * m * 9.81 + 40 * Math.max(0, g.waterDepth) * along * along;
    const hold = 0.65 * m * 9.81, fr = -Math.max(-drag, Math.min(drag, along * m * 12)), fs = -Math.max(-hold, Math.min(hold, side * m * 30));
    // Downhill it pushes, uphill it hangs on the truck
    const n = g.normal, pull = m * 9.81, gx = pull * n.x * n.y, gz = pull * n.z * n.y;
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
    const more = Math.min(1, this.kg / 900) * (this.kind.brakes ? 0.6 : 1);
    this.heat = Math.max(0, this.heat + ((p.brakeHeatW * more) / HOT - this.heat * COOL) * dt);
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
    const up = fx * s + fz * c, F = this.f.set(-fx, -up * Math.tan(-this.pitch) - m * 0.08 * 9.81, -fz), q = p.quaternion;
    p.velocity.addScaledVector(F, dt / (p.spec.massKg + p.loadKg));
    this.turn.crossVectors(this.arm, F);
    this.turn.y += lock;
    this.turn.applyQuaternion(this.inv.copy(q).invert()).multiply(J).applyQuaternion(q);
    p.angularVelocity.addScaledVector(this.turn, dt);

    // Too quick round a bend or too steep a slope to the side
    const lean = Math.sin(this.roll) + (along * this.w) / 9.81;
    this.tip = Math.abs(lean) / ((this.kind.half / (this.kg > 0 ? this.kind.high : 0.62)) * 0.72);
    this.over = this.tip > 1 ? this.over + dt : Math.max(0, this.over - dt * 2);
    if (this.over > 0.45) this.fallen = true;
  }

  /** Trunks, rocks and walls push the deck aside */
  private bump(list: ReadonlyArray<Obstacle>): void {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), R = this.kind.half + 0.06;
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
  draw(pos: THREE.Vector3, quat: THREE.Quaternion, dt: number, part = 1): void {
    const p = this.truck, b = this.back.copy(p.getRearHookWorldPos(this.back)).sub(p.position).applyQuaternion(this.inv.copy(p.quaternion).invert()).applyQuaternion(quat).add(pos);
    const [y, i, r] = this.was;
    this.visual.set(b.x, b.y, b.z, y + (this.yaw - y) * part, i + (this.pitch - i) * part, r + (this.roll - r) * part, (this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw)) * dt);
    this.visual.brake(p.brakeHeatW > 800);
  }

  /** For the other players */
  report(): TrailerNetState {
    const r = (v: number): number => Math.round(v * 1000) / 1000, b = this.truck.getRearHookWorldPos(this.back);
    return [r(b.x), r(b.y), r(b.z), r(this.yaw), r(this.pitch), r(this.roll), this.goods ?? '', this.kind.id];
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
    return Array.isArray(t) && (t.length === 7 || t.length === 8) && t.slice(0, 6).every((v) => Number.isFinite(v)) && (t[6] === '' || isHeavy(cargoKind(t[6])?.id)) && (t.length === 7 || trailerKind(t[7])) ? t as TrailerNetState : null;
  }
  /** Looks the same as long as this is the same */
  static look(t: TrailerNetState): string { return `${t[7] ?? 'twin'}/${t[6]}`; }
  readonly look: string;
  readonly kind: TrailerKind;
  set flaps(v: 0 | 1 | 2) { this.visual.flaps = v; }

  get root(): THREE.Object3D { return this.visual.root; }
  /** Everybody can hold it back with a rope, only its owner's game moves it */
  readonly tail: WinchAnchor;

  constructor(scene: THREE.Scene, id: string, t: TrailerNetState, private readonly world: GameWorld | null = null) {
    this.look = RemoteTrailer.look(t);
    this.kind = trailerKind(t[7]) ?? TRAILERS[1];
    this.tail = { id: `trail@${id}`, position: new THREE.Vector3(0, -100, 0), kind: 'post' };
    world?.winchAnchors.push(this.tail);
    this.visual = new TrailerVisual(scene, this.kind, (t[6] || null) as CargoId | null, world);
    this.collider = { id: `trailer:${id}`, position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), velocity: new THREE.Vector3(), halfLength: this.kind.length / 2 + 0.25, halfWidth: this.kind.half + 0.08 };
  }

  /** As dirty as this from the start, for the replay */
  soil(v: number): void { this.visual.soil(v); }

  /** `ball`: where the hook of the friend's truck is drawn, so that both stay together */
  update(dt: number, t: TrailerNetState, ball: THREE.Vector3, braking = false): void {
    this.visual.brake(braking);
    const LONG = this.kind.long, TAIL = tailOf(this.kind), a = this.at, c = this.collider;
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
