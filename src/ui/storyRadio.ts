import type { Built, RegionNet } from '../world/regionNet';
import { goalOf, stateOf, STEPS, told, VOICES, type Beat, type Chapter, type Line } from '../game/story';

interface Deps {
  /** Null on maps without a story */
  region: () => RegionNet | null;
  built: () => Built;
  /** Somebody sits at the wheel and can read */
  ready: () => boolean;
  /** The click of a radio */
  sound: () => void;
}
/** Seconds after the start of the drive, and after a finished job, whose own messages come first */
const START = 4, AFTER = 9, GAP = 0.5;
const seconds = (text: string): number => 2.6 + text.length * 0.058;
const row = ([who, text]: Line): string => { const v = VOICES[who]; return `<span class="st-i">${v.icon}</span><span class="st-t"><b>${v.name} <small>${v.from}</small></b>${text}</span>`; };

/** Tells the story over the truck's radio: one short line at a time under the job box, never in the way of driving */
export class StoryRadio {
  private readonly card = document.createElement('button');
  private region: RegionNet | null = null;
  private known: Set<string> | null = null;
  private readonly queue: Line[] = [];
  private heard: Built | null = null;
  private wait = START;
  private left = 0;

  constructor(host: HTMLElement, private readonly d: Deps) {
    this.card.type = 'button';
    this.card.className = 'story-card hidden';
    this.card.title = 'Geç';
    this.card.addEventListener('click', () => { this.left = 0; this.card.blur(); });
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
    if (this.known || (this.wait -= dt) <= 0) this.listen(R);
    if (!this.queue.length || (this.known && (this.wait -= dt) > 0)) return;
    const line = this.queue.shift()!;
    this.card.innerHTML = row(line);
    this.card.classList.remove('hidden');
    this.left = seconds(line[1]);
    this.d.sound();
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
    if (late) this.queue.splice(0, this.queue.length, ['nermin', `Hoş geldiniz. Şimdiki hedef: ${g.title}. Olan biteni J tuşundaki Hikâye sayfasında bulursunuz.`]);
    else this.queue.push(...fresh.flatMap((o) => o.lines));
    this.known = new Set(all.map((o) => o.id));
  }
}

const CHAPTERS: Array<[Chapter, string]> = [['main', '📻 Kayıp Kervan'], ['o', '🌲 Orman'], ['k', '🏜️ Kızıl Kanyon'], ['v', '🌧️ Yağmur Vadisi'], ['b', '❄️ Buzul']];
const part = (b: Beat): string => `<div class="st-beat"><h5>${b.title}</h5>${b.lines.map((l) => `<p class="st-line">${row(l)}</p>`).join('')}</div>`;

/** Page behind the J key: what to do next on top, below it everything that was said so far */
export function storyPage(R: RegionNet, built: Built): HTMLElement {
  const box = document.createElement('div'), s = stateOf(R, built), g = goalOf(s), all = told(s);
  box.innerHTML = `<div class="work-now st-goal"><span>Şimdiki hedef: <b>${g.title}</b><br>${g.text}<em class="rg-dots">${'●'.repeat(g.step)}${'○'.repeat(STEPS - g.step)}</em></span></div>${CHAPTERS.map(([key, title]) => {
    const mine = all.filter((b) => b.chapter === key);
    return mine.length ? `<h4 class="rg-land">${title}</h4><div class="st-list">${mine.map(part).join('')}</div>` : '';
  }).join('')}`;
  return box;
}
