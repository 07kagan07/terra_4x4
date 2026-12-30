import * as THREE from 'three';
import { ALL_TERRAIN, MUD, OUTLINE, repeatsOf, TREADS, type P2, type TreadKind } from './treads';

/**
 * Rubber of one tyre, made from the drawing of its tread: a carcass as deep as the grooves, and every block standing on it
 * with its own walls. X = axle; a point at angle a lies at y = sin a, z = cos a. No point lies outside the radius.
 */
interface Spot { x: number; r: number; nx: number; nr: number }
const STATIONS = OUTLINE.map((o) => o[0]);

function lookup(w: number): { drop: number; x: number; dDrop: number; dx: number } {
  let i = 1;
  while (i < OUTLINE.length - 1 && OUTLINE[i][0] < w) i++;
  const p = OUTLINE[i - 1], q = OUTLINE[i], k = (w - p[0]) / (q[0] - p[0]), s = 1 / (q[0] - p[0]);
  return { drop: p[1] + (q[1] - p[1]) * k, x: p[2] + (q[2] - p[2]) * k, dDrop: (q[1] - p[1]) * s, dx: (q[2] - p[2]) * s };
}
/** Texture v: the tread takes the middle, the walls the rest, measured by radius */
const WALL_V = 0.27, BEAD = 1.045;
function texV(w: number): number {
  const a = Math.abs(w), v = a <= 1.1 ? 0.5 - (a * (0.5 - WALL_V)) / 1.1 : (WALL_V * (BEAD - lookup(a).drop)) / (BEAD - 0.115);
  return w >= 0 ? v : 1 - v;
}

const geometries = new Map<string, THREE.BufferGeometry>();

export function tyreGeometry(kind: TreadKind, R: number, width: number, rim: number, fine: boolean): THREE.BufferGeometry {
  const key = `${kind}/${R}/${width}/${rim}/${fine}`, hit = geometries.get(key);
  if (hit) return hit;
  const T = TREADS[kind], N = repeatsOf(kind, R), H = width / 2, wall = R - rim, turn = (Math.PI * 2) / N, mPerT = turn * R;
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];

  /** Outside of the tyre at |w| with its normal; at a kink the mean of both sides, so that the shoulder looks round */
  const normal = (w: number): [number, number] => {
    const a = lookup(Math.max(0, w - 0.03)), b = lookup(Math.min(1.7, w + 0.03));
    let nr = (b.x - a.x) * H, nx = (b.drop - a.drop) * wall;
    const l = Math.hypot(nr, nx) || 1;
    nr /= l; nx /= l;
    return [nx, nr];
  };
  const depth = (w: number): number => (w <= 1 ? T.depth : w >= 1.36 ? 0.006 : T.depth + ((0.006 - T.depth) * (w - 1)) / 0.36);
  /** h = 0 bottom of the groove .. 1 top of a block */
  const spot = (w: number, h: number): Spot => {
    const a = Math.min(1.7, Math.abs(w)), s = w < 0 ? -1 : 1, o = lookup(a), [nx, nr] = normal(a), d = depth(a) * (1 - h);
    return { x: s * (o.x * H - nx * d), r: R - o.drop * wall - nr * d, nx: s * nx, nr };
  };
  const put = (x: number, r: number, a: number, nx: number, nr: number, na: number, u: number, v: number, shade: number): number => {
    const s = Math.sin(a), c = Math.cos(a);
    pos.push(x, s * r, c * r);
    nor.push(nx, s * nr + c * na, c * nr - s * na);
    uv.push(u, v);
    col.push(shade, shade, shade);
    return pos.length / 3 - 1;
  };
  /** Winds a triangle towards its normal */
  const tri = (a: number, b: number, c: number): void => {
    const P = (i: number, k: number): number => pos[i * 3 + k];
    const ux = P(b, 0) - P(a, 0), uy = P(b, 1) - P(a, 1), uz = P(b, 2) - P(a, 2), vx = P(c, 0) - P(a, 0), vy = P(c, 1) - P(a, 1), vz = P(c, 2) - P(a, 2);
    const d = (uy * vz - uz * vy) * nor[a * 3] + (uz * vx - ux * vz) * nor[a * 3 + 1] + (ux * vy - uy * vx) * nor[a * 3 + 2];
    if (d >= 0) idx.push(a, b, c); else idx.push(a, c, b);
  };

  // Carcass: bead, wall, bottom of the grooves, other wall
  const half: Array<Spot & { v: number; shade: number }> = [];
  for (const [h, x] of [[-0.045, 0.78], [0.005, 0.87], [0.14, 0.945], [0.28, 0.98]]) half.push({ x: x * H, r: rim + wall * h, nx: 0, nr: 0, v: (WALL_V * (h + 0.045)) / (BEAD - 0.115), shade: 1 });
  for (const w of [...STATIONS].reverse()) half.push({ ...spot(w, 0), v: texV(w), shade: w > 1.3 ? 1 : w > 1.05 ? 0.8 : 0.55 });
  const ring = [...half, ...half.slice(0, -1).reverse().map((q) => ({ ...q, x: -q.x, v: 1 - q.v }))], seg = fine ? 112 : 56;
  for (let i = 0; i <= seg; i++) for (let j = 0; j < ring.length; j++) {
    const p = ring[Math.max(0, j - 1)], q = ring[Math.min(ring.length - 1, j + 1)], l = Math.hypot(q.r - p.r, q.x - p.x) || 1, a = (i / seg) * Math.PI * 2;
    const o = put(ring[j].x, ring[j].r, a, (q.r - p.r) / l, (p.x - q.x) / l, 0, i / seg, ring[j].v, ring[j].shade);
    if (i < seg && j < ring.length - 1) { idx.push(o, o + ring.length, o + 1, o + 1, o + ring.length, o + ring.length + 1); }
  }

  /** The part of a convex shape on one side of a line w = at or t = at */
  const cut = (p: P2[], axis: 0 | 1, at: number, above: boolean): P2[] => {
    const out: P2[] = [], inside = (q: P2): boolean => (above ? q[axis] >= at : q[axis] <= at);
    p.forEach((a, i) => {
      const b = p[(i + 1) % p.length];
      if (inside(a)) out.push(a);
      if (inside(a) !== inside(b)) { const k = (at - a[axis]) / (b[axis] - a[axis]); out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]); }
    });
    return out;
  };
  const lines = (fine ? [0.6, 0.85, 1, 1.1, 1.2, 1.36] : [1, 1.2]).flatMap((w) => [-w, w]).concat(0).sort((a, b) => a - b), stepT = (fine ? 0.030 : 0.075) / mPerT;

  for (let n = 0; n < N; n++) for (const { p, h } of T.blocks) {
    const at = (q: P2): number => (n + q[1]) * turn, U = (q: P2): number => (n + q[1]) / N;
    // Top, cut along the bends of the section and into short lengths, so that it follows the round tyre and flattens on the ground
    const ws = p.map((q) => q[0]), ts = p.map((q) => q[1]), wLo = Math.min(...ws), wHi = Math.max(...ws), tLo = Math.min(...ts), tHi = Math.max(...ts);
    const cw = [wLo, ...lines.filter((w) => w > wLo + 0.01 && w < wHi - 0.01), wHi], rows = Math.max(1, Math.round((tHi - tLo) / stepT));
    for (let i = 0; i < cw.length - 1; i++) {
      const strip = cut(cut(p, 0, cw[i], true), 0, cw[i + 1], false);
      for (let k = 0; k < rows; k++) {
        const f = cut(cut(strip, 1, tLo + ((tHi - tLo) * k) / rows, true), 1, tLo + ((tHi - tLo) * (k + 1)) / rows, false);
        if (f.length < 3) continue;
        const o = f.map((q) => { const s = spot(q[0], h); return put(s.x, s.r, at(q), s.nx, s.nr, 0, U(q), texV(q[0]), h < 1 ? 0.7 : 1); });
        for (let j = 1; j < o.length - 1; j++) tri(o[0], o[j], o[j + 1]);
      }
    }
    // Walls down into the carcass, a little wider at the foot
    let area = 0;
    p.forEach((a, i) => { const b = p[(i + 1) % p.length]; area += a[0] * b[1] - b[0] * a[1]; });
    const mW = H * 0.93;
    p.forEach((a, i) => {
      const b = p[(i + 1) % p.length], dw = (b[0] - a[0]) * mW, dt = (b[1] - a[1]) * mPerT, l = Math.hypot(dw, dt), s = Math.sign(area);
      if (l < 1e-6) return;
      const ow = (dt / l) * s, ot = (-dw / l) * s;
      const ks = [0, 1, ...lines.filter((w) => (w - a[0]) * (w - b[0]) < 0).map((w) => (w - a[0]) / (b[0] - a[0]))].sort((x, y) => x - y);
      const all = ks.flatMap((k, j) => { const parts = j ? Math.max(1, Math.round(((k - ks[j - 1]) * Math.abs(b[1] - a[1])) / stepT)) : 1; return Array.from({ length: parts }, (_, m) => (j ? ks[j - 1] + ((k - ks[j - 1]) * (m + 1)) / parts : 0)); });
      let last: [number, number] | null = null;
      for (const k of all) {
        const q: P2 = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], top = spot(q[0], h), foot: P2 = [q[0] + (ow * 0.0018) / mW, q[1] + (ot * 0.0018) / mPerT], bot = spot(foot[0], -0.12);
        // Across the tyre "outwards" follows the bend of the shoulder
        const nx = ow * Math.abs(top.nr) + top.nx * 0.2, nr = -ow * top.nx * Math.sign(top.nr || 1) + top.nr * 0.2, e = Math.hypot(nx, nr, ot) || 1;
        const v = texV(q[0]), u = U(q);
        const o: [number, number] = [put(top.x, top.r, at(q), nx / e, nr / e, ot / e, u, v, 0.85), put(bot.x, bot.r, at(foot), nx / e, nr / e, ot / e, u, v, 0.32)];
        if (last) { tri(last[0], o[0], o[1]); tri(last[0], o[1], last[1]); }
        last = o;
      }
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  g.boundingSphere!.radius += 0.1; // the bulging wall
  g.userData.shared = true;
  geometries.set(key, g);
  return g;
}

export interface TyreSkin { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture }
const skins = new Map<string, TyreSkin>();
const NAMES: Record<TreadKind, string> = { 0: 'TERRA  H/T', 1: 'TERRA  A/T', 2: 'TERRA  M/T' };

/** Colour, relief and roughness of the whole tyre; u once round, v from the +X bead to the other one */
export function tyreSkin(kind: TreadKind, R: number, size: string, plain = false): TyreSkin {
  const T = TREADS[kind], N = repeatsOf(kind, R), key = `${kind}/${N}/${size}/${plain}`, hit = skins.get(key);
  if (hit) return hit;
  const small = plain || matchMedia('(pointer: coarse)').matches, W = small ? 1024 : 2048, H = small ? 512 : 1024, K = H / 1024;
  const make = (fill: string): CanvasRenderingContext2D => {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.fillStyle = fill;
    g.fillRect(0, 0, W, H);
    return g;
  };
  const color = make('#1f2021'), relief = make('#8c8c8c'), rough = make('#dadada'), Y = (v: number): number => (1 - v) * H;
  const yA = Y(1 - WALL_V), yB = Y(WALL_V);

  // Bottom of the grooves: dark, a little dust in it. The mud shader knows grooves by their roughness
  color.fillStyle = '#17171a'; color.fillRect(0, yA, W, yB - yA);
  color.fillStyle = 'rgba(96, 80, 60, 0.20)'; color.fillRect(0, yA, W, yB - yA);
  relief.fillStyle = '#404040'; relief.fillRect(0, yA, W, yB - yA);
  rough.fillStyle = '#efefef'; rough.fillRect(0, yA, W, yB - yA);

  // Walls: fine rings, a band of fine ribs, the edge that guards the rim
  for (const top of [true, false]) {
    const y = (k: number): number => (top ? yA * (1 - k) : yB + (H - yB) * k); // k 0 = shoulder .. 1 = bead
    const line = (k: number, px: number, c: string, h: string): void => {
      color.fillStyle = c; color.fillRect(0, y(k) - (px * K) / 2, W, px * K);
      relief.fillStyle = h; relief.fillRect(0, y(k) - (px * K) / 2, W, px * K);
    };
    const n = 360, a = y(kind === MUD ? 0.80 : 0.24), b = y(kind === MUD ? 0.85 : 0.30);
    for (let i = 0; i < n; i++) {
      relief.fillStyle = '#b4b4b4'; relief.fillRect(((i + 0.2) / n) * W, Math.min(a, b), (W / n) * 0.5, Math.abs(b - a));
      color.fillStyle = '#292a2b'; color.fillRect(((i + 0.2) / n) * W, Math.min(a, b), (W / n) * 0.5, Math.abs(b - a));
    }
    for (const k of kind === MUD ? [0.78, 0.87] : [0.22, 0.32, 0.76]) line(k, 3, '#2a2b2c', '#c8c8c8');
    line(0.90, 9, '#28292a', '#bcbcbc');
  }

  const wave = (g: CanvasRenderingContext2D, p: P2[], n: number, close: boolean): void => {
    g.beginPath();
    p.forEach(([w, t], i) => { const X = ((n + t) / N) * W, y = Y(texV(w)); if (i) g.lineTo(X, y); else g.moveTo(X, y); });
    if (close) g.closePath();
  };
  // Over the shoulder a straight side of a block is not straight in the picture
  const bent = (p: P2[]): P2[] => p.flatMap((a, i) => {
    const b = p[(i + 1) % p.length], ks = STATIONS.flatMap((w) => [-w, w]).filter((w) => (w - a[0]) * (w - b[0]) < 0).map((w) => (w - a[0]) / (b[0] - a[0])).sort((x, y) => x - y);
    return [a, ...ks.map((k): P2 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k])];
  });
  const shapes = [...T.blocks].sort((a, b) => a.h - b.h).map((b) => ({ p: bent(b.p), h: b.h }));
  for (let n = -1; n <= N; n++) {
    for (const { p, h } of shapes) {
      wave(color, p, n, true); color.fillStyle = h < 1 ? '#1c1d1e' : '#2c2d2e'; color.fill();
      wave(relief, p, n, true); relief.fillStyle = h < 1 ? '#707070' : '#dcdcdc'; relief.fill();
      wave(rough, p, n, true); rough.fillStyle = '#bcbcbc'; rough.fill();
    }
    for (const s of T.sipes) {
      wave(color, s, n, false); color.strokeStyle = '#121213'; color.lineWidth = 2.6 * K; color.stroke();
      wave(relief, s, n, false); relief.strokeStyle = '#6a6a6a'; relief.lineWidth = 2.6 * K; relief.stroke();
    }
  }

  // Names: read upright on both sides, twice round
  const white = kind === ALL_TERRAIN, mid = kind === MUD ? 0.655 : 0.54, px = (kind === MUD ? 48 : 60) * K;
  for (const top of [true, false]) {
    const y = top ? yA * (1 - mid) : yB + (H - yB) * mid;
    for (const [i, text] of [NAMES[kind], size, NAMES[kind], size].entries()) for (const [g, fill, edge] of [[color, white && !(i & 1) ? '#d9d8d2' : '#343536', '#161617'], [relief, '#f4f4f4', '#707070'], [rough, '#c0c0c0', '#d0d0d0']] as const) {
      g.save();
      g.translate((((top ? 3 - i : i) + 0.5) / 4) * W, y);
      if (top) g.rotate(Math.PI);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = `italic 900 ${Math.round(px * (i & 1 ? 0.62 : 1))}px "Arial Black", Arial, sans-serif`;
      const most = W * 0.21, wide = g.measureText(text).width;
      if (wide > most) g.scale(most / wide, 1);
      g.lineWidth = 5 * K; g.strokeStyle = edge; g.strokeText(text, 0, 0);
      g.fillStyle = fill; g.fillText(text, 0, 0);
      g.restore();
    }
  }

  // Fine grain, so that the rubber is not one flat colour
  const img = color.getImageData(0, 0, W, H), d = img.data;
  for (let i = 0, s = 7; i < d.length; i += 4) { s = (s * 16807) % 2147483647; const k = ((s & 255) / 255 - 0.5) * 7; d[i] += k; d[i + 1] += k; d[i + 2] += k; }
  color.putImageData(img, 0, 0);

  // Relief into a normal map, in place
  const rel = relief.getImageData(0, 0, W, H), src = new Uint8Array(W * H), out = rel.data;
  for (let i = 0; i < src.length; i++) src[i] = out[i * 4];
  for (let y = 0; y < H; y++) {
    const up = (y ? y - 1 : 0) * W, dn = (y < H - 1 ? y + 1 : y) * W, o = y * W;
    for (let x = 0; x < W; x++) {
      const nx = (src[o + (x ? x - 1 : W - 1)] - src[o + (x < W - 1 ? x + 1 : 0)]) / 90, ny = (src[dn + x] - src[up + x]) / 90, l = 127 / Math.sqrt(nx * nx + ny * ny + 1), i = (o + x) * 4;
      out[i] = 128 + nx * l; out[i + 1] = 128 + ny * l; out[i + 2] = 128 + l;
    }
  }
  relief.putImageData(rel, 0, 0);

  const tex = (g: CanvasRenderingContext2D, srgb: boolean): THREE.Texture => {
    const t = new THREE.CanvasTexture(g.canvas);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  const skin = { map: tex(color, true), normalMap: tex(relief, false), roughnessMap: tex(rough, false) };
  skins.set(key, skin);
  return skin;
}
