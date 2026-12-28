import type { SurfaceType } from '../physics/terramechanics';

/** Ground condition caused by the weather. Written once per frame by Weather, read by physics, effects and sound. */
export const GROUND = {
  /** 0 dry .. 1 soaked */
  wet: 0,
  /** 0..1 how full the puddles are; lags behind `wet` */
  puddle: 0,
  /** 0..1 fresh snow lying above `snowLine` */
  snow: 0,
  /** World height (m) above which precipitation falls and stays as snow */
  snowLine: 1e6,
  /** 0..1 rain and snowfall at the vehicle right now (sound, spray, wipers) */
  rain: 0,
  snowfall: 0,
  /** Time of day in the game, 0..24 */
  hour: 10
};

/** Share of dry traction left on a soaked surface. Clay and turf suffer, tarmac barely, sand binds when damp. */
export const WET_GRIP: Record<SurfaceType, number> = {
  asphalt: 0.84,
  packed_dirt: 0.60,
  grass: 0.60,
  forest_soil: 0.64,
  gravel: 0.90,
  rock: 0.74,
  mud: 0.84,
  soupy_bog: 0.94,
  sand: 1.05,
  snow: 0.90,
  water_bed: 1,
  ice: 0.75
};

/** 0 dry .. 1 soaked: the ground under a wheel, out of its own water (`local`, see NearBase.wet) and the rain. */
export function soaked(surface: SurfaceType, local: number | undefined): number | undefined {
  if (surface === 'mud') return local === undefined ? undefined : Math.min(1, local + GROUND.wet * 0.7);
  return GROUND.wet;
}

/** Grip left where fresh snow covers a firm surface. */
const SNOW_GRIP = 0.45;

/** Multiplier for the available traction (longitudinal and lateral) at world height `y`. 1 in dry weather. */
export function gripScale(surface: SurfaceType, y: number): number {
  if (GROUND.wet <= 0 && GROUND.snow <= 0) return 1;
  // The first drops on dust are already slippery, so grip falls faster than the surface soaks.
  const w = Math.min(1, GROUND.wet * 1.35);
  let g = 1 + (WET_GRIP[surface] - 1) * w;
  if (GROUND.snow > 0 && surface !== 'snow' && surface !== 'soupy_bog' && surface !== 'water_bed' && surface !== 'ice') {
    const t = Math.min(1, Math.max(0, (y - GROUND.snowLine + 60) / 120));
    g += (Math.min(g, SNOW_GRIP) - g) * t * GROUND.snow;
  }
  return g;
}
