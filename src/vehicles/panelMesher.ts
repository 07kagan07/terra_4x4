import * as THREE from 'three';

/**
 * Small modelling kernel for the trucks. Body panels are outlines drawn on a smooth parametric surface: the outline is
 * cut out of a grid, every normal comes from the surface itself (so shading is flawless at any tessellation) and the
 * border is rolled over and folded inwards, which is what makes real shut lines and edges that catch the light.
 */

export type V2 = [number, number];
export type V3 = [number, number, number];
/** Writes the point at (u, v) into `out`. */
export type Surface = (u: number, v: number, out: V3) => void;

const TAU = Math.PI * 2;

export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const bump = (x: number, c: number, w: number): number => Math.exp(-((x - c) * (x - c)) / (w * w));

/** Smooth curve through [x, y] keys (Catmull-Rom on uneven keys, constant slope outside). */
export function curve(keys: V2[]): (x: number) => number {
  const n = keys.length;
  const m = keys.map((_, i) => {
    const a = keys[Math.max(0, i - 1)];
    const b = keys[Math.min(n - 1, i + 1)];
    return (b[1] - a[1]) / (b[0] - a[0]);
  });
  return (x) => {
    if (x <= keys[0][0]) return keys[0][1] + m[0] * (x - keys[0][0]);
    if (x >= keys[n - 1][0]) return keys[n - 1][1] + m[n - 1] * (x - keys[n - 1][0]);
    let i = 0;
    while (x > keys[i + 1][0]) i++;
    const w = keys[i + 1][0] - keys[i][0];
    const t = (x - keys[i][0]) / w;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * keys[i][1] +
      (t3 - 2 * t2 + t) * w * m[i] +
      (3 * t2 - 2 * t3) * keys[i + 1][1] +
      (t3 - t2) * w * m[i + 1]
    );
  };
}

/** Straight segments joined by tight radii: pressed sheet metal. Keys are [x, y, radius]. */
export function pressed(keys: V3[]): (x: number) => number {
  const slope: number[] = [];
  for (let i = 0; i < keys.length - 1; i++) slope.push((keys[i + 1][1] - keys[i][1]) / (keys[i + 1][0] - keys[i][0]));
  return (x) => {
    let y = keys[0][1] + slope[0] * (x - keys[0][0]);
    for (let i = 1; i < keys.length - 1; i++) {
      const d = x - keys[i][0];
      const r = keys[i][2];
      y += (slope[i] - slope[i - 1]) * 0.5 * (d + Math.sqrt(d * d + r * r) - r * 0.35);
    }
    return y;
  };
}

/** Polygon with rounded corners: points are [u, v, radius]. */
export function rounded(pts: Array<[number, number, number?]>, seg = 5): V2[] {
  const out: V2[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const r = p[2] ?? 0;
    const a = pts[(i + n - 1) % n];
    const b = pts[(i + 1) % n];
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]);
    const lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
    if (r <= 0 || la < 1e-6 || lb < 1e-6) {
      out.push([p[0], p[1]]);
      continue;
    }
    const ax = (a[0] - p[0]) / la;
    const ay = (a[1] - p[1]) / la;
    const bx = (b[0] - p[0]) / lb;
    const by = (b[1] - p[1]) / lb;
    const cos = clamp(ax * bx + ay * by, -0.9999, 0.9999);
    if (cos < -0.998) {
      out.push([p[0], p[1]]);
      continue;
    }
    const d = Math.min(r / Math.tan(Math.acos(cos) / 2), la * 0.49, lb * 0.49);
    for (let k = 0; k <= seg; k++) {
      const t = k / seg;
      const q = 1 - t;
      out.push([
        p[0] + ax * d * q * q + bx * d * t * t,
        p[1] + ay * d * q * q + by * d * t * t
      ]);
    }
  }
  return out;
}

export function densify(loop: V2[], step: number, closed = true): V2[] {
  const out: V2[] = [];
  const n = loop.length;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = loop[i];
    const b = loop[(i + 1) % n];
    const k = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let j = 0; j < k; j++) out.push([lerp(a[0], b[0], j / k), lerp(a[1], b[1], j / k)]);
  }
  if (!closed) out.push(loop[n - 1]);
  return out;
}

function area(l: V2[]): number {
  let s = 0;
  for (let i = 0, j = l.length - 1; i < l.length; j = i++) s += l[j][0] * l[i][1] - l[i][0] * l[j][1];
  return s / 2;
}

function clean(l: V2[]): V2[] {
  const out: V2[] = [];
  for (const p of l) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 2e-4) out.push(p);
  }
  while (out.length > 3 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < 2e-4) out.pop();
  return out;
}

/** Clipping a concave outline leaves there-and-back spikes along the cut; they upset the triangulator. */
function despike(l: V2[]): V2[] {
  let out = l;
  for (let changed = true; changed && out.length >= 3; ) {
    changed = false;
    for (let i = 0; i < out.length; i++) {
      const a = out[(i + out.length - 1) % out.length];
      const p = out[i];
      const b = out[(i + 1) % out.length];
      const ux = p[0] - a[0], uy = p[1] - a[1], vx = b[0] - p[0], vy = b[1] - p[1];
      const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
      if (lu < 1e-7 || lv < 1e-7 || (Math.abs(ux * vy - uy * vx) < 1e-6 * lu * lv && ux * vx + uy * vy < 0)) {
        out = out.filter((_, j) => j !== i);
        changed = true;
        break;
      }
    }
  }
  return out;
}

/** Outward unit miter per vertex for a loop whose material lies on the left. */
function miters(l: V2[]): V2[] {
  const n = l.length;
  return l.map((p, i) => {
    const a = l[(i + n - 1) % n];
    const b = l[(i + 1) % n];
    const l1 = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1;
    const l2 = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1;
    const n1x = (p[1] - a[1]) / l1;
    const n1y = -(p[0] - a[0]) / l1;
    const n2x = (b[1] - p[1]) / l2;
    const n2y = -(b[0] - p[0]) / l2;
    let mx = n1x + n2x;
    let my = n1y + n2y;
    const ml = Math.hypot(mx, my) || 1;
    mx /= ml;
    my /= ml;
    const k = Math.min(1.8, 1 / Math.max(0.3, mx * n1x + my * n1y));
    return [mx * k, my * k];
  });
}

export function inset(l: V2[], d: number): V2[] {
  const ccw = area(l) > 0 ? l : [...l].reverse();
  const m = miters(ccw);
  return ccw.map((p, i) => [p[0] - m[i][0] * d, p[1] - m[i][1] * d]);
}

/** Cuts holes into an outline with zero-width slits so that it can be clipped as one loop. */
function bridge(outer: V2[], holes: V2[][]): V2[] {
  let loop = outer;
  for (const h of [...holes].sort((a, b) => Math.max(...b.map((p) => p[0])) - Math.max(...a.map((p) => p[0])))) {
    let best = Infinity;
    let bi = 0;
    let bj = 0;
    for (let i = 0; i < loop.length; i++) {
      for (let j = 0; j < h.length; j++) {
        const d = (loop[i][0] - h[j][0]) ** 2 + (loop[i][1] - h[j][1]) ** 2;
        if (d < best) {
          best = d;
          bi = i;
          bj = j;
        }
      }
    }
    loop = [...loop.slice(0, bi + 1), ...h.slice(bj), ...h.slice(0, bj + 1), ...loop.slice(bi)];
  }
  return loop;
}

function clipHalf(poly: V2[], axis: 0 | 1, at: number, keepGreater: boolean): V2[] {
  const out: V2[] = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const ia = keepGreater ? a[axis] >= at : a[axis] <= at;
    const ib = keepGreater ? b[axis] >= at : b[axis] <= at;
    if (ia) out.push(a);
    if (ia !== ib && a[axis] !== at && b[axis] !== at) {
      const t = (at - a[axis]) / (b[axis] - a[axis]);
      const o = (1 - axis) as 0 | 1;
      const p: V2 = [0, 0];
      p[axis] = at;
      p[o] = a[o] + (b[o] - a[o]) * t;
      out.push(p);
    }
  }
  return out;
}

export function lines(a: number, b: number, step: number, extra: number[] = [], fine: V3[] = []): number[] {
  const n = Math.max(1, Math.ceil((b - a) / step));
  const set: number[] = [];
  for (let i = 0; i <= n; i++) set.push(lerp(a, b, i / n));
  for (const [c0, c1, s] of fine) {
    const k = Math.max(1, Math.round((c1 - c0) / s));
    for (let i = 0; i <= k; i++) set.push(lerp(c0, c1, i / k));
  }
  for (const e of extra) set.push(e);
  set.sort((x, y) => x - y);
  const out: number[] = [];
  for (const v of set) if (v >= a - 1e-9 && v <= b + 1e-9 && (!out.length || v - out[out.length - 1] > 0.0035)) out.push(v);
  return out;
}

/** Growing vertex store of one draw call. */
export class Sink {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  prm: number[] = [];
  bone: number[] = [];
  idx: number[] = [];
  constructor(readonly attrs: { uv?: boolean; color?: boolean; prm?: boolean; bone?: boolean }) {}

  get count(): number {
    return this.pos.length / 3;
  }

  toGeometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    const n = new Int16Array((this.nor.length / 3) * 4);
    for (let i = 0, j = 0; i < this.nor.length; i += 3, j += 4) {
      n[j] = Math.round(this.nor[i] * 32767);
      n[j + 1] = Math.round(this.nor[i + 1] * 32767);
      n[j + 2] = Math.round(this.nor[i + 2] * 32767);
    }
    g.setAttribute('normal', new THREE.BufferAttribute(n, 4, true));
    if (this.attrs.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    const u8 = (a: number[]) => new Uint8Array(a.map((v) => Math.round(clamp(v, 0, 1) * 255)));
    if (this.attrs.color) g.setAttribute('color', new THREE.BufferAttribute(u8(this.col), 4, true));
    if (this.attrs.prm) g.setAttribute('aPrm', new THREE.BufferAttribute(u8(this.prm), 4, true));
    if (this.attrs.bone) {
      const c = this.count;
      const bi = new Uint8Array(c * 4);
      const bw = new Uint8Array(c * 4);
      for (let i = 0; i < c; i++) {
        bi[i * 4] = this.bone[i];
        bw[i * 4] = 255;
      }
      g.setAttribute('skinIndex', new THREE.BufferAttribute(bi, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(bw, 4, true));
    }
    g.setIndex(new THREE.BufferAttribute(this.count > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx), 1));
    g.computeBoundingSphere();
    g.userData.shared = true;
    return g;
  }
}

export interface Look {
  color: number;
  rough: number;
  metal: number;
  alpha?: number;
  /** 0..1: how much road dirt sticks here */
  dirt?: number;
}

export interface PanelOptions {
  holes?: V2[][];
  /** grid spacing along u and v */
  du?: number;
  dv?: number;
  /** extra grid lines / refined bands */
  us?: number[];
  vs?: number[];
  fineU?: V3[];
  fineV?: V3[];
  /** half shut-line gap taken off every border */
  gap?: number;
  /** edge roll radius and depth of the fold behind it */
  r?: number;
  depth?: number;
  seg?: number;
  /** offset along the surface normal */
  off?: number;
  /** a direction the outside faces, used to orient triangles */
  out?: V3;
  /** outline sampling step */
  step?: number;
  /** only the rolled edge, without the face */
  edgeOnly?: boolean;
  /** planar uv window written into the uv attribute: [u0, v0, u1, v1] -> [0..1] mapped into atlas rect */
  uvRect?: [number, number, number, number];
  atlas?: [number, number, number, number];
  /** 0..1: how much light reaches the surface at (u, v), for the soft shade beside whatever stands on it */
  shade?: (u: number, v: number) => number;
}

const _p: V3 = [0, 0, 0];
const _a: V3 = [0, 0, 0];
const _b: V3 = [0, 0, 0];

/** Writes parts into sinks through a transform, with a current look, a mirrored-copy helper and a current bone. */
export class Kit {
  sink!: Sink;
  look: Look = { color: 0xffffff, rough: 0.5, metal: 0 };
  bone = 0;
  /** 0..1 how much light reaches the vertices being written */
  occ = 1;
  /** Underbody parts skip the bevel on their round ends. */
  plainRounds = false;
  private m = new THREE.Matrix4();
  private stack: THREE.Matrix4[] = [];
  private rgb: V3 = [1, 1, 1];
  constructor(readonly sinks: Sink[]) {}

  to(s: Sink, look?: Look): this {
    this.sink = s;
    if (look) this.use(look);
    return this;
  }

  use(look: Look): this {
    this.look = look;
    const c = new THREE.Color(look.color);
    // Vertex colours are linear; stored as square roots so that 8 bits resolve the dark plastics.
    this.rgb = [Math.sqrt(c.r), Math.sqrt(c.g), Math.sqrt(c.b)];
    return this;
  }

  at(x: number, y: number, z: number, fn: () => void, rx = 0, ry = 0, rz = 0, s = 1): void {
    const t = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
      new THREE.Vector3(s, s, s)
    );
    this.push(t, fn);
  }

  push(t: THREE.Matrix4, fn: () => void): void {
    this.stack.push(this.m);
    this.m = this.m.clone().multiply(t);
    fn();
    this.m = this.stack.pop()!;
  }

  /** Parts of an articulated group are written in that group's own space. */
  onBone(i: number, fn: () => void): void {
    this.stack.push(this.m);
    const b = this.bone;
    this.m = new THREE.Matrix4();
    this.bone = i;
    fn();
    this.bone = b;
    this.m = this.stack.pop()!;
  }

  /** Runs `fn` once and adds its mirror image across the centre plane. */
  sym(fn: () => void): void {
    const v0 = this.sinks.map((s) => s.count);
    const i0 = this.sinks.map((s) => s.idx.length);
    fn();
    this.sinks.forEach((s, k) => {
      const a = v0[k];
      const b = s.count;
      const d = b - a;
      if (!d) return;
      for (let i = a; i < b; i++) {
        s.pos.push(-s.pos[i * 3], s.pos[i * 3 + 1], s.pos[i * 3 + 2]);
        s.nor.push(-s.nor[i * 3], s.nor[i * 3 + 1], s.nor[i * 3 + 2]);
        s.uv.push(s.uv[i * 2], s.uv[i * 2 + 1]);
        for (let c = 0; c < 4; c++) {
          s.col.push(s.col[i * 4 + c]);
          s.prm.push(s.prm[i * 4 + c]);
        }
        s.bone.push(s.bone[i]);
      }
      const e = s.idx.length;
      for (let i = i0[k]; i < e; i += 3) s.idx.push(s.idx[i] + d, s.idx[i + 2] + d, s.idx[i + 1] + d);
    });
  }

  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, u = 0, v = 0): number {
    const e = this.m.elements;
    const s = this.sink;
    s.pos.push(
      e[0] * x + e[4] * y + e[8] * z + e[12],
      e[1] * x + e[5] * y + e[9] * z + e[13],
      e[2] * x + e[6] * y + e[10] * z + e[14]
    );
    const X = e[0] * nx + e[4] * ny + e[8] * nz;
    const Y = e[1] * nx + e[5] * ny + e[9] * nz;
    const Z = e[2] * nx + e[6] * ny + e[10] * nz;
    const l = Math.hypot(X, Y, Z) || 1;
    s.nor.push(X / l, Y / l, Z / l);
    s.uv.push(u, v);
    s.col.push(this.rgb[0], this.rgb[1], this.rgb[2], this.look.alpha ?? 1);
    s.prm.push(this.look.rough, this.look.metal, this.look.dirt ?? 0.5, this.occ);
    s.bone.push(this.bone);
    return s.count - 1;
  }

  tri(a: number, b: number, c: number, flip = false): void {
    if (flip) this.sink.idx.push(a, c, b);
    else this.sink.idx.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number, flip = false): void {
    this.tri(a, b, c, flip);
    this.tri(a, c, d, flip);
  }

  /** Surface point and unit normal; `sgn` orients the normal. */
  private eval(f: Surface, u: number, v: number, sgn: number, p: V3, n: V3): void {
    const e = 0.0015;
    f(u, v, p);
    f(u + e, v, _a);
    f(u, v + e, _b);
    const ax = _a[0] - p[0];
    const ay = _a[1] - p[1];
    const az = _a[2] - p[2];
    const bx = _b[0] - p[0];
    const by = _b[1] - p[1];
    const bz = _b[2] - p[2];
    n[0] = (ay * bz - az * by) * sgn;
    n[1] = (az * bx - ax * bz) * sgn;
    n[2] = (ax * by - ay * bx) * sgn;
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    n[0] /= l;
    n[1] /= l;
    n[2] /= l;
  }

  private orient(f: Surface, u: number, v: number, out: V3): number {
    const p: V3 = [0, 0, 0];
    const n: V3 = [0, 0, 0];
    this.eval(f, u, v, 1, p, n);
    return n[0] * out[0] + n[1] * out[1] + n[2] * out[2] >= 0 ? 1 : -1;
  }

  /** A sheet-metal panel: outline on a surface, rolled edge, inward fold. */
  panel(f: Surface, outline: V2[], o: PanelOptions = {}): void {
    const { du = 0.06, dv = 0.05, gap = 0, r = 0.005, depth = 0.014, seg = 1, off = 0, step = 0.055 } = o;
    let outer = clean(densify(outline, step));
    if (area(outer) < 0) outer.reverse();
    if (gap) outer = clean(inset(outer, gap));
    const holes = (o.holes ?? []).map((h) => {
      let l = clean(densify(h, step));
      if (area(l) < 0) l.reverse();
      if (gap) l = clean(inset(l, -gap));
      return l.reverse();
    });
    let cu = 0;
    let cv = 0;
    for (const p of outer) {
      cu += p[0];
      cv += p[1];
    }
    cu /= outer.length;
    cv /= outer.length;
    const sgn = this.orient(f, cu, cv, o.out ?? [1, 0, 0]);
    const flip = sgn < 0;
    const p: V3 = [0, 0, 0];
    const n: V3 = [0, 0, 0];
    const uvOf = (u: number, v: number): V2 => {
      if (!o.uvRect || !o.atlas) return [0, 0];
      const a = (u - o.uvRect[0]) / (o.uvRect[2] - o.uvRect[0]);
      const b = (v - o.uvRect[1]) / (o.uvRect[3] - o.uvRect[1]);
      return [lerp(o.atlas[0], o.atlas[2], a), lerp(o.atlas[1], o.atlas[3], b)];
    };

    const insetLoop = (l: V2[]): V2[] => {
      if (r <= 0) return l;
      const m = miters(l);
      return l.map((q, i) => [q[0] - m[i][0] * r, q[1] - m[i][1] * r]);
    };
    const loops = [outer, ...holes];
    const inner = loops.map(insetLoop);

    if (!o.edgeOnly) {
      const poly = inner.length > 1 ? bridge(inner[0], inner.slice(1)) : inner[0];
      let u0 = Infinity;
      let u1 = -Infinity;
      let v0 = Infinity;
      let v1 = -Infinity;
      for (const q of poly) {
        u0 = Math.min(u0, q[0]);
        u1 = Math.max(u1, q[0]);
        v0 = Math.min(v0, q[1]);
        v1 = Math.max(v1, q[1]);
      }
      const us = lines(u0, u1, du, o.us, o.fineU);
      const vs = lines(v0, v1, dv, o.vs, o.fineV);
      const map = new Map<number, number>();
      const id = (q: V2): number => {
        const key = Math.round((q[0] - u0) * 5e4) * 4e6 + Math.round((q[1] - v0) * 5e4);
        let i = map.get(key);
        if (i === undefined) {
          this.eval(f, q[0], q[1], sgn, p, n);
          const t = uvOf(q[0], q[1]), open = this.occ;
          if (o.shade) this.occ = open * o.shade(q[0], q[1]);
          i = this.vert(p[0] + n[0] * off, p[1] + n[1] * off, p[2] + n[2] * off, n[0], n[1], n[2], t[0], t[1]);
          this.occ = open;
          map.set(key, i);
        }
        return i;
      };
      // Beside a hole a cell can fall apart into pieces joined by a hairline, which ear clipping may bridge right
      // across the opening. The areas then disagree, and the cell is halved until every piece is simple.
      const fill = (cell: V2[], depthLeft: number): void => {
        const whole = Math.abs(area(cell));
        if (cell.length < 3 || whole < 1e-8) return;
        const tris = THREE.ShapeUtils.triangulateShape(cell.map((q) => new THREE.Vector2(q[0], q[1])), []);
        let sum = 0;
        for (const t of tris) sum += Math.abs(area([cell[t[0]], cell[t[1]], cell[t[2]]]));
        if (depthLeft > 0 && Math.abs(sum - whole) > 1e-6 + whole * 1e-4) {
          const a = cell.map((q) => q[0]), b = cell.map((q) => q[1]);
          const a0 = Math.min(...a), a1 = Math.max(...a), b0 = Math.min(...b), b1 = Math.max(...b);
          const ax = a1 - a0 > b1 - b0 ? 0 : 1, mid = ax ? (b0 + b1) / 2 : (a0 + a1) / 2;
          for (const side of [true, false]) {
            const half = clipHalf(cell, ax, mid, side);
            if (half.length >= 3) fill(half.length > 4 ? despike(half) : half, depthLeft - 1);
          }
          return;
        }
        for (const t of tris) {
          const s = area([cell[t[0]], cell[t[1]], cell[t[2]]]);
          if (Math.abs(s) < 1e-10) continue;
          const A = id(cell[t[0]]);
          const B = id(cell[t[1]]);
          const C = id(cell[t[2]]);
          if (A !== B && B !== C && A !== C) this.tri(A, B, C, flip !== s < 0);
        }
      };
      for (let j = 0; j < vs.length - 1; j++) {
        const row = clipHalf(clipHalf(poly, 1, vs[j], true), 1, vs[j + 1], false);
        if (row.length < 3) continue;
        for (let i = 0; i < us.length - 1; i++) {
          let cell = clipHalf(clipHalf(row, 0, us[i], true), 0, us[i + 1], false);
          if (cell.length < 3 || Math.abs(area(cell)) < 1e-8) continue;
          if (cell.length > 4) cell = despike(cell);
          if (cell.length === 4 && Math.abs(area(cell) - (us[i + 1] - us[i]) * (vs[j + 1] - vs[j])) < 1e-7) {
            this.quad(id(cell[0]), id(cell[1]), id(cell[2]), id(cell[3]), flip);
            continue;
          }
          fill(cell, 7);
        }
      }
    }

    if (r <= 0 && depth <= 0) return;
    const rows = (r > 0 ? seg : 0) + (depth > 0 ? 1 : 0);
    loops.forEach((loop, li) => {
      const m = miters(loop);
      const base: number[] = [];
      const N = loop.length;
      const q: V3 = [0, 0, 0];
      const e: V3 = [0, 0, 0];
      for (let i = 0; i < N; i++) {
        const iu = inner[li][i][0];
        const iv = inner[li][i][1];
        this.eval(f, iu, iv, sgn, p, n);
        const ml = Math.hypot(m[i][0], m[i][1]) || 1;
        f(iu + (m[i][0] / ml) * 0.002, iv + (m[i][1] / ml) * 0.002, e);
        let ex = e[0] - p[0];
        let ey = e[1] - p[1];
        let ez = e[2] - p[2];
        const el = Math.hypot(ex, ey, ez) || 1;
        ex /= el;
        ey /= el;
        ez /= el;
        for (let k = 0; k <= rows; k++) {
          const th = r > 0 ? (Math.min(k, seg) / seg) * (Math.PI / 2) : Math.PI / 2;
          const s = Math.sin(th);
          const c = Math.cos(th);
          const back = r > 0 ? r * (1 - c) + (k > seg ? depth : 0) : k * depth;
          const w = r * s;
          f(iu + m[i][0] * w, iv + m[i][1] * w, q);
          const t = uvOf(iu + m[i][0] * w, iv + m[i][1] * w);
          const open = this.occ;
          if (o.shade) this.occ = open * o.shade(iu, iv);
          // Light dies quickly inside a shut line
          if (depth >= 0.012 && k >= (r > 0 ? seg : 0)) this.occ *= k > (r > 0 ? seg : 0) ? 0.02 : 0.42;
          const id = this.vert(
            q[0] + n[0] * (off - back),
            q[1] + n[1] * (off - back),
            q[2] + n[2] * (off - back),
            n[0] * c + ex * s,
            n[1] * c + ey * s,
            n[2] * c + ez * s,
            t[0],
            t[1]
          );
          this.occ = open;
          if (k === 0) base.push(id);
        }
      }
      for (let i = 0; i < N; i++) {
        const a = base[i];
        const b = base[(i + 1) % N];
        for (let k = 0; k < rows; k++) this.quad(a + k, a + k + 1, b + k + 1, b + k, flip);
      }
    });
  }

  /** Regular grid over [0,1]² with normals taken from the function. */
  patch(nu: number, nv: number, f: Surface, out: V3 | null, uvRect?: [number, number, number, number], us?: number[], vs?: number[]): void {
    const sgn = out ? this.orient(f, 0.5, 0.5, out) : 1;
    const p: V3 = [0, 0, 0];
    const n: V3 = [0, 0, 0];
    const U = us ?? Array.from({ length: nu + 1 }, (_, i) => i / nu);
    const V = vs ?? Array.from({ length: nv + 1 }, (_, i) => i / nv);
    const w = U.length;
    const base = this.sink.count;
    for (const v of V) {
      for (const u of U) {
        // One-sided differences fold over at the far border, so step back there.
        const uu = u > 0.998 ? u - 0.0016 : u;
        const vv = v > 0.998 ? v - 0.0016 : v;
        this.eval(f, uu, vv, sgn, p, n);
        f(u, v, p);
        this.vert(p[0], p[1], p[2], n[0], n[1], n[2], uvRect ? lerp(uvRect[0], uvRect[2], u) : 0, uvRect ? lerp(uvRect[1], uvRect[3], v) : 0);
      }
    }
    for (let j = 0; j < V.length - 1; j++) {
      for (let i = 0; i < w - 1; i++) {
        const a = base + j * w + i;
        this.quad(a, a + 1, a + w + 1, a + w, sgn < 0);
      }
    }
  }

  /** Moulding laid along a path on a surface: rubber seals, chrome strips, light guides. Path runs in (u, v). */
  bead(f: Surface, path: V2[], w: number, d: number, o: { closed?: boolean; off?: number; out?: V3; step?: number } = {}): void {
    const { closed = false, off = 0, step = 0.07 } = o;
    const l = densify(path, step, closed);
    const N = l.length;
    const sgn = this.orient(f, l[0][0], l[0][1], o.out ?? [1, 0, 0]);
    const p: V3 = [0, 0, 0];
    const n: V3 = [0, 0, 0];
    const q: V3 = [0, 0, 0];
    const prof: Array<[number, number, number, number]> = [
      [-0.5, 0, -1, 0.05],
      [-0.36, 0.86, -0.55, 0.83],
      [0.36, 0.86, 0.55, 0.83],
      [0.5, 0, 1, 0.05]
    ];
    const K = prof.length;
    const base = this.sink.count;
    for (let i = 0; i < N; i++) {
      const a = l[closed ? (i + N - 1) % N : Math.max(0, i - 1)];
      const b = l[closed ? (i + 1) % N : Math.min(N - 1, i + 1)];
      const tl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = (b[1] - a[1]) / tl;
      const ny = -(b[0] - a[0]) / tl;
      this.eval(f, l[i][0], l[i][1], sgn, p, n);
      f(l[i][0] + nx * 0.002, l[i][1] + ny * 0.002, q);
      const sx = (q[0] - p[0]) / 0.002;
      const sy = (q[1] - p[1]) / 0.002;
      const sz = (q[2] - p[2]) / 0.002;
      for (const [s, h, ns, nh] of prof) {
        f(l[i][0] + nx * s * w, l[i][1] + ny * s * w, q);
        const t = off + d * h;
        this.vert(q[0] + n[0] * t, q[1] + n[1] * t, q[2] + n[2] * t, sx * ns + n[0] * nh, sy * ns + n[1] * nh, sz * ns + n[2] * nh, i / N, s + 0.5);
      }
    }
    for (let i = 0; i < (closed ? N : N - 1); i++) {
      const a = base + i * K;
      const b = base + ((i + 1) % N) * K;
      for (let k = 0; k < K - 1; k++) this.quad(a + k, a + k + 1, b + k + 1, b + k, sgn < 0);
    }
    if (!closed) {
      for (const [i, fl] of [[0, sgn > 0], [N - 1, sgn < 0]] as Array<[number, boolean]>) {
        const a = base + i * K;
        for (let k = 1; k < K - 1; k++) this.tri(a, a + k, a + k + 1, fl);
      }
    }
  }

  /** Box with softened edges (44 triangles): shading rolls over the edges like a small radius. */
  box(w: number, h: number, l: number, x: number, y: number, z: number, r = 0.006, rx = 0, ry = 0, rz = 0): void {
    const go = (): void => {
      const H: V3 = [w / 2, h / 2, l / 2];
      const c = Math.min(r, H[0] * 0.98, H[1] * 0.98, H[2] * 0.98);
      const ids: number[][][] = [];
      for (let ax = 0; ax < 3; ax++) {
        ids[ax] = [];
        for (const s of [0, 1]) {
          const list: number[] = [];
          const b = (ax + 1) % 3;
          const d = (ax + 2) % 3;
          for (const sb of [-1, 1]) {
            for (const sd of [-1, 1]) {
              const p: V3 = [0, 0, 0];
              p[ax] = (s ? 1 : -1) * H[ax];
              p[b] = sb * (H[b] - c);
              p[d] = sd * (H[d] - c);
              const n: V3 = [0, 0, 0];
              n[ax] = s ? 1 : -1;
              list.push(this.vert(p[0], p[1], p[2], n[0], n[1], n[2]));
            }
          }
          ids[ax][s] = list;
          this.quad(list[0], list[2], list[3], list[1], s === 0);
        }
      }
      // edge strips and corner triangles share the face vertices
      const v = (ax: number, sx: number, sy: number, sz: number): number => {
        const sg = [sx, sy, sz];
        const b = (ax + 1) % 3;
        const d = (ax + 2) % 3;
        return ids[ax][sg[ax]][sg[b] * 2 + sg[d]];
      };
      for (let ax = 0; ax < 3; ax++) {
        const b = (ax + 1) % 3;
        const d = (ax + 2) % 3;
        for (const sb of [0, 1]) {
          for (const sd of [0, 1]) {
            const s0 = [0, 0, 0];
            const s1 = [0, 0, 0];
            s1[ax] = 1;
            s0[b] = s1[b] = sb;
            s0[d] = s1[d] = sd;
            this.quad(
              v(b, s0[0], s0[1], s0[2]),
              v(b, s1[0], s1[1], s1[2]),
              v(d, s1[0], s1[1], s1[2]),
              v(d, s0[0], s0[1], s0[2]),
              sb === sd
            );
          }
        }
      }
      for (const a of [0, 1]) {
        for (const b of [0, 1]) {
          for (const d of [0, 1]) this.tri(v(0, a, b, d), v(1, a, b, d), v(2, a, b, d), (a + b + d) % 2 === 0);
        }
      }
    };
    if (rx || ry || rz) this.at(x, y, z, go, rx, ry, rz);
    else this.push(new THREE.Matrix4().makeTranslation(x, y, z), go);
  }

  /** Rounded, optionally deformed block: cushions, mirror shells, castings. */
  pillow(w: number, h: number, l: number, r: number, seg = 2, warp?: (p: V3) => void): void {
    // Small radii read as round through their normals alone
    if (r <= 0.03) seg = 1;
    const H: V3 = [w / 2, h / 2, l / 2];
    const line = (half: number): number[] => {
      const c = half - Math.min(r, half);
      const o: number[] = [];
      for (let i = 0; i <= seg; i++) o.push(-half - 0 + (half - c) * (i / seg));
      if (c > 1e-6) for (let i = 0; i <= seg; i++) o.push(c + (half - c) * (i / seg));
      else for (let i = 1; i <= seg; i++) o.push((half * i) / seg);
      return o;
    };
    for (let ax = 0; ax < 3; ax++) {
      const b = (ax + 1) % 3;
      const d = (ax + 2) % 3;
      const lb = line(H[b]);
      const ld = line(H[d]);
      for (const s of [-1, 1]) {
        const at = (u: number, v: number, out: V3): void => {
          const p: V3 = [0, 0, 0];
          p[ax] = s * H[ax];
          p[b] = u;
          p[d] = v;
          const q: V3 = [0, 0, 0];
          let len = 0;
          for (let i = 0; i < 3; i++) {
            const c = H[i] - Math.min(r, H[i]);
            q[i] = clamp(p[i], -c, c);
            len += (p[i] - q[i]) ** 2;
          }
          len = Math.sqrt(len) || 1;
          for (let i = 0; i < 3; i++) out[i] = q[i] + ((p[i] - q[i]) / len) * Math.min(r, H[0], H[1], H[2]);
          if (warp) warp(out);
        };
        const base = this.sink.count;
        const p: V3 = [0, 0, 0];
        const n: V3 = [0, 0, 0];
        for (const u of lb) {
          for (const v of ld) {
            const uu = clamp(u, -H[b] + 0.0005, H[b] - 0.002);
            const vv = clamp(v, -H[d] + 0.0005, H[d] - 0.002);
            this.eval(at, uu, vv, s, p, n);
            at(u, v, p);
            this.vert(p[0], p[1], p[2], n[0], n[1], n[2]);
          }
        }
        const W = ld.length;
        for (let i = 0; i < lb.length - 1; i++) {
          for (let j = 0; j < W - 1; j++) {
            const a = base + i * W + j;
            this.quad(a, a + W, a + W + 1, a + 1, s < 0);
          }
        }
      }
    }
  }

  /** Rough-hewn block: broken faces, chipped edges */
  patchStone(w: number, h: number, l: number): void {
    const H: V3 = [w / 2, h / 2, l / 2], r = 0.035, seed = w * 31 + l * 17;
    const rough = (x: number, y: number, z: number): number => {
      const a = Math.sin(x * 9 + y * 14 + seed) * Math.sin(z * 8 - y * 11 + seed * 2), b = Math.sin(x * 23 - z * 19 + y * 27 + seed), c = Math.sin(x * 47 + z * 53) * Math.sin(y * 61 + seed);
      return a * 0.02 + Math.abs(b) * 0.012 + c * 0.005 - 0.02;
    };
    for (let ax = 0; ax < 3; ax++) for (const s of [-1, 1]) {
      const b = (ax + 1) % 3, d = (ax + 2) % 3, out: V3 = [0, 0, 0];
      out[ax] = s;
      this.patch(Math.ceil(H[b] * 22), Math.ceil(H[d] * 22), (u, v, o) => {
        const p: V3 = [0, 0, 0];
        p[ax] = s * H[ax]; p[b] = (2 * u - 1) * H[b]; p[d] = (2 * v - 1) * H[d];
        const q = p.map((e, i) => clamp(e, r - H[i], H[i] - r)), m = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) || 1, t = r + rough(q[0], q[1], q[2]);
        for (let i = 0; i < 3; i++) o[i] = q[i] + ((p[i] - q[i]) / m) * t;
      }, out);
    }
  }

  /** Turned part along +Z: profile points are [radius, z]. Hard edges where a point is repeated. */
  lathe(prof: V2[], seg = 20, a0 = 0, a1 = TAU): void {
    const K = prof.length;
    const base = this.sink.count;
    for (let i = 0; i <= seg; i++) {
      const a = lerp(a0, a1, i / seg);
      const c = Math.cos(a);
      const s = Math.sin(a);
      for (let k = 0; k < K; k++) {
        const same = (x: V2, y: V2): boolean => Math.abs(x[0] - y[0]) + Math.abs(x[1] - y[1]) < 1e-7;
        const pa = k > 0 && !same(prof[k - 1], prof[k]) ? prof[k - 1] : prof[k];
        const pb = k < K - 1 && !same(prof[k + 1], prof[k]) ? prof[k + 1] : prof[k];
        const dr = pb[0] - pa[0];
        const dz = pb[1] - pa[1];
        const l = Math.hypot(dr, dz) || 1;
        const nr = -dz / l;
        const nz = dr / l;
        this.vert(prof[k][0] * c, prof[k][0] * s, prof[k][1], nr * c, nr * s, nz);
      }
    }
    for (let i = 0; i < seg; i++) {
      for (let k = 0; k < K - 1; k++) {
        const a = base + i * K + k;
        const r0 = prof[k][0];
        const r1 = prof[k + 1][0];
        if (Math.abs(r0 - r1) + Math.abs(prof[k][1] - prof[k + 1][1]) < 1e-7) continue;
        if (r1 > 1e-6) this.tri(a, a + 1, a + K + 1);
        if (r0 > 1e-6) this.tri(a, a + K + 1, a + K);
      }
    }
  }

  /** Round bar through points. */
  tube(pts: V3[], r: number, seg = 10, o: { smooth?: number; cap?: boolean; closed?: boolean; sy?: number } = {}): void {
    const vec = pts.map((p) => new THREE.Vector3(...p));
    let list = vec;
    if (o.smooth) {
      list = new THREE.CatmullRomCurve3(vec, !!o.closed, 'centripetal').getPoints(o.smooth);
      if (o.closed) list.pop();
    }
    const N = list.length;
    const t = new THREE.Vector3();
    const nrm = new THREE.Vector3();
    const bin = new THREE.Vector3();
    const base = this.sink.count;
    for (let i = 0; i < N; i++) {
      const a = list[o.closed ? (i + N - 1) % N : Math.max(0, i - 1)];
      const b = list[o.closed ? (i + 1) % N : Math.min(N - 1, i + 1)];
      t.subVectors(b, a).normalize();
      if (i === 0) nrm.set(0, 1, 0);
      if (Math.abs(nrm.dot(t)) > 0.95) nrm.set(1, 0, 0);
      nrm.addScaledVector(t, -nrm.dot(t)).normalize();
      bin.crossVectors(t, nrm);
      for (let k = 0; k < seg; k++) {
        const an = (k / seg) * TAU;
        const c = Math.cos(an);
        const s = Math.sin(an) * (o.sy ?? 1);
        const nx = nrm.x * c + bin.x * s;
        const ny = nrm.y * c + bin.y * s;
        const nz = nrm.z * c + bin.z * s;
        this.vert(list[i].x + nx * r, list[i].y + ny * r, list[i].z + nz * r, nx, ny, nz);
      }
    }
    for (let i = 0; i < (o.closed ? N : N - 1); i++) {
      for (let k = 0; k < seg; k++) {
        const a = base + i * seg;
        const b = base + ((i + 1) % N) * seg;
        const k1 = (k + 1) % seg;
        this.quad(a + k, a + k1, b + k1, b + k);
      }
    }
    if (o.cap !== false && !o.closed) {
      for (const e of [0, N - 1]) {
        const d = new THREE.Vector3().subVectors(list[e], list[e ? e - 1 : 1]).normalize();
        const c = this.vert(list[e].x, list[e].y, list[e].z, d.x, d.y, d.z);
        for (let k = 0; k < seg; k++) {
          const j = (base + e * seg + k) * 3;
          const s = this.sink;
          // Copy raw (already transformed) positions with the cap normal.
          const id = this.vert(0, 0, 0, d.x, d.y, d.z);
          s.pos[id * 3] = s.pos[j];
          s.pos[id * 3 + 1] = s.pos[j + 1];
          s.pos[id * 3 + 2] = s.pos[j + 2];
        }
        for (let k = 0; k < seg; k++) this.tri(c, c + 1 + k, c + 1 + ((k + 1) % seg), e === 0);
      }
    }
  }

  cyl(r: number, len: number, x: number, y: number, z: number, axis: 'x' | 'y' | 'z' = 'y', seg = 12, r2 = r): void {
    const b = Math.min(0.004, len * 0.2, r * 0.3, r2 * 0.3);
    const h = len / 2;
    const prof: V2[] = this.plainRounds ? [[0, h], [r2, h], [r2, h], [r, -h], [r, -h], [0, -h]] : [
      [0, h],
      [r2 - b, h],
      [r2 - b, h],
      [r2, h - b],
      [r2, h - b],
      [r, -h + b],
      [r, -h + b],
      [r - b, -h],
      [r - b, -h],
      [0, -h]
    ];
    this.at(x, y, z, () => this.lathe(prof, seg), axis === 'y' ? -Math.PI / 2 : 0, axis === 'x' ? Math.PI / 2 : 0, 0);
  }
}

/** Body outline seen from above, walked from the nose along the left side to the tail. */
export class PlanCurve {
  private x: number[] = [];
  private z: number[] = [];
  private nx: number[] = [];
  private nz: number[] = [];
  /** first sample at or in front of evenly spaced z */
  private byZ: number[] = [];
  readonly length: number;
  private step: number;
  constructor(ctrl: V2[], n = 1600) {
    // Uniform cubic B-spline: curvature-continuous, like a stylist's spline.
    const P: V2[] = [[-ctrl[1][0], ctrl[1][1]], ...ctrl, [-ctrl[ctrl.length - 2][0], ctrl[ctrl.length - 2][1]]];
    const raw: V2[] = [];
    const S = P.length - 3;
    for (let i = 0; i <= n * 2; i++) {
      const g = Math.min(S - 1e-9, (i / (n * 2)) * S);
      const k = Math.floor(g);
      const t = g - k;
      const b = [(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6];
      let x = 0;
      let z = 0;
      for (let j = 0; j < 4; j++) {
        x += b[j] * P[k + j][0];
        z += b[j] * P[k + j][1];
      }
      raw.push([x, z]);
    }
    const acc = [0];
    for (let i = 1; i < raw.length; i++) acc.push(acc[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]));
    this.length = acc[acc.length - 1];
    this.step = this.length / n;
    let j = 0;
    for (let i = 0; i <= n; i++) {
      const s = i * this.step;
      while (j < acc.length - 2 && acc[j + 1] < s) j++;
      const t = clamp((s - acc[j]) / (acc[j + 1] - acc[j] || 1), 0, 1);
      this.x.push(lerp(raw[j][0], raw[j + 1][0], t));
      this.z.push(lerp(raw[j][1], raw[j + 1][1], t));
    }
    for (let i = 0; i <= n; i++) {
      const a = Math.max(0, i - 2);
      const b = Math.min(n, i + 2);
      let tx = this.x[b] - this.x[a];
      let tz = this.z[b] - this.z[a];
      if (i < 2) tz = 0;
      if (i > n - 2) tz = 0;
      const l = Math.hypot(tx, tz) || 1;
      tx /= l;
      tz /= l;
      this.nx.push(-tz);
      this.nz.push(tx);
    }
    for (let i = 0, j = 0; i <= n; i++) {
      const z = lerp(this.z[0], this.z[n], i / n);
      while (j < n - 1 && this.z[j + 1] > z) j++;
      this.byZ.push(j);
    }
  }

  /** [x, z, nx, nz]; negative s is the mirrored right half of the nose. */
  at(s: number, o: number[]): number[] {
    const neg = s < 0;
    const g = clamp(Math.abs(s) / this.step, 0, this.x.length - 1.001);
    const i = Math.floor(g);
    const t = g - i;
    o[0] = lerp(this.x[i], this.x[i + 1], t);
    o[1] = lerp(this.z[i], this.z[i + 1], t);
    o[2] = lerp(this.nx[i], this.nx[i + 1], t);
    o[3] = lerp(this.nz[i], this.nz[i + 1], t);
    if (neg) {
      o[0] = -o[0];
      o[2] = -o[2];
    }
    return o;
  }

  /** Arc length where the side passes z (z falls monotonically along the curve). */
  sAtZ(z: number): number {
    const n = this.z.length - 1;
    const g = ((this.z[0] - z) / (this.z[0] - this.z[n])) * n;
    let a = this.byZ[clamp(Math.floor(g), 0, n)];
    while (a < n - 1 && this.z[a + 1] > z) a++;
    const b = a + 1;
    const t = (this.z[a] - z) / (this.z[a] - this.z[b] || 1);
    return (a + clamp(t, 0, 1)) * this.step;
  }

  /** Arc length at half-width x on the front (or rear) face. */
  sAtX(x: number, rear = false): number {
    const n = this.x.length - 1;
    if (!rear) {
      let i = 0;
      while (i < n && this.x[i + 1] < x) i++;
      return (i + (x - this.x[i]) / (this.x[i + 1] - this.x[i] || 1)) * this.step;
    }
    let i = n;
    while (i > 0 && this.x[i - 1] < x) i--;
    return (i - (x - this.x[i]) / (this.x[i - 1] - this.x[i] || 1)) * this.step;
  }
}
