import { SELL_BACK, TRAILER, tuned, tyreGrip, UPGRADES, type UpgradeId, type UpgradeSet } from '../game/upgrades';
import { VEHICLE_SPECS, type VehicleId } from '../vehicles/specs';

export interface Damage { icon: string; text: string; cost: number }
export interface ShopView { vehicle: VehicleId; money: number; own: UpgradeSet; trailer: boolean; damage: Damage[]; pick: string | null }
interface Deps {
  pick: (id: string | null) => void;
  act: () => void;
  leave: () => void;
  drag: (dx: number, dy: number) => void;
}

const lira = (n: number): string => `${Math.round(n).toLocaleString('tr')} ₺`;
/** What parts change, as bars: name, value, full bar, text of the value */
const STATS: Array<[string, (v: VehicleId, s: UpgradeSet) => number, number, (n: number) => string]> = [
  ['Motor torku', (v, s) => Math.max(...tuned(VEHICLE_SPECS[v], s).torqueCurve.map((p) => p.torqueNm)), 720, (n) => `${Math.round(n)} Nm`],
  ['Çamurda tutunma', (_, s) => tyreGrip(s, 'mud') * 100, 130, (n) => `%${Math.round(n)}`],
  ['Yerden yükseklik', (v, s) => tuned(VEHICLE_SPECS[v], s).groundClearance * 100, 38, (n) => `${Math.round(n)} cm`],
  ['Su geçişi', (v, s) => tuned(VEHICLE_SPECS[v], s).wadingDepth * 100, 125, (n) => `${Math.round(n)} cm`],
  ['Vinç gücü', (v, s) => tuned(VEHICLE_SPECS[v], s).winchStallN / 9810, 7.5, (n) => `${n.toFixed(1).replace('.', ',')} ton`],
  ['Aks dayanımı', (v, s) => tuned(VEHICLE_SPECS[v], s).rearShaftNm, 8200, (n) => `${Math.round(n / 10) * 10} Nm`],
  ['Arka yay sertliği', (v, s) => tuned(VEHICLE_SPECS[v], s).rearSpringStiffness / 1000, 90, (n) => `${Math.round(n)} N/mm`],
  ['Yakıt deposu', (_, s) => (s.has('tank') ? 105 : 70), 120, (n) => `${Math.round(n)} L`],
  ['Karter dayanımı', (_, s) => (s.has('skid') ? 100 : 50), 110, (n) => `%${Math.round(n)}`],
  ['Far menzili', (_, s) => (s.has('lamps') ? 190 : 95), 210, (n) => `${Math.round(n)} m`]
];

/** The counter of the workshop: a list, the part in question, what it changes, and one button that pays */
export class ShopMenu {
  private readonly root = document.createElement('div');
  private readonly card: HTMLElement;
  private readonly money: HTMLElement;
  private readonly list: HTMLElement;
  private readonly info: HTMLElement;
  private open = false;
  private box = { width: 0, height: 0 };
  private view: ShopView | null = null;

  constructor(private readonly d: Deps) {
    this.root.className = 'shop-menu hidden';
    this.root.innerHTML = `<section class="shop-card" role="dialog" aria-label="Ahmet Bayık Oto">
      <header><b>AHMET BAYIK <i>OTO</i></b><strong></strong><button type="button" class="dt-btn" data-leave>Dükkândan çık</button></header>
      <div class="shop-list"></div><div class="shop-info"></div></section>`;
    this.card = this.root.querySelector('.shop-card')!;
    this.money = this.root.querySelector('strong')!;
    this.list = this.root.querySelector('.shop-list')!;
    this.info = this.root.querySelector('.shop-info')!;
    document.getElementById('app')!.append(this.root);
    this.root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b || b.disabled) return;
      b.blur();
      if (b.hasAttribute('data-leave')) this.d.leave();
      else if (b.hasAttribute('data-act')) this.d.act();
      else if (b.hasAttribute('data-none')) this.d.pick(null);
      else if (b.dataset.id) this.d.pick(b.dataset.id === this.view?.pick ? null : b.dataset.id);
    });
    let last: { id: number; x: number; y: number } | null = null;
    this.root.addEventListener('pointerdown', (e) => {
      if (this.card.contains(e.target as Node)) return;
      last = { id: e.pointerId, x: e.clientX, y: e.clientY };
      this.root.setPointerCapture(e.pointerId);
    });
    this.root.addEventListener('pointermove', (e) => {
      if (last?.id !== e.pointerId) return;
      this.d.drag(e.clientX - last.x, e.clientY - last.y);
      last.x = e.clientX;
      last.y = e.clientY;
    });
    for (const k of ['pointerup', 'pointercancel'] as const) this.root.addEventListener(k, (e) => { if (last?.id === e.pointerId) last = null; });
    window.addEventListener('keydown', (e) => {
      if (!this.open) return;
      const all = [...this.list.querySelectorAll<HTMLButtonElement>('button')], at = all.findIndex((b) => b.dataset.id === this.view?.pick);
      const cols = getComputedStyle(this.list).gridTemplateColumns.split(' ').length;
      const step = ({ ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols } as Record<string, number>)[e.code];
      if (step) { const to = at < 0 ? 0 : Math.min(all.length - 1, Math.max(0, at + step)); if (to !== at) this.d.pick(all[to].dataset.id!); }
      else if (e.code === 'Enter' && !e.repeat) { if (!this.info.querySelector<HTMLButtonElement>('[data-act]')?.disabled) this.d.act(); }
      else if (e.code === 'Escape') { if (this.view?.pick) this.d.pick(null); else this.d.leave(); }
      else return;
      e.preventDefault();
    });
    new ResizeObserver(() => { this.box = { width: this.card.offsetWidth, height: this.card.offsetHeight }; }).observe(this.card);
  }

  toggle(on: boolean): void {
    this.open = on;
    this.root.classList.toggle('hidden', !on);
    this.box = { width: this.card.offsetWidth, height: this.card.offsetHeight };
  }

  /** Part of the window under the menu */
  rect(): { width: number; height: number } { return this.box; }

  busy(): void {
    for (const b of this.root.querySelectorAll('button')) b.disabled = true;
    const b = this.info.querySelector<HTMLElement>('[data-act]');
    if (b) { b.classList.add('running'); b.textContent = 'Tamir ediliyor…'; }
  }

  progress(part: number): void { this.info.querySelector<HTMLElement>('[data-act]')?.style.setProperty('--part', `${Math.round(part * 100)}%`); }

  fill(v: ShopView): void {
    this.view = v;
    const { own, pick, money } = v, bill = v.damage.reduce((s, q) => s + q.cost, 0);
    this.root.querySelector<HTMLButtonElement>('[data-leave]')!.disabled = false;
    this.money.textContent = lira(money);
    const row = (id: string, icon: string, name: string, side: string, cls: string): string => `<button type="button" data-id="${id}" class="${cls}${pick === id ? ' sel' : ''}"><span>${icon}</span><b>${name}</b><em>${side}</em></button>`;
    this.list.innerHTML = row('repair', '🔧', 'Tamir ve bakım', v.damage.length ? (bill ? lira(bill) : 'Ücretsiz') : 'Sağlam', v.damage.length ? 'mend' : 'own') +
      UPGRADES.map((u) => row(u.id, u.icon, u.name, own.has(u.id) ? 'Takılı' : lira(u.price), own.has(u.id) ? 'own' : u.price > money ? 'dear' : '')).join('') +
      row('trailer', TRAILER.icon, TRAILER.name, v.trailer ? 'Senin' : lira(TRAILER.price), v.trailer ? 'own' : TRAILER.price > money ? 'dear' : '');
    if (!pick) {
      this.info.innerHTML = `<p class="hint">${VEHICLE_SPECS[v.vehicle].displayName}. Bir parça seç: araca takılmış hâlini gör, beğenirsen satın al. Aracı döndürmek için sürükle.</p>`;
      return;
    }
    const button = (label: string, can: boolean): string => `<div class="shop-act"><button type="button" class="dt-btn" data-none>Vazgeç</button><button type="button" class="go" data-act${can ? '' : ' disabled'}>${label}</button></div>`;
    if (pick === 'repair') {
      this.info.innerHTML = v.damage.length
        ? `<h3>Tamir ve bakım</h3><ul>${v.damage.map((q) => `<li><span>${q.icon} ${q.text}</span><b>${q.cost ? lira(q.cost) : 'ücretsiz'}</b></li>`).join('')}</ul>${bill > money ? `<p>Paran yetmiyor ama Ahmet Usta seni yolda bırakmaz: elindeki kadarını alır.</p>` : ''}${button(`Tamir ettir • ${lira(Math.min(bill, money))}`, true)}`
        : `<h3>Tamir ve bakım</h3><p>Araç sapasağlam, depo dolu. Yapılacak bir şey yok.</p>${button('Tamir ettir', false)}`;
      return;
    }
    const u = pick === 'trailer' ? { ...TRAILER, id: 'trailer' } : UPGRADES.find((o) => o.id === pick)!, has = pick === 'trailer' ? v.trailer : own.has(pick as UpgradeId);
    let bars = '';
    if (pick !== 'trailer') {
      const other = new Set(own);
      if (has) other.delete(pick as UpgradeId); else other.add(pick as UpgradeId);
      const [from, to] = has ? [other, own] : [own, other];
      bars = STATS.map(([name, f, full, text]) => {
        const a = f(v.vehicle, from), b = f(v.vehicle, to), w = (n: number): number => Math.min(100, Math.round((n / full) * 100));
        return Math.abs(a - b) < 1e-6 ? '' : `<div class="bar"><span>${name}</span><i style="--a:${w(Math.min(a, b))}%;--b:${w(Math.max(a, b))}%" class="${b < a ? 'less' : ''}"></i><b>${text(a)} → ${text(b)}</b></div>`;
      }).join('');
    }
    this.info.innerHTML = `<h3>${u.name}${has ? ' <small>takılı</small>' : ''}</h3><p>${u.text}</p>${bars}${has
      ? button(`Sök ve sat • +${lira(u.price * SELL_BACK)}`, true)
      : button(money >= u.price ? `Satın al • ${lira(u.price)}` : `${lira(u.price - money)} eksik`, money >= u.price)}`;
  }
}
