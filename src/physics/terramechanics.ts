/**
 * Terramechanics & Tire-Soil Interaction Engine
 * Based on:
 *  - Bekker-Wong Pressure-Sinkage: p = (kc/b + kphi) * z^n
 *  - Janosi-Hanamoto Shear Stress: tau = (c + sigma * tan(phi)) * (1 - exp(-j/K))
 *  - Slip-Sinkage coupling in deformable soils (mud / loose sand)
 *  - Tire Pressure (PSI) contact-patch flotation physics
 */

export type SurfaceType = 'grass' | 'forest_soil' | 'asphalt' | 'packed_dirt' | 'gravel' | 'mud' | 'soupy_bog' | 'sand' | 'snow' | 'rock' | 'water_bed' | 'ice';

export interface SoilProfile {
  id: SurfaceType;
  labelTr: string;
  badgeColor: string;
  // Bekker-Wong pressure-sinkage parameters (kPa / m^n equivalent scaled for real pickup tires)
  kc: number;        // cohesive modulus (kN/m^(n+1))
  kphi: number;      // frictional modulus (kN/m^(n+2))
  n: number;         // sinkage exponent
  maxSinkage: number;// physical hardpan limit (m)
  // Janosi-Hanamoto shear parameters
  cohesionKPa: number;     // soil cohesion c (kPa)
  frictionAngleDeg: number;// internal friction angle phi (deg)
  shearModulusK: number;   // shear deformation modulus K (m)
  // Rigid / hybrid grip & resistance
  baseGripMu: number;        // peak friction coefficient on rigid/semi-rigid component
  lateralGripFactor: number; // lateral vs longitudinal traction ratio
  rollingResistBase: number; // baseline rolling resistance coeff
  bulldozingFactor: number;  // resistance per meter of sinkage
  suctionDrag: number;       // viscous mud drag when deeply sunk
  slipSinkageRate: number;   // how aggressively wheel spin digs deeper (m/s at full slip)
  deformable: boolean;       // leaves persistent ruts
  packs: number;             // 0..1 share of the sinking work an earlier wheel has already done for the next one
  packGrip: number;          // traction gained (< 0 lost) on a track that has been driven before
  wetSoft: number;           // 0..1 bearing strength lost when soaked through
  caked: number;             // 0..1 grip a tread full of mud loses here
  particleColor: number;
}

export const SOIL_PROFILES: Record<SurfaceType, SoilProfile> = {
  asphalt: {
    id: 'asphalt',
    labelTr: 'ASFALT',
    badgeColor: '#64748b',
    kc: 900,
    kphi: 28000,
    n: 1.0,
    maxSinkage: 0.002,
    cohesionKPa: 45,
    frictionAngleDeg: 40,
    shearModulusK: 0.015,
    baseGripMu: 0.94,
    lateralGripFactor: 1.0,
    rollingResistBase: 0.015,
    bulldozingFactor: 0.15,
    suctionDrag: 0,
    slipSinkageRate: 0,
    deformable: false,
    packs: 0,
    packGrip: 0,
    wetSoft: 0,
    caked: 0.24,
    particleColor: 0x64748b
  },
  packed_dirt: {
    id: 'packed_dirt',
    labelTr: 'SERT TOPRAK',
    badgeColor: '#a16207',
    kc: 450,
    kphi: 14500,
    n: 0.95,
    maxSinkage: 0.018,
    cohesionKPa: 22,
    frictionAngleDeg: 35,
    shearModulusK: 0.025,
    baseGripMu: 0.88,
    lateralGripFactor: 0.92,
    rollingResistBase: 0.026,
    bulldozingFactor: 0.55,
    suctionDrag: 0,
    slipSinkageRate: 0.004,
    deformable: false,
    packs: 0,
    packGrip: 0,
    wetSoft: 0.62,
    caked: 0.14,
    particleColor: 0x8b6b43
  },
  grass: {
    id: 'grass',
    labelTr: 'ÇİMEN / MERA',
    badgeColor: '#4d7c0f',
    kc: 90,
    kphi: 5200,
    n: 0.9,
    maxSinkage: 0.05,
    cohesionKPa: 14,
    frictionAngleDeg: 29,
    shearModulusK: 0.034,
    baseGripMu: 0.68,
    lateralGripFactor: 0.82,
    rollingResistBase: 0.042,
    bulldozingFactor: 0.9,
    suctionDrag: 0,
    slipSinkageRate: 0.03,
    deformable: false,
    packs: 0,
    packGrip: 0,
    wetSoft: 0.58,
    caked: 0.18,
    particleColor: 0x6b5a3a
  },
  forest_soil: {
    id: 'forest_soil',
    labelTr: 'ORMAN TOPRAĞI',
    badgeColor: '#854d0e',
    kc: 48,
    kphi: 2100,
    n: 0.95,
    maxSinkage: 0.10,
    cohesionKPa: 8,
    frictionAngleDeg: 29,
    shearModulusK: 0.045,
    baseGripMu: 0.62,
    lateralGripFactor: 0.74,
    rollingResistBase: 0.048,
    bulldozingFactor: 1.2,
    suctionDrag: 0,
    slipSinkageRate: 0.06,
    deformable: true,
    packs: 0.35,
    packGrip: 0.04,
    wetSoft: 0.36,
    caked: 0.14,
    particleColor: 0x5a4028
  },
  gravel: {
    id: 'gravel',
    labelTr: 'ÇAKIL / MICIR',
    badgeColor: '#94a3b8',
    kc: 120,
    kphi: 4800,
    n: 0.92,
    maxSinkage: 0.04,
    cohesionKPa: 5,
    frictionAngleDeg: 33,
    shearModulusK: 0.038,
    baseGripMu: 0.75,
    lateralGripFactor: 0.80,
    rollingResistBase: 0.038,
    bulldozingFactor: 0.95,
    suctionDrag: 0,
    slipSinkageRate: 0.015,
    deformable: false,
    packs: 0,
    packGrip: 0,
    wetSoft: 0.2,
    caked: 0.08,
    particleColor: 0x9c9588
  },
  mud: {
    id: 'mud',
    labelTr: 'DERİN ÇAMUR',
    badgeColor: '#5c3a21',
    kc: 28,
    kphi: 395,
    n: 0.78,
    maxSinkage: 0.25,
    cohesionKPa: 11.5,
    frictionAngleDeg: 18,
    shearModulusK: 0.068,
    baseGripMu: 0.48,
    lateralGripFactor: 0.58,
    rollingResistBase: 0.058,
    bulldozingFactor: 1.42,
    suctionDrag: 260,
    slipSinkageRate: 0.095,
    deformable: true,
    packs: 0.3,
    packGrip: -0.05,
    wetSoft: 0,
    caked: 0.2,
    particleColor: 0x3b2616
  },
  soupy_bog: {
    id: 'soupy_bog',
    labelTr: 'ÇOK CIVIK BATAKLIK',
    badgeColor: '#3b2412',
    kc: 24,
    kphi: 415,
    n: 1.25,
    maxSinkage: 0.40,
    cohesionKPa: 7.8,
    frictionAngleDeg: 13.5,
    shearModulusK: 0.088,
    baseGripMu: 0.36,
    lateralGripFactor: 0.46,
    rollingResistBase: 0.082,
    bulldozingFactor: 1.45,
    suctionDrag: 420,
    slipSinkageRate: 0.19,
    deformable: true,
    packs: 0.12,
    packGrip: -0.05,
    wetSoft: 0,
    caked: 0.16,
    particleColor: 0x26180d
  },
  sand: {
    id: 'sand',
    labelTr: 'YUMUŞAK KUM',
    badgeColor: '#eab308',
    kc: 8,
    kphi: 1150,
    n: 1.08,
    maxSinkage: 0.18,
    cohesionKPa: 1.4,
    frictionAngleDeg: 31,
    shearModulusK: 0.052,
    baseGripMu: 0.64,
    lateralGripFactor: 0.70,
    rollingResistBase: 0.052,
    bulldozingFactor: 2.35,
    suctionDrag: 35,
    slipSinkageRate: 0.11,
    deformable: true,
    packs: 0.5,
    packGrip: 0.1,
    wetSoft: 0,
    caked: 0.05,
    particleColor: 0xd9b36c
  },
  snow: {
    id: 'snow',
    labelTr: 'DERİN KAR',
    badgeColor: '#e2e8f0',
    kc: 14,
    kphi: 540,
    n: 1.45,
    maxSinkage: 0.30,
    cohesionKPa: 3.2,
    frictionAngleDeg: 19,
    shearModulusK: 0.058,
    baseGripMu: 0.42,
    lateralGripFactor: 0.50,
    rollingResistBase: 0.064,
    bulldozingFactor: 1.45,
    suctionDrag: 55,
    slipSinkageRate: 0.13,
    deformable: true,
    packs: 0.5,
    packGrip: 0.16,
    wetSoft: 0,
    caked: 0.08,
    particleColor: 0xf1f5f9
  },
  rock: {
    id: 'rock',
    labelTr: 'KAYA / TAŞ',
    badgeColor: '#64748b',
    kc: 800,
    kphi: 12000,
    n: 1.0,
    maxSinkage: 0.003,
    cohesionKPa: 80,
    frictionAngleDeg: 43,
    shearModulusK: 0.012,
    baseGripMu: 1.0,
    lateralGripFactor: 0.94,
    rollingResistBase: 0.018,
    bulldozingFactor: 0.1,
    suctionDrag: 0,
    slipSinkageRate: 0,
    deformable: false,
    packs: 0,
    packGrip: 0,
    wetSoft: 0,
    caked: 0.24,
    particleColor: 0x7a7f85
  },
  ice: {
    id: 'ice',
    labelTr: 'BUZ',
    badgeColor: '#7dd3fc',
    kc: 900,
    kphi: 28000,
    n: 1.0,
    maxSinkage: 0.002,
    cohesionKPa: 45,
    frictionAngleDeg: 40,
    shearModulusK: 0.015,
    baseGripMu: 0.21,
    lateralGripFactor: 0.90,
    rollingResistBase: 0.013,
    bulldozingFactor: 0,
    suctionDrag: 0,
    slipSinkageRate: 0,
    deformable: false,
    packs: 0,
    packGrip: 0,
    wetSoft: 0,
    caked: 0.05,
    particleColor: 0xdcecf6
  },
  water_bed: {
    id: 'water_bed',
    labelTr: 'NEHİR YATAĞI',
    badgeColor: '#0284c7',
    kc: 40,
    kphi: 520,
    n: 0.85,
    maxSinkage: 0.09,
    cohesionKPa: 5.5,
    frictionAngleDeg: 22,
    shearModulusK: 0.05,
    baseGripMu: 0.56,
    lateralGripFactor: 0.68,
    rollingResistBase: 0.055,
    bulldozingFactor: 1.25,
    suctionDrag: 110,
    slipSinkageRate: 0.04,
    deformable: false,
    packs: 0,
    packGrip: 0,
    wetSoft: 0,
    caked: 0.1,
    particleColor: 0x7dd3fc
  }
};

/** Mud that is not soaked is this much stiffer. */
const DRY_MUD = 0.15;
/** How much less a quick wheel sinks into soft ground than a slow one. */
export const SOIL_TUNE = { hurry: 0.5 };
/** Drag of the soil thrown aside at speed, N per (m of sinkage x m/s) squared. */
const PLOUGH = 500;
/** Sideways hold of the soil beside a sunken wheel, against its resistance ahead. */
const SIDEWALL = 1.1;

export interface TireSoilInput {
  surface: SurfaceType;
  normalLoadN: number;       // Vertical normal force on tire (N)
  tireWidthM: number;        // Nominal tire width (m)
  tireRadiusM: number;       // Tire radius (m)
  tirePsi: number;           // 8..40 PSI
  wheelLinVel: number;       // wheel omega * radius (m/s)
  groundLongVel: number;     // contact patch longitudinal speed (m/s)
  groundLatVel: number;      // contact patch lateral speed (m/s)
  latSlip?: number;          // lagged slip angle (rad); the geometric one when missing
  prevSinkage: number;       // current dynamic rut/sinkage under wheel (m)
  priorRut?: number;         // rut an earlier wheel already left here (m)
  layerM?: number;           // thickness of the loose layer (m); unlimited when missing
  /** 0 dry .. 1 soaked soil (see world/groundWetness); missing = as the profile describes it */
  soak?: number;
  /** 0..1 how full of mud the tread is */
  caked?: number;
  /** Weather: share of dry traction available (see world/groundWetness), default 1 */
  gripScale?: number;
  dt: number;
}

export interface TireSoilOutput {
  longForceN: number;
  latForceN: number;
  rollingResistN: number;
  sinkageM: number;
  slipRatio: number;         // -1..1 signed longitudinal slip
  maxTractionN: number;
  gripEfficiency: number;    // 0..1 indicator for HUD
  sideWallN?: number;        // part of the sideways hold that comes from the soil beside a sunken wheel
}

export function computeTireSoilForces(inp: TireSoilInput, out?: TireSoilOutput): TireSoilOutput {
  const res: TireSoilOutput = out ?? {
    longForceN: 0,
    latForceN: 0,
    rollingResistN: 0,
    sinkageM: 0,
    slipRatio: 0,
    maxTractionN: 0,
    gripEfficiency: 0
  };

  const soil = SOIL_PROFILES[inp.surface];
  // Firm ground under a thin layer stops the wheel before the soil itself would.
  const maxSink = Math.min(soil.maxSinkage, Math.max(0.004, inp.layerM ?? 1));
  const Fz = Math.max(0, inp.normalLoadN);
  if (Fz < 10) {
    res.longForceN = 0;
    res.latForceN = 0;
    res.rollingResistN = 0;
    res.sinkageM = Math.max(0, inp.prevSinkage - inp.dt * 0.4);
    res.slipRatio = 0;
    res.maxTractionN = 0;
    res.gripEfficiency = 0;
    res.sideWallN = 0;
    return res;
  }

  // Airing down tires (8..40 PSI) dramatically lengthens contact patch & widens footprint for flotation
  const psiNorm = Math.max(8, Math.min(40, inp.tirePsi));
  const psiFactor = 32 / psiNorm; // 4.0 at 8 PSI, 2.67 at 12 PSI, 1.0 at 32 PSI, 0.8 at 40 PSI
  const contactLength = Math.min(0.56, 0.21 * Math.pow(psiFactor, 0.62));
  const contactWidth = inp.tireWidthM * Math.min(1.24, Math.max(0.94, 1 + (psiFactor - 1) * 0.095));
  const contactArea = Math.max(0.035, contactLength * contactWidth);

  // Average ground contact pressure (kPa)
  const pressureKPa = (Fz / 1000) / contactArea;

  // Bekker-Wong static pressure-sinkage: p = (kc/b + kphi) * z^n => z = (p / (kc/b + kphi))^(1/n)
  const bekkerModulus = soil.kc / contactWidth + soil.kphi;
  const absGroundVel = Math.abs(inp.groundLongVel);
  const isSoupyBog = inp.surface === 'soupy_bog';
  const isMud = inp.surface === 'mud';
  // The profile of mud is that of a wet hole; drier it is stiffer. Everything else softens when soaked.
  const strength = isMud ? 1 + DRY_MUD * (1 - (inp.soak ?? 1)) : 1 - soil.wetSoft * (inp.soak ?? 0);

  // Crust-collapse mechanics for 'soupy_bog':
  // Below ~65 kPa (8-13 PSI flotation), organic bog crust holds tires around ~12-18 cm.
  // Above ~65 kPa (28-40 PSI), crust yields progressively so bearing capacity collapses (~28-40 cm),
  // with gradual thixotropic creep-collapse even while standing still or creeping slowly!
  let crustCollapse = 0;
  let intactStaticSink: number;
  let staticSinkage: number;
  if (isSoupyBog) {
    const uCrust = Math.max(0, Math.min(1, (pressureKPa - 56) / 40));
    crustCollapse = uCrust * uCrust * (3 - 2 * uCrust);

    intactStaticSink = Math.min(
      maxSink,
      Math.pow(Math.max(0, pressureKPa / Math.max(1, bekkerModulus)), 1 / soil.n)
    );
    const collapsedModulus = Math.max(1, bekkerModulus * (1 - 0.39 * crustCollapse));
    // Standing still or slow creeping above crust threshold causes gradual pore-water creep-collapse
    const slowCreepBoost = (crustCollapse * 0.032) / (1 + Math.abs(inp.groundLongVel) * 0.55);
    staticSinkage = Math.min(
      maxSink,
      Math.pow(Math.max(0, pressureKPa / collapsedModulus), 1 / soil.n) + slowCreepBoost
    );
  } else {
    staticSinkage = Math.min(
      maxSink,
      Math.pow(Math.max(0, pressureKPa / Math.max(1, bekkerModulus * strength)), 1 / soil.n)
    );
    // Soft ground needs time to give way: a quick wheel is gone before it has sunk in.
    if (soil.deformable) staticSinkage = Math.min(maxSink, staticSinkage * (1 - SOIL_TUNE.hurry * Math.max(0, absGroundVel - 2.5) / (absGroundVel + 4)));
    intactStaticSink = staticSinkage;
  }

  // Every pass over the same rut presses it a little deeper, by less each time (settles near 1.5x the first pass).
  const firstPass = staticSinkage;
  const prior = Math.min(inp.priorRut ?? 0, maxSink);
  if (soil.deformable && prior > 0.004) {
    staticSinkage = Math.min(maxSink, Math.cbrt(staticSinkage ** 3 + 0.7 * prior ** 3));
  }

  // Compute longitudinal slip ratio
  const vRef = Math.max(Math.abs(inp.wheelLinVel), Math.abs(inp.groundLongVel), 0.65);
  const rawSlip = (inp.wheelLinVel - inp.groundLongVel) / vRef;
  const slipRatio = Math.max(-1, Math.min(1, rawSlip));
  const absSlip = Math.abs(slipRatio);

  // Slip-sinkage coupling: spinning wheels past 0.30 slip in mud/bog/sand excavate deeper (timestep-independent O(dt))
  let sinkageM: number;
  if (soil.deformable) {
    const excessSlip = Math.max(0, absSlip - 0.30);
    // Digging rate grows with excess slip & wheel speed, strongly mitigated by airing down (8-14 PSI flotation!)
    const psiDigScale = Math.pow(psiNorm / 28, 1.25);
    const spinSpeedFactor = Math.min(2.6, Math.abs(inp.wheelLinVel) * 0.38 + (excessSlip > 0 ? 0.22 : 0));
    const bogDigBoost = isSoupyBog ? 1.15 + 0.55 * crustCollapse : 1.0;
    const digBonus = excessSlip * spinSpeedFactor * soil.slipSinkageRate * psiDigScale * bogDigBoost;
    const maxAllowedSink = Math.min(
      maxSink,
      staticSinkage + (isSoupyBog ? 0.12 : 0.10) * Math.max(0.42, psiDigScale)
    );
    // A wheel that spins without getting anywhere keeps digging past that, slower and slower, down to the hardpan.
    const stuck = Math.max(0, 1 - Math.abs(inp.groundLongVel) / 1.2);
    const slowDig = digBonus * 0.22 * stuck * Math.max(0, 1 - inp.prevSinkage / maxSink);

    // 1. Relax prevSinkage toward staticSinkage (fast crust contact, progressive creep-collapse above intact crust)
    let sinkRate: number;
    if (staticSinkage > inp.prevSinkage) {
      if (isSoupyBog && inp.prevSinkage >= intactStaticSink) {
        // Gradual creep-collapse zone above broken crust — sinks noticeably even at zero throttle!
        sinkRate = 0.65 + 1.15 * crustCollapse + Math.min(2.2, absSlip * 2.5);
      } else {
        sinkRate = 8.8;
      }
    } else {
      sinkRate = Math.min(2.2, Math.abs(inp.groundLongVel) * 0.42 + 0.40);
    }

    const baseSink =
      digBonus > 0 && inp.prevSinkage >= staticSinkage
        ? inp.prevSinkage
        : inp.prevSinkage + (staticSinkage - inp.prevSinkage) * Math.min(1, inp.dt * sinkRate);

    // 2. Add direct O(dt) slip-excavation increment clamped to maxAllowedSink
    sinkageM = baseSink + digBonus * inp.dt;
    if (sinkageM > maxAllowedSink) {
      sinkageM = Math.max(maxAllowedSink, Math.min(sinkageM, inp.prevSinkage + (slowDig > 0 ? slowDig : -0.35) * inp.dt));
    }
  } else {
    // Firm ground gives way only to a spinning wheel, which tears it up down to the hard layer.
    const dig = Math.max(0, absSlip - 0.35) * Math.min(2.6, Math.abs(inp.wheelLinVel) * 0.38) * soil.slipSinkageRate * (1 + 2 * soil.wetSoft * (inp.soak ?? 0));
    sinkageM = dig > 0 && inp.prevSinkage >= staticSinkage ? inp.prevSinkage + dig * inp.dt : inp.prevSinkage + (staticSinkage - inp.prevSinkage) * Math.min(1, inp.dt * 18);
  }

  // Rolling out onto firmer ground the wheel climbs the edge; it does not jump up to the new level.
  const top = inp.prevSinkage > maxSink ? Math.max(maxSink, inp.prevSinkage - inp.dt * (0.3 + absGroundVel * 0.45)) : maxSink;
  sinkageM = Math.max(0, Math.min(top, sinkageM));
  if (top > maxSink) sinkageM = top;

  // Janosi-Hanamoto shear stress for deformable soil + rigid friction blend
  const phiRad = (soil.frictionAngleDeg * Math.PI) / 180;
  const dvLong = inp.wheelLinVel - inp.groundLongVel;
  // Shear displacement j = absSlip * contactLength, with smooth low-speed carcass compliance limit
  // so stationary braked wheels on high-grip rock never induce high-frequency pitch chatter!
  const shearDisp = absSlip * contactLength * 1.45;
  const shearArg = Math.min(shearDisp / Math.max(0.008, soil.shearModulusK), Math.abs(dvLong) * 5.5);

  // Peak soil shear stress (kPa): c + sigma * tan(phi)
  const maxShearKPa = soil.cohesionKPa + pressureKPa * Math.tan(phiRad);
  const soilTractionN = maxShearKPa * 1000 * contactArea;

  // Rigid-tire friction limit (aired-down 8-15 PSI tires wrap around rocks & engage lugs in mud/bog/sand!)
  const conformBonus =
    inp.surface === 'rock'
      ? 1 + Math.max(-0.05, (32 - psiNorm) * 0.011)
      : isSoupyBog
        ? 1 + Math.max(-0.06, (32 - psiNorm) * 0.014)
        : inp.surface === 'sand' || isMud
          ? 1 + Math.max(-0.04, (32 - psiNorm) * 0.012)
          : 1 - Math.max(0, (24 - psiNorm) * 0.003);

  // Rubber grips less per newton the harder it is pressed: load transfer costs an axle grip.
  const loadSense = Math.max(0.55, Math.min(1.1, 1 - 0.1 * (Fz / 5500 - 1)));
  const rigidTractionN = Fz * soil.baseGripMu * conformBonus * loadSense;

  // Blend rigid & soil shear limit: soft surfaces are shear-limited; rock/dirt are friction-limited
  let maxTractionN = soil.deformable
    ? Math.min(rigidTractionN * 1.35, soilTractionN)
    : Math.min(rigidTractionN, soilTractionN * 1.2);

  maxTractionN *= inp.gripScale ?? 1;

  // Trodden snow and sand carry better, kneaded mud worse. Scaled so that one truck on fresh ground, whose rear wheels
  // run in the track of the front ones, has the same as ever; whoever follows in the track gains.
  const trodden = soil.deformable && prior > 0.004 ? Math.min(1, prior / Math.max(0.01, sinkageM)) : 0;
  maxTractionN *= (1 + soil.packGrip * trodden) / (1 + soil.packGrip * 0.4);

  // A tread full of mud is a slick; in the mud itself a clean one bites and a clogged one slips.
  const caked = inp.caked ?? 0;
  maxTractionN *= isMud || isSoupyBog ? 1 + soil.caked * (0.8 - caked) : 1 - soil.caked * Math.min(1, caked * 1.15);

  // Mud / soupy bog tread clogging penalty when spinning wildly past 0.55 slip
  if (isSoupyBog && absSlip > 0.55) {
    const clogLoss = 1 - (absSlip - 0.55) * 0.88;
    maxTractionN *= Math.max(0.48, clogLoss);
  } else if (isMud && absSlip > 0.55) {
    const clogLoss = 1 - (absSlip - 0.55) * 0.65;
    maxTractionN *= Math.max(0.54, clogLoss);
  }
  // Sand loses slight shear if spinning wildly past 0.45
  if (inp.surface === 'sand' && absSlip > 0.45) {
    maxTractionN *= Math.max(0.72, 1 - (absSlip - 0.45) * 0.38);
  }

  // Combined slip: spin and slide share one grip budget. Each direction's slip is scaled by its own stiffness, the
  // pair sets how much of the budget is used, and the force points where the tread is dragged.
  const latSlipAngle = inp.latSlip ?? Math.atan2(inp.groundLatVel, Math.max(1.2, Math.abs(inp.groundLongVel)));
  const firm = !soil.deformable;
  const latStiffness = isSoupyBog ? 2.6 : isMud ? 3.3 : inp.surface === 'sand' ? 4.2 : inp.surface === 'snow' ? 5.5 : 10.5;
  // Low PSI softens the sidewall on hard ground
  const sidewallFactor = firm ? Math.max(0.78, Math.min(1.02, 0.84 + (psiNorm - 8) * 0.0065)) : 1.0;
  const useX = Math.sign(dvLong) * shearArg;
  const useY = -Math.tan(Math.max(-1.3, Math.min(1.3, latSlipAngle))) * latStiffness * sidewallFactor;
  const used = Math.hypot(useX, useY);
  const janosi = used > 1e-6 ? (1 - Math.exp(-used)) / used : 1;
  // Past its peak a sliding tread loses grip on firm ground; loose ground piles up in front of it instead.
  const hard = inp.surface === 'asphalt' || inp.surface === 'rock' || inp.surface === 'packed_dirt';
  const slide = hard ? 1 - 0.17 * Math.max(0, Math.min(1, (Math.hypot(absSlip, latSlipAngle) - 0.22) / 0.6)) : 1;
  let sideWallN = 0;
  const longForceN = useX * janosi * maxTractionN * slide;
  let latForceN = useY * janosi * maxTractionN * slide * soil.lateralGripFactor * sidewallFactor;

  // Motion Resistance: tire hysteresis + Bekker compaction + bulldozing + nonlinear mud suction & slurry drag
  const psiHysteresis = 1 + Math.max(-0.08, (32 - psiNorm) * 0.018);
  // Soil an earlier wheel has already compacted costs no work a second time.
  const dragSink = staticSinkage > 1e-4 ? sinkageM * Math.min(1, firstPass / staticSinkage) : sinkageM;
  // The first wheel does most of the work; the share is balanced so that both axles together pay what they always did.
  // Standing still there is no track to follow yet, so pulling away costs nothing extra.
  const track = (1 - soil.packs * Math.pow(trodden, 1.6)) * (1 + (1 / (1 - soil.packs * 0.3) - 1) * Math.min(1, absGroundVel / 1.5));
  const plough = dragSink * dragSink * absGroundVel * absGroundVel * PLOUGH * (soil.deformable ? 1 : 0);
  const compactionResist = Fz * (soil.rollingResistBase * psiHysteresis + dragSink * soil.bulldozingFactor * track) + plough;
  // A sunken wheel that is pushed sideways has to shove the soil beside it out of the way.
  sideWallN = soil.deformable ? Fz * Math.min(0.42, sinkageM * soil.bulldozingFactor * SIDEWALL) : 0;
  latForceN -= Math.tanh(inp.groundLatVel / 0.6) * sideWallN;
  let suctionResist = 0;
  if (dragSink > 0.05 && soil.suctionDrag > 0) {
    const velScale = Math.min(2.2, absGroundVel * 0.85 + 0.35);
    const linearSuction = (dragSink - 0.05) * soil.suctionDrag * velScale;
    // Deep-immersion sidewall/hub viscous suction rises quadratically past 16 cm sinkage!
    const deepSub = Math.max(0, dragSink - 0.16);
    const deepSuction = (isSoupyBog || isMud) ? deepSub * deepSub * soil.suctionDrag * 16.0 * velScale : 0;
    // Hydrodynamic slurry bow-wave resistance when plowing through soupy mud at speed
    const slurryDrag = isSoupyBog
      ? dragSink * dragSink * 2400 * absGroundVel * (1 + 0.35 * absGroundVel)
      : isMud
        ? dragSink * dragSink * 900 * absGroundVel
        : 0;
    suctionResist = linearSuction + deepSuction + slurryDrag;
  }
  const rollingResistN = compactionResist + suctionResist;

  const gripEfficiency = Math.min(1, maxTractionN / Math.max(1, Fz * 0.95));

  res.longForceN = longForceN;
  res.latForceN = latForceN;
  res.rollingResistN = rollingResistN;
  res.sinkageM = sinkageM;
  res.slipRatio = slipRatio;
  res.maxTractionN = maxTractionN;
  res.gripEfficiency = gripEfficiency;
  res.sideWallN = sideWallN;
  return res;
}
