import * as THREE from 'three';
import type { CargoId } from '../game/cargo';
import { valueNoise, type NearBase } from './nearGround';
import { ForestTrail, type Kind } from './forestTrail';
import type { Biome, KonyaaltiMapJson } from './konyaaltiMapWorld';
import { bedAt, type Stream } from './riverValley';
import { PLACES, SPAN, WORK_AT, buildRegion, type Region, type RegionWay } from './regionPlan';
import { dressRegion, type RegionLook } from './regionProps';
import { bell, smooth, type TrailFix, type TrailSection } from './trailCourse';
import type { MapId, NavWay } from './worldTypes';

/** One kind of goods a repair needs. `slot` names the counter the room keeps. */
export interface Need { slot: string; cargo: CargoId; count: number; from: string; to: string }
export interface Project { id: 'kopru' | 'heyelan' | 'depo' | 'kule'; icon: string; name: string; gain: string; done: string; needs: Need[] }
/** What the friends rebuild together, load by load */
export const PROJECTS: Project[] = [
  { id: 'kopru', icon: '🌉', name: 'Yıkık Köprü', gain: 'Kamptan Dağ Köyü\'ne kısa ve kolay yol açılır', done: 'Köprü onarıldı! Dağ Köyü artık çok yakın.', needs: [
    { slot: 'b0', cargo: 'logs', count: 4, from: 'kereste', to: 'kopru-a' }, { slot: 'b1', cargo: 'sand', count: 2, from: 'ocak', to: 'kopru-b' }] },
  { id: 'heyelan', icon: '⛰️', name: 'Heyelan', gain: 'Kereste Kampı ile Yakıt Deposu arasındaki yol açılır', done: 'Heyelan temizlendi! Güney Yolu açık.', needs: [
    { slot: 'b2', cargo: 'barrels', count: 3, from: 'kamp', to: 'heyelan-b' }] },
  { id: 'depo', icon: '⛽', name: 'Boş Yakıt Deposu', gain: 'Güneyde yakıt ve bakım noktası olur', done: 'Depo doldu! Burada artık yakıt ve bakım var.', needs: [
    { slot: 'b3', cargo: 'barrels', count: 4, from: 'koy', to: 'depo' }] },
  { id: 'kule', icon: '📡', name: 'Telsiz Kulesi', gain: 'Bölgedeki bütün işler yüzde 25 fazla kazandırır', done: 'Kule çalışıyor! Bütün işler artık yüzde 25 fazla kazandırıyor.', needs: [
    { slot: 'b4', cargo: 'generator', count: 1, from: 'kamp', to: 'kule' }, { slot: 'b5', cargo: 'crates', count: 2, from: 'kereste', to: 'kule' }] }
];
export type Built = Record<string, number>;
export const projectDone = (p: Project, b: Built): boolean => p.needs.every((n) => (b[n.slot] ?? 0) >= n.count);
export const REGION_SPAWNS: Array<[string, string]> = PLACES.map((p) => [p.id, p.name]);

/** A region of the forest with a camp in the middle and roads in every direction, instead of one way round */
export class ForestRegion extends ForestTrail {
  override readonly mapId: MapId = 'orman_bolgesi';
  override readonly title = 'Orman Bölgesi';
  override readonly pines = 21000;
  readonly river: Stream;
  readonly roads: RegionWay[];
  readonly ways: NavWay[] = [];
  /** Middle of the bridge and of the landslide along the way */
  readonly fineWhere: string;
  readonly bridge: { s: number; x: number; z: number; y: number; heading: number };
  readonly slide: { s: number; x: number; z: number; y: number; heading: number };
  private readonly state = { kopru: false, heyelan: false, depo: false, kule: false };
  private look: RegionLook | null = null;

  constructor(g: Region = buildRegion()) {
    super(g.plan);
    this.river = g.river;
    this.roads = g.ways;
    const mark = (id: string) => { const w = this.roads.find((o) => o.id === id)!; return { s: w.mid!, ...this.pointAt(w.mid!) }; };
    this.bridge = mark('kopru');
    // Wheels roll on raised ground; what is seen under the planks is the river
    const f5 = (v: number): string => v.toFixed(5), q = `p - vec2(${f5(this.bridge.x)}, ${f5(this.bridge.z)})`, a = this.bridge.heading;
    this.fineWhere = `max(abs(dot(${q}, vec2(${f5(Math.sin(a))}, ${f5(Math.cos(a))}))) - ${f5(SPAN + 1.5)}, abs(dot(${q}, vec2(${f5(-Math.cos(a))}, ${f5(Math.sin(a))}))) - 2.3) > 0.0`;
    this.slide = mark('heyelan');
    this.plant();
    this.layWays();
  }

  /** Called while the base class is still building: trees need the river and come afterwards. */
  protected override layTrees(): void { /* see plant() */ }
  protected override layWater(): void {
    for (const q of this.sections) if (q.kind === 'swamp') {
      const len = q.to - q.from;
      for (const [f, lat, r, depth] of [[0.22, 1.2, 11, 0.5], [0.52, -2, 13, 0.66], [0.8, 1, 11, 0.55]]) {
        const p = this.pointAt(q.from + len * f, lat);
        this.pools.push({ x: p.x, z: p.z, r, level: p.y - 0.10, depth, tx: Math.sin(p.heading + f * 5), tz: Math.cos(p.heading + f * 5), long: 1.4 });
      }
    }
  }

  private plant(): void {
    // The base class knows how to line a way with trees; places and repair sites stay free.
    super.layTrees();
    const free = (x: number, z: number): boolean => {
      const w = this.river.fix(x, z);
      return !(w && w.d < w.w + 3) && PLACES.every((p) => Math.hypot(p.x - x, p.z - z) > p.r) && this.sites().every((p) => Math.hypot(p.x - x, p.z - z) > 13) && Math.hypot(this.slide.x - x, this.slide.z - z) > 24 && Math.hypot(this.bridge.x - x, this.bridge.z - z) > 30;
    };
    const keep = this.edgeTrees.filter((t) => free(t[0], t[1]));
    this.edgeTrees.splice(0, this.edgeTrees.length, ...keep);
    this.winchAnchors.splice(0, this.winchAnchors.length, ...this.winchAnchors.filter((a) => free(a.position.x, a.position.z)));
  }

  private sites(): Array<{ id: string; name: string; x: number; z: number; y: number; heading: number }> {
    const one = (id: string, name: string, s: number) => ({ id, name, ...this.pointAt(s) });
    return [one('kopru-a', 'Köprü, kamp tarafı', this.bridge.s - WORK_AT), one('kopru-b', 'Köprü, köy tarafı', this.bridge.s + WORK_AT), one('heyelan-a', 'Heyelan, kuzey', this.slide.s - WORK_AT), one('heyelan-b', 'Heyelan, depo tarafı', this.slide.s + WORK_AT)];
  }

  /** Roads as the maps and the guide see them: cut at the places that can be closed */
  private layWays(): void {
    const line = (from: number, to: number): number[] => { const o: number[] = [], n = Math.max(1, Math.round((to - from) / 12)); for (let i = 0; i <= n; i++) { const p = this.pointAt(from + ((to - from) * i) / n); o.push(p.x, p.z); } return o; };
    const levels = (from: number, to: number): NavWay['parts'] => this.sections.filter((q) => q.to > from + 1 && q.from < to - 1).map((q) => ({ level: q.level, pts: line(Math.max(from, q.from), Math.min(to, q.to)) }));
    for (const w of this.roads) {
      const put = (a: string, b: string, from: number, to: number, shut: (() => boolean) | null = null) => this.ways.push({ a, b, pts: line(from, to), parts: levels(from, to), shut });
      if (w.id === 'kopru' || w.id === 'heyelan') {
        const id = w.id, m = w.mid!;
        put(w.a, `${id}-a`, w.from, m - WORK_AT);
        put(`${id}-a`, `${id}-b`, m - WORK_AT, m + WORK_AT, () => !this.state[id]);
        put(`${id}-b`, w.b, m + WORK_AT, w.to);
      } else put(w.a, w.b, w.from, w.to);
    }
  }

  /** Where trucks are mended and refuelled */
  stations(): string[] { return this.state.depo ? ['kamp', 'koy', 'depo'] : ['kamp', 'koy']; }
  get bonus(): number { return this.state.kule ? 1.25 : 1; }

  /** What has been rebuilt so far; true if the ground has changed. */
  apply(built: Built): boolean {
    const was = JSON.stringify(this.state);
    for (const p of PROJECTS) this.state[p.id] = projectDone(p, built);
    this.showState(built);
    return JSON.stringify(this.state) !== was;
  }
  private showState(built: Built): void {
    this.look?.show(this.state, built);
    // Barriers and boulders are only in the way while the place is closed.
    if (!this.look) return;
    const gone = new Set([...(this.state.kopru ? this.look.barrier : []), ...(this.state.heyelan ? this.look.boulders : [])]), all = this.look.all;
    this.obstacles.splice(0, this.obstacles.length, ...all.filter((o) => !gone.has(o)));
  }

  override open(s: number): boolean {
    const w = this.roadAt(s);
    return s - w.from < 60 || w.to - s < 60 || (w.mid !== null && (w.id === 'kopru' || w.id === 'heyelan') && Math.abs(s - w.mid) < 60);
  }
  roadAt(s: number): RegionWay { return this.roads.find((o) => s <= o.to + 1) ?? this.roads[this.roads.length - 1]; }

  // --- ground ------------------------------------------------------------------------------------------------------------------

  protected override campGap(x: number, z: number): number {
    let d = 1e9;
    for (const p of PLACES) d = Math.min(d, Math.hypot(x - p.x, z - p.z) - p.r - 4);
    return d;
  }

  /** The river has cut its bed into whatever lies there: a gorge at the bridge, gentle banks at the fords. */
  private carve(x: number, z: number, h: number): number {
    const f = this.river?.fix(x, z);
    if (!f || f.d > f.w + 26) return h;
    const bed = bedAt(f, x, z), e = f.d - f.w, b = this.bridge, near = b ? 1 - smooth(20, 70, Math.hypot(x - b.x, z - b.z)) : 0;
    const from = 1.2, to = (f.calm > 0 ? 15 : 13) + (6.2 - 13) * near;
    if (e <= from) return Math.min(h, bed);
    return Math.min(h, bed + (h - bed) * smooth(from, to, e));
  }

  override height(x: number, z: number): number { return this.carve(x, z, super.height(x, z)); }

  override biome(x: number, z: number, y: number, slope: number, b: Biome): void {
    super.biome(x, z, y, slope, b);
    const f = this.river.fix(x, z);
    if (f && f.d < f.w + 9) {
      const e = f.d - f.w + (valueNoise(x * 0.12, z * 0.12) - 0.5) * 5, g = 1 - smooth(1.5, 7, e), tone = valueNoise(x * 0.3, z * 0.3), keep = 1 - g;
      b.grass = b.grass * keep + g * 0.05; b.litter *= keep; b.mud *= keep; b.snow *= keep;
      b.dirt = b.dirt * keep + g * 0.62; b.rock = b.rock * keep + g * (0.42 + 0.18 * tone); b.sand = b.sand * keep + g * (0.22 - 0.16 * tone);
      b.wet = b.wet * keep + g * (0.25 + 0.6 * (1 - smooth(-0.5, 2.5, f.d - f.w)));
    }
    if (!this.state.heyelan) {
      const k = this.heap(x, z);
      if (k > 0.05) { const m = Math.min(1, k); b.dirt += m * 1.8; b.rock += m * 0.5; b.grass *= 1 - m; b.litter *= 1 - m; }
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

  override shape(x: number, z: number, o: NearBase): void {
    super.shape(x, z, o);
    const f = this.river.fix(x, z);
    if (f && f.d < f.w + 26) {
      o.height = this.carve(x, z, o.height);
      o.dirtRoad *= 0.06 + 0.94 * smooth(f.w + 1, f.w + 5, f.d);
      if (f.d < f.w + 3.4) o.waterY = f.level;
    }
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

  protected override edge(q: TrailSection<Kind>, f: TrailFix, x: number, z: number): number {
    if (q.kind === 'ford' || q.kind === 'swamp' || q.kind === 'bridge') return 0;
    // No bank where roads meet and where goods are set down
    const w = this.roadAt(f.s);
    let on = smooth(40, 62, Math.min(f.s - w.from, w.to - f.s)) * smooth(0, 12, f.s - q.from) * (1 - smooth(q.to - q.from - 12, q.to - q.from, f.s - q.from));
    if (w.mid !== null) on *= smooth(48, 62, Math.abs(f.s - w.mid));
    if (on <= 0) return 0;
    const side = f.lat > 0 ? 31.7 : 0, out = f.d - f.hw - 0.75, size = 0.15 + 0.18 * smooth(0.22, 0.72, valueNoise(f.s * 0.06 + side, 9.4 + side)) + 0.07 * (valueNoise(x * 0.8, z * 0.8) - 0.5);
    return on * (-0.13 * (1 - smooth(f.hw - 0.45, f.hw + 0.25, f.d)) + size * bell(out, out < 0 ? 0.55 : 1.0));
  }

  override cover(x: number, z: number, y: number): number {
    const f = this.river.fix(x, z);
    if (f && f.d < f.w + 3) return 0;
    if (Math.hypot(this.slide.x - x, this.slide.z - z) < 26 || Math.hypot(this.bridge.x - x, this.bridge.z - z) < 46) return 0;
    return super.cover(x, z, y);
  }
  crag(x: number, z: number): boolean { return this.cover(x, z, 0) > 0 && this.campGap(x, z) > 9; }

  // --- map ---------------------------------------------------------------------------------------------------------------------

  override mapData(): KonyaaltiMapJson {
    const route: number[] = [], routeW: number[] = [], routeC: number[] = [], roads: KonyaaltiMapJson['roads'] = [];
    const cut = this.bridge;
    for (const w of this.roads) {
      const S = this.st.filter((p) => p.s >= w.from - 0.01 && p.s <= w.to + 0.01);
      // The bridge is not part of the ground: its road ends at both edges of the gorge.
      const parts = w.id === 'kopru' ? [S.filter((p) => p.s < cut.s - SPAN), S.filter((p) => p.s > cut.s + SPAN)] : [S];
      for (const part of parts) {
        const pts: number[] = [], ws: number[] = [], cs: number[] = [];
        part.forEach((p, i) => { if (i % 2 && i !== part.length - 1) return; pts.push(p.x, p.y, p.z); ws.push(p.hw); cs.push(p.cb); });
        if (!route.length) { route.push(...pts); routeW.push(...ws); routeC.push(...cs); } else roads.push({ c: 3, w: 2, pts, ws, cs });
      }
    }
    const first = (id: string): number => { const w = this.roads.find((o) => o.a === id), v = w ?? this.roads.find((o) => o.b === id)!; return this.pointAt(w ? w.from + 12 : v.to - 12).heading + (w ? 0 : Math.PI); };
    return {
      meta: { title: this.title, source: '', originLat: 0, originLon: 0, totalKm: this.roads.reduce((v, w) => v + w.to - w.from, 0) / 1000, roadCount: this.roads.length, routeVerts: routeW.length, generatedAt: '' },
      dem: this.dem, route, routeW, routeC, roads,
      checkpoints: [
        ...PLACES.map((p) => { const y = this.height(p.x, p.z); return { id: p.id, nameTr: p.name, x: p.x, y, z: p.z, headingRad: first(p.id), distKm: 0, altM: Math.round(y) }; }),
        ...this.sites().map((p) => ({ id: p.id, nameTr: p.name, x: p.x, y: p.y, z: p.z, headingRad: p.heading, distKm: 0, altM: Math.round(p.y), bare: true as const })),
        // Where stranded trucks are looked for
        ...this.sections.filter((q) => q.level >= 3).map((q) => { const p = this.pointAt(q.from + 3); return { id: q.id, nameTr: q.name, x: p.x, y: p.y, z: p.z, headingRad: p.heading, distKm: 0, altM: Math.round(p.y), hidden: true as const }; })
      ]
    };
  }

  override decorate(group: THREE.Group, top: (x: number, z: number) => number, water: THREE.Material): { geos: THREE.BufferGeometry[]; mats: THREE.Material[]; textures: THREE.Texture[] } {
    const d = dressRegion(this, this.pools, group, top, water);
    this.look = d;
    this.showState({});
    return d;
  }
}
