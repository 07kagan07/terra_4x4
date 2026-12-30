import * as THREE from 'three';

/** Order must match LAYERS in scripts/bakeTextures.py; the scans come from scripts/bakeGroundScans.py */
export const GROUND_LAYER_COUNT = 8;

export interface GroundTextures {
  /** sRGB colour, one array layer per ground type */
  albedo: THREE.DataArrayTexture;
  /** RG = tangent-space normal, B = height (drives layer interlocking + wet pooling) */
  normal: THREE.DataArrayTexture;
}

export interface FoliageTextures {
  /** Boughs of spruce and red pine, and the snow on them */
  conifer: THREE.Texture;
  grassCard: THREE.Texture;
  bark: THREE.Texture;
}

export interface GameTextures {
  ground: GroundTextures;
  foliage: FoliageTextures;
}

const isMobile = (): boolean =>
  window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

async function strip(url: string): Promise<ImageBitmap> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return createImageBitmap(await res.blob(), { colorSpaceConversion: 'none' });
}

/** Each image is a vertical strip of square layers: one coloured strip, or one grey strip per channel. */
async function loadArray(urls: string[], srgb: boolean): Promise<THREE.DataArrayTexture> {
  const strips = await Promise.all(urls.map(strip)), src = strips[0].width, size = isMobile() ? 512 : src;
  const canvas = new OffscreenCanvas(size, size), ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const data = new Uint8Array(size * size * 4 * GROUND_LAYER_COUNT), step = data.length / GROUND_LAYER_COUNT;
  strips.forEach((bmp, c) => {
    for (let k = 0; k < GROUND_LAYER_COUNT; k++) {
      ctx.drawImage(bmp, 0, k * src, src, src, 0, 0, size, size);
      const px = ctx.getImageData(0, 0, size, size).data;
      if (strips.length === 1) data.set(px, k * step);
      else for (let i = 0, o = k * step + c; i < px.length; i += 4, o += 4) data[o] = px[i];
    }
    bmp.close();
  });
  const tex = new THREE.DataArrayTexture(data, size, size, GROUND_LAYER_COUNT);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  // Costs a millisecond per step on integrated graphics; the relief does without the second one.
  tex.anisotropy = srgb ? 4 : 2;
  tex.needsUpdate = true;
  return tex;
}

let stones: THREE.DataTexture;
/** Tarmac, loaded with the ground */
export const roadStones = (): THREE.DataTexture => stones;

/** The strip holds the channels of one square picture. */
async function loadStones(url: string): Promise<void> {
  const bmp = await strip(url), src = bmp.width, size = isMobile() ? 512 : src;
  const canvas = new OffscreenCanvas(size, size), ctx = canvas.getContext('2d', { willReadFrequently: true })!, data = new Uint8Array(size * size * 4);
  for (let c = 0; c < 3; c++) {
    ctx.drawImage(bmp, 0, c * src, src, src, 0, 0, size, size);
    const px = ctx.getImageData(0, 0, size, size).data;
    for (let i = 0; i < px.length; i += 4) data[i + c] = px[i];
  }
  bmp.close();
  stones = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  stones.wrapS = stones.wrapT = THREE.RepeatWrapping;
  stones.minFilter = THREE.LinearMipmapLinearFilter;
  stones.magFilter = THREE.LinearFilter;
  stones.generateMipmaps = true;
  stones.anisotropy = 8;
  stones.needsUpdate = true;
}

async function loadImage(url: string, repeat = false): Promise<THREE.Texture> {
  const tex = await new THREE.TextureLoader().loadAsync(url);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/** Cut-out pictures lose their thin parts in the smaller copies, and far trees would go bald: here every copy covers as much as the first. */
async function loadBoughs(url: string): Promise<THREE.Texture> {
  const bmp = await strip(url), S = isMobile() ? 512 : bmp.width, canvas = new OffscreenCanvas(S, S), ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, S, S);
  bmp.close();
  const first = new Uint8Array(ctx.getImageData(0, 0, S, S).data.buffer), quarter = (i: number, s: number): number => ((i / s) >= s / 2 ? 2 : 0) + (i % s >= s / 2 ? 1 : 0);
  // The canvas forgets the colour of clear points: they get the mean of their quarter
  const sum = [0, 1, 2, 3].map(() => [0, 0, 0, 1]);
  for (let i = 0; i < S * S; i++) if (first[i * 4 + 3] > 200) { const q = sum[quarter(i, S)]; for (let e = 0; e < 3; e++) q[e] += first[i * 4 + e]; q[3]++; }
  for (let i = 0; i < S * S; i++) if (first[i * 4 + 3] < 40) { const q = sum[quarter(i, S)]; for (let e = 0; e < 3; e++) first[i * 4 + e] = q[e] / q[3]; }
  // How much of each quarter would be drawn if alpha were k times as strong
  const cover = (d: Uint8Array, s: number, q: number, k: number): number => { const y0 = q > 1 ? s / 2 : 0, x0 = q & 1 ? s / 2 : 0; let n = 0; for (let y = 0; y < s / 2; y++) for (let x = 0; x < s / 2; x++) if (d[((y0 + y) * s + x0 + x) * 4 + 3] * k > 92) n++; return (n * 4) / (s * s); };
  const want = [0, 1, 2, 3].map((q) => cover(first, S, q, 1)), maps = [{ data: first, width: S, height: S }];
  for (let s = S / 2, a = first; s >= 1; s /= 2) {
    const b = new Uint8Array(s * s * 4), w = s * 8;
    for (let y = 0, o = 0; y < s; y++) for (let x = 0; x < s; x++) for (let e = 0; e < 4; e++, o++) { const i = y * 2 * w + x * 8 + e; b[o] = (a[i] + a[i + 4] + a[i + w] + a[i + w + 4] + 2) >> 2; }
    a = b;
    const out = b.slice();
    if (s > 1) {
      const gain = want.map((c, q) => { let k = 1; while (k < 4 && cover(b, s, q, k) < c) k += 0.1; return k; });
      for (let i = 0; i < s * s; i++) out[i * 4 + 3] = Math.min(255, b[i * 4 + 3] * gain[quarter(i, s)]);
    }
    maps.push({ data: out, width: s, height: s });
  }
  const t = new THREE.DataTexture(first, S, S, THREE.RGBAFormat);
  t.mipmaps = maps as unknown as typeof t.mipmaps;
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

export async function loadGameTextures(): Promise<GameTextures> {
  const base = '/textures/';
  const [albedo, normal, conifer, grassCard, bark] = await Promise.all([
    loadArray([`${base}ground_albedo.webp`], true),
    loadArray(['nx', 'ny', 'height'].map((c) => `${base}ground_${c}.webp`), false),
    loadBoughs(`${base}conifer.webp`),
    loadImage(`${base}grass_card.webp`),
    loadImage(`${base}bark.webp`, true),
    loadStones(`${base}asphalt.webp`)
  ]);
  return { ground: { albedo, normal }, foliage: { conifer, grassCard, bark } };
}
