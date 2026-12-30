export type QuestKind = 'minibus' | 'ambulans' | 'kuvoz' | 'ev' | 'frensiz' | 'dugun' | 'haydar' | 'cay' | 'cark' | 'heli' | 'anahtar';
export interface QuestMan { id: string; role: number; got: boolean; gave: boolean; away: boolean }
export interface QuestState {
  id: number; k: QuestKind; seed: number; x: number; z: number; site: Record<string, unknown>; step: number; v: number[];
  /** Whose game reckons what rolls */
  own: string | null; done: boolean;
  /** Metres along its way, speed, server clock */
  runs: [number, number, number] | null;
  now: number; /** Server clock when this step began */ at: number; n: number; crew: QuestMan[];
}
export const QUESTS: Record<QuestKind, { steps: number; all?: boolean }>;
export interface QuestRoom { hostId: string; peers: Map<string, unknown>; quest: unknown; sos?: unknown; work?: unknown }
export function questView(room: QuestRoom): QuestState | null;
export function onQuest(room: QuestRoom, client: unknown, msg: Record<string, unknown>, say: (m: Record<string, unknown>) => void): void;
export function questJoined(room: QuestRoom, client: unknown, say: (m: Record<string, unknown>) => void): void;
export function questLeft(room: QuestRoom, client: unknown, say: (m: Record<string, unknown>) => void): void;
