import * as THREE from 'three';
import { SurfaceType } from '../physics/terramechanics';
import { WheelSoilStamp } from '../physics/soilDeformationTypes';
import { GroundSample, HeightQueryWorld, Obstacle } from '../physics/tireContactTypes';
import type { PbrTextureSet } from './terrainMaterial';
import type { GameTextures, GroundTextures } from '../render/groundLayers';
import { createGroundMaterial } from '../render/groundMaterial';
import { createPineAssets } from '../render/foliage';
import { compileEverything } from '../render/warmup';
import { WeatherPrograms, weatherSurface } from '../render/atmosphere';
import { createSkyRig, HORIZON_SRGB } from '../render/sky';
import { Weather } from './weather';
import { WeatherPanel } from '../ui/weatherPanel';
import { NearGround, valueNoise, type NearBase } from './nearGround';
import {
  BOG_WATER_LEVEL,
  DeformableSoilPatch,
  evalSnowWeight,
  evalStagingApronConcreteWeight,
  FIELD_SNOW_DEPTH,
  LANE_05A_MUD,
  LANE_05B_BOG,
  LANE_05C_SAND,
  LANE_05D_SNOW,
  MUD_WATER_LEVEL as SOIL_MUD_WATER_LEVEL,
  SOIL_PATCH_BOUNDS,
  TireTrackTextureEngine
} from './deformableSoil';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type GraphicsQuality = 'low' | 'medium' | 'high';

export interface ProvingGroundSpawn {
  id: string;
  nameTr: string;
  x: number;
  z: number;
  headingRad: number;
}

export interface WinchAnchor {
  id: string;
  position: THREE.Vector3;
  kind: 'tree' | 'rock' | 'post';
}

export type RockShapeKind = 'dome' | 'ridge' | 'slab';

export interface SculptedRockDef {
  id: number;
  cx: number;
  cz: number;
  baseY: number;
  rx: number;
  rz: number;
  height: number;
  yaw: number;
  cosY: number;
  sinY: number;
  shape: RockShapeKind;
  crestPower: number;
  tiltFactor: number;
  seed: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface TimberLogDef {
  id: number;
  cx: number;
  cy: number;
  cz: number;
  radius: number;
  length: number;
  yaw: number;
  cosY: number;
  sinY: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface ConcreteCurbDef {
  id: number;
  cx: number;
  cz: number;
  baseY: number;
  width: number;
  topDepth: number;
  bevel: number;
  height: number;
  yaw: number;
  cosY: number;
  sinY: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface RtiRampDef {
  cx: number;
  width: number;
  xMin: number;
  xMax: number;
  zStart: number;
  zTopStart: number;
  zEnd: number;
  zStopStart: number;
  baseY: number;
  height: number;
  stopHeight: number;
  angleDeg: number;
  angleRad: number;
  tanAngle: number;
  cosAngle: number;
  sinAngle: number;
}

export interface ProvingGroundSceneHandle {
  sunLight: THREE.DirectionalLight;
  sunDir: THREE.Vector3;
  weather: Weather;
  winchLine: THREE.Line;
  winchRing: THREE.Mesh;
  applyQuality: (q: GraphicsQuality, renderer: THREE.WebGLRenderer) => void;
  updateSunFollow: (pos: THREE.Vector3) => void;
  updateVisuals: (time: number, hookPos?: THREE.Vector3 | null, anchorPos?: THREE.Vector3 | null) => void;
}

// ---------------------------------------------------------------------------
// Deterministic Math & Shared Analytical Obstacle Functions (1:1 Physics/Mesh)
// ---------------------------------------------------------------------------

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function hash2(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function tileNoise(u: number, v: number, freq: number, seed: number): number {
  const x = u * freq;
  const y = v * freq;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const sx = xf * xf * (3 - 2 * xf);
  const sy = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % freq) + freq) % freq;
  const y0 = ((yi % freq) + freq) % freq;
  const x1 = (x0 + 1) % freq;
  const y1 = (y0 + 1) % freq;
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function tileFbm(u: number, v: number, baseFreq: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let f = baseFreq;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += tileNoise(u, v, f, seed + i * 29) * amp;
    norm += amp;
    f *= 2;
    amp *= 0.5;
  }
  return sum / norm;
}

/**
 * Exact analytical sculpted rock height at world (x, z).
 * Identical function drives BOTH sampleGround() and the high-subdivision 3D rock mesh!
 * Returns -Infinity outside rock footprint.
 */
function evalRockHeight(rock: SculptedRockDef, x: number, z: number): number {
  const dx = x - rock.cx;
  const dz = z - rock.cz;
  const lu = dx * rock.cosY + dz * rock.sinY;
  const lv = -dx * rock.sinY + dz * rock.cosY;
  const nu = lu / rock.rx;
  const nv = lv / rock.rz;
  const r2 = nu * nu + nv * nv;
  if (r2 >= 1.0) return -Infinity;

  const t = 1.0 - r2;
  const rimRamp = smoothstep(0.0, 0.22, t);
  let profile: number;

  if (rock.shape === 'ridge') {
    // Sharp-crested longitudinal rock ridge (smooth ~3cm apex radius so tire rubber visibly wraps!)
    const endFade = Math.max(0, 1.0 - nu * nu);
    const crossDist = Math.min(1.0, (Math.hypot(nv, 0.11) - 0.11) / 0.89);
    const ridgeCross = Math.max(0, 1.0 - Math.pow(Math.max(0, crossDist), rock.crestPower));
    const rimMask = Math.pow(t, 0.34) * rimRamp;
    profile = ridgeCross * Math.pow(endFade, 0.42) * rimMask;
  } else if (rock.shape === 'slab') {
    // Fractured angled granite tabletop slab with steep crisp shoulders
    const plateau = Math.min(1.0, Math.pow(t, 0.34) * 1.16);
    const edgeDrop = smoothstep(0.0, 0.22, t);
    const tilt = Math.max(0.22, 1.0 + nv * rock.tiltFactor);
    profile = plateau * edgeDrop * tilt;
  } else {
    // Sculpted natural dome boulder with finite-slope rim ramp matching the 3D rock mesh cleanly
    profile = Math.pow(t, rock.crestPower) * rimRamp;
  }

  // Deterministic rock micro-faceting (vanishes cleanly at footprint perimeter r2 -> 1)
  const facet =
    (0.055 * Math.sin(nu * 5.1 + rock.seed * 1.7) * Math.cos(nv * 4.6 - rock.seed * 2.3) +
      0.03 * Math.sin(nu * 3.3 - nv * 6.2 + rock.seed * 3.9)) *
    Math.min(1.0, t * 2.5);

  const elev = rock.height * Math.max(0, profile * (1.0 + facet));
  return rock.baseY + elev;
}

/**
 * Exact analytical horizontal circular cylinder height + normal for hardwood timber logs.
 */
function evalLogHeight(
  log: TimberLogDef,
  x: number,
  z: number,
  outNormal?: THREE.Vector3
): number {
  const dx = x - log.cx;
  const dz = z - log.cz;
  const lu = dx * log.cosY + dz * log.sinY;
  const halfLen = log.length * 0.5;
  if (lu < -halfLen || lu > halfLen) return -Infinity;

  const lv = -dx * log.sinY + dz * log.cosY;
  const r2 = log.radius * log.radius;
  const perp2 = lv * lv;
  if (perp2 >= r2) return -Infinity;

  const dy = Math.sqrt(r2 - perp2);
  const h = log.cy + dy;
  if (h <= 0) return -Infinity;

  if (outNormal) {
    // Exact outward unit cylinder normal: V = (-sinY, 0, cosY)
    const invR = 1.0 / log.radius;
    outNormal.set(-log.sinY * lv * invR, dy * invR, log.cosY * lv * invR).normalize();
  }
  return h;
}

/**
 * Exact analytical beveled trapezoidal concrete curb height + normal.
 */
function evalCurbHeight(
  curb: ConcreteCurbDef,
  x: number,
  z: number,
  outNormal?: THREE.Vector3
): number {
  const dx = x - curb.cx;
  const dz = z - curb.cz;
  const lu = dx * curb.cosY + dz * curb.sinY;
  const halfW = curb.width * 0.5;
  if (lu < -halfW || lu > halfW) return -Infinity;

  const lv = -dx * curb.sinY + dz * curb.cosY;
  const halfTop = curb.topDepth * 0.5;
  const halfTotal = halfTop + curb.bevel;
  const absV = Math.abs(lv);
  if (absV > halfTotal) return -Infinity;

  if (absV <= halfTop) {
    if (outNormal) outNormal.set(0, 1, 0);
    return curb.baseY + curb.height;
  }

  const t = (halfTotal - absV) / curb.bevel;
  if (outNormal) {
    // Bevel slope normal in V = (-sinY, 0, cosY) direction
    const signV = lv >= 0 ? 1 : -1;
    const nx = -curb.sinY * signV * curb.height;
    const ny = curb.bevel;
    const nz = curb.cosY * signV * curb.height;
    outNormal.set(nx, ny, nz).normalize();
  }
  return curb.baseY + curb.height * t;
}

/**
 * Exact analytical 22-degree RTI Articulation Ramp plane equation + normal.
 */
function evalRampHeight(
  ramp: RtiRampDef,
  x: number,
  z: number,
  outNormal?: THREE.Vector3
): number {
  if (x < ramp.xMin || x > ramp.xMax || z < ramp.zStart || z > ramp.zEnd) {
    return -Infinity;
  }
  if (z <= ramp.zTopStart) {
    if (outNormal) {
      outNormal.set(0, ramp.cosAngle, -ramp.sinAngle);
    }
    return ramp.baseY + (z - ramp.zStart) * ramp.tanAngle;
  }
  if (z >= ramp.zStopStart) {
    // Raised safety wheel-stop lip at very back of top deck
    const t = clamp((z - ramp.zStopStart) / 0.08, 0, 1);
    if (outNormal) {
      if (t < 1) {
        outNormal.set(0, 0.08, -ramp.stopHeight).normalize();
      } else {
        outNormal.set(0, 1, 0);
      }
    }
    return ramp.baseY + ramp.height + ramp.stopHeight * t;
  }
  if (outNormal) {
    outNormal.set(0, 1, 0);
  }
  return ramp.baseY + ramp.height;
}

// Lane 03 Cross-Axle Moguls constants (wavelength 6.25m -> half-wave 3.125m for 3.10–3.27m wheelbases!)
const MOGUL_CENTER_X = -16.0;
const MOGUL_Z_START = 13.0;
const MOGUL_Z_END = 49.0;
const MOGUL_WAVELENGTH = 6.25;
const MOGUL_K = (Math.PI * 2) / MOGUL_WAVELENGTH;
const MOGUL_AMPLITUDE = 0.42;

function evalMogulHeight(x: number, z: number): number {
  const dx = x - MOGUL_CENTER_X;
  if (dx < -3.4 || dx > 3.4 || z < MOGUL_Z_START || z > MOGUL_Z_END) {
    return 0;
  }
  const envZ = smoothstep(MOGUL_Z_START, MOGUL_Z_START + 3.4, z) * smoothstep(MOGUL_Z_END, MOGUL_Z_END - 3.4, z);
  if (envZ <= 0) return 0;

  // Smooth odd lateral profile peaking at dx = ±0.85m (exact left/right pickup wheel tracks ±0.81m!)
  const u = dx / 0.85;
  const rawLat = u * Math.exp(0.5 * (1.0 - u * u));
  const latWindow = 1.0 - smoothstep(2.15, 3.35, Math.abs(dx));
  // Normalize so |dx| = 0.81m reaches exact ±1.000
  const lat = rawLat * latWindow * 1.002;

  return MOGUL_AMPLITUDE * envZ * lat * Math.sin(MOGUL_K * (z - 14.4));
}

// Lane 05 Mud Trench & Soft Sand Pit constants
const MUD_CENTER_X = 32.0;
const MUD_HALF_W = 3.5;
const SAND_CENTER_X = 41.0;
const SAND_HALF_W = 3.5;
const PIT_Z_START = 13.0;
const PIT_Z_END = 49.0;
const MUD_WATER_LEVEL = -0.21;

function evalMudSandBasinHeight(x: number, z: number): number {
  if (z < PIT_Z_START || z > PIT_Z_END) return 0;

  // Mud Trench around x = 32
  const dxMud = Math.abs(x - MUD_CENTER_X);
  if (dxMud < MUD_HALF_W + 0.6) {
    const envX = 1.0 - smoothstep(MUD_HALF_W - 1.35, MUD_HALF_W + 0.55, dxMud);
    const envZ = smoothstep(PIT_Z_START, PIT_Z_START + 3.8, z) * smoothstep(PIT_Z_END, PIT_Z_END - 3.8, z);
    const env = envX * envZ;
    if (env > 0) {
      const clayWaves =
        Math.sin(z * 0.62 + x * 0.45) * 0.032 +
        Math.cos(z * 0.34 - x * 0.85) * 0.024;
      return (-0.30 + clayWaves) * env;
    }
  }

  // Soft Sand Pit right beside Mud Trench around x = 41
  const dxSand = Math.abs(x - SAND_CENTER_X);
  if (dxSand < SAND_HALF_W + 0.6) {
    const envX = 1.0 - smoothstep(SAND_HALF_W - 1.25, SAND_HALF_W + 0.55, dxSand);
    const envZ = smoothstep(PIT_Z_START, PIT_Z_START + 3.4, z) * smoothstep(PIT_Z_END, PIT_Z_END - 3.4, z);
    const env = envX * envZ;
    if (env > 0) {
      const whoops = Math.sin((z - 15.0) * ((Math.PI * 2) / 5.2)) * 0.115 + Math.cos(x * 0.9) * 0.025;
      return (-0.11 + whoops) * env;
    }
  }

  return 0;
}

/** Part of the map where the moving snow patch replaces the terrain mesh; the fixed lanes and obstacles lie outside. */
const SNOW_REGION_X = 60, SNOW_REGION_Z = 52, SNOW_REGION_Z0 = 12;
const SNOW_REGION_GLSL = `(p.y > ${SNOW_REGION_Z}.0 || (p.x > ${SNOW_REGION_X}.0 && p.y > ${SNOW_REGION_Z0}.0))`;
const inSnowRegion = (x: number, z: number, margin: number): boolean =>
  z > SNOW_REGION_Z - margin || (x > SNOW_REGION_X - margin && z > SNOW_REGION_Z0 - margin);

function evalSnowfieldHeight(x: number, z: number): number {
  let h = 0;

  // 1. Sculpted Snow Climb Hill ("Kar Tepesi") around (x = 6, z = 71), peak +4.2m (~18-22% grade!)
  const dxH = (x - 6.0) / 18.5;
  const dzH = (z - 71.0) / 13.5;
  const r2H = dxH * dxH + dzH * dzH;
  if (r2H < 1.0) {
    const t = 1.0 - r2H;
    h += 4.2 * t * t * (3.0 - 2.0 * t);
  }

  // 2. Rolling snowdrift moguls across North-West snowfield (x in [-64..-22], z in [56..82])
  const mogulEnv =
    smoothstep(-66.0, -56.0, x) *
    smoothstep(-20.0, -28.0, x) *
    smoothstep(54.0, 59.0, z) *
    smoothstep(84.0, 78.0, z);
  if (mogulEnv > 0) {
    h += mogulEnv * (Math.sin(x * 0.42 + z * 0.25) * 0.36 + Math.cos(z * 0.52 - x * 0.28) * 0.22);
  }

  // 3. Gentle East expansion snowbanks (x in [62..84], z in [18..82])
  const eastBankEnv =
    smoothstep(61.5, 68.0, x) *
    smoothstep(84.5, 79.0, x) *
    smoothstep(16.0, 24.0, z) *
    smoothstep(84.0, 78.0, z);
  if (eastBankEnv > 0) {
    h += eastBankEnv * (0.65 + Math.sin(z * 0.16 + x * 0.12) * 0.45);
  }

  // 4. Subtle rolling dirt hills in expanded South (z < -18) and West (x < -48) zones
  // (keeps existing proving ground z in [-14..52], x in [-44..60] 100% untouched!)
  const southEnv = smoothstep(-16.0, -28.0, z) * smoothstep(-84.5, -76.0, z) * smoothstep(-84.5, -72.0, x) * smoothstep(84.5, 72.0, x);
  if (southEnv > 0) {
    h += southEnv * (0.85 * Math.sin(x * 0.085) * Math.cos(z * 0.11) + 0.35);
  }
  const westEnv = smoothstep(-46.0, -56.0, x) * smoothstep(-84.5, -76.0, x) * smoothstep(-24.0, -10.0, z) * smoothstep(54.0, 44.0, z);
  if (westEnv > 0) {
    h += westEnv * (0.75 * Math.sin(z * 0.11 + x * 0.07) + 0.28);
  }

  return h;
}

function evalPerimeterBermHeight(x: number, z: number): number {
  const edge = Math.max(Math.abs(x), Math.abs(z));
  if (edge <= 84.5) return 0;
  return smoothstep(84.5, 89.5, edge) * 2.2;
}

// ---------------------------------------------------------------------------
// Procedural High-Resolution PBR Textures (Proving Ground Studio Crisp Look)
// ---------------------------------------------------------------------------

function buildNormalFromHeight(hf: Float32Array, size: number, strength: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (hf[y * size + xm] - hf[y * size + xp]) * strength;
      // CanvasTexture.flipY = true maps +V toward decreasing canvas y (ym), so -dh/dv = h(yp) - h(ym)
      const dy = (hf[yp * size + x] - hf[ym * size + x]) * strength;
      const inv = 1 / Math.hypot(dx, dy, 1.0);
      const idx = (y * size + x) * 4;
      d[idx] = Math.round((dx * inv * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round((dy * inv * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

function makeProceduralPbr(
  size: number,
  fn: (u: number, v: number) => { r: number; g: number; b: number; h: number },
  normalStrength: number
): PbrTextureSet {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const hf = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const p = fn(u, v);
      const i = y * size + x;
      hf[i] = p.h;
      const idx = i * 4;
      d[idx] = clamp(Math.round(p.r * 255), 0, 255);
      d[idx + 1] = clamp(Math.round(p.g * 255), 0, 255);
      d[idx + 2] = clamp(Math.round(p.b * 255), 0, 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const normalMap = buildNormalFromHeight(hf, size, normalStrength);
  return { map, normalMap };
}

function createHardwoodTimberMaterial(): THREE.MeshStandardMaterial {
  // Top half (v: 0..0.5): fibrous oak bark; Bottom half (v: 0.5..1.0): sawn concentric wood rings!
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const hf = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      let r: number;
      let g: number;
      let b: number;
      let h: number;

      if (v < 0.5) {
        // Longitudinal hardwood oak bark ridges
        const furrow = tileFbm(u * 2.0, v * 0.35, 8, 4, 503);
        const ridge = Math.pow(furrow, 1.15);
        const grain = tileNoise(u, v, 32, 521);
        h = ridge * 0.82 + grain * 0.18;
        r = 0.25 + h * 0.24;
        g = 0.17 + h * 0.17;
        b = 0.10 + h * 0.10;
      } else {
        // Sawn timber end-grain concentric growth rings (centered at u=0.5, v=0.75)
        const du = (u - 0.5) * 2.0;
        const dv = (v - 0.75) * 4.0;
        const rad = Math.hypot(du, dv);
        const warp = tileFbm(u, v, 6, 2, 557) * 0.08;
        const ring = Math.sin((rad + warp) * 34.0) * 0.5 + 0.5;
        const radialCrack = Math.abs(Math.sin(Math.atan2(dv, du) * 7.0)) < 0.04 && rad > 0.15 ? 0.25 : 0;
        h = 0.45 + ring * 0.35 - radialCrack;
        const heart = rad < 0.55 ? 0.88 : 1.05;
        r = (0.56 + ring * 0.18 - radialCrack * 0.4) * heart;
        g = (0.41 + ring * 0.14 - radialCrack * 0.35) * heart;
        b = (0.24 + ring * 0.09 - radialCrack * 0.25) * heart;
      }

      const i = y * size + x;
      hf[i] = h;
      const idx = i * 4;
      d[idx] = clamp(Math.round(r * 255), 0, 255);
      d[idx + 1] = clamp(Math.round(g * 255), 0, 255);
      d[idx + 2] = clamp(Math.round(b * 255), 0, 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = 4;

  const normalMap = buildNormalFromHeight(hf, size, 6.2);
  normalMap.wrapT = THREE.ClampToEdgeWrapping;

  return new THREE.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughness: 0.89,
    metalness: 0.02
  });
}

function createConcreteCurbMaterial(): THREE.MeshStandardMaterial {
  // Crisp precast concrete texture with yellow/black hazard diagonal edge band on lower UV half
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  // Top half (y: 0..127 -> v: 0.5..1.0): clean light brushed precast concrete
  ctx.fillStyle = '#b4b1a9';
  ctx.fillRect(0, 0, size, 128);
  for (let i = 0; i < 1600; i++) {
    const x = hash2(i, 1, 601) * size;
    const y = hash2(i, 2, 607) * 128;
    const shade = 152 + Math.floor(hash2(i, 3, 613) * 48);
    ctx.fillStyle = `rgb(${shade},${shade - 2},${shade - 6})`;
    ctx.fillRect(x, y, 2, 2);
  }
  // Subtle concrete edge border line
  ctx.strokeStyle = 'rgba(70,68,62,0.35)';
  ctx.lineWidth = 3;
  ctx.strokeRect(2, 2, size - 4, 124);

  // Bottom half (y: 128..255 -> v: 0.0..0.5): high-visibility concrete bevel with yellow/dark hazard chevrons
  ctx.fillStyle = '#d9a41a';
  ctx.fillRect(0, 128, size, 128);
  ctx.fillStyle = '#2b2d30';
  for (let s = -128; s < size + 128; s += 42) {
    ctx.beginPath();
    ctx.moveTo(s, 128);
    ctx.lineTo(s + 20, 128);
    ctx.lineTo(s - 28, 256);
    ctx.lineTo(s - 48, 256);
    ctx.closePath();
    ctx.fill();
  }
  // Light concrete grit wash over stripes so it looks realistically painted onto concrete
  ctx.fillStyle = 'rgba(180,176,166,0.16)';
  ctx.fillRect(0, 128, size, 128);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = 4;

  return new THREE.MeshStandardMaterial({
    map,
    roughness: 0.84,
    metalness: 0.04
  });
}

function createRtiRampMaterial(): THREE.MeshStandardMaterial {
  // Top half (y: 0..255 -> UV v: 0.5..1.0): ribbed steel anti-slip ramp deck with yellow curbs & RTI score marks!
  // Bottom half (y: 256..511 -> UV v: 0.0..0.5): safety-yellow steel truss side wall with 20cm height ruler bands!
  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // --- DECK TEXTURE (top half: y = 0..255) ---
  ctx.fillStyle = '#434950';
  ctx.fillRect(0, 0, w, 256);
  // Anti-slip steel diamond tread ribs along ramp slope
  for (let x = 0; x < w; x += 8) {
    ctx.fillStyle = x % 16 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.16)';
    ctx.fillRect(x, 0, 3, 256);
  }
  // High-visibility safety-yellow edge curbs
  ctx.fillStyle = '#eab308';
  ctx.fillRect(0, 0, w, 24);
  ctx.fillRect(0, 232, w, 24);

  // Crisp RTI Score lines & labels painted directly across the steel deck
  const marks = ['200', '400', '600', '800', '1000'];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  marks.forEach((lbl, idx) => {
    const mx = 68 + idx * 82;
    ctx.fillStyle = 'rgba(248,250,252,0.82)';
    ctx.fillRect(mx - 2, 26, 4, 204);
    ctx.save();
    ctx.translate(mx + 22, 128);
    ctx.rotate(Math.PI * 0.5);
    ctx.fillStyle = '#facc15';
    ctx.font = '900 24px monospace';
    ctx.fillText(lbl, 0, 0);
    ctx.restore();
  });

  // Top deck 22 deg stencil near start
  ctx.save();
  ctx.translate(32, 128);
  ctx.rotate(Math.PI * 0.5);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 22px Segoe UI, sans-serif';
  ctx.fillText('22° RTI', 0, 0);
  ctx.restore();

  // --- SIDE WALL TEXTURE (bottom half: y = 256..511, 100% symmetric left/right!) ---
  ctx.fillStyle = '#d97706';
  ctx.fillRect(0, 256, w, 256);
  // Subtle horizontal 20cm elevation reference bands across side plate (0m -> 1.65m)
  for (let row = 0; row < 8; row++) {
    const ry = 256 + row * 32;
    ctx.fillStyle = row % 2 === 0 ? 'rgba(30,41,59,0.22)' : 'rgba(254,240,138,0.14)';
    ctx.fillRect(0, ry, w, 32);
    ctx.fillStyle = 'rgba(15,23,42,0.35)';
    ctx.fillRect(0, ry, w, 2);
  }
  // Structural welded steel diagonal truss ribs
  ctx.strokeStyle = '#78350f';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 261, w - 10, 246);
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const x0 = i * 85;
    ctx.moveTo(x0, 506);
    ctx.lineTo(x0 + 42.5, 262);
    ctx.lineTo(x0 + 85, 506);
  }
  ctx.stroke();

  // High-vis yellow/black base caution stripe along bottom edge
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 486, w, 26);
  ctx.fillStyle = '#1e293b';
  for (let sx = -32; sx < w + 32; sx += 36) {
    ctx.beginPath();
    ctx.moveTo(sx, 486);
    ctx.lineTo(sx + 16, 486);
    ctx.lineTo(sx + 4, 512);
    ctx.lineTo(sx - 12, 512);
    ctx.closePath();
    ctx.fill();
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  return new THREE.MeshStandardMaterial({
    map,
    roughness: 0.56,
    metalness: 0.34
  });
}

function createBollardMaterial(): THREE.MeshStandardMaterial {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  // Safety orange powder-coated heavy steel bollard with high-vis reflective yellow collar & dark base collar
  ctx.fillStyle = '#ea580c';
  ctx.fillRect(0, 0, 64, 128);
  // Top steel cap
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, 64, 10);
  // High-visibility reflective yellow/white band
  ctx.fillStyle = '#fde047';
  ctx.fillRect(0, 18, 64, 18);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 24, 64, 6);
  // Lower galvanized steel base flange
  ctx.fillStyle = '#475569';
  ctx.fillRect(0, 108, 64, 20);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({
    map,
    roughness: 0.42,
    metalness: 0.48
  });
}

// ---------------------------------------------------------------------------
// Painted Proving Ground Apron Decals (Lane Headers + High-Res PSI Grid)
// ---------------------------------------------------------------------------

/**
 * Builds the wide asphalt/concrete lane-header decal sheet covering x in [-42, +46], z in [-10, +12.5].
 * Note: Camera faces +Z, so +X is screen-left and +Z is screen-up; ground text rotates 180 deg in canvas space!
 */
function createLaneMarkingsDecalMesh(): THREE.Mesh {
  const xMin = -42;
  const xMax = 60;
  const zMin = -10;
  const zMax = 12.5;
  const width = xMax - xMin; // 102m
  const depth = zMax - zMin; // 22.5m
  const cx = (xMin + xMax) * 0.5;
  const cz = (zMin + zMax) * 0.5;

  const cw = 2048;
  const ch = 512;
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, cw, ch);

  const toX = (wx: number) => ((wx - xMin) / width) * cw;
  const toY = (wz: number) => ((wz - zMin) / depth) * ch;
  const pxPerMeterX = cw / width;
  const pxPerMeterZ = ch / depth;

  const drawWorldRect = (wx0: number, wz0: number, wx1: number, wz1: number, fill: string) => {
    const x0 = Math.min(toX(wx0), toX(wx1));
    const x1 = Math.max(toX(wx0), toX(wx1));
    const y0 = Math.min(toY(wz0), toY(wz1));
    const y1 = Math.max(toY(wz0), toY(wz1));
    ctx.fillStyle = fill;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  };

  // Helper to draw upright text readable when looking toward +Z!
  const drawUprightText = (
    text: string,
    wx: number,
    wz: number,
    font: string,
    color: string
  ) => {
    ctx.save();
    ctx.translate(toX(wx), toY(wz));
    ctx.rotate(Math.PI);
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };

  // Perimeter yellow/white staging apron boundary lines
  drawWorldRect(xMin + 0.5, zMin + 0.4, xMax - 0.5, zMin + 0.72, 'rgba(245, 194, 42, 0.85)');
  drawWorldRect(xMin + 0.5, zMax - 0.45, xMax - 0.5, zMax - 0.15, 'rgba(248, 250, 252, 0.85)');

  // Dashed lane divider lines between the main lanes
  const dividers = [-24, -8, 8, 22.5, 31.25, 40.25, 48.75];
  for (const dx of dividers) {
    for (let z = -8.5; z < 11.8; z += 2.2) {
      drawWorldRect(dx - 0.11, z, dx + 0.11, Math.min(11.8, z + 1.25), 'rgba(248, 250, 252, 0.62)');
    }
  }

  // Painted lane headers, center wheel tracks & forward direction chevrons
  const lanes: Array<{ x: number; num: string; title: string; accent: string; sub: string; halfBox?: number }> = [
    { x: 0, num: '01', title: '01 KAYA', accent: '#f59e0b', sub: 'ROCK CRAWL • 22 KAYA' },
    { x: 16, num: '02', title: '02 KÜTÜK', accent: '#fb923c', sub: 'KÜTÜK & BETON BASAMAK' },
    { x: -16, num: '03', title: '03 ARTİKÜLASYON', accent: '#38bdf8', sub: 'ÇAPRAZ MOGUL ±42 CM' },
    { x: -32, num: '04', title: '04 RTI RAMPA', accent: '#facc15', sub: '22° TEK TEKER FLEX' },
    { x: LANE_05A_MUD.cx, num: '05A', title: '05A ÇAMUR', accent: '#a3e635', sub: 'YAPIŞKAN KİL • DERİN İZ', halfBox: 3.9 },
    { x: LANE_05B_BOG.cx, num: '05B', title: '05B BATAKLIK', accent: '#f97316', sub: 'ÇOK CIVIK • ZEMİN GÖÇER!', halfBox: 4.1 },
    { x: LANE_05C_SAND.cx, num: '05C', title: '05C DERİN KUM', accent: '#eab308', sub: '8–14 PSI YÜZME TESTİ', halfBox: 3.9 },
    { x: LANE_05D_SNOW.cx, num: '05D', title: '05D KAR', accent: '#bae6fd', sub: 'DERİN KAR • 4L / DİF. KİLİT', halfBox: 4.3 }
  ];

  for (const lane of lanes) {
    const hb = lane.halfBox ?? 5.2;
    // Lane side guide stripes (±2.4m around lane center)
    drawWorldRect(lane.x - 2.45, 2.5, lane.x - 2.27, 12.1, 'rgba(248, 250, 252, 0.55)');
    drawWorldRect(lane.x + 2.27, 2.5, lane.x + 2.45, 12.1, 'rgba(248, 250, 252, 0.55)');

    // High-contrast dark asphalt stencil backing bar for crisp white/yellow typography
    drawWorldRect(lane.x - hb, 8.6, lane.x + hb, 11.65, 'rgba(28, 32, 38, 0.65)');
    drawWorldRect(lane.x - hb, 11.48, lane.x + hb, 11.65, lane.accent);

    // Main lane stencil title
    drawUprightText(lane.title, lane.x, 10.45, '900 28px Segoe UI, Arial, sans-serif', '#f8fafc');
    drawUprightText(lane.sub, lane.x, 9.25, '700 14px Segoe UI, Arial, sans-serif', lane.accent);

    // Forward directional chevron arrow ahead of spawn bay (pointing +Z)
    ctx.save();
    ctx.translate(toX(lane.x), toY(5.6));
    ctx.rotate(Math.PI);
    ctx.fillStyle = 'rgba(250, 204, 21, 0.78)';
    ctx.beginPath();
    ctx.moveTo(0, -1.25 * pxPerMeterZ);
    ctx.lineTo(-1.1 * pxPerMeterX, 0.55 * pxPerMeterZ);
    ctx.lineTo(-0.45 * pxPerMeterX, 0.55 * pxPerMeterZ);
    ctx.lineTo(0, -0.25 * pxPerMeterZ);
    ctx.lineTo(0.45 * pxPerMeterX, 0.55 * pxPerMeterZ);
    ctx.lineTo(1.1 * pxPerMeterX, 0.55 * pxPerMeterZ);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Dedicated high-vis yellow alignment track straight onto the single-side 22 deg RTI Ramp (x = -31.19!)
  drawWorldRect(-31.72, 4.0, -31.56, 12.2, 'rgba(250, 204, 21, 0.92)');
  drawWorldRect(-30.82, 4.0, -30.66, 12.2, 'rgba(250, 204, 21, 0.92)');
  drawWorldRect(-31.26, 4.0, -31.12, 12.2, 'rgba(248, 250, 252, 0.75)');

  // Proving ground header banner behind spawn pad
  drawUprightText(
    'TERRA 4×4  •  SÜSPANSİYON & LASTİK TEST PİSTİ',
    0,
    -7.4,
    '800 30px Segoe UI, Arial, sans-serif',
    'rgba(248, 250, 252, 0.78)'
  );

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  const geo = new THREE.PlaneGeometry(width, depth);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    transparent: true,
    roughness: 0.88,
    metalness: 0.02,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2
  });
  const mesh = new THREE.Mesh(geo, weatherSurface(mat, 'road'));
  mesh.position.set(cx, 0.005, cz);
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Razor-sharp 1cm/px calibration metric grid directly under the 'pad' spawn (0, 0)
 * so you can visually measure tire contact patch, PSI squat, and steering lock!
 */
function createPsiCalibrationPadDecalMesh(): THREE.Mesh {
  const padW = 9.0; // x in [-4.5, +4.5]
  const padD = 10.0; // z in [-5.0, +5.0]
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const toX = (wx: number) => ((wx + padW * 0.5) / padW) * size;
  const toY = (wz: number) => ((wz + padD * 0.5) / padD) * size;

  // Crisp outer yellow test bay box
  ctx.strokeStyle = 'rgba(250, 204, 21, 0.92)';
  ctx.lineWidth = 10;
  ctx.strokeRect(18, 18, size - 36, size - 36);

  // Subtle 0.25m minor metric grid + 1.0m major metric grid
  for (let gx = -4.0; gx <= 4.001; gx += 0.25) {
    const isMajor = Math.abs(gx - Math.round(gx)) < 0.01;
    ctx.strokeStyle = isMajor ? 'rgba(248, 250, 252, 0.42)' : 'rgba(248, 250, 252, 0.14)';
    ctx.lineWidth = isMajor ? 3 : 1.5;
    const px = toX(gx);
    ctx.beginPath();
    ctx.moveTo(px, 24);
    ctx.lineTo(px, size - 24);
    ctx.stroke();
  }
  for (let gz = -4.5; gz <= 4.501; gz += 0.25) {
    const isMajor = Math.abs(gz - Math.round(gz)) < 0.01;
    ctx.strokeStyle = isMajor ? 'rgba(248, 250, 252, 0.42)' : 'rgba(248, 250, 252, 0.14)';
    ctx.lineWidth = isMajor ? 3 : 1.5;
    const py = toY(gz);
    ctx.beginPath();
    ctx.moveTo(24, py);
    ctx.lineTo(size - 24, py);
    ctx.stroke();
  }

  // Exact pickup wheel-track alignment bands at x = ±0.81m (width 0.30m)
  for (const tx of [-0.81, 0.81]) {
    const x0 = toX(tx - 0.16);
    const x1 = toX(tx + 0.16);
    ctx.fillStyle = 'rgba(250, 204, 21, 0.22)';
    ctx.fillRect(x0, toY(-3.2), x1 - x0, toY(3.2) - toY(-3.2));
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
    ctx.lineWidth = 3;
    ctx.strokeRect(x0, toY(-3.2), x1 - x0, toY(3.2) - toY(-3.2));
  }

  // Front & rear axle reference crossbars (z = +1.44m and -1.83m)
  for (const az of [1.44, -1.83]) {
    const py = toY(az);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(toX(-2.4), py);
    ctx.lineTo(toX(2.4), py);
    ctx.stroke();
  }

  // Upright calibration labels
  const drawLabel = (text: string, wx: number, wz: number, font: string, color: string) => {
    ctx.save();
    ctx.translate(toX(wx), toY(wz));
    ctx.rotate(Math.PI);
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 0);
    ctx.restore();
  };

  drawLabel('00 PSI & KALİBRASYON', 0, 4.15, '900 38px Segoe UI, sans-serif', '#facc15');
  drawLabel('12 PSI ↔ 38 PSI  •  LASTİK EZİLME ÖLÇÜM ALANI', 0, -4.15, '700 22px Segoe UI, sans-serif', '#f8fafc');
  drawLabel('ÖN AKS', 2.95, 1.44, '700 20px monospace', '#7dd3fc');
  drawLabel('ARKA AKS', 2.95, -1.83, '700 20px monospace', '#7dd3fc');

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;

  const geo = new THREE.PlaneGeometry(padW, padD);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    transparent: true,
    roughness: 0.86,
    metalness: 0.02,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3
  });
  const mesh = new THREE.Mesh(geo, weatherSurface(mat, 'road'));
  mesh.position.set(0, 0.007, 0);
  mesh.receiveShadow = true;
  return mesh;
}

// ---------------------------------------------------------------------------
// Exact 1:1 Merged Geometry Builders (< 14 Draw Calls Total!)
// ---------------------------------------------------------------------------

/**
 * Builds ALL 22 sculpted boulders & sharp-crested rock slabs into ONE merged BufferGeometry.
 * Every single vertex Y is sampled directly from evalRockHeight() using a concentric disk grid
 * that puts an exact edge line along sharp ridge crests (nv = 0) -> < 2mm visual-to-physics error!
 */
function buildMergedSculptedRocksGeometry(rocks: readonly SculptedRockDef[]): THREE.BufferGeometry {
  const segs = 24; // 24x24 rim-clustered elliptical disk + 1 outer skirt ring -> ultra-crisp <3mm match!
  const gridN = segs + 1;
  const skirtCount = segs * 4;
  const vertsPerRock = gridN * gridN + skirtCount;
  const trisPerRock = segs * segs * 2 + skirtCount * 2;

  const totalVerts = rocks.length * vertsPerRock;
  const totalIndices = rocks.length * trisPerRock * 3;

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);
  const indices = new Uint32Array(totalIndices);

  let vBase = 0;
  let iOff = 0;
  const eps = 0.02;
  const rimWarp = 0.35;

  for (const rock of rocks) {
    // Subtle mineral hue variation per boulder (warm sandstone, cool granite, dark alpine slate)
    const tintR = 0.88 + hash2(rock.id, 1, 701) * 0.22;
    const tintG = 0.88 + hash2(rock.id, 2, 709) * 0.20;
    const tintB = 0.86 + hash2(rock.id, 3, 719) * 0.20;

    // 1. Exact analytical top surface vertices on concentric rim-refined squircle-to-disk map
    for (let iz = 0; iz <= segs; iz++) {
      const tLin = (iz / segs) * 2.0 - 1.0; // -1..+1 (iz=segs/2 -> t=0 exact ridge crest!)
      const t = tLin * (1 - rimWarp) + Math.sin(tLin * Math.PI * 0.5) * rimWarp;
      for (let ix = 0; ix <= segs; ix++) {
        const sLin = (ix / segs) * 2.0 - 1.0; // -1..+1
        const s = sLin * (1 - rimWarp) + Math.sin(sLin * Math.PI * 0.5) * rimWarp;
        const nu = s * Math.sqrt(Math.max(0, 1.0 - 0.5 * t * t));
        const nv = t * Math.sqrt(Math.max(0, 1.0 - 0.5 * s * s));

        const lu = nu * rock.rx;
        const lv = nv * rock.rz;
        const wx = rock.cx + lu * rock.cosY - lv * rock.sinY;
        const wz = rock.cz + lu * rock.sinY + lv * rock.cosY;

        const isEdge = ix === 0 || ix === segs || iz === 0 || iz === segs;
        const hRaw = isEdge ? rock.baseY : evalRockHeight(rock, wx, wz);
        const wy = Number.isFinite(hRaw) ? hRaw : rock.baseY;

        // Analytical finite-difference normal strictly matching evalRockHeight
        const hxP = evalRockHeight(rock, wx + eps, wz);
        const hxM = evalRockHeight(rock, wx - eps, wz);
        const hzP = evalRockHeight(rock, wx, wz + eps);
        const hzM = evalRockHeight(rock, wx, wz - eps);
        const yxP = Number.isFinite(hxP) ? hxP : rock.baseY;
        const yxM = Number.isFinite(hxM) ? hxM : rock.baseY;
        const yzP = Number.isFinite(hzP) ? hzP : rock.baseY;
        const yzM = Number.isFinite(hzM) ? hzM : rock.baseY;
        const dHx = (yxP - yxM) / (2 * eps);
        const dHz = (yzP - yzM) / (2 * eps);
        const invN = 1.0 / Math.hypot(dHx, 1.0, dHz);

        const vIdx = vBase + iz * gridN + ix;
        positions[vIdx * 3] = wx;
        positions[vIdx * 3 + 1] = wy;
        positions[vIdx * 3 + 2] = wz;

        normals[vIdx * 3] = -dHx * invN;
        normals[vIdx * 3 + 1] = invN;
        normals[vIdx * 3 + 2] = -dHz * invN;

        uvs[vIdx * 2] = (nu * 0.5 + 0.5) * Math.max(1.0, rock.rx);
        uvs[vIdx * 2 + 1] = (nv * 0.5 + 0.5) * Math.max(1.0, rock.rz);

        // Contact AO near ground rim + subtle sunlit highlight on peak crest
        const heightRatio = clamp((wy - rock.baseY) / Math.max(0.05, rock.height), 0, 1);
        const ao = 0.68 + heightRatio * 0.36;
        colors[vIdx * 3] = clamp(tintR * ao, 0, 1.15);
        colors[vIdx * 3 + 1] = clamp(tintG * ao, 0, 1.15);
        colors[vIdx * 3 + 2] = clamp(tintB * ao, 0, 1.15);
      }
    }

    // Top surface triangles
    for (let iz = 0; iz < segs; iz++) {
      for (let ix = 0; ix < segs; ix++) {
        const a = vBase + iz * gridN + ix;
        const b = a + 1;
        const c = a + gridN;
        const d = c + 1;
        // Ensure upward-facing CCW winding (+X right, +Z forward -> a, c, b and b, c, d)
        indices[iOff++] = a;
        indices[iOff++] = c;
        indices[iOff++] = b;
        indices[iOff++] = b;
        indices[iOff++] = c;
        indices[iOff++] = d;
      }
    }

    // 2. Ground-buried perimeter skirt (-0.06m) so boulders anchor seamlessly into gravel bed
    const rimVerts: number[] = [];
    for (let ix = 0; ix < segs; ix++) rimVerts.push(vBase + ix); // top edge iz=0
    for (let iz = 0; iz < segs; iz++) rimVerts.push(vBase + iz * gridN + segs); // right edge ix=segs
    for (let ix = segs; ix > 0; ix--) rimVerts.push(vBase + segs * gridN + ix); // bottom edge iz=segs
    for (let iz = segs; iz > 0; iz--) rimVerts.push(vBase + iz * gridN); // left edge ix=0

    const skirtStart = vBase + gridN * gridN;
    for (let k = 0; k < rimVerts.length; k++) {
      const rv = rimVerts[k];
      const sv = skirtStart + k;
      positions[sv * 3] = positions[rv * 3];
      positions[sv * 3 + 1] = rock.baseY - 0.06;
      positions[sv * 3 + 2] = positions[rv * 3 + 2];
      normals[sv * 3] = normals[rv * 3];
      normals[sv * 3 + 1] = 0.2;
      normals[sv * 3 + 2] = normals[rv * 3 + 2];
      uvs[sv * 2] = uvs[rv * 2];
      uvs[sv * 2 + 1] = uvs[rv * 2 + 1];
      colors[sv * 3] = tintR * 0.55;
      colors[sv * 3 + 1] = tintG * 0.55;
      colors[sv * 3 + 2] = tintB * 0.55;
    }
    for (let k = 0; k < rimVerts.length; k++) {
      const kNext = (k + 1) % rimVerts.length;
      const r0 = rimVerts[k];
      const r1 = rimVerts[kNext];
      const s0 = skirtStart + k;
      const s1 = skirtStart + kNext;
      indices[iOff++] = r0;
      indices[iOff++] = r1;
      indices[iOff++] = s0;
      indices[iOff++] = r1;
      indices[iOff++] = s1;
      indices[iOff++] = s0;
    }

    vBase += vertsPerRock;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  return geo;
}

/**
 * Builds ALL 6 hardwood timber logs into ONE merged BufferGeometry using exact
 * horizontal cylinder math matching evalLogHeight() to < 1mm!
 */
function buildMergedTimberLogsGeometry(logs: readonly TimberLogDef[]): THREE.BufferGeometry {
  const radialSegs = 32; // chord error on R=0.34m is < 1.6mm!
  const posArr: number[] = [];
  const normArr: number[] = [];
  const uvArr: number[] = [];
  const idxArr: number[] = [];

  for (const log of logs) {
    const halfLen = log.length * 0.5;
    const sideStart = posArr.length / 3;

    // Cylindrical bark wall (2 rings: lu = -halfLen and +halfLen, UV v in [0.52, 0.98] -> top half of canvas)
    for (let ring = 0; ring <= 1; ring++) {
      const lu = ring === 0 ? -halfLen : halfLen;
      const uTex = ring === 0 ? 0 : log.length * 0.45;
      for (let i = 0; i <= radialSegs; i++) {
        const theta = (i / radialSegs) * Math.PI * 2.0;
        const lv = Math.cos(theta) * log.radius;
        const ly = log.cy + Math.sin(theta) * log.radius;

        const wx = log.cx + lu * log.cosY - lv * log.sinY;
        const wz = log.cz + lu * log.sinY + lv * log.cosY;

        const nLv = Math.cos(theta);
        const nLy = Math.sin(theta);
        const nx = -nLv * log.sinY;
        const ny = nLy;
        const nz = nLv * log.cosY;

        posArr.push(wx, ly, wz);
        normArr.push(nx, ny, nz);
        // Note: CanvasTexture flipY=true -> top half of canvas (y=0..127) corresponds to UV v in [0.51..0.99]
        uvArr.push(uTex, 0.52 + (i / radialSegs) * 0.46);
      }
    }

    const ringStride = radialSegs + 1;
    for (let i = 0; i < radialSegs; i++) {
      const a = sideStart + i;
      const b = a + 1;
      const c = a + ringStride;
      const d = c + 1;
      // Verify outward winding: ring0 (-halfLen) -> ring1 (+halfLen), theta increasing CCW from +V toward +Y
      idxArr.push(a, c, b, b, c, d);
    }

    // Sawn timber end caps (UV in lower half of canvas: v in [0.02..0.48], concentric rings!)
    for (const side of [-1, 1] as const) {
      const lu = side * halfLen;
      const centerIdx = posArr.length / 3;
      const cxW = log.cx + lu * log.cosY;
      const czW = log.cz + lu * log.sinY;
      const enx = side * log.cosY;
      const enz = side * log.sinY;

      posArr.push(cxW, log.cy, czW);
      normArr.push(enx, 0, enz);
      uvArr.push(0.5, 0.25);

      for (let i = 0; i <= radialSegs; i++) {
        const theta = (i / radialSegs) * Math.PI * 2.0;
        const lv = Math.cos(theta) * log.radius;
        const ly = log.cy + Math.sin(theta) * log.radius;
        const wx = log.cx + lu * log.cosY - lv * log.sinY;
        const wz = log.cz + lu * log.sinY + lv * log.cosY;
        posArr.push(wx, ly, wz);
        normArr.push(enx, 0, enz);
        uvArr.push(0.5 + Math.cos(theta) * 0.44, 0.25 + Math.sin(theta) * 0.22);
      }

      for (let i = 0; i < radialSegs; i++) {
        const r0 = centerIdx + 1 + i;
        const r1 = centerIdx + 2 + i;
        if (side > 0) {
          idxArr.push(centerIdx, r1, r0);
        } else {
          idxArr.push(centerIdx, r0, r1);
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normArr, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
  geo.setIndex(idxArr);
  return geo;
}

/**
 * Builds ALL precision concrete curbs & washboard steps into ONE merged BufferGeometry.
 * Exact trapezoidal prism vertices match evalCurbHeight() to 0.000m!
 */
function buildMergedConcreteCurbsGeometry(curbs: readonly ConcreteCurbDef[]): THREE.BufferGeometry {
  const posArr: number[] = [];
  const normArr: number[] = [];
  const uvArr: number[] = [];
  const idxArr: number[] = [];

  const pushQuad = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number],
    n: [number, number, number],
    uv0: [number, number],
    uv1: [number, number],
    uv2: [number, number],
    uv3: [number, number]
  ) => {
    const base = posArr.length / 3;
    posArr.push(...p0, ...p1, ...p2, ...p3);
    normArr.push(...n, ...n, ...n, ...n);
    uvArr.push(...uv0, ...uv1, ...uv2, ...uv3);
    idxArr.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  for (const c of curbs) {
    const hw = c.width * 0.5;
    const ht = c.topDepth * 0.5;
    const hb = ht + c.bevel;
    const y0 = c.baseY - 0.02; // tiny base anchor into apron
    const yGround = c.baseY;
    const yTop = c.baseY + c.height;

    const toW = (lu: number, ly: number, lv: number): [number, number, number] => [
      c.cx + lu * c.cosY - lv * c.sinY,
      ly,
      c.cz + lu * c.sinY + lv * c.cosY
    ];

    // Top flat concrete face (UV top half: v in [0.54, 0.96])
    const tFL = toW(-hw, yTop, -ht);
    const tFR = toW(+hw, yTop, -ht);
    const tRR = toW(+hw, yTop, +ht);
    const tRL = toW(-hw, yTop, +ht);
    pushQuad(tFL, tRL, tRR, tFR, [0, 1, 0], [0, 0.55], [0, 0.95], [c.width * 0.4, 0.95], [c.width * 0.4, 0.55]);

    // Front bevel ramp (lv from -hb to -ht, UV bottom half: hazard stripes v in [0.05, 0.45])
    const bFL = toW(-hw, yGround, -hb);
    const bFR = toW(+hw, yGround, -hb);
    const fLen = Math.hypot(c.height, c.bevel);
    const fn: [number, number, number] = [
      (c.sinY * c.height) / fLen,
      c.bevel / fLen,
      (-c.cosY * c.height) / fLen
    ];
    pushQuad(bFL, tFL, tFR, bFR, fn, [0, 0.05], [0, 0.45], [c.width * 0.55, 0.45], [c.width * 0.55, 0.05]);

    // Rear bevel ramp (lv from +ht to +hb)
    const bRL = toW(-hw, yGround, +hb);
    const bRR = toW(+hw, yGround, +hb);
    const rn: [number, number, number] = [
      (-c.sinY * c.height) / fLen,
      c.bevel / fLen,
      (c.cosY * c.height) / fLen
    ];
    pushQuad(tRL, bRL, bRR, tRR, rn, [0, 0.45], [0, 0.05], [c.width * 0.55, 0.05], [c.width * 0.55, 0.45]);

    // Left end cap (-hw, outward normal = -U)
    const ln: [number, number, number] = [-c.cosY, 0, -c.sinY];
    pushQuad(
      toW(-hw, y0, -hb),
      toW(-hw, y0, +hb),
      tRL,
      tFL,
      ln,
      [0, 0.55],
      [1, 0.55],
      [0.8, 0.95],
      [0.2, 0.95]
    );

    // Right end cap (+hw, outward normal = +U)
    const rightN: [number, number, number] = [c.cosY, 0, c.sinY];
    pushQuad(
      toW(+hw, y0, +hb),
      toW(+hw, y0, -hb),
      tFR,
      tRR,
      rightN,
      [0, 0.55],
      [1, 0.55],
      [0.8, 0.95],
      [0.2, 0.95]
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normArr, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
  geo.setIndex(idxArr);
  return geo;
}

/**
 * Builds the exact 22-degree RTI Flex Ramp wedge mesh matching evalRampHeight() to 0.000m!
 */
function buildRtiRampMesh(ramp: RtiRampDef): THREE.Mesh {
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  const pushQuad = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number],
    n: [number, number, number],
    uv0: [number, number],
    uv1: [number, number],
    uv2: [number, number],
    uv3: [number, number]
  ) => {
    const b = pos.length / 3;
    pos.push(...p0, ...p1, ...p2, ...p3);
    norm.push(...n, ...n, ...n, ...n);
    uv.push(...uv0, ...uv1, ...uv2, ...uv3);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };

  const pushTri = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    n: [number, number, number],
    uv0: [number, number],
    uv1: [number, number],
    uv2: [number, number]
  ) => {
    const b = pos.length / 3;
    pos.push(...p0, ...p1, ...p2);
    norm.push(...n, ...n, ...n);
    uv.push(...uv0, ...uv1, ...uv2);
    idx.push(b, b + 1, b + 2);
  };

  const x0 = ramp.xMin;
  const x1 = ramp.xMax;
  const z0 = ramp.zStart;
  const z1 = ramp.zTopStart;
  const z2 = ramp.zStopStart;
  const z3 = ramp.zEnd;
  const y0 = ramp.baseY;
  const yTop = ramp.baseY + ramp.height;
  const yStop = yTop + ramp.stopHeight;

  // 1. Sloped 22 deg anti-slip steel deck (UV top half: v in [0.51, 0.99])
  pushQuad(
    [x0, y0, z0],
    [x0, yTop, z1],
    [x1, yTop, z1],
    [x1, y0, z0],
    [0, ramp.cosAngle, -ramp.sinAngle],
    [0, 0.51],
    [0.85, 0.51],
    [0.85, 0.99],
    [0, 0.99]
  );

  // 2. Flat top plateau (z1 -> z2)
  pushQuad(
    [x0, yTop, z1],
    [x0, yTop, z2],
    [x1, yTop, z2],
    [x1, yTop, z1],
    [0, 1, 0],
    [0.85, 0.51],
    [0.97, 0.51],
    [0.97, 0.99],
    [0.85, 0.99]
  );

  // 3. Raised wheel-stop bar at rear of top deck (z2 -> z3)
  const stopRiseZ = Math.min(z3, z2 + 0.08);
  const snLen = Math.hypot(0.08, ramp.stopHeight);
  pushQuad(
    [x0, yTop, z2],
    [x0, yStop, stopRiseZ],
    [x1, yStop, stopRiseZ],
    [x1, yTop, z2],
    [0, 0.08 / snLen, -ramp.stopHeight / snLen],
    [0.95, 0.51],
    [0.98, 0.51],
    [0.98, 0.99],
    [0.95, 0.99]
  );
  pushQuad(
    [x0, yStop, stopRiseZ],
    [x0, yStop, z3],
    [x1, yStop, z3],
    [x1, yStop, stopRiseZ],
    [0, 1, 0],
    [0.98, 0.51],
    [1.0, 0.51],
    [1.0, 0.99],
    [0.98, 0.99]
  );

  // 4. Vertical back bulkhead plate (z3)
  pushQuad(
    [x1, y0, z3],
    [x1, yStop, z3],
    [x0, yStop, z3],
    [x0, y0, z3],
    [0, 0, 1],
    [0, 0.02],
    [0, 0.48],
    [0.35, 0.48],
    [0.35, 0.02]
  );

  // 5. Left side truss steel wall (+X = x1, visible from suspension wheel camera!)
  pushTri(
    [x1, y0, z0],
    [x1, yTop, z1],
    [x1, y0, z1],
    [1, 0, 0],
    [0.02, 0.02],
    [0.82, 0.48],
    [0.82, 0.02]
  );
  pushQuad(
    [x1, y0, z1],
    [x1, yTop, z1],
    [x1, yTop, z3],
    [x1, y0, z3],
    [1, 0, 0],
    [0.82, 0.02],
    [0.82, 0.48],
    [0.98, 0.48],
    [0.98, 0.02]
  );
  // Close the 13cm wheel-stop side wall cap on +X (z2..z3, yTop..yStop)
  pushTri(
    [x1, yTop, z2],
    [x1, yStop, stopRiseZ],
    [x1, yTop, stopRiseZ],
    [1, 0, 0],
    [0.95, 0.44],
    [0.97, 0.48],
    [0.97, 0.44]
  );
  pushQuad(
    [x1, yTop, stopRiseZ],
    [x1, yStop, stopRiseZ],
    [x1, yStop, z3],
    [x1, yTop, z3],
    [1, 0, 0],
    [0.97, 0.44],
    [0.97, 0.48],
    [0.99, 0.48],
    [0.99, 0.44]
  );

  // 6. Right side truss steel wall (-X = x0)
  pushTri(
    [x0, y0, z0],
    [x0, y0, z1],
    [x0, yTop, z1],
    [-1, 0, 0],
    [0.02, 0.02],
    [0.82, 0.02],
    [0.82, 0.48]
  );
  pushQuad(
    [x0, y0, z1],
    [x0, y0, z3],
    [x0, yTop, z3],
    [x0, yTop, z1],
    [-1, 0, 0],
    [0.82, 0.02],
    [0.98, 0.02],
    [0.98, 0.48],
    [0.82, 0.48]
  );
  // Close the 13cm wheel-stop side wall cap on -X (z2..z3, yTop..yStop)
  pushTri(
    [x0, yTop, z2],
    [x0, yTop, stopRiseZ],
    [x0, yStop, stopRiseZ],
    [-1, 0, 0],
    [0.95, 0.44],
    [0.97, 0.44],
    [0.97, 0.48]
  );
  pushQuad(
    [x0, yTop, stopRiseZ],
    [x0, yTop, z3],
    [x0, yStop, z3],
    [x0, yStop, stopRiseZ],
    [-1, 0, 0],
    [0.97, 0.44],
    [0.99, 0.44],
    [0.99, 0.48],
    [0.97, 0.48]
  );

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);

  const mesh = new THREE.Mesh(geo, weatherSurface(createRtiRampMaterial()));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Compact side-view metric height ruler board near the PSI calibration pad
 * (x = +3.9, z = +1.4 — clearly visible in wheel camera to gauge PSI tire drop!).
 */
function createCalibrationGaugeBoard(): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 256, 512);

  // Header
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 0, 256, 72);
  ctx.fillStyle = '#0f172a';
  ctx.font = '900 28px Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('PSI / FLEX', 128, 34);
  ctx.font = '700 18px monospace';
  ctx.fillText('ÖLÇÜM CETVELİ', 128, 60);

  // Alternating 10cm yellow/white ruler blocks from 0 cm to 100 cm
  const bottomY = 496;
  const spanPx = 400; // 1.00 m = 400 px
  for (let cm = 0; cm <= 100; cm += 10) {
    const y = bottomY - (cm / 100) * spanPx;
    if (cm < 100) {
      ctx.fillStyle = (cm / 10) % 2 === 0 ? '#facc15' : '#f8fafc';
      ctx.fillRect(16, y - 40, 38, 40);
    }
    ctx.strokeStyle = 'rgba(248,250,252,0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(54, y);
    ctx.lineTo(135, y);
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 22px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`${cm} cm`, 146, y + 7);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;

  const board = new THREE.Mesh(
    new THREE.BoxGeometry(0.65, 1.32, 0.06),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.15 })
  );
  // Placed directly behind the Front-Left tire in front_wheel camera view, facing +X!
  board.position.set(-2.6, 0.66, 1.44);
  board.rotation.y = Math.PI * 0.5;
  board.castShadow = true;
  board.receiveShadow = true;
  return board;
}

/** Rolling meadow, foothills and a ridge line around the arena, in the same material as the arena floor. */
function framingHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const far = smoothstep(95, 260, r), ridge = smoothstep(280, 760, r);
  const n = valueNoise(x * 0.011 + 31, z * 0.011 + 17) + valueNoise(x * 0.027, z * 0.027 + 5) * 0.4;
  const crag = 1 - Math.abs(valueNoise(x * 0.0062 + 70, z * 0.0062 + 12) * 2 - 1);
  const crag2 = 1 - Math.abs(valueNoise(x * 0.017 + 9, z * 0.017 + 88) * 2 - 1);
  const crag3 = 1 - Math.abs(valueNoise(x * 0.041 + 51, z * 0.041 + 23) * 2 - 1);
  // Broad ridges carry the finer ones, so the skyline is broken up without turning into single spikes.
  return far * (n * 13 - 3) + ridge * (crag * 84 + crag * crag2 * 40 + crag2 * crag3 * 16 + 8);
}

function buildFramingLandscape(ground: GroundTextures): THREE.Mesh {
  const spokes = 320;
  const radii = [0, 6, 14, 26, 42, 62, 88, 118, 150, 184, 220, 256, 292, 328, 364, 400, 436, 472, 508, 546, 586, 630, 680, 750];
  const rows = radii.length;
  const pos = new Float32Array((spokes + 1) * rows * 3);
  const wa = new Uint8Array((spokes + 1) * rows * 4), wb = new Uint8Array((spokes + 1) * rows * 4), wx = new Uint8Array((spokes + 1) * rows * 2);
  const idx: number[] = [];
  for (let i = 0; i <= spokes; i++) {
    const a = ((i % spokes) / spokes) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    const edge = 90 / Math.max(Math.abs(ca), Math.abs(sa));
    for (let j = 0; j < rows; j++) {
      const r = edge + radii[j], x = ca * r, z = sa * r, v = i * rows + j;
      const berm = evalPerimeterBermHeight(ca * edge, sa * edge) + evalSnowfieldHeight(ca * edge, sa * edge);
      const y = berm * (1 - smoothstep(0, 60, radii[j])) + framingHeight(x, z) * smoothstep(0, 40, radii[j]);
      pos.set([x, y - (j === 0 ? 0.03 : 0), z], v * 3);
      const n = valueNoise(x * 0.03, z * 0.03);
      const snow = Math.max(evalSnowWeight(ca * edge, sa * edge) * (1 - smoothstep(20, 120, radii[j])), smoothstep(96, 138, y + n * 30));
      const grass = smoothstep(0.25, 0.6, n) * (1 - snow), litter = (1 - snow) * 0.25;
      wa.set([(1 - grass) * (1 - snow) * 170, grass * 255, 0, 0], v * 4);
      wb.set([0, 0, 0, 255], v * 4);
      wx.set([litter * 255, snow * 255], v * 2);
      if (i < spokes && j < rows - 1) idx.push(v, v + rows, v + 1, v + 1, v + rows, v + rows + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aBiomeA', new THREE.BufferAttribute(wa, 4, true));
  geo.setAttribute('aBiomeB', new THREE.BufferAttribute(wb, 4, true));
  geo.setAttribute('aExtra', new THREE.BufferAttribute(wx, 2, true));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  if (geo.attributes.normal.getY(rows * 4 + 3) < 0) {
    for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]];
    geo.setIndex(idx);
    geo.computeVertexNormals();
  }
  return new THREE.Mesh(geo, createGroundMaterial('chunk', ground));
}

// ---------------------------------------------------------------------------
// ProvingGroundWorld — Millimeter-Accurate Analytical Testing Proving Ground
// ---------------------------------------------------------------------------

export class ProvingGroundWorld implements HeightQueryWorld {
  readonly mapId = 'proving_ground' as const;
  readonly size = 180; // 180m x 180m high-resolution proving ground (270x270 -> exact 0.6667m spacing!)
  readonly halfSize = 96; // Keeps vehicle CG clamp (halfSize - 10 = 86m) + tires strictly inside ±89.5m core berm!
  readonly coreHalfSize = 90;
  readonly segments = 270;

  readonly group = new THREE.Group();
  readonly mesh: THREE.Mesh;
  readonly geometry: THREE.BufferGeometry;
  readonly baseHeights: Float32Array;
  readonly rutGrid: Float32Array;
  readonly surfaceGrid: Uint8Array;
  readonly soilPatch: DeformableSoilPatch;
  readonly trackEngine: TireTrackTextureEngine;

  readonly rocks: SculptedRockDef[] = [];
  readonly logs: TimberLogDef[] = [];
  readonly curbs: ConcreteCurbDef[] = [];
  readonly rtiRamp: RtiRampDef;
  readonly winchAnchors: WinchAnchor[] = [];
  private readonly obstacles: Obstacle[] = [];
  /** Rutted snow around the vehicle on the open snowfield, where the fixed lanes end */
  private readonly snowField: NearGround;
  private snowFieldOn = false;
  private readonly plainMat: THREE.Material;
  private readonly cutMat: THREE.Material;

  private biomeBAttr!: THREE.BufferAttribute;
  private dirtyRutVertices = false;
  private sceneHandle: ProvingGroundSceneHandle | null = null;

  // Scratch vectors to avoid per-query GC allocations inside 120Hz tire solver
  private readonly _tmpNorm = new THREE.Vector3();

  private static readonly SURFACE_LIST: SurfaceType[] = [
    'packed_dirt',
    'gravel',
    'mud',
    'sand',
    'snow',
    'rock',
    'water_bed',
    'grass'
  ];

  readonly spawns: Record<string, ProvingGroundSpawn> = {
    pad: {
      id: 'pad',
      nameTr: 'Düz Zemin & Basınç (PSI) Testi',
      x: 0,
      z: 0,
      headingRad: 0
    },
    rocks: {
      id: 'rocks',
      nameTr: 'Kaya Ezilme Parkuru (Rock Bed)',
      x: 0,
      z: 12,
      headingRad: 0
    },
    logs: {
      id: 'logs',
      nameTr: 'Kütük & Basamak Testi (Logs & Curbs)',
      x: 16,
      z: 8,
      headingRad: 0
    },
    moguls: {
      id: 'moguls',
      nameTr: 'Çapraz Artikülasyon Çukurları (Cross-Axle Moguls)',
      x: -16,
      z: 8,
      headingRad: 0
    },
    ramp: {
      id: 'ramp',
      nameTr: 'RTI Artikülasyon Rampası (22° Flex Ramp)',
      x: -32,
      z: 8,
      headingRad: 0
    },
    mud: {
      id: 'mud',
      nameTr: 'Yapışkan Killi Çamur (Derin İz)',
      x: LANE_05A_MUD.cx,
      z: 8,
      headingRad: 0
    },
    bog: {
      id: 'bog',
      nameTr: 'Çok Cıvık Bataklık (Zemin Göçer!)',
      x: LANE_05B_BOG.cx,
      z: 8,
      headingRad: 0
    },
    sand: {
      id: 'sand',
      nameTr: 'Gevşek Derin Kum (8–14 PSI)',
      x: LANE_05C_SAND.cx,
      z: 8,
      headingRad: 0
    },
    snow: {
      id: 'snow',
      nameTr: 'Derin Kar Parkuru (05D)',
      x: LANE_05D_SNOW.cx,
      z: 8,
      headingRad: 0
    },
    snow_hill: {
      id: 'snow_hill',
      nameTr: 'Karlı Tepe & Yayla',
      x: -12,
      z: 58,
      headingRad: 0.72
    }
  };

  constructor(private readonly renderer: THREE.WebGLRenderer, tex: GameTextures) {
    const stride = this.segments + 1;
    const baseVertCount = stride * stride;
    this.baseHeights = new Float32Array(baseVertCount);
    this.rutGrid = new Float32Array(baseVertCount);
    this.surfaceGrid = new Uint8Array(baseVertCount);

    // 1. Define exact analytical test obstacles across all lanes
    this.rtiRamp = this.createRtiRampDef();
    this.initSculptedRocks();
    this.initTimberLogs();
    this.initConcreteCurbs();

    // 2. Build shared PBR textures, 1024x1024 persistent track texture engine & 16.7 cm deformable soft-soil patch
    this.trackEngine = new TireTrackTextureEngine();
    this.soilPatch = new DeformableSoilPatch({ ground: tex.ground, trackEngine: this.trackEngine });
    this.initWinchAnchors();

    // 3. Build main proving ground terrain geometry (skipping coarse quads strictly under DeformableSoilPatch!)
    this.geometry = this.buildTerrainGeometry();
    this.snowField = new NearGround((x, z, out) => this.evalSnowField(x, z, out), FIELD_SNOW_DEPTH);
    this.snowField.material = createGroundMaterial('near', tex.ground, { near: this.snowField.uniforms, region: SNOW_REGION_GLSL });
    this.group.add(this.snowField.mesh);
    // Uploaded while loading instead of inside the first frame.
    renderer.initTexture(tex.ground.albedo);
    renderer.initTexture(tex.ground.normal);
    // A shader that can discard loses early depth rejection, so the one with the cut-out is only used near the snowfield.
    const tracks = { texture: this.trackEngine.texture, bounds: this.trackEngine.boundsUniform };
    this.plainMat = createGroundMaterial('proving', tex.ground, { tracks });
    this.cutMat = createGroundMaterial('proving', tex.ground, { near: this.snowField.uniforms, region: SNOW_REGION_GLSL, tracks });
    this.mesh = new THREE.Mesh(this.geometry, this.plainMat);
    // Never drawn: lets the start-up compile see the second material.
    const spare = new THREE.Mesh(this.geometry, this.cutMat);
    spare.visible = false;
    spare.receiveShadow = true;
    this.group.add(spare);
    this.mesh.renderOrder = 3;
    this.mesh.receiveShadow = true;
    this.group.add(this.mesh);
    this.group.add(this.soilPatch.mesh);

    // 3. Outer framing apron + distant misty alpine hills (2 draw calls, zero trees!)
    this.group.add(buildFramingLandscape(tex.ground));

    // 4. Painted lane markings & razor-sharp 1cm/px PSI calibration grid (2 draw calls)
    this.group.add(createLaneMarkingsDecalMesh());
    this.group.add(createPsiCalibrationPadDecalMesh());

    // 5. All 22 sculpted boulders & sharp-crested rock slabs (1 merged draw call, 1:1 height match!)
    const rocksMesh = new THREE.Mesh(buildMergedSculptedRocksGeometry(this.rocks), createGroundMaterial('rock', tex.ground));
    rocksMesh.castShadow = true;
    rocksMesh.receiveShadow = true;
    this.group.add(rocksMesh);

    // 6. All 6 hardwood timber logs (1 merged draw call, 1:1 exact cylinder match!)
    const logsMesh = new THREE.Mesh(buildMergedTimberLogsGeometry(this.logs), weatherSurface(createHardwoodTimberMaterial()));
    logsMesh.castShadow = true;
    logsMesh.receiveShadow = true;
    this.group.add(logsMesh);

    // 7. All concrete curbs & washboard steps (1 merged draw call, 1:1 exact prism match!)
    const curbsMesh = new THREE.Mesh(buildMergedConcreteCurbsGeometry(this.curbs), weatherSurface(createConcreteCurbMaterial()));
    curbsMesh.castShadow = true;
    curbsMesh.receiveShadow = true;
    this.group.add(curbsMesh);

    // 8. 22 deg Steel/Concrete RTI Articulation Flex Ramp (1 draw call, 1:1 exact wedge match!)
    this.group.add(buildRtiRampMesh(this.rtiRamp));

    // 9. Murky glistening water tables tucked directly underneath Lane 05A Mud (-0.20m) & Lane 05B Soupy Bog (-0.14m)!
    // Wherever tires collapse the bog crust below -0.14m, muddy water automatically pools inside the carved wheel ruts!
    const mudWaterGeo = new THREE.PlaneGeometry(7.2, 33.8);
    mudWaterGeo.rotateX(-Math.PI / 2);
    const mudWaterMat = new THREE.MeshStandardMaterial({
      color: 0x2c1d11,
      roughness: 0.2,
      metalness: 0,
      envMapIntensity: 0.55,
      transparent: true,
      opacity: 0.78,
      depthWrite: false
    });
    const mudWaterMesh = new THREE.Mesh(mudWaterGeo, mudWaterMat);
    mudWaterMesh.position.set(LANE_05A_MUD.cx, SOIL_MUD_WATER_LEVEL, (LANE_05A_MUD.zMin + LANE_05A_MUD.zMax) * 0.5);
    mudWaterMesh.receiveShadow = true;
    this.group.add(mudWaterMesh);

    const bogWaterGeo = new THREE.PlaneGeometry(7.9, 34.0);
    bogWaterGeo.rotateX(-Math.PI / 2);
    const bogWaterMat = new THREE.MeshStandardMaterial({
      color: 0x1c160c,
      roughness: 0.18,
      metalness: 0,
      envMapIntensity: 0.5,
      transparent: true,
      opacity: 0.84,
      depthWrite: false
    });
    const bogWaterMesh = new THREE.Mesh(bogWaterGeo, bogWaterMat);
    bogWaterMesh.position.set(LANE_05B_BOG.cx, BOG_WATER_LEVEL, (LANE_05B_BOG.zMin + LANE_05B_BOG.zMax) * 0.5);
    bogWaterMesh.receiveShadow = true;
    this.group.add(bogWaterMesh);

    // 10. Instanced steel winch recovery bollards (1 draw call!)
    const bollardGeo = new THREE.CylinderGeometry(0.11, 0.13, 1.38, 12);
    const bollardIM = new THREE.InstancedMesh(bollardGeo, weatherSurface(createBollardMaterial()), this.winchAnchors.length);
    bollardIM.castShadow = true;
    bollardIM.receiveShadow = true;
    const dummy = new THREE.Object3D();
    this.winchAnchors.forEach((a, i) => {
      dummy.position.set(a.position.x, a.position.y - 0.36, a.position.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      bollardIM.setMatrixAt(i, dummy.matrix);
    });
    this.group.add(bollardIM);

    // 11. Side-view PSI / suspension height ruler gauge beside calibration pad (1 draw call)
    this.group.add(createCalibrationGaugeBoard());

    // 12. Snow-dusted alpine pine trees framing the North Snowfield & expanded perimeter (1 InstancedMesh draw call!)
    const pine = createPineAssets(renderer, tex.foliage, true);
    const pineCoords: Array<[number, number, number]> = [
      // North snowfield perimeter
      [-74, 78, 1.15], [-64, 82, 1.3], [-52, 81, 1.05], [-38, 83, 1.2], [-26, 80, 1.1],
      [-14, 82, 1.25], [2, 83, 1.1], [24, 82, 1.3], [36, 80, 1.15], [50, 81, 1.2],
      [62, 79, 1.35], [74, 75, 1.1], [79, 64, 1.25], [78, 52, 1.0], [79, 38, 1.15],
      [76, 26, 1.05], [73, 14, 0.95], [68, 60, 1.12], [44, 73, 0.92], [-72, 62, 1.18],
      [-79, 48, 1.08], [-76, 32, 1.14],
      // South & West expanded outer perimeter hills
      [-78, 12, 1.0], [-78, -6, 1.12], [-76, -24, 1.08], [-72, -48, 1.2], [-66, -68, 1.28],
      [-48, -74, 1.12], [-28, -76, 1.0], [-8, -74, 1.16], [14, -76, 1.2], [36, -74, 1.08],
      [56, -70, 1.24], [72, -56, 1.15], [76, -34, 1.05], [74, -14, 0.96], [68, 0, 1.02],
      [-58, -52, 1.05]
    ];
    const d = new THREE.Object3D();
    const trunks = new THREE.InstancedMesh(pine.trunk, pine.trunkMat, pineCoords.length);
    const canopies = new THREE.InstancedMesh(pine.canopy, pine.canopyMat, pineCoords.length);
    pineCoords.forEach(([px, pz, sc], i) => {
      const y = this.evaluateBaseTerrainHeight(px, pz) - 0.2;
      d.position.set(px, y, pz);
      d.rotation.set(0, i * 1.7, 0);
      d.scale.set(sc * 0.85, sc * (0.8 + (i % 3) * 0.12), sc * 0.85);
      d.updateMatrix();
      trunks.setMatrixAt(i, d.matrix);
      canopies.setMatrixAt(i, d.matrix);
      this.obstacles.push({ x: px, z: pz, yMin: y - 1, yMax: y + 8, radius: 0.27 * sc, hx: 0, hz: 0, cos: 1, sin: 0 });
    });
    for (const a of this.winchAnchors) {
      this.obstacles.push({ x: a.position.x, z: a.position.z, yMin: a.position.y - 2, yMax: a.position.y + 0.4, radius: 0.13, hx: 0, hz: 0, cos: 1, sin: 0 });
    }
    trunks.castShadow = canopies.castShadow = true;
    trunks.receiveShadow = canopies.receiveShadow = true;
    // The forest on the surrounding hills only needs cards.
    const forest: THREE.Matrix4[] = [];
    for (let i = 0; i < 2600 && forest.length < 900; i++) {
      const a = hash2(i, 1, 7) * Math.PI * 2, r = 128 + hash2(i, 2, 7) ** 1.4 * 420, x = Math.cos(a) * r, z = Math.sin(a) * r;
      const y = framingHeight(x, z);
      if (valueNoise(x * 0.02 + 3, z * 0.02) < 0.42 || y > 78) continue;
      const sc = 0.75 + hash2(i, 3, 7) * 0.7;
      d.position.set(x, y - 0.8, z);
      d.rotation.set(0, a * 9, 0);
      d.scale.setScalar(sc);
      d.updateMatrix();
      forest.push(d.matrix.clone());
    }
    const cards = new THREE.InstancedMesh(pine.far, pine.farMat, forest.length);
    forest.forEach((m, i) => cards.setMatrixAt(i, m));
    this.group.add(trunks, canopies, cards);
  }

  private createRtiRampDef(): RtiRampDef {
    const angleDeg = 22;
    const angleRad = THREE.MathUtils.degToRad(angleDeg);
    const tanAngle = Math.tan(angleRad);
    const height = 1.65;
    const width = 1.05;
    // Vehicle spawns at x = -32 facing +Z -> FL tire center is at -32 + 0.81 = -31.19!
    const cx = -31.19;
    const zStart = 12.2;
    const zTopStart = zStart + height / tanAngle; // ~16.2839m
    const zStopStart = zTopStart + 0.78;
    const zEnd = zStopStart + 0.18;

    return {
      cx,
      width,
      xMin: cx - width * 0.5,
      xMax: cx + width * 0.5,
      zStart,
      zTopStart,
      zEnd,
      zStopStart,
      baseY: 0,
      height,
      stopHeight: 0.13,
      angleDeg,
      angleRad,
      tanAngle,
      cosAngle: Math.cos(angleRad),
      sinAngle: Math.sin(angleRad)
    };
  }

  private initSculptedRocks(): void {
    // 22 precision-placed sculpted boulders & sharp-crested rock slabs (heights 12cm to 44cm)
    // Arranged in staggered left (+0.81m) & right (-0.81m) pickup tire lines along z = 17..49m!
    const specs: Array<[number, number, number, number, number, number, RockShapeKind, number, number]> = [
      // [cx, cz, rx, rz, height, yaw, shape, crestPower, tiltFactor]
      // Section 1: Solo tire-wrap showcase (Rock #1 sits dead-ahead of FL tire from 'rocks' spawn!)
      [+0.82, 17.2, 0.74, 0.50, 0.16, 0.04, 'ridge', 0.90, 0.0],
      [-0.82, 19.3, 0.78, 0.68, 0.20, -0.15, 'dome', 0.62, 0.0],
      [+0.85, 21.3, 0.86, 0.54, 0.24, 0.25, 'ridge', 0.88, 0.0],
      [-0.84, 23.2, 0.88, 0.78, 0.22, -0.20, 'slab', 0.50, 0.18],
      [+0.36, 24.8, 0.62, 0.52, 0.12, 0.38, 'dome', 0.68, 0.0],

      // Section 2: Staggered articulation & oblique ridge garden
      [+0.92, 26.2, 0.92, 0.64, 0.28, -0.18, 'ridge', 0.94, 0.0],
      [-1.08, 27.7, 0.96, 0.82, 0.30, 0.30, 'dome', 0.58, 0.0],
      [+1.82, 28.5, 0.82, 0.72, 0.24, 0.55, 'dome', 0.60, 0.0],
      [+0.80, 29.8, 0.94, 0.84, 0.31, 0.12, 'slab', 0.46, -0.20],
      [-0.78, 31.5, 0.88, 0.56, 0.27, -0.32, 'ridge', 0.90, 0.0],
      [-2.02, 32.6, 0.86, 0.78, 0.29, 0.20, 'dome', 0.56, 0.0],
      [+0.96, 33.5, 0.98, 0.82, 0.34, 0.16, 'dome', 0.55, 0.0],
      [-0.44, 35.1, 0.70, 0.52, 0.15, -0.46, 'ridge', 0.95, 0.0],
      [-0.98, 36.5, 1.04, 0.88, 0.36, -0.14, 'slab', 0.48, 0.22],
      [+1.86, 37.6, 0.92, 0.74, 0.32, 0.60, 'ridge', 0.86, 0.0],

      // Section 3: Heavy rock-crawl climax (38cm to 44cm staggered tire-line boulders!)
      [+0.94, 39.1, 1.06, 0.74, 0.38, 0.22, 'ridge', 0.92, 0.0],
      [-1.04, 41.2, 1.12, 0.96, 0.41, -0.20, 'dome', 0.54, 0.0],
      [+0.32, 42.6, 0.64, 0.54, 0.14, 0.14, 'dome', 0.65, 0.0],
      [+1.02, 43.9, 1.16, 0.98, 0.44, 0.14, 'slab', 0.45, -0.18],
      [-1.88, 45.2, 0.98, 0.86, 0.37, 0.44, 'dome', 0.56, 0.0],
      [-0.92, 46.5, 1.08, 0.76, 0.40, -0.24, 'ridge', 0.90, 0.0],
      [+0.84, 48.6, 0.94, 0.80, 0.26, 0.10, 'dome', 0.58, 0.0]
    ];

    specs.forEach(([cx, cz, rx, rz, height, yaw, shape, crestPower, tiltFactor], i) => {
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const boundX = Math.abs(rx * cosY) + Math.abs(rz * sinY) + 0.04;
      const boundZ = Math.abs(rx * sinY) + Math.abs(rz * cosY) + 0.04;
      this.rocks.push({
        id: i + 1,
        cx,
        cz,
        baseY: 0,
        rx,
        rz,
        height,
        yaw,
        cosY,
        sinY,
        shape,
        crestPower,
        tiltFactor,
        seed: i * 17 + 5,
        minX: cx - boundX,
        maxX: cx + boundX,
        minZ: cz - boundZ,
        maxZ: cz + boundZ
      });
    });
  }

  private initTimberLogs(): void {
    // Hardwood timber logs naturally embedded below equator (cy = -r * 0.18 <= 0) in Lane 02 (x = +16)
    // Guarantees h(lv) reaches exact 0.000m at ground exit with ZERO vertical overhang cliff!
    const specs: Array<[number, number, number, number, number, number]> = [
      // [cx, cz, radius, cy, length, yaw]
      [16.0, 14.0, 0.18, -0.032, 4.8, 0.0],    // 18cm radius perpendicular (14.8cm exposed crest)
      [16.0, 16.7, 0.19, -0.034, 5.0, 0.34],   // 19cm radius angled +19.5 deg (15.6cm exposed crest)
      [16.0, 19.6, 0.25, -0.045, 4.8, 0.0],    // 25cm radius perpendicular (20.5cm exposed crest)
      [16.0, 22.9, 0.26, -0.047, 5.1, -0.42],  // 26cm radius angled -24 deg (21.3cm exposed crest)
      [16.9, 26.2, 0.32, -0.058, 2.7, 0.14],   // 32cm radius left-side heavy trunk (26.2cm exposed crest)
      [16.0, 29.4, 0.34, -0.061, 5.0, -0.22]   // 34cm radius angled giant trunk (27.9cm exposed crest)
    ];

    specs.forEach(([cx, cz, radius, cy, length, yaw], i) => {
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const halfL = length * 0.5;
      const boundX = Math.abs(halfL * cosY) + Math.abs(radius * sinY) + 0.04;
      const boundZ = Math.abs(halfL * sinY) + Math.abs(radius * cosY) + 0.04;
      this.logs.push({
        id: i + 1,
        cx,
        cy,
        cz,
        radius,
        length,
        yaw,
        cosY,
        sinY,
        minX: cx - boundX,
        maxX: cx + boundX,
        minZ: cz - boundZ,
        maxZ: cz + boundZ
      });
    });
  }

  private initConcreteCurbs(): void {
    // Precision concrete washboard bars & beveled steps (10cm, 18cm, 25cm) in Lane 02 (x = +16)
    const specs: Array<[number, number, number, number, number, number, number]> = [
      // [cx, cz, width, topDepth, bevel, height, yaw]
      // High-frequency 10cm concrete washboard bumps
      [16.0, 33.0, 4.6, 0.24, 0.09, 0.10, 0.0],
      [16.0, 34.4, 4.6, 0.24, 0.09, 0.10, 0.0],
      [16.0, 35.8, 4.6, 0.24, 0.09, 0.10, 0.0],
      [16.0, 37.2, 4.6, 0.24, 0.09, 0.10, 0.0],
      // Staggered 10cm left/right curbs
      [16.95, 39.2, 2.1, 0.48, 0.06, 0.10, 0.0],
      [15.05, 40.6, 2.1, 0.48, 0.06, 0.10, 0.0],
      // Precision 18cm concrete test curbs (square & oblique)
      [16.0, 42.6, 4.6, 0.56, 0.09, 0.18, 0.0],
      [16.0, 45.0, 4.6, 0.46, 0.09, 0.18, 0.24],
      // Heavy 25cm concrete block step with beveled lip
      [16.0, 47.9, 4.6, 0.90, 0.12, 0.25, 0.0]
    ];

    specs.forEach(([cx, cz, width, topDepth, bevel, height, yaw], i) => {
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const hw = width * 0.5;
      const hd = topDepth * 0.5 + bevel;
      const boundX = Math.abs(hw * cosY) + Math.abs(hd * sinY) + 0.04;
      const boundZ = Math.abs(hw * sinY) + Math.abs(hd * cosY) + 0.04;
      this.curbs.push({
        id: i + 1,
        cx,
        cz,
        baseY: 0,
        width,
        topDepth,
        bevel,
        height,
        yaw,
        cosY,
        sinY,
        minX: cx - boundX,
        maxX: cx + boundX,
        minZ: cz - boundZ,
        maxZ: cz + boundZ
      });
    });
  }

  private initWinchAnchors(): void {
    // Sturdy steel recovery bollards lining firm banks beside Mud, Soupy Bog, Sand, Rock Bed & Moguls
    const pts: Array<[number, number]> = [
      // Soft-Soil Corridor recovery bollards (between 05A Mud, 05B Soupy Bog & 05C Sand!)
      [22.6, 22.0],
      [22.6, 36.0],
      [22.6, 48.0],
      [31.25, 22.0],
      [31.25, 34.0],
      [31.25, 46.0],
      [40.25, 24.0],
      [40.25, 38.0],
      [40.25, 49.0],
      [49.0, 26.0],
      [49.0, 42.0],
      // Lane 05D Deep Snow & North Snow Climb Hill recovery bollards
      [48.8, 34.0],
      [59.2, 24.0],
      [59.2, 38.0],
      [59.2, 48.0],
      [-6.0, 64.0],
      [18.0, 64.0],
      [6.0, 76.0],
      // Rock Bed recovery bollards
      [-4.8, 25.0],
      [+4.8, 34.0],
      [-4.8, 44.0],
      [+4.8, 50.0],
      // Cross-Axle Moguls recovery bollards
      [-11.4, 28.0],
      [-20.6, 40.0]
    ];

    pts.forEach(([px, pz], i) => {
      const baseH =
        px >= SOIL_PATCH_BOUNDS.xMin && px <= SOIL_PATCH_BOUNDS.xMax && pz >= SOIL_PATCH_BOUNDS.zMin && pz <= SOIL_PATCH_BOUNDS.zMax
          ? this.soilPatch.sampleBaseHeight(px, pz)
          : this.evaluateBaseTerrainHeight(px, pz);
      this.winchAnchors.push({
        id: `bollard-${i + 1}`,
        position: new THREE.Vector3(px, baseH + 1.05, pz),
        kind: 'post'
      });
    });
  }

  /**
   * Continuous analytical base ground height (excluding discrete rocks, logs, curbs, RTI ramp & DeformableSoilPatch).
   */
  private evaluateBaseTerrainHeight(x: number, z: number): number {
    return evalMogulHeight(x, z) + evalSnowfieldHeight(x, z) + evalPerimeterBermHeight(x, z);
  }

  private evaluateBaseSurfaceType(x: number, z: number): SurfaceType {
    if (evalSnowWeight(x, z) > 0.45) {
      return 'snow';
    }
    // Concrete calibration & staging apron + Logs/Curbs lane + RTI pad + rockEntryConc
    if (
      (x >= -43 && x <= 59.5 && z >= -12.5 && z <= 12.8) ||
      (x >= 12.6 && x <= 19.4 && z >= 12.5 && z <= 50.5) ||
      (x >= -36.0 && x <= -28.0 && z >= 12.5 && z <= 24.0) ||
      (x >= -4.0 && x <= 4.0 && z >= 12.5 && z <= 15.0)
    ) {
      return 'rock'; // rigid concrete grip (mu = 1.06, ~3mm sinkage -> millimeter-true tire height!)
    }
    // Rock Bed crushed gravel bed
    if (x >= -4.2 && x <= 4.2 && z >= 15.0 && z <= 50.8) {
      return 'gravel';
    }
    // Cross-Axle Moguls & return road
    return this.grassShare(x, z) > 0.5 ? 'grass' : 'packed_dirt';
  }

  /** Meadow patches outside the test lanes. */
  private grassShare(x: number, z: number): number {
    const lanes = smoothstep(60, 64, Math.abs(x)) + smoothstep(-14, -19, z);
    const between = Math.abs(x) < 60 && z > 13 && z < 52 ? 0.55 : 0;
    const n = valueNoise(x * 0.07 + 13, z * 0.07) * 0.65 + valueNoise(x * 0.31, z * 0.31 + 3) * 0.35;
    return smoothstep(0.36, 0.60, n) * Math.min(1, Math.max(lanes, between));
  }

  private computeBiomeWeights(
    x: number,
    z: number,
    h: number,
    outA: Float32Array,
    outB: Float32Array,
    offset: number
  ): void {
    // 1. Concrete staging apron (exact match to DeformableSoilPatch border!) + RTI & Logs pads
    const apronConc = evalStagingApronConcreteWeight(x, z);
    const logsConc =
      smoothstep(12.2, 13.0, x) *
      smoothstep(19.8, 19.0, x) *
      smoothstep(12.2, 13.0, z) *
      smoothstep(51.0, 49.8, z);
    const rampConc =
      smoothstep(-35.6, -34.6, x) *
      smoothstep(-28.4, -29.4, x) *
      smoothstep(12.0, 12.8, z) *
      smoothstep(23.5, 22.0, z);
    const rockEntryConc =
      smoothstep(-4.4, -3.6, x) *
      smoothstep(4.4, 3.6, x) *
      smoothstep(12.0, 12.8, z) *
      smoothstep(15.6, 14.6, z);

    let wConc = Math.min(1, Math.max(apronConc, logsConc, rampConc, rockEntryConc));
    const wMud = 0;
    const wSand = 0;

    // 4. Crushed granite rock bed under Lane 01
    let wRock =
      (1.0 - smoothstep(3.4, 4.3, Math.abs(x))) *
      smoothstep(14.8, 16.0, z) *
      smoothstep(51.2, 49.8, z);

    wConc *= 1 - wRock;

    // 5. Compacted proving-ground gravel / earth fills the rest cleanly
    let wDirt = Math.max(0, 1.0 - Math.min(1, wConc + wRock));

    const sum = Math.max(0.001, wConc + wDirt + wRock);
    wConc /= sum;
    wDirt /= sum;
    wRock /= sum;

    const mogulPocketShade = h < -0.15 && Math.abs(x - MOGUL_CENTER_X) < 3.6 ? Math.min(0.18, (-h - 0.15) * 0.65) : 0;
    const macroShade = 0.96 - mogulPocketShade;

    outA[offset] = wConc;
    outA[offset + 1] = wDirt;
    outA[offset + 2] = wMud;
    outA[offset + 3] = wSand;

    outB[offset] = wRock;
    outB[offset + 1] = 0;
    outB[offset + 2] = wDirt * this.grassShare(x, z);
    outB[offset + 3] = macroShade;
  }

  /**
   * Builds the 180x180 (0.667m) proving ground terrain mesh with a seamlessly stitched
   * 3x-refined (0.222m spacing -> < 3mm chord error!) patch over the Cross-Axle Moguls lane!
   * Vertices [0 .. 181*181 - 1] remain the exact uniform 181x181 grid for O(1) rut updates.
   */
  private buildTerrainGeometry(): THREE.BufferGeometry {
    const seg = this.segments; // 180
    const stride = seg + 1; // 181
    const step = this.size / seg; // 2/3 m = 0.6667m

    // Exact coarse grid indices bounding the Cross-Axle Moguls lane on 180m/270seg grid
    // x = -20 (ix=105) .. x = -12 (ix=117); z = +12 (iz=153) .. z = +50 (iz=210)
    const mIx0 = 105;
    const mIx1 = 117;
    const mIz0 = 153;
    const mIz1 = 210;
    const refine = 3; // 0.6667m / 3 = 0.2222m vertex spacing!
    const fineNx = (mIx1 - mIx0) * refine; // 36
    const fineNz = (mIz1 - mIz0) * refine; // 171
    const fineStride = fineNx + 1;

    const baseVerts = stride * stride;
    const fineVerts = (fineNx + 1) * (fineNz + 1);
    const totalVerts = baseVerts + fineVerts;

    const positions = new Float32Array(totalVerts * 3);
    const normals = new Float32Array(totalVerts * 3);
    const biomeA = new Float32Array(totalVerts * 4);
    const biomeB = new Float32Array(totalVerts * 4);
    const snowArr = new Float32Array(totalVerts);

    const writeVertex = (vIdx: number, x: number, z: number, storeInGrid: boolean) => {
      const h = this.evaluateBaseTerrainHeight(x, z);
      positions[vIdx * 3] = x;
      positions[vIdx * 3 + 1] = h;
      positions[vIdx * 3 + 2] = z;
      snowArr[vIdx] = evalSnowWeight(x, z);

      // Exact analytical normal guarantees 100% invisible seam between coarse & refined patches!
      const eps = 0.08;
      const dHx = (this.evaluateBaseTerrainHeight(x + eps, z) - this.evaluateBaseTerrainHeight(x - eps, z)) / (2 * eps);
      const dHz = (this.evaluateBaseTerrainHeight(x, z + eps) - this.evaluateBaseTerrainHeight(x, z - eps)) / (2 * eps);
      const invN = 1.0 / Math.hypot(dHx, 1.0, dHz);
      normals[vIdx * 3] = -dHx * invN;
      normals[vIdx * 3 + 1] = invN;
      normals[vIdx * 3 + 2] = -dHz * invN;

      this.computeBiomeWeights(x, z, h, biomeA, biomeB, vIdx * 4);

      if (storeInGrid) {
        this.baseHeights[vIdx] = h;
        const surf = this.evaluateBaseSurfaceType(x, z);
        this.surfaceGrid[vIdx] = ProvingGroundWorld.SURFACE_LIST.indexOf(surf);
      }
    };

    // 1. Uniform 181x181 base grid vertices
    for (let iz = 0; iz <= seg; iz++) {
      const z = -this.coreHalfSize + iz * step;
      for (let ix = 0; ix <= seg; ix++) {
        const x = -this.coreHalfSize + ix * step;
        writeVertex(iz * stride + ix, x, z, true);
      }
    }

    // 2. Refined 0.222m mogul patch vertices (appended after uniform grid)
    const xStart = -this.coreHalfSize + mIx0 * step;
    const zStart = -this.coreHalfSize + mIz0 * step;
    const fineStep = step / refine;
    for (let fz = 0; fz <= fineNz; fz++) {
      const z = zStart + fz * fineStep;
      for (let fx = 0; fx <= fineNx; fx++) {
        const x = xStart + fx * fineStep;
        writeVertex(baseVerts + fz * fineStride + fx, x, z, false);
      }
    }

    // 3. Index buffer (skip coarse quads inside mogul patch AND inside high-res DeformableSoilPatch!)
    const sIx0 = SOIL_PATCH_BOUNDS.coarseIx0;
    const sIx1 = SOIL_PATCH_BOUNDS.coarseIx1;
    const sIz0 = SOIL_PATCH_BOUNDS.coarseIz0;
    const sIz1 = SOIL_PATCH_BOUNDS.coarseIz1;
    const coarseQuads =
      seg * seg - (mIx1 - mIx0) * (mIz1 - mIz0) - (sIx1 - sIx0) * (sIz1 - sIz0);
    const fineQuads = fineNx * fineNz;
    const indices = new Uint32Array((coarseQuads + fineQuads) * 6);
    let iOff = 0;

    for (let iz = 0; iz < seg; iz++) {
      for (let ix = 0; ix < seg; ix++) {
        if (ix >= mIx0 && ix < mIx1 && iz >= mIz0 && iz < mIz1) continue;
        if (ix >= sIx0 && ix < sIx1 && iz >= sIz0 && iz < sIz1) continue;
        const a = iz * stride + ix;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        indices[iOff++] = a;
        indices[iOff++] = c;
        indices[iOff++] = b;
        indices[iOff++] = b;
        indices[iOff++] = c;
        indices[iOff++] = d;
      }
    }

    for (let fz = 0; fz < fineNz; fz++) {
      for (let fx = 0; fx < fineNx; fx++) {
        const a = baseVerts + fz * fineStride + fx;
        const b = a + 1;
        const c = a + fineStride;
        const d = c + 1;
        indices[iOff++] = a;
        indices[iOff++] = c;
        indices[iOff++] = b;
        indices[iOff++] = b;
        indices[iOff++] = c;
        indices[iOff++] = d;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('aBiomeA', new THREE.BufferAttribute(biomeA, 4));
    this.biomeBAttr = new THREE.BufferAttribute(biomeB, 4);
    geo.setAttribute('aBiomeB', this.biomeBAttr);
    geo.setAttribute('aSnow', new THREE.BufferAttribute(snowArr, 1));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));
    return geo;
  }

  /** Ground description for the snowfield patch: the terrain mesh itself, only finer and with soft snow on it. */
  private evalSnowField(x: number, z: number, out: NearBase): void {
    const lim = this.coreHalfSize - 0.01, cx = clamp(x, -lim, lim), cz = clamp(z, -lim, lim);
    const h = this.evaluateBaseTerrainHeight(cx, cz), snow = evalSnowWeight(cx, cz), grass = this.grassShare(cx, cz) * (1 - snow);
    const u = ((cx + this.coreHalfSize) / this.size) * this.segments, v = ((cz + this.coreHalfSize) / this.size) * this.segments;
    const ix = Math.floor(u), iz = Math.floor(v), fx = u - ix, fz = v - iz, st = this.segments + 1, i = iz * st + ix, H = this.baseHeights;
    out.height = h;
    out.coarse = fx + fz <= 1
      ? H[i] + (H[i + 1] - H[i]) * fx + (H[i + st] - H[i]) * fz
      : H[i + st + 1] + (H[i + st] - H[i + st + 1]) * (1 - fx) + (H[i + 1] - H[i + st + 1]) * (1 - fz);
    // "Beside the road": keeps the patch free of the bumps the open world adds away from roads.
    out.roadDist = 0;
    out.roadHalfW = 60;
    out.paved = out.dirtRoad = out.wet = out.mud = out.sand = out.rock = out.litter = 0;
    out.waterY = -1e3;
    out.snow = snow;
    out.grass = grass;
    out.dirt = Math.max(0, 1 - snow - grass);
  }

  /** Keeps the rutted snow patch with the vehicle; it is switched off away from the snowfield. */
  updateStreaming(pos: THREE.Vector3, forceImmediate = false): void {
    const on = pos.z > SNOW_REGION_Z - 27 || (pos.x > SNOW_REGION_X - 27 && pos.z > SNOW_REGION_Z0 - 27);
    if (on) this.snowField.recenter(pos.x, pos.z, forceImmediate || !this.snowFieldOn);
    else if (this.snowFieldOn) this.snowField.hide();
    this.snowFieldOn = on;
    this.mesh.material = on ? this.cutMat : this.plainMat;
  }

  private sampleRutDepthBilinear(x: number, z: number): number {
    if (x < 27.0 || x > 46.0 || z < 12.0 || z > 50.5) return 0;
    const u = ((x + this.coreHalfSize) / this.size) * this.segments;
    const v = ((z + this.coreHalfSize) / this.size) * this.segments;
    const ix = clamp(Math.floor(u), 0, this.segments - 1);
    const iz = clamp(Math.floor(v), 0, this.segments - 1);
    const fx = clamp(u - ix, 0, 1);
    const fz = clamp(v - iz, 0, 1);
    const stride = this.segments + 1;
    const i00 = iz * stride + ix;
    const r0 = this.rutGrid[i00] + (this.rutGrid[i00 + 1] - this.rutGrid[i00]) * fx;
    const r1 = this.rutGrid[i00 + stride] + (this.rutGrid[i00 + stride + 1] - this.rutGrid[i00 + stride]) * fx;
    return r0 + (r1 - r0) * fz;
  }

  /**
   * Rich real-time volume-conserving soil collapse, raised mud berms & persistent knobby tread imprints!
   */
  stampWheelSoil(stamp: WheelSoilStamp): void {
    this.soilPatch.stampSoil(stamp);
    if (this.snowFieldOn && inSnowRegion(stamp.x, stamp.z, 1)) this.snowField.stamp(stamp);
    this.trackEngine.stampTrack(stamp);
  }

  /**
   * Backwards-compatible fallback delegating to DeformableSoilPatch.
   */
  carveRut(x: number, z: number, targetRutDepth: number): void {
    this.soilPatch.carveRutFallback(x, z, targetRutDepth);
  }

  /**
   * Flushes any dirty mud/bog/sand vertex displacements, local normals & 1024x1024 track texture to GPU!
   */
  flushRutUpdates(): void {
    this.soilPatch.flushUpdates();
    if (this.snowFieldOn) this.snowField.flush(this.renderer);
    this.trackEngine.flushTexture(performance.now());
  }

  /**
   * Restores pristine undisturbed mud, soupy bog crust, sand dunes & clears all tire tracks!
   */
  resetSoilDeformation(): void {
    this.soilPatch.reset();
    this.snowField.clearRuts();
    this.trackEngine.reset();
  }

  obstaclesNear(): ReadonlyArray<Obstacle> {
    return this.obstacles;
  }

  private sampleRocksMaxHeight(x: number, z: number): number {
    let best = -Infinity;
    for (let i = 0; i < this.rocks.length; i++) {
      const r = this.rocks[i];
      if (x < r.minX || x > r.maxX || z < r.minZ || z > r.maxZ) continue;
      const h = evalRockHeight(r, x, z);
      if (h > best) best = h;
    }
    return best;
  }

  /**
   * Millimeter-exact analytical ground, obstacle, and rut query for the 120Hz multi-ray tire solver.
   * Uses corridor AABB early-outs so 7,500+ queries/sec run in < 0.3ms/frame!
   */
  sampleGround(x: number, z: number, outNormal?: THREE.Vector3): GroundSample {
    const cx = clamp(x, -this.halfSize + 1, this.halfSize - 1);
    const cz = clamp(z, -this.halfSize + 1, this.halfSize - 1);
    const normal = outNormal ?? new THREE.Vector3();

    // 0. High-resolution 16.7 cm Deformable Soft-Soil Corridor (Mud / Soupy Bog / Sand + raised berms!)
    if (
      cx >= SOIL_PATCH_BOUNDS.xMin &&
      cx <= SOIL_PATCH_BOUNDS.xMax &&
      cz >= SOIL_PATCH_BOUNDS.zMin &&
      cz <= SOIL_PATCH_BOUNDS.zMax
    ) {
      const soilHit = this.soilPatch.sampleSoil(cx, cz, normal);
      if (soilHit) return soilHit;
    }

    if (this.snowFieldOn && inSnowRegion(cx, cz, 0) && this.snowField.contains(cx, cz)) return this.snowField.sample(cx, cz, normal);

    const baseH = this.evaluateBaseTerrainHeight(cx, cz);
    let height = baseH;
    let surface = this.evaluateBaseSurfaceType(cx, cz);
    let hitType: 'base' | 'rock' | 'exact' = 'base';

    // 1. Lane 04: 22 deg RTI Articulation Ramp (exact analytical wedge plane & normal)
    if (
      cx >= this.rtiRamp.xMin &&
      cx <= this.rtiRamp.xMax &&
      cz >= this.rtiRamp.zStart &&
      cz <= this.rtiRamp.zEnd
    ) {
      const rh = evalRampHeight(this.rtiRamp, cx, cz, this._tmpNorm);
      if (rh > height) {
        height = rh;
        normal.copy(this._tmpNorm);
        surface = 'rock';
        hitType = 'exact';
      }
    }

    // 2. Lane 02: Hardwood Timber Logs & Beveled Concrete Curbs (exact cylinder & prism equations)
    if (cx >= 12.6 && cx <= 19.6 && cz >= 13.0 && cz <= 50.0) {
      if (cz <= 31.2) {
        for (let i = 0; i < this.logs.length; i++) {
          const log = this.logs[i];
          if (cx < log.minX || cx > log.maxX || cz < log.minZ || cz > log.maxZ) continue;
          const lh = evalLogHeight(log, cx, cz, this._tmpNorm);
          if (lh > height) {
            height = lh;
            normal.copy(this._tmpNorm);
            surface = 'rock'; // rigid non-sinking wood contact
            hitType = 'exact';
          }
        }
      } else {
        for (let i = 0; i < this.curbs.length; i++) {
          const curb = this.curbs[i];
          if (cx < curb.minX || cx > curb.maxX || cz < curb.minZ || cz > curb.maxZ) continue;
          const ch = evalCurbHeight(curb, cx, cz, this._tmpNorm);
          if (ch > height) {
            height = ch;
            normal.copy(this._tmpNorm);
            surface = 'rock'; // rigid precast concrete contact
            hitType = 'exact';
          }
        }
      }
    }

    // 3. Lane 01: 22 Sculpted Boulders & Sharp-Crested Rock Slabs (exact shared evalRockHeight!)
    if (cx >= -3.8 && cx <= 3.8 && cz >= 15.8 && cz <= 50.2) {
      const rockH = this.sampleRocksMaxHeight(cx, cz);
      if (rockH > height) {
        height = rockH;
        surface = 'rock';
        hitType = 'rock';
      }
    }

    // Compute exact surface normal for rocks and continuous base terrain
    if (hitType === 'rock') {
      const eps = 0.025;
      const hxP = Math.max(baseH, this.sampleRocksMaxHeight(cx + eps, cz));
      const hxM = Math.max(baseH, this.sampleRocksMaxHeight(cx - eps, cz));
      const hzP = Math.max(baseH, this.sampleRocksMaxHeight(cx, cz + eps));
      const hzM = Math.max(baseH, this.sampleRocksMaxHeight(cx, cz - eps));
      normal.set(hxM - hxP, 2 * eps, hzM - hzP).normalize();
    } else if (hitType === 'base') {
      // Flat concrete/gravel fast-path (zero extra math outside moguls, snowfield, outer hills & perimeter berm!)
      const inDeformedZone =
        (cx >= -19.6 && cx <= -12.4 && cz >= MOGUL_Z_START - 0.2 && cz <= MOGUL_Z_END + 0.2) ||
        cz > 52.0 ||
        cz < -14.0 ||
        Math.abs(cx) > 58.0 ||
        Math.max(Math.abs(cx), Math.abs(cz)) > 83.5;

      if (inDeformedZone) {
        const eps = 0.1;
        const hxP = this.evaluateBaseTerrainHeight(cx + eps, cz);
        const hxM = this.evaluateBaseTerrainHeight(cx - eps, cz);
        const hzP = this.evaluateBaseTerrainHeight(cx, cz + eps);
        const hzM = this.evaluateBaseTerrainHeight(cx, cz - eps);
        normal.set(hxM - hxP, 2 * eps, hzM - hzP).normalize();
      } else {
        normal.set(0, 1, 0);
      }
    }

    return {
      height,
      normal,
      surface,
      waterDepth: 0,
      rutDepth: 0
    };
  }

  /**
   * Optional convenience hook when setupProvingGroundScene binds this world.
   */
  bindSceneHandle(handle: ProvingGroundSceneHandle): void {
    this.sceneHandle = handle;
  }

  applyQuality(q: GraphicsQuality, renderer: THREE.WebGLRenderer): void {
    this.sceneHandle?.applyQuality(q, renderer);
  }

  updateSunFollow(pos: THREE.Vector3): void {
    this.sceneHandle?.updateSunFollow(pos);
  }
}

// ---------------------------------------------------------------------------
// Alpine Proving Ground Daylight + Studio PMREM IBL + Tight ±16m Shadow Rig
// ---------------------------------------------------------------------------

/**
 * Configures crisp, studio-realistic Alpine Proving Ground Daylight, Sky + PMREM IBL
 * reflections, focused ±16m vehicle shadow frustum, and winch recovery cable visuals.
 */
export function setupProvingGroundScene(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  world: ProvingGroundWorld
): ProvingGroundSceneHandle {
  // Mid-morning sun, low enough to model the ground and the tyre marks. Weather moves it from here on.
  const sunDir = new THREE.Vector3()
    .setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 36), THREE.MathUtils.degToRad(128))
    .normalize();
  const sky = createSkyRig(renderer, sunDir);
  scene.add(sky.mesh);
  scene.environment = sky.environment;
  scene.environmentIntensity = 0.8;
  scene.fog = new THREE.FogExp2(
    new THREE.Color().setRGB(HORIZON_SRGB.x, HORIZON_SRGB.y, HORIZON_SRGB.z, THREE.SRGBColorSpace),
    0.0009
  );

  const hemiLight = new THREE.HemisphereLight(0xc4dcff, 0x6b5a44, 0.5);
  scene.add(hemiLight);

  let shadowFrustumHalf = 22;
  const sunLight = new THREE.DirectionalLight(0xffecd2, 3.7);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1280, 1280);
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 110;
  sunLight.shadow.camera.left = -shadowFrustumHalf;
  sunLight.shadow.camera.right = shadowFrustumHalf;
  sunLight.shadow.camera.top = shadowFrustumHalf;
  sunLight.shadow.camera.bottom = -shadowFrustumHalf;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.025;
  sunLight.position.copy(sunDir).multiplyScalar(50);
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Add the complete Proving Ground world group (~11 draw calls!)
  scene.add(world.group);

  // === 4. WINCH RECOVERY CABLE & ACTIVE ANCHOR RING ===
  const winchGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const winchLine = new THREE.Line(winchGeo, new THREE.LineBasicMaterial({ color: 0xfacc15 }));
  winchLine.visible = false;
  winchLine.frustumCulled = false;
  scene.add(winchLine);

  const winchRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.055, 8, 18),
    new THREE.MeshBasicMaterial({ color: 0x22c55e })
  );
  winchRing.rotation.x = Math.PI / 2;
  winchRing.visible = false;
  scene.add(winchRing);

  // Precomputed light-space basis for texel-snapped rock-steady vehicle shadows
  const lightRight = new THREE.Vector3();
  const lightUp = new THREE.Vector3();
  const lightDir = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);
  let followY = 0;

  const weather = new Weather({ scene, sun: sunLight, hemi: hemiLight, sky: sky.uniforms, dir: sunDir, openMap: () => !world.group.visible });
  new WeatherPanel(weather);
  const programs = new WeatherPrograms();
  const hud = document.getElementById('hud');
  compileEverything(renderer, scene, programs);
  const snappedTarget = new THREE.Vector3();
  let currentShadowSize = 1280;

  const isMobileEnv = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

  const setShadows = (r: THREE.WebGLRenderer, size: number, half: number): void => {
    r.shadowMap.enabled = true;
    sunLight.castShadow = true;
    currentShadowSize = size;
    shadowFrustumHalf = half;
    const cam = sunLight.shadow.camera;
    cam.left = cam.bottom = -half;
    cam.right = cam.top = half;
    cam.updateProjectionMatrix();
    sunLight.shadow.mapSize.set(size, size);
    sunLight.shadow.map?.dispose();
    sunLight.shadow.map = null;
  };

  const handle: ProvingGroundSceneHandle = {
    sunLight,
    sunDir,
    weather,
    winchLine,
    winchRing,

    applyQuality(q: GraphicsQuality, r: THREE.WebGLRenderer) {
      weather.setQuality(q);
      if (q === 'low') {
        r.setPixelRatio(Math.min(window.devicePixelRatio, 0.85));
        r.shadowMap.enabled = false;
        sunLight.castShadow = false;
      } else if (q === 'medium') {
        r.setPixelRatio(Math.min(window.devicePixelRatio, isMobileEnv ? 1.0 : 1.15));
        setShadows(r, isMobileEnv ? 768 : 1280, 22);
      } else {
        r.setPixelRatio(Math.min(window.devicePixelRatio, isMobileEnv ? 1.35 : 1.5));
        setShadows(r, 2048, 30);
      }
      r.setSize(window.innerWidth, window.innerHeight);
    },

    updateSunFollow(pos: THREE.Vector3) {
      followY = pos.y;
      if (!lightDir.equals(sunDir)) {
        lightDir.copy(sunDir);
        lightRight.crossVectors(worldUp, sunDir).normalize();
        lightUp.crossVectors(sunDir, lightRight).normalize();
      }
      if (!sunLight.castShadow) {
        sunLight.position.copy(pos).addScaledVector(sunDir, 52);
        sunLight.target.position.copy(pos);
        sunLight.target.updateMatrixWorld();
        return;
      }
      // Snap shadow camera target to light-space texel increments + 1.0m quantized depth -> zero shadow shimmer!
      const texelWorld = (shadowFrustumHalf * 2) / currentShadowSize;
      const u = Math.round(pos.dot(lightRight) / texelWorld) * texelWorld;
      const v = Math.round(pos.dot(lightUp) / texelWorld) * texelWorld;
      const w = Math.round(pos.dot(sunDir));

      snappedTarget
        .set(0, 0, 0)
        .addScaledVector(lightRight, u)
        .addScaledVector(lightUp, v)
        .addScaledVector(sunDir, w);

      sunLight.position.copy(snappedTarget).addScaledVector(sunDir, 52);
      sunLight.target.position.copy(snappedTarget);
      sunLight.target.updateMatrixWorld();
    },

    updateVisuals(time: number, hookPos?: THREE.Vector3 | null, anchorPos?: THREE.Vector3 | null) {
      sky.update(time);
      weather.update(time, followY);
      programs.allowed = weather.wanted || (hud?.classList.contains('hidden') ?? false);
      programs.update(weather.groundAffected);
      if (hookPos && anchorPos) {
        winchLine.visible = true;
        winchRing.visible = true;
        const posArr = winchLine.geometry.attributes.position as THREE.BufferAttribute;
        posArr.setXYZ(0, hookPos.x, hookPos.y, hookPos.z);
        posArr.setXYZ(1, anchorPos.x, anchorPos.y, anchorPos.z);
        posArr.needsUpdate = true;
        winchRing.position.copy(anchorPos);
        winchRing.scale.setScalar(1 + Math.sin(time * 6) * 0.12);
      } else {
        winchLine.visible = false;
        winchRing.visible = false;
      }
    }
  };

  world.bindSceneHandle(handle);
  return handle;
}
