import { GROUND } from './groundWetness';
import * as THREE from 'three';
import type { WheelSoilStamp } from '../physics/soilDeformationTypes';
import { TIRE_ARC_MAX_RAD, TIRE_ARC_SAMPLES, sampleArc } from '../physics/tireContactTypes';

/**
 * Fine displacement layer shared by both maps: a 1024 x 1024 toroidal grid of ~4.5 cm cells laid over a coarse height
 * grid (4 fine cells per coarse cell). The tyre solver reads it, the GPU draws it, and wheels carve it with the exact
 * underside of the deformed tyre, so rubber and ground always share one outline.
 *
 * Drawing: the coarse mesh takes an averaged displacement per vertex; a square patch of full-resolution mesh replaces
 * it around the vehicle, and the ground shader shades every rut from the fine texture at any distance.
 */
export const FS_N = 1024;
export const FS_SUB = 4;
export const FS_TILE = 32;
const FS_MASK = FS_N - 1;
const FS_TILES = FS_N / FS_TILE;
/** Coarse cells per side of the full-resolution patch. */
export const FS_PATCH = 40;

/**
 * How a soil gives way: share of the dug volume that piles up, highest pile (m), steepness of a freshly cut wall,
 * width of the pile (m) and how much its crest rounds off (0..0.2: clods .. powder).
 */
export interface SoilStyle { heap: number; bermMax: number; wall: number; band: number; settle: number }

export interface FineSoilHost {
  /** Undisturbed heights of the 256 x 256 (toroidal) coarse grid, `heightStep` floats apart. */
  heights: Float32Array;
  heightStep: 1 | 2;
  /** Deepest the soil can be pushed at each coarse node (m); 0 = firm. */
  soft: Float32Array;
  /** Heap behaviour under a world position. */
  style(x: number, z: number): SoilStyle;
  /** Fine index range that may be modified. */
  range(): { x0: number; z0: number; x1: number; z1: number };
  onCarved?(ix: number, iz: number): void;
  /** How liquid the soil is at each coarse node: 0 keeps its shape, 1 flows like thick slurry. */
  slurry?: Float32Array;
}

export interface FineSoilUniforms {
  /** R16F displacement in metres */
  uFD: { value: THREE.Texture };
  /** coarse cell (relative to the mesh) where the fine patch starts */
  uPatch: { value: THREE.Vector2 };
  /** world centre xz and half size of the patch; half <= 0 when it is hidden */
  uPatchCut: { value: THREE.Vector3 };
}

/** Slowly varying lumps (about 25 cm) for heaped soil; per-cell noise would show up as spikes. */
const LUMPS = ((): Float32Array => {
  const out = new Float32Array(64 * 64);
  const rnd = (x: number, z: number, s: number) => {
    let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ Math.imul(s, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const octave = (x: number, z: number, n: number, s: number) => {
    const u = (x / 64) * n, v = (z / 64) * n, i = Math.floor(u), j = Math.floor(v);
    const fx = (u - i) ** 2 * (3 - 2 * (u - i)), fz = (v - j) ** 2 * (3 - 2 * (v - j)), a = (i + 1) % n, b = (j + 1) % n;
    return (rnd(i, j, s) * (1 - fx) + rnd(a, j, s) * fx) * (1 - fz) + (rnd(i, b, s) * (1 - fx) + rnd(a, b, s) * fx) * fz;
  };
  for (let z = 0; z < 64; z++) for (let x = 0; x < 64; x++) out[z * 64 + x] = 0.62 + 0.55 * octave(x, z, 8, 1) + 0.25 * octave(x, z, 16, 2);
  return out;
})();

/** Slurry flow: spreading speed (m2/s), slope it still holds when fully liquid, tiles handled per frame. */
const FLOW_SPEED = 0.0016;
const FLOW_HOLD = 0.10;
const FLOW_TILES = 4;
const FLOW_STEP = 0.2;

const TAB = 40; // samples of the tyre outline along the wheel plane
const ROUND = 1e3;
const ARC_FINE = (TIRE_ARC_SAMPLES - 1) * 3;
const FINE_SIN = Float64Array.from({ length: ARC_FINE + 1 }, (_, k) => Math.sin(TIRE_ARC_MAX_RAD * ((2 * k) / ARC_FINE - 1)));
const FINE_COS = Float64Array.from({ length: ARC_FINE + 1 }, (_, k) => Math.cos(TIRE_ARC_MAX_RAD * ((2 * k) / ARC_FINE - 1)));

interface WheelSlot {
  volume: number; rolled: number; x: number; y: number; z: number; key: number;
  /** Latest pose still to be pressed in, and where the previous one was. */
  pending: number; stamp: WheelSoilStamp; fromX: number; fromZ: number; hasFrom: boolean;
}

export class FineSoil {
  readonly disp = new Float32Array(FS_N * FS_N);
  private readonly half = new Uint16Array(FS_N * FS_N);
  private readonly tex: THREE.DataTexture;
  readonly uniforms: FineSoilUniforms;
  readonly dirty = new Uint8Array(FS_TILES * FS_TILES);
  private anyDirty = false;
  private patchMesh: THREE.Mesh | null = null;

  // Wheel positions seen since the last flush steer the patch.
  private sumX = 0;
  private sumZ = 0;
  private sumN = 0;
  private patchX = 1e9;
  private patchZ = 1e9;
  private patchStale = false;

  // Outline of the deformed tyre: depth below the hub against distance along the wheel plane, at three lateral stations.
  private readonly tabL = new Float32Array(TAB + 1);
  private readonly tabC = new Float32Array(TAB + 1);
  private readonly tabR = new Float32Array(TAB + 1);
  private readonly heapIdx = new Int32Array(1600);
  private readonly heapIx = new Int32Array(1600);
  private readonly heapIz = new Int32Array(1600);
  private readonly heapW = new Float32Array(1600);
  private turn = 0;
  private readonly slots: WheelSlot[] = Array.from({ length: 4 }, () => ({
    volume: 0, rolled: 0, x: 1e9, y: 0, z: 0, key: 0, pending: 0, stamp: {} as WheelSoilStamp, fromX: 0, fromZ: 0, hasFrom: false
  }));

  constructor(readonly cell: number, private readonly ox: number, private readonly oz: number, private readonly host: FineSoilHost) {
    this.tex = new THREE.DataTexture(this.half, FS_N, FS_N, THREE.RedFormat, THREE.HalfFloatType);
    this.tex.wrapS = this.tex.wrapT = THREE.RepeatWrapping;
    this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter;
    this.tex.unpackAlignment = 1;
    this.tex.needsUpdate = true;
    this.uniforms = {
      uFD: { value: this.tex },
      uPatch: { value: new THREE.Vector2() },
      uPatchCut: { value: new THREE.Vector3(0, 0, -1) }
    };
  }

  // --- access ---------------------------------------------------------------

  /** Displacement at a world position, on the same triangles the GPU draws. */
  sample(x: number, z: number): number {
    const u = (x - this.ox) / this.cell, v = (z - this.oz) / this.cell;
    const ix = Math.floor(u), iz = Math.floor(v);
    const fx = u - ix, fz = v - iz, D = this.disp;
    const x0 = ix & FS_MASK, x1 = (ix + 1) & FS_MASK, z0 = (iz & FS_MASK) * FS_N, z1 = ((iz + 1) & FS_MASK) * FS_N;
    const h10 = D[z0 + x1], h01 = D[z1 + x0];
    if (fx + fz <= 1) {
      const h00 = D[z0 + x0];
      return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
    }
    const h11 = D[z1 + x1];
    return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
  }

  private write(i: number, ix: number, iz: number, d: number): void {
    this.disp[i] = d;
    this.half[i] = THREE.DataUtils.toHalfFloat(d);
    this.dirty[((iz & FS_MASK) >> 5) * FS_TILES + ((ix & FS_MASK) >> 5)] = 1;
    this.anyDirty = true;
  }

  /** Loads one tile (fine cell coordinates of its corner); null clears it. */
  loadTile(ix0: number, iz0: number, src: Int16Array | null): void {
    let changed = src !== null;
    for (let r = 0; r < FS_TILE; r++) {
      const o = ((iz0 + r) & FS_MASK) * FS_N + (ix0 & FS_MASK);
      if (src) {
        for (let k = 0; k < FS_TILE; k++) {
          const d = src[r * FS_TILE + k] * 1e-4;
          this.disp[o + k] = d;
          this.half[o + k] = THREE.DataUtils.toHalfFloat(d);
        }
      } else {
        for (let k = 0; k < FS_TILE && !changed; k++) changed = this.disp[o + k] !== 0;
        this.disp.fill(0, o, o + FS_TILE);
        this.half.fill(0, o, o + FS_TILE);
      }
    }
    if (src && this.host.slurry) this.markFlow(ix0, iz0);
    if (changed) {
      this.dirty[((iz0 & FS_MASK) >> 5) * FS_TILES + ((ix0 & FS_MASK) >> 5)] = 1;
      this.anyDirty = true;
    }
  }

  /** Copy of one tile in 0.1 mm units, or null when it is untouched. */
  saveTile(ix0: number, iz0: number): Int16Array | null {
    let out: Int16Array | null = null;
    for (let r = 0; r < FS_TILE; r++) {
      const o = ((iz0 + r) & FS_MASK) * FS_N + (ix0 & FS_MASK);
      for (let k = 0; k < FS_TILE; k++) {
        const d = this.disp[o + k];
        if (d === 0) continue;
        out ??= new Int16Array(FS_TILE * FS_TILE);
        out[r * FS_TILE + k] = Math.round(d * 1e4);
      }
    }
    return out;
  }

  clear(): void {
    this.disp.fill(0);
    this.half.fill(0);
    this.dirty.fill(0);
    this.anyDirty = false;
    this.tex.needsUpdate = true;
    this.patchStale = true;
    this.flowing.fill(0);
    this.flowCount = 0;
    for (const s of this.slots) { s.volume = s.rolled = s.pending = 0; s.x = 1e9; s.hasFrom = false; }
  }

  // --- carving --------------------------------------------------------------

  stamp(s: WheelSoilStamp): void {
    if (s.normalLoadN < 80) return;
    if (s.wheelIndex === undefined || s.arcC === undefined) {
      if (!this.softNear(s)) return;
      this.buildOutline(s);
      const dug = this.sweep(s, s.prevX, s.prevZ, s.x, s.z);
      if (dug > 0) this.heap(s, dug);
      return;
    }
    this.sumX += s.x; this.sumZ += s.z; this.sumN++;
    if (!this.softNear(s)) return;
    const slot = this.slots[s.wheelIndex];
    if (this.asleep(slot, s)) return;
    // The solver does not need its own imprint back within a step, so two 120 Hz poses share one (swept) pressing;
    // settle() catches a leftover pose before every frame.
    Object.assign(slot.stamp, s);
    if (++slot.pending >= 2) this.press(slot);
  }

  /** Presses in every pose that is still waiting, so the frame shows the ground exactly at the tyre. */
  settle(): void {
    for (const s of this.slots) if (s.pending > 0) this.press(s);
  }

  private press(slot: WheelSlot): void {
    const s = slot.stamp;
    slot.pending = 0;
    this.buildOutline(s);
    if (!slot.hasFrom || Math.hypot(s.hubX! - slot.fromX, s.hubZ! - slot.fromZ) > 1.4) { slot.fromX = s.hubX!; slot.fromZ = s.hubZ!; }
    slot.volume += this.sweep(s, slot.fromX, slot.fromZ, s.hubX!, s.hubZ!);
    slot.rolled += Math.hypot(s.hubX! - slot.fromX, s.hubZ! - slot.fromZ);
    slot.fromX = s.hubX!; slot.fromZ = s.hubZ!; slot.hasFrom = true;
    if (slot.volume > 0.02 && (slot.rolled > 0.13 || slot.volume > 1.2 || s.wheelSpeedMs < 0.4)) {
      this.heap(s, slot.volume);
      slot.volume = slot.rolled = 0;
    }
  }

  /** Fast wheels are swept so consecutive footprints always overlap. */
  private sweep(s: WheelSoilStamp, x0: number, z0: number, x1: number, z1: number): number {
    const dx = x1 - x0, dz = z1 - z0, dist = Math.hypot(dx, dz);
    const steps = dist > 1.4 ? 1 : Math.max(1, Math.ceil(dist / 0.16));
    let dug = 0;
    for (let k = steps - 1; k >= 0; k--) dug += this.carve(s, (-dx * k) / steps, (-dz * k) / steps);
    return dug;
  }

  /** Is there anything under this wheel that could give way? */
  private softNear(s: WheelSoilStamp): boolean {
    const S = this.host.soft, cc = this.cell * FS_SUB;
    for (let k = 0; k < 9; k++) {
      const a = ((k % 3) - 1) * 0.3, b = (((k / 3) | 0) - 1) * 0.17;
      const ix = Math.round((s.x + s.fwdX * a + s.fwdZ * b - this.ox) / cc) & 255;
      const iz = Math.round((s.z + s.fwdZ * a - s.fwdX * b - this.oz) / cc) & 255;
      if (S[iz * 256 + ix] > 0) return true;
    }
    return false;
  }

  /** Undisturbed height at a fine node, on the triangles of the coarse mesh. */
  private baseAt(ix: number, iz: number): number {
    const H = this.host.heights, q = this.host.heightStep;
    const x0 = (ix >> 2) & 255, z0 = ((iz >> 2) & 255) << 8, x1 = (x0 + 1) & 255, z1 = (z0 + 256) & 65535;
    const fx = (ix & 3) * 0.25, fz = (iz & 3) * 0.25;
    const b = H[(z0 + x1) * q], c = H[(z1 + x0) * q];
    if (fx + fz <= 1) { const a = H[(z0 + x0) * q]; return a + (b - a) * fx + (c - a) * fz; }
    const d = H[(z1 + x1) * q];
    return d + (c - d) * (1 - fx) + (b - d) * (1 - fz);
  }

  private softAt(ix: number, iz: number): number {
    const S = this.host.soft;
    const x0 = (ix >> 2) & 255, z0 = ((iz >> 2) & 255) << 8, x1 = (x0 + 1) & 255, z1 = (z0 + 256) & 65535;
    const a = S[z0 + x0], b = S[z0 + x1], c = S[z1 + x0], d = S[z1 + x1];
    if (a === b && a === c && a === d) return a;
    const fx = (ix & 3) * 0.25, fz = (iz & 3) * 0.25;
    return (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + d * fx) * fz;
  }

  /** A wheel that has not moved since its last stamp cannot change anything. */
  private asleep(slot: WheelSlot, s: WheelSoilStamp): boolean {
    const a = s.arcC!, key = a[4] + a[6] * 3 + a[8] * 5 + s.fwdX * 0.1;
    const still = Math.abs(slot.x - s.hubX!) + Math.abs(slot.z - s.hubZ!) < 4e-4 && slot.y - s.hubY! < 2e-4 && Math.abs(slot.key - key) < 4e-4;
    if (still) return true;
    slot.x = s.hubX!; slot.y = s.hubY!; slot.z = s.hubZ!; slot.key = key;
    return false;
  }

  private buildOutline(s: WheelSoilStamp): void {
    const R = s.tireRadiusM ?? 0.41;
    if (!s.arcC || !s.arcL || !s.arcR) { this.tabL.fill(ROUND); this.tabC.fill(ROUND); this.tabR.fill(ROUND); return; }
    this.outlineTable(this.tabL, s.arcL, R);
    this.outlineTable(this.tabC, s.arcC, R);
    this.outlineTable(this.tabR, s.arcR, R);
  }

  /** Resamples the polar contact radius (R - indent) to depth-below-hub over s in [-R, R]. */
  private outlineTable(tab: Float32Array, arc: Float32Array, R: number): void {
    tab.fill(ROUND);
    const step = (2 * R) / TAB, inv = 1 / step;
    let s0 = 0, y0 = 0;
    for (let k = 0; k <= ARC_FINE; k++) {
      const r = R - sampleArc(arc, k / 3);
      const s1 = r * FINE_SIN[k], y1 = r * FINE_COS[k];
      if (k > 0 && s1 > s0) {
        for (let j = Math.max(0, Math.ceil((s0 + R) * inv)); j <= TAB; j++) {
          const sj = j * step - R;
          if (sj > s1) break;
          tab[j] = y0 + ((y1 - y0) * (sj - s0)) / (s1 - s0);
        }
      }
      s0 = s1; y0 = y1;
    }
  }

  /** Presses the tyre underside into the soil; returns the summed height removed (m x cells). */
  private carve(s: WheelSoilStamp, shiftX: number, shiftZ: number): number {
    const c = this.cell, D = this.disp, H = this.host;
    const R = s.tireRadiusM ?? 0.41, hw = s.tireWidthM * 0.5;
    const free = s.arcC === undefined, crown = R + 0.005, crown2 = crown * crown;
    const ux = s.upX ?? 0, uy = s.upY ?? 1, uz = s.upZ ?? 0;
    const fx = s.fX ?? s.fwdX, fy = s.fY ?? 0, fz = s.fZ ?? s.fwdZ;
    const lx = uy * fz - uz * fy, ly = uz * fx - ux * fz, lz = ux * fy - uy * fx;
    const hx = (s.hubX ?? s.x) + shiftX, hz = (s.hubZ ?? s.z) + shiftZ;
    const rg = H.range();
    let hy: number;
    if (free) {
      const ix = Math.round((hx - this.ox) / c), iz = Math.round((hz - this.oz) / c);
      if (ix < rg.x0 || iz < rg.z0 || ix > rg.x1 || iz > rg.z1) return 0;
      hy = this.baseAt(ix, iz) - Math.min(s.sinkageM, this.softAt(ix, iz)) + R;
    } else hy = s.hubY! + (shiftX * fx + shiftZ * fz) * fy;

    const det = fx * lz - lx * fz;
    if (Math.abs(det) < 0.2) return 0;
    const inv = 1 / det, n0 = R - (s.deflectionM ?? 0.03);
    const wall = H.style(s.x, s.z).wall;
    const edge = hw * 1.02 + (s.deflectionM ?? 0) * 0.3;
    const reachS = R * 0.97, reachL = edge + 0.02 + Math.min(0.16, (s.sinkageM + 0.02) / wall);
    // Behind the lowest point a rolling wheel only passes over what its front half has pressed already, unless it is
    // digging in; every third pressing covers the whole footprint.
    const roll = free || (this.turn = (this.turn + 1) % 3) === 0 ? 0 : s.rollSpeedMs ?? 0;
    const sMin = roll > 0.3 ? -0.14 : -reachS, sMax = roll < -0.3 ? 0.14 : reachS;
    const sMid = (sMin + sMax) / 2, sHalf = (sMax - sMin) / 2;
    const ex = Math.abs(fx) * sHalf + Math.abs(lx) * reachL, ez = Math.abs(fz) * sHalf + Math.abs(lz) * reachL;
    const cx = hx - ux * n0 - this.ox, cz = hz - uz * n0 - this.oz;
    const mx = cx + fx * sMid, mz = cz + fz * sMid;
    const ix0 = Math.max(rg.x0, Math.ceil((mx - ex) / c)), ix1 = Math.min(rg.x1, Math.floor((mx + ex) / c));
    const iz0 = Math.max(rg.z0, Math.ceil((mz - ez) / c)), iz1 = Math.min(rg.z1, Math.floor((mz + ez) / c));
    const toTab = TAB / (2 * R), latOff = 0.38 * s.tireWidthM;
    const L = this.tabL, C = this.tabC, Q = this.tabR, slurry = H.slurry;
    let dug = 0;

    for (let iz = iz0; iz <= iz1; iz++) {
      const row = (iz & FS_MASK) * FS_N, qz = iz * c - cz;
      for (let ix = ix0; ix <= ix1; ix++) {
        const qx = ix * c - cx;
        const sn = (qx * lz - qz * lx) * inv;
        if (sn > sMax || sn < sMin) continue;
        const lat = (qz * fx - qx * fz) * inv, al = lat < 0 ? -lat : lat;
        if (al > reachL) continue;
        const soft = this.softAt(ix, iz);
        if (soft <= 0) continue;
        const i = row + (ix & FS_MASK), cur = D[i];
        if (cur <= -soft) continue;

        // Undeformed section: slightly crowned tread with rounded shoulders, lug tips included.
        const w = (al < edge ? al : edge) / hw;
        let r2 = crown2;
        if (w > 0.6) { const r = crown - (w - 0.6) * (w - 0.6) * 0.14; r2 = r * r; }
        let n = r2 > sn * sn ? Math.sqrt(r2 - sn * sn) : 0;
        if (!free) {
          const t = (sn + R) * toTab, j = Math.min(TAB - 1, t | 0), k = t - j;
          const nc = C[j] + (C[j + 1] - C[j]) * k;
          if (nc < 1) {
            const nl = L[j] + (L[j + 1] - L[j]) * k, nr = Q[j] + (Q[j + 1] - Q[j]) * k;
            const q = Math.max(-1.3, Math.min(1.3, lat / latOff));
            const flat = nl < 1 && nr < 1 ? nc + (nl - nr) * 0.5 * q + ((nl + nr) * 0.5 - nc) * q * q : nc;
            if (flat < n) n = flat;
          }
        }
        let y = hy + fy * sn + ly * lat - uy * n;
        if (al > edge) y += (al - edge) * wall;
        const d = y - this.baseAt(ix, iz);
        if (d >= cur - 5e-5) continue;
        const next = d < -soft ? -soft : d;
        dug += cur - next;
        this.write(i, ix, iz, next);
        if (next < -0.004) {
          H.onCarved?.(ix, iz);
          if (slurry && slurry[(((iz >> 2) & 255) << 8) + ((ix >> 2) & 255)] > 0) this.markFlow(ix, iz);
        }
      }
    }
    return dug;
  }

  /** Piles the displaced soil up beside the rut and, bulldozed, in front of the wheel. */
  private heap(s: WheelSoilStamp, volume: number): void {
    const c = this.cell, D = this.disp, H = this.host, st = H.style(s.x, s.z);
    if (st.heap <= 0) return;
    const R = s.tireRadiusM ?? 0.41;
    const fx = s.fwdX, fz = s.fwdZ, lx = fz, lz = -fx;
    const cx = (s.hubX ?? s.x) - this.ox, cz = (s.hubZ ?? s.z) - this.oz;
    const z = Math.min(s.sinkageM, 0.4), edge = s.tireWidthM * 0.51 + z / st.wall + 0.015;
    const band = st.band, press = z + (s.deflectionM ?? 0.03), contact = Math.min(R, 0.03 + Math.sqrt(Math.max(0, 2 * R * press - press * press)));
    const slip = Math.min(1, Math.abs(s.slipRatio)), scrub = Math.max(-1, Math.min(1, (s.latVelMs ?? 0) * 0.7));
    const dir = (s.rollSpeedMs ?? 1) < -0.05 ? -1 : 1;
    const reachS = R + 0.2, reachL = edge + band;
    const ex = Math.abs(fx) * reachS + Math.abs(lx) * reachL, ez = Math.abs(fz) * reachS + Math.abs(lz) * reachL;
    const rg = H.range();
    const ix0 = Math.max(rg.x0, Math.ceil((cx - ex) / c)), ix1 = Math.min(rg.x1, Math.floor((cx + ex) / c));
    const iz0 = Math.max(rg.z0, Math.ceil((cz - ez) / c)), iz1 = Math.min(rg.z1, Math.floor((cz + ez) / c));
    const cap = Math.min(st.bermMax, 0.015 + z * 0.75);
    let n = 0, sum = 0;
    for (let iz = iz0; iz <= iz1; iz++) {
      const row = (iz & FS_MASK) * FS_N, qz = iz * c - cz;
      for (let ix = ix0; ix <= ix1; ix++) {
        const qx = ix * c - cx, sn = (qx * fx + qz * fz) * dir, lat = qx * lx + qz * lz, al = Math.abs(lat);
        if (al > reachL || sn > reachS || sn < -reachS) continue;
        let w = 0;
        if (al > edge) {
          const t = (al - edge) / band;
          // Rises quickly beside the tyre and runs out gently; a wheel pushed sideways heaps on that side.
          w = 6.75 * t * (1 - t) * (1 - t) * Math.max(0.15, 1 + scrub * Math.sign(lat)) * (sn > -0.2 ? 1 : 0.35);
        } else if (sn > contact) {
          const t = (sn - contact) / 0.2;
          if (t < 1) w = 6.75 * t * (1 - t) * (1 - t) * (0.55 + slip * 0.35);
        } else if (sn < -contact && slip > 0.25) {
          const t = (-sn - contact) / 0.2;
          if (t < 1) w = 4 * t * (1 - t) * slip; // spinning throws soil out behind
        }
        if (w < 0.02 || n >= 1600) continue;
        const i = row + (ix & FS_MASK), d = D[i];
        if (d >= cap || this.softAt(ix, iz) <= 0.01) continue;
        // Lumpy rather than extruded; old ruts are not filled back in.
        w *= LUMPS[(iz & 63) * 64 + (ix & 63)] * (1 - Math.max(0, d) / cap) * (d < -0.03 ? 0.15 : 1);
        this.heapIdx[n] = i; this.heapIx[n] = ix; this.heapIz[n] = iz; this.heapW[n] = w;
        sum += w; n++;
      }
    }
    if (sum < 0.5) return;
    const k = (volume * st.heap) / sum;
    for (let a = 0; a < n; a++) {
      const i = this.heapIdx[a], add = k * this.heapW[a];
      if (add > 2e-5) this.write(i, this.heapIx[a], this.heapIz[a], Math.min(cap, D[i] + Math.min(add, 0.03)));
    }
    // Loose soil settles: crests round off a little with every shove, the wall the tyre has cut stays as it is.
    for (let a = 0; a < n; a++) {
      const i = this.heapIdx[a], d = D[i];
      if (d < 0.002) continue;
      const ix = this.heapIx[a], iz = this.heapIz[a], row = (iz & FS_MASK) * FS_N;
      const l = D[row + ((ix - 1) & FS_MASK)], r = D[row + ((ix + 1) & FS_MASK)];
      const u = D[((iz - 1) & FS_MASK) * FS_N + (ix & FS_MASK)], v = D[((iz + 1) & FS_MASK) * FS_N + (ix & FS_MASK)];
      // A deep neighbour counts as level ground, otherwise the berm would drain back into the rut.
      const next = d + (Math.max(l, 0) + Math.max(r, 0) + Math.max(u, 0) + Math.max(v, 0) - 4 * d) * st.settle;
      if (Math.abs(next - d) > 1e-4) this.write(i, ix, iz, next);
    }
  }

  // --- slurry ---------------------------------------------------------------

  private readonly flowing = new Uint8Array(FS_TILES * FS_TILES);
  private readonly flowTime = new Float64Array(FS_TILES * FS_TILES);
  private flowCount = 0;
  private flowCursor = 0;
  private flowClock = 0;
  /** Added to the liquidity of every soil that can flow at all, 0..1 (rain). */
  rainSoak = 0;

  private markFlow(ix: number, iz: number): void {
    const t = ((iz & FS_MASK) >> 5) * FS_TILES + ((ix & FS_MASK) >> 5);
    if (this.flowing[t]) return;
    this.flowing[t] = 1;
    this.flowTime[t] = this.flowClock;
    this.flowCount++;
  }

  /**
   * Very wet ground sinks back into the ruts: soil moves from high to low cells wherever the slope is steeper than the
   * slurry can hold. A few tiles per frame, only where something has been pressed in, and never under a wheel.
   */
  flow(dt: number): void {
    const S = this.host.slurry;
    if (!S || dt <= 0) return;
    this.flowClock += Math.min(dt, 0.1);
    if (this.flowCount === 0) return;
    const total = FS_TILES * FS_TILES;
    for (let seen = 0, done = 0; seen < total && done < FLOW_TILES; seen++) {
      this.flowCursor = (this.flowCursor + 1) % total;
      if (!this.flowing[this.flowCursor]) continue;
      const step = this.flowClock - this.flowTime[this.flowCursor];
      if (step < 0.05) continue;
      this.flowTime[this.flowCursor] = this.flowClock;
      done++;
      if (!this.flowTile(this.flowCursor, Math.min(step, FLOW_STEP), S)) {
        this.flowing[this.flowCursor] = 0;
        this.flowCount--;
      }
    }
  }

  private flowTile(tile: number, dt: number, S: Float32Array): boolean {
    const D = this.disp, rg = this.host.range(), c = this.cell;
    // World-side indices of this wrapped tile.
    const wrap = (t: number, lo: number) => lo + (((t * FS_TILE - lo) % FS_N) + FS_N) % FS_N;
    let ix0 = wrap(tile % FS_TILES, rg.x0), iz0 = wrap((tile / FS_TILES) | 0, rg.z0);
    if (ix0 > rg.x1) ix0 -= FS_N;
    if (iz0 > rg.z1) iz0 -= FS_N;
    const xa = Math.max(ix0, rg.x0), xb = Math.min(ix0 + FS_TILE - 1, rg.x1 - 1);
    const za = Math.max(iz0, rg.z0), zb = Math.min(iz0 + FS_TILE - 1, rg.z1 - 1);
    const rate = (FLOW_SPEED * dt) / (c * c);
    // Wheels whose footprint reaches into this tile
    let near = 0;
    for (let k = 0; k < 4; k++) {
      const w = this.slots[k], wx = (w.fromX - this.ox) / c, wz = (w.fromZ - this.oz) / c;
      if (w.hasFrom && wx > xa - 13 && wx < xb + 13 && wz > za - 13 && wz < zb + 13) near |= 1 << k;
    }
    let moved = 0;
    for (let iz = za; iz <= zb; iz++) {
      const row = (iz & FS_MASK) * FS_N, down = ((iz + 1) & FS_MASK) * FS_N, sr = ((iz >> 2) & 255) << 8;
      for (let ix = xa; ix <= xb; ix++) {
        let s = S[sr + ((ix >> 2) & 255)];
        if (s <= 0) continue;
        s = Math.min(1, s + GROUND.wet * 0.25);
        const i = row + (ix & FS_MASK), r = row + ((ix + 1) & FS_MASK), b = down + (ix & FS_MASK);
        const d = D[i], ex = d - D[r], ez = d - D[b];
        // Holds a wall while it is stiff and almost nothing once it is liquid.
        const hold = c * (FLOW_HOLD + (1 - s) * 1.1), k = rate * s * s;
        const fx = ex > hold ? (ex - hold) * k : ex < -hold ? (ex + hold) * k : 0;
        const fz = ez > hold ? (ez - hold) * k : ez < -hold ? (ez + hold) * k : 0;
        if (fx === 0 && fz === 0) continue;
        if (near && this.underWheel(ix, iz, near)) continue;
        if (fx !== 0 && S[sr + (((ix + 1) >> 2) & 255)] > 0) { D[r] += fx; D[i] -= fx; }
        if (fz !== 0 && S[(((iz + 1) >> 2) & 255) * 256 + ((ix >> 2) & 255)] > 0) { D[b] += fz; D[i] -= fz; }
        const m = Math.abs(fx) + Math.abs(fz);
        if (m > moved) moved = m;
      }
    }
    if (moved > 0) {
      const H = this.half;
      for (let iz = za; iz <= zb + 1; iz++) {
        const row = (iz & FS_MASK) * FS_N;
        for (let ix = xa; ix <= xb + 1; ix++) { const i = row + (ix & FS_MASK), d = D[i]; if (d !== 0) H[i] = THREE.DataUtils.toHalfFloat(d); }
      }
      this.touch(xa, za); this.touch(xb + 1, za); this.touch(xa, zb + 1); this.touch(xb + 1, zb + 1);
    }
    // Soil that crossed the border wakes the next tile.
    if (moved > 1e-5) {
      if (xb === ix0 + FS_TILE - 1) this.markFlow(xb + 1, iz0);
      if (zb === iz0 + FS_TILE - 1) this.markFlow(ix0, zb + 1);
      if (ix0 - 1 >= rg.x0) this.markFlow(ix0 - 1, iz0);
      if (iz0 - 1 >= rg.z0) this.markFlow(ix0, iz0 - 1);
    }
    return moved > 2e-6 * (dt / FLOW_STEP);
  }

  private touch(ix: number, iz: number): void {
    this.dirty[((iz & FS_MASK) >> 5) * FS_TILES + ((ix & FS_MASK) >> 5)] = 1;
    this.anyDirty = true;
  }

  private underWheel(ix: number, iz: number, mask: number): boolean {
    const x = this.ox + ix * this.cell, z = this.oz + iz * this.cell;
    for (let k = 0; k < 4; k++) {
      const w = this.slots[k];
      if (mask & (1 << k) && Math.abs(x - w.fromX) < 0.5 && Math.abs(z - w.fromZ) < 0.5) return true;
    }
    return false;
  }

  // --- drawing --------------------------------------------------------------

  /** Full-resolution mesh that stands in for the coarse one around the vehicle. */
  createPatch(material: THREE.Material): THREE.Mesh {
    const n = FS_PATCH * FS_SUB, st = n + 1;
    const pos = new Float32Array(st * st * 3);
    for (let i = 0; i < st * st; i++) { pos[i * 3] = i % st; pos[i * 3 + 1] = Math.floor(i / st); }
    const idx = new Uint32Array(n * n * 6);
    let o = 0;
    for (let z = 0; z < n; z++) {
      for (let x = 0; x < n; x++) {
        const a = z * st + x;
        idx[o++] = a; idx[o++] = a + st; idx[o++] = a + 1; idx[o++] = a + 1; idx[o++] = a + st; idx[o++] = a + st + 1;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const m = new THREE.Mesh(g, material);
    m.receiveShadow = true;
    m.frustumCulled = false; // always at the vehicle
    m.visible = false;
    m.name = 'FineSoil';
    this.patchMesh = m;
    return m;
  }

  private lastMove = 0;

  /** Follows the wheels. `ox`/`oz` = coarse cell of the mesh origin, `max*` = coarse cells available from there. */
  movePatch(ox: number, oz: number, maxX: number, maxZ: number): void {
    if (!this.patchMesh) return;
    this.settle();
    const now = performance.now();
    this.flow((now - this.lastMove) / 1000);
    this.lastMove = now;
    let moved = this.patchStale;
    if (this.sumN > 0) {
      const cc = this.cell * FS_SUB;
      const px = Math.floor((this.sumX / this.sumN - this.ox) / cc - FS_PATCH / 2 + 0.5);
      const pz = Math.floor((this.sumZ / this.sumN - this.oz) / cc - FS_PATCH / 2 + 0.5);
      if (Math.abs(px - this.patchX) > 1 || Math.abs(pz - this.patchZ) > 1) { this.patchX = px; this.patchZ = pz; moved = true; }
      this.sumX = this.sumZ = this.sumN = 0;
    }
    if (this.anyDirty || moved) {
      this.patchStale = false;
      const rx = Math.max(0, Math.min(maxX - FS_PATCH, this.patchX - ox)), rz = Math.max(0, Math.min(maxZ - FS_PATCH, this.patchZ - oz));
      const cc = this.cell * FS_SUB, half = (FS_PATCH * cc) / 2;
      let on = this.patchMesh.visible && !moved;
      // Only worth drawing where something has been pressed in.
      for (let z = 0; z <= FS_PATCH * FS_SUB && !on; z += 2) {
        const row = (((oz + rz) * FS_SUB + z) & FS_MASK) * FS_N;
        for (let x = 0; x <= FS_PATCH * FS_SUB && !on; x += 2) on = this.disp[row + (((ox + rx) * FS_SUB + x) & FS_MASK)] !== 0;
      }
      this.patchMesh.visible = on;
      this.uniforms.uPatch.value.set(rx, rz);
      this.uniforms.uPatchCut.value.set(this.ox + (ox + rx) * cc + half, this.oz + (oz + rz) * cc + half, on ? half - 0.004 : -1);
    }
  }

  /** Marks the patch position as outdated (the coarse mesh scrolled underneath it). */
  invalidatePatch(): void { this.patchStale = true; }

  private readonly scratch = new Uint16Array(1 << 18);

  /** Sends changed tiles straight to the texture; must run before rendering, never inside it. */
  upload(renderer: THREE.WebGLRenderer): void {
    this.settle();
    if (!this.anyDirty) return;
    this.anyDirty = false;
    const handle = (renderer.properties.get(this.tex) as { __webglTexture?: WebGLTexture }).__webglTexture;
    if (!handle) { this.dirty.fill(0); this.tex.needsUpdate = true; return; }
    const gl = renderer.getContext() as WebGL2RenderingContext, d = this.dirty;
    renderer.state.bindTexture(gl.TEXTURE_2D, handle);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    for (let z = 0; z < FS_TILES; z++) {
      for (let x = 0; x < FS_TILES; x++) {
        if (!d[z * FS_TILES + x]) continue;
        let x1 = x + 1;
        while (x1 < FS_TILES && d[z * FS_TILES + x1]) x1++;
        d.fill(0, z * FS_TILES + x, z * FS_TILES + x1);
        const w = (x1 - x) * FS_TILE;
        for (let r = 0; r < FS_TILE; r++) {
          const o = (z * FS_TILE + r) * FS_N + x * FS_TILE;
          this.scratch.set(this.half.subarray(o, o + w), r * w);
        }
        gl.texSubImage2D(gl.TEXTURE_2D, 0, x * FS_TILE, z * FS_TILE, w, FS_TILE, gl.RED, gl.HALF_FLOAT, this.scratch);
        x = x1;
      }
    }
    renderer.state.unbindTexture();
  }

  dispose(): void {
    this.tex.dispose();
    this.patchMesh?.geometry.dispose();
  }
}
