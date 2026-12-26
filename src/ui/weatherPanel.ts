import type { Weather, WeatherKind } from '../world/weather';

const KINDS: [WeatherKind, string, string][] = [
  ['acik', '☀️', 'Açık'],
  ['bulutlu', '☁️', 'Kapalı'],
  ['sis', '🌫️', 'Sis'],
  ['yagmur', '🌧️', 'Yağmur'],
  ['kar', '❄️', 'Kar']
];
const TIMES: [number, string][] = [[6.9, 'Şafak'], [10, 'Sabah'], [12.65, 'Öğle'], [18, 'Gün batımı'], [23, 'Gece']];
const FLOWS: [number, string][] = [[0, 'Sabit'], [30, 'Yavaş'], [180, 'Hızlı']];

const CSS = `
.wx-panel{position:fixed;top:56px;right:12px;z-index:30;width:268px;padding:12px 14px 13px;border-radius:12px;color:#f1f5f9;
  background:rgba(13,18,25,.88);border:1px solid rgba(255,255,255,.13);font:12px 'Segoe UI',system-ui,sans-serif;backdrop-filter:blur(8px)}
.wx-panel[hidden]{display:none}
.wx-head{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:8px}
.wx-head b{font-size:13px}.wx-clock{font-size:20px;font-weight:700;font-variant-numeric:tabular-nums}
.wx-panel input[type=range]{width:100%;margin:2px 0 8px;accent-color:#f5821f}
.wx-row{display:flex;gap:5px;margin-bottom:10px}
.wx-row button{flex:1 1 auto;min-width:0;padding:6px 3px;border-radius:7px;border:1px solid rgba(255,255,255,.13);background:rgba(255,255,255,.06);
  color:#dbe3ec;font:11px 'Segoe UI',system-ui,sans-serif;cursor:pointer;white-space:nowrap}
.wx-row button span{display:block;font-size:17px;line-height:22px}
.wx-row button:hover{background:rgba(255,255,255,.13)}
.wx-row button.on{background:#f5821f;border-color:#f5821f;color:#fff}
.wx-row button:disabled{opacity:.55;cursor:not-allowed}
.wx-note{margin:2px 0 8px;color:#fbbf24;line-height:1.4}.wx-note[hidden]{display:none}
.wx-label{color:#94a3b8;margin-bottom:4px}
.wx-foot{color:#94a3b8;line-height:1.45}.wx-foot b{color:#f1f5f9}`;

/** Clock and weather chooser. Builds its own DOM; opens from a button in the top bar or with the K key. */
export class WeatherPanel {
  private readonly root = document.createElement('div');
  private readonly clock: HTMLElement;
  private readonly slider: HTMLInputElement;
  private readonly foot: HTMLElement;
  private readonly note = document.createElement('div');
  private readonly buttons: { el: HTMLButtonElement; on: () => boolean }[] = [];
  private timer = 0;

  constructor(private readonly wx: Weather) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    const r = this.root;
    r.className = 'wx-panel';
    r.hidden = true;
    r.innerHTML = `<div class="wx-head"><b>Saat ve Hava</b><span class="wx-clock"></span></div>
      <input type="range" min="0" max="23.99" step="0.05" aria-label="Saat">`;
    this.clock = r.querySelector('.wx-clock')!;
    this.slider = r.querySelector('input')!;
    this.slider.addEventListener('input', () => this.set(() => (wx.hour = +this.slider.value)));
    this.row(TIMES.map(([h, label]) => ({ label, pick: () => (wx.hour = h), on: () => Math.abs(wx.hour - h) < 0.03 })));
    this.label('Zaman akışı');
    this.row(FLOWS.map(([f, label]) => ({ label, pick: () => (wx.flow = f), on: () => wx.flow === f })));
    this.label('Hava durumu');
    this.row(KINDS.map(([k, icon, label]) => ({ label, icon, pick: () => (wx.kind = k), on: () => wx.kind === k })));
    this.note.className = 'wx-note';
    r.insertBefore(this.note, this.slider);
    this.foot = document.createElement('div');
    this.foot.className = 'wx-foot';
    r.appendChild(this.foot);
    // Clicks and drags here must not steer the camera.
    for (const ev of ['pointerdown', 'mousedown', 'touchstart', 'wheel']) r.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
    document.body.appendChild(r);

    const btn = document.createElement('button');
    btn.className = 'hud-icon-btn';
    btn.title = 'Saat ve Hava (K)';
    btn.id = 'btn-weather';
    btn.innerHTML = '🌦️<span class="lbl">Hava</span>';
    btn.addEventListener('click', () => { this.toggle(); btn.blur(); });
    const anchor = document.getElementById('btn-audio');
    if (anchor?.parentElement) anchor.parentElement.insertBefore(btn, anchor);
    else document.body.appendChild(btn);
    window.addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement | null;
      if (e.code !== 'KeyK' || e.repeat || e.ctrlKey || e.metaKey || t?.tagName === 'INPUT' || t?.tagName === 'TEXTAREA') return;
      // Not over the garage or the start screen.
      if (document.getElementById('hud')?.classList.contains('hidden')) return;
      this.toggle();
    });
    wx.onChange = () => this.refresh();
  }

  toggle(show = this.root.hidden): void {
    this.root.hidden = !show;
    window.clearInterval(this.timer);
    if (show) {
      this.wx.wanted = true;
      this.refresh();
      this.timer = window.setInterval(() => (document.getElementById('hud')?.classList.contains('hidden') ? this.toggle(false) : this.refresh()), 500);
    }
  }

  private set(fn: () => void): void {
    if (this.wx.heldBy === null) {
      fn();
      this.wx.applyState({});
      this.wx.onEdit?.();
    } else this.refresh();
  }

  private label(text: string): void {
    const d = document.createElement('div');
    d.className = 'wx-label';
    d.textContent = text;
    this.root.appendChild(d);
  }

  private row(items: { label: string; icon?: string; pick: () => void; on: () => boolean }[]): void {
    const row = document.createElement('div');
    row.className = 'wx-row';
    for (const it of items) {
      const b = document.createElement('button');
      b.type = 'button';
      if (it.icon) { const s = document.createElement('span'); s.textContent = it.icon; b.append(s); }
      b.append(it.label);
      b.addEventListener('click', () => { this.set(it.pick); b.blur(); });
      this.buttons.push({ el: b, on: it.on });
      row.appendChild(b);
    }
    this.root.appendChild(row);
  }

  private refresh(): void {
    if (this.root.hidden) return;
    const wx = this.wx, s = wx.getState(), m = Math.floor(s.hour * 60 + 0.5) % 1440;
    this.clock.textContent = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    if (document.activeElement !== this.slider || wx.flow > 0) this.slider.value = String(s.hour);
    for (const b of this.buttons) { b.el.classList.toggle('on', b.on()); b.el.disabled = wx.heldBy !== null; }
    this.slider.disabled = wx.heldBy !== null;
    this.note.hidden = wx.heldBy === null;
    this.note.textContent = `🔒 Saat ve havayı oda kurucusu belirliyor: ${wx.heldBy ?? ''}`;
    const ground = s.snow > 0.15 ? 'Karlı' : s.wet > 0.7 ? 'Islak, kaygan' : s.wet > 0.2 ? 'Nemli' : 'Kuru';
    let text = `Zemin: <b>${ground}</b> (ıslaklık %${Math.round(s.wet * 100)})`;
    if (wx.kind === 'kar') text += '<br>Büyük haritada kar 900 m üstüne, aşağıya yağmur yağar.';
    if (wx.daylight < 0.5) text += '<br>Farlar: <b>L</b> tuşu';
    this.foot.innerHTML = text;
  }
}
