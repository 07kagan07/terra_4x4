import { CANYON_REGION } from './canyonRegion';
import type { Kind as CanyonKind } from './canyonTrail';
import { FOREST_REGION } from './forestRegion';
import type { Kind as ForestKind } from './forestTrail';
import { GLACIER_REGION } from './glacierRegion';
import type { Kind as GlacierKind } from './glacierTrail';
import type { Place, Project, RegionDef, WayPlan } from './regionNet';
import { RIVER_REGION } from './riverRegion';
import type { Kind as RiverKind } from './riverPlan';

/**
 * The large map: glacier, forest, rainy valley and canyon side by side, two rivers that run through all of it from north
 * to south, a town where the four meet and a pass on every border. Each part is a region in its own right, written
 * around its own middle; `grandTrail.ts` sets them side by side.
 */

/** Metres from the middle of the map to the middle of each part, along both axes */
export const HALF = 1900;
/** River of the west and of the east, on the whole map, in the direction they flow */
const WEST: Array<[number, number]> = [
  [-2150, -5500], [-2050, -4900], [-2200, -4300], [-1800, -3800], [-1950, -3250], [-1650, -2800], [-1750, -2350], [-1480, -1900], [-1550, -1450], [-1400, -1000], [-1520, -500], [-1500, 0],
  [-1570, 400], [-1720, 850], [-1650, 1300], [-1780, 1750], [-1960, 2200], [-1840, 2650], [-1980, 3100], [-1840, 3600], [-1960, 4300], [-1860, 5500]
];
const EAST: Array<[number, number]> = [
  [2050, -3600], [1960, -3400], [2100, -3150], [1950, -2850], [1750, -2550], [1850, -2200], [1650, -1850], [1750, -1450], [1550, -1050], [1650, -600], [1500, 0],
  [1600, 450], [1420, 900], [1550, 1350], [1380, 1800], [1520, 2250], [1340, 2700], [1480, 3150], [1300, 3600], [1450, 4300], [1350, 5500]
];
/** The main roads from the town lead through mud, too: a loaded truck without mud tyres has to get through there */
const soft = <T extends { gentle: object; upTo: object }>(r: T): T => ({ ...r, gentle: { ...r.gentle, mud: 0.022 }, upTo: { ...r.upTo, mud: 0.03 } });
/** Piece of a river as a part sees it: a little more than its own share */
const share = (line: Array<[number, number]>, cx: number, cz: number): Array<[number, number]> => line.filter(([, z]) => Math.abs(z - cz) < HALF + 1700).map(([x, z]) => [x - cx, z - cz]);

const corner = (x: number, z: number, ghost: boolean): Place => ({ id: 'merkez', name: 'Dörtyol', x, z, r: 66, look: 'merkez', ...(ghost ? { ghost } : {}) });
const pass = (id: string, name: string, x: number, z: number, ghost: boolean): Place => ({ id, name, x, z, r: 34, look: 'gecit', ...(ghost ? { ghost } : {}) });

// --- forest, south-west ----------------------------------------------------------------------------------------------------------

const FOREST_WAYS: WayPlan<ForestKind>[] = [
  { id: 'giris', a: 'merkez', b: 'kamp', name: 'Orman Girişi', via: [1650, -1580, 1290, -1520, 1130, -1160], plan: [['flow', 'Orman Girişi', 420, 1], ['hills', 'Kestane Tepeleri', 380, 2], ['mud', 'Kestane Çamuru', 260, 2], ['flow', 'Çam Kampı Yolu', 340, 1]] },
  { id: 'kopru', a: 'kamp', b: 'kereste', name: 'Köprü Yolu', via: [480, -820, 200, -900, -120, -780, -520, -930], plan: [['flow', 'Köprü Yolu', 320, 1], ['flow', 'Karşı Yaka', 360, 1], ['whoops', 'Zıpzıp Koru', 280, 1], ['flow', 'Kereste Yolu', 320, 1]], cross: { after: 1, kind: 'bridge', half: 52, name: 'Yıkık Köprü', level: 1 } },
  { id: 'kuzey', a: 'kereste', b: 'gw', name: 'Kar Geçidi', via: [-1080, -1260, -800, -1470, -1000, -1690], plan: [['climb', 'Kar Tırmanışı', 330, 3], ['flow', 'Çamlık Sırtı', 340, 1], ['snow', 'Kar Sınırı', 320, 2]] },
  { id: 'dere', a: 'kamp', b: 'koy', name: 'Bağ Yolu', via: [930, -610, 800, -260, 1080, -20], plan: [['flow', 'Bağ Yolu', 420, 1], ['whoops', 'Bağ Dalgaları', 280, 1], ['mud', 'Bağ Çamuru', 260, 2], ['flow', 'Köy Yolu', 320, 1]] },
  { id: 'dogu', a: 'koy', b: 'gs', name: 'Kızıl Geçit Yolu', via: [1440, 170, 1660, 440], plan: [['flow', 'Köy Çıkışı', 320, 1], ['hills', 'Son Tepeler', 360, 2]] },
  { id: 'bag', a: 'koy', b: 'depo', name: 'Yamaç Yolu', via: [1360, 660, 1010, 830, 980, 1170, 700, 1190], plan: [['flow', 'Aşağı Mahalle', 360, 1], ['side', 'Yamaç Geçidi', 320, 3], ['hills', 'Deve Sırtı', 340, 2], ['flow', 'Depo Yolu', 320, 1]] },
  { id: 'gecit', a: 'depo', b: 'kule', name: 'Geniş Geçit Yolu', via: [230, 1440, -80, 1310, -400, 1480], plan: [['flow', 'Aşağı Vadi', 380, 1], ['mud', 'Söğütlü Çamur', 320, 2], ['flow', 'Kule Yolu', 320, 1]], cross: { after: 1, kind: 'ford', half: 32, name: 'Geniş Geçit', level: 2 } },
  { id: 'heyelan', a: 'ocak', b: 'kule', name: 'Güney Yolu', via: [-1520, 560, -1210, 830, -1300, 1150, -980, 1290], plan: [['flow', 'Ocak Çıkışı', 340, 1], ['plain', 'Heyelan Yamacı', 330, 1], ['twist', 'Çapraz Çukurlar', 200, 2], ['flow', 'Meşelik', 380, 1]], slide: 1 },
  { id: 'tas', a: 'kereste', b: 'ocak', name: 'Taş Yolu', via: [-1260, -820, -1400, -480, -1220, -110], plan: [['flow', 'Taş Yolu', 420, 1], ['rocks', 'Kaya Bahçesi', 200, 3], ['flow', 'Ocak Girişi', 380, 1]] },
  { id: 'eski', a: 'koy', b: 'ocak', name: 'Eski Geçit', via: [840, 260, 480, 90, 160, 240, -200, 130, -620, 330, -970, 160], plan: [['ruts', 'Eski Tomruk İzi', 380, 3], ['swamp', 'Bataklık', 170, 4], ['mud', 'Bataklık Çıkışı', 180, 3], ['climb', 'Taş Tırmanışı', 420, 4], ['rocks', 'Kaya Eşiği', 180, 4], ['flow', 'Ocak Düzü', 260, 2]], cross: { after: 3, kind: 'ford', half: 26, name: 'Eski Geçit', level: 3 }, need: 'snorkel' },
  { id: 'zirve', a: 'kereste', b: 'zirve', name: 'Kartal Yolu', via: [-700, -860, -560, -700, -760, -540, -900, -470], plan: [['flow', 'Kartal Virajları', 320, 2], ['climb', 'Kaygan Rampa', 420, 4], ['side', 'Kartal Rafı', 200, 3]], need: 'mudTires' }
];
const FOREST: RegionDef<ForestKind> = {
  ...FOREST_REGION, rules: soft(FOREST_REGION.rules), mapId: 'dort_diyar', title: 'Orman',
  places: [
    { id: 'kamp', name: 'Çam Kampı', x: 700, z: -900, r: 50, look: 'kamp' },
    { id: 'kereste', name: 'Kereste Kampı', x: -900, z: -1000, r: 42, look: 'kereste' },
    { id: 'koy', name: 'Dağ Köyü', x: 1200, z: 300, r: 50, look: 'koy' },
    { id: 'depo', name: 'Yakıt Deposu', x: 500, z: 1350, r: 40, look: 'depo' },
    { id: 'ocak', name: 'Taş Ocağı', x: -1300, z: 250, r: 44, look: 'ocak' },
    { id: 'kule', name: 'Telsiz Kulesi', x: -700, z: 1350, r: 34, look: 'kule' },
    { id: 'zirve', name: 'Kartal Yuvası', x: -780, z: -330, r: 32, look: 'yayla', peak: 90 },
    corner(HALF, -HALF, false), pass('gw', 'Kar Geçidi', -800, -HALF, false), pass('gs', 'Kızıl Geçit', HALF, 400, false)
  ],
  ways: FOREST_WAYS, stations: ['merkez', 'koy'], river: share(WEST, -HALF, HALF), part: { north: -HALF }, drop: (z) => (z < -900 ? 0.02 : 0.016),
  sites: ['Orman köprüsü, kamp tarafı', 'Orman köprüsü, kereste tarafı', 'Heyelan, ocak tarafı', 'Heyelan, kule tarafı'],
  projects: [
    { id: 'kopru', icon: '🌉', name: 'Orman Köprüsü', gain: 'Çam Kampı ile Kereste Kampı arasında kısa yol açılır: tomruk artık kolay taşınır', done: 'Orman köprüsü onarıldı! Kereste Kampı artık çok yakın.', needs: [
      { slot: 'b0', cargo: 'logs', count: 3, from: 'kereste', to: 'kopru-b' }, { slot: 'b1', cargo: 'sand', count: 2, from: '@kamp', to: 'kopru-a' }] },
    { id: 'heyelan', icon: '⛰️', name: 'Orman Heyelanı', gain: 'Taş Ocağı ile Telsiz Kulesi arasındaki yol açılır', done: 'Heyelan temizlendi! Güney Yolu açık.', needs: [
      { slot: 'b2', cargo: 'barrels', count: 3, from: 'depo', to: 'heyelan-b' }] },
    { id: 'depo', icon: '⛽', name: 'Yakıt Deposu', gain: 'Ormanın güneyinde yakıt ve bakım noktası olur', done: 'Depo doldu! Burada artık yakıt ve bakım var.', needs: [
      { slot: 'b3', cargo: 'barrels', count: 3, from: '@k_depo', to: 'depo' }] },
    { id: 'kule', icon: '📡', name: 'Telsiz Kulesi', gain: 'Bütün haritada işler yüzde 5 fazla kazandırır', done: 'Telsiz Kulesi çalışıyor! Bütün işler yüzde 5 fazla kazandırıyor.', needs: [
      { slot: 'b4', cargo: 'generator', count: 1, from: '@kamp', to: 'kule' }, { slot: 'b5', cargo: 'crates', count: 2, from: 'koy', to: 'kule' }] }
  ]
};

// --- glacier, north-west ---------------------------------------------------------------------------------------------------------

const GLACIER_WAYS: WayPlan<GlacierKind>[] = [
  { id: 'giris', a: 'merkez', b: 'kamp', name: 'Buzul Girişi', via: [1700, 1560, 1340, 1490, 1230, 1140], plan: [['flow', 'Buzul Girişi', 420, 1], ['drift', 'Kar Setleri', 320, 2], ['flow', 'Karlı Çamlar', 420, 1]] },
  { id: 'guney', a: 'gw', b: 'koy', name: 'Kar Köyü Yolu', via: [-960, 1610, -700, 1330, -1060, 1060], plan: [['flow', 'Geçit İnişi', 360, 1], ['hills', 'Kar Tepeleri', 380, 2], ['flow', 'Köy Virajları', 380, 1]] },
  { id: 'kopru', a: 'kamp', b: 'koy', name: 'Köprü Yolu', via: [700, 900, 420, 960, 40, 860, -360, 960, -720, 800], plan: [['flow', 'Köprü Yolu', 420, 1], ['flow', 'Karşı Yaka', 420, 1], ['pine', 'Sessiz Orman', 360, 2], ['plain', 'Köy Girişi', 260, 1]], cross: { after: 1, kind: 'bridge', half: 52, name: 'Buzlu Köprü', level: 1 } },
  { id: 'duvar', a: 'kamp', b: 'depo', name: 'Kepçe Yolu', via: [1220, 790, 980, 500, 1240, 280], plan: [['flow', 'Kamp Çıkışı', 320, 1], ['plough', 'Kar Duvarları', 480, 1], ['drift', 'Kızak Yolu', 260, 2]] },
  { id: 'dogu', a: 'depo', b: 'gn', name: 'Sis Geçidi Yolu', via: [1440, -60, 1640, -330], plan: [['flow', 'Geçit Yolu', 320, 1], ['sastrugi', 'Rüzgâr Dalgaları', 420, 2]] },
  { id: 'istasyon', a: 'depo', b: 'istasyon', name: 'Buzultaşı Yolu', via: [1030, -330, 1290, -610, 1070, -930], plan: [['flow', 'Depo Çıkışı', 380, 1], ['moraine', 'Buzultaşı', 300, 3], ['drift', 'İstasyon Yolu', 340, 2], ['flow', 'İstasyon Virajları', 260, 1]] },
  { id: 'buzul', a: 'istasyon', b: 'kule', name: 'Buzul Yolu', via: [680, -1380, 340, -1500, -60, -1390, -440, -1560], plan: [['firn', 'Buzul Sırtı', 360, 3], ['crevasse', 'Buzul Yarıkları', 340, 4], ['canyon', 'Buz Kanyonu', 340, 3], ['ridge', 'Rüzgârlı Sırt', 420, 3]], cross: { after: 2, kind: 'ford', half: 28, name: 'Buzul Deresi', level: 2 } },
  { id: 'inis', a: 'kule', b: 'balikci', name: 'Uzun İniş', via: [-1240, -1270, -1010, -960, -700, -800], plan: [['flow', 'Radar İnişi', 360, 1], ['down', 'Uzun İniş', 480, 2], ['pine', 'Karaçam Ormanı', 300, 2]] },
  { id: 'cig', a: 'balikci', b: 'koy', name: 'Çığ Yolu', via: [-640, -160, -810, 140, -590, 390, -850, 560], plan: [['flow', 'Köy Altı', 320, 1], ['side', 'Yan Yamaç', 280, 3], ['plain', 'Çığ Yamacı', 330, 1], ['flow', 'Kar Köyü Girişi', 320, 1]], slide: 2 },
  { id: 'gol', a: 'balikci', b: 'depo', name: 'Donmuş Göl Yolu', via: [-380, -390, -90, -210, 230, -270, 590, -90, 900, 60], plan: [['flow', 'Göl Yolu', 240, 1], ['lake', 'Donmuş Göl', 420, 2], ['flow', 'Göl Çıkışı', 180, 1], ['hills', 'Depo Tepeleri', 420, 2], ['flow', 'Depo Girişi', 280, 1]], cross: { after: 3, kind: 'ford', half: 28, name: 'Kısa Geçit', level: 2 } },
  { id: 'toz', a: 'istasyon', b: 'balikci', name: 'Toz Kar Geçidi', via: [830, -1010, 500, -930, 180, -820, -130, -910, -420, -700], plan: [['ruts', 'Derin İzler', 300, 3], ['ice', 'Cam Buz', 150, 2], ['hills', 'Dere İnişi', 330, 2], ['powder', 'Toz Kar Geçidi', 440, 4], ['hills', 'Köy Tepeleri', 320, 2]], cross: { after: 3, kind: 'ford', half: 28, name: 'Derin Dere', level: 3 }, need: 'snorkel' },
  { id: 'zirve', a: 'balikci', b: 'zirve', name: 'Zirve Yolu', via: [-930, -500, -1160, -430, -1120, -190, -1330, -230], plan: [['flow', 'Zirve Virajları', 320, 2], ['hills', 'Kaygan Rampa', 420, 4], ['side', 'Zirve Rafı', 200, 3]], need: 'mudTires' }
];
const GLACIER: RegionDef<GlacierKind> = {
  ...GLACIER_REGION, mapId: 'dort_diyar', title: 'Buzul',
  places: [
    { id: 'kamp', name: 'Kış Kampı', x: 950, z: 1000, r: 50, look: 'kamp' },
    { id: 'koy', name: 'Kar Köyü', x: -1000, z: 700, r: 50, look: 'koy' },
    { id: 'balikci', name: 'Balıkçı Köyü', x: -700, z: -450, r: 46, look: 'balikci' },
    { id: 'istasyon', name: 'Buzul İstasyonu', x: 1000, z: -1250, r: 44, look: 'istasyon' },
    { id: 'kule', name: 'Radar Tepesi', x: -900, z: -1400, r: 34, look: 'kule' },
    { id: 'depo', name: 'Kızak Deposu', x: 1200, z: 0, r: 42, look: 'depo' },
    { id: 'zirve', name: 'Buzul Zirvesi', x: -1400, z: -20, r: 32, look: 'istasyon', peak: 70 },
    corner(HALF, HALF, true), pass('gw', 'Kar Geçidi', -800, HALF, true), pass('gn', 'Sis Geçidi', HALF, -400, true)
  ],
  ways: GLACIER_WAYS, stations: ['merkez', 'kamp'], river: share(WEST, -HALF, -HALF), part: { south: HALF }, drop: (z) => (z < -1200 ? 0.03 : 0.018),
  sites: ['Buzlu köprü, kamp tarafı', 'Buzlu köprü, köy tarafı', 'Çığ, balıkçı tarafı', 'Çığ, köy tarafı'],
  projects: [
    { id: 'kopru', icon: '🌉', name: 'Buzlu Köprü', gain: 'Kış Kampı\'ndan Kar Köyü\'ne kısa yol açılır', done: 'Buzlu köprü onarıldı! Kar Köyü artık çok yakın.', needs: [
      { slot: 'b0', cargo: 'logs', count: 3, from: '@o_kereste', to: 'kopru-b' }, { slot: 'b1', cargo: 'sand', count: 2, from: '@kamp', to: 'kopru-a' }] },
    { id: 'heyelan', icon: '🏔️', name: 'Çığ', gain: 'Balıkçı Köyü ile Kar Köyü arasındaki yol açılır', done: 'Çığ temizlendi! Çığ Yolu açık.', needs: [
      { slot: 'b2', cargo: 'barrels', count: 3, from: 'depo', to: 'heyelan-a' }] },
    { id: 'depo', icon: '⛽', name: 'Kızak Deposu', gain: 'Buzulun ortasında yakıt ve bakım noktası olur', done: 'Kızak Deposu doldu! Burada artık yakıt ve bakım var.', needs: [
      { slot: 'b3', cargo: 'barrels', count: 3, from: '@kamp', to: 'depo' }] },
    { id: 'kule', icon: '📡', name: 'Radar Tepesi', gain: 'Bütün haritada işler yüzde 5 fazla kazandırır', done: 'Radar çalışıyor! Bütün işler yüzde 5 fazla kazandırıyor.', needs: [
      { slot: 'b4', cargo: 'generator', count: 1, from: 'kamp', to: 'kule' }, { slot: 'b5', cargo: 'crates', count: 2, from: 'istasyon', to: 'kule' }] }
  ]
};

// --- rainy valley, north-east ----------------------------------------------------------------------------------------------------

const VALLEY_WAYS: WayPlan<RiverKind>[] = [
  { id: 'giris', a: 'merkez', b: 'kamp', name: 'Vadi Girişi', via: [-1660, 1580, -1340, 1560, -1230, 1200], plan: [['flow', 'Vadi Girişi', 400, 1], ['fern', 'Eğrelti Ormanı', 360, 1], ['mud', 'Kızılağaç Çamuru', 240, 2], ['flow', 'Çay Kampı Yolu', 320, 1]] },
  { id: 'bati', a: 'gn', b: 'koy', name: 'Sis Geçidi Yolu', via: [-1640, -190, -1420, -260], plan: [['flow', 'Sis Virajları', 380, 1], ['whoops', 'Sis Dalgaları', 280, 1], ['plain', 'Köy Girişi', 140, 1]] },
  { id: 'cay', a: 'kamp', b: 'koy', name: 'Çay Yolu', via: [-1190, 710, -940, 440, -1240, 240], plan: [['flow', 'Vadi Virajları', 320, 1], ['terrace', 'Çay Basamakları', 330, 2], ['flow', 'Çay Bahçesi', 380, 1]] },
  { id: 'kok', a: 'koy', b: 'kule', name: 'Orman Yolu', via: [-1010, -310, -1270, -640, -960, -930, -1030, -1200], plan: [['roots', 'Kök Merdiveni', 280, 2], ['flow', 'Kestane Virajları', 420, 1], ['climb', 'Seyir Tırmanışı', 440, 2], ['flow', 'Seyir Yolu', 280, 1]] },
  { id: 'selale', a: 'kule', b: 'yayla', name: 'Şelale Yolu', via: [-420, -1240, -120, -1330, 180, -1270, 480, -1380], plan: [['flow', 'Şelale İnişi', 460, 1], ['whoops', 'Sel Dalgaları', 280, 1], ['meadow', 'Yayla Düzlüğü', 440, 1]], cross: { after: 1, kind: 'ford', half: 28, name: 'Şelale Geçidi', level: 2 } },
  { id: 'yarim', a: 'yayla', b: 'depo', name: 'Yarım Yol', via: [670, -900, 860, -610, 680, -260], plan: [['flow', 'Yayla Çıkışı', 130, 1], ['bog', 'Yayla Bataklığı', 180, 4], ['shelf', 'Çöken Yol', 300, 4], ['mud', 'Kara Çamur', 340, 3], ['flow', 'Değirmen Yolu', 280, 1]] },
  { id: 'sis', a: 'yayla', b: 'kereste', name: 'Yayla Yolu', via: [1250, -960, 1440, -600, 1190, -250, 1400, 150, 1140, 520], plan: [['meadow', 'Çimen Yolu', 380, 1], ['hills', 'Yayla Tepeleri', 380, 2], ['machine', 'Tomruk Sahası', 400, 3], ['flow', 'Tomruk Virajları', 460, 1]] },
  { id: 'kopru', a: 'kamp', b: 'kereste', name: 'Köprü Yolu', via: [-660, 900, -330, 980, 60, 930, 420, 1040, 660, 860], plan: [['flow', 'Köprü Yolu', 420, 1], ['flow', 'Karşı Yaka', 420, 1], ['whoops', 'Zıpzıp Yol', 260, 1], ['flow', 'Kereste Yolu', 260, 1]], cross: { after: 1, kind: 'bridge', half: 52, name: 'Vadi Köprüsü', level: 1 } },
  { id: 'guney', a: 'kereste', b: 'ge', name: 'Kum Geçidi Yolu', via: [1110, 1210, 850, 1440, 1010, 1710], plan: [['flow', 'Fındık Virajları', 380, 1], ['hills', 'Fındık Tepeleri', 340, 2], ['flow', 'Geçit Yolu', 340, 1]] },
  { id: 'degirmen', a: 'kamp', b: 'depo', name: 'Kil Yolu', via: [-700, 750, -520, 470, -160, 440, 190, 310], plan: [['mud', 'Balçık', 300, 3], ['rocks', 'Yosunlu Kayalar', 240, 3], ['clay', 'Kil Yokuşu', 340, 4], ['side', 'Yamaç Yolu', 280, 3]], cross: { after: 2, kind: 'ford', half: 28, name: 'Değirmen Geçidi', level: 3 }, need: 'snorkel' },
  { id: 'heyelan', a: 'depo', b: 'kereste', name: 'Doğu Yolu', via: [780, 250, 640, 480, 830, 680], plan: [['flow', 'Değirmen Çıkışı', 300, 1], ['plain', 'Heyelan Yamacı', 330, 1], ['flow', 'Fındıklık', 300, 1]], slide: 1 },
  { id: 'zirve', a: 'depo', b: 'zirve', name: 'Bulut Yolu', via: [420, -150, 210, -280, 380, -470, 520, -640], plan: [['flow', 'Bulut Virajları', 300, 2], ['climb', 'Kaygan Rampa', 420, 4], ['side', 'Bulut Rafı', 200, 3]], need: 'mudTires' }
];
const VALLEY: RegionDef<RiverKind> = {
  ...RIVER_REGION, rules: soft(RIVER_REGION.rules), mapId: 'dort_diyar', title: 'Yağmur Vadisi',
  places: [
    { id: 'kamp', name: 'Çay Kampı', x: -950, z: 1000, r: 50, look: 'kamp' },
    { id: 'koy', name: 'Çay Köyü', x: -1200, z: 0, r: 50, look: 'koy' },
    { id: 'kereste', name: 'Tomruk Kampı', x: 900, z: 900, r: 42, look: 'kereste' },
    { id: 'yayla', name: 'Yayla', x: 900, z: -1250, r: 50, look: 'yayla' },
    { id: 'kule', name: 'Şelale Seyri', x: -720, z: -1350, r: 34, look: 'kule' },
    { id: 'depo', name: 'Değirmen', x: 500, z: 80, r: 42, look: 'depo' },
    { id: 'zirve', name: 'Bulut Tepesi', x: 280, z: -760, r: 32, look: 'yayla', peak: 75 },
    corner(-HALF, HALF, true), pass('gn', 'Sis Geçidi', -HALF, -400, false), pass('ge', 'Kum Geçidi', 800, HALF, false)
  ],
  ways: VALLEY_WAYS, stations: ['merkez', 'kamp'], river: share(EAST, HALF, -HALF), part: { south: HALF }, drop: (z) => (z < -700 ? 0.026 : 0.017),
  sites: ['Vadi köprüsü, kamp tarafı', 'Vadi köprüsü, tomruk tarafı', 'Vadi heyelanı, değirmen tarafı', 'Vadi heyelanı, tomruk tarafı'],
  projects: [
    { id: 'kopru', icon: '🌉', name: 'Vadi Köprüsü', gain: 'Çay Kampı\'ndan Tomruk Kampı\'na kısa yol açılır', done: 'Vadi köprüsü onarıldı! Tomruk Kampı artık çok yakın.', needs: [
      { slot: 'b0', cargo: 'logs', count: 3, from: 'kereste', to: 'kopru-b' }, { slot: 'b1', cargo: 'sand', count: 2, from: '@k_ocak', to: 'kopru-a' }] },
    { id: 'heyelan', icon: '⛰️', name: 'Vadi Heyelanı', gain: 'Değirmen ile Tomruk Kampı arasındaki yol açılır', done: 'Heyelan temizlendi! Doğu Yolu açık.', needs: [
      { slot: 'b2', cargo: 'barrels', count: 3, from: '@k_depo', to: 'heyelan-b' }] },
    { id: 'depo', icon: '⛽', name: 'Değirmen', gain: 'Vadinin ortasında yakıt ve bakım noktası olur, değirmen un öğütür', done: 'Değirmen çalışıyor! Burada artık yakıt ve bakım var.', needs: [
      { slot: 'b3', cargo: 'barrels', count: 3, from: '@kamp', to: 'depo' }] },
    { id: 'kule', icon: '📡', name: 'Şelale Seyri', gain: 'Bütün haritada işler yüzde 5 fazla kazandırır', done: 'Şelale Seyri yayında! Bütün işler yüzde 5 fazla kazandırıyor.', needs: [
      { slot: 'b4', cargo: 'generator', count: 1, from: 'kamp', to: 'kule' }, { slot: 'b5', cargo: 'crates', count: 2, from: 'koy', to: 'kule' }] }
  ]
};
export const VALLEY_MARKS = { tea: ['Çay Basamakları', 'Çay Bahçesi'], logging: 'Tomruk Sahası', shelf: 'Çöken Yol', pasture: [1060, -1130] as [number, number] };

// --- canyon, south-east ----------------------------------------------------------------------------------------------------------

const CANYON_WAYS: WayPlan<CanyonKind>[] = [
  { id: 'giris', a: 'merkez', b: 'kamp', name: 'Kanyon Girişi', via: [-1580, -1660, -1520, -1310, -1200, -1230], plan: [['flow', 'Kanyon Girişi', 400, 1], ['switch', 'Yılan Yolu', 340, 2], ['washboard', 'Çamaşır Tahtası', 260, 1], ['flow', 'Kızıl Kamp Yolu', 300, 1]] },
  { id: 'kuzey', a: 'ge', b: 'ocak', name: 'Kum Geçidi Yolu', via: [640, -1620, 900, -1380], plan: [['flow', 'Geçit İnişi', 320, 1], ['hills', 'Deve Hörgüçleri', 320, 2], ['flow', 'Maden Girişi', 260, 1]] },
  { id: 'dere', a: 'kamp', b: 'istasyon', name: 'Kuru Dere Yolu', via: [-1260, -680, -1010, -360, -1300, -80], plan: [['flow', 'Kızıl Virajlar', 380, 1], ['wash', 'Kuru Dere', 380, 2], ['twist', 'Kırık Zemin', 190, 2], ['flow', 'Terk Edilmiş Hat', 320, 1]] },
  { id: 'bati', a: 'istasyon', b: 'gs', name: 'Eski Hat', via: [-1510, 430, -1700, 290], plan: [['washboard', 'Eski Hat', 320, 1], ['flow', 'Kızıl Geçit Yolu', 340, 1]] },
  { id: 'kopru', a: 'kamp', b: 'ocak', name: 'Köprü Yolu', via: [-720, -840, -430, -900, -80, -800, 260, -930, 600, -830], plan: [['flow', 'Köprü Yolu', 420, 1], ['washboard', 'Titreten Yol', 280, 1], ['flow', 'Maden Yolu', 480, 1]], cross: { after: 1, kind: 'bridge', half: 52, name: 'Kanyon Köprüsü', level: 1 } },
  { id: 'dar', a: 'ocak', b: 'vaha', name: 'Dar Boğaz Yolu', via: [1140, -760, 950, -450, 1160, -160, 890, 30], plan: [['flow', 'Maden Çıkışı', 320, 1], ['slot', 'Dar Boğaz', 340, 2], ['side', 'Uçurum Rafı', 300, 3], ['flow', 'Vaha Girişi', 320, 1]] },
  { id: 'tuz', a: 'vaha', b: 'depo', name: 'Tuz Yolu', via: [800, 560, 560, 820, 520, 1080], plan: [['flow', 'Palmiyeler', 260, 1], ['salt', 'Tuz Gölü', 420, 1], ['flow', 'Kuyu Yolu', 340, 1]] },
  { id: 'kum', a: 'istasyon', b: 'depo', name: 'Kum Denizi', via: [-1420, 580, -1130, 860, -800, 760, -520, 920, -180, 1090], plan: [['flow', 'Boru Hattı', 360, 1], ['hills', 'Kızıl Tepeler', 340, 2], ['dunes', 'Kum Tepeleri', 440, 2], ['deepsand', 'Derin Kum', 300, 3], ['flow', 'Kuyu Girişi', 240, 1]], cross: { after: 2, kind: 'ford', half: 30, name: 'Geniş Geçit', level: 2 } },
  { id: 'kervan', a: 'istasyon', b: 'vaha', name: 'Kervan Yolu', via: [-930, 130, -600, 280, -330, 250, 10, 130, 360, 300], plan: [['flow', 'Kervan Yolu', 420, 1], ['washboard', 'Kervan Titreği', 260, 1], ['plain', 'Kaya Düşen Geçit', 320, 1], ['flow', 'Vaha Yolu', 340, 1]], cross: { after: 1, kind: 'ford', half: 30, name: 'Kızıl Geçit', level: 2 }, slide: 2 },
  { id: 'sirt', a: 'ocak', b: 'kule', name: 'Sırt Yolu', via: [670, -1170, 420, -1290], plan: [['flow', 'Sırt Yolu', 320, 1], ['hills', 'Sırt Tepeleri', 320, 2], ['flow', 'Kartal Sırtı', 180, 1]] },
  { id: 'bogaz', a: 'kamp', b: 'kule', name: 'Kartal Geçidi', via: [-820, -1180, -560, -1290, -330, -1230, -80, -1390], plan: [['twist', 'Çapraz Çukurlar', 260, 3], ['gully', 'Sel Yarığı', 340, 3], ['steps', 'Dev Basamaklar', 220, 4], ['choke', 'Devrik Kayalar', 200, 4]], cross: { after: 2, kind: 'ford', half: 28, name: 'Derin Geçit', level: 3 }, need: 'snorkel' },
  { id: 'zirve', a: 'vaha', b: 'zirve', name: 'Güneş Yolu', via: [970, 330, 1240, 200, 1440, 330, 1590, 60, 1420, -100], plan: [['flow', 'Güneş Virajları', 340, 2], ['dome', 'Kaygan Rampa', 420, 4], ['flow', 'Güneş Sırtı', 220, 2]], need: 'mudTires' }
];
const CANYON: RegionDef<CanyonKind> = {
  ...CANYON_REGION, mapId: 'dort_diyar', title: 'Kanyon',
  places: [
    { id: 'kamp', name: 'Kızıl Kamp', x: -1000, z: -950, r: 50, look: 'kamp' },
    { id: 'istasyon', name: 'Eski İstasyon', x: -1250, z: 250, r: 44, look: 'istasyon' },
    { id: 'vaha', name: 'Vaha', x: 700, z: 250, r: 50, look: 'vaha' },
    { id: 'ocak', name: 'Kızıl Maden', x: 900, z: -1000, r: 44, look: 'ocak' },
    { id: 'kule', name: 'Kartal Kulesi', x: 150, z: -1350, r: 34, look: 'kule' },
    { id: 'depo', name: 'Petrol Kuyusu', x: 300, z: 1250, r: 42, look: 'depo' },
    { id: 'zirve', name: 'Güneş Tepesi', x: 1450, z: -380, r: 32, look: 'istasyon', peak: 75 },
    corner(-HALF, -HALF, true), pass('ge', 'Kum Geçidi', 800, -HALF, true), pass('gs', 'Kızıl Geçit', -HALF, 400, true)
  ],
  ways: CANYON_WAYS, stations: ['merkez', 'vaha'], river: share(EAST, HALF, HALF), part: { north: -HALF }, drop: (z) => (z < -900 ? 0.017 : 0.013),
  sites: ['Kanyon köprüsü, kamp tarafı', 'Kanyon köprüsü, maden tarafı', 'Kaya düşen geçit, istasyon tarafı', 'Kaya düşen geçit, vaha tarafı'],
  projects: [
    { id: 'kopru', icon: '🌉', name: 'Kanyon Köprüsü', gain: 'Kızıl Kamp\'tan Kızıl Maden\'e kısa yol açılır: çelik artık kolay taşınır', done: 'Kanyon köprüsü onarıldı! Kızıl Maden artık çok yakın.', needs: [
      { slot: 'b0', cargo: 'logs', count: 3, from: '@v_kereste', to: 'kopru-b' }, { slot: 'b1', cargo: 'sand', count: 2, from: '@kamp', to: 'kopru-a' }] },
    { id: 'heyelan', icon: '🪨', name: 'Kaya Düşen Geçit', gain: 'Eski İstasyon ile Vaha arasındaki kısa yol açılır', done: 'Kayalar temizlendi! Kervan Yolu açık.', needs: [
      { slot: 'b2', cargo: 'barrels', count: 3, from: 'depo', to: 'heyelan-b' }] },
    { id: 'depo', icon: '⛽', name: 'Petrol Kuyusu', gain: 'Kanyonun güneyinde yakıt ve bakım noktası olur', done: 'Kuyu çalışıyor! Burada artık yakıt ve bakım var.', needs: [
      { slot: 'b3', cargo: 'generator', count: 2, from: '@kamp', to: 'depo' }] },
    { id: 'kule', icon: '📡', name: 'Kartal Kulesi', gain: 'Bütün haritada işler yüzde 5 fazla kazandırır', done: 'Kartal Kulesi çalışıyor! Bütün işler yüzde 5 fazla kazandırıyor.', needs: [
      { slot: 'b4', cargo: 'generator', count: 1, from: 'kamp', to: 'kule' }, { slot: 'b5', cargo: 'crates', count: 2, from: 'vaha', to: 'kule' }] }
  ]
};
export const CANYON_BUTTES: Array<[number, number, number, number]> = [
  [-60, -420, 120, 120], [420, -420, 130, 130], [-760, -330, 110, 110], [-650, 1350, 200, 150], [-1300, 1350, 240, 160], [1050, 1050, 200, 150], [1500, 850, 230, 165], [900, 1650, 240, 160], [-150, 640, 130, 120], [1600, -1050, 200, 160], [-250, 1700, 200, 150], [1650, 1600, 240, 175]
];

/** The four parts; `at` = middle of each on the map, `key` begins the names of its places */
export const PARTS = {
  o: { key: 'o_', at: [-HALF, HALF] as [number, number], def: FOREST },
  b: { key: 'b_', at: [-HALF, -HALF] as [number, number], def: GLACIER },
  v: { key: 'v_', at: [HALF, -HALF] as [number, number], def: VALLEY },
  k: { key: 'k_', at: [HALF, HALF] as [number, number], def: CANYON }
};
/** Places that belong to more than one part keep one name. The town is where everybody starts. */
const SHARED: Record<string, string> = { merkez: 'kamp', gw: 'gw', gn: 'gn', ge: 'ge', gs: 'gs' };
export const wholeName = (key: string, id: string): string => (id[0] === '@' ? id.slice(1) : SHARED[id] ?? key + id);
export const GRAND_SPAWNS: Array<[string, string]> = [['kamp', 'Dörtyol'], ...Object.values(PARTS).flatMap(({ key, def }) => (def.places as Place[]).filter((p) => !p.ghost && p.id !== 'merkez').map((p): [string, string] => [wholeName(key, p.id), p.name]))];
export type { Project };
