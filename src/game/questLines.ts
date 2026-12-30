import type { QuestKind } from '../../server/quest.mjs';
import { DOCTOR, NERMIN, type Speaker } from './emergency';

/** Whoever speaks in the missions, and everything that is said there. The recordings are public/voice/q-<mission>-<key>.mp3 */
export const WHO = {
  nermin: NERMIN, selim: DOCTOR,
  haydar: { icon: '🪚', name: 'Haydar Usta', from: 'Kereste Kampı' }, fadime: { icon: '🍵', name: 'Fadime Nine', from: 'Çay Köyü' },
  rustem: { icon: '🚌', name: 'Şoför Rüstem', from: 'köy minibüsü' }, ayse: { icon: '🚑', name: 'Hemşire Ayşe', from: 'ambulans' },
  saban: { icon: '🚛', name: 'Şoför Şaban', from: 'tomruk kamyonu' }, kaan: { icon: '🚁', name: 'Pilot Kaan', from: 'kurtarma helikopteri' },
  umut: { icon: '🔑', name: 'Vale Umut', from: 'otopark' }, riza: { icon: '🚚', name: 'Rıza Kaptan', from: 'Boz Kamyon' },
  emre: { icon: '🤵', name: 'Damat Salih', from: 'yol kenarı' }, veli: { icon: '👷', name: 'Ustabaşı Veli', from: 'yol ekibi' }
} satisfies Record<string, Speaker>;
export type Who = keyof typeof WHO;
type Lines = Record<'call' | 'ok', [Who, string]> & Record<string, [Who, string]>;

export const QUEST_INFO: Record<QuestKind, { icon: string; name: string; hint: string; pay: number }> = {
  minibus: { icon: '🚌', name: 'Uçurumdaki minibüs', hint: 'Halatı gergin tut, yolcular insin', pay: 1500 },
  ambulans: { icon: '🚑', name: 'Ambulans şarampolde', hint: 'Çıkar ve hastayı sarsmadan çek', pay: 1600 },
  kuvoz: { icon: '👶', name: 'İki araç bir nefes', hint: 'Kuvözle jeneratör yan yana gitsin', pay: 1400 },
  ev: { icon: '🏠', name: 'Kayan ev', hint: 'Evi çek, çay dökülmesin', pay: 1300 },
  frensiz: { icon: '🚛', name: 'Freni tutmayan kamyon', hint: 'Önüne geç, arkasından tut', pay: 1600 },
  dugun: { icon: '💍', name: 'Kayıp damat', hint: 'Davetlileri düğüne yetiştir', pay: 1500 },
  haydar: { icon: '🚜', name: 'Haydar Usta batıyor', hint: 'Doğru anda sar', pay: 1300 },
  cay: { icon: '🍵', name: 'Çay dökülmeyecek', hint: 'Tepsiyi dökmeden götür', pay: 1300 },
  cark: { icon: '🎡', name: 'Çark kaçtı', hint: 'Yakala, değirmene götür', pay: 1300 },
  heli: { icon: '🚁', name: 'Kurtaran düştü', hint: 'Helikopteri kurtar', pay: 1600 },
  anahtar: { icon: '🔑', name: 'Anahtarlar karıştı', hint: 'Herkes arkadaşının kamyonunda', pay: 1400 }
};
export const KINDS = Object.keys(QUEST_INFO) as QuestKind[];

export const QUEST_LINES: Record<QuestKind, Lines> = {
  minibus: {
    call: ['nermin', 'Acil durum! Köy minibüsü uçurumun kenarında asılı kaldı, yolcular içeride. Halatı olan herkes oraya gitsin!'],
    how: ['rustem', 'Ben şoför Rüstem! Halatları arkadan takın, gergin tutun ama asılmayın. Yolcular tek tek inecek.'],
    turn: ['rustem', 'Son ben kaldım! Ön taraf ağırlaştı, kayıyoruz! Hepiniz aynı anda, var gücünüzle çekin!'],
    ok: ['rustem', 'Bütün tekerlekler toprakta, şükür! Yolcuları köye siz bırakır mısınız? Benim dizlerim titriyor.']
  },
  ambulans: {
    call: ['nermin', 'Ambulans şarampole yuvarlandı. Hasta içeride, sedye sıkıştı. Aracı olduğu gibi getireceğiz, yardıma gelin!'],
    how: ['ayse', 'Hastayı yerinden oynatamıyorum. Önden halat takın, bizi yola çıkarın, sonra yavaş yavaş çekin.'],
    fren: ['ayse', 'Frenimiz tutmuyor! İnişte üstünüze geliriz. Biri arkadan halat taksın, bizi tutsun!'],
    yon: ['ayse', 'Direksiyon boşa dönüyor! Halatı kısa tutun ve çok yavaş çekin, yoksa yoldan çıkarız.'],
    lastik: ['ayse', 'Lastiğimiz patladı, araç hep sağa çekiyor! Yavaş gidin, virajları geniş alın.'],
    ok: ['ayse', 'Geldik! Hasta doktorun yanında. Elinize sağlık, ben de biraz otursam iyi olacak.']
  },
  kuvoz: {
    call: ['nermin', 'Bir bebek erken doğdu. Kuvöz bir araca, jeneratör öbür araca binecek. Hastaneye yan yana gideceksiniz!'],
    how: ['selim', 'Aradaki kablo on iki metre. Çıkarsa pil kırk saniye dayanır. Birbirinizden sakın kopmayın.'],
    tek: ['selim', 'Kuvöz de jeneratör de sende. Motor zorlanınca elektrik kesiliyor. Yavaş ve düzgün sür.'],
    turn: ['selim', 'Jeneratör öksürüyor! Hemen yan yana durun, yeniden çalıştıralım. Pil azalıyor!'],
    back: ['selim', 'Çalıştı! Bebek sıcacık. Yola devam, az kaldı.'],
    ok: ['selim', 'Duydunuz mu? Bebek ağladı! Hayatımda duyduğum en güzel ses bu.']
  },
  ev: {
    call: ['nermin', 'Yamaç kayıyor, Fadime Nine\'nin evi uçuruma gidiyor! Kendisi içeride çay koymuş, çıkmam diyor.'],
    how: ['fadime', 'Ben evimden çıkmam. Çekecekseniz evi çekin. Ama düzgün çekin, çayım dökülmesin!'],
    tilt: ['fadime', 'Aman, çayım gidiyor! Öbür köşeden çeksene evladım!'],
    turn: ['fadime', 'O çatırtı neydi öyle? Bırakın çayı, çekin yavrum, hepiniz çekin!'],
    ok: ['fadime', 'Bak sen, pencerenin manzarası daha güzel oldu. Gelin çocuklar, çay taze.']
  },
  frensiz: {
    call: ['nermin', 'Dikkat! Tomruk kamyonunun freni patladı, yokuşun başında el freniyle duruyor. Aşağıda köy var, yetişin!'],
    go: ['saban', 'El freni de koptu, gidiyorum! Önüme geçip tamponla yavaşlatın! Arkadan da halat atın!'],
    turn: ['saban', 'Kamyon vitesten attı, hızlanıyorum! Hepiniz birden asılın!'],
    ok: ['saban', 'Durdu! Vallahi durdu! Önce bir nefes alayım, sonra hepinize sarılacağım.'],
    poor: ['saban', 'Hendeğe kadar geldik ama iyiyim. Siz yavaşlatmasaydınız köye girmiştim.']
  },
  dugun: {
    call: ['nermin', 'Bu akşam Dörtyol\'da düğün var ama davetliler yollarda kaldı. Herkes birini alıp getirsin!'],
    turn: ['nermin', 'Bir dakika... Damat kimin arabasında? Kimsenin mi? Eyvah, damadı unuttuk!'],
    found: ['emre', 'Beni almaya mı geldiniz? Herkes öbür arabada sandı, değil mi?'],
    ok: ['nermin', 'Damat çamurlu, pasta yamuk ama düğün tamam! Çalsın davullar!']
  },
  haydar: {
    call: ['nermin', 'Haydar Usta kepçeyle bataklığa girmiş, batıyor. Girilmez dedik, dinlemedi. Halatı olan koşsun!'],
    how: ['haydar', 'Gülmeyin de gelin! Halatı takın, hazır bekleyin. Ben kepçeyi bastırıp şimdi deyince sarın.'],
    now: ['haydar', 'Şimdi!'],
    turn: ['haydar', 'Telsize su giriyor... Sesim kesilirse kepçeye bakın. Kol inince sarın!'],
    ok: ['haydar', 'Çıktım! Bir daha bataklığa girersem bana da Haydar demesinler. Çaylar benden.']
  },
  cay: {
    call: ['nermin', 'Yol ekibi, çay gelmeden kürek sallamayız diyor. Fadime Nine tepsileri hazırladı, gidip alın.'],
    how: ['fadime', 'Al yavrum, bardaklar ağzına kadar dolu. Sert fren yapma, çukura dalma!'],
    turn: ['veli', 'Peki şeker nerede? Şekersiz çay içilmez, kürek de sallanmaz!'],
    ok: ['veli', 'İşte şimdi oldu! Haydi millet, küreklere! Yol akşama açık.']
  },
  cark: {
    call: ['nermin', 'Değirmenin yeni çarkı kamyondan inerken kaçtı! Bir ton ağırlığında, yokuş aşağı gidiyor. Yakalayın şunu!'],
    how: ['haydar', 'Durdu mu? İyi. Önden halat takıp yavaşça çekin. Biri de arkadan tutsun, yine kaçmasın.'],
    turn: ['haydar', 'Yavaş, yavaş! Çark seni geçiyor! Arkadaki tutsun!'],
    ok: ['haydar', 'Tam yerine geldi. Bu gece değirmen döner, sabaha ekmek var.'],
    poor: ['haydar', 'Kapıyı kırdı geçti ama çark sağlam. Kapıyı ben yaparım, ekmek sizden.']
  },
  heli: {
    call: ['nermin', 'Kurtarma helikopteri zorunlu iniş yaptı. Bu sefer onu biz kurtaracağız. Pilotun yanında bir hasta var!'],
    how: ['kaan', 'Ben pilot Kaan. Kimseye söylemeyin ama bu sefer siz beni çekeceksiniz. Burnumdan bağlayın, düz zemine alın.'],
    wind: ['kaan', 'Rüzgâr kuyruğu çeviriyor! Biri kuyruktan tutsun!'],
    turn: ['kaan', 'Hasta bekleyemez! Biriniz onu köye götürsün, biriniz yanıma yanaşsın, motoru sizden çalıştıralım.'],
    go: ['kaan', 'Motor çalıştı! Yukarıdan size eşlik ediyorum.'],
    ok: ['kaan', 'Hasta emin ellerde. Size borçlandım, bir dahaki sefere ben sizi kaldırırım.']
  },
  anahtar: {
    call: ['nermin', 'Köye acil aşı gidecek ama vale çocuk bütün anahtarları karıştırmış. Hangi kamyon denk gelirse ona atlayın!'],
    how: ['umut', 'Abi ben hepsini park ettim ama... Hangisi kimindi, onu unuttum.'],
    turn: ['umut', 'Şey... Ben kamyonları biraz kurcaladım. Küserlerse sahibine sorun, huyunu o bilir.'],
    huy0: ['riza', 'Bizim kamyon küstü mü? Kornaya üç kez bas, barışır.'],
    huy1: ['riza', 'Küstüyse farları iki kez yakıp söndür, kendine gelir.'],
    huy2: ['riza', 'Kamyon küstü mü? Önce dur, sonra biraz geri git. Gönlü olur.'],
    huy3: ['riza', 'Küstüyse el frenini iki kez çek. Gıdıklanınca çalışır.'],
    ok: ['nermin', 'Aşı yetişti! Anahtarları geri verin. Vale çocuğa da bir daha anahtar vermeyin.']
  }
};
