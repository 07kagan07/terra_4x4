import * as THREE from 'three';
import type { UpgradeId } from '../game/upgrades';

/**
 * The three treads of the game. One drawing for everything: the blocks on the tyre (tyreModel.ts), their picture, and the
 * print they leave in the ground (treadPrint in the ground and road shaders). Whoever changes a block here changes all three.
 *
 * Coordinates: w across the tyre, 0 = middle, +-1 = edge of the tread, above 1 = over the shoulder and down the wall, positive
 * towards the wheel's +X. t along the tyre in shares of one repeat, growing forwards on the ground.
 */
export type TreadKind = 0 | 1 | 2;
export const ROAD = 0, ALL_TERRAIN = 1, MUD = 2;
export const treadOf = (own: ReadonlySet<UpgradeId>): TreadKind => (own.has('mudTires') ? MUD : own.has('atTires') ? ALL_TERRAIN : ROAD);

export type P2 = [w: number, t: number];
export interface Block { p: P2[]; h: number }
export interface Tread {
  /** Length of one repeat (m); every tyre takes the whole number of repeats that fits best */
  length: number;
  /** Depth of the grooves (m) */
  depth: number;
  /** Convex pieces; h = height, 1 = up to the full radius */
  blocks: Block[];
  /** Thin cuts in the blocks, only drawn */
  sipes: P2[][];
}

function draw(length: number, depth: number, fn: (add: (p: P2[], h?: number) => void, cut: (p: P2[]) => void) => void): Tread {
  const blocks: Block[] = [], sipes: P2[][] = [];
  fn((p, h = 1) => blocks.push({ p, h }), (p) => sipes.push(p));
  return { length, depth, blocks, sipes };
}
/** The other half of the tyre: turned by half a circle, so that both sides look the same from outside */
const turned = (p: P2[], shift: number): P2[] => p.map(([w, t]) => [-w, shift - t]);

export const TREADS: Record<TreadKind, Tread> = {
  // Five ribs between four straight grooves: quiet, much rubber, closed shoulders
  [ROAD]: draw(0.27, 0.0095, (add, cut) => {
    const n = 4, s = 1 / n;
    for (let i = 0; i < n; i++) {
      const t = i * s, z = 0.045;
      add([[-0.155 - z, t], [0.155 - z, t], [0.155 + z, t + s / 2], [-0.155 + z, t + s / 2]]);
      add([[-0.155 + z, t + s / 2], [0.155 + z, t + s / 2], [0.155 - z, t + s], [-0.155 - z, t + s]]);
      cut([[-0.10, t + 0.20 * s], [0, t + 0.30 * s], [0.10, t + 0.24 * s]]);
      cut([[-0.10, t + 0.72 * s], [0, t + 0.80 * s], [0.10, t + 0.70 * s]]);
      for (const m of [false, true]) {
        const put = (p: P2[]): P2[] => (m ? turned(p, s * 0.5) : p);
        add(put([[0.275, t + 0.03 * s], [0.565, t + 0.30 * s], [0.565, t + 1.17 * s], [0.275, t + 0.90 * s]]));
        cut(put([[0.30, t + 0.34 * s], [0.42, t + 0.40 * s], [0.45, t + 0.52 * s], [0.55, t + 0.60 * s]]));
        cut(put([[0.30, t + 0.62 * s], [0.42, t + 0.68 * s], [0.45, t + 0.80 * s], [0.55, t + 0.88 * s]]));
        add(put([[0.645, t + 0.40 * s], [1.17, t + 0.52 * s], [1.17, t + 1.36 * s], [0.645, t + 1.27 * s]]));
        cut(put([[0.66, t + 0.68 * s], [0.84, t + 0.76 * s], [1.0, t + 0.76 * s]]));
        cut(put([[0.66, t + 0.98 * s], [0.84, t + 1.06 * s], [1.0, t + 1.06 * s]]));
      }
    }
  }),
  // Hooked blocks that lie in each other, wide and narrow shoulder blocks in turn
  [ALL_TERRAIN]: draw(0.30, 0.013, (add, cut) => {
    const n = 3, s = 1 / n;
    for (let i = 0; i < n; i++) for (const m of [false, true]) {
      const t = i * s, put = (p: P2[]): P2[] => (m ? turned(p, s * 0.62) : p), at = (w: number, k: number): P2 => [w, t + k * s];
      add(put([at(0.04, 0.0), at(0.28, 0.10), at(0.28, 0.80), at(0.04, 0.70)]));
      add(put([at(0.28, 0.32), at(0.56, 0.44), at(0.56, 1.20), at(0.28, 1.08)]));
      cut(put([at(0.06, 0.20), at(0.13, 0.29), at(0.18, 0.23), at(0.26, 0.34)]));
      cut(put([at(0.06, 0.44), at(0.13, 0.53), at(0.18, 0.47), at(0.26, 0.58)]));
      cut(put([at(0.28, 0.58), at(0.36, 0.66), at(0.42, 0.60), at(0.52, 0.72)]));
      cut(put([at(0.29, 0.84), at(0.37, 0.92), at(0.43, 0.86), at(0.54, 0.98)]));
      add(put([at(0.65, 0.48), at(0.98, 0.54), at(1.36, 0.60), at(1.36, 0.92), at(0.98, 1.06), at(0.65, 1.0)]));
      add(put([at(0.65, 0.10), at(1.0, 0.16), at(1.20, 0.18), at(1.20, 0.38), at(1.0, 0.44), at(0.65, 0.38)]));
      cut(put([at(0.66, 0.70), at(0.76, 0.80), at(0.84, 0.72), at(0.96, 0.80)]));
      cut(put([at(0.72, 0.20), at(0.82, 0.28), at(0.94, 0.24)]));
    }
  }),
  // Few big lugs with wide ways out for the mud between them, claws down the wall
  [MUD]: draw(0.33, 0.0185, (add, cut) => {
    const n = 2, s = 1 / n;
    for (let i = 0; i < n; i++) for (const m of [false, true]) {
      const t = i * s, put = (p: P2[]): P2[] => (m ? turned(p, s * 0.5) : p), at = (w: number, k: number): P2 => [w, t + k * s];
      add(put([at(-0.05, 0.0), at(0.24, 0.10), at(0.24, 0.55), at(-0.05, 0.42)]));
      add(put([at(0.24, 0.10), at(0.57, 0.32), at(0.57, 0.80), at(0.24, 0.55)]));
      cut(put([at(0.02, 0.21), at(0.22, 0.32), at(0.53, 0.55)]));
      // Shoulder: a long claw and a short one, wider at the foot of the tread than on the wall
      const long = i % 2 === 0, far = long ? 1.62 : 1.36;
      add(put([at(0.66, long ? 0.82 : 0.78), at(0.98, 0.76), at(far, 0.86), at(far, 1.14), at(0.98, 1.28), at(0.66, long ? 1.20 : 1.26)]));
      cut(put([at(0.66, 1.0), at(0.80, 1.05), at(1.0, 1.03)]));
      add(put([at(0.72, 0.40), at(1.06, 0.38), at(1.06, 0.64), at(0.72, 0.66)]));
      // Low bars in the grooves push stones out
      add(put([at(0.28, 0.80), at(0.46, 0.92), at(0.46, 0.98), at(0.28, 0.86)]), 0.35);
      add(put([at(1.10, 0.47), at(1.36, 0.49), at(1.36, 0.56), at(1.10, 0.55)]), 0.45);
    }
  })
};

/** Repeats round a tyre of this radius */
export const repeatsOf = (kind: TreadKind, radius: number): number => Math.round((Math.PI * 2 * radius) / TREADS[kind].length);

/** Outside of a tyre: w, drop below the radius in shares of the wall height, x in half tyre widths */
export const OUTLINE: ReadonlyArray<[w: number, drop: number, x: number]> = [
  [0, 0, 0], [0.3, 0.002, 0.28], [0.6, 0.010, 0.56], [0.85, 0.028, 0.79], [1, 0.062, 0.915], [1.1, 0.115, 0.975], [1.2, 0.19, 1.005], [1.36, 0.30, 1.03], [1.5, 0.42, 1.04], [1.7, 0.56, 1.03]
];

// --- the print in the ground -------------------------------------------------

/** What the shader reads beside the middle: half tyre widths at the ends of the stored range */
export const LAT_RANGE = 1.6;
const PW = 256, PH = 128;
let prints: THREE.DataArrayTexture | null = null;

/** One layer per tread: x = along one repeat, y = across from -1 to +1 half tyre widths, value = how far the rubber stands out */
export function treadPrints(): THREE.DataArrayTexture {
  if (prints) return prints;
  const data = new Uint8Array(PW * PH * 3), c = document.createElement('canvas');
  c.width = PW; c.height = PH;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const x = (w: number): number => { const a = Math.abs(w); let i = 1; while (i < OUTLINE.length - 1 && OUTLINE[i][0] < a) i++; const p = OUTLINE[i - 1], q = OUTLINE[i]; return Math.sign(w) * (p[2] + ((q[2] - p[2]) * (a - p[0])) / (q[0] - p[0])); };
  for (const kind of [ROAD, ALL_TERRAIN, MUD] as const) {
    g.fillStyle = '#000';
    g.fillRect(0, 0, PW, PH);
    for (const { p, h } of [...TREADS[kind].blocks].sort((a, b) => a.h - b.h)) for (const o of [-1, 0, 1]) {
      const v = Math.round(255 * (h < 1 ? h * 0.5 : 1));
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.beginPath();
      p.forEach(([w, t], i) => { const X = (t + o) * PW, Y = (x(w) * 0.5 + 0.5) * PH; if (i) g.lineTo(X, Y); else g.moveTo(X, Y); });
      g.fill();
    }
    const d = g.getImageData(0, 0, PW, PH).data;
    for (let i = 0; i < PW * PH; i++) data[kind * PW * PH + i] = d[i * 4];
  }
  prints = new THREE.DataArrayTexture(data, PW, PH, 3);
  prints.format = THREE.RedFormat;
  prints.wrapS = THREE.RepeatWrapping;
  prints.wrapT = THREE.ClampToEdgeWrapping;
  prints.magFilter = THREE.LinearFilter;
  prints.minFilter = THREE.LinearMipmapLinearFilter;
  prints.generateMipmaps = true;
  prints.unpackAlignment = 1;
  prints.needsUpdate = true;
  return prints;
}

/**
 * uTreadAt tells for every 4.7 cm of ground which part of which tyre rolled over it: cos and sin of the place along the
 * repeat, the place across, the tread. The picture of the tread is then looked up there, so prints are as sharp as the
 * tyre itself. A shorter cos/sin pair means a blurred print: a sliding wheel, or two prints meeting.
 */
export const TREAD_PRINT_GLSL = `
uniform sampler2D uTreadAt; uniform mediump sampler2DArray uPrint;
// x = rubber (1) or groove (0), yz = difference in world x and z across a few mm
vec3 treadPrint(vec2 p, float px) {
  vec2 uv = p / 48.0;
  float kind = floor(texelFetch(uTreadAt, ivec2(fract(uv) * 1024.0), 0).a * 5.1 + 0.5) - 1.0;
  vec4 k = textureLod(uTreadAt, uv, 0.0);
  vec2 c = k.xy * 2.0 - 1.0;
  float sharp = smoothstep(0.2, 0.7, length(c));
  if (kind < -0.5 || sharp < 0.02) return vec3(0.65, 0.0, 0.0);
  const float e = 0.6 / 1024.0;
  vec2 L = vec2(textureLod(uTreadAt, uv + vec2(e, 0.0), 0.0).z - textureLod(uTreadAt, uv - vec2(e, 0.0), 0.0).z,
                textureLod(uTreadAt, uv + vec2(0.0, e), 0.0).z - textureLod(uTreadAt, uv - vec2(0.0, e), 0.0).z);
  L /= max(length(L), 1e-4);
  vec2 q = vec2(atan(c.y, c.x) / 6.2831853, (k.z * 2.0 - 1.0) * ${LAT_RANGE.toFixed(1)} * 0.5 + 0.5);
  float lod = clamp(log2(px * 900.0), 0.0, 6.0), d = 1.6 * exp2(lod);
  vec2 du = vec2(d / ${PW}.0, 0.0), dv = vec2(0.0, d / ${PH}.0);
  float h = textureLod(uPrint, vec3(q, kind), lod).r;
  float a = textureLod(uPrint, vec3(q + du, kind), lod).r - textureLod(uPrint, vec3(q - du, kind), lod).r;
  float b = textureLod(uPrint, vec3(q + dv, kind), lod).r - textureLod(uPrint, vec3(q - dv, kind), lod).r;
  return vec3(mix(0.65, h, sharp), (vec2(-L.y, L.x) * a + L * b) * sharp);
}
`;
