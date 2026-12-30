import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { weatherSurface } from '../render/atmosphere';
import { buildMaterial, make, placed, raiseCells, type P3, type Placed } from './buildKit';
import { house as build } from './houseKit';
import { valueNoise } from './nearGround';
import { campfire, domeTent, excavator, flag, gate, ridgeTent, shelter, winchPost } from './propKit';
import { plantKit } from './riverPlants';
import { layFall, layWater } from './riverWater';
import { BASIN, FALL } from './riverValley';
import { TRACK, type RiverTrail } from './riverTrail';
import { clamp, hash, smooth } from './trailCourse';
import { pondSurface } from './pond';

/** Everything to look at in the rainy valley: water, plants, stones, bridges, camp, tea gardens, loggers and the highland village */

type Geo = THREE.BufferGeometry;
type Top = (x: number, z: number) => number;

const tint = (g: Geo, hex: number, vary = 0): Geo => {
  const q = g.index ? g.toNonIndexed() : g, c = new THREE.Color(hex), n = q.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const k = 1 + (vary ? (hash(Math.floor(i / 3), n) - 0.5) * vary : 0); a.set([c.r * k, c.g * k, c.b * k], i * 3); }
  q.setAttribute('color', new THREE.BufferAttribute(a, 3));
  q.deleteAttribute('uv');
  return q;
};

/** Boulder with moss where rain stays */
export function rock(seed: number, detail: number, moss: number): Geo {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, c = new Float32Array(p.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 0.80 + 0.34 * valueNoise(v.x * 1.7 + seed * 3.1, v.z * 1.7 + v.y * 1.3 + seed) + 0.12 * (valueNoise(v.x * 4 + seed, v.y * 4 + v.z * 3) - 0.5);
    p.setXYZ(i, v.x * k, v.y * k * 0.72, v.z * k);
  }
  g.computeVertexNormals();
  // Neighbouring faces share their light at the corners, so the stone looks worn instead of cut.
  const n = g.attributes.normal, sum = new Map<string, THREE.Vector3>(), key = (i: number) => `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
  for (let i = 0; i < p.count; i++) { const s = sum.get(key(i)) ?? new THREE.Vector3(); s.add(v.fromBufferAttribute(n, i)); sum.set(key(i), s); }
  for (let i = 0; i < p.count; i++) {
    v.copy(sum.get(key(i))!).normalize().lerp(new THREE.Vector3().fromBufferAttribute(n, i), 0.35).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
    const t = valueNoise(p.getX(i) * 3 + seed, p.getZ(i) * 3), m = smooth(0.35, 0.75, v.y + (t - 0.5) * 0.7) * moss, s = 0.17 + 0.09 * valueNoise(p.getX(i) * 6, p.getY(i) * 6 + seed);
    c.set([s * (1 - m) + 0.085 * m, s * 0.99 * (1 - m) + 0.155 * m, s * 0.93 * (1 - m) + 0.030 * m], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.deleteAttribute('uv');
  return g;
}

/** Keeps only what is near the camera in the scene: thousands of idle objects would cost time in every frame and at the start. */
export class Nearby {
  readonly host = new THREE.Group();
  private readonly cells: Array<{ x: number; y: number; z: number; from: number[]; levels: Array<THREE.Object3D | null>; now: number }> = [];
  private readonly at = new THREE.Vector3(1e9, 0, 0);
  private readonly eye = new THREE.Vector3();
  /** `levels[i]` is shown from `from[i]` metres on, null = nothing */
  add(x: number, y: number, z: number, from: number[], levels: Array<THREE.Object3D | null>, sample: boolean): void {
    for (const l of levels) if (l) { l.position.set(x, y, z); l.updateMatrixWorld(true); l.traverse((o) => { o.matrixAutoUpdate = false; }); }
    this.cells.push({ x, y, z, from, levels, now: -1 });
    // One of each kind is there from the start, so that its shaders are compiled while loading.
    if (sample) for (const l of levels) if (l) this.host.add(l);
  }
  refresh(cam: THREE.Camera): void {
    // The host may stand anywhere: the cells count from it
    const h = this.host.matrixWorld.elements;
    this.eye.setFromMatrixPosition(cam.matrixWorld);
    this.eye.x -= h[12]; this.eye.y -= h[13]; this.eye.z -= h[14];
    if (this.eye.distanceToSquared(this.at) < 64) return;
    if (this.at.x > 1e8) this.host.clear();
    this.at.copy(this.eye);
    for (const c of this.cells) {
      const d = Math.hypot(c.x - this.eye.x, c.y - this.eye.y, c.z - this.eye.z);
      let k = c.from.length - 1;
      while (k > 0 && d < c.from[k]) k--;
      if (k === c.now) continue;
      const old = c.now >= 0 ? c.levels[c.now] : null, next = c.levels[k];
      if (old) this.host.remove(old);
      if (next) { this.host.add(next); if (h[12] || h[14]) next.updateWorldMatrix(false, true); }
      c.now = k;
    }
  }
}

/** Many copies of one thing, in squares that switch to a simpler shape and off with distance */
class Scatter {
  private readonly cells = new Map<string, number[]>();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  count = 0;
  constructor(private readonly size: number) {}
  add(x: number, y: number, z: number, yaw: number, sx: number, sy = sx, sz = sx, pitch = 0, roll = 0): void {
    const k = `${Math.floor(x / this.size)},${Math.floor(z / this.size)}`, l = this.cells.get(k) ?? [];
    this.m.compose(new THREE.Vector3(x, y, z), this.q.setFromEuler(this.e.set(pitch, yaw, roll)), new THREE.Vector3(sx, sy, sz));
    l.push(...this.m.elements);
    this.cells.set(k, l);
    this.count++;
  }
  build(near: Nearby, levels: Array<{ from: number; parts: Array<[Geo, THREE.Material]>; shadow?: boolean }>, end: number): void {
    const made: THREE.InstancedMesh[] = [];
    let first = true;
    for (const l of this.cells.values()) {
      const n = l.length / 16, c = new THREE.Vector3();
      for (let i = 0; i < n; i++) c.add(new THREE.Vector3(l[i * 16 + 12], l[i * 16 + 13], l[i * 16 + 14]).divideScalar(n));
      for (let i = 0; i < n; i++) { l[i * 16 + 12] -= c.x; l[i * 16 + 13] -= c.y; l[i * 16 + 14] -= c.z; }
      const at = new THREE.InstancedBufferAttribute(Float32Array.from(l), 16), shown: THREE.Object3D[] = [];
      for (const v of levels) {
        const g = new THREE.Group();
        for (const [geo, mat] of v.parts) {
          const im = new THREE.InstancedMesh(geo, mat, 0);
          im.instanceMatrix = at;
          im.count = n;
          im.castShadow = v.shadow === true;
          im.receiveShadow = true;
          im.computeBoundingSphere();
          g.add(im);
          made.push(im);
        }
        shown.push(g);
      }
      near.add(c.x, c.y, c.z, [...levels.map((v) => v.from), end], [...shown, null], first);
      first = false;
    }
    levels[0].parts[0][0].addEventListener('dispose', () => { for (const m of made) m.dispose(); });
  }
}

export function dressValley(t: RiverTrail, group: THREE.Group, top: Top): { geos: Geo[]; mats: THREE.Material[]; textures: THREE.Texture[] } {
  const geos: Geo[] = [], textures: THREE.Texture[] = [], mats: THREE.Material[] = [];
  const paint = weatherSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, envMapIntensity: 0.7 }));
  const works = buildMaterial(0x4a3d2b);
  const stone = weatherSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, envMapIntensity: 0.6 }));
  mats.push(paint, works, stone);
  /** Things built by people; spread over the valley in cells */
  const stand: Stand = (list, name) => { for (const m of raiseCells(list, works, name)) { geos.push(m.geometry); group.add(m); } };
  const add = (parts: Geo[], mat: THREE.Material, name: string): void => {
    if (!parts.length) return;
    const g = mergeGeometries(parts, false)!, m = new THREE.Mesh(g, mat);
    parts.forEach((p) => p.dispose());
    geos.push(g);
    m.name = name;
    m.castShadow = m.receiveShadow = true;
    group.add(m);
  };
  const solid = (x: number, z: number, h: number, r: number, hx = 0, hz = 0, yaw = 0, y = t.height(x, z)): void => {
    t.obstacles.push({ x, z, yMin: y - 1, yMax: y + h, radius: r, hx, hz, cos: Math.cos(yaw), sin: Math.sin(yaw) });
  };
  const sec = (k: string) => t.sections.filter((q) => q.kind === k);
  const { pool } = t.valley, river = t.net?.drawn ?? t.valley.river;

  const near = new Nearby();
  group.add(near.host);

  // --- water ----------------------------------------------------------------------------------------------------------------
  const w = layWater((x, y, z, m, end) => near.add(x, y, z, [0, end], [m, null], false), river, t.brooks, (x, z) => t.height(x, z), river.pts[0]), ux = -pool.tx, uz = -pool.tz;
  geos.push(...w.geos);
  mats.push(...w.mats);
  const fall = layFall(group, { x: pool.x + ux * (BASIN + 2.5), y: pool.level + FALL, z: pool.z + uz * (BASIN + 2.5) }, { x: -ux, z: -uz }, FALL + 0.3, 6.5);
  geos.push(...fall.geos);
  mats.push(...fall.mats);
  textures.push(...fall.textures);
  const pud = t.pools.length === 0 ? null : mergeGeometries(t.pools.map((p) => pondSurface(p, top, true)), false);
  if (pud) { const m = new THREE.Mesh(pud, w.mats[0]); m.renderOrder = 5; geos.push(pud); group.add(m); }

  // --- plants ---------------------------------------------------------------------------------------------------------------
  const kit = plantKit(), K = kit.mats;
  textures.push(...kit.textures);
  mats.push(...K.twig, ...K.twigFar, K.bark, K.fern, K.bush, K.tea);
  geos.push(kit.fern, kit.bush, kit.hedge, kit.hedgeFar, ...kit.trees.flatMap((x) => [x.trunk, x.crown, x.far]));
  const trees = [new Scatter(80), new Scatter(80)];
  for (const l of t.leafy) trees[l.kind].add(l.x, top(l.x, l.z) - 0.1, l.z, l.yaw, l.size, l.size * (0.92 + 0.2 * hash(l.x | 0, l.z | 0)), l.size, l.lean ?? 0);
  // Slumped trees around the landslide
  const sl = sec('slide')[0];
  for (let i = 0; i < (sl ? 46 : 0); i++) {
    const s = sl.from + (sl.to - sl.from) * (0.12 + 0.8 * hash(i, 71)), p = t.pointAt(s, (i & 1 ? 1 : -1) * (6.5 + hash(i, 72) * 30));
    if (!t.clear(p.x, p.z, 4.5) || t.scar(p.x, p.z) < 0.15) continue;
    const size = 0.7 + hash(i, 73) * 0.5;
    trees[i % 2].add(p.x, top(p.x, p.z) - 0.3, p.z, hash(i, 74) * 6.28, size, size, size, 0.35 + hash(i, 75) * 0.75);
    solid(p.x, p.z, 1.2, 0.35);
  }
  trees.forEach((s, k) => s.build(near, [
    { from: 0, parts: [[kit.trees[k].crown, K.twig[k]], [kit.trees[k].trunk, K.bark]], shadow: true },
    { from: 72, parts: [[kit.trees[k].far, K.twigFar[k]], [kit.trees[k].trunk, K.bark]] },
    { from: 190, parts: [[kit.trees[k].far, K.twigFar[k]]] }
  ], 760));

  const ferns = new Scatter(36), bushes = new Scatter(60);
  let id = 0;
  for (let s = 40, q = t.sectionAt(s); s < t.length - 30; s += q.kind === 'fern' ? 0.3 : 1.15) {
    q = t.sectionAt(s);
    if (t.gap(s)) continue;
    const dense = q.kind === 'fern' ? 1 : ['bog', 'meadow', 'terrace', 'machine', 'bed'].includes(q.kind) ? 0.03 : q.kind === 'slide' || q.name === 'Çay Bahçesi' ? 0.1 : 0.34;
    for (const side of [-1, 1]) {
      id++;
      const patch = q.kind === 'fern' ? 0.95 : smooth(0.35, 0.65, valueNoise(s * 0.03, side * 7.7 + 9));
      if (hash(id, 21) > dense * patch) continue;
      const lat = side * (t.widthAt(s) + 1.1 + hash(id, 22) ** 1.4 * (q.kind === 'fern' ? 11 : 8)), p = t.pointAt(s + hash(id, 23), lat);
      if (!t.clear(p.x, p.z, 0.9, 1.5)) continue;
      const k = 0.65 + hash(id, 24) * 0.75;
      ferns.add(p.x, top(p.x, p.z) - 0.05, p.z, hash(id, 25) * 6.28, k * 1.15, k, k * 1.15);
      if (hash(id, 26) < 0.09 && q.kind !== 'meadow') {
        const b = t.pointAt(s, lat + side * 2.4);
        if (t.clear(b.x, b.z, 2.2)) bushes.add(b.x, top(b.x, b.z) - 0.1, b.z, hash(id, 27) * 6.28, 1 + hash(id, 28) * 0.7);
      }
    }
  }
  ferns.build(near, [{ from: 0, parts: [[kit.fern, K.fern]] }], 125);
  bushes.build(near, [{ from: 0, parts: [[kit.bush, K.bush]], shadow: true }], 290);

  // --- tea ------------------------------------------------------------------------------------------------------------------
  const tea = new Scatter(72), used = new Set<string>(), a = sec('terrace')[0].from, b = t.sections[t.marks.tea[1]].to;
  let tx0 = 1e9, tx1 = -1e9, tz0 = 1e9, tz1 = -1e9;
  for (let s = a; s < b; s += 20) { const p = t.pointAt(s); tx0 = Math.min(tx0, p.x - 70); tx1 = Math.max(tx1, p.x + 70); tz0 = Math.min(tz0, p.z - 70); tz1 = Math.max(tz1, p.z + 70); }
  for (let z = tz0; z < tz1; z += 2) for (let x = tx0; x < tx1; x += 2) {
    if (t.teaAt(x, z) < 0.9) continue;
    const h = t.teaLine(x, z), gx = (t.teaLine(x + 2, z) - t.teaLine(x - 2, z)) / 4, gz = (t.teaLine(x, z + 2) - t.teaLine(x, z - 2)) / 4, g2 = gx * gx + gz * gz, g = Math.sqrt(g2);
    if (g < 0.02) continue;
    // Onto the nearest row; rows lie about 2.6 m apart and leave the edge of each strip free.
    const rows = clamp(Math.round(0.78 / (g * 2.6)), 1, 9), f = h - Math.floor(h), n = Math.floor((f / 0.78) * rows);
    if (n >= rows) continue;
    const d = ((n + 0.4) / rows) * 0.78 - f, px = x + (gx * d) / g2, pz = z + (gz * d) / g2;
    if (Math.hypot(px - x, pz - z) > 2.4) continue;
    const yaw = Math.atan2(-gz, gx), along = (-gz * px + gx * pz) / g, key = `${Math.floor(h) * 10 + n},${Math.round(along / 2.95)}`;
    if (used.has(key) || t.teaAt(px, pz) < 0.6 || hash(x | 0, z | 0) < 0.04) continue;
    used.add(key);
    tea.add(px, top(px, pz) - 0.05, pz, yaw, 1.05 + 0.25 * hash(px | 0, pz | 0), 0.95 + 0.3 * hash(pz | 0, px | 0), 1.0);
  }
  tea.build(near, [{ from: 0, parts: [[kit.hedge, K.tea]], shadow: true }, { from: 95, parts: [[kit.hedgeFar, K.tea]] }], 760);

  // --- stones ---------------------------------------------------------------------------------------------------------------
  const R = [rock(1, 2, 1), rock(2, 2, 0.9), rock(3, 1, 0.15)], pebble = rock(5, 1, 0), big = [new Scatter(110), new Scatter(110)], wet = new Scatter(70), small = new Scatter(34);
  geos.push(...R, pebble);
  // Mossy boulders beside the way, most of them in the boulder garden
  for (let s = 40, i = 0; s < t.length - 30; s += 2.6, i++) {
    if (t.gap(s)) continue;
    const q = t.sectionAt(s), share = q.kind === 'rocks' ? 0.8 : q.kind === 'meadow' || q.kind === 'bog' ? 0.03 : q.kind === 'terrace' ? 0 : 0.085;
    if (hash(i, 31) > share || q.name === 'Çay Bahçesi') continue;
    const r = 0.5 + hash(i, 32) ** 2 * (q.kind === 'rocks' ? 1.7 : 1.3), p = t.pointAt(s, (hash(i, 33) < 0.5 ? -1 : 1) * (t.widthAt(s) + 0.9 + r * 1.25 + hash(i, 34) * 9));
    if (!t.clear(p.x, p.z, r * 1.2 + 0.4)) continue;
    big[i & 1].add(p.x, top(p.x, p.z) + r * 0.18, p.z, hash(i, 35) * 6.28, r * (0.9 + hash(i, 36) * 0.4), r * (0.8 + hash(i, 37) * 0.45), r);
    solid(p.x, p.z, r * 0.7, r * 0.82);
  }
  // Stones in and beside the river: big ones never on the line the trucks take
  river.pts.forEach((p, i) => {
    for (let k = 0; k < 3; k++) {
      const n = i * 5 + k, l = (hash(n, 41) * 2 - 1) * (p.w + 4.5), x = p.x - p.tz * l, z = p.z + p.tx * l, way = t.fix(x, z), r = 0.35 + hash(n, 42) ** 3 * 1.35;
      if (hash(n, 43) > 0.55 || (way && way.d < way.hw + 2.2 + r) || Math.hypot(p.x - pool.x, p.z - pool.z) < 14) continue;
      wet.add(x, t.height(x, z) + r * 0.12, z, hash(n, 44) * 6.28, r * 1.1, r * (0.75 + hash(n, 45) * 0.4), r);
      if (way && r > 0.45) solid(x, z, r * 0.6, r * 0.8);
    }
    if (p.calm < 0.4) return;
    for (let k = 0; k < 26; k++) {
      const n = i * 31 + k, l = (hash(n, 51) * 2 - 1) * (p.w + 5.5), al = (hash(n, 52) - 0.5) * 6, x = p.x - p.tz * l + p.tx * al, z = p.z + p.tx * l + p.tz * al, r = 0.07 + hash(n, 53) ** 2 * 0.17;
      small.add(x, t.height(x, z) + r * 0.1, z, hash(n, 54) * 6.28, r * 1.3, r * 0.9, r);
    }
  });
  for (const br of t.brooks) br.pts.forEach((p, i) => {
    const n = i * 3 + 7, l = (hash(n, 61) * 2 - 1) * (p.w + 1.2), x = p.x - p.tz * l, z = p.z + p.tx * l, way = t.fix(x, z), r = 0.2 + hash(n, 62) ** 2 * 0.65;
    if (way && way.d < way.hw + 1 + r) return;
    wet.add(x, t.height(x, z) + r * 0.15, z, hash(n, 63) * 6.28, r * 1.1, r * 0.8, r);
  });
  // Blocks fallen from the cliff
  for (let i = 0; i < 26; i++) {
    const an = Math.atan2(uz, ux) + (hash(i, 64) - 0.5) * 2.6, r = 0.7 + hash(i, 65) ** 2 * 2.2, d = BASIN - 5 - hash(i, 66) * 7, x = pool.x + Math.cos(an) * d, z = pool.z + Math.sin(an) * d, f = t.fix(x, z);
    if (f && f.d < f.hw + 3 + r) continue;
    big[i & 1].add(x, t.height(x, z) + r * 0.2, z, i, r * 1.2, r, r);
    solid(x, z, r * 0.7, r * 0.9);
  }
  big.forEach((s, k) => s.build(near, [{ from: 0, parts: [[R[k], stone]], shadow: true }], 620));
  wet.build(near, [{ from: 0, parts: [[R[2], stone]] }], 320);
  small.build(near, [{ from: 0, parts: [[pebble, stone]] }], 95);

  layTimber(t, top, paint, group, stand, solid, geos, (cam) => near.refresh(cam));
  if (!t.net) layPeople(t, top, add, stand, solid, paint, group, textures, mats);
  return { geos, mats, textures };
}

type Stand = (list: Placed[], name: string) => void;
type Add = (parts: Geo[], mat: THREE.Material, name: string) => void;
type Solid = (x: number, z: number, h: number, r: number, hx?: number, hz?: number, yaw?: number, y?: number) => void;

/** Everything made of trunks: roots, bridges, winch posts, marker poles, stacks, stumps */
function layTimber(t: RiverTrail, top: Top, paint: THREE.Material, group: THREE.Group, stand: Stand, solid: Solid, geos: Geo[], drawn: (cam: THREE.Camera) => void): void {
  // Roots across the way
  const roots: Placed[] = [];
  t.roots.forEach((r, i) => {
    const half = t.widthAt(r.s) + 0.9, pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 6; k++) {
      const lat = (k / 3 - 1) * half, s = r.s + lat * r.slant + 0.12 * Math.sin(lat * 2.1 + i), p = t.pointAt(s, lat), e = Math.abs(k - 3) / 3;
      pts.push(new THREE.Vector3(p.x, top(p.x, p.z) + (e > 0.9 ? -0.12 : r.h * 0.42), p.z));
    }
    const o = pts[3].clone();
    for (const p of pts) p.sub(o);
    roots.push(placed(make(i, (b) => b.use('bark', [0x5d4a3a, 0x6a5542, 0x52422f, 0x705b45][i & 3]).geo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, 0.07 + r.h * 0.35, 7))), o.x, o.y, o.z));
  });
  stand(roots, 'Roots');

  // Bridges
  const deck: Placed[] = [], UP = 2;
  for (const b of t.bridges) {
    const L = b.half * 2 + 2.6;
    deck.push(placed(make(b.s | 0, (d) => d.at(0, UP, 0, 0, () => {
      if (b.beams === 2) {
        // Two tracks of trunks lashed together, with cross pieces below
        for (const side of [-1, 1]) for (let k = 0; k < 3; k++) for (let row = 0; row < 3; row++) if (!row || k !== 1) d.log(L - row * 1.5, 0.198, side * TRACK + (k - 1) * 0.375, -0.185 - row * 0.36, 0, [0x6f5a45, 0x7d6750, 0x65513f, 0x857058][(k + row) & 3], row === 0);
        for (const a of [-b.half * 0.55, 0, b.half * 0.55]) d.at(0, -0.98, a, Math.PI / 2, () => { d.log(3.3, 0.13, 0, 0, 0); });
        d.fine(() => { d.use('plain', 0x4a4c4d, 0.6); for (const side of [-1, 1]) for (const a of [-b.half * 0.8, -b.half * 0.3, b.half * 0.3, b.half * 0.8]) d.box(1.2, 0.012, 0.07, side * TRACK, 0.012, a); });
      } else {
        for (const side of [-1, 1]) for (let row = 0; row < 4; row++) d.log(L - row * 1.2, 0.205, side * 1.62, -0.30 - row * 0.38, 0, [0x6f5a45, 0x7d6750, 0x65513f, 0x857058][row & 3]);
        for (let a = -L / 2 + 0.12, i = 0; a < L / 2; a += 0.29, i++) d.use('wood', [0x85705a, 0x75624c, 0x917c64][i % 3]).tone(0.8 + hash(i, 84) * 0.35).box(3.9 + hash(i, 81) * 0.35, 0.09, 0.265, 0, -0.1 + hash(i, 83) * 0.012, a, { yaw: (hash(i, 82) - 0.5) * 0.04 });
        for (const side of [-1, 1]) d.log(L - 0.6, 0.105, side * 1.92, 0.09, 0, 0x6f5a45, true);
        d.fine(() => { d.use('plain', 0x3a3632, 0.5); for (let a = -L / 2 + 0.12; a < L / 2; a += 0.29) for (const side of [-1.62, 1.62]) d.box(0.03, 0.008, 0.03, side, 0.0, a); });
      }
    })), b.x, b.y - UP, b.z, b.heading));
    for (const e of [-1, 1]) for (const side of [-1, 1]) {
      const p = t.pointAt(b.s + e * (b.half + 1.5), side * 2.55), y = top(p.x, p.z);
      deck.push(placed(make(e + side * 3 + 5, (d) => { d.use('paint', 0xd6d2c4).turn([[0.1, -0.35], [0.09, 1.3], [0.09, 1.3], [0.02, 1.36]], 9).use('paint', 0xb0301f).turn([[0.097, 0.95], [0.096, 1.2]], 9); }), p.x, y, p.z));
      solid(p.x, p.z, 1.3, 0.1);
    }
  }
  stand(deck, 'Bridges');

  // Marker poles, yellow and black, on alternating sides; beside the bog stout posts for the winch
  const pole = mergeGeometries([0, 1, 2, 3].map((k) => tint(new THREE.CylinderGeometry(0.035, 0.035, 0.42, 6).translate(0, 0.21 + k * 0.42, 0), k & 1 ? 0x22241f : 0xe9b51c)), false)!, spots: THREE.Matrix4[] = [];
  for (let s = 24, i = 0; s < t.length; s += 26, i++) {
    if (t.net && (t.gap(s) || t.open(s))) continue;
    const side = i & 1 ? 1 : -1, f0 = t.valley.river.fix(t.pointAt(s).x, t.pointAt(s).z);
    // In the river the poles stand on the shore.
    let lat = t.widthAt(s) + 0.8;
    if (f0 && f0.d < f0.w) for (let k = 0; k < 24; k++) { const p = t.pointAt(s, side * lat), f = t.valley.river.fix(p.x, p.z); if (!f || f.d > f.w + 1) break; lat += 0.75; }
    const p = t.pointAt(s, side * lat), f = t.fix(p.x, p.z);
    if ((f && f.d < f.hw + 0.5) || t.bridges.some((b) => Math.abs(b.s - s) < b.half + 1) || (t.net && !t.net.free(p.x, p.z))) continue;
    spots.push(new THREE.Matrix4().makeRotationY(i).setPosition(p.x, top(p.x, p.z) - 0.05, p.z));
  }
  const poles = new THREE.InstancedMesh(pole, paint, spots.length);
  spots.forEach((m, i) => poles.setMatrixAt(i, m));
  poles.frustumCulled = false;
  poles.onBeforeRender = (_r, _s, cam) => { if (!(cam as THREE.OrthographicCamera).isOrthographicCamera) drawn(cam); };
  group.add(poles);
  geos.push(pole);
  stand(t.posts.map(([x, z], i) => placed(make(i, winchPost), x, top(x, z), z, i)), 'WinchPosts');

  // Logging site: stacks beside the way, stumps, a loader
  const wood: Placed[] = [], q = t.sections[t.marks.logging], len = q.to - q.from;
  for (const [f, side, rows] of [[0.2, 1, 5], [0.34, -1, 4], [0.47, 1, 6], [0.6, 1, 4], [0.72, -1, 5]]) {
    const s = q.from + len * f, p = t.pointAt(s, side * (t.widthAt(s) + 5.4)), y = top(p.x, p.z), yaw = p.heading;
    wood.push(placed(make(rows + s, (b) => {
      for (let r = 0; r < rows; r++) for (let i = 0; i < rows + 2 - r; i++) { const R0 = 0.28 + hash(i, r + rows) * 0.035; b.log(6.4 + hash(r, i) * 0.7, R0 * 0.97, (i + r * 0.5 - (rows + 1) / 2) * 0.6, 0.28 + r * 0.51, (hash(i, r + 7) - 0.5) * 0.3, [0x6b5848, 0x7a6552, 0x5d4a3c, 0x73604c][(i + r) & 3]); }
      for (const e of [-1, 1]) for (const z of [-2, 2]) b.use('wood', 0x5b4a3b).rod([e * ((rows + 1) * 0.3 + 0.34), -0.2, z], [e * ((rows + 1) * 0.3 + 0.38), 1.3, z], 0.06, 0.05, 7);
    }), p.x, y, p.z, yaw));
    solid(p.x, p.z, rows * 0.5 + 0.2, 0, rows * 0.32 + 0.5, 3.4, yaw);
  }
  const M = t.pointAt((q.from + q.to) / 2);
  for (let i = 0; i < 190; i++) {
    const an = hash(i, 91) * 6.28, d = Math.sqrt(hash(i, 92)) * 135, x = M.x + Math.cos(an) * d, z = M.z + Math.sin(an) * d, r = 0.2 + hash(i, 93) * 0.2;
    if (!t.clear(x, z, 1.4)) continue;
    const y = top(x, z), h = 0.35 + hash(i, 94) * 0.35;
    if (i % 5 === 0) wood.push(placed(make(i, (b) => b.log(3 + hash(i, 95) * 4, 0.15, 0, 0.13, 0)), x, y, z, an * 3));
    else wood.push(placed(make(i, (b) => {
      // Stump with roots that run into the ground and a splinter where the trunk broke off
      b.use('bark', [0x6b5848, 0x7a6552, 0x5d4a3c, 0x73604c][i & 3]).turn([[r * 1.75, -0.12], [r * 1.35, 0.08], [r * 1.08, h * 0.5], [r, h]], 10, 0.16).use('end', 0xa88a62).tone(0.75 + b.rnd(5) * 0.35).disc(r * 1.01, h - 0.005, 1, 10);
      for (let k = 0; k < 4; k++) { const a = k * 1.6 + b.rnd(k); b.use('bark', 0x5d4a3c).rod([Math.cos(a) * r, 0.1, Math.sin(a) * r], [Math.cos(a) * r * 2.4, -0.1, Math.sin(a) * r * 2.4], r * 0.32, 0.03, 5, false); }
      b.fine(() => { b.use('wood', 0xa88a62); for (let k = 0; k < 4; k++) b.box(0.04, 0.06 + 0.1 * b.rnd(k + 9), 0.015, (k - 1.5) * 0.045, h - 0.01, r * 0.3); });
    }), x, y, z, an));
    const f = t.fix(x, z);
    if (f && f.d < 14) solid(x, z, h, i % 5 ? r : 0.3);
  }
  stand(wood, 'LoggingSite');
  const e = t.pointAt(q.from + len * 0.52, -(t.widthAt(q.from + len * 0.52) + 6.5));
  stand([placed(make(6, (b) => excavator(b, 0xc98f20, true)), e.x, top(e.x, e.z), e.z, e.heading + 1.1)], 'Loader');
  solid(e.x, e.z, 3.2, 2.1);
}

/** Camp, arches, highland village, cows, fences, tea hut */
function layPeople(t: RiverTrail, top: Top, add: Add, stand: Stand, solid: Solid, paint: THREE.Material, group: THREE.Group, textures: THREE.Texture[], mats: THREE.Material[]): void {
  const herd: Geo[] = [], built: Placed[] = [];
  const board = (text: string, sub: string, color: string, W: number, H: number, check: boolean): THREE.MeshStandardMaterial => {
    const c = document.createElement('canvas');
    c.width = 1024; c.height = Math.round((1024 * H) / W / 8) * 8;
    const g = c.getContext('2d')!, h = c.height;
    g.fillStyle = color; g.fillRect(0, 0, 1024, h);
    if (check) for (let i = 0; i < 128; i++) { g.fillStyle = (i + (i >> 6)) & 1 ? '#111' : '#fff'; g.fillRect((i % 64) * 16, i < 64 ? 0 : h - 16, 16, 16); }
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `900 ${h * 0.46}px "Segoe UI", Arial, sans-serif`; g.fillText(text, 512, h * 0.42);
    g.font = `600 ${h * 0.18}px "Segoe UI", Arial, sans-serif`; g.fillText(sub, 512, h * 0.76);
    const tex = new THREE.CanvasTexture(c), m = weatherSurface(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    textures.push(tex);
    mats.push(m);
    return m;
  };
  const arch = (s: number, text: string, sub: string, color: string): void => {
    const p = t.pointAt(s), H = 5.2, W = t.widthAt(s) + 1.5, rx = -Math.cos(p.heading), rz = Math.sin(p.heading);
    for (const e of [-1, 1]) {
      const x = p.x + rx * W * e, z = p.z + rz * W * e;
      solid(x, z, H, 0.22);
    }
    const foot = (e: number): number => top(p.x - rx * W * e, p.z - rz * W * e) - p.y;
    built.push(placed(make(s | 0, (b) => gate(b, W, H, [foot(-1), foot(1)])), p.x, p.y, p.z, p.heading));
    const m = board(text, sub, color, W * 2 - 0.5, 1.02, true), g = new THREE.PlaneGeometry(W * 2 - 0.5, 1.02);
    m.addEventListener('dispose', () => g.dispose());
    for (const e of [0, Math.PI]) {
      const b = new THREE.Mesh(g, m);
      b.position.set(p.x - Math.sin(p.heading + e) * 0.15, p.y + H - 0.55, p.z - Math.cos(p.heading + e) * 0.15);
      b.rotation.y = p.heading + e + Math.PI;
      group.add(b);
    }
  };
  arch(14, 'BAŞLANGIÇ', `YAĞMUR VADİSİ  •  ${(t.length / 1000).toFixed(1)} KM`, '#12536b');
  arch(t.length - 12, 'FİNİŞ', 'DERE • YAYLA • ÇAY', '#8c1d1a');

  /** Highland house: stone below, dark boards above, steep tin roof */
  const house = (x: number, z: number, yaw: number, w: number, d: number, roof: number): void => {
    let lo = 1e9, hi = -1e9;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const y = top(x + (Math.cos(yaw) * u * w + Math.sin(yaw) * v * d) / 2, z + (-Math.sin(yaw) * u * w + Math.cos(yaw) * v * d) / 2); lo = Math.min(lo, y); hi = Math.max(hi, y); }
    const base = hi - lo + 0.9, H = 2.5, seed = Math.round(w * 97 + d * 31) + (roof & 15);
    built.push(placed(build({ w, l: d, h: H, walls: seed % 3 ? 'log' : 'board', wall: [0x7a5f45, 0x86694b, 0x6b523c][seed % 3], roof, cover: 'sheet', seed, deep: hi - lo + 0.8, drop: hi - top(x + Math.sin(yaw) * (d / 2 + 0.6), z + Math.cos(yaw) * (d / 2 + 0.6)) + 0.15, trim: seed % 3 ? undefined : 0xc9c3b2 }), x, hi - 0.08, z, yaw));
    solid(x, z, base + H, 0, w / 2, d / 2, yaw);
  };
  /** Post and rail fence between two points */
  const fence = (x0: number, z0: number, x1: number, z1: number): void => {
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 2.6));
    for (let i = 0; i <= n; i++) {
      const at = (k: number): [number, number] => [x0 + ((x1 - x0) * k) / n, z0 + ((z1 - z0) * k) / n], [x, z] = at(i), y = top(x, z);
      const blocked = !t.clear(x, z, 1.8);
      if (blocked) continue;
      built.push(placed(make(Math.round(x * 3 + z), (b) => b.use('wood', 0x75634f).rod([0, -0.35, 0], [(b.rnd(1) - 0.5) * 0.1, 1.2 + b.rnd(2) * 0.1, (b.rnd(3) - 0.5) * 0.08], 0.07, 0.06, 6)), x, y, z));
      if (i === n) continue;
      const [u, v] = at(i + 1), y2 = top(u, v), l = Math.hypot(u - x, v - z), yaw = Math.atan2(u - x, v - z);
      if (!t.clear(u, v, 1.8)) continue;
      built.push(placed(make(Math.round(x + z * 3), (b) => { const c = Math.cos(yaw) * 0.07, d = -Math.sin(yaw) * 0.07; for (const h of [0.5, 0.95]) { const w = (b.rnd(h * 10) - 0.5) * 0.1, p: P3 = [c, h + w, d], q: P3 = [u - x + c, y2 - y + h - w, v - z + d]; b.use('wood', 0x8a765e).tone(0.85 + b.rnd(h * 20) * 0.3).rod(p, q, 0.05, 0.04, 6, false); } }), x, y, z));
      solid((x + u) / 2, (z + v) / 2, 1.1, 0, 0.06, l / 2, yaw);
    }
  };
  const cow = (x: number, z: number, yaw: number, k: number, eating: boolean): void => {
    const c = [0x5a3420, 0x2a2522, 0x8a5a34, 0xd8cfc0][k & 3], P: Geo[] = [], ball = (rx: number, ry: number, rz: number, px: number, py: number, pz: number, hex: number) => P.push(tint(new THREE.SphereGeometry(1, 9, 7).scale(rx, ry, rz).translate(px, py, pz), hex));
    ball(0.40, 0.42, 0.85, 0, 1.0, 0, c); ball(0.33, 0.36, 0.42, 0, 1.08, 0.62, c); ball(0.38, 0.40, 0.42, 0, 1.03, -0.55, c);
    if (k % 3 === 0) ball(0.41, 0.24, 0.35, 0.02, 1.08, 0.05, 0xe5dfd2);
    const hy = eating ? 0.32 : 1.42, hz = eating ? 1.25 : 1.32;
    const neck = new THREE.CylinderGeometry(0.15, 0.24, 0.75, 7).rotateX(eating ? 2.25 : 0.85).translate(0, eating ? 0.78 : 1.26, 1.0);
    P.push(tint(neck, c));
    ball(0.14, 0.16, 0.30, 0, hy, hz + 0.05, c); ball(0.11, 0.10, 0.10, 0, hy - 0.06, hz + 0.31, 0xc9a08c);
    for (const e of [-1, 1]) {
      P.push(tint(new THREE.ConeGeometry(0.03, 0.24, 5).rotateZ(-e * 0.8).translate(e * 0.18, hy + 0.2, hz - 0.12), 0xd9cfb4), tint(new THREE.SphereGeometry(0.1, 5, 4).scale(1.3, 0.5, 0.7).translate(e * 0.22, hy + 0.08, hz - 0.12), c));
      for (const lz of [-0.62, 0.55]) P.push(tint(new THREE.CylinderGeometry(0.095, 0.065, 0.85, 6).translate(e * 0.24, 0.42, lz), c));
    }
    P.push(tint(new THREE.CylinderGeometry(0.02, 0.035, 0.8, 5).rotateX(0.12).translate(0, 0.95, -0.98), c));
    const y = top(x, z);
    herd.push(...P.map((g) => g.rotateY(yaw).translate(x, y - 0.03, z)));
    solid(x, z, 1.5, 0.55);
  };

  // --- camp -----------------------------------------------------------------------------------------------------------------
  const cx = 72, cz = 2, at = (a: number, r: number): [number, number] => [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
  [[0.15, 0x5c6444], [0.8, 0x9c5a28], [-0.55, 0x94835f]].forEach(([a, hex], i) => {
    const [x, z] = at(a, 16), y = top(x, z);
    built.push(placed(make(i + 3, (b) => (i & 1 ? domeTent(b, hex, { r: 1.6, h: 1.55 }) : ridgeTent(b, hex))), x, y, z, Math.atan2(cx - x, cz - z)));
    solid(x, z, 1.6, 1.4);
  });
  // A roof against the rain with a table, and a fire beside it
  { const [x, z] = at(-1.5, 15), y = top(x, z);
    for (const [u, v] of [[-2.4, -1.7], [2.4, -1.7], [2.4, 1.7], [-2.4, 1.7]]) { solid(x + u, z + v, 2.6, 0.11); }
    built.push(placed(make(5, shelter), x, y, z));
    solid(x, z, 0.9, 0, 1.5, 1.0); }
  const fy = top(cx, cz);
  built.push(placed(make(7, (b) => campfire(b, [0.5, 1.8, 3.3, 4.7], true, 0x85807a, 3.4)), cx, fy, cz));
  for (const a of [0.5, 1.8, 3.3, 4.7]) { const [x, z] = at(a, 3.4); solid(x, z, 0.5, 0.5); }
  for (const [i, hex] of [0xc8261d, 0xf2f2ee, 0x12536b].entries()) {
    const [x, z] = at(2.5 + i * 0.16, 18), y = top(x, z);
    built.push(placed(make(i + 40, (b) => flag(b, hex, 6.4, 1.7, 1.05)), x, y, z, 0.4 + i * 0.2));
    solid(x, z, 6, 0.08);
  }
  { const [x, z] = at(-0.95, 34); house(x, z, 0.5, 6.5, 5.4, 0x7f3a2e); }

  // --- highland pasture -------------------------------------------------------------------------------------------------------
  const m = t.sections[18], L = m.to - m.from, roofs = [0x8b3d30, 0x6f7a7d, 0x3f6a58, 0x9a9c98];
  const spots: Array<[number, number, number]> = [[0.10, 1, 17], [0.17, 1, 30], [0.20, -1, 16], [0.28, 1, 19], [0.33, -1, 27], [0.40, -1, 15], [0.46, 1, 24], [0.55, -1, 20], [0.62, 1, 17]];
  spots.forEach(([f, side, off], i) => {
    const p = t.pointAt(m.from + L * f, side * off);
    if (t.clear(p.x, p.z, 7)) house(p.x, p.z, p.heading + (side > 0 ? Math.PI / 2 : -Math.PI / 2) + Math.PI + (hash(i, 101) - 0.5) * 0.5, 5.6 + hash(i, 102) * 2, 5 + hash(i, 103) * 1.6, roofs[i & 3]);
  });
  for (const [f0, f1, side, o0, o1] of [[0.02, 0.30, -1, 7, 7.5], [0.44, 0.66, 1, 8, 7], [0.70, 0.93, -1, 7, 8], [0.72, 0.9, 1, 7.5, 7]]) {
    const n = 14;
    for (let i = 0; i < n; i++) { const a = m.from + L * (f0 + ((f1 - f0) * i) / n), b = m.from + L * (f0 + ((f1 - f0) * (i + 1)) / n), p = t.pointAt(a, side * (o0 + ((o1 - o0) * i) / n)), q = t.pointAt(b, side * (o0 + ((o1 - o0) * (i + 1)) / n)); fence(p.x, p.z, q.x, q.z); }
  }
  for (let i = 0; i < 17; i++) {
    const p = t.pointAt(m.from + L * (0.05 + 0.9 * hash(i, 111)), (hash(i, 112) < 0.5 ? -1 : 1) * (11 + hash(i, 113) * 30));
    if (t.clear(p.x, p.z, 7) && !t.obstacles.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 6)) cow(p.x, p.z, hash(i, 114) * 6.28, i, hash(i, 115) < 0.6);
  }
  // Hut of the tea growers and one lone house under the forest
  for (const [k, f, side, off] of [[24, 0.55, 1, 15], [25, 0.4, -1, 16], [12, 0.5, 1, 17], [2, 0.12, -1, 17]]) {
    const q = t.sections[k], p = t.pointAt(q.from + (q.to - q.from) * f, side * off);
    if (t.clear(p.x, p.z, 7)) house(p.x, p.z, p.heading + (side > 0 ? -Math.PI / 2 : Math.PI / 2), 6, 5, roofs[k & 3]);
  }
  add(herd, paint, 'ValleyHerd');
  stand(built, 'ValleyWorks');
}
