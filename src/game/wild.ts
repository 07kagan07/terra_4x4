import * as THREE from 'three';
import { newWild, onWild, type IceEvent, type LostEvent, type RockEvent, type WildEvent } from '../../server/wild.mjs';
import type { VehiclePhysics } from '../physics/vehiclePhysics';
import type { Obstacle } from '../physics/tireContactTypes';
import type { TrailCourse } from '../world/trailCourse';
import type { GameWorld } from '../world/worldTypes';
import { Boulder } from './boulder';
import { NERMIN, type Speaker } from './emergency';
import { Flood } from './flood';
import { arrowTo, farText, type Jobs } from './jobs';
import { Person, anyLook } from './people';
import { ThinIce } from './thinIce';
import { LOST, WILD_LINES, type WildLine } from './wildLines';

interface Spot { x: number; z: number }
export interface WildDeps {
  alert: (m: string, level: 'warn' | 'danger' | 'success', ms: number) => void;
  /** Null when playing alone */
  me: () => string | null;
  leads: () => boolean;
  send: (msg: Record<string, unknown>) => void;
  nameOf: (id: string) => string;
  where: (id: string) => Spot | null;
  /** Trucks of the others nearby */
  others: () => ReadonlyArray<{ position: Spot; quaternion: THREE.Quaternion }>;
  /** Nothing else of the kind is going on */
  free: () => boolean;
  /** Snow or frost: rivers do not rise */
  frozen: () => boolean;
  clock: () => number;
  /** A line on the card; false where nobody is there to say it */
  say: (who: Speaker, text: string, voice: string) => boolean;
  /** Somebody far away on the radio; quality 0..1. Tells how long it is (s) */
  voice: (key: string, quality: number) => Promise<number>;
  /** Somebody is speaking already */
  busy: () => boolean;
  weather: (fog: boolean) => void;
  earn: (n: number) => void;
  sound: (k: 'pebble' | 'bang' | 'crack' | 'tick' | 'good') => void;
}
type Kind = WildEvent['k'];
/** How often a load meets something, and how often somebody gets lost while everybody roams */
const ODDS = 0.55, LOST_ODDS = 0.45, ROAM_S = 150;
/** Where a rock comes down, seen from the truck (m) */
const NEAR = 45, FAR = 95;
/** How far a horn is heard, and how close one must be to see and to pick somebody up (m) */
const HEARD = 130, SEEN = 60, PICK = 9, HOME = 40;
const r2 = (v: number): number => Math.round(v * 100) / 100;
const clock = (s: number): string => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

/** What the land does by itself: rocks, high water, thin ice, and somebody who has lost the way */
export class Wild {
  ev: WildEvent | null = null;
  rock: Boulder | null = null;
  flood: Flood | null = null;
  ice: ThinIce | null = null;
  readonly solid: Obstacle[] = [];
  private lost: { by: Person; look: THREE.Vector3; said: number; next: number; honks: number; talking: number } | null = null;
  private hauling = false;
  private last: Kind | null = null;
  /** A place above the road where a rock waits for the truck */
  private trap: { x: number; z: number; h: number; hw: number; side: 1 | -1; until: number } | null = null;
  private roam = 0;
  private hold = 0;
  private uiAt = 0;
  private hintAt = 0;
  private sentAt = 0;
  private dx = 0;
  private dz = 0;
  private warned = false;
  private sentKind = 0;
  private solo = this.fresh();
  private readonly chip = document.createElement('div');
  private readonly parts: HTMLElement[];
  private readonly v = new THREE.Vector3();

  constructor(private readonly scene: THREE.Scene, host: HTMLElement, private readonly jobs: Jobs, private readonly d: WildDeps) {
    this.chip.className = 'job-chip wild-chip hidden';
    this.chip.innerHTML = '<div class="jc-way"><em></em><small></small></div><div class="jc-text"><b></b><span></span></div><i></i>';
    this.parts = ['em', 'small', 'b', 'span', 'i'].map((q) => this.chip.querySelector<HTMLElement>(q)!);
    host.append(this.chip);
  }

  private fresh(): { hostId: string; peers: Map<string, unknown>; wild: unknown } { return { hostId: 'ben', peers: new Map([['ben', { id: 'ben' }]]), wild: newWild() }; }
  private get world(): GameWorld | null { return this.jobs.ground; }
  private get course(): TrailCourse | null { return this.jobs.way; }
  private get me(): string { return this.d.me() ?? 'ben'; }
  private now(): number { return Date.now() + this.d.clock(); }
  private send(msg: Record<string, unknown>): void {
    if (this.d.me() !== null) { this.d.send(msg); return; }
    // The rules ask where the truck is
    const p = this.jobs.truck?.position;
    if (p) this.solo.peers.set('ben', { id: 'ben', lastState: { p: [p.x, p.y, p.z] } });
    onWild(this.solo, this.solo.peers.get('ben'), msg, (m) => this.hear(m, false));
  }
  /** The rope of this truck is on the rock */
  get pulling(): boolean { const w = this.jobs.truck?.winch; return Boolean(w?.active && this.rock && !this.rock.e.off && w.anchor === this.rock.anchor); }
  get running(): boolean { return this.ev !== null; }
  /** Where this player has to go, if anywhere */
  get target(): Spot | null { const e = this.ev; return e?.k === 'lost' && e.by === this.me ? { x: e.tx, z: e.tz } : null; }
  /** For the large map */
  stops(): Array<{ x: number; z: number; text: string; now: boolean }> {
    const e = this.ev;
    if (e?.k === 'lost') return e.by ? (e.by === this.me ? [{ x: e.tx, z: e.tz, text: `${LOST[e.who].at}: ${e.to}`, now: true }] : []) : [{ x: e.cx, z: e.cz, text: 'Kayıp: buralarda ara', now: true }];
    if (e?.k === 'rock') return e.off ? [] : [{ x: e.x, z: e.z, text: 'Yolda kaya', now: false }];
    if (e?.k === 'flood') return [{ x: e.x, z: e.z, text: this.flood?.deep ? 'Geçit su altında' : 'Dere yükselecek', now: false }];
    return e?.k === 'ice' ? [{ x: e.x, z: e.z, text: 'İnce buz', now: false }] : [];
  }

  hear(m: Record<string, unknown>, joined: boolean): void {
    if (m.t === 'wild') this.sync(m.e as (WildEvent | null), joined);
    else if (m.t === 'wild_rock') this.rock?.moved(Number(m.x), Number(m.z), this.pulling);
    else if (m.t === 'wild_paid') this.thanks(String(m.by), Number(m.n));
  }

  private told(k: WildLine, else_: string): void { if (!this.d.say(NERMIN, WILD_LINES[k], `wild-${k}`)) this.d.alert(else_, 'warn', 6000); }

  private sync(e: WildEvent | null, joined: boolean): void {
    const old = this.ev, w = this.world, C = this.course;
    if (!e || !w || !C || !this.jobs.region) { if (old) this.close(); return; }
    if (old?.id === e.id && old.k === e.k) {
      const was = old;
      this.ev = e;
      if (e.k === 'rock' && this.rock) { Object.assign(this.rock.e, e); if (e.off && !(was as RockEvent).off) { this.d.sound('bang'); this.d.alert('🪨 Yol açıldı, kaya aşağı yuvarlandı!', 'success', 3500); } }
      else if (e.k === 'ice' && this.ice?.take(e)) { this.d.sound('crack'); const h = e.holes[e.holes.length - 1], p = this.jobs.truck?.position; if (p && Math.hypot(h[0] - p.x, h[1] - p.z) > 6) this.d.alert('🧊 Buz kırıldı! Biri suya düştü, halat atın ama çok yaklaşmayın', 'danger', 5000); }
      else if (e.k === 'lost' && e.by !== (was as LostEvent).by) this.picked(e, (was as LostEvent).by);
      return;
    }
    if (old) this.close();
    this.ev = e;
    this.last = e.k;
    this.warned = false;
    if (e.k === 'rock') {
      this.rock = new Boulder(this.scene, w, { ...e }, !joined, (k) => { const p = this.jobs.truck?.position; if (p && Math.hypot(p.x - e.x, p.z - e.z) < 260) this.d.sound(k); });
      this.solid.push(...this.rock.solid);
      if (!joined && !e.off) this.told('rock', '🪨 Yola kaya düştü! Halatı bağla (V), yolun kenarından çapraz çek');
    } else if (e.k === 'flood') {
      this.flood = new Flood(this.scene, w, C, e);
      if (!joined) this.told('flood', '🌊 Dere yükselecek: geçitten önce geç ya da suyun inmesini bekle');
    } else if (e.k === 'ice') {
      this.ice = new ThinIce(this.scene, w, e, (x, z) => { const f = C.fix(x, z); return f ? C.pointAt(f.s).heading : 0; });
      if (!joined) this.told('ice', '🧊 Gölün buzu inceldi: durmadan ve aralık bırakarak geçin');
    } else {
      const by = new Person({ ...anyLook(e.who * 131 + 17), coat: [0x3f6b3a, 0xd8482a, 0x8a6a35][e.who % 3] }, e.id % 50);
      by.root.position.set(e.x, w.sampleGround(e.x, e.z).height, e.z);
      by.mood = 'idle';
      by.root.visible = false;
      this.scene.add(by.root);
      this.lost = { by, look: new THREE.Vector3(), said: 0, next: performance.now() + (joined ? 3000 : 12000), honks: 0, talking: 0 };
      if (e.by) this.picked(e, null);
      if (!joined) this.told('lost', '📡 Biri kaybolmuş! Sesi netleştikçe yaklaşıyorsun, kornaya bas');
      if (this.d.leads()) this.d.weather(true);
    }
  }

  private close(): void {
    const p = this.jobs.truck, was = this.ev;
    this.rock?.dispose(p); this.flood?.dispose(); this.ice?.dispose(p);
    this.rock = null; this.flood = null; this.ice = null;
    if (this.lost) { this.scene.remove(this.lost.by.root); this.lost.by.mesh.geometry.dispose(); this.lost = null; }
    this.solid.length = 0;
    this.ev = null;
    this.hold = 0;
    this.chip.classList.add('hidden');
    if (was?.k === 'lost' && this.d.leads()) this.d.weather(false);
    if (was?.k === 'lost' && was.by === this.me) this.jobs.guide.hide();
  }
  /** Another map or another room */
  reset(): void { this.close(); this.trap = null; this.hauling = false; this.roam = 0; this.last = null; this.solo = this.fresh(); }

  // ---- What happens when ----
  private get roads(): NonNullable<Jobs['region']> | null { return this.jobs.region; }

  /** The way that is left, as points with the metres to them */
  private ahead(): Array<{ x: number; z: number; m: number }> {
    const J = this.jobs, t = J.target, p = J.truck?.position;
    if (!t || !p) return [];
    const P = J.guide.path(p, t), out: Array<{ x: number; z: number; m: number }> = [];
    for (let i = 0, m = 0; i + 1 < P.length; i += 2) { if (i) m += Math.hypot(P[i] - P[i - 2], P[i + 1] - P[i - 1]); out.push({ x: P[i], z: P[i + 1], m }); }
    return out;
  }

  /** A load has just been taken on: what may happen on its way */
  private plot(only?: Kind): void {
    const R = this.roads, C = this.course, w = this.world, A = this.ahead();
    if (!R || !C || !w || A.length < 3) return;
    const can: Array<{ k: Kind; go: () => void }> = [], at = A.map((q) => { const f = C.fix(q.x, q.z); return f && f.d < 8 ? { ...q, s: f.s, hw: f.hw, sec: R.sections.find((o) => f.s >= o.from && f.s <= o.to) } : null; });
    const lake = at.find((q) => q && q.m > 120 && q.sec?.kind === 'lake');
    if (lake) can.push({ k: 'ice', go: () => this.thin(lake.sec!.from, lake.sec!.to) });
    const ford = at.find((q) => q && q.m > 350 && q.sec?.kind === 'ford');
    if (ford && !this.d.frozen()) {
      const m = C.pointAt((ford.sec!.from + ford.sec!.to) / 2), f = C.waterAt(m.x, m.z), deep = f ? f.level - w.sampleGround(m.x, m.z).height : 9;
      if (f && f.d < 12 && deep < 0.7) { const x = r2(m.x), z = r2(m.z); can.push({ k: 'flood', go: () => this.send({ a: 'flood', x, z, s: Math.round(Math.max(45, Math.min(600, ford.m / 6.5))) }) }); }
    }
    const spots = at.filter((q) => q && q.m > 260 && q.m < 1500 && this.steep(q.s));
    if (spots.length) can.push({ k: 'rock', go: () => { const q = spots[Math.floor(Math.random() * Math.min(12, spots.length))]!, p = C.pointAt(q.s); this.trap = { x: p.x, z: p.z, h: p.heading, hw: q.hw, side: this.steep(q.s) as 1 | -1, until: performance.now() + 8 * 60000 }; } });
    const list = only ? can.filter((o) => o.k === only) : can.filter((o) => o.k !== this.last).length ? can.filter((o) => o.k !== this.last) : can;
    list[Math.floor(Math.random() * list.length)]?.go();
  }
  /** Side from which something could come down here, 0 = none */
  private steep(s: number): number {
    const C = this.course!, R = this.roads!, w = this.world!, p = C.pointAt(s), sec = R.sections.find((o) => s >= o.from && s <= o.to);
    if (!sec || ['ford', 'bridge', 'lake', 'swamp', 'mud'].includes(sec.kind) || R.places.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < o.r + 60) || C.gap(s)) return 0;
    const y = w.sampleGround(p.x, p.z).height, h = (l: number): number => w.sampleGround(p.x + Math.cos(p.heading) * l, p.z - Math.sin(p.heading) * l).height - y, up = [1, -1].find((e) => h(9 * e) > 1.4), a = C.pointAt(s + 14).heading - p.heading;
    // Somewhere to push it to: the other edge must not rise like a wall
    return up && Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.4 && h(-4.5 * up) < 1 ? up : 0;
  }
  private thin(from: number, to: number): void {
    const C = this.course!, p: number[][] = [];
    for (let s = from + 55, k = 0; s < to - 50 && p.length < 38; s += 26, k++) for (const l of k % 2 ? [-6.5, 6.5] : [0]) { const q = C.pointAt(s, l); p.push([r2(q.x), r2(q.z), 7]); }
    const m = C.pointAt((from + to) / 2);
    if (p.length) this.send({ a: 'ice', x: r2(m.x), z: r2(m.z), p });
  }
  /** Somebody beside a road that can be driven, not too far away */
  private stray(): void {
    const R = this.roads, C = this.course, w = this.world, p = this.jobs.truck?.position, G = this.jobs.guide;
    if (!R || !C || !w || !p) return;
    for (let n = 0; n < 40; n++) {
      const s = Math.random() * C.length, q = C.pointAt(s), d = Math.hypot(q.x - p.x, q.z - p.z), sec = R.sections.find((o) => s >= o.from && s <= o.to);
      if (d < 500 || d > 1700 || !sec || sec.level > 2 || C.gap(s) || ['ford', 'bridge', 'lake', 'swamp'].includes(sec.kind) || R.roadAt(s).need || G.plain(p, q).needs.length) continue;
      if (R.places.some((o) => Math.hypot(o.x - q.x, o.z - q.z) < o.r + 120)) continue;
      const f = C.fix(q.x, q.z), side = Math.random() < 0.5 ? 1 : -1, l = (f?.hw ?? 3) + 3, x = q.x + Math.cos(q.heading) * l * side, z = q.z - Math.sin(q.heading) * l * side, g = w.sampleGround(x, z);
      if (Math.abs(g.height - q.y) > 1.6 || g.waterDepth > 0) continue;
      const near = R.places.filter((o) => w.spawns[o.id]).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z)).find((o) => !G.plain({ x, z }, o).needs.length);
      if (!near) continue;
      const a = Math.random() * 6.283, off = 90 + Math.random() * 130, t = w.spawns[near.id];
      this.send({ a: 'lost', x: r2(x), z: r2(z), cx: r2(x + Math.cos(a) * off), cz: r2(z + Math.sin(a) * off), tx: r2(t.x), tz: r2(t.z), who: Math.floor(Math.random() * LOST.length), to: near.name.slice(0, 30) });
      return;
    }
  }
  /** For tests and for the first evening: begins one of them now */
  start(k: Kind): void { if (k === 'lost') this.stray(); else this.plot(k); }

  private watch(dt: number, p: VehiclePhysics): void {
    const J = this.jobs, on = J.phase === 'haul' && J.active?.kind === 'haul', T = this.trap;
    if (on && !this.hauling && J.region && !this.ev && this.d.free() && J.firstCarrier && Math.random() < ODDS) this.plot();
    this.hauling = on;
    if (T) {
      const d = Math.hypot(T.x - p.position.x, T.z - p.position.z), to = (T.x - p.position.x) * p.velocity.x + (T.z - p.position.z) * p.velocity.z;
      if (!on || performance.now() > T.until || this.ev || !this.d.free()) this.trap = null;
      else if (d < FAR && d > NEAR && to > 0) { this.trap = null; this.send({ a: 'rock', x: r2(T.x), z: r2(T.z), h: Math.round(T.h * 1000) / 1000, hw: r2(Math.min(4.5, Math.max(1.6, T.hw))), side: T.side }); }
    }
    // Nobody has anything to do: now and then a voice on the radio
    this.roam = J.idle && !this.ev && J.region && this.d.free() && this.d.leads() && p.velocity.lengthSq() > 4 ? this.roam + dt : J.idle ? this.roam : 0;
    if (this.roam > ROAM_S) { this.roam = 0; if (Math.random() < LOST_ODDS) this.stray(); }
  }

  // ---- Somebody lost ----
  /** How clear the voice is here: near and without a mountain between */
  private signal(e: LostEvent, p: THREE.Vector3): number {
    const w = this.world!, d = Math.hypot(e.x - p.x, e.z - p.z), y = this.lost!.by.root.position.y;
    let wall = 0;
    for (let i = 1; i < 9; i++) { const t = i / 9; wall = Math.max(wall, w.sampleGround(p.x + (e.x - p.x) * t, p.z + (e.z - p.z) * t).height - (p.y + (y - p.y) * t + 3)); }
    return Math.max(0.04, Math.min(1, 1.08 - d / 1100) * (1 - 0.45 * Math.min(1, Math.max(0, wall) / 40)));
  }
  /** Words get lost where the signal is weak */
  private torn(text: string, q: number, seed: number): string { return q > 0.8 ? text : text.split(' ').map((o, i) => (((Math.imul(i + 1, 2654435761) ^ (seed * 97)) >>> 0) % 100 < (0.8 - q) * 95 ? '…' : o)).join(' ').replace(/(… ?)+/g, '… '); }
  private speak(e: LostEvent, key: string, text: string, q: number): void {
    const L = this.lost!;
    this.parts[3].textContent = `"${this.torn(text, q, L.said)}"`;
    L.said++;
    L.talking = performance.now() + 5200;
    L.next = performance.now() + 15000;
    void this.d.voice(`lost-${LOST[e.who].key}-${key}`, q).then((s) => { if (s > 0 && this.lost === L) { L.talking = performance.now() + s * 1000 + 1200; L.next = L.talking + 9000; } });
  }
  /** What there is to see around the lost one */
  private view(e: LostEvent): 'su' | 'kar' | 'orman' | 'acik' {
    const w = this.world!, f = this.course!.waterAt(e.x, e.z), g = w.sampleGround(e.x, e.z);
    if (f && f.d < f.w + 22) return 'su';
    if (g.surface === 'snow') return 'kar';
    return w.winchAnchors.filter((a) => a.kind === 'tree' && Math.hypot(a.position.x - e.x, a.position.z - e.z) < 30).length > 5 || this.jobs.region?.sections.find((o) => { const q = this.course!.fix(e.x, e.z); return q && q.s >= o.from && q.s <= o.to; })?.kind === 'pine' ? 'orman' : 'acik';
  }
  /** The own horn: whoever is close enough answers */
  horn(p: THREE.Vector3): void {
    const e = this.ev, L = this.lost;
    if (e?.k !== 'lost' || !L || e.by) return;
    const d = Math.hypot(e.x - p.x, e.z - p.z);
    if (d > HEARD || performance.now() - L.honks < 7000) return;
    L.honks = performance.now();
    const a = Math.atan2(p.x - e.x, p.z - e.z), side = ['kuzeyden', 'kuzeydoğudan', 'doğudan', 'güneydoğudan', 'güneyden', 'güneybatıdan', 'batıdan', 'kuzeybatıdan'][((Math.round((Math.PI - a) / (Math.PI / 4)) % 8) + 8) % 8];
    this.speak(e, 'horn', LOST[e.who].horn, 0.9);
    this.d.alert(`📣 Kornanı duydu! Ses ona ${side} geliyor`, 'success', 4500);
  }
  private picked(e: LostEvent, was: string | null): void {
    const L = this.lost!, o = LOST[e.who], w = this.world!;
    L.by.root.position.set(e.x, w.sampleGround(e.x, e.z).height, e.z);
    if (e.by) {
      this.d.sound('good');
      this.speak(e, 'found', o.found, 1);
      this.d.alert(e.by === this.me ? `🙌 ${o.at} araçta! Onu buraya götür: ${e.to}` : `🙌 ${this.d.nameOf(e.by)}, ${o.at} adlı kaybı buldu!`, 'success', 5000);
    } else if (was) this.d.alert(`${o.at} yeniden yol kenarında bekliyor`, 'warn', 4000);
  }
  private thanks(by: string, n: number): void {
    const e = this.ev;
    if (e?.k !== 'lost') return;
    const o = LOST[e.who], sum = 900 + 80 * Math.min(5, n);
    void this.d.voice(`lost-${o.key}-home`, 1);
    this.d.earn(sum);
    this.d.sound('good');
    this.d.alert(`🏠 ${o.at} evine döndü. ${by === this.me ? '' : `Sağ olsun ${this.d.nameOf(by)}! `}Herkese +${sum} ₺`, 'success', 5500);
    window.setTimeout(() => this.told('home', ''), 5000);
  }

  private seek(dt: number, p: VehiclePhysics, e: LostEvent, heading: number): [string, string, string, string, number] {
    const L = this.lost!, o = LOST[e.who], pos = p.position, still = p.velocity.lengthSq() < 0.4, now = performance.now();
    const text = (s: string): string => (now < L.talking ? this.parts[3].textContent ?? s : s);
    if (e.by) {
      L.by.root.visible = false;
      if (e.by !== this.me) return ['📡', '', `🙌 ${o.at} bulundu`, text(`${this.d.nameOf(e.by)} onu eve götürüyor: ${e.to}`), 0];
      const d = Math.hypot(e.tx - pos.x, e.tz - pos.z);
      this.hold = d < HOME && still ? this.hold + dt : 0;
      if (this.hold > 2.5) { this.hold = -4; this.send({ a: 'home' }); }
      if (!this.jobs.active) this.jobs.guide.update(pos, heading, { x: e.tx, z: e.tz }, e.to);
      return [arrowTo({ x: e.tx, z: e.tz }, pos.x, pos.z, heading), farText(d), `🚶 ${o.at} araçta: eve götür`, text(d < HOME ? 'Dur, iniyor…' : e.to), Math.max(0, this.hold) / 2.5];
    }
    const d = Math.hypot(e.x - pos.x, e.z - pos.z), q = this.signal(e, pos);
    L.by.root.visible = d < SEEN + 90;
    if (L.by.root.visible) { L.look.set(pos.x, pos.y + 0.8, pos.z); L.by.lookAt = L.look; L.by.mood = d < SEEN ? 'talk' : 'idle'; L.by.update(dt); L.by.root.rotation.y = Math.atan2(pos.x - e.x, pos.z - e.z); }
    if (now > L.next && !this.d.busy()) { const v = this.view(e), all: Array<[string, string]> = [['call', o.call], [v, o.view[v]], ['talk0', o.talk[0]], [v, o.view[v]], ['talk1', o.talk[1]]], [k, t] = all[L.said % all.length]; this.speak(e, k, t, q); }
    this.hold = d < PICK && still ? this.hold + dt : 0;
    if (this.hold > 2) { this.hold = -4; this.send({ a: 'found' }); }
    const bars = Math.max(1, Math.min(5, Math.ceil(q * 5)));
    return ['📡', '▮'.repeat(bars) + '▯'.repeat(5 - bars), d < SEEN ? `🚶 ${o.at} burada!` : `Kayıp aranıyor: ${o.at}`, d < PICK && still ? 'Biniyor…' : d < SEEN ? 'Yanına git ve dur' : text(q > 0.8 ? 'Çok yakınsın: kornaya bas' : 'Ses netleşiyorsa doğru yoldasın. Kornaya bas'), d < PICK ? Math.max(0, this.hold) / 2 : q];
  }

  update(dt: number, p: VehiclePhysics, heading: number, driving: boolean): void {
    if (dt > 0 && driving) this.watch(dt, p);
    const e = this.ev;
    if (!e) return;
    const pos = p.position, near = Math.hypot(e.x - pos.x, e.z - pos.z), now = performance.now(), others = this.d.others();
    let say: [string, string, string, string, number] | null = null;
    if (this.rock) {
      const R = this.rock;
      if (dt > 0 && R.e.off === 0) {
        const at: Spot[] = [];
        for (const o of [{ position: pos as Spot, quaternion: p.quaternion }, ...others]) { this.v.set(0, 0, 1).applyQuaternion(o.quaternion); for (const k of [-1.7, 0, 1.7]) at.push({ x: o.position.x + this.v.x * k, z: o.position.z + this.v.z * k }); }
        const m = R.pull(dt, p, at);
        if (m) { this.dx += m.dx; this.dz += m.dz; if (m.blocked && now > this.hintAt) { this.hintAt = now + 6000; this.d.alert('🪨 Kaya araca dayandı: halatı sal, yolun kenarına geç, çapraz çek', 'warn', 4500); } }
        if (now - this.sentAt > 140 && Math.hypot(this.dx, this.dz) > 0.01) { this.send({ a: 'pull', id: R.e.id, dx: r2(this.dx), dz: r2(this.dz) }); this.dx = this.dz = 0; this.sentAt = now; }
      }
      R.update(dt);
      if (!R.e.off && near < 260) say = ['🪨', farText(near), R.done > 0.05 ? `Kaya kenara çekiliyor: %${Math.round(R.done * 100)}` : 'Yolda kaya var', this.pulling ? 'Yolun kenarından çapraz çek, kendiliğinden yuvarlanır' : near < 40 ? '10 metre geride, yolun kenarında dur. Halatı kayaya bağla (V)' : 'Yavaşla, yol kapalı', R.done];
    } else if (this.flood) {
      const F = this.flood, t = this.now(), left = F.left(t), calm = F.calm(t);
      F.update(t);
      if (F.deep && !this.warned && near < 200) { this.warned = true; this.d.alert('🌊 Geçit su altında! Bekle, başka yol bul ya da karşıdaki arkadaşın halatla çeksin', 'danger', 6000); }
      if (near < 1600 || left > 0) say = left > 0 ? ['🌊', farText(near), `Dere ${clock(left)} sonra yükselecek`, 'Geçitten önce geç: herkes bu yakada kalmasın', 0] : F.deep ? ['🌊', farText(near), `Geçit su altında: ${clock(calm)}`, 'Bekle, başka yoldan git ya da karşıdan halat al', F.share] : calm > 60 ? ['🌊', farText(near), 'Dere yükseliyor!', 'Hemen geç ya da kıyıda kal', F.share] : null;
    } else if (this.ice) {
      const I = this.ice;
      if (dt > 0 && driving) I.press(dt, p, this.jobs.hauling ? 900 : 0, others.map((o) => o.position), (m) => this.send(m));
      const u = I.under;
      if (u > 0.68 && now > this.hintAt) { this.hintAt = now + 5000; this.d.sound('crack'); this.d.alert('🧊 Buz çatlıyor! Durma, çatlaktan uzaklaş', 'danger', 2600); }
      if (near < 420) say = ['🧊', '', u > 0.68 ? 'BUZ KIRILIYOR!' : 'İnce buz', u > 0.35 ? 'Durma! Çatlak izlerinin dışından git' : 'Hızını koru, araçlar arasında aralık bırak', u];
    } else if (this.lost && e.k === 'lost') say = this.seek(dt, p, e, heading);
    if (now - this.uiAt < 160 && say) return;
    this.uiAt = now;
    this.chip.classList.toggle('hidden', !say || !driving);
    if (say) { const [a, b, c, d, bar] = say; this.parts[0].textContent = a; this.parts[1].textContent = b; this.parts[2].textContent = c; if (this.parts[3].textContent !== d) this.parts[3].textContent = d; this.parts[4].style.width = `${Math.min(1, Math.max(0, bar)) * 100}%`; }
  }
}
