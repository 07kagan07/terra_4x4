/**
 * The emergency call: over the radio everybody is asked to the camp, there they hear what has happened, then each takes
 * one patient to the hospital. The server keeps where it stands; whoever plays alone runs the same rules in the browser.
 *
 * phase: call = on the way to the camp, road = trees off the road, patients in, patients home
 * Every call hides a turn of events that nobody knows before: another tree falls behind them, a patient gets worse and
 * needs a stop beside a friend, or one patient has set out on foot and waits somewhere along the road.
 */
const MAX_TREES = 3;
/** The first one at the camp waits this long at most */
const WAIT_MS = 120000;
const AWAY_MS = 45000;
/** A tree turned this far rolls off the road by itself (rad) */
export const OPEN = 0.8;
const MOST = 0.9;
const WORSE_MS = 45000;

const num = (v, a, b) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;
const keyOf = (client) => client.key ?? client.id;
const later = (f, ms) => { const t = setTimeout(f, ms); t.unref?.(); return t; };
let seq = 0;

export function sosView(room) {
  const S = room.sos;
  if (!S) return null;
  return { id: S.id, to: S.to, phase: S.phase, n: S.crew.size, trees: S.trees, ang: S.ang, tw: S.tw?.on ? { k: S.tw.k, x: S.tw.x, z: S.tw.z, id: S.tw.id, ok: S.tw.ok } : null, wait: S.first ? Math.max(0, S.first + WAIT_MS - Date.now()) : 0, crew: [...S.crew.values()].map((m) => ({ id: m.id, here: m.here, got: m.got, gave: m.gave, away: m.away })) };
}

const isTree = (t) => Array.isArray(t) && t.length === 5 && num(t[0], -2e4, 2e4) && num(t[1], -2e4, 2e4) && num(t[2], -10, 10) && num(t[3], 1, 8) && (t[4] === 1 || t[4] === -1);
function plot(raw) {
  if (raw?.k === 'tree' && isTree(raw.t)) return { k: 'tree', t: raw.t.slice(), on: false, ok: false };
  if (raw?.k === 'walk' && num(raw.x, -2e4, 2e4) && num(raw.z, -2e4, 2e4)) return { k: 'walk', x: raw.x, z: raw.z, on: false, ok: false };
  return raw?.k === 'worse' ? { k: 'worse', on: false, ok: false } : null;
}
/** Patients who still lie in the village */
const lying = (S) => S.crew.size - (S.tw?.k === 'walk' && S.tw.on && !S.tw.ok ? 1 : 0) - [...S.crew.values()].filter((m) => m.got).length;

/** The turn of events, when its moment has come */
function turn(room, say) {
  const S = room.sos, T = S?.tw;
  if (!T || T.on || T.due || S.phase !== 'road') return;
  const all = [...S.crew.values()], open = S.ang.every((a) => Math.abs(a) >= OPEN);
  if (T.k === 'walk') T.on = open && !all.some((m) => m.got);
  else if (!all.length || !all.every((m) => m.got || m.away) || all.every((m) => m.gave)) return;
  else if (T.k === 'tree') {
    // Never onto somebody
    if ([...room.peers.values()].some((p) => Array.isArray(p.lastState?.p) && Math.hypot(p.lastState.p[0] - T.t[0], p.lastState.p[2] - T.t[1]) < 45)) {
      T.due = true;
      later(() => { T.due = false; if (room.sos !== S) return; turn(room, say); if (T.on) tell(room, say); }, 5000);
      return;
    }
    T.on = true; S.trees.push(T.t); S.ang.push(0);
  }
  else {
    T.due = true;
    later(() => {
      const on = room.sos === S ? [...S.crew.values()].filter((m) => m.got && !m.gave && !m.away) : [];
      if (!on.length) return;
      T.on = true;
      T.id = on[S.id % on.length].id;
      tell(room, say);
    }, WORSE_MS);
  }
}

const tell = (room, say) => say({ t: 'sos', s: sosView(room) });

function check(room, say) {
  const S = room.sos;
  if (!S) return tell(room, say);
  const all = [...S.crew.values()], there = all.filter((m) => !m.away);
  if (!all.length) room.sos = null;
  else if (S.phase === 'call' && there.length && there.every((m) => m.here)) S.phase = 'road';
  else if (S.phase === 'road' && all.every((m) => m.gave)) {
    say({ t: 'sos_paid', id: S.id, q: Math.round((all.reduce((v, m) => v + m.q, 0) / all.length) * 1000) / 1000, n: all.length });
    room.sos = null;
  }
  turn(room, say);
  tell(room, say);
}

const add = (S, client) => S.crew.set(keyOf(client), { id: client.id, here: false, got: false, gave: false, away: false, q: 0 });
const onRoad = (p) => p.driving || Boolean(p.lastState);

export function onSos(room, client, msg, say) {
  const S = room.sos, me = S?.crew.get(keyOf(client));
  switch (msg.a) {
    case 'call': {
      // Only while nobody has other work
      if (S || room.quest || room.hostId !== client.id || room.work?.jobs.size || !onRoad(client)) break;
      if (typeof msg.to !== 'string' || !/^[a-z_]{2,20}$/.test(msg.to) || !Array.isArray(msg.trees) || !msg.trees.length || msg.trees.length > MAX_TREES) break;
      if (!msg.trees.every(isTree)) break;
      const next = { id: Date.now() % 1e6 * 100 + (seq++ % 100), to: msg.to, phase: 'call', trees: msg.trees.map((t) => t.slice()), ang: msg.trees.map(() => 0), first: 0, tw: plot(msg.twist), crew: new Map() };
      for (const p of room.peers.values()) if (onRoad(p)) add(next, p);
      room.sos = next;
      break;
    }
    case 'here':
      if (!me || S.phase !== 'call' || me.here) return;
      me.here = true;
      if (!S.first) {
        S.first = Date.now();
        later(() => { if (room.sos === S && S.phase === 'call' && room.peers.size) { S.phase = 'road'; check(room, say); } }, WAIT_MS);
      }
      break;
    case 'pull': {
      if (!me || S.phase !== 'road' || !Number.isInteger(msg.i) || !(msg.i in S.ang) || !num(msg.d, -0.2, 0.2)) return;
      S.ang[msg.i] = Math.round(Math.max(-MOST, Math.min(MOST, S.ang[msg.i] + msg.d)) * 1e4) / 1e4;
      say({ t: 'sos_tree', id: S.id, i: msg.i, a: S.ang[msg.i] });
      if (S.tw?.k === 'walk' && !S.tw.on) { turn(room, say); if (S.tw.on) tell(room, say); }
      return;
    }
    case 'got':
      if (!me || S.phase !== 'road' || me.got || !S.ang.every((a) => Math.abs(a) >= OPEN)) break;
      if (msg.walk === true) {
        const p = client.lastState?.p;
        if (S.tw?.k !== 'walk' || !S.tw.on || S.tw.ok || (Array.isArray(p) && Math.hypot(p[0] - S.tw.x, p[2] - S.tw.z) > 30)) break;
        S.tw.ok = true;
        S.tw.id = client.id;
      } else if (lying(S) <= 0) break;
      me.got = true;
      break;
    case 'soothe':
      if (S?.tw?.k !== 'worse' || !S.tw.on || S.tw.ok || S.tw.id !== client.id) return;
      S.tw.ok = true;
      break;
    case 'gave':
      if (!me?.got || me.gave) break;
      me.gave = true;
      me.q = num(msg.q, 0, 1) ? msg.q : 0.5;
      break;
    case 'leave':
      if (me) S.crew.delete(keyOf(client));
      break;
    case 'stop':
      if (room.hostId === client.id) room.sos = null;
      break;
    default: return;
  }
  check(room, say);
}

/** Somebody comes onto the map: back in the old place, or one more in the crew as long as nobody has a patient yet */
export function sosJoined(room, client, say) {
  const S = room.sos;
  if (!S) return;
  const me = S.crew.get(keyOf(client));
  if (me) { if (S.tw?.id === me.id) S.tw.id = client.id; me.id = client.id; me.away = false; }
  else if ([...S.crew.values()].every((m) => !m.got)) add(S, client);
  check(room, say);
}

/** A lost connection is back within seconds: the place and the patient are kept that long */
export function sosLeft(room, client, say) {
  const S = room.sos, me = S?.crew.get(keyOf(client));
  if (!me || me.id !== client.id) return;
  me.away = true;
  check(room, say);
  later(() => {
    if (room.sos !== S || !me.away || S.crew.get(keyOf(client)) !== me) return;
    S.crew.delete(keyOf(client));
    if (room.peers.size) check(room, say);
  }, AWAY_MS);
}
