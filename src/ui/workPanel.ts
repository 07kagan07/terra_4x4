import type { Career } from '../game/career';
import type { Jobs } from '../game/jobs';
import { farText } from '../game/jobs';
import { TRAILER, UPGRADES } from '../game/upgrades';
import { VEHICLE_SPECS, type VehicleId } from '../vehicles/specs';

interface Deps {
  jobs: Jobs;
  /** Where the truck is */
  here: () => { x: number; z: number };
  /** Takes the truck to where the job begins, and what that button says; can = false: only by driving */
  toStart: () => void;
  /** A region: far trips go by helicopter */
  flies: () => boolean;
  startTrip: () => { text: string; can: boolean } | null;
  career: Career;
  vehicle: () => VehicleId;
  take: (id: string) => void;
  cancel: () => void;
  /** Buys the trailer or gives it back */
  trade: (buy: boolean) => void;
  /** Buys or sells for the current truck */
  part: (id: (typeof UPGRADES)[number]['id'], buy: boolean) => void;
}
const LEVEL = ['', '🟢 kolay', '🟡 orta', '🟠 zor', '🔴 çok zor'];
export const lira = (n: number): string => `${Math.round(n).toLocaleString('tr')} ₺`;

/** Work, workshop and (added by others) further pages behind the J key. */
export class WorkPanel {
  open = false;
  private tab = 'jobs';
  private readonly root = document.createElement('div');
  private readonly body: HTMLElement;
  private readonly money: HTMLElement;
  private readonly tabs: HTMLElement;
  private readonly extra = new Map<string, { make: () => HTMLElement; when: () => boolean }>();

  constructor(private readonly d: Deps) {
    this.root.className = 'overlay hidden';
    this.root.id = 'work-modal';
    this.root.innerHTML = `<div class="help-card work-card" role="dialog" aria-label="İşler ve atölye">
      <div class="help-head"><nav class="work-tabs"><button type="button" data-tab="jobs">İşler</button><button type="button" data-tab="parts">Atölye</button></nav><b class="work-money"></b><button type="button" class="hud-icon-btn" data-close aria-label="Kapat">✕</button></div>
      <div class="work-body"></div></div>`;
    document.getElementById('app')!.appendChild(this.root);
    this.body = this.root.querySelector('.work-body')!;
    this.money = this.root.querySelector('.work-money')!;
    this.tabs = this.root.querySelector('.work-tabs')!;
    this.root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (e.target === this.root || b?.hasAttribute('data-close')) return this.toggle(false);
      if (!b) return;
      const { tab, take, part } = b.dataset;
      if (tab) { this.tab = tab; this.refresh(); }
      else if (take) { this.d.take(take); this.toggle(false); }
      else if (part === 'trailer') { this.d.trade(b.dataset.buy === '1'); this.refresh(); }
      else if (part) { this.d.part(part as never, b.dataset.buy === '1'); this.refresh(); }
      else if (b.hasAttribute('data-start')) { this.d.toStart(); this.toggle(false); }
      else if (b.hasAttribute('data-cancel')) { this.d.cancel(); this.refresh(); }
      b.blur();
    });
    window.addEventListener('keydown', (e) => { if (e.code === 'Escape' && this.open) this.toggle(false); });
  }

  addTab(id: string, label: string, make: () => HTMLElement, when = (): boolean => true): void {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.tab = id;
    b.textContent = label;
    this.tabs.appendChild(b);
    this.extra.set(id, { make, when });
  }

  toggle(on = !this.open, tab?: string): void {
    this.open = on;
    if (tab) this.tab = tab;
    this.root.classList.toggle('hidden', !on);
    if (on) this.refresh();
  }

  refresh(): void {
    if (!this.open) return;
    const { career, jobs } = this.d, v = this.d.vehicle();
    this.money.textContent = lira(career.money);
    if (this.extra.get(this.tab)?.when() === false) this.tab = 'jobs';
    for (const b of this.tabs.querySelectorAll<HTMLElement>('button')) {
      b.classList.toggle('active', b.dataset.tab === this.tab);
      b.hidden = this.extra.get(b.dataset.tab!)?.when() === false;
    }
    const page = this.extra.get(this.tab);
    if (page) { this.body.replaceChildren(page.make()); return; }
    if (this.tab === 'jobs') {
      const a = jobs.active, trip = a ? this.d.startTrip() : null;
      if (!jobs.list.length) { this.body.innerHTML = '<p class="work-note">Test alanında iş yok. İşler Konyaaltı haritasında ve parkurlarda seni bekliyor.</p>'; return; }
      this.body.innerHTML = `${a ? `<div class="work-now"><span>Şu anki iş: <b>${a.cargo?.icon ?? '🆘'} ${a.fromName} → ${a.toName}</b> • ${lira(a.pay)}${jobs.why(a) ? `<br>${jobs.why(a)}` : ''}${jobs.teamNote ? `<br><small></small>` : ''}</span>${jobs.phase === 'go' ? `<button type="button" class="dt-btn active" data-start${trip && !trip.can ? ' disabled' : ''}>${trip?.text ?? (a.cargo ? 'Yükün yanına git' : 'Yakınına git')}</button>` : ''}<button type="button" class="dt-btn danger" data-cancel>${jobs.teamNote ? 'İşten ayrıl' : 'İşi bırak'}</button></div>` : `<ol class="work-how"><li><b>İş seç</b>Aşağıdan birine tıkla</li><li><b>Yükü al</b>Haritada sarı yolu izle, halkada dur</li><li><b>Teslim et</b>Yine sarı yolu izle, halkada dur, paranı al</li></ol>`}
        <div class="work-list">${[...jobs.list].sort((p, q) => jobs.away(p, this.d.here()) - jobs.away(q, this.d.here())).map((j) => `<button type="button" class="work-job" data-take="${j.id}"${jobs.state(j).can ? '' : ' disabled'}><span class="wj-i">${j.cargo?.icon ?? '🆘'}</span>
          <span class="wj-t"><b>${j.id[0] === 't' ? 'Batağa gömülen aracı çıkar' : j.cargo?.name ?? 'Mahsur kalan aracı kurtar'}${j.id[0] === 't' ? '<em>⛓️ iki halat</em>' : j.id[0] === 'k' ? '<em>🚙 konvoy</em>' : j.id[0] === 'g' ? '<em>🚛 römork</em>' : j.id[0] === 'z' ? '<em>⛰️ zirve</em>' : ''}${j.crew > 1 ? `<em>👥 ${j.crew} kişilik</em>` : ''}${j.aim ? `<em>${jobs.projectOf(j)?.icon} ${jobs.projectOf(j)?.place ? 'gelişim' : 'onarım'}</em>` : ''}</b>${jobs.why(j) ? `<small class="wj-why">${jobs.why(j)}</small>` : ''}<small>${j.kind === 'rescue' ? j.fromName : `${j.fromName} → ${j.toName}`}</small><small>${a?.id === j.id ? '' : `${j.cargo ? 'Yük' : 'Araç'} ${farText(jobs.away(j, this.d.here()))} ileride • `}${j.cargo ? 'taşıma' : 'çekme'} ${farText(j.km * 1000)} • ${LEVEL[j.level]}${j.cargo ? ` • ${j.kg} kg` : ''}</small><small data-who="${j.id}"></small></span><strong>${lira(j.pay)}</strong></button>`).join('')}</div>
        <p class="work-note">${this.d.flies() ? 'Yük uzaktaysa işi al: keşfettiğin yerlere <b>helikopter</b> parayla götürür.' : 'Yük uzaktaysa işi al, sonra burada <b>Yükün yanına git</b> düğmesine bas.'} Sert darbede yük zarar görür, devrilirse düşer. Odada işler <b>birlikte</b> yapılır, herkes aynı parayı alır. <b>👥 Kişilik</b> işler odadaki oyuncu sayısına göre çıkar, herkes kendi yükünü götürür.</p>`;
      // Names of players are text, never markup
      const note = this.body.querySelector('.work-now small');
      if (note) note.textContent = jobs.teamNote;
      for (const e of this.body.querySelectorAll<HTMLElement>('[data-who]')) { const o = jobs.list.find((q) => q.id === e.dataset.who); e.textContent = o ? jobs.state(o).text : ''; }
      return;
    }
    const own = career.has(v), row = (id: string, u: { icon: string; name: string; text: string; price: number }, has: boolean): string => `<div class="work-part${has ? ' own' : ''}"><span class="wj-i">${u.icon}</span><span class="wj-t"><b>${u.name}</b><small>${u.text}</small></span><button type="button" class="dt-btn${has ? '' : ' active'}" data-part="${id}" data-buy="${has ? 0 : 1}"${has || career.money >= u.price ? '' : ' disabled'}>${has ? 'Sök ve sat' : lira(u.price)}</button></div>`;
    this.body.innerHTML = `<p class="work-note">${VEHICLE_SPECS[v].displayName} için. Parçalar her araca ayrı alınır, satınca parasının yarısı geri gelir.</p><div class="work-list parts">${row('trailer', TRAILER, career.trailer)}${UPGRADES.map((u) => row(u.id, u, own.has(u.id))).join('')}</div>`;
  }
}
