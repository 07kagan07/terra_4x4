import * as THREE from 'three';
import { TEX_PERIOD, type NearUniforms } from '../render/groundMaterial';
import { blockIndex, byteTexture, uploadRect } from './nearGround';

/**
 * The ring between the detailed ground at the wheels (24 m) and the streamed terrain chunks, whose 6.7 m triangles
 * duck under the roads. It is built from the same ground description as the near patch, so verges, ditches and plants
 * already have their final shape long before the vehicle gets there.
 */
export const MG_N = 512;
export const MG_CELL = 0.75;
const MASK = MG_N - 1;
const TILE = 8; // the ring moves in strips of 6 m
const BLOCKS = 16;
/** Inside this many cells every vertex is computed; further out every other one, the rest lies halfway between. */
const FULL_N = 256;
/** Terrain-building time per frame, and when the ring has fallen behind. */
const BUDGET_MS = 1.2;
const LATE_MS = 3.2;

/** One vertex of the ring, in the layout of the ground shader. */
export interface MidCell {
  height: number;
  /** height of the chunk mesh, to which the outer border is welded */
  coarse: number;
  a: [number, number, number, number]; // tarmac, dirt, grass, mud (0..255)
  b: [number, number, number, number]; // sand, rock, snow, litter
  wet: number;
  ice: number;
}

export type MidUniforms = Pick<NearUniforms, 'uNO' | 'uNTex' | 'uNH' | 'uNA' | 'uNB' | 'uNX' | 'uNRect'>;

export class MidGround {
  readonly mesh = new THREE.Group();
  /** `uNRect` is the hole for the near patch. */
  readonly uniforms: MidUniforms;
  /** Area covered by the ring: centre xy, half extent. The chunks are cut out there. */
  readonly rect = new THREE.Vector3(0, 0, 0);

  private ox = 0;
  private oz = 0;
  private ready = false;
  private readonly heights = new Float32Array(MG_N * MG_N * 2);
  private readonly texH: THREE.DataTexture;
  private readonly texA = byteTexture(MG_N, 4, false);
  private readonly texB = byteTexture(MG_N, 4, false);
  private readonly texX = byteTexture(MG_N, 4, false);
  private readonly blocks: THREE.Mesh[] = [];
  private readonly cell: MidCell = { height: 0, coarse: 0, a: [0, 0, 0, 0], b: [0, 0, 0, 0], wet: 0, ice: 0 };
  /** The strip being prepared; the window only moves once it is complete. */
  private job: { full: boolean; alongX: boolean; dir: number; done: number } | null = null;
  private readonly strips: Array<{ x: number; z: number; w: number; h: number }> = [];
  /** Lowest corner of the fully computed window */
  private fx = 0;
  private fz = 0;
  private fullUpload = true;

  /** `describe` fills one vertex; indices are world position / MG_CELL. */
  /** The near patch leaves a part of its square to this ring, so nothing under it may be skipped */
  patched = false;

  constructor(private readonly describe: (ix: number, iz: number, out: MidCell) => void, private readonly hole: { value: THREE.Vector3 }) {
    this.texH = new THREE.DataTexture(this.heights, MG_N, MG_N, THREE.RGFormat, THREE.FloatType);
    this.texH.minFilter = this.texH.magFilter = THREE.NearestFilter;
    this.texH.needsUpdate = true;
    this.uniforms = {
      uNO: { value: new THREE.Vector2() }, uNTex: { value: new THREE.Vector2() },
      uNH: { value: this.texH }, uNA: { value: this.texA }, uNB: { value: this.texB }, uNX: { value: this.texX }, uNRect: hole
    };
    const pos = new Float32Array(MG_N * MG_N * 3);
    for (let i = 0; i < MG_N * MG_N; i++) { pos[i * 3] = i & MASK; pos[i * 3 + 1] = (i / MG_N) | 0; }
    const attr = new THREE.BufferAttribute(pos, 3), B = MG_N / BLOCKS;
    for (let bz = 0; bz < BLOCKS; bz++) {
      for (let bx = 0; bx < BLOCKS; bx++) {
        const inner = Math.min(bx, bz, BLOCKS - 1 - bx, BLOCKS - 1 - bz) >= (MG_N - FULL_N) / 2 / B;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', attr);
        geo.setIndex(blockIndex(bx * B, bz * B, B, inner ? 1 : 2, MG_N));
        geo.boundingSphere = new THREE.Sphere(new THREE.Vector3((bx + 0.5) * B * MG_CELL, 0, (bz + 0.5) * B * MG_CELL), 1);
        const m = new THREE.Mesh(geo);
        m.receiveShadow = true;
        m.renderOrder = 1;
        this.blocks.push(m);
        this.mesh.add(m);
      }
    }
    this.mesh.visible = false;
    this.mesh.name = 'MidGround';
  }

  set material(m: THREE.Material) {
    for (const b of this.blocks) b.material = m;
  }

  /** Follows (x, z); `reset` rebuilds everything at once (teleports). */
  recenter(x: number, z: number, reset = false): void {
    const half = MG_N / 2, inset = (MG_N - FULL_N) / 2;
    const cx = Math.floor(x / MG_CELL) - half, cz = Math.floor(z / MG_CELL) - half;
    if (reset || !this.ready || Math.abs(cx - this.ox) > half || Math.abs(cz - this.oz) > half) {
      this.ox = Math.round(cx / TILE) * TILE;
      this.oz = Math.round(cz / TILE) * TILE;
      this.fx = this.ox + inset;
      this.fz = this.oz + inset;
      this.fillHalf(this.ox, this.oz, MG_N, MG_N);
      this.fillRest(this.fx, this.fz, FULL_N, FULL_N);
      this.job = null;
      this.strips.length = 0;
      this.fullUpload = this.ready = this.mesh.visible = true;
      this.place();
    }
    const t0 = performance.now();
    for (;;) {
      if (!this.job) {
        const dx = cx - this.ox, dz = cz - this.oz, ex = cx + inset - this.fx, ez = cz + inset - this.fz;
        const outer = Math.max(Math.abs(dx), Math.abs(dz)), inner = Math.max(Math.abs(ex), Math.abs(ez));
        if (Math.max(outer, inner) < TILE) break;
        // The finer window has to stay inside the wider one, so that goes first.
        const full = inner > outer, a = full ? ex : dx, b = full ? ez : dz, alongX = Math.abs(a) >= Math.abs(b);
        this.job = { full, alongX, dir: Math.sign(alongX ? a : b), done: 0 };
      }
      const j = this.job, N = j.full ? FULL_N : MG_N, ox = j.full ? this.fx : this.ox, oz = j.full ? this.fz : this.oz;
      const late = Math.max(Math.abs(cx - this.ox), Math.abs(cz - this.oz), Math.abs(cx + inset - this.fx), Math.abs(cz + inset - this.fz)) > TILE * 2.5;
      const edge = (j.alongX ? ox : oz) + (j.dir > 0 ? N : -TILE);
      while (j.done < N && performance.now() - t0 < (late ? LATE_MS : BUDGET_MS)) {
        const sx = j.alongX ? edge : ox + j.done, sz = j.alongX ? oz + j.done : edge;
        if (j.full) this.fillRest(sx, sz, TILE, TILE);
        else this.fillHalf(sx, sz, TILE, TILE);
        j.done += TILE;
      }
      if (j.done < N) break;
      const step = j.dir * TILE;
      if (j.full) { if (j.alongX) this.fx += step; else this.fz += step; } else if (j.alongX) this.ox += step; else this.oz += step;
      const x0 = (j.alongX ? edge : ox) & MASK, z0 = (j.alongX ? oz : edge) & MASK, w = j.alongX ? TILE : N, h = j.alongX ? N : TILE;
      // The long side may wrap around the edge of the texture.
      const w0 = Math.min(w, MG_N - x0), h0 = Math.min(h, MG_N - z0);
      this.strips.push({ x: x0, z: z0, w: w0, h: h0 });
      if (w0 < w) this.strips.push({ x: 0, z: z0, w: w - w0, h: h0 });
      if (h0 < h) this.strips.push({ x: x0, z: 0, w: w0, h: h - h0 });
      this.job = null;
      if (!j.full) this.place();
    }
    // Blocks that lie completely under the near patch need not be drawn.
    const h = this.hole.value, B = (MG_N / BLOCKS) * MG_CELL;
    this.blocks.forEach((m, i) => {
      const x0 = this.ox * MG_CELL + (i % BLOCKS) * B, z0 = this.oz * MG_CELL + ((i / BLOCKS) | 0) * B;
      m.visible = this.patched || !(x0 > h.x - h.z && x0 + B < h.x + h.z && z0 > h.y - h.z && z0 + B < h.y + h.z);
    });
  }

  private fill(ix: number, iz: number): void {
    const c = this.cell, i = (iz & MASK) * MG_N + (ix & MASK);
    this.describe(ix, iz, c);
    this.heights[i * 2] = c.height;
    this.heights[i * 2 + 1] = c.coarse;
    (this.texA.image.data as Uint8Array).set(c.a, i * 4);
    (this.texB.image.data as Uint8Array).set(c.b, i * 4);
    (this.texX.image.data as Uint8Array)[i * 4 + 2] = c.wet * 255;
    (this.texX.image.data as Uint8Array)[i * 4] = c.ice * 255;
  }

  /** Computes every other vertex of an area and puts the others halfway between them. */
  private fillHalf(x0: number, z0: number, w: number, h: number): void {
    for (let z = 0; z < h; z += 2) for (let x = 0; x < w; x += 2) this.fill(x0 + x, z0 + z);
    const A = this.texA.image.data as Uint8Array, B = this.texB.image.data as Uint8Array, X = this.texX.image.data as Uint8Array, H = this.heights;
    const at = (x: number, z: number) => ((z0 + z) & MASK) * MG_N + ((x0 + x) & MASK);
    const between = (o: number, p: number, q: number) => {
      H[o * 2] = (H[p * 2] + H[q * 2]) / 2;
      H[o * 2 + 1] = (H[p * 2 + 1] + H[q * 2 + 1]) / 2;
      for (let k = 0; k < 4; k++) { A[o * 4 + k] = (A[p * 4 + k] + A[q * 4 + k]) >> 1; B[o * 4 + k] = (B[p * 4 + k] + B[q * 4 + k]) >> 1; }
      X[o * 4 + 2] = (X[p * 4 + 2] + X[q * 4 + 2]) >> 1;
      X[o * 4] = (X[p * 4] + X[q * 4]) >> 1;
    };
    // At the far edge of the area the nearest computed vertex is repeated.
    for (let z = 0; z < h; z += 2) for (let x = 1; x < w; x += 2) between(at(x, z), at(x - 1, z), at(x + 1 < w ? x + 1 : x - 1, z));
    for (let z = 1; z < h; z += 2) for (let x = 0; x < w; x++) between(at(x, z), at(x, z - 1), at(x, z + 1 < h ? z + 1 : z - 1));
  }

  /** Computes the vertices fillHalf() left out. */
  private fillRest(x0: number, z0: number, w: number, h: number): void {
    for (let z = 0; z < h; z++) for (let x = z & 1 ? 0 : 1; x < w; x += z & 1 ? 1 : 2) this.fill(x0 + x, z0 + z);
  }

  private place(): void {
    const wx = this.ox * MG_CELL, wz = this.oz * MG_CELL, mod = (v: number): number => ((v % TEX_PERIOD) + TEX_PERIOD) % TEX_PERIOD;
    this.mesh.position.set(wx, 0, wz);
    this.mesh.updateMatrixWorld();
    this.uniforms.uNO.value.set(this.ox, this.oz);
    this.uniforms.uNTex.value.set(mod(wx), mod(wz));
    const half = (MG_N - 1) * 0.5 * MG_CELL, B = MG_N / BLOCKS;
    this.rect.set(wx + half, wz + half, half * 0.99);
    this.blocks.forEach((m, i) => {
      const bx = this.ox + (i % BLOCKS) * B, bz = this.oz + ((i / BLOCKS) | 0) * B;
      let lo = Infinity, hi = -Infinity;
      for (let z = 0; z <= B; z += 4) {
        for (let x = 0; x <= B; x += 4) {
          const o = (((bz + Math.min(z, B - 1)) & MASK) * MG_N + ((bx + Math.min(x, B - 1)) & MASK)) * 2;
          lo = Math.min(lo, this.heights[o], this.heights[o + 1]);
          hi = Math.max(hi, this.heights[o], this.heights[o + 1]);
        }
      }
      const s = m.geometry.boundingSphere!;
      s.center.y = (lo + hi) / 2;
      s.radius = Math.hypot(B * MG_CELL * 0.71, (hi - lo) / 2) + 1.5;
    });
  }

  flush(renderer: THREE.WebGLRenderer): void {
    const all = [this.texH, this.texA, this.texB, this.texX];
    if (this.fullUpload) {
      for (const t of all) t.needsUpdate = true;
      this.fullUpload = false;
      this.strips.length = 0;
      return;
    }
    for (const s of this.strips) for (const t of all) uploadRect(renderer, t, s.x, s.z, s.w, s.h);
    this.strips.length = 0;
  }

  dispose(): void {
    for (const b of this.blocks) b.geometry.dispose();
    for (const t of [this.texH, this.texA, this.texB, this.texX]) t.dispose();
  }
}
