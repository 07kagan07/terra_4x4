import type { MapId } from './worldTypes';

/** Where an "Ahmet Bayık Oto" stands: middle of the building; its door looks along `yaw` (0 = +z) */
export interface ShopSite { x: number; z: number; yaw: number }

/** By map and starting point. In a region the shop opens once that place is a repair station. */
export const SHOP_SITES: Partial<Record<MapId, Record<string, ShopSite>>> = {
  proving_ground: { pad: { x: 22, z: -10, yaw: 0 } },
  konyaalti_feslikan: {
    konyaalti: { x: 69.3, z: -40, yaw: 3.93 }, cakirlar: { x: -5812.8, z: -795.5, yaw: 3.93 }, feslikan: { x: -20222, z: 3880.4, yaw: Math.PI }
  },
  orman_parkuru: { kamp: { x: 19.4, z: 8.1, yaw: -1.96 } },
  kanyon_parkuru: { kamp: { x: 20.8, z: 17.6, yaw: -2.23 } },
  buzul_parkuru: { kamp: { x: 17.7, z: 3.5, yaw: -1.78 } },
  nehir_parkuru: { kamp: { x: 19.1, z: 8.7, yaw: -1.99 } },
  orman_bolgesi: { kamp: { x: 24.5, z: -5.2, yaw: -1.36 }, depo: { x: -306.8, z: 1129.1, yaw: 1.11 }, koy: { x: 1278.5, z: 204.6, yaw: 2.58 } },
  kanyon_bolgesi: { kamp: { x: -20.1, z: 8.9, yaw: 1.19 }, vaha: { x: 1278.3, z: 362.6, yaw: -2.79 }, depo: { x: -203.6, z: 1283.8, yaw: 2.69 } },
  buzul_bolgesi: { kamp: { x: -21.5, z: -4.6, yaw: 1.01 }, koy: { x: 1230, z: 365.4, yaw: 0.87 }, depo: { x: 143.2, z: 1259.1, yaw: -0.04 } },
  nehir_bolgesi: { kamp: { x: 20.1, z: -8.9, yaw: -1.5 }, koy: { x: -1235.3, z: 266.3, yaw: -2.76 }, depo: { x: 306.8, z: 1259.1, yaw: -0.31 } },
  dort_diyar: {
    kamp: { x: 6.8, z: 20.9, yaw: -2.83 },
    o_kamp: { x: -1221.5, z: 995.4, yaw: 1.36 }, o_kereste: { x: -2779.9, z: 891.1, yaw: -0.8 }, o_koy: { x: -655, z: 2209.6, yaw: -1.78 },
    o_depo: { x: -1397.7, z: 3228.1, yaw: -0.45 }, o_ocak: { x: -3220.1, z: 2141.1, yaw: 1.95 }, o_kule: { x: -2589, z: 3230.9, yaw: -0.52 },
    b_kamp: { x: -956.8, z: -920.9, yaw: 0.31 }, b_koy: { x: -2860, z: -1200, yaw: -1.57 }, b_balikci: { x: -2626.8, z: -2379.7, yaw: 0.73 },
    b_istasyon: { x: -878.5, z: -3154.6, yaw: -1.36 }, b_kule: { x: -2802.3, z: -3321.9, yaw: 0.45 }, b_depo: { x: -697.7, z: -1921.9, yaw: 0.25 },
    v_kamp: { x: 928, z: -900, yaw: 1.57 }, v_koy: { x: 706.8, z: -1879.1, yaw: -2.48 }, v_kereste: { x: 2783, z: -970.6, yaw: 2.27 },
    v_yayla: { x: 2820.1, z: -3158.9, yaw: -1.15 }, v_kule: { x: 1182.3, z: -3271.9, yaw: -0.1 }, v_depo: { x: 2382.2, z: -1832.9, yaw: 1.29 },
    k_kamp: { x: 878, z: 950, yaw: 1.57 }, k_istasyon: { x: 657.7, z: 2126.2, yaw: -1.11 }, k_vaha: { x: 2637, z: 2150, yaw: -1.92 },
    k_ocak: { x: 2817.8, z: 887.1, yaw: -0.94 }, k_kule: { x: 2056.8, z: 529.1, yaw: -0.31 }, k_depo: { x: 2193.2, z: 3129.1, yaw: 0.31 }
  }
};

/** From the frame of a shop to the map */
export const shopPoint = (s: ShopSite, a: number, b: number): { x: number; z: number } => {
  const c = Math.cos(s.yaw), n = Math.sin(s.yaw);
  return { x: s.x + a * c + b * n, z: s.z - a * n + b * c };
};
/** And back: a to the side, b out of the door */
export const inShop = (s: ShopSite, x: number, z: number): { a: number; b: number } => {
  const c = Math.cos(s.yaw), n = Math.sin(s.yaw), dx = x - s.x, dz = z - s.z;
  return { a: dx * c - dz * n, b: dx * n + dz * c };
};

const SIDE = 6.4, BACK = -6, FRONT = 9.5, SOFT = 5;

/** The levelled yards under the shops of a map */
export class ShopYards {
  private readonly list: Array<ShopSite & { y: number }>;

  /** `top` = height of the land; asked now, before anything stands on it */
  constructor(map: MapId, top: (x: number, z: number) => number) {
    // Level with the way in, so that nobody has to climb into the shop
    this.list = Object.values(SHOP_SITES[map] ?? {}).map((s) => ({ ...s, y: [-2.5, 0, 2.5].reduce((sum, e) => { const p = shopPoint(s, e, FRONT + 0.5); return sum + top(p.x, p.z) / 3; }, 0) }));
  }

  /** 1 on the yard, 0 in the land around it; `y` is then its level */
  readonly hit = { w: 0, y: 0, /** under the concrete */ floor: false };
  at(x: number, z: number): number {
    const h = this.hit;
    h.w = 0;
    for (const s of this.list) {
      if (Math.abs(x - s.x) > 18 || Math.abs(z - s.z) > 18) continue;
      const { a, b } = inShop(s, x, z), d = Math.hypot(Math.max(0, Math.abs(a) - SIDE), Math.max(0, BACK - b, b - FRONT));
      if (d >= SOFT) continue;
      const t = 1 - d / SOFT;
      h.w = t * t * (3 - 2 * t);
      h.y = s.y;
      h.floor = Math.abs(a) < 5.6 && b > -5.4 && b < 6.4;
      return h.w;
    }
    return 0;
  }
}
