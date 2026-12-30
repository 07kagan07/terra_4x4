import * as THREE from 'three';
import type { PineAssets } from '../render/foliage';
import { CanyonRegion } from './canyonRegion';
import { ForestRegion } from './forestRegion';
import { CANYON_BUTTES, HALF, PARTS, VALLEY_MARKS, wholeName } from './grandLand';
import { makePlan, type Plan } from './grandPlan';
import { GlacierRegion } from './glacierRegion';
import type { Biome, KonyaaltiMapJson, WorldTheme } from './konyaaltiMapWorld';
import { valueNoise, type NearBase } from './nearGround';
import { layGround, layNet, type Built, type Gate, type Place, type Project, type RegionGround, type RegionNet, type RegionWay } from './regionNet';
import { RiverRegion } from './riverRegion';
import type { StreamFix } from './riverValley';
import { TrailCourse, smooth, type Station, type TrailSection } from './trailCourse';
import type { MapId, NavWay } from './worldTypes';

/** The large map. Every part keeps its own ground, plants and rules, moved to its place; here they are put together. */

type FoliageTextures = Parameters<NonNullable<WorldTheme['otherPlants']>>[0];
type Course = TrailCourse & { ways: NavWay[]; look?: string; mapData(): KonyaaltiMapJson; plants?(tex: FoliageTextures): PineAssets };
interface Part { key: string; x: number; z: number; /** Added to all heights */ y: number; net: RegionNet; course: Course; /** Added to the count along its roads */ s: number; /** Added to the number of its repair counters */ slot: number; group: THREE.Object3D | null }
/** Order of the parts: 0 glacier (north-west), 1 valley (north-east), 2 forest (south-west), 3 canyon (south-east) */
const ORDER = [PARTS.b, PARTS.v, PARTS.o, PARTS.k];
const at = (x: number, z: number): number => (x < 0 ? 0 : 1) + (z < 0 ? 0 : 2);
/** Half the width of the strip in which the ground of two parts is mixed */
const SEAM = 40;
/** Half the width of the strip in which soil and plants pass into each other */
const FADE = 170;

/** Shares of the four parts at a place */
const W = [0, 0, 0, 0];
function shares(x: number, z: number, r: number): number[] {
  const e = smooth(-r, r, x), s = smooth(-r, r, z);
  W[0] = (1 - e) * (1 - s); W[1] = e * (1 - s); W[2] = (1 - e) * s; W[3] = e * s;
  return W;
}

export async function makeGrand(step: (text: string) => Promise<void> = async () => {}): Promise<GrandTrail> {
  const G = ORDER.map((p) => layGround(p.def as never) as RegionGround<string>), M = ORDER.map((p) => p.at);
  // The two rivers have to arrive at the border as high as they go on behind it.
  const level = (i: number, z: number): number => G[i].river.pts.reduce((a, b) => (Math.abs(b.z - z) < Math.abs(a.z - z) ? b : a)).level, Y = [0, 0, 0, 150];
  Y[0] = Y[2] + level(2, -HALF) - level(0, HALF);
  Y[1] = Y[3] + level(3, -HALF) - level(1, HALF);
  const ridge = (x: number, z: number, f: number, o: number): number => 1 - Math.abs(valueNoise(x * f + o, z * f - o) * 2 - 1);
  const land = (x: number, z: number): number => {
    const w = [...shares(x, z, 330)], r = Math.sqrt(Math.sqrt(x ** 4 + z ** 4));
    let h = 0;
    for (let i = 0; i < 4; i++) if (w[i] > 1e-4) h += w[i] * (G[i].raw(x - M[i][0], z - M[i][1]) + Y[i]);
    // High ranges all around keep the end of the map out of sight.
    if (r > 3800) { const i = at(x, z); h += smooth(3800, 6600, r) * smooth(60, 900, G[i].far(x - M[i][0], z - M[i][1])) * (380 + 620 * ridge(x, z, 0.00042, 11.3) + 260 * ridge(x, z, 0.0013, 4.1)); }
    return h;
  };
  const parts: Part[] = [], names = ['Buzul', 'Yağmur vadisi', 'Orman', 'Kanyon'];
  let s = 0;
  for (let i = 0; i < 4; i++) {
    await step(`${names[i]} hazırlanıyor… ${i + 1}/4`);
    const [mx, mz] = M[i], own = (x: number, z: number): number => {
      // Deep in the land next door nobody asks this part
      const wx = x + mx, wz = z + mz;
      return (mx < 0 ? wx : -wx) > 300 || (mz < 0 ? wz : -wz) > 300 ? 600 - Y[i] : land(wx, wz) - Y[i];
    }, net = layNet(ORDER[i].def as never, G[i] as never, own) as RegionNet<any>;
    const course = (i === 0 ? new GlacierRegion(net) : i === 1 ? new RiverRegion(net, VALLEY_MARKS) : i === 2 ? new ForestRegion(net)
      : new CanyonRegion(net, { buttes: CANYON_BUTTES, join: (x, z, h) => { const k = 1 - smooth(140, 520, Math.min(x, z) + HALF); return k > 0 ? h + (own(x, z) - h) * k : h; } })) as unknown as Course;
    parts.push({ key: ORDER[i].key, x: mx, z: mz, y: Y[i], net, course, s, slot: i * 6, group: null });
    s += course.length + 1000;
  }
  await step('Dört diyar birleşiyor…');
  return new GrandTrail(parts);
}

/** The roads and repairs of all four parts under one roof, as jobs, maps and signs ask for them */
class GrandNet {
  readonly def = { mapId: 'dort_diyar' as MapId, title: 'Dört Diyar' };
  readonly plan: Plan;
  readonly places: Place[] = [];
  readonly projects: Project[];
  readonly sections: TrailSection[] = [];
  readonly roads: RegionWay[] = [];
  readonly mires: Array<{ s: number; x: number; y: number; z: number; heading: number }> = [];
  readonly gates: Gate[] = [];
  readonly ways: NavWay[] = [];
  built: Built = {};
  hard = 1;
  onChange: () => void = () => {};

  constructor(readonly parts: Part[]) {
    const repairs: Array<{ key: string; p: Project }> = [];
    for (const p of parts) {
      const name = (id: string): string => wholeName(p.key, id);
      for (const q of p.net.places) if (!q.ghost) this.places.push({ ...q, id: name(q.id), x: q.x + p.x, z: q.z + p.z });
      for (const q of p.net.sections) this.sections.push({ ...q, id: p.key + q.id, from: q.from + p.s, to: q.to + p.s });
      for (const w of p.net.roads) this.roads.push({ ...w, id: p.key + w.id, a: name(w.a), b: name(w.b), from: w.from + p.s, to: w.to + p.s, mid: w.mid === null ? null : w.mid + p.s });
      for (const q of p.net.projects) repairs.push({ key: p.key, p: { ...q, needs: q.needs.map((n) => ({ ...n, slot: `b${Number(n.slot.slice(1)) + p.slot}`, from: name(n.from), to: name(n.to) })) } });
    }
    // The town first: it is where everybody begins
    this.places.sort((a, b) => Number(b.id === 'kamp') - Number(a.id === 'kamp'));
    this.plan = makePlan(repairs);
    this.projects = this.plan.projects;
  }

  /** Called when the course has its stations; the parts know theirs already */
  bind(): void {
    for (const p of this.parts) {
      const move = (l: number[]): number[] => l.map((v, i) => v + (i & 1 ? p.z : p.x)), name = (id: string): string => wholeName(p.key, id);
      for (const m of p.net.mires) this.mires.push({ s: m.s + p.s, x: m.x + p.x, y: m.y + p.y, z: m.z + p.z, heading: m.heading });
      for (const g of p.net.gates) this.gates.push({ ...g, s: g.s + p.s, x: g.x + p.x, z: g.z + p.z });
      for (const w of p.net.ways) this.ways.push({ ...w, a: name(w.a), b: name(w.b), pts: move(w.pts), parts: w.parts.map((q) => ({ level: q.level, pts: move(q.pts) })) });
    }
  }

  private of(s: number): Part { let p = this.parts[0]; for (const q of this.parts) if (s >= q.s - 500) p = q; return p; }
  pointAt(s: number, lat = 0): { x: number; z: number; y: number; heading: number } { const p = this.of(s), q = p.net.pointAt(s - p.s, lat); return { x: q.x + p.x, z: q.z + p.z, y: q.y + p.y, heading: q.heading }; }
  roadAt(s: number): RegionWay { return this.roads.find((o) => s <= o.to + 1) ?? this.roads[this.roads.length - 1]; }
  gap(s: number): boolean { return s < this.roadAt(s).from - 1; }
  toEnd(s: number): number { const w = this.roadAt(s); return Math.min(s - w.from, w.to - s); }
  open(s: number): boolean { const p = this.of(s); return p.net.open(s - p.s); }
  rim(s: number): number { const p = this.of(s); return p.net.rim(s - p.s); }
  private here(x: number, z: number): Part { return this.parts[at(x, z)]; }
  inMire(x: number, z: number): number { const p = this.here(x, z); return p.net.inMire(x - p.x, z - p.z); }
  inSlick(x: number, z: number): number { const p = this.here(x, z); return p.net.inSlick(x - p.x, z - p.z); }
  campGap(x: number, z: number): number { let d = 1e9; for (const p of this.places) { const dx = x - p.x, dz = z - p.z, v = Math.sqrt(dx * dx + dz * dz) - p.r - 4; if (v < d) d = v; } return d; }
  free(x: number, z: number): boolean { const p = this.here(x, z); return p.net.free(x - p.x, z - p.z); }

  /** Mended trucks and fuel: the town, the camps with a workshop, filled depots and places at their second stage */
  stations(): string[] {
    const out = new Set(this.parts.flatMap((p) => p.net.stations().map((id) => wholeName(p.key, id))));
    for (const p of this.places) if (this.plan.stage(p.id, this.built) >= 2) out.add(p.id);
    return [...out];
  }
  get bonus(): number { return this.plan.bonus(this.built); }

  apply(built: Built): boolean {
    this.built = built;
    let laid = false;
    for (const p of this.parts) {
      const own: Built = {}, stages: Record<string, number> = {};
      for (let i = 0; i < 6; i++) if (built[`b${i + p.slot}`]) own[`b${i}`] = built[`b${i + p.slot}`];
      for (const q of p.net.places) if (!q.ghost) stages[q.id] = this.plan.stage(wholeName(p.key, q.id), built);
      // Houses first: `apply` makes the list of what stands in the way
      p.net.look?.grow?.(stages);
      if (p.net.apply(own)) laid = true;
    }
    this.onChange();
    return laid;
  }
}

const laid = (parts: Part[]): { st: Station[]; length: number; sections: TrailSection[] } => {
  const st: Station[] = [], sections: TrailSection[] = [];
  for (const p of parts) {
    for (const q of p.net.laid.st) st.push({ ...q, x: q.x + p.x, y: q.y + p.y, z: q.z + p.z, s: q.s + p.s });
    for (const q of p.net.sections) sections.push({ ...q, id: p.key + q.id, from: q.from + p.s, to: q.to + p.s });
  }
  return { st, sections, length: sections[sections.length - 1].to };
};

export class GrandTrail extends TrailCourse {
  readonly mapId: MapId = 'dort_diyar';
  readonly title = 'Dört Diyar';
  readonly dem: KonyaaltiMapJson['dem'] = { minX: -8600, maxX: 8600, minZ: -8600, maxZ: 8600, nx: 250, nz: 250, heights: new Array(250 * 250).fill(700) };
  readonly pines = 21000;
  readonly snowLine: number;
  readonly snowEdge: string;
  readonly lush: string;
  readonly look: string;
  readonly fineWhere: string;
  readonly moreWaters: Array<[number, number]> = [[0x4f7078, 0x18303a], [0x4a4632, 0x241f14], [0x4f9a86, 0x1b5a5c]];
  private readonly whole: GrandNet;
  private readonly foreign = {} as Biome;

  constructor(private readonly parts: Part[]) {
    const net = new GrandNet(parts);
    super(laid(parts), net as unknown as RegionNet);
    this.whole = net;
    net.onChange = () => this.gather();
    const f = (v: number): string => v.toFixed(3), step = (axis: string, r = FADE): string => `smoothstep(${f(-r)}, ${f(r)}, ${axis})`;
    this.snowLine = parts[2].course.snowLine + parts[2].y;
    this.snowEdge = `mix(mix(${f(parts[0].course.snowLine + parts[0].y)}, ${f(this.snowLine)}, ${step('q.y')}), 1600.0, ${step('q.x')})`;
    this.lush = `${step('vGW.x')} * (1.0 - ${step('vGW.z')})`;
    const k = parts[3];
    this.look = `{ float kW = ${step('vGW.x')} * ${step('vGW.z')}; if (kW > 0.004) { vec3 cIn = col, gKW = vGW - vec3(${f(k.x)}, ${f(k.y)}, ${f(k.z)});\n${k.course.look!.replace(/vGW/g, 'gKW')}\ncol = mix(cIn, col, kW); } }`;
    this.fineWhere = parts.map((p) => `(${p.net.fineWhere.replace(/p - vec2\(/g, `p - vec2(${f(p.x)}, ${f(p.z)}) - vec2(`)})`).join(' && ');
  }

  override waterAt(x: number, z: number): StreamFix | null { const p = this.own(x, z), f = p.net.river.fix(x - p.x, z - p.z); if (f) f.level += p.y; return f; }
  get ways(): NavWay[] { return this.whole.ways; }
  stations(): string[] { return this.whole.stations(); }
  override open(s: number): boolean { return this.whole.open(s); }
  readonly shoulder = (x: number, z: number): number | undefined => (x > 0 && z > 0 ? 1.1 : undefined);

  private own(x: number, z: number): Part { return this.parts[at(x, z)]; }
  height(x: number, z: number): number {
    if (Math.abs(x) >= SEAM && Math.abs(z) >= SEAM) { const p = this.own(x, z); return p.course.height(x - p.x, z - p.z) + p.y; }
    const [a, b, c, d] = shares(x, z, SEAM), w = [a, b, c, d];
    let h = 0;
    for (let i = 0; i < 4; i++) if (w[i] > 1e-4) { const p = this.parts[i]; h += w[i] * (p.course.height(x - p.x, z - p.z) + p.y); }
    return h;
  }

  biome(x: number, z: number, y: number, slope: number, b: Biome): void {
    const me = at(x, z), p = this.parts[me], lx = x - p.x, lz = z - p.z;
    p.course.biome(lx, lz, y - p.y, slope, b);
    if (Math.abs(x) > FADE && Math.abs(z) > FADE) return;
    // Next door is another land: its soil comes in patch by patch, but not over the roads and the water of this one
    const f = p.course.fix(lx, lz), r = p.net.river.fix(lx, lz), keep = Math.min(f ? smooth(f.hw + 1, f.hw + 9, f.d) : 1, r ? smooth(r.w + 6, r.w + 16, r.d) : 1);
    if (keep <= 0) return;
    const wob = (valueNoise(x * 0.02 + 3, z * 0.02) - 0.5) * 150 + (valueNoise(x * 0.09, z * 0.09 + 7) - 0.5) * 60, [w0, w1, w2, w3] = shares(x + wob, z - wob, FADE - 100), w = [w0, w1, w2, w3], o = this.foreign, B = b as unknown as Record<string, number>, O = o as unknown as Record<string, number>, own = 1 - (1 - w[me]) * keep;
    if (own > 0.996) return;
    const keys = ['dirt', 'grass', 'mud', 'sand', 'rock', 'wet', 'litter', 'snow', 'ice'];
    for (const k of keys) B[k] = (B[k] ?? 0) * own;
    for (let i = 0; i < 4; i++) {
      const v = w[i] * keep;
      if (i === me || v < 0.004) continue;
      const q = this.parts[i];
      for (const k of keys) O[k] = 0;
      q.course.biome(x - q.x, z - q.z, y - q.y, slope, o);
      for (const k of keys) B[k] += (O[k] ?? 0) * v;
    }
  }

  shape(x: number, z: number, o: NearBase): void {
    const p = this.own(x, z);
    o.height -= p.y; o.waterY -= p.y; o.coarse -= p.y;
    p.course.shape(x - p.x, z - p.z, o);
    o.height += p.y; o.waterY += p.y; o.coarse += p.y;
  }
  detail(x: number, z: number, h: number, d: number): number { const p = this.own(x, z), c = p.course as unknown as { detail?(x: number, z: number, h: number, d: number): number }; return c.detail ? c.detail(x - p.x, z - p.z, h - p.y, d) + p.y : h; }
  /** Whose plants grow here: near a border they reach over it in tongues */
  private plantsOf(x: number, z: number): Part {
    if (Math.abs(x) > 120 && Math.abs(z) > 120) return this.own(x, z);
    return this.own(x + (valueNoise(x * 0.016 + 9, z * 0.016) - 0.5) * 170 + (valueNoise(x * 0.07, z * 0.07 + 4) - 0.5) * 50, z + (valueNoise(x * 0.016, z * 0.016 + 5) - 0.5) * 170 + (valueNoise(x * 0.07 + 8, z * 0.07) - 0.5) * 50);
  }
  cover(x: number, z: number, y: number): number {
    const p = this.own(x, z), q = this.plantsOf(x, z), v = p.course.cover(x - p.x, z - p.z, y - p.y);
    // Roads, water and camps of this side stay free in any case
    return q === p || v < 0 ? v : q.course.cover(x - q.x, z - q.z, y - q.y);
  }
  crag(x: number, z: number): boolean { const p = this.own(x, z), c = p.course as unknown as { crag?(x: number, z: number): boolean }; return c.crag?.(x - p.x, z - p.z) ?? true; }
  salt(x: number, z: number): number { const p = this.parts[3]; return x > 0 && z > 0 ? (p.course as unknown as { salt(x: number, z: number): number }).salt(x - p.x, z - p.z) : 0; }
  campGap(x: number, z: number): number { return this.whole.campGap(x, z); }
  rivers(): Array<{ w: number; pts: number[] }> { return this.parts.map((p) => ({ w: 14, pts: p.net.drawn.pts.filter((_, i) => i % 3 === 0).flatMap((q) => [q.x + p.x, q.z + p.z]) })); }

  otherPlants(tex: FoliageTextures): PineAssets { return this.parts[3].course.plants!(tex); }
  otherAt(x: number, z: number): boolean { return this.plantsOf(x, z) === this.parts[3]; }
  grassTint(x: number, z: number): [number, number, number] {
    const [, v, , k] = shares(x, z, FADE), n = 1 - v - k;
    return [n + v * 0.62 + k * 2.3, n + v * 1.02 + k * 1.35, n + v * 0.6 + k * 1.35];
  }

  override mapData(): KonyaaltiMapJson {
    const roads: KonyaaltiMapJson['roads'] = [], checkpoints: KonyaaltiMapJson['checkpoints'] = [];
    let first: { pts: number[]; ws: number[]; cs: number[] } | null = null, km = 0, n = 0;
    for (const p of this.parts) {
      const d = p.course.mapData(), move = (l: number[]): number[] => l.map((v, i) => v + (i % 3 === 0 ? p.x : i % 3 === 1 ? p.y : p.z));
      const main = { pts: move(d.route), ws: d.routeW!, cs: d.routeC! };
      if (first) roads.push({ c: 3, w: 2, ...main }); else first = main;
      for (const r of d.roads) roads.push({ ...r, pts: move(r.pts) });
      const ghosts = new Set(p.net.places.filter((q) => q.ghost).map((q) => q.id));
      for (const c of d.checkpoints) if (!ghosts.has(c.id) && !c.id.startsWith('mire-')) checkpoints.push({ ...c, id: wholeName(p.key, c.id), x: c.x + p.x, y: c.y + p.y, z: c.z + p.z, altM: Math.round(c.altM + p.y) });
      km += d.meta.totalKm; n += d.meta.roadCount;
    }
    this.whole.mires.forEach((m, i) => checkpoints.push({ id: `mire-${i}`, nameTr: this.sectionAt(m.s).name, x: m.x, y: m.y, z: m.z, headingRad: m.heading, distKm: 0, altM: Math.round(m.y), hidden: true as const }));
    checkpoints.sort((a, b) => Number(b.id === 'kamp') - Number(a.id === 'kamp'));
    return { meta: { title: this.title, source: '', originLat: 0, originLon: 0, totalKm: km, roadCount: n, routeVerts: first!.ws.length, generatedAt: '' }, dem: this.dem, route: first!.pts, routeW: first!.ws, routeC: first!.cs, roads, checkpoints };
  }

  decorate(group: THREE.Group, top: (x: number, z: number) => number, water: THREE.Material): { geos: THREE.BufferGeometry[]; mats: THREE.Material[]; textures: THREE.Texture[] } {
    const { parts } = this;
    const out = { geos: [] as THREE.BufferGeometry[], mats: [] as THREE.Material[], textures: [] as THREE.Texture[] }, more = water.userData.more as THREE.Material[];
    this.parts.forEach((p, i) => {
      const sub = new THREE.Group();
      sub.name = `Part-${p.key}`;
      sub.position.set(p.x, p.y, p.z);
      group.add(sub);
      sub.updateMatrixWorld(true);
      p.net.crossed = (x, z, room) => parts.some((q) => { if (q === p) return false; const f = q.course.fix(x + p.x - q.x, z + p.z - q.z); return f !== null && f.d < f.hw + room; });
      const d = p.course.decorate(sub, (x, z) => top(x + p.x, z + p.z) - p.y, i === 2 ? water : more[i === 3 ? 2 : i]);
      p.group = sub;
      out.geos.push(...d.geos); out.mats.push(...d.mats); out.textures.push(...d.textures);
      for (const t of p.course.edgeTrees) this.edgeTrees.push([t[0] + p.x, t[1] + p.z, t[2], t[3]]);
      for (const a of p.course.winchAnchors) this.winchAnchors.push({ ...a, id: p.key + a.id, position: a.position.clone().add(sub.position) });
    });
    this.gather();
    return out;
  }

  /** Things that stand in the way; the parts change theirs when something is rebuilt */
  private gather(): void {
    this.obstacles.length = 0;
    for (const p of this.parts) for (const o of p.course.obstacles) this.obstacles.push({ ...o, x: o.x + p.x, z: o.z + p.z, yMin: o.yMin + p.y, yMax: o.yMax + p.y });
  }

  /** Only what can be seen from here is drawn */
  showNear(x: number, z: number): void {
    for (const p of this.parts) if (p.group) { const dx = Math.max(0, -x * Math.sign(p.x)), dz = Math.max(0, -z * Math.sign(p.z)); p.group.visible = Math.hypot(dx, dz) < 1500; }
  }
}
