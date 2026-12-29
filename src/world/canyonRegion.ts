import { CanyonTrail, waveOf, widthOf, type CanyonPlan, type Kind } from './canyonTrail';
import { valueNoise } from './nearGround';
import { regional } from './regional';
import { buildNet, type Place, type Project, type RegionDef, type WayPlan } from './regionNet';
import { smooth } from './trailCourse';
import type { MapId } from './worldTypes';

/** The canyon region: an oasis, a mine, an old station and an oil well around the camp, with a river in the west. */

const PLACES: Place[] = [
  { id: 'kamp', name: 'Kamp', x: 0, z: 0, r: 46, look: 'kamp' },
  { id: 'vaha', name: 'Vaha', x: 1250, z: 350, r: 40, look: 'vaha' },
  { id: 'ocak', name: 'Kızıl Maden', x: 1050, z: -1050, r: 34, look: 'ocak' },
  { id: 'kule', name: 'Kartal Kulesi', x: -400, z: -1500, r: 28, look: 'kule' },
  { id: 'istasyon', name: 'Eski İstasyon', x: -1350, z: -150, r: 34, look: 'istasyon' },
  { id: 'depo', name: 'Petrol Kuyusu', x: -200, z: 1250, r: 32, look: 'depo' },
  { id: 'zirve', name: 'Güneş Tepesi', x: 800, z: -390, r: 27, look: 'istasyon', peak: 95 }
];
const WAYS: WayPlan<Kind>[] = [
  { id: 'tuz', a: 'kamp', b: 'depo', name: 'Tuz Yolu', via: [150, 280, 60, 590, 110, 900], plan: [['flow', 'Kızıl Virajlar', 420, 1], ['salt', 'Tuz Gölü', 440, 1], ['flow', 'Kuyu Yolu', 400, 1]] },
  { id: 'kum', a: 'depo', b: 'vaha', name: 'Kum Denizi', via: [180, 1330, 480, 1080, 800, 1130, 1010, 850, 1240, 700], plan: [['wash', 'Kumlu Dere', 330, 2], ['dunes', 'Kum Tepeleri', 520, 2], ['jumps', 'Kum Rampaları', 280, 1], ['deepsand', 'Derin Kum', 330, 3], ['flow', 'Palmiyeler', 260, 1]] },
  { id: 'kervan', a: 'kamp', b: 'vaha', name: 'Kervan Yolu', via: [240, 40, 470, -80, 720, 80, 990, 180], plan: [['flow', 'Kervan Yolu', 400, 1], ['plain', 'Kaya Düşen Geçit', 320, 1], ['washboard', 'Çamaşır Tahtası', 280, 1], ['flow', 'Vaha Girişi', 300, 1]], slide: 1 },
  { id: 'dar', a: 'vaha', b: 'ocak', name: 'Dar Boğaz Yolu', via: [1490, 90, 1320, -210, 1500, -500, 1260, -760], plan: [['flow', 'Vaha Çıkışı', 380, 1], ['slot', 'Dar Boğaz', 360, 2], ['side', 'Uçurum Rafı', 330, 3], ['flow', 'Maden Yolu', 380, 1]] },
  { id: 'kaya', a: 'kamp', b: 'ocak', name: 'Kaya Yolu', via: [220, -260, 150, -530, 420, -690, 700, -640, 860, -880], plan: [['gully', 'Sel Yarığı', 380, 3], ['steps', 'Kaya Basamakları', 240, 4], ['choke', 'Devrik Kayalar', 230, 4], ['dome', 'Çıplak Kaya', 380, 3], ['gully', 'Maden Yarığı', 260, 3]] },
  { id: 'sirt', a: 'ocak', b: 'kule', name: 'Sırt Yolu', via: [980, -1370, 700, -1500, 460, -1310, 180, -1560, -110, -1430], plan: [['flow', 'Maden Çıkışı', 380, 1], ['switch', 'Yılan Yolu', 360, 2], ['hills', 'Deve Hörgüçleri', 420, 2], ['flow', 'Kartal Sırtı', 420, 1]] },
  { id: 'bogaz', a: 'kamp', b: 'kule', name: 'Kartal Geçidi', via: [-90, -320, -290, -590, -70, -880, -330, -1160], plan: [['twist', 'Çapraz Çukurlar', 320, 3], ['slot', 'Yarık', 350, 3], ['steps', 'Dev Basamaklar', 240, 4], ['side', 'Kartal Rafı', 330, 3], ['switch', 'Kule Dönüşleri', 330, 2]] },
  { id: 'dere', a: 'kule', b: 'istasyon', name: 'Kuru Dere Yolu', via: [-640, -1290, -1070, -1260, -1360, -970, -1170, -640, -1420, -400], plan: [['flow', 'Kule İnişi', 330, 1], ['wash', 'Kuru Dere', 420, 2], ['twist', 'Kırık Zemin', 200, 2], ['flow', 'Terk Edilmiş Hat', 420, 1]], cross: { after: 1, kind: 'ford', half: 30, name: 'Kızıl Geçit', level: 3 }, need: 'snorkel' },
  { id: 'kopru', a: 'kamp', b: 'istasyon', name: 'Köprü Yolu', via: [-220, -70, -440, 30, -860, 10, -1100, -110], plan: [['flow', 'Köprü Yolu', 420, 1], ['washboard', 'Titreten Yol', 280, 1], ['flow', 'İstasyon Yolu', 240, 1]], cross: { after: 1, kind: 'bridge', half: 52, name: 'Yıkık Köprü', level: 1 } },
  { id: 'guney', a: 'istasyon', b: 'depo', name: 'Güney Yolu', via: [-1430, 200, -1160, 470, -1200, 820, -900, 1010, -500, 1100], plan: [['washboard', 'Eski Hat', 340, 1], ['wash', 'Yumuşak Kum', 380, 2], ['hills', 'Kızıl Tepeler', 320, 2], ['flow', 'Boru Hattı', 380, 1]], cross: { after: 3, kind: 'ford', half: 32, name: 'Geniş Geçit', level: 2 } },
  { id: 'zirve', a: 'vaha', b: 'zirve', name: 'Güneş Yolu', via: [1150, 90, 1010, -80, 1090, -290, 920, -300], plan: [['flow', 'Güneş Virajları', 360, 2], ['dome', 'Kaygan Rampa', 420, 4], ['flow', 'Güneş Sırtı', 220, 2]], need: 'mudTires' }
];
const RIVER: Array<[number, number]> = [[-1050, -3300], [-900, -2700], [-1020, -2100], [-830, -1650], [-860, -1270], [-760, -850], [-600, -420], [-650, 20], [-590, 400], [-740, 760], [-720, 1080], [-760, 1500], [-650, 2000], [-880, 2600], [-800, 3300]];

const PROJECTS: Project[] = [
  { id: 'kopru', icon: '🌉', name: 'Yıkık Köprü', gain: 'Kamptan Eski İstasyon\'a kısa ve kolay yol açılır', done: 'Köprü onarıldı! Eski İstasyon artık çok yakın.', needs: [
    { slot: 'b0', cargo: 'logs', count: 4, from: 'vaha', to: 'kopru-a' }, { slot: 'b1', cargo: 'sand', count: 2, from: 'depo', to: 'kopru-b' }] },
  { id: 'heyelan', icon: '🪨', name: 'Kaya Düşen Geçit', gain: 'Kamp ile Vaha arasındaki kısa yol açılır', done: 'Kayalar temizlendi! Kervan Yolu açık.', needs: [
    { slot: 'b2', cargo: 'barrels', count: 3, from: 'ocak', to: 'heyelan-b' }] },
  { id: 'depo', icon: '⛽', name: 'Petrol Kuyusu', gain: 'Güneyde yakıt ve bakım noktası olur', done: 'Kuyu çalışıyor! Burada artık yakıt ve bakım var.', needs: [
    { slot: 'b3', cargo: 'barrels', count: 4, from: 'istasyon', to: 'depo' }] },
  { id: 'kule', icon: '📡', name: 'Kartal Kulesi', gain: 'Bölgedeki bütün işler yüzde 25 fazla kazandırır', done: 'Kule çalışıyor! Bütün işler artık yüzde 25 fazla kazandırıyor.', needs: [
    { slot: 'b4', cargo: 'generator', count: 1, from: 'kamp', to: 'kule' }, { slot: 'b5', cargo: 'crates', count: 2, from: 'ocak', to: 'kule' }] }
];

export const CANYON_REGION: RegionDef<Kind> = {
  mapId: 'kanyon_bolgesi', title: 'Kızıl Kanyon Bölgesi', places: PLACES, ways: WAYS, projects: PROJECTS, stations: ['kamp', 'vaha'], river: RIVER, low: 402, heap: 'sand',
  style: { walls: [0xc79a6e, 0xd8b58a, 0xb98258, 0xe0c8a0], roofs: [0x7a4a30, 0x8a5a3a, 0x6e4430], stone: [2.0, 0.98, 0.6], clay: true, own: { pools: true, poles: true } },
  sites: ['Köprü, kamp tarafı', 'Köprü, istasyon tarafı', 'Kayalar, kamp tarafı', 'Kayalar, vaha tarafı'],
  drop: (z) => (z < -1400 ? 0.03 : 0.013),
  hills: 38,
  relief: (x, z, d, floor) => {
    const g = (cx: number, cz: number, r: number): number => Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (2 * r * r));
    return floor + 2.6 + 34 * smooth(60, 1500, d) + 10 * smooth(40, 220, d) + 74 * g(150, -1650, 520) * smooth(60, 600, d) + 40 * g(1150, -1150, 480) + smooth(60, 420, d) * ((valueNoise(x * 0.0024 + 7.7, z * 0.0024) - 0.5) * 34 + (valueNoise(x * 0.0071, z * 0.0071 + 3.1) - 0.5) * 12);
  },
  rules: {
    widthOf, waveOf,
    gentle: { flow: 0.21, plain: 0.15, washboard: 0.12, twist: 0.10, gully: 0.13, switch: 0.20, side: 0.16, slot: 0.12, steps: 0.12, dunes: 0.07, deepsand: 0.05, wash: 0.06, salt: 0.02, hills: 0.15, choke: 0.09 },
    upTo: { switch: 0.21, dome: 0.26, plain: 0.18, washboard: 0.14, hills: 0.26, dunes: 0.14, wash: 0.09, deepsand: 0.07, slot: 0.15, steps: 0.13, side: 0.18, flow: 0.24, choke: 0.10, gully: 0.12, twist: 0.10, salt: 0.03 },
    still: ['ford', 'bridge'], upright: ['slot', 'steps', 'choke', 'gully', 'salt', 'jumps', 'twist', 'wash', 'switch']
  },
  flat: (k) => (k === 'ford' ? 30 : 0)
};

export class CanyonRegion extends regional(CanyonTrail) {
  override readonly mapId: MapId = 'kanyon_bolgesi';
  override readonly title: string = 'Kızıl Kanyon Bölgesi';

  constructor(net = buildNet(CANYON_REGION), more: Partial<Pick<CanyonPlan, 'buttes' | 'join'>> = {}) {
    super({
      course: net.laid, flat: (p, k) => net.flatAt(p, k), low: net.river.pts.filter((_, i) => i % 6 === 0).map((p): [number, number, number] => [p.x, p.z, p.level]),
      buttes: [[-300, 480, 130, 125], [560, 480, 170, 140], [730, -1120, 100, 110], [-330, -850, 70, 95], [-1750, -650, 200, 160], [-1780, 560, 230, 150], [1850, -250, 220, 170], [1750, 900, 240, 150], [520, 1650, 230, 155], [-1250, 1500, 260, 165], [1650, -1450, 220, 170], [500, -2050, 260, 180], [-400, -2150, 220, 165], [-1650, -1650, 260, 175]],
      ...more
    }, net);
  }
}
