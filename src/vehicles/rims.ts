import * as THREE from 'three';
import { RIM_COLORS, type Metal } from '../game/style';
import { Kit, lerp, Sink, smooth, type Look, type V2, type V3 } from './panelMesher';

/**
 * Rims from the workshop. Built looking along +z and turned outwards, one mesh per wheel. The colour is baked into the
 * vertices, so every rim of every truck uses one material.
 */
const DARK: Look = { color: 0x0d0f12, rough: 0.55, metal: 0.6, dirt: 0 };
const CHROME: Look = { color: 0xe8ecf0, rough: 0.1, metal: 1, dirt: 0 };
const look = (m: Metal): Look => ({ color: m.color, rough: m.rough, metal: m.metal, dirt: 0 });
/** What each model wears when no other colour is chosen, by its place in RIM_COLORS */
const OWN = [0, 6, 0, 0, 2, 0, 2, 3];

interface Disc { n: number; r0: number; r1: number; /** height of the face */ z: (r: number) => number; /** middle and half length of the windows */ at: number; half: number; /** half width of a spoke */ web: (r: number) => number; /** 2 = round, more = squarer */ sq: number; deep: number; twist?: number }

/** A disc with windows between its spokes, their edges rounded and their walls closed */
function pierced(k: Kit, d: Disc): void {
  const A = Math.PI / d.n, rm = (d.r0 + d.r1) / 2, rh = (d.r1 - d.r0) / 2;
  for (let i = 0; i < d.n; i++) {
    const put = (da: number, r: number, z: number, o: V3): void => { const a = i * 2 * A + da + (d.twist ?? 0) * (r - rm); o[0] = Math.cos(a) * r; o[1] = Math.sin(a) * r; o[2] = z; };
    const edge = (t: number): V2 => {
      const c = Math.cos(t), s = Math.sin(t), q = (Math.abs(c) ** d.sq + Math.abs(s) ** d.sq) ** (-1 / d.sq), r = d.at + s * q * d.half;
      return [c * q * (A - Math.asin(Math.min(0.99, d.web(r) / r))), r];
    };
    k.patch(32, 0, (u, v, o) => {
      const t = u * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), m = Math.max(Math.abs(c), Math.abs(s)), e = edge(t);
      const r = lerp(e[1], rm + (s / m) * rh, v);
      put(lerp(e[0], (c / m) * A, v), r, d.z(r) - 0.007 * Math.exp(-v * 9), o);
    }, [0, 0, 1], undefined, undefined, [0, 0.08, 0.22, 0.5, 1]);
    const side: V3 = [0, 0, 0], from: V3 = [0, 0, 0], e = edge(Math.PI);
    put(e[0], e[1], 0, from); put(0, e[1], 0, side);
    const open = k.occ;
    k.occ = 0.55;
    k.patch(32, 1, (u, v, o) => { const q = edge(u * Math.PI * 2); put(q[0], q[1], d.z(q[1]) - 0.007 - v * d.deep, o); }, [side[0] - from[0], side[1] - from[1], 0]);
    k.occ = open;
  }
}

const cache = new Map<string, THREE.BufferGeometry>();

/** `R` = radius of the seat of the tyre, `h` = half its width; +x is outboard */
export function rimGeometry(kind: number, color: number, R: number, h: number): THREE.BufferGeometry {
  const key = `${kind}/${color}/${R}/${h}`, hit = cache.get(key);
  if (hit) return hit;
  const sink = new Sink({ color: true, prm: true }), k = new Kit([sink]).to(sink), C = look(RIM_COLORS[color || OWN[kind]]);
  /** From the disc out over the lip, and the dark tube behind it */
  const barrel = (r: number, z: number, lip: Look): void => {
    k.use(DARK); k.occ = 0.5;
    k.lathe([[0.62 * R, -0.62 * h], [R * 0.93, -0.8 * h], [R * 0.93, -0.8 * h], [r, z - 0.012]], 40);
    k.occ = 1;
    k.use(lip).lathe([[r, z - 0.002], [lerp(r, R * 0.93, 0.7), lerp(z, 0.76 * h, 0.45)], [R * 0.935, 0.76 * h], [R * 0.955, 0.835 * h], [R * 0.985, 0.855 * h], [R * 1.012, 0.83 * h], [R * 1.02, 0.76 * h]], 56);
  };
  const hub = (z: number, nuts = 6, cap: Look = DARK): void => {
    k.use(cap).lathe([[0, z + 0.020], [0.024, z + 0.019], [0.030, z + 0.014], [0.032, z - 0.004]], 24);
    k.use(CHROME);
    for (let i = 0; i < nuts; i++) { const a = (i / nuts) * Math.PI * 2; k.cyl(0.0095, 0.022, Math.cos(a) * 0.052, Math.sin(a) * 0.052, z + 0.005, 'z', 6); }
  };
  const spoked = (d: Disc, nuts = 6): void => { k.use(C).lathe([[0, d.z(0)], [d.r0 * 0.5, d.z(d.r0 * 0.5)], [d.r0, d.z(d.r0)]], 32); pierced(k, d); hub(d.z(0.03), nuts); };
  k.at(0, 0, 0, () => {
    if (kind === 1) {
      // Pressed steel: the bowl swells before it falls to the rim
      const z = (r: number): number => h * (0.40 + 0.26 * smooth(0.28 * R, 0.52 * R, r) - 0.14 * smooth(0.62 * R, 0.90 * R, r));
      spoked({ n: 8, r0: 0.44 * R, r1: 0.90 * R, z, at: 0.69 * R, half: 0.115 * R, web: (r) => r * Math.sin(Math.PI / 8 - 0.165), sq: 2, deep: 0.012 }, 5);
      barrel(0.90 * R, z(0.90 * R), C);
    } else if (kind === 2) {
      const z = (r: number): number => h * (0.42 + 0.26 * smooth(0.3 * R, 0.86 * R, r));
      spoked({ n: 8, r0: 0.34 * R, r1: 0.86 * R, z, at: 0.62 * R, half: 0.205 * R, web: (r) => 0.0135 + 0.02 * smooth(0.7 * R, 0.86 * R, r), sq: 3.2, deep: 0.03 });
      barrel(0.86 * R, z(0.86 * R), C);
      // The ring that holds the bead, bolted on from outside
      k.use(look(RIM_COLORS[color === 2 || color === 3 ? 1 : 2])).lathe([[0.875 * R, 0.80 * h], [0.875 * R, 0.93 * h], [0.89 * R, 0.96 * h], [0.89 * R, 0.96 * h], [1.03 * R, 0.96 * h], [1.03 * R, 0.96 * h], [1.05 * R, 0.92 * h], [1.05 * R, 0.78 * h]], 56);
      k.use(color === 2 || color === 3 ? CHROME : DARK);
      for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; k.cyl(0.0062, 0.011, Math.cos(a) * 0.96 * R, Math.sin(a) * 0.96 * R, 0.96 * h + 0.004, 'z', 6); }
    } else if (kind === 3) {
      const z = (r: number): number => h * (0.44 + 0.30 * smooth(0.24 * R, 0.90 * R, r));
      spoked({ n: 6, r0: 0.32 * R, r1: 0.91 * R, z, at: 0.63 * R, half: 0.235 * R, web: (r) => 0.021 + 0.010 * smooth(0.55 * R, 0.86 * R, r), sq: 4.5, deep: 0.042 });
      barrel(0.91 * R, z(0.91 * R), C);
    } else if (kind === 4) {
      // Two layers of thin spokes that cross each other
      const z0 = 0.50 * h, z1 = 0.64 * h, n = 12;
      k.use(C).lathe([[0, z0 + 0.004], [0.30 * R, z0 + 0.004], [0.34 * R, z0 - 0.004], [0.34 * R, z0 - 0.03]], 32);
      for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
        const a = (i / n) * Math.PI * 2, p = (r: number, t: number, z: number): V3 => [Math.cos(a + s * t) * r, Math.sin(a + s * t) * r, z];
        k.tube([p(0.30 * R, 0.10, z0 - 0.008), p(0.52 * R, 0.21, lerp(z0, z1, 0.45) - 0.010), p(0.74 * R, 0.29, lerp(z0, z1, 0.8) - 0.008), p(0.93 * R, 0.36, z1 - 0.004)], 0.0092, 6, { cap: false });
      }
      barrel(0.90 * R, z1 - 0.012, CHROME);
      hub(z0, 5);
    } else if (kind === 5) {
      const z = (r: number): number => h * (0.36 + 0.04 * smooth(0.2 * R, 0.7 * R, r));
      spoked({ n: 5, r0: 0.28 * R, r1: 0.74 * R, z, at: 0.525 * R, half: 0.185 * R, web: (r) => 0.020 + 0.006 * smooth(0.5 * R, 0.7 * R, r), sq: 3.6, deep: 0.02 }, 5);
      barrel(0.74 * R, z(0.74 * R), CHROME);
      k.use(CHROME);
      for (let i = 0; i < 20; i++) { const a = (i / 20) * Math.PI * 2; k.cyl(0.0048, 0.008, Math.cos(a) * 0.72 * R, Math.sin(a) * 0.72 * R, z(0.72 * R) + 0.003, 'z', 6); }
    } else if (kind === 6) {
      const z = (r: number): number => h * (0.46 + 0.28 * smooth(0.2 * R, 0.92 * R, r));
      spoked({ n: 12, r0: 0.36 * R, r1: 0.92 * R, z, at: 0.645 * R, half: 0.225 * R, web: (r) => 0.0085 + 0.012 * smooth(0.5 * R, 0.9 * R, r), sq: 3, deep: 0.03, twist: 0.62 / (0.56 * R) });
      barrel(0.92 * R, z(0.92 * R), C);
    } else {
      // One polished lid, with the knob it would need as a lid
      const z = 0.80 * h, ring = (r: number, e: number): V2[] => [[r - 0.006, e], [r, e - 0.0035], [r + 0.006, e]];
      k.use(C).lathe([[0, z], ...ring(0.30 * R, z), ...ring(0.36 * R, z - 0.0005), ...ring(0.70 * R, z - 0.002), [0.80 * R, z - 0.003], [0.88 * R, z - 0.010], [0.90 * R, z - 0.018], [0.955 * R, z - 0.014], [1.0 * R, z - 0.004], [1.02 * R, z - 0.012], [1.025 * R, z - 0.03]], 64);
      k.lathe([[0, z + 0.024], [0.013, z + 0.022], [0.019, z + 0.015], [0.013, z + 0.007], [0.009, z - 0.002]], 24);
    }
  }, 0, Math.PI / 2);
  const g = sink.toGeometry();
  cache.set(key, g);
  return g;
}
