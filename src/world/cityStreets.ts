import * as THREE from 'three';
import { weatherSurface } from '../render/atmosphere';
import type { Obstacle } from '../physics/tireContactTypes';
import { arrayTexture, canvas, rnd, speckle, type CityBuildings } from './cityBuildings';
import { APRON, KERB, inside, walkWidth, type CityPlan } from './cityPlan';
import type { PropKind } from './cityProps';
import { shopGround } from './shopSites';

/** Pavements, kerbs, crossings, squares and everything standing on them, built square by square (320 m). */

const enum Layer { Paver, Concrete, Asphalt, Slab, Turf, Court, Pool, Rubber, Tactile, Paint }
/** metres per texture repeat */
const TILE = [1.6, 2, 2.5, 2.4, 4, 4, 3, 2, 0.4, 1];
const SQUARE = 320;

/** One straight piece of road between two cross-sections */
export interface StreetPiece {
  ax: number; az: number; bx: number; bz: number;
  /** cross-section directions at both ends, scaled to unit width */
  amx: number; amz: number; bmx: number; bmz: number;
  hwA: number; hwB: number;
  roadClass: number;
  oneway: boolean;
  road: number;
  v: number;
  len: number;
}

export interface StreetWorld {
  plan: CityPlan;
  /** Pieces whose middle lies in the square */
  pieces(cix: number, ciz: number): StreetPiece[];
  /** Signed distance to the kerb, corners rounded */
  gap(x: number, z: number): number;
  /** Top of the ground beside the road, or of the tarmac on it */
  top(x: number, z: number): number;
  /** Is there an opposite carriageway within reach on this side? */
  median(x: number, z: number, tx: number, tz: number, road: number): boolean;
  nearestRoad(x: number, z: number): { d: number; x: number; z: number; tx: number; tz: number; hw: number; oneway: boolean; roadClass: number; road: number } | null;
}

export interface CitySquare {
  flat: THREE.BufferGeometry | null;
  props: Partial<Record<PropKind, number[]>>;
  colors: Partial<Record<PropKind, number[]>>;
  obstacles: Obstacle[];
  /** 1 where the ground is paved, one byte per square metre */
  paved: Uint8Array;
}

function layers(): THREE.DataArrayTexture {
  const S = 256, L: CanvasRenderingContext2D[] = [];
  const base = (c: string, dark: number, light: number, seed: number, n = 5200) => { const g = canvas(S, S); g.fillStyle = c; g.fillRect(0, 0, S, S); speckle(g, n, 2.4, dark, light, seed); L.push(g); return g; };
  // Interlocking blocks in two greys and the odd red one
  let g = base('#a09b92', 0, 0, 1, 0);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 8; x++) {
    const v = rnd(x + y * 9, 3), px = x * 32 + (y & 1 ? 16 : 0);
    g.fillStyle = v > 0.86 ? '#a37a68' : `hsl(38,${6 + v * 4}%,${53 + v * 11}%)`;
    for (const o of [0, -S]) g.fillRect(px + o + 1, y * 16 + 1, 30, 14);
  }
  speckle(g, 5200, 2, 0.14, 0.12, 5);
  g = base('#aba79e', 0.16, 0.14, 11);
  g.fillStyle = 'rgba(50,46,40,0.6)'; g.fillRect(0, 0, 3, S); g.fillRect(128, 0, 3, S);
  base('#4b4a49', 0.34, 0.24, 21, 9000);
  g = base('#bdb4a3', 0, 0, 31, 0);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const v = rnd(x + y * 5, 33); g.fillStyle = `hsl(36,${12 + v * 6}%,${66 + v * 8}%)`; g.fillRect(x * 64 + 1, y * 64 + 1, 62, 62); }
  speckle(g, 5000, 2, 0.10, 0.10, 35);
  base('#3f6b33', 0.30, 0.18, 41, 12000);
  base('#3b6f8f', 0.10, 0.08, 51, 6000);
  g = base('#3fa4b8', 0, 0, 61, 0);
  g.lineWidth = 3;
  for (let i = 0; i < 26; i++) { g.strokeStyle = `rgba(225,250,255,${0.10 + rnd(i, 62) * 0.2})`; g.beginPath(); g.ellipse(rnd(i, 63) * S, rnd(i, 64) * S, 12 + rnd(i, 65) * 24, 8 + rnd(i, 66) * 18, rnd(i, 67) * 3, 0, 6.283); g.stroke(); }
  base('#a5523c', 0.16, 0.12, 71, 8000);
  g = base('#c9a227', 0.12, 0.10, 81);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { g.fillStyle = 'rgba(255,236,150,0.55)'; g.beginPath(); g.arc(x * 64 + 32, y * 64 + 32, 15, 0, 7); g.fill(); g.fillStyle = 'rgba(70,50,0,0.28)'; g.beginPath(); g.arc(x * 64 + 36, y * 64 + 37, 13, 0, 7); g.fill(); }
  g = base('#d9d8d2', 0.30, 0.05, 91, 9000);
  return arrayTexture(L);
}

export function createFlatMaterial(): { material: THREE.MeshStandardMaterial; texture: THREE.Texture } {
  const texture = layers();
  const m = weatherSurface(new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -8 }), 'road');
  m.customProgramCacheKey = () => 'city-flat';
  m.onBeforeCompile = (s) => {
    s.uniforms.uFlat = { value: texture };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aUv; varying vec3 vFlatUv; varying vec2 vFlatXZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlatUv = aUv; vFlatXZ = position.xz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform mediump sampler2DArray uFlat; varying vec3 vFlatUv; varying vec2 vFlatXZ; float flatL;')
      .replace('#include <map_fragment>', `
        flatL = floor(vFlatUv.z + 0.5);
        diffuseColor.rgb = texture(uFlat, vec3(vFlatUv.xy, flatL)).rgb;
        float fm = wxNoise(vFlatXZ * 0.22), fb = wxNoise(vFlatXZ * 1.7);
        diffuseColor.rgb *= 0.80 + 0.24 * fm + 0.10 * fb;
        // Tyres and shoes wear paint off in patches.
        if (flatL > 8.5) diffuseColor.rgb = mix(vec3(0.075), diffuseColor.rgb, 0.45 + 0.55 * smoothstep(0.25, 0.6, fb * 0.6 + fm * 0.4));`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = abs(flatL - 6.0) < 0.5 ? 0.06 : 0.9;');
  };
  return { material: m, texture };
}

class Flat {
  readonly paved = new Uint8Array(SQUARE * SQUARE);
  constructor(private readonly ox: number, private readonly oz: number) {}
  private pave(p: number[][]): void {
    const [a, b, c, d] = p, n = Math.ceil(Math.max(Math.hypot(b[0] - a[0], b[2] - a[2]), Math.hypot(c[0] - d[0], c[2] - d[2])) / 0.32) + 1, m = Math.ceil(Math.max(Math.hypot(d[0] - a[0], d[2] - a[2]), Math.hypot(c[0] - b[0], c[2] - b[2])) / 0.32) + 1;
    for (let i = 0; i <= n; i++) for (let k = 0; k <= m; k++) {
      const u = i / n, v = k / m, f = (e: number): number => (a[e] * (1 - u) + b[e] * u) * (1 - v) + (d[e] * (1 - u) + c[e] * u) * v;
      const X = f(0) - this.ox, Z = f(2) - this.oz, x = Math.floor(X), z = Math.floor(Z);
      // Only cells whose middle is covered: the soil starts where the paving ends.
      if (Math.abs(X - x - 0.5) > 0.28 || Math.abs(Z - z - 0.5) > 0.28) continue;
      if (x >= 0 && z >= 0 && x < SQUARE && z < SQUARE) this.paved[z * SQUARE + x] = 1;
    }
  }
  pos: number[] = []; nrm: number[] = []; uv: number[] = []; idx: number[] = [];
  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, l: Layer): number {
    this.pos.push(x, y, z);
    this.nrm.push(nx, ny, nz);
    this.uv.push(u / TILE[l], v / TILE[l], l);
    return this.pos.length / 3 - 1;
  }
  /** Corners in ring order; the winding is turned so that the face points along (nx, ny, nz). */
  quad(p: number[][], n: [number, number, number], uv: number[], l: Layer): void {
    if (n[1] > 0.9 && l !== Layer.Paint) this.pave(p);
    const [a, b, c] = p, ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const dot = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
    const i = p.map((q, k) => this.vert(q[0], q[1], q[2], n[0], n[1], n[2], uv[k * 2], uv[k * 2 + 1], l));
    if (dot >= 0) this.idx.push(i[0], i[1], i[2], i[0], i[2], i[3]);
    else this.idx.push(i[0], i[2], i[1], i[0], i[3], i[2]);
  }
  build(ox: number, oz: number): THREE.BufferGeometry | null {
    if (!this.idx.length) return null;
    for (let i = 0; i < this.pos.length; i += 3) { this.pos[i] -= ox; this.pos[i + 2] -= oz; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('aUv', new THREE.Float32BufferAttribute(this.uv, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

const CAR_PAINT = [0xe9eaea, 0xd9dadb, 0x1b1d20, 0x5b6067, 0x9aa0a5, 0x7a1519, 0x1c3a66, 0x33465a, 0xb8ab93, 0x2e4a3a, 0xe4e6e6, 0x3a3d42];
/** Lift above the ground surface (m), so that neither depth fighting nor the lattice of the ground shows through */
const LIFT = 0.012;

interface Station { x: number; z: number; ox: number; oz: number; inner: number; outer: number }

/**
 * Builds one square. A generator, so that the caller can spread the work over many frames: every `yield` is a good
 * moment to stop.
 */
export function* buildSquare(w: StreetWorld, houses: CityBuildings, cix: number, ciz: number): Generator<void, CitySquare> {
  const flat = new Flat(cix * SQUARE, ciz * SQUARE), props: CitySquare['props'] = {}, colors: CitySquare['colors'] = {}, obstacles: Obstacle[] = [];
  const x0 = cix * SQUARE, z0 = ciz * SQUARE, { plan } = w, D = plan.data;
  const here = (x: number, z: number): boolean => x >= x0 && x < x0 + SQUARE && z >= z0 && z < z0 + SQUARE;
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
  const put = (k: PropKind, x: number, z: number, yaw: number, s = 1, sy = s, y?: number, color?: number): number => {
    const h = y ?? w.top(x, z);
    M.compose(P.set(x, h, z), Q.setFromEuler(E.set(0, yaw, 0)), S.set(s, sy, s));
    const l = (props[k] ??= []);
    for (let i = 0; i < 16; i++) l.push(M.elements[i]);
    if (color !== undefined) { C.setHex(color); (colors[k] ??= []).push(C.r, C.g, C.b); }
    return h;
  };
  const solid = (x: number, z: number, y: number, h: number, r: number, hx = 0, hz = 0, yaw = 0) =>
    obstacles.push({ x, z, yMin: y - 1, yMax: y + h, radius: r, hx, hz, cos: Math.cos(yaw), sin: Math.sin(yaw) });
  /** Free spot off the road, away from walls and from what already stands there */
  const placed: Array<[number, number, number]> = [];
  const free = (x: number, z: number, r: number, road = r): boolean => {
    if (w.gap(x, z) < road || plan.houseGap(x, z) < r || shopGround('konyaalti_feslikan', x, z, r)) return false;
    for (const [a, b, c] of placed) if ((a - x) ** 2 + (b - z) ** 2 < (r + c) ** 2) return false;
    placed.push([x, z, r]);
    return true;
  };

  // --- pavements, kerbs and what lines the streets -------------------------------------------------------------------
  for (const p of w.pieces(cix, ciz)) {
    const W0 = walkWidth(p.roadClass);
    if (W0 === 0 || plan.urban((p.ax + p.bx) / 2, (p.az + p.bz) / 2) <= 0.5) continue;
    const tx = (p.bx - p.ax) / p.len, tz = (p.bz - p.az) / p.len, mg = Math.min(...[-1, 1].flatMap((q) => [0, 0.5, 1].map((t) => w.gap(p.ax + (p.bx - p.ax) * t - tz * q * (p.hwA + 0.5), p.az + (p.bz - p.az) * t + tx * q * (p.hwA + 0.5))))), steps = Math.max(1, Math.ceil(p.len / (mg < 0.3 ? 0.7 : 2.6)));
    for (const side of [-1, 1]) {
      const cx = (p.ax + p.bx) / 2, cz = (p.az + p.bz) / 2, hwM = (p.hwA + p.hwB) / 2;
      const median = p.oneway && w.median(cx + side * -tz * (hwM + 4), cz + side * tx * (hwM + 4), tx, tz, p.road), W = median ? 0.5 : W0;
      const at = (t: number): Station | null => {
        const x = p.ax + (p.bx - p.ax) * t, z = p.az + (p.bz - p.az) * t, mx = (p.amx + (p.bmx - p.amx) * t) * side, mz = (p.amz + (p.bmz - p.amz) * t) * side, hw = p.hwA + (p.hwB - p.hwA) * t;
        let inner = hw;
        for (let k = 0; ; k++) {
          const g = w.gap(x + mx * inner, z + mz * inner);
          if (g > -0.012) break;
          inner += Math.max(0.02, -g * 0.92);
          if (inner > hw + 4.6 || k > 9) return null;
        }
        // Where another road comes close the pavement narrows to what is left between them.
        let outer = inner + W;
        const g = w.gap(x + mx * outer, z + mz * outer);
        if (g < W * 0.4) outer = Math.max(inner + 0.2, inner + W * 0.5 + g * 0.5);
        return { x, z, ox: mx, oz: mz, inner, outer };
      };
      const emit = (a: Station, b: Station, va: number, vb: number, hwA: number, hwB: number) => {
        const P2 = (s: Station, d: number): [number, number] => [s.x + s.ox * d, s.z + s.oz * d];
        const kerbY = (s: Station): number => { const [x, z] = P2(s, s.inner + 0.02); return w.top(x, z) - Math.max(0, w.gap(x, z) > 0 ? KERB : 0); };
        const ya = kerbY(a), yb = kerbY(b), ha = ya + KERB + LIFT, hb = yb + KERB + LIFT, n: [number, number, number] = [-a.ox, 0, -a.oz], up: [number, number, number] = [0, 1, 0];
        const [ax, az] = P2(a, a.inner), [bx, bz] = P2(b, b.inner), [cx2, cz2] = P2(a, a.inner + 0.16), [dx, dz] = P2(b, b.inner + 0.16);
        flat.quad([[ax, ya - 0.12, az], [bx, yb - 0.12, bz], [bx, hb, bz], [ax, ha, az]], n, [va, 0, vb, 0, vb, 0.25, va, 0.25], Layer.Concrete);
        flat.quad([[ax, ha, az], [bx, hb, bz], [dx, hb, dz], [cx2, ha, cz2]], up, [va, 0.3, vb, 0.3, vb, 0.46, va, 0.46], Layer.Concrete);
        if (a.outer > a.inner + 0.2 || b.outer > b.inner + 0.2) {
          const [ex, ez] = P2(a, Math.max(a.outer, a.inner + 0.17)), [fx, fz] = P2(b, Math.max(b.outer, b.inner + 0.17)), ea = w.top(ex, ez) + LIFT, eb = w.top(fx, fz) + LIFT;
          const l: Layer = median ? Layer.Concrete : Layer.Paver;
          flat.quad([[cx2, ha, cz2], [dx, hb, dz], [fx, w.gap(fx, fz) > 0 ? eb : hb, fz], [ex, w.gap(ex, ez) > 0 ? ea : ha, ez]], up, [0.16, va, 0.16, vb, b.outer - b.inner, vb, a.outer - a.inner, va], l);
          // Guiding strip for the blind on the main streets
          if (!median && p.roadClass <= 1 && a.outer - a.inner > 1.6 && b.outer - b.inner > 1.6) {
            const u = 1.05, q = (s: Station, h: number, o: number, k: number): number[] => { const [x, z] = P2(s, s.inner + k); return [x, h + ((o - h) * (k - 0.16)) / (s.outer - s.inner - 0.16) + 0.006, z]; };
            flat.quad([q(a, ha, ea, u), q(b, hb, eb, u), q(b, hb, eb, u + 0.36), q(a, ha, ea, u + 0.36)], up, [0, va, 0, vb, 0.4, vb, 0.4, va], Layer.Tactile);
          }
        }
        // Rounded corners: tarmac between the straight edge of the ribbon and the kerb
        if (a.inner > hwA + 0.04 || b.inner > hwB + 0.04) {
          const [ix, iz] = P2(a, hwA - 0.3), [jx, jz] = P2(b, hwB - 0.3);
          flat.quad([[ix, ya + 0.004, iz], [jx, yb + 0.004, jz], [bx, yb + 0.004, bz], [ax, ya + 0.004, az]], up, [ix, iz, jx, jz, bx, bz, ax, az], Layer.Asphalt);
        }
      };
      let prev = at(0), tPrev = 0;
      const hwAt = (t: number): number => p.hwA + (p.hwB - p.hwA) * t;
      for (let k = 1; k <= steps; k++) {
        const t = k / steps, cur = at(t);
        if (prev && cur) emit(prev, cur, p.v + tPrev * p.len, p.v + t * p.len, hwAt(tPrev), hwAt(t));
        else if (prev || cur) {
          // The pavement ends between the two: find where
          let ok = prev ? tPrev : t, bad = prev ? t : tPrev, last = (prev ?? cur)!;
          for (let q = 0; q < 6; q++) { const m = (ok + bad) / 2, s = at(m); if (s) { ok = m; last = s; } else bad = m; }
          if (prev) emit(prev, last, p.v + tPrev * p.len, p.v + ok * p.len, hwAt(tPrev), hwAt(ok));
          else emit(last, cur!, p.v + ok * p.len, p.v + t * p.len, hwAt(ok), hwAt(t));
        }
        prev = cur;
        tPrev = t;
      }
      // Furniture stands at fixed distances along the road, so it does not depend on how the road is cut up.
      const each = (step: number, phase: number, f: (x: number, z: number, i: number, st: Station) => void) => {
        for (let i = Math.ceil((p.v - phase) / step); i * step + phase < p.v + p.len; i++) {
          const st = at((i * step + phase - p.v) / p.len);
          if (st && plan.urban(st.x, st.z) > 0.6) f(st.x, st.z, i, st);
        }
      };
      const yawIn = Math.atan2(-side * -tz, -side * tx), id = p.road * 2 + (side > 0 ? 1 : 0);
      const spot = (st: Station, d: number): [number, number] => [st.x + st.ox * d, st.z + st.oz * d];
      if (median) {
        // Only one of the two carriageways plants the strip between them.
        each(28, 4, (_x, _z, i, st) => {
          const g0 = w.gap(...spot(st, st.inner + 2.2));
          if (g0 < 0.7) return;
          let d = st.inner + 1.2, best = 0, bd = d;
          for (; d < st.inner + 14; d += 0.8) { const g = w.gap(...spot(st, d)); if (g > best) { best = g; bd = d; } else if (g < best - 1) break; }
          const [x, z] = spot(st, bd);
          if ((i & 1) === 0 || !free(x, z, 0.8, 0.7)) return;
          solid(x, z, put('lamp2', x, z, yawIn), 8, 0.12);
        });
        each(4.4, 1, (_x, _z, i, st) => {
          const [x, z] = spot(st, st.inner + 1.5);
          if (w.gap(x, z) > 0.9 && free(x, z, 0.7, 0.8)) put(rnd(i, id) > 0.3 ? 'bush' : 'hedge', x, z, Math.atan2(tx, tz) + 1.5708, 0.75 + rnd(i, id + 1) * 0.5);
        });
        continue;
      }
      each(p.roadClass === 2 ? 38 : 31, side * 7 + 9, (_x, _z, i, st) => {
        if (p.roadClass === 2 && side < 0) return;
        const [x, z] = spot(st, st.inner + 0.42);
        if (st.outer - st.inner < 0.9 || !free(x, z, 0.3, 0.3)) return;
        const h = put('lamp', x, z, yawIn, p.roadClass === 2 ? 0.85 : 1);
        solid(x, z, h, 7, 0.1);
        if (rnd(i, id) > 0.55) { const [a, b] = spot(st, st.inner + 0.42); if (free(a + tx * 1.1, b + tz * 1.1, 0.3, 0.3)) put('bin', a + tx * 1.1, b + tz * 1.1, yawIn); }
      });
      if (p.roadClass <= 1) {
        each(9.5, side * 2 + 3, (_x, _z, i, st) => {
          const [x, z] = spot(st, st.inner + 0.55);
          if (rnd(i, id + 5) < 0.28 || st.outer - st.inner < 2 || !free(x, z, 0.9, 0.45)) return;
          const s = 0.85 + rnd(i, id + 6) * 0.4, h = put('tree', x, z, rnd(i, id + 7) * 6.28, s);
          solid(x, z, h, 3, 0.16);
        });
        each(43, 13, (_x, _z, _i, st) => {
          const [x, z] = spot(st, st.outer - 0.45);
          if (st.outer - st.inner > 2 && free(x, z, 0.8, 1.4)) put('bench', x, z, yawIn);
        });
      } else {
        // Cars at the kerb of the side streets, facing the way the traffic goes
        each(6.1, 2, (x, z, i, st) => {
          if (st.inner > p.hwA + 0.15 || p.hwA < 2.9 || side < 0 || rnd(i, id + 9) > 0.42) return;
          if (D.crossings.some(([a, b]) => Math.abs(a / 10 - x) < 9 && Math.abs(b / 10 - z) < 9)) return;
          const near = (d: number): boolean => { const s = at((i * 6.1 + 2 + d - p.v) / p.len); return s !== null && s.inner < p.hwA + 0.15; };
          if (!near(3.4) || !near(-3.4) || !near(7) || !near(-7)) return;
          const cx3 = x + st.ox * (st.inner - 1.0), cz3 = z + st.oz * (st.inner - 1.0), van = rnd(i, id + 10) > 0.82, yaw = Math.atan2(tx, tz);
          const h = put(van ? 'van' : 'car', cx3, cz3, yaw, 1, 1, w.top(cx3, cz3), CAR_PAINT[Math.floor(rnd(i, id + 11) * CAR_PAINT.length)]);
          solid(cx3, cz3, h, 1.4, 0, 0.9, 2.15, yaw);
        });
      }
    }
    yield;
  }

  // --- footpaths -------------------------------------------------------------------------------------------------------
  for (const path of D.paths) {
    for (let i = 0; i + 3 < path.length; i += 2) {
      const ax = path[i] / 10, az = path[i + 1] / 10, bx = path[i + 2] / 10, bz = path[i + 3] / 10, l = Math.hypot(bx - ax, bz - az);
      if (l < 0.3 || !here((ax + bx) / 2, (az + bz) / 2) || plan.urban(ax, az) < 0.5) continue;
      const nx = (-(bz - az) / l) * 0.95, nz = ((bx - ax) / l) * 0.95, n = Math.ceil(l / 3);
      for (let k = 0; k < n; k++) {
        const s = k / n, e = (k + 1) / n, x1 = ax + (bx - ax) * s, z1 = az + (bz - az) * s, x2 = ax + (bx - ax) * e, z2 = az + (bz - az) * e;
        if (w.gap(x1, z1) < 1.3 || w.gap(x2, z2) < 1.3 || plan.houseGap((x1 + x2) / 2, (z1 + z2) / 2) < 0.6) continue;
        const q = [[x1 - nx, z1 - nz], [x2 - nx, z2 - nz], [x2 + nx, z2 + nz], [x1 + nx, z1 + nz]].map(([x, z]) => [x, w.top(x, z) + LIFT, z]);
        flat.quad(q, [0, 1, 0], [0, l * s, 0, l * e, 1.9, l * e, 1.9, l * s], Layer.Slab);
      }
    }
  }
  yield;

  // --- squares, car parks, pitches ------------------------------------------------------------------------------------
  const look: Partial<Record<string, Layer>> = { parking: Layer.Asphalt, plaza: Layer.Slab, pitch: Layer.Turf, court: Layer.Court, playground: Layer.Rubber, pool: Layer.Pool };
  let areaId = 0;
  for (const a of plan.allAreas()) {
    areaId++;
    const cx = (a.x0 + a.x1) / 2, cz = (a.z0 + a.z1) / 2;
    if (!here(cx, cz) || plan.urban(cx, cz) < 0.5) continue;
    const l = look[a.k], ring = Array.from({ length: a.p.length / 2 }, (_, i) => new THREE.Vector2(a.p[i * 2], a.p[i * 2 + 1]));
    if (l !== undefined) {
      const cut = (p: THREE.Vector2, q: THREE.Vector2, r: THREE.Vector2, depth: number): void => {
        const e = [p.distanceTo(q), q.distanceTo(r), r.distanceTo(p)], long = Math.max(...e);
        if (long > 5 && depth < 14) {
          const k = e.indexOf(long), T = [p, q, r], u = T[k], v = T[(k + 1) % 3], o = T[(k + 2) % 3], m = u.clone().add(v).multiplyScalar(0.5);
          cut(u, m, o, depth + 1);
          cut(m, v, o, depth + 1);
          return;
        }
        if (Math.min(w.gap(p.x, p.y), w.gap(q.x, q.y), w.gap(r.x, r.y)) < 0.25) return;
        const c = (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x), i = [p, q, r].map((v) => flat.vert(v.x, w.top(v.x, v.y) + LIFT * 0.6, v.y, 0, 1, 0, v.x, v.y, l));
        if (c > 0) flat.idx.push(i[0], i[2], i[1]); else flat.idx.push(i[0], i[1], i[2]);
      };
      for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(ring, [])) cut(ring[i], ring[j], ring[k], 0);
    }
    // Longest side: rows of parked cars, goals and trees line up with it.
    let bi = 0, bl = 0;
    for (let i = 0; i < ring.length; i++) { const d = ring[i].distanceTo(ring[(i + 1) % ring.length]); if (d > bl) { bl = d; bi = i; } }
    const u = ring[(bi + 1) % ring.length].clone().sub(ring[bi]).normalize(), v = new THREE.Vector2(-u.y, u.x), yaw = Math.atan2(u.x, u.y);
    const span = (d: THREE.Vector2): [number, number] => { let lo = Infinity, hi = -Infinity; for (const p of ring) { const k = p.dot(d); lo = Math.min(lo, k); hi = Math.max(hi, k); } return [lo, hi]; };
    const [u0, u1] = span(u), [v0, v1] = span(v), pt = (s: number, t: number): [number, number] => [u.x * s + v.x * t, u.y * s + v.y * t];
    const stripe = (s0: number, t0: number, s1: number, t1: number, wd: number) => {
      const A = pt(s0, t0), B = pt(s1, t1), l2 = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1, nx = (-(B[1] - A[1]) / l2) * wd, nz = ((B[0] - A[0]) / l2) * wd, n = Math.max(1, Math.ceil(l2 / 5));
      for (let k = 0; k < n; k++) {
        const x1 = A[0] + ((B[0] - A[0]) * k) / n, z1 = A[1] + ((B[1] - A[1]) * k) / n, x2 = A[0] + ((B[0] - A[0]) * (k + 1)) / n, z2 = A[1] + ((B[1] - A[1]) * (k + 1)) / n;
        if (!inside(a.p, (x1 + x2) / 2, (z1 + z2) / 2) || w.gap(x1, z1) < 0.4) continue;
        flat.quad([[x1 - nx, z1 - nz], [x2 - nx, z2 - nz], [x2 + nx, z2 + nz], [x1 + nx, z1 + nz]].map(([x, z]) => [x, w.top(x, z) + LIFT + 0.012, z]), [0, 1, 0], [0, 0, 0, l2 / n, wd * 2, l2 / n, wd * 2, 0], Layer.Paint);
      }
    };
    if (a.k === 'parking') {
      for (let t = v0 + 3, row = 0; t < v1 - 2; t += row % 2 ? 5.3 : 11, row++) for (let s = u0 + 2, i = 0; s < u1 - 1; s += 2.6, i++) {
        const [x, z] = pt(s, t);
        if (!inside(a.p, x, z) || w.gap(x, z) < 2.6 || plan.houseGap(x, z) < 2.6) continue;
        stripe(s - 1.3, t - 2.4, s - 1.3, t + 2.4, 0.05);
        const r = rnd(areaId * 97 + i, row);
        if (r > 0.6) continue;
        const cy = yaw + Math.PI / 2 + (r > 0.3 ? Math.PI : 0), h = put(r < 0.08 ? 'van' : 'car', x, z, cy, 1, 1, w.top(x, z) + 0.01, CAR_PAINT[Math.floor(rnd(i, row + areaId) * CAR_PAINT.length)]);
        solid(x, z, h, 1.4, 0, 0.9, 2.15, cy);
      }
    } else if (a.k === 'pitch' || a.k === 'court') {
      const m = a.k === 'court' ? 0.6 : 0.5;
      for (const [s0, t0, s1, t1] of [[u0 + m, v0 + m, u1 - m, v0 + m], [u0 + m, v1 - m, u1 - m, v1 - m], [u0 + m, v0 + m, u0 + m, v1 - m], [u1 - m, v0 + m, u1 - m, v1 - m], [(u0 + u1) / 2, v0 + m, (u0 + u1) / 2, v1 - m]]) stripe(s0, t0, s1, t1, 0.05);
      if (a.k === 'pitch' && u1 - u0 > 18) for (const e of [0, 1]) { const [x, z] = pt(e ? u1 - m : u0 + m, (v0 + v1) / 2); put('goal', x, z, yaw + (e ? Math.PI : 0), (v1 - v0) > 40 ? 2 : 1); }
    } else if (a.k === 'park' || a.k === 'orchard' || a.k === 'island') {
      const orchard = a.k === 'orchard', step = orchard ? 5.2 : a.k === 'island' ? 5 : 9;
      let n = 0;
      for (let t = v0 + step / 2; t < v1; t += step) for (let s = u0 + step / 2; s < u1; s += step) {
        const i = n++, j = orchard ? 0.6 : 5;
        if (i > 420) break;
        if (i % 24 === 23) yield;
        const [x, z] = pt(s + (rnd(i, areaId) - 0.5) * j, t + (rnd(i, areaId + 1) - 0.5) * j);
        if ((!orchard && rnd(i, areaId + 2) < 0.4) || !inside(a.p, x, z) || !free(x, z, 1.1, 2.2)) continue;
        const h = put('tree', x, z, rnd(i, areaId + 3) * 6.28, orchard ? 0.62 + rnd(i, areaId + 4) * 0.2 : 0.95 + rnd(i, areaId + 4) * 0.65);
        solid(x, z, h, 3, 0.16);
        if (!orchard && rnd(i, areaId + 5) > 0.72 && free(x + 1.9, z, 0.6, 1)) put('bench', x + 1.9, z, rnd(i, 3) * 6.28);
      }
      yield;
    }
  }
  yield;

  // --- houses: paved strip, solar heaters on the roof, gardens ----------------------------------------------------------
  for (const b of plan.buildings) {
    if (!here(b.cx, b.cz)) continue;
    const n = b.p.length / 2, y0 = houses.baseY[b.id];
    for (let i = 0; i < n && b.k !== 2; i++) {
      const j = (i + 1) % n, ax = b.p[i * 2], az = b.p[i * 2 + 1], bx = b.p[j * 2], bz = b.p[j * 2 + 1], l = Math.hypot(bx - ax, bz - az);
      if (l < 0.6) continue;
      const nx = ((bz - az) / l) * APRON, nz = (-(bx - ax) / l) * APRON, tx = ((bx - ax) / l) * APRON, tz = ((bz - az) / l) * APRON;
      const q = [[ax, az], [bx, bz], [bx + nx + tx, bz + nz + tz], [ax + nx - tx, az + nz - tz]];
      if (q.some(([x, z]) => w.gap(x, z) < 0.05)) continue;
      // Paved forecourt where the front of a block looks at the street
      if ((b.k === 0 || b.k === 6 || b.k === 5) && l > 5) {
        const ux = (bx - ax) / l, uz = (bz - az) / l, mx = nx / APRON, mz = nz / APRON, m = Math.ceil(l / 2.4);
        const reach = (u: number): number => {
          for (let d = 1; d < 13; d += 0.6) {
            const x = ax + ux * u + mx * d, z = az + uz * u + mz * d;
            if (d > 1.7 && plan.houseGap(x, z) < 1) return 0;
            if (w.gap(x, z) < 1.7) return d;
          }
          return 0;
        };
        let last = reach(0);
        for (let k = 1; k <= m; k++) {
          const u0 = (l * (k - 1)) / m, u1 = (l * k) / m, cur = reach(u1);
          if (last > 1.8 && cur > 1.8) {
            const cut = Math.ceil(Math.max(last, cur) / 3);
            for (let e = 0; e < cut; e++) {
              const pt2 = (u: number, d: number): number[] => { const x = ax + ux * u + mx * d, z = az + uz * u + mz * d; return [x, w.top(x, z) + LIFT * 0.7, z]; };
              flat.quad([pt2(u0, (last * e) / cut), pt2(u1, (cur * e) / cut), pt2(u1, (cur * (e + 1)) / cut), pt2(u0, (last * (e + 1)) / cut)], [0, 1, 0], [u0, (last * e) / cut, u1, (cur * e) / cut, u1, (cur * (e + 1)) / cut, u0, (last * (e + 1)) / cut], (b.id & 1) ? Layer.Slab : Layer.Paver);
            }
          }
          last = cur;
        }
        yield;
      }
      flat.quad(q.map(([x, z]) => [x, w.top(x, z) + LIFT * 0.4, z]), [0, 1, 0], [0, 0, l, 0, l + APRON, APRON, -APRON, APRON], Layer.Slab);
    }
    // Everything in the way of a car
    const yaw0 = Math.atan2(b.p[2] - b.p[0], b.p[3] - b.p[1]), c = Math.cos(yaw0), s = Math.sin(yaw0);
    let lo = Infinity, hi = -Infinity, lo2 = Infinity, hi2 = -Infinity;
    for (let i = 0; i < n; i++) { const dx = b.p[i * 2] - b.cx, dz = b.p[i * 2 + 1] - b.cz, a = dx * s + dz * c, e = dx * c - dz * s; lo = Math.min(lo, a); hi = Math.max(hi, a); lo2 = Math.min(lo2, e); hi2 = Math.max(hi2, e); }
    const area = Math.abs(ringArea(b.p)), full = area / ((hi - lo) * (hi2 - lo2) || 1);
    if (b.k !== 7) {
      if (full > 0.86) solid(b.cx + (s * (lo + hi) + c * (lo2 + hi2)) / 2, b.cz + (c * (lo + hi) - s * (lo2 + hi2)) / 2, y0, b.h, 0, (hi2 - lo2) / 2, (hi - lo) / 2, yaw0);
      else for (let i = 0; i < n; i++) {
        // Outlines with wings: one slab per wall, just inside of it
        const j = (i + 1) % n, ax = b.p[i * 2], az = b.p[i * 2 + 1], dx = b.p[j * 2] - ax, dz = b.p[j * 2 + 1] - az, l = Math.hypot(dx, dz);
        if (l > 0.5) solid(ax + dx / 2 - (dz / l) * 0.6, az + dz / 2 + (dx / l) * 0.6, y0, b.h, 0, 0.6, l / 2, Math.atan2(dx, dz));
      }
    }
    if ((b.k === 0 || (b.k === 1 && n > 4)) && area > 60) {
      const top = y0 + b.h, count = Math.min(9, Math.floor(area / 42)), south = Math.PI * 0.04;
      for (let k = 0; k < count * 3 && k < 24; k++) {
        const x = b.cx + (rnd(b.id, k) - 0.5) * b.r * 1.5, z = b.cz + (rnd(b.id, k + 40) - 0.5) * b.r * 1.5;
        if (Math.hypot(x - b.cx, z - b.cz) < 3 || !inside(b.p, x, z) || !inside(b.p, x + 1.4, z + 1.4) || !inside(b.p, x - 1.4, z - 1.4)) continue;
        put('solar', x, z, south, 1, 1, top);
      }
    }
    if (b.k <= 1) for (let k = 0; k < 7; k++) {
      const a = rnd(b.id, k + 80) * 6.283, d = b.r + 1.5 + rnd(b.id, k + 81) * 4.5, x = b.cx + Math.cos(a) * d, z = b.cz + Math.sin(a) * d, big = rnd(b.id, k + 82) > 0.5;
      if (plan.areaAt(x, z) || !free(x, z, big ? 1.9 : 0.9, walkWidth(1) + 0.6)) continue;
      const h = put(big ? 'tree' : rnd(b.id, k) > 0.5 ? 'bush' : 'hedge', x, z, a, big ? 0.7 + rnd(b.id, k + 83) * 0.6 : 0.8 + rnd(b.id, k + 84) * 0.6);
      if (big) solid(x, z, h, 3, 0.16);
    }
    yield;
  }

  // --- single mapped objects ---------------------------------------------------------------------------------------------
  const pairs = (l: number[], f: (x: number, z: number, i: number) => void) => { for (let i = 0; i < l.length; i += 2) if (here(l[i] / 10, l[i + 1] / 10)) f(l[i] / 10, l[i + 1] / 10, i); };
  const inTown = (x: number, z: number): boolean => plan.urban(x, z) > 0.5;
  pairs(D.pts.tree, (x, z, i) => { if (inTown(x, z) && free(x, z, 0.8, 0.5)) solid(x, z, put('tree', x, z, i, 0.9 + rnd(i, 5) * 0.5), 3, 0.16); });
  pairs(D.pts.bench, (x, z, i) => { if (inTown(x, z) && free(x, z, 0.7, 0.8)) put('bench', x, z, rnd(i, 6) * 6.28); });
  pairs(D.pts.playground, (x, z, i) => { if (inTown(x, z) && free(x, z, 2.4, 3)) solid(x, z, put('playset', x, z, rnd(i, 7) * 6.28), 3, 1.1); });
  pairs(D.pts.fountain, (x, z) => { if (inTown(x, z) && free(x, z, 2.7, 3)) solid(x, z, put('fountain', x, z, 0), 1, 2.6); });
  for (const f of D.fuel) {
    const x = f.x / 10, z = f.z / 10, r = here(x, z) ? w.nearestRoad(x, z) : null;
    if (!r || !free(x, z, 5, 3)) continue;
    const yaw = Math.atan2(r.tx, r.tz) + Math.PI / 2, h = put('canopy', x, z, yaw), c = Math.cos(yaw), s = Math.sin(yaw);
    for (const u of [-4.5, 4.5]) for (const v of [-2.6, 2.6]) solid(x + c * (u + 0.6) + s * v, z - s * (u + 0.6) + c * v, h, 5, 0, 1.4, 0.35, yaw);
  }
  for (const st of D.stops) {
    const x = st.x / 10, z = st.z / 10;
    if (!here(x, z) || !inTown(x, z)) continue;
    const r = w.nearestRoad(x, z);
    if (!r || r.roadClass > 2) continue;
    // Beside the road on the side the stop is mapped on; the right-hand side when it sits on the line itself.
    const lat = (z - r.z) * r.tx - (x - r.x) * r.tz, side = Math.abs(lat) < 0.8 ? 1 : Math.sign(lat), nx = -r.tz * side, nz = r.tx * side, d = r.hw + walkWidth(r.roadClass) + 0.2;
    const px = r.x + nx * d, pz = r.z + nz * d;
    if (w.gap(px, pz) < 1.3 || !free(px, pz, 1.3, 1.2)) continue;
    const yaw = Math.atan2(-nx, -nz);
    solid(px, pz, put('shelter', px, pz, yaw), 2.6, 0, 2.1, 0.8, yaw);
    put('sign', r.x + nx * (r.hw + 0.4) + r.tx * 2.8, r.z + nz * (r.hw + 0.4) + r.tz * 2.8, Math.atan2(r.tx, r.tz));
  }
  yield;

  // Zebra crossings with stop lines
  const done: Array<[number, number]> = [];
  for (const [cx, cz, lights] of D.crossings) {
    const x = cx / 10, z = cz / 10;
    if (!here(x, z) || !inTown(x, z)) continue;
    const r = w.nearestRoad(x, z);
    if (!r || r.d > r.hw + 1 || r.roadClass > 2 || done.some(([a, b]) => Math.hypot(a - r.x, b - r.z) < 5)) continue;
    done.push([r.x, r.z]);
    const n = Math.floor((r.hw * 2 - 0.5) / 1.0), nx = -r.tz, nz = r.tx;
    const bar = (lat: number, along: number, w2: number, l2: number) => {
      const X = (a: number, b: number): number[] => { const px = r.x + nx * a + r.tx * b, pz = r.z + nz * a + r.tz * b; return [px, w.top(px, pz) + 0.014, pz]; };
      if (w.gap(r.x + nx * lat + r.tx * along, r.z + nz * lat + r.tz * along) > -0.15) return;
      flat.quad([X(lat - w2, along - l2), X(lat + w2, along - l2), X(lat + w2, along + l2), X(lat - w2, along + l2)], [0, 1, 0], [0, 0, w2 * 2, 0, w2 * 2, l2 * 2, 0, l2 * 2], Layer.Paint);
    };
    for (let i = 0; i < n; i++) bar(-(n - 1) / 2 + i, 0, 0.25, 1.6);
    for (const dir of r.oneway ? [1] : [1, -1]) {
      const from = r.oneway ? -r.hw + 0.3 : 0.15, to = r.hw - 0.3, m = ((from + to) / 2) * dir;
      bar(m, -2.9 * dir, (to - from) / 2, 0.2);
      if (lights) {
        const px = r.x + nx * dir * (r.hw + 0.5) - r.tx * dir * 2.6, pz = r.z + nz * dir * (r.hw + 0.5) - r.tz * dir * 2.6;
        if (w.gap(px, pz) > 0.1) solid(px, pz, put('signal', px, pz, Math.atan2(r.tx * dir, r.tz * dir)), 5, 0.1);
      }
    }
    // Posts keep cars off the ends
    if (r.roadClass <= 1) for (const s of [-1, 1]) for (const o of [-2.2, 2.2]) {
      const px = r.x + nx * s * (r.hw + 0.35) + r.tx * o, pz = r.z + nz * s * (r.hw + 0.35) + r.tz * o;
      if (w.gap(px, pz) > 0.2) put('bollard', px, pz, 0);
    }
  }

  // Tables in front of cafes and restaurants
  for (const [i, s] of plan.shops.entries()) {
    if (s.w === 0) continue;
    const x = s.x / 10, z = s.z / 10, nx = s.nx / 1000, nz = s.nz / 1000;
    if (!here(x, z)) continue;
    if (s.g === 3) for (let k = 0; k < 3; k++) {
      const u = (k - 1) * 2.7, px = x + nx * 3 - nz * u, pz = z + nz * 3 + nx * u;
      if (free(px, pz, 1.1, 0.9)) solid(px, pz, put('table', px, pz, rnd(i, k) * 6.28, 1, 1, undefined, [0xf0ece2, 0xb8472f, 0x2f6b45, 0xe0c069][i % 4]), 1.2, 0.5);
    } else if (rnd(i, 9) > 0.6) { const px = x + nx * 1.1 - nz * (s.w / 20), pz = z + nz * 1.1 + nx * (s.w / 20); if (free(px, pz, 0.5, 0.6)) put('planter', px, pz, Math.atan2(nx, nz), 0.8); }
  }
  return { flat: flat.build(x0, z0), props, colors, obstacles, paved: flat.paved };
}

function ringArea(p: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) s += p[j] * p[i + 1] - p[i] * p[j + 1];
  return s / 2;
}
