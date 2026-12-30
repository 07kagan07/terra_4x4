import * as THREE from 'three';
import type { VehiclePhysics } from '../physics/vehiclePhysics';
import type { WinchAnchor } from '../world/testBenchTerrain';
import { Ride } from './emergency';
import type { PersonLook } from './people';
import { beside, bend, box, Cable, clamp, clear, far, Mission, place, places, r2, scan, type Host, type Say, type Spot } from './questCore';
import { generator, incubator, lorry, millWheel, roadworks, table } from './questModels';
import type { Plan } from './questRopes';

const G = 9.81;
/** Something heavy that rolls along a road: one number, reckoned by one game and drawn by all */
abstract class Roller extends Mission {
  protected s = 0;
  protected speed = 0;
  protected readonly o = box(1.15, 3.6);
  private jolt = 0;
  private sentAt = 0;
  private seen = 0;
  protected abstract readonly mass: number;
  /** Which way along the course */
  protected get dir(): number { return (this.S.site.s1 as number) > (this.S.site.s0 as number) ? 1 : -1; }
  protected get length(): number { return Math.abs((this.S.site.s1 as number) - (this.S.site.s0 as number)); }
  protected spot(s: number): { x: number; z: number; h: number; y: number } { const p = this.q.course.pointAt((this.S.site.s0 as number) + this.dir * s); return { x: p.x, z: p.z, h: p.heading + (this.dir < 0 ? Math.PI : 0), y: this.ground(p.x, p.z) }; }
  /** Fall of the road there, positive = down */
  protected fall(s: number): number { return (this.spot(s - 3).y - this.spot(s + 3).y) / 6; }
  get at(): Spot { return this.spot(this.s); }

  /** Roads that go down for so long without anything built on them */
  static slope(q: Host, from: Spot, long: number, least: number): { s0: number; s1: number; x: number; z: number; to: string } | null {
    const C = q.course, y = (s: number): number => { const p = C.pointAt(s); return q.world.sampleGround(p.x, p.z).height; }, bad = new Set(['ford', 'bridge', 'lake', 'swamp', 'bog', 'crevasse', 'logs', 'steps', 'rocks']);
    const of = (e: number, most = 2000) => scan(q, from, 300, most, (s) => {
      const road = q.region.roads.find((o) => s >= o.from && s <= o.to)!;
      for (const d of [1, -1]) {
        const end = s + d * long;
        if (end < road.from + 45 || end > road.to - 45 || y(s) - y(end) < long * e) continue;
        let ok = true;
        for (let k = 0; k <= long && ok; k += 14) { const p = C.pointAt(s + d * k); ok = !C.gap(s + d * k) && !bad.has(C.sectionAt(s + d * k).kind) && !(road.mid !== null && Math.abs(s + d * k - road.mid) < 60) && !q.region.mires.some((m) => far(m, p) < 14) && (k + 28 > long || y(s + d * k) - y(s + d * (k + 28)) > -0.7); }
        if (ok) { const p = C.pointAt(s); return { s0: r2(s), s1: r2(end), x: r2(p.x), z: r2(p.z), to: '' }; }
      }
      return null;
    }, 30);
    return of(least) ?? of(least * 0.6) ?? of(least * 0.6, 3400) ?? of(least * 0.35, 2600);
  }

  /** What the bumpers of this truck gave it since the last time (N s along the way) */
  protected bump(h: number): number { const j = (this.o.jx ?? 0) * Math.sin(h) + (this.o.jz ?? 0) * Math.cos(h); this.o.jx = this.o.jz = this.o.jr = 0; return j; }
  /** Brings the drawn place up to date: reckoned here, or followed from the network */
  protected roll(dt: number, accel: (force: number) => number, most: number): void {
    const p = this.spot(this.s), mine = this.rope(), w = this.truck.winch;
    let pull = 0;
    if (mine && w.anchor) {
      pull = mine * this.along(w.anchor, this.t3).dot(new THREE.Vector3(Math.sin(p.h), 0, Math.cos(p.h)));
      w.isPeerTarget = true;
      w.peerTargetVelocity.set(Math.sin(p.h) * this.speed, 0, Math.cos(p.h) * this.speed);
    }
    const j = this.bump(p.h);
    this.jolt += j;
    if (this.reckons) {
      this.push(pull, 0);
      this.jolt = 0;
      if (dt > 0) {
        const others = this.all('f', true) + this.all('g', true), a = accel(pull + others);
        this.speed = clamp(this.speed + a * dt + j / this.mass, -1.5, most);
        if (Math.abs(this.speed) < 0.03 && Math.abs(a) < 0.05) this.speed = 0;
        this.s = clamp(this.s + this.speed * dt, 0, this.length);
      }
      if (performance.now() - this.sentAt > 130) { this.sentAt = performance.now(); if (this.S.n > 1 || this.speed) this.q.send('run', { s: r2(this.s), v: r2(clamp(this.speed, -20, 20)) }); }
    } else {
      // A push lasts until the next word of it
      if (performance.now() - this.sentAt > 150) { this.push(pull, clamp(this.jolt / 0.16, -9e4, 9e4)); this.jolt = 0; this.sentAt = performance.now(); }
      const r = this.S.runs;
      if (r) {
        if (r[2] !== this.seen) this.seen = r[2];
        const t = clamp((this.q.now() - r[2]) / 1000, 0, 0.6), want = r[0] + r[1] * t;
        this.speed = r[1];
        this.s += this.speed * dt;
        this.s += (want - this.s) * (Math.abs(want - this.s) > 8 ? 1 : Math.min(1, dt * 4));
      }
    }
    this.o.vx = Math.sin(p.h) * this.speed; this.o.vz = Math.cos(p.h) * this.speed;
  }
  turned(_was: number): void { if (this.reckons && this.S.runs) { this.s = this.S.runs[0]; this.speed = this.S.runs[1]; } }
}

/** A lorry full of logs without brakes: bumpers in front, ropes behind */
export class Runaway extends Roller {
  static plan(q: Host, from: Spot): Plan | null { const t = Roller.slope(q, from, 520, 0.055); return t ? { x: t.x, z: t.z, site: { s0: t.s0, s1: t.s1 } } : null; }
  private readonly m = lorry();
  private readonly back = this.hook('b', 'Kamyon • Arka');
  private readonly nose = this.hook('f', 'Kamyon • Ön');
  protected readonly mass = 7000 + 4200 * (Math.min(4, this.S.n) - 1);
  private near = 0;
  private still = 0;
  private hot = false;
  private asked1 = false;
  private kick = 0;
  constructor(q: Host, S: Mission['S']) { super(q, S); this.root.add(this.m); Object.assign(this.o, { hx: 1.12, hz: 3.75, mass: this.mass, vx: 0, vz: 0 }); this.solid.push(this.o); if (S.runs) this.s = S.runs[0]; this.pose(); }
  get pulling(): boolean { return false; }
  private pose(): void {
    const p = this.spot(this.s), a = this.spot(this.s + 2.6).y, b = this.spot(this.s - 2.6).y;
    this.m.position.set(p.x, (a + b) / 2 + 0.02, p.z);
    this.m.rotation.set(-Math.atan2(a - b, 5.2), p.h, Math.sin(this.age * 6) * 0.008 * Math.min(1, this.speed), 'YXZ');
    this.m.updateMatrixWorld();
    this.back.position.set(0, 0.85, -3.85).applyMatrix4(this.m.matrixWorld);
    this.nose.position.set(0, 0.85, 3.85).applyMatrix4(this.m.matrixWorld);
    place(this.o, p.x, p.z, p.h, p.y, 2.7);
  }
  stops() { const e = this.spot(this.length); return this.step < 2 ? [{ x: e.x, z: e.z, text: 'Hendek: buraya varmadan durdur', now: false }] : []; }
  protected live(dt: number, p: VehiclePhysics): Say {
    // Once it jumps out of gear: halfway down, or when the crew has almost stopped it for the first time
    const surge = this.S.v[0] > 0.5;
    if (this.step === 1 && this.reckons && !surge && !this.asked1 && (this.s > this.length * 0.5 || (this.s > 3 && this.speed < 0.9))) { this.asked1 = true; this.grow(0, 1); }
    if (surge && this.step === 1) this.kick += dt;
    const wild = surge && this.kick < 4.5;
    if (this.step === 1) this.roll(dt, (f) => (wild ? 1.3 - 0.55 * f / this.mass : 0) + G * clamp(this.fall(this.s) * (surge ? 1.25 : 1), 0.055, 0.16) - 0.12 - Math.max(0, this.speed - 5) * 0.12 + f / this.mass, surge ? 9 : 7.5);
    else this.speed = 0;
    this.pose();
    const d = far(p.position, this.m.position), left = this.length - this.s, on = this.rope(), front = this.t3.copy(p.position).sub(this.m.position), h = this.spot(this.s).h, ahead = front.x * Math.sin(h) + front.z * Math.cos(h);
    if (this.step === 0) {
      this.near = d < 75 ? this.near + dt : this.near;
      if (this.near > 4) this.next(1);
      return { title: 'Freni patlak kamyon', note: d < 75 ? 'El freni kopmak üzere! Biriniz önüne, biriniz arkasına' : 'Şoför el freniyle zor tutuyor, yetiş', bar: 0, to: d > 50 ? this.at : null, sign: 'Kamyon' };
    }
    if (this.step === 1) {
      if (surge && !this.hot) { this.hot = true; if (left > 40) this.q.voice('turn'); this.q.d.sound('bang'); }
      if (this.reckons) {
        this.still = Math.abs(this.speed) < 0.25 && surge && !wild ? this.still + dt : 0;
        if (this.still > 2.6) this.next(2, 0.6 + 0.4 * clamp(left / this.length + 0.25, 0, 1));
        else if (left < 1.5) this.next(2, clamp(0.6 - this.speed * 0.07, 0.25, 0.6));
      }
      const kmh = `${Math.round(this.speed * 3.6)} km/sa • hendeğe ${Math.round(left)} m`;
      return { title: this.still > 0.3 ? 'Durdu! Böyle tut!' : wild ? 'Hızlanıyor! Hepiniz asılın!' : 'Kamyonu yavaşlat', note: on ? `Fren yap, halatı bırakma • ${kmh}` : ahead > 0 && ahead < 14 ? `Tampona yasla ve fren yap • ${kmh}` : d < 38 && ahead < 0 ? `Arkasına halat bağla (V), fren yap • ${kmh}` : `Önüne geç ya da arkasından yetiş • ${kmh}`, bar: this.s / this.length, to: d > 60 ? this.at : null, sign: 'Kamyon' };
    }
    return { title: 'Kamyon durdu', note: left < 2 ? 'Hendekte durdu, şoför iyi' : `Hendeğe ${Math.round(left)} m kala`, bar: 1 };
  }
  turned(was: number): void { super.turned(was); if (this.step === 1 && was === 0) { this.q.voice('go'); this.q.d.sound('bang'); } }
}

/** The wheel of the mill runs away, comes to rest on the flat, and is brought to the mill between two ropes */
export class Millwheel extends Roller {
  static plan(q: Host, from: Spot): Plan | null { const t = Roller.slope(q, from, 330, 0.045); return t ? { x: t.x, z: t.z, site: { s0: t.s0, s1: t.s1 } } : null; }
  private readonly m = millWheel();
  private readonly axle: WinchAnchor = this.hook('a', 'Değirmen çarkı');
  protected readonly mass = 1100 + 500 * (Math.min(4, this.S.n) - 1);
  private near = 0;
  private told = 0;
  private late = 0;
  constructor(q: Host, S: Mission['S']) { super(q, S); this.root.add(this.m); Object.assign(this.o, { hx: 0.5, hz: 1.4, mass: this.mass, vx: 0, vz: 0 }); this.solid.push(this.o); if (S.runs) this.s = S.runs[0]; const e = this.spot(this.length), c = beside(e, 5); this.person('degirmenci', c.x, c.z, e.h + Math.PI, { coat: 0xe8e2d2, trousers: 0x4a4038, hair: 0x8b8782, skin: 0xd9a583, hat: 'cap', hatColor: 0xdad4c4, beard: true }); this.pose(); }
  /** Where it comes to rest by itself */
  private get rest(): number { return this.length * 0.55; }
  get pulling(): boolean { return false; }
  private pose(): void {
    const p = this.spot(this.s), lean = Math.sin(this.age * 2.3) * 0.05 * Math.min(1, Math.abs(this.speed)) + (Math.abs(this.speed) < 0.1 ? 0.03 : 0);
    this.m.position.set(p.x, p.y + 1.47, p.z);
    this.m.rotation.set(this.s / 1.5, p.h, lean, 'YZX');
    this.axle.position.set(p.x, p.y + 1.5, p.z);
    place(this.o, p.x, p.z, p.h, p.y, 2.9);
  }
  stops() { const e = this.spot(this.length); return [{ x: e.x, z: e.z, text: 'Değirmen kapısı', now: this.step === 2 }]; }
  protected live(dt: number, p: VehiclePhysics): Say {
    const away = this.S.v[0] >= 0.99;
    if (this.step === 0) this.roll(dt, () => (away || this.near > 2.5 ? (this.rest - this.s > 26 ? 1.4 : (-this.speed * this.speed) / (2 * Math.max(0.6, this.rest - this.s))) : 0), 8.5);
    else if (this.step === 1) this.roll(dt, (f) => { const g = G * clamp(this.fall(this.s), -0.12, 0.15), a = g + f / this.mass; return Math.abs(this.speed) < 0.06 && Math.abs(a) < 0.5 ? -this.speed * 4 : a - Math.sign(this.speed) * 0.32; }, 9);
    else this.speed = 0;
    this.pose();
    const d = far(p.position, this.m.position), end = this.spot(this.length), left = this.length - this.s, on = this.rope(), h = this.spot(this.s).h, ahead = (p.position.x - this.m.position.x) * Math.sin(h) + (p.position.z - this.m.position.z) * Math.cos(h);
    if (this.step === 0) {
      this.near = d < 80 ? this.near + dt : this.near;
      if (this.near > 2.5 && !away) this.grow(0, dt * 3);
      if (this.reckons && this.s > this.rest - 3 && Math.abs(this.speed) < 0.4) this.next(1);
      return { title: this.s > 1 ? 'Çark kaçıyor, peşinden git!' : 'Değirmen çarkı', note: this.s > 1 ? `${Math.round(this.speed * 3.6)} km/sa • düzlükte duracak` : 'Kamyondan indiriyorlar, yanına git', bar: this.s / this.rest, to: d > 30 ? this.at : null, sign: 'Çark' };
    }
    if (this.step === 1) {
      if (this.speed > 2.4 && this.age > this.told) { this.told = this.age + 20; this.q.voice('turn'); }
      if (this.reckons) {
        this.late = left < 5 && Math.abs(this.speed) < 0.35 ? this.late + dt : 0;
        if (this.late > 1.5) this.next(2, 1);
        else if (left < 0.5 && this.speed > 1.2) this.next(2, clamp(1.15 - this.speed * 0.17, 0.4, 1));
      }
      const v = `Değirmene ${Math.round(left)} m`;
      return { title: this.speed > 2.4 ? 'Çark hızlandı: arkadan tut!' : 'Çarkı değirmene götür', note: on ? (ahead > 0 ? `Yavaşça çek, ardından gelir • ${v}` : `Arkadan frenle • ${v}`) : d < 38 ? `Biri önden, biri arkadan bağlasın (V) • ${v}` : 'Çarkın yanına git', bar: this.s / this.length, to: d > 38 ? this.at : on && ahead > 0 ? end : null, sign: d > 38 ? 'Çark' : 'Değirmen' };
    }
    return { title: 'Çark yerinde', note: 'Bu gece değirmen dönecek', bar: 1 };
  }
  turned(was: number): void { super.turned(was); if (this.step === 1 && was === 0) this.q.voice('how'); }
}

/** One truck carries the baby, the other one the current for it */
export class Breath extends Mission {
  static plan(q: Host, from: Spot): Plan | null {
    const A = places(q, from, 150, 2600).filter((o) => o.id !== 'kamp');
    for (const a of A.slice(0, 5)) { const w = q.world.spawns, r = q.jobs.guide.plain(w[a.id], w.kamp), to = !r.needs.length && r.m > 700 && r.m < 2600 ? { id: 'kamp', m: r.m } : places(q, w[a.id], 700, 2400)[0]; if (to) return { x: r2(w[a.id].x), z: r2(w[a.id].z), site: { a: a.id, to: to.id, m: Math.round(to.m) } }; }
    return null;
  }
  private readonly baby = incubator();
  private readonly gen = generator();
  private readonly cable = new Cable(this.q.scene, 0xe2571c);
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private cold = 0;
  private alarm = 0;
  constructor(q: Host, S: Mission['S']) { super(q, S); this.root.add(this.baby, this.gen); }
  private get from(): Spot & { headingRad: number } { return this.spawn(this.S.site.a as string); }
  private get dest(): Spot { return this.spawn(this.S.site.to as string); }
  /** Who has the incubator (0) and who the generator (1); one alone has both */
  private holder(i: number): string | null { const l = this.there; return l.find((m) => m.role === i)?.id ?? (this.step > 0 || l.length < 2 ? l.filter((m) => m.role >= 0).sort((p, q) => p.role - q.role)[0]?.id ?? null : null); }
  get at(): Spot { const h = this.step > 0 ? this.holder(0) : null, p = h && h !== this.q.me ? this.q.d.pose(h)?.position : null; return p ?? this.from; }
  private lay(m: THREE.Object3D, who: string | null, side: number, out: THREE.Vector3): void {
    const T = who ? this.q.d.pose(who) : null;
    if (T) { const b = this.q.d.bed(who!); m.position.set(side, b.y, b.z).applyQuaternion(T.quaternion).add(T.position); m.quaternion.copy(T.quaternion); }
    else { const f = this.from, c = beside({ x: f.x, z: f.z, h: f.headingRad }, 5.5, side * 3); m.position.set(c.x, this.ground(c.x, c.z), c.z); m.rotation.set(0, f.headingRad, 0); }
    out.copy(m.position); out.y += 0.5;
  }
  protected live(dt: number, p: VehiclePhysics, impact: number): Say {
    const H0 = this.holder(0), H1 = this.holder(1), one = H0 !== null && H0 === H1, me = this.q.me, m = this.mine!, both = (one ? 0.36 : 0);
    this.lay(this.baby, this.step > 0 || this.there.some((o) => o.role === 0) ? H0 : null, both || (H0 ? 0 : 0.5), this.a);
    this.lay(this.gen, this.step > 0 || this.there.some((o) => o.role === 1) ? H1 : null, -both || (H1 ? 0 : -0.5), this.b);
    const gap = this.a.distanceTo(this.b), tied = one || gap < 13;
    if (tied && this.step > 0 && this.step < 4) this.cable.span(this.a, this.b, one ? 0.1 : Math.max(0.1, (13 - gap) * 0.12)); else this.cable.mesh.visible = false;
    if (this.step === 0) {
      const d = far(p.position, this.from), k = m.role < 0 ? this.waits(dt, this.from, 16, 2) : 0, free = [0, 1].find((r) => !this.S.crew.some((o) => o.role === r)), n = this.there.length;
      if (k >= 1) { this.ask('role', { r: free ?? Math.max(...this.S.crew.map((o) => o.role)) + 1 }); if (free !== undefined) this.q.d.sound('load'); }
      if (m.role === 0 || n < 2) if (this.S.crew.some((o) => o.role === 0) && (n < 2 || this.S.crew.some((o) => o.role === 1))) this.next(1);
      return m.role < 0 ? { title: free === 1 ? 'Jeneratörü al' : 'Kuvözü al', note: d < 16 ? (k > 0.05 ? 'Yükleniyor, bekle…' : 'Şimdi dur') : `${this.nameOf(this.S.site.a as string)} noktasına git`, bar: k, to: this.from, sign: free === 1 ? 'Jeneratör' : 'Kuvöz' }
        : { title: m.role === 0 ? 'Kuvöz sende' : 'Jeneratör sende', note: 'Öbür araç bekleniyor', bar: 1 };
    }
    // Somebody has gone: whoever stands near takes over
    if (m.role < 0 && this.step < 4) { const r = [0, 1].find((i) => !this.S.crew.some((o) => o.role === i)); if (r !== undefined && H0 && far(p.position, this.at) < 14) this.ask('role', { r }); }
    const babyV = H0 === me, half = this.step === 1 || this.step === 3, slow = p.velocity.length() < 6.4, power = this.step !== 2 && tied && (!one || slow), used = this.S.v[3], left = Math.max(0, Math.round(40 - used));
    if (babyV && this.step < 4) {
      const R = (this.ride ??= new Ride((this.S.site.m as number) / 3.6 + 150));
      R.step(dt, p.velocity, impact);
      if (power) { if (used > 0) this.grow(3, -dt * 2.5); } else this.grow(3, dt * (this.step === 2 ? 0.6 : 1));
      if (used >= 40) { this.cold += dt; R.well = Math.max(0.15, R.well - 0.012 * dt); }
      const rest = this.q.jobs.guide.distance(p.position, this.dest);
      if (this.step === 1 && rest < (this.S.site.m as number) * 0.52) this.next(2);
      if (this.step === 2) {
        const o = one ? null : this.q.d.pose(H1!), close = one || (o !== null && far(o.position, p.position) < 9);
        if (close && p.velocity.lengthSq() < 0.3) this.grow(0, dt / 6.5);
        if (this.S.v[0] >= 0.99) this.next(3);
      }
      if (this.step === 3 && this.stands(this.dest, 20)) this.next(4, R.well);
    }
    if (!power && half && this.age > this.alarm) { this.alarm = this.age + 6; this.q.d.sound('crack'); }
    const place = this.nameOf(this.S.site.to as string);
    if (this.step === 2) return { title: 'Jeneratör durdu: yan yana durun!', note: `Pil: ${left} sn • ${one ? 'dur ve yeniden çalıştır' : 'iki araç da dursun'}`, bar: this.v[0], to: babyV || one ? null : this.at, sign: 'Kuvöz' };
    if (this.step >= 4) return { title: 'Bebek hastanede', note: 'Ağladı!', bar: 1 };
    const warn = power ? '' : one ? `⚠️ Motor zorlanıyor, yavaşla! Pil: ${left} sn` : `⚠️ Kablo çıktı, yaklaşın! Pil: ${left} sn`;
    if (babyV) return { title: `Bebek %${Math.round((this.ride?.well ?? 1) * 100)} iyi`, note: warn || (one ? '23 km/sa altında kal, sarsma' : `Jeneratör ${Math.round(gap)} m arkada, sarsma`), bar: power ? this.ride?.well ?? 1 : left / 40, to: this.dest, sign: place };
    if (H1 === me) return { title: 'Jeneratör sende: kuvözden kopma', note: warn || `Aradaki kablo ${Math.round(gap)} / 13 m`, bar: power ? 1 - gap / 16 : left / 40, to: this.dest, sign: place };
    return { title: 'Yolu aç, çukurları haber ver', note: 'Önden git, kuvözle jeneratör arkanda', bar: 1, to: this.dest, sign: place };
  }
  turned(was: number): void { if (this.step === 1 && was === 0) this.q.voice(this.S.n > 1 ? 'how' : 'tek'); if (this.step === 2 && was === 1) this.q.voice('turn'); if (this.step === 3 && was === 2) this.q.voice('back'); }
  dispose(): void { this.cable.dispose(); super.dispose(); }
}

const GUESTS: Array<{ is: string; name: string; look: PersonLook }> = [
  { is: 'gelin', name: '👰 Gelin', look: { coat: 0xf7f4ec, trousers: 0xf0ece2, hair: 0x3a2416, skin: 0xe0b090, hat: 'none', woman: true } },
  { is: 'davulcu', name: '🥁 Davulcu', look: { coat: 0x9a2a22, trousers: 0x23272b, hair: 0x1c1614, skin: 0xc48a66, hat: 'cap', hatColor: 0x23272b, beard: true } },
  { is: 'pasta', name: '🎂 Pasta', look: { coat: 0xf3e7d2, trousers: 0x4a4038, hair: 0x5a3820, skin: 0xd9a583, hat: 'beanie', hatColor: 0xffffff } },
  { is: 'nine', name: '👵 Gelinin ninesi', look: { coat: 0x5a3f6b, trousers: 0x3a3440, hair: 0xd8d5cf, skin: 0xd9a583, hat: 'none', woman: true, height: 1.56 } },
  { is: 'memur', name: '📜 Nikâh memuru', look: { coat: 0x2b3a55, trousers: 0x23272b, hair: 0x8d8a86, skin: 0xcf9874, hat: 'none' } }
];
const GROOM: PersonLook = { coat: 0x23262d, trousers: 0x23262d, hair: 0x2a1d15, skin: 0xd9a583, hat: 'none' };

/** Everybody brings somebody to the wedding, and nobody has the groom */
export class Wedding extends Mission {
  static plan(q: Host, from: Spot, crew: number): Plan | null {
    const K = q.world.spawns.kamp, A = places(q, from, 200, 3600).filter((o) => o.id !== 'kamp').filter((o) => q.jobs.guide.plain(K, q.world.spawns[o.id]).m < 3600).slice(0, Math.min(5, Math.max(1, crew)));
    if (!A.length) return null;
    const spot = scan(q, K, 350, 1700, (_s, p) => { const side = [1, -1].find((k) => { const e = beside(p, k * (p.hw + 1.6)); return clear(q, e, 1.4) && Math.abs(q.world.sampleGround(e.x, e.z).height - p.y) < 0.8; }); if (!side) return null; const e = beside(p, side * (p.hw + 1.6)); return { x: r2(e.x), z: r2(e.z), rx: r2(p.x), rz: r2(p.z) }; });
    return spot ? { x: r2(K.x), z: r2(K.z), site: { g: A.map((o) => o.id), ...spot, x: spot.x, z: spot.z } } : null;
  }
  constructor(q: Host, S: Mission['S']) {
    super(q, S);
    const g = this.list;
    this.S.crew.forEach((m, i) => { if (!m.got) this.wait(i); });
    void g;
  }
  private get list(): string[] { return this.S.site.g as string[]; }
  private get groom(): Spot { return { x: this.site.x, z: this.site.z }; }
  private i(id: string): number { return Math.max(0, this.S.crew.findIndex((m) => m.id === id)); }
  private place(i: number): Spot & { h: number } { const p = this.spawn(this.list[i % this.list.length]), c = beside({ x: p.x, z: p.z, h: p.headingRad }, 5.4, Math.floor(i / this.list.length) * 1.6); return { ...c, h: p.headingRad - Math.PI / 2 }; }
  private wait(i: number): void { const g = GUESTS[i % GUESTS.length], c = this.place(i); this.person(`${g.is}${i}`, c.x, c.z, c.h, g.look); }
  get at(): Spot { return this.spawn('kamp'); }
  stops() { return this.step === 1 ? [{ ...this.groom, text: 'Damat buralarda', now: true }] : []; }
  protected live(dt: number, p: VehiclePhysics, impact: number): Say {
    const m = this.mine!, i = this.i(this.q.me), g = GUESTS[i % GUESTS.length], from = this.place(i), K = this.spawn('kamp');
    this.S.crew.forEach((o, k) => { if (o.got) this.gone(`${GUESTS[k % GUESTS.length].is}${k}`); });
    if (this.reckons && this.step === 0 && this.every('got')) this.next(1);
    if (this.step >= 1 && !this.S.v[5] && !this.people.some((o) => o.is === 'damat')) this.person('damat', this.groom.x, this.groom.z, Math.atan2(this.site.rx - this.site.x, this.site.rz - this.site.z), GROOM);
    if (this.S.v[5]) this.gone('damat');
    if (this.reckons && this.step === 1 && this.S.v[5]) this.next(2);
    if (this.reckons && this.step === 2) this.next(3);
    // Nobody unloads before the groom is found
    if (!m.got) return this.carry(dt, impact, from, 13, g.name, K, 'Dörtyol');
    if (this.ride) this.ride.step(this.step < 3 ? dt : 0, p.velocity, impact);
    if (this.step === 0) { const l = this.S.crew.filter((o) => !o.got && !o.away).length; this.ride ??= new Ride(900); return { title: `${g.name}: araçta`, note: `Dörtyol'a doğru yola çık • ${l} kişi daha alınacak`, bar: this.ride.well, to: K, sign: 'Düğün' }; }
    if (this.step === 1) {
      const d = far(p.position, this.groom), k = this.waits(dt, this.groom, 12, 2);
      if (k >= 1) { this.ask('own'); this.q.d.sound('load'); }
      return { title: '🤵 Damadı bul!', note: d < 12 ? (k > 0.05 ? 'Biniyor, bekle…' : 'Şimdi dur') : 'En yakın olan gitsin, haritada işaretli', bar: k, to: this.groom, sign: 'Damat' };
    }
    return this.carry(dt, impact, from, 13, this.S.own === this.q.me && this.S.v[5] ? `🤵 Damat ve ${g.name}` : g.name, K, 'Dörtyol');
  }
  turned(was: number): void { if (this.step === 1 && was === 0) this.q.voice('turn'); if (this.step === 2 && was === 1 && this.reckons) this.q.voice('found', true); if (this.S.done) this.feast(); }
  /** Table, guests and couple beside the trucks */
  private feast(): void {
    if (this.root.getObjectByName('sofra')) return;
    const K = this.spawn('kamp'), T = { x: K.x, z: K.z, h: K.headingRad }, c = beside(T, 8.5), t = this.put(table(5.6), c.x, c.z, T.h);
    t.name = 'sofra';
    const put = (is: string, look: PersonLook, lat: number, on: number): void => { const e = beside(T, lat, on), b = this.person(is, e.x, e.z, Math.atan2(K.x - e.x, K.z - e.z), look); b.mood = 'talk'; };
    put('g', GUESTS[0].look, 6.2, -0.55); put('d', GROOM, 6.2, 0.55);
    GUESTS.slice(1).forEach((g, i) => put(g.is, g.look, 9.9, -2.1 + i * 1.4));
    if (far(this.truck.position, K) < 90) {
      const at = { x: c.x, z: c.z }, a = T.h - Math.PI / 2, act = (dt: number): boolean => { for (const o of this.people) { o.eye.set(K.x + Math.sin(this.age) * 4, this.ground(K.x, K.z) + 1.5, K.z); o.by.lookAt = o.eye; o.by.mood = 'talk'; o.by.update(dt); } return true; };
      this.q.d.film([{ at, up: 1.1, a: a - 0.55, b: a + 0.5, far: 9.5, high: 2.6, closer: 0.28, who: 'Nermin', text: 'Damat çamurlu, pasta yamuk ama düğün tamam! Çalsın davullar!', voice: 'q-dugun-ok', snow: [0, 0], act }]);
    }
  }
}

/** Full glasses for the road crew, and then the sugar */
export class Tea extends Mission {
  static plan(q: Host, from: Spot): Plan | null {
    const A = places(q, from, 0, 3000), a = A.find((o) => /koy$/.test(o.id)) ?? A[0];
    if (!a) return null;
    const P = q.world.spawns[a.id];
    const e = scan(q, P, 420, 1500, (s, p) => {
      if (bend(q, s, 18) > 0.4) return null;
      const side = [1, -1].find((k) => [0, 3.4].every((on) => { const c = beside(p, k * (p.hw + 1.7), on); return clear(q, c, 1.8) && Math.abs(q.world.sampleGround(c.x, c.z).height - p.y) < 0.8; }));
      return side ? { x: r2(p.x), z: r2(p.z), h: r2(p.h), hw: r2(p.hw), k: side } : null;
    });
    const B = e ? places(q, e, 250, 2600) : [], sugar = B.find((o) => o.id !== a.id) ?? B[0];
    return e && sugar ? { x: r2(P.x), z: r2(P.z), site: { ...e, a: a.id, b: sugar.id } } : null;
  }
  private level = 1;
  private readonly was = new THREE.Vector3();
  private shake = 0;
  constructor(q: Host, S: Mission['S']) {
    super(q, S);
    const T = this.site as unknown as { x: number; z: number; h: number }, { k, hw } = this.site, c = beside(T, k * (hw + 1.6));
    this.put(roadworks(), c.x, c.z, T.h + Math.PI / 2 * k);
    for (const [i, on] of [-2.4, 3.4, 4.8].entries()) { const e = beside(T, k * (hw + 1.8), on); this.person(`isci${i}`, e.x, e.z, T.h - (k * Math.PI) / 2, { coat: 0xe2701c, trousers: 0x3a4048, hair: 0x2a1d15, skin: 0xcf9874, hat: 'cap', hatColor: 0xf0c020, outfit: 'overall', beard: i === 1 }).mood = i ? 'idle' : 'work'; }
    const A = this.spawn(S.site.a as string), t = beside({ x: A.x, z: A.z, h: A.headingRad }, 5.6);
    this.put(table(1.9), t.x, t.z, A.headingRad);
    const n = beside({ x: A.x, z: A.z, h: A.headingRad }, 7);
    this.person('nine', n.x, n.z, A.headingRad - Math.PI / 2, { coat: 0x7a3a52, trousers: 0x3a3440, hair: 0xd8d5cf, skin: 0xd9a583, hat: 'none', woman: true, height: 1.58 });
  }
  private get crew(): Spot { return { x: this.site.x, z: this.site.z }; }
  get at(): Spot { return this.spawn(this.S.site.a as string); }
  stops() { return this.step < 3 ? [{ ...this.crew, text: 'Yol ekibi', now: this.step === 1 }] : []; }
  private get glasses(): string { const n = Math.round(this.level * 5); return '🍵'.repeat(n) + '▫️'.repeat(5 - n); }
  private spill(dt: number, p: VehiclePhysics): void {
    if (dt <= 0) return;
    if (!this.was.lengthSq()) this.was.copy(p.velocity);
    const a = Math.hypot(p.velocity.x - this.was.x, (p.velocity.y - this.was.y) * 0.45, p.velocity.z - this.was.z) / dt;
    this.was.copy(p.velocity);
    this.shake += (a - this.shake) * Math.min(1, dt / 0.16);
    this.level = Math.max(0.1, this.level - Math.max(0, this.shake - 3.1) * 0.011 * dt * 2);
  }
  protected live(dt: number, p: VehiclePhysics): Say {
    const m = this.mine!, A = this.spawn(this.S.site.a as string), B = this.spawn(this.S.site.b as string), d = far(p.position, this.crew), here = this.stands(this.crew, 20);
    if (this.reckons && this.step === 0 && this.every('got')) this.next(1);
    if (this.reckons && this.step === 1 && this.every('role')) this.next(2);
    if (!m.got) {
      const k = this.waits(dt, A, 13, 2);
      if (k >= 1) { this.ask('got'); this.q.d.sound('load'); if (!m.got) this.q.voice('how', true); }
      return { title: 'Tepsini al', note: k > 0.05 ? 'Fadime Nine tepsiyi veriyor…' : `${this.nameOf(this.S.site.a as string)}: Fadime Nine'nin yanında dur`, bar: k, to: A, sign: 'Çay' };
    }
    if (m.role < 0 && this.step < 2) {
      this.spill(dt, p);
      const k = this.waits(dt, this.crew, 20, 1.6);
      if (k >= 1) this.ask('role', { r: [0, 1, 2, 3, 4, 5, 6, 7].find((r) => !this.S.crew.some((o) => o.role === r)) ?? 0 });
      return { title: this.glasses, note: this.shake > 3.1 ? '⚠️ Dökülüyor, yumuşak sür!' : d < 20 ? 'Yavaşça dur' : 'Yol ekibine götür: ani fren ve gaz yok', bar: this.level, to: this.crew, sign: 'Yol ekibi' };
    }
    if (this.step < 2) return { title: `Teslim ${this.glasses}`, note: 'Öbür tepsiler bekleniyor', bar: this.level };
    const sugar = this.S.v[5] > 0;
    if (this.step === 2) {
      if (!sugar) { const k = this.waits(dt, B, 14, 1.6); if (k >= 1) { this.ask('own'); this.q.d.sound('load'); } return { title: '🍬 Şeker nerede?', note: k > 0.05 ? 'Şeker yükleniyor…' : `En yakın olan getirsin: ${this.nameOf(this.S.site.b as string)}`, bar: k, to: B, sign: 'Şeker' }; }
      if (this.reckons) { if (here) this.next(3); return { title: '🍬 Şeker sende', note: 'Çay soğumadan yol ekibine yetiştir', bar: 1, to: this.crew, sign: 'Yol ekibi' }; }
      return { title: '🍬 Şeker yolda', note: `${this.q.d.nameOf(this.S.own ?? '')} getiriyor`, bar: 1 };
    }
    if (!m.gave) this.ask('gave', { q: 0.35 + 0.65 * this.level });
    for (const o of this.people) if (o.is.startsWith('isci')) o.by.mood = 'work';
    return { title: 'Kürekler çalışıyor', note: `Çayın %${Math.round(this.level * 100)} kaldı`, bar: 1 };
  }
  turned(was: number): void { if (this.step === 2 && was === 1) this.q.voice('turn'); }
}
