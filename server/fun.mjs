/**
 * What makes an evening together: moments worth seeing again, the duck of shame, dares and the storm that is on its way.
 * The server keeps where they stand; whoever plays alone runs the storm by the same rules in the browser.
 */
const DUCK_MS = 10 * 60000;
/** So far without a mishap and the duck is gone (m) */
const DUCK_M = 5000;
const STORM_REST_MS = 12 * 60000;
const STORM_BLOWS_MS = 4 * 60000;
const VOTE_MS = 14000;
const RUN_MS = 75000;
/** What each side puts in (₺) */
const STAKE = 100;
/** Who is close enough to look on (m) */
const NEAR = 300;
/** Places in the counts of a player: see src/game/sessionStats.ts */
const AXLE = 0, ROLL = 2, CRASH = 3, LOST = 4, METRES = 7;

const num = (v, a, b) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;
const r1 = (v) => Math.round(v * 10) / 10;
const later = (f, ms) => { const t = setTimeout(f, ms); t.unref?.(); return t; };
const at = (p) => (Array.isArray(p?.lastState?.p) ? p.lastState.p : null);
const onRoad = (p) => p.driving || Boolean(p.lastState);
const apart = (p, q) => { const a = at(p), b = at(q); return a && b ? Math.hypot(a[0] - b[0], a[2] - b[2]) : Infinity; };

export const newFun = () => ({ seq: 0, duck: null, storm: null, rest: 0, dare: null });

export const stormView = (room) => { const S = room.fun.storm; return S ? { id: S.id, at: S.at, end: S.end, kind: S.kind, sky: S.sky, now: Date.now() } : null; };
const duckView = (room) => (room.fun.duck ? { id: room.fun.duck.id } : null);
const dareView = (room) => { const D = room.fun.dare; return D ? { id: D.id, by: D.by, from: D.from, phase: D.phase, x: D.x, z: D.z, left: Math.max(0, D.until - Date.now()), ask: D.ask, votes: [...D.votes] } : null; };
export const funView = (room) => ({ storm: stormView(room), duck: duckView(room), dare: dareView(room) });

/** Something happened that the others may want to see again */
export function moment(room, client, k, say, v = 0, who = undefined) {
  const F = room.fun, now = Date.now();
  client.moments ??= {};
  if (now - (client.moments[k] ?? 0) < 6000) return;
  client.moments[k] = now;
  say({ t: 'moment', n: ++F.seq, id: client.id, name: client.name, k, v: r1(v), ...(who ? { who } : {}) });
}

/** The counts of a player went up */
export function funStats(room, client, old, n, say) {
  const F = room.fun, D = F.duck;
  if (old) {
    const up = (i) => n[i] > old[i], fell = up(ROLL) || up(LOST);
    if (up(ROLL)) moment(room, client, 'roll', say);
    else if (up(LOST)) moment(room, client, 'lost', say);
    else if (up(AXLE)) moment(room, client, 'axle', say);
    else if (up(CRASH)) moment(room, client, 'crash', say);
    if (fell && room.peers.size > 1) {
      if (D?.id === client.id) { D.until = Date.now() + DUCK_MS; D.m = n[METRES]; }
      else {
        F.duck = { id: client.id, key: client.key ?? client.id, until: Date.now() + DUCK_MS, m: n[METRES] };
        say({ t: 'duck', d: duckView(room), name: client.name, how: 'got' });
      }
      watchDuck(room, say);
      return;
    }
  }
  if (D?.id === client.id && n[METRES] - D.m > DUCK_M) { F.duck = null; say({ t: 'duck', d: null, name: client.name, how: 'clean' }); }
}
function watchDuck(room, say) {
  const F = room.fun, D = F.duck;
  later(() => {
    if (F.duck !== D || Date.now() < D.until - 50) return;
    F.duck = null;
    if (room.peers.size) say({ t: 'duck', d: null, how: 'time' });
  }, D.until - Date.now());
}

function endStorm(room, say) { if (!room.fun?.storm) return; room.fun.storm = null; room.fun.rest = Date.now() + STORM_REST_MS; say({ t: 'storm', s: null }); }
/** Nothing is under way any more, or something more urgent comes: the sky clears */
export function calm(room, say) { endStorm(room, say); }

/** What a job pays on top because of the storm */
export function stormBonus(room, job) {
  const S = room.fun?.storm;
  if (!S || S.job !== job.id) return null;
  return Date.now() < S.at ? ['beat', 0.15] : ['braved', 0.1];
}

function settleDare(room, ok, why, say) {
  const D = room.fun.dare;
  if (!D) return;
  room.fun.dare = null;
  const good = [D.by], bad = [];
  for (const [id, v] of D.votes) (v ? good : bad).push(id);
  const pay = {}, [win, lose] = ok ? [good, bad] : [bad, good];
  // Money only goes round among those who took a side
  if (win.length && lose.length) { const sum = Math.floor((STAKE * lose.length) / win.length / 10) * 10; for (const id of win) pay[id] = sum; for (const id of lose) pay[id] = -Math.round((sum * win.length) / lose.length); }
  say({ t: 'dare', d: null, r: { ok, why, by: D.by, pay } });
  const p = room.peers.get(D.by);
  if (p) moment(room, p, ok ? 'dared' : 'failed', say);
}

function openVote(room, D, say) {
  const p = room.peers.get(D.by);
  D.phase = 'vote';
  D.until = Date.now() + VOTE_MS;
  D.ask = [...room.peers.values()].filter((q) => q !== p && onRoad(q) && apart(p, q) < NEAR && !D.votes.has(q.id)).map((q) => q.id);
  later(() => { if (room.fun.dare === D && D.phase === 'vote') startRun(room, D, say); }, VOTE_MS);
  if (!D.ask.length) startRun(room, D, say);
}
function startRun(room, D, say) {
  D.phase = 'run';
  D.until = Date.now() + RUN_MS;
  later(() => { if (room.fun.dare === D) settleDare(room, false, 'time', say); }, RUN_MS);
  if (room.peers.size) say({ t: 'dare', d: dareView(room) });
}

export function onFun(room, client, msg, say) {
  const F = room.fun, D = F.dare, spot = num(msg.x, -2e4, 2e4) && num(msg.z, -2e4, 2e4);
  switch (msg.a) {
    // Tells how far the way still is; the first in the crew who has something on board
    case 'storm': {
      const job = [...(room.work?.jobs.values() ?? [])].find((j) => j.members.has(client.id) && j.carry.has(client.id));
      if (F.storm || room.sos || room.quest || room.wild?.ev || Date.now() < F.rest || (room.work && !job) || !num(msg.s, 60, 1500) || !['kar', 'yagmur'].includes(msg.kind) || !['acik', 'bulutlu', 'sis', 'yagmur', 'kar'].includes(msg.sky)) return;
      const now = Date.now(), S = F.storm = { id: ++F.seq, at: now + msg.s * 1000, end: now + msg.s * 1000 + STORM_BLOWS_MS, kind: msg.kind, sky: msg.sky, job: job?.id ?? null };
      later(() => { if (F.storm === S && room.peers.size) endStorm(room, say); }, S.end - now);
      return say({ t: 'storm', s: stormView(room) });
    }
    case 'calm': if (!room.work) endStorm(room, say); return;
    case 'jump': if (num(msg.v, 0.7, 12)) moment(room, client, 'jump', say, msg.v); return;
    // Somebody was pulled back onto the wheels
    case 'flip': moment(room, client, 'flip', say, 0, typeof msg.who === 'string' ? room.peers.get(msg.who)?.name : undefined); return;
    case 'dare': {
      if (D || !onRoad(client)) return;
      if (msg.to !== undefined) {
        const p = room.peers.get(String(msg.to));
        if (!p || p === client || !onRoad(p) || apart(p, client) > NEAR) return;
        const N = F.dare = { id: ++F.seq, by: p.id, from: client.id, phase: 'ask', x: 0, z: 0, until: Date.now() + VOTE_MS, ask: [p.id], votes: new Map([[client.id, false]]) };
        later(() => { if (F.dare === N && N.phase === 'ask') { F.dare = null; if (room.peers.size) say({ t: 'dare', d: null }); } }, VOTE_MS);
        break;
      }
      if (!spot) return;
      const N = F.dare = { id: ++F.seq, by: client.id, from: null, phase: 'vote', x: msg.x, z: msg.z, until: 0, ask: [], votes: new Map() };
      openVote(room, N, say);
      break;
    }
    case 'yes':
      if (D?.phase !== 'ask' || D.by !== client.id || !spot) return;
      D.x = msg.x; D.z = msg.z;
      openVote(room, D, say);
      break;
    case 'no':
      if (D?.phase !== 'ask' || D.by !== client.id) return;
      F.dare = null;
      break;
    case 'vote':
      if (D?.phase !== 'vote' || !D.ask.includes(client.id)) return;
      D.votes.set(client.id, msg.v === true);
      D.ask = D.ask.filter((id) => id !== client.id);
      if (!D.ask.length) return startRun(room, D, say);
      break;
    case 'made': {
      const p = at(client);
      if (D?.phase !== 'run' || D.by !== client.id || !p || Math.hypot(p[0] - D.x, p[2] - D.z) > 18) return;
      return settleDare(room, true, '', say);
    }
    case 'gaveup':
      if (D?.phase !== 'run' || D.by !== client.id) return;
      return settleDare(room, false, ['winch', 'recover'].includes(msg.why) ? msg.why : '', say);
    default: return;
  }
  say({ t: 'dare', d: dareView(room) });
}

/** Back after a lost connection: the duck knows its seat */
export function funJoined(room, client) { const d = room.fun.duck; if (d && client.key && d.key === client.key) d.id = client.id; }
export function funLeft(room, client, say) {
  const D = room.fun.dare;
  if (!D) return;
  if (D.by === client.id) { room.fun.dare = null; say({ t: 'dare', d: null }); }
  else if (D.phase === 'vote' && D.ask.includes(client.id)) { D.ask = D.ask.filter((id) => id !== client.id); if (!D.ask.length) startRun(room, D, say); }
}
