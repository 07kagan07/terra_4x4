import * as THREE from 'three';
import type { GameWorld } from '../world/worldTypes';
import { RoadNet } from './roadNet';

interface Spot { x: number; z: number }
/** Shows the way to the goal of a job: the line for the maps and a sign over the goal. */
export class JobGuide {
  /** Metres still to drive */
  left = 0;
  /** Where to steer now, seen from the nose of the truck: 0 = straight on, positive = left (rad) */
  turn = 0;
  /** Way from the truck to the goal, x and z in turn */
  line: number[] = [];

  private world: GameWorld | null = null;
  private X: number[] = [];
  private Z: number[] = [];
  private S: number[] = [];
  /** Only one way round, the end leads on to the start */
  private loop = false;
  /** Roads in every direction instead of one way */
  private net: RoadNet | null = null;
  /** The same roads for a truck without any parts: jobs must look alike for everybody in a room */
  private bare: RoadNet | null = null;
  /** Parts of the truck at hand */
  own: (part: string) => boolean = () => false;
  private readonly sign = document.createElement('div');
  private readonly signText = document.createElement('b');
  private readonly signDist = document.createElement('span');
  private goal: Spot | null = null;
  private goalY = 0;
  private readonly v = new THREE.Vector3();

  constructor(host: HTMLElement) {
    this.sign.className = 'job-sign hidden';
    this.sign.append(this.signText, this.signDist);
    host.appendChild(this.sign);
  }

  setWorld(world: GameWorld, loop: boolean): void {
    this.world = world;
    this.X = []; this.Z = []; this.S = [];
    const nav = world.getMapNavData?.(), R = nav?.routePts;
    this.net = nav?.ways ? new RoadNet(nav.ways, (q) => this.own(q)) : null;
    this.bare = nav?.ways ? new RoadNet(nav.ways) : null;
    if (R) for (let i = 0; i + 2 < R.length; i += 3) {
      const n = this.X.length, d = n ? Math.hypot(R[i] - this.X[n - 1], R[i + 2] - this.Z[n - 1]) : 0;
      if (n && d < 0.01) continue;
      this.X.push(R[i]); this.Z.push(R[i + 2]); this.S.push(n ? this.S[n - 1] + d : 0);
    }
    const n = this.X.length - 1;
    this.loop = loop && n > 0 && Math.hypot(this.X[n] - this.X[0], this.Z[n] - this.Z[0]) < 250;
    if (this.loop) { this.S.push(this.S[n] + Math.hypot(this.X[n] - this.X[0], this.Z[n] - this.Z[0])); this.X.push(this.X[0]); this.Z.push(this.Z[0]); }
    this.hide();
  }

  hide(): void {
    this.line = [];
    this.goal = null;
    this.sign.classList.add('hidden');
  }

  /** There is a way to follow; on the open test ground there is none */
  get mapped(): boolean { return this.X.length > 1; }

  private get total(): number { return this.S[this.S.length - 1]; }

  /** Nearest place on the way: metres along it and distance to it */
  private project(p: Spot): { s: number; d: number } {
    const { X, Z, S } = this;
    let d2 = Infinity, s = 0;
    for (let i = 0; i + 1 < X.length; i++) {
      const dx = X[i + 1] - X[i], dz = Z[i + 1] - Z[i], t = Math.max(0, Math.min(1, ((p.x - X[i]) * dx + (p.z - Z[i]) * dz) / (dx * dx + dz * dz)));
      const e = (X[i] + dx * t - p.x) ** 2 + (Z[i] + dz * t - p.z) ** 2;
      if (e < d2) { d2 = e; s = S[i] + (S[i + 1] - S[i]) * t; }
    }
    return { s, d: Math.sqrt(d2) };
  }

  private at(s: number): Spot & { i: number } {
    const { X, Z, S } = this, L = this.total;
    s = this.loop ? ((s % L) + L) % L : Math.max(0, Math.min(L, s));
    let a = 0, b = S.length - 1;
    while (b - a > 1) { const m = (a + b) >> 1; if (S[m] <= s) a = m; else b = m; }
    const t = (s - S[a]) / (S[b] - S[a]);
    return { x: X[a] + (X[b] - X[a]) * t, z: Z[a] + (Z[b] - Z[a]) * t, i: a };
  }

  /** Signed metres along the way. On a course everybody drives the same way round, only a goal just behind is reached backwards. */
  private along(from: number, to: number): number {
    if (!this.loop) return to - from;
    const L = this.total, ahead = (((to - from) % L) + L) % L;
    return L - ahead < 250 ? ahead - L : ahead;
  }

  /** Metres to drive between two places */
  distance(a: Spot, b: Spot): number {
    if (this.net) { const r = this.net.route(a, b); return r.len + r.off; }
    if (this.X.length < 2) return Math.hypot(a.x - b.x, a.z - b.z);
    const p = this.project(a), q = this.project(b);
    return Math.abs(this.along(p.s, q.s)) + (p.d > 15 ? p.d : 0) + (q.d > 15 ? q.d : 0);
  }

  /** Metres, hardest level and parts asked for on the best way, the same for every truck */
  plain(a: Spot, b: Spot): { m: number; level: number; needs: string[] } {
    const r = this.bare?.route(a, b);
    return r ? { m: r.len + r.off, level: r.level, needs: r.needs } : { m: this.distance(a, b), level: 1, needs: [] };
  }

  /** The whole way for the large map, x and z in turn */
  path(a: Spot, b: Spot): number[] {
    const out = [a.x, a.z];
    if (this.net) out.push(...this.net.route(a, b).pts);
    else if (this.X.length > 1) {
      const p = this.project(a), way = this.along(p.s, this.project(b).s), step = Math.max(12, Math.abs(way) / 900);
      for (let s = 0; s < Math.abs(way); s += step) { const e = this.at(p.s + Math.sign(way) * s); out.push(e.x, e.z); }
    }
    out.push(b.x, b.z);
    return out;
  }

  /** A few times a second */
  update(truck: Spot, heading: number, goal: Spot, text: string): void {
    const w = this.world;
    if (!w) return;
    if (this.goal?.x !== goal.x || this.goal?.z !== goal.z) { this.goal = { x: goal.x, z: goal.z }; this.goalY = w.sampleGround(goal.x, goal.z).height; }
    this.signText.textContent = text;
    let aim: Spot = goal;
    const direct = Math.hypot(goal.x - truck.x, goal.z - truck.z);
    this.line = [truck.x, truck.z];
    this.left = direct;
    if (this.net) {
      const r = this.net.route(truck, goal), P = r.pts;
      this.left = Math.max(direct, r.len + r.off);
      if (r.len > 18) {
        // A point a little ahead on the way shows where to steer
        let run = 0, far = r.off > 15 ? 4 : 22;
        aim = { x: P[0], z: P[1] };
        for (let i = 0; i < P.length && run < 1500; i += 2) {
          if (i) { const l = Math.hypot(P[i] - P[i - 2], P[i + 1] - P[i - 1]); if (far > 0 && l > 0) { const t = Math.min(1, far / l); aim = { x: P[i - 2] + (P[i] - P[i - 2]) * t, z: P[i - 1] + (P[i + 1] - P[i - 1]) * t }; far -= l; } run += l; }
          this.line.push(P[i], P[i + 1]);
        }
      }
    } else if (this.X.length > 1) {
      const p = this.project(truck), q = this.project(goal), way = this.along(p.s, q.s), dir = way < 0 ? -1 : 1, len = Math.abs(way);
      this.left = Math.max(direct, len + (p.d > 15 ? p.d : 0) + (q.d > 15 ? q.d : 0));
      // Close to the goal the ring itself is the best sign
      if (len > 18) {
        aim = this.at(p.s + dir * Math.min(len, p.d > 15 ? 4 : 22));
        for (let s = 0; s < Math.min(len, 1500); s += 12) { const e = this.at(p.s + dir * s); this.line.push(e.x, e.z); }
      }
    }
    this.line.push(goal.x, goal.z);
    const a = Math.atan2(aim.x - truck.x, aim.z - truck.z) - heading;
    this.turn = Math.atan2(Math.sin(a), Math.cos(a));
    this.signDist.textContent = `${Math.round(direct)} m`;
  }

  /** Every picture: keeps the sign over the goal */
  frame(camera: THREE.Camera, truck: THREE.Vector3, hidden: boolean): void {
    const g = this.goal;
    let show = false;
    if (g && !hidden) {
      const d = Math.hypot(g.x - truck.x, g.z - truck.z);
      if (d < 450 && d > 11) {
        const p = this.v.set(g.x, this.goalY + 3.6, g.z).project(camera);
        show = p.z < 1 && Math.abs(p.x) < 0.96 && Math.abs(p.y) < 0.98;
        // Not under the bars at the top
        if (show) this.sign.style.transform = `translate(-50%, -100%) translate(${((p.x + 1) * 50).toFixed(2)}vw, ${Math.max(innerWidth <= 640 ? 320 : 190, ((1 - p.y) / 2) * innerHeight).toFixed(1)}px)`;
      }
    }
    this.sign.classList.toggle('hidden', !show);
  }
}
