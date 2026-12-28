import { ForestTrail, TRAIL_SPAWNS } from './forestTrail';

/** Placeholder until the course is laid out */
export class CanyonTrail extends ForestTrail {
  override readonly mapId = 'kanyon_parkuru' as const;
}

export const CANYON_SPAWNS = TRAIL_SPAWNS;
