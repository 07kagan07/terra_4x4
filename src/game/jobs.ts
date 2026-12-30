import * as THREE from 'three';
import type { VehiclePhysics } from '../physics/vehiclePhysics';
import type { VehicleId } from '../vehicles/specs';
import type { TrailCourse } from '../world/trailCourse';
import type { GameWorld } from '../world/worldTypes';
import { CARGO, HEAVY, HUGE, MEDIC, ROOF_KG, isHeavy, isHuge, onRoof, bedOf, cargoKind, cargoMesh, type CargoKind } from './cargo';
import type { Career } from './career';
import { JobGuide } from './jobGuide';
import { Trailer } from './trailer';
import { trailerKind, TRAILERS, type TrailerId } from './vans';
import { partName } from './upgrades';
import { Wreck } from './wreck';
import { projectDone, type Built, type Need, type Project, type RegionNet } from '../world/regionNet';
import { hardnessOf } from './hardness';
import { SOIL_TUNE } from '../physics/terramechanics';
import { isOpen, repairsDue, shareOut } from './needs';
import { ahead, loadBuilt, mergeBuilt, saveBuilt } from './regionSave';
import type { RoomJob, RoomWork } from '../net/multiplayerTypes';
import type { WreckNetState } from '../net/remoteWreck';

export interface Job {
  id: string;
  kind: 'haul' | 'rescue';
  /** One load from each of so many people: as many as are on the map; 0 = any number */
  crew: number;
  cargo: CargoKind | null;
  from: string;
  to: string;
  fromName: string;
  toName: string;
  km: number;
  level: number;
  pay: number;
  /** Pay before the share of a crew */
  base: number;
  kg: number;
  /** Parts of the truck without which it cannot be done */
  needs: string[];
  /** Counter of the repair these goods are for */
  aim?: string;
}
type Phase = 'go' | 'load' | 'haul' | 'lost' | 'unload' | 'tow' | 'help';
interface Spot { x: number; z: number }
export interface JobDeps {
  alert: (msg: string, level: 'warn' | 'danger' | 'success', ms: number) => void;
  sound: (kind: 'load' | 'drop' | 'paid') => void;
  /** Null when playing alone */
  team: () => { id: string; connected: boolean; host: boolean } | null;
  send: (msg: Record<string, unknown>) => void;
  nameOf: (id: string) => string;
  where: (id: string) => Spot | null;
  wreckOf: (id: string) => WreckNetState | null;
  changed: () => void;
  /** Something was rebuilt: the ground has to be laid anew */
  rebuilt: () => void;
  /** Trucks of the others, wrecks included */
  others: () => ReadonlyArray<{ position: Spot }>;
}
const crewPay = (base: number, crew: number): number => Math.round((base * (crew > 1 ? 1.1 + 0.15 * crew : 1)) / 10) * 10;
/** What a haul of so many metres with so much on board is worth */
const haulPay = (km: number, level: number, kg: number, fragile: number): number => 60 + km * (45 + 33 * level) * (0.8 + kg / 1200) * (1 + fragile * 0.15);
/** The little one pulls less, on snow least of all */
const towCap = (v: string, snow: boolean): number => (v !== 'jimny' ? 5000 : snow ? 450 : 900);
/** `h0-12` is the thirteenth job of slot h0 */
const slotOf = (id: string): string => id.slice(0, id.indexOf('-'));
const genOf = (id: string): number => Number(id.slice(id.indexOf('-') + 1));
const REACH = 9;
const ARROWS = ['↑', '↖', '←', '↙', '↓', '↘', '→', '↗'];
export const arrowTo = (t: Spot, x: number, z: number, heading: number): string => ARROWS[((Math.round((Math.atan2(t.x - x, t.z - z) - heading) / (Math.PI / 4)) % 8) + 8) % 8];
export const farText = (d: number): string => (d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`);

function rng(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 3432918353), (h = (h << 13) | (h >>> 19));
  return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}

/** Work on the current map: fetch goods, carry them, get paid. In a room people work on jobs together, and the server keeps them. */
export class Jobs {
  active: Job | null = null;
  phase: Phase = 'go';
  /** 1 = the goods are as new */
  health = 1;
  list: Job[] = [];
  /** Jobs paid so far */
  finished = 0;
  /** The stranded truck of a rescue job */
  wreck: Wreck | null = null;
  /** Behind the truck while a heavy load is under way */
  /** Hangs on the truck, with goods or empty */
  trailer: Trailer | null = null;
  /** The goods ride on the trailer */
  hauling = false;
  /** A friend's truck stands on the trailer */
  rider = false;
  /** A truck that is only lent has no hook */
  lent = false;
  /** Gates this player has been warned of on the way there */
  private readonly warned = new Set<number>();
  private gateAt = 0;
  /** How often each slot of the list has been worked off */
  private gens: Record<string, number> = {};
  private day = new Date().toISOString().slice(0, 10);
  /** The jobs of the room, null when alone, and the one this player works on */
  private work: RoomWork | null = null;
  private mine: RoomJob | null = null;
  /** Asked the room for a load; waits for the answer */
  private asked = false;
  /** Until then an older message may not know yet what was just sent (ms) */
  private grace = 0;
  private sentAt = 0;
  /** Where the stranded truck was last, also when another game moves it */
  private seen: WreckNetState | null = null;
  private timer = 0;
  private spill = 0;
  private world: GameWorld | null = null;
  private course: TrailCourse | null = null;
  /** The course is a region with things to rebuild */
  region: RegionNet | null = null;
  /** Loads brought to each repair of this map */
  built: Built = {};
  private readonly marker = new THREE.Group();
  private pile: THREE.Mesh | null = null;
  private dropped: THREE.Mesh | null = null;
  private uiAt = 0;
  /** What this truck really carries of the load on offer */
  private kg = 0;
  readonly guide: JobGuide;
  /** Shares of the way with a load on which a friend was near (convoy) */
  private hauled = 0;
  private escorted = 0;
  private hard = -1;
  /** Used by the emergency call, which shares the map, the guide and the truck */
  truck: VehiclePhysics | null = null;
  get ground(): GameWorld | null { return this.world; }
  get way(): TrailCourse | null { return this.course; }
  /** Nobody in the room is at work */
  get idle(): boolean { return !this.active && !this.work?.jobs.length; }
  private readonly chip = document.createElement('div');
  private readonly hand = document.createElement('button');
  private readonly parts: HTMLElement[];
  private readonly up = new THREE.Vector3();

  constructor(private readonly scene: THREE.Scene, host: HTMLElement, private readonly career: Career, private readonly d: JobDeps) {
    this.chip.className = 'job-chip hidden';
    this.chip.innerHTML = '<div class="jc-way"><em></em><small></small></div><div class="jc-text"><b></b><span></span></div><i></i>';
    this.parts = ['.jc-way', 'b', 'span', 'i'].map((q) => this.chip.querySelector<HTMLElement>(q)!);
    host.appendChild(this.chip);
    this.hand.type = 'button';
    this.hand.className = 'dt-btn hand-over';
    this.hand.hidden = true;
    this.hand.addEventListener('click', () => { this.hand.blur(); if (this.heir && !this.handAt) { this.handAt = 0.01; this.d.sound('load'); } });
    host.appendChild(this.hand);
    this.guide = new JobGuide(host.parentElement!);
    const glow = new THREE.MeshBasicMaterial({ color: 0xffb02e, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const beam = new THREE.MeshBasicMaterial({ color: 0xffb02e, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });
    this.marker.add(new THREE.Mesh(new THREE.RingGeometry(2.7, 3.0, 48).rotateX(-Math.PI / 2), glow), new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.9, 26, 20, 1, true).translate(0, 13, 0), beam));
    this.marker.visible = false;
    this.marker.traverse((o) => { o.renderOrder = 6; });
    scene.add(this.marker);
  }

  /** How hard the region is; called all the time, does something only when it has changed */
  setHardness(n: number): void {
    const H = hardnessOf(n);
    SOIL_TUNE.hurry = this.region ? H.hurry : 0.5;
    if (this.region) this.region.hard = H.mire;
    if (n === this.hard) return;
    this.hard = n;
    if (this.region) this.offer();
  }
  private get heavy(): boolean { return this.active?.id[0] === 't'; }
  private get convoy(): boolean { return this.active?.id[0] === 'k'; }
  /** The cooler of the medicine needs all the current: the friends pull instead */
  get winchBusy(): boolean { return this.convoy && this.phase === 'haul' && (this.mine?.members.length ?? 1) > 1; }

  get target(): Spot | null {
    if (!this.active || !this.world) return null;
    if (this.solo && this.phase === 'help' && this.mine?.carry[0]) return this.d.where(this.mine.carry[0]) ?? this.world.spawns[this.active.to];
    const late = this.straggler;
    if (late) return this.d.where(late);
    if (this.phase === 'lost' && this.dropped) return this.dropped.position;
    if (this.phase === 'go' && this.wreck) return this.wreck.physics.position;
    if (this.active.kind === 'rescue' && !this.wreck && this.seen) return { x: this.seen[1], z: this.seen[3] };
    return this.world.spawns[this.phase === 'go' || this.phase === 'load' ? this.active.from : this.active.to] ?? null;
  }
  /** Metres around the ring: several trucks do not stand on one spot, least of all on a narrow track */
  private get reach(): number { return REACH + 3 * Math.min(3, (this.mine?.need ?? 1) - 1); }
  /** Metres still to go along the ways */
  get wayLeft(): number { const t = this.target, p = this.truck?.position; return t && p ? this.guide.distance(p, t) : 0; }
  /** Nobody else of the crew has something on board already */
  get firstCarrier(): boolean { return (this.mine?.carry.length ?? 1) <= 1; }
  get goesToSnow(): boolean { return this.active !== null && this.snowy(this.active.from, this.active.to); }
  /** Whom to go back for: the carrier who is furthest behind, once one's own load is delivered */
  private get straggler(): string | null {
    const W = this.mine;
    if (this.phase !== 'help' || this.solo || !W?.done || !W.carry.length || !this.world || !this.active) return null;
    const g = this.world.spawns[this.active.to], far = (id: string): number => { const o = this.d.where(id); return o ? Math.hypot(o.x - g.x, o.z - g.z) : -1; };
    const who = W.carry.reduce((a, b) => (far(b) > far(a) ? b : a));
    return far(who) > 120 ? who : null;
  }
  /** A friend of the crew without a load who stands right behind, and could take this one over */
  private heir: string | null = null;
  private handAt = 0;
  private met = 0;
  /** While something else is shown, nothing of this may stand in the picture */
  show(on: boolean): void { for (const o of [this.pile, this.dropped]) if (o) o.visible = on; if (this.trailer) this.trailer.root.visible = on; if (this.wreck) this.wreck.root.visible = on; if (!on) this.marker.visible = false; else if (this.active) this.place(); }
  /** What lies in the bed right now */
  get cargoOnBoard(): CargoKind | null { return this.active?.cargo && !this.hauling && (this.phase === 'haul' || this.phase === 'unload') ? this.active.cargo : null; }

  setWorld(world: GameWorld, course: TrailCourse | null, p: VehiclePhysics): void {
    this.truck = p;
    if (this.world === world) return;
    if (this.active) this.end(p);
    this.unhitch();
    this.world = world;
    this.course = course;
    this.region = course?.net ?? null;
    this.built = this.region ? loadBuilt(world.mapId) : {};
    if (this.region?.apply(this.built)) this.d.rebuilt();
    this.guide.setWorld(world, course !== null);
    this.costs.clear();
    this.offer();
    if (this.work) this.sync(this.work, p);
  }

  /** The same work for everybody in the room on the same day. Every slot has its own dice, so jobs do not disturb each other. */
  private offer(): void {
    if (!this.world) return;
    const crowd = this.work?.drivers ?? 1, slots = ['h0', 'h1', 'h2', 'r0'];
    if (this.region) slots.splice(2, 1, ...(this.region.plan ? repairsDue(this.region, this.built, crowd) : this.wanted()).map((n) => n.slot));
    if (this.region?.plan) slots.unshift('h2');
    // At least one job for each player, and in company two that need all of them
    for (let i = 3; i < Math.min(8, crowd); i++) slots.push(`h${i}`);
    if (crowd > 1) slots.push('d0', 'd1');
    // One pulls and one carries: these cannot be done without each other
    if (crowd > 1 && this.region) slots.push('t0', 'k0');
    // Heavy goods for whoever has a trailer, and the summit for whoever gets up there
    if (!this.course || this.region) slots.push('g0', 'g1', 'g2');
    if (this.region) slots.push('z0');
    for (const o of this.work?.jobs ?? []) { const s = slotOf(o.id); if (!slots.includes(s) && s[0] !== 'b') slots.push(s); }
    // A repair changes ways and needs, so a region throws its jobs anew; only the one at hand stays
    const old = new Map([...(this.region ? [] : this.list), ...(this.active ? [this.active] : [])].map((o) => [o.id, o]));
    const get = (s: string, id: string, aim?: string): Job | null => { const o = old.get(id); if (o && s[0] === 'd') { o.crew = this.crewOf(id); o.pay = crewPay(o.base, o.crew); } return o && (aim === undefined || o.aim === aim) ? o : this.make(s, id, aim); };
    const plan = this.region?.plan, mine = this.active;
    // Alone the job at hand keeps its need, in a room the server knows what everybody works for
    const aims = plan ? shareOut(this.region!, this.built, this.day, slots, crowd, this.work?.jobs ?? (mine?.aim ? [{ id: mine.id, aim: mine.aim, need: 1 } as RoomJob] : []), (n) => this.costOf(n)) : {};
    this.list = slots.map((s) => {
      const id = `${s}-${(s[0] === 'b' ? this.built : this.gens)[s] ?? 0}`, there = this.work?.jobs.find((o) => o.id === id), aim = there?.aim ?? aims[s];
      return plan && s[0] !== 'b' && !aim ? null : get(s, id, aim);
    }).filter((o): o is Job => o !== null);
    // Work that others began while the count was lower goes on
    for (const o of this.work?.jobs ?? []) if (!this.list.some((j) => j.id === o.id)) { const j = get(slotOf(o.id), o.id, o.aim); if (j) this.list.push(j); }
    this.d.changed();
  }

  private readonly costs = new Map<string, number>();
  /** 0 for a short haul that every truck can do, about 1 for ten kilometres or one that asks for parts */
  private costOf(n: Need): number {
    let v = this.costs.get(n.slot);
    if (v === undefined) { const way = this.guide.plain(this.world!.spawns[n.from], this.world!.spawns[n.to]); this.costs.set(n.slot, v = way.m / 14000 + (way.needs.length ? 0.6 : 0)); }
    return v;
  }

  /** Everybody on the map belongs to the crew; a job under way knows its own number */
  private crewOf(id: string): number { return id[0] === 'd' ? this.work?.jobs.find((o) => o.id === id)?.crew ?? Math.max(2, this.work?.drivers ?? 2) : 0; }

  /** Repairs of the region that still need something */
  private wanted(): Need[] { return this.region ? this.region.projects.flatMap((p) => p.needs).filter((n) => (this.built[n.slot] ?? 0) < n.count) : []; }

  /** What the load of a job is good for, null on maps without repairs */
  why(j: Job): string | null {
    const p = this.projectOf(j), n = p?.needs.find((q) => q.slot === j.aim);
    if (!p || !n || !this.region?.plan) return null;
    return `${p.icon} ${p.name} (${Math.min(n.count, this.built[n.slot] ?? 0)}/${n.count}): ${p.gain}`;
  }
  /** The large map, where places grow */
  get grows(): boolean { return this.region?.plan !== undefined; }
  /** How many stages a place has reached */
  stageOf(place: string): number { return this.region?.plan?.stage(place, this.built) ?? 0; }
  /** Its turn has come */
  opened(p: Project): boolean { return !p.open || p.open(this.built); }
  /** Waits for something else first */
  waits(p: Project): boolean { return !isOpen(p, this.built) || !p.needs.some((n) => (this.built[n.slot] ?? 0) < n.count && (n.ready?.(this.built) ?? true)); }

  /** For the list and the page of the region: every repair with what has been brought */
  get projects(): Array<{ p: Project; done: boolean; needs: Array<{ icon: string; name: string; have: number; count: number }> }> {
    return this.region ? this.region.projects.map((p) => ({ p, done: projectDone(p, this.built), needs: p.needs.map((n) => { const c = cargoKind(n.cargo)!; return { icon: c.icon, name: c.name, have: Math.min(n.count, this.built[n.slot] ?? 0), count: n.count }; }) })) : [];
  }
  projectOf(j: Job): Project | null { return j.aim && this.region ? this.region.projects.find((p) => p.needs.some((n) => n.slot === j.aim)) ?? null : null; }

  /** Work in a region leads in every direction, and most of it helps to rebuild something. */
  private makeThere(slot: string, id: string, aim?: string): Job | null {
    const R = this.region!, w = this.world!, r = rng(`${w.mapId}-${this.day}-${id}`), crew = this.crewOf(id), S = R.sections;
    const goal = R.plan && aim !== undefined ? R.projects.flatMap((p) => p.needs).find((n) => n.slot === aim) ?? null : null, end = goal ? w.spawns[goal.to] : null;
    // On the large map the truck was on its way to somebody who waits for its load
    const close = <T extends { x: number; z: number }>(l: T[]): T[] => (end ? [...l].sort((p, q) => Math.hypot(p.x - end.x, p.z - end.z) - Math.hypot(q.x - end.x, q.z - end.z)).slice(0, 6) : l);
    if (slot[0] === 'r' && end) {
      const hard = close(S.filter((q) => q.level >= 3 && q.kind !== 'ford' && !R.roadAt((q.from + q.to) / 2).need).map((q) => ({ q, ...R.pointAt((q.from + q.to) / 2) }))), h = hard[Math.floor(r() * hard.length)];
      if (!h) return null;
      const km = this.guide.plain(h, end).m / 1000;
      return { id, crew, kind: 'rescue', cargo: null, from: h.q.id, to: end.id, fromName: h.q.name, toName: end.nameTr, km, level: h.q.level, kg: 0, base: 0, needs: [], pay: Math.round((200 + km * 450 + h.q.level * 50) * hardnessOf(this.hard).pay / 10) * 10, aim };
    }
    if (slot[0] === 'r') {
      const hard = S.filter((q) => q.level >= 3 && q.kind !== 'ford' && !R.roadAt((q.from + q.to) / 2).need), q = hard[Math.floor(r() * hard.length)], way = R.roadAt((q.from + q.to) / 2), mid = R.pointAt((q.from + q.to) / 2);
      const ends = [way.a, way.b].map((e) => w.spawns[e]), to = this.guide.plain(mid, ends[0]).m < this.guide.plain(mid, ends[1]).m ? ends[0] : ends[1], km = this.guide.plain(mid, to).m / 1000;
      return { id, crew, kind: 'rescue', cargo: null, from: q.id, to: to.id, fromName: q.name, toName: to.nameTr, km, level: q.level, kg: 0, base: 0, needs: [], pay: Math.round((200 + km * 450 + q.level * 50) * hardnessOf(this.hard).pay / 10) * 10 };
    }
    const H = hardnessOf(this.hard);
    if (slot[0] === 't') {
      if (!R.mires.length) return null;
      for (let i = 0; i < 3; i++) r();
      const near = close(R.mires), m = near[Math.floor(r() * near.length)], i = R.mires.indexOf(m), way = R.roadAt(m.s);
      const ends = [way.a, way.b].map((e) => w.spawns[e]), to = end ?? (this.guide.plain(m, ends[0]).m < this.guide.plain(m, ends[1]).m ? ends[0] : ends[1]), km = this.guide.plain(m, to).m / 1000, q = R.sections.find((o) => m.s >= o.from && m.s <= o.to);
      return { id, crew, kind: 'rescue', cargo: null, from: `mire-${i}`, to: to.id, fromName: q?.name ?? 'Batak', toName: to.nameTr, km, level: 3, kg: 0, base: 0, needs: [], pay: Math.round((500 + km * 550) * H.pay / 10) * 10, aim };
    }
    // The first throws of neighbouring slots are alike
    for (let i = 0; i < 4; i++) r();
    const PLACES = R.places.filter((p) => !p.peak), top = R.places.find((p) => p.peak), all = R.projects.flatMap((p) => p.needs), rest = (n: Need): number => n.count - (this.built[n.slot] ?? 0), most = Math.max(0, ...this.wanted().map(rest)), left = this.wanted().filter((n) => rest(n) >= Math.min(crew, most));
    let need = slot[0] === 'b' ? all.find((n) => n.slot === slot) : aim !== undefined ? all.find((n) => n.slot === aim) : crew && left.length ? left[Math.floor(r() * left.length)] : undefined;
    let a = need?.from ?? '', b = need?.to ?? '';
    if (!need) {
      const n = PLACES.length, i = Math.floor(r() * n), k = (i + 1 + Math.floor(r() * (n - 1))) % n;
      a = PLACES[i].id;
      b = PLACES[k].id;
      if (slot[0] === 'z') { if (!top) return null; b = top.id; }
    }
    if (slot[0] === 'g' && !goal) return this.haulHeavy(slot, id, r, PLACES.map((p) => w.spawns[p.id]), H.pay);
    const from = w.spawns[a], to = w.spawns[b], cargo = need ? cargoKind(need.cargo)! : slot[0] === 'k' ? MEDIC : CARGO[(Math.max(0, 'hdq'.indexOf(slot[0])) * 3 + Number(slot.slice(1)) + genOf(id)) % CARGO.length];
    const way = this.guide.plain(from, to), km = way.m / 1000, level = way.level, big = isHeavy(cargo.id), kg = big ? this.lot(cargo, a, b) : level >= 3 ? Math.min(H.kg, cargo.kg) : cargo.kg;
    if (big) way.needs = ['trailer', ...(cargo.kg >= 1500 ? ['springs'] : []), ...way.needs];
    const base = haulPay(km, level, big ? cargo.kg : kg, cargo.fragile) * (slot[0] === 'k' || slot[0] === 'z' ? 1.5 : big ? 1.35 : need ? 1.2 : 1) * H.pay * (R.plan?.worth(a, this.built) ?? 1), pay = crewPay(base, crew);
    return { id, crew, kind: 'haul', cargo, from: a, to: b, fromName: from.nameTr, toName: to.nameTr, km, level, pay, base, kg, needs: way.needs, aim: need?.slot };
  }

  /** A trip through deep snow */
  private snowy(from: string, to: string): boolean { return this.world?.mapId === 'buzul_bolgesi' || (this.region?.plan !== undefined && (from.startsWith('b_') || to.startsWith('b_'))); }
  /** On snow the same lot would never get up the hills */
  private lot(c: CargoKind, from: string, to: string): number { return Math.round((c.kg * (this.snowy(from, to) ? (isHuge(c.id) ? 0.32 : 0.6) : 1)) / 10) * 10; }

  /** The trailer on the hook. The one-way courses are too narrow for it, there it stays in the depot */
  get towing(): TrailerId | null { return this.lent || !this.world || (this.course && !this.region) ? null : this.career.hitched; }

  /** Once per frame: the right trailer behind the truck, and an empty one back on its wheels */
  tend(p: VehiclePhysics): void {
    const want = this.towing;
    if (want !== (this.trailer?.kind.id ?? null)) {
      if (this.hauling || this.rider) return;
      this.unhitch();
      if (want) this.trailer = new Trailer(this.scene, p, this.world!, trailerKind(want)!);
    }
    const t = this.trailer;
    if (t?.fallen && !this.hauling && !this.rider) { t.place(); this.d.alert('🚛 Boş römork devrildi, yeniden düzeltildi', 'warn', 2600); }
  }

  /** What does not fit into a bed: a trailer full, over roads that a trailer can take */
  private haulHeavy(slot: string, id: string, r: () => number, spots: Array<GameWorld['spawns'][string]>, pay: number): Job | null {
    const big = slot[1] !== '0', cargo = slot[1] === '2' ? HUGE[genOf(id) % 3] : HEAVY[(big ? 3 : 0) + genOf(id) % 3];
    let best: { from: (typeof spots)[number]; to: (typeof spots)[number]; km: number; level: number } | null = null;
    for (let n = 0; n < 14; n++) {
      const a = Math.floor(r() * spots.length), b = (a + 1 + Math.floor(r() * (spots.length - 1))) % spots.length, way = this.guide.plain(spots[a], spots[b]), km = way.m / 1000;
      if (a === b || km < 0.6 || way.needs.length) continue;
      if (!best || way.level < best.level) best = { from: spots[a], to: spots[b], km, level: way.level };
      if (way.level <= 2) break;
    }
    if (!best) return null;
    const kg = this.lot(cargo, best.from.id, best.to.id);
    const base = haulPay(best.km, best.level, cargo.kg, cargo.fragile) * 1.35 * pay;
    return { id, crew: 0, kind: 'haul', cargo, from: best.from.id, to: best.to.id, fromName: best.from.nameTr, toName: best.to.nameTr, km: best.km, level: best.level, pay: crewPay(base, 0), base, kg, needs: big ? ['trailer', 'springs'] : ['trailer'] };
  }

  /** Names of what the truck at hand lacks for a job */
  lacks(j: Job): string[] {
    return j.needs.flatMap((q) => {
      if (q !== 'trailer') return this.guide.own(q) ? [] : [partName(q)];
      // The large machines need the low deck, whatever they weigh
      const big = isHuge(j.cargo?.id), fits = (id: TrailerId | null): boolean => id !== null && (big ? id === 'lowbed' : trailerKind(id)!.kg >= j.kg);
      if (this.rider) return ['Boş römork (önce arkadaşını indir)'];
      if (fits(this.towing)) return [];
      const mine = this.lent ? undefined : TRAILERS.find((t) => this.career.vans.has(t.id) && fits(t.id));
      return [mine ? `${mine.name} (depoda, dükkânda tak)` : big ? 'Alçak yatak römork' : `${j.kg.toLocaleString('tr')} kg taşıyan römork`];
    });
  }
  /** One load only, the others come along and help */
  private get solo(): boolean { return 'kgz'.includes(this.active?.id[0] ?? '-'); }

  /** Tells in time that a road ahead asks for a part */
  watchGates(x: number, z: number, vx: number, vz: number): void {
    const G = this.region?.gates, now = performance.now();
    if (!G || now - this.gateAt < 400) return;
    this.gateAt = now;
    G.forEach((g, i) => {
      const d = Math.hypot(g.x - x, g.z - z);
      if (d > 220) this.warned.delete(i);
      if (d > 85 || d < 18 || this.warned.has(i) || this.guide.own(g.need) || (g.x - x) * vx + (g.z - z) * vz < 0.4 * d) return;
      this.warned.add(i);
      const team = (this.work?.drivers ?? 1) > 1 ? ' Geçebilen bir arkadaşın seni vinçle çekebilir.' : '';
      this.d.alert(g.need === 'mudTires' ? `⛔ İleride kaygan rampa: çamur lastiği olmadan çıkılmaz.${team}` : `🌊 İleride derin geçit: şnorkel yoksa motor su alıp durur.${team}`, 'warn', 6000);
    });
  }

  /** Takes over what is known about the repairs, tells when something is finished, and hands on what the room does not know. */
  private learn(b: unknown, live: boolean): void {
    const R = this.region, w = this.world;
    if (!R || !w) return;
    const next = mergeBuilt(this.built, b);
    if (!ahead(next, this.built)) return;
    const before = this.built, ready = R.projects.filter((p) => projectDone(p, next) && !projectDone(p, before));
    this.built = next;
    saveBuilt(w.mapId, next);
    if (R.apply(next)) { this.costs.clear(); this.d.rebuilt(); }
    if (!ready.length) return;
    const prize = live ? ready.reduce((v, p) => v + (p.id !== 'gelisim' ? 1000 : p.place === 'kamp' ? 600 : 300), 0) : 0, all = R.projects.every((p) => p.place === 'ticaret' || projectDone(p, next));
    if (prize) this.career.earn(prize);
    this.d.sound('paid');
    // After the message about the pay
    window.setTimeout(() => this.d.alert(`${ready[0].icon} ${ready[0].done}${prize ? ` Ödül: +${prize.toLocaleString('tr')} ₺` : ''}${all ? (R.plan ? ' 🎉 Dört diyarın tamamı kuruldu!' : ' 🎉 Bölgenin tamamı onarıldı!') : ''}`, 'success', 8000), live ? 3500 : 0);
  }

  /** Something was done that is remembered on this map; the friends know it too */
  note(slot: string): void { this.learn({ [slot]: 1 }, false); if (this.d.team()) this.d.send({ a: 'bring', built: this.built }); }

  private make(slot: string, id: string, aim?: string): Job | null {
    if (this.region) return this.makeThere(slot, id, aim);
    const w = this.world!, spots = Object.values(w.spawns), r = rng(`${w.mapId}-${this.day}-${id}`), S = this.course?.sections, crew = this.crewOf(id);
    if (slot[0] === 'r') {
      if (!S) return null;
      // Somebody is stuck in one of the bad stretches and wants to get to the next station
      const hard = S.map((q, i) => i).filter((i) => i > 0 && i + 1 < S.length && S[i].level >= 3 && w.spawns[S[i].id] && w.spawns[S[i + 1].id]);
      if (!hard.length) return null;
      const i = hard[Math.floor(r() * hard.length)], from = w.spawns[S[i].id], to = w.spawns[S[i + 1].id], km = ((S[i].to - S[i].from) * 0.6) / 1000;
      return { id, crew, kind: 'rescue', cargo: null, from: from.id, to: to.id, fromName: from.nameTr, toName: to.nameTr, km, level: S[i].level, kg: 0, base: 0, needs: [], pay: Math.round((250 + km * 600 + S[i].level * 50) / 10) * 10 };
    }
    if (slot[0] === 'g') return this.haulHeavy(slot, id, r, spots, 1);
    for (let n = 0; n < 40; n++) {
      let a = Math.floor(r() * spots.length), b = Math.floor(r() * spots.length), km: number, level = 2;
      if (S) {
        // Along the way, never against the others
        const span = 2 + Math.floor(r() * 7);
        a = Math.floor(r() * Math.max(1, spots.length - span));
        b = Math.min(spots.length - 1, a + span);
        km = (S[b].from - S[a].from) / 1000;
        level = Math.max(...S.slice(a, b).map((q) => q.level));
      } else {
        if (a === b) continue;
        km = this.guide.distance(spots[a], spots[b]) / 1000;
        level = w.mapId === 'proving_ground' ? 3 : 1;
      }
      if (km < 0.12) continue;
      // Different goods in every slot
      const cargo = CARGO[('hdq'.indexOf(slot[0]) * 3 + Number(slot.slice(1)) + genOf(id)) % CARGO.length], from = spots[a], to = spots[b];
      // Half a load where the ground is bad: with more, the smallest engine does not get up the slippery climbs
      const kg = level >= 3 ? Math.min(300, cargo.kg) : cargo.kg;
      const base = haulPay(km, level, kg, cargo.fragile), pay = crewPay(base, crew);
      return { id, crew, kind: 'haul', cargo, from: from.id, to: to.id, fromName: from.nameTr, toName: to.nameTr, km, level, pay, base, kg, needs: [] };
    }
    return null;
  }

  take(id: string, p: VehiclePhysics): void {
    const j = this.list.find((o) => o.id === id);
    if (!j || !this.world || !this.state(j).can) return;
    if (this.work) { this.d.send({ a: 'take', id, day: this.day, aim: j.aim, most: this.most(j) }); return; }
    if (this.active) this.end(p);
    this.begin(j, p);
  }

  /** So many loads the place still waits for: nobody carries one too many */
  private most(j: Job): number | undefined { const n = this.region?.plan && j.aim ? this.projectOf(j)?.needs.find((q) => q.slot === j.aim) : null; return n ? Math.max(1, n.count - (this.built[n.slot] ?? 0)) : undefined; }

  /** For the list: who is on a job, and whether this player can take it or join in */
  state(j: Job): { text: string; can: boolean } {
    const T = this.team, e = this.work?.jobs.find((o) => o.id === j.id);
    if (this.active?.id === j.id) return { text: 'Senin işin', can: false };
    const lack = this.lacks(j), lock = `🔒 ${lack.join(' ve ')} gerekli`;
    if (!T) return lack.length ? { text: lock, can: false } : { text: '', can: true };
    if (e) return { text: `${e.members.map((q) => this.d.nameOf(q)).join(', ')} yapıyor • ${e.open <= 0 ? 'ekip dolu' : 'sen de katıl'}`, can: T.connected && e.open > 0 };
    return lack.length ? { text: lock, can: false } : { text: '', can: T.connected };
  }

  private get team(): ReturnType<JobDeps['team']> { return this.work ? this.d.team() : null; }

  /** For the list of jobs: who works on it */
  get teamNote(): string {
    const j = this.mine;
    if (!j) return '';
    return `${j.crew > 1 ? `${j.crew} kişilik ekip: ` : ''}${j.members.map((q) => this.d.nameOf(q)).join(', ')}${j.kind === 'haul' ? ` • teslim edilen yük ${j.done}/${j.need}` : ''}`;
  }

  private begin(j: Job, p: VehiclePhysics): void {
    this.active = j;
    this.seen = null;
    this.asked = false;
    this.phase = 'go';
    this.timer = 0;
    this.health = 1;
    this.hauled = this.escorted = 0;
    const T = this.team, M = this.mine, by = T && M!.by !== T.id ? `${this.d.nameOf(M!.by)} ile aynı iştesin` : 'İş alındı';
    if (this.heavy || this.convoy) {
      this.d.alert(this.heavy ? `⛓️ ${j.fromName}: araç batağa gömülmüş. Onu ancak iki araç birlikte çıkarır, ikiniz de halat bağlayın.`
        : `💉 Konvoy: biriniz aşı dolabını taşısın. Soğutucu vincin elektriğini kullanır, batarsa diğerleri çeker. Yakın kalırsanız daha çok kazanırsınız.`, 'success', 7000);
    } else if (j.kind === 'rescue') {
      if (!T) this.strand(p);
      this.d.alert(`🆘 ${j.fromName} bölümünde biri mahsur kaldı. ${T ? 'Biriniz' : 'Önüne geç,'} vinçle (V) ${T ? 'bağlasın' : 'bağla'} ve ${j.toName} noktasına kadar ${T ? 'çeksin, herkes kazanır' : 'çek'}.`, 'success', 5000);
    } else this.d.alert(`${by}: ${j.cargo?.name.toLocaleLowerCase('tr')}, ${j.fromName} → ${j.toName}. ${j.crew > 1 ? `${j.crew} kişilik: herkes kendi yükünü götürür.` : T && M!.need > 1 ? 'Herkes bir yük taşır, hepsi varınca herkes kazanır.' : 'Haritada sarı yolu izle.'}`, 'success', 4600);
    this.place();
    this.d.changed();
  }

  /** Puts the stranded truck on the map, where somebody else's game had it if there was one */
  private strand(p: VehiclePhysics): void {
    const j = this.active!, s = this.seen;
    if (s) {
      this.wreck = new Wreck(this.scene, this.world!, p, p.spec.id === 'jimny' ? 'jimny' : s[0] as VehicleId, s[1], s[3], Math.atan2(2 * (s[4] * s[6] + s[7] * s[5]), 1 - 2 * (s[4] ** 2 + s[5] ** 2)));
    } else if (j.from.startsWith('mire-')) {
      // Nose towards the way out
      const m = this.region!.mires[Number(j.from.slice(5))], to = this.world!.spawns[j.to], f = this.region!.pointAt(m.s + 20), b = this.region!.pointAt(m.s - 20);
      this.wreck = new Wreck(this.scene, this.world!, p, p.spec.id === 'jimny' ? 'jimny' : 'ranger', m.x, m.z, m.heading + (this.guide.distance(b, to) < this.guide.distance(f, to) ? Math.PI : 0));
    } else if (this.course) {
      const q = this.course.sections.find((o) => o.id === j.from)!, course = this.course, spots = [0.4, 0.25, 0.55, 0.7, 0.1].map((f) => course.pointAt(q.from + (q.to - q.from) * f, 0.5));
      // In a region it may have to be pulled back the way it came
      if (this.region) { const to = this.world!.spawns[j.to], a = course.pointAt(q.from), b = course.pointAt(q.to); if (this.guide.distance(a, to) < this.guide.distance(b, to)) for (const o of spots) o.heading += Math.PI; }
      // Somebody else may be busy with the same rescue
      const others = this.d.others(), at = spots.find((o) => others.every((c) => Math.hypot(c.position.x - o.x, c.position.z - o.z) > 8)) ?? spots[0];
      // The little one cannot pull two tons through sand
      const id = p.spec.id === 'jimny' ? 'jimny' : (['l200', 'amarok', 'ranger', 'hilux'] as const)[genOf(j.id) % 4];
      this.wreck = new Wreck(this.scene, this.world!, p, id, at.x, at.z, at.heading + 0.12);
    }
  }

  cancel(p: VehiclePhysics): void {
    if (!this.work) this.end(p);
    else this.d.send({ a: 'drop' });
  }

  /** What the room says about the job; null when this player is alone again */
  sync(w: RoomWork | null, p: VehiclePhysics, joined = false): void {
    const mine = this.active, carrying = this.phase === 'haul' || this.phase === 'lost';
    this.work = w;
    if (!w) {
      this.mine = null;
      // Alone: whatever this player has in hand goes on
      if (mine && (mine.crew || (mine.kind === 'rescue' ? !this.wreck : !carrying))) this.end(p);
      this.offer();
      return;
    }
    const T = this.d.team();
    if (!this.world || w.map !== this.world.mapId || !T) return;
    if (this.region) {
      this.learn(w.built, !joined);
      if (ahead(this.built, w.built ?? {})) this.d.send({ a: 'bring', built: this.built });
    }
    this.mine = w.jobs.find((o) => o.members.includes(T.id)) ?? null;
    if (joined && mine && !this.mine && w.gens[slotOf(mine.id)] === undefined && (w.day === this.day || !w.jobs.length)) {
      // Begun before the room was there, or before the server forgot it
      this.grace = performance.now() + 4000;
      this.d.send({ a: 'take', id: mine.id, day: this.day, aim: mine.aim, most: this.most(mine) });
      if (carrying) this.d.send({ a: 'load' });
      return;
    }
    if (w.day !== this.day) { if (mine) this.end(p); this.list = []; }
    this.day = w.day;
    this.gens = w.gens;
    const j = this.mine;
    if (!j) {
      if (this.active) { this.end(p); this.d.alert('İşten ayrıldın', 'warn', 2500); }
      this.offer();
      return;
    }
    this.offer();
    if (this.active?.id !== j.id) {
      const next = this.list.find((o) => o.id === j.id);
      if (this.active) this.end(p);
      if (!next) return;
      this.begin(next, p);
    }
    if (j.kind === 'haul') {
      const on = j.carry.includes(T.id), has = this.phase === 'haul' || this.phase === 'lost';
      if (on && !has && this.asked) { this.load(p); this.tellLoaded(); }
      else if (!on && has) {
        if (joined) { this.d.send({ a: 'load' }); this.grace = performance.now() + 4000; }
        else if (performance.now() > this.grace) this.empty(p);
      }
      if (this.phase === 'go' || this.phase === 'help') {
        const free = j.need - j.done - j.carry.length > 0 && !(j.crew && j.gave.includes(T.id)) && !(this.active && this.lacks(this.active).length) ? 'go' : 'help';
        if (free === 'help') this.asked = false;
        if (free !== this.phase) { this.phase = free; this.timer = 0; this.place(); }
      }
    } else {
      if (j.owner === T.id && !this.wreck) { this.phase = 'go'; this.strand(p); this.place(); }
      else if (j.owner !== T.id) {
        this.wreck?.dispose();
        this.wreck = null;
        this.phase = j.tow ? 'tow' : 'go';
      }
    }
    this.d.changed();
  }

  /** The goods are off the truck, but the job goes on */
  private empty(p: VehiclePhysics): void {
    p.setLoad(0);
    this.unload();
    if (this.dropped) this.scene.remove(this.dropped);
    this.dropped = null;
    this.phase = 'go';
    this.timer = 0;
    this.health = 1;
    this.asked = false;
    this.place();
  }

  private end(p: VehiclePhysics): void {
    this.active = null;
    this.asked = false;
    p.setLoad(0);
    this.unload();
    this.clear();
    this.d.changed();
  }

  private unhitch(): void { this.trailer?.dispose(); this.trailer = null; this.hauling = false; }
  /** The trailer stays on the hook */
  private unload(): void { if (this.hauling) this.trailer?.fill(null); this.hauling = false; }

  private clear(): void {
    this.hand.hidden = true;
    this.marker.visible = false;
    for (const m of [this.pile, this.dropped]) if (m) this.scene.remove(m);
    this.pile = this.dropped = null;
    this.wreck?.dispose();
    this.wreck = null;
    this.chip.classList.add('hidden');
    this.guide.hide();
  }

  /** Ring at the target; the goods wait beside it until they are loaded. */
  private place(): void {
    const t = this.target, w = this.world;
    if (!t || !w || !this.active) return;
    this.marker.position.set(t.x, w.sampleGround(t.x, t.z).height + 0.12, t.z);
    this.marker.visible = true;
    if (this.pile) this.scene.remove(this.pile);
    this.pile = null;
    if (this.wreck && this.phase === 'go') this.marker.position.y = this.wreck.physics.position.y - 0.7;
    if (this.phase === 'go' && this.active.cargo) {
      const s = w.spawns[this.active.from], off = this.course ? this.course.widthAt(this.course.fix(s.x, s.z)?.s ?? 0) + 0.9 : 3.4, x = s.x - Math.cos(s.headingRad) * off, z = s.z + Math.sin(s.headingRad) * off;
      this.pile = cargoMesh(this.active.cargo.id);
      this.pile.position.set(x, w.sampleGround(x, z).height - 0.03, z);
      this.pile.rotation.y = s.headingRad + 0.2;
      this.scene.add(this.pile);
    }
  }

  private tellLoaded(): void {
    const j = this.active!;
    this.d.alert(`${j.cargo!.icon} ${j.cargo!.name} yüklendi (${this.kg} kg${this.kg < j.kg ? ', bu aracın taşıyabildiği kadarı' : ''}). ${this.hauling ? 'Virajda yavaşla, römork devrilmesin. ' : ''}Hedef: ${j.toName}`, 'success', this.hauling ? 5200 : 3800);
  }

  private load(p: VehiclePhysics): void {
    const vehicle = p.spec.id as VehicleId, b = bedOf(vehicle), c = this.active!.cargo!;
    this.unload();
    this.tend(p);
    if (isHeavy(c.id) && this.trailer) { p.setLoad(0); this.hauling = true; this.trailer.fill(c.id, this.kg = Math.min(towCap(vehicle, this.snowy(this.active!.from, this.active!.to)), this.trailer.kind.kg, this.active!.kg)); }
    else p.setLoad(this.kg = onRoof(vehicle) ? Math.min(ROOF_KG, this.active!.kg) : this.active!.kg, b.y + 0.3, b.z);
    this.phase = 'haul';
    this.asked = false;
    this.spill = 0;
    for (const m of [this.pile, this.dropped]) if (m) this.scene.remove(m);
    this.pile = this.dropped = null;
    this.place();
    this.d.sound('load');
    this.d.changed();
  }

  /** Called when the truck is swapped or set down somewhere else: the goods stay in the bed. */
  reseat(p: VehiclePhysics, vehicle: VehicleId): void {
    if (this.hauling) { const lost = this.lacks(this.active!); if (lost.length) { this.moved(p, true); this.d.alert(`📦 Yük bırakıldı: ${lost.join(' ve ')} yok`, 'warn', 3500); } }
    this.trailer?.place();
    const c = this.cargoOnBoard, b = bedOf(vehicle);
    if (c) p.setLoad(this.kg = onRoof(vehicle) ? Math.min(ROOF_KG, this.active!.kg) : this.active!.kg, b.y + 0.3, b.z);
    else p.setLoad(0);
  }

  update(dt: number, p: VehiclePhysics, vehicle: VehicleId, impact: number, heading: number): void {
    const j = this.active, w = this.world;
    if (!j || !w) return;
    if (this.wreck) this.wreck.need = this.heavy ? Math.min(2, this.mine?.members.length ?? 1) : 1;
    if (this.solo) this.marker.visible = this.phase !== 'help';
    this.together(dt, p);
    if (this.winchBusy) {
      this.hauled += dt;
      if (this.mine!.members.some((q) => { const o = q === this.team?.id ? null : this.d.where(q); return o && Math.hypot(o.x - p.position.x, o.z - p.position.z) < 90; })) this.escorted += dt;
    }
    const pos = p.position, t = this.target!, d = Math.hypot(t.x - pos.x, t.z - pos.z), still = p.velocity.lengthSq() < 0.25, near = d < this.reach && still;
    // Close by, the column of light would only hide the truck
    this.marker.children[1].visible = d > 26;
    let bar = 0;
    const T = this.team;
    if (j.kind === 'rescue' && !this.wreck) this.watch(p, d);
    else if (this.wreck) {
      const k = this.wreck.physics, tied = this.wreck.ropes > 0, on = tied && !this.wreck.held;
      this.wreck.draw();
      this.seen = this.wreck.report();
      if (T?.connected && tied !== this.mine?.tow && this.every(700)) this.d.send({ a: 'tow', on: tied });
      if (this.phase === 'go' && on) {
        this.phase = 'tow';
        this.marker.visible = true;
        this.place();
        this.d.alert(`🔗 Bağlandı! Yavaşça çek, hedef ${j.toName}`, 'success', 3200);
        this.d.changed();
      }
      if (this.phase === 'tow') {
        const goal = w.spawns[j.to], left = Math.hypot(goal.x - k.position.x, goal.z - k.position.z);
        if (left < 13) { if (!T) this.finish(p); else if (T.connected && this.every(1500)) this.d.send({ a: 'done', q: 1 }); }
        if (!this.active) return;
      }
    } else if (this.phase === 'go' || this.phase === 'load' || this.phase === 'lost') {
      // A small roll does not start it all over
      this.timer = near ? this.timer + dt : Math.max(0, this.timer - 2 * dt);
      bar = this.timer / 3.5;
      if (bar >= 1) {
        const again = this.phase === 'lost';
        this.timer = 0;
        if (T && !again) {
          // The room says whether there is still a load left
          if (T.connected) { this.asked = true; this.d.send({ a: 'load' }); }
        } else {
          this.load(p);
          if (again) this.d.alert('📦 Yük yeniden yüklendi', 'success', 3800); else this.tellLoaded();
        }
      }
    } else if (this.phase === 'haul') {
      if (this.trailer) { impact = Math.max(impact, this.trailer.hit); this.trailer.hit = 0; }
      if (impact > 2.2) this.health = Math.max(0.2, this.health - (impact - 2.2) * 0.05 * j.cargo!.fragile);
      this.up.set(0, 1, 0).applyQuaternion(p.quaternion);
      this.spill = this.up.y < 0.35 || this.trailer?.fallen ? this.spill + (this.trailer?.fallen ? 1 : dt) : 0;
      if (this.spill > 0.35) this.drop(p);
      else {
        this.timer = near ? this.timer + dt : Math.max(0, this.timer - 2 * dt);
        bar = this.timer / 3;
        if (bar >= 1 && (!T || T.connected)) { this.finish(p); return; }
      }
    }
    this.uiAt += dt;
    if (this.uiAt < 0.12) return;
    this.uiAt = 0;
    const [text, sign] = this.explain(j, d, near);
    this.guide.update(pos, heading, t, sign);
    this.chip.classList.remove('hidden');
    const [arrow, title, note, line] = this.parts, ring = d < this.reach && j.kind === 'haul';
    arrow.firstElementChild!.textContent = ring ? '◎' : '↑';
    (arrow.firstElementChild as HTMLElement).style.transform = ring ? '' : `rotate(${(-this.guide.turn).toFixed(2)}rad)`;
    arrow.lastElementChild!.textContent = ring ? '' : farText(this.guide.left);
    title.textContent = text[0];
    // Facing the wrong way is the first thing to know
    // Beside a stranded truck or a friend one may well face the other way
    const beside = this.phase === 'help' ? d < 90 : j.kind === 'rescue' && (d < 35 || (this.phase === 'tow' && !this.wreck));
    note.textContent = !ring && !beside && Math.abs(this.guide.turn) > 2 ? 'Hedef arkanda: geri dön' : text[1];
    line.style.width = `${Math.min(1, bar) * 100}%`;
  }

  /** Whoever is done goes back for the last one; whoever gets stuck hands the load over */
  private together(dt: number, p: VehiclePhysics): void {
    const late = this.straggler, o = late ? this.d.where(late) : null, x = p.position.x, z = p.position.z;
    this.met = late && o && !this.mine!.met?.includes(late) && Math.hypot(o.x - x, o.z - z) < 60 ? this.met + dt : 0;
    if (this.met > 8 && this.every(1500)) this.d.send({ a: 'meet', to: late });
    // The marker stands at the goal, not on the friend
    if (this.phase === 'help' && !this.solo && this.marker.visible !== !late) { if (late) this.marker.visible = false; else this.place(); }
    const W = this.mine, T = this.team;
    this.heir = null;
    if (T?.connected && W && this.phase === 'haul' && !this.hauling && this.active?.kind === 'haul' && p.velocity.lengthSq() < 0.5) {
      this.up.set(0, 0, 1).applyQuaternion(p.quaternion);
      const rx = x - this.up.x * 2.6, rz = z - this.up.z * 2.6;
      this.heir = W.members.find((q) => { const a = q === T.id || W.carry.includes(q) ? null : this.d.where(q); return a && Math.hypot(a.x - rx, a.z - rz) < 8.5; }) ?? null;
    }
    if (!this.heir) this.handAt = 0;
    else if (this.handAt && (this.handAt += dt) > 3) { this.handAt = 0; this.d.send({ a: 'give', to: this.heir, h: this.health }); }
    const b = this.hand, text = !this.heir ? '' : this.handAt ? 'Yük aktarılıyor, kıpırdamayın…' : `Yükü ${this.d.nameOf(this.heir)} aracına ver`;
    b.hidden = !this.heir;
    if (this.heir && b.textContent !== text) b.textContent = text;
  }

  /** A load has changed trucks */
  given(from: string, to: string, health: number, p: VehiclePhysics): void {
    const T = this.team;
    if (!T) return;
    if (to === T.id) { this.health = health; this.asked = true; this.d.alert(`📦 ${this.d.nameOf(from)} yükü sana verdi: teslim et`, 'success', 4000); }
    else if (from === T.id) { this.grace = 0; this.d.sound('drop'); this.d.alert(`📦 Yük artık ${this.d.nameOf(to)} aracında`, 'success', 3500); p.setLoad(0); }
  }

  /** Whom the others wait for */
  private waiting(): string {
    const W = this.mine;
    if (!W) return 'Bekle…';
    if (W.carry.length) return `Yükler yolda (${W.carry.map((q) => this.d.nameOf(q)).join(', ')}), eşlik et`;
    const left = W.members.filter((q) => !W.gave.includes(q));
    return left.length ? `${left.map((q) => this.d.nameOf(q)).join(', ')} yükünü alacak` : 'Bekle…';
  }

  /** What to do now: [step, how to do it], and the words on the sign over the goal */
  private explain(j: Job, d: number, near: boolean): [[string, string], string] {
    const icon = j.cargo?.icon ?? '🆘', name = j.cargo?.name.toLocaleLowerCase('tr') ?? '', where = this.guide.mapped ? 'Haritada sarı yolu izle' : 'Sarı ışığa sür';
    const W = this.mine;
    if (j.kind === 'rescue' && !this.wreck) {
      const who = W?.owner ? this.d.nameOf(W.owner) : 'Arkadaşın';
      if (this.heavy && this.seen && (this.world?.mireAt?.(this.seen[1], this.seen[3]) ?? 0) > 0.2) return [[`${icon} Batağa gömülü araç`, d < 30 ? 'Sen de halat bağla (V): iki araç birlikte çeker' : `${where}: ${j.fromName}`], 'Batağa gömülü araç'];
      if (this.phase === 'tow' && this.heavy) return [[`2/2 ${icon} Aracı birlikte ${j.toName} noktasına götürün`, 'Biriniz çeksin, diğeri yanında gitsin: yeni batakta iki halat gerekir'], 'Çekilen araç'];
      if (this.phase === 'tow') return [[`2/2 ${icon} ${who} aracı çekiyor`, `Yanında git, takılırsa yardım et. Hedef ${j.toName}`], 'Çekilen araç'];
      return [[`1/2 ${icon} Mahsur araca git`, `${where}. İlk varan çeker, herkes kazanır`], 'Mahsur araç'];
    }
    if (this.phase === 'help' && this.convoy) {
      const who = W?.carry[0];
      return who ? [[`${icon} ${this.d.nameOf(who)} aşıları taşıyor`, d > 90 ? 'Uzak kaldın, yaklaş: yakın kalan daha çok kazanır' : 'Yanında kal, batarsa vinçle (V) çek'], 'Aşılar'] : [[`${icon} Aşı dolabı`, 'Yük alınınca ona eşlik et'], 'Buraya gidiyor'];
    }
    if (this.phase === 'help' && this.solo) {
      const who = W?.carry[0], lack = this.lacks(j).join(' ve ').toLocaleLowerCase('tr');
      return [[who ? `${icon} ${this.d.nameOf(who)} yükü taşıyor` : `${icon} ${name}`, who ? 'Yanında git, takılırsa vinçle (V) çek: herkes kazanır' : lack ? `Sende ${lack} yok: yükü arkadaşın alacak, sen yardım et` : 'Yükü arkadaşın alacak, sen yardım et'], who ? 'Yük' : 'Buraya gidiyor'];
    }
    const late = this.straggler;
    if (late) return [[`${icon} ${this.d.nameOf(late)} geride kaldı: karşıla`, d < 60 ? (W?.met?.includes(late) ? 'Birlikte dönün: ekip %10 fazla kazanır' : 'Yanında kal, birlikte dönün') : `Teslim edilen ${W?.done}/${W?.need} • Birlikte varırsanız %10 fazla kazanırsınız`], 'Arkadaşın'];
    if (this.phase === 'help') return [[`${icon} Teslim edilen ${W?.done ?? 0}/${W?.need ?? 1}`, this.waiting()], 'Yükler buraya geliyor'];
    if (this.wreck) {
      if (this.wreck.held && this.wreck.ropes) return [[`${icon} Halat ${this.wreck.ropes}/${this.wreck.need}`, 'Bir araç daha bağlansın, sonra birlikte çekin'], 'Batağa gömülü araç'];
      if (this.heavy && this.phase === 'tow' && (this.world?.mireAt?.(this.wreck.physics.position.x, this.wreck.physics.position.z) ?? 0) > 0.05) return [[`${icon} Birlikte çekin!`, 'Gaz verin ya da el frenini (Boşluk) çekip vinci çalıştırın'], 'Buraya çek'];
      if (this.phase === 'tow') return [[`2/2 ${icon} Aracı ${j.toName} noktasına çek`, 'Yavaş git, halat gergin kalsın'], 'Buraya çek'];
      return [[`1/2 ${icon} Mahsur araca git`, d < 25 ? 'Önüne geç, V tuşuyla vinci bağla' : `${where}: ${j.fromName}`], 'Mahsur araç'];
    }
    const all = !W || W.need < 2 ? '' : ` (${W.done}/${W.need})`, stop = d < this.reach ? 'Şimdi dur' : 'Sarı halkanın içinde dur';
    if (this.phase === 'haul') {
      const hurt = this.health < 0.995 ? ` • yük %${Math.round(this.health * 100)} sağlam` : '';
      return [[`2/2 ${icon} Yükü ${j.toName} noktasına götür${all}`, near ? 'İndiriliyor, bekle…' : this.hauling && this.trailer!.tip > 0.75 ? '⚠️ Römork yatıyor, yavaşla!' : d < 45 ? `${stop}, yük insin` : this.winchBusy ? `Vincin kapalı: batarsan arkadaşın çeker${hurt}` : `${where}, devrilme${hurt}`], 'Yükü buraya bırak'];
    }
    if (this.phase === 'lost') return [[`${icon} Yük düştü`, near ? 'Yükleniyor, bekle…' : `Yanına dön ve dur, yeniden yüklenir`], 'Düşen yük'];
    return [[`1/2 ${icon} Önce yükü al: ${name}${all}`, near ? 'Yükleniyor, bekle…' : d < 45 ? `${stop}, yük ${isHeavy(j.cargo?.id) ? 'römorka yüklenir' : 'kasaya konur'}` : this.guide.left > 1500 ? `${where} ya da İşler (J) menüsünden yanına git` : `${where}: ${j.fromName}`], 'Yükü buradan al'];
  }

  /** Places of the current job for the large map */
  stops(): Array<{ x: number; z: number; text: string; now: boolean }> {
    const j = this.active, t = this.target;
    if (!j || !t || !this.world) return [];
    const last = this.phase === 'haul' || this.phase === 'tow', to = this.world.spawns[j.to];
    const rescue = j.kind === 'rescue', now = this.phase === 'help' ? 'Yükler buraya geliyor' : last && rescue && !this.wreck ? 'Çekilen araç' : last ? (rescue ? `Buraya çek: ${j.toName}` : `Teslim et: ${j.toName}`) : rescue ? 'Mahsur araç' : this.phase === 'lost' ? 'Düşen yük' : `Yükü al: ${j.fromName}`;
    const out = [{ x: t.x, z: t.z, text: now, now: true }];
    if ((!last || (rescue && !this.wreck)) && this.phase !== 'help' && to) out.push({ x: to.x, z: to.z, text: `Sonra buraya: ${j.toName}`, now: false });
    return out;
  }

  /** Metres from here to where the job begins */
  away(j: Job, p: Spot): number {
    const s = this.world?.spawns[j.from];
    return s ? this.guide.distance(p, s) : 0;
  }

  /** Set down at a station from the menu: goods do not travel that way, they wait at the pick-up again. */
  moved(p: VehiclePhysics, silent: boolean): void {
    if (this.phase !== 'haul' && this.phase !== 'lost') return;
    this.empty(p);
    if (this.work) this.d.send({ a: 'unload' });
    this.d.changed();
    if (!silent) this.d.alert('📦 Yük başlangıç noktasında kaldı', 'warn', 3000);
  }

  private drop(p: VehiclePhysics): void {
    const c = this.active!.cargo!, w = this.world!;
    this.phase = 'lost';
    this.timer = 0;
    this.health = Math.max(0.2, this.health - 0.15 - 0.12 * c.fragile);
    p.setLoad(0);
    // It lands behind the truck, on the way
    const tipped = this.hauling && this.trailer !== null, from = tipped ? this.trailer! : p.position, x = from.x + (tipped ? 0 : this.up.x * 1.6), z = from.z + (tipped ? 0 : this.up.z * 1.6);
    if (tipped) this.trailer!.place();
    this.unload();
    this.dropped = cargoMesh(c.id);
    this.dropped.position.set(x, w.sampleGround(x, z).height - 0.02, z);
    this.dropped.rotation.set(0.12, x, 0.1);
    this.scene.add(this.dropped);
    this.place();
    this.d.sound('drop');
    this.d.alert(tipped ? '📦 Römork devrildi! Yükün yanında dur, yeniden yüklenir. Virajları daha yavaş al.' : '📦 Yük kasadan düştü! Aracı düzelt, yanında dur, yeniden yüklenir.', 'danger', 5000);
    this.d.changed();
  }

  private finish(p: VehiclePhysics): void {
    const j = this.active!, q = (0.35 + 0.65 * this.health) * (j.cargo && this.kg < j.kg ? 0.6 : 1) * (this.hauled > 5 ? 0.75 + 0.25 * (this.escorted / this.hauled) : 1);
    if (!this.work) {
      this.paid(p, j.id, q, 1);
      if (j.id[0] !== 'b') this.gens = { ...this.gens, [slotOf(j.id)]: genOf(j.id) + 1 };
      if (j.aim) this.learn({ [j.aim]: (this.built[j.aim] ?? 0) + 1 }, true);
      this.offer();
      return;
    }
    this.empty(p);
    this.phase = 'help';
    this.place();
    this.d.send({ a: 'done', q });
    this.d.sound('drop');
    this.d.alert('📦 Yükünü teslim ettin', 'success', 3000);
    this.d.changed();
  }

  /** Somebody else's game moves the stranded truck; the first to stand beside it takes over. */
  private watch(p: VehiclePhysics, d: number): void {
    const T = this.team, j = this.mine;
    if (!T || !j) return;
    this.seen = (j.owner ? this.d.wreckOf(j.owner) : null) ?? this.seen;
    if (this.seen) this.marker.position.set(this.seen[1], this.seen[2] - 0.7, this.seen[3]);
    if (!this.seen || j.tow || d > 18 || !T.connected || p.velocity.lengthSq() > 4) return;
    const o = j.owner ? this.d.where(j.owner) : null;
    if ((!o || Math.hypot(o.x - this.seen[1], o.z - this.seen[3]) > 25) && this.every(1500)) this.d.send({ a: 'claim' });
  }

  private every(ms: number): boolean {
    const now = performance.now();
    if (now - this.sentAt < ms) return false;
    this.sentAt = now;
    return true;
  }

  /** `q`: share of the full pay, `n`: how many worked on it. Everybody gets the same. */
  paid(p: VehiclePhysics, id: string, q: number, n: number, extra = 0, how: string[] = []): void {
    const j = this.active;
    if (j?.id !== id) return;
    // Jobs for a crew are priced for it already
    const sum = Math.round(j.pay * q * (n > 1 && !j.crew ? 1.25 : 1) * (this.region?.bonus ?? 1) * (1 + extra));
    const more = how.map((k) => ({ beat: 'fırtınadan önce', braved: 'fırtınaya rağmen', together: 'kimse geride kalmadı' })[k]).filter(Boolean), plus = more.length ? ` • ${more.join(', ')}: +%${Math.round(extra * 100)}` : '';
    const aimed = this.region?.plan ? this.projectOf(j) : null, why = aimed ? ` • ${aimed.icon} ${aimed.name} ilerledi` : '';
    this.end(p);
    this.finished++;
    this.career.earn(sum, true);
    this.d.sound('paid');
    this.d.alert(`💰 ${j.kind === 'rescue' ? 'Kurtardın' : 'Teslim edildi'}: +${sum.toLocaleString('tr')} ₺${j.crew > 1 ? ` • ${j.crew} kişilik iş tamam` : n > 1 ? ` • ${n} kişi, birlikte çalışma bonusu` : ''}${plus}${why}`, 'success', plus ? 7000 : 5500);
  }
}
export { cargoKind };
