import * as THREE from 'three';
import type { VehiclePhysics } from '../physics/vehiclePhysics';
import type { VehicleId } from '../vehicles/specs';
import type { TrailCourse } from '../world/trailCourse';
import type { GameWorld } from '../world/worldTypes';
import { CARGO, bedOf, cargoKind, cargoMesh, type CargoKind } from './cargo';
import type { Career } from './career';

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
}
type Phase = 'go' | 'load' | 'haul' | 'lost' | 'unload' | 'tow';
interface Spot { x: number; z: number }
export interface JobDeps {
  alert: (msg: string, level: 'warn' | 'danger' | 'success', ms: number) => void;
  sound: (kind: 'load' | 'drop' | 'paid') => void;
  /** Metres to the nearest other player, and the name */
  friend: () => { d: number; name: string } | null;
  changed: () => void;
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

/** Work on the current map: fetch goods, carry them, get paid. */
export class Jobs {
  active: Job | null = null;
  phase: Phase = 'go';
  /** 1 = the goods are as new */
  health = 1;
  list: Job[] = [];
  private round = 0;
  private timer = 0;
  private spill = 0;
  private world: GameWorld | null = null;
  private course: TrailCourse | null = null;
  private readonly marker = new THREE.Group();
  private pile: THREE.Mesh | null = null;
  private dropped: THREE.Mesh | null = null;
  private uiAt = 0;
  private readonly chip = document.createElement('div');
  private readonly up = new THREE.Vector3();

  constructor(private readonly scene: THREE.Scene, host: HTMLElement, private readonly career: Career, private readonly d: JobDeps) {
    this.chip.className = 'job-chip hidden';
    this.chip.innerHTML = '<b></b><span></span><i></i>';
    host.appendChild(this.chip);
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
    return this.world.spawns[this.phase === 'go' || this.phase === 'load' ? this.active.from : this.active.to] ?? null;
  }
  /** What lies in the bed right now */
  get cargoOnBoard(): CargoKind | null { return this.active?.cargo && (this.phase === 'haul' || this.phase === 'unload') ? this.active.cargo : null; }

  setWorld(world: GameWorld, course: TrailCourse | null, p: VehiclePhysics): void {
    if (this.world === world) return;
    if (this.active) this.cancel(p);
    this.world = world;
    this.course = course;
    this.offer();
  }

  /** The same work for everybody in the room on the same day: friends can take it together. */
  private offer(): void {
    const w = this.world;
    if (!w) return;
    const spots = Object.values(w.spawns), r = rng(`${w.mapId}-${new Date().toISOString().slice(0, 10)}-${this.round}`), out: Job[] = [], S = this.course?.sections;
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
        km = (Math.hypot(spots[a].x - spots[b].x, spots[a].z - spots[b].z) * 1.35) / 1000;
        level = w.mapId === 'proving_ground' ? 3 : 1;
      }
      const cargo = CARGO[Math.floor(r() * CARGO.length)], from = spots[a], to = spots[b];
      if (km < 0.12 || out.some((j) => j.from === from.id || j.cargo === cargo)) continue;
      const pay = Math.round((150 + km * (150 + 110 * level) * (0.8 + cargo.kg / 1200) * (1 + cargo.fragile * 0.15)) / 10) * 10;
      out.push({ id: `${this.round}-${out.length}`, kind: 'haul', cargo, from: from.id, to: to.id, fromName: from.nameTr, toName: to.nameTr, km, level, pay });
    }
    this.list = out;
    this.d.changed();
  }

  take(id: string, p: VehiclePhysics): void {
    const j = this.list.find((o) => o.id === id);
    if (!j || !this.world) return;
    if (this.active) this.cancel(p);
    this.active = j;
    this.phase = 'go';
    this.timer = 0;
    this.health = 1;
    this.place();
    this.d.alert(`${j.cargo?.icon ?? '🆘'} ${j.fromName} noktasına git: ${j.cargo?.name.toLocaleLowerCase('tr') ?? ''} seni bekliyor`, 'success', 4200);
    this.d.changed();
  }

  cancel(p: VehiclePhysics): void {
    this.active = null;
    p.setLoad(0);
    this.clear();
    this.d.changed();
  }

  private clear(): void {
    this.marker.visible = false;
    for (const m of [this.pile, this.dropped]) if (m) this.scene.remove(m);
    this.pile = this.dropped = null;
    this.chip.classList.add('hidden');
  }

  /** Ring at the target; the goods wait beside it until they are loaded. */
  private place(): void {
    const t = this.target, w = this.world;
    if (!t || !w || !this.active) return;
    this.marker.position.set(t.x, w.sampleGround(t.x, t.z).height + 0.12, t.z);
    this.marker.visible = true;
    if (this.pile) this.scene.remove(this.pile);
    this.pile = null;
    if (this.phase === 'go' && this.active.cargo) {
      const s = w.spawns[this.active.from], off = this.course ? this.course.widthAt(this.course.fix(s.x, s.z)?.s ?? 0) + 0.9 : 3.4, x = s.x - Math.cos(s.headingRad) * off, z = s.z + Math.sin(s.headingRad) * off;
      this.pile = cargoMesh(this.active.cargo.id);
      this.pile.position.set(x, w.sampleGround(x, z).height - 0.03, z);
      this.pile.rotation.y = s.headingRad + 0.2;
      this.scene.add(this.pile);
    }
  }

  private load(p: VehiclePhysics, vehicle: VehicleId): void {
    const c = this.active!.cargo!, b = bedOf(vehicle);
    p.setLoad(c.kg, b.y + 0.3, b.z);
    this.phase = 'haul';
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
    if (c) p.setLoad(c.kg, b.y + 0.3, b.z);
    else p.setLoad(0);
  }

  update(dt: number, p: VehiclePhysics, vehicle: VehicleId, impact: number, heading: number): void {
    const j = this.active, w = this.world;
    if (!j || !w) return;
    const pos = p.position, t = this.target!, d = Math.hypot(t.x - pos.x, t.z - pos.z), still = p.velocity.lengthSq() < 0.25, near = d < REACH && still;
    // Close by, the column of light would only hide the truck
    this.marker.children[1].visible = d > 26;
    let bar = 0;
    if (this.phase === 'go' || this.phase === 'load' || this.phase === 'lost') {
      this.timer = near ? this.timer + dt : 0;
      bar = this.timer / 3.5;
      if (bar >= 1) {
        const again = this.phase === 'lost';
        this.timer = 0;
        this.load(p, vehicle);
        this.d.alert(again ? '📦 Yük yeniden yüklendi' : `${j.cargo!.icon} ${j.cargo!.name} yüklendi (${j.cargo!.kg} kg). Hedef: ${j.toName}`, 'success', 3800);
      }
    } else if (this.phase === 'haul') {
      if (impact > 2.2) this.health = Math.max(0.2, this.health - (impact - 2.2) * 0.05 * j.cargo!.fragile);
      this.up.set(0, 1, 0).applyQuaternion(p.quaternion);
      this.spill = this.up.y < 0.35 ? this.spill + dt : 0;
      if (this.spill > 0.35) this.drop(p);
      else {
        this.timer = near ? this.timer + dt : 0;
        bar = this.timer / 3;
        if (bar >= 1) { this.finish(p); return; }
      }
    }
    this.uiAt += dt;
    if (this.uiAt < 0.12) return;
    this.uiAt = 0;
    this.chip.classList.remove('hidden');
    const [title, note, line] = this.chip.children as unknown as [HTMLElement, HTMLElement, HTMLElement];
    title.textContent = `${j.cargo?.icon ?? '🆘'} ${this.phase === 'lost' ? 'Yük düştü' : this.phase === 'go' ? j.fromName : j.toName}`;
    const cond = this.phase === 'haul' && this.health < 0.995 ? ` • yük %${Math.round(this.health * 100)}` : '';
    note.textContent = near ? (this.phase === 'haul' ? 'İndiriliyor…' : 'Yükleniyor…') : d < REACH ? 'Dur ve bekle' : `${arrowTo(t, pos.x, pos.z, heading)} ${farText(d)}${cond}`;
    line.style.width = `${Math.min(1, bar) * 100}%`;
  }

  /** Set down at a station from the menu: goods do not travel that way, they wait at the pick-up again. */
  moved(p: VehiclePhysics, silent: boolean): void {
    if (!this.active || this.phase === 'go') return;
    this.phase = 'go';
    this.timer = 0;
    this.health = 1;
    p.setLoad(0);
    if (this.dropped) this.scene.remove(this.dropped);
    this.dropped = null;
    this.place();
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
    const j = this.active!, f = this.d.friend(), convoy = f !== null && f.d < 80, sum = Math.round(j.pay * (0.35 + 0.65 * this.health) * (convoy ? 1.5 : 1));
    this.active = null;
    p.setLoad(0);
    this.clear();
    this.career.earn(sum, true);
    this.d.sound('paid');
    this.d.alert(`💰 Teslim edildi: +${sum.toLocaleString('tr')} ₺${convoy ? ` • ${f.name} ile konvoy bonusu` : ''}`, 'success', 5500);
    this.round++;
    this.offer();
  }
}
export { cargoKind };
