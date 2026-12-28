import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { weatherSurface } from '../render/atmosphere';
import { seeThrough, THROUGH } from '../render/foliage';

/** Leaves, ferns and tea drawn in code */

function rng(seed: number): () => number { let s = seed; return () => { s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5; return ((s ^ (s >>> 13)) >>> 0) / 4294967296; }; }

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D, r: () => number) => void, seed: number, back: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  draw(g, rng(seed));
  // Leaf colour under the transparent parts keeps the smaller mip levels from fringing dark.
  const d = g.getImageData(0, 0, w, h), bg = new THREE.Color(back).convertLinearToSRGB(), rgb = [bg.r * 255, bg.g * 255, bg.b * 255];
  for (let i = 0; i < d.data.length; i += 4) if (d.data[i + 3] < 8) { d.data[i] = rgb[0]; d.data[i + 1] = rgb[1]; d.data[i + 2] = rgb[2]; d.data[i + 3] = 1; }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.premultiplyAlpha = false;
  return t;
}

const leaf = (g: CanvasRenderingContext2D, x: number, y: number, l: number, w: number, a: number, fill: string, rib: string): void => {
  g.save();
  g.translate(x, y); g.rotate(a);
  g.fillStyle = fill;
  g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(l * 0.45, -w, l, 0); g.quadraticCurveTo(l * 0.45, w, 0, 0); g.fill();
  g.strokeStyle = rib; g.lineWidth = Math.max(0.7, w * 0.12);
  g.beginPath(); g.moveTo(0, 0); g.lineTo(l * 0.9, 0); g.stroke();
  g.restore();
};

/** A twig full of leaves */
const twig = (hue: number, light: number, flowers = false) => (g: CanvasRenderingContext2D, r: () => number): void => {
  for (let i = 0; i < 420; i++) {
    const a = r() * 6.283, d = Math.sqrt(r()) * 104, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d * 0.94, k = i / 420, L = light * (0.55 + 0.62 * k) * (0.85 + r() * 0.3);
    leaf(g, x, y, 16 + r() * 11, 5.2 + r() * 3, a + (r() - 0.5) * 1.9, `hsl(${hue + r() * 16 - 8},${46 + r() * 14}%,${L}%)`, `hsl(${hue - 8},38%,${L * 1.25}%)`);
  }
  if (flowers) for (let i = 0; i < 9; i++) {
    const a = r() * 6.283, d = Math.sqrt(r()) * 84, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d;
    for (let k = 0; k < 13; k++) { g.fillStyle = `hsl(${292 + r() * 22},${48 + r() * 18}%,${58 + r() * 20}%)`; g.beginPath(); g.arc(x + (r() - 0.5) * 25, y + (r() - 0.5) * 21, 4 + r() * 3.5, 0, 7); g.fill(); }
  }
};

const frond = (g: CanvasRenderingContext2D, r: () => number): void => {
  // One fern frond, tip at the top
  for (let i = 0; i < 27; i++) {
    const v = i / 26, y = 250 - v * 244, l = 58 * Math.sin(Math.PI * Math.min(1, 0.16 + v * 0.84)) ** 0.8 * (1 - v * 0.25) + 3;
    for (const e of [-1, 1]) {
      const L = 25 + v * 13 + r() * 6;
      leaf(g, 64, y, l, 5.4 * (1 - v * 0.5), (e > 0 ? 0 : Math.PI) - e * (0.42 + v * 0.35), `hsl(${92 + r() * 14},${50 + r() * 12}%,${L}%)`, `hsl(84,40%,${L * 1.3}%)`);
    }
  }
  g.strokeStyle = '#7d8a3c'; g.lineWidth = 2.4; g.beginPath(); g.moveTo(64, 256); g.lineTo(64, 14); g.stroke();
};

/** Tile of tea leaves without any gap */
const teaWall = (g: CanvasRenderingContext2D, r: () => number): void => {
  g.fillStyle = '#1f3d12'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) {
    const x = r() * 256, y = r() * 256, k = i / 900, L = 15 + k * 24 + r() * 6, a = -1.57 + (r() - 0.5) * 2.4, f = `hsl(${88 + r() * 16},${52 + r() * 12}%,${L}%)`;
    for (const ox of [-256, 0, 256]) for (const oy of [-256, 0, 256]) if (x + ox > -30 && x + ox < 286 && y + oy > -30 && y + oy < 286) leaf(g, x + ox, y + oy, 15 + r() * 0.001, 5, a, f, `hsl(80,40%,${L * 1.3}%)`);
  }
};

/** Double-sided cards normally flip their normal on the back face, which would undo the crown shading. */
export function leafMaterial(map: THREE.Texture, alphaTest: number, see = false): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, vertexColors: true, alphaTest, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 1, metalness: 0, envMapIntensity: 0.55 });
  m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;').replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${THROUGH}`); };
  m.customProgramCacheKey = () => 'foliage-valley';
  weatherSurface(m, 'leaf');
  return see ? seeThrough(m) : m;
}

const paint = (g: THREE.BufferGeometry, f: (x: number, y: number, z: number) => [number, number, number]): THREE.BufferGeometry => {
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) c.set(f(p.getX(i), p.getY(i), p.getZ(i)), i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
};
const around = (g: THREE.BufferGeometry, cy: number, up: number): void => {
  const p = g.attributes.position, n = g.attributes.normal, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.set(p.getX(i), (p.getY(i) - cy) * 0.9 + up, p.getZ(i)).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
};

export interface LeafTree { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry; far: THREE.BufferGeometry }

/** `slim`: alder with several storeys, otherwise a broad beech */
function leafTree(slim: boolean, seed: number): LeafTree {
  const r = rng(seed), H = slim ? 9.5 : 8.6, parts: THREE.BufferGeometry[] = [], cards: THREE.BufferGeometry[] = [], base = slim ? 2.7 : 2.9;
  const limb = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number) => {
    const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r1, r0, d.length(), 6, 1, true).translate(0, d.length() / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(a.x, a.y, a.z);
    parts.push(g);
  };
  const root = new THREE.Vector3(0, -0.4, 0), knee = new THREE.Vector3(0.18, base, -0.1), tip = new THREE.Vector3(-0.1, H * 0.86, 0.15);
  limb(root, knee, slim ? 0.21 : 0.26, slim ? 0.15 : 0.19);
  limb(knee, tip, slim ? 0.15 : 0.19, 0.04);
  const n = slim ? 24 : 26;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, y = base + (H - base - 0.7) * t, spread = (slim ? 1.75 : 2.7) * Math.sin(Math.PI * (0.20 + 0.72 * t)) * (0.7 + r() * 0.45), a = i * 2.4 + r() * 0.6;
    const c = new THREE.Vector3(Math.cos(a) * spread, y + (r() - 0.5) * 0.5, Math.sin(a) * spread), size = (slim ? 2.35 : 2.9) * (0.8 + r() * 0.35) * (1 - 0.25 * t);
    if (i % 4 === 0) limb(new THREE.Vector3(0, y - spread * 0.55, 0), c, 0.07, 0.025);
    for (let k = 0; k < 2; k++) cards.push(new THREE.PlaneGeometry(size, size).rotateZ(r() * 6.28).rotateX((r() - 0.5) * 1.1).rotateY(a + k * 1.57 + (r() - 0.5) * 0.5).translate(c.x, c.y, c.z));
  }
  const trunk = mergeGeometries(parts, false)!, crown = mergeGeometries(cards, false)!, cy = base + (H - base) * 0.42;
  trunk.deleteAttribute('uv');
  paint(trunk, (_x, y) => { const k = 0.8 + 0.25 * Math.sin(y * 9); return y < 0.7 ? [0.09 * k, 0.12 * k, 0.045 * k] : slim ? [0.16 * k, 0.135 * k, 0.11 * k] : [0.24 * k, 0.22 * k, 0.19 * k]; });
  around(crown, cy, 0.9);
  paint(crown, (x, y, z) => { const k = 0.50 + 0.50 * Math.max(Math.min(1, Math.hypot(x, z) / (slim ? 2.0 : 2.9)), ((y - base) / (H - base)) ** 2); return [k, k, k]; });
  // Far away: two crossed pictures built from the same twigs
  const f: THREE.BufferGeometry[] = [], q = rng(seed + 5);
  for (let i = 0; i < 7; i++) {
    const t = (i + 0.5) / 7, y = base + (H - base - 1.1) * t, s = (slim ? 3.9 : 5.0) * Math.sin(Math.PI * (0.24 + 0.6 * t)), a = i * 1.3 + q();
    f.push(new THREE.PlaneGeometry(s, s * 0.85).rotateZ(q() * 6).rotateY(a).translate(Math.cos(i * 2.4) * 0.6, y, Math.sin(i * 2.4) * 0.6));
  }
  const far = mergeGeometries(f, false)!;
  around(far, cy, 0.9);
  paint(far, (_x, y) => { const k = 0.62 + 0.3 * ((y - base) / (H - base)); return [k, k, k]; });
  return { trunk, crown, far };
}

function fern(): THREE.BufferGeometry {
  const r = rng(17), parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 8; i++) {
    const g = new THREE.PlaneGeometry(0.42, 1, 1, 3).translate(0, 0.5, 0), p = g.attributes.position, a = i * 0.785 + r() * 0.4, l = 0.85 + r() * 0.4;
    for (let k = 0; k < p.count; k++) { const v = p.getY(k); p.setXYZ(k, p.getX(k), Math.sin(v * 1.9) * 0.62 * l, (v * 0.55 + v * v * 0.3) * l); }
    parts.push(g.rotateY(a));
  }
  const g = mergeGeometries(parts, false)!;
  around(g, 0, 1.1);
  return paint(g, (x, y, z) => { const k = 0.40 + 0.6 * Math.min(1, Math.hypot(x, z) / 0.5 + y * 0.3); return [k, k, k]; });
}

/** Rhododendron: a dense bush of twigs */
function bush(): THREE.BufferGeometry {
  const r = rng(29), parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 9; i++) { const a = i * 2.4, d = i ? 0.35 + r() * 0.35 : 0, s = 1.1 + r() * 0.4; parts.push(new THREE.PlaneGeometry(s, s).rotateZ(r() * 6).rotateX((r() - 0.5) * 0.9).rotateY(a).translate(Math.cos(a) * d, 0.45 + r() * 0.65, Math.sin(a) * d)); }
  const g = mergeGeometries(parts, false)!;
  around(g, 0.4, 0.6);
  return paint(g, (_x, y) => { const k = 0.45 + 0.5 * Math.min(1, y / 1.1); return [k, k, k]; });
}

/** Clipped hedge of tea, 3 m long, rounded at the top */
function hedge(): THREE.BufferGeometry {
  const L = 7, prof: Array<[number, number]> = [[-0.52, 0], [-0.62, 0.38], [-0.44, 0.70], [0, 0.80], [0.44, 0.70], [0.62, 0.38], [0.52, 0]], pos: number[] = [], uv: number[] = [], idx: number[] = [], r = rng(41), W = prof.length;
  for (let i = 0; i <= L; i++) for (const [k, [x, y]] of prof.entries()) {
    const e = i === 0 || i === L ? 0.45 : 1, u = (i / L - 0.5) * 3.1;
    pos.push(x * e + (r() - 0.5) * 0.09, y * (e < 1 ? 0.7 : 1) + (y ? (r() - 0.5) * 0.08 : -0.25), u);
    uv.push(k * 0.32, u * 0.6);
    if (i < L && k + 1 < W) { const v = i * W + k; idx.push(v, v + W, v + 1, v + 1, v + W, v + W + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return paint(g, (_x, y) => { const k = 0.42 + 0.7 * Math.max(0, y); return [k, k, k]; });
}
function hedgeFar(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.62, 0.62, 3, 5, 1, true).rotateY(0.31).rotateX(Math.PI / 2).translate(0, 0.16, 0);
  return paint(g, (_x, y) => { const k = 0.5 + 0.55 * Math.max(0, y); return [k, k, k]; });
}

export function plantKit(): { trees: [LeafTree, LeafTree]; fern: THREE.BufferGeometry; bush: THREE.BufferGeometry; hedge: THREE.BufferGeometry; hedgeFar: THREE.BufferGeometry; mats: { twig: [THREE.Material, THREE.Material]; twigFar: [THREE.Material, THREE.Material]; bark: THREE.Material; fern: THREE.Material; bush: THREE.Material; tea: THREE.Material }; textures: THREE.Texture[] } {
  const a = canvasTex(256, 256, twig(98, 27), 3, '#2c4715'), b = canvasTex(256, 256, twig(90, 28), 8, '#40591a'), f = canvasTex(128, 256, frond, 12, '#3a5a1c'), d = canvasTex(256, 256, twig(112, 24, true), 21, '#2a4218'), t = canvasTex(256, 256, teaWall, 33, '#2c4a16');
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  const bark = seeThrough(weatherSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, envMapIntensity: 0.6 }))), tea = weatherSurface(new THREE.MeshStandardMaterial({ map: t, vertexColors: true, roughness: 0.95, envMapIntensity: 0.6 }), 'leaf');
  return {
    trees: [leafTree(true, 71), leafTree(false, 72)], fern: fern(), bush: bush(), hedge: hedge(), hedgeFar: hedgeFar(),
    mats: { twig: [leafMaterial(a, 0.38, true), leafMaterial(b, 0.38, true)], twigFar: [leafMaterial(a, 0.30), leafMaterial(b, 0.30)], bark, fern: leafMaterial(f, 0.34), bush: leafMaterial(d, 0.36), tea },
    textures: [a, b, f, d, t]
  };
}
