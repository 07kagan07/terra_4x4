import * as THREE from 'three';
import { weatherSurface } from '../render/atmosphere';

/**
 * "Ahmet Bayık Oto", the workshop where trucks are repaired and upgraded. One room with a roller shutter. Local frame:
 * origin in the middle of the floor at ground level, the door looks to +z. Eight draw calls: outside, inner shell,
 * furniture, floor, lit signs, posters, glass and the shutter.
 */
export const SHOP = { width: 11, depth: 10.5, wall: 4.2 };
/** Box in local coordinates, half sizes */
export interface ShopSolid { x: number; z: number; hx: number; hz: number; h: number }

type Ground = (x: number, z: number) => number;
type Cell = [number, number, number, number];
type Tone = number | ((x: number, y: number, z: number) => THREE.Color);

const HX = SHOP.width / 2, HZ = SHOP.depth / 2, T = 0.2, IX = HX - T, IZ = HZ - T;
const DOOR = { x: -0.8, w: 5.4, h: 3.7 }, WIN = { x0: 2.65, x1: 4.95, y0: 0.95, y1: 2.4 };
const D0 = DOOR.x - DOOR.w / 2, D1 = DOOR.x + DOOR.w / 2;
/** Parapet in front, the roof falls to the back */
const FACE = 5.8, ROOF_F = 4.75, ROOF_B = SHOP.wall;
const roofY = (z: number): number => ROOF_B + ((ROOF_F - ROOF_B) * (z + HZ)) / SHOP.depth;
const mix = (a: THREE.Color, b: THREE.Color, t: number): THREE.Color => a.clone().lerp(b, Math.max(0, Math.min(1, t)));
const col = (hex: number, s = 1): THREE.Color => new THREE.Color(hex).multiplyScalar(s);
const rnd = (n: number): number => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

/** Unit box without the faces nobody sees on a tyre: the back (-z) and the end towards the middle */
const block = (end: number): THREE.BufferGeometry => { const g = new THREE.BoxGeometry(1, 1, 1), i = Array.from(g.index!.array); g.setIndex([...i.slice(0, 12), ...(end > 0 ? i.slice(12, 18) : i.slice(18, 24)), ...i.slice(24, 30)]); return g; };

/** Collects triangles for one draw call. Texture coordinates come from the place, or from a cell of the picture sheet. */
export class Heap {
  private readonly p: number[] = [];
  private readonly n: number[] = [];
  private readonly u: number[] = [];
  private readonly c: number[] = [];
  private readonly i: number[] = [];
  private static readonly dummy = new THREE.Matrix4();

  add(g: THREE.BufferGeometry, tone: Tone, cell?: Cell): this {
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, o = this.p.length / 3, flat = typeof tone === 'number' ? new THREE.Color(tone) : null;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i), nx = N.getX(i), ny = N.getY(i), nz = N.getZ(i), c = flat ?? (tone as (x: number, y: number, z: number) => THREE.Color)(x, y, z);
      this.p.push(x, y, z);
      this.n.push(nx, ny, nz);
      this.c.push(c.r, c.g, c.b);
      if (cell) this.u.push(cell[0] + (cell[2] - cell[0]) * U.getX(i), cell[1] + (cell[3] - cell[1]) * U.getY(i));
      else { const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz); this.u.push((ax > ay && ax > az ? z : x) / 3, (ay >= ax && ay >= az ? z : y) / 3); }
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) this.i.push(o + g.index.getX(i));
    else for (let i = 0; i < P.count; i++) this.i.push(o + i);
    g.dispose();
    return this;
  }

  box(w: number, h: number, l: number, x: number, y: number, z: number, tone: Tone, yaw = 0, tilt = 0, roll = 0): this {
    const g = new THREE.BoxGeometry(w, h, l);
    if (roll) g.rotateZ(roll);
    if (tilt) g.rotateX(tilt);
    if (yaw) g.rotateY(yaw);
    return this.add(g.translate(x, y + h / 2, z), tone);
  }

  /** Round bar between two points */
  bar(a: [number, number, number], b: [number, number, number], r: number, tone: Tone, seg = 8, r2 = r): this {
    const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), l = d.length(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    return this.add(new THREE.CylinderGeometry(r2, r, l, seg).translate(0, l / 2, 0).applyMatrix4(Heap.dummy.compose(A, q, new THREE.Vector3(1, 1, 1))), tone);
  }

  /** Flat grid from (s, t) in metres to space; cells whose middle lies in a hole are left open. */
  sheet(ss: number[], ts: number[], at: (s: number, t: number) => [number, number, number], out: [number, number, number], tone: Tone, holes: Cell[] = []): this {
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [], w = ss.length, a = new THREE.Vector3(), b = new THREE.Vector3(), O = new THREE.Vector3(...out);
    for (const t of ts) for (const s of ss) { pos.push(...at(s, t)); nor.push(...out); uv.push(0, 0); }
    a.fromArray(pos, 3).sub(b.fromArray(pos, 0)).cross(new THREE.Vector3().fromArray(pos, w * 3).sub(b));
    const flip = a.dot(O) < 0;
    for (let j = 0; j < ts.length - 1; j++) for (let i = 0; i < w - 1; i++) {
      const s = (ss[i] + ss[i + 1]) / 2, t = (ts[j] + ts[j + 1]) / 2, k = j * w + i;
      if (holes.some((h) => s > h[0] && s < h[2] && t > h[1] && t < h[3])) continue;
      if (flip) idx.push(k, k + w, k + 1, k + 1, k + w, k + w + 1); else idx.push(k, k + 1, k + w, k + 1, k + w + 1, k + w);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return this.add(g.setIndex(idx), tone);
  }

  tyre(x: number, y: number, z: number, r: number, w: number, lying: boolean, yaw = 0, rim = 0): this {
    // Section around the axle, then coarse blocks on the tread
    const h = w / 2, k = r * 0.60, pts = [[k, -h * 0.72], [r * 0.80, -h * 1.02], [r * 0.95, -h * 0.90], [r * 0.985, -h * 0.7], [r * 0.985, h * 0.7], [r * 0.95, h * 0.90], [r * 0.80, h * 1.02], [k, h * 0.72], [k, -h * 0.72]].map(([a, b]) => new THREE.Vector2(a, b));
    const put = (g: THREE.BufferGeometry, t: number): void => { if (!lying) g.rotateZ(Math.PI / 2); this.add(g.rotateY(yaw).translate(x, y + (lying ? h : r), z), t); };
    put(new THREE.LatheGeometry(pts, 14), 0x1b1c1e);
    for (let i = 0; i < 10; i++) for (const e of [-1, 1]) put(block(e).scale(r * 0.24, h * 0.62, r * 0.05).translate(0, e * h * 0.52, r * 0.985).rotateY(((i + (e > 0 ? 0 : 0.5)) / 10) * Math.PI * 2), 0x212225);
    if (rim) { put(new THREE.CylinderGeometry(k * 1.02, k * 1.02, h * 1.1, 16), rim); for (let i = 0; i < 5; i++) put(new THREE.BoxGeometry(k * 0.3, h * 1.24, k * 0.72).translate(0, 0, k * 0.52).rotateY((i / 5) * Math.PI * 2), 0x55595e); }
    return this;
  }

  drum(x: number, y: number, z: number, hex: number, r = 0.29, h = 0.88): this {
    this.add(new THREE.CylinderGeometry(r, r, h, 18).translate(x, y + h / 2, z), hex);
    for (const f of [0.34, 0.66, 0.985]) this.add(new THREE.CylinderGeometry(r * 1.035, r * 1.035, 0.03, 18, 1, f < 0.9).translate(x, y + h * f, z), (() => col(hex, 0.75)));
    return this.add(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 8).translate(x + r * 0.6, y + h + 0.01, z), 0xb9bec2);
  }

  mesh(m: THREE.Material, cast: boolean, receive = true): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    const o = new THREE.Mesh(g, m);
    o.castShadow = cast;
    o.receiveShadow = receive;
    return o;
  }
}

export const canvas = (w: number, h: number): CanvasRenderingContext2D => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c.getContext('2d')!; };
export const texture = (g: CanvasRenderingContext2D, repeat = false): THREE.CanvasTexture => { const t = new THREE.CanvasTexture(g.canvas); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };

/** Nearly white plaster with trowel marks, stains and hairline cracks; 3 m wide, tiles. Colours come from the vertices. */
export function plaster(): THREE.CanvasTexture {
  const S = 512, g = canvas(S, S);
  g.fillStyle = '#efefef';
  g.fillRect(0, 0, S, S);
  const wrap = (x: number, y: number, r: number, f: (x: number, y: number) => void): void => { for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) if (x + i * S > -r && x + i * S < S + r && y + j * S > -r && y + j * S < S + r) f(x + i * S, y + j * S); };
  for (let i = 0; i < 150; i++) {
    const r = 14 + rnd(i) * 70, d = rnd(i + 0.3) > 0.45;
    wrap(rnd(i + 0.1) * S, rnd(i + 0.2) * S, r, (x, y) => { const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, d ? 'rgba(120,110,95,0.10)' : 'rgba(255,255,255,0.16)'); q.addColorStop(1, 'rgba(160,150,140,0)'); g.fillStyle = q; g.fillRect(x - r, y - r, r * 2, r * 2); });
  }
  for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(${rnd(i) > 0.5 ? '255,255,255' : '90,84,76'},${0.05 + rnd(i + 0.4) * 0.12})`; g.fillRect(rnd(i + 0.1) * S, rnd(i + 0.2) * S, 1 + rnd(i + 0.5) * 2, 1 + rnd(i + 0.6) * 2); }
  // Runs of dirty water
  for (let i = 0; i < 16; i++) { const x = rnd(i + 5.1) * S, y = rnd(i + 5.2) * S, l = 60 + rnd(i + 5.3) * 160; wrap(x, y, l, (a, b) => { const q = g.createLinearGradient(0, b, 0, b + l); q.addColorStop(0, 'rgba(105,92,76,0.14)'); q.addColorStop(1, 'rgba(105,92,76,0)'); g.fillStyle = q; g.fillRect(a, b, 2 + rnd(i) * 7, l); }); }
  g.strokeStyle = 'rgba(80,72,64,0.35)';
  g.lineWidth = 0.8;
  for (let i = 0; i < 5; i++) { let x = 40 + rnd(i + 9) * (S - 120), y = 40 + rnd(i + 9.5) * (S - 160); g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 9; k++) g.lineTo((x += (rnd(i * 20 + k) - 0.5) * 18), (y += 4 + rnd(i * 20 + k + 0.5) * 10)); g.stroke(); }
  return texture(g, true);
}

/** Floor of the hall: worn concrete, joints, the bay in yellow, oil and rubber. Unique, so it is drawn whole. */
function concrete(): THREE.CanvasTexture {
  const W = 1024, H = 1024, g = canvas(W, H), X = (x: number): number => ((x + IX) / (2 * IX)) * W, Z = (z: number): number => ((z + IZ) / (2 * IZ)) * H, m = W / (2 * IX);
  g.fillStyle = '#63605b';
  g.fillRect(0, 0, W, H);
  const blot = (x: number, z: number, r: number, rgb: string, a: number, sq = 1): void => { g.save(); g.translate(X(x), Z(z)); g.scale(1, sq); const q = g.createRadialGradient(0, 0, 0, 0, 0, r * m); q.addColorStop(0, `rgba(${rgb},${a})`); q.addColorStop(0.65, `rgba(${rgb},${a * 0.7})`); q.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = q; g.beginPath(); g.arc(0, 0, r * m, 0, Math.PI * 2); g.fill(); g.restore(); };
  for (let i = 0; i < 160; i++) blot((rnd(i) - 0.5) * 10.6, (rnd(i + 0.5) - 0.5) * 10, 0.3 + rnd(i + 0.7) * 1.1, i % 2 ? '142,138,130' : '62,58,53', 0.16);
  for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${rnd(i) > 0.5 ? '170,166,158' : '40,38,34'},${0.05 + rnd(i + 0.4) * 0.14})`; g.fillRect(rnd(i + 0.1) * W, rnd(i + 0.2) * H, 1 + rnd(i + 0.5) * 1.6, 1 + rnd(i + 0.6) * 1.6); }
  g.strokeStyle = 'rgba(44,42,39,0.75)';
  g.lineWidth = 2;
  for (const x of [-2.65, 0, 2.65]) { g.beginPath(); g.moveTo(X(x), 0); g.lineTo(X(x), H); g.stroke(); }
  for (const z of [-2.5, 0, 2.5]) { g.beginPath(); g.moveTo(0, Z(z)); g.lineTo(W, Z(z)); g.stroke(); }
  // Bay
  const c = DOOR.x, yellow = (x: number, z: number, w: number, l: number): void => { g.fillStyle = '#d9a514'; g.fillRect(X(x), Z(z), w * m, l * m); };
  for (const e of [-1, 1]) yellow(c + e * 1.62 - 0.06, -3.25, 0.12, 7.4);
  yellow(c - 1.68, -3.25, 3.36, 0.12);
  g.save();
  g.beginPath(); g.rect(X(c - 1.56), Z(-3.13), 3.12 * m, 0.42 * m); g.clip();
  g.strokeStyle = '#d9a514'; g.lineWidth = 0.11 * m;
  for (let i = -3; i < 16; i++) { g.beginPath(); g.moveTo(X(c - 1.6 + i * 0.3), Z(-2.6)); g.lineTo(X(c - 1.1 + i * 0.3), Z(-3.2)); g.stroke(); }
  g.restore();
  // Tracks into the bay, black from turning wheels
  for (const e of [-1, 1]) for (let i = 0; i < 46; i++) blot(c + e * 0.80 + (rnd(i) - 0.5) * 0.10, 5 - i * 0.17, 0.17, '16,15,14', 0.2, 1.5);
  // Wear takes the paint away
  for (let i = 0; i < 260; i++) blot(c + (rnd(i + 40) > 0.5 ? 1 : -1) * 1.62 + (rnd(i + 41) - 0.5) * 0.2, -3.2 + rnd(i + 42) * 7.4, 0.02 + rnd(i + 43) * 0.07, '104,100,94', 0.6);
  // Oil
  for (const [x, z, r] of [[-0.6, 1.3, 0.42], [-1.05, 0.9, 0.2], [-0.8, -1.7, 0.28], [2.2, -3.4, 0.42], [3.0, -0.6, 0.38], [-3.5, -2.6, 0.40], [-3.3, 2.6, 0.32], [0.4, -3.7, 0.26], [2.2, 2.6, 0.30], [1.7, 0.7, 0.18], [3.6, 1.6, 0.2]]) { blot(x, z, r * 1.5, '34,29,23', 0.5, 0.8); for (let k = 0; k < 6; k++) blot(x + (rnd(x + k) - 0.5) * r, z + (rnd(z + k) - 0.5) * r, r * (0.35 + rnd(k + x * 3) * 0.4), '10,9,8', 0.6, 0.85); }
  // Dust along the walls
  for (const [a, b, q, d] of [[0, 0, W, 0], [0, H, W, 0], [0, 0, 0, H], [W, 0, 0, H]]) { const s = 0.7 * m, G = d ? g.createLinearGradient(a, 0, a ? W - s : s, 0) : g.createLinearGradient(0, b, 0, b ? H - s : s); G.addColorStop(0, 'rgba(48,43,36,0.55)'); G.addColorStop(1, 'rgba(48,43,36,0)'); g.fillStyle = G; g.fillRect(d ? (a ? W - s : 0) : 0, d ? 0 : b ? H - s : 0, d ? s : q, d || s); }
  return texture(g);
}

export const FONT = '"Arial Black", "Segoe UI Black", Impact, Arial, sans-serif', PLAIN = '"Segoe UI", Arial, sans-serif';
interface Sheet { map: THREE.CanvasTexture; cell: Record<'sign' | 'blade' | 'white' | 'flag' | 'tyres' | 'oil' | 'kit' | 'prices' | 'calendar' | 'clock' | 'open' | 'engine', Cell> }

/** All pictures and lettering of the shop on one sheet */
function pictures(): Sheet {
  const W = 2048, H = 1536, g = canvas(W, H), cell = {} as Sheet['cell'];
  g.fillStyle = '#777';
  g.fillRect(0, 0, W, H);
  const at = (name: keyof Sheet['cell'], x: number, y: number, w: number, h: number, draw: (w: number, h: number) => void): void => {
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); draw(w, h); g.restore();
    cell[name] = [(x + 1.5) / W, 1 - (y + h - 1.5) / H, (x + w - 1.5) / W, 1 - (y + 1.5) / H];
  };
  const word = (s: string, x: number, y: number, px: number, max: number, fill: string, font = FONT, align: CanvasTextAlign = 'center', weight = '900'): void => { g.font = `${weight} ${px}px ${font}`; g.textAlign = align; g.textBaseline = 'middle'; g.fillStyle = fill; g.fillText(s, x, y, max); };
  const wheel = (x: number, y: number, r: number, rubber: string, rim: string): void => {
    g.save(); g.translate(x, y); g.fillStyle = rubber;
    for (let i = 0; i < 22; i++) { g.save(); g.rotate((i / 22) * Math.PI * 2); g.fillRect(-r * 0.09, -r * 1.05, r * 0.18, r * 0.2); g.restore(); }
    const disc = (q: number, c: string): void => { g.fillStyle = c; g.beginPath(); g.arc(0, 0, q, 0, Math.PI * 2); g.fill(); };
    disc(r * 0.97, rubber); disc(r * 0.6, rim); disc(r * 0.5, rubber);
    g.fillStyle = rim;
    for (let i = 0; i < 5; i++) { g.save(); g.rotate((i / 5) * Math.PI * 2); g.fillRect(-r * 0.09, -r * 0.55, r * 0.18, r * 0.5); g.restore(); }
    disc(r * 0.17, rim); disc(r * 0.07, rubber); g.restore();
  };
  const wrench = (x: number, y: number, l: number, a: number, c: string): void => {
    g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = c; g.fillRect(-l * 0.07, -l * 0.34, l * 0.14, l * 0.68);
    for (const e of [-1, 1]) { g.fillStyle = c; g.beginPath(); g.arc(0, e * l * 0.4, l * 0.17, 0, Math.PI * 2); g.fill(); g.fillStyle = '#ad1217'; if (e < 0) g.fillRect(-l * 0.07, -l * 0.62, l * 0.14, l * 0.24); else { g.beginPath(); g.arc(0, l * 0.4, l * 0.085, 0, Math.PI * 2); g.fill(); } }
    g.restore();
  };
  // Board above the door
  at('sign', 0, 0, 2048, 384, (w, h) => {
    const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#c21a1f'); q.addColorStop(1, '#97090f');
    g.fillStyle = q; g.fillRect(0, 0, w, h);
    g.fillStyle = '#14161a'; g.fillRect(0, h * 0.70, w, h * 0.30);
    g.fillStyle = '#ffc91f'; g.fillRect(0, h * 0.685, w, 9);
    wheel(152, h * 0.36, 118, '#111316', '#f4f5f6');
    wrench(w - 118, h * 0.36, 215, 0.62, '#f4f5f6'); wrench(w - 118, h * 0.36, 215, -0.62, '#ffc91f');
    g.lineJoin = 'round'; g.lineWidth = 16; g.strokeStyle = '#4c0508';
    g.font = `900 208px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.strokeText('AHMET BAYIK OTO', w / 2 + 14, h * 0.365, 1480);
    word('AHMET BAYIK OTO', w / 2 + 14, h * 0.365, 208, 1480, '#ffffff');
    word('Tamir  •  Lastik  •  4x4 Geliştirme', w / 2, h * 0.855, 92, 1800, '#ffd23c', PLAIN, 'center', '800');
    g.strokeStyle = '#f2f2f0'; g.lineWidth = 10; g.strokeRect(7, 7, w - 14, h - 14);
  });
  at('blade', 0, 392, 384, 384, (w, h) => {
    g.fillStyle = '#0f3c78'; g.fillRect(0, 0, w, h);
    wheel(w / 2, h * 0.40, 112, '#0a0b0d', '#eef1f4');
    g.fillStyle = '#ffc91f'; g.fillRect(0, h * 0.74, w, h * 0.26);
    word('OTO TAMİR', w / 2, h * 0.875, 62, w - 30, '#12161c');
    g.strokeStyle = '#fff'; g.lineWidth = 9; g.strokeRect(6, 6, w - 12, h - 12);
  });
  at('white', 392, 392, 24, 24, (w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); });
  // Flag by the law of 1983: distances in heights of the flag
  at('flag', 424, 392, 576, 384, (w, h) => {
    g.fillStyle = '#e30a17'; g.fillRect(0, 0, w, h);
    const disc = (x: number, r: number, c: string): void => { g.fillStyle = c; g.beginPath(); g.arc(x * h, h / 2, r * h, 0, Math.PI * 2); g.fill(); };
    disc(0.5, 0.25, '#fff'); disc(0.5625, 0.2, '#e30a17');
    g.fillStyle = '#fff'; g.beginPath();
    for (let i = 0; i < 10; i++) { const a = Math.PI + (i * Math.PI) / 5, r = i % 2 ? 0.125 * 0.382 : 0.125; g.lineTo((0.8208 + Math.cos(a) * r) * h, h / 2 + Math.sin(a) * r * h); }
    g.closePath(); g.fill();
  });
  at('tyres', 1008, 392, 340, 480, (w, h) => {
    const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#f6b21b'); q.addColorStop(1, '#e8730c'); g.fillStyle = q; g.fillRect(0, 0, w, h);
    word('ÇAMUR', w / 2, 60, 78, w - 30, '#17191c'); word('LASTİĞİ', w / 2, 122, 62, w - 40, '#fff');
    wheel(w / 2, 290, 126, '#131416', '#d9dde1');
    g.fillStyle = '#17191c'; g.fillRect(0, h - 56, w, 56); word('Kaymaz, bırakmaz', w / 2, h - 28, 32, w - 24, '#ffd23c', PLAIN, 'center', '800');
  });
  at('oil', 1356, 392, 340, 480, (w, h) => {
    g.fillStyle = '#0d3a2a'; g.fillRect(0, 0, w, h);
    word('MOTOR YAĞI', w / 2, 48, 50, w - 30, '#ffe06a');
    g.fillStyle = '#e9b81e'; g.beginPath(); g.roundRect(95, 120, 150, 262, 18); g.fill(); g.fillRect(110, 92, 52, 36);
    g.fillStyle = '#b3151b'; g.fillRect(95, 190, 150, 108); word('5W-30', w / 2, 226, 40, 134, '#fff'); word('4 LİTRE', w / 2, 268, 24, 130, '#ffe9a8', PLAIN, 'center', '800');
    word('10.000 km’de bir değiştir', w / 2, 428, 26, w - 26, '#fff', PLAIN, 'center', '700');
  });
  at('kit', 1704, 392, 340, 480, (w, h) => {
    g.fillStyle = '#17324f'; g.fillRect(0, 0, w, h); g.strokeStyle = 'rgba(160,200,240,0.18)'; g.lineWidth = 1;
    for (let i = 0; i < w; i += 20) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.stroke(); } for (let i = 0; i < h; i += 20) { g.beginPath(); g.moveTo(0, i); g.lineTo(w, i); g.stroke(); }
    word('4x4 YÜKSELTME', w / 2, 44, 38, w - 24, '#ffffff'); word('+5 cm', w / 2, 100, 60, w - 60, '#ffc91f');
    g.strokeStyle = '#eaf3fb'; g.lineWidth = 5; g.lineJoin = 'round'; g.beginPath();
    for (const [x, y] of [[30, 288], [32, 246], [96, 236], [128, 190], [214, 188], [232, 238], [300, 240], [310, 288]]) g.lineTo(x, y);
    g.closePath(); g.stroke(); wheel(92, 300, 36, '#0c1826', '#eaf3fb'); wheel(252, 300, 36, '#0c1826', '#eaf3fb');
    g.strokeStyle = '#ffc91f'; g.lineWidth = 6; g.beginPath(); for (let i = 0; i < 13; i++) g.lineTo(130 + (i % 2) * 74, 356 + i * 6.4); g.stroke();
    word('Süspansiyon • Yay • Amortisör', w / 2, 458, 23, w - 20, '#fff', PLAIN, 'center', '700');
  });
  at('prices', 0, 784, 400, 540, (w, h) => {
    g.fillStyle = '#f5f3ea'; g.fillRect(0, 0, w, h); g.fillStyle = '#b3151b'; g.fillRect(0, 0, w, 76); word('HİZMETLERİMİZ', w / 2, 40, 46, w - 24, '#fff');
    ['Yağ değişimi', 'Lastik ve balans', 'Fren bakımı', 'Aks ve diferansiyel', 'Yükseltme kiti', 'Vinç montajı', 'Motor yazılımı', 'Şnorkel'].forEach((s, i) => { word(s, 26, 116 + i * 47, 28, w - 90, '#1d2126', PLAIN, 'left', '700'); word('✓', w - 34, 116 + i * 47, 30, 40, '#23803a', PLAIN); g.fillStyle = '#c9c4b4'; g.fillRect(20, 138 + i * 47, w - 40, 1.5); });
    word('Veresiye yoktur', w / 2, h - 30, 30, w - 30, '#b3151b', PLAIN, 'center', '800');
  });
  at('calendar', 408, 784, 270, 400, (w, h) => {
    g.fillStyle = '#fdfdfb'; g.fillRect(0, 0, w, h); const q = g.createLinearGradient(0, 0, 0, 190); q.addColorStop(0, '#79b4e4'); q.addColorStop(0.6, '#e8eef2'); g.fillStyle = q; g.fillRect(0, 0, w, 190);
    g.fillStyle = '#5b6f80'; g.beginPath(); g.moveTo(0, 170); g.lineTo(70, 70); g.lineTo(118, 126); g.lineTo(178, 46); g.lineTo(w, 160); g.lineTo(w, 190); g.lineTo(0, 190); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(178, 46); g.lineTo(152, 82); g.lineTo(178, 76); g.lineTo(202, 86); g.fill(); g.fillStyle = '#3c5b35'; g.fillRect(0, 168, w, 24);
    word('OCAK', w / 2, 214, 30, w, '#b3151b');
    for (let d = 1; d <= 31; d++) { const c = (d + 3) % 7, r = Math.floor((d + 3) / 7); word(String(d), 28 + c * 36, 250 + r * 32, 20, 34, c === 6 ? '#c4161c' : '#22262b', PLAIN, 'center', '700'); }
  });
  at('clock', 686, 784, 256, 256, (w) => {
    const c = w / 2; g.fillStyle = '#b8b2a4'; g.fillRect(0, 0, w, w); g.fillStyle = '#15171a'; g.beginPath(); g.arc(c, c, c, 0, Math.PI * 2); g.fill(); g.fillStyle = '#fbfaf5'; g.beginPath(); g.arc(c, c, c * 0.88, 0, Math.PI * 2); g.fill();
    for (let i = 1; i <= 12; i++) { const a = (i / 6) * Math.PI; word(String(i), c + Math.sin(a) * 88, c - Math.cos(a) * 88, 28, 40, '#15171a', PLAIN, 'center', '800'); }
    const hand = (a: number, l: number, t: number, k: string): void => { g.strokeStyle = k; g.lineWidth = t; g.lineCap = 'round'; g.beginPath(); g.moveTo(c - Math.sin(a) * 14, c + Math.cos(a) * 14); g.lineTo(c + Math.sin(a) * l, c - Math.cos(a) * l); g.stroke(); };
    hand(5.35, 52, 9, '#15171a'); hand(0.95, 80, 6, '#15171a'); hand(3.6, 84, 2.5, '#c4161c');
  });
  at('open', 686, 1048, 256, 120, (w, h) => { g.fillStyle = '#0f7a35'; g.fillRect(0, 0, w, h); g.strokeStyle = '#fff'; g.lineWidth = 6; g.strokeRect(5, 5, w - 10, h - 10); word('AÇIK', w / 2, h / 2 + 4, 76, w - 40, '#fff'); });
  at('engine', 1008, 880, 480, 400, (w, h) => {
    g.fillStyle = '#ece7d8'; g.fillRect(0, 0, w, h); word('DİZEL MOTOR KESİTİ', w / 2, 32, 32, w - 30, '#1d2126');
    g.fillStyle = '#8e979f'; g.fillRect(90, 120, 300, 170); g.fillStyle = '#6d757c'; g.fillRect(110, 290, 260, 50); g.fillStyle = '#a9b1b8'; g.fillRect(90, 82, 300, 38);
    for (let i = 0; i < 4; i++) { const x = 126 + i * 66, d = i === 1 || i === 2 ? 26 : 0; g.fillStyle = '#f7f6f1'; g.fillRect(x - 24, 122, 48, 130); g.fillStyle = '#c94a2c'; g.fillRect(x - 24, 122, 48, 14 + d); g.fillStyle = '#4b5258'; g.fillRect(x - 22, 138 + d, 44, 40); g.strokeStyle = '#4b5258'; g.lineWidth = 9; g.beginPath(); g.moveTo(x, 170 + d); g.lineTo(x + (d ? 10 : -10), 286); g.stroke(); }
    g.fillStyle = '#2f353a'; g.beginPath(); g.arc(66, 250, 38, 0, Math.PI * 2); g.arc(424, 236, 46, 0, Math.PI * 2); g.fill();
    ['Piston', 'Segman', 'Biyel', 'Krank'].forEach((s, i) => word(`${i + 1}. ${s}`, 60 + i * 112, 372, 22, 105, '#1d2126', PLAIN, 'left', '700'));
  });
  return { map: texture(g), cell };
}

/** Steps along a length, with extra lines at the edges of openings */
export const steps = (a: number, b: number, d: number, extra: number[] = []): number[] => {
  const n = Math.max(1, Math.round((b - a) / d)), l = [...Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n), ...extra.filter((e) => e > a && e < b)].sort((x, y) => x - y);
  return l.filter((v, i) => i === 0 || v - l[i - 1] > 1e-3 || extra.includes(v));
};

export class AutoShop {
  readonly root = new THREE.Group();
  readonly solids: ShopSolid[] = [];
  /** Where a truck stands */
  readonly bay = { x: DOOR.x, z: -0.1 };
  /** Where the mechanic stands and which way he looks (0 = towards the door) */
  readonly man = { x: 2.55, z: 1.7, yaw: -Math.PI / 2 - 0.25 };
  private closed = 0;
  private readonly curtain: THREE.Mesh;
  private readonly slat = { h: 0.1, indices: 0, count: 0 };
  private readonly out: THREE.Mesh;
  private readonly lit: THREE.MeshStandardMaterial;
  /** Light of the ceiling lamps on everything inside; a uniform, so that no lamp has to be added */
  private readonly glow = { value: 0.15 };
  private readonly trash: Array<{ dispose(): void }> = [];

  constructor(ground: Ground) {
    const g = (x: number, z: number): number => ground(x, z);
    const grime = plaster(), pics = pictures(), floorMap = concrete(), P = pics.cell;
    const outside = weatherSurface(new THREE.MeshStandardMaterial({ map: grime, vertexColors: true, roughness: 0.86, metalness: 0.02 }));
    const inside = this.lamped(new THREE.MeshStandardMaterial({ map: grime, vertexColors: true, roughness: 0.62, metalness: 0.05 }));
    const prints = this.lamped(new THREE.MeshStandardMaterial({ map: pics.map, vertexColors: true, roughness: 0.7 }));
    const slab = this.lamped(new THREE.MeshStandardMaterial({ map: floorMap, vertexColors: true, roughness: 0.55 }));
    const glass = new THREE.MeshStandardMaterial({ color: 0x9fb8c4, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.26, depthWrite: false, side: THREE.DoubleSide });
    this.lit = new THREE.MeshStandardMaterial({ map: pics.map, vertexColors: true, roughness: 0.5, emissive: 0xffffff, emissiveMap: pics.map, emissiveIntensity: 0.55 });
    this.trash.push(grime, pics.map, floorMap, outside, inside, prints, slab, glass, this.lit);

    const O = new Heap(), S = new Heap(), F = new Heap(), L = new Heap(), A = new Heap();
    this.walls(O, S, g);
    this.roof(O, S, L, P.white);
    this.front(O, F, L, A, P, g);
    this.yard(O, g);
    this.furnish(F, A, P, g);

    this.out = O.mesh(outside, true);
    const room = S.mesh(inside, false), things = F.mesh(inside, true), art = A.mesh(prints, false), lights = L.mesh(this.lit, false, false);
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(WIN.x1 - WIN.x0, WIN.y1 - WIN.y0).translate((WIN.x0 + WIN.x1) / 2, (WIN.y0 + WIN.y1) / 2, HZ - 0.1), glass);
    pane.renderOrder = 3;
    // The floor lies a little above the ground it follows
    const fx = steps(-IX, IX, 0.5), fz = steps(-IZ, HZ, 0.5), slabGeo = new Heap().sheet(fx, fz, (x, z) => [x, Math.max(g(x, z), (g(x - 0.25, z) + g(x + 0.25, z)) / 2, (g(x, z - 0.25) + g(x, z + 0.25)) / 2) + 0.028, z], [0, 1, 0], 0xffffff).mesh(slab, false);
    const uv = slabGeo.geometry.attributes.uv, pos = slabGeo.geometry.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) + IX) / (2 * IX), 1 - Math.min(1, (pos.getZ(i) + IZ) / (2 * IZ)));
    slabGeo.geometry.computeVertexNormals();
    this.curtain = this.shutterMesh(inside, g);
    this.root.add(this.out, room, things, slabGeo, art, lights, this.curtain, pane);
    this.root.name = 'AutoShop';
    this.shutter = 0;
  }

  /** 0 = open, 1 = closed */
  get shutter(): number { return this.closed; }
  set shutter(v: number) {
    this.closed = Math.max(0, Math.min(1, v));
    const up = (1 - this.closed) * (DOOR.h - 0.12), { h, indices, count } = this.slat;
    this.curtain.position.y = up;
    // Slats that have reached the drum behind the lintel are rolled up
    this.curtain.geometry.setDrawRange(0, Math.max(1, Math.min(count, Math.ceil((DOOR.h + 0.18 - up) / h))) * indices);
  }

  /** Inside view: roof and walls throw no shadow, the lamps shine */
  indoor(on: boolean): void {
    this.out.castShadow = !on;
    this.curtain.castShadow = !on;
    this.glow.value = on ? 0.42 : 0.15;
    this.lit.emissiveIntensity = on ? 2.6 : 0.55;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((o) => { (o as THREE.Mesh).geometry?.dispose(); });
    for (const t of this.trash) t.dispose();
  }

  private lamped<M extends THREE.MeshStandardMaterial>(m: M): M {
    m.customProgramCacheKey = () => 'auto-shop-inside';
    m.onBeforeCompile = (s) => {
      s.uniforms.uLamps = this.glow;
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uLamps;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uLamps * (0.68 + 0.32 * inverseTransformDirection(normal, viewMatrix).y);');
    };
    return m;
  }

  private solid(x: number, z: number, hx: number, hz: number, h: number): void { this.solids.push({ x, z, hx, hz, h }); }

  private walls(O: Heap, S: Heap, g: Ground): void {
    const cream = col(0xd9d2bf), blue = col(0x2f5f86), mud = col(0x5d4b38), dark = col(0x8d8674), soot = col(0x4b4842);
    /** Painted wall with a blue foot, spattered from below and streaked from above */
    const paint = (side: number) => (x: number, y: number, z: number): THREE.Color => {
      const h = y - g(x, z), s = side + (Math.abs(x) > HX - 0.01 ? z : x), n = rnd(Math.round(s * 2) * 1.7 + side);
      let c = y < 1.12 ? blue.clone() : cream.clone();
      c = mix(c, dark, 0.10 + 0.22 * n * Math.max(0, (y - 2.6) / 2));
      return mix(c, mud, 0.85 * Math.exp(-Math.max(0, h) / (0.16 + 0.20 * n)));
    };
    const inner = (x: number, y: number, z: number): THREE.Color => {
      const h = y - g(x, z), e = Math.min(IX - Math.abs(x) < 0.02 ? 9 : IX - Math.abs(x), IZ - Math.abs(z) < 0.02 ? 9 : IZ - Math.abs(z));
      let c = y < 1.32 ? col(0x4c7f93) : col(0xc9c6ba);
      if (Math.abs(y - 1.35) < 0.03) c = col(0x23303a);
      c = mix(c, soot, 0.65 * Math.exp(-Math.max(0, h) / 0.22) + 0.30 * Math.exp(-e / 0.35));
      return mix(c, col(0x8f8a7e), 0.35 * Math.max(0, (y - 2.8) / 1.8));
    };
    const door: Cell = [D0, -9, D1, DOOR.h], win: Cell = [WIN.x0, WIN.y0, WIN.x1, WIN.y1];
    // The dirt follows the ground, the painted foot is level
    const rows = [-1, 0, 0.12, 0.3, 1.119, 1.121, 1.6], place = (r: number, gy: number): number => (r <= 0.3 ? gy + r : r);
    const wall = (H: Heap, ss: number[], top: (s: number) => number, at: (s: number) => [number, number], out: [number, number, number], tone: Tone, rr: number[], holes: Cell[] = []): void => {
      const ts = [...rr, ...Array.from({ length: 6 }, (_, i) => 2 + i)];
      H.sheet(ss, ts, (s, t) => { const [x, z] = at(s), k = t >= 2 ? 1.9 + ((top(s) - 1.9) * (t - 2)) / 5 : place(t, g(x, z)); return [x, k, z]; }, out, tone, holes);
    };
    const zs = steps(-HZ, HZ, 0.8), xs = steps(-HX, HX, 0.8), iz = [-IZ, -IZ + 0.3, ...steps(-IZ + 0.8, IZ - 0.8, 1), IZ - 0.3, IZ], ix = [-IX, -IX + 0.3, ...steps(-IX + 0.8, IX - 0.8, 1), IX - 0.3, IX], rin = [-0.3, 0, 0.12, 0.3, 1.319, 1.321, 1.379, 1.381, 1.6];
    wall(O, zs, roofY, (z) => [-HX, z], [-1, 0, 0], paint(1), rows);
    wall(O, zs, roofY, (z) => [HX, z], [1, 0, 0], paint(2), rows);
    wall(O, xs, () => ROOF_B, (x) => [x, -HZ], [0, 0, -1], paint(3), rows);
    wall(S, iz, roofY, (z) => [-IX, z], [1, 0, 0], inner, rin);
    wall(S, iz, roofY, (z) => [IX, z], [-1, 0, 0], inner, rin);
    wall(S, ix, () => roofY(-IZ), (x) => [x, -IZ], [0, 0, 1], inner, rin);
    // The front has openings, so its rows are plain heights
    const holes = [door, win], fs = steps(-HX, HX, 0.55, [D0, D1, WIN.x0, WIN.x1]), ys = [-1.2, -0.3, 0, 0.12, 0.3, 0.6, WIN.y0, 1.119, 1.121, 1.7, WIN.y1, 3, DOOR.h, 4.3, 5, FACE];
    O.sheet(fs, ys, (x, y) => [x, y, HZ], [0, 0, 1], paint(4), holes);
    S.sheet(steps(-IX, IX, 0.55, [D0, D1, WIN.x0, WIN.x1]), [-0.6, 0, 0.12, 0.3, 0.7, WIN.y0, 1.319, 1.321, 1.379, 1.381, 1.8, WIN.y1, 3, DOOR.h, 4.2, 4.8], (x, y) => [x, y, IZ], [0, 0, -1], inner, holes);
    // Parapet: back, top and sides
    O.sheet([-HX, HX], [ROOF_F - 0.4, FACE], (x, y) => [x, y, IZ], [0, 0, -1], () => dark.clone());
    for (const e of [-1, 1]) O.sheet([IZ, HZ], [ROOF_F - 0.1, FACE], (z, y) => [e * HX, y, z], [e, 0, 0], () => cream.clone());
    O.box(SHOP.width + 0.14, 0.07, T + 0.14, 0, FACE, HZ - T / 2, 0x7d4a38);
    // Edges of the openings
    const jamb = col(0xb9b19d);
    for (const [x, n, y0, y1] of [[D0, 1, -1.2, DOOR.h], [D1, -1, -1.2, DOOR.h], [WIN.x0, 1, WIN.y0, WIN.y1], [WIN.x1, -1, WIN.y0, WIN.y1]]) O.sheet([IZ, HZ], steps(y0, y1, 0.6), (z, y) => [x, y, z], [n, 0, 0], (_, y) => mix(jamb, mud, 0.8 * Math.exp(-Math.max(0, y - g(x, HZ)) / 0.3)));
    for (const [x0, x1, y, n] of [[D0, D1, DOOR.h, -1], [WIN.x0, WIN.x1, WIN.y1, -1], [WIN.x0, WIN.x1, WIN.y0, 1]]) O.sheet([x0, x1], [IZ, HZ], (x, z) => [x, y, z], [0, n, 0], () => jamb.clone());
    this.solid(-HX + T / 2, 0, T / 2, HZ, 4.2);
    this.solid(HX - T / 2, 0, T / 2, HZ, 4.2);
    this.solid(0, -HZ + T / 2, HX, T / 2, 4.2);
    this.solid((-HX + D0) / 2, HZ - T / 2, (D0 + HX) / 2, T / 2, 4.2);
    this.solid((HX + D1) / 2, HZ - T / 2, (HX - D1) / 2, T / 2, 4.2);
  }

  private roof(O: Heap, S: Heap, L: Heap, white: Cell): void {
    // Trapezoid sheet, ribs down the slope
    const over = 0.35, w = SHOP.width + 2 * over, n = Math.round(w / 0.3), p = w / n, rust = col(0x7c4a2c), tin = col(0x8c949a);
    const tone = (x: number, _: number, z: number): THREE.Color => mix(tin, rust, Math.max(0, rnd(Math.round(x / 0.9) * 3.1 + Math.round(z / 2) * 7.7) - 0.62) * 1.5 + 0.12 * Math.max(0, -z / HZ));
    const zz = [-HZ - over, -2.6, 0, 2.6, IZ];
    const lift = (z: number): number => roofY(z) + 0.05;
    for (let i = 0; i < n; i++) {
      const x = -w / 2 + i * p, prof: Array<[number, number]> = [[0, 0], [0.5, 0], [0.62, 0.05], [0.88, 0.05], [1, 0]];
      for (let k = 0; k < 4; k++) {
        const [a, ya] = prof[k], [b, yb] = prof[k + 1], nx = -(yb - ya), ny = (b - a) * p, l = Math.hypot(nx, ny);
        O.sheet([0, 1], zz, (s, z) => [x + (s ? b : a) * p, lift(z) + (s ? yb : ya), z], [nx / l, ny / l, 0], tone);
      }
    }
    // Underneath: smooth sheet on purlins and four beams; the eaves close with a board
    S.sheet(steps(-IX, IX, 1.1), steps(-IZ, IZ, 1.1), (x, z) => [x, roofY(z) - 0.02, z], [0, -1, 0], (x, _, z) => col(0x767b7e, 0.85 + 0.2 * rnd(Math.round(x) + Math.round(z) * 3)));
    for (let z = -4.6; z < 4.9; z += 1.15) S.box(2 * IX, 0.09, 0.06, 0, roofY(z) - 0.12, z, 0x565c61);
    for (const x of [-3.9, -1.3, 1.3, 3.9]) for (const [bw, bh, y] of [[0.13, 0.018, -0.13], [0.018, 0.24, -0.36], [0.13, 0.018, -0.375]]) S.box(bw, bh, 2 * IZ, x, (roofY(0) + y), 0, 0x9d3326, 0, -Math.atan((ROOF_F - ROOF_B) / SHOP.depth));
    O.box(w, 0.16, 0.03, 0, lift(-HZ - over) - 0.13, -HZ - over, 0x5f666b);
    for (const e of [-1, 1]) O.box(0.03, 0.16, SHOP.depth + over, e * (w / 2 - 0.01), roofY(-over / 2) - 0.07, -over / 2 - 0.1, 0x5f666b, 0, -Math.atan((ROOF_F - ROOF_B) / SHOP.depth));
    O.sheet([-w / 2, w / 2], [-HZ - over, IZ], (x, z) => [x, roofY(z) - 0.03, z], [0, -1, 0], 0x4d5256);
    // Gutter and downpipe at the back
    O.box(w, 0.10, 0.12, 0, lift(-HZ - over) - 0.17, -HZ - over - 0.07, 0x767d82);
    O.bar([HX - 0.3, -0.4, -HZ - 0.08], [HX - 0.3, ROOF_B - 0.1, -HZ - 0.08], 0.05, 0x767d82);
    // Strip lamps
    for (const x of [-3.0, 1.4]) for (const z of [-2.7, 0.6, 3.2]) {
      const y = roofY(z) - 0.52;
      S.box(0.20, 0.05, 1.56, x, y + 0.04, z, 0xe8eaec);
      for (const e of [-0.6, 0.6]) S.bar([x, y + 0.08, z + e], [x, roofY(z) - 0.04, z + e], 0.006, 0x33373a, 4);
      for (const e of [-0.055, 0.055]) L.add(new THREE.CylinderGeometry(0.018, 0.018, 1.48, 8).rotateX(Math.PI / 2).translate(x + e, y + 0.025, z), 0xffffff, white);
    }
  }

  private front(O: Heap, F: Heap, L: Heap, A: Heap, P: Sheet['cell'], g: Ground): void {
    // Board: steel box, lit face, three arm lamps
    const sw = 10.1, sh = 1.86, sy = 3.84;
    O.box(sw + 0.12, sh + 0.12, 0.16, 0, sy - 0.06, HZ + 0.09, 0x2a2d31);
    L.add(new THREE.PlaneGeometry(sw, sh).translate(0, sy + sh / 2, HZ + 0.176), 0xffffff, P.sign);
    for (const x of [-3.4, 0, 3.4]) {
      O.bar([x, FACE + 0.02, HZ - 0.05], [x, FACE + 0.28, HZ + 0.35], 0.016, 0x202225, 6);
      O.bar([x, FACE + 0.28, HZ + 0.35], [x, FACE + 0.20, HZ + 0.62], 0.016, 0x202225, 6);
      O.add(new THREE.CylinderGeometry(0.05, 0.13, 0.15, 14, 1, false).rotateX(0.5).translate(x, FACE + 0.15, HZ + 0.64), 0x202225);
      L.add(new THREE.CircleGeometry(0.115, 14).rotateX(Math.PI / 2 + 0.5).translate(x, FACE + 0.075, HZ + 0.605), 0xfff0cc, P.white);
    }
    // Sign that sticks out at the corner
    const bx = HX - 0.30;
    O.box(0.09, 0.98, 0.98, bx, 2.62, HZ + 0.72, 0x2a2d31);
    for (const e of [-1, 1]) L.add(new THREE.PlaneGeometry(0.9, 0.9).rotateY((e * Math.PI) / 2).translate(bx + e * 0.047, 3.11, HZ + 0.72), 0xffffff, P.blade);
    for (const y of [2.75, 3.45]) O.bar([bx, y, HZ], [bx, y, HZ + 0.3], 0.02, 0x202225, 6);
    // Window: frame, bars, notice; the office desk stands behind it
    const cx = (WIN.x0 + WIN.x1) / 2, ww = WIN.x1 - WIN.x0, wh = WIN.y1 - WIN.y0, wz = HZ - 0.1;
    for (const x of [WIN.x0 + 0.03, cx, WIN.x1 - 0.03]) O.box(0.06, wh, 0.07, x, WIN.y0, wz, 0xe9ebe8);
    for (const y of [WIN.y0, WIN.y1 - 0.06]) O.box(ww, 0.06, 0.07, cx, y, wz, 0xe9ebe8);
    O.box(ww + 0.24, 0.06, 0.24, cx, WIN.y0 - 0.06, HZ + 0.04, 0xa9a290);
    // Striped awning of canvas on two arms
    for (let i = 0; i < 9; i++) O.sheet([0, 1], [0, 1], (s, t) => [WIN.x0 - 0.1 + ((i + s) * (ww + 0.2)) / 9, WIN.y1 + 0.52 - t * 0.34, HZ + 0.02 + t * 0.78], [0, 0.92, 0.4], i % 2 ? 0xe8e4d8 : 0xb3231f).box((ww + 0.2) / 9, 0.13, 0.012, WIN.x0 - 0.1 + ((i + 0.5) * (ww + 0.2)) / 9, WIN.y1 + 0.05, HZ + 0.80, i % 2 ? 0xe8e4d8 : 0xb3231f);
    for (const x of [WIN.x0 - 0.08, WIN.x1 + 0.08]) O.bar([x, WIN.y1 + 0.1, HZ], [x, WIN.y1 + 0.17, HZ + 0.78], 0.012, 0x33373a, 5);
    A.add(new THREE.PlaneGeometry(0.5, 0.235).translate(WIN.x0 + 0.5, WIN.y0 + 0.36, HZ - 0.085), 0xffffff, P.open);
    // Guides of the shutter, box of its drum, chain, kerbs
    for (const x of [D0 - 0.03, D1 + 0.03]) F.box(0.12, DOOR.h + 0.1, 0.10, x, g(x, IZ) - 0.05, IZ - 0.06, 0x6f767b);
    F.box(DOOR.w + 0.3, 0.46, 0.44, DOOR.x, DOOR.h - 0.02, IZ - 0.23, 0x9aa1a5);
    for (const y of [0.0, 0.42]) F.box(DOOR.w + 0.32, 0.03, 0.46, DOOR.x, DOOR.h - 0.02 + y, IZ - 0.23, 0x6f767b);
    F.box(0.2, 0.3, 0.2, D1 + 0.28, DOOR.h + 0.05, IZ - 0.2, 0x2f5f86);
    for (const e of [0.02, -0.03]) F.bar([D1 + 0.28 + e, 1.2, IZ - 0.32], [D1 + 0.28 + e, DOOR.h + 0.1, IZ - 0.32], 0.007, 0xb5babd, 4);
    // Posts that keep trucks off the wall
    for (const x of [D0 - 0.28, D1 + 0.28]) {
      const y = g(x, HZ + 0.4), z = HZ + 0.4;
      for (let i = 0; i < 6; i++) O.add(new THREE.CylinderGeometry(0.075, 0.075, 0.18, 14).translate(x, y - 0.05 + i * 0.18, z), i % 2 ? 0x17181a : 0xe0a512);
      O.add(new THREE.SphereGeometry(0.075, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, y + 0.94, z), 0x17181a);
      this.solid(x, z, 0.08, 0.08, 1);
    }
    // Lamp beside the door
    O.box(0.12, 0.2, 0.06, D0 - 0.5, 2.62, HZ + 0.03, 0x202225);
    O.bar([D0 - 0.5, 2.78, HZ + 0.04], [D0 - 0.5, 2.86, HZ + 0.26], 0.018, 0x202225, 6);
    O.add(new THREE.CylinderGeometry(0.05, 0.15, 0.12, 14).translate(D0 - 0.5, 2.83, HZ + 0.28), 0x202225);
    L.add(new THREE.SphereGeometry(0.075, 12, 8).translate(D0 - 0.5, 2.76, HZ + 0.28), 0xffe6b0, P.white);
    A.add(new THREE.PlaneGeometry(0.62, 0.84).translate(-4.62, 1.72, HZ + 0.012), 0xffffff, P.prices);
  }

  private yard(O: Heap, g: Ground): void {
    // Apron of concrete, laid over the ground, with a broken edge
    const x0 = D0 - 0.75, x1 = D1 + 0.75, z1 = HZ + 3.3, h = 0.045, stone = col(0x8f8b83), wet = col(0x5b5449), black = col(0x2c2a28);
    const edge = (x: number, z: number): number => (z > HZ + 3 ? HZ + 3 + rnd(Math.round(x * 3)) * 0.3 : z);
    O.sheet(steps(x0, x1, 0.45), steps(HZ - T, z1, 0.45), (x, z) => [x, g(x, edge(x, z)) + h, edge(x, z)], [0, 1, 0], (x, _, z) => {
      const t = Math.min(Math.abs(x - DOOR.x - 0.8), Math.abs(x - DOOR.x + 0.8)), e = Math.min(x - x0, x1 - x, z1 - z);
      return mix(mix(mix(stone, wet, 0.5 * rnd(Math.round(x * 2.2) + Math.round(z * 2.2) * 9)), black, 0.45 * Math.exp(-((t / 0.2) ** 2))), wet, 0.6 * Math.exp(-Math.max(0, e) / 0.25));
    });
    for (const [x, n] of [[x0, -1], [x1, 1]]) O.sheet(steps(HZ, z1, 0.45), [-0.4, 1], (z, t) => [x, g(x, edge(x, z)) + (t > 0 ? h : t), edge(x, z)], [n, 0, 0], () => wet.clone());
    O.sheet(steps(x0, x1, 0.45), [-0.4, 1], (x, t) => [x, g(x, edge(x, z1)) + (t > 0 ? h : t), edge(x, z1)], [0, 0, 1], () => wet.clone());
    // Tyres, drums, an old axle
    const stack = (x: number, z: number, n: number, r: number): void => { const y = g(x, z); for (let i = 0; i < n; i++) O.tyre(x + (rnd(x + i) - 0.5) * 0.08, y + i * 0.235, z + (rnd(z + i) - 0.5) * 0.08, r, 0.235, true, rnd(i) * 3); this.solid(x, z, r, r, n * 0.235); };
    stack(3.25, HZ + 0.55, 4, 0.39);
    stack(4.12, HZ + 0.5, 3, 0.41);
    { const x = 3.9, z = HZ + 1.22, y = g(x, z); O.tyre(x, y - 0.01, z, 0.41, 0.26, false, 0.95); this.solid(x, z, 0.3, 0.3, 0.8); }
    for (const [x, z, c] of [[-4.95, HZ + 0.45, 0x23568c], [-4.3, HZ + 0.50, 0xa83a22], [-4.72, HZ + 1.06, 0x3c5c3a]]) { O.drum(x, g(x, z), z, c); this.solid(x, z, 0.3, 0.3, 0.9); }
    {
      const x = -HX - 0.55, z = 2.2, y = g(x, z), rust = 0x6b4630, iron = 0x4a4542;
      for (const e of [-1, 1]) O.box(0.5, 0.14, 0.14, x, y, z + e * 0.6, 0x7a6046);
      O.bar([x, y + 0.26, z - 0.82], [x, y + 0.26, z + 0.82], 0.055, rust, 10);
      O.add(new THREE.SphereGeometry(0.19, 14, 10).scale(1, 1, 0.75).translate(x, y + 0.28, z + 0.12), iron);
      O.bar([x, y + 0.28, z + 0.12], [x + 0.30, y + 0.28, z + 0.12], 0.07, iron, 10, 0.045);
      for (const e of [-1, 1]) { O.add(new THREE.CylinderGeometry(0.17, 0.17, 0.09, 16).rotateX(Math.PI / 2).translate(x, y + 0.26, z + e * 0.82), rust); O.add(new THREE.CylinderGeometry(0.06, 0.06, 0.18, 10).rotateX(Math.PI / 2).translate(x, y + 0.26, z + e * 0.85), iron); }
      this.solid(x, z, 0.3, 0.95, 0.5);
      stack(-HX - 0.62, 3.9, 3, 0.38);
    }
    // Side walls: high windows, box of the air conditioner
    for (const z of [-2.7, 0.9]) for (const e of [-1, 1]) {
      O.box(0.06, 0.74, 1.72, e * (HX + 0.01), 2.55, z, 0xe4e6e2);
      O.box(0.07, 0.62, 1.6, e * (HX + 0.012), 2.61, z, 0x27343c);
      for (const f of [-0.27, 0.27]) O.box(0.08, 0.62, 0.035, e * (HX + 0.012), 2.61, z + f * 1.6, 0xe4e6e2);
    }
    O.box(0.34, 0.6, 0.85, HX + 0.24, 2.2, 3.6, 0xdfe1de);
    O.add(new THREE.CylinderGeometry(0.23, 0.23, 0.02, 18).rotateZ(Math.PI / 2).translate(HX + 0.415, 2.5, 3.5), 0x3a4146);
    for (const f of [-0.3, 0.3]) O.box(0.36, 0.04, 0.04, HX + 0.18, 2.15, 3.6 + f, 0x33373a);
  }

  private furnish(F: Heap, A: Heap, P: Sheet['cell'], g: Ground): void {
    const low = (x: number, z: number, hx: number, hz: number): number => Math.min(g(x - hx, z - hz), g(x + hx, z - hz), g(x - hx, z + hz), g(x + hx, z + hz), g(x, z)) + 0.02;
    const RED = 0xb3161a, STEEL = 0x9aa1a7, IRON = 0x2b2f33, WOOD = 0x8d6a45;
    /** Tool cabinet: drawers with bright handles, front along +z before turning */
    const cabinet = (x: number, z: number, w: number, h: number, d: number, yaw: number, hex: number, rows: number): void => {
      const c = Math.cos(yaw), s = Math.sin(yaw), y = low(x, z, 0.3, 0.3), put = (bw: number, bh: number, bl: number, a: number, b: number, e: number, t: Tone): void => { F.box(bw, bh, bl, x + a * c + e * s, y + b, z - a * s + e * c, t, yaw); };
      for (const e of [-1, 1]) for (const f of [-1, 1]) put(0.05, 0.12, 0.10, e * (w / 2 - 0.08), 0, f * (d / 2 - 0.09), IRON);
      put(w, h - 0.12, d, 0, 0.12, 0, hex);
      put(w + 0.03, 0.035, d + 0.03, 0, h, 0, IRON);
      const rh = (h - 0.2) / rows;
      for (let i = 0; i < rows; i++) { put(w - 0.07, rh - 0.018, 0.02, 0, 0.16 + i * rh, d / 2 + 0.006, () => col(hex, 0.82)); put(w - 0.14, 0.022, 0.022, 0, 0.16 + (i + 1) * rh - 0.05, d / 2 + 0.024, 0xd5dadd); }
    };
    // --- Back wall: tyre rack, red cabinets, bench with vice and pegboard, compressor ---
    const bz = -IZ;
    {
      const x = -4.15, w = 2.1, d = 0.62, y = low(x, bz + d / 2, w / 2, d / 2);
      for (const e of [-1, 1]) for (const f of [0.04, d - 0.04]) F.box(0.05, 2.45, 0.05, x + e * (w / 2), y, bz + f, 0x2f5f86);
      for (const h of [0.18, 1.0, 1.82]) {
        for (const f of [0.10, d - 0.06]) F.box(w, 0.05, 0.05, x, y + h, bz + f, 0xd98a1a);
        for (let i = 0; i < 5; i++) F.tyre(x - w / 2 + 0.25 + i * 0.40, y + h + 0.03, bz + d / 2 + 0.03, h > 1.5 ? 0.33 : 0.37, 0.25, false, 0, i === (h < 0.5 ? 1 : 3) && h < 1.5 ? 0xb4bac0 : 0);
      }
      this.solid(x, bz + d / 2, w / 2, d / 2, 2.4);
    }
    cabinet(-2.35, bz + 0.29, 0.95, 1.02, 0.5, 0, RED, 6);
    cabinet(-1.35, bz + 0.29, 0.95, 1.02, 0.5, 0, RED, 5);
    F.box(0.86, 0.42, 0.40, -2.35, g(-2.35, bz + 0.3) + 1.08, bz + 0.26, RED).box(0.80, 0.02, 0.02, -2.35, g(-2.35, bz + 0.3) + 1.30, bz + 0.47, 0xd5dadd);
    F.box(0.32, 0.24, 0.22, -1.5, g(-1.35, bz + 0.3) + 1.06, bz + 0.26, 0xe0a512).box(0.24, 0.10, 0.02, -1.5, g(-1.35, bz + 0.3) + 1.14, bz + 0.375, 0x17191c);
    this.solid(-1.85, bz + 0.28, 1.0, 0.28, 1.1);
    {
      const x = 1.0, w = 3.3, d = 0.68, y = low(x, bz + d / 2, w / 2, d / 2), top = y + 0.9;
      F.box(w, 0.07, d, x, top, bz + d / 2, WOOD).box(w, 0.012, d * 0.9, x, top + 0.068, bz + d / 2, 0x6f7479);
      for (const e of [-1, 0, 1]) for (const f of [0.08, d - 0.08]) F.box(0.08, 0.9, 0.08, x + e * (w / 2 - 0.08), y, bz + f, IRON);
      F.box(w - 0.2, 0.035, d - 0.12, x, y + 0.22, bz + d / 2, WOOD);
      for (let i = 0; i < 5; i++) F.box(0.34, 0.2 + 0.1 * rnd(i), 0.36, x - 1.25 + i * 0.6, y + 0.25, bz + d / 2, [0x2f5f86, 0x6b573f, 0xb8472b, 0x4a4f54, 0x3c5c3a][i]);
      // Vice
      const vx = x + 1.2, vz = bz + d - 0.12, vy = top + 0.08;
      F.add(new THREE.CylinderGeometry(0.09, 0.11, 0.06, 14).translate(vx, vy + 0.03, vz), 0x1f4f7a).box(0.13, 0.10, 0.18, vx, vy + 0.05, vz, 0x1f4f7a).box(0.17, 0.08, 0.05, vx, vy + 0.13, vz + 0.02, 0x1f4f7a).box(0.17, 0.14, 0.05, vx, vy + 0.07, vz + 0.13, 0x1f4f7a);
      F.bar([vx, vy + 0.10, vz], [vx, vy + 0.10, vz + 0.26], 0.017, 0xc4c9cd).bar([vx - 0.11, vy + 0.10, vz + 0.245], [vx + 0.11, vy + 0.10, vz + 0.245], 0.009, 0xc4c9cd, 6);
      // Things on the bench: head of an engine, grinder, cans, a radio
      F.box(0.52, 0.12, 0.2, x - 0.1, top + 0.08, bz + 0.30, 0x8b9196, 0.12); for (let i = 0; i < 4; i++) F.add(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 10).translate(x - 0.28 + i * 0.12, top + 0.21, bz + 0.32 - i * 0.012), 0x33373a);
      F.bar([x + 0.45, top + 0.12, bz + 0.40], [x + 0.72, top + 0.12, bz + 0.46], 0.035, 0x1d7a4a, 10).add(new THREE.CylinderGeometry(0.06, 0.06, 0.012, 14).translate(x + 0.75, top + 0.10, bz + 0.47), 0x33373a);
      for (const [i, h] of [[0, 0xb3161a], [1, 0xe0a512], [2, 0x2f5f86]]) F.add(new THREE.CylinderGeometry(0.035, 0.035, 0.2, 10).translate(x - 0.62 - i * 0.1, top + 0.18, bz + 0.2), h);
      F.box(0.34, 0.19, 0.13, x - 1.3, top + 0.08, bz + 0.16, 0x24272b, 0.2); for (const e of [-0.1, 0.1]) F.add(new THREE.CylinderGeometry(0.055, 0.055, 0.012, 12).rotateX(Math.PI / 2).rotateY(0.2).translate(x - 1.285 + e, top + 0.17, bz + 0.227 - e * 0.2), 0x8b9196);
      // Pegboard with spanners in order of size, hammers, screwdrivers, saw
      const py = y + 1.38, pz = bz + 0.03, ph = 1.12;
      F.box(w - 0.1, ph, 0.035, x, py, pz - 0.012, 0xb98d58).box(w - 0.02, 0.04, 0.05, x, py + ph, pz, 0x6d4d2c).box(w - 0.02, 0.04, 0.05, x, py - 0.04, pz, 0x6d4d2c);
      const f = pz + 0.02;
      for (let i = 0; i < 9; i++) { const l = 0.17 + i * 0.025, X = x - 1.48 + i * 0.105, Y = py + 0.98 - l; F.box(0.022, l, 0.012, X, Y, f, 0xc9ced2); for (const v of [0, l]) F.add(new THREE.CylinderGeometry(0.026 + i * 0.0015, 0.026 + i * 0.0015, 0.014, 6).rotateX(Math.PI / 2).translate(X, Y + v, f), 0xc9ced2); }
      for (let i = 0; i < 7; i++) { const X = x - 0.42 + i * 0.085; F.bar([X, py + 0.96, f + 0.02], [X, py + 0.84, f + 0.02], 0.017, [0xb3161a, 0xe0a512, 0x2f5f86][i % 3], 8).bar([X, py + 0.84, f + 0.02], [X, py + 0.68 - 0.02 * (i % 3), f + 0.02], 0.006, 0xc9ced2, 5); }
      for (let i = 0; i < 3; i++) { const X = x + 0.36 + i * 0.22; F.bar([X, py + 0.58, f + 0.02], [X, py + 0.96, f + 0.02], 0.015, 0x9b7a4e, 8).box(0.13 + i * 0.02, 0.05, 0.05, X, py + 0.92, f + 0.02, i === 1 ? 0x17181a : 0x5a5f64); }
      F.box(0.42, 0.09, 0.008, x + 1.22, py + 0.78, f, 0xc9ced2, 0, 0, -0.12).box(0.11, 0.12, 0.024, x + 1.44, py + 0.72, f, 0xb3161a, 0, 0, -0.12);
      for (let i = 0; i < 12; i++) F.add(new THREE.CylinderGeometry(0.018 + i * 0.0016, 0.018 + i * 0.0016, 0.05, 8).rotateX(Math.PI / 2).translate(x - 1.46 + i * 0.088, py + 0.50, f + 0.02), 0xb7bdc2);
      F.box(1.15, 0.02, 0.05, x - 0.98, py + 0.455, f + 0.01, IRON);
      for (let i = 0; i < 6; i++) F.box(0.20, 0.12, 0.11, x - 1.42 + i * 0.235, py + 0.06, f + 0.045, [0xb3161a, 0x2f5f86, 0xe0a512][i % 3]).box(0.17, 0.05, 0.01, x - 1.42 + i * 0.235, py + 0.065, f + 0.103, IRON);
      for (const [X, r] of [[x + 0.36, 0.10], [x + 0.66, 0.12]]) F.add(new THREE.TorusGeometry(r, 0.016, 6, 22).translate(X, py + 0.30, f + 0.02), X > x + 0.5 ? 0xd98a1a : 0x17181a);
      F.bar([x + 0.95, py + 0.12, f + 0.02], [x + 1.45, py + 0.42, f + 0.02], 0.016, 0xb3161a, 8).box(0.10, 0.10, 0.03, x + 1.46, py + 0.38, f + 0.02, 0xb3161a, 0, 0, 0.5);
      this.solid(x, bz + d / 2, w / 2, d / 2, 1);
    }
    {
      // Compressor
      const x = 3.55, z = bz + 0.42, y = low(x, z, 0.5, 0.25);
      F.add(new THREE.CylinderGeometry(0.24, 0.24, 0.95, 18).rotateZ(Math.PI / 2).translate(x, y + 0.40, z), 0x1f5f9a);
      for (const e of [-1, 1]) F.add(new THREE.SphereGeometry(0.24, 14, 8).scale(0.4, 1, 1).translate(x + e * 0.475, y + 0.40, z), 0x1f5f9a).box(0.05, 0.2, 0.36, x + e * 0.32, y, z, IRON);
      F.box(0.75, 0.03, 0.34, x, y + 0.64, z, IRON).box(0.26, 0.24, 0.24, x - 0.18, y + 0.67, z, 0x3a4046).bar([x + 0.06, y + 0.80, z], [x + 0.38, y + 0.80, z], 0.10, 0x4a5056, 14);
      for (let i = 0; i < 5; i++) F.box(0.30, 0.012, 0.28, x - 0.18, y + 0.71 + i * 0.045, z, 0x5b6268);
      F.add(new THREE.CylinderGeometry(0.035, 0.035, 0.02, 12).rotateX(Math.PI / 2).translate(x + 0.3, y + 0.70, z + 0.21), 0xf4f4f0);
      F.add(new THREE.TorusGeometry(0.2, 0.022, 6, 18).translate(x, y + 1.85, bz + 0.06), 0xd8481c).add(new THREE.TorusGeometry(0.17, 0.022, 6, 18).translate(x, y + 1.85, bz + 0.09), 0xd8481c).box(0.10, 0.10, 0.10, x, y + 1.94, bz + 0.05, IRON);
      this.solid(x, z, 0.6, 0.28, 0.95);
    }
    // Drums with a hand pump in the corner
    for (const [x, z, c] of [[4.75, bz + 0.45, 0x23568c], [4.88, bz + 1.12, 0xa83a22]]) { F.drum(x, g(x, z), z, c); this.solid(x, z, 0.3, 0.3, 0.9); }
    { const y = g(4.75, bz + 0.45) + 0.88; F.bar([4.88, y, bz + 0.45], [4.88, y + 0.42, bz + 0.45], 0.022, STEEL).bar([4.88, y + 0.38, bz + 0.45], [4.70, y + 0.34, bz + 0.62], 0.014, STEEL, 6).bar([4.88, y + 0.42, bz + 0.45], [5.06, y + 0.62, bz + 0.40], 0.012, RED, 6); }

    // --- Right wall: shelves with parts and oil, cabinet; the office behind the window ---
    {
      const X = IX - 0.24, z0 = -3.1, z1 = -1.0, y = low(X, (z0 + z1) / 2, 0.24, 1.05);
      for (const z of [z0, (z0 + z1) / 2, z1]) for (const e of [-0.21, 0.21]) F.box(0.04, 2.3, 0.04, X + e, y, z, 0x3b4248);
      [0.12, 0.66, 1.2, 1.74, 2.26].forEach((h, r) => {
        F.box(0.46, 0.03, z1 - z0 + 0.04, X, y + h, (z0 + z1) / 2, 0x8b9196);
        for (let i = 0; i < 9; i++) {
          const z = z0 + 0.14 + i * 0.228, q = rnd(r * 13 + i * 3.3), Y = y + h + 0.03;
          if (r === 0) { if (i % 2 === 0) F.box(0.36, 0.30, 0.38, X, Y, z + 0.1, [0x6b573f, 0x8c6f4c][i % 4 ? 1 : 0], q * 0.1); }
          else if (r === 1) { if (i % 3 === 0) F.add(new THREE.CylinderGeometry(0.15, 0.15, 0.05, 18).translate(X, Y + 0.025, z + 0.1), 0x7a8086).add(new THREE.CylinderGeometry(0.08, 0.08, 0.11, 14).translate(X, Y + 0.055, z + 0.1), 0x5a5f64).add(new THREE.CylinderGeometry(0.15, 0.15, 0.05, 18).translate(X, Y + 0.09, z + 0.1), 0x7a8086); else if (i % 3 === 2) F.box(0.30, 0.22, 0.26, X, Y, z, 0xd8cba8, q * 0.2); }
          else if (r === 2) F.box(0.13, 0.25, 0.17, X - 0.06, Y, z, [0xe9b81e, 0xb3161a, 0x1f5f3a][i % 3]).add(new THREE.CylinderGeometry(0.022, 0.022, 0.04, 8).translate(X - 0.06, Y + 0.27, z - 0.045), IRON).box(0.004, 0.13, 0.12, X - 0.128, Y + 0.05, z, 0xf2efe4);
          else if (r === 3) F.box(0.30, 0.14 + q * 0.16, 0.19, X, Y, z, [0xd8cba8, 0x2f5f86, 0xf0ede2, 0xb8472b][Math.floor(q * 3.99)], (q - 0.5) * 0.2);
          else if (i % 4 === 1) F.add(new THREE.CylinderGeometry(0.11, 0.13, 0.28, 14).rotateZ(Math.PI / 2).translate(X, Y + 0.13, z + 0.1), 0x8b9196);
        }
      });
      this.solid(X, (z0 + z1) / 2, 0.24, (z1 - z0) / 2 + 0.03, 2.4);
      cabinet(IX - 0.3, 1.0, 0.8, 0.98, 0.5, -Math.PI / 2, 0x24282c, 5);
      this.solid(IX - 0.3, 1.0, 0.28, 0.42, 1);
      // Bench-top grinder, gearbox waiting for repair
      const gy = g(IX - 0.3, 1) + 1.03;
      F.box(0.22, 0.10, 0.22, IX - 0.3, gy, 1.0, 0x1d7a4a).bar([IX - 0.3, gy + 0.17, 0.80], [IX - 0.3, gy + 0.17, 1.20], 0.055, 0x1d7a4a, 12);
      for (const e of [-0.2, 0.2]) F.add(new THREE.CylinderGeometry(0.085, 0.085, 0.03, 16).rotateX(Math.PI / 2).translate(IX - 0.3, gy + 0.17, 1.0 + e), 0x8b9196);
    }
    {
      // Office: desk, monitor, tea, chair, key board
      const x = 4.0, z = IZ - 0.42, y = low(x, z, 1, 0.3);
      F.box(1.9, 0.045, 0.62, x, y + 0.74, z, 0x7a5636);
      for (const e of [-1, 1]) F.box(0.05, 0.74, 0.56, x + e * 0.90, y, z, 0x5f4229);
      F.box(1.8, 0.45, 0.03, x, y + 0.27, z - 0.22, 0x5f4229);
      F.box(0.46, 0.29, 0.03, x + 0.35, y + 0.90, z + 0.08, 0x17191c, 0.3).box(0.05, 0.13, 0.05, x + 0.35, y + 0.78, z + 0.10, 0x17191c).box(0.2, 0.015, 0.14, x + 0.35, y + 0.785, z + 0.10, 0x17191c);
      F.box(0.24, 0.05, 0.32, x - 0.45, y + 0.785, z - 0.05, 0xf2efe4, 0.2).box(0.22, 0.03, 0.3, x - 0.46, y + 0.835, z - 0.04, 0x2f5f86, 0.35);
      for (const e of [0, 0.13]) F.add(new THREE.CylinderGeometry(0.024, 0.018, 0.07, 10).translate(x - 0.02 + e, y + 0.83, z - 0.16), 0xa8451c).add(new THREE.CylinderGeometry(0.05, 0.05, 0.008, 14).translate(x - 0.02 + e, y + 0.79, z - 0.16), 0xf0f0ec);
      this.solid(x, z, 0.95, 0.32, 0.8);
    }

    // --- Left wall: extinguisher, spare parts, jack ---
    {
      const y = g(-IX + 0.15, 3.9), x = -IX + 0.11, z = 3.7;
      F.add(new THREE.CylinderGeometry(0.075, 0.075, 0.42, 14).translate(x, y + 1.12, z), 0xc4161c).add(new THREE.CylinderGeometry(0.03, 0.06, 0.07, 10).translate(x, y + 1.36, z), 0xc4161c).box(0.05, 0.05, 0.14, x, y + 1.40, z, 0x17181a);
      cabinet(-IX + 0.3, -2.9, 0.95, 1.35, 0.48, Math.PI / 2, 0x3f4a52, 3);
      this.solid(-IX + 0.3, -2.9, 0.27, 0.5, 1.4);
      const by = g(-IX + 0.3, -2.9) + 1.40;
      F.box(0.34, 0.22, 0.5, -IX + 0.3, by, -3.0, 0x6b573f, 0.1).bar([-IX + 0.32, by + 0.05, -2.62], [-IX + 0.32, by + 0.33, -2.62], 0.06, 0xb3161a, 12);
      // Bumper and coil springs leaning in the corner by the door
      for (const [e, h] of [[0, 0xb3161a], [0.24, 0xe0a512]]) { const cx = -IX + 0.2, cz = 2.55 + e, cy = g(cx, cz) + 0.03; F.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 41 }, (_, i) => new THREE.Vector3(cx + Math.cos(i * 0.785) * 0.075, cy + i * 0.0105, cz + Math.sin(i * 0.785) * 0.075))), 40, 0.012, 4), h); }
      // Trolley jack
      const jx = -4.55, jz = 1.75, jy = low(jx, jz, 0.15, 0.35) + 0.02;
      for (const e of [-0.12, 0.12]) F.box(0.035, 0.10, 0.62, jx + e, jy + 0.05, jz, RED);
      F.box(0.24, 0.05, 0.16, jx, jy + 0.08, jz - 0.2, RED).bar([jx, jy + 0.12, jz - 0.24], [jx, jy + 0.80, jz - 0.62], 0.016, 0xc4c9cd, 6).add(new THREE.CylinderGeometry(0.06, 0.06, 0.04, 12).translate(jx, jy + 0.17, jz + 0.22), IRON).box(0.08, 0.05, 0.42, jx, jy + 0.10, jz + 0.04, IRON, 0, 0.12);
      for (const e of [-0.13, 0.13]) for (const f of [-0.26, 0.26]) F.add(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 10).rotateZ(Math.PI / 2).translate(jx + e, jy + 0.05, jz + f), 0x17181a);
      this.solid(jx, jz, 0.17, 0.36, 0.3);
    }
    // Lift: a blue post at either side wall, arms folded away
    for (const e of [-1, 1]) {
      const x = e * (IX - 0.20), z = -0.15, y = low(x, z, 0.2, 0.2), blue = 0x1f5f9a;
      F.box(0.40, 0.03, 0.62, x, y, z, IRON);
      for (const f of [-0.15, 0.15]) F.box(0.30, 3.3, 0.05, x, y + 0.03, z + f, blue);
      F.box(0.05, 3.3, 0.34, x + e * 0.13, y + 0.03, z, blue).box(0.22, 0.62, 0.22, x - e * 0.03, y + 0.35, z, 0xe0a512).bar([x, y + 0.9, z], [x, y + 3.2, z], 0.022, 0xc4c9cd);
      for (const f of [-1, 1]) F.box(0.10, 0.09, 0.95, x - e * 0.10, y + 0.38, z + f * 0.58, 0xe0a512).add(new THREE.CylinderGeometry(0.06, 0.06, 0.07, 14).translate(x - e * 0.10, y + 0.51, z + f * 1.0), 0x17181a);
      if (e < 0) F.box(0.22, 0.34, 0.24, x + 0.02, y + 1.5, z + 0.30, 0xd5dadd).bar([x, y + 1.85, z + 0.30], [x, y + 2.15, z + 0.30], 0.09, IRON, 12);
      for (let i = 0; i < 5; i++) F.box(0.31, 0.10, 0.004, x, y + 0.2 + i * 0.2, z + 0.177, i % 2 ? 0x17181a : 0xe0a512);
      this.solid(x, z, 0.22, 0.34, 3.3);
    }

    // --- Pictures ---
    const pic = (cell: Cell, w: number, h: number, x: number, y: number, z: number, yaw: number, frame = 0): void => {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      if (frame) F.box(w + 0.05, h + 0.05, 0.02, x + s * 0.01, y - h / 2 - 0.025, z + c * 0.01, frame, yaw);
      A.add(new THREE.PlaneGeometry(w, h).rotateY(yaw).translate(x + s * 0.024, y, z + c * 0.024), 0xffffff, cell);
    };
    const l = Math.PI / 2;
    pic(P.flag, 1.65, 1.1, -IX, 3.05, -2.4, l);
    pic(P.tyres, 0.68, 0.96, -IX, 2.35, 1.15, l, 0x24282c);
    pic(P.oil, 0.68, 0.96, -IX, 2.35, 2.1, l, 0x24282c);
    pic(P.engine, 1.1, 0.92, -IX, 2.35, 3.35, l, 0x7a5636);
    pic(P.kit, 0.68, 0.96, IX, 2.35, 0.85, -l, 0x24282c);
    pic(P.prices, 0.7, 0.945, IX, 2.35, 1.95, -l, 0xe9ebe8);
    pic(P.calendar, 0.38, 0.56, IX, 1.95, 3.9, -l);
    // Clock: a round face with a rim
    const cy = 3.1, cx = 1.0;
    F.add(new THREE.CylinderGeometry(0.235, 0.235, 0.05, 28).rotateX(Math.PI / 2).translate(cx, cy, bz + 0.025), 0x17181a);
    A.add(new THREE.CircleGeometry(0.225, 28).translate(cx, cy, bz + 0.053), 0xffffff, P.clock);
  }

  private shutterMesh(m: THREE.Material, g: Ground): THREE.Mesh {
    const foot = Math.min(g(D0, IZ), g(DOOR.x, IZ), g(D1, IZ)), h = this.slat.h, n = Math.ceil((DOOR.h + 0.2 - foot) / h), H = new Heap(), z = IZ - 0.07, x0 = D0 + 0.01, x1 = D1 - 0.01;
    // From the bottom up, so that the rolled-up part is simply not drawn; both faces
    let first = 0;
    const paint = (r: number) => (): THREE.Color => col(0xa9b0b3, 0.92 + 0.14 * rnd(r * 1.37));
    for (let r = 0; r < n; r++) {
      const y = foot + 0.02 + r * h, sec: Array<[number, number]> = [[0, 0], [0.18, 0.018], [0.82, 0.018], [1, 0]];
      for (const s of [1, -1]) for (let k = 0; k < 3; k++) {
        const [a, da] = sec[k], [b, db] = sec[k + 1], nz = (b - a) * h, ny = -(db - da), q = Math.hypot(nz, ny);
        H.sheet([x0, x1], [0, 1], (x, t) => [x, y + (t ? b : a) * h, z + s * (0.004 + (t ? db : da))], [0, ny / q, (s * nz) / q], r === 0 ? 0x3a4046 : paint(r));
      }
      if (r === 0) first = H.mesh(m, false).geometry.index!.count;
    }
    const mesh = H.mesh(m, true);
    this.slat.indices = first;
    this.slat.count = n;
    return mesh;
  }
}
