import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Obstacle } from '../physics/tireContactTypes';
import { weatherSurface } from '../render/atmosphere';
import { buildMaterial, Build, placed, raise, type P3, type Placed } from './buildKit';
import { palm } from './canyonProps';
import { clayHouse, house, type Walls } from './houseKit';
import { boat, cabin, campfire, crate, dish, domeTent, drum, excavator, fence, fishRack, flag, fuelTank, geoDome, hall, haystack, heap, logPile, mast, monument, nomadTent, pumpStand, ridgeTent, sawmill, shed, silo, slab, stall, stone, well, winchPost } from './propKit';
import type { CargoId } from '../game/cargo';
import { SPAN, WORK_AT, type Built, type Look, type Place, type RegionLook, type RegionNet, type Role, POST_AT } from './regionNet';
import { Nearby } from './riverProps';
import { layWater } from './riverWater';
import { hash, type TrailCourse } from './trailCourse';
import { pondSurface } from './pond';

/** Everything to look at in a region: camp, village, quarry, depot, mast, signposts, and the places that are rebuilt */

type Geo = THREE.BufferGeometry;
type Top = (x: number, z: number) => number;
type Pool = { x: number; z: number; r: number; level: number; depth: number; tx: number; tz: number; long: number };
type State = Record<Role, boolean>;

/** Colours and habits of building in one landscape */
export interface RegionStyle {
  /** Walls and roofs of the houses */
  walls: number[]; roofs: number[];
  /** Colour of loose rock, as a factor for red, green and blue */
  stone: [number, number, number];
  /** Flat roofs of clay */
  clay?: true;
  /** Snow lies on the roofs */
  snow?: true;
  /** What the course draws itself already */
  own: { river?: true; pools?: true; poles?: true };
}
export const FOREST_STYLE: RegionStyle = { walls: [0xe9e2d0, 0x8a6a4a, 0xd9cdb4, 0x7a5c40], roofs: [0x8c3b2a, 0x6a3a2c, 0x9a4a34], stone: [1.35, 1.35, 1.35], own: {} };

const tint = (g: Geo, hex: number): Geo => {
  const q = g.index ? g.toNonIndexed() : g, c = new THREE.Color(hex), a = new Float32Array(q.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) a.set([c.r, c.g, c.b], i);
  q.setAttribute('color', new THREE.BufferAttribute(a, 3));
  q.deleteAttribute('uv');
  return q;
};
/** What a wall is made of shows in its colour: pale = plaster, brown = logs, grey = sheets, bright = painted boards */
const wallsOf = (hex: number): Walls => { const q = new THREE.Color(hex).getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace); return q.l > 0.65 ? 'plaster' : q.s < 0.14 ? 'sheet' : q.h > 0.05 && q.h < 0.115 && q.s < 0.45 ? 'log' : 'board'; };

export function dressRegion(t: TrailCourse<any>, net: RegionNet, group: THREE.Group, top: Top, water: THREE.Material): RegionLook {
  const S0 = net.def.style, pools = (t as unknown as { pools?: Pool[] }).pools ?? [], snow = !!S0.snow;
  /** Colour of the rock of this landscape */
  const ROCK = new THREE.Color(0.24 * S0.stone[0], 0.23 * S0.stone[1], 0.215 * S0.stone[2]).getHex();
  const geos: Geo[] = [], textures: THREE.Texture[] = [];
  const paint = weatherSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
  const cloth = weatherSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }));
  // Everything built has one material, whatever it is made of
  const kit = buildMaterial(snow ? 0xb9c4cc : S0.clay ? 0x9a5f3c : 0x4b3d2c, snow ? 0.4 : 0.6, snow ? 0.4 : 0.85), mats: THREE.Material[] = [paint, cloth, kit];
  const solidMesh = (list: Placed[], name: string): THREE.Mesh => { const m = raise(list, kit, name); geos.push(m.geometry); group.add(m); return m; };
  const all: Obstacle[] = [], barrier: Obstacle[] = [], boulders: Obstacle[] = [], rails: Obstacle[] = [];
  const mesh = (parts: Geo[], mat: THREE.Material, name: string, host: THREE.Object3D = group): THREE.Mesh => {
    const g = mergeGeometries(parts, false)!, m = new THREE.Mesh(g, mat);
    geos.push(g);
    for (const p of parts) p.dispose();
    m.name = name;
    m.castShadow = m.receiveShadow = true;
    host.add(m);
    return m;
  };
  const solid = (x: number, z: number, y: number, h: number, r: number, hx = 0, hz = 0, yaw = 0): Obstacle => {
    const o: Obstacle = { x, z, yMin: y - 1, yMax: y + h, radius: r, hx, hz, cos: Math.cos(yaw), sin: Math.sin(yaw) };
    all.push(o);
    return o;
  };
  /** Things of one place, moved as a whole to a free spot beside the roads */
  const taken: Array<[number, number, number]> = [];
  const spot = (p: Place, from: number, dist: number, size: number): { x: number; z: number; yaw: number } | null => {
    for (let k = 0; k < 40; k++) {
      const a = from + ((k & 1 ? 1 : -1) * ((k + 1) >> 1) * Math.PI) / 20, x = p.x + Math.cos(a) * dist, z = p.z + Math.sin(a) * dist, f = t.fix(x, z);
      if ((f && f.d < f.hw + size + 1.2) || net.crossed?.(x, z, size + 1.2) || taken.some((o) => Math.hypot(o[0] - x, o[1] - z) < o[2] + size)) continue;
      taken.push([x, z, size]);
      return { x, z, yaw: Math.atan2(p.x - x, p.z - z) };
    }
    return null;
  };
  const leaves: Geo[] = [];
  let here: Placed[] = [];
  /** `size` = radius kept free, `hit` = half width and half length of the thing itself */
  const put = (p: Place, a: number, dist: number, size: number, b: Build, hit: [number, number, number] | null): { x: number; z: number; y: number; yaw: number } | null => {
    const s = spot(p, a, dist, size);
    if (!s) return null;
    const y = Math.min(top(s.x, s.z), top(s.x + Math.sin(s.yaw) * size * 0.6, s.z + Math.cos(s.yaw) * size * 0.6));
    here.push(placed(b, s.x, y, s.z, s.yaw));
    if (hit) solid(s.x, s.z, y, hit[2], hit[0] === hit[1] && hit[0] < 1.6 ? hit[0] : 0, hit[0], hit[1], s.yaw);
    return { ...s, y };
  };
  const make = (seed: number, draw: (b: Build) => unknown): Build => { const b = new Build(seed); draw(b); return b; };
  const stack = (rows: number, wide: number, len: number): Build => make(rows * 7 + wide, (b) => logPile(b, rows, wide, len, snow));
  const hut = (w: number, l: number, h: number, wall: number, roof: number): Build => {
    const seed = Math.round(w * 97 + l * 31 + h * 7) + (wall & 63);
    return S0.clay ? clayHouse({ w, l, h, wall, seed }) : house({ w, l, h, walls: wallsOf(wall), wall, roof, snow, seed });
  };

  // --- places --------------------------------------------------------------------------------------------------------------------
  const full: Placed[] = [];
  let lampAt: THREE.Vector3 | null = null;
  const LOOKS: Record<Look, (p: Place) => void> = {
  kamp: (p) => {
    [[0.55, 0x5c6444], [0.9, 0x9c5a28], [2.35, 0x94835f], [3.75, 0x35566e]].forEach(([a, hex], i) => put(p, a, 27, 2.6, make(i + 3, (b) => (i & 1 ? domeTent(b, hex, { r: 1.6, h: 1.55, snow }) : ridgeTent(b, hex, { snow }))), [1.4, 1.4, 1.6]));
    put(p, 0.75, 17, 4.2, make(9, (b) => campfire(b, [0.5, 1.8, 3.3, 4.7], true, ROCK)), [1, 1, 0.7]);
    put(p, 2.1, 30, 5, hut(5.4, 7, 2.6, 0x7a6046, 0x59604f), [2.7, 3.5, 4]);
    // Kept open, so that the things after it stay where they are
    spot(p, 3.5, 32, 6);
    put(p, 5.2, 31, 3, stack(3, 5, 5), [1.5, 2.6, 1.6]);
    for (let i = 0; i < 3; i++) put(p, 1.55 + i * 0.09, 37, 0.8, make(i + 20, (b) => flag(b, [0xb3231b, 0xdedcd2, 0x1f5a38][i], 6.4, 1.7, 1.05)), [0.08, 0.08, 6]);
  },
  /** Timber camp */
  kereste: (p) => {
    for (const [a, r, w] of [[0.4, 4, 7], [1.3, 3, 5], [2.4, 4, 6], [3.4, 3, 6]]) put(p, a, 22, 3.6, stack(r, w, 6.5), [w * 0.28, 3.3, r * 0.46]);
    put(p, 5.1, 24, 4.6, hut(4.6, 6, 2.5, 0x6b573f, 0x4b4038), [2.3, 3, 4]);
    put(p, 4.3, 23, 4.4, make(5, (b) => sawmill(b, snow)), [2.9, 0.7, 1.4]);
  },
  /** Fuel depot */
  depo: (p) => {
    for (const a of [0.2, 0.75]) put(p, a, 23, 4, make(a * 100, (b) => fuelTank(b, 0xc9c6ba, 0xb3331f, snow)), [1.4, 3, 3.6]);
    put(p, 2.0, 22, 4.2, hut(4, 4.6, 2.5, 0x8d9aa0, 0x7a2f26), [2, 2.3, 4]);
    put(p, 1.35, 15, 1.4, make(2, (b) => pumpStand(b, snow)), [1.7, 0.5, 3.4]);
    put(p, 2.75, 20, 1.6, make(3, (b) => { drum(b, -0.4, 0, 0, 0x6d7276); drum(b, 0.3, 0.25, 0, 0x23568c); drum(b, -0.3, 1, 0, 0x7a4a34, 0.9); }), [0.7, 0.7, 0.9]);
  },
  /** Village */
  koy: (p) => {
    const W = S0.walls, R = S0.roofs;
    for (let i = 0; i < 8; i++) { const w = 5 + hash(i, 4) * 2, l = 6 + hash(i, 5) * 2.4, h = 2.7 + (i % 3 === 0 ? 2.3 : 0); put(p, i * 0.79 + 0.25, i & 1 ? 32 : 26, 5.4, hut(w, l, h, W[i & 3], R[i % 3]), [w / 2, l / 2, h + 2]); }
    put(p, 2.2, 15, 1.8, make(4, (b) => well(b, S0.clay ? 0xa87a58 : 0x8d8a82, S0.clay ? 0x7a5a40 : 0x6a4634, snow)), [1, 1, 2.2]);
    for (let i = 0; i < 3; i++) put(p, 4.2 + i * 0.35, 20, 1.6, make(i + 30, (b) => haystack(b, 0xb8984e, 1.25 + i * 0.05, 2.2 + i * 0.15, snow)), [1.1, 1.1, 2]);
  },
  /** Quarry */
  ocak: (p) => {
    for (const [a, r] of [[0.2, 3.4], [0.65, 4.4], [1.2, 3]]) put(p, a, 26, r + 0.4, make(r * 10, (b) => heap(b, r, S0.stone[0] > S0.stone[2] * 1.4 ? 0xa8603e : 0x9a958a, snow)), [r * 0.7, r * 0.7, r * 0.4]);
    for (let i = 0; i < 9; i++) { const r = 0.7 + hash(i, 7) * 1.1; put(p, i * 0.7, 29 + hash(i, 8) * 3, r, make(i, (b) => stone(b, i + 20, r, ROCK, 0, r * 0.25, 0, 2, snow)), [Math.min(1.5, r * 0.9), Math.min(1.5, r * 0.9), r]); }
    put(p, 2.6, 23, 4.6, make(6, (b) => excavator(b)), [1.5, 2.2, 3]);
    put(p, 4.6, 26, 4.6, hut(4.4, 5.4, 2.5, 0x8d9aa0, 0x4a5358), [2.2, 2.7, 4]);
  },
  /** Radio mast */
  kule: (p) => {
    const H = 34;
    const s = put(p, 0.9, 17, 3, make(7, (b) => mast(b, H)), [1.7, 1.7, 34]);
    if (s) lampAt = new THREE.Vector3(s.x, s.y + H + 0.3, s.z);
    put(p, 1.7, 19, 4, hut(3.6, 4.4, 2.4, 0x8d9aa0, 0x4a5358), [1.8, 2.2, 4]);
  },
  /** Oasis: water, palms, tents of goat hair */
  vaha: (p) => {
    // Bronze green water in a ring of stones; it is part of the picture only
    const s = spot(p, 0.6, 16, 7);
    if (s) {
      const y = top(s.x, s.z);
      here.push(placed(make(8, (b) => {
        b.use('gravel', 0x8a5f42).tone(0.7).patch(30, 2, (u, v) => { const q = u * Math.PI * 2, r = 6.1 - v * 1.4; return [Math.sin(q) * r, [-0.06, 0.13, 0.03][Math.round(v * 2)], Math.cos(q) * r]; }, { loop: true });
        b.use('plain', 0x1d4a44, 0.06).disc(5.1, 0.07, 1, 30);
        for (let i = 0; i < 30; i++) stone(b, i + 60, 0.3 + hash(i, 3) * 0.4, ROCK, Math.cos(i * 0.2094) * (5.2 + hash(i, 5) * 0.5), 0.05, Math.sin(i * 0.2094) * (5.2 + hash(i, 5) * 0.5));
      }), s.x, y, s.z));
      solid(s.x, s.z, y, 0.6, 5.3);
    }
    for (let i = 0; i < 15; i++) {
      const a = hash(i, 11) * 6.28, d = 13 + hash(i, 12) * 22, o = spot(p, a, d, 0.9);
      if (!o) continue;
      const g = palm(i + 40, 5 + hash(i, 13) * 4), y = top(o.x, o.z) - 0.15;
      const trunk = new Build(i);
      trunk.use('bark', 0xffffff).geo(g.trunk, [1.2, 1.2, 1.2]);
      here.push(placed(trunk, o.x, y, o.z));
      leaves.push(g.leaves.translate(o.x, y, o.z));
      solid(o.x, o.z, y, 5, 0.2);
    }
    for (const [a, w] of [[2.2, 6], [3.1, 5], [4.0, 5.5]]) put(p, a, 25, 4.4, make(w * 10, (b) => nomadTent(b, w)), [w * 0.6, 2.1, 2]);
    put(p, 5.0, 30, 5.2, hut(6, 7, 3, S0.walls[0], S0.roofs[0]), [3, 3.5, 5]);
    put(p, 5.7, 31, 4.6, hut(4.6, 5.4, 2.8, S0.walls[1], S0.roofs[1]), [2.3, 2.7, 4]);
  },
  /** Fishing village on the shore: small bright huts, boats on trestles, racks for fish */
  balikci: (p) => {
    [0xa83a2c, 0x2f6a86, 0xc79a34, 0x3f7a52, 0xa83a2c, 0x5a6d78].forEach((hex, i) => put(p, i * 0.95 + 0.2, i & 1 ? 27 : 22, 4.4, hut(4.2 + hash(i, 6), 5.4, 2.6, hex, S0.roofs[i % S0.roofs.length]), [2.3, 2.7, 4]));
    for (const a of [0.7, 2.5]) put(p, a, 15, 2.8, make(a * 10, (b) => boat(b, a < 1 ? 0x3a6f94 : 0xd6d0c0, snow)), [0.9, 2.4, 1.7]);
    put(p, 3.9, 17, 2.8, make(9, (b) => fishRack(b)), [1.1, 2.5, 2.2]);
  },
  /** Research station: orange containers, a white dome and a dish */
  istasyon: (p) => {
    [0xb4501f, 0xaab0b2, 0xb4501f, 0x2f5f86].forEach((hex, i) => put(p, [0.3, 1.1, 3.3, 4.2][i], 23, 4, make(i, (b) => cabin(b, hex, snow)), [1.4, 3.2, 3.2]));
    put(p, 2.1, 24, 5, make(1, (b) => geoDome(b, 0xd9ddda, 0xb8531f, snow)), [3.4, 3.4, 4]);
    put(p, 5.3, 19, 2.6, make(2, (b) => dish(b)), [0.5, 0.5, 3]);
  },
  /** Huts of boards on a pasture, haystacks and a fence */
  yayla: (p) => {
    for (let i = 0; i < 6; i++) put(p, i * 1.02 + 0.3, i & 1 ? 29 : 23, 5, hut(5 + hash(i, 14) * 1.4, 6 + hash(i, 15), 2.5, [0x64492f, 0x5a4330, 0x74583c][i % 3], S0.roofs[i % S0.roofs.length]), [2.9, 3.4, 4]);
    for (let i = 0; i < 4; i++) put(p, 2.9 + i * 0.3, 17, 1.6, make(i + 40, (b) => haystack(b, 0xa89250, 1.2 + (i & 1) * 0.12, 2.2 + i * 0.12, snow)), [1.1, 1.1, 2]);
    for (let i = 0; i < 5; i++) put(p, 5.2 + i * 0.13, 34, 1.9, make(i + 50, (b) => fence(b, snow)), [2.1, 0.12, 1.2]);
  },
  /** The town where all roads meet: a hall, a market and houses all around */
  merkez: (p) => {
    const W = S0.walls, R = S0.roofs;
    put(p, 0.8, 44, 8, make(1, (b) => hall(b, 0xe4ddca, 0x9a4a34, snow)), [8, 4.5, 6]);
    spot(p, 3.9, 46, 7.4);
    put(p, 5.3, 30, 2.4, make(2, (b) => pumpStand(b, snow, false)), [1.7, 0.5, 3.4]);
    for (let i = 0; i < 7; i++) { const w = 5.4 + hash(i, 4) * 2, l = 6.4 + hash(i, 5) * 2.4, h = 2.8 + (i & 1 ? 2.3 : 0); put(p, i * 0.9 + 0.35, 58, 5.6, hut(w, l, h, W[i & 3], R[i % 3]), [w / 2, l / 2, h + 2]); }
    for (let i = 0; i < 4; i++) put(p, 2.0 + i * 0.13, 33, 1.3, make(i + 60, (b) => flag(b, [0x86a9c2, 0x2f6a43, 0x3f7f6a, 0xa8502c][i], 7.9, 2, 1.25)), [0.08, 0.08, 7]);
  },
  /** A pass on the border: a small hut and two flags */
  gecit: (p) => {
    put(p, 0.8, 25, 4, hut(3.8, 4.6, 2.5, 0x8a6a4a, 0x4b4038), [1.9, 2.3, 4]);
    put(p, 2.6, 24, 1.2, make(70, (b) => flag(b, 0xb3231b, 6.8, 1.8, 1.1)), [0.08, 0.08, 6]);
    put(p, 4.2, 24, 2.4, stack(2, 4, 3), [1.1, 1.6, 1]);
  }
  };
  for (const p of net.places) {
    if (p.ghost) continue;
    here = [];
    LOOKS[p.look](p);
    if (here.length) solidMesh(here, 'RegionPlaces');
    if (p.id !== net.projects.find((o) => o.id === 'depo')!.needs[0].to) continue;
    // Goods that stand there once the friends have filled the depot
    const s = spot(p, 3.4, 21, 3);
    if (s) full.push(placed(make(11, (b) => { for (let i = 0; i < 12; i++) drum(b, (i % 4) * 0.66 - 1, ((i / 4) | 0) * 0.66 - 0.6, 0, i % 5 ? 0x23568c : 0xa8432b); }), s.x, top(s.x, s.z), s.z, s.yaw));
  }
  const posts: Placed[] = [];
  // A stout post on either side of every mire: one pull of the winch gets a truck through
  for (const [i, m] of net.mires.entries()) for (const e of [-1, 1]) {
    const f = t.fix(m.x, m.z), p = net.pointAt(m.s + e * POST_AT, (e * (i & 1 ? 1 : -1)) * ((f?.hw ?? 1.8) + 1)), y = top(p.x, p.z);
    posts.push(placed(make(i * 2 + (e > 0 ? 1 : 0), winchPost), p.x, y, p.z, i));
    solid(p.x, p.z, y, 1.6, 0.2);
    t.winchAnchors.push({ id: `mire-${i}-${e}`, position: new THREE.Vector3(p.x, y + 0.75, p.z), kind: 'post' });
  }
  // What the deliveries let grow, one stage after the other. Every stage has its own spots from the beginning.
  const grown: Record<string, Array<{ m: THREE.Mesh; o: Obstacle[] }>> = {};
  if (net.def.part) for (const p of net.places) {
    if (p.ghost || p.look === 'gecit' || p.look === 'kamp' || p.look === 'kule') continue;
    const W = S0.walls, R = S0.roofs, live = 'koy vaha balikci yayla merkez'.includes(p.look), far = p.r - 9;
    const home = (i: number, big = 0): Build => hut(5 + hash(i, 4) * 1.8 + big, 6 + hash(i, 5) * 2 + big, 2.7 + (i & 1 ? 2.2 : 0), W[i & 3], R[i % 3]);
    const barn = (hex: number): Build => make(1, (b) => shed(b, hex, snow)), tower = (): Build => make(2, (b) => silo(b, snow)), booth = (hex: number): Build => make(hex & 15, (b) => stall(b, hex, snow));
    const stages: Array<Array<[number, number, Build, [number, number, number] | null]>> = live ? [
      [[0.5, 5.4, home(3), [3, 3.6, 5]], [1.9, 5.4, home(6), [3, 3.6, 4]], [3.3, 1.8, stack(3, 4, 3), [1.2, 1.6, 1.4]]],
      [[2.7, 2.6, booth(0xb8472b), [1.6, 0.8, 2.4]], [3.0, 2.6, booth(0xd9a62e), [1.6, 0.8, 2.4]], [4.3, 5.4, home(5), [3, 3.6, 5]], [5.4, 5.4, home(8), [3, 3.6, 4]]],
      [[1.2, 7, home(1, 3.4), [4.4, 5, 6]], [5.9, 3, tower(), [1.6, 1.6, 7]]]
    ] : [
      [[0.6, 6, barn(0x74818a), [4.5, 3.2, 4]], [2.4, 2.4, stack(3, 5, 4), [1.4, 2, 1.4]]],
      [[3.5, 3, tower(), [1.6, 1.6, 7]], [4.4, 5.4, home(4), [3, 3.6, 4]]],
      [[1.6, 6, barn(0xa8603e), [4.5, 3.2, 4]], [5.3, 3, tower(), [1.6, 1.6, 7]], [5.8, 5.4, home(7), [3, 3.6, 5]]]
    ];
    if (p.look === 'merkez') stages.push([[2.2, 7, home(2, 3), [4.2, 4.8, 5]], [2.9, 7, home(9, 3), [4.2, 4.8, 6]], [4.9, 5.4, home(12), [3, 3.6, 4]]], [[0.2, 4, make(3, (b) => monument(b, 0xd6cfbc, 0x8c3b2a, snow)), [1.7, 1.7, 9]]]);
    grown[p.id] = stages.map((list) => {
      const n = all.length;
      here = [];
      for (const [a, size, b, hit] of list) put(p, a, far, size, b, hit);
      const o = all.splice(n), m = solidMesh(here, 'Grown');
      m.visible = false;
      return { m, o };
    });
  }
  if (leaves.length) mesh(leaves, cloth, 'RegionPalms');

  // --- signposts ------------------------------------------------------------------------------------------------------------------
  {
    const rows: Array<{ text: string; level: number; x: number; z: number; yaw: number }> = [];
    for (const w of net.roads) for (const end of [0, 1]) {
      const s = end ? w.to - 30 : w.from + 30, side = end ? -1 : 1, p = t.pointAt(s, side * (t.widthAt(s) + 1.3)), km = (w.to - w.from) / 1000;
      const f = t.fix(p.x, p.z);
      if (f && f.d < f.hw + 0.6) continue;
      rows.push({ text: `${net.places.find((o) => o.id === (end ? w.a : w.b))!.name.toLocaleUpperCase('tr')}  ${km.toFixed(1)} km`, level: Math.max(...net.sections.filter((q) => q.from >= w.from - 1 && q.to <= w.to + 1).map((q) => q.level)), x: p.x, z: p.z, yaw: p.heading + (end ? 0 : Math.PI) });
    }
    // What a road asks for, in time to turn round
    for (const a of net.gates) for (const e of [-1, 1]) {
      if (a.need === 'mudTires' && e > 0) continue;
      const p = t.pointAt(a.s + e * 62, e * -(t.widthAt(a.s + e * 62) + 1.3));
      rows.push({ text: a.need === 'mudTires' ? 'DİKKAT: ÇAMUR LASTİĞİ ŞART' : 'DERİN GEÇİT: ŞNORKEL ŞART', level: 4, x: p.x, z: p.z, yaw: p.heading + (e < 0 ? Math.PI : 0) });
    }
    const c = document.createElement('canvas'), H = 64;
    c.width = 1024; c.height = H * rows.length;
    const g = c.getContext('2d')!, pos: number[] = [], uv: number[] = [], nrm: number[] = [];
    rows.forEach((r, i) => {
      // Three weathered planks, the writing carved and painted
      for (let k = 0; k < 3; k++) {
        const y0 = i * H + (k * H) / 3, tone = 88 + hash(i * 3 + k, 50) * 26;
        g.fillStyle = `rgb(${tone},${tone * 0.76},${tone * 0.54})`; g.fillRect(0, y0, 1024, H / 3 + 1);
        for (let q = 0; q < 34; q++) { const x = hash(q + k * 40, i + 51) * 1024, l = 60 + hash(q, i + 52) * 260; g.fillStyle = hash(q, k + i * 7) > 0.45 ? 'rgba(30,19,10,.16)' : 'rgba(255,232,196,.09)'; g.fillRect(x, y0 + 1 + hash(q + 9, k + i) * 18, l, 1.4); }
        g.fillStyle = 'rgba(20,12,6,.7)'; g.fillRect(0, y0, 1024, 1.6);
        for (const x of [252, 772]) { g.beginPath(); g.arc(x, y0 + H / 6, 3, 0, 7); g.fill(); }
      }
      g.fillStyle = 'rgba(20,12,6,.75)'; g.beginPath(); g.arc(40, (i + 0.5) * H + 1, 18, 0, 7); g.fill();
      g.fillStyle = ['', '#3fae68', '#d9ae22', '#dd7f33', '#cf3f3c'][r.level]; g.beginPath(); g.arc(40, (i + 0.5) * H, 15, 0, 7); g.fill();
      g.font = '700 40px "Segoe UI", Arial, sans-serif'; g.textBaseline = 'middle';
      g.fillStyle = 'rgba(20,12,6,.75)'; g.fillText(r.text, 73.5, (i + 0.53) * H + 2, 930); g.fillStyle = '#efe8d6'; g.fillText(r.text, 72, (i + 0.53) * H, 930);
      const y = top(r.x, r.z), cx = Math.cos(r.yaw), sz = -Math.sin(r.yaw), nx = Math.sin(r.yaw), nz = Math.cos(r.yaw), W = 1.35;
      posts.push(placed(make(i, (b) => {
        b.use('wood', 0x6f5d49).turn([[0.095, -0.4], [0.08, 2.08], [0.08, 2.08], [0.02, 2.16]], 9, 0.06);
        for (let k = 0; k < 3; k++) b.use('wood', 0x6a5238).tone(0.85 + hash(i, k) * 0.3).box(W * 2, 0.115, 0.032, (hash(i, k + 5) - 0.5) * 0.05, 1.535 + k * 0.121, 0.103);
        b.fine(() => { for (const e of [-0.75, 0.75]) b.use('wood', 0x5b4533).box(0.07, 0.36, 0.03, e, 1.53, 0.07); b.use('plain', 0x55595c, 0.5).box(0.2, 0.03, 0.2, 0, 1.62, 0.02).box(0.2, 0.03, 0.2, 0, 1.78, 0.02); });
        stone(b, i, 0.17, ROCK, 0.14, 0, 0.05); stone(b, i + 3, 0.14, ROCK, -0.13, 0, 0.08);
        if (snow) b.use('snow', 0xe4ebf2).box(W * 1.96, 0.05, 0.07, 0, 1.897, 0.1);
      }), r.x, y, r.z, r.yaw));
      solid(r.x, r.z, y, 2, 0.09);
      const v = (e: number, h: number): number[] => [r.x + nx * 0.125 + cx * W * e, y + 1.72 + h * 0.17, r.z + nz * 0.125 + sz * W * e];
      for (const [e, h] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { pos.push(...v(e, h)); nrm.push(nx, 0, nz); uv.push((e + 1) / 2, 1 - (i + (1 - h) / 2) / rows.length); }
    });
    const tex = new THREE.CanvasTexture(c), b = new THREE.BufferGeometry();
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    textures.push(tex);
    b.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    b.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    b.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const face = weatherSurface(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85 }));
    mats.push(face);
    geos.push(b);
    const m = new THREE.Mesh(b, face);
    m.name = 'SignFaces';
    group.add(m);
  }

  if (posts.length) solidMesh(posts, 'RegionPosts');

  // --- water and marker poles ----------------------------------------------------------------------------------------------------
  const near = new Nearby();
  group.add(near.host);
  if (!S0.own.river) {
    const w = layWater((x, y, z, m, end) => near.add(x, y, z, [0, end], [m, null], false), net.drawn, [], (x, z) => t.height(x, z), { x: 1e6, z: 1e6 });
    geos.push(...w.geos);
    mats.push(...w.mats);
  }
  if (pools.length && !S0.own.pools) {
    const g = mergeGeometries(pools.map((p) => pondSurface(p, top)), false)!, m = new THREE.Mesh(g, water);
    m.name = 'TrailWater';
    m.renderOrder = 5;
    geos.push(g);
    group.add(m);
  }
  const pole = mergeGeometries([0, 1, 2, 3].map((k) => tint(new THREE.CylinderGeometry(0.035, 0.035, 0.42, 6).translate(0, 0.21 + k * 0.42, 0), k & 1 ? 0xf2f2ee : 0xc8261d)), false)!, spots: THREE.Matrix4[] = [];
  // At least one is always there: it tells where the camera is
  if (S0.own.poles) spots.push(new THREE.Matrix4().makeScale(0, 0, 0));
  else for (const r of net.roads) for (let s = r.from + 62, i = 0; s < r.to - 60; s += 38, i++) {
    const p = t.pointAt(s, (i & 1 ? 1 : -1) * (t.widthAt(s) + 0.8)), f = t.fix(p.x, p.z), v = net.river.fix(p.x, p.z);
    if ((f && f.d < f.hw + 0.5) || (v && v.d < v.w + 1.5) || t.open(s)) continue;
    spots.push(new THREE.Matrix4().makeRotationY(i).setPosition(p.x, top(p.x, p.z) - 0.05, p.z));
  }
  const poles = new THREE.InstancedMesh(pole, paint, spots.length);
  spots.forEach((m, i) => poles.setMatrixAt(i, m));
  poles.name = 'TrailPoles';
  poles.frustumCulled = false;
  poles.onBeforeRender = (_r, _s, cam) => { if (!(cam as THREE.OrthographicCamera).isOrthographicCamera) near.refresh(cam); };
  group.add(poles);
  geos.push(pole);

  // --- the bridge ----------------------------------------------------------------------------------------------------------------
  const B = net.bridge, bed = net.river.fix(B.x, B.z)!.level - 1.6 - B.y;
  const at = (u: number, v: number): [number, number] => [B.x + Math.sin(B.heading) * u + Math.cos(B.heading) * v, B.z + Math.cos(B.heading) * u - Math.sin(B.heading) * v];
  // Drawn 2 m above its origin, so that only the feet are muddy
  const UP = 2, L = SPAN + 1.6, bridge = (seed: number, draw: (b: Build) => void): Placed[] => [placed(make(seed, (b) => b.at(0, UP, 0, 0, () => draw(b))), B.x, B.y - UP, B.z, B.heading)], ends: Array<(b: Build) => void> = [];
  for (const e of [-1, 1]) {
    ends.push((b) => {
      b.use('stone', 0x8d8a82).box(5.4, 4.98, 1.6, 0, -5.24, e * (SPAN + 0.7), { shade: [0.6, 1] }).use('concrete', 0x9a968c).box(5.6, 0.22, 1.7, 0, -0.26, e * (SPAN + 0.7));
      for (const v of [-1, 1]) {
        b.use('stone', 0x9a968c).box(0.5, 0.85, 1.6, v * 2.55, -0.05, e * (SPAN + 0.9)).use('concrete', 0xa39e92).box(0.6, 0.1, 1.7, v * 2.55, 0.8, e * (SPAN + 0.9));
        if (snow) b.use('snow', 0xe4ebf2).box(0.62, 0.1, 1.72, v * 2.55, 0.89, e * (SPAN + 0.9));
        // Rough stones hold the bank beside the wall
        for (let k = 0; k < 5; k++) { const r = 0.4 + hash(k, 40 + e * 3 + v) * 0.45; stone(b, k * 3 + e + v * 7, r, ROCK, v * (3 + k * 0.35), -0.55 - k * 0.75, e * (SPAN + 0.5 - hash(k, 44) * 0.7), 1, snow); }
      }
    });
    for (const v of [-1, 1]) { const [x, z] = at(e * (SPAN + 0.9), v * 2.55); solid(x, z, B.y, 0.9, 0, 0.25, 0.8, B.heading); }
    const [x, z] = at(e * (SPAN + 4.4), 0);
    barrier.push(solid(x, z, B.y, 1.1, 0, 2.2, 0.12, B.heading));
  }
  const wreck = bridge(2, (b) => {
    for (const e of [-1, 1]) {
      // Splintered ends of the old deck
      for (let i = 0; i < 6; i++) {
        const l = 2.2 + hash(i, 61 + e) * 2.6, x = -1.7 + i * 0.68, z = e * (SPAN - 1 - hash(i, 61 + e) * 1.3), tip = z - (e * l) / 2;
        b.at(x, -0.32, z, 0, () => { b.log(l, 0.16, 0, 0, 0, 0x6a5844); }, 0.1 * e);
        for (let k = 0; k < 5; k++) { const a = k * 1.3 + i, q = 0.3 + hash(i * 5 + k, 63 + e) * 0.45; b.use('wood', 0xb08d62).rod([x + Math.cos(a) * 0.08, -0.32 + (l / 2) * 0.1 + Math.sin(a) * 0.08, tip + e * 0.05], [x + Math.cos(a) * 0.12, -0.32 + (l / 2) * 0.1 + Math.sin(a) * 0.12, tip - e * q], 0.045, 0.004, 4, false); }
      }
      for (let i = 0; i < 6; i++) b.use('wood', 0x83694c).tone(0.7 + hash(i, 64 + e) * 0.5).box(1.6 + hash(i, 66 + e) * 2.8, 0.09, 0.27, (hash(i, 67 + e) - 0.5) * 1.3, -0.14, e * (SPAN - 0.1 - i * 0.31), { yaw: (hash(i, 68 + e) - 0.5) * 0.25, roll: (hash(i, 69 + e) - 0.5) * 0.06 });
      // Barrier across the way
      b.at(0, 0, e * (SPAN + 4.4), 0, () => {
        for (const h of [0.45, 0.85]) for (let i = 0; i < 6; i++) b.use('paint', i & 1 ? 0xdad7cc : 0xb3331f).box(0.75, 0.2, 0.045, -1.875 + i * 0.75, h, 0, { shade: [0.9, 1] });
        for (const v of [-1.7, 1.7]) { b.use('wood', 0x6b563f).box(0.1, 1.3, 0.1, v, -0.12, -0.075); for (const f of [-1, 1]) b.at(v, 0.32, f * 0.24, 0, () => { b.box(0.08, 0.85, 0.08, 0, -0.42, 0); }, -f * 0.6); b.box(0.12, 0.1, 1, v, -0.05, 0); }
        if (snow) b.use('snow', 0xe4ebf2).box(4.5, 0.06, 0.08, 0, 1.045, 0);
      });
    }
    for (let i = 0; i < 9; i++) { const v = -3 + hash(i, 70) * 6, u = -7 + hash(i, 71) * 14; b.at(v, bed + 1.6 + hash(i, 75) * 0.4, u, hash(i, 74) * 3, () => { b.log(3 + hash(i, 72) * 3, 0.16, 0, 0, 0, 0x5d4c3b); }, 0.1 - hash(i, 73) * 0.45); }
  });
  const timber = bridge(3, (b) => {
    for (let u = -L, i = 0; u < L; u += 0.3, i++) b.use('wood', [0x8b7355, 0x7a6348, 0x967e5e][i % 3]).tone(0.8 + hash(i, 85) * 0.35).box(4.5 + hash(i, 82) * 0.2, 0.1, 0.275, 0, -0.1 + hash(i, 84) * 0.01, u, { yaw: (hash(i, 83) - 0.5) * 0.03 });
    // Wheel tracks polished by the traffic, nails, log beams on two stone piers at the edge of the water
    b.fine(() => { for (let u = -L, i = 0; u < L; u += 0.3, i++) for (const v of [-1.7, -0.57, 0.57, 1.7]) b.use('plain', 0x3a3632, 0.5).box(0.03, 0.008, 0.03, v, 0.005, u); });
    for (const v of [-1.7, -0.57, 0.57, 1.7]) b.log(2 * L, 0.22, v, -0.33, 0, 0x6f5a43);
    for (const u of [-5.6, 5.6]) {
      b.use('stone', 0x8f8b82).box(4.3, -0.86 - bed, 0.9, 0, bed, u, { shade: [0.55, 0.9] }).box(4.7, 0.9, 1.5, 0, bed, u, { shade: [0.5, 0.75] }).use('concrete', 0x9d988d).box(4.7, 0.3, 1.25, 0, -0.86, u);
      for (const v of [-1.7, 1.7]) for (const e of [-1, 1]) b.use('bark', 0x5f4c38).at(v, -1.35, u + e * 1.45, 0, () => { b.rod([0, -1.45, 0], [0, 1.45, 0], 0.1, 0.09, 8); }, e * 0.95);
    }
    for (const v of [-1, 1]) {
      for (const h of [0.55, 1.0]) b.use('bark', 0x7d654a).rod([v * 2.32, h, -L], [v * 2.32, h, L], 0.06, 0.055, 7);
      for (let u = -L + 0.4, i = 0; u < L; u += 2.35, i++) { b.use('wood', 0x6b543c).tone(0.85 + hash(i, 86) * 0.3).box(0.13, 1.42, 0.13, v * 2.32, -0.3, u).at(v * 2.32, 0, u, v * Math.PI / 2, () => slab(b, [[0.06, -0.34], [0.5, -0.34], [0.06, 0.5]], 0.07)); if (snow) b.use('snow', 0xe4ebf2).box(0.15, 0.07, 0.15, v * 2.32, 1.12, u); }
      if (snow) b.use('snow', 0xe4ebf2).rod([v * 2.32, 1.05, -L], [v * 2.32, 1.05, L], 0.045, 0.045, 6);
    }
  });
  for (const v of [-1, 1]) {
    const [x, z] = at(0, v * 2.36);
    rails.push({ x, z, yMin: B.y - 0.3, yMax: B.y + 1.1, radius: 0, hx: 0.1, hz: SPAN + 0.6, cos: Math.cos(B.heading), sin: Math.sin(B.heading) });
  }
  solidMesh(bridge(1, (b) => { for (const f of ends) f(b); }), 'BridgeEnds');
  const oldBridge = solidMesh(wreck, 'BridgeBroken'), newBridge = solidMesh(timber, 'BridgeWhole');

  // --- the landslide -------------------------------------------------------------------------------------------------------------
  const S = net.slide, rubble: Placed[] = [];
  for (let i = 0; i < 17; i++) {
    const u = (hash(i, 90) - 0.5) * 13, v = (i / 16 - 0.5) * 30 + (hash(i, 91) - 0.5) * 2, r = 0.7 + hash(i, 92) ** 2 * 1.5, x = S.x + Math.sin(S.heading) * u + Math.cos(S.heading) * v, z = S.z + Math.cos(S.heading) * u - Math.sin(S.heading) * v, y = top(x, z);
    rubble.push(placed(make(i, (b) => stone(b, i, r, ROCK, 0, r * 0.2, 0, 2, snow)), x, y, z, i * 1.7));
    boulders.push(solid(x, z, y, r * 0.9, r * 0.85));
  }
  for (let i = 0; i < 40; i++) { const u = (hash(i, 97) - 0.5) * 22, v = (hash(i, 98) - 0.5) * 40, r = 0.12 + hash(i, 99) * 0.3, x = S.x + Math.sin(S.heading) * u + Math.cos(S.heading) * v, z = S.z + Math.cos(S.heading) * u - Math.sin(S.heading) * v; rubble.push(placed(make(i, (b) => stone(b, i + 50, r, ROCK, 0, r * 0.2, 0, 1)), x, top(x, z), z)); }
  // Earth that came down with them
  for (let i = 0; i < 7; i++) { const u = (hash(i, 87) - 0.5) * 9, v = (i / 6 - 0.5) * 24, x = S.x + Math.sin(S.heading) * u + Math.cos(S.heading) * v, z = S.z + Math.cos(S.heading) * u - Math.sin(S.heading) * v, r = 2.2 + hash(i, 88) * 1.6; rubble.push(placed(make(i + 90, (b) => b.use('gravel', S0.clay ? 0x9a5a3a : snow ? 0x8d9298 : 0x5f4f3c).patch(20, 5, (a, k) => { const q = a * Math.PI * 2, d = (1 - k) * r * (0.8 + 0.4 * hash(Math.round(a * 20) % 20, i)); return [Math.sin(q) * d * 1.3, top(x + Math.sin(q) * d * 1.3, z + Math.cos(q) * d) - top(x, z) + (k * k * (3 - 2 * k)) * r * 0.17 - 0.06, Math.cos(q) * d]; }, { loop: true })), x, top(x, z), z)); }
  for (let i = 0; i < 6; i++) { const u = (hash(i, 95) - 0.5) * 12, v = (hash(i, 96) - 0.5) * 24, x = S.x + Math.sin(S.heading) * u + Math.cos(S.heading) * v, z = S.z + Math.cos(S.heading) * u - Math.sin(S.heading) * v; rubble.push(placed(make(i, (b) => { b.log(6, 0.17, 0, 0, 0); for (let k = 0; k < 5; k++) b.use('bark', 0x6b5848).rod([0, 0, k * 0.9 - 1.6], [Math.cos(k * 2.3) * 0.7, Math.sin(k * 2.3) * 0.5 + 0.2, k * 0.9 - 1.2], 0.04, 0.012, 5, false); }), x, top(x, z) + 0.5, z, i * 1.1, 0.2)); }
  const slide = solidMesh(rubble, 'Landslide');

  // --- what has been brought so far, and the lights of the depot and the mast ------------------------------------------------------
  const piles: Array<{ slot: string; n: number; m: THREE.Mesh }> = [], pile = (slot: string, count: number, s: number, load: (b: Build, i: number) => unknown): void => {
    const p = t.pointAt(s, -(t.widthAt(s) + 2.6)), y = top(p.x, p.z);
    for (let i = 0; i < count; i++) piles.push({ slot, n: i + 1, m: solidMesh([placed(make(i + 1, (b) => load(b, i)), p.x, y, p.z, p.heading)], 'Delivered') });
  };
  const heapOf: Partial<Record<CargoId, (b: Build, i: number) => unknown>> = {
    logs: (b, i) => { for (const k of [0, 1, 2]) b.log(4, 0.21, (k - 1) * 0.45, 0.2 + i * 0.38, (hash(i, k) - 0.5) * 0.2); },
    // Big bags of sand, their loops on top
    sand: (b, i) => b.at(0, i * 0.52, 0, 0, () => { b.use('cloth', i ? 0xb3ad9f : 0xa29d8e).patch(20, 6, (u, v) => { const a = u * Math.PI * 2, q = 0.45, c = Math.cos(a), d = Math.sin(a), k = [0.94, 1.02, 1.05, 1.03, 0.97, 0.7, 0][Math.round(v * 6)]; return [Math.sign(d) * Math.abs(d) ** q * 0.63 * k, [0, 0.09, 0.22, 0.36, 0.46, 0.51, 0.53][Math.round(v * 6)], Math.sign(c) * Math.abs(c) ** q * 0.88 * k]; }, { loop: true }); b.fine(() => { for (const x of [-0.4, 0.4]) for (const z of [-0.6, 0.6]) b.use('cloth', 0x3d5a78).box(0.05, 0.12, 0.2, x, 0.46, z); }); }),
    barrels: (b, i) => { for (const k of [0, 1]) drum(b, k * 0.65 - 0.3, i * 0.66 - 0.6, 0, i % 2 ? 0xa8432b : 0x23568c); },
    crates: (b, i) => crate(b, 1.1, 0.7, 1.1, i & 1 ? 0.15 : 0, i * 0.7, 0, i & 1 ? 0x8a6a44 : 0x9a7a50, (hash(i, 9) - 0.5) * 0.12)
  };
  for (const n of net.projects.flatMap((p) => p.needs)) {
    const at = { 'kopru-a': B.s - WORK_AT + 6, 'kopru-b': B.s + WORK_AT - 6, 'heyelan-a': S.s - WORK_AT + 6, 'heyelan-b': S.s + WORK_AT - 6 }[n.to], load = heapOf[n.cargo];
    if (at !== undefined && load) pile(n.slot, n.count, at, load);
  }
  const stock = full.length ? solidMesh(full, 'DepotStock') : null;
  const glow = new THREE.MeshBasicMaterial({ color: 0xff3a24 }), ball = new THREE.SphereGeometry(0.28, 10, 8), lamp = new THREE.Mesh(ball, glow);
  mats.push(glow);
  geos.push(ball);
  if (lampAt) lamp.position.copy(lampAt);
  group.add(lamp);

  const show = (s: State, built: Built): void => {
    oldBridge.visible = !s.kopru;
    newBridge.visible = s.kopru;
    slide.visible = !s.heyelan;
    lamp.visible = s.kule && lampAt !== null;
    if (stock) stock.visible = s.depo;
    for (const p of piles) p.m.visible = (built[p.slot] ?? 0) >= p.n && !(net.projects.find((q) => q.needs.some((n) => n.slot === p.slot))!.id === 'heyelan' ? s.heyelan : s.kopru);
    for (const r of rails) { const i = all.indexOf(r); if (s.kopru && i < 0) all.push(r); else if (!s.kopru && i >= 0) all.splice(i, 1); }
  };
  const grow = (stages: Record<string, number>): void => {
    for (const [id, list] of Object.entries(grown)) list.forEach(({ m, o }, i) => {
      const on = (stages[id] ?? 0) > i;
      if (m.visible === on) return;
      m.visible = on;
      if (on) all.push(...o); else for (const q of o) { const k = all.indexOf(q); if (k >= 0) all.splice(k, 1); }
    });
  };
  return { geos, mats, textures, show, grow, all, barrier, boulders };
}
