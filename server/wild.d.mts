interface Base { id: number; x: number; z: number; /** Server clock (ms) */ now: number }
/** px, pz = where it lies now; off = side it rolled down to */
export interface RockEvent extends Base { k: 'rock'; h: number; hw: number; side: 1 | -1; px: number; pz: number; off: number }
export interface FloodEvent extends Base { k: 'flood'; /** Server clock (ms) at which it begins to rise */ at: number }
/** p = weak places [x, z, radius], v = how far each has given way, holes = [x, z, place] */
export interface IceEvent extends Base { k: 'ice'; p: Array<[number, number, number]>; v: number[]; holes: Array<[number, number, number]> }
/** c = middle of the search, t = where to bring them, by = who has them on board */
export interface LostEvent extends Base { k: 'lost'; cx: number; cz: number; tx: number; tz: number; who: number; to: string; by: string | null }
export type WildEvent = RockEvent | FloodEvent | IceEvent | LostEvent;
export const RISE: number;
export const HIGH: number;
export const FALL: number;
export const EDGE: number;
export interface WildRoom { hostId: string; peers: Map<string, unknown>; wild: unknown; sos?: unknown; fun?: unknown }
export function newWild(): unknown;
export function wildView(room: WildRoom): WildEvent | null;
export function endWild(room: WildRoom, say: (m: Record<string, unknown>) => void, rest?: number): void;
export function onWild(room: WildRoom, client: unknown, msg: Record<string, unknown>, say: (m: Record<string, unknown>) => void): void;
export function wildLeft(room: WildRoom, client: unknown, say: (m: Record<string, unknown>) => void): void;
