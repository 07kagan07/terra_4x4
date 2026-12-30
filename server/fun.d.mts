export interface Storm { id: number; /** Server clock (ms): when it comes and when it is over */ at: number; end: number; kind: 'kar' | 'yagmur'; /** The weather before it */ sky: string; now: number }
export interface Dare { id: number; by: string; from: string | null; phase: 'ask' | 'vote' | 'run'; x: number; z: number; left: number; ask: string[]; votes: Array<[string, boolean]> }
export interface FunRoom { hostId: string; peers: Map<string, unknown>; fun: unknown; work?: unknown; sos?: unknown }
export function newFun(): unknown;
export function funStats(room: FunRoom, client: unknown, old: number[] | undefined, n: number[], say: (m: Record<string, unknown>) => void): void;
export function onFun(room: FunRoom, client: unknown, msg: Record<string, unknown>, say: (m: Record<string, unknown>) => void): void;
