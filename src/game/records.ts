import { asVehicleId, VEHICLE_SPECS, type VehicleId } from '../vehicles/specs';
import type { MapId } from '../world/worldTypes';

/** map, vehicle, name, seconds */
export interface Lap { m: MapId; v: VehicleId; n: string; t: number }
const KEY = 'terra_board_v1', KEEP = 12;

/**
 * Fastest laps of a room. The server only passes them on and forgets them with the room; every player keeps a copy
 * and brings it back, so the table lives as long as one of the friends does.
 */
export class Records {
  onChange: (() => void) | null = null;
  private all: Record<string, Lap[]> = {};

  constructor() {
    try {
      const r = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
      for (const [room, l] of Object.entries(r)) if (Array.isArray(l)) this.merge(room, l, false);
    } catch { /* starts empty */ }
  }

  of(room: string, map?: MapId): Lap[] { return (this.all[room] ?? []).filter((l) => !map || l.m === map).sort((a, b) => a.t - b.t); }

  /** One entry per map, name and vehicle: the fastest. Returns what was new. */
  merge(room: string, list: unknown[], save = true): Lap[] {
    const own = (this.all[room] ??= []), fresh: Lap[] = [];
    for (const o of list as Lap[]) {
      if (!o || typeof o.n !== 'string' || typeof o.m !== 'string' || typeof o.t !== 'number' || !(o.t > 30) || o.t > 36000) continue;
      const lap: Lap = { m: o.m, v: asVehicleId(o.v), n: o.n.slice(0, 18), t: Math.round(o.t * 10) / 10 }, i = own.findIndex((q) => q.m === lap.m && q.n === lap.n && q.v === lap.v);
      if (i >= 0 && own[i].t <= lap.t) continue;
      if (i >= 0) own.splice(i, 1);
      own.push(lap);
      fresh.push(lap);
    }
    const maps = new Set(own.map((l) => l.m));
    this.all[room] = [...maps].flatMap((m) => own.filter((l) => l.m === m).sort((a, b) => a.t - b.t).slice(0, KEEP));
    if (fresh.length && save) {
      try { localStorage.setItem(KEY, JSON.stringify(this.all)); } catch { /* lasts for the session */ }
      this.onChange?.();
    }
    return fresh;
  }

  /** Table for one map; names come from other players, so only as text. */
  table(room: string, map: MapId, me: string, time: (t: number) => string): HTMLElement {
    const box = document.createElement('div'), list = this.of(room, map);
    box.className = 'work-list';
    list.forEach((l, i) => {
      const d = document.createElement('div'), n = document.createElement('b'), v = document.createElement('small'), t = document.createElement('strong');
      d.className = `rec-row${l.n === me ? ' me' : ''}`;
      n.textContent = `${['🥇', '🥈', '🥉'][i] ?? `${i + 1}.`} ${l.n}`;
      v.textContent = VEHICLE_SPECS[l.v].shortName;
      t.textContent = time(l.t);
      d.append(n, v, t);
      box.append(d);
    });
    if (!list.length) box.textContent = 'Bu haritada henüz derece yok. Kamptan başlayıp turu bitiren ilk kişi listeye girer.';
    return box;
  }
}
