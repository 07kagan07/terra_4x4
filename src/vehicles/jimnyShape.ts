import { clamp, lerp, PlanCurve, smooth, Surface, V2 } from './panelMesher';
import type { TruckShape } from './truckShape';
import type { VehicleId, VehicleSpec } from './specs';

/** Measures of the short, upright off-roader. Heights are metres above the ground, z from the centre of gravity. */
export const J = {
  W: 0.735, sill: 0.42, belt: 1.09, roof: 1.695, nose: 1.60, tail: -1.72, doorFront: 0.50, doorRear: -0.55, archR: 0.40, archH: 0.44, archN: 3
} as const;

/** These cabs are narrower than those of the pickups. The shared interior is laid out for them and squeezed beyond the seats. */
export const KNEE = 0.55;
const SQUEEZE = 0.47;
const FACTOR: Partial<Record<VehicleId, number>> = { jimny: SQUEEZE, rubicon: 0.68 };
export const squeezer = (id: VehicleId): ((x: number) => number) | null => {
  const f = FACTOR[id];
  return f ? (x) => { const a = Math.abs(x); return a <= KNEE ? x : Math.sign(x) * (KNEE + (a - KNEE) * f); } : null;
};
const widen = (x: number): number => { const a = Math.abs(x); return a <= KNEE ? x : Math.sign(x) * (KNEE + (a - KNEE) / SQUEEZE); };

/** Half width of the body at a height */
export const halfAt = (h: number): number => (h <= J.belt ? J.W - 0.018 * smooth(0.62, 0.42, h) : J.W - 0.012 * smooth(J.belt, J.belt + 0.02, h) - (0.085 * (h - J.belt)) / 0.6);
const uOf = (h: number): number => (h - J.belt) / (J.roof - J.belt);
/** Front edge of the door pillar */
export const pillarZ = (h: number): number => 0.52 - 0.25 * uOf(h);

export function jimnyArch(hub: number, zc: number, grow: number, from: number, n = 30, to = from): V2[] {
  const rr = J.archR + grow, hh = J.archH + grow, N = J.archN;
  const zAt = (h: number): number => (h <= hub ? rr : rr * (1 - ((h - hub) / hh) ** N) ** (1 / N));
  const a0 = Math.atan2(Math.max(0, from - hub) / hh, zAt(from) / rr), a1 = Math.PI - Math.atan2(Math.max(0, to - hub) / hh, zAt(to) / rr), pts: V2[] = [];
  if (from < hub) pts.push([zc + rr, from]);
  for (let i = 0; i <= n; i++) {
    const t = lerp(a0, a1, i / n), c = Math.cos(t), s = Math.sin(t), k = (Math.abs(c) ** N + Math.abs(s) ** N) ** (-1 / N);
    pts.push([zc + c * k * rr, hub + s * k * hh]);
  }
  if (to < hub) pts.push([zc - rr, to]);
  return pts;
}

/** What the interior, the cockpit and the extras need to know of the body, in the wide measures of the shared cab. */
export function jimnyShape(spec: VehicleSpec): TruckShape {
  const zF = spec.wheelbase * (1 - spec.frontWeightBias), zR = -spec.wheelbase * spec.frontWeightBias, hub = spec.tireRadius;
  const cabRear = J.tail + 0.06, wide = (h: number): number => widen(halfAt(h) - 0.02);
  const side: Surface = (z, h, o) => { o[0] = wide(h); o[1] = h; o[2] = z; };
  const wsHalf = (h: number): number => wide(h) - 0.03;
  const glassFront: Surface = (x, h, o) => { o[0] = x; o[1] = h; o[2] = pillarZ(h) + 0.01 + 0.05 * (1 - Math.min(1, Math.abs(x) / wsHalf(h)) ** 2); };
  const glassRear: Surface = (x, h, o) => { o[0] = x; o[1] = h; o[2] = cabRear; };
  const flat = (h: number) => (): number => h;
  const top: Surface = (x, z, o) => { o[0] = x; o[1] = J.roof; o[2] = z; };
  const hood: Surface = (x, z, o) => { o[0] = x; o[1] = 1.03; o[2] = z; };
  const plan = new PlanCurve([[0, J.nose], [0.5, J.nose], [J.W, J.nose - 0.2], [J.W, 0], [J.W, J.tail + 0.2], [0.5, J.tail], [0, J.tail]]);
  return {
    id: spec.id, isRanger: false, zF, zR, tailLen: 0.5, cabEdge: flat(cabRear), inner: 0.80, plan, sill: J.sill, doorLow: J.sill + 0.05, belt: flat(J.belt), shoulder: flat(0.98),
    railH: J.belt, roofH: J.roof, bedFloor: J.roof + 0.07, hoodX: flat(0.7), hoodH: flat(1.03), topRoll: 0.05,
    doorFront: J.doorFront, doorSplit: J.doorRear, doorRear: cabRear + 0.12, cabRear, bedFront: zR + 0.1, zA: pillarZ, zC: flat(cabRear), hb: J.belt, hr: J.roof,
    hub, archR: J.archR, archH: J.archH, archN: J.archN, side, flank: side, wrap: () => side, tail: () => glassRear, cab: side, hood, roof: top, glassFront, glassRear,
    hoodFront: flat(J.nose), hoodRear: flat(0.55), wsHalf: (h) => wsHalf(clamp(h, J.belt, J.roof)), arch: (zc, grow, from, n, to) => jimnyArch(hub, zc, grow, from, n, to)
  };
}
