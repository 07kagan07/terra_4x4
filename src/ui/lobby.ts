import type { RemotePeerSummary } from '../net/remotePlayerManager';
import type { RoomSummary } from '../net/multiplayerTypes';
import { VEHICLE_SPECS, type VehicleId } from '../vehicles/specs';

export interface LobbyView {
  /** null = playing alone */
  room: string | null;
  connected: boolean;
  /** This player chooses the map */
  leads: boolean;
  /** Strangers find the room in the list */
  listed: boolean;
  mayStart: boolean;
  /** The founder has started */
  started: boolean;
  ready: boolean;
  readyPeers: string[];
  hostId: string | null;
  hostName: string;
  me: { name: string; vehicleId: VehicleId; color: string; driving: boolean };
  peers: RemotePeerSummary[];
}

const ROOMS_PER_PAGE = 4;

/** The start screen: first the room, then its map, its players and the own vehicle. */
export class Lobby {
  private readonly root = document.getElementById('garage-overlay')!;
  private readonly room = document.getElementById('lobby-room')!;
  private readonly players = document.getElementById('lobby-players')!;
  private readonly mapNote = document.getElementById('lobby-map-note')!;
  private readonly text = document.getElementById('lobby-note')!;
  private readonly list = document.getElementById('open-rooms')!;
  private readonly more = document.getElementById('btn-more-rooms')!;
  private readonly listed = document.getElementById('btn-lobby-listed')!;
  private readonly start = document.getElementById('btn-start-drive') as HTMLButtonElement;
  private rooms: RoomSummary[] = [];
  private page = 0;
  private ask: () => void = () => {};
  onPickRoom: (code: string) => void = () => {};
  private timer = 0;
  private drawn = '';

  get step(): 'room' | 'garage' { return this.root.dataset.step === 'garage' ? 'garage' : 'room'; }

  show(step: 'room' | 'garage'): void {
    this.root.dataset.step = step;
    if (step === 'room') this.ask();
    this.note('');
  }

  /** Keeps the list of open rooms fresh while somebody is looking at it */
  watchRooms(ask: () => void): void {
    this.ask = ask;
    this.more.addEventListener('click', () => { this.page++; this.drawRooms(); });
    const tick = (): void => { if (this.step === 'room' && !document.hidden) ask(); };
    window.setTimeout(tick, 0);
    window.setInterval(tick, 5000);
    document.addEventListener('visibilitychange', tick);
  }

  setRooms(rooms: RoomSummary[]): void {
    if (this.list.childElementCount && JSON.stringify(rooms) === JSON.stringify(this.rooms)) return;
    this.rooms = rooms;
    this.drawRooms();
  }

  /** In pages instead of a scrolling list */
  private drawRooms(): void {
    const pages = Math.max(1, Math.ceil(this.rooms.length / ROOMS_PER_PAGE));
    this.page %= pages;
    this.more.hidden = pages === 1;
    this.more.textContent = `Diğer odalar (${this.page + 1}/${pages})`;
    if (!this.rooms.length) {
      const p = document.createElement('p');
      p.textContent = 'Şu an açık oda yok. İlk odayı sen kur.';
      this.list.replaceChildren(p);
      return;
    }
    this.list.replaceChildren(...this.rooms.slice(this.page * ROOMS_PER_PAGE, (this.page + 1) * ROOMS_PER_PAGE).map((r) => {
      const el = document.createElement('button'), b = document.createElement('b'), n = document.createElement('span'), small = document.createElement('small');
      const card = document.querySelector(`.map-card[data-map="${r.map}"]`), full = r.count >= r.max;
      el.type = 'button';
      el.className = 'open-room';
      el.disabled = full;
      b.textContent = r.host ? `${r.code} • ${r.host}` : r.code;
      n.textContent = full ? 'Dolu' : `${r.count}/${r.max}`;
      small.textContent = `${card?.querySelector('.mc-title')?.textContent ?? ''}${card?.classList.contains('locked') ? ' 🔒' : ''}`;
      el.append(b, n, small);
      el.addEventListener('click', () => this.onPickRoom(r.code));
      return el;
    }));
  }

  /** A line below the buttons; `ms` 0 = until something else is said */
  note(text: string, bad = false, ms = 0): void {
    window.clearTimeout(this.timer);
    this.text.textContent = text;
    this.text.classList.toggle('bad', bad);
    this.text.classList.toggle('wait', !bad && text.endsWith('…'));
    if (ms) this.timer = window.setTimeout(() => this.note(''), ms);
  }

  update(v: LobbyView): void {
    const key = JSON.stringify([v.room, v.connected, v.leads, v.listed, v.mayStart, v.started, v.ready, v.readyPeers, v.hostId, v.hostName, v.me, v.peers.map((p) => [p.id, p.name, p.vehicleId, p.color, p.driving])]);
    if (key === this.drawn) return;
    this.drawn = key;
    const online = v.room !== null;
    this.root.classList.toggle('solo', !online);
    this.root.classList.toggle('guest', online && !v.leads);
    this.room.textContent = !online ? 'Tek kişilik' : v.connected ? `Oda: ${v.room}` : 'Yeniden bağlanıyor…';
    this.listed.hidden = !online || !v.leads || !v.connected || v.room === 'GENEL';
    this.listed.textContent = v.listed ? 'Listede' : 'Gizli';
    this.listed.title = v.listed ? 'Oda herkesin gördüğü listede. Gizlemek için dokun.' : 'Odaya yalnızca kodu bilen girer. Listeye koymak için dokun.';
    this.listed.classList.toggle('on', v.listed);
    const ready = v.peers.filter((p) => v.readyPeers.includes(p.id)).length;
    this.start.disabled = online && !v.connected && !v.mayStart;
    this.start.classList.toggle('waiting', !v.mayStart && v.ready);
    this.start.textContent = !v.mayStart ? (v.ready ? 'HAZIRSIN ✓ KURUCU BEKLENİYOR' : 'HAZIRIM')
      : online && v.leads && !v.started && v.peers.length ? `BAŞLAT (${ready}/${v.peers.length} hazır)` : 'BAŞLA';
    this.mapNote.textContent = !online ? '' : v.leads ? 'Odayı sen kurdun, haritayı sen seçiyorsun' : `${v.hostName} seçiyor`;
    const chip = (name: string, vehicle: VehicleId, color: string, host: boolean, driving: boolean, me: boolean, isReady: boolean): HTMLElement => {
      const el = document.createElement('span'), dot = document.createElement('i'), b = document.createElement('b'), small = document.createElement('small');
      el.className = me ? 'lobby-player me' : 'lobby-player';
      dot.style.background = color;
      b.textContent = `${host ? '👑 ' : ''}${name}${me ? ' (sen)' : ''}${isReady && !driving && !host ? ' ✓' : ''}`;
      small.textContent = `${VEHICLE_SPECS[vehicle].displayName.split(' ').slice(1, 2).join('')}${driving ? ' • sürüyor' : ''}`;
      el.append(dot, b, small);
      return el;
    };
    this.players.replaceChildren(...(online ? [
      chip(v.me.name, v.me.vehicleId, v.me.color, v.leads, v.me.driving, true, v.ready),
      ...v.peers.map((p) => chip(p.name, p.vehicleId, p.color, p.id === v.hostId, p.driving, false, v.readyPeers.includes(p.id)))
    ] : []));
  }
}
