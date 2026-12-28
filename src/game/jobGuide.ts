import * as THREE from 'three';
import type { GameWorld } from '../world/worldTypes';

interface Spot { x: number; z: number }
/** Metres between two arrows on the ground, how many there are, and how far ahead of the truck they begin */
const GAP = 9, ARROWS = 7, LEAD = 9;

/** Shows the way to the goal of a job: arrows on the ground, the line for the small map and a sign over the goal. */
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
  private readonly arrows: THREE.InstancedMesh;
  private readonly slots = new Array<number>(ARROWS).fill(NaN);
  private readonly sign = document.createElement('div');
  private readonly signText = document.createElement('b');
  private readonly signDist = document.createElement('span');
  private goal: Spot | null = null;
  private goalY = 0;
  private text = '';
  /** Far from the goal the sign floats over the way ahead: the truck itself hides the arrows on a straight road */
  private readonly ahead = new THREE.Vector3();
  private readonly float = new THREE.Vector3();
  private onWay = false;
  private readonly v = new THREE.Vector3();
  private readonly o = new THREE.Object3D();

  constructor(scene: THREE.Scene, host: HTMLElement) {
    const s = new THREE.Shape([[0, 2.3], [1.25, 0.1], [1.25, -1.5], [0, 0.7], [-1.25, -1.5], [-1.25, 0.1]].map(([x, y]) => new THREE.Vector2(x, y)));
    const geo = new THREE.ShapeGeometry(s).rotateX(Math.PI / 2);
    this.arrows = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0xffb02e, transparent: true, opacity: 0.72, depthWrite: false, side: THREE.DoubleSide, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }), ARROWS);
    this.arrows.name = 'JobArrows';
    this.arrows.frustumCulled = false;
    this.arrows.renderOrder = 6;
    this.arrows.visible = false;
    scene.add(this.arrows);
    this.sign.className = 'job-sign hidden';
    this.sign.append(this.signText, this.signDist);
    host.appendChild(this.sign);
  }

  setWorld(world: GameWorld, loop: boolean): void {
    this.world = world;
    this.X = []; this.Z = []; this.S = [];
    const R = world.getMapNavData?.().routePts;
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
    this.arrows.visible = false;
    this.sign.classList.add('hidden');
    this.slots.fill(NaN);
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
    if (this.X.length < 2) return Math.hypot(a.x - b.x, a.z - b.z);
    const p = this.project(a), q = this.project(b);
    return Math.abs(this.along(p.s, q.s)) + (p.d > 15 ? p.d : 0) + (q.d > 15 ? q.d : 0);
  }

  /** The whole way for the large map, x and z in turn */
  path(a: Spot, b: Spot): number[] {
    const out = [a.x, a.z];
    if (this.X.length > 1) {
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
    this.text = text;
    let aim: Spot = goal, count = 0;
    const direct = Math.hypot(goal.x - truck.x, goal.z - truck.z);
    this.line = [truck.x, truck.z];
    this.left = direct;
    if (this.X.length > 1) {
      const p = this.project(truck), q = this.project(goal), way = this.along(p.s, q.s), dir = way < 0 ? -1 : 1, len = Math.abs(way);
      this.left = Math.max(direct, len + (p.d > 15 ? p.d : 0) + (q.d > 15 ? q.d : 0));
      // Close to the goal the ring itself is the best sign
      if (len > 18) {
        aim = this.at(p.s + dir * Math.min(len, p.d > 15 ? 4 : 22));
        for (let s = 0; s < Math.min(len, 1500); s += 12) { const e = this.at(p.s + dir * s); this.line.push(e.x, e.z); }
        // The arrows lie still: they belong to fixed places on the way
        const first = Math.ceil((dir * p.s + LEAD) / GAP);
        for (let k = 0; k < ARROWS; k++) {
          const n = first + k;
          if (n * GAP - dir * p.s > len - 5) break;
          count = k + 1;
          const slot = ((n % ARROWS) + ARROWS) % ARROWS, key = n * 2 + (dir > 0 ? 1 : 0);
          if (this.slots[slot] === key) continue;
          this.slots[slot] = key;
          const s = dir * n * GAP, a = this.at(s), b = this.at(s + dir * 1.2), l = Math.hypot(b.x - a.x, b.z - a.z) || 1, fx = (b.x - a.x) / l, fz = (b.z - a.z) / l;
          const h = (f: number, r: number): number => w.sampleGround(a.x + fx * f + fz * r, a.z + fz * f - fx * r).height, front = h(0.9, 0), back = h(-0.8, 0), left = h(0, 1), right = h(0, -1), mid = h(0, 0);
          this.o.up.set(0, 1, 0);
          this.o.position.set(a.x, Math.max(mid, (front + back) / 2, (left + right) / 2) + 0.16, a.z);
          this.o.up.set(-(left - right) / 2 * fz, 1, (left - right) / 2 * fx).normalize();
          this.o.lookAt(a.x + fx * 1.7, this.o.position.y + front - back, a.z + fz * 1.7);
          this.o.updateMatrix();
          this.arrows.setMatrixAt(slot, this.o.matrix);
          this.arrows.instanceMatrix.needsUpdate = true;
        }
        if (count < ARROWS) for (let i = 0; i < ARROWS; i++) {
          const n = (this.slots[i] - (dir > 0 ? 1 : 0)) / 2;
          if (n >= first && n < first + count) continue;
          this.slots[i] = NaN;
          this.arrows.setMatrixAt(i, HIDDEN);
          this.arrows.instanceMatrix.needsUpdate = true;
        }
      }
    }
    this.line.push(goal.x, goal.z);
    const was = this.onWay;
    this.onWay = direct > 450 && this.line.length > 4;
    if (this.onWay) {
      const p = this.project(truck), a = this.at(p.s + Math.sign(this.along(p.s, this.project(goal).s)) * 42);
      this.ahead.set(a.x, w.sampleGround(a.x, a.z).height + 3.8, a.z);
      if (!was || this.float.distanceToSquared(this.ahead) > 3600) this.float.copy(this.ahead);
    }
    this.arrows.visible = count > 0;
    const a = Math.atan2(aim.x - truck.x, aim.z - truck.z) - heading;
    this.turn = Math.atan2(Math.sin(a), Math.cos(a));
    this.signText.textContent = this.onWay ? 'Bu yoldan' : this.text;
    this.signDist.textContent = this.onWay ? '' : `${Math.round(direct)} m`;
  }

  /** Every picture: keeps the sign over the goal */
  frame(dt: number, camera: THREE.Camera, truck: THREE.Vector3, hidden: boolean): void {
    const g = this.goal;
    let show = false;
    if (g && !hidden) {
      const d = Math.hypot(g.x - truck.x, g.z - truck.z);
      if (this.onWay) this.float.lerp(this.ahead, 1 - Math.exp(-dt * 5));
      if (this.onWay || d > 11) {
        const p = (this.onWay ? this.v.copy(this.float) : this.v.set(g.x, this.goalY + 3.6, g.z)).project(camera);
        show = p.z < 1 && Math.abs(p.x) < 0.96 && Math.abs(p.y) < 0.98;
        // Not under the bars at the top
        if (show) this.sign.style.transform = `translate(-50%, -100%) translate(${((p.x + 1) * 50).toFixed(2)}vw, ${Math.max(innerWidth <= 640 ? 320 : 190, ((1 - p.y) / 2) * innerHeight).toFixed(1)}px)`;
      }
    }
    this.sign.classList.toggle('hidden', !show);
    (this.arrows.material as THREE.Material).visible = !hidden;
  }
}
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
