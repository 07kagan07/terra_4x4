import * as THREE from 'three';

/**
 * Light and weather values shared by every shader. The arrays are handed to three.js by reference (typed arrays are
 * not cloned with the uniforms), so writing here reaches all materials without touching or recompiling any of them.
 */
const arr = (...v: number[]): { value: Float32Array } => ({ value: new Float32Array(v) });
export const ATMO = {
  /** Diffuse light from the ground and from the sky */
  uAmbGnd: arr(0.26, 0.24, 0.21),
  uAmbSky: arr(0.36, 0.45, 0.62),
  /** Mirrored sky: horizon, zenith, ground (linear) and the glow around the sun */
  uRefH: arr(0.65, 0.80, 0.93),
  uRefZ: arr(0.06, 0.18, 0.60),
  uRefG: arr(0.19, 0.15, 0.11),
  uRefSun: arr(1, 0.88, 0.7),
  uSunW: arr(0, 1, 0),
  /** wetness, puddle level, snow cover, snow line (m) */
  uWx: arr(0, 0, 0, 1e6),
  /** rain on the ground, time (s), lamps lit in houses (0 day .. 1 night), ripples on/off */
  uWx2: arr(0, 0, 0, 1),
  /** Truck paint and glass: tint of their built-in daytime sky (see truckMaterials) */
  uSkyTint: arr(1, 1, 1)
};

/**
 * Air between the eye and the land. uHaze: extinction per metre, its height scale (1/m), strength of the glow towards the sun, 0;
 * uHazeC: tint of thin haze against the horizon colour, uHazeS: colour added towards the sun. Display colours, like the fog.
 */
export const HAZE = { uHaze: arr(0.00013, 1 / 480, 0.2, 0), uHazeC: arr(0.86, 0.94, 1.03), uHazeS: arr(1, 0.9, 0.74), uHazeD: arr(0, 1, 0) };

/** `to` = world vector from the eye to the point. Haze is thicker down in the valleys than on the peaks above them. */
export const HAZE_GLSL = /* glsl */ `
uniform vec4 uHaze; uniform vec3 uHazeC; uniform vec3 uHazeS; uniform vec3 uHazeD;
vec3 airHaze(vec3 c, vec3 to, float density, vec3 fogC) {
  float d2 = dot(to, to), d = sqrt(d2), h = clamp(to.y * uHaze.y, -2.0, 8.0);
  float air = abs(h) < 0.02 ? 1.0 : (1.0 - exp(-h)) / h, f = 1.0 - exp(-density * density * d2 - uHaze.x * d * air);
  float s = max(dot(to, uHazeD) / max(d, 0.01), 0.0); s *= s; s *= s;
  return mix(c, mix(fogC * uHazeC, fogC, f) + uHazeS * (s * s * uHaze.z), f);
}`;

/** Light level for unlit things such as dust, spray and rain. */
export const UNLIT = arr(1, 1, 1);

const PARS = /* glsl */ `
uniform vec3 uAmbGnd; uniform vec3 uAmbSky; uniform vec3 uRefH; uniform vec3 uRefZ; uniform vec3 uRefG;
uniform vec3 uRefSun; uniform vec3 uSunW; uniform vec4 uWx; uniform vec4 uWx2; uniform vec3 uSkyTint;
vec3 skyMirror(vec3 viewDir, vec3 normal, float rough) {
  vec3 r = inverseTransformDirection(normalize(mix(reflect(-viewDir, normal), normal, rough * rough)), viewMatrix);
  float w = 0.02 + rough * 0.35;
  vec3 c = mix(uRefH, uRefZ, 1.0 - exp(-max(r.y, 0.0) * 4.2));
  c = mix(uRefG, c, smoothstep(-w, w, r.y));
  return c + uRefSun * pow(max(dot(r, uSunW), 0.0), mix(90.0, 7.0, min(1.0, rough * 1.6)));
}
float wxHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float wxNoise(vec2 p) {
  vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wxHash(i), wxHash(i + vec2(1.0, 0.0)), f.x), mix(wxHash(i + vec2(0.0, 1.0)), wxHash(i + 1.0), f.x), f.y);
}
// Rings of falling drops: slope of the water surface
vec2 wxRipples(vec2 p, float t) {
  vec2 s = vec2(0.0);
  for (int k = 0; k < 2; k++) {
    vec2 q = p * (k == 0 ? 4.3 : 6.1) + float(k) * 7.7, c = floor(q);
    float h = wxHash(c), a = fract(t * 1.25 + h * 9.0), h2 = wxHash(c + floor(t * 1.25 + h * 9.0) + 3.1);
    if (h2 > uWx2.x) continue;
    vec2 d = q - c - 0.5 - (vec2(h2 / max(uWx2.x, 0.05), h) - 0.5) * 0.45; float l = length(d);
    s += d / max(l, 0.02) * sin((l - a * 0.45) * 42.0) * smoothstep(0.09, 0.0, abs(l - a * 0.45)) * (1.0 - a);
  }
  return s;
}
`;

/**
 * Wetness and snow on ordinary objects (roads, walls, trees). WX_SURF opts a material in; WX_ROAD adds puddles, WX_LEAF
 * keeps some green under the snow, WX_OWN_SNOW leaves the snow to the material.
 * `wxP` is the world position, `wxN` the world normal.
 */
const SURFACE = /* glsl */ `
#if defined( WX_SURF ) && defined( WX_ON )
if (uWx.x + uWx.z > 0.002) {
  vec3 wxN = inverseTransformDirection(normal, viewMatrix);
  vec3 wxP = cameraPosition - (vec4(vViewPosition, 0.0) * viewMatrix).xyz;
  float wxUp = smoothstep(-0.2, 0.75, wxN.y), wxW = uWx.x * (0.35 + 0.65 * wxUp);
  diffuseColor.rgb *= 1.0 - 0.42 * wxW;
  #ifdef WX_LEAF
    // Under a grey sky wet needles look dull, not emerald.
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1))) * vec3(1.02, 1.0, 0.86), 0.18 * uWx.x);
  #endif
  #ifdef WX_ROAD
    float wxD = length(vViewPosition);
    roughnessFactor = mix(roughnessFactor, 0.34, wxW * 0.9);
    float wxPud = 0.0;
    if (uWx.y > 0.01 && wxN.y > 0.975) {
    float wxL = wxNoise(wxP.xz * 0.23) * 0.74 + 0.13 + 0.13 * sin(wxP.x * 1.9 + 2.0 * sin(wxP.z * 1.3)) * sin(wxP.z * 2.3);
    wxPud = smoothstep(0.0, 0.10, uWx.y * 0.52 - wxL + 0.06) * smoothstep(0.985, 0.996, wxN.y + 0.004) * (1.0 - smoothstep(60.0, 160.0, wxD) * 0.6);
    }
    diffuseColor.rgb *= 1.0 - 0.45 * wxPud;
    roughnessFactor = mix(roughnessFactor, 0.05, wxPud);
    vec3 wxF = vec3(0.0, 1.0, 0.0);
    if (wxPud > 0.02 && uWx2.x * uWx2.w > 0.01 && wxD < 22.0) { vec2 wr = wxRipples(wxP.xz, uWx2.y) * (1.0 - wxD / 22.0); wxF = normalize(vec3(wr.x * 0.22, 1.0, wr.y * 0.22)); }
    normal = normalize(mix(normal, (viewMatrix * vec4(wxF, 0.0)).xyz, max(wxPud, wxW * 0.35)));
  #else
    roughnessFactor = mix(roughnessFactor, 0.45, wxW * 0.5 * step(0.5, roughnessFactor));
  #endif
  #ifndef WX_OWN_SNOW
  if (uWx.z > 0.002) {
    float wxS = uWx.z * smoothstep(-60.0, 60.0, wxP.y - uWx.w) * smoothstep(0.35, 0.75, wxN.y + (wxNoise(wxP.xz * 1.7) - 0.5) * 0.5);
    #ifdef WX_LEAF
      wxS *= 0.25 + 0.5 * wxNoise(wxP.xz * 2.1 + wxP.y * 2.7);
    #endif
    #ifdef WX_ROAD
      wxS *= 0.55 + 0.45 * wxNoise(wxP.xz * 0.6);
    #endif
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.84, 0.90), wxS);
    roughnessFactor = mix(roughnessFactor, 0.78, wxS);
  }
  #endif
}
#endif
`;

const surfaces = new Set<THREE.Material>();

/** Registers a material whose shader has extra code under WX_ON. */
export function registerWeather<T extends THREE.Material>(mat: T): T {
  surfaces.add(mat);
  mat.addEventListener('dispose', () => surfaces.delete(mat));
  return mat;
}

type Program = { isReady(): boolean };
/** One material needs a program of its own for each way it is drawn */
const drawnAs = (o: THREE.Object3D): string => { const i = o as THREE.InstancedMesh; return i.isInstancedMesh ? (i.instanceColor ? 'tinted' : 'many') : 'one'; };

/**
 * Rain and snow code costs time even when switched off by a uniform (larger shaders run narrower on integrated GPUs),
 * so it lives in a second set of programs. They are compiled on the driver's threads, a few at a time, once the dry
 * ones are done, without delaying the start. A change of weather swaps finished programs only, one material per frame.
 */
export class WeatherPrograms {
  /** Compiling stalls the picture, so it waits until the driver is in the garage or has shown interest in the weather. */
  allowed = false;
  private wet = false;
  private readonly todo: THREE.Material[] = [];
  private readonly hosts: THREE.Object3D[] = [];
  private readonly other = new WeakMap<THREE.Material, Map<string, Program>>();
  private readonly running: Program[] = [];

  private set(m: THREE.Material, on: boolean): void {
    if (on === (m.defines !== undefined && 'WX_ON' in m.defines)) return;
    if (on) m.defines = { ...m.defines, WX_ON: '' };
    else delete m.defines!.WX_ON;
    m.needsUpdate = true;
  }

  /** On a wet day a newly loaded map starts with its wet programs. Call before compiling the scene. */
  prepare(): void {
    if (this.wet) for (const m of surfaces) if (!this.other.has(m)) this.set(m, true);
  }

  /** Lists the materials of `scene` whose wet program is still missing. */
  collect(scene: THREE.Scene): void {
    this.hosts.length = 0;
    const seen = new Set<string>();
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (!m || Array.isArray(m) || !surfaces.has(m)) return;
      const as = drawnAs(o), key = m.uuid + as;
      if (seen.has(key) || this.other.get(m)?.has(as)) return;
      seen.add(key);
      this.hosts.push(o);
    });
    // The ground fills the screen, so it goes first.
    this.hosts.sort((a, b) => this.rank(a) - this.rank(b));
  }

  private rank(o: THREE.Object3D): number {
    return ((o as THREE.Mesh).material as THREE.Material).userData.fineVariant ? 0 : 1;
  }

  /** Starts at most one compile; `compile` returns the program of the object's material. */
  compileNext(compile: (host: THREE.Object3D) => Program | undefined): void {
    for (let i = this.running.length - 1; i >= 0; i--) if (this.running[i].isReady()) this.running.splice(i, 1);
    // Two at a time in the background; more once it is already raining.
    if (!this.allowed && !this.wet) return;
    if (this.hosts.length === 0 || this.running.length >= (this.wet ? 6 : 2)) return;
    const o = this.hosts.shift()!, m = (o as THREE.Mesh).material as THREE.Material, kids = o.children;
    if (!surfaces.has(m)) return;
    const now = m.defines !== undefined && 'WX_ON' in m.defines;
    this.set(m, true);
    o.children = [];
    const program = compile(o);
    o.children = kids;
    if (program) {
      const all = this.other.get(m) ?? new Map<string, Program>();
      this.other.set(m, all.set(drawnAs(o), program));
      this.running.push(program);
    }
    this.set(m, now);
  }

  /** `wanted`: the ground is wet or snowy. */
  update(wanted: boolean): void {
    if (wanted !== this.wet) {
      this.wet = wanted;
      this.todo.length = 0;
      for (const m of surfaces) this.todo.push(m);
    }
    const m = this.todo.pop();
    if (!m || !surfaces.has(m)) return;
    const p = this.other.get(m);
    const waits = this.hosts.some((o) => (o as THREE.Mesh).material === m);
    if (!wanted || (!waits && (p ? [...p.values()].every((q) => q.isReady()) : this.hosts.length === 0))) this.set(m, wanted);
    else this.todo.unshift(m);
  }
}

/** Makes a standard material react to rain and snow. */
export function weatherSurface<T extends THREE.Material>(mat: T, kind?: 'road' | 'leaf' | 'conifer'): T {
  mat.defines = { ...mat.defines, WX_SURF: '', ...(kind === 'road' ? { WX_ROAD: '' } : kind === 'leaf' ? { WX_LEAF: '' } : kind === 'conifer' ? { WX_LEAF: '', WX_OWN_SNOW: '' } : null) };
  return registerWeather(mat);
}

/** Lights a random share of the windows after dark. Windows are the bluish parts of the facade texture. */
export function litWindows(sh: { vertexShader: string; fragmentShader: string }, cells: string, share: number): void {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vHouse;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHouse = floor(instanceMatrix[3].xz * 0.5) * 0.37;');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vHouse;')
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
    if (uWx2.z > 0.01) {
      float wh = wxHash(mod(floor(${cells}) + vHouse, 977.0) + 0.5);
      float on = step(wh, ${share.toFixed(2)}) * smoothstep(0.012, 0.045, sampledDiffuseColor.b - sampledDiffuseColor.r);
      totalEmissiveRadiance += mix(vec3(1.0, 0.62, 0.28), vec3(0.85, 0.88, 1.0), step(0.8, fract(wh * 57.0))) * on * uWx2.z * (0.35 + 0.8 * fract(wh * 91.0));
    }`);
}

/** Filmic curve, a little brighter, with open shadows and calmer greens than plain ACES. */
const TONE = `vec3 CustomToneMapping(vec3 c) {
  vec3 a = ACESFilmicToneMapping(c * 1.14);
  return pow(max(mix(vec3(dot(a, vec3(0.2126, 0.7152, 0.0722))), a, 0.90), vec3(0.0)), vec3(0.94));
}`;

/** Call before any material compiles. */
export function installAtmosphere(): void {
  const chunks = THREE.ShaderChunk as Record<string, string>;
  if (chunks.lights_physical_pars_fragment.includes('uAmbGnd')) return;
  for (const lib of [THREE.ShaderLib.standard, THREE.ShaderLib.physical]) Object.assign(lib.uniforms, ATMO);
  for (const lib of Object.values(THREE.ShaderLib)) if (lib.uniforms.fogColor) Object.assign(lib.uniforms, HAZE);
  chunks.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogV;\n#endif';
  chunks.fog_vertex = '#ifdef USE_FOG\n vFogV = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;\n#endif';
  chunks.fog_pars_fragment = `#ifdef USE_FOG\n uniform vec3 fogColor; uniform float fogDensity; varying vec3 vFogV;\n${HAZE_GLSL}\n#endif`;
  chunks.fog_fragment = '#ifdef USE_FOG\n gl_FragColor.rgb = airHaze(gl_FragColor.rgb, vFogV, fogDensity, fogColor);\n#endif';
  chunks.tonemapping_pars_fragment = chunks.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }', TONE);
  if (!chunks.tonemapping_pars_fragment.includes(TONE)) console.warn('tone patch no longer applies');
  chunks.lights_physical_pars_fragment = PARS + chunks.lights_physical_pars_fragment;
  chunks.lights_physical_fragment = SURFACE + chunks.lights_physical_fragment;
}
