import type { VehicleId } from '../vehicles/specs';
import type { WreckNetState } from './remoteWreck';
import type { TrailerNetState } from '../game/trailer';

export type MpConnectionStatus = 'offline' | 'connecting' | 'connected';

export const FLAG_BRAKE = 1;
export const FLAG_REVERSE = 2;
export const FLAG_LIGHTS = 4;
export const FLAG_WINCH = 8;

export interface PeerProfile {
  id: string;
  name: string;
  vehicleId: VehicleId;
  color: string;
  slot: number;
  /** radio channel */
  radio?: number;
  /** Waits for the founder to start */
  ready?: boolean;
}

export interface VehicleNetState {
  /** World position [x, y, z] */
  p: [number, number, number];
  /** Quaternion [x, y, z, w] */
  q: [number, number, number, number];
  /** Linear velocity [vx, vy, vz] */
  v: [number, number, number];
  /** Chassis-local wheel hub Y offsets [FL, FR, RL, RR] */
  h: [number, number, number, number];
  /** Front steering angle (rad) */
  st: number;
  /** Wheel spin angles [FL, FR, RL, RR] (rad) */
  sp: [number, number, number, number];
  /** Tire mud coating [FL, FR, RL, RR] (0..1) */
  mc: [number, number, number, number];
  /** Mud on the body (0..1); older clients do not send it, their tyres tell then */
  bd?: number;
  /** Tire radial deflection [FL, FR, RL, RR] (m) */
  df: [number, number, number, number];
  /** Depth of the hole under each wheel (m), -1 while the wheel is in the air; older clients do not send it */
  rd?: [number, number, number, number];
  /** Tire pressure (PSI) */
  psi: number;
  /** Bitmask: FLAG_BRAKE | FLAG_REVERSE | FLAG_LIGHTS | FLAG_WINCH */
  fl: number;
  /** Optional active winch anchor world coords [x, y, z] */
  wa?: [number, number, number];
  /** Broken half shafts, bit i = wheel i */
  ax?: number;
  /** Fitted parts, bit by bit (see game/upgrades.ts), and goods in the bed */
  up?: number;
  /** How the truck looks, one letter per place (see game/style.ts) */
  lk?: string;
  cg?: string;
  /** The stranded truck of a rescue job */
  wr?: WreckNetState;
  /** Loaded trailer behind the truck */
  tl?: TrailerNetState;
  /** On the low loader of a friend, and whom the owner of one asks to come up or down (see game/carry.ts) */
  on?: [string, number, number];
  ld?: string;
  /** Helicopter that carries the truck: x, y, z, yaw, pitch, metres of rope, 1 = the truck hangs on it */
  he?: [number, number, number, number, number, number, number];
  /** Forest course: metres done, seconds, 1 when finished */
  tr?: [number, number, number];
  /** Herds this player is nearest to (see game/fauna.ts) */
  an?: string;
  /** Whom this player is watching from the finish */
  wt?: string;
}

export interface PeerWithState extends PeerProfile {
  state?: VehicleNetState;
}

export interface RoomSummary {
  code: string;
  count: number;
  max: number;
  map: string | null;
  /** Name of the founder */
  host: string;
}

export interface RoomJob {
  id: string;
  kind: 'haul' | 'rescue';
  /** So many people with one load each, follows who is there; 0 = any number */
  crew: number;
  by: string;
  /** Loads: all, delivered, and who has one on board */
  need: number;
  done: number;
  carry: string[];
  members: string[];
  /** Members who have brought theirs */
  gave: string[];
  /** Carriers whom somebody went back for */
  met?: string[];
  /** Places left */
  open: number;
  /** The repair its goods are for */
  aim?: string;
  /** Whose game moves the stranded truck, and whether it is on the rope */
  owner: string | null;
  tow: boolean;
}

/** The jobs of the room as the server keeps them */
export interface RoomWork {
  map: string | null;
  day: string;
  /** How often each slot of the list has been worked off */
  gens: Record<string, number>;
  /** Loads brought to the repairs of a region */
  built?: Record<string, number>;
  drivers: number;
  jobs: RoomJob[];
}

export interface ChatMessage {
  id: string;
  name: string;
  text: string;
  ts: number;
  system?: boolean;
}

export type HookEnd = 'front' | 'rear';
export type WinchMode = 'reel_in' | 'tether' | 'spool_out';
export type WinchTargetKind = 'world' | 'peer';

export interface RoomWinchLink {
  linkId: string;
  ownerId: string;
  ownerName: string;
  ownerHook: HookEnd;
  targetKind: WinchTargetKind;
  targetId: string;
  targetName?: string;
  targetHook?: HookEnd;
  targetPos?: [number, number, number];
  mode: WinchMode;
  restLength: number;
}
