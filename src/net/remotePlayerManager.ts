import * as THREE from 'three';
import { VEHICLE_SPECS, VehicleId } from '../vehicles/specs';
import {
  createVehicleVisual,
  RemoteVehicleVisualPose,
  VehicleVisualRig
} from '../vehicles/vehicleModels';
import { RemoteVehicleCollider } from '../physics/vehiclePhysics';
import { repeatsOf, treadOf } from '../vehicles/treads';
import { WheelSoilStamp } from '../physics/soilDeformationTypes';
import { BELLY, Helicopter, RING, slingPoints, type HeliPose } from '../vehicles/helicopter';
import { FarTracks } from './farTracks';
import { TrackHistory } from './trackHistory';
import { WinchAnchor } from '../world/testBenchTerrain';
import type { Watched } from '../ui/spectator';
import { FriendLamps } from '../render/friendLamps';
import { lampReach } from '../game/upgrades';
import { cargoKind, partSet, TruckExtras, type CargoId } from '../game/cargo';
import { RemoteTrailer } from '../game/trailer';
import { rideOf, seatOn, type RideNetState } from '../game/carry';
import { trailerKind } from '../game/vans';
import { Duck } from '../game/duck';
import { cleanStyle, sizeBits, TYRE_GROWTH } from '../game/style';
import type { Actor } from '../game/replay';
import type { GameWorld } from '../world/worldTypes';
import { RemoteWreck, type WreckNetState } from './remoteWreck';
import { SOIL_PATCH_BOUNDS } from '../world/deformableSoil';
import {
  FLAG_BRAKE,
  FLAG_LIGHTS,
  FLAG_REVERSE,
  HookEnd,
  PeerProfile,
  PeerWithState,
  VehicleNetState
} from './multiplayerTypes';

export interface PeerHookAnchorMeta {
  anchor: WinchAnchor;
  peerId: string;
  peerName: string;
  hookEnd: HookEnd;
  color: string;
}

export interface RemotePeerSummary {
  id: string;
  name: string;
  vehicleId: VehicleId;
  color: string;
  slot: number;
  distanceM: number;
  /** On the map already, not still choosing a vehicle */
  driving: boolean;
  /** bit i = half shaft of wheel i is broken */
  axles: number;
}

interface NetSnapshot {
  recvMs: number;
  state: VehicleNetState;
}

interface RemotePeerEntry {
  profile: PeerProfile;
  visual: VehicleVisualRig;
  nameplate: THREE.Sprite;
  nameplateCanvas: HTMLCanvasElement;
  nameplateTex: THREE.CanvasTexture;
  nameplateMat: THREE.SpriteMaterial;
  frontAnchor: WinchAnchor;
  rearAnchor: WinchAnchor;
  frontMeta: PeerHookAnchorMeta;
  rearMeta: PeerHookAnchorMeta;
  snapshots: NetSnapshot[];
  pose: RemoteVehicleVisualPose;
  velocity: THREE.Vector3;
  hasPose: boolean;
  hornTimer: number;
  prevWheelX: [number, number, number, number];
  prevWheelZ: [number, number, number, number];
  hasWheelStamp: [boolean, boolean, boolean, boolean];
  /** Depth of the last stamp of each wheel (m) */
  prevDepth: [number, number, number, number];
  lastGroundX: number;
  lastGroundZ: number;
  lastGroundY: number;
  collider: RemoteVehicleCollider;
  axles: number;
  extras: TruckExtras;
  duck?: Duck;
  wreck?: RemoteWreck;
  trailer?: RemoteTrailer;
  heli?: { model: Helicopter; pose: HeliPose; ring: THREE.Vector3; corners: THREE.Vector3[] };
}

const INTERP_DELAY_MS = 100;
const MAX_EXTRAP_SEC = 0.12;
const MAX_SNAPSHOTS = 12;
const TWO_PI = Math.PI * 2;

function wrapAnglePi(a: number): number {
  let r = (a + Math.PI) % TWO_PI;
  if (r < 0) r += TWO_PI;
  return r - Math.PI;
}

function lerpSpinAngle(prev: number, curr: number, alpha: number): number {
  const diff = curr - prev;
  if (Math.abs(diff) > Math.PI * 1.5) {
    return prev + wrapAnglePi(diff) * alpha;
  }
  return prev + diff * alpha;
}

function drawNameplate(
  canvas: HTMLCanvasElement,
  profile: PeerProfile,
  honking: boolean,
  axles = 0
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  // Dark rounded pill background
  const padX = 12;
  const padY = 8;
  const rw = W - padX * 2;
  const rh = H - padY * 2;
  const r = 16;

  ctx.fillStyle = honking ? 'rgba(245, 130, 31, 0.94)' : 'rgba(11, 16, 23, 0.84)';
  ctx.strokeStyle = honking ? '#fde047' : 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(padX + r, padY);
  ctx.lineTo(padX + rw - r, padY);
  ctx.quadraticCurveTo(padX + rw, padY, padX + rw, padY + r);
  ctx.lineTo(padX + rw, padY + rh - r);
  ctx.quadraticCurveTo(padX + rw, padY + rh, padX + rw - r, padY + rh);
  ctx.lineTo(padX + r, padY + rh);
  ctx.quadraticCurveTo(padX, padY + rh, padX, padY + rh - r);
  ctx.lineTo(padX, padY + r);
  ctx.quadraticCurveTo(padX, padY, padX + r, padY);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Player vehicle color dot
  ctx.fillStyle = profile.color;
  ctx.beginPath();
  ctx.arc(34, H * 0.5, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Player name
  ctx.fillStyle = honking ? '#0b0f14' : '#f8fafc';
  ctx.font = 'bold 21px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const label = honking ? `📯 ${profile.name}` : profile.name;
  ctx.fillText(label.slice(0, 18), 52, H * 0.5 - 7);

  // Vehicle badge subline
  ctx.fillStyle = honking ? '#1e293b' : '#94a3b8';
  ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
  const vehBadge = VEHICLE_SPECS[profile.vehicleId].shortName.toUpperCase();
  if (axles && !honking) ctx.fillStyle = '#f87171';
  ctx.fillText(axles ? `🔧 AKS KIRIK • ${vehBadge}` : vehBadge, 52, H * 0.5 + 12);
}

export class RemotePlayerManager {
  /** A player's half shaft broke (added != 0) or all are whole again. */
  onAxles: ((name: string, broken: number, added: number, distanceM: number) => void) | null = null;
  private readonly peers = new Map<string, RemotePeerEntry>();
  private readonly colliders: RemoteVehicleCollider[] = [];
  private readonly winchAnchors: WinchAnchor[] = [];
  private readonly peerHookAnchors: PeerHookAnchorMeta[] = [];

  // Pre-allocated scratch objects (zero per-frame GC)
  private readonly _qA = new THREE.Quaternion();
  private readonly _qB = new THREE.Quaternion();
  private readonly _wheelLocal = new THREE.Vector3();
  private readonly _wheelWorld = new THREE.Vector3();
  private readonly _fwd = new THREE.Vector3();
  private readonly _hookWorld = new THREE.Vector3();
  private readonly _stamp: WheelSoilStamp = {
    x: 0,
    z: 0,
    prevX: 0,
    prevZ: 0,
    fwdX: 0,
    fwdZ: 1,
    tireWidthM: 0.28,
    normalLoadN: 5400,
    sinkageM: 0.04,
    slipRatio: 0.12,
    wheelSpeedMs: 1.5,
    spinAngle: 0,
    surface: 'mud',
    mudCoat: 0,
    dt: 0.05
  };

  /** Tracks of friends in places where the ground is not kept in detail yet */
  private readonly farTracks = new FarTracks();

  constructor(
    private readonly scene: THREE.Scene,
    private world: GameWorld
  ) {
    this.lamps = new FriendLamps(scene);
  }

  private readonly lamps: FriendLamps;

  /** All tracks were wiped away */
  clearTracks(): void { this.farTracks.clear(); this.history.clear(); }

  /** All holes dug on this map since one came, for those who come later */
  readonly history = new TrackHistory();

  /** Holes that were dug before one came */
  takeTracks(data: string): void {
    if (!this.world.holdsTracks) return;
    TrackHistory.unpack(data, this._stamp, (s) => {
      this.history.put(s.x, s.z, s.prevX, s.prevZ, s.fwdX, s.fwdZ, s.sinkageM, s.tireWidthM, s.mudCoat, s.tread);
      this.farTracks.add(s);
      this.world.markTrack?.(s);
    });
  }

  setWorld(world: GameWorld): void {
    if (world !== this.world) {
      this.clearTracks();
      for (const e of this.peers.values()) { e.wreck?.dispose(); e.wreck = undefined; e.trailer?.dispose(); e.trailer = undefined; }
    }
    this.world = world;
    for (const entry of this.peers.values()) {
      entry.lastGroundX = -9999;
      entry.lastGroundZ = -9999;
      entry.hasWheelStamp = [false, false, false, false];
    }
  }

  getCount(): number {
    return this.peers.size;
  }

  addOrUpdatePeer(profile: PeerProfile, initialState?: VehicleNetState): void {
    const existing = this.peers.get(profile.id);
    if (existing) {
      const vehChanged = existing.profile.vehicleId !== profile.vehicleId;
      const colorChanged = existing.profile.color !== profile.color;
      const nameChanged = existing.profile.name !== profile.name;
      existing.profile = { ...profile };

      if (vehChanged) {
        existing.visual.dispose();
        this.scene.remove(existing.visual.root);
        const newSpec = VEHICLE_SPECS[profile.vehicleId];
        existing.visual = createVehicleVisual(newSpec, profile.color, { disableSpotLights: true, isRemote: true });
        this.scene.add(existing.visual.root);
        existing.duck = undefined;
        existing.extras = new TruckExtras(existing.visual.bodyGroup, profile.vehicleId, existing.visual);
        existing.collider.halfLength = newSpec.length * 0.5;
        existing.collider.halfWidth = newSpec.width * 0.5;
      } else if (colorChanged) {
        existing.visual.setColor(profile.color);
      }

      if (vehChanged || colorChanged || nameChanged) {
        drawNameplate(existing.nameplateCanvas, existing.profile, existing.hornTimer > 0, existing.axles);
        existing.nameplateTex.needsUpdate = true;
        existing.frontMeta.peerName = existing.profile.name;
        existing.frontMeta.color = existing.profile.color;
        existing.rearMeta.peerName = existing.profile.name;
        existing.rearMeta.color = existing.profile.color;
      }

      if (initialState) {
        this.pushState(profile.id, initialState);
      }
      return;
    }

    const spec = VEHICLE_SPECS[profile.vehicleId];
    const visual = createVehicleVisual(spec, profile.color, { disableSpotLights: true, isRemote: true });
    this.scene.add(visual.root);

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    drawNameplate(canvas, profile, false);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: true,
      depthWrite: false
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(2.35, 0.59, 1);
    this.scene.add(sprite);

    const frontAnchor: WinchAnchor = {
      id: `player:${profile.id}:front`,
      position: new THREE.Vector3(0, -100, 0),
      kind: 'post'
    };
    const rearAnchor: WinchAnchor = {
      id: `player:${profile.id}:rear`,
      position: new THREE.Vector3(0, -100, 0),
      kind: 'post'
    };
    const frontMeta: PeerHookAnchorMeta = {
      anchor: frontAnchor,
      peerId: profile.id,
      peerName: profile.name,
      hookEnd: 'front',
      color: profile.color
    };
    const rearMeta: PeerHookAnchorMeta = {
      anchor: rearAnchor,
      peerId: profile.id,
      peerName: profile.name,
      hookEnd: 'rear',
      color: profile.color
    };

    const position = new THREE.Vector3(0, -100, 0);
    const quaternion = new THREE.Quaternion();
    const velocity = new THREE.Vector3();

    const entry: RemotePeerEntry = {
      profile: { ...profile },
      visual,
      nameplate: sprite,
      nameplateCanvas: canvas,
      nameplateTex: tex,
      nameplateMat: mat,
      frontAnchor,
      rearAnchor,
      frontMeta,
      rearMeta,
      snapshots: [],
      pose: {
        position,
        quaternion,
        hubLocalY: [-0.39, -0.39, -0.39, -0.39],
        steerAngle: 0,
        spinAngle: [0, 0, 0, 0],
        mudCoat: [0, 0, 0, 0],
        tireDeflection: [0.02, 0.02, 0.02, 0.02],
        tirePsi: 22,
        braking: false,
        inReverse: false,
        lightsOn: false,
        groundY: 0,
        driveshaftAngle: 0
      },
      velocity,
      hasPose: false,
      hornTimer: 0,
      prevWheelX: [0, 0, 0, 0],
      prevWheelZ: [0, 0, 0, 0],
      hasWheelStamp: [false, false, false, false],
      prevDepth: [0, 0, 0, 0],
      lastGroundX: -9999,
      lastGroundZ: -9999,
      lastGroundY: 0,
      collider: {
        id: profile.id,
        position,
        quaternion,
        velocity,
        halfLength: spec.length * 0.5,
        halfWidth: spec.width * 0.5
      },
      axles: 0,
      extras: new TruckExtras(visual.bodyGroup, profile.vehicleId, visual)
    };

    // Hide visual until first valid state arrives
    visual.root.visible = false;
    sprite.visible = false;

    this.peers.set(profile.id, entry);
    if (initialState) {
      this.pushState(profile.id, initialState);
    }
  }

  replaceAllPeers(peers: PeerWithState[]): void {
    this.clearAll();
    for (const p of peers) {
      this.addOrUpdatePeer(p, p.state);
    }
  }

  pushState(id: string, state: VehicleNetState): void {
    const entry = this.peers.get(id);
    if (!entry) return;
    const recvMs = performance.now();
    entry.snapshots.push({ recvMs, state });
    if (entry.snapshots.length > MAX_SNAPSHOTS) {
      entry.snapshots.shift();
    }
  }

  removePeer(id: string): void {
    const entry = this.peers.get(id);
    if (!entry) return;
    entry.visual.dispose();
    this.scene.remove(entry.visual.root);

    entry.nameplateTex.dispose();
    entry.nameplateMat.dispose();
    this.scene.remove(entry.nameplate);
    entry.wreck?.dispose();
    entry.trailer?.dispose();
    entry.heli?.model.dispose();

    this.peers.delete(id);
  }

  clearAll(): void {
    for (const id of Array.from(this.peers.keys())) {
      this.removePeer(id);
    }
    this.colliders.length = 0;
    this.winchAnchors.length = 0;
    this.peerHookAnchors.length = 0;
  }

  triggerHornEffect(id: string): void {
    const entry = this.peers.get(id);
    if (!entry) return;
    entry.hornTimer = 0.55;
    drawNameplate(entry.nameplateCanvas, entry.profile, true, entry.axles);
    entry.nameplateTex.needsUpdate = true;
  }

  getColliders(): ReadonlyArray<RemoteVehicleCollider> {
    return this.colliders;
  }

  getWinchAnchors(): ReadonlyArray<WinchAnchor> {
    return this.winchAnchors;
  }

  getPeerHookAnchors(): ReadonlyArray<PeerHookAnchorMeta> {
    return this.peerHookAnchors;
  }

  getPeerHookPosAndVel(
    peerId: string,
    hookEnd: HookEnd,
    outPos: THREE.Vector3,
    outVel: THREE.Vector3
  ): boolean {
    const entry = this.peers.get(peerId);
    if (!entry || !entry.hasPose) return false;
    const anchor = hookEnd === 'rear' ? entry.rearAnchor : entry.frontAnchor;
    outPos.copy(anchor.position);
    outVel.copy(entry.velocity);
    return true;
  }

  /** Newest report of the stranded truck this player looks after */
  getWreck(peerId: string): WreckNetState | null {
    const s = this.peers.get(peerId)?.snapshots;
    return s?.length ? RemoteWreck.valid(s[s.length - 1].state.wr) : null;
  }

  /** Speed of the stranded truck a player looks after, null if there is none */
  wreckVelocity(peerId: string): THREE.Vector3 | null { return this.peers.get(peerId)?.wreck?.collider.velocity ?? null; }

  getWreckHook(peerId: string, end: HookEnd, out: THREE.Vector3): boolean {
    const w = this.peers.get(peerId)?.wreck;
    if (w) w.hook(end, out);
    return w !== undefined;
  }

  /** The trailer of a friend: where its rope is tied, and how fast it goes */
  getTrailer(peerId: string): { tail: THREE.Vector3; v: THREE.Vector3 } | null { const t = this.peers.get(peerId)?.trailer; return t ? { tail: t.tail.position, v: t.collider.velocity } : null; }

  /** Everything about trucks on trailers that the friends report */
  riders(): Array<{ id: string; name: string; ride: RideNetState | null; ask: string; trailer: RemoteTrailer | null; pos: THREE.Vector3; speed: number; vehicle: VehicleId }> {
    const out = [];
    for (const [id, e] of this.peers) {
      const s = e.snapshots[e.snapshots.length - 1]?.state;
      if (s && e.hasPose) out.push({ id, name: e.profile.name, ride: rideOf(s.on), ask: typeof s.ld === 'string' ? s.ld : '', trailer: e.trailer ?? null, pos: e.pose.position, speed: e.velocity.length(), vehicle: e.profile.vehicleId });
    }
    return out;
  }
  /** Trucks on a trailer are drawn where that trailer is drawn, not where their own game saw it a moment ago */
  seat(localId: string | null, own: { root: THREE.Object3D; kind: { id: string } } | null): void {
    for (const e of this.peers.values()) {
      const ride = rideOf(e.snapshots[e.snapshots.length - 1]?.state.on);
      if (!ride || ride[1] !== 1 || !e.hasPose) continue;
      const t = ride[0] === localId ? own : this.peers.get(ride[0])?.trailer, kind = t && trailerKind(t.kind.id);
      if (!t || !kind) continue;
      seatOn(t.root, kind, VEHICLE_SPECS[e.profile.vehicleId], ride[2] === 1, e.pose.position, e.pose.quaternion);
      e.visual.syncFromRemotePose(e.pose);
      e.nameplate.position.set(e.pose.position.x, e.pose.position.y + 1.78, e.pose.position.z);
      // Right behind one's own truck it would hide the road
      if (ride[0] === localId) e.nameplate.scale.set(0.001, 0.001, 1);
    }
  }

  /** Whoever carries the duck of shame */
  duckOn: string | null = null;

  /** During a replay the trucks that really stand there are out of the picture */
  show(on: boolean): void {
    for (const e of this.peers.values()) {
      e.visual.root.visible = e.nameplate.visible = on && e.hasPose;
      if (e.trailer) e.trailer.root.visible = on;
      if (e.wreck) e.wreck.root.visible = on;
      if (e.heli) e.heli.model.root.visible = on;
    }
  }

  /** All trucks as they are drawn right now, for the replay */
  actors(): Actor[] {
    const out: Actor[] = [], three = (v: THREE.Vector3): number[] => [v.x, v.y, v.z];
    for (const { profile: o, pose: p, hasPose, snapshots, wreck } of this.peers.values()) {
      if (!hasPose) continue;
      const s = snapshots[snapshots.length - 1].state;
      out.push({ id: o.id, name: o.name, v: o.vehicleId, color: o.color, p: three(p.position), q: p.quaternion.toArray(), h: [...p.hubLocalY], sp: [...p.spinAngle], mc: [...p.mudCoat], bd: p.bodyDirt, st: p.steerAngle, psi: p.tirePsi, brake: p.braking, rev: p.inReverse, lights: p.lightsOn, axles: p.brokenAxles ?? 0, cargo: s.cg ?? null, parts: Number(s.up) || 0, look: this.lookOf(o.id, s.lk), trailer: s.tl ? [...s.tl] : null });
      if (wreck) out.push(wreck.actor(o.id));
    }
    return out;
  }

  getPeerName(peerId: string): string | null {
    const entry = this.peers.get(peerId);
    return entry ? entry.profile.name : null;
  }

  /** On its side or roof */
  isLying(id: string): boolean {
    const e = this.peers.get(id);
    return !!e?.hasPose && this._fwd.set(0, 1, 0).applyQuaternion(e.pose.quaternion).y < 0.72;
  }

  getPeerPosition(id: string): { x: number; y: number; z: number; headingRad: number } | null {
    const entry = this.peers.get(id);
    if (!entry || !entry.hasPose) return null;
    this._fwd.set(0, 0, 1).applyQuaternion(entry.pose.quaternion);
    return {
      x: entry.pose.position.x,
      y: entry.pose.position.y,
      z: entry.pose.position.z,
      headingRad: Math.atan2(this._fwd.x, this._fwd.z)
    };
  }

  /** Standings on the forest course as the others report them */
  getTrailRivals(): Array<{ name: string; color: string; s: number; time: number; done: boolean }> {
    const out = [];
    for (const { profile, snapshots } of this.peers.values()) {
      const tr = snapshots[snapshots.length - 1]?.state.tr;
      if (Array.isArray(tr) && tr.length === 3 && tr.every(Number.isFinite)) out.push({ name: profile.name, color: profile.color, s: tr[0], time: tr[1], done: tr[2] === 1 });
    }
    return out;
  }

  /** The friends one can ride along with; places and speeds are the live objects */
  watchable(): Watched[] {
    const out: Watched[] = [];
    for (const [id, e] of this.peers) {
      if (!e.hasPose) continue;
      const tr = e.snapshots[e.snapshots.length - 1]?.state.tr, ok = Array.isArray(tr) && tr.length === 3 && tr.every(Number.isFinite);
      out.push({ id, name: e.profile.name, color: e.profile.color, position: e.pose.position, quaternion: e.pose.quaternion, velocity: e.velocity, run: ok ? { s: tr[0], time: tr[1], done: tr[2] === 1 } : null });
    }
    return out;
  }
  watching: string | null = null;
  /** Who is watching this player */
  watchersOf(id: string): string[] {
    const out: string[] = [];
    for (const e of this.peers.values()) if (e.snapshots[e.snapshots.length - 1]?.state.wt === id) out.push(e.profile.name);
    return out;
  }

  /** Colour of the next broken-down vehicle that a friend's game moves */
  wreckPaint = '#b9a13a';
  /** Where a truck is drawn; the objects are the live ones */
  getPose(id: string): { position: THREE.Vector3; quaternion: THREE.Quaternion } | null { const e = this.peers.get(id); return e?.hasPose ? e.pose : null; }
  truckOf(id: string): { vehicle: VehicleId; color: string; own: ReturnType<typeof partSet>; look: string } | null {
    const e = this.peers.get(id);
    return e ? { vehicle: e.profile.vehicleId, color: e.profile.color, own: partSet(Number(e.snapshots[e.snapshots.length - 1]?.state.up) || 0), look: this.lookOf(id, e.snapshots[e.snapshots.length - 1]?.state.lk) } : null;
  }
  /** Every truck of the room wherever it is, with its speed */
  trucks(tell: (at: THREE.Vector3, q: THREE.Quaternion, v: ArrayLike<number>) => void): void { for (const e of this.peers.values()) if (e.hasPose) tell(e.pose.position, e.pose.quaternion, e.snapshots[e.snapshots.length - 1]?.state.v ?? [0, 0, 0]); }
  /** What the others tell about the wild animals next to them */
  herds(tell: (id: string, text: unknown, at: THREE.Vector3) => void): void { for (const [id, e] of this.peers) if (e.hasPose) tell(id, e.snapshots[e.snapshots.length - 1]?.state.an, e.pose.position); }
  /** Checked once, when it changes */
  private readonly looks = new Map<string, { raw: unknown; clean: string }>();
  private lookOf(id: string, raw: unknown): string {
    let l = this.looks.get(id);
    if (!l || l.raw !== raw) this.looks.set(id, (l = { raw, clean: cleanStyle(raw) }));
    return l.clean;
  }
  /** The broken-down truck that a friend's game moves, as it is drawn here */
  wreckSeen(id: string): { root: THREE.Object3D; x: number; z: number; heading: number; v: number } | null {
    const w = this.peers.get(id)?.wreck;
    if (!w) return null;
    const c = w.collider, f = this._fwd.set(0, 0, 1).applyQuaternion(c.quaternion);
    return { root: w.body, x: c.position.x, z: c.position.z, heading: Math.atan2(f.x, f.z), v: c.velocity.length() };
  }

  getPeerSummaries(localPos: THREE.Vector3): RemotePeerSummary[] {
    const out: RemotePeerSummary[] = [];
    for (const entry of this.peers.values()) {
      const dist = entry.hasPose ? entry.pose.position.distanceTo(localPos) : 0;
      out.push({
        id: entry.profile.id,
        name: entry.profile.name,
        vehicleId: entry.profile.vehicleId,
        color: entry.profile.color,
        slot: entry.profile.slot,
        distanceM: Math.round(dist),
        driving: entry.hasPose,
        axles: entry.axles
      });
    }
    return out;
  }

  /** Goods too heavy for the bed of a friend's truck */
  private updateTrailer(entry: RemotePeerEntry, dt: number): void {
    const t = RemoteTrailer.valid(entry.snapshots[entry.snapshots.length - 1].state.tl);
    if (entry.trailer && (!t || entry.trailer.look !== RemoteTrailer.look(t))) { entry.trailer.dispose(); entry.trailer = undefined; }
    if (!t) return;
    entry.trailer ??= new RemoteTrailer(this.scene, entry.profile.id, t, this.world);
    entry.trailer.update(dt, t, entry.rearAnchor.position, entry.pose.braking);
    this.colliders.push(entry.trailer.collider);
  }

  /** Straight from the newest message: a wreck stands still or creeps behind a rope */
  private updateWreck(entry: RemotePeerEntry, dt: number, camera: THREE.Camera): void {
    const w = RemoteWreck.valid(entry.snapshots[entry.snapshots.length - 1].state.wr);
    if (entry.wreck && entry.wreck.vehicle !== w?.[0]) {
      entry.wreck.dispose();
      entry.wreck = undefined;
    }
    if (!w) return;
    entry.wreck ??= new RemoteWreck(this.scene, entry.profile.id, w[0], this.world, this.wreckPaint);
    entry.wreck.update(dt, w, this.world, camera);
    this.colliders.push(entry.wreck.collider);
  }

  /** The helicopter that carries a friend's truck */
  private updateHeli(entry: RemotePeerEntry, a: VehicleNetState, b: VehicleNetState, alpha: number, dt: number): void {
    const ok = (h: unknown): h is number[] => Array.isArray(h) && h.length === 7 && h.every(Number.isFinite);
    const A = ok(a.he) ? a.he : b.he, B = ok(b.he) ? b.he : a.he;
    if (!ok(A) || !ok(B)) { entry.heli?.model.dispose(); entry.heli = undefined; return; }
    const h = (entry.heli ??= { model: new Helicopter(this.scene), pose: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, rope: 0 }, ring: new THREE.Vector3(), corners: [0, 1, 2, 3].map(() => new THREE.Vector3()) });
    const mix = (i: number): number => A[i] + (B[i] - A[i]) * alpha, p = h.pose;
    p.x = mix(0); p.y = mix(1); p.z = mix(2); p.yaw = A[3] + wrapAnglePi(B[3] - A[3]) * alpha; p.pitch = mix(4); p.rope = mix(5);
    const on = (alpha < 0.5 ? A : B)[6] === 1, { position, quaternion } = entry.pose;
    if (on) h.ring.set(0, RING, 0).applyQuaternion(quaternion).add(position);
    else h.ring.set(p.x, p.y - BELLY - p.rope, p.z);
    h.model.update(dt, p, h.ring, on ? slingPoints(VEHICLE_SPECS[entry.profile.vehicleId], position, quaternion, h.corners) : null);
  }
  /** Nearest helicopter of a friend, for the ear (m) */
  heliDistance(from: THREE.Vector3): number {
    let d = Infinity;
    for (const { heli } of this.peers.values()) if (heli) d = Math.min(d, Math.hypot(heli.pose.x - from.x, heli.pose.y - from.y, heli.pose.z - from.z));
    return d;
  }

  /** One wheel of a friend into the ground */
  private press(st: WheelSoilStamp): void {
    st.normalLoadN = 5400;
    st.slipRatio = st.sinkageM > 0.01 ? 0.24 : 0.05;
    st.wheelSpeedMs = 2;
    st.surface = 'mud';
    st.dt = 0.05;
    this.world.stampWheelSoil!(st);
  }

  update(dt: number, camera: THREE.Camera, localPos: THREE.Vector3): void {
    if (this.world.holdsTracks) this.farTracks.replay(localPos.x, localPos.z, this._stamp, (x, z) => this.world.holdsTracks!(x, z), (s) => this.press(s));
    const now = performance.now();
    const targetTime = now - INTERP_DELAY_MS;
    this.colliders.length = 0;
    this.winchAnchors.length = 0;
    this.peerHookAnchors.length = 0;
    this.lamps.begin();

    for (const entry of this.peers.values()) {
      const snaps = entry.snapshots;
      if (snaps.length === 0) continue;
      this.updateWreck(entry, dt, camera);

      if (!entry.hasPose) {
        entry.hasPose = true;
        entry.visual.root.visible = true;
        entry.nameplate.visible = true;
      }

      // Find bracketing snapshots around targetTime
      let sA = snaps[0];
      let sB = snaps[snaps.length - 1];
      let alpha = 1;
      let extrapSec = 0;

      if (targetTime <= snaps[0].recvMs) {
        sA = snaps[0];
        sB = snaps[0];
        alpha = 0;
      } else if (targetTime >= snaps[snaps.length - 1].recvMs) {
        sA = snaps[snaps.length - 1];
        sB = sA;
        alpha = 1;
        extrapSec = Math.min(MAX_EXTRAP_SEC, (targetTime - sA.recvMs) * 0.001);
      } else {
        for (let i = 0; i < snaps.length - 1; i++) {
          if (snaps[i].recvMs <= targetTime && snaps[i + 1].recvMs >= targetTime) {
            sA = snaps[i];
            sB = snaps[i + 1];
            const span = Math.max(1, sB.recvMs - sA.recvMs);
            alpha = Math.max(0, Math.min(1, (targetTime - sA.recvMs) / span));
            break;
          }
        }
      }

      const a = sA.state;
      const b = sB.state;
      const pose = entry.pose;

      entry.velocity.set(
        a.v[0] + (b.v[0] - a.v[0]) * alpha,
        a.v[1] + (b.v[1] - a.v[1]) * alpha,
        a.v[2] + (b.v[2] - a.v[2]) * alpha
      );

      pose.position.set(
        a.p[0] + (b.p[0] - a.p[0]) * alpha + entry.velocity.x * extrapSec,
        a.p[1] + (b.p[1] - a.p[1]) * alpha + entry.velocity.y * extrapSec,
        a.p[2] + (b.p[2] - a.p[2]) * alpha + entry.velocity.z * extrapSec
      );

      this._qA.set(a.q[0], a.q[1], a.q[2], a.q[3]).normalize();
      this._qB.set(b.q[0], b.q[1], b.q[2], b.q[3]).normalize();
      pose.quaternion.slerpQuaternions(this._qA, this._qB, alpha);

      for (let w = 0; w < 4; w++) {
        pose.hubLocalY[w] = a.h[w] + (b.h[w] - a.h[w]) * alpha;
        pose.spinAngle[w] = lerpSpinAngle(a.sp[w], b.sp[w], alpha);
        pose.mudCoat[w] = a.mc[w] + (b.mc[w] - a.mc[w]) * alpha;
        pose.tireDeflection[w] = a.df[w] + (b.df[w] - a.df[w]) * alpha;
      }
      pose.bodyDirt = typeof b.bd === 'number' ? b.bd : undefined;
      pose.steerAngle = a.st + (b.st - a.st) * alpha;
      pose.tirePsi = a.psi + (b.psi - a.psi) * alpha;

      this.updateHeli(entry, a, b, alpha, dt);
      const flags = alpha < 0.5 ? a.fl : b.fl;
      pose.braking = (flags & FLAG_BRAKE) !== 0;
      pose.inReverse = (flags & FLAG_REVERSE) !== 0;
      pose.lightsOn = (flags & FLAG_LIGHTS) !== 0;

      const spec = VEHICLE_SPECS[entry.profile.vehicleId];
      pose.driveshaftAngle = 0.5 * (pose.spinAngle[2] + pose.spinAngle[3]) * spec.finalDriveRatio;
      if (Math.hypot(pose.position.x - entry.lastGroundX, pose.position.z - entry.lastGroundZ) > 0.08) {
        entry.lastGroundX = pose.position.x;
        entry.lastGroundZ = pose.position.z;
        entry.lastGroundY = this.world.sampleGround(pose.position.x, pose.position.z).height;
      }
      pose.groundY = entry.lastGroundY;

      // Update floating nameplate position, horn pulse & smooth distance scaling
      if (entry.hornTimer > 0) {
        entry.hornTimer = Math.max(0, entry.hornTimer - dt);
        if (entry.hornTimer === 0) {
          drawNameplate(entry.nameplateCanvas, entry.profile, false, entry.axles);
          entry.nameplateTex.needsUpdate = true;
        }
      }
      entry.extras.set(cargoKind(b.cg)?.id ?? null, partSet(Number(b.up) || 0), this.lookOf(entry.profile.id, b.lk));
      if (this.duckOn === entry.profile.id) (entry.duck ??= new Duck(entry.visual.bodyGroup, entry.profile.vehicleId)).update(dt, 0);
      else if (entry.duck) { entry.duck.dispose(); entry.duck = undefined; }
      const axles = Number.isInteger(b.ax) ? b.ax! & 15 : 0;
      if (axles !== entry.axles) {
        const added = axles & ~entry.axles, whole = axles === 0;
        entry.axles = pose.brokenAxles = axles;
        drawNameplate(entry.nameplateCanvas, entry.profile, entry.hornTimer > 0, axles);
        entry.nameplateTex.needsUpdate = true;
        if (added || whole) this.onAxles?.(entry.profile.name, axles, added, pose.position.distanceTo(localPos));
      }
      entry.nameplate.position.set(pose.position.x, pose.position.y + 1.78, pose.position.z);
      const camDist = camera.position.distanceTo(entry.nameplate.position);
      pose.skipTireDeform = camDist > 22;
      entry.visual.syncFromRemotePose(pose);
      if (pose.lightsOn && entry.visual.root.visible) {
        this.lamps.add({
          position: pose.position, quaternion: pose.quaternion, x: spec.width * 0.36, y: 0.98 - spec.cgHeight,
          z: spec.wheelbase * (1 - spec.frontWeightBias) + spec.frontOverhang, reach: lampReach(partSet(Number(b.up) || 0))
        }, camera);
      }

      const scaleMul = Math.max(0.95, Math.min(2.45, camDist * 0.085 + 0.72));
      const pulse = entry.hornTimer > 0 ? 1.15 : 1.0;
      // The name of the one being watched stands in the bar below; over the truck it would hide the road
      if (entry.profile.id === this.watching) entry.nameplate.scale.set(0.001, 0.001, 1);
      else entry.nameplate.scale.set(2.35 * scaleMul * pulse, 0.59 * scaleMul * pulse, 1);

      // Update friend's dual front/rear tow hook WinchAnchors (so local truck can winch to either end!)
      this._fwd.set(0, 0, 1).applyQuaternion(pose.quaternion);
      const frontHookZ = spec.wheelbase * (1 - spec.frontWeightBias) + spec.frontOverhang;
      const rearHookZ = -spec.wheelbase * spec.frontWeightBias - spec.rearOverhang;
      const frontHookY = -spec.cgHeight + spec.groundClearance + 0.28;
      const rearHookY = -spec.cgHeight + spec.groundClearance + 0.25;

      this._hookWorld.set(0, frontHookY, frontHookZ).applyQuaternion(pose.quaternion).add(pose.position);
      entry.frontAnchor.position.copy(this._hookWorld);
      this._hookWorld.set(0, rearHookY, rearHookZ).applyQuaternion(pose.quaternion).add(pose.position);
      entry.rearAnchor.position.copy(this._hookWorld);

      this.winchAnchors.push(entry.frontAnchor, entry.rearAnchor);
      this.updateTrailer(entry, dt);
      this.peerHookAnchors.push(entry.frontMeta, entry.rearMeta);

      // Stamp shared deformable mud/bog/sand tracks & mud carry-out (only on maps with deformable soil!)
      const localDistSq = pose.position.distanceToSquared(localPos);
      const holds = this.world.holdsTracks?.bind(this.world);
      if (this.world.stampWheelSoil && (holds || localDistSq <= 65 * 65)) {
        const zFront = spec.wheelbase * (1 - spec.frontWeightBias);
        const zRear = -spec.wheelbase * spec.frontWeightBias;
        const halfTrackF = spec.trackFront * 0.5;
        const halfTrackR = spec.trackRear * 0.5;
        const fwdLen = Math.hypot(this._fwd.x, this._fwd.z) || 1;
        const fX = this._fwd.x / fwdLen;
        const fZ = this._fwd.z / fwdLen;
        const speedMs = Math.hypot(entry.velocity.x, entry.velocity.z);

        const tread = treadOf(partSet(Number(b.up) || 0)), grow = TYRE_GROWTH[sizeBits(Number(b.up) || 0)], radius = spec.tireRadius * (1 + grow.r), tyreW = spec.tireWidth * (1 + grow.w), repeats = repeatsOf(tread, radius);
        this._stamp.tread = tread;
        this._stamp.repeatM = (Math.PI * 2 * radius) / repeats;
        for (let w = 0; w < 4; w++) {
          const isFront = w < 2;
          const sideX = w % 2 === 0 ? 1 : -1;
          this._wheelLocal.set(
            sideX * (isFront ? halfTrackF : halfTrackR),
            pose.hubLocalY[w] - radius,
            isFront ? zFront : zRear
          );
          this._wheelWorld.copy(this._wheelLocal).applyQuaternion(pose.quaternion).add(pose.position);

          const wx = this._wheelWorld.x;
          const wz = this._wheelWorld.z;
          const inSoil =
            wx >= SOIL_PATCH_BOUNDS.xMin &&
            wx <= SOIL_PATCH_BOUNDS.xMax &&
            wz >= SOIL_PATCH_BOUNDS.zMin &&
            wz <= SOIL_PATCH_BOUNDS.zMax;
          const mudCoat = pose.mudCoat[w];

          // The friend's own game says how deep the hole under each wheel is; older ones do not, see below.
          const da = a.rd?.[w], db = b.rd?.[w];
          if (holds && Number.isFinite(da) && Number.isFinite(db)) {
            const from = entry.hasWheelStamp[w];
            const depth = da! < 0 || db! < 0 ? -1 : Math.min(0.6, da! + (db! - da!) * alpha);
            this.history.wheel(`${entry.profile.id}/${w}`, wx, wz, fX, fZ, depth, tyreW, mudCoat, tread);
            if (depth < 0) { entry.hasWheelStamp[w] = false; continue; }
            const near = holds(wx, wz), moved = from ? Math.hypot(wx - entry.prevWheelX[w], wz - entry.prevWheelZ[w]) : 1;
            // Standing still counts too while the hole gets deeper
            if (moved < (near ? 0.14 : 0.6) && depth < entry.prevDepth[w] + 0.004) continue;
            const st = this._stamp, on = from && moved < 1.4;
            st.x = wx; st.z = wz;
            st.prevX = on ? entry.prevWheelX[w] : wx; st.prevZ = on ? entry.prevWheelZ[w] : wz;
            st.fwdX = fX; st.fwdZ = fZ;
            st.tireWidthM = tyreW;
            st.sinkageM = depth;
            st.mudCoat = mudCoat;
            entry.prevWheelX[w] = wx; entry.prevWheelZ[w] = wz; entry.prevDepth[w] = depth;
            entry.hasWheelStamp[w] = true;
            if (near) this.press(st);
            else {
              this.world.markTrack?.(st);
              if (depth > 0.004 || mudCoat > 0.1) this.farTracks.add(st);
            }
            continue;
          }

          const sample = this.world.sampleGround(wx, wz);
          const inSnow = sample.surface === 'snow';
          if (!inSoil && !inSnow && sample.surface !== 'mud' && mudCoat <= 0.08) {
            entry.hasWheelStamp[w] = false;
            continue;
          }

          if (entry.hasWheelStamp[w]) {
            const moved = Math.hypot(wx - entry.prevWheelX[w], wz - entry.prevWheelZ[w]);
            if (moved < 0.14) continue;
          }

          const st = this._stamp;
          st.x = wx;
          st.z = wz;
          st.prevX = entry.hasWheelStamp[w] ? entry.prevWheelX[w] : wx;
          st.prevZ = entry.hasWheelStamp[w] ? entry.prevWheelZ[w] : wz;
          st.fwdX = fX;
          st.fwdZ = fZ;
          st.tireWidthM = tyreW;
          st.normalLoadN = spec.massKg * 9.81 * 0.25;
          st.sinkageM =
            sample.surface === 'soupy_bog'
              ? 0.20
              : sample.surface === 'mud'
                ? 0.11
                : sample.surface === 'snow'
                  ? 0.12
                  : sample.surface === 'sand'
                    ? 0.075
                    : 0.0;
          st.slipRatio = inSoil || inSnow ? 0.24 : 0.05;
          st.wheelSpeedMs = Math.max(0.8, speedMs);
          st.spinAngle = pose.spinAngle[w];
          st.surface = sample.surface;
          st.mudCoat = mudCoat;
          st.dt = Math.max(0.016, dt);

          this.world.stampWheelSoil(st);

          entry.prevWheelX[w] = wx;
          entry.prevWheelZ[w] = wz;
          entry.hasWheelStamp[w] = true;
        }
      }

      // Expose collider for soft bumper-to-bumper physics (skip far peers)
      if (localDistSq < 100 && !rideOf(b.on)) {
        this.colliders.push(entry.collider);
      }
    }
    this.lamps.end(camera);
  }
}
