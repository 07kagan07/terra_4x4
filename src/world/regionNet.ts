import type * as THREE from 'three';
import type { CargoId } from '../game/cargo';
import type { Obstacle } from '../physics/tireContactTypes';
import type { Biome, KonyaaltiMapJson } from './konyaaltiMapWorld';
import { valueNoise, type NearBase } from './nearGround';
import type { Plan } from './grandPlan';
import type { RegionStyle } from './regionProps';
import { FALL, BASIN, Stream, bedAt } from './riverValley';
import { Heights, clamp, layCourse, smooth, type CourseSpec, type Laid, type Station, type TrailCourse, type TrailSection } from './trailCourse';
import type { MapId, NavWay } from './worldTypes';

/** What every region has in common: places, a network of roads in both directions, a river, and four things to rebuild. */

/** One kind of goods a repair needs. `slot` names the counter the room keeps. */
export interface Need { slot: string; cargo: CargoId; count: number; from: string; to: string; /** The place it comes from has it to give */ ready?: (b: Built) => boolean }
/** What a repair does: opens the bridge, clears the closed road, adds a station, raises the pay */
export type Role = 'kopru' | 'heyelan' | 'depo' | 'kule';
export interface Project { /** 'gelisim' = a place grows by one stage */ id: Role | 'gelisim'; icon: string; name: string; gain: string; done: string; needs: Need[]; /** Place that grows, and to which stage */ place?: string; stage?: number; /** Waits until something else is finished */ open?: (b: Built) => boolean; /** What has to come first, when that is not simply the stage before */ after?: string }
export type Built = Record<string, number>;
export const projectDone = (p: Project, b: Built): boolean => p.needs.every((n) => (b[n.slot] ?? 0) >= n.count);

export type Look = 'kamp' | 'kereste' | 'depo' | 'koy' | 'ocak' | 'kule' | 'vaha' | 'balikci' | 'istasyon' | 'yayla' | 'merkez' | 'gecit';
export interface Place { id: string; name: string; x: number; z: number; /** Radius of the clearing */ r: number; look: Look; /** Stands on a mountain of its own, this much higher (m) */ peak?: number; /** The neighbouring part of a larger map builds it */ ghost?: true }
/** Part of the truck without which a road ends at one place */
export type GateNeed = 'mudTires' | 'snorkel';
export interface Gate { need: GateNeed; s: number; x: number; z: number }
type Level = 1 | 2 | 3 | 4;
export type Row<K extends string> = [K, string, number, Level];
export interface WayPlan<K extends string> {
  id: string; a: string; b: string; name: string; via: number[]; plan: Row<K>[];
  /** Where it meets the river: after how many rows, how (m) */
  cross?: { after: number; kind: 'ford' | 'bridge'; half: number; name: string; level: Level };
  /** One place of it asks for a part: a slick clay ramp, or the ford is deep */
  need?: GateNeed;
  /** Number of the stretch that is closed at first */
  slide?: number;
}
export interface RegionWay { id: string; a: string; b: string; name: string; from: number; to: number; need?: GateNeed; /** Place on the way where it meets the river or the landslide */ mid: number | null }
export type Relief = (x: number, z: number, d: number, floor: number) => number;
export interface RegionDef<K extends string> {
  mapId: MapId;
  title: string;
  places: Place[];
  /** Every goal can be reached at least two ways: a long easy one, or a short hard one */
  ways: WayPlan<K>[];
  projects: Project[];
  /** Where trucks are mended from the beginning */
  stations: string[];
  /** The river, points in the direction it flows, its level at the end and its fall per metre */
  river: Array<[number, number]>;
  low: number;
  drop: (z: number) => number;
  /** It begins as the pool of a waterfall */
  fall?: true;
  /** Height of the land; `d` metres from the river, `floor` the level of the river nearby */
  relief: Relief;
  /** Height of the steep hills between the places (m) */
  hills: number;
  rules: Omit<CourseSpec<K>, 'loop' | 'plan' | 'land'>;
  /** Radius of level ground around a stretch of this kind */
  flat: (k: K) => number;
  /** What came down on the closed road */
  heap: 'earth' | 'sand' | 'snow';
  /** Names of the places where goods are set down: bridge, closed road */
  sites: [string, string, string, string];
  style: RegionStyle;
  /** Part of a larger map: no ranges around it, and the river goes on in the parts north and south of these lines (z) */
  part?: { north?: number; south?: number };
}

/** Height of the bridge deck over the water, and half of its span */
export const DECK = 4.6;
export const SPAN = 13;
/** Half the length of a mire (m): short enough for one pull of the winch from the post behind it */
export const MIRE = 5.5;
/** Metres from the middle of a mire to its posts */
export const POST_AT = 18;
/** Half the length of a ramp of wet clay (m) */
const SLICK = 22;
/** Metres from the middle of a broken place to where goods are set down */
export const WORK_AT = 36;
export const regionSpawns = (d: { places: Place[] }): Array<[string, string]> => d.places.map((p) => [p.id, p.name]);

const crossing = (st: Station[], R: Stream['pts'], q: TrailSection): number => {
  let bd = 1e9, s = (q.from + q.to) / 2;
  for (const p of st) if (p.s > q.from - 40 && p.s < q.to + 40) for (const r of R) { const d = Math.hypot(p.x - r.x, p.z - r.z); if (d < bd) { bd = d; s = p.s; } }
  return clamp(s, q.from, q.to);
};

/** River and hills of a region, before any place or road is levelled into them */
export interface RegionGround<K extends string> {
  river: Stream; crossings: Array<{ x: number; z: number; kind: 'ford' | 'bridge'; deep: boolean }>; pool: { x: number; z: number; level: number; tx: number; tz: number } | null;
  crossOf: Map<string, { s: number; i: number }>; rows: Map<string, Row<K>[]>;
  spec: (w: WayPlan<K>, plan: Row<K>[], land: CourseSpec<K>['land']) => CourseSpec<K>;
  raw: (x: number, z: number) => number;
  /** Rough distance to the river */
  far: (x: number, z: number) => number;
}
export const buildNet = <K extends string>(def: RegionDef<K>): RegionNet<K> => { const g = layGround(def); return layNet(def, g, g.raw); };

export function layGround<K extends string>(def: RegionDef<K>): RegionGround<K> {
  const { places, ways: WAYS } = def, spec = (w: WayPlan<K>, plan: Row<K>[], land: CourseSpec<K>['land']): CourseSpec<K> => {
    const a = places.find((p) => p.id === w.a)!, b = places.find((p) => p.id === w.b)!;
    return { ...def.rules, loop: [a.x, a.z, ...w.via, b.x, b.z], plan: plan.map((r) => [...r, '']), land, wind };
  };
  const river = new Stream(def.river), R = river.pts, wind = (x: number, z: number): number => { let d = 1e12; for (let i = 0; i < R.length; i += 4) d = Math.min(d, (R[i].x - x) ** 2 + (R[i].z - z) ** 2); return smooth(45, 130, Math.sqrt(d)); }, crossings: Array<{ x: number; z: number; kind: 'ford' | 'bridge'; deep: boolean }> = [];
  // Where the roads meet the river decides how wide and deep it is there.
  const crossOf = new Map<string, { s: number; i: number }>(), rows = new Map<string, Row<K>[]>();
  for (const w of WAYS) {
    if (!w.cross) { rows.set(w.id, w.plan); continue; }
    const flat = layCourse({ ...spec(w, w.plan, () => 0), waveOf: {}, pin: [0, 0] });
    let bd = 1e9, bs = 0, bi = 0;
    for (const p of flat.st) R.forEach((q, i) => { const d = Math.hypot(p.x - q.x, p.z - q.z); if (d < bd) { bd = d; bs = p.s; bi = i; } });
    crossOf.set(w.id, { s: bs, i: bi });
    crossings.push({ x: R[bi].x, z: R[bi].z, kind: w.cross.kind, deep: w.need === 'snorkel' });
    const { after, half, kind, name, level } = w.cross, sum = (l: Row<K>[]): number => l.reduce((v, r) => v + r[2], 0), head = w.plan.slice(0, after), tail = w.plan.slice(after);
    const h = (bs - half) / sum(head), t = (flat.length - bs - half) / sum(tail);
    rows.set(w.id, [...head.map((r): Row<K> => [r[0], r[1], r[2] * h, r[3]]), [kind as K, name, half * 2, level], ...tail.map((r): Row<K> => [r[0], r[1], r[2] * t, r[3]])]);
  }
  for (const p of R) {
    let ford = 0, span = 0, deep = 0;
    for (const c of crossings) { const d = Math.hypot(c.x - p.x, c.z - p.z); if (c.deep) deep = Math.max(deep, 1 - smooth(20, 60, d)); if (c.kind === 'ford') ford = Math.max(ford, 1 - smooth(16, 60, d)); else span = Math.max(span, 1 - smooth(16, 60, d)); }
    const n = valueNoise(p.s * 0.012, 2.2), m = valueNoise(p.s * 0.035, 8.1);
    p.w = (6.5 + 3 * n + 1.5 * m) * (1 - span) + 6 * span + ford * 1.5;
    p.depth = (0.9 + 0.7 * n) * (1 - ford) + (0.40 + 0.08 * m + 0.52 * deep) * ford;
    p.calm = ford;
    p.bank = 0.12;
    p.isle = 0;
    // Two parts of one map share this piece of the river
    if (def.part) for (const z of [def.part.north, def.part.south]) if (z !== undefined) { const k = 1 - smooth(110, 260, Math.abs(p.z - z)); p.w += (8 - p.w) * k; p.depth += (1.2 - p.depth) * k; }
    // The pool under the waterfall
    if (def.fall) { const start = smooth(32, 60, p.s); p.w = p.w * start + (4.5 + 13 * Math.sin(Math.PI * clamp(p.s / 54, 0, 0.6))) * (1 - start); }
  }
  let y = def.low;
  for (let i = R.length - 1; i >= 0; i--) {
    if (i + 1 < R.length) y += (R[i + 1].s - R[i].s) * (def.fall && R[i].s < 90 ? 0 : 0.008 * R[i].calm + (1 - R[i].calm) * def.drop(R[i].z));
    R[i].level = y;
  }
  const top = R[Math.round(27 / river.step)], pool = def.fall ? { x: top.x, z: top.z, level: top.level, tx: top.tx, tz: top.tz } : null;

  // Level of the valley floor and distance from the river, everywhere
  const some = R.filter((_, i) => i % 9 === 0), x0 = -8000, z0 = -9300, cell = def.part ? 100 : 64, n = def.part ? 162 : 251, far = new Float32Array(n * n);
  const floor = new Heights(x0, z0, cell, n, (x, z) => {
    let a = 0, b = 0, d = 1e12;
    for (const p of some) { const q = (p.x - x) ** 2 + (p.z - z) ** 2, w = 1 / ((q + 900) * (q + 900)); a += w; b += w * p.level; if (q < d) d = q; }
    far[Math.round((z - z0) / cell) * n + Math.round((x - x0) / cell)] = Math.sqrt(d);
    return b / a;
  });
  const dist = new Heights(x0, z0, cell, n, (x, z) => far[Math.round((z - z0) / cell) * n + Math.round((x - x0) / cell)]);
  const raw = (x: number, z: number): number => {
    const ridge = (f: number, o: number): number => 1 - Math.abs(valueNoise(x * f + o, z * f - o) * 2 - 1), d = Math.max(0, dist.at(x, z));
    let h = def.relief(x, z, d, floor.at(x, z));
    // Short steep hills: a road over them never stays level for long
    h += def.hills * smooth(70, 230, d) * ((valueNoise(x * 0.0056 + 21.3, z * 0.0056 - 6.1) - 0.5) * 1.5 + ridge(0.0039, 4.7) * 0.7 - 0.35);
    for (const p of places) if (p.peak) h += p.peak * Math.exp(-((x - p.x) ** 2 + (z - p.z) ** 2) / 80000) * smooth(50, 220, d);
    if (pool) {
      // The step the waterfall drops over, around the pool and open downstream
      const r = Math.hypot(x - pool.x, z - pool.z);
      if (r < 330) h += FALL * 0.4 * smooth(BASIN + 14, BASIN + 60, r) * smooth(-0.35, 0.3, -((x - pool.x) * pool.tx + (z - pool.z) * pool.tz) / (r || 1)) * (1 - smooth(60, 330, r));
    }
    // High ranges all around keep the end of the map out of sight.
    if (def.part) return h;
    const wall = smooth(2300, 5200, Math.hypot(x - 50, z + 200)) * smooth(60, 900, d);
    return h + wall * (380 + 620 * ridge(0.00042, 11.3) + 260 * ridge(0.0013, 4.1));
  };
  return { river, crossings, pool, crossOf, rows, spec, raw, far: (x, z) => dist.at(x, z) };
}

/** Levels the places into the hills and lays the roads between them. `raw` = the hills, for a larger map together with those next door */
export function layNet<K extends string>(def: RegionDef<K>, g: RegionGround<K>, raw: (x: number, z: number) => number): RegionNet<K> {
  const { places, ways: WAYS } = def, { river, crossings, pool, crossOf, rows, spec } = g, R = river.pts;
  const level = new Map(places.map((p) => { let v = 0; for (let k = 0; k < 9; k++) v += raw(p.x + (k % 3 - 1) * p.r, p.z + (((k / 3) | 0) - 1) * p.r) / 9; return [p.id, v]; }));
  const land = (x: number, z: number): number => {
    let h = raw(x, z);
    for (const p of places) { const dx = p.x - x, dz = p.z - z, q = dx * dx + dz * dz, d = q < 90000 ? Math.sqrt(q) : 300; if (d < p.r + 150) h += (level.get(p.id)! - h) * (1 - smooth(p.r + 6, p.r + 150, d)); }
    return h;
  };

  // All roads one after the other in a single list of stations; between two of them the count jumps.
  const st: Station[] = [], sections: TrailSection<K>[] = [], ways: RegionWay[] = [];
  let off = 0;
  for (const w of WAYS) {
    const c = crossOf.get(w.id), at = c ? R[c.i].level + (w.cross!.kind === 'bridge' ? DECK : 0.75) : 0;
    const one = layCourse({ ...spec(w, rows.get(w.id)!, land), pin: [level.get(w.a)!, level.get(w.b)!], levels: c ? { [w.cross!.after]: at } : undefined, straight: c && w.cross!.kind === 'bridge' ? c.s : undefined });
    const slide = w.slide === undefined ? null : one.sections[w.slide + (w.cross && w.cross.after <= w.slide ? 1 : 0)], mid = slide ? (slide.from + slide.to) / 2 : c ? crossing(one.st, R, one.sections[w.cross!.after]) : null;
    // Room to stop and turn on both sides of a place that is being repaired
    if (mid !== null && (slide || w.cross?.kind === 'bridge')) for (const p of one.st) p.hw = Math.max(p.hw, 3.2 * (1 - smooth(8, 16, Math.abs(Math.abs(p.s - mid) - WORK_AT))));
    for (const p of one.st) { p.s += off; st.push(p); }
    one.sections.forEach((q, i) => sections.push({ ...q, id: `${w.id}-${i}`, from: q.from + off, to: q.to + off }));
    ways.push({ id: w.id, a: w.a, b: w.b, name: w.name, from: off, to: off + one.length, need: w.need, mid: mid === null ? null : mid + off });
    off += one.length + 1000;
  }
  return new RegionNet(def, { st, length: ways[ways.length - 1].to, sections }, ways, river, crossings, land, pool);
}

type Mark = { s: number; x: number; z: number; y: number; heading: number };
export interface RegionLook {
  geos: THREE.BufferGeometry[]; mats: THREE.Material[]; textures: THREE.Texture[];
  show: (s: Record<Role, boolean>, built: Built) => void;
  /** Larger map: how far each place has grown */
  grow?: (stages: Record<string, number>) => void;
  all: Obstacle[]; barrier: Obstacle[]; boulders: Obstacle[];
}

const cell = (x: number, z: number): number => Math.floor(x / 64) * 4096 + Math.floor(z / 64);

/** The network with its river and its repairs, laid over the ground of a course */
export class RegionNet<K extends string = string> {
  readonly ways: NavWay[] = [];
  /** Middle of the bridge and of the closed place along their ways */
  bridge!: Mark;
  slide!: Mark;
  /** Short bottomless places in the roads, with a good stretch of driving between them */
  readonly mires: Mark[] = [];
  /** Asked for every spot of ground: by squares of 64 m, no two are that close */
  private readonly mireAt = new Map<number, Mark>();
  hard = 1;
  /** Where a part of the truck decides whether it gets on */
  readonly gates: Gate[] = [];
  private readonly slickAt = new Map<number, Gate>();
  fineWhere = '';
  readonly state: Record<Role, boolean> = { kopru: false, heyelan: false, depo: false, kule: false };
  look: RegionLook | null = null;
  /** Only the large map: a road of a part next door runs here */
  crossed?: (x: number, z: number, room: number) => boolean;
  /** Only the large map: every job serves a place that grows */
  readonly plan?: Plan;
  /** Obstacles that have nothing to do with the repairs */
  private fixed: Obstacle[] = [];
  private t!: TrailCourse<K>;
  private readonly role = new Map<string, 'kopru' | 'heyelan'>();

  constructor(readonly def: RegionDef<K>, readonly laid: Laid<K>, readonly roads: RegionWay[], readonly river: Stream, readonly crossings: Array<{ x: number; z: number; kind: 'ford' | 'bridge' }>, readonly land: (x: number, z: number) => number, readonly pool: { x: number; z: number; level: number; tx: number; tz: number } | null) {
    for (const w of def.ways) if (w.slide !== undefined) this.role.set(w.id, 'heyelan'); else if (w.cross?.kind === 'bridge') this.role.set(w.id, 'kopru');
  }

  /** The river as far as this part of a larger map draws it */
  get drawn(): Stream {
    const p = this.def.part;
    if (!p) return this.river;
    const pts = this.river.pts.filter((q) => q.z >= (p.north ?? -1e9) - 5 && q.z <= (p.south ?? 1e9) + 5);
    return Object.create(this.river, { pts: { value: pts } }) as Stream;
  }
  get places(): Place[] { return this.def.places; }
  get projects(): Project[] { return this.def.projects; }
  get sections(): TrailSection<K>[] { return this.laid.sections; }
  pointAt(s: number, lat = 0): ReturnType<TrailCourse['pointAt']> { return this.t.pointAt(s, lat); }

  bind(t: TrailCourse<K>): void {
    this.t = t;
    const mark = (r: 'kopru' | 'heyelan'): Mark => { const w = this.roads.find((o) => this.role.get(o.id) === r)!; return { s: w.mid!, ...t.pointAt(w.mid!) }; };
    this.bridge = mark('kopru');
    this.slide = mark('heyelan');
    // Wheels roll on raised ground; what is seen under the planks is the river
    const f5 = (v: number): string => v.toFixed(5), q = `p - vec2(${f5(this.bridge.x)}, ${f5(this.bridge.z)})`, a = this.bridge.heading;
    this.fineWhere = `max(abs(dot(${q}, vec2(${f5(Math.sin(a))}, ${f5(Math.cos(a))}))) - ${f5(SPAN + 1.5)}, abs(dot(${q}, vec2(${f5(-Math.cos(a))}, ${f5(Math.sin(a))}))) - 2.3) > 0.0`;
    this.layGates();
    this.layMires();
    this.layWays();
  }

  /** The steepest place of a way becomes a ramp of wet clay; a deep ford is where the river is */
  private layGates(): void {
    for (const w of this.roads) {
      if (!w.need) continue;
      let s = w.mid ?? 0, best = 0;
      if (w.need === 'mudTires') for (let v = w.from + 170; v < w.to - 110; v += 6) {
        const k = this.t.sectionAt(v).kind;
        if (k === 'ford' || k === 'bridge') continue;
        let least = 1;
        for (let e = -SLICK; e < SLICK - 1; e += 11) least = Math.min(least, (this.pointAt(v + e + 11).y - this.pointAt(v + e).y) / 11);
        if (least > best) { best = least; s = v; }
      }
      const p = this.pointAt(s), g: Gate = { need: w.need, s, x: p.x, z: p.z };
      this.gates.push(g);
      if (w.need === 'mudTires') for (let e = -SLICK - 6; e <= SLICK + 6; e += 6) { const q = this.pointAt(s + e); for (const x of [q.x - 8, q.x + 8]) for (const z of [q.z - 8, q.z + 8]) this.slickAt.set(cell(x, z), g); }
    }
  }

  /** 1 on the wet clay of a gate, 0 elsewhere */
  inSlick(x: number, z: number): number {
    const g = this.slickAt.get(cell(x, z));
    if (!g) return 0;
    const f = this.t.fix(x, z);
    return f ? (1 - smooth(SLICK - 4, SLICK + 2, Math.abs(f.s - g.s))) * (1 - smooth(5, 9, f.d)) : 0;
  }

  /** About every half kilometre, where the road is level and straight enough to winch, the most level place of each stretch */
  private layMires(): void {
    const EVERY = 520, at = (s: number): Mark => ({ s, ...this.pointAt(s) }), bad = new Set(['bridge', 'ford', 'rocks', 'swamp', 'bog', 'slush', 'logs', 'twist', 'steps', 'side', 'ridge', 'crevasse', 'slot', 'shelf']);
    for (const w of this.roads) {
      const from = w.from + 130, to = w.to - 130, n = Math.max(1, Math.round((to - from) / EVERY));
      if (to - from < 120) continue;
      for (let i = 0; i < n; i++) {
        let best = 1e9, m: Mark | null = null;
        const a = from + ((to - from) * (i + 0.22)) / n, b = from + ((to - from) * (i + 0.78)) / n;
        for (let s = a; s <= b; s += 6) {
          if (bad.has(this.t.sectionAt(s).kind) || (w.mid !== null && Math.abs(s - w.mid) < 75) || this.gates.some((g) => Math.abs(g.s - s) < 70)) continue;
          const p = at(s), q0 = at(s - POST_AT), q1 = at(s + POST_AT), f = this.river.fix(p.x, p.z);
          if (f && f.d < f.w + 22) continue;
          const bend = Math.abs(Math.atan2(Math.sin(q1.heading - q0.heading), Math.cos(q1.heading - q0.heading))), rise = Math.abs(q1.y - q0.y) / (2 * POST_AT);
          if (bend > 0.5 || rise > 0.085) continue;
          const v = bend + rise * 6;
          if (v < best) { best = v; m = p; }
        }
        if (m) this.mires.push(m);
      }
    }
    for (const m of this.mires) for (const x of [m.x - 10, m.x + 10]) for (const z of [m.z - 10, m.z + 10]) this.mireAt.set(cell(x, z), m);
  }

  /** 0 on firm ground .. 1 in the middle of a mire, without regard to how hard the game is */
  inMire(x: number, z: number): number {
    const m = this.mireAt.get(cell(x, z));
    if (!m) return 0;
    const dx = x - m.x, dz = z - m.z;
    if (dx * dx + dz * dz > 100) return 0;
    const s = Math.sin(m.heading), c = Math.cos(m.heading), u = Math.abs(dx * s + dz * c), v = Math.abs(dx * c - dz * s), edge = (valueNoise(x * 0.5, z * 0.5) - 0.5) * 1.2;
    return (1 - smooth(MIRE - 1.4, MIRE + 0.4, u + edge)) * (1 - smooth(3.4, 5.6, v + edge));
  }

  /** Room for a tree or a rock: neither in the river nor on a place or a repair site */
  free(x: number, z: number): boolean {
    const w = this.river.fix(x, z);
    return !(w && w.d < w.w + 3) && this.places.every((p) => Math.hypot(p.x - x, p.z - z) > p.r) && this.sites().every((p) => Math.hypot(p.x - x, p.z - z) > 13) && Math.hypot(this.slide.x - x, this.slide.z - z) > 24 && Math.hypot(this.bridge.x - x, this.bridge.z - z) > 30;
  }

  private sites(): Array<{ id: string; name: string; x: number; z: number; y: number; heading: number }> {
    const one = (id: string, name: string, s: number) => ({ id, name, ...this.pointAt(s) }), n = this.def.sites;
    return [one('kopru-a', n[0], this.bridge.s - WORK_AT), one('kopru-b', n[1], this.bridge.s + WORK_AT), one('heyelan-a', n[2], this.slide.s - WORK_AT), one('heyelan-b', n[3], this.slide.s + WORK_AT)];
  }

  /** Roads as the maps and the guide see them: cut at the places that can be closed */
  private layWays(): void {
    const line = (from: number, to: number): number[] => { const o: number[] = [], n = Math.max(1, Math.round((to - from) / 12)); for (let i = 0; i <= n; i++) { const p = this.pointAt(from + ((to - from) * i) / n); o.push(p.x, p.z); } return o; };
    const levels = (from: number, to: number): NavWay['parts'] => this.sections.filter((q) => q.to > from + 1 && q.from < to - 1).map((q) => ({ level: q.level, pts: line(Math.max(from, q.from), Math.min(to, q.to)) }));
    for (const w of this.roads) {
      const put = (a: string, b: string, from: number, to: number, shut: (() => boolean) | null = null) => this.ways.push({ a, b, pts: line(from, to), parts: levels(from, to), shut, need: w.need });
      const id = this.role.get(w.id);
      if (id) {
        const m = w.mid!;
        put(w.a, `${id}-a`, w.from, m - WORK_AT);
        put(`${id}-a`, `${id}-b`, m - WORK_AT, m + WORK_AT, () => !this.state[id]);
        put(`${id}-b`, w.b, m + WORK_AT, w.to);
      } else put(w.a, w.b, w.from, w.to);
    }
  }

  /** Where trucks are mended and refuelled */
  stations(): string[] { return this.state.depo ? [...this.def.stations, this.projects.find((p) => p.id === 'depo')!.needs[0].to] : this.def.stations; }
  get bonus(): number { return this.state.kule ? 1.25 : 1; }

  /** What has been rebuilt so far; true if the ground has changed. */
  apply(built: Built): boolean {
    const was = JSON.stringify(this.state);
    for (const p of this.projects) if (p.id !== 'gelisim') this.state[p.id] = projectDone(p, built);
    this.showState(built);
    return JSON.stringify(this.state) !== was;
  }
  dressed(look: RegionLook): void {
    this.look = look;
    this.fixed = [...this.t.obstacles];
    this.showState({});
  }
  private showState(built: Built): void {
    this.look?.show(this.state, built);
    // Barriers and boulders are only in the way while the place is closed.
    if (!this.look) return;
    const gone = new Set([...(this.state.kopru ? this.look.barrier : []), ...(this.state.heyelan ? this.look.boulders : [])]), all = this.t.obstacles;
    all.length = 0;
    for (const o of this.fixed) all.push(o);
    for (const o of this.look.all) if (!gone.has(o)) all.push(o);
  }

  open(s: number): boolean {
    const w = this.roadAt(s);
    return s - w.from < 60 || w.to - s < 60 || (w.mid !== null && this.role.has(w.id) && Math.abs(s - w.mid) < 60);
  }
  roadAt(s: number): RegionWay { return this.roads.find((o) => s <= o.to + 1) ?? this.roads[this.roads.length - 1]; }
  /** Between two roads of the list there is nothing */
  gap(s: number): boolean { return s < this.roadAt(s).from - 1; }
  /** Metres from here along the road to the nearer of its ends */
  toEnd(s: number): number { const w = this.roadAt(s); return Math.min(s - w.from, w.to - s); }
  /** 0 where roads meet and where goods are set down: no bank beside the way */
  rim(s: number): number {
    const w = this.roadAt(s), on = smooth(40, 62, Math.min(s - w.from, w.to - s));
    return w.mid === null ? on : on * smooth(48, 62, Math.abs(s - w.mid));
  }
  /** Radius of the level ground around a place of a way */
  flatAt(p: Station, kind: K): number {
    const w = this.roads.find((o) => p.s <= o.to + 1)!, e = Math.min(p.s - w.from, w.to - p.s);
    return e < 50 ? this.places.find((q) => q.id === (p.s - w.from < 50 ? w.a : w.b))!.r + 8 - e * 0.5 : this.def.flat(kind);
  }

  // --- ground ------------------------------------------------------------------------------------------------------------------

  campGap(x: number, z: number): number {
    let d = 1e9;
    for (const p of this.places) { const dx = x - p.x, dz = z - p.z, v = Math.sqrt(dx * dx + dz * dz) - p.r - 4; if (v < d) d = v; }
    return d;
  }

  /** The river has cut its bed into whatever lies there: a gorge at the bridge, gentle banks at the fords. */
  carve(x: number, z: number, h: number): number {
    const f = this.river.fix(x, z);
    if (!f || f.d > f.w + 26) return h;
    const bed = bedAt(f, x, z), e = f.d - f.w, b = this.bridge, near = b ? 1 - smooth(20, 70, Math.hypot(x - b.x, z - b.z)) : 0;
    const from = 1.2, to = (f.calm > 0 ? 15 : 13) + (6.2 - 13) * near;
    if (e <= from) return Math.min(h, bed);
    return Math.min(h, bed + (h - bed) * smooth(from, to, e));
  }

  biome(x: number, z: number, b: Biome): void {
    const f = this.river.fix(x, z);
    if (f && f.d < f.w + 9) {
      const e = f.d - f.w + (valueNoise(x * 0.12, z * 0.12) - 0.5) * 5, g = 1 - smooth(1.5, 7, e), tone = valueNoise(x * 0.3, z * 0.3), keep = 1 - g;
      b.grass = b.grass * keep + g * 0.05; b.litter *= keep; b.mud *= keep; b.snow *= keep;
      if (b.ice) b.ice *= keep;
      b.dirt = b.dirt * keep + g * 0.62; b.rock = b.rock * keep + g * (0.42 + 0.18 * tone); b.sand = b.sand * keep + g * (0.22 - 0.16 * tone);
      b.wet = b.wet * keep + g * (0.25 + 0.6 * (1 - smooth(-0.5, 2.5, f.d - f.w)));
    }
    const slick = this.inSlick(x, z);
    if (slick > 0.02) { const keep = 1 - slick; b.grass *= keep; b.litter *= keep; b.snow *= keep; b.rock *= keep; b.sand *= keep; b.mud *= keep; if (b.ice) b.ice *= keep; b.dirt += slick * 1.6; b.wet = Math.max(b.wet, slick); }
    const mire = this.inMire(x, z);
    if (mire > 0.02) {
      const keep = 1 - mire * 0.9;
      b.grass *= keep; b.litter *= keep; b.snow *= keep; b.rock *= keep; b.dirt *= keep;
      if (b.ice) b.ice *= 1 - mire;
      if (this.def.heap === 'sand') { b.sand += mire * 1.2; b.mud += mire * 1.6; } else b.mud += mire * 2.8;
      b.wet = Math.max(b.wet, mire);
    }
    if (!this.state.heyelan) {
      const k = this.heap(x, z);
      if (k > 0.05) {
        const m = Math.min(1, k), what = this.def.heap;
        b.grass *= 1 - m; b.litter *= 1 - m;
        if (what === 'snow') { b.snow += m * 1.7; b.dirt *= 1 - m; b.rock *= 1 - m; } else { b.dirt += m * (what === 'sand' ? 1.1 : 1.8); b.rock += m * 0.5; if (what === 'sand') b.sand += m; }
      }
    }
  }

  /** The landslide: height of the earth that came down (m) */
  private heap(x: number, z: number): number {
    const s = this.slide, dx = x - s.x, dz = z - s.z;
    if (Math.abs(dx) > 48 || Math.abs(dz) > 48) return 0;
    const tx = Math.sin(s.heading), tz = Math.cos(s.heading), u = dx * tx + dz * tz, v = -dx * tz + dz * tx;
    return 3.5 * Math.exp(-((u / 8.5) ** 2) - ((v / 21) ** 2)) * (0.8 + 0.4 * valueNoise(x * 0.16, z * 0.16)) + (valueNoise(x * 0.5, z * 0.5) - 0.4) * 0.6 * Math.exp(-((u / 11) ** 2) - ((v / 22) ** 2));
  }

  /** On the deck of the bridge: metres from its middle along the way, null beside it */
  private onDeck(x: number, z: number, wide: number, long: number): number | null {
    const b = this.bridge, dx = x - b.x, dz = z - b.z;
    if (!this.state.kopru || dx * dx + dz * dz > 900) return null;
    const u = dx * Math.sin(b.heading) + dz * Math.cos(b.heading), v = -dx * Math.cos(b.heading) + dz * Math.sin(b.heading);
    return Math.abs(v) < wide && Math.abs(u) < long ? u : null;
  }

  shape(x: number, z: number, o: NearBase): void {
    const f = this.river.fix(x, z);
    if (f && f.d < f.w + 26) {
      o.height = this.carve(x, z, o.height);
      o.dirtRoad *= 0.06 + 0.94 * smooth(f.w + 1, f.w + 5, f.d);
      if (f.d < f.w + 3.4) o.waterY = f.level;
    }
    const mire = this.inMire(x, z);
    if (mire > 0) { o.height -= 0.24 * mire + 0.1 * mire * (valueNoise(x * 0.9, z * 0.9) - 0.5); o.dirtRoad *= 1 - 0.94 * mire; }
    if (!this.state.heyelan) o.height += this.heap(x, z);
    if (this.onDeck(x, z, 2.6, SPAN + 2) !== null) { o.dirtRoad *= 0.06; o.waterY = this.bridge.y - 5; }
  }

  /** The deck itself lies on the fine grid under the wheels. */
  detail(x: number, z: number, h: number): number {
    if (this.onDeck(x, z, 2.05, SPAN + 1.5) !== null) return this.bridge.y - 0.02;
    // A ramp of earth on both sides, otherwise the end of the deck is a step
    const u = this.onDeck(x, z, 2.6, SPAN + 8);
    return u === null || Math.abs(u) < SPAN + 1.5 ? h : h + (this.bridge.y - 0.02 - h) * (1 - smooth(SPAN + 1.5, SPAN + 8, Math.abs(u)));
  }

  /** False in the river and around the repairs, where no plant may grow */
  grows(x: number, z: number): boolean {
    const f = this.river.fix(x, z);
    return !(f && f.d < f.w + 3) && this.mires.every((m) => Math.hypot(m.x - x, m.z - z) > 8) && this.gates.every((g) => g.need !== 'mudTires' || Math.hypot(g.x - x, g.z - z) > 40) && Math.hypot(this.slide.x - x, this.slide.z - z) >= 26 && Math.hypot(this.bridge.x - x, this.bridge.z - z) >= 46;
  }

  // --- map ---------------------------------------------------------------------------------------------------------------------

  mapData(): KonyaaltiMapJson {
    const route: number[] = [], routeW: number[] = [], routeC: number[] = [], roads: KonyaaltiMapJson['roads'] = [];
    const cut = this.bridge;
    for (const w of this.roads) {
      const S = this.laid.st.filter((p) => p.s >= w.from - 0.01 && p.s <= w.to + 0.01);
      // The bridge is not part of the ground: its road ends at both edges of the gorge.
      const parts = this.role.get(w.id) === 'kopru' ? [S.filter((p) => p.s < cut.s - SPAN), S.filter((p) => p.s > cut.s + SPAN)] : [S];
      for (const part of parts) {
        const pts: number[] = [], ws: number[] = [], cs: number[] = [];
        part.forEach((p, i) => { if (i % 2 && i !== part.length - 1) return; pts.push(p.x, p.y, p.z); ws.push(p.hw); cs.push(p.cb); });
        if (!route.length) { route.push(...pts); routeW.push(...ws); routeC.push(...cs); } else roads.push({ c: 3, w: 2, pts, ws, cs });
      }
    }
    const first = (id: string): number => { const w = this.roads.find((o) => o.a === id), v = w ?? this.roads.find((o) => o.b === id)!; return this.pointAt(w ? w.from + 12 : v.to - 12).heading + (w ? 0 : Math.PI); };
    return {
      meta: { title: this.def.title, source: '', originLat: 0, originLon: 0, totalKm: this.roads.reduce((v, w) => v + w.to - w.from, 0) / 1000, roadCount: this.roads.length, routeVerts: routeW.length, generatedAt: '' },
      dem: this.t.dem, route, routeW, routeC, roads,
      checkpoints: [
        ...this.places.map((p) => { const y = this.t.height(p.x, p.z); return { id: p.id, nameTr: p.name, x: p.x, y, z: p.z, headingRad: first(p.id), distKm: 0, altM: Math.round(y) }; }),
        ...this.sites().map((p) => ({ id: p.id, nameTr: p.name, x: p.x, y: p.y, z: p.z, headingRad: p.heading, distKm: 0, altM: Math.round(p.y), bare: true as const })),
        ...this.mires.map((m, i) => ({ id: `mire-${i}`, nameTr: this.t.sectionAt(m.s).name, x: m.x, y: m.y, z: m.z, headingRad: m.heading, distKm: 0, altM: Math.round(m.y), hidden: true as const })),
        // Where stranded trucks are looked for
        ...this.sections.filter((q) => q.level >= 3).map((q) => { const p = this.pointAt(q.from + 3); return { id: q.id, nameTr: q.name, x: p.x, y: p.y, z: p.z, headingRad: p.heading, distKm: 0, altM: Math.round(p.y), hidden: true as const }; })
      ]
    };
  }
}
