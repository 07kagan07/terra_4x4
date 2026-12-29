import * as THREE from 'three';
import { SurfaceType } from './terramechanics';
import { WheelSoilStamp } from './soilDeformationTypes';

/**
 * Shared contract between:
 *  - ProvingGroundTerrain (analytical millimeter-exact obstacle height queries)
 *  - VehiclePhysics (multi-ray radial tire footprint & carcass deflection solver)
 *  - DeformableTire + VehicleVisualRig (GPU vertex-deforming tire & mechanical suspension animation)
 */

export const TIRE_ARC_SAMPLES = 13; // Angular samples along lower tire arc from -66 deg (rear) to +66 deg (front)
export const TIRE_ARC_MAX_RAD = (66 * Math.PI) / 180;

export interface GroundSample {
  height: number;
  normal: THREE.Vector3;
  surface: SurfaceType;
  waterDepth: number;
  rutDepth: number;
  /** Deepest the soil can still be pressed below its undisturbed level here (m); missing or 0 = firm ground */
  soft?: number;
  /** Thickness of the loose layer over firm ground (m); missing = as deep as this kind of soil gets */
  layer?: number;
  /** Mud: 0 stiff clay .. 1 soup; missing = unknown */
  wet?: number;
  /** Signed displacement already in `height` (m): < 0 rut, > 0 heaped soil */
  disp?: number;
}

/**
 * Smooth (Catmull-Rom) read of a 13-sample arc profile; `t` runs 0..12. The tyre shader and the soil carver use the
 * same curve, so the drawn rubber and the ground pressed by it share one outline.
 */
export function sampleArc(a: ArrayLike<number>, t: number): number {
  const i = Math.min(TIRE_ARC_SAMPLES - 2, Math.max(0, Math.floor(t))), f = t - i;
  const p1 = a[i], p2 = a[i + 1], p0 = i > 0 ? a[i - 1] : p1, p3 = i < TIRE_ARC_SAMPLES - 2 ? a[i + 2] : p2;
  return p1 + 0.5 * f * (p2 - p0 + f * (2 * p0 - 5 * p1 + 4 * p2 - p3 + f * (3 * (p1 - p2) + p3 - p0)));
}

/** Solid upright object the chassis can hit: a trunk (`radius`) or a rotated box (`hx`/`hz` half extents). */
export interface Obstacle {
  x: number;
  z: number;
  yMin: number;
  yMax: number;
  radius: number;
  hx: number;
  hz: number;
  cos: number;
  sin: number;
  /** Set for things that move and give way (cars): speed (m/s), mass (kg), and the push of a hit (N s) waiting to be taken */
  vx?: number;
  vz?: number;
  mass?: number;
  jx?: number;
  jz?: number;
  jr?: number;
}

export interface HeightQueryWorld {
  readonly halfSize: number;
  readonly bounds?: { minX: number; maxX: number; minZ: number; maxZ: number };
  sampleGround(x: number, z: number, outNormal?: THREE.Vector3): GroundSample;
  carveRut(x: number, z: number, targetRutDepth: number): void;
  /** Rich volume-conserving soil collapse, raised mud berms & persistent tread imprints */
  stampWheelSoil?(stamp: WheelSoilStamp): void;
  /** A track too far away to dig, only to be seen */
  markTrack?(stamp: WheelSoilStamp): void;
  /** 0 = firm .. 1 and more: a bottomless hole that holds the wheels */
  mireAt?(x: number, z: number): number;
  /** 1 = wet clay on which only mud tyres find hold */
  slickAt?(x: number, z: number): number;
  /** Solid obstacles within a few metres of the vehicle */
  obstaclesNear?(x: number, z: number): ReadonlyArray<Obstacle>;
  /** Optional: horizontal speed of the water at a point (m/s), written into `out`; pushes on a wading truck. */
  waterFlowAt?(x: number, z: number, out: THREE.Vector3): void;
  /** Reset all dynamically carved ruts, berms & painted tire tracks */
  resetSoilDeformation?(): void;
}

export interface TireDeformationTelemetry {
  /** Radial compression depth (meters, >= 0) at each of the 13 lower-arc angles (-66° .. +66° relative to tire bottom) */
  arcIndents: Float32Array;
  /**
   * Signed distance (m) of the ground inside the round tyre along each arc ray, on the wheel's centre line and at its
   * left and right tread edge (+-0.38 widths). Negative = the ground is that far below the tread.
   */
  arcC?: Float32Array;
  arcL?: Float32Array;
  arcR?: Float32Array;
  /** Maximum radial tire squish at contact patch (meters) */
  maxDeflectionM: number;
  /** Average contact patch radial squish (meters) */
  avgDeflectionM: number;
  /** Sidewall outward bulge factor (0..1, scales with deflection & low PSI) */
  sidewallBulge: number;
  /** Contact patch longitudinal length (meters) */
  contactPatchLengthM: number;
  /** Effective loaded rolling radius (tireRadius - avgDeflectionM) */
  loadedRadiusM: number;
  /** Number of arc samples currently touching an obstacle/ground */
  contactCount: number;
}
