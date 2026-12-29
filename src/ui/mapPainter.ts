import * as THREE from 'three';
import type { MapPicture, MapSpot } from '../world/worldTypes';

/** Pixels along one side of a tile, and metres per pixel of the levels of detail; the first shows everything at once */
const N = 256, RES = [64, 16, 6, 2, 0.7];
/** Pixels to the north and west that only throw shadows into the tile */
const PAD = 14;
const MAX_TILES = 150;
/** Sheets of the finished picture: tiles of level `l` from i0, j0 to i1, j1, at most this many a side in one file */
export const SHEET = 8;
interface Photo { l: number; i0: number; j0: number; i1: number; j1: number }
type RGB = [number, number, number];
interface Palette { dirt: RGB; grass: RGB; mud: RGB; sand: RGB; rock: RGB; snow: RGB; litter: RGB; ice: RGB; way: RGB; tree: RGB; /** A forest from far above */ wood: RGB; shallow: RGB; deep: RGB; /** Bands of rock, as in a canyon */ bands?: true }
const BASE: Palette = { dirt: [150, 124, 90], grass: [116, 134, 70], mud: [88, 68, 48], sand: [204, 184, 138], rock: [146, 140, 128], snow: [236, 242, 248], litter: [104, 98, 62], ice: [176, 214, 230], way: [178, 150, 112], tree: [52, 80, 42], wood: [52, 80, 42], shallow: [84, 150, 160], deep: [32, 84, 112] };
const LANDS: Record<string, Partial<Palette>> = {
  kanyon: { dirt: [186, 112, 72], grass: [150, 134, 76], sand: [220, 164, 112], rock: [176, 96, 60], litter: [156, 106, 66], way: [206, 142, 98], tree: [92, 104, 52], wood: [92, 104, 52], shallow: [96, 146, 136], deep: [38, 92, 92], bands: true },
  buzul: { grass: [150, 158, 128], way: [198, 204, 208], tree: [70, 98, 84], wood: [128, 150, 142], shallow: [98, 160, 172], deep: [36, 92, 110] },
  nehir: { grass: [134, 158, 88], litter: [122, 128, 82], dirt: [160, 136, 98], tree: [58, 94, 54], wood: [58, 94, 54], shallow: [92, 162, 158], deep: [30, 88, 100] },
  orman: { grass: [132, 152, 86], litter: [118, 114, 74], shallow: [98, 142, 130], deep: [42, 82, 84] }
};
interface Tile { canvas: HTMLCanvasElement; used: number }
interface Roof { tris: Float32Array; colours: Uint8Array; mesh: THREE.Mesh }
const noise = (x: number, z: number): number => { let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

/**
 * Paints the land as seen from straight above: colours of the ground, shaded slopes, height lines, water, trees and the roofs
 * of everything that was built. It works tile by tile in small slices of time, coarse tiles first.
 */
export class MapPainter {
  private readonly tiles = new Map<string, Tile>();
  private wanted: Array<[number, number, number]> = [];
  private job: { key: string; run: Generator<void, HTMLCanvasElement> } | null = null;
  private readonly pal: Palette;
  private readonly roofs: Roof[] = [];
  private readonly spot: MapSpot = { height: 0, water: -1e9, paved: 0, way: 0, forest: 0, dirt: 0, grass: 0, mud: 0, sand: 0, rock: 0, snow: 0, litter: 0, wet: 0, ice: 0, salt: 0, hard: 0 };
  private tick = 0;
  /** The picture painted beforehand (scripts/bakeMapPhotos.mjs), and how many of its files are still on their way */
  private photo: Photo | null = null;
  private readonly sheets: Array<{ img: HTMLImageElement; i: number; j: number }> = [];
  private loading = true;
  private readonly snowy: boolean;
  /** The four lands of the large map (north-west, north-east, south-west, south-east) and the mixtures between them */
  private readonly lands: Palette[] | null;
  private readonly mixed = new Map<number, Palette>();

  constructor(private readonly src: MapPicture) {
    this.pal = { ...BASE, ...LANDS[src.mapId.split('_')[0]] };
    this.snowy = src.mapId.startsWith('buzul');
    this.lands = src.mapId === 'dort_diyar' ? ['buzul', 'nehir', 'orman', 'kanyon'].map((k) => ({ ...BASE, ...LANDS[k] })) : null;
    void this.loadPhoto().catch(() => undefined).finally(() => { this.loading = false; });
  }

  /** Colours of a place: on the large map every land has its own, and they pass into each other */
  private palAt(x: number, z: number): Palette {
    const L = this.lands;
    if (!L) return this.pal;
    const part = (v: number): number => { const t = Math.max(0, Math.min(1, v / 340 + 0.5)); return Math.round(t * t * (3 - 2 * t) * 16); }, e = part(x), s = part(z), key = e * 32 + s;
    let p = this.mixed.get(key);
    if (!p) {
      const w = [(16 - e) * (16 - s), e * (16 - s), (16 - e) * s, e * s].map((v) => v / 256);
      p = { ...BASE };
      for (const k of Object.keys(BASE) as Array<Exclude<keyof Palette, 'bands'>>) p[k] = [0, 1, 2].map((c) => L.reduce((v, q, i) => v + q[k][c] * w[i], 0)) as RGB;
      if (w[3] > 0.5) p.bands = true;
      this.mixed.set(key, p);
    }
    return p;
  }
  private snowyAt(x: number, z: number): boolean { return this.lands ? x < 0 && z < 0 : this.snowy; }

  /** The land never changes, so a finished picture of it comes with the game. Without one everything is painted here. */
  private async loadPhoto(): Promise<void> {
    const at = '/maps/photos/', all = await (await fetch(`${at}index.json`)).json() as Record<string, Photo>, p = all[this.src.mapId];
    if (!p) return;
    await Promise.all(this.sheetsOf(p).map(async ([i, j]) => {
      const img = new Image();
      img.src = `${at}${this.src.mapId}_${(i - p.i0) / SHEET}_${(j - p.j0) / SHEET}.webp`;
      await img.decode();
      this.sheets.push({ img, i, j });
    }));
    this.photo = p;
    this.wanted = [];
    this.fresh = true;
  }
  /** The finished picture has just arrived */
  private fresh = false;

  private sheetsOf(p: Photo): Array<[number, number]> {
    const out: Array<[number, number]> = [];
    for (let j = p.j0; j <= p.j1; j += SHEET) for (let i = p.i0; i <= p.i1; i += SHEET) out.push([i, j]);
    return out;
  }

  /** For the script that makes the finished picture: what it covers, and one file of it */
  plan(l: number): Photo {
    const B = this.src.bounds, s = RES[l] * N;
    return { l, i0: Math.floor(B.minX / s), j0: Math.floor(B.minZ / s), i1: Math.floor((B.maxX - 0.01) / s), j1: Math.floor((B.maxZ - 0.01) / s) };
  }
  bake(p: Photo, i0: number, j0: number): string {
    const w = Math.min(SHEET, p.i1 - i0 + 1), h = Math.min(SHEET, p.j1 - j0 + 1), c = document.createElement('canvas'), g = c.getContext('2d')!;
    c.width = w * N; c.height = h * N;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const run = this.paint(p.l, i0 + i, j0 + j);
      let r = run.next();
      while (!r.done) r = run.next();
      g.drawImage(r.value, i * N, j * N);
    }
    return c.toDataURL('image/webp', 0.78);
  }

  /** The meshes of houses, bridges and the like as triangles in the world */
  private readRoofs(): void {
    if (this.roofs.length) return;
    const v = new THREE.Vector3(), c = new THREE.Color();
    for (const root of this.src.built) root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh || (m.material as THREE.Material).transparent) return;
      const p = m.geometry.attributes.position, k = m.geometry.attributes.color, ix = m.geometry.index, n = ix ? ix.count : p.count, own = (m.material as THREE.MeshStandardMaterial).color;
      if (n < 3 || n > 1.5e6 || (!k && !own)) return;
      m.updateWorldMatrix(true, false);
      const tris = new Float32Array(n * 3), colours = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const q = ix ? ix.getX(i) : i;
        v.fromBufferAttribute(p, q).applyMatrix4(m.matrixWorld);
        tris[i * 3] = v.x; tris[i * 3 + 1] = v.y; tris[i * 3 + 2] = v.z;
        // One colour per triangle
        const t = i - (i % 3);
        if (i % 3 === 0) { if (k) c.setRGB(k.getX(q), k.getY(q), k.getZ(q)); else c.copy(own); c.convertLinearToSRGB(); }
        colours[i] = 255 * Math.min(1, i === t ? c.r : i === t + 1 ? c.g : c.b);
      }
      this.roofs.push({ tris, colours, mesh: m });
    });
    if (!this.roofs.length) this.roofs.push({ tris: new Float32Array(0), colours: new Uint8Array(0), mesh: new THREE.Mesh() });
  }

  /** Something was rebuilt: paint it all anew, the old tiles stay until then */
  refresh(): void { for (const t of this.tiles.values()) t.used = -1; this.job = null; }

  /** Only the finished picture, for the small map. `X`, `Y` turn metres into pixels around the truck, `R` = pixels to the edge */
  under(g: CanvasRenderingContext2D, X: (x: number) => number, Y: (z: number) => number, k: number, R: number): void {
    const P = this.photo;
    if (P) for (const { img, i, j } of this.sheets) {
      const m = RES[P.l] * k, a = X(i * N * RES[P.l]), b = Y(j * N * RES[P.l]), w = img.naturalWidth * m, h = img.naturalHeight * m;
      if (a < R && b < R && a + w > -R && b + h > -R) g.drawImage(img, a, b, w + 0.4, h + 0.4);
    }
  }

  /** Lays the land under the map. `X`, `Y` turn metres into pixels, `k` = pixels per metre */
  draw(g: CanvasRenderingContext2D, X: (x: number) => number, Y: (z: number) => number, k: number, W: number, H: number, dpr: number): void {
    this.tick++;
    const need = 2.1 / (k * Math.min(dpr, 1.5));
    let level = RES.findIndex((r) => r <= need);
    if (level < 0) level = RES.length - 1;
    const x0 = -X(0) / k, z0 = -Y(0) / k, B = this.src.bounds, wanted: Array<[number, number, number, number]> = [];
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    // Nothing is known beyond the edge of the land
    g.save();
    g.beginPath(); g.rect(X(B.minX), Y(B.minZ), (B.maxX - B.minX) * k, (B.maxZ - B.minZ) * k); g.clip();
    const P = this.photo;
    if (P) for (const { img, i, j } of this.sheets) {
      const m = RES[P.l] * k, a = X(i * N * RES[P.l]), b = Y(j * N * RES[P.l]), w = img.naturalWidth * m, h = img.naturalHeight * m;
      if (a < W && b < H && a + w > 0 && b + h > 0) g.drawImage(img, a, b, w + 0.6, h + 0.6);
    }
    for (let l = P ? P.l + 1 : 0; l <= level; l++) {
      const size = RES[l] * N, i0 = Math.floor(Math.max(x0, B.minX) / size), i1 = Math.floor(Math.min(x0 + W / k, B.maxX) / size), j0 = Math.floor(Math.max(z0, B.minZ) / size), j1 = Math.floor(Math.min(z0 + H / k, B.maxZ) / size);
      // Zoomed far out over a large country the coarsest level alone would be too much to keep
      if ((i1 - i0 + 1) * (j1 - j0 + 1) > MAX_TILES * 0.6) continue;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const t = this.tiles.get(`${l}/${i}/${j}`);
        if (!t || t.used < 0) wanted.push([l, i, j, l * 1e6 + Math.hypot((i + 0.5) * size - x0 - W / k / 2, (j + 0.5) * size - z0 - H / k / 2)]);
        if (!t) continue;
        if (t.used >= 0) t.used = this.tick;
        const a = X(i * size), b = Y(j * size), e = size * k;
        g.drawImage(t.canvas, a, b, e + 0.6, e + 0.6);
      }
    }
    g.restore();
    this.wanted = wanted.sort((a, b) => a[3] - b[3]).map(([l, i, j]) => [l, i, j]);
  }

  /** Paints around the given points ahead of time, so the map is ready when it is opened */
  ahead(x0: number, z0: number, x1: number, z1: number): void {
    this.wanted = [];
    if (this.photo) return;
    for (const l of [0, 1, 2]) {
      const s = RES[l] * N;
      if (((x1 - x0) / s) * ((z1 - z0) / s) > 60) break;
      for (let j = Math.floor(z0 / s); j <= Math.floor(z1 / s); j++) for (let i = Math.floor(x0 / s); i <= Math.floor(x1 / s); i++) { const t = this.tiles.get(`${l}/${i}/${j}`); if (!t || t.used < 0) this.wanted.push([l, i, j]); }
    }
  }

  get busy(): boolean { return this.loading || this.wanted.length > 0 || this.job !== null; }

  /** Goes on painting for some milliseconds; true if a tile was finished */
  work(ms: number): boolean {
    const end = performance.now() + ms;
    let done = this.fresh;
    this.fresh = false;
    if (this.loading) return done;
    while (performance.now() < end) {
      if (!this.job) {
        const next = this.wanted.shift();
        if (!next) return done;
        if ((this.tiles.get(next.join('/'))?.used ?? -1) >= 0) continue;
        this.job = { key: next.join('/'), run: this.paint(...next) };
      }
      const r = this.job.run.next();
      if (!r.done) continue;
      this.tiles.set(this.job.key, { canvas: r.value, used: this.tick });
      this.job = null;
      done = true;
      if (this.tiles.size > MAX_TILES) {
        const old = [...this.tiles].filter(([key]) => key[0] !== '0').sort((a, b) => a[1].used - b[1].used)[0];
        if (old) { old[1].canvas.width = 0; this.tiles.delete(old[0]); }
      }
    }
    return done;
  }

  private *paint(l: number, ti: number, tj: number): Generator<void, HTMLCanvasElement> {
    const res = RES[l], M = N + PAD, x0 = ti * N * res - PAD * res, z0 = tj * N * res - PAD * res, s = this.spot;
    // The land is asked at every second pixel; in between everything runs smoothly on.
    const G = M / 2 + 2, near = new Float32Array(G * G * 6), step = res * 2;
    for (let j = 0; j < G; j++) {
      const z = z0 + j * step;
      for (let i = 0; i < G; i++) {
        const o = (j * G + i) * 6, x = x0 + i * step, a = i ? near[o - 6] : 0, c = j ? near[o - 6 * G] : 0;
        const slope = i > 1 && j > 1 ? Math.hypot(a - near[o - 12], c - near[o - 12 * G]) / step : 0;
        this.src.at(x, z, Math.min(1.5, slope), s);
        const P = this.palAt(x, z);
        let r = 0, g = 0, b = 0, w = 0.001;
        const add = (q: RGB, k: number): void => { if (k > 0) { r += q[0] * k; g += q[1] * k; b += q[2] * k; w += k; } };
        add(P.dirt, s.dirt); add(P.grass, s.grass); add(P.mud, s.mud); add(P.sand, s.sand); add(P.rock, s.rock); add(P.snow, s.snow * 1.6); add(P.litter, s.litter);
        r /= w; g /= w; b /= w;
        const mix = (q: RGB, t: number): void => { r += (q[0] - r) * t; g += (q[1] - g) * t; b += (q[2] - b) * t; };
        if (s.ice > 0.5) mix(P.ice, 0.75);
        if (s.salt > 0) mix([238, 232, 222], s.salt * 0.9);
        if (P.bands) { const t = Math.min(1, Math.max(0, (slope - 0.18) * 3)); if (t > 0) { const f = 1 + t * (noise(Math.floor(s.height / 5 + 0.3 * Math.sin(x * 0.02)), 7) - 0.5) * 0.5; r *= f; g *= f; b *= f; } }
        mix([178, 176, 170], s.hard * 0.6);
        mix(P.way, s.way * 0.75);
        mix([92, 94, 98], s.paved);
        const damp = 1 - Math.min(0.14, s.wet * 0.12);
        near[o] = s.height; near[o + 1] = r * damp; near[o + 2] = g * damp; near[o + 3] = b * damp; near[o + 4] = Math.max(-1, Math.min(2, s.water - s.height)); near[o + 5] = s.forest * (1 - s.way);
      }
      if ((j & 1) === 1) yield;
    }
    // Height of the land and of what stands on it, colour, and where there is water
    const land = new Float32Array(M * M), high = new Float32Array(M * M), rgb = new Float32Array(M * M * 3), wet = new Uint8Array(M * M);
    const lines = l === 0 ? 1e5 : l === 1 ? 50 : l === 2 ? 20 : 10;
    for (let j = 0; j < M; j++) {
      const v = (j + 0.5) / 2, jj = v | 0, fv = v - jj;
      for (let i = 0; i < M; i++) {
        const u = (i + 0.5) / 2, ii = u | 0, fu = u - ii, o = j * M + i, a = (jj * G + ii) * 6, c = a + G * 6, wa = (1 - fu) * (1 - fv), wb = fu * (1 - fv), wc = (1 - fu) * fv, wd = fu * fv;
        const of = (k: number): number => near[a + k] * wa + near[a + 6 + k] * wb + near[c + k] * wc + near[c + 6 + k] * wd, h = of(0), d = of(4), f = of(5), n = noise(i + ti * N, j + tj * N);
        const px = x0 + i * res, pz = z0 + j * res, P = this.palAt(px, pz), wood = P.wood;
        let r = of(1), g = of(2), b = of(3);
        // Far out a wood is a colour, close up it is made of trees
        if (f > 0.02) { const t = l < 3 ? Math.min(0.72, f * 0.8) * (0.45 + 0.75 * n) : Math.min(0.56, f * 0.62) * (0.8 + 0.4 * n); r += (wood[0] - r) * t; g += (wood[1] - g) * t; b += (wood[2] - b) * t; }
        const grain = 1 + (n - 0.5) * 0.08;
        r *= grain; g *= grain; b *= grain;
        land[o] = high[o] = h;
        if (d > 0) { const e = Math.min(1, d / 1.2), k = 0.6 + 0.4 * e, S = P.shallow, D = P.deep; r += (S[0] + (D[0] - S[0]) * e - r) * k; g += (S[1] + (D[1] - S[1]) * e - g) * k; b += (S[2] + (D[2] - S[2]) * e - b) * k; wet[o] = 1; high[o] = h + d; }
        rgb[o * 3] = r; rgb[o * 3 + 1] = g; rgb[o * 3 + 2] = b;
      }
      if ((j & 7) === 7) yield;
    }
    if (l > 2) yield* this.trees(x0, z0, res, M, high, rgb, wet);
    if (l > 0) yield* this.roofsOn(x0, z0, res, M, high, rgb, wet);

    const c = document.createElement('canvas'), q = c.getContext('2d')!, img = q.createImageData(N, N), D = img.data;
    c.width = c.height = N;
    const steep = (l < 2 ? 1.9 : l === 2 ? 1.6 : 1.25) * (this.pal.bands ? 0.55 : 1), reach = Math.min(PAD - 1, Math.ceil(26 / res));
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const o = (j + PAD) * M + i + PAD, e = (j * N + i) * 4;
        // Light from the north-west
        const gx = (land[o] - land[o - 1]) / res, gz = (land[o] - land[o - M]) / res, nx = -gx * steep, nz = -gz * steep, len = Math.sqrt(nx * nx + nz * nz + 1);
        let f = wet[o] ? 1 : 0.40 + 0.86 * Math.max(0, (nx * -0.5 + nz * -0.5 + 0.72) / len);
        if (l > 1) for (let k = 1; k <= reach; k++) if (high[o - k * (M + 1)] > high[o] + k * res * 1.25 + 0.5) { f *= 0.62; break; }
        // The edge of a roof
        if (wet[o] === 2 && l > 2 && (high[o] > high[o - 1] + 1.4 || high[o] > high[o - M] + 1.4 || (i < N - 1 && high[o] > high[o + 1] + 1.4) || (j < N - 1 && high[o] > high[o + M] + 1.4))) f *= 0.55;
        if (!wet[o]) {
          const a = Math.floor(land[o] / lines), n = Math.max(Math.abs(a - Math.floor(land[o - 1] / lines)), Math.abs(a - Math.floor(land[o - M] / lines)));
          if (n && high[o] === land[o]) f *= Math.max(a, Math.floor(land[o - 1] / lines), Math.floor(land[o - M] / lines)) % 5 === 0 ? 0.62 : 0.80;
        }
        D[e] = rgb[o * 3] * f; D[e + 1] = rgb[o * 3 + 1] * f; D[e + 2] = rgb[o * 3 + 2] * (f + (1 - f) * 0.12); D[e + 3] = 255;
      }
      if ((j & 31) === 31) yield;
    }
    q.putImageData(img, 0, 0);
    if (l > 1) this.houses(q, x0 + PAD * res, z0 + PAD * res, res);
    return c;
  }

  /** Round crowns, lighter towards the sun */
  private *trees(x0: number, z0: number, res: number, M: number, high: Float32Array, rgb: Float32Array, wet: Uint8Array): Generator<void, void> {
    const S = this.src.chunk, x1 = x0 + M * res, z1 = z0 + M * res;
    for (let cz = Math.floor((z0 - 6) / S); cz <= Math.floor((z1 + 6) / S); cz++) for (let cx = Math.floor((x0 - 6) / S); cx <= Math.floor((x1 + 6) / S); cx++) {
      const L = this.src.trees(cx, cz);
      for (let t = 0; t < L.length; t += 4) {
        const x = (L[t] - x0) / res, z = (L[t + 1] - z0) / res, R = (2.3 * L[t + 2]) / res, y = L[t + 3], tone = 0.8 + 0.45 * noise(Math.round(L[t] * 10), Math.round(L[t + 1] * 10)), pal = this.palAt(L[t], L[t + 1]), white = this.snowyAt(L[t], L[t + 1]);
        for (let j = Math.max(0, Math.floor(z - R)); j <= Math.min(M - 1, Math.ceil(z + R)); j++) for (let i = Math.max(0, Math.floor(x - R)); i <= Math.min(M - 1, Math.ceil(x + R)); i++) {
          const u = (i + 0.5 - x) / R, v = (j + 0.5 - z) / R, d = u * u + v * v;
          if (d > 1) continue;
          const o = j * M + i, h = y + 7 * L[t + 2] * (1 - d);
          if (h < high[o]) continue;
          const f = tone * (1 - (u + v) * 0.28) * (0.82 + 0.36 * noise(i * 3 + t, j * 5)), c = white && noise(i + t, j) < 0.55 * (1 - (u + v) * 0.4) ? pal.snow : pal.tree;
          high[o] = h; wet[o] = 0;
          rgb[o * 3] = c[0] * Math.min(1.25, f); rgb[o * 3 + 1] = c[1] * Math.min(1.25, f); rgb[o * 3 + 2] = c[2] * Math.min(1.25, f);
        }
      }
      yield;
    }
  }

  private *roofsOn(x0: number, z0: number, res: number, M: number, high: Float32Array, rgb: Float32Array, wet: Uint8Array): Generator<void, void> {
    this.readRoofs();
    const x1 = x0 + M * res, z1 = z0 + M * res;
    for (const { tris: T, colours: C, mesh } of this.roofs) {
      let shown = true;
      for (let o: THREE.Object3D | null = mesh; o; o = o.parent) if (!o.visible && o.parent) shown = false;
      if (!shown) continue;
      for (let i = 0; i < T.length; i += 9) {
        if (i % 90000 === 0) yield;
        const ax = T[i], az = T[i + 2], bx = T[i + 3], bz = T[i + 5], cx = T[i + 6], cz = T[i + 8];
        if (Math.max(ax, bx, cx) < x0 || Math.min(ax, bx, cx) > x1 || Math.max(az, bz, cz) < z0 || Math.min(az, bz, cz) > z1) continue;
        const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
        // Upright walls cannot be seen from above
        if (Math.abs(area) < 1e-4) continue;
        const ay = T[i + 1], by = T[i + 4], cy = T[i + 7], ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const len = (ny < 0 ? -1 : 1) * (Math.hypot(nx, ny, nz) || 1);
        nx /= len; ny /= len; nz /= len;
        const f = 0.45 + 0.75 * Math.max(0, nx * -0.5 + nz * -0.5 + ny * 0.72), k = i / 3;
        for (let j = Math.max(0, Math.floor((Math.min(az, bz, cz) - z0) / res)); j <= Math.min(M - 1, Math.floor((Math.max(az, bz, cz) - z0) / res)); j++) for (let e = Math.max(0, Math.floor((Math.min(ax, bx, cx) - x0) / res)); e <= Math.min(M - 1, Math.floor((Math.max(ax, bx, cx) - x0) / res)); e++) {
          const x = x0 + (e + 0.5) * res, z = z0 + (j + 0.5) * res, p = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / area, q = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area;
          if (p < 0 || q < 0 || p + q > 1) continue;
          const y = ay + p * uy + q * vy, o = j * M + e;
          if (y < high[o]) continue;
          high[o] = y; wet[o] = 2;
          rgb[o * 3] = C[k] * f; rgb[o * 3 + 1] = C[k + 1] * f; rgb[o * 3 + 2] = C[k + 2] * f;
        }
      }
    }
  }

  /** Houses of the town by their outlines */
  private houses(q: CanvasRenderingContext2D, x0: number, z0: number, res: number): void {
    const x1 = x0 + N * res, z1 = z0 + N * res, path = (p: ArrayLike<number>, dx: number, dz: number): void => { q.beginPath(); for (let i = 0; i < p.length; i += 2) q.lineTo((p[i] - x0) / res + dx, (p[i + 1] - z0) / res + dz); q.closePath(); };
    const near = this.src.houses(x0 - 60, z0 - 60, x1 + 20, z1 + 20);
    q.fillStyle = 'rgba(16,20,28,.42)';
    for (const h of near) { const d = Math.min(26, h.h * 0.55) / res; path(h.p, d, d); q.fill(); }
    for (const h of near) {
      const t = noise(Math.round(h.p[0]), Math.round(h.p[1])), R: RGB = h.k === 1 ? [176 + t * 30, 96 + t * 26, 66 + t * 18] : h.k === 2 ? [206, 220, 222] : h.k === 3 ? [150 + t * 26, 160 + t * 24, 170 + t * 24] : [196 + t * 34, 188 + t * 34, 174 + t * 34];
      path(h.p, 0, 0);
      q.fillStyle = `rgb(${R.map(Math.round).join()})`;
      q.fill();
      if (res < 3) { q.strokeStyle = 'rgba(30,26,22,.45)'; q.lineWidth = 0.8; q.stroke(); }
    }
  }
}
