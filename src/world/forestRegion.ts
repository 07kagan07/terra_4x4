import type * as THREE from 'three';
import { valueNoise } from './nearGround';
import { ForestTrail, waveOf, widthOf, type Kind } from './forestTrail';
import { regional } from './regional';
import { buildNet, type Place, type Project, type RegionDef, type WayPlan } from './regionNet';
import { FOREST_STYLE } from './regionProps';
import { bell, smooth, type TrailFix, type TrailSection } from './trailCourse';
import type { MapId } from './worldTypes';

/** The forest region: places, the roads between them, the river and the land they lie in. */

const PLACES: Place[] = [
  { id: 'kamp', name: 'Kamp', x: 0, z: 0, r: 46, look: 'kamp' },
  { id: 'kereste', name: 'Kereste Kampı', x: -1200, z: -200, r: 30, look: 'kereste' },
  { id: 'depo', name: 'Yakıt Deposu', x: -300, z: 1150, r: 30, look: 'depo' },
  { id: 'koy', name: 'Dağ Köyü', x: 1300, z: 200, r: 38, look: 'koy' },
  { id: 'ocak', name: 'Taş Ocağı', x: 1150, z: -950, r: 34, look: 'ocak' },
  { id: 'kule', name: 'Telsiz Kulesi', x: -500, z: -1500, r: 28, look: 'kule' },
  { id: 'zirve', name: 'Kartal Yuvası', x: -600, z: -770, r: 27, look: 'yayla', peak: 105 }
];
/** Every goal can be reached at least two ways: a long easy one, or a short hard one */
const WAYS: WayPlan<Kind>[] = [
  { id: 'dere', a: 'kamp', b: 'depo', name: 'Dere Yolu', via: [-120, 330, 60, 600, -190, 850], plan: [['flow', 'Dere Yolu', 520, 1], ['mud', 'Söğütlü Çamur', 380, 2], ['flow', 'Depo Virajları', 460, 1]] },
  { id: 'gecit', a: 'depo', b: 'koy', name: 'Geniş Geçit Yolu', via: [0, 1010, 320, 890, 610, 960, 800, 700, 1140, 560], plan: [['flow', 'Aşağı Vadi', 500, 1], ['flow', 'Çayır Yolu', 460, 1], ['whoops', 'Zıpzıp Koru', 300, 1], ['hills', 'Bağ Tepeleri', 380, 2], ['flow', 'Köy Altı', 360, 1]], cross: { after: 1, kind: 'ford', half: 34, name: 'Geniş Geçit', level: 2 } },
  { id: 'yamac', a: 'koy', b: 'ocak', name: 'Yamaç Yolu', via: [1500, -80, 1340, -400, 1470, -700], plan: [['flow', 'Köy Çıkışı', 380, 1], ['side', 'Yamaç Geçidi', 360, 3], ['flow', 'Meşelik', 320, 1], ['rocks', 'Ocak Kayaları', 170, 3], ['plain', 'Ocak Girişi', 160, 1]] },
  { id: 'karlik', a: 'ocak', b: 'kule', name: 'Karlık Yolu', via: [1060, -1290, 830, -1440, 590, -1500, 300, -1430, 40, -1640, -240, -1470], plan: [['climb', 'Kuzey Tırmanışı', 330, 3], ['flow', 'Çamlık Sırtı', 330, 1], ['snow', 'Kar Sınırı', 420, 2], ['deepsnow', 'Karlık', 460, 4], ['snow', 'Kule Yolu', 220, 2]], cross: { after: 2, kind: 'ford', half: 28, name: 'Buzlu Geçit', level: 2 } },
  { id: 'orman', a: 'kule', b: 'kereste', name: 'Orman Yolu', via: [-850, -1470, -1150, -1200, -960, -860, -1300, -590], plan: [['snow', 'Kule İnişi', 330, 2], ['icedown', 'Karlı İniş', 420, 3], ['flow', 'Çam Virajları', 480, 1], ['twist', 'Çapraz Çukurlar', 190, 2], ['flow', 'Kesim Yolu', 360, 1]] },
  { id: 'tomruk', a: 'kereste', b: 'kamp', name: 'Tomruk Yolu', via: [-900, 10, -600, -170, -300, 60], plan: [['plain', 'Tomruk Yolu', 420, 1], ['mud', 'Tomruk Çamuru', 300, 2], ['flow', 'Kamp Koruluğu', 480, 1]] },
  { id: 'kopru', a: 'kamp', b: 'koy', name: 'Köprü Yolu', via: [180, 62, 330, 30, 600, 120, 900, -50, 1100, 120], plan: [['flow', 'Köprü Yolu', 240, 1], ['flow', 'Karşı Yaka', 440, 1], ['whoops', 'Köy Dalgaları', 220, 1], ['flow', 'Köy Yolu', 300, 1]], cross: { after: 1, kind: 'bridge', half: 52, name: 'Yıkık Köprü', level: 1 } },
  { id: 'keci', a: 'kamp', b: 'kule', name: 'Keçi Yolu', via: [-60, -330, -290, -600, -130, -900, -390, -1180], plan: [['ruts', 'Derin İzler', 420, 3], ['climb', 'Keçi Tırmanışı', 560, 4], ['rocks', 'Kaya Bahçesi', 200, 3], ['snow', 'Zirve Yolu', 380, 3]] },
  { id: 'heyelan', a: 'kereste', b: 'depo', name: 'Güney Yolu', via: [-1260, 200, -950, 480, -1010, 800, -650, 940], plan: [['flow', 'Güney Yolu', 420, 1], ['hills', 'Deve Sırtı', 340, 2], ['plain', 'Heyelan Yamacı', 320, 1], ['flow', 'Depo Yolu', 520, 1]], slide: 2 },
  { id: 'eski', a: 'kamp', b: 'ocak', name: 'Eski Geçit', via: [170, -260, 130, -520, 400, -640, 630, -560, 780, -830], plan: [['ruts', 'Eski Tomruk İzi', 380, 3], ['swamp', 'Bataklık', 170, 4], ['mud', 'Bataklık Çıkışı', 170, 3], ['rocks', 'Kaya Eşiği', 170, 4], ['climb', 'Ocak Rampası', 260, 3], ['mud', 'Ocak Çamuru', 260, 3]], cross: { after: 3, kind: 'ford', half: 26, name: 'Eski Geçit', level: 3 }, need: 'snorkel' },
  { id: 'zirve', a: 'kamp', b: 'zirve', name: 'Kartal Yolu', via: [-190, -150, -370, -300, -400, -480, -590, -560], plan: [['flow', 'Kartal Virajları', 360, 2], ['climb', 'Kaygan Rampa', 420, 4], ['side', 'Kartal Rafı', 220, 3]], need: 'mudTires' }
];


/** The river, points in the direction it flows */
const RIVER: Array<[number, number]> = [[1150, -3300], [1050, -2700], [880, -2150], [640, -1780], [575, -1450], [500, -1050], [385, -700], [350, -350], [335, 30], [400, 420], [325, 880], [340, 1300], [250, 1800], [330, 2500], [200, 3300]];
const SNOW = 726;

/** What the friends rebuild together, load by load */
const PROJECTS: Project[] = [
  { id: 'kopru', icon: '🌉', name: 'Yıkık Köprü', gain: 'Kamptan Dağ Köyü\'ne kısa ve kolay yol açılır', done: 'Köprü onarıldı! Dağ Köyü artık çok yakın.', needs: [
    { slot: 'b0', cargo: 'logs', count: 4, from: 'kereste', to: 'kopru-a' }, { slot: 'b1', cargo: 'sand', count: 2, from: 'ocak', to: 'kopru-b' }] },
  { id: 'heyelan', icon: '⛰️', name: 'Heyelan', gain: 'Kereste Kampı ile Yakıt Deposu arasındaki yol açılır', done: 'Heyelan temizlendi! Güney Yolu açık.', needs: [
    { slot: 'b2', cargo: 'barrels', count: 3, from: 'kamp', to: 'heyelan-b' }] },
  { id: 'depo', icon: '⛽', name: 'Boş Yakıt Deposu', gain: 'Güneyde yakıt ve bakım noktası olur', done: 'Depo doldu! Burada artık yakıt ve bakım var.', needs: [
    { slot: 'b3', cargo: 'barrels', count: 4, from: 'koy', to: 'depo' }] },
  { id: 'kule', icon: '📡', name: 'Telsiz Kulesi', gain: 'Bölgedeki bütün işler yüzde 25 fazla kazandırır', done: 'Kule çalışıyor! Bütün işler artık yüzde 25 fazla kazandırıyor.', needs: [
    { slot: 'b4', cargo: 'generator', count: 1, from: 'kamp', to: 'kule' }, { slot: 'b5', cargo: 'crates', count: 2, from: 'kereste', to: 'kule' }] }
];

export const FOREST_REGION: RegionDef<Kind> = {
  mapId: 'orman_bolgesi', title: 'Orman Bölgesi', places: PLACES, ways: WAYS, projects: PROJECTS, stations: ['kamp', 'koy'], river: RIVER, low: 556, heap: 'earth', style: FOREST_STYLE,
  sites: ['Köprü, kamp tarafı', 'Köprü, köy tarafı', 'Heyelan, kuzey', 'Heyelan, depo tarafı'],
  drop: (z) => (z < -1500 ? 0.045 : z < -800 ? 0.034 : 0.016),
  hills: 34,
  relief: (x, z, d, floor) => {
    const g = (cx: number, cz: number, r: number): number => Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (2 * r * r)), hill = smooth(40, 380, d);
    let h = floor + 2.4 + 70 * smooth(60, 1500, d) + 12 * smooth(50, 240, d);
    h += 118 * g(-600, -1720, 470) * smooth(60, 700, d) + 40 * g(1500, -1250, 420) + 26 * g(-1500, 500, 420);
    return h + hill * ((valueNoise(x * 0.0021 + 7.7, z * 0.0021) - 0.5) * 60 + (valueNoise(x * 0.0061, z * 0.0061 + 3.1) - 0.5) * 20) + smooth(30, 150, d) * (valueNoise(x * 0.0135 + 1.9, z * 0.0135) - 0.5) * 9;
  },
  rules: {
    widthOf, waveOf, snowLine: SNOW,
    gentle: { plain: 0.13, flow: 0.21, whoops: 0.15, climb: 0.21, hills: 0.16, side: 0.15, icedown: 0.17, deepsnow: 0.09, snow: 0.12, mud: 0.07, ruts: 0.10, twist: 0.12, rocks: 0.13, swamp: 0.01 },
    upTo: { mud: 0.08, ruts: 0.10, climb: 0.165, snow: 0.12, icedown: 0.13, deepsnow: 0.08, twist: 0.08, hills: 0.26, side: 0.18, flow: 0.23, rocks: 0.14, whoops: 0.20, plain: 0.15 },
    still: ['swamp', 'ford', 'bridge'], upright: ['logs', 'jumps', 'twist']
  },
  flat: (k) => (k === 'swamp' ? 50 : k === 'ford' ? 26 : k === 'side' ? 20 : 0)
};

/** A region of the forest with a camp in the middle and roads in every direction, instead of one way round */
export class ForestRegion extends regional(ForestTrail) {
  override readonly mapId: MapId = 'orman_bolgesi';
  override readonly title: string = 'Orman Bölgesi';

  constructor(net = buildNet(FOREST_REGION)) {
    super({ course: net.laid, land: net.land, snowLine: SNOW, z0: -3000, flat: (p, k) => net.flatAt(p, k) }, net);
  }

  protected override layWater(): void {
    for (const q of this.sections) if (q.kind === 'swamp') {
      const len = q.to - q.from;
      for (const [f, lat, r, depth] of [[0.22, 1.2, 11, 0.5], [0.52, -2, 13, 0.66], [0.8, 1, 11, 0.55]]) {
        const p = this.pointAt(q.from + len * f, lat);
        this.pools.push({ x: p.x, z: p.z, r, level: p.y - 0.10, depth, tx: Math.sin(p.heading + f * 5), tz: Math.cos(p.heading + f * 5), long: 1.4 });
      }
    }
  }

  protected override layTrees(): void {
    super.layTrees();
    // Places and repair sites stay free
    const free = (x: number, z: number): boolean => this.net!.free(x, z), keep = this.edgeTrees.filter((t) => free(t[0], t[1]));
    this.edgeTrees.splice(0, this.edgeTrees.length, ...keep);
    this.winchAnchors.splice(0, this.winchAnchors.length, ...this.winchAnchors.filter((a) => free(a.position.x, a.position.z)));
  }

  protected override edge(q: TrailSection<Kind>, f: TrailFix, x: number, z: number): number {
    if (q.kind === 'ford' || q.kind === 'swamp' || q.kind === 'bridge') return 0;
    const on = this.rim(f.s) * smooth(0, 12, f.s - q.from) * (1 - smooth(q.to - q.from - 12, q.to - q.from, f.s - q.from));
    if (on <= 0) return 0;
    const side = f.lat > 0 ? 31.7 : 0, out = f.d - f.hw - 0.75, size = 0.15 + 0.18 * smooth(0.22, 0.72, valueNoise(f.s * 0.06 + side, 9.4 + side)) + 0.07 * (valueNoise(x * 0.8, z * 0.8) - 0.5);
    return on * (-0.13 * (1 - smooth(f.hw - 0.45, f.hw + 0.25, f.d)) + size * bell(out, out < 0 ? 0.55 : 1.0));
  }

  /** Plants come from the ground itself; the start and finish of the course do not belong here. */
  scenery(): { geos: THREE.BufferGeometry[]; mats: THREE.Material[]; textures: THREE.Texture[] } { return { geos: [], mats: [], textures: [] }; }
}
