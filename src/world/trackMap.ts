import * as THREE from 'three';

/** One texel is 18.75 cm; the picture covers the whole mid ring (384 m) and wraps around like it. */
const N = 2048, CELL = 0.1875, TILE = 128, SIDE = N / TILE, LEVELS = 4;
/** Deepest rut the picture can tell (m) */
export const TRACK_DEEP = 0.5;
/** Tiles of 24 m that are remembered: about 30 km of tracks */
const MOST = 1500;
/** Tiles sent to the graphics card in one frame */
const PER_FRAME = 4;

const total = (() => { let v = 0; for (let l = 0; l < LEVELS; l++) v += (TILE >> l) ** 2 * 2; return v; })();
const slot = (t: number): number => ((t % SIDE) + SIDE) % SIDE;

/**
 * Where wheels have been, seen from afar. The ground keeps its ruts in detail only 24 m around the truck; this is the
 * plain picture of all tracks far beyond that, so that nobody sees them appear in front of the bonnet.
 * Red: how much the tread has worn the ground, green: depth of the rut.
 */
export class TrackMap {
  readonly texture: THREE.DataTexture;
  /** Tiles by world position, each with its smaller copies behind it */
  private readonly tiles = new Map<number, Uint8Array>();
  /** Which world tile each place of the picture shows, and what has to be sent again */
  private readonly shown = new Float64Array(SIDE * SIDE).fill(-2);
  private readonly dirty = new Set<number>();
  private readonly empty = new Uint8Array(total);
  private cx = 0;
  private cz = 0;

  constructor() {
    this.texture = new THREE.DataTexture(new Uint8Array(N * N * 2), N, N, THREE.RGFormat, THREE.UnsignedByteType);
    const t = this.texture;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.anisotropy = 8;
    t.generateMipmaps = false;
    t.mipmaps = Array.from({ length: LEVELS }, (_, l) => ({ data: l ? new Uint8Array((N >> l) ** 2 * 2) : t.image.data as Uint8Array, width: N >> l, height: N >> l }));
    t.needsUpdate = true;
  }

  private static key(tx: number, tz: number): number { return (tx + 32768) * 65536 + tz + 32768; }

  clear(): void { this.tiles.clear(); this.shown.fill(-1); this.dirty.clear(); }

  /** A wheel rolled from x0, z0 to x1, z1. `worn` 0..1, `depth` in metres */
  mark(x0: number, z0: number, x1: number, z1: number, width: number, worn: number, depth: number): void {
    const dx = x1 - x0, dz = z1 - z0, L = dx * dx + dz * dz, half = width / 2 + CELL * 0.5, w = Math.min(255, worn * 255), d = Math.min(255, (Math.max(0, depth) / TRACK_DEEP) * 255);
    const ix0 = Math.floor((Math.min(x0, x1) - half) / CELL), ix1 = Math.floor((Math.max(x0, x1) + half) / CELL), iz0 = Math.floor((Math.min(z0, z1) - half) / CELL), iz1 = Math.floor((Math.max(z0, z1) + half) / CELL);
    if (ix1 - ix0 > 40 || iz1 - iz0 > 40) return;
    let at = -1, tile: Uint8Array | undefined;
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
      const px = (ix + 0.5) * CELL - x0, pz = (iz + 0.5) * CELL - z0, t = L > 0 ? Math.max(0, Math.min(1, (px * dx + pz * dz) / L)) : 0;
      const cover = Math.min(1, (half - Math.hypot(px - dx * t, pz - dz * t)) / CELL);
      if (cover <= 0) continue;
      const k = TrackMap.key(ix >> 7, iz >> 7);
      if (k !== at) { at = k; tile = this.tileAt(k); }
      const o = ((iz & (TILE - 1)) * TILE + (ix & (TILE - 1))) * 2;
      if (w * cover > tile![o]) { tile![o] = w * cover; this.dirty.add(k); }
      if (d * cover > tile![o + 1]) { tile![o + 1] = d * cover; this.dirty.add(k); }
    }
  }

  private tileAt(k: number): Uint8Array {
    let t = this.tiles.get(k);
    if (t) return t;
    // The place that was made first is forgotten first
    if (this.tiles.size >= MOST) { const old = this.tiles.keys().next().value!; this.tiles.delete(old); this.dirty.delete(old); }
    this.tiles.set(k, (t = new Uint8Array(total)));
    return t;
  }

  private shrink(t: Uint8Array): void {
    for (let l = 1, from = 0, to = TILE * TILE * 2; l < LEVELS; l++) {
      const n = TILE >> l, m = n * 2;
      for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) for (let c = 0; c < 2; c++) {
        const a = from + (z * 2 * m + x * 2) * 2 + c;
        t[to + (z * n + x) * 2 + c] = (t[a] + t[a + 2] + t[a + m * 2] + t[a + m * 2 + 2] + 2) >> 2;
      }
      from = to;
      to += n * n * 2;
    }
  }

  recenter(x: number, z: number): void { this.cx = Math.floor(x / (TILE * CELL)); this.cz = Math.floor(z / (TILE * CELL)); }

  /** Sends what is new or has come into reach. Nearest first is not needed: a whole round takes a second at most. */
  flush(renderer: THREE.WebGLRenderer): void {
    const handle = (renderer.properties.get(this.texture) as { __webglTexture?: WebGLTexture }).__webglTexture;
    if (!handle) return;
    let left = PER_FRAME, bound = false;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const send = (tx: number, tz: number, data: Uint8Array): void => {
      if (!bound) {
        bound = true;
        renderer.state.bindTexture(gl.TEXTURE_2D, handle);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      }
      for (let l = 0, o = 0; l < LEVELS; l++) {
        const n = TILE >> l;
        gl.texSubImage2D(gl.TEXTURE_2D, l, slot(tx) * n, slot(tz) * n, n, n, gl.RG, gl.UNSIGNED_BYTE, data.subarray(o, o + n * n * 2));
        o += n * n * 2;
      }
      left--;
    };
    const R = SIDE / 2;
    for (let tz = this.cz - R; tz < this.cz + R; tz++) for (let tx = this.cx - R; tx < this.cx + R; tx++) {
      const s = slot(tz) * SIDE + slot(tx), k = TrackMap.key(tx, tz), other = this.shown[s] !== k;
      if (!other && !this.dirty.has(k)) continue;
      const t = this.tiles.get(k);
      // Nothing was ever there and nothing is there now
      if (!t && this.shown[s] === -2) continue;
      if (left <= 0) { if (bound) renderer.state.unbindTexture(); return; }
      if (t) { this.shrink(t); send(tx, tz, t); this.shown[s] = k; } else { send(tx, tz, this.empty); this.shown[s] = -2; }
      this.dirty.delete(k);
    }
    if (bound) renderer.state.unbindTexture();
  }

  dispose(): void { this.texture.dispose(); this.tiles.clear(); }
}
