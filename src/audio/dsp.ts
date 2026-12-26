/**
 * Small offline DSP kit for baking seamless loops and one-shots.
 * Every filter here is circular: it runs over the tail of the buffer first, so the state at sample 0
 * equals the state after the last sample and the result loops without a click.
 */

/** Bake rate. Nothing in this game needs content above 14 kHz; saves a third of the memory and time. */
export const SR = 32000;

export type Rng = () => number;

export function makeRng(seed: number): Rng {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Roughly normal, zero mean, unit variance. */
export const gauss = (r: Rng): number => (r() + r() + r() + r() + r() + r() - 3) * 1.414;
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
export const db = (d: number): number => Math.pow(10, d / 20);

export function white(n: number, r: Rng): Float32Array {
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = r() * 2 - 1;
  return x;
}

export type FiltType = 'lp' | 'hp' | 'bp' | 'peak' | 'hs' | 'ls';

/** In-place circular RBJ biquad. `bp` has unity peak gain. */
export function filt(x: Float32Array, type: FiltType, hz: number, q = 0.707, gainDb = 0): Float32Array {
  const w = (2 * Math.PI * Math.min(hz, SR * 0.46)) / SR;
  const c = Math.cos(w), s = Math.sin(w), al = s / (2 * q), A = Math.pow(10, gainDb / 40);
  let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
  if (type === 'lp') { b0 = b2 = (1 - c) / 2; b1 = 1 - c; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'hp') { b0 = b2 = (1 + c) / 2; b1 = -(1 + c); a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'bp') { b0 = al; b2 = -al; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'peak') { b0 = 1 + al * A; b1 = a1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a2 = 1 - al / A; }
  else {
    const k = 2 * Math.sqrt(A) * al, m = type === 'hs' ? -1 : 1;
    b0 = A * (A + 1 - m * (A - 1) * c + k); b1 = m * 2 * A * (A - 1 - m * (A + 1) * c); b2 = A * (A + 1 - m * (A - 1) * c - k);
    a0 = A + 1 + m * (A - 1) * c + k; a1 = -m * 2 * (A - 1 + m * (A + 1) * c); a2 = A + 1 + m * (A - 1) * c - k;
  }
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
  const n = x.length;
  let z1 = 0, z2 = 0;
  for (let i = n - Math.min(n, SR >> 2); i < n; i++) {
    const v = x[i], y = b0 * v + z1;
    z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y;
  }
  for (let i = 0; i < n; i++) {
    const v = x[i], y = b0 * v + z1;
    z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y;
    x[i] = y;
  }
  return x;
}

/** Adds a decaying resonance (modal ring) driven by `exc` into `out`; gain is the peak of its impulse response. */
export function ring(exc: Float32Array, out: Float32Array, hz: number, tau: number, gain: number): void {
  if (hz > SR * 0.46) return;
  const r = Math.exp(-1 / (tau * SR)), w = (2 * Math.PI * hz) / SR;
  const a1 = 2 * r * Math.cos(w), a2 = -r * r, b = gain * Math.sin(w), n = exc.length;
  let y1 = 0, y2 = 0;
  for (let i = n - Math.min(n, Math.ceil(tau * 9 * SR)); i < n; i++) {
    const y = b * exc[i] + a1 * y1 + a2 * y2; y2 = y1; y1 = y;
  }
  for (let i = 0; i < n; i++) {
    const y = b * exc[i] + a1 * y1 + a2 * y2; y2 = y1; y1 = y;
    out[i] += y;
  }
}

/** Pipe: y = x + r * LP(y delayed by d). Negative r = open end (odd quarter-wave resonances). */
export function pipe(x: Float32Array, seconds: number, r: number, lpHz: number): Float32Array {
  const d = Math.max(2, Math.round(seconds * SR)), n = x.length, line = new Float32Array(d);
  const k = 1 - Math.exp((-2 * Math.PI * lpHz) / SR);
  let p = 0, s = 0;
  const pre = Math.min(n, SR >> 1);
  for (let i = n - pre; i < 2 * n; i++) {
    const idx = i < n ? i : i - n;
    s += k * (line[p] - s);
    const y = x[idx] + r * s;
    line[p] = y;
    if (++p === d) p = 0;
    if (i >= n) x[idx] = y;
  }
  return x;
}

/** Adds one linearly interpolated impulse at a fractional position (wraps). */
export function hit(x: Float32Array, pos: number, a: number): void {
  const n = x.length;
  pos = ((pos % n) + n) % n;
  const i = Math.floor(pos), f = pos - i;
  x[i] += a * (1 - f);
  x[i + 1 === n ? 0 : i + 1] += a * f;
}

/** Adds an attack/decay envelope (wraps). */
export function env(x: Float32Array, pos: number, attack: number, decay: number, a: number): void {
  const n = x.length, at = Math.max(1, attack * SR), dk = decay * SR, len = Math.min(n, Math.ceil(at + dk * 7));
  let i = ((Math.floor(pos) % n) + n) % n;
  const k = Math.exp(-1 / dk);
  let e = a;
  for (let j = 0; j < len; j++) {
    if (j < at) { x[i] += a * (0.5 - 0.5 * Math.cos((Math.PI * j) / at)); }
    else { x[i] += e; e *= k; }
    if (++i === n) i = 0;
  }
}

/** Adds a raised-cosine hump centred on `pos` (wraps). */
export function hump(x: Float32Array, pos: number, width: number, a: number): void {
  const n = x.length, w = Math.min(n, Math.max(2, Math.round(width)));
  let i = ((Math.floor(pos - w / 2) % n) + n) % n;
  // cos by recurrence: these humps are the bulk of the baking work
  const k = 2 * Math.cos((2 * Math.PI) / w);
  let c1 = Math.cos(Math.PI / w), c0 = c1; // cos at j = 0 and j = -1
  for (let j = 0; j < w; j++) {
    x[i] += a * (0.5 - 0.5 * c1);
    const c = k * c1 - c0; c0 = c1; c1 = c;
    if (++i === n) i = 0;
  }
}

/** Adds a sine chirp grain with a soft attack and exponential decay (wraps). */
export function chirp(x: Float32Array, pos: number, f0: number, f1: number, dur: number, a: number, attack = 0.003): void {
  const n = x.length, len = Math.min(n, Math.round(dur * SR)), at = Math.max(1, attack * SR);
  let i = ((Math.floor(pos) % n) + n) % n, ph = 0;
  const kf = Math.pow(f1 / f0, 1 / len);
  let f = f0;
  for (let j = 0; j < len; j++) {
    const t = j / len;
    const e = Math.min(1, j / at) * (1 - t) * (1 - t);
    ph += (2 * Math.PI * f) / SR; f *= kf;
    x[i] += a * e * Math.sin(ph);
    if (++i === n) i = 0;
  }
}

/** Slow periodic random curve, 0..1, with about `hz` changes a second. */
export function wander(n: number, hz: number, r: Rng): Float32Array {
  const k = Math.max(2, Math.round((n / SR) * hz)), p = new Float32Array(k), x = new Float32Array(n);
  for (let i = 0; i < k; i++) p[i] = r();
  for (let i = 0; i < n; i++) {
    const u = (i / n) * k, j = Math.floor(u), f = u - j, s = f * f * (3 - 2 * f);
    x[i] = p[j % k] * (1 - s) + p[(j + 1) % k] * s;
  }
  return x;
}

export function mul(x: Float32Array, y: Float32Array): Float32Array {
  for (let i = 0; i < x.length; i++) x[i] *= y[i];
  return x;
}

export function add(x: Float32Array, y: Float32Array, g = 1): Float32Array {
  for (let i = 0; i < x.length; i++) x[i] += y[i] * g;
  return x;
}

export function rms(x: Float32Array): number {
  let s = 0;
  for (let i = 0; i < x.length; i++) s += x[i] * x[i];
  return Math.sqrt(s / x.length);
}

/** Scales to an RMS, then rounds off peaks above `ceil` so no single grain sticks out. */
export function level(x: Float32Array, target: number, ceil = 0.95): Float32Array {
  const g = target / Math.max(1e-9, rms(x)), k = ceil * 0.6;
  for (let i = 0; i < x.length; i++) {
    const v = x[i] * g, a = Math.abs(v);
    x[i] = a <= k ? v : Math.sign(v) * (k + (ceil - k) * Math.tanh((a - k) / (ceil - k)));
  }
  return x;
}

/** One-shots: peak normalise and make sure both ends are silent. */
export function shot(x: Float32Array, peak = 0.9, fade = 0.02): Float32Array {
  let m = 1e-9;
  for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
  const g = peak / m, f = Math.round(fade * SR), n = x.length;
  for (let i = 0; i < n; i++) x[i] *= g * Math.min(1, i / 16, (n - 1 - i) / f);
  return x;
}
