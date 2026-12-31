import { Kit, lerp, rounded, smooth, type Look, type Surface, type V2, type V3 } from './panelMesher';
import { CHROME, GLOSS } from './truckBody';
import type { CockpitLayout } from './truckCockpit';

/**
 * The Amarok's own cabin: satin band across the dashboard, tall vents either side of a ten-inch head unit, three round
 * climate dials, tweeters on the dashboard corners and prayer beads round the gear lever. Everything lit is drawn from
 * one small sheet (`amarokArt`) by the instrument shader, the rest is geometry in the cabin material.
 */

/** A lit print: where it lies, which part of the sheet it shows; a lamp shines, a legend only glows */
export interface ArtQuad { at: V3; tilt: number; w: number; h: number; px: [number, number, number, number]; lamp?: boolean }

export interface CabinLooks { SOFT: Look; HARD: Look; DARK: Look; LINER: Look; LEATHER: Look; TRIM: Look; LEGEND: Look; STITCH: Look }
export interface CabinFrame {
  L: CockpitLayout;
  /** face of the dashboard, height of the waist line, floor */
  zd: number; hd: number; fl: number;
  bend: (x: number, p: V3) => void;
  pad: (k: Kit, prof: V2[], x0: number, x1: number, out: V3, nx: number, nv: number, bend?: (x: number, p: V3) => void) => void;
  C: CabinLooks;
}

export const SILVER: Look = { color: 0xa4a8ac, rough: 0.42, metal: 0.55, dirt: 0 };
const FABRIC_SEAM: Look = { color: 0x17181a, rough: 0.95, metal: 0, dirt: 0 };
const BEAD: Look = { color: 0xe6dccb, rough: 0.45, metal: 0, dirt: 0 };
const BACK: V3 = [0, 0, -1];
const BLACK: Look = { color: 0x0a0b0c, rough: 0.9, metal: 0, dirt: 0 };

const ART_W = 1024, ART_H = 512;
const ROW: ArtQuad['px'] = [0, 0, 1024, 96];
const ICONS: ArtQuad['px'] = [0, 100, 720, 52];
const DIALS: Array<ArtQuad['px']> = [[0, 160, 160, 160], [170, 160, 160, 160], [340, 160, 160, 160]];
const REST: ArtQuad['px'] = [520, 170, 120, 44];
const SYNC: ArtQuad['px'] = [520, 230, 120, 44];
const GATE: ArtQuad['px'] = [680, 160, 110, 260];
const SIDE: ArtQuad['px'] = [820, 160, 24, 330];
const LAMP: ArtQuad['px'] = [0, 340, 640, 80];

const DIAL_X = [0.072, 0, -0.072];
const HC = 0.36;

export function amarokScreen(hd: number, zd: number): CockpitLayout['screen'] {
  return { at: [-0.004, hd - 0.050, zd - 0.2142], tilt: 0.10, w: 0.240, h: 0.144 };
}

export function amarokArtQuads(hd: number, zd: number, fl: number, roofH: number, zl: number): ArtQuad[] {
  const zs = zd - 0.40;
  return [
    { at: [0, hd - 0.198, zd - 0.2125], tilt: 0.05, w: 0.214, h: 0.0201, px: ROW },
    { at: [0, hd - 0.2255, zd - 0.2085], tilt: 0, w: 0.170, h: 0.0123, px: ICONS },
    ...DIAL_X.map((x, i): ArtQuad => ({ at: [x, hd - 0.262, zd - 0.2215], tilt: 0, w: 0.0420, h: 0.0420, px: DIALS[i] })),
    { at: [0.036, hd - 0.262, zd - 0.2085], tilt: 0, w: 0.0180, h: 0.0066, px: REST },
    { at: [-0.036, hd - 0.262, zd - 0.2085], tilt: 0, w: 0.0180, h: 0.0066, px: SYNC },
    { at: [0.060, fl + HC + 0.0225, zs + 0.020], tilt: Math.PI / 2 - 0.10, w: 0.034, h: 0.080, px: GATE },
    { at: [0.1235, hd - 0.050, zd - 0.2142], tilt: 0.10, w: 0.0095, h: 0.1300, px: SIDE },
    { at: [0, roofH - 0.0592, zl + 0.0608], tilt: -1.15, w: 0.128, h: 0.0160, px: LAMP, lamp: true }
  ];
}

const ring = (w: number, h: number, r: number, lean = 0): V2[] => rounded([[-w - lean, -h, r], [w - lean, -h, r], [w + lean, h, r], [-w + lean, h, r]], 4);
const loop = (l: V2[], z = 0): V3[] => l.map((q): V3 => [q[0], q[1], z]);
const flat: Surface = (u, v, o) => { o[0] = u; o[1] = v; o[2] = 0; };

export function amarokDashboard(k: Kit, F: CabinFrame): void {
  const { L, zd, hd, bend, pad, C } = F, W = 0.880;
  // The satin band runs level from the doors and dips below the centre stack; the pads above and below follow it
  const centre = (x: number): number => smooth(0.250, 0.170, Math.abs(x));
  const flow = (w: (h: number) => number) => (x: number, p: V3): void => {
    const g = w(p[1] - hd) * centre(x);
    bend(x, p);
    p[1] -= 0.032 * g;
    p[2] -= 0.026 * g;
  };
  k.use(C.SOFT);
  pad(k, [[zd + 0.34, hd - 0.014], [zd + 0.16, hd + 0.008], [zd - 0.02, hd + 0.010], [zd - 0.110, hd + 0.000], [zd - 0.150, hd - 0.022], [zd - 0.166, hd - 0.058], [zd - 0.168, hd - 0.118]], -W, W, [0, 1, -0.4], 72, 16, flow((h) => smooth(-0.060, -0.118, h)));
  k.use(SILVER);
  pad(k, [[zd - 0.164, hd - 0.115], [zd - 0.177, hd - 0.118], [zd - 0.181, hd - 0.133], [zd - 0.176, hd - 0.147], [zd - 0.160, hd - 0.150]], -W, W, BACK, 72, 8, flow(() => 1));
  k.use(C.HARD);
  pad(k, [[zd - 0.158, hd - 0.146], [zd - 0.168, hd - 0.160], [zd - 0.166, hd - 0.205], [zd - 0.148, hd - 0.278], [zd - 0.090, hd - 0.340], [zd + 0.02, hd - 0.40], [zd + 0.16, hd - 0.43]], -W, W, BACK, 72, 14, flow((h) => smooth(-0.24, -0.16, h)));

  // Glove box with its round lock
  k.use(BLACK);
  // The line follows the curved face, so it needs points all along its sides
  const lid = rounded([[-0.755, -0.168, 0.012], [-0.255, -0.168, 0.012], [-0.255, -0.272, 0.012], [-0.755, -0.272, 0.012]], 4);
  k.tube(lid.flatMap((a, i): V2[] => { const b = lid[(i + 1) % lid.length], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.022); return Array.from({ length: n }, (_, j): V2 => [lerp(a[0], b[0], j / n), lerp(a[1], b[1], j / n)]); }).map((q): V3 => {
    const p: V3 = [q[0], hd + q[1], zd - (q[1] > -0.205 ? lerp(0.1690, 0.1668, smooth(-0.168, -0.205, q[1])) : lerp(0.1668, 0.1505, ((-0.205 - q[1]) / 0.067) ** 1.3))];
    bend(p[0], p);
    return p;
  }), 0.0022, 4, { closed: true });
  k.at(-0.475, hd - 0.200, zd - 0.168, () => {
    k.use(C.DARK).pillow(0.086, 0.036, 0.014, 0.008, 1);
    k.use(CHROME).cyl(0.0085, 0.004, 0, 0, -0.008, 'z', 18);
    k.use(BLACK).box(0.0016, 0.008, 0.001, 0, 0, -0.0104, 0.0004);
  }, -0.10);

  // Open tray on top, in front of the glass
  const tray = rounded([[-0.176, -0.012, 0.012], [0.176, -0.012, 0.012], [0.158, 0.122, 0.012], [-0.158, 0.122, 0.012]], 4);
  k.at(0, hd + 0.0128, zd, () => {
    const lie: Surface = (u, v, o) => { o[0] = u; o[1] = 0; o[2] = v; };
    const open = k.occ;
    k.occ = 0.35;
    k.use(BLACK).panel(lie, tray, { du: 0.3, dv: 0.3, r: 0, depth: 0, out: [0, 1, 0] });
    k.occ = open;
    k.use(C.SOFT).tube(tray.map((q): V3 => [q[0], 0.002, q[1]]), 0.0062, 8, { closed: true });
  }, 0.02);
  k.use(C.DARK).box(0.34, 0.004, 0.018, 0, hd + 0.0115, zd + 0.178, 0.002, 0.05);
  for (const s of [-1, 1]) k.box(0.32, 0.004, 0.018, s * 0.400, hd + 0.0125, zd + 0.092, 0.002, 0.05, s * 0.16);

  // Outer vents, leaning with the doors
  for (const s of [-1, 1]) {
    const p: V3 = [s * 0.742, hd - 0.062, zd - 0.170];
    bend(p[0], p);
    k.at(p[0], p[1], p[2], () => louvre(k, C, ring(0.057, 0.036, 0.012, s * 0.007), 5, 0.058, (y) => [-0.055 + s * y * 0.18, 0.055 + s * y * 0.18]), 0, -0.30 * s);
  }

  // Centre: one moulding round the two tall vents and the head unit
  const S = L.screen;
  const hole = (s: number): V2[] => {
    const l = rounded([[0.137, 0.069, 0.007], [0.190, 0.069, 0.010], [0.203, 0.054, 0.010], [0.203, -0.014, 0.014], [0.146, -0.080, 0.008], [0.137, -0.080, 0.004]], 4).map((q): V2 => [q[0] * s, q[1]]);
    return s < 0 ? l.reverse() : l;
  };
  k.at(0, S.at[1], zd - 0.196, () => {
    k.use(C.SOFT).panel(flat, rounded([[-0.190, 0.085, 0.016], [-0.219, 0.062, 0.014], [-0.219, -0.022, 0.020], [-0.150, -0.099, 0.012], [0.150, -0.099, 0.012], [0.219, -0.022, 0.020], [0.219, 0.062, 0.014], [0.190, 0.085, 0.016]], 5), { holes: [hole(1), hole(-1)], du: 0.3, dv: 0.3, r: 0.006, depth: 0.060, seg: 3, step: 0.05, out: BACK });
    for (const s of [1, -1]) louvre(k, C, hole(s), 6, 0.128, (y) => {
      const o = y > -0.018 ? 0.200 : lerp(0.200, 0.146, (-0.018 - y) / 0.060);
      return s > 0 ? [0.139, o] : [-o, -0.139];
    }, -0.006);
  }, S.tilt);
  k.at(0, S.at[1], S.at[2], () => {
    k.use(GLOSS).at(0, 0, 0.0145, () => k.pillow(0.268, 0.160, 0.026, 0.005, 1));
    k.use(BLACK).box(0.266, 0.003, 0.004, 0, -0.0805, 0.004, 0.001);
  }, S.tilt);

  // Stack below the band: key row, climate panel with its dials, the uprights of the console either side
  k.use(BLACK).at(0, hd - 0.255, zd - 0.170, () => k.pillow(0.262, 0.30, 0.060, 0.020, 2, (q) => { q[2] += 0.03 * smooth(0.0, -0.15, q[1]); }));
  k.use(GLOSS).at(0, hd - 0.198, zd - 0.196, () => k.pillow(0.224, 0.027, 0.030, 0.005, 1), 0.05);
  k.use(C.DARK).at(0, hd - 0.252, zd - 0.194, () => k.pillow(0.226, 0.078, 0.026, 0.008, 1));
  k.use(BLACK).box(0.180, 0.0145, 0.002, 0, hd - 0.2255, zd - 0.2068, 0.001);
  for (const x of DIAL_X) {
    k.use(CHROME).cyl(0.0252, 0.006, x, hd - 0.262, zd - 0.2085, 'z', 32);
    k.use(BLACK).cyl(0.0232, 0.014, x, hd - 0.262, zd - 0.2135, 'z', 32);
  }
  k.use(C.HARD);
  for (const s of [-1, 1]) k.at(s * 0.137, hd - 0.400, zd - 0.186, () => k.pillow(0.044, 0.440, 0.080, 0.014, 4, (q) => { q[2] -= 0.09 * smooth(0.12, -0.16, q[1]) * (q[2] < 0 ? 1 : 0.2); }));

  // Tweeters on their carpeted pods in the corners by the pillars
  k.sym(() => k.at(0.735, hd + 0.012, zd - 0.046, () => {
    k.use({ ...BLACK, rough: 1 }).lathe([[0, 0.034], [0.043, 0.034], [0.048, 0.028], [0.050, -0.020]], 28);
    k.use(CHROME).lathe([[0.0165, 0.0350], [0.0200, 0.0400], [0.0265, 0.0425], [0.0420, 0.0405], [0.0445, 0.0370], [0.0445, 0.0335]], 32);
    k.use(BLACK).lathe([[0, 0.0345], [0.0170, 0.0345]], 20);
    k.use(CHROME).lathe([[0, 0.0440], [0.0035, 0.0420], [0.0075, 0.0350]], 14);
    k.use(BLACK);
    for (let i = 0; i < 4; i++) k.cyl(0.0019, 0.002, Math.cos(i * 1.5708 + 0.6) * 0.0365, Math.sin(i * 1.5708 + 0.6) * 0.0365, 0.0415, 'z', 8);
  }, -Math.PI / 2 - 0.45, 0, 0));
}

/** Vent: silver frame round `edge`, dark duct behind it and `n` slats over the height `h`, each as wide as `span` says */
function louvre(k: Kit, C: CabinLooks, edge: V2[], n: number, h: number, span: (y: number) => [number, number], mid = 0): void {
  k.use(BLACK).at(0, 0, 0.016, () => k.panel(flat, edge, { du: 0.3, dv: 0.3, r: 0, depth: 0, out: BACK }));
  k.use(C.HARD);
  for (let i = 0; i < n; i++) {
    const y = mid + ((i + 0.5) / n - 0.5) * h, [a, b] = span(y);
    k.box(b - a, 0.0034, 0.018, (a + b) / 2, y, 0.004, 0.0012, 0.28);
  }
  const [a, b] = span(mid);
  k.use(C.HARD).box(0.008, 0.013, 0.008, (a + b) / 2, mid, -0.006, 0.002);
  k.use(SILVER).tube(loop(edge, -0.0015), 0.0029, 8, { closed: true });
}

export function amarokConsole(k: Kit, F: CabinFrame): void {
  const { zd, fl, C } = F, hc = fl + HC, zs = zd - 0.40;
  k.use(C.HARD);
  k.at(0, fl + 0.165, zd - 0.42, () => k.pillow(0.250, 0.34, 0.72, 0.030, 2, (q) => { q[1] += 0.055 * smooth(-0.1, 0.33, q[2]) * smooth(-0.1, 0.17, q[1]); }));
  k.at(0, hc + 0.012, zs, () => {
    k.use(C.DARK).pillow(0.186, 0.016, 0.290, 0.006, 1);
    k.use(SILVER);
    k.tube(rounded([[-0.090, -0.142, 0.010], [0.090, -0.142, 0.010], [0.084, 0.142, 0.010], [-0.084, 0.142, 0.010]], 4).map((q): V3 => [q[0], 0.0072, q[1]]), 0.0024, 6, { closed: true });
    k.box(0.170, 0.003, 0.010, 0, 0.0085, -0.132, 0.001);
    // Socket and the mode knob ahead of the lever
    k.use(CHROME).cyl(0.0150, 0.006, 0.062, 0.010, 0.106, 'y', 22);
    k.use(BLACK).cyl(0.0125, 0.008, 0.062, 0.0105, 0.106, 'y', 22);
    k.use(C.LEATHER).cyl(0.0185, 0.016, -0.060, 0.014, 0.104, 'y', 26);
    k.use(SILVER).cyl(0.0195, 0.004, -0.060, 0.010, 0.104, 'y', 26);

    // Boot: pleated leather, square at the foot and round at the neck
    const top = 0.092, zg = 0.012;
    const boot: Surface = (u, v, o) => {
      const a = u * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), t = Math.min(1, Math.max(0, v));
      const n = lerp(4.5, 2, t), q = (Math.abs(c) ** n + Math.abs(s) ** n) ** (-1 / n);
      const g = lerp(1, 0.30, t ** 0.72) * (1 + 0.05 * Math.sin(a * 9) * Math.sin(t * Math.PI));
      o[0] = c * q * 0.040 * g;
      o[1] = 0.008 + top * t;
      o[2] = zg + s * q * 0.054 * g - 0.012 * t;
    };
    k.use(C.LEATHER).patch(54, 10, boot, [-1, 0.4, 0]);
    k.use(SILVER).tube(rounded([[-0.043, zg - 0.057, 0.012], [0.043, zg - 0.057, 0.012], [0.043, zg + 0.057, 0.012], [-0.043, zg + 0.057, 0.012]], 4).map((q): V3 => [q[0], 0.0085, q[1]]), 0.0022, 6, { closed: true });
    k.use(C.LEGEND);
    const p: V3 = [0, 0, 0];
    for (const u of [0.69, 0.81]) k.tube(Array.from({ length: 9 }, (_, i): V3 => { boot(u, 0.06 + i * 0.105, p); return [p[0], p[1], p[2] - 0.0008]; }), 0.0009, 4);
    // Prayer beads hung round it, lowest towards the seats
    k.use(BEAD);
    const N = 25, r = 0.0052;
    for (let i = 0; i < N; i++) {
      const u = i / N, v = 0.40 + 0.16 * Math.sin(u * Math.PI * 2);
      boot(u, v, p);
      const x = p[0] * 1.13, z = zg + (p[2] - zg) * 1.13;
      k.at(x, p[1], z, () => k.lathe([[0, r], [r * 0.7, r * 0.7], [r, 0], [r * 0.7, -r * 0.7], [0, -r]], 9));
    }
    // Lever
    k.use(CHROME).cyl(0.0135, 0.008, 0, top + 0.010, zg - 0.012, 'y', 20);
    k.use(C.LEATHER).at(0, top + 0.040, zg - 0.015, () => k.pillow(0.036, 0.062, 0.044, 0.016, 2));
    k.use(SILVER).at(0, top + 0.074, zg - 0.019, () => k.pillow(0.040, 0.052, 0.050, 0.018, 3));
    k.use(BLACK).at(0, top + 0.1005, zg - 0.019, () => k.pillow(0.022, 0.003, 0.028, 0.001, 1));
  }, -0.10);
  // Hand brake on the driver's side of the cup holders, with a bright button
  k.use(C.LEATHER).tube([[0.064, hc - 0.004, zs - 0.35], [0.064, hc + 0.038, zs - 0.22], [0.064, hc + 0.062, zs - 0.135]], 0.0165, 12, { smooth: 6 });
  k.use(SILVER).tube([[0.064, hc + 0.060, zs - 0.142], [0.064, hc + 0.0645, zs - 0.126]], 0.0170, 14);
  k.use(CHROME).cyl(0.0085, 0.016, 0.064, hc + 0.067, zs - 0.116, 'z', 14);
  k.use(BLACK);
  for (const z of [zs - 0.195, zs - 0.280]) k.at(-0.044, hc - 0.010, z, () => k.lathe([[0.038, 0.018], [0.034, 0.021], [0.032, -0.05], [0, -0.05]], 22), -Math.PI / 2);
  // Broad leather armrest
  k.use(C.LEATHER).at(0, fl + 0.388, zd - 0.840, () => k.pillow(0.240, 0.092, 0.360, 0.036, 3));
  k.use(C.STITCH);
  for (const s of [-1, 1]) k.tube([[s * 0.092, fl + 0.4330, zd - 0.985], [s * 0.092, fl + 0.4330, zd - 0.695]], 0.0011, 4);
}

/** Studded rubber mats in the front footwells; `zf` is where the floor meets the firewall */
export function amarokMats(k: Kit, F: CabinFrame, zf: number): void {
  const { fl } = F, y = (z: number): number => fl + 0.006 + 0.52 * Math.max(0, z - (zf - 0.25));
  for (const s of [-1, 1]) {
    k.use({ color: 0x101113, rough: 0.85, metal: 0, dirt: 0 }).patch(1, 8, (u, v, o) => { o[2] = lerp(zf - 0.62, zf - 0.03, v); o[0] = s * lerp(0.17, 0.70, u); o[1] = y(o[2]); }, [0, 1, 0]);
    k.use({ color: 0x25272a, rough: 0.7, metal: 0, dirt: 0 });
    for (let i = 0; i < 9; i++) for (let j = 0; j < 11; j++) {
      const z = zf - 0.59 + j * 0.052;
      k.box(0.036, 0.005, 0.030, s * (0.205 + i * 0.0565) + (j % 2 ? 0.012 : -0.012), y(z) + 0.002, z, 0, z > zf - 0.25 ? -0.48 : 0);
    }
  }
}

/** Glasses case with the amber reading light at its front edge */
export function amarokOverhead(k: Kit, LINER: Look, DARK: Look, roofH: number, zl: number): void {
  k.at(0, roofH - 0.036, zl - 0.020, () => {
    k.use(LINER).pillow(0.205, 0.034, 0.190, 0.014, 2);
    k.use({ ...LINER, color: 0x8b8a86 }).tube(rounded([[-0.084, -0.070, 0.014], [0.084, -0.070, 0.014], [0.078, 0.040, 0.014], [-0.078, 0.040, 0.014]], 4).map((q): V3 => [q[0], -0.0168, q[1]]), 0.0011, 4, { closed: true });
    k.use(LINER).box(0.040, 0.004, 0.012, 0, -0.018, 0.026, 0.0015);
  });
  k.at(0, roofH - 0.0520, zl + 0.064, () => k.use(DARK).pillow(0.142, 0.024, 0.012, 0.004, 1), -1.15);
}

/** Airbag warning on the passenger's visor, read from below: the top of the print looks to the rear */
export function amarokVisorLabel(k: Kit): void {
  const plate = (look: Look, x: number, z: number, w: number, l: number, lift: number): void => { k.use(look).box(w, 0.0008, l, x, -0.0074 - lift, z, 0.0002); };
  const ink = (l: number[][], r = 0.0007): void => { k.tube(l.map((q): V3 => [q[0], -0.0086, q[1]]), r, 4); };
  const YELLOW: Look = { color: 0xe0b21a, rough: 0.6, metal: 0, dirt: 0 }, PAPER: Look = { color: 0xdedcd4, rough: 0.7, metal: 0, dirt: 0 };
  const INK: Look = { color: 0x111214, rough: 0.7, metal: 0, dirt: 0 }, RED: Look = { color: 0xc11d1a, rough: 0.6, metal: 0, dirt: 0 };
  k.at(-0.035, 0, 0.022, () => {
    plate(PAPER, 0, 0, 0.128, 0.044, 0);
    plate(YELLOW, 0, -0.0165, 0.128, 0.011, 0.0004);
    k.use(INK);
    // Reading direction is -x, up is -z
    const G: Record<string, number[][][]> = {
      A: [[[0, 0], [0.5, 1.4], [1, 0]], [[0.2, 0.5], [0.8, 0.5]]], I: [[[0.5, 0], [0.5, 1.4]]],
      R: [[[0, 0], [0, 1.4], [0.8, 1.3], [0.8, 0.75], [0, 0.7], [0.9, 0]]], B: [[[0, 0], [0, 1.4], [0.8, 1.25], [0.75, 0.8], [0, 0.72], [0.9, 0.55], [0.9, 0.1], [0, 0]]],
      G: [[[0.95, 1.2], [0.5, 1.4], [0.05, 1], [0.05, 0.35], [0.5, 0], [0.95, 0.2], [0.95, 0.65], [0.55, 0.65]]]
    };
    [...'AIRBAG'].forEach((c, i) => { for (const s of G[c]) ink(s.map((q) => [0.020 - (i * 1.45 + q[0]) * 0.0047, -0.0133 - q[1] * 0.0047])); });
    ink([[0.046, -0.0125], [0.0405, -0.0208], [0.035, -0.0125], [0.046, -0.0125]], 0.0009);
    // No child seat, belt on, read the manual
    ink([[0.050, 0.012], [0.044, 0.010], [0.040, 0.000]], 0.0016);
    ink([[0.046, 0.003], [0.040, 0.012]], 0.0014);
    ink([[0.014, 0.014], [0.010, 0.004], [0.004, 0.002], [-0.004, 0.006], [-0.012, 0.004]], 0.0016);
    ink([[0.012, -0.004], [0.002, 0.012]], 0.0010);
    for (const x of [-0.034, -0.048]) ink([[x, -0.004], [x - 0.010, -0.004], [x - 0.010, 0.012], [x, 0.012], [x, -0.004]], 0.0008);
    ink([[0.022, -0.008], [0.022, 0.018]], 0.0005);
    ink([[-0.022, -0.008], [-0.022, 0.018]], 0.0005);
    k.use(RED);
    ink(Array.from({ length: 21 }, (_, i) => [0.043 + Math.cos(i * 0.31416) * 0.0125, 0.005 + Math.sin(i * 0.31416) * 0.0125]), 0.0012);
    ink([[0.052, -0.0035], [0.034, 0.0135]], 0.0011);
  });
}

/** Cross seams in the woven middle of a seat, drawn in the cushion's own frame */
export function amarokSeatSeams(k: Kit, back: boolean): void {
  k.use(FABRIC_SEAM);
  for (const q of back ? [-0.10, 0.06] : [-0.09, 0.05]) k.tube(back ? [[-0.120, q, 0.0665], [0, q - 0.004, 0.0685], [0.120, q, 0.0665]] : [[-0.128, 0.0685, q], [0, 0.0700, q - 0.004], [0.128, 0.0685, q]], 0.0022, 5);
}

/** Hub, key pods and lower spoke of the steering wheel, in the plane of the rim */
export function amarokWheel(k: Kit, C: CabinLooks): void {
  // Airbag cover: broad at the top, drawn in to the lower spoke, with a bright line under it
  k.use(C.DARK).at(0, -0.004, 0.008, () => k.pillow(0.160, 0.132, 0.054, 0.028, 3, (q) => {
    q[0] *= 1 - 0.42 * smooth(0.012, -0.066, q[1]) - 0.06 * smooth(0.03, 0.066, q[1]);
    q[2] -= 0.007 * (1 - (q[0] / 0.08) ** 2) * smooth(0, -0.027, q[2]);
  }));
  k.use(SILVER).tube([[-0.0800, 0.012, -0.004], [-0.0745, -0.020, -0.008], [-0.0535, -0.056, -0.010], [-0.030, -0.0715, -0.010], [0, -0.0735, -0.010], [0.030, -0.0715, -0.010], [0.0535, -0.056, -0.010], [0.0745, -0.020, -0.008], [0.0800, 0.012, -0.004]], 0.0026, 8, { smooth: 40 });
  for (const s of [-1, 1]) {
    k.use(C.DARK).at(s * 0.124, 0.006, 0.012, () => k.pillow(0.120, 0.052, 0.024, 0.010, 2, (q) => { q[1] *= 1 - 0.25 * smooth(0, 0.06, s * q[0]); }));
    k.at(s * 0.113, 0.008, -0.0025, () => {
      k.use(SILVER).pillow(0.060, 0.033, 0.012, 0.005, 2);
      k.use(C.LEATHER).box(0.030, 0.025, 0.004, s * -0.010, 0, -0.0055, 0.002);
      k.use(C.LEGEND);
      for (const [x, y, w, h] of [[-0.010, 0.007, 0.008, 0.0013], [-0.010, 0.007, 0.0013, 0.007], [-0.010, -0.007, 0.008, 0.0013], [-0.019, 0, 0.0013, 0.006], [-0.001, 0, 0.0013, 0.006]]) k.box(w, h, 0.0006, s * x, y, -0.0078, 0.0002);
      k.use(C.DARK);
      for (const y of [0.007, -0.007]) k.box(0.010, 0.0022, 0.0006, s * 0.017, y, -0.0063, 0.0002);
    }, 0, 0, s * -0.04);
    // Two legs down to the rim with a gap between them
    k.use(C.DARK).at(s * 0.029, -0.124, 0.010, () => k.pillow(0.026, 0.104, 0.020, 0.008, 2), 0, 0, s * -0.10);
    k.use(SILVER).tube([[s * 0.0170, -0.078, -0.0005], [s * 0.0130, -0.158, 0.0015]], 0.0022, 6);
  }
  // Badge
  k.at(0, 0.010, -0.0262, () => {
    const g = 1.22, up = (l: V3[]): V3[] => l.map((q): V3 => [q[0] * g, q[1] * g, q[2]]);
    k.use(BLACK).cyl(0.0275, 0.002, 0, 0, 0.0014, 'z', 32);
    k.use(CHROME).tube(Array.from({ length: 32 }, (_, i): V3 => [Math.cos((i / 32) * 6.2832) * 0.0275, Math.sin((i / 32) * 6.2832) * 0.0275, 0]), 0.0023, 6, { closed: true });
    k.tube(up([[-0.0085, 0.0195, 0], [0, 0.0045, 0], [0.0085, 0.0195, 0]]), 0.0018, 6);
    k.tube(up([[-0.0205, 0.0075, 0], [-0.0088, -0.0185, 0], [0, -0.0030, 0], [0.0088, -0.0185, 0], [0.0205, 0.0075, 0]]), 0.0018, 6);
  });
}

// =================================================== Lit prints ====================================================

let sheet: HTMLCanvasElement | null = null;

/** Everything in the cabin that is lit from behind, painted once */
export function amarokArt(): HTMLCanvasElement {
  if (sheet) return sheet;
  const c = document.createElement('canvas');
  c.width = ART_W;
  c.height = ART_H;
  const g = c.getContext('2d')!, RED = '#ff3a22', DIM = '#c2301f';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = g.lineCap = 'round';
  const font = (px: number): void => { g.font = `700 ${px}px "Segoe UI", Arial, sans-serif`; };
  const line = (...p: number[]): void => { g.beginPath(); for (let i = 0; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]); g.stroke(); };
  const fill = (r: ArtQuad['px'], col: string): void => { g.fillStyle = col; g.fillRect(r[0], r[1], r[2], r[3]); };

  // Key row: stop-start, parking sensors, tailgate, hazard, airbag lamp, two blanks
  fill(ROW, '#060607');
  const key = 1024 / 7;
  for (let i = 0; i < 7; i++) {
    g.fillStyle = '#121315';
    g.beginPath(); g.roundRect(i * key + 5, 6, key - 10, 84, 8); g.fill();
    g.fillStyle = '#26282b';
    g.fillRect(i * key + 12, 9, key - 24, 2);
  }
  const mid = (i: number): number => (i + 0.5) * key;
  g.strokeStyle = g.fillStyle = RED;
  g.lineWidth = 4;
  g.beginPath(); g.arc(mid(0) - 26, 46, 15, 0.5, 6.1); g.stroke();
  font(22); g.fillText('A', mid(0) - 26, 47);
  font(24); g.fillText('OFF', mid(0) + 24, 47);
  font(36); g.fillText('P', mid(1) - 14, 46);
  for (const r of [10, 19, 28]) { g.beginPath(); g.arc(mid(1) + 2, 46, r, -0.6, 0.6); g.stroke(); }
  line(mid(2) - 30, 58, mid(2) + 30, 58, mid(2) + 30, 44, mid(2) + 6, 44, mid(2) - 4, 32, mid(2) - 22, 32, mid(2) - 30, 44, mid(2) - 30, 58);
  line(mid(2) + 12, 36, mid(2) + 34, 28);
  g.lineWidth = 6;
  for (const r of [30, 15]) { g.beginPath(); for (let q = 0; q < 3; q++) { const a = -Math.PI / 2 + q * 2.0944; g.lineTo(mid(3) + Math.cos(a) * r, 54 + Math.sin(a) * r); } g.closePath(); g.stroke(); }
  g.fillStyle = '#d9b26a';
  font(16);
  g.fillText('PASSENGER', mid(4), 36);
  g.fillText('AIR BAG', mid(4), 58);

  // Heating keys above the dials
  fill(ICONS, '#070708');
  g.strokeStyle = RED;
  g.lineWidth = 4;
  for (let i = 0; i < 4; i++) {
    const x = 150 + i * 140;
    if (i < 2) { line(x - 14, 116, x - 10, 140, x + 14, 140); for (const q of [0, 10]) line(x + q, 132, x + q + 3, 124, x + q, 116); }
    if (i === 2) { g.beginPath(); g.moveTo(x - 22, 140); g.quadraticCurveTo(x, 106, x + 22, 140); g.closePath(); g.stroke(); }
    if (i === 3) line(x - 24, 138, x + 24, 138, x + 18, 126, x + 8, 126, x + 2, 115, x - 14, 115, x - 24, 126, x - 24, 138);
  }

  // Dials: glowing ring, black cap, legends
  DIALS.forEach((r, i) => {
    const x = r[0] + 80, y = r[1] + 80;
    g.fillStyle = '#0a0a0b';
    g.beginPath(); g.arc(x, y, 78, 0, 7); g.fill();
    g.strokeStyle = i === 0 ? '#e8efff' : RED;
    g.lineWidth = 5;
    g.beginPath(); g.arc(x, y, 68, Math.PI * 0.80, Math.PI * 1.5); g.stroke();
    g.strokeStyle = RED;
    g.beginPath(); g.arc(x, y, 68, Math.PI * 1.5, Math.PI * 2.2); g.stroke();
    g.fillStyle = '#17181a';
    g.beginPath(); g.arc(x, y, 56, 0, 7); g.fill();
    g.strokeStyle = '#33363a';
    g.lineWidth = 2;
    line(x - 48, y, x + 48, y);
    g.fillStyle = RED;
    font(i === 1 ? 28 : 24);
    g.fillText(['MAX', 'AUTO', 'MODE'][i], x, y - 22);
    g.fillText(['', 'OFF', 'AC'][i], x, y + 24);
    if (i === 0) { g.strokeStyle = RED; g.lineWidth = 4; g.beginPath(); g.arc(x, y + 24, 12, 0, 7); g.stroke(); line(x, y + 12, x, y + 36); }
  });
  for (const [r, t] of [[REST, 'REST'], [SYNC, 'SYNC']] as const) { fill(r, '#101113'); g.fillStyle = DIM; font(34); g.fillText(t, r[0] + 60, r[1] + 23); }

  // Gate: P R N D/S
  fill(GATE, '#111214');
  g.fillStyle = RED;
  font(44);
  ['P', 'R', 'N', 'D/S'].forEach((t, i) => g.fillText(t, GATE[0] + 55, GATE[1] + 36 + i * 62));

  // Touch keys down the side of the head unit
  fill(SIDE, '#030304');
  g.strokeStyle = g.fillStyle = RED;
  g.lineWidth = 3;
  for (let i = 0; i < 6; i++) { const y = SIDE[1] + 24 + i * 56; g.beginPath(); g.arc(SIDE[0] + 12, y, i === 0 ? 6 : 4, 0, 7); if (i % 2) g.fill(); else g.stroke(); }

  // Reading light
  const q = g.createLinearGradient(0, LAMP[1], 0, LAMP[1] + LAMP[3]);
  q.addColorStop(0, '#e07a18'); q.addColorStop(0.35, '#ffd487'); q.addColorStop(0.6, '#ffe9b8'); q.addColorStop(1, '#d9680f');
  g.fillStyle = q;
  g.beginPath(); g.roundRect(LAMP[0], LAMP[1], LAMP[2], LAMP[3], 30); g.fill();
  sheet = c;
  return c;
}

export const artUv = (p: ArtQuad['px']): [number, number, number, number] => [p[0] / ART_W, 1 - (p[1] + p[3]) / ART_H, (p[0] + p[2]) / ART_W, 1 - p[1] / ART_H];

/** The truck seen from above, nose up, about 100 units long */
function plan(g: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  g.save();
  g.translate(x, y);
  g.scale(s, s);
  g.fillStyle = '#eef1f4';
  g.beginPath(); g.roundRect(-20, -50, 40, 100, [15, 15, 6, 6]); g.fill();
  for (const q of [-1, 1]) g.fillRect(q * 23 - 3.5, -20, 7, 5);
  g.fillStyle = '#1a222b';
  g.beginPath(); g.moveTo(-16, -22); g.quadraticCurveTo(0, -30, 16, -22); g.lineTo(13, -12); g.lineTo(-13, -12); g.closePath(); g.fill();
  g.fillRect(-13, 11, 26, 4);
  g.fillRect(-14, 19, 28, 26);
  g.fillStyle = '#3a444f';
  for (let i = 0; i < 4; i++) g.fillRect(-12, 22 + i * 6, 24, 2);
  g.restore();
}

export interface UnitReadings { speedKmh: number; gearText: string; driveMode: string; manual: boolean; sport: boolean; shifting: boolean; pitchDeg: number; rollDeg: number; tirePsi: number; boostBar: number; waterDepthM: number; coolantTempC: number | null }

const face = (px: number, w = 600): string => `${w} ${px}px "Segoe UI", Arial, sans-serif`;

/** Between the dials: clock and the truck from above, with the gear and the speed the driver needs */
export function amarokCluster(g: CanvasRenderingContext2D, r: UnitReadings, clock: string, h: number): void {
  g.fillStyle = '#06080a';
  g.fillRect(0, 0, 280, h);
  g.textBaseline = 'middle';
  g.fillStyle = '#eef1f4';
  g.textAlign = 'center';
  g.font = face(28, 700);
  g.fillText(clock, 138, 20);
  g.fillStyle = '#39414a';
  g.fillRect(14, 38, 248, 2);
  plan(g, 138, 100, 1.0);
  g.fillStyle = r.shifting ? '#7b8791' : '#ffffff';
  g.font = face(60, 700);
  g.fillText(r.gearText, 56, 92);
  g.font = face(56, 600);
  g.fillStyle = '#ffffff';
  g.fillText(String(Math.round(r.speedKmh)), 220, 92);
  g.fillStyle = '#9aa5af';
  g.font = face(18);
  g.fillText(r.manual ? 'MANUEL' : r.sport ? 'SPORT' : 'OTO', 56, 134);
  g.fillText('km/sa', 220, 134);
  g.fillStyle = '#39414a';
  g.fillRect(14, 162, 248, 2);
  g.fillStyle = '#eef1f4';
  g.font = face(26, 700);
  g.textAlign = 'left';
  g.fillText(r.driveMode, 16, 186);
  g.textAlign = 'right';
  g.fillText(r.coolantTempC === null ? '' : `${Math.round(r.coolantTempC)}°C`, 262, 186);
}

/** Head unit: the radio page, with the readings of the off-road page either side of the truck */
export function amarokRadio(g: CanvasRenderingContext2D, r: UnitReadings, clock: string, w: number, h: number, modes: readonly string[]): void {
  g.fillStyle = '#0b0d13';
  g.fillRect(0, 0, w, h);
  g.textBaseline = 'middle';
  // Status line
  g.fillStyle = '#171a22';
  g.fillRect(0, 0, w, 26);
  g.fillStyle = '#e4e8ec';
  g.font = face(17);
  g.textAlign = 'left';
  g.beginPath(); g.moveTo(12, 14); g.lineTo(20, 6); g.lineTo(28, 14); g.lineTo(25, 14); g.lineTo(25, 20); g.lineTo(15, 20); g.lineTo(15, 14); g.closePath(); g.fill();
  g.fillText('Radyo', 38, 14);
  g.textAlign = 'right';
  g.fillText(clock, w - 12, 14);
  // Tuner scale
  const q = g.createLinearGradient(0, 28, 0, 62);
  q.addColorStop(0, '#e0637c'); q.addColorStop(0.5, '#a92b46'); q.addColorStop(1, '#4a1422');
  g.fillStyle = q;
  g.fillRect(0, 28, w, 34);
  for (let i = 0; i <= 46; i++) { g.fillStyle = i % 9 === 0 ? '#ffffff' : '#ffffff80'; g.fillRect(14 + i * 9.8, 30, 1.6, i % 9 === 0 ? 13 : 7); }
  g.fillStyle = '#ffffffc0';
  g.font = face(13);
  g.textAlign = 'center';
  ['87.5', '91.6', '95.7', '99.8', '103.9'].forEach((t, i) => g.fillText(t, 22 + i * 88.2, 53));
  g.fillStyle = '#ff2430';
  g.fillRect(352, 28, 4, 34);
  g.beginPath(); g.arc(354, 34, 7, 0, 7); g.fill();
  // The truck in its frame, arrows beside it
  g.strokeStyle = '#c9ced4';
  g.lineWidth = 2.5;
  g.beginPath(); g.roundRect(188, 70, 104, 122, 6); g.stroke();
  plan(g, 240, 131, 1.08);
  g.lineWidth = 5;
  g.lineCap = g.lineJoin = 'round';
  g.strokeStyle = '#ffffff';
  for (const s of [-1, 1]) { const x = 240 + s * 76; g.beginPath(); g.moveTo(x - s * 5, 118); g.lineTo(x + s * 6, 131); g.lineTo(x - s * 5, 144); g.stroke(); }
  const read = (x: number, y: number, name: string, val: string, warn = 0): void => {
    g.textAlign = 'left';
    g.fillStyle = '#8f99a3';
    g.font = face(15);
    g.fillText(name, x, y);
    g.fillStyle = warn > 1 ? '#ff5b4a' : warn ? '#ffb23e' : '#ffffff';
    g.font = face(25, 700);
    g.fillText(val, x, y + 22);
  };
  const lean = (d: number): number => (Math.abs(d) > 30 ? 2 : Math.abs(d) > 20 ? 1 : 0);
  read(16, 82, 'EĞİM', `${Math.abs(Math.round(r.pitchDeg))}°`, lean(r.pitchDeg));
  read(16, 142, 'YATMA', `${Math.abs(Math.round(r.rollDeg))}°`, lean(r.rollDeg));
  read(88, 82, 'LASTİK', `${Math.round(r.tirePsi)}`);
  g.fillStyle = '#8f99a3';
  g.font = face(15);
  g.fillText('psi', 124, 106);
  read(346, 82, 'TURBO', `${Math.max(0, r.boostBar).toFixed(1)} bar`);
  read(346, 142, 'SU', r.waterDepthM > 0.02 ? `${Math.round(r.waterDepthM * 100)} cm` : '—');
  // Stations
  const preset = (x: number, y: number, n: number, t: string, on: boolean): void => {
    g.fillStyle = on ? '#c4202c' : '#20242d';
    g.strokeStyle = on ? '#ff6a72' : '#59616b';
    g.lineWidth = 1.5;
    g.beginPath(); g.roundRect(x, y, 170, 24, 3); g.fill(); g.stroke();
    g.fillStyle = '#ffffff';
    g.textAlign = 'left';
    g.font = face(16, 700);
    g.fillText(`${n}   ${t}`, x + 10, y + 13);
  };
  preset(10, 194, 1, 'POWERPOP', false);
  preset(10, 222, 2, '103.00', false);
  preset(300, 194, 3, 'RADYO D', true);
  preset(300, 222, 4, '103.70', false);
  g.fillStyle = '#e4e8ec';
  g.textAlign = 'center';
  g.font = face(17, 700);
  g.fillText('FM', 240, 214);
  // Bottom row: the drive mode
  g.fillStyle = '#171a22';
  g.fillRect(0, 252, w, h - 252);
  g.font = face(20, 700);
  ['2H', '4A', '4H', '4L'].forEach((m, i) => {
    if (!modes.includes(m)) return;
    const x = 62 + i * 118, on = m === r.driveMode;
    if (on) { g.fillStyle = '#c4202c'; g.beginPath(); g.roundRect(x - 40, 255, 80, 29, 4); g.fill(); }
    g.fillStyle = on ? '#ffffff' : '#8f99a3';
    g.fillText(m, x, 271);
  });
}
