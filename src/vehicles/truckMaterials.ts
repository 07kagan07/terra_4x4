import * as THREE from 'three';
import type { VehicleId } from './specs';

/**
 * Materials of the trucks. All small parts share one material whose colour, roughness and metalness live in the
 * vertices, so a whole truck is about a dozen draw calls. Reflections come from an analytic outdoor environment (sky,
 * tree line, ground): crisper on bodywork than the blurred sky cube and cheaper than sampling it.
 */

export interface TruckUniforms {
  /** 0..1 mud picked up by the wheels, creeping up from the sills */
  uMud: { value: number };
}

const ENV_GLSL = /* glsl */ `
// Blurred surroundings, for the base coat and satin parts
vec3 truckEnvSoft(vec3 d, float w) {
  float up = max(d.y, 0.0);
  vec3 sky = mix(vec3(0.74, 0.84, 0.95), vec3(0.10, 0.22, 0.50), up * (2.0 - up));
  vec3 ground = mix(vec3(0.19, 0.18, 0.16), vec3(0.06, 0.058, 0.054), min(1.0, max(-d.y, 0.0) * 1.3));
  return mix(ground, sky, smoothstep(0.03 - w, 0.06 + w, d.y));
}
// Sharp surroundings: clouds, a ridge of trees, sunlit ground falling into the truck's own shadow
vec3 truckEnv(vec3 d) {
  float y = d.y, blur = clamp(fwidth(d.y) * 1.2, 0.0, 0.25);
  vec3 col;
  if (y < -0.03 - blur) {
    vec3 g = mix(vec3(0.115, 0.108, 0.092), vec3(0.24, 0.23, 0.21), smoothstep(-0.02, -0.22, y));
    col = mix(g, vec3(0.045, 0.043, 0.040), smoothstep(-0.30, -0.95, y));
  } else {
  float wave = sin(d.x * 5.3 + d.z * 3.1 + 0.7);
  float fine = sin(d.x * 11.0 - d.z * 13.0 + y * 6.0);
  float up = max(y, 0.0);
  vec3 sky = mix(vec3(0.70, 0.82, 0.95), vec3(0.055, 0.17, 0.48), 1.0 - exp(-up * 2.6));
  float c = wave * 0.5 + fine * 0.3 + sin(y * 17.0 + d.x * 3.0) * 0.25;
  sky = mix(sky, vec3(0.92, 0.94, 0.97), smoothstep(0.05, 0.75, c) * 0.55 * smoothstep(0.06, 0.32, y) * (1.0 - smoothstep(0.65, 0.95, y)));
  float ridge = 0.085 + 0.030 * wave + 0.012 * fine;
  vec3 trees = mix(vec3(0.030, 0.042, 0.028), vec3(0.075, 0.095, 0.060), smoothstep(-0.02, 0.09, y));
  col = mix(mix(vec3(0.115, 0.108, 0.092), trees, smoothstep(-0.03, 0.01, y)), sky, smoothstep(ridge - 0.025 - blur, ridge + 0.025 + blur, y));
  }
  return col;
}
vec3 truckReflect(vec3 v, vec3 n, float rough) {
  vec3 c;
  vec3 r = reflect(-v, n);
  if (rough < 0.24) c = truckEnv(inverseTransformDirection(r, viewMatrix));
  else c = truckEnvSoft(inverseTransformDirection(normalize(mix(r, n, rough * rough)), viewMatrix), rough * 0.45);
  return c * uSkyTint;
}
`;

const ENV_MAPS = /* glsl */ `
#if defined( USE_ENVMAP ) && defined( RE_IndirectDiffuse )
  iblIrradiance += PI * envMapIntensity * uSkyTint * mix( vec3( 0.20, 0.185, 0.16 ), vec3( 0.36, 0.45, 0.62 ), 0.5 + 0.5 * inverseTransformDirection( geometryNormal, viewMatrix ).y );
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
  radiance += envMapIntensity * truckReflect( geometryViewDir, geometryNormal, material.roughness );
  #ifdef USE_CLEARCOAT
    clearcoatRadiance += envMapIntensity * truckReflect( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );
  #endif
#endif
`;

/**
 * Dirt cover at an object-space point: a whisper of dust low down, thrown mud around and behind the wheels.
 * The noise texture holds two octaves of cloud noise in r, g and random facet tilts in b, a.
 */
const DIRT_GLSL = /* glsl */ `
vec2 truckUv(vec3 p) { return vec2(p.z + 0.37 * p.x, p.y + 0.91 * p.x); }
// Sides and ends of the body without stretching; the flakes on bonnet and roof need the other one
vec2 dirtUv(vec3 p) { return vec2(p.z + p.x, p.y + 0.35 * p.x); }
float dirtSpot(vec3 p) { return uMud > 0.08 ? dot(texture2D(uNoise, dirtUv(p) * 7.3).rg, vec2(0.6, 0.4)) : 0.5; }
float truckDirt(vec3 p, float hold, float spot) {
  float n = texture2D(uNoise, dirtUv(p) * 1.3).r;
  float h = p.y - uSill;
  float wheel = min(abs(p.z - uWheels.x), abs(p.z - uWheels.y));
  float reach = 0.10 + uMud * (0.42 + 0.34 * exp(-wheel * wheel * 2.2));
  float d = smoothstep(reach, reach * 0.15 - 0.12, h + (n - 0.5) * (0.12 + 0.42 * uMud));
  d *= (0.16 + 0.80 * uMud) * hold;
  // Mud sits in splashes: solid low down, single drops where the cover ends. Plain dust stays a veil.
  return min(mix(d, smoothstep(0.26, 0.76, d + (spot - 0.5) * 1.1), smoothstep(0.10, 0.45, uMud) * 0.7 * step(0.004, d)), 0.94);
}
// Thin dirt dries pale, thick dirt stays dark and damp.
vec3 dirtTone(float d, float spot) { return mix(vec3(0.215, 0.166, 0.113), vec3(0.098, 0.070, 0.044), d * smoothstep(0.15, 0.7, uMud)) * (0.72 + 0.56 * spot); }
`;

let noiseTex: THREE.DataTexture | null = null;
function truckNoise(): THREE.DataTexture {
  if (noiseTex) return noiseTex;
  const N = 128;
  let s = 90210;
  const rnd = (): number => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const field = (cells: number): Float32Array => {
    const g = Float32Array.from({ length: cells * cells }, rnd);
    const o = new Float32Array(N * N);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const u = (x / N) * cells;
        const v = (y / N) * cells;
        const i = Math.floor(u);
        const j = Math.floor(v);
        const f = (u - i) ** 2 * (3 - 2 * (u - i));
        const h = (v - j) ** 2 * (3 - 2 * (v - j));
        const at = (a: number, b: number): number => g[(b % cells) * cells + (a % cells)];
        o[y * N + x] = (at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - h) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * h;
      }
    }
    return o;
  };
  const a = field(9);
  const b = field(23);
  const c = field(61);
  const d = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    d[i * 4] = 255 * (a[i] * 0.5 + b[i] * 0.3 + c[i] * 0.2);
    d[i * 4 + 1] = 255 * b[i];
    d[i * 4 + 2] = 255 * rnd();
    d[i * 4 + 3] = 255 * rnd();
  }
  noiseTex = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
  noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping;
  noiseTex.magFilter = THREE.LinearFilter;
  noiseTex.minFilter = THREE.LinearMipmapLinearFilter;
  noiseTex.generateMipmaps = true;
  noiseTex.needsUpdate = true;
  noiseTex.userData.shared = true;
  return noiseTex;
}

interface PatchOptions {
  key: string;
  parts?: boolean;
  paint?: boolean;
  glass?: boolean;
  /** cockpit interior: has its own near plane and a little bounced light */
  cabin?: boolean;
}

/**
 * The cockpit begins centimetres from the eye while the world runs to 9.5 km, too much for one depth range. The cab is
 * always in front of everything else, so it is squeezed into the first hundredth of the buffer with a near plane of its
 * own. Being drawn first, it also spares the GPU the world behind the dashboard.
 */
export const CABIN_DEPTH_GLSL = /* glsl */ `
  {
    const float cabNear = 0.03;
    const float cabFar = 12.0;
    float cabZ = (cabFar + cabNear - 2.0 * cabFar * cabNear / gl_Position.w) / (cabFar - cabNear);
    gl_Position.z = (0.01 * cabZ - 0.99) * gl_Position.w;
  }
`;

/**
 * From the driver's seat door frames and pillars come closer than the world's near plane (40 cm on the big map).
 * Holding them just behind the cabin's slice of the depth range keeps them whole.
 */
const keepNear = (vertexShader: string): string =>
  vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
    gl_Position.z = max( gl_Position.z, -0.976 * gl_Position.w );`);

function patchMaterial(mat: THREE.MeshStandardMaterial, u: TruckUniforms & Record<string, { value: unknown }>, o: PatchOptions): void {
  mat.customProgramCacheKey = () => `truck-${o.key}`;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    const dirt = o.parts || o.paint;
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         ${dirt ? 'attribute vec4 aPrm; varying vec4 vPrm;' : ''}
         ${dirt ? 'varying vec3 vObj;' : ''}
         ${o.paint ? 'varying vec3 vObjN;' : ''}`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         ${dirt ? 'vPrm = aPrm;' : ''}
         ${dirt ? 'vObj = position;' : ''}
         ${o.paint ? 'vObjN = normal;' : ''}`
      );
    if (o.cabin) {
      sh.vertexShader = sh.vertexShader
        .replace('#include <project_vertex>', `#include <project_vertex>\n${CABIN_DEPTH_GLSL}`)
        // The shadow caster is a rough skin close behind the trim: look 10 cm towards the sun
        .replace('#include <shadowmap_vertex>', `#include <shadowmap_vertex>
          #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
            vDirectionalShadowCoord[ 0 ].z -= 0.0009;
          #endif`);
    } else {
      sh.vertexShader = keepNear(sh.vertexShader);
    }
    let f = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         ${dirt ? 'varying vec4 vPrm; varying vec3 vObj; uniform float uMud, uSill; uniform vec2 uWheels; uniform sampler2D uNoise;' + DIRT_GLSL : ''}
         ${o.paint ? 'varying vec3 vObjN;' : ''}
         float gDirt = 0.0;`
      )
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${ENV_GLSL}`)
      .replace('#include <lights_fragment_maps>', ENV_MAPS)
      .replace('#include <color_fragment>', o.parts || o.glass ? 'diffuseColor *= vec4(vColor.rgb * vColor.rgb, vColor.a);' : '#include <color_fragment>');

    if (dirt) {
      f = f.replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
         float open = vPrm.w * vPrm.w;
         // The ground under the truck takes the sky away from what lies low
         float low = uSill > 5.0 ? open : open * mix(0.42, 1.0, smoothstep(-0.16, 0.44, vObj.y - uSill));
         reflectedLight.directDiffuse *= open; reflectedLight.indirectDiffuse *= low;
         reflectedLight.directSpecular *= open; reflectedLight.indirectSpecular *= low;
         #ifdef USE_CLEARCOAT
           clearcoatSpecularDirect *= open; clearcoatSpecularIndirect *= low;
         #endif`
      );
    }
    // Light thrown back by seats and trim, which the sky model knows nothing about
    if (o.cabin) f = f.replace('vec3( 0.20, 0.185, 0.16 ), vec3( 0.36, 0.45, 0.62 )', 'vec3( 0.25, 0.24, 0.225 ), vec3( 0.40, 0.43, 0.48 )').replace('#include <lights_fragment_end>', 'irradiance += vec3( 0.52, 0.53, 0.56 );\n#include <lights_fragment_end>');
    if (o.parts) {
      f = f
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= 0.45 + 1.6 * vColor.rgb;')
        .replace(
          '#include <roughnessmap_fragment>',
          `float spot = dirtSpot(vObj);
           gDirt = vPrm.z > 0.01 ? truckDirt(vObj, vPrm.z, spot) : 0.0;
           diffuseColor.rgb = mix(diffuseColor.rgb, dirtTone(gDirt, spot), gDirt);
           float roughnessFactor = mix(roughness * vPrm.x, 0.95, gDirt);`
        )
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * vPrm.y * (1.0 - gDirt);');
    }
    if (o.paint) {
      f = f
        .replace(
          '#include <roughnessmap_fragment>',
          `float spot = dirtSpot(vObj);
           gDirt = truckDirt(vObj, 1.0, spot);
           diffuseColor.rgb = mix(diffuseColor.rgb, dirtTone(gDirt, spot), gDirt);
           float roughnessFactor = mix(roughness, 0.95, gDirt);`
        )
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * (1.0 - gDirt);')
        // Metallic flake: tiny facets tilt the base-coat normal, fading out before they alias. Clearcoat stays smooth.
        .replace(
          '#include <normal_fragment_maps>',
          `vec3 side3 = abs(vObjN);
           vec2 flakeUv = side3.y > max(side3.x, side3.z) ? vObj.xz : side3.x > side3.z ? vObj.zy : vObj.xy;
           // Only within arm's reach: further off the flakes melt into the colour
           float nearBy = smoothstep(3.6, 1.2, length(vViewPosition));
           vec2 facet = texture2D(uNoise, flakeUv * 19.0).ba - 0.5;
           normal = normalize(normal + vec3(facet, 0.0) * (0.055 * nearBy * (1.0 - gDirt)));`
        )
        .replace(
          '#include <lights_physical_fragment>',
          `#include <lights_physical_fragment>
           // Two coats of lacquer throw more back than plain glass
           material.clearcoatF0 = vec3(0.075);
           material.clearcoat *= 1.0 - gDirt;
           material.clearcoatRoughness = mix(material.clearcoatRoughness, 0.5, gDirt);`
        );
    }
    if (o.glass) {
      // Reflections keep their full strength however clear the glass is.
      f = f
        .replace(
          '#include <opaque_fragment>',
          `float rim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 4.0);
           // Windows are nearly black, the glass of the lamps is not: only they get the film
           diffuseColor.a = max(diffuseColor.a, uFilm * opacity * step(vColor.b, 0.35));
           diffuseColor.a = mix(diffuseColor.a, 1.0, rim * 0.6);
           gl_FragColor = vec4(totalDiffuse * diffuseColor.a + totalSpecular * uGloss, diffuseColor.a);`
        )
        .replace('#include <premultiplied_alpha_fragment>', '')
        .replace('float gDirt', 'uniform float uGloss, uFilm; float gDirt');
    }
    sh.fragmentShader = f;
  };
}

/** Same finish-in-the-vertices material as the small parts, for the cockpit view. */
export function createCabinMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 1, metalness: 1 });
  const u = { uMud: { value: 0 }, uSill: { value: 0 }, uWheels: { value: new THREE.Vector2() }, uNoise: { value: truckNoise() } };
  patchMaterial(m, u, { key: 'cabin', parts: true, cabin: true });
  return m;
}

export interface TruckMaterials {
  paint: THREE.MeshPhysicalMaterial;
  parts: THREE.MeshStandardMaterial;
  mech: THREE.MeshStandardMaterial;
  shell: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  decal: THREE.MeshStandardMaterial;
  head: THREE.MeshStandardMaterial;
  bar: THREE.MeshStandardMaterial;
  brake: THREE.MeshStandardMaterial;
  reverse: THREE.MeshStandardMaterial;
  uniforms: TruckUniforms;
  gloss: { value: number };
  /** how dark the film on the windows is */
  film: { value: number };
}

export function createTruckMaterials(color: THREE.ColorRepresentation, atlas: THREE.Texture, sill: number, zFront: number, zRear: number): TruckMaterials {
  const uniforms: TruckUniforms = { uMud: { value: 0 } };
  const gloss = { value: 1 }, film = { value: 0 };
  const all = { ...uniforms, uSill: { value: sill }, uWheels: { value: new THREE.Vector2(zFront, zRear) }, uGloss: gloss, uFilm: film, uNoise: { value: truckNoise() } };

  const paint = new THREE.MeshPhysicalMaterial({
    color,
    side: THREE.DoubleSide,
    metalness: 0.80,
    roughness: 0.27,
    clearcoat: 1,
    clearcoatRoughness: 0.03
  });
  patchMaterial(paint, all, { key: 'paint', paint: true });

  const partsLike = (): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 1, metalness: 1, side: THREE.DoubleSide });
  const parts = partsLike();
  patchMaterial(parts, all, { key: 'parts', parts: true });
  const mech = partsLike();
  patchMaterial(mech, all, { key: 'parts', parts: true });

  const shell = new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
  shell.customProgramCacheKey = () => 'truck-shell';
  shell.onBeforeCompile = (sh) => { sh.vertexShader = keepNear(sh.vertexShader); };

  const glass = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.03,
    metalness: 0,
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false
  });
  patchMaterial(glass, all, { key: 'glass', glass: true });

  const decal = new THREE.MeshStandardMaterial({
    map: atlas,
    roughness: 0.3,
    metalness: 0.1,
    transparent: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2
  });
  patchMaterial(decal, all, { key: 'decal' });

  const lamp = (c: number, e: number, i: number): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({ color: c, emissive: e, emissiveIntensity: i, roughness: 0.25 });

  return {
    paint,
    parts,
    mech,
    shell,
    glass,
    decal,
    head: lamp(0xdfe6ee, 0xfff4e4, 1),
    bar: lamp(0xc4ccd4, 0xf2f7ff, 0.1),
    brake: lamp(0x520204, 0xff0600, 0.4),
    reverse: lamp(0x8b9096, 0xffffff, 0.05),
    uniforms,
    gloss,
    film
  };
}

/** Atlas cells in uv space: [u0, v0, u1, v1]. */
export interface TruckAtlas {
  texture: THREE.Texture;
  plate: [number, number, number, number];
  emblem: [number, number, number, number];
  badge: [number, number, number, number];
  side: [number, number, number, number];
  screen: [number, number, number, number];
  gauges: [number, number, number, number];
}

const atlases = new Map<string, TruckAtlas>();

export function getTruckAtlas(key: VehicleId): TruckAtlas {
  const isRanger = key === 'ranger';
  const isL200 = key === 'l200', isJimny = key === 'jimny', isHilux = key === 'hilux', isRubicon = key === 'rubicon';
  const hit = atlases.get(key);
  if (hit) return hit;
  const W = 1024;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const cell = (x: number, y: number, w: number, h: number, draw: () => void): [number, number, number, number] => {
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.translate(x, y);
    draw();
    g.restore();
    const e = 1.5;
    return [(x + e) / W, 1 - (y + h - e) / H, (x + w - e) / W, 1 - (y + e) / H];
  };
  const chrome = (y0: number, y1: number): CanvasGradient => {
    const q = g.createLinearGradient(0, y0, 0, y1);
    q.addColorStop(0, '#fbfcfd');
    q.addColorStop(0.48, '#aeb7c0');
    q.addColorStop(0.52, '#7d8791');
    q.addColorStop(1, '#dfe4e9');
    return q;
  };

  const plate = cell(0, 0, 512, 124, () => {
    g.fillStyle = '#f3f4f2';
    g.fillRect(0, 0, 512, 124);
    g.fillStyle = '#1c49b4';
    g.fillRect(0, 0, 50, 124);
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.font = 'bold 27px Arial';
    g.fillText('TR', 25, 108);
    g.strokeStyle = '#15181c';
    g.lineWidth = 7;
    g.strokeRect(4, 4, 504, 116);
    g.fillStyle = '#15181c';
    g.textBaseline = 'middle';
    g.font = 'bold 84px "Arial Narrow", Arial, sans-serif';
    g.fillText(isRanger ? '07 MYU 77' : isL200 ? '07 MIT 200' : isJimny ? '07 JMN 15' : isHilux ? '07 HLX 28' : isRubicon ? '07 RUB 77' : '07 EA 0753', 280, 66, 420);
  });

  const emblem = cell(0, 130, 256, 128, () => {
    if (isRubicon) {
      // Round trail badge: mountains over a track, own drawing
      g.translate(128, 64);
      g.scale(2, 1);
      const disc = (r: number, c: string | CanvasGradient): void => { g.fillStyle = c; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill(); };
      disc(62, chrome(-60, 60));
      disc(56, '#17191c');
      g.fillStyle = '#d8dde2';
      g.beginPath(); g.moveTo(-40, 14); g.lineTo(-14, -26); g.lineTo(0, -6); g.lineTo(12, -20); g.lineTo(40, 14); g.closePath(); g.fill();
      g.fillStyle = '#a3181f';
      g.fillRect(-44, 19, 88, 7);
      g.fillStyle = '#d8dde2';
      g.textAlign = 'center';
      g.font = 'bold 15px Arial, sans-serif';
      g.fillText('4×4', 0, 44);
      return;
    }
    if (!isRanger) return;
    g.translate(128, 64);
    const oval = (rx: number, ry: number): void => {
      g.beginPath();
      g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    };
    g.fillStyle = chrome(-60, 60);
    oval(126, 52);
    g.fill();
    const b = g.createRadialGradient(-30, -30, 10, 0, 0, 120);
    b.addColorStop(0, '#2b5fc4');
    b.addColorStop(1, '#0a2670');
    g.fillStyle = b;
    oval(117, 44);
    g.fill();
    g.strokeStyle = '#e9edf2';
    g.lineWidth = 3;
    oval(110, 38);
    g.stroke();
    g.fillStyle = '#f7f9fb';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = 'italic bold 62px "Brush Script MT", "Segoe Script", Georgia, serif';
    g.fillText('Ford', -2, 2, 160);
  });

  const badge = cell(260, 130, 252, 128, () => {
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (isRanger) {
      g.font = 'italic 900 74px Arial, sans-serif';
      g.fillStyle = '#20252b';
      g.fillText('XLT', 128, 68);
      g.fillStyle = chrome(34, 92);
      g.fillText('XLT', 125, 64);
    } else if (isL200) {
      g.font = 'bold 62px Arial, sans-serif';
      g.fillStyle = '#1d2227';
      g.fillText('DI-D', 128, 50);
      g.fillStyle = chrome(24, 76);
      g.fillText('DI-D', 126, 47);
      g.font = 'bold 25px Arial, sans-serif';
      g.fillText('SUPER SELECT', 126, 98, 236);
    } else if (isJimny) {
      g.font = 'bold 66px Arial, sans-serif';
      g.fillStyle = chrome(30, 96);
      g.fillText('JIMNY', 126, 64, 236);
    } else if (isHilux) {
      g.font = 'bold 74px Arial, sans-serif';
      g.fillStyle = '#1d2227';
      g.fillText('2.8', 128, 52);
      g.fillStyle = chrome(22, 80);
      g.fillText('2.8', 126, 49);
      g.font = 'bold 27px Arial, sans-serif';
      g.fillText('D-4D 4×4', 126, 101, 236);
    } else if (isRubicon) {
      g.font = '900 104px "Arial Rounded MT Bold", Arial, sans-serif';
      g.fillStyle = '#e4e8eb';
      g.fillText('Jeep', 126, 62, 236);
    } else {
      g.font = 'bold 78px Arial, sans-serif';
      g.fillStyle = '#1d2227';
      g.fillText('V6', 74, 68);
      g.fillStyle = chrome(34, 92);
      g.fillText('V6', 72, 65);
      g.font = 'bold 34px Arial, sans-serif';
      g.fillText('TDI', 178, 48);
      g.font = 'bold 21px Arial, sans-serif';
      g.fillText('4MOTION', 180, 84);
    }
  });

  const side = cell(520, 0, 504, 256, () => {
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (isRubicon) {
      // Along the bonnet: wide block letters
      g.font = '900 150px "Arial Black", Impact, sans-serif';
      g.fillStyle = '#eceff1';
      g.translate(252, 128);
      g.scale(1, 1.45);
      g.fillText('RUBICON', 0, 4, 490);
    } else if (isRanger) {
      g.translate(252, 128);
      g.transform(1, 0, -0.2, 1, 0, 0);
      g.font = '900 190px "Arial Black", Impact, sans-serif';
      g.lineJoin = 'round';
      g.lineWidth = 26;
      g.strokeStyle = '#a5161a';
      g.strokeText('4x4', 0, 0, 430);
      const q = g.createLinearGradient(0, -80, 0, 80);
      q.addColorStop(0, '#8b929a');
      q.addColorStop(1, '#23282e');
      g.fillStyle = q;
      g.fillText('4x4', 0, 0, 430);
    } else {
      g.font = 'bold 60px Arial, sans-serif';
      g.fillStyle = chrome(60, 190);
      g.fillText(isL200 ? '4WD' : '4MOTION', 252, 128);
    }
  });

  const screen = cell(0, 262, 380, 240, () => {
    const q = g.createLinearGradient(0, 0, 0, 240);
    q.addColorStop(0, '#0d1c30');
    q.addColorStop(1, '#0a111c');
    g.fillStyle = q;
    g.fillRect(0, 0, 380, 240);
    g.strokeStyle = '#2f5f86';
    g.lineWidth = 2;
    for (let i = 0; i < 7; i++) {
      g.beginPath();
      for (let x = 0; x <= 250; x += 10) g.lineTo(x, 60 + i * 26 + Math.sin(x * 0.03 + i * 0.8) * 16);
      g.stroke();
    }
    g.strokeStyle = isRanger ? '#ffb347' : isRubicon ? '#ff5a4a' : '#5bd0ff';
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(40, 236);
    g.bezierCurveTo(70, 150, 170, 190, 190, 60);
    g.stroke();
    g.fillStyle = '#16263a';
    g.fillRect(250, 0, 130, 240);
    g.fillStyle = '#e9eef4';
    g.font = 'bold 30px Arial';
    g.fillText('12:45', 274, 44);
    g.font = '20px Arial';
    g.fillText('18°C', 274, 80);
    g.fillStyle = isRanger ? '#ffb347' : isRubicon ? '#ff5a4a' : '#5bd0ff';
    g.fillText(isRanger ? 'SYNC 3' : isL200 ? 'Super Select' : isJimny ? 'ALLGRIP' : isHilux ? 'Touch 2' : isRubicon ? 'Uconnect' : 'App-Connect', 262, 122, 108);
    g.fillRect(262, 150, 106, 30);
    g.fillRect(262, 192, 106, 30);
  });

  const gauges = cell(390, 262, 420, 180, () => {
    g.fillStyle = '#07090c';
    g.fillRect(0, 0, 420, 180);
    for (const x of [100, 320]) {
      g.strokeStyle = '#d9e2ea';
      g.lineWidth = 4;
      g.beginPath();
      g.arc(x, 96, 70, Math.PI * 0.8, Math.PI * 2.2);
      g.stroke();
      for (let i = 0; i <= 12; i++) {
        const a = Math.PI * (0.8 + (1.4 * i) / 12);
        g.beginPath();
        g.moveTo(x + Math.cos(a) * 68, 96 + Math.sin(a) * 68);
        g.lineTo(x + Math.cos(a) * 54, 96 + Math.sin(a) * 54);
        g.stroke();
      }
      g.strokeStyle = '#ff5a3c';
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(x, 96);
      g.lineTo(x - 44, 124);
      g.stroke();
    }
    g.fillStyle = '#2d7fc0';
    g.fillRect(186, 50, 50, 84);
  });

  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.userData.shared = true;
  const a: TruckAtlas = { texture, plate, emblem, badge, side, screen, gauges };
  atlases.set(key, a);
  return a;
}

export interface TrailerMaterials { paint: THREE.MeshPhysicalMaterial; parts: THREE.MeshStandardMaterial; skin: THREE.MeshStandardMaterial; rim: THREE.MeshStandardMaterial; lamp: THREE.MeshStandardMaterial; uniforms: TruckUniforms }

/** The finish of the trucks for a trailer. `skin` is the parts material with a picture on it: deck, plates, stickers. */
export function createTrailerMaterials(color: number, map: THREE.Texture, normalMap: THREE.Texture, sill: number, zFront: number, zRear: number): TrailerMaterials {
  const uniforms: TruckUniforms = { uMud: { value: 0 } };
  const all = { ...uniforms, uSill: { value: sill }, uWheels: { value: new THREE.Vector2(zFront, zRear) }, uNoise: { value: truckNoise() } };
  const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.12, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.06 });
  patchMaterial(paint, all, { key: 'paint', paint: true });
  const plain = { color: 0xffffff, vertexColors: true, roughness: 1, metalness: 1, side: THREE.DoubleSide };
  const parts = new THREE.MeshStandardMaterial(plain);
  patchMaterial(parts, all, { key: 'parts', parts: true });
  const skin = new THREE.MeshStandardMaterial({ ...plain, map, normalMap, alphaTest: 0.5 });
  patchMaterial(skin, all, { key: 'parts', parts: true });
  // Wheels turn, so height says nothing there: dirt all over
  const rim = new THREE.MeshStandardMaterial(plain);
  patchMaterial(rim, { ...all, uSill: { value: 9 } }, { key: 'parts', parts: true });
  const lamp = new THREE.MeshStandardMaterial({ color: 0x520204, emissive: 0xff0600, emissiveIntensity: 0.4, roughness: 0.2 });
  return { paint, parts, skin, rim, lamp, uniforms };
}

let goods: THREE.MeshStandardMaterial | null = null;
/** One clean material for everything that is carried: finish in the vertices, like the small parts of the trucks */
export function goodsMaterial(): THREE.MeshStandardMaterial {
  if (goods) return goods;
  goods = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 1, metalness: 1, side: THREE.DoubleSide });
  patchMaterial(goods, { uMud: { value: 0 }, uSill: { value: -50 }, uWheels: { value: new THREE.Vector2() }, uNoise: { value: truckNoise() } }, { key: 'parts', parts: true });
  goods.userData.shared = true;
  return goods;
}
