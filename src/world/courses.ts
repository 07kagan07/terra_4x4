import { CANYON_REGION, CanyonRegion } from './canyonRegion';
import { CanyonTrail, CANYON_SPAWNS } from './canyonTrail';
import { FOREST_REGION, ForestRegion } from './forestRegion';
import { ForestTrail, TRAIL_SPAWNS } from './forestTrail';
import { GLACIER_REGION, GlacierRegion } from './glacierRegion';
import { GlacierTrail, GLACIER_SPAWNS } from './glacierTrail';
import { RIVER_REGION, RiverRegion } from './riverRegion';
import { RiverTrail, RIVER_SPAWNS } from './riverTrail';
import { GRAND_SPAWNS } from './grandLand';
import { makeGrand } from './grandTrail';
import { regionSpawns } from './regionNet';
import type { TrailCourse } from './trailCourse';
import type { MapId } from './worldTypes';

export interface CourseInfo { label: string; /** `step` tells what is being laid; only a large map takes long enough for it */ make: (step?: (text: string) => Promise<void>) => TrailCourse | Promise<TrailCourse>; spawns: Array<[string, string]>; /** Roads in every direction instead of a timed lap */ region?: true }

/** Every course with a timed lap. The menu card of each is in index.html, the list of allowed maps in server/mpRoomRelay.mjs. */
export const COURSES: Partial<Record<MapId, CourseInfo>> = {
  orman_parkuru: { label: '🌲 Orman Parkuru', make: () => new ForestTrail(), spawns: TRAIL_SPAWNS },
  orman_bolgesi: { label: '🏕️ Orman Bölgesi', make: () => new ForestRegion(), spawns: regionSpawns(FOREST_REGION), region: true },
  kanyon_parkuru: { label: '🏜️ Kızıl Kanyon', make: () => new CanyonTrail(), spawns: CANYON_SPAWNS },
  kanyon_bolgesi: { label: '🏜️ Kanyon Bölgesi', make: () => new CanyonRegion(), spawns: regionSpawns(CANYON_REGION), region: true },
  buzul_parkuru: { label: '🏔️ Buzul Yaylası', make: () => new GlacierTrail(), spawns: GLACIER_SPAWNS },
  buzul_bolgesi: { label: '🏔️ Buzul Bölgesi', make: () => new GlacierRegion(), spawns: regionSpawns(GLACIER_REGION), region: true },
  nehir_parkuru: { label: '🌧️ Yağmur Vadisi', make: () => new RiverTrail(), spawns: RIVER_SPAWNS },
  nehir_bolgesi: { label: '🌧️ Vadi Bölgesi', make: () => new RiverRegion(), spawns: regionSpawns(RIVER_REGION), region: true },
  dort_diyar: { label: '🧭 Dört Diyar', make: (step) => makeGrand(step), spawns: GRAND_SPAWNS, region: true }
};
