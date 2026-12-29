import { projectDone, type Built, type RegionNet } from '../world/regionNet';

/**
 * The story of the large map. It has no state of its own: every part of it follows from what the crew has built, so
 * all players of a room are always at the same point, whatever order they work in. The four recordings can turn up in
 * any order; each names its hour, and only all of them together tell the way of the lost caravan.
 */

export type Voice = 'nermin' | 'haydar' | 'fadime' | 'elif' | 'cemal' | 'riza' | 'tape' | 'letter';
export const VOICES: Record<Voice, { icon: string; name: string; from: string }> = {
  nermin: { icon: '📻', name: 'Nermin', from: 'Dörtyol telsizi' },
  haydar: { icon: '🪚', name: 'Haydar Usta', from: 'Kereste Kampı' },
  fadime: { icon: '🍵', name: 'Fadime Nine', from: 'Çay Köyü' },
  elif: { icon: '🔬', name: 'Elif', from: 'Buzul İstasyonu' },
  cemal: { icon: '🚂', name: 'Cemal Şef', from: 'Eski İstasyon' },
  riza: { icon: '🚚', name: 'Rıza Kaptan', from: 'Boz Kamyon' },
  tape: { icon: '📼', name: 'Rıza Kaptan', from: 'eski kayıt' },
  letter: { icon: '✉️', name: 'Rıza Kaptan', from: 'kutudaki mektup' }
};
export type Line = [who: Voice, text: string];
type Land = 'b' | 'v' | 'o' | 'k';
export type Chapter = 'main' | Land;
export interface Beat { id: string; chapter: Chapter; title: string; lines: Line[]; on: (s: State) => boolean }

/** What the story asks of the map */
export interface State {
  /** Any load has reached a repair of this land */
  begun: (land: Land) => boolean;
  fixed: (land: Land, repair: 'kopru' | 'heyelan' | 'depo' | 'kule') => boolean;
  stage: (place: string) => number;
  tapes: number;
  all: boolean;
}
/** Repairs carry the number of their part in the counter, six for each */
const LANDS: Land[] = ['b', 'v', 'o', 'k'];
export function stateOf(R: RegionNet, b: Built): State {
  const repairs = R.projects.filter((p) => p.id !== 'gelisim').map((p) => ({ p, land: LANDS[Math.floor(Number(p.needs[0].slot.slice(1)) / 6)] }));
  const fixed: State['fixed'] = (land, id) => repairs.some((r) => r.land === land && r.p.id === id && projectDone(r.p, b));
  return {
    fixed, begun: (land) => repairs.some((r) => r.land === land && r.p.needs.some((n) => (b[n.slot] ?? 0) > 0)), stage: (place) => R.plan?.stage(place, b) ?? 0,
    tapes: LANDS.filter((l) => fixed(l, 'kule')).length, all: R.projects.every((p) => p.place === 'ticaret' || projectDone(p, b))
  };
}
const found = (s: State): boolean => s.tapes === 4 && s.stage('b_zirve') >= 1;
const home = (s: State): boolean => found(s) && s.stage('kamp') >= 5;

const land = (key: Land, lines: Record<'begun' | 'kopru' | 'heyelan' | 'depo' | 'kule', [title: string, ...lines: Line[]]>): Beat[] =>
  (['begun', 'kopru', 'heyelan', 'depo', 'kule'] as const).map((k) => ({ id: `${key}_${k}`, chapter: key, title: lines[k][0], lines: lines[k].slice(1) as Line[], on: (s) => (k === 'begun' ? s.begun(key) : s.fixed(key, k)) }));
const main = (id: string, title: string, on: Beat['on'], ...lines: Line[]): Beat => ({ id, chapter: 'main', title, lines, on });

/** In the order in which they are told when several come at once */
export const BEATS: Beat[] = [
  main('start', 'Kayıp Kervan', () => true,
    ['nermin', 'Burası Dörtyol telsizi, ben Nermin. Üç kış önce Büyük Fırtına köprüleri yıktı, dört diyarın yolu kapandı.'],
    ['nermin', 'O gece kervanbaşı Rıza Kaptan, Boz Kamyon ile yola çıktı. Dört hasta da onunla birlikte kayboldu.'],
    ['nermin', 'Yolları açın, telsiz kulelerini çalıştırın. O gece ne olduğunu belki kulelerdeki kayıtlar söyler.']),
  ...land('o', {
    begun: ['Ormandan ilk ses', ['haydar', 'Kereste Kampı\'ndan Haydar. Üç kıştır yük getiren ilk araç sizsiniz. Dörtyol bizi unuttu sanıyorduk.']],
    kopru: ['Orman Köprüsü', ['haydar', 'Köprü ayakta! O gece torunum Emre\'nin bacağı kırılmıştı. Rıza onu alıp gitti, ikisinden de haber çıkmadı.']],
    heyelan: ['Güney Yolu', ['haydar', 'Heyelanın altından Boz Kamyon\'un zinciri çıktı. Demek buradan geçmiş, yol da hemen arkasından çökmüş.']],
    depo: ['Yakıt Deposu', ['haydar', 'Depo doldu, sağ olun. Şimdi sıra kulede. O gece kule çalışıyordu, bir şey kaydettiyse hâlâ içindedir.']],
    kule: ['Birinci kayıt: saat 19.00', ['tape', 'Saat 19.00. Ben Rıza. Haydar Usta\'nın torunu Emre\'yi aldım. Dörtyol yolu arkamdan çöktü, dönemem. Kızıl Kanyon\'a gidiyorum.'], ['haydar', 'Demek torunumu bırakmamış. Üç yıl boşuna kızmışım Rıza\'ya.']]
  }),
  ...land('k', {
    begun: ['Kanyondan ilk ses', ['cemal', 'Eski İstasyon, ben Cemal Şef. Üç yıldır tren de yok, yolcu da. Yük getireni görünce düdüğü çalasım geldi.']],
    kopru: ['Kanyon Köprüsü', ['cemal', 'Köprü tamam! O gece makinistimiz Kâmil\'in kalbi tutmuştu. Bir kamyon gelip aldı ama kim olduğunu göremedik.']],
    heyelan: ['Kervan Yolu', ['cemal', 'Kayaların arasında boş bir sedye bulduk, üstünde "Dörtyol" yazıyor. Kâmil\'i taşıyan kamyon sizin kasabadanmış.']],
    depo: ['Petrol Kuyusu', ['cemal', 'Kuyu çalışıyor. Kartal Kulesi\'ne de elektrik verirseniz fırtına gecesinin kaydını dinleyebiliriz.']],
    kule: ['İkinci kayıt: saat 22.30', ['tape', 'Saat 22.30. Makinist Kâmil\'i aldım, kalbi zayıf. Yağmur Vadisi\'nde doğum bekleyen bir kadın varmış, oraya geçiyorum.'], ['cemal', 'O fırtınada iki hastayla vadiye mi gitmiş? Helal olsun.']]
  }),
  ...land('v', {
    begun: ['Vadiden ilk ses', ['fadime', 'Çay Köyü\'nden Fadime Nine\'niz. Araba sesi duyunca kapıya koştum. Çayı koydum, yolunuz düşerse uğrayın.']],
    kopru: ['Vadi Köprüsü', ['fadime', 'Köprümüz oldu! O gece gelinim Gülsüm\'ün doğumu başlamıştı. Rıza Kaptan aldı onu. Torunumu hiç göremedim.']],
    heyelan: ['Doğu Yolu', ['fadime', 'Yol açılınca çocuklar Gülsüm\'ün yemenisini bulmuş, bir dala bağlı. Kuzeyi gösteriyormuş.']],
    depo: ['Değirmen', ['fadime', 'Değirmen döndü, bu akşam ekmek var. Şelale Seyri\'ndeki telsizi de açın, içimde bir his var.']],
    kule: ['Üçüncü kayıt: saat 01.40', ['tape', 'Saat 01.40. Gülsüm de yanımda, sancısı sıklaştı. Doktor lazım. Geçilecek tek yer kuzey sırtı. Buzul\'a çıkıyorum.'], ['fadime', 'Üç hasta, bir kamyon, o karda... Dayan Gülsüm\'üm.']]
  }),
  ...land('b', {
    begun: ['Buzuldan ilk ses', ['elif', 'Buzul İstasyonu, ben Elif. Sesiniz çok zayıf geliyor ama geliyor! Üç kıştır ilk kez biri cevap veriyor.']],
    kopru: ['Buzlu Köprü', ['elif', 'Köprü açıldı. O gece arkadaşım Deniz\'in elleri donmuştu. Bir kamyon gelip onu aldı, izleri sabaha kar örttü.']],
    heyelan: ['Çığ Yolu', ['elif', 'Çığın altından bir fener çıktı, üstünde "Boz Kamyon" yazıyor. Kamyon buradan yukarı çıkmış.']],
    depo: ['Kızak Deposu', ['elif', 'Kızak Deposu doldu. Radar Tepesi son sesleri kaydeder. Onu çalıştırırsak kamyonun nereye gittiğini duyarız.']],
    kule: ['Dördüncü kayıt: saat 05.10', ['tape', 'Saat 05.10. Deniz\'i de aldım. Dört hastayla sırtı aşıp dışarıdaki hastaneye gidiyorum. Zirveye bir kutu bırakacağım.'], ['tape', 'Nermin, kızım. Yollar kapanırsa beni bekleme. Yolu siz açın.']]
  }),
  main('tape1', 'Tanıdık bir ses', (s) => s.tapes >= 1, ['nermin', 'Bu ses... Rıza Kaptan benim babam. Kaydın gerisi öbür kulelerde olmalı. Ne olur aramaya devam edin.']),
  main('tape2', 'Unutulan kimse yok', (s) => s.tapes >= 2, ['nermin', 'Herkes kendini unutulmuş sandı. Oysa babam o gece kapı kapı dolaşmış. Bunu bütün diyarlara duyuruyorum.']),
  main('tape3', 'Bir parça eksik', (s) => s.tapes >= 3, ['nermin', 'Üç kaydımız oldu, bir tanesi eksik. Saatleri yan yana koyuyorum, yolu yavaş yavaş belli oluyor.']),
  main('tape4', 'Gecenin haritası', (s) => s.tapes >= 4, ['nermin', 'Dört kayıt tamam: Orman, Kanyon, Vadi, Buzul. Dört diyara da gitmiş, dört hastayı da almış.'], ['nermin', 'Zirveye bir kutu bırakacağını söylüyor. Cevap Buzul Zirvesi\'nde.']),
  main('town1', 'Pazar kuruldu', (s) => s.stage('kamp') >= 1, ['nermin', 'Pazar yerinde bugün hem orman tomruğu hem vadi çayı var. Üç yıldır ikisi yan yana gelmemişti.']),
  main('town2', 'Tamirhane ışığı', (s) => s.stage('kamp') >= 2, ['nermin', 'Tamirhane sokağı açıldı. Babamın eski takımlarını duvara astım, dönünce yerinde bulsun.']),
  main('town3', 'Kimse yola düşmesin', (s) => s.stage('kamp') >= 3, ['nermin', 'Artık bir sağlık merkezimiz var. O gece olsaydı kimse hastasını dağdan aşırmak zorunda kalmazdı.']),
  main('town4', 'Yeni mahalle', (s) => s.stage('kamp') >= 4, ['nermin', 'Dört diyardan aileler yeni mahalleye taşınıyor. Meydanın ortasını boş bıraktık, oraya bir anıt yakışır.']),
  main('box', 'Zirvedeki kutu', found,
    ['elif', 'Kurtarma kulübesinin yanında, karın altında demir bir kutu bulduk. İçinde bir mektup var, okuyorum.'],
    ['letter', 'Hastanenin ışıkları göründü, dördü de yaşıyor. Arkamızda çığ indi, buradan dönüş yok. Dörtyol ayağa kalkınca dış yoldan geliriz.'],
    ['nermin', 'Yaşıyorlar! Dörtyol Anıtı\'nı dikelim. Haberi her telsizden duyuracağım, babam duyar.']),
  main('home', 'Kervan döndü', home,
    ['nermin', 'Meydana eski bir kamyon girdi, boz renkli... Baba!'],
    ['riza', 'Anons bize kadar geldi. Üç kıştır bu haberi bekliyorduk. Yolları açanlar kimse, ellerinize sağlık.'],
    ['haydar', 'Emre koşarak indi kamyondan. Koşarak!'],
    ['fadime', 'Gülsüm\'ün elinden üç yaşında bir kız tutuyor. Adını Fırtına koymuşlar.'],
    ['cemal', 'Kâmil trenin düdüğünü istedi, Deniz de Elif\'i sordu. Bu akşam herkes Dörtyol\'da.']),
  main('end', 'Yol sizin', (s) => home(s) && s.all, ['riza', 'Dört diyarın eksiği kalmadı. Ben artık çayımı içeyim. Dörtyol kervanı bundan sonra size emanet.'])
];

export const told = (s: State): Beat[] => BEATS.filter((b) => b.on(s));
/** Where the story stands and what moves it on */
export function goalOf(s: State): { title: string; text: string; step: number } {
  if (s.tapes < 4) {
    const left = ([['o', 'Telsiz Kulesi (Orman)'], ['k', 'Kartal Kulesi (Kanyon)'], ['v', 'Şelale Seyri (Vadi)'], ['b', 'Radar Tepesi (Buzul)']] as Array<[Land, string]>).filter(([l]) => !s.fixed(l, 'kule')).map((o) => o[1]);
    return { title: `Fırtına gecesinin kayıtlarını bul (${s.tapes}/4)`, text: `Çalıştırılacak kuleler: ${left.join(', ')}. İşler listesindeki onarım işlerini yaptıkça sıra kulelere gelir.`, step: s.tapes };
  }
  if (!found(s)) return { title: 'Zirvedeki kutuyu bul', text: 'Buzul Zirvesi\'ne kurtarma kulübesi için tomruk götürün.', step: 4 };
  if (!home(s)) return { title: 'Dörtyol Anıtı\'nı dik', text: `Kasabayı büyütün, son iş anıt. Kasabanın aşaması: ${s.stage('kamp')}/5.`, step: 5 };
  if (!s.all) return { title: 'Dört diyarı tamamla', text: 'Kayıplar döndü. Geriye kalan yerleri de büyütün.', step: 6 };
  return { title: 'Hikâye tamamlandı', text: 'Dörtyol kervanı sizinle yola devam ediyor.', step: 7 };
}
export const STEPS = 7;
