import { ControlInput } from '../physics/vehiclePhysics';
import { DriveMode } from '../vehicles/specs';
import { ControlSettings, loadSettings, PadAction } from './controlSettings';
import { GamepadInput } from './gamepadInput';

export interface InputCallbacks {
  onDriveMode: (mode: DriveMode) => void;
  onToggleRearLock: () => void;
  onToggleFrontLock: () => void;
  onToggleHdc: () => void;
  onToggleTcs: () => void;
  /** D, S (where the lever has one), manual, and round again */
  onLever: () => void;
  onShiftUp: () => void;
  onShiftDown: () => void;
  onWinchAction: () => void;
  onWinchSwitchHook: () => void;
  onWinchRelease: () => void;
  onCycleCamera: () => void;
  onToggleLights: () => void;
  onToggleXRay: () => void;
  onCycleSlowMo: () => void;
  onHorn: () => void;
  onRecover: () => void;
  onOrbitDelta: (dx: number, dy: number) => void;
  onAnyUserInteraction: () => void;
  /** Buttons of a pad or wheel, except the hand brake, which is read as a state. */
  onPadAction: (action: PadAction) => void;
  onToggleHud: () => void;
  onToggleSettings: () => void;
  onToggleWork: () => void;
  onToggleMap: () => void;
  onPhoto: () => void;
  onPsiStep: (delta: number) => void;
}

/** Moves a pedal or the wheel towards its target at a limited speed, as a foot or a hand would. */
function approach(v: number, target: number, up: number, down: number, dt: number): number {
  const rate = Math.abs(target) > Math.abs(v) && target * v >= 0 ? up : down;
  const d = target - v;
  return Math.abs(d) <= rate * dt ? target : v + Math.sign(d) * rate * dt;
}

export class InputManager {
  private keys = new Set<string>();
  private touchThrottle = 0;
  private touchBrake = 0;
  private touchSteerSlider = 0;
  private touchLeftBtn = false;
  private touchRightBtn = false;
  private touchHandbrake = false;

  private orbitPointerId: number | null = null;
  private orbitLastX = 0;
  private orbitLastY = 0;
  private touchResetFns: Array<() => void> = [];

  readonly settings: ControlSettings = loadSettings();
  readonly pads: GamepadInput;
  // Keys and touch buttons are on or off; these follow them with a ramp
  private rampGas = 0;
  private rampBrake = 0;
  private rampSteer = 0;
  private lastSample = 0;
  private readonly out: ControlInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };

  readonly isTouchDevice: boolean;
  touchControlsVisible: boolean;

  get isOrbiting(): boolean {
    return this.orbitPointerId !== null;
  }

  constructor(private canvas: HTMLCanvasElement, private cb: InputCallbacks) {
    this.pads = new GamepadInput(this.settings, (a) => {
      this.cb.onAnyUserInteraction();
      this.cb.onPadAction(a);
    });
    this.isTouchDevice =
      window.matchMedia('(pointer: coarse)').matches ||
      'ontouchstart' in window ||
      navigator.maxTouchPoints > 0;
    this.touchControlsVisible = this.isTouchDevice;

    this.bindKeyboard();
    this.bindCanvasOrbit();
    this.bindTouchControls();
    this.bindWindowLifecycle();
    this.syncTouchVisibility();
  }

  toggleTouchControls(): boolean {
    this.touchControlsVisible = !this.touchControlsVisible;
    this.resetTouchState();
    this.syncTouchVisibility();
    return this.touchControlsVisible;
  }

  private resetTouchState(): void {
    this.touchThrottle = 0;
    this.touchBrake = 0;
    this.touchSteerSlider = 0;
    this.touchLeftBtn = false;
    this.touchRightBtn = false;
    this.touchHandbrake = false;
    for (let i = 0; i < this.touchResetFns.length; i++) {
      this.touchResetFns[i]();
    }
  }

  private resetAllInputs(): void {
    this.keys.clear();
    this.orbitPointerId = null;
    this.rampGas = this.rampBrake = this.rampSteer = 0;
    this.resetTouchState();
  }

  private bindWindowLifecycle(): void {
    window.addEventListener('blur', () => {
      this.resetAllInputs();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.resetAllInputs();
      }
    });
  }

  private syncTouchVisibility(): void {
    const el = document.getElementById('touch-controls');
    const btn = document.getElementById('btn-touch-toggle');
    if (el) el.classList.toggle('hidden', !this.touchControlsVisible);
    if (btn) btn.classList.toggle('active', this.touchControlsVisible);
  }

  private bindKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      const target = e.target as HTMLElement | null;
      if (target) {
        if (target instanceof HTMLTextAreaElement || target.isContentEditable) return;
        if (target instanceof HTMLInputElement) {
          const inputType = target.type.toLowerCase();
          if (
            inputType === 'text' ||
            inputType === 'search' ||
            inputType === 'email' ||
            inputType === 'number' ||
            inputType === 'password' ||
            inputType === 'url' ||
            inputType === 'tel'
          ) {
            return;
          }
        }
      }
      this.cb.onAnyUserInteraction();
      const code = e.code;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
        e.preventDefault();
      }
      if (!this.keys.has(code)) {
        this.keys.add(code);
        switch (code) {
          case 'Digit1': this.cb.onDriveMode('2H'); break;
          case 'Digit2': this.cb.onDriveMode('4A'); break;
          case 'Digit3': this.cb.onDriveMode('4H'); break;
          case 'Digit4': this.cb.onDriveMode('4L'); break;
          case 'KeyR': this.cb.onToggleRearLock(); break;
          case 'KeyF': this.cb.onToggleFrontLock(); break;
          case 'KeyH': this.cb.onToggleHdc(); break;
          case 'KeyY': this.cb.onToggleTcs(); break;
          case 'Digit0': this.cb.onLever(); break;
          case 'KeyE': this.cb.onShiftUp(); break;
          case 'KeyQ': this.cb.onShiftDown(); break;
          case 'KeyV': this.cb.onWinchAction(); break;
          case 'KeyN': this.cb.onWinchSwitchHook(); break;
          case 'KeyG': this.cb.onWinchRelease(); break;
          case 'KeyC': this.cb.onCycleCamera(); break;
          case 'KeyL': this.cb.onToggleLights(); break;
          case 'KeyX': this.cb.onToggleXRay(); break;
          case 'KeyT': this.cb.onCycleSlowMo(); break;
          case 'KeyB': this.cb.onHorn(); break;
          case 'Backspace': this.cb.onRecover(); break;
          case 'KeyU': this.cb.onToggleHud(); break;
          case 'KeyP': this.cb.onPhoto(); break;
          case 'KeyJ': this.cb.onToggleWork(); break;
          case 'KeyM': this.cb.onToggleMap(); break;
          case 'KeyO': this.cb.onToggleSettings(); break;
          case 'BracketLeft': this.cb.onPsiStep(-1); break;
          case 'BracketRight': this.cb.onPsiStep(1); break;
        }
      } else if (e.repeat && (code === 'BracketLeft' || code === 'BracketRight')) {
        this.cb.onPsiStep(code === 'BracketLeft' ? -1 : 1);
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
  }

  /**
   * A mouse stops at the edge of the screen, and the view with it. During a longer drag the pointer is therefore taken
   * away (it comes back where it was), and one can turn round and round.
   */
  private bindCanvasOrbit(): void {
    let travelled = 0, asked = false;
    const locked = (): boolean => document.pointerLockElement === this.canvas;
    const hold = (): void => {
      asked = true;
      // Older browsers return nothing; a refusal leaves the ordinary drag
      try { void (this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined)?.catch?.(() => { asked = false; }); } catch { asked = false; }
    };
    const release = (): void => {
      this.orbitPointerId = null;
      if (locked()) document.exitPointerLock();
    };
    document.addEventListener('pointerlockchange', () => {
      // Granted only after the button was let go, or taken away with Esc
      if (locked() && this.orbitPointerId === null) document.exitPointerLock();
      else if (!locked()) this.orbitPointerId = null;
    });
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      this.cb.onAnyUserInteraction();
      if (this.orbitPointerId !== null) return;
      this.orbitPointerId = e.pointerId;
      this.orbitLastX = e.clientX;
      this.orbitLastY = e.clientY;
      travelled = 0;
      asked = false;
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer cannot be captured
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.orbitPointerId) return;
      if (e.pointerType === 'mouse' && e.buttons === 0) {
        release();
        return;
      }
      const dx = locked() ? e.movementX : e.clientX - this.orbitLastX;
      const dy = locked() ? e.movementY : e.clientY - this.orbitLastY;
      if (e.pointerType === 'mouse' && !asked && (travelled += Math.abs(dx)) > 200) hold();
      this.orbitLastX = e.clientX;
      this.orbitLastY = e.clientY;
      this.cb.onOrbitDelta(dx, dy);
    });

    const endOrbit = (e: PointerEvent) => {
      if (e.pointerId === this.orbitPointerId) release();
    };
    window.addEventListener('pointerup', endOrbit);
    window.addEventListener('pointercancel', endOrbit);
    this.canvas.addEventListener('lostpointercapture', (e) => {
      // Taking the pointer away ends the capture, not the drag
      if (!asked) endOrbit(e);
    });
  }

  private bindTouchControls(): void {
    // Progressive Steer Slider
    const track = document.querySelector('.steer-track') as HTMLElement | null;
    const knob = document.getElementById('steer-knob');
    if (track && knob) {
      let sliderPtr: number | null = null;
      const updateSlider = (clientX: number) => {
        const rect = track.getBoundingClientRect();
        if (rect.width < 1) return;
        const rel = ((clientX - rect.left) / rect.width) * 2 - 1; // -1 (left) .. +1 (right)
        const clamped = Math.max(-1, Math.min(1, rel));
        // Physics steer: +1 = left, -1 = right
        this.touchSteerSlider = -clamped;
        const maxOffset = Math.max(0, (rect.width - 56) * 0.5);
        knob.style.transform = `translateX(${clamped * maxOffset}px)`;
      };

      const clearSlider = () => {
        sliderPtr = null;
        this.touchSteerSlider = 0;
        knob.style.transform = 'translateX(0px)';
      };
      this.touchResetFns.push(clearSlider);

      track.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        if (sliderPtr !== null) return;
        this.cb.onAnyUserInteraction();
        sliderPtr = e.pointerId;
        try {
          track.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if pointer cannot be captured
        }
        updateSlider(e.clientX);
      });
      track.addEventListener('pointermove', (e) => {
        if (e.pointerId !== sliderPtr) return;
        e.stopPropagation();
        e.preventDefault();
        updateSlider(e.clientX);
      });
      const resetSlider = (e: PointerEvent) => {
        if (e.pointerId !== sliderPtr) return;
        clearSlider();
      };
      track.addEventListener('pointerup', resetSlider);
      track.addEventListener('pointercancel', resetSlider);
      track.addEventListener('lostpointercapture', resetSlider);
    }

    const bindHoldBtn = (id: string, onChange: (pressed: boolean) => void) => {
      const el = document.getElementById(id);
      if (!el) return;
      let activePtr: number | null = null;
      const clearBtn = () => {
        activePtr = null;
        el.classList.remove('pressed');
        onChange(false);
      };
      this.touchResetFns.push(clearBtn);

      el.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        if (activePtr !== null) return;
        this.cb.onAnyUserInteraction();
        activePtr = e.pointerId;
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if pointer cannot be captured
        }
        el.classList.add('pressed');
        onChange(true);
      });
      const release = (e: PointerEvent) => {
        if (e.pointerId !== activePtr) return;
        clearBtn();
      };
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
      el.addEventListener('lostpointercapture', release);
    };

    bindHoldBtn('t-left', (p) => { this.touchLeftBtn = p; });
    bindHoldBtn('t-right', (p) => { this.touchRightBtn = p; });
    bindHoldBtn('t-gas', (p) => { this.touchThrottle = p ? 1 : 0; });
    bindHoldBtn('t-brake', (p) => { this.touchBrake = p ? 1 : 0; });
    bindHoldBtn('t-handbrake', (p) => { this.touchHandbrake = p; });
  }

  /** Driving input for this frame. Not called while a menu is open, after which every ramp starts from rest. */
  sample(): ControlInput {
    const now = performance.now();
    const gap = (now - this.lastSample) / 1000;
    this.lastSample = now;
    if (gap > 0.25) this.rampGas = this.rampBrake = this.rampSteer = 0;
    const dt = Math.min(0.05, gap);

    const k = this.keys;
    const gas = k.has('KeyW') || k.has('ArrowUp') ? 1 : this.touchThrottle;
    const brake = k.has('KeyS') || k.has('ArrowDown') ? 1 : this.touchBrake;
    let steer = 0;
    if (k.has('KeyA') || k.has('ArrowLeft') || this.touchLeftBtn) steer += 1;
    if (k.has('KeyD') || k.has('ArrowRight') || this.touchRightBtn) steer -= 1;

    // Slow to press, quick to lift: a tap gives a little, letting go is immediate. The steering box has its own speed
    // limit in the physics, so the hand is quicker than the wheels
    const ps = this.settings.keyPedal;
    this.rampGas = approach(this.rampGas, gas, 1.9 * ps, 9, dt);
    this.rampBrake = approach(this.rampBrake, brake, 2.8 * ps, 12, dt);
    this.rampSteer = approach(this.rampSteer, steer, 3.2 * this.settings.keySteer, 9, dt);

    const p = this.pads;
    p.poll(true);
    const o = this.out;
    o.throttle = Math.max(this.rampGas, p.throttle);
    o.brake = Math.max(this.rampBrake, p.brake);
    o.steer = Math.abs(this.touchSteerSlider) > 0.02 ? this.touchSteerSlider : this.rampSteer;
    if (Math.abs(p.steer) > Math.abs(o.steer)) o.steer = p.steer;
    o.steer = Math.max(-1, Math.min(1, o.steer));
    o.handbrake = k.has('Space') || this.touchHandbrake || p.handbrake;
    return o;
  }
}
