import { GROUND } from '../world/groundWetness';
import * as THREE from 'three';
import { VehicleSpec } from './specs';
import { CABIN_DEPTH_GLSL } from './truckMaterials';
import { CockpitLayout } from './truckCockpit';
import { amarokArt, amarokCluster, amarokRadio, artUv } from './amarokCockpit';

/**
 * Instrument cluster and centre display. The dial faces and the lamp symbols are painted once; needles and lamps are
 * drawn by the shader, so they stay sharp at any distance and moving them costs a uniform. Only the two small screens
 * are repainted, and only when a number on them changes.
 */

export const LAMP = { rearLock: 0, frontLock: 1, hdc: 2, fourByFour: 3, lights: 4, handbrake: 5, engine: 6, abs: 7, temp: 8, winch: 9 } as const;
const LAMPS = 10;

/** What the driver can read. Everything is optional but the basics, so older physics keeps working. */
export interface InstrumentReadings {
  rpm: number;
  speedKmh: number;
  gearText: string;
  /** Lever in S */
  sport: boolean;
  driveMode: string;
  manual: boolean;
  shifting: boolean;
  pitchDeg: number;
  rollDeg: number;
  tirePsi: number;
  boostBar: number;
  waterDepthM: number;
  coolantTempC: number | null;
}

const W = 1024;
const FACE_H = 376;
const H = 512;
const CX = [190, 834];
const CY = 196;
const DIAL_R = 160;
const LCD = [374, 96, 276, 208];
/** Lamp rows: above the display and below it, five each. */
const LAMP_X = 377;
const LAMP_CELL = 54;
const LAMP_Y = [30, 314];
/** Where the needle starts and how far it sweeps, clockwise from three o'clock, y down. */
const A0 = (145 * Math.PI) / 180;
const SWEEP = (250 * Math.PI) / 180;

const DYN_W = 768;
const DYN_H = 288;
const SCREEN = [288, 0, 480, 288];

const faces = new Map<string, THREE.CanvasTexture>();

function rpmMax(spec: VehicleSpec): number {
  return spec.redlineRpm > 5200 ? 8000 : 6000;
}
const speedMax = (spec: VehicleSpec): number => (spec.id === 'amarok' ? 240 : 200);

function lampIcon(g: CanvasRenderingContext2D, i: number, x: number, y: number, s: number): void {
  const COLORS = ['#ffb000', '#ffb000', '#39d667', '#39d667', '#4aa3ff', '#ff3b2f', '#ffb000', '#ffb000', '#ff3b2f', '#ffb000'];
  g.save();
  g.translate(x + s / 2, y + s / 2);
  g.scale(s / 100, s / 100);
  g.strokeStyle = g.fillStyle = COLORS[i];
  g.lineWidth = 7;
  g.lineJoin = g.lineCap = 'round';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const line = (...p: number[]): void => {
    g.beginPath();
    for (let q = 0; q < p.length; q += 2) g.lineTo(p[q], p[q + 1]);
    g.stroke();
  };
  const text = (t: string, px: number, ty = 0): void => {
    g.font = `bold ${px}px Arial, sans-serif`;
    g.fillText(t, 0, ty);
  };
  const axles = (front: boolean): void => {
    g.lineWidth = 6;
    line(0, -30, 0, 30);
    line(-22, -30, 22, -30);
    line(-22, 30, 22, 30);
    for (const [yy, on] of [[-30, front], [30, !front]] as Array<[number, boolean]>) {
      for (const sx of [-1, 1]) g.fillRect(sx * 30 - 6, yy - 13, 12, 26);
      if (on) {
        line(-11, yy - 11, 11, yy + 11);
        line(11, yy - 11, -11, yy + 11);
      }
    }
  };
  if (i === 0) axles(false);
  if (i === 1) axles(true);
  if (i === 2) {
    // Truck on a downhill
    line(-40, 2, 40, 34);
    g.save();
    g.rotate(0.38);
    g.beginPath();
    g.moveTo(-28, -4); g.lineTo(-28, -18); g.lineTo(-4, -18); g.lineTo(6, -34); g.lineTo(22, -34); g.lineTo(28, -4);
    g.closePath();
    g.fill();
    g.restore();
  }
  if (i === 3) { text('4×4', 48, 2); }
  if (i === 4) {
    g.beginPath();
    g.moveTo(-4, -24); g.quadraticCurveTo(-34, 0, -4, 24); g.closePath();
    g.stroke();
    for (const yy of [-22, 0, 22]) line(10, yy - 3, 36, yy + 5);
  }
  if (i === 5) {
    g.beginPath(); g.arc(0, 0, 25, 0, 7); g.stroke();
    for (const s2 of [-1, 1]) { g.beginPath(); g.arc(0, 0, 38, s2 < 0 ? 2.3 : -0.84, s2 < 0 ? 3.98 : 0.84); g.stroke(); }
    text('P', 34, 2);
  }
  if (i === 6) {
    line(-22, -12, -22, 20, -12, 20, -4, 28, 22, 28, 22, 16, 32, 16, 32, -4, 22, -4, 14, -12, -22, -12);
    line(-6, -12, -6, -24); line(-16, -24, 6, -24); line(-36, -6, -36, 16); line(-36, 5, -22, 5);
  }
  if (i === 7) {
    g.beginPath(); g.arc(0, 0, 27, 0, 7); g.stroke();
    for (const s2 of [-1, 1]) { g.beginPath(); g.arc(0, 0, 40, s2 < 0 ? 2.3 : -0.84, s2 < 0 ? 3.98 : 0.84); g.stroke(); }
    text('ABS', 23, 1);
  }
  if (i === 8) {
    line(0, -36, 0, 8); line(0, -30, 14, -30); line(0, -18, 14, -18); line(0, -6, 14, -6);
    g.beginPath(); g.arc(0, 14, 8, 0, 7); g.fill();
    for (const yy of [26, 38]) { g.beginPath(); for (let q = -34; q <= 34; q += 4) g.lineTo(q, yy + Math.sin(q * 0.28) * 4); g.stroke(); }
  }
  if (i === 9) {
    line(0, -38, 0, -14);
    g.beginPath(); g.arc(0, 8, 20, -Math.PI / 2, Math.PI * 0.95); g.stroke();
    line(-14, -38, 14, -38);
  }
  g.restore();
}

function faceTexture(spec: VehicleSpec): THREE.CanvasTexture {
  const hit = faces.get(spec.id);
  if (hit) return hit;
  const R = spec.id === 'ranger', A = spec.id === 'amarok';
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#07080a';
  g.fillRect(0, 0, W, FACE_H);
  g.fillStyle = '#000';
  g.fillRect(0, FACE_H, W, H - FACE_H);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const dial = (d: number, max: number, major: number, minor: number, label: (v: number) => string, redFrom: number, unit: string): void => {
    const x = CX[d];
    const q = g.createRadialGradient(x, CY, 30, x, CY, DIAL_R + 12);
    q.addColorStop(0, '#15181c');
    q.addColorStop(0.72, '#0b0d10');
    q.addColorStop(0.93, '#07090b');
    q.addColorStop(0.94, R ? '#46525e' : '#8d959d');
    q.addColorStop(0.985, R ? '#1b2027' : '#33383e');
    q.addColorStop(1, '#07080a');
    g.fillStyle = q;
    g.beginPath();
    g.arc(x, CY, DIAL_R + 12, 0, 7);
    g.fill();
    const at = (v: number): number => A0 + SWEEP * (v / max);
    if (redFrom < max) {
      g.strokeStyle = '#d9281c';
      g.lineWidth = 9;
      g.beginPath();
      g.arc(x, CY, DIAL_R - 11, at(redFrom), at(max));
      g.stroke();
    }
    for (let v = 0; v <= max + 1e-6; v += minor) {
      const M = Math.abs(v / major - Math.round(v / major)) < 1e-6;
      const a = at(v);
      g.strokeStyle = v >= redFrom ? '#ff4a3a' : M ? '#f2f5f7' : '#8f99a3';
      g.lineWidth = M ? 5.5 : 2.6;
      g.beginPath();
      g.moveTo(x + Math.cos(a) * (DIAL_R - 6), CY + Math.sin(a) * (DIAL_R - 6));
      g.lineTo(x + Math.cos(a) * (DIAL_R - (M ? 28 : 18)), CY + Math.sin(a) * (DIAL_R - (M ? 28 : 18)));
      g.stroke();
      if (!M) continue;
      const t = label(v);
      g.fillStyle = v >= redFrom ? '#ff6455' : '#f4f6f8';
      const dense = A && d === 1;
      g.font = `600 ${dense ? 23 : t.length > 2 ? 31 : 37}px "Segoe UI", Arial, sans-serif`;
      const rr = DIAL_R - (dense ? 47 : t.length > 2 ? 56 : 51);
      g.fillText(t, x + Math.cos(a) * rr, CY + Math.sin(a) * rr + 2);
    }
    g.fillStyle = '#aab3bc';
    g.font = '600 21px "Segoe UI", Arial, sans-serif';
    g.fillText(unit, x, CY + 92);
  };
  const rm = rpmMax(spec);
  dial(0, rm, 1000, 250, (v) => String(v / 1000), spec.redlineRpm - 100, '×1000 d/dk');
  const sm = speedMax(spec);
  dial(1, sm, 20, 5, (v) => (A ? v > 0 : v % 40 === 0) ? String(v) : '', 1e9, 'km/sa');
  // Recess for the display
  g.fillStyle = '#020303';
  g.beginPath();
  g.roundRect(LCD[0] - 5, LCD[1] - 5, LCD[2] + 10, LCD[3] + 10, 10);
  g.fill();
  g.strokeStyle = '#23292f';
  g.lineWidth = 2;
  g.stroke();
  for (let i = 0; i < LAMPS; i++) lampIcon(g, i, i * 102 + 3, FACE_H + 20, 96);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.userData.shared = true;
  faces.set(spec.id, t);
  return t;
}

const VERT = /* glsl */ `
  attribute float aKind;
  varying vec2 vP;
  varying float vKind;
  void main() {
    vP = uv;
    vKind = aKind;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    ${CABIN_DEPTH_GLSL}
  }
`;

const f1 = (v: number): string => v.toFixed(4);
const FRAG = /* glsl */ `
  uniform sampler2D uFace;
  uniform sampler2D uDyn;
  uniform sampler2D uArt;
  uniform vec2 uNeedle;
  uniform vec4 uLampA, uLampB;
  uniform vec2 uLampC;
  uniform float uDay, uGlow;
  uniform vec3 uTint, uNeedleCol;
  varying vec2 vP;
  varying float vKind;

  float lamp(int i) {
    return i < 4 ? uLampA[i] : i < 8 ? uLampB[i - 4] : uLampC[i - 8];
  }
  vec3 needle(vec3 col, vec2 p, vec2 c, float t, float px) {
    vec2 d = p - c;
    float a = ${f1(A0)} + ${f1(SWEEP)} * t;
    vec2 n = vec2(cos(a), sin(a));
    float along = dot(d, n), side = abs(dot(d, vec2(-n.y, n.x)));
    float w = mix(5.2, 2.2, clamp(along / ${f1(DIAL_R)}, 0.0, 1.0));
    float body = smoothstep(px, -px, side - w) * smoothstep(-px, px, along + 26.0) * smoothstep(px, -px, along - ${f1(DIAL_R - 20)});
    // Soft shade on the face below the needle
    float sh = smoothstep(9.0, 0.0, abs(dot(d - vec2(3.0, 6.0), vec2(-n.y, n.x))) - w * 0.5) * step(0.0, along) * step(along, ${f1(DIAL_R - 24)});
    col *= 1.0 - 0.45 * sh;
    col = mix(col, uNeedleCol, body);
    float r = length(d);
    vec3 hub = mix(vec3(0.030), vec3(0.085), smoothstep(8.0, -14.0, d.y));
    return mix(col, hub, smoothstep(px, -px, r - 25.0));
  }
  void main() {
    vec3 col;
    if (vKind > 1.5) {
      // Prints lit from behind; the reading light is a lamp and shines
      vec4 art = texture2D(uArt, vP);
      if (art.a < 0.5) discard;
      col = art.rgb * (vKind > 2.5 ? 1.15 + 0.9 * uGlow : 0.75 + 0.55 * uGlow);
    } else if (vKind > 0.5) {
      col = texture2D(uDyn, vP).rgb * (0.85 + 0.35 * uGlow);
    } else {
      vec2 p = vP * vec2(${W}.0, ${FACE_H}.0);
      float px = max(0.75, 0.75 * length(vec2(dFdx(p.x), dFdy(p.y))));
      col = texture2D(uFace, vec2(vP.x, 1.0 - p.y / ${H}.0)).rgb;
      float lum = max(col.r, max(col.g, col.b));
      // By day the print is lit from outside, with the lamps on from behind
      col = mix(col * uDay, col * mix(vec3(1.0), uTint, step(col.r, col.b * 1.4)) * (0.35 + 1.05 * smoothstep(0.02, 0.4, lum)), uGlow);
      col = needle(col, p, vec2(${f1(CX[0])}, ${f1(CY)}), uNeedle.x, px);
      col = needle(col, p, vec2(${f1(CX[1])}, ${f1(CY)}), uNeedle.y, px);
      vec2 q = (p - vec2(${f1(LCD[0])}, ${f1(LCD[1])})) / vec2(${f1(LCD[2])}, ${f1(LCD[3])});
      vec3 lcd = texture2D(uDyn, vec2(q.x * ${f1(LCD[2] / DYN_W)}, 1.0 - q.y * ${f1(LCD[3] / DYN_H)})).rgb;
      if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) col = lcd * (0.85 + 0.35 * uGlow);
      // Warning lamps: a trace of the symbol is always visible, as behind real smoked glass
      float row = p.y < 200.0 ? 0.0 : 1.0;
      vec2 l = (p - vec2(${f1(LAMP_X)}, row < 0.5 ? ${f1(LAMP_Y[0])} : ${f1(LAMP_Y[1])})) / ${f1(LAMP_CELL)};
      float cell = floor(l.x);
      vec2 dx = dFdx(p) / ${f1(LAMP_CELL)} * 96.0 / vec2(${W}.0, -${H}.0);
      vec2 dy = dFdy(p) / ${f1(LAMP_CELL)} * 96.0 / vec2(${W}.0, -${H}.0);
      if (l.y > 0.0 && l.y < 1.0 && cell >= 0.0 && cell < 5.0) {
        float i = cell + row * 5.0;
        vec2 t = vec2((i * 102.0 + 3.0 + fract(l.x) * 96.0) / ${W}.0, 1.0 - (${f1(FACE_H + 20)} + l.y * 96.0) / ${H}.0);
        vec3 ic = textureGrad(uFace, t, dx, dy).rgb;
        col += ic * (0.018 + 1.5 * lamp(int(i)));
      }
    }
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class CockpitInstruments {
  readonly mesh: THREE.Mesh;
  readonly lamps = new Float32Array(LAMPS);
  private readonly shown = new Float32Array(LAMPS);
  private readonly mat: THREE.ShaderMaterial;
  private readonly dyn: THREE.CanvasTexture;
  private readonly g: CanvasRenderingContext2D;
  private readonly state: Array<number | string> = [];
  private rpmShown = 0;
  private speedShown = 0;
  private sincePaint = 1;
  private readonly art: THREE.CanvasTexture | null = null;
  private clock = '';
  private clockTimer = 0;

  constructor(private readonly spec: VehicleSpec, L: CockpitLayout, cg: number) {
    const c = document.createElement('canvas');
    // The large head unit carries small print
    const fine = spec.id === 'amarok' ? 1.5 : 1;
    c.width = DYN_W * fine;
    c.height = DYN_H * fine;
    this.g = c.getContext('2d')!;
    this.g.scale(fine, fine);
    if (L.art) {
      this.art = new THREE.CanvasTexture(amarokArt());
      this.art.colorSpace = THREE.SRGBColorSpace;
      this.art.anisotropy = 8;
    }
    this.dyn = new THREE.CanvasTexture(c);
    this.dyn.colorSpace = THREE.SRGBColorSpace;
    this.dyn.anisotropy = 4;
    const R = spec.id === 'ranger';
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uFace: { value: faceTexture(spec) },
        uDyn: { value: this.dyn },
        uArt: { value: this.art },
        uNeedle: { value: new THREE.Vector2() },
        uLampA: { value: new THREE.Vector4() },
        uLampB: { value: new THREE.Vector4() },
        uLampC: { value: new THREE.Vector2() },
        uDay: { value: 0.62 },
        uGlow: { value: 0 },
        uTint: { value: new THREE.Color(R ? 0xa8e4ff : 0xf1f4ff) },
        uNeedleCol: { value: new THREE.Color(R ? 0xff5a1e : 0xff2a17).multiplyScalar(R ? 1.15 : 1.1) }
      }
    });

    // Both faces in one mesh: the cluster (kind 0) and the centre display (kind 1), turned towards the driver
    const pos: number[] = [];
    const uv: number[] = [];
    const kind: number[] = [];
    const m = new THREE.Matrix4();
    const v = new THREE.Vector3();
    const add = (p: { at: [number, number, number]; tilt: number; w: number; h: number }, k: number, off: number, r: [number, number, number, number]): void => {
      m.makeRotationX(p.tilt).setPosition(p.at[0], p.at[1] - cg, p.at[2]);
      for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        v.set(-(a - 0.5) * p.w, (b - 0.5) * p.h, off).applyMatrix4(m);
        pos.push(v.x, v.y, v.z);
        uv.push(r[0] + (r[2] - r[0]) * a, r[1] + (r[3] - r[1]) * b);
        kind.push(k);
      }
    };
    add(L.cluster, 0, 0.002, [0, 1, 1, 0]);
    add(L.screen, 1, -0.0012, [SCREEN[0] / DYN_W, 0, 1, 1]);
    for (const a of L.art ?? []) add(a, a.lamp ? 3 : 2, 0, artUv(a.px));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
    geo.setIndex(Array.from({ length: kind.length / 4 }, (_, i) => [0, 1, 2, 0, 2, 3].map((q) => q + i * 4)).flat());
    this.mesh = new THREE.Mesh(geo, this.mat);
  }

  update(r: InstrumentReadings, lightsOn: boolean, dt: number): void {
    // Needles have a little inertia
    const k = 1 - Math.exp(-dt * 14);
    this.rpmShown += (r.rpm - this.rpmShown) * k;
    this.speedShown += (r.speedKmh - this.speedShown) * (1 - Math.exp(-dt * 10));
    const u = this.mat.uniforms;
    (u.uNeedle.value as THREE.Vector2).set(Math.min(1.02, this.rpmShown / rpmMax(this.spec)), Math.min(1.02, this.speedShown / speedMax(this.spec)));
    u.uGlow.value += ((lightsOn ? 1 : 0) - u.uGlow.value) * (1 - Math.exp(-dt * 8));
    const kl = 1 - Math.exp(-dt * 30);
    const s = this.shown;
    for (let i = 0; i < LAMPS; i++) s[i] += (this.lamps[i] - s[i]) * kl;
    (u.uLampA.value as THREE.Vector4).set(s[0], s[1], s[2], s[3]);
    (u.uLampB.value as THREE.Vector4).set(s[4], s[5], s[6], s[7]);
    (u.uLampC.value as THREE.Vector2).set(s[8], s[9]);

    this.sincePaint += dt;
    if (this.sincePaint < 0.12) return;
    this.clockTimer -= this.sincePaint;
    this.sincePaint = 0;
    if (this.clockTimer <= 0) {
      this.clockTimer = 1;
      const minutes = Math.floor(GROUND.hour * 60) % 1440;
      this.clock = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
    }
    if (!this.changed(r)) return;
    this.paint(r);
    this.dyn.needsUpdate = true;
  }

  private changed(r: InstrumentReadings): boolean {
    const s = this.state;
    let i = 0;
    let c = false;
    const put = (v: number | string): void => { if (s[i] !== v) { s[i] = v; c = true; } i++; };
    put(Math.round(r.speedKmh));
    put(r.gearText);
    put(r.driveMode);
    put(r.shifting ? 1 : 0);
    put(r.manual ? 2 : r.sport ? 1 : 0);
    put(Math.round(r.pitchDeg));
    put(Math.round(r.rollDeg));
    put(Math.round(r.tirePsi));
    put(Math.round(r.boostBar * 10));
    put(Math.round(r.waterDepthM * 20));
    put(r.coolantTempC === null ? -99 : Math.round(r.coolantTempC));
    put(this.clock);
    return c;
  }

  private paint(r: InstrumentReadings): void {
    const g = this.g;
    const R = this.spec.id === 'ranger';
    const accent = R ? '#7fd0f5' : '#e8ecf0';
    const F = (px: number, w = 600): string => `${w} ${px}px "Segoe UI", Arial, sans-serif`;
    g.textBaseline = 'middle';
    if (this.spec.id === 'amarok') {
      amarokCluster(g, r, this.clock, DYN_H);
      g.save();
      g.translate(SCREEN[0], 0);
      g.beginPath();
      g.rect(0, 0, SCREEN[2], SCREEN[3]);
      g.clip();
      amarokRadio(g, r, this.clock, SCREEN[2], SCREEN[3], this.spec.availableModes);
      g.restore();
      return;
    }
    // --- Between the dials ---
    g.fillStyle = '#05080b';
    g.fillRect(0, 0, 280, DYN_H);
    g.textAlign = 'left';
    g.fillStyle = accent;
    g.font = F(38, 700);
    g.fillText(r.driveMode, 14, 32);
    g.textAlign = 'right';
    g.fillStyle = '#93a0ac';
    g.font = F(25);
    g.fillText(r.coolantTempC === null ? this.clock : `${Math.round(r.coolantTempC)}°C`, 264, 33);
    g.fillStyle = '#1d262e';
    g.fillRect(12, 58, 252, 2);
    g.textAlign = 'center';
    g.fillStyle = r.shifting ? '#7b8791' : '#ffffff';
    g.font = F(104, 700);
    g.fillText(r.gearText, 86, 122);
    g.fillStyle = '#93a0ac';
    g.font = F(20);
    g.fillText(r.manual ? 'MANUEL' : r.sport ? 'SPORT' : 'OTOMATİK', 86, 188);
    g.fillStyle = '#ffffff';
    g.font = F(68, 600);
    g.fillText(String(Math.round(r.speedKmh)), 208, 118);
    g.fillStyle = '#93a0ac';
    g.font = F(20);
    g.fillText('km/sa', 208, 164);

    // --- Centre display: off-road page ---
    const [X, , SW, SH] = SCREEN;
    g.save();
    g.beginPath();
    g.rect(X, 0, SW, SH);
    g.clip();
    g.translate(X, 0);
    g.fillStyle = '#080d13';
    g.fillRect(0, 0, SW, SH);
    g.fillStyle = '#101922';
    g.fillRect(0, 0, SW, 40);
    g.textAlign = 'left';
    g.fillStyle = '#b9c4ce';
    g.font = F(22);
    g.fillText('Arazi', 14, 21);
    g.textAlign = 'right';
    g.fillText(this.clock, SW - 14, 21);
    const tilt = (x: number, deg: number, name: string, side: boolean): void => {
      const cy = 118;
      const col = Math.abs(deg) > 30 ? '#ff5b4a' : Math.abs(deg) > 20 ? '#ffb23e' : accent;
      g.strokeStyle = '#22303c';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(x, cy, 62, 0, 7);
      g.stroke();
      g.beginPath();
      g.moveTo(x - 74, cy); g.lineTo(x - 52, cy); g.moveTo(x + 52, cy); g.lineTo(x + 74, cy);
      g.stroke();
      g.save();
      g.translate(x, cy + 4);
      g.rotate((side ? -deg : deg) * (Math.PI / 180));
      g.fillStyle = col;
      g.beginPath();
      if (side) {
        // Nose to the right: positive pitch lifts it
        g.moveTo(-42, 8); g.lineTo(-42, -8); g.lineTo(-10, -8); g.lineTo(-6, -23); g.lineTo(12, -23); g.lineTo(23, -8); g.lineTo(42, -4); g.lineTo(42, 8);
      } else {
        g.moveTo(-26, 10); g.lineTo(-27, -8); g.lineTo(-19, -27); g.lineTo(19, -27); g.lineTo(27, -8); g.lineTo(26, 10);
      }
      g.closePath();
      g.fill();
      for (const w of side ? [-27, 27] : [-21, 21]) {
        g.beginPath();
        if (side) g.arc(w, 10, 9.5, 0, 7);
        else g.rect(w - 6, 6, 12, 15);
        g.fill();
      }
      g.restore();
      g.textAlign = 'center';
      g.fillStyle = '#eef3f7';
      g.font = F(28, 700);
      g.fillText(`${Math.abs(Math.round(deg))}°`, x, 202);
      g.fillStyle = '#7f8c98';
      g.font = F(18);
      g.fillText(name, x, 62 - 4 + 170);
    };
    tilt(100, r.pitchDeg, 'EĞİM', true);
    tilt(262, r.rollDeg, 'YATMA', false);
    const row = (y: number, name: string, val: string): void => {
      g.textAlign = 'left';
      g.fillStyle = '#7f8c98';
      g.font = F(18);
      g.fillText(name, 356, y);
      g.fillStyle = '#eef3f7';
      g.font = F(26, 700);
      g.fillText(val, 356, y + 26);
    };
    row(66, 'LASTİK', `${Math.round(r.tirePsi)} psi`);
    row(134, 'TURBO', `${Math.max(0, r.boostBar).toFixed(1)} bar`);
    row(202, 'SU', r.waterDepthM > 0.02 ? `${Math.round(r.waterDepthM * 100)} cm` : '—');
    g.fillStyle = '#101922';
    g.fillRect(0, 250, SW, 38);
    g.textAlign = 'center';
    g.font = F(21, 700);
    ['2H', '4A', '4H', '4L'].forEach((m2, i) => {
      if (!this.spec.availableModes.includes(m2 as '2H')) return;
      const on = m2 === r.driveMode;
      const x = 62 + i * 118;
      if (on) { g.fillStyle = R ? '#2a7ba3' : '#7d2620'; g.fillRect(x - 44, 253, 88, 32); }
      g.fillStyle = on ? '#fff' : '#6d7a86';
      g.fillText(m2, x, 270);
    });
    g.restore();
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
    this.dyn.dispose();
    this.art?.dispose();
  }
}
