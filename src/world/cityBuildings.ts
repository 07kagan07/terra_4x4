import * as THREE from 'three';
import { weatherSurface } from '../render/atmosphere';
import type { CityBuilding, CityPlan } from './cityPlan';

/** Houses, shops and signs of the town, built from the mapped outlines. */

const FLOOR = 3.05;
/** One period of the facade texture: a balcony bay and a window bay (m) */
const PERIOD = 7;
const TEX = 512;
/** Walls reach this far down, so distant blocks also stand on the lower backdrop beyond the streamed terrain. */
const FOOT = 18;
const enum Face { FlatsA, FlatsB, FlatsC, Hotel, House, Shed, Public, Plain }
const FACES = 8;

export const rnd = (a: number, b = 0): number => {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

// --- textures ---------------------------------------------------------------------------------------------------------

type Ctx = CanvasRenderingContext2D;
export function canvas(w: number, h: number): Ctx {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c.getContext('2d', { willReadFrequently: true })!;
}
export function speckle(g: Ctx, n: number, size: number, dark: number, light: number, seed: number): void {
  const { width: w, height: h } = g.canvas;
  for (let i = 0; i < n; i++) {
    const v = rnd(i, seed);
    g.fillStyle = v < 0.5 ? `rgba(0,0,0,${v * 2 * dark})` : `rgba(255,255,255,${(v - 0.5) * 2 * light})`;
    g.fillRect(rnd(i, seed + 1) * w, rnd(i, seed + 2) * h, size * (0.5 + rnd(i, seed + 3)), size * (0.5 + rnd(i, seed + 4)));
  }
}
/** Stacks canvases of equal size into an array texture. `alpha` keeps the canvas' own alpha. */
export function arrayTexture(layers: Ctx[]): THREE.DataArrayTexture {
  const { width: w, height: h } = layers[0].canvas, data = new Uint8Array(w * h * 4 * layers.length);
  layers.forEach((g, i) => data.set(g.getImageData(0, 0, w, h).data, i * w * h * 4));
  const t = new THREE.DataArrayTexture(data, w, h, layers.length);
  t.format = THREE.RGBAFormat;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Two bays wide, two storeys high. Glass, frames and railings get alpha 0.4 so that the wall colour skips them. */
function drawFace(kind: Face): Ctx {
  const g = canvas(TEX, TEX), S = TEX, fh = S / 2, bw = S / 2;
  g.fillStyle = kind === Face.Shed ? '#c9ccce' : '#ece7dd';
  g.fillRect(0, 0, S, S);
  speckle(g, 2600, 5, 0.035, 0.06, kind * 11 + 3);
  // Rain streaks below the sills
  for (let i = 0; i < 46; i++) {
    const x = rnd(i, kind + 50) * S, y = rnd(i, kind + 51) * S, l = 30 + rnd(i, kind + 52) * 130, s = g.createLinearGradient(0, y, 0, y + l);
    s.addColorStop(0, 'rgba(84,74,60,0.13)');
    s.addColorStop(1, 'rgba(84,74,60,0)');
    g.fillStyle = s;
    g.fillRect(x, y, 2 + rnd(i, 7) * 7, l);
  }
  const cut: Array<[number, number, number, number]> = [];
  const rect = (c: string | CanvasGradient, x: number, y: number, w: number, h: number, keep = false) => {
    g.fillStyle = c;
    g.fillRect(x, y, w, h);
    if (!keep) cut.push([x, y, w, h]);
  };
  const glass = (x: number, y: number, w: number, h: number, seed: number, panes = 2) => {
    rect('#e9e9e6', x - 5, y - 5, w + 10, h + 10);
    const s = g.createLinearGradient(x, y, x + w * 0.4, y + h);
    s.addColorStop(0, '#6e8da5'); s.addColorStop(0.45, '#34495b'); s.addColorStop(1, '#22313f');
    rect(s, x, y, w, h);
    if (rnd(seed, 9) > 0.35) { g.fillStyle = 'rgba(226,218,200,0.42)'; g.fillRect(x, y, w * (0.22 + rnd(seed, 3) * 0.3), h); }
    if (rnd(seed, 4) > 0.55) { g.fillStyle = 'rgba(226,218,200,0.30)'; g.fillRect(x + w * 0.72, y, w * 0.28, h); }
    for (let k = 1; k < panes; k++) rect('#e4e4e0', x + (w * k) / panes - 2.5, y, 5, h);
  };
  const ac = (x: number, y: number) => {
    rect('#d6d8d8', x, y, 50, 34);
    g.fillStyle = '#6d7276'; g.beginPath(); g.arc(x + 19, y + 17, 13, 0, 7); g.fill();
    g.strokeStyle = '#a9adaf'; g.lineWidth = 1.5; for (let r = 4; r < 13; r += 4) { g.beginPath(); g.arc(x + 19, y + 17, r, 0, 7); g.stroke(); }
    g.fillStyle = 'rgba(30,30,30,0.25)'; g.fillRect(x, y + 34, 50, 6);
  };
  for (let f = 0; f < 2; f++) {
    const y = f * fh, seed = kind * 7 + f;
    if (kind === Face.Shed) {
      for (let x = 0; x < S; x += 16) { g.fillStyle = 'rgba(40,46,52,0.20)'; g.fillRect(x, y, 5, fh); g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x + 7, y, 3, fh); }
      if (f === 0) glass(60, 70, S - 120, 62, seed, 6);
      continue;
    }
    if (kind === Face.Plain) continue;
    if (kind <= Face.Hotel || kind === Face.Public) {
      // Slab line between the storeys
      g.fillStyle = 'rgba(70,62,52,0.30)'; g.fillRect(0, y + fh - 4, S, 4);
      g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(0, y, S, 5);
    }
    if (kind === Face.Public) { for (const x of [36, 164, 292, 420]) glass(x, y + 66, 62, 116, seed + x, 2); continue; }
    if (kind === Face.House) { glass(66, y + 78, 118, 104, seed, 2); if (f) glass(332, y + 78, 104, 104, seed + 5, 2); else { rect('#6a4a33', 338, y + 52, 88, 200); rect('#58402d', 346, y + 62, 72, 84); } continue; }
    // Balcony bay: a deep, shaded recess with a glazed door behind it
    const s = g.createLinearGradient(0, y + 12, 0, y + fh);
    s.addColorStop(0, '#54504a'); s.addColorStop(1, '#a49c90');
    rect(s, 14, y + 14, bw - 26, fh - 18);
    glass(44, y + 40, bw - 98, fh - 50, seed + 1, 3);
    if (kind === Face.Hotel) { rect('rgba(170,205,225,0.55)', 8, y + fh - 92, bw - 14, 80); rect('#c9d0d4', 6, y + fh - 96, bw - 10, 6); glass(bw + 26, y + 34, bw - 62, fh - 58, seed + 2, 2); continue; }
    if (kind === Face.FlatsB) rect('#cfd9df', 8, y + fh - 86, bw - 14, 74);
    else if (kind === Face.FlatsA) { rect('#dcd5c7', 8, y + fh - 82, bw - 14, 78, true); }
    else for (let x = 12; x < bw - 8; x += 13) rect('#4c5157', x, y + fh - 82, 4, 76);
    rect('#8b8f92', 6, y + fh - 88, bw - 10, 6);
    if (kind === Face.FlatsC && f) glass(bw + 34, y + 70, 76, 108, seed + 3, 2);
    else glass(bw + 62, y + 66, 132, 116, seed + 3, 2);
    g.fillStyle = '#d8d1c3'; g.fillRect(bw + 52, y + 188, 152, 9);
    if (kind !== Face.FlatsB || f) ac(kind === Face.FlatsC ? bw + 150 : bw + 202, y + 150);
  }
  const img = g.getImageData(0, 0, S, S);
  for (const [x, y, w, h] of cut) for (let j = Math.max(0, y | 0); j < Math.min(S, y + h); j++) for (let i = Math.max(0, x | 0); i < Math.min(S, x + w); i++) img.data[(j * S + i) * 4 + 3] = 102;
  // The first row of the image is the bottom of the wall.
  const flip = new Uint8ClampedArray(img.data.length);
  for (let j = 0; j < S; j++) flip.set(img.data.subarray(j * S * 4, (j + 1) * S * 4), (S - 1 - j) * S * 4);
  img.data.set(flip);
  g.putImageData(img, 0, 0);
  // Premultiplied canvases lose a little colour at low alpha, so the pixels are handed over directly.
  g.getImageData = () => img;
  return g;
}

function facadeMaterial(tex: THREE.DataArrayTexture): THREE.MeshStandardMaterial {
  const m = weatherSurface(new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0, vertexColors: true }));
  m.customProgramCacheKey = () => 'city-facade';
  m.onBeforeCompile = (s) => {
    s.uniforms.uFace = { value: tex };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aUv; varying vec3 vFaceUv; varying float vHouse; attribute float aHouse;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFaceUv = aUv; vHouse = aHouse;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform mediump sampler2DArray uFace; varying vec3 vFaceUv; varying float vHouse; float glassK;')
      .replace('#include <color_fragment>', `
        vec4 fc = texture(uFace, vec3(vFaceUv.xy * 0.5, floor(vFaceUv.z + 0.5)));
        glassK = 1.0 - smoothstep(0.42, 0.9, fc.a);
        diffuseColor.rgb = fc.rgb * mix(vColor, vec3(1.0), glassK);
        // Contact shade along the foot of the wall
        if (vFaceUv.z < 6.5) diffuseColor.rgb *= 0.72 + 0.28 * smoothstep(0.0, 0.35, vFaceUv.y);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.30, glassK * smoothstep(0.02, 0.10, fc.b - fc.r));')
      .replace('#include <emissivemap_fragment>', `
        if (uWx2.z > 0.01 && glassK > 0.5) {
          float wh = wxHash(mod(floor(vFaceUv.xy) + vHouse * 7.31, 977.0) + 0.5);
          float on = step(wh, 0.36) * smoothstep(0.012, 0.045, fc.b - fc.r);
          totalEmissiveRadiance += mix(vec3(1.0, 0.62, 0.28), vec3(0.85, 0.88, 1.0), step(0.8, fract(wh * 57.0))) * on * uWx2.z * (0.35 + 0.8 * fract(wh * 91.0));
        }`);
  };
  return m;
}

const GROUPS: Record<number, Array<[string, string]>> = {
  1: [['#f4f5f3', '#c4161c']],
  2: [['#0b3b6e', '#ffffff'], ['#0d6b3c', '#ffffff'], ['#8c1b1b', '#ffffff']],
  3: [['#7a2417', '#ffe9c4'], ['#1e1b18', '#f1c15a'], ['#31502d', '#f5efdc'], ['#b04a17', '#ffffff'], ['#efe3c8', '#5c2a12']],
  4: [['#c71f25', '#ffffff'], ['#e8730c', '#ffffff'], ['#0a56a3', '#ffe14d'], ['#f2c500', '#b3121b']],
  5: [['#20303f', '#e9eef2'], ['#e9ebea', '#1f2d3a'], ['#4c1d63', '#ffffff'], ['#0e5c63', '#f4f8f8'], ['#2a2a2a', '#ffffff'], ['#1f6fb2', '#ffffff']]
};
/** Trades for fronts the map does not name, along busy streets */
const TRADES: Array<[string, number]> = [
  ['MARKET', 4], ['KUAFÖR', 5], ['EMLAK', 5], ['CAFE', 3], ['TERZİ', 5], ['KIRTASİYE', 5], ['ÇİÇEKÇİ', 5], ['KURU TEMİZLEME', 5],
  ['TEKNİK SERVİS', 5], ['BÜFE', 3], ['PASTANE', 3], ['MOBİLYA', 5], ['GİYİM', 5], ['MANAV', 4], ['OPTİK', 5], ['ÇAY OCAĞI', 3], ['BERBER', 5], ['OTO YEDEK PARÇA', 5]
];
const SIGN = { w: 4096, h: 1536, cw: 341, ch: 42, cols: 12, rows: 36 };

interface ShopFront { x: number; z: number; nx: number; nz: number; w: number; cell: number; g: number; seed: number }

/** Six shop windows side by side */
function drawFronts(): THREE.CanvasTexture {
  const g = canvas(1536, 256);
  for (let k = 0; k < 6; k++) {
    const x = k * 256;
    g.save();
    g.beginPath(); g.rect(x, 0, 256, 256); g.clip();
    g.fillStyle = ['#e6e8e6', '#2c2f33', '#6b4a30', '#d9dadb', '#3a3d41', '#8d9296'][k];
    g.fillRect(x, 0, 256, 256);
    if (k === 5) {
      // Closed roller shutter
      for (let y = 0; y < 256; y += 9) { g.fillStyle = 'rgba(20,24,28,0.35)'; g.fillRect(x + 8, y, 240, 2.5); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x + 8, y + 4, 240, 2); }
      g.restore(); continue;
    }
    const s = g.createLinearGradient(0, 0, 0, 256);
    s.addColorStop(0, '#8a7a5e'); s.addColorStop(0.5, '#4d463c'); s.addColorStop(1, '#23211f');
    g.fillStyle = s; g.fillRect(x + 10, 10, 236, 236);
    // Goods on shelves, or tables in a cafe
    for (let r = 0; r < 4; r++) {
      const y = 40 + r * 44;
      if (k !== 2) { g.fillStyle = 'rgba(235,228,210,0.5)'; g.fillRect(x + 14, y + 26, 150, 3); }
      for (let i = 0; i < 15; i++) {
        const v = rnd(i + r * 20, k + 60);
        g.fillStyle = k === 0 ? `hsl(${v * 60 + 170},25%,${62 + v * 20}%)` : k === 1 ? `hsl(${v * 360},38%,${28 + v * 22}%)` : k === 3 ? `hsl(${v * 90 + 5},62%,${38 + v * 18}%)` : `hsl(${v * 360},18%,${40 + v * 26}%)`;
        if (k !== 2) g.fillRect(x + 16 + i * 10, y + 26 - 10 - v * 13, 8, 10 + v * 13);
        else if (i < 4) { g.beginPath(); g.arc(x + 34 + i * 40, 56 + r * 48, 5 + v * 6, 0, 7); g.fill(); }
      }
    }
    // Door, frames, reflection
    g.fillStyle = '#171a1d'; g.fillRect(x + 172, 26, 66, 220);
    g.fillStyle = 'rgba(120,150,170,0.55)'; g.fillRect(x + 178, 32, 54, 208);
    g.fillStyle = '#c4c8ca'; g.fillRect(x + 224, 120, 4, 46);
    g.fillStyle = ['#c4161c', '#d8d9da', '#2f2419', '#f0f0ee', '#22262a'][k];
    for (const [a, b, w, h] of [[0, 0, 256, 10], [0, 246, 256, 10], [0, 0, 9, 256], [247, 0, 9, 256], [166, 0, 7, 256], [84, 0, 5, 256]]) g.fillRect(x + a, b, w, h);
    g.fillStyle = 'rgba(196,216,230,0.16)';
    g.beginPath(); g.moveTo(x + 10, 170); g.lineTo(x + 120, 10); g.lineTo(x + 180, 10); g.lineTo(x + 30, 246); g.lineTo(x + 10, 246); g.fill();
    g.restore();
  }
  const t = new THREE.CanvasTexture(g.canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Lit from inside after dark. */
function litMaterial(map: THREE.Texture, glow: number, rough: number): THREE.MeshStandardMaterial {
  const m = weatherSurface(new THREE.MeshStandardMaterial({ map, roughness: rough, vertexColors: true }));
  m.customProgramCacheKey = () => `city-lit-${glow}`;
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += sampledDiffuseColor.rgb * uWx2.z * ${glow.toFixed(2)};`);
  };
  return m;
}

// --- geometry ---------------------------------------------------------------------------------------------------------

class Mesher {
  pos: number[] = []; nrm: number[] = []; uv: number[] = []; col: number[] = []; house: number[] = []; idx: number[] = [];
  constructor(private readonly uvSize: 2 | 3) {}
  quad(a: number[], b: number[], c: number[], d: number[], n: number[], uv: number[], layer: number, col: number[], house = 0): void {
    const o = this.pos.length / 3;
    this.pos.push(...a, ...b, ...c, ...d);
    for (let i = 0; i < 4; i++) {
      this.nrm.push(n[0], n[1], n[2]);
      if (this.uvSize === 3) { this.uv.push(uv[i * 2], uv[i * 2 + 1], layer); this.house.push(house); } else this.uv.push(uv[i * 2], uv[i * 2 + 1]);
      this.col.push(col[0], col[1], col[2]);
    }
    this.idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  tri(a: number[], b: number[], c: number[], n: number[], layer: number, col: number[], scale = 0.2): void {
    const o = this.pos.length / 3;
    for (const p of [a, b, c]) {
      this.pos.push(...p); this.nrm.push(n[0], n[1], n[2]); this.col.push(col[0], col[1], col[2]);
      if (this.uvSize === 3) { this.uv.push(p[0] * scale, p[2] * scale, layer); this.house.push(0); } else this.uv.push(p[0] * scale, p[2] * scale);
    }
    this.idx.push(o, o + 1, o + 2);
  }
  build(ox: number, oz: number): THREE.BufferGeometry | null {
    if (this.idx.length === 0) return null;
    for (let i = 0; i < this.pos.length; i += 3) { this.pos[i] -= ox; this.pos[i + 2] -= oz; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.uvSize === 3) {
      g.setAttribute('aUv', new THREE.Float32BufferAttribute(this.uv, 3));
      g.setAttribute('aHouse', new THREE.Float32BufferAttribute(this.house, 1));
    } else g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

const TINTS = [[1, 0.98, 0.94], [0.97, 0.93, 0.85], [0.95, 0.86, 0.72], [0.86, 0.89, 0.92], [0.98, 0.90, 0.80], [0.88, 0.92, 0.86], [0.93, 0.80, 0.70], [1, 1, 1]];
const lin = (hex: number): number[] => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const ROOF = [lin(0x9c978d), lin(0xa89c88), lin(0x8c8a86), lin(0xb0a898)];
const TILE = lin(0xa8502f);

export class CityBuildings {
  readonly group = new THREE.Group();
  readonly materials: THREE.Material[] = [];
  readonly textures: THREE.Texture[] = [];
  private readonly facade: THREE.MeshStandardMaterial;
  private readonly front: THREE.MeshStandardMaterial;
  private readonly sign: THREE.MeshStandardMaterial;
  /** ground level of every house */
  readonly baseY: Float32Array;
  private readonly fronts = new Map<number, ShopFront[]>();
  private readonly cells = new Map<string, number>();
  private readonly geos: THREE.BufferGeometry[] = [];

  /** `street(x, z)`: distance from a point to the nearest road edge that carries traffic, Infinity when none is near. */
  constructor(private readonly plan: CityPlan, private readonly ground: (x: number, z: number) => number, street: (x: number, z: number) => number) {
    const faces = arrayTexture(Array.from({ length: FACES }, (_, i) => drawFace(i)));
    this.facade = facadeMaterial(faces);
    const signs = this.drawSigns();
    const fronts = drawFronts();
    this.front = litMaterial(fronts, 0.75, 0.35);
    this.sign = litMaterial(signs, 0.9, 0.55);
    this.materials.push(this.facade, this.front, this.sign);
    this.textures.push(faces, signs, fronts);
    this.baseY = Float32Array.from(plan.buildings, (b) => {
      let y = -Infinity;
      for (let i = 0; i < b.p.length; i += 2) y = Math.max(y, ground(b.p[i], b.p[i + 1]));
      return y;
    });
    this.placeShops(street);
    this.buildWalls();
  }

  private drawSigns(): THREE.CanvasTexture {
    const g = canvas(SIGN.w, SIGN.h), names: Array<[string, number]> = [...TRADES];
    for (const s of this.plan.data.shops) names.push([s.n.toLocaleUpperCase('tr'), s.g]);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let i = 0;
    for (const [name, group] of names) {
      const key = `${group}|${name}`;
      if (this.cells.has(key) || i >= SIGN.cols * SIGN.rows) continue;
      this.cells.set(key, i);
      const x = (i % SIGN.cols) * SIGN.cw, y = Math.floor(i / SIGN.cols) * SIGN.ch, pal = GROUPS[group], [bg, fg] = pal[Math.floor(rnd(i, 77) * pal.length)];
      g.fillStyle = bg; g.fillRect(x, y, SIGN.cw, SIGN.ch);
      g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(x, y + SIGN.ch - 4, SIGN.cw, 4);
      g.fillStyle = fg;
      let left = 0;
      if (group === 1) { g.fillStyle = '#c4161c'; g.fillRect(x + 6, y + 5, 32, 32); g.fillStyle = '#fff'; g.font = '900 27px Arial, sans-serif'; g.fillText('E', x + 22, y + 22); g.fillStyle = fg; left = 34; }
      g.font = `${rnd(i, 5) > 0.75 ? 'italic ' : ''}800 26px "Segoe UI", Arial, sans-serif`;
      g.fillText(name, x + (SIGN.cw + left) / 2, y + SIGN.ch / 2 + 1, SIGN.cw - 22 - left);
      i++;
    }
    const t = new THREE.CanvasTexture(g.canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }

  private key(x: number, z: number): number { return (Math.floor(x / 320) + 4096) * 8192 + Math.floor(z / 320) + 4096; }

  /** Mapped shops first; the free ground floors along busy streets are filled up with nameless trades. */
  private placeShops(street: (x: number, z: number) => number): void {
    const add = (f: ShopFront) => { const k = this.key(f.x, f.z), l = this.fronts.get(k); if (l) l.push(f); else this.fronts.set(k, [f]); };
    const all: ShopFront[] = [];
    this.plan.shops.forEach((s, i) => {
      if (s.w === 0) return;
      const f = { x: s.x / 10, z: s.z / 10, nx: s.nx / 1000, nz: s.nz / 1000, w: s.w / 10, cell: this.cells.get(`${s.g}|${s.n.toLocaleUpperCase('tr')}`) ?? 0, g: s.g, seed: i };
      all.push(f);
      add(f);
    });
    for (const b of this.plan.buildings) {
      if (b.k !== 0 && b.k !== 6) continue;
      const n = b.p.length;
      for (let i = 0; i < n; i += 2) {
        const ax = b.p[i], az = b.p[i + 1], dx = b.p[(i + 2) % n] - ax, dz = b.p[(i + 3) % n] - az, l = Math.hypot(dx, dz);
        if (l < 7) continue;
        const ux = dx / l, uz = dz / l, nx = uz, nz = -ux, d = street(ax + dx / 2 + nx * 4, az + dz / 2 + nz * 4);
        if (d > 22 || d < -2 || rnd(b.id, i + 3) < (d < 12 ? 0.12 : 0.4)) continue;
        // The front has to look at the road, not away from it.
        if (street(ax + dx / 2 + nx * 7, az + dz / 2 + nz * 7) > d) continue;
        const count = Math.max(1, Math.floor((l - 0.6) / 5.2)), w = (l - 0.6) / count;
        for (let k = 0; k < count; k++) {
          const x = ax + ux * (0.3 + w * (k + 0.5)), z = az + uz * (0.3 + w * (k + 0.5)), seed = b.id * 31 + i * 7 + k;
          // Every now and then the entrance of the flats
          if (count > 2 && k === (b.id % count)) continue;
          if (all.some((o) => Math.abs(o.x - x) < 14 && Math.abs(o.z - z) < 14 && Math.hypot(o.x - x, o.z - z) < (o.w + w) / 2 - 0.3)) continue;
          const [name, g] = TRADES[Math.floor(rnd(seed, 13) * TRADES.length)];
          add({ x, z, nx, nz, w: w - 0.25, cell: this.cells.get(`${g}|${name}`)!, g, seed });
        }
      }
    }
  }

  /** All houses, in blocks of 480 m that are always present: the town keeps its silhouette at any distance. */
  private buildWalls(): void {
    const parts = new Map<string, Mesher>();
    for (const b of this.plan.buildings) {
      const k = `${Math.floor(b.cx / 480)},${Math.floor(b.cz / 480)}`;
      let m = parts.get(k);
      if (!m) parts.set(k, (m = new Mesher(3)));
      this.house(m, b, this.baseY[b.id]);
    }
    for (const [k, m] of parts) {
      const [ix, iz] = k.split(',').map(Number), geo = m.build(ix * 480, iz * 480);
      if (!geo) continue;
      const mesh = new THREE.Mesh(geo, this.facade);
      mesh.position.set(ix * 480, 0, iz * 480);
      mesh.receiveShadow = true;
      mesh.name = 'CityBlock';
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.geos.push(geo);
      this.group.add(mesh);
    }
  }

  private faceOf(b: CityBuilding): Face {
    return b.hotel ? Face.Hotel : b.k === 0 ? (Math.floor(rnd(b.id, 2) * 3) as Face) : b.k === 1 ? Face.House : b.k === 3 ? Face.Shed : b.k === 5 ? Face.Public : b.k === 6 ? Face.Hotel : Face.Plain;
  }

  private house(m: Mesher, b: CityBuilding, y0: number): void {
    const p = b.p, n = p.length / 2, face = this.faceOf(b), top = y0 + b.h;
    const tint = b.k === 2 ? [0.95, 0.98, 1] : b.k === 4 ? [1, 1, 0.98] : TINTS[Math.floor(rnd(b.id, 4) * TINTS.length)];
    const roof = b.k === 2 ? [0.80, 0.84, 0.86] : ROOF[b.id % ROOF.length], wall = b.k === 7 ? top - 0.35 : y0 - FOOT;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ax = p[i * 2], az = p[i * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1], l = Math.hypot(bx - ax, bz - az);
      if (l < 0.05) continue;
      const nx = (bz - az) / l, nz = -(bx - ax) / l;
      // Short returns and gable ends show plain wall; longer ones get whole bays.
      const bays = l < 3.4 ? 0 : Math.max(1, Math.round((l / PERIOD) * 2)), layer = bays === 0 ? Face.Plain : face;
      const floors = Math.max(1, Math.round(b.h / FLOOR)), u0 = bays === 1 ? 1 : 0, u1 = u0 + bays, lift = (b.k === 0 || b.k === 5 || b.hotel) && b.h > 6 ? 0.7 : 0;
      const col = tint;
      // The part below ground shows the plain foot of the wall.
      m.quad([bx, y0, bz], [ax, y0, az], [ax, top, az], [bx, top, bz], [nx, 0, nz], [u0, 0, u1, 0, u1, floors, u0, floors], layer, col, b.id % 977);
      if (wall < y0) m.quad([bx, wall, bz], [ax, wall, az], [ax, y0, az], [bx, y0, bz], [nx, 0, nz], [0, 0, 1, 0, 1, 0, 0, 0], Face.Plain, [0.62, 0.6, 0.56]);
      if (lift) {
        m.quad([bx, top, bz], [ax, top, az], [ax, top + lift, az], [bx, top + lift, bz], [nx, 0, nz], [0, 1, l / 3, 1, l / 3, 1.3, 0, 1.3], Face.Plain, col);
        m.quad([ax - nx * 0.2, top, az - nz * 0.2], [bx - nx * 0.2, top, bz - nz * 0.2], [bx - nx * 0.2, top + lift, bz - nz * 0.2], [ax - nx * 0.2, top + lift, az - nz * 0.2], [-nx, 0, -nz], [0, 1, l / 3, 1, l / 3, 1.3, 0, 1.3], Face.Plain, col);
        m.quad([bx, top + lift, bz], [ax, top + lift, az], [ax - nx * 0.2, top + lift, az - nz * 0.2], [bx - nx * 0.2, top + lift, bz - nz * 0.2], [0, 1, 0], [0, 1, 1, 1, 1, 1.1, 0, 1.1], Face.Plain, [0.85, 0.83, 0.8]);
      }
    }
    if (b.k === 2 || (b.k === 1 && n === 4) || b.k === 4) {
      // Low hipped roof, or the ridge of a greenhouse
      const eave = b.k === 1 ? 0.45 : 0, rise = b.k === 2 ? 1.5 : b.k === 1 ? Math.min(2.6, b.r * 0.32) : 0.4, col = b.k === 1 ? TILE : roof;
      const len = [0, 1].map((i) => Math.hypot(p[((i + 1) % n) * 2] - p[i * 2], p[((i + 1) % n) * 2 + 1] - p[i * 2 + 1]));
      const out = (i: number): number[] => { const x = p[i * 2], z = p[i * 2 + 1], d = Math.hypot(x - b.cx, z - b.cz) || 1; return [x + ((x - b.cx) / d) * eave, top, z + ((z - b.cz) / d) * eave]; };
      const ridge = (i: number): number[] => {
        if (n !== 4) return [b.cx, top + rise, b.cz];
        // Two ridge points, pulled towards the short sides
        const long = len[0] >= len[1] ? 0 : 1, share = Math.max(0, 1 - Math.min(len[0], len[1]) / Math.max(len[0], len[1])) * 0.5, side = long === 0 ? (i === 0 || i === 3 ? -1 : 1) : i < 2 ? -1 : 1;
        const a = long === 0 ? 0 : 1, dx = p[((a + 1) % 4) * 2] - p[a * 2], dz = p[((a + 1) % 4) * 2 + 1] - p[a * 2 + 1];
        return [b.cx + dx * share * side, top + rise, b.cz + dz * share * side];
      };
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, A = out(i), B = out(j), C = ridge(j), D = ridge(i);
        const e1 = [A[0] - B[0], 0, A[2] - B[2]], e2 = [(C[0] + D[0]) / 2 - B[0], rise, (C[2] + D[2]) / 2 - B[2]];
        const N = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], l = Math.hypot(N[0], N[1], N[2]) || 1, s = N[1] < 0 ? -1 : 1;
        const nn = N.map((v) => (v / l) * s);
        m.tri(B, A, C, nn, Face.Plain, col);
        m.tri(A, D, C, nn, Face.Plain, col);
        if (eave) m.quad([A[0], top - 0.02, A[2]], [B[0], top - 0.02, B[2]], [b.cx, top - 0.02, b.cz], [b.cx, top - 0.02, b.cz], [0, -1, 0], [0, 0, 1, 0, 1, 0.1, 0, 0.1], Face.Plain, [0.7, 0.66, 0.6]);
      }
    } else {
      const ring = Array.from({ length: n }, (_, i) => new THREE.Vector2(p[i * 2], p[i * 2 + 1]));
      for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(ring, [])) {
        const P = (q: number): number[] => [ring[q].x, top, ring[q].y];
        const cross = (ring[j].x - ring[i].x) * (ring[k].y - ring[i].y) - (ring[j].y - ring[i].y) * (ring[k].x - ring[i].x);
        if (cross > 0) m.tri(P(i), P(k), P(j), [0, 1, 0], Face.Plain, roof); else m.tri(P(i), P(j), P(k), [0, 1, 0], Face.Plain, roof);
        if (b.k === 7) { const L = (q: number): number[] => [ring[q].x, top - 0.35, ring[q].y]; if (cross > 0) m.tri(L(i), L(j), L(k), [0, -1, 0], Face.Plain, [0.8, 0.8, 0.8]); else m.tri(L(i), L(k), L(j), [0, -1, 0], Face.Plain, [0.8, 0.8, 0.8]); }
      }
    }
    if (b.k === 4) this.mosque(m, b, y0, top);
    if (b.k === 0 && b.h > 11) {
      // Lift and stair housing
      const s = 1.5, w = 3.1 * 0.5, a = Math.atan2(p[3] - p[1], p[2] - p[0]), c = Math.cos(a), d = Math.sin(a), q = (u: number, v: number, y: number): number[] => [b.cx + c * u - d * v, y, b.cz + d * u + c * v];
      const h = top + 2.7, R = [[-s, -w], [s, -w], [s, w], [-s, w]];
      if (this.insideHouse(b, b.cx, b.cz)) {
        for (let i = 0; i < 4; i++) {
          const [u, v] = R[i], [e, f] = R[(i + 1) % 4], l = Math.hypot(e - u, f - v), nu = (f - v) / l, nv = -(e - u) / l;
          m.quad(q(e, f, top), q(u, v, top), q(u, v, h), q(e, f, h), [c * nu - d * nv, 0, d * nu + c * nv], [0, 1, 1, 1, 1, 2, 0, 2], Face.Plain, tint);
        }
        m.quad(q(-s, w, h), q(s, w, h), q(s, -w, h), q(-s, -w, h), [0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1], Face.Plain, roof);
      }
    }
  }

  private insideHouse(b: CityBuilding, x: number, z: number): boolean {
    let odd = false;
    for (let i = 0, j = b.p.length - 2; i < b.p.length; j = i, i += 2) if (b.p[i + 1] > z !== b.p[j + 1] > z && x < ((b.p[j] - b.p[i]) * (z - b.p[i + 1])) / (b.p[j + 1] - b.p[i + 1]) + b.p[i]) odd = !odd;
    return odd;
  }

  /** Dome with lead cover, and a minaret with two balconies */
  private mosque(m: Mesher, b: CityBuilding, y0: number, top: number): void {
    const R = Math.min(9, b.r * 0.55), lead = [0.42, 0.47, 0.50], N = 18, M = 6;
    const lathe = (cx: number, cz: number, prof: Array<[number, number]>, col: number[], seg: number) => {
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * 6.2832, e = ((i + 1) / seg) * 6.2832;
        for (let k = 0; k + 1 < prof.length; k++) {
          const [r, y] = prof[k], [r2, y2] = prof[k + 1], h = (a + e) / 2, sl = Math.hypot(r - r2, y2 - y) || 1, ny = (r - r2) / sl, nh = (y2 - y) / sl;
          const pt = (rr: number, yy: number, t: number): number[] => [cx + Math.cos(t) * rr, yy, cz + Math.sin(t) * rr];
          m.quad(pt(r, y, e), pt(r, y, a), pt(r2, y2, a), pt(r2, y2, e), [Math.cos(h) * nh, ny, Math.sin(h) * nh], [0, 1, 0.3, 1, 0.3, 1.3, 0, 1.3], Face.Plain, col);
        }
      }
    };
    lathe(b.cx, b.cz, [[R * 1.04, top], [R * 1.04, top + 1.4]], [0.95, 0.94, 0.9], N);
    lathe(b.cx, b.cz, Array.from({ length: M + 1 }, (_, i): [number, number] => [R * Math.cos((i / M) * 1.5708), top + 1.4 + R * 0.86 * Math.sin((i / M) * 1.5708)]), lead, N);
    let best = 0;
    for (let i = 0; i < b.p.length; i += 2) if (b.p[i] + b.p[i + 1] > b.p[best] + b.p[best + 1]) best = i;
    const x = b.p[best] + 1.6, z = b.p[best + 1] + 1.6, stone = [0.95, 0.93, 0.88];
    lathe(x, z, [[1.5, y0 - 2], [1.5, y0 + 6], [1.0, y0 + 8], [0.95, y0 + 19], [1.7, y0 + 20], [1.7, y0 + 21.1], [0.85, y0 + 21.1], [0.8, y0 + 27], [1.35, y0 + 27.8], [1.35, y0 + 28.8], [0.75, y0 + 28.8], [0.72, y0 + 31]], stone, 10);
    lathe(x, z, [[0.95, y0 + 31], [0.02, y0 + 36.5]], lead, 10);
  }

  /** Shop fronts of one 320 m square; only shown near the player. */
  *buildNear(cix: number, ciz: number): Generator<void, THREE.Group> {
    const out = new THREE.Group(), ox = cix * 320, oz = ciz * 320, solid = new Mesher(3), glass = new Mesher(2), signs = new Mesher(2);
    for (const f of this.fronts.get((cix + 4096) * 8192 + ciz + 4096) ?? []) { this.shop(solid, glass, signs, f); yield; }
    for (const [m, mat] of [[solid, this.facade], [glass, this.front], [signs, this.sign]] as Array<[Mesher, THREE.Material]>) {
      const geo = m.build(ox, oz);
      if (!geo) continue;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      out.add(mesh);
    }
    out.position.set(ox, 0, oz);
    return out;
  }

  /** Balconies of one square of `size` metres; the facade texture stands in for them further away. */
  *buildBalconies(ix: number, iz: number, size: number): Generator<void, THREE.Mesh | null> {
    const m = new Mesher(3);
    for (const b of this.plan.buildings) if (Math.floor(b.cx / size) === ix && Math.floor(b.cz / size) === iz && (b.k === 0 || b.hotel) && b.h > 6) { this.balconies(m, b); yield; }
    const geo = m.build(ix * size, iz * size);
    if (!geo) return null;
    const mesh = new THREE.Mesh(geo, this.facade);
    mesh.position.set(ix * size, 0, iz * size);
    mesh.receiveShadow = true;
    mesh.name = 'CityBalconies';
    return mesh;
  }

  private box(m: Mesher, x: number, z: number, ux: number, uz: number, nx: number, nz: number, u0: number, u1: number, d0: number, d1: number, y0: number, y1: number, col: number[]): void {
    const p = (u: number, d: number, y: number): number[] => [x + ux * u + nx * d, y, z + uz * u + nz * d], t = [0, 1, 0.4, 1, 0.4, 1.4, 0, 1.4], L = Face.Plain;
    m.quad(p(u1, d1, y0), p(u0, d1, y0), p(u0, d1, y1), p(u1, d1, y1), [nx, 0, nz], t, L, col);
    m.quad(p(u0, d1, y0), p(u0, d0, y0), p(u0, d0, y1), p(u0, d1, y1), [-ux, 0, -uz], t, L, col);
    m.quad(p(u1, d0, y0), p(u1, d1, y0), p(u1, d1, y1), p(u1, d0, y1), [ux, 0, uz], t, L, col);
    m.quad(p(u1, d1, y1), p(u0, d1, y1), p(u0, d0, y1), p(u1, d0, y1), [0, 1, 0], t, L, col);
    m.quad(p(u0, d1, y0), p(u1, d1, y0), p(u1, d0, y0), p(u0, d0, y0), [0, -1, 0], t, L, col.map((v) => v * 0.8));
  }

  private balconies(m: Mesher, b: CityBuilding): void {
    const p = b.p, n = p.length / 2, y0 = this.baseY[b.id], floors = Math.max(1, Math.round(b.h / FLOOR)), fh = b.h / floors, face = this.faceOf(b);
    const tint = TINTS[Math.floor(rnd(b.id, 4) * TINTS.length)], rail = face === Face.FlatsB || face === Face.Hotel ? [0.55, 0.66, 0.72] : face === Face.FlatsC ? [0.16, 0.17, 0.19] : tint;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, ax = p[i * 2], az = p[i * 2 + 1], dx = p[j * 2] - ax, dz = p[j * 2 + 1] - az, l = Math.hypot(dx, dz);
      const bays = l < 3.4 ? 0 : Math.max(1, Math.round((l / PERIOD) * 2));
      if (bays < 2) continue;
      const ux = dx / l, uz = dz / l, nx = uz, nz = -ux, w = l / bays;
      // The texture starts at the end of the edge and puts balconies into the even bays.
      for (let k = 0; k < bays; k += 2) {
        const u1 = l - k * w - 0.1, u0 = u1 - w + 0.2, depth = 1.25 + rnd(b.id, 8) * 0.3;
        for (let f = 1; f < floors; f++) {
          const y = y0 + f * fh;
          // Only the faces somebody can see: hundreds of these stand around every street.
          const q = (u: number, d: number, h: number): number[] => [ax + ux * u + nx * d, h, az + uz * u + nz * d], t = [0, 1, 0.4, 1, 0.4, 1.4, 0, 1.4], L = Face.Plain, slab = [0.86, 0.84, 0.8], out = [nx, 0, nz], back = [-nx, 0, -nz], y1 = y + 0.95, D = depth;
          m.quad(q(u1, D, y - 0.16), q(u0, D, y - 0.16), q(u0, D, y), q(u1, D, y), out, t, L, slab);
          m.quad(q(u0, D, y - 0.16), q(u1, D, y - 0.16), q(u1, 0, y - 0.16), q(u0, 0, y - 0.16), [0, -1, 0], t, L, [0.68, 0.66, 0.63]);
          if (face === Face.FlatsC) {
            m.quad(q(u1, D, y + 0.9), q(u0, D, y + 0.9), q(u0, D, y + 0.97), q(u1, D, y + 0.97), out, t, L, rail);
            for (let k2 = 0; k2 <= 7; k2++) { const u = u0 + ((u1 - u0 - 0.04) * k2) / 7; m.quad(q(u + 0.04, D, y), q(u, D, y), q(u, D, y + 0.9), q(u + 0.04, D, y + 0.9), out, t, L, rail); }
          } else {
            m.quad(q(u1, D, y), q(u0, D, y), q(u0, D, y1), q(u1, D, y1), out, t, L, rail);
            m.quad(q(u0, D - 0.1, y), q(u1, D - 0.1, y), q(u1, D - 0.1, y1), q(u0, D - 0.1, y1), back, t, L, rail);
            m.quad(q(u1, D, y1), q(u0, D, y1), q(u0, D - 0.1, y1), q(u1, D - 0.1, y1), [0, 1, 0], t, L, rail);
          }
          m.quad(q(u0, D, y - 0.16), q(u0, 0, y - 0.16), q(u0, 0, y1), q(u0, D, y1), [-ux, 0, -uz], t, L, rail);
          m.quad(q(u1, 0, y - 0.16), q(u1, D, y - 0.16), q(u1, D, y1), q(u1, 0, y1), [ux, 0, uz], t, L, rail);
        }
      }
    }
  }

  private shop(solid: Mesher, glass: Mesher, signs: Mesher, f: ShopFront): void {
    const ux = -f.nz, uz = f.nx, w = f.w / 2, y = this.ground(f.x + f.nx * 0.8, f.z + f.nz * 0.8), W = [1, 1, 1];
    const p = (u: number, d: number, h: number): number[] => [f.x + ux * u + f.nx * d, y + h, f.z + uz * u + f.nz * d], N = [f.nx, 0, f.nz];
    const style = f.g === 1 ? 0 : f.g === 3 ? 2 : f.g === 4 ? 3 : rnd(f.seed, 21) > 0.9 ? 5 : rnd(f.seed, 22) > 0.5 ? 1 : 4, count = Math.max(1, Math.round(f.w / 3.6));
    // u grows to the left when seen from the street, so the texture runs the other way.
    for (let k = 0; k < count; k++) {
      const a = -w + (f.w * k) / count, b = a + f.w / count, t0 = style / 6 + 0.002, t1 = (style + 1) / 6 - 0.002;
      glass.quad(p(b, 0.07, 0.02), p(a, 0.07, 0.02), p(a, 0.07, 2.62), p(b, 0.07, 2.62), N, [t0, 0, t1, 0, t1, 1, t0, 1], 0, W);
    }
    this.box(solid, f.x, f.z, ux, uz, f.nx, f.nz, -w, w, 0, 0.2, y + 2.6, y + 3.32, [0.3, 0.3, 0.3]);
    const cx = f.cell % SIGN.cols, cy = Math.floor(f.cell / SIGN.cols), sw = Math.min(w - 0.05, 2.9);
    const s0 = (cx * SIGN.cw + 1.5) / SIGN.w, s1 = ((cx + 1) * SIGN.cw - 1.5) / SIGN.w, t1 = 1 - (cy * SIGN.ch + 1.5) / SIGN.h, t0 = 1 - ((cy + 1) * SIGN.ch - 1.5) / SIGN.h;
    signs.quad(p(sw, 0.22, 2.64), p(-sw, 0.22, 2.64), p(-sw, 0.22, 3.28), p(sw, 0.22, 3.28), N, [s0, t0, s1, t0, s1, t1, s0, t1], 0, W);
    if (rnd(f.seed, 31) > 0.45) {
      // Awning with a scalloped edge in the shop's colour
      const c = [lin(0xb03a2a), lin(0x2f6b45), lin(0x2b4f7c), lin(0xd9c9a4), lin(0x6b2d3e)][Math.floor(rnd(f.seed, 32) * 5)], d = 1.35, h1 = 2.62, h0 = 2.18, sl = Math.hypot(d, h1 - h0), q = [0, 1, 1, 1, 1, 1.4, 0, 1.4];
      const up = [(f.nx * (h1 - h0)) / sl, d / sl, (f.nz * (h1 - h0)) / sl];
      solid.quad(p(w, d, h0), p(-w, d, h0), p(-w, 0.2, h1), p(w, 0.2, h1), up, q, Face.Plain, c);
      solid.quad(p(-w, d, h0), p(w, d, h0), p(w, 0.2, h1), p(-w, 0.2, h1), up.map((v) => -v), q, Face.Plain, c.map((v) => v * 0.6));
      solid.quad(p(w, d, h0 - 0.2), p(-w, d, h0 - 0.2), p(-w, d, h0), p(w, d, h0), N, q, Face.Plain, c.map((v) => v * 0.9));
    }
  }

  dispose(): void {
    for (const g of this.geos) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
  }
}
