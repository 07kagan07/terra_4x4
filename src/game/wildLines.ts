import type { Speaker } from './emergency';

/** Whoever can be lost out there. What they see around them is true: see `view` */
export interface LostOne { key: string; voice: Speaker; at: string; call: string; talk: [string, string]; horn: string; found: string; home: string; view: { su: string; kar: string; orman: string; acik: string } }
const by = (icon: string, name: string): Speaker => ({ icon, name, from: 'Zayıf sinyal' });
export const LOST: LostOne[] = [
  {
    key: 'kamil', voice: by('👴', 'Kâmil Amca'), at: 'Kâmil Amca',
    call: 'Sesim geliyor mu? Ben Kâmil. Mantar toplarken yolu kaybettim evladım.',
    talk: ['Telsizin pili azalıyor. Sizi duydukça içim rahatlıyor.', 'Acele etmeyin, ben buradayım. Ama biraz üşüdüm doğrusu.'],
    horn: 'Kornayı duydum! Yakınımdasınız, buradayım!',
    found: 'Allah razı olsun! Sepetteki mantarlar da sizin olsun.', home: 'Geldik mi? Çay benden, hepinize!',
    view: { su: 'Yanımda dere akıyor, suyun sesini duyuyorum.', kar: 'Her yer bembeyaz, kar dizime geliyor.', orman: 'Çamların arasındayım, gökyüzünü zor görüyorum.', acik: 'Etrafım açık, tek bir ağaç bile yok.' }
  },
  {
    key: 'selin', voice: by('📷', 'Selin'), at: 'Selin',
    call: 'Beni duyan var mı? Ben Selin. Fotoğraf çekerken herkesten ayrı düştüm.',
    talk: ['Haritam ıslandı, hiçbir şey okunmuyor. Sesiniz bir geliyor, bir gidiyor.', 'Korkmuyorum. Peki, biraz korkuyorum. Lütfen konuşmaya devam edin.'],
    horn: 'Bir korna duydum! Çok yakındasınız, el sallıyorum!',
    found: 'Sizi gördüğüme nasıl sevindim, anlatamam! Hepinizin fotoğrafını çekeceğim.', home: 'Teşekkür ederim! En güzel fotoğraf sizinki olacak.',
    view: { su: 'Aşağıda bir dere var, suyun sesini duyuyorum.', kar: 'Karın içindeyim, ayak izlerim bile kapandı.', orman: 'Sık bir ormandayım, her yer birbirine benziyor.', acik: 'Çok açık bir yerdeyim, rüzgâr sert esiyor.' }
  },
  {
    key: 'veli', voice: by('🐑', 'Çoban Veli'), at: 'Çoban Veli',
    call: 'Alo, telsiz! Ben çoban Veli. Kaçan kuzunun peşinden gittim, sis bastırdı, yolu bulamıyorum.',
    talk: ['Kuzuyu buldum bu arada. Kaybolan şimdi benim.', 'Kuzu da üşüdü, ceketimi ona verdim.'],
    horn: 'Korna sesi! Kuzu bile başını kaldırdı, yakındasınız!',
    found: 'Yetiştiniz! Kuzu kucağımda, ikimiz de biniyoruz.', home: 'Sürü bizi bekliyor. Kuzuya sizin adınızı vereceğim!',
    view: { su: 'Suyun kenarındayım, kuzu su içiyor.', kar: 'Karın ortasındayım, kuzuyu zor görüyorum.', orman: 'Ağaçların arasındayım, dallardan önümü göremiyorum.', acik: 'Düzlükteyim, etrafta sığınacak bir şey yok.' }
  }
];
/** What Nermin says about it: key and text */
export const WILD_LINES = {
  rock: 'Dikkat! Yola kaya düştü. Halatı bağlayın, yolun kenarından çapraz çekin, aşağı yuvarlansın.',
  flood: 'Yukarıda şiddetli yağmur var, dere yükselecek. Geçitten önce geçin ya da suyun inmesini bekleyin.',
  ice: 'Gölün buzu inceldi. Durmadan, aralık bırakarak geçin. Çatlağın üstünden ikinci kez geçmeyin.',
  lost: 'Telsizde zayıf bir ses var, biri kaybolmuş. Sesi netleştikçe ona yaklaşıyorsunuz. Kornaya basın, duyarsa söyler.',
  home: 'Onu da sağ salim getirdiniz. Elinize sağlık, bütün köy size teşekkür ediyor.'
};
export type WildLine = keyof typeof WILD_LINES;
