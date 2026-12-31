import type { VehiclePhysics, WheelState } from '../physics/vehiclePhysics';
import type { Obstacle } from '../physics/tireContactTypes';
import { sampleEngineTorque } from '../vehicles/specs';
import { GROUND } from '../world/groundWetness';
import { RPM_POINTS, type Truck } from './bakeEngine';
import type { Surface } from './bakeWorld';
import { SoundBank } from './soundBank';

/**
 * Vehicle sound from native WebAudio nodes playing loops that are baked at start-up (see bakeEngine.ts, bakeWorld.ts).
 * No AudioWorklet: LAN players join over plain http, where it does not exist, and native nodes cost less anyway.
 *
 *   engine loops (6 rpm x 2 loads, phase-locked) -> tailpipe / engine bay stems -+
 *   4 wheels x (slow, fast, slip) loops -> filter -> pan ------------------------+-> muffle -> sum -> compressor -> soft clip -> fade
 *   chassis, turbo, gears, winch, wind, ambience, one-shots ---------------------+
 */

export type ClunkKind = 'shift' | 'range' | 'lock' | 'unlock' | 'tap' | 'thump';

/** Only what is read, so the audio does not depend on three.js. */
interface CameraLike { matrixWorld: { elements: ArrayLike<number> } }

const NL = RPM_POINTS.length;
const MASTER = 0.86;
const IDLE_START_S = 0.68;

/** rolling level, slip level, slip speed (m/s) where scrubbing starts, slip speed for full level */
const TYRE: Record<Surface, readonly [number, number, number, number]> = {
  asphalt: [0.5, 1.05, 1.1, 6], packed_dirt: [0.72, 0.95, 0.35, 7], gravel: [1.0, 1.25, 0.25, 7], grass: [0.6, 0.85, 0.4, 7],
  forest_soil: [0.7, 0.9, 0.35, 7], mud: [0.95, 1.3, 0.2, 6], soupy_bog: [1.0, 1.35, 0.15, 5], sand: [0.6, 1.0, 0.3, 7],
  snow: [0.8, 0.9, 0.35, 7], rock: [0.75, 1.0, 0.35, 4], water_bed: [1.05, 1.25, 0.3, 6]
};

/** Ground on which a muddy tyre is heard (in soft ground its own sound covers it). */
const FIRM: Partial<Record<Surface, boolean>> = { asphalt: true, rock: true, packed_dirt: true, gravel: true };

const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
const ramp = (x: number, a: number, b: number): number => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** AudioParam with a smoothed target; repeats that would not be audible are dropped. */
class Knob {
  private last = NaN;
  constructor(readonly param: AudioParam, init: number, private readonly eps = 0.012, private readonly floor = 0.0004) { param.value = init; this.last = init; }
  to(v: number, now: number, tau: number): void {
    if (Math.abs(v - this.last) <= this.eps * Math.abs(this.last) + this.floor) return;
    this.last = v;
    this.param.setTargetAtTime(v, now, tau);
  }
}

interface Loop { src: AudioBufferSourceNode; gain: Knob; rate: Knob; node: GainNode }

interface ShotVoice { lp: BiquadFilterNode; gain: GainNode; pan: StereoPannerNode; dest: AudioNode | null; end: number }

/** The three loops of one surface on one wheel. */
interface Ground { surface: Surface; slow: Loop; fast: Loop; slip: Loop; used: number }

interface EngineRig {
  truck: Truck;
  /** playback rate of each loop, and the rpm at which it is 1 */
  rates: AudioParam[];
  base: number[];
  rpmSet: number;
  gains: Knob[];
  sum: GainNode;
  sumKnob: Knob;
  misfire: Knob;
  limiter: Knob;
  sources: AudioScheduledSourceNode[];
  out: ChannelSplitterNode;
}

interface WheelVoice {
  on: Ground | null;
  /** surfaces this wheel touched lately, kept running silently: patchy ground flips between two */
  recent: Ground[];
  out: GainNode;
  outKnob: Knob;
  lp: Knob;
  pan: Knob;
  next: Surface | null;
  nextFor: number;
  prevRatio: number;
  prevGrounded: boolean;
  airTime: number;
  thumpWait: number;
  water: boolean;
  detune: number;
  wait: number;
}

export class OffroadSoundEngine {
  enabled = true;
  /** Player's own balance, 0..1.5: the engine alone, and everything. */
  engineLevel = 1;
  masterLevel = 1;
  private ease = 1;
  private heldRpm = 750;
  private heldLoad = 0;
  private started = false;
  private ctx: AudioContext | null = null;
  private readonly bank = new SoundBank();

  // Scene, set by setScene()
  private garage = false;
  /** 0..1, water of the car wash around the truck */
  washing = 0;
  private view = 'chase';
  private map = 'proving_ground';
  private throttle = -1;
  private camera: CameraLike | null = null;

  // Mix nodes
  private ext!: GainNode;      // everything outside the cab
  private sum!: GainNode;
  private fade!: GainNode;
  private exhIn!: GainNode;
  private bayIn!: GainNode;
  private k!: {
    ext: Knob; muffle: Knob; world: Knob; slowLp: Knob; exh: Knob; exhLp: Knob; exhPan: Knob; bay: Knob; bayLp: Knob; bayPan: Knob;
    cabin: Knob; power: Knob; enginePower: Knob; body: Knob;
  };
  private volume!: GainNode;
  private tyreBus!: GainNode;
  private worldBus!: GainNode; // tyres, chassis, wind: silent in the garage
  private engineBus!: GainNode;
  private loops: Record<string, Loop | null> = {};
  private turboWhistle: Knob | null = null;
  private turboRush: Knob | null = null;
  private rig: EngineRig | null = null;
  private wheels: WheelVoice[] = [];
  private voices: ShotVoice[] = [];
  private suspendTimer = 0;

  // Per-frame state
  private lastT = 0;
  private frame = 0;
  private airDt = 0;
  private truck: Truck = 'ranger';
  private rpm = 750;
  private load = 0;
  private spool = 0;
  private breathe = 0;
  private breatheTo = 0;
  private engineOn = false;
  private startAge = 0;
  private stallFor = 0;
  private flood = 0;
  private gear = 1;
  private shiftAge = 9;
  private mode = '';
  private rearLock = false;
  private frontLock = false;
  private hdc = false;
  private settle = 0.3;
  private rough = 0;
  private belly = 0;
  private prevVy = 0;
  private loadPeak = 0;
  private grit = 0;
  private spin = 0; // fastest tyre slip last frame, m/s
  private duck = 0; // rest of the mix steps back after a crash
  private birdIn = 5;
  private creakIn = 3;

  constructor() {
    // The garage gives a few seconds: engines first, so whichever truck is picked can start at once.
    this.bank.request('ranger');
    this.bank.request('world');
    this.bank.request('amarok');
    this.bank.request('l200');
    this.bank.request('jimny'); // the other two are made when somebody picks them
    document.addEventListener('visibilitychange', () => this.applyRunState());
  }

  // ------------------------------------------------------------------------------------- life cycle

  unlock(): void {
    if (this.started) {
      if (this.ctx && this.ctx.state !== 'running' && this.enabled && !document.hidden) this.applyRunState();
      return;
    }
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AC({ latencyHint: 'balanced' });
      this.ctx = ctx;
      this.buildMix(ctx);
      this.started = true;
      this.applyRunState();
    } catch {
      // No audio on this device: the game stays playable and silent.
    }
  }

  private rotor: { gain: GainNode; lp: BiquadFilterNode } | null = null;
  /** Soft beat of a helicopter `metres` away; Infinity = none */
  setRotor(metres: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.sum || (!this.rotor && metres > 900)) return;
    if (!this.rotor) {
      // Four seconds of dull noise, swelling with every blade; quiet highs, so that a long flight does not tire
      const n = ctx.sampleRate * 4, buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0), beat = 13;
      let a = 0, b = 0;
      for (let i = 0; i < n; i++) {
        const t = i / ctx.sampleRate, ph = (t * beat) % 1, edge = Math.min(1, i / 2000, (n - i) / 2000);
        a += ((Math.random() * 2 - 1) - a) * 0.09;
        b += (a - b) * 0.09;
        d[i] = (b * 2.4 * (0.35 + 0.65 * Math.exp(-ph * 5)) + 0.3 * Math.exp(-ph * 7) * Math.sin(ph * 26) + 0.02 * Math.sin(t * 2 * Math.PI * 210)) * (0.4 + 0.6 * edge);
      }
      const src = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), gain = ctx.createGain();
      src.buffer = buf; src.loop = true; lp.type = 'lowpass'; lp.frequency.value = 700; gain.gain.value = 0;
      src.connect(lp); lp.connect(gain); gain.connect(this.sum);
      src.start();
      this.rotor = { gain, lp };
    }
    const near = metres > 900 ? 0 : 1 / (1 + (metres / 70) ** 1.6);
    this.rotor.gain.gain.setTargetAtTime(0.42 * near, ctx.currentTime, 0.2);
    this.rotor.lp.frequency.setTargetAtTime(250 + 700 * near, ctx.currentTime, 0.2);
  }

  setLevels(master: number, engine: number): void {
    this.masterLevel = clamp(master, 0, 1.5);
    this.engineLevel = clamp(engine, 0, 1.5);
    if (this.ctx && this.volume) this.volume.gain.setTargetAtTime(this.masterLevel, this.ctx.currentTime, 0.05);
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.applyRunState();
  }

  /** Fades out and suspends when muted or hidden, resumes and fades in otherwise. */
  private applyRunState(): void {
    const ctx = this.ctx;
    if (!ctx || !this.started) return;
    window.clearTimeout(this.suspendTimer);
    const g = this.fade.gain;
    if (this.enabled && !document.hidden) {
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
      g.setTargetAtTime(MASTER, ctx.currentTime, 0.06);
    } else {
      g.setTargetAtTime(0, ctx.currentTime, 0.03);
      this.suspendTimer = window.setTimeout(() => { ctx.suspend().catch(() => {}); }, 220);
    }
  }

  private get live(): boolean {
    return this.started && this.enabled && this.ctx !== null && this.ctx.state === 'running';
  }

  private buildMix(ctx: AudioContext): void {
    const gain = (v: number): GainNode => { const g = ctx.createGain(); g.gain.value = v; return g; };
    const filter = (type: BiquadFilterType, hz: number, q = 0.7): BiquadFilterNode => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = hz; f.Q.value = q; return f; };

    this.fade = gain(0);
    this.fade.connect(ctx.destination);
    // Soft clip: linear to 0.62, then rounds to a ceiling of 0.96. Input is halved so the table covers +-2.
    const shaper = ctx.createWaveShaper(), curve = new Float32Array(4097);
    for (let i = 0; i < curve.length; i++) {
      const x = ((i / 2048) - 1) * 2, a = Math.abs(x);
      curve[i] = Math.sign(x) * (a < 0.62 ? a : 0.62 + 0.29 * Math.tanh((a - 0.62) / 0.29));
    }
    shaper.curve = curve;
    shaper.connect(this.fade);
    const half = gain(0.5);
    half.connect(shaper);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -13; comp.knee.value = 14; comp.ratio.value = 3; comp.attack.value = 0.008; comp.release.value = 0.22;
    comp.connect(half);
    const slow = filter('lowpass', 20000, 0.5);
    slow.connect(comp);
    this.sum = gain(0.85);
    this.volume = gain(this.masterLevel);
    this.sum.connect(this.volume);
    this.volume.connect(slow);

    // Everything outside passes one gentle shelf: long drives tire the ear through the 2-6 kHz range first.
    const warm = filter('highshelf', 2100);
    warm.gain.value = -5;
    warm.connect(this.sum);
    const muffle = filter('lowpass', 19000, 0.6);
    muffle.connect(warm);
    this.ext = gain(1);
    this.ext.connect(muffle);
    this.worldBus = gain(0);
    this.worldBus.connect(this.ext);
    // Rolling noise never stops, so it sits below the engine and without its top.
    this.tyreBus = gain(0.6);
    const dull = filter('highshelf', 1700);
    dull.gain.value = -7;
    this.tyreBus.connect(dull); dull.connect(this.worldBus);

    // Engine stems
    this.engineBus = gain(0);
    const exhLp = filter('lowpass', 9000, 0.6), exh = gain(1), exhPan = ctx.createStereoPanner();
    const bayLp = filter('lowpass', 9000, 0.6), bay = gain(0.6), bayPan = ctx.createStereoPanner();
    this.exhIn = gain(1); this.bayIn = gain(1);
    this.exhIn.connect(exhLp); exhLp.connect(exh); exh.connect(exhPan); exhPan.connect(this.engineBus);
    this.bayIn.connect(bayLp); bayLp.connect(bay); bay.connect(bayPan); bayPan.connect(this.engineBus);
    // Through the mounts and firewall into the cab: boom around 60-300 Hz, bypassing the glass.
    const cabLp = filter('lowpass', 260, 1.1), cabPeak = filter('peaking', 118, 1.3), cabin = gain(0), power = gain(0);
    cabPeak.gain.value = 5;
    this.exhIn.connect(cabLp); this.bayIn.connect(cabLp);
    cabLp.connect(cabPeak); cabPeak.connect(cabin); cabin.connect(power); power.connect(this.sum);
    const body = filter('peaking', 90, 1.1);
    body.gain.value = 0;
    this.engineBus.connect(body); body.connect(this.ext);

    this.k = {
      ext: new Knob(this.ext.gain, 1), muffle: new Knob(muffle.frequency, 19000), world: new Knob(this.worldBus.gain, 0),
      slowLp: new Knob(slow.frequency, 20000),
      exh: new Knob(exh.gain, 1), exhLp: new Knob(exhLp.frequency, 9000), exhPan: new Knob(exhPan.pan, 0, 0, 0.012),
      bay: new Knob(bay.gain, 0.6), bayLp: new Knob(bayLp.frequency, 9000), bayPan: new Knob(bayPan.pan, 0, 0, 0.012),
      cabin: new Knob(cabin.gain, 0), power: new Knob(power.gain, 0), enginePower: new Knob(this.engineBus.gain, 0), body: new Knob(body.gain, 0)
    };

    for (let i = 0; i < 14; i++) {
      const lp = filter('lowpass', 19000), g = gain(0), pan = ctx.createStereoPanner();
      lp.connect(g); g.connect(pan);
      this.voices.push({ lp, gain: g, pan, dest: null, end: -1 });
    }
    for (let i = 0; i < 4; i++) {
      const out = gain(1), lp = filter('lowpass', 9000, 0.5), pan = ctx.createStereoPanner();
      out.connect(lp); lp.connect(pan); pan.connect(this.tyreBus);
      this.wheels.push({
        on: null, recent: [], out, outKnob: new Knob(out.gain, 1), lp: new Knob(lp.frequency, 9000),
        pan: new Knob(pan.pan, 0, 0, 0.012), next: null, nextFor: 0, prevRatio: 0.4, prevGrounded: true, airTime: 0, thumpWait: 0, water: false,
        detune: [1, 1.031, 0.973, 1.013][i], wait: 0
      });
    }
  }

  /** Starts a looping sound with gain 0; the random offset keeps copies of one loop apart. */
  private loop(name: string, dest: AudioNode, offset = -1): Loop | null {
    const ctx = this.ctx!, buffer = this.bank.get(ctx, name);
    if (!buffer) return null;
    const src = ctx.createBufferSource(), node = ctx.createGain();
    src.buffer = buffer; src.loop = true;
    const l: Loop = { src, node, gain: new Knob(node.gain, 0), rate: new Knob(src.playbackRate, 1, 0.006) };
    src.connect(node); node.connect(dest);
    src.start(ctx.currentTime, (offset < 0 ? Math.random() : offset) * buffer.duration);
    return l;
  }

  private stopLoop(l: Loop | null, now: number, tau: number): void {
    if (!l) return;
    l.gain.to(0, now, tau);
    l.src.onended = () => { l.src.disconnect(); l.node.disconnect(); };
    l.src.stop(now + tau * 9);
  }

  /** One persistent loop per name, created as soon as it is baked. */
  private bed(name: string, dest: AudioNode): Loop | null {
    return this.loops[name] ?? (this.loops[name] = this.loop(name, dest));
  }

  /** Plays a one-shot on a pooled channel; only the source node is new. `must` takes over the oldest channel if all are busy. */
  private shot(name: string, gain: number, rate = 1, pan = 0, dest: AudioNode = this.ext, delay = 0, lpHz = 19000, must = false): void {
    if (!this.live || gain < 0.004) return;
    const ctx = this.ctx!, now = ctx.currentTime, buffer = this.bank.get(ctx, name);
    if (!buffer) return;
    let v = this.voices[0];
    for (let i = 1; i < this.voices.length && v.end > now; i++) if (this.voices[i].end < v.end) v = this.voices[i];
    if (v.end > now && !must) return;
    if (v.dest !== dest) { v.pan.disconnect(); v.pan.connect(dest); v.dest = dest; }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    if (rate !== 1) src.playbackRate.value = rate;
    v.gain.gain.value = gain; v.pan.pan.value = clamp(pan, -1, 1); v.lp.frequency.value = lpHz;
    src.connect(v.lp);
    src.start(delay > 0 ? now + delay : 0);
    v.end = now + delay + buffer.duration / rate + 0.03;
  }

  /** One of the three baked variations with a little pitch scatter. */
  private vary(name: string, gain: number, pan = 0, dest: AudioNode = this.worldBus, rate = 1, delay = 0, must = false): void {
    this.shot(name + ((Math.random() * 3) | 0), gain, rate * (0.92 + Math.random() * 0.16), pan, dest, delay, 19000, must);
  }

  // ----------------------------------------------------------------------------------------- engine

  private buildRig(truck: Truck): void {
    const ctx = this.ctx!, now = ctx.currentTime, t0 = now + 0.03;
    const old = this.rig;
    if (old) {
      this.rig = null;
      old.sumKnob.to(0, now, 0.03);
      old.sources[0].onended = () => { old.sum.disconnect(); old.out.disconnect(); };
      for (const s of old.sources) s.stop(now + 0.3);
    }
    const sum = ctx.createGain(), out = ctx.createChannelSplitter(2);
    const sources: AudioScheduledSourceNode[] = [], gains: Knob[] = [], rates: AudioParam[] = [], base: number[] = [];
    // All loops start together and always get the same relative rate change, so they stay in step through the cycle.
    for (let i = 0; i < NL; i++) {
      for (let l = 0; l < 2; l++) {
        const name = `${truck}:${i}:${l}`, src = ctx.createBufferSource(), g = ctx.createGain(), at = this.bank.rpmOf(name);
        src.buffer = this.bank.get(ctx, name); src.loop = true;
        src.playbackRate.value = 750 / at;
        rates.push(src.playbackRate); base.push(at);
        src.connect(g); g.connect(sum);
        gains.push(new Knob(g.gain, 0));
        src.start(t0);
        sources.push(src);
      }
    }
    const mis = ctx.createBufferSource(), misG = ctx.createGain();
    mis.buffer = this.bank.get(ctx, 'misfire'); mis.loop = true;
    mis.connect(misG); misG.connect(sum.gain); mis.start(t0);
    const lim = ctx.createOscillator(), limLp = ctx.createBiquadFilter(), limG = ctx.createGain();
    lim.type = 'square'; lim.frequency.value = 13; limLp.type = 'lowpass'; limLp.frequency.value = 55;
    lim.connect(limLp); limLp.connect(limG); limG.connect(sum.gain); lim.start(t0);
    sources.push(mis, lim);
    sum.connect(out); out.connect(this.exhIn, 0); out.connect(this.bayIn, 1);
    this.rig = {
      truck, rates, base, rpmSet: 750, gains, sum, sumKnob: new Knob(sum.gain, 1),
      misfire: new Knob(misG.gain, 0), limiter: new Knob(limG.gain, 0), sources, out
    };
  }

  private startEngine(): void {
    this.engineOn = true;
    this.startAge = 0;
    this.stallFor = 0;
    this.shot(`${this.truck}:crank`, 0.42, 1, 0, this.ext);
  }

  private updateEngine(phys: VehiclePhysics, now: number, dt: number, pitch: number): void {
    const spec = phys.spec, idle = spec.idleRpm;
    if (this.rig?.truck !== this.truck) {
      if (!this.bank.ready(this.truck)) return;
      this.buildRig(this.truck);
    }
    const rig = this.rig!;

    // Load = share of what the engine could give at this speed; the throttle covers the limiter, where torque is cut.
    const curve = Math.max(60, sampleEngineTorque(spec, Math.min(phys.rpm, spec.redlineRpm - 200)));
    let load = clamp(phys.engineTorqueNm / (curve * 0.96 * (phys.engineFlooded ? 0.12 : 1)), 0, 1);
    if (this.throttle >= 0) load = Math.max(load * 0.9, phys.engineTorqueNm > 0 ? this.throttle * 0.9 : 0);

    // Ignition: off in the garage, cranks when the drive starts, drowns in deep water.
    const drowned = phys.engineFlooded;
    this.flood += ((drowned ? 1 : 0) - this.flood) * Math.min(1, dt * 2.5);
    if (this.garage) this.engineOn = false;
    else if (!this.engineOn) { if (this.settle <= 0 && (!drowned || load > 0.1)) this.startEngine(); }
    else if (drowned && load < 0.05) { this.stallFor += dt; if (this.stallFor > 1.6) this.engineOn = false; }
    else this.stallFor = 0;
    this.startAge += dt;
    const run = this.engineOn ? this.startAge - IDLE_START_S : -1;

    let rpm = phys.rpm;
    if (run < 1.6) rpm = Math.max(rpm + 430 * Math.exp(-Math.max(0, run) / 0.32) - 720 * Math.exp(-Math.max(0, run) / 0.07), 260);
    if (run < 0.25) load = Math.max(load, 0.55);
    rpm *= 1 - 0.3 * this.flood;

    // Idle breathes: the governor hunts a few rpm, more when it lugs.
    this.breatheTo -= dt;
    if (this.breatheTo <= 0) { this.breatheTo = 0.12 + Math.random() * 0.35; this.breathe = Math.random() * 2 - 1; }
    const lug = ramp(load, 0.45, 0.95) * ramp(1750 - rpm, 0, 700);
    // Under wheelspin the load comes and goes with the grip, so the revs never sit still.
    rpm += this.breathe * (7 + 16 * lug + rpm * (0.0045 + 0.013 * ramp(this.spin, 1, 6)));
    load *= 1 - (0.12 + 0.2 * ramp(this.spin, 1, 6)) * Math.max(0, this.breathe);

    this.rpm += (rpm - this.rpm) * Math.min(1, dt * 28);
    this.load += (load - this.load) * Math.min(1, dt * (load > this.load ? 14 : 20));
    const turn = this.rpm * pitch;
    if ((this.frame & 1) === 0 && Math.abs(turn - rig.rpmSet) > 0.0015 * rig.rpmSet) {
      rig.rpmSet = turn;
      for (let j = 0; j < rig.rates.length; j++) rig.rates[j].setTargetAtTime(turn / rig.base[j], now, 0.04);
    }

    // Gear change: the converter lets go for a moment.
    this.shiftAge += dt;
    const dip = this.shiftAge < 0.3 ? 1 - 0.62 * Math.sin((Math.PI * this.shiftAge) / 0.3) : 1;
    const L = this.load * dip;

    // Crossfade between neighbouring rpm loops and between the fuelled and unfuelled layer.
    let i = 0;
    while (i < NL - 2 && this.rpm > RPM_POINTS[i + 1]) i++;
    const f = clamp((this.rpm - RPM_POINTS[i]) / (RPM_POINTS[i + 1] - RPM_POINTS[i]), 0, 1);
    const on = Math.pow(L, 0.8), off = 1 - 0.85 * on;
    for (let j = 0; j < NL; j++) {
      const w = j === i ? Math.pow(1 - f, 0.72) : j === i + 1 ? Math.pow(f, 0.72) : 0;
      rig.gains[j * 2].to(w * off, now, 0.03);
      rig.gains[j * 2 + 1].to(w * on, now, 0.03);
    }
    const cut = phys.rpm > spec.redlineRpm - 70 && load > 0.3 ? 0.36 : 0;
    rig.sumKnob.to(1 - cut, now, 0.02);
    rig.limiter.to(cut, now, 0.02);
    rig.misfire.to(this.flood * 0.8, now, 0.1);
    this.k.body.to(9 * lug + 2 * L, now, 0.08);

    const power = run > 0 ? 1 : 0;
    this.k.power.to(power, now, power ? 0.05 : 0.09);
    // A held note wears on the ear, so the engine steps back while nothing changes and returns with the next
    // change of load or revs. Light load is also quieter by itself.
    const change = Math.abs(this.rpm - this.heldRpm) / 260 + Math.abs(this.load - this.heldLoad) / 0.16;
    this.heldRpm += (this.rpm - this.heldRpm) * Math.min(1, dt * 0.7);
    this.heldLoad += (this.load - this.heldLoad) * Math.min(1, dt * 0.7);
    const goal = 0.56 + 0.44 * clamp(change - 0.25, 0, 1);
    this.ease += (goal - this.ease) * Math.min(1, dt * (goal > this.ease ? 5 : 0.35));
    const level = power * this.engineLevel * this.ease * (0.68 + 0.32 * this.load);
    this.k.enginePower.to(level, now, power ? 0.08 : 0.09);

    // Turbo: shaft inertia on top of the boost lag; faster up than down.
    const boost = clamp(phys.turboBoostBar / Math.max(0.1, spec.maxBoostBar), 0, 1);
    const rn = clamp(this.rpm / spec.redlineRpm, 0, 1);
    const want = Math.pow(boost, 0.7) * (0.55 + 0.45 * rn);
    this.spool += (want - this.spool) * Math.min(1, dt * (want > this.spool ? 3.2 : 1.7));
    const turbo = this.bedStereoTurbo();
    if (turbo) {
      turbo.rate.to((0.5 + 0.72 * this.spool + 0.1 * rn) * pitch, now, 0.06);
      const v6 = this.truck === 'amarok';
      this.turboWhistle!.to(power * this.spool * this.spool * (v6 ? 0.06 : 0.045), now, 0.06);
      this.turboRush!.to(power * this.spool * (0.12 + 0.5 * L * rn) * (v6 ? 0.28 : 0.34), now, 0.05);
    }
    this.loadPeak = Math.max(load, this.loadPeak - dt * 2.2);
    if (load < 0.08 && this.loadPeak > 0.45 && this.spool > 0.3 && power) {
      this.shot('dump0', 0.2 * this.spool, 0.9 + Math.random() * 0.2, 0, this.bayIn);
      this.loadPeak = 0;
    }
  }

  private bedStereoTurbo(): Loop | null {
    const have = this.loops.turbo;
    if (have) return have;
    const ctx = this.ctx!, split = ctx.createChannelSplitter(2), l = this.loop('turbo', split);
    if (!l) return null;
    const w = ctx.createGain(), r = ctx.createGain();
    split.connect(w, 0); split.connect(r, 1);
    w.connect(this.bayIn); r.connect(this.bayIn);
    this.turboWhistle = new Knob(w.gain, 0); this.turboRush = new Knob(r.gain, 0);
    l.gain.to(1, ctx.currentTime, 0.01);
    return (this.loops.turbo = l);
  }

  // ------------------------------------------------------------------------------------------ tyres

  private updateWheel(v: WheelVoice, w: WheelState, phys: VehiclePhysics, now: number, dt: number, pitch: number, vF: number, vL: number, yaw: number, dist: number, pan: number): number {
    v.wait += dt;
    const mine = ((this.frame + w.index) & 1) === 0; // tyre gains at half rate, two wheels a frame
    // Surface under this wheel; needs to hold for 70 ms so a mixed patch does not chatter.
    const s = (w.waterDepth > 0.05 && w.surface !== 'soupy_bog' ? 'water_bed' : w.surface === 'ice' ? 'rock' : w.surface) as Surface;
    if (s !== v.on?.surface) {
      if (s !== v.next) { v.next = s; v.nextFor = 0; }
      v.nextFor += dt;
      if (!v.on || v.nextFor > 0.07) this.stepOnto(v, s, now);
    }
    const spec = phys.spec, spin = w.omega * spec.tireRadius, cs = Math.cos(w.steerAngle), sn = Math.sin(w.steerAngle);
    const px = w.localMount.x, pz = w.localMount.z;
    const gx = vL + yaw * pz, gz = vF - yaw * px;           // ground speed at this wheel, body frame
    const along = gz * cs + gx * sn, side = gx * cs - gz * sn;
    const slip = Math.hypot(spin - along, side), roll = Math.abs(along);
    if (w.grounded) this.spin = Math.max(this.spin, slip);
    const weight = w.grounded ? clamp(Math.sqrt(Math.max(0, w.normalForce) / (spec.massKg * 2.45)), 0, 1.5) : 0;

    const on = v.on;
    if (on && mine) {
      const [rollG, slipG, s0, s1] = TYRE[on.surface];
      const soft = clamp((26 - phys.tirePsi) / 18, 0, 1);    // aired down: wider patch, duller and fuller
      const lugs = this.truck === 'ranger' || this.truck === 'rubicon' ? 1.12 : 0.92;    // 33" mud terrain against an all-terrain
      const speed = clamp(roll / 24, 0, 1.4);
      on.slow.gain.to(weight * rollG * lugs * 0.85 * ramp(roll, 0.08, 1.3) * (1 - ramp(roll, 3.5, 11)) * (1 + 0.25 * soft), now, 0.04);
      on.slow.rate.to((0.62 + 0.13 * Math.min(roll, 7)) * v.detune * pitch, now, 0.06);
      on.fast.gain.to(weight * rollG * lugs * Math.pow(speed, 0.85) * ramp(roll, 1.5, 9), now, 0.05);
      on.fast.rate.to((0.66 + 0.42 * speed) * v.detune * (1 - 0.06 * soft) * pitch, now, 0.06);
      const amount = clamp((slip - s0) / (s1 - s0), 0, 1);
      // Rubber on tarmac only screams when it is loaded and really sliding.
      const bite = on.surface === 'asphalt' ? ramp(weight, 0.35, 0.95) * ramp(slip, s0, s0 + 2.2) : 1;
      on.slip.gain.to(weight * slipG * Math.pow(amount, 0.65) * bite, now, on.surface === 'asphalt' ? 0.07 : 0.045);
      on.slip.rate.to((0.74 + 0.05 * Math.min(slip, 9)) * v.detune * pitch, now, 0.07);
      v.lp.to((2600 + 1100 * Math.min(roll + slip, 12)) * (1 - 0.35 * soft) * clamp(6 / (dist + 1), 0.7, 1.25), now, 0.08);
      this.scatterGrit(on.surface, roll, slip, weight, w.mudCoat, pan, v.wait);
      if (!v.water && w.waterDepth > 0.08 && roll > 1) this.vary('splash', clamp(roll / 14, 0.12, 0.8), pan);
      v.water = w.waterDepth > 0.08;
      v.wait = 0;
      v.outKnob.to(clamp(5.6 / (1.6 + dist), 0.25, 1.5), now, 0.08);
      v.pan.to(pan, now, 0.08);
    }

    // Suspension
    v.thumpWait -= dt;
    v.airTime = w.grounded ? 0 : v.airTime + dt;
    const hard = w.compVel;
    if (v.thumpWait <= 0) {
      if (w.compressionRatio > 0.94 && v.prevRatio <= 0.94) { this.vary('bang', clamp(0.18 + hard * 0.22, 0.2, 0.85), pan * 0.6); v.thumpWait = 0.22; }
      else if (hard > 0.75) { this.vary('thump', clamp((hard - 0.6) * 0.34, 0.05, 0.75), pan * 0.6); v.thumpWait = 0.16; }
    }
    v.prevRatio = w.compressionRatio;
    v.prevGrounded = w.grounded;
    return Math.abs(hard);
  }

  private stepOnto(v: WheelVoice, s: Surface, now: number): void {
    let g = v.recent.find((x) => x.surface === s);
    if (!g) {
      const slow = this.loop(`${s}:slow`, v.out), fast = this.loop(`${s}:fast`, v.out), slip = this.loop(`${s}:slip`, v.out);
      if (!slow || !fast || !slip) { slow?.src.stop(); fast?.src.stop(); return; }
      g = { surface: s, slow, fast, slip, used: now };
      v.recent.push(g);
      if (v.recent.length > 2) {
        let old = 0;
        for (let i = 1; i < v.recent.length; i++) if (v.recent[i].used < v.recent[old].used) old = i;
        const o = v.recent.splice(old, 1)[0];
        this.stopLoop(o.slow, now, 0.06); this.stopLoop(o.fast, now, 0.06); this.stopLoop(o.slip, now, 0.06);
      }
    }
    if (v.on) { v.on.used = now; v.on.slow.gain.to(0, now, 0.06); v.on.fast.gain.to(0, now, 0.06); v.on.slip.gain.to(0, now, 0.06); }
    g.used = now;
    v.on = g;
  }

  /** Random single events the loops cannot carry: stones into the arch, twigs, mud thrown off the tread. */
  private scatterGrit(s: Surface, roll: number, slip: number, weight: number, mudCoat: number, pan: number, dt: number): void {
    if (weight <= 0) return;
    const go = Math.min(roll, 22) * 0.12 + Math.min(slip, 8) * 0.3;
    let name = '', rate = 0, g = 0.2;
    if (s === 'gravel') { name = 'stone'; rate = go * 1.5; g = 0.26; }
    else if (s === 'packed_dirt') { name = 'stone'; rate = go * 0.45; g = 0.17; }
    else if (s === 'forest_soil') { name = 'twig'; rate = Math.min(1.6, roll * 0.35 + slip * 0.2); g = 0.3; }
    else if (s === 'grass') { name = 'twig'; rate = Math.min(0.4, roll * 0.08); g = 0.16; }
    else if (s === 'mud') { name = 'slap'; rate = go * 0.8; g = 0.3; }
    else if (s === 'soupy_bog') { name = roll + slip < 1.5 ? 'suck' : 'slap'; rate = roll + slip > 0.15 ? 0.5 + go * 0.6 : 0; g = 0.36; }
    else if (s === 'rock') { name = 'stone'; rate = go * 0.3; g = 0.22; }
    // Mud carried onto firm ground is thrown off the tread; it thins out with the coat and stops when that is gone.
    if (FIRM[s] && mudCoat > 0.04 && Math.random() < Math.min(roll, 16) * 0.22 * mudCoat * dt)
      this.vary('slap', (0.07 + 0.17 * mudCoat) * (0.4 + Math.random() * 0.8), clamp(pan + Math.random() * 0.3 - 0.15, -1, 1), this.tyreBus);
    if (rate > 0 && Math.random() < rate * dt) {
      const tune = name === 'stone' || name === 'twig' ? 0.62 + Math.random() * 0.95 : 1;
      this.vary(name, g * (0.35 + Math.random() * 0.9), clamp(pan + Math.random() * 0.3 - 0.15, -1, 1), this.tyreBus, tune);
    }
  }

  // ------------------------------------------------------------------------------------------ frame

  /** Where the listener is and what the game is doing. Call before update(); without it a chase view is assumed. */
  setScene(view: string, garageOpen: boolean, mapId: string, throttle: number, camera: CameraLike): void {
    this.view = view;
    if (this.garage && !garageOpen) this.settle = 0.35; // respawn sets gear and drive mode; that is not a gear change
    this.garage = garageOpen;
    this.map = mapId;
    this.throttle = throttle;
    this.camera = camera;
  }

  update(phys: VehiclePhysics, timeScale = 1): void {
    if (!this.live) return;
    const ctx = this.ctx!, now = ctx.currentTime;
    const dt = clamp(now - this.lastT, 0, 0.1);
    this.lastT = now;
    if (dt === 0) return;
    const scale = clamp(timeScale, 0.15, 1.5), pitch = Math.pow(scale, 0.55), sdt = dt * scale;

    if (phys.spec.id !== this.truck || this.gear === 0) { this.truck = phys.spec.id; this.bank.request(this.truck); this.settle = Math.max(this.settle, 0.2); }
    this.settle -= dt;
    this.frame++;
    this.watchDrivetrain(phys);

    // Body-frame velocity, listener geometry
    const q = phys.quaternion, V = phys.velocity, W = phys.angularVelocity;
    const fx = 2 * (q.x * q.z + q.w * q.y), fy = 2 * (q.y * q.z - q.w * q.x), fz = 1 - 2 * (q.x * q.x + q.y * q.y);
    const lx = 1 - 2 * (q.y * q.y + q.z * q.z), ly = 2 * (q.x * q.y + q.w * q.z), lz = 2 * (q.x * q.z - q.w * q.y);
    const ux = fy * lz - fz * ly, uy = fz * lx - fx * lz, uz = fx * ly - fy * lx;
    const vF = V.x * fx + V.y * fy + V.z * fz, vL = V.x * lx + V.y * ly + V.z * lz, yaw = W.x * ux + W.y * uy + W.z * uz;
    const speed = V.length();
    const inside = this.view === 'hood';
    const e = this.camera?.matrixWorld.elements;
    const P = phys.position;
    const cx = e ? e[12] : P.x - fx * 7, cy = e ? e[13] : P.y + 2, cz = e ? e[14] : P.z - fz * 7;
    const rx = e ? e[0] : -lx, ry = e ? e[1] : -ly, rz = e ? e[2] : -lz;
    const k = this.k;

    // Stems: tailpipe behind the right rear wheel, engine bay ahead of the cab.
    const exX = P.x - fx * 2.4 - lx * 0.6 - cx, exY = P.y - fy * 2.4 - ly * 0.6 - cy, exZ = P.z - fz * 2.4 - lz * 0.6 - cz;
    const bX = P.x + fx * 1.6 - cx, bY = P.y + fy * 1.6 - cy, bZ = P.z + fz * 1.6 - cz;
    const exD = Math.hypot(exX, exY, exZ), bD = Math.hypot(bX, bY, bZ);
    const facing = clamp(-(bX * fx + bY * fy + bZ * fz) / Math.max(0.5, bD), -1, 1); // +1 = looking at the grille
    const wet = ramp(phys.waterDepthM, 0.35, 0.65);
    k.exh.to(clamp(6.4 / (1.6 + exD), 0.25, 1.5) * (1 - 0.18 * facing) * (1 - 0.35 * wet), now, 0.1);
    k.exhPan.to(clamp((exX * rx + exY * ry + exZ * rz) / (exD + 1.5), -1, 1) * 0.6, now, 0.1);
    k.exhLp.to(wet > 0 ? 9000 - 8500 * wet : 9000, now, 0.1);
    k.bay.to(clamp(6.4 / (1.6 + bD), 0.25, 1.5) * (0.9 + 0.2 * facing), now, 0.1);
    k.bayPan.to(clamp((bX * rx + bY * ry + bZ * rz) / (bD + 1.5), -1, 1) * 0.6, now, 0.1);
    k.bayLp.to(3400 + 1500 * facing, now, 0.1); // the body shades the clatter from behind
    this.duck = Math.max(0, this.duck - dt * 3);
    k.ext.to((inside ? 0.5 : 1) * (1 - 0.65 * Math.min(1, this.duck)), now, this.duck > 0.9 ? 0.008 : 0.06);
    k.muffle.to(inside ? 1100 : 19000, now, 0.08);
    k.cabin.to(inside ? 0.4 * this.engineLevel * this.ease : 0, now, 0.15);
    k.slowLp.to(scale < 0.99 ? 20000 * Math.pow(0.45 + 0.55 * pitch, 4) : 20000, now, 0.08);
    k.world.to(this.garage ? 0 : 1, now, 0.12);

    this.updateEngine(phys, now, dt, pitch);

    // Wheels
    let shake = 0, wheelN = 0, caked = 0;
    this.spin = 0;
    for (let i = 0; i < 4; i++) {
      const w = phys.wheels[i], h = w.worldHubPos;
      const dx = h.x - cx, dy = h.y - cy, dz = h.z - cz, d = Math.hypot(dx, dy, dz);
      shake += this.updateWheel(this.wheels[i], w, phys, now, sdt, pitch, vF, vL, yaw, d, clamp((dx * rx + dy * ry + dz * rz) / (d + 0.8), -1, 1) * 0.85);
      if (w.grounded) wheelN += w.normalForce;
      if (w.grounded && w.waterDepth <= 0.05 && FIRM[w.surface as Surface]) caked += w.mudCoat * 0.25;
    }
    if (caked > 0.01 || this.loops.caked) {
      const bed = this.bed('caked', this.tyreBus), roll = Math.abs(vF);
      bed?.gain.to(0.95 * Math.pow(caked, 0.8) * ramp(roll, 0.5, 7), now, 0.12);
      bed?.rate.to((0.7 + 0.035 * Math.min(roll, 18)) * pitch, now, 0.1);
    }
    this.updateChassis(phys, now, dt, sdt, pitch, speed, shake * 0.25, wheelN * uy, inside, W.x * fx + W.y * fy + W.z * fz);
    this.airDt += dt;
    if ((this.frame & 3) === 0) { this.updateAir(now, this.airDt, pitch, speed, inside, P.y); this.airDt = 0; }
  }

  /** Sounds that follow from state, so automatic shifts and every input path get them. */
  private watchDrivetrain(phys: VehiclePhysics): void {
    const quiet = this.settle > 0 || this.garage;
    if (phys.gear !== this.gear) {
      if (!quiet) { this.shiftAge = 0; this.vary('shift', 0.16 + 0.3 * this.load, 0, this.ext, phys.driveMode === '4L' ? 0.9 : 1.05, 0.05); }
      this.gear = phys.gear;
    }
    if (phys.driveMode !== this.mode) {
      if (!quiet) {
        if (phys.driveMode === '4L' || this.mode === '4L') this.shot('range0', 0.55, phys.driveMode === '4L' ? 1 : 1.1);
        else { this.shot('lock0', 0.28, 0.72); this.vary('shift', 0.2, 0, this.ext, 1.1, 0.09); }
      }
      this.mode = phys.driveMode;
    }
    if (phys.rearDiffLock !== this.rearLock) { this.rearLock = phys.rearDiffLock; if (!quiet) this.shot(this.rearLock ? 'lock0' : 'unlock0', 0.5); }
    if (phys.frontDiffLock !== this.frontLock) { this.frontLock = phys.frontDiffLock; if (!quiet) this.shot(this.frontLock ? 'lock0' : 'unlock0', 0.5, 1.12); }
    if (phys.hdcEnabled !== this.hdc) { this.hdc = phys.hdcEnabled; if (!quiet) this.shot('tap0', 0.4); }
  }

  private updateChassis(phys: VehiclePhysics, now: number, dt: number, sdt: number, pitch: number, speed: number, shake: number, wheelN: number, inside: boolean, rollRate: number): void {
    this.rough += (Math.min(shake, 1.5) - this.rough) * Math.min(1, dt * 7);
    const rattle = this.bed('rattle', this.worldBus);
    if (rattle) {
      rattle.gain.to(clamp((this.rough - 0.1) * 1.25, 0, 0.8) * (inside ? 0.9 : 0.45), now, 0.05);
      rattle.rate.to((0.88 + 0.25 * Math.min(1, this.rough)) * pitch, now, 0.1);
    }
    // Body twist
    this.creakIn -= sdt * (Math.abs(rollRate) * 5 + this.rough * 2.5);
    if (this.creakIn <= 0) { this.creakIn = 0.7 + Math.random() * 1.6; this.vary('creak', (0.09 + Math.random() * 0.12) * (inside ? 1.8 : 1), Math.random() * 0.8 - 0.4, inside ? this.sum : this.worldBus); }

    // Weight that neither the tyres nor inertia explain is lying on the skid plates.
    const m = phys.spec.massKg, ay = sdt > 0 ? (phys.velocity.y - this.prevVy) / sdt : 0;
    this.prevVy = phys.velocity.y;
    const rest = clamp((m * (ay + 9.81) - wheelN) / (m * 9.81), -0.5, 1.5);
    this.belly += (rest - this.belly) * Math.min(1, dt * 9);
    const told = (phys as unknown as { bellyForceN?: number }).bellyForceN;
    const drag = told !== undefined ? told / (m * 9.81) : this.belly - 0.18;
    const scrape = this.bed('scrape', this.worldBus);
    if (scrape) {
      const surf = phys.getDominantSurface(), soft = surf === 'mud' || surf === 'soupy_bog' || surf === 'sand' || surf === 'snow';
      scrape.gain.to(this.settle > 0 ? 0 : 0.6 * clamp(drag * 2, 0, 1) * ramp(speed, 0.25, 2.5) * (soft ? 0.35 : 1), now, 0.05);
      scrape.rate.to((0.65 + 0.05 * Math.min(speed, 10)) * (soft ? 0.7 : 1) * pitch, now, 0.08);
    }

    // Gear whine: planetary low range under the floor, a trace of hypoid whine otherwise.
    const whine = this.bed('whine', this.worldBus);
    if (whine) {
      const w = phys.wheels, prop = (Math.abs(w[0].omega + w[1].omega + w[2].omega + w[3].omega) / 4) * phys.spec.finalDriveRatio / (2 * Math.PI);
      const low = phys.driveMode === '4L', hz = low ? prop * phys.spec.lowRangeRatio * 27 : prop * 11;
      whine.rate.to(clamp(hz / 480, 0.08, 2.6) * pitch, now, 0.05);
      whine.gain.to((low ? 0.075 * (0.35 + 0.65 * this.load) * ramp(hz, 40, 260) * (1 - 0.75 * ramp(hz, 600, 1400)) : 0.025 * (0.3 + this.load) * ramp(hz, 150, 420)) * (inside ? 1.5 : 1), now, 0.06);
    }
  }

  private updateAir(now: number, dt: number, pitch: number, speed: number, inside: boolean, altitude: number): void {
    const wind = this.bed('wind', inside ? this.sum : this.worldBus);
    const air = this.loops.air ?? (this.loops.air = this.loop('wind', this.worldBus));
    const mountain = this.map !== 'proving_ground', high = mountain ? ramp(altitude, 300, 1500) : 0;
    if (wind) {
      const v = clamp(speed / 30, 0, 1.3);
      wind.gain.to(v * v * 0.8, now, 0.12);
      wind.rate.to((0.75 + 0.7 * v) * pitch, now, 0.12);
    }
    if (air) { air.gain.to(0.1 + 0.2 * high, now, 0.4); air.rate.to(0.55 * pitch, now, 0.2); }
    if (mountain) this.bed('cicada', this.worldBus)?.gain.to(0.3 * (1 - ramp(altitude, 250, 700)) * (1 - ramp(speed, 8, 20)) * (1 - GROUND.rain), now, 0.5);
    const wet = Math.max(Math.sqrt(GROUND.rain), this.washing);
    if (wet > 0.01 || this.loops.rain) {
      this.bed('rain', this.worldBus)?.gain.to(0.42 * wet, now, 0.6);
      this.bed('roof', this.sum)?.gain.to(this.garage ? 0 : (inside ? 0.5 : 0.06) * wet, now, 0.6);
    }
    this.birdIn -= dt;
    if (this.birdIn <= 0) {
      this.birdIn = 3 + Math.random() * 9;
      if (!this.garage && high < 0.7 && GROUND.rain < 0.1) this.vary('bird', 0.03 + Math.random() * 0.05, Math.random() * 1.6 - 0.8);
    }
  }

  // ----------------------------------------------------------------------------------------- events

  /** Numbers are the old pitch argument: high ones are dashboard switches, the rest a dull mechanical knock. */
  playMechanicalClunk(kind: ClunkKind | number = 'thump'): void {
    const k = typeof kind === 'number' ? (kind >= 250 ? 'tap' : 'thump') : kind;
    if (k === 'shift' || k === 'thump') this.vary(k, 0.34, 0, this.ext);
    else this.shot(`${k}0`, k === 'tap' ? 0.34 : 0.5);
  }

  /** Crash. `near` lets it tell a trunk from a guard rail, a boulder or a wall. */
  playImpact(speedMs: number, near?: ReadonlyArray<Obstacle>, x = 0, z = 0): void {
    let what = 'wall', best = Infinity;
    if (near) {
      for (let i = 0; i < near.length; i++) {
        const o = near[i], dx = x - o.x, dz = z - o.z;
        const lx = Math.abs(dx * o.cos - dz * o.sin), lz = Math.abs(dx * o.sin + dz * o.cos);
        const d = o.radius > 0 ? Math.hypot(dx, dz) - o.radius : Math.hypot(Math.max(0, lx - o.hx), Math.max(0, lz - o.hz));
        if (d >= best) continue;
        best = d;
        what = o.radius > 0 ? (o.yMax - o.yMin > 4 && o.radius < 0.8 ? 'tree' : o.radius < 0.2 ? 'rail' : 'wall') : Math.min(o.hx, o.hz) < 0.3 && o.yMax - o.yMin < 2.5 ? 'rail' : 'wall';
      }
    }
    const v = clamp(speedMs / 12, 0, 1), g = 0.3 + 1.25 * Math.pow(v, 0.8);
    this.vary(what, g, 0, this.sum, 1.08 - 0.2 * v, 0, true);
    if (speedMs > 3) { this.vary('bang', 0.6 * g, 0, this.sum, 0.9); this.duck = 0.6 + 0.8 * v; }
    if (speedMs > 5) this.vary('debris', 0.8 * v, 0, this.sum, 1, 0.06);
  }

  playHorn(distanceM = 0, truck: Truck = this.truck): void {
    if (!this.live || distanceM > 160) return;
    if (!this.bank.ready(truck)) { this.bank.request(truck); truck = 'ranger'; }
    const d = Math.max(0, distanceM);
    // Air and scenery take the top off a distant horn, and it answers from somewhere.
    const g = 0.42 / (1 + d * 0.07), lp = d > 3 ? clamp(9000 / (1 + d * 0.035), 900, 9000) : 19000;
    this.shot(`${truck}:horn`, g, 1, 0, this.ext, 0, lp);
    this.shot(`${truck}:horn`, g * 0.13, 1, 0.5, this.ext, 0.19 + d * 0.001, 1500);
    this.shot(`${truck}:horn`, g * 0.07, 1, -0.6, this.ext, 0.34 + d * 0.001, 900);
  }

  /** Half shafts: groaning under load, letting go with a crack, or being replaced. */
  playAxle(kind: 'creak' | 'snap' | 'repair', distanceM = 0): void {
    if (!this.live || distanceM > 160) return;
    const g = 1 / (1 + distanceM * 0.08), lp = distanceM > 3 ? clamp(9000 / (1 + distanceM * 0.035), 900, 9000) : 19000;
    if (kind === 'creak') {
      this.shot(`creak${(Math.random() * 3) | 0}`, 0.55 * g, 1.25 + Math.random() * 0.3, 0, this.ext, 0, lp);
      this.shot('lock0', 0.22 * g, 1.3 + Math.random() * 0.3, 0, this.ext, 0.05, lp);
    } else if (kind === 'snap') {
      this.shot(`bang${(Math.random() * 3) | 0}`, 0.85 * g, 1.35, 0, this.ext, 0, lp, true);
      this.shot('lock0', 0.9 * g, 0.72, 0, this.ext, 0.015, lp, true);
      this.shot('unhook0', 0.4 * g, 0.7, 0, this.ext, 0.11, lp, true);
      this.shot('lock0', 0.35 * g, 1.1, 0, this.ext, 0.24, lp);
    } else {
      this.shot('hook0', 0.4, 0.9);
      this.shot('lock0', 0.4, 1.15, 0, this.ext, 0.18);
    }
  }

  /** A wild animal somewhere: quieter and duller with the distance */
  animal(name: string, distanceM: number, pan: number, gain = 1): void {
    if (this.garage) return;
    const far = name === 'kurt' || name === 'kartal' ? 0.012 : 0.05;
    this.shot(name + ((Math.random() * 3) | 0), (0.3 * gain) / (1 + distanceM * far), 0.94 + Math.random() * 0.12, pan, this.worldBus, 0, clamp(12000 / (1 + distanceM * 0.03), 1400, 12000));
  }

  /** A rubber duck, squeezed by a knock */
  playSqueak(distanceM = 0): void {
    if (!this.live || distanceM > 60) return;
    const c = this.ctx!, t = c.currentTime, g = c.createGain(), o = c.createOscillator(), f = c.createBiquadFilter(), v = 0.05 / (1 + distanceM * 0.12), p = 0.94 + Math.random() * 0.12;
    o.type = 'sawtooth';
    f.type = 'bandpass'; f.frequency.value = 1900; f.Q.value = 1.6;
    for (const [at, hz] of [[0, 620], [0.06, 1180], [0.13, 900], [0.17, 760], [0.24, 1050]]) o.frequency.linearRampToValueAtTime(hz * p, t + at);
    g.gain.setValueAtTime(0, t);
    for (const [at, k] of [[0.02, 1], [0.12, 0.55], [0.15, 0.05], [0.19, 0.7], [0.27, 0]]) g.gain.linearRampToValueAtTime(v * k, t + at);
    o.connect(f).connect(g).connect(this.ext);
    o.start(t);
    o.stop(t + 0.3);
  }

  playWinchClank(attached: boolean): void {
    this.shot(attached ? 'hook0' : 'unhook0', attached ? 0.42 : 0.34, 0.96 + Math.random() * 0.08);
  }

  updateWinchAudio(reelingDir: -1 | 0 | 1, tensionRatio: number, timeScale = 1): void {
    if (!this.live) return;
    const now = this.ctx!.currentTime, t = clamp(tensionRatio, 0, 1), pitch = Math.pow(clamp(timeScale, 0.15, 1.5), 0.55);
    const motor = this.bed('winch', this.worldBus), rope = this.bed('cable', this.worldBus);
    if (motor) {
      // A series-wound motor slows and growls as the pull rises; paying out it spins free and quieter.
      motor.rate.to((reelingDir > 0 ? 1.12 - 0.5 * t : 1.24) * (reelingDir === 0 ? 0.35 : 1) * pitch, now, reelingDir === 0 ? 0.09 : 0.12);
      motor.gain.to(reelingDir > 0 ? 0.42 + 0.5 * t : reelingDir < 0 ? 0.3 : 0, now, reelingDir === 0 ? 0.09 : 0.05);
    }
    if (rope) {
      rope.gain.to(ramp(t, 0.35, 0.95) * (reelingDir === 0 ? 0.45 : 0.9), now, 0.1);
      rope.rate.to((0.8 + 0.5 * t) * pitch, now, 0.1);
    }
  }
}
