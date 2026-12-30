import * as THREE from 'three';
import type { GameWorld } from '../world/worldTypes';

export interface Shot { /** What is looked at, and how high above the ground */ at: { x: number; z: number }; up: number; /** Circle around it: from and to (rad), distance, height of the camera */ a: number; b: number; far: number; high: number; closer?: number; who: string; text: string; voice: string; /** Snow on the ground at the beginning and at the end of it, 0..1 */ snow: [number, number];
  /** Another way of filming it: 0..1 through the shot, a wide screen or an upright one; fills in the eye and what it looks at, returns the opening (deg) */
  view?: (k: number, wide: boolean, eye: THREE.Vector3, look: THREE.Vector3) => number;
  /** Moves whoever is in it; `talk` = the line is being spoken. False = the story is over */
  act?: (dt: number, talk: boolean) => boolean;
  /** The film has ended */
  over?: () => void }
interface Deps { speak: (key: string) => Promise<number>; hush: () => void; stream: (p: THREE.Vector3) => void; done: () => void }

/** Snow on the ground when the film is over */
export const DEEP = 0.8;

/** A short film told in the real landscape, with bars, a spoken line and its words */
export class SosFilm {
  on = false;
  readonly focus = new THREE.Vector3();
  private readonly box = document.createElement('div');
  private readonly words: HTMLElement;
  private shots: Shot[] = [];
  private i = -1;
  private t = 0;
  private long = 6;
  /** When the spoken line ends */
  private said = 0;
  private closing = false;
  /** Snow that lay before, and that lies now */
  private base = 0;
  private lying = 0;
  private after = 0;
  private away = 0;
  private world: GameWorld | null = null;
  private readonly from = new THREE.Vector3();
  private readonly look = new THREE.Vector3();

  constructor(private readonly d: Deps) {
    this.box.className = 'sos-film hidden';
    this.box.innerHTML = '<i class="sf-dark"></i><p></p><button type="button" class="dt-btn">Geç ›</button>';
    this.words = this.box.querySelector('p')!;
    this.box.querySelector('button')!.addEventListener('click', () => this.end());
    document.getElementById('app')!.appendChild(this.box);
    window.addEventListener('keydown', (e) => { if (this.on && (e.code === 'Escape' || e.code === 'Enter')) this.end(); });
  }

  /** What the weather has to show now; it jumps only while the picture is black */
  get snow(): { snow: number; hidden: boolean } | null {
    if (!this.on) return null;
    if (this.closing) return { snow: this.t > 0.42 ? this.after : this.lying, hidden: true };
    if (this.i < 0) return { snow: this.base, hidden: this.t > 0.42 };
    const [a, b] = this.shots[this.i].snow, k = Math.min(1, this.t / this.long);
    return { snow: (this.lying = Math.max(this.base, a + (b - a) * k * k * (3 - 2 * k))), hidden: true };
  }

  /** `after` = snow on the ground when it is over; left out = as it was */
  play(world: GameWorld, shots: Shot[], snow: number, after = snow): void {
    this.after = after;
    this.base = this.lying = snow;
    this.closing = false;
    clearTimeout(this.away);
    this.box.classList.remove('out');
    this.world = world;
    this.shots = shots;
    this.on = true;
    this.i = -1;
    this.t = 0;
    this.long = 0.6;
    this.words.textContent = '';
    this.box.classList.remove('hidden');
    this.box.classList.add('dark');
    document.body.classList.add('film');
  }

  private next(): void {
    if (++this.i >= this.shots.length) { this.end(); return; }
    const s = this.shots[this.i], w = this.world!, i = this.i;
    this.focus.set(s.at.x, w.sampleGround(s.at.x, s.at.z).height, s.at.z);
    // The first shot is at the camp, whose ground is there already: laying it anew would stop the picture
    if (i || !s.view) this.d.stream(this.focus);
    this.t = 0;
    this.long = Math.max(5.5, 2.4 + s.text.length * 0.07);
    this.said = this.long - 1.2;
    this.words.innerHTML = `<b>${s.who}</b>${s.text}`;
    this.box.classList.remove('dark');
    void this.d.speak(s.voice).then((sec) => { if (this.on && this.i === i) { this.long = Math.max(this.long, this.t + sec + 0.9); if (sec > 0) this.said = this.t + sec; } });
  }

  update(dt: number, camera: THREE.PerspectiveCamera): void {
    if (!this.on) return;
    this.t += dt;
    // They go on moving while the picture fades
    if (this.closing) { if (this.t > 0.5) this.finish(); else this.shots[this.i]?.act?.(dt, false); return; }
    if (this.t > this.long - 0.45) this.box.classList.add('dark');
    if (this.t > this.long) this.next();
    if (this.closing) return;
    const s = this.shots[Math.max(0, this.i)], w = this.world!;
    if (!this.on || this.i < 0) return;
    if (s.act && !s.act(dt, this.t > 0.25 && this.t < this.said)) { this.end(); return; }
    const k = Math.min(1, this.t / this.long);
    if (s.view) { this.lens(camera, s.view(k, camera.aspect > 1, this.from, this.look)); camera.position.copy(this.from); camera.lookAt(this.look); return; }
    const a = s.a + (s.b - s.a) * k, r = s.far * (1 - (s.closer ?? 0) * k), x = s.at.x + Math.sin(a) * r, z = s.at.z + Math.cos(a) * r;
    this.from.set(x, Math.max(this.focus.y + s.high, w.sampleGround(x, z).height + 2.4), z);
    camera.position.copy(this.from);
    camera.lookAt(this.focus.x, this.focus.y + s.up, this.focus.z);
    this.lens(camera, 42);
  }
  private lens(camera: THREE.PerspectiveCamera, fov: number): void { if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); } }

  end(): void {
    if (!this.on || this.closing) return;
    // A moment of black, in which the camera and the snow change
    this.closing = true;
    this.t = this.i >= this.shots.length ? 0.43 : 0;
    this.box.classList.add('dark');
    this.d.hush();
  }

  private finish(): void {
    this.on = false;
    this.box.classList.add('out');
    this.box.classList.remove('dark');
    this.away = window.setTimeout(() => this.box.classList.add('hidden'), 900);
    document.body.classList.remove('film');
    for (const s of this.shots) s.over?.();
    this.shots = [];
    this.d.done();
  }
}
