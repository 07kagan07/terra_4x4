import type { VehicleSpec } from '../vehicles/specs';

export type UpgradeId = 'mudTires' | 'lift' | 'snorkel' | 'winch' | 'shafts' | 'chip' | 'springs' | 'tank' | 'skid' | 'lamps';
export interface Upgrade { id: UpgradeId; icon: string; name: string; text: string; price: number }

/** Order matters: the place in this list is the bit other players receive. */
export const UPGRADES: Upgrade[] = [
  { id: 'mudTires', icon: '🛞', name: 'Çamur lastiği', text: 'Kaygan rampaları çıkmanın tek yolu: zirvelere bununla ulaşılır. Çamur, kar ve kumda da daha iyi tutunur.', price: 4500 },
  { id: 'lift', icon: '⬆️', name: 'Yükseltme kiti (+5 cm)', text: 'Altı daha az sürter, sudan rahat geçer. Yan yatmaya biraz daha açık.', price: 6500 },
  { id: 'snorkel', icon: '🤿', name: 'Şnorkel', text: 'Derin geçitlerden geçirir: motor 1,1 metre suya kadar stop etmez. Bölgelerde yeni kestirme yollar açar.', price: 4000 },
  { id: 'winch', icon: '🪝', name: 'Güçlü vinç', text: 'Yarım kat daha güçlü ve hızlı çeker.', price: 5500 },
  { id: 'shafts', icon: '⚙️', name: 'Güçlendirilmiş akslar', text: 'Kilit takılıyken çok daha zor kırılır.', price: 5500 },
  { id: 'chip', icon: '⚡', name: 'Motor yazılımı', text: 'Yüzde 12 daha çok tork.', price: 8000 },
  { id: 'springs', icon: '🏋️', name: 'Yük yayları', text: 'En ağır römork işlerini açar. Yükte arka çökmez, araç daha az sallanır.', price: 3500 },
  { id: 'tank', icon: '⛽', name: 'Uzun yol deposu', text: 'Depo yarım kat büyür.', price: 2500 },
  { id: 'skid', icon: '🛡️', name: 'Karter koruması', text: 'Taş darbeleri motora yarı yarıya az zarar verir.', price: 3000 },
  { id: 'lamps', icon: '🔦', name: 'Uzun menzilli lambalar', text: 'Gece çok daha uzağı görürsün.', price: 2000 }
];

/** Bought once, for every truck */
export const TRAILER = { icon: '🚛', name: 'Römork', text: 'Kasaya sığmayan ağır yükleri taşır, çok daha iyi kazandıran işleri açar. Bir kere alınır, bütün araçlarında kullanılır.', price: 9000 };
/** Share of the price that comes back */
export const SELL_BACK = 0.5;
export const partName = (id: string): string => (id === 'trailer' ? TRAILER.name : UPGRADES.find((u) => u.id === id)?.name ?? id);

export type UpgradeSet = ReadonlySet<UpgradeId>;
export const packUpgrades = (s: UpgradeSet): number => UPGRADES.reduce((m, u, i) => m | (s.has(u.id) ? 1 << i : 0), 0);
export const hasBit = (mask: number, id: UpgradeId): boolean => (mask & (1 << UPGRADES.findIndex((u) => u.id === id))) !== 0;

/** The truck as it leaves the workshop. The drawing keeps the original measures, so a lift really stands higher. */
export function tuned(spec: VehicleSpec, s: UpgradeSet): VehicleSpec {
  const o = { ...spec };
  if (s.has('lift')) {
    o.cgHeight += 0.05; o.height += 0.05; o.groundClearance += 0.05; o.wadingDepth += 0.05;
    o.frontRestLength += 0.05; o.rearRestLength += 0.05;
  }
  if (s.has('snorkel')) o.wadingDepth = Math.max(o.wadingDepth, 1.1);
  if (s.has('winch')) { o.winchStallN *= 1.5; o.winchLineSpeed *= 1.35; }
  if (s.has('shafts')) { o.frontShaftNm *= 1.45; o.rearShaftNm *= 1.45; }
  if (s.has('chip')) o.torqueCurve = o.torqueCurve.map((p) => ({ rpm: p.rpm, torqueNm: p.torqueNm * 1.12 }));
  if (s.has('springs')) { o.rearSpringStiffness *= 1.25; o.rearDamperComp *= 1.12; o.rearDamperReb *= 1.12; }
  return o;
}

/** Tyre grip against the standard tyre, by ground */
export function tyreGrip(s: UpgradeSet, surface: string): number {
  if (!s.has('mudTires')) return 1;
  if (surface === 'mud' || surface === 'soupy_bog') return 1.16;
  if (surface === 'snow' || surface === 'sand' || surface === 'forest_soil' || surface === 'grass') return 1.09;
  return surface === 'asphalt' ? 0.95 : 1;
}
