import type { AxleStress } from '../physics/axleStress';
import { axleList, WHEEL_NAMES } from '../physics/axleStress';

interface Station { x: number; z: number; shop?: true }
interface Deps {
  alert: (msg: string, level: 'warn' | 'danger' | 'success', ms: number) => void;
  sound: (kind: 'creak' | 'snap' | 'repair', distanceM: number) => void;
}

/** Metres from a spawn point that count as standing at the repair station, and how long the repair takes. */
const STATION_R = 14;
const REPAIR_S = 6;
const WORN = 0.6;
const ARROWS = ['↑', '↖', '←', '↙', '↓', '↘', '→', '↗'];

const capital = (s: string): string => s.charAt(0).toLocaleUpperCase('tr') + s.slice(1);

/** Tells the driver what the half shafts are going through and mends them at the posts of a course; elsewhere the workshop does. */
export class AxleWatch {
  private readonly el = document.createElement('div');
  private readonly title = document.createElement('b');
  private readonly note = document.createElement('span');
  private readonly bar = document.createElement('i');
  private heard = new Float64Array(4);
  private mending = 0;
  private since = 1;

  constructor(host: HTMLElement, private readonly d: Deps) {
    this.el.id = 'axle-chip';
    this.el.className = 'axle-chip hidden';
    this.el.setAttribute('role', 'status');
    this.el.append(this.title, this.note, this.bar);
    host.appendChild(this.el);
  }

  private advice(broken: number, i: number, lock: boolean): string {
    const front = (broken & 3) !== 0, rear = (broken & 12) === 12 || ((broken & 12) !== 0 && !lock);
    if (front && (broken & 12) === 12) return 'Araç yürümez: vinç kullan veya arkadaşın çeksin';
    if (front && rear) return 'Çekiş kalmadı: arka kilidi tak, vinç kullan veya arkadaşın çeksin';
    if (i < 2) return 'Ön tekerler artık çekmiyor';
    return lock ? 'Arkada yalnız öteki teker çekiyor' : 'Arka çekiş yok: 4H seç veya arka kilidi tak';
  }

  update(dt: number, a: AxleStress, truck: { x: number; z: number; heading: number; speed: number; rearLock: boolean }, stations: Record<string, Station>, active: boolean): void {
    let worst = 0;
    for (let i = 0; i < 4; i++) {
      const w = a.wear[i];
      if (w < this.heard[i]) this.heard[i] = w;
      if (!(a.broken & (1 << i))) {
        if (w > a.wear[worst] || a.broken & (1 << worst)) worst = i;
        if (w - this.heard[i] > 0.1) {
          this.d.sound('creak', 0);
          if (this.heard[i] < WORN && w >= WORN) this.d.alert(`⚠️ ${capital(WHEEL_NAMES[i])} aks zorlanıyor: gazı azalt, direksiyonu topla`, 'warn', 3200);
          this.heard[i] = w;
        }
      }
    }
    if (a.justBroke >= 0) {
      const i = a.justBroke;
      a.justBroke = -1;
      this.heard[i] = 1;
      this.mending = 0;
      this.d.sound('snap', 0);
      this.d.alert(
        `💥 ${capital(WHEEL_NAMES[i])} aks kırıldı! ` +
          this.advice(a.broken, i, truck.rearLock),
        'danger', 5500
      );
    }
    const show = active && (a.broken !== 0 || a.wear[worst] >= WORN);
    if (!show) {
      this.mending = 0;
      this.since = 1;
      this.el.classList.add('hidden');
      return;
    }
    let near: Station | null = null, best = Infinity;
    for (const s of Object.values(stations)) {
      const q = Math.hypot(s.x - truck.x, s.z - truck.z);
      if (q < best) { best = q; near = s; }
    }
    const here = best < STATION_R && !near?.shop, still = Math.abs(truck.speed) < 0.4;
    this.mending = here && still ? this.mending + dt : 0;
    if (this.mending >= REPAIR_S) {
      a.repair();
      this.mending = 0;
      this.d.sound('repair', 0);
      this.d.alert('🔧 Akslar yenilendi, yola devam!', 'success', 2600);
      return;
    }
    this.bar.style.width = `${(this.mending / REPAIR_S) * 100}%`;
    this.since += dt;
    if (this.since < 0.2) return;
    this.since = 0;
    this.el.classList.remove('hidden');
    this.el.classList.toggle('broken', a.broken !== 0);
    this.title.textContent = a.broken ? `Aks kırık: ${axleList(a.broken)}` : `Aks yorgun: ${WHEEL_NAMES[worst]} %${Math.min(99, Math.round(a.wear[worst] * 100))}`;
    if (here) this.note.textContent = still ? 'Tamir ediliyor…' : 'Tamir noktası: dur ve bekle';
    else if (near) {
      const rel = Math.atan2(near.x - truck.x, near.z - truck.z) - truck.heading;
      const far = best < 1000 ? `${Math.round(best / 10) * 10} m` : `${(best / 1000).toFixed(1)} km`;
      this.note.textContent = `${near.shop ? 'Ahmet Bayık Oto' : 'Tamir noktası'} ${ARROWS[((Math.round(rel / (Math.PI / 4)) % 8) + 8) % 8]} ${far}`;
    }
  }
}
