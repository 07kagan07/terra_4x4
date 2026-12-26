import type * as THREE from 'three';

/**
 * Holds ~60 FPS by scaling the render resolution. Drops quickly when frames run long and
 * creeps back up slowly; a level that just failed is not retried for a while.
 */
export class ResolutionGovernor {
  private maxRatio: number;
  private scale = 1;
  private ceiling = 1;
  private ceilingTimer = 0;
  private slow = 0;
  private fast = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.maxRatio = renderer.getPixelRatio();
  }

  /** Call after the quality preset changed the pixel ratio. */
  rebase(): void {
    this.maxRatio = this.renderer.getPixelRatio();
    this.scale = this.ceiling = 1;
    this.slow = this.fast = 0;
  }

  frame(dt: number): void {
    // Tab switches and loading hitches say nothing about GPU load.
    if (dt <= 0 || dt > 0.12) return;
    if (this.ceilingTimer > 0 && (this.ceilingTimer -= dt) <= 0) this.ceiling = 1;

    if (dt > 0.0195) {
      // A single hitch is not a slow GPU: it counts as one slow frame, however long it took.
      this.slow += Math.min(dt, 0.025);
      this.fast = 0;
    } else {
      this.fast += dt;
      this.slow = Math.max(0, this.slow - dt * 1.5);
    }
    if (this.slow > 0.6 && this.scale > 0.6) {
      this.ceiling = this.scale - 0.05;
      this.ceilingTimer = 25;
      this.apply(this.scale - (dt > 0.028 ? 0.2 : 0.1));
    } else if (this.fast > 3 && this.scale < this.ceiling) {
      this.apply(Math.min(this.ceiling, this.scale + 0.05));
    }
  }

  private apply(s: number): void {
    this.scale = Math.max(0.6, s);
    this.slow = this.fast = 0;
    this.renderer.setPixelRatio(this.maxRatio * this.scale);
  }
}
