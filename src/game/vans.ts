/** The trailers of "Ahmet Bayık Oto": what they carry and how they roll */
export type TrailerId = 'single' | 'twin' | 'trail' | 'lowbed';
export interface TrailerKind {
  id: TrailerId; name: string; text: string; price: number;
  /** What it carries, and its own weight (kg) */
  kg: number; tare: number;
  /** Ball to the middle of the axles, half track, height of the middle of the goods, height of the deck, its length (m) */
  long: number; half: number; high: number; deck: number; length: number;
  /** Radius of its wheels (m) and where the axles are, seen from the middle */
  wheel: number; axles: number[];
  /** Share of the drag in mud and soft ground */
  soft: number;
  /** It brakes along with the truck */
  brakes: boolean;
}
export const TRAILERS: TrailerKind[] = [
  { id: 'single', name: 'Tek dingilli römork', text: 'Hafif ve ucuz. Su tankı, çelik kiriş ve beton boru taşır.', price: 5500, kg: 1300, tare: 240, long: 3.1, half: 0.92, high: 1.05, deck: 0.6, length: 3.3, wheel: 0.36, axles: [0], soft: 1.1, brakes: false },
  { id: 'twin', name: 'Çift dingilli römork', text: 'Dört tekerli iş römorku. Mini kepçe, hazır kabin ve taş blok da taşır.', price: 9000, kg: 2000, tare: 320, long: 3.35, half: 0.92, high: 1.05, deck: 0.6, length: 3.3, wheel: 0.36, axles: [0.42, -0.42], soft: 1, brakes: false },
  { id: 'trail', name: 'Arazi römorku', text: 'İri dişli lastikler, geniş iz ve kendi freni. Çamurda az batar, yan eğimde zor devrilir.', price: 13000, kg: 1700, tare: 380, long: 3.35, half: 1.06, high: 0.98, deck: 0.68, length: 3.3, wheel: 0.44, axles: [0.5, -0.5], soft: 0.55, brakes: true },
  { id: 'lowbed', name: 'Alçak yatak römork', text: 'Üç dingilli ağır römork, kendi freni var. Traktör, trafo ve tekneyi yalnız bu taşır, yolda kalan arkadaşının aracını da vinçle üstüne çeker.', price: 18000, kg: 3000, tare: 620, long: 3.75, half: 0.98, high: 0.88, deck: 0.52, length: 4.1, wheel: 0.31, axles: [0.72, 0, -0.72], soft: 1.15, brakes: true }
];
export const trailerKind = (id: unknown): TrailerKind | null => TRAILERS.find((t) => t.id === id) ?? null;
/** 1 = holds sideways slopes and quick bends like the first one */
export const steady = (t: TrailerKind): number => (t.half / t.high) / (0.92 / 1.05);
