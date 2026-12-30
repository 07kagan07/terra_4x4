import * as THREE from 'three';
import { CameraRig, CHASE_PITCH, HIGH_PITCH } from '../controls/cameraRig';
import type { GameWorld } from '../world/worldTypes';
import { clock } from './trailRun';

export interface Watched {
  id: string; name: string; color: string;
  position: THREE.Vector3; quaternion: THREE.Quaternion; velocity: THREE.Vector3;
  /** On a course: metres done, seconds, at the finish */
  run: { s: number; time: number; done: boolean } | null;
}
interface Deps {
  friends: () => Watched[];
  world: () => GameWorld;
  /** Length of the course being driven (m), null elsewhere */
  length: () => number | null;
  stream: (p: THREE.Vector3) => void;
  say: (text: string) => void;
  /** Back at the own truck */
  done: () => void;
}
const CUT = 0.32, TWO_PI = Math.PI * 2;

/** Rides along behind a friend's truck, for those who are at the finish already. */
export class Spectator {
  on = false;
  id: string | null = null;
  readonly focus = new THREE.Vector3();
  /** Height of the camera, as chosen last */
  high = false;
  private readonly rig = new CameraRig();
  private yaw = 0;
  private pitch = CHASE_PITCH;
  private idle = 0;
  /** Seconds until the picture changes, while it is dark; `next` = null goes back to the own truck */
  private cut = 0;
  private next: string | null = null;
  private wasDone = false;
  private linger = 0;
  private ui = 0;
  private readonly look = { yaw: 0, pitch: 0, stickX: 0, stickY: 0 };
  private readonly fwd = new THREE.Vector3();
  private readonly box = document.createElement('div');
  private readonly name: HTMLElement;
  private readonly info: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly steps: HTMLElement[];

  constructor(private readonly d: Deps) {
    this.box.className = 'spect hidden';
    this.box.innerHTML = '<i class="sp-dark"></i><div class="sp-bar"><button type="button" class="dt-btn" data-k="prev" title="Önceki arkadaş">‹</button><div class="sp-who"><b></b><span></span><i><u></u></i></div><button type="button" class="dt-btn" data-k="next" title="Sonraki arkadaş (Tab)">›</button><button type="button" class="dt-btn" data-k="cam" title="Kamera yüksekliği (C)"><svg class="ic"><use href="#i-cam"/></svg></button><button type="button" class="dt-btn sp-back" data-k="back">Aracına dön <kbd>Esc</kbd></button></div>';
    const get = (k: string): HTMLElement => this.box.querySelector(k)!, on = (k: string, f: () => void): HTMLElement => { const b = get(`[data-k=${k}]`); b.addEventListener('click', () => { b.blur(); f(); }); return b; };
    this.name = get('b');
    this.info = get('span');
    this.bar = get('u');
    this.steps = [on('prev', () => this.step(-1)), on('next', () => this.step(1))];
    on('cam', () => this.height());
    on('back', () => this.leave());
    document.getElementById('app')!.appendChild(this.box);
  }

  /** The one to look at: whoever is on the way still, the furthest first */
  private pick(but: string | null = null): Watched | null {
    const l = this.d.friends().filter((f) => f.id !== but);
    return l.sort((a, b) => Number(a.run?.done ?? false) - Number(b.run?.done ?? false) || (b.run?.s ?? 0) - (a.run?.s ?? 0))[0] ?? null;
  }

  open(id: string | null, from: THREE.Vector3): boolean {
    const f = this.d.friends().find((o) => o.id === id) ?? this.pick();
    if (this.on || !f) return false;
    this.on = true;
    this.focus.copy(from);
    this.box.classList.remove('hidden');
    document.body.classList.add('spectate');
    this.go(f.id);
    return true;
  }

  private go(id: string | null): void {
    this.next = id;
    this.cut = CUT;
    this.box.classList.add('dark');
  }

  step(by: number): void {
    const l = this.d.friends(), i = l.findIndex((f) => f.id === (this.cut > 0 ? this.next : this.id));
    if (l.length > 1) this.go(l[(i + by + l.length) % l.length].id);
  }

  height(): void { this.high = !this.high; this.yaw = 0; this.pitch = this.high ? HIGH_PITCH : CHASE_PITCH; }
  leave(): void { if (this.on && !(this.cut > 0 && this.next === null)) this.go(null); }

  orbit(dx: number, dy: number): void {
    this.yaw = Math.atan2(Math.sin(this.yaw - dx * 0.0065), Math.cos(this.yaw - dx * 0.0065));
    this.pitch = Math.max(-0.04, Math.min(1.25, this.pitch + dy * 0.005));
    this.idle = 2.5;
  }
  zoom(d: number): void { this.rig.chaseDist = Math.max(3.4, Math.min(14, this.rig.chaseDist + d * 0.005)); }

  /** Keys while watching; true = used up */
  key(code: string): boolean {
    if (code === 'Escape') this.leave();
    else if (code === 'KeyC') this.height();
    else if (code === 'Tab') { if (this.d.friends().length > 1) this.step(1); else this.leave(); }
    else if (code === 'ArrowLeft' || code === 'KeyA') this.step(-1);
    else if (code === 'ArrowRight' || code === 'KeyD') this.step(1);
    else return false;
    return true;
  }

  /** At once, without the dark moment: something else needs the picture */
  stop(): void {
    if (!this.on) return;
    this.on = false;
    this.id = null;
    this.cut = 0;
    this.box.classList.add('hidden');
    this.box.classList.remove('dark');
    document.body.classList.remove('spectate');
    this.d.done();
  }

  private start(f: Watched, camera: THREE.PerspectiveCamera): void {
    this.id = f.id;
    if (f.position.distanceTo(this.focus) > 40) this.d.stream(f.position);
    this.focus.copy(f.position);
    this.fwd.set(0, 0, 1).applyQuaternion(f.quaternion);
    this.rig.reset(Math.atan2(this.fwd.x, this.fwd.z), f.position.y);
    this.rig.lens(camera, this.rig.fov, 0);
    this.yaw = this.idle = this.ui = 0;
    this.pitch = this.high ? HIGH_PITCH : CHASE_PITCH;
    this.wasDone = f.run?.done ?? false;
    this.linger = 0;
    this.name.textContent = f.name;
    this.bar.style.background = f.color;
    this.box.classList.remove('dark');
  }

  update(dt: number, camera: THREE.PerspectiveCamera, dragging: boolean, stick: { lookX: number; lookY: number }): void {
    if (!this.on) return;
    if (this.cut > 0 && (this.cut -= dt) <= 0) {
      this.cut = 0;
      const f = this.next === null ? null : this.d.friends().find((o) => o.id === this.next) ?? this.pick();
      if (!f) { this.stop(); return; }
      this.start(f, camera);
      dt = 0;
    }
    if (this.id === null) return;
    const f = this.d.friends().find((o) => o.id === this.id);
    if (!f) {
      // Left the room
      if (this.cut <= 0) this.go(this.pick()?.id ?? null);
      return;
    }
    // Put somewhere else: a cut instead of a flight across the map
    if (this.cut <= 0 && dt > 0 && f.position.distanceTo(this.focus) > 40) { this.go(f.id); return; }
    if (f.position.distanceTo(this.focus) > 40) return;
    this.focus.copy(f.position);

    const v = f.velocity.dot(this.fwd.set(0, 0, 1).applyQuaternion(f.quaternion));
    if (dragging) this.idle = 2.5;
    else if (this.idle > 0) this.idle -= dt;
    else {
      const back = Math.exp(-dt * 1.6), rest = this.high ? HIGH_PITCH : CHASE_PITCH;
      this.yaw *= back;
      this.pitch = rest + (this.pitch - rest) * back;
    }
    const l = this.look;
    l.yaw = this.yaw % TWO_PI; l.pitch = this.pitch; l.stickX = stick.lookX; l.stickY = stick.lookY;
    this.rig.high = this.high;
    this.rig.chase(camera, f.position, f.quaternion, { forwardSpeedMs: v }, this.d.world(), l, dt);

    const r = f.run;
    if (r?.done && !this.wasDone) {
      this.wasDone = true;
      this.linger = 4.5;
      this.d.say(`🏁 ${f.name} finişte: ${clock(r.time)}`);
    } else if (this.linger > 0 && (this.linger -= dt) <= 0) {
      // On to the next one who is still out there, or home when all have come in
      const n = this.pick(f.id);
      if (n?.run && !n.run.done) this.go(n.id);
      else { this.d.say('🏁 Herkes finişe ulaştı'); this.leave(); }
    }
    if ((this.ui -= dt) > 0) return;
    this.ui = 0.15;
    const total = this.d.length(), many = this.d.friends().length > 1, km = (m: number): string => (m / 1000).toFixed(1).replace('.', ',');
    this.info.textContent = `${Math.round(Math.abs(v) * 3.6)} km/h${r && total ? r.done ? ` • 🏁 ${clock(r.time)}` : ` • finişe ${km(Math.max(0, total - r.s))} km • ${clock(r.time)}` : ''}`;
    this.bar.parentElement!.hidden = !(r && total);
    if (r && total) this.bar.style.width = `${Math.min(100, (r.s / total) * 100).toFixed(1)}%`;
    for (const b of this.steps) b.hidden = !many;
  }
}
