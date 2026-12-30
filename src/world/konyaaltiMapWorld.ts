import { CityTraffic, type TrafficLight, type TrafficRoad } from './cityTraffic';
import * as THREE from 'three';
import { SurfaceType } from '../physics/terramechanics';
import type { GroundSample, Obstacle } from '../physics/tireContactTypes';
import type { WheelSoilStamp } from '../physics/soilDeformationTypes';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ProvingGroundSpawn, WinchAnchor } from './testBenchTerrain';
import type { GameTextures } from '../render/groundLayers';
import { FAR_CUT, createGroundMaterial } from '../render/groundMaterial';
import { createGrassField, createPineAssets, seeThrough, type PineAssets } from '../render/foliage';
import { ATMO, litWindows, weatherSurface } from '../render/atmosphere';
import { HORIZON_SRGB } from '../render/sky';
import { MG_CELL, MG_N, MidGround } from './midGround';
import { NearGround, valueNoise, type NearBase } from './nearGround';
import { createRealisticWaterMaterial } from './waterShader';
import { TrackMap } from './trackMap';
import { ASPHALT_TILE, createRoadMaterial, disposeRoadTextures } from '../render/roadMaterial';
import { APRON, CityPlan, KERB, walkWidth, type CityJson } from './cityPlan';
import { CityBuildings } from './cityBuildings';
import { PROP_LIMITS, createPropModels, type PropKind } from './cityProps';
import { buildSquare, createFlatMaterial, type CitySquare, type StreetPiece, type StreetWorld } from './cityStreets';
import { ShopYards } from './shopSites';
import type { MapId, GameWorld, MapNavCheckpoint, MapNavData, MapPicture, MapSpot, MapRoadPolyline, NavWay, WorldBounds } from './worldTypes';

export interface KonyaaltiMapJson {
  meta: {
    title: string;
    source: string;
    originLat: number;
    originLon: number;
    totalKm: number;
    roadCount: number;
    routeVerts: number;
    generatedAt: string;
  };
  dem: {
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    nx: number;
    nz: number;
    heights: number[];
  };
  route: number[];
  routeW?: number[];
  /** Cross-slope per route vertex: rise per metre towards the right-hand normal (-tz, tx); 0 = level */
  routeC?: number[];
  roads: Array<{ c: number; w: number; ow?: 1; name?: string; pts: number[]; /** Half width and cross-slope per point */ ws?: number[]; cs?: number[] }>;
  buildings?: number[];
  waterways?: Array<{ w: number; pts: number[] }>;
  coastline?: number[][];
  checkpoints: Array<{
    id: string;
    nameTr: string;
    x: number;
    y: number;
    z: number;
    headingRad: number;
    distKm: number;
    altM: number;
    /** Only a place to be set down, without a sign */
    hidden?: true;
    /** On the maps, but without a road sign */
    bare?: true;
  }>;
}

interface RoadSegment {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  dx: number;
  dz: number;
  lenSq: number;
  halfWidth: number;
  roadClass: number;
  isPrimary: boolean;
  oneway: boolean;
  first: boolean;
  last: boolean;
  len: number;
  /** Slant of the cross-sections at both ends (tangent of the miter angle), so height lines match the drawn ribbon. */
  ka: number;
  kb: number;
  hwA: number;
  hwB: number;
  /** Cross-slope at both ends */
  cbA: number;
  cbB: number;
  /** Order of registration; a lower number is the more important road */
  road: number;
  /** Arc length at the start (m) */
  v: number;
}

interface WaterSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  dx: number;
  dz: number;
  lenSq: number;
  halfWidth: number;
}

interface PolyVertex {
  x: number;
  y: number;
  z: number;
  hw: number;
  /** Cross-slope, see routeC */
  cb?: number;
  v: number; // cumulative arc-length (m) for continuous UV
  under?: number; // 0..1, how far this point lies beneath a more important road
  /** Miter vectors towards the previous and the next piece (see setMiters); `sharp` = corner bevelled in two steps */
  inX?: number;
  inZ?: number;
  outX?: number;
  outZ?: number;
  sharp?: boolean;
  /** Lanes; negative = one-way, 0 = no lines */
  ln?: number;
}

type RoadBucketKind = 'primary' | 'oneway' | 'village' | 'dirt';

interface TilePolyline {
  bucket: RoadBucketKind;
  pts: PolyVertex[];
  road: number;
}

interface TerrainChunk {
  key: number;
  cix: number;
  ciz: number;
  lod: 0 | 1;
  mesh: THREE.Mesh;
  props: ChunkProps;
}

/** Instance matrices + colliders of one chunk. Built once, then only copied into the shared pools. */
interface ChunkProps {
  apts: number[];
  aptColors: number[];
  houses: number[];
  greenhouses: number[];
  palms: number[];
  pines: number[];
  others: number[];
  crags: number[];
  obstacles: Obstacle[];
}

/** A chunk under construction; filled a few rows per frame so streaming never stalls a frame. */
interface ChunkJob {
  key: number;
  cix: number;
  ciz: number;
  lod: 0 | 1;
  row: number;
  positions: Float32Array;
  field: Float32Array;
  biomeA: Uint8Array;
  biomeB: Uint8Array;
  extra: Uint8Array;
}

/** Splat weights at one point (reused, see biomeAt). */
export interface Biome {
  dirt: number; grass: number; mud: number; sand: number;
  rock: number; wet: number; litter: number; snow: number;
  /** See NearBase.ice */
  ice?: number;
}

interface RoadTile {
  key: number;
  group: THREE.Group;
  geos: THREE.BufferGeometry[];
}

interface RoadBucket { pos: number[]; nrm: number[]; uvs: number[]; lane: number[]; along: number[]; idx: number[] }

/** A road tile under construction, a few polylines per frame. */
interface RoadJob { key: number; tix: number; tiz: number; next: number; from: number; buckets: Record<RoadBucketKind, RoadBucket> }

interface BuildingRecord {
  cx: number;
  cz: number;
  sx: number;
  sz: number;
  yaw: number;
  h: number;
  kind: 0 | 1 | 2;
}

interface StaticPropInstance {
  x: number;
  y: number;
  z: number;
  yaw: number;
  sx: number;
  sy: number;
  sz: number;
  color: number;
}

/** Another landscape on the same engine: its own heights, soils, trees and things to look at. */
export interface WorldTheme {
  readonly mapId: MapId;
  readonly dem: KonyaaltiMapJson['dem'];
  readonly pines: number;
  readonly snowLine: number;
  /** The same as GLSL when it depends on the place `q` (x, z) */
  readonly snowEdge?: string;
  /** Fresh green grass instead of dry; GLSL 0..1 from the world position `vGW` when only a part of the map has it */
  readonly lush?: boolean | string;
  readonly winchAnchors: WinchAnchor[];
  readonly obstacles: Obstacle[];
  readonly edgeTrees: Array<[number, number, number, number]>;
  /** Own ground colours, see GroundMaterialOptions.look */
  readonly look?: string;
  /** GLSL condition on the world position `p`: only there the fine ground is drawn, elsewhere the land under it shows (bridges) */
  readonly fineWhere?: string;
  /** Width (m) over which the ground beside the way runs up to it; missing = wider with the difference in height */
  readonly shoulder?: number | ((x: number, z: number) => number | undefined);
  /** Other plants in place of the pines */
  plants?(tex: GameTextures['foliage']): PineAssets;
  /** A second kind of tree, and where it grows instead of the first */
  otherPlants?(tex: GameTextures['foliage']): PineAssets;
  otherAt?(x: number, z: number): boolean;
  /** Tint of the blades around the truck, where it depends on the place */
  grassTint?(x: number, z: number): [number, number, number];
  /** Water of other colours, handed to `decorate` in `water.userData.more` */
  readonly moreWaters?: Array<[number, number]>;
  /** The truck has moved into another square of the map */
  showNear?(x: number, z: number): void;
  /** Colours of shallow and deep water; brown forest water if missing */
  readonly waterColors?: [number, number];
  height(x: number, z: number): number;
  biome(x: number, z: number, y: number, slope: number, b: Biome): void;
  shape(x: number, z: number, out: NearBase): void;
  /** Roads of a region, for the maps and the guide */
  readonly ways?: NavWay[];
  /** Starting points where trucks are mended; all if missing */
  stations?(): string[];
  /** Bottomless places in the roads, 0 = firm */
  mireAt?(x: number, z: number): number;
  slickAt?(x: number, z: number): number;
  /** Share of tree places with a tree; below 0 no crag stands there either */
  cover(x: number, z: number, y: number): number;
  /** Middle lines of the rivers, for the maps */
  rivers?(): Array<{ w: number; pts: number[] }>;
  /** 0..1 on a salt pan, whose colour only the ground's own look knows */
  salt?(x: number, z: number): number;
  /** False where no crag may stand */
  crag?(x: number, z: number): boolean;
  /** Sharp shapes under the wheels on the 19 cm grid; `h` is the ground so far, `wayDist` the distance to the way */
  detail?(x: number, z: number, h: number, wayDist: number): number;
  decorate(group: THREE.Group, top: (x: number, z: number) => number, water: THREE.Material): { geos: THREE.BufferGeometry[]; mats: THREE.Material[]; textures: THREE.Texture[] };
}

const CELL_SIZE = 32; // spatial hash cell size (m)
const TERRAIN_CHUNK_SIZE = 320; // m (lod0: 64 seg = 5m, lod1: 32 seg = 10m)
const STREAM_RADIUS_M = 1280;
const ROAD_TILE_SIZE = 1200; // m (3x3 = 9 tiles)
const ROAD_STREAM_RADIUS_M = 1600;

const STREAM_BUDGET_MS = 2.2; // terrain-building time allowed per frame
const ROAD_BUDGET_MS = 1.5;
const CITY_BUDGET_MS = 1.6;

/** Neighbouring paving stones share their corners, so most points are asked for more than once. */
function remember(f: (x: number, z: number) => number): (x: number, z: number) => number {
  const N = 2048, X = new Float64Array(N).fill(NaN), Z = new Float64Array(N), V = new Float64Array(N);
  return (x, z) => {
    const i = (Math.imul((x * 512) | 0, 73856093) ^ Math.imul((z * 512) | 0, 19349663)) >>> 21;
    if (X[i] === x && Z[i] === z) return V[i];
    X[i] = x;
    Z[i] = z;
    return (V[i] = f(x, z));
  };
}
const BALCONY_CELL = 160;
/** Part of the map covered by konyaalti_city.json (x0, x1, z0, z1) */
const CITY_BOX = [-8000, 1535, -2480, 3078];
const MAX_APTS = 1100;
const MAX_HOUSES = 700;
const MAX_GREENHOUSES = 380;
const MAX_PALMS = 450;
const MAX_PINES = 9000;
const MAX_PINES_NEAR = 420;
const PINE_NEAR_RADIUS = 140; // full 3D trees inside, impostor cards outside
const PINE_FINE_RADIUS = 58; // every bough in detail inside, a lighter crown up to the impostors
const MAX_CRAGS = 560;
const MAX_GUARDRAILS = 900;
const GRASS_TUFTS = 13000;
const GRASS_FAR_TUFTS = 42000;
/** Height of the drawn and physical tarmac above the surveyed deck (m) */
const DECK_LIFT = 0.045;
const ACROSS = [-1, 0, 1], ACROSS_FINE = [-1, -0.7, -0.35, 0, 0.35, 0.7, 1];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Point between two cross-sections; miter vectors interpolate linearly because both have unit width. */
function lerpVert(a: PolyVertex, b: PolyVertex, t: number): PolyVertex {
  const x = a.outX! + (b.inX! - a.outX!) * t, z = a.outZ! + (b.inZ! - a.outZ!) * t;
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
    hw: a.hw + (b.hw - a.hw) * t,
    cb: (a.cb ?? 0) + ((b.cb ?? 0) - (a.cb ?? 0)) * t,
    v: a.v + (b.v - a.v) * t,
    under: Math.max(a.under ?? 0, b.under ?? 0),
    ln: t < 0.5 ? a.ln : b.ln,
    inX: x, inZ: z, outX: x, outZ: z
  };
}

function packKey(ix: number, iz: number): number {
  return (ix + 4096) * 8192 + (iz + 4096);
}

function hash2(x: number, z: number): number {
  const n = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return n - Math.floor(n);
}

/** One storey-high facade bay grid: 4 bays x 5 storeys, tiled by real building size (see createFacadeMaterial). */
function createApartmentFacadeTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e9e3d8';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = `rgba(90,80,66,${hash2(i, 3.3) * 0.05})`;
    ctx.fillRect(hash2(i, 1.1) * S, hash2(i, 2.2) * S, 2 + hash2(i, 4) * 5, 10 + hash2(i, 5) * 70);
  }
  const fh = S / 5, cw = S / 4;
  for (let f = 0; f < 5; f++) {
    const y = f * fh;
    ctx.fillStyle = 'rgba(80,72,62,0.35)';
    ctx.fillRect(0, y, S, 3);
    for (let k = 0; k < 4; k++) {
      const x = k * cw, seed = hash2(k * 3.1 + 1, f * 5.7 + 2);
      if (k % 2 === 0) {
        // Recessed balcony with glazing, slab shadow and railing
        const g = ctx.createLinearGradient(0, y + 8, 0, y + fh);
        g.addColorStop(0, '#2b2d30'); g.addColorStop(1, '#6d6a64');
        ctx.fillStyle = g; ctx.fillRect(x + 8, y + 10, cw - 16, fh - 14);
        ctx.fillStyle = seed > 0.5 ? '#40576a' : '#2f4252'; ctx.fillRect(x + 20, y + 20, cw - 52, fh - 30);
        ctx.fillStyle = '#d9d6cf'; ctx.fillRect(x + 20 + (cw - 52) / 2, y + 20, 3, fh - 30);
        ctx.fillStyle = '#cfcac0'; ctx.fillRect(x + 4, y + fh - 9, cw - 8, 9);
        ctx.fillStyle = 'rgba(215,222,228,0.62)'; ctx.fillRect(x + 6, y + fh - 40, cw - 12, 31);
        ctx.fillStyle = '#4a4f55'; ctx.fillRect(x + 5, y + fh - 43, cw - 10, 3);
        if (seed > 0.72) { ctx.fillStyle = seed > 0.86 ? '#a84a35' : '#4d6f88'; ctx.fillRect(x + 6, y + 9, cw - 12, 14); }
      } else {
        ctx.fillStyle = '#c9c2b4'; ctx.fillRect(x + 34, y + 24, cw - 68, fh - 50);
        ctx.fillStyle = seed > 0.4 ? '#374b5c' : '#52697b'; ctx.fillRect(x + 38, y + 28, cw - 76, fh - 60);
        ctx.fillStyle = 'rgba(255,255,255,0.20)'; ctx.fillRect(x + 38, y + 28, (cw - 76) * 0.45, (fh - 60) * 0.5);
        ctx.fillStyle = '#ddd8cd'; ctx.fillRect(x + cw / 2 - 1, y + 28, 3, fh - 60);
        if (seed > 0.6) { ctx.fillStyle = '#d8dadb'; ctx.fillRect(x + cw - 30, y + 62, 24, 16); ctx.fillStyle = '#6f7478'; ctx.fillRect(x + cw - 27, y + 65, 12, 10); }
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Repeats the facade by real metres, so a 9-storey block has nine storeys instead of five stretched ones. */
function createFacadeMaterial(map: THREE.Texture): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.85, metalness: 0 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
      vec3 bs = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      float bw = abs(normal.x) > 0.5 ? bs.z : bs.x;
      vMapUv = vec2(uv.x * max(1.0, floor(bw / 7.0 + 0.5)) * 0.5, uv.y * max(1.0, floor(bs.y / 3.1 + 0.5)) * 0.2);
      if (abs(normal.y) > 0.5 || position.y > 1.0) vMapUv = vec2(0.27, 0.004) + uv * 0.002;`);
    litWindows(s, 'vMapUv * vec2(4.0, 5.0)', 0.34);
  };
  m.customProgramCacheKey = () => 'facade';
  return m;
}

function createVillageHouseTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ddd4c4';
  ctx.fillRect(0, 0, 128, 128);
  // Subtle stucco noise
  for (let i = 0; i < 420; i++) {
    const s = 180 + Math.floor(hash2(i, 3.3) * 45);
    ctx.fillStyle = `rgb(${s},${s - 6},${s - 18})`;
    ctx.fillRect(hash2(i, 1.1) * 128, hash2(i, 7.9) * 128, 3, 3);
  }
  // Windows
  ctx.fillStyle = '#364958';
  ctx.fillRect(18, 28, 24, 28);
  ctx.fillRect(86, 28, 24, 28);
  ctx.fillRect(18, 76, 24, 28);
  ctx.fillStyle = '#5c4033';
  ctx.fillRect(84, 72, 26, 48);
  ctx.strokeStyle = '#efe9dc';
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 28, 24, 28);
  ctx.strokeRect(86, 28, 24, 28);
  ctx.strokeRect(18, 76, 24, 28);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCheckpointSignTexture(title: string, subtitle: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 192;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0f4c81';
  ctx.fillRect(0, 0, 512, 192);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 492, 172);
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.font = 'bold 42px "Segoe UI", Arial, sans-serif';
  ctx.fillText(title.toUpperCase(), 256, 86, 456);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '600 28px "Segoe UI", Arial, sans-serif';
  ctx.fillText(subtitle, 256, 140, 456);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function prepForMerge(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}

function buildApartmentGeo(): THREE.BufferGeometry {
  // Unit 1x1x1 base standing on y=0..1 + rooftop solar water heater unit
  const body = prepForMerge(new THREE.BoxGeometry(1, 1, 1));
  body.translate(0, 0.5, 0);
  const parapet = prepForMerge(new THREE.BoxGeometry(1.03, 0.04, 1.03));
  parapet.translate(0, 1.02, 0);
  const solar = prepForMerge(new THREE.BoxGeometry(0.18, 0.06, 0.14));
  solar.translate(0.18, 1.06, -0.15);
  return mergeGeometries([body, parapet, solar], false)!;
}

function buildVillageHouseGeo(): THREE.BufferGeometry {
  const wall = prepForMerge(new THREE.BoxGeometry(1, 0.72, 1));
  wall.translate(0, 0.36, 0);
  const roof = prepForMerge(new THREE.ConeGeometry(0.84, 0.36, 4));
  roof.rotateY(Math.PI / 4);
  roof.translate(0, 0.9, 0);
  paintGeoColor(wall, 1, 1, 1);
  paintGeoColor(roof, 0.62, 0.25, 0.16);
  return mergeGeometries([wall, roof], false)!;
}

function buildGreenhouseGeo(): THREE.BufferGeometry {
  // Half-cylinder arched Çakırlar plastic greenhouse bay standing on y=0..1
  const cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 8, 1, false, 0, Math.PI);
  cyl.rotateZ(Math.PI / 2);
  cyl.rotateY(Math.PI / 2);
  cyl.scale(1, 2, 1);
  return cyl;
}

function paintGeoColor(geo: THREE.BufferGeometry, r: number, g: number, b: number): THREE.BufferGeometry {
  const count = geo.attributes.position.count;
  const cols = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    cols[i * 3] = r;
    cols[i * 3 + 1] = g;
    cols[i * 3 + 2] = b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

function buildPalmTreeGeo(far = false): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.17, 0.3, 8.4, far ? 4 : 8, far ? 2 : 14, far);
  const tp = trunk.attributes.position;
  for (let i = 0; i < tp.count; i++) {
    const y = tp.getY(i) + 4.2, ring = 1 + (Math.round((y / 8.4) * 14) % 2) * 0.12;
    tp.setXYZ(i, tp.getX(i) * ring - (y / 8.4) ** 2 * 0.4, y, tp.getZ(i) * ring);
  }
  trunk.computeVertexNormals();
  parts.push(paintGeoColor(prepForMerge(trunk), 0.30, 0.225, 0.155));
  // Arching fronds: a V-shaped, tapering strip that droops towards the tip.
  for (let i = 0; i < 20; i += far ? 1.7 : 1) {
    const len = 2.9 + ((i | 0) % 3) * 0.35, lift = 0.95 - (i / 20) * 1.35, seg = far ? 2 : 6;
    const pos: number[] = [], col: number[] = [];
    const pt = (t: number, side: number): number[] => {
      const w = 0.42 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.9)) * side * (far ? 1.5 : 1);
      return [w, Math.sin(lift) * len * t - 1.7 * t * t - Math.abs(w) * 0.55, Math.cos(lift) * len * t];
    };
    for (let k = 0; k < seg; k++) {
      const a = k / seg, b = (k + 1) / seg, sh = 0.75 + 0.35 * a - (i / 20) * 0.2;
      for (const side of [-1, 1]) {
        pos.push(...pt(a, 0), ...pt(b, 0), ...pt(b, side), ...pt(a, 0), ...pt(b, side), ...pt(a, side));
        for (let v = 0; v < 6; v++) col.push(0.125 * sh, 0.20 * sh, 0.06 * sh);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, j) => (j % 3 === 1 ? 1 : 0)), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((pos.length / 3) * 2).fill(0), 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.rotateY(i * 2.399);
    g.translate(-0.4, 8.35, 0);
    parts.push(g);
  }
  return mergeGeometries(parts, false)!;
}

function buildCragGeo(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 3);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const big = valueNoise(x * 1.6 + y * 0.9 + 20, z * 1.6 - y * 0.7 + 20);
    const ledge = Math.abs(valueNoise(x * 3.7 - y * 2.1 + 40, z * 3.7 + y * 2.6 + 40) - 0.5);
    const k = 0.72 + big * 0.5 + ledge * 0.28;
    p.setXYZ(i, x * k, Math.min(y * k, 0.62 + ledge * 0.25) * 0.8, z * k);
  }
  g.computeVertexNormals();
  return g;
}

function buildGuardrailGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const beam = prepForMerge(new THREE.BoxGeometry(0.14, 0.34, 4.0));
  beam.translate(0, 0.74, 0);
  parts.push(beam);
  const postA = prepForMerge(new THREE.BoxGeometry(0.10, 0.82, 0.10));
  postA.translate(0.06, 0.41, -1.65);
  parts.push(postA);
  const postB = prepForMerge(new THREE.BoxGeometry(0.10, 0.82, 0.10));
  postB.translate(0.06, 0.41, 1.65);
  parts.push(postB);
  return mergeGeometries(parts, false)!;
}

export class KonyaaltiFeslikanWorld implements GameWorld {
  readonly mapId: MapId;
  readonly group = new THREE.Group();
  readonly spawns: Record<string, ProvingGroundSpawn> = {};
  mireAt?: (x: number, z: number) => number;
  slickAt?: (x: number, z: number) => number;
  readonly winchAnchors: WinchAnchor[];
  readonly bounds: WorldBounds;
  readonly halfSize: number;

  private readonly dem: KonyaaltiMapJson['dem'];
  private readonly demHeights: Float32Array;
  private readonly routePts: Float32Array;
  private readonly routeW: Float32Array;
  private readonly routeC: number[] | undefined;
  private readonly navRoads: MapRoadPolyline[] = [];
  private readonly navCheckpoints: MapNavCheckpoint[] = [];
  private readonly coastline: number[][];
  private readonly waterways: Array<{ w: number; pts: number[] }>;
  private readonly waterSegs: WaterSegment[] = [];

  private readonly segments: RoadSegment[] = [];
  private readonly roadGrid = new Map<number, number[]>();
  private readonly waterGrid = new Map<number, number[]>();
  private readonly roadTileIndex = new Map<number, TilePolyline[]>();
  private readonly buildings: BuildingRecord[] = [];
  private readonly buildingChunkGrid = new Map<number, BuildingRecord[]>();

  private readonly terrainChunks = new Map<number, TerrainChunk>();
  private readonly roadTiles = new Map<number, RoadTile>();
  private readonly backdropCut = new THREE.Vector3(0, 0, TERRAIN_CHUNK_SIZE * 3.45);
  private lastChunkIx = -99999;
  private lastChunkIz = -99999;
  private lastRoadIx = -99999;
  private lastRoadIz = -99999;
  private propsDirty = true;

  private readonly near: NearGround;
  private readonly mid: MidGround;
  private readonly grassFar: THREE.Mesh;
  /** Tracks as they are seen from afar */
  private readonly tracks = new TrackMap();
  private readonly grass: THREE.Mesh;
  private readonly pine: PineAssets;
  private readonly propCache = new Map<number, ChunkProps>();
  private job: ChunkJob | null = null;
  private readonly poolCenter = new THREE.Vector2(1e9, 1e9);
  private guardMatrices: number[] = [];
  private guardObstacles: Obstacle[] = [];
  private primaryVerts: PolyVertex[] = [];
  private readonly guardCenter = new THREE.Vector2(1e9, 1e9);
  private obstacleList: Obstacle[] = [];
  private readonly obstacleCenter = new THREE.Vector2(1e9, 1e9);
  private readonly biome: Biome = { dirt: 0, grass: 0, mud: 0, sand: 0, rock: 0, wet: 0, litter: 0, snow: 0 };
  private readonly terrainMat: THREE.MeshStandardMaterial;
  private readonly roadMats: Record<RoadBucketKind, THREE.MeshStandardMaterial>;
  private readonly waterCtrl: ReturnType<typeof createRealisticWaterMaterial>;
  private readonly ownedGeos: THREE.BufferGeometry[] = [];
  private readonly ownedMats: THREE.Material[] = [];
  private readonly ownedTextures: THREE.Texture[] = [];

  // Global pooled InstancedMeshes (~7 draw calls total!)
  private readonly poolApts: THREE.InstancedMesh;
  private readonly poolHouses: THREE.InstancedMesh;
  private readonly poolGreenhouses: THREE.InstancedMesh;
  private readonly poolPalms: THREE.InstancedMesh;
  private readonly poolPalmsFar: THREE.InstancedMesh;
  /** Trunks, crowns and distant shapes of the second kind of tree */
  private poolOthers: [THREE.InstancedMesh, THREE.InstancedMesh, THREE.InstancedMesh] | null = null;
  private readonly moreWaters: Array<ReturnType<typeof createRealisticWaterMaterial>> = [];
  private readonly poolPinesFar: THREE.InstancedMesh;
  private readonly poolPineTrunks: THREE.InstancedMesh;
  private readonly poolPineCanopies: THREE.InstancedMesh;
  private poolPineLight: THREE.InstancedMesh | null = null;
  private readonly poolCrags: THREE.InstancedMesh;
  private readonly poolGuardrails: THREE.InstancedMesh;

  private readonly _dummy = new THREE.Object3D();
  private readonly _tmpColor = new THREE.Color();

  // Scratch result fields for GC-free height queries
  private _blendedY = 0;
  private _onRoad = false;
  private _roadSurf: SurfaceType = 'asphalt';
  private _roadTx = 0;
  private _roadTy = 0;
  private _roadCb = 0;
  private _roadTz = 1;
  private _minRoadDist = Infinity;
  private _minRoadHalfW = 4.0;
  private _nearestRoadY = 0;
  private readonly _normalTmp = new THREE.Vector3(0, 1, 0);

  constructor(data: KonyaaltiMapJson, private readonly renderer: THREE.WebGLRenderer, tex: GameTextures, city: CityJson | null = null, private readonly theme: WorldTheme | null = null) {
    this.mapId = theme?.mapId ?? 'konyaalti_feslikan';
    this.winchAnchors = theme?.winchAnchors ?? [];
    if (theme?.mireAt) this.mireAt = (x, z) => theme.mireAt!(x, z);
    if (theme?.slickAt) this.slickAt = (x, z) => theme.slickAt!(x, z);
    this.group.name = 'KonyaaltiFeslikanWorld';
    this.dem = data.dem;
    this.demHeights = Float32Array.from(data.dem.heights);
    this.routePts = Float32Array.from(data.route);
    const rvCount = Math.floor(this.routePts.length / 3);
    this.routeC = data.routeC;
    this.routeW = new Float32Array(rvCount);
    for (let i = 0; i < rvCount; i++) {
      this.routeW[i] = data.routeW && Number.isFinite(data.routeW[i]) ? data.routeW[i] : 3.6;
    }

    this.coastline = data.coastline ?? [];
    this.waterways = data.waterways ?? [];

    // Safe playable world bounds inside DEM
    const inset = 360;
    this.bounds = {
      minX: data.dem.minX + inset,
      maxX: data.dem.maxX - inset,
      minZ: data.dem.minZ + inset,
      maxZ: data.dem.maxZ - inset
    };
    this.halfSize = Math.max(
      Math.abs(this.bounds.maxX),
      Math.abs(this.bounds.minX),
      Math.abs(this.bounds.maxZ),
      Math.abs(this.bounds.minZ)
    );

    this.near = new NearGround((x, z, out) => this.evalNear(x, z, out), 1, true, theme !== null);
    this.near.onTrack = (x0, z0, x1, z1, w, worn, d) => this.tracks.mark(x0, z0, x1, z1, w, worn, d);
    if (theme?.detail) this.near.detail = (x, z, h, d) => theme.detail!(x, z, h, d);
    this.mid = new MidGround(this.near.describeMid, this.near.uniforms.uNRect);
    this.mid.patched = !!theme?.fineWhere;
    // Chunks and dirt tracks are replaced by the ring wherever that lies
    const cut = { ...this.near.uniforms, uNRect: { value: this.mid.rect } };
    const look = theme?.look, region = theme?.fineWhere;
    const midMat = createGroundMaterial('mid', tex.ground, { mid: this.mid.uniforms, trackMap: this.tracks.texture, look, region, lush: theme?.lush });
    this.mid.material = midMat;
    const nearMat = createGroundMaterial('near', tex.ground, { near: this.near.uniforms, trackMap: this.tracks.texture, look, region, lush: theme?.lush });
    this.near.material = nearMat;
    this.terrainMat = createGroundMaterial('chunk', tex.ground, { near: cut, look, lush: theme?.lush });
    this.grass = createGrassField(tex.foliage, this.near.uniforms, GRASS_TUFTS);
    this.near.mesh.add(this.grass);
    this.grassFar = createGrassField(tex.foliage, this.mid.uniforms, GRASS_FAR_TUFTS, { cell: MG_CELL, size: 192, n: MG_N });
    this.mid.mesh.add(this.grassFar);
    if (theme?.lush === true) for (const g of [this.grass, this.grassFar]) (g.material as THREE.MeshStandardMaterial).color.setRGB(0.62, 1.02, 0.60);
    this.group.add(this.near.mesh, this.mid.mesh);
    this.ownedMats.push(this.terrainMat, nearMat, midMat, this.grassFar.material as THREE.Material, this.grass.material as THREE.Material);


    const makeRoadMat = (units: number, old = false) => {
      const m = createRoadMaterial({ units, old, tread: this.near.uniforms.uTread, treadAt: this.near.uniforms.uTreadAt!, print: this.near.uniforms.uPrint!, treadRect: this.near.uniforms.uNRect, trackMap: this.tracks.texture, farCut: this.backdropCut });
      this.ownedMats.push(m);
      return m;
    };

    this.roadMats = {
      primary: makeRoadMat(-6),
      oneway: makeRoadMat(-4),
      village: makeRoadMat(-3, true),
      dirt: createGroundMaterial('chunk', tex.ground, { near: cut, farCut: this.backdropCut, look, lush: theme?.lush })
    };

    this.ownedMats.push(this.roadMats.dirt);

    // Animated Mediterranean / Boğaçay water shader
    this.waterCtrl = createRealisticWaterMaterial({
      shallowColor: theme ? theme.waterColors?.[0] ?? 0x4a4632 : 0x0f7d8f,
      deepColor: theme ? theme.waterColors?.[1] ?? 0x241f14 : 0x072d47,
      fogColor: new THREE.Color().setRGB(HORIZON_SRGB.x, HORIZON_SRGB.y, HORIZON_SRGB.z, THREE.SRGBColorSpace).getHex(),
      fogDensity: 0.00028,
      waveScale: 0.14,
      opacityBase: 0.90,
      transparent: false
    });
    this.ownedMats.push(this.waterCtrl.material);
    this.waterCtrl.material.userData.more = (theme?.moreWaters ?? []).map(([shallowColor, deepColor]) => {
      const w = createRealisticWaterMaterial({ shallowColor, deepColor, fogColor: new THREE.Color().setRGB(HORIZON_SRGB.x, HORIZON_SRGB.y, HORIZON_SRGB.z, THREE.SRGBColorSpace).getHex(), fogDensity: 0.00028, waveScale: 0.14, opacityBase: 0.90, transparent: false });
      this.moreWaters.push(w);
      this.ownedMats.push(w.material);
      return w.material;
    });

    // Build global pooled InstancedMeshes (7 draw calls total!)
    const aptTex = createApartmentFacadeTexture();
    const houseTex = createVillageHouseTexture();
    this.ownedTextures.push(aptTex, houseTex);

    const aptGeo = buildApartmentGeo();
    const houseGeo = buildVillageHouseGeo();
    const ghGeo = buildGreenhouseGeo();
    const palmGeo = buildPalmTreeGeo(), palmFar = buildPalmTreeGeo(true);
    this.pine = theme?.plants?.(tex.foliage) ?? createPineAssets(renderer, tex.foliage, theme !== null, theme?.snowEdge ?? theme?.snowLine);
    const cragGeo = buildCragGeo();
    const guardGeo = buildGuardrailGeo();
    this.ownedGeos.push(aptGeo, houseGeo, ghGeo, palmGeo, palmFar, this.pine.trunk, this.pine.canopy, this.pine.far, cragGeo, guardGeo);

    const aptMat = createFacadeMaterial(aptTex);
    const houseMat = new THREE.MeshStandardMaterial({ map: houseTex, vertexColors: true, roughness: 0.88 });
    houseMat.onBeforeCompile = (s) => litWindows(s, 'vMapUv * 3.0', 0.45);
    houseMat.customProgramCacheKey = () => 'village-house';
    const ghMat = new THREE.MeshStandardMaterial({ color: 0xe6ebee, roughness: 0.36, metalness: 0.08 });
    const foliageMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide });
    const cragMat = createGroundMaterial('rock', tex.ground, { look, placed: theme?.otherAt !== undefined });
    const guardMat = new THREE.MeshStandardMaterial({ color: 0x9aa4af, metalness: 0.72, roughness: 0.38 });
    this.ownedMats.push(aptMat, houseMat, ghMat, foliageMat, cragMat, guardMat, this.pine.trunkMat, this.pine.canopyMat, this.pine.farMat);
    for (const m of [aptMat, houseMat, ghMat, foliageMat, guardMat]) weatherSurface(m);
    seeThrough(foliageMat);

    const makePool = (geo: THREE.BufferGeometry, mat: THREE.Material, max: number, name: string) => {
      const im = new THREE.InstancedMesh(geo, mat, max);
      im.count = 0;
      im.name = name;
      im.frustumCulled = false;
      im.castShadow = false;
      im.receiveShadow = true;
      this.group.add(im);
      return im;
    };

    this.poolApts = makePool(aptGeo, aptMat, MAX_APTS, 'PoolApartments');
    this.poolHouses = makePool(houseGeo, houseMat, MAX_HOUSES, 'PoolVillageHouses');
    this.poolGreenhouses = makePool(ghGeo, ghMat, MAX_GREENHOUSES, 'PoolGreenhouses');
    this.poolPalms = makePool(palmGeo, foliageMat, MAX_PALMS, 'PoolPalms');
    this.poolPalmsFar = makePool(palmFar, foliageMat, MAX_PALMS, 'PoolPalmsFar');
    this.poolPinesFar = makePool(this.pine.far, this.pine.farMat, theme?.pines ?? MAX_PINES, 'PoolPinesFar');
    this.poolPineTrunks = makePool(this.pine.trunk, this.pine.trunkMat, MAX_PINES_NEAR, 'PoolPineTrunks');
    this.poolPineCanopies = makePool(this.pine.canopy, this.pine.canopyMat, MAX_PINES_NEAR, 'PoolPineCanopies');
    this.poolPineTrunks.castShadow = this.poolPineCanopies.castShadow = true;
    if (this.pine.light) {
      this.ownedGeos.push(this.pine.light);
      this.poolPineLight = makePool(this.pine.light, this.pine.canopyMat, MAX_PINES_NEAR, 'PoolPineLight');
      this.poolPineLight.castShadow = true;
    }
    const other = theme?.otherPlants?.(tex.foliage);
    if (other) {
      this.ownedGeos.push(other.trunk, other.canopy, other.far);
      this.ownedMats.push(other.trunkMat, other.canopyMat, other.farMat);
      this.poolOthers = [makePool(other.trunk, other.trunkMat, MAX_PINES_NEAR, 'PoolOtherTrunks'), makePool(other.canopy, other.canopyMat, MAX_PINES_NEAR, 'PoolOtherCanopies'), makePool(other.far, other.farMat, 5000, 'PoolOtherFar')];
      this.poolOthers[0].castShadow = this.poolOthers[1].castShadow = true;
    }
    this.poolCrags = makePool(cragGeo, cragMat, MAX_CRAGS, 'PoolKarstCrags');
    this.poolGuardrails = makePool(guardGeo, guardMat, MAX_GUARDRAILS, 'PoolGuardrails');

    // Index waterways for riverbed carving & GPS
    for (const ww of this.waterways) {
      const pts = ww.pts;
      const hw = Math.max(4, ww.w * 0.5);
      for (let i = 0; i < pts.length - 2; i += 2) {
        const ax = pts[i];
        const az = pts[i + 1];
        const bx = pts[i + 2];
        const bz = pts[i + 3];
        const dx = bx - ax;
        const dz = bz - az;
        const lenSq = dx * dx + dz * dz;
        if (lenSq < 1) continue;
        const idx = this.waterSegs.length;
        this.waterSegs.push({ ax, az, bx, bz, dx, dz, lenSq, halfWidth: hw });
        const pad = hw + 22;
        const ix0 = Math.floor((Math.min(ax, bx) - pad) / CELL_SIZE);
        const ix1 = Math.floor((Math.max(ax, bx) + pad) / CELL_SIZE);
        const iz0 = Math.floor((Math.min(az, bz) - pad) / CELL_SIZE);
        const iz1 = Math.floor((Math.max(az, bz) + pad) / CELL_SIZE);
        for (let iz = iz0; iz <= iz1; iz++) {
          for (let ix = ix0; ix <= ix1; ix++) {
            const k = packKey(ix, iz);
            let list = this.waterGrid.get(k);
            if (!list) {
              list = [];
              this.waterGrid.set(k, list);
            }
            list.push(idx);
          }
        }
      }
    }

    // Index buildings by chunk for instant pooled refresh
    if (Array.isArray(data.buildings)) {
      const bArr = data.buildings;
      for (let i = 0; i + 6 < bArr.length; i += 7) {
        const rec: BuildingRecord = {
          cx: bArr[i],
          cz: bArr[i + 1],
          sx: bArr[i + 2],
          sz: bArr[i + 3],
          yaw: bArr[i + 4],
          h: bArr[i + 5],
          kind: (bArr[i + 6] === 0 || bArr[i + 6] === 2 ? bArr[i + 6] : 1) as 0 | 1 | 2
        };
        if (city && rec.cx > CITY_BOX[0] && rec.cx < CITY_BOX[1] && rec.cz > CITY_BOX[2] && rec.cz < CITY_BOX[3]) continue;
        this.buildings.push(rec);
        const cix = Math.floor(rec.cx / TERRAIN_CHUNK_SIZE);
        const ciz = Math.floor(rec.cz / TERRAIN_CHUNK_SIZE);
        const k = packKey(cix, ciz);
        let list = this.buildingChunkGrid.get(k);
        if (!list) {
          list = [];
          this.buildingChunkGrid.set(k, list);
        }
        list.push(rec);
      }
    }

    if (city) this.planCity(data, city);

    // Register primary route (with variable routeW)
    const primaryVerts = this.buildSubdividedRouteVerts();
    if (city) this.fitWidths(primaryVerts, 0, 0, 0);
    this.primaryVerts = primaryVerts;
    this.levelHairpins(primaryVerts);
    this.setMiters(primaryVerts);
    this.registerPolyVerts(primaryVerts, theme ? 3 : 0, true);
    this.clipAndIndexPolyline(theme ? 'dirt' : 'primary', primaryVerts, 0);

    // Register deduplicated OSM road network
    // Major roads first: minor ones are welded onto whatever is already registered.
    for (const { r, lanes } of this.roadList(data, city)) {
      const flat = Float32Array.from(r.pts);
      this.navRoads.push({ roadClass: r.c, halfWidth: r.w, pts: flat });

      const vList: PolyVertex[] = [];
      let vDist = 0;
      for (let i = 0; i + 2 < flat.length; i += 3) {
        const x = flat[i];
        const y = flat[i + 1];
        const z = flat[i + 2];
        if (vList.length > 0) {
          const prev = vList[vList.length - 1];
          vDist += Math.hypot(x - prev.x, z - prev.z);
        }
        vList.push({ x, y: this.streetLevel(x, y, z), z, hw: r.ws?.[i / 3] ?? r.w, cb: r.cs?.[i / 3] ?? 0, v: vDist, ln: r.c >= 2 ? 0 : lanes });
      }
      if (vList.length < 2) continue;

      const sub = this.subdividePolyVerts(vList, 8);
      if (city && r.c <= 2) this.fitWidths(sub, r.w, lanes, this.roadCount);
      this.levelHairpins(sub);
      this.setMiters(sub);
      const ribbon = this.weldToRoads(sub);
      this.registerPolyVerts(sub, r.c, false);
      if (this.plan && r.c <= 2 && lanes !== -1) this.trafficRoads.push({ roadClass: r.c, lanes, pts: sub });

      const bucket: RoadBucketKind =
        r.c === 3 ? 'dirt' : r.c === 2 ? 'village' : r.ow === 1 ? 'oneway' : 'primary';
      this.clipAndIndexPolyline(bucket, ribbon, this.roadCount - 1);
    }

    // Register checkpoints & spawns
    for (const cp of data.checkpoints) {
      this.spawns[cp.id] = {
        id: cp.id,
        nameTr: cp.nameTr,
        x: cp.x,
        z: cp.z,
        headingRad: cp.headingRad
      };
      if (cp.hidden) continue;
      this.navCheckpoints.push({
        id: cp.id,
        nameTr: cp.nameTr,
        x: cp.x,
        z: cp.z,
        distKm: cp.distKm,
        altM: cp.altM
      });
    }

    // Build distant Beydağları backdrop, animated Mediterranean Sea, Boğaçay River & bridge parapets
    this.buildDistantBackdropAndWater(tex.ground);
    this.buildWaterwaysMesh();
    this.buildCheckpointSigns(data.checkpoints);

    if (this.plan) this.buildCity();
    if (city) this.buildTraffic(city, primaryVerts);
    if (theme) {
      const before = this.group.children.length;
      const own = theme.decorate(this.group, (x, z) => { this.evalNear(x, z, this._probe); return this._probe.height; }, this.waterCtrl.material);
      this.ownedGeos.push(...own.geos);
      this.ownedMats.push(...own.mats);
      this.ownedTextures.push(...own.textures);
      this.built = this.group.children.slice(before);
      for (const t of theme.edgeTrees) {
        const k = packKey(Math.floor(t[0] / TERRAIN_CHUNK_SIZE), Math.floor(t[1] / TERRAIN_CHUNK_SIZE)), l = this.edgeTrees.get(k);
        if (l) l.push(t); else this.edgeTrees.set(k, [t]);
      }
    }

    this.yards = new ShopYards(this.mapId, (x, z) => this.evalHeightAndSurface(x, z).height);
    // Pre-stream around Konyaaltı Atatürk Blv spawn
    const sp0 = this.spawns.konyaalti ?? Object.values(this.spawns)[0] ?? { id: 'konyaalti', nameTr: 'Konyaaltı', x: 0, z: 0, headingRad: 0 };
    this.updateStreaming(new THREE.Vector3(sp0.x, 19, sp0.z), true);
  }

  /** What stands beside the roads, for the big map */
  private built: THREE.Object3D[] = [];
  private yards: ShopYards | null = null;
  private readonly edgeTrees = new Map<number, Array<[number, number, number, number]>>();
  private readonly _probe: NearBase = { height: 0, coarse: 0, roadDist: 0, roadHalfW: 0, paved: 0, dirtRoad: 0, waterY: 0, wet: 0, dirt: 0, grass: 0, mud: 0, sand: 0, rock: 0, snow: 0, litter: 0, urban: 0, gap: 0, hard: 0 };

  // --- town -----------------------------------------------------------------------------------------------------------

  private plan: CityPlan | null = null;
  private routeLn: number[] = [];
  /** Points of the one-way main roads: x, z, tangent, road number */
  private carriageways: Array<[number, number, number, number, number]> = [];
  private cityHouses: CityBuildings | null = null;
  private readonly squarePieces = new Map<number, StreetPiece[]>();

  /** Works out where the town is and how high it lies, before any road is laid. */
  private planCity(data: KonyaaltiMapJson, city: CityJson): void {
    const plan = new CityPlan(city), R = this.routePts, n = R.length / 3;
    this.routeLn = city.routeLanes;
    const line: Array<{ x: number; y: number; z: number; main: boolean }> = [];
    for (let i = 0; i + 1 < n; i++) {
      const dx = R[i * 3 + 3] - R[i * 3], dy = R[i * 3 + 4] - R[i * 3 + 1], dz = R[i * 3 + 5] - R[i * 3 + 2], l = Math.hypot(dx, dz), k = Math.max(1, Math.ceil(l / 10));
      if (R[i * 3] < plan.bounds.x0 - 500) break;
      for (let q = 0; q < k; q++) line.push({ x: R[i * 3] + (dx * q) / k, y: R[i * 3 + 1] + (dy * q) / k, z: R[i * 3 + 2] + (dz * q) / k, main: city.routeLanes[i] <= -2 });
    }
    plan.level(line, (x, z) => this.bareDem(x, z));
    // Real widths: 3.3 m per lane and a narrow margin
    for (let i = 0; i < n; i++) {
      const ln = city.routeLanes[i];
      if (ln && plan.urban(R[i * 3], R[i * 3 + 2]) > 0.3) this.routeW[i] = Math.max(this.routeW[i], Math.min(4, Math.abs(ln)) * 1.65 + 0.4);
    }
    const W = this.routeW.slice();
    for (let i = 1; i + 1 < n; i++) this.routeW[i] = (W[i - 1] + 2 * W[i] + W[i + 1]) / 4;
    const claims: Array<{ x: number; z: number; need: number }> = [], claim = (pts: ArrayLike<number>, need: (i: number) => number) => {
      for (let i = 0; i + 3 < pts.length; i += 3) {
        const dx = pts[i + 3] - pts[i], dz = pts[i + 5] - pts[i + 2], l = Math.hypot(dx, dz), k = Math.max(1, Math.ceil(l / 2.5));
        for (let q = 0; q <= k; q++) claims.push({ x: pts[i] + (dx * q) / k, z: pts[i + 2] + (dz * q) / k, need: need(i / 3) });
      }
    };
    claim(R, (i) => this.routeW[i] + 1.6);
    for (const { r } of this.roadList(data, null)) if (r.c <= 2) claim(r.pts, () => r.w + (r.c === 2 ? 0.7 : 1.6));
    this.roads = null;
    plan.clearRoads(claims);
    // Lanes leading into yards: those that run under a house are entrances of car parks and stay unbuilt.
    this.service = city.service.filter((p) => { for (let i = 0; i < p.length; i += 2) if (plan.houseGap(p[i] / 10, p[i + 1] / 10) < 2.6 || plan.areaAt(p[i] / 10, p[i + 1] / 10) === 'parking') return false; return true; });
    const cut = (pts: ArrayLike<number>, stride: number, id: number) => {
      for (let i = 0; i + stride < pts.length; i += stride) {
        const ax = pts[i], az = pts[i + stride - 1], dx = pts[i + stride] - ax, dz = pts[i + 2 * stride - 1] - az, l = Math.hypot(dx, dz) || 1;
        for (let d = 0; d < l; d += 6) this.carriageways.push([ax + (dx * d) / l, az + (dz * d) / l, dx / l, dz / l, id]);
      }
    };
    cut(R.subarray(0, 3 * Math.min(n, 400)), 3, 0);
    this.roadList(data, city).forEach(({ r, lanes }, i) => { if (r.c <= 1 && lanes < 0) cut(r.pts, 3, i + 1); });
    this.plan = plan;
  }

  private service: number[][] = [];
  private roads: Array<{ r: KonyaaltiMapJson['roads'][number]; lanes: number }> | null = null;

  /** All side roads, the important ones first, with lane counts and real widths where the town plan knows them. */
  private roadList(data: KonyaaltiMapJson, city: CityJson | null): Array<{ r: KonyaaltiMapJson['roads'][number]; lanes: number }> {
    if (this.roads) return this.roads;
    const list = data.roads.map((r, i) => {
      const known = city?.roadLanes[i], lanes = known ?? (r.ow ? -2 : 2), n = Math.abs(lanes);
      const w = known === undefined ? r.w : r.c <= 1 ? Math.max(r.w, n * 1.65 + (n === 1 ? 0.9 : 0.4)) : r.c === 2 ? (lanes < 0 ? 2.7 : 3.3) : r.w;
      return { r: { ...r, w }, lanes };
    });
    for (const p of city ? this.service : []) {
      const pts: number[] = [];
      for (let i = 0; i < p.length; i += 2) pts.push(p[i] / 10, this.bareDem(p[i] / 10, p[i + 1] / 10), p[i + 1] / 10);
      if (pts.length >= 6) list.push({ r: { c: 2, w: 2.3, pts }, lanes: -1 });
    }
    return (this.roads = list.sort((a, b) => a.r.c - b.r.c));
  }

  /** In town the streets lie on the levelled ground, not on heights guessed one by one. */
  private streetLevel(x: number, y: number, z: number): number {
    if (!this.plan) return y;
    const raw = this.bareDem(x, z), u = raw > 0.5 ? this.plan.urban(x, z) : 0;
    return u > 0 ? y + (Math.max(1.2, raw + this.plan.lift(x, z)) - y) * smoothstep(0.1, 0.6, u) : y;
  }

  /** Keeps two carriageways apart where the map draws them closer than they are wide, and narrows them smoothly. */
  private fitWidths(v: PolyVertex[], w: number, lanes: number, road: number): void {
    const main = road === 0;
    if (!main && lanes >= 0) return;
    for (let i = 0; i < v.length; i++) {
      const p = v[i], q = v[Math.min(v.length - 1, i + 1)], o = v[Math.max(0, i - 1)], l = Math.hypot(q.x - o.x, q.z - o.z) || 1, tx = (q.x - o.x) / l, tz = (q.z - o.z) / l;
      if (main && (p.ln ?? 0) >= 0) continue;
      if (!main) p.hw = w;
      let sep = 40;
      for (const [x, z, ux, uz, id] of this.carriageways) {
        const dx = x - p.x, dz = z - p.z;
        if (id === road || Math.abs(dx) > 40 || Math.abs(dz) > 40 || ux * tx + uz * tz > -0.9 || Math.abs(dx * tx + dz * tz) > 5) continue;
        sep = Math.min(sep, Math.abs(dz * tx - dx * tz));
      }
      if (sep > 4) p.hw = Math.max(2.9, Math.min(p.hw, (sep - 1.3) / 2));
    }
    for (let k = 0; k < 6; k++) for (let i = 1; i + 1 < v.length; i++) v[i].hw = Math.min(v[i].hw, (v[i - 1].hw + v[i].hw * 2 + v[i + 1].hw) / 4 + 0.05);
  }

  /** 0 open country .. 1 town; river banks stay natural. */
  private urbanAt(x: number, z: number): number {
    const u = this.plan ? this.plan.urban(x, z) : 0;
    if (u <= 0) return 0;
    const wd = this.queryWaterDist(x, z);
    return wd.dist > wd.halfW + 16 ? u : u * smoothstep(wd.halfW + 4, wd.halfW + 16, wd.dist);
  }

  private _walk = 0;

  /**
   * Signed distance to the nearest kerb (m), negative on the road; 14 when no road is near. Where two roads meet at an
   * angle their edges are joined by an arc, as real junctions have it. Sets `_walk` to the width of the pavement.
   */
  private streetGap(x: number, z: number): number {
    const list = this.roadGrid.get(packKey(Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE)));
    this._walk = 0;
    if (!list) return 14;
    let g1 = 14, g2 = 14, s1: RoadSegment | null = null, s2: RoadSegment | null = null;
    for (let i = 0; i < list.length; i++) {
      const s = this.segments[list[i]];
      if (s.roadClass > 2) continue;
      const t = clamp(((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.lenSq, 0, 1), dx = x - s.ax - s.dx * t, dz = z - s.az - s.dz * t;
      const g = Math.sqrt(dx * dx + dz * dz) - s.hwA - (s.hwB - s.hwA) * t;
      if (s1 && s.road === s1.road) { if (g < g1) { g1 = g; s1 = s; } }
      else if (g < g1) { g2 = g1; s2 = s1; g1 = g; s1 = s; }
      else if (g < g2) { g2 = g; s2 = s; }
    }
    if (!s1) return 14;
    this._walk = walkWidth(s1.roadClass);
    const k = s1.roadClass <= 1 || (s2 && s2.roadClass <= 1) ? 6 : 4.6, h = k - Math.abs(g1 - g2);
    if (!s2 || h <= 0) return g1;
    const dot = Math.abs(s1.dx * s2.dx + s1.dz * s2.dz) / (s1.len * s2.len);
    return dot > 0.95 ? g1 : g1 - ((h * h) / (4 * k)) * (1 - smoothstep(0.75, 0.95, dot));
  }

  /** Surface of the town as drawn: tarmac on the road, the pavement's level beside it. */
  private topAt(x: number, z: number): number {
    const e = this.evalHeightAndSurface(x, z), u = this.urbanAt(x, z), hw = e.roadHw, d = e.roadDist;
    const h = e.height + DECK_LIFT * Math.max(u, 1 - smoothstep(hw, hw + 1.8, d));
    return u > 0.01 && this.streetGap(x, z) > 0 ? h + KERB * smoothstep(0.3, 0.7, u) : h;
  }

  private nearestStreet(x: number, z: number): ReturnType<StreetWorld['nearestRoad']> {
    const list = this.roadGrid.get(packKey(Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE)));
    let best: RoadSegment | null = null, bg = Infinity, bt = 0;
    for (const i of list ?? []) {
      const s = this.segments[i];
      if (s.roadClass > 2) continue;
      const t = clamp(((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.lenSq, 0, 1), g = Math.hypot(x - s.ax - s.dx * t, z - s.az - s.dz * t) - s.halfWidth;
      if (g < bg) { bg = g; best = s; bt = t; }
    }
    if (!best) return null;
    return { d: bg + best.halfWidth, x: best.ax + best.dx * bt, z: best.az + best.dz * bt, tx: best.dx / best.len, tz: best.dz / best.len, hw: best.hwA + (best.hwB - best.hwA) * bt, oneway: best.oneway, roadClass: best.roadClass, road: best.road };
  }

  private medianAt(x: number, z: number, tx: number, tz: number, road: number): boolean {
    for (const i of this.roadGrid.get(packKey(Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE))) ?? []) {
      const s = this.segments[i];
      if (s.road === road || !s.oneway || s.roadClass > 1 || (s.dx * tx + s.dz * tz) / s.len > -0.85) continue;
      const t = clamp(((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.lenSq, 0, 1);
      if (Math.hypot(x - s.ax - s.dx * t, z - s.az - s.dz * t) < s.halfWidth + 12) return true;
    }
    return false;
  }

  /** The planted strip between the carriageways, seen from a point beside one of them */
  private onMedian(x: number, z: number): boolean {
    const r = this.nearestStreet(x, z);
    return r !== null && r.oneway && r.roadClass <= 1 && this.medianAt(x, z, r.tx, r.tz, r.road);
  }

  private pavedAt(x: number, z: number): boolean | null {
    const cx = Math.floor(x / TERRAIN_CHUNK_SIZE), cz = Math.floor(z / TERRAIN_CHUNK_SIZE), d = this.squares.get(packKey(cx, cz))?.data;
    return d ? d.paved[Math.floor(z - cz * TERRAIN_CHUNK_SIZE) * TERRAIN_CHUNK_SIZE + Math.floor(x - cx * TERRAIN_CHUNK_SIZE)] === 1 : null;
  }

  private addPieces(verts: PolyVertex[], roadClass: number, road: number): void {
    if (!this.plan || roadClass > 2) return;
    for (let i = 0; i + 1 < verts.length; i++) {
      const a = verts[i], b = verts[i + 1], len = Math.hypot(b.x - a.x, b.z - a.z), mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
      if (len < 0.02 || this.plan.urban(mx, mz) < 0.3) continue;
      const k = packKey(Math.floor(mx / TERRAIN_CHUNK_SIZE), Math.floor(mz / TERRAIN_CHUNK_SIZE)), l = this.squarePieces.get(k);
      const p: StreetPiece = { ax: a.x, az: a.z, bx: b.x, bz: b.z, amx: a.outX!, amz: a.outZ!, bmx: b.inX!, bmz: b.inZ!, hwA: a.hw, hwB: b.hw, roadClass, oneway: (a.ln ?? 0) < 0, road, v: a.v, len };
      if (l) l.push(p); else this.squarePieces.set(k, [p]);
    }
  }

  // --- streaming of the town ---

  private readonly squares = new Map<number, { cix: number; ciz: number; data: CitySquare | null; mesh: THREE.Mesh | null; near: THREE.Group | null }>();
  private readonly balconies = new Map<number, { ix: number; iz: number; mesh: THREE.Mesh | null }>();
  private readonly cityPools = new Map<PropKind, { near: THREE.InstancedMesh | null; far: THREE.InstancedMesh; max: number; reach: number }>();
  private flatMat: THREE.MeshStandardMaterial | null = null;
  private cityTime = { value: 0 };
  private readonly cityCenter = new THREE.Vector2(1e9, 1e9);
  private readonly streetView: StreetWorld = {
    get plan(): CityPlan { throw new Error('no plan'); },
    pieces: (x, z) => this.squarePieces.get(packKey(x, z)) ?? [],
    gap: remember((x, z) => this.streetGap(x, z)),
    top: remember((x, z) => this.topAt(x, z)),
    median: (x, z, tx, tz, road) => this.medianAt(x, z, tx, tz, road),
    nearestRoad: (x, z) => this.nearestStreet(x, z)
  };

  private buildCity(): void {
    const plan = this.plan!;
    Object.defineProperty(this.streetView, 'plan', { value: plan });
    this.cityHouses = new CityBuildings(plan, (x, z) => this.topAt(x, z), (x, z) => {
      const r = this.nearestStreet(x, z);
      return r && r.roadClass <= 1 ? r.d - r.hw : r && r.roadClass === 2 ? r.d - r.hw + 9 : Infinity;
    });
    this.group.add(this.cityHouses.group);
    const flat = createFlatMaterial(), props = createPropModels();
    this.flatMat = flat.material;
    this.cityTime = props.time;
    this.ownedMats.push(flat.material, ...props.materials);
    this.ownedTextures.push(flat.texture, ...props.textures);
    for (const kind of Object.keys(PROP_LIMITS) as PropKind[]) {
      const [max, reach] = PROP_LIMITS[kind], { geo, mat, shadow, far } = props.models[kind];
      this.ownedGeos.push(geo);
      if (far) this.ownedGeos.push(far);
      const pool = (n: number, cast: boolean) => {
        const m = new THREE.InstancedMesh(cast ? geo : far ?? geo, mat, n);
        m.count = 0;
        m.visible = false;
        m.frustumCulled = false;
        m.castShadow = cast;
        m.receiveShadow = true;
        m.name = `City-${kind}`;
        this.group.add(m);
        return m;
      };
      this.cityPools.set(kind, { near: shadow ? pool(Math.min(max, 160), true) : null, far: pool(max, false), max, reach });
    }
  }

  traffic: CityTraffic | null = null;
  private trafficRoads: TrafficRoad[] = [];

  private buildTraffic(city: CityJson, main: PolyVertex[]): void {
    const b = this.plan!.bounds, inside = (p: PolyVertex) => p.x > b.x0 && p.x < b.x1 && p.z > b.z0 && p.z < b.z1;
    const roads: TrafficRoad[] = [];
    // The surveyed main road changes between two-way and one half of a divided road.
    const cut = (r: TrafficRoad, ln: (p: PolyVertex) => number) => {
      let run: PolyVertex[] = [], lanes = 0;
      const flush = () => { if (run.length > 1) roads.push({ roadClass: r.roadClass, lanes, pts: run }); run = []; };
      for (const p of r.pts as PolyVertex[]) {
        if (!inside(p)) { flush(); continue; }
        if (run.length && ln(p) !== lanes) { run.push(p); flush(); }
        lanes = ln(p);
        run.push(p);
      }
      flush();
    };
    cut({ roadClass: 0, lanes: 2, pts: main }, (p) => p.ln || 2);
    for (const r of this.trafficRoads) cut(r, () => r.lanes);
    this.trafficRoads = [];
    const lights: TrafficLight[] = [];
    for (const [cx, cz, on] of city.crossings) {
      const r = on ? this.nearestStreet(cx / 10, cz / 10) : null;
      if (r && r.d <= r.hw + 1 && !lights.some((l) => Math.hypot(l.x - r.x, l.z - r.z) < 5)) lights.push(r);
    }
    this.traffic = new CityTraffic(roads, lights, (x, z) => this.topAt(x, z));
    this.group.add(this.traffic.group);
  }

  private streamCity(x: number, z: number, now: boolean): void {
    if (!this.plan) return;
    const cx = Math.floor(x / TERRAIN_CHUNK_SIZE), cz = Math.floor(z / TERRAIN_CHUNK_SIZE), b = this.plan.bounds;
    if (x < b.x0 - 1500 || x > b.x1 + 1500 || z < b.z0 - 1500 || z > b.z1 + 1500) {
      if (this.squares.size === 0) return;
    }
    let changed = false;
    for (const [k, s] of this.squares) {
      const d = Math.max(Math.abs(s.cix - cx), Math.abs(s.ciz - cz));
      if (d > 4) {
        if (s.mesh) { this.group.remove(s.mesh); s.mesh.geometry.dispose(); }
        if (s.near) { this.group.remove(s.near); s.near.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); }
        this.squares.delete(k);
        changed = true;
      } else if (s.near) s.near.visible = d <= 1;
    }
    // Balconies within 150 m of the car
    for (const [k, c] of this.balconies) if (this.cellGap(c.ix, c.iz, x, z) > 210) {
      if (c.mesh) { this.group.remove(c.mesh); c.mesh.geometry.dispose(); }
      this.balconies.delete(k);
    }
    // What is far away waits for the pause between two frames; only a gap close by takes time from the frame itself.
    let urgent = this.idle === null;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) urgent ||= !this.squares.get(packKey(cx + dx, cz + dz))?.data;
    const deadline = performance.now() + (now ? Infinity : urgent ? CITY_BUDGET_MS : 0.6);
    while (this.cityStep(x, z, now) && performance.now() < deadline);
    if (!now && this.idle === undefined && typeof requestIdleCallback === 'function') {
      this.idle = requestIdleCallback((d) => {
        this.idle = undefined;
        if (!this.disposed) while (d.timeRemaining() > 3 && this.cityStep(x, z, false));
      });
    }
    changed ||= this.cityChanged;
    this.cityChanged = false;
    if (changed || Math.hypot(x - this.cityCenter.x, z - this.cityCenter.y) > 24) this.fillCityPools(x, z);
  }

  /** Pending work for the pause after a frame; null where the browser has no such pauses */
  private idle: number | null | undefined = typeof requestIdleCallback === 'function' ? undefined : null;
  private cityJob: Generator<void, void> | null = null;
  private cityChanged = false;
  private disposed = false;

  private cellGap(ix: number, iz: number, x: number, z: number): number {
    const off = (i: number, v: number): number => Math.max(0, i * BALCONY_CELL - v, v - (i + 1) * BALCONY_CELL);
    return Math.hypot(off(ix, x), off(iz, z));
  }

  /** One small piece of building work around (x, z); false when everything stands. */
  private cityStep(x: number, z: number, now: boolean): boolean {
    this.cityJob ??= this.nextCityJob(x, z, now);
    if (!this.cityJob) return false;
    if (this.cityJob.next().done) this.cityJob = null;
    return true;
  }

  private nextCityJob(x: number, z: number, now: boolean): Generator<void, void> | null {
    const cx = Math.floor(x / TERRAIN_CHUNK_SIZE), cz = Math.floor(z / TERRAIN_CHUNK_SIZE), bx = Math.floor(x / BALCONY_CELL), bz = Math.floor(z / BALCONY_CELL);
    let best: [number, number] | null = null, bd = Infinity;
    for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
      const d = Math.hypot((cx + dx + 0.5) * TERRAIN_CHUNK_SIZE - x, (cz + dz + 0.5) * TERRAIN_CHUNK_SIZE - z);
      if (d < bd && !this.squares.has(packKey(cx + dx, cz + dz)) && (!now || Math.max(Math.abs(dx), Math.abs(dz)) <= 1)) { bd = d; best = [cx + dx, cz + dz]; }
    }
    const beside = best !== null && Math.max(Math.abs(best[0] - cx), Math.abs(best[1] - cz)) <= 1;
    if (best && beside) return this.squareWork(best[0], best[1]);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!this.balconies.has(packKey(bx + dx, bz + dz)) && this.cellGap(bx + dx, bz + dz, x, z) <= 150) return this.balconyWork(bx + dx, bz + dz);
    }
    for (const s of this.squares.values()) if (s.data && !s.near && Math.max(Math.abs(s.cix - cx), Math.abs(s.ciz - cz)) <= 1) return this.shopWork(s);
    return best ? this.squareWork(best[0], best[1]) : null;
  }

  private *squareWork(ix: number, iz: number): Generator<void, void> {
    const key = packKey(ix, iz);
    this.squares.set(key, { cix: ix, ciz: iz, data: null, mesh: null, near: null });
    const data = yield* buildSquare(this.streetView, this.cityHouses!, ix, iz), s = this.squares.get(key);
    if (!s || s.data) return;
    s.data = data;
    if (data.flat) {
      s.mesh = new THREE.Mesh(data.flat, this.flatMat!);
      s.mesh.position.set(ix * TERRAIN_CHUNK_SIZE, 0, iz * TERRAIN_CHUNK_SIZE);
      s.mesh.receiveShadow = true;
      s.mesh.renderOrder = -3;
      this.group.add(s.mesh);
    }
    this.cityChanged = true;
  }

  private *balconyWork(ix: number, iz: number): Generator<void, void> {
    const mesh = yield* this.cityHouses!.buildBalconies(ix, iz, BALCONY_CELL);
    if (mesh) this.group.add(mesh);
    this.balconies.set(packKey(ix, iz), { ix, iz, mesh });
  }

  private *shopWork(s: { cix: number; ciz: number; near: THREE.Group | null }): Generator<void, void> {
    const g = yield* this.cityHouses!.buildNear(s.cix, s.ciz);
    if (this.squares.get(packKey(s.cix, s.ciz)) !== s) { g.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); return; }
    s.near = g;
    this.group.add(g);
  }

  private fillCityPools(x: number, z: number): void {
    this.cityCenter.set(x, z);
    this.obstacleCenter.set(1e9, 1e9);
    for (const [kind, p] of this.cityPools) {
      const far = p.far.instanceMatrix.array as Float32Array, near = p.near?.instanceMatrix.array as Float32Array | undefined, cap = near ? near.length / 16 : 0;
      let f = 0, n = 0;
      const tint = (m: THREE.InstancedMesh, i: number, c: number[], o: number) => m.setColorAt(i, this._tmpColor.setRGB(c[o], c[o + 1], c[o + 2]));
      for (const s of this.squares.values()) {
        const L = s.data?.props[kind], c = s.data?.colors[kind];
        if (!L) continue;
        for (let i = 0; i < L.length; i += 16) {
          const d2 = (L[i + 12] - x) ** 2 + (L[i + 14] - z) ** 2;
          if (d2 > p.reach * p.reach) continue;
          if (near && d2 < 75 * 75 && n < cap) {
            for (let e = 0; e < 16; e++) near[n * 16 + e] = L[i + e];
            if (c) tint(p.near!, n, c, (i / 16) * 3);
            n++;
          } else if (f < p.max) {
            for (let e = 0; e < 16; e++) far[f * 16 + e] = L[i + e];
            if (c) tint(p.far, f, c, (i / 16) * 3);
            f++;
          }
        }
      }
      for (const [m, count] of [[p.near, n], [p.far, f]] as Array<[THREE.InstancedMesh | null, number]>) {
        if (!m) continue;
        m.count = count;
        m.visible = count > 0;
        m.instanceMatrix.clearUpdateRanges();
        m.instanceMatrix.addUpdateRange(0, count * 16);
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    }
  }

  private buildSubdividedRouteVerts(): PolyVertex[] {
    const raw: PolyVertex[] = [];
    const n = Math.floor(this.routePts.length / 3);
    let vDist = 0;
    for (let i = 0; i < n; i++) {
      const x = this.routePts[i * 3];
      const y = this.routePts[i * 3 + 1];
      const z = this.routePts[i * 3 + 2];
      const hw = this.routeW[i] ?? 3.6;
      if (i > 0) {
        const prev = raw[raw.length - 1];
        vDist += Math.hypot(x - prev.x, z - prev.z);
      }
      raw.push({ x, y, z, hw, cb: this.routeC?.[i] ?? 0, v: vDist, ln: this.routeLn[i] || 2 });
    }
    // The survey starts exactly at the first spawn point; add a run-up so the truck does not start on the edge.
    if (n > 1) {
      const a = raw[0], b = raw[1], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      raw.unshift({ ...a, x: a.x - ((b.x - a.x) / l) * 40, z: a.z - ((b.z - a.z) / l) * 40 });
    }
    return this.subdividePolyVerts(raw, 12);
  }

  /** Rounds the corners of the surveyed polyline (monotone-safe Catmull-Rom) and resamples it. */
  private subdividePolyVerts(src: PolyVertex[], maxStep: number): PolyVertex[] {
    let verts = src.filter((p, i) => i === 0 || Math.hypot(p.x - src[i - 1].x, p.z - src[i - 1].z) > 0.05);
    if (this.plan) {
      // Streets run straight up to the corner; the curve used to swing out by up to 14 m, right through the houses.
      const pinned: PolyVertex[] = [];
      verts.forEach((a, i) => {
        pinned.push(a);
        const b = verts[i + 1], len = b ? Math.hypot(b.x - a.x, b.z - a.z) : 0;
        if (len < 30 || this.plan!.urban((a.x + b.x) / 2, (a.z + b.z) / 2) < 0.15) return;
        for (const t of [12 / len, 1 - 12 / len]) pinned.push({ ...a, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, hw: a.hw + (b.hw - a.hw) * t });
      });
      verts = pinned;
    }
    const n = verts.length;
    if (n < 2) return src;
    // Unit-speed tangents; sharp junction-like corners keep a short tangent so the curve cannot overshoot.
    const T = verts.map((p, i) => {
      const a = verts[Math.max(0, i - 1)], b = verts[Math.min(n - 1, i + 1)];
      const l0 = Math.hypot(p.x - a.x, p.z - a.z) || 1, l1 = Math.hypot(b.x - p.x, b.z - p.z) || 1;
      const x0 = (p.x - a.x) / l0, z0 = (p.z - a.z) / l0, x1 = (b.x - p.x) / l1, z1 = (b.z - p.z) / l1;
      if (i === 0) return { x: x1, z: z1, y: (b.y - p.y) / l1 };
      if (i === n - 1) return { x: x0, z: z0, y: (p.y - a.y) / l0 };
      const w0 = l1 / (l0 + l1), w1 = 1 - w0;
      const s0 = (p.y - a.y) / l0, s1 = (b.y - p.y) / l1;
      return { x: x0 * w0 + x1 * w1, z: z0 * w0 + z1 * w1, y: s0 * s1 <= 0 ? 0 : s0 * w0 + s1 * w1 };
    });
    const out: PolyVertex[] = [];
    let v = 0;
    const push = (p: PolyVertex) => {
      const last = out[out.length - 1];
      if (last) v += Math.hypot(p.x - last.x, p.z - last.z);
      p.v = v;
      out.push(p);
    };
    for (let i = 0; i < n - 1; i++) {
      const a = verts[i], b = verts[i + 1], len = Math.hypot(b.x - a.x, b.z - a.z);
      const m = Math.min(len, 60);
      const dot = T[i].x * T[i + 1].x + T[i].z * T[i + 1].z;
      const steps = Math.max(1, Math.ceil(len / (dot < 0.995 ? Math.min(maxStep, 4.5) : maxStep)));
      for (let s = 0; s < steps; s++) {
        const t = s / steps, t2 = t * t, t3 = t2 * t;
        const h0 = 2 * t3 - 3 * t2 + 1, h1 = t3 - 2 * t2 + t, h2 = 3 * t2 - 2 * t3, h3 = t3 - t2;
        push({
          x: a.x * h0 + b.x * h2 + (T[i].x * h1 + T[i + 1].x * h3) * m,
          y: a.y * h0 + b.y * h2 + (T[i].y * h1 + T[i + 1].y * h3) * m,
          z: a.z * h0 + b.z * h2 + (T[i].z * h1 + T[i + 1].z * h3) * m,
          hw: a.hw + (b.hw - a.hw) * t,
          cb: (a.cb ?? 0) + ((b.cb ?? 0) - (a.cb ?? 0)) * t,
          ln: a.ln,
          v: 0
        });
      }
    }
    push({ ...verts[n - 1] });
    return out;
  }

  /**
   * Returns the ribbon to draw; `verts` itself is corrected in place for physics.
   * The source data gives overlapping roads independent heights, which left steps of up to 4 m in the middle of
   * the tarmac. Where this road overlaps one already registered it takes over that deck height, and the
   * correction fades out along the road so no step or kink remains.
   */
  private weldToRoads(verts: PolyVertex[]): PolyVertex[] {
    const FADE = 45;
    const n = verts.length;
    const offset = new Float32Array(n), known = new Uint8Array(n), under = new Float32Array(n);
    let any = false;
    for (let i = 0; i < n; i++) {
      const p = verts[i];
      const list = this.roadGrid.get(packKey(Math.floor(p.x / CELL_SIZE), Math.floor(p.z / CELL_SIZE)));
      if (!list) continue;
      let wSum = 0, dSum = 0;
      for (const id of list) {
        const s = this.segments[id];
        const t = clamp(((p.x - s.ax) * s.dx + (p.z - s.az) * s.dz) / s.lenSq, 0, 1);
        const d = Math.hypot(p.x - s.ax - s.dx * t, p.z - s.az - s.dz * t);
        const reach = s.halfWidth + p.hw + 0.8;
        const dy = s.ay + (s.by - s.ay) * t - p.y;
        // More than 6 m apart is a bridge or the next hairpin up, not the same junction.
        if (d >= reach || Math.abs(dy) > 6) continue;
        const w = (1 - d / reach) ** 2 + 1e-3;
        wSum += w;
        dSum += w * dy;
        under[i] = Math.max(under[i], 1 - smoothstep(s.halfWidth * 0.8, s.halfWidth + p.hw, d));
      }
      if (wSum > 0) {
        offset[i] = dSum / wSum;
        known[i] = 1;
        any = true;
      }
    }
    if (!any) return verts;
    for (let i = 0; i < n; i++) {
      if (known[i]) { verts[i].y += offset[i]; continue; }
      let a = i - 1, b = i + 1;
      while (a >= 0 && !known[a]) a--;
      while (b < n && !known[b]) b++;
      const da = a >= 0 ? verts[i].v - verts[a].v : Infinity, db = b < n ? verts[b].v - verts[i].v : Infinity;
      const wa = 1 - smoothstep(0, FADE, da), wb = 1 - smoothstep(0, FADE, db);
      if (wa + wb <= 0) continue;
      const mix = (wa * (a >= 0 ? offset[a] : 0) + wb * (b < n ? offset[b] : 0)) / (wa + wb);
      verts[i].y += mix * Math.max(wa, wb);
    }
    // The drawn ribbon ducks under the major road, so junctions show one clean surface.
    return verts.map((p, i) => (known[i] ? { ...p, under: Math.max(0.05, under[i]) } : p));
  }

  private roadCount = 0;

  /**
   * Cross-section direction at every vertex, scaled so that its part square to the road is 1. Ribbon and height query
   * both use it: along one cross-section the deck is level, between two of them height runs linearly.
   */
  private setMiters(verts: PolyVertex[]): void {
    const n = verts.length;
    let px = 0, pz = 0;
    for (let i = 0; i < n; i++) {
      const p = verts[i], q = verts[Math.min(n - 1, i + 1)];
      const dx = q.x - p.x, dz = q.z - p.z, l = Math.hypot(dx, dz);
      const nx = l > 1e-4 ? -dz / l : px, nz = l > 1e-4 ? dx / l : pz;
      const x0 = i === 0 ? nx : px, z0 = i === 0 ? nz : pz, dot = x0 * nx + z0 * nz;
      p.sharp = dot < 0.35;
      if (p.sharp) { p.inX = x0; p.inZ = z0; p.outX = nx; p.outZ = nz; }
      else { p.inX = p.outX = (x0 + nx) / (1 + dot); p.inZ = p.outZ = (z0 + nz) / (1 + dot); }
      px = nx; pz = nz;
    }
  }

  /**
   * Hairpins tighter than the road is wide fold the ribbon onto itself; the two arms used to differ by more than a
   * metre where they overlap. Real hairpins are level there, so these are as well, with the climb moved to both sides.
   */
  private levelHairpins(verts: PolyVertex[]): void {
    const n = verts.length, spans: Array<[number, number]> = [];
    for (let i = 0; i < n; i++) {
      const p = verts[i];
      let far = -1;
      for (let j = i + 2; j < n && verts[j].v - p.v < 60; j++) {
        const q = verts[j], reach = p.hw + q.hw;
        if (q.v - p.v > reach * 1.15 && Math.hypot(q.x - p.x, q.z - p.z) < reach * 0.8) far = j;
      }
      if (far < 0) continue;
      const last = spans[spans.length - 1];
      if (last && i <= last[1]) last[1] = Math.max(last[1], far); else spans.push([i, far]);
    }
    for (const [a, b] of spans) {
      const y = (verts[a].y + verts[b].y) / 2, da = y - verts[a].y, db = y - verts[b].y;
      const fade = Math.max(45, Math.abs(da) * 22);
      for (let i = a; i <= b; i++) verts[i].y = y;
      for (let i = a - 1; i >= 0 && verts[a].v - verts[i].v < fade; i--) verts[i].y += da * (1 - smoothstep(0, fade, verts[a].v - verts[i].v));
      for (let i = b + 1; i < n && verts[i].v - verts[b].v < fade; i++) verts[i].y += db * (1 - smoothstep(0, fade, verts[i].v - verts[b].v));
    }
  }

  private registerPolyVerts(verts: PolyVertex[], roadClass: number, isPrimary: boolean): void {
    const road = this.roadCount++;
    this.addPieces(verts, roadClass, road);
    for (let i = 0; i < verts.length - 1; i++) {
      const a = verts[i];
      const b = verts[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 1e-6) continue;
      const len = Math.sqrt(lenSq), slant = (mx = -dz / len, mz = dx / len) => -(mx * dx + mz * dz) / len;

      const hw = 0.5 * (a.hw + b.hw);
      const segIdx = this.segments.length;
      this.segments.push({
        ax: a.x,
        ay: a.y,
        az: a.z,
        bx: b.x,
        by: b.y,
        bz: b.z,
        dx,
        dz,
        lenSq,
        halfWidth: hw,
        roadClass,
        isPrimary,
        oneway: (a.ln ?? 0) < 0,
        first: i === 0,
        last: i === verts.length - 2,
        len,
        ka: slant(a.outX, a.outZ),
        kb: slant(b.inX, b.inZ),
        hwA: a.hw,
        hwB: b.hw,
        cbA: a.cb ?? 0,
        cbB: b.cb ?? 0,
        road,
        v: a.v
      });

      const pad = hw + 14;
      const ix0 = Math.floor((Math.min(a.x, b.x) - pad) / CELL_SIZE);
      const ix1 = Math.floor((Math.max(a.x, b.x) + pad) / CELL_SIZE);
      const iz0 = Math.floor((Math.min(a.z, b.z) - pad) / CELL_SIZE);
      const iz1 = Math.floor((Math.max(a.z, b.z) + pad) / CELL_SIZE);
      for (let iz = iz0; iz <= iz1; iz++) {
        for (let ix = ix0; ix <= ix1; ix++) {
          const k = packKey(ix, iz);
          let list = this.roadGrid.get(k);
          if (!list) {
            list = [];
            this.roadGrid.set(k, list);
          }
          list.push(segIdx);
        }
      }
    }
  }

  /**
   * Liang-Barsky exact segment clip against tile rectangle [x0..x1] x [z0..z1]
   * so adjacent road tiles join vertex-for-vertex with zero overhang!
   */
  private clipAndIndexPolyline(bucket: RoadBucketKind, verts: PolyVertex[], road: number): void {
    const segTixMin = Math.floor(
      verts.reduce((m, p) => Math.min(m, p.x), Infinity) / ROAD_TILE_SIZE
    );
    const segTixMax = Math.floor(
      verts.reduce((m, p) => Math.max(m, p.x), -Infinity) / ROAD_TILE_SIZE
    );
    const segTizMin = Math.floor(
      verts.reduce((m, p) => Math.min(m, p.z), Infinity) / ROAD_TILE_SIZE
    );
    const segTizMax = Math.floor(
      verts.reduce((m, p) => Math.max(m, p.z), -Infinity) / ROAD_TILE_SIZE
    );


    for (let tiz = segTizMin; tiz <= segTizMax; tiz++) {
      const z0 = tiz * ROAD_TILE_SIZE;
      const z1 = z0 + ROAD_TILE_SIZE;
      for (let tix = segTixMin; tix <= segTixMax; tix++) {
        const x0 = tix * ROAD_TILE_SIZE;
        const x1 = x0 + ROAD_TILE_SIZE;

        let cur: PolyVertex[] = [];
        const flush = () => {
          if (cur.length >= 2) {
            const k = packKey(tix, tiz);
            let list = this.roadTileIndex.get(k);
            if (!list) {
              list = [];
              this.roadTileIndex.set(k, list);
            }
            list.push({ bucket, pts: cur, road });
          }
          cur = [];
        };

        for (let i = 0; i < verts.length - 1; i++) {
          const a = verts[i];
          const b = verts[i + 1];
          const dx = b.x - a.x;
          const dz = b.z - a.z;
          let tMin = 0;
          let tMax = 1;
          let inside = true;
          const clip = (p: number, q: number): boolean => {
            if (Math.abs(p) < 1e-9) return q >= 0;
            const r = q / p;
            if (p < 0) {
              if (r > tMax) return false;
              if (r > tMin) tMin = r;
            } else {
              if (r < tMin) return false;
              if (r < tMax) tMax = r;
            }
            return true;
          };
          if (
            !clip(-dx, a.x - x0) ||
            !clip(dx, x1 - a.x) ||
            !clip(-dz, a.z - z0) ||
            !clip(dz, z1 - a.z)
          ) {
            inside = false;
          }

          if (!inside || tMax <= tMin + 1e-6) {
            flush();
            continue;
          }

          const p0 = tMin <= 1e-6 ? a : lerpVert(a, b, tMin);
          const p1 = tMax >= 1 - 1e-6 ? b : lerpVert(a, b, tMax);

          if (cur.length === 0) {
            cur.push(p0, p1);
          } else {
            const last = cur[cur.length - 1];
            if (Math.hypot(p0.x - last.x, p0.z - last.z) < 0.05) {
              cur.push(p1);
            } else {
              flush();
              cur.push(p0, p1);
            }
          }
        }
        flush();
      }
    }
  }

  /** Catmull-Rom surface through the DEM: bilinear cells are 220 m wide and left visible creases. */
  private sampleDem(x: number, z: number): number {
    const h = this.bareDem(x, z);
    if (!this.plan || h < 0.5) return h;
    const u = this.urbanAt(x, z);
    return u > 0 ? Math.max(1, h + this.plan.lift(x, z) * smoothstep(0, 0.6, u)) : h;
  }

  private bareDem(x: number, z: number): number {
    if (this.theme) return this.theme.height(x, z);
    const d = this.dem, H = this.demHeights, nx = d.nx, nz = d.nz;
    const u = clamp(((x - d.minX) / (d.maxX - d.minX)) * (nx - 1), 0, nx - 1.001);
    const v = clamp(((z - d.minZ) / (d.maxZ - d.minZ)) * (nz - 1), 0, nz - 1.001);
    const ix = Math.floor(u), iz = Math.floor(v);
    const fx = u - ix, fz = v - iz;
    const xa = Math.max(0, ix - 1), xd = Math.min(nx - 1, ix + 2);
    const w0 = fx * (-0.5 + fx * (1 - 0.5 * fx)), w1 = 1 + fx * fx * (-2.5 + 1.5 * fx);
    const w2 = fx * (0.5 + fx * (2 - 1.5 * fx)), w3 = fx * fx * (-0.5 + 0.5 * fx);
    const row = (r: number): number => {
      const o = r * nx;
      return H[o + xa] * w0 + H[o + ix] * w1 + H[o + ix + 1] * w2 + H[o + xd] * w3;
    };
    const a = row(iz), b = row(iz + 1);
    // The coast is a step in the data; interpolating it smoothly would raise sandbars out of the sea.
    if (a < 3 || b < 3) {
      const o = iz * nx + ix;
      const h0 = H[o] + (H[o + 1] - H[o]) * fx, h1 = H[o + nx] + (H[o + nx + 1] - H[o + nx]) * fx;
      return h0 + (h1 - h0) * fz;
    }
    const p = row(Math.max(0, iz - 1)), q = row(Math.min(nz - 1, iz + 2));
    return (
      p * fz * (-0.5 + fz * (1 - 0.5 * fz)) + a * (1 + fz * fz * (-2.5 + 1.5 * fz)) +
      b * fz * (0.5 + fz * (2 - 1.5 * fz)) + q * fz * fz * (-0.5 + 0.5 * fz)
    );
  }

  private queryWaterDist(x: number, z: number): { dist: number; halfW: number } {
    const list = this.waterGrid.get(packKey(Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE)));
    if (!list) return { dist: Infinity, halfW: 0 };
    let bestD = Infinity;
    let bestHw = 0;
    for (let i = 0; i < list.length; i++) {
      const s = this.waterSegs[list[i]];
      const t = clamp(((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.lenSq, 0, 1);
      const ex = x - (s.ax + s.dx * t);
      const ez = z - (s.az + s.dz * t);
      const d = Math.hypot(ex, ez);
      if (d < bestD) {
        bestD = d;
        bestHw = s.halfWidth;
      }
    }
    return { dist: bestD, halfW: bestHw };
  }

  /**
   * Smooth multi-segment weighted blending over all nearby segments in the spatial cell.
   * Eliminates winner-take-all vertical cliffs at intersections, parallel boulevards & switchbacks!
   */
  private queryRoadBlend(x: number, z: number, demY: number): void {
    this._onRoad = false;
    this._roadSurf = 'asphalt';
    this._minRoadDist = Infinity;
    this._minRoadHalfW = 4.0;
    this._nearestRoadY = demY;
    this.roadIsDirt = 0;

    const list = this.roadGrid.get(packKey(Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE)));
    if (!list) {
      this._blendedY = demY;
      return;
    }

    const given = this.theme?.shoulder, own = typeof given === 'function' ? given(x, z) : given;
    let wSum = 0;
    let ySum = 0;
    let bestOnScore = Infinity;
    let bestOnSeg: RoadSegment | null = null;
    let bestMinScore = Infinity;
    let cover = 0;
    let deckW = 0;
    let deckY = 0;
    let edgeD = Infinity;
    let edgeY = 0;

    for (let i = 0; i < list.length; i++) {
      const s = this.segments[list[i]];
      const tRaw = ((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.lenSq;
      const t = clamp(tRaw, 0, 1);
      // Tarmac stops square at a dead end, like the drawn ribbon does.
      const pastEnd = (s.first && tRaw < 0) || (s.last && tRaw > 1);
      const px = s.ax + s.dx * t;
      const pz = s.az + s.dz * t;
      const d = Math.hypot(x - px, z - pz);
      const lat = ((z - s.az) * s.dx - (x - s.ax) * s.dz) / s.len;
      const bank = (s.cbA + (s.cbB - s.cbA) * t) * clamp(lat, -s.halfWidth - 9, s.halfWidth + 9);
      const py = s.ay + (s.by - s.ay) * t + bank;
      const elevDiff = Math.abs(py - demY);
      // Cuttings and embankments get wider with their height instead of ending in a cliff at the kerb.
      const rShoulder = own ?? clamp(elevDiff * 1.35, Math.min(8.5, 1.65 * s.halfWidth), 13.5);
      if (d > s.halfWidth + rShoulder + 4.0) continue;

      // Elevation-aware gating prevents stacked switchbacks from hijacking each other
      const elevWeight = 1.0 / (1.0 + Math.max(0, elevDiff - 3.5) * 0.28);

      const minScore = d + Math.max(0, elevDiff - 4.0) * 0.8;
      if (minScore < bestMinScore) {
        bestMinScore = minScore;
        this._minRoadDist = d;
        this._minRoadHalfW = s.halfWidth;
        this._nearestRoadY = py;
        this.roadIsDirt = s.roadClass === 3 ? 1 : 0;
      }

      // Position on the drawn ribbon: `u` runs 0..1 from one slanted cross-section to the next. Only the piece that
      // really contains the point counts, so a road has one smooth height instead of an average of neighbouring pieces.
      const along = tRaw * s.len, side = Math.abs(lat);
      const span = s.len + (s.ka - s.kb) * lat, u = (along + s.ka * lat) / span;
      const within = span > s.len * 0.05 && u >= -1e-6 && u <= 1.000001;
      const hw = within ? s.hwA + (s.hwB - s.hwA) * u : s.halfWidth;
      const uy = within ? s.ay + (s.by - s.ay) * u + (s.cbA + (s.cbB - s.cbA) * u) * lat : py;
      if (within && side < edgeD) { edgeD = side; edgeY = uy; }

      if ((within ? side : d) <= hw && !pastEnd) {
        let dw = (1.001 - (within ? side : d) / hw) * (s.isPrimary ? 60 : s.roadClass <= 1 ? 8 : 1) * elevWeight * elevWeight;
        if (!within) dw *= 1e-3;
        // A road that ends on another one hands over gradually instead of dropping out at its last cross-section.
        if (s.first) dw *= clamp(along / 3, 0.002, 1);
        if (s.last) dw *= clamp((s.len - along) / 3, 0.002, 1);
        deckW += dw;
        deckY += dw * uy;
        // Among the roads containing (x, z) the more important one decides the surface
        const onScore = d - (s.isPrimary ? 20 : s.roadClass <= 1 ? 10 : s.roadClass === 2 ? 5 : 0) + Math.max(0, elevDiff - 4.0) * 1.2;
        if (onScore < bestOnScore) {
          bestOnScore = onScore;
          bestOnSeg = s;
        }
      }

      if (d <= s.halfWidth + rShoulder) {
        const baseW = d <= s.halfWidth ? 1.0 : 1.0 - smoothstep(s.halfWidth, s.halfWidth + rShoulder, d);
        const prioW = s.isPrimary ? 1.65 : s.roadClass <= 1 ? 1.25 : 1.0;
        if (baseW > cover) cover = baseW;
        const wk = baseW * baseW * prioW * elevWeight;
        wSum += wk;
        ySum += wk * py;
      }
    }

    if (bestOnSeg) {
      this._onRoad = true;
      this._roadSurf = bestOnSeg.roadClass === 3 ? 'packed_dirt' : 'asphalt';
      const invL = 1 / Math.sqrt(bestOnSeg.lenSq);
      this._roadTx = bestOnSeg.dx * invL;
      this._roadTy = (bestOnSeg.by - bestOnSeg.ay) * invL;
      this._roadTz = bestOnSeg.dz * invL;
      this._roadCb = (bestOnSeg.cbA + bestOnSeg.cbB) / 2;
      // Weighted over every deck covering this point, so crossing from one road to the next is continuous.
      const exactRoadY = deckY / deckW;
      this._blendedY = exactRoadY;
      this._nearestRoadY = exactRoadY;
      this._minRoadHalfW = bestOnSeg.halfWidth;
      this.roadIsDirt = bestOnSeg.roadClass === 3 ? 1 : 0;
    } else if (wSum > 1e-5) {
      const roadW = cover;
      const roadY = ySum / wSum;
      this._blendedY = demY * (1 - roadW) + roadY * roadW;
      // The verge starts at the kerb's own height.
      const off = this._minRoadDist - this._minRoadHalfW;
      if (off < 3 && edgeD < this._minRoadHalfW + 3) {
        const k = smoothstep(0, 3, Math.max(off, edgeD - this._minRoadHalfW));
        this._blendedY = edgeY * (1 - k) + this._blendedY * k;
      }
    } else {
      this._blendedY = demY;
    }
  }

  private evalHeightAndSurface(x: number, z: number): { height: number; surface: SurfaceType; roadDist: number; roadHw: number; roadY: number } {
    const rawDem = this.sampleDem(x, z);
    this.queryRoadBlend(x, z, rawDem);
    let h = this._blendedY;

    // Gentle Boğaçay riverbed trough (except where roads cross as bridges!)
    if (rawDem < 85 && this._minRoadDist > this._minRoadHalfW + 10) {
      const wd = this.queryWaterDist(x, z);
      if (wd.dist < wd.halfW + 10) {
        const bank = 1 - smoothstep(wd.halfW * 0.75, wd.halfW + 10, wd.dist);
        h -= bank * 1.45;
      }
    }

    // Zero micro noise near roads so terrain bumps NEVER poke through asphalt
    const microFade = smoothstep(this._minRoadHalfW + 1.5, this._minRoadHalfW + 11.0, this._minRoadDist);
    const wild = 1 - this.urbanAt(x, z);
    if (microFade > 0.001 && wild > 0.001 && !this._onRoad && rawDem > 0.5) {
      const micro =
        Math.sin(x * 0.045) * Math.cos(z * 0.041) * 0.36 +
        Math.sin(x * 0.14 + z * 0.11) * 0.09 +
        (valueNoise(x * 0.07, z * 0.07) - 0.5) * 0.9;
      h += micro * microFade * wild;
    }

    // Clamp sea-level coast gently
    if (rawDem <= 0 && !this._onRoad) {
      // Beside a road the bank slopes down to the sea instead of cutting the edge of the tarmac off.
      h += (Math.min(h, -0.35) - h) * smoothstep(this._minRoadHalfW + 1, this._minRoadHalfW + 5, this._minRoadDist);
    }

    if (!this._onRoad && this.yards?.at(x, z)) h += (this.yards.hit.y - h) * this.yards.hit.w * smoothstep(this._minRoadHalfW + 0.3, this._minRoadHalfW + 3, this._minRoadDist);

    if (this._onRoad) {
      return {
        height: h,
        surface: this._roadSurf,
        roadDist: this._minRoadDist,
        roadHw: this._minRoadHalfW,
        roadY: this._nearestRoadY
      };
    }

    // Off-road surface type by elevation
    let surf: SurfaceType = 'packed_dirt';
    if (h < 2.2) surf = 'sand';
    else if (h < 180) surf = 'packed_dirt';
    else if (h > 1480) surf = 'grass';
    else surf = 'forest_soil';

    return {
      height: h,
      surface: surf,
      roadDist: this._minRoadDist,
      roadHw: this._minRoadHalfW,
      roadY: this._nearestRoadY
    };
  }

  private roadIsDirt = 0;

  /** Full ground description for the near-field patch. */
  private evalNear(x: number, z: number, out: NearBase): void {
    const e = this.evalHeightAndSurface(x, z);
    const onRoad = this._onRoad;
    const dirtRoad = this.roadIsDirt;
    // Tarmac is drawn DECK_LIFT above the surveyed deck and the verge runs up to it, so the tyres stand on both.
    const u = this.urbanAt(x, z);
    out.height = dirtRoad && u < 0.5 ? e.height : e.height + DECK_LIFT * Math.max(u, 1 - smoothstep(e.roadHw, e.roadHw + 1.8, e.roadDist));
    out.coarse = this.coarseHeight(x, z, out.height);
    out.roadDist = Math.min(60, e.roadDist);
    out.roadHalfW = e.roadHw;
    out.paved = onRoad && !dirtRoad ? 1 : 0;
    out.dirtRoad = dirtRoad ? 1 - smoothstep(e.roadHw - 0.4, e.roadHw + 0.8, e.roadDist) : 0;
    const wd = this.queryWaterDist(x, z);
    out.waterY = e.height - 5;
    if (wd.dist < wd.halfW * 1.1 && e.roadDist > e.roadHw + 10) out.waterY = Math.max(0.08, this.sampleDem(x, z) - 0.9);
    else if (e.height < 0) out.waterY = -0.05;
    const slope = Math.hypot(this.sampleDem(x + 5, z) - this.sampleDem(x - 5, z), this.sampleDem(x, z + 5) - this.sampleDem(x, z - 5)) / 10;
    const b = this.biomeAt(x, z, e.height, slope, e.roadDist, e.roadHw, wd.dist, wd.halfW);
    out.urban = u;
    out.gap = 14;
    out.hard = 0;
    if (u > 0.01) {
      out.gap = this.streetGap(x, z);
      const area = this.plan!.areaAt(x, z), built = area !== null && area !== 'park' && area !== 'orchard' && area !== 'island';
      const verge = out.gap < this._walk + 0.2 && !(out.gap > 0.55 && this.onMedian(x, z));
      // Once the square is laid out its own plan of the paving decides; the rule only bridges the time before.
      const laid = this.pavedAt(x, z);
      if (u > 0.5 && (built || out.gap <= 0 || (laid ?? (verge || this.plan!.houseGap(x, z) < APRON)))) out.hard = 1;
      this.gardens(x, z, u, area, b);
      if (u > 0.5) out.dirtRoad = 0;
    }
    out.dirt = b.dirt; out.grass = b.grass; out.mud = b.mud; out.sand = b.sand;
    out.rock = b.rock; out.snow = b.snow; out.litter = b.litter; out.wet = b.wet; out.ice = b.ice ?? 0;
    this.theme?.shape(x, z, out);
    if (this.yards?.at(x, z)) {
      const k = 1 - this.yards.hit.w;
      out.grass *= k; out.mud *= k; out.litter *= k; out.rock *= k; out.wet *= k; out.sand *= k;
      out.dirt += (1 - out.dirt) * (1 - k);
      // Concrete lies on it: no lumps, no ruts
      if (this.yards.hit.floor) { out.paved = out.hard = 1; out.dirtRoad = 0; if (this.theme) out.height = this.yards.hit.y; }
    }
  }

  /** Lawns and bare yards between the houses instead of open country */
  private gardens(x: number, z: number, u: number, area: string | null, b: Biome): void {
    const n = valueNoise(x * 0.055 + 3.3, z * 0.055) * 0.7 + valueNoise(x * 0.21, z * 0.21 + 8.8) * 0.3;
    const lawn = area === 'park' || area === 'island' ? 0.94 : area === 'orchard' ? 0.42 + n * 0.3 : smoothstep(0.30, 0.56, n) * 0.85 + 0.08;
    const mix = (a: number, t: number) => a + (t - a) * u;
    b.grass = mix(b.grass, lawn); b.dirt = mix(b.dirt, 1 - lawn);
    b.mud = mix(b.mud, 0); b.sand = mix(b.sand, 0); b.rock = mix(b.rock, 0); b.litter = mix(b.litter, 0); b.wet = mix(b.wet, 0);
  }

  /** Height of the streamed chunk mesh as drawn. */
  private coarseHeight(x: number, z: number, fallback: number): number {
    const cix = Math.floor(x / TERRAIN_CHUNK_SIZE), ciz = Math.floor(z / TERRAIN_CHUNK_SIZE);
    const ch = this.terrainChunks.get(packKey(cix, ciz));
    if (!ch) return fallback;
    const seg = ch.lod === 0 ? 48 : 24, st = seg + 1;
    const u = ((x - cix * TERRAIN_CHUNK_SIZE) / TERRAIN_CHUNK_SIZE) * seg, v = ((z - ciz * TERRAIN_CHUNK_SIZE) / TERRAIN_CHUNK_SIZE) * seg;
    const ix = Math.min(seg - 1, Math.floor(u)), iz = Math.min(seg - 1, Math.floor(v));
    const fx = u - ix, fz = v - iz, P = ch.mesh.geometry.attributes.position.array as Float32Array;
    const i = iz * st + ix;
    const h10 = P[(i + 1) * 3 + 1], h01 = P[(i + st) * 3 + 1];
    if (fx + fz <= 1) {
      const h00 = P[i * 3 + 1];
      return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
    }
    const h11 = P[(i + st + 1) * 3 + 1];
    return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
  }

  /** Antalya coast -> Çakırlar valley -> red-pine belt -> Feslikan steppe, broken up by noise. */
  private biomeAt(x: number, z: number, y: number, slope: number, rDist: number, rHw: number, wDist: number, wHalf: number): Biome {
    const b = this.biome;
    b.dirt = b.grass = b.mud = b.sand = b.rock = b.wet = b.litter = b.snow = b.ice = 0;
    if (this.theme) {
      this.theme.biome(x, z, y, slope, b);
      return b;
    }
    const n1 = valueNoise(x * 0.021, z * 0.021), n2 = valueNoise(x * 0.083 + 9.1, z * 0.083);
    const patch = smoothstep(0.32, 0.68, n1 * 0.6 + n2 * 0.4);
    const rocky = smoothstep(0.20, 0.42, slope);
    if (y < 3.2) {
      b.sand = 0.85; b.dirt = 0.15; b.wet = y < 0.8 ? 0.5 : 0;
    } else if (y < 52) {
      b.dirt = 0.62 - patch * 0.45; b.grass = 0.22 + patch * 0.6; b.sand = 0.12 * (1 - patch);
    } else if (y < 380) {
      b.dirt = 0.48 - patch * 0.34; b.grass = 0.25 + patch * 0.5; b.litter = 0.22; b.rock = 0.04 + rocky * 0.6;
    } else if (y < 1480) {
      b.litter = 0.62 - patch * 0.35; b.grass = 0.10 + patch * 0.5; b.dirt = 0.16; b.rock = 0.05 + rocky * 0.9;
    } else {
      b.grass = 0.30 + patch * 0.45; b.dirt = 0.42 - patch * 0.3; b.rock = 0.10 + (1 - patch) * 0.12 + rocky * 0.8;
    }
    if (rDist < rHw + 6) {
      const near = 1 - smoothstep(rHw + 0.6, rHw + 4.5 + n2 * 1.5, rDist);
      b.dirt += near * 1.1; b.grass *= 1 - near * 0.8; b.litter *= 1 - near * 0.7;
    } else if (y > 6 && y < 1650 && slope < 0.2) {
      // Seepage hollows: soft, wet ground to get stuck in, away from the tarmac.
      const bog = smoothstep(0.72, 0.84, valueNoise(x * 0.034 + 41.7, z * 0.034 - 13.2)) * smoothstep(rHw + 6, rHw + 11, rDist);
      b.mud = bog * 1.6; b.wet = bog * 0.85; b.grass *= 1 - bog * 0.8; b.litter *= 1 - bog;
    }
    if (wDist < wHalf + 12) {
      const bw = 1 - smoothstep(wHalf * 0.6, wHalf + 12, wDist);
      b.mud = Math.max(b.mud, bw * 0.45); b.sand = Math.max(b.sand, bw * 0.7); b.wet = Math.max(b.wet, bw * 0.55); b.grass *= 1 - bw;
    }
    return b;
  }

  patch: GameWorld['patch'] = null;
  sampleGround(x: number, z: number, outNormal?: THREE.Vector3): GroundSample {
    if (this.near.contains(x, z)) { const s = this.near.sample(x, z, outNormal); this.patch?.(x, z, s); return s; }
    const cx = clamp(x, this.bounds.minX, this.bounds.maxX);
    const cz = clamp(z, this.bounds.minZ, this.bounds.maxZ);
    const s = this.evalHeightAndSurface(cx, cz);
    const targetNormal = outNormal ?? this._normalTmp, onRoad = this._onRoad;

    if (onRoad) {
      // Exact orthogonal normal to horizontal-normalized tangent (tx, ty=dh/ds2D, tz):
      // N = normalize(-tx*ty, 1, -tz*ty)  -->  N · T === 0 always!
      const tx = this._roadTx;
      const ty = this._roadTy;
      const tz = this._roadTz;
      const cb = this._roadCb, inv = 1 / Math.hypot(ty, 1, cb);
      targetNormal.set((-tx * ty + tz * cb) * inv, inv, (-tz * ty - tx * cb) * inv);
    } else {
      // Smooth central finite differences for off-road & shoulder transitions
      const eps = 0.45;
      const hXm = this.evalHeightAndSurface(cx - eps, cz).height;
      const hXp = this.evalHeightAndSurface(cx + eps, cz).height;
      const hZm = this.evalHeightAndSurface(cx, cz - eps).height;
      const hZp = this.evalHeightAndSurface(cx, cz + eps).height;
      const dX = (hXp - hXm) / (2 * eps);
      const dZ = (hZp - hZm) / (2 * eps);
      targetNormal.set(-dX, 1, -dZ).normalize();
    }

    return {
      height: this.urbanAt(cx, cz) > 0.3 ? this.topAt(cx, cz) : onRoad && s.surface === 'asphalt' ? s.height + DECK_LIFT : s.height,
      normal: targetNormal,
      surface: s.surface,
      waterDepth: s.height < -0.05 ? Math.min(2.0, -s.height) : 0,
      rutDepth: 0
    };
  }

  carveRut(): void {
    // Ruts come from stampWheelSoil.
  }

  holdsTracks(x: number, z: number): boolean { return this.near.contains(x, z); }

  stampWheelSoil(stamp: WheelSoilStamp): void {
    this.near.stamp(stamp);
  }

  markTrack(s: WheelSoilStamp): void {
    let worn = 0.85;
    if (s.sinkageM < 0.004) {
      const on = this.sampleGround(s.x, s.z).surface;
      if (on === 'asphalt' || on === 'rock' || on === 'ice') worn = s.mudCoat * 0.8;
    }
    if (worn > 0.04) this.tracks.mark(s.prevX, s.prevZ, s.x, s.z, s.tireWidthM, worn, s.sinkageM);
  }

  flushRutUpdates(): void {
    this.near.flush(this.renderer);
    this.mid.flush(this.renderer);
    this.tracks.flush(this.renderer);
  }

  resetSoilDeformation(): void {
    this.near.clearRuts();
    this.tracks.clear();
  }

  setGrassDensity(fraction: number): void {
    const geo = this.grass.geometry as THREE.InstancedBufferGeometry;
    geo.instanceCount = Math.round(GRASS_TUFTS * fraction);
    (this.grassFar.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.round(GRASS_FAR_TUFTS * fraction);
    this.grass.visible = this.grassFar.visible = fraction > 0;
  }

  private fixedObstacles = 0;

  /** Trees, buildings and guardrails around the vehicle; the list is refreshed every few metres. */
  /** Things that somebody moves about, such as a fallen tree */
  moving: ReadonlyArray<Obstacle> = [];
  /** Walls of the workshops */
  walls: ReadonlyArray<Obstacle> = [];
  obstaclesNear(x: number, z: number): ReadonlyArray<Obstacle> {
    if (Math.hypot(x - this.obstacleCenter.x, z - this.obstacleCenter.y) > 6) {
      this.obstacleCenter.set(x, z);
      const out = this.obstacleList;
      out.length = 0;
      const add = (list: Obstacle[]) => {
        for (const o of list) {
          const reach = 14 + Math.max(o.radius, Math.hypot(o.hx, o.hz));
          if (Math.abs(o.x - x) < reach && Math.abs(o.z - z) < reach) out.push(o);
        }
      };
      const cx = Math.floor(x / TERRAIN_CHUNK_SIZE), cz = Math.floor(z / TERRAIN_CHUNK_SIZE);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const p = this.propCache.get(packKey(cx + dx, cz + dz));
          if (p) add(p.obstacles);
          const q = this.squares.get(packKey(cx + dx, cz + dz));
          if (q?.data) add(q.data.obstacles);
        }
      }
      add(this.guardObstacles);
      if (this.theme) add(this.theme.obstacles);
      this.fixedObstacles = out.length;
    }
    this.obstacleList.length = this.fixedObstacles;
    if (this.traffic) for (const o of this.traffic.near()) this.obstacleList.push(o);
    for (const o of this.walls) if (Math.abs(o.x - x) < 20 && Math.abs(o.z - z) < 20) this.obstacleList.push(o);
    for (const o of this.moving) if (Math.abs(o.x - x) < 14 && Math.abs(o.z - z) < 14) this.obstacleList.push(o);
    return this.obstacleList;
  }

  updateWater(timeSec: number, sunDir: THREE.Vector3): void {
    for (const g of [this.grass, this.grassFar]) (g.material as THREE.Material).userData.time.value = timeSec;
    this.waterCtrl.update(timeSec, sunDir);
    for (const w of this.moreWaters) w.update(timeSec, sunDir);
    this.cityTime.value = this.traffic ? this.traffic.time % 4400 : timeSec;
  }

  /** The ground at one place for the big map; like evalNear, but without what only wheels notice */
  private mapSpot(x: number, z: number, slope: number, out: MapSpot): void {
    const e = this.evalHeightAndSurface(x, z), dirt = this.roadIsDirt, on = this._onRoad, p = this._probe, wd = this.queryWaterDist(x, z);
    const edge = 1 - smoothstep(e.roadHw - 0.4, e.roadHw + 0.8, e.roadDist);
    p.height = p.coarse = e.height;
    p.roadDist = Math.min(60, e.roadDist); p.roadHalfW = e.roadHw; p.paved = on && !dirt ? 1 : 0; p.dirtRoad = dirt ? edge : 0;
    p.waterY = wd.dist < wd.halfW * 1.1 && e.roadDist > e.roadHw + 10 ? Math.max(0.08, this.sampleDem(x, z) - 0.9) : e.height < 0 ? -0.05 : e.height - 5;
    const b = this.biomeAt(x, z, e.height, slope, e.roadDist, e.roadHw, wd.dist, wd.halfW), u = this.urbanAt(x, z);
    p.urban = u; p.gap = 14; p.hard = 0;
    if (u > 0.01) { const area = this.plan!.areaAt(x, z); this.gardens(x, z, u, area, b); if (u > 0.5 && area !== 'park' && area !== 'orchard') p.hard = 0.6; }
    p.dirt = b.dirt; p.grass = b.grass; p.mud = b.mud; p.sand = b.sand; p.rock = b.rock; p.snow = b.snow; p.litter = b.litter; p.wet = b.wet; p.ice = b.ice ?? 0;
    this.theme?.shape(x, z, p);
    out.height = p.height; out.water = p.waterY; out.paved = p.paved; out.way = p.dirtRoad; out.hard = p.hard;
    out.dirt = p.dirt; out.grass = p.grass; out.mud = p.mud; out.sand = p.sand; out.rock = p.rock; out.snow = p.snow; out.litter = p.litter; out.wet = p.wet; out.ice = p.ice ?? 0; out.salt = this.theme?.salt?.(x, z) ?? 0;
    const h = e.height, bare = u > 0.25 || h < 42 || slope > 0.62 || e.roadDist - e.roadHw < 3.8;
    out.forest = bare ? 0 : this.theme ? clamp(this.theme.cover(x, z, h), 0, 1) : clamp(h < 300 ? 0.1 : h < 1500 ? 0.45 + valueNoise(x * 0.011 + 5.5, z * 0.011) * 0.6 : ((1790 - h) / 420) * 0.6, 0, 1);
  }

  private mapPicture(): MapPicture {
    const chunkOf = (cx: number, cz: number): ChunkProps => { const key = packKey(cx, cz), had = this.propCache.has(key), p = this.propsFor(cx, cz); if (!had) this.propCache.delete(key); return p; };
    return {
      mapId: this.mapId, bounds: this.bounds, chunk: TERRAIN_CHUNK_SIZE, built: this.built,
      at: (x, z, slope, out) => this.mapSpot(x, z, slope, out),
      trees: (cx, cz) => { const p = chunkOf(cx, cz), o: number[] = []; for (const L of [p.pines, p.others, p.palms]) for (let i = 0; i < L.length; i += 16) o.push(L[i + 12], L[i + 14], Math.hypot(L[i], L[i + 2]), L[i + 13]); return o; },
      houses: (x0, z0, x1, z1) => {
        const out: Array<{ p: ArrayLike<number>; h: number; k: number }> = [];
        for (const b of this.plan?.buildings ?? []) if (b.cx > x0 && b.cx < x1 && b.cz > z0 && b.cz < z1) out.push(b);
        for (let cz = Math.floor(z0 / TERRAIN_CHUNK_SIZE); cz <= Math.floor(z1 / TERRAIN_CHUNK_SIZE); cz++) for (let cx = Math.floor(x0 / TERRAIN_CHUNK_SIZE); cx <= Math.floor(x1 / TERRAIN_CHUNK_SIZE); cx++) for (const b of this.buildingChunkGrid.get(packKey(cx, cz)) ?? []) {
          const c = Math.cos(b.yaw), s = Math.sin(b.yaw), hx = b.sz / 2, hz = b.sx / 2, at = (u: number, v: number): number[] => [b.cx + u * c + v * s, b.cz - u * s + v * c];
          out.push({ p: [...at(-hx, -hz), ...at(hx, -hz), ...at(hx, hz), ...at(-hx, hz)], h: b.h, k: b.kind });
        }
        return out;
      }
    };
  }

  getMapNavData(): MapNavData {
    return {
      picture: this.mapPicture(),
      bounds: this.bounds,
      routePts: this.routePts,
      roads: this.navRoads,
      checkpoints: this.navCheckpoints,
      coastline: this.coastline,
      waterways: this.theme?.rivers?.() ?? this.waterways,
      ways: this.theme?.ways
    };
  }

  get stations(): Record<string, ProvingGroundSpawn> {
    const own = this.theme?.stations?.();
    return own ? Object.fromEntries(Object.entries(this.spawns).filter(([id]) => own.includes(id))) : this.spawns;
  }

  rebuildGround(x: number, z: number): void {
    this.obstacleCenter.set(1e9, 1e9);
    this.near.recenter(x, z, true);
    this.mid.recenter(x, z, true);
  }

  private buildDistantBackdropAndWater(ground: GameTextures['ground']): void {
    const d = this.dem;
    const nx = Math.min(250, d.nx), nz = Math.min(250, d.nz);
    const positions = new Float32Array(nx * nz * 3);
    const wa = new Uint8Array(nx * nz * 4), wb = new Uint8Array(nx * nz * 4), wx = new Uint8Array(nx * nz * 2);
    const indices: number[] = [];
    for (let iz = 0; iz < nz; iz++) {
      const z = d.minZ + (iz / (nz - 1)) * (d.maxZ - d.minZ);
      for (let ix = 0; ix < nx; ix++) {
        const x = d.minX + (ix / (nx - 1)) * (d.maxX - d.minX);
        const h = this.sampleDem(x, z), i = iz * nx + ix;
        const slope = Math.hypot(this.sampleDem(x + 60, z) - this.sampleDem(x - 60, z), this.sampleDem(x, z + 60) - this.sampleDem(x, z - 60)) / 120;
        // Sits below the streamed terrain, but dry land must never dip under the sea.
        positions.set([x, h > 0.5 ? Math.max(0.35, h - 14) : h - 14, z], i * 3);
        const b = this.biomeAt(x, z, h, slope, 99, 4, 99, 4);
        const q = 255 / Math.max(0.01, b.dirt + b.grass + b.sand + b.rock + b.litter + b.snow);
        wa.set([b.dirt * q, b.grass * q, 0, b.sand * q], i * 4);
        wb.set([b.rock * q, 0, (b.ice ?? 0) * 255, 240], i * 4);
        wx.set([b.litter * q, b.snow * q], i * 2);
        if (ix < nx - 1 && iz < nz - 1) indices.push(i, i + nx, i + 1, i + 1, i + nx, i + nx + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aBiomeA', new THREE.BufferAttribute(wa, 4, true));
    geo.setAttribute('aBiomeB', new THREE.BufferAttribute(wb, 4, true));
    geo.setAttribute('aExtra', new THREE.BufferAttribute(wx, 2, true));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    // Cut out where every streamed chunk is present, so coarse triangles never slice through the real ground.
    const mat = createGroundMaterial('chunk', ground, { near: { ...this.near.uniforms, uNRect: { value: this.backdropCut } }, look: this.theme?.look, lush: this.theme?.lush });
    const backdrop = new THREE.Mesh(geo, mat);
    backdrop.name = 'DistantBackdrop';
    backdrop.renderOrder = 4;
    this.group.add(backdrop);
    this.ownedGeos.push(geo);
    this.ownedMats.push(mat);

    if (this.theme) return;
    // Animated Mediterranean Sea (Akdeniz) covering ALL 451+ DEM sea cells:
    // X ∈ [-6500, +14500], Z ∈ [-1500, +16500] (center (4000, -0.05, 7500), size 21000 x 18000)
    const seaGeo = new THREE.PlaneGeometry(21000, 18000, 1, 1).rotateX(-Math.PI / 2);
    const sea = new THREE.Mesh(seaGeo, this.waterCtrl.material);
    sea.position.set(4000, -0.05, 7500);
    sea.name = 'MediterraneanSea';
    sea.renderOrder = 5;
    this.group.add(sea);
    this.ownedGeos.push(seaGeo);
  }

  private buildWaterwaysMesh(): void {
    if (this.waterways.length === 0) return;
    const pos: number[] = [];
    const idx: number[] = [];
    const parapetMatrices: THREE.Matrix4[] = [];

    for (const ww of this.waterways) {
      const pts = ww.pts;
      if (pts.length < 4) continue;
      const hw = Math.max(4.5, ww.w * 0.55);
      const baseV = pos.length / 3;
      const vertCount = pts.length / 2;

      for (let i = 0; i < vertCount; i++) {
        const x = pts[i * 2];
        const z = pts[i * 2 + 1];
        const pPrevX = i > 0 ? pts[(i - 1) * 2] : x;
        const pPrevZ = i > 0 ? pts[(i - 1) * 2 + 1] : z;
        const pNextX = i < vertCount - 1 ? pts[(i + 1) * 2] : x;
        const pNextZ = i < vertCount - 1 ? pts[(i + 1) * 2 + 1] : z;
        let dx = pNextX - pPrevX;
        let dz = pNextZ - pPrevZ;
        const len = Math.hypot(dx, dz) || 1;
        dx /= len;
        dz /= len;
        const rx = -dz * hw;
        const rz = dx * hw;
        const rawY = this.sampleDem(x, z);
        const y = Math.max(0.08, rawY - 0.9);
        pos.push(x - rx, y, z - rz, x + rx, y, z + rz);
      }

      for (let i = 0; i < vertCount - 1; i++) {
        const a = baseV + i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        idx.push(a, c, b, b, c, d);
      }
    }

    if (pos.length === 0) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const river = new THREE.Mesh(geo, this.waterCtrl.material);
    river.name = 'BogacayWaterways';
    this.group.add(river);
    this.ownedGeos.push(geo);

    // Build concrete bridge parapets where primary route crosses Boğaçay
    const parapetGeo = new THREE.BoxGeometry(0.45, 0.95, 6.0);
    this.ownedGeos.push(parapetGeo);
    const parapetMat = new THREE.MeshStandardMaterial({ color: 0xbac0c4, roughness: 0.85 });
    this.ownedMats.push(parapetMat);
    const rvCount = Math.floor(this.routePts.length / 3);
    for (let i = 0; i < rvCount - 1; i++) {
      const ax = this.routePts[i * 3];
      const ay = this.routePts[i * 3 + 1];
      const az = this.routePts[i * 3 + 2];
      const bx = this.routePts[(i + 1) * 3];
      const bz = this.routePts[(i + 1) * 3 + 2];
      const mx = (ax + bx) * 0.5;
      const mz = (az + bz) * 0.5;
      const wd = this.queryWaterDist(mx, mz);
      if (wd.dist < wd.halfW + 6 && ay < 55) {
        const dx = bx - ax;
        const dz = bz - az;
        const len = Math.hypot(dx, dz) || 1;
        const yaw = Math.atan2(dx, dz);
        const rx = -dz / len;
        const rz = dx / len;
        const hw = (this.routeW[i] ?? 4.0) + 0.55;
        const my = 0.5 * (ay + this.routePts[(i + 1) * 3 + 1]) + 0.45;
        for (const side of [-1, 1]) {
          this._dummy.position.set(mx + rx * hw * side, my, mz + rz * hw * side);
          this._dummy.rotation.set(0, yaw, 0);
          this._dummy.scale.set(1, 1, Math.max(0.8, Math.min(2.2, len / 6.0)));
          this._dummy.updateMatrix();
          parapetMatrices.push(this._dummy.matrix.clone());
        }
      }
    }
    if (parapetMatrices.length > 0) {
      const im = new THREE.InstancedMesh(parapetGeo, parapetMat, parapetMatrices.length);
      for (let i = 0; i < parapetMatrices.length; i++) im.setMatrixAt(i, parapetMatrices[i]);
      im.instanceMatrix.needsUpdate = true;
      im.name = 'BridgeParapets';
      this.group.add(im);
    }
  }

  private buildCheckpointSigns(checkpoints: KonyaaltiMapJson['checkpoints']): void {
    const postGeo = new THREE.CylinderGeometry(0.08, 0.08, 2.75, 6);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.75, roughness: 0.45 });
    const metalSideMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.65, roughness: 0.42 });
    const panelGeo = new THREE.BoxGeometry(3.8, 1.45, 0.08);
    this.ownedGeos.push(postGeo, panelGeo);
    this.ownedMats.push(postMat, metalSideMat);

    for (const cp of checkpoints) {
      if (cp.hidden || cp.bare) continue;
      // Forward = (sin(h), cos(h)), Up = (0, 1, 0) => True RIGHT = fwd x up = (-cos(h), 0, sin(h))!
      const rightX = -Math.cos(cp.headingRad);
      const rightZ = Math.sin(cp.headingRad);
      const sx = cp.x + rightX * 7.2;
      const sz = cp.z + rightZ * 7.2;
      const sy = this.evalHeightAndSurface(sx, sz).height;

      const signGrp = new THREE.Group();
      signGrp.position.set(sx, sy, sz);
      // Face oncoming driver heading toward cp.headingRad
      signGrp.rotation.y = cp.headingRad + Math.PI;

      const pL = new THREE.Mesh(postGeo, postMat);
      pL.position.set(-1.3, 1.375, -0.09);
      const pR = new THREE.Mesh(postGeo, postMat);
      pR.position.set(1.3, 1.375, -0.09);
      signGrp.add(pL, pR);

      const tex = createCheckpointSignTexture(cp.nameTr, this.theme?.ways ? `${cp.altM} m` : `${cp.distKm.toFixed(1)} km • ${cp.altM} m`);
      this.ownedTextures.push(tex);
      const faceMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0.08 });
      this.ownedMats.push(faceMat);

      // Only +Z front face displays the sign text; back & sides are brushed aluminum (zero mirror text!)
      const panelMats = [metalSideMat, metalSideMat, metalSideMat, metalSideMat, faceMat, metalSideMat];
      const panel = new THREE.Mesh(panelGeo, panelMats);
      panel.position.set(0, 3.25, 0);
      signGrp.add(panel);
      this.group.add(signGrp);
    }
  }

  private startChunkJob(cix: number, ciz: number, lod: 0 | 1): ChunkJob {
    const stride = (lod === 0 ? 48 : 24) + 1, ring = stride + 2;
    const vertCount = stride * stride + stride * 4; // grid + 4 skirt strips hiding LOD seams
    return {
      key: packKey(cix, ciz), cix, ciz, lod, row: 0,
      positions: new Float32Array(vertCount * 3),
      field: new Float32Array(ring * ring),
      biomeA: new Uint8Array(vertCount * 4), // dirt, grass, mud, sand
      biomeB: new Uint8Array(vertCount * 4), // rock, wet, ice, ao
      extra: new Uint8Array(vertCount * 2) // litter, snow
    };
  }

  /** One row of the (seg + 3)² height field; the extra ring gives seamless normals across chunk borders. */
  private buildChunkRow(job: ChunkJob): void {
    const seg = job.lod === 0 ? 48 : 24, stride = seg + 1, iz = job.row++ - 1;
    const x0 = job.cix * TERRAIN_CHUNK_SIZE, z0 = job.ciz * TERRAIN_CHUNK_SIZE;
    const cell = TERRAIN_CHUNK_SIZE / seg;
    const wz = z0 + iz * cell;
    for (let ix = -1; ix <= seg + 1; ix++) {
      const wx = x0 + ix * cell;
      const s = this.evalHeightAndSurface(wx, wz);
      const dirtRoad = this.roadIsDirt;
      let visY = s.height;
      // Coarse triangles would poke through a road, so they duck under it. The near patch covers this up close.
      const depressR = s.roadHw + Math.max(14.0, cell * 1.65);
      if (s.roadDist < depressR) {
        const k = 1 - smoothstep(s.roadHw + 3.5, depressR, s.roadDist);
        visY = Math.min(visY, visY * (1 - k) + (s.roadY - 0.6) * k);
      }
      job.field[(iz + 1) * (seg + 3) + ix + 1] = visY;
      if (ix < 0 || iz < 0 || ix > seg || iz > seg) continue;
      const slope = Math.hypot(this.sampleDem(wx + 5, wz) - this.sampleDem(wx - 5, wz), this.sampleDem(wx, wz + 5) - this.sampleDem(wx, wz - 5)) / 10;
      const wd = this.queryWaterDist(wx, wz);
      const b = this.biomeAt(wx, wz, s.height, slope, dirtRoad ? 99 : s.roadDist, s.roadHw, wd.dist, wd.halfW);
      const u = this.urbanAt(wx, wz);
      if (u > 0) this.gardens(wx, wz, u, this.plan!.areaAt(wx, wz), b);
      const i = iz * stride + ix;
      job.positions[i * 3] = ix * cell;
      job.positions[i * 3 + 1] = visY;
      job.positions[i * 3 + 2] = iz * cell;
      const q = 255 / Math.max(0.01, b.dirt + b.grass + b.mud + b.sand + b.rock + b.litter + b.snow);
      job.biomeA.set([b.dirt * q, b.grass * q, b.mud * q, b.sand * q], i * 4);
      job.biomeB.set([b.rock * q, b.wet * 255, (b.ice ?? 0) * 255, 255 * (0.9 + 0.1 * clamp(1 - slope * 0.4, 0, 1))], i * 4);
      job.extra.set([b.litter * q, b.snow * q], i * 2);
    }
  }

  private finishChunkJob(job: ChunkJob): TerrainChunk {
    const { cix, ciz, lod, positions, biomeA, biomeB, extra } = job;
    const seg = lod === 0 ? 48 : 24, stride = seg + 1, mainVerts = stride * stride;
    const x0 = cix * TERRAIN_CHUNK_SIZE, z0 = ciz * TERRAIN_CHUNK_SIZE;

    const normals = new Float32Array(positions.length), F = job.field, ring = seg + 3, span = (2 * TERRAIN_CHUNK_SIZE) / seg;
    for (let iz = 0; iz <= seg; iz++) {
      for (let ix = 0; ix <= seg; ix++) {
        const c = (iz + 1) * ring + ix + 1, nx = F[c - 1] - F[c + 1], nz = F[c - ring] - F[c + ring];
        const inv = 1 / Math.hypot(nx, span, nz);
        normals.set([nx * inv, span * inv, nz * inv], (iz * stride + ix) * 3);
      }
    }

    // Build 3.0 m downward skirt flaps around the 4 chunk borders
    const SKIRT_DROP = 3.0;
    const copySkirt = (dst: number, src: number) => {
      positions[dst * 3] = positions[src * 3];
      positions[dst * 3 + 1] = positions[src * 3 + 1] - SKIRT_DROP;
      positions[dst * 3 + 2] = positions[src * 3 + 2];
      for (let k = 0; k < 3; k++) normals[dst * 3 + k] = normals[src * 3 + k];
      extra[dst * 2] = extra[src * 2];
      extra[dst * 2 + 1] = extra[src * 2 + 1];
      for (let k = 0; k < 4; k++) {
        biomeA[dst * 4 + k] = biomeA[src * 4 + k];
        biomeB[dst * 4 + k] = biomeB[src * 4 + k];
      }
    };

    const sNorth = mainVerts;
    const sSouth = sNorth + stride;
    const sWest = sSouth + stride;
    const sEast = sWest + stride;
    for (let i = 0; i <= seg; i++) {
      copySkirt(sNorth + i, i); // iz = 0
      copySkirt(sSouth + i, seg * stride + i); // iz = seg
      copySkirt(sWest + i, i * stride); // ix = 0
      copySkirt(sEast + i, i * stride + seg); // ix = seg
    }

    const triCount = seg * seg * 2 + seg * 8;
    const indices = new Uint16Array(triCount * 3);
    let ptr = 0;
    for (let iz = 0; iz < seg; iz++) {
      for (let ix = 0; ix < seg; ix++) {
        const a = iz * stride + ix;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        indices[ptr++] = a;
        indices[ptr++] = c;
        indices[ptr++] = b;
        indices[ptr++] = b;
        indices[ptr++] = c;
        indices[ptr++] = d;
      }
    }
    // Skirt quads (outward facing)
    for (let i = 0; i < seg; i++) {
      // North (iz=0)
      const n0 = i, n1 = i + 1, sn0 = sNorth + i, sn1 = sNorth + i + 1;
      indices[ptr++] = n0; indices[ptr++] = n1; indices[ptr++] = sn0;
      indices[ptr++] = n1; indices[ptr++] = sn1; indices[ptr++] = sn0;
      // South (iz=seg)
      const b0 = seg * stride + i, b1 = b0 + 1, sb0 = sSouth + i, sb1 = sSouth + i + 1;
      indices[ptr++] = b0; indices[ptr++] = sb0; indices[ptr++] = b1;
      indices[ptr++] = b1; indices[ptr++] = sb0; indices[ptr++] = sb1;
      // West (ix=0)
      const w0 = i * stride, w1 = (i + 1) * stride, sw0 = sWest + i, sw1 = sWest + i + 1;
      indices[ptr++] = w0; indices[ptr++] = sw0; indices[ptr++] = w1;
      indices[ptr++] = w1; indices[ptr++] = sw0; indices[ptr++] = sw1;
      // East (ix=seg)
      const e0 = i * stride + seg, e1 = (i + 1) * stride + seg, se0 = sEast + i, se1 = sEast + i + 1;
      indices[ptr++] = e0; indices[ptr++] = e1; indices[ptr++] = se0;
      indices[ptr++] = e1; indices[ptr++] = se1; indices[ptr++] = se0;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aBiomeA', new THREE.BufferAttribute(biomeA, 4, true));
    geo.setAttribute('aBiomeB', new THREE.BufferAttribute(biomeB, 4, true));
    geo.setAttribute('aExtra', new THREE.BufferAttribute(extra, 2, true));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));

    const mesh = new THREE.Mesh(geo, this.terrainMat);
    mesh.renderOrder = 3;
    mesh.position.set(x0, 0, z0);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    this.group.add(mesh);

    return { key: job.key, cix, ciz, lod, mesh, props: this.propsFor(cix, ciz) };
  }

  /** How deep (m) a point lies inside a more important road than `road`. */
  private insideMajor(x: number, z: number, road: number): number {
    const list = this.roadGrid.get(packKey(Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE)));
    let best = 0;
    if (list) {
      for (let i = 0; i < list.length; i++) {
        const s = this.segments[list[i]];
        if (s.road >= road) continue;
        const t = ((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.lenSq;
        if ((s.first && t < 0) || (s.last && t > 1)) continue;
        const k = clamp(t, 0, 1), dx = x - s.ax - s.dx * k, dz = z - s.az - s.dz * k, d = dx * dx + dz * dz;
        if (d < s.halfWidth * s.halfWidth) best = Math.max(best, s.halfWidth - Math.sqrt(d));
      }
    }
    return best;
  }

  /** Is there another road here, or a different stretch of the same one (hairpins)? */
  private otherDeck(x: number, z: number, road: number, v: number): boolean {
    const list = this.roadGrid.get(packKey(Math.floor(x / CELL_SIZE), Math.floor(z / CELL_SIZE)));
    if (!list) return false;
    for (let i = 0; i < list.length; i++) {
      const s = this.segments[list[i]], t = clamp(((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.lenSq, 0, 1);
      const dx = x - s.ax - s.dx * t, dz = z - s.az - s.dz * t, r = s.halfWidth + 0.4;
      if (dx * dx + dz * dz < r * r && (s.road !== road || Math.abs(s.v + s.len * t - v) > 2.5 * s.halfWidth)) return true;
    }
    return false;
  }

  /**
   * Draws the deck exactly as queryRoadBlend() describes it: level cross-sections (skirt, edge, centre, edge, skirt),
   * close enough together that the flat triangles stay within a few millimetres of it. Works on pieces
   * `from`.. of the polyline until `deadline`; returns where to go on.
   */
  private appendRoadRibbon(b: RoadBucket, tp: TilePolyline, yLift: number, from: number, deadline: number): number {
    const { pts, road } = tp, n = pts.length, SKIRT_W = 3.0;
    const { pos, nrm, uvs, idx } = b, town = this.plan;
    let lanes = pts[from].ln ?? 0;
    // Roads that run into another one need finer strips to follow its surface.
    const across = pts.some((p) => p.under) ? ACROSS_FINE : ACROSS, cols = across.length + 2;

    const station = (p: PolyVertex, mx: number, mz: number, slope: number, tx: number, tz: number, join: boolean): void => {
      const base = pos.length / 3, l = Math.hypot(mx, mz) || 1, sx = (mx / l) * SKIRT_W, sz = (mz / l) * SKIRT_W;
      const cb = p.cb ?? 0, inv = 1 / Math.hypot(slope, 1, cb);
      let lY = 0, rY = 0;
      const put = (x: number, y: number, z: number, lat: number, mark: number) => {
        pos.push(x, y, z);
        nrm.push((-tx * slope + tz * cb) * inv, inv, (-tz * slope - tx * cb) * inv);
        // World-aligned stones; the offset keeps the numbers small without moving the pattern.
        uvs.push(x / ASPHALT_TILE, z / ASPHALT_TILE);
        b.lane.push(lat, p.hw, lanes, mark + kerbed);
        b.along.push(p.v);
      };
      // Lines stop where another road opens onto this one.
      const kerbed = town && town.urban(p.x, p.z) > 0.5 ? 2 : 0;
      const inside = p.under && this.insideMajor(p.x, p.z, road) > 0 ? 0 : 1;
      const open = (s: number): number => (lanes !== 0 && this.otherDeck(p.x + mx * (p.hw + 0.9) * s, p.z + mz * (p.hw + 0.9) * s, road, p.v) ? 0 : inside);
      const deck = (k: number): number => {
        if (!p.under) return p.y + yLift + cb * p.hw * k;
        // On a junction the deck follows the shared surface, and ducks under the major road once it is inside of it.
        const x = p.x + mx * p.hw * k, z = p.z + mz * p.hw * k, depth = this.insideMajor(x, z, road);
        const y = this.evalHeightAndSurface(x, z).height + yLift;
        return depth > 0 ? y - Math.min(0.14, 0.012 + depth * 0.07) : y;
      };
      lY = deck(-1);
      rY = deck(1);
      const lx = p.x - mx * p.hw, lz = p.z - mz * p.hw, rx = p.x + mx * p.hw, rz = p.z + mz * p.hw;
      // A skirt reaching over a neighbouring road would bury its lane, so it drops straight down there.
      const kl = this.otherDeck(lx - sx, lz - sz, road, p.v) || this.otherDeck(lx - sx * 0.4, lz - sz * 0.4, road, p.v) ? 0.02 : 1;
      const kr = this.otherDeck(rx + sx, rz + sz, road, p.v) || this.otherDeck(rx + sx * 0.4, rz + sz * 0.4, road, p.v) ? 0.02 : 1;
      put(lx - sx * kl, Math.min(lY - 1.15, this.sampleDem(lx - sx, lz - sz) - 0.55), lz - sz * kl, -p.hw - SKIRT_W * kl, 0);
      for (const k of across) {
        put(p.x + mx * p.hw * k, k === -1 ? lY : k === 1 ? rY : deck(k), p.z + mz * p.hw * k, p.hw * k, k === -1 ? open(-1) : k === 1 ? open(1) : inside);
      }
      put(rx + sx * kr, Math.min(rY - 1.15, this.sampleDem(rx + sx, rz + sz) - 0.55), rz + sz * kr, p.hw + SKIRT_W * kr, 0);
      if (!join) return;
      for (let q = 0; q < cols - 1; q++) {
        const L1 = base + q, R1 = L1 + 1, L0 = L1 - cols, R0 = L0 + 1;
        // Triangles folded over on the inside of a hairpin are left out.
        const tri = (i: number, j: number, k: number) => {
          const ux = pos[j * 3] - pos[i * 3], uz = pos[j * 3 + 2] - pos[i * 3 + 2];
          const wx = pos[k * 3] - pos[i * 3], wz = pos[k * 3 + 2] - pos[i * 3 + 2];
          if (uz * wx - ux * wz > 1e-4) idx.push(i, j, k);
        };
        tri(L0, R0, L1);
        tri(R0, R1, L1);
      }
    };

    let i = from;
    for (; i < n - 1; i++) {
      if (i > from && performance.now() > deadline) return i;
      const p = pts[i], q = pts[i + 1], dx = q.x - p.x, dz = q.z - p.z, len = Math.hypot(dx, dz) || 1;
      const tx = dx / len, tz = dz / len, dy = q.y - p.y, slope = dy / len;
      // A slanted piece has edges of different length; flat triangles deviate in proportion to that and to the climb.
      const skew = (Math.abs((q.inX! - p.outX!) * tx + (q.inZ! - p.outZ!) * tz) * (p.hw + q.hw)) / len;
      let steps = Math.min(12, Math.max(1, Math.ceil((Math.abs(dy) * skew * 0.085) / 0.004)));
      if (p.under || q.under) steps = Math.max(steps, Math.ceil(len / 1.1));
      else if (town && lanes !== 0 && town.urban(p.x, p.z) > 0.3) steps = Math.max(steps, Math.ceil(len / 2.5));
      if ((p.ln ?? 0) !== lanes) {
        // Another number of lanes: the lines start afresh
        lanes = p.ln ?? 0;
        if (i > 0) station(p, p.outX!, p.outZ!, slope, tx, tz, false);
      }
      if (i === 0) station(p, p.outX!, p.outZ!, slope, tx, tz, false);
      else if (p.sharp) {
        const bx = p.inX! + p.outX!, bz = p.inZ! + p.outZ!, l = Math.hypot(bx, bz);
        if (l > 1e-4) station(p, (bx / l) * 1.05, (bz / l) * 1.05, slope, tx, tz, true);
        station(p, p.outX!, p.outZ!, slope, tx, tz, true);
      }
      for (let k = 1; k <= steps; k++) {
        const e = k === steps ? q : lerpVert(p, q, k / steps);
        station(e, e.inX!, e.inZ!, slope, tx, tz, true);
      }
    }
    return i;
  }

  private startRoadJob(tix: number, tiz: number): RoadJob {
    const bucket = (): RoadBucket => ({ pos: [], nrm: [], uvs: [], lane: [], along: [], idx: [] });
    return { key: packKey(tix, tiz), tix, tiz, next: 0, from: 0, buckets: { primary: bucket(), oneway: bucket(), village: bucket(), dirt: bucket() } };
  }

  /** Returns the finished tile, or null when time ran out. */
  private runRoadJob(job: RoadJob, deadline: number): RoadTile | null {
    const { key, tix, tiz, buckets } = job, tilePolys = this.roadTileIndex.get(key) ?? [];
    const lifts: Record<RoadBucketKind, number> = {
      primary: DECK_LIFT,
      oneway: DECK_LIFT - 0.002,
      village: DECK_LIFT - 0.004,
      dirt: 0.018
    };
    while (job.next < tilePolys.length) {
      const tp = tilePolys[job.next];
      job.from = this.appendRoadRibbon(buckets[tp.bucket], tp, lifts[tp.bucket], job.from, deadline);
      if (job.from >= tp.pts.length - 1) { job.next++; job.from = 0; }
      if (performance.now() > deadline) return null;
    }

    const group = new THREE.Group();
    const geos: THREE.BufferGeometry[] = [];
    for (const kind of ['primary', 'oneway', 'village', 'dirt'] as RoadBucketKind[]) {
      const b = buckets[kind];
      if (b.idx.length === 0) continue;
      const geo = new THREE.BufferGeometry();
      // Local coordinates on the terrain texture lattice keep precision and line up with the chunks.
      const ox = Math.floor((tix * ROAD_TILE_SIZE) / TERRAIN_CHUNK_SIZE) * TERRAIN_CHUNK_SIZE;
      const oz = Math.floor((tiz * ROAD_TILE_SIZE) / TERRAIN_CHUNK_SIZE) * TERRAIN_CHUNK_SIZE;
      for (let i = 0; i < b.pos.length; i += 3) { b.pos[i] -= ox; b.pos[i + 2] -= oz; }
      geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3));
      geo.setIndex(b.idx);
      if (kind === 'dirt') {
        // Dirt tracks are plain terrain material; the near patch replaces them with real, rutted ground.
        const n = b.pos.length / 3, wa = new Uint8Array(n * 4), wb = new Uint8Array(n * 4);
        const wx = new Uint8Array(n * 2);
        for (let i = 0; i < n; i++) {
          wa[i * 4] = 215; wa[i * 4 + 1] = 40; wb[i * 4 + 3] = 245;
          if (!this.theme) continue;
          const q = this.biomeAt(b.pos[i * 3] + ox, b.pos[i * 3 + 2] + oz, b.pos[i * 3 + 1], 0, 0, 4, 99, 4), k = 255 / Math.max(0.01, q.dirt + q.grass + q.mud + q.sand + q.rock + q.litter + q.snow);
          wa.set([q.dirt * k, q.grass * k, q.mud * k, q.sand * k], i * 4);
          wb.set([q.rock * k, q.wet * 255, (q.ice ?? 0) * 255], i * 4);
          wx.set([q.litter * k, q.snow * k], i * 2);
        }
        geo.setAttribute('aBiomeA', new THREE.BufferAttribute(wa, 4, true));
        geo.setAttribute('aBiomeB', new THREE.BufferAttribute(wb, 4, true));
        geo.setAttribute('aExtra', new THREE.BufferAttribute(wx, 2, true));
      } else {
        const du = Math.round(ox / ASPHALT_TILE), dv = Math.round(oz / ASPHALT_TILE);
        for (let i = 0; i < b.uvs.length; i += 2) { b.uvs[i] -= du; b.uvs[i + 1] -= dv; }
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uvs, 2));
        geo.setAttribute('aLane', new THREE.Float32BufferAttribute(b.lane, 4));
        geo.setAttribute('aAlong', new THREE.Float32BufferAttribute(b.along, 1));
      }
      const mesh = new THREE.Mesh(geo, this.roadMats[kind]);
      mesh.position.set(ox, 0, oz);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      // Front-most first: tarmac hides the ground below it, and the ground shader is the expensive one.
      mesh.renderOrder = kind === 'dirt' ? 2 : -4;
      group.add(mesh);
      geos.push(geo);
    }

    this.group.add(group);
    return { key, group, geos };
  }

  private propsFor(cix: number, ciz: number): ChunkProps {
    const key = packKey(cix, ciz);
    const hit = this.propCache.get(key);
    if (hit) return hit;
    const p: ChunkProps = { apts: [], aptColors: [], houses: [], greenhouses: [], palms: [], pines: [], others: [], crags: [], obstacles: [] };
    const d = this._dummy;
    const put = (list: number[], x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz: number) => {
      d.position.set(x, y, z);
      d.rotation.set(0, yaw, 0);
      d.scale.set(sx, sy, sz);
      d.updateMatrix();
      for (let i = 0; i < 16; i++) list.push(d.matrix.elements[i]);
    };

    const buildings = this.buildingChunkGrid.get(key) ?? [];
    const aptTint = [0xf2ede2, 0xe8dfd0, 0xddd4c6, 0xe5d3c2, 0xdbe0e2, 0xe9c9a4, 0xcfd8cf];
    buildings.forEach((b, i) => {
      const y = this.evalHeightAndSurface(b.cx, b.cz).height;
      const list = b.kind === 0 ? p.apts : b.kind === 1 ? p.houses : p.greenhouses;
      put(list, b.cx, y - (b.kind === 2 ? 0.2 : 0.5), b.cz, b.yaw, b.sz, b.h, b.sx);
      if (b.kind === 0) {
        this._tmpColor.setHex(aptTint[Math.abs(i * 5 + cix) % aptTint.length]);
        p.aptColors.push(this._tmpColor.r, this._tmpColor.g, this._tmpColor.b);
      }
      p.obstacles.push({ x: b.cx, z: b.cz, yMin: y - 2, yMax: y + b.h, radius: 0, hx: b.sz * 0.5, hz: b.sx * 0.5, cos: Math.cos(b.yaw), sin: Math.sin(b.yaw) });
    });

    const x0 = cix * TERRAIN_CHUNK_SIZE, z0 = ciz * TERRAIN_CHUNK_SIZE;
    const seed = cix * 131 + ciz * 257;
    const attempts = this.theme ? 430 : buildings.length > 12 ? 40 : 190;
    for (let i = 0; i < attempts; i++) {
      const r = (k: number) => hash2(seed + i * 1.618, k);
      const wx = x0 + r(1.37) * TERRAIN_CHUNK_SIZE, wz = z0 + r(4.91) * TERRAIN_CHUNK_SIZE;
      const s = this.evalHeightAndSurface(wx, wz);
      const h = s.height, roadGap = s.roadDist - s.roadHw;
      if (h < 2.4 || roadGap < 3.8 || this.yards?.at(wx, wz) || (this.theme && this.theme.cover(wx, wz, h) < 0)) continue;
      if (this.plan && this.plan.urban(wx, wz) > 0.25) {
        if (this.streetGap(wx, wz) < 4 || this.plan.houseGap(wx, wz) < 2.4 || this.plan.areaAt(wx, wz)) continue;
      } else if (this.plan && this.plan.houseGap(wx, wz) < 2) continue;
      const wd = this.queryWaterDist(wx, wz);
      if (wd.dist < wd.halfW + 3) continue;
      const slope = Math.hypot(this.sampleDem(wx + 6, wz) - this.sampleDem(wx - 6, wz), this.sampleDem(wx, wz + 6) - this.sampleDem(wx, wz - 6)) / 12;

      if (h > 420 && slope > 0.34 && r(8.7) > 0.72) {
        const sc = 1.6 + r(9.3) ** 2 * 7;
        if (roadGap < sc * 1.3 || (this.theme && this.theme.cover(wx, wz, h) < 0) || this.theme?.crag?.(wx, wz) === false) continue;
        put(p.crags, wx, h - sc * 0.22, wz, r(6.1) * 6.283, sc * (0.9 + r(2.1) * 0.5), sc * (0.65 + r(3.7) * 0.55), sc * (0.9 + r(5.1) * 0.4));
        p.obstacles.push({ x: wx, z: wz, yMin: h - 1, yMax: h + sc * 0.5, radius: sc * 0.85, hx: 0, hz: 0, cos: 1, sin: 0 });
        continue;
      }
      if (slope > 0.62) continue;
      if (h < 42) {
        if (r(12.1) < 0.86) continue;
        const sc = 0.78 + r(7.2) * 0.55;
        put(p.palms, wx, h - 0.15, wz, r(3.3) * 6.283, sc, sc, sc);
        p.obstacles.push({ x: wx, z: wz, yMin: h - 1, yMax: h + 6, radius: 0.3 * sc, hx: 0, hz: 0, cos: 1, sin: 0 });
        continue;
      }
      // Pines gather in stands: sparse in the valley, dense on the mountain, thinning out at the plateau.
      const stand = valueNoise(wx * 0.011 + 5.5, wz * 0.011);
      const cover = this.theme ? this.theme.cover(wx, wz, h) : h < 300 ? 0.16 + stand * 0.25 : h < 1500 ? 0.45 + stand * 0.75 : clamp((1790 - h) / 420, 0, 1) * stand;
      if (r(2.2) > cover) continue;
      const sc = 0.62 + r(8.3) * 0.62;
      put(this.theme?.otherAt?.(wx, wz) ? p.others : p.pines, wx, h - 0.25, wz, r(2.9) * 6.283, sc, sc * (0.88 + r(4.4) * 0.3), sc);
      p.obstacles.push({ x: wx, z: wz, yMin: h - 1, yMax: h + 7 * sc, radius: 0.27 * sc, hx: 0, hz: 0, cos: 1, sin: 0 });
    }
    for (const [wx, wz, yaw, sc] of this.edgeTrees.get(key) ?? []) {
      if (this.yards?.at(wx, wz)) continue;
      const h = this.evalHeightAndSurface(wx, wz).height;
      put(this.theme?.otherAt?.(wx, wz) ? p.others : p.pines, wx, h - 0.25, wz, yaw, sc, sc, sc);
      p.obstacles.push({ x: wx, z: wz, yMin: h - 1, yMax: h + 7 * sc, radius: 0.27 * sc, hx: 0, hz: 0, cos: 1, sin: 0 });
    }
    this.propCache.set(key, p);
    return p;
  }

  /** W-beam guardrails on the drop side of the mountain road. */
  private rebuildGuardrails(px: number, pz: number): void {
    if (this.theme || Math.hypot(px - this.guardCenter.x, pz - this.guardCenter.y) < 200) return;
    this.guardCenter.set(px, pz);
    this.guardMatrices = [];
    this.guardObstacles = [];
    const R = this.primaryVerts, n = R.length, d = this._dummy;
    for (let i = 0; i < n - 1 && this.guardObstacles.length < MAX_GUARDRAILS; i++) {
      const { x, y, z } = R[i];
      if (y < 240 || (x - px) ** 2 + (z - pz) ** 2 > 1000 * 1000) continue;
      const dx = R[i + 1].x - x, dy = R[i + 1].y - y, dz = R[i + 1].z - z;
      const len = Math.hypot(dx, dz);
      if (len < 1) continue;
      const rx = -dz / len, rz = dx / len, hw = R[i].hw + 0.55;
      const dropL = y - this.sampleDem(x - rx * (hw + 6), z - rz * (hw + 6));
      const dropR = y - this.sampleDem(x + rx * (hw + 6), z + rz * (hw + 6));
      const side = dropL > dropR && dropL > 1.8 ? -1 : dropR > 1.8 ? 1 : 0;
      if (side === 0) continue;
      const yaw = Math.atan2(dx, dz), steps = Math.max(1, Math.round(len / 4));
      for (let k = 0; k < steps && this.guardObstacles.length < MAX_GUARDRAILS; k++) {
        const t = (k + 0.5) / steps, gx = x + dx * t + rx * hw * side, gz = z + dz * t + rz * hw * side, gy = y + dy * t;
        // A rail that would stand on another road (junctions, hairpins) is left out.
        this.queryRoadBlend(gx, gz, gy);
        if (this._onRoad) continue;
        d.position.set(gx, gy, gz);
        d.rotation.set(-Math.atan2(dy, len), yaw, 0, 'YXZ');
        d.scale.set(1, 1, len / steps / 4);
        d.updateMatrix();
        for (let e = 0; e < 16; e++) this.guardMatrices.push(d.matrix.elements[e]);
        this.guardObstacles.push({ x: gx, z: gz, yMin: gy - 0.5, yMax: gy + 1.1, radius: 0, hx: 0.12, hz: len / steps / 2, cos: Math.cos(yaw), sin: Math.sin(yaw) });
      }
    }
    d.rotation.order = 'XYZ';
    this.fillPool(this.poolGuardrails, [this.guardMatrices]);
    this.obstacleCenter.set(1e9, 1e9);
  }

  private fillPool(pool: THREE.InstancedMesh, lists: number[][]): void {
    const dst = pool.instanceMatrix.array as Float32Array, max = dst.length / 16;
    let n = 0;
    for (const l of lists) {
      const c = Math.min(l.length / 16, max - n);
      for (let i = 0; i < c * 16; i++) dst[n * 16 + i] = l[i];
      n += c;
    }
    pool.count = n;
    pool.visible = n > 0;
    pool.instanceMatrix.clearUpdateRanges();
    pool.instanceMatrix.addUpdateRange(0, n * 16);
    pool.instanceMatrix.needsUpdate = true;
  }

  /** Copies cached chunk props into the shared instance pools (chunk set changed). */
  private refreshStaticPools(): void {
    const props = [...this.terrainChunks.values()].map((c) => c.props);
    this.fillPool(this.poolApts, props.map((p) => p.apts));
    let k = 0;
    for (const p of props) {
      for (let i = 0; i < p.aptColors.length && k < MAX_APTS; i += 3, k++) {
        this.poolApts.setColorAt(k, this._tmpColor.setRGB(p.aptColors[i], p.aptColors[i + 1], p.aptColors[i + 2]));
      }
    }
    if (this.poolApts.instanceColor) this.poolApts.instanceColor.needsUpdate = true;
    this.fillPool(this.poolHouses, props.map((p) => p.houses));
    this.fillPool(this.poolGreenhouses, props.map((p) => p.greenhouses));
    this.fillPool(this.poolCrags, props.map((p) => p.crags));
    this.obstacleCenter.set(1e9, 1e9);
  }

  /** Splits pines into full trees near the player and impostors beyond. */
  private refreshPines(px: number, pz: number): void {
    this.poolCenter.set(px, pz);
    const close: number[] = [], away: number[] = [];
    for (const { props: { palms } } of this.terrainChunks.values()) for (let i = 0; i < palms.length; i += 16) {
      const l = (palms[i + 12] - px) ** 2 + (palms[i + 14] - pz) ** 2 < 120 * 120 ? close : away;
      for (let e = 0; e < 16; e++) l.push(palms[i + e]);
    }
    this.fillPool(this.poolPalms, [close]);
    this.fillPool(this.poolPalmsFar, [away]);
    this.splitTrees([this.poolPineTrunks, this.poolPineCanopies, this.poolPinesFar], 'pines', px, pz, this.poolPineLight);
    if (this.poolOthers) this.splitTrees(this.poolOthers, 'others', px, pz);
  }

  private splitTrees([trunks, crowns, distant]: [THREE.InstancedMesh, THREE.InstancedMesh, THREE.InstancedMesh], kind: 'pines' | 'others', px: number, pz: number, light: THREE.InstancedMesh | null = null): void {
    const near = trunks.instanceMatrix.array as Float32Array;
    const far = distant.instanceMatrix.array as Float32Array, fine = crowns.instanceMatrix.array as Float32Array, plain = light?.instanceMatrix.array as Float32Array | undefined;
    let n = 0, f = 0, a = 0, b = 0;
    // From near to far: what stands in front is drawn first and spares the graphics card the leaves hidden behind it
    const mid = (v: number): number => (v + 0.5) * TERRAIN_CHUNK_SIZE, close: Array<{ d2: number; L: number[]; i: number }> = [];
    const lands = [...this.terrainChunks.values()].map((c) => ({ L: c.props[kind], d: Math.hypot(mid(c.cix) - px, mid(c.ciz) - pz) })).sort((p, q) => p.d - q.d);
    const toFar = (L: number[], i: number): void => { if (f < far.length / 16) { for (let e = 0; e < 16; e++) far[f * 16 + e] = L[i + e]; f++; } };
    for (const { L } of lands) for (let i = 0; i < L.length; i += 16) {
      const d2 = (L[i + 12] - px) ** 2 + (L[i + 14] - pz) ** 2;
      if (d2 < PINE_NEAR_RADIUS ** 2) close.push({ d2, L, i });
      else toFar(L, i);
    }
    close.sort((p, q) => p.d2 - q.d2);
    for (const { d2, L, i } of close) {
      if (n >= MAX_PINES_NEAR) { toFar(L, i); continue; }
      const crown = plain && d2 > PINE_FINE_RADIUS ** 2 ? plain : fine, at = (crown === fine ? a++ : b++) * 16;
      for (let e = 0; e < 16; e++) near[n * 16 + e] = crown[at + e] = L[i + e];
      n++;
    }
    for (const [pool, count] of [[trunks, n], [crowns, a], [distant, f], ...(light ? [[light, b]] : [])] as Array<[THREE.InstancedMesh, number]>) {
      pool.count = count;
      pool.visible = count > 0;
      pool.instanceMatrix.clearUpdateRanges();
      pool.instanceMatrix.addUpdateRange(0, count * 16);
      pool.instanceMatrix.needsUpdate = true;
    }
  }

  private disposeTerrainChunk(chunk: TerrainChunk): void {
    this.group.remove(chunk.mesh);
    chunk.mesh.geometry.dispose();
  }

  private disposeRoadTile(tile: RoadTile): void {
    this.group.remove(tile.group);
    for (const g of tile.geos) g.dispose();
  }

  updateStreaming(pos: THREE.Vector3, forceImmediate = false): void {
    // Trees of the middle distance reach into the near shadow map, drawn every frame, only while the sun is low; the far map takes all pools
    if (this.poolPineLight) this.poolPineLight.castShadow = ATMO.uSunW.value[1] < 0.6;
    const cix0 = Math.floor(pos.x / TERRAIN_CHUNK_SIZE);
    const ciz0 = Math.floor(pos.z / TERRAIN_CHUNK_SIZE);
    const rix0 = Math.floor(pos.x / ROAD_TILE_SIZE);
    const riz0 = Math.floor(pos.z / ROAD_TILE_SIZE);
    this.backdropCut.x = (cix0 + 0.5) * TERRAIN_CHUNK_SIZE;
    this.backdropCut.y = (ciz0 + 0.5) * TERRAIN_CHUNK_SIZE;

    if (forceImmediate || cix0 !== this.lastChunkIx || ciz0 !== this.lastChunkIz) {
      this.theme?.showNear?.(pos.x, pos.z);
      this.lastChunkIx = cix0;
      this.lastChunkIz = ciz0;
      this.queueChunks(cix0, ciz0);
    }
    if (forceImmediate || rix0 !== this.lastRoadIx || riz0 !== this.lastRoadIz) {
      this.lastRoadIx = rix0;
      this.lastRoadIz = riz0;
      this.roadsPending = true;
    }

    const deadline = forceImmediate ? Infinity : performance.now() + STREAM_BUDGET_MS;
    while (this.job || this.chunkQueue.length > 0) {
      if (!this.job) {
        const q = this.chunkQueue.shift()!;
        this.job = this.startChunkJob(q.ix, q.iz, q.lod);
      }
      const rows = this.job.lod === 0 ? 51 : 27;
      while (this.job.row < rows && performance.now() < deadline) this.buildChunkRow(this.job);
      if (this.job.row < rows) break;
      const chunk = this.finishChunkJob(this.job);
      this.job = null;
      const old = this.terrainChunks.get(chunk.key);
      if (old) this.disposeTerrainChunk(old);
      this.terrainChunks.set(chunk.key, chunk);
      this.propsDirty = true;
      if (performance.now() >= deadline) break;
    }
    // One pool refresh per finished batch, not one per chunk.
    if (this.propsDirty && !this.job && this.chunkQueue.length === 0) {
      this.propsDirty = false;
      this.refreshStaticPools();
      this.refreshPines(pos.x, pos.z);
    } else if (Math.hypot(pos.x - this.poolCenter.x, pos.z - this.poolCenter.y) > 22) {
      this.refreshPines(pos.x, pos.z);
    }
    this.rebuildGuardrails(pos.x, pos.z);
    this.streamCity(pos.x, pos.z, forceImmediate);

    if (this.roadsPending) this.streamRoads(rix0, riz0, forceImmediate ? Infinity : performance.now() + ROAD_BUDGET_MS);
    if (this.theme?.grassTint) { const c = this.theme.grassTint(pos.x, pos.z); for (const g of [this.grass, this.grassFar]) (g.material as THREE.MeshStandardMaterial).color.setRGB(c[0], c[1], c[2]); }
    this.near.recenter(pos.x, pos.z, forceImmediate);
    this.mid.recenter(pos.x, pos.z, forceImmediate);
    this.tracks.recenter(pos.x, pos.z);
  }

  private chunkQueue: Array<{ ix: number; iz: number; dist: number; lod: 0 | 1 }> = [];
  private roadsPending = true;

  private queueChunks(cix0: number, ciz0: number): void {
    const rad = Math.ceil(STREAM_RADIUS_M / TERRAIN_CHUNK_SIZE);
    const needed = new Set<number>();
    this.chunkQueue.length = 0;
    this.job = null;
    for (let dz = -rad; dz <= rad; dz++) {
      for (let dx = -rad; dx <= rad; dx++) {
        const dist = Math.hypot(dx, dz);
        if (dist > rad + 0.25) continue;
        const ix = cix0 + dx, iz = ciz0 + dz, k = packKey(ix, iz);
        needed.add(k);
        const lod: 0 | 1 = dist <= 1.85 ? 0 : 1;
        if (this.terrainChunks.get(k)?.lod !== lod) this.chunkQueue.push({ ix, iz, dist, lod });
      }
    }
    this.chunkQueue.sort((a, b) => a.dist - b.dist);
    for (const [k, ch] of this.terrainChunks) {
      if (needed.has(k)) continue;
      this.disposeTerrainChunk(ch);
      this.terrainChunks.delete(k);
      this.propCache.delete(k);
      this.propsDirty = true;
    }
  }

  private roadJob: RoadJob | null = null;

  private streamRoads(rix0: number, riz0: number, deadline: number): void {
    const r = Math.ceil(ROAD_STREAM_RADIUS_M / ROAD_TILE_SIZE);
    const needed = new Set<number>();
    let missing = false;
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        const k = packKey(rix0 + dx, riz0 + dz);
        needed.add(k);
        if (this.roadTiles.has(k)) continue;
        if (missing) continue;
        if (this.roadJob?.key !== k) this.roadJob = this.startRoadJob(rix0 + dx, riz0 + dz);
        const tile = this.runRoadJob(this.roadJob, deadline);
        if (tile) { this.roadTiles.set(k, tile); this.roadJob = null; }
        missing = !tile || performance.now() > deadline;
      }
    }
    for (const [k, rt] of this.roadTiles) {
      if (needed.has(k)) continue;
      this.disposeRoadTile(rt);
      this.roadTiles.delete(k);
    }
    this.roadsPending = missing;
  }

  dispose(): void {
    this.disposed = true;
    this.near.dispose();
    this.mid.dispose();
    this.tracks.dispose();
    this.grass.geometry.dispose();
    this.grassFar.geometry.dispose();
    for (const ch of this.terrainChunks.values()) this.disposeTerrainChunk(ch);
    this.terrainChunks.clear();
    for (const rt of this.roadTiles.values()) this.disposeRoadTile(rt);
    this.roadTiles.clear();
    this.cityHouses?.dispose();
    this.traffic?.dispose();
    disposeRoadTextures();
    for (const s of this.squares.values()) { s.mesh?.geometry.dispose(); s.near?.traverse((o) => (o as THREE.Mesh).geometry?.dispose()); }
    for (const c of this.balconies.values()) c.mesh?.geometry.dispose();
    for (const g of this.ownedGeos) g.dispose();
    for (const m of this.ownedMats) m.dispose();
    for (const t of this.ownedTextures) t.dispose();
  }
}
