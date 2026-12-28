import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { weatherSurface } from '../render/atmosphere';
import type { Obstacle } from '../physics/tireContactTypes';
import { box, car, farCar } from './cityProps';
import { rnd } from './cityBuildings';

/**
 * Cars that drive through the town. Every car follows a fixed round trip by the clock, so all players of a room see the
 * same traffic without a byte on the network. Close to a truck it is steered for real: it brakes, waits, drives round
 * what blocks it, gets shoved in a crash, and makes up for the lost time afterwards.
 */

export interface TrafficRoad {
  roadClass: number;
  /** Negative = one-way in the direction of the points */
  lanes: number;
  pts: Array<{ x: number; y: number; z: number; hw: number }>;
}
export interface TrafficLight { x: number; z: number; tx: number; tz: number; hw: number; oneway: boolean }
/** Something the cars must not run into: a player's truck */
export interface TrafficTruck { x: number; z: number; fx: number; fz: number; speed: number }

/** An obstacle that moves and gives way when hit; the truck's collision writes the push into `jx`, `jz`, `jr`. */
type Body = Obstacle & Required<Pick<Obstacle, 'vx' | 'vz' | 'mass' | 'jx' | 'jz' | 'jr'>>;

const KINDS = ['car', 'van', 'taxi', 'minibus'] as const;
type Kind = (typeof KINDS)[number];
const HALF_L: Record<Kind, number> = { car: 2.15, van: 2.35, taxi: 2.15, minibus: 3.2 }, HALF_W: Record<Kind, number> = { car: 0.88, van: 0.93, taxi: 0.88, minibus: 1.05 };
const PAINT = [0xe9eaea, 0xd9dadb, 0x1b1d20, 0x5b6067, 0x9aa0a5, 0x7a1519, 0x1c3a66, 0x33465a, 0xb8ab93, 0x2e4a3a, 0xe4e6e6, 0x3a3d42];
const STEP = 2, REACH = 400, LEAVE = 460, POOL = 56, NEAR = 90, GRAV_SLIDE = 6;
/** Usual pace as a share of what the road allows; the rest is kept for catching up. */
const PACE = 0.72;
/** Seconds of one round of the traffic lights, see the lamp shader in cityProps */
const LIGHT_ROUND = 44;

interface Loop { n: number; x: Float32Array; z: Float32Array; y: Float32Array; /** Speed limit */ v: Float32Array; /** Time at each point when driving at the usual pace */ t: Float32Array; round: number; stops: Array<{ s: number; phase: number }> }
interface Active { s: number; v: number; limit: number; think: number; blocked: number; dodge: number; dodgeTo: number; dodgeEnd: number; ox: number; oz: number; oa: number; ux: number; uz: number; ua: number; hold: number; brake: boolean; honk: number; x: number; y: number; z: number; yaw: number; pitch: number; body: Body }
interface Car { id: number; loop: Loop; phase: number; kind: Kind; paint: THREE.Color; on: Active | null }

export class CityTraffic {
  readonly group = new THREE.Group();
  /** Share of the cars that are out, 0 = empty streets, 1 = usual */
  density = 1;
  /** Called with the distance to a driver who has waited long enough behind a truck */
  onHonk: ((distance: number) => void) | null = null;

  private readonly cars: Car[] = [];
  private readonly active: Car[] = [];
  private readonly pools = new Map<Kind, { near: THREE.InstancedMesh; far: THREE.InstancedMesh }>();
  private readonly owned: Array<{ dispose(): void }> = [];
  private readonly bodies: Body[] = [];
  private clock = Date.now() / 1000;
  private scan = 0;
  private fresh = true;

  constructor(roads: TrafficRoad[], lights: TrafficLight[], private readonly top: (x: number, z: number) => number) {
    const loops = planLoops(roads, lights);
    let id = 0;
    for (let l = 0; l < loops.length; l++) {
      const loop = loops[l], count = Math.max(2, Math.round((loop.n * STEP) / 240));
      for (let k = 0; k < count; k++, id++) {
        const r = rnd(id, 3), kind: Kind = r < 0.68 ? 'car' : r < 0.82 ? 'van' : r < 0.92 ? 'taxi' : 'minibus';
        const paint = new THREE.Color(kind === 'taxi' ? 0xf0b400 : kind === 'minibus' ? 0xeef0ee : PAINT[Math.floor(rnd(id, 5) * PAINT.length)]);
        this.cars.push({ id, loop, phase: ((k + 0.5 * rnd(id, 7)) / count) * loop.round, kind, paint, on: null });
      }
    }
    this.group.name = 'CityTraffic';
    const mat = paintWithLamps();
    this.owned.push(mat);
    for (const kind of KINDS) {
      const pool = (geo: THREE.BufferGeometry, shadow: boolean): THREE.InstancedMesh => {
        geo.setAttribute('aBrake', new THREE.InstancedBufferAttribute(new Float32Array(POOL), 1).setUsage(THREE.DynamicDrawUsage));
        const m = new THREE.InstancedMesh(geo, mat, POOL);
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        m.setColorAt(0, new THREE.Color(1, 1, 1));
        m.count = 0;
        m.frustumCulled = false;
        m.castShadow = shadow;
        m.receiveShadow = true;
        m.name = `Traffic-${kind}`;
        this.group.add(m);
        this.owned.push(geo, m);
        return m;
      };
      this.pools.set(kind, { near: pool(nearModel(kind), true), far: pool(farModel(kind), false) });
    }
  }

  /** Time the traffic runs by (s); also drives the traffic lights. */
  get time(): number { return this.clock; }

  /** Moves the cars. `wall` = time shared by the room (s) or null while the game runs slower than real time. */
  update(dt: number, wall: number | null, trucks: ReadonlyArray<TrafficTruck>): void {
    const before = this.clock;
    this.clock += dt;
    if (wall !== null) {
      const off = wall - this.clock;
      // Slow frames lose time: small gaps are closed unseen, larger ones at once (the cars then hurry after their timetable).
      if (Math.abs(off) > 2) { if (Math.abs(off) > 20) this.fresh = true; this.clock = wall; }
      else this.clock += Math.max(-0.3 * dt, Math.min(0.3 * dt, off));
    }
    const me = trucks[0];
    if (!me) return;
    this.scan -= dt;
    if (this.scan <= 0 || this.fresh) { this.scan = 0.5; this.enlist(me, trucks); }
    // The cars keep to the clock even where the picture does not
    const time = Math.min(2, Math.max(0, this.clock - before)), n = Math.ceil(time / 0.1);
    for (let i = 0; i < n; i++) for (const c of this.active) this.drive(c, c.on!, time / n, trucks, me);
    this.draw(me);
    this.bodies.length = 0;
    for (const { on } of this.active) if (Math.abs(on!.x - me.x) < 14 && Math.abs(on!.z - me.z) < 14) this.bodies.push(on!.body);
  }

  /** Cars within reach of the player's truck, for its collisions */
  near(): ReadonlyArray<Obstacle> { return this.bodies; }

  private enlist(me: TrafficTruck, trucks: ReadonlyArray<TrafficTruck>): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const c = this.active[i], a = c.on!, d = Math.hypot(a.x - me.x, a.z - me.z);
      // Far behind its timetable: put back where it belongs once nobody is near enough to see it jump.
      const lost = Math.abs(this.lag(c, a)) > 90 && trucks.every((t) => Math.hypot(a.x - t.x, a.z - t.z) > 170);
      if (d > LEAVE || lost || this.fresh || rnd(c.id, 13) >= this.density) { c.on = null; this.active.splice(i, 1); }
    }
    const room = POOL * 2;
    for (const c of this.cars) {
      if (c.on || this.active.length >= room || rnd(c.id, 13) >= this.density) continue;
      const s = this.scheduled(c), l = c.loop, i = Math.floor(s / STEP) % l.n, d = Math.hypot(l.x[i] - me.x, l.z[i] - me.z);
      if (d > REACH || (d < (this.fresh ? 25 : 200) && !this.fresh) || d < 12) continue;
      if (this.active.some((o) => Math.hypot(o.on!.x - l.x[i], o.on!.z - l.z[i]) < 9)) continue;
      const body: Body = { x: l.x[i], z: l.z[i], yMin: 0, yMax: 0, radius: 0, hx: HALF_W[c.kind], hz: HALF_L[c.kind], cos: 1, sin: 0, vx: 0, vz: 0, mass: c.kind === 'minibus' ? 3200 : c.kind === 'van' ? 1700 : 1250, jx: 0, jz: 0, jr: 0 };
      c.on = { s, v: l.v[i] * PACE, limit: 99, think: rnd(c.id, 17) * 0.12, blocked: 0, dodge: 0, dodgeTo: 0, dodgeEnd: 0, ox: 0, oz: 0, oa: 0, ux: 0, uz: 0, ua: 0, hold: 0, brake: false, honk: 5, x: l.x[i], y: 0, z: l.z[i], yaw: 0, pitch: 0, body };
      this.active.push(c);
    }
    this.fresh = false;
  }

  /** Where the timetable has the car now (m along its loop) */
  private scheduled(c: Car): number {
    const l = c.loop, t = (((this.clock + c.phase) % l.round) + l.round) % l.round;
    let a = 0, b = l.n;
    while (b - a > 1) { const m = (a + b) >> 1; if (l.t[m] <= t) a = m; else b = m; }
    const next = a + 1 < l.n ? l.t[a + 1] : l.round;
    return (a + (t - l.t[a]) / Math.max(1e-3, next - l.t[a])) * STEP;
  }

  private lag(c: Car, a: Active): number {
    const len = c.loop.n * STEP;
    let d = this.scheduled(c) - a.s;
    d -= Math.round(d / len) * len;
    return d;
  }

  private drive(c: Car, a: Active, dt: number, trucks: ReadonlyArray<TrafficTruck>, me: TrafficTruck): void {
    const l = c.loop, len = l.n * STEP, b = a.body;
    // A hit: the car slides away and stays put for a while.
    if (b.jx !== 0 || b.jz !== 0 || b.jr !== 0) {
      const hit = Math.hypot(b.jx, b.jz);
      a.ux += b.jx / b.mass; a.uz += b.jz / b.mass; a.ua += b.jr / (b.mass * 1.7);
      if (hit > 500) { a.hold = 9; a.v = 0; }
      b.jx = b.jz = b.jr = 0;
    }
    const slide = Math.hypot(a.ux, a.uz);
    if (slide > 0.01 || Math.abs(a.ua) > 0.01) {
      const k = Math.max(0, 1 - (GRAV_SLIDE * dt) / Math.max(slide, 1e-3));
      a.ux *= k; a.uz *= k;
      a.ua -= Math.sign(a.ua) * Math.min(Math.abs(a.ua), 5 * dt);
      a.ox += a.ux * dt; a.oz += a.uz * dt; a.oa += a.ua * dt;
      const far = Math.hypot(a.ox, a.oz);
      if (far > 7) { a.ox *= 7 / far; a.oz *= 7 / far; }
    } else a.ux = a.uz = a.ua = 0;

    if ((a.think -= dt) <= 0) { a.think = 0.12; a.limit = this.look(c, a, trucks, 0.12); }
    const i = Math.floor(a.s / STEP) % l.n, late = this.lag(c, a);
    let want = Math.min(l.v[i] * Math.max(0.45, Math.min(1.12, PACE + late * 0.02)), a.limit);
    if (a.hold > 0) {
      want = 0;
      // Drives on when the shock is over and the truck has given way
      if (Math.hypot(a.x - me.x, a.z - me.z) > 7 || a.hold > 1) a.hold -= dt;
    }
    const acc = want > a.v ? Math.min(want - a.v, 2.1 * dt) : -Math.min(a.v - want, (a.limit < a.v - 3 ? 7.5 : 3.8) * dt);
    a.v = Math.max(0, a.v + acc);
    a.brake = a.v < 0.3 || acc < -1.2 * dt;
    a.s = (a.s + a.v * dt) % len;
    // Back to its line while driving on
    const back = Math.max(0, 1 - a.v * dt * 0.12);
    if (a.hold <= 0) { a.ox *= back; a.oz *= back; a.oa *= back; }
    if (a.dodgeTo !== 0 && gapAlong(a.dodgeEnd, a.s, len) > 0) a.dodgeTo = 0;
    const side = Math.min(Math.abs(a.dodgeTo - a.dodge), a.v * dt * 0.45);
    a.dodge += Math.sign(a.dodgeTo - a.dodge) * side;

    const f = at(l, a.s + 1.3, a.dodge, P0), r = at(l, a.s - 1.3, a.dodge, P1);
    const yf = this.height(l, a.s + 1.3), yr = this.height(l, a.s - 1.3);
    a.x = (f.x + r.x) / 2 + a.ox; a.z = (f.z + r.z) / 2 + a.oz;
    const y = (yf + yr) / 2;
    a.y = a.y === 0 ? y : a.y + (y - a.y) * Math.min(1, dt * 14);
    a.yaw = Math.atan2(f.x - r.x, f.z - r.z) + a.oa;
    a.pitch = Math.atan2(yf - yr, 2.6);
    const sin = Math.sin(a.yaw), cos = Math.cos(a.yaw);
    b.x = a.x; b.z = a.z; b.yMin = a.y - 0.5; b.yMax = a.y + (c.kind === 'car' || c.kind === 'taxi' ? 1.4 : 2);
    b.cos = cos; b.sin = sin;
    b.vx = sin * a.v + a.ux; b.vz = cos * a.v + a.uz;
  }

  /** Highest speed at which the car can still stop for what lies ahead (m/s) */
  private look(c: Car, a: Active, trucks: ReadonlyArray<TrafficTruck>, dt: number): number {
    const l = c.loop, len = l.n * STEP, nose = HALF_L[c.kind], reach = (a.v * a.v) / 6 + a.v + 9;
    let gap = Infinity, own = Infinity;
    for (const st of l.stops) {
      const d = gapAlong(a.s, st.s, len) - nose;
      if (d < -0.8 || d > reach) continue;
      const t = (this.clock / LIGHT_ROUND + st.phase) % 1;
      // Amber: only those stop who still can
      if (t > 0.47 || (t > 0.4 && d > (a.v * a.v) / 7)) gap = Math.min(gap, d + 1.4);
    }
    const hx = Math.sin(a.yaw), hz = Math.cos(a.yaw);
    let truck = false;
    const scan = (x: number, z: number, need: number, isTruck: boolean): void => {
      const dx = x - a.x, dz = z - a.z;
      if (dx * dx + dz * dz > (reach + 5) ** 2 || dx * hx + dz * hz < -1) return;
      for (let d = nose - 1; d < reach + nose; d += 1.6) {
        const p = at(l, a.s + d, a.dodgeTo, P2);
        if ((p.x - x) ** 2 + (p.z - z) ** 2 > need * need) continue;
        const g = d - nose - need * 0.6;
        if (g < gap) { gap = g; truck = isTruck; }
        if (isTruck) own = Math.min(own, d);
        return;
      }
    };
    for (const t of trucks) for (const o of [1.5, -0.2, -1.9]) scan(t.x + t.fx * o, t.z + t.fz * o, 1.0 + HALF_W[c.kind] + 0.15, true);
    for (const q of this.active) {
      if (q === c) continue;
      const o = q.on!, dx = o.x - a.x, dz = o.z - a.z;
      if (dx * dx + dz * dz > (reach + 6) ** 2) continue;
      const dot = Math.sin(o.yaw) * hx + Math.cos(o.yaw) * hz;
      // Oncoming cars have their own lane. Of two that cross, one lets the other go first; nobody waits for ever.
      if (o.hold <= 0 && ((dot < -0.5 && a.dodgeTo === 0) || (dot < 0.6 && (c.id < q.id || a.blocked > 5)))) continue;
      const h = HALF_L[q.kind] - 0.8, sx = Math.sin(o.yaw) * h, sz = Math.cos(o.yaw) * h, need = HALF_W[c.kind] + HALF_W[q.kind] + 0.12;
      scan(o.x - sx, o.z - sz, need, false);
      scan(o.x + sx, o.z + sz, need, false);
    }
    a.honk -= dt;
    if (gap < 4 && a.v < 0.6) {
      a.blocked += dt;
      if (truck && a.blocked > 3.5 && a.honk <= 0) { a.honk = 9 + rnd(c.id, 19) * 8; this.onHonk?.(Math.hypot(a.x - trucks[0].x, a.z - trucks[0].z)); }
      // Somebody parked in the lane: round the left side of the truck
      if (truck && a.blocked > 7 && a.dodgeTo === 0) { a.dodgeTo = 2.9; a.dodgeEnd = (a.s + own + 9) % len; a.blocked = 0; }
      else if (truck && a.blocked > 8 && a.dodgeTo !== 0) { a.dodgeTo = 0; a.blocked = 0; }
    } else if (a.v > 1) a.blocked = 0;
    if (a.dodgeTo !== 0 && a.dodge < 1.5) return Math.min(1.6, own - nose > 0.4 ? 1.6 : 0);
    return gap === Infinity ? 99 : Math.sqrt(5 * Math.max(0, gap - 2.2));
  }

  /** Height of the street under a point of the loop, looked up once */
  private height(l: Loop, s: number): number {
    const q = s / STEP, i = Math.floor(q), get = (k: number): number => {
      const j = ((k % l.n) + l.n) % l.n;
      if (Number.isNaN(l.y[j])) l.y[j] = this.top(l.x[j], l.z[j]);
      return l.y[j];
    };
    return get(i) + (get(i + 1) - get(i)) * (q - i);
  }

  private draw(me: TrafficTruck): void {
    for (const p of this.pools.values()) p.near.count = p.far.count = 0;
    for (const c of this.active) {
      const a = c.on!, p = this.pools.get(c.kind)!, m = Math.abs(a.x - me.x) + Math.abs(a.z - me.z) < NEAR * 1.3 ? p.near : p.far;
      if (m.count >= POOL) continue;
      M.makeRotationFromEuler(E.set(-a.pitch, a.yaw, 0, 'YXZ')).setPosition(a.x, a.y, a.z);
      m.setMatrixAt(m.count, M);
      m.setColorAt(m.count, c.paint);
      (m.geometry.attributes.aBrake.array as Float32Array)[m.count++] = a.brake ? 1 : 0;
    }
    for (const p of this.pools.values()) for (const m of [p.near, p.far]) {
      m.visible = m.count > 0;
      if (!m.visible) continue;
      m.instanceMatrix.needsUpdate = m.instanceColor!.needsUpdate = m.geometry.attributes.aBrake.needsUpdate = true;
    }
  }

  dispose(): void { for (const o of this.owned) o.dispose(); }
}

const M = new THREE.Matrix4(), E = new THREE.Euler(), P0 = { x: 0, z: 0 }, P1 = { x: 0, z: 0 }, P2 = { x: 0, z: 0 };

/** How far `to` lies ahead of `from` on a round trip; negative = behind */
const gapAlong = (from: number, to: number, len: number): number => { const d = to - from; return d - Math.round(d / len) * len; };

/** Point of the loop, `left` metres to the left of the driving line */
function at(l: Loop, s: number, left: number, out: { x: number; z: number }): { x: number; z: number } {
  const q = s / STEP, k = Math.floor(q), i = ((k % l.n) + l.n) % l.n, j = i + 1 === l.n ? 0 : i + 1, f = q - k, dx = l.x[j] - l.x[i], dz = l.z[j] - l.z[i];
  out.x = l.x[i] + dx * f; out.z = l.z[i] + dz * f;
  if (left !== 0) { const n = left / (Math.hypot(dx, dz) || 1); out.x += dz * n; out.z -= dx * n; }
  return out;
}

// --- models --------------------------------------------------------------------------------------------------------------

/** Marks lamps for the shader: 1 = headlamp, 2 = tail lamp, found by the colours the models use for them. */
function glow(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const c = g.attributes.color, a = new Float32Array(c.count), h = new THREE.Color(0xcfd6da), t = new THREE.Color(0x7c1014);
  const is = (i: number, k: THREE.Color): boolean => Math.abs(c.getX(i) - k.r) + Math.abs(c.getY(i) - k.g) + Math.abs(c.getZ(i) - k.b) < 0.004;
  for (let i = 0; i < c.count; i++) a[i] = is(i, h) ? 1 : is(i, t) ? 2 : 0;
  g.setAttribute('aGlow', new THREE.BufferAttribute(a, 1));
  return g;
}

function nearModel(kind: Kind): THREE.BufferGeometry {
  if (kind === 'minibus') return glow(minibus());
  const g = car(kind === 'van');
  return glow(kind === 'taxi' ? mergeGeometries([g, box(0.62, 0.17, 0.24, 0, 1.52, -0.25, 0xffffff), box(0.4, 0.09, 0.26, 0, 1.52, -0.25, 0x15181a)], false)! : g);
}

function farModel(kind: Kind): THREE.BufferGeometry {
  if (kind === 'minibus') return glow(minibus());
  const g = farCar(kind === 'van'), h = kind === 'van' ? 2.36 : 2.16, lamps = [-0.62, 0.62].flatMap((x) => [box(0.36, 0.14, 0.04, x, 0.7, h, 0xcfd6da), box(0.32, 0.16, 0.04, x, 0.78, -h, 0x7c1014)]);
  return glow(mergeGeometries([g, ...lamps], false)!);
}

/** The town's shared taxi: a white high-roof minibus with a coloured band */
function minibus(): THREE.BufferGeometry {
  const L = 6.3, h = L / 2, W = 2.04, p = [
    box(W, 0.85, L - 0.5, 0, 0.8, -0.25, 0xffffff), box(W, 0.6, 0.6, 0, 0.7, h - 0.3, 0xffffff), box(W * 0.96, 0.86, L - 1.1, 0, 1.62, -0.5, 0x15191d),
    box(W * 0.93, 0.42, L - 1.25, 0, 2.2, -0.52, 0xffffff), box(W * 0.9, 0.95, 0.06, 0, 1.52, h - 0.78, 0x15191d, 0, -0.5), box(W + 0.02, 0.2, L - 0.7, 0, 1.08, -0.3, 0x2a78b8),
    box(W * 0.98, 0.22, 0.1, 0, 0.45, h, 0x26292c), box(W * 0.98, 0.22, 0.1, 0, 0.45, -h, 0x26292c), box(0.8, 0.2, 0.05, 0, 2.2, h - 1.1, 0xffc23a), box(0.52, 0.11, 0.02, 0, 0.5, h + 0.06, 0xe9e9e6)
  ];
  for (const s of [-1, 1]) {
    for (const z of [-1.95, -0.7, 0.55]) p.push(box(0.05, 0.86, 0.1, s * W * 0.475, 1.62, z, 0xffffff));
    for (const z of [-h + 1.15, h - 1.05]) p.push(paintWheel(s * (W / 2 - 0.1), z));
    p.push(box(0.36, 0.17, 0.05, s * 0.74, 0.78, h + 0.01, 0xcfd6da), box(0.16, 0.42, 0.05, s * 0.88, 1.0, -h + 0.0, 0x7c1014), box(0.12, 0.26, 0.1, s * (W / 2 + 0.12), 1.45, h - 0.85, 0x1a1c1e));
  }
  return mergeGeometries(p, false)!;
}

function paintWheel(x: number, z: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.36, 0.36, 0.24, 14).rotateZ(Math.PI / 2).translate(x, 0.36, z).toNonIndexed(), c = new Float32Array(g.attributes.position.count * 3).fill(0.008);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

function paintWithLamps(): THREE.MeshStandardMaterial {
  const m = weatherSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.1 }));
  m.customProgramCacheKey = () => 'city-traffic';
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aGlow; attribute float aBrake; varying vec2 vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = vec2(aGlow, aBrake);');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGlow;')
      .replace('#include <emissivemap_fragment>', `if (vGlow.x > 1.5) totalEmissiveRadiance += vec3(1.0, 0.03, 0.02) * max(vGlow.y * 1.6, uWx2.z * 0.55);
        else if (vGlow.x > 0.5) totalEmissiveRadiance += vec3(1.0, 0.93, 0.78) * uWx2.z * 3.2;`);
  };
  return m;
}

// --- where they drive ----------------------------------------------------------------------------------------------------

interface Edge { to: number; from: number; road: TrafficRoad; a: number; b: number; len: number; cost: number; next: Edge[] }

/** Cuts the streets at their junctions, keeps the part where every place can be left again, and lays round trips on it. */
function planLoops(roads: TrafficRoad[], lights: TrafficLight[]): Loop[] {
  const base: number[] = [], own: number[] = [], P: Array<{ x: number; y: number; z: number }> = [], grid = new Map<string, number[]>();
  roads.forEach((r, i) => {
    base.push(P.length);
    for (const p of r.pts) {
      const k = `${Math.floor(p.x / 10)},${Math.floor(p.z / 10)}`, g = grid.get(k);
      if (g) g.push(P.length); else grid.set(k, [P.length]);
      own.push(i); P.push(p);
    }
  });
  const link = P.map((_, i) => i), find = (i: number): number => { while (link[i] !== i) { link[i] = link[link[i]]; i = link[i]; } return i; }, node = new Set<number>();
  roads.forEach((r, i) => r.pts.forEach((p, k) => {
    const end = k === 0 || k === r.pts.length - 1, gx = Math.floor(p.x / 10), gz = Math.floor(p.z / 10);
    let best = -1, bd = end ? 8 : 0.3;
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const q of grid.get(`${gx + a},${gz + b}`) ?? []) {
      if (own[q] === i || Math.abs(P[q].y - p.y) > 4) continue;
      const d = Math.hypot(P[q].x - p.x, P[q].z - p.z);
      if (d < bd) { bd = d; best = q; }
    }
    if (best >= 0) { link[find(base[i] + k)] = find(best); node.add(base[i] + k); node.add(best); } else if (end) node.add(base[i] + k);
  }));

  const out = new Map<number, Edge[]>(), into = new Map<number, Edge[]>(), edges: Edge[] = [];
  const put = (m: Map<number, Edge[]>, k: number, e: Edge): void => { const l = m.get(k); if (l) l.push(e); else m.set(k, [e]); };
  roads.forEach((road, i) => {
    let a = 0, len = 0;
    for (let k = 1; k < road.pts.length; k++) {
      len += Math.hypot(road.pts[k].x - road.pts[k - 1].x, road.pts[k].z - road.pts[k - 1].z);
      if (!node.has(base[i] + k) && k < road.pts.length - 1) continue;
      const from = find(base[i] + a), to = find(base[i] + k), cost = len * (road.roadClass === 2 ? 2.2 : 1);
      if (len > 1) for (const e of road.lanes < 0 ? [{ from, to, a, b: k }] : [{ from, to, a, b: k }, { from: to, to: from, a: k, b: a }]) {
        const x: Edge = { ...e, road, len, cost, next: [] };
        edges.push(x); put(out, x.from, x); put(into, x.to, x);
      }
      a = k; len = 0;
    }
  });
  // The largest part of the net in which every place reaches every other
  const flood = (m: Map<number, Edge[]>, s: number, end: 'to' | 'from'): Set<number> => {
    const seen = new Set([s]), todo = [s];
    while (todo.length) for (const e of m.get(todo.pop()!) ?? []) if (!seen.has(e[end])) { seen.add(e[end]); todo.push(e[end]); }
    return seen;
  };
  let core = new Set<number>();
  for (let k = 0; k < 12 && edges.length; k++) {
    const s = edges[Math.floor(rnd(k, 71) * edges.length)].from, f = flood(out, s, 'to'), b = flood(into, s, 'from'), both = new Set([...f].filter((n) => b.has(n)));
    if (both.size > core.size) core = both;
  }
  const net = edges.filter((e) => core.has(e.from) && core.has(e.to));
  for (const e of net) e.next = (out.get(e.to) ?? []).filter((n) => core.has(n.to) && !(n.road === e.road && n.a === e.b && n.b === e.a));
  if (net.length === 0) return [];

  // Starting points spread evenly over the length of the streets, main roads counted double
  const loops: Loop[] = [], share: number[] = [];
  let sum = 0;
  for (const e of net) share.push((sum += e.len * (e.road.roadClass <= 1 ? 2.4 : 1)));
  for (let q = 0; q < 110; q++) {
    const pick = ((q + rnd(q, 81)) / 110) * sum, start = net[share.findIndex((v) => v >= pick)], path = [start];
    let len = start.len;
    while (len < 1300 + rnd(q, 83) * 1500) {
      const e = path[path.length - 1];
      if (!e.next.length) break;
      const w = e.next.map((n) => (n.road === e.road ? 3 : 1) * (n.road.roadClass <= 1 ? 3 : 1) * (path.includes(n) ? 0.05 : 1));
      let r = rnd(q * 97 + path.length, 87) * w.reduce((a, b) => a + b, 0), k = 0;
      while (k < w.length - 1 && (r -= w[k]) > 0) k++;
      path.push(e.next[k]); len += e.next[k].len;
    }
    const home = way(path[path.length - 1], start);
    if (!home) continue;
    path.push(...home);
    const l = lay(path, q, lights);
    if (l) loops.push(l);
  }
  return loops;
}

/** Shortest way from the end of one edge to the start of another, without turning on the spot */
function way(from: Edge, to: Edge): Edge[] | null {
  const cost = new Map<Edge, number>([[from, 0]]), prev = new Map<Edge, Edge>(), heap: Array<[number, Edge]> = [[0, from]];
  while (heap.length) {
    // Binary heap, smallest first
    const [d, e] = heap[0], last = heap.pop()!;
    if (heap.length) {
      let i = 0;
      for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= last[0]) break; heap[i] = heap[c]; i = c; }
      heap[i] = last;
    }
    if (d > cost.get(e)!) continue;
    for (const n of e.next) {
      if (n === to) { const r: Edge[] = []; for (let c = e; c !== from; c = prev.get(c)!) r.push(c); return r.reverse(); }
      const v = d + n.cost;
      if (v >= (cost.get(n) ?? Infinity)) continue;
      cost.set(n, v); prev.set(n, e);
      let i = heap.push([v, n]) - 1;
      while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= v) break; heap[i] = heap[p]; i = p; }
      heap[i] = [v, n];
    }
  }
  return null;
}

/** Distance of the driving line from the middle of the road, to the right */
function laneOffset(r: TrafficRoad, hw: number, pick: number, forward: boolean): number {
  const n = Math.abs(r.lanes) || 2;
  // Side streets: cars park along the right-hand kerb of the first direction.
  if (r.roadClass === 2) return r.lanes < 0 ? 0 : hw < 2.9 ? hw * 0.45 : forward ? hw - 3.05 : hw - 1.05;
  const w = (2 * hw) / n, lanes = r.lanes < 0 ? n : Math.max(1, n >> 1);
  return hw - w * (0.5 + (pick % lanes));
}

function lay(path: Edge[], pick: number, lights: TrafficLight[]): Loop | null {
  const X: number[] = [], Z: number[] = [], V: number[] = [], add = (x: number, z: number, v: number): void => { X.push(x); Z.push(z); V.push(v); };
  const lines = path.map((e) => {
    const l: number[][] = [], d = e.b > e.a ? 1 : -1, p = e.road.pts, limit = e.road.roadClass === 0 ? 14.5 : e.road.roadClass === 1 ? 12.5 : 7.8;
    for (let k = e.a; k !== e.b + d; k += d) {
      const a = p[k === e.a ? k : k - d], b = p[k === e.b ? k : k + d], n = Math.hypot(b.x - a.x, b.z - a.z) || 1, o = laneOffset(e.road, p[k].hw, pick, d > 0) / n;
      l.push([p[k].x - (b.z - a.z) * o, p[k].z + (b.x - a.x) * o, limit]);
    }
    return l;
  });
  const cut = (l: number[][], d: number, end: boolean): number[][] => {
    const q = end ? [...l].reverse() : l, r: number[][] = [];
    let s = 0, k = 1;
    for (; k < q.length; k++) { const n = Math.hypot(q[k][0] - q[k - 1][0], q[k][1] - q[k - 1][1]); if (s + n > d) { const f = (d - s) / n; r.push([q[k - 1][0] + (q[k][0] - q[k - 1][0]) * f, q[k - 1][1] + (q[k][1] - q[k - 1][1]) * f, q[k][2]]); break; } s += n; }
    for (; k < q.length; k++) r.push(q[k]);
    return end ? r.reverse() : r;
  };
  const turn = path.map((e, i) => {
    const m = lines[i], n = lines[(i + 1) % path.length], a = m[m.length - 2], b = m[m.length - 1], c = n[0], d = n[1];
    const ux = b[0] - a[0], uz = b[1] - a[1], vx = d[0] - c[0], vz = d[1] - c[1], dot = (ux * vx + uz * vz) / (Math.hypot(ux, uz) * Math.hypot(vx, vz) || 1);
    const near = Math.min(e.len, path[(i + 1) % path.length].len) * 0.45;
    return { r: Math.min(near, dot > 0.94 ? 5 : 6 + 3 * (1 - dot)), dot };
  });
  lines.forEach((l, i) => {
    const m = cut(cut(l, turn[(i + path.length - 1) % path.length].r, false), turn[i].r, true), n = cut(lines[(i + 1) % path.length], turn[i].r, false);
    for (const q of m) add(q[0], q[1], q[2]);
    if (m.length < 2 || n.length < 2) return;
    const a = m[m.length - 2], b = m[m.length - 1], c = n[0], d = n[1], ux = b[0] - a[0], uz = b[1] - a[1], vx = d[0] - c[0], vz = d[1] - c[1], det = ux * vz - uz * vx;
    let kx = (b[0] + c[0]) / 2, kz = (b[1] + c[1]) / 2;
    if (Math.abs(det) > 0.25 * Math.hypot(ux, uz) * Math.hypot(vx, vz)) {
      const t = ((c[0] - b[0]) * vz - (c[1] - b[1]) * vx) / det, x = b[0] + ux * t, z = b[1] + uz * t;
      if (t > 0 && Math.hypot(x - b[0], z - b[1]) < 22) { kx = x; kz = z; }
    }
    for (let k = 1; k < 6; k++) { const t = k / 6, u = 1 - t; add(b[0] * u * u + 2 * kx * t * u + c[0] * t * t, b[1] * u * u + 2 * kz * t * u + c[1] * t * t, Math.min(b[2], c[2])); }
  });
  // Even steps, softened
  const N = X.length, S = new Float32Array(N + 1);
  for (let i = 0; i < N; i++) S[i + 1] = S[i] + Math.hypot(X[(i + 1) % N] - X[i], Z[(i + 1) % N] - Z[i]);
  const n = Math.round(S[N] / STEP);
  if (n < 120) return null;
  let x = new Float32Array(n), z = new Float32Array(n);
  const v = new Float32Array(n), t = new Float32Array(n);
  for (let i = 0, k = 0; i < n; i++) {
    const s = (i / n) * S[N];
    while (S[k + 1] < s && k < N - 1) k++;
    const f = (s - S[k]) / Math.max(1e-4, S[k + 1] - S[k]), j = (k + 1) % N;
    x[i] = X[k] + (X[j] - X[k]) * f; z[i] = Z[k] + (Z[j] - Z[k]) * f; v[i] = V[k];
  }
  for (let q = 0; q < 3; q++) {
    const a = new Float32Array(n), b = new Float32Array(n);
    for (let i = 0; i < n; i++) { const o = (i + n - 1) % n, p = (i + 1) % n; a[i] = (x[o] + 2 * x[i] + x[p]) / 4; b[i] = (z[o] + 2 * z[i] + z[p]) / 4; }
    x = a; z = b;
  }
  // Speed: what the bend allows, reached and left with a soft pedal
  for (let i = 0; i < n; i++) {
    const o = (i + n - 3) % n, p = (i + 3) % n, h0 = Math.atan2(x[i] - x[o], z[i] - z[o]), h1 = Math.atan2(x[p] - x[i], z[p] - z[i]);
    let d = Math.abs(h1 - h0); if (d > Math.PI) d = 2 * Math.PI - d;
    v[i] = Math.max(2.6, Math.min(v[i], Math.sqrt((2.3 * 3 * STEP) / Math.max(d, 1e-3))));
  }
  for (let q = 0; q < 2; q++) {
    for (let i = 0; i < n; i++) { const p = (i + 1) % n; v[p] = Math.min(v[p], Math.sqrt(v[i] * v[i] + 2 * 1.5 * STEP)); }
    for (let i = n - 1; i >= 0; i--) { const p = (i + 1) % n; v[i] = Math.min(v[i], Math.sqrt(v[p] * v[p] + 2 * 2.0 * STEP)); }
  }
  let round = 0;
  for (let i = 0; i < n; i++) { t[i] = round; round += STEP / (v[i] * PACE); }
  const stops: Loop['stops'] = [];
  for (const l of lights) for (let i = 0; i < n; i++) {
    const dx = x[i] - l.x, dz = z[i] - l.z;
    if (Math.abs(dx) > 14 || Math.abs(dz) > 14) continue;
    const p = (i + 1) % n, hx = (x[p] - x[i]) / STEP, hz = (z[p] - z[i]) / STEP, dir = hx * l.tx + hz * l.tz, d = Math.sign(dir), along = (dx * l.tx + dz * l.tz) * d;
    if (Math.abs(dir) < 0.7 || (l.oneway && d < 0) || Math.abs(dz * l.tx - dx * l.tz) > l.hw + 0.5 || along < -5 || along >= -5 + STEP) continue;
    // Same sum as in the lamp shader, for the post on this side of the road
    const px = l.x - l.tz * d * (l.hw + 0.5) - l.tx * d * 2.6, pz = l.z + l.tx * d * (l.hw + 0.5) - l.tz * d * 2.6;
    stops.push({ s: i * STEP, phase: ((((Math.abs(l.tx) > Math.abs(l.tz) ? 0.5 : 0) + Math.floor(px / 90) * 0.13 + Math.floor(pz / 90) * 0.29) % 1) + 1) % 1 });
  }
  return { n, x, z, y: new Float32Array(n).fill(NaN), v, t, round, stops };
}
