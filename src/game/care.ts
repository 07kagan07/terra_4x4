import { WHEEL_NAMES } from '../physics/axleStress';
import type { VehiclePhysics } from '../physics/vehiclePhysics';
import type { Career } from './career';
import type { TruckCondition } from './condition';
import { arrowTo, farText } from './jobs';

interface Deps {
  alert: (msg: string, level: 'warn' | 'danger' | 'success', ms: number) => void;
  sound: (kind: 'bang' | 'repair') => void;
  friend: () => { d: number; name: string; id?: string } | null;
  /** Asks the friend beside this truck for fuel */
  ask: (id: string) => void;
  /** Passes litres on to a friend */
  give: (id: string, l: number) => void;
}
const STATION_R = 14, STATION_S = 6, SPARE_S = 9, FRIEND_S = 6;

/** Tells the driver about tyres, fuel and engine, and mends them: spare wheel, a friend beside the truck, or a post on a course. The rest is done by the workshop. */
export class CareWatch {
  /** Who asked for fuel, and until when the offer stands (ms) */
  private asked: { id: string; name: string; until: number; on: boolean; l: number; sum: number } | null = null;
  private askAt = 0;
  private readonly offer = document.createElement('div');
  private readonly el = document.createElement('div');
  private work = 0;
  private uiAt = 0;

  constructor(host: HTMLElement, private readonly c: TruckCondition, private readonly career: Career, private readonly d: Deps) {
    this.el.className = 'axle-chip care-chip hidden';
    this.el.innerHTML = '<b></b><span></span><i></i>';
    this.offer.className = 'axle-chip lift-chip fuel-chip hidden';
    this.offer.innerHTML = '<b></b><button type="button" class="dt-btn"></button>';
    this.offer.lastElementChild!.addEventListener('click', () => { if (this.asked) { this.asked.on = !this.asked.on; if (!this.asked.on) this.asked = null; } (this.offer.lastElementChild as HTMLElement).blur(); });
    host.append(this.el, this.offer);
  }

  /** A friend beside this truck has hardly any fuel left */
  wants(id: string, name: string): void {
    if (this.asked?.id === id) { this.asked.until = performance.now() + 4000; return; }
    if (!this.asked && this.c.level > 0 && this.c.fuel > this.c.tank * 0.2) this.asked = { id, name, until: performance.now() + 4000, on: false, l: 0, sum: 0 };
  }
  /** Fuel out of a friend's tank */
  got(name: string, l: number): void {
    const was = this.c.fuel;
    this.c.fuel = Math.min(this.c.tank, was + l);
    if (was < 1 && this.c.fuel >= 1) this.d.alert(`⛽ ${name} deposundan yakıt veriyor`, 'success', 2500);
  }
  private pour(dt: number, p: VehiclePhysics, friend: { d: number; id?: string } | null): void {
    const A = this.asked, c = this.c;
    if (A && (performance.now() > A.until || p.velocity.lengthSq() > 0.3 || c.fuel < c.tank * 0.15 || !friend || friend.d > 13)) { if (A.sum > 0.5) this.d.alert(`⛽ ${A.name} için ${Math.round(A.sum)} litre verdin`, 'success', 2600); this.asked = null; }
    this.offer.classList.toggle('hidden', !this.asked);
    if (!A || !this.asked) return;
    if (A.on) {
      const l = Math.min(2.2 * dt, c.fuel);
      c.fuel -= l; A.l += l; A.sum += l;
      if (A.l > 0.5) { this.d.give(A.id, Math.round(A.l * 100) / 100); A.l = 0; }
    }
    this.offer.firstElementChild!.textContent = A.on ? `⛽ ${A.name} için ${A.sum.toFixed(0)} L • sende ${Math.round(c.fuel)} L` : `⛽ ${A.name} yakıtsız kaldı`;
    this.offer.lastElementChild!.textContent = A.on ? 'Yeter' : 'Yakıt ver';
  }

  update(dt: number, p: VehiclePhysics, heading: number, stations: Record<string, { x: number; z: number; shop?: true }>, active: boolean): void {
    const c = this.c;
    if (c.event) {
      const e = c.event;
      c.event = null;
      if (e === 'flat') {
        this.d.sound('bang');
        this.d.alert(`💥 ${WHEEL_NAMES[c.eventWheel]} lastik patladı! ${c.spare ? 'Dur, yedek lastiği tak.' : "Yedek yok: arkadaşını çağır ya da Ahmet Bayık Oto'ya git."}`, 'danger', 5000);
      } else if (e === 'dry') this.d.alert(c.can > 0 ? '⛽ Yakıt bitti! Dur: yedek bidon boşaltılır. Arkadaşın yanına gelirse deposundan verir.' : '⛽ Yakıt bitti! Arkadaşın yanına gelsin, deposundan yakıt versin.', 'danger', 6000);
      else this.d.alert(c.engine >= 0.75 ? '🔥 Motor çok hasarlı, araç zor yürür' : '⚠️ Motor hasar aldı, gücü düştü', 'warn', 3600);
    }
    let near: { x: number; z: number; shop?: true } | null = null, best = Infinity;
    for (const s of Object.values(stations)) { const q = Math.hypot(s.x - p.position.x, s.z - p.position.z); if (q < best) { best = q; near = s; } }
    const still = p.velocity.lengthSq() < 0.16, bill = c.bill(), place = near?.shop ? 'Ahmet Bayık Oto' : 'Tamir noktası', atStation = !near?.shop && best < STATION_R && (c.broken || bill > 45);
    this.pour(dt, p, this.d.friend());
    if (!active || c.level <= 0 || (!c.broken && !atStation)) {
      this.work = 0;
      this.el.classList.add('hidden');
      return;
    }
    const friend = this.d.friend(), ill = c.flats !== 0 || c.engine > 0.25, dry = c.fuel < c.tank * 0.12, mate = friend && friend.d < 8 && ill ? friend : null;
    if (dry && still && friend?.id && friend.d < 12 && performance.now() > this.askAt) { this.askAt = performance.now() + 1500; this.d.ask(friend.id); }
    let need = 0, doing = '';
    if (still && atStation) { need = STATION_S; doing = `Bakım yapılıyor • ${Math.min(bill, this.career.money).toLocaleString('tr')} ₺`; }
    else if (still && mate) { need = FRIEND_S; doing = `${mate.name} yardım ediyor…`; }
    else if (still && c.flats && c.spare) { need = SPARE_S; doing = 'Yedek lastik takılıyor…'; }
    else if (still && c.fuel <= 0 && c.can > 0) { need = SPARE_S; doing = `Yedek bidon boşaltılıyor (${c.can} L)…`; }
    this.work = need ? this.work + dt : 0;
    if (need && this.work >= need) {
      this.work = 0;
      this.d.sound('repair');
      if (atStation) {
        const paid = this.career.pay(bill);
        c.repair();
        this.d.alert(`🔧 Bakım tamam, depo dolu${paid ? ` (−${paid.toLocaleString('tr')} ₺)` : ''}`, 'success', 2800);
      } else if (mate) {
        c.flats = 0;
        c.tyre.fill(0);
        c.engine = Math.min(c.engine, 0.2);
        this.d.alert(`🤝 ${mate.name} sayesinde yola devam!`, 'success', 3200);
      } else if (!(c.flats && c.spare)) {
        c.pourCan();
        this.d.alert('⛽ Bidon boşaldı. Arkadaşından yakıt iste ya da en yakın tamirciye git.', 'success', 4000);
      } else {
        c.changeWheel();
        this.d.alert("🛞 Yedek lastik takıldı. Yenisi Ahmet Bayık Oto'da.", 'success', 3200);
      }
      return;
    }
    this.uiAt += dt;
    if (this.uiAt < 0.15) return;
    this.uiAt = 0;
    this.el.classList.remove('hidden');
    const [title, note, bar] = this.el.children as unknown as [HTMLElement, HTMLElement, HTMLElement], list: string[] = [];
    if (c.flats) list.push(`🛞 Lastik patlak: ${WHEEL_NAMES.filter((_, i) => c.flats & (1 << i)).join(', ')}`);
    if (c.fuel < c.tank * 0.12) list.push(c.fuel <= 0 ? '⛽ Yakıt bitti' : `⛽ Yakıt az: ${Math.round(c.fuel)} L`);
    if (c.engine > 0.25) list.push(`🔥 Motor %${Math.round((1 - c.engine) * 100)}`);
    title.textContent = list.join(' • ') || `🔧 ${place}`;
    note.textContent = doing || (dry && friend && friend.d < 12 && still && !ill ? `${friend.name} yakıt verebilir, bekle…` : '') || (atStation ? `Dur ve bekle: bakım ${bill.toLocaleString('tr')} ₺` : c.flats && c.spare ? 'Dur ve bekle: yedek takılır' : near ? `${place} ${arrowTo(near, p.position.x, p.position.z, heading)} ${farText(best)}` : '');
    bar.style.width = need ? `${(this.work / need) * 100}%` : '0';
    this.el.classList.toggle('broken', c.flats !== 0 || c.fuel <= 0 || c.engine > 0.75);
  }
}
