import { valueNoise } from './nearGround';
import { Stream } from './riverValley';
import { Heights, clamp, layCourse, smooth, type CourseSpec, type Laid, type Station, type TrailSection } from './trailCourse';
import { waveOf, widthOf, type ForestPlan, type Kind } from './forestTrail';

/** The forest region: places, the roads between them, the river and the land they lie in. */

export interface Place { id: string; name: string; x: number; z: number; /** Radius of the clearing */ r: number }
export const PLACES: Place[] = [
  { id: 'kamp', name: 'Kamp', x: 0, z: 0, r: 46 },
  { id: 'kereste', name: 'Kereste Kampı', x: -1200, z: -200, r: 30 },
  { id: 'depo', name: 'Yakıt Deposu', x: -300, z: 1150, r: 30 },
  { id: 'koy', name: 'Dağ Köyü', x: 1300, z: 200, r: 38 },
  { id: 'ocak', name: 'Taş Ocağı', x: 1150, z: -950, r: 34 },
  { id: 'kule', name: 'Telsiz Kulesi', x: -500, z: -1500, r: 28 }
];
type Row = [Kind, string, number, 1 | 2 | 3 | 4, string];
interface WayPlan { id: string; a: string; b: string; name: string; via: number[]; plan: Row[]; /** Where it meets the river: after how many rows, how (m) */ cross?: { after: number; kind: 'ford' | 'bridge'; half: number; name: string; level: 1 | 2 | 3 | 4 } }
/** Every goal can be reached at least two ways: a long easy one, or a short hard one */
const WAYS: WayPlan[] = [
  { id: 'dere', a: 'kamp', b: 'depo', name: 'Dere Yolu', via: [-120, 330, 60, 600, -190, 850], plan: [['flow', 'Dere Yolu', 520, 1, ''], ['mud', 'Söğütlü Çamur', 380, 2, ''], ['flow', 'Depo Virajları', 460, 1, '']] },
  { id: 'gecit', a: 'depo', b: 'koy', name: 'Geniş Geçit Yolu', via: [0, 1010, 320, 890, 610, 960, 800, 700, 1140, 560], plan: [['flow', 'Aşağı Vadi', 500, 1, ''], ['flow', 'Çayır Yolu', 460, 1, ''], ['whoops', 'Zıpzıp Koru', 300, 1, ''], ['hills', 'Bağ Tepeleri', 380, 2, ''], ['flow', 'Köy Altı', 360, 1, '']], cross: { after: 1, kind: 'ford', half: 34, name: 'Geniş Geçit', level: 2 } },
  { id: 'yamac', a: 'koy', b: 'ocak', name: 'Yamaç Yolu', via: [1500, -80, 1340, -400, 1470, -700], plan: [['flow', 'Köy Çıkışı', 380, 1, ''], ['side', 'Yamaç Geçidi', 360, 3, ''], ['flow', 'Meşelik', 320, 1, ''], ['rocks', 'Ocak Kayaları', 170, 3, ''], ['plain', 'Ocak Girişi', 160, 1, '']] },
  { id: 'karlik', a: 'ocak', b: 'kule', name: 'Karlık Yolu', via: [1060, -1290, 830, -1440, 590, -1500, 300, -1430, 40, -1640, -240, -1470], plan: [['climb', 'Kuzey Tırmanışı', 330, 3, ''], ['flow', 'Çamlık Sırtı', 330, 1, ''], ['snow', 'Kar Sınırı', 420, 2, ''], ['deepsnow', 'Karlık', 460, 4, ''], ['snow', 'Kule Yolu', 220, 2, '']], cross: { after: 2, kind: 'ford', half: 28, name: 'Buzlu Geçit', level: 2 } },
  { id: 'orman', a: 'kule', b: 'kereste', name: 'Orman Yolu', via: [-850, -1470, -1150, -1200, -960, -860, -1300, -590], plan: [['snow', 'Kule İnişi', 330, 2, ''], ['icedown', 'Karlı İniş', 420, 3, ''], ['flow', 'Çam Virajları', 480, 1, ''], ['twist', 'Çapraz Çukurlar', 190, 2, ''], ['flow', 'Kesim Yolu', 360, 1, '']] },
  { id: 'tomruk', a: 'kereste', b: 'kamp', name: 'Tomruk Yolu', via: [-900, 10, -600, -170, -300, 60], plan: [['plain', 'Tomruk Yolu', 420, 1, ''], ['mud', 'Tomruk Çamuru', 300, 2, ''], ['flow', 'Kamp Koruluğu', 480, 1, '']] },
  { id: 'kopru', a: 'kamp', b: 'koy', name: 'Köprü Yolu', via: [180, 62, 330, 30, 600, 120, 900, -50, 1100, 120], plan: [['flow', 'Köprü Yolu', 240, 1, ''], ['flow', 'Karşı Yaka', 440, 1, ''], ['whoops', 'Köy Dalgaları', 220, 1, ''], ['flow', 'Köy Yolu', 300, 1, '']], cross: { after: 1, kind: 'bridge', half: 52, name: 'Yıkık Köprü', level: 1 } },
  { id: 'keci', a: 'kamp', b: 'kule', name: 'Keçi Yolu', via: [-60, -330, -290, -600, -130, -900, -390, -1180], plan: [['ruts', 'Derin İzler', 420, 3, ''], ['climb', 'Keçi Tırmanışı', 560, 4, ''], ['rocks', 'Kaya Bahçesi', 200, 3, ''], ['snow', 'Zirve Yolu', 380, 3, '']] },
  { id: 'heyelan', a: 'kereste', b: 'depo', name: 'Güney Yolu', via: [-1260, 200, -950, 480, -1010, 800, -650, 940], plan: [['flow', 'Güney Yolu', 420, 1, ''], ['hills', 'Deve Sırtı', 340, 2, ''], ['plain', 'Heyelan Yamacı', 320, 1, ''], ['flow', 'Depo Yolu', 520, 1, '']] },
  { id: 'eski', a: 'kamp', b: 'ocak', name: 'Eski Geçit', via: [170, -260, 130, -520, 400, -640, 630, -560, 780, -830], plan: [['ruts', 'Eski Tomruk İzi', 380, 3, ''], ['swamp', 'Bataklık', 170, 4, ''], ['mud', 'Bataklık Çıkışı', 170, 3, ''], ['rocks', 'Kaya Eşiği', 170, 4, ''], ['climb', 'Ocak Rampası', 260, 3, ''], ['mud', 'Ocak Çamuru', 260, 3, '']], cross: { after: 3, kind: 'ford', half: 26, name: 'Eski Geçit', level: 3 } }
];

export interface RegionWay { id: string; a: string; b: string; name: string; from: number; to: number; /** Place on the way where it meets the river or the landslide */ mid: number | null }

/** The river, points in the direction it flows */
const RIVER: Array<[number, number]> = [[1150, -3300], [1050, -2700], [880, -2150], [640, -1780], [575, -1450], [500, -1050], [385, -700], [350, -350], [335, 30], [400, 420], [325, 880], [340, 1300], [250, 1800], [330, 2500], [200, 3300]];
const LOW = 556;
export const SNOW = 726;
/** Height of the bridge deck over the water, and half of its span */
export const DECK = 4.6;
export const SPAN = 13;

export interface Region { plan: ForestPlan; laid: Laid<Kind>; ways: RegionWay[]; river: Stream; crossings: Array<{ x: number; z: number; kind: 'ford' | 'bridge' }> }

const spec = (w: WayPlan, plan: Row[], land: CourseSpec<Kind>['land']): CourseSpec<Kind> => {
  const a = PLACES.find((p) => p.id === w.a)!, b = PLACES.find((p) => p.id === w.b)!;
  return {
    loop: [a.x, a.z, ...w.via, b.x, b.z], plan, land, widthOf, waveOf, snowLine: SNOW,
    gentle: { plain: 0.06, climb: 0.20, hills: 0.09, side: 0.10, icedown: 0.17, deepsnow: 0.09, snow: 0.11, mud: 0.07, ruts: 0.10, swamp: 0.01 },
    upTo: { mud: 0.08, ruts: 0.11, climb: 0.21, snow: 0.11, icedown: 0.13, deepsnow: 0.08, twist: 0.08, hills: 0.24, side: 0.15, flow: 0.18, rocks: 0.13, whoops: 0.16, plain: 0.08 },
    still: ['swamp', 'ford', 'bridge'], upright: ['logs', 'jumps', 'twist']
  };
};

export function buildRegion(): Region {
  const river = new Stream(RIVER), R = river.pts, crossings: Region['crossings'] = [];
  // Where the roads meet the river decides how wide and deep it is there.
  const crossOf = new Map<string, { s: number; i: number }>(), rows = new Map<string, Row[]>();
  for (const w of WAYS) {
    if (!w.cross) { rows.set(w.id, w.plan); continue; }
    const flat = layCourse({ ...spec(w, w.plan, () => 0), waveOf: {}, pin: [0, 0] });
    let bd = 1e9, bs = 0, bi = 0;
    for (const p of flat.st) R.forEach((q, i) => { const d = Math.hypot(p.x - q.x, p.z - q.z); if (d < bd) { bd = d; bs = p.s; bi = i; } });
    crossOf.set(w.id, { s: bs, i: bi });
    crossings.push({ x: R[bi].x, z: R[bi].z, kind: w.cross.kind });
    const { after, half, kind, name, level } = w.cross, sum = (l: Row[]): number => l.reduce((v, r) => v + r[2], 0), head = w.plan.slice(0, after), tail = w.plan.slice(after);
    const h = (bs - half) / sum(head), t = (flat.length - bs - half) / sum(tail);
    rows.set(w.id, [...head.map((r): Row => [r[0], r[1], r[2] * h, r[3], r[4]]), [kind, name, half * 2, level, ''], ...tail.map((r): Row => [r[0], r[1], r[2] * t, r[3], r[4]])]);
  }
  for (const p of R) {
    let ford = 0, span = 0;
    for (const c of crossings) { const d = Math.hypot(c.x - p.x, c.z - p.z); if (c.kind === 'ford') ford = Math.max(ford, 1 - smooth(16, 60, d)); else span = Math.max(span, 1 - smooth(16, 60, d)); }
    const n = valueNoise(p.s * 0.012, 2.2), m = valueNoise(p.s * 0.035, 8.1);
    p.w = (6.5 + 3 * n + 1.5 * m) * (1 - span) + 6 * span + ford * 1.5;
    p.depth = (0.9 + 0.7 * n) * (1 - ford) + (0.40 + 0.08 * m) * ford;
    p.calm = ford;
    p.bank = 0.12;
    // How far the bank reaches back from the water
    p.isle = 0;
  }
  let y = LOW;
  for (let i = R.length - 1; i >= 0; i--) {
    if (i + 1 < R.length) y += (R[i + 1].s - R[i].s) * (0.008 * R[i].calm + (1 - R[i].calm) * (R[i].z < -1500 ? 0.045 : R[i].z < -800 ? 0.034 : 0.016));
    R[i].level = y;
  }

  // Level of the valley floor and distance from the river, everywhere
  const some = R.filter((_, i) => i % 9 === 0), x0 = -8000, z0 = -9300, cell = 64, n = 251, far = new Float32Array(n * n);
  const floor = new Heights(x0, z0, cell, n, (x, z) => {
    let a = 0, b = 0, d = 1e12;
    for (const p of some) { const q = (p.x - x) ** 2 + (p.z - z) ** 2, w = 1 / ((q + 900) * (q + 900)); a += w; b += w * p.level; if (q < d) d = q; }
    far[Math.round((z - z0) / cell) * n + Math.round((x - x0) / cell)] = Math.sqrt(d);
    return b / a;
  });
  const dist = new Heights(x0, z0, cell, n, (x, z) => far[Math.round((z - z0) / cell) * n + Math.round((x - x0) / cell)]);
  const raw = (x: number, z: number): number => {
    const g = (cx: number, cz: number, r: number): number => Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (2 * r * r));
    const ridge = (f: number, o: number): number => 1 - Math.abs(valueNoise(x * f + o, z * f - o) * 2 - 1);
    const d = Math.max(0, dist.at(x, z)), hill = smooth(40, 380, d);
    let h = floor.at(x, z) + 2.4 + 70 * smooth(60, 1500, d) + 12 * smooth(50, 240, d);
    h += 118 * g(-600, -1720, 470) * smooth(60, 700, d) + 40 * g(1500, -1250, 420) + 26 * g(-1500, 500, 420);
    h += hill * ((valueNoise(x * 0.0021 + 7.7, z * 0.0021) - 0.5) * 60 + (valueNoise(x * 0.0061, z * 0.0061 + 3.1) - 0.5) * 20) + smooth(30, 150, d) * (valueNoise(x * 0.0135 + 1.9, z * 0.0135) - 0.5) * 9;
    const wall = smooth(2300, 5200, Math.hypot(x - 50, z + 200)) * smooth(60, 900, d);
    return h + wall * (380 + 620 * ridge(0.00042, 11.3) + 260 * ridge(0.0013, 4.1));
  };
  const level = new Map(PLACES.map((p) => { let v = 0; for (let k = 0; k < 9; k++) v += raw(p.x + (k % 3 - 1) * p.r, p.z + (((k / 3) | 0) - 1) * p.r) / 9; return [p.id, v]; }));
  const land = (x: number, z: number): number => {
    let h = raw(x, z);
    for (const p of PLACES) { const d = Math.hypot(p.x - x, p.z - z); if (d < p.r + 150) h += (level.get(p.id)! - h) * (1 - smooth(p.r + 6, p.r + 150, d)); }
    return h;
  };

  // All roads one after the other in a single list of stations; between two of them the count jumps.
  const st: Station[] = [], sections: TrailSection<Kind>[] = [], ways: RegionWay[] = [];
  let off = 0;
  for (const w of WAYS) {
    const c = crossOf.get(w.id), at = c ? R[c.i].level + (w.cross!.kind === 'bridge' ? DECK : 0.75) : 0;
    const one = layCourse({ ...spec(w, rows.get(w.id)!, land), pin: [level.get(w.a)!, level.get(w.b)!], levels: c ? { [w.cross!.after]: at } : undefined, straight: c && w.cross!.kind === 'bridge' ? c.s : undefined });
    const slide = one.sections.find((q) => q.name === 'Heyelan Yamacı'), mid = c ? crossing(one.st, R, one.sections[w.cross!.after]) : slide ? (slide.from + slide.to) / 2 : null;
    // Room to stop and turn on both sides of a place that is being repaired
    if (mid !== null && (slide || w.cross?.kind === 'bridge')) for (const p of one.st) p.hw = Math.max(p.hw, 3.2 * (1 - smooth(8, 16, Math.abs(Math.abs(p.s - mid) - WORK_AT))));
    for (const p of one.st) { p.s += off; st.push(p); }
    one.sections.forEach((q, i) => sections.push({ ...q, id: `${w.id}-${i}`, from: q.from + off, to: q.to + off }));
    ways.push({ id: w.id, a: w.a, b: w.b, name: w.name, from: off, to: off + one.length, mid: mid === null ? null : mid + off });
    off += one.length + 1000;
  }
  const laid = { st, length: ways[ways.length - 1].to, sections };
  const plan: ForestPlan = {
    course: laid, land, snowLine: SNOW, z0: -3000,
    flat: (p, k) => { const w = ways.find((o) => p.s <= o.to + 1)!, e = Math.min(p.s - w.from, w.to - p.s); return e < 50 ? PLACES.find((q) => q.id === (p.s - w.from < 50 ? w.a : w.b))!.r + 8 - e * 0.5 : k === 'swamp' ? 50 : k === 'ford' ? 26 : k === 'side' ? 20 : 0; }
  };
  return { plan, laid, ways, river, crossings };
}
/** Metres from the middle of a broken place to where goods are set down */
export const WORK_AT = 36;

const crossing = (st: Station[], R: Stream['pts'], q: TrailSection): number => {
  let bd = 1e9, s = (q.from + q.to) / 2;
  for (const p of st) if (p.s > q.from - 40 && p.s < q.to + 40) for (const r of R) { const d = Math.hypot(p.x - r.x, p.z - r.z); if (d < bd) { bd = d; s = p.s; } }
  return clamp(s, q.from, q.to);
};
