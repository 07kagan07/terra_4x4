import * as THREE from 'three';
import { onQuest, type QuestKind, type QuestState } from '../../server/quest.mjs';
import type { VehiclePhysics } from '../physics/vehiclePhysics';
import type { Obstacle } from '../physics/tireContactTypes';
import { farText, type Jobs } from './jobs';
import { far, type Host, type Mission, type QuestDeps, type Spot } from './questCore';
import { Keys } from './questKeys';
import { KINDS, QUEST_INFO, QUEST_LINES, WHO } from './questLines';
import { Ambulance, Digger, Heli, House, Minibus, type Plan } from './questRopes';
import { Breath, Millwheel, Runaway, Tea, Wedding } from './questRoads';

type Make = { plan: (q: Host, from: Spot, crew: number) => Plan | null; new (q: Host, S: QuestState): Mission };
const MADE: Record<QuestKind, Make> = { minibus: Minibus, ambulans: Ambulance, kuvoz: Breath, ev: House, frensiz: Runaway, dugun: Wedding, haydar: Digger, cay: Tea, cark: Millwheel, heli: Heli, anahtar: Keys };
/** Counter in the memory of the map for each kind of mission that has been done */
export const slotOf = (k: QuestKind): string => `c${900 + KINDS.indexOf(k)}`;

/** The missions told over the radio: which one runs, its card, and what everybody gets for it */
export class Quest {
  S: QuestState | null = null;
  private M: Mission | null = null;
  private q: Host | null = null;
  private deck: Array<QuestKind | 'sos'> = [];
  private seen = false;
  private uiAt = 0;
  private solo = this.fresh();
  private readonly chip = document.createElement('div');
  private readonly parts: HTMLElement[];

  constructor(private readonly scene: THREE.Scene, host: HTMLElement, private readonly jobs: Jobs, private readonly d: QuestDeps) {
    this.chip.className = 'job-chip quest-chip hidden';
    this.chip.innerHTML = '<div class="jc-way"><em></em><small></small></div><div class="jc-text"><b></b><span></span></div><i></i>';
    this.parts = ['em', 'small', 'b', 'span', 'i'].map((q) => this.chip.querySelector<HTMLElement>(q)!);
    host.prepend(this.chip);
  }
  private fresh(): { hostId: string; peers: Map<string, unknown>; quest: unknown } { return { hostId: 'ben', peers: new Map([['ben', { id: 'ben', driving: true }]]), quest: null }; }
  private get me(): string { return this.d.me() ?? 'ben'; }
  get running(): boolean { return this.S !== null; }
  /** This player takes part */
  get busy(): boolean { return this.S?.crew.some((m) => m.id === this.me) ?? false; }
  get solid(): readonly Obstacle[] { return this.M?.solid ?? []; }
  get pulling(): boolean { return this.busy && (this.M?.pulling ?? false); }
  target: Spot | null = null;
  stops(): Array<{ x: number; z: number; text: string; now: boolean }> {
    const S = this.S, M = this.M;
    if (!S || !M) return [];
    const own = M.stops(), t = this.target, out = own.filter((o) => !t || far(o, t) > 25);
    return t ? [{ x: t.x, z: t.z, text: QUEST_INFO[S.k].name, now: true }, ...out] : out.length ? out : [{ ...M.at, text: QUEST_INFO[S.k].name, now: true }];
  }
  get possible(): boolean { return !this.S && this.jobs.region?.plan !== undefined && this.d.leads() && this.jobs.idle && this.d.free(); }
  done(k: QuestKind): boolean { return (this.jobs.built[slotOf(k)] ?? 0) > 0; }

  private host(): Host | null {
    const J = this.jobs, w = J.ground, c = J.way, R = J.region;
    if (!w || !c || !R || !J.truck) return null;
    if (this.q?.world === w) return this.q;
    const self = this;
    return (this.q = {
      scene: this.scene, jobs: J, d: this.d, world: w, course: c, region: R, get me() { return self.me; },
      send: (a, more = {}) => this.send({ a, id: this.S?.id, ...more }),
      voice: (key, cab = false) => this.voice(key, cab),
      now: () => Date.now() + (this.d.me() === null ? 0 : this.d.clock())
    });
  }
  private send(msg: Record<string, unknown>): void { if (this.d.me() !== null) this.d.send(msg); else onQuest(this.solo as never, this.solo.peers.get('ben'), msg, (m) => this.hear(m, false)); }
  private voice(key: string, cab = false): void { const S = this.S, l = S && QUEST_LINES[S.k][key]; if (l) this.d.say(WHO[l[0]], l[1], `q-${S.k}-${key}`, cab); }

  /** Whose turn it is: every story once before one comes again; 'sos' = the sick people of a village */
  draw(): 'sos' | boolean {
    if (!this.possible) return false;
    for (let n = 0; n < 6; n++) {
      if (!this.deck.length) { this.deck = [...KINDS, 'sos']; for (let i = this.deck.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [this.deck[i], this.deck[k]] = [this.deck[k], this.deck[i]]; } }
      const k = this.deck.pop()!;
      if (k === 'sos') return 'sos';
      if (this.start(k)) return true;
    }
    return false;
  }
  start(k: QuestKind): boolean {
    const q = this.host(), p = this.jobs.truck?.position;
    if (!q || !p || !this.possible) return false;
    const plan = MADE[k].plan(q, { x: p.x, z: p.z }, this.d.crew());
    if (!plan) return false;
    this.send({ a: 'call', k, x: plan.x, z: plan.z, seed: Math.floor(Math.random() * 1e6), site: plan.site });
    return true;
  }
  stop(): void { this.send({ a: 'stop', id: this.S?.id }); }
  leave(): void { this.send({ a: 'leave', id: this.S?.id }); }

  hear(m: Record<string, unknown>, joined: boolean): void {
    if (m.t === 'quest') this.sync(m.q as QuestState | null, joined);
    else if (!this.S || m.id !== this.S.id) return;
    else if (m.t === 'quest_v') this.S.v[Number(m.i)] = Number(m.v);
    else if (m.t === 'quest_run') this.S.runs = [Number(m.s), Number(m.v), Number(m.at)];
    else if (m.t === 'quest_pull') this.M?.heard(String(m.by), Number(m.f), Number(m.g));
    else if (m.t === 'quest_paid') this.paid(Number(m.q), Number(m.n));
  }
  private sync(S: QuestState | null, joined: boolean): void {
    const old = this.S, q = this.host();
    if (!S || !q || !this.jobs.region?.plan) { if (old) this.close(); return; }
    if (old?.id !== S.id) {
      if (old) this.close();
      this.S = S;
      this.seen = joined || S.step > 0;
      this.M = new MADE[S.k](q, S);
      if (!joined) { this.voice('call'); this.d.alert(`${QUEST_INFO[S.k].icon} Telsizden çağrı: ${QUEST_INFO[S.k].name}. ${QUEST_INFO[S.k].hint}`, 'warn', 7000); }
      this.d.changed();
      return;
    }
    const was = old.step, n = old.crew.length;
    this.S = this.M!.S = S;
    this.M!.turned(was);
    if (was !== S.step || n !== S.crew.length) this.d.changed();
  }
  private paid(quality: number, n: number): void {
    const S = this.S!, info = QUEST_INFO[S.k], first = !this.done(S.k), poor = quality < 0.62 && QUEST_LINES[S.k].poor;
    if (S.k !== 'dugun') this.voice(poor ? 'poor' : 'ok');
    if (!this.busy) return;
    const sum = Math.round((info.pay * (0.45 + 0.55 * quality) * (this.jobs.region?.bonus ?? 1) * (first ? 1.2 : 1)) / 10) * 10;
    this.d.earn(sum);
    this.d.sound('paid');
    this.jobs.note(slotOf(S.k));
    this.d.alert(`${info.icon} ${info.name}: tamam! ${n > 1 ? 'Herkese ' : ''}+${sum.toLocaleString('tr')} ₺ • %${Math.round(quality * 100)} iyi iş${first ? ' • ilk kez başarıldı' : ''}`, 'success', 8000);
  }
  private close(): void {
    this.M?.dispose();
    this.M = null;
    this.S = null;
    this.target = null;
    this.chip.classList.add('hidden');
    this.jobs.guide.hide();
    this.d.changed();
  }
  reset(): void { if (this.S) this.close(); this.q = null; this.solo = this.fresh(); }
  /** Horn and lamps of the own truck */
  switched(k: 'horn' | 'lights'): void { if (this.M instanceof Keys) this.M.heardSwitch(k); }

  /** From which side the camera sees it best: as near as it can to the side of the truck, but no trunk before the lens */
  private view(at: Spot, a: number, far1: number): number {
    const near = this.q!.course.obstacles.filter((o) => o.yMax - o.yMin > 1.6 && Math.hypot(o.x - at.x, o.z - at.z) < far1 + 3 && Math.hypot(o.x - at.x, o.z - at.z) > 3);
    let best = a, least = 1e9;
    for (const d of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3, 3.1]) {
      let n = Math.abs(d) * 0.4;
      for (const e of [-0.75, -0.35, 0.05, 0.45]) for (const r of [0.35, 0.6, 0.8, 1]) { const x = at.x + Math.sin(a + d + e) * far1 * r, z = at.z + Math.cos(a + d + e) * far1 * r; for (const o of near) { const m = Math.hypot(o.x - x, o.z - z) - Math.max(o.radius, o.hx); if (m < 2.4) n += r === 1 ? 2 : 1; } }
      if (n < least) { least = n; best = a + d; }
    }
    return best;
  }
  /** Shown once to everybody who arrives: what it looks like, and what has to be done */
  private film(p: VehiclePhysics): void {
    const M = this.M!, s = M.scene, S = this.S!, at = s?.at ?? M.at;
    if (this.seen || !s || far(p.position, M.at) > 62 || p.velocity.lengthSq() > 40) return;
    this.seen = true;
    if (S.step > 0) return;
    const [who, text] = QUEST_LINES[S.k][s.key], a = this.view(at, Math.atan2(p.position.x - at.x, p.position.z - at.z), s.far ?? 14);
    this.d.film([{ at: { x: at.x, z: at.z }, up: s.up ?? 1.2, a: a - 0.75, b: a + 0.45, far: s.far ?? 14, high: s.high ?? 4, closer: 0.25, who: WHO[who].name, text, voice: `q-${S.k}-${s.key}`, snow: [0, 0] }]);
  }

  /** `on` = sits at the wheel and nothing else is shown */
  update(dt: number, p: VehiclePhysics, heading: number, impact: number, on: boolean): void {
    const S = this.S, M = this.M;
    if (!S || !M) return;
    const say = M.frame(dt, p, impact), now = performance.now();
    if (!this.S) return;
    if (on && dt > 0) this.film(p);
    this.target = say?.to ? { x: say.to.x, z: say.to.z } : null;
    if (now - this.uiAt < 110) return;
    this.uiAt = now;
    this.chip.classList.toggle('hidden', !say || !on);
    if (!say) { this.jobs.guide.hide(); return; }
    const G = this.jobs.guide, [em, small, b, span, line] = this.parts, set = (e: HTMLElement, t: string): void => { if (e.textContent !== t) e.textContent = t; };
    if (say.to) G.update(p.position, heading, say.to, say.sign ?? ''); else G.hide();
    set(em, say.to ? '↑' : QUEST_INFO[S.k].icon);
    em.style.transform = say.to ? `rotate(${(-G.turn).toFixed(2)}rad)` : '';
    set(small, say.to ? farText(G.left) : '');
    set(b, say.title);
    set(span, say.note);
    line.style.width = `${Math.min(1, Math.max(0, say.bar)) * 100}%`;
  }
}
