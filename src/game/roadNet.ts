import type { NavWay } from '../world/worldTypes';

interface Spot { x: number; z: number }
interface On { way: number; s: number; d: number }
/** How much longer a stretch feels by its level: the guide prefers an easy detour to a swamp */
const TOLL = [1, 1, 1.15, 1.7, 2.6];

/** Finds the way through a network of roads. Closed roads are left out. */
export class RoadNet {
  private readonly W: Array<{ a: string; b: string; X: number[]; Z: number[]; S: number[]; /** Cost up to every point */ C: number[]; level: number; shut: NavWay['shut']; need?: string }>;

  /** `own` tells which parts the truck has: a road that asks for a missing one is the last choice */
  constructor(ways: NavWay[], private readonly own: (part: string) => boolean = () => false) {
    this.W = ways.map((w) => {
      const X: number[] = [], Z: number[] = [], S: number[] = [], C: number[] = [];
      for (const p of w.parts) for (let i = 0; i < p.pts.length; i += 2) {
        const n = X.length, d = n ? Math.hypot(p.pts[i] - X[n - 1], p.pts[i + 1] - Z[n - 1]) : 0;
        if (n && d < 0.05) continue;
        X.push(p.pts[i]); Z.push(p.pts[i + 1]); S.push(n ? S[n - 1] + d : 0); C.push(n ? C[n - 1] + d * TOLL[p.level] : 0);
      }
      return { a: w.a, b: w.b, X, Z, S, C, level: Math.max(...w.parts.map((p) => p.level)), shut: w.shut, need: w.need };
    });
  }

  private on(p: Spot): On {
    let best: On = { way: 0, s: 0, d: Infinity };
    this.W.forEach((w, way) => {
      if (w.shut?.()) return;
      for (let i = 0; i + 1 < w.X.length; i++) {
        const dx = w.X[i + 1] - w.X[i], dz = w.Z[i + 1] - w.Z[i], t = Math.max(0, Math.min(1, ((p.x - w.X[i]) * dx + (p.z - w.Z[i]) * dz) / (dx * dx + dz * dz))), d = Math.hypot(w.X[i] + dx * t - p.x, w.Z[i] + dz * t - p.z);
        if (d < best.d) best = { way, s: w.S[i] + (w.S[i + 1] - w.S[i]) * t, d };
      }
    });
    return best;
  }

  private cost(way: number, s: number): number {
    const { S, C } = this.W[way];
    let i = 0;
    while (i + 2 < S.length && S[i + 1] < s) i++;
    return C[i] + ((C[i + 1] - C[i]) * (s - S[i])) / (S[i + 1] - S[i] || 1);
  }

  /** Points of one road between two places on it, in the direction of driving */
  private piece(out: number[], way: number, from: number, to: number): void {
    const { X, Z, S } = this.W[way], at = (s: number): void => { let i = 0; while (i + 2 < S.length && S[i + 1] < s) i++; const t = (s - S[i]) / (S[i + 1] - S[i] || 1); out.push(X[i] + (X[i + 1] - X[i]) * t, Z[i] + (Z[i + 1] - Z[i]) * t); };
    at(from);
    if (to > from) { for (let i = 0; i < S.length; i++) if (S[i] > from && S[i] < to) out.push(X[i], Z[i]); }
    else for (let i = S.length - 1; i >= 0; i--) if (S[i] < from && S[i] > to) out.push(X[i], Z[i]);
    at(to);
  }

  /** Best way between two places: points (x, z in turn), metres on the road, hardest level, distance of both places to it */
  route(p: Spot, q: Spot): { pts: number[]; len: number; level: number; off: number; needs: string[] } {
    const a = this.on(p), b = this.on(q), W = this.W, off = (a.d > 15 ? a.d : 0) + (b.d > 15 ? b.d : 0);
    if (a.d === Infinity || b.d === Infinity) return { pts: [], len: Math.hypot(p.x - q.x, p.z - q.z), level: 1, off: 0, needs: [] };
    const A = W[a.way], ca = this.cost(a.way, a.s), cb = this.cost(b.way, b.s), end = (w: (typeof W)[number]): number => w.C[w.C.length - 1], toll = (w: (typeof W)[number]): number => end(w) + (w.need && !this.own(w.need) ? 30000 : 0);
    let best = a.way === b.way ? Math.abs(ca - cb) : Infinity, last = '';
    const dist = new Map<string, number>([[A.a, ca], [A.b, end(A) - ca]]), from = new Map<string, { way: number; node: string }>(), done = new Set<string>(), B = W[b.way];
    for (;;) {
      let u = '', d = Infinity;
      for (const [n, v] of dist) if (!done.has(n) && v < d) { d = v; u = n; }
      if (!u || d >= best) break;
      done.add(u);
      for (const [n, c] of [[B.a, cb], [B.b, end(B) - cb]] as Array<[string, number]>) if (n === u && d + c < best) { best = d + c; last = u; }
      W.forEach((w, way) => {
        if ((w.a !== u && w.b !== u) || w.shut?.()) return;
        const v = w.a === u ? w.b : w.a, c = d + toll(w);
        if (c < (dist.get(v) ?? Infinity)) { dist.set(v, c); from.set(v, { way, node: u }); }
      });
    }
    const pts: number[] = [];
    let level = Math.max(A.level, B.level);
    const needs = new Set<string>(), uses = (w: (typeof W)[number], m: number): void => { if (w.need && m > 60) needs.add(w.need); };
    if (!last) uses(A, Math.abs(a.s - b.s));
    if (!last) this.piece(pts, a.way, a.s, b.s);
    else {
      const chain: Array<{ way: number; to: string }> = [];
      let n = last;
      for (let f = from.get(n); f; n = f.node, f = from.get(n)) chain.unshift({ way: f.way, to: n });
      // `n` is now the end of the first road that is driven to
      this.piece(pts, a.way, a.s, A.a === n ? 0 : A.S[A.S.length - 1]);
      uses(A, A.a === n ? a.s : A.S[A.S.length - 1] - a.s);
      uses(B, B.a === last ? b.s : B.S[B.S.length - 1] - b.s);
      for (const c of chain) uses(W[c.way], 1e4);
      for (const c of chain) { const w = W[c.way], L = w.S[w.S.length - 1], up = w.b === c.to; this.piece(pts, c.way, up ? 0 : L, up ? L : 0); level = Math.max(level, w.level); }
      this.piece(pts, b.way, B.a === last ? 0 : B.S[B.S.length - 1], b.s);
    }
    let len = 0;
    for (let i = 2; i < pts.length; i += 2) len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
    return { pts, len, level, off, needs: [...needs] };
  }
}
