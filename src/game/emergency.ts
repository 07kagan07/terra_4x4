import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { onSos, OPEN, type SosRoom, type SosState, type SosTree, type SosTwist } from '../../server/sos.mjs';
import type { VehiclePhysics } from '../physics/vehiclePhysics';
import type { Shot } from '../ui/sosFilm';
import type { TrailCourse } from '../world/trailCourse';
import type { GameWorld } from '../world/worldTypes';
import { Council } from './council';
import { FallenTree } from './fallenTree';
import { farText, type Jobs } from './jobs';
import { LINES, PATIENTS, VILLAGES, type Patient } from './patients';
import { PEOPLE_MATERIAL, Person, anyLook, restingHead, warmPerson, type PersonLook } from './people';
import type { Obstacle } from '../physics/tireContactTypes';

interface Spot { x: number; z: number }
export interface Speaker { icon: string; name: string; from: string }
export const NERMIN: Speaker = { icon: '📻', name: 'Nermin', from: 'Dörtyol telsizi' };
export const DOCTOR: Speaker = { icon: '🩺', name: 'Doktor Selim', from: 'Dörtyol' };
export interface SosDeps {
  alert: (m: string, level: 'warn' | 'danger' | 'success', ms: number) => void;
  sound: (kind: 'load' | 'drop' | 'paid') => void;
  /** Null when playing alone */
  me: () => string | null;
  /** This player looks after the room, or plays alone */
  leads: () => boolean;
  send: (msg: Record<string, unknown>) => void;
  nameOf: (id: string) => string;
  where: (id: string) => Spot | null;
  /** Trucks of the others */
  others: () => ReadonlyArray<{ position: { x: number; z: number }; quaternion: THREE.Quaternion }>;
  /** A line on the card; `now` = only if nobody is speaking */
  say: (who: Speaker, text: string, voice: string, cab: boolean, now?: boolean) => void;
  film: (shots: Shot[]) => void;
  /** The sky closes at the call, snow falls once everybody is at the camp, and clears in the end */
  weather: (stage: 'gather' | 'snow' | 'calm') => void;
  /** Takes the rope off, for the friends too */
  unhook: () => void;
  earn: (n: number) => void;
  /** Another story may begin instead: true = it has, 'sos' = it is the turn of this one, false = wait */
  other: () => 'sos' | boolean;
  changed: () => void;
}
/** Seconds of free driving until the first call, and until the next one */
const FIRST = 240, AGAIN = 900;
/** After so long somebody has seen the patient who walks (s) */
const HINT = 180;
const CAMP = 'kamp', CAMP_R = 48;
/** What a patient feels: push in m/s² that does no harm yet, what the rest takes away, and a real knock */
const SOFT = 4.7, HURT = 0.0085, KNOCK = 0.02;

/** How a patient feels on the way */
export class Ride {
  /** 1 = as at the start */
  well = 1;
  /** Shaken just now, 0..1 */
  shaken = 0;
  time = 0;
  private readonly v = new THREE.Vector3();
  private push = 0;
  private fresh = true;
  constructor(readonly par: number) {}
  step(dt: number, v: THREE.Vector3, impact: number): void {
    if (dt <= 0) return;
    if (this.fresh) { this.v.copy(v); this.fresh = false; }
    const a = this.v.sub(v).length() / dt;
    this.v.copy(v);
    this.push += (a - this.push) * Math.min(1, dt / 0.09);
    let loss = Math.max(0, this.push - SOFT) * HURT * dt + (impact > 1.6 ? (impact - 1.6) * KNOCK : 0);
    this.time += dt;
    if (this.time > this.par) loss += 0.0011 * dt;
    this.well = Math.max(0.15, this.well - loss);
    this.shaken = Math.max(0, Math.min(1, this.shaken + loss * 26 - dt * 0.35));
  }
}

const part = (g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry => {
  const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g.index ? g.toNonIndexed() : g;
};
/** Faces of PATIENTS, in their order, and how large the body is */
const FACES: Array<[Partial<PersonLook>, number]> = [
  [{ hair: 0xcfcbc4, beard: true, skin: 0xcf9874 }, 0.97], [{ hair: 0x8d8a86, woman: true }, 0.94], [{ hair: 0x3a2416, woman: true, skin: 0xe0b090 }, 0.72], [{ hair: 0x3d2a1c, beard: true, skin: 0xc48a66 }, 1],
  [{ hair: 0xd8d5cf, woman: true, skin: 0xd9a583 }, 0.92], [{ hair: 0x1c1614 }, 1.02], [{ hair: 0x5a3820, woman: true }, 0.95], [{ hair: 0x4a4440, beard: true, skin: 0xcf9874 }, 1]
];
/** Somebody on a stretcher under a blanket; the head lies at +z */
function stretcher(k: number): THREE.BufferGeometry {
  const o: THREE.BufferGeometry[] = [], add = (g: THREE.BufferGeometry, hex: number): void => { const q = part(g, hex); q.deleteAttribute('uv'); o.push(q); }, [face, size] = FACES[k % FACES.length], wool = [0xa23b32, 0x2f5d8a, 0x54704a, 0x8a6a35][k % 4];
  add(new THREE.BoxGeometry(0.6, 0.035, 1.94).translate(0, 0.42, 0), 0xc9c4b6);
  for (const x of [-0.31, 0.31]) {
    add(new THREE.CylinderGeometry(0.018, 0.018, 2.4, 8).rotateX(Math.PI / 2).translate(x, 0.42, 0), 0x8f969b);
    for (const z of [-1.16, 1.16]) add(new THREE.CylinderGeometry(0.023, 0.023, 0.16, 8).rotateX(Math.PI / 2).translate(x, 0.42, z), 0x222222);
    for (const z of [-0.78, 0.78]) add(new THREE.CylinderGeometry(0.016, 0.016, 0.42, 6).translate(x, 0.21, z), 0x6d7276);
  }
  for (const z of [-0.78, 0.78]) add(new THREE.CylinderGeometry(0.013, 0.013, 0.62, 6).rotateZ(Math.PI / 2).translate(0, 0.14, z), 0x6d7276);
  // A pillow with soft edges
  const cushion = new THREE.SphereGeometry(1, 16, 10), c = cushion.attributes.position;
  for (let i = 0; i < c.count; i++) { const f = (v: number): number => Math.sign(v) * Math.abs(v) ** 0.55, x = f(c.getX(i)), y = c.getY(i), z = f(c.getZ(i)); c.setXYZ(i, x * 0.23, 0.5 + y * 0.055 - 0.02 * Math.exp(-((x / 0.4) ** 2)), 0.8 + z * 0.16); }
  cushion.computeVertexNormals();
  add(cushion, 0xe6e3db);
  // The blanket: chest, legs and feet show through, the sides hang down
  const blanket = (z0: number, z1: number, rows: number, up: number, hex: number): void => {
    const g = new THREE.PlaneGeometry(2, 1, 20, rows), p = g.attributes.position, long = 1.5 * size;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i), z = z0 + (z1 - z0) * (p.getY(i) + 0.5), b = Math.min(1, Math.max(0, (0.58 - z) / long)), e = (m: number, w: number): number => Math.exp(-(((b - m) / w) ** 2)), x = u * 0.34;
      const breast = 0.185 * e(0.18, 0.24) + 0.15 * e(0.42, 0.18), wide = 0.17 + 0.07 * e(0.15, 0.2), legs = 0.115 * (b > 0.4 ? 1 : 0) * Math.min(1, (b - 0.4) * 6) * (Math.exp(-(((Math.abs(x) - 0.09) / 0.075) ** 2)) + 0.25 * Math.exp(-((x / 0.09) ** 2))) * (b < 1 ? 1 : 0), feet = 0.12 * e(0.965, 0.05) * Math.exp(-(((Math.abs(x) - 0.08) / 0.075) ** 2));
      const h = (breast * Math.exp(-((Math.abs(x) / wide) ** 3)) + legs + feet) * (0.75 + 0.25 * size), drop = Math.max(0, Math.abs(u) - 0.9) / 0.1;
      p.setXYZ(i, x + 0.004 * Math.sin(z * 19) * drop, 0.452 + up + h + 0.004 * Math.sin(z * 23 + u * 5) - drop * (0.13 + 0.02 * Math.sin(z * 11)), z);
    }
    g.computeVertexNormals();
    // Seen from above only: the plane faces up already
    if (g.attributes.normal.getY(Math.floor(p.count / 2)) < 0) { const q = g.index!.array; for (let i = 0; i < q.length; i += 3) { const t = q[i]; q[i] = q[i + 1]; q[i + 1] = t; } g.computeVertexNormals(); }
    add(g, hex);
  };
  blanket(-1.02, 0.56, 30, 0, wool);
  blanket(0.42, 0.575, 4, 0.008, 0xe2ddd0);
  // Face up, the top of the head away from the body
  const head = restingHead({ coat: wool, trousers: 0, hair: 0x2a1d15, skin: 0xd9a583, hat: 'none', ...face }, k), t = new THREE.Matrix4().makeBasis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0.18, 0.984), new THREE.Vector3(0, 0.984, -0.18)), z = 0.6 + 0.12 * size;
  o.push(head.applyMatrix4(t.scale(new THREE.Vector3(size, size, size)).setPosition(0, 0.625, z)));
  return mergeGeometries(o, false)!;
}

/** The emergency call: heard while roaming, told at the camp, then trees, patients and a careful way home */
export class Emergency {
  state: SosState | null = null;
  ride: Ride | null = null;
  readonly solid: Obstacle[] = [];
  trees: FallenTree[] = [];
  private free = 0;
  private wait = FIRST;
  private last = '';
  private age = 0;
  private timer = 0;
  private uiAt = 0;
  private sentAt = 0;
  private unsent = 0;
  private pulled = 0;
  private told = { snow: false, film: false, free: false, late: false, near: false, calm: 0, ouch: 0, n: 0, all: false, seen: false };
  private hintAt = 0;
  /** The patients who still wait, each with a neighbour */
  private people: Array<{ bed: THREE.Mesh; by: Person; head: THREE.Vector3; eye: THREE.Vector3 }> = [];
  /** Doctor and crew of the film */
  private council: Council | null = null;
  /** The patient who set out on foot, at the roadside */
  private walker: { by: Person; eye: THREE.Vector3; since: number } | null = null;
  /** A tree lies between this truck with its patient and the hospital */
  private blocked = false;
  private lookAt = 0;
  /** How long the patient who got worse has had company, and since when */
  private rest = 0;
  private worseAt = 0;
  private nextAt = 0;
  /** The rules for one player alone */
  private readonly solo: SosRoom = { hostId: 'ben', peers: new Map([['ben', { id: 'ben', driving: true }]]), sos: null };
  private readonly chip = document.createElement('div');
  private readonly parts: HTMLElement[];
  private readonly marker = new THREE.Group();

  constructor(private readonly scene: THREE.Scene, host: HTMLElement, private readonly jobs: Jobs, private readonly d: SosDeps) {
    this.chip.className = 'job-chip sos-chip hidden';
    this.chip.innerHTML = '<div class="jc-way"><em></em><small></small></div><div class="jc-text"><b></b><span></span></div><i></i>';
    this.parts = ['.jc-way', 'b', 'span', 'i'].map((q) => this.chip.querySelector<HTMLElement>(q)!);
    host.prepend(this.chip);
    const glow = new THREE.MeshBasicMaterial({ color: 0xffb02e, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide, fog: false });
    this.marker.add(new THREE.Mesh(new THREE.RingGeometry(2.7, 3, 48).rotateX(-Math.PI / 2), glow));
    this.marker.visible = false;
    scene.add(this.marker);
    // The one material of all people is compiled with the map
    scene.add(warmPerson());
  }

  private get world(): GameWorld | null { return this.jobs.ground; }
  private get course(): TrailCourse | null { return this.jobs.way; }
  private get mine(): SosState['crew'][number] | null { const id = this.d.me() ?? 'ben'; return this.state?.crew.find((m) => m.id === id) ?? null; }
  private get cleared(): boolean { return this.state?.ang.every((a) => Math.abs(a) >= OPEN) ?? false; }
  /** Who lies on the seat of this player */
  get patient(): Patient { const S = this.state!, i = S.crew.findIndex((m) => m === this.mine); return PATIENTS[(S.id + Math.max(0, i)) % PATIENTS.length]; }
  /** This player takes part */
  get busy(): boolean { return this.mine !== null; }
  /** The rope of this truck is on a tree that still lies on the road */
  get pulling(): boolean { const w = this.jobs.truck?.winch; return Boolean(w?.active && this.trees.some((t) => t.anchor === w.anchor && !t.off)); }
  get running(): boolean { return this.state !== null; }
  /** Everybody has heard about it: now it snows */
  get snows(): boolean { return this.state?.phase === 'road'; }
  get possible(): boolean { return !this.state && this.jobs.region?.plan !== undefined && this.d.leads() && this.jobs.idle && this.villages().length > 0; }

  get target(): Spot | null {
    const S = this.state, m = this.mine, w = this.world;
    if (!S || !m || !w) return null;
    const T = S.tw;
    if (T?.k === 'worse' && !T.ok && T.id !== m.id && this.helps(T.id!)) return this.d.where(T.id!);
    if (m.gave && !this.cleared) return this.trees.find((q) => Math.abs(S.ang[q.i]) < OPEN)?.at ?? w.spawns[CAMP];
    if (S.phase === 'call' || (m.got && !this.blocked)) return w.spawns[CAMP];
    if (!m.got && this.cleared && this.walker && this.age - this.walker.since > HINT) return this.walker.by.root.position;
    const t = this.trees.find((q) => Math.abs(S.ang[q.i]) < OPEN);
    return t ? t.at : w.spawns[S.to];
  }

  /** The nearest of the crew looks after the friend whose patient got worse */
  private helps(id: string): boolean {
    const o = this.d.where(id), p = this.jobs.truck?.position;
    if (!o || !p) return false;
    const mine = Math.hypot(o.x - p.x, o.z - p.z);
    return mine < 2500 && this.state!.crew.every((q) => { const a = q.id === id || q.id === this.mine?.id || q.away ? null : this.d.where(q.id); return !a || Math.hypot(a.x - o.x, a.z - o.z) >= mine; });
  }
  /** Patients still in the village */
  private get lying(): number { const S = this.state!; return S.crew.filter((q) => !q.got).length - (S.tw?.k === 'walk' && !S.tw.ok ? 1 : 0); }

  /** For the large map */
  stops(): Array<{ x: number; z: number; text: string; now: boolean }> {
    const S = this.state, t = this.target, w = this.world;
    if (!S || !t || !w) return [];
    const m = this.mine!, out = [{ x: t.x, z: t.z, text: S.phase === 'call' ? 'Kampa gel' : S.tw?.k === 'worse' && !S.tw.ok && t !== w.spawns[CAMP] && m.id !== S.tw.id ? 'Hasta kötüleşti: yanına git' : this.walker && t === (this.walker.by.root.position as Spot) ? 'Yürüyen hasta' : m.got && !this.blocked ? 'Hastane: Dörtyol' : this.cleared ? 'Hastalar burada' : 'Devrilen ağaç', now: true }];
    if (S.phase === 'road' && !m.got && !this.cleared) out.push({ x: w.spawns[S.to].x, z: w.spawns[S.to].z, text: `Sonra buraya: ${VILLAGES[S.to].name}`, now: false });
    return out;
  }

  private send(msg: Record<string, unknown>): void {
    if (this.d.me() !== null) this.d.send(msg);
    else onSos(this.solo, this.solo.peers.get('ben')!, msg, (m) => this.receive(m));
  }
  private receive(m: Record<string, unknown>): void { this.hear(m, false); }
  hear(m: Record<string, unknown>, joined: boolean): void {
    if (m.t === 'sos') this.sync(m.s as SosState | null, joined);
    else if (m.t === 'sos_tree') this.turned(Number(m.i), Number(m.a));
    else if (m.t === 'sos_paid') this.paid(Number(m.id), Number(m.q), Number(m.n));
  }

  /** Villages that can be reached without any parts, not too far away */
  private villages(): string[] {
    const w = this.world;
    if (!w) return [];
    return Object.keys(VILLAGES).filter((v) => { if (!w.spawns[v] || !w.spawns[CAMP]) return false; const r = this.jobs.guide.plain(w.spawns[CAMP], w.spawns[v]); return !r.needs.length && r.m < 6000; });
  }

  /** The radio calls: which village, and where the trees lie */
  call(only?: string): boolean {
    if (!this.possible) return false;
    const w = this.world!, all = this.villages(), pick = all.filter((v) => v !== this.last), list = only && all.includes(only) ? [only] : pick.length ? pick : all, to = list[Math.floor(Math.random() * list.length)];
    const crowd = this.d.me() === null ? 1 : this.d.others().length + 1, trees = this.spots(w.spawns[CAMP], w.spawns[to], crowd > 2 ? [0.36, 0.68] : [0.5]);
    if (!trees.length) return false;
    this.last = to;
    this.send({ a: 'call', to, trees, twist: this.plot(w.spawns[CAMP], w.spawns[to], trees) });
    return true;
  }

  /** What nobody knows yet: a second tree on the way home, a patient who gets worse, one who walks; now and then nothing */
  private plot(camp: Spot, village: Spot, trees: SosTree[]): Record<string, unknown> | undefined {
    const r = Math.random(), far = (t: SosTree, m: number): boolean => trees.every((o) => Math.hypot(o[0] - t[0], o[1] - t[1]) > m);
    if (r > 0.86) return undefined;
    if (r < 0.3) { const t = this.spots(village, camp, [0.45, 0.3, 0.62]).find((o) => far(o, 220)); if (t) return { k: 'tree', t }; }
    else if (r < 0.6) {
      const t = this.spots(camp, village, [0.84, 0.72, 0.6]).find((o) => far(o, 120));
      if (t) { const out = t[4] * (t[3] + 1.5), v = (n: number): number => Math.round(n * 100) / 100; return { k: 'walk', x: v(t[0] + Math.cos(t[2]) * out), z: v(t[1] - Math.sin(t[2]) * out) }; }
    }
    return { k: 'worse' };
  }

  /** Level, straight pieces of the way there, clear of everything that was built */
  spots(a: Spot, b: Spot, parts: number[]): SosTree[] {
    const C = this.course, R = this.jobs.region, w = this.world;
    if (!C || !R || !w) return [];
    const P = this.jobs.guide.path(a, b), run = [0];
    for (let i = 2; i < P.length; i += 2) run.push(run[run.length - 1] + Math.hypot(P[i] - P[i - 2], P[i + 1] - P[i - 1]));
    const all = run[run.length - 1], good: Array<{ s: number; t: SosTree }> = [], calm = new Set(['flow', 'pine', 'plain', 'fern', 'hills', 'whoops', 'snow', 'drift']);
    for (let k = 2; k + 2 < run.length; k++) {
      if (run[k] < 350 || all - run[k] < 250) continue;
      const f = C.fix(P[k * 2], P[k * 2 + 1]);
      if (!f || f.d > 6) continue;
      const q = R.sections.find((o) => f.s >= o.from + 20 && f.s <= o.to - 20);
      if (!q || !calm.has(q.kind) || q.level > 2) continue;
      const p = R.pointAt(f.s), h = [-16, -8, 8, 16].map((e) => R.pointAt(f.s + e)), nx = Math.cos(p.heading), nz = -Math.sin(p.heading), y = w.sampleGround(p.x, p.z).height, wide = f.hw + 3;
      if (h.some((e) => Math.abs(Math.atan2(Math.sin(e.heading - p.heading), Math.cos(e.heading - p.heading))) > 0.22 || Math.abs(e.y - p.y) > 1.9)) continue;
      const side = [1, -1].find((e) => [e, -e].every((n) => Math.abs(w.sampleGround(p.x + nx * wide * n, p.z + nz * wide * n).height - y) < 1.3) && !C.obstacles.some((o) => Math.hypot(o.x - p.x - nx * wide * e, o.z - p.z - nz * wide * e) < 10));
      if (!side || (w.sampleGround(p.x, p.z).waterDepth ?? 0) > 0.02 || R.places.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < o.r + 75)) continue;
      // Firm ground to pull from
      if (R.mires.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 45) || [-18, -9, 9, 18].some((e) => { const o = R.pointAt(f.s + e); return w.sampleGround(o.x, o.z).surface === 'mud'; })) continue;
      const r = (v: number): number => Math.round(v * 100) / 100;
      good.push({ s: run[k] / all, t: [r(p.x), r(p.z), r(p.heading), r(Math.min(4, f.hw)), side] });
    }
    const out: SosTree[] = [];
    for (const f of parts) {
      const free = good.filter((g) => out.every((o) => Math.hypot(o[0] - g.t[0], o[1] - g.t[1]) > 220)).sort((p, q) => Math.abs(p.s - f) - Math.abs(q.s - f));
      if (free[0]) out.push(free[0].t);
    }
    return out;
  }

  /** What the room says; `joined` = just came in */
  sync(s: SosState | null, joined = false): void {
    const old = this.state, w = this.world;
    if (!s || !this.jobs.region?.plan || !w?.spawns[s.to]) {
      if (old) this.close();
      return;
    }
    this.state = s;
    if (old?.id !== s.id) {
      if (old) { this.close(); this.state = s; }
      this.age = 0;
      this.nextAt = 0.5;
      this.wait = AGAIN;
      this.free = 0;
      this.ride = null;
      this.told = { snow: false, film: joined && s.phase === 'road', free: false, late: false, near: false, calm: 0, ouch: 0, n: 0, all: false, seen: false };
      this.trees = s.trees.map((t, i) => new FallenTree(this.scene, w, t, i));
      this.solid.push(...this.trees.flatMap((t) => t.solid));
      if (this.d.leads() && s.phase === 'call') this.d.weather('gather');
      if (!joined || s.phase === 'call') this.d.say(NERMIN, LINES.alarm(s.to, s.n), `sos-alarm-${s.to}-${s.n}`, false);
      if (this.mine) this.d.alert(`🚨 Acil çağrı: ${VILLAGES[s.to].at} ${s.n} hasta var. Kampa (Dörtyol) gelin`, 'danger', 7000);
    }
    for (let i = this.trees.length; i < s.trees.length; i++) { const t = new FallenTree(this.scene, w, s.trees[i], i); this.trees.push(t); this.solid.push(...t.solid); }
    this.twist(s, old?.id === s.id ? old.tw ?? null : null, joined);
    s.ang.forEach((a, i) => { if (this.trees[i] && Math.abs(a - this.trees[i].angle) > 0.02) this.trees[i].angle = a; });
    if (s.phase === 'road' && !this.told.snow) { this.told.snow = true; if (this.d.leads()) this.d.weather('snow'); }
    if (s.phase === 'road' && !this.told.film && this.mine) this.tell();
    if (this.cleared && !this.told.free && s.phase === 'road') { this.told.free = true; if (this.mine && !this.mine.got && s.tw?.k !== 'walk') this.d.say(NERMIN, LINES.free, 'sos-free', false); }
    if (this.mine?.got && !this.ride) this.start();
    if (s.crew.length > 1 && !this.told.all && s.crew.every((m) => m.got)) { this.told.all = true; this.d.say(DOCTOR, LINES.loaded, 'sos-loaded', false); }
    this.crowd();
    this.d.changed();
  }

  /** The turn of events is told the moment it happens */
  private twist(s: SosState, was: SosTwist | null, joined: boolean): void {
    const T = s.tw, w = this.world!;
    if (!T) return;
    if (T.k === 'walk' && !T.ok && !this.walker) {
      const by = new Person({ ...anyLook((s.id % 997) + 41), coat: 0xc2412d }, (s.id % 53) + 5);
      by.root.position.set(T.x!, w.sampleGround(T.x!, T.z!).height - 0.012, T.z!);
      by.mood = 'idle';
      this.scene.add(by.root);
      this.walker = { by, eye: new THREE.Vector3(T.x!, 0, T.z!), since: this.age };
    } else if (T.k === 'walk' && T.ok && this.walker) { this.walker.by.dispose(); this.walker = null; }
    if (was || joined || !this.mine) return;
    if (T.k === 'tree') this.d.say(NERMIN, LINES.tree, 'sos-tree', false);
    else if (T.k === 'walk') this.d.say(NERMIN, LINES.walk, 'sos-walk', false);
    else { this.worseAt = this.age; this.rest = 0; this.d.say(DOCTOR, LINES.worse, 'sos-worse', false); }
  }

  /** The patient on foot waves and looks at whoever comes; how far away this truck is */
  private stroll(dt: number, p: THREE.Vector3): number {
    const W = this.walker;
    if (!W) return Infinity;
    const b = W.by.root.position, d = Math.hypot(b.x - p.x, b.z - p.z);
    if (d < 160) {
      W.eye.set(p.x, p.y + 0.6, p.z);
      W.by.lookAt = W.eye;
      const to = Math.atan2(p.x - b.x, p.z - b.z), e = Math.atan2(Math.sin(to - W.by.root.rotation.y), Math.cos(to - W.by.root.rotation.y));
      W.by.root.rotation.y += e * Math.min(1, dt * 1.5);
      W.by.mood = d < 45 ? 'talk' : 'idle';
      W.by.update(dt);
    }
    if (this.age - W.since > HINT && this.mine && !this.mine.got && !this.told.seen) { this.told.seen = true; this.d.say(NERMIN, LINES.walkAt, 'sos-walkat', false); }
    return d;
  }

  /** Whether the way home is free, looked at once a second */
  private watchWay(p: Spot): void {
    if (this.age < this.lookAt) return;
    this.lookAt = this.age + 1;
    const S = this.state!, t = this.trees.find((q) => Math.abs(S.ang[q.i]) < OPEN);
    this.blocked = false;
    if (!t || !this.mine?.got || this.mine.gave) return;
    const P = this.jobs.guide.path(p, this.world!.spawns[CAMP]);
    for (let i = 2; i < P.length && !this.blocked; i += 2) {
      const ax = P[i - 2], az = P[i - 1], dx = P[i] - ax, dz = P[i + 1] - az, k = Math.max(0, Math.min(1, ((t.at.x - ax) * dx + (t.at.z - az) * dz) / (dx * dx + dz * dz || 1)));
      this.blocked = Math.hypot(ax + dx * k - t.at.x, az + dz * k - t.at.z) < 9;
    }
  }

  /** Stands beside a friend until the patient has calmed down; alone it takes longer. 0..1 */
  private soothe(dt: number, still: boolean, p: Spot): number {
    const S = this.state!, m = this.mine!, T = S.tw;
    if (T?.k !== 'worse' || T.ok || T.id !== m.id || m.gave) return 0;
    if (this.ride) this.ride.well = Math.max(0.15, this.ride.well - 0.0028 * dt);
    const near = S.crew.some((q) => { const o = q.id === m.id ? null : this.d.where(q.id); return o !== null && Math.hypot(o.x - p.x, o.z - p.z) < 14; }), alone = S.crew.length < 2 || this.age - this.worseAt > 75;
    this.rest = still && (near || alone) ? this.rest + dt : Math.max(0, this.rest - 2 * dt);
    const k = this.rest / (near ? 8 : S.crew.length < 2 ? 9 : 16);
    if (k >= 1 && this.every(1500)) { this.send({ a: 'soothe' }); this.d.say(this.asPatient(), this.patient.calm, `sos-${this.patient.key}-calm`, true, true); }
    return k;
  }

  turned(i: number, a: number): void {
    const t = this.trees[i], S = this.state;
    if (!t || !S) return;
    S.ang[i] = a;
    t.angle = a + this.unsent;
  }

  /** At the camp as a film, for whoever is still on the way over the radio */
  private tell(): void {
    this.told.film = true;
    const S = this.state!, w = this.world!, c = w.spawns[CAMP], v = w.spawns[S.to], t = S.trees[0], n = S.n, k = S.trees.length;
    if (!this.mine!.here) { this.d.say(DOCTOR, LINES.film2(S.to, n), `sos-film2-${S.to}-${n}`, false); this.d.say(DOCTOR, LINES.film3(k), `sos-film3-${Math.min(2, k)}`, false); return; }
    const who = DOCTOR.name, G = this.gather(), me = this.jobs.truck, trucks: Spot[] = this.d.others().map((o) => o.position), act = (dt: number, talk: boolean): boolean => { G.update(dt, talk); return !G.gone; }, village = (dt: number): boolean => { this.live(dt, null); return !G.gone; };
    if (me) trucks.push(me.position);
    G.begin(n, { x: t[0], z: t[1] }, trucks);
    const at = G.spot;
    this.d.film([
      { at, up: 1.3, a: 0, b: 0, far: 5, high: 1.8, view: G.arrive, act, over: () => this.part(), who, text: LINES.film1, voice: 'sos-film1', snow: [0, 0.4] },
      { at: v, up: 4, a: 0.4, b: 1.3, far: 95, high: 34, closer: 0.3, who, text: LINES.film2(S.to, n), voice: `sos-film2-${S.to}-${n}`, snow: [0.85, 0.85] },
      { at: { x: t[0], z: t[1] }, up: 0.8, a: t[2] + 2.75, b: t[2] + 3.5, far: 15, high: 3.6, closer: 0.3, who, text: LINES.film3(k), voice: `sos-film3-${Math.min(2, k)}`, snow: [0.85, 0.85] },
      { at: this.place(0), up: 0.8, a: v.headingRad + 0.7, b: v.headingRad + 0.1, far: 7.5, high: 2, closer: 0.25, act: village, who, text: LINES.film4(n), voice: `sos-film4-${n > 1 ? 2 : 1}`, snow: [0.85, 0.85] },
      { at, up: 1.3, a: 0, b: 0, far: 5, high: 1.8, view: G.last, act, who, text: LINES.film5, voice: 'sos-film5', snow: [0.65, 0.8] }
    ]);
  }

  /** Doctor and crew of the film */
  private gather(): Council { const w = this.world!; return (this.council ??= new Council(this.scene, w, this.course, w.spawns[CAMP], this.state!.id)); }
  private part(): void { this.council?.dispose(); this.council = null; }

  /** Where the k-th patient waits, beside the place where trucks stop */
  private place(k: number): Spot {
    const v = this.world!.spawns[this.state!.to], h = v.headingRad, side = 5.6, on = ((k % 4) - 1.5) * 2.9, row = side + Math.floor(k / 4) * 3;
    return { x: v.x + Math.cos(h) * row + Math.sin(h) * on, z: v.z - Math.sin(h) * row + Math.cos(h) * on };
  }

  private crowd(): void {
    const S = this.state!, left = Math.max(0, this.lying);
    while (this.people.length > left) this.home(this.people.pop()!);
    while (this.people.length < left) {
      const k = this.people.length, p = this.place(k), w = this.world!, bed = new THREE.Mesh(stretcher(k + S.id), PEOPLE_MATERIAL), h = w.spawns[S.to].headingRad + Math.PI / 2, side = k % 2 ? 1 : -1, by = new Person(anyLook((S.id % 997) + 300 + k * 7), (S.id % 71) + k * 3 + 1);
      bed.position.set(p.x, w.sampleGround(p.x, p.z).height, p.z);
      bed.rotation.y = h;
      bed.castShadow = bed.receiveShadow = true;
      // The neighbour stands at the shoulder and looks after the patient
      const x = p.x + Math.cos(h) * 0.78 + Math.sin(h) * 0.42, z = p.z - Math.sin(h) * 0.78 + Math.cos(h) * 0.42;
      by.root.position.set(x, w.sampleGround(x, z).height - 0.012, z);
      by.root.rotation.y = h - Math.PI / 2 + side * 0.25;
      by.mood = k % 3 === 1 ? 'idle' : 'listen';
      this.scene.add(bed, by.root);
      this.people.push({ bed, by, head: new THREE.Vector3(0, 0.7, 0.72).applyEuler(bed.rotation).add(bed.position), eye: new THREE.Vector3() });
    }
  }
  private home(m: Emergency['people'][number]): void { this.scene.remove(m.bed); m.bed.geometry.dispose(); m.by.dispose(); }

  /** The people in the village: they look after the patient, and at whoever comes */
  private live(dt: number, truck: THREE.Vector3 | null): void {
    const v = this.state && this.world?.spawns[this.state.to];
    if (!v || (truck && Math.hypot(v.x - truck.x, v.z - truck.z) > 150)) return;
    this.people.forEach((m, i) => {
      const b = m.by.root.position, turn = Math.sin(this.age * 0.31 + i * 2.1) + Math.sin(this.age * 0.17 + i);
      if (truck && Math.hypot(b.x - truck.x, b.z - truck.z) < 45 && turn > -0.4) m.eye.set(truck.x, truck.y + 0.7, truck.z); else m.eye.copy(m.head);
      m.by.lookAt = m.eye;
      m.by.update(dt);
    });
  }

  private start(): void {
    const w = this.world!, S = this.state!, m = this.jobs.guide.plain(w.spawns[S.to], w.spawns[CAMP]).m, P = this.patient;
    this.ride = new Ride(m / 4.2 + 140);
    this.d.sound('load');
    this.d.alert(`🩺 ${P.name} aracında (${P.what}). Dörtyol'a götür, sarsma ama oyalanma`, 'success', 6000);
    this.d.say(this.asPatient(), P.hello, `sos-${P.key}-hello`, true);
  }
  private asPatient(): Speaker { const P = this.patient; return { icon: '🤕', name: P.name, from: P.what }; }

  private paid(id: number, q: number, n: number): void {
    const S = this.state, w = this.world;
    if (S?.id !== id || !this.mine || !w) return;
    const km = this.jobs.guide.plain(w.spawns[S.to], w.spawns[CAMP]).m / 1000, sum = Math.round(((800 + km * 520) * (0.4 + 0.6 * q) * (this.jobs.region?.bonus ?? 1)) / 10) * 10;
    this.d.earn(sum);
    this.d.sound('paid');
    this.d.alert(`💚 ${n > 1 ? `${n} hasta da` : 'Hasta'} hastanede! +${sum.toLocaleString('tr')} ₺ • ekip olarak hastaları %${Math.round(q * 100)} iyi getirdiniz`, 'success', 8000);
    this.d.say(DOCTOR, q > 0.55 ? LINES.well : LINES.poor, q > 0.55 ? 'sos-well' : 'sos-poor', false);
  }

  private close(): void {
    for (const t of this.trees) t.dispose(this.jobs.truck!);
    this.trees = [];
    this.solid.length = 0;
    for (const m of this.people) this.home(m);
    this.people = [];
    this.walker?.by.dispose();
    this.walker = null;
    this.blocked = false;
    this.rest = 0;
    this.part();
    this.state = null;
    this.ride = null;
    this.free = 0;
    this.unsent = 0;
    this.chip.classList.add('hidden');
    this.marker.visible = false;
    this.jobs.guide.hide();
    if (this.d.leads()) this.d.weather('calm');
    this.d.changed();
  }

  /** Another map, or the room was left or entered: the room tells anew */
  reset(): void { this.solo.sos = null; if (this.state) this.close(); }
  leave(): void { this.send({ a: 'leave' }); }
  stop(): void { this.send({ a: 'stop' }); }

  update(dt: number, p: VehiclePhysics, heading: number, impact: number): void {
    const S = this.state, w = this.world, m = this.mine;
    if (!S) {
      if (this.jobs.region?.plan && this.jobs.idle && this.d.leads()) { if ((this.free += dt) > this.wait) { this.free = this.wait - 30; const o = this.d.other(); if (o === true) { this.free = 0; this.wait = AGAIN; } else if (o === 'sos') this.call(); } }
      return;
    }
    this.age += dt;
    for (const t of this.trees) { t.update(dt); if (t.off && p.winch.anchor === t.anchor) { this.d.unhook(); this.d.sound('drop'); } }
    if (!w || !m) { this.part(); this.chip.classList.add('hidden'); this.marker.visible = false; return; }
    // While they drive to the camp the people of the film are made, one after another; without a film they go again
    if (S.phase === 'call' && !this.told.film) { if (this.age > this.nextAt) { this.nextAt = this.age + 0.4; if (Math.hypot(w.spawns[CAMP].x - p.position.x, w.spawns[CAMP].z - p.position.z) < 400) this.gather().prepare(S.n); } }
    else if (this.council) this.part();
    this.live(dt, p.position);
    this.watchWay(p.position);
    const walk = this.stroll(dt, p.position);
    const pos = p.position, t = this.target!, dist = Math.hypot(t.x - pos.x, t.z - pos.z), still = p.velocity.lengthSq() < 0.25;
    let bar = 0;
    // The call is heard to its end before the camp counts
    if (S.phase === 'call' && !m.here && this.age > 11 && dist < CAMP_R && this.every(1500)) this.send({ a: 'here' });
    const tree = S.phase === 'road' && !this.cleared ? this.trees.find((q) => p.winch.active && p.winch.anchor === q.anchor) : undefined;
    if (tree) this.pull(tree, dt, p);
    // The last bit is sent even when the rope is off already
    if (this.unsent !== 0 && this.every(180)) { const d = Math.max(-0.2, Math.min(0.2, this.unsent)); this.unsent = 0; this.send({ a: 'pull', i: this.pulled, d }); }
    const calm = this.soothe(dt, still, pos), found = !m.got && this.cleared && walk < 9, ill = S.tw?.k === 'worse' && !S.tw.ok;
    const stop = S.phase === 'road' && !m.gave && (found || (!ill || (S.tw!.id === m.id && dist < 60)) && (m.got ? !this.blocked : this.cleared && this.lying > 0)), reach = 9 + 3 * Math.min(3, S.n - 1);
    if (stop) {
      this.timer = (dist < reach || found) && still ? this.timer + dt : Math.max(0, this.timer - 2 * dt);
      bar = this.timer / 3.5;
      if (bar >= 1 && this.every(1500)) {
        if (!m.got) this.send(found ? { a: 'got', walk: true } : { a: 'got' });
        else {
          const P = this.patient;
          this.d.say(this.asPatient(), P.bye, `sos-${P.key}-bye`, true);
          this.d.sound('drop');
          this.timer = 0;
          this.send({ a: 'gave', q: this.ride?.well ?? 0.5 });
          return;
        }
      }
    }
    if (m.got && !m.gave && this.ride) this.feel(dt, p, impact, dist);
    this.marker.visible = stop && !found;
    if (stop) this.marker.position.set(t.x, w.sampleGround(t.x, t.z).height + 0.12, t.z);
    if ((this.uiAt += dt) < 0.12 || !this.state) return;
    this.uiAt = 0;
    bar = Math.max(bar, calm);
    const [title, note, sign] = this.explain(dist, reach, still, found), G = this.jobs.guide;
    if (m.gave && this.cleared && !ill) G.hide(); else G.update(pos, heading, t, sign);
    this.chip.classList.remove('hidden');
    const [arrow, b, span, line] = this.parts, ring = (m.gave && this.cleared && !ill) || found || (stop && dist < reach) || (S.phase === 'call' && m.here);
    arrow.firstElementChild!.textContent = ring ? '◎' : '↑';
    (arrow.firstElementChild as HTMLElement).style.transform = ring ? '' : `rotate(${(-G.turn).toFixed(2)}rad)`;
    arrow.lastElementChild!.textContent = ring ? '' : farText(G.left);
    b.textContent = title;
    span.textContent = note;
    line.style.width = `${Math.min(1, m.got && !m.gave && bar < 0.05 && !ill ? this.ride?.well ?? 1 : bar) * 100}%`;
  }

  /** The rope turns the tree here at once; the room adds up what everybody has pulled */
  private pull(t: FallenTree, dt: number, p: VehiclePhysics): void {
    const f = new THREE.Vector3(), near: Spot[] = [];
    for (const o of [{ position: p.position, quaternion: p.quaternion }, ...this.d.others()]) { f.set(0, 0, 1).applyQuaternion(o.quaternion); for (const e of [-2, 0, 2]) near.push({ x: o.position.x + f.x * e, z: o.position.z + f.z * e }); }
    const r = t.pull(dt, p, near);
    if (r.blocked >= 0 && this.age > this.hintAt) { this.hintAt = this.age + 6; this.d.alert(r.blocked < 3 ? '🌲 Ağaç aracına dayandı: halatı biraz sal, geri çekil, sonra yeniden çek' : '🌲 Ağaç arkadaşının aracına dayandı: o geri çekilsin, sen çekmeye devam et', 'warn', 4000); }
    else if (!r.d && p.winch.cableLength < 3.2 && p.winch.mode === 'reel_in' && this.age > this.hintAt) { this.hintAt = this.age + 8; this.d.alert('🌲 Halat bitti: halatı bırak (G), geri çekil, yeniden bağla', 'warn', 4000); }
    t.angle += r.d;
    this.unsent += r.d;
    this.pulled = t.i;
  }

  private feel(dt: number, p: VehiclePhysics, impact: number, dist: number): void {
    const R = this.ride!, P = this.patient, T = this.told, who = this.asPatient();
    R.step(dt, p.velocity, impact);
    if (R.shaken > 0.6 && R.time > T.ouch) {
      this.d.say(who, P.ouch[T.n % 2], `sos-${P.key}-ouch${T.n % 2}`, true, true);
      T.n++;
      T.ouch = R.time + 14;
      T.calm = R.time + 45;
      R.shaken = 0;
    } else if (T.calm > 0 && R.time > T.calm && p.velocity.lengthSq() > 4) { T.calm = -1; this.d.say(who, P.calm, `sos-${P.key}-calm`, true, true); }
    else if (T.calm === 0 && R.time > 50) T.calm = R.time;
    if (!T.near && dist < 420) { T.near = true; this.d.say(who, P.near, `sos-${P.key}-near`, true, true); }
    if (!T.late && R.time > R.par) { T.late = true; this.d.say(DOCTOR, LINES.late, 'sos-late', false); }
  }

  private every(ms: number): boolean { const n = performance.now(); if (n - this.sentAt < ms) return false; this.sentAt = n; return true; }

  private explain(d: number, reach: number, still: boolean, found: boolean): [string, string, string] {
    const S = this.state!, m = this.mine!, T = S.tw, fallen = (): string => { const a = Math.min(1, Math.max(...this.trees.filter((q) => Math.abs(S.ang[q.i]) < OPEN).map((q) => Math.abs(S.ang[q.i])), 0) / OPEN); return a > 0.02 ? `%${Math.round(a * 100)} çekildi` : 'yolu aç'; }, there = S.crew.filter((q) => q.here).length, names = (l: SosState['crew']): string => l.map((q) => this.d.nameOf(q.id)).join(', ');
    if (S.phase === 'call') {
      if (!m.here) return ['🚨 Acil çağrı: kampa gel', S.n > 1 ? `Dörtyol'da buluşuyoruz (${there}/${S.n} geldi)` : 'Dörtyol\'da bekliyorlar', 'Kamp'];
      return [`🚨 Ekip toplanıyor ${there}/${S.n}`, `Beklenen: ${names(S.crew.filter((q) => !q.here && !q.away)) || 'kimse'}`, 'Kamp'];
    }
    if (T?.k === 'worse' && !T.ok) {
      if (T.id === m.id) {
        const near = S.crew.some((q) => { const o = q.id === m.id ? null : this.d.where(q.id), p = this.jobs.truck!.position; return o !== null && Math.hypot(o.x - p.x, o.z - p.z) < 14; });
        return [`🤒 ${this.patient.name} kötüleşti: dur`, !still ? 'Kenara çek ve dur' : S.crew.length < 2 || near ? 'Sakinleşiyor, bekle…' : 'Arkadaşın yanına gelsin, birlikte sakinleştirin', 'Hastane'];
      }
      if (this.helps(T.id!)) return [`🤒 ${this.d.nameOf(T.id!)}: hastası kötüleşti`, d < 14 ? 'Yanında dur, birlikte sakinleştirin' : 'Yanına git ve dur', 'Kötüleşen hasta'];
    }
    if (found) return [`🚶 ${this.patient.name} burada!`, still ? 'Araca biniyor, bekle…' : 'Şimdi dur', 'Yürüyen hasta'];
    if (m.got && !m.gave && this.blocked) return [`🌲 Dönüş yolunda ağaç: ${fallen()}`, d < 40 ? '15 metre geride dur, vinci ağaca bağla (V), birlikte çekin' : 'Hastayı sarsma, ağaca kadar yavaş git', 'Devrilen ağaç'];
    if (m.gave && !this.cleared) return [`🌲 Arkadaşlarının yolunda ağaç: ${fallen()}`, 'İstersen dön, vinçle yardım et', 'Devrilen ağaç'];
    if (m.got && !m.gave) {
      const R = this.ride!, left = Math.round(R.par - R.time), hurt = R.shaken > 0.45;
      if (d < reach) return [`🩺 ${this.patient.name} hastanede`, still ? 'Hasta indiriliyor, bekle…' : 'Yavaşça dur', 'Hastane'];
      return [`🤕 ${this.patient.name} %${Math.round(R.well * 100)} iyi`, hurt ? '⚠️ Sarsılıyor, yavaşla!' : left > 0 ? `Hastaneye yetiş: ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Geç kaldın, hasta kötüleşiyor', 'Hastane'];
    }
    if (m.gave) return [`🩺 Hastanede ${S.crew.filter((q) => q.gave).length}/${S.n}`, `Yolda: ${names(S.crew.filter((q) => !q.gave))}`, 'Hastane'];
    if (!this.cleared) {
      const i = this.trees.findIndex((q) => Math.abs(S.ang[q.i]) < OPEN), a = Math.min(1, Math.abs(S.ang[i] ?? 0) / OPEN), k = S.trees.length > 1 ? ` ${i + 1}/${S.trees.length}` : '';
      return [`🌲 Devrilen ağaç${k}: ${a > 0.02 ? `%${Math.round(a * 100)} çekildi` : 'yolu aç'}`, d < 40 ? `15 metre geride dur, vinci ağaca bağla (V)${S.n > 1 ? ', birlikte çekin' : ' ve çek'}` : `${VILLAGES[S.to].name} yolunda. Haritada sarı yolu izle`, 'Devrilen ağaç'];
    }
    if (this.walker && this.lying <= 0) return ['🚶 Köyde hasta kalmadı', this.age - this.walker.since > HINT ? 'Yürüyen hasta haritada işaretli: yanında dur' : 'Biri yürüyerek yola çıkmış: yol kenarına bak', 'Yürüyen hasta'];
    return [`🏘️ ${VILLAGES[S.to].name}: hastanı al`, d < reach ? (still ? 'Hasta araca alınıyor, bekle…' : 'Şimdi dur') : 'Haritada sarı yolu izle, köyde dur', 'Hastalar'];
  }
}
