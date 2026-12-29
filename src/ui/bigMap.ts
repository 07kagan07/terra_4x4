import type { MapNavData } from '../world/worldTypes';
import { farText } from '../game/jobs';
import type { GpsFriendMarker } from './gpsMiniMap';
import { MapPainter } from './mapPainter';

export interface MapStop { x: number; z: number; text: string; /** Where to go now, not later */ now: boolean }
/** A place of a region and the flight there */
export interface MapTrip { id: string; name: string; x: number; z: number; known: boolean; /** What the button says, or why there is none */ text: string; can: boolean }
export interface BigMapView { trips: MapTrip[]; x: number; z: number; heading: number; friends: ReadonlyArray<GpsFriendMarker>; stops: MapStop[]; shops: ReadonlyArray<{ x: number; z: number }>; /** x and z in turn: way to the next goal */ path: number[]; left: number }

/** Every road is the same see-through black, so the land shows through; only the way to the goal has a colour */
export const ROAD = 'rgba(0,0,0,.6)', SEA = '#5e9793';
/** The whole map, north up. The truck can be driven on while it is open. */
export class BigMap {
  open = false;
  private nav: MapNavData | null = null;
  /** Roads of a region by level */
  private levels: Path2D[] = [];
  private readonly root = document.createElement('div');
  private readonly canvas: HTMLCanvasElement;
  private readonly head: HTMLElement;
  private readonly note: HTMLElement;
  private readonly roads = new Map<number, Path2D>();
  private route = new Path2D();
  private water = new Path2D();
  private sea = new Path2D();
  /** Middle of the picture and pixels per metre */
  private cx = 0;
  private cz = 0;
  private k = 0.1;
  private follow = false;
  private land: MapPainter | null = null;
  private painted = false;
  private readonly fingers = new Map<number, { x: number; y: number }>();

  /** Place that was clicked */
  private picked: string | null = null;
  private readonly trip = document.createElement('div');

  constructor(private readonly view: () => BigMapView, private readonly toJobs: () => void, private readonly fly: (id: string) => void) {
    this.root.className = 'big-map hidden';
    this.root.innerHTML = `<div class="bm-head"><b></b><span></span><button type="button" class="dt-btn" data-do="jobs">İşler</button><button type="button" class="hud-icon-btn" data-do="close" aria-label="Haritayı kapat">✕</button></div>
      <canvas></canvas><div class="bm-tools"><button type="button" class="dt-btn" data-do="in" aria-label="Yaklaş">+</button><button type="button" class="dt-btn" data-do="out" aria-label="Uzaklaş">−</button><button type="button" class="dt-btn" data-do="me">Beni göster</button><button type="button" class="dt-btn" data-do="all">Tüm harita</button></div>`;
    document.getElementById('app')!.appendChild(this.root);
    this.trip.className = 'bm-trip hidden';
    this.root.append(this.trip);
    this.canvas = this.root.querySelector('canvas')!;
    this.head = this.root.querySelector('b')!;
    this.note = this.root.querySelector('span')!;
    this.root.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      b?.blur();
      switch (b?.dataset.do) {
        case 'close': this.toggle(false); return;
        case 'jobs': this.toggle(false); this.toJobs(); return;
        case 'in': this.zoom(1.5); break;
        case 'out': this.zoom(1 / 1.5); break;
        case 'me': { const v = this.view(); this.cx = v.x; this.cz = v.z; this.k = Math.max(this.k, 0.35); this.follow = true; break; }
        case 'all': this.fitAll(); break;
        case 'fly': { const id = this.picked; this.toggle(false); if (id) this.fly(id); return; }
        default: return;
      }
      this.draw();
    });
    window.addEventListener('keydown', (e) => { if (e.code === 'Escape' && this.open) this.toggle(false); });
    const c = this.canvas;
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY); this.draw(); }, { passive: false });
    c.addEventListener('pointerdown', (e) => { c.setPointerCapture(e.pointerId); this.fingers.set(e.pointerId, { x: e.offsetX, y: e.offsetY }); });
    c.addEventListener('pointermove', (e) => {
      const f = this.fingers.get(e.pointerId);
      if (!f) return;
      const other = [...this.fingers].find(([id]) => id !== e.pointerId)?.[1];
      if (other) this.zoom(Math.hypot(e.offsetX - other.x, e.offsetY - other.y) / Math.max(1, Math.hypot(f.x - other.x, f.y - other.y)), other.x, other.y);
      else { this.cx -= (e.offsetX - f.x) / this.k; this.cz -= (e.offsetY - f.y) / this.k; this.follow = false; }
      f.x = e.offsetX;
      f.y = e.offsetY;
      this.draw();
    });
    for (const t of ['pointerup', 'pointercancel'] as const) c.addEventListener(t, (e) => this.fingers.delete(e.pointerId));
    // A click, not a drag, chooses a place
    let downX = 0, downY = 0;
    c.addEventListener('pointerdown', (e) => { downX = e.offsetX; downY = e.offsetY; });
    c.addEventListener('pointerup', (e) => { if (Math.hypot(e.offsetX - downX, e.offsetY - downY) < 7) { this.pick(e.offsetX, e.offsetY); this.draw(); } });
  }

  /** The picture of the land, also for the small map */
  get picture(): MapPainter | null { return this.land; }
  get ready(): boolean { return this.nav !== null; }

  setNavData(nav: MapNavData | null): void {
    this.nav = nav;
    this.painted = false;
    this.land = nav?.picture ? new MapPainter(nav.picture) : null;
    this.toggle(false);
    this.roads.clear();
    this.route = new Path2D();
    this.water = new Path2D();
    this.sea = new Path2D();
    this.levels = [];
    if (!nav) return;
    const trace = (p: Path2D, pts: ArrayLike<number>, n: number): void => { for (let i = 0; i + n - 1 < pts.length; i += n) i ? p.lineTo(pts[i], pts[i + n - 1]) : p.moveTo(pts[i], pts[i + n - 1]); };
    if (nav.ways) {
      this.levels = [0, 1, 2, 3, 4].map(() => new Path2D());
      for (const w of nav.ways) if (!w.shut) for (const p of w.parts) trace(this.levels[p.level], p.pts, 2);
      for (const w of nav.waterways ?? []) trace(this.water, w.pts, 2);
      return;
    }
    for (const r of nav.roads) {
      const c = Math.min(3, r.roadClass);
      if (!this.roads.has(c)) this.roads.set(c, new Path2D());
      trace(this.roads.get(c)!, r.pts, 3);
    }
    trace(this.route, nav.routePts, 3);
    for (const w of nav.waterways ?? []) trace(this.water, w.pts, 2);
    for (const s of nav.coastline ?? []) if (s.length >= 4) {
      trace(this.sea, s, 2);
      this.sea.lineTo(s[s.length - 2], s[s.length - 1] + 20000);
      this.sea.lineTo(s[0], s[1] + 20000);
      this.sea.closePath();
    }
  }

  toggle(on = !this.open): void {
    on &&= this.nav !== null;
    if (on === this.open) return;
    this.open = on;
    this.fingers.clear();
    this.picked = null;
    this.root.classList.toggle('hidden', !on);
    if (!on) return;
    const v = this.view(), goal = v.stops.find((s) => s.now);
    this.follow = false;
    if (goal) this.fit([v.x, v.z, goal.x, goal.z, ...v.path]);
    else this.fitAll();
    this.draw();
  }

  private pick(px: number, py: number): void {
    let best = 34;
    this.picked = null;
    for (const t of this.view().trips) {
      const d = Math.hypot((t.x - this.cx) * this.k + this.canvas.clientWidth / 2 - px, (t.z - this.cz) * this.k + this.canvas.clientHeight / 2 - py);
      if (d < best) { best = d; this.picked = t.id; }
    }
  }
  private showTrip(t: MapTrip | undefined): void {
    this.trip.classList.toggle('hidden', !t);
    const key = t ? `${t.id}|${t.text}|${t.can}` : '';
    if (!t || this.trip.dataset.key === key) return;
    this.trip.dataset.key = key;
    const name = document.createElement('b'), what = document.createElement(t.can ? 'button' : 'span');
    name.textContent = t.name;
    what.textContent = t.text;
    if (what instanceof HTMLButtonElement) { what.type = 'button'; what.className = 'dt-btn active'; what.dataset.do = 'fly'; }
    this.trip.replaceChildren(name, what);
  }

  /** A bridge was built or a road cleared */
  refresh(): void { this.painted = false; this.land?.refresh(); }

  /** Every frame: paints a little more of the land, also while the map is closed, so that it is there when it is opened */
  tick(dt: number): void {
    // While it is open the picture matters more than the drive behind it, also on a slow computer
    if (!this.open) this.prepare(1);
    else if (this.land?.work(Math.max(9, Math.min(70, dt * 480)))) this.draw();
  }

  private prepare(ms: number): void {
    if (this.painted || !this.land || !this.nav) return;
    if (!this.land.busy) {
      const p = this.nav.ways ? this.nav.ways.flatMap((w) => w.pts) : [], r = this.nav.routePts;
      if (!p.length) for (let i = 0; i + 2 < r.length; i += 9) p.push(r[i], r[i + 2]);
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); }
      this.land.ahead(x0 - 500, z0 - 300, x1 + 500, z1 + 300);
      if (!this.land.busy) { this.painted = true; return; }
    }
    this.land.work(ms);
  }

  private fitAll(): void {
    const r = this.nav!.routePts, v = this.view(), p = [v.x, v.z];
    if (this.nav!.ways) for (const w of this.nav!.ways) p.push(...w.pts);
    else for (let i = 0; i + 2 < r.length; i += 3) p.push(r[i], r[i + 2]);
    this.follow = false;
    this.fit(p);
  }

  private fit(p: number[]): void {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); z0 = Math.min(z0, p[i + 1]); z1 = Math.max(z1, p[i + 1]); }
    this.cx = (x0 + x1) / 2;
    this.cz = (z0 + z1) / 2;
    // Room at the edges for the names
    this.k = Math.min(1.2, Math.max(60, this.canvas.clientWidth - 170) / Math.max(1, x1 - x0), Math.max(60, this.canvas.clientHeight - 130) / Math.max(1, z1 - z0));
  }

  private zoom(f: number, px = this.canvas.clientWidth / 2, py = this.canvas.clientHeight / 2): void {
    const dx = px - this.canvas.clientWidth / 2, dy = py - this.canvas.clientHeight / 2, k = Math.max(0.01, Math.min(3, this.k * f));
    if (!this.follow) { this.cx += dx / this.k - dx / k; this.cz += dy / this.k - dy / k; }
    this.k = k;
  }

  draw(): void {
    const nav = this.nav, c = this.canvas, g = c.getContext('2d');
    if (!this.open || !nav || !g) return;
    const W = c.clientWidth, H = c.clientHeight, r = Math.min(2, devicePixelRatio || 1), v = this.view();
    if (c.width !== Math.round(W * r) || c.height !== Math.round(H * r)) { c.width = Math.round(W * r); c.height = Math.round(H * r); }
    if (this.follow) { this.cx = v.x; this.cz = v.z; }
    const k = this.k, X = (x: number): number => W / 2 + (x - this.cx) * k, Y = (z: number): number => H / 2 + (z - this.cz) * k;
    g.setTransform(r, 0, 0, r, 0, 0);
    g.clearRect(0, 0, W, H);
    this.land?.draw(g, X, Y, k, W, H, r);
    g.lineCap = g.lineJoin = 'round';
    // Everything that never changes, in metres
    g.setTransform(r * k, 0, 0, r * k, r * X(0), r * Y(0));
    const line = (p: Path2D, colour: string, px: number): void => { g.strokeStyle = colour; g.lineWidth = px / k; g.stroke(p); };
    if (!this.land) { g.fillStyle = '#12475b'; g.fill(this.sea); line(this.water, '#2f86a8', 2.5); }
    else if (nav.coastline?.length) {
      const b = nav.bounds;
      g.save(); g.beginPath(); g.rect(b.minX, b.minZ, b.maxX - b.minX, b.maxZ - b.minZ); g.clip();
      g.fillStyle = SEA; g.fill(this.sea); g.restore();
    }
    if (this.land && k < 0.4) line(this.water, '#3d7f93', 2.2);
    g.lineCap = 'butt';
    const far = k < 0.12;
    for (const cl of [3, 2, 1, 0]) { const p = this.roads.get(cl); if (p) line(p, this.land ? 'rgba(0,0,0,.3)' : '#5d6b7c', (far ? 0.7 : 1.4) * (cl < 2 ? 1.4 : 1)); }
    for (const p of this.levels) line(p, ROAD, 3.2);
    line(this.route, ROAD, 3.2);
    g.lineCap = 'round';
    g.setTransform(r, 0, 0, r, 0, 0);

    // Broken bridges and landslides
    for (const w of nav.ways ?? []) if (w.shut) {
      const shut = w.shut(), n = w.pts.length, mx = X(w.pts[(n >> 2) * 2]), my = Y(w.pts[(n >> 2) * 2 + 1]);
      g.beginPath();
      for (let i = 0; i < n; i += 2) g.lineTo(X(w.pts[i]), Y(w.pts[i + 1]));
      g.strokeStyle = ROAD; g.lineWidth = 3.2; g.stroke();
      if (!shut) continue;
      g.beginPath(); g.arc(mx, my, 9, 0, 7); g.fillStyle = '#d32f2f'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
      g.fillStyle = '#fff'; g.fillRect(mx - 5, my - 1.5, 10, 3);
    }

    if (v.path.length >= 4) {
      const trace = (): void => { g.beginPath(); for (let i = 0; i < v.path.length; i += 2) g.lineTo(X(v.path[i]), Y(v.path[i + 1])); g.stroke(); };
      g.strokeStyle = '#0b1118'; g.lineWidth = 11; trace();
      g.strokeStyle = '#ffb02e'; g.lineWidth = 6.5; trace();
      // Which way: arrow heads every so often
      let run = 40;
      g.fillStyle = '#1b1303';
      for (let i = 2; i < v.path.length; i += 2) {
        const ax = X(v.path[i - 2]), ay = Y(v.path[i - 1]), bx = X(v.path[i]), by = Y(v.path[i + 1]), l = Math.hypot(bx - ax, by - ay);
        run += l;
        if (run < 70 || l < 0.5) continue;
        run = 0;
        g.save(); g.translate(bx, by); g.rotate(Math.atan2(by - ay, bx - ax));
        g.beginPath(); g.moveTo(4.5, 0); g.lineTo(-3, -3.4); g.lineTo(-3, 3.4); g.fill(); g.restore();
      }
    }

    // Names take the room that is left, the important ones first
    const taken: Array<[number, number, number, number]> = [];
    const label = (x: number, y: number, text: string, size: number, bg: string, fg: string, must: boolean, off: number): void => {
      g.font = `${must ? 700 : 600} ${size}px "Segoe UI", system-ui, sans-serif`;
      const w = g.measureText(text).width + 14, h = size + 9;
      const spots: Array<[number, number]> = [[x + off, y - h / 2], [x - off - w, y - h / 2], [x - w / 2, y - off - h], [x - w / 2, y + off]];
      let best = spots.find(([a, b]) => a > 4 && a + w < W - 4 && b > 4 && b + h < H - 4 && !taken.some(([p, q, s, t]) => a < p + s && a + w > p && b < q + t && b + h > q));
      if (!best) { if (!must) return; best = [Math.max(4, Math.min(W - w - 4, spots[2][0])), Math.max(4, Math.min(H - h - 4, spots[2][1]))]; }
      taken.push([best[0], best[1], w, h]);
      g.fillStyle = bg;
      g.beginPath(); g.roundRect(best[0], best[1], w, h, 6); g.fill();
      g.fillStyle = fg;
      g.textAlign = 'left'; g.textBaseline = 'middle';
      g.fillText(text, best[0] + 7, best[1] + h / 2 + 0.5);
    };
    const dot = (x: number, y: number, rad: number, colour: string, edge = '#0b1118', w = 2): void => { g.beginPath(); g.arc(x, y, rad, 0, 7); g.fillStyle = colour; g.fill(); g.strokeStyle = edge; g.lineWidth = w; g.stroke(); };
    const inside = (x: number, y: number): boolean => x > -10 && y > -10 && x < W + 10 && y < H + 10;
    const mx = X(v.x), my = Y(v.z);
    const unknown = new Set(v.trips.filter((t) => !t.known).map((t) => t.id)), picked = v.trips.find((t) => t.id === this.picked);
    this.showTrip(picked);
    for (const p of nav.checkpoints) dot(X(p.x), Y(p.z), v.trips.some((t) => t.id === p.id && t.known) ? 6 : 4, unknown.has(p.id) ? '#77828c' : '#e2e8f0');
    for (const s of v.shops) {
      const x = X(s.x), y = Y(s.z);
      if (!inside(x, y)) continue;
      dot(x, y, 9, '#dc2626', '#fff', 1.5);
      g.font = '11px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.fillText('🔧', x, y + 0.5);
    }
    if (picked) { g.beginPath(); g.arc(X(picked.x), Y(picked.z), 13, 0, 7); g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.stroke(); }
    taken.push([mx - 14, my - 14, 28, 28]);
    for (const s of v.stops) taken.push([X(s.x) - 11, Y(s.z) - 11, 22, 22]);
    for (const s of [...v.stops].sort((a, b) => Number(b.now) - Number(a.now))) {
      const x = X(s.x), y = Y(s.z);
      if (!inside(x, y)) continue;
      dot(x, y, s.now ? 10 : 7, s.now ? '#ffb02e' : '#4ade80', '#fff', 2.5);
      label(x, y, s.now ? `${s.text} • ${farText(v.left)}` : s.text, 14, s.now ? '#ffb02e' : '#4ade80', '#101820', true, 15);
    }
    for (const f of v.friends) {
      const x = X(f.x), y = Y(f.z);
      if (!inside(x, y)) continue;
      dot(x, y, 7, f.color, '#fff');
      label(x, y, f.name, 13, 'rgba(11,17,24,.9)', '#fff', true, 12);
    }
    if (inside(mx, my)) {
      g.save(); g.translate(mx, my); g.rotate(Math.PI - v.heading);
      g.beginPath(); g.moveTo(0, -14); g.lineTo(10, 11); g.lineTo(0, 5); g.lineTo(-10, 11); g.closePath();
      g.fillStyle = '#fff'; g.strokeStyle = '#d32f2f'; g.lineWidth = 3; g.fill(); g.stroke(); g.restore();
      label(mx, my, 'Sen', 14, '#d32f2f', '#fff', true, 18);
    }
    for (const p of nav.checkpoints) {
      const x = X(p.x), y = Y(p.z);
      if (!inside(x, y) || v.stops.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < 5)) continue;
      label(x, y, k > 0.2 && p.altM ? `${p.nameTr} • ${p.altM} m` : p.nameTr, 12, 'rgba(11,17,24,.78)', unknown.has(p.id) ? '#a9b4bd' : '#fff', false, 8);
    }

    // Scale
    const m = [50, 100, 200, 500, 1000, 2000, 5000, 10000].find((q) => q * k > 55) ?? 10000;
    g.strokeStyle = 'rgba(11,17,24,.8)'; g.lineWidth = 5; g.beginPath(); g.moveTo(16, H - 18); g.lineTo(16 + m * k, H - 18); g.stroke();
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
    taken.length = 0;
    label(16 + (m * k) / 2, H - 20, farText(m), 11, 'rgba(11,17,24,.78)', '#fff', true, 5);

    const goal = v.stops.find((s) => s.now);
    this.head.textContent = goal ? `${goal.text}: ${farText(v.left)}` : 'Harita';
    this.note.textContent = goal ? 'Turuncu çizgiyi izle' : v.trips.length ? 'Uçmak için keşfettiğin bir yere tıkla' : 'Hedef için bir iş al';
  }
}
