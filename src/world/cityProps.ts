import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { weatherSurface } from '../render/atmosphere';
import { seeThrough } from '../render/foliage';
import { canvas, rnd } from './cityBuildings';

/** Street furniture, trees and parked cars: small models drawn as instances, forward = +Z, standing on y = 0. */

export type PropKind =
  | 'lamp' | 'lamp2' | 'signal' | 'shelter' | 'bench' | 'bin' | 'tree' | 'bush' | 'hedge' | 'car' | 'van' | 'solar'
  | 'planter' | 'bollard' | 'playset' | 'table' | 'fountain' | 'canopy' | 'goal' | 'sign';

/** Largest number in view at once, and how far away it is still drawn (m) */
export const PROP_LIMITS: Record<PropKind, [number, number]> = {
  lamp: [700, 700], lamp2: [220, 900], signal: [90, 500], shelter: [40, 500], bench: [260, 220], bin: [260, 200], tree: [2600, 760], bush: [2600, 300],
  hedge: [900, 330], car: [900, 460], van: [220, 460], solar: [1400, 300], planter: [220, 240], bollard: [700, 170], playset: [24, 420],
  table: [420, 240], fountain: [12, 500], canopy: [14, 700], goal: [50, 420], sign: [120, 300]
};

const paint = (g: THREE.BufferGeometry, hex: number, y0Shade = 1): THREE.BufferGeometry => {
  const q = g.index ? g.toNonIndexed() : g, n = q.attributes.position.count, c = new THREE.Color(hex), a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const k = y0Shade === 1 ? 1 : y0Shade + (1 - y0Shade) * Math.min(1, Math.max(0, q.attributes.position.getY(i))); a.set([c.r * k, c.g * k, c.b * k], i * 3); }
  q.setAttribute('color', new THREE.BufferAttribute(a, 3));
  for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv', 'color', 'aLamp'].includes(k)) q.deleteAttribute(k);
  return q;
};
export const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number, ry = 0, rx = 0): THREE.BufferGeometry =>
  paint(new THREE.BoxGeometry(w, h, d).rotateX(rx).rotateY(ry).translate(x, y, z), hex);
const tube = (r0: number, r1: number, h: number, x: number, y: number, z: number, hex: number, seg = 7): THREE.BufferGeometry =>
  paint(new THREE.CylinderGeometry(r1, r0, h, seg).translate(x, y + h / 2, z), hex);
const merge = (l: THREE.BufferGeometry[]): THREE.BufferGeometry => mergeGeometries(l, false)!;
const lampOf = (g: THREE.BufferGeometry, v: number): THREE.BufferGeometry => {
  g.setAttribute('aLamp', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(v), 1));
  return g;
};

const STEEL = 0x6f7880, DARK = 0x24282c;

function lamp(arms: number): THREE.BufferGeometry {
  const H = arms === 2 ? 9 : 7.4, parts = [lampOf(tube(0.1, 0.06, H, 0, 0, 0, STEEL), 0), lampOf(tube(0.17, 0.15, 0.7, 0, 0, 0, 0x4a5157), 0)];
  for (let k = 0; k < arms; k++) {
    const s = k ? -1 : 1;
    parts.push(lampOf(box(0.06, 0.06, 1.7, 0, H + 0.12, s * 0.8, STEEL, 0, s * -0.14), 0), lampOf(box(0.24, 0.09, 0.62, 0, H + 0.26, s * 1.75, 0xb9bfc2), 0), lampOf(box(0.19, 0.03, 0.5, 0, H + 0.2, s * 1.75, 0xffffff), 4));
  }
  return merge(parts);
}

function signal(): THREE.BufferGeometry {
  const parts = [lampOf(tube(0.08, 0.07, 5.3, 0, 0, 0, 0x2b2f33), 0), lampOf(box(3.6, 0.09, 0.09, 1.7, 5.25, 0, 0x2b2f33), 0)];
  // One head on the post at eye level, one hanging over the lane. They look back along -Z, at the traffic.
  for (const [x, y] of [[0, 2.55], [3.2, 4.75]]) {
    parts.push(lampOf(box(0.34, 1.0, 0.26, x, y, -0.12, 0x15181a), 0));
    [0.31, 0, -0.31].forEach((dy, i) => {
      parts.push(lampOf(paint(new THREE.CircleGeometry(0.115, 14).rotateY(Math.PI).translate(x, y + dy, -0.262), [0xd01818, 0xe09010, 0x16b04a][i]), i + 1));
      parts.push(lampOf(box(0.26, 0.03, 0.16, x, y + dy + 0.13, -0.32, 0x15181a), 0));
    });
  }
  return merge(parts);
}

function shelter(): THREE.BufferGeometry {
  const p = [box(4.2, 0.1, 1.7, 0, 2.55, 0, 0x3a4046), box(4.0, 0.04, 1.5, 0, 2.49, 0, 0xd8dcdf)];
  for (const x of [-2, 2]) p.push(box(0.08, 2.5, 0.08, x, 1.25, -0.72, STEEL), box(0.08, 2.5, 0.08, x, 1.25, 0.6, STEEL));
  p.push(box(3.9, 1.75, 0.03, 0, 1.35, -0.74, 0x86a4b0), box(0.03, 1.75, 1.2, -2, 1.35, -0.1, 0x86a4b0), box(0.12, 1.85, 1.25, 2, 1.3, -0.08, 0x2c3338), box(0.14, 1.6, 1.0, 2, 1.32, -0.08, 0xd9b44a));
  p.push(box(3.0, 0.06, 0.4, -0.2, 0.5, -0.45, 0x8a5a33), box(0.06, 0.5, 0.36, -1.4, 0.25, -0.45, STEEL), box(0.06, 0.5, 0.36, 1.0, 0.25, -0.45, STEEL));
  return merge(p);
}

function foliageCards(count: number, r: number, cy: number, squash: number, size: number, seed: number): THREE.BufferGeometry {
  const cards: THREE.BufferGeometry[] = [];
  for (let i = 0; i < count; i++) {
    const a = i * 2.399, t = (i + 0.5) / count, y = 1 - 2 * t, s = Math.sqrt(1 - y * y) * (0.55 + 0.35 * rnd(i, seed));
    const w = size * (0.8 + 0.5 * rnd(i, seed + 1)), g = new THREE.PlaneGeometry(w, w), uv = g.attributes.uv;
    // The outermost corner of the texture holds the colour of the bark.
    for (let q = 0; q < 4; q++) uv.setXY(q, uv.getX(q) * 0.94, uv.getY(q) * 0.94);
    g.rotateZ(rnd(i, seed + 2) * 6.28);
    g.rotateX(-0.9 + rnd(i, seed + 3) * 1.6);
    g.rotateY(a + rnd(i, seed + 4));
    g.translate(Math.cos(a) * s * r, cy + y * r * squash * 0.72, Math.sin(a) * s * r);
    cards.push(g);
  }
  const g = merge(cards.map((c) => c.toNonIndexed())), P = g.attributes.position, N = g.attributes.normal, col = new Float32Array(P.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) {
    v.set(P.getX(i), (P.getY(i) - cy) / squash + r * 0.35, P.getZ(i));
    const k = Math.min(1, v.length() / (r * 1.2));
    v.normalize();
    N.setXYZ(i, v.x, v.y, v.z);
    col.fill(0.5 + 0.5 * k * (0.75 + 0.25 * v.y), i * 3, i * 3 + 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function tree(): THREE.BufferGeometry {
  // The bark takes a plain brown spot of the leaf texture.
  const trunk = [tube(0.17, 0.11, 2.6, 0, 0, 0, 0xffffff, 6)];
  for (const a of [0.4, 2.5, 4.6]) trunk.push(paint(new THREE.CylinderGeometry(0.04, 0.09, 1.9, 5).translate(0, 0.95, 0).rotateX(0.55).rotateY(a).translate(0, 2.2, 0), 0xffffff));
  const t = merge(trunk), uv = t.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.985, 0.985);
  return merge([t, foliageCards(22, 1.95, 4.3, 0.86, 2.1, 5)]);
}

/** From 75 m on: fewer, larger cards around a plain stem */
function farTree(): THREE.BufferGeometry {
  const t = paint(new THREE.CylinderGeometry(0.12, 0.18, 3.4, 4, 1, true).translate(0, 1.7, 0), 0xffffff), uv = t.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.985, 0.985);
  return merge([t, foliageCards(11, 1.75, 4.3, 0.86, 2.9, 5)]);
}

function farSolar(): THREE.BufferGeometry {
  return merge([
    box(2.0, 0.09, 2.0, 0, 0.75, 0.2, 0x24344a, 0, 0.72),
    paint(new THREE.CylinderGeometry(0.27, 0.27, 1.9, 5, 1, true).rotateZ(Math.PI / 2).translate(0, 1.62, -0.78), 0xd9dcde)
  ]);
}

function leafTexture(): THREE.CanvasTexture {
  const g = canvas(256, 256);
  g.clearRect(0, 0, 256, 256);
  for (let i = 0; i < 620; i++) {
    const a = rnd(i, 1) * 6.283, r = Math.sqrt(rnd(i, 2)) * 116, x = 128 + Math.cos(a) * r, y = 128 + Math.sin(a) * r, l = 9 + rnd(i, 3) * 9, v = rnd(i, 4);
    g.save();
    g.translate(x, y);
    g.rotate(rnd(i, 5) * 6.283);
    g.fillStyle = `rgb(${44 + v * 44},${70 + v * 52},${24 + v * 22})`;
    g.beginPath(); g.ellipse(0, 0, l, l * 0.42, 0, 0, 6.283); g.fill();
    g.strokeStyle = 'rgba(150,170,90,0.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(-l, 0); g.lineTo(l, 0); g.stroke();
    g.restore();
  }
  g.fillStyle = '#6a5a48';
  g.fillRect(244, 0, 12, 12);
  const t = new THREE.CanvasTexture(g.canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Saloon or hatchback from a side profile; glass is dark in the vertex colours, so the instance colour only tints paint. */
export function car(van: boolean): THREE.BufferGeometry {
  const L = van ? 4.7 : 4.3, W = van ? 1.86 : 1.76, prof = (pts: number[][], w: number, hex: number, taper: number): THREE.BufferGeometry => {
    const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y))), g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false, steps: 1 });
    g.translate(0, 0, -w / 2);
    g.rotateY(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y > 0.86) p.setX(i, p.getX(i) * (1 - (y - 0.86) * taper)); }
    const q = g.toNonIndexed();
    q.computeVertexNormals();
    return paint(q, hex);
  };
  const h = L / 2, parts: THREE.BufferGeometry[] = [];
  const low = van ? [[-h, 0.34], [-h, 1.0], [-h + 0.1, 1.06], [h - 1.0, 1.08], [h - 0.12, 0.86], [h, 0.7], [h, 0.34]] : [[-h, 0.36], [-h, 0.84], [-h + 0.14, 0.94], [-h + 0.8, 0.96], [h - 1.2, 0.94], [h - 0.2, 0.78], [h, 0.62], [h, 0.34]];
  const cab = van ? [[-h + 0.06, 1.04], [-h + 0.14, 1.72], [h - 1.75, 1.74], [h - 1.0, 1.06]] : [[-h + 0.35, 0.94], [-h + 1.0, 1.38], [h - 2.0, 1.4], [h - 1.15, 0.93]];
  parts.push(prof(low, W, 0xffffff, 0), prof(cab, W * 0.95, 0x15191d, van ? 0.13 : 0.3));
  const top = cab.slice(1, 3), rw = W * 0.95 * (1 - (top[0][1] - 0.86) * (van ? 0.13 : 0.3));
  parts.push(box(rw + 0.02, 0.05, top[1][0] - top[0][0] + 0.12, 0, top[0][1] + 0.02, (top[0][0] + top[1][0]) / 2, 0xffffff));
  for (const s of [-1, 1]) {
    parts.push(box(0.05, top[0][1] - 0.95, 0.09, s * (rw / 2 + 0.05), (top[0][1] + 0.95) / 2, 0.02, 0xffffff));
    for (const z of [-h + 0.82, h - 0.82]) parts.push(paint(new THREE.CylinderGeometry(0.32, 0.32, 0.2, 14).rotateZ(Math.PI / 2).translate(s * (W / 2 - 0.08), 0.32, z), 0x17181a), paint(new THREE.CylinderGeometry(0.19, 0.19, 0.215, 10).rotateZ(Math.PI / 2).translate(s * (W / 2 - 0.08), 0.32, z), 0x85898c));
    parts.push(box(0.38, 0.13, 0.05, s * (W / 2 - 0.26), 0.7, h - 0.02, 0xcfd6da), box(0.3, 0.16, 0.05, s * (W / 2 - 0.2), 0.78, -h + 0.01, 0x7c1014), box(0.16, 0.1, 0.12, s * (W / 2 + 0.08), 1.0, h - 1.55, 0x1a1c1e));
  }
  parts.push(box(W * 0.98, 0.18, 0.08, 0, 0.42, h, 0x26292c), box(W * 0.98, 0.18, 0.08, 0, 0.44, -h, 0x26292c), box(0.52, 0.11, 0.02, 0, 0.55, h + 0.045, 0xe9e9e6), box(0.52, 0.11, 0.02, 0, 0.62, -h - 0.045, 0xe9e9e6));
  return merge(parts);
}

export function farCar(van: boolean): THREE.BufferGeometry {
  const L = van ? 4.7 : 4.3, W = van ? 1.86 : 1.76, h = van ? 1.74 : 1.42;
  return merge([
    box(W, 0.6, L, 0, 0.66, 0, 0xffffff), box(W * 0.9, h - 0.95, van ? 3.3 : 2.0, 0, (h + 0.93) / 2, van ? -0.5 : -0.25, 0x15191d), box(W * 0.8, 0.05, van ? 3 : 1.4, 0, h + 0.02, van ? -0.5 : -0.3, 0xffffff),
    box(W * 0.96, 0.4, 0.66, 0, 0.25, L / 2 - 0.82, 0x17181a), box(W * 0.96, 0.4, 0.66, 0, 0.25, -L / 2 + 0.82, 0x17181a)
  ]);
}

function solar(): THREE.BufferGeometry {
  // The tilted collector with its tank that sits on every roof in Antalya
  return merge([
    box(1.9, 0.07, 1.9, 0, 0.75, 0.2, 0x18283a, 0, 0.72), box(2.0, 0.05, 2.0, 0, 0.72, 0.18, 0xb6bcc0, 0, 0.72),
    paint(new THREE.CylinderGeometry(0.27, 0.27, 1.9, 10).rotateZ(Math.PI / 2).translate(0, 1.62, -0.78), 0xd9dcde),
    box(0.05, 1.5, 0.05, -0.8, 0.75, -0.75, STEEL), box(0.05, 1.5, 0.05, 0.8, 0.75, -0.75, STEEL)
  ]);
}

function table(): THREE.BufferGeometry {
  const p = [tube(0.04, 0.03, 2.5, 0, 0, 0, 0xd9dcdd, 5), tube(0.42, 0.42, 0.04, 0, 0.72, 0, 0x7a5234, 10), paint(new THREE.ConeGeometry(1.45, 0.55, 8, 1, true).translate(0, 2.45, 0), 0xffffff)];
  for (const a of [0.6, 2.2, 3.8, 5.3]) p.push(box(0.42, 0.05, 0.42, Math.cos(a) * 0.85, 0.45, Math.sin(a) * 0.85, 0x33383c, -a), box(0.05, 0.5, 0.42, Math.cos(a) * 1.05, 0.7, Math.sin(a) * 1.05, 0x33383c, -a), tube(0.03, 0.03, 0.45, Math.cos(a) * 0.85, 0, Math.sin(a) * 0.85, 0x33383c, 4));
  return merge(p);
}

function playset(): THREE.BufferGeometry {
  const p = [box(1.6, 0.1, 1.6, 0, 1.5, 0, 0xc9a02c), paint(new THREE.ConeGeometry(1.4, 0.9, 4).rotateY(0.785).translate(0, 3.35, 0), 0xc23a2c), box(0.7, 0.06, 2.6, 0, 0.8, 1.95, 0x2f7fc2, 0, 0.55), box(0.08, 0.3, 2.6, -0.36, 0.92, 1.95, 0xd9552b, 0, 0.55), box(0.08, 0.3, 2.6, 0.36, 0.92, 1.95, 0xd9552b, 0, 0.55)];
  for (const [x, z] of [[-0.75, -0.75], [0.75, -0.75], [0.75, 0.75], [-0.75, 0.75]]) p.push(tube(0.06, 0.06, 2.9, x, 0, z, 0x2f7f4a, 6));
  // Swings next to it
  for (const z of [-1.5, 1.5]) p.push(box(0.08, 2.7, 0.08, 3.6, 1.25, z - 0.4, 0x2b62a8, 0, 0.3), box(0.08, 2.7, 0.08, 3.6, 1.25, z + 0.4, 0x2b62a8, 0, -0.3));
  p.push(box(0.09, 0.09, 3.3, 3.6, 2.52, 0, 0x2b62a8));
  for (const z of [-0.65, 0.65]) p.push(box(0.03, 1.95, 0.03, 3.6, 1.5, z - 0.2, 0x8a8f93), box(0.03, 1.95, 0.03, 3.6, 1.5, z + 0.2, 0x8a8f93), box(0.25, 0.05, 0.46, 3.6, 0.52, z, 0x202325));
  return merge(p);
}

/** Petrol station roof with two rows of pumps */
function canopy(): THREE.BufferGeometry {
  const p = [box(16, 0.9, 10, 0, 5.6, 0, 0xf1f2f2), box(16.1, 0.3, 10.1, 0, 5.75, 0, 0xc4231c), box(15.4, 0.05, 9.4, 0, 5.12, 0, 0xffffff)];
  for (const x of [-4.5, 4.5]) for (const z of [-2.6, 2.6]) p.push(box(0.45, 5.2, 0.45, x, 2.6, z, 0xd4d7d9), box(1.1, 1.9, 0.6, x + 1.5, 1.05, z, 0xc4231c), box(0.9, 0.7, 0.64, x + 1.5, 1.45, z, 0x20262a), box(4.2, 0.18, 1.3, x + 0.6, 0.09, z, 0xb9b9b4));
  return merge(p);
}

export interface PropModel { geo: THREE.BufferGeometry; mat: THREE.Material; shadow?: boolean; /** simpler shape from 75 m on */ far?: THREE.BufferGeometry }

export function createPropModels(): { models: Record<PropKind, PropModel>; time: { value: number }; textures: THREE.Texture[]; materials: THREE.Material[] } {
  const time = { value: 0 }, leaves = leafTexture();
  const plain = weatherSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.05 }));
  const glossy = weatherSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.1 }));
  const leaf = weatherSurface(new THREE.MeshStandardMaterial({ map: leaves, vertexColors: true, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1, envMapIntensity: 0.6 }), 'leaf');
  leaf.customProgramCacheKey = () => 'foliage';
  leaf.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
  };
  seeThrough(leaf);
  // Lamps: 1 red, 2 amber, 3 green, 4 street light. Both arms of a junction alternate by the direction they face.
  const lit = weatherSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2 }));
  lit.customProgramCacheKey = () => 'city-lamps';
  lit.onBeforeCompile = (s) => {
    s.uniforms.uLampT = time;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aLamp; varying float vLamp; uniform float uLampT;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vLamp = 0.0;
        #ifdef USE_INSTANCING
        if (aLamp > 3.5) vLamp = -1.0;
        else if (aLamp > 0.5) {
          vec3 f = instanceMatrix[2].xyz;
          float t = fract(uLampT / 44.0 + (abs(f.x) > abs(f.z) ? 0.5 : 0.0) + dot(floor(instanceMatrix[3].xz / 90.0), vec2(0.13, 0.29)));
          float on = t < 0.40 ? 3.0 : t < 0.47 ? 2.0 : 1.0;
          vLamp = abs(aLamp - on) < 0.5 ? 1.0 : 0.02;
        }
        #endif`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vLamp;')
      .replace('#include <color_fragment>', '#include <color_fragment>\nif (vLamp > 0.0) diffuseColor.rgb *= 0.25;')
      .replace('#include <emissivemap_fragment>', 'if (vLamp > 0.0) totalEmissiveRadiance += vColor * vLamp * 2.6; else if (vLamp < 0.0) totalEmissiveRadiance += vec3(1.0, 0.80, 0.52) * uWx2.z * 4.0;');
  };
  const bushG = foliageCards(9, 0.62, 0.5, 0.8, 1.0, 40), hedgeG = merge([-0.75, 0, 0.75].map((x, i) => foliageCards(7, 0.5, 0.46, 0.85, 0.85, 60 + i).translate(x, 0, 0)));
  const P = (geo: THREE.BufferGeometry, mat: THREE.Material, shadow = false): PropModel => ({ geo, mat, shadow });
  const models: Record<PropKind, PropModel> = {
    lamp: P(lamp(1), lit, true), lamp2: P(lamp(2), lit, true), signal: P(signal(), lit, true), shelter: P(shelter(), plain, true),
    bench: P(merge([box(1.7, 0.05, 0.42, 0, 0.45, 0, 0x8a5a33), box(1.7, 0.34, 0.05, 0, 0.74, -0.22, 0x8a5a33), box(0.06, 0.45, 0.4, -0.7, 0.22, 0, DARK), box(0.06, 0.45, 0.4, 0.7, 0.22, 0, DARK)]), plain),
    bin: P(merge([tube(0.22, 0.25, 0.75, 0, 0.12, 0, 0x3f6a4b, 9), tube(0.27, 0.27, 0.06, 0, 0.87, 0, 0x2a2e31, 9), tube(0.04, 0.04, 0.14, 0, 0, 0, DARK, 5)]), plain),
    tree: { ...P(tree(), leaf, true), far: farTree() }, bush: P(bushG, leaf), hedge: P(hedgeG, leaf),
    car: { ...P(car(false), glossy, true), far: farCar(false) }, van: { ...P(car(true), glossy, true), far: farCar(true) }, solar: { ...P(solar(), glossy, true), far: farSolar() },
    planter: P(merge([box(1.5, 0.5, 0.6, 0, 0.25, 0, 0xa8a196), box(1.4, 0.06, 0.5, 0, 0.5, 0, 0x4a3a2a), ...[-0.45, 0, 0.45].map((x) => paint(new THREE.IcosahedronGeometry(0.3, 1).translate(x, 0.68, 0), 0x55702f, 0.7))]), plain),
    bollard: P(merge([tube(0.07, 0.06, 0.8, 0, 0, 0, 0x33383c, 7), tube(0.075, 0.075, 0.08, 0, 0.62, 0, 0xe3e3df, 7)]), plain),
    playset: P(playset(), plain, true), table: P(table(), plain, true),
    fountain: P(merge([tube(2.6, 2.6, 0.55, 0, 0, 0, 0xb9b2a4, 20), tube(2.3, 2.3, 0.03, 0, 0.5, 0, 0x3f8796, 20), tube(0.35, 0.22, 1.3, 0, 0.4, 0, 0xb9b2a4, 10), tube(0.9, 1.0, 0.15, 0, 1.6, 0, 0xb9b2a4, 14)]), plain),
    canopy: P(canopy(), plain, true),
    goal: P(merge([box(0.09, 2.1, 0.09, -1.8, 1.05, 0, 0xf2f2f2), box(0.09, 2.1, 0.09, 1.8, 1.05, 0, 0xf2f2f2), box(3.7, 0.09, 0.09, 0, 2.1, 0, 0xf2f2f2), box(0.05, 0.05, 1.1, -1.8, 0.05, -0.5, 0xd8d8d8), box(0.05, 0.05, 1.1, 1.8, 0.05, -0.5, 0xd8d8d8)]), plain),
    sign: P(merge([tube(0.035, 0.035, 2.6, 0, 0, 0, STEEL, 6), paint(new THREE.CylinderGeometry(0.31, 0.31, 0.02, 18).rotateX(Math.PI / 2).translate(0, 2.45, -0.03), 0x1a4fa0), box(0.30, 0.07, 0.03, 0, 2.45, -0.045, 0xf4f4f4)]), plain)
  };
  return { models, time, textures: [leaves], materials: [plain, glossy, leaf, lit] };
}
