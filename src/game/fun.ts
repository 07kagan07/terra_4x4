import * as THREE from 'three';
import { newFun, onFun, funStats, type Dare, type FunRoom, type Storm } from '../../server/fun.mjs';
import type { VehiclePhysics } from '../physics/vehiclePhysics';
import type { TrailCourse } from '../world/trailCourse';
import type { GameWorld } from '../world/worldTypes';
import type { WeatherKind } from '../world/weather';
import { NERMIN, type Speaker } from './emergency';
import type { Jobs } from './jobs';
import { STORM_LINES } from './patients';
import type { Moment } from './replay';

export interface FunDeps {
  alert: (m: string, level: 'warn' | 'danger' | 'success', ms: number) => void;
  /** Null when playing alone */
  me: () => string | null;
  leads: () => boolean;
  send: (msg: Record<string, unknown>) => void;
  nameOf: (id: string) => string;
  others: () => ReadonlyArray<{ id: string; name: string; d: number }>;
  weather: () => WeatherKind;
  setWeather: (k: WeatherKind) => void;
  /** Nothing else of the kind is going on */
  free: () => boolean;
  /** Ahead of the clock of this computer (ms) */
  clock: () => number;
  /** Says a line over the radio; false where there is nobody to say it */
  say: (who: Speaker, text: string, voice: string) => boolean;
  moment: (m: Moment) => void;
  duck: (id: string | null) => void;
  money: (sum: number) => void;
  sound: (k: 'tick' | 'good' | 'bad') => void;
}

const clockText = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** How often a load brings a storm along */
const ODDS = 0.33;
/** Metres to the finish of a dare */
const FAR = 48;

/** The evening together: a storm behind the load, dares between friends, the duck of whoever fell over last */
export class Fun {
  storm: Storm | null = null;
  dare: Dare | null = null;
  duck: string | null = null;
  /** Weather that this game has set for the storm */
  private set: WeatherKind | null = null;
  private hauling = false;
  private air = 0;
  private airFast = 0;
  private dareEnds = 0;
  private uiAt = 0;
  /** The choice of dares is open until then (ms) */
  private choosing = 0;
  private counts: number[] | null = null;
  private readonly chip = document.createElement('div');
  private readonly card = document.createElement('div');
  private readonly flag = new THREE.Group();
  private readonly cloth: THREE.Mesh;
  private solo: FunRoom = this.fresh();

  constructor(scene: THREE.Scene, host: HTMLElement, private readonly jobs: Jobs, private readonly d: FunDeps) {
    this.chip.className = 'axle-chip storm-chip hidden';
    this.card.className = 'fun-card hidden';
    host.append(this.chip, this.card);
    const mat = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.8, side: THREE.DoubleSide }), red = new THREE.MeshStandardMaterial({ color: 0xd8322a, roughness: 0.7, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.7, 3, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffb02e, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    ring.position.y = 0.12;
    for (const x of [-3.1, 3.1]) { const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.6, 8).translate(0, 1.3, 0), mat); pole.position.x = x; pole.castShadow = true; this.flag.add(pole); }
    this.cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.48, 8, 1).translate(0.4, 0, 0), red);
    const second = new THREE.Mesh(this.cloth.geometry, red);
    this.cloth.position.set(-3.1, 2.32, 0);
    second.position.set(3.1, 2.32, 0);
    this.flag.add(ring, this.cloth, second);
    this.flag.visible = false;
    scene.add(this.flag);
    window.addEventListener('keydown', (e) => {
      if (e.repeat || (e.target as HTMLElement).closest?.('input, textarea, select') || (e.code !== 'Digit5' && e.code !== 'Digit6')) return;
      const b = this.card.querySelectorAll<HTMLButtonElement>('button')[e.code === 'Digit5' ? 0 : 1];
      if (b && !this.card.classList.contains('hidden')) b.click();
    });
  }

  private fresh(): FunRoom { return { hostId: 'ben', peers: new Map([['ben', { id: 'ben', name: 'Sen', driving: true }]]), fun: newFun() }; }
  private send(msg: Record<string, unknown>): void {
    if (this.d.me() !== null) this.d.send(msg);
    else onFun(this.solo, this.solo.peers.get('ben'), msg, (m) => this.hear(m, false));
  }

  /** The own counts went up; alone there is no server that would notice */
  counted(n: number[]): void {
    if (this.d.me() !== null) { this.counts = null; return; }
    if (this.counts && n.every((v, i) => v >= this.counts![i])) funStats(this.solo, this.solo.peers.get('ben'), this.counts, n, (m) => this.hear(m, false));
    this.counts = n;
  }

  hear(m: Record<string, unknown>, joined: boolean): void {
    if (m.t === 'storm') this.blow(m.s as Storm | null, joined);
    else if (m.t === 'dare') this.challenge(m.d as Dare | null, m.r as { ok: boolean; why: string; by: string; pay: Record<string, number> } | undefined);
    else if (m.t === 'moment') { const o = m as unknown as Moment; this.d.moment(o); this.tellMoment(o); }
    else if (m.t === 'duck') {
      const id = (m.d as { id: string } | null)?.id ?? null, me = this.d.me(), was = this.duck;
      this.duck = id;
      this.d.duck(id);
      if (joined) return;
      if (id && m.how === 'got') this.d.alert(id === me ? '🦆 Utanç ördeği artık sende: 5 km kazasız sür ya da başkasının devrilmesini bekle' : `🦆 Utanç ördeği ${this.d.nameOf(id)} aracına kondu`, 'warn', 5000);
      else if (!id && was) this.d.alert(m.how === 'clean' ? `🦆 ${was === me ? 'Kazasız sürdün' : `${this.d.nameOf(was)} kazasız sürdü`}, ördek uçtu gitti` : '🦆 Ördek sıkıldı, uçtu gitti', 'success', 3500);
    }
  }

  private tellMoment(m: Moment): void {
    const me = this.d.me();
    if (me === null || m.id === me) return;
    const d = this.d.others().find((o) => o.id === m.id)?.d ?? Infinity;
    if (m.k === 'roll' && d < 900) this.d.alert(`🙃 ${m.name} devrildi (${Math.round(d / 10) * 10} m): yanından halat bağla, çek, çevir`, 'warn', 6000);
    else if (m.k === 'flip' && m.who) this.d.alert(`💪 ${m.name} yeniden tekerlerinin üstünde, sağ olsun ${m.who}`, 'success', 4000);
  }

  // ---- The storm ----
  private now(): number { return Date.now() + this.d.clock(); }
  /** It rages right now */
  get blowing(): Storm | null { const S = this.storm; return S && this.now() >= S.at ? S : null; }

  private blow(s: Storm | null, joined: boolean): void {
    const was = this.storm;
    this.storm = s;
    if (s) {
      if (joined) return;
      const min = Math.max(1, Math.round((s.at - this.now()) / 60000)), text = STORM_LINES.warn[s.kind];
      if (!this.d.say(NERMIN, text, `storm-warn-${s.kind}`)) this.d.alert(`⛈️ ${min} dakika sonra ${s.kind === 'kar' ? 'tipi' : 'fırtına'} geliyor. Önce varırsan %15 fazla kazanırsın`, 'warn', 6000);
      return;
    }
    if (!was) return;
    if (this.d.leads() && this.set !== null) { if (this.d.weather() === this.set) this.d.setWeather(was.sky as WeatherKind); }
    this.set = null;
    if (!joined && this.now() >= was.at && this.jobs.region) { if (!this.d.say(NERMIN, STORM_LINES.over, 'storm-over')) this.d.alert('🌤️ Fırtına dindi', 'success', 3000); }
  }

  private updateStorm(): void {
    // A load on board and a long way to go: now and then the sky has other plans
    const J = this.jobs, on = J.phase === 'haul' && J.active?.kind === 'haul';
    if (on && !this.hauling && J.region && !this.storm && this.d.free() && J.firstCarrier && !['kar', 'yagmur'].includes(this.d.weather()) && Math.random() < ODDS) {
      const way = J.wayLeft;
      if (way > 700) this.send({ a: 'storm', s: Math.max(60, Math.min(1500, Math.round(40 + way / 5))), kind: J.goesToSnow ? 'kar' : 'yagmur', sky: this.d.weather() });
    }
    this.hauling = on;
    const S = this.storm;
    if (this.d.me() === null && S && !J.active) this.send({ a: 'calm' });
    if (S && this.d.leads()) {
      const want: WeatherKind = this.now() >= S.at ? S.kind : S.sky === 'acik' ? 'bulutlu' : S.sky as WeatherKind;
      if (this.set !== want && (this.set === null || this.d.weather() === this.set)) { this.set = want; if (this.d.weather() !== want) this.d.setWeather(want); }
    }
  }

  // ---- Dares ----
  /** What can be dared right now, for the menu */
  offers(): Array<{ text: string; run: () => void }> {
    if (this.dare) return [];
    const p = this.jobs.truck?.position, spot = p && this.finish();
    if (!p || !spot) return [];
    return [{ text: 'Ben geçerim', run: () => this.send({ a: 'dare', ...spot }) }, ...this.d.others().filter((o) => o.d < 280).slice(0, 4).map((o) => ({ text: `Sen geçemezsin: ${o.name}`, run: () => this.send({ a: 'dare', to: o.id }) }))];
  }

  /** Opens or closes the choice of dares */
  choose(): void {
    if (this.dare) return;
    if (!this.offers().length) { this.d.alert('Şimdi iddiaya girilemez', 'warn', 2000); return; }
    this.choosing = this.choosing ? 0 : performance.now() + 12000;
    this.drawCard();
  }

  /** Further along the way, or straight ahead where there is none */
  private finish(): { x: number; z: number } | null {
    const t = this.jobs.truck, w = this.jobs.ground, C: TrailCourse | null = this.jobs.way;
    if (!t || !w) return null;
    const f = new THREE.Vector3(0, 0, 1).applyQuaternion(t.quaternion), r = (v: number): number => Math.round(v * 100) / 100, l = Math.hypot(f.x, f.z) || 1, on = C?.fix(t.position.x, t.position.z);
    if (C && on && on.d < 14) {
      const a = C.pointAt(on.s), dir = Math.sin(a.heading) * f.x + Math.cos(a.heading) * f.z >= 0 ? 1 : -1, s = on.s + dir * FAR;
      const q = s > 5 && s < C.length - 5 ? C.pointAt(s) : null;
      // In a region the ways lie one behind the other: the next one begins somewhere else
      if (q && Math.hypot(q.x - t.position.x, q.z - t.position.z) < FAR + 12) return { x: r(q.x), z: r(q.z) };
    }
    return { x: r(t.position.x + (f.x / l) * FAR), z: r(t.position.z + (f.z / l) * FAR) };
  }

  private challenge(D: Dare | null, r?: { ok: boolean; why: string; by: string; pay: Record<string, number> }): void {
    const me = this.d.me() ?? 'ben', old = this.dare;
    this.dare = D;
    if (D) {
      this.dareEnds = performance.now() + D.left;
      if (old?.phase !== D.phase || old?.id !== D.id) this.d.sound('tick');
      if (D.phase !== 'ask') this.plant(D);
    } else this.flag.visible = false;
    if (r) {
      const n = r.by === me ? 'Sen' : this.d.nameOf(r.by), sum = r.pay[me] ?? 0, money = sum ? ` • ${sum > 0 ? '+' : '−'}${Math.abs(sum)} ₺` : '';
      const why = r.why === 'winch' ? 'vinç kullandı' : r.why === 'recover' ? 'aracı düzelttirdi' : r.why === 'time' ? 'süre bitti' : '';
      if (sum) this.d.money(sum);
      this.d.sound(sum < 0 || (r.by === me && !r.ok) ? 'bad' : 'good');
      this.d.alert(r.ok ? `🏁 ${n === 'Sen' ? 'Geçtin!' : `${n} geçti!`}${money}` : `🏁 ${n === 'Sen' ? 'Geçemedin' : `${n} geçemedi`}${why ? `: ${why}` : ''}${money}`, sum < 0 || (r.by === me && !r.ok) ? 'warn' : 'success', 5000);
    }
    this.drawCard();
  }

  private plant(D: Dare): void {
    const w = this.jobs.ground, t = this.jobs.truck;
    if (!w || !t) return;
    const C = this.jobs.way, on = C?.fix(D.x, D.z);
    this.flag.position.set(D.x, w.sampleGround(D.x, D.z).height, D.z);
    this.flag.rotation.y = on && on.d < 6 ? C!.pointAt(on.s).heading : Math.atan2(D.x - t.position.x, D.z - t.position.z);
    for (const c of this.flag.children) if (c.position.x) { const y = c.position.y > 1 ? 2.32 : 0, s = Math.sin(this.flag.rotation.y), k = Math.cos(this.flag.rotation.y); c.position.y = y + w.sampleGround(D.x + k * c.position.x, D.z - s * c.position.x).height - this.flag.position.y; }
    this.flag.visible = true;
  }

  private drawCard(): void {
    const D = this.dare, me = this.d.me() ?? 'ben';
    this.card.replaceChildren();
    if (D) this.choosing = 0;
    this.card.classList.toggle('hidden', !D && !this.choosing);
    if (!D && this.choosing) {
      const t = document.createElement('b'), n = document.createElement('span'), row = document.createElement('div');
      t.textContent = '🏁 İddia'; n.textContent = 'İlerideki bayrağa vinçsiz ulaşmak, 100 ₺';
      for (const o of [...this.offers(), { text: 'Vazgeç', run: () => { /* closes only */ } }]) { const q = document.createElement('button'); q.type = 'button'; q.className = 'dt-btn'; q.textContent = o.text; q.addEventListener('click', () => { q.blur(); this.choosing = 0; this.drawCard(); o.run(); }); row.append(q); }
      this.card.append(t, n, row);
    }
    if (!D) return;
    const b = document.createElement('b'), s = document.createElement('span'), who = D.by === me ? 'Sen' : this.d.nameOf(D.by), left = Math.max(0, (this.dareEnds - performance.now()) / 1000), go = document.createElement('div');
    const button = (text: string, key: string, run: () => void): void => { const o = document.createElement('button'), k = document.createElement('kbd'); o.type = 'button'; o.className = 'dt-btn'; k.textContent = key; o.append(text, k); o.addEventListener('click', () => { o.blur(); run(); }); go.append(o); };
    if (D.phase === 'ask' && D.by === me) {
      b.textContent = `🏁 ${this.d.nameOf(D.from!)}: "Sen geçemezsin"`;
      s.textContent = `48 metre, vinçsiz, 75 saniye • ${Math.ceil(left)}`;
      button('Geçerim', '5', () => { const f = this.finish(); if (f) this.send({ a: 'yes', ...f }); });
      button('Uğraşamam', '6', () => this.send({ a: 'no' }));
    } else if (D.phase === 'ask') { b.textContent = `🏁 ${who} cevap verecek`; s.textContent = `${Math.ceil(left)}`; }
    else if (D.phase === 'vote') {
      b.textContent = D.by === me ? '🏁 Arkadaşların karar veriyor' : `🏁 ${who}: "Ben geçerim"`;
      s.textContent = D.by === me ? `Bayrağa vinçsiz ulaşacaksın • ${Math.ceil(left)}` : `Bayrağa vinçsiz ulaşabilir mi? 100 ₺ • ${Math.ceil(left)}`;
      if (D.ask.includes(me)) { button('Yapar', '5', () => this.send({ a: 'vote', v: true })); button('Yapamaz', '6', () => this.send({ a: 'vote', v: false })); }
    } else {
      b.textContent = D.by === me ? `🏁 Bayrağa ulaş! ${clockText(left)}` : `🏁 ${who} deniyor ${clockText(left)}`;
      const v = D.votes.find(([id]) => id === me)?.[1];
      s.textContent = D.by === me ? 'Vinç yok, düzeltme yok' : v === undefined ? 'İzliyorsun' : v ? 'Sen "yapar" dedin' : 'Sen "yapamaz" dedin';
    }
    this.card.append(b, s);
    if (go.childElementCount) this.card.append(go);
  }

  /** A rope has turned the own truck back onto its wheels */
  flipped(by: string): void { this.send({ a: 'flip', ...(by ? { who: by } : {}) }); }

  /** The performer used what is not allowed */
  gaveUp(why: 'winch' | 'recover'): void { if (this.dare?.phase === 'run' && this.dare.by === (this.d.me() ?? 'ben')) this.send({ a: 'gaveup', why }); }

  /** Another map or another room */
  reset(room = true): void { this.choosing = 0; this.hauling = false; this.air = 0; this.storm = null; this.set = null; this.dare = null; this.solo = this.fresh(); this.counts = null; this.flag.visible = false; this.chip.classList.add('hidden'); this.drawCard(); if (room && this.duck) { this.duck = null; this.d.duck(null); } }

  update(dt: number, p: VehiclePhysics, driving: boolean): void {
    if (dt > 0 && driving) {
      if (p.wheels.some((w) => w.grounded) || p.bellyForceN > 0) {
        if (this.air >= 0.9 && this.air < 8 && this.airFast > 4 && 1 - 2 * (p.quaternion.x ** 2 + p.quaternion.z ** 2) > 0.5) this.send({ a: 'jump', v: Math.round(this.air * 10) / 10 });
        this.air = 0;
      } else {
        // Fast at take-off, or it was only set down
        if (this.air === 0) this.airFast = Math.hypot(p.velocity.x, p.velocity.z);
        this.air += dt;
      }
      this.updateStorm();
    }
    const D = this.dare;
    if (D?.phase === 'run' && D.by === (this.d.me() ?? 'ben') && Math.hypot(p.position.x - D.x, p.position.z - D.z) < 5.5 && performance.now() > this.uiAt + 90) this.send({ a: 'made' });
    if (this.flag.visible) { const a = this.cloth.geometry.attributes.position, t = performance.now() / 180; for (let i = 0; i < a.count; i++) a.setZ(i, Math.sin(t - a.getX(i) * 7) * 0.07 * (a.getX(i) - 0.02)); a.needsUpdate = true; }
    if (performance.now() - this.uiAt < 250) return;
    this.uiAt = performance.now();
    if (this.choosing && performance.now() > this.choosing) { this.choosing = 0; this.drawCard(); }
    if (D) { const btn = this.card.querySelector('button:hover'); if (!btn || D.phase === 'run') this.drawCard(); }
    const S = this.storm, left = S ? (S.at - this.now()) / 1000 : 0;
    this.chip.classList.toggle('hidden', !S);
    if (S) this.chip.textContent = left > 0 ? `${S.kind === 'kar' ? '🌨️ Tipi' : '⛈️ Fırtına'} ${clockText(left)} sonra • önce var, +%15` : `${S.kind === 'kar' ? '🌨️ Tipi' : '⛈️ Fırtına'} üstünde: farları aç, ekiple kal`;
  }
}
