import type * as THREE from 'three';

const FLOOR = 0.7;
/** Seconds another resolution gets to prove itself, after the first uneven frames */
const SETTLE = 0.3;
const TRIAL = 1.8;
/** A change of the frame time smaller than this is noise */
const GAIN = 0.9;

/**
 * Holds ~60 FPS by scaling the render resolution. Drops quickly when frames run long and
 * creeps back up slowly; a level that just failed is not retried for a while, and for longer
 * each time it fails. A machine with power to spare goes above the screen's own resolution,
 * which smooths the fine edges of the trucks.
 *
 * Long frames are often the processor's doing, and then fewer pixels only make the picture
 * coarse. So the first drop is on trial: without a real gain it is taken back.
 */
export class ResolutionGovernor {
  private maxRatio = 1;
  private scale = 1;
  private ceiling = 1;
  private ceilingTimer = 0;
  private wait = 25;
  private top = 1;
  private slow = 0;
  private fast = 0;
  /** Running mean of the frame time, about a second long */
  private mean = 1 / 60;
  private trial: { from: number; before: number; time: number; sum: number; n: number } | null = null;
  /** Seconds during which long frames are known not to be about pixels */
  private pardon = 0;
  private pardonNext = 20;
  /** Seconds spent below the full picture, and after how many the full one is tried again */
  private below = 0;
  private recheck = 15;
  private warm = 6;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.rebase();
  }

  /** Call after the quality preset changed the pixel ratio. */
  rebase(): void {
    this.maxRatio = this.renderer.getPixelRatio();
    // Room above the preset: up to 1.5 samples a pixel on an ordinary screen, none on phones or when the preset asks for less.
    const roomy = this.maxRatio >= 1 && !window.matchMedia('(pointer: coarse)').matches;
    this.top = roomy ? Math.max(1, Math.min(1.5, 2900 / Math.max(1, window.innerWidth)) / this.maxRatio) : 1;
    this.scale = 1;
    this.ceiling = this.top;
    this.ceilingTimer = this.pardon = 0;
    this.wait = 25;
    this.pardonNext = 20;
    this.below = 0;
    this.recheck = 15;
    this.trial = null;
    this.slow = this.fast = 0;
  }

  /** While a map loads: the first seconds after it are uneven whatever the resolution. */
  settle(): void {
    this.warm = 6;
  }

  frame(dt: number): void {
    // Tab switches and loading hitches say nothing about GPU load.
    if (dt <= 0 || dt > 0.12) return;
    this.mean += (dt - this.mean) * Math.min(1, dt);
    if (this.warm > 0) {
      this.warm -= dt;
      return;
    }
    if (this.ceilingTimer > 0 && (this.ceilingTimer -= dt) <= 0) this.ceiling = this.top;
    if (this.pardon > 0) this.pardon -= dt;
    if (this.trial) {
      this.judge(this.trial, dt);
      return;
    }

    if (dt > 0.0195) {
      // A single hitch is not a slow GPU: it counts as one slow frame, however long it took.
      this.slow += Math.min(dt, 0.025);
      this.fast = Math.max(0, this.fast - dt * 2);
    } else {
      this.fast += dt;
      this.slow = Math.max(0, this.slow - dt * 1.5);
    }
    if (this.scale < 1 && (this.below += dt) > this.recheck) this.test(1);
    else if (this.slow > 0.6) {
      if (this.scale > 1) {
        this.fail(240);
        this.apply(Math.max(1, this.scale - 0.2));
      } else if (this.scale === 1) {
        if (this.pardon <= 0) this.test(FLOOR);
      } else if (this.scale > FLOOR) {
        this.fail(60);
        this.apply(this.scale - 0.1);
      }
    } else if (this.fast > (this.scale < 1 ? 3 : 5) && this.scale < this.ceiling - 0.001) {
      this.apply(this.scale < 1 ? Math.min(1, this.ceiling, this.scale + 0.05) : Math.min(this.ceiling, this.scale + 0.05));
    }
  }

  /** The present level is too much: not again for a while. */
  private fail(longest: number): void {
    this.ceiling = this.scale - 0.05;
    this.ceilingTimer = this.wait;
    this.wait = Math.min(longest, this.wait * 2.5);
  }

  private test(to: number): void {
    this.trial = { from: this.scale, before: this.mean, time: 0, sum: 0, n: 0 };
    this.apply(to);
  }

  private judge(t: NonNullable<ResolutionGovernor['trial']>, dt: number): void {
    t.time += dt;
    if (t.time < SETTLE) return;
    t.sum += dt;
    t.n++;
    if (t.time < SETTLE + TRIAL) return;
    this.trial = null;
    this.slow = this.fast = this.below = 0;
    const mean = t.sum / t.n;
    if (t.from === 1) {
      if (mean < t.before * GAIN) {
        // Fewer pixels help: stay down and creep back up to what still fits
        this.ceiling = 0.95;
        this.ceilingTimer = this.wait;
        this.wait = Math.min(60, this.wait * 2.5);
        this.pardonNext = 20;
        return;
      }
    } else if (mean * GAIN > t.before) {
      // The full picture does cost frames: back down, and ask less often
      this.recheck = Math.min(240, this.recheck * 2);
      this.apply(t.from);
      return;
    }
    // Pixels are not what holds the frames up
    this.pardon = this.pardonNext;
    this.pardonNext = Math.min(240, this.pardonNext * 2);
    this.recheck = 15;
    this.ceiling = Math.max(this.ceiling, 1);
    this.apply(1);
  }

  private apply(s: number): void {
    this.scale = Math.max(FLOOR, s);
    this.slow = this.fast = 0;
    this.renderer.setPixelRatio(this.maxRatio * this.scale);
  }
}
