import * as THREE from 'three';
import { VEHICLE_SPECS, type VehicleId } from '../vehicles/specs';
import { truckShape } from '../vehicles/truckShape';
import { TruckParts } from '../vehicles/truckParts';
import { TruckDress } from '../vehicles/truckDress';
import type { VehicleVisualRig } from '../vehicles/vehicleModels';
import { Kit, smooth, Sink, type Look, type V3 } from '../vehicles/panelMesher';
import { goodsMaterial } from '../vehicles/truckMaterials';
import { hasBit, packUpgrades, UPGRADES, type UpgradeId } from './upgrades';

export type CargoId = 'logs' | 'barrels' | 'crates' | 'sand' | 'generator' | 'hay' | 'medic' | 'pipes' | 'tank' | 'beams' | 'digger' | 'stone' | 'cabin' | 'boat' | 'tractor' | 'trafo';
export interface CargoKind { id: CargoId; icon: string; name: string; kg: number; /** how much a knock hurts it */ fragile: number }
export const CARGO: CargoKind[] = [
  { id: 'logs', icon: '🪵', name: 'Tomruk', kg: 560, fragile: 0.3 },
  { id: 'barrels', icon: '🛢️', name: 'Mazot varilleri', kg: 440, fragile: 0.8 },
  { id: 'crates', icon: '📦', name: 'Erzak sandıkları', kg: 280, fragile: 1 },
  { id: 'sand', icon: '🏗️', name: 'Çimento torbaları', kg: 650, fragile: 0.4 },
  { id: 'generator', icon: '🔌', name: 'Jeneratör', kg: 380, fragile: 1.6 },
  { id: 'hay', icon: '🌾', name: 'Saman balyaları', kg: 190, fragile: 0.2 }
];
/** Only for convoys: its cooler runs on the current of the winch, so the friends have to pull */
export const MEDIC: CargoKind = { id: 'medic', icon: '💉', name: 'Aşı dolabı', kg: 450, fragile: 1.3 };
/** Too heavy for a bed: these need the trailer. The first three are the lighter ones. */
export const HEAVY: CargoKind[] = [
  { id: 'tank', icon: '💧', name: 'Su tankı', kg: 1100, fragile: 0.5 },
  { id: 'beams', icon: '🪜', name: 'Çelik kirişler', kg: 950, fragile: 0.2 },
  { id: 'pipes', icon: '🧱', name: 'Beton borular', kg: 1250, fragile: 0.8 },
  { id: 'digger', icon: '🚜', name: 'Mini kepçe', kg: 1700, fragile: 0.7 },
  { id: 'stone', icon: '🪨', name: 'Taş bloklar', kg: 1950, fragile: 0.2 },
  { id: 'cabin', icon: '🏠', name: 'Hazır kabin', kg: 1500, fragile: 1 }
];
/** Only the low loader takes these */
export const HUGE: CargoKind[] = [
  { id: 'boat', icon: '⛵', name: 'Balıkçı teknesi', kg: 2200, fragile: 0.9 },
  { id: 'tractor', icon: '🚜', name: 'Traktör', kg: 2500, fragile: 0.6 },
  { id: 'trafo', icon: '⚡', name: 'Trafo', kg: 2800, fragile: 1.2 }
];
export const isHuge = (id: unknown): boolean => HUGE.some((c) => c.id === id);
export const isHeavy = (id: unknown): boolean => HEAVY.some((c) => c.id === id) || isHuge(id);
export const cargoKind = (id: unknown): CargoKind | null => (id === 'medic' ? MEDIC : CARGO.find((c) => c.id === id) ?? HEAVY.find((c) => c.id === id) ?? HUGE.find((c) => c.id === id) ?? null);

const cache = new Map<string, THREE.BufferGeometry>();

/** What the colours of the goods are made of: [roughness, metal]. Anything else is dull like wood, stone or cloth. */
const STUFF: Array<[number, number, number[]]> = [
  [0.4, 0.8, [0xcfd3d6, 0xb9bec2, 0x8d9296, 0x4a4d50, 0x3a3d40]], [0.55, 0.4, [0x2b2d30, 0x33383c, 0x1b1d1f, 0x202326, 0x3a3e42]],
  [0.24, 0.12, [0xe0a51d, 0xd8a21c, 0xb3261e, 0x2f7fb5, 0x1f5a83, 0x23568c, 0xb8472b, 0x2a6f9e, 0xe3b53a, 0xf1efe6, 0xe9edf0, 0xb3432f]], [0.34, 0.2, [0x7d8a86, 0x6c7874, 0x5f6b67, 0xb9c4cc]],
  [0.06, 0.55, [0x26323b, 0x2c3a44, 0x25303a, 0x3a434a]], [0.14, 0, [0x8c4629, 0x7a3b22]], [0.5, 0.25, [0x8c3f2c, 0x7c3626]]
];
function lookOf(hex: number, s = 1): Look {
  const c = new THREE.Color(hex).multiplyScalar(s), of = STUFF.find((e) => e[2].includes(hex));
  return { color: c.getHex(), rough: of?.[0] ?? 0.86, metal: of?.[1] ?? 0, dirt: 0 };
}
interface Piece { g: THREE.BufferGeometry; look: Look }
const tint = (g: THREE.BufferGeometry, hex: number, s = 1): Piece => ({ g, look: lookOf(hex, s) });
/** Everything goes into one store, with softened edges and a finish per piece */
class Pile {
  private readonly sink = new Sink({ color: true, prm: true });
  readonly k = new Kit([this.sink]);
  constructor() { this.k.to(this.sink); }
  box(w: number, h: number, l: number, x: number, y: number, z: number, look: Look, yaw = 0): void {
    this.k.use(look).box(w, h, l, x, y, z, Math.min(0.014, Math.min(w, h, l) * 0.2), 0, yaw);
  }
  push(...list: Piece[]): void {
    for (const { g, look } of list) {
      const p = g.attributes.position, n = g.attributes.normal, at = this.sink.count, k = this.k.use(look);
      for (let i = 0; i < p.count; i++) k.vert(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i));
      for (let i = 0; i < (g.index?.count ?? p.count); i++) this.sink.idx.push(at + (g.index ? g.index.getX(i) : i));
    }
  }
  done(): THREE.BufferGeometry { return this.sink.toGeometry(); }
}

/** Goods on a floor of 1.06 x 1.36 m, standing on y = 0, long side along z. */
function build(id: CargoId): THREE.BufferGeometry {
  const parts = new Pile(), box = (w: number, h: number, l: number, x: number, y: number, z: number, hex: number, s = 1, yaw = 0) => parts.box(w, h, l, x, y + h / 2, z, lookOf(hex, s), yaw);
  const strap = (z: number, h: number, w = 1.08) => { box(w + 0.03, 0.012, 0.05, 0, h, z, 0xd9861a); for (const e of [-1, 1]) box(0.012, h, 0.05, (e * (w + 0.03)) / 2, 0, z, 0xd9861a); };
  if (id === 'logs') {
    const r = 0.13;
    for (let row = 0; row < 3; row++) for (let i = 0; i < 4 - row; i++) {
      const x = (i - (3 - row) / 2) * r * 2.02, y = r + row * r * 1.76, s = 0.85 + ((i * 7 + row * 3) % 5) * 0.07;
      parts.push(tint(new THREE.CylinderGeometry(r * 0.94, r, 1.4, 10).rotateX(Math.PI / 2).translate(x, y, 0), 0x6a5140, s));
      for (const e of [-1, 1]) parts.push(tint(new THREE.CircleGeometry(r * 0.88, 10).rotateY(e < 0 ? Math.PI : 0).translate(x, y, e * 0.703), 0xc9a673, s));
    }
    strap(0.38, 0.73); strap(-0.38, 0.73);
  } else if (id === 'barrels') {
    for (let i = 0; i < 4; i++) {
      const x = i & 1 ? 0.27 : -0.27, z = i < 2 ? 0.32 : -0.3, hex = i === 2 ? 0xb8472b : 0x23568c;
      parts.push(tint(new THREE.CylinderGeometry(0.26, 0.26, 0.8, 18).translate(x, 0.4, z), hex));
      for (const h of [0.02, 0.27, 0.54, 0.79]) parts.push(tint(new THREE.CylinderGeometry(0.272, 0.272, 0.025, 18).translate(x, h, z), hex, 0.7));
      parts.push(tint(new THREE.CylinderGeometry(0.03, 0.03, 0.02, 8).translate(x + 0.15, 0.81, z), 0xcfd3d6));
    }
    strap(0.32, 0.55); strap(-0.3, 0.55);
  } else if (id === 'crates') {
    const crate = (x: number, y: number, z: number, w: number, h: number, l: number, s: number) => {
      box(w - 0.02, h - 0.02, l - 0.02, x, y + 0.01, z, 0x9b7a4e, s * 0.75);
      for (const e of [-1, 1]) for (const v of [0.03, h - 0.09]) { box(w, 0.07, 0.02, x, y + v, z + (e * l) / 2, 0xb8935f, s); box(0.02, 0.07, l, x + (e * w) / 2, y + v, z, 0xb8935f, s); }
      for (const e of [-1, 1]) for (const f of [-1, 1]) box(0.06, h, 0.06, x + e * (w / 2 - 0.02), y, z + f * (l / 2 - 0.02), 0xc3a06a, s);
    };
    crate(-0.26, 0, 0.34, 0.5, 0.42, 0.62, 1); crate(0.27, 0, 0.34, 0.5, 0.42, 0.62, 0.92); crate(0, 0, -0.32, 0.98, 0.36, 0.58, 1.05); crate(-0.1, 0.42, 0.33, 0.6, 0.34, 0.52, 0.97);
    strap(0.33, 0.77);
  } else if (id === 'sand') {
    for (let row = 0; row < 4; row++) for (let i = 0; i < 4; i++) {
      const g = new THREE.SphereGeometry(0.5, 10, 6).scale(0.54, 0.17, 0.35), x = (i & 1 ? 0.26 : -0.26) + (row & 1 ? 0.02 : -0.02), z = (i < 2 ? 0.34 : -0.3) + (row & 1 ? 0.03 : 0);
      parts.push(tint(g.scale(1, 1, 1.72).translate(x, 0.075 + row * 0.13, z), 0xb9b3a6, 0.85 + ((row * 5 + i * 3) % 4) * 0.08));
    }
    strap(0, 0.53);
  } else if (id === 'generator') {
    box(0.86, 0.09, 1.2, 0, 0, 0, 0x2b2d30); box(0.74, 0.5, 0.92, 0, 0.12, -0.05, 0xd8a21c); box(0.6, 0.3, 0.02, 0, 0.22, 0.42, 0x25282b); box(0.3, 0.2, 0.03, 0.15, 0.3, -0.52, 0x3a3e42);
    parts.push(tint(new THREE.CylinderGeometry(0.045, 0.045, 0.24, 10).translate(-0.2, 0.74, 0.16), 0x4a4d50));
    for (const e of [-1, 1]) for (const f of [-1, 1]) box(0.045, 0.74, 0.045, e * 0.41, 0.05, f * 0.57, 0x2b2d30);
    for (const e of [-1, 1]) { box(0.045, 0.045, 1.18, e * 0.41, 0.76, 0, 0x2b2d30); box(0.82, 0.045, 0.045, 0, 0.76, e * 0.57, 0x2b2d30); }
    strap(0.2, 0.8, 0.86);
  } else if (id === 'medic') {
    box(0.98, 0.1, 1.24, 0, 0, 0, 0x6b573f); box(0.9, 0.72, 1.14, 0, 0.1, 0, 0xe9edf0); box(0.94, 0.05, 1.18, 0, 0.82, 0, 0xb9c4cc);
    for (const e of [-1, 1]) { box(0.012, 0.32, 0.1, e * 0.456, 0.3, 0.1, 0xc4302b); box(0.012, 0.1, 0.32, e * 0.456, 0.41, 0.1, 0xc4302b); }
    box(0.1, 0.3, 0.012, 0, 0.31, -0.576, 0xc4302b); box(0.3, 0.1, 0.012, 0, 0.41, -0.576, 0xc4302b); box(0.5, 0.3, 0.05, 0, 0.36, 0.58, 0x3a434a);
    strap(0.36, 0.87, 0.94); strap(-0.36, 0.87, 0.94);
  } else if (id === 'pipes') {
    // On a deck of 1.7 x 3.2 m, like everything that rides on the trailer
    for (let i = 0; i < 5; i++) {
      const x = i < 3 ? (i - 1) * 0.55 : (i - 3.5) * 0.55, y = i < 3 ? 0.27 : 0.74, g = new THREE.CylinderGeometry(0.265, 0.265, 2.7, 18, 1, true).rotateX(Math.PI / 2).translate(x, y, 0);
      parts.push(tint(g, 0xa9a69e, 0.9 + (i % 3) * 0.06), tint(new THREE.CylinderGeometry(0.2, 0.2, 2.7, 16, 1, true).rotateX(Math.PI / 2).translate(x, y, 0), 0x55534e));
      for (const e of [-1, 1]) parts.push(tint(new THREE.RingGeometry(0.2, 0.265, 18).rotateY(e < 0 ? Math.PI : 0).translate(x, y, e * 1.35), 0xbcb9b0));
    }
    for (const e of [-1, 1]) box(0.09, 0.3, 2.4, e * 0.83, 0, 0, 0x7a6046);
    strap(0.85, 1.02, 1.6); strap(-0.85, 1.02, 1.6);
  } else if (id === 'tank') {
    box(1.4, 0.14, 2.5, 0, 0, 0, 0x33383c);
    parts.push(tint(new THREE.CylinderGeometry(0.56, 0.56, 2.3, 24).rotateX(Math.PI / 2).translate(0, 0.72, 0), 0x2f7fb5));
    for (const z of [-1.0, -0.35, 0.35, 1.0]) parts.push(tint(new THREE.CylinderGeometry(0.575, 0.575, 0.05, 24).rotateX(Math.PI / 2).translate(0, 0.72, z), 0x1f5a83));
    parts.push(tint(new THREE.CylinderGeometry(0.2, 0.2, 0.12, 16).translate(0, 1.31, 0.2), 0xcfd3d6));
    for (const z of [-0.7, 0.7]) box(1.25, 0.32, 0.12, 0, 0.12, z, 0x33383c);
    strap(0.55, 1.29, 1.1); strap(-0.55, 1.29, 1.1);
  } else if (id === 'beams') {
    for (let i = 0; i < 8; i++) {
      const x = ((i % 4) - 1.5) * 0.36, y = 0.06 + ((i / 4) | 0) * 0.3, s = 0.9 + (i % 3) * 0.08;
      box(0.2, 0.025, 3.1, x, y, 0, 0x8c3f2c, s); box(0.025, 0.2, 3.1, x, y + 0.025, 0, 0x7c3626, s); box(0.2, 0.025, 3.1, x, y + 0.225, 0, 0x8c3f2c, s);
    }
    for (const z of [-1.1, 1.1]) for (const y of [0, 0.31]) box(1.5, 0.05, 0.1, 0, y, z, 0x7a6046);
    strap(0.8, 0.62, 1.45); strap(-0.8, 0.62, 1.45);
  } else if (id === 'digger') {
    for (const e of [-1, 1]) {
      const loop = new THREE.Shape().absarc(0.62, 0.18, 0.18, -Math.PI / 2, Math.PI / 2, false).absarc(-0.62, 0.18, 0.18, Math.PI / 2, Math.PI * 1.5, false);
      parts.push(tint(new THREE.ExtrudeGeometry(loop, { depth: 0.26, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 1, curveSegments: 10 }).translate(0, 0, -0.13).rotateY(Math.PI / 2).translate(e * 0.5, 0, -0.2), 0x1e2022));
      for (let i = 0; i < 17; i++) for (const y of [0, 0.36]) box(0.28, 0.02, 0.035, e * 0.5, y - 0.004, -0.2 - 0.62 + i * 0.0775, 0x26282a);
      for (const z of [-0.62, 0.62]) parts.push(tint(new THREE.CylinderGeometry(0.13, 0.13, 0.3, 16).rotateZ(Math.PI / 2).translate(e * 0.5, 0.18, z - 0.2), 0x3a3d40), tint(new THREE.CylinderGeometry(0.05, 0.05, 0.32, 10).rotateZ(Math.PI / 2).translate(e * 0.5, 0.18, z - 0.2), 0xb9bec2));
      for (const z of [-0.3, 0, 0.3]) parts.push(tint(new THREE.CylinderGeometry(0.075, 0.075, 0.3, 12).rotateZ(Math.PI / 2).translate(e * 0.5, 0.1, z - 0.2), 0x3a3d40));
    }
    box(0.9, 0.12, 1.1, 0, 0.36, -0.25, 0x2b2d30); parts.k.use(lookOf(0xe0a51d)).at(0, 0.73, -0.5, () => parts.k.pillow(1.1, 0.5, 1.0, 0.11, 3)); for (let i = 0; i < 5; i++) box(0.5, 0.018, 0.02, 0.12, 0.62 + i * 0.05, -1.0, 0x202326); box(0.5, 0.8, 0.75, -0.24, 0.6, -0.1, 0x25303a); box(0.56, 0.06, 0.85, -0.24, 1.4, -0.1, 0xe0a51d); for (const x of [-0.49, 0.01]) for (const z of [-0.47, 0.27]) box(0.045, 0.82, 0.045, x, 0.6, z, 0x2b2d30);
    const bar = (w: number, l: number, x: number, y: number, z: number, a: number, hex: number) => parts.push(tint(new THREE.BoxGeometry(w, w * 1.3, l).rotateX(a).translate(x, y, z), hex));
    bar(0.16, 1.15, 0.25, 1.02, 0.5, -0.65, 0xe0a51d); bar(0.13, 0.95, 0.25, 0.98, 1.17, 1.05, 0xe0a51d); bar(0.07, 0.7, 0.25, 1.28, 0.55, -0.4, 0xb9bec2);
    box(0.42, 0.3, 0.3, 0.25, 0.3, 1.3, 0x3a3d40); box(1.3, 0.22, 0.08, 0, 0.05, 0.75, 0x3a3d40);
    strap(-0.85, 0.99, 1.1);
  } else if (id === 'stone') {
    for (const [x, y, z, w, h, l, s] of [[-0.38, 0, 0.75, 0.72, 0.5, 1.2, 1], [0.4, 0, 0.72, 0.74, 0.46, 1.1, 0.9], [0, 0, -0.65, 1.45, 0.55, 1.25, 1.06], [0.02, 0.56, -0.6, 1.1, 0.4, 0.95, 0.95]]) parts.k.use(lookOf(0xa39a88, s)).at(x, y + h / 2, z, () => parts.k.patchStone(w, h, l), 0, (x + z) * 0.05);
    strap(0.75, 0.52, 1.52); strap(-0.6, 0.97, 1.5);
  } else if (id === 'cabin') {
    box(1.66, 0.12, 2.9, 0, 0, 0, 0x33383c); box(1.6, 1.35, 2.84, 0, 0.12, 0, 0xe3e0d6); box(1.7, 0.08, 2.96, 0, 1.47, 0, 0x8c3b2a);
    for (const e of [-1, 1]) { box(0.02, 0.5, 0.7, e * 0.805, 0.65, 0.65, 0x2c3a44); box(0.03, 0.06, 0.8, e * 0.81, 0.6, 0.65, 0xffffff); }
    box(0.02, 1.05, 0.62, 0.805, 0.15, -0.6, 0x7a5c40); box(0.7, 0.45, 0.02, 0, 0.7, -1.43, 0x2c3a44);
    strap(0.1, 1.56, 1.7);
  } else if (id === 'boat') {
    // On a deck of 1.7 x 4 m from here on. Bow to the front, cut into rings that get narrower
    const k = parts.k, half = (t: number): number => 0.76 * (1 - 0.18 * (1 - t) ** 3) * Math.sqrt(Math.max(0, 1 - smooth(0.4, 1, t) ** 1.7)), edge = (t: number): number => 0.7 + 0.34 * t ** 2.4;
    const hull = (off: number) => (u: number, v: number, o: V3): void => {
      const t = v, a = 2 * u - 1, s = Math.abs(a), w = Math.max(0.012, half(t) - off), keel = 0.15 + 0.62 * Math.max(0, t - 0.72) ** 1.5 * 3 + off;
      // Round bilge, straight sides that flare towards the bow
      o[0] = Math.sign(a) * w * Math.sin(Math.min(1, s * 1.45) * 1.5) * (0.86 + 0.14 * s); o[1] = keel + (edge(t) - keel) * (s < 0.5 ? s * s * 1.1 : 0.275 + (s - 0.5) * 1.45); o[2] = -1.8 + 3.66 * t;
    };
    k.use({ color: 0x1d5f93, rough: 0.16, metal: 0.1 }).patch(22, 26, hull(0), [0, -1, 0]);
    k.use({ color: 0xe6e6df, rough: 0.35, metal: 0 }).patch(18, 20, hull(0.03), [0, 1, 0]);
    for (const e of [0, 1]) {
      const line = (h: number, out: number): V3[] => Array.from({ length: 25 }, (_, i): V3 => { const o: V3 = [0, 0, 0]; hull(0)(e, i / 24, o); return [o[0] + (e ? out : -out), o[1] + h, o[2]]; });
      k.use({ color: 0x8a5a30, rough: 0.35, metal: 0 }).tube(line(0.005, 0.004), 0.024, 8);
      k.use({ color: 0xf2f2ee, rough: 0.3, metal: 0 }).tube(line(-0.09, 0.003), 0.014, 6);
    }
    k.use({ color: 0x8a5a30, rough: 0.35, metal: 0 }).tube([[0, 0.42, 1.8], [0, 0.6, 1.855], [0, 0.85, 1.87], [0, 1.1, 1.885]], 0.03, 8, { smooth: 10 });
    box(1.3, 0.5, 0.05, 0, 0.22, -1.79, 0xe9edf0); box(1.2, 0.03, 2.6, 0, 0.44, -0.45, 0x9b7a4e);
    for (const z of [-1.1, 0.1]) box(1.16, 0.05, 0.24, 0, 0.6, z, 0xb8935f);
    box(0.78, 0.62, 0.8, 0, 0.46, 0.55, 0xf1efe6); box(0.9, 0.05, 0.94, 0, 1.08, 0.55, 0xb3432f); box(0.6, 0.26, 0.02, 0, 0.74, 0.96, 0x26323b);
    for (const e of [-1, 1]) { box(0.02, 0.24, 0.5, e * 0.395, 0.74, 0.55, 0x26323b); box(0.1, 0.3, 0.14, e * 0.4, 0, -0.95, 0x7a6046); box(0.1, 0.32, 0.14, e * 0.34, 0, 0.75, 0x7a6046); }
    for (const z of [-0.95, 0.75]) box(1.3, 0.12, 0.16, 0, 0, z, 0x7a6046);
    box(0.24, 0.5, 0.2, 0, 0.5, -1.92, 0x2b2d30);
    strap(-0.6, 0.76, 1.54);
  } else if (id === 'tractor') {
    const tyre = (x: number, z: number, r: number, w: number) => {
      const k = parts.k, h = w / 2, d = r * 0.55;
      k.at(x, r, z, () => {
        k.use({ color: 0x1b1c1e, rough: 0.9, metal: 0 }).lathe([[d, h * 0.8], [r * 0.7, h], [r * 0.86, h * 0.98], [r * 0.94, h * 0.8], [r * 0.955, 0], [r * 0.94, -h * 0.8], [r * 0.86, -h * 0.98], [r * 0.7, -h], [d, -h * 0.8]], 32);
        // Lugs in a V, the way the tyre of a tractor pulls itself clean
        k.use({ color: 0x232527, rough: 0.88, metal: 0 });
        const n = r > 0.5 ? 20 : 16;
        for (let i = 0; i < n * 2; i++) { const s = i & 1 ? 1 : -1; k.at(0, 0, 0, () => k.at(0, r * 0.955, s * h * 0.46, () => k.box(r * 0.075, r * 0.1, h * 1.1, 0, 0, 0, 0.006), 0, s * 0.62), 0, 0, (i / (n * 2)) * Math.PI * 2); }
        k.use(lookOf(0xe3b53a)).lathe([[0, h * 0.35], [d * 0.36, h * 0.35], [d * 0.45, h * 0.2], [d * 0.8, h * 0.45], [d * 0.92, h * 0.86], [d * 1.02, h * 0.84]], 28);
        k.lathe([[d * 1.02, -h * 0.84], [d * 0.92, -h * 0.86], [d * 0.8, -h * 0.5], [0, -h * 0.5]], 28);
        k.use(lookOf(0xb9bec2)); for (const f of [-1, 1]) for (let i = 0; i < 8; i++) k.cyl(0.014, 0.03, Math.cos(i * 0.785) * d * 0.3, Math.sin(i * 0.785) * d * 0.3, f * h * 0.38, 'z', 6);
      }, 0, x < 0 ? -Math.PI / 2 : Math.PI / 2);
    };
    for (const e of [-1, 1]) { tyre(e * 0.62, -0.85, 0.6, 0.34); tyre(e * 0.6, 1.05, 0.36, 0.24); parts.k.use(lookOf(0xb3261e)).patch(16, 4, (u, v, o) => { const a = Math.PI * (0.02 + 0.8 * u); o[0] = e * 0.62 + (v - 0.5) * 0.42; o[1] = 0.6 + Math.sin(a) * 0.68 - (2 * v - 1) ** 6 * 0.03; o[2] = -0.85 - Math.cos(a) * 0.68; }, [0, 1, 0]); box(0.05, 0.75, 0.05, e * 0.42, 1.1, -1.15, 0x2b2d30); box(0.05, 0.75, 0.05, e * 0.42, 1.1, -0.3, 0x2b2d30); }
    box(0.5, 0.34, 2.2, 0, 0.42, 0.15, 0x2b2d30); parts.k.use(lookOf(0xb3261e)).at(0, 0.94, 0.75, () => parts.k.pillow(0.56, 0.44, 1.35, 0.1, 3)); for (const e of [-1, 1]) { box(0.012, 0.05, 1.0, e * 0.281, 0.98, 0.72, 0xf1efe6); for (let i = 0; i < 5; i++) box(0.01, 0.02, 0.3, e * 0.281, 0.78 + i * 0.035, 0.95, 0x202326); } box(0.5, 0.36, 0.03, 0, 0.75, 1.44, 0x202326); box(0.86, 0.3, 0.8, 0, 0.72, -0.75, 0xb3261e);
    box(0.44, 0.1, 0.42, 0, 1.02, -0.85, 0x1c1e20); box(0.44, 0.4, 0.08, 0, 1.08, -1.08, 0x1c1e20); parts.k.use(lookOf(0xb3261e)).at(0, 1.88, -0.72, () => parts.k.pillow(1.0, 0.08, 1.14, 0.035, 2));
    parts.push(tint(new THREE.TorusGeometry(0.17, 0.02, 6, 16).rotateX(-1.1).translate(0, 1.26, -0.32), 0x1c1e20), tint(new THREE.CylinderGeometry(0.03, 0.03, 0.6, 8).translate(0.18, 1.42, 0.9), 0x4a4d50));
    for (const e of [-1, 1]) parts.push(tint(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 10).rotateX(Math.PI / 2).translate(e * 0.18, 1.02, 1.45), 0xf6f1d6));
    strap(0.35, 1.18, 0.62);
  } else if (id === 'trafo') {
    box(1.3, 0.14, 2.4, 0, 0, 0, 0x33383c); box(1.0, 1.0, 1.7, 0, 0.14, 0, 0x7d8a86); box(1.08, 0.06, 1.8, 0, 1.14, 0, 0x5f6b67);
    for (const e of [-1, 1]) for (let i = 0; i < 9; i++) box(0.2, 0.78, 0.05, e * 0.6, 0.24, -0.72 + i * 0.18, 0x6c7874);
    for (let i = 0; i < 3; i++) {
      const z = -0.5 + i * 0.5;
      parts.push(tint(new THREE.CylinderGeometry(0.05, 0.07, 0.42, 12).translate(-0.18, 1.41, z), 0x7a3b22), tint(new THREE.CylinderGeometry(0.02, 0.02, 0.1, 8).translate(-0.18, 1.66, z), 0xcfd3d6));
      for (const h of [1.28, 1.38, 1.48, 1.58]) parts.push(tint(new THREE.CylinderGeometry(0.095, 0.095, 0.025, 14).translate(-0.18, h, z), 0x8c4629));
    }
    parts.push(tint(new THREE.CylinderGeometry(0.17, 0.17, 1.2, 18).rotateX(Math.PI / 2).translate(0.32, 1.44, 0), 0x7d8a86));
    for (const z of [-0.4, 0.4]) box(0.08, 0.14, 0.08, 0.32, 1.2, z, 0x5f6b67);
    box(0.4, 0.34, 0.02, 0, 0.5, 0.86, 0xe8c21d); box(0.05, 0.2, 0.025, 0, 0.57, 0.865, 0x1c1e20);
    strap(0.62, 1.2, 1.44); strap(-0.62, 1.2, 1.44);
  } else {
    for (let i = 0; i < 4; i++) {
      box(0.5, 0.36, 0.98, i & 1 ? 0.26 : -0.26, (i >> 1) * 0.37, 0, 0xc7a04b, 0.9 + (i % 3) * 0.07);
      for (const e of [-0.25, 0.25]) box(0.51, 0.365, 0.02, i & 1 ? 0.26 : -0.26, (i >> 1) * 0.37, e, 0x8d3b2a);
    }
    strap(0, 0.74);
  }
  return parts.done();
}

export function cargoMesh(id: CargoId): THREE.Mesh {
  let g = cache.get(id);
  if (!g) { cache.set(id, (g = build(id))); g.userData.shared = true; }
  const m = new THREE.Mesh(g, goodsMaterial());
  m.castShadow = m.receiveShadow = true;
  m.name = 'Cargo';
  return m;
}

/** No bed: the goods ride on a roof rack, a smaller lot of them. */
export const ROOF_KG = 120;
/** Cars without a bed, and where the middle of their roof rack is */
const ROOF_Z: Partial<Record<VehicleId, number>> = { jimny: -0.72, rubicon: -0.98 };
export const onRoof = (id: VehicleId): boolean => id in ROOF_Z;
const ROOF_SCALE = 0.72;
function rack(): THREE.Mesh {
  let g = cache.get('rack');
  if (!g) {
    const parts = new Pile(), bar = (w: number, h: number, l: number, x: number, y: number, z: number) => parts.box(w, h, l, x, y, z, lookOf(0x1b1d1f));
    for (const z of [-0.62, -0.2, 0.2, 0.62]) bar(1.18, 0.03, 0.05, 0, -0.015, z);
    for (const x of [-0.58, 0.58]) { bar(0.03, 0.03, 1.5, x, 0.09, 0); bar(0.03, 0.03, 1.5, x, -0.015, 0); for (const z of [-0.72, 0, 0.72]) bar(0.03, 0.12, 0.03, x, 0.04, z); for (const z of [-0.6, 0.6]) bar(0.04, 0.10, 0.05, x, -0.07, z); }
    for (const z of [-0.74, 0.74]) bar(1.18, 0.03, 0.03, 0, 0.09, z);
    g = parts.done();
    cache.set('rack', g);
  }
  return new THREE.Mesh(g, goodsMaterial());
}

const beds = new Map<VehicleId, { y: number; z: number }>();
/** Middle of the bed floor in the body frame of a truck */
export function bedOf(id: VehicleId): { y: number; z: number } {
  let b = beds.get(id);
  if (!b) {
    const s = VEHICLE_SPECS[id], T = truckShape(s);
    beds.set(id, (b = { y: T.bedFloor + 0.015 - s.cgHeight, z: ROOF_Z[id] ?? (T.bedFront + T.zR - T.tailLen) / 2 }));
  }
  return b;
}

const sets = new Map<number, ReadonlySet<UpgradeId>>();
/** The parts another player's truck carries, from the bits he sends. One set per combination, so it costs nothing per frame. */
export function partSet(mask: number): ReadonlySet<UpgradeId> {
  let s = sets.get(mask);
  if (!s) sets.set(mask, (s = new Set(UPGRADES.filter((u) => hasBit(mask, u.id)).map((u) => u.id))));
  return s;
}

/** Goods and visible parts on one truck, the player's own or somebody else's. */
export class TruckExtras {
  private cargo: THREE.Mesh | null = null;
  private cargoId: string | null = null;
  private mask = 0;
  private readonly parts: TruckParts;
  private readonly dress: TruckDress;
  private look = '';
  constructor(private readonly body: THREE.Group, private readonly vehicle: VehicleId, rig?: Pick<VehicleVisualRig, 'wheelSpins' | 'setPaint' | 'setFilm'>) {
    this.parts = new TruckParts(body, vehicle, rig?.wheelSpins);
    this.dress = new TruckDress(body, vehicle, rig, this.parts.tyres);
  }

  set(cargo: CargoId | null, parts: ReadonlySet<UpgradeId>, style = ''): void {
    const look = style && cargo && onRoof(this.vehicle) ? `${style}+` : style;
    if (look !== this.look) { this.look = look; this.dress.set(style, look !== style); }
    if (cargo !== this.cargoId) {
      if (this.cargo) this.body.remove(this.cargo);
      this.cargo = null;
      this.cargoId = cargo;
      if (cargo) {
        const b = bedOf(this.vehicle);
        this.cargo = cargoMesh(cargo);
        this.cargo.position.set(0, b.y, b.z);
        if (onRoof(this.vehicle)) { this.cargo.scale.setScalar(ROOF_SCALE); this.cargo.add(rack()); }
        this.body.add(this.cargo);
      }
    }
    const mask = packUpgrades(parts);
    if (mask === this.mask) return;
    this.mask = mask;
    this.parts.set(parts);
  }
}
