import type { StatRow } from '../game/sessionStats';
import type { WeatherState } from '../world/weather';
import { asVehicleId, type VehicleId } from '../vehicles/specs';
import type { MapId } from '../world/worldTypes';
import {
  HookEnd,
  MpConnectionStatus,
  PeerProfile,
  PeerWithState,
  RoomSummary,
  RoomWork,
  RoomWinchLink,
  VehicleNetState,
  WinchMode,
  WinchTargetKind
} from './multiplayerTypes';

export interface MultiplayerClientEvents {
  onStatusChange: (status: MpConnectionStatus, roomCode: string | null) => void;
  /** On arrival: what the room has counted, and the line this player had */
  onStatsJoin: (room: string, rows: StatRow[], mine: number) => void;
  onWelcome: (
    id: string,
    slot: number,
    room: string,
    peers: PeerWithState[],
    winchLinks: RoomWinchLink[]
  ) => void;
  /** The map this room is played on */
  onRoomMap: (map: MapId) => void;
  onPeerJoin: (peer: PeerProfile) => void;
  onPeerLeave: (id: string, name: string) => void;
  onPeerProfile: (id: string, name: string, vehicleId: VehicleId, color: string) => void;
  onPeerState: (id: string, state: VehicleNetState, serverTs: number) => void;
  onChat: (id: string, name: string, text: string, ts: number) => void;
  onHorn: (id: string) => void;
  onRadioChannel: (id: string, ch: number) => void;
  onRadioTx: (id: string, slot: number, on: boolean) => void;
  /** first byte: slot of the talker, then u-law samples */
  onRadioVoice: (packet: Uint8Array) => void;
  /** Lap times of the room; `live` when somebody has just driven one */
  onLaps: (laps: unknown[], live: boolean) => void;
  onSoilReset: (id: string, name: string) => void;
  /** Somebody who came later wants to know the holes dug so far */
  onTracksAsk: (id: string, map: string) => void;
  onTracks: (data: string, last: boolean) => void;
  /** Somebody else (or this player) now decides about the room */
  onHost: (id: string) => void;
  /** Weather and slow motion of the room; `joined` when they come with the welcome */
  onRoomSettings: (wx: Partial<WeatherState> | null, slow: number, joined: boolean, damage: number | null, hard: number | null) => void;
  onWinchLinkSet: (link: RoomWinchLink) => void;
  onWinchLinkUpdate: (linkId: string, mode: WinchMode, restLength: number) => void;
  onWinchLinkRemove: (linkId: string, byName?: string) => void;
  onListed: () => void;
  onStats: (row: StatRow, mine: boolean) => void;
  onSessionEnd: (rows: StatRow[]) => void;
  /** `joined`: told on arrival */
  onWork: (work: RoomWork, joined: boolean) => void;
  onWorkPaid: (id: string, quality: number, players: number, extra: number, why: string[]) => void;
  /** A load went from one truck to another; `health` = how whole it still is */
  onWorkGive: (from: string, to: string, health: number) => void;
  /** Storm, duck, dares and moments worth seeing again */
  onFun: (msg: Record<string, unknown>, joined: boolean) => void;
  /** A mission told over the radio */
  onQuest: (msg: Record<string, unknown>, joined: boolean) => void;
  /** Rock, river, ice, somebody lost, and fuel from a friend */
  onWild: (msg: Record<string, unknown>, joined: boolean) => void;
  /** Emergency call: where it stands, a tree that moves, the end */
  onSos: (msg: Record<string, unknown>, joined: boolean) => void;
  /** The founder has started the room, or a player is ready */
  onStarted: () => void;
  onRoomsList: (rooms: RoomSummary[]) => void;
  onPing: (pingMs: number) => void;
  onError: (code: string, msg: string) => void;
}

const r3 = (n: number): number => Math.round(n * 1000) / 1000;

export function resolveWsUrl(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const override = params.get('ws');
    if (override) return override;
  } catch {
    // ignore
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/mp`;
}

/** Secret of this tab, so that whoever opened a room keeps it after a dropped connection. */
function founderKey(): string {
  const make = (): string => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  try {
    const k = sessionStorage.getItem('offroad.founder') ?? make();
    sessionStorage.setItem('offroad.founder', k);
    return k;
  } catch {
    return (memoryKey ??= make());
  }
}
let memoryKey: string | null = null;

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private status: MpConnectionStatus = 'offline';
  private manualDisconnect = false;
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private lastStateSentMs = 0;
  private lastWinchUpdateSentMs = 0;

  localId: string | null = null;
  localSlot = 0;
  roomCode: string | null = null;
  /** The room stands in the list that everybody sees */
  listed = true;
  /** The founder has opened the way to the map */
  started = false;
  ready = false;
  readonly readyPeers = new Set<string>();
  isDriving: () => boolean = () => false;
  private joinedRoom: string | null = null;
  pingMs = 0;
  /** Address for other computers, when the game was opened as localhost */
  lanUrl: string | null = null;

  /** Code of the locked maps, if this player knows it */
  mapCode: () => string | null = () => null;
  /** Map this player is on; a new room takes it over */
  map: MapId = 'proving_ground';
  /** Map the room is on; the host's choice */
  roomMap: MapId | null = null;
  hostId: string | null = null;
  /** Clock of the server minus the clock of this computer (ms) */
  clockOffset = 0;
  private pendingRoom = 'GENEL';
  private pendingProfile: { name: string; vehicleId: VehicleId; color: string } = {
    name: 'Sürücü',
    vehicleId: 'ranger',
    color: '#c6ccd2'
  };

  constructor(private events: MultiplayerClientEvents) {}

  getStatus(): MpConnectionStatus {
    return this.status;
  }

  isConnected(): boolean {
    return this.status === 'connected' && this.ws?.readyState === WebSocket.OPEN;
  }

  isHost(): boolean {
    return this.localId !== null && this.hostId === this.localId;
  }

  /** Weather, clock, slow motion, map and tracks belong to the host while others may be around. */
  mayControlRoom(): boolean {
    return !this.isConnected() || this.isHost();
  }

  sendRoomSettings(wx: WeatherState, slow: number, dmg: number, hard: number): void {
    if (this.isHost()) this.sendRaw({ t: 'room_set', wx, slow, dmg, hard });
  }

  connectAndJoin(
    roomCode: string,
    profile: { name: string; vehicleId: VehicleId; color: string }
  ): void {
    this.manualDisconnect = false;
    this.pendingRoom = roomCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 12) || 'GENEL';
    if (this.pendingRoom.length < 2) this.pendingRoom = 'GENEL';
    this.pendingProfile = { ...profile };

    this.clearReconnectTimer();

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendJoin();
      return;
    }

    this.closeSocketOnly();
    this.setStatus('connecting', this.pendingRoom);

    let ws: WebSocket;
    try {
      ws = new WebSocket(resolveWsUrl());
    } catch {
      this.setStatus('offline', null);
      this.events.onError('WS_INIT', 'WebSocket bağlantısı başlatılamadı.');
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.ws !== ws) return;
      this.reconnectAttempt = 0;
      this.startPingLoop();
      this.sendJoin();
    });

    ws.addEventListener('message', (ev) => {
      if (this.ws !== ws) return;
      if (ev.data instanceof ArrayBuffer) {
        if (ev.data.byteLength > 1) this.events.onRadioVoice(new Uint8Array(ev.data));
        return;
      }
      this.handleMessage(String(ev.data));
    });

    ws.addEventListener('close', () => {
      if (this.ws !== ws) return;
      this.stopPingLoop();
      this.ws = null;
      this.localId = null;
      if (this.manualDisconnect) {
        this.setStatus('offline', null);
        return;
      }
      this.scheduleReconnect();
    });

    ws.addEventListener('error', () => {
      // Close event handles reconnect / status update cleanly
    });
  }

  private asking = false;

  requestRoomsList(): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendRaw({ t: 'list_rooms' });
      return;
    }
    // Temporary quick query socket when offline, one at a time
    if (this.asking) return;
    try {
      const tmp = new WebSocket(resolveWsUrl());
      this.asking = true;
      tmp.addEventListener('close', () => { this.asking = false; });
      const killer = window.setTimeout(() => {
        try {
          tmp.close();
        } catch {
          // ignore
        }
      }, 12000);
      tmp.addEventListener('open', () => {
        tmp.send(JSON.stringify({ t: 'list_rooms' }));
      });
      tmp.addEventListener('message', (ev) => {
        try {
          const msg = JSON.parse(String(ev.data));
          if (msg && msg.t === 'rooms' && Array.isArray(msg.rooms)) {
            this.events.onRoomsList(msg.rooms);
          }
        } catch {
          // ignore
        } finally {
          window.clearTimeout(killer);
          tmp.close();
        }
      });
      tmp.addEventListener('error', () => {
        window.clearTimeout(killer);
      });
    } catch {
      // ignore
    }
  }

  sendProfile(name: string, vehicleId: VehicleId, color: string): void {
    this.pendingProfile = { name, vehicleId, color };
    if (!this.isConnected()) return;
    this.sendRaw({ t: 'profile', name, vehicleId, color });
  }

  /** Shows the code of the locked maps to the server on this connection as well */
  sendMapCode(): void { this.sendRaw({ t: 'unlock', code: this.mapCode() }); }

  /** Tells the room about another map. The answer (onRoomMap) names the one that counts. */
  sendMap(map: MapId): void {
    this.map = map;
    this.sendRaw({ t: 'map', map });
  }

  mayStart(): boolean {
    return this.status === 'offline' || this.isDriving() || (this.isConnected() && (this.isHost() || this.started));
  }

  sendSos(msg: Record<string, unknown>): void { this.sendRaw({ t: 'sos', ...msg }); }
  sendWork(msg: Record<string, unknown>): void { this.sendRaw({ t: 'work', ...msg }); }
  sendQuest(msg: Record<string, unknown>): void { this.sendRaw({ t: 'quest', ...msg }); }
  sendWild(msg: Record<string, unknown>): void { this.sendRaw({ t: 'wild', ...msg }); }
  sendFun(msg: Record<string, unknown>): void { this.sendRaw({ t: 'fun', ...msg }); }

  sendStats(n: number[]): void { if (this.isConnected()) this.sendRaw({ t: 'stats', n }); }

  sendSessionEnd(): void { this.sendRaw({ t: 'session_end' }); }

  sendStart(): void { this.sendRaw({ t: 'start' }); }

  sendReady(on: boolean): void {
    this.ready = on;
    this.sendRaw({ t: 'ready', on });
  }

  sendListed(on: boolean): void { this.sendRaw({ t: 'listed', on }); }

  sendState(state: VehicleNetState): void {
    if (!this.isConnected()) return;
    const now = performance.now();
    if (now - this.lastStateSentMs < 50) return; // 20 Hz max throttle
    this.lastStateSentMs = now;

    const compact: VehicleNetState = {
      p: [r3(state.p[0]), r3(state.p[1]), r3(state.p[2])],
      q: [r3(state.q[0]), r3(state.q[1]), r3(state.q[2]), r3(state.q[3])],
      v: [r3(state.v[0]), r3(state.v[1]), r3(state.v[2])],
      h: [r3(state.h[0]), r3(state.h[1]), r3(state.h[2]), r3(state.h[3])],
      st: r3(state.st),
      sp: [r3(state.sp[0]), r3(state.sp[1]), r3(state.sp[2]), r3(state.sp[3])],
      mc: [r3(state.mc[0]), r3(state.mc[1]), r3(state.mc[2]), r3(state.mc[3])],
      df: [r3(state.df[0]), r3(state.df[1]), r3(state.df[2]), r3(state.df[3])],
      psi: Math.round(state.psi),
      fl: state.fl
    };
    if (state.wa) {
      compact.wa = [r3(state.wa[0]), r3(state.wa[1]), r3(state.wa[2])];
    }
    if (state.rd) compact.rd = [r3(state.rd[0]), r3(state.rd[1]), r3(state.rd[2]), r3(state.rd[3])];
    if (state.he) compact.he = state.he;
    if (state.tr) compact.tr = state.tr;
    if (state.bd !== undefined) compact.bd = r3(state.bd);
    if (state.ax) compact.ax = state.ax;
    if (state.up) compact.up = state.up;
    if (state.lk) compact.lk = state.lk;
    if (state.an) compact.an = state.an;
    if (state.cg) compact.cg = state.cg;
    if (state.wr) compact.wr = state.wr;
    if (state.tl) compact.tl = state.tl;
    if (state.on) compact.on = state.on;
    if (state.ld) compact.ld = state.ld;
    if (state.wt) compact.wt = state.wt;
    this.sendRaw({ t: 'state', s: compact });
  }

  sendChat(text: string): void {
    const clean = text.trim();
    if (!clean || !this.isConnected()) return;
    this.sendRaw({ t: 'chat', text: clean });
  }

  sendHorn(): void {
    if (!this.isConnected()) return;
    this.sendRaw({ t: 'horn' });
  }

  sendRadioChannel(ch: number): void {
    if (this.isConnected()) this.sendRaw({ t: 'radio_ch', ch });
  }

  sendRadioTx(on: boolean): void {
    if (this.isConnected()) this.sendRaw({ t: 'radio_tx', on });
  }

  sendRadioVoice(packet: Uint8Array): void {
    // A connection that cannot keep up drops voice instead of falling behind
    if (this.isConnected() && this.ws!.bufferedAmount < 16000) this.ws!.send(packet);
  }

  /** In small packets: the server takes 4 KB at a time. */
  sendLaps(laps: unknown[]): void {
    for (let i = 0; i < laps.length && this.isConnected(); i += 20) this.sendRaw({ t: 'laps', l: laps.slice(i, i + 20) });
  }

  askTracks(): void { this.sendRaw({ t: 'tracks_ask', map: this.map }); }

  /** Tells the holes a little at a time, so that the game itself never has to wait; stops when `go` says so */
  tellTracks(to: string, parts: Iterator<string>, go: () => boolean): void {
    const more = (): void => {
      if (!this.isConnected() || !go()) return;
      for (let i = 0; i < 2 && this.ws!.bufferedAmount < 16384; i++) {
        const r = parts.next();
        this.sendRaw({ t: 'tracks', to, d: r.done ? '' : r.value, last: r.done === true });
        if (r.done) return;
      }
      window.setTimeout(more, 50);
    };
    more();
  }

  sendSoilReset(): void {
    if (!this.isConnected()) return;
    this.sendRaw({ t: 'soil_reset' });
  }

  sendWinchAttach(params: {
    ownerHook: HookEnd;
    targetKind: WinchTargetKind;
    targetId: string;
    targetHook?: HookEnd;
    targetPos?: [number, number, number];
    mode: WinchMode;
    restLength: number;
  }): void {
    if (!this.isConnected()) return;
    const payload: Record<string, unknown> = {
      t: 'winch_attach',
      ownerHook: params.ownerHook,
      targetKind: params.targetKind,
      targetId: params.targetId,
      mode: params.mode,
      restLength: r3(params.restLength)
    };
    if (params.targetHook !== undefined) {
      payload.targetHook = params.targetHook;
    }
    if (params.targetPos !== undefined) {
      payload.targetPos = [
        r3(params.targetPos[0]),
        r3(params.targetPos[1]),
        r3(params.targetPos[2])
      ];
    }
    this.sendRaw(payload);
  }

  sendWinchUpdate(linkId: string, mode: WinchMode, restLength: number, force = false): void {
    if (!this.isConnected() || !linkId) return;
    const now = performance.now();
    if (!force && now - this.lastWinchUpdateSentMs < 90) return;
    this.lastWinchUpdateSentMs = now;
    this.sendRaw({
      t: 'winch_update',
      linkId,
      mode,
      restLength: r3(restLength)
    });
  }

  sendWinchDetach(linkId?: string): void {
    if (!this.isConnected()) return;
    if (linkId !== undefined) {
      this.sendRaw({ t: 'winch_detach', linkId });
    } else {
      this.sendRaw({ t: 'winch_detach' });
    }
  }

  disconnect(): void {
    this.manualDisconnect = true;
    this.clearReconnectTimer();
    this.stopPingLoop();
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.sendRaw({ t: 'leave' });
    }
    this.closeSocketOnly();
    this.localId = null;
    this.hostId = null;
    this.roomMap = null;
    this.listed = true;
    this.started = this.ready = false;
    this.joinedRoom = null;
    this.roomCode = null;
    this.setStatus('offline', null);
  }

  /** Tries the last room again, now that the code of its map is known */
  rejoin(): void { this.connectAndJoin(this.pendingRoom, this.pendingProfile); }

  private sendJoin(): void {
    const again = this.joinedRoom === this.pendingRoom;
    if (!again) this.ready = false;
    this.sendRaw({
      t: 'join',
      room: this.pendingRoom,
      map: this.map,
      listed: this.listed,
      driving: this.isDriving(),
      again,
      ready: this.ready,
      key: founderKey(),
      code: this.mapCode() ?? undefined,
      name: this.pendingProfile.name,
      vehicleId: this.pendingProfile.vehicleId,
      color: this.pendingProfile.color
    });
  }

  private sendRaw(payload: unknown): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify(payload));
    } catch {
      // ignore closed write errors
    }
  }

  private takeRoomMap(map: unknown): void {
    if (typeof map !== 'string') return;
    this.roomMap = map as MapId;
    this.events.onRoomMap(this.roomMap);
  }

  private setStatus(status: MpConnectionStatus, room: string | null): void {
    this.status = status;
    this.roomCode = room;
    this.events.onStatusChange(status, room);
  }

  private handleMessage(raw: string): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    if (!msg || typeof msg.t !== 'string') return;

    switch (msg.t) {
      case 'welcome': {
        this.localId = String(msg.id);
        this.localSlot = Number(msg.slot) || 0;
        if (typeof msg.now === 'number') this.clockOffset = msg.now - Date.now();
        this.lanUrl = typeof msg.lanUrl === 'string' ? msg.lanUrl : null;
        const room = String(msg.room);
        const peers = Array.isArray(msg.peers) ? (msg.peers as PeerWithState[]) : [];
        const winchLinks = Array.isArray(msg.winchLinks) ? (msg.winchLinks as RoomWinchLink[]) : [];
        this.hostId = typeof msg.host === 'string' ? msg.host : null;
        this.listed = msg.listed !== false;
        this.started = msg.started === true;
        this.joinedRoom = room;
        this.readyPeers.clear();
        for (const p of peers) if (p.ready) this.readyPeers.add(p.id);
        this.setStatus('connected', room);
        this.events.onWelcome(this.localId, this.localSlot, room, peers, winchLinks);
        this.events.onRoomSettings(msg.wx && typeof msg.wx === 'object' ? (msg.wx as Partial<WeatherState>) : null, Number(msg.slow) || 1, true, typeof msg.dmg === 'number' ? msg.dmg : null, typeof msg.hard === 'number' ? msg.hard : null);
        this.takeRoomMap(msg.map);
        this.events.onStarted();
        this.events.onStatsJoin(room, Array.isArray(msg.stats) ? (msg.stats as StatRow[]) : [], Number(msg.statId) || 0);
        if (msg.work) this.events.onWork(msg.work as RoomWork, true);
        this.events.onSos({ t: 'sos', s: msg.sos ?? null }, true);
        this.events.onWild({ t: 'wild', e: msg.wild ?? null }, true);
        this.events.onQuest({ t: 'quest', q: msg.quest ?? null }, true);
        const fun = (msg.fun ?? {}) as Record<string, unknown>;
        for (const [t, k] of [['storm', 's'], ['duck', 'd'], ['dare', 'd']]) this.events.onFun({ t, [k]: fun[t] ?? null }, true);
        this.sendRaw({ t: 'ping', ct: performance.now() });
        break;
      }
      case 'work': {
        this.events.onWork(msg.w as RoomWork, false);
        break;
      }
      case 'stats': {
        this.events.onStats(msg.row as StatRow, msg.mine === true);
        break;
      }
      case 'session_end': {
        this.events.onSessionEnd(Array.isArray(msg.rows) ? (msg.rows as StatRow[]) : []);
        break;
      }
      case 'sos':
      case 'sos_tree':
      case 'sos_paid': {
        this.events.onSos(msg as unknown as Record<string, unknown>, false);
        break;
      }
      case 'work_paid': {
        this.events.onWorkPaid(String(msg.id), Number(msg.q) || 0, Number(msg.n) || 1, Math.min(0.5, Number(msg.b) || 0), Array.isArray(msg.why) ? msg.why.map(String) : []);
        break;
      }
      case 'work_give': {
        this.events.onWorkGive(String(msg.from), String(msg.to), Number(msg.h) || 0.8);
        break;
      }
      case 'quest':
      case 'quest_v':
      case 'quest_run':
      case 'quest_pull':
      case 'quest_paid': {
        this.events.onQuest(msg as unknown as Record<string, unknown>, false);
        break;
      }
      case 'wild':
      case 'wild_rock':
      case 'wild_paid':
      case 'wild_fuel':
      case 'wild_ask': {
        this.events.onWild(msg as unknown as Record<string, unknown>, false);
        break;
      }
      case 'storm':
      case 'duck':
      case 'dare':
      case 'moment': {
        this.events.onFun(msg, false);
        break;
      }
      case 'started': {
        this.started = msg.on === true;
        this.events.onStarted();
        break;
      }
      case 'ready': {
        if (msg.on === true) this.readyPeers.add(String(msg.id));
        else this.readyPeers.delete(String(msg.id));
        this.events.onStarted();
        break;
      }
      case 'listed': {
        this.listed = msg.on === true;
        this.events.onListed();
        break;
      }
      case 'room_map': {
        this.takeRoomMap(msg.map);
        break;
      }
      case 'host': {
        this.hostId = String(msg.id);
        this.events.onHost(this.hostId);
        break;
      }
      case 'room_set': {
        this.events.onRoomSettings(msg.wx && typeof msg.wx === 'object' ? (msg.wx as Partial<WeatherState>) : null, Number(msg.slow) || 1, false, typeof msg.dmg === 'number' ? msg.dmg : null, typeof msg.hard === 'number' ? msg.hard : null);
        break;
      }
      case 'peer_join': {
        if (msg.peer && typeof msg.peer === 'object') {
          this.events.onPeerJoin(msg.peer as PeerProfile);
        }
        break;
      }
      case 'peer_leave': {
        this.events.onPeerLeave(String(msg.id), String(msg.name || 'Oyuncu'));
        break;
      }
      case 'peer_profile': {
        this.events.onPeerProfile(
          String(msg.id),
          String(msg.name || 'Oyuncu'),
          asVehicleId(msg.vehicleId),
          String(msg.color || '#c6ccd2')
        );
        break;
      }
      case 'state': {
        if (msg.s && typeof msg.s === 'object') {
          this.events.onPeerState(String(msg.id), msg.s as VehicleNetState, Number(msg.ts) || Date.now());
        }
        break;
      }
      case 'chat': {
        this.events.onChat(
          String(msg.id),
          String(msg.name || 'Oyuncu'),
          String(msg.text || ''),
          Number(msg.ts) || Date.now()
        );
        break;
      }
      case 'radio_ch': {
        this.events.onRadioChannel(String(msg.id), Number(msg.ch) || 1);
        break;
      }
      case 'radio_tx': {
        this.events.onRadioTx(String(msg.id), Number(msg.slot) || 0, msg.on === true);
        break;
      }
      case 'horn': {
        this.events.onHorn(String(msg.id));
        break;
      }
      case 'laps': {
        if (Array.isArray(msg.l)) this.events.onLaps(msg.l, msg.live === true);
        break;
      }
      case 'tracks_ask': {
        this.events.onTracksAsk(String(msg.id), String(msg.map));
        break;
      }
      case 'tracks': {
        if (typeof msg.d === 'string') this.events.onTracks(msg.d, msg.last === true);
        break;
      }
      case 'soil_reset': {
        this.events.onSoilReset(String(msg.id), String(msg.name || 'Oyuncu'));
        break;
      }
      case 'winch_link_set': {
        if (msg.link && typeof msg.link === 'object') {
          this.events.onWinchLinkSet(msg.link as RoomWinchLink);
        }
        break;
      }
      case 'winch_link_update': {
        if (
          typeof msg.linkId === 'string' &&
          (msg.mode === 'reel_in' || msg.mode === 'tether' || msg.mode === 'spool_out') &&
          typeof msg.restLength === 'number' &&
          Number.isFinite(msg.restLength)
        ) {
          this.events.onWinchLinkUpdate(msg.linkId, msg.mode, msg.restLength);
        }
        break;
      }
      case 'winch_link_remove': {
        if (typeof msg.linkId === 'string') {
          this.events.onWinchLinkRemove(
            msg.linkId,
            typeof msg.byName === 'string' ? msg.byName : undefined
          );
        }
        break;
      }
      case 'rooms': {
        if (Array.isArray(msg.rooms)) {
          this.events.onRoomsList(msg.rooms as RoomSummary[]);
        }
        break;
      }
      case 'pong': {
        const ct = Number(msg.ct);
        if (ct > 0) {
          this.pingMs = Math.max(0, Math.round(performance.now() - ct));
          this.events.onPing(this.pingMs);
        }
        break;
      }
      case 'error': {
        this.events.onError(String(msg.code || 'ERR'), String(msg.msg || 'Bağlantı hatası.'));
        break;
      }
    }
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.pingTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.sendRaw({ t: 'ping', ct: performance.now() });
      }
    }, 3000);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private scheduleReconnect(): void {
    const delays = [1000, 2000, 4000];
    const delay = delays[Math.min(this.reconnectAttempt, delays.length - 1)];
    this.reconnectAttempt++;
    this.setStatus('connecting', this.pendingRoom);
    this.clearReconnectTimer();
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.manualDisconnect) {
        this.connectAndJoin(this.pendingRoom, this.pendingProfile);
      }
    }, delay);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private closeSocketOnly(): void {
    if (!this.ws) return;
    const old = this.ws;
    this.ws = null;
    try {
      old.close();
    } catch {
      // ignore
    }
  }
}
