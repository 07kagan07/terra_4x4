export interface SosMember { id: string; here: boolean; got: boolean; gave: boolean; away: boolean }
/** x, z, heading of the road, half its width, side of the root */
export type SosTree = [number, number, number, number, number];
/** The turn of events once it has happened: tree = one more tree behind them, worse = the patient of `id` needs a stop, walk = one is on foot at x, z; ok = done with */
export interface SosTwist { k: 'tree' | 'worse' | 'walk'; x?: number; z?: number; id?: string; ok: boolean }
export interface SosState { id: number; to: string; phase: 'call' | 'road'; n: number; trees: SosTree[]; ang: number[]; /** ms until it goes on without those who are not there */ wait: number; crew: SosMember[]; tw?: SosTwist | null }
export const OPEN: number;
export interface SosRoom { hostId: string; peers: Map<string, SosClient>; sos: unknown; work?: { jobs: { size: number } } }
export interface SosClient { id: string; key?: string | null; driving: boolean; lastState?: unknown }
export function sosView(room: SosRoom): SosState | null;
export function onSos(room: SosRoom, client: SosClient, msg: Record<string, unknown>, say: (m: Record<string, unknown>) => void): void;
export function sosJoined(room: SosRoom, client: SosClient, say: (m: Record<string, unknown>) => void): void;
export function sosLeft(room: SosRoom, client: SosClient, say: (m: Record<string, unknown>) => void): void;
