import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { VEHICLE_SPECS, type VehicleId } from '../vehicles/specs';
import { truckShape } from '../vehicles/truckShape';

export type CargoId = 'logs' | 'barrels' | 'crates' | 'sand' | 'generator' | 'hay' | 'medic';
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
export const cargoKind = (id: unknown): CargoKind | null => (id === 'medic' ? MEDIC : CARGO.find((c) => c.id === id) ?? null);

const cache = new Map<string, THREE.BufferGeometry>();
let material: THREE.MeshStandardMaterial | null = null;

function tint(g: THREE.BufferGeometry, hex: number, shade = 1): THREE.BufferGeometry {
  const q = g.index ? g.toNonIndexed() : g, c = new THREE.Color(hex).multiplyScalar(shade), a = new Float32Array(q.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) a.set([c.r, c.g, c.b], i);
  q.setAttribute('color', new THREE.BufferAttribute(a, 3));
  q.deleteAttribute('uv');
  return q;
}

/** Goods on a floor of 1.06 x 1.36 m, standing on y = 0, long side along z. */
function build(id: CargoId): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], box = (w: number, h: number, l: number, x: number, y: number, z: number, hex: number, s = 1, yaw = 0) => parts.push(tint(new THREE.BoxGeometry(w, h, l).rotateY(yaw).translate(x, y + h / 2, z), hex, s));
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
  } else {
    for (let i = 0; i < 4; i++) {
      box(0.5, 0.36, 0.98, i & 1 ? 0.26 : -0.26, (i >> 1) * 0.37, 0, 0xc7a04b, 0.9 + (i % 3) * 0.07);
      for (const e of [-0.25, 0.25]) box(0.51, 0.365, 0.02, i & 1 ? 0.26 : -0.26, (i >> 1) * 0.37, e, 0x8d3b2a);
    }
    strap(0, 0.74);
  }
  return mergeGeometries(parts, false)!;
}

export function cargoMesh(id: CargoId): THREE.Mesh {
  let g = cache.get(id);
  if (!g) { cache.set(id, (g = build(id))); g.userData.shared = true; }
  material ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  material.userData.shared = true;
  const m = new THREE.Mesh(g, material);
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
    const parts: THREE.BufferGeometry[] = [], bar = (w: number, h: number, l: number, x: number, y: number, z: number) => parts.push(tint(new THREE.BoxGeometry(w, h, l).translate(x, y, z), 0x1b1d1f));
    for (const z of [-0.62, -0.2, 0.2, 0.62]) bar(1.18, 0.03, 0.05, 0, -0.015, z);
    for (const x of [-0.58, 0.58]) { bar(0.03, 0.03, 1.5, x, 0.09, 0); bar(0.03, 0.03, 1.5, x, -0.015, 0); for (const z of [-0.72, 0, 0.72]) bar(0.03, 0.12, 0.03, x, 0.04, z); for (const z of [-0.6, 0.6]) bar(0.04, 0.10, 0.05, x, -0.07, z); }
    for (const z of [-0.74, 0.74]) bar(1.18, 0.03, 0.03, 0, 0.09, z);
    g = mergeGeometries(parts, false)!;
    g.userData.shared = true;
    cache.set('rack', g);
  }
  return new THREE.Mesh(g, material!);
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

const pipe = (id: VehicleId): THREE.BufferGeometry => {
  const key = `snorkel-${id}`;
  let g = cache.get(key);
  if (!g) {
    const s = VEHICLE_SPECS[id], T = truckShape(s), x = id === 'rubicon' ? -0.765 : -(s.width / 2 - 0.115), z0 = T.doorFront + 0.16, pts = [[0.02, 1.0, z0 + 0.1], [-0.03, 1.08, z0 + 0.06], [0.03, 1.22, z0 - 0.14], [0.14, s.height - 0.24, z0 - 0.52], [0.16, s.height - 0.04, z0 - 0.6]].map(([dx, y, z]) => new THREE.Vector3(x + dx, y - s.cgHeight, z));
    const end = pts[pts.length - 1];
    g = mergeGeometries([tint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.036, 9), 0x1b1d1f), tint(new THREE.CylinderGeometry(0.055, 0.05, 0.13, 12).translate(end.x, end.y + 0.05, end.z), 0x222527), tint(new THREE.BoxGeometry(0.08, 0.1, 0.05).translate(end.x, end.y + 0.06, end.z + 0.05), 0x101112)], false)!;
    g.userData.shared = true;
    cache.set(key, g);
  }
  return g;
};

/** Goods and visible parts on one truck, the player's own or somebody else's. */
export class TruckExtras {
  private cargo: THREE.Mesh | null = null;
  private cargoId: string | null = null;
  private snorkel: THREE.Mesh | null = null;
  constructor(private readonly body: THREE.Group, private readonly vehicle: VehicleId) {}

  set(cargo: CargoId | null, snorkel: boolean): void {
    if (this.vehicle === 'jimny') snorkel = true;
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
    if (snorkel !== (this.snorkel !== null)) {
      if (this.snorkel) { this.body.remove(this.snorkel); this.snorkel = null; }
      else {
        cargoMesh('hay'); // makes the shared material
        this.snorkel = new THREE.Mesh(pipe(this.vehicle), material!);
        this.snorkel.castShadow = true;
        this.body.add(this.snorkel);
      }
    }
  }
}
