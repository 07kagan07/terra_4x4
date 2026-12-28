import { hardnessOf } from '../game/hardness';
import { AxisSource, DeviceProfile, PadAction, PAD_ACTIONS, saveSettings } from '../controls/controlSettings';
import type { InputManager } from '../controls/inputManager';

const ACTION_LABELS: Record<PadAction, string> = {
  camera: 'Kamera', shiftUp: 'Vites yukarı', shiftDown: 'Vites aşağı', modeUp: 'Çekiş modu +', modeDown: 'Çekiş modu −',
  rearLock: 'Arka kilit', frontLock: 'Ön kilit', hdc: 'Yokuş iniş (HDC)', winch: 'Vinç bağla / sar', winchRelease: 'Vinç çöz',
  lights: 'Farlar', horn: 'Korna', handbrake: 'El freni', recover: 'Aracı düzelt', hud: 'Gösterge düzeni', settings: 'Bu menü', radio: 'Telsiz (bas konuş)'
};
const STANDARD_BUTTONS = ['A / ✕', 'B / ○', 'X / □', 'Y / △', 'LB / L1', 'RB / R1', 'LT / L2', 'RT / R2', 'Görünüm', 'Menü', 'L3', 'R3', 'Yön ↑', 'Yön ↓', 'Yön ←', 'Yön →'];

type AxisKey = 'steer' | 'throttle' | 'brake';
const AXES: Array<[AxisKey, string, string]> = [
  ['steer', 'Direksiyon', 'Sonuna kadar SOLA çevirip ortaya bırakın…'],
  ['throttle', 'Gaz', 'Gaza sonuna kadar basıp bırakın…'],
  ['brake', 'Fren', 'Frene sonuna kadar basıp bırakın…']
];

/** Follows one raw reading through a press and release to find where it rests and how far it travels. */
interface Trace {
  dev: string;
  kind: 'axis' | 'button';
  index: number;
  start: number;
  last: number;
  min: number;
  max: number;
  /** ms since the value last moved */
  still: number;
}

interface SliderSpec {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  text: (v: number) => string;
  get: () => number;
  set: (v: number) => void;
}

const pct = (v: number): string => `%${Math.round(v * 100)}`;
const speed = (v: number): string => (v < 0.75 ? `Yavaş (${v.toFixed(1)}×)` : v > 1.3 ? `Hızlı (${v.toFixed(1)}×)` : `Normal (${v.toFixed(1)}×)`);

/** Controls and cockpit preferences. Changes apply at once and are stored in the browser. */
export class SettingsPanel {
  open = false;
  /** The host's choice has to reach the room. */
  onDamage: (() => void) | null = null;

  private readonly root = document.createElement('div');
  private readonly sliders: Array<{ spec: SliderSpec; input: HTMLInputElement; out: HTMLElement; pad: boolean }> = [];
  private readonly device: HTMLSelectElement;
  private readonly padBox: HTMLElement;
  private readonly note: HTMLElement;
  private readonly axisUi = new Map<AxisKey, { bar: HTMLElement; src: HTMLElement; learn: HTMLButtonElement }>();
  private readonly buttonUi = new Map<PadAction, HTMLButtonElement>();
  private learning: AxisKey | null = null;
  private traces: Trace[] = [];
  private assigning: PadAction | null = null;
  private held: boolean[] = [];
  private lastTick = 0;
  private deviceKey = '';

  constructor(private readonly input: InputManager) {
    const st = input.settings;
    this.root.id = 'settings-modal';
    this.root.className = 'overlay hidden';
    this.root.innerHTML = `
      <div class="help-card set-card" role="dialog" aria-label="Ayarlar">
        <div class="help-head"><h2>AYARLAR</h2><button type="button" class="hud-icon-btn" data-do="close" aria-label="Kapat">✕</button></div>
        <h3>Görüntü</h3><label class="set-pick"><span>Grafik kalitesi</span></label>
        <h3>Ses</h3><div class="set-grid" data-box="snd"></div>
        <h3>Kokpit</h3><div class="set-grid" data-box="cab"></div>
        <h3>Araç</h3><div class="set-grid" data-box="car"></div>
        <h3>Klavye ve dokunmatik</h3><div class="set-grid" data-box="keys"></div>
        <h3>Oyun kolu / direksiyon seti</h3>
        <select class="hud-select set-device" aria-label="Aygıt"></select>
        <p class="set-note"></p>
        <div data-box="pad">
          <div class="set-axes"></div>
          <div class="set-grid" data-box="tune"></div>
          <details><summary>Düğme atamaları</summary><div class="set-buttons"></div></details>
          <button type="button" class="dt-btn" data-do="reset">Bu aygıtı varsayılana döndür</button>
        </div>
      </div>`;
    document.getElementById('app')!.appendChild(this.root);
    const q = <T extends HTMLElement>(s: string): T => this.root.querySelector<T>(s)!;
    // The picker keeps its own listeners; it only lives here instead of in the top bar
    const quality = document.getElementById('select-quality');
    if (quality) {
      quality.hidden = false;
      q('.set-pick').appendChild(quality);
    }
    this.device = q('.set-device');
    this.padBox = q('[data-box=pad]');
    this.note = q('.set-note');

    const vol = (v: number): string => (v === 0 ? 'Kapalı' : pct(v));
    this.addSlider('snd', { key: 'vol', label: 'Genel ses', min: 0, max: 1.5, step: 0.05, text: vol, get: () => st.soundLevel, set: (v) => { st.soundLevel = v; } });
    this.addSlider('snd', { key: 'eng', label: 'Motor sesi', min: 0, max: 1.5, step: 0.05, text: vol, get: () => st.engineLevel, set: (v) => { st.engineLevel = v; } });
    this.addSlider('snd', { key: 'rad', label: 'Telsiz sesi', min: 0, max: 1.5, step: 0.05, text: vol, get: () => st.radioLevel, set: (v) => { st.radioLevel = v; } });
    this.addSlider('cab', { key: 'head', label: 'Baş hareketi', min: 0, max: 1, step: 0.05, text: (v) => (v === 0 ? 'Kapalı' : pct(v)), get: () => st.headMotion, set: (v) => { st.headMotion = v; } });
    this.addSlider('cab', { key: 'fov', label: 'Kokpit görüş açısı', min: 42, max: 78, step: 1, text: (v) => `${Math.round(v)}°`, get: () => st.cockpitFov, set: (v) => { st.cockpitFov = v; } });
    this.addSlider('car', { key: 'axle', label: 'Aks kırılması', min: 0, max: 2, step: 0.25, text: (v) => (v === 0 ? 'Kapalı' : v < 1 ? 'Seyrek' : v === 1 ? 'Gerçekçi' : 'Sık'), get: () => st.axleWear, set: (v) => { st.axleWear = v; } });
    this.addSlider('car', { key: 'dmg', label: 'Yakıt ve hasar', min: 0, max: 2, step: 0.25, text: (v) => (v === 0 ? 'Kapalı' : v < 1 ? 'Hafif' : v === 1 ? 'Gerçekçi' : 'Hassas'), get: () => st.damage, set: (v) => { st.damage = v; this.onDamage?.(); } });
    this.addSlider('car', { key: 'hard', label: 'Bölge zorluğu', min: 0, max: 2, step: 1, text: (v) => hardnessOf(v).name, get: () => st.hard, set: (v) => { st.hard = v; this.onDamage?.(); } });
    this.addSlider('car', { key: 'traf', label: 'Şehir trafiği', min: 0, max: 1, step: 0.25, text: (v) => (v === 0 ? 'Kapalı' : v < 0.5 ? 'Sakin' : v < 1 ? 'Orta' : 'Yoğun'), get: () => st.traffic, set: (v) => { st.traffic = v; } });
    this.addSlider('keys', { key: 'ksteer', label: 'Direksiyon hızı', min: 0.4, max: 2, step: 0.1, text: speed, get: () => st.keySteer, set: (v) => { st.keySteer = v; } });
    this.addSlider('keys', { key: 'kpedal', label: 'Pedal hızı', min: 0.4, max: 2, step: 0.1, text: speed, get: () => st.keyPedal, set: (v) => { st.keyPedal = v; } });
    const tune = (key: 'steerDead' | 'steerCurve' | 'pedalDead' | 'pedalCurve' | 'rumble', label: string, min: number, max: number, step: number, text: (v: number) => string): void =>
      this.addSlider('tune', { key, label, min, max, step, text, get: () => this.profile()?.[key] ?? min, set: (v) => { const p = this.profile(); if (p) p[key] = v; } });
    const curve = (v: number): string => (v < 1.05 ? 'Doğrusal' : `Yumuşak (${v.toFixed(1)})`);
    tune('steerDead', 'Direksiyon ölü bölgesi', 0, 0.4, 0.01, pct);
    tune('steerCurve', 'Direksiyon eğrisi', 1, 3, 0.1, curve);
    tune('pedalDead', 'Pedal ölü bölgesi', 0, 0.4, 0.01, pct);
    tune('pedalCurve', 'Pedal eğrisi', 1, 3, 0.1, curve);
    tune('rumble', 'Titreşim', 0, 1, 0.05, (v) => (v === 0 ? 'Kapalı' : pct(v)));

    const axes = q('.set-axes');
    for (const [key, label] of AXES) {
      const row = document.createElement('div');
      row.className = 'set-axis';
      row.innerHTML = `<span>${label}</span><div class="set-bar${key === 'steer' ? ' mid' : ''}"><i></i></div><small></small>
        <button type="button" class="dt-btn" data-learn>Algıla</button><button type="button" class="dt-btn" data-invert>Ters çevir</button>`;
      axes.appendChild(row);
      const learn = row.querySelector<HTMLButtonElement>('[data-learn]')!;
      learn.addEventListener('click', () => this.startLearning(key));
      row.querySelector('[data-invert]')!.addEventListener('click', () => this.invert(key));
      this.axisUi.set(key, { bar: row.querySelector('i')!, src: row.querySelector('small')!, learn });
    }
    const grid = q('.set-buttons');
    for (const a of PAD_ACTIONS) {
      const row = document.createElement('div');
      row.innerHTML = `<span>${ACTION_LABELS[a]}</span><button type="button" class="dt-btn"></button>`;
      grid.appendChild(row);
      const btn = row.querySelector('button')!;
      btn.addEventListener('click', () => this.startAssigning(a));
      this.buttonUi.set(a, btn);
    }

    q('[data-do=close]').addEventListener('click', () => this.close());
    q('[data-do=reset]').addEventListener('click', () => {
      const pad = this.input.pads.active;
      if (pad) this.input.pads.resetProfile(pad);
      this.stopCapture();
      this.refresh();
    });
    this.root.addEventListener('pointerdown', (e) => { if (e.target === this.root) this.close(); });
    this.device.addEventListener('change', () => {
      st.device = this.device.value;
      saveSettings(st);
      this.stopCapture();
    });
    window.addEventListener('keydown', (e) => {
      if (!this.open || e.code !== 'Escape') return;
      if (this.learning || this.assigning) this.stopCapture();
      else this.close();
    });
    document.getElementById('btn-settings')?.addEventListener('click', () => this.toggle());
  }

  toggle(): void {
    // While a button is being assigned, the menu button itself may be the one pressed
    if (this.learning || this.assigning) return;
    if (this.open) this.close();
    else this.show();
  }

  setHard(n: number): void {
    this.input.settings.hard = n;
    saveSettings(this.input.settings);
  }

  setCockpitFov(deg: number): void {
    const st = this.input.settings;
    st.cockpitFov = Math.max(42, Math.min(78, deg));
    saveSettings(st);
  }

  private show(): void {
    this.open = true;
    this.root.classList.remove('hidden');
    this.deviceKey = '';
    this.refresh();
    this.lastTick = performance.now();
    requestAnimationFrame(this.tick);
  }

  private close(): void {
    this.stopCapture();
    this.open = false;
    this.root.classList.add('hidden');
    (document.activeElement as HTMLElement | null)?.blur();
    saveSettings(this.input.settings);
  }

  private profile(): DeviceProfile | null {
    const pad = this.input.pads.active;
    return pad ? this.input.pads.profile(pad) : null;
  }

  private addSlider(box: string, spec: SliderSpec): void {
    const row = document.createElement('label');
    row.className = 'set-row';
    row.innerHTML = `<span>${spec.label}</span><output></output><input type="range" min="${spec.min}" max="${spec.max}" step="${spec.step}">`;
    this.root.querySelector(`[data-box=${box}]`)!.appendChild(row);
    const input = row.querySelector('input')!;
    const out = row.querySelector('output')!;
    input.addEventListener('input', () => {
      spec.set(Number(input.value));
      out.textContent = spec.text(Number(input.value));
    });
    input.addEventListener('change', () => saveSettings(this.input.settings));
    this.sliders.push({ spec, input, out, pad: box === 'tune' });
  }

  private refresh(): void {
    const prof = this.profile();
    for (const s of this.sliders) {
      if (s.pad && !prof) continue;
      s.input.value = String(s.spec.get());
      s.out.textContent = s.spec.text(s.spec.get());
    }
    this.padBox.classList.toggle('hidden', !prof);
    if (!prof) return;
    const standard = this.input.pads.active?.mapping === 'standard';
    for (const [key] of AXES) {
      const s = prof[key];
      const ui = this.axisUi.get(key)!;
      ui.learn.textContent = this.learning === key ? 'Vazgeç' : 'Algıla';
      ui.learn.classList.toggle('active', this.learning === key);
      ui.src.textContent = !s ? 'Atanmadı' : `${s.kind === 'axis' ? 'Eksen' : 'Düğme'} ${s.index}${s.dev ? ' (ayrı aygıt)' : ''}`;
    }
    for (const a of PAD_ACTIONS) {
      const b = prof.buttons[a];
      const btn = this.buttonUi.get(a)!;
      btn.textContent = this.assigning === a ? 'Düğmeye basın…' : b < 0 ? 'Yok' : standard ? STANDARD_BUTTONS[b] ?? `Düğme ${b}` : `Düğme ${b}`;
      btn.classList.toggle('active', this.assigning === a);
    }
  }

  private startLearning(key: AxisKey): void {
    if (this.learning === key) return this.stopCapture();
    this.stopCapture();
    this.learning = key;
    this.traces = [];
    for (const p of this.input.pads.pads()) {
      if (!p?.connected) continue;
      const add = (kind: 'axis' | 'button', index: number, v: number): void => {
        this.traces.push({ dev: p.id, kind, index, start: v, last: v, min: v, max: v, still: 0 });
      };
      p.axes.forEach((v, i) => add('axis', i, v));
      p.buttons.forEach((b, i) => add('button', i, b.value));
    }
    this.refresh();
  }

  private startAssigning(a: PadAction): void {
    const again = this.assigning === a;
    this.stopCapture();
    const prof = this.profile();
    if (again && prof) {
      // A second click clears the assignment
      prof.buttons[a] = -1;
      saveSettings(this.input.settings);
    } else {
      this.assigning = a;
      this.held = Array.from(this.input.pads.active?.buttons ?? [], (b) => b.pressed);
    }
    this.refresh();
  }

  private stopCapture(): void {
    this.learning = null;
    this.assigning = null;
    this.refresh();
  }

  private invert(key: AxisKey): void {
    const s = this.profile()?.[key];
    if (!s) return;
    if (key === 'steer') s.full = 2 * s.rest - s.full;
    else [s.rest, s.full] = [s.full, s.rest];
    saveSettings(this.input.settings);
  }

  private learnStep(dtMs: number): void {
    const key = this.learning!;
    const pads = this.input.pads.pads();
    let best: Trace | null = null;
    let travel = 0.45;
    for (const t of this.traces) {
      const pad = pads.find((p) => p?.connected && p.id === t.dev);
      const v = t.kind === 'axis' ? pad?.axes[t.index] : pad?.buttons[t.index]?.value;
      if (v === undefined) continue;
      if (t.kind === 'axis' && t.last === 0 && t.min === 0 && t.max === 0 && Math.abs(v) > 0.5) {
        // The first real report of an axis that read 0 until it was touched: this is where it rests
        t.start = t.min = t.max = v;
      }
      t.still = Math.abs(v - t.last) > 0.015 ? 0 : t.still + dtMs;
      t.last = v;
      t.min = Math.min(t.min, v);
      t.max = Math.max(t.max, v);
      const away = Math.max(t.max - t.start, t.start - t.min);
      if (away > travel && Math.abs(v - t.start) < away * 0.35 && t.still > 250) {
        best = t;
        travel = away;
      }
    }
    const prof = this.profile();
    if (!best || !prof) return;
    const full = best.max - best.start > best.start - best.min ? best.max : best.min;
    let rest = best.last;
    if (key === 'steer' && Math.abs(rest) < 0.15) rest = 0;
    const own = this.input.pads.active?.id === best.dev;
    const src: AxisSource = { dev: own ? '' : best.dev, kind: best.kind, index: best.index, rest, full };
    prof[key] = src;
    // From now on this is the device to drive with, whichever other one is touched
    if (this.input.pads.active) this.input.settings.device = this.input.pads.active.id;
    saveSettings(this.input.settings);
    this.stopCapture();
  }

  private assignStep(): void {
    const pad = this.input.pads.active;
    const prof = this.profile();
    if (!pad || !prof) return this.stopCapture();
    for (let i = 0; i < pad.buttons.length; i++) {
      const on = pad.buttons[i].pressed;
      if (on && !this.held[i]) {
        for (const a of PAD_ACTIONS) if (prof.buttons[a] === i) prof.buttons[a] = -1;
        prof.buttons[this.assigning!] = i;
        saveSettings(this.input.settings);
        return this.stopCapture();
      }
      this.held[i] = on;
    }
  }

  private readonly tick = (): void => {
    if (!this.open) return;
    const now = performance.now();
    const dt = Math.min(100, now - this.lastTick);
    this.lastTick = now;
    const gp = this.input.pads;

    const list = gp.pads().filter((p): p is Gamepad => Boolean(p?.connected));
    const key = `${gp.active?.id ?? ''}|${list.map((p) => p.id).join('|')}`;
    if (key !== this.deviceKey) {
      this.deviceKey = key;
      this.device.replaceChildren(...list.map((p) => new Option(p.id.replace(/\s*\((STANDARD GAMEPAD )?Vendor.*$/i, '') || p.id, p.id, false, p.id === gp.active?.id)));
      this.device.classList.toggle('hidden', list.length === 0);
      this.refresh();
    }
    if (this.learning) this.learnStep(dt);
    if (this.assigning) this.assignStep();

    const prof = this.profile();
    const hint = this.learning
      ? AXES.find((a) => a[0] === this.learning)![2]
      : this.assigning
        ? 'Atanacak düğmeye basın. Atamayı silmek için aynı satıra tekrar tıklayın.'
        : !prof
          ? 'Bağlı aygıt yok. Kolu veya direksiyonu takın ve bir düğmesine basın.'
          : !prof.throttle || !prof.brake
            ? 'Pedallar henüz atanmadı: Gaz ve Fren satırlarında "Algıla"ya basın.'
            : '';
    if (this.note.textContent !== hint) this.note.textContent = hint;
    if (prof) {
      this.axisUi.get('steer')!.bar.style.transform = `translateX(${-gp.steer * 50}%)`;
      this.axisUi.get('throttle')!.bar.style.transform = `scaleX(${gp.throttle})`;
      this.axisUi.get('brake')!.bar.style.transform = `scaleX(${gp.brake})`;
    }
    requestAnimationFrame(this.tick);
  };
}
