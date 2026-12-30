import type { VehiclePhysics } from '../physics/vehiclePhysics';
import { VEHICLE_SPECS, type VehicleId } from '../vehicles/specs';
import { Ride } from './emergency';
import { far, Mission, places, r2, type Host, type Say, type Spot } from './questCore';
import type { Plan } from './questRopes';
import type { UpgradeId } from './upgrades';

export interface Loan { vehicle: VehicleId; color: string; own: ReadonlySet<UpgradeId>; look?: string; at?: { x: number; z: number; h: number } }

/** Every truck has a whim that only its owner knows: what makes it run again */
export const WHIMS = ['kornaya üç kez bas', 'farları iki kez yakıp söndür', 'dur, biraz geri git', 'el frenini iki kez çek'];

/** The valet has mixed up the keys: everybody drives the truck of a friend, and nobody knows its whims */
export class Keys extends Mission {
  static plan(q: Host, from: Spot): Plan | null {
    const w = q.world.spawns, A = places(q, from, 0, 2200)[0];
    if (!A) return null;
    const far2 = places(q, w[A.id], 900, 2600), to = far2.find((o) => o.id === 'k_vaha') ?? far2[Math.floor(Math.random() * Math.min(3, far2.length))];
    return to ? { x: r2(w[A.id].x), z: r2(w[A.id].z), site: { a: A.id, to: to.id, m: Math.round(to.m) } } : null;
  }
  /** Where every truck stood, and which it is, looked at until the keys are handed out */
  private readonly park = new Map<string, Loan>();
  /** Whose truck this is, and who drives the own one; null = Rıza Kaptan's spare truck */
  private owner: string | null = null;
  private driver: string | null = null;
  private lent = false;
  private sulks = false;
  private again = false;
  private count = 0;
  private lastAt = 0;
  private back = 0;
  private hand = false;
  private hintAt = 0;
  private get from(): Spot { return this.spawn(this.S.site.a as string); }
  private get dest(): Spot { return this.spawn(this.S.site.to as string); }
  get at(): Spot { return this.from; }
  get scene() { return this.step === 0 ? { key: 'how', up: 1.2, far: 14, high: 4 } : null; }
  private whim(id: string | null): number { const l = this.S.crew.findIndex((m) => m.id === id); return (this.S.seed + Math.max(0, l)) % WHIMS.length; }
  private name(id: string | null): string { return id ? this.q.d.nameOf(id) : 'Rıza Kaptan'; }

  private look(): void { for (const m of this.S.crew) { const t = this.q.d.truckOf(m.id), p = this.q.d.pose(m.id); if (!t || !p) continue; const f = this.t3.set(0, 0, 1).applyQuaternion(p.quaternion); this.park.set(m.id, { ...t, at: { x: p.position.x, z: p.position.z, h: Math.atan2(f.x, f.z) } }); } }
  private swap(): void {
    const m = this.mine;
    if (!m || m.role < 0 || this.lent) return;
    const row = this.S.crew.filter((o) => o.role >= 0 && !o.away).sort((a, b) => a.role - b.role), i = row.findIndex((o) => o.id === m.id), next = row[(i + 1) % row.length];
    this.owner = row.length > 1 ? next.id : null;
    this.driver = row.length > 1 ? row[(i + row.length - 1) % row.length].id : null;
    const own = this.q.d.truckOf(m.id), spare = (Object.keys(VEHICLE_SPECS) as VehicleId[]).filter((v) => v !== own?.vehicle), loan = this.owner ? this.park.get(this.owner) : { vehicle: spare[this.S.seed % spare.length], color: '#8d8a78', own: new Set<UpgradeId>() };
    if (!loan) return;
    this.lent = true;
    this.q.d.unhook();
    this.q.d.lend(loan);
    this.q.d.sound('load');
    this.q.d.alert(`🔑 ${this.owner ? `${this.name(this.owner)} adlı arkadaşının kamyonundasın` : 'Rıza Kaptan\'ın yedek kamyonundasın'}. Aşıyı ${this.nameOf(this.S.site.to as string)} noktasına götür`, 'success', 6500);
  }

  /** Horn, lamps and handbrake are heard by the truck too */
  heardSwitch(k: 'horn' | 'lights'): void { if (this.sulks && this.whim(this.owner) === (k === 'horn' ? 0 : 1)) this.tick(k === 'horn' ? 3 : 4); }
  private tick(need: number): void {
    const now = performance.now();
    this.count = now - this.lastAt < 4000 ? this.count + 1 : 1;
    this.lastAt = now;
    if (this.count >= need) this.happy();
  }
  private happy(): void {
    this.sulks = false;
    this.count = this.back = 0;
    this.q.d.sound('good');
    this.q.d.alert('🔑 Kamyon barıştı! Şimdi huyunu sen de biliyorsun', 'success', 3500);
    if (!this.mine?.got) this.q.send('got');
  }

  protected live(dt: number, p: VehiclePhysics, impact: number): Say {
    const m = this.mine!, to = this.nameOf(this.S.site.to as string);
    if (this.step === 0) {
      this.look();
      const d = far(p.position, this.from), k = m.role < 0 ? this.waits(dt, this.from, 24, 2) : 1, here = this.S.crew.filter((o) => o.role >= 0).length;
      if (m.role < 0 && k >= 1) this.ask('role', { r: [0, 1, 2, 3, 4, 5, 6, 7].find((r) => !this.S.crew.some((o) => o.role === r)) ?? 0 });
      if (this.reckons && this.every('role')) this.next(1);
      return m.role < 0 ? { title: '🔑 Anahtarları almaya git', note: d < 24 ? (k > 0.05 ? 'Vale geliyor, bekle…' : 'Şimdi dur') : `${this.nameOf(this.S.site.a as string)} noktasında toplanıyoruz`, bar: k, to: this.from, sign: 'Vale' } : { title: `🔑 Vale anahtarları dağıtacak ${here}/${this.S.n}`, note: 'Öbür araçlar bekleniyor', bar: here / Math.max(1, this.S.n) };
    }
    const R = (this.ride ??= new Ride((this.S.site.m as number) / 3.4 + 200)), rest = this.q.jobs.guide.distance(p.position, this.dest), all = this.S.site.m as number;
    if (!m.gave) R.step(dt, p.velocity, impact);
    if (this.reckons && this.step === 1 && rest < all * 0.62) this.next(2);
    if (this.reckons && this.step === 2 && this.every('got')) this.next(3);
    // Whoever came too late for the keys drives along in the own truck
    if (this.step >= 2 && !m.got && !this.lent) this.ask('got');
    if (this.step === 3 && this.lent && !this.again && !this.sulks && rest < all * 0.26 && rest > 90) { this.again = this.sulks = true; }
    if (this.sulks) {
      p.powerScale *= 0.14;
      const w = this.whim(this.owner);
      if (w === 2) { this.back = p.forwardSpeedMs < -0.25 ? this.back + dt : this.back; if (this.back > 1.4) this.happy(); }
      if (w === 3) { const h = this.q.d.hand(); if (h && !this.hand) this.tick(2); this.hand = h; }
      const alone = !this.owner || !this.there.some((o) => o.id === this.owner);
      if (alone && this.age > this.hintAt) { this.hintAt = this.age + 40; this.q.voice(`huy${w}`); }
      const mine = this.driver && this.step === 2 && !this.S.crew.find((o) => o.id === this.driver)?.got ? `Senin kamyonun da küstü! ${this.name(this.driver)} için: "${WHIMS[this.whim(this.q.me)]}"` : '';
      return { title: this.again ? '🔑 Kamyon yine küstü! Huyunu hatırla' : alone ? '🔑 Kamyon küstü!' : `🔑 Kamyon küstü! Huyunu ${this.name(this.owner)} bilir, sor`, note: mine || (alone ? `Rıza Kaptan: "${WHIMS[w]}"` : 'Telsizden sor (Z)'), bar: this.count / 4 };
    }
    // The owner sees what the friend has to do
    const lost = this.driver && this.step === 2 ? this.S.crew.find((o) => o.id === this.driver && !o.got && !o.away) : null;
    if (lost) return { title: `🔑 Kamyonun ${this.name(this.driver)} ile küstü`, note: `Ona söyle: "${WHIMS[this.whim(this.q.me)]}"`, bar: 1, to: this.dest, sign: to };
    if (this.step < 3) return { title: this.owner ? `🔑 ${this.name(this.owner)}: kamyonu sende` : '🔑 Rıza Kaptan\'ın kamyonu', note: R.shaken > 0.45 ? '⚠️ Çizdirme, yavaşla!' : `Aşıyı götür: ${to}`, bar: R.well, to: this.dest, sign: to };
    return this.carry(dt, 0, this.from, 0, '💉 Aşı', this.dest, to);
  }
  turned(was: number): void {
    if (this.step === 1 && was === 0) this.swap();
    if (this.step === 2 && was === 1 && this.lent) { this.sulks = true; this.hintAt = this.age + 9; this.q.voice('turn'); this.q.d.sound('crack'); }
  }
  dispose(): void { if (this.lent) { this.lent = false; this.q.d.unhook(); this.q.d.lend(null); } super.dispose(); }
}
