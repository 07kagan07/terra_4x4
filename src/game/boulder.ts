import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { EDGE, type RockEvent } from '../../server/wild.mjs';
import type { Obstacle } from '../physics/tireContactTypes';
import type { VehiclePhysics } from '../physics/vehiclePhysics';
import type { WinchAnchor } from '../world/testBenchTerrain';
import type { GameWorld } from '../world/worldTypes';
import { PEOPLE_MATERIAL } from './people';

/** Pull that the rock withstands (N), how fast it slides at most, and how close it comes to a truck (m) */
const HOLD = 4500, FASTEST = 0.45, KEEP = 3.4, R = 1.45;
/** Sideways it tips over its edge more easily than it is dragged along */
const TIPS = 3;
const FALL_S = 1.5, WAIT_S = 1.4;

const noise = (x: number, y: number, z: number, s: number): number => Math.sin(x * 2.1 + s) * Math.cos(y * 2.7 - s * 1.3) + 0.5 * Math.sin(z * 4.3 + x * 3.1 + s * 2) + 0.25 * Math.sin(y * 8.7 + z * 7.1 - s);
/** One stone with flat faces and a vertex colour of its own */
function stone(r: number, detail: number, seed: number): THREE.BufferGeometry {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-3);
  const p = g.attributes.position, v = new THREE.Vector3();
  // Broken off along a few planes
  const cuts = Array.from({ length: 9 }, (_, i) => { const a = i * 2.4 + seed, y = 1 - ((i + 0.5) / 9) * 2, q = Math.sqrt(1 - y * y); return { n: new THREE.Vector3(Math.cos(a) * q, y, Math.sin(a) * q), d: 0.74 + 0.14 * Math.sin(seed * 3 + i * 5) }; });
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    let k = 1;
    for (const c of cuts) { const t = v.dot(c.n); if (t * k > c.d) k = c.d / t; }
    v.multiplyScalar(r * (k + 0.035 * noise(v.x, v.y, v.z, seed)));
    p.setXYZ(i, v.x * 1.08, v.y * 0.9, v.z);
  }
  const f = g.toNonIndexed();
  f.computeVertexNormals();
  const n = f.attributes.position, c = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i += 3) {
    const t = 0.36 + 0.05 * noise(n.getX(i) * 2, n.getY(i) * 2, n.getZ(i) * 2, seed) + (f.attributes.normal.getY(i) > 0.6 ? 0.05 : 0);
    for (let j = 0; j < 3; j++) c.set([t, t * 0.95, t * 0.87], (i + j) * 3);
  }
  f.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return f;
}

/** A rock that came down onto the road: ropes drag it to the edge, there it rolls away */
export class Boulder {
  readonly anchor: WinchAnchor = { id: 'wild-rock', position: new THREE.Vector3(), kind: 'rock' };
  readonly solid: Obstacle[] = [{ x: 0, z: 0, yMin: 0, yMax: 0, radius: R * 0.95, hx: 0, hz: 0, cos: 1, sin: 0 }];
  /** It has come to rest: from now on it can be pulled */
  down = false;
  /** Where it should be */
  private readonly to = { x: 0, z: 0 };
  private readonly at = { x: 0, z: 0 };
  private readonly mesh: THREE.Mesh;
  private readonly bits: THREE.Mesh;
  private readonly turn = new THREE.Quaternion();
  private readonly hook = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private t: number;
  private gone = 0;
  private bang = 0;

  constructor(private readonly scene: THREE.Scene, private readonly world: GameWorld, readonly e: RockEvent, fresh: boolean, private readonly sound: (k: 'pebble' | 'bang') => void) {
    const seed = (Math.abs(e.x * 13 + e.z * 7) % 6) + 1;
    this.mesh = new THREE.Mesh(stone(R, 4, seed), PEOPLE_MATERIAL);
    this.bits = new THREE.Mesh(mergeGeometries(Array.from({ length: 16 }, (_, i) => {
      const a = i * 2.4, d = 1.5 + (i % 5) * 0.55, x = Math.cos(a) * d, z = Math.sin(a) * d, r = 0.1 + 0.05 * (i % 4);
      return stone(r, 1, seed + i).translate(x, world.sampleGround(e.x + x, e.z + z).height - world.sampleGround(e.x, e.z).height + r * 0.4, z);
    }))!, PEOPLE_MATERIAL);
    for (const m of [this.mesh, this.bits]) { m.castShadow = true; m.receiveShadow = true; scene.add(m); }
    this.bits.position.set(e.x, world.sampleGround(e.x, e.z).height, e.z);
    this.to.x = this.at.x = e.px; this.to.z = this.at.z = e.pz;
    this.t = fresh ? 0 : WAIT_S + FALL_S;
    this.mesh.visible = this.bits.visible = !fresh;
    world.winchAnchors.push(this.anchor);
    this.place(0);
  }

  get x(): number { return this.at.x; }
  get z(): number { return this.at.z; }
  /** Across the road, positive as `side` counts */
  get lat(): number { const e = this.e; return (this.to.x - e.x) * Math.cos(e.h) - (this.to.z - e.z) * Math.sin(e.h); }
  /** Share of the way to the edge */
  get done(): number { return Math.min(1, Math.abs(this.lat) / (this.e.hw + EDGE)); }

  /** What the room says */
  moved(x: number, z: number, mine: boolean): void { if (!mine || Math.hypot(x - this.to.x, z - this.to.z) > 0.5) { this.to.x = x; this.to.z = z; } }

  /** What the rope of this truck drags in this time; `blocked` = it would run into a truck */
  pull(dt: number, p: VehiclePhysics, trucks: ReadonlyArray<{ x: number; z: number }>): { dx: number; dz: number; blocked: boolean } | null {
    const w = p.winch, e = this.e;
    if (!this.down || e.off || !w.active || w.anchor !== this.anchor || w.tensionN < HOLD) return null;
    p.getHookWorldPos(w.hookEnd, this.hook);
    const fx = this.hook.x - this.to.x, fz = this.hook.z - this.to.z, c = Math.cos(e.h), s = Math.sin(e.h), along = fx * s + fz * c;
    let across = (fx * c - fz * s) * TIPS;
    // Once it is on its way to the edge it goes on by itself, also when the truck stands less far out
    if (this.done > 0.3) across = Math.sign(this.lat) * Math.max(across * Math.sign(this.lat), Math.abs(along) * 0.9);
    const l = Math.hypot(across, along) || 1;
    const v = Math.min(FASTEST, (w.tensionN - HOLD) / 26000) * dt, dx = ((across * c + along * s) / l) * v, dz = ((-across * s + along * c) / l) * v, x = this.to.x + dx, z = this.to.z + dz;
    if (trucks.some((t) => { const d = Math.hypot(t.x - x, t.z - z); return d < KEEP && d < Math.hypot(t.x - this.to.x, t.z - this.to.z); })) return { dx: 0, dz: 0, blocked: true };
    this.to.x = x; this.to.z = z;
    return { dx, dz, blocked: false };
  }

  private place(roll: number): void {
    const { x, z } = this.at, y = this.world.sampleGround(x, z).height;
    this.mesh.position.set(x, y + R * 0.72, z);
    if (roll) this.mesh.quaternion.premultiply(this.turn.setFromAxisAngle(this.axis, roll));
    const o = this.solid[0];
    o.x = x; o.z = z; o.yMin = this.down ? y - 0.5 : -999; o.yMax = this.down ? y + R * 1.6 : -998;
    this.anchor.position.set(x, this.down ? y + R * 0.9 : -900, z);
  }

  update(dt: number): void {
    const e = this.e, nx = Math.cos(e.h), nz = -Math.sin(e.h);
    if (!this.down) {
      this.t += dt;
      const k = (this.t - WAIT_S) / FALL_S;
      if (this.t < WAIT_S) { if (this.bang < 3 && this.t > this.bang * 0.45) { this.bang++; this.sound('pebble'); } return; }
      this.mesh.visible = true;
      if (k < 1) {
        // Down the slope in two leaps
        const from = e.side * (e.hw + 11) * (1 - k), x = e.x + nx * from, z = e.z + nz * from, hop = k < 0.62 ? Math.sin((k / 0.62) * Math.PI) * 2.4 : Math.sin(((k - 0.62) / 0.38) * Math.PI) * 0.7;
        if (k >= 0.62 && this.bang < 9) { this.bang = 9; this.sound('bang'); }
        this.mesh.position.set(x, this.world.sampleGround(x, z).height + R * 0.72 + hop, z);
        this.axis.set(Math.sin(e.h), 0, Math.cos(e.h));
        this.mesh.quaternion.premultiply(this.turn.setFromAxisAngle(this.axis, e.side * dt * 6));
        return;
      }
      this.sound('bang');
      this.down = this.bits.visible = true;
      this.place(0);
      return;
    }
    if (e.off) {
      // Over the edge: it rolls away and comes to rest beside the road
      if (this.gone >= 1) return;
      this.gone = Math.min(1, this.gone + dt / 2.2);
      const g = this.gone * (2 - this.gone) * 3.2, w = e.off * (e.hw + EDGE + g), along = (this.to.x - e.x) * Math.sin(e.h) + (this.to.z - e.z) * Math.cos(e.h);
      this.at.x = e.x + nx * w + Math.sin(e.h) * along; this.at.z = e.z + nz * w + Math.cos(e.h) * along;
      this.axis.set(Math.sin(e.h), 0, Math.cos(e.h));
      this.place(-e.off * dt * 2.4 * (1 - this.gone));
      return;
    }
    const k = Math.min(1, dt * 7), dx = (this.to.x - this.at.x) * k, dz = (this.to.z - this.at.z) * k, d = Math.hypot(dx, dz);
    if (d < 1e-5) return;
    this.at.x += dx; this.at.z += dz;
    this.axis.set(dz / d, 0, -dx / d);
    this.place((d / R) * 0.55);
  }

  dispose(p: VehiclePhysics | null): void {
    const l = this.world.winchAnchors, i = l.indexOf(this.anchor);
    if (i >= 0) l.splice(i, 1);
    if (p?.winch.anchor === this.anchor) p.releaseWinch();
    for (const m of [this.mesh, this.bits]) { this.scene.remove(m); m.geometry.dispose(); }
  }
}
