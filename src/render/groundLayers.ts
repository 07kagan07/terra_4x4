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
  pineBranch: THREE.Texture;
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

export async function loadGameTextures(): Promise<GameTextures> {
  const base = '/textures/';
  const [albedo, normal, pineBranch, grassCard, bark] = await Promise.all([
    loadArray([`${base}ground_albedo.webp`], true),
    loadArray(['nx', 'ny', 'height'].map((c) => `${base}ground_${c}.webp`), false),
    loadImage(`${base}pine_branch.webp`),
    loadImage(`${base}grass_card.webp`),
    loadImage(`${base}bark.webp`, true),
    loadStones(`${base}asphalt.webp`)
  ]);
  return { ground: { albedo, normal }, foliage: { pineBranch, grassCard, bark } };
}
