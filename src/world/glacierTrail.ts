import { ForestTrail, TRAIL_SPAWNS } from './forestTrail';

/** Placeholder until the course is laid out */
export class GlacierTrail extends ForestTrail {
  override readonly mapId = 'buzul_parkuru' as const;
}

export const GLACIER_SPAWNS = TRAIL_SPAWNS;
