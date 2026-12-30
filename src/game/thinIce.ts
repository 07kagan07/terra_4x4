import * as THREE from 'three';
import type { IceEvent } from '../../server/wild.mjs';
import type { GroundSample } from '../physics/tireContactTypes';
import type { VehiclePhysics } from '../physics/vehiclePhysics';
import type { WinchAnchor } from '../world/testBenchTerrain';
import type { GameWorld } from '../world/worldTypes';

/** Hole in the ice: radius and depth (m), and width of its broken rim */
const HOLE = 2.7, DEEP = 0.82, RIM = 1.1;
/** What ice carries without any harm (kg), and how fast the rest breaks it: one ton more than that takes so long (s) */
const LIGHT = 1400, TON_S = 3.4;
const smooth = (t: number): number => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };

/** Cracks from the middle outwards, drawn once for everybody */
let cracks: THREE.CanvasTexture | null = null;
function crackMap(): THREE.CanvasTexture {
  if (cracks) return cracks;
  const c = document.createElement('canvas'), S = 512;
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  let seed = 7;
  const r = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const line = (x: number, y: number, a: number, len: number, w: number): void => {
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(x, y);
    for (let d = 0; d < len; d += 13) {
      a += (r() - 0.5) * 0.9;
      x += Math.cos(a) * 13; y += Math.sin(a) * 13;
      g.lineTo(x, y);
      if (w > 1.2 && r() < 0.22) { g.stroke(); line(x, y, a + (r() < 0.5 ? 1 : -1) * (0.5 + r() * 0.6), len * 0.38, w * 0.55); g.lineWidth = w; g.beginPath(); g.moveTo(x, y); }
    }
    g.stroke();
  };
  for (const [color, dx] of [['rgba(20,48,66,0.75)', 0], ['rgba(245,252,255,0.9)', 1.6]] as Array<[string, number]>) {
    seed = 7;
    g.strokeStyle = color;
    for (let i = 0; i < 11; i++) line(S / 2 + dx, S / 2 + dx, (i / 11) * 6.283 + r() * 0.4, S * (0.26 + r() * 0.17), 3.4);
    for (const q of [46, 92, 150]) { g.lineWidth = 1.6; g.beginPath(); for (let i = 0; i <= 26; i++) { const a = (i / 26) * 6.283, d = q * (0.85 + r() * 0.3), x = S / 2 + dx + Math.cos(a) * d, y = S / 2 + dx + Math.sin(a) * d; if (!i || r() < 0.25) g.moveTo(x, y); else g.lineTo(x, y); } g.stroke(); }
  }
  cracks = new THREE.CanvasTexture(c);
  cracks.colorSpace = THREE.SRGBColorSpace;
  cracks.anisotropy = 4;
  return cracks;
}

/** A lake whose ice gives way a little more with every truck that crosses it */
export class ThinIce {
  e: IceEvent;
  private readonly group = new THREE.Group();
  private readonly marks: Array<THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>> = [];
  private readonly posts: WinchAnchor[] = [];
  private readonly dark = new THREE.MeshStandardMaterial({ color: 0x0b2733, roughness: 0.12, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  private readonly floe = new THREE.MeshStandardMaterial({ color: 0xd9ecf4, roughness: 0.5 });
  private readonly steel = new THREE.MeshStandardMaterial({ color: 0xd8482a, roughness: 0.5 });
  private holes = 0;
  /** Own harm that the room does not know about yet, and to which place */
  private unsent = 0;
  private at = -1;
  private sentAt = 0;
  private fell = new Set<number>();
  private readonly f = new THREE.Vector3();

  constructor(private readonly scene: THREE.Scene, private readonly world: GameWorld, e: IceEvent, private readonly heading: (x: number, z: number) => number) {
    this.e = e;
    for (const [x, z, r] of e.p) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2).rotateX(-Math.PI / 2).rotateY(x), new THREE.MeshBasicMaterial({ map: crackMap(), transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
      m.position.set(x, world.sampleGround(x, z).height + 0.03, z);
      m.visible = false;
      this.marks.push(m);
      this.group.add(m);
    }
    scene.add(this.group);
    world.patch = this.patch;
    this.show();
  }

  private readonly patch = (x: number, z: number, s: GroundSample): void => {
    for (const [hx, hz] of this.e.holes) {
      const dx = x - hx, dz = z - hz, d = Math.hypot(dx, dz);
      if (d > HOLE + RIM) continue;
      const t = (HOLE + RIM - d) / RIM, k = smooth(t);
      s.height -= DEEP * k;
      s.waterDepth = Math.max(s.waterDepth, DEEP * k - 0.06);
      if (t > 0 && t < 1 && d > 0.1) { const g = (6 * t * (1 - t) * DEEP) / RIM * 0.6; s.normal.set(-(dx / d) * g, 1, -(dz / d) * g).normalize(); }
    }
  };

  /** What the room says */
  take(e: IceEvent): boolean {
    const more = e.holes.length > this.e.holes.length;
    this.e = e;
    this.show();
    return more;
  }

  private show(): void {
    this.e.v.forEach((v, i) => { const m = this.marks[i]; m.visible = v > 0.3; m.material.opacity = Math.min(1, (v - 0.22) * 1.35); });
    for (; this.holes < this.e.holes.length; this.holes++) {
      const [x, z, i] = this.e.holes[this.holes], y = this.world.sampleGround(x, z).height, h = this.heading(x, z), pts: THREE.Vector2[] = [];
      const top = Math.max(...[0, 1, 2, 3].map((q) => this.world.sampleGround(x + Math.cos(q * 1.57) * 5, z + Math.sin(q * 1.57) * 5).height), y);
      for (let k = 0; k < 22; k++) { const a = (k / 22) * 6.283, d = HOLE + 0.35 * Math.sin(k * 2.7 + x) + 0.25; pts.push(new THREE.Vector2(Math.cos(a) * d, Math.sin(a) * d)); }
      const water = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(pts)).rotateX(-Math.PI / 2), this.dark);
      water.position.set(x, top + 0.02, z);
      this.group.add(water);
      for (let k = 0; k < 13; k++) {
        const a = k * 2.4 + z, d = k < 5 ? 1.9 + (k % 3) * 0.3 : HOLE + 0.1 + (k % 4) * 0.22, w = 0.35 + (k % 5) * 0.16, m = new THREE.Mesh(new THREE.CylinderGeometry(w, w * 0.9, 0.16, 5), this.floe);
        m.position.set(x + Math.cos(a) * d, top + (k < 5 ? 0.05 : 0.1), z + Math.sin(a) * d);
        m.rotation.set(0.2 * Math.sin(k * 3), k, k < 5 ? 0.05 : 0.35 * Math.cos(k * 5));
        m.castShadow = m.receiveShadow = true;
        this.group.add(m);
      }
      // Ice screws ahead and behind, for whoever is alone
      for (const dir of [1, -1]) {
        const px = x + Math.sin(h) * 14 * dir, pz = z + Math.cos(h) * 14 * dir, py = this.world.sampleGround(px, pz).height, m = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.7, 8), this.steel);
        m.position.set(px, py + 0.3, pz);
        m.castShadow = true;
        this.group.add(m);
        const a: WinchAnchor = { id: `wild-ice-${i}-${dir}`, position: new THREE.Vector3(px, py + 0.35, pz), kind: 'post' };
        this.posts.push(a);
        this.world.winchAnchors.push(a);
      }
    }
  }

  /** How close the ice under this truck is to breaking, 0..1 */
  under = 0;

  /** The own truck on the ice: what it does to it goes to the room now and then */
  press(dt: number, p: VehiclePhysics, extraKg: number, trucks: ReadonlyArray<{ x: number; z: number }>, send: (m: Record<string, unknown>) => void): void {
    this.f.set(0, 0, 1.4).applyQuaternion(p.quaternion);
    const x = p.position.x + this.f.x, z = p.position.z + this.f.z, now = performance.now();
    let i = -1, best = Infinity;
    this.e.p.forEach(([a, b, r], k) => { const d = Math.hypot(a - x, b - z); if (d < r && d < best && !this.e.holes.some((h) => h[2] === k)) { best = d; i = k; } });
    const flush = (): void => { if (this.at >= 0 && this.unsent > 0.004) send({ a: 'crack', id: this.e.id, i: this.at, d: Math.min(1, Math.round(this.unsent * 100) / 100) }); this.unsent = 0; this.sentAt = now; };
    if (i !== this.at) { flush(); this.at = i; }
    this.under = 0;
    if (i < 0) return;
    const [cx, cz, r] = this.e.p[i], crowd = trucks.filter((t) => Math.hypot(t.x - cx, t.z - cz) < r + 2).length, kg = p.spec.massKg + p.loadKg + extraKg + crowd * 1600;
    this.unsent += ((Math.max(0, kg - LIGHT) / 1000) * dt) / TON_S;
    this.under = Math.min(1, this.e.v[i] + this.unsent);
    if (this.under >= 1 && !this.fell.has(i)) {
      this.fell.add(i);
      this.unsent = 0;
      send({ a: 'crack', id: this.e.id, i, d: 1, x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 });
    } else if (now - this.sentAt > 250) flush();
  }

  dispose(p: VehiclePhysics | null): void {
    if (this.world.patch === this.patch) this.world.patch = null;
    const l = this.world.winchAnchors;
    for (const a of this.posts) { const i = l.indexOf(a); if (i >= 0) l.splice(i, 1); if (p?.winch.anchor === a) p.releaseWinch(); }
    this.scene.remove(this.group);
    this.group.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); });
    for (const m of [...this.marks.map((o) => o.material), this.dark, this.floe, this.steel]) m.dispose();
  }
}
