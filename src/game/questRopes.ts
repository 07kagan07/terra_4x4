import * as THREE from 'three';
import type { VehiclePhysics } from '../physics/vehiclePhysics';
import { VEHICLE_SPECS, type VehicleId } from '../vehicles/specs';
import { Helicopter } from '../vehicles/helicopter';
import { bedOf } from './cargo';
import { Ride } from './emergency';
import { beside, bend, box, clamp, clear, far, Mission, place, places, r2, scan, type Host, type Say, type Spot } from './questCore';
import { cross, digger, house, minibus } from './questModels';
import { Wreck } from './wreck';

type Site = Record<string, unknown>;
/** Where a mission begins: middle of it, and what every game needs to build it */
export interface Plan { x: number; z: number; site: Site }
export const AMBULANCE_PAINT = '#f1f0ea';
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** A bus hangs over the edge. The ropes hold it still while people climb out, then everybody pulls at once. */
export class Minibus extends Mission {
  static plan(q: Host, from: Spot): Plan | null {
    return scan(q, from, 260, 2900, (s, p) => {
      // Roads along a drop wind; for a bus that lies across it is enough when the next metres are fairly straight
      if (bend(q, s, 10) > 0.6) return null;
      const h = (l: number, on = 0): number => { const e = beside(p, l, on); return q.world.sampleGround(e.x, e.z).height - p.y; };
      const side = [1, -1].find((k) => Math.abs(h(k * p.hw)) < 0.6 && [-1.5, 0, 1.5].every((on) => h(k * (p.hw + 5.5), on) < -1.35) && clear(q, beside(p, k * (p.hw + 3)), 2.1));
      const to = side ? places(q, p, 250, 3200)[0] : null;
      return side && to ? { x: r2(p.x), z: r2(p.z), site: { x: r2(p.x), z: r2(p.z), h: r2(p.h), hw: r2(p.hw), k: side, to: to.id } } : null;
    });
  }
  private readonly bus = minibus();
  private readonly o = box(1, 3);
  private readonly left = this.hook('l', 'Minibüs • Sol');
  private readonly right = this.hook('r', 'Minibüs • Sağ');
  private readonly many = clamp(this.S.n + 2, 3, 6);
  private calm = 0;
  private slackAt = 0;
  constructor(q: Host, S: Mission['S']) { super(q, S); this.root.add(this.bus); this.solid.push(this.o); this.pose(); }
  private get t(): { x: number; z: number; h: number } { return this.site as unknown as { x: number; z: number; h: number }; }
  get scene() { return { key: 'how', up: 1.2, far: 17, high: 5, at: beside(this.t, this.site.k * (this.site.hw - 0.3)) }; }
  /** Pull of all ropes, 1 = as much as the crew should hold */
  private get strain(): number { return this.all() / (13000 * Math.max(1, Math.min(3, [...this.forces.values()].filter((f) => f.f > 500 && performance.now() - f.t < 700).length))); }
  private get band(): [number, number] { const c = 0.85 + 0.3 * Math.sin(Math.floor(this.S.v[0] * this.many) * 2.4 + this.S.seed % 6); return [c - 0.42, c + 0.42]; }

  private pose(): void {
    const { hw, k } = this.site, T = this.t, inn = this.v[2] * 1.9, lat = k * (hw + 2.5 - inn), c = beside(T, lat), edge = this.ground(beside(T, k * (hw - 0.3)).x, beside(T, k * (hw - 0.3)).z), h = T.h + (k > 0 ? Math.PI / 2 : -Math.PI / 2);
    const slack = this.step === 0 ? clamp(0.6 - this.strain, 0, 0.6) : 0, tip = (0.13 + slack * 0.13 + Math.sin(this.age * 1.3) * (0.012 + slack * 0.03)) * (1 - this.v[2]);
    this.bus.position.set(c.x, edge - Math.sin(tip) * 2.2 + 0.03, c.z);
    this.bus.rotation.set(tip, h, Math.sin(this.age * 0.9) * 0.012 * (1 - this.v[2]), 'YXZ');
    this.bus.updateMatrixWorld();
    this.left.position.set(0.85, 0.6, -3.05).applyMatrix4(this.bus.matrixWorld);
    this.right.position.set(-0.85, 0.6, -3.05).applyMatrix4(this.bus.matrixWorld);
    place(this.o, c.x, c.z, h, edge, 2.4);
  }
  private crowd(): void {
    const out = this.step === 0 ? Math.floor(this.S.v[0] * this.many + 0.02) : this.many, took = this.S.crew.filter((m) => m.got).length, want = Math.max(0, out - took);
    while (this.people.length > want) this.gone(this.people[this.people.length - 1].is);
    if (this.people.length < want) { const i = this.people.length, { k, hw } = this.site, c = beside(this.t, -k * (hw + 1.3), (i - 1.5) * 1.3 + 3); this.person(`y${i}`, c.x, c.z, this.t.h + (k > 0 ? Math.PI / 2 : -Math.PI / 2)); }
  }
  protected live(dt: number, p: VehiclePhysics, impact: number): Say {
    this.pose();
    this.crowd();
    const pull = this.rope();
    this.push(pull);
    // Rope of a strap: it gives a little when the bus moves
    if (pull) { p.winch.isPeerTarget = true; p.winch.peerTargetVelocity.set(0, 0, 0); }
    const strain = this.strain, [low, high] = this.band, d = far(p.position, this.t), out = Math.round(this.S.v[0] * this.many);
    if (this.step === 0) {
      const good = strain > low && strain < high;
      this.calm = good ? this.calm + dt : 0;
      if (this.reckons && this.calm > 0.4) this.grow(0, dt / (4.2 * this.many));
      if (this.reckons && this.S.v[0] >= 0.999) this.next(1);
      if (!pull) return { title: `Minibüs asılı: yolcular ${out}/${this.many}`, note: d < 45 ? 'Yolda dur, halatı minibüsün arkasına bağla (V)' : 'Yavaş yaklaş', bar: this.v[0], to: d > 45 ? this.t : null, sign: 'Minibüs' };
      return { title: good ? `Sakin tut: yolcular iniyor ${out}/${this.many}` : strain <= low ? 'Halat gevşek: biraz SAR' : 'Çok gergin: SAL ya da HALAT', note: `Gerginlik %${Math.round(strain * 60)} • hedef %${Math.round(low * 60)}–${Math.round(high * 60)}`, bar: this.v[0] };
    }
    if (this.step === 1) {
      const need = 15000 * Math.max(1, Math.min(4, this.there.length) * 0.8);
      if (this.reckons) { if (this.all() > need) this.grow(2, dt / 9); if (this.S.v[2] >= 0.999) this.next(2); }
      if (this.age > this.slackAt && pull && p.winch.mode !== 'reel_in') this.slackAt = this.age + 5;
      return { title: 'Şimdi hep birlikte SAR!', note: pull ? `Çekiş %${Math.min(100, Math.round((this.all() / need) * 100))}: herkes aynı anda asılsın` : 'Halatı bağla ve sar (V)', bar: this.v[2] };
    }
    if (this.step === 2) { if (this.reckons && this.age > 1) this.next(3); return { title: 'Minibüs kurtuldu', note: 'Herkes bir yolcu alsın', bar: 1 }; }
    const at = beside(this.t, 0, 3), to = this.site.to as unknown as string;
    return this.carry(dt, impact, at, 12, 'Yolcu', this.spawn(to), this.nameOf(to));
  }
}

/** The ambulance is a real broken-down truck. Its owner's game moves it, everybody can tie a rope to it. */
export class Ambulance extends Mission {
  static plan(q: Host, from: Spot, crew: number): Plan | null {
    return scan(q, from, 260, 1900, (s, p) => {
      if (bend(q, s, 20) > 0.4) return null;
      const h = (l: number): number => { const e = beside(p, l); return q.world.sampleGround(e.x, e.z).height - p.y; };
      const side = [1, -1].find((k) => h(k * (p.hw + 3.6)) < -0.3 && h(k * (p.hw + 3.6)) > -2 && Math.abs(h(k * (p.hw + 5.4)) - h(k * (p.hw + 2))) < 1.9 && clear(q, beside(p, k * (p.hw + 3.6)), 3.2) && clear(q, beside(p, k * (p.hw + 1.4)), 1.6));
      const to = side ? places(q, p, 420, 1700)[0] : null;
      const faults = crew > 1 ? ['fren', 'yon', 'lastik'] : ['yon', 'lastik'];
      return side && to ? { x: r2(p.x), z: r2(p.z), site: { x: r2(p.x), z: r2(p.z), h: r2(p.h), hw: r2(p.hw), k: side, to: to.id, f: faults[Math.floor(Math.random() * faults.length)] } } : null;
    });
  }
  private last: { x: number; z: number; h: number } | null = null;
  private signs = new Set<THREE.Object3D>();
  private told = false;
  private stuck = 0;
  private get t(): { x: number; z: number; h: number } { return this.site as unknown as { x: number; z: number; h: number }; }
  get scene() { return { key: 'how', up: 1, far: 13, high: 4 }; }
  private get car(): { x: number; z: number; v: number } | null {
    const J = this.q.jobs;
    if (this.reckons && J.wreck) { const k = J.wreck.physics; return { x: k.position.x, z: k.position.z, v: k.velocity.length() }; }
    return this.S.own ? this.q.d.wreckOf(this.S.own) : null;
  }
  get at(): Spot { return this.car ?? this.last ?? this.t; }
  get pulling(): boolean { const id = this.truck.winch.active ? this.truck.winch.anchor?.id ?? '' : ''; return this.step === 0 && id.startsWith('wreck'); }
  private paint(o: THREE.Object3D): void {
    if (this.signs.has(o)) return;
    this.signs.add(o);
    const s = VEHICLE_SPECS.ranger, b = bedOf('ranger'), m = cross(s.width * 0.8, 1.5);
    m.name = 'cross';
    m.position.set(0, b.y, b.z);
    o.add(m);
  }
  private park(): void {
    const J = this.q.jobs, { k, hw } = this.site, l = this.last, c = beside(this.t, k * (hw + 3.6));
    J.wreck = new Wreck(this.q.scene, this.q.world, this.truck, 'ranger' as VehicleId, l?.x ?? c.x, l?.z ?? c.z, l?.h ?? this.t.h + k * 0.4, AMBULANCE_PAINT);
    this.paint(J.wreck.body);
  }
  protected live(dt: number, p: VehiclePhysics): Say {
    const J = this.q.jobs, f = this.site.f as unknown as 'fren' | 'yon' | 'lastik', to = this.site.to as unknown as string, dest = this.spawn(to);
    if (this.reckons && !J.wreck && this.step < 2) this.park();
    if (!this.reckons && J.wreck) { J.wreck.dispose(); J.wreck = null; }
    const other = !this.reckons && this.S.own ? this.q.d.wreckOf(this.S.own) : null, W = J.wreck, car = this.car;
    if (other) { this.paint(other.root); this.last = { x: other.x, z: other.z, h: other.heading }; }
    if (W) {
      W.draw();
      const k = W.physics, e = this.t3.set(0, 0, 1).applyQuaternion(k.quaternion);
      this.last = { x: k.position.x, z: k.position.z, h: Math.atan2(e.x, e.z) };
      const w = this.q.course.fix(k.position.x, k.position.z);
      if (this.step === 0 && w && w.d < Math.max(2.1, w.hw + 0.3) && far(k.position, this.t) > 3) this.next(1);
      if (this.step >= 1) { (this.ride ??= new Ride(1e6)).step(dt, k.velocity, k.impactSpeed); W.fault = this.told ? f : null; }
      k.impactSpeed = 0;
      // Lying on its side or caught somewhere: set right again beside the road
      const up = 1 - 2 * (k.quaternion.x ** 2 + k.quaternion.z ** 2);
      this.stuck = up < 0.35 ? this.stuck + dt : 0;
      if (this.stuck > 4 && w) { this.stuck = 0; const c = this.q.course.pointAt(w.s); k.resetAt(c.x, c.z, this.last.h, this.q.world); this.ride && (this.ride.well = Math.max(0.15, this.ride.well - 0.15)); }
      if (this.step === 1 && far(k.position, dest) < 24 && k.velocity.lengthSq() < 0.4) this.next(2, this.ride?.well ?? 0.7);
    }
    if (!car) return { title: 'Ambulans şarampolde', note: 'Yanına git', bar: 0, to: this.t, sign: 'Ambulans' };
    if (this.step >= 1 && !this.told && far(car, this.t) > 110) { this.told = true; this.q.voice(f); }
    const d = far(p.position, car), id = p.winch.active ? p.winch.anchor?.id ?? '' : '', on = id.startsWith('wreck'), rear = id.endsWith(':rear'), short = on && p.winch.cableLength < 3.4;
    if (this.step === 0) return { title: 'Ambulansı yola çıkar', note: on ? (short ? 'Halat kısaldı: yavaşça ileri sür, yola çıksın' : 'Yolun üstünden yavaşça SAR') : d < 40 ? 'Yolda dur, halatı ambulansın önüne bağla (V)' : 'Hasta içeride bekliyor', bar: 0, to: d > 35 ? car : short ? dest : null, sign: d > 35 ? 'Ambulans' : this.nameOf(to) };
    if (this.step === 1) {
      const what = !this.told ? 'Sarsmadan çek' : f === 'fren' ? (rear ? 'Arkadan tut: inişte frenle' : 'Freni yok! Biri arkadan halatla tutsun') : f === 'yon' ? 'Direksiyonu boş: kısa halat, yavaş git' : 'Lastiği patlak: sağa kayıyor, yavaş git';
      return { title: `Ambulansı çek: ${this.nameOf(to)}`, note: on ? what : d < 40 ? `${what}. Halatı bağla (V)` : 'Ambulansın yanına dön', bar: this.reckons ? this.ride?.well ?? 1 : 1, to: on || d < 40 ? dest : car, sign: on || d < 40 ? this.nameOf(to) : 'Ambulans' };
    }
    return { title: 'Hasta hastanede', note: 'Elinize sağlık', bar: 1 };
  }
  dispose(): void {
    const J = this.q.jobs, id = this.truck?.winch.anchor?.id ?? '';
    if (this.truck?.winch.active && id.startsWith('wreck')) this.q.d.unhook();
    if (J.wreck) { J.wreck.dispose(); J.wreck = null; }
    for (const o of this.signs) { const m = o.getObjectByName('cross') as THREE.Mesh | undefined; if (m) { o.remove(m); m.geometry.dispose(); } }
    super.dispose();
  }
}

/** Something heavy that slides over the ground and turns with the ropes: v0 = how far, v1 = how much it is turned */
abstract class Slide extends Mission {
  protected abstract readonly span: number;
  protected get t(): { x: number; z: number; h: number } { return this.site as unknown as { x: number; z: number; h: number }; }
  private tight = 0.12;
  /** The drum gives way before the truck itself is dragged off the road. Tells how hard it pulls, 0..1 */
  protected share(p: VehiclePhysics, dt: number): number {
    const w = p.winch;
    // On snow and mud there is less hold: the rope is kept only as tight as the parked truck can stand
    this.tight = clamp(this.tight + (p.velocity.length() > 0.05 ? -0.12 : 0.03) * dt, 0.045, 0.17);
    w.restLength = Math.max(w.restLength, w.cableLength - this.tight);
    return w.tensionN > 2200 ? Math.max(0.6, clamp(w.tensionN / (p.spec.massKg * 5), 0, 1)) : 0;
  }
  /** Metres from the road at the start, less once it has been pulled in */
  protected mid(): { x: number; z: number; h: number; y: number } {
    const { k, hw, l } = this.site, c = beside(this.t, k * (hw + l - this.v[0] * this.span));
    return { ...c, h: this.t.h + (k > 0 ? -Math.PI / 2 : Math.PI / 2) + this.v[1] * 0.42, y: this.ground(c.x, c.z) };
  }
  static spot(q: Host, from: Spot, l: number, r: number, span: number, gap: number, down: [number, number]): Plan | null {
    return scan(q, from, 260, 1900, (s, p) => {
      if (bend(q, s, 20) > 0.4) return null;
      const h = (k: number): number => { const e = beside(p, k); return q.world.sampleGround(e.x, e.z).height - p.y; };
      const side = [1, -1].find((k) => {
        const a = h(k * (p.hw + l)), b = h(k * (p.hw + l - span));
        if (a < down[0] || a > down[1] || Math.abs(b) > 1.1 || Math.abs(h(k * (p.hw + l + r * 0.7)) - h(k * (p.hw + l - r * 0.7))) > 1.4) return false;
        for (let e = l - span; e <= l + 0.1; e += 2) if (!clear(q, beside(p, k * (p.hw + e)), gap) || (q.world.sampleGround(beside(p, k * (p.hw + e)).x, beside(p, k * (p.hw + e)).z).waterDepth ?? 0) > 0) return false;
        return true;
      });
      const to = side ? places(q, p, 250, 3200)[0] : null;
      return side && to ? { x: r2(p.x), z: r2(p.z), site: { x: r2(p.x), z: r2(p.z), h: r2(p.h), hw: r2(p.hw), k: side, l, to: to.id } } : null;
    });
  }
}

/** The house of Fadime Nine: two corners, one glass of tea */
export class House extends Slide {
  static plan(q: Host, from: Spot): Plan | null { return Slide.spot(q, from, 11.5, 3.4, 5, 3.1, [-2.6, 1.2]); }
  protected readonly span = 5;
  private readonly o = box(2.45, 2.1);
  private readonly left = this.hook('l', 'Ev • Sol köşe');
  private readonly right = this.hook('r', 'Ev • Sağ köşe');
  private readonly m = house();
  private spill = 0;
  private tiltAt = 0;
  private crackAt = 0;
  constructor(q: Host, S: Mission['S']) { super(q, S); this.root.add(this.m); this.solid.push(this.o); this.pose(); }
  get scene() { return { key: 'how', up: 1.8, far: 16, high: 4.8, at: this.mid() }; }
  private pose(): void {
    const c = this.mid(), n = this.ground(c.x + Math.sin(c.h) * 2, c.z + Math.cos(c.h) * 2) - this.ground(c.x - Math.sin(c.h) * 2, c.z - Math.cos(c.h) * 2), shake = this.step === 1 ? Math.sin(this.age * 23) * 0.006 : 0;
    this.m.position.set(c.x, c.y + 0.05, c.z);
    this.m.rotation.set(-Math.atan2(n, 4) * 0.8, c.h, -this.v[1] * 0.09 + shake, 'YXZ');
    this.m.updateMatrixWorld();
    this.left.position.set(1.6, 0.4, 2.5).applyMatrix4(this.m.matrixWorld);
    this.right.position.set(-1.6, 0.4, 2.5).applyMatrix4(this.m.matrixWorld);
    place(this.o, c.x, c.z, c.h, c.y, 3.4);
  }
  protected live(dt: number, p: VehiclePhysics): Say {
    this.pose();
    const l = this.rope(this.left), r = this.rope(this.right), f = l || r, side = l ? 1 : -1, d = far(p.position, this.m.position), n = Math.max(1, this.there.length), turn = this.S.v[1];
    const pull = f ? this.share(p, dt) : 0;
    if (pull > 0 && this.step < 2) {
      // Alone it takes about half a minute, together it goes quicker, but not twice as quick
      const v = (pull / (30 * (0.45 + 0.55 * n))) * (this.step === 1 ? 1.9 : 1), stuck = turn * side > 0.75;
      this.grow(0, v * dt * (stuck ? 0.3 : 1));
      if (turn * side < 0.95) this.grow(1, side * v * dt * 3.2);
      if (stuck && this.age > this.tiltAt) { this.tiltAt = this.age + 40; this.q.voice('tilt'); }
    }
    if (this.step < 2) this.spill = Math.min(1, this.spill + Math.max(0, Math.abs(turn) - 0.45) * dt * (this.step ? 0.03 : 0.09));
    if (this.reckons) {
      if (this.step === 0 && this.S.v[0] > 0.5) this.next(1);
      if (this.step === 1) { this.grow(1, -this.S.v[1] * 0.06 * dt); if (this.S.v[0] < 0.999 && this.S.v[0] > 0.35) this.grow(0, -0.011 * dt); if (this.S.v[0] >= 0.998) this.next(2, 1 - 0.6 * this.spill); }
    }
    if (this.step === 1 && this.age > this.crackAt) { this.crackAt = this.age + 3.5; this.q.d.sound('crack'); }
    const cup = `🍵 %${Math.round((1 - this.spill) * 100)}`, lean = Math.abs(turn) > 0.45 ? (turn > 0 ? ' • sağ köşeden çek' : ' • sol köşeden çek') : ' • düz gidiyor';
    if (this.step >= 2) return { title: 'Ev yeni yerinde', note: `Çay taze ${cup}`, bar: 1 };
    if (!f) return { title: this.step ? 'Yarık açılıyor, hemen çek!' : 'Kayan ev', note: d < 42 ? `Yolda dur, evin bir köşesine halat bağla (V)${lean}` : 'Evin yanına git', bar: this.v[0], to: d > 42 ? this.t : null, sign: 'Ev' };
    return { title: this.step ? 'Bırak çayı, tam güç SAR!' : `Evi düz çek ${cup}`, note: p.winch.cableLength < 2.8 ? 'Halat bitti: çöz (G), geri çekil, yeniden bağla' : Math.abs(turn) > 0.7 ? `Ev yan döndü${lean}` : `%${Math.round(this.v[0] * 100)}${lean}`, bar: this.v[0] };
  }
}

/** The helicopter that always helps: nose to the firm ground, a rope at the tail against the wind, then patient and engine */
export class Heli extends Slide {
  static plan(q: Host, from: Spot): Plan | null { return Slide.spot(q, from, 13, 4, 4, 4.2, [-2, 1.4]); }
  protected readonly span = 4;
  private readonly o = box(1.4, 5.5);
  private readonly nose = this.hook('n', 'Helikopter • Burun');
  private readonly tail = this.hook('t', 'Helikopter • Kuyruk');
  private readonly m: Helicopter;
  private readonly ring = new THREE.Vector3();
  private spin = 0;
  private up = 0;
  private windAt = 9;
  private readonly fly = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, rope: 0 };
  constructor(q: Host, S: Mission['S']) {
    super(q, S);
    this.m = new Helicopter(q.scene);
    this.solid.push(this.o);
    this.pose(0);
    const c = beside(this.t, this.site.k * (this.site.hw + 1.4), 4);
    this.person('hasta', c.x, c.z, this.t.h, { coat: 0x8a6a35, trousers: 0x2b323d, hair: 0x8d8a86, skin: 0xcf9874, hat: 'none' });
    const e = beside(this.t, this.site.k * (this.site.hw + 1.4), 5.4);
    this.person('kaan', e.x, e.z, this.t.h, { coat: 0xd8622a, trousers: 0x2b323d, hair: 0x2a1d15, skin: 0xd9a583, hat: 'cap', hatColor: 0x23272b });
  }
  get scene() { return { key: 'how', up: 1.6, far: 21, high: 5.5, at: this.mid() }; }
  /** Somebody who has the patient */
  private get nurse(): string | null { return this.S.crew.find((m) => m.got)?.id ?? null; }
  private pose(dt: number): void {
    const c = this.mid(), F = this.fly, fly = this.step >= 2, to = fly && this.nurse ? this.q.d.pose(this.nurse)?.position : null;
    this.up = Math.min(1, this.up + (fly ? dt / 9 : 0));
    const e = this.up * this.up * (3 - 2 * this.up);
    if (!fly || !to) { F.x = c.x; F.z = c.z; F.yaw = c.h; F.pitch = F.roll = 0; }
    else {
      const k = Math.min(1, dt * 0.55) * e, dx = to.x - F.x, dz = to.z - F.z;
      F.x += dx * k; F.z += dz * k;
      if (Math.hypot(dx, dz) > 6) F.yaw += wrap(Math.atan2(dx, dz) - F.yaw) * Math.min(1, dt * 0.8) * e;
      F.pitch += (Math.min(0.13, Math.hypot(dx, dz) * 0.006) - F.pitch) * Math.min(1, dt);
    }
    F.y = Math.max(c.y + 1.62, this.ground(F.x, F.z) + 1.62 + e * 26 + (fly ? Math.sin(this.age * 0.7) * 0.5 : 0));
    this.spin = Math.min(1, this.spin + (fly || this.S.v[2] > 0.6 ? dt / 5 : 0));
    this.ring.set(F.x, F.y - 1.9, F.z);
    this.m.update(dt * this.spin, F, this.ring, null);
    const s = Math.sin(F.yaw), k = Math.cos(F.yaw), low = this.up > 0 ? -900 : F.y - 0.6;
    this.nose.position.set(F.x + s * 5.6, low, F.z + k * 5.6);
    this.tail.position.set(F.x - s * 9.5, low + 1, F.z - k * 9.5);
    if (this.up > 0) place(this.o, 0, 0, 0, -999, 0); else place(this.o, F.x, F.z, F.yaw, c.y, 2.6);
  }
  protected live(dt: number, p: VehiclePhysics, impact: number): Say {
    this.pose(dt);
    const n = this.rope(this.nose), t = this.rope(this.tail), d = far(p.position, this.fly), turn = this.S.v[1], many = Math.max(1, this.there.length), home = this.t, to = this.site.to as unknown as string;
    if (this.step === 0) {
      const pull = n || t ? this.share(p, dt) : 0;
      if (n && pull > 0) { this.grow(0, (Math.abs(turn) < 0.7 ? 1 : 0.35) * (pull / (17 * (1 + 0.3 * Math.max(0, many - 2)))) * dt); this.grow(1, -turn * (many > 1 ? 0.05 : 0.3) * dt); }
      if (t && pull > 0) this.grow(1, -clamp(turn, -0.25, 0.25) * Math.max(0.4, pull) * 0.9 * dt);
      if (this.reckons) {
        // Gusts push the tail to one side, then to the other
        const gust = Math.sin(this.age * 0.23 + this.S.seed) + 0.4 * Math.sin(this.age * 0.61);
        if (this.S.v[0] > 0.03) this.grow(1, gust * (many > 1 ? 0.06 : 0.035) * dt);
        if (this.S.v[0] >= 0.998) this.next(1);
      }
      if (many > 1 && Math.abs(turn) > 0.6 && this.age > this.windAt) { this.windAt = this.age + 25; this.q.voice('wind'); }
      const twist = Math.abs(turn) > 0.6;
      if (!n && !t) return { title: 'Helikopteri düz zemine çek', note: d < 44 ? (twist ? 'Kuyruk savruluyor: halatı kuyruğa bağla (V)' : 'Yolda dur, halatı burnuna bağla (V)') : 'Helikopterin yanına git', bar: this.v[0], to: d > 44 ? home : null, sign: 'Helikopter' };
      return { title: n ? 'Yavaşça SAR' : 'Kuyruğu tut', note: p.winch.cableLength < 2.8 ? 'Halat bitti: çöz (G), geri çekil, yeniden bağla' : twist ? (n && many > 1 ? 'Kuyruk savruldu: biri kuyruktan tutsun' : 'Kuyruk savruldu, düzeliyor…') : `%${Math.round(this.v[0] * 100)} çekildi`, bar: this.v[0] };
    }
    if (this.nurse) this.gone('hasta');
    if (this.step >= 2) this.gone('kaan');
    const m = this.mine!, by = beside(home, 0, 5);
    if (this.step === 1) {
      const on = this.S.v[2] >= 0.999;
      if (this.reckons && on && this.nurse) this.next(2);
      // Two may have stopped beside him at the same moment: he goes with the first
      if (m.got && this.nurse === m.id) return this.carry(dt, impact, by, 12, 'Hasta', this.spawn(to), this.nameOf(to));
      // Alone: first the engine, then the patient
      const mine = on && !this.nurse;
      if (!mine && !on) {
        const near = this.stands(this.fly, 15);
        if (near) this.grow(2, dt / 6.5);
        const free = !this.nurse && this.S.n > 1;
        return { title: 'Motoru aracından çalıştır', note: near ? 'Akü bağlandı, bekle…' : free ? 'Biri helikopterin yanında dursun, öbürü hastayı alsın' : 'Helikopterin yanında dur', bar: free && this.stands(by, 9) ? this.take(dt, by) : this.v[2], to: d > 25 ? home : null, sign: 'Helikopter' };
      }
      if (mine) return this.carry(dt, impact, by, 12, 'Hasta', this.spawn(to), this.nameOf(to));
      return { title: 'Motor çalıştı', note: `Hasta yolda: ${this.q.d.nameOf(this.nurse!)}`, bar: 1 };
    }
    if (this.step === 2) {
      if (m.got && this.nurse === m.id) { if (m.gave) this.next(3); return this.carry(dt, impact, by, 12, 'Hasta', this.spawn(to), this.nameOf(to)); }
      return { title: 'Helikopter havalandı', note: `${this.nurse ? this.q.d.nameOf(this.nurse) : 'Arkadaşın'} hastayı götürüyor: yolunu aç`, bar: 1, to: this.spawn(to), sign: this.nameOf(to) };
    }
    return { title: 'Hasta emin ellerde', note: 'Kaan size borçlandı', bar: 1 };
  }
  /** Two are there: whoever stands beside the patient takes him while the other one starts the engine */
  private take(dt: number, by: Spot): number { const k = this.waits(dt, by, 9, 3); if (k >= 1) { this.ask('got'); this.q.d.sound('load'); } return k; }
  turned(was: number): void { if (this.step === 1 && was === 0 && this.pulling) this.q.d.unhook(); if (this.step === 2) this.q.voice('go'); }
  dispose(): void { this.m.dispose(); super.dispose(); }
}

/** Haydar Usta presses the bucket down in a steady beat: only a rope that pulls at that moment helps */
const BEAT = 5000, FROM = 0.62, TO = 0.95;
export class Digger extends Mission {
  static plan(q: Host, from: Spot): Plan | null {
    const M = q.region.mires.filter((m) => { const d = far(m, from), w = q.region.roads.find((o) => m.s >= o.from && m.s <= o.to); return d > 220 && d < 1900 && !w?.need; }).sort(() => Math.random() - 0.5);
    for (const m of M.slice(0, 12)) { const r = q.jobs.guide.plain(from, m); if (!r.needs.length && r.m < 4000) return { x: r2(m.x), z: r2(m.z), site: { x: r2(m.x), z: r2(m.z), h: r2(m.heading), y: r2(m.y) } }; }
    return null;
  }
  private readonly m = digger();
  private readonly o = box(1.35, 1.9);
  private readonly front = this.hook('f', 'Kepçe • Ön');
  private readonly rear = this.hook('r', 'Kepçe • Arka');
  private beat = -1;
  private bad = 0;
  private wet = false;
  constructor(q: Host, S: Mission['S']) { super(q, S); this.root.add(this.m.root); this.solid.push(this.o); this.pose(0); }
  get scene() { return { key: 'how', up: 1.6, far: 13, high: 4 }; }
  private get phase(): number { return ((this.q.now() % BEAT) + BEAT) % BEAT / BEAT; }
  private pose(f: number): void {
    const T = this.site, g = this.m.root, up = f < FROM ? Math.min(1, f / 0.5) : f < TO ? 1 - Math.min(1, (f - FROM) / 0.16) : 0, push = f >= FROM && f < TO ? 0.1 : 0, done = this.step >= 1;
    g.position.set(T.x, Math.max(this.ground(T.x, T.z) - 0.4, T.y - 0.5) - 1.05 * (1 - this.v[0]) + push + (done ? 0.35 : 0), T.z);
    g.rotation.set((0.16 - push) * (1 - this.v[0]), T.h, 0.13 * (1 - this.v[0]) * (T.x % 2 > 0 ? 1 : -1), 'YXZ');
    this.m.arm.rotation.x = done ? -0.25 : 0.24 - up * 0.62;
    g.updateMatrixWorld();
    this.front.position.set(0, 1.15, 2).applyMatrix4(g.matrixWorld);
    this.rear.position.set(0, 1.15, -2).applyMatrix4(g.matrixWorld);
    place(this.o, T.x, T.z, T.h, T.y, 2.8);
  }
  protected live(dt: number, p: VehiclePhysics): Say {
    const f = this.phase, open = f >= FROM && f < TO, T = this.site, d = far(p.position, T as unknown as Spot), pull = this.rope(), n = Math.max(1, this.there.length), deaf = this.S.v[0] > 0.55, reel = p.winch.mode === 'reel_in' && pull > 6000;
    this.pose(f);
    const k = Math.floor(this.q.now() / BEAT);
    if (open && k !== this.beat) { this.beat = k; if (d < 60 && this.step === 0 && !deaf && this.age > 6) this.q.voice('now'); }
    if (deaf && !this.wet) { this.wet = true; if (this.step === 0) this.q.voice('turn'); }
    if (this.step === 0 && pull) {
      if (open && reel) this.grow(0, dt / ((TO - FROM) * 5 * 7.5 * (0.35 + 0.65 * n)));
      // A little late or early does no harm
      this.bad = !open && reel && f > 0.09 && f < FROM - 0.06 ? this.bad + dt : 0;
      if (this.bad > 0.4 && this.S.v[0] > 0.02) this.grow(0, -0.018 * dt);
    }
    if (this.reckons && this.step === 0 && this.S.v[0] >= 0.998) this.next(1, 1);
    if (this.step) return { title: 'Haydar Usta çıktı', note: 'Kepçe sağlam zeminde', bar: 1 };
    if (!pull) return { title: 'Haydar Usta batıyor', note: d < 40 ? '12 metre geride dur, halatı kepçeye bağla (V)' : 'Bataklığın yanına git', bar: this.v[0], to: d > 40 ? (T as unknown as Spot) : null, sign: 'Kepçe' };
    if (deaf) return { title: 'Telsiz sustu: kepçeye bak!', note: this.bad > 0.4 ? 'Erken çektin: HALAT ile bekle' : 'Kol inince SAR, kalkarken HALAT', bar: this.v[0] };
    return { title: open ? '🟢 ŞİMDİ! SAR!' : `Bekle… ${'●'.repeat(clamp(Math.ceil((FROM - f) * 5), 1, 3))}`, note: open ? (reel ? 'Çıkıyor!' : 'SAR düğmesine bas') : this.bad > 0.4 ? 'Erken çekince batıyor: HALAT ile bekle' : 'Kol inince sar', bar: this.v[0] };
  }
}
