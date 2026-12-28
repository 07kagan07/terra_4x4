import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { weatherSurface } from '../render/atmosphere';
import type { Biome, KonyaaltiMapJson } from './konyaaltiMapWorld';
import { valueNoise, type NearBase } from './nearGround';
import type { RegionNet } from './regionNet';
import type { MapId } from './worldTypes';
import { TrailCourse, Heights, bell, clamp, hash, smooth, spawnList, type CourseSpec, type Laid, type Station, type TrailFix, type TrailSection } from './trailCourse';

/**
 * The forest course: a loop of about twelve kilometres from a camp in the valley over a snowy pass and back, laid out
 * in code. Everything that makes a stretch easy or hard is part of the ground itself, so the tyres feel it.
 */

export type Kind = 'plain' | 'mud' | 'whoops' | 'ruts' | 'rocks' | 'flow' | 'climb' | 'snow' | 'deepsnow' | 'icedown' | 'twist' | 'ford' | 'logs' | 'swamp' | 'jumps' | 'side' | 'hills' | 'bridge';
/** Half width of the way per kind of stretch: mostly one truck wide */
export const widthOf: Record<Kind, number> = {
  plain: 2.1, mud: 1.55, whoops: 1.5, ruts: 1.55, rocks: 1.9, flow: 1.85, climb: 1.6, snow: 1.65, deepsnow: 1.75, icedown: 1.7, twist: 1.7, ford: 2.2, logs: 1.65, swamp: 2.9, jumps: 2.3, side: 1.45, hills: 1.5, bridge: 2.0
};
/** Waves along the way: height (m) and length (m) */
export const waveOf: Partial<Record<Kind, [number, number]>> = {
  plain: [0.8, 70], mud: [0.8, 66], whoops: [0.7, 80], ruts: [0.6, 70], flow: [1.5, 82], climb: [0.7, 48], snow: [1.3, 72], deepsnow: [0.8, 84], side: [1.0, 74], hills: [3.0, 60], jumps: [0.5, 110]
};
/** Snow lies above this height */
const SNOW_LINE = 940;

/** The loop, x and z in metres. North is towards the pass. */
const LOOP = [
  0, 0, -260, -120, -520, -40, -800, -260, -1050, -140, -1350, -380, -1500, -760, -1250, -1050, -1480, -1400, -1150, -1650, -820, -1500,
  -600, -1820, -880, -2080, -560, -2300, -250, -2120, -60, -2420, 260, -2640, 560, -2500, 520, -2180, 830, -2060, 1120, -2280, 1400, -2020,
  1250, -1700, 1520, -1450, 1380, -1120, 1000, -1180, 760, -920, 1050, -640, 1320, -420, 1080, -120, 720, -260, 420, 60, 190, 90, 75, 66
];

/** Order of the stretches with their share of the way. */
const PLAN: CourseSpec<Kind>['plan'] = [
  ['plain', 'Kamp Çıkışı', 380, 1, 'Isınma turu. 4H yeter.'],
  ['mud', 'Çamurlu Patika', 620, 2, 'Gazı kesme, düz çizgide kal.'],
  ['whoops', 'Zıpzıp Orman', 440, 1, 'Dalgaların ritmini yakala.'],
  ['ruts', 'Derin Tekerlek İzleri', 520, 3, 'İzlerin dışına ya da sırtına çık.'],
  ['side', 'Yamaç Geçidi', 400, 3, 'Araç yana yatar. Yavaş git, direksiyonu yokuş yukarı tut.'],
  ['flow', 'Çam Virajları', 560, 1, 'Akıcı ve hızlı. Virajdan önce frenle.'],
  ['rocks', 'Kaya Bahçesi', 300, 3, '4L, ağır ağır. Lastiği taşın üstüne koy.'],
  ['climb', 'Keçi Tırmanışı', 640, 3, 'Kaygan ve dik. 4L, düşük lastik havası, arka kilit.'],
  ['snow', 'Kar Sınırı', 760, 2, 'Kar başlıyor, yumuşak direksiyon.'],
  ['deepsnow', 'Zirve Geçidi', 1050, 4, 'Derin kar. Lastik havasını düşür, 4L tak, durma.'],
  ['icedown', 'Karlı İniş', 900, 3, 'Motor freni ve HDC. Fren kilitleme.'],
  ['twist', 'Çapraz Çukurlar', 320, 2, 'Kilitler açık, tekerler havada kalacak.'],
  ['hills', 'Deve Sırtı', 420, 2, 'Dik iniş çıkışlar. Tepede gazı kes, inişte motor freni.'],
  ['flow', 'Vadi Yolu', 440, 1, 'Nefes al, manzaranın tadını çıkar.'],
  ['ford', 'Dere Geçidi', 240, 2, 'Sabit hızla gir, suyun içinde durma.'],
  ['side', 'Yan Yatan Patika', 340, 3, 'Tek araçlık ve eğik. Ağaçlara yaslanma.'],
  ['logs', 'Kütük Basamakları', 240, 2, 'Kütüklere dik gir.'],
  ['swamp', 'Bataklık', 480, 4, 'En zor yer. Vinç ve arkadaş lazım olabilir.'],
  ['hills', 'Testere Tepeler', 320, 2, 'Çık, in, tekrar çık. Hızını koru.'],
  ['jumps', 'Rampalar', 420, 1, 'Eğlence zamanı! Havada gazı kes.'],
  ['mud', 'Son Çamur', 300, 2, 'Bitişten önce son sınav.'],
  ['flow', 'Son Sürat', 380, 1, 'Finişe bas!']
];

/** Starting points for the menu */
export const TRAIL_SPAWNS = spawnList(PLAN, 'Kamp (süreli tur)');

// --- land -----------------------------------------------------------------------------------------------------------------

/** Mountains before the course is cut into them */
function land(x: number, z: number): number {
  const g = (cx: number, cz: number, r: number): number => Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (2 * r * r));
  const far = Math.hypot(x, z + 1300);
  const ridge = (f: number, o: number): number => 1 - Math.abs(valueNoise(x * f + o, z * f - o) * 2 - 1);
  let h = 610 + 560 * g(280, -2650, 1050) + 95 * g(-1450, -1350, 620) + 110 * g(1500, -1500, 420);
  h += (valueNoise(x * 0.0011 + 7.7, z * 0.0011) - 0.5) * 130 + (valueNoise(x * 0.0031, z * 0.0031 + 3.1) - 0.5) * 52 + (valueNoise(x * 0.0093 + 1.9, z * 0.0093) - 0.5) * 15;
  // High ranges all around keep the end of the map out of sight.
  const wall = smooth(2600, 6200, far);
  h += wall * (420 + 620 * ridge(0.00042, 11.3) + 260 * ridge(0.0013, 4.1));
  return h;
}

const SPEC: CourseSpec<Kind> = {
  loop: LOOP, plan: PLAN, land, widthOf, waveOf, snowLine: SNOW_LINE,
  gentle: { climb: 0.22, hills: 0.08, side: 0.10, icedown: 0.20, deepsnow: 0.10, snow: 0.12, mud: 0.11, ruts: 0.11 },
  upTo: { mud: 0.07, ruts: 0.10, climb: 0.21, snow: 0.105, deepsnow: 0.075, twist: 0.07, hills: 0.30, side: 0.17, flow: 0.24, rocks: 0.14, whoops: 0.18 },
  still: ['swamp', 'ford'], upright: ['logs', 'jumps', 'twist']
};

// --- the course as a theme of the open world ------------------------------------------------------------------------------

/** What differs between the maps made of this forest */
export interface ForestPlan {
  course: CourseSpec<Kind> | Laid<Kind>;
  land: (x: number, z: number) => number;
  snowLine: number;
  /** Northern edge of the fine heights */
  z0: number;
  /** Radius (m) of level ground around a place of the way, 0 = none */
  flat: (p: Station, kind: Kind, length: number) => number;
}
const FOREST: ForestPlan = {
  course: SPEC, land, snowLine: SNOW_LINE, z0: -4100,
  flat: (p, k, length) => (k === 'swamp' ? 62 : k === 'ford' ? 58 : p.s < 90 || p.s > length - 60 ? 70 : k === 'side' ? 20 : 0)
};

export interface Pool { x: number; z: number; r: number; level: number; depth: number; tx: number; tz: number; long: number }

export class ForestTrail extends TrailCourse<Kind> {
  readonly mapId: MapId = 'orman_parkuru';
  readonly title: string = 'Orman Parkuru';
  readonly dem: KonyaaltiMapJson['dem'];
  readonly pines = 21000;
  readonly snowLine: number;
  /** Share of loose snow on the way; the rest is trodden hard */
  readonly packing = { way: 0.52, pass: 0.56, drift: 0.62 };
  private readonly outer: Heights;
  private readonly inner: Heights;
  readonly pools: Pool[] = [];
  protected readonly logs: number[] = [];

  private readonly z0: number;

  constructor(plan = FOREST, net: RegionNet<Kind> | null = null) {
    super(plan.course, net);
    const { st, length } = this, { land } = plan;
    this.snowLine = plan.snowLine;
    this.z0 = plan.z0;
    this.outer = new Heights(-8000, -9300, 64, 251, land);
    // Fine heights around the course; the hillside leans gently towards it, wider where water has to lie level.
    const n = 460, cell = 12, x0 = -2800, z0 = plan.z0, near = new Float32Array(n * n).fill(1e9), ny = new Float32Array(n * n), wide = new Float32Array(n * n), who = new Int32Array(n * n);
    for (const [si, p] of st.entries()) {
      const k = this.sectionAt(p.s).kind, w = plan.flat(p, k, length), R = 9;
      const ci = Math.round((p.x - x0) / cell), cj = Math.round((p.z - z0) / cell);
      for (let j = Math.max(0, cj - R); j <= Math.min(n - 1, cj + R); j++) for (let i = Math.max(0, ci - R); i <= Math.min(n - 1, ci + R); i++) {
        const d = Math.hypot(x0 + i * cell - p.x, z0 + j * cell - p.z), o = j * n + i;
        if (d < near[o]) { near[o] = d; ny[o] = p.y; wide[o] = w; who[o] = si; }
      }
    }
    this.inner = new Heights(x0, z0, cell, n, (x, z) => {
      const o = Math.round((z - z0) / cell) * n + Math.round((x - x0) / cell), h = land(x, z);
      if (near[o] > 108) return h;
      // Beside a leaning way the hill goes on in the same direction, a little steeper.
      const p = st[who[o]], lat = clamp((z - p.z) * p.tx - (x - p.x) * p.tz, -30, 30), own = ny[o] + p.cb * (lat + 0.35 * Math.sign(lat) * Math.max(0, Math.abs(lat) - p.hw - 2));
      const diff = Math.abs(h - own), flat = Math.max(p.hw + 7, wide[o]);
      return own + (h - own) * smooth(flat, Math.min(107, flat + 14 + diff * 2.2), near[o]);
    });
    this.dem = { minX: -8000, maxX: 8000, minZ: -9300, maxZ: 6700, nx: 251, nz: 251, heights: Array.from(this.outer.v) };

    this.layWater();
    this.layTrees();
  }

  height(x: number, z: number): number {
    const e = Math.min(x + 2700, 2650 - x, z - this.z0 - 100, this.z0 + 5450 - z);
    if (e <= 0) return this.outer.at(x, z);
    const h = this.inner.at(x, z);
    return e >= 200 ? h : this.outer.at(x, z) + (h - this.outer.at(x, z)) * smooth(0, 200, e);
  }

  protected layWater(): void {
    for (const q of this.sections) {
      const mid = (q.from + q.to) / 2, len = q.to - q.from;
      if (q.kind === 'ford') {
        // A brook widened by the wheels, straight across the way
        const p = this.pointAt(mid), tx = Math.sin(p.heading), tz = Math.cos(p.heading);
        this.pools.push({ x: p.x, z: p.z, r: 11, level: p.y - 0.12, depth: 0.48, tx: -tz, tz: tx, long: 5 });
      } else if (q.kind === 'swamp') {
        for (const [f, lat, r, depth] of [[0.14, 1.5, 11, 0.5], [0.34, -2.5, 14, 0.68], [0.55, 2, 13, 0.8], [0.78, -1, 16, 0.62]]) {
          const p = this.pointAt(q.from + len * f, lat);
          this.pools.push({ x: p.x, z: p.z, r, level: p.y - 0.10, depth, tx: Math.sin(p.heading + f * 5), tz: Math.cos(p.heading + f * 5), long: 1.5 });
        }
      } else if (q.kind === 'logs') {
        for (let s = q.from + 16; s < q.to - 12; s += 13 + hash(s, 3) * 7) this.logs.push(s);
      }
    }
  }

  protected layTrees(): void {
    const put = (s: number, lat: number, i: number) => {
      const p = this.pointAt(s, lat), f = this.fix(p.x, p.z);
      if (f && f.d < f.hw + 1.9) return;
      if (this.pools.some((o) => this.inPool(o, p.x, p.z) > -0.1) || this.campGap(p.x, p.z) < 0) return;
      this.edgeTrees.push([p.x, p.z, hash(i, 5) * 6.28, 0.72 + hash(i, 6) * 0.6]);
    };
    let i = 0, anchor = 0;
    for (let s = 30; s < this.length - 25; s += 5.5) for (const side of [-1, 1]) {
      i++;
      if (hash(i, 1) < 0.24) continue;
      const along = s + hash(i, 2) * 4;
      put(along, side * (this.widthAt(along) + 2.1 + hash(i, 3) ** 1.6 * 13), i);
      const t = this.edgeTrees[this.edgeTrees.length - 1], k = this.sectionAt(s);
      // Trees a winch cable can reach, closer together where people get stuck
      if (t && s > anchor && k.level >= 2) {
        const f = this.fix(t[0], t[1]);
        if (!f || f.d > 12 || Math.abs(f.s - s) > 8) continue;
        this.winchAnchors.push({ id: `tree-${i}`, position: new THREE.Vector3(t[0], this.height(t[0], t[1]) + 0.9, t[1]), kind: 'tree' });
        anchor = s + (k.level >= 3 ? 11 : 24);
      }
    }
  }

  /** Distance to the open camp ground, negative inside */
  campGap(x: number, z: number): number { return Math.hypot(x - 62, z - 14) - 52; }

  /** 1 in the middle of a pool, 0 at its shore, negative outside */
  protected inPool(p: Pool, x: number, z: number): number {
    const dx = x - p.x, dz = z - p.z, u = (dx * p.tx + dz * p.tz) / p.long, v = -dx * p.tz + dz * p.tx;
    return 1 - Math.hypot(u, v) / p.r - (valueNoise(x * 0.17, z * 0.17) - 0.5) * 0.35;
  }

  protected snowAt(x: number, z: number, y: number): number {
    return smooth(this.snowLine - 25, this.snowLine + 55, y + (valueNoise(x * 0.013, z * 0.013) - 0.5) * 90 + (valueNoise(x * 0.09, z * 0.09) - 0.5) * 26);
  }

  biome(x: number, z: number, y: number, slope: number, b: Biome): void {
    const n1 = valueNoise(x * 0.021, z * 0.021), n2 = valueNoise(x * 0.083 + 9.1, z * 0.083), patch = smooth(0.32, 0.68, n1 * 0.6 + n2 * 0.4), rocky = smooth(0.42, 0.75, slope);
    b.litter = 0.80 - patch * 0.45; b.grass = 0.12 + patch * 0.55; b.dirt = 0.14; b.rock = rocky * 1.1;
    b.mud = b.sand = b.wet = 0;
    const bog = smooth(0.66, 0.80, valueNoise(x * 0.034 + 41.7, z * 0.034 - 13.2)) * (1 - smooth(0.12, 0.24, slope));
    b.mud = bog * 1.3; b.wet = bog * 0.8;
    const camp = 1 - smooth(-14, 4, this.campGap(x, z));
    b.dirt += camp * 1.2; b.mud *= 1 - camp; b.wet *= 1 - camp;
    const f = this.fix(x, z);
    if (f && f.d < f.hw + 5) {
      const on = 1 - smooth(f.hw - 0.3, f.hw + 1.7, f.d);
      // Bare soil on the bank beside the way
      b.dirt += 0.45 * bell(f.d - f.hw - 0.75, 0.8);
      b.dirt += on * 1.3; b.grass *= 1 - on * 0.85; b.litter *= 1 - on * 0.75; b.mud *= 1 - on; b.wet *= 1 - on;
      const q = this.sectionAt(f.s), k = this.strength(q, f, 1.2);
      if (k > 0) {
        const wave = smooth(0.25, 0.6, valueNoise(f.s * 0.045, 3.3)), m = q.kind === 'mud' ? 0.35 + 0.65 * wave : q.kind === 'ruts' ? 0.9 : q.kind === 'swamp' ? 1 : q.kind === 'climb' ? 0.08 + 0.42 * wave : q.kind === 'twist' ? 0.35 : q.kind === 'logs' ? 0.4 * wave : 0;
        b.mud += m * k * 2.4; b.wet = Math.max(b.wet, m * k * 0.9); b.dirt *= 1 - m * k * 0.7;
        if (q.kind === 'rocks') { b.rock += k * 1.6; b.dirt *= 1 - k * 0.4; }
      }
    }
    for (const p of this.pools) {
      if (Math.abs(p.x - x) > 90 || Math.abs(p.z - z) > 90) continue;
      const k = smooth(-0.6, 0.05, this.inPool(p, x, z));
      b.mud += k * 1.5; b.wet = Math.max(b.wet, k); b.grass *= 1 - k * 0.7; b.litter *= 1 - k;
    }
    const snow = this.snowAt(x, z, y) * (1 - rocky * 0.75);
    if (snow > 0) {
      const keep = 1 - snow;
      b.dirt *= keep; b.grass *= keep; b.litter *= keep; b.mud *= 1 - snow * 0.92; b.wet *= keep; b.rock *= 1 - snow * 0.5;
      b.snow = snow * 1.6;
    } else b.snow = 0;
  }

  /** Everything the wheels should notice. `o.height` holds the plain way or hillside. */
  shape(x: number, z: number, o: NearBase): void {
    const f = this.fix(x, z);
    // Never quite zero on the way: a road without any dirt counts as tarmac.
    o.dirtRoad *= 0.06 + 0.94 * (1 - smooth(0.05, 0.5, o.snow)) * (1 - smooth(0.4, 1.2, o.mud));
    if (f && f.d < f.hw + 4) {
      const q = this.sectionAt(f.s), k = this.strength(q, f), v = f.s - q.from;
      if (k > 0) o.height += k * this.feature(q, f, v, x, z, o);
      o.height += this.edge(q, f, x, z) * (1 - smooth(0.2, 0.7, o.snow));
      // Earlier wheels have packed the snow on the way; beside it the truck sinks to the axles.
      if (o.snow > 0.2) {
        const packed = 1 - smooth(f.hw + 0.3, f.hw + 1.5, f.d), P = this.packing;
        const share = q.kind === 'deepsnow' ? P.pass + (P.drift - P.pass) * smooth(0.55, 0.8, valueNoise(x * 0.055 + 2, z * 0.055)) * smooth(60, 160, v) : P.way;
        // The trodden way lies lower than the snow around it, so its edges guide the wheels.
        o.height += 0.2 * Math.min(1, o.snow) * smooth(f.hw - 0.15, f.hw + 0.7, f.d) * (1 - smooth(f.hw + 1.6, f.hw + 4, f.d));
        o.dirt = Math.max(o.dirt, (o.snow * (1 - share) * packed) / share);
      }
    }
    for (const p of this.pools) {
      if (Math.abs(p.x - x) > 90 || Math.abs(p.z - z) > 90) continue;
      const k = this.inPool(p, x, z);
      if (k < -0.7) continue;
      const bed = p.level - p.depth * smooth(0, 0.55, k) + 0.02;
      const t = smooth(-0.55, 0.02, k);
      o.height += (Math.min(bed + 0.10 * (1 - smooth(0, 0.2, k)), o.height) - o.height) * t;
      if (k > -0.25) o.waterY = p.level;
    }
  }

  /** The way is worn down by wheels, and the digger that cut it left the soil in a bank along both sides. */
  protected edge(q: TrailSection<Kind>, f: TrailFix, x: number, z: number): number {
    // Water, logs and the two ends keep level ground
    const flat = (k: Kind): boolean => k === 'ford' || k === 'swamp' || k === 'logs';
    if (flat(q.kind)) return 0;
    const i = this.sections.indexOf(q), on = smooth(50, 80, f.s) * (1 - smooth(this.length - 80, this.length - 50, f.s))
      * (i > 0 && flat(this.sections[i - 1].kind) ? smooth(q.from, q.from + 12, f.s) : 1)
      * (i + 1 < this.sections.length && flat(this.sections[i + 1].kind) ? 1 - smooth(q.to - 12, q.to, f.s) : 1);
    if (on <= 0) return 0;
    const worn = -0.13 * (1 - smooth(f.hw - 0.45, f.hw + 0.25, f.d));
    // More soil on one side than on the other, with gaps where it has washed away
    const side = f.lat > 0 ? 31.7 : 0, size = 0.17 + 0.23 * smooth(0.22, 0.72, valueNoise(f.s * 0.06 + side, 9.4 + side)) + 0.07 * (valueNoise(x * 0.8, z * 0.8) - 0.5);
    const out = f.d - f.hw - 0.75;
    return on * (worn + size * Math.exp(-((out / (out < 0 ? 0.55 : 1.0)) ** 2)));
  }

  private feature(q: TrailSection<Kind>, f: TrailFix, v: number, x: number, z: number, o: NearBase): number {
    const lat = f.lat;
    switch (q.kind) {
      case 'whoops': return 0.17 * (1 - Math.cos((v * 6.2832) / 8.5)) * (0.55 + 0.45 * smooth(0, 60, v)) - 0.1;
      case 'jumps': {
        // Table tops: ramp, flat, long landing
        const c = v % 74, top = 0.5 + 0.55 * hash(Math.floor(v / 74), 9);
        return top * smooth(12, 22, c) * (1 - smooth(27, 42, c));
      }
      case 'ruts': {
        const w = Math.sin(v * 0.045) * Math.max(0.2, f.hw - 1.2) * 0.9;
        return -0.20 * (bell(lat - 0.83 - w, 0.26) + bell(lat + 0.83 - w, 0.26)) * (0.6 + 0.4 * valueNoise(v * 0.08, 1.7)) + 0.07 * bell(lat - w, 0.4);
      }
      case 'mud': return -0.10 * smooth(0.35, 0.7, valueNoise(f.s * 0.045, 3.3)) - 0.10 * (bell(lat - 0.85, 0.3) + bell(lat + 0.85, 0.3)) * valueNoise(f.s * 0.06, 8.8);
      case 'swamp': return (valueNoise(x * 0.4, z * 0.4) - 0.6) * 0.42;
      case 'climb': {
        // Rain has cut gullies that wander across the way
        const g = Math.sin(v * 0.06) * (f.hw - 0.4);
        return -0.24 * bell(lat - g, 0.42) - 0.13 * bell(lat - Math.sin(v * 0.043 + 2) * (f.hw - 0.1), 0.35) + (valueNoise(x * 0.9, z * 0.9) - 0.5) * 0.12;
      }
      case 'twist': {
        const i = Math.floor(v / 5.2), side = i & 1 ? 1 : -1;
        return -0.42 * bell(v - (i + 0.5) * 5.2, 1.35) * bell(lat - side * 1.0, 0.85) + 0.10 * bell(v - (i + 0.5) * 5.2, 1.35) * bell(lat + side * 1.0, 0.8);
      }
      case 'logs': {
        for (const s of this.logs) { const d = Math.abs(f.s - s); if (d < 1) return 0.19 * Math.sqrt(Math.max(0, 1 - (d / 0.42) ** 2)) + 0.05 * bell(d - 0.6, 0.3); }
        return 0;
      }
      case 'rocks': {
        // Rounded blocks, one per cell, with a gap here and there; the right-hand side is a little kinder.
        let h = 0;
        const C = 1.75, cx = Math.floor(x / C), cz = Math.floor(z / C);
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
          const a = cx + i, b = cz + j, r = 0.45 + hash(a, b) * 0.5;
          if (hash(a + 7, b) < 0.25) continue;
          const d = Math.hypot(x - (a + 0.2 + hash(a, b + 3) * 0.6) * C, z - (b + 0.2 + hash(a, b + 5) * 0.6) * C) / r;
          if (d < 1) h = Math.max(h, (0.10 + 0.24 * hash(a, b + 9)) * Math.sqrt(1 - d * d));
        }
        return h * (lat > 0 ? 0.7 : 1);
      }
      case 'deepsnow': {
        // Drifts blown across the pass
        o.snow = Math.max(o.snow, 1.6);
        return 0.26 * smooth(0.55, 0.8, valueNoise(x * 0.055 + 2, z * 0.055)) * smooth(60, 160, v) + 0.10 * (valueNoise(x * 0.3, z * 0.3) - 0.5);
      }
      case 'icedown': return -0.10 * (bell(lat - 0.85, 0.32) + bell(lat + 0.85, 0.32));
      default: return 0;
    }
  }

  /** Share of tree places that carry a tree */
  cover(x: number, z: number, y: number): number {
    if (this.campGap(x, z) < 3 || this.pools.some((p) => Math.abs(p.x - x) < 90 && Math.abs(p.z - z) < 90 && this.inPool(p, x, z) > -0.35)) return 0;
    const stand = valueNoise(x * 0.009 + 5.5, z * 0.009);
    return (0.40 + stand * 0.75) * (1 - smooth(this.snowLine + 150, this.snowLine + 270, y) * 0.75);
  }

  // --- things to look at --------------------------------------------------------------------------------------------------

  /** Camp, start arch, marker poles, logs and water. `top` = height of the ground as driven. */
  decorate(group: THREE.Group, top: (x: number, z: number) => number, water: THREE.Material): { geos: THREE.BufferGeometry[]; mats: THREE.Material[]; textures: THREE.Texture[] } {
    const geos: THREE.BufferGeometry[] = [], textures: THREE.Texture[] = [];
    const paint = weatherSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
    const cloth = weatherSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }));
    const mats: THREE.Material[] = [paint, cloth];
    const tint = (g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry => {
      const q = g.index ? g.toNonIndexed() : g, c = new THREE.Color(hex), a = new Float32Array(q.attributes.position.count * 3);
      for (let i = 0; i < a.length; i += 3) a.set([c.r, c.g, c.b], i);
      q.setAttribute('color', new THREE.BufferAttribute(a, 3));
      q.deleteAttribute('uv');
      return q;
    };
    const add = (parts: THREE.BufferGeometry[], mat: THREE.Material, name: string, shadow = true): THREE.Mesh => {
      const g = mergeGeometries(parts, false)!;
      geos.push(g);
      const m = new THREE.Mesh(g, mat);
      m.name = name;
      m.castShadow = shadow;
      m.receiveShadow = true;
      group.add(m);
      return m;
    };
    const solid = (x: number, z: number, h: number, r: number, hx = 0, hz = 0, yaw = 0) => {
      const y = this.height(x, z);
      this.obstacles.push({ x, z, yMin: y - 1, yMax: y + h, radius: r, hx, hz, cos: Math.cos(yaw), sin: Math.sin(yaw) });
    };

    // Marker poles, red and white, alternating sides; above the snow line they are the only sign of the way.
    const pole = mergeGeometries([0, 1, 2, 3].map((k) => tint(new THREE.CylinderGeometry(0.035, 0.035, 0.42, 6).translate(0, 0.21 + k * 0.42, 0), k & 1 ? 0xf2f2ee : 0xc8261d)), false)!, spots: THREE.Matrix4[] = [];
    for (let s = 24, i = 0; s < this.length; s += 26, i++) {
      const p = this.pointAt(s, (i & 1 ? 1 : -1) * (this.widthAt(s) + 0.8));
      const f = this.fix(p.x, p.z);
      if (f && f.d < f.hw + 0.5) continue;
      spots.push(new THREE.Matrix4().makeRotationY(i).setPosition(p.x, top(p.x, p.z) - 0.05, p.z));
    }
    const poles = new THREE.InstancedMesh(pole, paint, spots.length);
    spots.forEach((m, i) => poles.setMatrixAt(i, m));
    poles.name = 'TrailPoles';
    poles.computeBoundingSphere();
    group.add(poles);
    geos.push(pole);

    // Logs across the way, half sunk into the ground
    const trunks: THREE.BufferGeometry[] = [];
    this.logs.forEach((s, i) => {
      const p = this.pointAt(s), y = p.y, half = this.widthAt(s) + 1.3, bark = new THREE.CylinderGeometry(0.24, 0.27, half * 2, 9).rotateZ(Math.PI / 2).rotateY(p.heading).translate(p.x, y - 0.055, p.z);
      trunks.push(tint(bark, i & 1 ? 0x5b4533 : 0x6a523c));
      for (const e of [-1, 1]) trunks.push(tint(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 9).rotateZ(Math.PI / 2).translate(e * (half + 0.01), 0, 0).rotateY(p.heading).translate(p.x, y - 0.055, p.z), 0xb79a6c));
    });
    if (trunks.length) add(trunks, paint, 'TrailLogs');

    // Water
    const discs: THREE.BufferGeometry[] = this.pools.map((p) => new THREE.CircleGeometry(p.r * 1.35, 28).rotateX(-Math.PI / 2).scale(p.long, 1, 1).rotateY(-Math.atan2(p.tz, p.tx)).translate(p.x, p.level, p.z));
    if (discs.length) { const m = add(discs, water, 'TrailWater', false); m.receiveShadow = false; m.renderOrder = 5; }

    this.camp(group, add, tint, solid, top, paint, cloth, textures, mats);
    return { geos, mats, textures };
  }

  private camp(group: THREE.Group, add: (p: THREE.BufferGeometry[], m: THREE.Material, n: string) => THREE.Mesh, tint: (g: THREE.BufferGeometry, hex: number) => THREE.BufferGeometry,
    solid: (x: number, z: number, h: number, r: number, hx?: number, hz?: number, yaw?: number) => void, top: (x: number, z: number) => number, paint: THREE.Material, cloth: THREE.Material, textures: THREE.Texture[], mats: THREE.Material[]): void {
    const wood: THREE.BufferGeometry[] = [], cloths: THREE.BufferGeometry[] = [];
    const arch = (s: number, text: string, sub: string, color: string) => {
      const p = this.pointAt(s), H = 5.2, W = this.widthAt(s) + 1.5, rx = -Math.cos(p.heading), rz = Math.sin(p.heading);
      for (const e of [-1, 1]) {
        const x = p.x + rx * W * e, z = p.z + rz * W * e;
        wood.push(tint(new THREE.CylinderGeometry(0.17, 0.2, H + 1, 9).translate(x, top(x, z) + H / 2 - 0.4, z), 0x6d5138));
        solid(x, z, H, 0.22);
      }
      wood.push(tint(new THREE.BoxGeometry(W * 2 + 1.2, 0.22, 0.26).translate(0, H + 0.1, 0).rotateY(p.heading).translate(p.x, p.y, p.z), 0x7a5c40));
      const c = document.createElement('canvas');
      c.width = 1024; c.height = 160;
      const g = c.getContext('2d')!;
      g.fillStyle = color; g.fillRect(0, 0, 1024, 160);
      for (let i = 0; i < 128; i++) { g.fillStyle = (i + (i >> 6)) & 1 ? '#111' : '#fff'; g.fillRect((i % 64) * 16, i < 64 ? 0 : 144, 16, 16); }
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = '900 76px "Segoe UI", Arial, sans-serif'; g.fillText(text, 512, 66);
      g.font = '600 30px "Segoe UI", Arial, sans-serif'; g.fillText(sub, 512, 122);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8;
      textures.push(t);
      const m = weatherSurface(new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }));
      mats.push(m);
      for (const e of [0, Math.PI]) {
        const b = new THREE.Mesh(new THREE.PlaneGeometry(W * 2 - 0.5, 1.02), m);
        b.position.set(p.x - Math.sin(p.heading + e) * 0.15, p.y + H - 0.55, p.z - Math.cos(p.heading + e) * 0.15);
        b.rotation.y = p.heading + e + Math.PI;
        group.add(b);
      }
    };
    arch(14, 'BAŞLANGIÇ', `ORMAN PARKURU  •  ${(this.length / 1000).toFixed(1)} KM`, '#1f5a38');
    arch(this.length - 12, 'FİNİŞ', 'ÇAMUR • KAR • ORMAN', '#8c1d1a');

    // Tents, fire, benches, a timber store and a table around the clearing
    const cx = 72, cz = 2, at = (a: number, r: number): [number, number] => [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
    [[0.1, 0x3f6b57], [0.9, 0xb5672a], [1.7, 0x3a5876], [-0.7, 0x7c7a3c]].forEach(([a, hex]) => {
      const [x, z] = at(a, 15), y = top(x, z), s = new THREE.Shape([new THREE.Vector2(-1.5, 0), new THREE.Vector2(0, 1.75), new THREE.Vector2(1.5, 0)]);
      cloths.push(tint(new THREE.ExtrudeGeometry(s, { depth: 3.2, bevelEnabled: false }).translate(0, 0, -1.6).rotateY(-a + Math.PI / 2).translate(x, y, z), hex));
      solid(x, z, 1.6, 1.4);
    });
    const fy = top(cx, cz);
    for (let i = 0; i < 11; i++) wood.push(tint(new THREE.IcosahedronGeometry(0.2, 0).translate(cx + Math.cos(i * 0.571) * 0.85, fy + 0.06, cz + Math.sin(i * 0.571) * 0.85), 0x77736b));
    for (let i = 0; i < 6; i++) wood.push(tint(new THREE.CylinderGeometry(0.06, 0.07, 1.1, 6).rotateX(0.9).rotateY(i * 1.05).translate(cx, fy + 0.3, cz), 0x3a2a1f));
    for (const a of [0.5, 1.8, 3.3, 4.7]) { const [x, z] = at(a, 3.4); wood.push(tint(new THREE.CylinderGeometry(0.24, 0.26, 2.2, 8).rotateZ(Math.PI / 2).rotateY(-a + Math.PI / 2).translate(x, top(x, z) + 0.2, z), 0x6a523c)); solid(x, z, 0.5, 0.5); }
    const [lx, lz] = at(-1.9, 19), ly = top(lx, lz);
    for (let r = 0; r < 4; r++) for (let i = 0; i < 6 - r; i++) wood.push(tint(new THREE.CylinderGeometry(0.26, 0.26, 5, 8).rotateX(Math.PI / 2).translate(lx + (i + r * 0.5) * 0.53 - 1.4, ly + 0.26 + r * 0.45, lz), (i + r) & 1 ? 0x6a523c : 0x7a6046));
    solid(lx, lz, 2, 0, 1.8, 2.5, 0);
    for (const [i, hex] of [0xc8261d, 0xf2f2ee, 0x1f5a38].entries()) {
      const [x, z] = at(2.5 + i * 0.16, 18), y = top(x, z);
      wood.push(tint(new THREE.CylinderGeometry(0.04, 0.05, 6.5, 6).translate(x, y + 3.2, z), 0xb9bfc2));
      cloths.push(tint(new THREE.PlaneGeometry(1.7, 1.05, 4, 1).translate(0.87, 0, 0).rotateY(0.4 + i * 0.2).translate(x, y + 5.8, z), hex));
      solid(x, z, 6, 0.08);
    }
    add(wood, paint, 'TrailCamp');
    add(cloths, cloth, 'TrailCampCloth');
  }
}
