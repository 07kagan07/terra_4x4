/** Everything that is said in the emergency call. The keys are the names of the recordings in public/voice. */
export interface Patient { key: string; name: string; what: string; /** Pitch of the voice: 1 = as recorded */ pitch: number; hello: string; ouch: [string, string]; calm: string; near: string; bye: string }

export const PATIENTS: Patient[] = [
  { key: 'mehmet', name: 'Mehmet Dede', what: 'beli tutulmuş', pitch: 0.88, hello: 'Sağ ol evladım. Belim çok kötü, ne olur yavaş git.', ouch: ['Ah belim! Yavaş evladım, yavaş!', 'Of! Bir çukur daha olursa dayanamam.'], calm: 'Hah, böyle iyi. Eline sağlık evladım.', near: 'Kasabanın ışıkları göründü. Az kaldı, şükür.', bye: 'Allah senden razı olsun evladım.' },
  { key: 'hatice', name: 'Hatice Teyze', what: 'kolu kırık', pitch: 1.2, hello: 'Buzda kaydım, kolum kırıldı galiba. Dikkatli sür olur mu yavrum?', ouch: ['Ay kolum! Sarsma yavrum!', 'Aman! Yavaş, kolum çok acıyor.'], calm: 'Böyle gidince ağrım azalıyor, sağ ol yavrum.', near: 'Geldik mi yavrum? Evleri görüyorum.', bye: 'Çayım hazır olacak, mutlaka bekliyorum.' },
  { key: 'zeynep', name: 'Küçük Zeynep', what: 'yüksek ateşi var', pitch: 1.42, hello: 'Üşüyorum. Hastaneye çok var mı?', ouch: ['Ay! Başım çok ağrıyor!', 'Korktum! Yavaş gider misin?'], calm: 'Kar çok güzel yağıyor, camdan bakıyorum.', near: 'Bak, bayrakları gördüm!', bye: 'Teşekkür ederim! Kamyonun çok güzelmiş.' },
  { key: 'ismail', name: 'İsmail Amca', what: 'bacağı kırık', pitch: 0.95, hello: 'Ağaç bacağıma devrildi. Acele et ama sarsma, olur mu?', ouch: ['Ah bacağım! Taşa mı vurduk?', 'Yavaş be kardeşim, kemik oynuyor!'], calm: 'İyi şoförsün, belli. Böyle devam.', near: 'Kasabaya girdik mi? Hadi bakalım.', bye: 'Eline sağlık. Bacak iyileşsin, sana borcum var.' },
  { key: 'gulizar', name: 'Gülizar Nine', what: 'nefesi daralıyor', pitch: 1.12, hello: 'Nefesim daralıyor kızanım. Bizi çabuk yetiştir.', ouch: ['Aman yavrum! Yüreğim ağzıma geldi!', 'Yavaş yavrum, nefesim kesiliyor.'], calm: 'Oh, rahatladım biraz. Hep böyle git.', near: 'Dörtyol göründü. Çok şükür.', bye: 'Dualarım seninle yavrum.' },
  { key: 'yusuf', name: 'Yusuf', what: 'kaburgaları zedelenmiş', pitch: 1.05, hello: 'Çatıdaki karı atarken düştüm. Kaburgalarım fena, yavaş gidelim.', ouch: ['Ah! Kaburgam!', 'Dostum, çukurları görmüyor musun?'], calm: 'Tamam, böyle iyi. Nefes alabiliyorum.', near: 'Geldik sayılır. Dayanıyorum.', bye: 'Sağ ol dostum. Bir dahaki sefere ben sürerim.' },
  { key: 'emine', name: 'Emine Hanım', what: 'ayağı donmuş', pitch: 1.25, hello: 'Ayağımı hissetmiyorum. Araba ne güzel sıcakmış.', ouch: ['Ayy! Ne oldu?', 'Yavaş lütfen, ayağım çok acıdı.'], calm: 'Isındım biraz. Çok güzel sürüyorsunuz.', near: 'Kasaba mı o? Yetiştik demek.', bye: 'Çok teşekkür ederim, hayatımı kurtardınız.' },
  { key: 'hasan', name: 'Hasan Usta', what: 'başını çarpmış', pitch: 0.82, hello: 'Başımı kapıya çarptım, her yer dönüyor. Yolu düzgün seç usta.', ouch: ['Vay başım!', 'Usta, taşların üstünden gitme!'], calm: 'Tamam usta, dünya dönmeyi bıraktı.', near: 'Tamirhanenin tabelasını gördüm. Geldik.', bye: 'Usta şoförmüşsün. Arabanın bakımı benden.' }
];

/** Villages that can call: name as it is said, and how things stand there */
export const VILLAGES: Record<string, { name: string; at: string }> = {
  o_koy: { name: 'Dağ Köyü', at: 'Dağ Köyü\'nde' },
  v_koy: { name: 'Çay Köyü', at: 'Çay Köyü\'nde' },
  b_koy: { name: 'Kar Köyü', at: 'Kar Köyü\'nde' },
  b_balikci: { name: 'Balıkçı Köyü', at: 'Balıkçı Köyü\'nde' }
};
export const COUNT = ['', 'bir', 'iki', 'üç', 'dört', 'beş', 'altı', 'yedi', 'sekiz'];

/** Radio and film. `n` people, `village` = key of VILLAGES, `trees` = how many lie on the road */
export const LINES = {
  alarm: (village: string, n: number): string => `Dikkat, dikkat! Burası Dörtyol. ${VILLAGES[village].at} ${COUNT[n]} hasta var, acil araç lazım. Hemen kampa gelin, detayları orada vereceğim.`,
  film1: 'Geldiğiniz için sağ olun. Durum ciddi, iyi dinleyin.',
  film2: (village: string, n: number): string => `${VILLAGES[village].name} üç gündür kar altında. İçeride ${COUNT[n]} hasta var, ambulans oraya ulaşamıyor.`,
  film3: (trees: number): string => (trees > 1 ? 'Yola ağaçlar devrilmiş. Vinci bağlayıp ağaçları yolun kenarına çekeceksiniz.' : 'Yola koca bir ağaç devrilmiş. Vinci bağlayıp ağacı yolun kenarına çekeceksiniz.'),
  film4: (n: number): string => (n > 1 ? 'Köyde her araca bir hasta binecek. Kimse geride kalmasın.' : 'Köydeki hastayı aracına al. Onu burada bekliyoruz.'),
  film5: 'Hastaların kırığı var, ağrısı var. Çukura hızlı girmeyin ama oyalanmayın da. Yolunuz açık olsun!',
  free: 'Yol açıldı, elinize sağlık! Köyde sizi bekliyorlar.',
  loaded: 'Hastalar yola çıktı. Hastanede hazırız, sakin sürün.',
  late: 'Hastaların durumu ağırlaşıyor. Neredesiniz?',
  well: 'Hepsi doktorda, hepsi iyi olacak. Siz olmasaydınız ne yapardık? Eve hoş geldiniz.',
  poor: 'Hastalar yetişti ama yol onları çok yormuş. Bir dahakine biraz daha yavaş.',
  tree: 'Dikkat! Dönüş yoluna bir ağaç daha devrilmiş. Birlikte açmanız gerekecek.',
  worse: 'Hastalardan biri kötüleşti. Hemen dursun. En yakın arkadaşı yanına gidip yardım etsin.',
  walk: 'Hastalardan biri beklemeye dayanamamış, köyden yürüyerek çıkmış. Yol kenarlarına iyi bakın.',
  walkAt: 'Yürüyen hastayı gören olmuş. Yerini haritada işaretledim.'
};

/** The storm that comes behind a load */
export const STORM_LINES = {
  warn: { kar: 'Dikkat, tipi yaklaşıyor. Yükü tipiden önce ulaştırırsanız fazladan ödeme var.', yagmur: 'Dikkat, fırtına yaklaşıyor. Yükü fırtınadan önce ulaştırırsanız fazladan ödeme var.' },
  over: 'Fırtına dindi. Herkes iyi mi? Yola devam.'
};
