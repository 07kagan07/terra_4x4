import type { CityTraffic } from './cityTraffic';
import type * as THREE from 'three';
import type { HeightQueryWorld } from '../physics/tireContactTypes';
import type { WinchAnchor, ProvingGroundSpawn } from './testBenchTerrain';

export type MapId = 'proving_ground' | 'konyaalti_feslikan' | 'orman_parkuru' | 'kanyon_parkuru' | 'buzul_parkuru' | 'nehir_parkuru' | 'orman_bolgesi' | 'kanyon_bolgesi' | 'buzul_bolgesi' | 'nehir_bolgesi' | 'dort_diyar';

export interface WorldBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface MapRoadPolyline {
  roadClass: number;
  halfWidth: number;
  pts: Float32Array;
}

export interface MapNavCheckpoint {
  id: string;
  nameTr: string;
  x: number;
  z: number;
  distKm: number;
  altM: number;
}

/** A road between two places of a region */
export interface NavWay {
  a: string;
  b: string;
  /** x and z in turn */
  pts: number[];
  /** The same road in pieces with their level, 1 easy .. 4 very hard */
  parts: Array<{ level: number; pts: number[] }>;
  /** Part of the truck this road asks for */
  need?: string;
  /** Closed until something has been repaired; null = always open */
  shut: (() => boolean) | null;
}

/** What the big map asks about a place, seen from above. `water` = level of the water, `forest` 0..1, the ground as in the world */
export interface MapSpot { height: number; water: number; paved: number; way: number; forest: number; dirt: number; grass: number; mud: number; sand: number; rock: number; snow: number; litter: number; wet: number; ice: number; salt: number; hard: number }
/** The land as the big map paints it */
export interface MapPicture {
  mapId: MapId;
  bounds: WorldBounds;
  at(x: number, z: number, slope: number, out: MapSpot): void;
  /** Side of a square of trees (m), and the trees in one: x, z, size, height of the foot in turn */
  chunk: number;
  trees(cx: number, cz: number): number[];
  /** Outlines of the town's houses in a rectangle; k as in CityJson */
  houses(x0: number, z0: number, x1: number, z1: number): Array<{ p: ArrayLike<number>; h: number; k: number }>;
  /** Everything that was built beside the roads */
  built: THREE.Object3D[];
}

export interface MapNavData {
  picture?: MapPicture;
  bounds: WorldBounds;
  routePts: Float32Array;
  roads: MapRoadPolyline[];
  checkpoints: MapNavCheckpoint[];
  coastline?: number[][];
  waterways?: Array<{ w: number; pts: number[] }>;
  /** A network of roads instead of one way */
  ways?: NavWay[];
}

export interface GameWorld extends HeightQueryWorld {
  readonly mapId: MapId;
  readonly group: THREE.Group;
  readonly spawns: Record<string, ProvingGroundSpawn>;
  readonly winchAnchors: WinchAnchor[];
  /** Where trucks are mended; every starting point if missing */
  readonly stations?: Record<string, ProvingGroundSpawn>;
  /** Is the ground kept in detail here, so that tracks can be pressed into it? Missing = everywhere */
  holdsTracks?(x: number, z: number): boolean;
  /** Lays the ground around a place anew after something was rebuilt */
  rebuildGround?(x: number, z: number): void;
  flushRutUpdates(): void;
  resetSoilDeformation(): void;
  updateStreaming?(pos: THREE.Vector3, forceImmediate?: boolean): void;
  updateWater?(timeSec: number, sunDir: THREE.Vector3): void;
  /** Solid things that somebody moves about */
  moving?: ReadonlyArray<import('../physics/tireContactTypes').Obstacle>;
  /** Changes what wheels find for a while: a hole in the ice, a river over its banks */
  patch?: ((x: number, z: number, s: import('../physics/tireContactTypes').GroundSample) => void) | null;
  /** Walls of the workshops */
  walls?: ReadonlyArray<import('../physics/tireContactTypes').Obstacle>;
  /** Moving cars of the town */
  readonly traffic?: CityTraffic | null;
  getMapNavData?(): MapNavData;
  dispose?(): void;
}
