import { clamp, PlanCurve, smooth, Surface } from './panelMesher';
import { KNEE, squeezer } from './jimnyShape';
import type { TruckShape } from './truckShape';
import type { VehicleSpec } from './specs';

/** Measures of the four-door Wrangler. Heights are metres above the ground, z from the centre of gravity. */
export const RB = {
  W: 0.775, grille: 0.640, sill: 0.545, belt: 1.225, roof: 1.785, nose: 1.930, tail: -2.290, cowl: 0.70,
  doorFront: 0.600, doorSplit: -0.430, doorRear: -1.150, flareX: 0.936, flareH: 1.045
} as const;

/** Half width seen from above: the doors are parallel, the engine bay narrows towards the grille. */
export const halfW = (z: number): number => (z <= 0.62 ? RB.W : RB.W - (RB.W - RB.grille) * Math.min(1, (z - 0.62) / (RB.nose - 0.62)) ** 1.15);
export const halfAt = (z: number, h: number): number =>
  halfW(z) - 0.010 * smooth(0.80, RB.sill, h) - (h > RB.belt - 0.03 ? 0.010 * smooth(RB.belt - 0.03, RB.belt, h) + 0.085 * Math.max(0, h - RB.belt) / 0.56 : 0);
/** Front edge of the door frames: the glass stands far more upright than on the pickups */
export const pillarZ = (h: number): number => 0.640 - 0.270 * ((h - RB.belt) / (RB.roof - RB.belt));

/** What the interior, the cockpit and the extras need to know of the body, in the wide measures of the shared cab. */
export function rubiconShape(spec: VehicleSpec): TruckShape {
  const f = squeezer('rubicon')!, k = f(KNEE + 1) - KNEE, wide = (h: number): number => KNEE + (halfAt(0, h) - 0.02 - KNEE) / k;
  const zR = -spec.wheelbase * spec.frontWeightBias, cabRear = -1.40;
  const side: Surface = (z, h, o) => { o[0] = wide(h); o[1] = h; o[2] = z; };
  const wsHalf = (h: number): number => wide(h) - 0.05;
  const glassFront: Surface = (x, h, o) => { o[0] = x; o[1] = h; o[2] = pillarZ(h) + 0.012 + 0.035 * (1 - Math.min(1, Math.abs(x) / wsHalf(h)) ** 2); };
  const glassRear: Surface = (x, h, o) => { o[0] = x; o[1] = h; o[2] = cabRear; };
  const flat = (h: number) => (): number => h;
  const top: Surface = (x, z, o) => { o[0] = x; o[1] = RB.roof; o[2] = z; };
  const hood: Surface = (x, z, o) => { o[0] = x; o[1] = 1.2; o[2] = z; };
  const plan = new PlanCurve([[0, RB.nose], [0.5, RB.nose], [RB.W, RB.nose - 0.3], [RB.W, 0], [RB.W, RB.tail + 0.2], [0.5, RB.tail], [0, RB.tail]]);
  return {
    id: spec.id, isRanger: false,
    // The shared dashboard is laid out from the front axle; here the windscreen stands 35 cm further behind it
    zF: 1.115, zR, tailLen: 0.7, cabEdge: flat(cabRear), inner: 0.815, plan, sill: 0.455, doorLow: RB.sill + 0.02, belt: flat(RB.belt), shoulder: flat(1.1),
    railH: RB.belt, roofH: RB.roof - 0.01, bedFloor: RB.roof + 0.10, hoodX: flat(0.7), hoodH: flat(1.2), topRoll: 0.05,
    doorFront: RB.doorFront, doorSplit: RB.doorSplit, doorRear: RB.doorRear, cabRear, bedFront: zR + 0.1, zA: pillarZ, zC: flat(cabRear), hb: RB.belt, hr: RB.roof,
    hub: spec.tireRadius, archR: 0.5, archH: 0.6, archN: 3, side, flank: side, wrap: () => side, tail: () => glassRear, cab: side, hood, roof: top, glassFront, glassRear,
    hoodFront: flat(RB.nose), hoodRear: flat(RB.cowl), wsHalf: (h) => wsHalf(clamp(h, RB.belt, RB.roof)), arch: () => []
  };
}
