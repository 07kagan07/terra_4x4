import * as THREE from 'three';
import type { Obstacle } from '../physics/tireContactTypes';
import { BeastModel, BIRDS, BirdFlock, ready, standing, type Bird, type BirdPose } from '../world/animalShapes';
import { farFrom, newPose, strideOf, type Beast, type Pose } from '../world/beastBody';
import type { GameWorld, MapPicture, MapSpot } from '../world/worldTypes';

/**
 * Wild animals. The land is cut into squares and each square has its herd or flock for a quarter of an hour, worked out
 * from the place and the clock alone, so everybody in a room meets the same animals. A herd is one point that runs, its
 * animals keep around it; whoever is nearest tells the others where that point is. Nobody is ever run over: they dodge.
 */

const { sin, cos, min, max, abs, hypot, atan2, PI, exp, floor } = Math;
const TAU = PI * 2;
const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const bend = (a: number): number => atan2(sin(a), cos(a));
const near = (a: number, b: number, k: number): number => a + (b - a) * k;

type Land = 'orman' | 'cayir' | 'kaya' | 'kar' | 'su';
type Voice = 'geyik' | 'homurtu' | 'ayi' | 'kurt' | 'karga' | 'ordek' | 'kartal' | 'kanat' | 'toynak' | 'baykus';
interface Kind {
  id: string; n: [number, number]; look: (i: number, r: () => number) => Beast | Bird;
  /** Distance at which it runs from a truck at a fair speed; how fast it runs and walks; room for one (m) */
  shy: number; run: number; walk: number; room: number; size?: [number, number];
  /** Birds: on the ground or the water, or always sailing in the sky */
  air?: 'flock' | 'water' | 'soar'; voice?: Voice; bold?: 'boar' | 'bear';
}
const KINDS: Kind[] = [
  { id: 'geyik', n: [3, 6], look: (i) => (i === 0 ? 'boga' : 'geyik'), shy: 46, run: 13, walk: 1.1, room: 3.6, voice: 'geyik' },
  { id: 'domuz', n: [4, 8], look: (i) => (i < 3 ? 'domuz' : 'yavru'), shy: 30, run: 9.5, walk: 0.9, room: 2, voice: 'homurtu', bold: 'boar' },
  { id: 'tilki', n: [1, 2], look: () => 'tilki', shy: 34, run: 11, walk: 1.2, room: 3 },
  { id: 'ayi', n: [1, 3], look: (i) => (i ? 'ayicik' : 'ayi'), shy: 28, run: 9, walk: 1, room: 2.6, voice: 'ayi', bold: 'bear' },
  { id: 'tavsan', n: [1, 4], look: () => 'tavsan', shy: 20, run: 12, walk: 0.7, room: 3 },
  { id: 'kurt', n: [2, 4], look: () => 'kurt', shy: 42, run: 12, walk: 1.4, room: 3.2, voice: 'kurt' },
  { id: 'keci', n: [4, 7], look: (i) => (i < 2 ? 'teke' : 'keci'), shy: 40, run: 10.5, walk: 0.9, room: 2.6 },
  { id: 'ceylan', n: [4, 8], look: () => 'ceylan', shy: 54, run: 16, walk: 1, room: 3.2 },
  { id: 'colTilkisi', n: [1, 2], look: () => 'colTilkisi', shy: 32, run: 11, walk: 1.2, room: 3 },
  { id: 'ren', n: [5, 9], look: () => 'ren', shy: 42, run: 12, walk: 1, room: 3.2, voice: 'geyik' },
  { id: 'bozkurt', n: [2, 5], look: () => 'bozkurt', shy: 40, run: 12, walk: 1.4, room: 3.2, voice: 'kurt' },
  { id: 'karTavsani', n: [1, 3], look: () => 'karTavsani', shy: 18, run: 12, walk: 0.7, room: 3 },
  { id: 'karTilkisi', n: [1, 2], look: () => 'karTilkisi', shy: 32, run: 11, walk: 1.2, room: 3 },
  { id: 'karga', n: [6, 12], look: () => 'karga', shy: 30, run: 11, walk: 0.4, room: 1.6, air: 'flock', voice: 'karga' },
  { id: 'keklik', n: [6, 10], look: () => 'keklik', shy: 17, run: 13, walk: 0.5, room: 0.9, air: 'flock' },
  { id: 'karKekligi', n: [5, 9], look: () => 'karKekligi', shy: 16, run: 13, walk: 0.5, room: 1, air: 'flock' },
  { id: 'ordek', n: [5, 10], look: (i) => (i % 2 ? 'ordekDisi' : 'ordek'), shy: 30, run: 14, walk: 0.35, room: 1.4, air: 'water', voice: 'ordek' },
  { id: 'leylek', n: [2, 5], look: () => 'leylek', shy: 34, run: 10, walk: 0.5, room: 3.4, air: 'flock' },
  { id: 'balikcil', n: [1, 2], look: () => 'balikcil', shy: 36, run: 9.5, walk: 0.3, room: 5, air: 'flock' },
  { id: 'marti', n: [5, 10], look: () => 'marti', shy: 24, run: 10, walk: 0.4, room: 1.7, air: 'flock' },
  { id: 'kartal', n: [1, 2], look: () => 'kartal', shy: 0, run: 11, walk: 0, room: 16, air: 'soar', voice: 'kartal' },
  { id: 'akbaba', n: [2, 4], look: () => 'akbaba', shy: 0, run: 11, walk: 0, room: 14, air: 'soar' },
  { id: 'baykus', n: [1, 1], look: () => 'baykus', shy: 0, run: 6.5, walk: 0, room: 4, air: 'soar', voice: 'baykus' },
  { id: 'serce', n: [6, 11], look: () => 'serce', shy: 16, run: 9, walk: 0.3, room: 0.6, air: 'flock' }
];
const KIND = Object.fromEntries(KINDS.map((k, i) => [k.id, i]));
/** Who lives where, by day and by night */
const HOME: Record<Land, [Record<string, number>, Record<string, number>]> = {
  orman: [{ geyik: 5, domuz: 3, tilki: 2, ayi: 1.6, tavsan: 2, karga: 1.2, serce: 1.5, kartal: 0.8 }, { baykus: 2.2, domuz: 4, kurt: 3, tilki: 2.5, geyik: 2, tavsan: 2, ayi: 1 }],
  cayir: [{ geyik: 2.5, tavsan: 3, leylek: 2, karga: 2.5, tilki: 1.5, serce: 1.5, domuz: 1, kartal: 1 }, { tavsan: 3, tilki: 3, domuz: 3, kurt: 2, geyik: 1.5 }],
  kaya: [{ keci: 5, ceylan: 4, keklik: 3, colTilkisi: 1.5, akbaba: 2.2, kurt: 0.6 }, { colTilkisi: 3, kurt: 3, keci: 2, ceylan: 2 }],
  kar: [{ ren: 5, bozkurt: 1.8, karTavsani: 2, karTilkisi: 2, karKekligi: 2.2, kartal: 0.9 }, { bozkurt: 4, karTilkisi: 3, karTavsani: 2, ren: 2 }],
  su: [{ ordek: 5, balikcil: 2.5, leylek: 2, geyik: 1.5, ayi: 0.8 }, { ordek: 2, domuz: 3, geyik: 2, tilki: 2 }]
};

export interface Threat { x: number; z: number; vx: number; vz: number; /** Where it looks */ fx: number; fz: number; speed: number }
export interface FaunaSound { animal(name: Voice, distanceM: number, pan: number, gain?: number): void }
/** What the replay keeps of one animal */
export type Seen = number[];

const enum Mode { Calm, Alert, Flee, Bluff, Sky }
interface One {
  look: Beast | Bird; bird: boolean; seed: number; ox: number; oz: number;
  x: number; z: number; y: number; v: number; h: number; wait: number; pose: Pose; skin: BeastModel | null; fresh: boolean;
  /** Birds: height over the ground, wings */ up: number; flap: number; beat: number; air: number; roll: number; pitch: number; idle: number; peck: number; late: number; /** Depth of the water under a duck */ sea: number;
  /** The ground where it was last asked for: place, height, slopes, and when to ask again */ gx: number; gz: number; gy: number; sx: number; sz: number; stale: number;
}
interface Herd {
  key: string; cx: number; cz: number; ep: number; k: Kind; ki: number; all: One[];
  x: number; z: number; h: number; v: number; mode: Mode; t: number; since: number; calm: number;
  /** Where it goes: a stroll, or the place where a flock comes down again */
  tx: number; tz: number; walk: number; up: number; leave: boolean; crossed: boolean; bluffed: boolean; bend: number;
  solid: Obstacle[]; look: number; plan: number; ground: number; side: number; told: number; heard: number; lead: number; loud: number;
}

const CELL = 170, SEE = 250, DROP = 340, SPAN = 900000;
const rng = (a: number) => (): number => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const mixUp = (...n: number[]): number => { let h = 2166136261; for (const v of n) { h = Math.imul(h ^ (v | 0), 16777619); h ^= h >>> 13; } return h; };

export class Fauna {
  private world: GameWorld | null = null;
  private map: MapPicture | null = null;
  private mapSeed = 1;
  private readonly herds = new Map<string, Herd>();
  private readonly empty = new Map<string, number>();
  private readonly flock = new BirdFlock();
  private readonly birds: BirdPose[] = [];
  private readonly spot = {} as MapSpot;
  private readonly free = new Map<string, BeastModel[]>();
  private roads: Float32Array[] = [];
  private t = 0;
  private scan = 0;
  private frame = 0;
  private flushIn = 12;
  private hush = 0;
  private outBy: string | undefined;
  private outAt = 0;
  private readonly show2: Array<{ pose: Pose; look: Beast; skin: BeastModel }> = [];

  constructor(private readonly scene: THREE.Scene, private readonly sound: FaunaSound, private readonly daylight: () => number) { scene.add(this.flock.mesh); }

  setWorld(world: GameWorld, mapId: string): void {
    this.clear();
    this.world = world;
    const nav = world.getMapNavData?.();
    this.map = nav?.picture ?? null;
    this.roads = [...(nav?.roads.map((r) => r.pts) ?? []), ...(nav?.ways?.map((w) => Float32Array.from(w.pts)) ?? []), ...(nav?.routePts ? [nav.routePts.filter((_, i) => i % 3 !== 1)] : [])];
    this.mapSeed = mixUp(...[...mapId].map((c) => c.charCodeAt(0)));
    // Bodies are cut from now on, before anybody meets them
    if (this.map) for (const b of mapId === 'dort_diyar' ? BODIES.orman.concat(BODIES.kaya, BODIES.kar) : mapId.startsWith('kanyon') ? BODIES.kaya : mapId.startsWith('buzul') ? BODIES.kar : mapId.startsWith('konyaalti') ? BODIES.orman.concat('keci', 'teke') : BODIES.orman) ready(b);
  }

  clear(): void {
    for (const h of this.herds.values()) this.drop(h);
    this.herds.clear(); this.empty.clear();
    this.flock.mesh.visible = false;
    this.outBy = undefined;
  }
  private drop(h: Herd): void { for (const o of h.all) this.putAway(o.skin), (o.skin = null); }
  private putAway(s: BeastModel | null): void { if (!s) return; s.root.visible = false; const l = this.free.get(s.kind) ?? []; if (l.length < 12) { l.push(s); this.free.set(s.kind, l); } else s.dispose(); }
  private take(b: Beast): BeastModel { const s = this.free.get(b)?.pop() ?? new BeastModel(b); if (!s.root.parent) this.scene.add(s.root); return s; }

  // ------------------------------------------------------------------------------------------ who lives here

  private read(x: number, z: number): MapSpot { this.map!.at(x, z, 0.1, this.spot); return this.spot; }
  private landAt(x: number, z: number): Land | null {
    if (!this.map) return 'cayir';
    const wet = [[26, 0], [-26, 0], [0, 26], [0, -26], [38, 38], [-38, 38], [38, -38], [-38, -38]].some(([a, b]) => this.depth(x + a, z + b) > 0.25), s = this.read(x, z);
    if (s.hard > 0.2 || s.paved > 0.5) return null;
    if (s.snow > 0.4) return 'kar';
    const dry = s.sand + s.rock + s.dirt * 0.5;
    if (wet && dry < 0.6) return 'su';
    if (s.forest > 0.3) return 'orman';
    return dry > 0.5 && s.grass < 0.45 ? 'kaya' : 'cayir';
  }
  private roadDist(x: number, z: number): number {
    let d = 1e9;
    for (const p of this.roads) for (let i = 0; i + 1 < p.length; i += 2) { const a = abs(p[i] - x), b = abs(p[i + 1] - z); if (a < 160 && b < 160) d = min(d, hypot(a, b)); }
    return d;
  }
  /** Depth of the water. The ground in full detail knows it, further away the map does */
  private depth(x: number, z: number): number {
    const d = this.world!.sampleGround(x, z).waterDepth;
    if (d > 0 || !this.map || this.world!.holdsTracks?.(x, z)) return d;
    const s = this.read(x, z);
    return max(0, s.water - s.height);
  }
  private inside(x: number, z: number): boolean { const b = this.world!.bounds; return !b || (x > b.minX + 30 && x < b.maxX - 30 && z > b.minZ + 30 && z < b.maxZ - 30); }
  private steep(x: number, z: number): number { const W = this.world!, a = W.sampleGround(x + 4, z).height, b = W.sampleGround(x - 4, z).height, c = W.sampleGround(x, z + 4).height, d = W.sampleGround(x, z - 4).height; return hypot(a - b, c - d) / 8; }

  /** The herd of a square, always the same one for the same quarter of an hour */
  private settle(cx: number, cz: number, ep: number, force = -1): Herd | null {
    let r = rng(mixUp(this.mapSeed, cx, cz, ep));
    const W = this.world!;
    const dice = r();
    if (force < 0 && dice > (this.map ? 0.62 : 0.3)) return null;
    let best = 0, bx = 0, bz = 0, land: Land | null = null;
    for (let i = 0; i < 9; i++) {
      const x = (cx + r()) * CELL, z = (cz + r()) * CELL, taste = r();
      if (!this.inside(x, z)) continue;
      const l = this.landAt(x, z);
      if (!l || this.depth(x, z) > 0.15) continue;
      const slope = this.steep(x, z), open = this.map ? this.read(x, z).forest : 0, rd = this.roadDist(x, z);
      // In sight of a road, but not on it
      const s = (slope > 0.55 ? 0.05 : 1 - slope) * (1.25 - open * 0.8) * (rd < 9 ? 0.05 : rd < 60 ? 1.6 : rd < 100 ? 0.8 : 0.35) * (0.7 + taste * 0.6) * (l === 'su' ? 1.8 : 1);
      if (s > best) { best = s; bx = x; bz = z; land = l; }
    }
    if (!land || best < 0.12) { if (force < 0) return null; bx = (cx + 0.5) * CELL; bz = (cz + 0.5) * CELL; }
    let ki = force;
    if (ki < 0) {
      const list = Object.entries(HOME[land!][this.daylight() < 0.35 ? 1 : 0]).filter(([id]) => this.map || ['tavsan', 'karga', 'serce', 'tilki'].includes(id));
      let left = r() * list.reduce((s, [, w]) => s + w, 0);
      ki = KIND[list[list.length - 1][0]];
      for (const [id, w] of list) if ((left -= w) <= 0) { ki = KIND[id]; break; }
      if (land === 'su' && this.map?.mapId.startsWith('konyaalti') && r() < 0.6) ki = KIND.marti;
    }
    const k = KINDS[ki];
    if (k.air === 'water') { const w = this.waterNear(bx, bz, 60, r); if (w) [bx, bz] = w; else if (force < 0) return null; }
    // From here on a dice of its own: a friend who only hears of the herd must get the same one
    r = rng(mixUp(this.mapSeed, cx, cz, ep, 77));
    const a = r() * TAU, h: Herd = { key: `${cx},${cz}`, cx, cz, ep, k, ki, all: [], x: bx, z: bz, h: a, v: 0, mode: k.air === 'soar' ? Mode.Sky : Mode.Calm, t: 0, since: 0, calm: 1, tx: bx, tz: bz, walk: 6 + r() * 14, up: k.id === 'baykus' ? 15 + r() * 5 : k.air === 'soar' ? 42 + r() * 26 : 0, leave: false, crossed: false, bluffed: false, bend: 0, solid: [], look: this.world!.sampleGround(bx, bz).height, plan: 0, ground: W.sampleGround(bx, bz).height, side: r() < 0.5 ? 1 : -1, told: 0, heard: 6 + r() * 20, lead: 0, loud: 0 };
    const n = k.n[0] + floor(r() * (k.n[1] - k.n[0] + 1)), solid = [...(W.obstaclesNear?.(bx, bz) ?? [])];
    for (let i = 0; i < n; i++) {
      const look = k.look(i, r), d = k.room * Math.sqrt(i + (i ? 0.4 : 0)) * (0.8 + r() * 0.35), q = a + i * 2.4 + r() * 0.5;
      let x = bx + sin(q) * d, z = bz + cos(q) * d;
      if (!k.air) for (const o of solid) { const e = hypot(x - o.x, z - o.z), m = max(o.radius, hypot(o.hx, o.hz)) + 0.8; if (e < m) { x = o.x + ((x - o.x) / (e || 1)) * m; z = o.z + ((z - o.z) / (e || 1)) * m; } }
      const pose = newPose(), size = look === 'geyik' || look === 'ren' || look === 'ceylan' || look === 'keci' ? (i > 2 && r() < 0.3 ? 0.62 : 0.9 + r() * 0.18) : 0.92 + r() * 0.16;
      pose.s = size; pose.t = r() * 50; pose.graze = r() < 0.7 ? 1 : 0;
      h.all.push({ look, bird: look in BIRDS, seed: r(), ox: x - bx, oz: z - bz, x, z, y: 0, v: 0, h: r() * TAU, wait: 0, pose, skin: null, fresh: true, up: h.up, flap: r() * TAU, beat: 0, air: k.air === 'soar' ? 1 : 0, roll: 0, pitch: 0, idle: 2 + r() * 8, peck: 0, late: 0, sea: 0, gx: 1e9, gz: 0, gy: 0, sx: 0, sz: 0, stale: 0 });
    }
    return h;
  }
  private waterNear(x: number, z: number, far: number, r: () => number): [number, number] | null {
    for (let i = 0; i < 26; i++) { const a = r() * TAU, d = (i / 26) * far, px = x + sin(a) * d, pz = z + cos(a) * d; if (this.inside(px, pz) && this.depth(px, pz) > 0.3) return [px, pz]; }
    return null;
  }

  // ------------------------------------------------------------------------------------------ every frame

  /** `all` = every truck that can frighten them, the own one first; `on` = false while the truck stands in a shop */
  update(dt: number, camera: THREE.Camera, x: number, z: number, all: Threat[], on: boolean): void {
    if (!this.world) return;
    this.t += dt; this.frame++; this.hush -= dt;
    if ((this.scan -= dt) <= 0) { this.scan = 0.25; this.look(x, z); }
    const eye = camera.position, e = camera.matrixWorld.elements, rx = e[0], rz = e[2], fx = -e[8], fz = -e[10];
    this.birds.length = 0;
    for (const h of this.herds.values()) {
      if (dt > 0) this.think(h, min(dt, 0.05), all, on);
      const say = (v: Voice, g = 1): void => { const dx = h.x - eye.x, dz = h.z - eye.z, d = hypot(dx, dz) + h.up * 0.5; if (d < 170) this.sound.animal(v, d, clamp((dx * rx + dz * rz) / (d + 4), -0.9, 0.9), g); };
      this.speak(h, dt, say);
      const D = hypot(h.x - eye.x, h.z - eye.z), every = D > 110 ? 3 : D > 28 ? 2 : 1;
      for (let i = 0; i < h.all.length; i++) {
        const o = h.all[i];
        if (dt > 0) { if (o.bird) this.fly(h, o, min(dt, 0.05), all); else this.run(h, o, i, min(dt, 0.05), all); }
        const dx = o.x - eye.x, dz = o.z - eye.z, d = hypot(dx, dz), seen = d < 26 || (dx * fx + dz * fz) / d > 0.3;
        if (o.bird) { if (d < 330 && (seen || d < 60)) this.birds.push({ kind: o.look as Bird, x: o.x, y: o.y, z: o.z, yaw: o.h, pitch: o.pitch, roll: o.roll, s: o.pose.s, flap: o.flap, beat: o.beat, air: o.air, peck: o.peck }); continue; }
        if (!o.skin) o.skin = this.take(o.look as Beast);
        if (!seen) { o.skin.root.visible = d < 45; if (o.skin.root.visible) o.skin.root.position.set(o.pose.x, o.pose.y, o.pose.z); continue; }
        o.skin.show(o.pose, d > farFrom(o.look as Beast), (this.frame + i) % every === 0, d < 95);
      }
    }
    if (on) this.startle(dt, all[0]);
    this.flock.show(this.birds, eye.x, eye.y, eye.z);
  }

  /** Squares around come to life, those left behind are forgotten */
  private look(x: number, z: number): void {
    const ep = floor(Date.now() / SPAN), c0 = floor(x / CELL), c1 = floor(z / CELL), n = Math.ceil(SEE / CELL);
    for (const [key, h] of this.herds) if (hypot(h.x - x, h.z - z) > DROP) { this.drop(h); this.herds.delete(key); }
    for (const [key, at] of this.empty) if (at !== ep || this.empty.size > 400) this.empty.delete(key);
    let best: [number, number] | null = null, bd = SEE;
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      const a = c0 + i, b = c1 + j, key = `${a},${b}`, d = hypot((a + 0.5) * CELL - x, (b + 0.5) * CELL - z);
      if (d < bd && !this.herds.has(key) && !this.empty.has(key)) { bd = d; best = [a, b]; }
    }
    if (!best) return;
    const h = this.settle(best[0], best[1], ep);
    // Its bodies are still being cut
    if (h && h.all.map((o) => o.bird || ready(o.look as Beast)).includes(false)) return;
    // Never out of thin air right in front of somebody, except when the map has only just begun
    if (h && hypot(h.x - x, h.z - z) > (this.t < 4 ? 30 : 75)) this.herds.set(h.key, h); else this.empty.set(`${best[0]},${best[1]}`, ep);
  }

  private solidAt(h: Herd, x: number, z: number): void { const l = this.world!.obstaclesNear?.(x, z); h.solid = l ? l.filter((o) => o.vx === undefined && abs(o.x - x) < 22 && abs(o.z - z) < 22) : []; }

  /** How bad it is to go to a place: water, cliffs, walls, the end of the map */
  private cost(x: number, z: number, y0: number, d: number): number {
    if (!this.inside(x, z)) return 9;
    const g = this.world!.sampleGround(x, z), k = abs(g.height - y0) / d;
    let w = g.waterDepth;
    if (!w && this.map && !this.world!.holdsTracks?.(x, z)) { const s = this.read(x, z); w = max(0, s.water - s.height); }
    return (w > 0.5 ? 6 : w > 0.15 ? 0.8 : 0) + (k > 0.9 ? 6 : k > 0.55 ? 2 : k);
  }
  /** Turns a herd to where it can go, close to where it wants to go */
  private steer(h: Herd, want: number): number {
    let best = 1e9, a0 = want;
    const y = this.world!.sampleGround(h.x, h.z).height;
    for (const o of [0, 0.4, -0.4, 0.8, -0.8, 1.3, -1.3, 1.9, -1.9]) {
      const a = want + o, sx = sin(a), cz = cos(a);
      let c = abs(o) * 0.8 + this.cost(h.x + sx * 7, h.z + cz * 7, y, 7) + this.cost(h.x + sx * 18, h.z + cz * 18, y, 18) * 0.7;
      for (const b of h.solid) if (b.radius === 0 || b.radius > 0.9) { const dx = b.x - h.x, dz = b.z - h.z, f = dx * sx + dz * cz; if (f > 0 && f < 18 && abs(dx * cz - dz * sx) < max(b.radius, hypot(b.hx, b.hz)) + 1.5) c += 3; }
      if (c < best) { best = c; a0 = a; }
    }
    return a0;
  }

  private think(h: Herd, dt: number, all: Threat[], on: boolean): void {
    const k = h.k;
    h.t += dt; h.since += dt; h.lead = max(0, h.lead - dt);
    if (h.mode === Mode.Sky) {
      // Round and round, by the clock on the wall, so that everybody sees them in the same place
      const R = 30, a = (h.side * k.run * ((Date.now() / 1000) % 86400)) / R;
      h.x = h.tx + sin(a) * R; h.z = h.tz + cos(a) * R; h.h = bend(a + (h.side * PI) / 2); h.v = k.run;
      if ((h.plan -= dt) < 0) { h.plan = 2; h.look = this.world!.sampleGround(h.tx, h.tz).height; }
      h.ground = near(h.ground, h.look, dt * 0.5);
      return;
    }
    let T: Threat | null = null, D = 1e9;
    if (on || all.length > 1) for (const q of on ? all : all.slice(1)) { const d = hypot(q.x - h.x, q.z - h.z) / (0.55 + min(1, q.speed / 11)); if (d < D) { D = d; T = q; } }
    const d = T ? hypot(T.x - h.x, T.z - h.z) : 1e9, shy = (k.bold && T && T.speed < 4 && !h.bluffed ? 19 : k.shy) * h.calm;
    if (h.up > 0.5 || (k.air && h.mode === Mode.Flee)) { this.sail(h, dt, T, d); return; }
    if (h.mode === Mode.Calm) {
      if (D < shy) this.flee(h, T!, d);
      else if (D < shy * 1.9) { h.mode = Mode.Alert; h.since = 0; }
      else if ((h.walk -= dt) < 0) {
        h.walk = 9 + 14 * ((h.t * 7.31) % 1);
        const a = h.h + (((h.t * 3.17) % 1) - 0.5) * 4, r = 5 + 8 * ((h.t * 5.71) % 1), x = h.x + sin(a) * r, z = h.z + cos(a) * r, y = this.world!.sampleGround(h.x, h.z).height;
        const wet = this.depth(x, z) > 0.3;
        if (k.air === 'water' ? wet : this.cost(x, z, y, r) < 0.6) { h.tx = x; h.tz = z; }
      }
      const gx = h.tx - h.x, gz = h.tz - h.z, g = hypot(gx, gz);
      h.v = near(h.v, g > 0.6 ? k.walk : 0, dt * 2);
      if (g > 0.6) h.h += bend(atan2(gx, gz) - h.h) * min(1, dt * 1.5);
    } else if (h.mode === Mode.Alert) {
      h.v = near(h.v, 0, dt * 5);
      if (D < shy) this.flee(h, T!, d);
      else if (D > shy * 2.2) { h.mode = Mode.Calm; h.since = 0; }
      // It stands and does nothing: they get used to it
      else if (h.since > 7 && T!.speed < 2) { h.mode = Mode.Calm; h.since = 0; h.calm = max(0.42, h.calm * 0.72); }
    } else if (h.mode === Mode.Bluff) {
      if (k.bold === 'boar') { h.v = near(h.v, d > 7 ? 7.5 : 0, dt * 4); if (T) h.h += bend(atan2(T.x - h.x, T.z - h.z) - h.h) * min(1, dt * 6); }
      else { h.v = near(h.v, 0, dt * 6); if (T) h.h += bend(atan2(T.x - h.x, T.z - h.z) - h.h) * min(1, dt * 4); }
      if (h.since > (k.bold === 'boar' ? 2.1 : 3.2) || (T && T.speed > 6) || d < 6) this.flee(h, T!, d);
    } else {
      const far = !T || d > max(70, k.shy * 2);
      if ((h.plan -= dt) <= 0) {
        h.plan = 0.28;
        this.solidAt(h, h.x + sin(h.h) * 6, h.z + cos(h.h) * 6);
        if (T && !(h.crossed && h.since < 2.6)) h.look = atan2(h.x - T.x - T.vx * 0.8, h.z - T.z - T.vz * 0.8) + sin(h.t * 0.7) * 0.35;
        h.bend = this.steer(h, h.look);
      }
      h.h += clamp(bend(h.bend - h.h), -2.6 * dt, 2.6 * dt);
      h.v = near(h.v, far ? k.walk * 2.5 : k.run * (d < 30 ? 1 : 0.86), dt * 2.2);
      if (far && h.since > 5) { h.mode = Mode.Calm; h.since = 0; h.crossed = h.bluffed = false; h.calm = 1; h.tx = h.x; h.tz = h.z; }
    }
    h.x += sin(h.h) * h.v * dt; h.z += cos(h.h) * h.v * dt;
  }

  private flee(h: Herd, T: Threat, d: number): void {
    const k = h.k, slow = T.speed < 4;
    // Some stand up to a truck that comes slowly, once
    if (k.bold && slow && d < 24 && !h.bluffed && h.mode !== Mode.Bluff) { h.bluffed = true; h.mode = Mode.Bluff; h.since = 0; h.loud = 2; return; }
    h.mode = Mode.Flee; h.since = 0; h.plan = 0; h.loud = 1;
    const dx = h.x - T.x, dz = h.z - T.z, sp = max(T.speed, 0.1), ux = T.vx / sp, uz = T.vz / sp, ahead = dx * ux + dz * uz, side = dx * uz - dz * ux;
    h.look = atan2(dx + ux * 4, dz + uz * 4);
    // Across the road in front of the truck, as deer do, if there is time for it
    h.crossed = !k.air && T.speed > 5 && ahead > 20 && abs(side) < 24 && h.all[0].seed < 0.6 && ahead / sp > (abs(side) + 7) / k.run + 0.7;
    if (h.crossed) { const s = side > 0 ? -1 : 1; h.look = atan2(uz * s + ux * 0.35, -ux * s + uz * 0.35); }
    for (const o of h.all) o.wait = o.seed * (h.crossed ? 0.7 : 0.45);
    if (k.air) { h.leave = !this.landing(h, T); h.up = 0.6; for (const o of h.all) o.late = o.seed * 0.55; }
  }

  /** Looks for a place where a flock can come down again, away from the truck */
  private landing(h: Herd, T: Threat): boolean {
    const a0 = atan2(h.x - T.x, h.z - T.z);
    for (let i = 0; i < 14; i++) {
      const a = a0 + ((h.t * 13.7 + i * 0.618) % 1 - 0.5) * 2.4, r = 90 + ((h.t * 5.3 + i * 0.37) % 1) * 90, x = h.x + sin(a) * r, z = h.z + cos(a) * r;
      if (!this.inside(x, z)) continue;
      const wet = this.depth(x, z);
      if (h.k.air === 'water' ? wet < 0.3 : wet > 0.1 || this.steep(x, z) > 0.4 || (this.map && (this.read(x, z).forest > 0.45 || this.spot.hard > 0.2))) continue;
      h.tx = x; h.tz = z;
      return true;
    }
    return false;
  }

  /** A flock in the air */
  private sail(h: Herd, dt: number, T: Threat | null, d: number): void {
    const gx = h.tx - h.x, gz = h.tz - h.z, g = hypot(gx, gz), wide = h.leave || h.since < 2.2 ? h.look + sin(h.t * 0.9) * 0.3 : atan2(gx, gz), down = !h.leave && g < 62 && h.since > 3;
    if (down && T && hypot(T.x - h.tx, T.z - h.tz) < h.k.shy * 1.3) { h.look = h.h; h.leave = !this.landing(h, T); h.since = 0; }
    h.h += clamp(bend(wide - h.h), -1.5 * dt, 1.5 * dt);
    h.v = near(h.v, down ? h.k.run * clamp(g / 34, 0.3, 1) : h.k.run, dt * 2.5);
    const top = 20 + (h.ep + h.cx * 3 + h.cz) % 9;
    h.up = near(h.up, down ? clamp((g - 3) * 0.36, 0, top) : top, dt * (down ? 1.6 : 0.62));
    h.x += sin(h.h) * h.v * dt; h.z += cos(h.h) * h.v * dt;
    h.ground = near(h.ground, this.world!.sampleGround(h.x, h.z).height, min(1, dt * 2.5));
    if (down && g < 4) { h.up = 0; h.mode = Mode.Calm; h.since = 0; h.tx = h.x; h.tz = h.z; h.v = 0; h.calm = 1; }
    if (h.leave && d > 170) { this.herds.delete(h.key); this.empty.set(h.key, h.ep); }
  }

  // ------------------------------------------------------------------------------------------ one animal

  private run(h: Herd, o: One, i: number, dt: number, all: Threat[]): void {
    const k = h.k, W = this.world!, p = o.pose, first = i === 0;
    o.wait -= dt;
    const tight = h.mode === Mode.Flee ? 0.75 : 1, tx = h.x + o.ox * tight, tz = h.z + o.oz * tight, dx = tx - o.x, dz = tz - o.z, far = hypot(dx, dz);
    let vx = 0, vz = 0, most = k.run * 1.22 * min(1, 0.62 + 0.4 * p.s);
    if (h.mode === Mode.Flee || h.mode === Mode.Bluff) {
      if (o.wait <= 0 && (h.mode === Mode.Flee || first)) { vx = sin(h.h) * h.v + dx * 1.1; vz = cos(h.h) * h.v + dz * 1.1; }
    } else if (h.mode === Mode.Calm && (far > (o.v > 0.1 ? 0.7 : 2.2) || h.v > 0.3)) { const s = far > 9 ? min(far * 0.5, k.run * 0.5) : k.walk * (0.8 + o.seed * 0.5); if (far > 0.7) { vx = (dx / far) * s; vz = (dz / far) * s; } most = max(k.walk * 1.6, s); }
    const c0 = hypot(vx, vz);
    if (c0 > most) { vx *= most / c0; vz *= most / c0; }
    const moving = c0 > 0.05;
    for (const q of h.all) if (q !== o) { const ax = o.x - q.x, az = o.z - q.z, a = hypot(ax, az), room = (k.room * 0.42) * (p.s + q.pose.s) * 0.5; if (a < room && a > 0.001 && (moving || a < room * 0.7)) { const f = (room - a) * 3; vx += (ax / a) * f; vz += (az / a) * f; } }
    // Trees and walls are passed on the nearer side
    if (moving) for (const b of h.solid) {
      const bx = b.x - o.x, bz = b.z - o.z, r = (b.radius || hypot(b.hx, b.hz) * 0.85) + 0.55, s = hypot(vx, vz) || 1, ux = vx / s, uz = vz / s, f = bx * ux + bz * uz, l = bx * uz - bz * ux, w = r + 0.35 - abs(l);
      if (f > -r && f < 2 + s * 0.55 && w > 0) { const e = (w / r) * s * 0.9 * (l > 0 ? -1 : 1); vx += uz * e; vz -= ux * e; }
      const a = hypot(bx, bz);
      if (a < r && a > 0.01) { o.x -= (bx / a) * (r - a); o.z -= (bz / a) * (r - a); }
    }
    // The last jump: nobody ends under a wheel
    let hop = 0;
    for (const T of all) {
      const ax = o.x - T.x, az = o.z - T.z;
      if (abs(ax) > 26 || abs(az) > 26) continue;
      const f = ax * T.fx + az * T.fz, l = ax * T.fz - az * T.fx, fw = T.vx * T.fx + T.vz * T.fz, s = l > 0 ? 1 : -1, hot = fw > 1 ? f > -2 && f < 5 + fw * 0.8 : f > -5 && f < -1 + -fw * 0.8 && fw < -1;
      if (hot && abs(l) < 2.6) { const g = k.run * (0.7 + (2.6 - abs(l)) * 0.3); vx += s * T.fz * g; vz -= s * T.fx * g; hop = 1; most = k.run * 1.6; }
      const ex = 1.45 + 0.35 * p.s - abs(l), ez = 3 + 0.5 * p.s - abs(f);
      if (ex > 0 && ez > 0) { if (ex < ez) { o.x += s * T.fz * ex; o.z -= s * T.fx * ex; } else { const e = f > 0 ? ez : -ez; o.x += T.fx * e; o.z += T.fz * e; } hop = 1; }
    }
    const sp = min(hypot(vx, vz), max(most, 0.3)), quick = hop ? 14 : 3.4;
    o.v += clamp(sp - o.v, -quick * 1.6 * dt * max(1, k.run * 0.3), quick * dt * max(1, k.run * 0.3));
    if (o.v < 0.04 && sp < 0.04) o.v = 0;
    let turn = 0;
    if (sp > 0.15) { const b = bend(atan2(vx, vz) - o.h), m = (hop ? 9 : 2.2 + o.v * 0.35) * dt; turn = clamp(b, -m, m); if (abs(b) > 1.2 && o.v > 2) o.v *= 1 - dt * 2.2; }
    else if (h.mode === Mode.Bluff) turn = clamp(bend(h.h - o.h), -2.5 * dt, 2.5 * dt);
    o.h = bend(o.h + turn);
    o.x += sin(o.h) * o.v * dt; o.z += cos(o.h) * o.v * dt;
    // Feet on the ground
    if (o.fresh || hypot(o.x - o.gx, o.z - o.gz) > 0.03 || (o.stale -= dt) < 0) {
      const s = W.sampleGround(o.x, o.z), n = s.normal;
      o.gx = o.x; o.gz = o.z; o.stale = 1; o.gy = s.height - 0.015 - min(0.12, (s.soft ?? 0) * 0.25); o.sx = -n.x / n.y; o.sz = -n.z / n.y;
    }
    const sn = sin(o.h), cs = cos(o.h), y = o.gy, sl = clamp(o.sx * sn + o.sz * cs, -0.8, 0.8), sx = clamp(o.sx * cs - o.sz * sn, -0.7, 0.7), q = o.fresh ? 1 : min(1, dt * 14);
    o.fresh = false;
    o.y = near(o.y, y, q);
    p.x = o.x; p.y = o.y; p.z = o.z; p.yaw = o.h; p.gz = near(p.gz, sl, q); p.gx = near(p.gx, sx, q); p.t += dt;
    p.v = o.v / p.s; p.step = (p.step + (p.v * dt) / strideOf(o.look as Beast, p.v)) % 1;
    p.lean = near(p.lean, clamp((-turn / dt) * o.v * 0.018, -0.28, 0.28), min(1, dt * 6));
    // What the head does
    const calm = h.mode === Mode.Calm, still = o.v < 0.25;
    if ((o.idle -= dt) < 0) { o.idle = 3 + ((p.t * 7.7 + o.seed) % 1) * 9; o.late = o.late ? 0 : 1; }
    const eat = calm && still && !o.late ? 1 : 0, wary = h.mode === Mode.Alert || (calm && still && o.late > 0) ? 1 : 0;
    let see = 0;
    if (h.mode === Mode.Alert || h.mode === Mode.Bluff) { let best = 1e9; for (const T of all) { const e = hypot(T.x - o.x, T.z - o.z); if (e < best) { best = e; see = bend(atan2(T.x - o.x, T.z - o.z) - o.h); } } if (abs(see) > 2.2) see = 0; }
    else if (wary) see = sin(p.t * 0.6 + o.seed * 9) * 0.9;
    p.graze = near(p.graze, eat, min(1, dt * (eat ? 1.4 : h.mode === Mode.Calm ? 2 : 6 + o.seed * 5)));
    p.alert = near(p.alert, wary || h.mode === Mode.Bluff ? 1 : 0, min(1, dt * 5));
    p.look = near(p.look, clamp(see, -1.35, 1.35), min(1, dt * 4));
    const sit = o.look === 'tavsan' || o.look === 'karTavsani';
    const stand = (k.bold === 'bear' && h.mode === Mode.Bluff && first && h.since > 0.25 && h.since < 2.7) || (sit && wary && still && (h.mode === Mode.Alert || o.seed > 0.5)) ? (sit ? 0.75 : 1) : 0;
    p.rear = near(p.rear, stand, min(1, dt * 5));
    // A herd that is driven apart gives itself new places
    if (h.mode === Mode.Flee && far > 24) { o.ox = o.x - h.x; o.oz = o.z - h.z; const f = 14 / hypot(o.ox, o.oz); o.ox *= f; o.oz *= f; }
  }

  private fly(h: Herd, o: One, dt: number, all: Threat[]): void {
    const k = h.k, W = this.world!, S = o.pose.s, kind = o.look as Bird, B = BIRDS[kind], high = h.up > 6 && o.y - o.gy > 9;
    if (hypot(o.x - o.gx, o.z - o.gz) > (high ? 6 : 0.05) || (o.stale -= dt) < 0) { o.gx = o.x; o.gz = o.z; o.gy = W.sampleGround(o.x, o.z).height; o.stale = 1; }
    const g0 = o.gy;
    if (k.air === 'water' && (o.wait -= dt) < 0) { o.wait = 0.5; o.sea = this.depth(o.x, o.z); }
    const water = o.sea > 0.12, floorY = g0 + (water && !B.legs ? o.sea : 0) + standing(kind) * S - (water && !B.legs ? 0.02 : 0);
    const px = o.x, pz = o.z, py = o.y;
    if (o.fresh) { o.y = h.mode === Mode.Sky ? floorY + h.up : floorY; o.fresh = false; }
    o.late -= dt;
    if (h.up > 0 && (o.late <= 0 || h.mode === Mode.Sky)) {
      const sky = h.mode === Mode.Sky, w = sky ? 1 : 0.75 + h.k.room * 0.25, a = h.t * (0.6 + o.seed * 0.5) + o.seed * 40;
      const tx = h.x + o.ox * w + sin(a) * (sky ? 5 : 1.6), tz = h.z + o.oz * w + cos(a * 1.13) * (sky ? 5 : 1.6), ty = h.ground + h.up + sin(a * 0.8) * (sky ? 4 : 1.2) + o.seed * 3 - 1.5;
      let vx = sin(h.h) * h.v + (tx - o.x) * 1.3, vz = cos(h.h) * h.v + (tz - o.z) * 1.3;
      const s = hypot(vx, vz) || 1, m = min(s, k.run * 1.35);
      vx *= m / s; vz *= m / s;
      o.v = near(o.v, hypot(vx, vz), min(1, dt * 3.5));
      const b = clamp(bend(atan2(vx, vz) - o.h), -3.4 * dt, 3.4 * dt);
      o.h = bend(o.h + b);
      o.roll = near(o.roll, clamp((b / dt) * (sky ? 0.9 : 0.5), -0.9, 0.9), min(1, dt * 4));
      o.x += sin(o.h) * o.v * dt; o.z += cos(o.h) * o.v * dt;
      const climb = clamp((max(ty, floorY) - o.y) * 1.2, -4.5, sky ? 1.4 : 7);
      o.y = max(floorY, o.y + climb * dt);
      o.air = 1;
      o.pitch = near(o.pitch, clamp(-climb / max(4, o.v), -0.6, 0.5), min(1, dt * 4));
      // Hard work going up, now and then a rest on open wings
      const rest = B.glide > 0 && climb < 1 && sin(h.t * 0.8 + o.seed * 11) < B.glide * 2 - 1 ? 0.06 : climb < -1.5 ? 0.3 : 1;
      o.beat = near(o.beat, rest, min(1, dt * 4));
      o.flap += TAU * B.beat * (climb > 2 ? 1.3 : 1) * dt * (0.92 + o.seed * 0.16);
      if (!sky && h.mode === Mode.Calm && o.y - floorY < 0.4) h.up = 0;
      return;
    }
    // On its feet or on the water
    if (h.up === 0 && o.y > floorY + 0.12) {
      // The last metres down
      const dx = h.x + o.ox - o.x, dz = h.z + o.oz - o.z;
      o.x += dx * min(1, dt * 1.1); o.z += dz * min(1, dt * 1.1);
      o.y = max(floorY, o.y - (1 + (o.y - floorY) * 0.9) * dt);
      o.air = 1; o.beat = near(o.beat, 0.8, dt * 5); o.flap += TAU * B.beat * 1.2 * dt; o.pitch = near(o.pitch, -0.45, dt * 4); o.roll = near(o.roll, 0, dt * 4);
      return;
    }
    if (o.air > 0) { o.ox = o.x - h.x; o.oz = o.z - h.z; const q = hypot(o.ox, o.oz), m = k.room * 3.2; if (q > m) { o.ox *= m / q; o.oz *= m / q; } }
    o.air = 0; o.roll = 0; o.beat = 0; o.y = water && !B.legs ? floorY + sin(this.t * 1.6 + o.seed * 20) * 0.012 : floorY;
    const dx = h.x + o.ox - o.x, dz = h.z + o.oz - o.z, d = hypot(dx, dz), go = d > (o.v > 0.02 ? 0.25 : 0.9) && h.mode === Mode.Calm;
    o.v = near(o.v, go ? k.walk * (0.8 + o.seed * 0.5) : 0, min(1, dt * 4));
    if (go) { o.h += clamp(bend(atan2(dx, dz) - o.h), -3 * dt, 3 * dt); o.x += sin(o.h) * o.v * dt; o.z += cos(o.h) * o.v * dt; if (B.legs && !(B.legs > 0.3)) o.y += abs(sin(o.pose.t * 9)) * 0.02 * S; }
    else if (d < 0.9 && h.mode === Mode.Calm && (o.idle -= dt) < 0) { o.idle = 3 + ((o.pose.t * 3.3 + o.seed) % 1) * 7; const a = o.pose.t * 5 + o.seed * 30, r = k.room * (0.6 + 1.6 * ((o.seed * 7 + o.pose.t) % 1)); o.ox = clamp(o.ox + sin(a) * r, -k.room * 3.4, k.room * 3.4); o.oz = clamp(o.oz + cos(a) * r, -k.room * 3.4, k.room * 3.4); if (k.air === 'water' && this.depth(h.x + o.ox, h.z + o.oz) < 0.25) { o.ox *= 0.3; o.oz *= 0.3; } }
    o.pose.t += dt;
    const c = (o.pose.t * 0.45 + o.seed * 5) % 1;
    o.peck = near(o.peck, h.mode === Mode.Calm && !go && c < 0.45 ? (k.air === 'water' ? 0.35 : 0.75 + 0.25 * sin(c * 60)) : 0, min(1, dt * 9));
    o.pitch = near(o.pitch, B.legs > 0.3 ? 0 : B.legs ? -0.22 : 0, min(1, dt * 5));
    // A truck in the middle of them before they knew
    if (h.up === 0) for (const T of all) if (abs(o.x - T.x) < 4 && abs(o.z - T.z) < 4 && h.mode !== Mode.Flee) this.flee(h, T, 3);
    if (!Number.isFinite(o.x + o.y + o.z)) { o.x = px; o.y = py; o.z = pz; }
  }

  private speak(h: Herd, dt: number, say: (v: Voice, g?: number) => void): void {
    const k = h.k;
    if (h.loud) {
      if (k.air) { say('kanat', k.n[1] > 5 ? 1 : 0.6); if (k.voice) say(k.voice, 1); }
      else if (h.loud === 2 && k.voice) say(k.voice, 1.3);
      else { if (k.voice && this.hush <= 0) { say(k.voice, 0.9); this.hush = 7; } if (k.run * h.all[0].pose.s > 8 && !['tavsan', 'karTavsani', 'tilki', 'colTilkisi', 'karTilkisi'].includes(k.id)) say('toynak', min(1.2, 0.3 + h.all.length * 0.12)); }
      h.loud = 0;
      return;
    }
    if ((h.heard -= dt) > 0 || !k.voice || h.mode === Mode.Flee) return;
    // Seldom, or the forest never holds its tongue
    h.heard = 25 + ((h.t * 11.3) % 1) * 45;
    if (k.voice === 'kurt' && this.daylight() > 0.4) return;
    if (this.hush <= 0) { say(k.voice, k.voice === 'kurt' ? 1.2 : 0.55); this.hush = 12; }
  }

  /** Small birds burst out of a tree beside the road */
  private startle(dt: number, me: Threat | undefined): void {
    if (!me || this.daylight() < 0.3 || me.speed < 3) return;
    if ((this.flushIn -= dt) > 0) return;
    this.flushIn = 1.5;
    this.burst(me, 22 + ((this.t * 9.7) % 1) * 40);
  }
  private burst(me: Threat, next: number): void {
    let best: Obstacle | null = null, bd = 13;
    for (const o of this.world!.obstaclesNear?.(me.x, me.z) ?? []) if (o.radius > 0.05 && o.radius < 0.9 && o.yMax - o.yMin > 3) { const dx = o.x - me.x, dz = o.z - me.z, f = dx * me.fx + dz * me.fz, d = hypot(dx, dz); if (f > 4 && d < bd) { bd = d; best = o; } }
    if (!best) return;
    this.flushIn = next;
    const snow = this.map ? this.read(best.x, best.z).snow > 0.4 : false, h = this.settle(floor(best.x / CELL), floor(best.z / CELL), floor(this.t), KIND[snow ? 'karga' : 'serce']);
    if (!h) return;
    h.key = `~${floor(this.t)}`; h.x = best.x; h.z = best.z; h.tx = h.x; h.tz = h.z; h.ground = best.yMin; h.mode = Mode.Flee; h.leave = true; h.up = min(7.5, (best.yMax - best.yMin) * 0.75); h.loud = 1; h.v = 5;
    h.look = h.h = atan2(best.x - me.x, best.z - me.z) + (me.fx * 0.5);
    for (const o of h.all) { o.x = h.x + (o.seed - 0.5) * 2.4; o.z = h.z + (((o.seed * 17) % 1) - 0.5) * 2.4; o.y = best.yMin + h.up + ((o.seed * 31) % 1) * 2 - 1; o.fresh = false; o.air = 1; o.beat = 1; o.h = h.h + (o.seed - 0.5) * 2; o.late = o.seed * 0.5; o.v = 3; o.ox *= 1.6; o.oz *= 1.6; }
    this.herds.set(h.key, h);
  }

  /** A horn is heard far away */
  horn(x: number, z: number): void {
    const T: Threat = { x, z, vx: 0, vz: 0, fx: 0, fz: 1, speed: 6 };
    for (const h of this.herds.values()) if (h.mode !== Mode.Flee && h.mode !== Mode.Sky) { const d = hypot(h.x - x, h.z - z); if (d < 105) this.flee(h, T, d); }
    if (this.daylight() > 0.3) this.flushIn = min(this.flushIn, 0.6);
  }

  // ------------------------------------------------------------------------------------------ friends

  /** Where the herds are that this player is nearest to, for the others */
  report(x: number, z: number, peers: ReadonlyArray<{ x: number; z: number }>): string | undefined {
    if (this.t - this.outAt < 0.14) return this.outBy;
    this.outAt = this.t;
    const out: string[] = [];
    for (const h of this.herds.values()) {
      if (h.key[0] === '~' || h.mode === Mode.Sky || out.length > 4) continue;
      const d = hypot(h.x - x, h.z - z);
      if (d > 200 || !peers.some((p) => { const e = hypot(p.x - h.x, p.z - h.z); return e < 420; }) || peers.some((p) => hypot(p.x - h.x, p.z - h.z) < d)) continue;
      out.push([h.cx, h.cz, h.ep % 100000, h.ki, Math.round(h.x * 10), Math.round(h.z * 10), Math.round(h.h * 50), h.mode, Math.round(h.up * 5), Math.round(h.tx), Math.round(h.tz), h.leave ? 1 : 0].join(','));
    }
    return (this.outBy = out.length ? out.join(';') : undefined);
  }

  private readonly last = new Map<string, string>();
  hear(id: string, text: unknown, x: number, z: number, from: { x: number; z: number }): void {
    if (typeof text !== 'string' || text.length > 600 || this.last.get(id) === text || !this.world) return;
    this.last.set(id, text);
    const ep = floor(Date.now() / SPAN);
    for (const part of text.split(';').slice(0, 6)) {
      const n = part.split(',').map(Number);
      if (n.length !== 12 || !n.every(Number.isFinite) || !KINDS[n[3]]) continue;
      const hx = n[4] / 10, hz = n[5] / 10, d = hypot(hx - x, hz - z);
      if (d > SEE + 40 || !this.inside(hx, hz) || hypot(from.x - hx, from.z - hz) > d) continue;
      const key = `${n[0]},${n[1]}`;
      let h = this.herds.get(key);
      if (!h || h.ki !== n[3] || h.ep % 100000 !== n[2]) {
        const e = [ep, ep - 1, ep + 1].find((q) => q % 100000 === n[2]) ?? ep, g = this.settle(n[0], n[1], e, n[3]);
        if (!g || g.all.map((o) => o.bird || ready(o.look as Beast)).includes(false)) { this.last.delete(id); continue; }
        if (h) this.drop(h);
        // Built where the friend sees it
        for (const o of g.all) { o.x += hx - g.x; o.z += hz - g.z; if (n[8] > 0) o.y = 0; }
        g.x = hx; g.z = hz; h = g;
        this.herds.set(key, h); this.empty.delete(key);
      }
      const off = hypot(hx - h.x, hz - h.z), k = off > 30 ? 1 : 0.3;
      if (off > 30) for (const o of h.all) { o.x += hx - h.x; o.z += hz - h.z; o.fresh = o.fresh || !o.bird; }
      h.x = near(h.x, hx, k); h.z = near(h.z, hz, k); h.h = bend(h.h + bend(n[6] / 50 - h.h) * 0.5);
      const mode = clamp(n[7] | 0, 0, 3) as Mode;
      if (mode !== h.mode) { if (mode === Mode.Flee || mode === Mode.Bluff) { h.loud = mode === Mode.Bluff ? 2 : 1; h.bluffed = true; for (const o of h.all) { o.wait = o.seed * 0.4; o.late = o.seed * 0.5; } } h.mode = mode; h.since = 0; }
      if (mode === Mode.Flee) { h.look = h.bend = n[6] / 50; h.plan = max(h.plan, 0.3); }
      h.tx = n[9]; h.tz = n[10]; h.leave = n[11] === 1;
      if (h.k.air) h.up = near(h.up, n[8] / 5, h.up < 1 ? 1 : 0.4);
    }
  }
  forget(id: string): void { this.last.delete(id); }

  // ------------------------------------------------------------------------------------------ replay

  /** Everybody near a place, as numbers */
  seen(x: number, z: number): Seen[] {
    const out: Seen[] = [], r = (v: number): number => Math.round(v * 100) / 100;
    for (const h of this.herds.values()) h.all.forEach((o, i) => {
      if (out.length > 30 || hypot(o.x - x, o.z - z) > 70) return;
      const p = o.pose;
      out.push(o.bird ? [LOOKS.indexOf(o.look), i, r(o.x), r(o.y), r(o.z), r(o.h), r(p.s), r(o.flap), r(o.beat), o.air, r(o.pitch), r(o.roll), r(o.peck)] : [LOOKS.indexOf(o.look), i, r(p.x), r(p.y), r(p.z), r(p.yaw), r(p.s), r(p.step), r(p.v), r(p.graze), r(p.alert), r(p.rear), r(p.look), r(p.gz), r(p.gx)]);
    });
    return out;
  }

  /** Shows a remembered moment, `k` of the way from one picture to the next; null = back to life */
  play(A: Seen[] | null, B: Seen[], k: number, eye: THREE.Vector3): void {
    if (!A) { for (const s of this.show2) this.putAway(s.skin); this.show2.length = 0; return; }
    for (const h of this.herds.values()) for (const o of h.all) if (o.skin) o.skin.root.visible = false;
    this.birds.length = 0;
    let n = 0;
    A.forEach((a, i) => {
      const look = LOOKS[a[0]], b = B[i] && B[i][0] === a[0] && B[i][1] === a[1] && hypot(B[i][2] - a[2], B[i][4] - a[4]) < 4 ? B[i] : a, m = (j: number): number => a[j] + (b[j] - a[j]) * k, yaw = a[5] + bend(b[5] - a[5]) * k;
      if (look in BIRDS) { this.birds.push({ kind: look as Bird, x: m(2), y: m(3), z: m(4), yaw, s: a[6], flap: m(7), beat: m(8), air: a[9], pitch: m(10), roll: m(11), peck: m(12) }); return; }
      let s = this.show2[n];
      if (!s || s.look !== look) { if (s) this.putAway(s.skin); s = this.show2[n] = { pose: newPose(), look: look as Beast, skin: this.take(look as Beast) }; }
      n++;
      const p = s.pose;
      let d = b[7] - a[7];
      if (d < -0.5) d += 1;
      p.x = m(2); p.y = m(3); p.z = m(4); p.yaw = yaw; p.s = a[6]; p.step = (a[7] + d * k + 1) % 1; p.v = m(8); p.graze = m(9); p.alert = m(10); p.rear = m(11); p.look = m(12); p.gz = m(13); p.gx = m(14);
      s.skin.show(p, hypot(p.x - eye.x, p.z - eye.z) > 60, true, true);
    });
    while (this.show2.length > n) this.putAway(this.show2.pop()!.skin);
    this.flock.show(this.birds, eye.x, eye.y, eye.z);
  }
}

const BODIES: Record<'orman' | 'kaya' | 'kar', Beast[]> = {
  orman: ['geyik', 'boga', 'domuz', 'yavru', 'tilki', 'ayi', 'ayicik', 'tavsan', 'kurt'], kaya: ['teke', 'keci', 'ceylan', 'colTilkisi', 'kurt'], kar: ['ren', 'bozkurt', 'karTavsani', 'karTilkisi']
};
const LOOKS: Array<Beast | Bird> = [...new Set([...BODIES.orman, ...BODIES.kaya, ...BODIES.kar]), ...(Object.keys(BIRDS) as Bird[])];
