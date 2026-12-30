import { calm, stormBonus } from './fun.mjs';

/**
 * The jobs of a room; several can run side by side. Kinds by the first letter of the id:
 * h = goods for any number of people, b = the same for a repair of the region (`built` counts what has arrived), r = stranded truck, d = goods for everybody on the map, where
 * each brings one load. The crew grows when somebody joins and shrinks when somebody leaves, so nobody waits in vain. All who work on a job are paid the same when it is done.
 * A stranded truck is moved by one player's game (`owner`).
 */
const LEFT_GRACE_MS = 20000;
/** Loads that arrive so close behind each other came together (ms) */
const TOGETHER_MS = 25000;
/** Two trucks this close can pass a load on (m) */
const HAND = 18;
const MAX_LOADS = 8;
/** slot, kind, generation: a finished job makes room for the next one in its slot */
const ID = /^(([hrdqbtkgz])\d{1,2})-(\d{1,6})$/;
/** t = stranded in a mire, needs two ropes; k = one precious load that the others escort. Neither works alone. */
const PAIRS = 'tk';
/** One load only, the others come along: k, g = heavy goods on a trailer, z = up to the summit */
const SOLO = 'kgz';
/** q comes from older pages */
const CREWS = 'dq';

export const newWork = () => ({ day: new Date().toISOString().slice(0, 10), gens: {}, built: {}, jobs: new Map() });
/** b = repairs, c = growing places of the large map */
const NEED = /^[bc]\d{1,3}$/;

const onRoad = (p) => p.driving || p.lastState !== null;
const drivers = (room) => [...room.peers.values()].filter(onRoad);
const jobOf = (room, id) => [...room.work.jobs.values()].find((j) => j.members.has(id));
const people = (job) => [...job.members.values(), ...job.away.values()];
/** Places left */
const places = (job) => (job.crew ? MAX_LOADS - job.crew : MAX_LOADS);
const loaded = (job) => job.carry.size + [...job.away.values()].filter((m) => m.carry).length;

export function workView(room) {
  const { day, gens, built, jobs } = room.work;
  return {
    map: room.map, day, gens, built, drivers: drivers(room).length,
    jobs: [...jobs.values()].map((j) => ({
      id: j.id, kind: j.kind, crew: j.crew, by: j.by, need: j.need, done: j.done, open: places(j), carry: [...j.carry],
      members: [...j.members.keys()], gave: [...j.members].filter(([, m]) => m.gave).map(([id]) => id), owner: j.owner, tow: j.tow, aim: j.aim, met: [...j.met]
    }))
  };
}

/** One load for everybody who is there; in a crew nobody brings two */
function refit(job) {
  if (job.kind === 'rescue' || SOLO.includes(job.id[0])) return;
  if (job.crew) { job.need = job.crew = Math.max(1, job.done + people(job).filter((m) => !m.gave).length); return; }
  const n = Math.min(MAX_LOADS, job.most, people(job).length);
  job.need = Math.max(1, loaded(job) + job.done, job.done ? Math.min(job.need, n) : n);
}

/** `say(payload)` reaches the whole room */
function settle(room, say) {
  const W = room.work;
  for (const job of [...W.jobs.values()]) {
    if (!people(job).length) W.jobs.delete(job.id);
    else if (job.done > 0 && job.done >= job.need) {
      const storm = stormBonus(room, job), why = [...(storm ? [storm[0]] : []), ...(job.close ? ['together'] : [])];
      say({ t: 'work_paid', id: job.id, q: Math.round((job.sum / job.done) * 1000) / 1000, n: job.members.size, b: (storm?.[1] ?? 0) + (job.close ? 0.1 : 0), why });
      if (storm) calm(room, say);
      W.jobs.delete(job.id);
      const [, slot, , gen] = ID.exec(job.id);
      if (job.aim) W.built[job.aim] = Math.min(999, (W.built[job.aim] ?? 0) + job.done);
      if (!NEED.test(slot)) W.gens[slot] = Number(gen) + 1;
    }
  }
  if (!W.jobs.size) calm(room, say);
  say({ t: 'work', w: workView(room) });
}

/** Whoever has nothing to do helps, the nearest first */
function fill(room, job) {
  const at = room.peers.get(job.by)?.lastState?.p, far = (p) => (Array.isArray(at) && Array.isArray(p.lastState?.p) ? Math.hypot(p.lastState.p[0] - at[0], p.lastState.p[2] - at[2]) : Infinity);
  const free = drivers(room).filter((p) => !jobOf(room, p.id) && p.declined !== job.id).map((p) => [far(p), p]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  for (const [, p] of free) if (people(job).length < ('hb'.includes(job.id[0]) ? Math.max(2, job.most) : MAX_LOADS)) job.members.set(p.id, { gave: false });
  refit(job);
}

function takeOut(job, client) {
  job.members.delete(client.id);
  job.carry.delete(client.id);
  job.met.delete(client.id);
  const next = job.members.keys().next().value ?? null;
  if (job.owner === client.id) { job.owner = next; job.tow = false; }
  if (job.by === client.id && next) job.by = next;
}

export function onWork(room, client, msg, say) {
  const W = room.work, job = jobOf(room, client.id), me = job?.members.get(client.id);
  if (msg.a === 'bring') {
    // Every player keeps the progress and brings it back; the highest count wins
    if (msg.built && typeof msg.built === 'object') for (const [k, v] of Object.entries(msg.built).slice(0, 200)) if (NEED.test(k) && Number.isInteger(v) && v > 0 && v < 1000) W.built[k] = Math.max(W.built[k] ?? 0, v);
    return settle(room, say);
  }
  if (!onRoad(client)) return settle(room, say);
  switch (msg.a) {
    case 'take': {
      const m = typeof msg.id === 'string' && ID.exec(msg.id);
      // The emergency comes first
      if (!m || job?.id === msg.id || room.sos || room.quest) break;
      const there = W.jobs.get(msg.id), [, slot, kind, gen] = m, crew = CREWS.includes(kind) ? drivers(room).length : 0;
      if (there ? places(there) <= 0 : crew === 1 || (PAIRS.includes(kind) && drivers(room).length < 2)) break;
      if (!there) {
        // Work begun before the room, or before the server was restarted, goes on in it
        if (!Object.keys(W.gens).length && !W.jobs.size && /^\d{4}-\d\d-\d\d$/.test(msg.day)) W.day = msg.day;
        if (kind !== 'b') W.gens[slot] ??= Number(gen);
        if ((kind === 'b' ? W.built[slot] ?? 0 : W.gens[slot]) !== Number(gen) || W.day !== msg.day) break;
      }
      if (job) { takeOut(job, client); refit(job); }
      client.declined = null;
      if (there) { there.members.set(client.id, { gave: false }); refit(there); break; }
      const next = { id: msg.id, kind: 'rt'.includes(kind) ? 'rescue' : 'haul', crew, by: client.id, need: crew || 1, done: 0, sum: 0, carry: new Set(), members: new Map([[client.id, { gave: false }]]), away: new Map(), met: new Set(), last: 0, close: false, owner: 'rt'.includes(kind) ? client.id : null, tow: false, most: Number.isInteger(msg.most) && msg.most > 0 ? Math.min(MAX_LOADS, msg.most) : MAX_LOADS, aim: kind === 'b' ? slot : typeof msg.aim === 'string' && NEED.test(msg.aim) ? msg.aim : undefined };
      W.jobs.set(next.id, next);
      fill(room, next);
      break;
    }
    case 'drop':
      if (!job) break;
      client.declined = job.id;
      takeOut(job, client);
      refit(job);
      break;
    case 'load':
      if (job?.kind === 'haul' && job.done + loaded(job) < job.need && !(job.crew && me.gave)) job.carry.add(client.id);
      break;
    case 'unload':
      job?.carry.delete(client.id);
      break;
    // From bed to bed; what the other one still owed goes over to the giver
    case 'give': {
      const to = job?.members.get(msg.to), p = room.peers.get(msg.to), a = client.lastState?.p, b = p?.lastState?.p;
      if (job?.kind !== 'haul' || job.id[0] === 'g' || !to || !p || p === client || !job.carry.has(client.id) || job.carry.has(msg.to) || !Array.isArray(a) || !Array.isArray(b) || Math.hypot(a[0] - b[0], a[2] - b[2]) > HAND) break;
      job.carry.delete(client.id);
      job.carry.add(msg.to);
      job.met.delete(client.id);
      if (to.gave) { to.gave = false; me.gave = true; }
      say({ t: 'work_give', id: job.id, from: client.id, to: msg.to, h: typeof msg.h === 'number' && msg.h >= 0.2 && msg.h <= 1 ? Math.round(msg.h * 1000) / 1000 : 0.8 });
      break;
    }
    // Whoever has nothing to carry went back for a friend who has
    case 'meet': {
      const p = room.peers.get(msg.to), a = client.lastState?.p, b = p?.lastState?.p;
      if (!job?.carry.has(msg.to) || job.carry.has(client.id) || !job.done || job.met.has(msg.to) || !Array.isArray(a) || !Array.isArray(b) || Math.hypot(a[0] - b[0], a[2] - b[2]) > 90) return;
      job.met.add(msg.to);
      break;
    }
    case 'claim':
      if (job?.kind === 'rescue' && !job.tow) job.owner = client.id;
      break;
    case 'tow':
      if (job?.owner === client.id) job.tow = msg.on === true;
      break;
    case 'done': {
      if (!job || (job.kind === 'haul' ? !job.carry.delete(client.id) : job.owner !== client.id)) break;
      me.gave = true;
      job.done++;
      // Nobody was left behind: the last one was met on the way, or they came together
      job.close = job.done > 1 && (job.met.has(client.id) || Date.now() - job.last < TOGETHER_MS);
      job.last = Date.now();
      job.sum += typeof msg.q === 'number' && msg.q >= 0 && msg.q <= 1 ? msg.q : 0.5;
      break;
    }
    default: return;
  }
  settle(room, say);
}

/** Somebody has come onto the map: crews come first */
export function workJoined(room, client, say) {
  if (jobOf(room, client.id)) return;
  const job = [...room.work.jobs.values()].filter((j) => places(j) > 0).sort((a, b) => b.crew - a.crew)[0];
  if (job) { job.members.set(client.id, { gave: false }); refit(job); }
  settle(room, say);
}

/** A lost connection is back within seconds: the place is kept that long. */
export function workLeft(room, client, say) {
  const job = jobOf(room, client.id);
  if (!job) return;
  const kept = { gave: job.members.get(client.id).gave, carry: job.carry.has(client.id) }, key = client.key ?? client.id;
  takeOut(job, client);
  job.away.set(key, kept);
  settle(room, say);
  setTimeout(() => {
    if (job.away.get(key) !== kept) return;
    job.away.delete(key);
    if (room.work.jobs.get(job.id) !== job || room.peers.size === 0) return;
    refit(job);
    settle(room, say);
  }, LEFT_GRACE_MS).unref();
}

/** Before the greeting: whoever comes back finds the old place and load */
export function workBack(room, client) {
  if (!client.driving || !client.key) return false;
  for (const job of room.work.jobs.values()) {
    const kept = job.away.get(client.key);
    if (!kept) continue;
    job.away.delete(client.key);
    job.members.set(client.id, { gave: kept.gave });
    if (kept.carry) job.carry.add(client.id);
    if (!room.peers.has(job.by)) job.by = client.id;
    if (job.kind === 'rescue' && !job.owner) job.owner = client.id;
    return true;
  }
  return false;
}
