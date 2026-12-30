import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { weatherSurface } from '../render/atmosphere';
import { seeThrough, type PineAssets } from '../render/foliage';
import type { FoliageTextures } from '../render/groundLayers';
import type { CanyonTrail } from './canyonTrail';
import { valueNoise } from './nearGround';
import { clamp, hash, smooth } from './trailCourse';
import { pondSurface } from './pond';

/** Colours, plants, rocks and landmarks of the red canyon course (see canyonTrail.ts) */

type Parts = THREE.BufferGeometry[];
type Top = (x: number, z: number) => number;

/** Red beds of rock, orange sand, straw instead of grass, and a white crust on the salt pan (`pan` = its middle line) */
export function canyonLook(pan: Array<[number, number]>): string {
  const v = (p: [number, number]): string => `vec2(${p[0].toFixed(1)}, ${p[1].toFixed(1)})`;
  const near = pan.slice(1).map((p, i) => `{ vec2 sa = ${v(pan[i])}, sd = ${v(p)} - sa; sb = min(sb, length(vGW.xz - sa - sd * clamp(dot(vGW.xz - sa, sd) / dot(sd, sd), 0.0, 1.0))); }`).join('\n');
  return `{
    float l = dot(col, vec3(0.30, 0.55, 0.15)), wob = textureLod(uGNrm, vec3(p * 0.003125, 3.0), 3.0).z;
    float yy = vGW.y + wob * 7.0;
    float b1 = 0.5 + 0.5 * sin(yy * 0.52), b2 = smoothstep(-0.2, 0.9, sin(yy * 1.55 + 2.6 * sin(yy * 0.23))), b3 = smoothstep(0.72, 0.93, sin(yy * 0.19 + 1.0));
    vec3 rockC = mix(vec3(0.42, 0.135, 0.062), vec3(0.58, 0.235, 0.115), b1);
    rockC = mix(rockC, vec3(0.27, 0.078, 0.045), b2 * mix(0.30, 0.55, steep));
    rockC = mix(rockC, vec3(0.64, 0.38, 0.23), b3 * 0.55) * (0.34 + 3.6 * l);
    vec3 sandC = mix(vec3(0.60, 0.235, 0.095), vec3(0.66, 0.31, 0.15), wob) * (0.36 + 2.2 * l);
    vec3 dirtC = vec3(0.47, 0.165, 0.075) * (0.42 + 5.2 * l);
    vec3 strawC = mix(vec3(0.50, 0.33, 0.14) * (0.35 + 5.0 * l), col, smoothstep(0.03, 0.16, vGX.x));
    float kS = wB.x * soft, kD = wA.y * soft, kR = wRock, kG = wA.z * soft * 0.8, kO = wA.x + wA.w + wB.z + wB.w * soft + 1e-4;
    col = (sandC * kS + dirtC * kD + rockC * kR + strawC * kG + col * kO) / (kS + kD + kR + kG + kO);
    if (abs(vGW.x - ${((pan[0][0] + pan[pan.length - 1][0]) / 2).toFixed(1)}) < 700.0) {
      float sb = 1e6;
      ${near}
      float salt = 1.0 - smoothstep(120.0, 200.0, sb + (wob - 0.5) * 90.0);
      if (salt > 0.01) {
        // Dried mud plates: the distance between the two nearest cell centres draws the cracks
        vec2 q = vGW.xz * 0.62, c0 = floor(q); float f1 = 9.0, f2 = 9.0;
        if (gFar < 0.97) {
          for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            vec2 g = c0 + vec2(float(i), float(j)); float d = length(g + 0.5 + 0.42 * vec2(sin(g.x * 127.1 + g.y * 311.7), sin(g.x * 269.5 + g.y * 183.3)) - q);
            if (d < f1) { f2 = f1; f1 = d; } else f2 = min(f2, d);
          }
        }
        float crack = (1.0 - smoothstep(0.02, 0.11, f2 - f1)) * (1.0 - gFar);
        col = mix(col, vec3(0.70, 0.61, 0.53) * (0.72 + 1.5 * l) * (1.0 - 0.45 * crack), salt * (1.0 - 0.6 * steep));
      }
    }
  }`;
}

const rnd = (seed: number): (() => number) => { let i = 0; return () => hash(seed, i++); };

const tint = (g: THREE.BufferGeometry, hex: number, shade = 0): THREE.BufferGeometry => {
  const q = g.index ? g.toNonIndexed() : g, c = new THREE.Color(hex), p = q.attributes.position, a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { const k = 1 - shade + 2 * shade * valueNoise(p.getX(i) * 1.7 + 40, p.getZ(i) * 1.7 + p.getY(i) * 2.3 + 40); a.set([c.r * k, c.g * k, c.b * k], i * 3); }
  q.setAttribute('color', new THREE.BufferAttribute(a, 3));
  q.deleteAttribute('uv');
  return q;
};

/** Double-sided cards keep the round shading of the crown (see foliage.ts) */
function leafMaterial(map: THREE.Texture, color: THREE.Color): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, color, alphaTest: 0.34, side: THREE.DoubleSide, roughness: 1, metalness: 0, envMapIntensity: 0.55 });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
      // A card seen from its edge would be a blade
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= smoothstep(0.05, 0.24, abs(dot(normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), normalize(vViewPosition))));');
  };
  m.customProgramCacheKey = () => 'desert-leaf';
  return weatherSurface(m, 'leaf');
}

/** Cards of twigs around a centre, shaded like a round bush */
function tuft(r: () => number, n: number, x: number, y: number, z: number, size: number, flat: number): THREE.BufferGeometry {
  const cards: Parts = [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < n; i++) {
    const s = size * (0.75 + r() * 0.5), g = new THREE.PlaneGeometry(s * 1.15, s).translate(0, s * 0.36, 0), uv = g.attributes.uv;
    // The clump of pine in conifer.webp
    for (let k = 0; k < 4; k++) uv.setXY(k, 0.5 + 0.5 * uv.getX(k), 0.41 - 0.40 * uv.getY(k));
    q.setFromEuler(new THREE.Euler(flat * (0.35 + r() * 0.9), i * 2.399 + r(), 0, 'YXZ'));
    cards.push(g.applyMatrix4(m.compose(new THREE.Vector3(x, y, z), q, one)));
  }
  const g = mergeGeometries(cards, false)!, p = g.attributes.position, nn = g.attributes.normal, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.set(p.getX(i) - x, (p.getY(i) - y) * 0.8 + size * 0.45, p.getZ(i) - z).normalize(); nn.setXYZ(i, v.x, v.y, v.z); }
  return g;
}

/** Low, wide junipers with a twisted trunk */
export function canyonPlants(tex: FoliageTextures): PineAssets {
  const r = rnd(77), limbs: Parts = [], crown: Parts = [], ends: Array<[number, number, number]> = [];
  const limb = (a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number) => {
    const d = b.clone().sub(a), l = d.length(), g = new THREE.CylinderGeometry(r1, r0, l, 6, 1, true).translate(0, l / 2, 0);
    limbs.push(g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(a.x, a.y, a.z));
  };
  const base = new THREE.Vector3(0, -0.2, 0), knee = new THREE.Vector3(0.28, 0.9, 0.1), fork = new THREE.Vector3(0.02, 1.7, 0.22);
  limb(base, knee, 0.27, 0.2); limb(knee, fork, 0.2, 0.15);
  for (let i = 0; i < 7; i++) {
    const a = i * 0.9 + r() * 0.5, up = i === 6 ? 1.9 : 0.5 + r() * 1.1, out = i === 6 ? 0.25 : 0.9 + r() * 0.8, e = new THREE.Vector3(fork.x + Math.cos(a) * out, fork.y + up, fork.z + Math.sin(a) * out);
    limb(i & 1 ? knee : fork, e, 0.10, 0.04);
    ends.push([e.x, e.y, e.z]);
  }
  for (const [x, y, z] of ends) crown.push(tuft(r, 7, x, y - 0.35, z, 1.75, 1.25));
  const canopy = mergeGeometries(crown, false)!, trunk = mergeGeometries(limbs, false)!;
  const white = new Float32Array(canopy.attributes.position.count * 3);
  for (let i = 0; i < white.length; i += 3) white.fill(0.62 + 0.38 * smooth(1, 3.8, canopy.attributes.position.getY(i / 3)), i, i + 3);
  canopy.setAttribute('color', new THREE.BufferAttribute(white, 3));
  const far = mergeGeometries([tuft(rnd(5), 6, 0, 1.3, 0, 3.6, 0.9)], false)!, shade = new Float32Array(far.attributes.position.count * 3).fill(0.85);
  far.setAttribute('color', new THREE.BufferAttribute(shade, 3));
  const dusty = new THREE.Color(1.35, 0.95, 1.05), canopyMat = leafMaterial(tex.conifer, dusty), farMat = leafMaterial(tex.conifer, dusty);
  canopyMat.vertexColors = farMat.vertexColors = true;
  const pine: PineAssets = { trunk, canopy, far, canopyMat, farMat, trunkMat: weatherSurface(new THREE.MeshStandardMaterial({ map: tex.bark, color: new THREE.Color(1.25, 1.1, 1), roughness: 1, envMapIntensity: 0.6 })) };
  seeThrough(pine.trunkMat);
  seeThrough(pine.canopyMat);
  return pine;
}

/** A broken block of rock, about 1 m in radius */
function boulder(seed: number, detail: number, flat = 0.78): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, o = seed * 7.31 + 20;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.70 + 0.52 * valueNoise(x * 1.5 + o, z * 1.5 + y * 1.1 + o) + 0.16 * valueNoise(x * 3.6 + o, z * 3.6 - y * 3.1 + o);
    // Cut off along a few planes: split sandstone rather than river pebbles
    const c = (v: number, m: number): number => clamp(v, -m, m);
    p.setXYZ(i, c(x * k, 0.80), c(y * k, 0.62) * flat, c(z * k, 0.86));
  }
  g.computeVertexNormals();
  return g;
}

/** Bends and roughens a finished shape so that it looks weathered */
function weather(g: THREE.BufferGeometry, amp: number, f: number, o: number): THREE.BufferGeometry {
  const p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = (valueNoise(x * f + o + y * f * 0.6, z * f + o - y * f * 0.8) - 0.5) * 2 * amp + (valueNoise(o, y * f * 3.1 + 50) - 0.5) * amp * 1.1;
    p.setXYZ(i, x + n.getX(i) * k, y + n.getY(i) * k * 0.6, z + n.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

/** Tower of hard and soft layers; `top` is wider than the neck below it */
function tower(h: number, r: number, seed: number): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 22; i++) {
    const t = i / 22, neck = 1 - 0.55 * smooth(0.05, 0.72, t) + 0.42 * smooth(0.74, 0.82, t), bed = (hash(seed, i) - 0.5) * 0.16;
    pts.push(new THREE.Vector2(Math.max(0.05, r * (neck + bed) * (t > 0.97 ? 0.72 : 1)), h * t - 1));
  }
  pts.push(new THREE.Vector2(0.01, h - 1));
  return weather(new THREE.LatheGeometry(pts, 18), r * 0.16, 0.55 / Math.max(1, r * 0.4), seed * 3.7 + 11);
}

/** Natural arch, spanning the x axis */
function arch(half: number, h: number, thick: number, seed: number): THREE.BufferGeometry {
  const c = new THREE.CatmullRomCurve3([-1.12, -1.03, -0.86, -0.5, 0, 0.5, 0.86, 1.03, 1.12].map((x, i) => new THREE.Vector3(x * half, [-2.5, 0.22 * h, 0.62 * h, 0.92 * h, h, 0.95 * h, 0.68 * h, 0.25 * h, -2.5][i], Math.sin(i * 1.7 + seed) * 0.7)));
  const g = new THREE.TubeGeometry(c, 40, thick, 12, false), p = g.attributes.position;
  // Thicker at the feet, broad and flat overhead
  for (let i = 0; i < p.count; i++) { const row = Math.floor(i / 13), a = c.getPoint(row / 40), foot = 1 + 0.75 * Math.abs(row / 20 - 1) ** 3; p.setXYZ(i, a.x + (p.getX(i) - a.x) * foot, a.y + (p.getY(i) - a.y) * (0.95 + 0.25 * foot - 0.2), a.z + (p.getZ(i) - a.z) * foot * 1.25); }
  g.computeVertexNormals();
  return weather(g, thick * 0.34, 0.33, seed + 9);
}

export function palm(seed: number, h: number): { trunk: THREE.BufferGeometry; leaves: THREE.BufferGeometry } {
  const r = rnd(seed), lean = 0.6 + r() * 1.6, a = r() * 6.28, at = (t: number): THREE.Vector3 => new THREE.Vector3(Math.cos(a) * lean * t * t, h * t, Math.sin(a) * lean * t * t), parts: Parts = [], leaves: Parts = [];
  // Rings of old leaf stalks: every other ring of the bent trunk is wider
  const stem = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([0, 0.25, 0.5, 0.75, 1].map(at)), 26, 0.15, 7, false), sp = stem.attributes.position;
  for (let i = 0; i < sp.count; i++) { const row = Math.floor(i / 8), c = at(row / 26), k = (row & 1 ? 1.14 : 0.92) * (1.2 - 0.35 * (row / 26)); sp.setXYZ(i, c.x + (sp.getX(i) - c.x) * k, sp.getY(i), c.z + (sp.getZ(i) - c.z) * k); }
  stem.computeVertexNormals();
  parts.push(tint(stem, 0x80644a, 0.25));
  const top = at(1);
  for (let i = 0; i < 17; i++) {
    const yaw = i * 2.399, up = 0.95 - (i / 17) * 1.35, len = 2.5 + r() * 0.7, pos: number[] = [], K = 6;
    const spine = (t: number): [number, number] => [Math.cos(up) * len * t + 0.25 * t, Math.sin(up) * len * t - 1.15 * t * t * (1.1 - up * 0.3)];
    for (let k = 0; k < K; k++) for (const side of [-1, 1]) {
      const [x0, y0] = spine(k / K), [x1, y1] = spine((k + 1) / K), w = (t: number): number => 0.42 * Math.sin(Math.PI * Math.min(1, 0.14 + t * 0.86)), w0 = w(k / K), w1 = w((k + 1) / K);
      // Notched edge: every piece of leaf ends in a point
      pos.push(x0, y0, 0, x1, y1, 0, x0 + 0.34, y0 - w0 * 0.55 - 0.05, side * (w0 + 0.05));
      pos.push(x1, y1, 0, x1 + 0.22, y1 - w1 * 0.5, side * w1 * 0.92, x0 + 0.34, y0 - w0 * 0.55 - 0.05, side * (w0 + 0.05));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    leaves.push(tint(g.rotateY(-yaw).translate(top.x, top.y + 0.05, top.z), i > 13 ? 0x9a8248 : i & 1 ? 0x5f7d34 : 0x6c8a3c, 0.25));
  }
  return { trunk: mergeGeometries(parts, false)!, leaves: mergeGeometries(leaves, false)! };
}

export function decorateCanyon(T: CanyonTrail, group: THREE.Group, top: Top, water: THREE.Material): { geos: THREE.BufferGeometry[]; mats: THREE.Material[]; textures: THREE.Texture[] } {
  const geos: THREE.BufferGeometry[] = [], textures: THREE.Texture[] = [];
  const paint = weatherSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }));
  const cloth = weatherSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }));
  const sage = leafMaterial(T.foliage!.conifer, new THREE.Color(2.5, 1.5, 2.7));
  const mats: THREE.Material[] = [paint, cloth, sage];
  // The same rock as the cliffs
  const rock = ((group.getObjectByName('PoolKarstCrags') ?? group.parent!.getObjectByName('PoolKarstCrags')) as THREE.Mesh).material as THREE.Material;
  // Straw instead of green grass
  group.traverse((o) => { if (o.name === 'GrassField') ((o as THREE.Mesh).material as THREE.MeshStandardMaterial).color.setRGB(2.3, 1.35, 1.35); });

  /** Merged mesh with its own origin, so that far from the middle of the map nothing trembles */
  const add = (parts: Parts, mat: THREE.Material, name: string, x: number, y: number, z: number, yaw = 0): THREE.Mesh => {
    const g = parts.length === 1 ? parts[0] : mergeGeometries(parts, false)!, m = new THREE.Mesh(g, mat);
    geos.push(g);
    m.name = name;
    m.position.set(x, y, z);
    m.rotation.y = yaw;
    m.castShadow = m.receiveShadow = true;
    group.add(m);
    return m;
  };
  const solid = (x: number, z: number, h: number, r: number, hx = 0, hz = 0, yaw = 0) => {
    const y = T.height(x, z);
    T.obstacles.push({ x, z, yMin: y - 1, yMax: y + h, radius: r, hx, hz, cos: Math.cos(yaw), sin: Math.sin(yaw) });
  };
  const section = (name: string) => T.sections.find((q) => q.name === name)!;

  scatter(T, group, top, rock, sage, geos, solid);
  markers(T, group, top, paint, geos);

  // Water of the oasis: clearer than the bog water of the other courses
  const wu = (water as THREE.ShaderMaterial).uniforms;
  wu.uShallowColor.value.setHex(0x4f9a86);
  wu.uDeepColor.value.setHex(0x1b5a5c);
  for (const p of T.pools) {
    const m = add([pondSurface(p, top)], water, 'TrailWater', 0, 0, 0);
    m.castShadow = m.receiveShadow = false;
    m.renderOrder = 5;
  }

  if (T.net) {
    // Rock towers in pairs and an arch here and there beside the roads, never the same place twice
    T.sections.forEach((q, i) => {
      if (!['flow', 'plain', 'washboard', 'dunes', 'jumps', 'hills', 'wash'].includes(q.kind) || q.to - q.from < 160) return;
      for (const [k, f] of [0.3, 0.7].entries()) {
        const n = i * 2 + k, s = q.from + (q.to - q.from) * f, side = hash(n, 21) < 0.5 ? -1 : 1, H = 10 + hash(n, 22) * 12, R = 2.4 + hash(n, 23) * 1.6, p = T.pointAt(s, side * (T.widthAt(s) + 15 + hash(n, 24) * 18)), f0 = T.fix(p.x, p.z);
        if (hash(n, 25) < 0.35 || (f0 && f0.d < f0.hw + R + 5) || T.campGap(p.x, p.z) < R + 4 || !T.net!.free(p.x, p.z)) continue;
        if (hash(n, 26) < 0.22) {
          const half = 9 + hash(n, 27) * 5, yaw = p.heading + 0.9, ends = [-1, 1].map((e) => [p.x + Math.cos(yaw) * half * 1.05 * e, p.z - Math.sin(yaw) * half * 1.05 * e]);
          if (ends.some(([x, z]) => { const g = T.fix(x, z); return (g && g.d < g.hw + 6) || !T.net!.free(x, z); })) continue;
          add([arch(half, half * 1.15, half * 0.2, n)], rock, 'ArchFar', p.x, top(p.x, p.z) - 1.5, p.z, yaw);
          for (const [x, z] of ends) solid(x, z, 10, half * 0.3);
        } else { add([tower(H + 1, R, n + 1)], rock, 'Tower', p.x, top(p.x, p.z), p.z, n); solid(p.x, p.z, H, R * 0.95); }
      }
    });
    return { geos, mats, textures };
  }

  // --- landmarks ---

  /** Puts something beside the way: position, height of the ground there, direction of the way */
  const spot = (name: string, f: number, lat: number): { x: number; z: number; y: number; h: number; s: number } => {
    const q = section(name), s = q.from + (q.to - q.from) * f, p = T.pointAt(s, lat);
    return { x: p.x, z: p.z, y: top(p.x, p.z), h: p.heading, s };
  };
  // The arch the way leads through
  {
    const p = spot('Kemer Yolu', 0.52, 0), y = Math.min(p.y, spot('Kemer Yolu', 0.52, 10).y, spot('Kemer Yolu', 0.52, -10).y);
    add([arch(10.5, 12.5, 1.9, 3)], rock, 'Arch', p.x, y, p.z, p.h);
    for (const lat of [-11.3, 11.3]) { const e = T.pointAt(p.s, lat); solid(e.x, e.z, 7, 2.9); }
  }
  // A second one on the horizon beside the bends, and one above the dunes
  for (const [name, f, lat, half, h, th] of [['Kızıl Virajlar', 0.55, 62, 17, 21, 3.6], ['Kum Denizi', 0.85, -75, 15, 17, 3.1], ['Kaplumbağa Kayaları', 0.5, -58, 9, 9, 1.8]] as Array<[string, number, number, number, number, number]>) {
    const p = spot(name, f, lat);
    add([arch(half, h, th, h)], rock, 'ArchFar', p.x, p.y - 1.5, p.z, p.h + 0.9);
    for (const e of [-1, 1]) solid(p.x + Math.cos(p.h + 0.9) * half * 1.05 * e, p.z - Math.sin(p.h + 0.9) * half * 1.05 * e, 10, th * 1.5);
  }
  // Rock towers
  const TOWERS: Array<[string, number, number, number, number]> = [
    ['Kuru Dere', 0.30, 34, 17, 3.6], ['Çamaşır Tahtası', 0.45, -22, 15, 3.2], ['Çamaşır Tahtası', 0.52, -31, 21, 4.0], ['Çamaşır Tahtası', 0.6, -24, 11, 2.6], ['Kızıl Virajlar', 0.2, -20, 14, 3.0], ['Kızıl Virajlar', 0.24, -30, 19, 3.6],
    ['Kaplumbağa Kayaları', 0.2, 21, 10, 2.4], ['Kaplumbağa Kayaları', 0.75, -23, 13, 2.8], ['V Hendek', 0.4, 28, 16, 3.3], ['Yayla Düzü', 0.8, 18, 12, 2.8], ['Kum Denizi', 0.3, 34, 18, 3.6], ['Kum Denizi', 0.62, -40, 23, 4.2],
    ['Deve Sırtı', 0.3, -21, 12, 2.6], ['Deve Sırtı', 0.7, 24, 16, 3.2], ['Kaya Kazanları', 0.5, 17, 9, 2.2], ['Son Sürat', 0.35, -26, 14, 3.0]
  ];
  TOWERS.forEach(([name, f, lat, h, r], i) => {
    const p = spot(name, f, lat);
    add([tower(h + 1, r, i + 1)], rock, 'Tower', p.x, p.y, p.z, i);
    solid(p.x, p.z, h, r * 0.95);
  });
  // Balanced rock
  {
    const p = spot('Son Sürat', 0.62, 19);
    add([tower(6.5, 2.3, 41), boulder(5, 4, 1.05).scale(3.6, 3.1, 3.2).translate(0.5, 7.0, 0)].map((g) => { const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv'); return q; }), rock, 'BalancedRock', p.x, p.y, p.z);
    solid(p.x, p.z, 9, 2.2);
  }
  // A block jammed between the walls high above the way
  for (const [name, f, r] of [['Dar Boğaz', 0.55, 4.6], ['Fısıltı Kanyonu', 0.45, 4.9]] as Array<[string, number, number]>) {
    const p = spot(name, f, 0);
    add([boulder(r, 4, 0.85).scale(r * 1.35, r * 0.8, r * 0.8)], rock, 'Chockstone', p.x, p.y + 10.6, p.z, p.h + 0.2);
  }
  bones(T, spot('Kemik Vadisi', 0.42, 0).s, top, paint, add, solid);
  boat(spot('Tuz Gölü', 0.5, 17), paint, add, solid);
  wreck(spot('Kum Denizi', 0.48, 11), paint, add, solid);

  // Oasis
  {
    const pool = T.pools[0], wood: Parts = [], green: Parts = [];
    for (let i = 0; i < 26; i++) {
      const a = hash(i, 61) * 6.28, d = 1.15 + hash(i, 62) * 1.5, u = Math.cos(a) * pool.r * pool.long * d * 0.8, v = Math.sin(a) * pool.r * d * 1.25, x = pool.x + pool.tx * u - pool.tz * v, z = pool.z + pool.tz * u + pool.tx * v, f = T.fix(x, z);
      if ((f && f.d < f.hw + 3) || T.inPool(pool, x, z) > -0.08) continue;
      const g = palm(i + 5, 5 + hash(i, 63) * 4.5), y = top(x, z) - 0.15;
      wood.push(g.trunk.translate(x - pool.x, y - pool.level, z - pool.z));
      green.push(g.leaves.translate(x - pool.x, y - pool.level, z - pool.z));
      solid(x, z, 5, 0.2);
      T.winchAnchors.push({ id: `palm-${i}`, position: new THREE.Vector3(x, y + 0.9, z), kind: 'tree' });
    }
    // Reeds along the shore
    for (let i = 0; i < 230; i++) {
      const a = hash(i, 65) * 6.28, d = 0.93 + hash(i, 66) * 0.2, u = Math.cos(a) * pool.r * pool.long * d, v = Math.sin(a) * pool.r * d, x = pool.x + pool.tx * u - pool.tz * v, z = pool.z + pool.tz * u + pool.tx * v, f = T.fix(x, z), k = T.inPool(pool, x, z);
      if ((f && f.d < f.hw + 1.2) || k > 0.2 || k < -0.25) continue;
      const h = 0.8 + hash(i, 67) * 0.9, y = top(x, z) - 0.05;
      for (let j = 0; j < 4; j++) green.push(tint(new THREE.ConeGeometry(0.022, h, 3, 1, true).rotateX((hash(i, j) - 0.5) * 0.5).rotateZ((hash(j, i) - 0.5) * 0.5).translate(x - pool.x + (hash(i, j + 9) - 0.5) * 0.4, y - pool.level + h * 0.45, z - pool.z + (hash(i, j + 5) - 0.5) * 0.4), j & 1 ? 0x7d8c45 : 0x64793a));
    }
    add(wood, paint, 'PalmTrunks', pool.x, pool.level, pool.z);
    add(green, cloth, 'PalmLeaves', pool.x, pool.level, pool.z);
    // Tents in the shade
    const tents: Parts = [], p = spot('Vaha', 0.8, -17);
    for (const [dx, dz, w] of [[0, 0, 5], [7, -3, 4]] as Array<[number, number, number]>) tents.push(...nomadTent(w).map((g) => g.translate(dx, top(p.x + dx, p.z + dz) - p.y, dz)));
    add(tents, cloth, 'Tents', p.x, p.y, p.z);
    solid(p.x, p.z, 2, 0, 2.6, 1.6); solid(p.x + 7, p.z - 3, 2, 0, 2.1, 1.5);
  }
  // Viewing terrace at the edge of the plateau
  {
    const p = spot('Yayla Düzü', 0.22, 6.8), parts: Parts = [];
    for (let i = -4; i <= 4; i++) parts.push(tint(new THREE.CylinderGeometry(0.06, 0.07, 1.15, 6).translate(i * 1.5, 0.5, -2.6), 0x8a6a48));
    for (const y of [0.55, 1.0]) parts.push(tint(new THREE.CylinderGeometry(0.035, 0.035, 12.2, 5).rotateZ(Math.PI / 2).translate(0, y, -2.6), 0x9c7a54));
    for (const x of [-3, 2.4]) { parts.push(tint(new THREE.BoxGeometry(1.9, 0.09, 0.42).translate(x, 0.48, -1.1), 0x9c7a54)); for (const e of [-0.7, 0.7]) parts.push(tint(new THREE.BoxGeometry(0.12, 0.5, 0.36).translate(x + e, 0.23, -1.1), 0x6f5338)); }
    for (let i = 0; i < 9; i++) parts.push(tint(boulder(i + 60, 1).scale(0.62 - i * 0.055, 0.34, 0.6 - i * 0.05).translate(5.6 + (hash(i, 4) - 0.5) * 0.1, 0.12 + i * 0.31, -0.4), 0xa8603e, 0.2));
    add(parts, paint, 'Terrace', p.x, p.y, p.z, p.h + Math.PI / 2);
  }
  camp(T, group, add, solid, top, paint, cloth, textures, mats);
  return { geos, mats, textures };
}

/** Stones, bushes and dead wood along the whole way, in pieces that only show up when they are near. */
function scatter(T: CanyonTrail, group: THREE.Group, top: Top, rock: THREE.Material, sage: THREE.Material, geos: THREE.BufferGeometry[], solid: (x: number, z: number, h: number, r: number) => void): void {
  const small = [boulder(1, 1), boulder(2, 1, 0.55)], big = [boulder(3, 3), boulder(4, 3, 0.95)];
  const r0 = rnd(9), bush = tuft(r0, 7, 0, 0, 0, 0.95, 0.75);
  const wood = weatherSurface(new THREE.MeshStandardMaterial({ color: 0x8d7a64, roughness: 1 }));
  const post = new THREE.CylinderGeometry(0.13, 0.16, 1.5, 7).translate(0, 0.35, 0);
  const deadParts: Parts = [], q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), r = rnd(31);
  const branch = (a: THREE.Vector3, dir: THREE.Vector3, l: number, w: number, depth: number) => {
    deadParts.push(new THREE.CylinderGeometry(w * 0.55, w, l, 5, 1).translate(0, l / 2, 0).applyQuaternion(q.setFromUnitVectors(up, dir)).translate(a.x, a.y, a.z));
    if (!depth) return;
    for (let i = 0; i < 3; i++) branch(a.clone().addScaledVector(dir, l * (0.6 + r() * 0.38)), dir.clone().add(new THREE.Vector3((r() - 0.5) * 1.7, r() * 0.5, (r() - 0.5) * 1.7)).normalize(), l * (0.5 + r() * 0.25), w * 0.55, depth - 1);
  };
  branch(new THREE.Vector3(0, -0.2, 0), new THREE.Vector3(0.12, 1, 0.05).normalize(), 1.5, 0.17, 3);
  const dead = mergeGeometries(deadParts, false)!;
  geos.push(...small, ...big, bush, post, dead);
  const m = new THREE.Matrix4(), e = new THREE.Euler(), p3 = new THREE.Vector3(), s3 = new THREE.Vector3(), TILE = 150;
  const anchors = T.winchAnchors.map((a) => ({ a, f: T.fix(a.position.x, a.position.z)! }));
  let seed = 100;
  for (let from = 0; from < T.length; from += TILE) {
    if (T.gap(from) && T.gap(from + TILE)) continue;
    const mid = T.pointAt(Math.min(T.length, from + TILE / 2)), lists: Record<string, THREE.Matrix4[]> = { s0: [], s1: [], b0: [], b1: [], bush: [], dead: [], post: [] };
    const put = (list: string, x: number, y: number, z: number, sx: number, sy: number, sz: number, tilt = 0.25) => {
      seed++;
      m.compose(p3.set(x - mid.x, y - mid.y, z - mid.z), q.setFromEuler(e.set((hash(seed, 1) - 0.5) * tilt, hash(seed, 2) * 6.28, (hash(seed, 3) - 0.5) * tilt)), s3.set(sx, sy, sz));
      lists[list].push(m.clone());
    };
    const free = (x: number, z: number, room: number): boolean => {
      const f = T.fix(x, z);
      return !(f && f.d < f.hw + room) && T.campGap(x, z) > 2 && (!T.net || T.net.free(x, z)) && !T.pools.some((o) => T.inPool(o, x, z) > -0.3);
    };
    for (let i = 0; i < 150; i++) {
      seed++;
      const s = from + hash(seed, 11) * TILE;
      if (s < 8 || s > T.length - 8 || T.gap(s)) continue;
      const kind = T.sectionAt(s).kind, sand = kind === 'dunes' || kind === 'salt', w = T.widthAt(s), a = hash(seed, 12), type = a < 0.52 ? 'stone' : a < 0.9 ? 'bush' : a < 0.985 ? 'big' : 'dead';
      if (kind === 'salt' && type !== 'stone') continue;
      if (sand && hash(seed, 13) < 0.72) continue;
      const tight = kind === 'slot' || kind === 'choke', lat = (hash(seed, 14) < 0.5 ? -1 : 1) * (w + 0.9 + hash(seed, 15) ** 1.9 * (tight ? 12 : 62)), p = T.pointAt(s, lat), sc = hash(seed, 16);
      if (!free(p.x, p.z, type === 'big' ? 2.4 : type === 'dead' ? 2.8 : 0.85)) continue;
      const y = top(p.x, p.z), h = T.height(p.x, p.z), slope = Math.max(Math.abs(T.height(p.x + 0.8, p.z) - h), Math.abs(T.height(p.x, p.z + 0.8) - h)) / 0.8;
      if (type === 'stone') {
        if (slope > 1.2) continue;
        const k = 0.10 + sc ** 3 * 0.42;
        put(seed & 1 ? 's0' : 's1', p.x, y + k * 0.12, p.z, k * 1.2, k, k);
      } else if (slope > 0.6) continue;
      else if (type === 'bush') { const k = 0.5 + sc * 0.75; put('bush', p.x, y - 0.06, p.z, k, k * 0.85, k, 0.1); }
      else if (type === 'dead') { const k = 0.8 + sc * 0.7; put('dead', p.x, y, p.z, k, k, k, 0.1); solid(p.x, p.z, 2, 0.16 * k); }
      else {
        const k = 0.6 + sc ** 2 * 2.1;
        if (Math.abs(lat) < w + 1.6 + k) continue;
        put(seed & 1 ? 'b0' : 'b1', p.x, y + k * 0.18, p.z, k * 1.15, k, k);
        if (k > 0.65) solid(p.x, p.z, k * 0.7, k * 0.85);
      }
    }
    for (const { a, f } of anchors) if (f && f.s >= from && f.s < from + TILE) {
      const { x, z } = a.position, y = top(x, z);
      if (a.kind === 'rock') { put('b0', x, y + 0.15, z, 0.85, 0.8, 0.8); solid(x, z, 0.8, 0.68); }
      else if (a.kind === 'post') { put('post', x, y, z, 1, 1, 1, 0.12); solid(x, z, 1, 0.16); }
    }
    const tile = new THREE.Group();
    for (const [k, g, mat] of [['s0', small[0], rock], ['s1', small[1], rock], ['b0', big[0], rock], ['b1', big[1], rock], ['bush', bush, sage], ['dead', dead, wood], ['post', post, wood]] as Array<[string, THREE.BufferGeometry, THREE.Material]>) {
      const l = lists[k];
      if (!l.length) continue;
      const im = new THREE.InstancedMesh(g, mat, l.length);
      l.forEach((v, i) => im.setMatrixAt(i, v));
      im.castShadow = k !== 's0' && k !== 's1';
      im.receiveShadow = true;
      im.name = `Canyon-${k}`;
      im.computeBoundingSphere();
      tile.add(im);
    }
    const lod = new THREE.LOD();
    lod.position.set(mid.x, mid.y, mid.z);
    lod.addLevel(tile, 0);
    lod.addLevel(new THREE.Object3D(), 300);
    group.add(lod);
  }
}

/** Piles of flat stones and low red and white posts show the way over bare rock and sand. */
function markers(T: CanyonTrail, group: THREE.Group, top: Top, paint: THREE.Material, geos: THREE.BufferGeometry[]): void {
  const pole = mergeGeometries([0, 1, 2].map((k) => tint(new THREE.CylinderGeometry(0.04, 0.04, 0.4, 6).translate(0, 0.2 + k * 0.4, 0), k & 1 ? 0xf2f2ee : 0xc8261d)), false)!;
  const cairn = mergeGeometries([0, 1, 2, 3, 4].map((k) => tint(boulder(k + 30, 1, 0.5).scale(0.36 - k * 0.055, 0.24, 0.34 - k * 0.05).translate((hash(k, 8) - 0.5) * 0.08, 0.06 + k * 0.17, 0), k & 1 ? 0xb06a45 : 0x8d4a2e, 0.2)), false)!;
  geos.push(pole, cairn);
  const spots: [THREE.Matrix4[], THREE.Matrix4[]] = [[], []];
  for (let s = 24, i = 0; s < T.length; s += 27, i++) {
    if (T.net && (T.gap(s) || T.open(s))) continue;
    const kind = T.sectionAt(s).kind, stone = kind === 'dome' || kind === 'hills' || kind === 'twist' || kind === 'steps' || kind === 'gully' || kind === 'choke' || i % 4 === 0;
    const p = T.pointAt(s, (i & 1 ? 1 : -1) * (T.widthAt(s) + 0.95)), f = T.fix(p.x, p.z);
    if ((f && f.d < f.hw + 0.6) || (T.net && !T.net.free(p.x, p.z))) continue;
    spots[stone ? 1 : 0].push(new THREE.Matrix4().makeRotationY(i).setPosition(p.x, top(p.x, p.z) - 0.05, p.z));
  }
  for (const [k, g] of [[0, pole], [1, cairn]] as Array<[0 | 1, THREE.BufferGeometry]>) {
    const im = new THREE.InstancedMesh(g, paint, spots[k].length);
    spots[k].forEach((v, i) => im.setMatrixAt(i, v));
    im.name = k ? 'Cairns' : 'TrailPoles';
    im.computeBoundingSphere();
    group.add(im);
  }
}

type Add = (parts: Parts, mat: THREE.Material, name: string, x: number, y: number, z: number, yaw?: number) => THREE.Mesh;
type Solid = (x: number, z: number, h: number, r: number, hx?: number, hz?: number, yaw?: number) => void;

/** Ribs of a giant that the way leads through */
function bones(T: CanyonTrail, s0: number, top: Top, paint: THREE.Material, add: Add, solid: Solid): void {
  const mid = T.pointAt(s0), y0 = top(mid.x, mid.z), parts: Parts = [];
  for (let i = 0; i < 8; i++) {
    const s = s0 - 11 + i * 3.1, size = 1 - 0.09 * Math.abs(i - 2.6), W = 4.3 * size, H = 5.4 * size;
    for (const e of [-1, 1]) {
      if (i === 6 && e === 1) continue; // one has fallen
      const p = T.pointAt(s, e * W), y = top(p.x, p.z), rx = -Math.cos(p.heading) * e, rz = Math.sin(p.heading) * e;
      // `rx, rz` points away from the way
      const c = new THREE.CatmullRomCurve3(([[0.1, -0.7], [0.55, 1.2 * size], [0.45, 2.9 * size], [-0.6, 4.5 * size], [-2.5 * size, H]] as Array<[number, number]>).map(([o, h]) => new THREE.Vector3(p.x + rx * o - mid.x, y + h - y0, p.z + rz * o - mid.z)));
      const g = new THREE.TubeGeometry(c, 14, 0.2, 7, false), q = g.attributes.position;
      for (let k = 0; k < q.count; k++) { const t = Math.floor(k / 8) / 14, a = c.getPointAt(t), w = 1.25 - 0.95 * t * t; q.setXYZ(k, a.x + (q.getX(k) - a.x) * w, a.y + (q.getY(k) - a.y) * w, a.z + (q.getZ(k) - a.z) * w); }
      g.computeVertexNormals();
      parts.push(tint(g, 0xd9cbb0, 0.12));
      solid(p.x + rx * 0.3, p.z + rz * 0.3, 3, 0.26);
    }
  }
  // Skull and a few vertebrae beside the way
  const k = T.pointAt(s0 + 19, -5.2), ky = top(k.x, k.z), at = new THREE.Vector3(k.x - mid.x, ky - y0, k.z - mid.z);
  parts.push(tint(boulder(21, 3, 1).scale(1.5, 1.35, 2.1).rotateY(k.heading + 0.5).translate(at.x, at.y + 0.55, at.z), 0xd9cbb0, 0.15));
  parts.push(tint(boulder(22, 2, 0.7).scale(0.8, 0.8, 1.7).rotateY(k.heading + 0.5).translate(at.x + Math.sin(k.heading + 0.5) * 2, at.y + 0.2, at.z + Math.cos(k.heading + 0.5) * 2), 0xcdbd9f, 0.15));
  for (const e of [-1, 1]) parts.push(tint(new THREE.SphereGeometry(0.34, 8, 6).translate(at.x + Math.sin(k.heading + 0.5 + e * 0.62) * 1.32, at.y + 0.95, at.z + Math.cos(k.heading + 0.5 + e * 0.62) * 1.32), 0x3a2a20));
  solid(k.x, k.z, 1.5, 1.5);
  for (let i = 0; i < 5; i++) { const v = T.pointAt(s0 - 14 - i * 2.2, 4.2 + i * 0.4); parts.push(tint(new THREE.CylinderGeometry(0.3, 0.34, 0.36, 8).rotateX(1.35).rotateY(i).translate(v.x - mid.x, top(v.x, v.z) + 0.16 - y0, v.z - mid.z), 0xcdbd9f, 0.12)); }
  add(parts, paint, 'Bones', mid.x, y0, mid.z);
}

/** A fishing boat on a lake that has been dry for a long time */
function boat(p: { x: number; z: number; y: number; h: number }, paint: THREE.Material, add: Add, solid: Solid): void {
  const L = 11, B = 1.75, parts: Parts = [], pos: number[] = [], rows = 14, ring: Array<[number, number]> = [[1, 1.9], [0.93, 1.05], [0.62, 0.35], [0, 0]];
  const pt = (i: number, k: number): number[] => { const t = i / rows, w = Math.sin(Math.PI * (0.10 + 0.86 * Math.min(1, t * 1.02))) ** 0.7 * (t > 0.96 ? 0.12 : 1), sheer = 0.55 * (t - 0.35) ** 2 * 3, side = k <= 3 ? 1 : -1, [a, b] = ring[k <= 3 ? k : 6 - k]; return [side * a * B * w, b * (1 + sheer * 0.35) + (k === 3 ? 0.5 * Math.max(0, t - 0.7) : 0), (t - 0.45) * L]; };
  const quad = (a: number[], b: number[], c: number[], d: number[]) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 0; i < rows; i++) for (let k = 0; k < 6; k++) { quad(pt(i, k), pt(i, k + 1), pt(i + 1, k + 1), pt(i + 1, k)); }
  const hull = new THREE.BufferGeometry();
  hull.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  hull.computeVertexNormals();
  const h = tint(hull, 0xffffff), col = h.attributes.color, hp = h.attributes.position, blue = new THREE.Color(0x2f6d86), rust = new THREE.Color(0x7c4326), white = new THREE.Color(0xd8d0bf), c = new THREE.Color();
  for (let i = 0; i < hp.count; i++) { const y = hp.getY(i), n = valueNoise(hp.getX(i) * 1.3 + 9, hp.getZ(i) * 1.1 + y * 2); c.copy(y > 1.5 ? white : blue).lerp(rust, smooth(0.45, 0.75, n + (y < 0.6 ? 0.25 : 0))); col.setXYZ(i, c.r, c.g, c.b); }
  // Two shells back to back, so that the inside is drawn as well
  const inner = h.clone(), ip = inner.attributes.position;
  for (let i = 0; i < ip.count; i += 3) { const a = [ip.getX(i), ip.getY(i), ip.getZ(i)]; ip.setXYZ(i, ip.getX(i + 1), ip.getY(i + 1), ip.getZ(i + 1)); ip.setXYZ(i + 1, a[0], a[1], a[2]); }
  inner.scale(0.97, 1, 0.99).computeVertexNormals();
  parts.push(h, inner);
  parts.push(tint(new THREE.BoxGeometry(2.7, 0.1, 6.5).translate(0, 1.35, -0.6), 0x8a7357, 0.25));
  parts.push(tint(new THREE.BoxGeometry(1.9, 1.7, 2.1).translate(0, 2.2, -2.0), 0xd8d0bf, 0.18), tint(new THREE.BoxGeometry(2.3, 0.12, 2.6).translate(0, 3.1, -2.0), 0x7c4326, 0.2));
  for (const x of [-0.55, 0.55]) parts.push(tint(new THREE.BoxGeometry(0.7, 0.55, 0.06).translate(x, 2.55, -0.93), 0x22282b));
  parts.push(tint(new THREE.CylinderGeometry(0.05, 0.08, 5, 6).translate(0, 3.8, 0.6), 0x6f5338), tint(new THREE.CylinderGeometry(0.03, 0.04, 3.4, 5).rotateX(1.1).translate(0, 3.9, 2), 0x6f5338));
  const m = add(parts, paint, 'Boat', p.x, p.y - 0.35, p.z, p.h + 0.7);
  m.rotation.z = 0.24;
  for (const e of [-3, 0, 3]) solid(p.x + Math.sin(p.h + 0.7) * e, p.z + Math.cos(p.h + 0.7) * e, 2.4, 1.8);
}

/** An old lorry, half swallowed by a dune */
function wreck(p: { x: number; z: number; y: number; h: number }, paint: THREE.Material, add: Add, solid: Solid): void {
  const rust = 0x7a4327, dark = 0x2c2320, blue = 0x55706e, box = (w: number, h: number, l: number, x: number, y: number, z: number, hex: number): THREE.BufferGeometry => tint(new THREE.BoxGeometry(w, h, l, 3, 3, 3).translate(x, y, z), hex, 0.35);
  const parts = [
    box(2.1, 1.0, 1.5, 0, 1.45, 3.0, blue), box(2.2, 1.15, 1.6, 0, 1.6, 1.55, blue), box(1.95, 0.72, 1.35, 0, 2.5, 1.45, blue), box(2.05, 0.10, 1.5, 0, 2.9, 1.45, rust),
    box(1.75, 0.5, 0.05, 0, 2.5, 2.15, dark), box(0.05, 0.45, 0.8, 0.99, 2.5, 1.45, dark), box(0.05, 0.45, 0.8, -0.99, 2.5, 1.45, dark), box(1.5, 0.55, 0.06, 0, 1.5, 3.77, dark),
    box(2.3, 0.14, 4.4, 0, 1.25, -1.6, rust), box(0.08, 0.7, 4.4, 1.12, 1.65, -1.6, rust), box(0.08, 0.7, 4.4, -1.12, 1.65, -1.6, rust), box(2.3, 0.7, 0.08, 0, 1.65, -3.8, rust), box(0.9, 0.24, 7.2, 0, 0.95, 0, dark)
  ];
  for (const z of [2.7, -2.4]) for (const x of [-1.0, 1.0]) parts.push(tint(new THREE.CylinderGeometry(0.5, 0.5, 0.3, 14).rotateZ(Math.PI / 2).translate(x, 0.6, z), 0x241f1d), tint(new THREE.CylinderGeometry(0.26, 0.26, 0.32, 10).rotateZ(Math.PI / 2).translate(x, 0.6, z), rust, 0.3));
  for (const x of [-0.72, 0.72]) parts.push(tint(new THREE.SphereGeometry(0.17, 8, 6).translate(x, 1.65, 3.75), 0xcfc9b4));
  const m = add(parts, paint, 'Wreck', p.x, p.y - 0.9, p.z, p.h + 2.5);
  m.rotation.order = 'YXZ';
  m.rotation.x = 0.17;
  m.rotation.z = 0.13;
  solid(p.x, p.z, 2, 0, 1.2, 3.8, p.h + 2.5);
}

/** Low dark tent of woven goat hair with striped sides */
export function nomadTent(w: number): Parts {
  const parts: Parts = [], roof = new THREE.PlaneGeometry(w * 1.25, 4.2, 10, 8).rotateX(-Math.PI / 2), p = roof.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i) / (w * 0.625), z = p.getZ(i) / 2.1; p.setY(i, 2.05 - 0.75 * Math.abs(z) ** 1.4 - 0.28 * Math.abs(x) ** 2 + 0.16 * Math.cos(x * 9.4) * (1 - Math.abs(z))); }
  roof.computeVertexNormals();
  parts.push(tint(roof, 0x3b2c25, 0.2));
  for (let i = 0; i < 8; i++) parts.push(tint(new THREE.PlaneGeometry((w * 1.2) / 8, 1.25).translate((i - 3.5) * ((w * 1.2) / 8), 0.6, -1.95), i & 1 ? 0xb8442c : 0xe0cda6));
  for (const e of [-1, 1]) parts.push(tint(new THREE.PlaneGeometry(3.8, 1.2).rotateY(Math.PI / 2).translate(e * w * 0.6, 0.55, 0), 0x5a4030, 0.2));
  for (const x of [-0.8, 0, 0.8]) parts.push(tint(new THREE.CylinderGeometry(0.045, 0.05, 1.5, 6).translate(x * w * 0.6, 0.75, 1.9), 0x8a6a48));
  parts.push(tint(new THREE.PlaneGeometry(w * 0.95, 2.6).rotateX(-Math.PI / 2).translate(0, 0.05, 0.1), 0x9c3527, 0.25));
  return parts;
}

/** Start and finish, tents, fire, flags and barrels */
function camp(T: CanyonTrail, group: THREE.Group, add: Add, solid: Solid, top: Top, paint: THREE.Material, cloth: THREE.Material, textures: THREE.Texture[], mats: THREE.Material[]): void {
  const gate = (s: number, text: string, sub: string, color: string) => {
    const p = T.pointAt(s), H = 5.2, W = T.widthAt(s) + 1.5, rx = -Math.cos(p.heading), rz = Math.sin(p.heading), parts: Parts = [];
    for (const e of [-1, 1]) {
      const x = p.x + rx * W * e, z = p.z + rz * W * e;
      parts.push(tint(new THREE.CylinderGeometry(0.17, 0.2, H + 1, 9).translate(x - p.x, top(x, z) - p.y + H / 2 - 0.4, z - p.z), 0x7a5a3c, 0.15));
      for (let i = 0; i < 6; i++) parts.push(tint(boulder(i + 50, 1).scale(0.42, 0.32, 0.42).translate(x - p.x + Math.cos(i * 1.05) * 0.45, top(x, z) - p.y + 0.1, z - p.z + Math.sin(i * 1.05) * 0.45), 0xa8603e, 0.2));
      solid(x, z, H, 0.5);
    }
    parts.push(tint(new THREE.BoxGeometry(W * 2 + 1.2, 0.22, 0.26).translate(0, H + 0.1, 0).rotateY(p.heading), 0x8a6644, 0.15));
    add(parts, paint, 'Gate', p.x, p.y, p.z);
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 160;
    const g = c.getContext('2d')!;
    g.fillStyle = color; g.fillRect(0, 0, 1024, 160);
    for (let i = 0; i < 128; i++) { g.fillStyle = (i + (i >> 6)) & 1 ? '#111' : '#fff'; g.fillRect((i % 64) * 16, i < 64 ? 0 : 144, 16, 16); }
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '900 76px "Segoe UI", Arial, sans-serif'; g.fillText(text, 512, 66);
    g.font = '600 30px "Segoe UI", Arial, sans-serif'; g.fillText(sub, 512, 122);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    textures.push(t);
    const m = weatherSurface(new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 }));
    mats.push(m);
    for (const e of [0, Math.PI]) {
      const b = new THREE.Mesh(new THREE.PlaneGeometry(W * 2 - 0.5, 1.02), m);
      b.position.set(p.x - Math.sin(p.heading + e) * 0.15, p.y + H - 0.55, p.z - Math.cos(p.heading + e) * 0.15);
      b.rotation.y = p.heading + e + Math.PI;
      group.add(b);
    }
  };
  gate(14, 'BAŞLANGIÇ', `KIZIL KANYON  •  ${(T.length / 1000).toFixed(1)} KM`, '#a63d1c');
  gate(T.length - 12, 'FİNİŞ', 'KUM • KAYA • KANYON', '#1d5a63');

  const cx = 60, cz = 56, y0 = top(cx, cz), wood: Parts = [], cloths: Parts = [], at = (a: number, r: number): [number, number] => [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
  const place = (list: Parts, parts: Parts, x: number, z: number, yaw: number) => { const y = top(x, z) - y0; for (const g of parts) list.push(g.rotateY(yaw).translate(x - cx, y, z - cz)); };
  // Big tents, open towards the fire
  for (const [a, w] of [[0.15, 6], [1.0, 5], [1.85, 5.5]]) { const [x, z] = at(a, 17), yaw = -a - Math.PI / 2; place(cloths, nomadTent(w), x, z, yaw); solid(x, z, 2, 0, w * 0.6, 2, yaw); }
  for (const [a, hex] of [[2.7, 0xb5672a], [3.15, 0x2f6d86]]) {
    const [x, z] = at(a, 16), s = new THREE.Shape([new THREE.Vector2(-1.5, 0), new THREE.Vector2(0, 1.75), new THREE.Vector2(1.5, 0)]);
    place(cloths, [tint(new THREE.ExtrudeGeometry(s, { depth: 3.2, bevelEnabled: false }).translate(0, 0, -1.6), hex)], x, z, -a + Math.PI / 2);
    solid(x, z, 1.6, 1.4);
  }
  for (let i = 0; i < 11; i++) wood.push(tint(boulder(i + 80, 0).scale(0.24, 0.2, 0.22).translate(Math.cos(i * 0.571) * 0.9, 0.06, Math.sin(i * 0.571) * 0.9), 0x8d4a2e, 0.2));
  for (let i = 0; i < 6; i++) wood.push(tint(new THREE.CylinderGeometry(0.06, 0.07, 1.1, 6).rotateX(0.9).rotateY(i * 1.05).translate(0, 0.3, 0), 0x3a2a1f));
  for (const a of [0.5, 1.8, 3.3, 4.7]) { const [x, z] = at(a, 3.4); place(wood, [tint(new THREE.CylinderGeometry(0.2, 0.22, 2.2, 8).rotateZ(Math.PI / 2).translate(0, 0.2, 0), 0x8a7357, 0.15)], x, z, -a + Math.PI / 2); solid(x, z, 0.5, 0.5); }
  // Fuel drums and a water tank on legs
  for (let i = 0; i < 7; i++) { const [x, z] = at(-1.2 + (i % 4) * 0.055, 19 + (i > 3 ? 0.75 : 0)); place(wood, [tint(new THREE.CylinderGeometry(0.29, 0.29, 0.88, 12).translate(0, 0.44, 0), [0xb5442a, 0x2f6d86, 0xd1a23a][i % 3], 0.15)], x, z, 0); solid(x, z, 0.9, 0.3); }
  {
    const [x, z] = at(-1.75, 21), legs: Parts = [tint(new THREE.CylinderGeometry(1.5, 1.5, 2.1, 16).translate(0, 5.4, 0), 0x9aa3a0, 0.2), tint(new THREE.ConeGeometry(1.7, 0.7, 16).translate(0, 6.8, 0), 0x7a4327, 0.2)];
    for (const [ex, ez] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) legs.push(tint(new THREE.CylinderGeometry(0.09, 0.11, 4.6, 6).translate(ex * 1.05, 2.1, ez * 1.05), 0x7a5a3c));
    for (const y of [1.6, 3.4]) for (const e of [-1, 1]) legs.push(tint(new THREE.BoxGeometry(2.2, 0.1, 0.1).translate(0, y, e * 1.05), 0x7a5a3c), tint(new THREE.BoxGeometry(0.1, 0.1, 2.2).translate(e * 1.05, y, 0), 0x7a5a3c));
    place(wood, legs, x, z, 0.3);
    solid(x, z, 6, 1.4);
  }
  for (const [i, hex] of [0xc8261d, 0xf2f2ee, 0x1d5a63].entries()) {
    const [x, z] = at(-2.6 + i * 0.16, 20);
    place(wood, [tint(new THREE.CylinderGeometry(0.04, 0.05, 6.5, 6).translate(0, 3.2, 0), 0xb9bfc2)], x, z, 0);
    place(cloths, [tint(new THREE.PlaneGeometry(1.7, 1.05, 4, 1).translate(0.87, 5.8, 0), hex)], x, z, 0.4 + i * 0.2);
    solid(x, z, 6, 0.08);
  }
  add(wood, paint, 'CanyonCamp', cx, y0, cz);
  add(cloths, cloth, 'CanyonCampCloth', cx, y0, cz);
}
