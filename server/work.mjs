/**
 * The job of a room: one for everybody. Goods are split into as many loads as there are drivers, everybody carries
 * one, and all are paid when the last one has arrived. A stranded truck is moved by one player's game (`owner`).
 */
const LEFT_GRACE_MS = 20000;
const MAX_LOADS = 8;

export const newWork = () => ({ day: new Date().toISOString().slice(0, 10), round: 0, fresh: true, job: null });

const onRoad = (p) => p.driving || p.lastState !== null;
const drivers = (room) => [...room.peers.values()].filter(onRoad);

export function workView(room) {
  const { day, round, job } = room.work;
  return { map: room.map, day, round, job: job && { id: job.id, kind: job.kind, by: job.by, need: job.need, done: job.done, carry: [...job.carry], owner: job.owner, tow: job.tow } };
}

/** `say(payload)` reaches the whole room */
function settle(room, say) {
  const { job } = room.work;
  if (job && job.done > 0 && job.done >= job.need) {
    say({ t: 'work_paid', id: job.id, q: Math.round((job.sum / job.done) * 1000) / 1000, n: Math.max(1, drivers(room).length) });
    room.work.job = null;
    room.work.round++;
  }
  say({ t: 'work', w: workView(room) });
}

export function onWork(room, client, msg, say) {
  const W = room.work, { job } = W, leads = room.hostId === client.id;
  if (!onRoad(client)) return settle(room, say);
  switch (msg.a) {
    case 'take': {
      const m = typeof msg.id === 'string' && /^(\d{1,6})-(\d|r)$/.exec(msg.id);
      if (!m || (job && (job.id === msg.id || (job.by !== client.id && !leads)))) break;
      // Work begun before the room, or before the server was restarted, goes on in it
      if (W.fresh && /^\d{4}-\d\d-\d\d$/.test(msg.day)) { W.day = msg.day; W.round = Number(m[1]); }
      if (Number(m[1]) !== W.round) break;
      W.fresh = false;
      const rescue = m[2] === 'r';
      W.job = { id: msg.id, kind: rescue ? 'rescue' : 'haul', by: client.id, need: rescue ? 1 : Math.min(MAX_LOADS, Math.max(1, drivers(room).length)), done: 0, sum: 0, carry: new Set(), owner: rescue ? client.id : null, tow: false };
      break;
    }
    case 'drop':
      if (job && (job.by === client.id || leads || !room.peers.has(job.by))) W.job = null;
      break;
    case 'load':
      if (job?.kind === 'haul' && job.done + job.carry.size < job.need) job.carry.add(client.id);
      break;
    case 'unload':
      job?.carry.delete(client.id);
      break;
    case 'claim':
      if (job?.kind === 'rescue' && !job.tow) job.owner = client.id;
      break;
    case 'tow':
      if (job?.owner === client.id) job.tow = msg.on === true;
      break;
    case 'done': {
      if (!job || (job.kind === 'haul' ? !job.carry.delete(client.id) : job.owner !== client.id)) break;
      job.done++;
      job.sum += typeof msg.q === 'number' && msg.q >= 0 && msg.q <= 1 ? msg.q : 0.5;
      break;
    }
    default: return;
  }
  settle(room, say);
}

/** Somebody has come onto the map: there is a load for them too, unless the job is well under way */
export function workJoined(room, say) {
  const { job } = room.work;
  if (job?.kind !== 'haul' || job.done > 0) return;
  job.need = Math.min(MAX_LOADS, Math.max(job.need, drivers(room).length));
  settle(room, say);
}

export function workLeft(room, client, say) {
  const { job } = room.work;
  if (!job) return;
  job.carry.delete(client.id);
  if (job.owner === client.id) { job.owner = drivers(room)[0]?.id ?? null; job.tow = false; }
  settle(room, say);
  // A lost connection is back within seconds; after that nobody waits for the missing load
  setTimeout(() => {
    if (room.work.job !== job || room.peers.size === 0) return;
    job.need = Math.max(1, Math.min(job.need, drivers(room).length), job.carry.size + job.done);
    settle(room, say);
  }, LEFT_GRACE_MS).unref();
}
