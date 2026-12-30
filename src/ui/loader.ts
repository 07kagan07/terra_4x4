import type { MapId } from '../world/worldTypes';

/**
 * The screen between two scenes. It stands in index.html, so it is there before the game's own files are.
 * Everything on it moves by CSS transforms only: these run on, however busy the page itself is.
 */
const TIPS = [
  'Çamurda ve karda lastiği 12 PSI’ye indir, asfaltta yeniden şişir.',
  'Batınca gaza yüklenme: tekerlek döndükçe çukur derinleşir.',
  'Arkadaşın battıysa vincini ona bağla, aynı anda çekin.',
  'Dik ve kayalık yerde 4L kullan, yavaş ama güçlü gider.',
  'Yokuş aşağı frene asılma, yokuş iniş desteğini aç.',
  'Alçak römork, arkadaşının aksı kırık aracını da taşır.',
  'Takla attıysan üzülme, iki vinç bir aracı ayağa kaldırır.',
  'Ağır yükle yan eğime girmeden önce yola bir daha bak.',
  'Ahmet Bayık der ki: aks sağlamken kimse uğramıyor.',
  'Ahmet Bayık der ki: anahtarı arama, elindedir.'
];
const STORE = 'terra_load_ms';
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const frame = (): Promise<number> => new Promise((r) => requestAnimationFrame(r));

export class Loader {
  /** From the first moment of the page on */
  on = true;
  private readonly box = document.getElementById('loader')!;
  private readonly bar = this.box.querySelector<HTMLElement>('.ld-bar i')!;
  private key = 'boot';
  private since = 0;
  private turn = 0;
  private tip = Math.floor(Math.random() * TIPS.length);
  private readonly took = ((): Record<string, number> => { try { return JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, number>; } catch { return {}; } })();

  /** Covers the screen. Resolves once that can be seen, so that the heavy work may begin. */
  async show(title: string, map: MapId, friends = '', usual = 9000): Promise<void> {
    this.on = true;
    this.turn++;
    this.key = map;
    this.since = performance.now();
    this.text('b', title);
    this.step('Yola hazırlanıyor…');
    this.text('.ld-friends', friends);
    this.text('.ld-tip', TIPS[this.tip++ % TIPS.length]);
    this.box.dataset.land = map.split('_')[0];
    // The bar moves by itself, as long as it took the last time
    this.bar.style.transition = 'none';
    this.bar.style.transform = 'scaleX(0)';
    this.box.classList.add('on');
    void this.box.offsetWidth;
    this.bar.style.transition = `transform ${Math.round(this.took[map] ?? usual)}ms cubic-bezier(0.25, 0.6, 0.45, 1)`;
    this.bar.style.transform = 'scaleX(0.95)';
    await wait(240);
  }

  /** What is being done */
  step(text: string): void { this.text('.ld-step', text); }

  /** Waits under the cover until the pictures come evenly, then opens it */
  async done(): Promise<void> {
    const turn = this.turn, from = performance.now();
    let last = await frame(), best = Infinity, even = 0;
    while (even < 14 && performance.now() - from < 6000) {
      const t = await frame(), gap = t - last;
      last = t;
      // A slow computer has its own idea of even
      if (gap > 4) best = Math.min(best, gap);
      even = gap < Math.max(40, best * 1.8) ? even + 1 : 0;
    }
    if (turn !== this.turn) return;
    if (this.key !== 'boot') {
      this.took[this.key] = Math.min(60000, performance.now() - this.since);
      try { localStorage.setItem(STORE, JSON.stringify(this.took)); } catch { /* guessed again next time */ }
    }
    this.bar.style.transition = 'transform 0.22s ease-out';
    this.bar.style.transform = 'scaleX(1)';
    await wait(240);
    if (turn === this.turn) this.hide();
  }

  /** At once, as after an error */
  hide(): void {
    this.on = false;
    this.box.classList.remove('on');
  }

  private text(sel: string, text: string): void { this.box.querySelector(sel)!.textContent = text; }
}
