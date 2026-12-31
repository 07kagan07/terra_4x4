import { VehicleSpec, DriveMode, sampleEngineTorque } from '../vehicles/specs';

const RPM = 60 / (2 * Math.PI);
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** What the wheels feel this step; indices FL, FR, RL, RR. */
export interface WheelLoads {
  omega: Float64Array;
  /** Tyre reaction on the wheel (N m, + = brakes a forward rolling wheel) and its slope against wheel speed. */
  react: Float64Array;
  slope: Float64Array;
  /** Friction brake torque available (N m, >= 0). */
  brake: Float64Array;
}

export interface DriveRequest {
  throttle: number;
  brake: number;
  handbrake: boolean;
  mode: DriveMode;
  manual: boolean;
  /** Lever in S */
  sport: boolean;
  rearLock: boolean;
  frontLock: boolean;
  /** The driver left the brake-based traction control on. */
  traction: boolean;
  flooded: boolean;
  /** Water stands over the air intake: not even a limp is left */
  drowned: boolean;
  forwardSpeed: number;
  effRadius: number;
  steerAbs: number;
  massKg: number;
  /** Bit i = the half shaft of wheel i is broken. */
  broken: number;
}

/** Wheel, tyre, disc and half shaft (kg m^2). */
const WHEEL_INERTIA = 2.8;
/** What is left of a broken half shaft in the differential. */
const STUB_INERTIA = 0.3;
/** Below this a braked wheel counts as standing (rad/s). */
const STICK = 0.003;

/**
 * Engine, converter with lock-up clutch, gearbox, transfer case and differentials. The four wheel speeds and the
 * engine speed are solved together (implicitly), so locks, clutches and brakes can be as stiff as the real parts.
 */
export class Powertrain {
  gear = 1;
  omegaE = 78;
  /** 0..1 of the boost the engine can use. */
  boost = 0;
  lock = 0;
  coolantC = 84;
  /** Torque at the flywheel (N m), < 0 when the engine is dragged along. */
  flywheelNm = 0;
  combustionNm = 0;
  /** Gearbox output into both axles, at the wheels (N m). */
  wheelNm = 0;
  /** Torque on the rear pinion (N m): rolls the beam axle against the frame. */
  rearPinionNm = 0;
  converterSlip = 0;
  shiftLeft = 0;
  shiftTime = 0.3;
  /** The box holds its gear and keeps crawling at idle until it is braked to a stop. */
  crawling = false;
  readonly edl = new Float64Array(4);
  /** Torque each half shaft passes on to its wheel (N m). */
  readonly shaftNm = new Float64Array(4);
  /** Speed of the differential's four outputs: the wheel's own, or that of the stub once the shaft is broken. */
  private readonly side = new Float64Array(4);
  private wasBroken = 0;
  private shiftDir = 0;
  private cooldown = 0;
  private idleInt = 0;
  private drive = 0;
  private stuckTime = 0;
  private accel = 0;
  private prevSpeed = 0;
  private readonly A = new Float64Array(30);
  private readonly share = new Float64Array(4);
  private readonly q = new Float64Array(4);

  constructor(private spec: VehicleSpec) { this.reset(spec, true); }

  reset(spec: VehicleSpec, cold: boolean): void {
    this.spec = spec;
    this.gear = 1;
    this.omegaE = spec.idleRpm / RPM;
    this.boost = this.lock = this.flywheelNm = this.combustionNm = this.wheelNm = this.rearPinionNm = 0;
    this.converterSlip = this.shiftLeft = this.shiftDir = this.cooldown = this.idleInt = this.drive = 0;
    this.stuckTime = this.accel = this.prevSpeed = 0;
    this.crawling = false;
    this.edl.fill(0);
    this.shaftNm.fill(0);
    this.wasBroken = 0;
    if (cold || !Number.isFinite(this.coolantC)) this.coolantC = 84;
  }

  get rpm(): number { return this.omegaE * RPM; }
  get shifting(): boolean { return this.shiftLeft > 0; }

  ratio(gear: number, mode: DriveMode): number {
    const s = this.spec;
    return (gear < 0 ? -s.reverseRatio : s.gearRatios[Math.max(0, gear - 1)]) * s.finalDriveRatio * (mode === '4L' ? s.lowRangeRatio : 1);
  }

  /** Every gear change goes through here: the clutches let go for a moment and take up the new ratio. */
  select(gear: number, mode: DriveMode): void {
    if (gear === this.gear) return;
    this.shiftDir = gear > this.gear && this.gear > 0 ? 1 : -1;
    this.gear = gear;
    this.shiftTime = this.spec.shiftTimeS * (mode === '4L' ? 1.15 : 1);
    this.shiftLeft = this.shiftTime;
    this.cooldown = this.shiftTime + 0.25;
  }

  /** True when the lower gear would not throw the engine past its limit. */
  canSelect(gear: number, mode: DriveMode, speed: number, effRadius: number): boolean {
    return Math.abs((speed / effRadius) * this.ratio(gear, mode)) * RPM < this.spec.redlineRpm + 150;
  }

  /** Locked differential: both wheels of the axle turn as one. */
  private tie(a: number, b: number): void {
    const A = this.A, k = 9e4;
    A[a * 7] += k; A[b * 7] += k; A[a * 6 + b] -= k; A[b * 6 + a] -= k;
  }

  /** Revs at which the engine gives in with this much pedal */
  private reach(throttle: number): number { return this.spec.idleRpm + 300 + (this.spec.redlineRpm - this.spec.idleRpm) * Math.pow(throttle, 0.65); }

  private autoShift(r: DriveRequest, turbineRpm: number): void {
    const s = this.spec, low = r.mode === '4L', n = this.gear, N = s.gearRatios.length, th = r.throttle;
    if (n < 1 || this.shiftLeft > 0) return;
    const groundRpm = Math.max(0, r.forwardSpeed / r.effRadius) * this.ratio(n, r.mode) * RPM;
    const rpm = Math.min(turbineRpm, groundRpm * 1.3 + 60);
    if (r.manual) {
      // Tiptronic habit: never left lugging in a tall gear at a standstill.
      if (!low && n > 2 && groundRpm < 550) this.select(n - 1, r.mode);
      return;
    }
    if (this.cooldown > 0) return;
    // S: higher up in the revs at every pedal position, with the full pedal close to the limit
    const lo = (low ? 2100 : 1700) + (r.sport ? 700 : 0), hi = r.sport ? s.redlineRpm - 250 : s.shiftUpRpm + (low ? 350 : 150);
    // ... but never beyond the revs that this pedal can reach, or the box would wait for ever
    const up = Math.min(lo + (hi - lo) * Math.min(1, th * 1.1), r.sport ? this.reach(th) - 350 : Infinity);
    if (n < N) {
      const step = s.gearRatios[n] / s.gearRatios[n - 1];
      if (th > 0.06 && r.brake < 0.05 && rpm > up && r.forwardSpeed > 1) {
        // Would the next gear still pull this load? In mud or uphill the box stays down.
        const force = this.wheelNm / r.effRadius, resist = force - r.massKg * this.accel;
        const next = sampleEngineTorque(s, rpm * step) * th * this.ratio(n + 1, r.mode) * 0.9 / r.effRadius;
        if (next > resist * 1.08) { this.select(n + 1, r.mode); return; }
      } else if (th <= 0.06 && rpm > s.redlineRpm + 60) { this.select(n + 1, r.mode); return; }
    }
    if (n > 1) {
      const step = s.gearRatios[n - 2] / s.gearRatios[n - 1], lower = rpm * step;
      const down = (low ? 1150 : 1050) + 800 * th * th;
      const kick = th > 0.75 && lower < up * 0.86;
      const struggling = th > 0.5 && this.accel < -0.15 && lower < up * 0.93;
      // S takes the next one down early, for pull and engine braking, unless it would have to go up again at once
      const early = r.sport && rpm < down + 600 && lower < (th > 0.06 ? up : lo) * 0.86;
      if (rpm < down || early || kick || struggling) this.select(n - 1, r.mode);
    }
  }

  step(dt: number, r: DriveRequest, w: WheelLoads): void {
    const s = this.spec, wheel = w.omega, om = this.side, low = r.mode === '4L';
    // A broken half shaft: the differential turns a loose stub, and the wheel only rolls along and brakes.
    for (let i = 0; i < 4; i++) if (!(r.broken & this.wasBroken & (1 << i))) om[i] = wheel[i];
    this.wasBroken = r.broken;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.accel += ((r.forwardSpeed - this.prevSpeed) / dt - this.accel) * Math.min(1, dt * 5);
    this.prevSpeed = r.forwardSpeed;

    // Which wheels the gearbox output turns, and by how much each.
    const sh = this.share, f = r.mode === '2H' ? 0 : r.mode === '4A' ? s.awdFrontSplit : 0.5;
    sh[0] = sh[1] = f * 0.5;
    sh[2] = sh[3] = (1 - f) * 0.5;
    let out = 0;
    for (let i = 0; i < 4; i++) out += sh[i] * om[i];
    this.autoShift(r, Math.abs(out * this.ratio(this.gear, r.mode)) * RPM);
    const G = this.ratio(this.gear, r.mode);
    let wt = out * G;

    // Crawl at idle in low range or in a manually chosen gear; otherwise the box goes neutral when it stands.
    const v = Math.abs(r.forwardSpeed);
    if (r.throttle > 0.05) { this.crawling = r.manual || (low && this.gear > 0); this.stuckTime = 0; }
    else {
      this.stuckTime = v < 0.05 ? this.stuckTime + dt : 0;
      if (((r.brake > 0.25 || r.handbrake) && v < 0.15) || this.stuckTime > 0.8) this.crawling = false;
    }

    // --- shift: torque hand-over ---
    let hold = 1, cut = 1;
    if (this.shiftLeft > 0) {
      this.shiftLeft = Math.max(0, this.shiftLeft - dt);
      const u = 1 - this.shiftLeft / this.shiftTime;
      hold = u < 0.25 ? 1 - 3.1 * u : 0.225 + 0.775 * clamp((u - 0.45) / 0.55, 0, 1);
      if (this.shiftDir > 0) cut = u < 0.75 ? 0.25 : 0.25 + 3 * (u - 0.75);
      else if (Math.abs(wt) > this.omegaE + 10) cut = 1;
    }

    // --- engine ---
    const we = this.omegaE, rpm = we * RPM, idle = s.idleRpm / RPM;
    const fric = s.engineBrakeNm * (0.32 + (0.68 * rpm) / s.redlineRpm) + Math.max(0, rpm - s.redlineRpm) * 0.9;
    const curve = sampleEngineTorque(s, rpm);
    const wake = clamp((rpm - 900) / 900, 0, 1);
    const need = r.flooded ? 0 : wake * Math.min(1, r.throttle * 1.25) * cut;
    const spool = s.turboLagS * clamp(2000 / Math.max(700, rpm), 0.55, 2.2);
    this.boost += (need - this.boost) * Math.min(1, dt / (need > this.boost ? spool : spool * 0.6));
    const na = Math.min(curve, s.naTorqueNm);
    const heat = 1 - 0.22 * clamp((this.coolantC - 114) / 10, 0, 1);
    const air = (na + (curve - na) * Math.min(1, this.boost * 1.06)) * heat * (r.drowned ? 0 : r.flooded ? 0.12 : 1);
    // The pedal asks for a share of the full curve and gives in as the revs rise past what it stands for, so a gentle
    // foot keeps spinning wheels slow. Without boost the engine cannot burn all of it yet.
    const rise = this.reach(r.throttle);
    const ask = r.throttle > 0 ? Math.pow(r.throttle, 0.8) * (curve + fric) * clamp((rise - rpm) / 700 + 0.3, 0, 1) : 0;
    const pedal = Math.min(ask, air + fric) * cut * (rpm > s.redlineRpm ? 0 : 1);
    const err = idle - we;
    this.idleInt = clamp(this.idleInt + err * 22 * dt, 0, na);
    const gov = r.flooded ? 0 : clamp(fric + 7 * err + this.idleInt, 0, na * 1.15 + fric);
    const governing = gov > pedal;
    if (!governing) this.idleInt *= 1 - Math.min(1, dt * 3);
    const burn = governing ? gov : pedal;
    this.combustionNm = burn;

    // --- converter ---
    const wantDrive = r.throttle > 0.03 || this.crawling || Math.abs(wt) > we ? 1 : 0;
    this.drive += clamp(wantDrive - this.drive, -dt * 5, dt * 7);
    const e = hold * this.drive;
    const stall = s.stallRpm / RPM, C = (sampleEngineTorque(s, s.stallRpm) / (stall * stall)) * e;
    let fluid: number, tr = 1;
    if (wt <= we) {
      const sr = Math.max(-0.3, wt / Math.max(20, we)), k = sr > 0 ? sr * sr * sr : 0;
      fluid = C * we * we * (1 - k * k);
      tr = 1 + (s.stallTorqueRatio - 1) * Math.max(0, 1 - Math.max(0, sr) / 0.86);
    } else {
      const sr = we / wt, k = sr * sr * sr;
      fluid = -C * wt * wt * (1 - k * k);
    }
    const cp = 3.2 * C * Math.max(we, wt);
    const lockRpm = r.throttle > 0.05 ? 1200 + 500 * r.throttle * r.throttle : 1000;
    const canLock = this.shiftLeft <= 0 && (this.gear > 1 || low || r.manual || r.throttle < 0.05);
    const wtRpm = wt * RPM;
    const wantLock = canLock && wtRpm > (this.lock > 0.5 ? lockRpm - 230 : lockRpm) ? 1 : 0;
    this.lock += clamp(wantLock - this.lock, -dt * 9, dt * 2.6);
    const cap = this.lock * this.lock * sampleEngineTorque(s, 2000) * 1.35 * hold;
    const cl = cap / Math.max(0.6, Math.abs(we - wt));

    // --- wheels, differentials, engine: one implicit system ---
    const A = this.A, q = this.q, over = fluid < 0 || (r.throttle < 0.03 && wt > we);
    const eta = over ? 1.06 : 0.9;
    A.fill(0);
    for (let i = 0; i < 4; i++) {
      const o = i * 6, tb = w.brake[i] + this.edl[i];
      q[i] = sh[i] * G;
      if (r.broken & (1 << i)) {
        A[o + i] = STUB_INERTIA / dt + 0.6;
        A[o + 5] = (STUB_INERTIA / dt) * om[i];
        const c = tb > 0 ? tb / Math.max(STICK, Math.abs(wheel[i])) : 0, m = WHEEL_INERTIA / dt + w.slope[i];
        let x = (m * wheel[i] - w.react[i]) / (m + c + 0.6);
        if (w.brake[i] > 0 && Math.abs(wheel[i]) <= STICK && Math.abs(x) <= STICK) x = 0;
        wheel[i] = x;
        continue;
      }
      const cb = tb > 0 ? tb / Math.max(STICK, Math.abs(om[i])) : 0;
      A[o + i] = WHEEL_INERTIA / dt + w.slope[i] + cb + 0.6;
      A[o + 5] = (WHEEL_INERTIA / dt + w.slope[i]) * om[i] - w.react[i];
    }
    if (r.rearLock) this.tie(2, 3);
    if (r.frontLock && f > 0) this.tie(0, 1);
    if (f > 0) {
      const d = 0.5 * (om[0] + om[1] - om[2] - om[3]);
      // 4H/4L: dog clutch. 4A: the Torsen's friction grows with the torque it carries.
      const k = (r.mode === '4A' ? (180 + 0.42 * Math.abs(this.wheelNm)) / Math.max(0.12, Math.abs(d)) : 1.2e5) * 0.25;
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) A[i * 6 + j] += i < 2 === j < 2 ? k : -k;
    }
    const p0 = fluid - cp * (we - wt), It = 0.06 / dt;
    for (let i = 0; i < 4; i++) {
      const qi = q[i];
      if (qi === 0) continue;
      const o = i * 6, g = eta * (tr * cp + cl);
      for (let j = 0; j < 4; j++) A[o + j] += qi * (g + It) * q[j];
      A[o + 4] -= qi * g;
      A[o + 5] += qi * (eta * tr * p0 + It * wt);
    }
    const kGov = governing ? 7 : 0, Ie = s.engineInertia / dt;
    for (let j = 0; j < 4; j++) A[24 + j] = -(cp + cl) * q[j];
    A[28] = Ie + cp + cl + kGov;
    A[29] = (Ie + kGov) * we + burn - fric - p0;

    // Diagonally dominant: plain elimination.
    for (let c = 0; c < 4; c++) {
      const inv = 1 / A[c * 7];
      for (let i = c + 1; i < 5; i++) {
        const m = A[i * 6 + c] * inv;
        if (m === 0) continue;
        for (let j = c; j < 6; j++) A[i * 6 + j] -= m * A[c * 6 + j];
      }
    }
    const newE = clamp(A[29] / A[28], 42, 640);
    A[29] = newE;
    let rearNm = 0;
    for (let i = 3; i >= 0; i--) {
      let b = A[i * 6 + 5] - A[i * 6 + 4] * newE;
      for (let j = i + 1; j < 4; j++) b -= A[i * 6 + j] * A[j * 6 + 5];
      A[i * 6 + 5] = b / A[i * 7];
    }
    let newT = 0;
    for (let i = 0; i < 4; i++) {
      let x = A[i * 6 + 5];
      newT += q[i] * x;
      if (r.broken & (1 << i)) { this.shaftNm[i] = 0; continue; }
      // A brake that is stronger than the load holds the wheel dead still.
      if (w.brake[i] > 0 && Math.abs(om[i]) <= STICK && Math.abs(x) <= STICK) x = 0;
      const grip = (WHEEL_INERTIA / dt) * (x - om[i]) + w.react[i] + w.slope[i] * (x - om[i]) + (w.brake[i] > 0 ? Math.min(w.brake[i], w.brake[i] * Math.abs(x) / STICK) * Math.sign(x) : 0);
      this.shaftNm[i] = grip;
      if (i > 1) rearNm += grip;
      newT += q[i] * (x - A[i * 6 + 5]);
      A[i * 6 + 5] = x;
    }
    for (let i = 0; i < 4; i++) {
      om[i] = A[i * 6 + 5];
      if (!(r.broken & (1 << i))) wheel[i] = om[i];
    }

    const tp = p0 + cp * (newE - newT), tl = cl * (newE - newT);
    this.wheelNm = eta * (tr * tp + tl) * G;
    this.rearPinionNm = clamp(rearNm / s.finalDriveRatio, -3500, 3500);
    this.omegaE = newE;
    this.flywheelNm = burn - fric;
    this.converterSlip = clamp((newE - newT) / Math.max(20, newE), -1, 1);

    // --- brake-based traction control on spinning wheels (not in 2H) ---
    for (let a = 0; a < 4; a += 2) {
      const d = Math.abs(wheel[a]) - Math.abs(wheel[a + 1]);
      const thr = 1.8 + r.steerAbs * v * 0.5;
      const on = s.hasEDL && r.traction && f > 0 && r.throttle > 0.05 && !(a === 0 ? r.frontLock : r.rearLock);
      const t = on ? Math.min(850, Math.max(0, Math.abs(d) - thr) * 170) : 0;
      const ia = d > 0 ? a : a + 1, ib = d > 0 ? a + 1 : a;
      this.edl[ia] += (t - this.edl[ia]) * Math.min(1, dt * 4);
      this.edl[ib] *= 1 - Math.min(1, dt * 12);
      if (this.edl[ib] < 1) this.edl[ib] = 0;
      if (this.edl[ia] < 1) this.edl[ia] = 0;
    }

    // --- coolant: a third of the fuel heat plus what the converter burns, against radiator and fan ---
    const power = Math.max(0, burn) * newE;
    const churn = Math.max(0, tp * newE - tr * tp * newT) + Math.max(0, tl * (newE - newT));
    const open = clamp((this.coolantC - 86) / 8, 0.04, 1), fan = 1 + 0.35 * clamp((this.coolantC - 98) / 8, 0, 1);
    const airFlow = 0.55 + 0.45 * clamp(newE / 250, 0, 1) + v * 0.045;
    this.coolantC += (((power * 0.62 + churn * 0.8) / 1000 + 1.2 - s.coolingKwPerK * open * fan * airFlow * (this.coolantC - 25)) / 85) * dt;
    this.coolantC = clamp(this.coolantC, 25, 126);
  }
}
