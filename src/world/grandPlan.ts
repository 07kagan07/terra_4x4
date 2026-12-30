import type { CargoId } from '../game/cargo';
import { projectDone, type Built, type Need, type Project } from './regionNet';

/**
 * What the large map lives from. Every place says what it needs for its next stage and what it gains; sawmill, quarry,
 * mine and oil well give their goods only once they work themselves. No load is carried without one of these reasons.
 */

type Load = [cargo: CargoId, count: number, from: string];
type Stage = [name: string, gain: string, ...loads: Load[]];
/** Last stage of a place; what it brings depends on whether goods are fetched there */
const TOP = '*';
/** Order and length must stay: the counters c0, c1 … of saved games follow from them. New stages go to the end. */
const GROWTH: Array<[place: string, title: string, icon: string, ...stages: Stage[]]> = [
  ['kamp', 'Dörtyol', '🏘️',
    ['Pazar yeri', 'Kasaba büyür, bütün işler yüzde 3 fazla kazandırır', ['logs', 2, 'o_kereste'], ['crates', 2, 'v_koy']],
    ['Tamirhane sokağı', 'Kasaba büyür, bütün işler yüzde 3 fazla kazandırır', ['beams', 1, 'k_ocak'], ['barrels', 2, 'k_depo']],
    ['Sağlık merkezi', 'Kasaba büyür, bütün işler yüzde 3 fazla kazandırır', ['generator', 1, 'b_istasyon'], ['stone', 1, 'o_ocak']],
    ['Yeni mahalle', 'Kasaba büyür, bütün işler yüzde 3 fazla kazandırır', ['cabin', 2, 'o_kereste'], ['hay', 2, 'v_yayla']],
    ['Dörtyol Anıtı', 'Dört diyar birleşir, bütün işler yüzde 3 fazla kazandırır', ['stone', 1, 'o_ocak'], ['beams', 1, 'k_ocak'], ['logs', 2, 'v_kereste'], ['crates', 2, 'b_balikci']]],
  ['o_kereste', 'Kereste Kampı', '🪚',
    ['Hızar atölyesi', 'Hazır kabin üretimi başlar', ['generator', 1, 'kamp'], ['barrels', 1, 'kamp']],
    ['İşçi evleri', 'Burada yakıt ve bakım olur', ['crates', 2, 'o_koy']],
    ['Büyük depo', TOP, ['pipes', 1, 'kamp'], ['sand', 1, 'o_ocak']]],
  ['o_koy', 'Dağ Köyü', '🏡',
    ['Yeni evler', 'Köy büyür', ['logs', 2, 'o_kereste'], ['sand', 1, 'o_ocak']],
    ['Köy pazarı', 'Burada yakıt ve bakım olur', ['crates', 2, 'kamp'], ['medic', 1, 'kamp']],
    ['Köy okulu', TOP, ['cabin', 1, 'o_kereste'], ['hay', 1, 'v_yayla']]],
  ['o_ocak', 'Taş Ocağı', '⛏️',
    ['Kırıcı makine', 'Taş blok üretimi başlar', ['barrels', 2, 'kamp'], ['generator', 1, 'kamp']],
    ['Şantiye', 'Burada yakıt ve bakım olur', ['crates', 2, 'o_koy']],
    ['Taş fabrikası', TOP, ['digger', 1, 'kamp'], ['beams', 1, 'k_ocak']]],
  ['o_depo', 'Yakıt Deposu', '🛢️',
    ['Garaj', 'Depo büyür', ['logs', 2, 'o_kereste']],
    ['Yedek tank', 'Depo büyür', ['tank', 1, 'kamp']],
    ['Lojistik merkezi', TOP, ['beams', 1, 'k_ocak'], ['crates', 1, 'o_koy']]],
  ['b_koy', 'Kar Köyü', '🏔️',
    ['Kış erzağı', 'Köy kışı atlatır ve büyür', ['crates', 2, 'kamp'], ['logs', 1, 'o_kereste']],
    ['Sağlık ocağı', 'Burada yakıt ve bakım olur', ['medic', 1, 'kamp'], ['generator', 1, 'kamp']],
    ['Kayak evi', TOP, ['cabin', 1, 'o_kereste'], ['stone', 1, 'o_ocak']]],
  ['b_balikci', 'Balıkçı Köyü', '🐟',
    ['Tekne atölyesi', 'Köy büyür', ['logs', 2, 'o_kereste']],
    ['Buzhane', 'Burada yakıt ve bakım olur', ['generator', 1, 'kamp'], ['barrels', 1, 'b_depo']],
    ['Balık hali', TOP, ['beams', 1, 'k_ocak'], ['crates', 1, 'b_koy']]],
  ['b_istasyon', 'Buzul İstasyonu', '🔬',
    ['Isıtma', 'İstasyon yeniden çalışır', ['barrels', 2, 'b_depo']],
    ['Laboratuvar', 'Burada yakıt ve bakım olur', ['crates', 2, 'b_koy'], ['generator', 1, 'kamp']],
    ['Buzul müzesi', TOP, ['cabin', 1, 'o_kereste']]],
  ['b_depo', 'Kızak Deposu', '🛷',
    ['Kızak atölyesi', 'Depo büyür', ['logs', 2, 'o_kereste']],
    ['Kar aracı garajı', 'Depo büyür', ['digger', 1, 'kamp']],
    ['Kuzey ambarı', TOP, ['sand', 2, 'o_ocak'], ['pipes', 1, 'kamp']]],
  ['v_koy', 'Çay Köyü', '🍵',
    ['Çay fabrikası', 'Köy büyür', ['generator', 1, 'kamp'], ['logs', 2, 'v_kereste']],
    ['Sağlık ocağı', 'Burada yakıt ve bakım olur', ['medic', 1, 'kamp'], ['sand', 1, 'k_ocak']],
    ['Çay limanı', TOP, ['pipes', 1, 'kamp'], ['beams', 1, 'k_ocak']]],
  ['v_kereste', 'Tomruk Kampı', '🪵',
    ['Yağmurluk', 'Kamp büyür', ['crates', 2, 'v_koy']],
    ['Vinç sahası', 'Burada yakıt ve bakım olur', ['barrels', 2, 'k_depo']],
    ['Kurutma fırını', TOP, ['stone', 1, 'o_ocak'], ['generator', 1, 'kamp']]],
  ['v_yayla', 'Yayla', '🐄',
    ['Ahırlar', 'Yayla saman vermeye başlar', ['logs', 2, 'v_kereste']],
    ['Mandıra', 'Burada yakıt ve bakım olur', ['tank', 1, 'v_koy'], ['generator', 1, 'kamp']],
    ['Yayla evleri', TOP, ['cabin', 1, 'o_kereste'], ['crates', 1, 'v_koy']]],
  ['v_depo', 'Değirmen', '🌾',
    ['Un ambarı', 'Değirmen büyür', ['hay', 2, 'v_yayla']],
    ['Yeni çark', 'Değirmen büyür', ['beams', 1, 'k_ocak']],
    ['Fırın', TOP, ['sand', 1, 'k_ocak'], ['barrels', 1, 'kamp']]],
  ['k_istasyon', 'Eski İstasyon', '🚂',
    ['Lokomotif garajı', 'İstasyon yeniden açılır', ['barrels', 2, 'k_depo']],
    ['Yolcu salonu', 'Burada yakıt ve bakım olur', ['logs', 2, 'v_kereste'], ['crates', 1, 'k_vaha']],
    ['Tren hattı', TOP, ['beams', 1, 'k_ocak'], ['stone', 1, 'o_ocak']]],
  ['k_vaha', 'Vaha', '🌴',
    ['Su kuyusu', 'Vaha yeşerir', ['pipes', 1, 'kamp']],
    ['Kervansaray', 'Vaha büyür', ['crates', 2, 'v_koy'], ['medic', 1, 'kamp']],
    ['Hurma bahçesi', TOP, ['tank', 1, 'kamp'], ['hay', 2, 'v_yayla']]],
  ['k_ocak', 'Kızıl Maden', '⚒️',
    ['Maden asansörü', 'Çelik kiriş üretimi başlar', ['generator', 1, 'kamp'], ['logs', 2, 'v_kereste']],
    ['İşçi evleri', 'Burada yakıt ve bakım olur', ['crates', 2, 'k_vaha']],
    ['Çelikhane', TOP, ['barrels', 2, 'k_depo'], ['digger', 1, 'kamp']]],
  ['k_depo', 'Petrol Kuyusu', '🛢️',
    ['İkinci pompa', 'Kuyu büyür', ['beams', 1, 'k_ocak']],
    ['Tanker sahası', 'Kuyu büyür', ['pipes', 1, 'kamp'], ['sand', 1, 'k_ocak']],
    ['Rafineri', TOP, ['generator', 1, 'kamp'], ['stone', 1, 'o_ocak']]],
  ['o_zirve', 'Kartal Yuvası', '🦅', ['Dağ evi', 'Zirvede gözlem evi kurulur', ['crates', 2, 'o_kereste']]],
  ['b_zirve', 'Buzul Zirvesi', '🧊', ['Kurtarma kulübesi', 'Zirvede sığınak kurulur', ['logs', 2, 'b_koy']]],
  ['v_zirve', 'Bulut Tepesi', '☁️', ['Bulut evi', 'Zirvede gözlem evi kurulur', ['crates', 2, 'v_koy']]],
  ['k_zirve', 'Güneş Tepesi', '☀️', ['Güneş panelleri', 'Zirveden kanyona elektrik gelir', ['generator', 2, 'k_vaha']]]
];
/** Goods that a place gives only after something of its own is finished: a repair (part and role) or its first stage */
const LOCKED: Record<string, string> = {
  'o_kereste:cabin': 'o_kereste:1', 'o_ocak:stone': 'o_ocak:1', 'k_ocak:beams': 'k_ocak:1', 'v_yayla:hay': 'v_yayla:1',
  'k_depo:barrels': 'k_depo:0', 'o_depo:barrels': 'o_depo:0', 'b_depo:barrels': 'b_depo:0', 'b_istasyon:generator': 'b_istasyon:1'
};
/** When little is left to build the caravans begin, and they never end */
const TRADE: Load[] = [['crates', 990, 'v_koy'], ['stone', 990, 'o_ocak'], ['barrels', 990, 'k_depo'], ['logs', 990, 'b_koy']];
/** Machines for the low loader: what, how many, and where to */
const BIG: Load[] = [['tractor', 2, 'v_yayla'], ['trafo', 2, 'k_istasyon'], ['boat', 2, 'b_balikci']];

export interface Plan { projects: Project[]; /** How far a place has grown */ stage: (place: string, b: Built) => number; bonus: (b: Built) => number; /** Goods from a finished place are worth more */ worth: (from: string, b: Built) => number }

/** `repairs` = those of the parts, with the names of the whole map; the id of each is `<part>_<role>` in `repairOf` */
export function makePlan(repairs: Array<{ key: string; p: Project }>): Plan {
  const all = new Map<string, Project>(), grow: Project[] = [], has = (need: Need, b: Built): boolean => { const q = LOCKED[`${need.from}:${need.cargo}`]; return q === undefined || projectDone(all.get(q)!, b); };
  for (const { key, p } of repairs) all.set(`${key}${p.id}:0`, p);
  const gives = new Set([...GROWTH.flatMap(([, , , ...l]) => l.flatMap(([, , ...loads]) => loads.map((q) => q[2]))), ...TRADE.map((q) => q[2]), ...repairs.flatMap((r) => r.p.needs.map((q) => q.from))]);
  let n = 0;
  for (const [place, title, icon, ...stages] of GROWTH) stages.forEach(([name, text, ...loads], i) => {
    const gain = text !== TOP ? text : gives.has(place) ? 'Buradan çıkan her yük yüzde 15 fazla kazandırır' : 'Bütün işler yüzde 2 fazla kazandırır';
    const before = i ? grow[grow.length - 1] : null;
    const p: Project = { id: 'gelisim', icon, name: `${title}: ${name}`, gain, done: `${title}: ${name} tamam! ${gain}.`, place, stage: i + 1, needs: loads.map(([cargo, count, from]) => ({ slot: `c${n++}`, cargo, count, from, to: place })) };
    p.open = (b) => before === null || projectDone(before, b);
    grow.push(p);
    all.set(`${place}:${i + 1}`, p);
  });
  // The story keeps its order: roads before the tower of a land, all towers before the box on the summit, the box before the monument
  const towers = repairs.filter((r) => r.p.id === 'kule'), hut = all.get('b_zirve:1')!, monument = all.get('kamp:5')!, before = monument.open!;
  for (const { key, p } of towers) {
    const roads = repairs.filter((r) => r.key === key && r.p !== p);
    p.open = (b) => roads.every((r) => projectDone(r.p, b));
    p.after = 'önce bu diyarın yolları ve deposu onarılmalı';
  }
  hut.open = (b) => towers.every((r) => projectDone(r.p, b));
  hut.after = 'önce dört telsiz kulesi de çalışmalı';
  monument.open = (b) => before(b) && projectDone(hut, b);
  monument.after = 'önce Buzul Zirvesi\'ne kurtarma kulübesi kurulmalı';
  const trade: Project = { id: 'gelisim', icon: '🐪', name: 'Dörtyol kervanı', gain: 'Diyar canlı kalır, kasabanın ambarı dolar', done: 'Kervan tamam!', place: 'ticaret', stage: 1, needs: TRADE.map(([cargo, count, from]) => ({ slot: `c${n++}`, cargo, count, from, to: 'kamp' })), open: (b) => grow.filter((p) => !projectDone(p, b)).length <= 8 };
  // For whoever has the low loader. Its counters come last, so saved games keep theirs
  const works: Project = { id: 'gelisim', icon: '🏭', name: 'Büyük makineler', gain: 'Tarlalar, tren hattı ve tekneler çalışır: bütün işler yüzde 3 fazla kazandırır', done: 'Büyük makineler yerinde! Bütün işler yüzde 3 fazla kazandırır.', place: 'ticaret', stage: 1, needs: BIG.map(([cargo, count, to]) => ({ slot: `c${n++}`, cargo, count, from: 'kamp', to })), open: (b) => projectDone(all.get('kamp:2')!, b) };
  for (const p of [...repairs.map((r) => r.p), ...grow]) for (const need of p.needs) need.ready = (b) => has(need, b);
  const stage = (place: string, b: Built): number => { let k = 0; for (const p of grow) if (p.place === place && projectDone(p, b)) k = p.stage!; return k; };
  const quiet = GROWTH.filter(([place, , , ...l]) => l.some((q) => q[1] === TOP) && !gives.has(place)).map((q) => q[0]);
  return { projects: [...repairs.map((r) => r.p), ...grow, trade, works], stage, bonus: (b) => 1 + (projectDone(works, b) ? 0.03 : 0) + 0.05 * repairs.filter((r) => r.p.id === 'kule' && projectDone(r.p, b)).length + 0.03 * stage('kamp', b) + 0.02 * quiet.filter((q) => stage(q, b) >= 3).length, worth: (from, b) => (from !== 'kamp' && stage(from, b) >= 3 ? 1.15 : 1) };
}
