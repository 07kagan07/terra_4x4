import * as THREE from 'three';

interface Deps {
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  truck: () => THREE.Vector3;
  ground: (x: number, z: number) => number;
  /** The picture is shared by everybody in a room, so time only stands still alone */
  online: () => boolean;
}

/** Free camera around the truck; the game stands still while the player is alone. */
export class PhotoMode {
  open = false;
  private yaw = 0;
  private pitch = 0;
  private roll = 0;
  private fov = 40;
  private fovBefore = 44;
  private readonly keys = new Set<string>();
  private readonly pos = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly bar = document.createElement('div');
  private readonly flash = document.createElement('div');
  private drag: number | null = null;

  constructor(private readonly d: Deps) {
    this.bar.className = 'photo-bar hidden';
    this.bar.innerHTML = `<label><span>Yakınlık</span><input type="range" data-k="fov" min="12" max="80" step="1" /></label>
      <label><span>Eğim</span><input type="range" data-k="roll" min="-30" max="30" step="1" /></label>
      <button type="button" class="dt-btn active" data-do="shot">📷 Çek ve indir</button><button type="button" class="dt-btn" data-do="close">Çık</button>
      <small>Gez: W A S D • Yüksel, alçal: E Q • Bak: sürükle • Hızlı: Shift</small>`;
    this.flash.className = 'photo-flash';
    document.getElementById('app')!.append(this.bar, this.flash);
    const slider = (k: string): HTMLInputElement => this.bar.querySelector(`[data-k=${k}]`)!;
    slider('fov').addEventListener('input', (e) => { this.fov = +(e.target as HTMLInputElement).value; });
    slider('roll').addEventListener('input', (e) => { this.roll = (+(e.target as HTMLInputElement).value * Math.PI) / 180; });
    this.bar.querySelector('[data-do=shot]')!.addEventListener('click', (e) => { (e.currentTarget as HTMLElement).blur(); this.shoot(); });
    this.bar.querySelector('[data-do=close]')!.addEventListener('click', () => this.toggle(false));
    window.addEventListener('keydown', (e) => {
      if (!this.open) return;
      if (e.code === 'Escape') this.toggle(false);
      else if (e.code === 'Enter') this.shoot();
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    const cv = d.renderer.domElement;
    cv.addEventListener('pointerdown', (e) => { if (this.open) this.drag = e.pointerId; });
    window.addEventListener('pointerup', () => { this.drag = null; });
    window.addEventListener('pointermove', (e) => {
      if (!this.open || this.drag !== e.pointerId) return;
      const k = 0.0042 * (this.fov / 50);
      this.yaw -= e.movementX * k;
      this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - e.movementY * k));
    });
    cv.addEventListener('wheel', (e) => {
      if (!this.open) return;
      this.fov = Math.max(12, Math.min(80, this.fov + e.deltaY * 0.02));
      slider('fov').value = String(this.fov);
    }, { passive: true });
  }

  toggle(on = !this.open): void {
    if (on === this.open) return;
    this.open = on;
    this.keys.clear();
    this.bar.classList.toggle('hidden', !on);
    document.body.classList.toggle('photo', on);
    const c = this.d.camera;
    if (on) {
      this.fovBefore = c.fov;
      this.pos.copy(c.position);
      c.getWorldDirection(this.dir);
      this.yaw = Math.atan2(-this.dir.x, -this.dir.z);
      this.pitch = Math.asin(Math.max(-1, Math.min(1, this.dir.y)));
      this.roll = 0;
      this.fov = c.fov;
      for (const [k, v] of [['fov', this.fov], ['roll', 0]] as const) (this.bar.querySelector(`[data-k=${k}]`) as HTMLInputElement).value = String(v);
    } else {
      c.fov = this.fovBefore;
      c.updateProjectionMatrix();
    }
  }

  /** Places the camera instead of the chase view. */
  update(dt: number): void {
    const c = this.d.camera, k = this.keys, has = (a: string, b = ''): number => (k.has(a) || k.has(b) ? 1 : 0), v = dt * (k.has('ShiftLeft') || k.has('ShiftRight') ? 14 : 4);
    c.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ');
    this.dir.set(has('KeyD', 'ArrowRight') - has('KeyA', 'ArrowLeft'), 0, has('KeyS', 'ArrowDown') - has('KeyW', 'ArrowUp')).applyQuaternion(c.quaternion);
    this.dir.y += has('KeyE') - has('KeyQ');
    this.pos.addScaledVector(this.dir, v);
    // Near the truck: the land further away is not built in detail
    const t = this.d.truck(), away = this.pos.distanceTo(t);
    if (away > 70) this.pos.sub(t).multiplyScalar(70 / away).add(t);
    this.pos.y = Math.max(this.pos.y, this.d.ground(this.pos.x, this.pos.z) + 0.25);
    c.position.copy(this.pos);
    c.fov = this.fov;
    c.updateProjectionMatrix();
  }

  private shoot(): void {
    const { renderer: r, camera, scene } = this.d, was = r.getPixelRatio(), sharp = Math.min(2.5, 2560 / Math.max(1, innerWidth));
    r.setPixelRatio(Math.max(was, sharp));
    r.render(scene, camera);
    r.domElement.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `terra4x4-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.jpg`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 20000);
    }, 'image/jpeg', 0.94);
    r.setPixelRatio(was);
    this.flash.classList.remove('go');
    void this.flash.offsetWidth;
    this.flash.classList.add('go');
  }
}
