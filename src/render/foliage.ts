import * as THREE from 'three';
import { weatherSurface } from './atmosphere';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { FoliageTextures } from './groundLayers';
import type { NearUniforms } from './groundMaterial';
import { NG_CELL, NG_N } from '../world/nearGround';

function rng(seed: number): () => number {
  let s = seed;
  return () => {
    s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5;
    return ((s ^ (s >>> 13)) >>> 0) / 4294967296;
  };
}

export interface PineAssets {
  trunk: THREE.BufferGeometry;
  canopy: THREE.BufferGeometry;
  /** The same crown with a third of the triangles, for the middle distance */
  light?: THREE.BufferGeometry;
  far: THREE.BufferGeometry;
  trunkMat: THREE.MeshStandardMaterial;
  canopyMat: THREE.MeshStandardMaterial;
  farMat: THREE.MeshStandardMaterial;
}

const PINE_H = 12.5;
/** The far card: size in metres, and its picture: VIEWS sides of the tree next to each other, green below, snowed in above */
const FAR_W = 7.6, FAR_H = PINE_H * 1.06, VIEWS = 4;
/** Boughs in conifer.webp (scripts/bakeConifers.py): left, top, width, height. The snow that lies on them is half a picture further down. */
const CELL = { sprayA: [0, 0, 0.25, 0.5], sprayB: [0.25, 0, 0.25, 0.5], clump: [0.5, 0, 0.5, 0.5] } as const;

/** Collects the leaves of a tree. `tree` = light that gets there, share of snow, 1 for a bough that has an upper and a lower side. */
class Crown {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly uv: number[] = [];
  private readonly tree: number[] = [];
  private readonly idx: number[] = [];
  /** `wide`: radius of the crown at a height, for the shade inside of it */
  constructor(private readonly wide: (y: number) => number, private readonly mid: (y: number) => number) {}

  add(p: THREE.Vector3, u: number, v: number, up: number, snow: number, roof: number, shade = 1): number {
    const x = p.x - this.mid(p.y), out = Math.min(1, Math.hypot(x, p.z) / this.wide(p.y)), n = new THREE.Vector3(x, 0, p.z);
    n.normalize().multiplyScalar(0.35 + 0.65 * out).setY(up).normalize();
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    this.uv.push(u, v);
    this.tree.push((0.42 + 0.58 * out) * shade, snow, roof);
    return this.pos.length / 3 - 1;
  }

  /** The front of the triangles is the side from which a, b, c, d run anticlockwise */
  quad(a: number, b: number, c: number, d: number): void { this.idx.push(a, b, c, a, c, d); }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('tree', new THREE.Float32BufferAttribute(this.tree, 3));
    g.setIndex(this.idx);
    return g;
  }
}

const UP = new THREE.Vector3(0, 1, 0);

/** Mountain spruce: boughs like narrow roofs that sag under their weight, with a fringe of twigs hanging from them */
function spruceCrown(light: boolean): THREE.BufferGeometry {
  const r = rng(91), from = 2.05, top = PINE_H * 0.975, reach = (t: number): number => 2.5 * (1 - t) ** 0.85 + 0.28;
  const crown = new Crown((y) => reach(THREE.MathUtils.clamp((y - from + 0.3) / (top - from), 0, 1)), () => 0);
  const dir = new THREE.Vector3(), side = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Vector3(), COUNT = 70;
  for (let i = 0; i < COUNT; i++) {
    // Boughs get shorter towards the top, so they also sit closer together there
    const t = 1 - (1 - i / COUNT) ** 0.80, y = from + (top - 0.5 - from) * t, L = reach(t) * (0.80 + r() * 0.36), yaw = i * 2.399 + (r() - 0.5) * 0.7;
    const cell = r() < 0.5 ? CELL.sprayA : CELL.sprayB, flip = r() < 0.5 ? -1 : 1, wide = L * 0.30 + 0.10, tone = 0.86 + r() * 0.24;
    // Old boughs hang, young ones still reach for the light; the tips turn up again
    const rise = -0.10 + 0.52 * t + (r() - 0.5) * 0.16, sag = 0.52 - 0.14 * t, ROWS = light ? 1 : t < 0.62 ? 3 : 2;
    dir.set(Math.sin(yaw), 0, Math.cos(yaw));
    side.set(dir.z, 0, -dir.x);
    const line = (f: number): THREE.Vector3 => p.copy(dir).multiplyScalar(0.05 + L * f).setY(y + L * (rise * f - sag * f * f + 0.24 * f ** 3));
    const rows: number[][] = [], hang: number[][] = [], swing = (r() - 0.5) * 0.5;
    for (let k = 0; k <= ROWS; k++) {
      const f = k / ROWS, v = cell[1] + cell[3] * (0.90 - 0.885 * f), at = line(f), roll = 0.62 - 0.12 * f;
      rows.push([-1, 0, 1].map((h) => crown.add(q.copy(at).addScaledVector(side, h * wide * 0.86).addScaledVector(UP, -Math.abs(h) * wide * roll), cell[0] + cell[2] * (0.5 + 0.485 * h * flip), v, 1.0, (0.84 + 0.26 * f + 0.25 * t) * (1 - 0.24 * Math.abs(h)), 1 - 0.55 * t * t, tone)));
      if (light ? i & 1 : t < 0.8 && f < 0.9) hang.push([0, 1].map((h) => crown.add(q.copy(at).addScaledVector(side, h * wide * swing).addScaledVector(UP, -h * wide * 0.95), cell[0] + cell[2] * (0.5 - 0.485 * h * flip), v, 0.35, (0.30 + 0.38 * t) * (1 - 0.75 * h), 0, tone * (0.86 - 0.30 * h))));
    }
    for (let k = 0; k < ROWS; k++) for (const h of [0, 1]) crown.quad(rows[k][h], rows[k + 1][h], rows[k + 1][h + 1], rows[k][h + 1]);
    for (let k = 1; k < hang.length; k++) crown.quad(hang[k - 1][0], hang[k - 1][1], hang[k][1], hang[k][0]);
  }
  // Dark twigs close to the stem hide it and give the crown its depth
  for (let i = 0; i < 26; i++) {
    const y = from + 0.35 + 9.9 * (1 - (1 - i / 26) ** 1.35) + r() * 0.15, a = i * 2.399 + 1, w = 0.60 - i * 0.013, h = 1.35 - i * 0.027, c = i & 1 ? CELL.sprayA : CELL.sprayB;
    dir.set(Math.sin(a), 0, Math.cos(a));
    side.set(dir.z, 0, -dir.x);
    const e = [[-1, 0], [1, 0], [1, 1], [-1, 1]].map(([u, f]) => crown.add(q.copy(dir).multiplyScalar(0.28 + 0.26 * f - i * 0.007).addScaledVector(side, u * w).setY(y - f * h + 0.35), c[0] + c[2] * (0.5 + 0.485 * u), c[1] + c[3] * (0.90 - 0.66 * f), 0.5, 0.16 + i * 0.012, 0, 1.15));
    if (!light || i % 3) crown.quad(e[0], e[1], e[2], e[3]);
  }
  // The leader at the very top
  for (let i = 0; i < 3; i++) {
    const a = i * 1.047, x = Math.sin(a) * 0.36, z = Math.cos(a) * 0.36, c = CELL.sprayA, v0 = c[3] * 0.62;
    const e = [[-1, 0], [1, 0], [1, 1], [-1, 1]].map(([h, f]) => crown.add(q.set(x * h, top - 1.05 + f * 1.45, z * h), c[0] + c[2] * (0.5 + 0.485 * h), v0 * (1 - f) + 0.01, 0.8, 0.75, 0));
    crown.quad(e[0], e[1], e[2], e[3]);
  }
  return crown.build();
}

/** Red pine: bare below, a few strong limbs, and on each some separate cushions of long needles */
function pineCrown(bend: (y: number) => number, limbs: THREE.BufferGeometry[], light: boolean): THREE.BufferGeometry {
  const r = rng(37), from = PINE_H * 0.40, reach = (t: number): number => 0.7 + 2.5 * Math.sin(Math.PI * (0.24 + 0.70 * t)) ** 0.9;
  const crown = new Crown((y) => reach(THREE.MathUtils.clamp((y - from) / (PINE_H - from), 0, 1)) + 0.3, bend), COUNT = 23;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3(), turn = new THREE.Quaternion(), q = new THREE.Vector3(), cell = CELL.clump;
  const cushion = (at: THREE.Vector3, size: number, yaw: number): void => {
    for (let k = 0; k < 3; k++) {
      // Three leaning pictures: from every side at least one of them is seen well
      turn.setFromEuler(new THREE.Euler(0.84 + (r() - 0.5) * 0.4, yaw + k * 2.094 + (r() - 0.5) * 0.5, 0, 'YXZ'));
      const flip = r() < 0.5 ? -1 : 1, tone = 0.86 + r() * 0.26;
      const e = [[-1, 0], [1, 0], [1, 1], [-1, 1]].map(([h, f]) => {
        q.set((h * size) / 2, (f - 0.42) * size, 0).applyQuaternion(turn).add(at);
        const lift = (q.y - at.y) / size;
        return crown.add(q, cell[0] + cell[2] * (0.5 + 0.49 * h * flip), cell[1] + cell[3] * (0.985 - 0.97 * f), 0.75 + lift, 0.9, 1, tone * (0.92 + 0.35 * lift));
      });
      if (!light || k) crown.quad(e[1], e[0], e[3], e[2]);
    }
  };
  for (let i = 0; i < COUNT; i++) {
    const t = i / (COUNT - 1), y = from + (PINE_H * 0.90 - from) * t, L = reach(t) * (0.72 + r() * 0.42), yaw = i * 2.399 + (r() - 0.5) * 0.6, rise = 0.10 + 0.55 * t + r() * 0.2;
    a.set(bend(y), y, 0);
    b.set(Math.sin(yaw), rise, Math.cos(yaw)).multiplyScalar(L).add(a);
    d.copy(b).sub(a);
    const len = d.length(), g = new THREE.CylinderGeometry(0.018, 0.075 - 0.035 * t, len, 4, 1, true).translate(0, len / 2, 0);
    g.applyQuaternion(turn.setFromUnitVectors(UP, d.normalize())).translate(a.x, a.y, a.z);
    limbs.push(g);
    const size = 2.05 - 0.40 * t;
    cushion(c.copy(b).addScaledVector(UP, 0.12), size, yaw);
    if (L > 1.5) for (const s of [-1, 1]) cushion(c.copy(a).lerp(b, 0.62 + r() * 0.12).add(q.set(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(s * L * (0.26 + r() * 0.10))).addScaledVector(UP, 0.05 + r() * 0.25), size * (0.82 + r() * 0.2), yaw + s);
  }
  cushion(c.set(bend(PINE_H), PINE_H * 0.955, 0), 1.6, 0.4);
  return crown.build();
}

/** `slim` = mountain spruce, otherwise open red pine on a slightly bent trunk */
function buildPine(slim: boolean): { trunk: THREE.BufferGeometry; canopy: THREE.BufferGeometry; light: THREE.BufferGeometry } {
  const bend = (y: number) => (slim ? 0 : Math.sin(y * 0.23) * 0.38);
  const stem = new THREE.CylinderGeometry(0.03, 0.27, PINE_H * 0.95, 7, 7, true);
  stem.translate(0, PINE_H * 0.475, 0);
  const tp = stem.attributes.position, tuv = stem.attributes.uv;
  for (let i = 0; i < tp.count; i++) {
    const y = tp.getY(i);
    const flare = y < 0.1 ? 1.35 : 1;
    // Inside of the crown the stem of a spruce thins quickly and is overgrown
    const thin = slim ? flare * (1 - 0.5 * THREE.MathUtils.smoothstep(y, 2, 7)) : flare;
    tp.setXYZ(i, tp.getX(i) * thin + bend(y), y, tp.getZ(i) * thin);
    tuv.setXY(i, tuv.getX(i) * 2, tuv.getY(i) * 7);
  }
  stem.computeVertexNormals();
  // Little light reaches the stem inside of the crown
  const inside = (g: THREE.BufferGeometry, from: number, [red, green, blue]: number[]): void => {
    const p = g.attributes.position, c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { const k = THREE.MathUtils.smoothstep(p.getY(i), from - 0.9, from + 0.9); c.set([1 + (red - 1) * k, 1 + (green - 1) * k, 1 + (blue - 1) * k], i * 3); }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  };
  inside(stem, slim ? 2.2 : 6, slim ? [0.24, 0.44, 0.26] : [0.7, 0.7, 0.7]);
  if (slim) return { trunk: stem, canopy: spruceCrown(false), light: spruceCrown(true) };
  const limbs = [stem], canopy = pineCrown(bend, limbs, false);
  for (const g of limbs.slice(1)) inside(g, -9, [0.7, 0.7, 0.7]);
  return { trunk: mergeGeometries(limbs, false)!, canopy, light: pineCrown(bend, [], true) };
}

/**
 * Colour of a bough, the same for the tree and for its far picture. In: `vTree` (see Crown), `load` 0..1 of snow, `eye` to the
 * camera, `flank` the face that is drawn. Out: `leaf`, and `white` where snow lies. A card seen from its edge fades out.
 */
const BOUGH = (map: string, snow: string) => /* glsl */ `
  vec4 leaf = texture2D(${map}, vMapUv);
  float below = gl_FrontFacing ? 0.0 : vTree.z, white = 0.0;
  leaf.rgb *= vTree.x * (1.0 - 0.55 * below);
  #if ${snow}
  {
    vec4 lies = texture2D(${map}, vMapUv + vec2(0.0, 0.5));
    float least = 1.04 - 0.90 * load * vTree.y * (1.0 - below);
    white = smoothstep(least, least + 0.20, lies.a);
    leaf = mix(leaf, vec4(lies.rgb * (0.58 + 0.42 * vTree.x), 1.0), white);
  }
  #endif
  leaf.a *= smoothstep(0.05, 0.24, abs(dot(flank, eye)));`;

/** Photographs the real tree from several sides, with and without snow, so the distant picture matches the near one. */
function bakeImpostor(renderer: THREE.WebGLRenderer, trunk: THREE.BufferGeometry, canopy: THREE.BufferGeometry, tex: FoliageTextures): THREE.Texture {
  const W = 256, H = 512, rt = new THREE.WebGLRenderTarget(W * VIEWS, H * 2, {
    generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, colorSpace: THREE.SRGBColorSpace, samples: 4
  });
  rt.texture.anisotropy = 2;
  const scene = new THREE.Scene(), tree = new THREE.Group(), load = { value: 0 };
  const bark = new THREE.MeshBasicMaterial({ map: tex.bark, color: 0xb0b0b0, vertexColors: true, toneMapped: false });
  const leaf = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex.conifer }, uLoad: load }, side: THREE.DoubleSide,
    vertexShader: `attribute vec3 tree; varying vec3 vTree; varying vec2 vMapUv; varying vec3 vAt; varying float vLoad; uniform float uLoad;
      void main() { vTree = tree; vMapUv = uv; vLoad = uLoad * (0.86 + 0.22 * smoothstep(1.0, 11.0, position.y)); vec4 p = modelViewMatrix * vec4(position, 1.0); vAt = p.xyz; gl_Position = projectionMatrix * p; }`,
    fragmentShader: `uniform sampler2D map; varying vec3 vTree; varying vec2 vMapUv; varying vec3 vAt; varying float vLoad;
      void main() { vec3 eye = vec3(0.0, 0.0, 1.0), flank = normalize(cross(dFdx(vAt), dFdy(vAt))); float load = vLoad;
      ${BOUGH('map', '1')}
      if (leaf.a < 0.36) discard;
      gl_FragColor = vec4(leaf.rgb, 1.0); }`
  });
  tree.add(new THREE.Mesh(trunk, bark), new THREE.Mesh(canopy, leaf));
  scene.add(tree);
  const cam = new THREE.OrthographicCamera(-FAR_W / 2, FAR_W / 2, FAR_H, 0, 0.1, 40);
  cam.position.set(0, 0, 20);
  const old = renderer.getRenderTarget(), alpha = renderer.getClearAlpha(), color = renderer.getClearColor(new THREE.Color()), auto = renderer.autoClear;
  renderer.autoClear = false;
  rt.scissorTest = true;
  for (let i = 0; i < VIEWS * 2; i++) {
    const snow = i >= VIEWS;
    tree.rotation.y = (i % VIEWS) * 1.9;
    load.value = snow ? 1 : 0;
    rt.viewport.set((i % VIEWS) * W, snow ? H : 0, W, H);
    rt.scissor.copy(rt.viewport);
    renderer.setRenderTarget(rt);
    // A background in the colour of the tree keeps the mip chain from fringing dark.
    renderer.setClearColor(snow ? 0xb4bcc8 : 0x2c3a20, 0);
    renderer.clear();
    renderer.render(scene, cam);
  }
  renderer.autoClear = auto;
  renderer.setRenderTarget(old);
  renderer.setClearColor(color, alpha);
  bark.dispose();
  leaf.dispose();
  return rt.texture;
}

/** The truck as seen by the player: x, y, z and 1 while the camera is outside of it */
export const viewTarget = { value: new THREE.Vector4(0, -1e5, 0, 0) };
/** A tree that stays whole although it is in the way, because somebody has just driven into it: x, z, radius around its foot */
export const keptTree = { value: new THREE.Vector3(0, 0, 0) };

/** Branches and trunks between the camera and the truck dissolve, so nothing hides it. They still cast their shadow. */
export function seeThrough<T extends THREE.Material>(mat: T): T {
  const base = mat.onBeforeCompile, key = mat.customProgramCacheKey === THREE.Material.prototype.customProgramCacheKey ? 'plain' : mat.customProgramCacheKey();
  mat.onBeforeCompile = (s, r) => {
    base.call(mat, s, r);
    s.uniforms.uViewTarget = viewTarget;
    s.uniforms.uKeptTree = keptTree;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSeeP; varying float vKept; uniform vec3 uKeptTree;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
        vSeeP = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        vKept = step(distance((modelMatrix * instanceMatrix[3]).xz, uKeptTree.xy), uKeptTree.z);
        #else
        vSeeP = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vKept = step(distance(vSeeP.xz, uKeptTree.xy), uKeptTree.z * 3.0);
        #endif`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSeeP; varying float vKept; uniform vec4 uViewTarget;')
      .replace('#include <map_fragment>', `{
          vec3 toP = vSeeP - cameraPosition, toT = uViewTarget.xyz - cameraPosition;
          float seen = smoothstep(0.9, 1.5, length(toP));
          float along = dot(toP, toT) / dot(toT, toT);
          if (uViewTarget.w > 0.5 && vKept < 0.5 && along > 0.0 && along < 1.0) {
            float wide = mix(1.3, 2.7, along);
            seen = min(seen, max(smoothstep(wide * 0.7, wide, length(toP - toT * along)), smoothstep(0.85, 1.0, along)));
          }
          if (seen < 1.0 && seen <= fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;
        }
        #include <map_fragment>`);
  };
  mat.customProgramCacheKey = () => `see-${key}`;
  return mat;
}

export function createPineAssets(renderer: THREE.WebGLRenderer, tex: FoliageTextures, slim = false, snowLine: number | string = 0): PineAssets {
  const { trunk, canopy, light } = buildPine(slim), far = new THREE.PlaneGeometry(FAR_W, FAR_H).translate(0, FAR_H / 2, 0);
  // The shadow pass draws the card as it stands, with the first of the pictures
  const fuv = far.attributes.uv;
  for (let i = 0; i < fuv.count; i++) fuv.setXY(i, fuv.getX(i) / VIEWS, fuv.getY(i) * 0.5);
  const leafy = { side: THREE.DoubleSide, alphaToCoverage: true, roughness: 1, metalness: 0, envMapIntensity: 0.55 };
  const pine = {
    trunk,
    canopy,
    light,
    far,
    trunkMat: weatherSurface(new THREE.MeshStandardMaterial({ map: tex.bark, vertexColors: true, roughness: 1, envMapIntensity: 0.6 })),
    canopyMat: coniferLeaves(new THREE.MeshStandardMaterial({ map: tex.conifer, alphaTest: 0.36, ...leafy }), snowLine, false),
    farMat: coniferLeaves(new THREE.MeshStandardMaterial({ map: bakeImpostor(renderer, trunk, canopy, tex), alphaTest: 0.36, ...leafy }), snowLine, true)
  };
  seeThrough(pine.trunkMat);
  seeThrough(pine.canopyMat);
  return pine;
}

/**
 * Needles of a tree, near or as a far picture that turns towards the camera. Every tree gets its own shade of green and is
 * a little slimmer or wider, and needles between the eye and the sun let some of it through. Above the snow line trees
 * carry snow all year round; the snow of the weather joins it.
 */
function coniferLeaves(mat: THREE.MeshStandardMaterial, where: number | string, far: boolean): THREE.MeshStandardMaterial {
  // On a map with several lands the line depends on the place: GLSL with `q`, metres above the line then count
  const line = typeof where === 'number' ? where : 0, above = typeof where === 'number' ? '' : ` - (${where})`, snow = where ? '1' : 'defined( WX_ON )';
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        ${far ? '' : 'attribute vec3 tree; varying vec3 vTree;'} varying vec4 vTint; uniform vec4 uWx;`)
      .replace('#include <beginnormal_vertex>', `
        vec2 th = vec2(0.5);
        #ifdef USE_INSTANCING
        th = fract(sin(vec2(dot(instanceMatrix[3].xz, vec2(12.99, 78.23)), dot(instanceMatrix[3].xz, vec2(39.35, 11.14)))) * 4375.85);
        #endif
        float build = 0.90 + 0.22 * fract(th.x * 7.0 + th.y * 3.0);
        ${far ? `vec3 objectNormal = vec3(position.x * 0.20, 0.72, 0.42), stand = position;
        stand.x *= build;
        #ifdef USE_INSTANCING
        {
          vec2 to = normalize(cameraPosition.xz - instanceMatrix[3].xz), ax = normalize(instanceMatrix[0].xz), az = normalize(instanceMatrix[2].xz), across = vec2(to.y, -to.x);
          stand.xz = vec2(dot(ax, across), dot(az, across)) * stand.x;
          vec2 n = across * objectNormal.x + to * objectNormal.z;
          objectNormal = vec3(dot(ax, n), objectNormal.y, dot(az, n));
        }
        #endif
        objectNormal = normalize(objectNormal);` : '#include <beginnormal_vertex>'}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${far ? `transformed = stand;
        vMapUv = vec2((floor(th.y * ${VIEWS}.0) + 0.5 + position.x * (th.x > 0.5 ? 1.0 : -1.0) * ${(1 / FAR_W).toFixed(5)}) * ${(1 / VIEWS).toFixed(4)}, vMapUv.y);` : 'vTree = tree; transformed.xz *= build;'}
        vTint = vec4(mix(vec3(0.82, 0.92, 0.96), vec3(1.18, 1.06, 0.86), th.x) * (0.82 + 0.36 * th.y) * (0.78 + 0.22 * smoothstep(0.5, 9.0, position.y)), 0.0);
        #ifdef USE_INSTANCING
        {
          vec2 q = instanceMatrix[3].xz;
          float y = instanceMatrix[3].y;
          vTint.w = max(${where ? `smoothstep(${(line - 30).toFixed(1)}, ${(line + 70).toFixed(1)}, y${above})` : '0.0'}, uWx.z * smoothstep(-60.0, 60.0, y - uWx.w));
          vTint.w *= (0.88 + 0.16 * fract(th.x * 5.0 + th.y))${far ? '' : ' * (0.86 + 0.22 * smoothstep(1.0, 11.0, position.y))'};
        }
        #endif`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${far ? '' : 'varying vec3 vTree;'} varying vec4 vTint;`)
      .replace('#include <map_fragment>', far ? `
        vec4 leaf = texture2D(map, vMapUv);
        float below = 0.0, white = 0.0;
        #if ${snow}
        {
          vec4 lies = texture2D(map, vMapUv + vec2(0.0, 0.5));
          white = min(1.0, vTint.w);
          // Green shines through where the snow is thin; it must not count as snow in the light
          leaf = mix(leaf, lies, white);
          white *= smoothstep(0.02, 0.25, lies.b);
        }
        #endif
        // Smaller copies of the picture lose thin twigs, so they are made denser
        { vec2 px = fwidth(vMapUv) * vec2(${(256 * VIEWS).toFixed(1)}, 1024.0); leaf.a *= 1.0 + 0.30 * max(0.0, log2(max(px.x, px.y))); }
        // The boughs of the near tree shade each other, a flat card has to be told
        diffuseColor.rgb *= leaf.rgb * mix(vTint.rgb, vec3(1.0), white) * mix(0.80, 0.52 + 0.55 * leaf.g, min(1.0, vTint.w));
        diffuseColor.a = leaf.a;` : `
        vec3 eye = normalize(vViewPosition), flank = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
        float load = vTint.w;
        ${BOUGH('map', snow)}
        diffuseColor.rgb *= leaf.rgb * mix(vTint.rgb, vec3(1.0), white);
        diffuseColor.a = leaf.a;`)
      // Double-sided cards normally flip their normal on the back face, which would undo the crown shading
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${THROUGH.replace('vec3(1.15, 1.05, 0.45)', 'vec3(1.15, 1.05, 0.45) * (1.0 - white) * (1.0 - 0.7 * below)')}`);
  };
  mat.customProgramCacheKey = () => `conifer-${far}-${where}`;
  return weatherSurface(mat, 'conifer');
}

/** Sunlight through thin leaves. `directLight` still holds the sun, which three.js adds last, with its shadow. */
export const THROUGH = /* glsl */ `
  #if NUM_DIR_LIGHTS > 0
  {
    float turned = saturate(0.5 - 0.5 * dot(geometryNormal, directLight.direction)), against = saturate(-dot(geometryViewDir, directLight.direction));
    reflectedLight.directDiffuse += directLight.color * material.diffuseColor * vec3(1.15, 1.05, 0.45) * RECIPROCAL_PI * turned * (0.25 + 0.9 * against * against);
  }
  #endif`;

/**
 * Grass that lives entirely on the GPU: every tuft owns a fixed slot in the toroidal near-ground grid, reads its
 * height, density and trampling from the same textures as the terrain, and wraps around as the player moves.
 * `far` makes the thinner outer field on the mid ring, which takes over where the inner one fades out.
 */
export function createGrassField(tex: FoliageTextures, near: Pick<NearUniforms, 'uNO' | 'uNH' | 'uNA' | 'uNB' | 'uNX'>, count: number, far?: { cell: number; size: number; n: number }): THREE.Mesh {
  const parts = [0, 1].map((k) => {
    const g = new THREE.PlaneGeometry(0.72, 0.36);
    g.translate(0, 0.18, 0);
    g.rotateY((k * Math.PI) / 2);
    return g;
  });
  const base = mergeGeometries(parts, false)!;
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = base.index;
  geo.setAttribute('position', base.attributes.position);
  geo.setAttribute('normal', base.attributes.normal);
  geo.setAttribute('uv', base.attributes.uv);
  const r = rng(5), slot = new Float32Array(count * 4);
  const size = far?.size ?? NG_N * NG_CELL, CELL = far?.cell ?? NG_CELL;
  // Centre of the field from the grid's origin; slots repeat every `size` metres across the textures
  const N = far?.n ?? NG_N, inset = (N * CELL - size) / 2, R = size / 2;
  for (let i = 0; i < count; i++) slot.set([r() * size, r() * size, r(), r()], i * 4);
  geo.setAttribute('aSlot', new THREE.InstancedBufferAttribute(slot, 4));
  geo.instanceCount = count;

  const mat = new THREE.MeshStandardMaterial({ map: tex.grassCard, alphaTest: 0.36, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 1, metalness: 0, envMapIntensity: 0.7 });
  const time = { value: 0 };
  mat.userData.time = time;
  weatherSurface(mat, 'leaf');
  mat.customProgramCacheKey = () => (far ? 'grass-field-far' : 'grass-field');
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, near, { uTime: time });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aSlot; varying vec3 vTint;
        uniform highp sampler2D uNH; uniform sampler2D uNA; uniform sampler2D uNB; uniform sampler2D uNX;
        uniform vec2 uNO; uniform float uTime;`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
      .replace('#include <begin_vertex>', `
        const float SZ = ${size.toFixed(1)};
        vec2 org = mod(uNO, ${N}.0) * ${CELL} + ${inset.toFixed(1)};
        vec2 fld = mod(aSlot.xy - mod(org, SZ), SZ);          // position inside the field
        vec2 rel = fld + ${inset.toFixed(1)};                 // and from the grid's corner
        vec2 cell = mod(mod(uNO, ${N}.0) + rel / ${CELL}, ${N}.0);
        ivec2 t0 = ivec2(cell) & ${N - 1};
        vec3 transformed = vec3(0.0);
        vTint = vec3(0.0);
        float ctr = length(fld - SZ * 0.5);
        float near = ${far ? `(1.0 - smoothstep(${(R * 0.62).toFixed(1)}, ${(R - 2).toFixed(1)}, ctr)) * smoothstep(14.0, 20.0, ctr) * 1.3` : '1.0 - smoothstep(15.0, 22.0, ctr)'};
        vec3 root = vec3(rel.x, texelFetch(uNH, t0, 0).r, rel.y);
        vec4 rc = projectionMatrix * modelViewMatrix * vec4(root, 1.0);
        // Bare ground, too far or off screen: collapse the tuft before doing any real work.
        if (near > 0.0 && rc.z > -1.0 && abs(rc.x) < rc.w * 1.1 + 1.0) {
          vec4 wA = texelFetch(uNA, t0, 0), wB = texelFetch(uNB, t0, 0), x = texelFetch(uNX, t0, 0);
          float density = wA.z * 1.25 + wB.w * 0.42 + wA.y * 0.10 - wA.x * 4.0 - wB.y * 0.35;
          float grow = smoothstep(aSlot.z, aSlot.z + 0.18, density) * near;
          if (grow > 0.02) {
            vec2 fr = fract(cell);
            float hA = mix(root.y, texelFetch(uNH, (t0 + ivec2(1, 0)) & ${N - 1}, 0).r, fr.x);
            float hB = mix(texelFetch(uNH, (t0 + ivec2(0, 1)) & ${N - 1}, 0).r, texelFetch(uNH, (t0 + ivec2(1, 1)) & ${N - 1}, 0).r, fr.x);
            float s = grow * (0.55 + 0.85 * aSlot.w) * (1.0 - x.a * 0.8);
            float ang = aSlot.w * 43.0, ca = cos(ang), sa = sin(ang);
            transformed = vec3(ca * position.x - sa * position.z, position.y, sa * position.x + ca * position.z) * vec3(s, s * (1.0 - x.a * 0.5), s);
            transformed.xz += position.y * position.y * s * 0.28 * vec2(sin(uTime * 1.7 + rel.x * 0.6 + aSlot.w * 6.0), cos(uTime * 1.3 + rel.y * 0.5));
            transformed += vec3(rel.x, mix(hA, hB, fr.y) - 0.03, rel.y);
            vTint = mix(vec3(0.50, 0.60, 0.42), vec3(0.86, 0.76, 0.50), smoothstep(0.25, 0.8, fract(aSlot.z * 7.3 + aSlot.w) * 0.6 + wB.w * 0.5));
            vTint *= 0.55 + 0.45 * smoothstep(0.0, 0.22, position.y);
          }
        }`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTint;')
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= vTint;');
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.name = 'GrassField';
  return mesh;
}
