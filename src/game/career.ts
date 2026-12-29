import type { VehicleId } from '../vehicles/specs';
import { SELL_BACK, TRAILER, UPGRADES, type UpgradeId } from './upgrades';

const KEY = 'terra_career_v1';

/** Money, finished work and parts of the player, kept in the browser. */
export class Career {
  money = 0;
  jobs = 0;
  earned = 0;
  /** One for all trucks */
  trailer = false;
  private parts: Partial<Record<VehicleId, UpgradeId[]>> = {};
  onChange: (() => void) | null = null;

  constructor() {
    try {
      const r = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>, n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(1e8, Math.round(v)) : 0);
      this.money = n(r.money);
      this.jobs = n(r.jobs);
      this.earned = n(r.earned);
      this.trailer = r.trailer === true;
      if (r.parts && typeof r.parts === 'object') for (const [v, l] of Object.entries(r.parts as object)) if (Array.isArray(l)) this.parts[v as VehicleId] = UPGRADES.map((u) => u.id).filter((id) => l.includes(id));
    } catch { /* damaged or no storage: a fresh start */ }
  }

  has(v: VehicleId): ReadonlySet<UpgradeId> { return new Set(this.parts[v] ?? []); }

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

  buy(v: VehicleId, id: UpgradeId): boolean {
    const u = UPGRADES.find((o) => o.id === id), own = (this.parts[v] ??= []);
    if (!u || own.includes(id) || this.money < u.price) return false;
    this.money -= u.price;
    own.push(id);
    this.save();
    return true;
  }

  /** Whether this truck can do what asks for a part or the trailer */
  owns(v: VehicleId, part: string): boolean { return part === 'trailer' ? this.trailer : (this.parts[v] ?? []).includes(part as UpgradeId); }

  /** Buys the trailer, or gives it back */
  trade(buy: boolean): boolean {
    if (buy === this.trailer || (buy && this.money < TRAILER.price)) return false;
    this.trailer = buy;
    this.money += buy ? -TRAILER.price : Math.round(TRAILER.price * SELL_BACK);
    this.save();
    return true;
  }

  /** Parts come off for half their price. */
  sell(v: VehicleId, id: UpgradeId): void {
    const u = UPGRADES.find((o) => o.id === id), own = this.parts[v];
    if (!u || !own?.includes(id)) return;
    this.parts[v] = own.filter((o) => o !== id);
    this.money += Math.round(u.price * SELL_BACK);
    this.save();
  }

  private save(): void {
    try { localStorage.setItem(KEY, JSON.stringify({ money: this.money, jobs: this.jobs, earned: this.earned, trailer: this.trailer, parts: this.parts })); } catch { /* private window */ }
    this.onChange?.();
  }
}
