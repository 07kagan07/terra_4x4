/** The bodies of the people: surfaces wrapped around a few soft solids, each vertex tied to one or two bones. No drawing here. */

export type Outfit = 'winter' | 'doctor' | 'overall';
export interface Build { outfit: Outfit; hat: 'beanie' | 'cap' | 'none'; beard: boolean; woman: boolean; /** Cut of the jacket: 0 parka, 1 quilted, 2 plain with scarf */ cut: number }
export interface Body { n: number; pos: Float32Array; nor: Float32Array; /** Place in the palette, and a tint of it */ slot: Uint8Array; tint: Float32Array; a: Uint8Array; b: Uint8Array; w: Float32Array; index: Uint16Array }

/** Places in the palette */
export const C = { skin: 0, hair: 1, coat: 2, trim: 3, trousers: 4, boot: 5, sole: 6, hat: 7, glove: 8, scarf: 9, white: 10, eye: 11, iris: 12, dark: 13, lip: 14, metal: 15, mark: 16, fur: 17, rag: 18 } as const;
export const SLOTS = 19;

/** Bones. An arm has 13 (upper, fore, hand, 4 fingers and the thumb of 2 each), a leg 3; the left side (+x) comes first */
export const B = { hips: 0, spine: 1, chest: 2, neck: 3, head: 4, jaw: 5, lid: 6, eyeL: 7, eyeR: 8, brow: 9, arm: 10, leg: 36, rag: 42, tool: 43 } as const;
export const BONES = 44, ARM = 13;
export const UPPER = 0.285, FORE = 0.255, THIGH = 0.43, SHIN = 0.41, EYE_Y = 1.635;
const SHOULDER = [0.184, 1.402, -0.005], HIP = [0.095, 0.92, 0], EYE = [0.0315, EYE_Y - 0.001, 0.0685];
/** Fingers: across the hand, length */
const FINGERS = [[0.029, 0.072], [0.0098, 0.08], [-0.0098, 0.075], [-0.0285, 0.06]];

/** Where each bone turns while the body stands straight with hanging arms */
export const REST = new Float64Array(BONES * 3);
{
  const put = (b: number, x: number, y: number, z: number): void => { REST.set([x, y, z], b * 3); };
  put(B.hips, 0, 0.95, 0); put(B.spine, 0, 1.06, -0.01); put(B.chest, 0, 1.22, -0.015); put(B.neck, 0, 1.47, -0.02); put(B.head, 0, 1.56, -0.005);
  put(B.jaw, 0, EYE_Y - 0.03, -0.005); put(B.lid, 0, EYE[1], EYE[2]); put(B.eyeL, EYE[0], EYE[1], EYE[2]); put(B.eyeR, -EYE[0], EYE[1], EYE[2]); put(B.brow, 0, EYE_Y, 0.08);
  for (const [k, s] of [[0, 1], [1, -1]]) {
    const o = B.arm + k * ARM, x = s * SHOULDER[0], y = SHOULDER[1], z = SHOULDER[2], l = B.leg + k * 3;
    put(o, x, y, z); put(o + 1, x, y - UPPER, z); put(o + 2, x, y - UPPER - FORE, z);
    const wy = y - UPPER - FORE;
    FINGERS.forEach(([fz, len], i) => { put(o + 3 + i * 2, x, wy - 0.086, z + fz); put(o + 4 + i * 2, x, wy - 0.086 - len * 0.5, z + fz); });
    put(o + 11, x - s * 0.004, wy - 0.026, z + 0.026); put(o + 12, x - s * 0.006, wy - 0.052, z + 0.052);
    put(l, s * HIP[0], HIP[1], HIP[2]); put(l + 1, s * HIP[0], HIP[1] - THIGH, 0); put(l + 2, s * HIP[0], HIP[1] - THIGH - SHIN, 0);
  }
}

type V = [number, number, number];
type Skin = [number, number, number];
type Paint = number | ((x: number, y: number, z: number, i: number, j: number) => [number, number, number?, number?]);
const { hypot, sin, cos, abs, min, max, PI } = Math;
const ease = (a: number, b: number, v: number): number => { const t = max(0, min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Soft solids */
const ell = (x: number, y: number, z: number, rx: number, ry: number, rz: number): number => { const k = hypot(x / rx, y / ry, z / rz), q = hypot(x / (rx * rx), y / (ry * ry), z / (rz * rz)); return q < 1e-6 ? -min(rx, ry, rz) : (k * (k - 1)) / q; };
const cone = (x: number, y: number, z: number, a: V, b: V, ra: number, rb: number): number => {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], t = max(0, min(1, ((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / (dx * dx + dy * dy + dz * dz)));
  return hypot(x - a[0] - dx * t, y - a[1] - dy * t, z - a[2] - dz * t) - mix(ra, rb, t);
};
const join = (a: number, b: number, k: number): number => { const h = max(0, k - abs(a - b)) / k; return min(a, b) - h * h * k * 0.25; };
const carve = (a: number, b: number, k: number): number => -join(-a, b, k);

/** Head around the eyes: x to the left, y up, z forward */
function skull(x: number, y: number, z: number, woman: boolean): number {
  const q = abs(x), f = woman ? 0.93 : 1;
  let d = ell(x, y - 0.029, z + 0.012, 0.0755, 0.086, 0.093);
  d = join(d, ell(x, y + 0.046, z - 0.02, 0.0575 * f, 0.064, 0.062), 0.035);
  d = join(d, ell(x, y + 0.094, z - 0.062, 0.02 * f, 0.015, 0.017), 0.03);
  d = join(d, hypot(q - 0.043, y + 0.024, z - 0.047) - 0.0225, 0.025);
  d = join(d, ell(x, y - 0.021, z - 0.068, 0.047, 0.011, woman ? 0.013 : 0.0165), 0.018);
  d = carve(d, hypot(q - 0.0315, (y + 0.002) * 1.25, z - 0.0925) - 0.0155, 0.014);
  d = join(d, ell(x, y + 0.064, z - 0.075, 0.026, 0.0155, 0.0145), 0.014);
  d = join(d, cone(x, y, z, [0, 0.01, 0.0835], [0, -0.034, woman ? 0.0985 : 0.102], 0.0068, woman ? 0.0088 : 0.0108), 0.011);
  return join(d, hypot(q - 0.0105, y + 0.038, z - 0.0905) - 0.0072, 0.007);
}

/** Trunk, without the thickness of the cloth */
function trunk(x: number, y: number, z: number, woman: boolean): number {
  const q = abs(x), f = woman ? 0.92 : 1;
  let d = ell(x, y - 0.93, z + 0.004, woman ? 0.162 : 0.15, 0.16, 0.112);
  d = join(d, ell(x, y - 1.08, z - 0.006, 0.149 * f, 0.19, 0.111), 0.06);
  d = join(d, ell(x, y - 1.27, z + 0.004, 0.166 * f, 0.18, 0.117), 0.06);
  if (woman) d = join(d, ell(q - 0.066, y - 1.275, z - 0.085, 0.06, 0.058, 0.048), 0.05);
  d = join(d, cone(q, y, z, [0, 1.41, -0.012], [0.163 * f, 1.396, -0.006], 0.07, 0.054), 0.05);
  return join(d, cone(q, y, z, [0.022, 1.462, -0.02], [0.13, 1.42, -0.012], 0.042, 0.035), 0.04);
}

class Mold {
  readonly pos: number[] = []; readonly nor: number[] = []; readonly slot: number[] = []; readonly tint: number[] = []; readonly a: number[] = []; readonly b: number[] = []; readonly w: number[] = []; readonly index: number[] = [];

  /** A sheet of points; `round` = the last column meets the first */
  sheet(rows: number, cols: number, round: boolean, at: (i: number, j: number) => V, skin: Skin | ((x: number, y: number, z: number) => Skin), paint: Paint, both = false): void {
    const base = this.pos.length / 3, n = rows * cols, P: number[] = [], N = new Float64Array(n * 3);
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) P.push(...at(i, j));
    let mx = 0, my = 0, mz = 0;
    for (let k = 0; k < n; k++) { mx += P[k * 3] / n; my += P[k * 3 + 1] / n; mz += P[k * 3 + 2] / n; }
    const tri: number[] = [];
    let out = 0;
    const face = (p: number, q: number, r: number): void => {
      const ax = P[q * 3] - P[p * 3], ay = P[q * 3 + 1] - P[p * 3 + 1], az = P[q * 3 + 2] - P[p * 3 + 2], bx = P[r * 3] - P[p * 3], by = P[r * 3 + 1] - P[p * 3 + 1], bz = P[r * 3 + 2] - P[p * 3 + 2];
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      if (hypot(nx, ny, nz) < 1e-10) return;
      tri.push(p, q, r);
      out += nx * (P[p * 3] - mx) + ny * (P[p * 3 + 1] - my) + nz * (P[p * 3 + 2] - mz);
      for (const v of [p, q, r]) { N[v * 3] += nx; N[v * 3 + 1] += ny; N[v * 3 + 2] += nz; }
    };
    for (let i = 0; i + 1 < rows; i++) for (let j = 0; j < (round ? cols : cols - 1); j++) {
      const p = i * cols + j, q = i * cols + ((j + 1) % cols), r = p + cols, s = q + cols;
      face(p, r, q); face(q, r, s);
    }
    // Points on one spot share their shading: poles, seams
    const same = new Map<string, number[]>();
    for (let k = 0; k < n; k++) { const key = `${Math.round(P[k * 3] * 2e4)},${Math.round(P[k * 3 + 1] * 2e4)},${Math.round(P[k * 3 + 2] * 2e4)}`, l = same.get(key); if (l) l.push(k); else same.set(key, [k]); }
    for (const l of same.values()) if (l.length > 1) { const s = [0, 0, 0]; for (const k of l) for (let c = 0; c < 3; c++) s[c] += N[k * 3 + c]; for (const k of l) N.set(s, k * 3); }
    const turn = out < 0 && !both ? -1 : 1;
    for (let k = 0; k < n; k++) {
      const x = P[k * 3], y = P[k * 3 + 1], z = P[k * 3 + 2], l = (hypot(N[k * 3], N[k * 3 + 1], N[k * 3 + 2]) || 1) * turn, s = typeof skin === 'function' ? skin(x, y, z) : skin;
      this.pos.push(x, y, z);
      this.nor.push(N[k * 3] / l, N[k * 3 + 1] / l, N[k * 3 + 2] / l);
      this.a.push(s[0]); this.b.push(s[1]); this.w.push(s[2]);
      const c = typeof paint === 'number' ? [paint, 1] : paint(x, y, z, Math.floor(k / cols), k % cols);
      this.slot.push(c[0]!);
      this.tint.push(c[1]!, c[2] ?? c[1]!, c[3] ?? c[2] ?? c[1]!);
    }
    for (let t = 0; t < tri.length; t += 3) { if (turn > 0) this.index.push(base + tri[t], base + tri[t + 1], base + tri[t + 2]); else this.index.push(base + tri[t], base + tri[t + 2], base + tri[t + 1]); }
    if (!both) return;
    // Thin cloth: a second side
    const top = this.pos.length / 3;
    for (let k = 0; k < n; k++) for (const [l, m, g] of [[this.pos, 3, 1], [this.nor, 3, -1], [this.tint, 3, 1], [this.slot, 1, 1], [this.a, 1, 1], [this.b, 1, 1], [this.w, 1, 1]] as Array<[number[], number, number]>) for (let c = 0; c < m; c++) l.push(l[(base + k) * m + c] * g);
    for (let t = 0; t < tri.length; t += 3) this.index.push(top + tri[t], top + tri[t + 2], top + tri[t + 1]);
  }

  /** A round thing along a line of points: radius across and along (flat things) */
  tube(line: V[], r: Array<number | [number, number]>, n: number, skin: Skin | ((x: number, y: number, z: number) => Skin), paint: Paint, side: V = [1, 0, 0], ends = true): void {
    const L = ends ? [line[0], ...line, line[line.length - 1]] : line, R = ends ? [0, ...r, 0] : r, F: Array<[V, V]> = [];
    let u = side;
    line.forEach((p, i) => {
      const a = line[max(0, i - 1)], b = line[min(line.length - 1, i + 1)], l = hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1, d: V = [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l], k = u[0] * d[0] + u[1] * d[1] + u[2] * d[2], e: V = [u[0] - d[0] * k, u[1] - d[1] * k, u[2] - d[2] * k], m = hypot(...e) || 1;
      u = [e[0] / m, e[1] / m, e[2] / m];
      F.push([u, [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]]]);
    });
    this.sheet(L.length, n, true, (i, j) => {
      const q = R[i], ru = typeof q === 'number' ? q : q[0], rv = typeof q === 'number' ? q : q[1], [e, f] = F[ends ? max(0, min(line.length - 1, i - 1)) : i], a = (j / n) * 2 * PI, p = L[i], c = cos(a) * ru, s = sin(a) * rv;
      return [p[0] + e[0] * c + f[0] * s, p[1] + e[1] * c + f[1] * s, p[2] + e[2] * c + f[2] * s];
    }, skin, paint);
  }
}

/** From outside along a line until the cloth `thick` above the solid is met */
function meet(f: (x: number, y: number, z: number) => number, o: V, d: V, far: number, thick: number): V {
  let t = 0;
  for (let k = 0; k < 28 && t < far; k++) { const e = f(o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t) - thick; if (e < 2e-4) break; t += e * 0.92; }
  t = min(t, far);
  return [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
}

/** A soft roll of numbers, the same everywhere */
const wave = (x: number, y: number): number => sin(x * 7.1 + y * 3.3) * 0.5 + sin(x * 13.7 - y * 9.1 + 1.7) * 0.3 + sin(y * 17.3 + x * 2.9) * 0.2;

export function buildBody(o: Build): Body {
  const M = new Mold(), doctor = o.outfit === 'doctor', overall = o.outfit === 'overall', parka = doctor || (!overall && o.cut === 0), quilt = !doctor && !overall && o.cut === 1, W = o.woman;
  const hem = overall ? 0.845 : parka ? 0.755 : quilt ? 0.86 : 0.82, body = (x: number, y: number, z: number): number => {
    const d = trunk(x, y, z, W);
    // The skirt of the jacket falls straight from the hips
    return overall ? d : join(d, max((hypot(x / ((W ? 0.168 : 0.156) + 0.12 * max(0, 0.96 - y)), (z + 0.002) / (0.116 + 0.11 * max(0, 0.96 - y))) - 1) * 0.118, y - 0.98, 0.7 - y), 0.1);
  };
  const puff = (y: number): number => (quilt ? 0.018 + 0.009 * Math.sqrt(abs(sin(((y - hem) / 0.082) * PI))) : overall ? 0.009 - 0.03 * ease(0.99, 0.87, y) : 0.019) - (parka ? 0.004 * Math.exp(-(((y - 1.07) / 0.03) ** 2)) : 0);
  const spineOf = (y: number): Skin => (y < 1.14 ? [B.spine, B.hips, ease(0.96, 1.1, y)] : [B.chest, B.spine, ease(1.14, 1.27, y)]);
  /** The skirt goes with the thighs a little */
  const onBody = (x: number, y: number): Skin => (!overall && y < 0.93 && abs(x) > 0.02 ? [B.hips, B.leg + (x > 0 ? 0 : 3), 1 - 0.32 * ease(0.95, 0.72, y) * ease(0.02, 0.09, abs(x))] : spineOf(y));

  // ---- trunk
  {
    const low = quilt ? 19 : 14, high = 11, rows = low + high + 2, cols = 26, y0 = 1.27;
    M.sheet(rows, cols, true, (i, j) => {
      const a = (j / cols) * 2 * PI, sx = sin(a), cz = cos(a), k = i - 2;
      const y = i < 2 ? hem : k < low ? mix(hem, y0, k / (low - 1)) : y0, e = k < low ? 0 : ((k - low + 1) / high) * 1.36, d: V = [-sx * cos(e), -sin(e), -cz * cos(e)];
      const wr = (quilt ? 0.0015 : 0.004) * wave(a * 1.3 + 2, y * 5), p = meet(body, [-d[0] * 0.6, y - d[1] * 0.6, -d[2] * 0.6], d, 0.6, puff(y - (k < low ? 0 : d[1] * 0.2)) + wr + (k === 0 && !overall ? 0.004 : 0));
      // The hem turns inwards
      return i === 0 ? [p[0] * 0.8, hem + 0.03, p[2] * 0.8] : p;
    }, onBody, (x, y, z, i) => {
      const fold = quilt ? 0.8 + 0.2 * min(1, abs(sin(((y - hem) / 0.082) * PI)) * 2.2) : 0.97 + 0.05 * wave(x * 9 + z * 5, y * 5), pit = 1 - 0.3 * ease(0.13, 0.19, abs(x)) * ease(1.1, 1.3, y) * (1 - ease(1.33, 1.42, y));
      return [C.coat, (i < 2 && !overall ? 0.45 : 1) * fold * pit * (0.86 + 0.14 * ease(0.75, 1.15, y))];
    });
  }
  /** Something flat sewn onto the front (z = 1) or the back */
  const patch = (cx: number, cy: number, w: number, h: number, up: number, slot: number, nx = 4, ny = 4, z = 1, shape?: (u: number, v: number) => [number, number], shade = 1): void => {
    M.sheet(ny, nx, false, (i, j) => {
      const u = j / (nx - 1) - 0.5, v = i / (ny - 1) - 0.5, [su, sv] = shape ? shape(u, v) : [u, v], x = cx + su * w, y = cy + sv * h, rim = !shape && (i === 0 || j === 0 || i === ny - 1 || j === nx - 1);
      return meet(body, [x, y, 0.5 * z], [0, 0, -z], 0.6, puff(y) + (rim ? 0.0005 : up));
    }, onBody, () => [slot, shade]);
  };
  const belt = (y0: number, y1: number, up: number, slot: number, shade = 1): void => M.sheet(4, 26, true, (i, j) => { const a = (j / 26) * 2 * PI, y = [y0, y0 + 0.003, y1 - 0.003, y1][i]; return meet(body, [sin(a) * 0.6, y, cos(a) * 0.6], [-sin(a), 0, -cos(a)], 0.6, puff(y) + (i % 3 ? up : 0)); }, onBody, () => [slot, shade]);
  const crescent = (cx: number, cy: number, r: number, up: number, z: number): void => M.sheet(12, 3, false, (i, j) => {
    // Between a large and a small circle, open to the right of whoever looks at it
    const a = 0.62 + (i / 11) * (2 * PI - 1.24), x1 = cos(a) * r, y1 = sin(a) * r, e = 0.28 * r, r2 = 0.79 * r, b = Math.atan2(y1, x1 - e), q = j / 2, x2 = e + cos(b) * r2, y2 = sin(b) * r2, x = mix(x1, x2, q), y = mix(y1, y2, q);
    return meet(body, [cx + z * x, cy + y, 0.5 * z], [0, 0, -z], 0.6, puff(cy + y) + up);
  }, onBody, C.mark);
  const zipTop = 1.42;
  patch(0, (hem + zipTop) / 2, parka ? 0.05 : 0.02, zipTop - hem - 0.006, 0.006, parka ? C.coat : C.trim, 3, 14, 1, undefined, parka ? 0.88 : 1);
  if (parka) patch(0.026, (hem + zipTop) / 2, 0.006, zipTop - hem - 0.01, 0.0075, C.trim, 2, 14, 1, (u, v) => [u, v]);
  for (const s of [-1, 1]) {
    if (overall) { patch(s * 0.08, 1.27, 0.088, 0.1, 0.006, C.coat, 4, 4, 1, undefined, 0.93); patch(s * 0.08, 1.312, 0.092, 0.03, 0.01, C.coat, 4, 3, 1, undefined, 1.12); }
    else if (quilt) M.sheet(5, 3, false, (i, j) => { const v = i / 4 - 0.5; return meet(body, [s * (0.122 - v * 0.03 + (j - 1) * 0.006), 0.99 + v * 0.13, 0.5], [0, 0, -1], 0.6, puff(1.0) + (j === 1 ? 0.004 : -0.002)); }, onBody, C.dark);
    else { patch(s * 0.105, hem + 0.155, 0.1, 0.125, 0.009, C.coat, 4, 5, 1, undefined, 0.94); patch(s * 0.105, hem + 0.21, 0.106, 0.036, 0.015, C.coat, 4, 3, 1, undefined, 1.1); }
  }
  if (overall) { belt(1.035, 1.075, 0.006, C.coat, 0.84); patch(0.08, 1.255, 0.055, 0.022, 0.0085, C.white, 3, 3); }
  if (doctor) {
    belt(1.135, 1.16, 0.0095, C.metal, 1.25);
    belt(hem + 0.045, hem + 0.07, 0.0095, C.metal, 1.25);
    const disc = (u: number, v: number): [number, number] => { const k = max(abs(u), abs(v)) / (hypot(u, v) || 1); return [u * k, v * k]; };
    patch(0.088, 1.285, 0.076, 0.076, 0.004, C.white, 7, 7, 1, disc);
    crescent(0.09, 1.285, 0.026, 0.007, 1);
    patch(0, 1.29, 0.19, 0.19, 0.004, C.white, 9, 9, -1, disc);
    crescent(0.008, 1.29, 0.068, 0.008, -1);
  }

  // ---- neck, collar, scarf
  const neck = (_x: number, y: number): Skin => (y < 1.5 ? [B.neck, B.chest, ease(1.43, 1.49, y)] : [B.head, B.neck, ease(1.5, 1.57, y)]);
  M.tube([[0, 1.42, -0.022], [0, 1.47, -0.02], [0, 1.52, -0.014], [0, 1.575, -0.006]], [0.058, W ? 0.047 : 0.053, W ? 0.045 : 0.052, 0.055], 12, neck, (_x, y) => [C.skin, 0.8 + 0.1 * ease(1.45, 1.52, y)], [1, 0, 0], false);
  {
    const tall = overall ? 0.036 : 0.058, wide = overall ? 0.022 : 0.03, gap = overall || doctor ? 0.42 : 0.2;
    // A standing collar, open in front: out, over the edge, and back in
    M.sheet(5, 19, false, (i, j) => {
      const a = gap + (j / 18) * (2 * PI - 2 * gap), h = [0, tall * 0.65, tall, tall * 0.92, 0][i], r = 0.062 + [wide, wide * 0.72, wide * 0.55, wide * 0.25, 0.004][i], front = ease(-0.2, 1, cos(a));
      return [sin(a) * r * 1.12, (overall ? 1.468 : 1.476) - 0.024 * front + h * (1 - 0.18 * front), -0.02 + cos(a) * r * (1.02 + 0.1 * front)];
    }, [B.chest, B.neck, 0.75], (_x, _y, _z, i) => [C.coat, i < 3 ? 1.04 : 0.6], false);
  }
  if (parka) {
    // The hood lies on the back
    const arc = (r: number, y: number, z: number): V[] => Array.from({ length: 11 }, (_, i) => { const a = 1.3 + (i / 10) * (2 * PI - 2.6), b = -cos(a); return [sin(a) * r * 1.05, y - 0.035 * max(0, b) - 0.045 * max(0, -b), z + cos(a) * r] as V; });
    M.tube(arc(0.108, 1.475, -0.028), [0.018, 0.026, 0.032, 0.038, 0.043, 0.046, 0.043, 0.038, 0.032, 0.026, 0.018], 8, [B.chest, B.chest, 1], (x, y, z) => [C.coat, 0.9 + 0.08 * wave(x * 9, z * 9 + y)], [0, 1, 0]);
    M.tube(arc(0.121, 1.506, -0.036), [0.012, 0.017, 0.019, 0.022, 0.021, 0.024, 0.021, 0.022, 0.019, 0.017, 0.012], 7, [B.chest, B.chest, 1], (x, y, z) => [C.fur, 0.9 + 0.14 * wave(x * 40, z * 37 + y * 21)], [0, 1, 0]);
  }
  if (!overall && !doctor && o.cut !== 1) {
    const loop = (r: number, y: number, k: number): V[] => Array.from({ length: 15 }, (_, i) => { const a = (i / 14) * 2 * PI + k; return [sin(a) * r * 1.03, y - 0.014 * cos(a) + 0.006 * sin(a * 2 + k), -0.014 + cos(a) * r] as V; });
    const knit = (x: number, y: number, z: number): [number, number] => [C.scarf, 0.92 + 0.16 * wave(x * 22 + z * 15, y * 30)];
    M.tube(loop(0.069, 1.487, 0.5), Array(15).fill([0.026, 0.021]), 8, [B.neck, B.chest, 0.6], knit, [0, 1, 0]);
    M.tube(loop(0.066, 1.522, 2.3), Array(15).fill([0.023, 0.018]), 8, [B.neck, B.chest, 0.8], knit, [0, 1, 0]);
    const down = [1.485, 1.45, 1.4, 1.34, 1.28, 1.225].map((y, i) => { const p = meet(body, [0.045 + i * 0.002, min(y, 1.42), 0.5], [0, 0, -1], 0.6, puff(y) + 0.012); return [p[0], y, p[2] + (i < 2 ? 0.006 : 0)] as V; });
    M.tube(down, [[0.02, 0.013], [0.028, 0.014], [0.032, 0.011], [0.033, 0.009], [0.034, 0.009], [0.035, 0.009]], 8, [B.chest, B.chest, 1], knit, [1, 0, 0]);
  }
  if (doctor) {
    // Stethoscope around the collar
    const front = (x: number, y: number): V => meet(body, [x, y, 0.5], [0, 0, -1], 0.6, puff(y) + 0.012), pipe = (l: V[], r = 0.0062): void => M.tube(l, Array(l.length).fill(r), 6, [B.chest, B.chest, 1], C.dark);
    const over: V[] = Array.from({ length: 9 }, (_, i) => { const a = 0.75 + (i / 8) * (2 * PI - 1.5), f = ease(-0.3, 1, cos(a)); return [sin(a) * 0.106, 1.512 - 0.042 * f, -0.02 + cos(a) * 0.106] as V; });
    pipe([front(0.072, 1.31), front(0.082, 1.35), front(0.086, 1.395), ...over, front(-0.086, 1.395), front(-0.08, 1.33), front(-0.066, 1.26), front(-0.058, 1.2)]);
    const [hx, hy, hz] = front(-0.057, 1.185);
    M.tube([[hx, hy, hz - 0.006], [hx, hy, hz + 0.006], [hx, hy, hz + 0.01]], [0.02, 0.02, 0.013], 12, [B.chest, B.chest, 1], C.metal);
  }

  // ---- head
  const sk = (x: number, y: number, z: number): number => skull(x, y, z, W), O: V = [0, -0.004, 0.004];
  const ray = (th: number, ph: number, thick: number): V => { const d: V = [-sin(th) * sin(ph), -cos(ph), -cos(th) * sin(ph)]; return meet(sk, [O[0] - d[0] * 0.3, O[1] - d[1] * 0.3, O[2] - d[2] * 0.3], d, 0.3, thick); };
  const up = (p: V): V => [p[0], p[1] + EYE_Y, p[2]];
  const jaw = (_x: number, wy: number, z: number): Skin => { const y = wy - EYE_Y; return [B.jaw, B.head, ease(-0.061, -0.076, y) * ease(-0.01, 0.055, z)]; };
  /** Where the beard grows */
  const beard = (x: number, y: number, z: number): number => {
    if (!o.beard) return 0;
    const q = abs(x), edge = -0.052 + 0.42 * max(0, q - 0.02), cheek = ease(edge + 0.008, edge - 0.008, y) * ease(-0.022, 0.0, z), lips = ease(1.25, 0.8, hypot(x / 0.027, (y + 0.0665) / 0.0085));
    return cheek * (1 - lips);
  };
  {
    const cols = o.beard ? 42 : 32, rows = 27;
    M.sheet(rows, cols, true, (i, j) => {
      const a = (j / cols) * 2 * PI, th = a - 0.62 * sin(a), v = i / (rows - 1), ph = PI * (v + 0.085 * sin(2 * PI * (v - 0.07)) * (v < 1 && v > 0 ? 1 : 0)) , c = max(0, min(PI, ph)), p = ray(th, c, 0);
      const b = beard(...p);
      return up(b > 0.02 ? ray(th, c, b * (0.0075 + 0.0015 * wave(p[0] * 60, p[1] * 60))) : p);
    }, jaw, (x, wy, z) => {
      const y = wy - EYE_Y, q = abs(x), b = beard(x, y, z);
      if (b > 0.45) return [C.hair, 0.9 + 0.12 * wave(x * 50, y * 60)];
      // Cold cheeks, nose and ears; shade in the corners of the eyes and under the chin
      const red = 0.75 * Math.exp(-(((q - 0.044) / 0.02) ** 2) - ((y + 0.03) / 0.018) ** 2) + 0.8 * Math.exp(-((q / 0.014) ** 2) - ((y + 0.034) / 0.014) ** 2) * ease(0.07, 0.09, z), pit = Math.exp(-(((q - 0.03) / 0.015) ** 2) - ((y - 0.003) / 0.011) ** 2) * ease(0.04, 0.07, z), low = ease(-0.095, -0.115, y) * 0.22, blue = o.beard || W ? 0 : 0.1 * ease(-0.04, -0.065, y) * ease(0, 0.04, z), s = (1 - 0.26 * pit - low - blue) * (o.beard ? 1 - b * 0.4 : 1);
      return [C.skin, s * (1 + 0.05 * red), s * (1 - 0.15 * red), s * (1 - 0.15 * red + blue * 0.4)];
    });
  }
  const face = (x: number, y: number, h: number): V => up(meet(sk, [x, y, 0.3], [0, 0, -1], 0.3, h));
  for (const s of [-1, 1]) {
    // Ear: a shell with a hollow
    M.sheet(5, 11, true, (i, j) => { const a = (j / 11) * 2 * PI, r = [1, 1.04, 0.86, 0.6, 0][i], lift = [0, 0.011, 0.0155, 0.0095, 0.006][i], h = cos(a) > 0 ? 1.06 : 0.92; return up([s * (0.069 + lift + 0.004 * -sin(a) * r), -0.008 + cos(a) * 0.03 * r * h, -0.012 + sin(a) * 0.0165 * r - 0.005 * cos(a) * r]); }, [B.head, B.head, 1], (_x, _y, _z, i) => { const d = [0.9, 1.05, 1.03, 0.72, 0.6][i]; return [C.skin, d, d * 0.84, d * 0.82]; });
    // Eye, iris, lids with a dark rim
    const c: V = [s * EYE[0], EYE[1], EYE[2]], e = s > 0 ? B.eyeL : B.eyeR, r = 0.0132;
    const dome = (rad: number, from: number, to: number, rows: number, cols: number, skin: Skin, paint: Paint, wide = 1.45): void => M.sheet(rows, cols, false, (i, j) => { const el = mix(from, to, i / (rows - 1)), az = (j / (cols - 1) - 0.5) * 2 * wide; return [c[0] + sin(az) * cos(el) * rad, c[1] + sin(el) * rad, c[2] + cos(az) * cos(el) * rad]; }, skin, paint);
    dome(r, -0.9, 0.9, 6, 8, [e, e, 1], (_x, _y, _z, i) => [C.eye, 0.72 + 0.28 * ease(5, 1, i)]);
    const cap = (rad: number, a: number, slot: number, off: V = [0, 0, 0], shade = 1): void => M.sheet(2, 10, true, (i, j) => { const q = [0, a][i], b = (j / 10) * 2 * PI; return [c[0] + sin(q) * cos(b) * rad + off[0], c[1] + sin(q) * sin(b) * rad + off[1], c[2] + cos(q) * rad + off[2]]; }, [e, e, 1], () => [slot, shade]);
    cap(r + 0.0004, 0.47, C.iris); cap(r + 0.0008, 0.24, C.dark); cap(r + 0.0012, 0.09, C.eye, [0.0022, 0.0026, 0], 1.15);
    dome(r + 0.0014, 0.3, 1.5, 5, 9, [B.lid, B.head, 1], (_x, _y, _z, i) => (i === 0 ? [C.dark, 1.2] : [C.skin, 0.84, 0.74, 0.72]), 1.35);
    dome(r + 0.0009, -1.35, -0.44, 4, 9, [B.head, B.head, 1], () => [C.skin, 0.86, 0.75, 0.73], 1.35);
    // Brow
    M.sheet(3, 7, false, (i, j) => { const u = j / 6, x = s * mix(0.012, 0.05, u), y = 0.0205 + 0.0055 * sin(u * 2.4) - 0.004 * u, h = (i - 1) * mix(W ? 0.0026 : 0.0042, 0.0012, u); return face(x, y + h, i === 1 ? 0.0034 : 0.0004); }, [B.brow, B.head, 1], () => [C.hair, 0.8]);
  }
  // Mouth: the gap opens between the head and the jaw
  {
    const half = W ? 0.0225 : 0.025, my = -0.0665, arc = (x: number): number => Math.sqrt(max(0, 1 - (x / half) ** 2)), line = (x: number): number => my + 0.0022 * (x / half) ** 2, cols = 9, xs = (j: number): number => (j / (cols - 1) - 0.5) * 2 * half;
    const lip = (dir: number, tall: number, bone: number): void => M.sheet(3, cols, false, (i, j) => { const x = xs(j), bow = dir > 0 ? 1 - 0.28 * Math.exp(-((x / 0.004) ** 2)) : 1; return face(x, line(x) + dir * [0, 0.5, 1][i] * tall * arc(x) * bow, [0.0012, 0.0024, 0.0004][i]); }, [bone, B.head, 1], (_x, _y, _z, i) => [C.lip, [0.72, 1, 1][i]]);
    lip(1, W ? 0.0062 : 0.004, B.head); lip(-1, W ? 0.008 : 0.0056, B.jaw);
    const first = M.pos.length / 3;
    M.sheet(2, cols, false, (i, j) => { const x = xs(j) * 0.96; return face(x, line(x) + (i ? -0.0006 : 0.0006), 0.0011); }, [B.head, B.head, 1], (_x, _y, _z, i) => [C.dark, i ? 1 : 1.3]);
    // Its lower edge goes with the jaw, less so in the corners
    for (let j = 0; j < cols; j++) { const v = first + cols + j; M.a[v] = B.jaw; M.w[v] = arc(xs(j)); }
  }

  // ---- hair and hats
  const hatted = o.hat !== 'none' && !doctor || (doctor && o.hat !== 'none');
  /** Lower edge of the hair, as an angle from the top; th = 0 is the front */
  const edge = (th: number): number => { const f = cos(th); return W ? mix(2.0, 0.93, ease(0.42, 0.75, f)) : mix(mix(2.13, 1.78, ease(-0.75, -0.05, f)), hatted ? 1.1 : 0.8 - 0.13 * Math.exp(-(((abs(Math.atan2(sin(th), f)) - 0.62) / 0.24) ** 2)) - (doctor ? 0.08 : 0), ease(0.18, 0.55, f)); };
  const HR = hatted ? 5 : 10;
  M.sheet(HR, 26, true, (i, j) => {
    const a = (j / 26) * 2 * PI, th = a, v = i / (HR - 1), ph = edge(th) * v, back = ease(0.3, -0.6, cos(th)), full = (hatted ? 0.004 : W ? 0.019 : doctor ? 0.0085 : 0.0115) + (W ? 0.012 * back * v : 0), h = i === HR - 1 ? -0.002 : full * (1 - 0.45 * v ** 6) + (hatted ? 0 : 0.0022 * wave(th * 5, v * 6)) + (!W && !hatted ? 0.009 * ease(0.2, 0.9, cos(th + 0.35)) * sin(min(1, v * 1.15) * PI) ** 2 : 0);
    return up(ray(th, ph, h));
  }, [B.head, B.head, 1], (x, y, z, i) => [C.hair, (0.86 + 0.24 * wave(Math.atan2(x, z) * 9, y * 14)) * (i > HR - 3 ? 0.9 : 1)]);
  if (W) {
    // Falls onto the shoulders behind
    M.sheet(8, 13, false, (i, j) => { const v = i / 7, u = j / 12 - 0.5, a = PI + u * 3.7, r = mix(0.088, 0.078, v) + 0.012 * sin(v * PI) + 0.003 * wave(u * 14, v * 4); return up([sin(a) * r * 0.99, 0.045 - v * 0.205, -0.014 + cos(a) * r * (1.06 - 0.1 * v)]); }, (_x, y) => [B.head, B.chest, ease(1.42, 1.56, y)], (x, y) => [C.hair, 0.8 + 0.22 * wave(x * 45, y * 9)], true);
  }
  if (hatted && o.hat === 'beanie') {
    const rim = (th: number): number => mix(1.62, 1.12, ease(-0.5, 0.75, cos(th)));
    M.sheet(8, 26, true, (i, j) => { const th = (j / 26) * 2 * PI, v = i / 7, p = ray(th, rim(th) * v, 0.012 + 0.004 * sin(v * PI) + 0.0012 * (j % 2)); return up([p[0], p[1] + 0.012 * (1 - v) ** 1.5, p[2] - 0.006 * (1 - v)]); }, [B.head, B.head, 1], (_x, _y, _z, _i, j) => [C.hat, j % 2 ? 1.05 : 0.86]);
    M.sheet(5, 26, true, (i, j) => { const th = (j / 26) * 2 * PI, e = rim(th) - 0.3 + [0.02, 0, 0.17, 0.33, 0.33][i]; return up(ray(th, e, [0.01, 0.018, 0.0195, 0.017, 0.004][i] + 0.0014 * (j % 2))); }, [B.head, B.head, 1], (_x, _y, _z, i, j) => [C.hat, (j % 2 ? 0.98 : 0.78) * (i === 4 ? 0.6 : 1)]);
    if (o.cut !== 1) M.tube([[0, 1.756, -0.022], [0, 1.77, -0.024], [0, 1.789, -0.026], [0, 1.806, -0.027], [0, 1.814, -0.027]], [0.012, 0.025, 0.031, 0.024, 0.012], 9, [B.head, B.head, 1], (x, y, z) => [C.scarf, 0.95 + 0.2 * wave(x * 90, z * 80 + y * 50)]);
  } else if (hatted) {
    // Flat cap of the villages, or a peaked cap in the workshop
    const rim = (th: number): number => mix(1.5, 1.2, ease(-0.5, 0.75, cos(th)));
    M.sheet(8, 24, true, (i, j) => { const th = (j / 24) * 2 * PI, v = i / 7, wide = overall ? 0 : 0.012 * sin(min(1, v * 1.25) * PI), p = ray(th, rim(th) * v, 0.011 + wide); return up([p[0], p[1] + (overall ? 0.008 * (1 - v) : -0.006 * (1 - v)), p[2] + (overall ? 0 : 0.008 * (1 - v))]); }, [B.head, B.head, 1], (x, _y, z, i) => [C.hat, (i === 7 ? 0.75 : 1) * (0.96 + 0.07 * wave(x * 40, z * 40))]);
    const long = overall ? 0.062 : 0.036;
    for (const [lift, shade] of [[0.0025, 1.02], [-0.0025, 0.55]]) M.sheet(4, 11, false, (i, j) => { const u = j / 10 - 0.5, th = u * 1.9, p = ray(th, rim(th) - 0.03, 0.009), k = i / 3; return up([p[0] * (1 + 0.04 * k), p[1] + (i === 3 ? 0 : lift) - 0.012 * k - 0.05 * u * u * k, p[2] + long * k * cos(u * 2.6)]); }, [B.head, B.head, 1], () => [C.hat, shade * (overall ? 0.9 : 1)], false);
  }
  if (doctor) {
    // Glasses
    for (const s of [-1, 1]) {
      const c: V = [s * 0.0325, EYE_Y - 0.002, 0.0935];
      M.tube(Array.from({ length: 13 }, (_, i) => { const a = (i / 12) * 2 * PI; return [c[0] + cos(a) * 0.0205, c[1] + sin(a) * 0.0158, c[2] - 0.006 * (cos(a) * s > 0 ? cos(a) * s : 0)] as V; }), Array(13).fill(0.0011), 4, [B.head, B.head, 1], C.dark, [0, 0, 1], false);
      M.tube([[s * 0.053, EYE_Y + 0.003, 0.087], [s * 0.072, EYE_Y + 0.005, 0.05], [s * 0.079, EYE_Y + 0.004, 0.0], [s * 0.077, EYE_Y - 0.004, -0.02]], [0.0012, 0.0012, 0.0012, 0.0012], 4, [B.head, B.head, 1], C.dark);
    }
    M.tube([[-0.012, EYE_Y + 0.002, 0.0945], [0, EYE_Y + 0.0045, 0.097], [0.012, EYE_Y + 0.002, 0.0945]], [0.0011, 0.0011, 0.0011], 4, [B.head, B.head, 1], C.dark, [0, 1, 0]);
  }

  // ---- arms and hands
  for (const [k, s] of [[0, 1], [1, -1]]) {
    const o0 = B.arm + k * ARM, x = s * SHOULDER[0], y = SHOULDER[1], z = SHOULDER[2], wy = y - UPPER - FORE, th = quilt ? 0.008 : overall ? -0.006 : 0.002, slim = W ? 0.92 : 1;
    const sleeve: Array<[number, number, number?]> = [[0.056, 0.01], [0.049, 0.032], [0.034, 0.049], [0.01, 0.0605], [-0.03, 0.064], [-0.075, 0.0605], [-0.12, 0.058], [-0.165, 0.0565], [-0.21, 0.054], [-0.245, 0.0535], [-0.272, 0.0545], [-0.3, 0.0545], [-0.33, 0.0535], [-0.375, 0.052], [-0.42, 0.0495], [-0.465, 0.046], [-0.505, 0.0435], [-0.528, 0.0425], [-0.53, 0.033]];
    M.sheet(sleeve.length, 12, true, (i, j) => {
      const [dy, r] = sleeve[i], a = (j / 12) * 2 * PI, q = quilt && i > 3 && i < 17 ? (i % 2 ? 0.0035 : -0.003) : 0.0022 * wave(a + dy * 9, dy * 24), R = r * slim + (i > 1 && i < 18 ? th : 0) + q, front = dy < -0.2 && dy > -0.36 ? 0.004 * cos(a) : 0;
      return [x + sin(a) * R * 0.97 - s * 0.004, y + dy, z + cos(a) * (R + front)];
    }, (_x, q) => { const d = q - y; return [o0 + 1, o0, ease(-UPPER + 0.042, -UPPER - 0.042, d)]; }, (px, _y, _z, i) => [C.coat, (quilt ? (i % 2 ? 1 : 0.84) : 1 + 0.05 * wave(i * 0.7, k * 3)) * (i === sleeve.length - 1 ? 0.4 : 1) * (0.9 + 0.1 * ease(-0.02, 0.05, (px - x) * s))]);
    M.sheet(4, 14, true, (i, j) => { const a = (j / 14) * 2 * PI, r = (0.0435 * slim + th) + [0.001, 0.004, 0.004, -0.002][i], dy = [-0.488, -0.493, -0.533, -0.536][i]; return [x + sin(a) * r, y + dy, z + cos(a) * r]; }, [o0 + 1, o0 + 1, 1], () => [C.trim, 1]);
    // Glove, or the bare hand of the mechanic and the doctor
    const bare = overall || doctor, hand = bare ? C.skin : C.glove, fat = (bare ? 1 : 1.16) * (W ? 0.92 : 1), H = o0 + 2;
    const palm: Array<[number, number, number, number]> = [[0.03, 0.025, 0.023, 0], [0, 0.0235, 0.027, 0], [-0.014, 0.0215, 0.031, 0.002], [-0.032, 0.0195, 0.0375, 0.004], [-0.052, 0.018, 0.0405, 0.002], [-0.074, 0.0165, 0.041, 0], [-0.09, 0.0145, 0.0395, 0], [-0.096, 0.006, 0.034, 0]];
    M.sheet(palm.length, 12, true, (i, j) => { const [dy, t, w, off] = palm[i], a = (j / 12) * 2 * PI, c = cos(a), n = sin(a), f = Math.sign(n) * abs(n) ** 0.75; return [x + f * t * fat, wy + dy, z + off + c * w * fat]; }, [H, o0 + 1, 1], (_x, _y, _z, i) => (bare ? [hand, 0.98, 0.93, 0.92] : [hand, i < 2 ? 0.85 : 1]));
    FINGERS.forEach(([fz, len], i) => {
      const f = H + 1 + i * 2, r = (0.0091 - (i === 3 ? 0.0011 : 0)) * fat, y0 = wy - 0.086, l = len * (bare ? 1 : 1.03), out = fz * 0.1;
      const at = (t: number): V => [x, y0 - t * l, z + fz + out * t];
      M.tube([[x, y0 + 0.012, z + fz], at(0.38), at(0.56), at(0.88), at(0.98)], [r, r * 0.99, r * 1.03, r * 0.88, r * 0.55], 6, (_x, q) => [f + 1, f, ease(0.4, 0.6, (y0 - q) / l)], (_x, q) => (bare ? [hand, 1, 0.93 - 0.05 * ease(0.8, 1, (y0 - q) / l), 0.92] : [hand, 0.97]));
    });
    const t0: V = [x - s * 0.003, wy - 0.018, z + 0.016], t1: V = [x - s * 0.006, wy - 0.05, z + 0.05], t2: V = [x - s * 0.008, wy - 0.081, z + 0.066], T = H + 9;
    const on = (a: V, b: V, t: number): V => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
    M.tube([t0, on(t0, t1, 0.5), t1, on(t1, t2, 0.4), on(t1, t2, 0.85), t2], [0.015 * fat, 0.0135 * fat, 0.0112 * fat, 0.0108 * fat, 0.0095 * fat, 0.0055 * fat], 7, (_x, q) => [T + 1, T, ease(wy - 0.042, wy - 0.06, q)], () => (bare ? [hand, 1, 0.92, 0.91] : [hand, 0.95]));
  }

  // ---- legs and boots
  for (const [k, s] of [[0, 1], [1, -1]]) {
    const l = B.leg + k * 3, x = s * HIP[0], tight = W ? 0.94 : 1;
    const leg: Array<[number, number, number]> = [[1.0, 0.045, 0], [0.945, 0.087, -0.004], [0.86, 0.0885, -0.004], [0.78, 0.0845, 0], [0.7, 0.079, 0.003], [0.62, 0.073, 0.004], [0.555, 0.068, 0.004], [0.515, 0.0665, 0.006], [0.48, 0.066, 0.006], [0.445, 0.064, 0.001], [0.39, 0.0635, -0.004], [0.32, 0.062, -0.005], [0.26, 0.0605, -0.003], [0.215, 0.063, 0], [0.2, 0.06, 0], [0.2, 0.04, 0]];
    M.sheet(leg.length, 12, true, (i, j) => { const [y, r, oz] = leg[i], a = (j / 12) * 2 * PI, R = r * tight + (overall ? [0, 0.002, 0.007, 0.006, 0.003][i] ?? 0 : i < 4 ? -0.016 : 0) + 0.0026 * wave(a * 1.4 + k * 2, y * 13) * (y < 0.6 ? 1.3 : 0.8); return [x + sin(a) * R * 0.97 + s * 0.004 * ease(0.7, 0.95, y), y, oz + cos(a) * R]; }, (_x, y) => (y > 0.8 ? [l, B.hips, ease(0.99, 0.86, y)] : [l + 1, l, ease(0.545, 0.435, y)]), (px, y, _z, i) => [C.trousers, (0.98 + 0.06 * wave(px * 20, y * 14)) * (i === 15 ? 0.4 : 1) * (0.88 + 0.12 * ease(-0.05, 0.03, (px - x) * s))]);
    // Boot: a shaft, then the foot from heel to toe over a dark sole
    M.sheet(6, 14, true, (i, j) => { const a = (j / 14) * 2 * PI, y = [0.25, 0.225, 0.19, 0.13, 0.09, 0.045][i], r = [0.03, 0.046, 0.0505, 0.0495, 0.049, 0.045][i]; return [x + sin(a) * r * 0.93, y, -0.004 + cos(a) * r * 1.08]; }, (_x, y) => [l + 1, l + 2, ease(0.075, 0.13, y)], () => [C.boot, 1]);
    const shoe = (low: number, tall: number[], grow: number, slot: number): void => {
      const zs = [-0.079, -0.072, -0.045, 0.0, 0.05, 0.1, 0.14, 0.17, 0.184, 0.188], ws = [0.012, 0.028, 0.037, 0.0365, 0.0405, 0.046, 0.0455, 0.037, 0.022, 0.006];
      M.sheet(12, 12, true, (row, j) => { const i = max(0, min(9, row - 1)); if (row === 0 || row === 11) return [x, low + tall[i] / 2, zs[i] * (1 + grow * 4)]; const a = (j / 12) * 2 * PI, c = cos(a), n = sin(a), h = tall[i], f = Math.sign(c) * abs(c) ** 0.7, v = n < 0 ? -(abs(n) ** 0.45) : n ** 0.8; return [x + f * (ws[i] + grow) + s * 0.006 * ease(0.03, 0.15, zs[i]), low + (h * (1 + v)) / 2, zs[i] * (1 + grow * 4)]; }, [l + 2, l + 1, 1], () => [slot, 1]);
    };
    shoe(0.012, [0.04, 0.075, 0.1, 0.108, 0.098, 0.078, 0.066, 0.054, 0.04, 0.024], 0, C.boot);
    shoe(0, [0.024, 0.026, 0.028, 0.026, 0.024, 0.024, 0.026, 0.028, 0.03, 0.026], 0.004, C.sole);
  }

  if (overall) {
    // Rag and spanner around their grip; the bone carries them to the hand or the pocket
    const R: V = [REST[B.rag * 3], REST[B.rag * 3 + 1], REST[B.rag * 3 + 2]], T: V = [REST[B.tool * 3], REST[B.tool * 3 + 1], REST[B.tool * 3 + 2]];
    M.sheet(7, 9, false, (i, j) => { const v = i / 6, u = j / 8 - 0.5, w = 0.045 + 0.1 * ease(0, 0.7, v); return [R[0] + u * w, R[1] + 0.03 - v * 0.19 - 0.02 * abs(u) * v, R[2] + 0.02 * sin(u * 11) * (0.35 + v * 0.8) + 0.006 * sin(v * 9 + u * 4)]; }, [B.rag, B.rag, 1], (x, y) => [C.rag, 0.92 + 0.24 * wave(x * 22, y * 19)], true);
    const at = (dz: number, dy = 0): V => [T[0], T[1] + dy, T[2] + dz], steel = (l: V[], r: Array<[number, number]>): void => M.tube(l, r, 6, [B.tool, B.tool, 1], C.metal, [0, 1, 0]);
    steel([at(-0.1), at(-0.09), at(0.1), at(0.11)], [[0.005, 0.003], [0.0085, 0.0036], [0.0075, 0.0036], [0.007, 0.0036]]);
    M.tube(Array.from({ length: 9 }, (_, i) => { const a = (i / 8) * 2 * PI; return at(-0.112 + sin(a) * 0.0135, cos(a) * 0.0135); }), Array(9).fill([0.0055, 0.0055]), 5, [B.tool, B.tool, 1], C.metal, [1, 0, 0], false);
    for (const s of [-1, 1]) steel([at(0.105, 0), at(0.12, s * 0.013), at(0.138, s * 0.0155), at(0.15, s * 0.0115)], [[0.006, 0.0045], [0.0065, 0.0045], [0.006, 0.0045], [0.0035, 0.004]]);
  }
  const n = M.pos.length / 3;
  return { n, pos: new Float32Array(M.pos), nor: new Float32Array(M.nor), slot: new Uint8Array(M.slot), tint: new Float32Array(M.tint), a: new Uint8Array(M.a), b: new Uint8Array(M.b), w: new Float32Array(M.w), index: new Uint16Array(M.index) };
}
