import * as THREE from 'three';
import { decorateGlacier } from './glacierProps';
import type { Biome, KonyaaltiMapJson } from './konyaaltiMapWorld';
import { valueNoise, type NearBase } from './nearGround';
import type { RegionNet } from './regionNet';
import { TrailCourse, Heights, bell, clamp, hash, smooth, spawnList, type CourseSpec, type Laid, type Station, type TrailFix, type TrailSection } from './trailCourse';
import type { MapId } from './worldTypes';

/**
 * The winter course: a loop of about fifteen kilometres from a camp in the snow over a ploughed pass and a windy
 * plateau, across a frozen lake and a glacier, down into a thawed valley and back. How far wheels sink into the snow
 * is set by `ice` (see NearBase): hard-trodden, loose or bare ice.
 */

export type Kind = 'plain' | 'flow' | 'ruts' | 'drift' | 'pine' | 'ice' | 'plough' | 'ridge' | 'sastrugi' | 'powder' | 'lift' | 'jumps' | 'lake' | 'moraine'
  | 'crevasse' | 'canyon' | 'firn' | 'avalanche' | 'down' | 'thaw' | 'ford' | 'slush' | 'side' | 'bob' | 'hills' | 'finish' | 'bridge';

export const widthOf: Record<Kind, number> = {
  plain: 2.1, flow: 1.85, ruts: 1.55, drift: 1.7, pine: 1.5, ice: 1.9, plough: 2.4, ridge: 1.7, sastrugi: 1.8, powder: 1.75, lift: 1.8, jumps: 2.4, lake: 4.4, moraine: 1.85,
  crevasse: 1.8, canyon: 2.0, firn: 1.75, avalanche: 1.85, down: 1.9, thaw: 1.6, ford: 2.2, slush: 2.6, side: 1.5, bob: 1.9, hills: 1.55, finish: 1.9, bridge: 2.0
};
export const waveOf: Partial<Record<Kind, [number, number]>> = {
  plain: [0.7, 70], flow: [1.3, 84], ruts: [0.6, 72], drift: [0.7, 90], pine: [1.1, 64], plough: [1.0, 110], ridge: [1.0, 66], sastrugi: [0.8, 95], powder: [0.7, 90], lift: [1.4, 88],
  jumps: [0.4, 110], moraine: [0.7, 60], crevasse: [0.6, 80], canyon: [0.5, 90], firn: [2.0, 62], avalanche: [0.9, 58], down: [1.7, 96], thaw: [0.7, 66], side: [1.0, 74], bob: [1.2, 88], hills: [2.8, 60], finish: [1.2, 90]
};

/** The loop, x and z in metres. North is negative z: pass and plateau, the glacier north-east, the warm valley east. */
const LOOP = [
  0, 0, -260, -90, -500, 20, -760, -110, -1010, -10, -1270, -190, -1400, -470, -1240, -740, -1450, -1000, -1360, -1310, -1580, -1560, -1500, -1900,
  -1240, -2080, -1380, -2380, -1120, -2600, -800, -2520, -560, -2740, -240, -2640, 60, -2800, 340, -2640, 300, -2320, 60, -2080, -160, -1860, -60, -1560,
  240, -1480, 420, -1230, 740, -1180, 900, -1440, 820, -1740, 1020, -1980, 1320, -1960, 1560, -2160, 1860, -2040, 1900, -1720, 1660, -1500, 1760, -1190,
  1480, -1000, 1560, -690, 1270, -560, 1180, -260, 1440, -60, 1300, 230, 990, 180, 760, 400, 470, 260, 210, 330, 78, 74
];

const PLAN: CourseSpec<Kind>['plan'] = [
  ['plain', 'Kış Kampı', 380, 1, 'Isınma turu. Kar sert, 4H yeter.'],
  ['flow', 'Karlı Çamlar', 560, 1, 'Akıcı virajlar. Karda fren uzun sürer.'],
  ['ruts', 'Donmuş İzler', 480, 2, 'İzlerin içi buz. Sırtına çık ya da içinde yavaş git.'],
  ['drift', 'Kar Setleri', 520, 2, 'Yolu kesen setlere hız alarak dik gir.'],
  ['pine', 'Sessiz Orman', 620, 2, 'Dar ve kıvrımlı. Ağaçlara dikkat.'],
  ['ice', 'Cam Buz', 420, 2, 'Buzda gaz ve fren yok, direksiyon yumuşak.'],
  ['plough', 'Kar Duvarları', 1000, 1, 'Kepçenin açtığı geçit. Karşıdan gelene cepte yol ver.'],
  ['ridge', 'Rüzgârlı Sırt', 650, 3, 'Çıplak kaya, iki yan uçurum. 4L, ağır ağır.'],
  ['sastrugi', 'Rüzgâr Dalgaları', 500, 2, 'Çapraz kar dalgaları aracı sallar. Hızını dengele.'],
  ['powder', 'Toz Kar Geçidi', 750, 4, 'Derin toz kar. Lastiği indir, 4L tak, durma.'],
  ['lift', 'Telesiyej Yolu', 480, 1, 'Nefes al, direklerin yanından in.'],
  ['jumps', 'Kayak Pisti', 450, 1, 'Kar rampaları! Havada gazı kes.'],
  ['lake', 'Donmuş Göl', 950, 2, 'Drift zamanı! Gölün tamamı senin.'],
  ['moraine', 'Buzultaşı', 480, 3, '4L. Lastiği taşın üstüne koy.'],
  ['crevasse', 'Buzul Yarıkları', 520, 3, 'Yarıklara dik gir, yoldan çıkma.'],
  ['canyon', 'Buz Kanyonu', 620, 2, 'Buz duvarların arası. Yerde cam buz var.'],
  ['firn', 'Buzul Sırtı', 500, 3, 'Buz tümsekleri. Tepeye hızla, buza gazsız gir.'],
  ['avalanche', 'Çığ Yolu', 380, 3, 'Çığ topakları. 4L, tekerleri yavaş tırmandır.'],
  ['down', 'Uzun İniş', 950, 2, 'Bir kilometre iniş. Motor freni ve HDC.'],
  ['thaw', 'Erimiş Vadi', 600, 3, 'Kar eridi, yol balçık. Gazı kesme.'],
  ['ford', 'Buzul Deresi', 260, 2, 'Sabit hızla gir, suda durma.'],
  ['slush', 'Sulu Kar Çukurları', 470, 4, 'Çukurların kenarını ara. Vinç lazım olabilir.'],
  ['side', 'Yan Yamaç', 360, 3, 'Araç yana yatar. Yavaş git.'],
  ['bob', 'Bob Pisti', 520, 1, 'Kar oluğu. Virajda duvara tırman!'],
  ['hills', 'Kar Tepeleri', 420, 2, 'Çık, in, tekrar çık. Hızını koru.'],
  ['finish', 'Son Sürat', 460, 1, 'Finişe bas!']
];

export const GLACIER_SPAWNS = spawnList(PLAN, 'Kamp (süreli tur)');

// --- land -----------------------------------------------------------------------------------------------------------------

/** Height of the country at chosen places: x, z, metres above the sea */
const HEIGHTS = [
  0, 0, 1100, -500, 0, 1108, -760, -110, 1114, -1200, -120, 1128, -1400, -500, 1142, -1300, -800, 1156, -1430, -1150, 1172, -1540, -1550, 1190, -1480, -1950, 1236, -1280, -2150, 1262, -1360, -2420, 1296,
  -1080, -2640, 1312, -760, -2540, 1310, -420, -2700, 1314, -60, -2740, 1322, 320, -2640, 1318, 310, -2320, 1288, 60, -2060, 1252, -180, -1760, 1230, 40, -1560, 1229, 280, -1420, 1231, 500, -1190, 1240,
  780, -1230, 1256, 900, -1480, 1276, 860, -1780, 1284, 1080, -2000, 1280, 1330, -1980, 1286, 1600, -2160, 1306, 1880, -1950, 1290, 1850, -1700, 1250, 1670, -1470, 1205, 1740, -1190, 1150, 1520, -980, 1095, 1560, -720, 1050,
  1270, -540, 1034, 1180, -270, 1030, 1430, -80, 1046, 1310, 220, 1082, 980, 200, 1088, 740, 390, 1094, 420, 270, 1097, 160, 260, 1099,
  300, -600, 1150, 850, -650, 1170, -600, -800, 1190, -700, -1500, 1235, -500, -2100, 1262, 1150, -1400, 1300, 500, -1900, 1290, 2300, -1300, 1240, 2100, -500, 1130, 1700, 500, 1150, 400, 800, 1150, -700, 600, 1160, -1900, -200, 1230,
  -2050, -1200, 1290, -2100, -2300, 1380, -1300, -3100, 1420, -200, -3300, 1500, 1000, -2800, 1560, 2000, -2800, 1520, 2500, -2100, 1420
];

function land(x: number, z: number): number {
  let sum = 0.0004 * 1330, w = 0.0004;
  for (let i = 0; i < HEIGHTS.length; i += 3) {
    const d = (x - HEIGHTS[i]) ** 2 + (z - HEIGHTS[i + 1]) ** 2;
    if (d > 1.7e6) continue;
    const k = Math.exp(-d / 88200);
    w += k; sum += k * HEIGHTS[i + 2];
  }
  let h = sum / w;
  const far = Math.hypot(x - 200, z + 1300), ridge = (f: number, o: number): number => 1 - Math.abs(valueNoise(x * f + o, z * f - o) * 2 - 1);
  h += (valueNoise(x * 0.0031, z * 0.0031 + 3.1) - 0.5) * 34 + (valueNoise(x * 0.0093 + 1.9, z * 0.0093) - 0.5) * 13;
  // High ranges all around keep the end of the map out of sight; the glacier comes down from the one in the north-east.
  h += smooth(2300, 5600, far) * (430 + 760 * ridge(0.00046, 11.3) + 330 * ridge(0.0014, 4.1));
  h += 520 * Math.exp(-((x - 1250) ** 2 + (z + 3900) ** 2) / 1.1e6);
  return h;
}

const SPEC: CourseSpec<Kind> = {
  loop: LOOP, plan: PLAN, land, widthOf, waveOf,
  gentle: { plain: 0.09, flow: 0.10, ruts: 0.07, drift: 0.05, pine: 0.09, plough: 0.10, ridge: 0.10, sastrugi: 0.05, powder: 0.045, lift: 0.12, jumps: 0.09, moraine: 0.09, crevasse: 0.06, canyon: 0.05, firn: 0.06, avalanche: 0.10,
    down: 0.15, thaw: 0.09, side: 0.10, bob: 0.10, hills: 0.07, finish: 0.10 },
  upTo: { plain: 0.11, flow: 0.13, ruts: 0.09, drift: 0.07, pine: 0.13, plough: 0.13, ridge: 0.18, sastrugi: 0.07, powder: 0.055, lift: 0.13, jumps: 0.10, moraine: 0.13, crevasse: 0.08, canyon: 0.05, firn: 0.13, avalanche: 0.11,
    down: 0.12, thaw: 0.06, side: 0.16, bob: 0.13, hills: 0.17, finish: 0.13 },
  still: ['lake', 'ford', 'slush', 'ice'], upright: ['jumps', 'canyon', 'crevasse', 'powder', 'drift', 'bob']
};
/** What differs between the maps made of this winter land */
export interface GlacierPlan {
  course: CourseSpec<Kind> | Laid<Kind>;
  land: (x: number, z: number) => number;
  /** Northern edge of the fine heights */
  z0: number;
  /** Radius of level ground around a place of the way, 0 = the usual */
  flat: (p: Station, kind: Kind, length: number) => number;
}
const WINTER: GlacierPlan = { course: SPEC, land, z0: -4100, flat: (p, k, length) => (k === 'slush' || k === 'ford' ? 58 : p.s < 90 || p.s > length - 60 ? 70 : 0) };

/** Share of the usual cross-slope: on snow a truck slides down any slope, on rock it does not */
const leanOf: Partial<Record<Kind, number>> = { ridge: 0.7, moraine: 0.7, side: 1, thaw: 0.4, avalanche: 0.3, firn: 0.25, pine: 0.35, plain: 0.3, flow: 0.9, finish: 0.3, ruts: 0.35 };

/** How hard the snow on the way is trodden: 0.45 = 3 cm loose, 0.30 = 12 cm */
const crustOf: Partial<Record<Kind, number>> = { pine: 0.42, sastrugi: 0.435, drift: 0.43, powder: 0.37, avalanche: 0.37, down: 0.42, jumps: 0.43 };
/** Height (m) of the snow thrown up along the way; elsewhere it is bare or level */
const bankOf: Partial<Record<Kind, number>> = {
  plain: 0.35, flow: 0.5, ruts: 0.35, drift: 0.55, pine: 0.4, ice: 0.4, sastrugi: 0.18, powder: 0.42, lift: 0.5, jumps: 0.25, down: 0.55, avalanche: 0.4, hills: 0.4, finish: 0.5, thaw: 0.3, side: 0.2, moraine: 0.2
};
const TREES = new Set<Kind>(['plain', 'flow', 'ruts', 'drift', 'pine', 'ice', 'down', 'thaw', 'ford', 'slush', 'side', 'bob', 'hills', 'finish']);
export const CANYON_H = 10.5;

/** Water, `r` wide and `long` times as far along (tx, tz) */
interface Pool { x: number; z: number; r: number; level: number; depth: number; tx: number; tz: number; long: number }
interface Crack { s: number; skew: number; depth: number }
interface Spot { x: number; z: number; r: number }
/** Place of something large beside the way; `r` metres around it stay free of trees */
export interface Site { x: number; z: number; yaw: number; r: number }
type SiteName = 'hut' | 'groomer' | 'fishing' | 'plane' | 'front' | 'serac' | 'fall';

export class GlacierTrail extends TrailCourse<Kind> {
  readonly mapId: MapId = 'buzul_parkuru';
  readonly title: string = 'Buzul Yaylası';
  readonly dem: KonyaaltiMapJson['dem'];
  readonly pines = 21000;
  /** Trees above this height carry snow */
  readonly snowLine = 1062;
  readonly waterColors: [number, number] = [0x4f7078, 0x18303a];
  readonly pools: Pool[] = [];
  readonly cracks: Crack[] = [];
  readonly drifts: Array<{ s: number; h: number; skew: number }> = [];
  readonly lakeY: number;
  readonly sites: Partial<Record<SiteName, Site>>;
  private readonly outer: Heights;
  private readonly inner: Heights;
  private readonly shore: Array<[number, number]> = [];
  private readonly spots: Record<'ridge' | 'sastrugi' | 'moraine' | 'glacier', Spot>;

  private readonly z0: number;

  constructor(plan = WINTER, net: RegionNet<Kind> | null = null) {
    super(plan.course, net);
    const { st, length } = this, { land } = plan;
    this.z0 = plan.z0;
    const leans = st.map((p) => p.cb * (leanOf[this.sectionAt(p.s).kind] ?? 0.2));
    for (let k = 0; k < 2; k++) for (let i = 1; i + 1 < leans.length; i++) leans[i] = (leans[i - 1] + 2 * leans[i] + leans[i + 1]) / 4;
    st.forEach((p, i) => { p.cb = leans[i]; });

    const at = (k: Kind, r: number): Spot => { const q = this.part(k); if (!q) return { x: 1e6, z: 1e6, r: 1 }; const p = this.pointAt((q.from + q.to) / 2); return { x: p.x, z: p.z, r }; };
    const g0 = at('crevasse', 0), g1 = at('firn', 0);
    this.spots = { ridge: at('ridge', 330), sastrugi: at('sastrugi', 330), moraine: at('moraine', 230), glacier: { x: (g0.x + g1.x) / 2 + 20, z: (g0.z + g1.z) / 2, r: 470 } };
    const lake = this.part('lake');
    this.lakeY = this.pointAt((lake.from + lake.to) / 2).y;
    // In a region the roads to the shore are steeper, so the ice ends before them
    for (let s = lake.from + (net ? 98 : 60); s < lake.to - (net ? 94 : 55); s += 14) { const p = this.pointAt(s); this.shore.push([p.x, p.z]); }

    // `turn` is added to the direction of the way
    const site = (k: Kind, frac: number, lat: number, r: number, turn: number): Site | undefined => { const q = this.part(k); if (!q || (net && k === 'ford')) return undefined; const p = this.pointAt(q.from + (q.to - q.from) * frac, lat); return { x: p.x, z: p.z, r, yaw: p.heading + turn }; };
    // A wall of ice as long as this must not cut the road where it bends
    const clear = (o: Site | undefined, long: number): boolean => { if (!o) return false; for (let k = -long / 2; k <= long / 2; k += 6) for (const e of [4, -4, -10]) { const f = this.fix(o.x + Math.cos(o.yaw) * k + Math.sin(o.yaw) * e, o.z - Math.sin(o.yaw) * k + Math.cos(o.yaw) * e); if (f && f.d < f.hw + 5) return false; } return true; };
    const front = (): Site | undefined => { for (const lat of [40, -40, 55, -55, 70, -70]) for (const at of [0.55, 0.35, 0.75, 0.15, 0.95]) { const o = site('moraine', at, lat, 60, lat > 0 ? Math.PI / 2 : -Math.PI / 2); if (clear(o, 150)) return o; } return undefined; };
    this.sites = {
      hut: site('powder', 0.04, 19, 14, Math.PI / 2 - 0.3), groomer: site('jumps', 0.42, -13, 9, 0.7), fishing: site('lake', 0.36, -30, 14, 0), plane: site('firn', 0.5, 17, 14, 0.5),
      front: net?.def.part ? front() : site('moraine', 0.55, 40, 60, Math.PI / 2), serac: site('firn', 0.12, -36, 24, -Math.PI / 2), fall: site('ford', 0.5, 50, 30, Math.PI / 2)
    };

    this.outer = new Heights(-8000, -9300, 64, 251, land);
    const n = 460, cell = 12, x0 = -2800, z0 = plan.z0, near = new Float32Array(n * n).fill(1e9), who = new Int32Array(n * n);
    for (const [si, p] of st.entries()) {
      const R = 9, ci = Math.round((p.x - x0) / cell), cj = Math.round((p.z - z0) / cell);
      for (let j = Math.max(0, cj - R); j <= Math.min(n - 1, cj + R); j++) for (let i = Math.max(0, ci - R); i <= Math.min(n - 1, ci + R); i++) {
        const d = Math.hypot(x0 + i * cell - p.x, z0 + j * cell - p.z), o = j * n + i;
        if (d < near[o]) { near[o] = d; who[o] = si; }
      }
    }
    this.inner = new Heights(x0, z0, cell, n, (x, z) => {
      const o = Math.round((z - z0) / cell) * n + Math.round((x - x0) / cell), h = land(x, z), d = near[o];
      if (d > 108) return h;
      const p = st[who[o]], q = this.sectionAt(p.s), k = q.kind, lat = clamp((z - p.z) * p.tx - (x - p.x) * p.tz, -30, 30);
      const wide = plan.flat(p, k, length);
      let own = p.y + p.cb * (lat + 0.35 * Math.sign(lat) * Math.max(0, Math.abs(lat) - p.hw - 2)), flat = p.hw + 7, soft = 14;
      if (k === 'lake') flat = 84 * smooth(q.from, q.from + 70, p.s) * (1 - smooth(q.to - 70, q.to, p.s)) + 10;
      else if (wide) flat = Math.max(flat, wide);
      else if (k === 'side') flat = 20;
      // The wind keeps the ridge clear: it falls away on both sides.
      else if (k === 'ridge') { own -= 0.42 * Math.max(0, d - 9) * this.along(q, p.s, 60); flat = 46; soft = 30; }
      else if (k === 'canyon') { own += this.canyonRise(q, p.s) * smooth(5, 11, d); flat = 40; soft = 40; }
      return own + (h - own) * smooth(flat, Math.min(107, flat + soft + Math.abs(h - own) * 2.2), d);
    });
    this.dem = { minX: -8000, maxX: 8000, minZ: -9300, maxZ: 6700, nx: 251, nz: 251, heights: Array.from(this.outer.v) };

    this.layObstacles();
    this.layTrees();
  }

  /** First stretch of a kind; a region does not have them all */
  part(k: Kind): TrailSection<Kind> { return this.sections.find((q) => q.kind === k)!; }

  /** 1 inside a stretch, fading out over `r` metres at both ends */
  private along(q: TrailSection<Kind>, s: number, r: number): number { return smooth(q.from, q.from + r, s) * (1 - smooth(q.to - r, q.to, s)); }
  private canyonRise(q: TrailSection<Kind>, s: number): number { return this.along(q, s, 70) * (CANYON_H + 3 * (valueNoise(s * 0.021, 3.7) - 0.5)); }

  height(x: number, z: number): number {
    const e = Math.min(x + 2700, 2650 - x, z - this.z0 - 100, this.z0 + 5450 - z);
    if (e <= 0) return this.outer.at(x, z);
    const h = this.inner.at(x, z);
    return e >= 200 ? h : this.outer.at(x, z) + (h - this.outer.at(x, z)) * smooth(0, 200, e);
  }

  // Colour and shape of a point are asked for one after the other.
  private lastX = NaN;
  private lastZ = NaN;
  private lastFix: TrailFix | null = null;
  override fix(x: number, z: number): TrailFix | null {
    if (x !== this.lastX || z !== this.lastZ) { this.lastFix = super.fix(x, z); this.lastX = x; this.lastZ = z; }
    return this.lastFix;
  }

  private layObstacles(): void {
    for (const q of this.sections) {
      const len = q.to - q.from;
      if (q.kind === 'ford') {
        if (this.net) continue;
        const p = this.pointAt((q.from + q.to) / 2), tx = Math.sin(p.heading), tz = Math.cos(p.heading);
        this.pools.push({ x: p.x, z: p.z, r: 13, level: p.y - 0.10, depth: 0.50, tx: -tz, tz: tx, long: 5 });
      } else if (q.kind === 'slush') {
        for (const [f, lat, r, depth] of [[0.10, 1.4, 8, 0.45], [0.25, -1.8, 10, 0.60], [0.41, 1.8, 11, 0.62], [0.57, -1.6, 9, 0.58], [0.73, 1.5, 12, 0.53], [0.89, -1.4, 8, 0.48]]) {
          const p = this.pointAt(q.from + len * f, lat);
          this.pools.push({ x: p.x, z: p.z, r, level: p.y - 0.08, depth, tx: Math.sin(p.heading + f * 4), tz: Math.cos(p.heading + f * 4), long: 1.4 });
        }
      } else if (q.kind === 'crevasse') {
        for (let s = q.from + 34, i = 0; s < q.to - 24; s += 24 + hash(i, 3) * 13, i++) this.cracks.push({ s, skew: (hash(i, 4) - 0.5) * 0.7, depth: 0.42 + hash(i, 5) * 0.2 });
      } else if (q.kind === 'drift') {
        for (let s = q.from + 30, i = 0; s < q.to - 20; s += 25 + hash(i, 13) * 14, i++) this.drifts.push({ s, h: 0.38 + hash(i, 14) * 0.27, skew: (hash(i, 15) - 0.5) * 0.8 });
      }
    }
  }

  private layTrees(): void {
    let anchor = 0;
    for (let s = 30, i = 0; s < this.length - 25; s += 5.5) for (const side of [-1, 1]) {
      i++;
      const q = this.sectionAt(s);
      if (this.gap(s) || !TREES.has(q.kind) || hash(i, 1) < (q.kind === 'pine' ? 0.12 : 0.36)) continue;
      const along = s + hash(i, 2) * 4, p = this.pointAt(along, side * (this.widthAt(along) + (q.kind === 'bob' ? 3.6 : 2.2) + hash(i, 3) ** 1.6 * 14)), f = this.fix(p.x, p.z);
      if ((f && f.d < f.hw + 2) || this.pools.some((o) => this.inPool(o, p.x, p.z) > -0.1) || this.campGap(p.x, p.z) < 0 || this.shoreGap(p.x, p.z) < 6 || this.atSite(p.x, p.z) || (this.net && !this.net.free(p.x, p.z))) continue;
      this.edgeTrees.push([p.x, p.z, hash(i, 5) * 6.28, 0.7 + hash(i, 6) * 0.62]);
      if (s > anchor && q.level >= 2 && f && f.d < 12) {
        this.winchAnchors.push({ id: `tree-${i}`, position: new THREE.Vector3(p.x, this.height(p.x, p.z) + 0.9, p.z), kind: 'tree' });
        anchor = s + (q.level >= 3 ? 11 : 24);
      }
    }
  }

  private atSite(x: number, z: number): boolean { for (const k in this.sites) { const o = this.sites[k as SiteName]!; if (o && (x - o.x) ** 2 + (z - o.z) ** 2 < o.r * o.r) return true; } return false; }

  /** Distance to the open camp ground, negative inside */
  campGap(x: number, z: number): number { return Math.hypot(x - 62, z - 14) - 52; }

  /** Distance to the shore of the lake, negative on the ice */
  shoreGap(x: number, z: number): number {
    const L = this.shore;
    let best = 1e9;
    for (let i = 0; i < L.length; i++) { const d = (x - L[i][0]) ** 2 + (z - L[i][1]) ** 2; if (d < best) best = d; if (i === 0 && d > 1.5e6) return 999; }
    return Math.sqrt(best) - 66 - 22 * valueNoise(x * 0.02 + 3, z * 0.02);
  }

  /** 1 in the middle of a pool, 0 at its shore, negative outside */
  private inPool(p: Pool, x: number, z: number): number {
    const dx = x - p.x, dz = z - p.z, u = (dx * p.tx + dz * p.tz) / p.long, v = -dx * p.tz + dz * p.tx;
    return 1 - Math.hypot(u, v) / p.r - (valueNoise(x * 0.17, z * 0.17) - 0.5) * 0.35;
  }

  private in(k: keyof GlacierTrail['spots'], x: number, z: number): number {
    const o = this.spots[k], d = Math.hypot(x - o.x, z - o.z);
    return d > o.r * 1.3 ? 0 : 1 - smooth(o.r * 0.65, o.r, d + (valueNoise(x * 0.011, z * 0.011) - 0.5) * o.r * 0.5);
  }

  /** Bare ice on the way: 0..1 */
  private glare(q: TrailSection<Kind>, f: TrailFix, x: number, z: number): number {
    const v = f.s - q.from, n = valueNoise(x * 0.075 + 4.1, z * 0.075 + 8.8);
    switch (q.kind) {
      case 'ice': return smooth(0.36, 0.44, n);
      case 'canyon': return smooth(0.50, 0.57, n);
      case 'firn': return smooth(0.58, 0.64, n);
      case 'crevasse': return smooth(0.64, 0.70, n);
      case 'ruts': return smooth(0.42, 0.55, valueNoise(f.s * 0.05, 6.6)) * bell(Math.abs(f.lat - this.rutLine(v, f.hw)) - 0.83, 0.38);
      default: return 0;
    }
  }

  private rutLine(v: number, hw: number): number { return Math.sin(v * 0.045) * Math.max(0.2, hw - 1.2) * 0.9; }

  biome(x: number, z: number, y: number, slope: number, b: Biome): void {
    const n1 = valueNoise(x * 0.021, z * 0.021), n2 = valueNoise(x * 0.083 + 9.1, z * 0.083), patch = smooth(0.32, 0.68, n1 * 0.6 + n2 * 0.4), rocky = smooth(0.46, 0.80, slope + (valueNoise(x * 0.0065 + 2.2, z * 0.0065) - 0.5) * 0.34 + (n1 - 0.5) * 0.40);
    const wind = this.in('ridge', x, z), stones = this.in('moraine', x, z), ice = this.in('glacier', x, z);
    // What lies under the snow: wet meadow and forest soil in the valley, gravel and rock higher up
    const high = smooth(1090, 1220, y);
    b.litter = (0.62 - patch * 0.35) * (1 - high); b.grass = (0.16 + patch * 0.42) * (1 - high); b.dirt = 0.22 + high * 0.35; b.rock = 0.1 + high * 0.55 + rocky * 1.1;
    b.mud = b.sand = b.wet = 0;
    const bog = smooth(0.60, 0.76, valueNoise(x * 0.034 + 41.7, z * 0.034 - 13.2)) * (1 - smooth(0.12, 0.24, slope)) * (1 - high);
    b.mud = bog * 1.2; b.wet = 0.25 * (1 - high) + bog * 0.7;
    // Snow: gone from the valley floor and from steep rock, blown off the ridge, thin among the stones
    let snow = smooth(1036, 1082, y + (n1 - 0.5) * 46 + (n2 - 0.5) * 22) * (1 - rocky * 0.85);
    if (wind > 0) snow *= 1 - wind * smooth(0.30, 0.52, n2 * 0.55 + n1 * 0.45) * 0.96;
    if (stones > 0) { snow *= 1 - stones * smooth(0.28, 0.48, n2) * 0.85; b.rock += stones * 0.9; b.dirt *= 1 - stones * 0.5; }
    // Wind crust: bluish, firmer
    let crust = 0.10 + 0.26 * smooth(0.3, 0.75, n1) + (n2 - 0.5) * 0.08;
    if (ice > 0) { crust += (0.40 + 0.5 * smooth(0.50, 0.62, n1 * 0.4 + n2 * 0.6) - crust) * ice; snow = Math.max(snow, ice); }
    const gap = this.shoreGap(x, z);
    if (gap < 8) {
      const on = smooth(3, -3, gap), swept = smooth(0.30, 0.42, valueNoise(x * 0.027 + 7, z * 0.045) * 0.7 + n2 * 0.3);
      crust += (0.36 + 0.55 * swept - crust) * on; snow += (1 - snow) * on;
    }
    const camp = 1 - smooth(-14, 4, this.campGap(x, z));
    if (camp > 0) { crust += (0.44 - crust) * camp; b.dirt += camp * 0.3; }

    const f = this.fix(x, z);
    let track = 0;
    if (f && f.d < f.hw + 5) {
      const q = this.sectionAt(f.s), k = this.strength(q, f, 0.7), on = 1 - smooth(f.hw - 0.2, f.hw + 1.2, f.d), lanes = bell(Math.abs(f.lat) - 0.85, 0.42);
      b.dirt += on * 1.2; b.grass *= 1 - on * 0.85; b.litter *= 1 - on * 0.8; b.mud *= 1 - on; b.wet *= 1 - on * 0.6;
      if (q.kind !== 'lake') crust += ((crustOf[q.kind] ?? 0.445) - crust) * on;
      // Two darker lanes where most wheels have run
      if (q.kind !== 'lake') track = on * (0.10 + 0.30 * lanes) * (q.kind === 'powder' || q.kind === 'canyon' || q.kind === 'crevasse' || q.kind === 'firn' ? 0.6 : 1) * (0.6 + 0.8 * n2);
      if (k > 0) {
        if (q.kind === 'ruts') { snow *= 1 - 0.62 * k; b.dirt += 0.5 * k; }
        else if (q.kind === 'ridge' || q.kind === 'moraine') { snow *= 1 - 0.92 * k * smooth(0.12, 0.28, n2); b.rock += 1.1 * k; }
        else if (q.kind === 'thaw' || q.kind === 'slush') {
          const m = q.kind === 'slush' ? 1 : 0.4 + 0.6 * smooth(0.25, 0.6, valueNoise(f.s * 0.045, 3.3));
          snow *= 1 - 0.7 * k; b.mud += m * k * 2.2; b.wet = Math.max(b.wet, k * 0.95); b.dirt *= 1 - m * k * 0.7;
        } else if (q.kind === 'side') { snow *= 1 - 0.85 * k; b.rock += 0.35 * k; }
        else if (q.kind === 'drift') for (const o of this.drifts) crust += (0.12 - crust) * k * bell(f.s - o.s - o.skew * f.lat, 1.9);
        else if (q.kind === 'powder') crust -= 0.065 * k * smooth(0.50, 0.78, valueNoise(x * 0.055 + 2, z * 0.055)) * smooth(60, 160, f.s - q.from);
        const g = this.glare(q, f, x, z) * k;
        if (g > 0) { crust += (0.92 - crust) * g; if (q.kind !== 'ruts') snow = Math.max(snow, g); }
      }
    }
    if (f) {
      // Blue walls of the canyon and of the crevasses
      const q = this.sectionAt(f.s), out = f.d - f.hw;
      if (q.kind === 'canyon' && out > 0.6) { const k = this.along(q, f.s, 50) * smooth(1.4, 2.4, out) * (1 - smooth(7, 13, out)); crust += (0.85 - crust) * k; snow = Math.max(snow, k); }
      else if (q.kind === 'crevasse' && out > 0) for (const o of this.cracks) crust = Math.max(crust, 0.9 * bell(f.s - o.s - o.skew * f.lat, 1.5) * smooth(0, 2, out));
    }
    for (const p of this.pools) {
      if (Math.abs(p.x - x) > 100 || Math.abs(p.z - z) > 100) continue;
      const u = this.inPool(p, x, z), k = smooth(-0.6, 0.05, u);
      if (k <= 0) continue;
      b.wet = Math.max(b.wet, k); b.grass *= 1 - k * 0.7; b.litter *= 1 - k;
      if (p.long > 3) { b.rock += k * 1.1; b.dirt += k * 0.6; } else b.mud += k * 1.4;
      // A rim of old snow round the water
      snow = snow * (1 - smooth(-0.25, 0, u)) + 0;
    }
    snow = clamp(snow, 0, 1);
    const keep = 1 - snow;
    b.dirt = b.dirt * keep + track * snow;
    b.grass *= keep; b.litter *= keep; b.mud *= 1 - snow * 0.9; b.wet *= keep; b.rock *= 1 - snow * 0.93;
    b.snow = snow * 1.7;
    // Ice also lies on frozen soil, as in the old ruts.
    b.ice = crust > 0.5 ? crust : crust * smooth(0.1, 0.6, snow);
  }

  /** Everything the wheels should notice. `o.height` holds the plain way or hillside. */
  shape(x: number, z: number, o: NearBase): void {
    const f = this.fix(x, z), ice = o.ice ?? 0;
    // Never quite zero on the way: a road without any dirt counts as tarmac.
    o.dirtRoad *= 0.06 + 0.94 * (1 - smooth(0.05, 0.5, o.snow + ice)) * (1 - smooth(0.4, 1.2, o.mud));
    const ripple = this.in('sastrugi', x, z);
    if (ripple > 0) {
      // Frozen waves of snow, steep on the lee side, running askew across everything
      const u = x * 0.93 + z * 0.36 + valueNoise(x * 0.09, z * 0.09) * 5, c = u / 5.6 - Math.floor(u / 5.6), on = f && f.d < f.hw + 0.8;
      o.height += ripple * (on ? 0.14 : 0.27) * (c < 0.72 ? smooth(0, 0.72, c) : 1 - smooth(0.72, 1, c)) * (0.45 + 0.75 * valueNoise(x * 0.13 + 6, z * 0.13)) - ripple * 0.06;
    }
    const gap = this.shoreGap(x, z);
    if (gap < 8) {
      const k = smooth(7, 0, gap), n = valueNoise(x * 0.028 + 1.5, z * 0.028);
      // Two plates of ice press against each other here and there.
      o.height += (this.lakeY + 0.13 * bell(n - 0.5, 0.014) * smooth(0, -12, gap) - o.height) * k;
    }
    if (f) {
      const q = this.sectionAt(f.s), v = f.s - q.from, out = f.d - f.hw;
      if (q.kind === 'plough' && out > 0.2) {
        // Snow stacked up by the plough: a wall with a broken edge
        const side = f.lat > 0 ? 17.3 : 0, w = out + (valueNoise(f.s * 0.35 + side, 2.2) - 0.5) * 0.5, H = 1.75 + 0.7 * (valueNoise(f.s * 0.06 + side, 5.1) - 0.5) + 0.35 * (valueNoise(x * 0.7, z * 0.7) - 0.5);
        o.height += H * this.along(q, f.s, 40) * smooth(0.35, 1.35, w) * (1 - smooth(4, 13, out));
      } else if (q.kind === 'canyon' && out > 0.3) {
        const side = f.lat > 0 ? 23.1 : 0, w = out + (valueNoise(f.s * 0.09 + side, 1.1) - 0.5) * 2.0 + (valueNoise(f.s * 0.45 + side, 7.7) - 0.5) * 0.9, rise = this.canyonRise(q, f.s);
        const wall = this.pointAt(f.s).y + 0.55 * smooth(0.1, 1.8, out) + rise * (0.62 * smooth(1.4, 3.6, w) + 0.38 * smooth(4.0, 6.2, w)) + 0.5 * (valueNoise(x * 0.5, z * 0.5) - 0.5) * smooth(1.4, 3, w);
        o.height += (wall - o.height) * this.along(q, f.s, 30) * (1 - smooth(8, 14, out));
      } else if (q.kind === 'crevasse') {
        for (const c of this.cracks) {
          const u = f.s - c.s - c.skew * f.lat;
          if (u > 6 || u < -6) continue;
          // A snow bridge has sagged into the crack on the way; beside it the ice stands open.
          const open = smooth(0.4, 4, out) * (1 - smooth(13, 18, f.d));
          o.height -= (c.depth * (1 - open) + 2.4 * open) * Math.exp(-((u / (0.95 + 0.35 * open)) ** 2));
        }
      }
      if (f.d < f.hw + 4) {
        const k = this.strength(q, f);
        if (k > 0) o.height += k * this.feature(q, f, v, x, z);
        o.height += this.edge(q, f, x, z);
      }
    }
    for (const p of this.pools) {
      if (Math.abs(p.x - x) > 100 || Math.abs(p.z - z) > 100) continue;
      const k = this.inPool(p, x, z);
      if (k < -0.7) continue;
      const bed = p.level - p.depth * smooth(0, 0.55, k) + 0.02;
      o.height += (Math.min(bed + 0.10 * (1 - smooth(0, 0.2, k)), o.height) - o.height) * smooth(-0.55, 0.02, k);
      if (k > -0.25) o.waterY = p.level;
    }
  }

  /** Trodden way with snow, and in the valley soil, thrown up on both sides */
  private edge(q: TrailSection<Kind>, f: TrailFix, x: number, z: number): number {
    const top = bankOf[q.kind];
    if (!top) return 0;
    const on = this.rim(f.s) * smooth(q.from, q.from + 12, f.s) * (1 - smooth(q.to - 12, q.to, f.s));
    if (on <= 0) return 0;
    const side = f.lat > 0 ? 31.7 : 0, size = top * (0.5 + 0.75 * smooth(0.22, 0.72, valueNoise(f.s * 0.06 + side, 9.4 + side))) + 0.09 * (valueNoise(x * 0.8, z * 0.8) - 0.5);
    const out = f.d - f.hw - 0.8;
    return on * (-0.12 * (1 - smooth(f.hw - 0.45, f.hw + 0.25, f.d)) + size * Math.exp(-((out / (out < 0 ? 0.55 : 1.2)) ** 2)));
  }

  private feature(q: TrailSection<Kind>, f: TrailFix, v: number, x: number, z: number): number {
    const lat = f.lat;
    switch (q.kind) {
      case 'ruts': {
        const w = this.rutLine(v, f.hw);
        return -0.21 * (bell(lat - 0.83 - w, 0.3) + bell(lat + 0.83 - w, 0.3)) * (0.6 + 0.4 * valueNoise(v * 0.08, 1.7)) + 0.07 * bell(lat - w, 0.4);
      }
      case 'drift': {
        let h = 0;
        for (const o of this.drifts) { const u = f.s - o.s - o.skew * lat; if (u > -6 && u < 6) h += o.h * Math.exp(-((u / (u < 0 ? 1.9 : 1.25)) ** 2)) * (0.8 + 0.4 * valueNoise(x * 0.5, z * 0.5)); }
        return h;
      }
      case 'pine': return 0.13 * (1 - Math.cos((v * 6.2832) / 9.5)) * smooth(0.3, 0.6, valueNoise(v * 0.012, 4.7)) - 0.05;
      case 'ridge': {
        // Bedrock in slabs: low steps askew to the way
        const u = v * 0.86 + lat * 0.5 + valueNoise(x * 0.12, z * 0.12) * 4, c = u / 6.5, i = Math.floor(c), t = c - i, a = hash(i, 21) * 0.2, b = hash(i + 1, 21) * 0.2;
        return a + (b - a) * smooth(0.82, 1, t) + (valueNoise(x * 0.8, z * 0.8) - 0.5) * 0.12 - 0.1;
      }
      case 'moraine': return this.lumps(x, z, 1.8, 0.45, 0.95, 0.10, 0.34) * (lat > 0 ? 0.72 : 1);
      case 'avalanche': return this.lumps(x, z, 2.7, 0.8, 1.5, 0.12, 0.44) + (valueNoise(x * 0.35, z * 0.35) - 0.5) * 0.22;
      case 'jumps': {
        const c = v % 78, top = 0.55 + 0.6 * hash(Math.floor(v / 78), 9);
        return top * smooth(12, 23, c) * (1 - smooth(29, 45, c));
      }
      case 'powder': return 0.20 * smooth(0.5, 0.78, valueNoise(x * 0.055 + 2, z * 0.055)) * smooth(60, 160, v) + 0.10 * (valueNoise(x * 0.3, z * 0.3) - 0.5);
      case 'firn': return 0.26 * (valueNoise(x * 0.16 + 3, z * 0.16) - 0.5) + 0.12 * (valueNoise(x * 0.42, z * 0.42) - 0.5);
      case 'thaw': return -0.10 * smooth(0.35, 0.7, valueNoise(f.s * 0.045, 3.3)) - 0.10 * (bell(lat - 0.85, 0.3) + bell(lat + 0.85, 0.3)) * valueNoise(f.s * 0.06, 8.8);
      case 'slush': return (valueNoise(x * 0.4, z * 0.4) - 0.6) * 0.32;
      case 'side': return (valueNoise(x * 0.7, z * 0.7) - 0.5) * 0.10;
      // A chute of pressed snow: its sides carry the truck round the bends.
      case 'bob': return 1.15 * Math.max(0, (Math.abs(lat) - 0.7) / (f.hw + 0.4)) ** 2 - 0.05;
      case 'down': return -0.06 * (bell(lat - 0.85, 0.32) + bell(lat + 0.85, 0.32));
      default: return 0;
    }
  }

  /** Rounded blocks, one per cell of `C` metres, with a gap here and there */
  private lumps(x: number, z: number, C: number, r0: number, r1: number, h0: number, h1: number): number {
    let h = 0;
    const cx = Math.floor(x / C), cz = Math.floor(z / C);
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const a = cx + i, b = cz + j;
      if (hash(a + 7, b) < 0.25) continue;
      const d = Math.hypot(x - (a + 0.2 + hash(a, b + 3) * 0.6) * C, z - (b + 0.2 + hash(a, b + 5) * 0.6) * C) / (r0 + hash(a, b) * (r1 - r0));
      if (d < 1) h = Math.max(h, (h0 + (h1 - h0) * hash(a, b + 9)) * Math.sqrt(1 - d * d));
    }
    return h;
  }

  /** Share of tree places that carry a tree; below 0 no rock may stand there either */
  cover(x: number, z: number, y: number): number {
    if (this.campGap(x, z) < 3 || this.shoreGap(x, z) < 10 || this.pools.some((p) => Math.abs(p.x - x) < 100 && Math.abs(p.z - z) < 100 && this.inPool(p, x, z) > -0.35)) return -1;
    const open = Math.max(this.in('ridge', x, z), this.in('sastrugi', x, z), this.in('moraine', x, z), this.in('glacier', x, z));
    if (open > 0.3 || this.atSite(x, z)) return -1;
    return (0.30 + valueNoise(x * 0.008 + 5.5, z * 0.008) * 0.9) * (1 - smooth(1195, 1275, y + (valueNoise(x * 0.01, z * 0.01) - 0.5) * 50) * 0.97) * (1 - open);
  }

  decorate(group: THREE.Group, top: (x: number, z: number) => number, water: THREE.Material): { geos: THREE.BufferGeometry[]; mats: THREE.Material[]; textures: THREE.Texture[] } {
    return decorateGlacier(this, group, top, water);
  }
}
