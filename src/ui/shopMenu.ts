import { styleAt, STYLES, styleSlot } from '../game/style';
import { blocked, blowOf, inSlot, lampReach, partName, priceOf, SELL_BACK, SLOTS, swapCost, tankOf, tuned, tyreGrip, UPGRADES, withPart, type UpgradeId, type UpgradeSet } from '../game/upgrades';
import { steady, trailerKind, TRAILERS, type TrailerId, type TrailerKind } from '../game/vans';
import { VEHICLE_SPECS, type VehicleId } from '../vehicles/specs';

export interface Damage { icon: string; text: string; cost: number }
export interface ShopView { vehicle: VehicleId; money: number; own: UpgradeSet; vans: ReadonlySet<TrailerId>; hitched: TrailerId | null; /** the one in the hall */ van: TrailerId; loaded: boolean; damage: Damage[]; pick: string | null; look: UpgradeId | null; /** how it looks, what of that kind is owned, and which choice is looked at */ style: string; wardrobe: ReadonlySet<string>; mode: number }
interface Deps {
  pick: (id: string | null) => void;
  look: (part: string | null) => void;
  sell: () => void;
  act: () => void;
  leave: () => void;
  drag: (dx: number, dy: number) => void;
}

const lira = (n: number): string => `${Math.round(n).toLocaleString('tr')} ₺`;
/** What parts change, as bars: name, value, full bar, text of the value */
const STATS: Array<[string, (v: VehicleId, s: UpgradeSet) => number, number, (n: number) => string]> = [
  ['Motor torku', (v, s) => Math.max(...tuned(VEHICLE_SPECS[v], s).torqueCurve.map((p) => p.torqueNm)), 800, (n) => `${Math.round(n)} Nm`],
  ['Çamurda tutunma', (_, s) => tyreGrip(s, 'mud') * 100, 130, (n) => `%${Math.round(n)}`],
  ['Yerden yükseklik', (v, s) => tuned(VEHICLE_SPECS[v], s).groundClearance * 100, 40, (n) => `${Math.round(n)} cm`],
  ['Lastik çapı', (v, s) => tuned(VEHICLE_SPECS[v], s).tireRadius * 200, 100, (n) => `${Math.round(n)} cm`],
  ['Su geçişi', (v, s) => tuned(VEHICLE_SPECS[v], s).wadingDepth * 100, 150, (n) => `${Math.round(n)} cm`],
  ['Vinç gücü', (v, s) => tuned(VEHICLE_SPECS[v], s).winchStallN / 9810, 9.5, (n) => `${n.toFixed(1).replace('.', ',')} ton`],
  ['Aks dayanımı', (v, s) => tuned(VEHICLE_SPECS[v], s).rearShaftNm, 10500, (n) => `${Math.round(n / 10) * 10} Nm`],
  ['Arka yay sertliği', (v, s) => tuned(VEHICLE_SPECS[v], s).rearSpringStiffness / 1000, 60, (n) => `${Math.round(n)} N/mm`],
  ['Yakıt deposu', (_, s) => 70 * tankOf(s), 150, (n) => `${Math.round(n)} L`],
  ['Karter dayanımı', (_, s) => 100 - blowOf(s) * 50, 100, (n) => `%${Math.round(n)}`],
  ['Far menzili', (_, s) => lampReach(s), 290, (n) => `${Math.round(n)} m`]
];

/** The same for trailers */
const HAULS: Array<[string, (t: TrailerKind) => number, number, (n: number) => string]> = [
  ['Taşıma', (t) => t.kg, 3200, (n) => `${n.toLocaleString('tr')} kg`],
  ['Çamurda gidiş', (t) => 60 / t.soft, 120, (n) => (n > 90 ? 'Çok iyi' : n > 56 ? 'Orta' : 'Zor')],
  ['Devrilmezlik', (t) => 60 * steady(t), 90, (n) => (n > 70 ? 'Çok iyi' : n > 65 ? 'İyi' : 'Orta')],
  ['Kendi freni', (t) => (t.brakes ? 1 : 0), 1, (n) => (n ? 'Var' : 'Yok')]
];

/** Names that would not fit beside the name of the place */
const SHORT: Partial<Record<UpgradeId, string>> = { lift: '+5 cm', lift2: '+9 cm', shafts: 'Güçlü', shafts2: 'Yarış', skid: 'Takılı', skid2: 'Tam koruma', big: '+%7', big2: 'Dev +%13', lamps: 'Beş lamba', lamps2: 'LED bar' };

/** The counter of the workshop: a list, the part in question, what it changes, and one button that pays */
export class ShopMenu {
  private readonly root = document.createElement('div');
  private readonly card: HTMLElement;
  private readonly money: HTMLElement;
  private readonly list: HTMLElement;
  private readonly info: HTMLElement;
  private open = false;
  /** Which half of the counter: what makes it drive better, or look better */
  private tab: 'work' | 'look' = 'work';
  /** Row the arrow keys stand on */
  private cursor = -1;
  private box = { width: 0, height: 0 };
  private view: ShopView | null = null;

  constructor(private readonly d: Deps) {
    this.root.className = 'shop-menu hidden';
    this.root.innerHTML = `<section class="shop-card" role="dialog" aria-label="Ahmet Bayık Oto">
      <header><b>AHMET BAYIK <i>OTO</i></b><strong></strong><button type="button" class="dt-btn" data-leave>Dükkândan çık</button></header>
      <nav class="shop-tabs"><button type="button" data-tab="work">Performans</button><button type="button" data-tab="look">Görünüm</button></nav><div class="shop-list"></div><div class="shop-info"></div></section>`;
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
      else if (b.dataset.tab) this.turn(b.dataset.tab as 'work' | 'look');
      else if (b.hasAttribute('data-act')) this.d.act();
      else if (b.hasAttribute('data-none')) this.d.pick(null);
      else if (b.dataset.part !== undefined) this.d.look(b.dataset.part || null);
      else if (b.hasAttribute('data-sell')) this.d.sell();
      else if (b.dataset.id) this.d.pick(b.dataset.id);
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
      if (!this.open || !this.view) return;
      const { pick } = this.view, look = pick === 'trailer' ? this.view.van : styleSlot(pick) ? String(this.view.mode) : this.view.look, all = [...this.list.querySelectorAll<HTMLButtonElement>('button')], at = pick ? all.findIndex((b) => b.dataset.part === (look ?? '')) : this.cursor;
      const cols = getComputedStyle(this.list).gridTemplateColumns.split(' ').length;
      const step = ({ ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols } as Record<string, number>)[e.code];
      if (step) {
        const to = at < 0 ? 0 : Math.min(all.length - 1, Math.max(0, at + step));
        if (!pick) { this.cursor = to; all.forEach((b, i) => b.classList.toggle('sel', i === to)); }
        else if (all[to] && to !== at) this.d.look(all[to].dataset.part || null);
      } else if (e.code === 'Enter' && !e.repeat) {
        if (!pick) { if (all[at]) this.d.pick(all[at].dataset.id!); }
        else { const b = this.info.querySelector<HTMLButtonElement>('[data-act]'); if (b && !b.disabled) this.d.act(); }
      } else if (!pick && e.code === 'Tab') this.turn(this.tab === 'work' ? 'look' : 'work');
      else if (e.code === 'Escape') { if (pick) this.d.pick(null); else this.d.leave(); }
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

  private turn(to: 'work' | 'look'): void {
    if (to === this.tab || !this.view || this.view.pick) return;
    this.tab = to;
    this.fill(this.view);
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
    const slot = SLOTS.find((q) => q.id === pick), button = (label: string, can: boolean): string => `<div class="shop-act"><button type="button" class="dt-btn" data-none>‹ Geri</button><button type="button" class="go" data-act${can ? '' : ' disabled'}>${label}</button></div>`;
    this.card.classList.toggle('one', !!pick);
    this.card.classList.toggle('vans', pick === 'trailer');
    const st = styleSlot(pick);
    this.card.classList.toggle('many', (st?.list.length ?? 0) > 4);
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('[data-tab]')) { b.disabled = false; b.classList.toggle('on', b.dataset.tab === this.tab); }
    if (!pick) {
      const row = (id: string, icon: string, name: string, side: string, cls: string): string => `<button type="button" data-id="${id}" class="${cls}"><span>${icon}</span><b>${name}</b><em>${side}</em></button>`;
      if (this.tab === 'look') {
        this.list.innerHTML = STYLES.map((q) => { const n = styleAt(v.style, q.id), c = q.list[n - 1]; return row(q.id, q.icon, q.name, c ? `${c.dot ? `<i class="dot" style="background:${c.dot}"></i>` : ''}${c.name}` : q.stock.name, c ? 'own' : ''); }).join('');
        this.info.innerHTML = '<p class="hint">Bunlar sadece görünüş, sürüşü değiştirmez. Bir kere alınca bütün araçlarında ücretsiz takıp çıkarırsın. Arkadaşların da görür.</p>';
        this.cursor = -1;
        return;
      }
      this.list.innerHTML = row('repair', '🔧', 'Tamir ve bakım', v.damage.length ? (bill ? lira(bill) : 'Ücretsiz') : 'Sağlam', v.damage.length ? 'mend' : 'own') +
        SLOTS.map((q) => { const on = inSlot(own, q); return row(q.id, q.icon, q.name, on ? SHORT[on] ?? partName(on) : 'Standart', on ? 'own' : ''); }).join('') +
        row('trailer', '🚛', 'Römorklar', v.hitched ? `Takılı: ${trailerKind(v.hitched)!.kg.toLocaleString('tr')} kg` : v.vans.size ? `${v.vans.size} depoda` : 'Yok', v.hitched ? 'own' : '');
      this.info.innerHTML = `<p class="hint">${VEHICLE_SPECS[v.vehicle].displayName}. Bir bölüm seç: önce araçta takılı olanı gör, sonra parçaları tek tek dene. Aracı döndürmek için sürükle.</p>`;
      this.cursor = -1;
      return;
    }
    if (st) {
      const on = styleAt(v.style, st.id), n = v.mode, c = st.list[n - 1], has = (i: number): boolean => !i || v.wardrobe.has(`${st.id}${i}`);
      this.list.innerHTML = `<h3>${st.icon} ${st.name}</h3>` + [st.stock, ...st.list].map((q, i) =>
        `<button type="button" data-part="${i}" class="${has(i) && i ? 'own' : ''}${i === n ? ' sel' : ''}">${'dot' in q && q.dot ? `<i class="dot" style="background:${q.dot}"></i>` : ''}<b>${q.name}</b><em>${i === on ? 'Takılı' : !i ? 'Ücretsiz' : has(i) ? 'Senin' : lira(st.list[i - 1].price)}</em></button>`).join('');
      this.info.innerHTML = `<p>${(c ?? st.stock).text}</p>${n === on ? button('Araçta takılı', false) : has(n) ? button(n ? 'Tak' : 'Çıkar, fabrika hâline dön', true)
        : button(money >= c.price ? `Satın al • ${lira(c.price)}` : `${lira(c.price - money)} eksik`, money >= c.price)}`;
      return;
    }
    if (!slot) this.list.innerHTML = '';
    if (pick === 'repair') {
      this.info.innerHTML = v.damage.length
        ? `<h3>Tamir ve bakım</h3><ul>${v.damage.map((q) => `<li><span>${q.icon} ${q.text}</span><b>${q.cost ? lira(q.cost) : 'ücretsiz'}</b></li>`).join('')}</ul>${bill > money ? `<p>Paran yetmiyor ama Ahmet Usta seni yolda bırakmaz: elindeki kadarını alır.</p>` : ''}${button(`Tamir ettir • ${lira(Math.min(bill, money))}`, true)}`
        : `<h3>Tamir ve bakım</h3><p>Araç sapasağlam, depo dolu. Yapılacak bir şey yok.</p>${button('Tamir ettir', false)}`;
      return;
    }
    if (!slot) {
      const t = trailerKind(v.van)!, on = v.hitched === t.id, mine = v.vans.has(t.id), w = (n: number, full: number): number => Math.min(100, Math.round((n / full) * 100));
      this.list.innerHTML = `<h3>🚛 Römorklar</h3>` + TRAILERS.map((q) => `<button type="button" data-part="${q.id}" class="${v.vans.has(q.id) ? 'own' : ''}${q.id === t.id ? ' sel' : ''}"><b>${q.name}</b><em>${v.hitched === q.id ? 'Takılı' : v.vans.has(q.id) ? 'Depoda' : lira(q.price)}</em></button>`).join('');
      const main = on ? button('Çıkar, depoya koy', !v.loaded) : mine ? button('Araca tak', !v.loaded) : button(v.loaded ? 'Önce yükü teslim et' : money >= t.price ? `Satın al • ${lira(t.price)}` : `${lira(t.price - money)} eksik`, !v.loaded && money >= t.price);
      this.info.innerHTML = `<p>${t.text}</p>${HAULS.map(([name, f, full, text]) => `<div class="bar"><span>${name}</span><i style="--a:${w(f(t), full)}%;--b:${w(f(t), full)}%"></i><b>${text(f(t))}</b></div>`).join('')}${mine ? main.replace('</div>', `<button type="button" class="dt-btn" data-sell${on && v.loaded ? ' disabled' : ''}>Sat +${lira(t.price * SELL_BACK)}</button></div>`) : main}`;
      return;
    }
    // One place on the truck: everything that fits there, first the factory part
    const on = inSlot(own, slot), at = v.look, part = UPGRADES.find((u) => u.id === at) ?? slot.stock, cost = swapCost(on, at), no = blocked(own, slot, at);
    this.list.innerHTML = `<h3>${slot.icon} ${slot.name}</h3>` + [null, ...slot.parts].map((id) =>
      `<button type="button" data-part="${id ?? ''}" class="${id === on ? 'own' : ''}${id === at ? ' sel' : ''}"><b>${id ? partName(id) : slot.stock.name}</b><em>${id === on ? 'Takılı' : id ? lira(priceOf(id)) : 'Fabrika'}</em></button>`).join('');
    // Every value that any of them changes stays in its place, so nothing jumps while looking through them
    const sets = [null, ...slot.parts].map((id) => withPart(own, slot, id)), now = withPart(own, slot, at);
    const bars = STATS.map(([name, f, full, text]) => {
      const all = sets.map((q) => f(v.vehicle, q)), a = f(v.vehicle, own), b = f(v.vehicle, now), w = (n: number): number => Math.min(100, Math.round((n / full) * 100));
      return Math.max(...all) - Math.min(...all) < 1e-6 ? '' : `<div class="bar"><span>${name}</span><i style="--a:${w(Math.min(a, b))}%;--b:${w(Math.max(a, b))}%" class="${b < a ? 'less' : ''}"></i><b>${Math.abs(a - b) < 1e-6 ? text(a) : `${text(a)} → ${text(b)}`}</b></div>`;
    }).join('');
    const back = on && at && at !== on ? `<p class="trade">${partName(on)} ${lira(priceOf(on) * SELL_BACK)} sayılır.</p>` : '';
    this.info.innerHTML = `<p>${part.text}</p>${bars}${back}${at === on ? button('Araçta takılı', false)
      : no ? button(no, false)
      : cost <= 0 ? button(`${at ? 'Değiştir' : 'Sök, fabrika parçasını tak'} • +${lira(-cost)}`, true)
        : button(money >= cost ? `Satın al • ${lira(cost)}` : `${lira(cost - money)} eksik`, money >= cost)}`;
  }
}
