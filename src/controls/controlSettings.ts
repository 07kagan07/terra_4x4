/** Player preferences for controls and the cockpit, kept in localStorage. */

/** One analogue control: which device part it reads and the raw values at rest and at full travel. */
export interface AxisSource {
  /** Gamepad id, or '' for whichever device is in use (pedals may be a separate USB device). */
  dev: string;
  kind: 'axis' | 'button';
  index: number;
  rest: number;
  full: number;
}

export const PAD_ACTIONS = [
  'camera', 'shiftUp', 'shiftDown', 'modeUp', 'modeDown', 'rearLock', 'frontLock', 'hdc',
  'winch', 'winchRelease', 'lights', 'horn', 'handbrake', 'recover', 'hud', 'settings', 'radio'
] as const;
export type PadAction = (typeof PAD_ACTIONS)[number];

export interface DeviceProfile {
  /** `full` is the reading at full left lock. */
  steer: AxisSource | null;
  throttle: AxisSource | null;
  brake: AxisSource | null;
  steerDead: number;
  steerCurve: number;
  pedalDead: number;
  pedalCurve: number;
  rumble: number;
  buttons: Record<PadAction, number>;
}

export interface ControlSettings {
  /** 0 = fixed to the cab, 1 = full */
  headMotion: number;
  /** 0..1.5, 1 = as designed */
  soundLevel: number;
  engineLevel: number;
  radioLevel: number;
  cockpitFov: number;
  /** how easily half shafts break: 0 = never, 1 = as built, 2 = twice as easily */
  axleWear: number;
  /** fuel, tyres and engine: 0 = off, 1 = realistic, 2 = delicate */
  damage: number;
  /** How hard the regions are: 0, 1 or 2 (see game/hardness.ts) */
  hard: number;
  /** Cars in town: 0 none, 1 usual */
  traffic: number;
  /** speed of keyboard and touch steering and pedals, 1 = normal */
  keySteer: number;
  keyPedal: number;
  /** Gamepad id to drive with, '' = whichever was used last */
  device: string;
  devices: Record<string, DeviceProfile>;
}

const KEY = 'terra_controls_v1';

const DEFAULTS: ControlSettings = { headMotion: 0.6, soundLevel: 1, engineLevel: 1, radioLevel: 1, cockpitFov: 58, axleWear: 1, damage: 1, hard: 1, traffic: 1, keySteer: 1, keyPedal: 1, device: '', devices: {} };

const axis = (index: number, rest: number, full: number): AxisSource => ({ dev: '', kind: 'axis', index, rest, full });
const trigger = (index: number): AxisSource => ({ dev: '', kind: 'button', index, rest: 0, full: 1 });

/** Xbox-style pads have a standard layout. Anything else is treated as a wheel whose pedals must be assigned once. */
export function defaultProfile(standard: boolean): DeviceProfile {
  const none = Object.fromEntries(PAD_ACTIONS.map((a) => [a, -1])) as Record<PadAction, number>;
  return standard
    ? {
        steer: axis(0, 0, -1), throttle: trigger(7), brake: trigger(6),
        steerDead: 0.10, steerCurve: 1.7, pedalDead: 0.04, pedalCurve: 1.3, rumble: 0.7,
        buttons: {
          handbrake: 0, horn: 1, winch: 2, camera: 3, shiftDown: 4, shiftUp: 5, recover: 8, settings: 9,
          hdc: 10, winchRelease: 11, modeUp: 12, modeDown: 13, lights: 14, rearLock: 15, frontLock: -1, hud: -1, radio: -1
        }
      }
    : {
        steer: axis(0, 0, -1), throttle: null, brake: null,
        steerDead: 0.01, steerCurve: 1.0, pedalDead: 0.03, pedalCurve: 1.0, rumble: 0.7,
        buttons: { ...none, shiftUp: 4, shiftDown: 5 }
      };
}

const num = (v: unknown, lo: number, hi: number, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;

function readSource(v: unknown, d: AxisSource | null): AxisSource | null {
  if (v === null) return null;
  const s = v as Partial<AxisSource> | undefined;
  if (!s || typeof s !== 'object' || !Number.isInteger(s.index)) return d;
  const rest = num(s.rest, -1, 1, 0);
  const full = num(s.full, -1, 1, 1);
  if (Math.abs(full - rest) < 0.2) return d;
  return { dev: typeof s.dev === 'string' ? s.dev : '', kind: s.kind === 'button' ? 'button' : 'axis', index: num(s.index, 0, 63, 0), rest, full };
}

/** Stored values come from older versions or hand edits: everything is checked and falls back on its own. */
function readProfile(v: unknown): DeviceProfile {
  const p = (v ?? {}) as Partial<DeviceProfile>;
  const d = defaultProfile(false);
  const buttons = { ...d.buttons };
  for (const a of PAD_ACTIONS) buttons[a] = Math.round(num(p.buttons?.[a], -1, 63, d.buttons[a]));
  return {
    steer: readSource(p.steer, d.steer),
    throttle: readSource(p.throttle, null),
    brake: readSource(p.brake, null),
    steerDead: num(p.steerDead, 0, 0.4, d.steerDead),
    steerCurve: num(p.steerCurve, 1, 3, d.steerCurve),
    pedalDead: num(p.pedalDead, 0, 0.4, d.pedalDead),
    pedalCurve: num(p.pedalCurve, 1, 3, d.pedalCurve),
    rumble: num(p.rumble, 0, 1, d.rumble),
    buttons
  };
}

export function loadSettings(): ControlSettings {
  let raw: Partial<ControlSettings> = {};
  try {
    raw = (JSON.parse(window.localStorage.getItem(KEY) ?? '{}') ?? {}) as Partial<ControlSettings>;
  } catch {
    // No storage or damaged content: start from the defaults
  }
  const devices: Record<string, DeviceProfile> = {};
  if (raw.devices && typeof raw.devices === 'object') for (const [id, p] of Object.entries(raw.devices)) devices[id] = readProfile(p);
  return {
    headMotion: num(raw.headMotion, 0, 1, DEFAULTS.headMotion),
    soundLevel: num(raw.soundLevel, 0, 1.5, DEFAULTS.soundLevel),
    engineLevel: num(raw.engineLevel, 0, 1.5, DEFAULTS.engineLevel),
    radioLevel: num(raw.radioLevel, 0, 1.5, DEFAULTS.radioLevel),
    cockpitFov: num(raw.cockpitFov, 42, 78, DEFAULTS.cockpitFov),
    axleWear: num(raw.axleWear, 0, 2, DEFAULTS.axleWear),
    damage: num(raw.damage, 0, 2, DEFAULTS.damage),
    hard: Math.round(num(raw.hard, 0, 2, DEFAULTS.hard)),
    traffic: num(raw.traffic, 0, 1, DEFAULTS.traffic),
    keySteer: num(raw.keySteer, 0.4, 2, DEFAULTS.keySteer),
    keyPedal: num(raw.keyPedal, 0.4, 2, DEFAULTS.keyPedal),
    device: typeof raw.device === 'string' ? raw.device : '',
    devices
  };
}

export function saveSettings(s: ControlSettings): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Private windows may refuse; the settings then last for the session
  }
}
