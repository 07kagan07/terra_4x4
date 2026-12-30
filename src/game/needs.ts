import type { RoomJob } from '../net/multiplayerTypes';
import { projectDone, type Built, type Need, type Project, type RegionNet } from '../world/regionNet';
import { isHeavy, isHuge } from './cargo';

/**
 * Work on the large map is never made up: every job is one load that some place is waiting for. This hands the open
 * needs out to the slots of the job list, the same way in every game of a room.
 */

const hash = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); h = Math.imul(h ^ (h >>> 15), 2246822507); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
/** Work can go on here: its turn has come and it is not finished */
export const isOpen = (p: Project, b: Built): boolean => (!p.open || p.open(b)) && !projectDone(p, b);
const summit = (n: Need): boolean => n.to.endsWith('zirve');

/** Repairs that are due: the first unfinished one of every part, as far as its goods can be had */
export function repairsDue(R: RegionNet, b: Built, crowd: number): Need[] {
  const first = new Map<number, Need[]>();
  for (const p of R.projects) {
    if (p.id === 'gelisim' || !isOpen(p, b)) continue;
    const part = Math.floor(Number(p.needs[0].slot.slice(1)) / 6), can = p.needs.filter((n) => (b[n.slot] ?? 0) < n.count && (n.ready?.(b) ?? true));
    if (can.length && !first.has(part)) first.set(part, can);
  }
  // For one or two people one kind of goods from each is enough to choose from
  return [...first.values()].flatMap((l) => (crowd < 3 ? l.slice(0, 1) : l));
}

/** Counter of the need that each slot works for. What friends already have on the way is not handed out twice. */
export function shareOut(R: RegionNet, b: Built, day: string, slots: string[], crowd: number, jobs: RoomJob[], cost: (n: Need) => number): Record<string, string> {
  const out: Record<string, string> = {}, busy = new Set<string>(), under: Record<string, number> = {};
  for (const j of jobs) if (j.aim && j.id[0] !== 'b') { const s = j.id.split('-')[0]; out[s] = j.aim; busy.add(s); under[j.aim] = (under[j.aim] ?? 0) + j.need; }
  const rest = (n: Need): number => n.count - (b[n.slot] ?? 0) - (under[n.slot] ?? 0);
  // What has been started is finished first; what is near and needs no parts comes before the long hauls
  const list = R.projects.filter((p) => p.id === 'gelisim' && isOpen(p, b)).flatMap((p) => {
    const begun = p.place === 'ticaret' ? -9 : p.needs.some((n) => (b[n.slot] ?? 0) > 0) ? 0.4 : 0;
    return p.needs.filter((n) => (n.ready?.(b) ?? true) && rest(n) > 0).map((n) => ({ n, v: 0.6 * hash(`${day}${n.slot}`) + cost(n) - begun }));
  }).sort((p, q) => p.v - q.v).map((o) => o.n);
  const give = (kind: string, fits: (n: Need, slot: string) => boolean, again = false): void => {
    for (const s of slots) {
      if (s[0] !== kind || busy.has(s)) continue;
      const free = list.filter((n) => fits(n, s) && (again || rest(n) > 0)), ends = Object.values(out).map((v) => list.find((n) => n.slot === v)?.to);
      const n = free.find((o) => !ends.includes(o.to)) ?? free[0];
      if (!n) continue;
      out[s] = n.slot;
      under[n.slot] = (under[n.slot] ?? 0) + 1;
    }
  };
  const light = (n: Need): boolean => !isHeavy(n.cargo) && !summit(n) && n.cargo !== 'medic', most = Math.max(0, ...list.filter(light).map(rest));
  give('k', (n) => n.cargo === 'medic');
  give('z', summit);
  // The last of these slots is for the low loader
  give('g', (n, s) => isHeavy(n.cargo) && isHuge(n.cargo) === (s === 'g2') && !summit(n));
  // Everybody in the crew brings one
  give('d', (n) => light(n) && rest(n) >= Math.min(crowd, most));
  give('h', (n) => light(n) || (n.cargo === 'medic' && crowd < 2));
  give('r', light, true);
  give('t', light, true);
  return out;
}
