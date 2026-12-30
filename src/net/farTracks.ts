import type { WheelSoilStamp } from '../physics/soilDeformationTypes';

const CELL = 4, WIDTH = 10;
/** About a quarter of an hour of three trucks driving without a pause */
const MOST = 150000;
/** Cells around the truck that are looked at, and how long one frame may spend on them */
const REACH = 5, BUDGET_MS = 1.5;

/**
 * The ground is only kept in detail around the own truck. What friends dig further away is noted down here and pressed
 * into the ground as soon as one gets there.
 */
export class FarTracks {
  /** x, z, previous x, previous z, heading x, heading z, depth, tyre width, mud on the tyre, tread in turn */
  private readonly cells = new Map<string, number[]>();
  private count = 0;

  clear(): void { this.cells.clear(); this.count = 0; }

  add(s: WheelSoilStamp): void {
    const key = `${Math.floor(s.x / CELL)}/${Math.floor(s.z / CELL)}`;
    let c = this.cells.get(key);
    if (!c) this.cells.set(key, (c = []));
    c.push(s.x, s.z, s.prevX, s.prevZ, s.fwdX, s.fwdZ, s.sinkageM, s.tireWidthM, s.mudCoat, s.tread ?? 0);
    this.count++;
    // The oldest places are forgotten first
    while (this.count > MOST) {
      const [k, old] = this.cells.entries().next().value!;
      this.cells.delete(k);
      this.count -= old.length / WIDTH;
    }
  }

  /** Presses in what lies around x, z. `has` tells whether the ground is there in detail; `s` is a stamp to write into */
  replay(x: number, z: number, s: WheelSoilStamp, has: (x: number, z: number) => boolean, press: (s: WheelSoilStamp) => void): void {
    if (this.count === 0) return;
    const end = performance.now() + BUDGET_MS, cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let j = cz - REACH; j <= cz + REACH; j++) for (let i = cx - REACH; i <= cx + REACH; i++) {
      const key = `${i}/${j}`, c = this.cells.get(key);
      if (!c) continue;
      const x0 = i * CELL, z0 = j * CELL;
      if (!has(x0, z0) || !has(x0 + CELL, z0) || !has(x0, z0 + CELL) || !has(x0 + CELL, z0 + CELL)) continue;
      while (c.length > 0) {
        if (performance.now() > end) return;
        [s.x, s.z, s.prevX, s.prevZ, s.fwdX, s.fwdZ, s.sinkageM, s.tireWidthM, s.mudCoat, s.tread] = c.splice(c.length - WIDTH, WIDTH);
        this.count--;
        press(s);
      }
      this.cells.delete(key);
    }
  }
}
