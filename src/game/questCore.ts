import * as THREE from 'three';
import type { QuestMan, QuestState } from '../../server/quest.mjs';
import type { VehiclePhysics } from '../physics/vehiclePhysics';
import type { Obstacle } from '../physics/tireContactTypes';
import type { Shot } from '../ui/sosFilm';
import type { WinchAnchor } from '../world/testBenchTerrain';
import type { RegionNet } from '../world/regionNet';
import type { TrailCourse } from '../world/trailCourse';
import type { GameWorld } from '../world/worldTypes';
import { Ride, type Speaker } from './emergency';
import type { Jobs } from './jobs';
import type { Loan } from './questKeys';
import { PEOPLE_MATERIAL, Person, anyLook, type PersonLook } from './people';

export interface Spot { x: number; z: number }
export interface Pose { position: THREE.Vector3; quaternion: THREE.Quaternion }
export interface QuestDeps {
  alert: (m: string, level: 'warn' | 'danger' | 'success', ms: number) => void;
  sound: (k: 'load' | 'drop' | 'paid' | 'bang' | 'crack' | 'good') => void;
  /** Null when playing alone */
  me: () => string | null;
  leads: () => boolean;
  /** How many are on the map */
  crew: () => number;
  send: (msg: Record<string, unknown>) => void;
  nameOf: (id: string) => string;
  /** Where a truck is drawn, the own one too; and the kind of it for the place of its bed */
  pose: (id: string) => Pose | null;
  bed: (id: string) => { y: number; z: number };
  /** The broken-down vehicle that somebody else's game moves */
  wreckOf: (id: string) => { root: THREE.Object3D; x: number; z: number; heading: number; v: number } | null;
  /** Which truck somebody drives, with its parts */
  truckOf: (id: string) => Loan | null;
  /** Puts this player into another truck for a while; null = back into the own one */
  lend: (l: Loan | null) => void;
  /** The handbrake is being pulled */
  hand: () => boolean;
  say: (who: Speaker, text: string, voice: string, cab: boolean) => void;
  film: (shots: Shot[]) => void;
  /** Takes the own rope off, for the friends too */
  unhook: () => void;
  earn: (n: number) => void;
  clock: () => number;
  /** Nothing else of the kind is going on */
  free: () => boolean;
  changed: () => void;
}
/** What the card shows: `to` = a way to follow, `bar` = 0..1 */
export interface Say { title: string; note: string; bar: number; to?: Spot | null; sign?: string }
/** What a mission may ask of the manager */
export interface Host {
  readonly scene: THREE.Scene; readonly jobs: Jobs; readonly d: QuestDeps;
  readonly world: GameWorld; readonly course: TrailCourse; readonly region: RegionNet;
  readonly me: string;
  send(a: string, more?: Record<string, unknown>): void;
  voice(key: string, cab?: boolean): void;
  now(): number;
}

export const r2 = (v: number): number => Math.round(v * 100) / 100;
export const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
export const far = (a: Spot, b: Spot): number => Math.hypot(a.x - b.x, a.z - b.z);
/** A place beside the road: `lat` metres to the side that counts as positive, `on` metres along it */
export const beside = (t: { x: number; z: number; h: number }, lat: number, on = 0): Spot => ({ x: t.x + Math.cos(t.h) * lat + Math.sin(t.h) * on, z: t.z - Math.sin(t.h) * lat + Math.cos(t.h) * on });

/** Something solid with four corners that may move and may be pushed */
export const box = (hx: number, hz: number): Obstacle => ({ x: 0, z: 0, yMin: -999, yMax: -998, radius: 0, hx, hz, cos: 1, sin: 0 });
export function place(o: Obstacle, x: number, z: number, h: number, y: number, high: number): void { o.x = x; o.z = z; o.cos = Math.cos(h); o.sin = Math.sin(h); o.yMin = y - 0.5; o.yMax = y + high; }

/** A cable that hangs between two moving things, drawn as one thin mesh */
export class Cable {
  private readonly pos = new THREE.BufferAttribute(new Float32Array(13 * 3 * 3), 3).setUsage(THREE.DynamicDrawUsage);
  readonly mesh: THREE.Mesh;
  constructor(private readonly scene: THREE.Scene, hex: number) {
    const g = new THREE.BufferGeometry(), c = new THREE.Color(hex), col = new Float32Array(39 * 3), nor = new Float32Array(39 * 3), idx: number[] = [];
    for (let i = 0; i < 39; i++) { col.set([c.r, c.g, c.b], i * 3); nor.set([0, 1, 0], i * 3); }
    for (let i = 0; i < 12; i++) for (let k = 0; k < 3; k++) { const a = i * 3 + k, b = i * 3 + ((k + 1) % 3); idx.push(a, b, a + 3, b, b + 3, a + 3, a, a + 3, b, b, a + 3, b + 3); }
    g.setAttribute('position', this.pos);
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, PEOPLE_MATERIAL);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }
  span(a: THREE.Vector3, b: THREE.Vector3, slack: number): void {
    for (let i = 0; i < 13; i++) {
      const t = i / 12, x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t - slack * 4 * t * (1 - t), z = a.z + (b.z - a.z) * t;
      for (let k = 0; k < 3; k++) { const e = (k / 3) * Math.PI * 2; this.pos.setXYZ(i * 3 + k, x + Math.cos(e) * 0.025, y + Math.sin(e) * 0.025, z + Math.cos(e) * 0.025); }
    }
    this.pos.needsUpdate = true;
    this.mesh.visible = true;
  }
  dispose(): void { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); }
}

/** Looks through the roads for a place that fits; the same way for every mission, only on the host's computer */
export function scan<T>(q: Host, from: Spot, near: number, most: number, test: (s: number, p: { x: number; z: number; h: number; y: number; hw: number }) => T | null, open = 55): T | null {
  const { region: R, course: C, world: w, jobs } = q, all: number[] = [], bad = new Set(['ford', 'bridge', 'lake', 'swamp', 'bog', 'crevasse', 'logs']);
  for (const o of R.roads) if (!o.need) for (let s = o.from + 60; s < o.to - 60; s += 11) if (o.mid === null || Math.abs(s - o.mid) >= 80) all.push(s);
  for (let i = all.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [all[i], all[k]] = [all[k], all[i]]; }
  // In any order, and the first one that fits is taken: looking at all of them would make the picture stand still
  let tries = 14;
  for (const s of all) {
    const e = C.pointAt(s), d = far(e, from);
    if (d < near || d > most || C.gap(s) || bad.has(C.sectionAt(s).kind) || R.places.some((k) => far(k, e) < k.r + open)) continue;
    const g = w.sampleGround(e.x, e.z), f = C.fix(e.x, e.z);
    if ((g.waterDepth ?? 0) > 0.02 || !f || Math.abs(f.s - s) > 3) continue;
    const t = test(s, { x: e.x, z: e.z, h: e.heading, y: g.height, hw: f.hw });
    if (!t) continue;
    const r = jobs.guide.plain(from, e);
    if (!r.needs.length && r.m < 4200) return t;
    if (!--tries) break;
  }
  return null;
}
/** How straight the road is here: the largest turn within so many metres */
export function bend(q: Host, s: number, m: number): number {
  const h = q.course.pointAt(s).heading;
  return Math.max(...[-m, -m / 2, m / 2, m].map((e) => { const a = q.course.pointAt(s + e).heading - h; return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))); }));
}
export const clear = (q: Host, p: Spot, r: number): boolean => !q.course.obstacles.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < r + Math.max(o.radius, o.hx, o.hz));
/** Places that can be reached without any parts, the nearest first */
export function places(q: Host, from: Spot, near: number, most: number): Array<{ id: string; m: number }> {
  return q.region.places.filter((o) => q.world.spawns[o.id] && !o.peak && far(o, from) < most).map((o) => ({ id: o.id, r: q.jobs.guide.plain(from, q.world.spawns[o.id]) })).filter((o) => !o.r.needs.length && o.r.m > near && o.r.m < most).sort((a, b) => a.r.m - b.r.m).map((o) => ({ id: o.id, m: o.r.m }));
}

/** One mission as it is seen and felt in this game. The numbers they share are in `S`, the server adds them up. */
export abstract class Mission {
  readonly solid: Obstacle[] = [];
  readonly root = new THREE.Group();
  protected readonly anchors: WinchAnchor[] = [];
  protected readonly people: Array<{ by: Person; eye: THREE.Vector3; is: string }> = [];
  /** What every truck does to the thing: along (N), and a second number; and when that was last said (ms) */
  protected readonly forces = new Map<string, { f: number; g: number; t: number }>();
  protected age = 0;
  /** Smoothly drawn shared numbers */
  protected readonly v = [0, 0, 0, 0, 0, 0];
  private readonly unsent = [0, 0, 0, 0, 0, 0];
  private grewAt = 0;
  private said = 0;
  protected ride: Ride | null = null;
  protected hold = 0;
  private asked = 0;
  protected readonly t3 = new THREE.Vector3();

  constructor(protected readonly q: Host, public S: QuestState) {
    for (let i = 0; i < 6; i++) this.v[i] = S.v[i];
    q.scene.add(this.root);
  }

  // ---- For the missions ----
  protected get site(): Record<string, number> { return this.S.site as Record<string, number>; }
  protected get step(): number { return this.S.step; }
  protected get mine(): QuestMan | null { return this.S.crew.find((m) => m.id === this.q.me) ?? null; }
  protected get reckons(): boolean { return this.S.own === this.q.me; }
  protected get there(): QuestMan[] { return this.S.crew.filter((m) => !m.away); }
  protected get truck(): VehiclePhysics { return this.q.jobs.truck!; }
  protected spawn(id: string): { x: number; z: number; headingRad: number } { return this.q.world.spawns[id]; }
  protected nameOf(id: string): string { return this.q.region.places.find((o) => o.id === id)?.name ?? 'Köy'; }
  protected ground(x: number, z: number): number { return this.q.world.sampleGround(x, z).height; }
  protected hook(id: string, label: string): WinchAnchor {
    const a: WinchAnchor = { id: `quest-${this.S.id}-${id}`, position: new THREE.Vector3(0, -900, 0), kind: 'post', label };
    this.anchors.push(a);
    this.q.world.winchAnchors.push(a);
    return a;
  }
  /** The rope of this truck is on it, and how hard it pulls */
  protected rope(a?: WinchAnchor): number { const w = this.truck.winch; return w.active && w.anchor && (a ? w.anchor === a : this.anchors.includes(w.anchor)) ? Math.max(1, w.tensionN) : 0; }
  get pulling(): boolean { return this.rope() > 0; }
  /** Direction in which the own rope pulls the thing */
  protected along(a: WinchAnchor, out: THREE.Vector3): THREE.Vector3 { this.truck.getHookWorldPos(this.truck.winch.hookEnd, out); return out.sub(a.position).normalize(); }
  /** Adds to a shared number, sent a few times a second */
  protected grow(i: number, d: number): void { this.unsent[i] += d; }
  /** Tells the others what this truck does to it */
  protected push(f: number, g = 0): void {
    const now = performance.now(), me = this.q.me, was = this.forces.get(me);
    const quiet = Math.abs(f) + Math.abs(g) < 60 && (!was || Math.abs(was.f) + Math.abs(was.g) < 60);
    if (now - this.said < 150) { if (was) { was.t = now; } return; }
    this.said = now;
    this.forces.set(me, { f, g, t: now });
    if (!quiet && this.S.n > 1) this.q.send('pull', { f: clamp(f, -2e5, 2e5), g: clamp(g, -2e5, 2e5) });
  }
  heard(by: string, f: number, g: number): void { if (by !== this.q.me) this.forces.set(by, { f, g, t: performance.now() }); }
  protected all(what: 'f' | 'g' = 'f', others = false): number { let n = 0; const now = performance.now(); for (const [id, o] of this.forces) if (now - o.t < 700 && !(others && id === this.q.me)) n += o[what]; return n; }
  /** Once in a while, for messages that must not be sent sixty times a second */
  protected ask(a: string, more: Record<string, unknown> = {}): void { const n = performance.now(); if (n - this.asked < 900) return; this.asked = n; this.q.send(a, more); }
  protected next(n: number, quality?: number): void { if (this.S.step === n - 1) this.ask('step', quality === undefined ? { n } : { n, q: clamp(quality, 0, 1) }); }
  protected stands(at: Spot, r: number): boolean { const p = this.truck; return far(p.position, at) < r && p.velocity.lengthSq() < 0.3; }
  /** Stands there for so long: 0..1, then once 1 */
  protected waits(dt: number, at: Spot, r: number, s: number): number { this.hold = this.stands(at, r) ? this.hold + dt : Math.max(0, this.hold - dt * 2); return Math.min(1, this.hold / s); }
  protected person(is: string, x: number, z: number, heading: number, look: PersonLook = anyLook((this.S.seed % 997) + this.people.length * 7)): Person {
    const by = new Person(look, (this.S.seed % 89) + this.people.length * 3 + 1);
    by.root.position.set(x, this.ground(x, z) - 0.012, z);
    by.root.rotation.y = heading;
    this.root.add(by.root);
    this.people.push({ by, eye: new THREE.Vector3(), is });
    return by;
  }
  protected gone(is: string): void { const i = this.people.findIndex((o) => o.is === is); if (i >= 0) { this.people[i].by.dispose(); this.people.splice(i, 1); } }
  /** A thing without bones, standing on the ground */
  protected put(m: THREE.Object3D, x: number, z: number, h: number): THREE.Object3D { m.position.set(x, this.ground(x, z), z); m.rotation.y = h; this.root.add(m); return m; }

  /** Takes somebody or something along and brings it to a place, softly */
  protected carry(dt: number, impact: number, from: Spot, reach: number, what: string, to: Spot, toName: string): Say {
    const m = this.mine!, p = this.truck;
    if (!m.got) {
      const k = this.waits(dt, from, reach, 2.2), d = far(p.position, from);
      if (k >= 1) { this.ask('got'); this.q.d.sound('load'); }
      return { title: `${what}: araca al`, note: d < reach ? (k > 0.05 ? 'Biniyor, bekle…' : 'Şimdi dur') : 'Yanına git ve dur', bar: k, to: d > 25 ? from : null, sign: what };
    }
    if (m.gave) return { title: `${what} yerine ulaştı`, note: this.S.n > 1 ? `Bekleniyor: ${this.S.crew.filter((o) => !o.gave && !o.away).map((o) => this.q.d.nameOf(o.id)).join(', ') || 'kimse'}` : '', bar: 1 };
    const R = (this.ride ??= new Ride(this.q.jobs.guide.plain(from, to).m / 4 + 120));
    R.step(dt, p.velocity, impact);
    const k = this.waits(dt, to, 15, 2.2), d = far(p.position, to);
    if (k >= 1) { this.ask('gave', { q: R.well }); this.q.d.sound('drop'); }
    return { title: `${what} araçta`, note: d < 15 ? (k > 0.05 ? 'İniyor, bekle…' : 'Yavaşça dur') : R.shaken > 0.45 ? '⚠️ Sarsılıyor, yavaşla!' : `${toName} noktasına götür`, bar: k > 0.05 ? k : R.well, to, sign: toName };
  }
  /** Everybody has it already, or brought it */
  protected every(what: 'got' | 'gave' | 'role'): boolean { const l = this.there; return l.length > 0 && l.every((m) => (what === 'role' ? m.role >= 0 : m[what])); }

  // ---- For the manager ----
  /** Where it is, for the map, the film and the way there */
  get at(): Spot { return { x: this.S.x, z: this.S.z }; }
  stops(): Array<{ x: number; z: number; text: string; now: boolean }> { return []; }
  /** Told how it is done when somebody arrives; null = nothing to show */
  get scene(): { key: string; up?: number; far?: number; high?: number; at?: Spot } | null { return null; }
  protected abstract live(dt: number, p: VehiclePhysics, impact: number): Say;
  /** A new step, or somebody has something now */
  turned(_was: number): void { /* most have nothing to do */ }
  /** Along with every step of the truck's physics */
  fixed(_dt: number): void { /* only for what moves by itself */ }

  frame(dt: number, p: VehiclePhysics, impact: number): Say | null {
    this.age += dt;
    for (let i = 0; i < 6; i++) this.v[i] += (this.S.v[i] - this.v[i]) * Math.min(1, dt * 5);
    const eye = p.position;
    for (const o of this.people) if (far(o.by.root.position, eye) < 90) { o.eye.set(eye.x, eye.y + 0.7, eye.z); o.by.lookAt = o.eye; o.by.update(dt); }
    const say = this.mine ? this.live(dt, p, impact) : null, now = performance.now();
    if (now - this.grewAt > 220) {
      this.grewAt = now;
      this.unsent.forEach((d, i) => { if (Math.abs(d) > 0.0015) { const n = clamp(d, -1, 1); this.unsent[i] -= n; this.q.send('add', { i, d: Math.round(n * 1e4) / 1e4 }); } });
    }
    return say;
  }

  dispose(): void {
    const l = this.q.world.winchAnchors;
    if (this.q.jobs.truck && this.pulling) this.q.d.unhook();
    for (const a of this.anchors) { const i = l.indexOf(a); if (i >= 0) l.splice(i, 1); }
    for (const o of this.people) o.by.dispose();
    this.q.scene.remove(this.root);
    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose(); });
  }
}
