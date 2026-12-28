import { CanyonTrail, CANYON_SPAWNS } from './canyonTrail';
import { ForestRegion, REGION_SPAWNS } from './forestRegion';
import { ForestTrail, TRAIL_SPAWNS } from './forestTrail';
import { GlacierTrail, GLACIER_SPAWNS } from './glacierTrail';
import { RiverTrail, RIVER_SPAWNS } from './riverTrail';
import type { TrailCourse } from './trailCourse';
import type { MapId } from './worldTypes';

export interface CourseInfo { label: string; make: () => TrailCourse; spawns: Array<[string, string]>; /** Roads in every direction instead of a timed lap */ region?: true }

/** Every course with a timed lap. The menu card of each is in index.html, the list of allowed maps in server/mpRoomRelay.mjs. */
export const COURSES: Partial<Record<MapId, CourseInfo>> = {
  orman_parkuru: { label: '🌲 Orman Parkuru', make: () => new ForestTrail(), spawns: TRAIL_SPAWNS },
  orman_bolgesi: { label: '🏕️ Orman Bölgesi', make: () => new ForestRegion(), spawns: REGION_SPAWNS, region: true },
  kanyon_parkuru: { label: '🏜️ Kızıl Kanyon', make: () => new CanyonTrail(), spawns: CANYON_SPAWNS },
  buzul_parkuru: { label: '🏔️ Buzul Yaylası', make: () => new GlacierTrail(), spawns: GLACIER_SPAWNS },
  nehir_parkuru: { label: '🌧️ Yağmur Vadisi', make: () => new RiverTrail(), spawns: RIVER_SPAWNS }
};
