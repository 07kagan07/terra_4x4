export type VehicleId = 'ranger' | 'amarok' | 'l200' | 'jimny';
/** Anything unknown (an older client, a damaged message) becomes the first truck. */
export const asVehicleId = (v: unknown): VehicleId => (v === 'amarok' || v === 'l200' || v === 'jimny' ? v : 'ranger');
export type DriveMode = '2H' | '4A' | '4H' | '4L';

export interface TorquePoint {
  rpm: number;
  torqueNm: number;
}

export interface VehicleSpec {
  id: VehicleId;
  make: string;
  model: string;
  displayName: string;
  /** for name plates and lists */
  shortName: string;
  defaultColor: string;
  // Dimensions (meters)
  length: number;
  width: number;
  height: number;
  wheelbase: number;
  trackFront: number;
  trackRear: number;
  frontOverhang: number;
  rearOverhang: number;
  groundClearance: number; // belly clearance (m)
  wadingDepth: number; // max safe wading depth (m)
  // Mass & inertia
  massKg: number;
  frontWeightBias: number; // fraction of mass on front axle (e.g., 0.56)
  cgHeight: number; // center of gravity height above ground (m)
  // Tires
  tireRadius: number; // meters
  tireWidth: number; // meters
  rimRadius: number; // meters
  // Suspension
  frontSpringStiffness: number; // N/m per wheel (IFS coilover)
  frontDamperComp: number; // N*s/m
  frontDamperReb: number; // N*s/m
  frontRestLength: number; // m
  frontMaxTravel: number; // m
  frontAntiRoll: number; // N/m
  rearSpringStiffness: number; // N/m per side at the leaf springs (beam axle)
  rearDamperComp: number;
  rearDamperReb: number;
  rearRestLength: number;
  rearMaxTravel: number;
  rearAntiRoll: number;
  // Engine
  idleRpm: number;
  redlineRpm: number;
  shiftUpRpm: number;
  shiftDownRpm: number;
  maxBoostBar: number;
  torqueCurve: TorquePoint[];
  engineBrakeNm: number; // friction + closed-throttle pumping at the redline
  // Transmission & Drivetrain
  gearRatios: number[]; // forward gears 1..N
  reverseRatio: number;
  finalDriveRatio: number;
  lowRangeRatio: number; // 4L reduction
  availableModes: DriveMode[];
  defaultMode: DriveMode;
  awdFrontSplit: number; // e.g., 0.40 for Amarok Torsen 40:60, 0.35 for Ranger 4A
  hasFrontLocker: boolean;
  hasRearLocker: boolean;
  hasEDL: boolean; // Electronic Diff Lock (brake-based traction control)
  maxSteerDeg: number;
  maxBrakeTorqueNm: number; // service brake torque of one axle side, front + rear together
  // --- dynamics ---
  brakeBiasFront: number;     // share of the brake torque on the front axle
  frontUnsprungKg: number;    // per wheel: wheel, tyre, brake, knuckle
  rearUnsprungKg: number;     // per side: wheel, tyre, brake and half of the beam axle
  rearSpringBase: number;     // leaf spring spacing / rear track (< 1: the axle rolls easily)
  frontRollCentre: number;    // m above the ground
  rearRollCentre: number;
  frontAntiDive: number;      // vertical link force per unit of brake force
  rearAntiSquat: number;
  bumpStopForceN: number;     // extra force of the rubber stops at full travel, per wheel
  engineInertia: number;      // kg m^2, crank + flywheel + converter pump
  naTorqueNm: number;         // what the engine gives before the turbo wakes up
  turboLagS: number;          // spool time around 2000 rpm
  stallRpm: number;           // converter stall speed at full torque
  stallTorqueRatio: number;
  shiftTimeS: number;
  coolingKwPerK: number;      // radiator + fan at walking speed
  steerRatio: number;         // steering wheel to road wheel
  winchStallN: number;
  winchLineSpeed: number;     // m/s without load
  frontShaftNm: number;       // what one half shaft carries before it starts to give way; the front ones have CV joints
  rearShaftNm: number;
}

export const VEHICLE_SPECS: Record<VehicleId, VehicleSpec> = {
  ranger: {
    id: 'ranger',
    make: 'Ford',
    model: 'Ranger XLT 2.2 TDCi 4×4 (2017)',
    displayName: 'Ford Ranger XLT 2.2 TDCi',
    shortName: 'Ford Ranger 2.2',
    defaultColor: '#c6ccd2',
    // Real 2017 T6.1 XLT 2.2 TDCi 4x4 (~2" suspension lift, wide negative-offset stance)
    length: 5.36,
    width: 1.90,
    height: 1.91,
    wheelbase: 3.22,
    trackFront: 1.76,
    trackRear: 1.76,
    frontOverhang: 0.91,
    rearOverhang: 1.23,
    groundClearance: 0.270,
    wadingDepth: 0.80,
    massKg: 2140,
    frontWeightBias: 0.55,
    cgHeight: 0.81,
    // 33" Mud-Terrain LT285/70R17 -> outer diameter ~844mm -> radius ~0.422m
    tireRadius: 0.422,
    tireWidth: 0.292,
    rimRadius: 0.224,
    // Tuned for 2140kg lifted 2017 Ranger IFS + solid rear leaf
    frontSpringStiffness: 32500,
    frontDamperComp: 2500,
    frontDamperReb: 4800,
    frontRestLength: 0.49,
    frontMaxTravel: 0.33,
    frontAntiRoll: 9000,
    rearSpringStiffness: 28500,
    rearDamperComp: 2300,
    rearDamperReb: 4600,
    rearRestLength: 0.52,
    rearMaxTravel: 0.36,
    rearAntiRoll: 0,
    // 2.2L Duratorq TDCi (160 PS / 118 kW, slightly tuned 405 Nm low-end grunt)
    idleRpm: 750,
    redlineRpm: 4500,
    shiftUpRpm: 3500,
    shiftDownRpm: 1500,
    maxBoostBar: 1.65,
    torqueCurve: [
      { rpm: 700, torqueNm: 185 },
      { rpm: 1000, torqueNm: 265 },
      { rpm: 1350, torqueNm: 365 },
      { rpm: 1500, torqueNm: 405 },
      { rpm: 2500, torqueNm: 405 },
      { rpm: 3000, torqueNm: 378 },
      { rpm: 3200, torqueNm: 352 },
      { rpm: 3800, torqueNm: 280 },
      { rpm: 4400, torqueNm: 195 }
    ],
    engineBrakeNm: 118,
    // Ford 6R80 6-speed automatic ratios
    gearRatios: [4.17, 2.34, 1.52, 1.14, 0.87, 0.69],
    reverseRatio: 3.40,
    finalDriveRatio: 3.73,
    lowRangeRatio: 2.48,
    availableModes: ['2H', '4H', '4L'],
    defaultMode: '4H',
    awdFrontSplit: 0.50,
    hasFrontLocker: false,
    hasRearLocker: true,
    hasEDL: true,
    maxSteerDeg: 35,
    maxBrakeTorqueNm: 5100,
    brakeBiasFront: 0.68,
    frontUnsprungKg: 52,
    rearUnsprungKg: 80,
    rearSpringBase: 0.64,
    frontRollCentre: 0.13,
    rearRollCentre: 0.46,
    frontAntiDive: 0.11,
    rearAntiSquat: 0.12,
    bumpStopForceN: 21000,
    engineInertia: 0.24,
    naTorqueNm: 205,
    turboLagS: 0.55,
    stallRpm: 2150,
    stallTorqueRatio: 1.85,
    shiftTimeS: 0.42,
    coolingKwPerK: 0.62,
    steerRatio: 17.7,
    winchStallN: 44000,
    winchLineSpeed: 0.65,
    frontShaftNm: 2800,
    rearShaftNm: 4300
  },
  amarok: {
    id: 'amarok',
    make: 'Volkswagen',
    model: 'Amarok V6 3.0 TDI 4MOTION',
    displayName: 'VW Amarok V6 4MOTION',
    shortName: 'VW Amarok V6',
    defaultColor: '#1d4d85',
    // Real Gen 1 Facelift V6 3.0 TDI 4MOTION specs (distinct shorter wheelbase & Torsen feel!)
    length: 5.25,
    width: 1.95,
    height: 1.84,
    wheelbase: 3.10,
    trackFront: 1.62,
    trackRear: 1.64,
    frontOverhang: 0.91,
    rearOverhang: 1.24,
    groundClearance: 0.217,
    wadingDepth: 0.65,
    massKg: 2180,
    frontWeightBias: 0.55,
    cgHeight: 0.75,
    // 255/60 R18 A/T -> radius ~0.395m
    tireRadius: 0.395,
    tireWidth: 0.265,
    rimRadius: 0.235,
    // Slightly tauter German road/trail balance with progressive rear leaf
    frontSpringStiffness: 36000,
    frontDamperComp: 2800,
    frontDamperReb: 5200,
    frontRestLength: 0.43,
    frontMaxTravel: 0.29,
    frontAntiRoll: 11000,
    rearSpringStiffness: 31000,
    rearDamperComp: 2500,
    rearDamperReb: 4900,
    rearRestLength: 0.46,
    rearMaxTravel: 0.33,
    rearAntiRoll: 0,
    // 3.0L V6 TDI: 580 Nm @ 1400-3000 rpm, 190 kW (258 PS) @ 3250 rpm — broader flat torque plateau!
    idleRpm: 750,
    redlineRpm: 4600,
    shiftUpRpm: 3550,
    shiftDownRpm: 1500,
    maxBoostBar: 1.95,
    torqueCurve: [
      { rpm: 700, torqueNm: 270 },
      { rpm: 1000, torqueNm: 410 },
      { rpm: 1400, torqueNm: 580 },
      { rpm: 2200, torqueNm: 580 },
      { rpm: 3000, torqueNm: 580 },
      { rpm: 3400, torqueNm: 545 },
      { rpm: 3900, torqueNm: 470 },
      { rpm: 4500, torqueNm: 340 }
    ],
    engineBrakeNm: 150,
    // ZF 8HP70 8-speed automatic ratios
    gearRatios: [4.714, 3.143, 2.106, 1.667, 1.285, 1.000, 0.839, 0.667],
    reverseRatio: 3.317,
    finalDriveRatio: 3.70,
    lowRangeRatio: 2.72,
    availableModes: ['2H', '4A', '4H', '4L'],
    defaultMode: '4A', // Iconic permanent Torsen 4MOTION default!
    awdFrontSplit: 0.40,
    hasFrontLocker: false, // Amarok has Rear Mechanical Diff Lock + Front Electronic EDL!
    hasRearLocker: true,
    hasEDL: true,
    maxSteerDeg: 36,
    maxBrakeTorqueNm: 5200,
    brakeBiasFront: 0.68,
    frontUnsprungKg: 50,
    rearUnsprungKg: 78,
    rearSpringBase: 0.66,
    frontRollCentre: 0.12,
    rearRollCentre: 0.42,
    frontAntiDive: 0.12,
    rearAntiSquat: 0.12,
    bumpStopForceN: 22000,
    engineInertia: 0.30,
    naTorqueNm: 330,
    turboLagS: 0.3,
    stallRpm: 2050,
    stallTorqueRatio: 1.75,
    shiftTimeS: 0.22,
    coolingKwPerK: 0.92,
    steerRatio: 16.2,
    winchStallN: 44000,
    winchLineSpeed: 0.65,
    frontShaftNm: 3400,
    rearShaftNm: 4500
  },
  l200: {
    id: 'l200',
    make: 'Mitsubishi',
    model: 'L200 2.2 DI-D Super Select 4WD-II (2019)',
    displayName: 'Mitsubishi L200 2.2 DI-D',
    shortName: 'Mitsubishi L200',
    defaultColor: '#c4581c',
    // Fifth generation facelift, double cab: narrow, short wheelbase, long tail, the tightest turning circle of the three
    length: 5.305,
    width: 1.815,
    height: 1.78,
    wheelbase: 3.00,
    trackFront: 1.52,
    trackRear: 1.515,
    frontOverhang: 0.88,
    rearOverhang: 1.425,
    groundClearance: 0.205,
    wadingDepth: 0.60,
    massKg: 1995,
    frontWeightBias: 0.56,
    cgHeight: 0.73,
    // 265/60 R18 A/T
    tireRadius: 0.388,
    tireWidth: 0.265,
    rimRadius: 0.233,
    // Comfortable front, plain leaf springs for a one-tonne load at the back: it hops when empty
    frontSpringStiffness: 30500,
    frontDamperComp: 2350,
    frontDamperReb: 4500,
    frontRestLength: 0.44,
    frontMaxTravel: 0.28,
    frontAntiRoll: 10000,
    rearSpringStiffness: 30000,
    rearDamperComp: 2200,
    rearDamperReb: 4300,
    rearRestLength: 0.45,
    rearMaxTravel: 0.32,
    rearAntiRoll: 0,
    // 4N14 2.2 DI-D: 150 PS at 3500 rpm, 400 Nm around 2000 rpm; light aluminium block, little below 1500 rpm
    idleRpm: 750,
    redlineRpm: 4500,
    shiftUpRpm: 3550,
    shiftDownRpm: 1500,
    maxBoostBar: 1.7,
    torqueCurve: [
      { rpm: 700, torqueNm: 165 },
      { rpm: 1000, torqueNm: 230 },
      { rpm: 1400, torqueNm: 330 },
      { rpm: 1750, torqueNm: 400 },
      { rpm: 2250, torqueNm: 400 },
      { rpm: 2750, torqueNm: 372 },
      { rpm: 3500, torqueNm: 301 },
      { rpm: 4000, torqueNm: 238 },
      { rpm: 4400, torqueNm: 175 }
    ],
    engineBrakeNm: 112,
    // Aisin 6-speed automatic
    gearRatios: [3.600, 2.090, 1.488, 1.000, 0.687, 0.580],
    reverseRatio: 3.732,
    finalDriveRatio: 3.917,
    lowRangeRatio: 2.566,
    // Super Select II: 2H, 4H (Torsen centre differential), 4HLc, 4LLc
    availableModes: ['2H', '4A', '4H', '4L'],
    defaultMode: '4A',
    awdFrontSplit: 0.40,
    hasFrontLocker: false,
    hasRearLocker: true,
    hasEDL: true,
    maxSteerDeg: 38,
    maxBrakeTorqueNm: 4700,
    brakeBiasFront: 0.69,
    frontUnsprungKg: 48,
    rearUnsprungKg: 76,
    rearSpringBase: 0.66,
    frontRollCentre: 0.12,
    rearRollCentre: 0.42,
    frontAntiDive: 0.11,
    rearAntiSquat: 0.12,
    bumpStopForceN: 20000,
    engineInertia: 0.21,
    naTorqueNm: 190,
    turboLagS: 0.5,
    stallRpm: 2150,
    stallTorqueRatio: 1.85,
    shiftTimeS: 0.38,
    coolingKwPerK: 0.60,
    steerRatio: 17.3,
    winchStallN: 44000,
    winchLineSpeed: 0.65,
    frontShaftNm: 2650,
    rearShaftNm: 3900
  },
  jimny: {
    id: 'jimny',
    make: 'Suzuki',
    model: 'Jimny 1.5 ALLGRIP PRO (2018)',
    displayName: 'Suzuki Jimny 1.5',
    shortName: 'Suzuki Jimny',
    defaultColor: '#c9cf3a',
    // Short, narrow and light: goes between the trees, has hardly any power and gets blown about by big ruts
    length: 3.645,
    width: 1.645,
    height: 1.725,
    wheelbase: 2.25,
    trackFront: 1.395,
    trackRear: 1.405,
    frontOverhang: 0.665,
    rearOverhang: 0.73,
    groundClearance: 0.21,
    // It comes with a snorkel: the small engine has no power left to pull through once it takes in water
    wadingDepth: 0.86,
    massKg: 1195,
    frontWeightBias: 0.53,
    cgHeight: 0.66,
    // 215/75 R15 A/T
    tireRadius: 0.352,
    tireWidth: 0.215,
    rimRadius: 0.193,
    // Coil springs all round with long travel
    frontSpringStiffness: 17500,
    frontDamperComp: 1500,
    frontDamperReb: 2800,
    frontRestLength: 0.42,
    frontMaxTravel: 0.28,
    frontAntiRoll: 5200,
    rearSpringStiffness: 16500,
    rearDamperComp: 1400,
    rearDamperReb: 2600,
    rearRestLength: 0.43,
    rearMaxTravel: 0.32,
    rearAntiRoll: 0,
    // K15B 1.5 petrol without a turbo: 102 PS at 6000 rpm, 130 Nm at 4000 rpm
    idleRpm: 750,
    redlineRpm: 6400,
    shiftUpRpm: 4600,
    shiftDownRpm: 2000,
    maxBoostBar: 0,
    torqueCurve: [
      { rpm: 700, torqueNm: 82 },
      { rpm: 1000, torqueNm: 98 },
      { rpm: 1500, torqueNm: 108 },
      { rpm: 2000, torqueNm: 115 },
      { rpm: 3000, torqueNm: 125 },
      { rpm: 4000, torqueNm: 130 },
      { rpm: 5000, torqueNm: 126 },
      { rpm: 6000, torqueNm: 119 },
      { rpm: 6400, torqueNm: 105 }
    ],
    engineBrakeNm: 58,
    // 4-speed automatic, transfer case with a low range of its own
    gearRatios: [2.875, 1.568, 1.000, 0.697],
    reverseRatio: 2.300,
    finalDriveRatio: 4.300,
    lowRangeRatio: 2.002,
    availableModes: ['2H', '4H', '4L'],
    defaultMode: '4H',
    awdFrontSplit: 0.50,
    hasFrontLocker: false,
    hasRearLocker: true,
    hasEDL: true,
    maxSteerDeg: 37,
    maxBrakeTorqueNm: 2700,
    brakeBiasFront: 0.68,
    frontUnsprungKg: 42,
    rearUnsprungKg: 46,
    rearSpringBase: 0.70,
    frontRollCentre: 0.24,
    rearRollCentre: 0.40,
    frontAntiDive: 0.12,
    rearAntiSquat: 0.14,
    bumpStopForceN: 12000,
    engineInertia: 0.11,
    naTorqueNm: 130,
    turboLagS: 0.1,
    stallRpm: 2300,
    stallTorqueRatio: 2.0,
    shiftTimeS: 0.42,
    coolingKwPerK: 0.42,
    steerRatio: 17.8,
    winchStallN: 30000,
    winchLineSpeed: 0.70,
    frontShaftNm: 1750,
    rearShaftNm: 2300
  }
};

export function sampleEngineTorque(spec: VehicleSpec, rpm: number): number {
  if (rpm >= spec.redlineRpm) return 0;
  const curve = spec.torqueCurve;
  let baseNm = 0;
  if (rpm <= curve[0].rpm) {
    baseNm = curve[0].torqueNm;
  } else {
    const last = curve[curve.length - 1];
    if (rpm >= last.rpm) {
      baseNm = Math.max(0, last.torqueNm * (1 - (rpm - last.rpm) / 600));
    } else {
      for (let i = 0; i < curve.length - 1; i++) {
        const a = curve[i];
        const b = curve[i + 1];
        if (rpm >= a.rpm && rpm <= b.rpm) {
          const t = (rpm - a.rpm) / (b.rpm - a.rpm);
          baseNm = a.torqueNm + (b.torqueNm - a.torqueNm) * t;
          break;
        }
      }
    }
  }
  // Smooth soft rev-limiter fuel-cut taper across [redlineRpm - 180, redlineRpm]
  const cutStart = spec.redlineRpm - 180;
  if (rpm > cutStart) {
    const u = Math.max(0, Math.min(1, (spec.redlineRpm - rpm) / 180));
    baseNm *= u * u * (3 - 2 * u);
  }
  return baseNm;
}
