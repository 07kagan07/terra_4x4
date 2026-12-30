import { VehicleId, VehicleSpec } from './specs';
import { jimnyShape } from './jimnyShape';
import { rubiconShape } from './rubiconShape';
import { bump, clamp, curve, lerp, PlanCurve, pressed, smooth, Surface, V2, V3 } from './panelMesher';

/** Heights are metres above the ground at ride height; z is measured from the centre of gravity, x is left. */
export interface TruckShape {
  id: VehicleId;
  isRanger: boolean;
  zF: number;
  zR: number;
  /** rear axle to the tailgate face */
  tailLen: number;
  /** rear edge of the cab side; on the L200 it sweeps forward below the belt line (the "J-line") */
  cabEdge: (h: number) => number;
  /** half width of the inner skins */
  inner: number;
  plan: PlanCurve;
  /** heights */
  sill: number;
  doorLow: number;
  belt: (z: number) => number;
  shoulder: (z: number) => number;
  railH: number;
  roofH: number;
  bedFloor: number;
  /** hood/fender shut line seen from above and its height */
  hoodX: (z: number) => number;
  hoodH: (z: number) => number;
  topRoll: number;
  /** cab */
  doorFront: number;
  doorSplit: number;
  doorRear: number;
  cabRear: number;
  bedFront: number;
  zA: (h: number) => number;
  zC: (h: number) => number;
  hb: number;
  hr: number;
  /** wheel arches: opening half width, height above hub and squareness */
  hub: number;
  archR: number;
  archH: number;
  archN: number;
  /** side of the body at (z, height); continues over the fender top above the shoulder */
  side: Surface;
  /** door and bed sides: the same pressing without the fender crown */
  flank: Surface;
  /** the whole wrap at (arc length, height), offset outwards by `o` */
  wrap: (o?: (s: number, h: number) => number) => Surface;
  /** tail face: u is the signed distance from the centre, positive to the left */
  tail: (o?: (u: number, h: number) => number) => Surface;
  cab: Surface;
  hood: Surface;
  roof: Surface;
  glassFront: Surface;
  glassRear: Surface;
  hoodFront: (x: number) => number;
  hoodRear: (x: number) => number;
  wsHalf: (h: number) => number;
  arch: (zc: number, grow: number, from: number, n?: number, to?: number) => V2[];
}

export function truckShape(spec: VehicleSpec): TruckShape {
  if (spec.id === 'jimny') return jimnyShape(spec);
  if (spec.id === 'rubicon') return rubiconShape(spec);
  const R = spec.id === 'ranger';
  const H = spec.id === 'hilux';
  // The Hilux shares the bonnet lines of the narrow L200, 3 cm higher
  const M = spec.id === 'l200' || H, up = H ? 0.03 : 0, L2 = M && !H;
  const zF = spec.wheelbase * (1 - spec.frontWeightBias);
  const zR = -spec.wheelbase * spec.frontWeightBias;
  const nose = zF + spec.frontOverhang;
  const tail = zR - spec.rearOverhang;
  const hub = spec.tireRadius;
  const W = R ? 0.937 : H ? 0.898 : M ? 0.914 : 0.955;
  // Bonnet and shoulder curves are drawn for the Amarok's nose; a shorter truck slides along them
  const shift = (f: (z: number) => number): ((z: number) => number) => (M ? (z) => f(z + 2.305 - nose) + up : f);

  const plan = new PlanCurve(
    H
      ? [
          [0, nose - 0.050], [0.30, nose - 0.052], [0.57, nose - 0.072], [0.765, nose - 0.130], [0.868, nose - 0.27], [W, nose - 0.54],
          [W, zF], [W, 0.9], [W, 0.3], [W, -0.3], [W, -0.9], [W, zR], [W - 0.002, zR - 0.5], [W - 0.010, tail + 0.44],
          [W - 0.018, tail + 0.24], [W - 0.030, tail + 0.10], [0.79, tail + 0.075], [0.55, tail + 0.066], [0.28, tail + 0.064], [0, tail + 0.064]
        ]
      : R
      ? [
          [0, nose - 0.05], [0.28, nose - 0.05], [0.53, nose - 0.082], [0.76, nose - 0.155], [0.912, nose - 0.30], [W, nose - 0.52],
          [W, zF], [W, 1.0], [W, 0.4], [W, -0.3], [W, -1.0], [W, zR], [W - 0.002, zR - 0.5], [W - 0.012, tail + 0.44],
          [W - 0.022, tail + 0.24], [W - 0.034, tail + 0.105], [0.80, tail + 0.075], [0.55, tail + 0.064], [0.28, tail + 0.06], [0, tail + 0.06]
        ]
      : M
      ? [
          [0, nose - 0.040], [0.28, nose - 0.044], [0.54, nose - 0.074], [0.75, nose - 0.142], [0.885, nose - 0.285], [W, nose - 0.52],
          [W, zF], [W, 0.9], [W, 0.3], [W, -0.3], [W, -0.9], [W, zR], [W - 0.002, zR - 0.6], [W - 0.010, tail + 0.44],
          [W - 0.018, tail + 0.24], [W - 0.032, tail + 0.10], [0.80, tail + 0.075], [0.55, tail + 0.066], [0.28, tail + 0.064], [0, tail + 0.064]
        ]
      : [
          [0, nose - 0.045], [0.30, nose - 0.045], [0.58, nose - 0.062], [0.82, nose - 0.115], [0.945, nose - 0.27], [W, nose - 0.52],
          [W, zF], [W, 1.0], [W, 0.4], [W, -0.3], [W, -1.0], [W, zR], [W - 0.002, zR - 0.5], [W - 0.010, tail + 0.44],
          [W - 0.016, tail + 0.24], [W - 0.028, tail + 0.10], [0.83, tail + 0.075], [0.55, tail + 0.066], [0.28, tail + 0.064], [0, tail + 0.064]
        ]
  );

  const sill = R ? 0.47 : H ? 0.44 : M ? 0.41 : 0.415;
  const doorLow = sill + 0.095;
  const belt = R ? curve([[-3, 1.312], [-1.2, 1.300], [0, 1.284], [0.9, 1.262]]) : curve([[-3, 1.225 + up], [-1.2, 1.220 + up], [0, 1.208 + up], [0.9, 1.192 + up]]);
  const shoulder = R
    ? curve([[-2.9, 1.172], [-1.2, 1.160], [0.2, 1.146], [1.2, 1.132], [1.8, 1.104], [2.2, 1.058]])
    : M
    ? shift(curve([[-2.9, 1.098], [-1.2, 1.090], [0.2, 1.074], [1.2, 1.052], [1.8, 1.036], [2.2, 1.014]]))
    : curve([[-2.9, 1.085], [-1.2, 1.080], [0.2, 1.072], [1.2, 1.062], [1.8, 1.045], [2.2, 1.020]]);
  const hoodX = R
    ? curve([[0.80, 0.885], [0.95, 0.862], [1.15, 0.822], [1.45, 0.806], [1.85, 0.785], [2.12, 0.752], [2.3, 0.70]])
    : M
    ? (z: number): number => shift(curve([[0.80, 0.866], [0.95, 0.848], [1.15, 0.822], [1.45, 0.806], [1.85, 0.785], [2.12, 0.758], [2.3, 0.72]]))(z) - up
    : curve([[0.80, 0.905], [0.95, 0.885], [1.15, 0.862], [1.45, 0.852], [1.85, 0.835], [2.12, 0.805], [2.3, 0.76]]);
  const hoodH = R
    ? curve([[0.80, 1.268], [0.95, 1.266], [1.2, 1.255], [1.5, 1.232], [1.85, 1.192], [2.1, 1.148], [2.3, 1.100]])
    : M
    ? shift(curve([[0.80, 1.196], [0.95, 1.194], [1.2, 1.184], [1.5, 1.166], [1.85, 1.134], [2.1, 1.098], [2.3, 1.057]]))
    : curve([[0.80, 1.196], [0.95, 1.193], [1.2, 1.180], [1.5, 1.158], [1.85, 1.126], [2.1, 1.092], [2.3, 1.055]]);
  const topRoll = 0.17;
  const lip = 0.032;

  const archR = R ? 0.53 : H ? 0.500 : M ? 0.484 : 0.497;
  const archH = R ? 0.606 : H ? 0.575 : M ? 0.552 : 0.568;
  const archN = R ? 2.25 : H ? 2.45 : M ? 2.3 : 2.75;

  const doorFront = zF - (R ? 0.63 : 0.60);
  const doorSplit = R ? -0.185 : H ? -0.195 : M ? -0.265 : -0.205;
  const cabRear = zR + (R ? 0.605 : H ? 0.585 : M ? 0.43 : 0.60);
  const doorRear = cabRear + (L2 ? 0.185 : 0.155);
  const cabEdge = (h: number): number => cabRear + (L2 ? 0.15 * smooth(1.13, 0.80, h) : 0);
  const bedFront = cabRear - 0.032;
  const hb = R ? 1.272 : H ? 1.226 : M ? 1.198 : 1.200;
  const hr = R ? 1.842 : H ? 1.772 : M ? 1.736 : 1.772;
  const U = (h: number): number => (h - hb) / (hr - hb);
  const zA0 = zF - (R ? 0.455 : 0.435);
  const zA1 = zF - (R ? 1.075 : H ? 1.13 : M ? 1.10 : 1.03);
  const zA = (h: number): number => {
    const u = U(h);
    return lerp(zA0, zA1, u) + 0.055 * u * (1 - u);
  };
  const zC = (h: number): number => {
    const u = clamp(U(h), 0, 1.2);
    return cabRear + 0.020 * u + (H ? 0.085 : 0.05) * u * u;
  };

  // Pressed section of the body side, relative to the shoulder crease.
  const sec = R
    ? pressed([[-0.72, -0.105, 0.03], [-0.60, -0.046, 0.05], [-0.455, -0.006, 0.022], [-0.36, -0.036, 0.05], [-0.085, -0.026, 0.05], [0, 0.004, 0.010], [0.05, -0.014, 0.03], [0.16, -0.046, 0.05], [0.3, -0.10, 0.05]])
    : H
    ? pressed([[-0.72, -0.086, 0.03], [-0.60, -0.040, 0.05], [-0.47, -0.002, 0.03], [-0.36, -0.030, 0.06], [-0.115, -0.030, 0.045], [0, 0.009, 0.010], [0.05, -0.014, 0.025], [0.16, -0.044, 0.05], [0.3, -0.095, 0.05]])
    : M
    ? pressed([[-0.70, -0.078, 0.03], [-0.58, -0.034, 0.05], [-0.44, -0.004, 0.03], [-0.33, -0.022, 0.06], [-0.10, -0.018, 0.04], [0, 0.006, 0.008], [0.045, -0.014, 0.02], [0.15, -0.040, 0.05], [0.3, -0.09, 0.05]])
    : pressed([[-0.70, -0.090, 0.03], [-0.58, -0.038, 0.05], [-0.43, -0.006, 0.016], [-0.34, -0.030, 0.04], [-0.075, -0.021, 0.045], [0, 0.004, 0.009], [0.045, -0.014, 0.02], [0.15, -0.040, 0.05], [0.3, -0.09, 0.05]]);

  const archD = (z: number, h: number, zc: number): number => {
    const a = Math.abs(z - zc) / archR;
    const b = Math.max(0, h - hub) / archH;
    return ((a ** archN + b ** archN) ** (1 / archN) - 1) * (archR + archH) * 0.5;
  };
  const handles = [doorSplit + 0.155, doorRear + 0.165];
  const sideFeature = (z: number, h: number, w: number): number => {
    let x = 0;
    for (const zc of [zF, zR]) {
      const d = archD(z, h, zc);
      if (R || H) x += 0.012 * Math.exp(-((d - 0.10) ** 2) / 0.02) * smooth(0.02, -0.08, w);
    }
    for (const hz of handles) x -= 0.017 * Math.exp(-(((z - hz) / 0.062) ** 4) - ((h - (shoulder(hz) - 0.042)) / 0.026) ** 4);
    // Long blade pressed into the doors between the arches
    if (H) {
      // One shallow pressing along the lower doors
      x -= 0.010 * smooth(0.060, 0, Math.abs(h - (sill + 0.215 + (0.6 - z) * 0.018))) * smooth(0.85, 0.50, z) * smooth(doorRear, doorRear + 0.3, z);
    } else if (M) {
      // A single crease that climbs towards the rear wheel
      x -= 0.010 * smooth(0.062, 0.004, Math.abs(h - (sill + 0.215 + (0.6 - z) * 0.052))) * smooth(0.85, 0.55, z) * smooth(doorRear, doorRear + 0.3, z);
    } else if (R) {
      x -= 0.011 * smooth(0.060, 0.004, Math.abs(h - (sill + 0.30 - z * 0.030))) * smooth(0.95, 0.65, z) * smooth(-1.25, -0.9, z);
    } else {
      x -= 0.011 * smooth(0.058, 0.004, Math.abs(h - (sill + 0.225 + (0.5 - z) * 0.018))) * smooth(1.0, 0.7, z) * smooth(-1.35, -1.0, z);
    }
    return x;
  };

  const frontFace = R
    ? pressed([[0.38, -0.075, 0.02], [0.50, -0.022, 0.03], [0.60, 0.0, 0.03], [0.82, 0.0, 0.05], [0.96, -0.016, 0.06], [1.13, -0.064, 0.05], [1.24, -0.13, 0.05]])
    : H
    ? pressed([[0.36, -0.070, 0.02], [0.47, -0.016, 0.03], [0.59, 0.0, 0.03], [0.88, 0.0, 0.05], [0.96, -0.006, 0.05], [1.085, -0.036, 0.05], [1.19, -0.09, 0.05]])
    : pressed([[0.34, -0.070, 0.02], [0.45, -0.018, 0.03], [0.56, 0.0, 0.03], [0.80, 0.0, 0.05], [0.90, -0.008, 0.05], [1.05, -0.038, 0.05], [1.16, -0.09, 0.05]]);
  const rearFace = R
    ? pressed([[0.4, 0, 0.02], [0.8, 0.0, 0.05], [1.05, 0.004, 0.10], [1.32, -0.022, 0.05], [1.4, -0.03, 0.02]])
    : pressed([[0.4, 0, 0.02], [0.72, 0.0, 0.05], [0.98, 0.005, 0.10], [1.24, -0.018, 0.05], [1.32, -0.026, 0.02]]);

  const c4 = [0, 0, 0, 0];
  const sF0 = plan.sAtX(R ? 0.60 : M ? 0.64 : 0.68);
  const sF1 = plan.sAtZ(zF + 0.42);
  const sR0 = plan.sAtZ(tail + 0.36);
  const sR1 = plan.sAtX(0.80, true);
  const L = plan.length;

  const profile = (s: number, z: number, h: number): number => {
    const kf = 1 - smooth(sF0, sF1, s);
    const kr = smooth(sR0, sR1, s);
    const ks = 1 - kf - kr;
    let d = 0;
    if (ks > 0) {
      const w = h - shoulder(z);
      d += ks * (sec(w) + sideFeature(z, h, w));
    }
    if (kf > 0) d += kf * frontFace(h);
    if (kr > 0) d += kr * rearFace(h);
    return d;
  };

  const wrap =
    (o?: (s: number, h: number) => number): Surface =>
    (s, h, out) => {
      const a = Math.abs(s);
      plan.at(s, c4);
      const d = profile(a, c4[1], h) + (o ? o(a, h) : 0);
      const x = c4[0] + c4[2] * d;
      const z = c4[1] + c4[3] * d;
      out[0] = x;
      out[1] = h;
      out[2] = z;
    };
  const base = wrap();
  const tailFn =
    (o?: (u: number, h: number) => number): Surface =>
    (u, h, out) => {
      const w = Math.abs(u);
      plan.at(L - w, c4);
      const d = profile(L - w, c4[1], h) + (o ? o(u, h) : 0);
      const sg = u < 0 ? -1 : 1;
      out[0] = sg * (c4[0] + c4[2] * d);
      out[1] = h;
      out[2] = c4[1] + c4[3] * d;
    };

  const q: V3 = [0, 0, 0];
  const q2: V3 = [0, 0, 0];
  const flank: Surface = (z, h, out) => base(plan.sAtZ(z), h, out);
  /** Both bonnet and fenders roll down into the lamps at the front. */
  const noseDrop = (x: number, z: number): number => (R ? 0.040 : 0.026) * Math.exp(-Math.max(0, hoodFront(x) - z) / 0.045);
  const side: Surface = (z, h, out) => {
    const s = plan.sAtZ(z);
    const t1 = shoulder(z) + lip;
    // At the door the crown fades out so that the shut line stays flush
    const flat = smooth(doorFront + 0.17, doorFront + 0.015, z);
    if (h <= t1 || flat >= 1) {
      base(s, h, out);
      return;
    }
    // Fender crown: a cubic from the shoulder over to the hood shut line.
    const t = (h - t1) / topRoll;
    base(s, t1, q);
    base(s, t1 - 0.004, q2);
    const x1 = hoodX(z);
    const y1 = hoodH(z) - noseDrop(x1, z);
    const k0 = Math.max(0.03, (y1 - t1) * 1.5);
    const mx0 = ((q[0] - q2[0]) / 0.004) * k0;
    const my0 = k0;
    const k1 = Math.max(0.05, (q[0] - x1) * 1.25);
    const mx1 = -k1;
    const my1 = k1 * 0.16;
    const t2 = t * t;
    const t3 = t2 * t;
    const a = 2 * t3 - 3 * t2 + 1;
    const b = t3 - 2 * t2 + t;
    const c = 3 * t2 - 2 * t3;
    const d = t3 - t2;
    out[0] = a * q[0] + b * mx0 + c * x1 + d * mx1;
    out[1] = a * t1 + b * my0 + c * y1 + d * my1;
    out[2] = q[2];
    if (flat > 0) {
      const hh = Math.min(h, hb);
      base(s, hh, q);
      out[0] = lerp(out[0], q[0], flat);
      out[1] = lerp(out[1], hh, flat);
    }
  };

  const cabX = (z: number, h: number): number => {
    base(plan.sAtZ(z), hb, q);
    const u = U(h);
    return q[0] - 0.012 - 0.150 * u - 0.050 * u * u - 0.030 * Math.exp((u - 1) * 12) - 0.030 * smooth(0.5, 1.15, z) * (1 - 0.3 * u) - 0.016 * smooth(-0.8, -1.25, z);
  };
  const cab: Surface = (z, h, out) => {
    const k = smooth(hb - 0.03, hb + 0.02, h);
    let x = 0;
    if (k < 1) {
      base(plan.sAtZ(z), Math.min(h, hb + 0.02), out);
      x += out[0] * (1 - k);
    }
    if (k > 0) x += cabX(z, h) * k;
    out[0] = x;
    out[1] = h;
    out[2] = z;
  };

  // Windscreen: height and half width follow the A-pillar, bowed forward in plan.
  const wsHalf = (h: number): number => cabX(zA(h), h) - 0.030;
  const glassFront: Surface = (x, h, out) => {
    const u = U(h);
    const w = wsHalf(h);
    const a = Math.min(1.1, Math.abs(x) / w);
    out[0] = x;
    out[1] = h;
    out[2] = zA(h) + 0.012 + lerp(0.185, 0.090, u) * (1 - a ** 2.3) + 0.02 * u * (1 - u);
  };
  const glassRear: Surface = (x, h, out) => {
    const w = cabX(zC(h), Math.max(h, hb)) - 0.03;
    out[0] = x;
    out[1] = h;
    out[2] = zC(h) - 0.014 - 0.030 * (1 - Math.min(1, Math.abs(x) / w) ** 2.4);
  };

  const hoodRear = (x: number): number => zA0 + 0.250 - 0.215 * Math.min(1, Math.abs(x) / 0.84) ** 2.2;
  const hoodFront = (x: number): number => {
    plan.at(plan.sAtX(Math.min(Math.abs(x), 0.82)), c4);
    return c4[1] - (R ? 0.066 : M ? 0.040 : 0.034);
  };
  const crown = R
    ? curve([[0.9, 0.034], [1.3, 0.050], [1.8, 0.050], [2.2, 0.030]])
    : curve([[0.9, 0.028], [1.3, 0.038], [1.8, 0.038], [2.2, 0.022]]);
  const hood: Surface = (x, z, out) => {
    const w = hoodX(z);
    const a = Math.min(1.05, Math.abs(x) / w);
    let h = hoodH(z) + crown(z) * (1 - a ** 2.4);
    const ax = Math.abs(x);
    const qd = Math.max(0, hoodFront(x) - z);
    if (H) {
      // Two broad shoulders with a valley between them that opens towards the glass
      const xb = lerp(0.52, 0.64, smooth(2.3, 1.1, z)), xi = lerp(0.20, 0.34, smooth(2.35, 1.1, z)), k = smooth(0.02, 0.26, qd);
      h += 0.020 * smooth(xb + 0.050, xb - 0.020, ax) * k;
      h -= 0.014 * smooth(xi + 0.075, xi - 0.070, ax) * smooth(0.02, 0.45, qd);
    } else if (R) {
      // Power bulge between two creases that close in towards the grille
      const xb = lerp(0.36, 0.50, smooth(2.25, 1.1, z));
      h += 0.021 * smooth(xb + 0.045, xb - 0.03, ax) * smooth(0.98, 1.25, z) * smooth(0.01, 0.30, qd);
      h -= 0.006 * bump(ax, xb + 0.06, 0.05);
      h -= 0.007 * bump(ax, 0, 0.16) * smooth(1.0, 1.3, z);
    } else {
      const xb = L2 ? lerp(0.40, 0.58, smooth(2.1, 1.0, z)) : lerp(0.50, 0.60, smooth(2.2, 1.0, z));
      h += 0.012 * smooth(xb + 0.034, xb - 0.022, ax) * smooth(0.0, 0.22, qd);
      h += 0.004 * bump(ax, xb - 0.02, 0.03);
    }
    h -= noseDrop(x, z);
    out[0] = x;
    out[1] = h;
    out[2] = z;
  };

  const roofEdge = cabX(-0.3, hr) - 0.006;
  const roof: Surface = (x, z, out) => {
    const a = Math.min(1.05, Math.abs(x) / roofEdge);
    glassFront(x, hr - 0.02, q);
    glassRear(x, hr - 0.01, q2);
    const f = Math.max(0, q[2] - z);
    const r = Math.max(0, z - q2[2]);
    let h = hr - 0.004 + 0.040 * (1 - a ** 2.6) * smooth(0, 0.40, f) * smooth(0, 0.5, r) + 0.010 * smooth(0, 0.3, f);
    h -= 0.022 * Math.exp(-f / 0.03) + 0.018 * Math.exp(-r / 0.03);
    if (!R) for (const c of [0.13, 0.36]) h -= 0.006 * bump(Math.abs(x), c, 0.022) * smooth(0.12, 0.25, f) * smooth(0.12, 0.25, r);
    else h -= 0.006 * bump(Math.abs(x), 0.40, 0.05) * smooth(0.1, 0.3, f) * smooth(0.1, 0.3, r);
    out[0] = x;
    out[1] = h;
    out[2] = z;
  };

  const arch = (zc: number, grow: number, from: number, n = 30, to = from): V2[] => {
    const rr = archR + grow;
    const hh = archH + grow;
    const zAt = (h: number): number => (h <= hub ? rr : rr * (1 - ((h - hub) / hh) ** archN) ** (1 / archN));
    const a0 = Math.atan2(Math.max(0, from - hub) / hh, zAt(from) / rr);
    const a1 = Math.PI - Math.atan2(Math.max(0, to - hub) / hh, zAt(to) / rr);
    const pts: V2[] = [];
    if (from < hub) pts.push([zc + rr, from]);
    for (let i = 0; i <= n; i++) {
      const t = lerp(a0, a1, i / n);
      const c = Math.cos(t);
      const s = Math.sin(t);
      const k = (Math.abs(c) ** archN + Math.abs(s) ** archN) ** (-1 / archN);
      pts.push([zc + c * k * rr, hub + s * k * hh]);
    }
    if (to < hub) pts.push([zc - rr, to]);
    return pts;
  };

  return {
    id: spec.id, isRanger: R, zF, zR, tailLen: spec.rearOverhang, cabEdge, inner: M ? 0.825 : 0.86, plan, sill, doorLow, belt, shoulder,
    railH: R ? 1.338 : H ? 1.292 : M ? 1.262 : 1.252,
    roofH: hr, bedFloor: R ? 0.80 : H ? 0.775 : 0.75, hoodX, hoodH, topRoll,
    doorFront, doorSplit, doorRear, cabRear, bedFront, zA, zC, hb, hr,
    hub, archR, archH, archN, side, flank, wrap, tail: tailFn, cab, hood, roof, glassFront, glassRear,
    hoodFront, hoodRear, wsHalf, arch
  };
}
