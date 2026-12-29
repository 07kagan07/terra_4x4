import type { Built } from '../world/regionNet';

/**
 * What has been rebuilt on a map, kept in the browser of every player. The server forgets rooms, so whoever comes back
 * brings the progress along, and the highest count wins.
 */
const KEY = 'terra_region_v1';
const clean = (o: unknown): Built => {
  const out: Built = {};
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (/^[bc]\d{1,3}$/.test(k) && Number.isInteger(v) && (v as number) > 0 && (v as number) < 1000) out[k] = v as number;
  return out;
};
const read = (): Record<string, unknown> => { try { const o = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; } };
export const loadBuilt = (map: string): Built => clean(read()[map]);
export const saveBuilt = (map: string, b: Built): void => { try { localStorage.setItem(KEY, JSON.stringify({ ...read(), [map]: b })); } catch { /* lasts for the session */ } };
export const mergeBuilt = (a: Built, b: unknown): Built => { const o = { ...a }; for (const [k, v] of Object.entries(clean(b))) o[k] = Math.max(o[k] ?? 0, v); return o; };
/** `a` knows something that `b` does not */
export const ahead = (a: Built, b: Built): boolean => Object.entries(a).some(([k, v]) => v > (b[k] ?? 0));
