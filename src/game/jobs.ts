import * as THREE from 'three';
import type { VehiclePhysics } from '../physics/vehiclePhysics';
import type { VehicleId } from '../vehicles/specs';
import type { TrailCourse } from '../world/trailCourse';
import type { GameWorld } from '../world/worldTypes';
import { CARGO, ROOF_KG, bedOf, cargoKind, cargoMesh, type CargoKind } from './cargo';
import type { Career } from './career';
import { JobGuide } from './jobGuide';
import { Wreck } from './wreck';
import type { RoomWork } from '../net/multiplayerTypes';
import type { WreckNetState } from '../net/remoteWreck';

export interface Job {
  id: string;
  kind: 'haul' | 'rescue';
  cargo: CargoKind | null;
  from: string;
  to: string;
  fromName: string;
  toName: string;
  km: number;
  level: number;
  pay: number;
  kg: number;
}
type Phase = 'go' | 'load' | 'haul' | 'lost' | 'unload' | 'tow' | 'help';
interface Spot { x: number; z: number }
export interface JobDeps {
  alert: (msg: string, level: 'warn' | 'danger' | 'success', ms: number) => void;
  sound: (kind: 'load' | 'drop' | 'paid') => void;
  /** Null when playing alone */
  team: () => { id: string; connected: boolean; host: boolean } | null;
  send: (msg: Record<string, unknown>) => void;
  nameOf: (id: string) => string;
  where: (id: string) => Spot | null;
  wreckOf: (id: string) => WreckNetState | null;
  changed: () => void;
  /** Trucks of the others, wrecks included */
  others: () => ReadonlyArray<{ position: Spot }>;
}
const REACH = 9;
const ARROWS = ['↑', '↖', '←', '↙', '↓', '↘', '→', '↗'];
export const arrowTo = (t: Spot, x: number, z: number, heading: number): string => ARROWS[((Math.round((Math.atan2(t.x - x, t.z - z) - heading) / (Math.PI / 4)) % 8) + 8) % 8];
export const farText = (d: number): string => (d < 1000 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`);

function rng(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 3432918353), (h = (h << 13) | (h >>> 19));
  return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
}

/** Work on the current map: fetch goods, carry them, get paid. In a room it is one job for everybody, kept by the server. */
export class Jobs {
  active: Job | null = null;
  phase: Phase = 'go';
  /** 1 = the goods are as new */
  health = 1;
  list: Job[] = [];
  /** The stranded truck of a rescue job */
  wreck: Wreck | null = null;
  private round = 0;
  private day = new Date().toISOString().slice(0, 10);
  /** The job of the room, null when alone */
  private work: RoomWork | null = null;
  /** Asked the room for a load; waits for the answer */
  private asked = false;
  /** Until then an older message may not know yet what was just sent (ms) */
  private grace = 0;
  private sentAt = 0;
  /** Where the stranded truck was last, also when another game moves it */
  private seen: WreckNetState | null = null;
  private timer = 0;
  private spill = 0;
  private world: GameWorld | null = null;
  private course: TrailCourse | null = null;
  private readonly marker = new THREE.Group();
  private pile: THREE.Mesh | null = null;
  private dropped: THREE.Mesh | null = null;
  private uiAt = 0;
  /** What this truck really carries of the load on offer */
  private kg = 0;
  readonly guide: JobGuide;
  private readonly chip = document.createElement('div');
  private readonly parts: HTMLElement[];
  private readonly up = new THREE.Vector3();

  constructor(private readonly scene: THREE.Scene, host: HTMLElement, private readonly career: Career, private readonly d: JobDeps) {
    this.chip.className = 'job-chip hidden';
    this.chip.innerHTML = '<div class="jc-way"><em></em><small></small></div><div class="jc-text"><b></b><span></span></div><i></i>';
    this.parts = ['.jc-way', 'b', 'span', 'i'].map((q) => this.chip.querySelector<HTMLElement>(q)!);
    host.appendChild(this.chip);
    this.guide = new JobGuide(host.parentElement!);
    const glow = new THREE.MeshBasicMaterial({ color: 0xffb02e, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const beam = new THREE.MeshBasicMaterial({ color: 0xffb02e, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false });
    this.marker.add(new THREE.Mesh(new THREE.RingGeometry(2.7, 3.0, 48).rotateX(-Math.PI / 2), glow), new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.9, 26, 20, 1, true).translate(0, 13, 0), beam));
    this.marker.visible = false;
    this.marker.traverse((o) => { o.renderOrder = 6; });
    scene.add(this.marker);
  }

  get target(): Spot | null {
    if (!this.active || !this.world) return null;
    if (this.phase === 'lost' && this.dropped) return this.dropped.position;
    if (this.phase === 'go' && this.wreck) return this.wreck.physics.position;
    if (this.active.kind === 'rescue' && !this.wreck && this.seen) return { x: this.seen[1], z: this.seen[3] };
    return this.world.spawns[this.phase === 'go' || this.phase === 'load' ? this.active.from : this.active.to] ?? null;
  }
  /** What lies in the bed right now */
  get cargoOnBoard(): CargoKind | null { return this.active?.cargo && (this.phase === 'haul' || this.phase === 'unload') ? this.active.cargo : null; }

  setWorld(world: GameWorld, course: TrailCourse | null, p: VehiclePhysics): void {
    if (this.world === world) return;
    if (this.active) this.end(p);
    this.world = world;
    this.course = course;
    this.guide.setWorld(world, course !== null);
    this.offer();
    if (this.work) this.sync(this.work, p);
  }

  /** The same work for everybody in the room on the same day: friends can take it together. */
  private offer(): void {
    const w = this.world;
    if (!w) return;
    const spots = Object.values(w.spawns), r = rng(`${w.mapId}-${this.day}-${this.round}`), out: Job[] = [], S = this.course?.sections;
    for (let n = 0; n < 40 && out.length < 5; n++) {
      let a = Math.floor(r() * spots.length), b = Math.floor(r() * spots.length), km: number, level = 2;
      if (S) {
        // Along the way, never against the others
        const span = 2 + Math.floor(r() * 7);
        a = Math.floor(r() * Math.max(1, spots.length - span));
        b = Math.min(spots.length - 1, a + span);
        km = (S[b].from - S[a].from) / 1000;
        level = Math.max(...S.slice(a, b).map((q) => q.level));
      } else {
        if (a === b) continue;
        km = this.guide.distance(spots[a], spots[b]) / 1000;
        level = w.mapId === 'proving_ground' ? 3 : 1;
      }
      const cargo = CARGO[Math.floor(r() * CARGO.length)], from = spots[a], to = spots[b];
      if (km < 0.12 || out.some((j) => j.from === from.id || j.cargo === cargo)) continue;
      // Half a load where the ground is bad: with more, the smallest engine does not get up the slippery climbs
      const kg = level >= 3 ? Math.min(300, cargo.kg) : cargo.kg;
      const pay = Math.round((150 + km * (150 + 110 * level) * (0.8 + kg / 1200) * (1 + cargo.fragile * 0.15)) / 10) * 10;
      out.push({ id: `${this.round}-${out.length}`, kind: 'haul', cargo, from: from.id, to: to.id, fromName: from.nameTr, toName: to.nameTr, km, level, pay, kg });
    }
    if (S && w.spawns[S[1]?.id]) {
      // Somebody is stuck in one of the bad stretches and wants to get to the next station
      const hard = S.map((q, i) => i).filter((i) => i > 0 && i + 1 < S.length && S[i].level >= 3 && w.spawns[S[i].id] && w.spawns[S[i + 1].id]);
      if (hard.length) {
        const i = hard[Math.floor(r() * hard.length)], from = w.spawns[S[i].id], to = w.spawns[S[i + 1].id], km = ((S[i].to - S[i].from) * 0.6) / 1000;
        out.splice(1, 0, { id: `${this.round}-r`, kind: 'rescue', cargo: null, from: from.id, to: to.id, fromName: from.nameTr, toName: to.nameTr, km, level: S[i].level, kg: 0, pay: Math.round((900 + km * 2600 + S[i].level * 250) / 10) * 10 });
      }
    }
    this.list = out;
    this.d.changed();
  }

  take(id: string, p: VehiclePhysics): void {
    const j = this.list.find((o) => o.id === id);
    if (!j || !this.world || !this.mayChange) return;
    if (this.work) { this.d.send({ a: 'take', id, day: this.day }); return; }
    if (this.active) this.end(p);
    this.begin(j, p);
  }

  private get team(): ReturnType<JobDeps['team']> { return this.work ? this.d.team() : null; }

  /** In a room only who took the job or the founder may swap or drop it */
  get mayChange(): boolean {
    const t = this.team, j = this.work?.job;
    return !t || (t.connected && (!j || t.host || j.by === t.id));
  }

  /** For the list of jobs: who brought it, how far it is */
  get teamNote(): string {
    const j = this.work?.job;
    if (!j) return '';
    const who = j.by === this.team?.id ? 'İşi sen aldın' : `İşi ${this.d.nameOf(j.by)} aldı`;
    return j.kind === 'haul' ? `${who}, teslim edilen yük ${j.done}/${j.need}` : who;
  }

  private begin(j: Job, p: VehiclePhysics): void {
    this.active = j;
    this.seen = null;
    this.asked = false;
    this.phase = 'go';
    this.timer = 0;
    this.health = 1;
    const T = this.team, by = T && this.work!.job!.by !== T.id ? `${this.d.nameOf(this.work!.job!.by)} işi aldı` : 'İş alındı';
    if (j.kind === 'rescue') {
      if (!T) this.strand(p);
      this.d.alert(`🆘 ${j.fromName} bölümünde biri mahsur kaldı. ${T ? 'Biriniz' : 'Önüne geç,'} vinçle (V) ${T ? 'bağlasın' : 'bağla'} ve ${j.toName} noktasına kadar ${T ? 'çeksin, herkes kazanır' : 'çek'}.`, 'success', 5000);
    } else this.d.alert(`${by}: ${j.cargo?.name.toLocaleLowerCase('tr')}, ${j.fromName} → ${j.toName}. ${T && this.work!.job!.need > 1 ? 'Herkes bir yük taşır, hepsi varınca herkes kazanır.' : 'Haritada sarı yolu izle.'}`, 'success', 4600);
    this.place();
    this.d.changed();
  }

  /** Puts the stranded truck on the map, where somebody else's game had it if there was one */
  private strand(p: VehiclePhysics): void {
    const j = this.active!, s = this.seen;
    if (s) {
      this.wreck = new Wreck(this.scene, this.world!, p, p.spec.id === 'jimny' ? 'jimny' : s[0] as VehicleId, s[1], s[3], Math.atan2(2 * (s[4] * s[6] + s[7] * s[5]), 1 - 2 * (s[4] ** 2 + s[5] ** 2)));
    } else if (this.course) {
      const q = this.course.sections.find((o) => o.id === j.from)!, course = this.course, spots = [0.4, 0.25, 0.55, 0.7, 0.1].map((f) => course.pointAt(q.from + (q.to - q.from) * f, 0.5));
      // Somebody else may be busy with the same rescue
      const others = this.d.others(), at = spots.find((o) => others.every((c) => Math.hypot(c.position.x - o.x, c.position.z - o.z) > 8)) ?? spots[0];
      // The little one cannot pull two tons through sand
      const id = p.spec.id === 'jimny' ? 'jimny' : (['l200', 'amarok', 'ranger'] as const)[this.round % 3];
      this.wreck = new Wreck(this.scene, this.world!, p, id, at.x, at.z, at.heading + 0.12);
    }
  }

  cancel(p: VehiclePhysics): void {
    if (!this.work) this.end(p);
    else if (this.mayChange) this.d.send({ a: 'drop' });
  }

  /** What the room says about the job; null when this player is alone again */
  sync(w: RoomWork | null, p: VehiclePhysics, joined = false): void {
    const mine = this.active, carrying = this.phase === 'haul' || this.phase === 'lost';
    this.work = w;
    if (!w) {
      // Alone: whatever this player has in hand goes on
      if (mine && (mine.kind === 'rescue' ? !this.wreck : !carrying)) this.end(p);
      this.d.changed();
      return;
    }
    const T = this.d.team();
    if (!this.world || w.map !== this.world.mapId || !T) return;
    if (joined && mine && !w.job && w.round === 0) {
      // Begun before the room was there, or before the server forgot it
      this.grace = performance.now() + 4000;
      this.d.send({ a: 'take', id: mine.id, day: this.day });
      if (carrying) this.d.send({ a: 'load' });
      return;
    }
    if (w.day !== this.day || w.round !== this.round) {
      if (mine) this.end(p);
      this.day = w.day;
      this.round = w.round;
      this.offer();
    }
    const j = w.job;
    if (!j) {
      if (this.active) { this.end(p); this.d.alert('İş bırakıldı', 'warn', 2500); }
      this.d.changed();
      return;
    }
    if (this.active?.id !== j.id) {
      const next = this.list.find((o) => o.id === j.id);
      if (this.active) this.end(p);
      if (!next) return;
      this.begin(next, p);
    }
    if (j.kind === 'haul') {
      const on = j.carry.includes(T.id), has = this.phase === 'haul' || this.phase === 'lost';
      if (on && !has && this.asked) { this.load(p); this.tellLoaded(); }
      else if (!on && has) {
        if (joined) { this.d.send({ a: 'load' }); this.grace = performance.now() + 4000; }
        else if (performance.now() > this.grace) this.empty(p);
      }
      if (this.phase === 'go' || this.phase === 'help') {
        const free = j.need - j.done - j.carry.length > 0 ? 'go' : 'help';
        if (free === 'help') this.asked = false;
        if (free !== this.phase) { this.phase = free; this.timer = 0; this.place(); }
      }
    } else {
      if (j.owner === T.id && !this.wreck) { this.phase = 'go'; this.strand(p); this.place(); }
      else if (j.owner !== T.id) {
        this.wreck?.dispose();
        this.wreck = null;
        this.phase = j.tow ? 'tow' : 'go';
      }
    }
    this.d.changed();
  }

  /** The goods are off the truck, but the job goes on */
  private empty(p: VehiclePhysics): void {
    p.setLoad(0);
    if (this.dropped) this.scene.remove(this.dropped);
    this.dropped = null;
    this.phase = 'go';
    this.timer = 0;
    this.health = 1;
    this.asked = false;
    this.place();
  }

  private end(p: VehiclePhysics): void {
    this.active = null;
    this.asked = false;
    p.setLoad(0);
    this.clear();
    this.d.changed();
  }

  private clear(): void {
    this.marker.visible = false;
    for (const m of [this.pile, this.dropped]) if (m) this.scene.remove(m);
    this.pile = this.dropped = null;
    this.wreck?.dispose();
    this.wreck = null;
    this.chip.classList.add('hidden');
    this.guide.hide();
  }

  /** Ring at the target; the goods wait beside it until they are loaded. */
  private place(): void {
    const t = this.target, w = this.world;
    if (!t || !w || !this.active) return;
    this.marker.position.set(t.x, w.sampleGround(t.x, t.z).height + 0.12, t.z);
    this.marker.visible = true;
    if (this.pile) this.scene.remove(this.pile);
    this.pile = null;
    if (this.wreck && this.phase === 'go') this.marker.position.y = this.wreck.physics.position.y - 0.7;
    if (this.phase === 'go' && this.active.cargo) {
      const s = w.spawns[this.active.from], off = this.course ? this.course.widthAt(this.course.fix(s.x, s.z)?.s ?? 0) + 0.9 : 3.4, x = s.x - Math.cos(s.headingRad) * off, z = s.z + Math.sin(s.headingRad) * off;
      this.pile = cargoMesh(this.active.cargo.id);
      this.pile.position.set(x, w.sampleGround(x, z).height - 0.03, z);
      this.pile.rotation.y = s.headingRad + 0.2;
      this.scene.add(this.pile);
    }
  }

  private tellLoaded(): void {
    const j = this.active!;
    this.d.alert(`${j.cargo!.icon} ${j.cargo!.name} yüklendi (${this.kg} kg${this.kg < j.kg ? ', tavana sığan kadarı' : ''}). Hedef: ${j.toName}`, 'success', 3800);
  }

  private load(p: VehiclePhysics): void {
    const vehicle = p.spec.id as VehicleId, b = bedOf(vehicle);
    p.setLoad(this.kg = vehicle === 'jimny' ? Math.min(ROOF_KG, this.active!.kg) : this.active!.kg, b.y + 0.3, b.z);
    this.phase = 'haul';
    this.asked = false;
    this.spill = 0;
    for (const m of [this.pile, this.dropped]) if (m) this.scene.remove(m);
    this.pile = this.dropped = null;
    this.place();
    this.d.sound('load');
    this.d.changed();
  }

  /** Called when the truck is swapped or set down somewhere else: the goods stay in the bed. */
  reseat(p: VehiclePhysics, vehicle: VehicleId): void {
    const c = this.cargoOnBoard, b = bedOf(vehicle);
    if (c) p.setLoad(this.kg = vehicle === 'jimny' ? Math.min(ROOF_KG, this.active!.kg) : this.active!.kg, b.y + 0.3, b.z);
    else p.setLoad(0);
  }

  update(dt: number, p: VehiclePhysics, vehicle: VehicleId, impact: number, heading: number): void {
    const j = this.active, w = this.world;
    if (!j || !w) return;
    const pos = p.position, t = this.target!, d = Math.hypot(t.x - pos.x, t.z - pos.z), still = p.velocity.lengthSq() < 0.25, near = d < REACH && still;
    // Close by, the column of light would only hide the truck
    this.marker.children[1].visible = d > 26;
    let bar = 0;
    const T = this.team;
    if (j.kind === 'rescue' && !this.wreck) this.watch(p, d);
    else if (this.wreck) {
      const k = this.wreck.physics, on = this.wreck.linked;
      this.wreck.draw();
      this.seen = this.wreck.report();
      if (T?.connected && on !== this.work!.job?.tow && this.every(700)) this.d.send({ a: 'tow', on });
      if (this.phase === 'go' && on) {
        this.phase = 'tow';
        this.marker.visible = true;
        this.place();
        this.d.alert(`🔗 Bağlandı! Yavaşça çek, hedef ${j.toName}`, 'success', 3200);
        this.d.changed();
      }
      if (this.phase === 'tow') {
        const goal = w.spawns[j.to], left = Math.hypot(goal.x - k.position.x, goal.z - k.position.z);
        if (left < 13) { if (!T) this.finish(p); else if (T.connected && this.every(1500)) this.d.send({ a: 'done', q: 1 }); }
        if (!this.active) return;
      }
    } else if (this.phase === 'go' || this.phase === 'load' || this.phase === 'lost') {
      // A small roll does not start it all over
      this.timer = near ? this.timer + dt : Math.max(0, this.timer - 2 * dt);
      bar = this.timer / 3.5;
      if (bar >= 1) {
        const again = this.phase === 'lost';
        this.timer = 0;
        if (T && !again) {
          // The room says whether there is still a load left
          if (T.connected) { this.asked = true; this.d.send({ a: 'load' }); }
        } else {
          this.load(p);
          if (again) this.d.alert('📦 Yük yeniden yüklendi', 'success', 3800); else this.tellLoaded();
        }
      }
    } else if (this.phase === 'haul') {
      if (impact > 2.2) this.health = Math.max(0.2, this.health - (impact - 2.2) * 0.05 * j.cargo!.fragile);
      this.up.set(0, 1, 0).applyQuaternion(p.quaternion);
      this.spill = this.up.y < 0.35 ? this.spill + dt : 0;
      if (this.spill > 0.35) this.drop(p);
      else {
        this.timer = near ? this.timer + dt : Math.max(0, this.timer - 2 * dt);
        bar = this.timer / 3;
        if (bar >= 1 && (!T || T.connected)) { this.finish(p); return; }
      }
    }
    this.uiAt += dt;
    if (this.uiAt < 0.12) return;
    this.uiAt = 0;
    const [text, sign] = this.explain(j, d, near);
    this.guide.update(pos, heading, t, sign);
    this.chip.classList.remove('hidden');
    const [arrow, title, note, line] = this.parts, ring = d < REACH && j.kind === 'haul';
    arrow.firstElementChild!.textContent = ring ? '◎' : '↑';
    (arrow.firstElementChild as HTMLElement).style.transform = ring ? '' : `rotate(${(-this.guide.turn).toFixed(2)}rad)`;
    arrow.lastElementChild!.textContent = ring ? '' : farText(this.guide.left);
    title.textContent = text[0];
    // Facing the wrong way is the first thing to know
    note.textContent = !ring && Math.abs(this.guide.turn) > 2 ? 'Hedef arkanda: geri dön' : text[1];
    line.style.width = `${Math.min(1, bar) * 100}%`;
  }

  /** What to do now: [step, how to do it], and the words on the sign over the goal */
  private explain(j: Job, d: number, near: boolean): [[string, string], string] {
    const icon = j.cargo?.icon ?? '🆘', name = j.cargo?.name.toLocaleLowerCase('tr') ?? '', where = this.guide.mapped ? 'Haritada sarı yolu izle' : 'Sarı ışığa sür';
    const W = this.work?.job;
    if (j.kind === 'rescue' && !this.wreck) {
      const who = W?.owner ? this.d.nameOf(W.owner) : 'Arkadaşın';
      if (this.phase === 'tow') return [[`2/2 ${icon} ${who} aracı çekiyor`, `Yanında git, takılırsa yardım et. Hedef ${j.toName}`], 'Çekilen araç'];
      return [[`1/2 ${icon} Mahsur araca git`, `${where}. İlk varan çeker, herkes kazanır`], 'Mahsur araç'];
    }
    if (this.phase === 'help') return [[`${icon} Teslim edilen ${W?.done ?? 0}/${W?.need ?? 1}`, W?.carry.length ? `Yükler yolda (${W.carry.map((q) => this.d.nameOf(q)).join(', ')}), eşlik et` : 'Bekle…'], 'Yükler buraya geliyor'];
    if (this.wreck) {
      if (this.phase === 'tow') return [[`2/2 ${icon} Aracı ${j.toName} noktasına çek`, 'Yavaş git, halat gergin kalsın'], 'Buraya çek'];
      return [[`1/2 ${icon} Mahsur araca git`, d < 25 ? 'Önüne geç, V tuşuyla vinci bağla' : `${where}: ${j.fromName}`], 'Mahsur araç'];
    }
    const all = W && W.need > 1 ? ` (${W.done}/${W.need})` : '', stop = d < REACH ? 'Şimdi dur' : 'Sarı halkanın içinde dur';
    if (this.phase === 'haul') {
      const hurt = this.health < 0.995 ? ` • yük %${Math.round(this.health * 100)} sağlam` : '';
      return [[`2/2 ${icon} Yükü ${j.toName} noktasına götür${all}`, near ? 'İndiriliyor, bekle…' : d < 45 ? `${stop}, yük insin` : `${where}, devrilme${hurt}`], 'Yükü buraya bırak'];
    }
    if (this.phase === 'lost') return [[`${icon} Yük düştü`, near ? 'Yükleniyor, bekle…' : `Yanına dön ve dur, yeniden yüklenir`], 'Düşen yük'];
    return [[`1/2 ${icon} Önce yükü al: ${name}${all}`, near ? 'Yükleniyor, bekle…' : d < 45 ? `${stop}, yük kasaya konur` : this.guide.left > 1500 ? `${where} ya da İşler (J) menüsünden yanına git` : `${where}: ${j.fromName}`], 'Yükü buradan al'];
  }

  /** Places of the current job for the large map */
  stops(): Array<{ x: number; z: number; text: string; now: boolean }> {
    const j = this.active, t = this.target;
    if (!j || !t || !this.world) return [];
    const last = this.phase === 'haul' || this.phase === 'tow', to = this.world.spawns[j.to];
    const rescue = j.kind === 'rescue', now = this.phase === 'help' ? 'Yükler buraya geliyor' : last && rescue && !this.wreck ? 'Çekilen araç' : last ? (rescue ? `Buraya çek: ${j.toName}` : `Teslim et: ${j.toName}`) : rescue ? 'Mahsur araç' : this.phase === 'lost' ? 'Düşen yük' : `Yükü al: ${j.fromName}`;
    const out = [{ x: t.x, z: t.z, text: now, now: true }];
    if ((!last || (rescue && !this.wreck)) && this.phase !== 'help' && to) out.push({ x: to.x, z: to.z, text: `Sonra buraya: ${j.toName}`, now: false });
    return out;
  }

  /** Metres from here to where the job begins */
  away(j: Job, p: Spot): number {
    const s = this.world?.spawns[j.from];
    return s ? this.guide.distance(p, s) : 0;
  }

  /** Set down at a station from the menu: goods do not travel that way, they wait at the pick-up again. */
  moved(p: VehiclePhysics, silent: boolean): void {
    if (this.phase !== 'haul' && this.phase !== 'lost') return;
    this.empty(p);
    if (this.work) this.d.send({ a: 'unload' });
    this.d.changed();
    if (!silent) this.d.alert('📦 Yük başlangıç noktasında kaldı', 'warn', 3000);
  }

  private drop(p: VehiclePhysics): void {
    const c = this.active!.cargo!, w = this.world!;
    this.phase = 'lost';
    this.timer = 0;
    this.health = Math.max(0.2, this.health - 0.15 - 0.12 * c.fragile);
    p.setLoad(0);
    // It lands behind the truck, on the way
    const x = p.position.x - this.up.x * -1.6, z = p.position.z - this.up.z * -1.6;
    this.dropped = cargoMesh(c.id);
    this.dropped.position.set(x, w.sampleGround(x, z).height - 0.02, z);
    this.dropped.rotation.set(0.12, x, 0.1);
    this.scene.add(this.dropped);
    this.place();
    this.d.sound('drop');
    this.d.alert('📦 Yük kasadan düştü! Aracı düzelt, yanında dur, yeniden yüklenir.', 'danger', 5000);
    this.d.changed();
  }

  private finish(p: VehiclePhysics): void {
    const j = this.active!, q = (0.35 + 0.65 * this.health) * (j.cargo && this.kg < j.kg ? 0.6 : 1);
    if (!this.work) {
      this.paid(p, q, 1);
      this.round++;
      this.offer();
      return;
    }
    this.empty(p);
    this.phase = 'help';
    this.place();
    this.d.send({ a: 'done', q });
    this.d.sound('drop');
    this.d.alert('📦 Yükünü teslim ettin', 'success', 3000);
    this.d.changed();
  }

  /** Somebody else's game moves the stranded truck; the first to stand beside it takes over. */
  private watch(p: VehiclePhysics, d: number): void {
    const T = this.team, j = this.work?.job;
    if (!T || !j) return;
    this.seen = (j.owner ? this.d.wreckOf(j.owner) : null) ?? this.seen;
    if (this.seen) this.marker.position.set(this.seen[1], this.seen[2] - 0.7, this.seen[3]);
    if (!this.seen || j.tow || d > 18 || !T.connected || p.velocity.lengthSq() > 4) return;
    const o = j.owner ? this.d.where(j.owner) : null;
    if ((!o || Math.hypot(o.x - this.seen[1], o.z - this.seen[3]) > 25) && this.every(1500)) this.d.send({ a: 'claim' });
  }

  private every(ms: number): boolean {
    const now = performance.now();
    if (now - this.sentAt < ms) return false;
    this.sentAt = now;
    return true;
  }

  /** `q`: share of the full pay, `n`: how many worked on it. Everybody gets the same. */
  paid(p: VehiclePhysics, q: number, n: number): void {
    const j = this.active;
    if (!j) return;
    const sum = Math.round(j.pay * q * (n > 1 ? 1.5 : 1));
    this.end(p);
    this.career.earn(sum, true);
    this.d.sound('paid');
    this.d.alert(`💰 ${j.kind === 'rescue' ? 'Kurtardın' : 'Teslim edildi'}: +${sum.toLocaleString('tr')} ₺${n > 1 ? ` • ${n} kişi, birlikte çalışma bonusu` : ''}`, 'success', 5500);
  }
}
export { cargoKind };
