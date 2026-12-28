import type { CourseSpec } from './trailCourse';
import { buildValley, type Knot, type Valley } from './riverValley';

export type Kind = 'plain' | 'ford' | 'fern' | 'roots' | 'mud' | 'rocks' | 'bed' | 'clay' | 'flow' | 'bridge' | 'whoops' | 'shelf' | 'climb' | 'bog' | 'meadow' | 'hills' | 'machine' | 'slide' | 'side' | 'terrace';

/** Half width of the way per kind of stretch: mostly one truck wide */
export const widthOf: Record<Kind, number> = {
  plain: 2.1, ford: 2.2, fern: 1.65, roots: 1.7, mud: 1.6, rocks: 1.9, bed: 2.6, clay: 1.7, flow: 1.85, bridge: 1.75, whoops: 1.6, shelf: 2.0, climb: 1.75, bog: 2.8, meadow: 2.2, hills: 1.6, machine: 1.75, slide: 1.8, side: 1.5, terrace: 1.9
};
/** Waves along the way: height (m) and length (m) */
export const waveOf: Partial<Record<Kind, [number, number]>> = {
  plain: [0.6, 70], fern: [1.3, 66], mud: [0.7, 66], whoops: [0.7, 84], flow: [1.5, 82], climb: [0.9, 90], meadow: [1.1, 76], hills: [3.0, 62], machine: [0.7, 80], side: [0.9, 74], clay: [0.5, 60], bog: [0.3, 90]
};

/** The loop, x and z in metres. North is upstream, towards the waterfall. */
const LOOP = [
  0, 0, -240, -110, -520, -30, -820, -160, -960, -450, -720, -680, -380, -620, -60, -560, 180, -760, 60, -1060, -240, -1010, -480, -1180, -430, -1460,
  -700, -1600, -960, -1450, -1180, -1700, -980, -1980, -660, -1900, -330, -2040, -160, -1780, 150, -1700, 380, -1950, 200, -2250, -130, -2330, -330, -2600, -150, -2900, -380, -3150,
  -60, -3230, 240, -3120, 480, -3340, 800, -3200, 760, -2880, 1080, -2720, 1380, -2900, 1650, -2700, 1560, -2380, 1860, -2180, 1700, -1880, 1960, -1600,
  1720, -1340, 1400, -1480, 1120, -1260, 1300, -960, 1620, -820, 1560, -480, 1230, -400, 980, -640, 700, -480, 820, -160, 560, 60, 330, -130, 215, 90, 75, 66
];

/** Order of the stretches with their share of the way. */
export const PLAN: CourseSpec<Kind>['plan'] = [
  ['plain', 'Kamp Çıkışı', 300, 1, 'Isınma turu. 4H yeter.'],
  ['ford', 'Çakıl Geçidi', 230, 1, 'Yavaş gir, aynı hızla çık.'],
  ['fern', 'Eğrelti Ormanı', 560, 1, 'Dar ve kıvrımlı. Virajın ardını düşün.'],
  ['roots', 'Kök Merdiveni', 400, 2, 'Köklere dik gir, gazı sabit tut.'],
  ['ford', 'Çapraz Geçit', 240, 2, 'Suyu çapraz geç, karşıdaki çıkışa bak.'],
  ['mud', 'Kızılağaç Çamuru', 500, 2, 'Gazı kesme, düz çizgide kal.'],
  ['rocks', 'Yosunlu Kayalar', 300, 3, '4L, ağır ağır. Lastiği taşın üstüne koy.'],
  ['bed', 'Dere Yatağı', 520, 2, 'Yol suyun içi! Açık renkli sığ yerleri takip et.'],
  ['clay', 'Kil Yokuşu', 480, 3, 'Kaygan kil. 4L, düşük lastik havası, durma.'],
  ['flow', 'Vadi Virajları', 600, 1, 'Akıcı ve hızlı. Virajdan önce frenle.'],
  ['bridge', 'Kütük Köprüler', 420, 2, 'Lastikleri kütüklerin ortasına getir, sonra yürü.'],
  ['ford', 'Çatal Geçit', 260, 2, 'Önce bir kol, sonra ada, sonra öbür kol.'],
  ['whoops', 'Sel Dalgaları', 460, 1, 'Dalgaların ritmini yakala.'],
  ['shelf', 'Yarım Yol', 420, 3, 'Yolun yarısı çöktü. Yamaç tarafına yaslan.'],
  ['bed', 'Şelale Yatağı', 760, 3, 'Suyun içinden şelaleye kadar. Derin yerlerden kaç.'],
  ['climb', 'Yayla Tırmanışı', 1050, 2, 'Uzun tırmanış. Ritmini bul, manzaraya bak.'],
  ['flow', 'Sis Virajları', 520, 1, 'Nefes al, yayla göründü.'],
  ['bog', 'Yayla Bataklığı', 460, 4, 'En zor yer. Vinç ve arkadaş lazım olabilir.'],
  ['meadow', 'Yayla Düzlüğü', 640, 1, 'Çimende hız zamanı. İneklere selam ver!'],
  ['hills', 'Yayla Tepeleri', 460, 2, 'Dik iniş çıkışlar. Tepede gazı kes.'],
  ['machine', 'Tomruk Sahası', 580, 3, 'Makine izleri derin. İzlerin sırtında kal.'],
  ['slide', 'Heyelan', 460, 3, 'Yer kaymış, çatlak dolu. 4L, yavaş.'],
  ['side', 'Yamaç Yolu', 400, 3, 'Araç yana yatar. Yavaş git, direksiyonu yokuş yukarı tut.'],
  ['bridge', 'Dere Köprüsü', 340, 2, 'İki kütük, iki lastik izi. Düz git.'],
  ['terrace', 'Çay Basamakları', 620, 2, 'Basamak basamak iniş. Taş duvara dik yaklaş.'],
  ['flow', 'Çay Bahçesi', 480, 1, 'Çayların arasından akıp git.'],
  ['ford', 'Son Geçit', 230, 1, 'Su sıçrat, arkadaşını ıslat!'],
  ['flow', 'Son Sürat', 400, 1, 'Finişe bas!']
];

/** The river from the pool under the waterfall down to the edge of the map */
const KNOTS: Knot[] = [
  { at: [-418, -3176] }, { bed: [14, 0.93, 0.12] }, { at: [-262, -2300] }, { at: [-235, -2150] }, { at: [-115, -1970] }, { cross: [11, 0.5, 1], isle: true }, { at: [-190, -1610] }, { at: [-330, -1590] },
  { bed: [7, 0.76, 0.10] }, { at: [-425, -965] }, { at: [-300, -850] }, { at: [-190, -720] }, { cross: [4, 0.5, 1, 0.5] }, { at: [-250, -425] }, { at: [-400, -330] }, { at: [-480, -190] }, { cross: [1, 0.5, -1] },
  { at: [-470, 150] }, { at: [-290, 400] }, { at: [-420, 760] }, { at: [-120, 1180] }, { at: [-420, 1700] }, { at: [-60, 2300] }, { at: [-520, 3000] }, { at: [-100, 3800] }, { at: [-500, 4700] }, { at: [-200, 5600] }, { at: [-300, 6650] }
];

let made: Valley | null = null;
/** Built on first use, so other maps do not pay for it */
export const valley = (): Valley => made ?? (made = buildValley(SPEC, KNOTS));
export const forgetValley = (): void => { made = null; };

export const SPEC: CourseSpec<Kind> = {
  loop: LOOP, plan: PLAN, land: (x, z) => valley().land(x, z), widthOf, waveOf,
  gentle: { climb: 0.115, hills: 0.08, side: 0.09, mud: 0.06, clay: 0.085, machine: 0.07, slide: 0.08, fern: 0.10, roots: 0.09, terrace: 0.10, bog: 0.02, bed: 0.02, ford: 0.06, shelf: 0.07, bridge: 0.07, whoops: 0.08, rocks: 0.08, meadow: 0.10, flow: 0.13 },
  upTo: { ford: 0.13, bed: 0.12, bridge: 0.12, terrace: 0.13, mud: 0.07, clay: 0.092, machine: 0.075, climb: 0.15, hills: 0.28, side: 0.12, flow: 0.18, rocks: 0.10, whoops: 0.14, fern: 0.15, roots: 0.12, slide: 0.12, bog: 0.03 },
  still: [], upright: ['bridge', 'bed', 'ford', 'bog', 'terrace', 'roots']
};
