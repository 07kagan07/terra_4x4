import { ForestTrail, TRAIL_SPAWNS } from './forestTrail';

/** Placeholder until the course is laid out */
export class RiverTrail extends ForestTrail {
  override readonly mapId = 'nehir_parkuru' as const;
}

export const RIVER_SPAWNS = TRAIL_SPAWNS;
