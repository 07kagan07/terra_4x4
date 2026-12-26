import * as THREE from 'three';
import type { GroundTextures } from '../render/groundLayers';
import { createGroundMaterial, type NearUniforms } from '../render/groundMaterial';
import { FS_SUB, FineSoil, type SoilStyle } from './fineSoil';
import { SOIL_PROFILES, SurfaceType } from '../physics/terramechanics';
import { GroundSample } from '../physics/tireContactTypes';
import { WheelSoilStamp } from '../physics/soilDeformationTypes';

// ---------------------------------------------------------------------------
// Shared Soft-Soil Corridor Geometry Constants (Exact 4:1 Coarse Grid Match)
// ---------------------------------------------------------------------------

/**
 * Exact coarse-terrain grid alignment (120m / 180 seg = 2/3m per coarse cell):
 *   xMin = 22.0 (coarse ix = 123), xMax = 50.0 (coarse ix = 165) -> 42 coarse cells
 *   zMin = 12.0 (coarse iz = 108), zMax = 52.0 (coarse iz = 168) -> 60 coarse cells
 * Refined 4x -> 16.7 cm vertex spacing; wheels carve a further 4x finer displacement layer (FineSoil).
 */
export const SOIL_PATCH_BOUNDS = {
  xMin: 22.0,
  xMax: 60.0,
  zMin: 12.0,
  zMax: 52.0,
  coarseIx0: 168,
  coarseIx1: 225,
  coarseIz0: 153,
  coarseIz1: 213,
  refine: 4
} as const;

/** Lane 05A — Sticky Wet Clay Mud (Yapışkan Killi Çamur) */
export const LANE_05A_MUD = {
  xMin: 23.5,
  xMax: 30.5,
  cx: 27.0,
  halfW: 3.5,
  zMin: 15.5,
  zMax: 48.0
} as const;

/** Lane 05B — Ultra-Soupy Collapsing Bog (Çok Cıvık Bataklık) */
export const LANE_05B_BOG = {
  xMin: 32.0,
  xMax: 39.5,
  cx: 35.75,
  halfW: 3.75,
  zMin: 15.5,
  zMax: 48.0
} as const;

/** Lane 05C — Loose Deep Sand (Gevşek Derin Kum) */
export const LANE_05C_SAND = {
  xMin: 41.0,
  xMax: 48.0,
  cx: 44.5,
  halfW: 3.5,
  zMin: 15.5,
  zMax: 48.0
} as const;

/** Lane 05D — Deep Alpine Snow (Derin Kar Parkuru) */
export const LANE_05D_SNOW = {
  xMin: 49.5,
  xMax: 58.5,
  cx: 54.0,
  halfW: 4.5,
  zMin: 15.5,
  zMax: 48.0
} as const;

/** Standing water tables tucked just underneath undisturbed bog crust & clay bed */
export const MUD_WATER_LEVEL = -0.20;
export const BOG_WATER_LEVEL = -0.14;

/** Persistent 1024x1024 knobby tire-track coverage across the active proving ground + North Snowfield */
export const TRACK_MAP_BOUNDS = {
  xMin: -46.0,
  xMax: 64.0,
  zMin: -12.0,
  zMax: 84.0
} as const;

// Cell soil type enum stored in compact Uint8Array
const CELL_FIRM = 0;
const CELL_MUD = 1;
const CELL_BOG = 2;
const CELL_SAND = 3;
const CELL_CONCRETE = 4;
const CELL_SNOW = 5;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Shared concrete staging apron weight near z = 12..13.4 so the boundary
 * between coarse terrain and DeformableSoilPatch is mathematically seamless.
 */
export function evalStagingApronConcreteWeight(x: number, z: number): number {
  return (
    smoothstep(-43.8, -42.2, x) *
    smoothstep(60.0, 58.6, x) *
    smoothstep(-13.2, -11.6, z) *
    smoothstep(13.4, 12.2, z)
  );
}

/** Depth of the open snowfield relative to the snow lane */
export const FIELD_SNOW_DEPTH = 0.7;

export function evalSnowWeight(x: number, z: number): number {
  // North Alpine Snowfield spanning z in [52.0..89.5], x in [-89.5..+89.5]
  const north =
    smoothstep(51.5, 55.0, z) *
    smoothstep(90.0, 86.0, z) *
    smoothstep(-90.0, -84.0, x) *
    smoothstep(90.0, 84.0, x);
  // Smooth apron connecting Lane 05D Snow (x: 49.5..58.5, z: 48..55) into North Snowfield
  const laneLink =
    smoothstep(48.8, 50.8, x) *
    smoothstep(61.5, 58.2, x) *
    smoothstep(47.2, 50.0, z) *
    smoothstep(57.5, 53.5, z);
  // East expansion snowy drift shoulder (x in [60..88], z in [16..88])
  const eastDrift =
    smoothstep(59.2, 65.5, x) *
    smoothstep(90.0, 85.0, x) *
    smoothstep(13.5, 22.0, z) *
    smoothstep(90.0, 84.0, z);
  return Math.max(north, laneLink, eastDrift);
}

// ---------------------------------------------------------------------------
// Subsystem B: TireTrackTextureEngine (1024x1024 Persistent Lug & Mud Tracks)
// ---------------------------------------------------------------------------

interface TrackWheelSlot {
  active: boolean;
  lastX: number;
  lastZ: number;
  accumDist: number;
  spinAccum: number;
}

export class TireTrackTextureEngine {
  readonly width: number;
  readonly height: number;
  readonly minX = TRACK_MAP_BOUNDS.xMin;
  readonly maxX = TRACK_MAP_BOUNDS.xMax;
  readonly minZ = TRACK_MAP_BOUNDS.zMin;
  readonly maxZ = TRACK_MAP_BOUNDS.zMax;
  readonly spanX = this.maxX - this.minX; // 94m
  readonly spanZ = this.maxZ - this.minZ; // 66m
  readonly pxPerMeterX: number;
  readonly pxPerMeterZ: number;

  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly texture: THREE.CanvasTexture;
  /** Shader uniform: vec4(minX, minZ, 1/spanX, 1/spanZ) */
  readonly boundsUniform: THREE.Vector4;

  private dirty = false;
  private lastUploadMs = 0;
  private readonly minUploadIntervalMs = 75; // ~13 Hz max GPU upload -> eliminates mud-driving stalls!

  // 16 spatial wheel-tracking slots so up to 4 multiplayer vehicles in mud never thrash slots!
  private readonly slots: TrackWheelSlot[] = Array.from({ length: 16 }, () => ({
    active: false,
    lastX: 0,
    lastZ: 0,
    accumDist: 0,
    spinAccum: 0
  }));
  private nextSlotRoundRobin = 0;

  constructor() {
    const isMobile =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window);
    this.width = isMobile ? 512 : 1024;
    this.height = isMobile ? 512 : 1024;
    this.pxPerMeterX = this.width / this.spanX;
    this.pxPerMeterZ = this.height / this.spanZ;

    this.canvas = document.createElement('canvas');
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    this.ctx = this.canvas.getContext('2d', { alpha: false })!;

    this.boundsUniform = new THREE.Vector4(
      this.minX,
      this.minZ,
      1.0 / this.spanX,
      1.0 / this.spanZ
    );

    this.texture = new THREE.CanvasTexture(this.canvas);
    // flipY = false aligns canvas Y directly with +Z (v = (z - minZ) / spanZ) with zero flip math!
    this.texture.flipY = false;
    this.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.colorSpace = THREE.NoColorSpace;

    this.reset();
  }

  /**
   * Clears all persistent tire tracks and resets wheel-step accumulators.
   */
  reset(): void {
    this.ctx.globalCompositeOperation = 'source-over';
    this.ctx.fillStyle = '#000000';
    this.ctx.fillRect(0, 0, this.width, this.height);
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      s.active = false;
      s.accumDist = 0;
      s.spinAccum = 0;
    }
    this.dirty = true;
    this.texture.needsUpdate = true;
    this.lastUploadMs = performance.now();
  }

  private matchOrAllocateSlot(prevX: number, prevZ: number, x: number, z: number): TrackWheelSlot {
    let bestIdx = -1;
    let bestDistSq = 0.45 * 0.45; // Pickup wheels are >= 1.6m apart, so 0.45m matches uniquely!

    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (!s.active) continue;
      const dx = s.lastX - prevX;
      const dz = s.lastZ - prevZ;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = i;
      }
    }

    if (bestIdx >= 0) {
      return this.slots[bestIdx];
    }

    // Try an inactive slot first, otherwise round-robin recycle
    for (let i = 0; i < this.slots.length; i++) {
      if (!this.slots[i].active) {
        bestIdx = i;
        break;
      }
    }
    if (bestIdx < 0) {
      bestIdx = this.nextSlotRoundRobin;
      this.nextSlotRoundRobin = (this.nextSlotRoundRobin + 1) % this.slots.length;
    }

    const slot = this.slots[bestIdx];
    slot.active = true;
    slot.lastX = x;
    slot.lastZ = z;
    slot.accumDist = 0.08; // Allow immediate initial stamp on first touchdown
    slot.spinAccum = 0;
    return slot;
  }

  /**
   * Distance-stepped knobby KO2 / mud-terrain lug stamper.
   * Encodes:
   *  - R: crisp staggered tire lug imprint & track darkness
   *  - G: wet mud smear & mud carry-out onto dry concrete / dirt / sand
   *  - B: glossy wet mud / slurry sheen (drives shader roughness down to 0.08!)
   */
  stampTrack(stamp: WheelSoilStamp): void {
    if (stamp.normalLoadN < 120) return;
    if (
      stamp.x < this.minX + 0.3 ||
      stamp.x > this.maxX - 0.3 ||
      stamp.z < this.minZ + 0.3 ||
      stamp.z > this.maxZ - 0.3
    ) {
      return;
    }

    const slot = this.matchOrAllocateSlot(stamp.prevX, stamp.prevZ, stamp.x, stamp.z);
    const stepDx = stamp.x - stamp.prevX;
    const stepDz = stamp.z - stamp.prevZ;
    let stepDist = Math.hypot(stepDx, stepDz);
    if (stepDist > 1.2) {
      // Teleport / reset guard
      stepDist = 0;
    }

    const absSlip = Math.min(1.0, Math.abs(stamp.slipRatio));
    const absWheelSpeed = Math.abs(stamp.wheelSpeedMs);
    const isSpinningInPlace = absSlip > 0.25 && absWheelSpeed > 0.6;

    slot.accumDist += stepDist;
    if (isSpinningInPlace) {
      slot.spinAccum += absWheelSpeed * stamp.dt;
    }
    slot.lastX = stamp.x;
    slot.lastZ = stamp.z;

    if (slot.accumDist < 0.07 && slot.spinAccum < 0.085) {
      return;
    }

    // Compute RGB channel intensities based on surface, wheel slip, load, and mudCoat!
    const loadScale = clamp(stamp.normalLoadN / 3600, 0.38, 1.0);
    const coat = clamp(stamp.mudCoat, 0.0, 1.0);
    let r = 0;
    let g = 0;
    let b = 0;

    switch (stamp.surface) {
      case 'soupy_bog':
        r = 240;
        g = 248;
        b = 252;
        break;
      case 'mud':
        r = 218;
        g = 228;
        b = 216;
        break;
      case 'sand':
        r = 182;
        g = coat * 165;
        b = coat * 95;
        break;
      case 'snow':
        r = 195;
        g = coat * 110;
        b = 55;
        break;
      case 'packed_dirt':
      case 'gravel':
        r = 78 + absSlip * 72 + coat * 105;
        g = coat * 238;
        b = coat * 168;
        break;
      case 'rock':
        // Concrete apron & PSI calibration pad: dramatic dark wet mud carry-out prints!
        if (coat > 0.025) {
          r = 45 + coat * 185;
          g = coat * 246;
          b = coat * 204;
        } else if (absSlip > 0.42) {
          // Subtle rubber tire scuff under hard braking/burnout on concrete
          r = (absSlip - 0.42) * 145;
          g = 0;
          b = 0;
        } else {
          slot.accumDist = 0;
          slot.spinAccum = 0;
          return;
        }
        break;
      default:
        r = 140 + coat * 90;
        g = 120 + coat * 110;
        b = 180;
        break;
    }

    const rInt = clamp(Math.round(r * loadScale), 0, 255);
    const gInt = clamp(Math.round(g * loadScale), 0, 255);
    const bInt = clamp(Math.round(b * loadScale), 0, 255);
    if (rInt < 8 && gInt < 8 && bInt < 8) {
      slot.accumDist = 0;
      slot.spinAccum = 0;
      return;
    }

    // Normalize wheel forward direction
    let fx = stamp.fwdX;
    let fz = stamp.fwdZ;
    const fLen = Math.hypot(fx, fz);
    if (fLen > 1e-4) {
      fx /= fLen;
      fz /= fLen;
    } else {
      fx = 0;
      fz = 1;
    }

    // Interpolate along fast travel steps so high-speed sand/mud runs stay continuous
    const subStamps = stepDist > 0.14 ? Math.min(4, Math.ceil(stepDist / 0.075)) : 1;
    for (let s = 1; s <= subStamps; s++) {
      const frac = s / subStamps;
      const sx = subStamps === 1 ? stamp.x : stamp.prevX + stepDx * frac;
      const sz = subStamps === 1 ? stamp.z : stamp.prevZ + stepDz * frac;
      const spinPhase = stamp.spinAngle - (1.0 - frac) * 0.25;
      this.drawLugStamp(sx, sz, fx, fz, stamp.tireWidthM, spinPhase, rInt, gInt, bInt, absSlip);
    }

    slot.accumDist = 0;
    slot.spinAccum = 0;
    this.dirty = true;
  }

  private drawLugStamp(
    wx: number,
    wz: number,
    fx: number,
    fz: number,
    tireWidthM: number,
    spinAngle: number,
    rVal: number,
    gVal: number,
    bVal: number,
    absSlip: number
  ): void {
    const ctx = this.ctx;
    const halfW = Math.max(0.115, tireWidthM * 0.54);

    // Modulate staggered BFG KO2 / mud-terrain lug cleats directly with tire spinAngle!
    const sinPhase = Math.sin(spinAngle * 14.0);
    const cosPhase = Math.cos(spinAngle * 14.0);
    const lugStrength = 0.62 + 0.38 * Math.abs(sinPhase);

    // Per-channel MAX compositing ('lighten') preserves R, G, and B channels independently!
    ctx.save();
    ctx.globalCompositeOperation = 'lighten';

    // Map local meters -> canvas pixels with exact aspect-ratio correction at ANY steering angle:
    // Local +X = wheel lateral (-fz, fx); Local +Y = wheel forward (fx, fz)
    ctx.scale(this.pxPerMeterX, this.pxPerMeterZ);
    ctx.translate(wx - this.minX, wz - this.minZ);
    ctx.transform(-fz, fx, fx, fz, 0, 0);

    // 1. Continuous pressed contact base (soft wet smear + rut floor continuity)
    const rBase = Math.round(rVal * 0.38);
    const gBase = Math.round(gVal * 0.52);
    const bBase = Math.round(bVal * 0.68);
    const ribbonLen = 0.11 + absSlip * 0.045;
    ctx.fillStyle = `rgb(${rBase},${gBase},${bBase})`;
    ctx.fillRect(-halfW * 0.96, -ribbonLen * 0.5, halfW * 1.92, ribbonLen);

    // 2. Crisp staggered off-road chevron / KO2 shoulder & center tread lug cleats!
    const rLug = Math.min(255, Math.round(rVal * lugStrength));
    const gLug = Math.min(255, Math.round(gVal * (0.72 + 0.28 * lugStrength)));
    const bLug = Math.min(255, Math.round(bVal * (0.78 + 0.22 * lugStrength)));
    ctx.fillStyle = `rgb(${rLug},${gLug},${bLug})`;

    const lugLen = 0.042 + absSlip * 0.052;
    const staggerY = sinPhase >= 0 ? 0.022 : -0.022;
    const shoulderW = halfW * 0.58;

    // Left shoulder cleat (angled chevron bite)
    ctx.beginPath();
    ctx.moveTo(-halfW, -lugLen * 0.55 + staggerY);
    ctx.lineTo(-halfW + shoulderW, -lugLen * 0.28 + staggerY);
    ctx.lineTo(-halfW + shoulderW, lugLen * 0.55 + staggerY);
    ctx.lineTo(-halfW, lugLen * 0.28 + staggerY);
    ctx.closePath();
    ctx.fill();

    // Right shoulder cleat (staggered opposite phase)
    ctx.beginPath();
    ctx.moveTo(halfW, -lugLen * 0.55 - staggerY);
    ctx.lineTo(halfW - shoulderW, -lugLen * 0.28 - staggerY);
    ctx.lineTo(halfW - shoulderW, lugLen * 0.55 - staggerY);
    ctx.lineTo(halfW, lugLen * 0.28 - staggerY);
    ctx.closePath();
    ctx.fill();

    // Center interlocking tread lug block
    const centerShift = cosPhase >= 0 ? -halfW * 0.12 : halfW * 0.12;
    ctx.fillRect(centerShift - halfW * 0.24, -lugLen * 0.42 + staggerY * 0.35, halfW * 0.48, lugLen * 0.84);

    ctx.restore();
  }

  /**
   * Throttled GPU upload (zero work when clean; <= 40 Hz max upload on mobile & PC!).
   */
  flushTexture(nowMs: number): void {
    if (!this.dirty) return;
    if (nowMs - this.lastUploadMs < this.minUploadIntervalMs) return;
    this.texture.needsUpdate = true;
    this.lastUploadMs = nowMs;
    this.dirty = false;
  }
}

// ---------------------------------------------------------------------------
// Subsystem A: DeformableSoilPatch (mud / bog / sand / snow lanes)
// ---------------------------------------------------------------------------

export interface DeformableSoilMaterialDeps {
  ground: GroundTextures;
  trackEngine: TireTrackTextureEngine;
}

const GRID = 256; // side of the lookup textures, holds the 228 x 240 coarse cells
const CELL_SURFACE: SurfaceType[] = ['packed_dirt', 'mud', 'soupy_bog', 'sand', 'rock', 'snow'];
const CELL_STYLE: SoilStyle[] = [
  { heap: 0.2, bermMax: 0.02, wall: 1.6, band: 0.22, settle: 0.1 },
  { heap: 0.55, bermMax: 0.15, wall: 1.9, band: 0.21, settle: 0.06 },
  { heap: 0.5, bermMax: 0.15, wall: 1.5, band: 0.24, settle: 0.12 },
  { heap: 0.75, bermMax: 0.10, wall: 0.95, band: 0.27, settle: 0.15 },
  { heap: 0, bermMax: 0, wall: 2, band: 0.2, settle: 0 },
  { heap: 0.42, bermMax: 0.13, wall: 2.6, band: 0.3, settle: 0.17 }
];

/**
 * The four soft lanes: a static 16.7 cm height and biome grid with a 4.2 cm displacement layer (FineSoil) on top.
 * Physics and GPU read the same two grids, so ruts are exactly as deep as the wheels feel them.
 */
export class DeformableSoilPatch {
  readonly xMin = SOIL_PATCH_BOUNDS.xMin;
  readonly xMax = SOIL_PATCH_BOUNDS.xMax;
  readonly zMin = SOIL_PATCH_BOUNDS.zMin;
  readonly zMax = SOIL_PATCH_BOUNDS.zMax;
  readonly width = this.xMax - this.xMin;
  readonly depth = this.zMax - this.zMin;
  readonly nx = (SOIL_PATCH_BOUNDS.coarseIx1 - SOIL_PATCH_BOUNDS.coarseIx0) * SOIL_PATCH_BOUNDS.refine;
  readonly nz = (SOIL_PATCH_BOUNDS.coarseIz1 - SOIL_PATCH_BOUNDS.coarseIz0) * SOIL_PATCH_BOUNDS.refine;
  readonly dx = this.width / this.nx;
  readonly invDx = this.nx / this.width;

  readonly mesh: THREE.Group;
  private readonly fine: FineSoil;
  private readonly baseH = new Float32Array(GRID * GRID);
  private readonly soft = new Float32Array(GRID * GRID);
  private readonly slurry = new Float32Array(GRID * GRID);
  private readonly cellKind = new Uint8Array(GRID * GRID);
  private renderer: THREE.WebGLRenderer | null = null;
  private richStamps = false;
  private readonly pool: GroundSample[] = Array.from({ length: 16 }, () => ({
    height: 0, normal: new THREE.Vector3(0, 1, 0), surface: 'packed_dirt' as SurfaceType, waterDepth: 0, rutDepth: 0, soft: 0, disp: 0
  }));
  private poolIdx = 0;

  constructor(deps: DeformableSoilMaterialDeps) {
    const h = new Float32Array(GRID * GRID * 2);
    const a = new Uint8Array(GRID * GRID * 4), b = new Uint8Array(GRID * GRID * 4), x = new Uint8Array(GRID * GRID * 4);
    for (let iz = 0; iz <= this.nz; iz++) {
      for (let ix = 0; ix <= this.nx; ix++) {
        const i = iz * GRID + ix, o = i * 4;
        const c = this.evalInitialCell(this.xMin + ix * this.dx, this.zMin + iz * this.dx);
        this.baseH[i] = c.height;
        this.cellKind[i] = c.kind;
        const surface = CELL_SURFACE[c.kind];
        this.soft[i] = c.softMask > 0.02 ? SOIL_PROFILES[surface].maxSinkage * c.softMask : 0;
        this.slurry[i] = c.kind === CELL_BOG ? c.bogMask : 0;
        h[i * 2] = h[i * 2 + 1] = c.height;
        const k = (1 - c.snowMask) * 255;
        a[o] = c.wConc * k; a[o + 1] = c.wDirt * k; a[o + 3] = c.wMud * k;
        b[o] = c.wSand * k; b[o + 2] = c.snowMask * 255;
        x[o + 2] = c.initWet * 255; x[o + 3] = c.bogMask * 255;
      }
    }
    const tex = (data: Float32Array | Uint8Array, format: THREE.PixelFormat, type: THREE.TextureDataType) => {
      const t = new THREE.DataTexture(data, GRID, GRID, format, type);
      t.minFilter = t.magFilter = THREE.NearestFilter;
      t.needsUpdate = true;
      return t;
    };

    this.fine = new FineSoil(this.dx / FS_SUB, this.xMin, this.zMin, {
      heights: this.baseH,
      heightStep: 1,
      soft: this.soft,
      slurry: this.slurry,
      style: (wx, wz) => CELL_STYLE[this.cellKind[this.nearest(wx, wz)]],
      range: () => ({ x0: FS_SUB, z0: FS_SUB, x1: this.nx * FS_SUB, z1: this.nz * FS_SUB })
    });
    const near: NearUniforms = {
      ...this.fine.uniforms,
      uNO: { value: new THREE.Vector2(0, 0) },
      uNTex: { value: new THREE.Vector2(this.xMin, this.zMin) },
      uNH: { value: tex(h, THREE.RGFormat, THREE.FloatType) },
      uNA: { value: tex(a, THREE.RGBAFormat, THREE.UnsignedByteType) },
      uNB: { value: tex(b, THREE.RGBAFormat, THREE.UnsignedByteType) },
      uNX: { value: tex(x, THREE.RGBAFormat, THREE.UnsignedByteType) },
      uTread: { value: deps.trackEngine.texture },
      uNRect: { value: new THREE.Vector3() }
    };
    const tracks = { texture: deps.trackEngine.texture, bounds: deps.trackEngine.boundsUniform };

    const st = this.nx + 1, pos = new Float32Array(st * (this.nz + 1) * 3), idx = new Uint32Array(this.nx * this.nz * 6);
    for (let iz = 0, o = 0; iz <= this.nz; iz++) for (let ix = 0; ix <= this.nx; ix++) { pos[o++] = ix; pos[o++] = iz; o++; }
    for (let iz = 0, o = 0; iz < this.nz; iz++) {
      for (let ix = 0; ix < this.nx; ix++) {
        const v = iz * st + ix;
        idx[o++] = v; idx[o++] = v + st; idx[o++] = v + 1; idx[o++] = v + 1; idx[o++] = v + st; idx[o++] = v + st + 1;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(this.width / 2, 0, this.depth / 2), Math.hypot(this.width, this.depth) / 2 + 0.5);
    const coarse = new THREE.Mesh(geo, createGroundMaterial('soil', deps.ground, { near, tracks }));
    coarse.receiveShadow = true;
    coarse.onBeforeRender = (r) => { this.renderer = r; };

    this.mesh = new THREE.Group();
    this.mesh.position.set(this.xMin, 0, this.zMin);
    this.mesh.add(coarse, this.fine.createPatch(createGroundMaterial('soil', deps.ground, { near, tracks, fine: true })));
  }

  private softAt(u: number, v: number): number {
    const ix = Math.floor(u), iz = Math.floor(v), fx = u - ix, fz = v - iz, i = iz * GRID + ix, S = this.soft;
    return (S[i] * (1 - fx) + S[i + 1] * fx) * (1 - fz) + (S[i + GRID] * (1 - fx) + S[i + GRID + 1] * fx) * fz;
  }

  private nearest(x: number, z: number): number {
    const ix = clamp(Math.round((x - this.xMin) * this.invDx), 0, this.nx);
    const iz = clamp(Math.round((z - this.zMin) * this.invDx), 0, this.nz);
    return iz * GRID + ix;
  }

  private evalInitialCell(x: number, z: number): {
    height: number;
    kind: number;
    softMask: number;
    bogMask: number;
    snowMask: number;
    wConc: number;
    wDirt: number;
    wMud: number;
    wSand: number;
    initWet: number;
  } {
    // Lane 05A: Sticky Wet Clay Mud (x in [23.5, 30.5], z in [15.5, 48.0])
    const envMudX =
      smoothstep(LANE_05A_MUD.xMin - 0.35, LANE_05A_MUD.xMin + 0.65, x) *
      smoothstep(LANE_05A_MUD.xMax + 0.35, LANE_05A_MUD.xMax - 0.65, x);
    const envMudZ =
      smoothstep(LANE_05A_MUD.zMin - 0.6, LANE_05A_MUD.zMin + 1.8, z) *
      smoothstep(LANE_05A_MUD.zMax + 0.6, LANE_05A_MUD.zMax - 1.8, z);
    const mMud = envMudX * envMudZ;

    // Lane 05B: Ultra-Soupy Collapsing Bog (x in [32.0, 39.5], z in [15.5, 48.0])
    const envBogX =
      smoothstep(LANE_05B_BOG.xMin - 0.32, LANE_05B_BOG.xMin + 0.62, x) *
      smoothstep(LANE_05B_BOG.xMax + 0.32, LANE_05B_BOG.xMax - 0.62, x);
    const envBogZ =
      smoothstep(LANE_05B_BOG.zMin - 0.6, LANE_05B_BOG.zMin + 1.6, z) *
      smoothstep(LANE_05B_BOG.zMax + 0.6, LANE_05B_BOG.zMax - 1.6, z);
    const mBog = envBogX * envBogZ;

    // Lane 05C: Loose Deep Sand (x in [41.0, 48.0], z in [15.5, 48.0])
    const envSandX =
      smoothstep(LANE_05C_SAND.xMin - 0.35, LANE_05C_SAND.xMin + 0.65, x) *
      smoothstep(LANE_05C_SAND.xMax + 0.35, LANE_05C_SAND.xMax - 0.65, x);
    const envSandZ =
      smoothstep(LANE_05C_SAND.zMin - 0.6, LANE_05C_SAND.zMin + 1.8, z) *
      smoothstep(LANE_05C_SAND.zMax + 0.6, LANE_05C_SAND.zMax - 1.8, z);
    const mSand = envSandX * envSandZ;

    // Lane 05D: Deep Alpine Snow (x in [49.5, 58.5], z in [15.5, 48.0] + soft blend toward North snowfield!)
    const envSnowX =
      smoothstep(LANE_05D_SNOW.xMin - 0.45, LANE_05D_SNOW.xMin + 0.85, x) *
      smoothstep(LANE_05D_SNOW.xMax + 0.45, LANE_05D_SNOW.xMax - 0.85, x);
    const envSnowZ =
      smoothstep(LANE_05D_SNOW.zMin - 0.6, LANE_05D_SNOW.zMin + 1.8, z) *
      smoothstep(LANE_05D_SNOW.zMax + 1.8, LANE_05D_SNOW.zMax - 1.2, z);
    const mSnow = envSnowX * envSnowZ;

    // Sculpted natural basin contours
    let height = 0;
    if (mMud > 0) {
      const clayRipple =
        Math.sin(z * 0.58 + x * 0.42) * 0.018 +
        Math.cos(z * 0.31 - x * 0.78) * 0.014;
      // Damp sunken clay bed at ~ -0.075m (above -0.20m water table until tires carve deep ruts!)
      height += (-0.075 + clayRipple) * mMud;
    }
    if (mBog > 0) {
      // Thin wet mossy-peat bog crust hovering at -0.06m (just 8cm above -0.14m bog water table!)
      const peatHummock =
        Math.sin(z * 0.46 - x * 0.64) * 0.016 +
        Math.cos(z * 0.88 + x * 0.52) * 0.011;
      height += (-0.062 + peatHummock) * mBog;
    }
    if (mSand > 0) {
      // Soft wind-blown deep sand pit with gentle natural dunes/whoops
      const dunes =
        Math.sin((z - 16.0) * ((Math.PI * 2) / 6.0)) * 0.078 +
        Math.cos(x * 0.85 + z * 0.25) * 0.022;
      height += (-0.055 + dunes) * mSand;
    }
    if (mSnow > 0) {
      // Deep wind-drifted alpine snowpack (+8.5cm pillowy bank that collapses into blue-shadowed trenches!)
      const snowDrifts =
        Math.sin((z - 16.0) * ((Math.PI * 2) / 7.5)) * 0.048 +
        Math.cos(x * 0.72 - z * 0.33) * 0.024;
      height += (0.085 + snowDrifts) * mSnow;
    }

    // Visual biome weights (seamlessly match coarse terrain at z = 12..13.4 and banks!)
    let wConc = evalStagingApronConcreteWeight(x, z);
    const wMudTex = clamp(mMud + mBog, 0, 1);
    const wSandTex = clamp(mSand, 0, 1);
    // The lane's snow runs on into the open snowfield behind it.
    const field = evalSnowWeight(x, z);
    const snowMask = clamp(Math.max(mSnow, field), 0, 1);
    wConc *= (1 - wMudTex) * (1 - wSandTex) * (1 - snowMask);
    let wDirt = Math.max(0, 1.0 - Math.min(1, wConc + wMudTex + wSandTex));
    const sumW = Math.max(0.001, wConc + wDirt + wMudTex + wSandTex);
    wConc /= sumW;
    wDirt /= sumW;
    const wMudNorm = wMudTex / sumW;
    const wSandNorm = wSandTex / sumW;

    // Classify physical cell soil kind
    let kind = CELL_FIRM;
    let softMask = 0;
    if (mBog >= 0.14) {
      kind = CELL_BOG;
      softMask = smoothstep(0.10, 0.75, mBog);
    } else if (mMud >= 0.14) {
      kind = CELL_MUD;
      softMask = smoothstep(0.10, 0.75, mMud);
    } else if (snowMask >= 0.14) {
      kind = CELL_SNOW;
      softMask = Math.max(smoothstep(0.10, 0.72, mSnow), FIELD_SNOW_DEPTH * smoothstep(0.4, 0.95, field));
    } else if (mSand >= 0.14) {
      kind = CELL_SAND;
      softMask = smoothstep(0.10, 0.75, mSand);
    } else if (wConc > 0.5) {
      kind = CELL_CONCRETE;
      softMask = 0;
    }

    const initWet = clamp(mMud * 0.44 + mBog * 0.62, 0, 1);
    return {
      height,
      kind,
      softMask,
      bogMask: clamp(mBog, 0, 1),
      snowMask,
      wConc,
      wDirt,
      wMud: wMudNorm,
      wSand: wSandNorm,
      initWet
    };
  }

  /** Presses the tyre outline of the stamp into the lanes and heaps up what it displaces. */
  stampSoil(stamp: WheelSoilStamp): void {
    this.richStamps = true;
    const m = 0.9;
    if (stamp.x < this.xMin - m || stamp.x > this.xMax + m || stamp.z < this.zMin - m || stamp.z > this.zMax + m) return;
    this.fine.stamp(stamp);
  }

  /** For callers that only know a depth (carveRut); ignored once real wheel stamps arrive. */
  carveRutFallback(x: number, z: number, targetRutDepth: number): void {
    if (this.richStamps || targetRutDepth < 0.01) return;
    this.fine.stamp({
      x, z, prevX: x, prevZ: z, fwdX: 0, fwdZ: 1, tireWidthM: 0.275, normalLoadN: 5800, sinkageM: targetRutDepth,
      slipRatio: 0.2, wheelSpeedMs: 1.5, spinAngle: 0, surface: 'mud', mudCoat: 0.5, dt: 1 / 60
    });
  }

  /** Follows the wheels with the full-resolution mesh and uploads this frame's changes. */
  flushUpdates(): void {
    this.richStamps = false;
    this.fine.movePatch(0, 0, this.nx, this.nz);
    if (this.renderer) this.fine.upload(this.renderer);
  }

  /** Restores pristine undisturbed mud, bog crust, sand dunes and snow. */
  reset(): void {
    this.fine.clear();
  }

  /** Height, slope, rut and surface at a point of the lanes, on the drawn triangles; null outside of them. */
  sampleSoil(x: number, z: number, outNormal?: THREE.Vector3): GroundSample | null {
    if (x < this.xMin || x > this.xMax || z < this.zMin || z > this.zMax) return null;
    const u = Math.min((x - this.xMin) * this.invDx, this.nx - 1e-4), v = Math.min((z - this.zMin) * this.invDx, this.nz - 1e-4);
    const ix = Math.floor(u), iz = Math.floor(v), fx = u - ix, fz = v - iz, i = iz * GRID + ix, H = this.baseH;
    const h00 = H[i], h10 = H[i + 1], h01 = H[i + GRID], h11 = H[i + GRID + 1];
    const disp = this.fine.sample(x, z);
    const s = this.pool[(this.poolIdx = (this.poolIdx + 1) & 15)];
    s.height = disp + (fx + fz <= 1
      ? h00 + (h10 - h00) * fx + (h01 - h00) * fz
      : h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz));
    s.disp = disp;
    s.rutDepth = disp < 0 ? -disp : 0;
    s.soft = this.softAt(u, v);
    // Slope of the undisturbed bed; the solver reads rut shapes from the heights.
    const n = outNormal ?? s.normal;
    const gx = ((h10 - h00) * (1 - fz) + (h11 - h01) * fz) * this.invDx, gz = ((h01 - h00) * (1 - fx) + (h11 - h10) * fx) * this.invDx;
    const inv = 1 / Math.sqrt(gx * gx + 1 + gz * gz);
    n.set(-gx * inv, inv, -gz * inv);
    s.normal = n;
    const kind = this.cellKind[(fz >= 0.5 ? i + GRID : i) + (fx >= 0.5 ? 1 : 0)];
    s.surface = CELL_SURFACE[kind];
    const water = kind === CELL_BOG ? BOG_WATER_LEVEL : kind === CELL_MUD ? MUD_WATER_LEVEL : -1e3;
    s.waterDepth = Math.max(0, water - s.height);
    return s;
  }

  /** Undisturbed height (for anchoring props on the lane banks). */
  sampleBaseHeight(x: number, z: number): number {
    if (x < this.xMin || x > this.xMax || z < this.zMin || z > this.zMax) return 0;
    return this.baseH[this.nearest(x, z)];
  }
}
