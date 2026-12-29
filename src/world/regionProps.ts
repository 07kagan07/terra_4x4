import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Obstacle } from '../physics/tireContactTypes';
import { weatherSurface } from '../render/atmosphere';
import { nomadTent, palm } from './canyonProps';
import type { CargoId } from '../game/cargo';
import { SPAN, WORK_AT, type Built, type Look, type Place, type RegionLook, type RegionNet, type Role, POST_AT } from './regionNet';
import { Nearby, rock } from './riverProps';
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
const box = (w: number, h: number, l: number, x: number, y: number, z: number, hex: number): Geo => tint(new THREE.BoxGeometry(w, h, l).translate(x, y + h / 2, z), hex);
const rod = (r: number, len: number, hex: number, seg = 8): Geo => tint(new THREE.CylinderGeometry(r, r, len, seg), hex);
/** Broken rock without moss */
const rubble1 = (seed: number, r: number, k: [number, number, number]): Geo => { const g = rock(seed, r > 0.6 ? 2 : 1, 0).scale(r * 1.1, r, r), q = g.index ? g.toNonIndexed() : g, c = q.attributes.color; for (let i = 0; i < c.count * 3; i++) c.array[i] *= k[i % 3]; return q; };
const WOOD = [0x6a523c, 0x7a6046, 0x5b4533];

export function dressRegion(t: TrailCourse<any>, net: RegionNet, group: THREE.Group, top: Top, water: THREE.Material): RegionLook {
  const S0 = net.def.style, pools = (t as unknown as { pools?: Pool[] }).pools ?? [], stone = (seed: number, r: number): Geo => rubble1(seed, r, S0.stone);
  const geos: Geo[] = [], textures: THREE.Texture[] = [];
  const paint = weatherSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
  const cloth = weatherSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }));
  const mats: THREE.Material[] = [paint, cloth];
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
  const wood: Geo[] = [], cloths: Geo[] = [];
  /** `size` = radius kept free, `hit` = half width and half length of the thing itself */
  const put = (p: Place, a: number, dist: number, size: number, parts: Geo[], hit: [number, number, number] | null, into = wood): { x: number; z: number; y: number; yaw: number } | null => {
    const s = spot(p, a, dist, size);
    if (!s) { for (const g of parts) g.dispose(); return null; }
    const y = Math.min(top(s.x, s.z), top(s.x + Math.sin(s.yaw) * size * 0.6, s.z + Math.cos(s.yaw) * size * 0.6));
    for (const g of parts) into.push(g.rotateY(s.yaw).translate(s.x, y, s.z));
    if (hit) solid(s.x, s.z, y, hit[2], hit[0] === hit[1] && hit[0] < 1.6 ? hit[0] : 0, hit[0], hit[1], s.yaw);
    return { ...s, y };
  };

  const stack = (rows: number, wide: number, len: number): Geo[] => {
    const o: Geo[] = [];
    for (let r = 0; r < rows; r++) for (let i = 0; i < wide - r; i++) o.push(tint(new THREE.CylinderGeometry(0.26, 0.28, len, 9).rotateX(Math.PI / 2).translate((i - (wide - r - 1) / 2) * 0.55, 0.27 + r * 0.46, ((i + r) % 3) * 0.12), WOOD[(i + r) % 3]));
    return o;
  };
  const clayHut = (w: number, l: number, h: number, wall: number): Geo[] => {
    const o = [box(w, h + 1, l, 0, -0.7, 0, wall), box(w + 0.1, 0.18, l + 0.1, 0, h + 0.1, 0, 0x7a4a30), box(1, 2, 0.08, 0, 0.32, l / 2 + 0.02, 0x4a3423)];
    // A low wall around the flat roof, beams sticking out below it
    for (const e of [-1, 1]) o.push(box(0.28, 0.5, l + 0.1, e * (w / 2 - 0.09), h + 0.25, 0, wall), box(w + 0.1, 0.5, 0.28, 0, h + 0.25, e * (l / 2 - 0.09), wall), box(0.7, 0.8, 0.06, e * w * 0.32, 1.3, l / 2 + 0.02, 0x2f5f78), box(0.06, 0.7, 0.8, e * (w / 2 + 0.01), 1.4, 0, 0x2a2a2a));
    for (let i = 0; i < 6; i++) o.push(tint(new THREE.CylinderGeometry(0.07, 0.07, 0.6, 6).rotateX(Math.PI / 2).translate((i / 5 - 0.5) * (w - 0.8), h - 0.12, l / 2 + 0.2), 0x6a4a30));
    if (w > 5.6) o.push(box(w * 0.5, 2.2, l * 0.5, -w * 0.2, h + 0.2, -l * 0.2, wall), box(w * 0.5 + 0.1, 0.16, l * 0.5 + 0.1, -w * 0.2, h + 2.4, -l * 0.2, 0x7a4a30));
    return o;
  };
  const hut = (w: number, l: number, h: number, wall: number, roof: number): Geo[] => {
    if (S0.clay) return clayHut(w, l, h, wall);
    const s = new THREE.Shape([new THREE.Vector2(-w / 2 - 0.45, 0), new THREE.Vector2(0, w * 0.42), new THREE.Vector2(w / 2 + 0.45, 0)]), gable = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(0, w * 0.37), new THREE.Vector2(w / 2, 0)]);
    const o = [box(w + 0.3, 1.2, l + 0.3, 0, -0.75, 0, 0x7c7a74), box(w, h, l, 0, 0.4, 0, wall), tint(new THREE.ExtrudeGeometry(s, { depth: l + 1, bevelEnabled: false }).translate(0, h + 0.38, -l / 2 - 0.5), roof), tint(new THREE.ExtrudeGeometry(gable, { depth: 0.06, bevelEnabled: false }).translate(0, h + 0.4, l / 2 + 0.48), wall)];
    o.push(box(1, 2, 0.08, 0, 0.42, l / 2 + 0.02, 0x4a3423));
    for (const e of [-1, 1]) { if (w > 4) o.push(box(0.9, 0.9, 0.06, e * w * 0.32, 1.35, l / 2 + 0.02, 0x2a3640), box(1.1, 0.08, 0.1, e * w * 0.32, 1.28, l / 2 + 0.05, 0xe8e2d2)); o.push(box(0.06, 0.9, 1, e * (w / 2 + 0.01), 1.35, 0, 0x2a3640)); }
    o.push(box(0.55, 1.5, 0.55, w * 0.22, h + 0.9, -l * 0.2, 0x8a5a48));
    if (S0.snow) { const a = Math.atan2(w * 0.42, w / 2 + 0.45), k = Math.hypot(w * 0.42, w / 2 + 0.45); for (const e of [-1, 1]) o.push(tint(new THREE.BoxGeometry(k, 0.24, l + 0.9).rotateZ(-e * a).translate(e * (w / 4 + 0.24), h + 0.48 + w * 0.21, 0), 0xe8eef4)); o.push(box(0.65, 0.16, 0.65, w * 0.22, h + 2.4, -l * 0.2, 0xe8eef4)); }
    return o;
  };
  const drum = (x: number, z: number, y: number, hex: number): Geo[] => [tint(new THREE.CylinderGeometry(0.29, 0.29, 0.88, 14).translate(x, y + 0.44, z), hex), tint(new THREE.CylinderGeometry(0.3, 0.3, 0.03, 14).translate(x, y + 0.6, z), 0x20262b)];

  // --- places --------------------------------------------------------------------------------------------------------------------
  const full: Geo[] = [];
  let lampAt: THREE.Vector3 | null = null;
  const LOOKS: Record<Look, (p: Place) => void> = {
  kamp: (p) => {
    [[0.55, 0x3f6b57], [0.9, 0xb5672a], [2.35, 0x3a5876], [3.75, 0x7c7a3c]].forEach(([a, hex]) => {
      const s = new THREE.Shape([new THREE.Vector2(-1.5, 0), new THREE.Vector2(0, 1.75), new THREE.Vector2(1.5, 0)]);
      put(p, a, 27, 2.6, [tint(new THREE.ExtrudeGeometry(s, { depth: 3.2, bevelEnabled: false }).translate(0, 0, -1.6), hex)], [1.4, 1.4, 1.6], cloths);
    });
    const fire: Geo[] = [];
    for (let i = 0; i < 11; i++) fire.push(tint(new THREE.IcosahedronGeometry(0.2, 0).translate(Math.cos(i * 0.571) * 0.85, 0.06, Math.sin(i * 0.571) * 0.85), 0x77736b));
    for (let i = 0; i < 6; i++) fire.push(tint(new THREE.CylinderGeometry(0.06, 0.07, 1.1, 6).rotateX(0.9).rotateY(i * 1.05).translate(0, 0.3, 0), 0x3a2a1f));
    for (const a of [0.5, 1.8, 3.3, 4.7]) fire.push(tint(new THREE.CylinderGeometry(0.24, 0.26, 2.2, 8).rotateZ(Math.PI / 2).rotateY(-a + Math.PI / 2).translate(Math.cos(a) * 3, 0.2, Math.sin(a) * 3), WOOD[0]));
    put(p, 0.75, 17, 4.2, fire, [1, 1, 0.7]);
    put(p, 2.1, 30, 5, hut(5.4, 7, 2.6, 0x7a6046, 0x3d4a3f), [2.7, 3.5, 4]);
    // Workshop: open front, bench, tyres
    const shop: Geo[] = [box(8, 0.2, 6, 0, 3.4, 0, 0x5a6468), box(8, 3.4, 0.15, 0, 0, -2.9, 0x74818a), box(5, 0.12, 0.9, 0, 0.9, -2.2, 0x6a523c), box(0.1, 0.9, 0.8, -2.3, 0, -2.2, 0x33383c), box(0.1, 0.9, 0.8, 2.3, 0, -2.2, 0x33383c)];
    for (const x of [-3.9, 3.9]) { shop.push(box(0.15, 3.4, 5.8, x, 0, 0, 0x74818a)); }
    for (let i = 0; i < 4; i++) shop.push(tint(new THREE.TorusGeometry(0.3, 0.13, 8, 16).rotateX(Math.PI / 2).translate(3, 0.13 + i * 0.25, 1.2), 0x17191a));
    put(p, 3.5, 32, 6, shop, null);
    { const o = taken[taken.length - 1], yaw = Math.atan2(p.x - o[0], p.z - o[1]), y = top(o[0], o[1]); for (const e of [-1, 1]) solid(o[0] + Math.cos(yaw) * 3.9 * e, o[1] - Math.sin(yaw) * 3.9 * e, y, 3.4, 0, 0.1, 2.9, yaw); solid(o[0] - Math.sin(yaw) * 2.9, o[1] - Math.cos(yaw) * 2.9, y, 3.4, 0, 4, 0.1, yaw); }
    put(p, 5.2, 31, 3, stack(3, 5, 5), [1.5, 2.6, 1.6]);
    for (let i = 0; i < 3; i++) put(p, 1.55 + i * 0.09, 37, 0.8, [rod(0.045, 6.5, 0xb9bfc2).translate(0, 3.2, 0), tint(new THREE.PlaneGeometry(1.7, 1.05, 4, 1).translate(0.87, 5.8, 0), [0xc8261d, 0xf2f2ee, 0x1f5a38][i])], [0.08, 0.08, 6], cloths);
  },
  /** Timber camp */
  kereste: (p) => {
    for (const [a, r, w] of [[0.4, 4, 7], [1.3, 3, 5], [2.4, 4, 6], [3.4, 3, 6]]) put(p, a, 22, 3.6, stack(r, w, 6.5), [w * 0.28, 3.3, r * 0.46]);
    put(p, 5.1, 24, 4.6, hut(4.6, 6, 2.5, 0x6b573f, 0x4b4038), [2.3, 3, 4]);
    const mill: Geo[] = [box(7, 0.18, 4.4, 0, 3, 0, 0x7a4a36), box(5.6, 0.7, 0.8, 0, 0.3, 0, 0x4a5358), tint(new THREE.CylinderGeometry(0.62, 0.62, 0.03, 24).rotateX(Math.PI / 2).translate(0.4, 1.15, 0), 0xc2c8cc)];
    for (const x of [-3.2, 3.2]) for (const z of [-1.9, 1.9]) mill.push(box(0.2, 3, 0.2, x, 0, z, 0x5b4533));
    put(p, 4.3, 23, 4.4, mill, [2.9, 0.7, 1.4]);
  },
  /** Fuel depot */
  depo: (p) => {
    for (const a of [0.2, 0.75]) {
      const tank: Geo[] = [tint(new THREE.CylinderGeometry(1.35, 1.35, 6, 22).rotateX(Math.PI / 2).translate(0, 2.2, 0), 0xd8d6cc), tint(new THREE.CylinderGeometry(1.37, 1.37, 0.5, 22).rotateX(Math.PI / 2).translate(0, 2.2, 0), 0xc8261d)];
      for (const z of [-2, 2]) tank.push(box(2.4, 1.1, 0.4, 0, 0, z, 0x7c7a74));
      put(p, a, 23, 4, tank, [1.4, 3, 3.6]);
    }
    put(p, 2.0, 22, 4.2, hut(4, 4.6, 2.5, 0x8d9aa0, 0x7a2f26), [2, 2.3, 4]);
    put(p, 1.35, 15, 1.4, [box(1.6, 0.18, 1, 0, 0, 0, 0x7c7a74), box(0.7, 1.7, 0.5, 0, 0.18, 0, 0xc8261d), box(0.5, 0.35, 0.03, 0, 1.3, 0.26, 0xe8ecef), box(0.16, 3.4, 0.16, -1.6, 0, 0, 0xb9bfc2), box(0.16, 3.4, 0.16, 1.6, 0, 0, 0xb9bfc2), box(5.4, 0.35, 3.6, 0, 3.4, 0, 0xe9e6dc), box(5.44, 0.14, 3.64, 0, 3.5, 0, 0xc8261d)], [1.7, 0.5, 3.4]);
    put(p, 2.75, 20, 1.6, [...drum(-0.4, 0, 0, 0x6d7276), ...drum(0.3, 0.25, 0, 0x23568c), tint(new THREE.CylinderGeometry(0.29, 0.29, 0.88, 14).rotateZ(Math.PI / 2).rotateY(0.6).translate(0.1, 0.29, 1), 0x6d7276)], [0.7, 0.7, 0.9]);
  },
  /** Village */
  koy: (p) => {
    const W = S0.walls, R = S0.roofs;
    for (let i = 0; i < 8; i++) { const w = 5 + hash(i, 4) * 2, l = 6 + hash(i, 5) * 2.4, h = 2.7 + (i % 3 === 0 ? 2.3 : 0); put(p, i * 0.79 + 0.25, i & 1 ? 32 : 26, 5.4, hut(w, l, h, W[i & 3], R[i % 3]), [w / 2, l / 2, h + 2]); }
    put(p, 2.2, 15, 1.8, [tint(new THREE.CylinderGeometry(0.9, 1, 0.9, 16).translate(0, 0.45, 0), 0x8d8a82), box(0.14, 2.2, 0.14, -0.9, 0, 0, 0x5b4533), box(0.14, 2.2, 0.14, 0.9, 0, 0, 0x5b4533), box(2.4, 0.12, 1.3, 0, 2.2, 0, 0x6a3a2c)], [1, 1, 2.2]);
    for (let i = 0; i < 3; i++) put(p, 4.2 + i * 0.35, 20, 1.6, [tint(new THREE.ConeGeometry(1.3, 2.3, 12).translate(0, 1.15, 0), 0xc7a04b)], [1.1, 1.1, 2]);
  },
  /** Quarry */
  ocak: (p) => {
    for (const [a, r] of [[0.2, 3.4], [0.65, 4.4], [1.2, 3]]) put(p, a, 26, r + 0.4, [tint(new THREE.ConeGeometry(r, r * 0.62, 18, 3).translate(0, r * 0.3 - 0.1, 0), (S0.stone[0] > S0.stone[2] * 1.4 ? 0xa8603e : 0x9a958a))], [r * 0.7, r * 0.7, r * 0.4]);
    for (let i = 0; i < 9; i++) { const r = 0.7 + hash(i, 7) * 1.1; put(p, i * 0.7, 29 + hash(i, 8) * 3, r, [stone(i + 20, r).rotateY(i).translate(0, r * 0.25, 0)], [Math.min(1.5, r * 0.9), Math.min(1.5, r * 0.9), r]); }
    // Excavator
    const Y = 0xd8a21c, dig: Geo[] = [box(0.55, 0.8, 3.6, -1.1, 0, 0, 0x202326), box(0.55, 0.8, 3.6, 1.1, 0, 0, 0x202326), box(2.6, 1.1, 2.9, 0, 0.85, -0.3, Y), box(1, 1.4, 1.3, -0.7, 1.9, 0.5, 0x2a3640), box(1.06, 0.08, 1.36, -0.7, 3.3, 0.5, Y), tint(new THREE.BoxGeometry(0.4, 0.5, 3.6).rotateX(-0.75).translate(0.45, 2.9, 2.2), Y), tint(new THREE.BoxGeometry(0.32, 0.4, 2.9).rotateX(0.95).translate(0.45, 2.7, 4.2), Y), box(0.9, 0.8, 0.8, 0.45, 0.8, 5.1, 0x3a3e42)];
    put(p, 2.6, 23, 4.6, dig, [1.5, 2.2, 3]);
    put(p, 4.6, 26, 4.6, hut(4.4, 5.4, 2.5, 0x8d9aa0, 0x4a5358), [2.2, 2.7, 4]);
  },
  /** Radio mast */
  kule: (p) => {
    const H = 34, m: Geo[] = [], leg = (y: number) => 1.5 - (y / H) * 1.15;
    for (let k = 0; k < 17; k++) {
      const y0 = k * 2, y1 = y0 + 2, a = leg(y0), b = leg(y1);
      for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const bar = (x0: number, z0: number, ya: number, x1: number, z1: number, yb: number, r: number): void => { const d = new THREE.Vector3(x1 - x0, yb - ya, z1 - z0), l = d.length(), g = new THREE.CylinderGeometry(r, r, l, 5); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); m.push(tint(g.translate((x0 + x1) / 2, (ya + yb) / 2, (z0 + z1) / 2), ((y0 / 6) | 0) & 1 ? 0xf2f2ee : 0xc8261d)); };
        const [i2, j2] = i === j ? [-i, j] : [i, -j];
        bar(i * a, j * a, y0, i * b, j * b, y1, 0.06);
        bar(i * a, j * a, y0, i2 * b, j2 * b, y1, 0.03);
      }
    }
    m.push(tint(new THREE.SphereGeometry(0.9, 16, 8, 0, 6.3, 0, 1.1).rotateX(1.4).translate(0, 24, 0.9), 0xe8ecef), tint(new THREE.SphereGeometry(0.7, 16, 8, 0, 6.3, 0, 1.1).rotateX(1.5).rotateY(2.2).translate(0.5, 28, 0), 0xe8ecef));
    const s = put(p, 0.9, 17, 3, m, [1.7, 1.7, 34]);
    if (s) lampAt = new THREE.Vector3(s.x, s.y + H + 0.3, s.z);
    put(p, 1.7, 19, 4, hut(3.6, 4.4, 2.4, 0x8d9aa0, 0x4a5358), [1.8, 2.2, 4]);
  },
  /** Oasis: water, palms, tents of goat hair */
  vaha: (p) => {
    // Bronze green water in a ring of stones; it is part of the picture only
    const s = spot(p, 0.6, 16, 7);
    if (s) {
      const y = top(s.x, s.z);
      wood.push(tint(new THREE.CylinderGeometry(5.2, 5.2, 0.12, 30).translate(s.x, y + 0.06, s.z), 0x2f6a62));
      for (let i = 0; i < 26; i++) wood.push(stone(i + 60, 0.4 + hash(i, 3) * 0.25).translate(s.x + Math.cos(i * 0.2417) * 5.3, y + 0.05, s.z + Math.sin(i * 0.2417) * 5.3));
      solid(s.x, s.z, y, 0.6, 5.3);
    }
    for (let i = 0; i < 15; i++) {
      const a = hash(i, 11) * 6.28, d = 13 + hash(i, 12) * 22, o = spot(p, a, d, 0.9);
      if (!o) continue;
      const g = palm(i + 40, 5 + hash(i, 13) * 4), y = top(o.x, o.z) - 0.15;
      wood.push(g.trunk.translate(o.x, y, o.z));
      cloths.push(g.leaves.translate(o.x, y, o.z));
      solid(o.x, o.z, y, 5, 0.2);
    }
    for (const [a, w] of [[2.2, 6], [3.1, 5], [4.0, 5.5]]) put(p, a, 25, 4.4, nomadTent(w).map((g) => (g.index ? g.toNonIndexed() : g)), [w * 0.6, 2.1, 2], cloths);
    put(p, 5.0, 30, 5.2, hut(6, 7, 3, S0.walls[0], S0.roofs[0]), [3, 3.5, 5]);
    put(p, 5.7, 31, 4.6, hut(4.6, 5.4, 2.8, S0.walls[1], S0.roofs[1]), [2.3, 2.7, 4]);
  },
  /** Fishing village on the shore: small bright huts, boats on trestles, racks for fish */
  balikci: (p) => {
    [0xa83a2c, 0x2f6a86, 0xc79a34, 0x3f7a52, 0xa83a2c, 0x5a6d78].forEach((hex, i) => put(p, i * 0.95 + 0.2, i & 1 ? 27 : 22, 4.4, hut(4.2 + hash(i, 6), 5.4, 2.6, hex, S0.roofs[i % S0.roofs.length]), [2.3, 2.7, 4]));
    for (const a of [0.7, 2.5]) {
      const hull = new THREE.CylinderGeometry(0.95, 0.45, 5, 9, 6), P = hull.attributes.position;
      for (let i = 0; i < P.count; i++) { const e = Math.abs(P.getY(i)) / 2.5; P.setX(i, P.getX(i) * (1 - 0.75 * e ** 2.4)); }
      hull.computeVertexNormals();
      put(p, a, 15, 2.8, [tint(hull.rotateX(Math.PI / 2).scale(1, 0.75, 1).translate(0, 1.15, 0), a < 1 ? 0x3a6f94 : 0xe6e0d0), box(1.9, 0.09, 5, 0, 1.55, 0, 0x7a6046), box(1.6, 0.5, 0.2, 0, 0, -1.4, 0x5b4533), box(1.6, 0.5, 0.2, 0, 0, 1.4, 0x5b4533)], [0.9, 2.4, 1.7]);
    }
    const rack: Geo[] = [];
    for (const z of [-2.2, 0, 2.2]) for (const x of [-0.9, 0.9]) rack.push(tint(new THREE.CylinderGeometry(0.06, 0.07, 2.4, 6).translate(x, 1.1, z), WOOD[0]));
    for (const x of [-0.9, 0, 0.9]) { rack.push(box(0.07, 0.07, 4.8, x, 2.2, 0, WOOD[1])); for (let i = 0; i < 13; i++) rack.push(box(0.05, 0.42, 0.13, x, 1.75, -2.2 + i * 0.36, i & 1 ? 0xb9a58c : 0x9d8b76)); }
    put(p, 3.9, 17, 2.8, rack, [1.1, 2.5, 2.2]);
  },
  /** Research station: orange containers, a white dome and a dish */
  istasyon: (p) => {
    const can = (hex: number): Geo[] => { const o = [box(2.6, 2.6, 6.2, 0, 0.5, 0, hex), box(2.66, 0.18, 6.26, 0, 3.05, 0, S0.snow ? 0xe8eef4 : 0x4a5358), box(0.95, 2, 0.06, 0.5, 0.6, 3.12, 0xe6e0d0), box(0.06, 0.7, 1.4, 1.32, 1.6, -0.8, 0x22303a), box(0.06, 0.7, 1.4, -1.32, 1.6, 0.8, 0x22303a)]; for (const x of [-1, 1]) for (const z of [-2.6, 0, 2.6]) o.push(box(0.2, 0.6, 0.2, x, 0, z, 0x33383c)); return o; };
    [0xc8541c, 0xb9bfc2, 0xc8541c, 0x2f5f86].forEach((hex, i) => put(p, [0.3, 1.1, 3.3, 4.2][i], 23, 4, can(hex), [1.4, 3.2, 3.2]));
    put(p, 2.1, 24, 5, [tint(new THREE.SphereGeometry(4, 22, 10, 0, 6.3, 0, 1.62).translate(0, 0.2, 0), 0xe6eaec), tint(new THREE.TorusGeometry(4.02, 0.09, 6, 40).rotateX(Math.PI / 2).translate(0, 0.9, 0), 0xc8541c), box(1.4, 2.1, 1.2, 0, 0, 3.7, 0xc8541c)], [3.4, 3.4, 4]);
    put(p, 5.3, 19, 2.6, [tint(new THREE.CylinderGeometry(0.2, 0.3, 3, 10).translate(0, 1.5, 0), 0x8d969d), tint(new THREE.SphereGeometry(2.1, 20, 8, 0, 6.3, 0, 0.95).rotateX(-0.9 + Math.PI).translate(0, 4.6, 0.6), 0xdfe4e6), tint(new THREE.CylinderGeometry(0.05, 0.05, 1.9, 6).rotateX(0.65).translate(0, 4.4, 1.2), 0x33383c)], [0.5, 0.5, 3]);
  },
  /** Huts of boards on a pasture, haystacks and a fence */
  yayla: (p) => {
    for (let i = 0; i < 6; i++) put(p, i * 1.02 + 0.3, i & 1 ? 29 : 23, 5, hut(5 + hash(i, 14) * 1.4, 6 + hash(i, 15), 2.5, [0x64492f, 0x5a4330, 0x74583c][i % 3], S0.roofs[i % S0.roofs.length]), [2.9, 3.4, 4]);
    for (let i = 0; i < 4; i++) put(p, 2.9 + i * 0.3, 17, 1.6, [tint(new THREE.ConeGeometry(1.3, 2.4, 12).translate(0, 1.2, 0), 0xb59a4a), tint(new THREE.CylinderGeometry(0.05, 0.05, 3, 5).translate(0, 1.5, 0), 0x5b4533)], [1.1, 1.1, 2]);
    for (let i = 0; i < 5; i++) { const o: Geo[] = []; for (const z of [-2, 0, 2]) o.push(box(0.12, 1.25, 0.12, 0, -0.1, z, 0x6b573f)); for (const h of [0.45, 0.85]) o.push(box(0.06, 0.1, 4.2, 0.07, h, 0, 0x7d6950)); put(p, 5.2 + i * 0.13, 34, 1.9, o.map((g) => g.rotateY(Math.PI / 2)), [2.1, 0.12, 1.2]); }
  }
  ,
  /** The town where all roads meet: a hall, a workshop, a market and houses all around */
  merkez: (p) => {
    const W = S0.walls, R = S0.roofs;
    put(p, 0.8, 44, 8, [box(16, 5, 9, 0, 0, 0, 0xe4ddca), box(17, 0.5, 10, 0, 5, 0, 0x8c3b2a), box(6, 1.6, 6, 0, 5.4, 0, 0xe4ddca), box(6.6, 0.4, 6.6, 0, 7, 0, 0x8c3b2a), box(2.4, 2.8, 0.1, 0, 0.1, 4.52, 0x4a3423), ...[-6, -3.6, 3.6, 6].map((x) => box(1.3, 1.6, 0.08, x, 1.6, 4.52, 0x2a3640))], [8, 4.5, 6]);
    const shop: Geo[] = [box(12, 0.25, 8, 0, 4, 0, 0x5a6468), box(12, 4, 0.15, 0, 0, -3.9, 0x74818a), box(6, 0.12, 0.9, 0, 0.9, -3.2, 0x6a523c), box(0.15, 4, 7.8, -5.9, 0, 0, 0x74818a), box(0.15, 4, 7.8, 5.9, 0, 0, 0x74818a)];
    for (let i = 0; i < 5; i++) shop.push(tint(new THREE.TorusGeometry(0.34, 0.14, 8, 16).rotateX(Math.PI / 2).translate(4.6, 0.14 + i * 0.27, 1.6), 0x17191a));
    put(p, 3.9, 46, 7.4, shop, [6, 4, 4]);
    put(p, 5.3, 30, 2.4, [box(1.6, 0.18, 1, 0, 0, 0, 0x7c7a74), box(0.7, 1.7, 0.5, 0, 0.18, 0, 0xc8261d), box(0.5, 0.35, 0.03, 0, 1.3, 0.26, 0xe8ecef), box(0.16, 3.4, 0.16, -1.6, 0, 0, 0xb9bfc2), box(0.16, 3.4, 0.16, 1.6, 0, 0, 0xb9bfc2), box(5.4, 0.35, 3.6, 0, 3.4, 0, 0xe9e6dc)], [1.7, 0.5, 3.4]);
    for (let i = 0; i < 7; i++) { const w = 5.4 + hash(i, 4) * 2, l = 6.4 + hash(i, 5) * 2.4, h = 2.8 + (i & 1 ? 2.3 : 0); put(p, i * 0.9 + 0.35, 58, 5.6, hut(w, l, h, W[i & 3], R[i % 3]), [w / 2, l / 2, h + 2]); }
    for (let i = 0; i < 4; i++) put(p, 2.0 + i * 0.13, 33, 1.3, [rod(0.05, 8, 0xb9bfc2).translate(0, 4, 0), tint(new THREE.PlaneGeometry(2, 1.25, 4, 1).translate(1.02, 7.2, 0), [0x9fc4dd, 0x2f6a43, 0x3f8f6a, 0xb5562c][i])], [0.08, 0.08, 7], cloths);
  },
  /** A pass on the border: a small hut and two flags */
  gecit: (p) => {
    put(p, 0.8, 25, 4, hut(3.8, 4.6, 2.5, 0x8a6a4a, 0x4b4038), [1.9, 2.3, 4]);
    put(p, 2.6, 24, 1.2, [rod(0.05, 7, 0xb9bfc2).translate(0, 3.4, 0), tint(new THREE.PlaneGeometry(1.8, 1.1, 4, 1).translate(0.92, 6.2, 0), 0xc8261d)], [0.08, 0.08, 6], cloths);
    put(p, 4.2, 24, 2.4, stack(2, 4, 3), [1.1, 1.6, 1]);
  }
  };
  for (const p of net.places) {
    if (p.ghost) continue;
    LOOKS[p.look](p);
    if (p.id !== net.projects.find((o) => o.id === 'depo')!.needs[0].to) continue;
    // Goods that stand there once the friends have filled the depot
    const s = spot(p, 3.4, 21, 3);
    if (s) for (let i = 0; i < 12; i++) full.push(...drum((i % 4) * 0.66 - 1, ((i / 4) | 0) * 0.66 - 0.6, 0, i % 5 ? 0x23568c : 0xb8472b).map((g) => g.rotateY(s.yaw).translate(s.x, top(s.x, s.z), s.z)));
  }
  // A stout post on either side of every mire: one pull of the winch gets a truck through
  for (const [i, m] of net.mires.entries()) for (const e of [-1, 1]) {
    const f = t.fix(m.x, m.z), p = net.pointAt(m.s + e * POST_AT, (e * (i & 1 ? 1 : -1)) * ((f?.hw ?? 1.8) + 1)), y = top(p.x, p.z);
    wood.push(tint(new THREE.CylinderGeometry(0.17, 0.2, 2, 9).translate(p.x, y + 0.55, p.z), 0x5b4630), tint(new THREE.CylinderGeometry(0.185, 0.185, 0.2, 9).translate(p.x, y + 1.3, p.z), 0xe8b21c));
    solid(p.x, p.z, y, 1.6, 0.2);
    t.winchAnchors.push({ id: `mire-${i}-${e}`, position: new THREE.Vector3(p.x, y + 0.75, p.z), kind: 'post' });
  }
  // What the deliveries let grow, one stage after the other. Every stage has its own spots from the beginning.
  const grown: Record<string, Array<{ m: THREE.Mesh; o: Obstacle[] }>> = {};
  if (net.def.part) for (const p of net.places) {
    if (p.ghost || p.look === 'gecit' || p.look === 'kamp' || p.look === 'kule') continue;
    const W = S0.walls, R = S0.roofs, live = 'koy vaha balikci yayla merkez'.includes(p.look), far = p.r - 9;
    const house = (i: number, big = 0): Geo[] => hut(5 + hash(i, 4) * 1.8 + big, 6 + hash(i, 5) * 2 + big, 2.7 + (i & 1 ? 2.2 : 0), W[i & 3], R[i % 3]);
    const shed = (hex: number): Geo[] => [box(9, 4, 6.4, 0, 0, 0, hex), box(9.6, 0.3, 7, 0, 4, 0, 0x4a5358), box(3.4, 3.2, 0.1, 0, 0, 3.22, 0x33383c), box(9.7, 0.5, 0.12, 0, 3.5, 3.52, 0xd8a21c)];
    const silo = (): Geo[] => [tint(new THREE.CylinderGeometry(2, 2, 7, 20).translate(0, 3.5, 0), 0xc9ced1), tint(new THREE.ConeGeometry(2.15, 1.2, 20).translate(0, 7.6, 0), 0x8d969d), box(0.5, 7, 0.12, 0, 0, 2.02, 0x6d7276)];
    const stall = (hex: number): Geo[] => [box(3, 0.9, 1.1, 0, 0, 0, 0x7a6046), box(3.4, 0.1, 2.2, 0, 2.3, 0.2, hex), ...[-1.5, 1.5].flatMap((x) => [box(0.1, 2.3, 0.1, x, 0, -0.7, 0x5b4533), box(0.1, 2.3, 0.1, x, 0, 1.1, 0x5b4533)]), ...[-1, -0.3, 0.4, 1.1].map((x, i) => box(0.5, 0.35, 0.6, x, 0.9, 0, [0xb8472b, 0xc7a04b, 0x4f7a3a, 0x8a6a44][i]))];
    const stages: Array<Array<[number, number, Geo[], [number, number, number] | null]>> = live ? [
      [[0.5, 5.4, house(3), [3, 3.6, 5]], [1.9, 5.4, house(6), [3, 3.6, 4]], [3.3, 1.8, stack(3, 4, 3), [1.2, 1.6, 1.4]]],
      [[2.7, 2.6, stall(0xb8472b), [1.6, 0.8, 2.4]], [3.0, 2.6, stall(0xd9a62e), [1.6, 0.8, 2.4]], [4.3, 5.4, house(5), [3, 3.6, 5]], [5.4, 5.4, house(8), [3, 3.6, 4]]],
      [[1.2, 7, house(1, 3.4), [4.4, 5, 6]], [5.9, 3, silo(), [1.6, 1.6, 7]]]
    ] : [
      [[0.6, 6, shed(0x74818a), [4.5, 3.2, 4]], [2.4, 2.4, stack(3, 5, 4), [1.4, 2, 1.4]]],
      [[3.5, 3, silo(), [1.6, 1.6, 7]], [4.4, 5.4, house(4), [3, 3.6, 4]]],
      [[1.6, 6, shed(0xa8603e), [4.5, 3.2, 4]], [5.3, 3, silo(), [1.6, 1.6, 7]], [5.8, 5.4, house(7), [3, 3.6, 5]]]
    ];
    if (p.look === 'merkez') stages.push([[2.2, 7, house(2, 3), [4.2, 4.8, 5]], [2.9, 7, house(9, 3), [4.2, 4.8, 6]], [4.9, 5.4, house(12), [3, 3.6, 4]]], [[0.2, 4, [box(3.4, 1.2, 3.4, 0, 0, 0, 0x9d988d), box(1.6, 7, 1.6, 0, 1.2, 0, 0xe4ddca), box(2, 0.4, 2, 0, 8.2, 0, 0x8c3b2a), tint(new THREE.SphereGeometry(0.8, 16, 10).translate(0, 9.3, 0), 0xd8a21c)], [1.7, 1.7, 9]]]);
    grown[p.id] = stages.map((list) => {
      const parts: Geo[] = [], n = all.length;
      for (const [a, size, g, hit] of list) if (!put(p, a, far, size, g.map((q) => (q.index ? q.toNonIndexed() : q)), hit, parts)) continue;
      const o = all.splice(n), m = mesh(parts.length ? parts : [box(0.1, 0.1, 0.1, p.x, -50, p.z, 0)], paint, 'Grown');
      m.visible = false;
      return { m, o };
    });
  }
  mesh(wood, paint, 'RegionPlaces');
  mesh(cloths, cloth, 'RegionCloth');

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
    const g = c.getContext('2d')!, pos: number[] = [], uv: number[] = [], nrm: number[] = [], posts: Geo[] = [];
    rows.forEach((r, i) => {
      g.fillStyle = i & 1 ? '#6b4f35' : '#73573b'; g.fillRect(0, i * H, 1024, H);
      g.fillStyle = ['', '#4ade80', '#facc15', '#fb923c', '#ef4444'][r.level]; g.beginPath(); g.arc(40, (i + 0.5) * H, 15, 0, 7); g.fill();
      g.fillStyle = '#f7f1e3'; g.font = '700 40px "Segoe UI", Arial, sans-serif'; g.textBaseline = 'middle'; g.fillText(r.text, 72, (i + 0.53) * H, 930);
      const y = top(r.x, r.z), cx = Math.cos(r.yaw), sz = -Math.sin(r.yaw), nx = Math.sin(r.yaw), nz = Math.cos(r.yaw), W = 1.35;
      posts.push(tint(new THREE.CylinderGeometry(0.07, 0.08, 2.4, 7).translate(r.x, y + 0.9, r.z), 0x5b4533), tint(new THREE.BoxGeometry(W * 2, 0.36, 0.05).rotateY(r.yaw).translate(r.x + nx * 0.09, y + 1.72, r.z + nz * 0.09), 0x5e462f));
      solid(r.x, r.z, y, 2, 0.09);
      const v = (e: number, h: number): number[] => [r.x + nx * 0.125 + cx * W * e, y + 1.72 + h * 0.17, r.z + nz * 0.125 + sz * W * e];
      for (const [e, h] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { pos.push(...v(e, h)); nrm.push(nx, 0, nz); uv.push((e + 1) / 2, 1 - (i + (1 - h) / 2) / rows.length); }
    });
    mesh(posts, paint, 'SignPosts');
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
  const B = net.bridge, along = (g: Geo): Geo => g.rotateY(B.heading).translate(B.x, B.y, B.z), bed = net.river.fix(B.x, B.z)!.level - 1.6 - B.y;
  const at = (u: number, v: number): [number, number] => [B.x + Math.sin(B.heading) * u + Math.cos(B.heading) * v, B.z + Math.cos(B.heading) * u - Math.sin(B.heading) * v];
  const abut: Geo[] = [], broken: Geo[] = [], whole: Geo[] = [], L = SPAN + 1.6;
  for (const e of [-1, 1]) {
    abut.push(along(box(5.4, 5.2, 1.6, 0, -5.24, e * (SPAN + 0.7), 0x8d8a82)));
    for (const v of [-1, 1]) { abut.push(along(box(0.5, 0.9, 1.6, v * 2.55, -0.05, e * (SPAN + 0.9), 0x9a968c))); const [x, z] = at(e * (SPAN + 0.9), v * 2.55); solid(x, z, B.y, 0.9, 0, 0.25, 0.8, B.heading); }
    // Splintered ends of the old deck
    for (let i = 0; i < 6; i++) broken.push(along(tint(new THREE.CylinderGeometry(0.15, 0.17, 2.2 + hash(i, 61 + e) * 2.6, 8).rotateX(Math.PI / 2 + 0.10 * e).translate(-1.7 + i * 0.68, -0.32, e * (SPAN - 1 - hash(i, 61 + e) * 1.3)), WOOD[i % 3])));
    // Barrier across the way
    for (const h of [0.45, 0.85]) for (let i = 0; i < 6; i++) broken.push(along(box(0.75, 0.2, 0.05, -1.9 + i * 0.75, h, e * (SPAN + 4.4), i & 1 ? 0xf2f2ee : 0xc8261d)));
    for (const v of [-2, 2]) broken.push(along(box(0.1, 1.15, 0.1, v, 0, e * (SPAN + 4.35), 0x33383c)));
    const [x, z] = at(e * (SPAN + 4.4), 0);
    barrier.push(solid(x, z, B.y, 1.1, 0, 2.2, 0.12, B.heading));
  }
  for (let i = 0; i < 9; i++) { const v = -3 + hash(i, 70) * 6, u = -7 + hash(i, 71) * 14; broken.push(along(tint(new THREE.CylinderGeometry(0.14, 0.16, 3 + hash(i, 72) * 3, 8).rotateZ(1.3 + hash(i, 73) * 0.5).rotateY(hash(i, 74) * 3).translate(v, bed + 1.6 + hash(i, 75) * 0.4, u), WOOD[i % 3]))); }
  for (let u = -L, i = 0; u < L; u += 0.3, i++) whole.push(along(tint(new THREE.BoxGeometry(4.5 + hash(i, 82) * 0.2, 0.1, 0.275).rotateY((hash(i, 83) - 0.5) * 0.03).translate(0, -0.05 + hash(i, 84) * 0.01, u), [0x8b7355, 0x7a6348, 0x967e5e][i % 3])));
  // Log beams on two stone piers at the edge of the water
  for (const v of [-1.7, -0.57, 0.57, 1.7]) whole.push(along(tint(new THREE.CylinderGeometry(0.21, 0.23, 2 * L, 9).rotateX(Math.PI / 2).translate(v, -0.33, 0), 0x6f5a43)));
  for (const u of [-5.6, 5.6]) {
    whole.push(along(box(4.3, -0.86 - bed, 0.9, 0, bed, u, 0x8f8b82)), along(box(4.7, 0.3, 1.25, 0, -0.86, u, 0x9d988d)), along(box(4.7, 0.9, 1.5, 0, bed, u, 0x85817a)));
    for (const v of [-1.7, 1.7]) for (const e of [-1, 1]) whole.push(along(tint(new THREE.CylinderGeometry(0.09, 0.1, 2.9, 7).rotateX(e * 0.95).translate(v, -1.35, u + e * 1.45), 0x5f4c38)));
  }
  for (const v of [-1, 1]) {
    for (const h of [0.55, 1.0]) whole.push(along(tint(new THREE.CylinderGeometry(0.06, 0.06, 2 * L, 7).rotateX(Math.PI / 2).translate(v * 2.32, h, 0), 0x6a523c)));
    for (let u = -L + 0.4; u < L; u += 2.35) whole.push(along(box(0.13, 1.1, 0.13, v * 2.32, 0, u, 0x5b4533)));
    const [x, z] = at(0, v * 2.36);
    rails.push({ x, z, yMin: B.y - 0.3, yMax: B.y + 1.1, radius: 0, hx: 0.1, hz: SPAN + 0.6, cos: Math.cos(B.heading), sin: Math.sin(B.heading) });
  }
  mesh(abut, paint, 'BridgeEnds');
  const oldBridge = mesh(broken, paint, 'BridgeBroken'), newBridge = mesh(whole, paint, 'BridgeWhole');

  // --- the landslide -------------------------------------------------------------------------------------------------------------
  const S = net.slide, rubble: Geo[] = [];
  for (let i = 0; i < 17; i++) {
    const u = (hash(i, 90) - 0.5) * 13, v = (i / 16 - 0.5) * 30 + (hash(i, 91) - 0.5) * 2, r = 0.7 + hash(i, 92) ** 2 * 1.5, x = S.x + Math.sin(S.heading) * u + Math.cos(S.heading) * v, z = S.z + Math.cos(S.heading) * u - Math.sin(S.heading) * v, y = top(x, z);
    rubble.push(stone(i, r).rotateY(i * 1.7).translate(x, y + r * 0.2, z));
    boulders.push(solid(x, z, y, r * 0.9, r * 0.85));
  }
  for (let i = 0; i < 40; i++) { const u = (hash(i, 97) - 0.5) * 22, v = (hash(i, 98) - 0.5) * 40, r = 0.12 + hash(i, 99) * 0.3, x = S.x + Math.sin(S.heading) * u + Math.cos(S.heading) * v, z = S.z + Math.cos(S.heading) * u - Math.sin(S.heading) * v; rubble.push(stone(i, r).translate(x, top(x, z) + r * 0.2, z)); }
  for (let i = 0; i < 6; i++) { const u = (hash(i, 95) - 0.5) * 12, v = (hash(i, 96) - 0.5) * 24, x = S.x + Math.sin(S.heading) * u + Math.cos(S.heading) * v, z = S.z + Math.cos(S.heading) * u - Math.sin(S.heading) * v; rubble.push(tint(new THREE.CylinderGeometry(0.12, 0.2, 6, 8).rotateZ(1.35).rotateY(i * 1.1).translate(x, top(x, z) + 0.5, z), WOOD[i % 3])); }
  const slide = mesh(rubble, paint, 'Landslide');

  // --- what has been brought so far, and the lights of the depot and the mast ------------------------------------------------------
  const piles: Array<{ slot: string; n: number; m: THREE.Mesh }> = [], pile = (slot: string, count: number, s: number, make: (i: number) => Geo[]): void => {
    const p = t.pointAt(s, -(t.widthAt(s) + 2.6)), y = top(p.x, p.z);
    for (let i = 0; i < count; i++) piles.push({ slot, n: i + 1, m: mesh(make(i).map((g) => g.rotateY(p.heading).translate(p.x, y, p.z)), paint, 'Delivered') });
  };
  const heapOf: Partial<Record<CargoId, (i: number) => Geo[]>> = {
    logs: (i) => [0, 1, 2].map((k) => tint(new THREE.CylinderGeometry(0.2, 0.22, 4, 9).rotateX(Math.PI / 2).translate((k - 1) * 0.45, 0.2 + i * 0.38, 0), WOOD[(i + k) % 3])),
    sand: (i) => [box(1.3, 0.5, 1.8, 0, i * 0.52, 0, i ? 0xb9b3a6 : 0xa8a294)],
    barrels: (i) => [0, 1].flatMap((k) => drum(k * 0.65 - 0.3, i * 0.66 - 0.6, 0, i % 2 ? 0xb8472b : 0x23568c)),
    crates: (i) => [box(1.1, 0.7, 1.1, i & 1 ? 0.15 : 0, i * 0.7, 0, i & 1 ? 0x8a6a44 : 0x9a7a50)]
  };
  for (const n of net.projects.flatMap((p) => p.needs)) {
    const at = { 'kopru-a': B.s - WORK_AT + 6, 'kopru-b': B.s + WORK_AT - 6, 'heyelan-a': S.s - WORK_AT + 6, 'heyelan-b': S.s + WORK_AT - 6 }[n.to], make = heapOf[n.cargo];
    if (at !== undefined && make) pile(n.slot, n.count, at, make);
  }
  const stock = full.length ? mesh(full, paint, 'DepotStock') : null;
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
