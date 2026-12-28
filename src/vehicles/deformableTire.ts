import * as THREE from 'three';
import { VehicleSpec } from './specs';
import { mergeStaticChildrenByMaterial } from './meshBatcher';
import {
  TIRE_ARC_MAX_RAD,
  TIRE_ARC_SAMPLES,
  TireDeformationTelemetry
} from '../physics/tireContactTypes';

export interface TireShaderUniforms {
  uArcIndents: { value: Float32Array };
  /** Per arc angle: signed ground intrusion at the centre line, left and right tread edge (m) */
  uArc: { value: Float32Array };
  uSpinAngle: { value: number };
  uSidewallBulge: { value: number };
  uRimRadius: { value: number };
  uTireRadius: { value: number };
  uHalfWidth: { value: number };
  uMudCoat: { value: number };
}

export interface DeformableTireRig {
  /** Spinning assembly: GPU-deforming rubber tire + machined alloy rim + 6 chrome lug nuts + center cap + slotted brake rotor */
  spinGroup: THREE.Group;
  /** Non-spinning assembly: multi-piston brake caliper + pad carrier (attach to steering knuckle / rear axle hub!) */
  caliperGroup: THREE.Group;
  /** Direct reference to the deformable tire mesh & uniforms */
  tireMesh: THREE.Mesh;
  uniforms: TireShaderUniforms;
  /** Updates GPU shader uniforms every frame with zero heap allocations */
  updateDeformation: (spinAngle: number, telemetry: TireDeformationTelemetry, mudCoat?: number) => void;
}

interface TireTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

const cachedTireTextures = new Map<string, TireTextureSet>();
const cachedTireGeos = new Map<string, THREE.BufferGeometry>();
let cachedRotorTexture: THREE.CanvasTexture | null = null;

/**
 * Converts a grayscale heightfield canvas into a crisp tangent-space RGB normal map via Sobel gradients.
 */
function buildNormalMapFromHeight(heightCanvas: HTMLCanvasElement, strength: number): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const srcCtx = heightCanvas.getContext('2d')!;
  const srcData = srcCtx.getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d')!;
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  const sampleH = (x: number, y: number): number => {
    const wx = ((x % w) + w) % w; // tile seamlessly around circumference U
    const cy = Math.max(0, Math.min(h - 1, y));
    return srcData[(cy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sampleH(x - 1, y - 1);
      const t = sampleH(x, y - 1);
      const tr = sampleH(x + 1, y - 1);
      const l = sampleH(x - 1, y);
      const r = sampleH(x + 1, y);
      const bl = sampleH(x - 1, y + 1);
      const b = sampleH(x, y + 1);
      const br = sampleH(x + 1, y + 1);

      const dX = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dY = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dX * strength;
      let ny = dY * strength; // canvas Y down -> UV V up
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  const tex = new THREE.CanvasTexture(outCanvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates unified high-res Albedo, Tangent-Space Normal & Roughness maps for the full LatheGeometry tire:
 *  - Bottom canvas band (v = 0.00..0.28): +X sidewall (Left wheel outer face) — upright BFG KO2 raised white lettering + armor claws
 *  - Center canvas band (v = 0.28..0.72): Deep interlocking BFG All-Terrain T/A KO2 tread lugs, zigzag sipes & mud grooves
 *  - Top canvas band    (v = 0.72..1.00): -X sidewall (Right wheel outer face) — 180-deg oriented so it reads upright on Right wheels!
 */
function getSharedTireTextures(sizeLabel: string, blackout = false): TireTextureSet {
  const cacheKey = `${sizeLabel}-${blackout ? 'blk' : 'wht'}`;
  const existing = cachedTireTextures.get(cacheKey);
  if (existing) return existing;

  const W = 1024;
  const H = 1024;
  const albedoC = document.createElement('canvas');
  albedoC.width = W;
  albedoC.height = H;
  const ctx = albedoC.getContext('2d')!;

  const hW = 512;
  const hH = 512;
  const heightC = document.createElement('canvas');
  heightC.width = hW;
  heightC.height = hH;
  const hctx = heightC.getContext('2d')!;

  const roughC = document.createElement('canvas');
  roughC.width = 512;
  roughC.height = 512;
  const rctx = roughC.getContext('2d')!;

  // Base vulcanized dark charcoal rubber
  ctx.fillStyle = '#181b20';
  ctx.fillRect(0, 0, W, H);
  hctx.fillStyle = '#303030';
  hctx.fillRect(0, 0, hW, hH);
  rctx.fillStyle = '#d4d4d4'; // ~0.83 base matte rubber roughness
  rctx.fillRect(0, 0, 512, 512);

  // Subtle dusty groove background in tread band (canvasY: 280..744)
  const treadY0 = Math.round(H * 0.275);
  const treadY1 = Math.round(H * 0.725);
  const treadH = treadY1 - treadY0;

  ctx.fillStyle = '#14161a';
  ctx.fillRect(0, treadY0, W, treadH);
  // Subtle trail dust inside deep tread valleys
  const dustGrad = ctx.createLinearGradient(0, treadY0, 0, treadY1);
  dustGrad.addColorStop(0.0, 'rgba(84, 71, 56, 0.34)');
  dustGrad.addColorStop(0.18, 'rgba(66, 56, 45, 0.22)');
  dustGrad.addColorStop(0.5, 'rgba(54, 46, 38, 0.16)');
  dustGrad.addColorStop(0.82, 'rgba(66, 56, 45, 0.22)');
  dustGrad.addColorStop(1.0, 'rgba(84, 71, 56, 0.34)');
  ctx.fillStyle = dustGrad;
  ctx.fillRect(0, treadY0, W, treadH);

  hctx.fillStyle = '#141414'; // deep groove valleys
  hctx.fillRect(0, Math.round(hH * 0.275), hW, Math.round(hH * 0.45));
  rctx.fillStyle = '#efefef'; // rough dusty valleys
  rctx.fillRect(0, Math.round(512 * 0.275), 512, Math.round(512 * 0.45));

  // === AGGRESSIVE INTERLOCKING BFG KO2 ALL-TERRAIN TREAD BLOCKS (24 pitches around circumference) ===
  const pitches = 24;
  const pitchW = W / pitches;

  const drawLugPoly = (
    targetCtx: CanvasRenderingContext2D,
    pts: Array<[number, number]>,
    scale: number,
    fill: string
  ) => {
    targetCtx.fillStyle = fill;
    targetCtx.beginPath();
    pts.forEach(([x, y], i) => {
      if (i === 0) targetCtx.moveTo(x * scale, y * scale);
      else targetCtx.lineTo(x * scale, y * scale);
    });
    targetCtx.closePath();
    targetCtx.fill();
  };

  for (let i = -1; i <= pitches; i++) {
    const x0 = i * pitchW;
    const alt = i % 2 === 0;
    const sOff = alt ? 0 : pitchW * 0.14;

    // 1. Upper Shoulder Claw Lug (-X shoulder)
    const shTop: Array<[number, number]> = [
      [x0 + 3, treadY0 - 12],
      [x0 + pitchW * (alt ? 0.72 : 0.56), treadY0 - 12],
      [x0 + pitchW * (alt ? 0.66 : 0.52), treadY0 + treadH * 0.21],
      [x0 + 6, treadY0 + treadH * 0.23]
    ];
    // 2. Lower Shoulder Claw Lug (+X shoulder, staggered half pitch)
    const x0b = x0 + pitchW * 0.5;
    const shBot: Array<[number, number]> = [
      [x0b + 6, treadY1 - treadH * 0.23],
      [x0b + pitchW * (alt ? 0.56 : 0.72), treadY1 - treadH * 0.21],
      [x0b + pitchW * (alt ? 0.62 : 0.76), treadY1 + 12],
      [x0b + 3, treadY1 + 12]
    ];

    // 3. Upper Intermediate Interlocking Z-Lug
    const midTop: Array<[number, number]> = [
      [x0 + sOff + 5, treadY0 + treadH * 0.26],
      [x0 + sOff + pitchW * 0.76, treadY0 + treadH * 0.25],
      [x0 + sOff + pitchW * 0.88, treadY0 + treadH * 0.47],
      [x0 + sOff + pitchW * 0.16, treadY0 + treadH * 0.48]
    ];

    // 4. Lower Intermediate Interlocking Z-Lug
    const midBot: Array<[number, number]> = [
      [x0 + pitchW * 0.36 - sOff, treadY0 + treadH * 0.52],
      [x0 + pitchW * 1.08 - sOff, treadY0 + treadH * 0.53],
      [x0 + pitchW * 0.96 - sOff, treadY0 + treadH * 0.75],
      [x0 + pitchW * 0.22 - sOff, treadY0 + treadH * 0.74]
    ];

    for (const poly of [shTop, shBot, midTop, midBot]) {
      drawLugPoly(ctx, poly, 1, '#272b32');
      drawLugPoly(hctx, poly, 0.5, '#e8e8e8');
      drawLugPoly(rctx, poly, 0.5, '#bcbcbc');
    }

    // Crisp zigzag traction sipes cut across the tread blocks
    const drawSipe = (sx1: number, sy1: number, sx2: number, sy2: number) => {
      const mx = (sx1 + sx2) * 0.5 + 3;
      const my = (sy1 + sy2) * 0.5;
      for (const [c2, sc, col, lw] of [
        [ctx, 1, '#121418', 2.4] as const,
        [hctx, 0.5, '#424242', 1.6] as const
      ]) {
        c2.strokeStyle = col;
        c2.lineWidth = lw;
        c2.beginPath();
        c2.moveTo(sx1 * sc, sy1 * sc);
        c2.lineTo(mx * sc, my * sc);
        c2.lineTo(sx2 * sc, sy2 * sc);
        c2.stroke();
      }
    };
    drawSipe(x0 + 10, treadY0 + treadH * 0.11, x0 + pitchW * 0.56, treadY0 + treadH * 0.11);
    drawSipe(x0b + 10, treadY1 - treadH * 0.11, x0b + pitchW * 0.56, treadY1 - treadH * 0.11);
    drawSipe(x0 + sOff + 14, treadY0 + treadH * 0.36, x0 + sOff + pitchW * 0.72, treadY0 + treadH * 0.37);
    drawSipe(x0 + pitchW * 0.36 - sOff, treadY0 + treadH * 0.63, x0 + pitchW * 0.94 - sOff, treadY0 + treadH * 0.64);
  }

  // === SIDEWALL ARMOR BITE LUGS, MOLDED RIBS & RAISED WHITE BFG KO2 LETTERING ===
  const drawSidewallBand = (isTopBand: boolean) => {
    // Top band (canvasY 0..275): -X sidewall (Right wheel outer face -> rotate 180°!)
    // Bottom band (canvasY 748..1024): +X sidewall (Left wheel outer face -> upright!)
    const bandY0 = isTopBand ? 0 : treadY1;
    const bandH = isTopBand ? treadY0 : H - treadY1;
    const shoulderEdgeY = isTopBand ? treadY0 : treadY1;
    const towardRimSign = isTopBand ? -1 : 1;

    // 1. Molded sidewall concentric protector ribs
    for (const frac of [0.22, 0.32, 0.78, 0.86]) {
      const y = shoulderEdgeY + towardRimSign * bandH * frac;
      ctx.strokeStyle = '#242830';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();

      hctx.strokeStyle = '#808080';
      hctx.lineWidth = 2.5;
      hctx.beginPath();
      hctx.moveTo(0, y * 0.5);
      hctx.lineTo(hW, y * 0.5);
      hctx.stroke();
    }

    // 2. Aggressive KO2 CoreGard upper-sidewall triangular armor lugs radiating from shoulder!
    for (let i = 0; i < pitches; i++) {
      const x = i * pitchW;
      const lenFrac = i % 2 === 0 ? 0.28 : 0.21;
      const tipY = shoulderEdgeY + towardRimSign * bandH * lenFrac;
      const armorPoly: Array<[number, number]> = [
        [x + 4, shoulderEdgeY],
        [x + pitchW * 0.68, shoulderEdgeY],
        [x + pitchW * 0.52, tipY],
        [x + pitchW * 0.16, tipY]
      ];
      drawLugPoly(ctx, armorPoly, 1, '#262a31');
      drawLugPoly(hctx, armorPoly, 0.5, '#c4c4c4');
      drawLugPoly(rctx, armorPoly, 0.5, '#c4c4c4');
    }

    // 3. Subtle rubber sidewall dust weathering near tread shoulder
    const swDust = ctx.createLinearGradient(
      0,
      shoulderEdgeY,
      0,
      shoulderEdgeY + towardRimSign * bandH * 0.55
    );
    swDust.addColorStop(0.0, 'rgba(82, 70, 56, 0.36)');
    swDust.addColorStop(0.55, 'rgba(65, 56, 46, 0.12)');
    swDust.addColorStop(1.0, 'rgba(50, 44, 38, 0.0)');
    ctx.fillStyle = swDust;
    ctx.fillRect(0, bandY0, W, bandH);

    // 4. Crisp Raised White BFG ALL-TERRAIN T/A KO2 Sidewall Lettering!
    const textCenterY = shoulderEdgeY + towardRimSign * bandH * 0.54;

    const renderLetters = (
      targetCtx: CanvasRenderingContext2D,
      scale: number,
      fillStyle: string,
      strokeStyle: string
    ) => {
      targetCtx.save();
      if (isTopBand) {
        // Rotate 180 deg around band center so -X face reads upright & left-to-right!
        targetCtx.translate(W * 0.5 * scale, textCenterY * scale);
        targetCtx.rotate(Math.PI);
        targetCtx.translate(-W * 0.5 * scale, -textCenterY * scale);
      }

      targetCtx.textAlign = 'center';
      targetCtx.textBaseline = 'middle';
      targetCtx.fillStyle = fillStyle;
      targetCtx.strokeStyle = strokeStyle;
      targetCtx.lineWidth = 2.5 * scale;

      // Each legend gets half the circumference; shrink it when it would run into the other one.
      const fit = (str: string, px: number, fallback: string) => {
        const k = Math.min(1, (W * 0.45 * scale) / targetCtx.measureText(str).width);
        targetCtx.font = `900 ${Math.floor(px * scale * k)}px "Arial Black", ${fallback}, sans-serif`;
      };

      // First half-circumference: stealth blackout M/T lettering on 2017 Ranger vs raised white KO2 on Amarok
      targetCtx.font = `900 ${Math.round(34 * scale)}px "Arial Black", Impact, sans-serif`;
      const primaryStr = blackout ? 'MUD-TERRAIN  T/A  KM3' : 'BFG  ALL-TERRAIN  T/A  KO2';
      fit(primaryStr, 34, 'Impact');
      targetCtx.strokeText(primaryStr, W * 0.25 * scale, textCenterY * scale);
      targetCtx.fillText(primaryStr, W * 0.25 * scale, textCenterY * scale);

      // Opposite half-circumference: Tire size & rating
      targetCtx.font = `900 ${Math.round(30 * scale)}px "Arial Black", Arial, sans-serif`;
      const secondStr = blackout
        ? `${sizeLabel}   •   4X4 OFF-ROAD`
        : `${sizeLabel}   •   BAJA CHAMPION`;
      fit(secondStr, 30, 'Arial');
      targetCtx.strokeText(secondStr, W * 0.75 * scale, textCenterY * scale);
      targetCtx.fillText(secondStr, W * 0.75 * scale, textCenterY * scale);

      targetCtx.restore();
    };

    renderLetters(ctx, 1, blackout ? '#2b3038' : '#e6ebf2', blackout ? '#111317' : '#121519');
    renderLetters(hctx, 0.5, '#d6d6d6', '#282828');
    renderLetters(rctx, 0.5, blackout ? '#bcbcbc' : '#9e9e9e', '#d0d0d0');
  };

  drawSidewallBand(false);
  drawSidewallBand(true);

  const map = new THREE.CanvasTexture(albedoC);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = 4;

  const normalMap = buildNormalMapFromHeight(heightC, 2.8);

  const roughnessMap = new THREE.CanvasTexture(roughC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.ClampToEdgeWrapping;
  roughnessMap.anisotropy = 4;

  const set: TireTextureSet = { map, normalMap, roughnessMap };
  cachedTireTextures.set(cacheKey, set);
  return set;
}

/**
 * Procedural radial brushed-steel slotted & cross-drilled brake rotor face texture.
 */
function getSharedBrakeRotorTexture(): THREE.CanvasTexture {
  if (cachedRotorTexture) return cachedRotorTexture;
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  const cx = S / 2;
  const cy = S / 2;

  ctx.fillStyle = '#9aa3ae';
  ctx.fillRect(0, 0, S, S);

  // Fine brushed concentric steel wear rings
  for (let r = 46; r < 124; r += 3) {
    ctx.strokeStyle = r % 6 === 0 ? 'rgba(230,238,248,0.42)' : 'rgba(62,70,80,0.34)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Dark anodized central rotor hat
  ctx.fillStyle = '#252a32';
  ctx.beginPath();
  ctx.arc(cx, cy, 48, 0, Math.PI * 2);
  ctx.fill();

  // 8 performance diagonal brake gas slots + cross-drill holes
  ctx.strokeStyle = '#1e2228';
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 56, cy + Math.sin(a) * 56);
    ctx.lineTo(cx + Math.cos(a + 0.24) * 116, cy + Math.sin(a + 0.24) * 116);
    ctx.stroke();

    const ad = a + Math.PI / 8;
    ctx.fillStyle = '#171a20';
    for (const dr of [66, 86, 106]) {
      ctx.beginPath();
      ctx.arc(cx + Math.cos(ad) * dr, cy + Math.sin(ad) * dr, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cachedRotorTexture = tex;
  return tex;
}

/** Section of the carcass from the +X bead over the tread to the middle: texture v, share of sidewall height, x / halfW. */
const SECTION: Array<[number, number, number]> = [
  [0, -0.045, 0.78], [0.0526, 0.005, 0.87], [0.105, 0.2, 0.99], [0.158, 0.44, 1.055], [0.21, 0.68, 1.035],
  [0.25, 0.82, 0.985], [0.278, 0.9, 0.93], [0.318, 0.95, 0.84], [0.366, 0.985, 0.67], [0.379, 0.987, 0.63],
  [0.392, 0.99, 0.58], [0.44, 1, 0.32], [0.485, 1.003, 0.09], [0.5, 1.003, 0]
];

/** Height (0..1) of the moulded tread at a point of the unrolled tyre; same lug layout as the texture. */
function treadRelief(u: number, v: number, pitches: number): number {
  const block = (a: number, from: number, to: number) => {
    const f = a - Math.floor(a), e = 0.055;
    const s = (t: number) => Math.max(0, Math.min(1, t));
    return Math.min(s((f - from) / e + 0.5), s((to - f) / e + 0.5));
  };
  const p = u * pitches, alt = Math.floor(p) % 2 === 0;
  if (v < 0.373) return v > 0.255 ? block(p - 0.5, 0.05, alt ? 0.60 : 0.72) : 0;
  if (v > 0.627) return v < 0.745 ? block(p, 0.05, alt ? 0.70 : 0.56) : 0;
  if (Math.abs(v - 0.379) < 0.004 || Math.abs(v - 0.621) < 0.004) return 0.15; // groove between shoulder and centre blocks
  const off = alt ? 0 : 0.14;
  return v < 0.5 ? block(p + off, 0.3, 0.98) : block(p - off, 0.12, 0.84);
}

/**
 * Tyre carcass with moulded tread blocks. Seven vertices per tread pitch keep the lug edges sharp in the silhouette and
 * the flattened patch smooth. X = axle, -Y = down, +Z = forward.
 */
function buildMoldedTireGeometry(
  tireRadius: number,
  tireWidth: number,
  rimRadius: number,
  radialSegments = 168
): THREE.BufferGeometry {
  const geoKey = `${tireRadius.toFixed(4)}_${tireWidth.toFixed(4)}_${rimRadius.toFixed(4)}_${radialSegments}`;
  const cached = cachedTireGeos.get(geoKey);
  if (cached) return cached;

  const halfW = tireWidth * 0.5, swH = tireRadius - rimRadius, pitches = 24;
  const rings = [...SECTION, ...SECTION.slice(0, -1).reverse().map(([v, h, x]) => [1 - v, h, -x] as [number, number, number])];
  const n = rings.length, st = radialSegments + 1;
  const pos = new Float32Array(st * n * 3), uv = new Float32Array(st * n * 2);
  const idx: number[] = [];
  for (let i = 0; i < st; i++) {
    const u = i / radialSegments, a = u * Math.PI * 2;
    for (let j = 0; j < n; j++) {
      const [v, h, xs] = rings[j], o = i * n + j;
      let r = rimRadius + swH * h, x = xs * halfW;
      const relief = treadRelief(i === radialSegments ? 0 : u, v, pitches);
      if (v > 0.27 && v < 0.73) r += relief * 0.0125 - 0.0075;
      // Side biters run from the shoulder a little way down the sidewall.
      const biter = v > 0.2 && v < 0.3 ? 1 : v > 0.7 && v < 0.8 ? 1 : 0;
      if (biter) x += Math.sign(x) * relief * 0.007;
      pos[o * 3] = x;
      pos[o * 3 + 1] = Math.sin(a) * r;
      pos[o * 3 + 2] = Math.cos(a) * r;
      uv[o * 2] = u;
      uv[o * 2 + 1] = v;
      if (i < radialSegments && j < n - 1) idx.push(o, o + n, o + 1, o + 1, o + n, o + n + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // Weld the lighting across the UV seam.
  const N = geo.attributes.normal as THREE.BufferAttribute, t = new THREE.Vector3(), w = new THREE.Vector3();
  for (let j = 0; j < n; j++) {
    const e = radialSegments * n + j;
    t.fromBufferAttribute(N, j).add(w.fromBufferAttribute(N, e)).normalize();
    N.setXYZ(j, t.x, t.y, t.z);
    N.setXYZ(e, t.x, t.y, t.z);
  }
  // The bulging sidewall leaves the undeformed bounds.
  geo.computeBoundingSphere();
  geo.boundingSphere!.radius += 0.1;
  geo.userData.shared = true;
  cachedTireGeos.set(geoKey, geo);
  return geo;
}

/** Ground this far outside the tyre (m) counts as no contact. */
const FREE = -0.06;

/**
 * One deformation for the visible tyre and its shadow. The tread is cut back to the ground the physics found along the
 * arc (same Catmull-Rom curve as sampleArc), so it lies on the surface; everything below the shoulder is compressed
 * towards the rim and bulges sideways.
 */
const TIRE_DEFORM_COMMON_GLSL = `#include <common>
uniform vec3 uArc[13];
uniform float uSpinAngle;
uniform float uSidewallBulge;
uniform float uRimRadius;
uniform float uTireRadius;
uniform float uHalfWidth;

float tireSoft(float v, float e) { return 0.5 * (v + sqrt(v * v + e * e)); }

vec3 tireArc(float theta) {
  const float ARC_MAX = 1.1519173; // 66 deg
  float t = clamp((theta + ARC_MAX) / (2.0 * ARC_MAX), 0.0, 1.0) * 12.0;
  int i = min(int(t), 11);
  float f = t - float(i);
  vec3 p1 = uArc[i], p2 = uArc[i + 1], p0 = uArc[max(i - 1, 0)], p3 = uArc[min(i + 2, 12)];
  vec3 v = p1 + 0.5 * f * (p2 - p0 + f * (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3 + f * (3.0 * (p1 - p2) + p3 - p0)));
  return mix(v, vec3(-0.06), smoothstep(ARC_MAX, ARC_MAX + 0.12, abs(theta)));
}

// Ground intrusion at lateral position q (tread edges at +-1), a parabola through the three measured stations.
float tireIntrusion(vec3 a, float q) {
  return a.x + (a.y - a.z) * 0.5 * q + ((a.y + a.z) * 0.5 - a.x) * q * q;
}

vec3 deformTire(vec3 p, inout vec3 n) {
  float r = length(p.yz);
  if (r <= uRimRadius + 0.008) return p;
  float cS = cos(uSpinAngle), sS = sin(uSpinAngle);
  // Angle from straight down in the non-spinning wheel frame: + = forward
  float theta = atan(p.y * sS + p.z * cS, -(p.y * cS - p.z * sS));
  if (abs(theta) > 1.75) return p;
  float q = clamp(p.x / (uHalfWidth * 0.76), -1.3, 1.3);
  float room = uTireRadius - uRimRadius;
  float lim = room - 0.025;
  float d = min(tireIntrusion(tireArc(theta), q), lim);
  float dA = min(tireIntrusion(tireArc(theta - 0.2), q), lim);
  float dB = min(tireIntrusion(tireArc(theta + 0.2), q), lim);
  vec2 radial = p.yz / r;

  float rc = uTireRadius - d;
  float over = tireSoft(r - rc, 0.0035);
  float squash = tireSoft(d, 0.004) - 0.0002;
  float level = clamp((r - uRimRadius) / room, 0.0, 1.0);
  float side = min(r - squash * level, r - over);
  float tread = smoothstep(uTireRadius - 0.036, uTireRadius - 0.017, r);
  float free = smoothstep(uRimRadius + 0.008, uRimRadius + 0.03, r);
  float push = (r - mix(side, r - over, tread)) * free;
  vec3 o = p;
  o.yz -= radial * push;

  // The rubber pushed up has to go somewhere: the sidewall bulges, also a little ahead of and behind the patch.
  float near = max(squash, 0.36 * (max(dA, 0.0) + max(dB, 0.0)));
  float bell = sin(clamp((level - 0.06) / 0.90, 0.0, 1.0) * 3.14159265);
  float sideW = smoothstep(uHalfWidth * 0.62, uHalfWidth * 0.95, abs(p.x));
  float bulge = near * (0.40 + 0.34 * uSidewallBulge) * (0.35 * bell + 0.65 * bell * bell) * sideW;
  float grow = squash * 0.10 * tread * sideW; // the shoulders spread on the ground
  o.x += sign(p.x) * (bulge + grow);

  float touch = smoothstep(0.0, 0.006, push);
  float slope = clamp((dB - dA) / 0.4 / max(0.15, r), -0.8, 0.8);
  n.yz += vec2(radial.y, -radial.x) * slope * touch * max(level, 0.3);
  n.yz -= radial * cos(level * 3.14159265) * bulge * 5.0;
  n = normalize(n);
  return o;
}
`;

function bindTireDeformUniforms(
  shader: THREE.WebGLProgramParametersWithUniforms,
  uniforms: TireShaderUniforms
): void {
  shader.uniforms.uArc = uniforms.uArc;
  shader.uniforms.uSpinAngle = uniforms.uSpinAngle;
  shader.uniforms.uSidewallBulge = uniforms.uSidewallBulge;
  shader.uniforms.uRimRadius = uniforms.uRimRadius;
  shader.uniforms.uTireRadius = uniforms.uTireRadius;
  shader.uniforms.uHalfWidth = uniforms.uHalfWidth;
}

/**
 * Patches MeshStandardMaterial with our real-time GPU Vertex Deformation Shader:
 * see deformTire() above. The rim bead stays rigid; mud coating is painted in the fragment stage.
 */
function createDeformableTireMaterial(
  textures: TireTextureSet,
  uniforms: TireShaderUniforms
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.map,
    normalMap: textures.normalMap,
    normalScale: new THREE.Vector2(1.35, 1.35),
    roughnessMap: textures.roughnessMap,
    roughness: 0.92,
    metalness: 0.04
  });

  mat.customProgramCacheKey = () => 'terra-gpu-deformable-tire-v5';

  mat.onBeforeCompile = (shader) => {
    bindTireDeformUniforms(shader, uniforms);
    shader.uniforms.uMudCoat = uniforms.uMudCoat;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `${TIRE_DEFORM_COMMON_GLSL}
varying float vMudRadial;
varying float vMudLat;
varying vec2 vMudUv;
`
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <beginnormal_vertex>',
      `#include <beginnormal_vertex>
      vec3 tireDeformedPos = deformTire(position, objectNormal);
      `
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `vec3 transformed = tireDeformedPos;
      vMudRadial = clamp((length(position.yz) - uRimRadius) / max(0.015, uTireRadius - uRimRadius), 0.0, 1.0);
      vMudLat = clamp(abs(position.x) / max(0.01, uHalfWidth), 0.0, 1.1);
      vMudUv = uv;`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
uniform float uMudCoat;
varying float vMudRadial;
varying float vMudLat;
varying vec2 vMudUv;

float mudPeriodicNoise(vec2 uv) {
  float a = uv.x * 6.2831853;
  float ca = cos(a);
  float sa = sin(a);
  float v = uv.y;
  float n1 = sin(a * 5.0 + v * 14.0) * cos(a * 3.0 - v * 11.0);
  float n2 = sin(a * 11.0 - v * 26.0 + ca * 2.4) * cos(a * 7.0 + v * 19.0 + sa * 2.1);
  float n3 = sin(a * 23.0 + v * 42.0 - sa * 3.2) * cos(a * 17.0 - v * 35.0 + ca * 2.8);
  return clamp(0.5 + 0.28 * n1 + 0.16 * n2 + 0.08 * n3, 0.0, 1.0);
}
`
    );

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
      if (uMudCoat > 0.002) {
        float mudAmt = clamp(uMudCoat, 0.0, 1.0);
        float mottle = mudPeriodicNoise(vMudUv);

        // Leverage procedural tire roughness map to distinguish deep tread valleys (~0.94) from raised lugs (~0.74)
        #ifdef USE_ROUGHNESSMAP
          float grooveTex = texelRoughness.g;
        #else
          float grooveTex = 0.84;
        #endif
        float valleyMask = smoothstep(0.76, 0.91, grooveTex);

        // Tread crown & shoulder band (v = 0.275..0.725 -> abs(v - 0.5) <= 0.225)
        float treadDist = abs(vMudUv.y - 0.5);
        float isTread = 1.0 - smoothstep(0.205, 0.275, treadDist);

        // 1. Mud packs into tread grooves first (mudCoat = 0.15..0.50)
        float valleyFill = smoothstep(0.08, 0.48, mudAmt + (mottle - 0.5) * 0.18);
        float grooveMud = isTread * valleyMask * valleyFill;

        // 2. Entire tread crown & outer shoulder lugs coat heavily at mudCoat = 0.45..1.0
        float lugCoat = smoothstep(0.26, 0.86, mudAmt + (mottle - 0.5) * 0.24);
        float shoulderBias = smoothstep(0.45, 0.92, vMudLat) * 0.14;
        float crownMud = isTread * clamp(lugCoat * (0.90 + shoulderBias), 0.0, 1.0);

        // 3. Wet mud creeps from shoulder halfway down the outer sidewalls while keeping rim bead & alloy clean
        float rimSafe = smoothstep(0.24, 0.36, vMudRadial);
        float creepEdge = mix(0.95, 0.42, smoothstep(0.16, 1.0, mudAmt));
        float splashNoise = (mottle - 0.5) * 0.22;
        float swReach = smoothstep(creepEdge - 0.10, creepEdge + 0.12, vMudRadial + splashNoise);
        float swIntensity = smoothstep(0.20, 0.92, mudAmt) * (0.74 + 0.26 * mottle);
        float sidewallMud = (1.0 - isTread) * rimSafe * swReach * swIntensity;

        float mudMask = clamp(max(max(grooveMud, crownMud), sidewallMud), 0.0, 0.97);

        // Rich dark wet muddy brown with darker saturated bog tone inside deep tread grooves
        vec3 mudBase = vec3(0.11, 0.075, 0.045);
        vec3 mudDeep = vec3(0.068, 0.045, 0.026);
        vec3 mudColor = mix(mudDeep, mudBase * (0.86 + 0.28 * mottle), 0.35 + 0.65 * (1.0 - valleyMask * 0.52));
        diffuseColor.rgb = mix(diffuseColor.rgb, mudColor, mudMask);

        // Subtle damp rubber transition fringe just below the caked mud line on the sidewall
        float dampFringe = (1.0 - isTread) * rimSafe
          * smoothstep(creepEdge - 0.17, creepEdge, vMudRadial + splashNoise * 0.5)
          * smoothstep(0.25, 0.85, mudAmt) * 0.42;
        diffuseColor.rgb *= (1.0 - dampFringe * 0.24);

        // A thin smear dries pale; only the thick wet places glisten, not the whole tyre like lacquer
        float damp = smoothstep(0.30, 0.90, mudAmt) * smoothstep(0.30, 0.70, mottle);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.75, 1.72, 1.65), mudMask * (1.0 - damp) * (1.0 - valleyMask * 0.7));
        float wetRough = mix(0.72, 0.26, damp);
        roughnessFactor = mix(roughnessFactor, 0.52, dampFringe * (1.0 - mudMask));
        roughnessFactor = mix(roughnessFactor, wetRough, mudMask);
      }
      `
    );
  };

  return mat;
}

/**
 * Matching GPU-deforming Depth Material for shadow maps so low-PSI (8-17 PSI) flattened tire shadows
 * stay flush with the ground contact patch instead of poking below the terrain!
 */
function createDeformableTireDepthMaterial(uniforms: TireShaderUniforms): THREE.MeshDepthMaterial {
  const depthMat = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking
  });

  depthMat.customProgramCacheKey = () => 'terra-gpu-deformable-tire-depth-v2';

  depthMat.onBeforeCompile = (shader) => {
    bindTireDeformUniforms(shader, uniforms);

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      TIRE_DEFORM_COMMON_GLSL
    );

    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `vec3 tireN = vec3(0.0, 1.0, 0.0);
      vec3 transformed = deformTire(position, tireN);
      `
    );
  };

  return depthMat;
}

interface SpokeSpec {
  count: number; // pairs of spokes
  a0: number; // half angle between the two spokes of a pair at the hub / at the rim (rad)
  a1: number;
  w0: number; // spoke width at the hub / at the rim (m)
  w1: number;
  x0: number; // outboard position of the face at the hub / at the rim (m)
  x1: number;
  depth: number;
  r0: number;
  r1: number;
}

/** Spokes as swept chamfered sections. `face` is the machined front, `flank` the chamfers, sides and back. */
function buildSpokes(s: SpokeSpec, outerSign: number): { face: THREE.BufferGeometry; flank: THREE.BufferGeometry } {
  const STEPS = 7;
  const face: number[] = [];
  const flank: number[] = [];
  const quad = (out: number[], a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => {
    const tri = outerSign > 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
    for (const v of tri) out.push(v.x, v.y, v.z);
  };
  // Section, back edge round to back edge: [across (half widths), depth (0 = face)]
  const SEC = [[-0.8, 1], [-1, 0.22], [-0.72, 0], [0.72, 0], [1, 0.22], [0.8, 1]];
  for (let i = 0; i < s.count * 2; i++) {
    const base = (Math.floor(i / 2) / s.count) * Math.PI * 2;
    const sgn = i % 2 ? 1 : -1;
    const rings: THREE.Vector3[][] = [];
    for (let k = 0; k <= STEPS; k++) {
      const t = k / STEPS;
      const r = s.r0 + (s.r1 - s.r0) * t;
      const a = base + sgn * (s.a0 + (s.a1 - s.a0) * t);
      // Waisted in the middle, flared where it meets the rim; the dish steepens towards the rim.
      const w = 0.5 * (s.w0 + (s.w1 - s.w0) * t) * (1 - 0.22 * Math.sin(Math.PI * t) + 0.35 * Math.max(0, t - 0.8) * 5);
      const x = s.x0 + (s.x1 - s.x0) * Math.pow(t, 1.5);
      rings.push(
        SEC.map(([u, d]) => {
          const y = Math.cos(a) * r - Math.sin(a) * u * w;
          const z = Math.sin(a) * r + Math.cos(a) * u * w;
          return new THREE.Vector3(outerSign * (x - d * s.depth), y, z);
        })
      );
    }
    for (let k = 0; k < STEPS; k++) {
      const p = rings[k];
      const q = rings[k + 1];
      for (let j = 0; j < SEC.length; j++) {
        const n = (j + 1) % SEC.length;
        quad(j === 2 ? face : flank, p[j], q[j], q[n], p[n]);
      }
    }
  }
  const make = (pos: number[]) => {
    const g = new THREE.BufferGeometry();
    const n = pos.length / 3;
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
    g.setIndex(Array.from({ length: n }, (_, i) => i));
    g.computeVertexNormals();
    return g;
  };
  return { face: make(face), flank: make(flank) };
}

/**
 * Creates an ultra-detailed GPU-deforming off-road tire + machined alloy wheel + slotted rotor + 6 chrome lugs + non-spinning caliper!
 * Zero `transmission` materials -> locked 60 FPS on Mobile and Desktop WebGL.
 */
export function createDeformableTireMesh(
  spec: VehicleSpec,
  isRanger: boolean,
  isLeft: boolean,
  isRemote = false
): DeformableTireRig {
  const spinGroup = new THREE.Group();
  const caliperGroup = new THREE.Group();

  const r = spec.tireRadius;
  const w = spec.tireWidth;
  const rimR = spec.rimRadius;
  const halfW = w * 0.5;
  const outerSign = isLeft ? 1 : -1;

  // 1. High-resolution GPU-Deforming Rubber Tire Mesh (finer for the local truck; cached and shared)
  // L200: six straight spokes, machined faces over dark pockets
  const isL200 = spec.id === 'l200', isJimny = spec.id === 'jimny', isHilux = spec.id === 'hilux', isRubicon = spec.id === 'rubicon';
  const sizeLabel = isRanger ? 'LT285/70R17' : isL200 || isHilux ? '265/60R18' : isRubicon ? 'LT285/70R17' : isJimny ? '215/75R15' : 'LT255/60R18';
  const tireTex = getSharedTireTextures(sizeLabel, isRanger || isRubicon);
  const uniforms: TireShaderUniforms = {
    uArcIndents: { value: new Float32Array(TIRE_ARC_SAMPLES) },
    uArc: { value: new Float32Array(TIRE_ARC_SAMPLES * 3).fill(FREE) },
    uSpinAngle: { value: 0 },
    uSidewallBulge: { value: 0 },
    uRimRadius: { value: rimR },
    uTireRadius: { value: r },
    uHalfWidth: { value: halfW },
    uMudCoat: { value: 0 }
  };

  const tireGeo = buildMoldedTireGeometry(r, w, rimR, isRemote ? 72 : 168);
  const tireMat = createDeformableTireMaterial(tireTex, uniforms);
  const tireMesh = new THREE.Mesh(tireGeo, tireMat);
  tireMesh.customDepthMaterial = createDeformableTireDepthMaterial(uniforms);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = true;
  spinGroup.add(tireMesh);

  // 2. Concave Machined Alloy Wheel Materials (2017 Ranger: deep-dish matte-black vs Amarok: diamond-cut silver)
  const rimFaceMat = new THREE.MeshStandardMaterial({
    color: isRanger ? 0x181b20 : isJimny ? 0x23272c : isRubicon ? 0xa3a8ad : 0xdde4ed,
    roughness: isRanger ? 0.38 : isRubicon ? 0.30 : 0.14,
    metalness: isRanger ? 0.68 : 0.92,
    envMapIntensity: isRanger ? 1.1 : 1.5
  });
  const rimAccentMat = new THREE.MeshStandardMaterial({
    color: isRanger ? 0x2b313a : 0x262c36,
    roughness: isRanger ? 0.34 : 0.20,
    metalness: isRanger ? 0.78 : 0.94
  });
  const rimInnerMat = new THREE.MeshStandardMaterial({
    color: isRanger ? 0x101216 : 0x181c22,
    roughness: 0.46,
    metalness: 0.72,
    side: THREE.DoubleSide // the barrel is seen from inside, between the spokes
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.08,
    metalness: 0.98,
    envMapIntensity: 1.8
  });

  // Deep inner alloy rim barrel (extra deep on negative-offset Ranger wheels!)
  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(rimR * 0.99, rimR * 0.99, isRanger ? w * 0.88 : w * 0.78, 28, 1, true).rotateZ(Math.PI / 2),
    rimInnerMat
  );
  spinGroup.add(barrel);

  // Inner hub mounting flange (deeply recessed on Ranger)
  const hubFlange = new THREE.Mesh(
    new THREE.CylinderGeometry(rimR * 0.42, rimR * 0.46, 0.036, 20).rotateZ(Math.PI / 2),
    rimInnerMat
  );
  hubFlange.position.x = outerSign * (halfW * (isRanger ? 0.18 : 0.36));
  spinGroup.add(hubFlange);

  // Outer sculpted stepped alloy rim lip + beadlock-style perimeter ring
  const outerLip = new THREE.Mesh(
    new THREE.TorusGeometry(rimR * 0.96, 0.017, 10, 32).rotateY(Math.PI / 2),
    rimFaceMat
  );
  outerLip.position.x = outerSign * (halfW * (isRanger ? 0.84 : 0.78));
  spinGroup.add(outerLip);

  const innerAccentLip = new THREE.Mesh(
    new THREE.TorusGeometry(rimR * 0.90, 0.008, 8, 28).rotateY(Math.PI / 2),
    rimAccentMat
  );
  innerAccentLip.position.x = outerSign * (halfW * (isRanger ? 0.76 : 0.74));
  spinGroup.add(innerAccentLip);

  // Forged spokes: tapered, chamfered and dished, running from under the hub boss into the barrel wall.
  // Ranger: 6 split-Y spokes in a deep dish. Amarok: 5 twin spokes with machined faces and dark flanks.
  const spokes = buildSpokes(
    isRanger
      ? { count: 6, a0: 0.13, a1: 0.25, w0: 0.036, w1: 0.03, x0: halfW * 0.38, x1: halfW * 0.78, depth: 0.03, r0: 0.05, r1: rimR * 0.97 }
      : isL200
      ? { count: 6, a0: 0.10, a1: 0.20, w0: 0.040, w1: 0.030, x0: halfW * 0.56, x1: halfW * 0.76, depth: 0.040, r0: 0.05, r1: rimR * 0.97 }
      : isHilux // five Y-spokes that split right at the hub
      ? { count: 5, a0: 0.12, a1: 0.30, w0: 0.036, w1: 0.026, x0: halfW * 0.58, x1: halfW * 0.78, depth: 0.036, r0: 0.05, r1: rimR * 0.97 }
      : isRubicon // five broad spokes, dark windows between them
      ? { count: 5, a0: 0.13, a1: 0.13, w0: 0.050, w1: 0.040, x0: halfW * 0.40, x1: halfW * 0.74, depth: 0.046, r0: 0.05, r1: rimR * 0.97 }
      : isJimny
      ? { count: 8, a0: 0.10, a1: 0.15, w0: 0.026, w1: 0.030, x0: halfW * 0.50, x1: halfW * 0.72, depth: 0.03, r0: 0.05, r1: rimR * 0.97 }
      : { count: 5, a0: 0.2, a1: 0.17, w0: 0.03, w1: 0.036, x0: halfW * 0.62, x1: halfW * 0.74, depth: 0.034, r0: 0.05, r1: rimR * 0.97 },
    outerSign
  );
  spinGroup.add(new THREE.Mesh(spokes.face, rimFaceMat), new THREE.Mesh(spokes.flank, isRanger ? rimFaceMat : rimAccentMat));
  if (isRanger) {
    // Milled beadlock bolts around the outer lip
    const beadBoltGeo = new THREE.CylinderGeometry(0.0055, 0.0055, 0.012, 6).rotateZ(Math.PI / 2);
    for (let i = 0; i < 12; i++) {
      const ba = (i / 12) * Math.PI * 2;
      const bolt = new THREE.Mesh(beadBoltGeo, rimAccentMat);
      bolt.position.set(outerSign * (halfW * 0.87), Math.cos(ba) * (rimR * 0.94), Math.sin(ba) * (rimR * 0.94));
      spinGroup.add(bolt);
    }
  }

  // Recessed Center Lug Hub + 6 Hexagonal Lug Nuts + Brand Center Cap
  const hubXFrac = isRanger ? 0.36 : 0.58;
  const lugXFrac = isRanger ? 0.46 : 0.67;
  const capRingXFrac = isRanger ? 0.50 : 0.72;
  const capDiscXFrac = isRanger ? 0.49 : 0.71;

  const hubBoss = new THREE.Mesh(
    new THREE.CylinderGeometry(0.072, 0.086, 0.048, 18).rotateZ(Math.PI / 2),
    rimInnerMat
  );
  hubBoss.position.x = outerSign * (halfW * hubXFrac);
  spinGroup.add(hubBoss);

  const lugGeo = new THREE.CylinderGeometry(0.010, 0.011, 0.026, 6).rotateZ(Math.PI / 2);
  const lugCount = isRubicon ? 5 : 6; // Heavy-duty 6-lug 4x4 hub!
  for (let i = 0; i < lugCount; i++) {
    const a = (i / lugCount) * Math.PI * 2;
    const lug = new THREE.Mesh(lugGeo, isRanger ? rimAccentMat : chromeMat);
    lug.position.set(
      outerSign * (halfW * lugXFrac),
      Math.cos(a) * 0.056,
      Math.sin(a) * 0.056
    );
    spinGroup.add(lug);
  }

  // Brand Center Cap
  const capRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.034, 0.004, 8, 18).rotateY(Math.PI / 2),
    isRanger ? rimAccentMat : chromeMat
  );
  capRing.position.x = outerSign * (halfW * capRingXFrac);
  spinGroup.add(capRing);

  const capDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.032, 0.018, 18).rotateZ(Math.PI / 2),
    new THREE.MeshStandardMaterial({
      color: isRanger ? 0x16191f : 0x14181f,
      metalness: 0.72,
      roughness: isRanger ? 0.34 : 0.18
    })
  );
  capDisc.position.x = outerSign * (halfW * capDiscXFrac);
  spinGroup.add(capDisc);

  // 3. Ventilated Slotted & Cross-Drilled Brake Rotor (spins inside the stationary caliper!)
  const rotorRadius = rimR * 0.75;
  const rotorTex = getSharedBrakeRotorTexture();
  const rotorFaceMat = new THREE.MeshStandardMaterial({
    map: rotorTex,
    roughness: 0.30,
    metalness: 0.90,
    envMapIntensity: 1.4
  });
  // Single-material rotor mesh (1 draw call instead of 3 material groups!)
  const rotorMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(rotorRadius, rotorRadius, 0.026, 20).rotateZ(Math.PI / 2),
    rotorFaceMat
  );
  rotorMesh.position.x = -outerSign * (halfW * 0.10);
  spinGroup.add(rotorMesh);

  // 4. Non-Spinning Multi-Piston Performance Brake Caliper (straddles outer rotor rim!)
  const caliperPaintMat = new THREE.MeshStandardMaterial({
    color: isRanger ? 0xdc2626 : isL200 || isHilux ? 0x3b4048 : isRubicon ? 0x9b1a1f : 0x64748b, // Wildtrak Performance Red vs Amarok Anodized Slate
    roughness: 0.28,
    metalness: 0.62
  });
  const caliperBracketMat = new THREE.MeshStandardMaterial({
    color: 0x252a32,
    roughness: 0.52,
    metalness: 0.78
  });

  const calX = -outerSign * (halfW * 0.10);
  // Main caliper bridge straddling top-rear quadrant of rotor (realistic OEM trailing placement)
  const calBody = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.145, 0.072), caliperPaintMat);
  calBody.position.set(calX, 0.048, -rotorRadius * 0.76);
  calBody.rotation.x = 0.28;
  caliperGroup.add(calBody);

  // Outer multi-piston sculpted housing face
  const calPistons = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.115, 0.056), caliperPaintMat);
  calPistons.position.set(calX + outerSign * 0.032, 0.048, -rotorRadius * 0.76);
  calPistons.rotation.x = 0.28;
  caliperGroup.add(calPistons);

  // Inner carrier bracket linking caliper cleanly to steering knuckle / axle hub
  const calBracket = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.10, 0.095), caliperBracketMat);
  calBracket.position.set(calX - outerSign * 0.038, 0.024, -rotorRadius * 0.48);
  caliperGroup.add(calBracket);

  // Batch ~37 static rim/spoke/bolt/lug/cap meshes into 3-4 draw calls; caliper into 2 draw calls!
  mergeStaticChildrenByMaterial(spinGroup, {
    skipObjects: new Set<THREE.Object3D>([tireMesh]),
    defaultCastShadow: false,
    defaultReceiveShadow: true
  });
  mergeStaticChildrenByMaterial(caliperGroup, {
    defaultCastShadow: false,
    defaultReceiveShadow: false
  });

  return {
    spinGroup,
    caliperGroup,
    tireMesh,
    uniforms,
    updateDeformation(spinAngle: number, telemetry: TireDeformationTelemetry, mudCoat = 0) {
      uniforms.uSpinAngle.value = spinAngle;
      uniforms.uSidewallBulge.value = telemetry.sidewallBulge;
      uniforms.uMudCoat.value = Math.max(0, Math.min(1, mudCoat));
      const dst = uniforms.uArcIndents.value;
      const src = telemetry.arcIndents;
      const n = Math.min(dst.length, src.length);
      for (let i = 0; i < n; i++) {
        dst[i] = src[i];
      }
      const arc = uniforms.uArc.value, { arcC, arcL, arcR } = telemetry;
      for (let i = 0; i < TIRE_ARC_SAMPLES; i++) {
        const c = arcC ? arcC[i] : src[i] > 0 ? src[i] : -0.01;
        arc[i * 3] = c;
        arc[i * 3 + 1] = arcC && arcL ? arcL[i] : c;
        arc[i * 3 + 2] = arcC && arcR ? arcR[i] : c;
      }
    }
  };
}

/**
 * Allocates a zeroed TireDeformationTelemetry buffer (reused per wheel, zero per-frame allocations).
 */
export function createDefaultDeformationTelemetry(tireRadius: number): TireDeformationTelemetry {
  return {
    arcIndents: new Float32Array(TIRE_ARC_SAMPLES),
    arcC: new Float32Array(TIRE_ARC_SAMPLES).fill(FREE),
    maxDeflectionM: 0,
    avgDeflectionM: 0,
    sidewallBulge: 0,
    contactPatchLengthM: 0,
    loadedRadiusM: tireRadius,
    contactCount: 0
  };
}

/**
 * Defensive fallback radial carcass deflection solver used ONLY if WheelState.deformation
 * is not yet attached by VehiclePhysics. Computes authentic flat-ground PSI-responsive contact patch & sidewall bulge!
 */
export function computeFallbackDeformation(
  out: TireDeformationTelemetry,
  normalForceN: number,
  grounded: boolean,
  tirePsi: number,
  tireRadius: number
): TireDeformationTelemetry {
  const arr = out.arcIndents;
  const arcC = (out.arcC ??= new Float32Array(TIRE_ARC_SAMPLES));
  if (!grounded || normalForceN <= 80) {
    arr.fill(0);
    arcC.fill(FREE);
    out.maxDeflectionM = 0;
    out.avgDeflectionM = 0;
    out.sidewallBulge = 0;
    out.contactPatchLengthM = 0;
    out.loadedRadiusM = tireRadius;
    out.contactCount = 0;
    return out;
  }

  // Pneumatic radial spring stiffness scales with tire PSI (~120 kN/m at 10 PSI -> ~275 kN/m at 36 PSI)
  const psiClamped = Math.max(8, Math.min(42, tirePsi));
  const kTire = 62000 + psiClamped * 5900;
  const maxDefl = Math.min(tireRadius * 0.24, Math.max(0.008, normalForceN / kTire));
  const loadedR = tireRadius - maxDefl;

  let sum = 0;
  let count = 0;
  let firstAngle = 0;
  let lastAngle = 0;
  for (let i = 0; i < TIRE_ARC_SAMPLES; i++) {
    const theta = -TIRE_ARC_MAX_RAD + (i / (TIRE_ARC_SAMPLES - 1)) * 2 * TIRE_ARC_MAX_RAD;
    const cosT = Math.cos(theta);
    const flatR = loadedR / Math.max(0.25, cosT);
    const indent = Math.max(0, tireRadius - flatR);
    arr[i] = indent;
    arcC[i] = Math.max(FREE, tireRadius - flatR);
    if (indent > 0.001) {
      if (count === 0) firstAngle = theta;
      lastAngle = theta;
      sum += indent;
      count++;
    }
  }

  out.maxDeflectionM = maxDefl;
  out.avgDeflectionM = count > 0 ? sum / count : 0;
  const lowPsiBoost = 1.30 - ((psiClamped - 10) / 30) * 0.65;
  out.sidewallBulge = Math.max(0, Math.min(1, (maxDefl / (tireRadius * 0.14)) * lowPsiBoost));
  out.contactPatchLengthM = count > 1 ? Math.abs(Math.sin(lastAngle) - Math.sin(firstAngle)) * tireRadius : 0;
  out.loadedRadiusM = loadedR;
  out.contactCount = count;
  return out;
}
