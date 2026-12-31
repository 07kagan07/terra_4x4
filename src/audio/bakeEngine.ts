import { SR, add, clamp, env, filt, gauss, hit, hump, level, lerp, makeRng, mul, pipe, ring, wander, white } from './dsp';

/**
 * Diesel engine loops, built one combustion event at a time.
 * Channel 0 = tailpipe, channel 1 = engine bay (combustion clatter, valve gear, intake, accessories).
 * Every loop holds a whole number of 720-degree cycles and starts on cylinder 1, so loops of different
 * rpm and load stay phase-locked at run time and can be crossfaded without beating.
 */

export type Truck = 'ranger' | 'amarok' | 'l200' | 'jimny' | 'hilux' | 'rubicon';
export const RPM_POINTS = [740, 1080, 1560, 2250, 3200, 4400];

interface EngineRecipe {
  /** cylinder trims in firing order: strength, and extra exhaust path (crank degrees) */
  trim: number[];
  path: number[];
  /** timing scatter of a cylinder in degrees */
  offset: number[];
  modes: number[];
  modeGain: number[];
  knock: number;
  tick: number;
  fan: number;
  pipeS: number;
  pipeR: number;
  muffler: number;
  bodyHz: number[];
  gearOrder: number;
  /** Valved sports exhaust: how far the pipe stands open with the throttle shut and under load (0 = the silencer above) */
  valve?: [number, number];
}

// 2.2 Duratorq: inline four, iron block, 1-3-4-2, chain drive, viscous fan. Even firing every 180 deg:
// second order dominates, cylinder spread fills in the half orders, and the clatter is loud and hard.
// 2.2 DI-D: the same firing order in an aluminium block with a very low compression ratio (14.4:1): softer knock, a thinner
// and higher ring, a quicker electric fan.
// 3.0 TDI: 90 deg V6 with split pins, fires every 120 deg alternating between banks. The two banks reach the
// turbo through different path lengths, which puts orders 1.5 and 4.5 next to the third: the V6 growl.
// 2.8 D-4D: the biggest four of them. Long stroke and a soft two-stage pilot: a deep, unhurried thud with little clatter on top.
// 2.0 turbo petrol: no knock to speak of and no buzz either, a smooth low hum with the injectors ticking; the turbo damps the exhaust.
// 1.5 K15B: a small petrol four. No diesel knock, only light valve gear and a rather open, buzzing exhaust.
const RECIPES: Record<Truck, EngineRecipe> = {
  jimny: {
    trim: [1, 0.96, 1.02, 0.98], path: [0, 3, 5, 2], offset: [0, 0.3, -0.2, 0.2],
    modes: [760, 1080, 1440, 1830, 2260, 2760, 3350, 4050, 4900, 5900, 7200, 8800],
    modeGain: [0.6, 0.8, 0.8, 0.66, 0.5, 0.38, 0.28, 0.2, 0.13, 0.08, 0.05, 0.02],
    knock: 0.14, tick: 0.42, fan: 0.35, pipeS: 0.0112, pipeR: -0.46, muffler: 900, bodyHz: [112, 190, 330, 540], gearOrder: 15
  },
  hilux: {
    trim: [1, 0.94, 1.04, 0.97], path: [0, 5, 8, 2], offset: [0, 0.4, -0.3, 0.2],
    modes: [470, 670, 900, 1160, 1440, 1770, 2150, 2600, 3180, 3950, 5000, 6600],
    modeGain: [1, 0.95, 0.82, 0.64, 0.47, 0.34, 0.23, 0.15, 0.09, 0.05, 0.03, 0.01],
    knock: 0.58, tick: 0.32, fan: 0.42, pipeS: 0.0146, pipeR: -0.44, muffler: 640, bodyHz: [74, 132, 228, 385], gearOrder: 18
  },
  rubicon: {
    trim: [1, 0.97, 1.02, 0.99], path: [0, 7, 11, 4], offset: [0, 0.2, -0.2, 0.1],
    modes: [620, 880, 1180, 1520, 1900, 2340, 2860, 3460, 4200, 5100, 6300, 7900],
    modeGain: [0.7, 0.8, 0.7, 0.52, 0.38, 0.27, 0.19, 0.12, 0.08, 0.05, 0.03, 0.01],
    knock: 0.17, tick: 0.36, fan: 0.3, pipeS: 0.0140, pipeR: -0.5, muffler: 680, bodyHz: [80, 146, 250, 415], gearOrder: 21
  },
  ranger: {
    trim: [1, 0.92, 1.05, 0.96], path: [0, 6, 2, 9], offset: [0, 0.6, -0.4, 0.3],
    modes: [560, 790, 1080, 1370, 1690, 2060, 2480, 2990, 3620, 4480, 5700, 7400],
    modeGain: [0.9, 1, 0.95, 0.8, 0.62, 0.46, 0.32, 0.21, 0.13, 0.08, 0.04, 0.02],
    knock: 0.8, tick: 0.45, fan: 0.6, pipeS: 0.0128, pipeR: -0.42, muffler: 780, bodyHz: [88, 152, 265, 430], gearOrder: 19
  },
  l200: {
    trim: [1, 0.95, 1.03, 0.97], path: [0, 4, 7, 3], offset: [0, -0.4, 0.3, 0.2],
    modes: [640, 910, 1230, 1580, 1950, 2380, 2900, 3480, 4200, 5150, 6400, 8100],
    modeGain: [0.8, 1, 0.9, 0.72, 0.55, 0.42, 0.3, 0.2, 0.13, 0.08, 0.05, 0.02],
    knock: 0.56, tick: 0.4, fan: 0.4, pipeS: 0.0136, pipeR: -0.4, muffler: 700, bodyHz: [96, 168, 285, 470], gearOrder: 17
  },
  amarok: {
    trim: [1, 0.89, 1.04, 0.87, 0.97, 0.92], path: [0, 15, 3, 19, 2, 13], offset: [0, 0.4, -0.3, 0.2, 0.2, -0.3],
    modes: [390, 560, 770, 1010, 1290, 1640, 2050, 2580, 3240, 4100, 5200, 6800],
    modeGain: [1, 1, 0.9, 0.72, 0.52, 0.36, 0.24, 0.15, 0.09, 0.05, 0.03, 0.01],
    knock: 0.5, tick: 0.28, fan: 0.25, pipeS: 0.0152, pipeR: -0.5, muffler: 620, bodyHz: [62, 118, 196, 345], gearOrder: 23,
    valve: [0.55, 1]
  }
};

export function bakeEngineLoop(truck: Truck, rpm: number, load: 0 | 1): { rpm: number; data: Float32Array[] } {
  const R = RECIPES[truck], cyl = R.trim.length, r = makeRng({ ranger: 101, amarok: 907, l200: 503, jimny: 211, hilux: 307, rubicon: 401 }[truck] + Math.round(rpm) * 7 + load * 13);
  const seconds = clamp(4600 / rpm, 2.4, 5.2);
  const cycles = Math.max(12, Math.round((seconds * rpm) / 120));
  const n = Math.round((cycles * 120 * SR) / rpm);
  const deg = n / cycles / 720; // samples per crank degree
  const ms = SR / 1000;
  const idle = clamp((1150 - rpm) / 400, 0, 1);
  const hi = clamp((rpm - 1000) / 3000, 0, 1);
  // The unloaded layer is a light idle burn at the bottom and fuel cut (motoring, engine brake) further up.
  const burn = load ? 1 : lerp(0.05, 0.42, idle);
  const knockLevel = R.knock * (load ? lerp(1, 0.62, hi) : lerp(0.09, 0.95, idle));

  const blow = new Float32Array(n), flow = new Float32Array(n);
  const kA = new Float32Array(n), kB = new Float32Array(n), kEnv = new Float32Array(n);
  const tick = new Float32Array(n), thump = new Float32Array(n), suck = new Float32Array(n);

  // Cylinder position along the block decides which modes it excites.
  let drift = 0;
  for (let c = 0; c < cycles; c++) {
    drift = drift * 0.7 + gauss(r) * 0.3;
    for (let k = 0; k < cyl; k++) {
      const spread = lerp(0.045, 0.13, idle) * (load ? 0.8 : 1);
      const jit = 1 + gauss(r) * spread + drift * spread * 0.8;
      const p = Math.max(0.15, R.trim[k] * jit);
      const t0 = (c * 720 + (k * 720) / cyl + R.offset[k] + gauss(r) * lerp(1.5, 1.2, idle)) * deg;

      // Combustion: pilot, then main injection a few degrees later. Shorter, harder pressure rise at low speed.
      const near = k / (cyl - 1);
      const width = lerp(0.3, 0.42, hi) * ms * (truck === 'amarok' ? 1.35 : 1);
      const kn = knockLevel * p * (0.72 + r() * 0.56);
      const pilot = t0 - lerp(9, 16, hi) * deg;
      hump(kA, pilot, width * 1.2, kn * 0.4 * (1 - near)); hump(kB, pilot, width * 1.2, kn * 0.4 * near);
      hump(kA, t0, width, kn * (1.15 - near)); hump(kB, t0, width, kn * (0.15 + near));
      env(kEnv, t0, 0.0004, lerp(0.0032, 0.002, hi), kn);
      env(kEnv, pilot, 0.0004, 0.0016, kn * 0.35);
      // Torque reaction on the block and mounts.
      hump(thump, t0 + 22 * deg, 95 * deg, burn * p + 0.18);

      // Exhaust valve opens about 130 degrees after firing: blow-down, then the piston pushes the rest out.
      const te = t0 + (131 + R.path[k]) * deg;
      const press = burn * p * lerp(1, 0.86, hi);
      env(blow, te, 0.0007 + 5 * deg / SR, 0.0011 + 24 * deg / SR, press);
      hump(blow, te + 95 * deg, 190 * deg, (0.08 + press * 0.2) * R.trim[k]);
      if (burn < 0.3) env(blow, te, 0.0009, 0.0011 + 13 * deg / SR, 0.16 * R.trim[k] * jit); // compression leaving past the valve
      env(flow, te, 0.001, 0.0015 + 45 * deg / SR, press * 0.9 + 0.2);
      // Intake stroke starts a full turn after firing.
      hump(suck, t0 + (360 + 85) * deg, 190 * deg, 0.75 + 0.25 * p);
      // Valve seats, injector needles, chain slack.
      const tk = R.tick * Math.pow(rpm / 1800, 0.35);
      hit(tick, t0 + 352 * deg + gauss(r) * 3 * deg, tk * (0.4 + r() * 0.6));
      hit(tick, t0 + 575 * deg + gauss(r) * 3 * deg, tk * (0.35 + r() * 0.6));
      hit(tick, pilot - 2 * deg, tk * (0.7 + r() * 0.3) * (burn > 0.1 ? 1 : 0.15));
      if (r() < 0.3) hit(tick, t0 + r() * 180 * deg, tk * 0.4 * r());
    }
  }

  // Tailpipe
  const exh = blow;
  const turb = mul(white(n, r), flow);
  const hiss = Float32Array.from(turb);
  // Past an open valve the gas skips the silencer: more of its rush, a harder echo in the pipe, and the middle band comes through
  const open = R.valve ? R.valve[load] : 0;
  filt(turb, 'lp', lerp(900, 2600, open), 0.6); filt(turb, 'hp', 120);
  add(exh, turb, lerp(0.55, 0.85, open));
  pipe(exh, R.pipeS, R.pipeR * lerp(1, 1.16, open), lerp(1500, 3400, open));
  pipe(exh, R.pipeS * 0.293, 0.28, 2200);
  filt(exh, 'hp', 48);
  filt(exh, 'ls', 95, 0.7, -2);
  filt(exh, 'peak', R.bodyHz[1] * 1.15, 1.2, 3);
  filt(exh, 'peak', R.bodyHz[3], 1, truck === 'amarok' ? 2.5 : 1.5);
  if (open) {
    filt(exh, 'ls', 210, 0.7, -6 * open * hi);
    filt(exh, 'peak', 520, 0.8, lerp(5, 7, hi) * open);
    filt(exh, 'peak', 980, 0.9, 5 * open);
  }
  filt(exh, 'lp', lerp(R.muffler * lerp(0.75, 1.55, hi) * (load ? 1.05 : 0.85), lerp(1500, 2100, hi), open), 0.6);
  // Gas is not linear when it leaves in a hurry: a little asymmetric saturation gives the bark under load.
  const e0 = 1 / Math.max(1e-6, maxAbs(exh));
  const drive = (load ? 1.25 : 0.8) * lerp(1, 2.1, open);
  for (let i = 0; i < n; i++) { const v = exh[i] * e0 * drive; exh[i] = Math.tanh(v + (0.12 + 0.16 * open) * v * v); }
  filt(exh, 'hp', 28);
  filt(hiss, 'bp', lerp(1300, 2600, hi), 0.45); 
  level(hiss, 1); level(exh, 1, 9);
  add(exh, hiss, (load ? 0.09 : 0.06) * lerp(0.9, 1.5, hi));
  // Reflection off the ground behind the truck.
  pipe(exh, 0.0041, 0.18, 2500);

  // Engine bay
  const bay = new Float32Array(n);
  for (let m = 0; m < R.modes.length; m++) {
    const f = R.modes[m], tau = lerp(0.0036, 0.0013, m / 11) * (truck === 'amarok' ? 0.85 : 1), g = R.modeGain[m];
    ring(kA, bay, f, tau, g * (m & 1 ? 0.9 : 0.55) * 0.2);
    ring(kB, bay, f * 1.043, tau, g * (m & 1 ? 0.55 : 0.9) * 0.2);
  }
  const burst = mul(white(n, r), kEnv);
  filt(burst, 'bp', truck === 'amarok' ? 1150 : 1500, 0.5);
  add(bay, burst, 0.9);
  // Structure-borne echo of every knock through the frame and panels: thickens the tail of the bursts.
  pipe(bay, 0.0083, 0.32, 2600); pipe(bay, 0.0131, -0.24, 1900);
  const tk2 = new Float32Array(n);
  ring(tick, tk2, 3900, 0.0009, 0.3); ring(tick, tk2, 5600, 0.0006, 0.3); ring(tick, tk2, 2700, 0.0013, 0.16);
  add(bay, tk2, 0.3);

  const body = new Float32Array(n);
  add(body, thump); filt(body, 'hp', 32);
  const bodyOut = new Float32Array(n);
  for (let m = 0; m < 4; m++) ring(body, bodyOut, R.bodyHz[m], 0.02 / (1 + m * 0.6), 1);
  level(bodyOut, 1, 9);
  add(bay, bodyOut, load ? 0.12 : lerp(0.05, 0.075, idle));

  const air = mul(white(n, r), suck);
  const low = Float32Array.from(air);
  filt(air, 'bp', lerp(750, 1500, hi), 0.55); filt(low, 'bp', 240, 0.8);
  add(air, low, 1.3); level(air, 1);
  add(bay, air, lerp(0.02, 0.085, hi) * (load ? 1.45 : 0.9));

  // Fan and belts: broadband plus a weak blade tone; timing gears: a faint, slightly wobbling mesh tone.
  const fan = white(n, r);
  filt(fan, 'lp', 1500, 0.5); filt(fan, 'hp', 150);
  const am = wander(n, 9, r), blades = Math.round(cycles * 2 * 9 * 0.93), mesh = cycles * 2 * R.gearOrder;
  level(fan, 1);
  for (let i = 0; i < n; i++) {
    const u = (2 * Math.PI * i) / n;
    fan[i] = fan[i] * (0.75 + 0.5 * am[i]) + 0.5 * Math.sin(blades * u) + 0.22 * (0.4 + am[i]) * Math.sin(mesh * u + 0.8 * Math.sin(cycles * u));
  }
  add(bay, fan, R.fan * lerp(0.02, 0.075, hi * hi) * 1.2);
  filt(bay, 'hp', 45);

  // Loudness is set here, not left to chance, so the run-time mix stays predictable.
  const exhT = load ? lerp(0.15, 0.21, hi) : lerp(0.1, 0.07, clamp(hi * 4, 0, 1)) + hi * 0.045;
  const bayT = load ? lerp(0.075, 0.105, hi) : lerp(0.04, 0.07, idle) + hi * 0.05;
  level(exh, exhT * (1 + 0.30 * open)); level(bay, bayT * (truck === 'amarok' ? 0.8 : 1));
  return { rpm: (cycles * 120 * SR) / n, data: [exh, bay] };
}

function maxAbs(x: Float32Array): number {
  let m = 0;
  for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
  return m;
}

/** Starter motor working against compression, ending as the engine fires. */
export function bakeCrank(truck: Truck): Float32Array {
  const r = makeRng({ ranger: 31, amarok: 37, l200: 34, jimny: 29, hilux: 43, rubicon: 23 }[truck]), n = Math.round(0.95 * SR), cyl = truck === 'amarok' ? 6 : 4;
  const x = new Float32Array(n), k = new Float32Array(n), nz = white(n, r);
  let ph = 0, gear = 0, prev = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR, spin = Math.min(1, t / 0.12) * (t > 0.72 ? Math.max(0, 1 - (t - 0.72) / 0.18) : 1);
    ph += (235 / 60) * (cyl / 2) * spin / SR; // compression strokes
    const comp = 0.5 + 0.5 * Math.cos(2 * Math.PI * ph);
    gear += (520 * { ranger: 1, amarok: 0.86, l200: 1.09, jimny: 1.22, hilux: 0.93, rubicon: 1.12 }[truck] * (1 - 0.2 * comp) * (0.45 + 0.55 * spin)) / SR;
    const s = 2 * Math.PI * gear;
    x[i] = spin * (0.6 + 0.4 * comp) * (0.3 * Math.sin(s) + 0.24 * Math.sin(2 * s + 1) + 0.18 * Math.sin(3.02 * s) + 0.1 * Math.sin(5.1 * s) + 0.75 * nz[i] * (0.4 + 0.6 * Math.max(0, Math.sin(s))));
    const kick = Math.floor(ph);
    if (kick !== prev) { prev = kick; hump(k, i, 0.03 * SR, 1); }
  }
  filt(x, 'bp', 1050, 0.5);
  const low = new Float32Array(n);
  ring(k, low, 78, 0.03, 0.05); ring(k, low, 150, 0.02, 0.03);
  add(x, low, 0.8);
  const click = new Float32Array(n);
  hit(click, 60, 1); ring(click, x, 900, 0.006, 0.5); ring(click, x, 2300, 0.003, 0.4);
  return endFade(x, 0.8, 0.08);
}

function endFade(x: Float32Array, peak: number, fade: number): Float32Array {
  const g = peak / maxAbs(x), n = x.length, f = fade * SR;
  for (let i = 0; i < n; i++) x[i] *= g * Math.min(1, i / 32, (n - 1 - i) / f);
  return x;
}
