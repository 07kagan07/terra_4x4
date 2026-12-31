import {
  SR, Rng, add, chirp, env, filt, gauss, hit, hump, lerp, level, makeRng, mul, ring, shot, wander, white
} from './dsp';
import type { Truck } from './bakeEngine';

/** Tyre/ground textures, chassis and machinery loops, and one-shots. All synthesised from grains and modes. */

export const SURFACES = [
  'asphalt', 'packed_dirt', 'gravel', 'grass', 'forest_soil', 'mud', 'soupy_bog', 'sand', 'snow', 'rock', 'water_bed'
] as const;
export type Surface = (typeof SURFACES)[number];
/** slow = separate grains at walking pace, fast = dense rolling roar, slip = wheelspin / lock-up / side scrub */
export const LAYERS = ['slow', 'fast', 'slip'] as const;
export type Layer = (typeof LAYERS)[number];

/** Runs `f(position)` at Poisson-distributed times, `rate` per second. */
function scatter(n: number, rate: number, r: Rng, f: (pos: number) => void): void {
  for (let t = -Math.log(1 - r()) / rate; t < n / SR; t += -Math.log(1 - r()) / rate) f(t * SR);
}

const noise = (n: number, r: Rng, lo: number, hi: number): Float32Array => filt(filt(white(n, r), 'hp', lo, 0.6), 'lp', hi, 0.6);

/** Noise gated by random grains: `rate` bursts a second, each decaying over ~`decay` seconds. */
function grains(n: number, r: Rng, rate: number, decay: number, lo: number, hi: number, attack = 0.0008): Float32Array {
  const e = new Float32Array(n);
  scatter(n, rate, r, (p) => env(e, p, attack, decay * (0.4 + r() * 1.2), 0.15 + r() * r() * r() * 1.6));
  return mul(noise(n, r, lo, hi), e);
}

/** Small stones: short modal clicks at random pitches. */
function stones(n: number, r: Rng, rate: number, lo: number, hi: number, tau: number): Float32Array {
  const out = new Float32Array(n), bins = 9;
  for (let b = 0; b < bins; b++) {
    const e = new Float32Array(n);
    scatter(n, rate / bins, r, (p) => hump(e, p, 3 + r() * 5, (0.1 + r() * r() * r()) * (r() < 0.5 ? -1 : 1)));
    ring(e, out, lo * Math.pow(hi / lo, (b + r() * 0.8) / bins), tau * (1.3 - b / bins), 1);
  }
  return out;
}

/** A stone turning over under load: a cluster of clicks inside ~40 ms. */
function crunch(n: number, r: Rng, rate: number, lo: number, hi: number): Float32Array {
  const e = new Float32Array(n), out = new Float32Array(n);
  scatter(n, rate, r, (p) => {
    const a = 0.3 + r() * r() * 1.4, k = 4 + Math.floor(r() * 14);
    for (let i = 0; i < k; i++) env(e, p + r() * r() * 0.055 * SR, 0.0003, 0.0008 + r() * 0.003, a * (0.3 + r()));
  });
  add(out, mul(noise(n, r, lo, hi), e));
  return out;
}

/** Wet bubbles and suction: rising chirps. */
function bubbles(n: number, r: Rng, rate: number, lo: number, hi: number, dur: number): Float32Array {
  const x = new Float32Array(n);
  scatter(n, rate, r, (p) => {
    const f = lo * Math.pow(hi / lo, r());
    chirp(x, p, f, f * (1.25 + r() * 1.1), dur * (0.5 + r()), 0.2 + r() * r(), 0.004);
  });
  return x;
}

/** Tread lug sticking and letting go: 60-90% of the pitch energy sits in short, uneven squeaks. */
function squeaks(n: number, r: Rng, rate: number, lo: number, hi: number, dur: number): Float32Array {
  const x = new Float32Array(n);
  scatter(n, rate, r, (p) => {
    const f = lo * Math.pow(hi / lo, r()), len = Math.round(dur * (0.4 + r()) * SR), a = 0.3 + r() * 0.7, bend = 0.8 + r() * 0.5;
    let ph = 0;
    const s0 = Math.floor(p);
    for (let j = 0; j < len; j++) {
      const t = j / len;
      ph += (f * lerp(1, bend, t) * (1 + 0.05 * (r() - 0.5))) / SR; ph -= Math.floor(ph);
      x[(s0 + j) % n] += a * Math.sin(Math.PI * t) * (2 * ph - 1 + 0.3 * (r() - 0.5));
    }
  });
  return x;
}

/** Tyre screech: a few unstable stick-slip voices whose pitch wanders, in a bed of rubber noise. */
function screech(n: number, r: Rng): Float32Array {
  const x = new Float32Array(n);
  for (const [f, a] of [[610, 1], [655, 0.8], [930, 0.6], [1010, 0.45]]) {
    const w = wander(n, 7, r), g = wander(n, 5, r), fast = filt(white(n, r), 'lp', 120);
    // Close the phase over the loop: scale the mean frequency to a whole number of turns.
    let total = 0;
    const inc = new Float32Array(n);
    for (let i = 0; i < n; i++) { inc[i] = (f * (0.93 + 0.14 * w[i] + fast[i] * 0.35)) / SR; total += inc[i]; }
    const k = Math.round(total) / total;
    let ph = 0;
    for (let i = 0; i < n; i++) {
      ph += inc[i] * k;
      const u = ph - Math.floor(ph);
      x[i] += a * (0.35 + 0.65 * g[i]) * (Math.sin(2 * Math.PI * u) + 0.5 * Math.sin(4 * Math.PI * u + 0.6) + 0.3 * Math.sin(6 * Math.PI * u) + 0.14 * Math.sin(10 * Math.PI * u));
    }
  }
  return add(level(x, 0.7, 4), level(noise(n, r, 350, 3200), 1), 0.42);
}

/** Blend: each part is levelled first, so weights mean loudness. */
function mix(...parts: Array<[Float32Array, number]>): Float32Array {
  const out = new Float32Array(parts[0][0].length);
  for (const [x, g] of parts) add(out, level(x, 1, 14), g);
  return out;
}

const SURF: Record<Surface, Record<Layer, (n: number, r: Rng) => Float32Array>> = {
  asphalt: {
    slow: (n, r) => mix([noise(n, r, 50, 230), 1], [noise(n, r, 230, 600), 0.16], [stones(n, r, 5, 1200, 3200, 0.002), 0.05]),
    fast: (n, r) => {
      // Tread blocks have deliberately uneven pitch, so the hum is a band of close lines, not one tone.
      // Kept low and even: steady noise above ~600 Hz reads as running water, not as rubber on a dry road.
      const hum = new Float32Array(n), order = [1, 0.8, 1.17, 0.9, 1.08, 0.86, 1.2, 0.95];
      let p = 0, k = 0;
      while (p < n - 60) { hump(hum, p, 70, 0.8 + r() * 0.4); p += (SR / 235) * order[k++ % 8]; }
      filt(hum, 'bp', 250, 0.7);
      return mix([hum, 0.6], [noise(n, r, 50, 240), 1], [noise(n, r, 240, 620), 0.2], [noise(n, r, 700, 1800), 0.035]);
    },
    slip: screech
  },
  packed_dirt: {
    slow: (n, r) => mix([crunch(n, r, 22, 500, 4200), 0.75], [noise(n, r, 45, 260), 0.7], [stones(n, r, 25, 900, 4200, 0.0025), 0.25]),
    fast: (n, r) => mix([noise(n, r, 45, 330), 1], [grains(n, r, 160, 0.006, 350, 3200), 0.55], [stones(n, r, 60, 900, 5000, 0.002), 0.2], [noise(n, r, 1500, 6000), 0.14]),
    slip: (n, r) => mix([grains(n, r, 130, 0.009, 220, 2400), 0.9], [crunch(n, r, 45, 400, 4000), 0.6], [noise(n, r, 90, 700), 0.45])
  },
  gravel: {
    slow: (n, r) => mix([crunch(n, r, 42, 900, 7500), 1], [stones(n, r, 90, 1100, 6500, 0.0022), 0.7], [noise(n, r, 60, 300), 0.35]),
    fast: (n, r) => mix([grains(n, r, 420, 0.004, 900, 8000), 0.9], [stones(n, r, 420, 1000, 7000, 0.002), 0.7], [noise(n, r, 55, 420), 0.65]),
    slip: (n, r) => mix([crunch(n, r, 110, 500, 6000), 0.9], [stones(n, r, 260, 600, 4500, 0.004), 0.8], [grains(n, r, 90, 0.014, 160, 1400), 0.7])
  },
  grass: {
    slow: (n, r) => mix([grains(n, r, 30, 0.035, 2200, 9000, 0.012), 0.75], [noise(n, r, 40, 190), 0.6], [grains(n, r, 14, 0.02, 200, 900, 0.004), 0.35]),
    fast: (n, r) => mix([mul(noise(n, r, 1800, 9000), wander(n, 14, r)), 0.8], [noise(n, r, 45, 300), 0.8], [grains(n, r, 40, 0.014, 250, 1500), 0.3]),
    slip: (n, r) => mix([grains(n, r, 60, 0.022, 500, 5200, 0.004), 0.9], [grains(n, r, 26, 0.03, 90, 500, 0.003), 0.7], [bubbles(n, r, 14, 160, 420, 0.05), 0.2])
  },
  forest_soil: {
    slow: (n, r) => mix([crunch(n, r, 26, 1800, 9500), 0.8], [noise(n, r, 35, 170), 0.65], [stones(n, r, 7, 700, 2400, 0.005), 0.4]),
    fast: (n, r) => mix([grains(n, r, 190, 0.007, 1500, 9000), 0.7], [noise(n, r, 40, 260), 0.95], [stones(n, r, 22, 600, 2400, 0.004), 0.3]),
    slip: (n, r) => mix([crunch(n, r, 65, 900, 7000), 0.75], [grains(n, r, 45, 0.025, 110, 800, 0.003), 0.85], [stones(n, r, 25, 500, 2200, 0.006), 0.35])
  },
  mud: {
    slow: (n, r) => mix([bubbles(n, r, 17, 170, 620, 0.06), 0.8], [grains(n, r, 13, 0.035, 180, 1500, 0.008), 0.8], [noise(n, r, 40, 170), 0.4]),
    fast: (n, r) => mix([grains(n, r, 75, 0.016, 160, 1700, 0.002), 1], [bubbles(n, r, 45, 220, 900, 0.03), 0.4], [noise(n, r, 45, 260), 0.6], [grains(n, r, 60, 0.008, 1500, 6000), 0.22]),
    slip: (n, r) => mix([grains(n, r, 38, 0.03, 120, 1100, 0.004), 1], [bubbles(n, r, 40, 140, 700, 0.055), 0.65], [grains(n, r, 50, 0.01, 900, 5000), 0.35])
  },
  soupy_bog: {
    slow: (n, r) => mix([bubbles(n, r, 9, 80, 330, 0.15), 1], [grains(n, r, 5, 0.09, 90, 700, 0.03), 0.8], [bubbles(n, r, 14, 350, 900, 0.03), 0.22]),
    fast: (n, r) => mix([grains(n, r, 32, 0.035, 90, 900, 0.005), 1], [bubbles(n, r, 30, 110, 480, 0.08), 0.7], [grains(n, r, 45, 0.012, 900, 4500), 0.25]),
    slip: (n, r) => mix([grains(n, r, 19, 0.055, 70, 620, 0.008), 1], [bubbles(n, r, 34, 90, 420, 0.1), 0.85], [grains(n, r, 60, 0.012, 700, 4200), 0.3])
  },
  sand: {
    slow: (n, r) => mix([mul(noise(n, r, 1800, 8500), wander(n, 5, r)), 0.7], [noise(n, r, 40, 160), 0.45], [grains(n, r, 120, 0.004, 2500, 9000), 0.3]),
    fast: (n, r) => mix([noise(n, r, 1300, 7500), 0.75], [noise(n, r, 45, 240), 0.8], [mul(noise(n, r, 400, 1600), wander(n, 9, r)), 0.35]),
    slip: (n, r) => mix([mul(noise(n, r, 900, 7000), wander(n, 16, r)), 1], [grains(n, r, 45, 0.02, 180, 900, 0.004), 0.5], [noise(n, r, 60, 260), 0.4])
  },
  snow: {
    slow: (n, r) => mix([squeaks(n, r, 13, 260, 720, 0.07), 0.5], [crunch(n, r, 26, 700, 4500), 0.9], [noise(n, r, 40, 170), 0.35]),
    fast: (n, r) => mix([grains(n, r, 210, 0.008, 600, 4500), 0.8], [noise(n, r, 45, 260), 0.75], [squeaks(n, r, 17, 300, 700, 0.03), 0.16]),
    slip: (n, r) => mix([grains(n, r, 140, 0.012, 500, 6000), 1], [squeaks(n, r, 14, 320, 900, 0.05), 0.35], [noise(n, r, 1500, 7000), 0.3])
  },
  rock: {
    slow: (n, r) => mix([squeaks(n, r, 5, 170, 480, 0.09), 0.42], [grains(n, r, 26, 0.009, 200, 2600), 0.8], [stones(n, r, 10, 380, 2000, 0.006), 0.5]),
    fast: (n, r) => mix([grains(n, r, 60, 0.012, 60, 700), 1], [stones(n, r, 55, 450, 3000, 0.004), 0.4], [noise(n, r, 300, 2500), 0.35]),
    slip: (n, r) => mix([squeaks(n, r, 11, 330, 820, 0.12), 0.75], [grains(n, r, 75, 0.016, 350, 3500), 0.9], [stones(n, r, 25, 500, 2600, 0.006), 0.35])
  },
  water_bed: {
    slow: (n, r) => mix([bubbles(n, r, 45, 380, 1700, 0.028), 0.75], [mul(noise(n, r, 700, 5500), wander(n, 7, r)), 0.6], [noise(n, r, 90, 380), 0.25]),
    fast: (n, r) => mix([noise(n, r, 500, 7500), 0.9], [grains(n, r, 90, 0.016, 300, 3500), 0.7], [bubbles(n, r, 60, 350, 1600, 0.02), 0.25], [noise(n, r, 60, 300), 0.4]),
    slip: (n, r) => mix([grains(n, r, 45, 0.03, 250, 4500, 0.004), 1], [bubbles(n, r, 70, 260, 1200, 0.035), 0.5], [noise(n, r, 900, 7000), 0.4])
  }
};

export function bakeSurface(s: Surface, l: Layer): Float32Array {
  const r = makeRng(SURFACES.indexOf(s) * 97 + LAYERS.indexOf(l) * 11 + 5);
  const n = Math.round((l === 'slow' ? 3.1 : l === 'fast' ? 2.3 : 2.0) * SR);
  return level(filt(SURF[s][l](n, r), 'hp', 38), 0.12, 0.9);
}

// ---------------------------------------------------------------------------------------------- loops

export const LOOPS: Record<string, () => Float32Array[]> = {
  /** Shaft whistle (narrow, unsteady, never a pure sine) and compressor air rush. */
  turbo: () => {
    const r = makeRng(71), n = Math.round(2.6 * SR);
    const w = add(level(filt(filt(white(n, r), 'bp', 2100, 60), 'bp', 2100, 40), 1), level(filt(white(n, r), 'bp', 3150, 45), 1), 0.3);
    const a = filt(filt(white(n, r), 'bp', 2600, 0.7), 'hp', 700);
    return [level(w, 0.1), level(a, 0.1)];
  },
  /** Transfer-case gear mesh at 480 Hz nominal: harmonics with shaft-rate sidebands. */
  whine: () => {
    const r = makeRng(72), n = 2 * SR, x = new Float32Array(n), a = wander(n, 13, r), b = wander(n, 8, r);
    for (let i = 0; i < n; i++) {
      const u = (2 * Math.PI * i) / SR, m = 0.35 * Math.sin(15 * u) + 0.2 * Math.sin(37 * u);
      x[i] = (0.65 + 0.35 * a[i] + 0.25 * Math.sin(15 * u)) * (Math.sin(480 * u + m) + 0.45 * Math.sin(960 * u + 1.7 * m + 1) + 0.16 * b[i] * Math.sin(1440 * u + m)) + 0.3 * (0.5 + 0.5 * b[i]) * Math.sin(283 * u + m);
    }
    return [level(add(x, filt(white(n, r), 'bp', 700, 1.2), 0.5), 0.1)];
  },
  /** Mud on the tread of a tyre that is back on firm ground: lumps peeling off and smacking down, a wet patter. */
  caked: () => {
    const r = makeRng(79), n = Math.round(3.7 * SR);
    return [level(mix([grains(n, r, 26, 0.02, 160, 1300, 0.003), 1], [bubbles(n, r, 16, 200, 760, 0.035), 0.4], [grains(n, r, 34, 0.009, 900, 3600), 0.3]), 0.1)];
  },
  /** Loose things: tailgate, jack, tools, trim. */
  rattle: () => {
    const r = makeRng(73), n = Math.round(3.3 * SR), e = new Float32Array(n), x = new Float32Array(n);
    scatter(n, 11, r, (p) => { const k = 1 + Math.floor(r() * 4); let q = p; for (let i = 0; i < k; i++) { hump(e, q, 6 + r() * 6, (0.3 + r()) / (1 + i * 0.6)); q += (0.012 + r() * 0.03) * SR; } });
    for (const [f, t, g] of [[310, 0.018, 0.7], [640, 0.011, 0.8], [1130, 0.008, 0.6], [1870, 0.006, 0.45], [2950, 0.004, 0.3]]) ring(e, x, f, t, g);
    add(x, mul(noise(n, r, 500, 5000), filt(Float32Array.from(e, Math.abs), 'lp', 90)), 2);
    return [level(x, 0.09)];
  },
  /** Skid plate and frame dragging: grinding noise through sheet-metal modes. */
  scrape: () => {
    const r = makeRng(74), n = Math.round(2.4 * SR), g = grains(n, r, 85, 0.012, 150, 4500), x = new Float32Array(n);
    for (const [f, t, a] of [[170, 0.02, 0.5], [395, 0.014, 0.5], [720, 0.01, 0.4], [1310, 0.007, 0.3], [2240, 0.005, 0.2]]) ring(g, x, f, t, a);
    return [level(add(x, g, 0.7), 0.13)];
  },
  /** Wind and air: two decorrelated channels, also used (slowed) as the ambience bed. */
  wind: () => {
    const n = Math.round(6.7 * SR);
    return [75, 76].map((seed) => {
      // A low, nearly even rush. Swelling noise around 1 kHz sounds like water, whatever it is meant to be.
      const r = makeRng(seed), x = noise(n, r, 60, 340), y = noise(n, r, 340, 1300), g = wander(n, 0.5, r);
      for (let i = 0; i < n; i++) x[i] = (x[i] + y[i] * 0.16) * (0.82 + 0.3 * g[i]);
      return level(x, 0.1);
    });
  },
  /** Series-wound winch motor and planetary gears at no-load speed. */
  winch: () => {
    const r = makeRng(77), n = 2 * SR, x = new Float32Array(n), w = wander(n, 10, r), nz = filt(white(n, r), 'bp', 1500, 0.5);
    for (let i = 0; i < n; i++) {
      const u = (2 * Math.PI * i) / SR, j = 0.5 * Math.sin(23 * u) + 0.25 * Math.sin(61 * u);
      const comm = Math.sin(340 * u + j), saw = Math.max(0, Math.sin(85 * u + 0.5 * j));
      x[i] = (0.7 + 0.3 * w[i]) * (0.75 * comm + 0.5 * Math.sin(680 * u + j + 1) + 0.3 * Math.sin(1020 * u + 1.5 * j) + 0.2 * Math.sin(1700 * u + 2 * j)) + 2.4 * nz[i] * (0.3 + saw);
    }
    return [level(filt(filt(x, 'hp', 160), 'lp', 4800), 0.11)];
  },
  /** Rope under strain: stick-slip creaks on the drum. */
  cable: () => {
    const r = makeRng(78), n = Math.round(3.7 * SR), x = squeaks(n, r, 3.2, 210, 460, 0.13), y = new Float32Array(n);
    const e = new Float32Array(n); scatter(n, 5, r, (p) => hit(e, p, 0.3 + r()));
    ring(e, y, 880, 0.02, 0.8); ring(e, y, 1630, 0.012, 0.5);
    filt(x, 'bp', 520, 0.7);
    return [level(mix([x, 1], [y, 0.7]), 0.08)];
  },
  /** Control signal, not sound: 0 = cylinder fires, -1 = misfire. Drives engine gain when the intake is drowned. */
  misfire: () => {
    const r = makeRng(79), n = Math.round(4.1 * SR), x = new Float32Array(n);
    let i = 0;
    while (i < n - 2000) { const on = Math.round((0.05 + r() * 0.28) * SR), off = Math.round((0.05 + r() * 0.2) * SR); for (let j = i + on; j < Math.min(n - 600, i + on + off); j++) x[j] = -1; i += on + off; }
    return [filt(x, 'lp', 28, 0.5)];
  },
  /** Rain on ground and leaves: a dense hiss with nearer drops standing out. Two decorrelated channels. */
  rain: () => {
    const n = Math.round(4.7 * SR);
    return [81, 82].map((seed) => {
      const r = makeRng(seed), x = mul(noise(n, r, 700, 9000), filt(wander(n, 0.8, r), 'lp', 3));
      for (let i = 0; i < n; i++) x[i] *= 0.35;
      return level(mix([noise(n, r, 900, 8500), 0.7], [x, 1], [grains(n, r, 260, 0.004, 1200, 9000, 0.0004), 1.5]), 0.1);
    });
  },
  /** Drops drumming on the roof skin, heard from the seat. */
  roof: () => {
    const n = Math.round(4.1 * SR);
    return [83, 84].map((seed) => {
      const r = makeRng(seed), e = new Float32Array(n), x = new Float32Array(n);
      scatter(n, 95, r, (p) => hump(e, p, 5 + r() * 9, 0.1 + r() * r() * 1.3));
      for (const [f, t, g] of [[165, 0.022, 0.8], [290, 0.016, 0.7], [520, 0.01, 0.5], [980, 0.006, 0.3]]) ring(e, x, f, t, g);
      return level(add(x, grains(n, r, 120, 0.003, 900, 5000, 0.0004), 0.25), 0.1);
    });
  },
  cicada: () => {
    const r = makeRng(80), n = Math.round(5.2 * SR), x = new Float32Array(n);
    for (const f of [4300, 4900, 5650]) {
      const c = filt(white(n, r), 'bp', f, 16), g = wander(n, 0.7, r), k = Math.round((95 + r() * 40) * (n / SR));
      for (let i = 0; i < n; i++) x[i] += c[i] * g[i] * g[i] * (0.3 + 0.7 * Math.pow(0.5 + 0.5 * Math.sin((2 * Math.PI * k * i) / n), 2));
    }
    return [level(x, 0.06)];
  }
};

// ------------------------------------------------------------------------------------------ one-shots

type ModeList = Array<[number, number, number]>;
/** Struck object: a contact pulse of `width` ms through modes [Hz, decay s, gain], plus a noise burst. */
function struck(sec: number, r: Rng, width: number, modes: ModeList, nz: [number, number, number, number], hits: Array<[number, number]> = [[0, 1]]): Float32Array {
  const n = Math.round(sec * SR), e = new Float32Array(n), ne = new Float32Array(n), x = new Float32Array(n);
  for (const [t, a] of hits) { const p = (0.002 + t) * SR; hump(e, p, width * 0.001 * SR, a); env(ne, p, 0.0005, nz[2], a); }
  for (const [f, t, g] of modes) ring(e, x, f * (0.96 + r() * 0.08), t, g / Math.max(1, width * 6));
  return add(x, level(mul(noise(n, r, nz[0], nz[1]), ne), 0.12, 2), nz[3]);
}

const v3 = (f: (r: Rng, k: number) => Float32Array, seed: number) => (): Float32Array[] => [0, 1, 2].map((k) => f(makeRng(seed * 31 + k), k));

/** A voice: a buzzing throat at the pitch of `keys` (s, Hz), shaped by the mouth `form` (Hz, gain) and hoarse by `rough`; `loud` = (s, 0..1) */
function throat(sec: number, r: Rng, keys: number[][], form: number[][], rough: number, loud: number[][], soft = 1): Float32Array {
  const n = Math.round(sec * SR), x = new Float32Array(n), at = (k: number[][], t: number): number => { let i = 0; while (i < k.length - 1 && k[i + 1][0] < t) i++; const a = k[i], b = k[Math.min(k.length - 1, i + 1)], u = b[0] > a[0] ? Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0]))) : 0; return a[1] + (b[1] - a[1]) * u; };
  const w = wander(n, 34, r), out = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    ph += (at(keys, t) * (1 + (w[i] - 0.5) * 0.24 * rough)) / SR;
    const u = ph % 1, e = t < loud[0][0] ? (loud[0][1] * t) / loud[0][0] : at(loud, t);
    x[i] = ((1 - soft) * Math.sin(2 * Math.PI * u) + soft * (Math.exp(-u * 5) * 2 - 0.4) + (r() * 2 - 1) * 0.35 * rough) * e * (1 - 0.35 * rough * w[i]);
  }
  for (const [hz, g] of form) add(out, filt(Float32Array.from(x), 'bp', hz, 3.2), g);
  return shot(out, 1, 0.02);
}
/** The far side of the valley answers */
function echo(x: Float32Array, sec: number, g: number): void { const d = Math.round(sec * SR); for (let i = d; i < x.length; i++) x[i] += x[i - d] * g; }

/** name -> variations */
export const SHOTS: Record<string, () => Float32Array[]> = {
  stone: v3((r, k) => shot(struck(0.16, r, 0.22, [[1500 + k * 420, 0.013, 1], [2700 + k * 510, 0.009, 0.7], [4300 + k * 300, 0.006, 0.5], [620, 0.012, 0.35]], [1500, 9000, 0.003, 0.3])), 1),
  twig: v3((r) => shot(struck(0.12, r, 0.12, [[1250, 0.004, 0.9], [2300, 0.003, 1], [3900, 0.002, 0.6]], [1200, 9000, 0.0035, 1.2], [[0, 1], [0.004 + r() * 0.012, 0.7], [0.018 + r() * 0.03, 0.4]])), 2),
  slap: v3((r) => { const x = struck(0.3, r, 5, [[120, 0.02, 1.2], [235, 0.014, 0.7]], [200, 2600, 0.028, 1.6]); chirp(x, 0.02 * SR, 260, 560, 0.09, 0.09); return shot(x); }, 3),
  suck: v3((r, k) => { const n = Math.round(0.42 * SR), e = new Float32Array(n), x = new Float32Array(n); hump(e, n * 0.45, n * 0.8, 1); add(x, mul(noise(n, r, 120, 800), e), 0.5); chirp(x, n * 0.15, 95 + k * 22, 210 + k * 40, 0.3, 0.6, 0.06); chirp(x, n * 0.72, 180, 640, 0.07, 0.7); return shot(x); }, 4),
  splash: v3((r) => { const n = Math.round(0.75 * SR), e = new Float32Array(n), x = new Float32Array(n); env(e, 60, 0.02, 0.13, 1); add(x, mul(noise(n, r, 350, 7000), e)); const b = bubbles(n, r, 55, 420, 1900, 0.03); env(e, 0.1 * SR, 0.05, 0.12, 0.6); add(x, mul(b, e), 0.5); return shot(x, 0.9, 0.1); }, 5),
  /** Suspension moving hard: bush and damper knock, mostly low. */
  thump: v3((r, k) => shot(struck(0.32, r, 9, [[58 + k * 5, 0.045, 2.4], [104 + k * 7, 0.03, 1.5], [205, 0.018, 0.7], [390, 0.01, 0.35]], [90, 900, 0.018, 0.55])), 6),
  /** Bump stop / rim contact: the same with metal in it. */
  bang: v3((r, k) => shot(struck(0.45, r, 3.5, [[72, 0.055, 2.2], [138 + k * 11, 0.035, 1.6], [290, 0.028, 1], [560 + k * 60, 0.018, 0.7], [1180, 0.012, 0.4], [2050, 0.008, 0.2]], [150, 4000, 0.02, 0.8], [[0, 1], [0.034, 0.3]])), 7),
  creak: v3((r, k) => { const n = Math.round(0.5 * SR), x = new Float32Array(n); let p = 0.02 * SR; const e = new Float32Array(n); for (let i = 0; p < n * 0.75; i++) { hit(e, p, 0.4 + 0.6 * Math.sin((Math.PI * p) / (n * 0.75))); p += SR / (62 + k * 17 + 40 * Math.sin((p / n) * 5) + r() * 14); } for (const [f, t, g] of [[430, 0.007, 1], [790, 0.005, 0.8], [1380, 0.003, 0.5]]) ring(e, x, f * (1 + k * 0.09), t, g); return shot(x, 0.8, 0.08); }, 8),
  shift: v3((r) => shot(struck(0.24, r, 6, [[76, 0.03, 1.8], [148, 0.02, 1.2], [330, 0.012, 0.5], [860, 0.006, 0.16]], [120, 1400, 0.012, 0.45], [[0, 1], [0.026 + r() * 0.008, 0.45]])), 9),
  /** Range change: selector fork, dog teeth finding their slots, then the case taking up. */
  range: () => { const r = makeRng(301), x = struck(0.75, r, 1.6, [[210, 0.03, 1.3], [470, 0.024, 1.1], [980, 0.016, 0.8], [1720, 0.012, 0.5], [2650, 0.007, 0.25]], [300, 5000, 0.009, 0.7], [[0, 0.45], [0.085, 0.3], [0.112, 0.34], [0.137, 0.4], [0.165, 0.5], [0.23, 1.25]]); const lo = struck(0.75, r, 9, [[68, 0.05, 2.4], [122, 0.035, 1.4]], [80, 500, 0.02, 0.3], [[0.232, 1]]); return [shot(add(x, lo, 0.9))]; },
  /** Electromagnetic diff lock: solenoid tick, then the collar clacks home. */
  lock: () => { const r = makeRng(302); return [shot(struck(0.4, r, 0.7, [[820, 0.012, 0.8], [1640, 0.014, 1], [2570, 0.01, 0.7], [3900, 0.006, 0.4], [260, 0.02, 0.8]], [800, 8000, 0.005, 0.5], [[0, 0.3], [0.062, 1], [0.081, 0.25]]))]; },
  unlock: () => { const r = makeRng(303); return [shot(struck(0.3, r, 1.1, [[640, 0.01, 0.9], [1220, 0.009, 0.8], [2050, 0.006, 0.4], [190, 0.018, 0.9]], [500, 5000, 0.006, 0.5], [[0, 0.6], [0.028, 0.35]]), 0.7)]; },
  /** Dashboard switch. */
  tap: () => { const r = makeRng(304); return [shot(struck(0.07, r, 0.25, [[1900, 0.0028, 1], [3300, 0.002, 0.7], [740, 0.004, 0.5]], [1500, 9000, 0.0015, 0.5], [[0, 0.6], [0.013, 1]]), 0.7, 0.01)]; },
  tree: v3((r, k) => shot(struck(0.6, r, 7, [[64, 0.06, 2.4], [118 + k * 8, 0.04, 1.8], [235, 0.024, 1.2], [480, 0.012, 0.8], [900, 0.006, 0.4]], [150, 3500, 0.03, 0.9], [[0, 1], [0.05 + r() * 0.03, 0.25], [0.11 + r() * 0.05, 0.12]])), 10),
  rail: v3((r, k) => shot(struck(1.1, r, 1.6, [[185, 0.09, 1.2], [412 + k * 20, 0.16, 1.1], [733, 0.2, 0.9], [1167 + k * 33, 0.17, 0.75], [1790, 0.12, 0.55], [2630, 0.08, 0.4], [3820, 0.05, 0.25], [82, 0.04, 1.8]], [300, 7000, 0.02, 0.9], [[0, 1], [0.041, 0.35], [0.093, 0.2]]), 0.9, 0.15), 11),
  wall: v3((r) => shot(struck(0.55, r, 4, [[55, 0.06, 2.6], [97, 0.04, 1.8], [310, 0.02, 0.8], [690, 0.013, 0.6], [1450, 0.01, 0.4]], [120, 6000, 0.04, 1.4], [[0, 1], [0.06, 0.25], [0.13 + r() * 0.05, 0.15]])), 12),
  /** Broken plastic and trim after a hard hit. */
  debris: v3((r) => { const n = Math.round(0.9 * SR), x = add(stones(n, r, 60, 700, 5200, 0.006), crunch(n, r, 18, 900, 7000), 0.4); for (let i = 0; i < n; i++) x[i] *= Math.exp((-4.5 * i) / n); return shot(x, 0.8, 0.1); }, 13),
  hook: () => { const r = makeRng(305); return [shot(struck(0.55, r, 0.5, [[1130, 0.06, 0.8], [1890, 0.075, 1], [2870, 0.05, 0.7], [4210, 0.03, 0.4], [330, 0.02, 0.7]], [900, 9000, 0.004, 0.4], [[0, 0.8], [0.055, 0.4], [0.093, 0.9]]), 0.9, 0.1)]; },
  unhook: () => { const r = makeRng(306); return [shot(struck(0.5, r, 0.8, [[790, 0.04, 0.9], [1370, 0.05, 0.9], [2210, 0.035, 0.5], [240, 0.025, 0.9]], [500, 6000, 0.006, 0.4], [[0, 1], [0.12, 0.3], [0.19, 0.18], [0.235, 0.1]]), 0.8, 0.1)]; },
  /** Lift-off: the boost collapses through the closed charge pipe, with a little surge flutter. */
  dump: () => { const r = makeRng(307), n = Math.round(0.6 * SR), x = noise(n, r, 700, 5200), y = filt(white(n, r), 'bp', 480, 1.2); for (let i = 0; i < n; i++) { const t = i / SR, e = Math.min(1, t / 0.025) * Math.exp(-t / 0.12), fl = 0.62 + 0.38 * Math.sin(2 * Math.PI * (31 * t - 14 * t * t)); x[i] = (x[i] * fl + y[i] * 1.4 * (1 - 0.5 * fl)) * e; } return [shot(x, 0.7, 0.1)]; },
  /** Small birds: three phrases. */
  bird: v3((r, k) => { const n = Math.round(1.5 * SR), x = new Float32Array(n); let t = 0.03; const f = [3100, 4300, 2500][k]; while (t < 1.1) { const g = f * (0.9 + r() * 0.25); chirp(x, t * SR, g, g * (r() < 0.5 ? 1.25 : 0.8), 0.05 + r() * 0.07, 0.4 + r() * 0.5, 0.01); t += [0.11, 0.075, 0.2][k] * (0.8 + r() * 0.6); if (r() < 0.12) t += 0.25; } return shot(x, 0.5, 0.2); }, 14),
  /** Wild animals. A stag's hoarse bark, a boar's grunts, a bear, a wolf far away, crows, ducks, an eagle, an owl */
  geyik: v3((r, k) => throat(0.75, r, [[0, 210 + k * 25], [0.12, 330 + k * 20], [0.4, 290], [0.7, 170]], [[620, 1], [1250, 0.7], [2300, 0.25]], 0.55, [[0.02, 1], [0.3, 0.8], [0.72, 0]]), 15),
  homurtu: v3((r, k) => { const n = Math.round(0.8 * SR), x = new Float32Array(n); for (const [at, g] of [[0, 1], [0.24 + k * 0.03, 0.75], [0.47 + r() * 0.06, 0.9]]) { const y = throat(0.2, r, [[0, 95 + k * 9], [0.1, 74], [0.2, 60]], [[330, 1], [760, 0.6], [1500, 0.22]], 1.1, [[0.015, 1], [0.1, 0.7], [0.19, 0]]); const o = Math.round(at * SR); for (let i = 0; i < y.length && i + o < n; i++) x[i + o] += y[i] * g; } return shot(x, 0.8, 0.05); }, 16),
  ayi: v3((r, k) => throat(1.7, r, [[0, 78], [0.25, 118 + k * 8], [0.9, 104], [1.6, 62]], [[290, 1], [640, 0.8], [1350, 0.4], [2600, 0.12]], 1.3, [[0.12, 0.8], [0.4, 1], [1.1, 0.75], [1.65, 0]]), 17),
  kurt: v3((r, k) => { const x = throat(3.6, r, [[0, 260 + k * 20], [0.6, 430 + k * 35], [2.3, 445 + k * 25], [3.5, 300]], [[480, 1], [900, 0.35]], 0.06, [[0.35, 0.8], [0.8, 1], [2.4, 0.7], [3.5, 0]], 0.25); echo(x, 0.31, 0.3); return shot(x, 0.6, 0.3); }, 18),
  karga: v3((r, k) => { const n = Math.round(1.1 * SR), x = new Float32Array(n), m = 2 + (k % 2); for (let j = 0; j < m; j++) { const y = throat(0.27, r, [[0, 520 + k * 30], [0.08, 610], [0.26, 470]], [[1250, 1], [2100, 0.8], [3300, 0.3]], 1, [[0.02, 1], [0.15, 0.8], [0.26, 0]]), o = Math.round(j * (0.34 + r() * 0.04) * SR); for (let i = 0; i < y.length && i + o < n; i++) x[i + o] += y[i]; } return shot(x, 0.6, 0.05); }, 19),
  ordek: v3((r, k) => { const n = Math.round(1.2 * SR), x = new Float32Array(n); for (let j = 0; j < 4; j++) { const y = throat(0.17, r, [[0, 260 + k * 22], [0.05, 310], [0.16, 235]], [[980, 1], [1750, 0.9], [2900, 0.3]], 0.6, [[0.012, 1], [0.1, 0.7], [0.16, 0]]), o = Math.round(j * (0.23 + r() * 0.03) * SR), g = 1 - j * 0.18; for (let i = 0; i < y.length && i + o < n; i++) x[i + o] += y[i] * g; } return shot(x, 0.6, 0.05); }, 20),
  kartal: v3((r, k) => { const n = Math.round(1.6 * SR), x = new Float32Array(n); chirp(x, 0.05 * SR, 2350 + k * 120, 2900, 0.16, 0.5, 0.02); chirp(x, 0.2 * SR, 2950 + k * 90, 1750, 1.2, 1, 0.05); echo(x, 0.23, 0.25); return shot(x, 0.45, 0.2); }, 21),
  baykus: v3((r, k) => { const n = Math.round(2 * SR), x = new Float32Array(n); for (const [at, d] of [[0, 0.45], [0.85, 0.16], [1.1, 0.7]]) { const y = throat(d, r, [[0, 335 + k * 14], [d * 0.4, 360 + k * 14], [d, 325]], [[360, 1]], 0.05, [[d * 0.25, 1], [d * 0.6, 0.8], [d, 0]], 0.1), o = Math.round(at * SR); for (let i = 0; i < y.length && i + o < n; i++) x[i + o] += y[i]; } return shot(x, 0.5, 0.1); }, 22),
  /** A flock taking off: many wings, each beat a puff of air */
  kanat: v3((r, k) => { const n = Math.round(1.5 * SR), e = new Float32Array(n); for (let b = 0; b < 8; b++) { const f = 8 + r() * 5 + k; for (let t = r() * 0.25; t < 1.4; t += (1 / f) * (0.9 + r() * 0.2)) env(e, t * SR, 0.012, 0.018, Math.exp(-t * 1.9) * (0.4 + r() * 0.6)); } return shot(mul(noise(n, r, 420, 3400), e), 0.7, 0.2); }, 23),
  /** Hooves of a running herd on soft ground */
  toynak: v3((r, k) => { const n = Math.round(2 * SR), x = new Float32Array(n), e = new Float32Array(n), d = new Float32Array(n); for (let b = 0; b < 4; b++) { const f = 2.5 + r() * 0.5 + k * 0.1; for (let t = r() * 0.3; t < 1.9; t += 1 / f) for (const [o, g] of [[0, 1], [0.055, 0.7], [0.15, 0.9], [0.2, 0.6]]) { const a = g * Math.exp(-t * 1.1) * (0.6 + r() * 0.4), at = (t + o * (0.9 + r() * 0.2)) * SR; if (at < n - 900) { hump(d, at, 30, a); env(e, at, 0.002, 0.012, a * 0.35); } } } ring(d, x, 68, 0.022, 2.4); ring(d, x, 128 + k * 9, 0.014, 1.3); return shot(add(x, mul(noise(n, r, 160, 1300), e)), 0.75, 0.3); }, 24)
};

/** Twin disc horns: a buzzing diaphragm (rich harmonics) with a pressure ramp and a trumpet resonance. */
export function bakeHorn(truck: Truck): Float32Array {
  const r = makeRng({ ranger: 41, amarok: 43, l200: 47, jimny: 53, hilux: 59, rubicon: 61 }[truck]), n = Math.round(0.62 * SR), x = new Float32Array(n);
  const [a, b] = { ranger: [412, 507], amarok: [338, 426], l200: [445, 550], jimny: [490, 588], hilux: [392, 494], rubicon: [364, 458] }[truck];
  for (const f of [a, b]) {
    let ph = r();
    for (let i = 0; i < n; i++) {
      const t = i / SR, up = 1 - Math.exp(-t / 0.018), off = t > 0.42 ? Math.exp(-(t - 0.42) / 0.028) : 1;
      ph += (f * (0.965 + 0.035 * up) * (off < 1 ? 0.985 + 0.015 * off : 1) * (1 + 0.0035 * gauss(r) )) / SR;
      const u = 2 * Math.PI * ph, s = Math.sin(u + 0.55 * Math.sin(u));
      x[i] += up * off * Math.tanh((1.2 + 2.6 * up * off) * (s + 0.25 * Math.sin(2 * u + 0.4)) + 0.35);
    }
  }
  filt(x, 'hp', 260); filt(x, 'peak', 1900, 1.1, 8); filt(x, 'peak', 2900, 2, 5); filt(x, 'lp', 5200, 0.7);
  // Bounce off the ground and the grille.
  for (let i = n - 1, d = Math.round(0.0052 * SR); i >= d; i--) x[i] += 0.3 * x[i - d];
  return shot(x, 0.8, 0.03);
}


