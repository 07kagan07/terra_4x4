import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { UNLIT, weatherSurface } from '../render/atmosphere';
import type { GlacierTrail, Site } from './glacierTrail';
import { buildMaterial, make, Build, placed, raise, type P3, type Placed } from './buildKit';
import { house } from './houseKit';
import { valueNoise } from './nearGround';
import { cairn, campfire, domeTent, flag, groomer, iceHole, iceHut, logPile, snowman, wreckedPlane } from './propKit';
import { hash, smooth } from './trailCourse';
import { pondSurface } from './pond';

/** Everything that stands on the winter course: camp, poles, lift, hut, fishing huts, ice cliffs, boulders, wreck. */

type Geo = THREE.BufferGeometry;
type Top = (x: number, z: number) => number;
type Stand = (list: Placed[], name: string) => THREE.Mesh;
const SNOW = 0xe6edf4, STONE = 0x6f6d69;

/** One colour for a whole part; the merged meshes carry colours instead of textures. */
function tint(g: Geo, hex: number): Geo {
  const q = g.index ? g.toNonIndexed() : g, c = new THREE.Color(hex), a = new Float32Array(q.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) a.set([c.r, c.g, c.b], i);
  q.setAttribute('color', new THREE.BufferAttribute(a, 3));
  q.deleteAttribute('uv');
  return q;
}
/** Two colours by the direction a face looks: `up` lies on top */
function capped(g: Geo, side: number, up: number, from = 0.45, low = 0, round = false): Geo {
  for (const n of ['uv', 'normal']) g.deleteAttribute(n);
  const w = round ? mergeVertices(g, 0.01) : g.index ? g.toNonIndexed() : g;
  w.computeVertexNormals();
  const q = round ? w.toNonIndexed() : w;
  const P = q.attributes.position, N = q.attributes.normal, a = new Float32Array(P.count * 3), s = new THREE.Color(side), u = new THREE.Color(up), d = new THREE.Color(low || side), c = new THREE.Color();
  for (let i = 0; i < P.count; i++) {
    c.copy(s);
    if (low) c.lerp(d, smooth(0.42, 0.62, valueNoise(P.getX(i) * 0.31 + P.getZ(i) * 0.2, P.getY(i) * 0.75)));
    c.lerp(u, smooth(from, from + 0.2, N.getY(i)));
    a.set([c.r, c.g, c.b], i * 3);
  }
  q.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return q;
}
const rod = (r0: number, r1: number, h: number, hex: number, x = 0, y = 0, z = 0, n = 8): Geo => tint(new THREE.CylinderGeometry(r0, r1, h, n).translate(x, y, z), hex);
/** Grain for rock and ice made in the shader: `scale` cells per metre, `bands` for the layers of old ice */
function grain<T extends THREE.MeshStandardMaterial>(mat: T, scale: number, depth: number, bands: number): T {
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGr; varying vec3 vGrN;').replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vGr = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz; vGrN = mat3(instanceMatrix) * objectNormal;
      #else
        vGr = (modelMatrix * vec4(transformed, 1.0)).xyz; vGrN = objectNormal;
      #endif`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vGr; varying vec3 vGrN; float grH = 0.5;')
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec2 gq; float gFade = 1.0 - smoothstep(60.0, 220.0, length(vViewPosition));
      {
        vec3 a = abs(vGrN);
        gq = (a.y > max(a.x, a.z) ? vGr.xz : a.x > a.z ? vGr.zy : vGr.xy) * ${scale.toFixed(2)};
        grH = wxNoise(gq) * 0.5 + wxNoise(gq * 2.7 + 5.0) * 0.32 + wxNoise(gq * 7.3) * 0.18;
        diffuseColor.rgb *= mix(1.0, 0.62 + 0.76 * grH, 0.35 + 0.65 * gFade);
        ${bands ? `float gb = wxNoise(vec2(gq.x * 0.22, vGr.y * 1.9 + wxNoise(gq * 0.35) * 2.0));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.76, 0.84), smoothstep(0.55, 0.85, gb) * 0.55);
        diffuseColor.rgb *= 1.0 - 0.45 * smoothstep(0.025, 0.0, abs(wxNoise(gq * 0.55 + 3.0) - 0.5));` : ''}
      }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition), r1 = cross(dy, normal), r2 = cross(normal, dx);
        float det = dot(dx, r1), hx = clamp(dFdx(grH), -0.3, 0.3), hy = clamp(dFdy(grH), -0.3, 0.3);
        normal = normalize(abs(det) * normal - sign(det) * (hx * r1 + hy * r2) * ${depth.toFixed(2)} * gFade);
      }`);
  };
  mat.customProgramCacheKey = () => `grain-${scale}-${depth}-${bands}`;
  return mat;
}
/** Moves parts built around the origin to their place */
const place = (parts: Geo[], x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0): Geo[] => {
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ')).setPosition(x, y, z);
  return parts.map((g) => g.applyMatrix4(m));
};

/**
 * A cliff `long` metres wide and `H` high with a gentle back, so it looks right from every side. The face looks
 * towards +z of its own frame.
 */
function cliff(long: number, H: number, seed: number, side: number, low: number, up: number): Geo {
  const U = Math.max(10, Math.round(long / 1.5)), V: Array<[number, number]> = [[3.2, -0.15], [1.9, 0.04], [1.2, 0.16], [0.9, 0.3], [0.8, 0.43], [0.5, 0.56], [0.2, 0.69], [-0.3, 0.82], [-1.1, 0.93], [-2.2, 0.985], [-5, 1.0], [-12, 0.92], [-21, 0.66], [-31, 0.28], [-40, -0.12]];
  const pos: number[] = [], idx: number[] = [], w = V.length;
  for (let i = 0; i <= U; i++) {
    const u = i / U, x = (u - 0.5) * long, end = smooth(0, 0.18, u) * (1 - smooth(0.82, 1, u)), h = H * (0.25 + 0.75 * end) * (0.82 + 0.36 * valueNoise(x * 0.16 + seed, 3.3)), bulge = (valueNoise(x * 0.17 + seed, 8.1) - 0.5) * 8 - 2.6 * smooth(0.12, 0, Math.abs(valueNoise(x * 0.23, seed) - 0.5));
    V.forEach(([d, k], j) => {
      const r = j > 0 && j < w - 1 ? 1 : 0;
      pos.push(x + r * (hash(i * 31 + j, seed + 1) - 0.5) * 0.7, h * k - (1 - end) * 2.5, d + r * (valueNoise(x * 0.5 + seed, k * h * 0.4) - 0.5) * 2.4 + bulge * (j < 11 ? 1 : 0.4) + r * (hash(i * 17 + j, seed + 2) - 0.5) * 0.7 - (1 - end) * 6);
    });
  }
  for (let i = 0; i < U; i++) for (let j = 0; j + 1 < w; j++) { const a = i * w + j, b = a + w; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const flat = g.toNonIndexed();
  g.dispose();
  return capped(flat, side, up, 0.55, low, true);
}

/** Stone or block of ice with a flat-ish underside */
function boulder(seed: number, detail = 3): Geo {
  const g = new THREE.IcosahedronGeometry(1, detail), P = g.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), k = 0.66 + 0.5 * valueNoise(x * 1.7 + seed, z * 1.7 + y * 2.3 + seed) + 0.16 * valueNoise(x * 4 - seed, z * 4 + y * 3);
    P.setXYZ(i, x * k * 1.15, y * k * (y < 0 ? 0.5 : 0.8), z * k);
  }
  return g;
}

/** Icicles along a line, hanging from height `y0` down to `y1` or less */
function icicles(n: number, long: number, y0: number, y1: number, seed: number, z = 0, fat = 1): Geo[] {
  return Array.from({ length: n }, (_, i) => {
    const h = (y0 - y1) * (0.35 + 0.65 * hash(i, seed)), r = fat * (0.16 + 0.34 * hash(i, seed + 1));
    return tint(new THREE.CylinderGeometry(r, r * 0.12, h, 6).translate((i / (n - 1) - 0.5) * long + hash(i, seed + 2) * 0.6, y0 - h / 2, z + (hash(i, seed + 3) - 0.5) * 1.1), hash(i, seed + 4) < 0.4 ? 0xb9dcec : 0x8fc3dc);
  });
}

export function decorateGlacier(t: GlacierTrail, group: THREE.Group, top: Top, water: THREE.Material): { geos: Geo[]; mats: THREE.Material[]; textures: THREE.Texture[] } {
  const geos: Geo[] = [], textures: THREE.Texture[] = [];
  const paint = weatherSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
  const cloth = weatherSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }));
  const rough = grain(weatherSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 })), 1.9, 0.22, 0);
  const ice = grain(weatherSurface(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38 })), 0.8, 0.45, 1);
  // Lamplight behind the windows of the hut
  const lit = new THREE.MeshStandardMaterial({ color: 0xffd98a, emissive: 0xffa53a, emissiveIntensity: 0.55, roughness: 0.4 });
  const kit = buildMaterial(0xb9c4cc, 0.4, 0.4), mats: THREE.Material[] = [paint, cloth, rough, ice, lit, kit];
  const stand: Stand = (list, name) => { const m = raise(list, kit, name); geos.push(m.geometry); group.add(m); return m; };
  const add = (parts: Geo[], mat: THREE.Material, name: string, shadow = true): THREE.Mesh => {
    const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false)!, m = new THREE.Mesh(g, mat);
    geos.push(g);
    m.name = name; m.castShadow = shadow; m.receiveShadow = true;
    group.add(m);
    return m;
  };
  const many = (g: Geo, mat: THREE.Material, list: THREE.Matrix4[], name: string): void => {
    // One mesh per 400 m of land: what is out of sight costs nothing
    const cells = new Map<string, THREE.Matrix4[]>();
    for (const q of list) {
      const k = `${Math.floor(q.elements[12] / 400)},${Math.floor(q.elements[14] / 400)}`, c = cells.get(k);
      if (c) c.push(q); else cells.set(k, [q]);
    }
    for (const c of cells.values()) {
      const m = new THREE.InstancedMesh(g, mat, c.length);
      c.forEach((q, i) => m.setMatrixAt(i, q));
      m.name = name; m.castShadow = m.receiveShadow = true;
      m.computeBoundingSphere();
      group.add(m);
    }
    geos.push(g);
  };
  /** Solid to the truck: a round post (r) or a turned box (half extents hx along its own x, hz along its z) */
  const solid = (x: number, z: number, h: number, r: number, hx = 0, hz = 0, yaw = 0): void => {
    const y = top(x, z);
    t.obstacles.push({ x, z, yMin: y - 1.5, yMax: y + h, radius: r, hx, hz, cos: Math.cos(yaw), sin: Math.sin(yaw) });
  };
  const matrix = (x: number, y: number, z: number, yaw: number, sx: number, sy = sx, sz = sx, tilt = 0): THREE.Matrix4 =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, yaw, tilt * 0.6, 'YXZ')), new THREE.Vector3(sx, sy, sz));
  const site = t.sites;

  // Snow poles: on the plateau the only sign of the way in bad weather
  const pole = mergeGeometries([0, 1, 2, 3, 4].map((k) => rod(0.034, 0.034, 0.46, k & 1 ? 0x16181b : 0xf0721c, 0, 0.23 + k * 0.46, 0, 6)), false)!, spots: THREE.Matrix4[] = [];
  for (let s = 24, i = 0; s < t.length; i++) {
    if (t.net && (t.gap(s) || t.open(s))) { s += 22; continue; }
    const q = t.sectionAt(s), both = q.kind === 'lake' || q.kind === 'canyon' ? 0 : 1;
    for (const e of q.kind === 'lake' ? [-1, 1] : [i & 1 ? 1 : -1]) {
      const p = t.pointAt(s, e * (t.widthAt(s) + 0.95)), f = t.fix(p.x, p.z);
      if (q.kind === 'plough' || q.kind === 'canyon' || (f && f.d < f.hw + 0.6) || (t.net && !t.net.free(p.x, p.z))) continue;
      spots.push(matrix(p.x, top(p.x, p.z) - 0.1, p.z, i, 1, 1, 1, (hash(i, 41) - 0.5) * 0.14));
    }
    s += both ? 22 : 30;
  }
  many(pole, paint, spots, 'SnowPoles');

  // Ice screws and posts for the winch where no tree stands
  for (const q of t.sections) if (q.kind === 'powder' || q.kind === 'crevasse' || q.kind === 'avalanche' || q.kind === 'firn' || q.kind === 'sastrugi' || q.kind === 'slush' || q.kind === 'ridge' || q.kind === 'moraine') {
    const stakes: Placed[] = [];
    for (let s = q.from + 16, i = 0; s < q.to; s += 21, i++) {
      const p = t.pointAt(s, (i & 1 ? 1 : -1) * (t.widthAt(s) + 2.6)), y = top(p.x, p.z);
      stakes.push(placed(make(i, (b) => { b.use('wood', 0x7a5c44).turn([[0.12, -0.5], [0.1, 1.12], [0.1, 1.12], [0.03, 1.18]], 9, 0.05).use('paint', 0x9c2a1c).turn([[0.112, 0.75], [0.108, 1.02]], 9).use('paint', 0xd8d2c0).turn([[0.111, 0.88], [0.11, 0.96]], 9); b.use('snow', SNOW).turn([[0.1, 1.13], [0.06, 1.21], [0, 1.23]], 8); }), p.x, y, p.z, i));
      t.winchAnchors.push({ id: `stake-${q.id}-${i}`, position: new THREE.Vector3(p.x, y + 0.75, p.z), kind: 'post' });
      solid(p.x, p.z, 1.2, 0.12);
    }
    if (stakes.length) stand(stakes, 'WinchStakes');
  }

  // Stones along the moraine, blocks of snow beside the avalanche
  const stones: THREE.Matrix4[] = [], blocks: THREE.Matrix4[] = [];
  for (const q of t.sections) if (q.kind === 'moraine' || q.kind === 'avalanche' || (q.kind === 'ford' && !t.net) || q.kind === 'ridge') {
    const snowy = q.kind === 'avalanche', n = q.kind === 'moraine' ? 230 : snowy ? 170 : q.kind === 'ridge' ? 60 : 46;
    for (let i = 0; i < n; i++) {
      const s = q.from + 6 + hash(i, 51) * (q.to - q.from - 12), r = (snowy ? 0.3 : 0.25) + hash(i, 52) ** 3 * (snowy ? 1.5 : 2.3), lat = (i & 1 ? 1 : -1) * (t.widthAt(s) + r * 1.25 + 0.7 + hash(i, 53) ** 1.7 * 30), p = t.pointAt(s, lat), f = t.fix(p.x, p.z);
      if ((f && f.d < f.hw + r + 0.5) || (t.net && !t.net.free(p.x, p.z)) || t.winchAnchors.some((a) => a.kind === 'post' && Math.hypot(a.position.x - p.x, a.position.z - p.z) < r + 0.6)) continue;
      (snowy ? blocks : stones).push(matrix(p.x, top(p.x, p.z) - r * 0.06, p.z, hash(i, 54) * 6.3, r, r * (0.8 + hash(i, 55) * 0.5), r * (0.8 + hash(i, 56) * 0.5), (hash(i, 57) - 0.5) * 0.5));
      if (r > 0.42) solid(p.x, p.z, r * 0.75, r * 0.85);
    }
  }
  many(capped(boulder(3), STONE, SNOW, 0.72, 0x57544f, true), rough, stones, 'Boulders');
  many(capped(boulder(8), 0xc4d6e4, 0xeaf1f7, 0.3, 0, true), rough, blocks, 'AvalancheBlocks');

  // Water
  const discs = t.pools.map((p) => pondSurface(p, top));
  if (discs.length) {
    const lake = add(discs, water, 'TrailWater', false);
    lake.receiveShadow = false;
    lake.renderOrder = 5;
  }

  // --- ice ---
  const body = (o: Site, long: number, H: number, seed: number, side: number, low: number, mat: THREE.Material): void => {
    const y = top(o.x, o.z), nx = Math.sin(o.yaw), nz = Math.cos(o.yaw);
    add(place([cliff(long, H, seed, side, low, SNOW)], o.x, y - 0.4, o.z, o.yaw), mat, 'Cliff');
    for (let k = -Math.floor(long / 2 / 6); k <= long / 2 / 6; k++) { const x = o.x + nz * k * 6 - nx * 4, z = o.z - nx * k * 6 - nz * 4; solid(x, z, H * 0.7, 0, 3.4, 5, o.yaw); }
  };
  if (site.front) body(site.front, 150, 19, 11, 0x7db0c8, 0x3f7f9f, ice);
  if (site.serac) body(site.serac, 46, 9, 23, 0x86b7cc, 0x47869f, ice);
  // The frozen waterfall: rock with a curtain of ice columns that reach the ground
  if (site.fall) {
    const fall: Geo[] = [];
    for (let i = 0; i < 30; i++) {
      const u = (i / 29 - 0.5) * 11, h = 12.5 + hash(i, 71) * 1.6 - Math.abs(u) * 0.35, r = 0.35 + hash(i, 72) * 0.5;
      fall.push(tint(new THREE.CylinderGeometry(r * 0.7, r * 1.25, h, 7, 4).translate(u, h / 2 - 0.6, 2.6 + hash(i, 73) * 1.6 + (1 - Math.abs(u) / 6) * 1.2), [0xcfe6f1, 0x9fcfe4, 0x78b6d4][i % 3]));
    }
    fall.push(...icicles(26, 20, 12.5, 5, 75, 2.4, 1.4));
    const o = site.fall, y = top(o.x, o.z);
    body(o, 58, 14, 37, 0x5d5a57, 0x46433f, rough);
    add(place(fall, o.x, y - 0.4, o.z, o.yaw), ice, 'FrozenFall');
  }
  // Two arches the glacier left standing across the canyon, and icicles under its rims
  if (t.part('canyon')) {
    const parts: Geo[] = [], q = t.part('canyon');
    for (const [k, frac] of [0.34, 0.66].entries()) {
      const p = t.pointAt(q.from + (q.to - q.from) * frac), g = new THREE.TorusGeometry(8.2, 1.7, 11, 44, Math.PI), P = g.attributes.position;
      for (let i = 0; i < P.count; i++) {
        const x = P.getX(i), y = P.getY(i), z = P.getZ(i), n = valueNoise(x * 0.5 + k * 9, y * 0.5 + z * 0.7) * 0.7 + valueNoise(x * 1.3 + z, y * 1.3 - k) * 0.3;
        P.setXYZ(i, x * (1 + 0.05 * n), y * 1.02 + (n - 0.5) * 1.3 + 0.8, z * (1.5 + n));
      }
      const hang = Array.from({ length: 13 }, (_, i) => { const a = 0.7 + (i / 12) * 1.75, h = 0.5 + hash(i, 81 + k) * 1.1; return tint(new THREE.ConeGeometry(0.13 + hash(i, 83) * 0.1, h, 5).rotateX(Math.PI).translate(Math.cos(a) * 6.9, Math.sin(a) * 6.9 + 0.9 - h / 2, (hash(i, 84) - 0.5) * 2), 0xb9dcec); });
      parts.push(...place([capped(g, 0x9cc3d3, SNOW, 0.5, 0x6fa3b8, true), ...hang], p.x, p.y - 0.3, p.z, p.heading));
    }
    for (let s = q.from + 80, i = 0; s < q.to - 80; s += 3.1, i++) {
      if (hash(i, 91) < 0.45) continue;
      const side = hash(i, 92) < 0.5 ? -1 : 1, w = t.widthAt(s) + 3.1 + hash(i, 95), p = t.pointAt(s, side * w), h = 0.7 + hash(i, 93) * 1.7, y = top(p.x, p.z);
      parts.push(tint(new THREE.ConeGeometry(0.12 + hash(i, 94) * 0.16, h, 5).rotateX(Math.PI).translate(p.x, y - h * 0.35, p.z), 0xa9d3e6));
    }
    add(parts, ice, 'CanyonArches');
  }

  // --- things people left here ---
  // Mountain hut with a smoking chimney
  if (site.hut) {
    const o = site.hut, high = Math.max(...[[-3, -3.5], [3, -3.5], [3, 3.5], [-3, 3.5], [0, 4.2]].map(([u, v]) => top(o.x + Math.cos(o.yaw) * u + Math.sin(o.yaw) * v, o.z - Math.sin(o.yaw) * u + Math.cos(o.yaw) * v))), y = Math.min(high, top(o.x, o.z) + 0.8) - 0.2, home = house({ w: 6, l: 7, h: 2.85, walls: 'log', wall: 0x7a5c40, roof: 0x5b4a3e, snow: true, seed: 21, deep: 2.2, drop: y - top(o.x + Math.sin(o.yaw) * 4.1, o.z + Math.cos(o.yaw) * 4.1) + 0.15 }), glass: Geo[] = [];
    stand([placed(home, o.x, y, o.z, o.yaw)], 'Hut');
    // The light of the room behind the curtains, brighter below
    for (const { m, w, h } of home.panes) {
      const g = new THREE.PlaneGeometry(w * 0.5, h * 0.96).applyMatrix4(m).toNonIndexed();
      g.deleteAttribute('uv');
      glass.push(g);
    }
    add(place(glass, o.x, y, o.z, o.yaw), lit, 'HutWindows', false);
    solid(o.x, o.z, 5, 0, 3.2, 3.7, o.yaw);
    group.add(smoke(o.x + Math.cos(o.yaw) * 1.32 - Math.sin(o.yaw) * 1.4, y + 6.05, o.z - Math.sin(o.yaw) * 1.32 - Math.cos(o.yaw) * 1.4, geos, mats));
  }
  // Chair lift beside the road and the piste
  if (t.part('lift') && t.part('jumps')) {
    const from = t.part('lift').from + 20, to = t.part('jumps').to - 25, n = 11, tops: THREE.Vector3[] = [], along = new THREE.Vector3(), lift: Placed[][] = [[], [], [], []];
    const a = t.pointAt(from, 15), b = t.pointAt(to, 15), yaw = Math.atan2(b.x - a.x, b.z - a.z), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    for (let i = 0; i < n; i++) {
      const x = a.x + ((b.x - a.x) * i) / (n - 1), z = a.z + ((b.z - a.z) * i) / (n - 1), f = t.fix(x, z), y = top(x, z), H = 10.5;
      // The straight line of the lift may cross the way, but no pylon stands on it.
      if (f && f.d < f.hw + 2.2) { continue; }
      lift[(i / 3) | 0].push(placed(make(i, (b) => pylon(b, H)), x, y, z, yaw));
      solid(x, z, H, 0.42);
      tops.push(new THREE.Vector3(x, y + H + 0.38, z));
    }
    for (let i = 0; i + 1 < tops.length; i++) for (const e of [-2.6, 2.6]) {
      const p = tops[i], q = tops[i + 1], L = p.distanceTo(q), sag = L * 0.022, K = 6, on = (u: number): THREE.Vector3 => new THREE.Vector3().lerpVectors(p, q, u).add(along.set(rx * e, -4 * sag * u * (1 - u), rz * e));
      const m = lift[Math.min(3, (i / 3) | 0)], o = p.clone().lerp(q, 0.5), P = (v: THREE.Vector3): P3 => [v.x - o.x, v.y - o.y + 20, v.z - o.z];
      m.push(placed(make(i, (b) => { b.use('plain', 0x1c2124, 0.5); for (let k = 0; k < K; k++) b.rod(P(on(k / K)), P(on((k + 1) / K)), 0.024, 0.024, 4, false); }), o.x, o.y - 20, o.z));
      for (let k = 0; k < Math.floor(L / 21); k++) { const c = on((k + 0.5) / Math.floor(L / 21)); m.push(placed(make(k, chair), c.x, c.y - 20, c.z, yaw + (e > 0 ? 0 : Math.PI))); }
    }
    // Valley and top station
    for (const p of [tops[0], tops[tops.length - 1]]) {
      const e = p === tops[0] ? -1 : 1, x = p.x + Math.sin(yaw) * 9 * e, z = p.z + Math.cos(yaw) * 9 * e, y = top(x, z), f = t.fix(x, z);
      if (f && f.d < f.hw + 7) continue;
      lift[e < 0 ? 0 : 3].push(placed(make(e + 5, liftStation), x, y, z, yaw));
      solid(x, z, 4, 0, 3.6, 2.7, yaw);
    }
    for (const part of lift) if (part.length) stand(part, 'SkiLift');
    // Slalom gates beside the jumps
    const gates: Geo[] = [], j = t.part('jumps');
    for (let s = j.from + 20, i = 0; s < j.to - 10; s += 26, i++) for (const e of [-1, 1]) {
      const p = t.pointAt(s, e * (t.widthAt(s) + 1.7)), y = top(p.x, p.z), hex = i & 1 ? 0x1f56b8 : 0xc8261d;
      gates.push(rod(0.03, 0.03, 1.9, hex, p.x, y + 0.9, p.z, 6), tint(new THREE.PlaneGeometry(0.75, 0.5).rotateY(p.heading).translate(p.x - Math.cos(p.heading) * 0.38 * e, y + 1.5, p.z + Math.sin(p.heading) * 0.38 * e), hex));
    }
    add(gates, cloth, 'Slalom');
  }
  // A snow groomer that did not make it
  if (site.groomer) {
    const o = site.groomer, y = top(o.x, o.z);
    stand([placed(make(1, groomer), o.x, y - 0.55, o.z, o.yaw, 0.16, 0.13)], 'Groomer');
    solid(o.x, o.z, 3, 0, 2.3, 3.4, o.yaw);
  }
  // Ice fishing on the lake
  if (site.fishing) {
    const parts: Placed[] = [], o = site.fishing;
    [[0, 0, 0.3, 0x3f6f62], [8, 5, 1.2, 0xa8682c], [-7, 7, -0.5, 0x3b5f94]].forEach(([dx, dz, yaw, hex], i) => {
      const x = o.x + dx, z = o.z + dz, y = top(x, z);
      parts.push(placed(make(i, (b) => iceHut(b, hex)), x, y, z, yaw));
      solid(x, z, 2.3, 0, 1.35, 1.15, yaw);
      for (let k = 0; k < 2; k++) {
        const hx = x + Math.sin(yaw) * (3 + k * 1.8) + (k - 0.5) * 2.2, hz = z + Math.cos(yaw) * (3 + k * 1.8), hy = top(hx, hz);
        parts.push(placed(make(i * 2 + k, (b) => iceHole(b, [0xb3281e, 0xc79a20][k])), hx, hy, hz));
      }
      if (i === 0) parts.push(placed(make(9, (b) => flag(b, 0xb3231b, 3.4, 1.1, 0.65)), x - 1.7, y, z));
    });
    stand(parts, 'FishingCamp');
  }
  // An old aeroplane, half swallowed by the glacier
  if (site.plane) {
    const o = site.plane, y = top(o.x, o.z);
    stand([placed(make(2, wreckedPlane), o.x, y + 0.55, o.z, o.yaw, 0.12, 0.16)], 'PlaneWreck');
    solid(o.x, o.z, 2.2, 0, 1.3, 7, o.yaw);
    solid(o.x + Math.cos(o.yaw) * 5, o.z - Math.sin(o.yaw) * 5, 1, 0, 4, 1.1, o.yaw);
  }
  // Cairns on the windy ridge, one large with prayer flags on the highest point
  if (t.part('ridge')) {
    const parts: Placed[] = [], q = t.part('ridge');
    for (let i = 0; i < 6; i++) {
      const s = q.from + (q.to - q.from) * (0.1 + i * 0.16), p = t.pointAt(s, (i & 1 ? 1 : -1) * (t.widthAt(s) + 2.6)), y = top(p.x, p.z), big = i === 3 ? 1.7 : 1;
      parts.push(placed(make(i, (b) => cairn(b, big, STONE)), p.x, y, p.z, i));
      solid(p.x, p.z, 2 * big, 0.5 * big);
      if (i === 3) {
        // Prayer flags on two ropes
        parts.push(placed(make(30, (b) => {
          b.use('wood', 0x6d5138).rod([0, 1.7, 0], [0, 7.1, 0], 0.06, 0.05, 7);
          for (const e of [-1, 1]) {
            const a = p.heading + e * 1.9, P = (u: number): P3 => [Math.sin(a) * u * 9, 7 - u * 6.2 - Math.sin(u * 3.14) * 0.6, Math.cos(a) * u * 9];
            b.use('plain', 0xb8a684, 0.9); for (let k = 0; k < 8; k++) b.rod(P(k / 8), P((k + 1) / 8), 0.008, 0.008, 4, false);
            for (let k = 0; k < 16; k++) { const c = P((k + 1) / 17), d = P((k + 1.75) / 17); b.use('cloth', [0x2a5a9c, 0xdedcd2, 0xa8281f, 0x2f7a46, 0xc99a26][k % 5]).patch(2, 3, (u, v) => { const s = 0.06 * (1 - v) * Math.sin(k * 1.7 + u * 3); return [c[0] + (d[0] - c[0]) * u + s, c[1] + (d[1] - c[1]) * u - 0.32 * (1 - v), c[2] + (d[2] - c[2]) * u + s]; }, { both: true, swing: () => 0.25 }); }
          }
        }), p.x, y, p.z));
      }
    }
    stand(parts, 'Cairns');
  }

  if (!t.net) camp(t, group, stand, solid, top, textures, mats);
  return { geos, mats, textures };
}

/** Pylon of the lift: a tapered pipe with an arm, wheels for the rope on both sides, rungs */
function pylon(b: Build, H: number): void {
  b.use('concrete', 0x8c8a86).box(1, 0.75, 1, 0, -0.4, 0); b.use('paint', 0x4f6675).turn([[0.32, 0.3], [0.21, H]], 12).turn([[0.42, 0.35], [0.42, 0.42], [0.42, 0.42], [0.3, 0.42]], 12);
  b.box(5.6, 0.26, 0.3, 0, H - 0.13, 0); for (const e of [-1, 1]) b.at(e * 0.9, H - 0.62, 0, 0, () => { b.box(1.7, 0.1, 0.12, 0, -0.05, 0); }, 0, -e * 0.55);
  for (const e of [-2.6, 2.6]) {
    b.use('plain', 0x2b3136, 0.6).box(0.12, 0.16, 1.9, e, H + 0.12, 0);
    b.fine(() => { for (let k = 0; k < 6; k++) b.use('plain', k & 1 ? 0x3c4246 : 0x33393d, 0.5).at(e, H + 0.24, -0.8 + k * 0.32, 0, () => { b.turn([[0.13, -0.05], [0.13, 0.05]], 10).disc(0.13, 0.05, 1, 10).disc(0.13, -0.05, -1, 10); }, 0, Math.PI / 2); b.use('plain', 0x8d969d, 0.5).box(0.5, 0.04, 1.5, e * 0.86, H + 0.12, 0); });
  }
  b.fine(() => { b.use('plain', 0x8d969d, 0.45); for (let k = 0; k < 24; k++) b.box(0.36, 0.03, 0.03, 0, 1.6 + k * 0.36, 0.34 - k * 0.0045); b.use('plain', 0xd6a81e, 0.6).box(0.42, 0.5, 0.02, 0, 2.3, 0.31).use('plain', 0x1c1e20).box(0.07, 0.3, 0.01, 0, 2.4, 0.325); });
  b.use('snow', SNOW).patch(12, 3, (u, v) => [(u - 0.5) * 5.3, H + 0.13 + [0, 0.12, 0.12, 0][Math.round(v * 3)] * Math.min(1, Math.min(u, 1 - u) * 10), [0.15, 0.1, -0.1, -0.15][Math.round(v * 3)]]);
}
/** Seat for two; it hangs 2 m below the rope, which runs 20 m above the origin */
function chair(b: Build): void {
  b.at(0, 20, 0, 0, () => {
    b.use('plain', 0x8d969d, 0.4).box(0.09, 0.14, 0.4, 0, -0.08, 0).rod([0, 0, 0], [0, -1.25, 0.05], 0.028, 0.028, 6).rod([0, -1.25, 0.05], [0, -1.4, -0.22], 0.028, 0.028, 6).rod([-0.86, -1.4, -0.22], [0.86, -1.4, -0.22], 0.026, 0.026, 6);
    for (const e of [-0.86, 0.86]) b.rod([e, -1.4, -0.22], [e, -2.02, -0.16], 0.022, 0.022, 5).rod([e, -2.02, -0.16], [e, -2.02, 0.34], 0.022, 0.022, 5).rod([e, -1.72, -0.2], [e, -1.72, 0.32], 0.02, 0.02, 5);
    b.use('boards', 0x9c3a2a); for (let k = 0; k < 4; k++) b.box(1.68, 0.035, 0.1, 0, -2.0, -0.08 + k * 0.125, { grain: 'x' }); for (let k = 0; k < 3; k++) b.box(1.68, 0.12, 0.03, 0, -1.88 + k * 0.15, -0.2, { grain: 'x' });
    b.fine(() => { b.use('plain', 0x8d969d, 0.4).rod([-0.86, -1.6, 0.4], [0.86, -1.6, 0.4], 0.018, 0.018, 5).rod([-0.8, -2.45, 0.42], [0.8, -2.45, 0.42], 0.018, 0.018, 5); for (const e of [-0.4, 0.4]) b.rod([e, -2.0, 0.35], [e, -2.45, 0.42], 0.015, 0.015, 5); });
    b.use('snow', SNOW).patch(8, 3, (u, v) => [(u - 0.5) * 1.62, -1.96 + [0, 0.07, 0.08, 0.02][Math.round(v * 3)], 0.33 - v * 0.46]);
  });
}
/** House of the lift, 7 x 5 m, open wheel for the rope on its roof */
function liftStation(b: Build): void {
  b.use('concrete', 0x8b8780).box(7.2, 1.1, 5.2, 0, -0.95, 0);
  for (const [x, z, yaw, w] of [[0, 2.5, 0, 3.5], [3.5, 0, Math.PI / 2, 2.5], [0, -2.5, Math.PI, 3.5], [-3.5, 0, -Math.PI / 2, 2.5]]) b.at(x, 0, z, yaw, () => {
    b.use('stone', 0x8f8a80).face([[-w, 0, 0.03], [w, 0, 0.03], [w, 1.1, 0.03], [-w, 1.1, 0.03]], [[0, 0], [w * 2, 0], [w * 2, 1.1], [0, 1.1]], [0.8, 0.8, 1, 1]); b.use('boards', 0x47667a).face([[-w, 1.1, 0], [w, 1.1, 0], [w, 3.15, 0], [-w, 3.15, 0]], [[0, 0], [0, w * 2], [2.05, w * 2], [2.05, 0]], [1, 1, 0.6, 0.6]);
    b.use('paint', 0xcfcabb); for (const e of [-1, 1]) b.box(0.16, 3.1, 0.05, e * (w - 0.07), 0.05, 0.03); b.box(w * 2, 0.1, 0.09, 0, 1.06, 0.03);
    if (w > 3) { b.use('plain', 0x16212a, 0.08).box(1.7, 1, 0.03, 1.4, 1.5, 0.01); b.use('paint', 0xcfcabb); for (const y of [1.42, 2.5]) b.box(1.9, 0.09, 0.08, 1.4, y, 0.03); for (const q of [-0.88, 0, 0.88]) b.box(0.08, 1, 0.07, 1.4 + q, 1.5, 0.03); b.use('paint', 0x5a3a2c).box(1, 2.05, 0.06, -1.6, 0.12, 0.02); b.use('paint', 0xcfcabb); for (const e of [-0.56, 0.56]) b.box(0.1, 2.2, 0.08, -1.6 + e, 0.1, 0.03); b.box(1.2, 0.1, 0.08, -1.6, 2.2, 0.03); }
  });
  b.use('sheet', 0x59636a).box(7.7, 0.12, 5.9, 0, 3.14, 0); b.use('paint', 0xcfcabb).box(7.76, 0.18, 5.96, 0, 3.0, 0);
  b.use('snow', SNOW).patch(14, 11, (u, v) => { const k = Math.min(1, Math.min(u, 1 - u) * 15 + 0.05) * Math.min(1, Math.min(v, 1 - v) * 12 + 0.05); return [(u - 0.5) * 7.76, 3.26 + (0.32 + 0.07 * Math.sin(u * 9 + v * 5)) * k, (0.5 - v) * 5.96]; });
  b.use('paint', 0x4f6675).turn([[0.3, 3.2], [0.26, 5.1]], 10); b.use('paint', 0xa8321f).at(0, 5.2, 0, 0, () => { b.turn([[2.35, -0.14], [2.62, -0.14], [2.62, -0.14], [2.52, 0], [2.62, 0.14], [2.62, 0.14], [2.35, 0.14], [2.35, 0.14], [2.35, -0.14]], 26); for (let k = 0; k < 6; k++) b.at(0, 0, 0, (k * Math.PI) / 3, () => { b.box(2.2, 0.12, 0.16, 1.25, -0.06, 0); }); b.turn([[0.35, -0.2], [0.35, 0.2], [0.35, 0.2], [0, 0.24]], 10); });
}

/** Soft puffs that drift up from a chimney. The clock runs in the shader. */
function smoke(x: number, y: number, z: number, geos: Geo[], mats: THREE.Material[]): THREE.Mesh {
  const g = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(1, 1);
  g.index = quad.index;
  g.setAttribute('position', quad.attributes.position);
  g.instanceCount = 14;
  const time = { value: 0 }, light = { value: UNLIT.value };
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uT: time, uLight: light },
    vertexShader: `uniform float uT; varying vec2 vP; varying float vA;
      void main() {
        float k = fract(uT * 0.09 + float(gl_InstanceID) / 14.0), n = float(gl_InstanceID);
        vec3 c = vec3(k * k * 5.0 + sin(n * 2.1 + k * 4.0) * 0.3 * k, k * 8.0, k * 2.0 + cos(n * 1.7) * 0.4 * k);
        vP = position.xy * 2.0; vA = smoothstep(0.0, 0.12, k) * (1.0 - k) * 0.85;
        vec4 q = modelViewMatrix * vec4(c, 1.0);
        q.xy += position.xy * (0.7 + k * 3.4);
        gl_Position = projectionMatrix * q;
      }`,
    fragmentShader: `uniform vec3 uLight; varying vec2 vP; varying float vA;
      void main() { float a = vA * smoothstep(1.0, 0.1, length(vP)); if (a < 0.01) discard; gl_FragColor = vec4(vec3(0.52, 0.55, 0.60) * uLight, a); }`
  });
  const s = new THREE.Mesh(g, m);
  s.position.set(x, y, z);
  s.name = 'ChimneySmoke';
  s.renderOrder = 8;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(2, 4, 1), 9);
  s.onBeforeRender = () => { time.value = (performance.now() / 1000) % 1000; };
  geos.push(g);
  mats.push(m);
  return s;
}

/** Start, finish and the camp between them */
function camp(t: GlacierTrail, group: THREE.Group, stand: Stand, solid: (x: number, z: number, h: number, r: number, hx?: number, hz?: number, yaw?: number) => void,
  top: Top, textures: THREE.Texture[], mats: THREE.Material[]): void {
  const list: Placed[] = [], gates: Placed[] = [];
  /** Block sawn from hard snow */
  const block = (b: Build, w: number, h: number, l: number, x: number, y: number, z: number, yaw: number, hex: number): unknown => b.use('snow', hex).tone(0.88 + b.rnd(x * 7 + y * 3 + z) * 0.14).box(w, h, l, x, y, z, { yaw, shade: [0.8, 1] }).use('snow', SNOW).box(w * 0.98, 0.07, l * 0.98, x, y + h, z, { yaw });
  const arch = (s: number, text: string, sub: string, color: string): void => {
    const p = t.pointAt(s), H = 5.2, W = t.widthAt(s) + 1.6, rx = -Math.cos(p.heading), rz = Math.sin(p.heading);
    for (const e of [-1, 1]) {
      const x = p.x + rx * W * e, z = p.z + rz * W * e, y = top(x, z);
      // Towers of blocks with a post inside
      gates.push(placed(make(e + 3, (b) => { for (let k = 0; k < 5; k++) block(b, 1.15 - k * 0.1, 0.56, 1.15 - k * 0.1, 0, -0.06 + k * 0.6, 0, k * 0.35, [0xa9c4d2, 0xc3d4de, 0x9fbccb][k % 3]); b.use('wood', 0x6d5138).turn([[0.15, 0], [0.13, H + 0.25]], 9, 0.05); b.use('snow', SNOW).turn([[0.14, H + 0.25], [0.07, H + 0.36], [0, H + 0.38]], 8); }), x, y, z, p.heading));
      solid(x, z, H, 0.55);
    }
    gates.push(placed(make(4, (b) => { b.use('wood', 0x7a5c40).rod([-W - 0.5, H + 0.1, 0], [W + 0.5, H + 0.1, 0], 0.13, 0.12, 9); b.use('snow', SNOW).patch(14, 3, (u, v) => [(u - 0.5) * (W * 2 + 0.8), H + 0.2 + [0, 0.09, 0.09, 0][Math.round(v * 3)] * (0.7 + 0.3 * Math.sin(u * 23)), [0.1, 0.06, -0.06, -0.1][Math.round(v * 3)]]); }), p.x, p.y, p.z, p.heading));
    stand(gates.splice(0), 'WinterGate');
    const c = document.createElement('canvas');
    c.width = 1024; c.height = 160;
    const g = c.getContext('2d')!;
    g.fillStyle = color; g.fillRect(0, 0, 1024, 160);
    for (let i = 0; i < 128; i++) { g.fillStyle = (i + (i >> 6)) & 1 ? '#111' : '#fff'; g.fillRect((i % 64) * 16, i < 64 ? 0 : 144, 16, 16); }
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '900 76px "Segoe UI", Arial, sans-serif'; g.fillText(text, 512, 66);
    g.font = '600 30px "Segoe UI", Arial, sans-serif'; g.fillText(sub, 512, 122);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    textures.push(tex);
    const m = weatherSurface(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }));
    mats.push(m);
    for (const e of [0, Math.PI]) {
      const b = new THREE.Mesh(new THREE.PlaneGeometry(W * 2 - 0.5, 1.02), m);
      b.position.set(p.x - Math.sin(p.heading + e) * 0.15, p.y + H - 0.55, p.z - Math.cos(p.heading + e) * 0.15);
      b.rotation.y = p.heading + e + Math.PI;
      group.add(b);
    }
  };
  arch(14, 'BAŞLANGIÇ', `BUZUL YAYLASI  •  ${(t.length / 1000).toFixed(1)} KM`, '#1d4f7c');
  arch(t.length - 12, 'FİNİŞ', 'KAR • BUZ • DONMUŞ GÖL', '#8c1d1a');

  const cx = 74, cz = 0, at = (a: number, r: number): [number, number] => [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
  // Round expedition tents with a snow wall on the windy side
  [[0.15, 0xd8641c], [0.95, 0x2d6ea8], [1.75, 0xd8641c], [-0.7, 0xc9a21c]].forEach(([a, hex]) => {
    const [x, z] = at(a, 16), y = top(x, z);
    list.push(placed(make(a * 10 + 20, (b) => domeTent(b, hex, { r: 1.95, h: 1.7, snow: true })), x, y, z, Math.atan2(cx - x, cz - z)));
    solid(x, z, 1.6, 1.8);
    for (let k = -3; k <= 3; k++) { const q = a + k * 0.055, [bx, bz] = at(q, 19.6); list.push(placed(make(k + 9, (b) => { block(b, 0.72, 0.5, 1.02, 0, -0.1, 0, 0, 0xc4d2dc); if (hash(k, 5) > 0.25) block(b, 0.62, 0.36 + hash(k, 5) * 0.2, 0.9, 0, 0.42, 0.1, 0.05, 0xb6c9d6); }), bx, top(bx, bz), bz, -q)); }
  });
  const fy = top(cx, cz);
  list.push(placed(make(7, (b) => campfire(b, [0.5, 1.8, 3.3, 4.7], true, 0x85807a, 3.4)), cx, fy, cz));
  solid(cx, cz, 0.6, 0.8);
  for (const a of [0.5, 1.8, 3.3, 4.7]) { const [x, z] = at(a, 3.4); solid(x, z, 0.5, 0.5); }
  const [lx, lz] = at(-1.9, 20), ly = top(lx, lz);
  list.push(placed(make(8, (b) => logPile(b, 4, 6, 5, true)), lx, ly, lz));
  solid(lx, lz, 2, 0, 1.8, 2.5, 0);
  // Snowman
  const [sx, sz] = at(2.35, 9), sy = top(sx, sz);
  list.push(placed(make(3, snowman), sx, sy, sz));
  solid(sx, sz, 2.2, 0.6);
  for (const [i, hex] of [0xc8261d, 0xf2f2ee, 0x1d4f7c].entries()) {
    const [x, z] = at(2.75 + i * 0.16, 19), y = top(x, z);
    list.push(placed(make(i + 40, (b) => flag(b, hex, 6.4, 1.7, 1.05)), x, y, z, 0.4 + i * 0.2));
    solid(x, z, 6, 0.08);
  }
  stand(list, 'WinterCamp');
}
