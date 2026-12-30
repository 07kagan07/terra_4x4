import * as THREE from 'three';
import { FALL, HIGH, RISE, type FloodEvent } from '../../server/wild.mjs';
import type { GroundSample } from '../physics/tireContactTypes';
import { waterMaterial } from '../world/riverWater';
import type { TrailCourse } from '../world/trailCourse';
import type { GameWorld } from '../world/worldTypes';

/** Depth in the middle of the ford at the highest water (m), and how far around it the river rises */
const TOP = 1.15, FULL = 40, END = 70;
const N = 48, CELL = 3;

/** A river that rises over its ford for some minutes, brown and quick */
export class Flood {
  /** 0 = as always .. 1 = highest */
  share = 0;
  private readonly add: number;
  private readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** River and ground at each point: level (NaN = no river here), ground, how much of the rise arrives */
  private readonly pts = new Float32Array(N * N * 3).fill(NaN);
  private next = 0;
  private drawn = -1;
  private readonly y: number;

  constructor(private readonly scene: THREE.Scene, private readonly world: GameWorld, private readonly course: TrailCourse, readonly e: FloodEvent) {
    const f = course.waterAt(e.x, e.z), g = new THREE.BufferGeometry(), pos = new Float32Array(N * N * 3), flow = new Float32Array(N * N * 4), idx: number[] = [];
    this.y = f?.level ?? world.sampleGround(e.x, e.z).height;
    this.add = Math.max(0.3, TOP - Math.max(0.1, this.y - world.sampleGround(e.x, e.z).height));
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i;
      pos[k * 3] = (i - (N - 1) / 2) * CELL; pos[k * 3 + 2] = (j - (N - 1) / 2) * CELL;
      flow[k * 4 + 2] = -1; flow[k * 4 + 3] = 0.75;
      if (i + 1 < N && j + 1 < N) idx.push(k, k + N, k + 1, k + 1, k + N, k + N + 1);
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aFlow', new THREE.BufferAttribute(flow, 4));
    g.setIndex(idx);
    const m = waterMaterial();
    // Earth from the slopes
    m.fragmentShader = m.fragmentShader.replace('body = mix(body, vec3(0.17, 0.13, 0.075), still);', 'body = mix(vec3(0.36, 0.27, 0.16), vec3(0.20, 0.145, 0.08), smoothstep(0.1, 0.9, depth));');
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = 'RiverWater';
    this.mesh.position.set(e.x, this.y, e.z);
    this.mesh.renderOrder = 6;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
    world.patch = this.patch;
  }

  private near(x: number, z: number): number { const d = Math.hypot(x - this.e.x, z - this.e.z), t = Math.min(1, Math.max(0, (END - d) / (END - FULL))); return t * t * (3 - 2 * t); }

  private readonly patch = (x: number, z: number, s: GroundSample): void => {
    if (this.share <= 0) return;
    const n = this.near(x, z);
    if (n <= 0) return;
    const f = this.course.waterAt(x, z);
    if (f && f.d < f.w + 20) s.waterDepth = Math.max(s.waterDepth, f.level + this.add * this.share * n - s.height);
  };

  /** Seconds until it begins, < 0 = since then */
  left(now: number): number { return (this.e.at - now) / 1000; }
  /** Seconds until the ford can be driven again */
  calm(now: number): number { return this.left(now) + RISE + HIGH + FALL * 0.6; }
  get deep(): boolean { return this.share > 0.35; }

  update(now: number): void {
    const t = -this.left(now), k = t < 0 ? 0 : t < RISE ? t / RISE : t < RISE + HIGH ? 1 : Math.max(0, 1 - (t - RISE - HIGH) / FALL);
    this.share = k * k * (3 - 2 * k);
    // A few points a frame: asking for the ground far away is slow
    for (let n = 0; n < 90 && this.next < N * N; n++, this.next++) {
      const i = this.next, x = this.e.x + ((i % N) - (N - 1) / 2) * CELL, z = this.e.z + (Math.floor(i / N) - (N - 1) / 2) * CELL, f = this.course.waterAt(x, z);
      if (!f || f.d > f.w + 20) continue;
      this.pts[i * 3] = f.level; this.pts[i * 3 + 2] = this.near(x, z);
      const a = this.mesh.geometry.attributes.aFlow as THREE.BufferAttribute;
      a.setX(i, f.lat); a.setY(i, f.s);
      this.pts[i * 3 + 1] = this.world.sampleGround(x, z).height;
    }
    this.mesh.visible = this.share > 0.01 && this.next >= N * N;
    if (!this.mesh.visible || Math.abs(this.share - this.drawn) < 0.004) return;
    this.drawn = this.share;
    const p = this.mesh.geometry.attributes.position as THREE.BufferAttribute, a = this.mesh.geometry.attributes.aFlow as THREE.BufferAttribute;
    for (let i = 0; i < N * N; i++) {
      const l = this.pts[i * 3], n = this.pts[i * 3 + 2];
      if (Number.isNaN(l) || n <= 0.02) { a.setZ(i, -1); p.setY(i, Number.isNaN(l) ? 0 : l - this.y); continue; }
      const y = l + this.add * this.share * n;
      p.setY(i, y - this.y);
      a.setZ(i, y - this.pts[i * 3 + 1]);
    }
    p.needsUpdate = a.needsUpdate = true;
  }

  dispose(): void {
    if (this.world.patch === this.patch) this.world.patch = null;
    this.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
