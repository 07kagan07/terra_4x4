import * as THREE from 'three';

/** Order must match LAYERS in scripts/bakeTextures.py */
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

/** Image is a vertical strip of square layers. */
async function loadArray(url: string, srgb: boolean): Promise<THREE.DataArrayTexture> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const bmp = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none' });
  const size = isMobile() ? 512 : bmp.width;
  const canvas = new OffscreenCanvas(size, size * GROUND_LAYER_COUNT);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const tex = new THREE.DataArrayTexture(new Uint8Array(data.buffer), size, size, GROUND_LAYER_COUNT);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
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
    loadArray(`${base}ground_albedo.webp`, true),
    loadArray(`${base}ground_normal.webp`, false),
    loadImage(`${base}pine_branch.webp`),
    loadImage(`${base}grass_card.webp`),
    loadImage(`${base}bark.webp`, true)
  ]);
  return { ground: { albedo, normal }, foliage: { pineBranch, grassCard, bark } };
}
