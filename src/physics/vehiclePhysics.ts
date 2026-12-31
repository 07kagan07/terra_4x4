import * as THREE from 'three';
import { DriveMode, VehicleSpec } from '../vehicles/specs';
import { AxleStress } from './axleStress';
import { gripScale, soaked } from '../world/groundWetness';
import { SOIL_PROFILES, computeTireSoilForces, SurfaceType, TireSoilInput, TireSoilOutput } from './terramechanics';
import { WheelSoilStamp } from './soilDeformationTypes';
import { repeatsOf, ROAD, type TreadKind } from '../vehicles/treads';
import {
  HeightQueryWorld,
  Obstacle,
  TIRE_ARC_SAMPLES,
  TireDeformationTelemetry
} from './tireContactTypes';
import { CarcassParams, WheelContact, ARC_FREE } from './wheelContact';
import { DriveRequest, Powertrain, WheelLoads } from './powertrain';
import type { WinchAnchor } from '../world/testBenchTerrain';

const GRAVITY = 9.81;
/** Travel share where the rubber bump stops start to touch. */
const BUMP_START = 0.6;
/** Damper compression speed above which the valves blow off (m/s) and the slope left after that. */
const DAMPER_KNEE = 0.45;
const DAMPER_BLOWOFF = 0.42;
/** Extra damping of a fully squeezed bump stop (N s/m). */
const STOP_DAMPING = 9000;

export interface RemoteVehicleCollider {
  id: string;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  velocity: THREE.Vector3;
  halfLength: number;
  halfWidth: number;
}

export interface ControlInput {
  throttle: number; // 0..1
  brake: number;    // 0..1
  steer: number;    // -1 (right) .. +1 (left)
  handbrake: boolean;
}

export interface WheelState {
  index: number;
  isFront: boolean;
  isLeft: boolean;
  localMount: THREE.Vector3;
  worldHubPos: THREE.Vector3;
  contactPoint: THREE.Vector3;
  contactNormal: THREE.Vector3;
  grounded: boolean;
  compression: number;      // meters (0..maxTravel)
  compressionRatio: number; // 0..1
  prevCompression: number;
  compVel: number;          // m/s (unsprung hub compression velocity along +up)
  steerAngle: number;       // rad
  spinAngle: number;        // rad (visual wheel rotation)
  omega: number;            // rad/s
  sinkage: number;          // meters
  slipRatio: number;        // -1..1
  gripEfficiency: number;   // 0..1
  normalForce: number;      // N (actual tire-ground normal load)
  longForce: number;        // N
  latForce: number;         // N
  surface: SurfaceType;
  waterDepth: number;       // m
  mudCoat: number;          // 0..1 tire mud coating (carries mud tracks onto dry concrete!)
  rutDepth: number;         // m (current local carved rut depth under this wheel from sampleGround)
  prevStampX: number;       // world X of previous soil stamp for continuous knobby tread tracks
  prevStampZ: number;       // world Z of previous soil stamp
  hasPrevStamp: boolean;    // false when airborne / reset
  brushLat: number;         // m, tread bristle deflection that holds a standing tyre in place
  brushLong: number;        // m
  layer?: number;           // m, thickness of the loose soil under the tread; undefined = unlimited
  priorRut: number;         // m, rut depth the wheel found before its own footprint (multi-pass compaction)
  rutStep: number;          // m, left minus right ground height at the tread edges (rut wall guidance)
  deformation: TireDeformationTelemetry;
  /** Fastest recent suspension compression (m/s); jumps up on a hit and fades within about half a second. */
  peakCompVel: number;
  /** Sideways slip the carcass has built up so far (tan of the slip angle, lags behind the real one). */
  slipLat: number;
  /** ABS is letting this wheel's brake go right now. */
  absActive: boolean;
  /** Lean of the wheel with its beam axle against the body (rad, > 0 = left side up); 0 where the wheels are independent. */
  axleTilt: number;
  /** Share of the brake pressure ABS lets through. */
  brakePressure: number;
}

export type VehicleHookEnd = 'front' | 'rear';
/** Share of its grip a wheel loses in a mire, and what holds it back against its load */
const MIRE_SLIP = 0.42, MIRE_HOLD = 0.3;
/** Share of the grip that wet clay takes from standard and from mud tyres */
const SLICK_PLAIN = 0.8, SLICK_MUD_TYRE = 0.1;
export type VehicleWinchMode = 'reel_in' | 'tether' | 'spool_out';

export interface ExternalWinchConstraint {
  linkId: string;
  localHook: VehicleHookEnd;
  remotePoint: THREE.Vector3;
  remoteVelocity: THREE.Vector3;
  mode: VehicleWinchMode;
  restLength: number;
  isPeerLink: boolean;
  maxForceN?: number;
}

export interface WinchState {
  active: boolean;
  pulling: boolean;
  anchor: WinchAnchor | null;
  cableLength: number;
  tensionN: number;
  hookEnd: VehicleHookEnd;
  mode: VehicleWinchMode;
  restLength: number;
  tensionRatio: number;
  targetLabel: string;
  isPeerTarget: boolean;
  peerTargetVelocity: THREE.Vector3;
  autoBroken: boolean;
  /** Drum speed (m/s, > 0 = pulling in). */
  lineSpeedMs: number;
  /** The motor is at its limit and the drum stands still. */
  stalled: boolean;
}

export class VehiclePhysics {
  spec: VehicleSpec;

  // 6-DOF rigid body state
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly quaternion = new THREE.Quaternion();
  readonly angularVelocity = new THREE.Vector3();

  // Principal inertia (body frame)
  private invInertiaBody = new THREE.Vector3();

  // Powertrain & off-road settings
  driveMode: DriveMode = '4H';
  rearDiffLock = false;
  frontDiffLock = false;
  hdcEnabled = false;
  /** Driver's switch; a change of vehicle or a reset leaves it as it was. */
  tractionControl = true;
  /** Half shafts: they wear when overloaded and can snap. Survives resetAt(); only repair() mends them. */
  readonly axles = new AxleStress();
  manualTrans = false;
  /** Lever in S; only trucks that have it. Survives resetAt() and a change of parts. */
  sportShift = false;
  get inSport(): boolean { return this.sportShift && this.spec.sport === true && !this.manualTrans; }
  /** Letter of the lever: R, D, S or M */
  get lever(): string { return this.gear === -1 ? 'R' : this.manualTrans ? 'M' : this.inSport ? 'S' : 'D'; }
  /** Bit i = tyre i has no air. */
  flats = 0;
  fuelEmpty = false;
  /** Share of the engine's power that is left. */
  powerScale = 1;
  /** Grip of the fitted tyres against the standard ones. */
  tyreGrip: ((surface: string) => number) | null = null;
  /** Mud tyres: the only ones that hold on a slick ramp */
  claws = false;
  /** Its print in the ground, see treads.ts */
  tread: TreadKind = ROAD;
  /** Goods in the bed: mass and place in the body frame. */
  loadKg = 0;
  readonly loadPos = new THREE.Vector3();
  private readonly loadAcc = new THREE.Vector3();
  private readonly loadVel = new THREE.Vector3();
  tirePsi = 32; // 8..40 PSI

  // Live powertrain state
  gear = 1; // -1 = R, 1..N = forward
  rpm = 750;
  turboBoostBar = 0;
  engineTorqueNm = 0;
  wheelTorqueTotalNm = 0;
  speedKmh = 0;
  forwardSpeedMs = 0;
  pitchDeg = 0;
  rollDeg = 0;
  waterDepthM = 0;
  engineFlooded = false;
  drowned = false;
  isBraking = false;
  driveshaftAngle = 0;
  private floodTimer = 0;
  // --- extra telemetry (plain fields, refreshed every step) ---
  /** Engine coolant (C); about 88-95 in normal work, power fades a little above 114. */
  coolantTempC = 84;
  /** Converter / clutch slip, 0 = solid, 1 = turbine standing; < 0 when the wheels drag the engine. */
  clutchSlip = 0;
  /** Converter lock-up clutch, 0..1. */
  converterLock = 0;
  shiftInProgress = false;
  /** 0..1 through the running gear change. */
  shiftProgress = 1;
  /** Torque the front wheels put on the steering wheel (N m, > 0 turns it to the left). */
  steeringTorqueNm = 0;
  /** How heavy the steering is, 0 = light, 1 = the power assistance is at its end. */
  steerLoad = 0;
  absActive = false;
  /** Brake-based traction control is catching a spinning wheel. */
  tractionControlActive = false;
  /** The brakes hold the standing truck by themselves (no pedal pressed). */
  autoHoldActive = false;
  /** Engine torque at the flywheel; negative while it brakes the truck (N m). */
  flywheelTorqueNm = 0;
  /** Rear beam axle against the body (deg, > 0 = left wheel up). */
  rearAxleTiltDeg = 0;
  /** Water lift on the body (N). */
  buoyancyN = 0;

  private readonly train: Powertrain;
  private readonly contacts = [new WheelContact(), new WheelContact(), new WheelContact(), new WheelContact()];
  private readonly loads: WheelLoads = {
    omega: new Float64Array(4), react: new Float64Array(4), slope: new Float64Array(4), brake: new Float64Array(4)
  };
  private readonly request: DriveRequest = {
    throttle: 0, brake: 0, handbrake: false, mode: '4H', manual: false, sport: false, rearLock: false, frontLock: false, traction: true, flooded: false, drowned: false,
    forwardSpeed: 0, effRadius: 0.4, steerAbs: 0, massKg: 2000, broken: 0
  };
  private readonly flatCarcass: CarcassParams = {
    kBase: 9000, cMax: 900, maxSidewall: 0.1, rimGuardStart: 0.08, rimZone: 0.03, smoothAlpha: 1, bulgeBoost: 1.35
  };
  private readonly carcass: CarcassParams = {
    kBase: 0, cMax: 0, maxSidewall: 0.1, rimGuardStart: 0.08, rimZone: 0.03, smoothAlpha: 1, bulgeBoost: 1
  };
  /** Tyre forces along the wheel's own axes in the last step (N): they load the suspension links in the next one. */
  private readonly linkLat = new Float64Array(4);
  private readonly linkLong = new Float64Array(4);
  private readonly rolling = new Float64Array(4);
  private readonly wheelFwd = [0, 1, 2, 3].map(() => new THREE.Vector3());
  private readonly wheelLeft = [0, 1, 2, 3].map(() => new THREE.Vector3());
  private readonly patchLong = new Float64Array(4);
  private readonly patchLat = new Float64Array(4);
  private readonly chassisUp = new Float64Array(4);
  private autoHold = 0;
  private steerRate = 0;

  private reverseHoldTimer = 0;
  private currentSteer = 0;

  // Winch
  readonly winch: WinchState = {
    active: false,
    pulling: false,
    anchor: null,
    cableLength: 0,
    tensionN: 0,
    hookEnd: 'front',
    mode: 'reel_in',
    restLength: 0,
    tensionRatio: 0,
    targetLabel: '',
    isPeerTarget: false,
    peerTargetVelocity: new THREE.Vector3(),
    autoBroken: false,
    lineSpeedMs: 0,
    stalled: false
  };
  incomingWinchTensionN = 0;
  incomingWinchCount = 0;
  /** What is left of the brakes: a heavy trailer downhill makes them hot (1 = all of it) */
  brakeFade = 1;
  /** What the pedal brakes turn into heat right now (W) */
  brakeHeatW = 0;

  // Wheels: 0 FL, 1 FR, 2 RL, 3 RR
  readonly wheels: WheelState[] = [];

  // Reusable scratch vectors (zero per-step GC pressure)
  private readonly _forceAcc = new THREE.Vector3();
  private readonly _torqueAcc = new THREE.Vector3();
  private readonly _up = new THREE.Vector3();
  private readonly _forward = new THREE.Vector3();
  private readonly _left = new THREE.Vector3();
  private readonly _v1 = new THREE.Vector3();
  private readonly _v2 = new THREE.Vector3();
  private readonly _v3 = new THREE.Vector3();
  private readonly _v4 = new THREE.Vector3();
  /** 1 = front anti-roll bar connected, 0 = released */
  private barHold = 1;
  private readonly _v5 = new THREE.Vector3();
  private readonly _mountWorld = new THREE.Vector3();
  private readonly _wheelFwd = new THREE.Vector3();
  private readonly _wheelLeft = new THREE.Vector3();
  private readonly _invQuat = new THREE.Quaternion();
  private readonly _flow = new THREE.Vector3();
  private readonly _region = new THREE.Vector3();
  private readonly _dq = new THREE.Quaternion();
  private readonly _rcFwd = new THREE.Vector3();
  private readonly _rcLocalS = new THREE.Vector3();
  private readonly _rcRemoteS = new THREE.Vector3();
  private readonly _rcForce = new THREE.Vector3();
  private readonly _rcLever = new THREE.Vector3();
  private readonly _rcTorque = new THREE.Vector3();
  private readonly _wHook = new THREE.Vector3();
  private readonly _wTo = new THREE.Vector3();
  private readonly _wRel = new THREE.Vector3();
  private readonly _wVHook = new THREE.Vector3();
  private readonly _wForce = new THREE.Vector3();
  private readonly _wTorque = new THREE.Vector3();
  private readonly _wRHook = new THREE.Vector3();
  private readonly _wZeroVel = new THREE.Vector3();

  // Reusable terramechanics I/O buffers (zero per-step allocations)
  private readonly _soilIn: TireSoilInput = {
    surface: 'packed_dirt',
    normalLoadN: 0,
    tireWidthM: 0.265,
    tireRadiusM: 0.405,
    tirePsi: 32,
    wheelLinVel: 0,
    groundLongVel: 0,
    groundLatVel: 0,
    prevSinkage: 0,
    dt: 1 / 120
  };
  private readonly _soilOut: TireSoilOutput = {
    longForceN: 0,
    latForceN: 0,
    rollingResistN: 0,
    sinkageM: 0,
    slipRatio: 0,
    maxTractionN: 0,
    gripEfficiency: 0
  };
  private readonly _soilStamp: WheelSoilStamp = {
    x: 0,
    z: 0,
    prevX: 0,
    prevZ: 0,
    fwdX: 0,
    fwdZ: 1,
    tireWidthM: 0.265,
    normalLoadN: 0,
    sinkageM: 0,
    slipRatio: 0,
    wheelSpeedMs: 0,
    spinAngle: 0,
    surface: 'packed_dirt',
    mudCoat: 0,
    dt: 1 / 120
  };

  // Chassis collision points in body frame
  private chassisProbes: Array<{ pos: THREE.Vector3; radius: number }> = [];

  constructor(spec: VehicleSpec) {
    this.spec = spec;
    this.train = new Powertrain(spec);
    this.initFromSpec(spec);
  }

  initFromSpec(spec: VehicleSpec): void {
    this.spec = spec;
    this.driveMode = spec.defaultMode;
    this.rearDiffLock = false;
    this.frontDiffLock = false;
    this.hdcEnabled = false;
    this.axles.repair();
    this.gear = 1;
    this.rpm = spec.idleRpm;
    this.turboBoostBar = 0;
    this.engineTorqueNm = 0;
    this.wheelTorqueTotalNm = 0;
    this.speedKmh = 0;
    this.forwardSpeedMs = 0;
    this.pitchDeg = 0;
    this.rollDeg = 0;
    this.waterDepthM = 0;
    this.engineFlooded = this.drowned = false;
    this.isBraking = false;
    this.driveshaftAngle = 0;
    this.floodTimer = 0;
    this.reverseHoldTimer = 0;
    this.currentSteer = 0;
    this.resetDynamics(true);
    this.releaseWinch();
    this.incomingWinchTensionN = 0;
    this.incomingWinchCount = 0;

    // Inertia tensor approximation for ladder-frame pickup truck
    this.setInertia();

    // Wheel longitudinal placement around CG
    const zFront = spec.wheelbase * (1 - spec.frontWeightBias);
    const zRear = -spec.wheelbase * spec.frontWeightBias;
    // Exact static sag per axle so CG sits level at spec.cgHeight with zero built-in nose-down rake!
    const frontStaticSag = this.staticSag(true);
    const rearStaticSag = this.staticSag(false);
    const frontMountY = -spec.cgHeight + spec.tireRadius + (spec.frontRestLength - frontStaticSag);
    const rearMountY = -spec.cgHeight + spec.tireRadius + (spec.rearRestLength - rearStaticSag);

    const defs: Array<{ isFront: boolean; isLeft: boolean; x: number; y: number; z: number }> = [
      { isFront: true, isLeft: true, x: spec.trackFront * 0.5, y: frontMountY, z: zFront },
      { isFront: true, isLeft: false, x: -spec.trackFront * 0.5, y: frontMountY, z: zFront },
      { isFront: false, isLeft: true, x: spec.trackRear * 0.5, y: rearMountY, z: zRear },
      { isFront: false, isLeft: false, x: -spec.trackRear * 0.5, y: rearMountY, z: zRear }
    ];

    this.wheels.length = 0;
    defs.forEach((d, idx) => {
      this.wheels.push({
        index: idx,
        isFront: d.isFront,
        isLeft: d.isLeft,
        localMount: new THREE.Vector3(d.x, d.y, d.z),
        worldHubPos: new THREE.Vector3(),
        contactPoint: new THREE.Vector3(),
        contactNormal: new THREE.Vector3(0, 1, 0),
        grounded: false,
        compression: 0,
        compressionRatio: 0,
        prevCompression: 0,
        compVel: 0,
        steerAngle: 0,
        spinAngle: 0,
        omega: 0,
        sinkage: 0,
        slipRatio: 0,
        gripEfficiency: 1,
        normalForce: 0,
        longForce: 0,
        latForce: 0,
        surface: 'packed_dirt',
        waterDepth: 0,
        mudCoat: 0,
        rutDepth: 0,
        prevStampX: 0,
        prevStampZ: 0,
        hasPrevStamp: false,
        brushLat: 0,
        brushLong: 0,
        priorRut: 0,
        rutStep: 0,
        deformation: {
          arcIndents: new Float32Array(TIRE_ARC_SAMPLES),
          arcC: new Float32Array(TIRE_ARC_SAMPLES).fill(ARC_FREE),
          arcL: new Float32Array(TIRE_ARC_SAMPLES).fill(ARC_FREE),
          arcR: new Float32Array(TIRE_ARC_SAMPLES).fill(ARC_FREE),
          maxDeflectionM: 0,
          avgDeflectionM: 0,
          sidewallBulge: 0,
          contactPatchLengthM: 0,
          loadedRadiusM: spec.tireRadius,
          contactCount: 0
        },
        peakCompVel: 0,
        slipLat: 0,
        absActive: false,
        axleTilt: 0,
        brakePressure: 1
      });
    });

    // Chassis belly, bumper, and roof probes (sphere centers offset by radius so bottom/top sits flush with frame/roof!)
    const bellyY = -spec.cgHeight + spec.groundClearance;
    const frontBumperZ = zFront + spec.frontOverhang;
    const rearBumperZ = zRear - spec.rearOverhang;
    const halfW = spec.width * 0.45;
    const roofY = spec.height - spec.cgHeight;
    this.chassisProbes = [
      // Front bumper skid corners (bottom at bellyY + 0.24 -> authentic ~30° approach!)
      { pos: new THREE.Vector3(halfW * 0.85, bellyY + 0.24 + 0.14, frontBumperZ), radius: 0.14 },
      { pos: new THREE.Vector3(-halfW * 0.85, bellyY + 0.24 + 0.14, frontBumperZ), radius: 0.14 },
      // Center belly frame rails (bottom at exact bellyY = groundClearance!)
      { pos: new THREE.Vector3(halfW * 0.55, bellyY + 0.10, 0), radius: 0.10 },
      { pos: new THREE.Vector3(-halfW * 0.55, bellyY + 0.10, 0), radius: 0.10 },
      // Rear bumper corners (bottom at bellyY + 0.24 -> authentic ~24° departure!)
      { pos: new THREE.Vector3(halfW * 0.85, bellyY + 0.24 + 0.14, rearBumperZ), radius: 0.14 },
      { pos: new THREE.Vector3(-halfW * 0.85, bellyY + 0.24 + 0.14, rearBumperZ), radius: 0.14 },
      // Roof / roll-cage corners (top flush at roofY for realistic rollover settling!)
      { pos: new THREE.Vector3(halfW * 0.78, roofY - 0.16, 0.3), radius: 0.16 },
      { pos: new THREE.Vector3(-halfW * 0.78, roofY - 0.16, 0.3), radius: 0.16 },
      { pos: new THREE.Vector3(halfW * 0.78, roofY - 0.16, -0.8), radius: 0.16 },
      { pos: new THREE.Vector3(-halfW * 0.78, roofY - 0.16, -0.8), radius: 0.16 }
    ];
  }

  /** Puts goods into the bed (0 kg = empty). `y` and `z` in the body frame. */
  setLoad(kg: number, y = 0, z = 0): void {
    this.loadKg = kg;
    this.loadPos.set(0, y, z);
    this.loadAcc.set(0, 0, 0);
    this.setInertia();
  }

  private setInertia(): void {
    const s = this.spec, m = s.massKg, L = s.length, W = s.width, H = s.height, q = this.loadKg, y = this.loadPos.y, z = this.loadPos.z;
    this.invInertiaBody.set(
      1 / (((m * (L * L + H * H)) / 12) * 1.05 + q * (y * y + z * z + 0.15)), // pitch
      1 / (((m * (L * L + W * W)) / 12) * 1.12 + q * (z * z + 0.2)), // yaw
      1 / (((m * (W * W + H * H)) / 12) * 1.15 + q * (y * y + 0.15)) // roll
    );
  }

  /** How far the springs are pressed by the standing truck (m). */
  private staticSag(front: boolean): number {
    const s = this.spec;
    return front
      ? ((s.massKg * s.frontWeightBias * 0.5 - s.frontUnsprungKg) * GRAVITY) / s.frontSpringStiffness
      : ((s.massKg * (1 - s.frontWeightBias) * 0.5 - s.rearUnsprungKg) * GRAVITY) / s.rearSpringStiffness;
  }

  private resetDynamics(cold: boolean): void {
    this.train.reset(this.spec, cold);
    this.linkLat.fill(0);
    this.linkLong.fill(0);
    this.autoHold = this.steerRate = 0;
    this.coolantTempC = this.train.coolantC;
    this.clutchSlip = this.converterLock = this.steeringTorqueNm = this.steerLoad = this.flywheelTorqueNm = 0;
    this.rearAxleTiltDeg = this.buoyancyN = 0;
    this.shiftInProgress = this.absActive = this.tractionControlActive = this.autoHoldActive = false;
    this.shiftProgress = 1;
  }

  resetAt(x: number, z: number, headingRad: number, world: HeightQueryWorld): void {
    const sample = world.sampleGround(x, z);
    // Align chassis smoothly to terrain slope while preserving desired heading!
    const up = sample.normal.clone().normalize();
    const rawFwd = new THREE.Vector3(Math.sin(headingRad), 0, Math.cos(headingRad));
    const fwd = rawFwd.addScaledVector(up, -rawFwd.dot(up)).normalize();
    const left = new THREE.Vector3().crossVectors(up, fwd).normalize();
    const rotMat = new THREE.Matrix4().makeBasis(left, up, fwd);
    this.quaternion.setFromRotationMatrix(rotMat);

    let base = sample.height;
    // Over a notch or beside a boulder the middle says little about the wheels: none may start inside the ground.
    const { wheelbase, frontWeightBias, trackFront } = this.spec;
    for (let i = 0; i < 4; i++) {
      const a = (i & 1 ? 0.5 : -0.5) * trackFront, b = i & 2 ? wheelbase * (1 - frontWeightBias) : -wheelbase * frontWeightBias;
      const over = world.sampleGround(x + left.x * a + fwd.x * b, z + left.z * a + fwd.z * b).height - (sample.height + left.y * a + fwd.y * b);
      if (over > 0.15) base = Math.max(base, sample.height + over);
    }
    this.position.set(x, base, z).addScaledVector(up, this.spec.cgHeight + 0.08);
    this.velocity.set(0, 0, 0);
    this.angularVelocity.set(0, 0, 0);
    this.gear = 1;
    this.rpm = this.spec.idleRpm;
    this.turboBoostBar = 0;
    this.engineTorqueNm = 0;
    this.wheelTorqueTotalNm = 0;
    this.speedKmh = 0;
    this.forwardSpeedMs = 0;
    this.pitchDeg = (Math.asin(Math.max(-1, Math.min(1, fwd.y))) * 180) / Math.PI;
    this.rollDeg = (Math.asin(Math.max(-1, Math.min(1, left.y))) * 180) / Math.PI;
    this.waterDepthM = sample.waterDepth;
    this.engineFlooded = this.drowned = false;
    this.isBraking = false;
    this.driveshaftAngle = 0;
    this.floodTimer = 0;
    this.reverseHoldTimer = 0;
    this.currentSteer = 0;
    this.resetDynamics(false);
    this.releaseWinch();
    this.incomingWinchTensionN = 0;
    this.incomingWinchCount = 0;
    this.loadAcc.set(0, 0, 0);
    this.loadVel.set(0, 0, 0);

    const frontStaticSag = this.staticSag(true);
    const rearStaticSag = this.staticSag(false);

    for (const w of this.wheels) {
      const maxTrav = w.isFront ? this.spec.frontMaxTravel : this.spec.rearMaxTravel;
      const staticSag = w.isFront ? frontStaticSag : rearStaticSag;
      const initComp = Math.max(0, Math.min(maxTrav * 0.78, staticSag));
      w.omega = 0;
      w.steerAngle = 0;
      w.spinAngle = 0;
      w.sinkage = 0;
      w.compression = initComp;
      w.prevCompression = initComp;
      w.compressionRatio = initComp / maxTrav;
      w.compVel = 0;
      w.slipRatio = 0;
      w.gripEfficiency = 1;
      w.normalForce = 0;
      w.longForce = 0;
      w.latForce = 0;
      w.grounded = false;
      w.surface = sample.surface;
      w.waterDepth = sample.waterDepth;
      w.mudCoat = 0;
      w.rutDepth = 0;
      w.prevStampX = 0;
      w.prevStampZ = 0;
      w.hasPrevStamp = false;
      w.brushLat = w.brushLong = 0;
      w.peakCompVel = w.slipLat = w.axleTilt = 0;
      w.absActive = false;
      w.brakePressure = 1;
      w.contactNormal.copy(up);
      w.deformation.arcIndents.fill(0);
      w.deformation.arcC!.fill(ARC_FREE);
      w.deformation.arcL!.fill(ARC_FREE);
      w.deformation.arcR!.fill(ARC_FREE);
      w.priorRut = w.rutStep = 0;
      w.deformation.maxDeflectionM = 0;
      w.deformation.avgDeflectionM = 0;
      w.deformation.sidewallBulge = 0;
      w.deformation.contactPatchLengthM = 0;
      w.deformation.loadedRadiusM = this.spec.tireRadius;
      w.deformation.contactCount = 0;
    }
    this.updateVisualWheelPositions(false);
    for (const w of this.wheels) {
      w.contactPoint.copy(w.worldHubPos).addScaledVector(up, -this.spec.tireRadius);
    }
  }

  setDriveMode(mode: DriveMode): void {
    if (!this.spec.availableModes.includes(mode)) return;
    this.driveMode = mode;
    // Automatically disengage front lock when leaving 4H/4L
    if (mode === '2H' || mode === '4A') {
      this.frontDiffLock = false;
    }
  }

  toggleRearLock(): boolean {
    if (!this.spec.hasRearLocker) return false;
    this.rearDiffLock = !this.rearDiffLock;
    return this.rearDiffLock;
  }

  toggleFrontLock(): boolean {
    if (!this.spec.hasFrontLocker) return false;
    if (this.driveMode !== '4H' && this.driveMode !== '4L') {
      // Auto-switch to 4H when user locks front diff
      this.driveMode = '4H';
    }
    this.frontDiffLock = !this.frontDiffLock;
    return this.frontDiffLock;
  }

  shiftUp(): void {
    if (this.train.shifting) return;
    if (this.gear === -1) this.changeGear(1);
    else if (this.gear < this.spec.gearRatios.length) this.changeGear(this.gear + 1);
  }

  shiftDown(): void {
    if (this.train.shifting) return;
    if (this.gear > 1) {
      // The box refuses a gear that would overspeed the engine.
      if (this.train.canSelect(this.gear - 1, this.driveMode, this.forwardSpeedMs, this.spec.tireRadius)) this.changeGear(this.gear - 1);
    } else if (this.gear === 1 && Math.abs(this.forwardSpeedMs) < 1.5) this.changeGear(-1);
  }

  private changeGear(gear: number): void {
    this.train.gear = this.gear; // `gear` is public and may have been set from outside
    this.train.select(gear, this.driveMode);
    this.gear = gear;
  }

  getFrontHookWorldPos(out = new THREE.Vector3()): THREE.Vector3 {
    const zFront = this.spec.wheelbase * (1 - this.spec.frontWeightBias) + this.spec.frontOverhang;
    out.set(0, -this.spec.cgHeight + this.spec.groundClearance + 0.28, zFront).applyQuaternion(this.quaternion).add(this.position);
    return out;
  }

  getRearHookWorldPos(out = new THREE.Vector3()): THREE.Vector3 {
    const zRear = -this.spec.wheelbase * this.spec.frontWeightBias - this.spec.rearOverhang;
    out.set(0, -this.spec.cgHeight + this.spec.groundClearance + 0.25, zRear).applyQuaternion(this.quaternion).add(this.position);
    return out;
  }

  getHookWorldPos(end: VehicleHookEnd, out = new THREE.Vector3()): THREE.Vector3 {
    return end === 'rear' ? this.getRearHookWorldPos(out) : this.getFrontHookWorldPos(out);
  }

  attachWinchToAnchor(
    anchor: WinchAnchor,
    hookEnd: VehicleHookEnd = 'front',
    mode: VehicleWinchMode = 'reel_in',
    label = '',
    isPeer = false
  ): { attached: boolean; message: string } {
    const hook = this.getHookWorldPos(hookEnd, this._wHook);
    const dist = hook.distanceTo(anchor.position);
    if (dist < 1.8) {
      return { attached: false, message: 'Bağlantı noktası çok yakın (< 1.8m)!' };
    }
    if (dist > 38.5) {
      return { attached: false, message: 'Bağlantı noktası çok uzak (> 38.5m)!' };
    }

    this.winch.active = true;
    this.winch.hookEnd = hookEnd;
    this.winch.mode = mode;
    this.winch.pulling = mode === 'reel_in';
    this.winch.anchor = anchor;
    this.winch.restLength = Math.max(2.3, Math.min(38.0, dist));
    this.winch.cableLength = dist;
    this.winch.tensionN = 0;
    this.winch.tensionRatio = 0;
    this.winch.targetLabel = label;
    this.winch.isPeerTarget = isPeer;
    this.winch.peerTargetVelocity.set(0, 0, 0);
    this.winch.autoBroken = false;

    const endLabel = hookEnd === 'rear' ? 'Arka' : 'Ön';
    const modeLabel = mode === 'reel_in' ? 'Çekiliyor!' : mode === 'spool_out' ? 'Salınıyor' : 'Bağlı (Kilitli)';
    return { attached: true, message: `${endLabel} vinç bağlandı (${Math.round(dist)} m) — ${modeLabel}` };
  }

  setWinchMode(mode: VehicleWinchMode): void {
    this.winch.mode = mode;
    this.winch.pulling = mode === 'reel_in';
    if (mode === 'tether') {
      this.winch.restLength = Math.max(2.3, Math.min(38.0, this.winch.cableLength));
    }
  }

  setWinchRestLength(len: number): void {
    if (!Number.isFinite(len)) return;
    this.winch.restLength = Math.max(2.3, Math.min(38.0, len));
  }

  attachOrToggleWinch(
    anchors: WinchAnchor[],
    hookEnd: VehicleHookEnd = 'front'
  ): { attached: boolean; message: string } {
    if (this.winch.active) {
      const nextMode: VehicleWinchMode = this.winch.mode === 'reel_in' ? 'tether' : 'reel_in';
      this.setWinchMode(nextMode);
      return {
        attached: true,
        message: nextMode === 'reel_in' ? 'Vinç çekiyor!' : 'Vinç kilitli / çekme duraklatıldı (bırakmak için G)'
      };
    }

    const hook = this.getHookWorldPos(hookEnd, this._wHook);
    const hemiDir = this._v1.set(0, 0, 1).applyQuaternion(this.quaternion);
    if (hookEnd === 'rear') hemiDir.negate();

    let best: WinchAnchor | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i];
      this._wTo.copy(a.position).sub(hook);
      const dist = this._wTo.length();
      if (dist < 1.8 || dist > 38.0) continue;
      const dot = this._wTo.divideScalar(dist).dot(hemiDir);
      // Strongly prefer anchors in the chosen hook's facing hemisphere (+fwd for front, -fwd for rear)
      const score = dot >= -0.15
        ? dist * (1.35 - Math.max(0, dot) * 0.55)
        : dist * (2.4 - dot * 0.6);
      if (score < bestScore) {
        bestScore = score;
        best = a;
      }
    }

    if (!best) {
      return { attached: false, message: '38m içinde uygun vinç noktası (ağaç/kaya) yok!' };
    }

    const label = best.kind === 'tree' ? 'Ağaç' : best.kind === 'post' ? 'Direk' : 'Kaya';
    return this.attachWinchToAnchor(best, hookEnd, 'reel_in', label, false);
  }

  releaseWinch(): void {
    this.winch.active = false;
    this.winch.pulling = false;
    this.winch.anchor = null;
    this.winch.cableLength = 0;
    this.winch.tensionN = 0;
    this.winch.hookEnd = 'front';
    this.winch.mode = 'reel_in';
    this.winch.restLength = 0;
    this.winch.tensionRatio = 0;
    this.winch.targetLabel = '';
    this.winch.isPeerTarget = false;
    this.winch.peerTargetVelocity.set(0, 0, 0);
    this.winch.autoBroken = false;
    this.winch.lineSpeedMs = 0;
    this.winch.stalled = false;
  }

  /**
   * Main fixed-timestep simulation step (call with dt = 1/120 s)
   */
  step(
    dt: number,
    input: ControlInput,
    world: HeightQueryWorld,
    remoteColliders?: ReadonlyArray<RemoteVehicleCollider>,
    externalWinchLinks?: ReadonlyArray<ExternalWinchConstraint>
  ): void {
    const spec = this.spec;
    const g = GRAVITY;
    const mTotal = spec.massKg + this.loadKg;
    const mSprung = mTotal - 2 * (spec.frontUnsprungKg + spec.rearUnsprungKg);
    const train = this.train;
    const om = this.loads.omega;

    // Body axes in world frame
    this._left.set(1, 0, 0).applyQuaternion(this.quaternion);
    this._up.set(0, 1, 0).applyQuaternion(this.quaternion);
    this._forward.set(0, 0, 1).applyQuaternion(this.quaternion);

    this.forwardSpeedMs = this.velocity.dot(this._forward);
    this.speedKmh = this.velocity.length() * 3.6;
    const absSpeed = Math.abs(this.forwardSpeedMs);

    this.updateSteering(dt, input.steer, absSpeed);

    // Auto reverse / drive gear logic (requires standstill < 0.12 m/s + 0.25 s hold and no running shift)
    train.gear = this.gear;
    let throttle = input.throttle;
    let brake = input.brake;
    if (!this.manualTrans) {
      const toReverse = this.gear > 0 && input.brake > 0.25 && input.throttle < 0.1;
      const toDrive = this.gear === -1 && input.throttle > 0.15 && input.brake < 0.1;
      if ((toReverse || toDrive) && absSpeed < 0.14 && !train.shifting) {
        this.reverseHoldTimer += dt;
        if (this.reverseHoldTimer >= (train.crawling ? 0.6 : 0.3)) {
          this.changeGear(toReverse ? -1 : 1);
          this.reverseHoldTimer = 0;
        }
      } else {
        this.reverseHoldTimer = 0;
      }
      // When in reverse, brake pedal acts as reverse throttle & gas acts as brake!
      if (this.gear === -1) {
        throttle = input.brake;
        brake = input.throttle;
      }
    } else {
      this.reverseHoldTimer = 0;
    }

    // Hill Descent Control (HDC)
    let hdcBrake = 0;
    if (this.hdcEnabled && throttle < 0.08 && this.gear > 0) {
      const targetCrawlMs = this.driveMode === '4L' ? 1.4 : 2.4; // ~5 - 8.6 km/h
      if (this.forwardSpeedMs > targetCrawlMs) {
        hdcBrake = Math.min(0.85, (this.forwardSpeedMs - targetCrawlMs) * 0.45);
      }
    }
    const effectiveBrake = Math.max(brake, hdcBrake);
    this.isBraking = effectiveBrake > 0.08 || input.handbrake;

    // Auto-hold: a standing truck keeps its brakes on until the driver asks for power or a winch pulls.
    const winched = (this.winch.active && this.winch.mode === 'reel_in') || this.incomingWinchCount > 0;
    const rest = throttle < 0.03 && !train.crawling && !(winched && !input.handbrake);
    if (rest && (absSpeed < 0.15 || (this.autoHold > 0 && absSpeed < 1.2))) this.autoHold = Math.min(1, this.autoHold + dt * 8);
    else this.autoHold = Math.max(0, this.autoHold - dt * (rest ? 8 : 3.2));
    this.autoHoldActive = this.autoHold > 0.5 && !input.handbrake && brake < 0.05;
    const holding = effectiveBrake > 0.1 || this.autoHold > 0.3;

    // Clear force & torque accumulators with exact sprung/unsprung gravity decomposition:
    // Chassis carries mSprung along strut axis (_up) and mTotal perpendicular to _up.
    const gPar = -g * this._up.y;
    const gPerpX = -gPar * this._up.x;
    const gPerpY = -g - gPar * this._up.y;
    const gPerpZ = -gPar * this._up.z;
    this._forceAcc.set(
      mTotal * gPerpX + mSprung * gPar * this._up.x,
      mTotal * gPerpY + mSprung * gPar * this._up.y,
      mTotal * gPerpZ + mSprung * gPar * this._up.z
    );
    this._torqueAcc.set(0, 0, 0);
    if (this.loadKg > 0) {
      // The goods press on the bed with their weight and lean against it when the truck speeds up, brakes or turns.
      const k = Math.min(1, dt * 9), a = this.loadAcc, v = this.velocity, o = this.loadVel;
      a.x += (Math.max(-12, Math.min(12, (v.x - o.x) / dt)) - a.x) * k;
      a.y += (Math.max(-12, Math.min(12, (v.y - o.y) / dt)) - a.y) * k;
      a.z += (Math.max(-12, Math.min(12, (v.z - o.z) / dt)) - a.z) * k;
      const r = this._v1.copy(this.loadPos).applyQuaternion(this.quaternion);
      this._torqueAcc.add(this._v2.set(-a.x, -g - a.y, -a.z).multiplyScalar(this.loadKg).cross(r).negate());
    }
    this.loadVel.copy(this.velocity);

    // 1. Tyre footprints, then each axle's suspension
    const psi = Math.max(8, Math.min(40, this.tirePsi));
    const tireR = spec.tireRadius;
    const carc = this.carcass;
    // Conservative L3 carcass radial stiffness calibrated across 8..40 PSI:
    //  38 PSI -> ~2.0 cm squish (~280 kN/m eff), 22 PSI -> ~3.9 cm (~150 kN/m),
    //  12 PSI -> ~8.0 cm (~72 kN/m), 8 PSI -> ~11.0 cm (~48 kN/m) under ~5.7 kN corner load
    carc.kBase = 6000 + 360 * Math.pow(psi, 1.69);
    carc.cMax = 2 * 0.35 * Math.sqrt((6000 + 3250 * Math.pow(psi, 1.22)) * 42);
    carc.maxSidewall = Math.max(0.08, tireR - spec.rimRadius - 0.025);
    carc.rimGuardStart = Math.max(0.06, tireR - spec.rimRadius - 0.055);
    carc.rimZone = Math.max(0.02, carc.maxSidewall - carc.rimGuardStart);
    carc.smoothAlpha = Math.min(1, dt * 70);
    carc.bulgeBoost = 0.72 + 0.58 * ((40 - psi) / 32);
    const flat = this.flatCarcass;
    if (this.flats) {
      flat.maxSidewall = carc.maxSidewall; flat.rimGuardStart = carc.rimGuardStart; flat.rimZone = carc.rimZone; flat.smoothAlpha = carc.smoothAlpha;
    }

    const tilt = Math.atan2(this.wheels[2].compression - this.wheels[3].compression, spec.trackRear);
    const tiltF = spec.frontSpringBase ? Math.atan2(this.wheels[0].compression - this.wheels[1].compression, spec.trackFront) : 0;
    this.barHold += ((spec.frontBarRelease && this.driveMode === '4L' && Math.abs(this.forwardSpeedMs) < 8 ? 0 : 1) - this.barHold) * Math.min(1, dt * 4);
    let maxWaterDepth = 0;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i], ct = this.contacts[i];
      const restLen = w.isFront ? spec.frontRestLength : spec.rearRestLength;
      this._mountWorld.copy(w.localMount).applyQuaternion(this.quaternion).add(this.position);
      ct.hub.copy(this._mountWorld).addScaledVector(this._up, w.compression - restLen);
      const cosS = Math.cos(w.steerAngle);
      const sinS = Math.sin(w.steerAngle);
      ct.fwd.copy(this._forward).multiplyScalar(cosS).addScaledVector(this._left, sinS);
      ct.left.copy(this._left).multiplyScalar(cosS).addScaledVector(this._forward, -sinS);
      ct.up.copy(this._up);
      const lean = (w.axleTilt = w.isFront ? tiltF : tilt);
      if (lean !== 0) {
        // A beam axle leans its wheels with it.
        const cosT = Math.cos(lean), sinT = Math.sin(lean), across = this._v4.copy(this._left).multiplyScalar(cosT).addScaledVector(this._up, sinT);
        ct.fwd.copy(this._forward).multiplyScalar(cosS).addScaledVector(across, sinS);
        ct.left.copy(across).multiplyScalar(cosS).addScaledVector(this._forward, -sinS);
        ct.up.multiplyScalar(cosT).addScaledVector(this._left, -sinT);
      }
      ct.solve(w, spec, world, this.flats & (1 << i) ? flat : carc);
      // On the edge of its tread a tyre folds and slides: it takes a fall, but does not throw the truck back up
      const askew = ct.sumF > 1 ? Math.min(1, Math.max(0, (Math.abs(ct.left.dot(ct.normal)) - 0.47) / 0.25)) : 0;
      if (askew > 0) {
        const off = this._v4.copy(ct.hub).sub(this.position), away = this._v5.crossVectors(this.angularVelocity, off).add(this.velocity).dot(ct.normal);
        if (away > 0) ct.ease(1 - askew * Math.min(0.85, away * 1.7));
      }
      if (ct.waterDepth > maxWaterDepth) maxWaterDepth = ct.waterDepth;
    }
    this.rearAxleTiltDeg = (tilt * 180) / Math.PI;
    this.solveAxle(dt, 0);
    this.solveAxle(dt, 2);

    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i], ct = this.contacts[i];
      const rMount = this._v1.copy(w.localMount).applyQuaternion(this.quaternion);
      const vMount = this._v2.crossVectors(this.angularVelocity, rMount).add(this.velocity);
      const restLen = w.isFront ? spec.frontRestLength : spec.rearRestLength;
      w.worldHubPos.copy(rMount).add(this.position).addScaledVector(this._up, w.compression - restLen);
      ct.finish(w, spec, w.compression - w.prevCompression, this.flats & (1 << i) ? flat : carc);

      // Springs, dampers, stops and suspension links press on the frame along its own up axis
      const f = this._v3.copy(this._up).multiplyScalar(this.chassisUp[i]);
      this._forceAcc.add(f);
      this._torqueAcc.add(this._v5.crossVectors(rMount, f));

      // The ground pushes along its own normal, not along the frame: add what that leaves in the frame's plane.
      if (!w.grounded || ct.sumF <= 1) continue;
      const N = w.normalForce;
      const cosS = Math.cos(w.steerAngle);
      const sinS = Math.sin(w.steerAngle);
      const fwd = this._wheelFwd.copy(this._forward).multiplyScalar(cosS).addScaledVector(this._left, sinS);
      const left = this._wheelLeft.copy(this._left).multiplyScalar(cosS).addScaledVector(this._forward, -sinS);
      const nDotU = Math.max(0.25, ct.normal.dot(this._up));
      const fFlat = N * (ct.normal.dot(fwd) / nDotU);
      const limit = N * 1.15;
      let fLong = fFlat;
      // On a step or stone the tread is pushed the way it is dented: resistance in front, a shove behind.
      if (ct.step > 0) fLong += ct.step * (ct.fFwd * (N / Math.max(1, ct.fUp)) - fFlat);
      fLong = Math.max(-limit, Math.min(limit, fLong));
      const flatPitch = N * (fwd.y / Math.max(0.25, this._up.y));
      const obstacle = fLong - flatPitch;
      const vHubFwd = vMount.dot(fwd);
      if (Math.abs(obstacle) > 1 && vHubFwd * obstacle < 0) {
        const asym = Math.min(1, Math.abs(obstacle) / Math.max(200, N));
        fLong -= Math.sign(vHubFwd) * Math.min(Math.abs(obstacle) * 0.65, Math.abs(vHubFwd) * ct.cTire * 0.55 * asym);
      }
      const fLat = Math.max(-limit, Math.min(limit, N * (ct.normal.dot(left) / nDotU)));
      const push = this._v3.copy(fwd).multiplyScalar(fLong);
      this._forceAcc.add(push);
      this._torqueAcc.add(this._v5.copy(w.worldHubPos).sub(this.position).cross(push));
      push.copy(left).multiplyScalar(fLat);
      this._forceAcc.add(push);
      this._torqueAcc.add(this._v5.copy(w.contactPoint).sub(this.position).cross(push));
    }

    this.waterDepthM = maxWaterDepth;
    if (maxWaterDepth > spec.wadingDepth) {
      this.floodTimer += dt * (1 + 4 * (maxWaterDepth - spec.wadingDepth));
      if (this.floodTimer > 1.6) this.engineFlooded = true;
      // Over the bonnet: it is dead until it stands on dry ground again
      if (this.engineFlooded && maxWaterDepth > 0.92) this.drowned = true;
    } else {
      this.floodTimer = Math.max(0, this.floodTimer - dt * 2);
      if (this.floodTimer <= 0) this.engineFlooded = this.drowned = false;
    }

    // 2. Tyre and soil forces at the present wheel speeds
    let sumEffR = 0;
    let absAny = false;
    this.brakeHeatW = 0;
    let steerPull = 0;
    let steerDrag = 0;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const cosS = Math.cos(w.steerAngle);
      const sinS = Math.sin(w.steerAngle);
      const fwd = this.wheelFwd[i].copy(this._forward).multiplyScalar(cosS).addScaledVector(this._left, sinS);
      // Project onto ground tangent plane
      fwd.addScaledVector(w.contactNormal, -fwd.dot(w.contactNormal)).normalize();
      const left = this.wheelLeft[i].crossVectors(w.contactNormal, fwd).normalize();

      const rContact = this._v1.copy(w.contactPoint).sub(this.position);
      const pointVel = this._v2.crossVectors(this.angularVelocity, rContact).add(this.velocity);
      const vLong = pointVel.dot(fwd);
      const vLat = pointVel.dot(left);
      this.patchLong[i] = vLong;
      this.patchLat[i] = vLat;

      // Physical steel-belted radial tire effective rolling radius (~1/3 of max squish)
      const effRadius = Math.max(spec.rimRadius + 0.02, tireR - w.deformation.maxDeflectionM * 0.33);
      sumEffR += effRadius;

      // Side force builds up over a stretch of road (relaxation length), longer for a soft carcass.
      const roll = Math.max(1.2, Math.abs(vLong));
      const relax = 0.3 + 4.2 / psi;
      if (w.grounded) w.slipLat += (Math.atan2(vLat, roll) - w.slipLat) * Math.min(1, (roll * dt) / relax);
      else w.slipLat *= 1 - Math.min(1, dt * 10);

      const inp = this._soilIn;
      inp.surface = w.surface;
      inp.normalLoadN = w.grounded ? w.normalForce : 0;
      inp.tireWidthM = spec.tireWidth;
      inp.tireRadiusM = spec.tireRadius;
      const noAir = (this.flats & (1 << i)) !== 0;
      inp.tirePsi = noAir ? 8 : psi;
      inp.wheelLinVel = w.omega * effRadius;
      inp.groundLongVel = vLong;
      inp.groundLatVel = vLat;
      inp.latSlip = w.slipLat;
      inp.prevSinkage = w.sinkage;
      inp.priorRut = w.priorRut;
      inp.layerM = w.layer;
      inp.soak = soaked(w.surface, this.contacts[i].soilWet);
      inp.caked = w.mudCoat;
      inp.dt = dt;
      inp.gripScale = gripScale(w.surface, w.contactPoint.y) * (noAir ? 0.62 : this.tyreGrip ? this.tyreGrip(w.surface) : 1);
      // A mire: the lugs find little to push against, and the wheels have to shove their way through
      const mire = w.grounded && world.mireAt ? world.mireAt(w.contactPoint.x, w.contactPoint.z) : 0;
      if (mire > 0) inp.gripScale *= Math.max(0.3, 1 - MIRE_SLIP * mire);
      const slick = w.grounded && world.slickAt ? world.slickAt(w.contactPoint.x, w.contactPoint.z) : 0;
      if (slick > 0) inp.gripScale *= 1 - (this.claws ? SLICK_MUD_TYRE : SLICK_PLAIN) * slick;
      const soilOut = computeTireSoilForces(inp, this._soilOut);
      if (mire > 0) soilOut.rollingResistN += w.normalForce * MIRE_HOLD * mire;

      // Slip-based forces vanish at standstill, which lets a parked truck creep downhill. Near zero speed the
      // tread behaves like a spring anchored to the ground instead, limited by the available friction.
      const stick = w.grounded ? 1 - Math.min(1, Math.max(0, (Math.hypot(vLong, vLat) - 0.3) / 0.9)) : 0;
      if (stick > 0) {
        const kBrush = 11 * w.normalForce;
        const cBrush = 1.3 * Math.sqrt(kBrush * mTotal * 0.25);
        const holdLat = soilOut.maxTractionN * SOIL_PROFILES[w.surface].lateralGripFactor + (soilOut.sideWallN ?? 0);
        w.brushLat = Math.max(-holdLat / kBrush, Math.min(holdLat / kBrush, w.brushLat + vLat * dt));
        const fLat = Math.max(-holdLat, Math.min(holdLat, -kBrush * w.brushLat - cBrush * vLat));
        soilOut.latForceN += (fLat - soilOut.latForceN) * stick;
        if (Math.abs(w.omega) < 0.05 && (holding || (input.handbrake && !w.isFront))) {
          const hold = soilOut.maxTractionN;
          w.brushLong = Math.max(-hold / kBrush, Math.min(hold / kBrush, w.brushLong + vLong * dt));
          const fLong = Math.max(-hold, Math.min(hold, -kBrush * w.brushLong - cBrush * vLong));
          soilOut.longForceN += (fLong - soilOut.longForceN) * stick;
        } else {
          w.brushLong = 0;
        }
      } else {
        w.brushLat = w.brushLong = 0;
      }

      w.sinkage = soilOut.sinkageM;
      w.slipRatio = soilOut.slipRatio;
      w.gripEfficiency = soilOut.gripEfficiency;
      w.longForce = soilOut.longForceN;
      w.latForce = soilOut.latForceN;
      this.rolling[i] = soilOut.rollingResistN + (noAir ? w.normalForce * 0.09 : 0);

      // Brakes: pedal with front bias and ABS, auto-hold, and the handbrake on the rear drums only
      this.updateAbs(dt, w, effectiveBrake, absSpeed);
      if (w.absActive) absAny = true;
      const bias = w.isFront ? spec.brakeBiasFront : 1 - spec.brakeBiasFront;
      let brakeT = spec.maxBrakeTorqueNm * bias * Math.max(effectiveBrake * w.brakePressure * this.brakeFade, this.autoHold * 0.8);
      this.brakeHeatW += w.absActive ? 0 : Math.min(brakeT, w.normalForce * 0.9 * effRadius) * Math.abs(w.omega);
      if (input.handbrake && !w.isFront) brakeT += spec.maxBrakeTorqueNm * 0.6;

      om[i] = w.omega;
      this.loads.brake[i] = brakeT;
      this.loads.react[i] = soilOut.longForceN * effRadius;
      this.loads.slope[i] = w.grounded
        ? (Math.abs(soilOut.longForceN) / Math.max(1e-4, Math.abs(w.omega * effRadius - vLong))) * effRadius * effRadius
        : 0;

      if (w.isFront) {
        // The side force acts behind the kingpin; a standing or sunken tyre has to be scrubbed round.
        steerPull -= w.latForce * (0.035 + 0.045 * Math.max(0, 1 - Math.abs(w.slipLat) * 4));
        steerDrag += soilOut.maxTractionN * (0.095 / (1 + absSpeed * 1.3)) + w.normalForce * w.sinkage * 1.0 +
          (w.rutDepth > 0.03 ? w.normalForce * Math.min(0.06, Math.abs(w.rutStep) * 0.5) : 0);
      }
    }
    this.absActive = absAny;
    this.steerLoad += (Math.min(1, (Math.abs(steerPull) * 0.6 + steerDrag) / 2100) - this.steerLoad) * Math.min(1, dt * 8);
    const wheelTorque = ((steerPull - Math.max(-1, Math.min(1, this.steerRate * 12)) * steerDrag) * 0.45) / spec.steerRatio;
    this.steeringTorqueNm += (wheelTorque - this.steeringTorqueNm) * Math.min(1, dt * 25);

    // 3. Engine, converter, gearbox, transfer case, differentials and brakes in one solve
    const req = this.request;
    // S answers a light foot more sharply; the full pedal is the same
    req.throttle = (this.inSport ? Math.pow(throttle, 0.75) : throttle) * this.powerScale;
    req.brake = effectiveBrake;
    req.handbrake = input.handbrake;
    req.mode = this.driveMode;
    req.manual = this.manualTrans;
    req.sport = this.inSport;
    req.rearLock = this.rearDiffLock;
    req.frontLock = this.frontDiffLock;
    req.traction = this.tractionControl;
    req.flooded = this.engineFlooded || this.fuelEmpty;
    req.drowned = this.engineFlooded && this.drowned;
    req.forwardSpeed = this.forwardSpeedMs;
    req.effRadius = sumEffR * 0.25;
    req.steerAbs = Math.abs(this.currentSteer);
    req.massKg = mTotal;
    req.broken = this.axles.broken;
    train.step(dt, req, this.loads);
    this.axles.update(dt, train.shaftNm, spec, this.currentSteer);
    this.gear = train.gear;
    this.rpm = train.rpm;
    this.turboBoostBar = train.boost * spec.maxBoostBar;
    this.engineTorqueNm = Math.max(0, train.flywheelNm);
    this.flywheelTorqueNm = train.flywheelNm;
    this.wheelTorqueTotalNm = train.wheelNm;
    this.coolantTempC = train.coolantC;
    this.clutchSlip = train.converterSlip;
    this.converterLock = train.lock;
    this.shiftInProgress = train.shifting;
    this.shiftProgress = train.shifting ? 1 - train.shiftLeft / train.shiftTime : 1;
    this.tractionControlActive = train.edl[0] + train.edl[1] + train.edl[2] + train.edl[3] > 60;

    // 4. Wheel rotation, mud on the tyres, soil stamps, and the tyre forces on the truck
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      const fwd = this.wheelFwd[i], left = this.wheelLeft[i];
      const effRadius = Math.max(spec.rimRadius + 0.02, tireR - w.deformation.maxDeflectionM * 0.33);
      const vLong = this.patchLong[i], vLat = this.patchLat[i];
      w.omega = om[i];
      w.spinAngle = (w.spinAngle + w.omega * dt) % (Math.PI * 2);

      // Update wheel mud coating (0..1) smoothly for mud carry-out tracks onto dry concrete!
      const wheelSpeedMs = Math.abs(w.omega * effRadius);
      if (w.grounded) {
        if (w.surface === 'soupy_bog') {
          w.mudCoat = Math.min(1.0, w.mudCoat + dt * (0.65 + wheelSpeedMs * 0.45));
        } else if (w.surface === 'mud') {
          // Mud packs into the tread; a wheel that spins fast throws it out again, stiff clay less willingly than soup.
          const wet = this.contacts[i].soilWet ?? 1, full = 0.92 - (0.3 + 0.2 * wet) * Math.min(1, Math.max(0, wheelSpeedMs - 4) / 7);
          if (w.mudCoat < full) w.mudCoat = Math.min(full, w.mudCoat + dt * (0.35 + Math.min(4, wheelSpeedMs) * 0.30));
          else w.mudCoat = Math.max(full, w.mudCoat - dt * (0.06 + Math.max(0, wheelSpeedMs - 4) * 0.05));
        } else if (w.surface === 'water_bed') {
          if (w.mudCoat > 0.15) {
            w.mudCoat = Math.max(0.15, w.mudCoat - dt * (0.25 + wheelSpeedMs * 0.15));
          }
        } else if (w.surface === 'snow') {
          w.mudCoat = Math.max(0, w.mudCoat - dt * (0.18 + wheelSpeedMs * 0.08));
        } else {
          // Firm and dry: lumps fly off first, the film in the grooves goes last. Full to clean in about 55 m of rolling.
          w.mudCoat = Math.max(0, w.mudCoat - dt * wheelSpeedMs * (0.006 + 0.03 * w.mudCoat));
        }
      } else if (wheelSpeedMs > 3.0) {
        w.mudCoat = Math.max(0, w.mudCoat - dt * (wheelSpeedMs - 3.0) * 0.015);
      }

      // Dynamic soil deformation, raised mud berms & continuous knobby tread stamping (zero per-step GC!)
      if (
        w.grounded &&
        (w.surface === 'mud' ||
          w.surface === 'soupy_bog' ||
          w.surface === 'sand' ||
          w.surface === 'snow' ||
          w.surface === 'packed_dirt' ||
          w.surface === 'grass' ||
          w.surface === 'forest_soil' ||
          w.surface === 'water_bed' ||
          w.surface === 'asphalt' ||
          w.mudCoat > 0.04)
      ) {
        const cx = w.contactPoint.x;
        const cz = w.contactPoint.z;
        let prevX = w.hasPrevStamp ? w.prevStampX : cx;
        let prevZ = w.hasPrevStamp ? w.prevStampZ : cz;
        if (Math.hypot(cx - prevX, cz - prevZ) > 1.5) {
          prevX = cx;
          prevZ = cz;
        }
        const fLenXZ = Math.hypot(fwd.x, fwd.z);
        const fwdX = fLenXZ > 1e-4 ? fwd.x / fLenXZ : 0;
        const fwdZ = fLenXZ > 1e-4 ? fwd.z / fLenXZ : 1;

        const stamp = this._soilStamp;
        stamp.x = cx;
        stamp.z = cz;
        stamp.prevX = prevX;
        stamp.prevZ = prevZ;
        stamp.fwdX = fwdX;
        stamp.fwdZ = fwdZ;
        stamp.tireWidthM = spec.tireWidth;
        stamp.normalLoadN = w.normalForce;
        stamp.sinkageM = w.sinkage;
        stamp.slipRatio = w.slipRatio;
        stamp.wheelSpeedMs = wheelSpeedMs;
        stamp.spinAngle = w.spinAngle;
        const repeats = repeatsOf(this.tread, tireR);
        stamp.tread = this.tread;
        stamp.repeatM = (Math.PI * 2 * tireR) / repeats;
        stamp.surface = w.surface;
        stamp.mudCoat = w.mudCoat;
        stamp.dt = dt;
        stamp.wheelIndex = i;
        // Frames are drawn anywhere between this hub position and the next one, so the soil is cut for the middle.
        stamp.hubX = w.worldHubPos.x + (fwd.x * vLong + left.x * vLat) * dt * 0.5;
        stamp.hubY = w.worldHubPos.y;
        stamp.hubZ = w.worldHubPos.z + (fwd.z * vLong + left.z * vLat) * dt * 0.5;
        const plane = this.contacts[i];
        stamp.fX = plane.fwd.x;
        stamp.fY = plane.fwd.y;
        stamp.fZ = plane.fwd.z;
        stamp.upX = plane.up.x;
        stamp.upY = plane.up.y;
        stamp.upZ = plane.up.z;
        stamp.tireRadiusM = tireR;
        stamp.deflectionM = w.deformation.maxDeflectionM;
        stamp.arcC = w.deformation.arcC;
        stamp.arcL = w.deformation.arcL;
        stamp.arcR = w.deformation.arcR;
        stamp.latVelMs = vLat;
        stamp.rollSpeedMs = vLong;

        if (world.stampWheelSoil) {
          world.stampWheelSoil(stamp);
        } else if ((w.surface === 'mud' || w.surface === 'soupy_bog' || w.surface === 'sand' || w.surface === 'snow') && w.sinkage > 0.02) {
          world.carveRut(cx, cz, w.sinkage * 0.92);
        }

        w.prevStampX = cx;
        w.prevStampZ = cz;
        w.hasPrevStamp = true;
      } else {
        w.hasPrevStamp = false;
      }

      // Apply tire longitudinal, lateral, and single rolling-resistance forces at the contact patch. How much of them
      // the links pass straight to the wheels (roll centre, anti-dive) is settled in solveAxle().
      this.linkLat[i] = this.linkLong[i] = 0;
      if (w.grounded) {
        const netLongForce = w.longForce - Math.tanh(vLong / 0.15) * this.rolling[i];
        let latForce = w.latForce;
        // Rut walls steer the wheel back towards the middle of the track, gently enough to climb out on purpose.
        if (w.rutDepth > 0.03 && Math.abs(w.rutStep) > 0.004) {
          const roll = Math.min(1, Math.abs(vLong) / 0.8);
          latForce -= w.normalForce * 0.26 * roll * Math.tanh(w.rutStep / 0.09);
        }
        this.linkLat[i] = latForce;
        this.linkLong[i] = netLongForce;
        const tyre = this._v3.copy(fwd).multiplyScalar(netLongForce).addScaledVector(left, latForce);
        this._forceAcc.add(tyre);
        this._torqueAcc.add(this._v4.copy(w.contactPoint).sub(this.position).cross(tyre));
      }
    }

    // Continuous rear driveshaft phase (never snaps when individual wheel spinAngle wraps at 2*PI!)
    const rearDriveshaftOmega = 0.5 * (this.wheels[2].omega + this.wheels[3].omega) * spec.finalDriveRatio;
    this.driveshaftAngle = (this.driveshaftAngle + rearDriveshaftOmega * dt) % (Math.PI * 2);
    if (this.driveshaftAngle < 0) this.driveshaftAngle += Math.PI * 2;

    // 5. Chassis Belly / Bumper / Roof Terrain Collisions (Approach / Breakover / Departure!)
    this.bellyForceN = 0;
    for (let i = 0; i < this.chassisProbes.length; i++) {
      const p = this.chassisProbes[i];
      const worldP = this._v1.copy(p.pos).applyQuaternion(this.quaternion).add(this.position);
      const sample = world.sampleGround(worldP.x, worldP.z, this._v2);
      const pen = sample.height + p.radius - worldP.y;
      if (pen > 0) {
        const rVec = this._v3.copy(worldP).sub(this.position);
        const ptVel = this._v4.crossVectors(this.angularVelocity, rVec).add(this.velocity);
        const vn = ptVel.dot(this._v2);

        const isBog = sample.surface === 'soupy_bog';
        const isMud = sample.surface === 'mud';
        const isSand = sample.surface === 'sand';

        // Soft, heavily-damped slurry support on soupy bog / mud so belly settles realistically
        // without bouncing wildly, ramping smoothly into firm subsoil support past 16 cm!
        let fNorm: number;
        if (isBog) {
          const hardpanPen = Math.max(0, pen - 0.16);
          const kForce = pen * 14500 + hardpanPen * hardpanPen * 260000;
          fNorm = Math.max(0, kForce - vn * 5400);
        } else if (isMud) {
          const hardpanPen = Math.max(0, pen - 0.12);
          const kForce = pen * 34000 + hardpanPen * hardpanPen * 280000;
          fNorm = Math.max(0, kForce - vn * 5800);
        } else if (isSand) {
          fNorm = Math.max(0, pen * 45000 - vn * 5800);
        } else {
          fNorm = Math.max(0, pen * 85000 - vn * 6200);
        }
        this.bellyForceN += fNorm;
        const fPush = this._v5.copy(this._v2).multiplyScalar(fNorm);

        // Scraping friction + viscous slurry drag on chassis skid plates/belly (high-centering slows truck!)
        const vTan = ptVel.addScaledVector(this._v2, -vn);
        const tanSpeed = vTan.length();
        if (tanSpeed > 1e-5) {
          const muBelly = isBog ? 0.85 : isMud ? 0.68 : isSand ? 0.56 : 0.48;
          const slurryDragN = isBog
            ? Math.min(4800, pen * 11500 * Math.min(2.0, tanSpeed + 0.25))
            : isMud
              ? Math.min(2800, pen * 5200 * Math.min(2.0, tanSpeed + 0.20))
              : 0;
          const totalTanDrag = Math.min(fNorm * muBelly + slurryDragN, tanSpeed * 22000);
          fPush.addScaledVector(vTan, -totalTanDrag / tanSpeed);
        }

        this._forceAcc.add(fPush);
        this._torqueAcc.add(rVec.cross(fPush));
      }
    }

    // Wheels that lie on their side: the round of the tyre rests on the ground like a body, not on its springs
    for (let i = 0; i < 4; i++) {
      const ct = this.contacts[i], lies = 1 - ct.stands;
      if (lies <= 0) continue;
      const hub = this.wheels[i].worldHubPos, round = spec.tireWidth * 0.5, n = this._v2;
      world.sampleGround(hub.x, hub.z, n);
      // From the hub to the lowest place of the tyre, within the plane of the wheel
      const low = this._v1.copy(ct.left).multiplyScalar(n.dot(ct.left)).sub(n), l = low.length();
      low.multiplyScalar((tireR - round) / Math.max(0.2, l)).add(hub);
      const s = world.sampleGround(low.x, low.z, n), pen = (s.height + round - low.y) * n.y;
      if (pen <= 0) continue;
      const r = this._v3.copy(low).sub(this.position).addScaledVector(n, -round), v = this._v4.crossVectors(this.angularVelocity, r).add(this.velocity), vn = v.dot(n);
      const soft = s.surface === 'mud' || s.surface === 'soupy_bog' || s.surface === 'sand' || s.surface === 'snow';
      const press = Math.min(60000, Math.max(0, pen * (soft ? 45000 : 90000) - vn * 7000)) * lies;
      const push = this._v5.copy(n).multiplyScalar(press), slide = v.addScaledVector(n, -vn), speed = slide.length();
      if (speed > 1e-5) push.addScaledVector(slide, -Math.min(press * 0.6, speed * 12000 * lies) / speed);
      this._forceAcc.add(push);
      this._torqueAcc.add(r.cross(push));
    }

    // 6. Air and water
    // CdA ~ 1.35 m^2 for pickup truck
    this._forceAcc.addScaledVector(this.velocity, -0.5 * 1.225 * 1.35 * this.velocity.length());
    this.buoyancyN = 0;
    if (maxWaterDepth > 0.06) this.applyWater(world);

    // 7. Bidirectional Elastic Winch Force (outgoing + incoming external constraints)
    this.incomingWinchTensionN = 0;
    this.incomingWinchCount = 0;

    if (this.winch.active && this.winch.anchor) {
      const hook = this.getHookWorldPos(this.winch.hookEnd, this._wHook);
      const dist = hook.distanceTo(this.winch.anchor.position);

      // Electric drum: full speed without load, slower the harder it pulls, standing still at its stall force.
      let line = 0;
      if (this.winch.mode === 'reel_in') {
        line = spec.winchLineSpeed * Math.max(0, 1 - this.winch.tensionN / spec.winchStallN);
        const taut = Math.max(2.3, dist + 0.05);
        this.winch.restLength = Math.min(taut, Math.max(2.3, this.winch.restLength - line * dt));
      } else if (this.winch.mode === 'spool_out') {
        line = -0.6;
        this.winch.restLength = Math.min(38.0, this.winch.restLength + 0.6 * dt);
      }
      this.winch.lineSpeedMs = line;
      this.winch.stalled = this.winch.mode === 'reel_in' && line < 0.012;

      this.winch.pulling = this.winch.mode === 'reel_in';
      const remoteVel = this.winch.isPeerTarget ? this.winch.peerTargetVelocity : this._wZeroVel;
      const tension = this._applyElasticWinchForce(
        hook,
        this.winch.anchor.position,
        remoteVel,
        this.winch.restLength,
        // The brake of the drum slips well above what the motor can pull.
        spec.winchStallN * 1.25,
        this.winch.isPeerTarget
      );

      if (tension < 0) {
        this.releaseWinch();
        this.winch.autoBroken = true;
      } else {
        this.winch.cableLength = dist;
        this.winch.tensionN = tension;
        this.winch.tensionRatio = Math.min(1, tension / spec.winchStallN);
      }
    }

    if (externalWinchLinks && externalWinchLinks.length > 0) {
      for (let i = 0; i < externalWinchLinks.length; i++) {
        const ext = externalWinchLinks[i];
        const localHook = this.getHookWorldPos(ext.localHook, this._wHook);
        const t = this._applyElasticWinchForce(
          localHook,
          ext.remotePoint,
          ext.remoteVelocity,
          ext.restLength,
          ext.maxForceN ?? 44000,
          true
        );
        if (t >= 0) {
          this.incomingWinchCount++;
          if (t > this.incomingWinchTensionN) {
            this.incomingWinchTensionN = t;
          }
        }
      }
    }

    // 6.5 Soft bumper-to-bumper collision against remote multiplayer vehicles
    if (remoteColliders && remoteColliders.length > 0) {
      const localSphereR = 1.02;
      const localOffsets = [1.35, -1.35];
      const remoteOffsets = [1, -1];
      for (let i = 0; i < remoteColliders.length; i++) {
        const rc = remoteColliders[i];
        const dxCenter = this.position.x - rc.position.x;
        const dyCenter = this.position.y - rc.position.y;
        const dzCenter = this.position.z - rc.position.z;
        if (Math.abs(dyCenter) > 1.75) continue;
        if (dxCenter * dxCenter + dzCenter * dzCenter > 64.0) continue; // > 8.0m away

        this._rcFwd.set(0, 0, 1).applyQuaternion(rc.quaternion);
        const rOff = Math.min(1.4, rc.halfLength * 0.52);

        for (let a = 0; a < 2; a++) {
          this._rcLocalS.copy(this.position).addScaledVector(this._forward, localOffsets[a]);
          for (let b = 0; b < 2; b++) {
            this._rcRemoteS.copy(rc.position).addScaledVector(this._rcFwd, remoteOffsets[b] * rOff);
            const dx = this._rcLocalS.x - this._rcRemoteS.x;
            const dz = this._rcLocalS.z - this._rcRemoteS.z;
            const distSq = dx * dx + dz * dz;
            const minDist = localSphereR * 2;
            if (distSq >= minDist * minDist || distSq < 1e-8) continue;

            const dist = Math.sqrt(distSq);
            const nx = dx / dist;
            const nz = dz / dist;
            const pen = minDist - dist;
            const vRel = (this.velocity.x - rc.velocity.x) * nx + (this.velocity.z - rc.velocity.z) * nz;
            const fMag = Math.max(0, Math.min(32000, pen * 34000 - Math.min(0, vRel) * 4800));
            if (fMag <= 0) continue;
            if (-vRel > this.impactSpeed) this.impactSpeed = -vRel;

            this._rcForce.set(nx * fMag, 0, nz * fMag);
            this._forceAcc.add(this._rcForce);
            this._rcLever.copy(this._rcLocalS).sub(this.position);
            this._rcTorque.crossVectors(this._rcLever, this._rcForce).multiplyScalar(0.45);
            this._torqueAcc.add(this._rcTorque);
          }
        }
      }
    }

    // 8. Integrate 6-DOF Linear & Angular Motion (exact sprung along _up, total perpendicular to _up)
    const fUp = this._forceAcc.dot(this._up);
    const invSprung = 1 / mSprung;
    const invTotal = 1 / mTotal;
    const fPerpX = this._forceAcc.x - fUp * this._up.x;
    const fPerpY = this._forceAcc.y - fUp * this._up.y;
    const fPerpZ = this._forceAcc.z - fUp * this._up.z;
    this.velocity.x += (fPerpX * invTotal + fUp * this._up.x * invSprung) * dt;
    this.velocity.y += (fPerpY * invTotal + fUp * this._up.y * invSprung) * dt;
    this.velocity.z += (fPerpZ * invTotal + fUp * this._up.z * invSprung) * dt;
    this.position.addScaledVector(this.velocity, dt);
    const obstacles = world.obstaclesNear?.(this.position.x, this.position.z);
    if (obstacles) this.collideObstacles(obstacles);

    // Keep inside world perimeter smoothly (supports rectangular real-world GIS maps!)
    if (world.bounds) {
      const margin = 20;
      const minX = world.bounds.minX + margin;
      const maxX = world.bounds.maxX - margin;
      const minZ = world.bounds.minZ + margin;
      const maxZ = world.bounds.maxZ - margin;
      if (this.position.x > maxX) { this.position.x = maxX; this.velocity.x = Math.min(0, this.velocity.x); }
      if (this.position.x < minX) { this.position.x = minX; this.velocity.x = Math.max(0, this.velocity.x); }
      if (this.position.z > maxZ) { this.position.z = maxZ; this.velocity.z = Math.min(0, this.velocity.z); }
      if (this.position.z < minZ) { this.position.z = minZ; this.velocity.z = Math.max(0, this.velocity.z); }
    } else {
      const limit = world.halfSize - 10;
      if (this.position.x > limit) { this.position.x = limit; this.velocity.x = Math.min(0, this.velocity.x); }
      if (this.position.x < -limit) { this.position.x = -limit; this.velocity.x = Math.max(0, this.velocity.x); }
      if (this.position.z > limit) { this.position.z = limit; this.velocity.z = Math.min(0, this.velocity.z); }
      if (this.position.z < -limit) { this.position.z = -limit; this.velocity.z = Math.max(0, this.velocity.z); }
    }

    // Angular acceleration in body frame: alpha_b = I_b^-1 * (tau_b)
    this._invQuat.copy(this.quaternion).invert();
    const torqueBody = this._v1.copy(this._torqueAcc).applyQuaternion(this._invQuat);
    const alphaBody = this._v2.set(
      torqueBody.x * this.invInertiaBody.x,
      torqueBody.y * this.invInertiaBody.y,
      torqueBody.z * this.invInertiaBody.z
    );
    const alphaWorld = alphaBody.applyQuaternion(this.quaternion);

    this.angularVelocity.addScaledVector(alphaWorld, dt);
    // Subtle natural structural/aerodynamic angular damping for clean stability
    this.angularVelocity.multiplyScalar(Math.exp(-dt * 0.12));

    // Integrate quaternion: q += 0.5 * dt * (w_quat * q)
    const wx = this.angularVelocity.x;
    const wy = this.angularVelocity.y;
    const wz = this.angularVelocity.z;
    this._dq.set(wx * dt * 0.5, wy * dt * 0.5, wz * dt * 0.5, 0).multiply(this.quaternion);
    this.quaternion.x += this._dq.x;
    this.quaternion.y += this._dq.y;
    this.quaternion.z += this._dq.z;
    this.quaternion.w += this._dq.w;
    this.quaternion.normalize();

    // Synchronize wheel hubs & contact points to post-integration chassis pose (zero velocity lag!)
    this.updateVisualWheelPositions(true);

    // Update Pitch & Roll inclinometer telemetry
    this._forward.set(0, 0, 1).applyQuaternion(this.quaternion);
    this._left.set(1, 0, 0).applyQuaternion(this.quaternion);
    this.pitchDeg = (Math.asin(Math.max(-1, Math.min(1, this._forward.y))) * 180) / Math.PI;
    this.rollDeg = (Math.asin(Math.max(-1, Math.min(1, this._left.y))) * 180) / Math.PI;
  }

  /** Speed (m/s) lost in the hardest hit since last read; drives the crash sound. */
  impactSpeed = 0;
  /** Ground load carried by the belly, bumpers and roof this step (N); drives the scraping sound. */
  bellyForceN = 0;

  /** Body box against trunks, posts, rails and walls: an impulse at the contact plus a positional push-out. */
  private collideObstacles(list: ReadonlyArray<Obstacle>): void {
    const fl = Math.hypot(this._forward.x, this._forward.z);
    if (fl < 0.2) return; // standing on its nose: terrain probes handle it
    const fx = this._forward.x / fl, fz = this._forward.z / fl; // body +Z; body +X (left) = (fz, -fx)
    const halfW = this.spec.width * 0.5;
    const zMax = this.spec.wheelbase * (1 - this.spec.frontWeightBias) + this.spec.frontOverhang;
    const zMin = -this.spec.wheelbase * this.spec.frontWeightBias - this.spec.rearOverhang;
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      const dx = o.x - this.position.x, dz = o.z - this.position.z;
      const reach = 3.4 + (o.radius || Math.hypot(o.hx, o.hz));
      if (dx * dx + dz * dz > reach * reach || this.position.y - 0.5 > o.yMax || this.position.y + 0.9 < o.yMin) continue;

      let pen = 0, nx = 0, nz = 0, px = 0, pz = 0; // normal points from the obstacle to the vehicle
      if (o.radius > 0) {
        const lx = dx * fz - dz * fx, lz = dx * fx + dz * fz;
        const cx = Math.max(-halfW, Math.min(halfW, lx)), cz = Math.max(zMin, Math.min(zMax, lz));
        let ox = cx - lx, oz = cz - lz;
        const d = Math.hypot(ox, oz);
        if (d >= o.radius) continue;
        if (d > 1e-4) {
          ox /= d; oz /= d;
          pen = o.radius - d;
        } else {
          const side = halfW - Math.abs(lx), front = zMax - lz, back = lz - zMin;
          if (side < front && side < back) { ox = -Math.sign(lx) || 1; oz = 0; pen = side; }
          else { ox = 0; oz = front < back ? -1 : 1; pen = Math.min(front, back); }
          pen += o.radius;
        }
        nx = ox * fz + oz * fx; nz = -ox * fx + oz * fz;
        px = cx * fz + cz * fx; pz = -cx * fx + cz * fz;
      } else {
        // Vehicle outline points inside the box, then box corners inside the vehicle.
        for (let k = 0; k < 10; k++) {
          const bx = k < 5 ? halfW : -halfW, bz = zMin + ((zMax - zMin) * (k % 5)) / 4;
          const rx = bx * fz + bz * fx, rz = -bx * fx + bz * fz;
          const wx = rx - dx, wz = rz - dz;
          const lx = wx * o.cos - wz * o.sin, lz = wx * o.sin + wz * o.cos;
          const ex = o.hx - Math.abs(lx), ez = o.hz - Math.abs(lz);
          if (ex <= 0 || ez <= 0) continue;
          const p = Math.min(ex, ez);
          if (p <= pen) continue;
          // Thin rails push back towards the side the body is on, not through to the far side.
          const cxl = -dx * o.cos + dz * o.sin, czl = -dx * o.sin - dz * o.cos;
          const nlx = ex < ez ? Math.sign(cxl) || 1 : 0, nlz = ex < ez ? 0 : Math.sign(czl) || 1;
          pen = p; nx = nlx * o.cos + nlz * o.sin; nz = -nlx * o.sin + nlz * o.cos; px = rx; pz = rz;
        }
        for (let k = 0; k < 4; k++) {
          const cx = k & 1 ? o.hx : -o.hx, cz = k & 2 ? o.hz : -o.hz;
          const rx = dx + cx * o.cos + cz * o.sin, rz = dz - cx * o.sin + cz * o.cos;
          const lx = rx * fz - rz * fx, lz = rx * fx + rz * fz;
          const side = halfW - Math.abs(lx), front = zMax - lz, back = lz - zMin;
          const p = Math.min(side, front, back);
          if (p <= pen) continue;
          const ox = p === side ? -Math.sign(lx) || 1 : 0, oz = p === side ? 0 : p === front ? -1 : 1;
          pen = p; nx = ox * fz + oz * fx; nz = -ox * fx + oz * fz; px = rx; pz = rz;
        }
        if (pen <= 0) continue;
      }

      const push = Math.min(0.12, pen * 0.5);
      this.position.x += nx * push;
      this.position.z += nz * push;
      const invM = 1 / this.spec.massKg, invI = this.invInertiaBody.y, invO = o.mass ? 1 / o.mass : 0;
      const vx = this.velocity.x + this.angularVelocity.y * pz - (o.vx ?? 0), vz = this.velocity.z - this.angularVelocity.y * px - (o.vz ?? 0);
      const vn = vx * nx + vz * nz;
      if (vn >= 0) continue;
      const arm = pz * nx - px * nz;
      const j = (-1.12 * vn) / (invM + invO + arm * arm * invI);
      const tx = -nz, tz = nx, vt = vx * tx + vz * tz, armT = pz * tx - px * tz;
      const jt = Math.max(-0.35 * j, Math.min(0.35 * j, -vt / (invM + invO + armT * armT * invI)));
      this.velocity.x += (nx * j + tx * jt) * invM;
      this.velocity.z += (nz * j + tz * jt) * invM;
      this.angularVelocity.y += (arm * j + armT * jt) * invI;
      if (o.mass) {
        const ix = -(nx * j + tx * jt), iz = -(nz * j + tz * jt), ax = px - dx, az = pz - dz;
        o.jx = (o.jx ?? 0) + ix;
        o.jz = (o.jz ?? 0) + iz;
        o.jr = (o.jr ?? 0) + az * ix - ax * iz;
        // Not twice before the car has taken the push
        o.vx = (o.vx ?? 0) + ix * invO;
        o.vz = (o.vz ?? 0) + iz * invO;
      }
      if (-vn > this.impactSpeed) this.impactSpeed = -vn;
    }
  }

  private _applyElasticWinchForce(
    localHook: THREE.Vector3,
    remotePoint: THREE.Vector3,
    remoteVel: THREE.Vector3,
    restLen: number,
    maxForceN: number,
    elasticStrap: boolean
  ): number {
    this._wTo.copy(remotePoint).sub(localHook);
    const dist = this._wTo.length();
    if (dist > 44.0) return -1;
    if (dist <= restLen || dist < 1e-4) return 0;

    const stretch = dist - restLen;
    this._wTo.divideScalar(dist);

    this._wRHook.copy(localHook).sub(this.position);
    this._wVHook.crossVectors(this.angularVelocity, this._wRHook).add(this.velocity);
    this._wRel.copy(remoteVel).sub(this._wVHook);
    const vRelAlong = this._wRel.dot(this._wTo);

    // Between two trucks a stretchy recovery strap; to a tree or post a steel cable: the longer, the more it gives.
    const k = elasticStrap ? 26000 : Math.min(190000, 1.5e6 / Math.max(6, restLen));
    const c = elasticStrap ? 3600 : 6500;
    const tension = Math.max(0, Math.min(maxForceN, stretch * k + vRelAlong * c * Math.min(1, stretch / 0.02)));

    this._wForce.copy(this._wTo).multiplyScalar(tension);
    this._forceAcc.add(this._wForce);
    this._torqueAcc.add(this._wTorque.crossVectors(this._wRHook, this._wForce));
    return tension;
  }

  /** Steering box: power assisted, so its speed drops with what the front tyres resist. */
  private updateSteering(dt: number, steer: number, absSpeed: number): void {
    const spec = this.spec;
    // With speed the lock is limited to what the tyres can turn into about 0.9 g, slip angle included.
    const range = Math.min((spec.maxSteerDeg * Math.PI) / 180, Math.atan((spec.wheelbase * 8.8) / Math.max(1, absSpeed * absSpeed)) + 0.13);
    const err = steer * range - this.currentSteer;
    const centring = err * this.currentSteer < 0 ? 1 + 0.35 * Math.min(1, absSpeed / 5) : 1; // caster helps it back
    const fastest = (0.92 * centring * Math.max(0.24, 1 - 0.8 * this.steerLoad)) / (1 + absSpeed * 0.018);
    const want = Math.max(-fastest, Math.min(fastest, err * 9));
    this.steerRate += (want - this.steerRate) * Math.min(1, dt * 20);
    this.currentSteer += this.steerRate * dt;

    // Ackermann steering geometry (inner wheel turns slightly sharper!)
    const a = Math.abs(this.currentSteer);
    let inner = a, outer = a;
    if (a > 0.005) {
      const turnRadius = spec.wheelbase / Math.tan(a);
      inner = Math.atan(spec.wheelbase / Math.max(1.2, turnRadius - spec.trackFront * 0.5));
      outer = Math.atan(spec.wheelbase / (turnRadius + spec.trackFront * 0.5));
    }
    const leftTurn = this.currentSteer > 0;
    this.wheels[0].steerAngle = leftTurn ? inner : -outer;
    this.wheels[1].steerAngle = leftTurn ? outer : -inner;
    this.wheels[2].steerAngle = 0;
    this.wheels[3].steerAngle = 0;
  }

  /** ABS keeps firm-ground braking near peak grip; on loose ground it lets the wheels dig in, in 4L it is off. */
  private updateAbs(dt: number, w: WheelState, pedal: number, absSpeed: number): void {
    w.absActive = false;
    if (pedal < 0.05 || this.driveMode === '4L' || absSpeed < 1.6 || !w.grounded) {
      w.brakePressure = Math.min(1, w.brakePressure + dt * 10);
      return;
    }
    const s = w.surface;
    const limit = s === 'asphalt' || s === 'rock' || s === 'packed_dirt' ? 0.17 : s === 'grass' || s === 'water_bed' ? 0.28 : 0.7;
    const slip = -w.slipRatio * Math.sign(this.forwardSpeedMs);
    if (slip > limit) w.brakePressure = Math.max(0.06, w.brakePressure - dt * 14);
    else w.brakePressure = Math.min(1, w.brakePressure + dt * 4.5);
    w.absActive = w.brakePressure < 0.96;
  }

  /**
   * Moves both hubs of an axle one step, implicitly, and leaves the force on the frame in chassisUp. Independent in
   * front with an anti-roll bar. The rear is one beam on two inboard leaf springs: a wheel that is pushed up levers
   * the other one down, and the axle resists rolling far less than the wide-set springs of the front.
   */
  private solveAxle(dt: number, i: 0 | 2): void {
    const spec = this.spec, front = i === 0, inv = 1 / dt;
    const L = this.wheels[i], R = this.wheels[i + 1], cL = this.contacts[i], cR = this.contacts[i + 1];
    const maxTrav = front ? spec.frontMaxTravel : spec.rearMaxTravel;
    const k = front ? spec.frontSpringStiffness : spec.rearSpringStiffness;
    const arb = front ? spec.frontAntiRoll * this.barHold : spec.rearAntiRoll;
    const cComp = front ? spec.frontDamperComp : spec.rearDamperComp;
    const cReb = front ? spec.frontDamperReb : spec.rearDamperReb;
    const track = front ? spec.trackFront : spec.trackRear;
    const m = front ? spec.frontUnsprungKg : spec.rearUnsprungKg;
    const beam = front ? spec.frontSpringBase : spec.rearSpringBase, base = beam ?? 1;
    const a = (1 + base) * 0.5, b = (1 - base) * 0.5;
    // Beam axle: turning it (radius of gyration 0.62 m) couples the two ends.
    const roll = beam === undefined ? m * 0.5 : (2 * m * 0.62 * 0.62) / (track * track);
    const mD = m * 0.5 + roll, mO = m * 0.5 - roll;

    // Link forces: side load through the roll centre, brake and drive load through the arms, and the propshaft's twist.
    const side = ((this.linkLat[i] + this.linkLat[i + 1]) * (front ? spec.frontRollCentre : spec.rearRollCentre)) / track -
      (front ? 0 : this.train.rearPinionNm / track);
    const fL = this.linkLong[i], fR = this.linkLong[i + 1];
    const af = front ? spec.frontAntiDive : -spec.rearAntiSquat;
    const jL = side + fL * af * (front && fL > 0 ? 0.3 : 1);
    const jR = -side + fR * af * (front && fR > 0 ? 0.3 : 1);

    const xL = L.compression, xR = R.compression;
    const sL = a * xL + b * xR, sR = b * xL + a * xR;
    const stop = maxTrav * BUMP_START, zone = maxTrav - stop, kb = spec.bumpStopForceN / (zone * zone);
    const oL = Math.max(0, sL - stop), oR = Math.max(0, sR - stop);
    const pL = k * sL + kb * oL * oL, pR = k * sR + kb * oR * oR;
    const kL = k + 2 * kb * oL, kR = k + 2 * kb * oR;
    const weight = m * GRAVITY * this._up.y;
    const vmL = this.mountRise(L, cL), vmR = this.mountRise(R, cR);
    const vL0 = L.compVel, vR0 = R.compVel;
    const tL = cL.cTire, tR = cR.cTire;
    const bar = arb * (xL - xR);
    const rhsL = inv * (mD * vL0 + mO * vR0) + cL.fUp - tL * vmL - a * pL - b * pR - bar - weight + jL;
    const rhsR = inv * (mO * vL0 + mD * vR0) + cR.fUp - tR * vmR - b * pL - a * pR + bar - weight + jR;

    let vL = vL0, vR = vR0;
    for (let pass = 0; pass < 2; pass++) {
      const dL = this.damper(a * vL + b * vR, cComp, cReb), dR = this.damper(b * vL + a * vR, cComp, cReb);
      // Spring, damper and the rubber of the stops (which swallows most of what it takes), per side of the frame.
      const gL = dL + dt * kL + STOP_DAMPING * (oL / zone), gR = dR + dt * kR + STOP_DAMPING * (oR / zone);
      const A = inv * mD + a * a * gL + b * b * gR + dt * (arb + cL.kTan) + tL;
      const D = inv * mD + b * b * gL + a * a * gR + dt * (arb + cR.kTan) + tR;
      const B = inv * mO + a * b * (gL + gR) - dt * arb;
      const det = 1 / (A * D - B * B);
      vL = (rhsL * D - rhsR * B) * det;
      vR = (rhsR * A - rhsL * B) * det;
      // Travel ends: the hub stops there and the other end of the axle takes that into account.
      const eL = vL * dt + xL > maxTrav ? maxTrav : vL * dt + xL < 0 ? 0 : -1;
      if (eL >= 0) { vL = (eL - xL) * inv; vR = (rhsR - B * vL) / D; }
      const eR = vR * dt + xR > maxTrav ? maxTrav : vR * dt + xR < 0 ? 0 : -1;
      if (eR >= 0) {
        vR = (eR - xR) * inv;
        if (eL < 0) vL = Math.max(-xL * inv, Math.min((maxTrav - xL) * inv, (rhsL - B * vR) / A));
      }
    }

    // What the frame feels is whatever the hubs did not need for themselves.
    const loadL = cL.fUp - cL.kTan * vL * dt - tL * (vmL + vL), loadR = cR.fUp - cR.kTan * vR * dt - tR * (vmR + vR);
    const inL = inv * (mD * (vL - vL0) + mO * (vR - vR0)), inR = inv * (mO * (vL - vL0) + mD * (vR - vR0));
    this.chassisUp[i] = Math.max(-7000, Math.min(95000, loadL - weight - inL));
    this.chassisUp[i + 1] = Math.max(-7000, Math.min(95000, loadR - weight - inR));
    this.settleHub(dt, L, cL, vL, loadL, maxTrav);
    this.settleHub(dt, R, cR, vR, loadR, maxTrav);
  }

  private settleHub(dt: number, w: WheelState, c: WheelContact, v: number, load: number, maxTrav: number): void {
    w.prevCompression = w.compression;
    w.compression = Math.max(0, Math.min(maxTrav, w.compression + v * dt));
    w.compVel = v;
    w.compressionRatio = w.compression / maxTrav;
    w.peakCompVel = Math.max(v, w.peakCompVel * Math.exp(-dt * 5));
    const N = Math.max(0, Math.min(95000, load));
    w.grounded = N > 25 && c.maxIndent > 0.0005;
    w.normalForce = w.grounded ? N : 0;
  }

  /** Upward speed of the frame over a wheel; also lets mud hold on to a wheel that is being pulled out of it. */
  private mountRise(w: WheelState, c: WheelContact): number {
    const r = this._v1.copy(w.localMount).applyQuaternion(this.quaternion);
    const rise = this._v2.crossVectors(this.angularVelocity, r).add(this.velocity).dot(this._up);
    const v = rise + w.compVel;
    if (v > 0 && w.sinkage > 0.04 && c.cTire > 0) {
      const suck = SOIL_PROFILES[w.surface].suctionDrag;
      if (suck > 0) c.cTire += Math.min(1100, suck * w.sinkage * 11) * Math.min(1, v / 0.12);
    }
    return rise;
  }

  /** Damper as force per speed: stiffer in rebound, blowing off in fast hits. */
  private damper(v: number, comp: number, reb: number): number {
    const c = v >= 0 ? comp : reb, s = Math.abs(v);
    return s <= DAMPER_KNEE ? c : (c * (DAMPER_KNEE + (v > 0 ? DAMPER_BLOWOFF : 0.85) * (s - DAMPER_KNEE))) / s;
  }

  /**
   * Water on engine bay, cabin, bed and wheels: each part floats by what it displaces and is dragged by the water it
   * meets, at its own height, so a deep nose lifts and a current turns the truck.
   */
  private applyWater(world: HeightQueryWorld): void {
    const spec = this.spec, c = this.contacts;
    const zF = spec.wheelbase * (1 - spec.frontWeightBias), zR = -spec.wheelbase * spec.frontWeightBias;
    const floor = -spec.cgHeight + spec.groundClearance + 0.05;
    const flow = this._flow.set(0, 0, 0);
    world.waterFlowAt?.(this.position.x, this.position.z, flow);
    const w = spec.width * 0.88;
    for (let i = 0; i < 3; i++) {
      const y0 = i === 0 ? Math.max(c[0].waterY, c[1].waterY) : i === 2 ? Math.max(c[2].waterY, c[3].waterY)
        : Math.max(c[0].waterY, c[1].waterY, c[2].waterY, c[3].waterY);
      const z0 = i === 0 ? zF - 0.45 : i === 1 ? zR + 0.75 : zR - spec.rearOverhang;
      const z1 = i === 0 ? zF + spec.frontOverhang : i === 1 ? zF - 0.45 : zR + 0.75;
      const height = i === 0 ? 0.8 : i === 1 ? spec.height - spec.groundClearance - 0.1 : 0.72;
      const at = this._region.set(0, floor, (z0 + z1) * 0.5).applyQuaternion(this.quaternion);
      const sub = Math.max(0, Math.min(height, y0 - (at.y + this.position.y)));
      if (sub <= 0) continue;
      const len = z1 - z0;
      at.addScaledVector(this._up, sub * 0.5);
      // Doors and floor leak: only part of the outline displaces water.
      const lift = 1000 * GRAVITY * w * len * sub * (i === 0 ? 0.2 : i === 1 ? 0.42 : 0.12);
      this.buoyancyN += lift;
      const v = this._v1.crossVectors(this.angularVelocity, at).add(this.velocity).sub(flow);
      const vz = v.dot(this._forward), vx = v.dot(this._left), vy = v.dot(this._up);
      const nose = (i === 0 && vz > 0) || (i === 2 && vz < 0) ? 0.95 : 0.12;
      const fz = -500 * w * sub * nose * vz * Math.abs(vz) - 160 * sub * vz;
      const fx = -500 * len * sub * 1.05 * vx * Math.abs(vx) - 260 * sub * vx;
      const fy = -500 * len * w * 0.8 * vy * Math.abs(vy) - 900 * len * Math.min(1, sub * 3) * vy;
      const f = this._v2.copy(this._forward).multiplyScalar(fz).addScaledVector(this._left, fx).addScaledVector(this._up, fy);
      f.y += lift;
      this._forceAcc.add(f);
      this._torqueAcc.add(this._v3.crossVectors(at, f));
    }
    for (let i = 0; i < 4; i++) {
      const hub = this.wheels[i].worldHubPos;
      const sub = Math.max(0, Math.min(2 * spec.tireRadius, c[i].waterY - (hub.y - spec.tireRadius)));
      if (sub <= 0) continue;
      const at = this._region.copy(hub).sub(this.position);
      const v = this._v1.crossVectors(this.angularVelocity, at).add(this.velocity).sub(flow);
      const lift = 1000 * GRAVITY * spec.tireWidth * sub * spec.tireRadius * 0.75;
      this.buoyancyN += lift;
      const f = this._v2.copy(v).multiplyScalar(-500 * 0.75 * spec.tireWidth * sub * v.length());
      f.y += lift;
      this._forceAcc.add(f);
      this._torqueAcc.add(this._v3.crossVectors(at, f));
    }
  }

  updateVisualWheelPositions(shiftContactPoint = false): void {
    this._up.set(0, 1, 0).applyQuaternion(this.quaternion);
    for (const w of this.wheels) {
      const restLen = w.isFront ? this.spec.frontRestLength : this.spec.rearRestLength;
      const mountWorld = this._v1.copy(w.localMount).applyQuaternion(this.quaternion).add(this.position);
      const newHub = this._v2.copy(mountWorld).addScaledVector(this._up, -(restLen - w.compression));
      if (shiftContactPoint) {
        w.contactPoint.x += newHub.x - w.worldHubPos.x;
        w.contactPoint.y += newHub.y - w.worldHubPos.y;
        w.contactPoint.z += newHub.z - w.worldHubPos.z;
      }
      w.worldHubPos.copy(newHub);
    }
  }

  getDominantSurface(): SurfaceType {
    // Zero-allocation dominant surface selector prioritizing soupy_bog > mud > water_bed on ties
    let best: SurfaceType = this.wheels[0]?.surface ?? 'packed_dirt';
    let bestScore = -1;
    for (let i = 0; i < this.wheels.length; i++) {
      const s = this.wheels[i].surface;
      let score = 0;
      for (let j = 0; j < this.wheels.length; j++) {
        if (this.wheels[j].surface === s) {
          score += this.wheels[j].grounded ? 1 : 0.25;
        }
      }
      if (s === 'soupy_bog') score += 0.08;
      else if (s === 'snow') score += 0.05;
      else if (s === 'mud') score += 0.04;
      else if (s === 'water_bed') score += 0.02;
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return best;
  }
}
