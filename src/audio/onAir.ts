/**
 * Makes a clean recording sound like a CB set in a cab: narrow and a little overdriven, on a bed of hiss that comes up
 * in the pauses, with crackle and a signal that comes and goes. The squelch opens before the first word and closes after the last.
 * Works in a live or an offline context. Returns what has to be stopped to cut the line off.
 */
const LEAD = 0.16, TAIL = 0.24;

/** Hiss, crackle and squelch of one call */
function bed(ctx: BaseAudioContext, seconds: number, weak: number): AudioBuffer {
  const R = ctx.sampleRate, n = Math.ceil(seconds * R), b = ctx.createBuffer(1, n, R), d = b.getChannelData(0);
  let swell = 1, to = 1;
  for (let i = 0; i < n; i++) {
    if (i % 2400 === 0) to = 0.7 + Math.random() * 0.6;
    swell += (to - swell) * 0.0006;
    const t = i / R, left = seconds - t, open = t < 0.07 ? 2.6 : left < 0.13 ? 3.2 : 1, edge = Math.min(1, t / 0.004, left / 0.012);
    d[i] = (Math.random() * 2 - 1) * (0.07 + 0.2 * weak) * swell * open * edge;
  }
  // Crackle: single ticks and short rattles
  for (let t = 0.2; t < seconds - 0.2; t += 0.12 + Math.random() * 0.55) {
    const ticks = Math.random() < 0.3 ? 3 + Math.floor(Math.random() * 5) : 1;
    for (let k = 0; k < ticks; k++) {
      const at = Math.floor((t + k * (0.006 + Math.random() * 0.012)) * R), loud = 0.16 + Math.random() * 0.3, long = R * (0.0006 + Math.random() * 0.0016);
      for (let i = 0; i < long * 4 && at + i < n; i++) d[at + i] += (Math.random() * 2 - 1) * loud * Math.exp(-i / long);
    }
  }
  return b;
}

/** Strength of the signal, 50 values a second: a slow swing and now and then a short dip, never a lost word */
function signal(seconds: number, weak: number): Float32Array {
  const c = new Float32Array(Math.max(2, Math.ceil(seconds * 50))), a = Math.random() * 6, b = Math.random() * 6;
  for (let i = 0; i < c.length; i++) c[i] = 0.9 + 0.07 * Math.sin(i * 0.11 + a) + 0.05 * Math.sin(i * 0.43 + b);
  for (let i = 40 + Math.random() * 60; i < c.length - 3; i += 70 + Math.random() * 110) { const k = Math.floor(i); c[k] *= 0.6; c[k + 1] *= 0.5; c[k + 2] *= 0.75; }
  // Far away whole syllables go under
  if (weak > 0.15) for (let i = 14; i < c.length; i += 16 + Math.random() * 34 * (1.3 - weak)) { const n = 5 + Math.random() * 22 * weak; for (let k = 0; k < n && i + k < c.length; k++) c[Math.floor(i + k)] *= 1 - weak * 0.95; }
  for (let i = 0; i < c.length; i++) c[i] *= 1 - 0.72 * weak;
  return c;
}

/** `quality` 1 = a good signal, 0 = hardly a word comes through */
export function onAir(ctx: BaseAudioContext, voice: AudioBuffer, to: AudioNode, ended?: () => void, quality = 1): () => void {
  const filter = (type: BiquadFilterType, hz: number, q: number, db = 0): BiquadFilterNode => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = hz; f.Q.value = q; f.gain.value = db; return f; };
  const gain = (v: number): GainNode => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const run = (...n: AudioNode[]): void => { for (let i = 1; i < n.length; i++) n[i - 1].connect(n[i]); };
  const now = ctx.currentTime + 0.02, all = voice.duration + LEAD + TAIL;
  const src = ctx.createBufferSource(), air = ctx.createBufferSource(), drive = ctx.createWaveShaper(), fade = gain(1), set = ctx.createDynamicsCompressor(), out = gain(0.62);
  src.buffer = voice;
  const weak = Math.min(1, Math.max(0, 1 - quality));
  air.buffer = bed(ctx, all, weak);
  drive.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 3.2) / Math.tanh(3.2));
  drive.oversample = '2x';
  fade.gain.setValueCurveAtTime(signal(all, weak), now, all);
  set.threshold.value = -26; set.knee.value = 10; set.ratio.value = 5; set.attack.value = 0.004; set.release.value = 0.16;
  run(src, filter('highpass', 340, 0.7), filter('highpass', 300, 0.6), drive, filter('peaking', 1600, 0.9, 4), filter('lowpass', 3100, 0.6), filter('lowpass', 3300, 0.9), fade, set);
  run(air, filter('highpass', 420, 0.6), filter('lowpass', 4200, 0.6), set, out, to);
  air.onended = () => { out.disconnect(); ended?.(); };
  air.start(now);
  src.start(now + LEAD);
  return () => { for (const s of [src, air]) try { s.stop(); } catch { /* has not begun */ } };
}
