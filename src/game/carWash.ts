import * as THREE from 'three';
import type { VehiclePhysics } from '../physics/vehiclePhysics';
import type { TerrainParticleSystem } from '../effects/particles';
import { WASH, WashBay } from '../world/washBay';
import { inShop, washSite, type ShopSite } from '../world/shopSites';
import type { BodyDirt } from './bodyDirt';
import type { Career } from './career';

interface Deps {
  scene: THREE.Scene;
  dirt: BodyDirt;
  career: Career;
  particles: TerrainParticleSystem;
  /** The trailer is washed along with the truck */
  trailer: () => { mud: number; soil: (v: number) => void } | null;
  alert: (msg: string, level: 'warn' | 'danger' | 'success', ms: number) => void;
  sound: (k: 'start' | 'done') => void;
}
/** Seconds under the arch; it runs along the truck this often */
const TIME = 8, RUNS = 2, STAND = 0.8;
const MUD = 0x6b5236, WATER = 0xe6f2f8;

/** "Oto yıkama" beside the workshops: stop in it and the truck gets clean. Nothing else takes all the mud off. */
export class CarWash {
  readonly bay = new WashBay();
  /** 0..1, how loud the water is */
  noise = 0;
  private site: ShopSite | null = null;
  private stood = 0;
  /** Seconds since the water came on, -1 = off */
  private t = -1;
  private from = 0;
  private tyres = 0;
  private van = 0;
  private spray = 0;
  private told = false;
  private uiAt = 0;
  private readonly el = document.createElement('div');
  private readonly v = new THREE.Vector3();
  private readonly d2 = new THREE.Vector3();

  constructor(host: HTMLElement, private readonly d: Deps) {
    this.el.className = 'axle-chip wash-chip hidden';
    this.el.innerHTML = '<b></b><span></span><i></i>';
    host.append(this.el);
    this.bay.root.visible = false;
    d.scene.add(this.bay.root);
  }

  get running(): boolean { return this.t >= 0; }

  /** Stands beside the shop that is shown */
  place(shop: ShopSite | null, y: number): void {
    this.site = shop ? washSite(shop) : null;
    this.t = -1;
    this.bay.jet(false);
    const r = this.bay.root;
    r.visible = this.site !== null;
    if (!this.site) return;
    r.position.set(this.site.x, y, this.site.z);
    r.rotation.y = this.site.yaw;
    this.bay.run(-1);
    r.updateMatrixWorld(true);
  }

  private fee(): number { return 20 + Math.round(this.d.dirt.value * 6) * 10; }

  update(dt: number, p: VehiclePhysics, active: boolean): void {
    const D = this.d, s = this.site;
    this.noise = Math.max(0, this.noise - dt * 1.5);
    if (active && !this.told && D.dirt.value > 0.7) {
      this.told = true;
      D.alert("🚿 Araç çamur içinde. Yol kiri biraz azaltır, hepsini ancak Ahmet Bayık Oto'nun yanındaki oto yıkama çıkarır.", 'warn', 6500);
    }
    if (!s || !active) { this.stop(); return; }
    const { a, b } = inShop(s, p.position.x, p.position.z), near = Math.abs(a) < WASH.half + 1 && Math.abs(b) < WASH.long + 5;
    if (!near) { this.stop(); return; }
    const inside = Math.abs(a) < WASH.half - 0.7 && Math.abs(b) < 1.9, still = p.velocity.lengthSq() < 0.12, tyres = p.wheels.reduce((q, w) => q + w.mudCoat / 4, 0), van = D.trailer();
    if (this.t < 0) {
      const dirty = D.dirt.value > 0.03 || tyres > 0.06 || (van?.mud ?? 0) > 0.06;
      this.stood = inside && still && dirty ? this.stood + dt : 0;
      if (this.stood >= STAND) {
        const paid = D.career.pay(this.fee());
        this.from = D.dirt.value; this.tyres = tyres; this.van = van?.mud ?? 0;
        this.t = this.stood = 0;
        D.sound('start');
        if (paid) D.alert(`🚿 Yıkama başladı (−${paid.toLocaleString('tr')} ₺)`, 'success', 2000);
      } else this.show(dt, '🚿 Oto yıkama', !dirty ? 'Araç tertemiz' : inside ? `Dur ve bekle: ${this.fee()} ₺` : `Gir, ortada dur: ${this.fee()} ₺`, 0);
      return;
    }
    // Whoever drives off half washed stays half dirty
    if (!inside || !still) { this.stop(); D.alert('🚿 Yıkama yarım kaldı', 'warn', 2200); return; }
    this.t += dt;
    this.noise = Math.min(1, this.noise + dt * 3);
    const k = Math.min(1, this.t / TIME), left = 1 - Math.min(1, Math.max(0, (k - 0.08) / 0.84));
    D.dirt.rinse(this.from * left);
    for (const w of p.wheels) w.mudCoat = Math.min(w.mudCoat, this.tyres * left);
    van?.soil(Math.min(van.mud, this.van * left));
    // From the way out to the way in and back again
    this.bay.run(-Math.cos(k * RUNS * 2 * Math.PI));
    this.water(dt, left);
    this.bay.jet(true);
    this.show(dt, '🚿 Yıkanıyor…', `%${Math.round(k * 100)}`, k);
    if (k < 1) return;
    D.dirt.rinse(0);
    for (const w of p.wheels) w.mudCoat = 0;
    van?.soil(0);
    this.t = -1;
    this.bay.jet(false);
    this.bay.run(-1);
    D.sound('done');
    D.alert('✨ Araç tertemiz oldu', 'success', 2800);
  }

  private stop(): void {
    this.stood = 0;
    if (this.t >= 0) { this.t = -1; this.bay.run(-1); this.bay.jet(false); }
    this.el.classList.add('hidden');
  }

  private water(dt: number, left: number): void {
    const r = Math.random, q = this.bay.root.quaternion;
    this.spray = Math.min(14, this.spray + dt * 320);
    for (; this.spray >= 1; this.spray--) {
      const [x, y, dx, dy] = this.bay.nozzles[(r() * this.bay.nozzles.length) | 0], side = dx !== 0, z = this.bay.archZ, f = 5 + r() * 2;
      const at = this.v.set(x, y, z).applyQuaternion(q).add(this.bay.root.position), to = this.d2.set(dx * f + (r() - 0.5) * 1.2, dy * f + (r() - 0.5), (r() - 0.5) * 2.4).applyQuaternion(q);
      this.d.particles.drop(at.x, at.y, at.z, to.x, to.y, to.z, WATER, side ? 0.24 : 0.3, false);
      // Mist where it hits the body, and brown water that runs off below
      if (r() < 0.45) { const m = this.v.set(side ? x * 0.62 : x, side ? y : 1.9, z + (r() - 0.5) * 0.8).applyQuaternion(q).add(this.bay.root.position); this.d.particles.drop(m.x, m.y, m.z, (r() - 0.5) * 1.2, 0.3 + r() * 0.7, (r() - 0.5) * 1.2, WATER, 0.9, true); }
      if (r() < 0.35 * left) { const m = this.v.set((r() < 0.5 ? -1 : 1) * (0.95 + r() * 0.2), 0.45 + r() * 0.35, z + (r() - 0.5) * 1.6).applyQuaternion(q).add(this.bay.root.position); this.d.particles.drop(m.x, m.y, m.z, (r() - 0.5) * 0.5, -0.4, (r() - 0.5) * 0.5, MUD, 0.3, false); }
    }
  }

  private show(dt: number, title: string, note: string, bar: number): void {
    this.el.classList.remove('hidden');
    if ((this.uiAt -= dt) > 0) return;
    this.uiAt = 0.12;
    const [b, n, i] = this.el.children as unknown as [HTMLElement, HTMLElement, HTMLElement];
    b.textContent = title;
    n.textContent = note;
    i.style.width = `${bar * 100}%`;
  }
}
