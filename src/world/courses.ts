import { CanyonTrail, CANYON_SPAWNS } from './canyonTrail';
import { ForestTrail, TRAIL_SPAWNS } from './forestTrail';
import { GlacierTrail, GLACIER_SPAWNS } from './glacierTrail';
import { RiverTrail, RIVER_SPAWNS } from './riverTrail';
import type { TrailCourse } from './trailCourse';
import type { MapId } from './worldTypes';

export interface CourseInfo { label: string; make: () => TrailCourse; spawns: Array<[string, string]> }

/** Every course with a timed lap. The menu card of each is in index.html, the list of allowed maps in server/mpRoomRelay.mjs. */
export const COURSES: Partial<Record<MapId, CourseInfo>> = {
  orman_parkuru: { label: '🌲 Orman Parkuru', make: () => new ForestTrail(), spawns: TRAIL_SPAWNS },
  kanyon_parkuru: { label: '🏜️ Kızıl Kanyon', make: () => new CanyonTrail(), spawns: CANYON_SPAWNS },
  buzul_parkuru: { label: '🏔️ Buzul Yaylası', make: () => new GlacierTrail(), spawns: GLACIER_SPAWNS },
  nehir_parkuru: { label: '🌧️ Yağmur Vadisi', make: () => new RiverTrail(), spawns: RIVER_SPAWNS }
};
