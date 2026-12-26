import type { VehiclePhysics } from '../physics/vehiclePhysics';
import { AxisSource, ControlSettings, DeviceProfile, defaultProfile, PAD_ACTIONS, PadAction, saveSettings } from './controlSettings';

type RumblePad = Gamepad & {
  vibrationActuator?: { playEffect?: (type: string, params: object) => Promise<unknown> } | null;
};

/** Dead zone first, then the curve, so that travel starts from zero right behind the dead zone. */
export function shape(v: number, dead: number, curve: number): number {
  const a = Math.abs(v);
  if (a <= dead) return 0;
  return Math.sign(v) * Math.min(1, (a - dead) / (1 - dead)) ** curve;
}

/** Reads pads, wheels and pedals through the Gamepad API and turns them into driving input. */
export class GamepadInput {
  throttle = 0;
  brake = 0;
  steer = 0;
  handbrake = false;
  /** push to talk */
  radio = false;
  /** right stick, for looking around: -1..1, right and down positive */
  lookX = 0;
  lookY = 0;
  /** Device last touched. */
  active: Gamepad | null = null;

  private readonly down = new Map<number, boolean[]>();
  /** Pedal axes seen at rest. Browsers report 0 until an axis first moves, which on a wheel means half throttle. */
  private readonly armed = new Set<string>();
  private lastPoll = 0;
  private rumbleNext = 0;
  private rumbling = false;
  private readonly prevComp = [0, 0, 0, 0];
  private readonly effect = { startDelay: 0, duration: 140, strongMagnitude: 0, weakMagnitude: 0 };
  private readonly swallow = (): void => {};

  constructor(private readonly settings: ControlSettings, private readonly onAction: (a: PadAction) => void) {}

  profile(pad: Gamepad): DeviceProfile {
    let p = this.settings.devices[pad.id];
    if (!p) p = this.settings.devices[pad.id] = defaultProfile(pad.mapping === 'standard');
    return p;
  }

  resetProfile(pad: Gamepad): void {
    this.settings.devices[pad.id] = defaultProfile(pad.mapping === 'standard');
    this.armed.clear();
    saveSettings(this.settings);
  }

  pads(): ReadonlyArray<Gamepad | null> {
    return navigator.getGamepads ? navigator.getGamepads() : [];
  }

  /** 0..1 along the calibrated travel (steering: -1..1 around the centre), or null while there is nothing to read. */
  read(s: AxisSource | null, pads: ReadonlyArray<Gamepad | null>, centred: boolean): number | null {
    if (!s) return null;
    let pad: Gamepad | null = null;
    if (s.dev) for (const p of pads) { if (p && p.connected && p.id === s.dev) { pad = p; break; } }
    if (!s.dev) pad = this.active;
    if (!pad) return null;
    const raw = s.kind === 'button' ? pad.buttons[s.index]?.value : pad.axes[s.index];
    if (raw === undefined) return null;
    const t = (raw - s.rest) / (s.full - s.rest);
    if (centred) return Math.max(-1, Math.min(1, t));
    if (s.kind === 'axis' && Math.abs(s.rest) > 0.5) {
      const key = `${pad.id}#${s.index}`;
      if (!this.armed.has(key)) {
        if (Math.abs(t) > 0.12) return 0;
        this.armed.add(key);
      }
    }
    return Math.max(0, Math.min(1, t));
  }

  /** Call once per frame. With `act` false the buttons only update their memory (menus are open). */
  poll(act: boolean): void {
    const now = performance.now();
    // After a pause a button that is still held is not a new press
    const fresh = now - this.lastPoll > 250;
    this.lastPoll = now;
    this.throttle = this.brake = this.steer = this.lookX = this.lookY = 0;
    this.handbrake = this.radio = false;
    const pads = this.pads();
    let first: Gamepad | null = null;
    let current: Gamepad | null = null;
    let chosen: Gamepad | null = null;
    for (const p of pads) {
      if (!p || !p.connected) continue;
      first ??= p;
      if (this.active && p.index === this.active.index && p.id === this.active.id) current = p;
      let was = this.down.get(p.index);
      if (!was || was.length !== p.buttons.length) {
        was = Array.from(p.buttons, (b) => b.pressed);
        this.down.set(p.index, was);
      }
      const prof = this.profile(p);
      for (let i = 0; i < was.length; i++) {
        const on = p.buttons[i].pressed;
        if (on && !was[i] && !fresh) {
          current = p;
          if (act) for (const a of PAD_ACTIONS) if (prof.buttons[a] === i) this.onAction(a);
        }
        was[i] = on;
      }
      // Only pads take over by their stick: an idle pedal set rests at full deflection
      if (current !== p && p.mapping === 'standard' && Math.abs(p.axes[0] ?? 0) > 0.6) current = p;
      if (this.settings.device && p.id === this.settings.device) chosen = p;
    }
    // A new object every poll in some browsers, so never keep the old one
    this.active = chosen ?? current ?? first;
    const pad = this.active;
    if (!pad) return;
    const prof = this.profile(pad);
    this.steer = shape(this.read(prof.steer, pads, true) ?? 0, prof.steerDead, prof.steerCurve);
    this.throttle = shape(this.read(prof.throttle, pads, false) ?? 0, prof.pedalDead, prof.pedalCurve);
    this.brake = shape(this.read(prof.brake, pads, false) ?? 0, prof.pedalDead, prof.pedalCurve);
    this.handbrake = pad.buttons[prof.buttons.handbrake]?.pressed ?? false;
    this.radio = act && (pad.buttons[prof.buttons.radio]?.pressed ?? false);
    if (pad.mapping === 'standard') {
      this.lookX = shape(pad.axes[2] ?? 0, 0.15, 1.6);
      this.lookY = shape(pad.axes[3] ?? 0, 0.15, 1.6);
    }
  }

  /** Suspension hits, wheels spinning and knocks, sent at most eight times a second. `impact` is in m/s. */
  rumble(phys: VehiclePhysics, impact: number, active: boolean): void {
    const pad = this.active as RumblePad | null;
    const act = pad?.vibrationActuator;
    if (!pad || !act?.playEffect) return;
    let strong = Math.min(1, impact * 0.22);
    let weak = 0;
    for (let i = 0; i < 4; i++) {
      const w = phys.wheels[i];
      const d = Math.abs(w.compression - this.prevComp[i]);
      this.prevComp[i] = w.compression;
      strong = Math.max(strong, Math.min(0.8, Math.max(0, d - 0.006) * 28));
      if (w.grounded) weak = Math.max(weak, Math.min(0.55, Math.max(0, Math.abs(w.slipRatio) - 0.25) * 0.7));
    }
    // Heavy steering and the pump of the ABS
    weak = Math.max(weak, phys.absActive ? 0.45 : 0, phys.steerLoad > 0.5 && Math.abs(phys.speedKmh) > 0.5 ? (phys.steerLoad - 0.5) * 0.4 : 0);
    const e = this.effect;
    e.strongMagnitude = Math.max(e.strongMagnitude, strong);
    e.weakMagnitude = Math.max(e.weakMagnitude, weak);
    const now = performance.now();
    if (now < this.rumbleNext) return;
    this.rumbleNext = now + 120;
    const k = active ? this.profile(pad).rumble : 0;
    e.strongMagnitude *= k;
    e.weakMagnitude *= k;
    const on = e.strongMagnitude > 0.04 || e.weakMagnitude > 0.04;
    if (on || this.rumbling) act.playEffect('dual-rumble', e).catch(this.swallow);
    this.rumbling = on;
    e.strongMagnitude = e.weakMagnitude = 0;
  }
}
