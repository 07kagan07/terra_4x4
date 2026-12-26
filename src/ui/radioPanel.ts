import { channelMHz, type Radio } from '../audio/radio';

const CSS = `
.radio-set{position:absolute;right:max(12px,env(safe-area-inset-right));bottom:max(14px,env(safe-area-inset-bottom));z-index:24;width:206px;padding:8px 10px 9px;
  border-radius:12px;color:#f1f5f9;background:rgba(13,18,25,.86);border:1px solid rgba(255,255,255,.13);font:12px 'Segoe UI',system-ui,sans-serif;pointer-events:auto;user-select:none}
.radio-set.hidden{display:none}
.radio-top{display:flex;align-items:center;gap:6px}
.radio-led{width:9px;height:9px;border-radius:50%;background:#334155;flex:none}
.radio-set.rx .radio-led{background:#22c55e;box-shadow:0 0 8px #22c55e}.radio-set.tx .radio-led{background:#ef4444;box-shadow:0 0 8px #ef4444}
.radio-lcd{flex:1;display:flex;align-items:baseline;justify-content:space-between;padding:3px 8px;border-radius:6px;background:#b9c98f;color:#1a2410;
  font:700 17px Consolas,'Courier New',monospace}
.radio-lcd small{font-size:11px;font-weight:600}
.radio-set button{border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.07);color:#e2e8f0;border-radius:7px;cursor:pointer;font:600 12px 'Segoe UI',system-ui,sans-serif}
.radio-set button:hover{background:rgba(255,255,255,.14)}
.radio-step{width:25px;height:27px;padding:0}
.radio-who{display:flex;align-items:center;justify-content:space-between;gap:6px;height:20px;margin:5px 1px;color:#a9b6c6}
.radio-who span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.radio-set.rx .radio-who span,.radio-set.tx .radio-who span{color:#fff;font-weight:600}
.radio-bars{display:flex;align-items:flex-end;gap:2px;height:13px;flex:none}
.radio-bars i{width:4px;background:rgba(255,255,255,.18);border-radius:1px}.radio-bars i.on{background:#22c55e}.radio-set.tx .radio-bars i.on{background:#ef4444}
.radio-set .radio-ptt{display:block;width:100%;padding:7px 0;touch-action:none}
.radio-set.tx .radio-ptt{background:#b91c1c;border-color:#ef4444;color:#fff}
@media (max-width:900px),(max-height:520px){.radio-set{bottom:auto;top:50%;transform:translateY(-50%);width:172px}.radio-lcd{font-size:15px;padding:3px 6px}.radio-lcd small{font-size:9px}}
body:has(#touch-controls:not(.hidden)) .radio-set{bottom:auto;top:50%;transform:translateY(-50%)}`;

/** The radio on the dash: channel, who is talking, and the talk button. Z talks, Page Up / Page Down change channel. */
export class RadioPanel {
  private readonly root = document.createElement('div');
  private readonly ch: HTMLElement;
  private readonly mhz: HTMLElement;
  private readonly who: HTMLElement;
  private readonly ptt: HTMLButtonElement;
  private readonly bars: HTMLElement[] = [];
  private shownBars = -1;

  constructor(private readonly radio: Radio, private readonly mayTalk: () => boolean) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    const r = this.root;
    r.className = 'radio-set hidden';
    r.innerHTML = `
      <div class="radio-top"><i class="radio-led"></i><div class="radio-lcd"><b></b><small></small></div>
        <button type="button" class="radio-step" data-d="-1" title="Önceki kanal (Page Down)">−</button>
        <button type="button" class="radio-step" data-d="1" title="Sonraki kanal (Page Up)">+</button></div>
      <div class="radio-who"><span></span><div class="radio-bars"></div></div>
      <button type="button" class="radio-ptt"></button>`;
    this.ch = r.querySelector('b')!;
    this.mhz = r.querySelector('small')!;
    this.who = r.querySelector('.radio-who span')!;
    this.ptt = r.querySelector('.radio-ptt')!;
    for (let i = 0; i < 5; i++) {
      const bar = document.createElement('i');
      bar.style.height = `${4 + i * 2.25}px`;
      r.querySelector('.radio-bars')!.appendChild(bar);
      this.bars.push(bar);
    }
    for (const b of r.querySelectorAll<HTMLButtonElement>('.radio-step')) {
      b.addEventListener('click', () => { radio.setChannel(radio.channel + Number(b.dataset.d)); b.blur(); });
    }
    this.ptt.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.ptt.setPointerCapture(e.pointerId);
      if (mayTalk()) radio.press();
    });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) this.ptt.addEventListener(ev, () => { radio.release(); this.ptt.blur(); });
    r.addEventListener('contextmenu', (e) => e.preventDefault());
    document.getElementById('hud')!.appendChild(r);

    window.addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement | null;
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || !radio.online || !mayTalk()) return;
      if (t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && t.type !== 'range')) return;
      if (e.code === 'KeyZ') radio.press();
      else if (e.code === 'PageUp' || e.code === 'PageDown') {
        e.preventDefault();
        radio.setChannel(radio.channel + (e.code === 'PageUp' ? 1 : -1));
      }
    });
    window.addEventListener('keyup', (e) => { if (e.code === 'KeyZ') radio.release(); });
    // The key-up goes to another window then, and the radio would stay on the air
    window.addEventListener('blur', () => radio.release());
    this.refresh();
  }

  refresh(): void {
    const r = this.radio, heard = r.heard();
    this.root.classList.toggle('hidden', !r.online);
    this.root.classList.toggle('tx', r.transmitting);
    this.root.classList.toggle('rx', !r.transmitting && heard.length > 0);
    this.ch.textContent = `K${String(r.channel).padStart(2, '0')}`;
    this.mhz.textContent = channelMHz(r.channel);
    const n = r.listeners();
    this.who.textContent = r.transmitting ? 'Yayındasın'
      : heard.length > 1 ? `${heard[0].name} (+${heard.length - 1} çakışıyor)`
        : heard.length === 1 ? heard[0].name
          : n === 0 ? 'Kanalda başka kimse yok' : `Kanalda ${n} kişi daha`;
    this.ptt.textContent = r.transmitting ? 'Bırakınca biter' : 'Bas konuş (Z)';
    this.update();
  }

  /** Call every frame: signal strength, or the own voice while talking. */
  update(): void {
    const r = this.radio;
    if (!r.online) return;
    const v = r.transmitting ? r.micLevel : r.receiving ? r.heard()[0]?.quality ?? 0 : 0;
    const n = v < 0.03 ? 0 : Math.min(5, Math.max(1, Math.round(v * 5)));
    if (n === this.shownBars) return;
    this.shownBars = n;
    this.bars.forEach((b, i) => b.classList.toggle('on', i < n));
  }
}
