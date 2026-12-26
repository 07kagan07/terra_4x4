import { RPM_POINTS, Truck, bakeCrank, bakeEngineLoop } from './bakeEngine';
import { LAYERS, LOOPS, SHOTS, SURFACES, bakeHorn, bakeSurface } from './bakeWorld';

export interface BakedSound {
  name: string;
  data: Float32Array[];
  /** engine loops only: exact rpm at playback rate 1 */
  rpm?: number;
}

/** 'world' = everything shared; a truck id = its engine, starter and horn. */
export type BakeSet = 'world' | Truck;

/** One closure per sound, so the caller can bake in a worker or in slices on the main thread. */
export function bakeJobs(set: BakeSet): Array<() => BakedSound[]> {
  const jobs: Array<() => BakedSound[]> = [];
  if (set !== 'world') {
    RPM_POINTS.forEach((rpm, i) => {
      for (const load of [0, 1] as const) jobs.push(() => { const e = bakeEngineLoop(set, rpm, load); return [{ name: `${set}:${i}:${load}`, data: e.data, rpm: e.rpm }]; });
    });
    jobs.push(() => [{ name: 'misfire', data: LOOPS.misfire() }]);
    jobs.push(() => [{ name: `${set}:crank`, data: [bakeCrank(set)] }, { name: `${set}:horn`, data: [bakeHorn(set)] }]);
    return jobs;
  }
  for (const k of Object.keys(LOOPS)) if (k !== 'misfire') jobs.push(() => [{ name: k, data: LOOPS[k]() }]);
  for (const k of Object.keys(SHOTS)) jobs.push(() => SHOTS[k]().map((x, i) => ({ name: `${k}${i}`, data: [x] })));
  for (const s of SURFACES) for (const l of LAYERS) jobs.push(() => [{ name: `${s}:${l}`, data: [bakeSurface(s, l)] }]);
  return jobs;
}
