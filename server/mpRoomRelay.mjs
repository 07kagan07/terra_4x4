import { WebSocketServer } from 'ws';
import { HTTPS_OFFSET } from './httpsTwin.mjs';
import { codeFits, isLocked } from './mapLock.mjs';
import { lanAddresses } from './selfSignedCert.mjs';
import { onSos, sosJoined, sosLeft, sosView } from './sos.mjs';
import { onQuest, questJoined, questLeft, questView } from './quest.mjs';
import { endWild, newWild, onWild, wildLeft, wildView } from './wild.mjs';
import { calm, funJoined, funLeft, funStats, funView, newFun, onFun } from './fun.mjs';
import { newWork, onWork, workBack, workJoined, workLeft, workView } from './work.mjs';

const MAX_ROOM_PLAYERS = 8;
const HEARTBEAT_MS = 15000;
/** So long without a word: a connection of the same player that is taken for dead. A game sends 20 times a second. */
const GHOST_MS = 800;
const CHAT_COOLDOWN_MS = 400;
const HORN_COOLDOWN_MS = 600;
const SOIL_RESET_COOLDOWN_MS = 2000;
const MAX_BUFFERED_BYTES = 65536;
const MAX_TRACKS_BUFFERED = 2e6;
const TRACKS_ASK_COOLDOWN_MS = 4000;
/** Radio: voice comes as 40 ms packets of 8 kHz u-law (320 bytes). */
const RADIO_CHANNELS = 16;
/** Limits for strangers: a game sends well under half of this */
const MAX_CLIENTS = 160;
const MESSAGES_PER_S = 150;
const RADIO_MAX_PACKET = 640;
const RADIO_PACKETS_PER_S = 32;
/** Wrong map codes from one address before it has to wait */
const CODE_TRIES = 8;
const CODE_WAIT_MS = 60000;
const WINCH_MIN_LENGTH = 2.0;
const WINCH_MAX_LENGTH = 38.0;

const r3 = (n) => Math.round(n * 1000) / 1000;

function sanitizeHookEnd(raw) {
  return raw === 'front' || raw === 'rear' ? raw : null;
}

function sanitizeWinchMode(raw) {
  return raw === 'reel_in' || raw === 'tether' || raw === 'spool_out' ? raw : null;
}

function sanitizeWinchTargetKind(raw) {
  return raw === 'world' || raw === 'peer' ? raw : null;
}

function sanitizeWinchTargetId(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return trimmed.length >= 1 && trimmed.length <= 48 ? trimmed : null;
}

function sanitizeRestLength(raw) {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  const clamped = Math.max(WINCH_MIN_LENGTH, Math.min(WINCH_MAX_LENGTH, raw));
  return r3(clamped);
}

function sanitizeTargetPos(raw) {
  if (!Array.isArray(raw) || raw.length !== 3) return null;
  for (let i = 0; i < 3; i++) {
    if (typeof raw[i] !== 'number' || !Number.isFinite(raw[i])) return null;
  }
  return [r3(raw[0]), r3(raw[1]), r3(raw[2])];
}

/**
 * Normalize a room code to 2..12 uppercase alphanumeric/underscore/hyphen chars.
 */
function normalizeRoomCode(raw) {
  if (typeof raw !== 'string') return 'GENEL';
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 12);
  if (cleaned.length < 2) return 'GENEL';
  return cleaned;
}

function sanitizeName(raw, fallback) {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.replace(/\s+/g, ' ').trim().slice(0, 18);
  return trimmed.length > 0 ? trimmed : fallback;
}

const VEHICLE_COLORS = { ranger: '#c6ccd2', amarok: '#eceeec', l200: '#c4581c', jimny: '#c9cf3a', hilux: '#eceef0', rubicon: '#a3181f' };

function sanitizeVehicleId(raw) {
  return Object.hasOwn(VEHICLE_COLORS, raw) ? raw : 'ranger';
}

function sanitizeColor(raw, vehicleId) {
  if (typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw)) {
    return raw.toLowerCase();
  }
  return VEHICLE_COLORS[vehicleId];
}

function sendJson(ws, payload) {
  if (ws.readyState !== 1) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // Ignore transient closed socket write errors
  }
}

const MAPS = ['proving_ground', 'konyaalti_feslikan', 'orman_parkuru', 'kanyon_parkuru', 'buzul_parkuru', 'nehir_parkuru', 'orman_bolgesi', 'kanyon_bolgesi', 'buzul_bolgesi', 'nehir_bolgesi', 'dort_diyar'];
function sanitizeMap(map) {
  return MAPS.includes(map) ? map : null;
}

const WEATHER_KINDS = ['acik', 'bulutlu', 'sis', 'yagmur', 'kar'];
const SLOWMO_STEPS = [1, 0.5, 0.2];

function sanitizeWeather(raw) {
  if (!raw || typeof raw !== 'object' || !WEATHER_KINDS.includes(raw.kind)) return null;
  const out = { v: 1, kind: raw.kind };
  for (const [k, max] of [['hour', 24], ['flow', 3600], ['wet', 1], ['puddle', 1], ['snow', 1]]) {
    if (typeof raw[k] !== 'number' || !Number.isFinite(raw[k])) return null;
    out[k] = r3(Math.max(0, Math.min(max, raw[k])));
  }
  return out;
}

/** Secret of one browser tab: lets the founder of a room take it back after a lost connection. Never sent on. */
function sanitizeKey(raw) {
  return typeof raw === 'string' && /^[a-z0-9]{12,40}$/.test(raw) ? raw : null;
}

function lowestFreeSlot(room) {
  const used = new Set();
  for (const peer of room.peers.values()) {
    used.add(peer.slot);
  }
  for (let s = 0; s < MAX_ROOM_PLAYERS; s++) {
    if (!used.has(s)) return s;
  }
  return 0;
}

function peerSummary(peer, includeState = false) {
  const out = {
    id: peer.id,
    name: peer.name,
    vehicleId: peer.vehicleId,
    color: peer.color,
    slot: peer.slot,
    ready: peer.ready,
    radio: peer.radio
  };
  if (includeState && peer.lastState) {
    out.state = peer.lastState;
  }
  return out;
}

function broadcastRoom(room, payload, excludeId = null, dropWhenBackpressured = false) {
  const data = JSON.stringify(payload);
  for (const peer of room.peers.values()) {
    if (excludeId && peer.id === excludeId) continue;
    if (peer.ws.readyState !== 1) continue;
    if (dropWhenBackpressured && peer.ws.bufferedAmount >= MAX_BUFFERED_BYTES) continue;
    try {
      peer.ws.send(data);
    } catch {
      // Ignore write errors on closing sockets
    }
  }
}

/** The address other computers can use, told only to a player who opened the game as localhost on this machine. */
function lanUrlFor(req) {
  const [host, port] = String(req.headers.host || '').split(':');
  const ip = lanAddresses()[0];
  if ((host !== 'localhost' && host !== '127.0.0.1') || !port || !ip) return undefined;
  return `https://${ip}:${req.socket.encrypted ? port : Number(port) + HTTPS_OFFSET}`;
}

/**
 * Attaches the same-origin multiplayer WebSocket relay on `path` (default `/mp`).
 * `isPublic`: players come over the internet, through the proxy of the host.
 * Leaves all other upgrade paths (such as Vite HMR) completely untouched.
 */
export function attachMultiplayerRelay(httpServer, path = '/mp', { isPublic = false } = {}) {
  if (!httpServer) return null;
  if (httpServer.__mpRelayAttached) return httpServer.__mpRelayAttached;

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  /** @type {Map<string, { code: string, peers: Map<string, any>, winchLinks: Map<string, any> }>} */
  const rooms = new Map();
  /** Wrong map codes by address: how many, and until when they count */
  const wrongCodes = new Map();
  let nextPeerSeq = 1;
  let nextWinchSeq = 1;

  /** Tells everybody on the talker's channel that the key went down or up. */
  function setRadioTx(client, room, on) {
    if (client.radioTx === on) return;
    client.radioTx = on;
    const data = { t: 'radio_tx', id: client.id, slot: client.slot, on };
    for (const p of room.peers.values()) if (p !== client && p.radio === client.radio) sendJson(p.ws, data);
  }

  /** Voice goes only to the players on the same channel. */
  function relayVoice(client, raw) {
    const room = client.roomCode && rooms.get(client.roomCode);
    if (!room || !client.radioTx || raw.length === 0 || raw.length > RADIO_MAX_PACKET) return;
    const now = Date.now();
    client.radioBudget = Math.min(RADIO_PACKETS_PER_S, client.radioBudget + ((now - client.radioMs) / 1000) * RADIO_PACKETS_PER_S);
    client.radioMs = now;
    if (client.radioBudget < 1) return;
    client.radioBudget--;
    const packet = Buffer.allocUnsafe(raw.length + 1);
    packet[0] = client.slot;
    raw.copy(packet, 1);
    for (const p of room.peers.values()) {
      if (p === client || p.radio !== client.radio || p.ws.readyState !== 1 || p.ws.bufferedAmount >= MAX_BUFFERED_BYTES) continue;
      p.ws.send(packet, { binary: true }, () => {});
    }
  }

  /** The host alone decides what everybody shares: weather, clock, slow motion, map and clearing the tracks. */
  function setHost(room, client) {
    room.hostId = client.id;
    broadcastRoom(room, { t: 'host', id: client.id });
  }

  /** Before the host has started the room nobody else gets on the map */
  function setStarted(room, on) {
    if (room.started === on) return;
    room.started = on;
    broadcastRoom(room, { t: 'started', on });
  }

  /** Tries a map code for this player. 'wait' after too many wrong ones. */
  function tryCode(client, code) {
    if (client.mayAll) return 'ok';
    const now = Date.now();
    let w = wrongCodes.get(client.address);
    if (w && w.until < now) { wrongCodes.delete(client.address); w = undefined; }
    if (w && w.n >= CODE_TRIES) return 'wait';
    if (codeFits(code)) { client.mayAll = true; return 'ok'; }
    if (wrongCodes.size > 2000) wrongCodes.clear();
    wrongCodes.set(client.address, { n: (w?.n ?? 0) + 1, until: now + CODE_WAIT_MS });
    return 'wrong';
  }

  function refuseMap(client) {
    sendJson(client.ws, { t: 'error', code: 'MAP_LOCKED', msg: 'Bu harita şifreli.' });
  }

  function removeClientFromRoom(client) {
    client.radioTx = false;
    if (!client.roomCode) return;
    const room = rooms.get(client.roomCode);
    const oldCode = client.roomCode;
    client.roomCode = null;
    if (!room) return;
    room.peers.delete(client.id);
    for (const link of Array.from(room.winchLinks.values())) {
      if (link.ownerId === client.id || (link.targetKind === 'peer' && link.targetId === client.id)) {
        room.winchLinks.delete(link.linkId);
        broadcastRoom(room, {
          t: 'winch_link_remove',
          linkId: link.linkId,
          byName: client.name
        });
      }
    }
    broadcastRoom(room, {
      t: 'peer_leave',
      id: client.id,
      name: client.name
    });
    if (room.peers.size === 0) {
      rooms.delete(oldCode);
      return;
    }
    workLeft(room, client, (m) => broadcastRoom(room, m));
    sosLeft(room, client, (m) => broadcastRoom(room, m));
    questLeft(room, client, (m) => broadcastRoom(room, m));
    funLeft(room, client, (m) => broadcastRoom(room, m));
    wildLeft(room, client, (m) => broadcastRoom(room, m));
    if (room.hostId === client.id) {
      // The one who has been here longest takes over
      setHost(room, room.peers.values().next().value);
      // Nobody has set out yet, so it is up to the new host
      if (![...room.peers.values()].some((p) => p.lastState)) setStarted(room, false);
    }
  }

  function onUpgrade(req, socket, head) {
    let pathname = '/';
    try {
      pathname = new URL(req.url || '/', 'http://localhost').pathname;
    } catch {
      return;
    }
    if (pathname !== path) {
      // Leave Vite HMR and all other upgrade paths completely untouched!
      if (isPublic) socket.destroy();
      return;
    }
    if (wss.clients.size >= MAX_CLIENTS) {
      socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  }

  httpServer.on('upgrade', onUpgrade);

  wss.on('connection', (ws, req) => {
    const lanUrl = isPublic ? undefined : lanUrlFor(req);
    const num = nextPeerSeq++;
    const client = {
      id: `p${num}`,
      slot: 0,
      roomCode: null,
      name: `Sürücü-${String(num % 100).padStart(2, '0')}`,
      vehicleId: 'ranger',
      color: '#c6ccd2',
      /** Knows the code of the locked maps */
      mayAll: false,
      address: String((isPublic && req.headers['x-forwarded-for']) || req.socket.remoteAddress || '').split(',')[0].trim(),
      lastState: null,
      /** Waits in the room for the host to start */
      ready: false,
      /** Was on the road already when it came in */
      driving: false,
      key: null,
      heardMs: Date.now(),
      /** Job this player has walked away from */
      declined: null,
      lastChatMs: 0,
      lastHornMs: 0,
      lastSoilResetMs: 0,
      radio: 1,
      radioTx: false,
      radioBudget: RADIO_PACKETS_PER_S,
      radioMs: 0,
      budget: MESSAGES_PER_S * 2,
      budgetMs: Date.now(),
      isAlive: true,
      ws
    };

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('message', (raw, isBinary) => {
      client.isAlive = true;
      const now = client.heardMs = Date.now();
      client.budget = Math.min(MESSAGES_PER_S * 2, client.budget + ((now - client.budgetMs) / 1000) * MESSAGES_PER_S);
      client.budgetMs = now;
      if (client.budget < 1) return;
      client.budget--;
      if (isBinary) {
        relayVoice(client, raw);
        return;
      }
      let msg;
      try {
        msg = JSON.parse(raw.toString('utf8'));
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;

      switch (msg.t) {
        case 'ping': {
          sendJson(ws, { t: 'pong', ct: Number(msg.ct) || 0, st: Date.now() });
          break;
        }

        case 'list_rooms': {
          const list = [];
          for (const room of rooms.values()) {
            if (!room.listed) continue;
            list.push({ code: room.code, count: room.peers.size, max: MAX_ROOM_PLAYERS, map: room.map, host: room.peers.get(room.hostId)?.name ?? '' });
          }
          list.sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
          sendJson(ws, { t: 'rooms', rooms: list.slice(0, 40) });
          break;
        }

        case 'unlock': {
          const r = tryCode(client, msg.code);
          sendJson(ws, { t: 'unlock', ok: r === 'ok', wait: r === 'wait' });
          break;
        }

        case 'join': {
          const targetCode = normalizeRoomCode(msg.room);
          let room = rooms.get(targetCode);
          // The old, silent connection of somebody who comes back: behind a proxy it takes long until it is known to be dead
          const key = sanitizeKey(msg.key), ghost = room && key && msg.again === true ? [...room.peers.values()].find((p) => p !== client && p.key === key && Date.now() - p.heardMs > GHOST_MS) : null;
          if (room && !room.peers.has(client.id) && room.peers.size - (ghost ? 1 : 0) >= MAX_ROOM_PLAYERS) {
            sendJson(ws, {
              t: 'error',
              code: 'ROOM_FULL',
              msg: `${targetCode} odası dolu (maks ${MAX_ROOM_PLAYERS} oyuncu).`
            });
            return;
          }

          if (msg.code !== undefined) tryCode(client, msg.code);
          if (!client.mayAll && isLocked(room ? room.map : sanitizeMap(msg.map))) {
            removeClientFromRoom(client);
            refuseMap(client);
            return;
          }

          if (ghost) {
            const alone = room.peers.size === 1;
            removeClientFromRoom(ghost);
            if (alone) {
              // The room stays for the one who is just coming back
              rooms.set(targetCode, room);
              workLeft(room, ghost, () => {});
              room.hostId = client.id;
            }
            ghost.ws.terminate();
          }

          // Leave any previous room cleanly first
          removeClientFromRoom(client);
          room = rooms.get(targetCode);

          client.vehicleId = sanitizeVehicleId(msg.vehicleId);
          client.color = sanitizeColor(msg.color, client.vehicleId);
          client.name = sanitizeName(msg.name, client.name);
          client.lastState = null;
          client.ready = msg.ready === true;

          const founder = room && key !== null && key === room.founderKey;
          const fresh = !room;
          if (!room) {
            room = { code: targetCode, started: false, work: newWork(), fun: newFun(), wild: newWild(), stats: new Map(), statSeq: 0, peers: new Map(), winchLinks: new Map(), map: sanitizeMap(msg.map), founderKey: key, hostId: client.id, wx: null, slow: 1, dmg: null, laps: new Map(), listed: targetCode === 'GENEL' || msg.listed === true };
            rooms.set(targetCode, room);
          }

          client.slot = lowestFreeSlot(room);
          client.roomCode = targetCode;

          const existingPeers = [];
          for (const p of room.peers.values()) {
            existingPeers.push(peerSummary(p, true));
          }

          room.peers.set(client.id, client);
          // Somebody already on the road: opened the room from there, or comes back after a lost connection
          if (msg.driving === true && (fresh || founder || msg.again === true)) setStarted(room, true);
          client.driving = room.started && msg.driving === true;
          client.key = key;
          const back = workBack(room, client);
          funJoined(room, client);

          sendJson(ws, {
            t: 'welcome',
            id: client.id,
            slot: client.slot,
            room: targetCode,
            map: room.map,
            host: founder ? client.id : room.hostId,
            wx: room.wx,
            slow: room.slow,
            dmg: room.dmg,
            hard: room.hard,
            listed: room.listed,
            started: room.started,
            work: workView(room),
            sos: sosView(room),
            quest: questView(room),
            fun: funView(room),
            wild: wildView(room),
            stats: [...room.stats.values()],
            statId: room.stats.get(key)?.id ?? 0,
            now: Date.now(),
            lanUrl,
            peers: existingPeers,
            winchLinks: Array.from(room.winchLinks.values())
          });

          broadcastRoom(room, {
            t: 'peer_join',
            peer: peerSummary(client, false)
          }, client.id);
          if (back) broadcastRoom(room, { t: 'work', w: workView(room) }, client.id);
          if (client.driving) { sosJoined(room, client, (m) => broadcastRoom(room, m)); questJoined(room, client, (m) => broadcastRoom(room, m)); }
          if (founder) setHost(room, client);
          const laps = [...room.laps.values()];
          for (let i = 0; i < laps.length; i += 40) sendJson(ws, { t: 'laps', l: laps.slice(i, i + 40) });
          break;
        }

        // One room, one map, chosen by the host; anybody else is told which one it is.
        case 'map': {
          const room = client.roomCode && rooms.get(client.roomCode);
          if (!room) return;
          const map = sanitizeMap(msg.map);
          if (room.hostId === client.id && map && map !== room.map && (client.mayAll || !isLocked(map))) {
            room.map = map;
            room.work.jobs.clear();
            room.sos = null;
            broadcastRoom(room, { t: 'sos', s: null });
            room.quest = null;
            broadcastRoom(room, { t: 'quest', q: null });
            room.work.built = {};
            calm(room, (m) => broadcastRoom(room, m));
            endWild(room, (m) => broadcastRoom(room, m), 60000);
            if (room.fun.dare) { room.fun.dare = null; broadcastRoom(room, { t: 'dare', d: null }); }
            // Whoever does not know the code cannot come along
            if (isLocked(map)) for (const p of [...room.peers.values()]) if (!p.mayAll) { removeClientFromRoom(p); refuseMap(p); }
            broadcastRoom(room, { t: 'room_map', map });
            broadcastRoom(room, { t: 'work', w: workView(room) });
          } else sendJson(ws, { t: 'room_map', map: room.map });
          break;
        }

        case 'start': {
          const room = client.roomCode && rooms.get(client.roomCode);
          if (room && room.hostId === client.id) setStarted(room, true);
          break;
        }

        case 'sos': {
          const room = client.roomCode && rooms.get(client.roomCode);
          if (room) onSos(room, client, msg, (m) => broadcastRoom(room, m));
          // People come first: whatever the land was up to is over
          if (room?.sos && room.wild.ev) endWild(room, (m) => broadcastRoom(room, m));
          break;
        }

        case 'quest': {
          const room = client.roomCode && rooms.get(client.roomCode);
          if (!room?.started) return;
          onQuest(room, client, msg, (m) => broadcastRoom(room, m));
          if (room.quest && room.wild.ev) endWild(room, (m) => broadcastRoom(room, m));
          break;
        }

        case 'wild': {
          const room = client.roomCode && rooms.get(client.roomCode);
          if (room?.started) onWild(room, client, msg, (m) => broadcastRoom(room, m));
          break;
        }

        case 'fun': {
          const room = client.roomCode && rooms.get(client.roomCode);
          if (room?.started) onFun(room, client, msg, (m) => broadcastRoom(room, m));
          break;
        }

        case 'work': {
          const room = client.roomCode && rooms.get(client.roomCode);
          if (room) onWork(room, client, msg, (m) => broadcastRoom(room, m));
          break;
        }

        // What each player has broken so far. Kept by the player's secret, sent on under a plain number.
        case 'stats': {
          const room = client.roomCode && rooms.get(client.roomCode);
          if (!room?.started || !Array.isArray(msg.n) || msg.n.length !== 8 || !msg.n.every((v) => Number.isFinite(v) && v >= 0)) return;
          const key = client.key ?? client.id, old = room.stats.get(key);
          if (!old && room.stats.size >= 40) return;
          const row = { id: old?.id ?? ++room.statSeq, name: client.name, color: client.color, n: msg.n.map((v) => Math.min(9999999, Math.round(v))) };
          room.stats.set(key, row);
          for (const p of room.peers.values()) sendJson(p.ws, { t: 'stats', row, mine: p === client });
          funStats(room, client, old?.n, row.n, (m) => broadcastRoom(room, m));
          break;
        }

        case 'session_end': {
          const room = client.roomCode && rooms.get(client.roomCode);
          if (!room || room.hostId !== client.id) return;
          broadcastRoom(room, { t: 'session_end', rows: [...room.stats.values()] });
          room.stats.clear();
          break;
        }

        case 'ready': {
          const room = client.roomCode && rooms.get(client.roomCode);
          if (!room) return;
          client.ready = msg.on === true;
          broadcastRoom(room, { t: 'ready', id: client.id, on: client.ready }, client.id);
          break;
        }

        // The host decides whether strangers find the room in the list
        case 'listed': {
          const room = client.roomCode && rooms.get(client.roomCode);
          if (!room || room.hostId !== client.id || room.code === 'GENEL') return;
          room.listed = msg.on === true;
          broadcastRoom(room, { t: 'listed', on: room.listed });
          break;
        }

        case 'room_set': {
          const room = client.roomCode && rooms.get(client.roomCode);
          if (!room || room.hostId !== client.id) return;
          const wx = sanitizeWeather(msg.wx), slow = SLOWMO_STEPS.includes(msg.slow) ? msg.slow : null;
          const dmg = typeof msg.dmg === 'number' && msg.dmg >= 0 && msg.dmg <= 2 ? msg.dmg : null;
          if ([0, 1, 2].includes(msg.hard)) room.hard = msg.hard;
          if (!wx && slow === null && dmg === null) return;
          if (dmg !== null) room.dmg = dmg;
          if (wx) room.wx = wx;
          if (slow !== null) room.slow = slow;
          broadcastRoom(room, { t: 'room_set', wx: room.wx, slow: room.slow, dmg: room.dmg, hard: room.hard }, client.id);
          break;
        }

        // Lap times: everybody brings the ones they know, the room passes on what is new
        case 'laps': {
          const room = client.roomCode && rooms.get(client.roomCode);
          if (!room || !Array.isArray(msg.l)) return;
          const fresh = [];
          for (const o of msg.l.slice(0, 20)) {
            const map = sanitizeMap(o?.m), t = Number(o?.t);
            if (!map || typeof o.n !== 'string' || !(t > 30 && t < 36000)) continue;
            const lap = { m: map, v: sanitizeVehicleId(o.v), n: sanitizeName(o.n, 'Sürücü'), t: Math.round(t * 10) / 10 }, key = `${lap.m}|${lap.v}|${lap.n}`, old = room.laps.get(key);
            if ((old && old.t <= lap.t) || (!old && room.laps.size >= 400)) continue;
            room.laps.set(key, lap);
            fresh.push(lap);
          }
          if (fresh.length) broadcastRoom(room, { t: 'laps', l: fresh, live: fresh.length === 1 }, client.id);
          break;
        }

        case 'leave': {
          removeClientFromRoom(client);
          break;
        }

        case 'profile': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;
          client.vehicleId = sanitizeVehicleId(msg.vehicleId);
          client.color = sanitizeColor(msg.color, client.vehicleId);
          client.name = sanitizeName(msg.name, client.name);
          for (const link of room.winchLinks.values()) {
            if (link.ownerId === client.id) {
              link.ownerName = client.name;
            }
            if (link.targetKind === 'peer' && link.targetId === client.id) {
              link.targetName = client.name;
            }
          }
          broadcastRoom(room, {
            t: 'peer_profile',
            id: client.id,
            name: client.name,
            vehicleId: client.vehicleId,
            color: client.color
          }, client.id);
          break;
        }

        case 'state': {
          if (!client.roomCode || !msg.s || typeof msg.s !== 'object') return;
          const room = rooms.get(client.roomCode);
          if (!room || !room.started) return;
          const first = !client.lastState;
          client.lastState = msg.s;
          if (first) { sosJoined(room, client, (m) => broadcastRoom(room, m)); questJoined(room, client, (m) => broadcastRoom(room, m)); workJoined(room, client, (m) => broadcastRoom(room, m)); }
          broadcastRoom(
            room,
            {
              t: 'state',
              id: client.id,
              ts: Date.now(),
              s: msg.s
            },
            client.id,
            true
          );
          break;
        }

        case 'chat': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;
          const now = Date.now();
          if (now - client.lastChatMs < CHAT_COOLDOWN_MS) return;
          if (typeof msg.text !== 'string') return;
          const text = msg.text.replace(/\s+/g, ' ').trim().slice(0, 140);
          if (!text) return;
          client.lastChatMs = now;
          broadcastRoom(room, {
            t: 'chat',
            id: client.id,
            name: client.name,
            text,
            ts: now
          });
          break;
        }

        case 'radio_ch': {
          const room = client.roomCode && rooms.get(client.roomCode);
          if (!room || !Number.isInteger(msg.ch) || msg.ch < 1 || msg.ch > RADIO_CHANNELS || msg.ch === client.radio) return;
          setRadioTx(client, room, false);
          client.radio = msg.ch;
          broadcastRoom(room, { t: 'radio_ch', id: client.id, ch: msg.ch }, client.id);
          // Somebody may be in the middle of a sentence on the new channel
          for (const p of room.peers.values()) {
            if (p !== client && p.radioTx && p.radio === msg.ch) sendJson(ws, { t: 'radio_tx', id: p.id, slot: p.slot, on: true });
          }
          break;
        }

        case 'radio_tx': {
          const room = client.roomCode && rooms.get(client.roomCode);
          if (room) setRadioTx(client, room, msg.on === true);
          break;
        }

        case 'horn': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;
          const now = Date.now();
          if (now - client.lastHornMs < HORN_COOLDOWN_MS) return;
          client.lastHornMs = now;
          broadcastRoom(room, { t: 'horn', id: client.id }, client.id);
          break;
        }

        // Whoever comes later asks for the holes dug so far; the player who has been driving for longest tells them.
        case 'tracks_ask': {
          const room = rooms.get(client.roomCode), now = Date.now();
          if (!room || now - (client.lastTracksAskMs ?? 0) < TRACKS_ASK_COOLDOWN_MS) return;
          client.lastTracksAskMs = now;
          const teller = [...room.peers.values()].find((p) => p !== client && p.lastState && p.ws.readyState === 1);
          client.tracksFrom = teller?.id ?? null;
          (teller ?? client).ws.send(JSON.stringify(teller ? { t: 'tracks_ask', id: client.id, map: String(msg.map).slice(0, 40) } : { t: 'tracks', d: '', last: true }));
          break;
        }

        case 'tracks': {
          const to = rooms.get(client.roomCode)?.peers.get(String(msg.to));
          if (!to || to.tracksFrom !== client.id || typeof msg.d !== 'string' || to.ws.readyState !== 1) return;
          if (msg.last === true) to.tracksFrom = null;
          if (to.ws.bufferedAmount > MAX_TRACKS_BUFFERED) return;
          to.ws.send(JSON.stringify({ t: 'tracks', d: msg.d, last: msg.last === true }));
          break;
        }

        case 'soil_reset': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room || room.hostId !== client.id) return;
          const now = Date.now();
          if (now - client.lastSoilResetMs < SOIL_RESET_COOLDOWN_MS) return;
          client.lastSoilResetMs = now;
          broadcastRoom(room, { t: 'soil_reset', id: client.id, name: client.name }, client.id);
          break;
        }

        case 'winch_attach': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;

          const ownerHook = sanitizeHookEnd(msg.ownerHook);
          const targetKind = sanitizeWinchTargetKind(msg.targetKind);
          const mode = sanitizeWinchMode(msg.mode);
          const restLength = sanitizeRestLength(msg.restLength);
          const targetId = sanitizeWinchTargetId(msg.targetId);
          if (!ownerHook || !targetKind || !mode || restLength === null || !targetId) return;

          let targetName;
          let targetHook;
          let targetPos;

          if (targetKind === 'peer') {
            if (targetId === client.id) return;
            const targetPeer = room.peers.get(targetId);
            if (!targetPeer) return;
            targetHook = sanitizeHookEnd(msg.targetHook);
            if (!targetHook) return;
            targetName = targetPeer.name;
          } else {
            targetPos = sanitizeTargetPos(msg.targetPos);
            if (!targetPos) return;
          }

          for (const old of Array.from(room.winchLinks.values())) {
            if (old.ownerId === client.id) {
              room.winchLinks.delete(old.linkId);
              broadcastRoom(room, {
                t: 'winch_link_remove',
                linkId: old.linkId,
                byName: client.name
              });
            }
          }

          const link = {
            linkId: `w${nextWinchSeq++}`,
            ownerId: client.id,
            ownerName: client.name,
            ownerHook,
            targetKind,
            targetId,
            mode,
            restLength
          };
          if (targetKind === 'peer') {
            link.targetName = targetName;
            link.targetHook = targetHook;
          } else {
            link.targetPos = targetPos;
          }

          room.winchLinks.set(link.linkId, link);
          broadcastRoom(room, { t: 'winch_link_set', link });
          break;
        }

        case 'winch_update': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;
          if (typeof msg.linkId !== 'string') return;
          const link = room.winchLinks.get(msg.linkId);
          if (!link || link.ownerId !== client.id) return;

          const mode = sanitizeWinchMode(msg.mode);
          const restLength = sanitizeRestLength(msg.restLength);
          if (!mode || restLength === null) return;

          link.mode = mode;
          link.restLength = restLength;
          broadcastRoom(
            room,
            {
              t: 'winch_link_update',
              linkId: link.linkId,
              mode: link.mode,
              restLength: link.restLength
            },
            client.id
          );
          break;
        }

        case 'winch_detach': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;

          if (msg.linkId !== undefined) {
            if (typeof msg.linkId !== 'string') return;
            const link = room.winchLinks.get(msg.linkId);
            if (!link) return;
            const isOwner = link.ownerId === client.id;
            const isTargetPeer = link.targetKind === 'peer' && link.targetId === client.id;
            if (!isOwner && !isTargetPeer) return;
            room.winchLinks.delete(link.linkId);
            broadcastRoom(room, {
              t: 'winch_link_remove',
              linkId: link.linkId,
              byName: client.name
            });
          } else {
            for (const link of Array.from(room.winchLinks.values())) {
              if (link.ownerId === client.id) {
                room.winchLinks.delete(link.linkId);
                broadcastRoom(room, {
                  t: 'winch_link_remove',
                  linkId: link.linkId,
                  byName: client.name
                });
              }
            }
          }
          break;
        }
      }
    });

    ws.on('close', () => {
      removeClientFromRoom(client);
    });

    ws.on('error', () => {
      removeClientFromRoom(client);
    });
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.__mpAliveCheckPending) {
        try {
          ws.terminate();
        } catch {
          // ignore
        }
        continue;
      }
      ws.__mpAliveCheckPending = true;
      try {
        ws.ping();
      } catch {
        try {
          ws.terminate();
        } catch {
          // ignore
        }
      }
    }
  }, HEARTBEAT_MS);

  wss.on('connection', (ws) => {
    ws.__mpAliveCheckPending = false;
    ws.on('pong', () => {
      ws.__mpAliveCheckPending = false;
    });
    ws.on('message', () => {
      ws.__mpAliveCheckPending = false;
    });
  });

  const cleanup = () => {
    clearInterval(heartbeat);
    httpServer.off('upgrade', onUpgrade);
    try {
      wss.close();
    } catch {
      // ignore
    }
  };
  httpServer.once('close', cleanup);

  const handle = { wss, rooms, cleanup };
  httpServer.__mpRelayAttached = handle;
  return handle;
}
