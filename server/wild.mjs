/**
 * What the land does by itself, one thing at a time: a rock comes down on the road, a river rises, the ice of a lake
 * grows thin, somebody is lost. And fuel that goes from one tank to another. The server keeps where it stands; whoever
 * plays alone runs the same rules in the browser.
 */
const REST_MS = 6 * 60000;
/** No truck may be this close when a rock comes down (m) */
const CLEAR = 24;
const ROCK_MS = 12 * 60000;
const GONE_MS = 15000;
/** The river: how long it rises, stays and falls (s) */
export const RISE = 70, HIGH = 200, FALL = 80;
const ICE_MS = 10 * 60000;
const LOST_MS = 15 * 60000;
/** A rock this far beyond the edge of the road rolls off by itself (m) */
export const EDGE = 0.9;

const num = (v, a, b) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;
const spot = (x, z) => num(x, -2e4, 2e4) && num(z, -2e4, 2e4);
const later = (f, ms) => { const t = setTimeout(f, ms); t.unref?.(); return t; };
const at = (p) => (Array.isArray(p?.lastState?.p) ? p.lastState.p : null);
const near = (p, x, z, r) => { const a = at(p); return !a || Math.hypot(a[0] - x, a[2] - z) < r; };
const r2 = (v) => Math.round(v * 100) / 100;

export const newWild = () => ({ seq: 0, rest: 0, ev: null });
export const wildView = (room) => { const E = room.wild?.ev; return E && E.on ? { ...E, now: Date.now() } : null; };
const tell = (room, say) => { if (room.peers.size) say({ t: 'wild', e: wildView(room) }); };

export function endWild(room, say, rest = REST_MS) {
  if (!room.wild?.ev) return;
  room.wild.ev = null;
  room.wild.rest = Date.now() + rest;
  tell(room, say);
}
const until = (room, E, ms, say) => later(() => { if (room.wild.ev === E) endWild(room, say); }, ms);

/** Comes down as soon as nobody stands below; after half a minute it stays up there */
function drop(room, E, say, tries = 0) {
  if (room.wild.ev !== E) return;
  if ([...room.peers.values()].some((p) => { const a = at(p); return a && Math.hypot(a[0] - E.x, a[2] - E.z) < CLEAR; })) {
    if (tries > 10) room.wild.ev = null;
    else later(() => drop(room, E, say, tries + 1), 3000);
    return;
  }
  E.on = true;
  tell(room, say);
  until(room, E, ROCK_MS, say);
}

export function onWild(room, client, msg, say) {
  const W = room.wild, E = W.ev, now = Date.now();
  switch (msg.a) {
    case 'rock': case 'flood': case 'ice': case 'lost': {
      if (E || room.sos || room.quest || room.fun?.storm || now < W.rest || !spot(msg.x, msg.z)) return;
      const N = { id: ++W.seq, k: msg.a, x: r2(msg.x), z: r2(msg.z), on: true };
      if (msg.a === 'rock') {
        if (!num(msg.h, -10, 10) || !num(msg.hw, 1, 8)) return;
        Object.assign(N, { on: false, h: msg.h, hw: r2(msg.hw), side: msg.side === -1 ? -1 : 1, px: N.x, pz: N.z, off: 0 });
        W.ev = N;
        return drop(room, N, say);
      }
      if (msg.a === 'flood') {
        if (!num(msg.s, 20, 900)) return;
        N.at = now + msg.s * 1000;
        until(room, N, msg.s * 1000 + (RISE + HIGH + FALL) * 1000, say);
      } else if (msg.a === 'ice') {
        if (!Array.isArray(msg.p) || msg.p.length > 40 || !msg.p.every((q) => Array.isArray(q) && q.length === 3 && spot(q[0], q[1]) && num(q[2], 2, 15))) return;
        N.p = msg.p.map((q) => q.map(r2));
        N.v = N.p.map(() => 0);
        N.holes = [];
        until(room, N, ICE_MS, say);
      } else {
        if (!spot(msg.cx, msg.cz) || !spot(msg.tx, msg.tz) || !num(msg.who, 0, 9) || typeof msg.to !== 'string' || msg.to.length > 30) return;
        Object.assign(N, { cx: r2(msg.cx), cz: r2(msg.cz), tx: r2(msg.tx), tz: r2(msg.tz), who: Math.floor(msg.who), to: msg.to, by: null });
        until(room, N, LOST_MS, say);
      }
      W.ev = N;
      return tell(room, say);
    }
    // What a rope has moved the rock
    case 'pull': {
      if (E?.k !== 'rock' || !E.on || E.off || msg.id !== E.id || !num(msg.dx, -0.4, 0.4) || !num(msg.dz, -0.4, 0.4)) return;
      E.px = r2(E.px + msg.dx); E.pz = r2(E.pz + msg.dz);
      const lat = (E.px - E.x) * Math.cos(E.h) - (E.pz - E.z) * Math.sin(E.h);
      if (Math.abs(lat) > E.hw + EDGE) { E.off = Math.sign(lat); later(() => { if (W.ev === E) endWild(room, say); }, GONE_MS); return tell(room, say); }
      return say({ t: 'wild_rock', id: E.id, x: E.px, z: E.pz });
    }
    case 'crack': {
      if (E?.k !== 'ice' || msg.id !== E.id || !Number.isInteger(msg.i) || !(msg.i in E.v) || !num(msg.d, 0, 1)) return;
      E.v[msg.i] = r2(Math.min(1, E.v[msg.i] + msg.d));
      // Whoever fell in tells where: only that game knows for sure
      if (msg.x !== undefined) {
        const [x, z, r] = E.p[msg.i];
        if (!spot(msg.x, msg.z) || Math.hypot(msg.x - x, msg.z - z) > r + 6 || E.holes.some((q) => q[2] === msg.i)) return;
        E.v[msg.i] = 1;
        E.holes.push([r2(msg.x), r2(msg.z), msg.i]);
      }
      return tell(room, say);
    }
    case 'found':
      if (E?.k !== 'lost' || E.by || !near(client, E.x, E.z, 25)) return;
      E.by = client.id;
      return tell(room, say);
    case 'home':
      if (E?.k !== 'lost' || E.by !== client.id || !near(client, E.tx, E.tz, 80)) return;
      say({ t: 'wild_paid', id: E.id, by: client.id, n: room.peers.size });
      return endWild(room, say);
    // Litres that one tank gives to the next
    case 'fuel': {
      const p = room.peers.get(String(msg.to)), a = at(client), b = at(p);
      if (!p || p === client || !num(msg.l, 0.1, 5) || !a || !b || Math.hypot(a[0] - b[0], a[2] - b[2]) > 14) return;
      return say({ t: 'wild_fuel', to: p.id, from: client.id, l: msg.l });
    }
    case 'ask': {
      const p = room.peers.get(String(msg.to));
      if (p && p !== client) say({ t: 'wild_ask', to: p.id, from: client.id });
      return;
    }
    case 'stop': if (room.hostId === client.id) endWild(room, say); return;
    default:
  }
}

/** The one who had found somebody has left: the lost one gets out there */
export function wildLeft(room, client, say) {
  const E = room.wild?.ev;
  if (E?.k !== 'lost' || E.by !== client.id) return;
  const p = at(client);
  if (p) { E.x = r2(p[0]); E.z = r2(p[2]); }
  E.by = null;
  tell(room, say);
}
