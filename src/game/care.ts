import { WHEEL_NAMES } from '../physics/axleStress';
import type { VehiclePhysics } from '../physics/vehiclePhysics';
import type { Career } from './career';
import type { TruckCondition } from './condition';
import { arrowTo, farText } from './jobs';

interface Deps {
  alert: (msg: string, level: 'warn' | 'danger' | 'success', ms: number) => void;
  sound: (kind: 'bang' | 'repair') => void;
  friend: () => { d: number; name: string } | null;
}
const STATION_R = 14, STATION_S = 6, SPARE_S = 9, FRIEND_S = 6;

/** Tells the driver about tyres, fuel and engine, and mends them: spare wheel, a friend beside the truck, or a post on a course. The rest is done by the workshop. */
export class CareWatch {
  private readonly el = document.createElement('div');
  private work = 0;
  private uiAt = 0;

  constructor(host: HTMLElement, private readonly c: TruckCondition, private readonly career: Career, private readonly d: Deps) {
    this.el.className = 'axle-chip care-chip hidden';
    this.el.innerHTML = '<b></b><span></span><i></i>';
    host.appendChild(this.el);
  }

  update(dt: number, p: VehiclePhysics, heading: number, stations: Record<string, { x: number; z: number; shop?: true }>, active: boolean): void {
    const c = this.c;
    if (c.event) {
      const e = c.event;
      c.event = null;
      if (e === 'flat') {
        this.d.sound('bang');
        this.d.alert(`💥 ${WHEEL_NAMES[c.eventWheel]} lastik patladı! ${c.spare ? 'Dur, yedek lastiği tak.' : "Yedek yok: arkadaşını çağır ya da Ahmet Bayık Oto'ya git."}`, 'danger', 5000);
      } else if (e === 'dry') this.d.alert('⛽ Yakıt bitti! Bir arkadaşın yanına gelirse yakıt verir.', 'danger', 6000);
      else this.d.alert(c.engine >= 0.75 ? '🔥 Motor çok hasarlı, araç zor yürür' : '⚠️ Motor hasar aldı, gücü düştü', 'warn', 3600);
    }
    let near: { x: number; z: number; shop?: true } | null = null, best = Infinity;
    for (const s of Object.values(stations)) { const q = Math.hypot(s.x - p.position.x, s.z - p.position.z); if (q < best) { best = q; near = s; } }
    const still = p.velocity.lengthSq() < 0.16, bill = c.bill(), place = near?.shop ? 'Ahmet Bayık Oto' : 'Tamir noktası', atStation = !near?.shop && best < STATION_R && (c.broken || bill > 45);
    if (!active || c.level <= 0 || (!c.broken && !atStation)) {
      this.work = 0;
      this.el.classList.add('hidden');
      return;
    }
    const friend = this.d.friend(), mate = friend && friend.d < 8 && c.broken ? friend : null;
    let need = 0, doing = '';
    if (still && atStation) { need = STATION_S; doing = `Bakım yapılıyor • ${Math.min(bill, this.career.money).toLocaleString('tr')} ₺`; }
    else if (still && mate) { need = FRIEND_S; doing = `${mate.name} yardım ediyor…`; }
    else if (still && c.flats && c.spare) { need = SPARE_S; doing = 'Yedek lastik takılıyor…'; }
    this.work = need ? this.work + dt : 0;
    if (need && this.work >= need) {
      this.work = 0;
      this.d.sound('repair');
      if (atStation) {
        const paid = this.career.pay(bill);
        c.repair();
        this.d.alert(`🔧 Bakım tamam, depo dolu${paid ? ` (−${paid.toLocaleString('tr')} ₺)` : ''}`, 'success', 2800);
      } else if (mate) {
        c.fuel = Math.min(c.tank, Math.max(c.fuel, c.tank * 0.35));
        c.flats = 0;
        c.tyre.fill(0);
        c.engine = Math.min(c.engine, 0.2);
        this.d.alert(`🤝 ${mate.name} sayesinde yola devam!`, 'success', 3200);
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
    note.textContent = doing || (atStation ? `Dur ve bekle: bakım ${bill.toLocaleString('tr')} ₺` : c.flats && c.spare ? 'Dur ve bekle: yedek takılır' : near ? `${place} ${arrowTo(near, p.position.x, p.position.z, heading)} ${farText(best)}` : '');
    bar.style.width = need ? `${(this.work / need) * 100}%` : '0';
    this.el.classList.toggle('broken', c.flats !== 0 || c.fuel <= 0 || c.engine > 0.75);
  }
}
