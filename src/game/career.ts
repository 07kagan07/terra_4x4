import type { VehicleId } from '../vehicles/specs';
import { cleanStyle, STYLES, styleSlot, withStyle } from './style';
import { blocked, inSlot, SELL_BACK, SLOTS, swapCost, UPGRADES, withPart, type Slot, type UpgradeId } from './upgrades';

import { trailerKind, TRAILERS, type TrailerId } from './vans';

const KEY = 'terra_career_v1';

/** Money, finished work and parts of the player, kept in the browser. */
export class Career {
  money = 0;
  jobs = 0;
  earned = 0;
  /** All that were bought, and the one on the hook; the others stand in the depot of the shop. They fit every truck. */
  readonly vans = new Set<TrailerId>();
  hitched: TrailerId | null = null;
  private parts: Partial<Record<VehicleId, UpgradeId[]>> = {};
  /** How each truck looks, and everything of that kind that was ever bought: it fits all trucks and can be changed at will */
  private looks: Partial<Record<VehicleId, string>> = {};
  readonly wardrobe = new Set<string>();
  onChange: (() => void) | null = null;

  constructor() {
    try {
      const r = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>, n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(1e8, Math.round(v)) : 0);
      this.money = n(r.money);
      this.jobs = n(r.jobs);
      this.earned = n(r.earned);
      if (Array.isArray(r.vans)) {
        for (const t of TRAILERS) if (r.vans.includes(t.id)) this.vans.add(t.id);
        const on = trailerKind(r.hitched)?.id;
        this.hitched = on && this.vans.has(on) ? on : null;
      } else if (r.trailer === true) this.vans.add(this.hitched = 'twin'); // there was only this one
      if (r.parts && typeof r.parts === 'object') for (const [v, l] of Object.entries(r.parts as object)) if (Array.isArray(l)) {
        // Whoever bought a part before there were weaker ones has their marks as well
        const own = new Set(UPGRADES.map((u) => u.id).filter((id) => l.includes(id)));
        this.parts[v as VehicleId] = [...SLOTS.reduce<ReadonlySet<UpgradeId>>((s, q) => withPart(s, q, inSlot(s, q)), own)];
      }
      if (Array.isArray(r.wardrobe)) for (const q of STYLES) q.list.forEach((_, i) => { if ((r.wardrobe as unknown[]).includes(`${q.id}${i + 1}`)) this.wardrobe.add(`${q.id}${i + 1}`); });
      if (r.looks && typeof r.looks === 'object') for (const [v, s] of Object.entries(r.looks as object)) this.looks[v as VehicleId] = cleanStyle(s);
    } catch { /* damaged or no storage: a fresh start */ }
  }

  has(v: VehicleId): ReadonlySet<UpgradeId> { return new Set(this.parts[v] ?? []); }

  look(v: VehicleId): string { return this.looks[v] ?? ''; }

  /** Puts a choice on; the first time it is paid. 0 = as from the factory, always free */
  dress(v: VehicleId, id: string, n: number): boolean {
    const c = styleSlot(id)?.list[n - 1], key = `${id}${n}`;
    if (n && (!c || (!this.wardrobe.has(key) && c.price > this.money))) return false;
    if (c && !this.wardrobe.has(key)) { this.money -= c.price; this.wardrobe.add(key); }
    this.looks[v] = withStyle(this.look(v), id, n);
    this.save();
    return true;
  }

  earn(sum: number, job = false): void {
    this.money += Math.round(sum);
    this.earned += Math.round(sum);
    if (job) this.jobs++;
    this.save();
  }

  /** Takes what there is, never more: nobody gets stuck without money. */
  pay(sum: number): number {
    const paid = Math.min(this.money, Math.round(sum));
    this.money -= paid;
    if (paid) this.save();
    return paid;
  }

  /** Another part, or the one from the factory (null), in one place; the old part is taken in exchange */
  fit(v: VehicleId, slot: Slot, id: UpgradeId | null): boolean {
    const own = this.has(v), was = inSlot(own, slot), cost = swapCost(was, id);
    if (was === id || cost > this.money || blocked(own, slot, id)) return false;
    this.money -= cost;
    this.parts[v] = [...withPart(own, slot, id)];
    this.save();
    return true;
  }

  /** Whether this truck can do what asks for a part or the trailer */
  owns(v: VehicleId, part: string): boolean { return part === 'trailer' ? this.hitched !== null : (this.parts[v] ?? []).includes(part as UpgradeId); }

  /** A new trailer goes straight onto the hook, the old one into the depot */
  buyVan(id: TrailerId): boolean {
    const price = trailerKind(id)!.price;
    if (this.vans.has(id) || this.money < price) return false;
    this.money -= price;
    this.vans.add(id);
    this.hitched = id;
    this.save();
    return true;
  }

  sellVan(id: TrailerId): number {
    if (!this.vans.delete(id)) return 0;
    const back = Math.round(trailerKind(id)!.price * SELL_BACK);
    this.money += back;
    if (this.hitched === id) this.hitched = null;
    this.save();
    return back;
  }

  /** Null = off the hook, into the depot */
  hitch(id: TrailerId | null): void {
    if (id && !this.vans.has(id)) return;
    this.hitched = id;
    this.save();
  }

  private save(): void {
    try { localStorage.setItem(KEY, JSON.stringify({ money: this.money, jobs: this.jobs, earned: this.earned, vans: [...this.vans], hitched: this.hitched, parts: this.parts, looks: this.looks, wardrobe: [...this.wardrobe] })); } catch { /* private window */ }
    this.onChange?.();
  }
}
