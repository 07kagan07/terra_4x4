import type { VehiclePhysics } from '../physics/vehiclePhysics';

export const TANK_L = 70;
/** One small canister: enough to reach a friend or the next workshop */
export const CAN_L = 8;
/** Minutes of play should count, so the engine drinks several times what a real one does. */
const THIRST = 4;
/** kWh of shaft work out of one litre of diesel */
const KWH_PER_L = 3.5;

/** Fuel, tyres and engine of the player's truck. Half shafts live in AxleStress. */
export class TruckCondition {
  fuel = TANK_L;
  tank = TANK_L;
  /** 0 = whole, 1 = finished */
  engine = 0;
  readonly tyre = new Float64Array(4);
  /** Bit i = tyre i has no air. */
  flats = 0;
  spare = 1;
  /** Litres in the canister on the back */
  can = CAN_L;
  /** 0 = nothing breaks and the tank never empties, 1 = realistic, 2 = delicate */
  level = 1;
  skid = false;
  /** Set when something happens; the game reads and clears it. */
  event: 'flat' | 'engine' | 'dry' | null = null;
  eventWheel = 0;
  private lastFuel = TANK_L;
  private lastEngine = 0;

  repair(): void {
    this.engine = this.lastEngine = 0;
    this.tyre.fill(0);
    this.flats = 0;
    this.spare = 1;
    this.can = CAN_L;
    this.fuel = this.lastFuel = this.tank;
    this.event = null;
  }

  /** What a repair at a station costs. */
  bill(): number {
    let flats = 0;
    for (let i = 0; i < 4; i++) flats += (this.flats >> i) & 1;
    return Math.round((this.tank - this.fuel) * 2 + this.engine * 500 + flats * 90 + (1 - this.spare) * 90);
  }

  get broken(): boolean { return this.flats !== 0 || this.engine > 0.25 || this.fuel < this.tank * 0.12; }

  pourCan(): void { this.fuel = Math.min(this.tank, this.fuel + this.can); this.can = 0; }

  changeWheel(): boolean {
    if (!this.flats || this.spare < 1) return false;
    const i = Math.log2(this.flats & -this.flats);
    this.flats &= ~(1 << i);
    this.tyre[i] = 0;
    this.spare--;
    return true;
  }

  /** Once per frame, after the physics steps. */
  update(dt: number, p: VehiclePhysics, impact: number): void {
    if (this.level <= 0) {
      this.flats = this.engine = 0;
      this.fuel = this.tank;
    } else if (dt > 0) {
      const kw = Math.max(0, p.flywheelTorqueNm) * p.rpm * 0.10472e-3;
      if (this.fuel > 0) this.fuel = Math.max(0, this.fuel - ((kw / KWH_PER_L + 0.8) * THIRST * dt) / 3600);
      let harm = 0;
      // Head-on hits reach the radiator, a boiling engine warps, water gets into the intake
      if (impact > 4.5) harm += (impact - 4.5) * 0.045 * (this.skid ? 0.5 : 1);
      if (p.bellyForceN > 60000) harm += (p.bellyForceN - 60000) * 1e-6 * dt * 6 * (this.skid ? 0.5 : 1);
      if (p.coolantTempC > 121) harm += (p.coolantTempC - 121) * 0.002 * dt;
      if (p.engineFlooded) harm += 0.025 * dt;
      this.engine = Math.min(1, this.engine + harm * this.level);
      for (let i = 0; i < 4; i++) {
        const w = p.wheels[i];
        if (this.flats & (1 << i) || !w.grounded) continue;
        // A stone pinches the tyre against the rim: hard hits on hard ground, worse with little air
        const hard = w.surface === 'rock' || w.surface === 'gravel' || w.surface === 'packed_dirt' || w.surface === 'asphalt';
        const hit = w.compVel - (hard ? 2.6 : 3.6) - (p.tirePsi - 14) * 0.02;
        if (hit > 0) this.tyre[i] += hit * dt * 4 * this.level;
        if (w.surface === 'rock' && Math.abs(w.slipRatio) > 0.5) this.tyre[i] += dt * 0.006 * this.level;
        if (this.tyre[i] >= 1) {
          this.flats |= 1 << i;
          this.event = 'flat';
          this.eventWheel = i;
        }
      }
      if (this.fuel <= 0 && this.lastFuel > 0) this.event = 'dry';
      if (Math.floor(this.engine * 4) > Math.floor(this.lastEngine * 4)) this.event = 'engine';
    }
    this.lastFuel = this.fuel;
    this.lastEngine = this.engine;
    p.flats = this.flats;
    p.fuelEmpty = this.fuel <= 0;
    p.powerScale = 1 - 0.6 * this.engine;
  }
}
