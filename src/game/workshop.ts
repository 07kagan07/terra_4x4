import * as THREE from 'three';
import { fitFov } from '../controls/cameraRig';
import type { VehiclePhysics } from '../physics/vehiclePhysics';
import { ShopMenu, type Damage } from '../ui/shopMenu';
import { VEHICLE_SPECS, type VehicleId } from '../vehicles/specs';
import { AutoShop } from '../world/autoShop';
import { WashBay } from '../world/washBay';
import { inShop, SHOP_SITES, shopPoint, washSite, type ShopSite } from '../world/shopSites';
import type { GameWorld } from '../world/worldTypes';
import type { Obstacle } from '../physics/tireContactTypes';
import type { Career } from './career';
import { TrailerVisual } from './trailer';
import { trailerKind, TRAILERS, type TrailerId } from './vans';
import type { TruckCondition } from './condition';
import { Person } from './people';
import { styleAt, styleSlot, withStyle } from './style';
import { blocked, inSlot, partName, SELL_BACK, SLOTS, swapCost, withPart, type Slot, type UpgradeId, type UpgradeSet } from './upgrades';

export const SHOP_NAME = 'Ahmet Bayık Oto';
/** What the shop takes for a broken half shaft */
const AXLE_FEE = 120;
const FADE = 0.42, REPAIR_S = 2.2;

/** Where the camera looks at a part from, then what it looks at: to the left (x), above the floor, in front of the truck's middle. F = nose, R = tail */
type View = [number, number, number, number, number, number];
const VIEWS: Partial<Record<string, (F: number, R: number) => View>> = {
  tyres: (F) => [-1.75, 0.62, F + 0.35, -0.78, 0.4, F - 0.85], height: () => [-3.1, 0.75, 2.9, -0.2, 0.62, 0.5], air: (F) => [-2.6, 1.7, F + 1.2, -0.7, 1.3, F - 1.1],
  pull: (F) => [-1.5, 1.1, F + 1.9, 0, 0.55, F], axles: (_, R) => [-0.4, 0.3, R - 0.65, 0.05, 0.42, R + 0.9], engine: (F) => [-2.1, 1.95, F + 0.5, -0.35, 0.95, F - 1.25],
  rear: (_, R) => [0.05, 0.3, R - 0.3, 0.52, 0.41, R + 0.9], fuel: () => [-2.9, 0.75, -0.6, -0.7, 0.35, -0.3], belly: (F) => [-1.3, 0.4, F + 1.9, 0, 0.42, F - 0.2],
  light: (F) => [-1.8, 2.3, F + 1.7, 0, 1.75, F - 1.2], size: (F) => [-3.0, 0.8, F + 0.5, -0.5, 0.6, F - 1.3],
  // Looks
  rim: (F) => [-2.35, 0.62, F - 0.3, -0.78, 0.42, F - 0.85], rimColor: (F) => [-2.35, 0.62, F - 0.3, -0.78, 0.42, F - 0.85], paint: () => [-3.5, 1.5, 3.3, 0, 0.8, 0.1], side: () => [-3.6, 1.2, 0.5, -0.5, 0.82, 0],
  saying: (_, R) => [-0.5, 1.75, R - 0.9, 0, 1.4, R + 1.3], guard: (F) => [-1.7, 1.15, F + 1.9, 0, 0.72, F - 0.1], nose: (F) => [-0.75, 1.3, F + 1.45, 0, 0.98, F],
  roof: (F) => [-2.9, 2.75, F + 0.2, 0, 1.75, F - 2.2], flag: (_, R) => [-3.2, 1.7, R + 0.4, 0.2, 1.85, R + 1.5], film: () => [-3.3, 1.5, 1.6, -0.2, 1.25, 0]
};

interface Deps {
  scene: THREE.Scene;
  career: Career;
  condition: TruckCondition;
  physics: () => VehiclePhysics;
  vehicle: () => VehicleId;
  /** Why the truck cannot be taken in now */
  refuse: () => string | null;
  /** A trailer hangs on it: it is left exactly where it stands */
  hitched: () => boolean;
  /** ... and it is loaded */
  hauling: () => boolean;
  /** The truck drives out of the picture while trailers are shown */
  truckShown: (on: boolean) => void;
  /** Puts the truck down */
  place: (x: number, z: number, heading: number) => void;
  others: () => ReadonlyArray<{ position: THREE.Vector3 }>;
  /** Other parts are on the truck now; `rides` = it stands differently on its springs */
  fit: (rides: boolean) => void;
  /** Truck and light change while the picture is black */
  scenery: (indoor: boolean) => void;
  opened: () => void;
  left: () => void;
  /** Another shop is shown now, null = none; `y` = its floor */
  moved: (s: ShopSite | null, y: number) => void;
  washSolids: WashBay['solids'];
  alert: (msg: string, level: 'warn' | 'danger' | 'success', ms: number) => void;
  sound: (k: 'repair' | 'click' | 'door') => void;
}

/** "Ahmet Bayık Oto": the only place where trucks are mended and get other parts. */
export class Workshop {
  /** The picture belongs to the shop */
  on = false;
  /** Parts shown on the truck in place of what its owner has */
  trying: ReadonlySet<UpgradeId> | null = null;
  /** The same for how it looks */
  tryingLook: string | null = null;
  private mode = 0;
  private readonly parked = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
  private readonly building: AutoShop;
  private readonly man: Person;
  private readonly menu: ShopMenu;
  private readonly dark = document.createElement('div');
  private readonly prompt = document.createElement('button');
  private world: GameWorld | null = null;
  private map = '';
  private open: Array<ShopSite & { id: string }> = [];
  private site: ShopSite | null = null;
  private poll = 0;
  private stage: 'out' | 'in' | 'going' = 'out';
  /** Seconds until the picture is black, and what happens then */
  private black = 0;
  private then: (() => void) | null = null;
  private away = false;
  private readonly back = { x: 0, z: 0, heading: 0 };
  /** The place on the truck, or 'repair' / 'trailer' */
  private pick: string | null = null;
  /** What is looked at there, null = as from the factory */
  private look: UpgradeId | null = null;
  /** The trailer that is looked at, and how it stands in the hall */
  private van: TrailerId = 'single';
  private shown: TrailerVisual | null = null;
  /** A trailer hung on the truck when it came in */
  private came = false;
  /** The part goes on when the camera has arrived: the change must be seen */
  private due = false;
  private work = 0;
  private yaw = 0.7;
  private lift = 0.28;
  private idle = 0;
  private near = 0;
  private readonly pos = new THREE.Vector3();
  private readonly aim = new THREE.Vector3();
  private readonly wantPos = new THREE.Vector3();
  private readonly wantAim = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private cut = true;

  constructor(host: HTMLElement, private readonly d: Deps) {
    this.building = new AutoShop(() => 0);
    this.building.root.visible = false;
    d.scene.add(this.building.root);
    this.man = new Person({ coat: 0x1f3f6e, trousers: 0x1f3f6e, hair: 0x2a2019, skin: 0xc98f68, hat: 'cap', hatColor: 0xb3261e, outfit: 'overall', beard: true }, 11);
    this.man.root.position.set(this.building.man.x, 0.05, this.building.man.z);
    this.man.root.rotation.y = this.building.man.yaw;
    this.building.root.add(this.man.root);
    this.dark.className = 'shop-dark';
    this.prompt.type = 'button';
    this.prompt.className = 'axle-chip shop-chip hidden';
    this.prompt.innerHTML = `<b>🔧 ${SHOP_NAME}</b><span></span>`;
    this.prompt.addEventListener('click', () => { this.prompt.blur(); this.enter(); });
    host.append(this.prompt);
    this.menu = new ShopMenu({
      pick: (id) => this.show(id), look: (id) => { if (this.pick === 'trailer') this.lookVan(id as TrailerId); else if (styleSlot(this.pick)) this.lookStyle(Number(id) || 0); else this.lookAt(id as UpgradeId | null); }, sell: () => this.sell(), act: () => this.act(), leave: () => this.leave(),
      drag: (dx, dy) => { this.yaw -= dx * 0.006; this.lift = Math.min(0.62, Math.max(0.02, this.lift + dy * 0.004)); this.idle = 5; if (this.pick && Math.abs(dx) + Math.abs(dy) > 1) this.near = 0; }
    });
    document.getElementById('app')!.append(this.dark);
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'Enter' || e.repeat || this.on || this.prompt.classList.contains('hidden') || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test((e.target as HTMLElement).tagName)) return;
      e.preventDefault();
      this.enter();
    });
  }

  /** Where the others see the truck while it is inside */
  get outside(): { p: THREE.Vector3; q: THREE.Quaternion } | null { return this.building.shutter > 0 ? this.parked : null; }

  setWorld(w: GameWorld, map: string): void {
    this.drop();
    this.world = w;
    this.map = map;
    this.open = [];
    this.site = null;
    this.poll = 0;
    this.building.root.visible = false;
    this.d.moved(null, 0);
    w.walls = [];
  }

  /** Shops that are open, by the name of their place; the arrow to the nearest one leads to its door */
  readonly doors: Record<string, { x: number; z: number; shop: true }> = {};

  private refresh(x: number, z: number): void {
    const w = this.world!, all = SHOP_SITES[this.map as keyof typeof SHOP_SITES] ?? {}, st = w.stations ?? w.spawns;
    // Nobody finds himself inside a wall when a new shop opens around him
    const now = Object.entries(all).filter(([id, s]) => (id in st) && (this.open.some((o) => o.id === id) || (Math.hypot(s.x - x, s.z - z) > 11 && Math.hypot(washSite(s).x - x, washSite(s).z - z) > 6)));
    if (now.length === this.open.length) return;
    this.open = now.map(([id, s]) => ({ id, ...s }));
    for (const k of Object.keys(this.doors)) delete this.doors[k];
    const walls: Obstacle[] = [];
    for (const s of this.open) {
      const y = w.sampleGround(s.x, s.z).height, cos = Math.cos(s.yaw), sin = Math.sin(s.yaw);
      this.doors[s.id] = { ...shopPoint(s, this.building.bay.x, 8.5), shop: true };
      const wash = washSite(s);
      for (const [at, solids] of [[s, this.building.solids], [wash, this.d.washSolids]] as const) for (const b of solids) walls.push({ ...shopPoint(at, b.x, b.z), yMin: y - 1, yMax: y + b.h, radius: 0, hx: b.hx, hz: b.hz, cos, sin });
    }
    w.walls = walls;
    this.site = null;
  }

  /** The yard in front of an open shop near here, for a truck that comes down from a trailer */
  yard(x: number, z: number): { x: number; z: number; heading: number } | null {
    const s = this.open.find((o) => Math.hypot(o.x - x, o.z - z) < 27);
    return s ? { ...shopPoint(s, this.building.bay.x, 8.6), heading: s.yaw + Math.PI } : null;
  }

  /** Once per frame, whether somebody is inside or not */
  update(dt: number, driving: boolean, x: number, z: number, speed: number): void {
    this.menuTick(dt);
    if (!this.world || !driving) { this.prompt.classList.add('hidden'); return; }
    if ((this.poll -= dt) <= 0) {
      this.poll = 0.5;
      if (this.stage === 'out') this.refresh(x, z);
      let best: ShopSite | null = null, far = 1600;
      for (const s of this.open) { const q = Math.hypot(s.x - x, s.z - z); if (q < far) { far = q; best = s; } }
      const r = this.building.root;
      r.visible = best !== null;
      if (best && best !== this.site) {
        this.site = best;
        r.position.set(best.x, this.world.sampleGround(best.x, best.z).height, best.z);
        r.rotation.y = best.yaw;
        r.updateMatrixWorld(true);
        this.d.moved(best, r.position.y);
      }
    }
    const s = this.site;
    if (!s) { this.prompt.classList.add('hidden'); return; }
    const { a, b } = inShop(s, x, z), close = Math.abs(a) < 9 && b > -6 && b < 18;
    if (close || this.on) {
      this.man.mood = this.work > 0 ? 'work' : this.on ? 'talk' : 'idle';
      this.man.lookAt = this.on ? this.eye : this.d.physics().position;
      this.man.update(dt);
    }
    if (this.on) return;
    const here = Math.abs(a) < 6.5 && b > 2 && b < 15;
    if (!close) this.away = true;
    // Whoever drives through the door wants to go in
    if (this.away && Math.abs(a - this.building.bay.x) < 2.4 && b > -3 && b < 5 && Math.abs(speed) < 16 && !this.d.hitched()) { this.away = false; this.enter(); return; }
    const show = (here || (Math.abs(a) < 5 && b > -5 && b <= 2)) && Math.abs(speed) < 1.5;
    this.prompt.classList.toggle('hidden', !show);
    if (show) this.prompt.lastElementChild!.textContent = matchMedia('(pointer: coarse)').matches ? 'Dükkâna girmek için dokun' : 'Dükkâna girmek için Enter';
  }

  enter(): void {
    if (this.on || !this.site) return;
    const no = this.d.refuse();
    if (no) { this.d.alert(no, 'warn', 2800); return; }
    const s = this.site, p = this.d.physics();
    this.on = true;
    this.stage = 'going';
    // The mechanic waves him in: no hitting the bench while the picture fades
    p.velocity.multiplyScalar(Math.min(1, 2.5 / Math.max(0.1, p.velocity.length())));
    this.prompt.classList.add('hidden');
    document.body.classList.add('in-shop');
    this.d.opened();
    this.d.sound('door');
    this.fade(() => {
      const f = new THREE.Vector3(0, 0, 1).applyQuaternion(p.quaternion), B = this.building.bay;
      Object.assign(this.back, { x: p.position.x, z: p.position.z, heading: Math.atan2(f.x, f.z) });
      if (!this.d.hitched()) {
        const free = [[3.7, 12.6], [-3.7, 12.6], [7.4, 12.6], [-7.4, 12.6], [0, 12.6], [0, 18.5]].map(([a, b]) => shopPoint(s, a, b)).find((q) => this.d.others().every((o) => Math.hypot(o.position.x - q.x, o.position.z - q.z) > 3.6));
        if (free) Object.assign(this.back, free, { heading: s.yaw });
        this.d.place(this.back.x, this.back.z, this.back.heading);
      }
      this.parked.p.copy(p.position);
      this.parked.q.copy(p.quaternion);
      const at = shopPoint(s, B.x, B.z);
      this.d.place(at.x, at.z, s.yaw + Math.PI);
      this.building.shutter = 1;
      this.building.indoor(true);
      this.d.scenery(true);
      this.stage = 'in';
      this.pick = this.look = null;
      this.came = this.d.hitched();
      this.due = false;
      this.yaw = Math.PI - 0.8;
      this.lift = 0.28;
      this.idle = 0;
      this.near = 0;
      this.cut = true;
      this.menu.toggle(true);
      this.fill();
    });
  }

  leave(): void {
    if (this.stage !== 'in' || this.work > 0) return;
    this.stage = 'going';
    this.menu.toggle(false);
    this.d.sound('door');
    this.fade(() => this.out());
  }

  /** At once, without a fade: another map, the garage, a jump elsewhere */
  drop(): void {
    if (!this.on) return;
    this.then = null;
    if (this.building.shutter > 0) this.out();
    else this.end();
  }

  private out(): void {
    this.trying = this.tryingLook = null;
    this.exhibit(null);
    this.d.fit(true);
    // Room between the door and the trailer that hangs on the hook now
    if (!this.came && this.d.career.hitched) { this.back.x += Math.sin(this.back.heading) * 5; this.back.z += Math.cos(this.back.heading) * 5; }
    this.d.place(this.back.x, this.back.z, this.back.heading);
    this.d.scenery(false);
    this.building.indoor(false);
    this.building.shutter = 0;
    this.end();
    this.d.left();
  }

  private end(): void {
    this.on = false;
    this.away = false;
    this.stage = 'out';
    this.work = 0;
    this.black = 0;
    this.dark.classList.remove('on');
    this.menu.toggle(false);
    document.body.classList.remove('in-shop');
  }

  private fade(then: () => void): void {
    this.black = FADE;
    this.then = then;
    this.dark.classList.add('on');
  }

  private menuTick(dt: number): void {
    if (this.then && (this.black -= dt) <= 0) {
      const f = this.then;
      this.then = null;
      f();
      this.dark.classList.remove('on');
    }
    if (this.work <= 0) return;
    this.work -= dt;
    this.menu.progress(1 - this.work / REPAIR_S);
    if (this.work > 0) return;
    const p = this.d.physics(), paid = this.d.career.pay(this.bill());
    this.d.condition.repair();
    p.axles.repair();
    this.d.sound('repair');
    this.d.alert(`🔧 Araç sapasağlam, depo dolu${paid ? ` (−${paid.toLocaleString('tr')} ₺)` : ''}`, 'success', 2600);
    this.fill();
  }

  // --- what is wrong, what it costs ---

  private damage(): Damage[] {
    const c = this.d.condition, a = this.d.physics().axles, out: Damage[] = [], n = (v: number): number => { let k = 0; for (let i = 0; i < 4; i++) k += (v >> i) & 1; return k; };
    const flats = n(c.flats) + (1 - c.spare), axles = n(a.broken), litres = Math.round(c.tank - c.fuel);
    if (axles) out.push({ icon: '⚙️', text: axles > 1 ? `${axles} kırık aks` : 'Kırık aks', cost: axles * AXLE_FEE });
    else if (Math.max(...a.wear) > 0.25) out.push({ icon: '⚙️', text: `Yorgun aks %${Math.round(Math.max(...a.wear) * 100)}`, cost: 0 });
    if (flats) out.push({ icon: '🛞', text: `${flats} lastik`, cost: flats * 90 });
    if (c.engine > 0.01) out.push({ icon: '🔥', text: `Motor hasarı %${Math.round(c.engine * 100)}`, cost: Math.round(c.engine * 500) });
    if (litres > 0) out.push({ icon: '⛽', text: `${litres} litre yakıt`, cost: litres * 2 });
    return out;
  }

  private bill(): number { return this.damage().reduce((s, q) => s + q.cost, 0); }

  private fill(): void {
    const { career } = this.d, v = this.d.vehicle();
    this.menu.fill({ vehicle: v, money: career.money, own: career.has(v), vans: career.vans, hitched: career.hitched, van: this.van, loaded: this.d.hauling(), damage: this.damage(), pick: this.pick, look: this.look, style: career.look(v), wardrobe: career.wardrobe, mode: this.mode });
  }

  private get slot(): Slot | undefined { return SLOTS.find((q) => q.id === this.pick); }

  /** A place on the truck: the camera goes there and shows what is on it now */
  private show(id: string | null): void {
    if (this.stage !== 'in' || this.work > 0) return;
    // Trailers and the truck take turns in the hall, while the picture is black
    if ((id === 'trailer') !== (this.pick === 'trailer')) {
      this.stage = 'going';
      this.d.sound('door');
      if (id === 'trailer') this.van = this.d.career.hitched ?? TRAILERS.find((t) => !this.d.career.vans.has(t.id))?.id ?? 'single';
      this.fade(() => { this.stage = 'in'; this.exhibit(id === 'trailer' ? this.van : null); this.cut = true; this.yaw = id === 'trailer' ? 0.9 : Math.PI - 0.8; this.lift = 0.28; this.turnTo(id); });
      return;
    }
    this.turnTo(id);
  }

  private turnTo(id: string | null): void {
    this.pick = id;
    this.due = false;
    this.look = this.slot ? inSlot(this.d.career.has(this.d.vehicle()), this.slot) : null;
    this.mode = id ? styleAt(this.d.career.look(this.d.vehicle()), id) : 0;
    this.tryingLook = null;
    this.wear(null);
    this.near = this.slot || styleSlot(id) ? 1 : 0;
    this.idle = 0;
    this.d.sound('click');
    this.fill();
  }

  /** Another part for that place: it is put on the truck, but not paid */
  private lookAt(id: UpgradeId | null): void {
    if (this.stage !== 'in' || this.work > 0 || !this.slot || id === this.look) return;
    this.look = id;
    this.near = 1;
    this.idle = 0;
    this.due = true;
    this.fill();
  }

  /** Another look: like a part, it is on the truck at once but belongs to it only after the button */
  private lookStyle(n: number): void {
    if (this.stage !== 'in' || this.work > 0 || n === this.mode || !styleSlot(this.pick)?.list[n - 1] && n) return;
    this.mode = n;
    this.near = 1;
    this.idle = 0;
    this.due = true;
    this.fill();
  }

  private lookVan(id: TrailerId): void {
    if (this.stage !== 'in' || this.work > 0 || id === this.van) return;
    this.van = id;
    this.exhibit(id);
    this.d.sound('click');
    this.fill();
  }

  /** A trailer in the middle of the hall in place of the truck, or the truck again */
  private exhibit(id: TrailerId | null): void {
    const s = this.site, B = this.building;
    this.shown?.dispose();
    this.shown = null;
    this.d.truckShown(id === null);
    // He would stand between the camera and the trailer
    this.man.root.visible = id === null;
    if (!id || !s) return;
    // Coupling to the door, the whole length in the middle of the hall
    const k = trailerKind(id)!, at = shopPoint(s, B.bay.x, B.bay.z - (k.long - k.length / 2) / 2);
    this.shown = new TrailerVisual(this.d.scene, k, null);
    this.shown.stand(at.x, at.z, s.yaw, (x, z) => (this.world?.sampleGround(x, z).height ?? B.root.position.y) + 0.03);
  }

  private sell(): void {
    if (this.stage !== 'in' || this.pick !== 'trailer') return;
    const { career } = this.d, t = trailerKind(this.van)!;
    if (career.hitched === t.id && this.d.hauling()) { this.d.alert('Römork yüklü, önce yükü teslim et', 'warn', 2600); return; }
    const back = career.sellVan(t.id);
    if (!back) return;
    this.d.alert(`${t.name} satıldı (+${back.toLocaleString('tr')} ₺)`, 'success', 2600);
    this.d.sound('repair');
    this.fill();
  }

  private tryOn(): void {
    this.due = false;
    if (styleSlot(this.pick)) {
      this.tryingLook = withStyle(this.d.career.look(this.d.vehicle()), this.pick!, this.mode);
      this.d.fit(false);
      this.d.sound('click');
      return;
    }
    const own = this.d.career.has(this.d.vehicle()), slot = this.slot!;
    this.wear(inSlot(own, slot) === this.look ? null : withPart(own, slot, this.look));
    this.d.sound('click');
  }

  private wear(next: UpgradeSet | null): void {
    const own = this.d.career.has(this.d.vehicle()), was = this.trying ?? own, now = next ?? own;
    this.trying = next;
    this.d.fit((['lift', 'lift2', 'springs', 'springs2', 'big', 'big2'] as const).some((k) => was.has(k) !== now.has(k)));
  }

  /** The confirming button: pay, take off, or mend */
  private act(): void {
    const id = this.pick, { career } = this.d, v = this.d.vehicle();
    if (this.stage !== 'in' || this.work > 0 || !id) return;
    if (id === 'repair') { if (this.damage().length) { this.work = REPAIR_S; this.menu.busy(); } return; }
    if (id === 'trailer') {
      const t = trailerKind(this.van)!, on = career.hitched === t.id;
      // Whatever hangs on the hook with goods on it cannot be changed
      if (this.d.hauling()) { this.d.alert('Römork yüklü, önce yükü teslim et', 'warn', 2600); return; }
      if (!career.vans.has(t.id)) {
        if (!career.buyVan(t.id)) return;
        this.d.alert(`🚛 ${t.name} senin! Araca takıldı, ${t.kg.toLocaleString('tr')} kiloya kadar yük işleri açıldı.`, 'success', 4200);
      } else {
        career.hitch(on ? null : t.id);
        this.d.alert(on ? `${t.name} çıkarıldı, depoya kondu` : `🚛 ${t.name} araca takıldı`, 'success', 2600);
      }
    } else if (styleSlot(id)) {
      const q = styleSlot(id)!, n = this.mode, name = q.list[n - 1]?.name, had = career.wardrobe.has(`${id}${n}`);
      if (n === styleAt(career.look(v), id) || !career.dress(v, id, n)) return;
      this.tryingLook = null;
      this.due = false;
      this.d.fit(false);
      this.d.alert(n ? `${q.icon} ${name} ${had ? 'takıldı' : 'senin'}` : `${q.name}: ${q.stock.name.toLocaleLowerCase('tr')}`, 'success', 2200);
    } else {
      const slot = this.slot!, id = this.look, was = inSlot(career.has(v), slot), cost = swapCost(was, id);
      const no = blocked(career.has(v), slot, id);
      if (no) { this.d.alert(no, 'warn', 2600); return; }
      if (!career.fit(v, slot, id)) return;
      this.trying = null;
      this.due = false;
      this.d.fit(true);
      this.d.alert(id ? `${slot.icon} ${partName(id)} takıldı` : `${partName(was!)} söküldü (+${(-cost).toLocaleString('tr')} ₺)`, 'success', 2600);
    }
    this.d.sound('repair');
    this.fill();
  }

  // --- camera ---

  /** Around the truck, or close to the part that is being looked at */
  camera(cam: THREE.PerspectiveCamera, dt: number, truck: THREE.Vector3): void {
    const s = this.site!, B = this.building, y0 = B.root.position.y;
    if (this.idle > 0) this.idle -= dt;
    else if (!this.pick || this.shown) this.yaw += dt * 0.16;
    const o = VEHICLE_SPECS[this.d.vehicle()], v = this.pick ? VIEWS[this.pick]?.(o.wheelbase * (1 - o.frontWeightBias) + o.frontOverhang, -o.wheelbase * o.frontWeightBias - o.rearOverhang) : undefined, close = v && this.near > 0;
    // In the frame of the building; the truck looks to its back wall
    let a: number, b: number, h: number;
    if (close) { a = B.bay.x - v[0]; b = B.bay.z - v[2]; h = v[1]; }
    else { a = B.bay.x + Math.sin(this.yaw) * 5.6; b = B.bay.z + Math.cos(this.yaw) * 5.6; h = 0.7 + this.lift * 5; }
    a = Math.min(4.4, Math.max(-4.4, a));
    b = Math.min(4.5, Math.max(-4.2, b));
    const q = shopPoint(s, a, b);
    this.wantPos.set(q.x, y0 + Math.min(3.35, Math.max(0.3, h)), q.z);
    if (close) { const t = shopPoint(s, B.bay.x - v[3], B.bay.z - v[5]); this.wantAim.set(t.x, y0 + v[4], t.z); }
    else if (this.shown) { const t = shopPoint(s, B.bay.x, B.bay.z); this.wantAim.set(t.x, y0 + 0.62, t.z); }
    else this.wantAim.set(truck.x, truck.y + 0.1, truck.z);
    const k = this.cut ? 1 : 1 - Math.exp(-dt * 4.5);
    this.cut = false;
    this.pos.lerp(this.wantPos, k);
    this.aim.lerp(this.wantAim, k);
    if (this.due && this.pos.distanceToSquared(this.wantPos) < 0.04) this.tryOn();
    cam.position.copy(this.pos);
    this.eye.copy(this.pos);
    cam.lookAt(this.aim);
    // The truck stands in the part of the picture that the menu leaves free
    const W = window.innerWidth, H = window.innerHeight, r = this.menu.rect(), side = r.width < W * 0.7;
    const freeW = side ? W - r.width : W, freeH = side ? H : H - r.height;
    cam.fov = Math.min(100, fitFov(48, freeW / freeH, close ? 52 : 62));
    // fitFov means the free part; the whole picture is higher when the menu lies below
    if (!side) cam.fov = Math.min(112, (2 * Math.atan(Math.tan((cam.fov * Math.PI) / 360) * (H / freeH)) * 180) / Math.PI);
    cam.setViewOffset(W, H, side ? -r.width / 2 : 0, side ? 0 : r.height / 2, W, H);
  }
}
