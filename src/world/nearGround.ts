import * as THREE from 'three';
import { SOIL_PROFILES, type SurfaceType } from '../physics/terramechanics';
import type { GroundSample } from '../physics/tireContactTypes';
import { LAT_RANGE, treadPrints, TREADS, type TreadKind } from '../vehicles/treads';
import type { WheelSoilStamp } from '../physics/soilDeformationTypes';
import { TEX_PERIOD, fineVariant, type NearUniforms } from '../render/groundMaterial';
import { KERB } from './cityPlan';
import { MG_CELL, MG_N, type MidCell } from './midGround';
import { FS_SUB, FS_TILE, FineSoil, type SoilStyle } from './fineSoil';

/**
 * High-resolution ground that follows the vehicle through the open world.
 *
 * One toroidal height grid (18.75 cm cells, 48 m wide) is the single source of truth: the tyre solver
 * samples it and the GPU draws it, so what the wheels feel is exactly what is on screen. Ruts and berms live in a
 * 4.7 cm displacement layer on top (see FineSoil) that both sides read as well; they persist after the patch moved on.
 */
export const NG_N = 256;
export const NG_CELL = 0.1875;
const MASK = NG_N - 1;
const SUB = 4; // fine cells per lattice cell (the expensive terrain query runs on this 0.75 m lattice)
const LAT = SUB * NG_CELL;
// Lattice cache size: a power of two, larger than the 65 nodes in use. With the mid ring it is the ring itself.
const LAT_ALONE = 128;
const TILE = 8; // fine cells per upload tile = 1.5 m; the patch always moves in whole tiles
const TILES = NG_N / TILE;
const TREAD_N = 2048;
const TREAD_PER_CELL = TREAD_N / NG_N;
const TREAD_CELL = NG_CELL / TREAD_PER_CELL;
const PLACE_N = 1024; // which part of which tread lies where, see TREAD_PRINT_GLSL
const PLACE_CELL = (NG_N * NG_CELL) / PLACE_N;
const MAX_RUT_TILES = 6000;
const BLOCKS = 8;

/** Everything the open world knows about one ground point. Filled in place, never allocated. */
export interface NearBase {
  height: number;
  /** height of the coarse streamed mesh, used to weld the patch border to it */
  coarse: number;
  roadDist: number;
  roadHalfW: number;
  paved: number;
  dirtRoad: number;
  waterY: number;
  wet: number;
  dirt: number;
  grass: number;
  mud: number;
  sand: number;
  rock: number;
  snow: number;
  litter: number;
  /** 0 country .. 1 town: level ground, kerbs */
  urban: number;
  /** Town: signed distance to the kerb (m), negative on the road */
  gap: number;
  /** Town: 1 where the ground beside the road is paved */
  hard: number;
  /** Up to 0.45: how hard the snow is trodden (thinner loose layer, bluish). Above 0.5: bare ice, hardly any grip. */
  ice?: number;
}
export type NearEvaluator = (x: number, z: number, out: NearBase) => void;

const FIELDS = 20;
const F_URBAN = 15, F_GAP = 16, F_HARD = 17, F_ICE = 18;
/** last field: height of the mid ring's vertex */
const F_MID = 19;
const SURFACES: SurfaceType[] = ['asphalt', 'packed_dirt', 'grass', 'mud', 'sand', 'rock', 'snow', 'forest_soil', 'water_bed', 'gravel', 'ice'];
const S_ASPHALT = 0, S_DIRT = 1, S_GRASS = 2, S_MUD = 3, S_SAND = 4, S_ROCK = 5, S_SNOW = 6, S_LITTER = 7, S_WATER = 8, S_ICE = 10;

/** Deepest rut per surface (same limits as the sinkage model) and how the soil piles up beside the tyre. */
const SOFT = SURFACES.map((n, i) => (i === S_ASPHALT || i === S_ROCK || i === S_ICE ? 0 : SOIL_PROFILES[n].maxSinkage));
const STYLES: SoilStyle[] = SURFACES.map(() => ({ heap: 0.25, bermMax: 0.03, wall: 1.6, band: 0.22, settle: 0.1 }));
STYLES[S_MUD] = { heap: 0.55, bermMax: 0.14, wall: 1.9, band: 0.21, settle: 0.06 };
STYLES[S_SAND] = { heap: 0.75, bermMax: 0.10, wall: 0.95, band: 0.27, settle: 0.15 };
STYLES[S_SNOW] = { heap: 0.42, bermMax: 0.12, wall: 2.6, band: 0.3, settle: 0.17 };
STYLES[S_LITTER] = { heap: 0.4, bermMax: 0.05, wall: 1.4, band: 0.22, settle: 0.08 };

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
function hash(ix: number, iz: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  let fx = x - ix, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

export function byteTexture(size: number, channels: 2 | 4, linear: boolean): THREE.DataTexture {
  const t = new THREE.DataTexture(
    new Uint8Array(size * size * channels), size, size,
    channels === 4 ? THREE.RGBAFormat : THREE.RGFormat, THREE.UnsignedByteType
  );
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = linear ? THREE.LinearFilter : THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

const scratchF = new Float32Array(NG_N * NG_N * 2);
const scratchB = new Uint8Array(1 << 20);

/**
 * Sends one rectangle to the GPU. renderer.copyTextureToTexture() reads GL state back on every call, which waits
 * for the GPU to go idle and cost up to 600 ms per frame while driving; this path never reads anything back.
 */
export function uploadRect(renderer: THREE.WebGLRenderer, t: THREE.DataTexture, x: number, y: number, w: number, h: number): void {
  const handle = (renderer.properties.get(t) as { __webglTexture?: WebGLTexture }).__webglTexture;
  if (!handle) { t.needsUpdate = true; return; }
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const size = t.image.width, ch = t.format === THREE.RGBAFormat ? 4 : 2, isFloat = t.type === THREE.FloatType;
  const src = t.image.data as unknown as Float32Array, dst = (isFloat ? scratchF : scratchB) as Float32Array;
  const maxRows = Math.max(1, Math.floor(dst.length / (w * ch)));
  renderer.state.bindTexture(gl.TEXTURE_2D, handle);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  for (let r = 0; r < h; r += maxRows) {
    const rows = Math.min(maxRows, h - r);
    for (let k = 0; k < rows; k++) {
      const o = ((y + r + k) * size + x) * ch;
      dst.set(src.subarray(o, o + w * ch), k * w * ch);
    }
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y + r, w, rows, ch === 4 ? gl.RGBA : gl.RG, isFloat ? gl.FLOAT : gl.UNSIGNED_BYTE, dst);
  }
  renderer.state.unbindTexture();
}

/**
 * Triangles of one B x B block. Blocks further from the vehicle use every 2nd or 4th vertex; along the block border
 * all vertices are kept, so neighbouring levels share their edges and no cracks open.
 */
export function blockIndex(x0: number, z0: number, B: number, step: number, N = NG_N): number[] {
  const last = N - 1, idx: number[] = [], x1 = Math.min(last, x0 + B), z1 = Math.min(last, z0 + B);
  const v = (x: number, z: number) => Math.min(z, last) * N + Math.min(x, last);
  if (step === 1) {
    for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) idx.push(v(x, z), v(x, z + 1), v(x + 1, z), v(x + 1, z), v(x, z + 1), v(x + 1, z + 1));
    return idx;
  }
  for (let z = z0; z < z0 + B; z += step) {
    for (let x = x0; x < x0 + B; x += step) {
      const c = v(x + step / 2, z + step / 2);
      // Walks the cell outline counter-clockwise seen from above and fans it around the centre.
      const side = (ax: number, az: number, dx: number, dz: number, border: boolean) => {
        const n = border ? step : 1, l = step / n;
        for (let k = 0; k < n; k++) {
          const a = v(ax + dx * l * k, az + dz * l * k), b = v(ax + dx * l * (k + 1), az + dz * l * (k + 1));
          if (a !== b) idx.push(c, a, b);
        }
      };
      side(x, z, 0, 1, x === x0);
      side(x, z + step, 1, 0, z + step === z0 + B);
      side(x + step, z + step, 0, -1, x + step === x0 + B);
      side(x + step, z, -1, 0, z === z0);
    }
  }
  return idx;
}

export class NearGround {
  readonly uniforms: NearUniforms;
  readonly mesh = new THREE.Group();
  private readonly blocks: THREE.Mesh[] = [];
  /** Lowest corner in fine cells; valid data covers [ox, ox + 255]. */
  ox = 0;
  oz = 0;
  ready = false;

  /** Shapes too sharp for the 0.75 m lattice: gets position, height and distance to the way, returns the height */
  detail: ((x: number, z: number, h: number, wayDist: number) => number) | null = null;
  private readonly live: Float32Array; // RG: undisturbed height, coarse height
  readonly fine: FineSoil;
  /** Gets every piece of track, for the picture seen from afar: from, to, tyre width, wear 0..1, depth */
  onTrack: ((x0: number, z0: number, x1: number, z1: number, width: number, worn: number, depth: number) => void) | null = null;
  private readonly soft = new Float32Array(NG_N * NG_N); // how far the soil can be pressed down
  private readonly slurry = new Float32Array(NG_N * NG_N);
  private readonly surf = new Uint8Array(NG_N * NG_N);
  private readonly waterY = new Float32Array(NG_N * NG_N);
  private readonly texH: THREE.DataTexture;
  private readonly texA = byteTexture(NG_N, 4, false);
  private readonly texB = byteTexture(NG_N, 4, false);
  private readonly texX = byteTexture(NG_N, 4, false); // ice, -, wet, trample
  private readonly tread = byteTexture(TREAD_N, 2, true); // imprint, mud smear
  private readonly place = byteTexture(PLACE_N, 4, true); // cos, sin along the tread, across, tread
  private readonly dA: Uint8Array;
  private readonly dB: Uint8Array;
  private readonly dX: Uint8Array;
  private readonly dT: Uint8Array;
  private readonly dP: Uint8Array;
  private readonly from = { x: 0, z: 0, turn: 0 };
  /** Where each own wheel printed last, and which place of the tread lay there */
  private readonly printed = [0, 1, 2, 3].map(() => ({ x: 1e9, z: 1e9, turn: 0 }));

  private readonly latN: number;
  private readonly lattice: Float32Array;
  private readonly latX: Int32Array;
  private readonly latZ: Int32Array;
  private readonly base: NearBase = {
    height: 0, coarse: 0, roadDist: 0, roadHalfW: 0, paved: 0, dirtRoad: 0, waterY: 0, wet: 0,
    dirt: 0, grass: 0, mud: 0, sand: 0, rock: 0, snow: 0, litter: 0, urban: 0, gap: 0, hard: 0
  };

  /** Persistent ruts, keyed by world tile. Insertion order doubles as age for eviction. */
  private readonly ruts = new Map<string, Int16Array>();
  private readonly dirtyGround = new Uint8Array(TILES * TILES);
  private readonly dirtyBiome = new Uint8Array(TILES * TILES);
  private readonly dirtyTread = new Uint8Array(TILES * TILES);
  private fullUpload = true;
  private anyDirty = false;
  private scrolled = false;
  private lastFlush = 0;

  // sampleGround callers keep a few results alive at once, so results rotate through a small pool.
  private readonly pool: GroundSample[] = Array.from({ length: 16 }, () => ({
    height: 0, normal: new THREE.Vector3(0, 1, 0), surface: 'packed_dirt' as SurfaceType, waterDepth: 0, rutDepth: 0, soft: 0, disp: 0
  }));
  private poolIdx = 0;

  /**
   * `snowDepth`: how deep wheels can press into snow, relative to the deepest snow lane.
   * `layered`: mud thins out with its share of the ground like snow does, and wheels sink no deeper than the layer.
   * `ringed`: a MidGround continues this patch, so the border is welded to that instead of the terrain mesh.
   */
  constructor(private readonly evaluate: NearEvaluator, private readonly snowDepth = 1, private readonly ringed = false, private readonly layered = false) {
    const n = (this.latN = ringed ? MG_N : LAT_ALONE);
    if (ringed && MG_CELL !== LAT) throw new Error('The mid ring shares the lattice of the near patch');
    this.lattice = new Float32Array(n * n * FIELDS);
    this.latX = new Int32Array(n * n).fill(0x7fffffff);
    this.latZ = new Int32Array(n * n).fill(0x7fffffff);
    this.live = new Float32Array(NG_N * NG_N * 2);
    this.texH = new THREE.DataTexture(this.live, NG_N, NG_N, THREE.RGFormat, THREE.FloatType);
    this.texH.minFilter = this.texH.magFilter = THREE.NearestFilter;
    this.texH.needsUpdate = true;
    this.dA = this.texA.image.data as Uint8Array;
    this.dB = this.texB.image.data as Uint8Array;
    this.dX = this.texX.image.data as Uint8Array;
    this.dT = this.tread.image.data as Uint8Array;
    this.dP = this.place.image.data as Uint8Array;

    this.fine = new FineSoil(NG_CELL / FS_SUB, 0, 0, {
      heights: this.live,
      heightStep: 2,
      soft: this.soft,
      slurry: this.slurry,
      style: (x, z) => STYLES[this.surf[(Math.round(z / NG_CELL) & MASK) * NG_N + (Math.round(x / NG_CELL) & MASK)]],
      range: () => ({ x0: (this.ox + 18) * FS_SUB, z0: (this.oz + 18) * FS_SUB, x1: (this.ox + NG_N - 19) * FS_SUB, z1: (this.oz + NG_N - 19) * FS_SUB }),
      onCarved: (ix, iz) => {
        // Grass under the wheels stays flattened.
        const cx = (ix >> 2) & MASK, cz = (iz >> 2) & MASK, o = (cz * NG_N + cx) * 4 + 3;
        if (this.dX[o] === 255) return;
        this.dX[o] = 255;
        this.dirtyGround[(cz >> 3) * TILES + (cx >> 3)] = 1;
        this.anyDirty = true;
      }
    });

    this.uniforms = {
      ...this.fine.uniforms,
      uNO: { value: new THREE.Vector2() },
      uNTex: { value: new THREE.Vector2() },
      uNH: { value: this.texH },
      uNA: { value: this.texA },
      uNB: { value: this.texB },
      uNX: { value: this.texX },
      uTread: { value: this.tread },
      uTreadAt: { value: this.place },
      uPrint: { value: treadPrints() },
      uNRect: { value: new THREE.Vector3(0, 0, 0) }
    };

    const pos = new Float32Array(NG_N * NG_N * 3);
    for (let i = 0; i < NG_N * NG_N; i++) {
      pos[i * 3] = i & MASK;
      pos[i * 3 + 1] = i >> 8;
    }
    // Drawn as 8 x 8 blocks so everything beside and behind the camera is culled before the vertex stage.
    const attr = new THREE.BufferAttribute(pos, 3);
    const B = NG_N / BLOCKS;
    for (let bz = 0; bz < BLOCKS; bz++) {
      for (let bx = 0; bx < BLOCKS; bx++) {
        const ring = Math.min(bx, bz, BLOCKS - 1 - bx, BLOCKS - 1 - bz);
        const idx = blockIndex(bx * B, bz * B, B, ring === 0 ? 4 : ring === 1 ? 2 : 1);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', attr);
        geo.setIndex(idx);
        geo.boundingSphere = new THREE.Sphere(new THREE.Vector3((bx + 0.5) * B * NG_CELL, 0, (bz + 0.5) * B * NG_CELL), 1);
        const m = new THREE.Mesh(geo);
        m.receiveShadow = true;
        m.renderOrder = 1;
        this.blocks.push(m);
        this.mesh.add(m);
      }
    }
    this.mesh.visible = false;
    this.mesh.name = 'NearGround';
  }

  /** Also attaches the full-resolution patch that replaces the 18.75 cm mesh around the wheels. */
  set material(m: THREE.Material) {
    for (const b of this.blocks) b.material = m;
    this.mesh.add(this.fine.createPatch(fineVariant(m)));
  }

  /** Vertical extent of every block, for culling. */
  private updateBounds(): void {
    const B = NG_N / BLOCKS;
    this.blocks.forEach((m, i) => {
      const cx = this.ox + (i % BLOCKS) * B, cz = this.oz + ((i / BLOCKS) | 0) * B;
      let lo = Infinity, hi = -Infinity;
      for (let z = 0; z <= B; z += 4) {
        for (let x = 0; x <= B; x += 4) {
          const o = (((cz + Math.min(z, B - 1)) & MASK) * NG_N + ((cx + Math.min(x, B - 1)) & MASK)) * 2;
          lo = Math.min(lo, this.live[o], this.live[o + 1]);
          hi = Math.max(hi, this.live[o], this.live[o + 1]);
        }
      }
      const s = m.geometry.boundingSphere!;
      s.center.y = (lo + hi) / 2;
      s.radius = Math.hypot(B * NG_CELL * 0.71, (hi - lo) / 2) + 0.6;
    });
  }

  // --- streaming ------------------------------------------------------------

  /** Keeps the patch centred on (x, z). `reset` rebuilds everything (teleports). */
  recenter(x: number, z: number, reset = false): void {
    const half = NG_N / 2;
    const cx = Math.floor(x / NG_CELL) - half;
    const cz = Math.floor(z / NG_CELL) - half;
    if (reset || !this.ready || Math.abs(cx - this.ox) > half || Math.abs(cz - this.oz) > half) {
      this.latX.fill(0x7fffffff);
      if (this.ready) for (let tz = 0; tz < TILES; tz++) for (let tx = 0; tx < TILES; tx++) this.storeRuts(this.ox + tx * TILE, this.oz + tz * TILE);
      this.ox = Math.round(cx / TILE) * TILE;
      this.oz = Math.round(cz / TILE) * TILE;
      for (let tz = 0; tz < TILES; tz++) for (let tx = 0; tx < TILES; tx++) this.fillTile(this.ox + tx * TILE, this.oz + tz * TILE);
      this.dT.fill(0);
      this.dP.fill(0);
      this.fullUpload = true;
      this.ready = true;
      this.mesh.visible = true;
      this.placeMesh();
      return;
    }
    // One tile per axis per frame is enough for > 300 km/h and keeps the cost flat.
    if (Math.abs(cx - this.ox) >= TILE) {
      const dir = Math.sign(cx - this.ox), out = dir > 0 ? this.ox : this.ox + NG_N - TILE;
      for (let t = 0; t < TILES; t++) this.storeRuts(out, this.oz + t * TILE);
      this.ox += dir * TILE;
      const col = dir > 0 ? this.ox + NG_N - TILE : this.ox;
      for (let t = 0; t < TILES; t++) this.enterTile(col, this.oz + t * TILE);
      this.placeMesh();
    }
    if (Math.abs(cz - this.oz) >= TILE) {
      const dir = Math.sign(cz - this.oz), out = dir > 0 ? this.oz : this.oz + NG_N - TILE;
      for (let t = 0; t < TILES; t++) this.storeRuts(this.ox + t * TILE, out);
      this.oz += dir * TILE;
      const row = dir > 0 ? this.oz + NG_N - TILE : this.oz;
      for (let t = 0; t < TILES; t++) this.enterTile(this.ox + t * TILE, row);
      this.placeMesh();
    }
  }

  /** Switches the patch off; ruts are kept. The next recenter() must be a reset. */
  hide(): void {
    this.mesh.visible = false;
    this.uniforms.uNRect.value.z = 0;
  }

  private placeMesh(): void {
    const wx = this.ox * NG_CELL, wz = this.oz * NG_CELL;
    this.mesh.position.set(wx, 0, wz);
    this.mesh.updateMatrixWorld();
    this.uniforms.uNO.value.set(this.ox, this.oz);
    const mod = (v: number) => ((v % TEX_PERIOD) + TEX_PERIOD) % TEX_PERIOD;
    this.uniforms.uNTex.value.set(mod(wx), mod(wz));
    const half = (NG_N - 1) * 0.5 * NG_CELL;
    this.uniforms.uNRect.value.set(wx + half, wz + half, half * 0.98);
    this.updateBounds();
    this.fine.invalidatePatch();
  }

  /** Ruts of a tile that is about to leave the patch are kept for the way back. */
  private storeRuts(cx: number, cz: number): void {
    const key = `${cx / TILE},${cz / TILE}`, t = this.fine.saveTile(cx * FS_SUB, cz * FS_SUB);
    this.ruts.delete(key);
    if (!t) return;
    this.ruts.set(key, t);
    if (this.ruts.size > MAX_RUT_TILES) this.ruts.delete(this.ruts.keys().next().value as string);
  }

  private enterTile(cx: number, cz: number): void {
    this.fillTile(cx, cz);
    const tx = ((cx & MASK) / TILE) | 0, tz = ((cz & MASK) / TILE) | 0;
    const i = tz * TILES + tx;
    this.dirtyGround[i] = this.dirtyBiome[i] = this.dirtyTread[i] = 1;
    this.anyDirty = this.scrolled = true;
    const n = TILE * TREAD_PER_CELL;
    for (let r = 0; r < n; r++) {
      const o = ((tz * n + r) * TREAD_N + tx * n) * 2;
      this.dT.fill(0, o, o + n * 2);
    }
    const m = PLACE_N / TILES;
    for (let r = 0; r < m; r++) { const o = ((tz * m + r) * PLACE_N + tx * m) * 4; this.dP.fill(0, o, o + m * 4); }
  }

  private node(lx: number, lz: number): number {
    const i = (lz & (this.latN - 1)) * this.latN + (lx & (this.latN - 1));
    const o = i * FIELDS;
    if (this.latX[i] !== lx || this.latZ[i] !== lz) {
      const b = this.base, L = this.lattice;
      b.ice = 0;
      this.evaluate(lx * LAT, lz * LAT, b);
      L[o] = b.height; L[o + 1] = b.coarse; L[o + 2] = b.roadDist; L[o + 3] = b.roadHalfW; L[o + 4] = b.paved;
      L[o + 5] = b.dirtRoad; L[o + 6] = b.waterY; L[o + 7] = b.wet; L[o + 8] = b.dirt; L[o + 9] = b.grass;
      L[o + 10] = b.mud; L[o + 11] = b.sand; L[o + 12] = b.rock; L[o + 13] = b.snow; L[o + 14] = b.litter;
      L[o + F_URBAN] = b.urban; L[o + F_GAP] = b.gap; L[o + F_HARD] = b.hard; L[o + F_ICE] = b.ice;
      this.latX[i] = lx;
      this.latZ[i] = lz;
      if (this.ringed) {
        const g = this.g;
        for (let k = 0; k < FIELDS; k++) g[k] = L[o + k];
        this.shape(lx * LAT, lz * LAT, g, g[4] > 0.5, false);
        this.kerb(g, LAT);
        L[o + F_MID] = g[0];
      }
    }
    return o;
  }

  private readonly g = new Float32Array(FIELDS);

  /** One vertex of the mid ring. Computing it also prepares the lattice the near patch will need here. */
  readonly describeMid = (lx: number, lz: number, out: MidCell): void => {
    const g = this.g, L = this.lattice, o = this.node(lx, lz);
    for (let k = 0; k < FIELDS; k++) g[k] = L[o + k];
    // Coverage instead of yes/no: at this spacing the kerb would otherwise be a staircase.
    const tarmac = g[4] > 0.5;
    const paved = g[F_URBAN] > 0.5 ? Math.max(clamp(0.5 - g[F_GAP] / LAT, 0, 1), g[F_HARD])
      : tarmac && g[2] > g[3] ? 1 : tarmac || g[5] < 0.05 ? clamp(0.5 - (g[2] - g[3]) / LAT, 0, 1) : 0;
    this.shape(lx * LAT, lz * LAT, g, tarmac, false);
    this.kerb(g, LAT);
    out.height = g[0];
    out.coarse = g[1];
    const q = ((1 - paved) * 255) / Math.max(1e-3, g[8] + g[9] + g[10] + g[11] + g[12] + g[13] + g[14]);
    out.a[0] = paved * 255; out.a[1] = g[8] * q; out.a[2] = g[9] * q; out.a[3] = g[10] * q;
    out.b[0] = g[11] * q; out.b[1] = g[12] * q; out.b[2] = g[13] * q; out.b[3] = g[14] * q;
    out.wet = clamp(g[7], 0, 1);
    out.ice = clamp(g[F_ICE], 0, 1);
  };

  private readonly f = new Float32Array(FIELDS);

  private fillTile(cx0: number, cz0: number): void {
    const L = this.lattice, f = this.f;
    const rut = this.ruts.get(`${cx0 / TILE},${cz0 / TILE}`) ?? null;
    this.fine.loadTile(cx0 * FS_SUB, cz0 * FS_SUB, rut);
    for (let bz = 0; bz < TILE; bz += SUB) {
      for (let bx = 0; bx < TILE; bx += SUB) {
        const lx = (cx0 + bx) / SUB, lz = (cz0 + bz) / SUB;
        const a = this.node(lx, lz), b = this.node(lx + 1, lz), c = this.node(lx, lz + 1), d = this.node(lx + 1, lz + 1);
        for (let sz = 0; sz < SUB; sz++) {
          const v = sz / SUB;
          for (let sx = 0; sx < SUB; sx++) {
            const u = sx / SUB;
            const wa = (1 - u) * (1 - v), wb = u * (1 - v), wc = (1 - u) * v, wd = u * v;
            for (let k = 0; k < F_MID; k++) f[k] = L[a + k] * wa + L[b + k] * wb + L[c + k] * wc + L[d + k] * wd;
            // The border meets the triangles of the ring, not a smooth surface through its vertices.
            if (this.ringed) {
              const ha = L[a + F_MID], hb = L[b + F_MID], hc = L[c + F_MID], hd = L[d + F_MID];
              f[1] = u + v <= 1 ? ha + (hb - ha) * u + (hc - ha) * v : hd + (hc - hd) * (1 - u) + (hb - hd) * (1 - v);
            }
            const mid = ((bz + sz) * FS_SUB) * FS_TILE + (bx + sx) * FS_SUB;
            this.writeCell(cx0 + bx + sx, cz0 + bz + sz, f, rut !== null && rut[mid] < -40);
          }
        }
      }
    }
  }

  /**
   * Turns the interpolated ground description into the ground itself: lumps, wheel tracks, potholes. Changes `f` in
   * place. Without `fine` only what a 0.75 m grid can carry is added.
   */
  private shape(x: number, z: number, f: Float32Array, paved: boolean, fine: boolean): void {
    if (paved) return;
    const wild = (1 - f[F_URBAN] * 0.92) * (1 - clamp(f[F_ICE], 0, 1));
    const dist = f[2], halfW = f[3], dirtRoad = f[5];
    const n1 = valueNoise(x * 0.27 + 11.3, z * 0.27) - 0.5;
    const n2 = valueNoise(x * 0.71, z * 0.71 + 7.7) - 0.5;
    const n3 = fine ? valueNoise(x * 1.9 + 3.1, z * 1.9) - 0.5 : 0;
    // Lumps fade in from the edge of the road; rougher ground gets sharper relief.
    const away = smooth(halfW + 0.2, halfW + 4.5, dist) * (1 - dirtRoad) * wild;
    const amp = 0.05 + f[9] * 0.03 + f[14] * 0.05 + f[12] * 0.13 + f[10] * 0.05;
    f[0] += away * amp * (n1 * 1.7 + n2 * 1.1 + n3 * (0.35 + f[12] * 0.9));
    if (dirtRoad > 0.05) {
      // Two worn wheel tracks with a grassy crown, potholes and the odd puddle.
      const track = fine ? Math.exp(-(((dist - 0.88) / 0.3) ** 2)) : 0.25;
      const hole = smooth(0.24, 0.44, n1) * 0.075 + smooth(0.2, 0.42, n2) * 0.03;
      f[0] += dirtRoad * (-0.055 * track - hole + 0.02 * n3 + 0.02 * Math.exp(-((dist / 0.45) ** 2)));
      const crown = Math.exp(-((dist / 0.5) ** 2)) * smooth(-0.25, 0.2, n2);
      const verge = smooth(halfW * 0.72, halfW, dist);
      const keep = 1 - dirtRoad * (1 - verge);
      f[9] = f[9] * keep + dirtRoad * crown * 0.75;
      f[14] *= keep;
      f[8] = Math.max(f[8], dirtRoad * (1 - crown * 0.7));
      const puddle = dirtRoad * smooth(0.27, 0.42, n1);
      f[7] = Math.max(f[7], puddle * 0.95);
      f[10] = Math.max(f[10], puddle * 0.9);
    }
  }

  /** Steps up from the road to the pavement, half a cell late so that the ground never shows above the gutter. */
  private kerb(f: Float32Array, cell: number): void {
    const u = f[F_URBAN];
    if (u > 0.01 && f[F_GAP] > cell * 0.9) f[0] += KERB * smooth(0.3, 0.7, u);
  }

  private writeCell(cx: number, cz: number, f: Float32Array, flattened: boolean): void {
    const i = (cz & MASK) * NG_N + (cx & MASK);
    const x = cx * NG_CELL, z = cz * NG_CELL;
    const coarse = f[1], waterY = f[6];
    // The lattice is too coarse for the kerb line; the distance to the road, which varies linearly, is not.
    const town = f[F_URBAN] > 0.5;
    const paved = town ? (f[F_GAP] <= 0 || f[F_HARD] > 0.5 ? 1 : 0) : f[4] > 0.98 || (f[4] > 0.02 && f[2] <= f[3]) ? 1 : 0;
    this.shape(x, z, f, paved === 1, true);
    this.kerb(f, NG_CELL);
    if (this.detail) f[0] = this.detail(x, z, f[0], f[2]);
    const h = f[0], wet = f[7], dirt = f[8], grass = f[9], mud = f[10], sand = f[11], rock = f[12], snow = f[13], litter = f[14];

    const sum = Math.max(1e-3, dirt + grass + mud + sand + rock + snow + litter);
    const q = ((1 - paved) * 255) / sum;
    const a = i * 4;
    this.dA[a] = paved * 255; this.dA[a + 1] = dirt * q; this.dA[a + 2] = grass * q; this.dA[a + 3] = mud * q;
    this.dB[a] = sand * q; this.dB[a + 1] = rock * q; this.dB[a + 2] = snow * q; this.dB[a + 3] = litter * q;

    let s = S_DIRT, best = dirt;
    if (grass > best) { s = S_GRASS; best = grass; }
    if (mud > best * 0.8) { s = S_MUD; best = mud; }
    if (sand > best) { s = S_SAND; best = sand; }
    if (rock > best) { s = S_ROCK; best = rock; }
    if (snow > best) { s = S_SNOW; best = snow; }
    if (litter > best) { s = S_LITTER; best = litter; }
    const ice = clamp(f[F_ICE], 0, 1);
    if (ice > 0.5) s = S_ICE;
    if (paved) s = S_ASPHALT;
    else if (waterY > h + 0.05) s = S_WATER;

    this.surf[i] = s;
    // Snow thins out towards its edge, so ruts run out there instead of ending in a step.
    this.soft[i] = s === S_SNOW ? SOFT[s] * this.snowDepth * smooth(0.4, 0.95, snow / sum) * (1 - ice * 2) : this.layered && s === S_MUD ? SOFT[s] * smooth(0.25, 0.85, mud / sum) : SOFT[s];
    this.slurry[i] = s === S_MUD ? 0.75 * smooth(0.6, 0.86, wet) : 0;
    this.waterY[i] = waterY;
    this.live[i * 2] = h;
    this.live[i * 2 + 1] = coarse;
    this.dX[a] = ice * 255;
    this.dX[a + 1] = 0;
    this.dX[a + 2] = clamp(wet, 0, 1) * 255;
    this.dX[a + 3] = flattened ? 255 : 0;
  }

  // --- queries --------------------------------------------------------------

  contains(x: number, z: number): boolean {
    const u = x / NG_CELL - this.ox, v = z / NG_CELL - this.oz;
    // The outer ring is blended towards the coarse mesh for drawing, so it is not used for contact.
    return this.ready && u > 18 && v > 18 && u < NG_N - 19 && v < NG_N - 19;
  }

  /** Same triangles as the GPU mesh. Caller must have checked contains(). */
  sample(x: number, z: number, outNormal?: THREE.Vector3): GroundSample {
    const u = x / NG_CELL, v = z / NG_CELL;
    const ix = Math.floor(u), iz = Math.floor(v);
    const fx = u - ix, fz = v - iz;
    const x0 = ix & MASK, x1 = (ix + 1) & MASK, z0 = (iz & MASK) * NG_N, z1 = ((iz + 1) & MASK) * NG_N;
    const H = this.live;
    const h00 = H[(z0 + x0) * 2], h10 = H[(z0 + x1) * 2], h01 = H[(z1 + x0) * 2], h11 = H[(z1 + x1) * 2];
    const disp = this.fine.sample(x, z);
    const height = disp + (fx + fz <= 1
      ? h00 + (h10 - h00) * fx + (h01 - h00) * fz
      : h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz));
    const s = this.pool[(this.poolIdx = (this.poolIdx + 1) & 15)];
    const n = outNormal ?? s.normal;
    // Bilinear gradient of the undisturbed ground: continuous along the direction of travel, and free of the noise the
    // walls of the tyre's own imprint would add. The solver reads rut shapes from the heights.
    const dx = (h10 - h00) * (1 - fz) + (h11 - h01) * fz;
    const dz = (h01 - h00) * (1 - fx) + (h11 - h10) * fx;
    const inv = 1 / Math.sqrt(dx * dx + dz * dz + NG_CELL * NG_CELL);
    n.set(-dx * inv, NG_CELL * inv, -dz * inv);
    s.normal = n;
    const near = (fz < 0.5 ? z0 : z1) + (fx < 0.5 ? x0 : x1);
    s.height = height;
    s.surface = SURFACES[this.surf[near]];
    s.waterDepth = Math.max(0, this.waterY[near] - height);
    s.rutDepth = disp < 0 ? -disp : 0;
    const S = this.soft;
    s.soft = (S[z0 + x0] * (1 - fx) + S[z0 + x1] * fx) * (1 - fz) + (S[z1 + x0] * (1 - fx) + S[z1 + x1] * fx) * fz;
    s.disp = disp;
    s.wet = s.surface === 'mud' ? this.slurry[near] / 0.75 : undefined;
    if (this.layered) s.layer = s.surface === 'snow' || s.surface === 'mud' ? s.soft : undefined;
    return s;
  }

  // --- deformation ----------------------------------------------------------

  stamp(s: WheelSoilStamp): void {
    if (s.normalLoadN < 80 || !this.contains(s.x, s.z)) return;
    let x0 = s.prevX, z0 = s.prevZ;
    if (Math.hypot(s.x - x0, s.z - z0) > 1.4 || !this.contains(x0, z0)) { x0 = s.x; z0 = s.z; }
    this.fine.stamp(s);
    this.printTread(s, x0, z0);
  }

  private printTread(s: WheelSoilStamp, x0: number, z0: number): void {
    const cell = (Math.floor(s.z / NG_CELL) & MASK) * NG_N + (Math.floor(s.x / NG_CELL) & MASK);
    const surf = this.surf[cell];
    const slip = Math.min(1, Math.abs(s.slipRatio));
    // Tarmac only shows rubber from a sliding tyre or the mud the tyre brought along.
    const paved = surf === S_ASPHALT;
    const imprint = paved ? (slip > 0.35 && s.wheelSpeedMs + Math.hypot(s.x - x0, s.z - z0) / s.dt > 1.5 ? (slip - 0.35) * 1.1 : 0)
      : surf === S_ROCK ? 0 : surf === S_ICE ? 0.12 : 0.85;
    const smear = surf === S_MUD ? 0 : s.mudCoat;
    if (imprint < 0.02 && smear < 0.04) return;
    this.onTrack?.(x0, z0, s.x, s.z, s.tireWidthM, Math.max(imprint, smear * 0.8), Math.min(s.sinkageM, this.soft[cell]));

    // A crawling wheel moves less than a cell per step: it goes on from its last print
    const last = s.wheelIndex === undefined ? null : this.printed[s.wheelIndex], from = this.from;
    if (last) { from.x = last.x; from.z = last.z; from.turn = last.turn; }
    if (last && Math.hypot(s.x - last.x, s.z - last.z) < 0.5) { x0 = last.x; z0 = last.z; }
    const dx = s.x - x0, dz = s.z - z0, len = Math.hypot(dx, dz);
    if (len < TREAD_CELL * 0.5 && slip < 0.2) { if (last && last.x > 1e8) { last.x = x0; last.z = z0; } return; }
    if (last) { last.x = s.x; last.z = s.z; }
    const steps = Math.max(1, Math.ceil(len / TREAD_CELL));
    const halfW = s.tireWidthM * 0.5, latSteps = Math.ceil(halfW / (TREAD_CELL * 0.8));
    const lx = s.fwdZ, lz = -s.fwdX; // towards +X of the wheel
    const im = Math.min(1, imprint * (paved ? 1.5 : 1)) * 255, sm = smear * 220;
    for (let k = 0; k <= steps; k++) {
      const cx = x0 + (dx * k) / steps, cz = z0 + (dz * k) / steps;
      for (let j = -latSteps; j <= latSteps; j++) {
        const l = (j / latSteps) * halfW;
        const tx = Math.floor((cx + lx * l) / TREAD_CELL) & (TREAD_N - 1);
        const tz = Math.floor((cz + lz * l) / TREAD_CELL) & (TREAD_N - 1);
        const o = (tz * TREAD_N + tx) * 2;
        if (im > this.dT[o]) this.dT[o] = im;
        if (sm > this.dT[o + 1]) this.dT[o + 1] = sm;
        this.dirtyTread[(tz >> 6) * TILES + (tx >> 6)] = 1;
      }
    }

    // Which part of the tread lay on each spot. A sliding wheel wipes its own print
    const kind = Math.min(2, Math.max(0, s.tread ?? 0)) as TreadKind, repeat = s.repeatM ?? TREADS[kind].length, sharp = 1 - smooth(0.4, 1.0, slip) * 0.7;
    // The pattern goes on where the print it is added to ended, so it never jumps: not in bends, not when the wheel spins
    const on = (dx * s.fwdX + dz * s.fwdZ) / repeat, own = last && x0 === from.x && z0 === from.z;
    const turn = own ? (from.turn + on) % 1 : (this.phaseAt(x0, z0, s, kind, repeat) ?? (this.phaseAt(s.x, s.z, s, kind, repeat) ?? on) - on) + on;
    if (last) last.turn = turn;
    const rim = halfW + PLACE_CELL * 1.5, C = PLACE_CELL, len2 = Math.max(1e-9, len * len);
    const ix1 = Math.floor((Math.max(x0, s.x) + rim) / C), iz1 = Math.floor((Math.max(z0, s.z) + rim) / C);
    for (let iz = Math.floor((Math.min(z0, s.z) - rim) / C); iz <= iz1; iz++) for (let ix = Math.floor((Math.min(x0, s.x) - rim) / C); ix <= ix1; ix++) {
      const px = (ix + 0.5) * C, pz = (iz + 0.5) * C, q = clamp(((px - x0) * dx + (pz - z0) * dz) / len2, 0, 1);
      const ex = px - x0 - dx * q, ez = pz - z0 - dz * q, lat = ex * lx + ez * lz, a = Math.abs(lat);
      if (a > rim || Math.abs(ex * s.fwdX + ez * s.fwdZ) > C * 1.1) continue;
      const tx = ix & (PLACE_N - 1), tz = iz & (PLACE_N - 1), o = (tz * PLACE_N + tx) * 4, D = this.dP;
      // Beside the tyre only free ground is written, so that a neighbouring track keeps its print
      if (a > halfW && D[o + 3] !== 0) continue;
      const w = (turn + ((px - s.x) * s.fwdX + (pz - s.z) * s.fwdZ) / repeat) * Math.PI * 2;
      D[o] = 127.5 + 127 * Math.cos(w) * sharp;
      D[o + 1] = 127.5 + 127 * Math.sin(w) * sharp;
      D[o + 2] = clamp(lat / halfW / LAT_RANGE * 0.5 + 0.5, 0, 1) * 255;
      D[o + 3] = (kind + 1) * 50;
      this.dirtyTread[(tz >> 5) * TILES + (tx >> 5)] = 1;
    }
    this.anyDirty = true;
  }

  /** Which place of this tread is already printed here, null where there is none */
  private phaseAt(x: number, z: number, s: WheelSoilStamp, kind: TreadKind, repeat: number): number | null {
    const ix = Math.floor(x / PLACE_CELL), iz = Math.floor(z / PLACE_CELL), o = ((iz & (PLACE_N - 1)) * PLACE_N + (ix & (PLACE_N - 1))) * 4, D = this.dP;
    if (D[o + 3] !== (kind + 1) * 50) return null;
    const off = (x - (ix + 0.5) * PLACE_CELL) * s.fwdX + (z - (iz + 0.5) * PLACE_CELL) * s.fwdZ;
    return Math.atan2(D[o + 1] - 127.5, D[o] - 127.5) / (Math.PI * 2) + off / repeat;
  }

  /** Forget every rut and track and rebuild the visible patch. */
  clearRuts(): void {
    this.ruts.clear();
    if (!this.ready) return;
    this.fine.clear();
    for (let i = 0; i < NG_N * NG_N; i++) this.dX[i * 4 + 3] = 0;
    this.dT.fill(0);
    this.dP.fill(0);
    this.fullUpload = true;
  }

  // --- GPU upload -----------------------------------------------------------

  flush(renderer: THREE.WebGLRenderer): void {
    // The rut layer goes up every frame, so the ground never lags behind the tyre; it is a few small tiles.
    this.fine.movePatch(this.ox, this.oz, NG_N - 20, NG_N - 20);
    this.fine.upload(renderer);
    if (this.fullUpload) {
      for (const t of [this.texH, this.texA, this.texB, this.texX, this.tread, this.place]) t.needsUpdate = true;
      this.fullUpload = false;
      this.dirtyGround.fill(0); this.dirtyBiome.fill(0); this.dirtyTread.fill(0);
      this.anyDirty = false;
      return;
    }
    // Updating a texture the GPU is still reading makes the driver copy it, so tread prints go up at ~30 Hz.
    // Tiles that just scrolled in cannot wait: the vertex shader already looks at them.
    const now = performance.now();
    if (!this.anyDirty || (!this.scrolled && now - this.lastFlush < 30)) return;
    this.lastFlush = now;
    this.scrolled = this.anyDirty = false;
    this.uploadTiles(renderer, this.dirtyGround, [this.texH, this.texX]);
    this.uploadTiles(renderer, this.dirtyBiome, [this.texA, this.texB]);
    this.uploadTiles(renderer, this.dirtyTread, [this.tread, this.place]);
  }

  /** Uploads dirty tiles, merged into as few rectangles as possible. */
  private uploadTiles(renderer: THREE.WebGLRenderer, dirty: Uint8Array, textures: THREE.DataTexture[]): void {
    for (let z = 0; z < TILES; z++) {
      for (let x = 0; x < TILES; x++) {
        if (!dirty[z * TILES + x]) continue;
        let x1 = x + 1;
        while (x1 < TILES && dirty[z * TILES + x1]) x1++;
        let z1 = z + 1;
        for (; z1 < TILES; z1++) {
          let full = true;
          for (let k = x; k < x1 && full; k++) full = dirty[z1 * TILES + k] !== 0;
          if (!full) break;
        }
        for (let r = z; r < z1; r++) dirty.fill(0, r * TILES + x, r * TILES + x1);
        for (const t of textures) { const px = t.image.width / TILES; uploadRect(renderer, t, x * px, z * px, (x1 - x) * px, (z1 - z) * px); }
      }
    }
  }

  dispose(): void {
    for (const b of this.blocks) b.geometry.dispose();
    this.fine.dispose();
    for (const t of [this.texH, this.texA, this.texB, this.texX, this.tread, this.place]) t.dispose();
  }
}
