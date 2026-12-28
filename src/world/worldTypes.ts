import type { CityTraffic } from './cityTraffic';
import type * as THREE from 'three';
import type { HeightQueryWorld } from '../physics/tireContactTypes';
import type { WinchAnchor, ProvingGroundSpawn } from './testBenchTerrain';

export type MapId = 'proving_ground' | 'konyaalti_feslikan' | 'orman_parkuru' | 'kanyon_parkuru' | 'buzul_parkuru' | 'nehir_parkuru';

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

export interface MapNavData {
  bounds: WorldBounds;
  routePts: Float32Array;
  roads: MapRoadPolyline[];
  checkpoints: MapNavCheckpoint[];
  coastline?: number[][];
  waterways?: Array<{ w: number; pts: number[] }>;
}

export interface GameWorld extends HeightQueryWorld {
  readonly mapId: MapId;
  readonly group: THREE.Group;
  readonly spawns: Record<string, ProvingGroundSpawn>;
  readonly winchAnchors: WinchAnchor[];
  flushRutUpdates(): void;
  resetSoilDeformation(): void;
  updateStreaming?(pos: THREE.Vector3, forceImmediate?: boolean): void;
  updateWater?(timeSec: number, sunDir: THREE.Vector3): void;
  /** Moving cars of the town */
  readonly traffic?: CityTraffic | null;
  getMapNavData?(): MapNavData;
  dispose?(): void;
}
