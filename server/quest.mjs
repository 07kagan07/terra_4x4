/**
 * The missions told over the radio. The server keeps which one runs, how far it is, some shared numbers that everybody
 * may push (`v`: how far something was pulled, how much of the tray is left), who does what, and who has brought what.
 * What it all means is known to the games. Whoever plays alone runs the same rules in the browser.
 */
const AWAY_MS = 45000;
const AFTER_MS = 14000;
/** kind: steps, whether everybody has to bring somebody or something, and the limits of the shared numbers */
export const QUESTS = {
  minibus: { steps: 4, all: true }, ambulans: { steps: 3 }, kuvoz: { steps: 5 }, ev: { steps: 3 }, frensiz: { steps: 3 },
  dugun: { steps: 4, all: true }, haydar: { steps: 2 }, cay: { steps: 4, all: true }, cark: { steps: 3 }, heli: { steps: 4 }, anahtar: { steps: 4, all: true }
};
const SLOTS = 6;
const num = (v, a, b) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;
const keyOf = (c) => c.key ?? c.id;
const later = (f, ms) => { const t = setTimeout(f, ms); t.unref?.(); return t; };
const r3 = (v) => Math.round(v * 1000) / 1000;
let seq = 0;

export function questView(room) {
  const Q = room.quest;
  if (!Q) return null;
  const { id, k, seed, x, z, site, step, v, own, done, runs } = Q;
  return { id, k, seed, x, z, site, step, v, own, done, runs, now: Date.now(), at: Q.at, n: Q.crew.size, crew: [...Q.crew.values()].map((m) => ({ id: m.id, role: m.role, got: m.got, gave: m.gave, away: m.away })) };
}
const tell = (room, say) => say({ t: 'quest', q: questView(room) });
const onRoad = (p) => p.driving || Boolean(p.lastState);
const add = (Q, c) => Q.crew.set(keyOf(c), { id: c.id, role: -1, got: false, gave: false, away: false, q: 1 });

/** Somebody has to reckon where a rolling thing is: whoever began, or the next one there */
function owner(Q) {
  const there = [...Q.crew.values()].filter((m) => !m.away);
  if (!there.some((m) => m.id === Q.own)) Q.own = there[0]?.id ?? null;
}
function check(room, say) {
  const Q = room.quest;
  if (!Q) return tell(room, say);
  const all = [...Q.crew.values()];
  if (!all.length) { room.quest = null; return tell(room, say); }
  owner(Q);
  const D = QUESTS[Q.k];
  if (!Q.done && Q.step >= D.steps - 1 && (!D.all || all.every((m) => m.gave))) {
    Q.done = true;
    const q = all.reduce((s, m) => s + m.q, 0) / all.length;
    say({ t: 'quest_paid', id: Q.id, k: Q.k, q: r3(q), n: all.length });
    later(() => { if (room.quest === Q) { room.quest = null; if (room.peers.size) tell(room, say); } }, AFTER_MS);
  }
  tell(room, say);
}

/** Only numbers, short words and lists of them, not much of it */
function plain(o, depth = 0) {
  if (typeof o === 'number') return Number.isFinite(o) && Math.abs(o) < 1e6;
  if (typeof o === 'string') return o.length <= 30;
  if (typeof o === 'boolean' || o === null) return true;
  if (depth > 3 || typeof o !== 'object') return false;
  const e = Object.values(o);
  return e.length <= 40 && e.every((v) => plain(v, depth + 1));
}

export function onQuest(room, client, msg, say) {
  const Q = room.quest, me = Q?.crew.get(keyOf(client));
  if (msg.a === 'call') {
    if (Q || room.sos || room.hostId !== client.id || room.work?.jobs.size || !onRoad(client) || !Object.hasOwn(QUESTS, String(msg.k))) return;
    if (!num(msg.x, -2e4, 2e4) || !num(msg.z, -2e4, 2e4) || !num(msg.seed, 0, 1e9) || !msg.site || !plain(msg.site)) return;
    const N = { id: (Date.now() % 1e6) * 100 + (seq++ % 100), k: msg.k, seed: Math.floor(msg.seed), x: msg.x, z: msg.z, site: msg.site, step: 0, at: Date.now(), v: new Array(SLOTS).fill(0), own: client.id, done: false, runs: null, crew: new Map() };
    for (const p of room.peers.values()) if (onRoad(p)) add(N, p);
    room.quest = N;
    return check(room, say);
  }
  if (!Q || msg.id !== Q.id) return;
  if (msg.a === 'stop') { if (room.hostId === client.id) { room.quest = null; tell(room, say); } return; }
  if (!me || Q.done) return;
  switch (msg.a) {
    // From one step to the next: whoever sees it first says it
    case 'step':
      if (msg.n !== Q.step + 1 || msg.n >= QUESTS[Q.k].steps) return;
      Q.step = msg.n;
      Q.at = Date.now();
      if (num(msg.q, 0, 1)) for (const m of Q.crew.values()) m.q = msg.q;
      return check(room, say);
    case 'add': {
      if (!Number.isInteger(msg.i) || !(msg.i in Q.v) || !num(msg.d, -1, 1)) return;
      Q.v[msg.i] = r3(Math.min(msg.i === 3 ? 60 : 1, Math.max(msg.i === 1 ? -1 : 0, Q.v[msg.i] + msg.d)));
      return say({ t: 'quest_v', id: Q.id, i: msg.i, v: Q.v[msg.i], by: client.id });
    }
    // Where the rolling thing is; and what one rope or one bumper does to it
    case 'run':
      if (Q.own !== client.id || !num(msg.s, -1e4, 1e5) || !num(msg.v, -30, 30)) return;
      Q.runs = [r3(msg.s), r3(msg.v), Date.now()];
      return say({ t: 'quest_run', id: Q.id, s: Q.runs[0], v: Q.runs[1], at: Q.runs[2] });
    case 'pull':
      if (!num(msg.f, -2e5, 2e5) || !num(msg.g ?? 0, -2e5, 2e5)) return;
      return say({ t: 'quest_pull', id: Q.id, by: client.id, f: Math.round(msg.f), g: Math.round(msg.g ?? 0) });
    case 'role':
      if (!Number.isInteger(msg.r) || msg.r < 0 || msg.r > 7 || me.role >= 0 || [...Q.crew.values()].some((m) => m.role === msg.r)) return;
      me.role = msg.r;
      break;
    case 'own': if (Q.v[5]) return; Q.v[5] = 1; Q.own = client.id; break;
    case 'got': if (me.got) return; me.got = true; break;
    case 'gave':
      if (!me.got || me.gave) return;
      me.gave = true;
      me.q = num(msg.q, 0, 1) ? msg.q : 0.5;
      break;
    case 'leave': Q.crew.delete(keyOf(client)); break;
    default: return;
  }
  check(room, say);
}

/** Back in the old place, or one more in the crew */
export function questJoined(room, client, say) {
  const Q = room.quest;
  if (!Q || Q.done) return;
  const me = Q.crew.get(keyOf(client));
  if (me) { if (Q.own === me.id) Q.own = client.id; me.id = client.id; me.away = false; }
  else if ([...Q.crew.values()].every((m) => !m.gave)) add(Q, client);
  check(room, say);
}
export function questLeft(room, client, say) {
  const Q = room.quest, me = Q?.crew.get(keyOf(client));
  if (!me || me.id !== client.id) return;
  me.away = true;
  check(room, say);
  later(() => {
    if (room.quest !== Q || !me.away || Q.crew.get(keyOf(client)) !== me) return;
    // Whatever this one had taken on is free again
    Q.crew.delete(keyOf(client));
    if (room.peers.size) check(room, say);
  }, AWAY_MS);
}
