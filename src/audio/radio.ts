/**
 * The two-way radio in the truck: push to talk, sixteen channels, one direction at a time.
 *
 *   microphone -> voice band (300-3000 Hz) -> compressor -> soft clip -> 8 kHz worklet -> u-law packets of 40 ms
 *   packets -> 8 kHz to device rate -> + channel noise -> small speaker (band, bite, resonance) -> out
 *
 * It has its own AudioContext: the game's one stops while the tab is hidden, the radio should not.
 */
import { loadVoice } from './voice';

export const RADIO_CHANNELS = 16;
const RATE = 8000;
const PACKET = 320;
const PACKET_S = PACKET / RATE;
/** Sound is started this much late, so that uneven network timing does not tear it. */
const LEAD_S = 0.18;
/** Speech then sits clearly above the truck without jumping out of it. */
const LOUDNESS = 0.42;
/** The key is held a moment longer than the finger: people let go on the last syllable. */
const HANG_MS = 160;
const MAX_TALK_MS = 60000;
const STORE = 'terra_radio_channel';

/** Licence-free walkie-talkie band (PMR446) */
export const channelMHz = (ch: number): string => (446.00625 + (ch - 1) * 0.0125).toFixed(4);

export interface RadioLink {
  sendRadioChannel(ch: number): void;
  sendRadioTx(on: boolean): void;
  sendRadioVoice(packet: Uint8Array): void;
}

export interface RadioHooks {
  /** Something shown on the set has changed. */
  onChange(): void;
  onNotice(text: string, kind: 'success' | 'warn'): void;
  nameOf(id: string): string;
  /** 1 = clear, 0.3 = barely readable */
  qualityOf(id: string): number;
}

interface Talker {
  id: string;
  gain: GainNode;
  quality: number;
  /** context time at which the next packet starts */
  next: number;
  heardMs: number;
  /** last three samples, for the resampler */
  tail: [number, number, number];
  ending: boolean;
}

const CAPTURE = `registerProcessor('radio-mic', class extends AudioWorkletProcessor {
  constructor() { super(); this.on = false; this.out = new Float32Array(${PACKET}); this.n = 0; this.t = 0; this.prev = 0;
    this.port.onmessage = (e) => { this.on = e.data; this.n = 0; }; }
  process(inputs) {
    const x = inputs[0][0];
    if (!x) return true;
    const step = sampleRate / ${RATE}, last = x.length - 1;
    let t = this.t;
    for (; t < last; t += step) {
      const i = Math.floor(t), a = i < 0 ? this.prev : x[i];
      if (!this.on) continue;
      this.out[this.n++] = a + (x[i + 1] - a) * (t - i);
      if (this.n === ${PACKET}) { this.port.postMessage(this.out.slice()); this.n = 0; }
    }
    this.t = t - x.length;
    this.prev = x[last];
    return true;
  }
});`;

// ---- G.711 u-law
export function toUlaw(x: number): number {
  let s = Math.max(-32635, Math.min(32635, Math.round(x * 32767)));
  const sign = s < 0 ? 0x80 : 0;
  s = Math.abs(s) + 132;
  const exp = 31 - Math.clz32(s) - 7;
  return ~(sign | (exp << 4) | ((s >> (exp + 3)) & 15)) & 255;
}
const FROM_ULAW = Float32Array.from({ length: 256 }, (_, i) => {
  const u = ~i & 255;
  const s = ((((u & 15) << 3) + 132) << ((u >> 4) & 7)) - 132;
  return (u & 128 ? -s : s) / 32768;
});

export class Radio {
  channel = 1;
  online = false;
  transmitting = false;
  /** 0..1, own voice while transmitting */
  micLevel = 0;

  private ctx: AudioContext | null = null;
  private level = 1;
  private out!: GainNode;
  /** everything received; closed while transmitting */
  private rx!: GainNode;
  private noise!: GainNode;
  private beat!: GainNode;
  /** own key clicks, heard while transmitting too */
  private local!: GainNode;

  private mic: { stream: MediaStream; node: AudioWorkletNode; parts: AudioNode[] } | null = null;
  private micPending = false;
  private pressed = false;
  private hangTimer = 0;
  private limitTimer = 0;
  private silent = 0;

  private readonly talkers = new Map<number, Talker>();
  private readonly peerChannels = new Map<string, number>();
  private pollMs = 0;
  /** grows when packets come unevenly, shrinks again with every quiet call */
  private lead = LEAD_S;
  private line: AudioBufferSourceNode | null = null;
  private lines = 0;
  /** Voice of somebody in the truck, without the sound of a radio */
  private beside!: GainNode;
  /** People of the story over the radio: a big cab speaker, softer than the hand-held sets of the players */
  private told!: GainNode;

  constructor(private readonly link: RadioLink, private readonly hooks: RadioHooks) {
    try {
      const ch = Number(localStorage.getItem(STORE));
      if (Number.isInteger(ch) && ch >= 1 && ch <= RADIO_CHANNELS) this.channel = ch;
    } catch {
      // No storage: channel 1
    }
    // Browsers start sound only from a click or key press
    const wake = (): void => { if (this.online) this.wake(); };
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', wake);
  }

  // ------------------------------------------------------------------------------------------ state

  setOnline(on: boolean, peers: ReadonlyArray<{ id: string; radio?: number }> = []): void {
    this.dropAll();
    this.stopTalking(true);
    this.peerChannels.clear();
    for (const p of peers) this.peerChannels.set(p.id, p.radio ?? 1);
    this.online = on;
    if (on) {
      this.link.sendRadioChannel(this.channel);
      this.wake();
    } else {
      this.releaseMic();
      void this.ctx?.suspend();
    }
    this.hooks.onChange();
  }

  setPeerChannel(id: string, ch: number): void {
    this.peerChannels.set(id, ch);
    this.hooks.onChange();
  }

  removePeer(id: string): void {
    this.peerChannels.delete(id);
    for (const [slot, t] of this.talkers) if (t.id === id) this.endTalk(slot);
    this.hooks.onChange();
  }

  channelOf(id: string): number {
    return this.peerChannels.get(id) ?? 1;
  }

  /** Other players on this channel */
  listeners(): number {
    let n = 0;
    for (const ch of this.peerChannels.values()) if (ch === this.channel) n++;
    return n;
  }

  /** Who is being heard, strongest first */
  heard(): Array<{ name: string; quality: number }> {
    return [...this.talkers.values()]
      .filter((t) => !t.ending)
      .sort((a, b) => b.quality - a.quality)
      .map((t) => ({ name: this.hooks.nameOf(t.id), quality: t.quality }));
  }

  setChannel(ch: number): void {
    const next = ((ch - 1 + RADIO_CHANNELS) % RADIO_CHANNELS) + 1;
    if (next === this.channel) return;
    this.stopTalking(true);
    this.dropAll();
    this.channel = next;
    try {
      localStorage.setItem(STORE, String(next));
    } catch {
      // Lasts for the session
    }
    if (this.online) {
      this.link.sendRadioChannel(next);
      this.burst(this.local, 0.022, 0.3);
    }
    this.hooks.onChange();
  }

  setLevel(v: number): void {
    if (v === this.level) return;
    this.level = v;
    if (this.ctx) for (const g of [this.out, this.beside, this.told]) g.gain.setTargetAtTime(v, this.ctx.currentTime, 0.04);
  }

  get receiving(): boolean {
    if (this.transmitting) return false;
    for (const t of this.talkers.values()) if (!t.ending) return true;
    return false;
  }

  // ------------------------------------------------------------------------------------------ talking

  press(): void {
    if (!this.online || this.pressed) return;
    this.pressed = true;
    window.clearTimeout(this.hangTimer);
    if (this.transmitting) return;
    this.wake();
    if (this.mic) this.startTalking();
    else void this.openMic();
  }

  release(): void {
    if (!this.pressed) return;
    this.pressed = false;
    if (this.transmitting) this.hangTimer = window.setTimeout(() => this.stopTalking(), HANG_MS);
  }

  private startTalking(): void {
    if (!this.mic || !this.ctx) return;
    this.transmitting = true;
    this.silent = 0;
    this.micLevel = 0;
    this.mic.stream.getAudioTracks()[0].enabled = true;
    this.link.sendRadioTx(true);
    this.mic.node.port.postMessage(true);
    this.rx.gain.setTargetAtTime(0, this.ctx.currentTime, 0.006);
    this.burst(this.local, 0.014, 0.35);
    this.limitTimer = window.setTimeout(() => {
      this.stopTalking();
      this.pressed = false;
      this.hooks.onNotice('📻 Verici 60 saniyede kendini kapattı. Bırakıp yeniden bas.', 'warn');
    }, MAX_TALK_MS);
    this.hooks.onChange();
  }

  private stopTalking(force = false): void {
    window.clearTimeout(this.hangTimer);
    window.clearTimeout(this.limitTimer);
    if (force) this.pressed = false;
    if (!this.transmitting) return;
    this.transmitting = false;
    if (this.mic) {
      this.mic.node.port.postMessage(false);
      this.mic.stream.getAudioTracks()[0].enabled = false;
    }
    this.link.sendRadioTx(false);
    if (this.ctx) this.rx.gain.setTargetAtTime(1, this.ctx.currentTime + 0.03, 0.01);
    this.burst(this.local, 0.03, 0.22);
    this.hooks.onChange();
  }

  private async openMic(): Promise<void> {
    if (this.micPending) return;
    if (!window.isSecureContext || !navigator.mediaDevices) {
      const port = Number(location.port);
      const hint = location.protocol === 'http:' && port ? ` Oyunu şu adresten aç: https://${location.hostname}:${port + 443}` : '';
      this.hooks.onNotice(`🎙️ Tarayıcı bu adreste mikrofona izin vermiyor.${hint}`, 'warn');
      return;
    }
    this.micPending = true;
    let stream: MediaStream | null = null;
    try {
      const asked = performance.now();
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 }
      });
      const ctx = this.ctx!;
      const url = URL.createObjectURL(new Blob([CAPTURE], { type: 'text/javascript' }));
      try {
        await ctx.audioWorklet.addModule(url).catch((e: Error) => { if (!/already registered/i.test(e.message)) throw e; });
      } finally {
        URL.revokeObjectURL(url);
      }
      if (!this.online) { for (const t of stream.getTracks()) t.stop(); return; }
      const src = ctx.createMediaStreamSource(stream);
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -32; comp.knee.value = 12; comp.ratio.value = 7; comp.attack.value = 0.004; comp.release.value = 0.14;
      const node = new AudioWorkletNode(ctx, 'radio-mic', { numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
      const mute = this.gain(0);
      const parts: AudioNode[] = [
        src, this.filter('highpass', 300, 0.7), this.filter('peaking', 1900, 0.8, 4), comp, this.gain(0.75), this.clip(1.3),
        this.filter('lowpass', 3000, 0.54), this.filter('lowpass', 3000, 1.3), node, mute
      ];
      for (let i = 1; i < parts.length; i++) parts[i - 1].connect(parts[i]);
      mute.connect(ctx.destination); // pulls the chain; nothing is heard
      node.port.onmessage = (e: MessageEvent<Float32Array>) => this.sendPacket(e.data);
      const track = stream.getAudioTracks()[0];
      track.enabled = false;
      track.onended = () => { this.stopTalking(true); this.releaseMic(); };
      this.mic = { stream, node, parts };
      if (this.pressed) this.startTalking();
      // The key is usually let go to answer the browser's question
      else if (performance.now() - asked > 400) this.hooks.onNotice('🎙️ Mikrofon hazır. Konuşmak için tuşu basılı tut.', 'success');
    } catch (e) {
      for (const t of stream?.getTracks() ?? []) t.stop();
      const name = (e as Error).name;
      this.hooks.onNotice(
        name === 'NotAllowedError' ? '🎙️ Mikrofon izni verilmedi. Adres çubuğundaki simgeden izin verebilirsin.'
          : name === 'NotFoundError' ? '🎙️ Mikrofon bulunamadı.'
            : '🎙️ Mikrofon açılamadı; başka bir program kullanıyor olabilir.', 'warn');
    } finally {
      this.micPending = false;
    }
  }

  private releaseMic(): void {
    if (!this.mic) return;
    for (const t of this.mic.stream.getTracks()) { t.onended = null; t.stop(); }
    for (const n of this.mic.parts) n.disconnect();
    this.mic.node.port.onmessage = null;
    this.mic = null;
  }

  private sendPacket(x: Float32Array): void {
    if (!this.transmitting) return;
    const packet = new Uint8Array(x.length);
    let peak = 0;
    for (let i = 0; i < x.length; i++) {
      packet[i] = toUlaw(x[i]);
      peak = Math.max(peak, Math.abs(x[i]));
    }
    this.micLevel = Math.max(peak, this.micLevel * 0.7);
    this.silent = peak < 0.0005 ? this.silent + 1 : 0;
    if (this.silent === 50) this.hooks.onNotice('🎙️ Mikrofondan ses gelmiyor. Seçili mikrofonu ve sessize alma düğmesini kontrol et.', 'warn');
    this.link.sendRadioVoice(packet);
  }

  // ------------------------------------------------------------------------------------------ listening

  /** A key went down or up somewhere on this channel. */
  peerTx(id: string, slot: number, on: boolean): void {
    if (!on) {
      if (this.talkers.get(slot)?.id === id) this.endTalk(slot);
      return;
    }
    this.wake();
    if (!this.ctx) return;
    this.dropTalker(slot);
    const gain = this.gain(0);
    gain.connect(this.rx);
    this.talkers.set(slot, { id, gain, quality: this.hooks.qualityOf(id), next: 0, heardMs: performance.now(), tail: [0, 0, 0], ending: false });
    this.burst(this.rx, 0.03, 0.4);
    this.mixTalkers();
    this.hooks.onChange();
  }

  voice(data: Uint8Array): void {
    const t = this.talkers.get(data[0]);
    const ctx = this.ctx;
    if (!t || t.ending || !ctx || ctx.state !== 'running') return;
    t.heardMs = performance.now();
    const now = ctx.currentTime;
    if (t.next < now + 0.005) {
      if (t.next > 0) this.lead = Math.min(0.4, this.lead + 0.06);
      t.next = now + this.lead;
      t.tail = [0, 0, 0];
    }
    if (t.next > now + 0.9) return; // a stalled connection catching up: skip rather than lag behind
    const n = data.length - 1;
    // Whole samples, so that packets join without a gap
    const len = Math.round((n / RATE) * ctx.sampleRate);
    const start = Math.round(t.next * ctx.sampleRate) / ctx.sampleRate;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate), y = buf.getChannelData(0);
    const at = (i: number): number => (i < 0 ? t.tail[i + 3] : FROM_ULAW[data[i + 1]]);
    for (let j = 0, step = n / len; j < len; j++) {
      const p = j * step - 2, i = Math.floor(p), f = p - i;
      const a = i < -2 ? t.tail[0] : at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
      y[j] = b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
    }
    if (n >= 3) t.tail = [at(n - 3), at(n - 2), at(n - 1)];
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(t.gain);
    src.onended = () => src.disconnect();
    src.start(start);
    t.next = start + len / ctx.sampleRate;
  }

  /** The carrier drops: the squelch needs a moment to close, which is the "ksshh" at the end of every call. */
  private endTalk(slot: number): void {
    const t = this.talkers.get(slot), ctx = this.ctx;
    if (!t || t.ending) return;
    t.ending = true;
    if (!ctx) { this.dropTalker(slot); return; }
    const wait = Math.max(0, t.next - ctx.currentTime);
    this.lead += (LEAD_S - this.lead) * 0.25;
    window.setTimeout(() => {
      if (this.talkers.get(slot) !== t) return;
      this.dropTalker(slot);
      this.mixTalkers();
      this.burst(this.rx, 0.13, 0.5);
      this.hooks.onChange();
    }, wait * 1000);
  }

  private dropTalker(slot: number): void {
    this.talkers.get(slot)?.gain.disconnect();
    this.talkers.delete(slot);
  }

  private dropAll(): void {
    for (const slot of [...this.talkers.keys()]) this.dropTalker(slot);
    this.mixTalkers();
  }

  /** FM: the strongest carrier wins, a second one shows as a whistle and as fragments underneath. */
  private mixTalkers(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    let best: Talker | null = null;
    for (const t of this.talkers.values()) if (!best || t.quality > best.quality + 0.05) best = t;
    const poor = best ? 1 - best.quality : 0;
    // A weak signal breaks up in short dips, each filled with noise
    const dip = poor > 0.3 && Math.random() < (poor - 0.25) * 0.7 ? Math.random() * 0.8 : 0;
    for (const t of this.talkers.values()) t.gain.gain.setTargetAtTime(t === best ? (0.6 + 0.4 * t.quality) * (1 - dip) : 0.16, now, 0.012);
    this.noise.gain.setTargetAtTime(best ? 0.006 + 0.12 * Math.pow(poor, 1.4) + 0.1 * dip : 0, now, 0.012);
    this.beat.gain.setTargetAtTime(this.talkers.size > 1 ? 0.07 : 0, now, 0.01);
  }

  /** Call every frame. */
  update(): void {
    if (!this.online || !this.ctx || this.talkers.size === 0) return;
    const now = performance.now();
    if (now - this.pollMs < 90) return;
    this.pollMs = now;
    for (const [slot, t] of this.talkers) {
      if (now - t.heardMs > 2500) this.endTalk(slot); // the end of the call got lost
      t.quality += (this.hooks.qualityOf(t.id) - t.quality) * 0.3;
    }
    this.mixTalkers();
  }

  /**
   * A recorded line, over the radio or from the seat beside. A new line cuts off the old one. Tells how long it is (s);
   * 0 = there is no recording, or sound is not allowed yet.
   */
  async speak(key: string, cab = false): Promise<number> {
    this.wake();
    const ctx = this.ctx!, turn = ++this.lines, b = await loadVoice(ctx, key);
    if (!b || turn !== this.lines || ctx.state !== 'running') return 0;
    this.hush();
    const src = ctx.createBufferSource(), g = this.gain(cab ? 0.9 : 0.8);
    src.buffer = b;
    src.connect(g);
    if (cab) g.connect(this.beside);
    else g.connect(this.filter('highpass', 190, 0.6)).connect(this.filter('peaking', 1700, 0.7, 2)).connect(this.filter('lowpass', 5600, 0.6)).connect(this.told);
    if (!cab) this.burst(this.local, 0.07, 0.22);
    src.onended = () => { src.disconnect(); g.disconnect(); if (this.line === src) { this.line = null; if (!cab) this.burst(this.local, 0.1, 0.3); } };
    src.start(ctx.currentTime + (cab ? 0 : 0.1));
    this.line = src;
    return b.duration;
  }
  hush(): void { const l = this.line; this.line = null; try { l?.stop(); } catch { /* has not begun */ } }
  /** Somebody of the story is speaking */
  get telling(): boolean { return this.line !== null; }

  /** Somebody of the story comes on the air: one soft click, also when playing alone */
  chirp(): void {
    if (this.receiving || this.transmitting) return;
    this.wake();
    this.burst(this.local, 0.07, 0.22);
  }

  // ------------------------------------------------------------------------------------------ sound

  private wake(): void {
    if (!this.ctx) this.build();
    if (this.ctx!.state !== 'running') void this.ctx!.resume().catch(() => {});
  }

  private gain(v: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.value = v;
    return g;
  }

  private filter(type: BiquadFilterType, hz: number, q: number, db = 0): BiquadFilterNode {
    const f = this.ctx!.createBiquadFilter();
    f.type = type; f.frequency.value = hz; f.Q.value = q; f.gain.value = db;
    return f;
  }

  private clip(drive: number): WaveShaperNode {
    const s = this.ctx!.createWaveShaper();
    s.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * drive) / Math.tanh(drive));
    return s;
  }

  private build(): void {
    const ctx = (this.ctx = new AudioContext({ latencyHint: 'interactive' }));
    // A palm-sized speaker behind a plastic grille
    const chain: AudioNode[] = [
      this.filter('highpass', 330, 0.8), this.filter('highpass', 260, 0.6), this.clip(1.3), this.filter('peaking', 1450, 1.1, 4),
      this.filter('lowpass', 2900, 0.54), this.filter('lowpass', 3000, 1.2), this.gain(LOUDNESS), (this.out = this.gain(this.level))
    ];
    for (let i = 1; i < chain.length; i++) chain[i - 1].connect(chain[i]);
    this.out.connect(ctx.destination);
    this.beside = this.gain(this.level);
    this.beside.connect(ctx.destination);
    this.told = this.gain(this.level);
    this.told.connect(ctx.destination);
    this.rx = this.gain(this.transmitting ? 0 : 1);
    this.local = this.gain(1);
    this.rx.connect(chain[0]);
    this.local.connect(chain[0]);

    const hiss = ctx.createBufferSource();
    hiss.buffer = this.white(2.7);
    hiss.loop = true;
    this.noise = this.gain(0);
    hiss.connect(this.noise); this.noise.connect(this.rx);
    hiss.start();

    // Two carriers a few hundred hertz apart, neither of them steady
    const tone = ctx.createOscillator(), drift = ctx.createOscillator(), depth = this.gain(90);
    tone.type = 'sawtooth'; tone.frequency.value = 870; drift.frequency.value = 5.3;
    drift.connect(depth); depth.connect(tone.frequency);
    this.beat = this.gain(0);
    tone.connect(this.beat); this.beat.connect(this.rx);
    tone.start(); drift.start();
  }

  private white(seconds: number): AudioBuffer {
    const b = this.ctx!.createBuffer(1, Math.round(seconds * this.ctx!.sampleRate), this.ctx!.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  /** A short piece of open-squelch noise */
  private burst(to: AudioNode, seconds: number, level: number): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const src = ctx.createBufferSource(), g = this.gain(0), now = ctx.currentTime;
    src.buffer = this.white(seconds + 0.03);
    g.gain.setValueAtTime(level, now);
    g.gain.setValueAtTime(level, now + seconds);
    g.gain.linearRampToValueAtTime(0, now + seconds + 0.012);
    src.connect(g); g.connect(to);
    src.onended = () => { src.disconnect(); g.disconnect(); };
    src.start(now);
  }
}
