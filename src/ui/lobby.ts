import type { RemotePeerSummary } from '../net/remotePlayerManager';
import { VEHICLE_SPECS, type VehicleId } from '../vehicles/specs';

export interface LobbyView {
  /** null = playing alone */
  room: string | null;
  connected: boolean;
  /** This player chooses the map */
  leads: boolean;
  hostId: string | null;
  hostName: string;
  me: { name: string; vehicleId: VehicleId; color: string; driving: boolean };
  peers: RemotePeerSummary[];
}

/** The start screen: first the room, then its map, its players and the own vehicle. */
export class Lobby {
  private readonly root = document.getElementById('garage-overlay')!;
  private readonly room = document.getElementById('lobby-room')!;
  private readonly players = document.getElementById('lobby-players')!;
  private readonly mapNote = document.getElementById('lobby-map-note')!;
  private readonly text = document.getElementById('lobby-note')!;
  private timer = 0;
  private drawn = '';

  get step(): 'room' | 'garage' { return this.root.dataset.step === 'garage' ? 'garage' : 'room'; }

  show(step: 'room' | 'garage'): void {
    this.root.dataset.step = step;
    this.note('');
  }

  /** A line below the buttons; `ms` 0 = until something else is said */
  note(text: string, bad = false, ms = 0): void {
    window.clearTimeout(this.timer);
    this.text.textContent = text;
    this.text.classList.toggle('bad', bad);
    if (ms) this.timer = window.setTimeout(() => this.note(''), ms);
  }

  update(v: LobbyView): void {
    const key = JSON.stringify([v.room, v.connected, v.leads, v.hostId, v.hostName, v.me, v.peers.map((p) => [p.id, p.name, p.vehicleId, p.color, p.driving])]);
    if (key === this.drawn) return;
    this.drawn = key;
    const online = v.room !== null;
    this.root.classList.toggle('solo', !online);
    this.root.classList.toggle('guest', online && !v.leads);
    this.room.textContent = !online ? 'Tek kişilik' : v.connected ? `Oda: ${v.room}` : 'Yeniden bağlanıyor…';
    this.mapNote.textContent = !online ? '' : v.leads ? 'Odayı sen kurdun, haritayı sen seçiyorsun' : `${v.hostName} seçiyor`;
    const chip = (name: string, vehicle: VehicleId, color: string, host: boolean, driving: boolean, me: boolean): HTMLElement => {
      const el = document.createElement('span'), dot = document.createElement('i'), b = document.createElement('b'), small = document.createElement('small');
      el.className = me ? 'lobby-player me' : 'lobby-player';
      dot.style.background = color;
      b.textContent = `${host ? '👑 ' : ''}${name}${me ? ' (sen)' : ''}`;
      small.textContent = `${VEHICLE_SPECS[vehicle].displayName.split(' ').slice(1, 2).join('')}${driving ? ' • sürüyor' : ''}`;
      el.append(dot, b, small);
      return el;
    };
    this.players.replaceChildren(...(online ? [
      chip(v.me.name, v.me.vehicleId, v.me.color, v.leads, v.me.driving, true),
      ...v.peers.map((p) => chip(p.name, p.vehicleId, p.color, p.id === v.hostId, p.driving, false))
    ] : []));
  }
}
