import { SurfaceType } from './terramechanics';

/**
 * Shared contract for real-time deformable mud, collapsing soupy bog,
 * volume-conserving displaced mud berms, and persistent knobby tire tread imprints.
 */

export interface WheelSoilStamp {
  /** Contact patch world X (m) */
  x: number;
  /** Contact patch world Z (m) */
  z: number;
  /** Previous contact world X (m) for continuous ribbon/tread stamping */
  prevX: number;
  /** Previous contact world Z (m) */
  prevZ: number;
  /** World-space wheel forward heading vector (unit XZ) */
  fwdX: number;
  fwdZ: number;
  /** Physical tire contact width (m) */
  tireWidthM: number;
  /** Vertical tire load (N) */
  normalLoadN: number;
  /** Current Bekker-Wong / bog-collapse target sinkage (m) */
  sinkageM: number;
  /** Longitudinal slip ratio (-1..1) */
  slipRatio: number;
  /** Absolute wheel tread peripheral speed (m/s) */
  wheelSpeedMs: number;
  /** Tire rolling spin angle (rad) for tread lug phase alignment */
  spinAngle: number;
  /** Surface type under contact patch */
  surface: SurfaceType;
  /** Wheel mud coating level (0..1) — drives concrete mud carry-out tracks! */
  mudCoat: number;
  /** Physics substep dt (s) */
  dt: number;
  /** Which tread rolls here (see treads.ts), 0 when not told */
  tread?: number;
  /** How long one repeat of the tread is (m) */
  repeatM?: number;
  // --- exact tyre geometry; only the locally simulated vehicle fills these in -----------------------------------
  wheelIndex?: number;
  hubX?: number;
  hubY?: number;
  hubZ?: number;
  /** Wheel plane axes: forward and up (unit) */
  fX?: number;
  fY?: number;
  fZ?: number;
  upX?: number;
  upY?: number;
  upZ?: number;
  tireRadiusM?: number;
  /** Largest tyre deflection (m) */
  deflectionM?: number;
  /** See TireDeformationTelemetry.arcC/L/R */
  arcC?: Float32Array;
  arcL?: Float32Array;
  arcR?: Float32Array;
  /** Sideways speed of the contact patch towards the wheel's left (m/s) */
  latVelMs?: number;
  /** Forward speed of the contact patch (m/s) */
  rollSpeedMs?: number;
}
