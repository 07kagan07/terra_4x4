import type { VehicleSpec } from '../vehicles/specs';

export const WHEEL_NAMES = ['ön sol', 'ön sağ', 'arka sol', 'arka sağ'] as const;
/** The same with the Turkish genitive the messages need: "ön sol aks". */
export const axleList = (mask: number): string => WHEEL_NAMES.filter((_, i) => mask & (1 << i)).join(', ');

/**
 * Fatigue of the four half shafts. Below its strength a shaft lives for ever. Above it, it twists: the more, the
 * faster it gives way. An open differential halves the torque between two wheels, so one shaft rarely sees that much;
 * a locked one can send everything through the single wheel that still grips.
 */
export class AxleStress {
  /** 0 = as new, 1 = snapped */
  readonly wear = new Float64Array(4);
  /** Torque through the shaft against its strength right now, smoothed. */
  readonly strain = new Float64Array(4);
  /** Bit i = half shaft i is broken. */
  broken = 0;
  /** 0 = unbreakable, 1 = as built, 2 = twice as delicate */
  delicacy = 1;
  /** Set when a shaft lets go; the game reads and clears it. */
  justBroke = -1;

  repair(): void {
    this.wear.fill(0);
    this.strain.fill(0);
    this.broken = 0;
    this.justBroke = -1;
  }

  snap(i: number): void {
    if (this.broken & (1 << i)) return;
    this.broken |= 1 << i;
    this.wear[i] = 1;
    this.strain[i] = 0;
    this.justBroke = i;
  }

  update(dt: number, shaftNm: Float64Array, spec: VehicleSpec, steer: number): void {
    // A CV joint at full lock carries little more than half of what it does straight ahead
    const lock = Math.min(1, Math.abs(steer) / ((spec.maxSteerDeg * Math.PI) / 180));
    for (let i = 0; i < 4; i++) {
      if (this.broken & (1 << i)) continue;
      const limit = i < 2 ? spec.frontShaftNm * (1 - 0.45 * lock * lock) : spec.rearShaftNm;
      this.strain[i] += (Math.abs(shaftNm[i]) / limit - this.strain[i]) * Math.min(1, dt * 30);
      const over = this.strain[i] - 1;
      if (over <= 0 || this.delicacy <= 0) continue;
      this.wear[i] += (0.3 + over * over * 8) * over * this.delicacy * dt;
      if (this.wear[i] >= 1) this.snap(i);
    }
  }
}
