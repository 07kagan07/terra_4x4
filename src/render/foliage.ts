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
  far: THREE.BufferGeometry;
  trunkMat: THREE.MeshStandardMaterial;
  canopyMat: THREE.MeshStandardMaterial;
  farMat: THREE.MeshStandardMaterial;
}

const PINE_H = 12.5;
const FAR_W = 9;

/** Crossed bough cards grown along a slightly bent trunk. `slim` = mountain spruce, otherwise open red pine. */
function buildPine(slim: boolean): { trunk: THREE.BufferGeometry; canopy: THREE.BufferGeometry } {
  const r = rng(slim ? 91 : 37);
  const bend = (y: number) => (slim ? 0 : Math.sin(y * 0.23) * 0.38);
  const trunk = new THREE.CylinderGeometry(0.07, 0.27, PINE_H * 0.95, 7, 6, true);
  trunk.translate(0, PINE_H * 0.475, 0);
  const tp = trunk.attributes.position, tuv = trunk.attributes.uv;
  for (let i = 0; i < tp.count; i++) {
    const y = tp.getY(i);
    const flare = y < 0.1 ? 1.35 : 1;
    tp.setXYZ(i, tp.getX(i) * flare + bend(y), y, tp.getZ(i) * flare);
    tuv.setXY(i, tuv.getX(i) * 2, tuv.getY(i) * 7);
  }
  trunk.computeVertexNormals();

  const cards: THREE.BufferGeometry[] = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const from = slim ? 0.14 : 0.42;
  const count = slim ? 30 : 24;
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const y = PINE_H * (from + (0.95 - from) * t);
    const len = slim ? 3.1 * (1 - t) + 0.9 : 1.7 + 2.3 * Math.sin(Math.PI * (0.22 + t * 0.7)) * (0.8 + r() * 0.35);
    const yaw = i * 2.399 + r() * 0.5;
    const tilt = slim ? 1.45 - t * 0.9 : 1.2 - t * 0.85 + (r() - 0.5) * 0.3;
    for (let k = 0; k < 2; k++) {
      const c = new THREE.PlaneGeometry(len * (k ? 0.8 : 1), len, 1, 1);
      c.translate(0, len * 0.46, 0);
      c.rotateY(k * Math.PI * 0.5 + r() * 0.4);
      q.setFromEuler(new THREE.Euler(tilt, yaw, 0, 'YXZ'));
      c.applyMatrix4(m.compose(pos.set(bend(y), y, 0), q, one));
      cards.push(c);
    }
  }
  const canopy = mergeGeometries(cards, false)!;
  // Normals radiate from the crown centre: soft, volumetric light instead of flickering cards.
  const p = canopy.attributes.position, n = canopy.attributes.normal;
  const col = new Float32Array(p.count * 3);
  const cy = PINE_H * (slim ? 0.35 : 0.62), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i), Math.max(0.5, (p.getY(i) - cy) * 0.5 + 1.4), p.getZ(i));
    const inner = Math.min(1, Math.hypot(v.x, v.z) / 2.4);
    v.normalize();
    n.setXYZ(i, v.x, v.y, v.z);
    const ao = 0.62 + 0.38 * Math.max(inner, (p.getY(i) / PINE_H) ** 2);
    col.fill(ao, i * 3, i * 3 + 3);
  }
  canopy.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return { trunk, canopy };
}

/** Photographs the real tree model into a card so the distant LOD matches the near one. */
function bakeImpostor(renderer: THREE.WebGLRenderer, trunk: THREE.BufferGeometry, canopy: THREE.BufferGeometry, tex: FoliageTextures): THREE.Texture {
  const rt = new THREE.WebGLRenderTarget(256, 512, {
    generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, colorSpace: THREE.SRGBColorSpace, samples: 4
  });
  const scene = new THREE.Scene();
  const bark = new THREE.MeshBasicMaterial({ map: tex.bark, toneMapped: false });
  const leaf = new THREE.MeshBasicMaterial({ map: tex.pineBranch, vertexColors: true, alphaTest: 0.3, side: THREE.DoubleSide, toneMapped: false });
  scene.add(new THREE.Mesh(trunk, bark), new THREE.Mesh(canopy, leaf));
  const cam = new THREE.OrthographicCamera(-FAR_W / 2, FAR_W / 2, PINE_H * 1.08, 0, 0.1, 40);
  cam.position.set(0, 0, 20);
  const old = renderer.getRenderTarget(), alpha = renderer.getClearAlpha(), color = renderer.getClearColor(new THREE.Color());
  renderer.setRenderTarget(rt);
  // Foliage-coloured background keeps the mip chain from fringing dark.
  renderer.setClearColor(0x3a4a22, 0);
  renderer.clear();
  renderer.render(scene, cam);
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
  const { trunk, canopy } = buildPine(slim);
  const cards = [0, 1].map((k) => {
    const g = new THREE.PlaneGeometry(FAR_W, PINE_H * 1.08);
    g.translate(0, PINE_H * 0.54, 0);
    g.rotateY((k * Math.PI) / 2);
    const p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3(p.getX(i) * 0.35, p.getY(i) > 6 ? 1 : 0.35, p.getZ(i) * 0.35).normalize();
      n.setXYZ(i, v.x, v.y, v.z);
    }
    return g;
  });
  const leafy = { side: THREE.DoubleSide, alphaToCoverage: true, roughness: 1, metalness: 0, envMapIntensity: 0.55 };
  const pine = {
    trunk,
    canopy,
    far: mergeGeometries(cards, false)!,
    trunkMat: weatherSurface(new THREE.MeshStandardMaterial({ map: tex.bark, roughness: 1, envMapIntensity: 0.6 })),
    canopyMat: smoothFoliageNormals(new THREE.MeshStandardMaterial({ map: tex.pineBranch, vertexColors: true, alphaTest: 0.36, ...leafy })),
    farMat: smoothFoliageNormals(new THREE.MeshStandardMaterial({ map: bakeImpostor(renderer, trunk, canopy, tex), alphaTest: 0.33, ...leafy }))
  };
  if (snowLine) for (const m of [pine.canopyMat, pine.farMat]) snowyFoliage(m, snowLine);
  seeThrough(pine.trunkMat);
  seeThrough(pine.canopyMat);
  return pine;
}

/** Trees above the snow line carry snow all year round. */
function snowyFoliage(mat: THREE.MeshStandardMaterial, where: number | string): void {
  // On a map with several lands the line depends on the place: GLSL with `q`, metres above the line then count
  const line = typeof where === 'number' ? where : 0, above = typeof where === 'number' ? '' : ` - (${where})`;
  const base = mat.onBeforeCompile;
  mat.onBeforeCompile = (s, r) => {
    base.call(mat, s, r);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vSnowP;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vSnowP = vec4(transformed, 0.0);
        #ifdef USE_INSTANCING
        { vec2 q = instanceMatrix[3].xz; vSnowP = vec4((instanceMatrix * vec4(transformed, 1.0)).xyz, instanceMatrix[3].y${above}); }
        #endif`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vSnowP;')
      .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>
        float snowK = smoothstep(${(line - 30).toFixed(1)}, ${(line + 70).toFixed(1)}, vSnowP.w);
        if (snowK > 0.0) {
          float lump = wxNoise(vSnowP.xz * 2.3 + vSnowP.y * 1.7) * 0.6 + wxNoise(vSnowP.xz * 0.9 - vSnowP.y * 3.1) * 0.4;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.85, 0.92), snowK * smoothstep(0.30, 0.62, lump) * 0.88);
        }`);
  };
  mat.customProgramCacheKey = () => `foliage-snow${where}`;
}

/**
 * Double-sided cards normally flip their normal on the back face, which would undo the crown shading. Every tree gets its
 * own shade of green, the foot of the crown is darker, and needles between the eye and the sun let some of it through.
 */
function smoothFoliageNormals(mat: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTree;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vTree = vec3(1.0);
        #ifdef USE_INSTANCING
        vec2 th = fract(sin(vec2(dot(instanceMatrix[3].xz, vec2(12.99, 78.23)), dot(instanceMatrix[3].xz, vec2(39.35, 11.14)))) * 4375.85);
        vTree = mix(vec3(0.80, 0.90, 0.92), vec3(1.20, 1.06, 0.84), th.x) * (0.80 + 0.36 * th.y);
        #endif
        vTree *= 0.70 + 0.30 * smoothstep(0.5, 9.0, position.y);`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTree;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= vTree;')
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${THROUGH}`);
  };
  mat.customProgramCacheKey = () => 'foliage';
  return weatherSurface(mat, 'leaf');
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
