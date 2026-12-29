import * as THREE from 'three';
import type { FoliageTextures } from '../render/groundLayers';
import type { PineAssets } from '../render/foliage';
import type { Biome, KonyaaltiMapJson } from './konyaaltiMapWorld';
import { valueNoise, type NearBase } from './nearGround';
import { canyonLook, canyonPlants, decorateCanyon } from './canyonProps';
import type { RegionNet } from './regionNet';
import { TrailCourse, Heights, bell, clamp, hash, smooth, spawnList, type CourseSpec, type Laid, type Station, type TrailFix, type TrailSection } from './trailCourse';
import type { MapId } from './worldTypes';

/**
 * Red canyon land: a loop of about fifteen kilometres through a dry river bed, slot canyons, over bare rock, up to a
 * plateau and back through dunes and a salt pan. The way is laid first; the canyon walls are then built around it.
 */

export type Kind = 'plain' | 'wash' | 'washboard' | 'slot' | 'steps' | 'side' | 'flow' | 'choke' | 'dome' | 'gully' | 'switch' | 'ford' | 'dunes' | 'salt' | 'jumps' | 'deepsand' | 'hills' | 'twist' | 'bridge';

/** Stretch by stretch: kind, name, level, tip, and corner points x, z, height. North is negative z. */
const LEGS: Array<[Kind, string, 1 | 2 | 3 | 4, string, number[]]> = [
  ['plain', 'Kamp Çıkışı', 1, 'Isınma turu. 4H yeter.', [0, 0, 450, -180, -70, 450, -420, -10, 449]],
  ['wash', 'Kuru Dere', 2, 'Yumuşak kum. Lastik havasını düşür, gazı sabit tut.', [-640, 30, 447, -880, -120, 442, -1130, -60, 441]],
  ['washboard', 'Çamaşır Tahtası', 1, 'Biraz hızlan, titreşim azalır.', [-1360, -180, 446, -1550, -170, 452]],
  ['slot', 'Dar Boğaz', 2, 'Duvarlar dar. Ortadan git.', [-1740, -330, 457, -1690, -560, 463, -1810, -700, 468]],
  ['steps', 'Kaya Basamakları', 3, '4L tak. Basamağa düz ve yavaş gir.', [-1850, -850, 473, -1770, -990, 486]],
  ['side', 'Uçurum Rafı', 3, 'Bir yanın uçurum. Yavaş git, duvar tarafında kal.', [-1610, -1130, 496, -1650, -1350, 506, -1480, -1560, 512]],
  ['flow', 'Kızıl Virajlar', 1, 'Akıcı ve hızlı. Virajdan önce frenle.', [-1250, -1500, 510, -1080, -1300, 503, -890, -1330, 498]],
  ['choke', 'Taş Boğazı', 4, 'En zor yer. 4L, kilitler açık. Lastiği taşın üstüne koy.', [-770, -1190, 494, -640, -1120, 491]],
  ['dome', 'Kaplumbağa Kayaları', 2, 'Kaya iyi tutar. Tepede yolu görmeden gaz verme.', [-470, -930, 490, -290, -1010, 488, -160, -1200, 487]],
  ['gully', 'V Hendek', 3, 'Hendeği iki tekerin arasına al.', [-250, -1390, 488, -170, -1530, 491]],
  ['switch', 'Yılan Tırmanışı', 3, 'Keskin virajlar. Geniş gir, 4L ile çık.', [-400, -1620, 508, -620, -1650, 530, -640, -1745, 543, -420, -1760, 564]],
  ['switch', 'Yılanın Başı', 2, 'Son iki viraj. Dışa açıl, sonra içe dön.', [-200, -1750, 586, -165, -1845, 599, -400, -1880, 622, -430, -1980, 634, -220, -2040, 648]],
  ['plain', 'Yayla Düzü', 1, 'Tepedesin. Seyir terasında dur, manzaraya bak.', [40, -2190, 655, 310, -2130, 657, 520, -2260, 655]],
  ['hills', 'Kemer Yolu', 2, 'Taş kemerin altından geç. Tepelerde gazı kes.', [760, -2240, 650, 970, -2110, 645]],
  ['steps', 'Kızıl Merdiven', 3, 'Basamaklardan aşağı. Motor freni, 4L.', [1160, -2170, 638, 1300, -2070, 624]],
  ['side', 'Kartal Rafı', 3, 'Solun boşluk. Gözün yolda olsun.', [1500, -1940, 611, 1480, -1700, 583, 1650, -1480, 556]],
  ['slot', 'Fısıltı Kanyonu', 2, 'Kıvrılan dar kanyon. Karşıdan geleni bekle.', [1800, -1290, 531, 1700, -1080, 505, 1830, -880, 486]],
  ['ford', 'Vaha', 1, 'Sığ su. Sabit hızla geç, sonra gölgede dinlen.', [1790, -720, 478, 1680, -600, 478]],
  ['dunes', 'Kum Denizi', 3, 'Lastik havasını düşür. Tepeye hızlı çık, üstünde gazı kes.', [1500, -470, 474, 1570, -240, 470, 1380, -70, 465, 1500, 150, 458]],
  ['salt', 'Tuz Gölü', 1, 'Dümdüz ve sert. Gaza bas!', [1420, 400, 451, 1140, 560, 451, 850, 520, 451]],
  ['jumps', 'Kum Rampaları', 1, 'Eğlence zamanı! Havada gazı kes.', [630, 620, 451, 440, 560, 449]],
  ['deepsand', 'Kemik Vadisi', 3, 'Çok derin kum. Durma, direksiyonu az çevir.', [240, 700, 445, -10, 640, 442]],
  ['hills', 'Deve Sırtı', 2, 'Dik iniş çıkışlar. Tepede gazı kes.', [-240, 500, 446, -420, 610, 453, -580, 520, 456]],
  ['twist', 'Kaya Kazanları', 2, 'Kilitler açık, tekerler havada kalacak.', [-720, 400, 455, -770, 250, 453]],
  ['flow', 'Son Sürat', 1, 'Finişe bas!', [-580, 190, 452, -390, 250, 451, -190, 160, 450, -40, 112, 450]]
];

/** Half width of the way per kind of stretch: mostly one truck wide */
export const widthOf: Record<Kind, number> = {
  plain: 1.95, wash: 1.85, washboard: 1.7, slot: 1.65, steps: 1.8, side: 1.6, flow: 1.75, choke: 2.0, dome: 1.8, gully: 1.7, switch: 1.7, ford: 2.2, dunes: 1.85, salt: 4.2, jumps: 2.2, deepsand: 1.9, hills: 1.65, twist: 1.75, bridge: 2.0
};
/** Waves along the way: height (m) and length (m) */
export const waveOf: Partial<Record<Kind, [number, number]>> = {
  plain: [0.8, 74], wash: [0.6, 62], washboard: [0.7, 80], slot: [0.7, 58], flow: [1.6, 84], dome: [2.5, 44], gully: [0.6, 70], switch: [0.5, 52], side: [0.9, 70], dunes: [2.6, 58], jumps: [0.4, 110], deepsand: [0.7, 60], hills: [2.9, 58], choke: [0.3, 40]
};

const pointsOf = (): number[] => LEGS.flatMap((l) => l[4]);
/** The centre line before the small bends: x, z, height and the distance driven */
const LINE: Array<[number, number, number, number]> = [];
const PLAN: CourseSpec<Kind>['plan'] = [];
{
  const p = pointsOf(), n = p.length / 3, at = (i: number, k: number): number => p[clamp(i, 0, n - 1) * 3 + k], starts: number[] = [];
  let run = 0;
  for (let i = 0; i + 1 < n; i++) {
    starts.push(run);
    for (let k = 0; k < 40; k++) {
      const t = k / 40, q = (c: number): number => 0.5 * (2 * at(i, c) + (at(i + 1, c) - at(i - 1, c)) * t + (2 * at(i - 1, c) - 5 * at(i, c) + 4 * at(i + 1, c) - at(i + 2, c)) * t * t + (3 * at(i, c) - at(i - 1, c) - 3 * at(i + 1, c) + at(i + 2, c)) * t * t * t);
      const x = q(0), z = q(1), last = LINE[LINE.length - 1];
      if (last) run += Math.hypot(x - last[0], z - last[1]);
      if (!k) starts[i] = run;
      LINE.push([x, z, at(i, 2) + (at(i + 1, 2) - at(i, 2)) * t, run]);
    }
  }
  starts.push(run);
  let first = 0;
  for (const [kind, name, level, tip, pts] of LEGS) {
    const next = Math.min(n - 1, first + pts.length / 3);
    PLAN.push([kind, name, starts[next] - starts[first], level, tip]);
    first = next;
  }
}

/** Starting points for the menu */
export const CANYON_SPAWNS = spawnList(PLAN, 'Kamp (süreli tur)');

/** Height the way should have around here */
function planned(x: number, z: number): number {
  let b = Infinity, y = 0;
  for (const p of LINE) { const d = (p[0] - x) ** 2 + (p[1] - z) ** 2; if (d < b) { b = d; y = p[2]; } }
  return y;
}

const SPEC: CourseSpec<Kind> = {
  loop: pointsOf().filter((_, i) => i % 3 < 2), plan: PLAN, land: planned, widthOf, waveOf,
  gentle: { switch: 0.17, side: 0.14, slot: 0.13, steps: 0.12, dunes: 0.07, deepsand: 0.05, wash: 0.06, salt: 0.02, hills: 0.08, choke: 0.07 },
  upTo: { switch: 0.18, dome: 0.30, hills: 0.30, dunes: 0.20, wash: 0.09, deepsand: 0.08, slot: 0.15, steps: 0.15, side: 0.15, flow: 0.24, choke: 0.10, gully: 0.12, twist: 0.10, salt: 0.03 },
  still: ['ford'], upright: ['slot', 'steps', 'choke', 'gully', 'salt', 'jumps', 'twist', 'wash', 'switch']
};

// --- the walls beside the way ---------------------------------------------------------------------------------------------

/** One side of the way: height of the wall (negative = drop), metres from the edge of the way to its foot, its depth */
type Side = [number, number, number];
const NONE: Side = [0, 6, 14];
/** Left and right wall. `right` is the side of positive `lat`. */
const WALLS: Partial<Record<Kind, [Side, Side]>> = {
  wash: [[9, 6, 5], [6, 5, 6]], deepsand: [[7, 8, 7], [5, 7, 8]], slot: [[16, 1.9, 2.6], [15, 1.9, 2.6]], steps: [[8, 3.4, 5], [6, 4, 6]],
  side: [[-30, 1.3, 9], [25, 1.7, 8]], choke: [[12, 3.2, 5], [10, 3.8, 6]], gully: [[4, 5, 9], [5, 6, 9]]
};
/** Loose hills beside the way: height */
const HILLS: Partial<Record<Kind, number>> = { dome: 11, dunes: 9, hills: 7, jumps: 4, twist: 3, plain: 1.5, flow: 2.5, switch: 2 };
const FIELDS = ['upL', 'footL', 'runL', 'upR', 'footR', 'runR', 'hill', 'sandy', 'bare', 'salt'] as const;
type Field = (typeof FIELDS)[number];

/** Distance to the next other part of the way decides how far the walls may reach */
const REACH = 100;
const SPREAD = 9;

/** Horizontal beds of hard and soft rock: flat ground, then a cliff, then flat ground again */
function beds(f: number): number {
  const D = 36, t = f / D, i = Math.floor(t), r = t - i, h = hash(i, 71);
  return D * (i + 0.16 * r + 0.52 * smooth(0.46, 0.55, r) + 0.32 * smooth(0.66 + h * 0.1, 0.74 + h * 0.1, r));
}

/** Lone table mountains: x, z, radius, height */
const BUTTES: Array<[number, number, number, number]> = [
  [-1000, -620, 150, 130], [-560, -480, 110, 105], [420, -1330, 170, 150], [820, -1560, 120, 135], [980, -1050, 150, 120], [420, -700, 130, 110],
  [-2250, -950, 230, 170], [-2250, 250, 220, 160], [2250, 250, 230, 170], [-1150, 560, 170, 130], [640, 1150, 220, 150], [-300, 1200, 240, 165], [2350, -900, 240, 170],
  [1250, -1200, 80, 100], [-1350, -900, 90, 110], [1850, 950, 260, 180], [80, -560, 70, 95]
];

/** What differs between the maps made of this canyon land */
export interface CanyonPlan {
  course: CourseSpec<Kind> | Laid<Kind>;
  /** Table mountains: x, z, radius, height */
  buttes: Array<[number, number, number, number]>;
  /** Radius of level ground around a place of the way, 0 = the usual */
  flat: (p: Station, kind: Kind, length: number) => number;
  /** Stretch with a terrace on the edge of the plateau */
  view?: string;
  /** Water that has to lie at the bottom of the land: x, z, level */
  low: Array<[number, number, number]>;
  /** Leads the country over into that of the neighbouring parts of a larger map */
  join?: (x: number, z: number, h: number) => number;
}
const CANYON: CanyonPlan = {
  course: SPEC, buttes: BUTTES, view: 'Yayla Düzü', low: [],
  flat: (p, k, length) => (p.s < 90 || p.s > length - 60 ? 96 : k === 'ford' ? 58 : 0)
};

interface Pool { x: number; z: number; r: number; level: number; depth: number; tx: number; tz: number; long: number }
export interface Near extends TrailFix { y: number; i: number; t: number }

export class CanyonTrail extends TrailCourse<Kind> {
  readonly mapId: MapId = 'kanyon_parkuru';
  readonly title: string = 'Kızıl Kanyon';
  readonly dem: KonyaaltiMapJson['dem'];
  readonly pines = 5000;
  /** No snow of its own */
  readonly snowLine = 1e6;
  /** The canyon walls start right beside the way */
  readonly shoulder = 1.1;
  readonly look: string;
  readonly pools: Pool[] = [];
  foliage: FoliageTextures | null = null;
  private readonly F: Record<Field, Float32Array>;
  /** How far walls and hills may reach at each station */
  private readonly room: Float32Array;
  private readonly plainY: Heights;
  private readonly calm: Heights;
  private readonly inner: Heights;
  private readonly who: Int32Array;
  private readonly pan: Array<[number, number]> = [];
  private readonly memo: Array<{ x: number; z: number; f: Near | null }> = Array.from({ length: 8 }, () => ({ x: NaN, z: 0, f: null }));
  private turn = 0;
  private static readonly X0 = -3000;
  private static readonly Z0 = -3400;
  private static readonly CELL = 12;
  private static readonly N = 480;

  private readonly buttes: CanyonPlan['buttes'];
  private readonly low: CanyonPlan['low'];
  /** Middle of the salt pan */
  private readonly saltMid: [number, number];

  private readonly join: CanyonPlan['join'];

  constructor(plan = CANYON, net: RegionNet<Kind> | null = null) {
    super(plan.course, net);
    this.join = plan.join;
    this.buttes = plan.buttes;
    this.low = plan.low;
    const { st } = this, n = st.length;
    // A shelf leans out only a little: the drop beside it is frightening enough.
    st.forEach((p) => { if (this.sectionAt(p.s).kind === 'side') p.cb = Math.abs(p.cb) * 0.62; });
    this.F = this.sides(plan.view);
    this.room = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let b = 1e9;
      for (let j = 0; j < n; j += 2) if (Math.abs(st[j].s - st[i].s) > 190) b = Math.min(b, (st[j].x - st[i].x) ** 2 + (st[j].z - st[i].z) ** 2);
      this.room[i] = clamp(Math.sqrt(b) * 0.47, net ? 1 : 26, REACH);
    }
    const salt = this.sections.find((q) => q.kind === 'salt')!;
    for (const f of [0.12, 0.36, 0.62, 0.88]) { const p = this.pointAt(salt.from + (salt.to - salt.from) * f); this.pan.push([p.x, p.z]); }
    this.saltMid = net ? [(this.pan[0][0] + this.pan[3][0]) / 2, (this.pan[0][1] + this.pan[3][1]) / 2] : [1130, 480];
    this.look = canyonLook(this.pan);

    // The country follows the way: high around the plateau, low around the river bed
    const some = st.filter((_, i) => i % 9 === 0);
    this.plainY = new Heights(-8200, -9200, 128, 130, (x, z) => {
      let w = 0, y = 0;
      for (const p of some) { const k = 1 / ((p.x - x) ** 2 + (p.z - z) ** 2 + 90 * 90) ** 2; w += k; y += k * p.y; }
      for (const p of plan.low) { const k = 1 / ((p[0] - x) ** 2 + (p[1] - z) ** 2 + 90 * 90) ** 2; w += k; y += k * (p[2] + 3); }
      return y / w;
    });
    this.calm = new Heights(-4100, -4600, 64, 130, (x, z) => {
      let k = 0;
      for (const p of some) { const kind = this.sectionAt(p.s).kind, R = kind === 'salt' ? 420 : kind === 'dunes' ? 300 : (net ? net.toEnd(p.s) < 45 : p.s < 60 || p.s > this.length - 60) ? 210 : 0; if (R) k = Math.max(k, 1 - smooth(R * 0.55, R, Math.hypot(p.x - x, p.z - z))); }
      for (const p of plan.low) k = Math.max(k, 1 - smooth(60, 150, Math.hypot(p[0] - x, p[1] - z)));
      return k;
    });

    const { X0, Z0, CELL, N } = CanyonTrail, R = 11, sum = new Float64Array(N * N), wgt = new Float64Array(N * N), near = new Float32Array(N * N).fill(1e9), who = (this.who = new Int32Array(N * N).fill(-1));
    st.forEach((p, si) => {
      const ci = Math.round((p.x - X0) / CELL), cj = Math.round((p.z - Z0) / CELL);
      for (let j = cj - R; j <= cj + R; j++) for (let i = ci - R; i <= ci + R; i++) {
        const o = j * N + i, d2 = (X0 + i * CELL - p.x) ** 2 + (Z0 + j * CELL - p.z) ** 2, w = 1 / (d2 + 30) ** 2.5;
        sum[o] += w * p.y; wgt[o] += w;
        if (d2 < near[o]) { near[o] = d2; who[o] = si; }
      }
    });
    this.inner = new Heights(X0, Z0, CELL, N, (x, z) => {
      const o = Math.round((z - Z0) / CELL) * N + Math.round((x - X0) / CELL), h = this.land(x, z);
      if (who[o] < 0) return h;
      const d = Math.sqrt(near[o]), own = sum[o] / wgt[o], p = st[who[o]], kind = this.sectionAt(p.s).kind;
      const flat = Math.min(100, plan.flat(p, kind, this.length) || 26 + 26 * valueNoise(x * 0.012 + 3.7, z * 0.012));
      return own + (h - own) * smooth(flat, Math.min(126, flat + 22 + Math.abs(h - own) * 0.55), d);
    });
    this.dem = { minX: -8000, maxX: 8000, minZ: -9000, maxZ: 7000, nx: 250, nz: 250, heights: new Array(250 * 250).fill(450) };
    this.layWater();
    this.layAnchors();
  }

  salt(x: number, z: number): number {
    if (Math.abs(x - this.pan[1][0]) > 900 || Math.abs(z - this.pan[1][1]) > 900) return 0;
    let d = 1e9;
    this.pan.forEach(([ax, az], i) => {
      if (!i) return;
      const [bx, bz] = this.pan[i - 1], dx = bx - ax, dz = bz - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
      d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t));
    });
    return 1 - smooth(120, 200, d + (valueNoise(x * 0.012, z * 0.012) - 0.5) * 70);
  }

  /** What lies beside the way at every station */
  private sides(terrace?: string): Record<Field, Float32Array> {
    const { st } = this, view = this.sections.find((q) => q.name === terrace), F = {} as Record<Field, Float32Array>;
    for (const k of FIELDS) F[k] = new Float32Array(st.length);
    st.forEach((p, i) => {
      const k = this.sectionAt(p.s).kind, [L, R] = WALLS[k] ?? [NONE, NONE];
      F.upL[i] = L[0]; F.footL[i] = L[1]; F.runL[i] = L[2]; F.upR[i] = R[0]; F.footR[i] = R[1]; F.runR[i] = R[2];
      F.hill[i] = HILLS[k] ?? 0;
      if (view && p.s > view.from + 30 && p.s < view.from + 330) { F.upR[i] = -26; F.footR[i] = 8.5; F.runR[i] = 10; F.hill[i] = 0; }
      F.sandy[i] = k === 'dunes' ? 1 : k === 'wash' || k === 'deepsand' || k === 'jumps' ? 0.7 : 0;
      F.bare[i] = k === 'dome' ? 1 : k === 'hills' || k === 'twist' ? 0.8 : k === 'steps' || k === 'slot' ? 0.5 : 0;
      F.salt[i] = k === 'salt' ? 1 : 0;
    });
    for (const k of FIELDS) {
      let v = F[k];
      const passes = k.startsWith('up') ? 7 : k === 'sandy' || k === 'bare' || k === 'hill' ? 14 : 5;
      for (let r = 0; r < passes; r++) v = v.map((c, i) => (v[Math.max(0, i - 1)] + 2 * c + v[Math.min(v.length - 1, i + 1)]) / 4);
      F[k] = v;
    }
    return F;
  }

  /** The country before the way is cut into it: beds of rock, table mountains, and high ranges all around */
  private land(x: number, z: number): number {
    const far = Math.hypot(x, z + 800), calm = this.calm.at(clamp(x, -4000, 4000), clamp(z, -4500, 3500)) * (far < 3600 ? 1 : 0);
    const ridge = (f: number, o: number): number => 1 - Math.abs(valueNoise(x * f + o, z * f - o) * 2 - 1);
    let bump = (ridge(0.0013, 17.3) - 0.42) * 105 + (valueNoise(x * 0.0052 + 1.1, z * 0.0052) - 0.5) * 34 + (valueNoise(x * 0.017, z * 0.017 + 5.2) - 0.5) * 9;
    for (const [bx, bz, r, h] of this.buttes) {
      if (Math.abs(x - bx) > r * 1.6 || Math.abs(z - bz) > r * 1.6) continue;
      const d = Math.hypot(x - bx, z - bz) / r;
      if (d < 1.6) bump = Math.max(bump, h * (1 - smooth(0.25, 1.5, d + (valueNoise(x * 0.014, z * 0.014) - 0.5) * 0.5)));
    }
    // No hollow deeper than the river near it
    if (bump < 0 && this.low.length && far < 4000) { let d = 1e12; for (const p of this.low) d = Math.min(d, (p[0] - x) ** 2 + (p[1] - z) ** 2); bump *= smooth(200, 650, Math.sqrt(d)); }
    // Ranges on the horizon keep the end of the map out of sight.
    bump += smooth(2500, 5200, far) * (95 + 210 * ridge(0.00055, 8.1) + 60 * ridge(0.0019, 2.4));
    const mean = this.plainY.at(x, z), f = mean + bump * (1 - calm);
    let h = beds(f);
    // Nothing stands in the view from the terrace on the plateau
    const vx = Math.abs(x - 120), vz = z + 2130;
    if (vz > 0 && !this.net) { const cap = 622 - 0.10 * Math.hypot(vx, vz); if (h > cap) h += (cap - h) * (1 - smooth(1.0, 1.7, vx / (vz + 260))) * (1 - smooth(1500, 2600, vz)); }
    h += (mean - h) * calm;
    return this.join ? this.join(x, z, h) : h;
  }

  /** Where on the course a point lies, up to about 130 m from it */
  near(x: number, z: number): Near | null {
    for (const m of this.memo) if (m.x === x && m.z === z) return m.f;
    const m = this.memo[(this.turn = (this.turn + 1) & 7)], { X0, Z0, CELL, N } = CanyonTrail;
    m.x = x; m.z = z; m.f = null;
    const ci = Math.round((x - X0) / CELL), cj = Math.round((z - Z0) / CELL);
    if (ci < 0 || cj < 0 || ci >= N || cj >= N) return null;
    let i = this.who[cj * N + ci];
    if (i < 0) return null;
    const S = this.st, dist = (k: number): number => (S[k].x - x) ** 2 + (S[k].z - z) ** 2;
    let d = dist(i);
    for (;;) {
      if (i > 0 && dist(i - 1) < d) d = dist(--i);
      else if (i + 1 < S.length && dist(i + 1) < d) d = dist(++i);
      else break;
    }
    let out: Near | null = null;
    for (const k of [i - 1, i]) {
      const a = S[k], b = S[k + 1];
      if (!a || !b || b.s - a.s > 100) continue;
      const dx = b.x - a.x, dz = b.z - a.z, L = dx * dx + dz * dz, t = clamp(((x - a.x) * dx + (z - a.z) * dz) / L, 0, 1), ex = x - a.x - dx * t, ez = z - a.z - dz * t, e = Math.hypot(ex, ez);
      if (!out || e < out.d) out = { s: a.s + (b.s - a.s) * t, d: e, hw: a.hw + (b.hw - a.hw) * t, lat: ((z - a.z) * dx - (x - a.x) * dz) / Math.sqrt(L), y: a.y + (b.y - a.y) * t, i: k, t };
    }
    return (m.f = out);
  }

  /** Value of a field between two stations */
  val(k: Field, f: Near): number { const v = this.F[k]; return v[f.i] + (v[f.i + 1] - v[f.i]) * f.t; }

  height(x: number, z: number): number {
    const { X0, Z0, CELL, N } = CanyonTrail;
    if (x < X0 + 30 || z < Z0 + 30 || x > X0 + CELL * (N - 4) || z > Z0 + CELL * (N - 4)) return this.land(x, z);
    const g = this.inner.at(x, z), f = this.near(x, z);
    if (!f || f.d > REACH + 20) return g;
    const own = f.y + (this.st[f.i].cb + (this.st[f.i + 1].cb - this.st[f.i].cb) * f.t) * clamp(f.lat, -f.hw - 2, f.hw + 2);
    return g + (own - g) * (1 - smooth(f.hw + 5, f.hw + 20, f.d)) + this.beside(f, x, z);
  }

  /** Walls, drops and hills beside the way */
  private beside(f: Near, x: number, z: number): number {
    const room = this.room[f.i], fade = 1 - smooth(room * 0.45, room, f.d), off = f.d - f.hw;
    if (off < 0.6 || fade <= 0) return 0;
    const L = f.lat < 0, up = this.val(L ? 'upL' : 'upR', f);
    let h = 0;
    if (Math.abs(up) > 0.4) {
      const n = valueNoise(x * 0.085 + 4.4, z * 0.085), m = valueNoise(x * 0.024, z * 0.024 + 9.1);
      const a = (off - this.val(L ? 'footL' : 'footR', f) - n * 1.7) / this.val(L ? 'runL' : 'runR', f);
      // Two cliffs with a ledge between them, a rounded rim on top
      h = up * (0.72 + 0.56 * m) * (0.56 * smooth(0, 0.36, a) + 0.34 * smooth(0.6, 1, a) + 0.10 * smooth(1, 4, a));
    }
    const hill = this.val('hill', f);
    if (hill > 0.2) {
      const k = smooth(1, 13, off), dune = this.val('sandy', f);
      if (dune < 0.95) h += hill * k * (1 - dune) * smooth(0.34, 0.72, valueNoise(x * 0.042 + 7.3, z * 0.042)) * (0.7 + 0.5 * valueNoise(x * 0.11, z * 0.11));
      if (dune > 0.05) h += hill * k * dune * this.dune(x, z);
    }
    return h * fade;
  }

  /** Dunes: long gentle windward side, sharp crest, steep lee side */
  private dune(x: number, z: number): number {
    const u = (x * 0.83 + z * 0.56) / 52 + (valueNoise(x * 0.011, z * 0.011) - 0.5) * 2.6, r = u - Math.floor(u), p = r < 0.7 ? smooth(0, 0.78, r) / 0.985 : 1 - smooth(0.66, 1.02, r) * 0.99;
    return p * (0.35 + 0.75 * valueNoise(x * 0.019 + 3, z * 0.019));
  }

  private layWater(): void {
    if (this.net) return;
    const q = this.sections.find((v) => v.kind === 'ford')!, p = this.pointAt((q.from + q.to) / 2 + 12), tx = Math.sin(p.heading), tz = Math.cos(p.heading);
    this.pools.push({ x: p.x, z: p.z, r: 9.5, level: p.y - 0.10, depth: 0.42, tx: -tz, tz: tx, long: 3 });
  }

  /** Boulders, junipers and posts a winch cable can reach, closer together where people get stuck */
  private layAnchors(): void {
    let i = 0;
    for (const q of this.sections) {
      if (q.level < 2 && q.kind !== 'ford') continue;
      const every = q.level >= 4 ? 10 : q.level === 3 ? 15 : 26;
      for (let s = q.from + 8; s < q.to - 5; s += every) {
        i++;
        const side = i & 1 ? 1 : -1, tight = q.kind === 'slot' || q.kind === 'side';
        const lat = (q.kind === 'side' ? 1 : side) * (this.widthAt(s) + (tight ? 1.15 : 1.9 + hash(i, 12) * 1.6)), p = this.pointAt(s, lat);
        if (this.pools.some((o) => this.inPool(o, p.x, p.z) > -0.2)) continue;
        const post = q.kind === 'dunes' || q.kind === 'deepsand' || tight, tree = !post && q.kind !== 'choke' && hash(i, 14) < 0.35;
        if (tree) this.edgeTrees.push([p.x, p.z, hash(i, 5) * 6.28, 0.75 + hash(i, 6) * 0.4]);
        this.winchAnchors.push({ id: `kaya-${i}`, position: new THREE.Vector3(p.x, this.height(p.x, p.z) + (post ? 0.7 : tree ? 0.8 : 0.5), p.z), kind: tree ? 'tree' : post ? 'post' : 'rock' });
      }
    }
  }

  /** Distance to the open camp ground, negative inside */
  campGap(x: number, z: number): number { return Math.hypot(x - 52, z - 52) - 50; }

  /** 1 in the middle of a pool, 0 at its shore, negative outside */
  inPool(p: Pool, x: number, z: number): number {
    const dx = x - p.x, dz = z - p.z, u = (dx * p.tx + dz * p.tz) / p.long, v = -dx * p.tz + dz * p.tx;
    return 1 - Math.hypot(u, v) / p.r - (valueNoise(x * 0.17, z * 0.17) - 0.5) * 0.35;
  }

  /** 1 on the salt pan */
  saltAt(x: number, z: number): number {
    let b = 1e9;
    for (let i = 0; i + 1 < this.pan.length; i++) {
      const [ax, az] = this.pan[i], dx = this.pan[i + 1][0] - ax, dz = this.pan[i + 1][1] - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
      b = Math.min(b, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
    return 1 - smooth(120, 200, b);
  }

  biome(x: number, z: number, y: number, slope: number, b: Biome): void {
    const n1 = valueNoise(x * 0.021, z * 0.021), n2 = valueNoise(x * 0.083 + 9.1, z * 0.083), patch = smooth(0.32, 0.68, n1 * 0.6 + n2 * 0.4), rocky = smooth(0.30, 0.60, slope);
    const slab = smooth(0.58, 0.70, valueNoise(x * 0.027 + 13, z * 0.027) * 0.7 + n2 * 0.3);
    b.sand = 0.35 + patch * 0.75; b.dirt = 0.75 - patch * 0.35; b.grass = 0.10 + 0.24 * smooth(0.45, 0.8, n2) * patch; b.rock = Math.max(slab * 1.3, rocky * 1.35);
    b.sand *= 1 - rocky; b.dirt *= 1 - rocky * 0.8; b.grass *= 1 - rocky;
    b.mud = b.wet = b.litter = b.snow = 0;
    const camp = 1 - smooth(-14, 4, this.campGap(x, z));
    b.dirt += camp * 1.6; b.grass *= 1 - camp; b.rock *= 1 - camp;
    const salt = Math.abs(x - this.saltMid[0]) < 800 && Math.abs(z - this.saltMid[1]) < 600 ? this.saltAt(x, z) : 0;
    if (salt > 0) { b.dirt += salt * 2; b.sand *= 1 - salt; b.grass *= 1 - salt; b.rock += (0.6 - b.rock) * salt; }
    const f = this.near(x, z);
    if (f && f.d < 90) {
      const out = 1 - smooth(45, 88, f.d), sandy = this.val('sandy', f) * out, bare = this.val('bare', f) * out;
      if (sandy > 0.01) { b.sand += sandy * 2.2 * (1 - rocky * 0.8); b.grass *= 1 - sandy * 0.8; b.rock *= 1 - sandy * 0.6; b.dirt *= 1 - sandy * 0.6; }
      if (bare > 0.01) { const k = bare * smooth(0.2, 0.45, n2); b.rock += (1.35 - b.rock) * k; b.sand *= 1 - k * 0.7; b.dirt *= 1 - k * 0.7; b.grass *= 1 - bare * 0.5; }
      const on = 1 - smooth(f.hw - 0.2, f.hw + 1.3, f.d);
      if (on > 0) {
        const k = this.sectionAt(f.s).kind, v = smooth(0.35, 0.65, valueNoise(f.s * 0.04, 3.3));
        let sand = 0.12, dirt = 1.8, rock = 0;
        switch (k) {
          case 'wash': sand = 2; dirt = 0.4 + 1.9 * (1 - smooth(0.25, 0.45, valueNoise(f.s * 0.028, 3.3))); break;
          case 'deepsand': case 'dunes': sand = 2.2; dirt = 0.2; break;
          case 'slot': sand = 0.5 + 1.5 * v; dirt = 1.3; break;
          case 'steps': sand = 0.5; dirt = 0.2; rock = 2; break;
          case 'dome': case 'hills': case 'twist': sand = 0.35 + 0.3 * v; dirt = 0.25; rock = 1.8; break;
          case 'side': sand = 0.3; dirt = 1.1; rock = 0.4 + 1.2 * v; break;
          case 'switch': sand = 0.15; dirt = 1.5; rock = 1.7 * v * v; break;
          case 'choke': sand = 1.6; dirt = 0.6; break;
          case 'gully': case 'washboard': sand = 0.12; dirt = 1.9; break;
          case 'jumps': sand = 0.3; dirt = 1.7; break;
          case 'salt': sand = 0; dirt = 2.4; rock = 0.55; break;
        }
        b.sand += (sand - b.sand) * on; b.dirt += (dirt - b.dirt) * on; b.rock += (rock - b.rock) * on; b.grass *= 1 - on;
      }
    }
    for (const p of this.pools) {
      const g = Math.hypot(p.x - x, p.z - z);
      if (g > 110) continue;
      // Green ground around the water, a muddy shore
      const k = smooth(-0.35, 0.05, this.inPool(p, x, z)), green = (1 - smooth(22, 62, g + (n2 - 0.5) * 26)) * (1 - k);
      const keep = f && f.d < f.hw + 0.4 ? 0.25 : 1;
      b.grass += green * 2.2 * keep; b.wet = Math.max(b.wet, green * 0.22, k * 0.9); b.mud += k * 1.3 * (keep < 1 ? 0.25 : 1);
    }
  }

  /** Everything the wheels should notice. `o.height` holds the plain way or hillside. */
  shape(x: number, z: number, o: NearBase): void {
    // Potholes with puddles belong to wetter countries. Never quite zero: a road without any dirt counts as tarmac.
    o.dirtRoad *= 0.2;
    const f = this.near(x, z);
    if (f && f.d < f.hw + 4) {
      const q = this.sectionAt(f.s), k = this.strength(q, f), v = f.s - q.from;
      if (k > 0) o.height += k * this.feature(q, f, v, x, z, o);
      o.height += this.edge(q, f, x, z);
    }
    for (const p of this.pools) {
      if (Math.abs(p.x - x) > 60 || Math.abs(p.z - z) > 60) continue;
      const k = this.inPool(p, x, z);
      // No ground below the water beside the pool
      if (k < 0 && k > -1.1) o.height += Math.max(0, p.level + 0.06 - o.height) * smooth(0, -0.12, k);
      if (k < -0.7) continue;
      const bed = p.level - p.depth * smooth(0, 0.55, k) + 0.02;
      o.height += (Math.min(bed + 0.10 * (1 - smooth(0, 0.2, k)), o.height) - o.height) * smooth(-0.55, 0.02, k);
      if (k > -0.25) o.waterY = p.level;
    }
  }

  /** Wheels have worn the way down; sand and gravel lie in a bank along both sides. On bare rock there is only a little. */
  private edge(q: TrailSection<Kind>, f: TrailFix, x: number, z: number): number {
    const soil: Record<Kind, number> = { plain: 1, wash: 1, washboard: 1, slot: 0.45, steps: 0.3, side: 0.8, flow: 1, choke: 0.5, dome: 0.12, gully: 0.8, switch: 0.9, ford: 0, dunes: 0.7, salt: 0.18, jumps: 1, deepsand: 1.2, hills: 0.25, twist: 0.2, bridge: 0 };
    const next = this.sections[Math.min(this.sections.length - 1, this.sections.indexOf(q) + 1)], t = smooth(q.to - 18, q.to, f.s), much = soil[q.kind] + (soil[next.kind] - soil[q.kind]) * t;
    const on = much * this.rim(f.s);
    if (on <= 0) return 0;
    const worn = -0.12 * (1 - smooth(f.hw - 0.45, f.hw + 0.25, f.d));
    const side = f.lat > 0 ? 31.7 : 0, size = 0.16 + 0.22 * smooth(0.22, 0.72, valueNoise(f.s * 0.06 + side, 9.4 + side)) + 0.07 * (valueNoise(x * 0.8, z * 0.8) - 0.5);
    const out = f.d - f.hw - 0.75;
    return on * (worn + size * Math.exp(-((out / (out < 0 ? 0.55 : 1.0)) ** 2)));
  }

  private feature(q: TrailSection<Kind>, f: TrailFix, v: number, x: number, z: number, o: NearBase): number {
    const lat = f.lat;
    switch (q.kind) {
      case 'wash': return 0.16 * (valueNoise(x * 0.24, z * 0.24) - 0.5) - 0.08 * (bell(lat - 0.85, 0.32) + bell(lat + 0.85, 0.32));
      case 'deepsand': {
        // Humps blown together between the tracks of earlier trucks
        const w = Math.sin(v * 0.05) * 0.5;
        return 0.46 * (valueNoise(x * 0.17 + 3, z * 0.17) - 0.5) - 0.15 * (bell(lat - 0.85 - w, 0.34) + bell(lat + 0.85 - w, 0.34)) + 0.05 * bell(lat - w, 0.4);
      }
      // Short waves shaken up by faster traffic, deeper on some metres than on others
      case 'washboard': return 0.055 * Math.cos((v * 6.2832) / 2.25) * (0.35 + 0.65 * smooth(0.3, 0.6, valueNoise(v * 0.05, 4.1)));
      case 'steps': {
        // Ledges of hard rock across the way, a little slanted; the ground between them is nearly level.
        const up = this.pointAt(q.to - 20).y > this.pointAt(q.from + 20).y ? 1 : -1, L = 8.4, u = (v + lat * 0.45 * Math.sin(Math.floor(v / 40) * 2.1)) / L, i = Math.floor(u), r = u - i;
        const h = 0.27 + 0.14 * hash(i, 21);
        return up * h * (smooth(0.44, 0.44 + 0.9 / L, r) - r) + 0.10 * (valueNoise(x * 0.7, z * 0.7) - 0.5);
      }
      case 'choke': {
        // Boulders washed down the gorge, one per cell, half buried in sand; the right-hand side is a little kinder.
        let h = 0;
        const C = 2.5, cx = Math.floor(x / C), cz = Math.floor(z / C);
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
          const a = cx + i, b = cz + j, r = 0.85 + hash(a, b) * 0.6;
          if (hash(a + 7, b) < 0.22) continue;
          const d = Math.hypot(x - (a + 0.2 + hash(a, b + 3) * 0.6) * C, z - (b + 0.2 + hash(a, b + 5) * 0.6) * C) / r;
          if (d < 1) h = Math.max(h, (0.24 + 0.30 * hash(a, b + 9)) * Math.sqrt(1 - d * d));
        }
        if (h > 0.05) { o.rock = 2.6; o.sand *= 0.3; }
        return h * (lat > 0 ? 0.78 : 1) + 0.10 * (valueNoise(x * 0.3, z * 0.3) - 0.5);
      }
      case 'dome': return 0.42 * (valueNoise(x * 0.15, z * 0.15) - 0.5) + 0.12 * (valueNoise(x * 0.5, z * 0.5) - 0.5);
      case 'gully': {
        // A flood has cut a notch along the way: first keep it between the wheels, later it crosses from side to side.
        const len = q.to - q.from, w = v < len * 0.55 ? 0.24 * Math.sin(v * 0.055) : 1.75 * Math.tanh(2.6 * Math.sin((v - len * 0.55) * 0.075));
        return -0.58 * bell(lat - w, 0.42) + 0.08 * (valueNoise(x * 0.6, z * 0.6) - 0.5);
      }
      case 'side': {
        // Slabs of rock, and notches where the outer edge has broken away
        const bite = Math.max(0, valueNoise(f.s * 0.11, 6.6) - 0.62) * 0.9;
        return -bite * smooth(0.2, f.hw, -lat) + 0.12 * (valueNoise(x * 0.55, z * 0.55) - 0.5);
      }
      case 'switch': {
        const g = Math.sin(v * 0.05) * (f.hw - 0.3);
        return -0.15 * bell(lat - g, 0.45) + 0.13 * (valueNoise(x * 0.6, z * 0.6) - 0.5);
      }
      case 'jumps': {
        // Table tops: ramp, flat, long landing
        const c = v % 74, top = 0.45 + 0.5 * hash(Math.floor(v / 74), 5);
        return top * smooth(12, 22, c) * (1 - smooth(27, 42, c));
      }
      case 'dunes': return 0.14 * (valueNoise(x * 0.26, z * 0.26) - 0.5);
      case 'twist': {
        // Pots ground into the rock by floods, left and right in turn
        const i = Math.floor(v / 5.4), side = i & 1 ? 1 : -1;
        return -0.44 * bell(v - (i + 0.5) * 5.4, 1.35) * bell(lat - side * 1.0, 0.85) + 0.10 * bell(v - (i + 0.5) * 5.4, 1.35) * bell(lat + side * 1.0, 0.8);
      }
      case 'hills': return 0.14 * (valueNoise(x * 0.4, z * 0.4) - 0.5);
      default: return 0;
    }
  }

  /** Share of tree places that carry a juniper; below zero nothing at all may stand there. */
  cover(x: number, z: number): number {
    const f = this.near(x, z);
    if (this.campGap(x, z) < 6 || this.saltAt(x, z) > 0) return -1;
    if (f && f.d < 60) {
      const k = this.sectionAt(f.s).kind;
      if (k === 'slot' || k === 'side' || k === 'dunes' || k === 'ford') return -1;
      if (f.d < f.hw + 9) return 0;
    }
    // Blocks lie at the foot of the cliffs, they do not stick to the wall.
    if (Math.hypot(this.height(x + 5, z) - this.height(x - 5, z), this.height(x, z + 5) - this.height(x, z - 5)) > 7.5) return -1;
    return 0.16 * smooth(0.45, 0.75, valueNoise(x * 0.008 + 5.5, z * 0.008));
  }

  plants(tex: FoliageTextures): PineAssets {
    this.foliage = tex;
    return canyonPlants(tex);
  }

  decorate(group: THREE.Group, top: (x: number, z: number) => number, water: THREE.Material): { geos: THREE.BufferGeometry[]; mats: THREE.Material[]; textures: THREE.Texture[] } {
    return decorateCanyon(this, group, top, water);
  }
}
