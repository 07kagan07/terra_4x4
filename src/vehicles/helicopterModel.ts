import * as THREE from 'three';
import { curve, Kit, lerp, Look, rounded, Sink, smooth, Surface, V2, V3 } from './panelMesher';
import { goodsMaterial } from './truckMaterials';

/**
 * A medium transport helicopter of the Puma kind, built with the kit of the trucks: a real hull with glass set into it,
 * sliding doors, engine cowlings with intakes, folded-out gear, rotor heads with their links. Nose along +z, y = 0 is the
 * middle of the cabin. Made once and shared by all that fly.
 */
export const ROTOR_Y = 2.66, ROTOR_R = 7.9;
export const TAIL_AT: V3 = [-0.36, 2.72, -11.12];
const TAIL_R = 1.5;

const FRAME: Look = { color: 0x1a1d20, rough: 0.55, metal: 0.2, dirt: 0 };
const BLACK: Look = { color: 0x101214, rough: 0.6, metal: 0.2, dirt: 0 };
const HOLE: Look = { color: 0x030303, rough: 0.95, metal: 0, dirt: 0 };
const GREY: Look = { color: 0x50575d, rough: 0.5, metal: 0.55, dirt: 0 };
const STEEL: Look = { color: 0xa9b0b5, rough: 0.3, metal: 0.95, dirt: 0 };
const BURNT: Look = { color: 0x5e5248, rough: 0.42, metal: 0.9, dirt: 0 };
const TYRE: Look = { color: 0x17181a, rough: 0.9, metal: 0, dirt: 0 };
const WHITE: Look = { color: 0xdedcd5, rough: 0.35, metal: 0.05, dirt: 0 };
const BLADE: Look = { color: 0x23272a, rough: 0.6, metal: 0.15, dirt: 0 };
const YELLOW: Look = { color: 0xe8a911, rough: 0.5, metal: 0, dirt: 0 };
const RED: Look = { color: 0xb3200f, rough: 0.35, metal: 0.05, dirt: 0 };

// --- hull ----------------------------------------------------------------------------------------------------------------------------
const TAIL = -11.0, NOSE = 6.35, LONG = NOSE - TAIL, GIRTH = 8.2, POW = 2.7;
/** By z: half width, top, height of the widest line, bottom */
const K: Array<[number, number, number, number, number]> = [
  [-11, 0.1, 1.2, 1.02, 0.84], [-10.6, 0.2, 1.26, 1.0, 0.72], [-9, 0.29, 1.27, 0.93, 0.56], [-7, 0.42, 1.28, 0.8, 0.26], [-5.6, 0.64, 1.3, 0.6, -0.16], [-4.6, 0.93, 1.32, 0.32, -0.66], [-3.7, 1.15, 1.34, 0.1, -1.1],
  [-2.9, 1.235, 1.35, 0.02, -1.28], [-1, 1.25, 1.35, 0, -1.31], [2, 1.25, 1.35, 0, -1.31], [3.3, 1.245, 1.33, 0, -1.31], [3.9, 1.225, 1.22, -0.03, -1.3], [4.4, 1.18, 0.95, -0.09, -1.27], [4.9, 1.09, 0.54, -0.17, -1.22],
  [5.35, 0.96, 0.15, -0.28, -1.15], [5.75, 0.77, -0.08, -0.38, -1.05], [6.05, 0.53, -0.25, -0.48, -0.93], [6.25, 0.28, -0.41, -0.56, -0.78], [6.35, 0.03, -0.57, -0.6, -0.63]
];
const [W, T, M, B] = [1, 2, 3, 4].map((i) => curve(K.map((k): V2 => [k[0], k[i]])));
/** Skin by z and way around from the keel over the left side (+x) */
const hull = (z: number, s: number, o: V3): void => {
  const a = (s / GIRTH) * Math.PI * 2 - Math.PI / 2, c = Math.cos(a), q = Math.sin(a), e = 2 / POW, m = M(z);
  o[0] = Math.sign(c) * Math.abs(c) ** e * W(z);
  o[1] = m + (q > 0 ? q ** e * (T(z) - m) : -((-q) ** e) * (m - B(z)));
  o[2] = z;
};
const bow = (q: number): number => Math.max(0, 1 - Math.min(1, Math.abs(q)) ** POW) ** (1 / POW);
/** The left side by z and height, the upper side by z and x */
const side: Surface = (z, y, o) => { const m = M(z); o[0] = W(z) * bow((y - m) / (y > m ? T(z) - m : m - B(z))); o[1] = y; o[2] = z; };
const roof: Surface = (z, x, o) => { const m = M(z); o[0] = x; o[1] = m + (T(z) - m) * bow(x / W(z)); o[2] = z; };
/** Way around the hull to a height on the left side */
const reach = (z: number, y: number): number => {
  const m = M(z), up = y > m, q = Math.min(1, Math.abs(y - m) / Math.max(1e-3, up ? T(z) - m : m - B(z))) ** (POW / 2), a = Math.asin(q);
  return ((up ? a : -a) / (Math.PI * 2) + 0.25) * GIRTH;
};

// --- glass and doors, by z and height ------------------------------------------------------------------------------------------------
const pane = (z: number, y: number, w: number, h: number, r: number): V2[] => rounded([[z - w / 2, y - h / 2, r], [z + w / 2, y - h / 2, r], [z + w / 2, y + h / 2, r], [z - w / 2, y + h / 2, r]]);
const CABIN = [-2.62, -1.72, -0.82, 0.08].map((z) => pane(z, 0.44, 0.5, 0.56, 0.17));
const DOOR = pane(1.62, 0.02, 1.62, 2.02, 0.12), DOOR_GLASS = [1.22, 2.02].map((z) => pane(z, 0.44, 0.56, 0.6, 0.14));
const CREW = rounded([[3.08, -0.98, 0.1], [4.42, -0.98, 0.1], [4.72, -0.2, 0.12], [4.62, 0.52, 0.08], [4.1, 0.95, 0.1], [3.08, 1.06, 0.1]]);
const CREW_GLASS = rounded([[3.2, -0.04, 0.08], [4.52, -0.12, 0.1], [4.53, 0.46, 0.08], [4.04, 0.86, 0.08], [3.2, 0.95, 0.08]]);
const QUARTER = rounded([[4.7, -0.12, 0.05], [5.12, -0.16, 0.06], [4.7, 0.36, 0.05]]);
const CHIN = rounded([[4.98, -0.86, 0.08], [5.62, -0.84, 0.08], [5.72, -0.5, 0.08], [5.05, -0.46, 0.08]]);
const SCREEN = rounded([[5.33, 0.05, 0.05], [5.24, 0.62, 0.1], [4.72, 0.86, 0.08], [4.12, 0.84, 0.08], [4.08, 0.05, 0.05]]);

// --- cowling over the cabin ----------------------------------------------------------------------------------------------------------
const cowlW = curve([[-6.5, 0.03], [-5.8, 0.17], [-4.4, 0.42], [-3, 0.68], [-1.4, 0.86], [0, 0.9], [2.2, 0.88], [2.75, 0.83], [2.93, 0.7], [3, 0.44]]);
const cowlT = curve([[-6.5, 1.2], [-5.8, 1.31], [-4.4, 1.56], [-3, 1.86], [-1.4, 2.09], [0, 2.15], [1.4, 2.09], [2.2, 2.03], [2.75, 1.97], [2.93, 1.88], [3, 1.74]]);
const cowl: Surface = (u, v, o) => {
  const z = lerp(-6.5, 3, u), a = v * Math.PI, c = Math.cos(a), q = Math.sin(a), e = 2 / 3;
  o[0] = Math.sign(c) * Math.abs(c) ** e * cowlW(z);
  o[1] = 1.1 + q ** e * (cowlT(z) - 1.1);
  o[2] = z;
};

/** Paint and relief in one drawing. Upper half of the sheet = the hull unrolled; below it cowling, fin and plain colours. */
const CELL = { hull: [0, 0.5, 1, 1], cowl: [0, 0.3, 0.55, 0.49], fin: [0.57, 0.3, 0.99, 0.49], red: [0.6, 0.02, 0.7, 0.1], dark: [0.8, 0.02, 0.9, 0.1], white: [0.02, 0.02, 0.1, 0.1] } satisfies Record<string, [number, number, number, number]>;
function sheet(): { map: THREE.Texture; bump: THREE.Texture } {
  const S = 2048, make = (): CanvasRenderingContext2D => { const c = document.createElement('canvas'); c.width = c.height = S; return c.getContext('2d')!; }, g = make(), b = make();
  const X = (z: number): number => ((z - TAIL) / LONG) * S, Y = (s: number): number => (1 - s / GIRTH) * S * 0.5;
  const PAINT = '#e6e4dd', SIGNAL = '#bb2412', DARK = '#262c31';
  g.fillStyle = PAINT; g.fillRect(0, 0, S, S);
  b.fillStyle = '#808080'; b.fillRect(0, 0, S, S);
  const zs = Array.from({ length: 141 }, (_, i) => lerp(TAIL, NOSE, i / 140));
  /** Both sides between two heights */
  const band = (lo: (z: number) => number, hi: (z: number) => number, z0: number, z1: number, fill: string): void => {
    g.fillStyle = fill;
    const l = [z0, ...zs.filter((z) => z > z0 && z < z1), z1];
    for (const m of [false, true]) {
      const at = (z: number, y: number): [number, number] => { const s = reach(z, y); return [X(z), Y(m ? GIRTH - s : s)]; };
      g.beginPath();
      l.forEach((z) => g.lineTo(...at(z, lo(z))));
      l.slice().reverse().forEach((z) => g.lineTo(...at(z, hi(z))));
      g.fill();
    }
  };
  const low = curve([[-11, 0.5], [-7, 0.2], [-4.6, -0.42], [-3, -0.52], [3.4, -0.52], [5, -0.58], [6.35, -0.62]]), high = curve([[-11, 1.4], [-9.6, 1.3], [-7.4, 0.62], [-4.6, 0.02], [-3, -0.1], [3.4, -0.14], [5, -0.34], [6.35, -0.58]]);
  band(() => -9, (z) => low(z) - 0.1, TAIL, NOSE, DARK);
  band(low, high, TAIL, NOSE, SIGNAL);
  // Radome, and no glare in front of the windscreen
  g.fillStyle = '#1c2023'; g.fillRect(X(6.0), 0, S, S / 2);
  g.beginPath(); g.moveTo(X(5.3), Y(4.1 - 0.95)); g.lineTo(X(6.1), Y(4.1 - 1.3)); g.lineTo(X(6.1), Y(4.1 + 1.3)); g.lineTo(X(5.3), Y(4.1 + 0.95)); g.fill();
  // Joints of the sheets with their rivets
  const joint = (pts: Array<[number, number]>, rivets = true): void => {
    for (const [c, col, w] of [[g, 'rgba(28,32,36,.34)', 1.6], [b, '#3a3a3a', 2.2]] as const) { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); pts.forEach((p) => c.lineTo(...p)); c.stroke(); }
    if (!rivets) return;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], l = Math.hypot(x1 - x0, y1 - y0), nx = -(y1 - y0) / l, ny = (x1 - x0) / l;
      for (let d = 4; d < l; d += 9) for (const e of [-6, 6]) {
        const x = lerp(x0, x1, d / l) + nx * e, y = lerp(y0, y1, d / l) + ny * e;
        g.fillStyle = 'rgba(30,34,38,.2)'; g.fillRect(x - 0.9, y - 0.9, 1.8, 1.8);
        b.fillStyle = '#c8c8c8'; b.fillRect(x - 1.1, y - 1.1, 2.2, 2.2);
      }
    }
  };
  for (const z of [-10.1, -9, -7.9, -6.8, -5.7, -4.6, -3.4, -2.17, -1.27, -0.37, 0.62, 2.72, 5.98]) joint([[X(z), 0], [X(z), S / 2]]);
  for (const y of [-0.98, 1.08]) for (const m of [false, true]) joint(zs.filter((z) => z > -4.6 && z < 3).map((z) => { const s = reach(z, y); return [X(z), Y(m ? GIRTH - s : s)]; }));
  for (const s of [3.1, 5.1]) joint([[X(-10.6), Y(s)], [X(-4.6), Y(s)]]);
  // Hatches and grilles
  const hatch = (z: number, s: number, w: number, h: number): void => { const x = X(z), y = Y(s), W2 = (w / LONG) * S, H = (h / GIRTH) * S * 0.5; joint([[x, y], [x + W2, y], [x + W2, y + H], [x, y + H], [x, y]], false); };
  for (const s of [1.62, 6.9]) { hatch(-3.2, s, 0.5, 0.4); hatch(2.8, s, 0.24, 0.3); hatch(-5.4, s + 0.5, 0.5, 0.35); }
  // Writing: the two sides are mirror images of each other in this drawing
  const write = (text: string, z: number, y: number, h: number, col: string, font: string): void => {
    for (const m of [false, true]) {
      // The drawing is wider than the thin tail: letters are made taller there
      const s = reach(z, y), tall = (reach(z, y + 0.05) - reach(z, y - 0.05)) / 0.1;
      g.save(); g.translate(X(z), Y(m ? GIRTH - s : s)); g.scale(m ? 1 : -1, m ? -1 : 1); g.scale(S / LONG / 118, ((S * 0.5) / GIRTH / 118) * tall);
      g.fillStyle = col; g.font = `${font} ${Math.round(h * 118 * 1.36)}px "Segoe UI", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 0, 0); g.restore();
    }
  };
  write('TERRA HAVA', -1.25, -0.32, 0.25, '#f5f3ee', 'italic 900');
  write('TC-4X4', -6.3, 0.92, 0.24, '#20262b', '700');
  write('KURTAR', 0.2, 0.93, 0.13, '#20262b', '700');
  // Soot behind the exhausts, oil and dust along the belly
  for (const m of [false, true]) for (let i = 0; i < 26; i++) {
    const z = -2 - Math.random() * 4.5, s = 3.1 + Math.random() * 0.55, x = X(z), y = Y(m ? GIRTH - s : s), r = 26 + Math.random() * 60, f = g.createRadialGradient(x, y, 0, x, y, r);
    f.addColorStop(0, 'rgba(40,34,30,.085)'); f.addColorStop(1, 'rgba(40,34,30,0)'); g.fillStyle = f; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const box = (c: [number, number, number, number]): [number, number, number, number] => [c[0] * S, (1 - c[3]) * S, (c[2] - c[0]) * S, (c[3] - c[1]) * S];
  // Cowling: joints, louvres, soot
  {
    const [x, y, w, h] = box(CELL.cowl), at = (z: number): number => x + ((z + 6.5) / 9.5) * w;
    g.fillStyle = PAINT; g.fillRect(x, y, w, h);
    g.fillStyle = SIGNAL; g.fillRect(at(2.42), y, at(2.62) - at(2.42), h);
    for (const z of [-4.2, -2.6, -0.95, 0.75, 2.3]) joint([[at(z), y], [at(z), y + h]]);
    for (const v of [0.3, 0.7]) joint([[at(-4.2), y + h * v], [at(2.3), y + h * v]]);
    for (const v of [0.17, 0.83]) for (let i = 0; i < 9; i++) for (const [c, col] of [[g, '#24292d'], [b, '#202020']] as const) { c.fillStyle = col; c.fillRect(at(-0.6) + i * 9, y + h * v - 17, 5, 34); }
    for (const v of [0.12, 0.88]) { const f = g.createLinearGradient(at(-1.6), 0, at(-5), 0); f.addColorStop(0, 'rgba(38,32,28,.4)'); f.addColorStop(1, 'rgba(38,32,28,0)'); g.fillStyle = f; g.fillRect(at(-5), y + h * v - 34, at(-1.6) - at(-5), 68); }
  }
  // Fin: red, a white field at the top
  {
    const [x, y, w, h] = box(CELL.fin);
    g.fillStyle = SIGNAL; g.fillRect(x, y, w, h);
    g.fillStyle = PAINT; g.fillRect(x, y + h * 0.1, w, h * 0.07); g.fillRect(x, y + h * 0.2, w, h * 0.03);
    for (const v of [0.3, 0.52, 0.74]) joint([[x, y + h * v], [x + w, y + h * v]]);
  }
  for (const [c, col] of [[CELL.red, SIGNAL], [CELL.dark, DARK], [CELL.white, PAINT]] as const) { const [x, y, w, h] = box(c); g.fillStyle = col; g.fillRect(x - 20, y - 20, w + 40, h + 40); }
  const tex = (c: CanvasRenderingContext2D, srgb: boolean): THREE.Texture => { const t = new THREE.CanvasTexture(c.canvas); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  return { map: tex(g, true), bump: tex(b, false) };
}

export interface HeliShape { hull: THREE.Group; rotor: THREE.Group; tail: THREE.Group }

/** One wing-shaped thing: `at(t)` = middle of the nose edge, depth, thickness, twist */
function wing(k: Kit, n: number, at: (t: number) => { p: V3; chord: number; thick: number; twist?: number }, along: 'x' | 'y' | 'z', uv?: [number, number, number, number], t0 = 0, t1 = 1): void {
  const us = Array.from({ length: 19 }, (_, i) => i / 18), vs = Array.from({ length: n + 1 }, (_, i) => i / n);
  k.patch(0, 0, (u, v, o) => {
    const q = at(lerp(t0, t1, v)), a = u * Math.PI * 2, c = (1 + Math.cos(a)) / 2, y = Math.sin(a) * (0.6 + 0.4 * (1 - c)) * 0.5 * q.thick * (1 - 0.35 * c), w = q.twist ?? 0, d = -c * q.chord;
    // d runs back from the nose edge, y across it
    if (along === 'y') { o[0] = q.p[0] + y; o[1] = q.p[1]; o[2] = q.p[2] + d; } else if (along === 'x') { o[0] = q.p[0]; o[1] = q.p[1] + y; o[2] = q.p[2] + d; } else { o[0] = q.p[0] + d * Math.cos(w) - y * Math.sin(w); o[1] = q.p[1] + d * Math.sin(w) + y * Math.cos(w); o[2] = q.p[2]; }
  }, along === 'z' ? [1, 0, 0] : [0, 0, 1], uv, us, vs);
}
function wheel(k: Kit, x: number, y: number, z: number, r: number, w: number): void {
  k.at(x, y, z, () => {
    const h = w / 2, q = r * 0.56;
    k.use(TYRE).lathe([[q, -h * 0.8], [r * 0.8, -h], [r * 0.94, -h * 0.82], [r, -h * 0.45], [r, -h * 0.45], [r * 0.985, -h * 0.4], [r * 0.985, -h * 0.4], [r, -h * 0.1], [r, h * 0.1], [r * 0.985, h * 0.4], [r * 0.985, h * 0.4], [r, h * 0.45], [r, h * 0.45], [r * 0.94, h * 0.82], [r * 0.8, h], [q, h * 0.8]], 26);
    for (const e of [0, Math.PI]) k.at(0, 0, 0, () => { k.use(WHITE).lathe([[0, h * 0.5], [q * 0.4, h * 0.5], [q * 0.45, h * 0.3], [q * 0.85, h * 0.36], [q, h * 0.8]], 20); k.use(STEEL).cyl(q * 0.24, h * 0.4, 0, 0, h * 0.6, 'z', 12); }, 0, e);
  }, 0, Math.PI / 2);
}

let made: { paint: THREE.BufferGeometry; parts: THREE.BufferGeometry; glass: THREE.BufferGeometry; rotor: THREE.BufferGeometry; tail: THREE.BufferGeometry; lamps: THREE.BufferGeometry; disc: THREE.BufferGeometry; discT: THREE.BufferGeometry; skin: THREE.Material; pane: THREE.Material; blur: THREE.Material; lamp: THREE.Material } | null = null;

function build(): NonNullable<typeof made> {
  const paint = new Sink({ uv: true }), parts = new Sink({ color: true, prm: true }), glass = new Sink({}), k = new Kit([paint, parts, glass]);
  const LEFT: V3 = [1, 0, 0];

  // --- skin
  const zs = K.map((q) => q[0]).flatMap((z, i, a) => (i ? [lerp(a[i - 1], z, 0.34), lerp(a[i - 1], z, 0.67), z] : [z])), us = zs.map((z) => (z - TAIL) / LONG), round = 56;
  k.to(paint).patch(0, 0, (u, v, o) => hull(TAIL + u * LONG, v * GIRTH, o), [0, 1, 0], CELL.hull as [number, number, number, number], us, Array.from({ length: round + 1 }, (_, i) => i / round));
  k.patch(44, 26, cowl, [0, 1, 0], CELL.cowl as [number, number, number, number]);
  const finAt = (t: number): { p: V3; chord: number; thick: number } => ({ p: [0, lerp(0.8, 3.12, t), lerp(-8.7, -10.72, t ** 0.92)], chord: lerp(2.15, 1.12, t) * (1 - 0.35 * smooth(0.95, 1, t)), thick: lerp(0.34, 0.19, t) * (1 - 0.94 * smooth(0.955, 1, t)) });
  wing(k, 16, finAt, 'y', CELL.fin as [number, number, number, number]);
  wing(k, 8, (t) => ({ p: [0, lerp(0.9, -0.2, t), lerp(-9.5, -10.35, t)], chord: lerp(1.3, 0.62, t), thick: 0.13 * (1 - 0.9 * smooth(0.9, 1, t)) }), 'y', CELL.red as [number, number, number, number]);
  // Stabiliser on the left, opposite the tail rotor, with a slat before it
  wing(k, 10, (t) => ({ p: [lerp(0, 1.95, t), 2.42, lerp(-10.25, -10.42, t)], chord: 0.74 * (1 - 0.3 * smooth(0.95, 1, t)), thick: 0.12 * (1 - 0.9 * smooth(0.96, 1, t)) }), 'x', CELL.white as [number, number, number, number]);

  k.sym(() => {
    // --- glass, seals, doors
    const set = (f: Surface, line: V2[], out: V3, w = 0.055): void => {
      k.to(glass).panel(f, line, { du: 0.14, dv: 0.14, off: 0.006, r: 0.004, depth: 0.008, out, step: 0.07 });
      k.to(parts, FRAME).bead(f, line, w, 0.02, { closed: true, out, step: 0.07 });
    };
    for (const l of [...CABIN, ...DOOR_GLASS]) set(side, l, LEFT);
    set(side, CREW_GLASS, LEFT, 0.06);
    set(side, QUARTER, LEFT, 0.05);
    set(side, CHIN, LEFT, 0.05);
    set(roof, SCREEN, [0, 1, 0], 0.075);
    k.to(parts, FRAME);
    for (const l of [DOOR, CREW]) k.bead(side, l, 0.022, 0.007, { closed: true, out: LEFT });
    // Rails of the sliding door, handles, hinges, steps
    k.use(GREY);
    const rail = (y: number): void => k.bead(side, [[-0.75, y], [2.5, y]], 0.05, 0.035, { out: LEFT });
    rail(1.09); rail(-1.03);
    k.use(BLACK);
    for (const [z, y] of [[0.98, -0.12], [3.26, -0.22]] as V2[]) { const o: V3 = [0, 0, 0]; side(z, y, o); k.box(0.03, 0.05, 0.2, o[0] + 0.012, y, z, 0.01); }
    for (const y of [-0.62, 0.72]) { const o: V3 = [0, 0, 0]; side(4.38, y * 0.8, o); k.box(0.03, 0.12, 0.06, o[0] + 0.01, y * 0.8, 4.38, 0.01); }
    k.use(GREY);
    k.tube([[1.02, -0.86, 4.1], [1.24, -1.36, 4.1], [1.24, -1.36, 3.35], [1.02, -0.86, 3.35]], 0.024, 8);
    k.tube([[1.05, -0.86, 2.3], [1.32, -1.4, 2.25], [1.32, -1.4, 1.0], [1.05, -0.86, 0.95]], 0.028, 8);
    // Wipers
    k.use(BLACK).tube([[0.16, 0.24, 5.36], [0.3, 0.52, 5.06], [0.34, 0.78, 4.76]], 0.012, 6);
    k.at(0.33, 0.7, 4.86, () => k.box(0.02, 0.025, 0.62, 0, 0, 0, 0.006), 0.66);

    // --- engines: round intakes with their cones, outlets bent to the side
    k.at(0.42, 1.6, 2.9, () => {
      k.to(parts, STEEL).lathe([[0.235, 0.0], [0.24, 0.14], [0.262, 0.19], [0.29, 0.17], [0.305, 0.08], [0.31, -0.2]], 30);
      k.use(HOLE).lathe([[0, 0.02], [0.238, 0.02]], 30);
      k.use(GREY).lathe([[0, 0.24], [0.05, 0.215], [0.1, 0.12], [0.12, 0.02]], 20);
      for (let i = 0; i < 6; i++) k.at(0, 0, 0.05, () => k.box(0.014, 0.13, 0.05, 0, 0.175, 0, 0.004), 0, 0, (i / 6) * Math.PI * 2);
    });
    k.at(0.7, 1.72, -1.35, () => {
      k.use(BURNT).lathe([[0.27, -0.3], [0.25, 0.16], [0.245, 0.42], [0.25, 0.44], [0.236, 0.44], [0.225, 0.38], [0.2, 0.06]], 26);
      k.use(HOLE).lathe([[0, 0.1], [0.215, 0.1]], 24);
    }, -0.1, 2.16);

    // --- pods with the main gear
    k.to(paint);
    const pod = curve([[0, 0.02], [0.03, 0.34], [0.09, 0.62], [0.22, 0.92], [0.4, 1], [0.62, 0.9], [0.84, 0.52], [1, 0.05]]);
    k.patch(26, 24, (u, v, o) => { const z = lerp(0.75, -3.35, u), a = v * Math.PI * 2, r = pod(u); o[0] = 1.3 + Math.cos(a) * 0.47 * r; o[1] = -0.93 + Math.sin(a) * 0.36 * r; o[2] = z; }, [-1, 0, 0], CELL.white as [number, number, number, number]);
    k.to(parts, HOLE).box(0.34, 0.06, 0.95, 1.42, -1.27, -1.75, 0.02);
    k.use(STEEL).tube([[1.45, -1.1, -1.42], [1.45, -1.52, -1.7]], 0.045, 12);
    k.use(GREY).tube([[1.45, -1.1, -1.42], [1.45, -1.36, -1.59]], 0.068, 12);
    k.tube([[1.45, -1.12, -2.25], [1.45, -1.5, -1.95], [1.45, -1.68, -1.78]], 0.05, 10);
    k.tube([[1.3, -1.7, -1.76], [1.62, -1.7, -1.76]], 0.045, 10);
    wheel(k, 1.6, -1.7, -1.76, 0.37, 0.25);
    // Nose gear: two small wheels on one leg
    wheel(k, 0.17, -1.8, 3.72, 0.24, 0.15);
    k.use(GREY).tube([[0, -1.8, 3.72], [0.16, -1.8, 3.72]], 0.035, 8);
    k.use(BLACK).box(0.02, 0.24, 0.72, 0.26, -1.4, 3.86, 0.008, 0, 0, 0.12);

    // --- probes, mirrors for the load, struts of the hook
    k.use(STEEL).tube([[0.36, -0.36, 6.02], [0.42, -0.36, 6.2], [0.42, -0.36, 6.5]], 0.014, 8);
    k.use(BLACK).tube([[0.62, -0.78, 5.7], [0.74, -0.98, 6.15], [0.74, -1.02, 6.25]], 0.018, 8);
    k.at(0.74, -1.02, 6.27, () => { k.use(BLACK).lathe([[0, 0.05], [0.12, 0.02], [0.17, -0.03]], 20); k.use({ ...STEEL, rough: 0.06 }).lathe([[0.165, -0.032], [0, -0.032]], 20); }, 0.25);
    k.use(GREY);
    for (const z of [-0.62, 0.62]) k.tube([[0.62, -1.26, z], [0.07, -1.6, z * 0.12]], 0.024, 8);
    k.box(0.12, 0.05, 0.14, 0.62, -1.28, 0.62, 0.01); k.box(0.12, 0.05, 0.14, 0.62, -1.28, -0.62, 0.01);
  });
  k.to(parts, FRAME).bead(roof, [[5.36, 0], [4.05, 0]], 0.09, 0.022, { out: [0, 1, 0] });
  k.use(STEEL).tube([[0, -1.2, 3.86], [0, -1.8, 3.72]], 0.05, 12);
  k.use(GREY).tube([[0, -1.2, 3.86], [0, -1.55, 3.78]], 0.072, 12);
  k.use(HOLE).box(0.46, 0.04, 0.78, 0, -1.3, 3.86, 0.02);
  // Hook
  k.use(GREY).box(0.2, 0.12, 0.22, 0, -1.6, 0, 0.03);
  k.use(RED).tube([[0, -1.62, 0], [0, -1.7, 0.07], [0, -1.79, 0.03], [0, -1.79, -0.05], [0, -1.73, -0.07]], 0.028, 10, { smooth: 14 });

  // --- mast with its fairing, tail gearbox
  k.at(0, 0, 0, () => k.to(parts, WHITE).lathe([[0.62, 2.02], [0.5, 2.16], [0.36, 2.28], [0.3, 2.34], [0.3, 2.34], [0, 2.34]], 30), -Math.PI / 2);
  k.use(GREY).cyl(0.2, 0.06, 0, 2.38, 0, 'y', 24); k.use(STEEL).cyl(0.105, 0.5, 0, 2.5, 0, 'y', 20);
  k.at(-0.02, TAIL_AT[1], TAIL_AT[2], () => k.use(WHITE).lathe([[0, 0.2], [0.09, 0.18], [0.17, 0.08], [0.19, -0.1], [0.15, -0.24], [0.1, -0.26]], 22), 0, Math.PI / 2);
  k.use(GREY).cyl(0.06, 0.3, -0.22, TAIL_AT[1], TAIL_AT[2], 'x', 14);
  k.use(BLACK).tube([[0, -0.1, -10.5], [0, -0.42, -10.85], [0, -0.46, -11.15]], 0.026, 8);

  // --- hoist over the right door
  k.use(WHITE).tube([[-0.95, 1.36, 1.62], [-1.5, 1.42, 1.62], [-1.78, 1.36, 1.62]], 0.06, 12);
  k.use(GREY).cyl(0.13, 0.36, -1.62, 1.3, 1.62, 'z', 20); k.cyl(0.15, 0.03, -1.62, 1.3, 1.45, 'z', 20); k.cyl(0.15, 0.03, -1.62, 1.3, 1.79, 'z', 20);
  k.use(BLACK).cyl(0.01, 0.4, -1.76, 1.04, 1.62, 'y', 6); k.use(YELLOW).cyl(0.045, 0.1, -1.76, 0.84, 1.62, 'y', 12);
  k.use(STEEL).tube([[-1.76, 0.79, 1.62], [-1.76, 0.72, 1.66], [-1.76, 0.67, 1.62], [-1.76, 0.7, 1.58]], 0.012, 6);
  // --- aerials, searchlight, camera
  k.use(BLACK);
  for (const [z, h] of [[-5.1, 0.34], [-7.6, 0.28]]) k.at(0, T(z) + h / 2 + (z > -6 ? 0.12 : -0.01), z, () => k.box(0.025, h, 0.16, 0, 0, 0, 0.01), -0.3);
  k.at(0, -1.4, -2.7, () => k.box(0.025, 0.26, 0.18, 0, 0, 0, 0.01), 0.3);
  const wire: V3[] = [[-0.98, 0.98, -4.3], [-0.72, 1.12, -6], [-0.52, 1.16, -7.7], [-0.36, 1.2, -9.3]];
  k.tube(wire, 0.009, 6, { smooth: 16 });
  for (const [x, y, z] of wire) k.tube([[x, y, z], [x * 0.5, y - 0.12, z]], 0.014, 6);
  k.at(0.34, -1.3, 4.72, () => { k.use(BLACK).lathe([[0, -0.1], [0.11, -0.06], [0.13, 0.08], [0.115, 0.08]], 20); }, 0.5);
  k.at(-0.36, -1.32, 4.85, () => { k.use(FRAME).lathe([[0, -0.17], [0.1, -0.14], [0.165, -0.05], [0.17, 0.05], [0.1, 0.14], [0, 0.17]], 22); k.use({ ...BLACK, rough: 0.08 }).cyl(0.07, 0.03, 0, 0, 0.16, 'z', 18); }, 0.35);

  // --- main rotor: head with sleeves, dampers, links; blades with twist and swept tips
  const head = new Sink({ color: true, prm: true }), r = new Kit([head]);
  r.to(head, GREY).cyl(0.27, 0.2, 0, -0.02, 0, 'y', 28);
  r.use(STEEL).cyl(0.16, 0.14, 0, 0.14, 0, 'y', 24); r.cyl(0.07, 0.1, 0, 0.24, 0, 'y', 16);
  r.use(BLACK).cyl(0.31, 0.05, 0, -0.21, 0, 'y', 28); r.use(STEEL).cyl(0.33, 0.03, 0, -0.25, 0, 'y', 28);
  for (let i = 0; i < 4; i++) r.at(0, 0, 0, () => {
    r.use(GREY).box(0.24, 0.15, 0.5, 0, 0, 0.42, 0.04);
    r.use(STEEL).cyl(0.055, 0.26, 0, 0, 0.56, 'y', 14);
    r.use(BLACK).tube([[0, 0, 0.6], [0, 0.01, 0.98]], 0.085, 14);
    r.use(GREY).box(0.2, 0.06, 0.34, -0.02, 0.02, 1.12, 0.02);
    r.use(STEEL).tube([[0.2, -0.22, 0.22], [0.24, 0, 0.74]], 0.018, 8); r.box(0.16, 0.04, 0.07, 0.17, 0, 0.75, 0.012);
    r.use(BLACK).tube([[-0.16, 0, 0.34], [-0.2, 0.01, 1.0]], 0.036, 10);
    const at = (t: number): { p: V3; chord: number; thick: number; twist: number } => {
      const l = lerp(1.05, ROTOR_R, t), full = smooth(0, 0.07, t), tip = smooth(0.95, 1, t);
      return { p: [lerp(0.09, 0.17, full) - 0.2 * tip, 0.02 + 0.34 * t ** 1.6, l], chord: lerp(0.2, 0.6, full) * (1 - 0.45 * tip), thick: lerp(0.05, 0.075, full) * (1 - 0.7 * tip), twist: lerp(0.13, -0.02, t) };
    };
    for (const [look, a, b, n] of [[BLADE, 0, 0.9, 16], [YELLOW, 0.9, 0.945, 2], [BLADE, 0.945, 1, 5]] as Array<[Look, number, number, number]>) { r.use(look); wing(r, n, at, 'z', undefined, a, b); }
  }, 0, (i / 4) * Math.PI * 2);

  const back = new Sink({ color: true, prm: true }), t = new Kit([back]);
  t.to(back, GREY).cyl(0.12, 0.12, 0, 0, 0, 'x', 20); t.use(STEEL).cyl(0.05, 0.1, -0.1, 0, 0, 'x', 14);
  for (let i = 0; i < 4; i++) t.at(0, 0, 0, () => {
    t.use(BLACK).tube([[0, 0, 0.08], [0, 0, 0.34]], 0.04, 10); t.use(STEEL).tube([[-0.1, 0.05, 0.06], [-0.02, 0.09, 0.3]], 0.011, 6);
    // Stands on edge: its flat side looks along the axle
    t.at(0, 0, 0, () => { for (const [look, a, b, n] of [[WHITE, 0, 0.62, 6], [RED, 0.62, 0.74, 2], [WHITE, 0.74, 0.86, 2], [RED, 0.86, 1, 3]] as Array<[Look, number, number, number]>) { t.use(look); wing(t, n, (q) => ({ p: [0.08, 0, lerp(0.3, TAIL_R, q)], chord: 0.2, thick: 0.03, twist: 0.12 }), 'z', undefined, a, b); } }, 0, 0, Math.PI / 2);
  }, (i / 4) * Math.PI * 2);

  // --- lamps that always burn: left red, right green, tail white, searchlight
  const bulb = (x: number, y: number, z: number, q: number, hex: number): THREE.BufferGeometry => { const g = new THREE.SphereGeometry(q, 10, 8).translate(x, y, z), c = new THREE.Color(hex), n = g.attributes.position.count; g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => [c.r, c.g, c.b][i % 3]), 3)); return g; };
  const list = [bulb(1.78, -0.9, -0.9, 0.045, 0xff2412), bulb(-1.78, -0.9, -0.9, 0.045, 0x19e06a), bulb(0, 1.02, -11.02, 0.045, 0xffffff), bulb(0.34, -1.35, 4.79, 0.085, 0xfff2d2)];
  const lamps = new THREE.BufferGeometry();
  for (const n of ['position', 'color']) lamps.setAttribute(n, new THREE.BufferAttribute(new Float32Array(list.flatMap((g) => Array.from(g.attributes[n].array))), 3));
  lamps.setIndex(list.flatMap((g, i) => Array.from(g.index!.array).map((q) => q + i * g.attributes.position.count)));
  list.forEach((g) => g.dispose());

  const { map, bump } = sheet();
  return {
    paint: paint.toGeometry(), parts: parts.toGeometry(), glass: glass.toGeometry(), rotor: head.toGeometry(), tail: back.toGeometry(), lamps,
    disc: new THREE.RingGeometry(1.3, ROTOR_R, 56, 1).rotateX(-Math.PI / 2).translate(0, 0.2, 0), discT: new THREE.RingGeometry(0.3, TAIL_R, 32, 1).rotateY(Math.PI / 2),
    skin: new THREE.MeshPhysicalMaterial({ map, bumpMap: bump, bumpScale: 1.1, roughness: 0.42, metalness: 0.08, clearcoat: 0.7, clearcoatRoughness: 0.12 }),
    pane: new THREE.MeshPhysicalMaterial({ color: 0x0c1317, roughness: 0.04, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.02 }),
    blur: new THREE.MeshBasicMaterial({ color: 0x15181a, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false }),
    lamp: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })
  };
}

/** A new helicopter over the shared shapes: nothing in it has to be thrown away */
export function helicopterModel(): HeliShape {
  const m = (made ??= build()), hullG = new THREE.Group(), rotor = new THREE.Group(), tail = new THREE.Group();
  const add = (to: THREE.Group, g: THREE.BufferGeometry, mat: THREE.Material, shadow = true): void => { const q = new THREE.Mesh(g, mat); q.castShadow = q.receiveShadow = shadow; to.add(q); };
  add(hullG, m.paint, m.skin);
  add(hullG, m.parts, goodsMaterial());
  add(hullG, m.glass, m.pane, false);
  add(hullG, m.lamps, m.lamp, false);
  add(rotor, m.rotor, goodsMaterial());
  add(rotor, m.disc, m.blur, false);
  add(tail, m.tail, goodsMaterial());
  add(tail, m.discT, m.blur, false);
  rotor.position.y = ROTOR_Y;
  tail.position.set(...TAIL_AT);
  return { hull: hullG, rotor, tail };
}
