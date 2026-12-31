import * as THREE from 'three';
import { VEHICLE_SPECS, type VehicleId } from '../vehicles/specs';
import { createVehicleVisual, type RemoteVehicleVisualPose, type VehicleVisualRig } from '../vehicles/vehicleModels';
import type { CableRenderRequest } from '../vehicles/winchCableVisual';
import type { Obstacle } from '../physics/tireContactTypes';
import { keptTree } from '../render/foliage';
import type { GameWorld } from '../world/worldTypes';
import { cargoKind, partSet, TruckExtras, type CargoId } from './cargo';
import { RemoteTrailer } from './trailer';

/** One truck at one moment */
export interface Actor {
  id: string; name: string; v: VehicleId; color: string;
  p: number[]; q: number[]; h: number[]; sp: number[]; mc: number[]; bd?: number;
  st: number; psi: number; brake: boolean; rev: boolean; lights: boolean; axles: number;
  cargo: string | null; parts: number; look?: string; trailer: unknown;
}
/** `w` = wild animals around the own truck (see game/fauna.ts) */
interface Frame { t: number; a: Actor[]; ropes: number[]; w?: number[][] }
export interface Moment { n: number; id: string; name: string; k: string; v: number; who?: string }
/** `e` = when it happened, on the clock of the recording */
export interface Clip extends Moment { e: number; frames: Frame[] }

const RATE = 15, KEEP = 12, BEFORE = 6.5, AFTER = 2.6, SLOW = 0.32, MOST = 24;
/** The best first; an evening shows five, at most two of one person */
const RANK = ['flip', 'roll', 'failed', 'dared', 'jump', 'lost', 'axle', 'crash'];

/** Dry words for what is seen */
export function titleOf(c: Moment, me: string | null): string {
  const n = c.id === me ? 'Sen' : c.name, you = c.id === me;
  switch (c.k) {
    case 'flip': return c.who ? `${n}: ${c.who} sayesinde yeniden dört teker üstünde` : `${n}: yeniden dört teker üstünde`;
    case 'roll': return `${n}: gökyüzü bugün çok güzel`;
    case 'lost': return `${n}: yük burada inmek istedi`;
    case 'axle': return `${n}: bir aks eksik`;
    case 'jump': return `${n}: ${c.v.toLocaleString('tr')} saniye uçuş`;
    case 'dared': return `${n}: dediğini yaptı`;
    case 'failed': return `${n}: "ben geçerim" ${you ? 'demiştin' : 'demişti'}`;
    default: return `${n}: engel yerinde duruyordu`;
  }
}

/** Is this inside the crown of a tree? Trees are known by their trunk only; the crown is a cone that grows with it. */
function leaves(o: Obstacle, x: number, y: number, z: number, room: number): boolean {
  if (!(o.radius > 0) || o.radius > 0.8 || o.yMax - o.yMin < 5) return false;
  const size = o.radius / 0.27, h = y - o.yMin - 1;
  return h > size - room && h < 12.5 * size && Math.hypot(o.x - x, o.z - z) < 3.1 * size * (1 - h / (13 * size)) + room;
}

interface Deps {
  scene: THREE.Scene;
  world: () => GameWorld;
  me: () => string | null;
  /** Hides or shows the trucks that really stand there */
  live: (shown: boolean) => void;
  stream: (p: THREE.Vector3) => void;
  /** A new clip can be seen */
  kept: (c: Clip) => void;
  /** The animals of two pictures, `k` of the way between them; null = the living ones again */
  wild?: (a: number[][] | null, b: number[][], k: number) => void;
  done: () => void;
}
interface Player { rig: VehicleVisualRig; extras: TruckExtras; pose: RemoteVehicleVisualPose; trailer: RemoteTrailer | null; v: VehicleId }

/** Remembers the last seconds of all trucks and shows them again from the roadside */
export class Replay {
  on = false;
  readonly focus = new THREE.Vector3();
  /** Ropes of the picture being shown */
  readonly ropes: CableRenderRequest[] = [];
  /** What happened this evening on this map */
  clips: Clip[] = [];
  private frames: Frame[] = [];
  private waiting: Array<{ m: Moment; at: number }> = [];
  private last = 0;
  private list: Clip[] = [];
  private i = 0;
  private t = 0;
  private from = 0;
  private to = 0;
  private phase: 'open' | 'run' | 'close' = 'open';
  private fade = 0;
  private then: (() => void) | null = null;
  private readonly cast = new Map<string, Player>();
  private readonly eye = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private fresh = true;
  /** When it happened, to the frame */
  private e = 0;
  /** Nothing hides the truck from where the camera stands */
  clear = true;
  private readonly qa = new THREE.Quaternion();
  private readonly qb = new THREE.Quaternion();
  private readonly box = document.createElement('div');
  private readonly words: HTMLElement;
  private readonly all: HTMLButtonElement;

  constructor(private readonly d: Deps) {
    this.box.className = 'sos-film replay hidden';
    this.box.innerHTML = '<i class="sf-dark"></i><em class="rp-mark">TEKRAR</em><p></p><div class="rp-go"><button type="button" class="dt-btn">Tabloya geç</button><button type="button" class="dt-btn">Geç ›</button></div>';
    this.words = this.box.querySelector('p')!;
    const [all, next] = this.box.querySelectorAll('button');
    this.all = all;
    all.addEventListener('click', () => { this.i = this.list.length; this.shut(); });
    next.addEventListener('click', () => this.shut());
    document.getElementById('app')!.appendChild(this.box);
    window.addEventListener('keydown', (e) => { if (!this.on) return; if (e.code === 'Escape') { this.i = this.list.length; this.shut(); } else if (e.code === 'Enter') this.shut(); });
  }

  /** Another map: the ground of the old clips is gone */
  forget(): void { this.stop(); this.clips = []; this.frames = []; this.waiting = []; }

  /** Once per frame; `take` is asked only when a picture is due */
  record(now: number, take: () => Omit<Frame, 't'>): void {
    if (now - this.last >= 1 / RATE - 0.004) {
      this.last = now;
      this.frames.push({ t: now, ...take() });
      while (this.frames.length && this.frames[0].t < now - KEEP) this.frames.shift();
    }
    while (this.waiting.length && now > this.waiting[0].at + AFTER) this.keep(this.waiting.shift()!);
  }

  /** Something happened just now */
  mark(m: Moment, now: number): void { if (!this.waiting.some((w) => w.m.n === m.n)) this.waiting.push({ m, at: now }); }

  private keep({ m, at }: { m: Moment; at: number }): void {
    const frames = this.frames.filter((f) => f.t >= at - BEFORE);
    if (frames.length < RATE * 2 || !frames.some((f) => f.a.some((o) => o.id === m.id))) return;
    const clip = { ...m, e: at, frames };
    this.clips.push(clip);
    this.d.kept(clip);
    if (this.clips.length > MOST) {
      // The dullest of the evening goes
      const worst = [...this.clips].sort((a, b) => RANK.indexOf(b.k) - RANK.indexOf(a.k) || a.v - b.v || a.n - b.n)[0];
      this.clips.splice(this.clips.indexOf(worst), 1);
    }
  }

  /** Same choice for everybody in the room */
  best(): Clip[] {
    const per = new Map<string, number>(), out: Clip[] = [];
    for (const c of [...this.clips].sort((a, b) => RANK.indexOf(a.k) - RANK.indexOf(b.k) || b.v - a.v || a.n - b.n)) {
      const n = per.get(c.id) ?? 0;
      if (n >= 2 || out.length >= 5) continue;
      per.set(c.id, n + 1);
      out.push(c);
    }
    return out.sort((a, b) => a.n - b.n);
  }

  play(list: Clip[], then: (() => void) | null = null): void {
    if (this.on || !list.length) { if (!this.on) then?.(); return; }
    this.list = list;
    this.then = then;
    this.i = -1;
    this.on = true;
    this.phase = 'close';
    this.fade = 0;
    this.box.classList.remove('hidden', 'out');
    this.box.classList.add('dark');
    this.words.textContent = '';
    this.all.hidden = !then;
    document.body.classList.add('film');
  }

  private shut(): void { if (this.phase !== 'run') return; this.phase = 'close'; this.fade = 0; this.box.classList.add('dark'); }

  private open(): void {
    this.dismiss();
    if (++this.i >= this.list.length) { this.stop(); return; }
    const c = this.list[this.i], first = c.frames[0].t, end = c.frames[c.frames.length - 1].t;
    this.d.live(false);
    this.from = this.t = first;
    this.e = this.jolt(c);
    this.to = Math.min(end, Math.max(c.e, this.e + 1) + AFTER);
    this.words.innerHTML = '<b></b>';
    this.words.firstElementChild!.textContent = this.list.length > 1 ? `${this.i + 1} / ${this.list.length}` : '';
    this.words.append(titleOf(c, this.d.me()));
    const at = this.where(c, this.e);
    this.focus.copy(at);
    this.d.stream(this.focus);
    this.stand(c, at);
    this.fresh = true;
    this.phase = 'run';
    this.box.classList.remove('dark');
  }

  /** The jolt itself: word of a crash comes round by the server and is late */
  private jolt(c: Clip): number {
    if (c.k !== 'crash' && c.k !== 'axle') return c.e;
    const f = c.frames.map((o) => ({ t: o.t, p: o.a.find((x) => x.id === c.id)?.p }));
    let best = 1.2, at = c.e;
    for (let i = 2; i < f.length; i++) {
      const [A, B, C] = [f[i - 2], f[i - 1], f[i]];
      if (!A.p || !B.p || !C.p || C.t < c.e - 4 || B.t > c.e + 0.3) continue;
      const v = (P: number[], Q: number[], dt: number, j: number): number => (Q[j] - P[j]) / Math.max(0.02, dt);
      const jump = Math.hypot(v(B.p, C.p, C.t - B.t, 0) - v(A.p, B.p, B.t - A.t, 0), v(B.p, C.p, C.t - B.t, 2) - v(A.p, B.p, B.t - A.t, 2));
      // Being put back on the road is no crash
      if (jump > best && jump < 45) { best = jump; at = B.t; }
    }
    return at;
  }

  /** What stands round a place; the world itself only looks 14 m far */
  private around(x: number, z: number): Obstacle[] {
    const w = this.d.world(), all = new Set<Obstacle>();
    for (const [a, b] of [[0, 0], [11, 11], [11, -11], [-11, 11], [-11, -11]]) for (const o of w.obstaclesNear?.(x + a, z + b) ?? []) if (Math.hypot(o.x - x, o.z - z) < 32) all.add(o);
    return [...all];
  }

  /** The tree or post that the truck ran into */
  private struck(c: Clip, near: Obstacle[]): Obstacle | null {
    let best = 0.55, hit: Obstacle | null = null;
    for (const f of c.frames) {
      if (Math.abs(f.t - this.e) > 0.5) continue;
      const a = f.a.find((o) => o.id === c.id);
      if (!a) continue;
      const S = VEHICLE_SPECS[a.v], d = this.eye.set(0, 0, 1).applyQuaternion(this.qa.fromArray(a.q)), l = Math.hypot(d.x, d.z) || 1, fx = d.x / l, fz = d.z / l;
      for (const o of near) {
        if (!(o.radius > 0) || o.yMax < a.p[1] - 0.6) continue;
        const X = o.x - a.p[0], Z = o.z - a.p[2], gap = Math.hypot(Math.max(0, Math.abs(X * fx + Z * fz) - S.length / 2), Math.max(0, Math.abs(X * fz - Z * fx) - S.width / 2)) - o.radius;
        if (gap < best) { best = gap; hit = o; }
      }
    }
    return hit;
  }

  /** Beside the road, where neither trunks nor branches stand between the eye and what is going to happen */
  private stand(c: Clip, at: THREE.Vector3): void {
    const w = this.d.world(), go = this.where(c, Math.max(this.from, this.e - 1.6)), end = this.where(c, Math.min(this.to, this.e + 1.4)), mid = this.look.copy(at).add(go).add(end).multiplyScalar(1 / 3), way = Math.atan2(end.x - go.x, end.z - go.z);
    const mx = mid.x, mz = mid.z, long = Math.hypot(end.x - go.x, end.z - go.z), near = this.around(mx, mz), hit = this.struck(c, near);
    // What was hit has to be seen as well as who hit it
    const spots: Array<{ p: THREE.Vector3; w: number }> = [{ p: at, w: 2 }, { p: end, w: 1.4 }, { p: go, w: 1 }];
    if (hit) spots.push({ p: new THREE.Vector3(hit.x, at.y + 0.4, hit.z), w: 2 });
    keptTree.value.set(hit?.x ?? 0, hit?.z ?? 0, hit ? 0.9 : 0);
    let best = -1e9;
    for (const far of [7.5, 10, 13, 17]) for (let k = 0; k < 18; k++) for (const up of [1.1, 1.9, 3.4]) {
      const a = way + (k / 18) * Math.PI * 2, x = mx + Math.sin(a) * (far + long * 0.3), z = mz + Math.cos(a) * (far + long * 0.3), g = w.sampleGround(x, z), y = g.height + up;
      let s = -Math.abs(far - 11) * 0.12 - (up > 2 ? 0.4 : 0) + Math.abs(Math.sin(a - way)) * 1.2 - (g.waterDepth ?? 0) * 0.4, hidden = 0;
      for (const o of near) if (Math.hypot(o.x - x, o.z - z) < 1.4 + (o.radius || Math.hypot(o.hx, o.hz)) && y < o.yMax + 0.6 || leaves(o, x, y, z, 0.5)) s -= 6;
      for (const { p, w: weight } of spots) for (let i = 1; i < 14; i++) {
        const f = i / 14, X = x + (p.x - x) * f, Z = z + (p.z - z) * f, Y = y + (p.y + 0.3 - y) * f;
        if (w.sampleGround(X, Z).height > Y - 0.15) { hidden += weight * 1.5; break; }
        if (near.some((o) => {
          if (o === hit && Math.hypot(p.x - o.x, p.z - o.z) < 0.1) return false;
          return Y < o.yMax && Y > o.yMin && Math.hypot(o.x - X, o.z - Z) < (o.radius || Math.min(o.hx, o.hz)) + 0.25 || leaves(o, X, Y, Z, 0);
        })) { hidden += weight; break; }
      }
      s -= hidden * 1.6;
      // The sun side and a level view are nicer, but any free place is good
      if (Math.abs(y - at.y) > 5) s -= 2;
      if (s > best) { best = s; this.eye.set(x, y, z); this.clear = hidden === 0; }
    }
  }

  private where(c: Clip, t: number): THREE.Vector3 {
    let f = c.frames[0];
    for (const o of c.frames) { if (o.t > t) break; f = o; }
    const a = f.a.find((o) => o.id === c.id) ?? c.frames.flatMap((o) => o.a).find((o) => o.id === c.id)!;
    return new THREE.Vector3(a.p[0], a.p[1], a.p[2]);
  }

  update(dt: number, camera: THREE.PerspectiveCamera): void {
    if (!this.on) return;
    if (this.phase !== 'run') { if ((this.fade += dt) <= 0.42) return; this.open(); if (!this.on) return; }
    const c = this.list[this.i], slow = Math.abs(this.t - this.e) < 0.7 ? SLOW : 1;
    this.t += dt * slow;
    if (this.t >= this.to) { this.t = this.to; this.shut(); }
    this.draw(c, dt * slow);
    const me = this.cast.get(c.id)?.pose.position;
    if (me) { if (this.fresh) this.look.copy(me); else this.look.lerp(me, 1 - Math.exp(-dt * 7)); this.focus.copy(me); }
    this.fresh = false;
    camera.position.copy(this.eye);
    camera.lookAt(this.look.x, this.look.y + 0.3, this.look.z);
    // The further away, the closer the lens comes
    const fov = Math.max(16, Math.min(46, (2 * Math.atan(4.4 / Math.max(5, this.eye.distanceTo(this.look))) * 180) / Math.PI)) * (camera.aspect < 1 ? 1.4 : 1);
    if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); }
  }

  private draw(c: Clip, dt: number): void {
    const F = c.frames;
    let i = 0;
    while (i < F.length - 2 && F[i + 1].t <= this.t) i++;
    const A = F[i], B = F[Math.min(F.length - 1, i + 1)], k = Math.min(1, Math.max(0, (this.t - A.t) / Math.max(1e-3, B.t - A.t))), w = this.d.world(), seen = new Set<string>();
    for (const a of A.a) {
      const b = B.a.find((o) => o.id === a.id) ?? a, jump = Math.hypot(b.p[0] - a.p[0], b.p[2] - a.p[2]) > 8 ? 0 : k, mix = (p: number[], q: number[], j: number): number => p[j] + (q[j] - p[j]) * jump;
      seen.add(a.id);
      let P = this.cast.get(a.id);
      if (!P) {
        const rig = createVehicleVisual(VEHICLE_SPECS[a.v], a.color, { disableSpotLights: true, isRemote: true });
        this.d.scene.add(rig.root);
        P = { rig, v: a.v, extras: new TruckExtras(rig.bodyGroup, a.v, rig), trailer: null, pose: {
          position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), hubLocalY: [0, 0, 0, 0], steerAngle: 0, spinAngle: [0, 0, 0, 0], mudCoat: [0, 0, 0, 0], tireDeflection: [0.02, 0.02, 0.02, 0.02],
          tirePsi: 22, braking: false, inReverse: false, lightsOn: false, groundY: 0, driveshaftAngle: 0, skipTireDeform: true } };
        this.cast.set(a.id, P);
      }
      const s = P.pose, spec = VEHICLE_SPECS[P.v];
      s.position.set(mix(a.p, b.p, 0), mix(a.p, b.p, 1), mix(a.p, b.p, 2));
      s.quaternion.slerpQuaternions(this.qa.fromArray(a.q).normalize(), this.qb.fromArray(b.q).normalize(), jump);
      for (let j = 0; j < 4; j++) {
        s.hubLocalY[j] = mix(a.h, b.h, j);
        s.spinAngle[j] = a.sp[j] + Math.atan2(Math.sin(b.sp[j] - a.sp[j]), Math.cos(b.sp[j] - a.sp[j])) * jump;
        s.mudCoat[j] = a.mc[j];
      }
      s.bodyDirt = a.bd;
      s.steerAngle = a.st + (b.st - a.st) * jump;
      s.tirePsi = a.psi; s.braking = a.brake; s.inReverse = a.rev; s.lightsOn = a.lights; s.brokenAxles = a.axles;
      s.groundY = w.sampleGround(s.position.x, s.position.z).height;
      s.driveshaftAngle = 0.5 * (s.spinAngle[2] + s.spinAngle[3]) * spec.finalDriveRatio;
      P.extras.set(cargoKind(a.cargo)?.id ?? null, partSet(a.parts), a.look);
      P.rig.syncFromRemotePose(s);
      const t = RemoteTrailer.valid(a.trailer);
      if (!t || (P.trailer && P.trailer.look !== RemoteTrailer.look(t))) { P.trailer?.dispose(); P.trailer = null; }
      if (t) {
        if (!P.trailer) { P.trailer = new RemoteTrailer(this.d.scene, `replay-${a.id}`, t); P.trailer.soil((a.mc[2] + a.mc[3]) / 2); }
        const rear = -spec.wheelbase * spec.frontWeightBias - spec.rearOverhang;
        P.trailer.update(dt, t, new THREE.Vector3(0, -spec.cgHeight + spec.groundClearance + 0.25, rear).applyQuaternion(s.quaternion).add(s.position), s.braking);
      }
    }
    this.d.wild?.(A.w ?? [], B.w ?? [], k);
    for (const [id, P] of this.cast) { P.rig.root.visible = seen.has(id); }
    this.ropes.length = 0;
    const R = A.ropes, S = B.ropes.length === R.length ? B.ropes : R;
    for (let j = 0; j + 7 < R.length; j += 8) {
      const at = (n: number): number => R[j + n] + (S[j + n] - R[j + n]) * k;
      this.ropes.push({ id: `replay${j}`, startPos: new THREE.Vector3(at(0), at(1), at(2)), endPos: new THREE.Vector3(at(3), at(4), at(5)), restLength: at(6), tensionRatio: at(7) });
    }
  }

  private dismiss(): void {
    for (const P of this.cast.values()) { this.d.scene.remove(P.rig.root); P.rig.dispose(); P.trailer?.dispose(); }
    this.cast.clear();
    this.ropes.length = 0;
  }

  stop(): void {
    if (!this.on) return;
    this.dismiss();
    this.d.wild?.(null, [], 0);
    keptTree.value.z = 0;
    this.on = false;
    this.list = [];
    this.box.classList.remove('dark');
    this.box.classList.add('hidden');
    document.body.classList.remove('film');
    this.d.live(true);
    this.d.done();
    const f = this.then;
    this.then = null;
    f?.();
  }
}
