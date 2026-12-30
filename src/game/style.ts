import { hasBit, type UpgradeId, type UpgradeSet } from './upgrades';

/**
 * How a truck looks: rims, paint, stickers and accessories. Nothing here changes how it drives. A style is a short text with
 * one letter per place (base 36, 0 = as from the factory), which is also what the friends receive.
 */
export interface Choice { name: string; text: string; price: number; /** Little coloured dot in the list */ dot?: string }
export interface StyleSlot { id: string; icon: string; name: string; stock: { name: string; text: string }; list: Choice[] }

const dot = (n: number): string => `#${n.toString(16).padStart(6, '0')}`;
export interface Metal { color: number; rough: number; metal: number }
/** Rim colours, 0 = the one the rim came with */
export const RIM_COLORS: Metal[] = [
  { color: 0x454b53, rough: 0.34, metal: 0.8 }, { color: 0x141618, rough: 0.6, metal: 0.35 }, { color: 0xc9ced4, rough: 0.22, metal: 0.95 }, { color: 0xf0f3f6, rough: 0.06, metal: 1 },
  { color: 0x8a5a2b, rough: 0.33, metal: 0.85 }, { color: 0xd4a017, rough: 0.25, metal: 0.92 }, { color: 0xe6e7e4, rough: 0.4, metal: 0.05 }, { color: 0xb3150f, rough: 0.32, metal: 0.35 }
];
/** Paints of the shop, 0 = the colour chosen in the menu */
export const PAINTS: Array<Metal & { coat: number }> = [
  { color: 0, rough: 0.27, metal: 0.8, coat: 1 }, { color: 0x15171a, rough: 0.72, metal: 0.3, coat: 0.06 }, { color: 0x4a5433, rough: 0.82, metal: 0.05, coat: 0.03 }, { color: 0xb79a6b, rough: 0.8, metal: 0.05, coat: 0.03 },
  { color: 0x0c1d5c, rough: 0.25, metal: 0.85, coat: 1 }, { color: 0x8e0712, rough: 0.2, metal: 0.8, coat: 1 }, { color: 0xe8590c, rough: 0.3, metal: 0.2, coat: 1 }, { color: 0xf2f4f6, rough: 0.05, metal: 1, coat: 1 }, { color: 0xf0569b, rough: 0.3, metal: 0.25, coat: 1 }
];
const paint = (i: number, name: string, text: string, price: number): Choice => ({ name, text, price, dot: dot(PAINTS[i].color) });
const metal = (i: number, name: string, text: string, price: number): Choice => ({ name, text, price, dot: dot(RIM_COLORS[i].color) });

/** What is written on the rear window; the number in the style is the place in this list, from 1 */
export const SAYINGS = ['BABAM SAĞ OLSUN', 'SOLLAMA, BATARSIN', 'ÇAMURDA DOĞDUM', 'VİNÇ SENDEN, ÇAY BENDEN', 'RAHMETLİ DE HIZLIYDI', 'TAKİP ETME, BEN DE KAYBOLDUM', 'TEKERİM DÖNSÜN YETER'];

/** Order matters: the place in this list is the place in the text */
export const STYLES: StyleSlot[] = [
  { id: 'rim', icon: '🛞', name: 'Jant modeli', stock: { name: 'Fabrika jantı', text: 'Aracın kendi jantı.' }, list: [
    { name: 'Çelik jant', text: 'Sekiz pencereli eski usul çelik. Eğilirse çekiçle düzelir.', price: 700 },
    { name: 'Kilitli jant', text: 'Lastiği dıştan cıvatalı çember tutar. Yarış araçlarının işareti.', price: 2200 },
    { name: 'Altı kollu', text: 'Kalın altı kol, sade ve güçlü.', price: 1400 },
    { name: 'Örgü jant', text: 'İç içe geçen ince kollar. Çamurunu temizlemek ayrı bir hobi.', price: 1800 },
    { name: 'Derin çanak', text: 'Beş kol içeride, geniş dudak dışarıda.', price: 1900 },
    { name: 'Türbin', text: 'On iki eğik kanat. Dururken bile dönüyor gibi.', price: 2000 },
    { name: 'Tepsi jant', text: 'Dümdüz parlak kapak. Annenin tepsisinden tek farkı, üstüne baklava konmaz.', price: 1200 }
  ] },
  { id: 'rimColor', icon: '🎨', name: 'Jant rengi', stock: { name: 'Kendi rengi', text: 'Jant nasıl geldiyse öyle.' }, list: [
    metal(1, 'Mat siyah', 'Kir göstermez.', 300), metal(2, 'Gümüş', 'Her renge gider.', 300), metal(3, 'Krom', 'Ayna gibi. İlk çamura kadar.', 700), metal(4, 'Bronz', 'Koyu renk araca çok yakışır.', 450),
    metal(5, 'Altın', 'Uzaktan belli olur.', 700), metal(6, 'Beyaz', 'Ralli havası.', 300), metal(7, 'Kırmızı', 'Fren kaliperini kıskandırır.', 350)
  ] },
  { id: 'paint', icon: '🖌️', name: 'Boya', stock: { name: 'Menüdeki renk', text: 'Aracı seçerken aldığın renk.' }, list: [
    paint(1, 'Mat siyah', 'Işığı yutar, gece arkadaşların seni bulamaz.', 1500), paint(2, 'Mat haki', 'Ormanda park edersen yerini not al.', 1200), paint(3, 'Çöl kumu', 'Kanyonun rengi, toz belli etmez.', 1200), paint(4, 'Gece mavisi', 'Güneşte açılan metalik lacivert.', 1500),
    paint(5, 'Bordo metalik', 'Derin, parlak kırmızı.', 1500), paint(6, 'Kamyon turuncusu', 'Karda bile kaybolmaz.', 1000), paint(7, 'Krom kaplama', 'Bütün araç ayna. Usta uyardı: her sinek izi görünür.', 3500), paint(8, 'Şeker pembesi', 'Kimse gülmeye cesaret edemez, çünkü onları çamurdan sen çekiyorsun.', 1200)
  ] },
  { id: 'side', icon: '🏷️', name: 'Yan çıkartma', stock: { name: 'Çıkartmasız', text: 'Kapılar temiz.' }, list: [
    { name: 'Retro şerit', text: 'Seksenlerden kalma sarı, turuncu, kırmızı üç şerit.', price: 500 }, { name: 'Damalı', text: 'Arkaya doğru dağılan yarış damaları.', price: 450 }, { name: 'Dağlar', text: 'Kapı boyunca karlı zirveler.', price: 450 },
    { name: 'Alev', text: 'Beygir gücü artmaz ama kimseye söyleme.', price: 600 }, { name: 'TERRA 4×4', text: 'Koca harflerle.', price: 300 }, { name: 'Ahmet Bayık Oto', text: 'Dükkânın reklamı. "Reklamımı taşıyorsun diye indirim yapmam" diyor.', price: 50 }
  ] },
  { id: 'saying', icon: '💬', name: 'Arka cam yazısı', stock: { name: 'Yazısız', text: 'Arkandan gelen bir şey okuyamaz.' }, list: SAYINGS.map((s, i) => ({ name: s, text: ['Klasik.', 'Dostça bir uyarı.', 'Doğum yeri: su birikintisi.', 'Kurtarmaya gelene açık teklif.', 'Arkadaki biraz yavaşlasın diye.', 'Konvoyda ikinci sıradakiler için.', 'Az, öz.'][i], price: 150 })) },
  { id: 'guard', icon: '🐂', name: 'Ön koruma', stock: { name: 'Korumasız', text: 'Aracın kendi tamponu.' }, list: [
    { name: 'Boru koruma', text: 'Parlak kalın boru. Görüntüsü sağlam, darbeyi yine araç yer.', price: 900 }, { name: 'Arazi tamponu', text: 'Siyah çelik kanatlar, kırmızı çeki halkaları, iki sis lambası.', price: 1900 }
  ] },
  { id: 'nose', icon: '🥸', name: 'Burun süsü', stock: { name: 'Süssüz', text: 'Izgara boş.' }, list: [
    { name: 'Nazar boncuğu', text: 'Kem göze ve aks kırığına karşı. Aks için garanti verilmez.', price: 250 }, { name: 'Boynuz', text: 'Kaputun önünde bir çift boğa boynuzu.', price: 600 }, { name: 'Palabıyık', text: 'Araç bir anda köyün muhtarına benzedi.', price: 400 }
  ] },
  { id: 'roof', icon: '🧺', name: 'Tavan', stock: { name: 'Boş tavan', text: 'Üstte bir şey yok.' }, list: [
    { name: 'Tavan sepeti', text: 'Alçak siyah sepet.', price: 900 }, { name: 'Keşif sepeti', text: 'Bidonlar, kürek ve sandıkla dolu sepet.', price: 1800 }, { name: 'Tavan çadırı', text: 'Katlı duran çadır. Yolda kalana da yer var.', price: 2600 }
  ] },
  { id: 'flag', icon: '🚩', name: 'Bayrak', stock: { name: 'Bayraksız', text: 'Direk yok.' }, list: [
    { name: 'Ay yıldız', text: 'Uzun direkte dalgalanır.', price: 250, dot: '#e30a17' }, { name: 'Damalı bayrak', text: 'Finişe hep hazır.', price: 200, dot: '#888' }, { name: 'Korsan bayrağı', text: 'Römorkuna dikkat etsinler.', price: 250, dot: '#111' }, { name: 'Turuncu flama', text: 'Tepenin arkasından bile görünür.', price: 150, dot: '#ff6a00' }
  ] },
  { id: 'film', icon: '🕶️', name: 'Cam filmi', stock: { name: 'Filmsiz', text: 'Aracın kendi camı.' }, list: [
    { name: 'Açık film', text: 'İçerisi yarı görünür.', price: 400 }, { name: 'Koyu film', text: 'Kim kullanıyor belli olmaz. İçeriden bakışı karartmaz.', price: 600 }
  ] }
];

const CLEAN = /^[0-9a-z]{1,16}$/;
/** What came from a friend or from the storage, made safe; '' = everything as from the factory */
export function cleanStyle(s: unknown): string {
  if (typeof s !== 'string' || !CLEAN.test(s)) return '';
  return STYLES.map((q, i) => { const n = parseInt(s[i] ?? '0', 36); return n > 0 && n <= q.list.length ? n.toString(36) : '0'; }).join('').replace(/0+$/, '');
}
export const styleAt = (s: string, id: string): number => parseInt(s[STYLES.findIndex((q) => q.id === id)] ?? '0', 36) || 0;
export function withStyle(s: string, id: string, n: number): string {
  const all = STYLES.map((q, i) => (q.id === id ? n.toString(36) : s[i] ?? '0'));
  return all.join('').replace(/0+$/, '');
}
export const styleSlot = (id: string | null): StyleSlot | undefined => STYLES.find((q) => q.id === id);

/** Bigger tyres: share that the radius grows, share that the width grows */
export const TYRE_GROWTH = [{ r: 0, w: 0 }, { r: 0.07, w: 0.07 }, { r: 0.13, w: 0.13 }] as const;
export type TyreSize = 0 | 1 | 2;
export const sizeOf = (own: UpgradeSet): TyreSize => (own.has('big2') ? 2 : own.has('big') ? 1 : 0);
export const sizeBits = (mask: number): TyreSize => (hasBit(mask, 'big2' as UpgradeId) ? 2 : hasBit(mask, 'big' as UpgradeId) ? 1 : 0);
