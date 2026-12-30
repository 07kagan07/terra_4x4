import type { Built, RegionNet } from '../world/regionNet';
import { goalOf, stateOf, STEPS, told, VOICES, type Beat, type Chapter, type Line } from '../game/story';

interface Deps {
  /** Null on maps without a story */
  region: () => RegionNet | null;
  built: () => Built;
  /** Somebody sits at the wheel and can read */
  ready: () => boolean;
  /** Something more urgent is going on: the story waits */
  urgent: () => boolean;
  /** Says a line; tells how long it is (s), 0 = only to be read */
  speak: (key: string, cab: boolean) => Promise<number>;
}
/** Seconds after the start of the drive, and after a finished job, whose own messages come first */
const START = 4, AFTER = 9, GAP = 0.5;
const seconds = (text: string): number => 2.6 + text.length * 0.058;
interface Said { who: { icon: string; name: string; from: string }; text: string; voice: string; cab: boolean }
const card = (v: Said['who'], text: string): string => `<span class="st-i">${v.icon}</span><span class="st-t"><b>${v.name} <small>${v.from}</small></b>${text}</span>`;
const row = ([who, text]: Line): string => card(VOICES[who], text);

/** Tells the story over the truck's radio: one short line at a time under the job box, never in the way of driving */
export class StoryRadio {
  private readonly card = document.createElement('button');
  private region: RegionNet | null = null;
  private known: Set<string> | null = null;
  private readonly queue: Said[] = [];
  private turn = 0;
  private heard: Built | null = null;
  private wait = START;
  private left = 0;

  /** A line from outside the story goes first; `now` = only if nobody is speaking */
  say(who: Said['who'], text: string, voice: string, cab: boolean, now = false): void {
    if (now && (this.left > 0 || this.queue.length)) return;
    const i = this.queue.findIndex((o) => o.voice.startsWith('story'));
    this.queue.splice(i < 0 ? this.queue.length : i, 0, { who, text, voice, cab });
    this.wait = Math.min(this.wait, GAP);
  }
  /** Nothing is said or waiting */
  get quiet(): boolean { return this.left <= 0 && !this.queue.length; }

  constructor(host: HTMLElement, private readonly d: Deps) {
    this.card.type = 'button';
    this.card.className = 'story-card hidden';
    this.card.title = 'Geç';
    this.card.addEventListener('click', () => { this.left = 0; void this.d.speak('', false); this.card.blur(); });
    host.appendChild(this.card);
  }

  update(dt: number): void {
    const R = this.d.region();
    if (R !== this.region) { this.region = R; this.known = null; this.queue.length = 0; this.wait = START; this.left = 0; this.card.classList.add('hidden'); }
    if (!R || !this.d.ready()) return;
    if (this.left > 0) {
      if ((this.left -= dt) > 0) return;
      this.left = 0;
      this.wait = GAP;
    }
    this.card.classList.add('hidden');
    // Progress of the room arrives in the first seconds; only what happens later is news
    const busy = this.d.urgent();
    if (!busy && (this.known || (this.wait -= dt) <= 0)) this.listen(R);
    if (!this.queue.length || (busy && this.queue[0].voice.startsWith('story')) || ((this.known || busy) && (this.wait -= dt) > 0)) return;
    const line = this.queue.shift()!;
    this.card.innerHTML = card(line.who, line.text);
    this.card.classList.remove('hidden');
    this.left = seconds(line.text);
    const turn = ++this.turn;
    void this.d.speak(line.voice, line.cab).then((s) => { if (s > 0 && this.turn === turn && this.left > 0) this.left = Math.max(1.5, s + 0.6); });
  }

  private listen(R: RegionNet): void {
    const b = this.d.built();
    // Progress is a new object whenever it grows
    if (this.known && b === this.heard) return;
    const s = stateOf(R, b), all = told(s), fresh = this.known ? all.filter((o) => !this.known!.has(o.id)) : all;
    this.heard = b;
    if (this.known && !fresh.length) return;
    // Whoever comes back or comes late hears where things stand instead of everything at once
    const late = this.known ? fresh.length > 4 : all.length > 1, g = goalOf(s);
    if (this.known && !this.queue.length) this.wait = AFTER;
    if (late) this.queue.push({ who: VOICES.nermin, text: `Hoş geldiniz. Şimdiki hedef: ${g.title}. Olan biteni J tuşundaki Hikâye sayfasında bulursunuz.`, voice: 'story-back', cab: false });
    else this.queue.push(...fresh.flatMap((o) => o.lines.map(([w, text], i) => ({ who: VOICES[w], text, voice: `story-${o.id}-${i}`, cab: false }))));
    this.known = new Set(all.map((o) => o.id));
  }
}

const CHAPTERS: Array<[Chapter, string]> = [['main', '📻 Kayıp Kervan'], ['o', '🌲 Orman'], ['k', '🏜️ Kızıl Kanyon'], ['v', '🌧️ Yağmur Vadisi'], ['b', '❄️ Buzul']];
const part = (b: Beat): string => `<div class="st-beat"><h5>${b.title}</h5>${b.lines.map((l) => `<p class="st-line">${row(l)}</p>`).join('')}</div>`;

/** Page behind the J key: what to do next on top, below it everything that was said so far */
export interface Calls { text: string; buttons: Array<{ label: string; run: () => void }> }
/** `quests` = the missions that can be called by name */
export function storyPage(R: RegionNet, built: Built, sos: Calls, quests: { text: string; list: Array<{ icon: string; name: string; done: boolean; run: (() => void) | null }> }): HTMLElement {
  const box = document.createElement('div'), s = stateOf(R, built), g = goalOf(s), all = told(s);
  box.innerHTML = `<div class="work-now st-goal"><span>Şimdiki hedef: <b>${g.title}</b><br>${g.text}<em class="rg-dots">${'●'.repeat(g.step)}${'○'.repeat(STEPS - g.step)}</em></span></div>${CHAPTERS.map(([key, title]) => {
    const mine = all.filter((b) => b.chapter === key);
    return mine.length ? `<h4 class="rg-land">${title}</h4><div class="st-list">${mine.map(part).join('')}</div>` : '';
  }).join('')}<p class="st-made">Konuşmalar bilgisayarla üretilmiştir.</p>`;
  const call = document.createElement('div');
  call.className = 'work-now st-sos';
  call.innerHTML = '<span>🚨 <b>Acil çağrı</b><br></span>';
  call.firstElementChild!.append(sos.text);
  for (const o of sos.buttons) { const b = document.createElement('button'); b.type = 'button'; b.className = 'dt-btn'; b.textContent = o.label; b.addEventListener('click', o.run); call.append(b); }
  const more = document.createElement('div');
  more.className = 'q-list';
  more.innerHTML = `<h4 class="rg-land">📻 Telsiz görevleri <small>${quests.list.filter((o) => o.done).length}/${quests.list.length}</small></h4><p>${quests.text}</p>`;
  for (const o of quests.list) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = o.done ? 'dt-btn done' : 'dt-btn';
    b.textContent = `${o.icon} ${o.name}${o.done ? ' ✓' : ''}`;
    b.disabled = !o.run;
    if (o.run) b.addEventListener('click', o.run);
    more.append(b);
  }
  box.firstElementChild!.after(call, more);
  return box;
}
