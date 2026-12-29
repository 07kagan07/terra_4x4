import { valueNoise } from './nearGround';
import { regional } from './regional';
import { buildNet, type Place, type Project, type RegionDef, type WayPlan } from './regionNet';
import { RiverTrail } from './riverTrail';
import { waveOf, widthOf, type Kind } from './riverPlan';
import { smooth } from './trailCourse';
import type { MapId } from './worldTypes';

/** The region in the rainy valley: tea village, loggers, a highland pasture and a lookout above the waterfall. */

const PLACES: Place[] = [
  { id: 'kamp', name: 'Kamp', x: 0, z: 0, r: 46, look: 'kamp' },
  { id: 'koy', name: 'Çay Köyü', x: -1250, z: 250, r: 38, look: 'koy' },
  { id: 'kereste', name: 'Tomruk Kampı', x: 1250, z: -300, r: 32, look: 'kereste' },
  { id: 'yayla', name: 'Yayla', x: 800, z: -1500, r: 42, look: 'yayla' },
  { id: 'kule', name: 'Şelale Seyri', x: -550, z: -1450, r: 28, look: 'kule' },
  { id: 'depo', name: 'Değirmen Deposu', x: 300, z: 1280, r: 32, look: 'depo' },
  { id: 'zirve', name: 'Bulut Tepesi', x: -850, z: -560, r: 27, look: 'yayla', peak: 95 }
];
const WAYS: WayPlan<Kind>[] = [
  { id: 'cay', a: 'kamp', b: 'koy', name: 'Çay Yolu', via: [-240, 90, -480, -60, -760, 60, -1000, -40], plan: [['flow', 'Vadi Virajları', 400, 1], ['terrace', 'Çay Basamakları', 330, 2], ['flow', 'Çay Bahçesi', 420, 1], ['plain', 'Köy Girişi', 160, 1]] },
  { id: 'kok', a: 'koy', b: 'kule', name: 'Orman Yolu', via: [-1450, -40, -1260, -330, -1420, -660, -1130, -900, -1040, -1240, -800, -1420], plan: [['fern', 'Eğrelti Ormanı', 460, 1], ['roots', 'Kök Merdiveni', 300, 2], ['flow', 'Sis Virajları', 420, 1], ['climb', 'Seyir Tırmanışı', 460, 2], ['flow', 'Seyir Yolu', 260, 1]] },
  { id: 'kil', a: 'kamp', b: 'kule', name: 'Kil Yolu', via: [-130, -290, -400, -480, -270, -790, -520, -1000, -500, -1210], plan: [['mud', 'Kızılağaç Çamuru', 360, 3], ['rocks', 'Yosunlu Kayalar', 250, 3], ['clay', 'Kil Yokuşu', 380, 4], ['side', 'Yamaç Yolu', 330, 3], ['mud', 'Seyir Çamuru', 260, 3]] },
  { id: 'selale', a: 'kule', b: 'yayla', name: 'Şelale Yolu', via: [-330, -1370, -120, -1290, 160, -1440, 470, -1420], plan: [['flow', 'Şelale İnişi', 460, 1], ['whoops', 'Sel Dalgaları', 280, 1], ['meadow', 'Yayla Düzlüğü', 480, 1]], cross: { after: 1, kind: 'ford', half: 28, name: 'Şelale Geçidi', level: 2 } },
  { id: 'sis', a: 'yayla', b: 'kereste', name: 'Yayla Yolu', via: [1110, -1420, 1350, -1190, 1230, -900, 1450, -620], plan: [['meadow', 'Çimen Yolu', 360, 1], ['hills', 'Yayla Tepeleri', 340, 2], ['machine', 'Tomruk Sahası', 400, 3], ['flow', 'Tomruk Virajları', 300, 1]] },
  { id: 'yarim', a: 'kamp', b: 'yayla', name: 'Yarım Yol', via: [130, -260, 90, -540, 330, -770, 570, -860, 700, -1170], plan: [['mud', 'Kara Çamur', 360, 3], ['roots', 'Eski Kökler', 220, 3], ['shelf', 'Çöken Yol', 290, 4], ['bog', 'Yayla Bataklığı', 200, 4], ['climb', 'Yayla Tırmanışı', 400, 3]], cross: { after: 2, kind: 'ford', half: 26, name: 'Eski Geçit', level: 3 }, need: 'snorkel' },
  { id: 'kopru', a: 'kamp', b: 'kereste', name: 'Köprü Yolu', via: [220, 50, 420, -50, 760, 60, 1020, -160], plan: [['flow', 'Köprü Yolu', 300, 1], ['flow', 'Karşı Yaka', 360, 1], ['whoops', 'Zıpzıp Yol', 260, 1], ['flow', 'Kamp Yolu', 260, 1]], cross: { after: 1, kind: 'bridge', half: 52, name: 'Yıkık Köprü', level: 1 } },
  { id: 'degirmen', a: 'kamp', b: 'depo', name: 'Değirmen Yolu', via: [-100, 260, -20, 480, -30, 790, 170, 1010], plan: [['fern', 'Dere Ormanı', 420, 1], ['flow', 'Değirmen Yolu', 300, 1], ['mud', 'Değirmen Çamuru', 260, 2]], cross: { after: 1, kind: 'ford', half: 30, name: 'Değirmen Geçidi', level: 2 } },
  { id: 'dogu', a: 'kereste', b: 'depo', name: 'Doğu Yolu', via: [1420, 30, 1190, 330, 1270, 680, 960, 880, 790, 1190, 550, 1180], plan: [['flow', 'Fındık Virajları', 420, 1], ['whoops', 'Dalgalı Koru', 330, 1], ['hills', 'Fındık Tepeleri', 380, 2], ['flow', 'Aşağı Vadi', 460, 1]] },
  { id: 'guney', a: 'koy', b: 'depo', name: 'Güney Yolu', via: [-1330, 610, -1040, 830, -1070, 1130, -730, 1290, -400, 1220, -40, 1330], plan: [['flow', 'Çaylık Çıkışı', 420, 1], ['fern', 'Kestane Ormanı', 340, 1], ['plain', 'Heyelan Yamacı', 330, 1], ['flow', 'Aşağı Geçit', 300, 1], ['flow', 'Depo Yolu', 320, 1]], cross: { after: 4, kind: 'ford', half: 30, name: 'Geniş Geçit', level: 2 }, slide: 2 },
  { id: 'zirve', a: 'kule', b: 'zirve', name: 'Bulut Yolu', via: [-660, -1240, -810, -1040, -690, -840, -880, -720], plan: [['flow', 'Bulut Virajları', 300, 2], ['climb', 'Kaygan Rampa', 420, 4], ['side', 'Bulut Rafı', 200, 3]], need: 'mudTires' }
];
const RIVER: Array<[number, number]> = [[-150, -1680], [-90, -1500], [40, -1290], [180, -1060], [270, -800], [330, -520], [410, -240], [400, 60], [330, 330], [120, 570], [-120, 640], [-380, 720], [-420, 980], [-330, 1260], [-420, 1600], [-380, 2300], [-520, 2800], [-400, 3400]];

const PROJECTS: Project[] = [
  { id: 'kopru', icon: '🌉', name: 'Yıkık Köprü', gain: 'Kamptan Tomruk Kampı\'na kısa ve kolay yol açılır', done: 'Köprü onarıldı! Tomruk Kampı artık çok yakın.', needs: [
    { slot: 'b0', cargo: 'logs', count: 4, from: 'kereste', to: 'kopru-b' }, { slot: 'b1', cargo: 'sand', count: 2, from: 'depo', to: 'kopru-a' }] },
  { id: 'heyelan', icon: '⛰️', name: 'Heyelan', gain: 'Çay Köyü ile Değirmen Deposu arasındaki yol açılır', done: 'Heyelan temizlendi! Güney Yolu açık.', needs: [
    { slot: 'b2', cargo: 'barrels', count: 3, from: 'kamp', to: 'heyelan-b' }] },
  { id: 'depo', icon: '⛽', name: 'Değirmen Deposu', gain: 'Güneyde yakıt ve bakım noktası olur', done: 'Depo doldu! Burada artık yakıt ve bakım var.', needs: [
    { slot: 'b3', cargo: 'barrels', count: 4, from: 'koy', to: 'depo' }] },
  { id: 'kule', icon: '📡', name: 'Şelale Seyri', gain: 'Bölgedeki bütün işler yüzde 25 fazla kazandırır', done: 'Kule çalışıyor! Bütün işler artık yüzde 25 fazla kazandırıyor.', needs: [
    { slot: 'b4', cargo: 'generator', count: 1, from: 'kamp', to: 'kule' }, { slot: 'b5', cargo: 'crates', count: 2, from: 'yayla', to: 'kule' }] }
];

export const RIVER_REGION: RegionDef<Kind> = {
  mapId: 'nehir_bolgesi', title: 'Yağmur Vadisi Bölgesi', places: PLACES, ways: WAYS, projects: PROJECTS, stations: ['kamp', 'koy'], river: RIVER, low: 400, fall: true, heap: 'earth',
  style: { walls: [0x7a5638, 0xe4ddca, 0x5f4631, 0x8d6a48], roofs: [0x7c3a2c, 0x6a4438, 0x8c4a34], stone: [1, 1.04, 0.98], own: { river: true, pools: true, poles: true } },
  sites: ['Köprü, kamp tarafı', 'Köprü, tomruk tarafı', 'Heyelan, köy tarafı', 'Heyelan, depo tarafı'],
  drop: (z) => (z < -700 ? 0.032 : z < 700 ? 0.017 : 0.012),
  hills: 32,
  relief: (x, z, d, floor) => {
    const g = (cx: number, cz: number, r: number): number => Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (2 * r * r));
    return floor + 2.2 + 110 * smooth(50, 1750, d) + 22 * smooth(50, 260, d) + 52 * g(900, -1600, 460) * smooth(60, 600, d) + 30 * g(-650, -1600, 380) * smooth(60, 500, d)
      + smooth(45, 420, d) * ((valueNoise(x * 0.0019 + 7.7, z * 0.0019) - 0.5) * 58 + (valueNoise(x * 0.0061, z * 0.0061 + 3.1) - 0.5) * 15) + smooth(35, 160, d) * (valueNoise(x * 0.015 + 1.9, z * 0.015) - 0.5) * 9;
  },
  rules: {
    widthOf, waveOf,
    gentle: { plain: 0.12, climb: 0.18, hills: 0.15, side: 0.12, mud: 0.05, clay: 0.085, machine: 0.04, fern: 0.15, roots: 0.10, terrace: 0.12, bog: 0.02, shelf: 0.07, whoops: 0.08, rocks: 0.08, meadow: 0.15, flow: 0.20 },
    upTo: { plain: 0.14, terrace: 0.13, mud: 0.05, clay: 0.092, machine: 0.055, climb: 0.19, hills: 0.24, side: 0.14, flow: 0.22, rocks: 0.10, whoops: 0.17, fern: 0.17, roots: 0.12, bog: 0.03, shelf: 0.09, meadow: 0.17 },
    still: ['ford', 'bridge', 'bog'], upright: ['terrace', 'roots']
  },
  flat: (k) => (k === 'bog' ? 46 : k === 'meadow' ? 26 : k === 'ford' ? 26 : k === 'side' ? 20 : 0)
};

export class RiverRegion extends regional(RiverTrail) {
  override readonly mapId: MapId = 'nehir_bolgesi';
  override readonly title: string = 'Yağmur Vadisi Bölgesi';

  constructor(net = buildNet(RIVER_REGION), M = { tea: ['Çay Basamakları', 'Çay Bahçesi'], logging: 'Tomruk Sahası', shelf: 'Çöken Yol', pasture: [1050, -1500] as [number, number] }) {
    const no = (name: string): number => net.sections.findIndex((q) => q.name === name);
    super({
      course: net.laid, valley: () => ({ river: net.river, land: net.land, pool: net.pool! }), z0: -3000, flat: (p, k) => net.flatAt(p, k),
      marks: { tea: [no(M.tea[0]), no(M.tea[1])], logging: no(M.logging), shelf: no(M.shelf), scar: null }, pasture: M.pasture
    }, net);
  }
}
