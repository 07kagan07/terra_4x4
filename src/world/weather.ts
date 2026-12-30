import * as THREE from 'three';
import { ATMO, HAZE, UNLIT } from '../render/atmosphere';
import type { SkyUniforms } from '../render/sky';
import { Precipitation } from '../effects/precipitation';
import { GROUND } from './groundWetness';
import { WATER_LIGHT } from './waterShader';

export type WeatherKind = 'acik' | 'bulutlu' | 'sis' | 'yagmur' | 'kar';

/** Everything needed to show the same sky and ground on another machine; plain JSON. */
export interface WeatherState {
  v: 1;
  /** Clock 0..24 */
  hour: number;
  /** Game seconds per real second; 0 = time stands still */
  flow: number;
  kind: WeatherKind;
  wet: number;
  puddle: number;
  snow: number;
}

export interface SceneLights {
  scene: THREE.Scene;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  sky: SkyUniforms;
  /** Direction towards the light that casts the shadows (sun or moon) */
  dir: THREE.Vector3;
  /** True on the large map, false on the proving ground */
  openMap: () => boolean;
}

export const DEFAULT_HOUR = 10;
/** Clock ahead of solar time, chosen so that 10:00 is exactly the light the game was graded in. */
const CLOCK_AHEAD = 0.643;
const LAT = 36.9 * THREE.MathUtils.DEG2RAD;
const DECL = -2.6 * THREE.MathUtils.DEG2RAD;

type V3 = readonly [number, number, number];
interface SkyKey {
  /** Sun elevation (degrees) */
  e: number;
  sun: V3; sunI: number;
  /** Brightness of all indirect light, and its hue */
  level: number; amb: V3; gnd: V3;
  /** Display colours of the sky */
  zen: V3; hor: V3; warm: V3; haze: number; disc: number;
  stars: number; night: number;
}
const AMB: V3 = [0.36, 0.45, 0.62];
const GND: V3 = [0.26, 0.24, 0.21];
const HOR: V3 = [0.745, 0.815, 0.875];
const KEYS: SkyKey[] = [
  { e: -14, sun: [0.50, 0.68, 1], sunI: 0, level: 0.105, amb: [0.26, 0.41, 0.72], gnd: [0.18, 0.21, 0.27], zen: [0.030, 0.050, 0.115], hor: [0.095, 0.135, 0.215], warm: [0.06, 0.09, 0.14], haze: 0, disc: 0, stars: 1, night: 1 },
  { e: -7, sun: [1, 0.35, 0.16], sunI: 0, level: 0.21, amb: [0.32, 0.41, 0.74], gnd: [0.22, 0.21, 0.24], zen: [0.070, 0.115, 0.250], hor: [0.330, 0.310, 0.400], warm: [0.62, 0.34, 0.24], haze: 0.45, disc: 0, stars: 0.35, night: 0.55 },
  { e: -1.5, sun: [1, 0.35, 0.13], sunI: 0, level: 0.40, amb: [0.40, 0.43, 0.63], gnd: [0.29, 0.23, 0.21], zen: [0.125, 0.205, 0.400], hor: [0.620, 0.470, 0.430], warm: [1.0, 0.55, 0.28], haze: 0.75, disc: 0.7, stars: 0, night: 0 },
  { e: 3, sun: [1, 0.46, 0.20], sunI: 2.1, level: 0.56, amb: [0.40, 0.43, 0.60], gnd: [0.31, 0.24, 0.19], zen: [0.160, 0.275, 0.510], hor: [0.770, 0.610, 0.500], warm: [1.0, 0.66, 0.36], haze: 0.72, disc: 1, stars: 0, night: 0 },
  { e: 12, sun: [1, 0.66, 0.38], sunI: 3.1, level: 0.80, amb: [0.38, 0.44, 0.60], gnd: [0.29, 0.245, 0.20], zen: [0.170, 0.345, 0.620], hor: [0.790, 0.765, 0.740], warm: [1.0, 0.80, 0.54], haze: 0.5, disc: 1.2, stars: 0, night: 0 },
  { e: 36, sun: [1, 0.8388, 0.6445], sunI: 3.7, level: 1, amb: AMB, gnd: GND, zen: [0.165, 0.375, 0.690], hor: HOR, warm: [1, 0.90, 0.74], haze: 0.30, disc: 1.2, stars: 0, night: 0 },
  { e: 60, sun: [1, 0.90, 0.76], sunI: 3.95, level: 1.06, amb: [0.355, 0.45, 0.63], gnd: [0.27, 0.25, 0.215], zen: [0.150, 0.360, 0.690], hor: [0.740, 0.815, 0.885], warm: [1, 0.94, 0.82], haze: 0.24, disc: 1.2, stars: 0, night: 0 }
];

interface Look {
  /** Cloud threshold, opacity; how grey; share of direct light; indirect light (it carries what the clouds take from the sun); fog density added; fog over the sky */
  cover: number; opacity: number; grey: number; sun: number; amb: number; fog: number; haze: number; rain: number;
  /** Brightness of the sky itself */
  sky: number;
}
const LOOKS: Record<WeatherKind, Look> = {
  acik: { cover: 0.50, opacity: 0.88, grey: 0, sun: 1, amb: 1, fog: 0, haze: 0, rain: 0, sky: 1 },
  bulutlu: { cover: 0.17, opacity: 0.97, grey: 0.88, sun: 0.16, amb: 1.75, fog: 0.00012, haze: 0.12, rain: 0, sky: 1 },
  sis: { cover: 0.17, opacity: 0.97, grey: 0.80, sun: 0.10, amb: 1.55, fog: 0.0175, haze: 1, rain: 0, sky: 0.96 },
  yagmur: { cover: 0.10, opacity: 1, grey: 1, sun: 0.06, amb: 1.30, fog: 0.0024, haze: 0.40, rain: 1, sky: 0.80 },
  kar: { cover: 0.12, opacity: 1, grey: 0.95, sun: 0.09, amb: 1.40, fog: 0.0048, haze: 0.68, rain: 1, sky: 0.94 }
};
const INDOOR: Look = { cover: 0.5, opacity: 0.88, grey: 0.12, sun: 0.95, amb: 1, fog: 0, haze: 0, rain: 0, sky: 1 };
const LOOK_KEYS = Object.keys(LOOKS.acik) as (keyof Look)[];

/** Snow falls above this height on the large map, rain below it. */
const SNOW_LINE = 900;
const SNOW_DEFAULT_WET = 0.2;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mixN = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * Time of day and weather. One place turns (hour, weather) into light, sky, fog, ground wetness and falling rain;
 * everything reaches the shaders through shared uniforms, so no change ever compiles a shader.
 */
export class Weather {
  hour = DEFAULT_HOUR;
  flow = 0;
  kind: WeatherKind = 'acik';
  /** Snow falls down to the valleys, not only on the mountains */
  low = false;
  /** The picture shows the inside of the workshop: light as on a mild noon, nothing falls */
  indoor = false;
  /** A storm rages right here: one hardly sees the next bend */
  murk = false;
  private thick = 0;
  /** Snow is on its way: the winter programs of the ground are made ready quietly */
  expected = false;
  /** Depth of snow that an event asks for; `hidden` = the picture is black or cut, so it may change at once */
  hold: { snow: number; hidden: boolean } | null = null;
  private lies = false;
  /** How far the snow line has come down from the mountains, 0..1 */
  private sink = 0;
  /** Set once the player opens the panel or anything changes the weather. */
  wanted = false;
  /** Called after the player or the network changed something. */
  onChange: (() => void) | null = null;
  /** Called when the player picked something in the panel; the host of a room passes it on. */
  onEdit: (() => void) | null = null;
  /** In somebody else's room: who decides about weather and clock */
  heldBy: string | null = null;

  readonly precipitation = new Precipitation();
  private readonly air: Look = { ...LOOKS.acik };
  private readonly sunPos = new THREE.Vector3();
  private readonly moonPos = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly k = { ...KEYS[0], sun: [0, 0, 0], amb: [0, 0, 0], gnd: [0, 0, 0], zen: [0, 0, 0], hor: [0, 0, 0], warm: [0, 0, 0] } as { [P in keyof SkyKey]: SkyKey[P] extends V3 ? number[] : number };
  private baseFog = 0;
  private setFog = -1;
  private clock = 0;
  private lastT = -1;
  private y = 0;
  private wet = 0;
  private puddle = 0;
  private snow = 0;

  constructor(private readonly L: SceneLights) {
    L.scene.add(this.precipitation.mesh);
    this.apply(0);
  }

  /** 0 = deep night, 1 = day; e.g. for switching lamps on. */
  get daylight(): number {
    return 1 - smooth(4, -6, this.elevation);
  }
  get elevation(): number {
    return Math.asin(this.sunPos.y) * THREE.MathUtils.RAD2DEG;
  }
  /** Rain or snow has left anything on the ground that the shaders must draw */
  get groundAffected(): boolean {
    return this.wet > 0 || this.snow > 0;
  }
  get cover(): number {
    return this.snow;
  }
  get wetness(): number {
    return this.wet;
  }

  getState(): WeatherState {
    const r = (v: number): number => Math.round(v * 1000) / 1000;
    return { v: 1, hour: r(this.hour), flow: this.flow, kind: this.kind, wet: r(this.wet), puddle: r(this.puddle), snow: r(this.snow) };
  }

  /** Takes over a state from elsewhere (a save, or later the network). Unknown or broken fields are ignored. */
  applyState(s: Partial<WeatherState>, instant = false): void {
    this.wanted = true;
    const num = (v: unknown, lo: number, hi: number, d: number): number =>
      typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
    this.hour = num(s.hour, 0, 24, this.hour) % 24;
    this.flow = num(s.flow, 0, 3600, this.flow);
    if (s.kind && Object.prototype.hasOwnProperty.call(LOOKS, s.kind)) this.kind = s.kind;
    this.wet = num(s.wet, 0, 1, this.wet);
    this.puddle = num(s.puddle, 0, 1, this.puddle);
    if (!this.hold || instant) this.snow = num(s.snow, 0, 1, this.snow);
    if (instant) Object.assign(this.air, LOOKS[this.kind]);
    this.apply(0);
    this.onChange?.();
  }

  setQuality(q: 'low' | 'medium' | 'high'): void {
    this.precipitation.setCount(q === 'high' ? 2600 : q === 'medium' ? 1500 : 500);
    ATMO.uWx2.value[3] = q === 'low' ? 0 : 1;
  }

  /** `timeSec` is the render clock of the game loop. */
  update(timeSec: number, vehicleY: number): void {
    const dt = this.lastT < 0 ? 0 : Math.min(0.25, Math.max(0, timeSec - this.lastT));
    this.lastT = timeSec;
    this.y = vehicleY;
    this.apply(dt);
  }

  private solar(clock: number, decl: number, out: THREE.Vector3): void {
    const H = ((clock - CLOCK_AHEAD - 12) * Math.PI) / 12;
    const cd = Math.cos(decl), sd = Math.sin(decl);
    // x = east, z = the side the sun culminates on (away from the camera of the proving ground)
    out.set(-cd * Math.sin(H), Math.sin(LAT) * sd + Math.cos(LAT) * cd * Math.cos(H), Math.cos(LAT) * sd - Math.sin(LAT) * cd * Math.cos(H)).normalize();
  }

  private readKeys(e: number): void {
    let i = 0;
    while (i < KEYS.length - 2 && e > KEYS[i + 1].e) i++;
    const a = KEYS[i], b = KEYS[i + 1], t = clamp01((e - a.e) / (b.e - a.e)), k = this.k;
    k.sunI = mixN(a.sunI, b.sunI, t); k.level = mixN(a.level, b.level, t); k.haze = mixN(a.haze, b.haze, t);
    k.disc = mixN(a.disc, b.disc, t); k.stars = mixN(a.stars, b.stars, t); k.night = mixN(a.night, b.night, t);
    for (let c = 0; c < 3; c++) {
      k.sun[c] = mixN(a.sun[c], b.sun[c], t); k.amb[c] = mixN(a.amb[c], b.amb[c], t); k.gnd[c] = mixN(a.gnd[c], b.gnd[c], t);
      k.zen[c] = mixN(a.zen[c], b.zen[c], t); k.hor[c] = mixN(a.hor[c], b.hor[c], t); k.warm[c] = mixN(a.warm[c], b.warm[c], t);
    }
  }

  private apply(dt: number): void {
    const { L, air, k } = this, look = this.indoor ? INDOOR : air;
    this.clock += dt;
    if (this.flow > 0) this.hour = (this.hour + (dt * this.flow) / 3600) % 24;

    const goal = LOOKS[this.kind], ease = 1 - Math.exp(-dt / 2.6);
    for (const key of LOOK_KEYS) air[key] += (goal[key] - air[key]) * ease;

    // --- What falls, and what it does to the ground ---
    // What has fallen in the valleys stays until it has melted
    this.lies = this.low || (this.lies && this.snow > 0.02);
    const open = L.openMap() && !this.lies;
    if (!this.lies) this.sink = 0;
    else if (this.low) this.sink = this.hold?.hidden || this.snow < 0.01 ? 1 : Math.min(1, this.sink + dt / 25);
    const edge = open ? SNOW_LINE : L.openMap() && this.sink < 1 ? SNOW_LINE - 400 * this.sink : -1e4;
    const line = this.kind === 'kar' || this.snow > 0.01 ? edge : 1e6;
    const frozen = this.kind === 'kar' ? (this.low ? 1 : smooth(line - 70, line + 70, this.y)) : 0;
    const falling = clamp01((air.rain - 0.25) / 0.75);
    const rain = falling * (1 - frozen), snowfall = falling * frozen;
    const wetGoal = this.kind === 'yagmur' ? 1 : this.kind === 'kar' ? (open ? 0.75 : SNOW_DEFAULT_WET) : 0;
    const sunny = 0.35 + 0.65 * look.sun * clamp01(k.sunI / 3);
    if (wetGoal > this.wet) this.wet += (wetGoal * 1.06 - this.wet) * Math.min(1, (dt / 32) * falling);
    else this.wet = Math.max(wetGoal, this.wet - (dt / 150) * sunny);
    const pudGoal = wetGoal * smooth(0.3, 0.8, this.wet);
    if (pudGoal > this.puddle) this.puddle += (pudGoal * 1.05 - this.puddle) * Math.min(1, (dt / 60) * falling);
    else this.puddle = Math.max(pudGoal, this.puddle - (dt / 200) * sunny);
    this.wet = clamp01(this.wet);
    this.puddle = clamp01(this.puddle);
    if (this.hold) {
      const d = this.hold.snow - this.snow;
      this.snow += this.hold.hidden ? d : Math.sign(d) * Math.min(Math.abs(d), dt / 30);
    } else if (this.kind === 'kar') this.snow = clamp01(this.snow + (dt / 70) * falling);
    else this.snow = Math.max(0, this.snow - (dt / 180) * (this.kind === 'yagmur' ? 1.6 : sunny));
    GROUND.wet = this.wet; GROUND.puddle = this.puddle; GROUND.snow = this.snow; GROUND.snowLine = line;
    GROUND.rain = rain; GROUND.snowfall = snowfall; GROUND.hour = this.hour;

    // --- Sun and moon ---
    const hour = this.indoor ? 12.6 : this.hour;
    this.solar(hour, DECL, this.sunPos);
    this.solar(hour + 11.2, 0.16, this.moonPos);
    const e = this.elevation;
    this.readKeys(e);
    const moonUp = smooth(-6, -10, e) * smooth(0.03, 0.16, this.moonPos.y);
    const night = e < -4;
    this.target.copy(night ? this.moonPos : this.sunPos);
    if (night && this.target.y < 0.12) this.target.y = 0.12;
    if (!night && this.target.y < 0.03) this.target.y = 0.03;
    this.target.normalize();
    // Shadows move in small steps; turning the light every frame would make their edges crawl.
    if (dt === 0 || L.dir.dot(this.target) < 0.9999985) L.dir.copy(this.target);

    if (night) L.sun.color.setRGB(0.56, 0.72, 1);
    else L.sun.color.setRGB(k.sun[0], k.sun[1], k.sun[2]);
    const direct = night ? moonUp * 0.62 : k.sunI;
    L.sun.intensity = direct * look.sun;

    // --- Indirect light. Clouds spread the sunlight: greyer, and brighter relative to the sun ---
    const g = look.grey, level = k.level * look.amb * (1 + 0.9 * g * k.night);
    L.scene.environmentIntensity = 0.8 * level;
    L.hemi.intensity = 0.5 * level;
    const greyAmb = (k.amb[0] + k.amb[1] + k.amb[2]) / 3 * 1.06;
    const aS = ATMO.uAmbSky.value, aG = ATMO.uAmbGnd.value, tint = ATMO.uSkyTint.value;
    for (let c = 0; c < 3; c++) {
      aS[c] = mixN(k.amb[c], greyAmb * (c === 2 ? 1.06 : c === 0 ? 0.95 : 1), g * 0.85);
      aG[c] = mixN(k.gnd[c], greyAmb * 0.62, g * 0.7);
      tint[c] = aS[c] / AMB[c];
    }
    L.hemi.color.setRGB((0.552 * aS[0]) / AMB[0], (0.716 * aS[1]) / AMB[1], aS[2] / AMB[2]);
    L.hemi.groundColor.setRGB((0.147 * aG[0]) / GND[0], (0.102 * aG[1]) / GND[1], (0.058 * aG[2]) / GND[2]);

    // --- Sky, fog and mirrored sky ---
    const S = L.sky, lum = k.hor[0] * 0.3 + k.hor[1] * 0.55 + k.hor[2] * 0.15, dim = look.sky;
    const hor = S.uHorizon.value, zen = S.uZenith.value;
    const greyHor = lum * 0.90 * dim, greyZen = lum * 0.70 * dim, soft = this.kind === 'acik' ? g : g * 0.94;
    hor.set(mixN(k.hor[0], greyHor * 0.97, soft), mixN(k.hor[1], greyHor, soft), mixN(k.hor[2], greyHor * 1.045, soft));
    zen.set(mixN(k.zen[0], greyZen * 0.95, soft), mixN(k.zen[1], greyZen, soft), mixN(k.zen[2], greyZen * 1.07, soft));
    S.uWarm.value.set(k.warm[0], k.warm[1], k.warm[2]);
    S.uGlow.value.set(k.warm[0], k.warm[1] * 1.033, k.warm[2] * 1.081).multiplyScalar((1 - g) * (e > -4 ? 1 : 0));
    S.uSkyP.value.set(k.haze * (1 - g * 0.85), k.disc * (1 - g), k.stars * (1 - g * 0.9), smooth(-3, -8, e) * (1 - g * 0.92));
    S.uCloudP.value.set(look.cover, look.opacity, Math.max(look.haze, 0.95 * this.thick));
    S.uSun.value.copy(this.sunPos);
    S.uMoon.value.copy(this.moonPos);
    // Clouds take the light of the sky around them; at low sun their lit side burns orange.
    const day = lum / 0.8, low = smooth(16, 2, e) * smooth(-9, -1, e) * (1 - g);
    S.uCloudLit.value.set(mixN(day, k.warm[0] * 0.95, low), mixN(0.985 * day, k.warm[1] * 0.95, low), mixN(0.96 * day, k.warm[2] * 1.15, low)).multiplyScalar(mixN(1, 0.86 * dim, g));
    S.uCloudDark.value.set(0.62 * day, 0.69 * day, 0.78 * day);
    if (g > 0) S.uCloudDark.value.multiplyScalar(mixN(1, 0.88 * dim, g));
    S.uCloudLit.value.multiplyScalar(1 - k.night * 0.35);

    const fog = L.scene.fog as THREE.FogExp2;
    fog.color.setRGB(hor.x, hor.y, hor.z, THREE.SRGBColorSpace);
    // The game sets the clear-day density of each map; the weather only adds to it.
    if (fog.density !== this.setFog) this.baseFog = fog.density;
    this.thick += ((this.murk && !this.indoor ? 1 : 0) - this.thick) * (1 - Math.exp(-dt / 6));
    fog.density = this.setFog = this.baseFog + look.fog + 0.012 * this.thick;

    // Thin air by day; early and late the light has to come a longer way through it.
    const hz = HAZE.uHaze.value, hc = HAZE.uHazeC.value, hs = HAZE.uHazeS.value, hd = HAZE.uHazeD.value, lowSun = smooth(26, 4, e) * smooth(-7, 0, e);
    hz[0] = (0.00012 + 0.0001 * lowSun) * (1 + 1.2 * g);
    hz[2] = night ? 0 : (0.10 + 0.22 * lowSun) * (1 - g) * smooth(-6, 1, e);
    hc[0] = mixN(0.84 + 0.10 * lowSun, 0.98, g); hc[1] = mixN(0.93, 0.99, g); hc[2] = mixN(1.05, 1.0, g);
    for (let c = 0; c < 3; c++) hs[c] = k.warm[c];
    hd[0] = this.sunPos.x; hd[1] = this.sunPos.y; hd[2] = this.sunPos.z;

    const rH = ATMO.uRefH.value, rZ = ATMO.uRefZ.value, rG = ATMO.uRefG.value, rS = ATMO.uRefSun.value;
    const inv = 1.25 / level, mirror = 0.55 * look.sun * (night ? moonUp * 0.12 : k.sunI / 3.7) / level, white = 0.25;
    const h = [hor.x, hor.y, hor.z], z = [zen.x, zen.y, zen.z];
    for (let c = 0; c < 3; c++) {
      rH[c] = Math.pow(h[c], 2.2) * inv;
      rZ[c] = Math.pow(mixN(z[c], lum * 0.95, white), 2.2) * inv;
      rG[c] = aG[c] * 0.42;
      rS[c] = k.warm[c] * mirror * 2.2;
    }
    const w = ATMO.uSunW.value;
    w[0] = L.dir.x; w[1] = L.dir.y; w[2] = L.dir.z;

    const wx = ATMO.uWx.value, wx2 = ATMO.uWx2.value;
    wx[0] = this.wet; wx[1] = this.puddle; wx[2] = this.snow; wx[3] = line;
    wx2[0] = rain; wx2[1] = this.clock % 1000;
    const unlit = clamp01(level * (0.64 + 0.36 * look.sun) + direct * 0.05), u = UNLIT.value;
    for (let c = 0; c < 3; c++) u[c] = k.level >= 1 && g < 0.01 ? 1 : Math.min(1, unlit * mixN(1, tint[c], 0.6));
    wx2[2] = smooth(3, -5, e);

    for (let c = 0; c < 3; c++) {
      WATER_LIGHT.uLit.value[c] = Math.min(1.1, h[c] / HOR[c]) * mixN(1, 0.9, g);
      WATER_LIGHT.uFogC.value[c] = h[c];
      WATER_LIGHT.uSkyZ.value[c] = z[c];
      WATER_LIGHT.uSunC.value[c] = k.sun[c] / KEYS[5].sun[c] * (L.sun.intensity / 3.7);
    }
    WATER_LIGHT.uFogA.value[0] = look.fog + 0.012 * this.thick;
    WATER_LIGHT.uFogA.value[1] = clamp01(look.haze * 1.4);

    this.precipitation.update(this.clock, dt, this.indoor ? 0 : rain, this.indoor ? 0 : snowfall, u, L.scene);
  }
}
