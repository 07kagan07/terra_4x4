import type { VehicleSpec } from '../vehicles/specs';
import { sizeOf, TYRE_GROWTH } from './style';

export type UpgradeId = 'mudTires' | 'lift' | 'snorkel' | 'winch' | 'shafts' | 'chip' | 'springs' | 'tank' | 'skid' | 'lamps' |
  'atTires' | 'lift2' | 'snorkel2' | 'winch2' | 'shafts2' | 'chip2' | 'springs2' | 'tank2' | 'skid2' | 'lamps2' | 'big' | 'big2';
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
  { id: 'lamps', icon: '🔦', name: 'Uzun menzilli lambalar', text: 'Gece çok daha uzağı görürsün.', price: 2000 },
  { id: 'atTires', icon: '🛞', name: 'Arazi lastiği', text: 'Asfaltta sessiz, toprakta ve çamurda standart lastikten iyi. Kaygan zirve rampalarına yetmez.', price: 2000 },
  { id: 'lift2', icon: '⬆️', name: 'Yükseltme kiti (+9 cm)', text: 'Derin izlerde ve kayada karnı sürtmez. Araç dik durur, yan eğimde dikkat ister.', price: 11000 },
  { id: 'snorkel2', icon: '🤿', name: 'Siklonlu şnorkel', text: 'Tavanın üstünden nefes alır: motor 1,4 metre suya kadar stop etmez.', price: 7500 },
  { id: 'winch2', icon: '🪝', name: 'Yarış vinci', text: 'Çift motorlu, hafif sentetik halatlı. İki kat güçlü, çok daha hızlı sarar.', price: 10000 },
  { id: 'shafts2', icon: '⚙️', name: 'Yarış aksları', text: 'Krom molibden çelik. Kilit takılı, gaz dipteyken bile kolay kolay kırılmaz.', price: 10000 },
  { id: 'chip2', icon: '⚡', name: 'Büyük turbo', text: 'Kaputta hava girişi, yüzde 22 daha çok tork.', price: 14000 },
  { id: 'springs2', icon: '🏋️', name: 'Ağır yük yayları', text: 'Yarı yarıya daha sert. En ağır römorkta bile arka dimdik durur, boşken biraz zıplatır.', price: 6500 },
  { id: 'tank2', icon: '⛽', name: 'Sefer deposu', text: 'Depo iki katına çıkar.', price: 4500 },
  { id: 'skid2', icon: '🛡️', name: 'Tam alt koruma', text: 'Tampondan şanzımana kadar çelik. Taş darbelerinin dörtte üçünü yutar.', price: 5500 },
  { id: 'lamps2', icon: '🔦', name: 'LED tepe barı', text: 'Tavan boyunca tek ışık: gece en uzağı bununla görürsün.', price: 4000 },
  { id: 'big', icon: '⭕', name: 'Büyük lastik (+%7)', text: 'Araç yükselir, izlerden ve taşlardan daha rahat geçer. Motor biraz daha çok zorlanır.', price: 3000 },
  { id: 'big2', icon: '⭕', name: 'Dev lastik (+%13)', text: 'Herkes dönüp bakar, çukurlar küçülür. Kalkışta ağırlaşır, yan eğimde dikkat ister. Yükseltme kiti olmadan çamurluğa sürter.', price: 7500 }
];

/** One place on the truck and what fits there: first what it left the factory with, then the parts from weaker to stronger */
export interface Slot { id: string; icon: string; name: string; stock: { name: string; text: string }; parts: UpgradeId[] }
export const SLOTS: Slot[] = [
  { id: 'tyres', icon: '🛞', name: 'Lastikler', stock: { name: 'Standart lastik', text: 'Fabrika çıkışı. Asfaltta iyi, çamurda dişleri çabuk dolar.' }, parts: ['atTires', 'mudTires'] },
  { id: 'size', icon: '⭕', name: 'Lastik boyu', stock: { name: 'Standart boy', text: 'Fabrika çıkışı lastik ölçüsü. Takılı lastik çeşidi ne olursa olsun boyu buradan seçilir.' }, parts: ['big', 'big2'] },
  { id: 'height', icon: '⬆️', name: 'Yükseklik', stock: { name: 'Standart yükseklik', text: 'Fabrika çıkışı amortisör ve yaylar.' }, parts: ['lift', 'lift2'] },
  { id: 'air', icon: '🤿', name: 'Şnorkel', stock: { name: 'Şnorkelsiz', text: 'Motor çamurluğun içinden nefes alır, derin suda stop eder.' }, parts: ['snorkel', 'snorkel2'] },
  { id: 'pull', icon: '🪝', name: 'Vinç', stock: { name: 'Standart vinç', text: 'Tamponun içinde gizli duran küçük vinç.' }, parts: ['winch', 'winch2'] },
  { id: 'axles', icon: '⚙️', name: 'Akslar', stock: { name: 'Standart akslar', text: 'Kilit takılıyken bol gaz verilirse kırılabilir.' }, parts: ['shafts', 'shafts2'] },
  { id: 'engine', icon: '⚡', name: 'Motor', stock: { name: 'Standart motor', text: 'Fabrika ayarı.' }, parts: ['chip', 'chip2'] },
  { id: 'rear', icon: '🏋️', name: 'Arka yaylar', stock: { name: 'Standart yaylar', text: 'Ağır römorkta arka çöker.' }, parts: ['springs', 'springs2'] },
  { id: 'fuel', icon: '⛽', name: 'Yakıt deposu', stock: { name: 'Standart depo', text: 'Fabrika çıkışı 70 litre.' }, parts: ['tank', 'tank2'] },
  { id: 'belly', icon: '🛡️', name: 'Karter koruması', stock: { name: 'Korumasız', text: 'Taş doğrudan motora vurur.' }, parts: ['skid', 'skid2'] },
  { id: 'light', icon: '🔦', name: 'Tepe lambaları', stock: { name: 'Lambasız', text: 'Yalnız aracın kendi farları.' }, parts: ['lamps', 'lamps2'] }
];

/** The best part of a place that is among these, null = as from the factory */
export const inSlot = (s: UpgradeSet, slot: Slot): UpgradeId | null => [...slot.parts].reverse().find((id) => s.has(id)) ?? null;
/** The same truck with something else in that place. A stronger part does all the weaker one does, so it brings that one's mark along. */
export function withPart(s: UpgradeSet, slot: Slot, id: UpgradeId | null): UpgradeSet {
  const out = new Set(s);
  slot.parts.forEach((p, i) => { if (id && i <= slot.parts.indexOf(id)) out.add(p); else out.delete(p); });
  return out;
}
/** What is really on the truck: one part per place */
export const mounted = (s: UpgradeSet): Upgrade[] => SLOTS.flatMap((q) => UPGRADES.find((u) => u.id === inSlot(s, q)) ?? []);
export const priceOf = (id: UpgradeId | null): number => UPGRADES.find((u) => u.id === id)?.price ?? 0;
/** What a change costs; the old part is taken back for half its price. Below zero = money back */
export const swapCost = (from: UpgradeId | null, to: UpgradeId | null): number => (from === to ? 0 : priceOf(to) - Math.round(priceOf(from) * SELL_BACK));

/** Why this part cannot go on, or come off, by itself: the biggest tyres need the room of a lift */
export function blocked(own: UpgradeSet, slot: Slot, id: UpgradeId | null): string | null {
  const now = withPart(own, slot, id);
  if (!now.has('big2') || now.has('lift')) return null;
  return slot.id === 'height' ? 'Önce dev lastikleri sök' : 'Önce yükseltme kiti gerekir';
}

/** Share of the price that comes back */
export const SELL_BACK = 0.5;
export const partName = (id: string): string => (id === 'trailer' ? 'Römork' : UPGRADES.find((u) => u.id === id)?.name ?? id);

export type UpgradeSet = ReadonlySet<UpgradeId>;
export const packUpgrades = (s: UpgradeSet): number => UPGRADES.reduce((m, u, i) => m | (s.has(u.id) ? 1 << i : 0), 0);
export const hasBit = (mask: number, id: UpgradeId): boolean => (mask & (1 << UPGRADES.findIndex((u) => u.id === id))) !== 0;

/** The truck as it leaves the workshop. The drawing keeps the original measures, so a lift really stands higher. */
export function tuned(spec: VehicleSpec, s: UpgradeSet): VehicleSpec {
  const o = { ...spec };
  /** By how good the part in a place is: none, the first, the second */
  const by = (a: UpgradeId, b: UpgradeId, none: number, one: number, two: number): number => (s.has(b) ? two : s.has(a) ? one : none);
  const up = by('lift', 'lift2', 0, 0.05, 0.09), shaft = by('shafts', 'shafts2', 1, 1.45, 1.9), torque = by('chip', 'chip2', 1, 1.12, 1.22), damp = by('springs', 'springs2', 1, 1.12, 1.24);
  o.cgHeight += up; o.height += up; o.groundClearance += up; o.wadingDepth += up;
  o.frontRestLength += up; o.rearRestLength += up;
  // Bigger tyres carry the whole truck higher. The same torque pushes less on them, and they are heavier
  const grow = TYRE_GROWTH[sizeOf(s)], more = spec.tireRadius * grow.r;
  o.tireRadius += more; o.tireWidth *= 1 + grow.w;
  o.cgHeight += more; o.height += more; o.groundClearance += more; o.wadingDepth += more;
  o.frontUnsprungKg += grow.r * 130; o.rearUnsprungKg += grow.r * 130;
  o.wadingDepth = Math.max(o.wadingDepth, by('snorkel', 'snorkel2', 0, 1.1, 1.4));
  o.winchStallN *= by('winch', 'winch2', 1, 1.5, 2); o.winchLineSpeed *= by('winch', 'winch2', 1, 1.35, 1.7);
  o.frontShaftNm *= shaft; o.rearShaftNm *= shaft;
  if (torque > 1) o.torqueCurve = o.torqueCurve.map((p) => ({ rpm: p.rpm, torqueNm: p.torqueNm * torque }));
  o.rearSpringStiffness *= by('springs', 'springs2', 1, 1.25, 1.5); o.rearDamperComp *= damp; o.rearDamperReb *= damp;
  return o;
}

const SOFT = new Set(['snow', 'sand', 'forest_soil', 'grass']);
/** Tank, blows let through to the engine, reach of the lights */
export const tankOf = (s: UpgradeSet): number => (s.has('tank2') ? 2 : s.has('tank') ? 1.5 : 1);
export const blowOf = (s: UpgradeSet): number => (s.has('skid2') ? 0.25 : s.has('skid') ? 0.5 : 1);
export const lampReach = (s: UpgradeSet): number => (s.has('lamps2') ? 270 : s.has('lamps') ? 190 : 95);
/** Tyre grip against the standard tyre, by ground */
export function tyreGrip(s: UpgradeSet, surface: string): number {
  if (!s.has('mudTires')) return !s.has('atTires') ? 1 : surface === 'mud' || surface === 'soupy_bog' ? 1.07 : surface === 'asphalt' ? 0.98 : SOFT.has(surface) ? 1.05 : 1;
  if (surface === 'mud' || surface === 'soupy_bog') return 1.16;
  if (SOFT.has(surface)) return 1.09;
  return surface === 'asphalt' ? 0.95 : 1;
}
