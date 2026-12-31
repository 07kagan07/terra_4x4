import type { TrafficTruck } from './world/cityTraffic';
import './styles.css';
import * as THREE from 'three';
import { loadBuildTextures } from './world/buildKit';
import {
  ProvingGroundWorld,
  setupProvingGroundScene,
  ProvingGroundSceneHandle,
  GraphicsQuality,
  WinchAnchor
} from './world/testBenchTerrain';
import { KonyaaltiFeslikanWorld, KonyaaltiMapJson } from './world/konyaaltiMapWorld';
import type { CityJson } from './world/cityPlan';
import { COURSES } from './world/courses';
import { regionPage } from './ui/regionPage';
import { StoryRadio, storyPage } from './ui/storyRadio';
import type { RegionNet } from './world/regionNet';
import { Emergency } from './game/emergency';
import { Wild } from './game/wild';
import { Fauna, type Threat } from './game/fauna';
import type { Obstacle } from './physics/tireContactTypes';
import type { SosState } from '../server/sos.mjs';
import { bedOf } from './game/cargo';
import { trailerSample } from './game/trailer';
import { Quest } from './game/quest';
import { AMBULANCE_PAINT } from './game/questRopes';
import type { Loan } from './game/questKeys';
import { KINDS, QUEST_INFO } from './game/questLines';
import { DEEP, SosFilm } from './ui/sosFilm';
import { Fun } from './game/fun';
import { Replay, titleOf, type Actor, type Clip } from './game/replay';
import { Righting } from './game/flip';
import { Duck } from './game/duck';
import { styleAt } from './game/style';
import { Career } from './game/career';
import { CareWatch } from './game/care';
import { BodyDirt } from './game/bodyDirt';
import { GROUND } from './world/groundWetness';
import { CarWash } from './game/carWash';
import { TruckExtras } from './game/cargo';
import { TANK_L, TruckCondition } from './game/condition';
import { Ghost } from './game/ghost';
import { arrowTo, farText, Jobs } from './game/jobs';
import { REACH, Ride, RIDE_WEIGHT } from './game/carry';
import { trailerKind } from './game/vans';
import { Workshop } from './game/workshop';
import { Records } from './game/records';
import { treadOf } from './vehicles/treads';
import { blowOf, lampReach, packUpgrades, tankOf, tuned, tyreGrip, type UpgradeId } from './game/upgrades';
import { PhotoMode } from './ui/photoMode';
import { lira, WorkPanel } from './ui/workPanel';
import { SessionBoard } from './ui/sessionBoard';
import { SessionStats, type StatRow } from './game/sessionStats';
import { clock, TrailRun } from './ui/trailRun';
import { Spectator } from './ui/spectator';
import { viewTarget } from './render/foliage';
import type { GameWorld, MapId } from './world/worldTypes';
import { MapLock } from './net/mapLock';
import { Loader } from './ui/loader';
import { BigMap, type MapTrip } from './ui/bigMap';
import { GpsFriendMarker, GpsMiniMap } from './ui/gpsMiniMap';
import { VEHICLE_SPECS, VehicleId, VehicleSpec, DriveMode } from './vehicles/specs';
import { ExternalWinchConstraint, VehiclePhysics } from './physics/vehiclePhysics';
import { createVehicleVisual, VehicleVisualRig } from './vehicles/vehicleModels';
import { CableRenderRequest, WinchCableVisualManager } from './vehicles/winchCableVisual';
import { TerrainParticleSystem } from './effects/particles';
import { OffroadSoundEngine } from './audio/soundEngine';
import { loadGameTextures, type GameTextures } from './render/groundLayers';
import { installLightCulling } from './render/lightCulling';
import { installFriendLamps } from './render/friendLamps';
import { installSunShadow } from './render/sunShadow';
import { ResolutionGovernor } from './render/resolutionGovernor';
import { InputManager } from './controls/inputManager';
import type { PadAction } from './controls/controlSettings';
import { AxleWatch } from './ui/axleWatch';
import { axleList } from './physics/axleStress';
import { hardnessOf } from './game/hardness';
import { Airlift } from './game/airlift';
import { discover, flightPrice, knownPlaces } from './game/knownPlaces';
import { Helicopter, slingPoints } from './vehicles/helicopter';
import { helicopterModel } from './vehicles/helicopterModel';
import { CameraRig, CHASE_PITCH, fitFov, HIGH_PITCH, LookInput } from './controls/cameraRig';
import { SettingsPanel } from './ui/settingsPanel';
import { RadioPanel } from './ui/radioPanel';
import { Radio } from './audio/radio';
import { OffroadHud, WinchIncomingView, WinchMarkerView } from './ui/hud';
import { MultiplayerClient, resolveWsUrl } from './net/multiplayerClient';
import { RemotePlayerManager } from './net/remotePlayerManager';
import {
  FLAG_BRAKE,
  FLAG_LIGHTS,
  FLAG_REVERSE,
  FLAG_WINCH,
  HookEnd,
  RoomWinchLink,
  VehicleNetState,
  WinchMode
} from './net/multiplayerTypes';

type CameraMode = 'chase' | 'chase_high' | 'cockpit' | 'hood' | 'front_wheel' | 'rear_axle' | 'orbit';
const CAMERA_MODES: CameraMode[] = ['chase', 'chase_high', 'cockpit', 'hood', 'front_wheel', 'rear_axle', 'orbit'];
const CAMERA_KEY = 'terra_chase_high';
/** Starting point that means: where the truck stands already */
const HERE = 'here';
const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: 'Takip',
  chase_high: 'Yüksek takip',
  cockpit: 'Kokpit',
  front_wheel: 'Ön Teker',
  rear_axle: 'Arka Aks',
  hood: 'Kaput',
  orbit: 'Serbest'
};

const SLOWMO_STEPS = [1.0, 0.5, 0.2];
const WEATHER_NAMES = { acik: '☀️ Hava açıldı', bulutlu: '☁️ Hava kapandı', sis: '🌫️ Sis çöktü', yagmur: '🌧️ Yağmur başladı', kar: '❄️ Kar başladı' };
const TWO_PI = Math.PI * 2;

export interface InterpolatedVehiclePose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  hubPos: THREE.Vector3[];
  spinAngle: number[];
  steerAngle: number[];
  driveshaftAngle: number;
}

type SyncFromPhysicsWithInterp = (
  phys: VehiclePhysics,
  braking: boolean,
  inReverse: boolean,
  groundY: number,
  interpPose?: InterpolatedVehiclePose
) => void;

type DisposableVisualRig = VehicleVisualRig & {
  dispose?: () => void;
};

type ExtendedVehiclePhysics = VehiclePhysics & {
  isBraking?: boolean;
  driveshaftAngle?: number;
};

function wrapAnglePi(a: number): number {
  let r = (a + Math.PI) % TWO_PI;
  if (r < 0) r += TWO_PI;
  return r - Math.PI;
}

/**
 * Interpolates wheel/driveshaft spin angles smoothly across BOTH modulo-2pi wraps
 * and unwrapped high-speed rotations without ever snapping backward!
 */
function lerpSpinAngle(prev: number, curr: number, alpha: number): number {
  const diff = curr - prev;
  if (Math.abs(diff) > Math.PI * 1.5) {
    return prev + wrapAnglePi(diff) * alpha;
  }
  return prev + diff * alpha;
}

class OffroadProvingGroundApp {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private world: GameWorld;
  private provingGroundWorld: ProvingGroundWorld;
  private konyaaltiDataCache: KonyaaltiMapJson | null = null;
  private konyaaltiWorldInstance: KonyaaltiFeslikanWorld | null = null;
  private trailWorldInstance: KonyaaltiFeslikanWorld | null = null;
  private trailRun: TrailRun | null = null;
  private activeMapId: MapId = 'proving_ground';
  private gpsMiniMap: GpsMiniMap;
  private bigMap: BigMap;
  /** Carries the truck between places of a region */
  private readonly lift = new Airlift((x, z) => this.world.sampleGround(x, z).height);
  private heli: Helicopter | null = null;
  private liftPrice = 0;
  private liftChip!: HTMLElement;
  /** On the low loader of a friend */
  private ride: Ride | null = null;
  private rideLost = 0;
  private rideChip!: HTMLElement;
  private rideDo: (() => void) | null = null;
  /** What the friend at the trailer is asked for, see RideNetState */
  private rideAsk = '';
  private rideAskEnd = 0;
  private readonly rideHeard = new Map<string, string>();
  /** Somebody else moves the truck: the helicopter or a trailer */
  private get carried(): boolean { return this.lift.holds || this.ride !== null; }
  private readonly slings = [0, 1, 2, 3].map(() => new THREE.Vector3());
  /** Camera of the flight; `airBlend` fades from it to the usual one */
  private readonly airPos = new THREE.Vector3();
  private readonly airLook = new THREE.Vector3();
  private readonly airQuat = new THREE.Quaternion();
  private airBlend = 0;
  private airYaw = 0;
  private readonly mapLock = new MapLock(resolveWsUrl);
  private readonly loader = new Loader();
  private gpsTimer = 0;
  private readonly _gpsFriends: GpsFriendMarker[] = [];
  private isLoadingMap = false;
  private env: ProvingGroundSceneHandle;
  private governor: ResolutionGovernor;
  private grassDensity = 0.6;
  private crashCooldown = 0;
  private particles: TerrainParticleSystem;
  private audio: OffroadSoundEngine;
  private physics: VehiclePhysics;
  private visual: VehicleVisualRig;
  private input: InputManager;
  private hud: OffroadHud;
  private mp: MultiplayerClient;
  private radio: Radio;
  private radioPanel: RadioPanel;
  private padTalk = false;
  private readonly radioNormal = new THREE.Vector3();
  private readonly radioLos = { id: '', at: 0, value: 1 };
  private remotePlayers: RemotePlayerManager;
  private tracksAsked = 0;
  private tracksNext = 0;
  private winchVisuals: WinchCableVisualManager;

  private winchPickerOpen = false;
  private winchSelectedHook: HookEnd = 'front';
  private winchInitMode: WinchMode = 'reel_in';
  private roomWinchLinks = new Map<string, RoomWinchLink>();
  private activeLocalLinkId: string | null = null;
  private winchReachableCount = 0;

  private activeVehicleId: VehicleId = 'ranger';
  private activeColorHex: string = VEHICLE_SPECS.ranger.defaultColor;
  private activeSpawnId = 'rocks';
  private lightsOn = false;
  private xrayOn = false;
  private slowMoIdx = 0;
  /** Who likes the higher of the two chase views starts with it next time */
  private camModeIdx = ((): number => { try { return localStorage.getItem(CAMERA_KEY) === '1' ? 1 : 0; } catch { return 0; } })();
  private get chasing(): boolean { return CAMERA_MODES[this.camModeIdx].startsWith('chase'); }
  private get boomPitch(): number { return CAMERA_MODES[this.camModeIdx] === 'chase_high' ? HIGH_PITCH : CHASE_PITCH; }
  private orbitYaw = 0.28;
  private orbitPitch = this.boomPitch;
  private orbitDist = 6.2;
  private orbitIdleTimer = 0;
  private chaseHeadingSmooth = 0;
  private camVertOffsetSmooth = 0;
  private readonly camRig = new CameraRig();
  private readonly look: LookInput = { yaw: 0, pitch: 0, stickX: 0, stickY: 0 };
  private lookYaw = 0;
  private lookPitch = 0;
  private settingsPanel: SettingsPanel;
  private impactFelt = 0;

  private lastTime = performance.now();
  private accumulator = 0;
  private elapsed = 0;
  private hudTimer = 0;
  private mpUiTimer = 0;
  private fpsFrames = 0;
  private fpsAccum = 0;
  private garageOpen = true;
  /** On the map, also while the start screen is open again; false while still choosing for the first time */
  private driving = false;

  // Pre-allocated zero-GC fixed-timestep interpolation snapshot & output
  private readonly prevPos = new THREE.Vector3();
  private readonly prevQuat = new THREE.Quaternion();
  private readonly prevHubPos: THREE.Vector3[] = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3()
  ];
  private readonly prevSpin = [0, 0, 0, 0];
  private readonly prevSteer = [0, 0, 0, 0];
  private prevDriveshaft = 0;
  private fallbackDriveshaftAngle = 0;

  private readonly interpPos = new THREE.Vector3();
  private readonly interpQuat = new THREE.Quaternion();
  private readonly interpHubPos: THREE.Vector3[] = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3()
  ];
  private readonly interpSpin = [0, 0, 0, 0];
  private readonly interpSteer = [0, 0, 0, 0];
  private interpDriveshaft = 0;
  private readonly interpPose: InterpolatedVehiclePose;

  // Scratch vectors for camera & hook (zero per-frame GC)
  private readonly _fwd = new THREE.Vector3();
  private readonly _up = new THREE.Vector3();
  private readonly _left = new THREE.Vector3();
  private readonly _desiredPos = new THREE.Vector3();
  private readonly _desiredLook = new THREE.Vector3();
  private readonly _hookPos = new THREE.Vector3();
  private readonly _winchHookA = new THREE.Vector3();
  private readonly _winchHookB = new THREE.Vector3();
  private readonly _winchVelTmp = new THREE.Vector3();
  private readonly _winchVelDummy = new THREE.Vector3();
  private readonly _projVec = new THREE.Vector3();
  private readonly _externalWinchConstraints: ExternalWinchConstraint[] = [];
  private readonly _extConstraintPool: ExternalWinchConstraint[] = Array.from({ length: 10 }, () => ({
    linkId: '',
    localHook: 'front' as HookEnd,
    remotePoint: new THREE.Vector3(),
    remoteVelocity: new THREE.Vector3(),
    mode: 'tether' as WinchMode,
    restLength: 10,
    isPeerLink: true
  }));
  private readonly _cableRequests: CableRenderRequest[] = [];
  private readonly _cablePool: CableRenderRequest[] = Array.from({ length: 10 }, () => ({
    id: '',
    startPos: new THREE.Vector3(),
    endPos: new THREE.Vector3(),
    restLength: 10,
    tensionRatio: 0
  }));
  private readonly _markerViews: WinchMarkerView[] = [];
  private readonly _markerPool: WinchMarkerView[] = [];
  private readonly _incomingViews: WinchIncomingView[] = [];
  private readonly _incomingPool: WinchIncomingView[] = [];
  private readonly _netInvQuat = new THREE.Quaternion();
  private readonly _netLocalHub = new THREE.Vector3();
  private readonly _combinedAnchors: WinchAnchor[] = [];
  private readonly _truckState = { x: 0, z: 0, heading: 0, speed: 0, rearLock: false };
  private readonly career = new Career();
  private readonly condition = new TruckCondition();
  private readonly dirt = new BodyDirt();
  private wash!: CarWash;
  private extras!: TruckExtras;
  private jobs!: Jobs;
  private ghost!: Ghost;
  private photo!: PhotoMode;
  private shop!: Workshop;
  private readonly records = new Records();
  /** Table of the room; without one the laps stay with this player */
  private get boardRoom(): string { return this.mp.roomCode ?? 'SOLO'; }
  private workPanel!: WorkPanel;
  private readonly story: StoryRadio;
  private readonly film: SosFilm;
  private readonly fun: Fun;
  private readonly replay: Replay;
  private readonly replayChip = document.createElement('button');
  private replayClip: Clip | null = null;
  private replayUntil = 0;
  /** Riding along behind a friend's truck */
  private readonly spect: Spectator;
  private readonly watchChip = document.createElement('button');
  private watchTimer = 0;
  private watchedBy = '';
  private readonly righting = new Righting();
  private readonly pulls: Array<{ end: THREE.Vector3; hook: HookEnd; n: number }> = [];
  private overFor = 0;
  private hintAt = 0;
  private puller = '';
  private duck: Duck | null = null;
  private squeakAt = 0;
  private hotTold = 0;
  private slopeAt = 0;
  /** Something is shown instead of the truck at hand, and where */
  private get stage(): THREE.Vector3 | null { return this.film?.on ? this.film.focus : this.replay?.on ? this.replay.focus : this.spect?.on ? this.spect.focus : null; }
  private readonly sos: Emergency;
  /** What the room last said about the emergency; the map may still be loading then */
  private roomSos: SosState | null = null;
  private calmSky: string | null = null;
  private readonly wild: Wild;
  private readonly fauna: Fauna;
  private readonly threats: Threat[] = [];
  private readonly peerSpots: THREE.Vector3[] = [];
  private roomWild: Record<string, unknown> | null = null;
  private readonly quest: Quest;
  private roomQuest: unknown = null;
  /** Truck of somebody else that is driven for a while, and the own one */
  private loan: (Loan & { home: { vehicle: VehicleId; color: string } }) | null = null;
  private handHeld = false;
  /** Sky before the fog of a search */
  private fogSky: string | null = null;
  /** Everything solid that is not always in its place */
  private readonly movers: Obstacle[] = [];
  private get goal(): { x: number; z: number } | null { return this.sos.target ?? this.quest.target ?? this.wild.target ?? this.jobs.target; }
  /** The region when it is the one with a story */
  private get tale(): RegionNet | null { const R = this.jobs.region; return R?.plan ? R : null; }
  /** The host's choice counts for everybody in the room. */
  private roomDamage: number | null = null;
  private roomHard: number | null = null;
  private toldHard = -1;
  /** Ropes of friends on the stranded truck this game looks after */
  private readonly wreckRopes: ExternalWinchConstraint[] = [];
  private readonly friend: { d: number; name: string; id: string } = { d: Infinity, name: '', id: '' };
  private readonly truckList: TrafficTruck[] = [];

  /** Cars of the town: they watch every truck, one's own first. */
  private updateTraffic(simDt: number, rawDt: number): void {
    const t = this.world.traffic, p = this.physics;
    if (!t) return;
    const list = this.truckList;
    list.length = 0;
    this._fwd.set(0, 0, 1).applyQuaternion(p.quaternion);
    list.push({ x: p.position.x, z: p.position.z, fx: this._fwd.x, fz: this._fwd.z, speed: p.velocity.length() });
    for (const c of [...this.remotePlayers.getColliders(), ...(this.jobs.wreck ? [this.jobs.wreck.collider] : [])]) {
      this._fwd.set(0, 0, 1).applyQuaternion(c.quaternion);
      list.push({ x: c.position.x, z: c.position.z, fx: this._fwd.x, fz: this._fwd.z, speed: c.velocity.length() });
    }
    t.density = this.input.settings.traffic;
    t.onHonk ??= (d) => { if (d < 60) this.audio.playHorn(12 + d, 'l200'); };
    t.update(simDt, this.mp.isConnected() && Math.abs(simDt - rawDt) < 1e-4 ? (Date.now() + this.mp.clockOffset) / 1000 : null, list);
  }

  private readonly nearestFriend = (): { d: number; name: string; id?: string } | null => (this.friend.d < Infinity ? this.friend : null);
  private readonly care = new CareWatch(document.getElementById('status-stack')!, this.condition, this.career, {
    alert: (m, l, ms) => this.hud.showAlert(m, l, ms),
    sound: (k) => this.audio.playAxle(k === 'bang' ? 'snap' : 'repair', 0),
    friend: this.nearestFriend,
    ask: (id) => this.mp.sendWild({ a: 'ask', to: id }),
    give: (id, l) => this.mp.sendWild({ a: 'fuel', to: id, l })
  });
  private readonly stats = new SessionStats((n) => { this.mp.sendStats(n); this.fun?.counted(n); });
  private readonly board = new SessionBoard();
  private readonly axleWatch = new AxleWatch(document.getElementById('status-stack')!, {
    alert: (m, l, ms) => this.hud.showAlert(m, l, ms),
    sound: (k, d) => this.audio.playAxle(k, d)
  });
  private readonly _netState: VehicleNetState = {
    p: [0, 0, 0],
    q: [0, 0, 0, 1],
    v: [0, 0, 0],
    h: [-0.39, -0.39, -0.39, -0.39],
    st: 0,
    sp: [0, 0, 0, 0],
    mc: [0, 0, 0, 0],
    df: [0, 0, 0, 0],
    rd: [-1, -1, -1, -1],
    psi: 22,
    fl: 0
  };

  constructor(private readonly textures: GameTextures) {
    this.interpPose = {
      position: this.interpPos,
      quaternion: this.interpQuat,
      hubPos: this.interpHubPos,
      spinAngle: this.interpSpin,
      steerAngle: this.interpSteer,
      driveshaftAngle: 0
    };

    const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance'
    });
    const isMobileInit = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, isMobileInit ? 1.0 : 1.15));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.governor = new ResolutionGovernor(this.renderer);
    // Reading back shader logs forces every compile to finish synchronously (5 s of startup).
    this.renderer.debug.checkShaderErrors = new URLSearchParams(window.location.search).has('debug');
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.CustomToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(44, window.innerWidth / window.innerHeight, 0.12, 850);

    // Build millimeter-exact Vehicle & Suspension Proving Ground (kept ready for instant switching!)
    this.provingGroundWorld = new ProvingGroundWorld(this.renderer, textures);
    this.world = this.provingGroundWorld;
    this.env = setupProvingGroundScene(this.scene, this.renderer, this.provingGroundWorld);
    // Dragging the clock fires many changes; one message at the end of a short pause is enough.
    this.env.weather.onEdit = () => {
      window.clearTimeout(this.shareTimer);
      this.shareTimer = window.setTimeout(() => this.shareRoomSettings(), 150);
    };
    this.gpsMiniMap = new GpsMiniMap(document.getElementById('gps-canvas') as HTMLCanvasElement | null, () => this.bigMap?.picture ?? null);
    this.bigMap = new BigMap(() => {
      const p = this.interpPos, goal = this.goal;
      this._fwd.set(0, 0, 1).applyQuaternion(this.interpQuat);
      return {
        x: p.x, z: p.z, heading: Math.atan2(this._fwd.x, this._fwd.z), friends: this._gpsFriends.filter((f) => f.name !== 'Hedef'),
        stops: [...(this.sos.busy ? this.sos.stops() : this.quest.busy ? this.quest.stops() : this.jobs.stops()), ...this.wild.stops()], trips: this.trips(), shops: Object.values(this.shop.doors), path: goal ? this.jobs.guide.path(p, goal) : [], left: goal ? this.jobs.guide.distance(p, goal) : 0
      };
    }, () => this.workPanel.toggle(true, 'jobs'), (id) => this.callHelicopter(id));
    document.getElementById('gps-panel')?.addEventListener('click', () => this.toggleMap());
    this.liftChip = document.createElement('div');
    this.liftChip.className = 'axle-chip lift-chip hidden';
    this.liftChip.innerHTML = '<b></b><button type="button" class="dt-btn">Vazgeç</button>';
    this.liftChip.lastElementChild!.addEventListener('click', () => { this.lift.cancel(); this.hud.showAlert('Helikopter geri döndü, para ödenmedi', 'warn', 2600); });
    this.rideChip = document.createElement('div');
    this.rideChip.className = 'axle-chip lift-chip hidden';
    this.rideChip.innerHTML = '<b></b><button type="button" class="dt-btn"></button>';
    this.rideChip.lastElementChild!.addEventListener('click', () => this.rideDo?.());
    document.getElementById('status-stack')!.append(this.liftChip, this.rideChip);
    this.lift.onHook = () => this.payFlight();
    this.lift.onLower = (g) => this.landingAt(g);
    this.lift.onDown = () => this.setDown();
    this.particles = new TerrainParticleSystem();
    this.scene.add(this.particles.points);
    this.jobs = new Jobs(this.scene, document.getElementById('status-stack')!, this.career, {
      alert: (m, l, ms) => this.hud.showAlert(m, l, ms),
      sound: (k) => (k === 'paid' ? this.audio.playAxle('repair', 0) : this.audio.playMechanicalClunk(k === 'drop' ? 120 : 160)),
      team: () => (this.mp.getStatus() === 'offline' ? null : { id: this.mp.localId ?? '', connected: this.mp.isConnected(), host: this.mp.isHost() }),
      send: (msg) => this.mp.sendWork(msg),
      nameOf: (id) => (id === this.mp.localId ? 'Sen' : this.remotePlayers.getPeerName(id) ?? 'Arkadaşın'),
      where: (id) => this.remotePlayers.getPeerPosition(id),
      wreckOf: (id) => this.remotePlayers.getWreck(id),
      others: () => this.remotePlayers.getColliders(),
      changed: () => { this.syncExtras(); this.workPanel?.refresh(); },
      rebuilt: () => {
        const p = this.physics, { x, y, z } = p.position;
        this.world.rebuildGround?.(x, z);
        this.bigMap.refresh();
        // Whoever stood in the river below stands on the new bridge now, instead of being thrown up by it
        if (!this.driving || this.world.sampleGround(x, z).height < y + 0.4) return;
        const f = new THREE.Vector3(0, 0, 1).applyQuaternion(p.quaternion);
        p.resetAt(x, z, Math.atan2(f.x, f.z), this.world);
        this.syncInterpToCurrent();
      }
    });
    this.story = new StoryRadio(document.getElementById('status-stack')!, {
      region: () => this.tale, built: () => this.jobs.built,
      urgent: () => this.sos.running || this.quest.running,
      speak: async (key, cab) => { if (!key) { this.radio.hush(); return 0; } const s = await this.radio.speak(key, cab); if (!s && !cab) this.radio.chirp(); return s; },
      ready: () => this.driving && !this.garageOpen && !this.loader.on && !this.photo.open && !this.stage && !this.shop.on
    });
    this.film = new SosFilm({
      speak: (key) => this.radio.speak(key, true), hush: () => this.radio.hush(),
      stream: (p) => this.world.updateStreaming?.(p, true),
      done: () => { this.world.updateStreaming?.(this.interpPos, true); this.camRig.lens(this.camera, fitFov(44, this.camera.aspect, 34), 0); }
    });
    this.sos = new Emergency(this.scene, document.getElementById('status-stack')!, this.jobs, {
      alert: (m, l, ms) => this.hud.showAlert(m, l, ms),
      sound: (k) => (k === 'paid' ? this.audio.playAxle('repair', 0) : this.audio.playMechanicalClunk(k === 'drop' ? 120 : 160)),
      me: () => (this.mp.getStatus() === 'offline' ? null : this.mp.localId ?? ''),
      leads: () => this.driving && this.mp.mayControlRoom(),
      send: (msg) => this.mp.sendSos(msg),
      nameOf: (id) => (id === this.mp.localId ? 'Sen' : this.remotePlayers.getPeerName(id) ?? 'Arkadaşın'),
      where: (id) => (id === this.mp.localId ? this.physics.position : this.remotePlayers.getPeerPosition(id)),
      others: () => this.remotePlayers.getColliders(),
      say: (who, text, voice, cab, now) => this.story.say(who, text, voice, cab, now),
      film: (shots) => { this.spect.stop(); if (!this.garageOpen) { this.shop.drop(); this.workPanel.toggle(false); this.film.play(this.world, shots, this.env.weather.cover, DEEP); } },
      weather: (stage) => {
        const w = this.env.weather;
        if (stage === 'gather') { this.calmSky ??= w.kind; if (w.kind === 'acik') w.applyState({ kind: 'bulutlu' }); }
        else if (stage === 'snow') { this.calmSky ??= w.kind; w.applyState({ kind: 'kar' }); }
        else { w.applyState({ kind: (this.calmSky ?? 'bulutlu') as typeof w.kind }); this.calmSky = null; }
        w.onChange?.();
        this.shareRoomSettings();
      },
      unhook: () => this.handleWinchDetach(),
      earn: (n) => this.career.earn(n, true),
      other: () => this.quest.draw(),
      changed: () => this.workPanel?.refresh()
    });
    this.replay = new Replay({
      scene: this.scene, world: () => this.world, me: () => this.mp.localId ?? 'ben',
      // By layer: the headlights must stay in the scene, or every material would be compiled anew
      live: (on) => { this.visual.root.traverse((o) => { if (!(o as THREE.Light).isLight) o.layers.set(on ? 0 : 7); }); this.remotePlayers.show(on); this.jobs.show(on); },
      stream: (p) => { if (p.distanceTo(this.interpPos) > 60) this.world.updateStreaming?.(p, true); },
      wild: (a, b, k) => this.fauna.play(a, b, k, this.camera.position),
      kept: (c) => { this.replayClip = c; this.replayUntil = this.elapsed + 18; this.replayChip.firstChild!.textContent = `🎬 ${titleOf(c, this.mp.localId ?? 'ben')} `; },
      done: () => { this.world.updateStreaming?.(this.interpPos, true); this.camRig.lens(this.camera, fitFov(44, this.camera.aspect, 34), 0); }
    });
    this.spect = new Spectator({
      friends: () => (this.mp.isConnected() ? this.remotePlayers.watchable() : []),
      world: () => this.world,
      length: () => (this.trailRun && COURSES[this.activeMapId] && !COURSES[this.activeMapId]!.region ? this.trailRun.trail.length : null),
      stream: (p) => this.world.updateStreaming?.(p, true),
      say: (m) => this.hud.showAlert(m, 'success', 4000),
      done: () => {
        this.world.updateStreaming?.(this.interpPos, true);
        this._fwd.set(0, 0, 1).applyQuaternion(this.interpQuat);
        this.camRig.reset(Math.atan2(this._fwd.x, this._fwd.z), this.interpPos.y);
        this.camRig.lens(this.camera, fitFov(44, this.camera.aspect, 34), 0);
      }
    });
    this.watchChip.type = 'button';
    this.watchChip.className = 'axle-chip replay-chip hidden';
    this.watchChip.innerHTML = '<span></span><b>İzle</b><kbd>Tab</kbd>';
    this.watchChip.addEventListener('click', () => { this.watchChip.blur(); this.watchFriend(); });
    document.getElementById('status-stack')!.append(this.watchChip);
    window.addEventListener('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || (e.target as HTMLElement).closest?.('input, textarea, select')) return;
      if (this.spect.on) { if (this.spect.key(e.code)) e.preventDefault(); }
      else if (e.code === 'Tab' && this.mp.isConnected() && this.driving && !this.isUiModalOpen()) { e.preventDefault(); this.watchFriend(); }
    });
    this.replayChip.type = 'button';
    this.replayChip.className = 'axle-chip replay-chip hidden';
    this.replayChip.innerHTML = '<span></span><b>Tekrar izle</b><kbd>I</kbd>';
    this.replayChip.addEventListener('click', () => { this.replayChip.blur(); this.watchReplay(); });
    document.getElementById('status-stack')!.append(this.replayChip);
    window.addEventListener('keydown', (e) => { if (e.code === 'KeyI' && !e.repeat && !(e.target as HTMLElement).closest?.('input, textarea, select') && !this.isUiModalOpen()) this.watchReplay(); });
    this.fun = new Fun(this.scene, document.getElementById('status-stack')!, this.jobs, {
      alert: (m, l, ms) => this.hud.showAlert(m, l, ms),
      me: () => (this.mp.getStatus() === 'offline' ? null : this.mp.localId ?? ''),
      leads: () => this.driving && this.mp.mayControlRoom(),
      send: (msg) => this.mp.sendFun(msg),
      nameOf: (id) => (id === this.mp.localId ? 'Sen' : this.remotePlayers.getPeerName(id) ?? 'Arkadaşın'),
      others: () => this.remotePlayers.getPeerSummaries(this.interpPos).filter((p) => p.driving).map((p) => ({ id: p.id, name: p.name, d: p.distanceM })),
      weather: () => this.env.weather.kind,
      setWeather: (kind) => { const w = this.env.weather; w.applyState({ kind }); w.onChange?.(); this.shareRoomSettings(); },
      free: () => !this.sos.running && !this.wild.running && !this.quest.running,
      clock: () => (this.mp.isConnected() ? this.mp.clockOffset : 0),
      say: (who, text, voice) => { if (!this.tale) return false; this.story.say(who, text, voice, false); return true; },
      moment: (m) => this.replay.mark(m, this.elapsed),
      duck: (id) => { this.remotePlayers.duckOn = id; },
      money: (n) => { if (n > 0) this.career.earn(n); else this.career.pay(-n); this.workPanel.refresh(); },
      sound: (k) => (k === 'good' ? this.audio.playAxle('repair', 0) : this.audio.playMechanicalClunk(k === 'bad' ? 90 : 220))
    });
    this.quest = new Quest(this.scene, document.getElementById('status-stack')!, this.jobs, {
      alert: (m, l, ms) => this.hud.showAlert(m, l, ms),
      sound: (k) => { if (k === 'paid' || k === 'good') this.audio.playAxle('repair', 0); else if (k === 'bang') this.audio.playAxle('snap', 12); else this.audio.playMechanicalClunk(k === 'crack' ? 80 : k === 'drop' ? 120 : 160); },
      me: () => (this.mp.getStatus() === 'offline' ? null : this.mp.localId ?? ''),
      leads: () => this.driving && this.mp.mayControlRoom(),
      crew: () => 1 + (this.mp.isConnected() ? this.remotePlayers.getPeerSummaries(this.interpPos).filter((p) => p.driving).length : 0),
      send: (msg) => this.mp.sendQuest(msg),
      nameOf: (id) => (id === this.mp.localId || id === 'ben' ? 'Sen' : this.remotePlayers.getPeerName(id) ?? 'Arkadaşın'),
      pose: (id) => (this.isMe(id) ? { position: this.interpPos, quaternion: this.interpQuat } : this.remotePlayers.getPose(id)),
      bed: (id) => bedOf(this.isMe(id) ? this.activeVehicleId : this.remotePlayers.truckOf(id)?.vehicle ?? 'ranger'),
      wreckOf: (id) => this.remotePlayers.wreckSeen(id),
      truckOf: (id) => (this.isMe(id) ? { vehicle: this.activeVehicleId, color: this.activeColorHex, own: this.worn(this.activeVehicleId), look: this.wornLook(this.activeVehicleId) } : this.remotePlayers.truckOf(id)),
      lend: (l) => this.lend(l),
      hand: () => this.handHeld,
      say: (who, text, voice, cab) => this.story.say(who, text, voice, cab),
      film: (shots) => { this.spect.stop(); if (!this.garageOpen && !this.isUiModalOpen()) { this.shop.drop(); this.film.play(this.world, shots, this.env.weather.cover); } },
      unhook: () => this.handleWinchDetach(),
      earn: (n) => { this.career.earn(n, true); this.workPanel.refresh(); },
      clock: () => (this.mp.isConnected() ? this.mp.clockOffset : 0),
      free: () => !this.sos.running && !this.fun.storm && !this.wild.running && !this.lift.busy && !this.shop.on,
      changed: () => this.workPanel?.refresh()
    });
    this.fauna = new Fauna(this.scene, { animal: (name, d, pan, gain) => this.audio.animal(name, d, pan, gain) }, () => this.env.weather.daylight);
    this.fauna.setWorld(this.world, this.activeMapId);
    this.wild = new Wild(this.scene, document.getElementById('status-stack')!, this.jobs, {
      alert: (m, l, ms) => this.hud.showAlert(m, l, ms),
      me: () => (this.mp.getStatus() === 'offline' ? null : this.mp.localId ?? ''),
      leads: () => this.driving && this.mp.mayControlRoom(),
      send: (msg) => this.mp.sendWild(msg),
      nameOf: (id) => (id === this.mp.localId ? 'Sen' : this.remotePlayers.getPeerName(id) ?? 'Arkadaşın'),
      where: (id) => (id === this.mp.localId ? this.physics.position : this.remotePlayers.getPeerPosition(id)),
      others: () => this.remotePlayers.getColliders(),
      free: () => !this.sos.running && !this.fun.storm && !this.quest.running,
      frozen: () => this.env.weather.kind === 'kar',
      clock: () => (this.mp.isConnected() ? this.mp.clockOffset : 0),
      say: (who, text, voice) => { if (!this.tale) return false; this.story.say(who, text, voice, false); return true; },
      voice: (key, q) => this.radio.speak(key, false, q),
      busy: () => this.radio.telling || !this.story.quiet,
      weather: (fog) => {
        const w = this.env.weather;
        if (fog) { if (w.kind !== 'acik' && w.kind !== 'bulutlu') return; this.fogSky = w.kind; w.applyState({ kind: 'sis' }); }
        else { if (this.fogSky === null || w.kind !== 'sis') { this.fogSky = null; return; } w.applyState({ kind: this.fogSky as typeof w.kind }); this.fogSky = null; }
        w.onChange?.();
        this.shareRoomSettings();
      },
      earn: (n) => { this.career.earn(n); this.workPanel.refresh(); },
      sound: (k) => { if (k === 'pebble') this.audio.playMechanicalClunk('tap'); else if (k === 'bang') this.audio.playImpact(7); else if (k === 'crack') this.audio.playAxle('snap', 12); else if (k === 'good') this.audio.playAxle('repair', 0); else this.audio.playMechanicalClunk(220); }
    });
    document.getElementById('btn-dare')?.addEventListener('click', () => { document.getElementById('more-menu')?.classList.add('hidden'); if (!this.garageOpen) this.fun.choose(); });
    this.jobs.guide.own = (q) => (this.loan ? this.loan.own.has(q as UpgradeId) : this.career.owns(this.activeVehicleId, q));
    this.ghost = new Ghost(this.scene);
    this.wash = new CarWash(document.getElementById('status-stack')!, {
      scene: this.scene, dirt: this.dirt, career: this.career, particles: this.particles,
      trailer: () => this.jobs.trailer,
      alert: (m, l, ms) => this.hud.showAlert(m, l, ms),
      sound: (k) => (k === 'done' ? this.audio.playAxle('repair', 0) : this.audio.playMechanicalClunk(210))
    });
    this.shop = new Workshop(document.getElementById('status-stack')!, {
      scene: this.scene, career: this.career, condition: this.condition,
      physics: () => this.physics, vehicle: () => this.activeVehicleId,
      refuse: () => (this.ride ? 'Önce römorktan in' : this.lift.busy ? 'Helikopter işini bitirsin, sonra gel' : this.physics.winch.active || this._externalWinchConstraints.length || this.wreckRopes.length ? 'Önce vinç halatını çöz' : null),
      hitched: () => Boolean(this.jobs.trailer),
      hauling: () => this.jobs.hauling || this.jobs.rider,
      truckShown: (on) => { this.visual.root.visible = on; },
      place: (x, z, heading) => {
        this.physics.resetAt(x, z, heading, this.world);
        this.syncInterpToCurrent();
        this.chaseHeadingSmooth = heading;
        this.camVertOffsetSmooth = this.interpPos.y;
      },
      others: () => this.remotePlayers.getColliders(),
      fit: (rides) => { if (rides) this.refit(); else this.syncExtras(); },
      scenery: (indoor) => { this.env.weather.indoor = indoor; },
      moved: (s, y) => this.wash.place(s, y),
      washSolids: this.wash.bay.solids,
      opened: () => { this.workPanel.toggle(false); this.bigMap.toggle(false); this.winchPickerOpen = false; this.hud.updateWinchPickerMarkers([]); this.radio.release(); },
      left: () => {
        this.jobs.reseat(this.physics, this.activeVehicleId);
        this.camera.clearViewOffset();
        this.camRig.lens(this.camera, fitFov(44, this.camera.aspect, 34), 0);
        this.orbitYaw = 0;
        this.orbitPitch = this.boomPitch;
        this.hud.syncDrivetrainButtons(this.physics);
        this.workPanel.refresh();
      },
      alert: (m, l, ms) => this.hud.showAlert(m, l, ms),
      sound: (k) => (k === 'repair' ? this.audio.playAxle('repair', 0) : this.audio.playMechanicalClunk(k === 'door' ? 90 : 210))
    });
    this.shop.setWorld(this.world, this.activeMapId);
    this.photo = new PhotoMode({
      camera: this.camera, renderer: this.renderer, scene: this.scene, truck: () => this.interpPos,
      ground: (x, z) => this.world.sampleGround(x, z).height, online: () => this.mp.isConnected()
    });
    document.getElementById('btn-photo')?.addEventListener('click', () => {
      document.getElementById('more-menu')?.classList.add('hidden');
      this.togglePhoto();
    });
    this.records.onChange = () => this.workPanel?.refresh();
    this.workPanel = new WorkPanel({
      jobs: this.jobs, career: this.career, vehicle: () => this.activeVehicleId,
      take: (id) => { if (this.quest.running) this.hud.showAlert('📻 Önce telsizdeki görev bitsin', 'warn', 3000); else if (this.sos.running) this.hud.showAlert('🚨 Önce acil çağrı: hastalar bekliyor', 'warn', 3000); else this.jobs.take(id, this.physics); },
      cancel: () => this.jobs.cancel(this.physics),
      here: () => this.physics.position,
      toStart: () => {
        if (!this.jobs.active || this.jobs.phase !== 'go') return;
        if (this.inRegion) { this.callHelicopter(this.jobs.active.from); return; }
        this.teleportTo(this.jobs.active.from);
        // The rest of the crew may stand there already
        this.applySafeSpawnOffsetIfOccupied(this.mp.isConnected() ? this.mp.localSlot : 0);
      },
      flies: () => this.inRegion,
      startTrip: () => {
        if (!this.inRegion || !this.jobs.active) return null;
        const t = this.trips().find((o) => o.id === this.jobs.active!.from);
        return t ? { text: t.known ? t.text : 'Yükün yeri keşfedilmedi, arabayla git', can: t.can } : { text: 'Oraya arabayla gidilir', can: false };
      },
      shop: () => {
        const p = this.physics.position, f = this._truckState.heading, at = Object.values(this.shop.doors).map((s) => ({ s, d: Math.hypot(s.x - p.x, s.z - p.z) })).sort((a, b) => a.d - b.d)[0];
        return at ? `En yakını ${farText(at.d)} ileride ${arrowTo(at.s, p.x, p.z, f)}. Haritada 🔧 ile gösterilir.` : '';
      }
    });
    this.workPanel.addTab('region', 'Bölge', () => regionPage(this.jobs), () => this.jobs.projects.length > 0);
    this.workPanel.addTab('story', 'Hikâye', () => storyPage(this.tale!, this.jobs.built, this.sosPage(), this.questPage()), () => this.tale !== null);
    this.workPanel.addTab('records', 'Rekorlar', () => {
      const box = document.createElement('div'), note = document.createElement('p'), map = this.activeMapId, course = COURSES[map];
      note.className = 'work-note';
      if (!course) {
        note.textContent = 'Süreli turlar parkur haritalarında yapılır. Garajdan bir parkur seç.';
        box.append(note);
        return box;
      }
      const ghost = document.createElement('button');
      ghost.type = 'button';
      ghost.className = `dt-btn${this.ghost.on ? ' active' : ''}`;
      ghost.textContent = `Hayalet araç: ${this.ghost.on ? 'Açık' : 'Kapalı'}`;
      ghost.addEventListener('click', () => { this.ghost.toggle(); this.workPanel.refresh(); });
      note.textContent = `${course.label} • ${this.mp.roomCode ? `${this.mp.roomCode} odasının en iyileri` : 'senin en iyilerin (odada herkesinki görünür)'}${this.ghost.bestTime ? ` • Hayalet: ${clock(this.ghost.bestTime)}` : ''}`;
      box.append(note, this.records.table(this.boardRoom, map, this.hud.getLocalPlayerName(), clock), ghost);
      return box;
    }, () => !COURSES[this.activeMapId]?.region);
    document.getElementById('btn-work')?.addEventListener('click', (e) => { (e.currentTarget as HTMLElement).blur(); this.workPanel.toggle(); });

    this.audio = new OffroadSoundEngine();
    this.winchVisuals = new WinchCableVisualManager(this.scene, this.world);
    this.remotePlayers = new RemotePlayerManager(this.scene, this.world);
    this.mp = new MultiplayerClient({
      onStatusChange: (status, room) => {
        this.hud.setMpStatus(status, room, this.remotePlayers.getCount());
        if (status === 'offline') { this.jobs.sync(null, this.physics); this.roomSos = null; this.sos.reset(); this.quest.reset(); this.roomQuest = null; this.fun.reset(); this.wild.reset(); this.roomWild = null; }
        if (status !== 'connected' && this.radio.online) this.radio.setOnline(false);
        this.syncRoomControl();
        this.syncLobby();
      },
      onWelcome: (_id, slot, room, peers, winchLinks) => {
        this.remotePlayers.replaceAllPeers(peers);
        this.tracksAsked = this.tracksNext = 0;
        this.radio.setOnline(true, peers);
        this.mp.sendLaps(this.records.of(room));
        this.roomWinchLinks.clear();
        this.activeLocalLinkId = null;
        for (let i = 0; i < winchLinks.length; i++) {
          const lnk = winchLinks[i];
          this.roomWinchLinks.set(lnk.linkId, lnk);
          if (lnk.ownerId === this.mp.localId) {
            this.activeLocalLinkId = lnk.linkId;
          }
        }
        this.updateRoomQueryParam(room);
        if (!this.mp.mayControlRoom() && !this.mp.started) {
          // Came from the road into a room that has not set out yet
          if (this.driving) this.hud.openGarage();
          this.driving = false;
          this.garageOpen = true;
        }
        if (this.driving) this.applySafeSpawnOffsetIfOccupied(slot);
        if (this.garageOpen) this.hud.lobby.show('garage');
        this.hud.setMpStatus('connected', room, this.remotePlayers.getCount());
        this.hud.clearChatLog();
        this.hud.appendChatMessage({
          id: 'sys',
          name: 'Sistem',
          text: `${room} odasına katıldın (${peers.length + 1} oyuncu).`,
          ts: Date.now(),
          system: true
        });
        this.refreshMpPlayersUi();
        this.syncWinchStripHud();
        this.hud.showAlert(`👥 Oda ${room} bağlandı! Davet linkini paylaşabilirsin.`, 'success', 2800);
      },
      onRoomMap: (map) => void this.followRoomMap(map),
      onPeerJoin: (peer) => {
        this.remotePlayers.addOrUpdatePeer(peer);
        this.radio.setPeerChannel(peer.id, peer.radio ?? 1);
        this.hud.setMpStatus('connected', this.mp.roomCode, this.remotePlayers.getCount());
        this.hud.appendChatMessage({
          id: 'sys',
          name: 'Sistem',
          text: `${peer.name} odaya katıldı.`,
          ts: Date.now(),
          system: true
        });
        this.refreshMpPlayersUi();
        this.hud.showAlert(`👋 ${peer.name} odaya katıldı!`, 'success', 2200);
      },
      onPeerLeave: (id, name) => {
        for (const [lid, lnk] of this.roomWinchLinks.entries()) {
          if (lnk.ownerId === id || (lnk.targetKind === 'peer' && lnk.targetId === id)) {
            this.roomWinchLinks.delete(lid);
            if (lid === this.activeLocalLinkId) {
              this.activeLocalLinkId = null;
            }
          }
        }
        if (this.physics.winch.active && this.physics.winch.anchor?.id.startsWith(`player:${id}:`)) {
          this.activeLocalLinkId = null;
          this.physics.releaseWinch();
          this.audio.playWinchClank(false);
          this.hud.syncDrivetrainButtons(this.physics);
          this.hud.showAlert(`${name} ayrıldığı için vinç halatı çözüldü.`, 'warn', 2400);
        }
        this.radio.removePeer(id);
        this.remotePlayers.removePeer(id);
        this.hud.setMpStatus(this.mp.getStatus(), this.mp.roomCode, this.remotePlayers.getCount());
        this.hud.appendChatMessage({
          id: 'sys',
          name: 'Sistem',
          text: `${name} odadan ayrıldı.`,
          ts: Date.now(),
          system: true
        });
        this.refreshMpPlayersUi();
        this.syncWinchStripHud();
      },
      onWinchLinkSet: (link) => {
        this.roomWinchLinks.set(link.linkId, link);
        if (link.ownerId === this.mp.localId) {
          this.activeLocalLinkId = link.linkId;
        }
        if (link.targetKind === 'peer' && link.targetId === this.mp.localId) {
          this.audio.playWinchClank(true);
          this.hud.showAlert(`🔗 ${link.ownerName} aracına bağlandı!`, 'warn', 2600);
        }
        this.syncWinchStripHud();
      },
      onWinchLinkUpdate: (linkId, mode, restLength) => {
        const existing = this.roomWinchLinks.get(linkId);
        if (!existing) return;
        existing.mode = mode;
        existing.restLength = restLength;
      },
      onWinchLinkRemove: (linkId, byName) => {
        this.roomWinchLinks.delete(linkId);
        if (linkId === this.activeLocalLinkId) {
          this.activeLocalLinkId = null;
          if (this.physics.winch.active) {
            this.physics.releaseWinch();
            this.audio.playWinchClank(false);
            this.hud.syncDrivetrainButtons(this.physics);
          }
          const prefix = byName ? `${byName} ` : '';
          this.hud.showAlert(`${prefix}vinç halatı çözüldü.`, 'warn', 2400);
        }
        this.syncWinchStripHud();
      },
      onPeerProfile: (id, name, vehicleId, color) => {
        const existing = this.remotePlayers.getPeerSummaries(this.interpPos).find((p) => p.id === id);
        this.remotePlayers.addOrUpdatePeer({
          id,
          name,
          vehicleId,
          color,
          slot: existing?.slot ?? 0
        });
        this.refreshMpPlayersUi();
      },
      onPeerState: (id, state) => {
        this.remotePlayers.pushState(id, state);
      },
      onChat: (id, name, text, ts) => {
        this.hud.appendChatMessage({ id, name, text, ts });
        if (!this.hud.isMpDrawerOpen() && id !== this.mp.localId) {
          this.hud.showAlert(`💬 ${name}: ${text}`, 'success', 2800);
        }
      },
      onRadioChannel: (id, ch) => {
        this.radio.setPeerChannel(id, ch);
        this.refreshMpPlayersUi();
      },
      onRadioTx: (id, slot, on) => this.radio.peerTx(id, slot, on),
      onRadioVoice: (packet) => this.radio.voice(packet),
      onHorn: (id) => {
        const peerPos = this.remotePlayers.getPeerPosition(id);
        const dist = peerPos
          ? Math.hypot(peerPos.x - this.interpPos.x, peerPos.z - this.interpPos.z)
          : 25;
        this.audio.playHorn(dist);
        if (peerPos) this.fauna.horn(peerPos.x, peerPos.z);
        this.remotePlayers.triggerHornEffect(id);
      },
      onHost: (id) => {
        const mine = this.mp.isHost(), name = mine ? '' : this.peerName(id);
        this.hud.showAlert(mine ? '👑 Oda artık sende: hava, saat, ağır çekim, harita ve iz temizleme senin elinde.' : `👑 Oda artık ${name} yönetiminde.`, 'success', 3800);
        this.syncRoomControl();
        this.shareRoomSettings();
      },
      onRoomSettings: (wx, slow, joined, damage, hard) => {
        this.roomDamage = damage;
        this.roomHard = hard;
        this.syncRoomControl();
        if (this.mp.isHost()) {
          this.shareRoomSettings();
          return;
        }
        const w = this.env.weather, before = w.kind;
        if (wx) w.applyState(wx, joined);
        this.setSlowMo(Math.max(0, SLOWMO_STEPS.indexOf(slow)), !joined);
        if (!joined && w.kind !== before) this.hud.showAlert(`${WEATHER_NAMES[w.kind]} (oda kurucusu havayı değiştirdi)`, 'success', 2600);
      },
      onLaps: (laps, live) => {
        const fresh = this.records.merge(this.boardRoom, laps), best = fresh.find((l) => l.m === this.activeMapId && this.records.of(this.boardRoom, l.m)[0] === l);
        if (live && best && best.n !== this.hud.getLocalPlayerName()) this.hud.showAlert(`🏆 ${best.n} oda rekorunu kırdı: ${clock(best.t)}`, 'warn', 5000);
      },
      onTracksAsk: (id, map) => {
        const h = this.remotePlayers.history, era = h.era;
        if (map === this.activeMapId) this.mp.tellTracks(id, h.pack(), () => h.era === era);
      },
      onTracks: (data, last) => {
        this.remotePlayers.takeTracks(data);
        this.tracksNext = performance.now() + 9000;
        if (last) this.tracksAsked = 4;
      },
      onSoilReset: (_id, name) => {
        this.resetLocalSoilOnly();
        this.hud.showAlert(`🧹 ${name} çamur ve lastik izlerini sıfırladı.`, 'warn', 2200);
      },
      onWork: (work, joined) => this.jobs.sync(work, this.physics, joined),
      onWorkPaid: (id, q, n, extra, why) => this.jobs.paid(this.physics, id, q, n, extra, why),
      onWorkGive: (from, to, h) => this.jobs.given(from, to, h, this.physics),
      onFun: (msg, joined) => this.fun.hear(msg, joined),
      onWild: (msg, joined) => {
        if (msg.t === 'wild_ask') { if (msg.to === this.mp.localId) this.care.wants(String(msg.from), this.peerName(String(msg.from))); return; }
        if (msg.t === 'wild_fuel') { if (msg.to === this.mp.localId) this.care.got(this.peerName(String(msg.from)), Number(msg.l)); return; }
        if (msg.t === 'wild') this.roomWild = msg.e as Record<string, unknown> | null;
        this.wild.hear(msg, joined);
      },
      onQuest: (msg, joined) => {
        if (msg.t === 'quest') this.roomQuest = msg.q ?? null;
        this.quest.hear(msg, joined);
        this.remotePlayers.wreckPaint = this.quest.S?.k === 'ambulans' ? AMBULANCE_PAINT : '#b9a13a';
      },
      onSos: (msg, joined) => {
        if (msg.t === 'sos') this.roomSos = msg.s as SosState | null;
        this.sos.hear(msg, joined);
      },
      onStatsJoin: (room, rows, mine) => this.stats.join(room, rows, mine),
      onStats: (row, mine) => {
        this.stats.rows.set(row.id, row);
        if (mine) this.stats.id = row.id;
      },
      onSessionEnd: (rows) => {
        this.endEvening(rows);
      },
      onListed: () => this.syncLobby(),
      onStarted: () => {
        this.syncLobby();
        if (this.mp.started && this.mp.ready && !this.driving && this.garageOpen) this.hud.startDrive();
      },
      onRoomsList: (rooms) => {
        this.hud.updateMpRoomsList(rooms);
        this.hud.lobby.setRooms(rooms);
      },
      onPing: (pingMs) => {
        this.hud.setMpPing(pingMs);
      },
      onError: (code, msg) => {
        if (code === 'MAP_LOCKED') { void this.enterLockedRoom(); return; }
        this.hud.showAlert(`⚠️ ${msg}`, 'danger', 3200);
        if (this.garageOpen) this.hud.lobby.note(msg, true);
        // Turned away at the door: no waiting for a room that never comes
        if (code === 'ROOM_FULL' && !this.mp.isConnected()) this.mp.disconnect();
      }
    });

    this.mp.isDriving = () => this.driving;
    this.mp.mapCode = () => this.mapLock.code;
    this.mapLock.onOpen = () => this.mp.sendMapCode();

    // Initialize default vehicle (Ford Ranger Wildtrak V6) on calibration pad for garage showcase
    const spec = VEHICLE_SPECS[this.activeVehicleId];
    this.physics = new VehiclePhysics(this.fitted(this.activeVehicleId));
    this.physics.tirePsi = 22;
    this.physics.setDriveMode(spec.defaultMode);
    this.visual = createVehicleVisual(spec);
    this.addVehicleToScene();

    const sp = this.world.spawns.pad;
    this.physics.resetAt(sp.x, sp.z, sp.headingRad, this.world);
    this.syncInterpToCurrent();
    const startG = this.world.sampleGround(sp.x, sp.z).height;
    this.syncVisualWithPose(false, false, startG);
    this.chaseHeadingSmooth = sp.headingRad;
    this.camVertOffsetSmooth = this.interpPos.y;

    const selTpInit = document.getElementById('select-teleport') as HTMLSelectElement | null;
    if (selTpInit) selTpInit.value = this.activeSpawnId;

    this.hud = new OffroadHud({
      onPreviewVehicle: (vid, colorHex) => this.previewVehicleInGarage(vid, colorHex),
      onStartDrive: (vid, colorHex, spawnId, mapId) => {
        if (this.audio.enabled) this.audio.unlock();
        void this.startSession(vid, colorHex, spawnId, mapId);
      },
      onEnterRoom: (name, roomCode) => void this.enterRoom(name, roomCode),
      onLobbyBack: () => {
        if (this.driving) this.showSession();
        this.stats.clear();
        this.driving = false;
        if (this.mp.getStatus() !== 'offline') this.leaveRoom();
        this.hud.lobby.show('room');
      },
      onPickMap: async (map) => {
        if (!this.mp.mayControlRoom() || !(await this.mapLock.ask(map))) return false;
        // Everybody waiting in the room sees it at once. In the middle of a drive it counts from the start button on.
        if (!this.driving && this.mp.isConnected()) {
          this.mp.map = map;
          this.mp.sendMap(map);
        }
        return true;
      },
      onOpenGarage: () => {
        this.shop.drop();
        this.endFlight();
        this.garageOpen = true;
        this.winchPickerOpen = false;
        this.hud.updateWinchPickerMarkers([]);
        this.syncWinchStripHud();
        this.visual.setLights(true);
      },
      onSelectTeleport: (spawnId) => (this.inRegion ? this.callHelicopter(spawnId) : this.teleportTo(spawnId)),
      onQualityChange: (q: GraphicsQuality) => {
        this.env.applyQuality(q, this.renderer);
        this.governor.rebase();
        this.grassDensity = q === 'low' ? 0 : q === 'medium' ? 0.6 : 1;
        this.konyaaltiWorldInstance?.setGrassDensity(this.grassDensity);
        this.trailWorldInstance?.setGrassDensity(this.grassDensity);
      },
      onDriveMode: (mode) => this.handleDriveMode(mode),
      onToggleRearLock: () => this.handleRearLock(),
      onToggleFrontLock: () => this.handleFrontLock(),
      onToggleHdc: () => this.handleHdc(),
      onToggleTcs: () => this.handleTcs(),
      onWinchClick: () => this.handleWinchAction(),
      onWinchSelectHook: (hook) => {
        this.winchSelectedHook = hook;
        this.syncWinchStripHud();
      },
      onWinchSelectInitMode: (mode) => {
        this.winchInitMode = mode === 'tether' ? 'tether' : 'reel_in';
        this.syncWinchStripHud();
      },
      onWinchAutoAttach: () => this.handleWinchAutoAttach(),
      onWinchCancelPicker: () => {
        this.winchPickerOpen = false;
        this.hud.updateWinchPickerMarkers([]);
        this.syncWinchStripHud();
      },
      onWinchPickMarker: (key) => this.attachByKey(key),
      onWinchModeChange: (mode) => this.handleWinchModeChange(mode),
      onWinchDetach: () => this.handleWinchDetach(),
      onWinchDetachIncoming: (linkId) => {
        if (this.mp.isConnected()) {
          this.mp.sendWinchDetach(linkId);
        } else {
          this.roomWinchLinks.delete(linkId);
          this.syncWinchStripHud();
        }
        this.audio.playWinchClank(false);
      },
      onPsiChange: (psi) => {
        this.physics.tirePsi = psi;
      },
      onToggleManualTrans: () => {
        this.cycleLever();
      },
      onShiftUp: () => {
        this.physics.manualTrans = true;
        this.physics.shiftUp();
        this.hud.syncDrivetrainButtons(this.physics);
      },
      onShiftDown: () => {
        this.physics.manualTrans = true;
        this.physics.shiftDown();
        this.hud.syncDrivetrainButtons(this.physics);
      },
      onCycleCamera: () => this.cycleCamera(),
      onToggleLights: () => this.toggleLights(),
      onToggleXRay: () => this.toggleXRay(),
      onCycleSlowMo: () => this.cycleSlowMo(),
      onHorn: () => this.handleHorn(),
      onToggleAudio: () => {
        const nextEnabled = !this.audio.enabled;
        this.audio.setEnabled(nextEnabled);
        if (nextEnabled) {
          this.audio.unlock();
        }
        this.hud.setAudioState(this.audio.enabled);
      },
      onToggleTouch: () => {
        this.input.toggleTouchControls();
      },
      onResetSoil: () => {
        if (this.refuseRoomControl('İzleri')) return;
        this.resetLocalSoilOnly();
        if (this.mp.isConnected()) {
          this.mp.sendSoilReset();
        }
        this.audio.playMechanicalClunk(200);
        this.hud.showAlert('🧹 Çamur, bataklık ve tüm lastik izleri sıfırlandı!', 'success', 2000);
      },
      onRecover: () => this.recoverVehicle(),
      onMpJoin: (name, roomCode) => {
        if (this.audio.enabled) this.audio.unlock();
        this.mp.connectAndJoin(roomCode, {
          name,
          vehicleId: this.activeVehicleId,
          color: this.activeColorHex
        });
      },
      onEndSession: () => {
        if (this.mp.isConnected()) { this.mp.sendSessionEnd(); return; }
        this.endEvening();
      },
      onMpLeave: () => {
        this.showSession();
        this.stats.clear();
        this.leaveRoom();
        this.hud.showAlert('Odadan çıkıldı (Solo mod).', 'warn', 1800);
      },
      onMpCopyLink: () => this.copyInviteLink(),
      onMpSendChat: (text) => this.mp.sendChat(text),
      onMpTeleportToPeer: (peerId) => this.teleportToPeer(peerId),
      onMpWatch: (peerId) => this.watchFriend(peerId),
      onHardness: (n) => { this.settingsPanel.setHard(n); this.shareRoomSettings(); },
      mayOpenGarage: () => {
        if (!this.lift.busy) return true;
        this.hud.showAlert('Helikopter aracı bırakınca garaj açılır', 'warn', 2400);
        return false;
      },
      startsOf: (map) => {
        const course = COURSES[map];
        if (!course?.region) return null;
        // In the middle of a drive the truck stays where it is
        if (this.driving && map === this.activeMapId) return [[HERE, 'Aracın durduğu yer']];
        const known = knownPlaces(map);
        return course.spawns.filter(([id], i) => i === 0 || known.has(id));
      },
      flights: () => (this.inRegion ? this.trips().map((t) => ({ id: t.id, text: t.known ? `${t.name}: ${t.text}` : `${t.name}: keşfedilmedi`, can: t.can })) : null),
      tripTo: (peerId) => {
        if (!this.inRegion) return '📍 Yanına Git';
        const t = this.placeNear(peerId);
        return t?.can ? `🚁 Yakınına uç • ${lira(t.price)}` : '🚁 Yakınına uç';
      },
      onStartPressed: () => {
        if (this.mp.mayStart()) return true;
        if (this.mp.isConnected()) this.mp.sendReady(!this.mp.ready);
        this.syncLobby();
        return false;
      },
      onToggleListed: () => this.mp.sendListed(!this.mp.listed),
      onMpRequestRooms: () => this.mp.requestRoomsList()
    });

    this.input = new InputManager(canvas, {
      onDriveMode: (mode) => {
        if (this.isUiModalOpen()) return;
        this.handleDriveMode(mode);
      },
      onToggleRearLock: () => {
        if (this.isUiModalOpen()) return;
        this.handleRearLock();
      },
      onToggleFrontLock: () => {
        if (this.isUiModalOpen()) return;
        this.handleFrontLock();
      },
      onToggleTcs: () => {
        if (this.isUiModalOpen()) return;
        this.handleTcs();
      },
      onToggleHdc: () => {
        if (this.isUiModalOpen()) return;
        this.handleHdc();
      },
      onLever: () => { if (!this.isUiModalOpen()) this.cycleLever(); },
      onShiftUp: () => {
        if (this.isUiModalOpen()) return;
        this.physics.manualTrans = true;
        this.physics.shiftUp();
        this.hud.syncDrivetrainButtons(this.physics);
      },
      onShiftDown: () => {
        if (this.isUiModalOpen()) return;
        this.physics.manualTrans = true;
        this.physics.shiftDown();
        this.hud.syncDrivetrainButtons(this.physics);
      },
      onWinchAction: () => {
        if (this.isUiModalOpen()) return;
        this.handleWinchAction();
      },
      onWinchSwitchHook: () => {
        if (this.isUiModalOpen()) return;
        this.handleWinchSwitchHook();
      },
      onWinchRelease: () => {
        if (this.isUiModalOpen()) return;
        this.handleWinchDetach();
      },
      onCycleCamera: () => {
        if (this.isUiModalOpen()) return;
        this.cycleCamera();
      },
      onToggleLights: () => {
        if (this.isUiModalOpen()) return;
        this.toggleLights();
      },
      onToggleXRay: () => {
        if (this.isUiModalOpen()) return;
        this.toggleXRay();
      },
      onCycleSlowMo: () => {
        if (this.isUiModalOpen()) return;
        this.cycleSlowMo();
      },
      onHorn: () => {
        if (this.isUiModalOpen()) return;
        this.handleHorn();
      },
      onRecover: () => {
        if (this.isUiModalOpen()) return;
        this.recoverVehicle();
      },
      onPadAction: (a) => this.handlePadAction(a),
      onToggleHud: () => {
        if (this.isUiModalOpen()) return;
        this.hud.cycleHudLevel();
      },
      onToggleSettings: () => {
        if (!this.garageOpen) this.settingsPanel.toggle();
      },
      onPhoto: () => this.togglePhoto(),
      onToggleMap: () => this.toggleMap(),
      onToggleWork: () => {
        if (!this.garageOpen && !this.settingsPanel.open) this.workPanel.toggle();
      },
      onPsiStep: (d) => {
        if (this.isUiModalOpen()) return;
        this.hud.stepPsi(d);
      },
      onOrbitDelta: (dx, dy) => {
        if (this.spect.on) { this.spect.orbit(dx, dy); return; }
        if (this.isUiModalOpen()) return;
        if (CAMERA_MODES[this.camModeIdx] === 'cockpit') {
          this.lookYaw = Math.max(-2.7, Math.min(2.7, this.lookYaw - dx * 0.0042));
          this.lookPitch = Math.max(-0.75, Math.min(0.85, this.lookPitch + dy * 0.0034));
          this.orbitIdleTimer = 1.5;
          return;
        }
        // Whole turns are dropped: back behind the truck it goes the short way
        this.orbitYaw = wrapAnglePi(this.orbitYaw - dx * 0.0065);
        this.orbitPitch = Math.max(-0.04, Math.min(1.25, this.orbitPitch + dy * 0.005));
        this.orbitIdleTimer = 1.5;
      },
      onAnyUserInteraction: () => {
        if (this.audio.enabled) this.audio.unlock();
      }
    });

    this.settingsPanel = new SettingsPanel(this.input);
    this.settingsPanel.onDamage = () => {
      window.clearTimeout(this.shareTimer);
      this.shareTimer = window.setTimeout(() => this.shareRoomSettings(), 300);
    };
    this.radio = new Radio(this.mp, {
      onChange: () => this.radioPanel?.refresh(),
      onNotice: (text, kind) => this.hud.showAlert(text, kind, 5000),
      nameOf: (id) => this.remotePlayers.getPeerSummaries(this.interpPos).find((p) => p.id === id)?.name ?? 'Oyuncu',
      qualityOf: (id) => this.radioQuality(id)
    });
    this.radioPanel = new RadioPanel(this.radio, () => !this.garageOpen);
    this.syncCameraUi();

    window.addEventListener('resize', () => this.onResize());
    window.addEventListener(
      'wheel',
      (e) => {
        if (this.spect.on && e.target === canvas) { this.spect.zoom(e.deltaY); return; }
        if (this.isUiModalOpen()) return;
        if (e.target !== canvas) return;
        const view = CAMERA_MODES[this.camModeIdx];
        if (view === 'cockpit') {
          this.settingsPanel.setCockpitFov(this.input.settings.cockpitFov + e.deltaY * 0.02);
          return;
        }
        if (this.chasing) {
          this.camRig.chaseDist = Math.max(3.4, Math.min(14, this.camRig.chaseDist + e.deltaY * 0.005));
          return;
        }
        // Allow zooming right up to 2.2m to inspect tire lugs, rocks & suspension arms!
        this.orbitDist = Math.max(2.2, Math.min(14, this.orbitDist + e.deltaY * 0.005));
      },
      { passive: true }
    );

    this.hud.syncDrivetrainButtons(this.physics);
    this.updateCamera(0);
    void this.warmUpShaders().then(() => {
      this.lastTime = performance.now();
      this.animate();
      void this.loader.done();
    });
  }

  /** The parts on the truck: its owner's, or those tried on in the workshop */
  private worn(vid: VehicleId): ReadonlySet<UpgradeId> { return this.shop?.trying ?? this.loan?.own ?? this.career.has(vid); }
  private wornLook(vid: VehicleId): string { return this.shop?.tryingLook ?? (this.loan ? this.loan.look ?? '' : this.career.look(vid)); }
  private isMe(id: string): boolean { return id === 'ben' || id === this.mp.localId; }

  /** D, then S where the lever has one, then by hand, and round again */
  private cycleLever(): void {
    const p = this.physics;
    if (p.manualTrans) p.manualTrans = p.sportShift = false;
    else if (p.spec.sport && !p.sportShift) p.sportShift = true;
    else { p.sportShift = false; p.manualTrans = true; }
    this.hud.syncDrivetrainButtons(p);
    this.hud.showAlert(p.manualTrans ? 'Manuel Vites Aktif (Q/E veya +/−)' : p.inSport ? 'S: Sport Vites Aktif, vitesi yüksek devirde atar' : 'Otomatik Vites Aktif', 'success', 1800);
  }

  /** Changes into the truck of a friend, or back into the own one. Parts and money of the garage stay as they are. */
  private lend(l: Loan | null): void {
    const was = this.loan, to = l ?? (was ? { vehicle: was.home.vehicle, color: was.home.color } : null), p = this.physics;
    if (!to) return;
    this.loan = l ? { ...l, home: was?.home ?? { vehicle: this.activeVehicleId, color: this.activeColorHex } } : null;
    this._fwd.set(0, 0, 1).applyQuaternion(p.quaternion);
    const at = l?.at ?? { x: p.position.x, z: p.position.z, h: Math.atan2(this._fwd.x, this._fwd.z) }, psi = p.tirePsi, mode = p.driveMode, manual = p.manualTrans, spec = VEHICLE_SPECS[to.vehicle];
    (this.visual as DisposableVisualRig).dispose?.();
    this.scene.remove(this.visual.root);
    this.activeVehicleId = to.vehicle;
    this.activeColorHex = to.color;
    p.initFromSpec(this.fitted(to.vehicle));
    p.tirePsi = psi;
    p.manualTrans = manual;
    p.setDriveMode(mode);
    this.visual = createVehicleVisual(spec, to.color);
    this.addVehicleToScene();
    this.visual.setLights(this.lightsOn);
    this.visual.setXRay(this.xrayOn);
    p.resetAt(at.x, at.z, at.h, this.world);
    this.jobs.reseat(p, to.vehicle);
    this.syncInterpToCurrent();
    this.chaseHeadingSmooth = at.h;
    this.hud.syncDrivetrainButtons(p);
    if (this.mp.isConnected()) this.mp.sendProfile(this.hud.getLocalPlayerName(), to.vehicle, to.color);
  }

  /** Where trucks are mended: at the workshops, and at the posts along a course */
  private get repairs(): Record<string, { x: number; z: number; shop?: true }> {
    const own = this.shop.doors, c = COURSES[this.activeMapId];
    if (!c || c.region) return own;
    if (this.posts.of !== this.world || this.posts.n !== Object.keys(own).length) this.posts = { of: this.world, n: Object.keys(own).length, all: { ...this.world.spawns, ...own } };
    return this.posts.all;
  }
  private posts: { of: unknown; n: number; all: Record<string, { x: number; z: number; shop?: true }> } = { of: null, n: 0, all: {} };

  /** The current truck with the parts its owner has bought; also hands them to fuel and tyres. */
  private fitted(vid: VehicleId): VehicleSpec {
    const own = this.worn(vid), c = this.condition, share = c.fuel / c.tank;
    c.tank = TANK_L * tankOf(own);
    c.fuel = share * c.tank;
    c.blow = blowOf(own);
    return tuned(VEHICLE_SPECS[vid], own);
  }

  /** After buying or selling a part: same place, same switches, other truck underneath. */
  private refit(): void {
    const p = this.physics, { tirePsi: psi, driveMode: mode, manualTrans: manual } = p, wear = p.axles.wear.slice(), broken = p.axles.broken, x = p.position.x, z = p.position.z;
    this._fwd.set(0, 0, 1).applyQuaternion(p.quaternion);
    const heading = Math.atan2(this._fwd.x, this._fwd.z);
    p.initFromSpec(this.fitted(this.activeVehicleId));
    p.tirePsi = psi;
    p.manualTrans = manual;
    p.setDriveMode(mode);
    p.axles.wear.set(wear);
    p.axles.broken = broken;
    p.resetAt(x, z, heading, this.world);
    if (!this.shop.on) this.jobs.reseat(p, this.activeVehicleId);
    this.syncInterpToCurrent();
    this.syncExtras();
    this.hud.syncDrivetrainButtons(p);
  }

  private syncExtras(): void {
    if (!this.extras || !this.physics) return;
    const own = this.worn(this.activeVehicleId);
    this.extras.set(this.jobs.cargoOnBoard?.id ?? null, own, this.wornLook(this.activeVehicleId));
    this.physics.tyreGrip = own.has('atTires') || own.has('mudTires') ? (s) => tyreGrip(own, s) : null;
    this.physics.claws = own.has('mudTires');
    this.physics.tread = treadOf(own);
    for (const s of this.visual.spotLights) s.distance = lampReach(own);
  }

  /** The truck fills a quarter of the screen: drawn first, it saves shading the ground behind it. */
  private addVehicleToScene(): void {
    this.visual.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.renderOrder === 0 && !(m.material as THREE.Material).transparent) m.renderOrder = -8;
    });
    this.scene.add(this.visual.root);
    this.extras = new TruckExtras(this.visual.bodyGroup, this.activeVehicleId, this.visual);
    this.duck = null;
    this.syncExtras();
  }

  /** Compiles everything in the scene on the driver's threads while the page stays responsive. */
  private async warmUpShaders(): Promise<void> {
    // Not compileAsync(): it throws inside a timer and never resolves when a material is disposed while compiling
    // (picking another truck during startup), which left the screen black.
    const pending = this.renderer.compile(this.scene, this.camera) as unknown as Set<THREE.Material>;
    // The trailers get ready while the driving begins. Only who has one on the hook waits for it
    if (this.jobs?.region) {
      // Nothing to build when the helicopter comes
      const h = helicopterModel(), all = new THREE.Group().add(h.hull, h.rotor, h.tail);
      for (const m of this.renderer.compile(all, this.camera, this.scene) as unknown as Set<THREE.Material>) {
        pending.add(m);
        const { map, bumpMap } = m as THREE.MeshPhysicalMaterial;
        for (const t of [map, bumpMap]) if (t) this.renderer.initTexture(t);
      }
      const van = trailerSample().then((v) => this.renderer.compile(v, this.camera, this.scene) as unknown as Set<THREE.Material>);
      if (this.jobs.towing) for (const m of await van) pending.add(m);
    }
    const deadline = performance.now() + 8000;
    while (pending.size > 0 && performance.now() < deadline) {
      for (const m of pending) {
        const program = (this.renderer.properties.get(m) as { currentProgram?: { isReady(): boolean } }).currentProgram;
        if (!program || program.isReady()) pending.delete(m);
      }
      if (pending.size > 0) await new Promise((r) => setTimeout(r, 10));
    }
  }

  private toggleMap(): void {
    if (this.bigMap.open) this.bigMap.toggle(false);
    else if (!this.bigMap.ready) { if (!this.garageOpen) this.hud.showAlert('Test alanı küçük, haritası yok', 'warn', 2000); }
    else if (!this.isUiModalOpen()) this.bigMap.toggle(true);
  }

  /** The missions of the radio on the same page */
  private questPage(): Parameters<typeof storyPage>[3] {
    const Q = this.quest, can = Q.possible;
    return {
      text: Q.running ? 'Şu anda bir görev sürüyor.' : can ? 'Serbest gezerken sırayla telsizden gelir. İstediğini şimdi de başlatabilirsin.' : this.mp.mayControlRoom() ? 'Serbest gezerken telsizden gelir. Önce eldeki iş bitsin.' : 'Serbest gezerken telsizden gelir. Oda kurucusu buradan da başlatabilir.',
      list: KINDS.map((k) => ({ icon: QUEST_INFO[k].icon, name: QUEST_INFO[k].name, done: Q.done(k), run: can ? () => { if (Q.start(k)) this.workPanel.toggle(false); else this.hud.showAlert('📻 Şu an buraya uygun bir yer bulunamadı, biraz ilerleyip yeniden dene', 'warn', 4000); } : null }))
    };
  }

  /** The emergency on the page of the story */
  private sosPage(): { text: string; buttons: Array<{ label: string; run: () => void }> } {
    const S = this.sos, leads = this.mp.mayControlRoom(), done = (f: () => void) => () => { f(); this.workPanel.toggle(false); }, Q = this.quest;
    if (Q.running) return { text: `Telsiz görevi sürüyor: ${QUEST_INFO[Q.S!.k].name}.`, buttons: leads ? [{ label: 'Görevi iptal et', run: done(() => Q.stop()) }] : Q.busy ? [{ label: 'Görevden ayrıl', run: done(() => Q.leave()) }] : [] };
    if (S.running) return { text: S.busy ? 'Hastalar sizi bekliyor.' : 'Ekip görevde.', buttons: [...(leads ? [{ label: 'Görevi iptal et', run: done(() => S.stop()) }] : S.busy ? [{ label: 'Görevden ayrıl', run: done(() => S.leave()) }] : [])] };
    if (!leads) return { text: 'Serbest gezerken telsizden gelir. Oda kurucusu hemen de çağırabilir.', buttons: [] };
    if (!S.possible) return { text: 'Serbest gezerken telsizden gelir. Önce eldeki iş bitsin.', buttons: [] };
    return { text: 'Köylerden hasta haberi serbest gezerken telsizden gelir. Beklemek istemezsen telsizi şimdi dinle.', buttons: [{ label: 'Telsizi dinle', run: done(() => { S.call(); }) }] };
  }

  private togglePhoto(): void {
    if (!this.garageOpen && !this.settingsPanel.open && !this.workPanel.open && !this.shop.on) this.photo.toggle();
  }

  private isUiModalOpen(): boolean {
    if (this.garageOpen || this.loader.on) return true;
    if (this.settingsPanel?.open || this.workPanel.open || this.photo.open || this.stage || this.shop?.on) return true;
    const helpModal = document.getElementById('help-modal');
    return Boolean(helpModal && !helpModal.classList.contains('hidden'));
  }

  private getDefaultDriveModeForSpawn(spawnId: string): DriveMode {
    if (this.activeMapId === 'konyaalti_feslikan') {
      return spawnId === 'caglarca' || spawnId === 'orman_gecidi' ? '4H' : this.physics.spec.defaultMode;
    }
    if (COURSES[this.activeMapId]) return '4H';
    return spawnId === 'pad' ? this.physics.spec.defaultMode : '4L';
  }

  /** Tells on the cover what comes next, and gives it time to appear */
  private async loading(text: string): Promise<void> { this.loader.step(text); await new Promise((r) => setTimeout(r, 30)); }

  /** Covers the screen until the map is there; says who of the friends is on the way or there already */
  private cover(mapId: MapId): Promise<void> {
    const title = document.querySelector(`.map-card[data-map="${mapId}"] .mc-title`)?.textContent ?? '', near = mapId === this.activeMapId || mapId === 'proving_ground';
    const peers = this.mp.isConnected() ? this.remotePlayers.getPeerSummaries(this.interpPos) : [], there = peers.filter((p) => p.driving), who = there.length ? there : peers, names = who.slice(0, 3).map((p) => p.name).join(', ') + (who.length > 3 ? ` ve ${who.length - 3} kişi` : '');
    return this.loader.show(title, mapId, who.length ? `👥 ${names} ${there.length ? 'orada seni bekliyor' : 'seninle geliyor'}` : '', near ? 1800 : mapId === 'dort_diyar' ? 14000 : 8000);
  }

  private async ensureMapLoaded(mapId: MapId): Promise<boolean> {
    if (this.activeMapId === mapId) return true;
    if (!(await this.mapLock.ask(mapId))) return false;
    if (this.isLoadingMap) return false;
    this.shop.drop();

    if (mapId === 'proving_ground') {
      for (const w of [this.konyaaltiWorldInstance, this.trailWorldInstance]) if (w) w.group.visible = false;
      this.trailRun?.show(false);
      this.provingGroundWorld.group.visible = true;
      this.world = this.provingGroundWorld;
      this.activeMapId = 'proving_ground';
      this.camera.near = 0.12;
      this.camera.far = 1100;
      this.camera.updateProjectionMatrix();
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.density = 0.0009;
      }
      this.remotePlayers.setWorld(this.world);
      this.winchVisuals.setWorld(this.world);
      this.gpsMiniMap.setNavData(null);
      this.bigMap.setNavData(null);
      this.quest.reset();
      this.sos.reset();
      this.replay.forget();
      this.fun.reset(false);
      this.wild.reset();
      this.fauna.setWorld(this.world, mapId);
      this.jobs.setWorld(this.world, null, this.physics);
      this.shop.setWorld(this.world, mapId);
      this.ghost.load(null);
      this.hud.syncTeleportDropdown('proving_ground', undefined, 'rocks');
      return true;
    }

    // Load real 1:1 Antalya Konyaaltı -> Feslikan Yaylası map JSON (cached after first fetch!)
    this.isLoadingMap = true;
    const course = COURSES[mapId], trailMap = course !== undefined;
    try {
      if (course && this.trailWorldInstance?.mapId !== mapId) {
        const trail = await course.make(async (text) => { this.loader.step(text); await new Promise((r) => setTimeout(r, 30)); }), old = this.trailWorldInstance;
        await this.loading('Arazi ve ağaçlar yerleşiyor…');
        this.trailWorldInstance = new KonyaaltiFeslikanWorld(trail.mapData(), this.renderer, this.textures, null, trail);
        this.trailWorldInstance.setGrassDensity(this.grassDensity);
        this.scene.add(this.trailWorldInstance.group);
        // Only one course is kept: each takes a lot of memory.
        if (old) { this.scene.remove(old.group); old.dispose(); }
        this.trailRun?.dispose();
        this.trailRun = new TrailRun(trail, (m, l, ms) => this.hud.showAlert(m, l, ms));
        this.trailRun.onFinish = (time, record) => {
          const prize = Math.round((trail.length / 1000) * (record ? 80 : 50));
          this.career.earn(prize);
          this.ghost.finish(time, this.activeVehicleId);
          const lap = { m: trail.mapId, v: this.activeVehicleId, n: this.hud.getLocalPlayerName(), t: time };
          this.records.merge(this.boardRoom, [lap]);
          this.mp.sendLaps([lap]);
          window.setTimeout(() => this.hud.showAlert(`💰 Tur ödülü: +${lira(prize)}`, 'success', 4000), 4500);
        };
      }
      if (!trailMap && !this.konyaaltiDataCache) {
        const res = await fetch('/maps/konyaalti_feslikan.json');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        this.konyaaltiDataCache = (await res.json()) as KonyaaltiMapJson;
      }
      if (!trailMap && !this.konyaaltiWorldInstance) {
        // The map also works without the town plan, only with plain blocks.
        const city = await fetch('/maps/konyaalti_city.json').then((r) => (r.ok ? (r.json() as Promise<CityJson>) : null)).catch(() => null);
        await this.loading('Şehir ve yollar kuruluyor…');
        this.konyaaltiWorldInstance = new KonyaaltiFeslikanWorld(this.konyaaltiDataCache!, this.renderer, this.textures, city);
        this.konyaaltiWorldInstance.setGrassDensity(this.grassDensity);
        this.scene.add(this.konyaaltiWorldInstance.group);
      }
      this.provingGroundWorld.group.visible = false;
      const next = (trailMap ? this.trailWorldInstance : this.konyaaltiWorldInstance)!;
      for (const w of [this.konyaaltiWorldInstance, this.trailWorldInstance]) if (w) w.group.visible = w === next;
      this.trailRun?.show(trailMap && !course?.region);
      this.world = next;
      this.activeMapId = mapId;
      this.camera.near = 0.4;
      this.camera.far = 9500;
      this.camera.updateProjectionMatrix();
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.density = 0.00022;
      }
      this.remotePlayers.setWorld(this.world);
      this.winchVisuals.setWorld(this.world);
      this.ghost.load(course && !course.region ? mapId : null);
      this.quest.reset();
      this.sos.reset();
      this.replay.forget();
      this.fun.reset(false);
      this.wild.reset();
      this.fauna.setWorld(this.world, mapId);
      this.jobs.setWorld(this.world, course ? this.trailRun!.trail : null, this.physics);
      this.world.moving = this.movers;
      this.shop.setWorld(this.world, mapId);
      if (this.roomSos) this.sos.sync(this.roomSos, true);
      if (this.roomQuest) this.quest.hear({ t: 'quest', q: this.roomQuest }, true);
      if (this.roomWild) this.wild.hear({ t: 'wild', e: this.roomWild }, true);
      await this.loading('Işık ve gölgeler hazırlanıyor…');
      await this.warmUpShaders();
      this.gpsMiniMap.setNavData(next.getMapNavData());
      this.bigMap.setNavData(next.getMapNavData());
      this.hud.syncTeleportDropdown(mapId, undefined, Object.keys(next.spawns)[0]);
      return true;
    } catch (err) {
      this.hud.showAlert(`Harita yüklenemedi: ${(err as Error).message}`, 'danger', 3500);
      return false;
    } finally {
      this.isLoadingMap = false;
    }
  }

  private async startSession(
    vid: VehicleId,
    colorHex: string,
    spawnId: string,
    mapId: MapId
  ): Promise<void> {
    // A guest drives on the map of the room, whatever card was picked in the garage.
    const roomMap = !this.mp.mayControlRoom() ? this.mp.roomMap : null, moved = roomMap !== null && roomMap !== mapId;
    if (moved) mapId = roomMap;
    if (!(await this.mapLock.ask(mapId))) {
      this.hud.openGarage();
      return;
    }
    // Back to where the truck stands in the garage's own map needs no cover
    if (mapId !== this.activeMapId || spawnId !== HERE || vid !== this.activeVehicleId) await this.cover(mapId);
    if (!(await this.ensureMapLoaded(mapId))) {
      this.loader.hide();
      this.hud.openGarage();
      return;
    }
    if (moved) {
      spawnId = Object.keys(this.world.spawns)[0];
      this.refuseRoomControl('Haritayı');
    }
    this.endFlight();
    this.mp.map = mapId;
    this.garageOpen = false;
    this.driving = true;
    this.mp.ready = false;
    this.spawnVehicle(vid, colorHex, spawnId);
    if (this.mp.isConnected()) {
      this.applySafeSpawnOffsetIfOccupied(this.mp.localSlot);
      this.mp.sendProfile(this.hud.getLocalPlayerName(), vid, colorHex);
      this.mp.sendMap(mapId);
      if (this.mp.isHost()) this.mp.sendStart();
    }
    if (this.loader.on) await this.loader.done();
  }

  /** First step of the start screen; the second one opens as soon as the room has answered. */
  private async enterRoom(name: string, roomCode: string | null): Promise<void> {
    if (this.audio.enabled) this.audio.unlock();
    // The usual map needs the code; who does not have it starts with one that is open to everybody
    await Promise.race([this.mapLock.known, new Promise((r) => setTimeout(r, 2000))]);
    if (this.mapLock.isLocked(this.hud.selectedMap)) this.hud.selectMap('orman_bolgesi');
    if (roomCode === null) {
      if (this.mp.getStatus() !== 'offline') this.leaveRoom();
      this.syncLobby();
      this.hud.lobby.show('garage');
      return;
    }
    this.hud.lobby.note('Odaya bağlanılıyor…');
    window.setTimeout(() => {
      if (this.garageOpen && this.mp.getStatus() === 'connecting') this.hud.lobby.note('Sunucu uyanıyor, bu bir dakika sürebilir…');
    }, 5000);
    this.mp.map = this.hud.selectedMap;
    this.mp.connectAndJoin(roomCode, { name, vehicleId: this.activeVehicleId, color: this.activeColorHex });
  }

  private showSession(rows?: StatRow[]): void {
    const all = this.stats.table(this.hud.getLocalPlayerName(), this.activeColorHex, rows);
    if (all.some((r) => r.n.some((v, i) => v >= (i === 7 ? 50 : 1)))) this.board.show(all, this.stats.id);
    else if (!this.garageOpen) this.hud.showAlert('Bu oturumda henüz sayılacak bir şey olmadı', 'warn', 2600);
  }

  /** The best moments of the evening, then who broke what */
  private endEvening(rows?: StatRow[]): void {
    const all = this.stats.table(this.hud.getLocalPlayerName(), this.activeColorHex, rows), id = this.stats.id, clips = this.replay.best();
    this.stats.restart();
    const table = (): void => {
      if (all.some((r) => r.n.some((v, i) => v >= (i === 7 ? 50 : 1)))) this.board.show(all, id);
      else if (!this.garageOpen) this.hud.showAlert('Bu oturumda henüz sayılacak bir şey olmadı', 'warn', 2600);
    };
    this.replay.clips = [];
    this.replayClip = null;
    this.spect.stop();
    if (!clips.length || !this.driving || this.garageOpen || this.shop.on || this.lift.busy || this.stage || this.isLoadingMap) { table(); return; }
    this.workPanel.toggle(false);
    if (this.settingsPanel.open) this.settingsPanel.toggle();
    if (this.photo.open) this.photo.toggle(false);
    this.replay.play(clips, table);
  }

  private watchReplay(): void {
    const c = this.replayClip;
    if (!c || this.elapsed > this.replayUntil || this.garageOpen || this.isUiModalOpen() || this.lift.busy) return;
    if (this.physics.velocity.length() > 1.5) { this.hud.showAlert('Tekrarı izlemek için önce dur', 'warn', 2000); return; }
    this.replayClip = null;
    this.replay.play([c]);
  }

  /** One rides along only while the own truck stands and nobody needs it */
  private get mayWatch(): boolean { return this.driving && !this.garageOpen && !this.isLoadingMap && !this.shop.on && !this.lift.busy && !this.carried && this._externalWinchConstraints.length === 0; }
  private watchFriend(id: string | null = null): void {
    if (this.spect.on || this.isUiModalOpen() || !this.mayWatch) return;
    if (!this.remotePlayers.watchable().length) { this.hud.showAlert('Yolda izlenecek arkadaş yok', 'warn', 2000); return; }
    if (this.physics.velocity.length() > 1.5) { this.hud.showAlert('Arkadaşını izlemek için önce dur', 'warn', 2000); return; }
    this.winchPickerOpen = false;
    this.hud.updateWinchPickerMarkers([]);
    this.bigMap.toggle(false);
    this.spect.open(id, this.interpPos);
  }

  /** Offers the view of those who are still driving, and tells the driver that somebody is looking on */
  private updateWatching(dt: number): void {
    if (this.spect.on && (!this.mp.isConnected() || !this.mayWatch || this.film.on || this.replay.on)) {
      const roped = this._externalWinchConstraints.length > 0;
      this.spect.stop();
      if (roped) this.hud.showAlert('🪢 Aracına halat bağlandı, direksiyona döndün', 'warn', 3500);
    }
    if ((this.watchTimer -= dt) > 0) return;
    this.watchTimer = 0.4;
    const late = this.mp.isConnected() && this.trailRun?.finished && this.mayWatch && !this.stage ? this.remotePlayers.watchable().filter((f) => f.run && !f.run.done) : [];
    this.watchChip.classList.toggle('hidden', late.length === 0);
    if (late.length) this.watchChip.firstChild!.textContent = late.length === 1 ? `👁 ${late[0].name} hâlâ yolda ` : `👁 ${late.length} arkadaşın hâlâ yolda `;
    const by = this.mp.isConnected() && this.mp.localId ? this.remotePlayers.watchersOf(this.mp.localId).join(', ') : '';
    if (by && by !== this.watchedBy && by.length >= this.watchedBy.length) this.hud.showAlert(`👁 ${by} seni izliyor`, 'success', 3000);
    this.watchedBy = by;
  }

  /** The own truck and all others as they stand in the picture */
  private actors(): Actor[] {
    const p = this.physics, three = (v: THREE.Vector3): number[] => [v.x, v.y, v.z], inv = this._netInvQuat.copy(this.interpQuat).invert(), j = this.jobs;
    const me: Actor = {
      id: this.mp.localId ?? 'ben', name: this.hud.getLocalPlayerName(), v: this.activeVehicleId, color: this.activeColorHex, p: three(this.interpPos), q: this.interpQuat.toArray(),
      h: this.interpHubPos.map((h) => this._netLocalHub.copy(h).sub(this.interpPos).applyQuaternion(inv).y), sp: [...this.interpSpin], mc: p.wheels.map((w) => w.mudCoat), bd: this.dirt.value, st: 0.5 * (this.interpSteer[0] + this.interpSteer[1]), psi: p.tirePsi,
      brake: Boolean((p as ExtendedVehiclePhysics).isBraking), rev: p.gear === -1, lights: this.lightsOn, axles: p.axles.broken, cargo: j.cargoOnBoard?.id ?? null, parts: packUpgrades(this.loan?.own ?? this.career.has(this.activeVehicleId)), look: this.loan ? this.loan.look : this.career.look(this.activeVehicleId), trailer: j.trailer?.report() ?? null
    }, out = [me, ...this.remotePlayers.actors()], w = j.wreck?.physics;
    if (w) { const at = inv.copy(w.quaternion).invert(); out.push({ id: 'wreck', name: '', v: w.spec.id as VehicleId, color: '#b9a13a', p: three(w.position), q: w.quaternion.toArray(), h: w.wheels.map((o) => this._netLocalHub.copy(o.worldHubPos).sub(w.position).applyQuaternion(at).y), sp: w.wheels.map((o) => o.spinAngle), mc: [0.4, 0.4, 0.4, 0.4], st: 0, psi: 12, brake: false, rev: false, lights: true, axles: 3, cargo: null, parts: 0, trailer: null }); }
    return out;
  }

  /** The winch reels in a friend's truck that lies on its side or roof */
  private turnsFriend(): boolean {
    const w = this.physics.winch;
    if (!w.active || !w.isPeerTarget || w.mode !== 'reel_in') return false;
    for (const l of this.roomWinchLinks.values()) if (l.targetKind === 'peer' && l.ownerId === this.mp.localId) return this.remotePlayers.isLying(l.targetId);
    return false;
  }

  /** Wild animals: they hear and see every truck of the room */
  private updateFauna(simDt: number): void {
    if (this.isLoadingMap || this.replay.on) return;
    const F = this.fauna, p = this.physics, T = this.threats, spots = this.peerSpots;
    const on = this.driving && !this.garageOpen && !this.shop.on && !this.carried;
    T.length = spots.length = 0;
    this._fwd.set(0, 0, 1).applyQuaternion(this.interpQuat);
    const l = Math.hypot(this._fwd.x, this._fwd.z) || 1;
    T.push({ x: this.interpPos.x, z: this.interpPos.z, vx: p.velocity.x, vz: p.velocity.z, fx: this._fwd.x / l, fz: this._fwd.z / l, speed: p.velocity.length() });
    if (this.mp.isConnected()) this.remotePlayers.trucks((at, q, v) => {
      this._fwd.set(0, 0, 1).applyQuaternion(q);
      const m = Math.hypot(this._fwd.x, this._fwd.z) || 1;
      T.push({ x: at.x, z: at.z, vx: v[0], vz: v[2], fx: this._fwd.x / m, fz: this._fwd.z / m, speed: Math.hypot(v[0], v[2]) });
      spots.push(at);
    });
    if (this.mp.isConnected()) this.remotePlayers.herds((id, text, at) => F.hear(id, text, this.interpPos.x, this.interpPos.z, at));
    F.update(simDt, this.camera, this.interpPos.x, this.interpPos.z, T, on);
  }

  /** What friends make of an evening: rolled over trucks, dares, the duck, hot brakes. Once per frame. */
  private updateTogether(simDt: number): void {
    const p = this.physics, on = this.driving && !this.garageOpen && !this.shop.on && !this.carried, moving = p.velocity.length(), team = this.mp.isConnected() && this.remotePlayers.getCount() > 0;
    if (on && (!this.stage || this.spect.on)) this.replay.record(this.elapsed, () => ({ a: this.actors(), ropes: this._cableRequests.flatMap((r) => [r.startPos.x, r.startPos.y, r.startPos.z, r.endPos.x, r.endPos.y, r.endPos.z, r.restLength, r.tensionRatio]), w: this.fauna.seen(p.position.x, p.position.z) }));
    this.replayChip.classList.toggle('hidden', !this.replayClip || this.elapsed > this.replayUntil || !on);
    this.fun.update(simDt, p, on && !this.stage);
    // On its side: who can help, and how
    for (const l of this.roomWinchLinks.values()) if (l.targetKind === 'peer' && l.targetId === this.mp.localId) this.puller = l.ownerId;
    this.overFor = on && this.righting.lying && moving < 1.5 ? this.overFor + simDt : 0;
    if (this.overFor > 1.6 && this.elapsed > this.hintAt) {
      this.hintAt = this.elapsed + 30;
      const roped = this._externalWinchConstraints.length > 0 || p.winch.active;
      if (!roped) this.hud.showAlert(team ? '🙃 Devrildin: arkadaşın yanına gelip halat bağlasın ve çeksin. ⌫ düzeltir ama motoru yıpratır' : '🙃 Devrildin: vinci yandaki bir ağaca bağla (V) ya da ⌫ ile düzelt', 'warn', 6000);
      else if (this.righting.along) this.hud.showAlert('🪢 Halat boydan çekiyor: çeken araç yana geçsin', 'warn', 4000);
    }
    if (on && this.righting.righted(p)) {
      const by = this.puller && this._externalWinchConstraints.length ? this.puller : '';
      this.fun.flipped(by);
      this.hud.showAlert(by ? `💪 ${this.peerName(by)} seni tekerlerinin üstüne çevirdi!` : '💪 Araç yeniden tekerlerinin üstünde!', 'success', 4000);
      this.audio.playMechanicalClunk(110);
    }
    if (this.fun.dare?.phase === 'run' && (p.winch.active || this._externalWinchConstraints.length > 0)) this.fun.gaveUp('winch');
    // The duck of shame
    const mine = this.fun.duck !== null && this.fun.duck === this.mp.localId;
    if (mine) {
      const knock = Math.max(0, this.impactFelt - 1.4) + Math.max(0, ...p.wheels.map((w) => w.compVel - 1.4));
      (this.duck ??= new Duck(this.visual.bodyGroup, this.activeVehicleId)).update(simDt, Math.min(4, knock));
      if (knock > 0.5 && this.elapsed > this.squeakAt) { this.squeakAt = this.elapsed + 9; this.audio.playSqueak(); }
    } else if (this.duck) { this.duck.dispose(); this.duck = null; }
    // A heavy trailer pushes down the hill
    const t = this.jobs.trailer;
    if (!t) { this.hotTold = 0; return; }
    if (t.heat < 0.3) this.hotTold = 0;
    else if (t.heat > 1 && this.hotTold < 2) { this.hotTold = 2; this.hud.showAlert('🔥 Frenler tutmuyor! Vitesi küçült, kenara yaslan ya da arkadan halatla tutsunlar', 'danger', 5000); }
    else if (t.heat > 0.6 && this.hotTold < 1) { this.hotTold = 1; this.hud.showAlert('🔥 Frenler ısınıyor: 4L ve küçük vitesle in', 'warn', 4500); }
    if (team && moving > 1.5 && this.elapsed > this.slopeAt) {
      this.slopeAt = this.elapsed + 1.5;
      const x = p.position.x, z = p.position.z, k = 38 / moving, y = this.world.sampleGround(x, z).height, a = this.world.sampleGround(x + p.velocity.x * k, z + p.velocity.z * k).height;
      if (this.jobs.hauling && y - a > 5.2 && t.held < 200) { this.slopeAt = this.elapsed + 240; this.hud.showAlert('⛰️ Dik iniş: arkadaşın römorkun arkasına halat bağlayıp seni tutabilir', 'warn', 5500); }
    }
  }

  private leaveRoom(): void {
    this.roomWinchLinks.clear();
    this.activeLocalLinkId = null;
    this.winchPickerOpen = false;
    this.hud.updateWinchPickerMarkers([]);
    if (this.physics.winch.active && this.physics.winch.isPeerTarget) {
      this.physics.releaseWinch();
      this.audio.playWinchClank(false);
      this.hud.syncDrivetrainButtons(this.physics);
    }
    this.mp.disconnect();
    this.remotePlayers.clearAll();
    this.updateRoomQueryParam(null);
    this.hud.setMpStatus('offline', null, 0);
    this.hud.clearChatLog();
    this.syncWinchStripHud();
  }

  private get inRegion(): boolean { return COURSES[this.activeMapId]?.region === true; }

  /** The places of the region with what a flight there costs from here */
  private trips(): Array<MapTrip & { price: number }> {
    const course = COURSES[this.activeMapId];
    if (!course?.region) return [];
    const known = knownPlaces(this.activeMapId), p = this.interpPos;
    return course.spawns.map(([id, name], i) => {
      const s = this.world.spawns[id], far = Math.hypot(s.x - p.x, s.z - p.z), price = flightPrice(far), money = this.career.money, camp = i === 0;
      const base = { id, name, x: s.x, z: s.z, known: camp || known.has(id), price, can: false };
      if (!base.known) return { ...base, text: 'Henüz keşfedilmedi, önce arabayla git' };
      if (far < 90) return { ...base, text: 'Zaten buradasın' };
      // Home is always possible: nobody gets stuck without money
      if (money < price && !camp) return { ...base, text: `${lira(price)} gerekli, paran ${lira(money)}` };
      return { ...base, can: true, price: Math.min(price, money), text: `Helikopterle git • ${lira(Math.min(price, money))}` };
    });
  }

  /** Known place closest to a friend */
  private placeNear(peerId: string): (MapTrip & { price: number }) | null {
    const f = this.remotePlayers.getPeerPosition(peerId);
    if (!f) return null;
    const away = (t: MapTrip): number => Math.hypot(t.x - f.x, t.z - f.z);
    return this.trips().filter((t) => t.known).sort((a, b) => away(a) - away(b))[0] ?? null;
  }

  private callHelicopter(id: string): void {
    const t = this.trips().find((o) => o.id === id), p = this.physics, say = (m: string): void => this.hud.showAlert(m, 'warn', 3600);
    if (!this.driving || this.garageOpen) return;
    if (this.lift.phase !== 'off') return say(this.lift.busy ? 'Helikopter zaten iş başında' : 'Helikopter daha yeni ayrılıyor, biraz bekle');
    if (!t) return say('Helikopter oraya inemez, arabayla gitmelisin');
    if (!t.can) return say(`${t.name}: ${t.text}`);
    if (this.ride) return say('Önce römorktan in');
    if (this.jobs.rider) return say('Römorkta arkadaşın var, önce onu indir');
    if (this.jobs.cargoOnBoard || this.jobs.hauling) return say('Yük varken helikopter aracı kaldıramaz, önce teslim et');
    if (p.winch.active || this._externalWinchConstraints.length) return say('Önce vinç halatını çöz');
    if (p.velocity.length() > 1.2) return say('Helikopter için önce dur');
    const s = this.world.spawns[id];
    this.liftPrice = t.price;
    this.heli ??= new Helicopter(this.scene);
    this.lift.start(p.position, { x: s.x, z: s.z, heading: s.headingRad, name: t.name });
    this.hud.showAlert(`🚁 Helikopter geliyor: ${t.name}`, 'success', 3200);
  }

  /** The hook is in: now it is paid for */
  private payFlight(): boolean {
    const p = this.physics;
    if (this.jobs.cargoOnBoard || this.jobs.hauling || this.jobs.rider || this.ride || p.winch.active || this._externalWinchConstraints.length) { this.hud.showAlert('Araç serbest değil, helikopter geri döndü', 'warn', 3600); return false; }
    this.career.pay(this.liftPrice);
    this.audio.playWinchClank(true);
    p.velocity.set(0, 0, 0);
    p.angularVelocity.set(0, 0, 0);
    this.hud.showAlert(`🔗 Bağlandı • ${lira(this.liftPrice)} ödendi`, 'success', 3000);
    return true;
  }

  /** Free ground at the goal, and how the truck will stand on it */
  private landingAt(g: { x: number; z: number; heading: number }): { p: THREE.Vector3; q: THREE.Quaternion } {
    const others = [...this.remotePlayers.getColliders(), ...(this.jobs.wreck ? [this.jobs.wreck.collider] : [])], p = this.physics;
    const free = (x: number, z: number): boolean => others.every((o) => Math.hypot(o.position.x - x, o.position.z - z) > 6);
    let x = g.x, z = g.z;
    for (const k of [0, 1, -1, 2, -2, 3, -3]) {
      x = g.x + Math.cos(g.heading) * k * 6.5;
      z = g.z - Math.sin(g.heading) * k * 6.5;
      if (free(x, z)) break;
    }
    const at = p.position.clone(), q = p.quaternion.clone();
    p.resetAt(x, z, g.heading, this.world);
    const end = { p: p.position.clone(), q: p.quaternion.clone() };
    p.position.copy(at);
    p.quaternion.copy(q);
    return end;
  }

  /** Everything ends at once: a truck on the rope is set down at its goal */
  private endFlight(): void {
    const goal = this.lift.goal, held = this.lift.holds;
    this.lift.stop();
    this.heli?.dispose();
    this.heli = null;
    this.airBlend = 0;
    if (!held || !goal) return;
    const end = this.landingAt(goal);
    this.world.updateStreaming?.(end.p, true);
    this.physics.resetAt(end.p.x, end.p.z, goal.heading, this.world);
    this.syncInterpToCurrent();
  }

  /** One frame of the flight, after the physics and before anything is drawn */
  private updateLift(dt: number): void {
    const l = this.lift, p = this.physics;
    if (this.inRegion && this.driving && !l.busy && !this.garageOpen) this.lookAround();
    this.liftChip.classList.toggle('hidden', !l.busy);
    if (l.phase === 'off') { if (this.heli) { this.heli.dispose(); this.heli = null; } return; }
    l.update(dt, p.position, p.quaternion);
    if (l.holds) {
      p.velocity.copy(l.velocity);
      p.forwardSpeedMs = 0;
      p.speedKmh = l.velocity.length() * 3.6;
      this.hangWheels(dt);
      this.jobs.trailer?.hang(dt);
    }
    if (!this.heli) return;
    if (l.busy) {
      const text = l.phase === 'come' ? '🚁 Helikopter geliyor' : l.phase === 'hook' ? '🚁 Araç bağlanıyor' : `🚁 ${l.goal!.name}${l.phase === 'lower' ? ': indiriliyor' : ` • ${farText(l.metresLeft)}`}`;
      const label = this.liftChip.firstElementChild as HTMLElement, stop = this.liftChip.lastElementChild as HTMLElement;
      if (label.textContent !== text) label.textContent = text;
      stop.hidden = l.holds;
    }
    this.heli.update(dt, l.heli, l.ring, l.holds ? slingPoints(p.spec, p.position, p.quaternion, this.slings) : null);
  }

  // --- a friend's truck on the low loader ---

  /** Up the ramps of this friend's trailer */
  private climb(o: ReturnType<RemotePlayerManager['riders']>[number]): void {
    const p = this.physics, t = o.trailer, no = (m: string): void => this.hud.showAlert(m, 'warn', 3200);
    if (this.ride || !t || t.kind.id !== 'lowbed' || this.garageOpen || this.shop.on || this.isLoadingMap || this.stage) return;
    if (this.lift.busy) return no('Helikopter işini bitirsin, sonra bin');
    if (this.jobs.hauling) return no('Römorkun yüklü, önce yükü teslim et');
    if (this.jobs.rider) return no('Römorkundaki arkadaşını önce indir');
    if (p.velocity.length() > 1.5) return no('Römorka çıkmak için dur');
    if (this.jobs.trailer) { this.career.hitch(null); this.jobs.tend(p); this.hud.showAlert('Boş römorkun depoya gönderildi', 'success', 2600); }
    this.handleWinchDetach();
    for (const l of [...this.roomWinchLinks.values()]) if (l.targetKind === 'peer' && l.targetId === this.mp.localId) this.mp.sendWinchDetach(l.linkId);
    this.ride = new Ride(o.id, t.root, t.kind, p.spec, p.position, p.quaternion, (x, z) => this.world.sampleGround(x, z).height);
    this.rideLost = 0;
    this.righting.reset();
    this.audio.playWinchClank(true);
    this.hud.showAlert(`🚛 ${o.name} seni römorkuna çekiyor`, 'success', 3000);
  }

  /** Back on its own wheels: behind the ramps, or where it is when the trailer has gone */
  private alight(way: 'foot' | 'here' | 'shop'): void {
    const R = this.ride, p = this.physics;
    if (!R) return;
    this.ride = null;
    const f = new THREE.Vector3(0, 0, 1).applyQuaternion(p.quaternion), here = { x: p.position.x, z: p.position.z, heading: Math.atan2(f.x, f.z) }, g = way === 'foot' ? R.foot : (way === 'shop' && this.shop.yard(here.x, here.z)) || here;
    p.resetAt(g.x, g.z, g.heading, this.world);
    this.syncInterpToCurrent();
    this.accumulator = 0;
    this.chaseHeadingSmooth = g.heading;
    this.hud.syncDrivetrainButtons(p);
    this.audio.playMechanicalClunk(140);
  }

  /** Trucks on the winch of a trailer right now, with both ends of the rope */
  private hauledUp(): Array<{ id: string; hook: THREE.Vector3; end: THREE.Vector3 }> {
    const out: Array<{ id: string; hook: THREE.Vector3; end: THREE.Vector3 }> = [], R = this.ride;
    if (R && R.phase !== 'on') {
      const hook = new THREE.Vector3();
      this.resolveLocalHookInterpolated(R.turned ? 'rear' : 'front', hook);
      out.push({ id: 'me', hook, end: R.rope(new THREE.Vector3()) });
    }
    if (!this.mp.isConnected()) return out;
    const all = this.remotePlayers.riders(), kind = trailerKind('lowbed')!;
    for (const o of all) {
      if (!o.ride || o.ride[1] === 1) continue;
      const root = o.ride[0] === this.mp.localId ? this.jobs.trailer?.root : all.find((q) => q.id === o.ride![0])?.trailer?.root, hook = new THREE.Vector3();
      if (root && this.remotePlayers.getPeerHookPosAndVel(o.id, o.ride[2] === 1 ? 'rear' : 'front', hook, this._winchVelDummy)) out.push({ id: o.id, hook, end: new THREE.Vector3(0, kind.deck - 0.16, kind.length / 2 - 0.05 - kind.long).applyQuaternion(root.quaternion).add(root.position) });
    }
    return out;
  }

  /** One frame of the rescue on a trailer, for who is carried and for who carries */
  private updateRide(dt: number): void {
    const p = this.physics, me = this.mp.localId, on = this.mp.isConnected() && this.driving && !this.isLoadingMap, all = on ? this.remotePlayers.riders() : [], van = this.jobs.trailer;
    if (this.ride && (!on || this.garageOpen)) this.alight('here');
    const R = this.ride, rider = all.find((o) => o.ride?.[0] === me);
    for (const o of all) if (o.trailer) { const r = all.find((q) => q.ride?.[0] === o.id)?.ride; o.trailer.flaps = R?.owner === o.id ? (R.phase === 'on' ? 2 : 1) : r ? (r[1] === 1 ? 2 : 1) : 0; }

    // Carried
    const mine = R && all.find((o) => o.id === R.owner), T = mine?.trailer;
    if (R) {
      this.rideLost = T ? 0 : this.rideLost + dt;
      if (this.rideLost > 1.5) { this.alight('here'); this.hud.showAlert('Römork gitti, araç yere indirildi', 'warn', 3200); return; }
      if (T) {
        R.hang(T.root);
        if (R.phase === 'up' && T.collider.velocity.length() > 2.5) { this.alight('here'); this.hud.showAlert('Römork hareket etti, halat çözüldü', 'warn', 3200); return; }
        const end = R.step(dt, p.position, p.quaternion);
        p.velocity.copy(T.collider.velocity);
        p.angularVelocity.set(0, 0, 0);
        p.forwardSpeedMs = 0;
        p.speedKmh = p.velocity.length() * 3.6;
        if (end && R.phase === 'on') { this.audio.playWinchClank(false); this.hud.showAlert('🔗 Araç römorka bağlandı, arkana yaslan', 'success', 3200); }
        else if (end) { this.alight('foot'); this.hud.showAlert('Araç yere indi', 'success', 2200); return; }
      }
      this.hangWheels(dt * 5, 0.045, R.rolled);
    }
    for (const o of all) {
      if (this.rideHeard.get(o.id) === o.ask) continue;
      this.rideHeard.set(o.id, o.ask);
      if (o.ask === me) this.climb(o);
      else if (o.ask === `-${me}` && R?.owner === o.id) R.off();
    }

    // Carrying
    if (van) {
      van.carry(rider ? VEHICLE_SPECS[rider.vehicle].massKg * RIDE_WEIGHT * (rider.ride![1] === 1 ? 1 : 0.4) : 0, rider ? (rider.ride![1] === 1 ? 2 : 1) : 0);
      if (rider && van.fallen) { van.place(); this.askRide(`-${rider.id}`); this.hud.showAlert(`🚛 Römork devrildi, ${rider.name} indiriliyor`, 'danger', 3600); }
    }
    if (rider && !this.jobs.rider) this.hud.showAlert(`🚛 ${rider.name} römorka çekiliyor, bitene kadar kıpırdama`, 'success', 3600);
    this.jobs.rider = rider !== undefined && van !== null;
    if (this.rideAsk && (this.elapsed > this.rideAskEnd || (this.rideAsk[0] === '-' ? !rider : rider?.id === this.rideAsk))) this.rideAsk = '';

    // What can be done here
    let text = '', act = '', run: (() => void) | null = null;
    const still = p.velocity.length() < 0.8, tail = van?.tail(this._winchHookA);
    if (R) {
      const name = mine?.name ?? 'Arkadaşın', yard = R.phase === 'on' && still && this.shop.yard(p.position.x, p.position.z);
      text = R.phase === 'up' ? `🚛 Römorka çekiliyorsun • ${R.seconds} sn` : R.phase === 'down' ? '🚛 Araç indiriliyor' : `🚛 ${name} seni taşıyor${still ? '' : ` • ${Math.round(p.speedKmh)} km/s`}`;
      if (R.phase === 'on' && still) { act = yard ? 'Dükkâna gir' : 'İn'; run = yard ? () => { this.alight('shop'); this.shop.enter(); } : () => R.off(); }
    } else if (on && !this.garageOpen && !this.shop.on && !this.lift.busy && !this.stage) {
      if (rider) {
        text = rider.ride![1] === 1 ? `🚛 ${rider.name} römorkta` : `🚛 ${rider.name} rampada, bekle`;
        if (rider.ride![1] === 1 && still) { act = 'İndir'; run = () => this.askRide(`-${rider.id}`); }
      } else if (still) {
        const o = van?.kind.id !== 'lowbed' || this.jobs.hauling ? undefined : all.filter((q) => !q.ride && q.speed < 1 && Math.hypot(q.pos.x - tail!.x, q.pos.z - tail!.z) < REACH).sort((a, b) => a.pos.distanceTo(tail!) - b.pos.distanceTo(tail!))[0];
        if (o) { text = this.rideAsk ? `🚛 ${o.name} bekleniyor` : `🚛 ${o.name} römorkun yanında`; if (!this.rideAsk) { act = 'Römorka yükle'; run = () => this.askRide(o.id); } }
        const q = o || this.jobs.hauling ? undefined : all.find((q) => q.trailer?.look === 'lowbed/' && q.speed < 1 && !all.some((r) => r.ride?.[0] === q.id) && q.trailer.tail.position.distanceTo(p.position) < REACH);
        if (q) { text = `🚛 ${q.name} seni taşıyabilir`; act = 'Römorka çık'; run = () => this.climb(q); }
      }
    }
    this.rideDo = run;
    this.rideChip.classList.toggle('hidden', !text);
    const label = this.rideChip.firstElementChild as HTMLElement, button = this.rideChip.lastElementChild as HTMLElement;
    if (label.textContent !== text) label.textContent = text;
    if (button.textContent !== act) button.textContent = act;
    button.hidden = !act;
  }
  private askRide(what: string): void { this.rideAsk = what; this.rideAskEnd = this.elapsed + 5; }

  /** The body is where the rope holds it; the wheels hang down on their springs */
  private hangWheels(dt: number, sag = -0.13, rolled = 0): void {
    const p = this.physics, s = p.spec, v = this._netLocalHub, inv = this._netInvQuat.copy(this.interpQuat).invert(), k = Math.min(1, dt * 1.6);
    const drop = s.tireRadius - s.cgHeight + sag;
    for (let i = 0; i < 4; i++) {
      const w = p.wheels[i];
      v.copy(this.interpHubPos[i]).sub(this.interpPos).applyQuaternion(inv);
      v.y += (drop - v.y) * k;
      v.applyQuaternion(p.quaternion).add(p.position);
      w.worldHubPos.copy(v);
      w.grounded = false;
      if (rolled) this.interpSpin[i] += rolled / s.tireRadius;
      this.prevHubPos[i].copy(v);
      this.interpHubPos[i].copy(v);
    }
    this.prevPos.copy(p.position);
    this.interpPos.copy(p.position);
    this.prevQuat.copy(p.quaternion);
    this.interpQuat.copy(p.quaternion);
    this.accumulator = 0;
  }

  private setDown(): void {
    const g = this.lift.goal!, p = this.physics;
    this._fwd.set(0, 0, 1).applyQuaternion(p.quaternion);
    p.resetAt(p.position.x, p.position.z, Math.atan2(this._fwd.x, this._fwd.z), this.world);
    this.syncInterpToCurrent();
    this.chaseHeadingSmooth = g.heading;
    this.camVertOffsetSmooth = this.interpPos.y;
    this.orbitYaw = 0;
    this.orbitPitch = this.boomPitch;
    this.airBlend = 1;
    this.audio.playMechanicalClunk(140);
    this.hud.syncDrivetrainButtons(p);
    this.hud.showAlert(`${g.name}: araç indirildi, iyi yolculuklar`, 'success', 3000);
  }

  /** Whoever drives to a place knows it from then on */
  private lookAround(): void {
    const map = this.activeMapId, p = this.interpPos;
    for (const [i, [id, name]] of COURSES[map]!.spawns.entries()) {
      const s = this.world.spawns[id];
      if (i === 0 || !s || Math.hypot(s.x - p.x, s.z - p.z) > 48 || !discover(map, id)) continue;
      this.hud.showAlert(`📍 ${name} keşfedildi! Artık helikopterle de gelebilirsin`, 'success', 4500);
      this.hud.refreshStarts();
      this.workPanel.refresh();
    }
  }

  /** From behind and a little above the truck, so that the helicopter, the rope and the land are in the picture */
  private flightCamera(dt: number): void {
    const l = this.lift, p = this.interpPos, h = l.heli, high = l.holds ? Math.min(1, Math.max(0, (h.y - this.world.sampleGround(h.x, h.z).height - 20) / 16)) : 0;
    // While it comes one looks towards it, then the view swings round behind the truck
    if (this.airBlend === 0) this.airYaw = this.chaseHeadingSmooth;
    this.airYaw += wrapAnglePi(h.yaw + (l.holds ? 0.5 : 2.6) - this.airYaw) * (1 - Math.exp(-dt * 1.1));
    const yaw = this.airYaw + this.orbitYaw, pitch = Math.max(-0.1, this.orbitPitch) + 0.06, dist = 30 + 9 * high;
    const want = this._desiredPos.set(p.x - Math.sin(yaw) * Math.cos(pitch) * dist, p.y + 5 + Math.sin(pitch) * dist, p.z - Math.cos(yaw) * Math.cos(pitch) * dist);
    want.y = Math.max(want.y, this.world.sampleGround(want.x, want.z).height + 2.2);
    const look = this._desiredLook.set((p.x * 2 + h.x) / 3, p.y + 7.5, (p.z * 2 + h.z) / 3);
    if (this.airBlend === 0) { this.airPos.copy(this.camera.position); this.camera.getWorldDirection(this.airLook).multiplyScalar(12).add(this.airPos); this.airBlend = 1; }
    // Carried along at full speed, everything else follows softly
    const k = 1 - Math.exp(-dt * 1.8), v = l.velocity;
    if (l.holds) { this.airPos.addScaledVector(v, dt); this.airLook.addScaledVector(v, dt); }
    this.airPos.lerp(want, k);
    this.airLook.lerp(look, 1 - Math.exp(-dt * 2.6));
    this.airPos.y = Math.max(this.airPos.y, this.world.sampleGround(this.airPos.x, this.airPos.z).height + 1.2);
    this.camRig.lens(this.camera, fitFov(52, this.camera.aspect, 46), 0);
    this.camera.position.copy(this.airPos);
    this.camera.lookAt(this.airLook);
    this.airQuat.copy(this.camera.quaternion);
  }

  private syncLobby(): void {
    const status = this.mp.getStatus();
    this.hud.lobby.update({
      room: status === 'offline' ? null : this.mp.roomCode ?? '', connected: status === 'connected', leads: this.mp.mayControlRoom(), listed: this.mp.listed, mayStart: this.mp.mayStart(), started: this.mp.started, ready: this.mp.ready, readyPeers: [...this.mp.readyPeers], hostId: this.mp.hostId, hostName: this.peerName(this.mp.hostId),
      me: { name: this.hud.getLocalPlayerName(), vehicleId: this.activeVehicleId, color: this.activeColorHex, driving: this.driving }, peers: this.remotePlayers.getPeerSummaries(this.interpPos)
    });
  }

  /** The room is on a map that needs the code: ask, then try again or stay alone */
  private async enterLockedRoom(): Promise<void> {
    this.remotePlayers.clearAll();
    this.mapLock.forget();
    // Any locked map will do, they share one code
    if (await this.mapLock.ask('kanyon_parkuru')) { this.mp.rejoin(); return; }
    this.leaveRoom();
    if (this.garageOpen) {
      this.hud.lobby.show('room');
      this.hud.lobby.note('Bu odanın haritası şifreli.', true);
    } else this.hud.showAlert('Odanın haritası şifreli, tek kişilik devam ediyorsun', 'warn', 4500);
  }

  /** Everybody in a room drives on the same map; whoever comes later is brought there. */
  private async followRoomMap(map: MapId): Promise<void> {
    // The host in the middle of a drive may be about to choose another one
    if (!this.driving || !this.mp.isHost()) this.hud.selectMap(map);
    if (!this.driving) this.mp.map = map;
    if (map === this.activeMapId || this.garageOpen) return;
    while (this.isLoadingMap) await new Promise((r) => setTimeout(r, 100));
    if (map === this.activeMapId || !(await this.mapLock.ask(map))) return;
    await this.cover(map);
    if (!(await this.ensureMapLoaded(map))) { this.loader.hide(); return; }
    this.mp.map = map;
    this.endFlight();
    this.teleportTo(Object.keys(this.world.spawns)[0]);
    this.applySafeSpawnOffsetIfOccupied(this.mp.localSlot);
    await this.loader.done();
    this.hud.showAlert('👥 Odanın haritasına geçtin, arkadaşların burada.', 'success', 4500);
  }

  private readDriveshaftAngle(): number {
    const physExt = this.physics as ExtendedVehiclePhysics;
    if (typeof physExt.driveshaftAngle === 'number') {
      return physExt.driveshaftAngle;
    }
    return this.fallbackDriveshaftAngle;
  }

  private snapshotPrevState(): void {
    this.prevPos.copy(this.physics.position);
    this.prevQuat.copy(this.physics.quaternion);
    for (let i = 0; i < 4; i++) {
      const w = this.physics.wheels[i];
      this.prevHubPos[i].copy(w.worldHubPos);
      this.prevSpin[i] = w.spinAngle;
      this.prevSteer[i] = w.steerAngle;
    }
    this.prevDriveshaft = this.readDriveshaftAngle();
  }

  private syncInterpToCurrent(): void {
    this.accumulator = 0;
    this.fallbackDriveshaftAngle = 0;
    const ds = this.readDriveshaftAngle();
    this.prevPos.copy(this.physics.position);
    this.prevQuat.copy(this.physics.quaternion);
    this.interpPos.copy(this.physics.position);
    this.interpQuat.copy(this.physics.quaternion);
    for (let i = 0; i < 4; i++) {
      const w = this.physics.wheels[i];
      this.prevHubPos[i].copy(w.worldHubPos);
      this.interpHubPos[i].copy(w.worldHubPos);
      this.prevSpin[i] = w.spinAngle;
      this.interpSpin[i] = w.spinAngle;
      this.prevSteer[i] = w.steerAngle;
      this.interpSteer[i] = w.steerAngle;
    }
    this._fwd.set(0, 0, 1).applyQuaternion(this.interpQuat);
    this.camRig.reset(Math.atan2(this._fwd.x, this._fwd.z), this.interpPos.y);
    this.prevDriveshaft = ds;
    this.interpDriveshaft = ds;
    this.interpPose.driveshaftAngle = ds;
  }

  private interpPart = 1;
  private computeInterpolatedPose(alpha: number): void {
    this.interpPart = alpha;
    this.interpPos.lerpVectors(this.prevPos, this.physics.position, alpha);
    this.interpQuat.slerpQuaternions(this.prevQuat, this.physics.quaternion, alpha);
    for (let i = 0; i < 4; i++) {
      const w = this.physics.wheels[i];
      this.interpHubPos[i].lerpVectors(this.prevHubPos[i], w.worldHubPos, alpha);
      this.interpSpin[i] = lerpSpinAngle(this.prevSpin[i], w.spinAngle, alpha);
      this.interpSteer[i] = this.prevSteer[i] + (w.steerAngle - this.prevSteer[i]) * alpha;
    }
    const currDs = this.readDriveshaftAngle();
    this.interpDriveshaft = lerpSpinAngle(this.prevDriveshaft, currDs, alpha);
    this.interpPose.driveshaftAngle = this.interpDriveshaft;
  }

  private syncVisualWithPose(brakingVisual: boolean, reverseVisual: boolean, centerGroundY: number): void {
    this.dirt.use(this.activeVehicleId, this.loan !== null);
    this.visual.setBodyDirt(this.dirt.value);
    (this.visual.syncFromPhysics as SyncFromPhysicsWithInterp)(
      this.physics,
      brakingVisual,
      reverseVisual,
      centerGroundY,
      this.interpPose
    );
  }

  private previewVehicleInGarage(vid: VehicleId, colorHex: string): void {
    if (this.loan) this.lend(null);
    const spec = VEHICLE_SPECS[vid];
    const currentPsi = this.physics.tirePsi;
    // Whoever picks another colour wants to see it, not the paint from the shop over it
    if (this.activeVehicleId === vid && this.activeColorHex !== colorHex && styleAt(this.career.look(vid), 'paint')) { this.career.dress(vid, 'paint', 0); this.syncExtras(); }
    this.activeColorHex = colorHex;
    if (this.activeVehicleId !== vid) {
      (this.visual as DisposableVisualRig).dispose?.();
      this.scene.remove(this.visual.root);
      this.activeVehicleId = vid;
      this.physics.initFromSpec(this.fitted(vid));
      this.jobs.reseat(this.physics, vid);
      this.physics.tirePsi = currentPsi;
      this.physics.setDriveMode(spec.defaultMode);
      this.visual = createVehicleVisual(spec, colorHex);
      this.addVehicleToScene();
      const here = this.physics.position, sp = this.world.spawns.pad ?? { x: here.x, z: here.z, headingRad: this.chaseHeadingSmooth };
      this.physics.resetAt(sp.x, sp.z, sp.headingRad, this.world);
      this.syncInterpToCurrent();
      this.chaseHeadingSmooth = sp.headingRad;
      this.camVertOffsetSmooth = this.interpPos.y;
    } else {
      this.visual.setColor(colorHex);
    }
    this.visual.setLights(true);
    this.visual.setXRay(this.xrayOn);
    const gY = this.world.sampleGround(this.interpPos.x, this.interpPos.z).height;
    this.syncVisualWithPose(false, false, gY);
    if (this.mp.isConnected()) {
      this.mp.sendProfile(this.hud.getLocalPlayerName(), vid, colorHex);
    }
  }

  private spawnVehicle(vid: VehicleId, colorHex: string, spawnId: string): void {
    if (this.loan) this.lend(null);
    const spec = VEHICLE_SPECS[vid];
    const currentPsi = this.physics.tirePsi;
    this.activeColorHex = colorHex;
    if (this.activeVehicleId !== vid) {
      (this.visual as DisposableVisualRig).dispose?.();
      this.scene.remove(this.visual.root);
      this.activeVehicleId = vid;
      this.physics.initFromSpec(this.fitted(vid));
      this.jobs.reseat(this.physics, vid);
      this.visual = createVehicleVisual(spec, colorHex);
      this.addVehicleToScene();
    } else {
      this.visual.setColor(colorHex);
    }
    this.physics.tirePsi = currentPsi;
    this.visual.setLights(this.lightsOn);
    this.visual.setXRay(this.xrayOn);

    const selTp = document.getElementById('select-teleport') as HTMLSelectElement | null;
    if (selTp) selTp.value = spawnId;
    if (spawnId === HERE) this.standStill();
    else this.teleportTo(spawnId);
    const modeLabel = this.physics.driveMode === '4L' ? '4L Ağır Devir' : this.physics.driveMode;
    this.hud.showAlert(`${spec.displayName} • ${modeLabel} hazır! (Ön Teker için C, X-Ray için X)`, 'success', 3200);
  }

  /** Back from the garage in a region: the truck is where it was left */
  private standStill(): void {
    const p = this.physics;
    this._fwd.set(0, 0, 1).applyQuaternion(p.quaternion);
    const heading = Math.atan2(this._fwd.x, this._fwd.z);
    p.resetAt(p.position.x, p.position.z, heading, this.world);
    this.syncInterpToCurrent();
    this.chaseHeadingSmooth = heading;
    this.camVertOffsetSmooth = this.interpPos.y;
    this.orbitYaw = 0;
    this.orbitPitch = this.boomPitch;
    this.updateCamera(0);
    this.hud.syncDrivetrainButtons(p);
  }

  private teleportTo(spawnId: string): void {
    this.shop.drop();
    this.ride = null;
    const fallback = Object.values(this.world.spawns)[0];
    const sp = this.world.spawns[spawnId] ?? fallback;
    if (!sp) return;
    this.activeSpawnId = sp.id;
    this.trailRun?.placed(sp.id);
    this.world.updateStreaming?.(new THREE.Vector3(sp.x, 20, sp.z), true);
    this.physics.resetAt(sp.x, sp.z, sp.headingRad, this.world);
    this.physics.axles.repair(); // starting points are repair stations
    this.condition.repair();
    this.jobs.moved(this.physics, this.garageOpen);
    this.physics.setDriveMode(this.getDefaultDriveModeForSpawn(sp.id));
    this.syncInterpToCurrent();
    const gY = this.world.sampleGround(sp.x, sp.z).height;
    this.syncVisualWithPose(false, false, gY);

    this.orbitYaw = 0;
    this.orbitPitch = this.boomPitch;
    this.orbitIdleTimer = 0;
    this.lookYaw = this.lookPitch = 0;
    this._fwd.set(0, 0, 1).applyQuaternion(this.interpQuat);
    this.chaseHeadingSmooth = Math.atan2(this._fwd.x, this._fwd.z);
    this.camVertOffsetSmooth = this.interpPos.y;
    this.updateCamera(0);
    this.hud.syncDrivetrainButtons(this.physics);
  }

  private recoverVehicle(): void {
    if (this.carried) return;
    const p = this.physics.position, over = this.righting.lying && this.condition.level > 0 && this.mp.isConnected() && this.remotePlayers.getCount() > 0;
    this.fun.gaveUp('recover');
    this.righting.reset();
    // With friends around a rope is the better way
    if (over) this.condition.engine = Math.min(1, this.condition.engine + 0.13);
    this._fwd.set(0, 0, 1).applyQuaternion(this.physics.quaternion);
    const heading = Math.hypot(this._fwd.x, this._fwd.z) > 0.15
      ? Math.atan2(this._fwd.x, this._fwd.z)
      : this.chaseHeadingSmooth;
    this.physics.resetAt(p.x, p.z, heading, this.world);
    this.syncInterpToCurrent();
    this.chaseHeadingSmooth = heading;
    this.camVertOffsetSmooth = this.interpPos.y;
    this.audio.playMechanicalClunk(180);
    this.hud.syncDrivetrainButtons(this.physics);
    const broken = this.physics.axles.broken;
    this.hud.showAlert(broken ? `Araç düzeltildi ama aks hâlâ kırık (${axleList(broken)})` : over ? 'Araç düzeltildi, motor biraz yıprandı' : 'Araç düzeltildi!', broken ? 'warn' : 'success', broken ? 3000 : 1800);
  }

  private handleDriveMode(mode: DriveMode): void {
    const modes = this.physics.spec.availableModes;
    if (!modes.includes(mode)) {
      this.hud.showAlert(`Bu araçta ${mode} yok. Seçenekler: ${modes.join(', ')}`, 'warn', 2200);
      return;
    }
    this.physics.setDriveMode(mode);
    this.hud.syncDrivetrainButtons(this.physics);
    const desc: Record<DriveMode, string> = {
      '2H': '2H (Arkadan İtiş)',
      '4A': this.physics.spec.id === 'l200' ? '4H Super Select: Torsen 40:60, sürekli 4 çeker' : '4A Torsen 4MOTION (40:60 AWD)',
      '4H': '4H (Merkez Kilitli 4×4)',
      '4L': `4L Ağır Devir (${this.physics.spec.lowRangeRatio}:1 Kaya Tırmanış Torku)`
    };
    this.hud.showAlert(desc[mode], 'success', 2200);
  }

  private handleRearLock(): void {
    if (!this.physics.spec.hasRearLocker) return;
    const on = this.physics.toggleRearLock();
    this.hud.syncDrivetrainButtons(this.physics);
    this.hud.showAlert(on ? 'Arka Diferansiyel Kilitlendi (%100)' : 'Arka Diferansiyel Açıldı', on ? 'success' : 'warn', 1900);
  }

  private handleFrontLock(): void {
    if (!this.physics.spec.hasFrontLocker) {
      this.hud.showAlert(`${this.physics.spec.displayName}: ön diferansiyel kilidi yok`, 'warn', 2200);
      return;
    }
    const on = this.physics.toggleFrontLock();
    this.hud.syncDrivetrainButtons(this.physics);
    this.hud.showAlert(on ? 'Ön Diferansiyel Kilitlendi' : 'Ön Diferansiyel Açıldı', on ? 'success' : 'warn', 1900);
  }

  private handleTcs(): void {
    const on = (this.physics.tractionControl = !this.physics.tractionControl);
    this.hud.syncDrivetrainButtons(this.physics);
    this.audio.playMechanicalClunk(on ? 300 : 220);
    this.hud.showAlert(on ? 'TCS açık: boşta dönen tekeri frenler' : 'TCS kapalı: tekerler serbest patinaj yapar', on ? 'success' : 'warn', 1900);
  }

  private handleHdc(): void {
    this.physics.hdcEnabled = !this.physics.hdcEnabled;
    this.hud.syncDrivetrainButtons(this.physics);
    this.hud.showAlert(this.physics.hdcEnabled ? 'HDC Yokuş İniş Kontrolü Aktif' : 'HDC Kapatıldı', this.physics.hdcEnabled ? 'success' : 'warn', 1800);
  }

  /** Holes dug before one came: asked for once the map is there, again if no answer comes */
  private askForTracks(): void {
    const now = performance.now();
    if (this.tracksAsked >= 4 || now < this.tracksNext || !this.world.holdsTracks || this.remotePlayers.getCount() === 0) return;
    this.tracksAsked++;
    this.tracksNext = now + 9000;
    this.mp.askTracks();
  }

  private resetLocalSoilOnly(): void {
    this.world.resetSoilDeformation();
    this.remotePlayers.clearTracks();
    for (const w of this.physics.wheels) {
      w.mudCoat = 0;
      w.rutDepth = 0;
      w.hasPrevStamp = false;
    }
  }

  private updateRoomQueryParam(room: string | null): void {
    try {
      const url = new URL(window.location.href);
      if (room) {
        url.searchParams.set('room', room);
      } else {
        url.searchParams.delete('room');
      }
      window.history.replaceState(null, '', url.toString());
    } catch {
      // ignore
    }
  }

  private copyInviteLink(): void {
    const room = this.mp.roomCode;
    if (!room) return;
    const say = (t: string): void => { if (this.garageOpen) this.hud.lobby.note(t, false, 4000); else this.hud.showAlert(t, 'success', 2800); };
    // `localhost` means a different computer for everybody who gets the link
    const url = new URL(this.mp.lanUrl ?? window.location.href);
    url.searchParams.set('room', room);
    const inviteStr = url.toString();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(inviteStr).then(
        () => say(`🔗 Davet linki kopyalandı: ${room}`),
        () => say(`Oda kodu: ${room}`)
      );
    } else {
      say(`Oda kodu: ${room}`);
    }
  }

  private applySafeSpawnOffsetIfOccupied(slot: number): void {
    const summaries = this.remotePlayers.getPeerSummaries(this.physics.position);
    let occupied = false;
    for (const s of summaries) {
      // Whoever is still choosing will stand here soon too; the first of the room keeps the place
      if (s.driving ? s.distanceM < 4 : slot > 0) {
        occupied = true;
        break;
      }
    }
    if (!occupied || this.queueOnTrail((this.inRegion ? 13 : 8) * Math.max(1, slot))) return;
    this._fwd.set(0, 0, 1).applyQuaternion(this.physics.quaternion);
    const heading = Math.atan2(this._fwd.x, this._fwd.z);
    const rightX = Math.cos(heading);
    const rightZ = -Math.sin(heading);
    const lateralDir = slot % 2 === 0 ? 1 : -1;
    const lateralDist = 3.6 + Math.floor(slot / 2) * 3.4;
    const nx = this.physics.position.x + rightX * lateralDir * lateralDist;
    const nz = this.physics.position.z + rightZ * lateralDir * lateralDist;
    this.physics.resetAt(nx, nz, heading, this.world);
    this.syncInterpToCurrent();
    this.chaseHeadingSmooth = heading;
    this.camVertOffsetSmooth = this.interpPos.y;
  }

  /** The forest course is one truck wide: others line up along the way instead of beside it. False where there is room. */
  private queueOnTrail(ahead: number, x = this.physics.position.x, z = this.physics.position.z): boolean {
    const trail = COURSES[this.activeMapId] ? this.trailRun?.trail : null, f = trail?.fix(x, z);
    if (!trail || !f || f.d > 8 || trail.open(f.s)) return false;
    const p = trail.pointAt(Math.min(trail.length, Math.max(0, f.s + ahead)));
    this.physics.resetAt(p.x, p.z, p.heading, this.world);
    this.syncInterpToCurrent();
    this.chaseHeadingSmooth = p.heading;
    this.camVertOffsetSmooth = this.interpPos.y;
    return true;
  }

  private teleportToPeer(peerId: string): void {
    const info = this.remotePlayers.getPeerPosition(peerId);
    if (!info) {
      this.hud.showAlert('Oyuncu konumu henüz alınmadı.', 'warn', 2000);
      return;
    }
    if (this.inRegion) {
      const t = this.placeNear(peerId);
      if (t) this.callHelicopter(t.id);
      return;
    }
    const rightX = Math.cos(info.headingRad);
    const rightZ = -Math.sin(info.headingRad);
    const tx = info.x + rightX * 3.8;
    const tz = info.z + rightZ * 3.8;
    if (!this.queueOnTrail(-7.5, info.x, info.z)) {
      this.physics.resetAt(tx, tz, info.headingRad, this.world);
      this.chaseHeadingSmooth = info.headingRad;
    }
    this.syncInterpToCurrent();
    const gY = this.world.sampleGround(this.physics.position.x, this.physics.position.z).height;
    this.syncVisualWithPose(false, false, gY);
    this.camVertOffsetSmooth = this.interpPos.y;
    this.updateCamera(0);
    this.audio.playMechanicalClunk(210);
    this.hud.showAlert('Arkadaşının yanına ışınlandın!', 'success', 2000);
  }

  private refreshMpPlayersUi(): void {
    this.syncLobby();
    this.hud.updateMpPlayersList(
      this.hud.getLocalPlayerName(),
      this.activeVehicleId,
      this.activeColorHex,
      this.remotePlayers.getPeerSummaries(this.interpPos),
      (id) => (id === null ? this.radio.channel : this.radio.channelOf(id)),
      this.mp.isHost() ? null : this.mp.hostId ?? ''
    );
  }

  /** Radio reception from a player: clear when near, noisy far away or behind a mountain, never quite gone. */
  private radioQuality(id: string): number {
    const c = this.radioLos, now = performance.now();
    if (c.id === id && now - c.at < 700) return c.value;
    const p = this.remotePlayers.getPeerPosition(id);
    if (!p) return 1;
    const a = this.interpPos, dist = Math.hypot(p.x - a.x, p.y - a.y, p.z - a.z);
    let blocked = 0;
    if (dist > 400) {
      for (let i = 1; i < 12; i++) {
        const t = i / 12;
        const h = this.world.sampleGround(a.x + (p.x - a.x) * t, a.z + (p.z - a.z) * t, this.radioNormal).height;
        blocked = Math.max(blocked, h - (a.y + (p.y - a.y) * t + 2));
      }
    }
    c.id = id;
    c.at = now;
    c.value = Math.max(0.3, 1 - 0.4 * Math.min(1, Math.max(0, dist - 1500) / 18000) - 0.4 * Math.min(1, blocked / 300));
    return c.value;
  }

  private handleHorn(): void {
    if (this.audio.enabled) this.audio.unlock();
    this.audio.playHorn(0);
    this.wild.horn(this.physics.position);
    if (!this.garageOpen && !this.shop.on) this.fauna.horn(this.interpPos.x, this.interpPos.z);
    this.quest.switched('horn');
    if (this.mp.isConnected()) {
      this.mp.sendHorn();
    }
  }

  /** The convoy carrier cannot use its own winch */
  private winchLocked(): boolean {
    if (!this.jobs.winchBusy) return false;
    this.hud.showAlert('💉 Vincin elektriği aşı dolabını soğutuyor. Arkadaşın önüne geçip seni çeksin.', 'warn', 4200);
    return true;
  }

  private handleWinchAction(): void {
    if (!this.physics.winch.active && this.winchLocked()) return;
    if (this.lift.busy) { this.hud.showAlert('Helikopter aracı bırakınca vinç kullanılır', 'warn', 2200); return; }
    if (this.ride) { this.hud.showAlert('Römorktayken vinç kullanılmaz', 'warn', 2200); return; }
    if (!this.physics.winch.active) {
      this.winchPickerOpen = !this.winchPickerOpen;
      if (!this.winchPickerOpen) {
        this.hud.updateWinchPickerMarkers([]);
      } else {
        this.hud.showAlert('Bağlamak istediğin direk veya araca tıkla (N: Ön/Arka)', 'success', 2600);
      }
      this.syncWinchStripHud();
      return;
    }

    const nextMode: WinchMode = this.physics.winch.mode === 'reel_in' ? 'tether' : 'reel_in';
    this.handleWinchModeChange(nextMode);
  }

  private handleWinchSwitchHook(): void {
    this.winchSelectedHook = this.winchSelectedHook === 'front' ? 'rear' : 'front';
    this.audio.playMechanicalClunk(200);
    this.hud.showAlert(
      this.winchSelectedHook === 'front' ? 'Kanca: Ön' : 'Kanca: Arka',
      'success',
      1400
    );
    this.syncWinchStripHud();
  }

  private handleWinchModeChange(mode: WinchMode): void {
    if (!this.physics.winch.active) return;
    this.physics.setWinchMode(mode);
    if (this.mp.isConnected() && this.activeLocalLinkId) {
      this.mp.sendWinchUpdate(this.activeLocalLinkId, mode, this.physics.winch.restLength, true);
      const lnk = this.roomWinchLinks.get(this.activeLocalLinkId);
      if (lnk) {
        lnk.mode = mode;
        lnk.restLength = this.physics.winch.restLength;
      }
    }
    this.audio.playWinchClank(mode === 'reel_in');
    this.hud.syncDrivetrainButtons(this.physics);
    this.syncWinchStripHud();
  }

  private handleWinchDetach(): void {
    if (!this.physics.winch.active && !this.winchPickerOpen) return;
    if (this.winchPickerOpen) {
      this.winchPickerOpen = false;
      this.hud.updateWinchPickerMarkers([]);
    }
    if (this.physics.winch.active) {
      const detachId = this.activeLocalLinkId;
      this.activeLocalLinkId = null;
      this.physics.releaseWinch();
      if (this.mp.isConnected()) {
        this.mp.sendWinchDetach(detachId ?? undefined);
      }
      if (detachId) {
        this.roomWinchLinks.delete(detachId);
      }
      this.audio.playWinchClank(false);
      this.hud.syncDrivetrainButtons(this.physics);
      this.hud.showAlert('Vinç halatı bırakıldı', 'warn', 1800);
    }
    this.syncWinchStripHud();
  }

  private formatWorldAnchorLabel(kind: WinchAnchor['kind'], id = '', label = ''): string {
    if (label) return label;
    if (id.startsWith('trail@')) return `Römork: ${this.peerName(id.slice(6))}`;
    if (id.startsWith('wreck')) return id.endsWith(':front') ? 'Mahsur araç • Ön' : 'Mahsur araç • Arka';
    return kind === 'tree' ? 'Ağaç' : kind === 'post' ? 'Direk' : 'Kaya';
  }

  private attachByKey(key: string): void {
    if (this.winchLocked()) return;
    if (key.startsWith('world:')) {
      const rawId = key.slice(6);
      let found: WinchAnchor | null = null;
      for (let i = 0; i < this.world.winchAnchors.length; i++) {
        const a = this.world.winchAnchors[i];
        if (a.id === rawId) {
          found = a;
          break;
        }
      }
      if (!found) {
        this.hud.showAlert('Bağlantı noktası bulunamadı.', 'warn', 1800);
        return;
      }
      const label = this.formatWorldAnchorLabel(found.kind, found.id, found.label);
      const res = this.physics.attachWinchToAnchor(
        found,
        this.winchSelectedHook,
        this.winchInitMode,
        label,
        false
      );
      if (res.attached) {
        this.winchPickerOpen = false;
        this.hud.updateWinchPickerMarkers([]);
        this.audio.playWinchClank(true);
        if (this.mp.isConnected()) {
          this.mp.sendWinchAttach({
            ownerHook: this.winchSelectedHook,
            targetKind: 'world',
            targetId: found.id,
            targetPos: [found.position.x, found.position.y, found.position.z],
            mode: this.winchInitMode,
            restLength: this.physics.winch.restLength
          });
        }
      }
      this.hud.syncDrivetrainButtons(this.physics);
      this.syncWinchStripHud();
      this.hud.showAlert(res.message, res.attached ? 'success' : 'warn', 2400);
      return;
    }

    if (key.startsWith('player:')) {
      const metas = this.remotePlayers.getPeerHookAnchors();
      let foundMeta = null;
      for (let i = 0; i < metas.length; i++) {
        if (metas[i].anchor.id === key) {
          foundMeta = metas[i];
          break;
        }
      }
      if (!foundMeta) {
        this.hud.showAlert('Arkadaş aracı artık menzilde değil.', 'warn', 1800);
        return;
      }
      const hookTr = foundMeta.hookEnd === 'rear' ? 'Arka' : 'Ön';
      const label = `${foundMeta.peerName} • ${hookTr}`;
      const res = this.physics.attachWinchToAnchor(
        foundMeta.anchor,
        this.winchSelectedHook,
        this.winchInitMode,
        label,
        true
      );
      if (res.attached) {
        this.winchPickerOpen = false;
        this.hud.updateWinchPickerMarkers([]);
        this.audio.playWinchClank(true);
        if (this.mp.isConnected()) {
          this.mp.sendWinchAttach({
            ownerHook: this.winchSelectedHook,
            targetKind: 'peer',
            targetId: foundMeta.peerId,
            targetHook: foundMeta.hookEnd,
            mode: this.winchInitMode,
            restLength: this.physics.winch.restLength
          });
        }
      }
      this.hud.syncDrivetrainButtons(this.physics);
      this.syncWinchStripHud();
      this.hud.showAlert(res.message, res.attached ? 'success' : 'warn', 2400);
    }
  }

  private handleWinchAutoAttach(): void {
    this._combinedAnchors.length = 0;
    for (const a of this.world.winchAnchors) this._combinedAnchors.push(a);
    for (const a of this.remotePlayers.getWinchAnchors()) this._combinedAnchors.push(a);

    if (this.physics.winch.active) {
      this.handleWinchAction();
      return;
    }

    if (this.winchLocked()) return;
    // On a rescue the stranded truck comes before any tree
    if (this.jobs.active?.kind === 'rescue') {
      const p = this.physics.position, near = this._combinedAnchors.filter((a) => a.id.startsWith('wreck') && a.position.distanceTo(p) < 30);
      if (near.length) this._combinedAnchors.splice(0, this._combinedAnchors.length, ...near);
    }
    const res = this.physics.attachOrToggleWinch(this._combinedAnchors, this.winchSelectedHook);
    if (!res.attached || !this.physics.winch.anchor) {
      this.audio.playWinchClank(false);
      this.hud.showAlert(res.message, 'warn', 2400);
      return;
    }

    const attached = this.physics.winch.anchor;
    let isPeer = false;
    let peerId = '';
    let peerHook: HookEnd = 'rear';
    let label = this.formatWorldAnchorLabel(attached.kind, attached.id, attached.label);
    if (attached.id.startsWith('player:')) {
      const metas = this.remotePlayers.getPeerHookAnchors();
      for (let i = 0; i < metas.length; i++) {
        if (metas[i].anchor.id === attached.id) {
          isPeer = true;
          peerId = metas[i].peerId;
          peerHook = metas[i].hookEnd;
          label = `${metas[i].peerName} • ${peerHook === 'rear' ? 'Arka' : 'Ön'}`;
          break;
        }
      }
    }

    this.physics.winch.isPeerTarget = isPeer;
    this.physics.winch.targetLabel = label;
    if (this.winchInitMode === 'tether') {
      this.physics.setWinchMode('tether');
    }
    this.winchPickerOpen = false;
    this.hud.updateWinchPickerMarkers([]);
    this.audio.playWinchClank(true);

    if (this.mp.isConnected()) {
      if (isPeer) {
        this.mp.sendWinchAttach({
          ownerHook: this.winchSelectedHook,
          targetKind: 'peer',
          targetId: peerId,
          targetHook: peerHook,
          mode: this.physics.winch.mode,
          restLength: this.physics.winch.restLength
        });
      } else {
        this.mp.sendWinchAttach({
          ownerHook: this.winchSelectedHook,
          targetKind: 'world',
          targetId: attached.id,
          targetPos: [attached.position.x, attached.position.y, attached.position.z],
          mode: this.physics.winch.mode,
          restLength: this.physics.winch.restLength
        });
      }
    }

    this.hud.syncDrivetrainButtons(this.physics);
    this.syncWinchStripHud();
    this.hud.showAlert(res.message, 'success', 2400);
  }

  private getIncomingWinchViews(): WinchIncomingView[] {
    this._incomingViews.length = 0;
    const localId = this.mp.localId;
    if (!localId || this.roomWinchLinks.size === 0) return this._incomingViews;

    let idx = 0;
    const approxTensionKn = this.physics.incomingWinchTensionN / 1000;
    for (const lnk of this.roomWinchLinks.values()) {
      if (lnk.targetKind === 'peer' && lnk.targetId === localId) {
        let slot = this._incomingPool[idx];
        if (!slot) {
          slot = { linkId: '', ownerName: '', ownerHook: 'front', tensionKn: 0 };
          this._incomingPool[idx] = slot;
        }
        slot.linkId = lnk.linkId;
        slot.ownerName = lnk.ownerName;
        slot.ownerHook = lnk.ownerHook;
        slot.tensionKn = approxTensionKn;
        this._incomingViews.push(slot);
        idx++;
      }
    }
    return this._incomingViews;
  }

  private syncWinchStripHud(): void {
    const incoming = this.getIncomingWinchViews();
    if (this.garageOpen) {
      this.hud.updateWinchStrip({
        pickerOpen: false,
        hookEnd: this.winchSelectedHook,
        initMode: this.winchInitMode,
        reachableCount: 0,
        active: false,
        targetLabel: '',
        cableLengthM: 0,
        tensionN: 0,
        tensionRatio: 0,
        mode: 'tether',
        incoming: []
      });
      return;
    }

    const w = this.physics.winch;
    this.hud.updateWinchStrip({
      pickerOpen: this.winchPickerOpen,
      hookEnd: this.winchSelectedHook,
      initMode: this.winchInitMode,
      reachableCount: this.winchReachableCount,
      active: w.active,
      targetLabel: w.targetLabel || 'Vinç Noktası',
      cableLengthM: w.cableLength,
      tensionN: w.tensionN,
      tensionRatio: w.tensionRatio,
      mode: w.mode,
      incoming
    });
  }

  private resolveLocalHookInterpolated(hookEnd: HookEnd, out: THREE.Vector3): THREE.Vector3 {
    this.physics.getHookWorldPos(hookEnd, out);
    out.add(this.interpPos).sub(this.physics.position);
    return out;
  }

  private updateWinchPickerProjection(): void {
    if (!this.winchPickerOpen || this.garageOpen) {
      this.winchReachableCount = 0;
      this.hud.updateWinchPickerMarkers([]);
      return;
    }

    this.camera.updateMatrixWorld();
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.resolveLocalHookInterpolated(this.winchSelectedHook, this._winchHookA);

    this._markerViews.length = 0;
    let poolIdx = 0;
    let reachableCount = 0;

    // World bollards/trees/rocks
    for (let i = 0; i < this.world.winchAnchors.length; i++) {
      const a = this.world.winchAnchors[i];
      const dist = this._winchHookA.distanceTo(a.position);
      if (dist < 1.8 || dist > 38.0) continue;
      reachableCount++;

      this._projVec.copy(a.position);
      this._projVec.y += 0.9;
      this._projVec.project(this.camera);
      if (this._projVec.z < -1 || this._projVec.z > 1) continue;

      const sx = (this._projVec.x * 0.5 + 0.5) * width;
      const sy = (-this._projVec.y * 0.5 + 0.5) * height;
      if (sx < -40 || sx > width + 40 || sy < -40 || sy > height + 40) continue;

      let mv = this._markerPool[poolIdx];
      if (!mv) {
        mv = { key: '', screenX: 0, screenY: 0, label: '', distM: 0, isPeer: false, color: '#22c55e' };
        this._markerPool[poolIdx] = mv;
      }
      mv.key = `world:${a.id}`;
      mv.screenX = sx;
      mv.screenY = sy;
      mv.label = this.formatWorldAnchorLabel(a.kind, a.id, a.label);
      mv.distM = dist;
      mv.isPeer = false;
      mv.color = '#22c55e';
      this._markerViews.push(mv);
      poolIdx++;
    }

    // Remote peer dual front/rear hooks
    const peerMetas = this.remotePlayers.getPeerHookAnchors();
    for (let i = 0; i < peerMetas.length; i++) {
      const m = peerMetas[i];
      const dist = this._winchHookA.distanceTo(m.anchor.position);
      if (dist < 1.8 || dist > 38.0) continue;
      reachableCount++;

      this._projVec.copy(m.anchor.position);
      this._projVec.y += 0.55;
      this._projVec.project(this.camera);
      if (this._projVec.z < -1 || this._projVec.z > 1) continue;

      const sx = (this._projVec.x * 0.5 + 0.5) * width;
      const sy = (-this._projVec.y * 0.5 + 0.5) * height;
      if (sx < -40 || sx > width + 40 || sy < -40 || sy > height + 40) continue;

      let mv = this._markerPool[poolIdx];
      if (!mv) {
        mv = { key: '', screenX: 0, screenY: 0, label: '', distM: 0, isPeer: true, color: '#38bdf8' };
        this._markerPool[poolIdx] = mv;
      }
      mv.key = m.anchor.id;
      mv.screenX = sx;
      mv.screenY = sy;
      mv.label = `${m.peerName} (${m.hookEnd === 'rear' ? 'Arka' : 'Ön'})`;
      mv.distM = dist;
      mv.isPeer = true;
      mv.color = m.color || '#38bdf8';
      this._markerViews.push(mv);
      poolIdx++;
    }

    this.winchReachableCount = reachableCount;
    this.hud.updateWinchPickerMarkers(this._markerViews);
  }

  private updateWinchCables(): void {
    this._cableRequests.length = 0;
    let poolIdx = 0;
    const localId = this.mp.localId;
    const connected = this.mp.isConnected();
    let renderedLocalActive = false;

    if (connected && this.roomWinchLinks.size > 0) {
      for (const lnk of this.roomWinchLinks.values()) {
        if (poolIdx >= this._cablePool.length) break;
        const req = this._cablePool[poolIdx];
        let hasStart = false;
        let hasEnd = false;

        if (lnk.ownerId === localId) {
          this.resolveLocalHookInterpolated(lnk.ownerHook, req.startPos);
          hasStart = true;
        } else {
          hasStart = this.remotePlayers.getPeerHookPosAndVel(
            lnk.ownerId,
            lnk.ownerHook,
            req.startPos,
            this._winchVelDummy
          );
        }
        if (!hasStart) continue;

        if (lnk.targetKind === 'world') {
          const own = lnk.ownerId === localId && this.physics.winch.active ? this.physics.winch.anchor : null;
          if (own) {
            // A stranded truck moves with the rope
            req.endPos.copy(own.position);
            hasEnd = true;
          } else if (lnk.targetId.startsWith('wreck@')) {
            const [pid, end] = lnk.targetId.slice(6).split(':'), mine = pid === localId ? this.jobs.wreck : null;
            if (mine) { req.endPos.copy(end === 'rear' ? mine.rear.position : mine.front.position); hasEnd = true; }
            else hasEnd = this.remotePlayers.getWreckHook(pid, end === 'rear' ? 'rear' : 'front', req.endPos);
          } else if (lnk.targetId.startsWith('trail@')) {
            const pid = lnk.targetId.slice(6), t = pid === localId ? null : this.remotePlayers.getTrailer(pid);
            if (pid === localId && this.jobs.trailer) { this.jobs.trailer.tail(req.endPos); hasEnd = true; } else if (t) { req.endPos.copy(t.tail); hasEnd = true; }
          } else if (lnk.targetId.startsWith('wreck:')) {
            hasEnd = this.remotePlayers.getWreckHook(lnk.ownerId, lnk.targetId === 'wreck:rear' ? 'rear' : 'front', req.endPos);
          } else if (lnk.targetPos) {
            req.endPos.set(lnk.targetPos[0], lnk.targetPos[1], lnk.targetPos[2]);
            hasEnd = true;
          } else {
            for (let i = 0; i < this.world.winchAnchors.length; i++) {
              const a = this.world.winchAnchors[i];
              if (a.id === lnk.targetId) {
                req.endPos.copy(a.position);
                hasEnd = true;
                break;
              }
            }
          }
        } else {
          const targetHook: HookEnd = lnk.targetHook ?? 'rear';
          if (lnk.targetId === localId) {
            this.resolveLocalHookInterpolated(targetHook, req.endPos);
            hasEnd = true;
          } else {
            hasEnd = this.remotePlayers.getPeerHookPosAndVel(
              lnk.targetId,
              targetHook,
              req.endPos,
              this._winchVelDummy
            );
          }
        }
        if (!hasEnd) continue;

        req.id = lnk.linkId;
        if (lnk.ownerId === localId && this.physics.winch.active) {
          req.restLength = this.physics.winch.restLength;
          req.tensionRatio = this.physics.winch.tensionRatio;
          renderedLocalActive = true;
        } else {
          const dist = req.startPos.distanceTo(req.endPos);
          req.restLength = lnk.restLength;
          const stretch = Math.max(0, dist - lnk.restLength);
          req.tensionRatio = Math.max(0, Math.min(1, stretch * 0.65));
        }

        this._cableRequests.push(req);
        poolIdx++;
      }
    }

    // The winch of a trailer that pulls a truck up
    for (const o of this.hauledUp()) {
      if (poolIdx >= this._cablePool.length) break;
      const req = this._cablePool[poolIdx++];
      req.id = `ride:${o.id}`;
      req.startPos.copy(o.hook);
      req.endPos.copy(o.end);
      req.restLength = o.hook.distanceTo(o.end);
      req.tensionRatio = 0.6;
      this._cableRequests.push(req);
    }

    // Offline or before authoritative linkId round-trip: draw local active winch directly
    if (!renderedLocalActive && this.physics.winch.active && this.physics.winch.anchor && poolIdx < this._cablePool.length) {
      const req = this._cablePool[poolIdx];
      req.id = 'local:active';
      this.resolveLocalHookInterpolated(this.physics.winch.hookEnd, req.startPos);
      req.endPos.copy(this.physics.winch.anchor.position);
      req.restLength = this.physics.winch.restLength;
      req.tensionRatio = this.physics.winch.tensionRatio;
      this._cableRequests.push(req);
    }

    this.winchVisuals.update(this.replay.on ? this.replay.ropes : this._cableRequests);
  }

  private cycleCamera(): void {
    const prevMode = CAMERA_MODES[this.camModeIdx];
    this.camModeIdx = (this.camModeIdx + 1) % CAMERA_MODES.length;
    const mode = CAMERA_MODES[this.camModeIdx];
    this._fwd.set(0, 0, 1).applyQuaternion(this.interpQuat);
    this.camRig.reset(Math.atan2(this._fwd.x, this._fwd.z), this.interpPos.y);
    this.lookYaw = this.lookPitch = 0;
    if (this.chasing) {
      try { localStorage.setItem(CAMERA_KEY, mode === 'chase_high' ? '1' : '0'); } catch { /* only for now */ }
      this.orbitYaw = 0;
      this.orbitPitch = this.boomPitch;
      this.orbitIdleTimer = 0;
      this.camVertOffsetSmooth = this.interpPos.y;
    } else if (mode === 'orbit') {
      this._fwd.set(0, 0, 1).applyQuaternion(this.interpQuat);
      const heading = Math.hypot(this._fwd.x, this._fwd.z) > 0.15
        ? Math.atan2(this._fwd.x, this._fwd.z)
        : this.chaseHeadingSmooth;
      this.chaseHeadingSmooth = heading;
      this.orbitYaw = wrapAnglePi(heading + Math.PI);
      this.orbitPitch = 0.22;
      this.orbitDist = 4.6;
      this.camVertOffsetSmooth = this.interpPos.y;
    } else if (prevMode === 'hood') {
      this.camVertOffsetSmooth = this.interpPos.y;
    }
    this.syncCameraUi();
    this.hud.showAlert(`Kamera: ${CAMERA_LABELS[mode]}`, 'success', 1200);
  }

  private syncCameraUi(): void {
    const mode = CAMERA_MODES[this.camModeIdx];
    this.hud.setCameraLabel(CAMERA_LABELS[mode]);
    this.hud.setCockpitView(mode === 'cockpit');
  }

  private handlePadAction(a: PadAction): void {
    if (a === 'settings') {
      if (!this.garageOpen) this.settingsPanel.toggle();
      return;
    }
    if (this.spect.on) {
      if (a === 'camera') this.spect.height();
      else if (a === 'shiftUp') this.spect.step(1);
      else if (a === 'shiftDown') this.spect.step(-1);
      else if (a === 'recover' || a === 'handbrake') this.spect.leave();
      return;
    }
    if (this.isUiModalOpen()) return;
    switch (a) {
      case 'camera': this.cycleCamera(); break;
      case 'shiftUp':
      case 'shiftDown':
        this.physics.manualTrans = true;
        if (a === 'shiftUp') this.physics.shiftUp();
        else this.physics.shiftDown();
        this.hud.syncDrivetrainButtons(this.physics);
        break;
      case 'modeUp':
      case 'modeDown': {
        const m = this.physics.spec.availableModes;
        const i = m.indexOf(this.physics.driveMode) + (a === 'modeUp' ? 1 : -1);
        if (i >= 0 && i < m.length) this.handleDriveMode(m[i]);
        break;
      }
      case 'rearLock': this.handleRearLock(); break;
      case 'frontLock': this.handleFrontLock(); break;
      case 'hdc': this.handleHdc(); break;
      // There is no pointer to pick an anchor with, so the second press takes the nearest one
      case 'winch':
        if (this.winchPickerOpen) this.handleWinchAutoAttach();
        else this.handleWinchAction();
        break;
      case 'winchRelease': this.handleWinchDetach(); break;
      case 'lights': this.toggleLights(); break;
      case 'horn': this.handleHorn(); break;
      case 'recover': this.recoverVehicle(); break;
      case 'hud': this.hud.cycleHudLevel(); break;
      case 'handbrake': break; // read as a state
    }
  }

  private toggleLights(): void {
    this.lightsOn = !this.lightsOn;
    this.quest.switched('lights');
    this.visual.setLights(this.lightsOn);
    this.hud.setLightsState(this.lightsOn);
    this.audio.playMechanicalClunk(280);
  }

  private toggleXRay(): void {
    this.xrayOn = !this.xrayOn;
    this.visual.setXRay(this.xrayOn);
    this.hud.setXRayState(this.xrayOn);
    this.audio.playMechanicalClunk(this.xrayOn ? 310 : 170);
    this.hud.showAlert(
      this.xrayOn ? '🩻 X-Ray Şasi Modu Aktif — Salıncak, helezon ve aksı izleyin!' : 'X-Ray Kapatıldı',
      'success',
      2200
    );
  }

  private peerName(id: string | null): string {
    return this.remotePlayers.getPeerSummaries(this.interpPos).find((p) => p.id === id)?.name ?? 'Oda kurucusu';
  }

  /** Tells a guest who decides, and returns true when the action must not happen. */
  private refuseRoomControl(what: string): boolean {
    if (this.mp.mayControlRoom()) return false;
    this.hud.showAlert(`🔒 ${what} yalnızca oda kurucusu (${this.peerName(this.mp.hostId)}) değiştirebilir.`, 'warn', 2600);
    return true;
  }

  private syncRoomControl(): void {
    const free = this.mp.mayControlRoom();
    this.env.weather.heldBy = free ? null : this.peerName(this.mp.hostId);
    this.env.weather.onChange?.();
    this.hud.setRoomLocked(!free);
    document.getElementById('btn-end-session')!.hidden = !free;
    if (this.mp.isConnected()) this.refreshMpPlayersUi();
  }

  private shareTimer = 0;
  /** The host's weather goes out at once when changed, and again now and then: puddles and the clock move on. */
  private shareRoomSettings(): void {
    window.clearTimeout(this.shareTimer);
    if (!this.mp.isConnected() || !this.mp.isHost()) return;
    this.mp.sendRoomSettings(this.env.weather.getState(), SLOWMO_STEPS[this.slowMoIdx], this.input.settings.damage, this.input.settings.hard);
    this.shareTimer = window.setTimeout(() => this.shareRoomSettings(), 8000);
  }

  private cycleSlowMo(): void {
    if (this.refuseRoomControl('Ağır çekimi')) return;
    this.setSlowMo((this.slowMoIdx + 1) % SLOWMO_STEPS.length, true);
    this.shareRoomSettings();
  }

  private setSlowMo(index: number, tell: boolean): void {
    if (index === this.slowMoIdx) return;
    this.slowMoIdx = index;
    const sc = SLOWMO_STEPS[this.slowMoIdx];
    this.hud.setSlowMoScale(sc);
    if (!tell) return;
    this.hud.showAlert(
      sc < 1 ? `⏱ Ağır Çekim: ${sc}x (Lastik ezilmesini yakından izleyin!)` : '⏱ Normal Hız (1x)',
      'success',
      1800
    );
  }

  private onResize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private updateCamera(dt: number): void {
    if (this.lift.busy && !this.garageOpen) {
      this.visual.setCockpitView(false);
      this.flightCamera(dt);
      return;
    }
    this.driveCamera(dt);
    if (this.airBlend <= 0) return;
    // Back to the usual view without a jump
    this.airBlend = this.garageOpen ? 0 : Math.max(0, this.airBlend - dt / 1.6);
    const k = this.airBlend * this.airBlend * (3 - 2 * this.airBlend);
    this.camera.position.lerp(this.airPos, k);
    this.camera.quaternion.slerp(this.airQuat, k);
  }

  private driveCamera(dt: number): void {
    const p = this.interpPos;
    const q = this.interpQuat;
    const inCab = !this.garageOpen && CAMERA_MODES[this.camModeIdx] === 'cockpit';
    this.visual.setCockpitView(inCab);

    // Showcase turntable while Garage overlay is open
    if (this.garageOpen) {
      const angle = this.elapsed * 0.26 + 0.65;
      const dist = 6.2;
      this.camRig.lens(this.camera, 44, 0);
      this.camera.position.set(p.x + Math.sin(angle) * dist, p.y + 1.35, p.z + Math.cos(angle) * dist);
      this.camera.lookAt(p.x, p.y + 0.15, p.z);
      return;
    }

    const mode = CAMERA_MODES[this.camModeIdx];
    this._fwd.set(0, 0, 1).applyQuaternion(q);
    this._up.set(0, 1, 0).applyQuaternion(q);
    this._left.set(1, 0, 0).applyQuaternion(q);

    const look = this.look;
    look.stickX = this.input.pads.lookX;
    look.stickY = this.input.pads.lookY;
    if (inCab && this.visual.cockpit) {
      if (this.input.isOrbiting) this.orbitIdleTimer = 1.2;
      else if (this.orbitIdleTimer > 0) this.orbitIdleTimer -= dt;
      else if (Math.abs(this.physics.forwardSpeedMs) > 0.8) {
        const back = Math.exp(-dt * 3.2);
        this.lookYaw *= back;
        this.lookPitch *= back;
      }
      look.yaw = this.lookYaw;
      look.pitch = this.lookPitch;
      const st = this.input.settings;
      const steer = 0.5 * (this.interpSteer[0] + this.interpSteer[1]);
      this.camRig.cockpit(this.camera, this.visual.cockpit.eye, p, q, this.physics, look, steer, st.headMotion, st.cockpitFov, dt * SLOWMO_STEPS[this.slowMoIdx]);
      return;
    }
    if (!this.chasing) this.camRig.lens(this.camera, fitFov(44, this.camera.aspect, mode === 'hood' ? 50 : 34), 0);

    // Vehicle-anchored close-up cameras: zero trailing lag even at 70+ km/h!
    if (mode === 'front_wheel') {
      const flHub = this.interpHubPos[0];
      this._desiredPos
        .copy(flHub)
        .addScaledVector(this._left, 2.05)
        .addScaledVector(this._fwd, 0.95)
        .addScaledVector(this._up, 0.24);
      const gAtCam = this.world.sampleGround(this._desiredPos.x, this._desiredPos.z).height;
      if (this._desiredPos.y < gAtCam + 0.22) this._desiredPos.y = gAtCam + 0.22;
      this._desiredLook.copy(flHub).addScaledVector(this._up, -0.06);
      this.camera.position.copy(this._desiredPos);
      this.camera.lookAt(this._desiredLook);
      return;
    }

    if (mode === 'rear_axle') {
      const rl = this.interpHubPos[2];
      const rr = this.interpHubPos[3];
      this._desiredLook.addVectors(rl, rr).multiplyScalar(0.5);
      this._desiredPos
        .copy(this._desiredLook)
        .addScaledVector(this._fwd, -2.85)
        .addScaledVector(this._left, 1.35)
        .addScaledVector(this._up, 0.42);
      const gAtCam = this.world.sampleGround(this._desiredPos.x, this._desiredPos.z).height;
      if (this._desiredPos.y < gAtCam + 0.24) this._desiredPos.y = gAtCam + 0.24;
      this.camera.position.copy(this._desiredPos);
      this.camera.lookAt(this._desiredLook);
      return;
    }

    if (mode === 'hood') {
      this._desiredPos
        .copy(p)
        .addScaledVector(this._up, 0.92)
        .addScaledVector(this._fwd, 0.35)
        .addScaledVector(this._left, 0.32);
      this._desiredLook.copy(p).addScaledVector(this._fwd, 10).addScaledVector(this._up, -0.1);
      this.camera.position.copy(this._desiredPos);
      this.camera.lookAt(this._desiredLook);
      return;
    }

    if (this.chasing) {
      this.camRig.high = mode === 'chase_high';
      if (this.input.isOrbiting) this.orbitIdleTimer = 1.5;
      else if (this.orbitIdleTimer > 0) this.orbitIdleTimer = Math.max(0, this.orbitIdleTimer - dt);
      else if (Math.abs(this.physics.forwardSpeedMs) > 1.4) {
        const back = Math.exp(-dt * 1.6);
        this.orbitYaw *= back;
        this.orbitPitch = this.boomPitch + (this.orbitPitch - this.boomPitch) * back;
      }
      look.yaw = this.orbitYaw;
      look.pitch = this.orbitPitch;
      this.camRig.long += ((this.jobs.rider ? 2 : this.jobs.trailer ? 1 : 0) - this.camRig.long) * Math.min(1, dt * 1.5);
      this.camRig.chase(this.camera, p, q, this.physics, this.world, look, dt);
      return;
    }

    // Vehicle-anchored Free Orbit camera (ZERO world-space longitudinal lag!)
    const horizFwd = Math.hypot(this._fwd.x, this._fwd.z);
    if (horizFwd > 0.15) {
      const targetHeading = Math.atan2(this._fwd.x, this._fwd.z);
      const headingDiff = wrapAnglePi(targetHeading - this.chaseHeadingSmooth);
      const yawRate = this.physics.forwardSpeedMs > 0.5 ? 7.5 : 4.5;
      const kYaw = dt > 0 ? 1 - Math.exp(-yawRate * dt) : 1;
      this.chaseHeadingSmooth = wrapAnglePi(this.chaseHeadingSmooth + headingDiff * kYaw);
    }

    // Subtle vertical suspension-bounce cushioning only (never lags XZ!)
    const kVert = dt > 0 ? 1 - Math.exp(-12 * dt) : 1;
    this.camVertOffsetSmooth += (p.y - this.camVertOffsetSmooth) * kVert;
    const vertDelta = this.camVertOffsetSmooth - p.y;
    if (vertDelta > 0.28) this.camVertOffsetSmooth = p.y + 0.28;
    else if (vertDelta < -0.28) this.camVertOffsetSmooth = p.y - 0.28;

    if (this.input.isOrbiting) {
      this.orbitIdleTimer = 1.5;
    } else if (this.orbitIdleTimer > 0) {
      this.orbitIdleTimer = Math.max(0, this.orbitIdleTimer - dt);
    }

    const camYaw = this.orbitYaw;
    const dist = this.orbitDist;
    const horiz = Math.cos(this.orbitPitch) * dist;
    const vert = Math.sin(this.orbitPitch) * dist + 0.45;
    const anchorY = this.camVertOffsetSmooth;

    this._desiredPos.set(
      p.x + Math.sin(camYaw) * horiz,
      anchorY + vert,
      p.z + Math.cos(camYaw) * horiz
    );
    // Clamp camera Y above ground strictly AFTER computing final camera position!
    const groundAtCam = this.world.sampleGround(this._desiredPos.x, this._desiredPos.z).height;
    if (this._desiredPos.y < groundAtCam + 0.28) {
      this._desiredPos.y = groundAtCam + 0.28;
    }

    this._desiredLook.set(p.x, anchorY + 0.22, p.z);
    this.camera.position.copy(this._desiredPos);
    this.camera.lookAt(this._desiredLook);
  }

  private animate = (): void => {
    requestAnimationFrame(this.animate);
    const now = performance.now();
    const rawDt = Math.min(0.05, Math.max(0, (now - this.lastTime) / 1000));
    // Behind the cover nothing is drawn while a map is made, and the stops there say nothing about the computer
    const slow = (now - this.lastTime) / 1000;
    this.lastTime = now;
    if (this.isLoadingMap && this.loader.on) return;
    if (this.loader.on) this.governor.settle();
    else this.governor.frame(slow);
    this.elapsed += rawDt;

    const modalOpen = this.isUiModalOpen();
    const timeScale = this.garageOpen ? 1.0 : SLOWMO_STEPS[this.slowMoIdx];
    const simDt = this.stage || (this.photo.open && !this.mp.isConnected()) ? 0 : rawDt * timeScale;

    const ctrl = modalOpen || this.lift.busy || this.ride
      ? // Holding the brake at a standstill selects reverse, so the parking brake alone holds the truck.
        { throttle: 0, brake: this.physics.forwardSpeedMs > 0.5 ? 1 : 0, steer: 0, handbrake: true }
      : this.input.sample();
    // The truck holds still by itself while it pulls the fallen tree
    if ((this.sos.pulling || this.wild.pulling || this.quest.pulling || this.turnsFriend()) && Math.abs(ctrl.throttle) < 0.05) ctrl.handbrake = true;
    this.handHeld = ctrl.handbrake;
    if (modalOpen) this.input.pads.poll(true); // the menu button still works

    this.remotePlayers.onAxles ??= (name, broken, added, dist) => {
      if (added) this.audio.playAxle('snap', dist);
      this.hud.showAlert(
        added ? `🔧 ${name} aks kırdı (${axleList(added)}), ${Math.round(dist)} m uzakta: ${this.jobs.towing === 'lowbed' ? 'römorkuna alıp dükkâna götürebilirsin' : 'vinçle çekebilirsin'}` : `✅ ${name} aksını tamir etti`,
        added ? 'warn' : 'success', added ? 5500 : 2600
      );
    };
    // Update remote multiplayer players & stamp their mud tracks BEFORE physics & GPU flush!
    this.remotePlayers.watching = this.spect.id;
    this.remotePlayers.update(rawDt, this.camera, this.spect.on ? this.spect.focus : this.interpPos);

    // A rope on the stranded truck of a friend's game
    const far = this.physics.winch.active ? this.physics.winch.anchor : null;
    if (far?.id.startsWith('wreck@')) {
      const v = this.remotePlayers.wreckVelocity(far.id.slice(6).split(':')[0]);
      if (v) { this.physics.winch.isPeerTarget = true; this.physics.winch.peerTargetVelocity.copy(v); } else this.physics.releaseWinch();
    }
    if (far?.id.startsWith('trail@')) {
      const t = this.remotePlayers.getTrailer(far.id.slice(6));
      if (t) { this.physics.winch.isPeerTarget = true; this.physics.winch.peerTargetVelocity.copy(t.v); } else this.physics.releaseWinch();
    }
    const load = this.jobs.trailer;
    if (load) {
      load.ropes.length = 0;
      if (this.mp.isConnected()) for (const l of this.roomWinchLinks.values()) {
        if (l.targetId !== `trail@${this.mp.localId}`) continue;
        const from = new THREE.Vector3(), v = new THREE.Vector3();
        if (this.remotePlayers.getPeerHookPosAndVel(l.ownerId, l.ownerHook, from, v)) load.ropes.push({ from, v, rest: l.restLength });
      }
    }
    this.wreckRopes.length = 0;
    if (this.jobs.wreck && this.mp.isConnected()) for (const l of this.roomWinchLinks.values()) {
      if (!l.targetId.startsWith(`wreck@${this.mp.localId}:`)) continue;
      const remotePoint = new THREE.Vector3(), remoteVelocity = new THREE.Vector3();
      if (this.remotePlayers.getPeerHookPosAndVel(l.ownerId, l.ownerHook, remotePoint, remoteVelocity)) {
        this.wreckRopes.push({ linkId: l.linkId, localHook: l.targetId.endsWith(':rear') ? 'rear' : 'front', remotePoint, remoteVelocity, mode: l.mode, restLength: l.restLength, isPeerLink: true });
      }
    }

    // Sync live peer target velocity for outgoing winch link
    if (this.physics.winch.active && this.physics.winch.isPeerTarget && this.physics.winch.anchor) {
      const aid = this.physics.winch.anchor.id;
      if (aid.startsWith('player:')) {
        const lastColon = aid.lastIndexOf(':');
        if (lastColon > 7) {
          const pid = aid.slice(7, lastColon);
          const pHook: HookEnd = aid.slice(lastColon + 1) === 'rear' ? 'rear' : 'front';
          if (this.remotePlayers.getPeerHookPosAndVel(pid, pHook, this._winchHookB, this._winchVelTmp)) {
            this.physics.winch.peerTargetVelocity.copy(this._winchVelTmp);
            this.physics.winch.anchor.position.copy(this._winchHookB);
          }
        }
      }
    }

    // Build incoming peer-to-local external winch constraints
    this._externalWinchConstraints.length = 0;
    const localId = this.mp.localId;
    if (this.mp.isConnected() && localId && this.roomWinchLinks.size > 0) {
      let extIdx = 0;
      for (const lnk of this.roomWinchLinks.values()) {
        if (lnk.targetKind !== 'peer' || lnk.targetId !== localId) continue;
        if (extIdx >= this._extConstraintPool.length) break;
        const slot = this._extConstraintPool[extIdx];
        if (!this.remotePlayers.getPeerHookPosAndVel(
          lnk.ownerId,
          lnk.ownerHook,
          slot.remotePoint,
          slot.remoteVelocity
        )) {
          continue;
        }
        slot.linkId = lnk.linkId;
        slot.localHook = lnk.targetHook ?? 'rear';
        slot.mode = lnk.mode;
        slot.restLength = lnk.restLength;
        slot.isPeerLink = true;
        this._externalWinchConstraints.push(slot);
        extIdx++;
      }
    }

    // Fixed 120Hz multi-ray tire + suspension + 6-DOF physics with true render-state interpolation
    const fixedDt = 1 / 120;
    const wreck = this.jobs.wreck, remoteColliders = wreck ? [...this.remotePlayers.getColliders(), wreck.collider] : this.shop.on ? [] : this.remotePlayers.getColliders();
    this.updateTraffic(simDt, rawDt);
    // On the rope the truck feels nothing but the rope; while a map is loading it still stands where the old one was
    if (!this.carried && !this.isLoadingMap) this.accumulator += simDt;
    let steps = 0;
    while (this.accumulator >= fixedDt && steps < 6) {
      this.snapshotPrevState();
      this.physics.step(fixedDt, ctrl, this.world, remoteColliders, this._externalWinchConstraints);
      this.pulls.length = 0;
      if (this.physics.winch.active && this.physics.winch.anchor) this.pulls.push({ end: this.physics.winch.anchor.position, hook: this.physics.winch.hookEnd, n: this.physics.winch.tensionN });
      for (const e of this._externalWinchConstraints) this.pulls.push({ end: e.remotePoint, hook: e.localHook, n: this.physics.incomingWinchTensionN });
      this.righting.step(fixedDt, this.physics, this.pulls);
      this.jobs.wreck?.step(fixedDt, this.wreckRopes);
      if (!this.shop.on) this.jobs.trailer?.step(fixedDt);
      const physExt = this.physics as ExtendedVehiclePhysics;
      if (typeof physExt.driveshaftAngle !== 'number') {
        const w2 = this.physics.wheels[2];
        const w3 = this.physics.wheels[3];
        if (w2 && w3) {
          this.fallbackDriveshaftAngle += 0.5 * (w2.omega + w3.omega) * this.physics.spec.finalDriveRatio * fixedDt;
        }
      }
      this.accumulator -= fixedDt;
      steps++;
    }
    const { position: at0, velocity: v0, angularVelocity: w0 } = this.physics;
    if (!Number.isFinite(at0.x + at0.y + at0.z + v0.lengthSq() + w0.lengthSq()) || Math.abs(at0.y) > 1e5) {
      // Never leave a player with a truck that is nowhere
      this.teleportTo(this.activeSpawnId);
    }
    if (steps === 6) {
      this.accumulator = Math.min(this.accumulator, fixedDt * 0.999);
    }

    this.crashCooldown -= rawDt;
    if (this.physics.impactSpeed > 1.2 && this.crashCooldown <= 0) {
      const hit = this.physics.position;
      this.audio.playImpact(this.physics.impactSpeed, this.world.obstaclesNear?.(hit.x, hit.z), hit.x, hit.z);
      this.crashCooldown = 0.25;
    }
    this.physics.axles.delicacy = this.input.settings.axleWear;
    this._fwd.set(0, 0, 1).applyQuaternion(this.physics.quaternion);
    const at = this._truckState;
    at.x = this.physics.position.x;
    at.z = this.physics.position.z;
    at.heading = Math.atan2(this._fwd.x, this._fwd.z);
    at.speed = this.physics.velocity.length();
    at.rearLock = this.physics.rearDiffLock;
    const onRope = this.carried;
    const busy = this.garageOpen || this.shop.on || this.loader.on;
    this.shop.update(rawDt, this.driving && !this.loan && !this.garageOpen && !onRope && !this.stage && !this.isLoadingMap, at.x, at.z, at.speed);
    this.axleWatch.update(simDt, this.physics.axles, at, this.repairs, !busy);
    const f = this.friend;
    f.d = Infinity;
    if (this.mp.isConnected()) for (const q of this.remotePlayers.getPeerSummaries(this.interpPos)) {
      const at2 = this.remotePlayers.getPeerPosition(q.id), d = at2 ? Math.hypot(at2.x - at.x, at2.z - at.z) : Infinity;
      if (d < f.d) { f.d = d; f.name = q.name; f.id = q.id; }
    }
    const hard = !this.mp.mayControlRoom() && this.roomHard !== null ? this.roomHard : this.input.settings.hard;
    if (hard !== this.toldHard) {
      if (this.toldHard >= 0 && this.inRegion && !this.garageOpen) this.hud.showAlert(`Bölge zorluğu: ${hardnessOf(hard).name}`, 'success', 3000);
      this.toldHard = hard;
      this.hud.setHardness(hard);
    }
    this.jobs.setHardness(hard);
    this.condition.level = !this.mp.mayControlRoom() && this.roomDamage !== null ? this.roomDamage : this.input.settings.damage;
    this.condition.update(busy || onRope ? 0 : simDt, this.physics, busy ? 0 : this.physics.impactSpeed);
    this.care.update(simDt, this.physics, at.heading, this.repairs, !busy);
    this.dirt.use(this.activeVehicleId, this.loan !== null);
    if (this.driving && !busy && !onRope && !this.isLoadingMap) this.dirt.update(simDt, this.physics, GROUND.rain);
    this.wash.update(simDt, this.physics, this.driving && !busy && !onRope && !this.stage && !this.isLoadingMap);
    this.jobs.lent = this.loan !== null;
    if (this.driving && !busy && !onRope && !this.isLoadingMap) this.jobs.tend(this.physics);
    if (!busy && !onRope) this.jobs.update(simDt, this.physics, this.activeVehicleId, this.physics.impactSpeed, at.heading);
    this.story.update(rawDt);
    if (this.driving && !busy && !onRope && !this.stage) this.sos.update(simDt, this.physics, at.heading, this.physics.impactSpeed);
    if (this.driving && !busy && !onRope && !this.isLoadingMap) this.quest.update(simDt, this.physics, at.heading, this.physics.impactSpeed, !this.stage);
    if (this.inRegion) this.wild.update(simDt, this.physics, at.heading, this.driving && !busy && !onRope && !this.stage);
    this.movers.length = 0;
    this.movers.push(...this.sos.solid, ...this.wild.solid, ...this.quest.solid);
    if (this.inRegion && this.driving && !this.garageOpen && !onRope) this.jobs.watchGates(at.x, at.z, this.physics.velocity.x, this.physics.velocity.z);
    if (!busy && this.driving && simDt > 0 && !onRope) this.stats.update(simDt, this.physics, this.condition, this.jobs);
    this.impactFelt = Math.max(this.impactFelt * Math.exp(-rawDt * 14), this.physics.impactSpeed);
    this.physics.impactSpeed = 0;
    this.input.pads.rumble(this.physics, this.impactFelt, !modalOpen);

    // Handle auto-break (> 44 m) and throttled winch state sync
    if (this.physics.winch.autoBroken) {
      this.physics.winch.autoBroken = false;
      this.audio.playWinchClank(false);
      if (this.activeLocalLinkId) {
        const brokenId = this.activeLocalLinkId;
        this.activeLocalLinkId = null;
        this.roomWinchLinks.delete(brokenId);
        if (this.mp.isConnected()) {
          this.mp.sendWinchDetach(brokenId);
        }
      }
      this.hud.syncDrivetrainButtons(this.physics);
      this.syncWinchStripHud();
      this.hud.showAlert('⚠️ Vinç halatı koptu (44 m aşıldı)!', 'danger', 2800);
    } else if (!this.physics.winch.active && this.activeLocalLinkId) {
      // Let go by the game itself, as at the end of a rescue
      this.mp.sendWinchDetach(this.activeLocalLinkId);
      this.roomWinchLinks.delete(this.activeLocalLinkId);
      this.activeLocalLinkId = null;
      this.hud.syncDrivetrainButtons(this.physics);
      this.syncWinchStripHud();
    } else if (this.physics.winch.active && this.activeLocalLinkId && this.mp.isConnected()) {
      const lnk = this.roomWinchLinks.get(this.activeLocalLinkId);
      if (lnk) {
        lnk.mode = this.physics.winch.mode;
        lnk.restLength = this.physics.winch.restLength;
      }
      this.mp.sendWinchUpdate(
        this.activeLocalLinkId,
        this.physics.winch.mode,
        this.physics.winch.restLength
      );
    }

    const alpha = Math.max(0, Math.min(1, this.accumulator / fixedDt));
    if (!this.carried) this.computeInterpolatedPose(alpha);
    this.updateLift(simDt);
    this.updateRide(simDt);

    this.ghost.update(this.trailRun && COURSES[this.activeMapId] ? this.trailRun.running : null, this.interpPos, this.interpQuat, (x, z) => this.world.sampleGround(x, z).height);

    // Update active chunk streaming for large real-world maps (no-op on Test Parkuru!)
    this.world.updateStreaming?.(this.stage ?? this.interpPos);

    // Flush any carved mud/sand ruts (local + remote friends!)
    this.world.flushRutUpdates();

    // Sync GPU-deforming tires, articulated IFS/solid axle, driveshaft & contact shadow at exact alpha!
    const physExt = this.physics as ExtendedVehiclePhysics;
    const brakingVisual =
      physExt.isBraking ?? ((ctrl.brake > 0.1 && this.physics.gear > 0) || ctrl.handbrake);
    const reverseVisual = this.physics.gear === -1;
    const centerGroundY = this.world.sampleGround(this.interpPos.x, this.interpPos.z).height + (this.shop.outside ? 0.034 : 0);
    this.syncVisualWithPose(brakingVisual, reverseVisual, centerGroundY);

    // Broadcast local vehicle pose at throttled 20 Hz when online
    if (this.mp.isConnected() && this.driving) {
      const ns = this._netState;
      // Inside the workshop several can be at once: for the others the truck waits in the yard
      const yard = this.shop.outside, shownAt = yard?.p ?? this.interpPos, shownQ = yard?.q ?? this.interpQuat;
      ns.p[0] = shownAt.x;
      ns.p[1] = shownAt.y;
      ns.p[2] = shownAt.z;
      ns.q[0] = shownQ.x;
      ns.q[1] = shownQ.y;
      ns.q[2] = shownQ.z;
      ns.q[3] = shownQ.w;
      ns.v[0] = this.physics.velocity.x;
      ns.v[1] = this.physics.velocity.y;
      ns.v[2] = this.physics.velocity.z;
      this._netInvQuat.copy(this.interpQuat).invert();
      for (let i = 0; i < 4; i++) {
        this._netLocalHub.copy(this.interpHubPos[i]).sub(this.interpPos).applyQuaternion(this._netInvQuat);
        ns.h[i] = this._netLocalHub.y;
        ns.sp[i] = this.interpSpin[i];
        ns.mc[i] = this.physics.wheels[i].mudCoat;
        ns.df[i] = this.physics.wheels[i].deformation.maxDeflectionM;
        const w = this.physics.wheels[i];
        const hx = w.worldHubPos.x, hz = w.worldHubPos.z, d = (ns.rd![i] = w.grounded && !yard ? this.world.sampleGround(hx, hz).rutDepth : -1);
        if (this.world.holdsTracks && !yard) {
          const f = this._netLocalHub.set(0, 0, 1).applyQuaternion(this.interpQuat), l = Math.hypot(f.x, f.z) || 1;
          this.remotePlayers.history.wheel(`me/${i}`, hx, hz, f.x / l, f.z / l, d, this.physics.spec.tireWidth, w.mudCoat, this.physics.tread);
        }
      }
      ns.bd = this.dirt.value;
      ns.st = 0.5 * (this.interpSteer[0] + this.interpSteer[1]);
      ns.psi = this.physics.tirePsi;
      let flags = 0;
      if (brakingVisual) flags |= FLAG_BRAKE;
      if (reverseVisual) flags |= FLAG_REVERSE;
      if (this.lightsOn) flags |= FLAG_LIGHTS;
      if (this.physics.winch.active && this.physics.winch.anchor) {
        flags |= FLAG_WINCH;
        const ap = this.physics.winch.anchor.position;
        ns.wa = [ap.x, ap.y, ap.z];
      } else {
        delete ns.wa;
      }
      ns.fl = flags;
      ns.ax = this.physics.axles.broken;
      if (this.lift.phase !== 'off') {
        const h = this.lift.heli, f = (v: number): number => Math.round(v * 1000) / 1000;
        ns.he = [f(h.x), f(h.y), f(h.z), f(h.yaw), f(h.pitch), f(h.rope), this.lift.holds ? 1 : 0];
      } else delete ns.he;
      ns.up = packUpgrades(this.loan?.own ?? this.career.has(this.activeVehicleId));
      ns.lk = (this.loan ? this.loan.look : this.career.look(this.activeVehicleId)) || undefined;
      ns.an = this.fauna.report(this.physics.position.x, this.physics.position.z, this.peerSpots);
      ns.cg = this.jobs.cargoOnBoard?.id;
      ns.wr = this.jobs.wreck?.report();
      ns.tl = this.jobs.trailer?.report();
      ns.on = this.ride ? [this.ride.owner, this.ride.phase === 'on' ? 1 : 0, this.ride.turned ? 1 : 0] : undefined;
      ns.ld = this.rideAsk || undefined;
      ns.wt = this.spect.id ?? undefined;
      if (this.trailRun && COURSES[this.activeMapId] && !COURSES[this.activeMapId]!.region) ns.tr = this.trailRun.report();
      else delete ns.tr;
      this.mp.sendState(ns);
      this.askForTracks();

    }
    if (this.mp.isConnected()) {
      if (this.hud.isMpDrawerOpen() || this.garageOpen) {
        this.mpUiTimer += rawDt;
        if (this.mpUiTimer >= 0.5) {
          this.mpUiTimer = 0;
          this.refreshMpPlayersUi();
        }
      }
    }

    // Tight texel-snapped vehicle shadow + animated water + 3D catenary winch cables + soft particles + audio (using interpPos!)
    this.env.updateSunFollow(this.stage ?? this.interpPos);
    const wx = this.env.weather;
    const storm = this.fun.blowing;
    wx.murk = storm !== null;
    wx.expected = this.sos.running || this.fun.storm?.kind === 'kar';
    wx.hold = this.film.snow ?? (this.sos.snows ? { snow: DEEP, hidden: false } : null);
    wx.low = (this.sos.snows && !(this.film.on && !wx.hold?.hidden)) || (storm?.kind === 'kar' && this.tale !== null);
    this.env.updateVisuals(this.elapsed, null, null);
    this.world.updateWater?.(this.elapsed, this.env.sunDir);
    this.updateWinchCables();
    this.updateTogether(simDt);
    this.updateWatching(rawDt);
    if (this.replay.on) { this.remotePlayers.show(false); this.jobs.show(false); }
    this.particles.update(simDt, this.physics);
    this.audio.washing = this.wash.noise;
    const view = CAMERA_MODES[this.camModeIdx];
    // The sound engine knows the cabin mix by the name of the bonnet view
    const st = this.input.settings;
    if (this.input.pads.radio !== this.padTalk) {
      this.padTalk = this.input.pads.radio;
      if (this.padTalk) this.radio.press();
      else this.radio.release();
    }
    this.radio.setLevel(this.audio.enabled ? st.soundLevel * st.radioLevel : 0);
    this.radio.update();
    if (this.garageOpen) this.radio.release();
    this.radioPanel.update();
    // The truck steps back during a call, for the ear and for the open microphone
    const master = st.soundLevel * (this.radio.transmitting || this.radio.receiving ? 0.55 : this.radio.telling ? 0.7 : 1);
    if (Math.abs(this.audio.masterLevel - master) > 1e-6 || this.audio.engineLevel !== st.engineLevel) this.audio.setLevels(master, st.engineLevel);
    this.audio.setScene(view === 'cockpit' ? 'hood' : view === 'chase_high' ? 'chase' : view, this.garageOpen || this.shop.on, this.activeMapId, ctrl.throttle, this.camera);
    this.audio.update(this.physics, timeScale);
    const ear = this.camera.position, lh = this.lift.heli;
    this.audio.setRotor(this.garageOpen ? Infinity : Math.min(this.lift.phase === 'off' ? Infinity : Math.hypot(lh.x - ear.x, lh.y - ear.y, lh.z - ear.z), this.remotePlayers.heliDistance(ear)));
    const reelingDir: -1 | 0 | 1 =
      this.physics.winch.active && this.physics.winch.mode === 'reel_in'
        ? 1
        : this.physics.winch.active && this.physics.winch.mode === 'spool_out'
          ? -1
          : 0;
    const audioTension = Math.max(
      this.physics.winch.active ? this.physics.winch.tensionRatio : 0,
      Math.min(1, this.physics.incomingWinchTensionN / 44000)
    );
    const up = this.ride?.phase === 'up' || (this.jobs.rider && this.jobs.trailer?.loading);
    this.audio.updateWinchAudio(up ? 1 : reelingDir, up ? 0.45 : audioTension, timeScale);
    if (this.photo.open) this.photo.update(rawDt);
    else if (this.film.on) this.film.update(rawDt, this.camera);
    else if (this.replay.on) this.replay.update(rawDt, this.camera);
    else if (this.spect.id !== null) { this.visual.setCockpitView(false); this.spect.update(rawDt, this.camera, this.input.isOrbiting, this.input.pads); }
    else if (this.shop.outside) { this.visual.setCockpitView(false); this.shop.camera(this.camera, rawDt, this.interpPos); }
    else { this.updateCamera(rawDt); this.spect.update(rawDt, this.camera, false, this.input.pads); }
    const camMode = CAMERA_MODES[this.camModeIdx];
    viewTarget.value.set(this.interpPos.x, this.interpPos.y + 0.35, this.interpPos.z, !this.shop.on && (this.garageOpen || (camMode !== 'cockpit' && camMode !== 'hood')) ? 1 : 0);
    if (this.replay.on) { const f = this.replay.focus; viewTarget.value.set(f.x, f.y + 0.35, f.z, this.replay.clear ? 0 : 1); }
    else if (this.spect.id !== null) { const f = this.spect.focus; viewTarget.value.set(f.x, f.y + 0.35, f.z, 1); }
    if (view === 'cockpit' && !busy) {
      this.visual.cockpit?.update(this.physics, ctrl, 0.5 * (this.interpSteer[0] + this.interpSteer[1]), this.lightsOn, rawDt);
    }
    this.updateWinchPickerProjection();

    // Live FPS & draw-call readout
    this.fpsFrames++;
    this.fpsAccum += rawDt;
    if (this.fpsAccum >= 0.4) {
      const fps = this.fpsFrames / this.fpsAccum;
      const calls = this.renderer.info.render.calls;
      const triangles = this.renderer.info.render.triangles;
      this.hud.setFps(fps, calls);
      (window as unknown as { __perfStats?: { fps: number; calls: number; triangles: number } }).__perfStats = {
        fps: Math.round(fps),
        calls,
        triangles
      };
      this.fpsFrames = 0;
      this.fpsAccum = 0;
    }

    if (!this.garageOpen) {
      this.hudTimer += rawDt;
      if (this.hudTimer >= 0.08) {
        this.hudTimer = 0;
        this.hud.update(this.physics, ctrl.handbrake, this.lightsOn);
        this.hud.setFuel(this.condition.level > 0 ? this.condition.fuel / this.condition.tank : null);
        this.syncWinchStripHud();
      }
      if (COURSES[this.activeMapId] && !COURSES[this.activeMapId]!.region) this.trailRun?.update(simDt, this.interpPos.x, this.interpPos.z, this.activeVehicleId, () => (this.mp.isConnected() ? this.remotePlayers.getTrailRivals() : []), rawDt);
      if (this.activeMapId !== 'proving_ground') {
        if (this.driving) this.bigMap.tick(rawDt);
        this.gpsTimer += rawDt;
        if (this.gpsTimer >= 0.10) {
          this.gpsTimer = 0;
          this._gpsFriends.length = 0;
          const peers = this.remotePlayers.getPeerSummaries(this.interpPos);
          for (let i = 0; i < peers.length; i++) {
            const pr = peers[i];
            const pos = this.remotePlayers.getPeerPosition(pr.id);
            if (pos) {
              this._gpsFriends.push({ x: pos.x, z: pos.z, color: pr.color, name: pr.name });
            }
          }
          const goal = this.goal;
          if (goal) this._gpsFriends.push({ x: goal.x, z: goal.z, color: '#ffb02e', name: 'Hedef' });
          this._fwd.set(0, 0, 1).applyQuaternion(this.interpQuat);
          const heading = Math.atan2(this._fwd.x, this._fwd.z);
          const stats = this.gpsMiniMap.update(
            this.interpPos.x,
            this.interpPos.y,
            this.interpPos.z,
            heading,
            this._gpsFriends,
            this.jobs.guide.line,
            Object.values(this.shop.doors)
          );
          this.hud.updateGpsStats(stats);
          if (this.garageOpen) this.bigMap.toggle(false);
          this.bigMap.draw();
        }
      }
    }

    this.updateFauna(simDt);
    this.jobs.guide.frame(this.camera, this.interpPos, this.photo.open || busy || this.stage !== null);
    this.jobs.trailer?.draw(this.shop.outside?.p ?? this.interpPos, this.shop.outside?.q ?? this.interpQuat, rawDt, this.interpPart);
    if (this.mp.isConnected() && !this.replay.on) this.remotePlayers.seat(this.mp.localId, this.jobs.trailer);
    this.renderer.render(this.scene, this.camera);
  };
}

/** Without WebGL the menu shows but nothing can start, so say why and what to do. */
function showStartupError(err: unknown): void {
  document.getElementById('loader')?.classList.remove('on');
  console.error(err);
  const probe = document.createElement('canvas');
  const noWebGl = !probe.getContext('webgl2');
  const box = document.createElement('div');
  box.id = 'startup-error';
  box.setAttribute('role', 'alert');
  box.style.cssText =
    'position:fixed;left:50%;top:20px;transform:translateX(-50%);z-index:9999;box-sizing:border-box;width:min(620px,94vw);' +
    'padding:16px 20px;border-radius:12px;background:#7f1d1d;border:1px solid #f87171;color:#fff;font:15px/1.5 system-ui,sans-serif';
  const title = document.createElement('b');
  title.textContent = noWebGl ? 'Tarayıcıda 3B grafik (WebGL) kapalı, oyun başlayamıyor.' : 'Oyun başlatılamadı.';
  const text = document.createElement('div');
  text.textContent = noWebGl
    ? 'Tarayıcıyı tamamen kapatıp yeniden aç. Düzelmezse tarayıcı ayarlarında "Grafik hızlandırmayı kullan" seçeneğini aç.'
    : `Sayfayı yenile. Hata: ${err instanceof Error ? err.message : String(err)}`;
  box.append(title, text);
  document.body.appendChild(box);
  for (const id of ['btn-start-drive', 'btn-enter-room', 'btn-new-room', 'btn-solo']) {
    const btn = document.getElementById(id) as HTMLButtonElement | null;
    if (btn) {
      btn.disabled = true;
      btn.style.opacity = '0.45';
    }
  }
}

installLightCulling();
installSunShadow();
installFriendLamps();
void loadBuildTextures().catch((e) => console.warn('Building textures did not load', e));
void loadGameTextures().then((textures) => {
  const app = new OffroadProvingGroundApp(textures);
  if (new URLSearchParams(window.location.search).has('debug')) {
    (window as unknown as { __app?: unknown }).__app = app;
  }
}).catch(showStartupError);
