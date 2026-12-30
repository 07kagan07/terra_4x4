import * as THREE from 'three';
import { TREAD_PRINT_GLSL } from '../vehicles/treads';
import { registerWeather } from './atmosphere';
import type { GroundTextures } from './groundLayers';

/**
 * One ground shader for every terrain mesh in the game, so the proving ground, its deformable
 * trenches, the open-world chunks and the near-field patch all look like the same material.
 *
 * Every variant only supplies a different vertex adapter that fills:
 *   vWA = concrete, dirt, grass, mud      vWB = sand, rock, snow, litter
 *   vGX = wetness, ice, berm, bog      vGT = texture-space position (m), vGW = world position
 */
export type GroundKind = 'proving' | 'soil' | 'chunk' | 'near' | 'mid' | 'rock';

/** Texture space repeats every TEX_PERIOD metres, so chunk-local coordinates stay seamless and
 *  precise even 20 km from the origin. Every UV scale below times this must be an integer. */
export const TEX_PERIOD = 320;

/** Streamed roads end here (m); beyond lies only the lower backdrop. */
export const FAR_CUT = 1240;

export interface NearUniforms {
  uNO: { value: THREE.Vector2 };
  uNTex: { value: THREE.Vector2 };
  uNH: { value: THREE.Texture };
  uNA: { value: THREE.Texture };
  uNB: { value: THREE.Texture };
  uNX: { value: THREE.Texture };
  uTread: { value: THREE.Texture };
  /** Only where prints of single tyres are kept, see TREAD_PRINT_GLSL */
  uTreadAt?: { value: THREE.Texture };
  uPrint?: { value: THREE.Texture };
  /** xy = world centre of the near patch, z = half extent (0 disables the cut-out) */
  uNRect: { value: THREE.Vector3 };
  /** Fine displacement layer (see FineSoil) */
  uFD: { value: THREE.Texture };
  uPatch: { value: THREE.Vector2 };
  uPatchCut: { value: THREE.Vector3 };
}

export interface GroundMaterialOptions {
  tracks?: { texture: THREE.Texture; bounds: THREE.Vector4 };
  near?: NearUniforms;
  /** Textures of the mid ring ('mid') */
  mid?: Record<string, { value: unknown }>;
  /** xy = world centre; fragments further than FAR_CUT from it are dropped (streamed roads) */
  farCut?: THREE.Vector3;
  /** Picture of all tracks far around, see TrackMap ('near' and 'mid') */
  trackMap?: THREE.Texture;
  /** GLSL condition on the world position `p` (xz): the moving patch only replaces the terrain mesh there */
  region?: string;
  /** GLSL that repaints `col` from the layer weights (`wA`, `wB`, `wRock`) and the world position `vGW` */
  look?: string;
  /** Instances ask for the ground where they stand, not where their shape was drawn */
  placed?: boolean;
  /** Full-resolution patch around the vehicle instead of the coarse grid ('near' and 'soil') */
  fine?: boolean;
  /** Fresh green grass of a rainy country instead of dry mountain grass */
  lush?: boolean | string;
}

/** Grid-based grounds ('near', 'soil'): heights, biomes and ruts come from textures, the mesh only carries cell indices. */
const GRID_HEIGHT = `
    uniform highp sampler2D uNH; uniform sampler2D uNA; uniform sampler2D uNB; uniform sampler2D uNX;
    uniform vec2 uNO; uniform vec2 uNTex;
    float nearH(ivec2 c) {
      vec2 h = texelFetch(uNH, (ivec2(uNO) + c) & (GN - 1), 0).rg;
      #ifdef G_WELD
        // The border runs into the next coarser ground without a step.
        float k = smoothstep(G_WELD, 0.975, max(abs(float(c.x) - GH), abs(float(c.y) - GH)) / GH);
        return mix(h.x, h.y - 0.02, k);
      #else
        return h.x;
      #endif
    }
    vec3 nearN(ivec2 c) {
      float l = nearH(max(c - ivec2(1, 0), ivec2(0))), r = nearH(min(c + ivec2(1, 0), ivec2(GN - 1)));
      float d = nearH(max(c - ivec2(0, 1), ivec2(0))), u = nearH(min(c + ivec2(0, 1), ivec2(GN - 1)));
      return normalize(vec3(l - r, 2.0 * NCELL, d - u));
    }`;
const GRID_DECL = `${GRID_HEIGHT}
    uniform highp sampler2D uFD; uniform vec2 uPatch;
    varying highp vec2 vFU;
    // A coarse vertex stands for a whole block of fine cells, so it takes their average.
    float coarseD(ivec2 c) {
      // The filter reaches into the neighbouring blocks, or a narrow berm would come out as a row of teeth.
      vec2 t = (mod(uNO, 256.0) + vec2(c)) * 4.0 + 0.5;
      const float e = 1.0 / 1024.0;
      float a = textureLod(uFD, (t + vec2(-0.5, -1.5)) * e, 0.0).r + textureLod(uFD, (t + vec2(1.5, -0.5)) * e, 0.0).r
        + textureLod(uFD, (t + vec2(-1.5, 0.5)) * e, 0.0).r + textureLod(uFD, (t + vec2(0.5, 1.5)) * e, 0.0).r;
      float b = textureLod(uFD, (t + vec2(-3.5, -1.5)) * e, 0.0).r + textureLod(uFD, (t + vec2(1.5, -3.5)) * e, 0.0).r
        + textureLod(uFD, (t + vec2(-1.5, 3.5)) * e, 0.0).r + textureLod(uFD, (t + vec2(3.5, 1.5)) * e, 0.0).r;
      return a * 0.14 + b * 0.11;
    }`;

const VERT_DECL: Record<GroundKind, string> = {
  proving: `attribute vec4 aBiomeA; attribute vec4 aBiomeB; attribute float aSnow;`,
  soil: GRID_DECL,
  chunk: `attribute vec4 aBiomeA; attribute vec4 aBiomeB; attribute vec2 aExtra;`,
  rock: '',
  near: GRID_DECL,
  mid: GRID_HEIGHT
};

const GRID_BODY = `
    vWA = nA; vWB = nB; vGX = vec4(nX.b, nX.r, 0.0, 0.0); vGAo = 1.0;
    vGT = vec3(uNTex.x + gridP.x * NCELL, transformed.y, uNTex.y + gridP.y * NCELL);`;
const VERT_BODY: Record<GroundKind, string> = {
  proving: `
    vWA = vec4(aBiomeA.x, aBiomeA.y - aBiomeB.z, aBiomeB.z, aBiomeA.z) * (1.0 - aSnow);
    vWB = vec4(aBiomeA.w * (1.0 - aSnow), aBiomeB.x * (1.0 - aSnow), aSnow, 0.0);
    vGX = vec4(aBiomeB.y, 0.0, 0.0, 0.0); vGAo = aBiomeB.w; vGT = position;`,
  soil: `
    vWA = nA; vWB = nB; vGX = vec4(nX.b, 0.0, 0.0, nX.a); vGAo = 1.0;
    vGT = vec3(uNTex.x + gridP.x * NCELL, transformed.y, uNTex.y + gridP.y * NCELL);`,
  chunk: `
    vWA = vec4(0.0, aBiomeA.xyz); vWB = vec4(aBiomeA.w, aBiomeB.x, aExtra.y, aExtra.x);
    vGX = vec4(aBiomeB.y, aBiomeB.z, 0.0, 0.0); vGAo = aBiomeB.w; vGT = position;`,
  rock: `
    vWA = vec4(0.0); vWB = vec4(0.0, 1.0, 0.0, 0.0); vGX = vec4(0.0); vGAo = 0.75 + 0.25 * objectNormal.y;
    vGT = position;
    #ifdef USE_INSTANCING
      vGT = mat3(instanceMatrix) * position;
    #endif`,
  near: GRID_BODY,
  mid: GRID_BODY
};

const FRAG_DECL = `
uniform sampler2DArray uGAlb; uniform sampler2DArray uGNrm;
varying vec4 vWA; varying vec4 vWB; varying vec4 vGX; varying float vGAo;
varying vec3 vGT; varying vec3 vGW; varying vec3 vGN;
#ifdef G_TRACKS
  uniform sampler2D uTrackMap; uniform vec4 uTrackBounds;
#endif
#ifdef G_NEAR
  uniform sampler2D uTread;
  ${TREAD_PRINT_GLSL}
#endif
#if defined(G_CUT) || defined(G_FARTRK)
  uniform vec3 uNRect;
#endif
#ifdef G_FARTRK
  uniform sampler2D uTrk;
#endif
#ifdef G_GRID
  uniform highp sampler2D uFD; uniform vec3 uPatchCut;
  varying highp vec2 vFU;
#endif
#ifdef G_FAR
  uniform vec3 uFarCut;
#endif
vec3 gAccC; vec2 gAccN; float gAccR; float gAccH; float gTot; vec3 gWall; vec3 gLast; float gFar; float gVast; float gLod;
vec3 gNormal; float gRough; float gAO; float gWetAO;

// Weak layers are dropped (and the rest rescaled below), and with distance the detail tiling and the normal map are
// not fetched at all: this shader covers most of the screen, so every skipped fetch counts on integrated GPUs.
void gLayer(float li, float w, vec2 uv, vec2 dx, vec2 dy, float rough, float relief) {
  w -= 0.11;
  if (w <= 0.0) return;
  vec3 c = vec3(0.0), n = vec3(0.5);
  if (gFar < 0.97) {
    c = textureGrad(uGAlb, vec3(uv, li), dx, dy).rgb;
    n = textureGrad(uGNrm, vec3(uv, li), dx, dy).xyz;
  }
  // A second, much larger tiling takes over with distance and hides the repeat.
  if (gFar > 0.03) {
    vec3 f = textureLod(uGAlb, vec3(uv.yx * 0.125, li), gLod).rgb;
    if (gVast > 0.05) f = mix(f, textureLod(uGAlb, vec3(uv * 0.0625, li), gLod - 0.7).rgb, gVast * 0.6);
    c = mix(c, f, smoothstep(0.03, 0.97, gFar));
    n.z = mix(n.z, 0.5, gFar);
  }
  // The higher surface wins, so stones stick out of mud and grass closes over soil instead of fading into each other.
  float k = w * exp2(n.z * 8.0);
  gLast = vec3(n.xy * 2.0 - 1.0, k);
  // Hollows are a little rougher than what sticks out and gets rubbed.
  rough += (0.5 - n.z) * 0.16;
  gAccC += c * k; gAccN += (n.xy * 2.0 - 1.0) * relief * k; gAccR += rough * k; gAccH += n.z * k; gTot += k;
}
`;

const FRAG_MAIN = `
{
  #ifdef G_CUT
    vec2 cutD = abs(vGW.xz - uNRect.xy);
    if (max(cutD.x, cutD.y) < uNRect.z && inRegion(vGW.xz)) discard;
  #endif
  #if defined(G_REGION) && defined(G_NEAR)
    if (!inRegion(vGW.xz)) discard;
  #endif
  #ifdef G_FAR
    if (distance(vGW.xz, uFarCut.xy) > ${FAR_CUT.toFixed(1)}) discard;
  #endif
  #if defined(G_GRID) && !defined(G_FINE)
    // The full-resolution patch is drawn here instead.
    vec2 cutP = abs(vGW.xz - uPatchCut.xy);
    if (max(cutP.x, cutP.y) < uPatchCut.z) discard;
  #endif
  vec3 gx = dFdx(vGT); vec3 gy = dFdy(vGT);
  float gPix = max(length(gx.xz), length(gy.xz));
  float camD = length(vViewPosition);
  gVast = smoothstep(90.0, 420.0, camD);
  gFar = smoothstep(6.0, 90.0, camD);
  gFar = 1.0 - (1.0 - gFar) * (1.0 - gFar);
  // Mip level of the large tiling: 0.3 cycles/m * 1/8 * 1024 texels, isotropic between the two footprint axes.
  gLod = max(0.0, log2(38.0 * sqrt(max(1e-8, length(gx) * length(gy))) + 1e-6));
  gAccC = vec3(0.0); gAccN = vec2(0.0); gAccR = 0.0; gAccH = 0.0; gTot = 1e-5; gWall = vec3(0.0);
  vec3 baseN = normalize(vGN);
  float dig = 0.0;
  #ifdef G_GRID
    // Ruts and berms are shaded from the fine layer, so they stay crisp even where the mesh under them is coarse.
    dig = textureLod(uFD, vFU, 0.0).r;
    if (camD < 60.0) {
      const float e = 0.85 / 1024.0;
      vec2 slope = vec2(textureLod(uFD, vFU + vec2(e, 0.0), 0.0).r - textureLod(uFD, vFU - vec2(e, 0.0), 0.0).r,
                        textureLod(uFD, vFU + vec2(0.0, e), 0.0).r - textureLod(uFD, vFU - vec2(0.0, e), 0.0).r) / (2.0 * 0.85 * NCELL * 0.25);
      baseN = normalize(vec3(baseN.x - slope.x * baseN.y, baseN.y, baseN.z - slope.y * baseN.y));
    }
  #endif
  vec2 trk = vec2(0.0);
  #ifdef G_FARTRK
  {
    // The picture wraps around, so it ends before the far side would show up again.
    vec2 rd = abs(vGW.xz - uNRect.xy);
    float seen = 1.0 - smoothstep(135.0, 165.0, max(rd.x, rd.y));
    if (seen > 0.0) {
      vec2 tUV = vGW.xz / 384.0;
      trk = texture2D(uTrk, tUV).rg * seen;
      #ifndef G_GRID
        dig = -trk.g * 0.5;
        if (trk.g > 0.01 && camD < 90.0) {
          const float te = 1.0 / 2048.0;
          vec2 slope = (vec2(texture2D(uTrk, tUV + vec2(te, 0.0)).g, texture2D(uTrk, tUV + vec2(0.0, te)).g) - vec2(texture2D(uTrk, tUV - vec2(te, 0.0)).g, texture2D(uTrk, tUV - vec2(0.0, te)).g)) * (0.5 / 0.375) * seen;
          baseN = normalize(vec3(baseN.x + slope.x * baseN.y, baseN.y, baseN.z + slope.y * baseN.y));
        }
      #endif
    }
  }
  #endif
  // Fresh snow above the snow line lies on everything that is not too steep, thinner where tyres have dug.
  float fresh = 0.0;
  #ifdef WX_ON
  if (uWx.z > 0.002) {
    fresh = smoothstep(-60.0, 60.0, vGW.y - uWx.w);
    if (fresh > 0.0) fresh *= smoothstep(0.0, 0.5, uWx.z * 1.5 - wxNoise(vGW.xz * 0.7) - clamp(-dig * 5.0, 0.0, 0.7) - vGX.x * 0.8) * smoothstep(0.60, 0.80, normalize(vGN).y);
  }
  #endif
  vec4 wA = vWA * (1.0 - fresh), wB = vec4(vWB.xy * (1.0 - fresh), max(vWB.z, fresh), vWB.w * (1.0 - fresh));
  float steep = smoothstep(0.24, 0.46, 1.0 - normalize(vGN).y) * (1.0 - wB.z);
  float soft = 1.0 - steep * 0.9;
  vec2 p = vGT.xz;

  gLayer(0.0, wA.x, p * 0.25, gx.xz * 0.25, gy.xz * 0.25, 0.86, 0.6);
  gLayer(1.0, wA.y * soft, p * 0.4, gx.xz * 0.4, gy.xz * 0.4, 0.95, 1.0);
  gLayer(2.0, wA.z * soft, p * 0.4, gx.xz * 0.4, gy.xz * 0.4, 0.92, 0.9);
  gLayer(3.0, wA.w, p * 0.45, gx.xz * 0.45, gy.xz * 0.45, 0.80, 1.0);
  gLayer(4.0, wB.x * soft, p * 0.3, gx.xz * 0.3, gy.xz * 0.3, 0.94, 0.9);
  float wRock = max(wB.y, steep * 0.95);
  if (wRock > 0.015) {
    vec3 an = abs(baseN);
    if (an.y > 0.62) gLayer(5.0, wRock, p * 0.2, gx.xz * 0.2, gy.xz * 0.2, 0.88, 1.0);
    // On walls the relief lies in the plane of the wall, not on the ground.
    else if (an.x > an.z) { gLast = vec3(0.0); gLayer(5.0, wRock, vGT.zy * 0.2, gx.zy * 0.2, gy.zy * 0.2, 0.88, 0.0); gWall = vec3(0.0, gLast.y, gLast.x) * gLast.z; }
    else { gLast = vec3(0.0); gLayer(5.0, wRock, vGT.xy * 0.2, gx.xy * 0.2, gy.xy * 0.2, 0.88, 0.0); gWall = vec3(gLast.xy, 0.0) * gLast.z; }
  }
  gLayer(6.0, wB.z, p * 0.25, gx.xz * 0.25, gy.xz * 0.25, 0.70, 0.8);
  gLayer(7.0, wB.w * soft, p * 0.4, gx.xz * 0.4, gy.xz * 0.4, 0.94, 0.9);

  float inv = 1.0 / gTot;
  vec3 col = gAccC * inv; vec2 bump = gAccN * inv; gWall *= inv; gRough = gAccR * inv; float gH = gAccH * inv;
  //LOOK

  // Broad tonal variation, reusing the height channel at two very low frequencies.
  float m1 = textureLod(uGNrm, vec3(p * 0.0125, 1.0), 4.0).z;
  float m2 = textureLod(uGNrm, vec3(p.yx * 0.003125, 3.0), 3.0).z;
  col *= 0.86 + 0.20 * m1 * (1.0 - gVast * 0.7) + 0.14 * m2;

  #ifdef G_LUSH
    col *= mix(vec3(1.0), vec3(0.50, 0.90, 0.50), clamp(wA.z * 1.3 + wB.w * 0.6, 0.0, 1.0) * (G_LUSH));
  #endif

  float wet = clamp(vGX.x, 0.0, 1.0), carved = clamp(-dig * 6.0, 0.0, 1.0), berm = clamp(dig * 11.0, 0.0, 1.0), bog = clamp(vGX.w, 0.0, 1.0);
  float snowW = clamp(wB.z, 0.0, 1.0);
  // Rain soaks everything but snow; tarmac darkens less than soil.
  float soak = 0.0;
  #ifdef WX_ON
  soak = uWx.x * (1.0 - snowW);
  wet = clamp(max(wet, soak * 0.85), 0.0, 1.0);
  #endif
  // Pressed or heaped mud is squeezed wet.
  wet = clamp(wet + smoothstep(0.25, 0.5, wet) * (carved * 0.42 + berm * 0.2), 0.0, 1.0);
  float smear = 0.0, sheen = 0.0, print = 0.0, lug = 0.65;

  #ifdef G_TRACKS
    vec2 tUV = (vGW.xz - uTrackBounds.xy) * uTrackBounds.zw;
    if (all(greaterThan(tUV, vec2(0.0))) && all(lessThan(tUV, vec2(1.0)))) {
      vec3 tr = textureLod(uTrackMap, tUV, 0.0).rgb;
      if (tr.r > 0.03) {
        bump += vec2(tr.r - textureLod(uTrackMap, tUV + vec2(0.0011, 0.0), 0.0).r, tr.r - textureLod(uTrackMap, tUV + vec2(0.0, 0.0011), 0.0).r) * 1.6;
        col *= 1.0 - tr.r * mix(0.40, 0.14, max(wA.x, snowW));
      }
      smear = tr.g; sheen = tr.b;
    }
  #endif
  #ifdef G_NEAR
    vec2 trUV = vGW.xz * ${(1 / 48).toFixed(9)};
    vec2 tr = texture2D(uTread, trUV).rg;
    float rub = tr.r;
    if (max(tr.r, tr.g) > 0.02) {
      vec3 pr = camD < 45.0 ? treadPrint(vGW.xz, gPix) : vec3(0.65, 0.0, 0.0);
      print = tr.r; lug = pr.x;
      rub *= mix(0.25, 1.25, pr.x); tr.g *= mix(0.3, 1.0, pr.x);
      bump += pr.yz * tr.r * 1.1; col *= 1.0 - rub * 0.36;
    }
    smear = tr.g;
    // Tracks from further back lost their tread pattern, but not their colour.
    col *= 1.0 - max(0.0, trk.r * 0.34 - tr.r * 0.34);
  #elif defined(G_FARTRK)
    // Without the walls of the rut there is no shadow in it from here, so it is a little darker instead.
    col *= 1.0 - trk.r * 0.34 - min(0.22, trk.g * 1.4);
    col *= mix(vec3(1.0), vec3(0.84, 0.93, 1.02), trk.r * snowW);
  #endif
  #ifdef G_WELD
    // Shows only through hairline gaps between road ribbons, so it has to look like tarmac.
    col *= mix(1.0, 0.34, wA.x);
  #endif

  // Bog crust breaks into black muck where it has been carved.
  col = mix(col, vec3(0.045, 0.050, 0.022) * (0.6 + gH), bog * (1.0 - min(1.0, carved * 1.4)) * 0.6);
  col *= 1.0 - carved * mix(0.42, 0.10, snowW);
  col *= mix(vec3(1.0), vec3(0.80, 0.90, 1.0), carved * snowW);
  col *= 1.0 + berm * 0.16 * (1.0 - snowW);
  col = mix(col, vec3(0.060, 0.038, 0.021), clamp(smear * (0.85 - wA.w * 0.6), 0.0, 0.88));

  // Water only collects in the low parts of the surface: patchy gloss instead of a sheet of ice.
  float pool = wet * smoothstep(0.62, 0.24, gH + berm * 0.3 - carved * 0.35);
  col *= 1.0 - wet * 0.38;
  gRough = mix(gRough, 0.55, wet * 0.6);
  gRough = mix(gRough, 0.24, clamp(pool + sheen * 0.35, 0.0, 1.0));
  col *= 1.0 - soak * wA.x * 0.34;
  gRough = mix(gRough, 0.36, soak * wA.x * 0.8);
  // A print stays readable in wet mud: water lies where the lugs pressed, the ribs between stand up drier.
  bump *= 1.0 - pool * mix(0.8, 0.25, clamp(print * 1.5, 0.0, 1.0));
  float ridge = clamp(print * 1.5, 0.0, 1.0) * (1.0 - lug) * clamp(smear + wet, 0.0, 1.0);
  col *= 1.0 + ridge * 0.9; gRough = mix(gRough, 0.72, ridge * 0.8);
  // Standing water: fills ruts first, then the hollows of the ground.
  float pud = 0.0; vec2 ring = vec2(0.0);
  #ifdef WX_ON
  if (uWx.y > 0.01 && camD < 140.0 && vGN.y > 0.95) {
    float level = wxNoise(vGW.xz * 0.24 + bump * 0.05) * 0.68 + mix(gH, 0.38, wA.x * 0.8) * 0.32 + berm * 0.5 - carved * 0.45;
    pud = smoothstep(0.0, 0.055, uWx.y * (0.41 + wA.x * 0.03) - level) * smoothstep(0.955, 0.992, normalize(vGN).y) * (1.0 - snowW) * (1.0 - steep);
    if (pud > 0.01) {
      col = mix(col, mix(vec3(0.062, 0.044, 0.028), col * 0.55, 0.35 + wA.x * 0.6), pud * 0.85);
      gRough = mix(gRough, 0.05, pud);
      bump *= 1.0 - pud;
      baseN = normalize(mix(baseN, vec3(0.0, 1.0, 0.0), pud * 0.9));
      if (uWx2.x * uWx2.w > 0.01 && camD < 22.0) ring = wxRipples(vGW.xz, uWx2.y) * 0.2 * pud * (1.0 - camD / 22.0);
    }
  }
  #endif
  // Trodden snow is bluish and firm; bare ice is dark blue glass with white cracks, bubbles and wind-blown snow on it.
  float iceV = clamp(vGX.y, 0.0, 1.0);
  if (iceV > 0.01) {
    float crust = min(1.0, iceV * 2.2);
    col *= mix(vec3(1.0), vec3(0.72, 0.84, 0.96), crust * snowW);
    gRough = mix(gRough, 0.52, crust * 0.6);
    float bare = smoothstep(0.44, 0.60, iceV + (gH - 0.5) * 0.10) * (1.0 - fresh * 0.9);
    if (bare > 0.01) {
      vec3 iN = abs(normalize(vGN));
      vec2 q = iN.y > 0.6 ? vGW.xz : iN.x > iN.z ? vGW.zy * vec2(0.6, 1.6) : vGW.xy * vec2(0.6, 1.6);
      float a = wxNoise(q * 0.11), b = wxNoise(q * 0.42 + a * 3.0), c = wxNoise(q * 1.7 + b * 2.0);
      float near = 1.0 - smoothstep(25.0, 130.0, camD);
      // Cracks: long, nearly straight lines in three directions that come and go
      float crack = 0.0;
      for (int i = 0; i < 3; i++) {
        float fi = float(i), an = 0.4 + fi * 1.17; vec2 d = vec2(cos(an), sin(an));
        float l = dot(q, d) * (0.085 + fi * 0.045) + (wxNoise(q * 0.13 + fi * 9.1) - 0.5) * 1.1 + (c - 0.5) * 0.035;
        float w = 0.006 + 0.012 * smoothstep(0.4, 0.9, wxNoise(q * 0.21 - fi * 5.3)) + camD * 0.00016;
        crack = max(crack, (1.0 - smoothstep(w * 0.35, w, abs(fract(l) - 0.5))) * smoothstep(0.30, 0.62, wxNoise(q * 0.075 + fi * 3.7)) * (1.0 - fi * 0.22));
      }
      vec3 iceC = mix(vec3(0.045, 0.15, 0.23), vec3(0.17, 0.38, 0.48), a * 0.6 + c * 0.4);
      iceC = mix(iceC, vec3(0.50, 0.68, 0.76), smoothstep(0.60, 0.80, b) * 0.7 + (1.0 - iN.y) * 0.35);
      iceC = mix(iceC, vec3(0.74, 0.84, 0.90), crack * mix(0.35, 0.8, near));
      col = mix(col, iceC, bare);
      gRough = mix(gRough, 0.21 + crack * 0.3 + min(0.4, (1.0 - iN.y) * 2.5), bare);
      bump *= 1.0 - bare * 0.85;
    }
  }
  bump *= 1.0 - smoothstep(45.0, 160.0, camD);
  gWall *= (1.0 - smoothstep(45.0, 160.0, camD)) * (1.0 - snowW);

  gNormal = normalize(baseN + (vec3(bump.x + ring.x, 0.0, bump.y + ring.y) + gWall) * 0.95);
  gAO = vGAo * mix(1.0, 0.62 + 0.38 * smoothstep(0.05, 0.55, gH), 1.0 - gFar) * (1.0 - carved * 0.35);
  gAO = mix(gAO, 1.0, pud);
  gWetAO = max(vGX.x, 0.0) * (1.0 - pud);
  diffuseColor.rgb = col;
}
`;

export function createGroundMaterial(
  kind: GroundKind,
  tex: GroundTextures,
  opts: GroundMaterialOptions = {}
): THREE.MeshStandardMaterial {
  const grid = kind === 'near' || kind === 'soil', mid = kind === 'mid';
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  const defines: Record<string, string> = {};
  if (opts.tracks) defines.G_TRACKS = '';
  if (opts.farCut) defines.G_FAR = '';
  if (kind === 'near') { defines.G_NEAR = ''; defines.G_WELD = '0.86'; }
  if (mid) { defines.G_WELD = '0.86'; defines.NCELL = '0.75'; }
  if (mid || grid) { const n = mid ? 512 : 256; defines.GN = String(n); defines.GH = ((n - 1) / 2).toFixed(1); }
  if (mid || (!grid && opts.near)) defines.G_CUT = '';
  if (opts.region) defines.G_REGION = '';
  if (opts.lush) defines.G_LUSH = typeof opts.lush === 'string' ? opts.lush : '1.0';
  if (opts.trackMap) defines.G_FARTRK = '';
  if (grid) { defines.G_GRID = ''; defines.NCELL = kind === 'near' ? '0.1875' : (1 / 6).toFixed(9); }
  if (opts.fine) { defines.G_FINE = ''; defines.FINE_N = '160'; }
  mat.defines = { ...mat.defines, ...defines };
  const key = `ground-${kind}-${Object.keys(defines).join('')}${opts.lush ?? ''}${opts.look ?? ''}${opts.region ?? ''}${opts.placed ? 'placed' : ''}`;
  mat.customProgramCacheKey = () => key;
  mat.userData.fineVariant = () => createGroundMaterial(kind, tex, { ...opts, fine: true });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uGAlb = { value: tex.albedo };
    shader.uniforms.uGNrm = { value: tex.normal };
    if (opts.tracks) {
      shader.uniforms.uTrackMap = { value: opts.tracks.texture };
      shader.uniforms.uTrackBounds = { value: opts.tracks.bounds };
    }
    if (opts.near) Object.assign(shader.uniforms, opts.near);
    if (opts.mid) Object.assign(shader.uniforms, opts.mid);
    if (opts.trackMap) shader.uniforms.uTrk = { value: opts.trackMap };
    if (opts.farCut) shader.uniforms.uFarCut = { value: opts.farCut };

    let vs = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
      ${VERT_DECL[kind]}
      varying vec4 vWA; varying vec4 vWB; varying vec4 vGX; varying float vGAo;
      varying vec3 vGT; varying vec3 vGW; varying vec3 vGN;`
    );
    if (grid || mid) {
      // Tarmac is drawn by the road ribbon, so the open-world patch ducks just below it there.
      const duck = kind === 'near' || mid ? ' - nA.x * 0.09' : '';
      vs = vs
        .replace(
          '#include <beginnormal_vertex>',
          opts.fine
            ? `ivec2 fc = ivec2(position.xy), nc = ivec2(uPatch) + (fc >> 2);
          vec2 fr = vec2(fc & 3) * 0.25, gridP = uPatch + position.xy * 0.25;
          // Same two triangles per coarse cell as the coarse mesh, so both meet without a crack.
          bool lo = fr.x + fr.y <= 1.0;
          vec3 bw = lo ? vec3(1.0 - fr.x - fr.y, fr.x, fr.y) : vec3(fr.x + fr.y - 1.0, 1.0 - fr.y, 1.0 - fr.x);
          ivec2 c0 = lo ? nc : nc + 1, c1 = nc + ivec2(1, 0), c2 = nc + ivec2(0, 1);
          ivec2 t0 = (ivec2(uNO) + c0) & 255, t1 = (ivec2(uNO) + c1) & 255, t2 = (ivec2(uNO) + c2) & 255;
          vec4 nA = texelFetch(uNA, t0, 0) * bw.x + texelFetch(uNA, t1, 0) * bw.y + texelFetch(uNA, t2, 0) * bw.z;
          vec4 nB = texelFetch(uNB, t0, 0) * bw.x + texelFetch(uNB, t1, 0) * bw.y + texelFetch(uNB, t2, 0) * bw.z;
          vec4 nX = texelFetch(uNX, t0, 0) * bw.x + texelFetch(uNX, t1, 0) * bw.y + texelFetch(uNX, t2, 0) * bw.z;
          float nh = nearH(c0) * bw.x + nearH(c1) * bw.y + nearH(c2) * bw.z;
          bool rim = fc.x == 0 || fc.y == 0 || fc.x == FINE_N || fc.y == FINE_N;
          nh += rim ? coarseD(c0) * bw.x + coarseD(c1) * bw.y + coarseD(c2) * bw.z
            : texelFetch(uFD, ((ivec2(uNO) + ivec2(uPatch)) * 4 + fc) & 1023, 0).r;
          vec3 objectNormal = normalize(nearN(c0) * bw.x + nearN(c1) * bw.y + nearN(c2) * bw.z);`
            : `ivec2 nc = ivec2(position.xy);
          vec2 gridP = position.xy;
          ivec2 nt = (ivec2(uNO) + nc) & (GN - 1);
          vec4 nA = texelFetch(uNA, nt, 0); vec4 nB = texelFetch(uNB, nt, 0); vec4 nX = texelFetch(uNX, nt, 0);
          float nh = nearH(nc)${mid ? '' : ' + coarseD(nc)'};
          vec3 objectNormal = nearN(nc);`
        )
        .replace(
          '#include <begin_vertex>',
          `vec3 transformed = vec3(gridP.x * NCELL, nh${duck}, gridP.y * NCELL);
          ${mid ? '' : 'vFU = ((mod(uNO, 256.0) + gridP) * 4.0 + 0.5) / 1024.0;'}`
        );
    }
    shader.vertexShader = vs.replace(
      '#include <worldpos_vertex>',
      `#include <worldpos_vertex>
      ${VERT_BODY[kind]}
      vGW = (modelMatrix * vec4(transformed, 1.0)).xyz;
      vGN = objectNormal;
      #ifdef USE_INSTANCING
        ${opts.placed ? 'vGW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;' : ''}
        vGN = normalize(mat3(instanceMatrix) * (objectNormal / vec3(dot(instanceMatrix[0], instanceMatrix[0]), dot(instanceMatrix[1], instanceMatrix[1]), dot(instanceMatrix[2], instanceMatrix[2]))));
      #endif`
    );

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nbool inRegion(vec2 p) { return ${opts.region ?? 'true'}; }\n${FRAG_DECL}`)
      .replace('#include <map_fragment>', opts.look ? FRAG_MAIN.replace('//LOOK', opts.look) : FRAG_MAIN)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      .replace(
        '#include <normal_fragment_maps>',
        'normal = normalize((viewMatrix * vec4(gNormal, 0.0)).xyz);'
      )
      .replace(
        '#include <aomap_fragment>',
        'reflectedLight.indirectDiffuse *= gAO; reflectedLight.indirectSpecular *= gAO * (1.0 - min(gWetAO, 1.0) * 0.5); reflectedLight.directDiffuse *= mix(1.0, gAO, 0.4);'
      );
  };
  return registerWeather(mat);
}

/** The same ground, drawn as the full-resolution patch around the vehicle. */
export function fineVariant(m: THREE.Material): THREE.Material {
  return (m.userData.fineVariant as () => THREE.Material)();
}
