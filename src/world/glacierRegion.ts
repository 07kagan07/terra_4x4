import { GlacierTrail, waveOf, widthOf, type Kind } from './glacierTrail';
import { valueNoise } from './nearGround';
import { regional } from './regional';
import { buildNet, type Place, type Project, type RegionDef, type WayPlan } from './regionNet';
import { smooth } from './trailCourse';
import type { MapId } from './worldTypes';

/** The glacier region: a snow village, fishermen at a frozen lake, a research station on the ice and a radar hill. */

const PLACES: Place[] = [
  { id: 'kamp', name: 'Kış Kampı', x: 0, z: 0, r: 46, look: 'kamp' },
  { id: 'balikci', name: 'Balıkçı Köyü', x: -1200, z: 500, r: 36, look: 'balikci' },
  { id: 'koy', name: 'Kar Köyü', x: 1250, z: 400, r: 38, look: 'koy' },
  { id: 'istasyon', name: 'Buzul İstasyonu', x: 950, z: -1250, r: 34, look: 'istasyon' },
  { id: 'kule', name: 'Radar Tepesi', x: -350, z: -1500, r: 28, look: 'kule' },
  { id: 'depo', name: 'Kızak Deposu', x: 150, z: 1280, r: 32, look: 'depo' },
  { id: 'zirve', name: 'Buzul Zirvesi', x: 850, z: -500, r: 27, look: 'istasyon', peak: 85 }
];
const WAYS: WayPlan<Kind>[] = [
  { id: 'kopru', a: 'kamp', b: 'depo', name: 'Köprü Yolu', via: [140, 230, 40, 460, 60, 860, 200, 1040], plan: [['flow', 'Köprü Yolu', 430, 1], ['flow', 'Karşı Yaka', 200, 1], ['plain', 'Depo Yolu', 180, 1]], cross: { after: 1, kind: 'bridge', half: 52, name: 'Yıkık Köprü', level: 1 } },
  { id: 'cig', a: 'depo', b: 'koy', name: 'Dere Geçidi', via: [420, 1400, 690, 1240, 980, 1130, 1220, 900, 1130, 660], plan: [['ruts', 'Donmuş İzler', 360, 2], ['flow', 'Aşağı Vadi', 300, 1], ['thaw', 'Erimiş Vadi', 300, 3], ['hills', 'Köy Tepeleri', 380, 2]], cross: { after: 2, kind: 'ford', half: 30, name: 'Buzul Deresi', level: 2 } },
  { id: 'koyyolu', a: 'kamp', b: 'koy', name: 'Köy Yolu', via: [260, -60, 500, 110, 780, 20, 1010, 210], plan: [['flow', 'Karlı Çamlar', 420, 1], ['drift', 'Kar Setleri', 340, 2], ['flow', 'Köy Virajları', 480, 1]] },
  { id: 'duvar', a: 'koy', b: 'istasyon', name: 'Kepçe Yolu', via: [1490, 130, 1320, -190, 1520, -520, 1260, -780, 1330, -1080], plan: [['flow', 'Köy Çıkışı', 380, 1], ['plough', 'Kar Duvarları', 640, 1], ['moraine', 'Buzultaşı', 300, 3], ['drift', 'İstasyon Yolu', 280, 2]] },
  { id: 'buzul', a: 'kamp', b: 'istasyon', name: 'Buzul Yolu', via: [200, -320, 420, -520, 440, -800, 640, -980, 830, -1090], plan: [['pine', 'Sessiz Orman', 340, 2], ['ice', 'Cam Buz', 220, 2], ['canyon', 'Buz Kanyonu', 340, 3], ['crevasse', 'Buzul Yarıkları', 340, 4], ['firn', 'Buzul Sırtı', 320, 3]] },
  { id: 'sirt', a: 'istasyon', b: 'kule', name: 'Rüzgâr Yolu', via: [800, -1520, 520, -1430, 250, -1640, -50, -1530], plan: [['flow', 'İstasyon Çıkışı', 330, 1], ['sastrugi', 'Rüzgâr Dalgaları', 440, 2], ['hills', 'Kar Tepeleri', 360, 2], ['flow', 'Radar Yolu', 300, 1]] },
  { id: 'toz', a: 'kamp', b: 'kule', name: 'Toz Kar Geçidi', via: [-80, -310, 90, -620, -190, -860, -60, -1170], plan: [['ruts', 'Derin İzler', 370, 3], ['powder', 'Toz Kar Geçidi', 460, 4], ['ridge', 'Rüzgârlı Sırt', 420, 3], ['pine', 'Radar Ormanı', 240, 2]] },
  { id: 'inis', a: 'kule', b: 'balikci', name: 'Uzun İniş', via: [-690, -1420, -1110, -1210, -1330, -850, -1080, -520, -1440, -190, -1390, 190], plan: [['flow', 'Radar İnişi', 420, 1], ['down', 'Uzun İniş', 640, 2], ['pine', 'Karaçam Ormanı', 420, 2], ['flow', 'Balıkçı Yolu', 420, 1]], cross: { after: 1, kind: 'ford', half: 28, name: 'Buzlu Geçit', level: 3 }, need: 'snorkel' },
  { id: 'gol', a: 'kamp', b: 'balikci', name: 'Donmuş Göl Yolu', via: [-230, 90, -500, -70, -760, 60, -1010, 260], plan: [['flow', 'Göl Yolu', 380, 1], ['flow', 'Göl Girişi', 170, 1], ['lake', 'Donmuş Göl', 430, 2], ['plain', 'Köy İskelesi', 130, 1]], cross: { after: 1, kind: 'ford', half: 28, name: 'Kısa Geçit', level: 2 } },
  { id: 'guney', a: 'balikci', b: 'depo', name: 'Çığ Yolu', via: [-1290, 830, -1000, 1090, -690, 980, -400, 1210, -130, 1130], plan: [['flow', 'Köy Altı', 260, 1], ['slush', 'Sulu Kar', 200, 4], ['side', 'Yan Yamaç', 300, 3], ['plain', 'Çığ Yamacı', 330, 1], ['flow', 'Kızak Yolu', 420, 1]], slide: 3 },
  { id: 'zirve', a: 'koy', b: 'zirve', name: 'Zirve Yolu', via: [1190, 130, 1030, -70, 1120, -290, 910, -330], plan: [['flow', 'Zirve Virajları', 360, 2], ['hills', 'Kaygan Rampa', 420, 4], ['side', 'Zirve Rafı', 220, 3]], need: 'mudTires' }
];
const RIVER: Array<[number, number]> = [[-1300, -3300], [-1150, -2500], [-960, -1900], [-880, -1350], [-650, -950], [-720, -550], [-560, -200], [-530, 150], [-420, 480], [-120, 640], [230, 700], [560, 860], [790, 1080], [820, 1400], [960, 2100], [850, 2700], [950, 3300]];

const PROJECTS: Project[] = [
  { id: 'kopru', icon: '🌉', name: 'Yıkık Köprü', gain: 'Kamptan Kızak Deposu\'na kısa ve kolay yol açılır', done: 'Köprü onarıldı! Kızak Deposu artık çok yakın.', needs: [
    { slot: 'b0', cargo: 'logs', count: 4, from: 'koy', to: 'kopru-a' }, { slot: 'b1', cargo: 'sand', count: 2, from: 'depo', to: 'kopru-b' }] },
  { id: 'heyelan', icon: '🏔️', name: 'Çığ', gain: 'Balıkçı Köyü ile Kızak Deposu arasındaki yol açılır', done: 'Çığ temizlendi! Güney yolu açık.', needs: [
    { slot: 'b2', cargo: 'barrels', count: 3, from: 'kamp', to: 'heyelan-b' }] },
  { id: 'depo', icon: '⛽', name: 'Boş Kızak Deposu', gain: 'Güneyde yakıt ve bakım noktası olur', done: 'Depo doldu! Burada artık yakıt ve bakım var.', needs: [
    { slot: 'b3', cargo: 'barrels', count: 4, from: 'koy', to: 'depo' }] },
  { id: 'kule', icon: '📡', name: 'Radar Tepesi', gain: 'Bölgedeki bütün işler yüzde 25 fazla kazandırır', done: 'Radar çalışıyor! Bütün işler artık yüzde 25 fazla kazandırıyor.', needs: [
    { slot: 'b4', cargo: 'generator', count: 1, from: 'kamp', to: 'kule' }, { slot: 'b5', cargo: 'crates', count: 2, from: 'istasyon', to: 'kule' }] }
];

export const GLACIER_REGION: RegionDef<Kind> = {
  mapId: 'buzul_bolgesi', title: 'Buzul Bölgesi', places: PLACES, ways: WAYS, projects: PROJECTS, stations: ['kamp', 'koy'], river: RIVER, low: 1040, heap: 'snow',
  style: { walls: [0x8a3b2c, 0x6a4a34, 0xc9b99a, 0x3f5d70], roofs: [0x4a3a34, 0x3c4650, 0x5a3a30], stone: [1.2, 1.28, 1.4], snow: true, own: { pools: true, poles: true } },
  sites: ['Köprü, kamp tarafı', 'Köprü, depo tarafı', 'Çığ, köy tarafı', 'Çığ, depo tarafı'],
  drop: (z) => (z < -1200 ? 0.036 : 0.015),
  hills: 26,
  relief: (x, z, d, floor) => {
    const g = (cx: number, cz: number, r: number): number => Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (2 * r * r));
    return floor + 2.4 + 52 * smooth(60, 1500, d) + 14 * smooth(45, 260, d) + 92 * g(150, -1700, 560) * smooth(60, 700, d) + 46 * g(1100, -1350, 460) + smooth(50, 400, d) * ((valueNoise(x * 0.0023 + 7.7, z * 0.0023) - 0.5) * 44 + (valueNoise(x * 0.0066, z * 0.0066 + 3.1) - 0.5) * 15);
  },
  rules: {
    widthOf, waveOf,
    gentle: { plain: 0.09, flow: 0.13, ruts: 0.09, drift: 0.07, pine: 0.11, plough: 0.09, ridge: 0.10, sastrugi: 0.05, powder: 0.045, moraine: 0.09, crevasse: 0.06, canyon: 0.05, firn: 0.06, avalanche: 0.10, down: 0.10, thaw: 0.05, side: 0.10, hills: 0.11 },
    upTo: { plain: 0.10, flow: 0.14, ruts: 0.10, drift: 0.08, pine: 0.12, plough: 0.12, ridge: 0.16, sastrugi: 0.07, powder: 0.05, moraine: 0.12, crevasse: 0.07, canyon: 0.05, firn: 0.12, avalanche: 0.10, down: 0.11, thaw: 0.06, side: 0.12, hills: 0.15 },
    still: ['lake', 'ford', 'slush', 'ice', 'bridge'], upright: ['jumps', 'canyon', 'crevasse', 'powder', 'drift', 'bob']
  },
  flat: (k) => (k === 'slush' ? 50 : k === 'ford' ? 28 : 0)
};

export class GlacierRegion extends regional(GlacierTrail) {
  override readonly mapId: MapId = 'buzul_bolgesi';
  override readonly title: string = 'Buzul Bölgesi';

  constructor(net = buildNet(GLACIER_REGION)) { super({ course: net.laid, land: net.land, z0: -3000, flat: (p, k) => net.flatAt(p, k) }, net); }
}
