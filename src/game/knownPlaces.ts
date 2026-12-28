/** Places of the regions a player has driven to. Kept in the browser: everybody explores for themselves. */
const KEY = 'terra_known_v1';
const read = (): Record<string, unknown> => { try { const o = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; } };
const cache = new Map<string, Set<string>>();

export function knownPlaces(map: string): Set<string> {
  let s = cache.get(map);
  if (!s) {
    const l = read()[map];
    cache.set(map, (s = new Set(Array.isArray(l) ? l.filter((v): v is string => typeof v === 'string') : [])));
  }
  return s;
}
/** false if it was known already */
export function discover(map: string, id: string): boolean {
  const s = knownPlaces(map);
  if (s.has(id)) return false;
  s.add(id);
  try { localStorage.setItem(KEY, JSON.stringify({ ...read(), [map]: [...s] })); } catch { /* lasts for the session */ }
  return true;
}
/** Less than a job over the same way brings in */
export const flightPrice = (metres: number): number => Math.round((150 + metres * 0.12) / 10) * 10;
