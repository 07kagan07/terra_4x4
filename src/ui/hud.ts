import { COURSES } from '../world/courses';
import { VehicleHookEnd, VehiclePhysics, VehicleWinchMode } from '../physics/vehiclePhysics';
import { DriveMode, VehicleId, VEHICLE_SPECS } from '../vehicles/specs';
import { SOIL_PROFILES, type SurfaceType } from '../physics/terramechanics';
import { GraphicsQuality } from '../world/testBenchTerrain';
import type { MapId } from '../world/worldTypes';
import { Lobby } from './lobby';
import type { ChatMessage, HookEnd, MpConnectionStatus, RoomSummary, WinchMode } from '../net/multiplayerTypes';
import type { RemotePeerSummary } from '../net/remotePlayerManager';
import type { GpsHudStats } from './gpsMiniMap';

export interface WinchMarkerView {
  key: string;
  screenX: number;
  screenY: number;
  label: string;
  distM: number;
  isPeer: boolean;
  color: string;
}

export interface WinchIncomingView {
  linkId: string;
  ownerName: string;
  ownerHook: HookEnd;
  tensionKn: number;
}

export interface HudCallbacks {
  onPreviewVehicle: (vehicleId: VehicleId, colorHex: string) => void;
  onStartDrive: (vehicleId: VehicleId, colorHex: string, spawnId: string, mapId: MapId) => void;
  /** null = play alone */
  onEnterRoom: (name: string, roomCode: string | null) => void;
  onLobbyBack: () => void;
  /** False when the map may not be chosen */
  onPickMap: (mapId: MapId) => Promise<boolean>;
  onOpenGarage: () => void;
  onSelectTeleport: (spawnId: string) => void;
  onQualityChange: (q: GraphicsQuality) => void;
  onDriveMode: (mode: DriveMode) => void;
  onToggleRearLock: () => void;
  onToggleFrontLock: () => void;
  onToggleHdc: () => void;
  onToggleTcs: () => void;
  onWinchClick: () => void;
  onWinchSelectHook: (hook: HookEnd) => void;
  onWinchSelectInitMode: (mode: WinchMode) => void;
  onWinchAutoAttach: () => void;
  onWinchCancelPicker: () => void;
  onWinchPickMarker: (key: string) => void;
  onWinchModeChange: (mode: WinchMode) => void;
  onWinchDetach: () => void;
  onWinchDetachIncoming: (linkId: string) => void;
  onPsiChange: (psi: number) => void;
  onToggleManualTrans: () => void;
  onShiftUp: () => void;
  onShiftDown: () => void;
  onCycleCamera: () => void;
  onToggleLights: () => void;
  onToggleXRay: () => void;
  onCycleSlowMo: () => void;
  onHorn: () => void;
  onToggleAudio: () => void;
  onToggleTouch: () => void;
  onResetSoil: () => void;
  onRecover: () => void;
  onMpJoin: (name: string, roomCode: string) => void;
  onMpLeave: () => void;
  onEndSession: () => void;
  onMpCopyLink: () => void;
  onMpSendChat: (text: string) => void;
  onMpTeleportToPeer: (peerId: string) => void;
  onMpWatch: (peerId: string) => void;
  mayOpenGarage: () => boolean;
  onHardness: (n: number) => void;
  /** Where a drive on this map may begin; null = everywhere */
  startsOf: (map: MapId) => Array<[string, string]> | null;
  /** Flights from here on the present map; null = the menu sets the truck down at once */
  flights: () => Array<{ id: string; text: string; can: boolean }> | null;
  /** Text of the button beside a friend */
  tripTo: (peerId: string) => string;
  onToggleListed: () => void;
  /** True when the drive may begin; otherwise the player is marked as ready */
  onStartPressed: () => boolean;
  onMpRequestRooms: () => void;
}

const TELE_KEY = 'terra-hud-tele';

const MODE_HINTS: Record<DriveMode, string> = {
  '2H': 'Asfalt ve düz yol',
  '4A': 'Karışık zemin: güç kendiliğinden dağılır',
  '4H': 'Çamur, kar, gevşek zemin',
  '4L': 'Dik yokuş, kaya, derin çamur: yavaş ve güçlü'
};

/** The preset that suits each ground: soft ones want a wide footprint, hard ones a firm sidewall */
const PSI_FOR_GROUND: Record<SurfaceType, number> = {
  mud: 12, soupy_bog: 12, snow: 12, sand: 16, rock: 16,
  grass: 22, forest_soil: 22, packed_dirt: 22, gravel: 22, water_bed: 22, asphalt: 32, ice: 16
};

/** full: every panel, min: gauges only, off: nothing but the warnings and the button that brings it back */
type HudLevel = 'full' | 'min' | 'off';
const HUD_LEVELS: HudLevel[] = ['full', 'min', 'off'];
const HUD_LABELS: Record<HudLevel, string> = { full: 'tam', min: 'sade', off: 'gizli' };
const HUD_KEY = 'terra_hud_v1';

const SPAWNS: Partial<Record<MapId, Array<[string, string]>>> = {
  konyaalti_feslikan: [
    ['konyaalti', '🏖️ Konyaaltı Atatürk Blv'],
    ['bogacay', '🌉 Boğaçay Köprüsü / Hurma'],
    ['cakirlar', '🌳 Çakırlar Merkez'],
    ['geyikbayiri', '🧗 Geyikbayırı'],
    ['caglarca', '↪️ Çağlarca'],
    ['orman_gecidi', '🌲 Karçukuru / Sedir Geçidi'],
    ['feslikan', '⛰️ Feslikan Yaylası']
  ],
  proving_ground: [
    ['bog', '🌊 Çok Cıvık Bataklık'],
    ['mud', '🟤 Yapışkan Çamur'],
    ['sand', '🏜️ Derin Kum'],
    ['snow', '❄️ Derin Kar (05D)'],
    ['snow_hill', '🏔️ Karlı Tepe & Yayla'],
    ['rocks', '🪨 Kaya Parkuru'],
    ['logs', '🪵 Kütük & Basamak'],
    ['moguls', '〰️ Çapraz Artikülasyon'],
    ['ramp', '📐 22° RTI Rampası'],
    ['pad', '📐 Düz Zemin & PSI']
  ]
};
const spawnsOf = (map: MapId): Array<[string, string]> => COURSES[map]?.spawns ?? SPAWNS[map] ?? [];

export class OffroadHud {
  private hudLevel: { out: HudLevel; cab: HudLevel } = { out: 'full', cab: 'min' };
  private inCab = false;
  private readonly elHud = document.getElementById('hud')!;
  private readonly elPsiPresets = Array.from(document.querySelectorAll<HTMLButtonElement>('#psi-presets button'));
  private psi = 22;
  private psiForGround = 22;
  private mode: DriveMode = '4H';
  private modes: DriveMode[] = [];
  private readonly elLamps = Array.from(document.querySelectorAll<HTMLElement>('#hud-lamps span'));
  private readonly lampOn: boolean[] = this.elLamps.map(() => false);
  private readonly elFuel = document.getElementById('val-fuel');
  private readonly elTemp = document.getElementById('val-temp')!;
  private lastTemp = NaN;
  private lastShifting = false;
  private selectedVehicle: VehicleId = 'ranger';
  private selectedColors: Record<VehicleId, string> = {
    ranger: VEHICLE_SPECS.ranger.defaultColor,
    amarok: VEHICLE_SPECS.amarok.defaultColor,
    l200: VEHICLE_SPECS.l200.defaultColor,
    jimny: VEHICLE_SPECS.jimny.defaultColor,
    hilux: VEHICLE_SPECS.hilux.defaultColor,
    rubicon: VEHICLE_SPECS.rubicon.defaultColor
  };
  private selectedSpawn = 'kamp';
  selectedMap: MapId = 'dort_diyar';
  readonly lobby = new Lobby();
  private alertTimeout: number | null = null;

  private pitchCtx: CanvasRenderingContext2D;
  private rollCtx: CanvasRenderingContext2D;

  private readonly elSpeed = document.getElementById('val-speed')!;
  private readonly elGear = document.getElementById('val-gear')!;
  private readonly elRpm = document.getElementById('val-rpm')!;
  private readonly elRpmBar = document.getElementById('rpm-bar-fill')!;
  private readonly elPitch = document.getElementById('val-pitch')!;
  private readonly elRoll = document.getElementById('val-roll')!;
  private readonly elPatch = document.getElementById('val-patch')!;
  private readonly elSoilRut = document.getElementById('val-soil-rut');
  private readonly elTorque = document.getElementById('val-torque')!;
  private readonly elSurfBadge = document.getElementById('hud-surface')!;
  private readonly elSurfName = document.getElementById('hud-surface-name')!;
  private readonly elVehicleName = document.getElementById('hud-vehicle-name')!;
  private readonly elCamLabel = document.getElementById('cam-label')!;
  private readonly elSlowMoLabel = document.getElementById('slowmo-label')!;
  private readonly elAlert = document.getElementById('hud-alert')!;
  private readonly elWmFdiff = document.getElementById('wm-fdiff')!;
  private readonly elWmRdiff = document.getElementById('wm-rdiff')!;
  private readonly elWmTcase = document.getElementById('wm-tcase')!;
  private readonly elWheelBoxes = [
    document.getElementById('wm-fl')!,
    document.getElementById('wm-fr')!,
    document.getElementById('wm-rl')!,
    document.getElementById('wm-rr')!
  ];
  private readonly elMpDrawer = document.getElementById('mp-drawer');
  private readonly elMpChipDot = document.getElementById('mp-chip-dot');
  private readonly elMpChipLabel = document.getElementById('mp-chip-label');
  private readonly elMpDrawerDot = document.getElementById('mp-drawer-dot');
  private readonly elMpDrawerRoom = document.getElementById('mp-drawer-room');
  private readonly elMpPing = document.getElementById('mp-ping');
  private readonly elMpOfflineBox = document.getElementById('mp-offline-box');
  private readonly elMpOnlineBox = document.getElementById('mp-online-box');
  private readonly elMpPlayersList = document.getElementById('mp-players-list');
  private readonly elMpRoomsList = document.getElementById('mp-rooms-list');
  private readonly elMpChatLog = document.getElementById('mp-chat-log');
  private readonly elMpNameGarage = document.getElementById('mp-name-input') as HTMLInputElement | null;
  private readonly elMpRoomGarage = document.getElementById('mp-room-input') as HTMLInputElement | null;
  private readonly elMpNameDrawer = document.getElementById('mp-drawer-name') as HTMLInputElement | null;
  private readonly elMpRoomDrawer = document.getElementById('mp-drawer-room-input') as HTMLInputElement | null;
  private readonly elMpChatInput = document.getElementById('mp-chat-input') as HTMLInputElement | null;

  // Winch picker & control strip elements
  private readonly elWinchPickerLayer = document.getElementById('winch-picker-layer');
  private readonly elWinchStrip = document.getElementById('winch-strip');
  private readonly elWinchPickerBar = document.getElementById('winch-picker-bar');
  private readonly elWinchActiveBar = document.getElementById('winch-active-bar');
  private readonly elWinchIncomingList = document.getElementById('winch-incoming-list');
  private readonly elWinchHookFront = document.getElementById('btn-winch-hook-front');
  private readonly elWinchHookRear = document.getElementById('btn-winch-hook-rear');
  private readonly elWinchInitReel = document.getElementById('btn-winch-init-reel');
  private readonly elWinchInitTether = document.getElementById('btn-winch-init-tether');
  private readonly elWinchPickerHint = document.getElementById('winch-picker-hint');
  private readonly elWinchTargetLabel = document.getElementById('winch-target-label');
  private readonly elWinchLengthVal = document.getElementById('winch-length-val');
  private readonly elWinchTensionVal = document.getElementById('winch-tension-val');
  private readonly elWinchTensionFill = document.getElementById('winch-tension-fill');
  private readonly elWinchReel = document.getElementById('btn-winch-reel');
  private readonly elWinchTether = document.getElementById('btn-winch-tether');
  private readonly elGpsPanel = document.getElementById('gps-panel');
  private readonly elGpsLandmark = document.getElementById('gps-landmark');
  private readonly elGpsAlt = document.getElementById('gps-alt');
  private readonly elGpsRem = document.getElementById('gps-rem');
  private readonly elSpawnSelect = document.getElementById('spawn-select') as HTMLSelectElement | null;
  private readonly elSpawnPickLabel = document.getElementById('spawn-pick-label');
  private readonly elSelectTeleport = document.getElementById('select-teleport') as HTMLSelectElement | null;
  private readonly elBtnResetSoil = document.getElementById('btn-reset-soil');

  // Cached UI values to eliminate redundant DOM/Canvas churn
  private lastSpeedText = '';
  private lastGearText = '';
  private lastRpmText = '';
  private lastRpmPct = -1;
  private lastSurfLabel = '';
  private lastPitchRounded = 9999;
  private lastRollRounded = 9999;
  private lastPatchText = '';
  private lastSoilText = '';
  private lastTorqueText = '';
  private lastDriveMode = '';
  private readonly elSurfDot = this.elSurfBadge.querySelector('.dot') as HTMLElement | null;
  private readonly elWinchSpool = document.getElementById('btn-winch-spool');

  private readonly markerBtnPool = new Map<string, {
    btn: HTMLButtonElement;
    dot: HTMLSpanElement;
    labelEl: HTMLSpanElement;
    distEl: HTMLSpanElement;
    seen: boolean;
  }>();
  private readonly incomingRowPool = new Map<string, {
    row: HTMLDivElement;
    textEl: HTMLSpanElement;
    seen: boolean;
  }>();

  constructor(private cb: HudCallbacks) {
    this.pitchCtx = (document.getElementById('pitch-canvas') as HTMLCanvasElement).getContext('2d')!;
    this.rollCtx = (document.getElementById('roll-canvas') as HTMLCanvasElement).getContext('2d')!;
    if (window.matchMedia('(max-width: 820px), (max-height: 520px)').matches) this.hudLevel.out = 'min';
    try {
      const saved = JSON.parse(window.localStorage.getItem(HUD_KEY) ?? '{}') ?? {};
      if (HUD_LEVELS.includes(saved.out)) this.hudLevel.out = saved.out;
      if (HUD_LEVELS.includes(saved.cab)) this.hudLevel.cab = saved.cab;
    } catch {
      // No storage: defaults
    }
    this.applyHudLevel();
    this.initMultiplayerInputs();
    this.bindEvents();
  }

  private initMultiplayerInputs(): void {
    let savedName = '';
    try {
      savedName = window.localStorage.getItem('terra_mp_name') || '';
    } catch {
      // ignore storage restrictions
    }
    if (!savedName) {
      savedName = `Sürücü-${Math.floor(10 + Math.random() * 89)}`;
    }
    const urlRoom = new URLSearchParams(window.location.search).get('room');
    const cleanRoom = urlRoom
      ? urlRoom.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 12) || 'GENEL'
      : 'GENEL';

    if (this.elMpNameGarage) this.elMpNameGarage.value = savedName;
    if (this.elMpNameDrawer) this.elMpNameDrawer.value = savedName;
    if (this.elMpRoomGarage) this.elMpRoomGarage.value = cleanRoom;
    if (this.elMpRoomDrawer) this.elMpRoomDrawer.value = cleanRoom;

    if (urlRoom) {
      this.elMpNameGarage?.focus();
      this.lobby.note(`${cleanRoom} odasına davet edildin. Adını yaz, odaya gir.`);
    }
  }

  private generateRoomCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = 'R';
    for (let i = 0; i < 4; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    return code;
  }

  private readAndPersistName(source: 'garage' | 'drawer'): string {
    const srcEl = source === 'garage' ? this.elMpNameGarage : this.elMpNameDrawer;
    const raw = (srcEl?.value || '').trim().slice(0, 18);
    const name = raw || `Sürücü-${Math.floor(10 + Math.random() * 89)}`;
    if (this.elMpNameGarage) this.elMpNameGarage.value = name;
    if (this.elMpNameDrawer) this.elMpNameDrawer.value = name;
    try {
      window.localStorage.setItem('terra_mp_name', name);
    } catch {
      // ignore
    }
    return name;
  }

  private readRoomCode(source: 'garage' | 'drawer'): string {
    const srcEl = source === 'garage' ? this.elMpRoomGarage : this.elMpRoomDrawer;
    const clean = (srcEl?.value || 'GENEL').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 12);
    const finalCode = clean.length >= 2 ? clean : 'GENEL';
    if (this.elMpRoomGarage) this.elMpRoomGarage.value = finalCode;
    if (this.elMpRoomDrawer) this.elMpRoomDrawer.value = finalCode;
    return finalCode;
  }

  private bindEvents(): void {
    document.querySelectorAll<HTMLButtonElement>('.vehicle-card').forEach((card) => {
      card.addEventListener('click', () => {
        const vid = card.dataset.vehicle as VehicleId;
        this.selectedVehicle = vid;
        document.querySelectorAll('.vehicle-card').forEach((c) => c.classList.toggle('active', c === card));
        this.cb.onPreviewVehicle(vid, this.selectedColors[vid]);
      });
    });

    document.querySelectorAll<HTMLElement>('.color-dots').forEach((group) => {
      const vid = group.dataset.vehicle as VehicleId;
      group.querySelectorAll<HTMLElement>('.cdot').forEach((dot) => {
        dot.addEventListener('click', (e) => {
          e.stopPropagation();
          this.selectedVehicle = vid;
          this.selectedColors[vid] = dot.dataset.color || VEHICLE_SPECS[vid].defaultColor;
          group.querySelectorAll('.cdot').forEach((d) => d.classList.toggle('active', d === dot));
          document.querySelectorAll<HTMLButtonElement>('.vehicle-card').forEach((c) => {
            c.classList.toggle('active', c.dataset.vehicle === vid);
          });
          this.cb.onPreviewVehicle(vid, this.selectedColors[vid]);
        });
      });
    });

    document.querySelectorAll<HTMLButtonElement>('.map-card').forEach((card) => {
      card.addEventListener('click', () => {
        const mapId = card.dataset.map as MapId;
        void this.cb.onPickMap(mapId).then((ok) => { if (ok) this.selectMap(mapId); });
      });
    });

    // Two kinds of the same landscape: changing the kind also changes the chosen map
    document.querySelectorAll<HTMLElement>('#map-hard button').forEach((b) => b.addEventListener('click', () => this.cb.onHardness(Number(b.dataset.hard))));
    document.querySelectorAll<HTMLElement>('#map-mode button').forEach((b) => b.addEventListener('click', () => {
      const mode = b.dataset.mode!, now = this.selectedMap, land = now.split('_')[0], other = document.querySelector<HTMLElement>(`.map-card[data-mode="${mode}"][data-map^="${land}_"]`)?.dataset.map as MapId | undefined;
      if (!other || other === now) { this.showMapMode(mode); return; }
      void this.cb.onPickMap(other).then((ok) => { if (ok) this.selectMap(other); });
    }));
    this.showMapMode('region');

    this.elSpawnSelect?.addEventListener('change', () => { this.selectedSpawn = this.elSpawnSelect!.value; });
    this.renderSpawnOptionsForMap(this.selectedMap);

    document.getElementById('btn-start-drive')?.addEventListener('click', () => {
      if (this.cb.onStartPressed()) this.startDrive();
    });

    document.getElementById('step-room')?.addEventListener('submit', (e) => {
      e.preventDefault();
      this.cb.onEnterRoom(this.readAndPersistName('garage'), this.readRoomCode('garage'));
    });
    document.getElementById('btn-new-room')?.addEventListener('click', () => {
      if (this.elMpRoomGarage) this.elMpRoomGarage.value = this.generateRoomCode();
      this.cb.onEnterRoom(this.readAndPersistName('garage'), this.readRoomCode('garage'));
    });
    document.getElementById('btn-solo')?.addEventListener('click', () => this.cb.onEnterRoom(this.readAndPersistName('garage'), null));
    document.getElementById('btn-lobby-back')?.addEventListener('click', () => this.cb.onLobbyBack());
    document.getElementById('btn-lobby-listed')?.addEventListener('click', () => this.cb.onToggleListed());
    this.lobby.onPickRoom = (code) => {
      if (this.elMpRoomGarage) this.elMpRoomGarage.value = code;
      this.cb.onEnterRoom(this.readAndPersistName('garage'), code);
    };
    this.lobby.watchRooms(() => this.cb.onMpRequestRooms());
    document.getElementById('btn-lobby-invite')?.addEventListener('click', () => this.cb.onMpCopyLink());

    document.getElementById('btn-mp-panel')?.addEventListener('click', () => {
      const opening = this.elMpDrawer?.classList.toggle('hidden') === false;
      if (opening) {
        this.cb.onMpRequestRooms();
      }
    });

    document.getElementById('btn-mp-close')?.addEventListener('click', () => {
      this.elMpDrawer?.classList.add('hidden');
    });

    document.getElementById('btn-mp-drawer-join')?.addEventListener('click', () => {
      const name = this.readAndPersistName('drawer');
      const room = this.readRoomCode('drawer');
      this.cb.onMpJoin(name, room);
    });

    document.getElementById('btn-mp-drawer-new')?.addEventListener('click', () => {
      const code = this.generateRoomCode();
      if (this.elMpRoomDrawer) this.elMpRoomDrawer.value = code;
      if (this.elMpRoomGarage) this.elMpRoomGarage.value = code;
      const name = this.readAndPersistName('drawer');
      this.cb.onMpJoin(name, code);
    });

    document.getElementById('btn-mp-drawer-refresh')?.addEventListener('click', () => {
      this.cb.onMpRequestRooms();
    });

    document.getElementById('btn-mp-copy')?.addEventListener('click', () => {
      this.cb.onMpCopyLink();
    });

    document.getElementById('btn-mp-leave')?.addEventListener('click', () => {
      this.cb.onMpLeave();
    });

    document.getElementById('mp-chat-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!this.elMpChatInput) return;
      const txt = this.elMpChatInput.value.trim();
      if (txt) {
        this.cb.onMpSendChat(txt);
        this.elMpChatInput.value = '';
      }
      this.elMpChatInput.blur();
    });

    document.getElementById('btn-open-garage')?.addEventListener('click', () => {
      if (!this.cb.mayOpenGarage()) return;
      this.openGarage();
      this.cb.onOpenGarage();
    });

    const selTp = document.getElementById('select-teleport') as HTMLSelectElement | null;
    selTp?.addEventListener('change', () => {
      if (selTp.value) this.cb.onSelectTeleport(selTp.value);
      selTp.blur();
    });

    const selQ = document.getElementById('select-quality') as HTMLSelectElement | null;
    selQ?.addEventListener('change', () => {
      this.cb.onQualityChange(selQ.value as GraphicsQuality);
      selQ.blur();
    });

    document.querySelectorAll<HTMLButtonElement>('#drive-mode-seg button').forEach((btn) => {
      btn.addEventListener('click', () => this.cb.onDriveMode(btn.dataset.mode as DriveMode));
    });

    document.getElementById('btn-rear-lock')?.addEventListener('click', () => this.cb.onToggleRearLock());
    document.getElementById('btn-front-lock')?.addEventListener('click', () => this.cb.onToggleFrontLock());
    document.getElementById('btn-tcs')?.addEventListener('click', () => this.cb.onToggleTcs());
    document.getElementById('btn-hdc')?.addEventListener('click', () => this.cb.onToggleHdc());
    document.getElementById('btn-winch')?.addEventListener('click', () => this.cb.onWinchClick());

    // Winch picker & control strip actions
    this.elWinchHookFront?.addEventListener('click', () => this.cb.onWinchSelectHook('front'));
    this.elWinchHookRear?.addEventListener('click', () => this.cb.onWinchSelectHook('rear'));
    this.elWinchInitReel?.addEventListener('click', () => this.cb.onWinchSelectInitMode('reel_in'));
    this.elWinchInitTether?.addEventListener('click', () => this.cb.onWinchSelectInitMode('tether'));
    document.getElementById('btn-winch-auto')?.addEventListener('click', () => this.cb.onWinchAutoAttach());
    document.getElementById('btn-winch-picker-cancel')?.addEventListener('click', () => this.cb.onWinchCancelPicker());
    this.elWinchReel?.addEventListener('click', () => this.cb.onWinchModeChange('reel_in'));
    this.elWinchTether?.addEventListener('click', () => this.cb.onWinchModeChange('tether'));
    this.elWinchSpool?.addEventListener('click', () => this.cb.onWinchModeChange('spool_out'));
    document.getElementById('btn-winch-detach')?.addEventListener('click', () => this.cb.onWinchDetach());

    // Live tyre pressure (8..40 PSI): the slider holds the value, every other control goes through it
    const psiSlider = document.getElementById('slider-psi') as HTMLInputElement | null;
    psiSlider?.addEventListener('input', () => {
      this.showPsi(Number(psiSlider.value));
      this.cb.onPsiChange(Number(psiSlider.value));
    });
    psiSlider?.addEventListener('change', () => psiSlider.blur());
    psiSlider?.addEventListener('pointerup', () => psiSlider.blur());
    this.elPsiPresets.forEach((b) => b.addEventListener('click', () => this.setPsi(Number(b.dataset.psi))));
    this.bindPsiHold('btn-psi-down', -1);
    this.bindPsiHold('btn-psi-up', 1);
    this.showPsi(Number(psiSlider?.value ?? 22));

    document.getElementById('btn-trans-mode')?.addEventListener('click', () => this.cb.onToggleManualTrans());
    document.getElementById('btn-shift-up')?.addEventListener('click', () => this.cb.onShiftUp());
    document.getElementById('btn-shift-down')?.addEventListener('click', () => this.cb.onShiftDown());

    document.getElementById('btn-camera')?.addEventListener('click', () => this.cb.onCycleCamera());
    document.getElementById('btn-hud')?.addEventListener('click', () => this.cycleHudLevel());
    // The horn answers the press, not the release
    for (const id of ['btn-horn', 't-horn']) document.getElementById(id)?.addEventListener('pointerdown', () => this.cb.onHorn());
    for (const id of ['btn-lights', 't-light']) document.getElementById(id)?.addEventListener('click', () => this.cb.onToggleLights());
    document.getElementById('t-mode')?.addEventListener('click', () => {
      const m = this.modes;
      if (m.length) this.cb.onDriveMode(m[(m.indexOf(this.mode) + 1) % m.length]);
    });
    document.getElementById('t-psi')?.addEventListener('click', () => {
      const steps = this.elPsiPresets.map((b) => Number(b.dataset.psi));
      const now = Number(psiSlider?.value);
      this.setPsi(steps.find((p) => p > now) ?? steps[0]);
      this.showAlert(`Lastik basıncı: ${psiSlider?.value} PSI`, 'success', 1000);
    });

    // Rarely used tools: any press outside closes the list, and so does a choice other than slow motion
    const more = document.getElementById('more-menu');
    const btnMore = document.getElementById('btn-more');
    // It ends for the whole room: a second press is asked for
    const end = document.getElementById('btn-end-session')!, endText = end.querySelector('span')!;
    const calm = (): void => { delete end.dataset.sure; endText.textContent = 'Oturumu bitir'; };
    end.addEventListener('click', () => {
      if (end.dataset.sure) { calm(); this.cb.onEndSession(); return; }
      end.dataset.sure = '1';
      endText.textContent = 'Emin misin? Tekrar bas';
    });
    const showMore = (on: boolean): void => {
      calm();
      if (on) this.syncFlights();
      more?.classList.toggle('hidden', !on);
      btnMore?.setAttribute('aria-expanded', String(on));
    };
    btnMore?.addEventListener('click', () => showMore(Boolean(more?.classList.contains('hidden'))));
    more?.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (b && b.id !== 'btn-slowmo' && !b.dataset.sure) showMore(false);
    });
    more?.addEventListener('change', () => showMore(false));
    window.addEventListener('pointerdown', (e) => {
      const t = e.target as HTMLElement;
      if (!t.closest?.('#more-menu, #btn-more')) showMore(false);
    }, true);
    window.addEventListener('keydown', (e) => { if (e.code === 'Escape') showMore(false); });
    document.getElementById('btn-xray')?.addEventListener('click', () => this.cb.onToggleXRay());
    document.getElementById('btn-slowmo')?.addEventListener('click', () => this.cb.onCycleSlowMo());
    document.getElementById('btn-audio')?.addEventListener('click', () => this.cb.onToggleAudio());
    document.getElementById('btn-touch-toggle')?.addEventListener('click', () => this.cb.onToggleTouch());
    document.getElementById('btn-reset-soil')?.addEventListener('click', () => this.cb.onResetSoil());
    document.getElementById('btn-recover')?.addEventListener('click', () => this.cb.onRecover());

    // A clicked button must not keep the focus: the driving keys would draw a ring around it
    this.elHud.addEventListener('click', (e) => (e.target as HTMLElement).closest('button')?.blur());

    // Suspension readings stay out of the way until asked for
    const showTele = (on: boolean): void => {
      this.elHud.classList.toggle('show-tele', on);
      document.getElementById('btn-tele')?.classList.toggle('active', on);
      try {
        window.localStorage.setItem(TELE_KEY, on ? '1' : '0');
      } catch {
        // Lasts for the session only
      }
    };
    let tele = false;
    try {
      tele = window.localStorage.getItem(TELE_KEY) === '1';
    } catch {
      // Hidden, then
    }
    showTele(tele);
    document.getElementById('btn-tele')?.addEventListener('click', () => showTele(!this.elHud.classList.contains('show-tele')));
    document.getElementById('btn-collapse-tele')?.addEventListener('click', () => showTele(false));

    for (const id of ['btn-help', 'btn-garage-help']) document.getElementById(id)?.addEventListener('click', () => {
      document.getElementById('help-modal')?.classList.remove('hidden');
    });
    document.getElementById('btn-close-help')?.addEventListener('click', () => {
      document.getElementById('help-modal')?.classList.add('hidden');
    });
  }

  startDrive(): void {
    this.closeGarage();
    this.cb.onStartDrive(this.selectedVehicle, this.selectedColors[this.selectedVehicle], this.selectedSpawn, this.selectedMap);
  }

  /** Marks the map in the start screen, also when somebody else has chosen it */
  selectMap(mapId: MapId): void {
    if (mapId === this.selectedMap) return;
    this.selectedMap = mapId;
    document.querySelectorAll<HTMLElement>('.map-card').forEach((c) => c.classList.toggle('active', c.dataset.map === mapId));
    const mode = document.querySelector<HTMLElement>(`.map-card[data-map="${mapId}"]`)?.dataset.mode;
    if (mode) this.showMapMode(mode);
    this.renderSpawnOptionsForMap(mapId);
  }

  setHardness(n: number): void {
    document.querySelectorAll<HTMLElement>('#map-hard button').forEach((b) => { const on = Number(b.dataset.hard) === n; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
  }

  /** Shows the cards of one kind: open regions or timed courses */
  private showMapMode(mode: string): void {
    document.getElementById('map-cards')!.dataset.mode = mode;
    document.getElementById('map-hard')!.hidden = mode !== 'region';
    document.querySelectorAll<HTMLElement>('#map-mode button').forEach((b) => { b.classList.toggle('active', b.dataset.mode === mode); b.setAttribute('aria-pressed', String(b.dataset.mode === mode)); });
  }

  /** The list of starting points anew: a place was found, or the garage opened in the middle of a drive */
  refreshStarts(): void { this.renderSpawnOptionsForMap(this.selectedMap); }

  private renderSpawnOptionsForMap(mapId: MapId): void {
    const items = this.cb.startsOf(mapId) ?? spawnsOf(mapId);

    this.selectedSpawn = items[0][0];
    if (this.elSpawnPickLabel) {
      this.elSpawnPickLabel.textContent =
        COURSES[mapId]?.region ? 'Nereden başlayalım' : COURSES[mapId] ? 'Başlangıç (🟢 kolay → 🔴 çok zor)' : mapId === 'proving_ground' ? 'Test istasyonu' : 'Başlangıç';
    }

    this.elSpawnSelect?.replaceChildren(...items.map(([id, label]) => new Option(label, id)));

    this.syncTeleportDropdown(mapId, spawnsOf(mapId), this.selectedSpawn);
  }

  /** 0..1, null where nothing is used up */
  setFuel(share: number | null): void {
    if (!this.elFuel) return;
    const text = share === null ? '' : `⛽ %${Math.ceil(share * 100)}`;
    if (this.elFuel.textContent !== text) this.elFuel.textContent = text;
    this.elFuel.classList.toggle('low', share !== null && share < 0.12);
  }

  /** "Şuraya git", or in a region the flights with their prices */
  private syncFlights(): void {
    const list = this.cb.flights(), sel = this.elSelectTeleport, name = document.querySelector('.menu-go span');
    if (name) name.textContent = list ? 'Helikopter' : 'Şuraya git';
    if (!list || !sel) return;
    const first = new Option('Nereye uçalım?', '');
    sel.replaceChildren(first, ...list.map((f) => { const o = new Option(f.text, f.id); o.disabled = !f.can; return o; }));
    sel.value = '';
  }

  syncTeleportDropdown(mapId: MapId, items?: Array<[string, string]>, activeId?: string): void {
    const list = items ?? spawnsOf(mapId);

    if (this.elSelectTeleport) {
      this.elSelectTeleport.textContent = '';
      for (const [id, label] of list) {
        const opt = document.createElement('option');
        opt.value = id;
        opt.textContent = label.replace(/^[^\p{L}\d]+/u, '');
        this.elSelectTeleport.appendChild(opt);
      }
      if (activeId) this.elSelectTeleport.value = activeId;
    }

    const isMapMode = mapId !== 'proving_ground';
    this.elGpsPanel?.classList.toggle('hidden', !isMapMode);
  }

  updateGpsStats(stats: GpsHudStats): void {
    if (this.elGpsLandmark) this.elGpsLandmark.textContent = stats.landmarkName;
    if (this.elGpsAlt) this.elGpsAlt.textContent = stats.nearM === undefined ? `${stats.altM} m • %${stats.progressPct}` : `${stats.altM} m`;
    if (this.elGpsRem) this.elGpsRem.textContent = `${((stats.nearM ?? stats.remainingKm * 1000) / 1000).toFixed(1)} km`;
  }

  openGarage(): void {
    this.refreshStarts();
    document.getElementById('garage-overlay')?.classList.remove('hidden');
    document.getElementById('hud')?.classList.add('hidden');
  }

  closeGarage(): void {
    document.getElementById('garage-overlay')?.classList.add('hidden');
    document.getElementById('hud')?.classList.remove('hidden');
  }

  showAlert(msg: string, level: 'warn' | 'danger' | 'success' = 'warn', durationMs = 2800): void {
    this.elAlert.textContent = msg;
    this.elAlert.className = `hud-alert ${level}`;
    if (this.alertTimeout !== null) window.clearTimeout(this.alertTimeout);
    this.alertTimeout = window.setTimeout(() => {
      this.elAlert.classList.add('hidden');
    }, durationMs);
  }

  /** Steps through full, plain and hidden, separately for the cab and the outside views. */
  cycleHudLevel(): void {
    const v = this.inCab ? 'cab' : 'out';
    this.hudLevel[v] = HUD_LEVELS[(HUD_LEVELS.indexOf(this.hudLevel[v]) + 1) % HUD_LEVELS.length];
    this.applyHudLevel();
    this.showAlert(`Göstergeler: ${HUD_LABELS[this.hudLevel[v]]}`, 'success', 1200);
    try {
      window.localStorage.setItem(HUD_KEY, JSON.stringify(this.hudLevel));
    } catch {
      // Lasts for the session only
    }
  }

  setCockpitView(on: boolean): void {
    this.inCab = on;
    this.applyHudLevel();
  }

  private applyHudLevel(): void {
    this.elHud.dataset.level = this.inCab ? this.hudLevel.cab : this.hudLevel.out;
    this.elHud.classList.toggle('in-cab', this.inCab);
  }

  /** Tyre pressure by keys, through the slider so that both stay in step. */
  stepPsi(delta: number): void {
    const s = document.getElementById('slider-psi') as HTMLInputElement | null;
    if (!s) return;
    this.setPsi(Number(s.value) + delta);
    this.showAlert(`Lastik basıncı: ${s.value} PSI`, 'success', 1000);
  }

  private setPsi(psi: number): void {
    const s = document.getElementById('slider-psi') as HTMLInputElement | null;
    if (!s) return;
    s.value = String(psi);
    s.dispatchEvent(new Event('input'));
  }

  /** One step per press, then a steady run while held. */
  private bindPsiHold(id: string, delta: number): void {
    const btn = document.getElementById(id);
    if (!btn) return;
    const slider = document.getElementById('slider-psi') as HTMLInputElement;
    let timer = 0;
    const stop = (): void => window.clearTimeout(timer);
    const step = (wait: number): void => {
      this.setPsi(Number(slider.value) + delta);
      timer = window.setTimeout(() => step(70), wait);
    };
    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      stop();
      btn.setPointerCapture(e.pointerId);
      step(380);
    });
    for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) btn.addEventListener(ev, stop);
  }

  private showPsi(psi: number): void {
    this.psi = psi;
    const put = (id: string, text: string): void => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };
    put('val-psi', `${psi} PSI`);
    put('val-bar', `${(psi * 0.0689476).toFixed(1).replace('.', ',')} bar`);
    this.elPsiPresets.forEach((b) => b.classList.toggle('active', Number(b.dataset.psi) === psi));
    const t = document.querySelector('#t-psi b');
    if (t) t.textContent = String(psi);
    this.showPsiHint();
    this.showDriveLine();
  }

  /** Says what the pressure does, and what suits the ground under the wheels when it is well off. */
  private showPsiHint(): void {
    const best = this.psiForGround;
    this.elPsiPresets.forEach((b) => b.classList.toggle('best', Number(b.dataset.psi) === best));
    const el = document.getElementById('psi-hint');
    if (!el) return;
    const off = Math.abs(this.psi - best) > 4;
    el.classList.toggle('tip', off);
    el.textContent = off
      ? `Bu zemine ${best} PSI daha uygun`
      : this.psi <= 13 ? 'En geniş taban, en az batma'
      : this.psi <= 19 ? 'Geniş taban, kayayı sarar'
      : this.psi <= 27 ? 'Karma arazi için dengeli'
      : 'Sert yanak, asfaltta net direksiyon';
  }

  private showDriveLine(): void {
    const el = document.getElementById('val-drive');
    if (el) el.textContent = `${this.mode} · ${this.psi} PSI`;
  }

  private setLamp(i: number, on: boolean): void {
    if (this.lampOn[i] === on) return;
    this.lampOn[i] = on;
    this.elLamps[i].classList.toggle('on', on);
    if (i === 4) this.setLightsState(on);
  }

  setCameraLabel(label: string): void {
    this.elCamLabel.textContent = label;
  }

  setLightsState(on: boolean): void {
    this.setCtl('btn-lights', on, on ? 'Yanıyor' : 'Kapalı');
    document.getElementById('t-light')?.classList.toggle('lit', on);
  }

  /** A driving switch: lit when on, with its state in words. */
  private setCtl(id: string, on: boolean, state: string): void {
    const b = document.getElementById(id);
    if (!b) return;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
    const s = b.querySelector('small');
    if (s) s.textContent = state;
  }

  setXRayState(on: boolean): void {
    document.getElementById('btn-xray')?.classList.toggle('active', on);
  }

  setSlowMoScale(scale: number): void {
    this.elSlowMoLabel.textContent = `${scale}x`;
    document.getElementById('btn-slowmo')?.classList.toggle('active', scale < 1);
  }

  setAudioState(on: boolean): void {
    const btn = document.getElementById('btn-audio');
    btn?.classList.toggle('muted', !on);
  }

  setFps(fps: number, drawCalls?: number): void {
    const el = document.getElementById('hud-fps');
    if (!el) return;
    el.textContent = `${Math.round(fps)} FPS`;
    el.style.color = fps >= 50 ? '#4ade80' : fps >= 30 ? '#facc15' : '#f87171';
    if (drawCalls !== undefined) {
      el.title = `Draw calls: ${drawCalls}`;
    }
  }

  getLocalPlayerName(): string {
    const val = (this.elMpNameDrawer?.value || this.elMpNameGarage?.value || '').trim();
    return val || 'Sürücü';
  }

  isMpDrawerOpen(): boolean {
    return Boolean(this.elMpDrawer && !this.elMpDrawer.classList.contains('hidden'));
  }

  setMpStatus(status: MpConnectionStatus, roomCode: string | null, peerCount: number): void {
    if (this.elMpChipDot) {
      this.elMpChipDot.className = `mp-status-dot ${status}`;
    }
    if (this.elMpDrawerDot) {
      this.elMpDrawerDot.className = `mp-status-dot ${status}`;
    }
    if (this.elMpChipLabel) {
      if (status === 'connected' && roomCode) {
        this.elMpChipLabel.textContent = `${roomCode} (${peerCount + 1})`;
      } else if (status === 'connecting') {
        this.elMpChipLabel.textContent = 'Bağlanıyor...';
      } else {
        this.elMpChipLabel.textContent = 'Tek kişi';
      }
    }
    if (this.elMpDrawerRoom) {
      this.elMpDrawerRoom.textContent =
        status === 'connected' && roomCode
          ? `Oda: ${roomCode}`
          : status === 'connecting'
            ? 'Bağlanıyor...'
            : 'Çevrimdışı';
    }
    const online = status === 'connected';
    this.elMpOfflineBox?.classList.toggle('hidden', online);
    this.elMpOnlineBox?.classList.toggle('hidden', !online);
  }

  /** Dims what only the host of a room may use; pressing it still explains why. */
  setRoomLocked(locked: boolean): void {
    for (const b of [document.getElementById('btn-slowmo'), this.elBtnResetSoil]) b?.classList.toggle('room-locked', locked);
  }

  setMpPing(pingMs: number): void {
    if (!this.elMpPing) return;
    this.elMpPing.textContent = `${pingMs} ms`;
    this.elMpPing.style.color = pingMs < 60 ? '#4ade80' : pingMs < 140 ? '#facc15' : '#f87171';
  }

  updateMpRoomsList(rooms: RoomSummary[]): void {
    const el = this.elMpRoomsList;
    if (!el) return;
    el.textContent = '';
    if (rooms.length === 0) {
      const hint = document.createElement('span');
      hint.className = 'mp-player-meta';
      hint.textContent = 'Aktif oda yok — GENEL veya yeni oda aç!';
      el.appendChild(hint);
      return;
    }
    for (const r of rooms) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mp-room-pill';
      btn.textContent = `${r.code} (${r.count}/${r.max})`;
      btn.addEventListener('click', () => {
        if (this.elMpRoomDrawer) this.elMpRoomDrawer.value = r.code;
        if (this.elMpRoomGarage) this.elMpRoomGarage.value = r.code;
        const name = this.readAndPersistName('drawer');
        this.cb.onMpJoin(name, r.code);
      });
      el.appendChild(btn);
    }
  }

  updateMpPlayersList(
    localName: string,
    localVehicleId: VehicleId,
    localColor: string,
    peers: RemotePeerSummary[],
    radioChannelOf: (id: string | null) => number,
    /** null = this player leads the room */
    hostId: string | null
  ): void {
    const el = this.elMpPlayersList;
    if (!el) return;
    el.textContent = '';

    const makeRow = (
      name: string,
      vehicleId: VehicleId,
      color: string,
      metaText: string,
      tpPeerId?: string
    ) => {
      const row = document.createElement('div');
      row.className = 'mp-player-row';

      const info = document.createElement('div');
      info.className = 'mp-player-info';

      const dot = document.createElement('span');
      dot.className = 'mp-player-dot';
      dot.style.background = color;

      const textWrap = document.createElement('div');
      const nameEl = document.createElement('div');
      nameEl.className = 'mp-player-name';
      nameEl.textContent = name;
      const metaEl = document.createElement('div');
      metaEl.className = 'mp-player-meta';
      metaEl.textContent = `${VEHICLE_SPECS[vehicleId].shortName} • ${metaText}`;

      textWrap.appendChild(nameEl);
      textWrap.appendChild(metaEl);
      info.appendChild(dot);
      info.appendChild(textWrap);
      row.appendChild(info);

      if (tpPeerId) {
        const eye = document.createElement('button');
        eye.type = 'button';
        eye.className = 'mp-tp-btn mp-eye';
        eye.textContent = 'İzle';
        eye.title = 'Onun kamerasından izle (Tab)';
        eye.addEventListener('click', () => this.cb.onMpWatch(tpPeerId));
        row.appendChild(eye);
        const tpBtn = document.createElement('button');
        tpBtn.type = 'button';
        tpBtn.className = 'mp-tp-btn';
        tpBtn.textContent = this.cb.tripTo(tpPeerId);
        tpBtn.addEventListener('click', () => this.cb.onMpTeleportToPeer(tpPeerId));
        row.appendChild(tpBtn);
      }
      return row;
    };

    el.appendChild(makeRow(`${hostId === null ? '👑 ' : ''}${localName} (Sen)`, localVehicleId, localColor, `${hostId === null ? 'Oda kurucusu • ' : ''}Telsiz K${radioChannelOf(null)}`));
    for (const p of peers) {
      el.appendChild(makeRow(p.id === hostId ? `👑 ${p.name}` : p.name, p.vehicleId, p.color, `${p.id === hostId ? 'Oda kurucusu • ' : ''}${p.distanceM} m • Telsiz K${radioChannelOf(p.id)}${p.axles ? ' • 🔧 aks kırık' : ''}`, p.id));
    }
  }

  appendChatMessage(msg: ChatMessage): void {
    const log = this.elMpChatLog;
    if (!log) return;
    const row = document.createElement('div');
    row.className = msg.system ? 'mp-chat-msg system' : 'mp-chat-msg';
    if (msg.system) {
      row.textContent = msg.text;
    } else {
      const strong = document.createElement('strong');
      strong.textContent = `${msg.name}: `;
      const span = document.createElement('span');
      span.textContent = msg.text;
      row.appendChild(strong);
      row.appendChild(span);
    }
    log.appendChild(row);
    while (log.childNodes.length > 60) {
      log.removeChild(log.firstChild!);
    }
    log.scrollTop = log.scrollHeight;
  }

  clearChatLog(): void {
    if (this.elMpChatLog) this.elMpChatLog.textContent = '';
  }

  syncDrivetrainButtons(phys: VehiclePhysics): void {
    this.elVehicleName.textContent = phys.spec.displayName;
    document.querySelectorAll<HTMLButtonElement>('#drive-mode-seg button').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === phys.driveMode);
      // A mode the vehicle was not built with is not offered
      b.hidden = !phys.spec.availableModes.includes(b.dataset.mode as DriveMode);
    });
    this.mode = phys.driveMode;
    this.modes = phys.spec.availableModes;
    const hint = document.getElementById('mode-hint');
    if (hint) hint.textContent = MODE_HINTS[phys.driveMode];
    const tMode = document.querySelector('#t-mode b');
    if (tMode) tMode.textContent = phys.driveMode;
    this.showDriveLine();

    const btnRear = document.getElementById('btn-rear-lock') as HTMLButtonElement | null;
    const btnFront = document.getElementById('btn-front-lock') as HTMLButtonElement | null;
    const btnTrans = document.getElementById('btn-trans-mode') as HTMLButtonElement | null;

    if (btnRear) btnRear.hidden = !phys.spec.hasRearLocker;
    if (btnFront) btnFront.hidden = !phys.spec.hasFrontLocker;
    this.elLamps[1].hidden = !phys.spec.hasFrontLocker;
    this.setCtl('btn-rear-lock', phys.rearDiffLock, phys.rearDiffLock ? 'Kilitli' : 'Serbest');
    this.setCtl('btn-front-lock', phys.frontDiffLock, phys.frontDiffLock ? 'Kilitli' : 'Serbest');
    this.setCtl('btn-hdc', phys.hdcEnabled, phys.hdcEnabled ? 'Devrede' : 'Kapalı');
    // On is the normal state, so only its absence is marked
    const tcs = document.getElementById('btn-tcs');
    this.setCtl('btn-tcs', false, phys.tractionControl ? 'Açık' : 'Kapalı');
    tcs?.classList.toggle('off', !phys.tractionControl);
    tcs?.setAttribute('aria-pressed', String(phys.tractionControl));
    this.elLamps[8].textContent = phys.tractionControl ? 'TCS' : 'TCS KAPALI';
    this.setCtl('btn-winch', phys.winch.active, phys.winch.active ? (phys.winch.pulling ? 'Çekiyor' : 'Bağlı') : 'Bağla');
    if (btnTrans) btnTrans.textContent = phys.manualTrans ? 'MANUEL' : 'AUTO';
  }

  updateWinchStrip(state: {
    pickerOpen: boolean;
    hookEnd: VehicleHookEnd;
    initMode: WinchMode;
    reachableCount: number;
    active: boolean;
    targetLabel: string;
    cableLengthM: number;
    tensionN: number;
    tensionRatio: number;
    mode: VehicleWinchMode;
    incoming: WinchIncomingView[];
  }): void {
    const showAny = state.pickerOpen || state.active || state.incoming.length > 0;
    this.elWinchStrip?.classList.toggle('hidden', !showAny);
    this.elWinchPickerBar?.classList.toggle('hidden', !state.pickerOpen);
    this.elWinchActiveBar?.classList.toggle('hidden', !state.active);
    this.elWinchIncomingList?.classList.toggle('hidden', state.incoming.length === 0);

    if (state.pickerOpen) {
      this.elWinchHookFront?.classList.toggle('active', state.hookEnd === 'front');
      this.elWinchHookRear?.classList.toggle('active', state.hookEnd === 'rear');
      this.elWinchInitReel?.classList.toggle('active', state.initMode === 'reel_in');
      this.elWinchInitTether?.classList.toggle('active', state.initMode === 'tether');
      if (this.elWinchPickerHint) {
        this.elWinchPickerHint.textContent =
          state.reachableCount > 0
            ? `${state.reachableCount} nokta menzilde (38 m)`
            : 'Menzilde nokta yok (38 m)';
      }
    }

    if (state.active) {
      if (this.elWinchTargetLabel) {
        this.elWinchTargetLabel.textContent = state.targetLabel || 'Vinç Noktası';
      }
      if (this.elWinchLengthVal) {
        this.elWinchLengthVal.textContent = `${state.cableLengthM.toFixed(1)} m`;
      }
      if (this.elWinchTensionVal) {
        this.elWinchTensionVal.textContent = `${Math.round(state.tensionN / 1000)} kN`;
      }
      if (this.elWinchTensionFill) {
        const pct = Math.max(0, Math.min(100, Math.round(state.tensionRatio * 100)));
        this.elWinchTensionFill.style.width = `${pct}%`;
      }
      this.elWinchReel?.classList.toggle('active', state.mode === 'reel_in');
      this.elWinchTether?.classList.toggle('active', state.mode === 'tether');
      this.elWinchSpool?.classList.toggle('active', state.mode === 'spool_out');
    }

    const listEl = this.elWinchIncomingList;
    if (listEl) {
      for (const entry of this.incomingRowPool.values()) {
        entry.seen = false;
      }
      for (let i = 0; i < state.incoming.length; i++) {
        const inc = state.incoming[i];
        const hookTr = inc.ownerHook === 'rear' ? 'Arka' : 'Ön';
        let entry = this.incomingRowPool.get(inc.linkId);
        if (!entry) {
          const row = document.createElement('div');
          row.className = 'winch-incoming-row';
          const textEl = document.createElement('span');
          textEl.className = 'winch-incoming-text';
          const detachBtn = document.createElement('button');
          detachBtn.type = 'button';
          detachBtn.className = 'winch-action-btn danger';
          detachBtn.textContent = '✕ Çöz';
          const linkId = inc.linkId;
          detachBtn.addEventListener('click', () => this.cb.onWinchDetachIncoming(linkId));
          row.appendChild(textEl);
          row.appendChild(detachBtn);
          listEl.appendChild(row);
          entry = { row, textEl, seen: true };
          this.incomingRowPool.set(inc.linkId, entry);
        }
        entry.seen = true;
        entry.textEl.textContent = `🔗 ${inc.ownerName} (${hookTr}) sana bağlı • ${Math.round(inc.tensionKn)} kN`;
      }
      for (const [key, entry] of this.incomingRowPool.entries()) {
        if (!entry.seen) {
          entry.row.remove();
          this.incomingRowPool.delete(key);
        }
      }
    }
  }

  updateWinchPickerMarkers(markers: WinchMarkerView[]): void {
    const layer = this.elWinchPickerLayer;
    if (!layer) return;

    if (markers.length === 0) {
      layer.classList.add('hidden');
      for (const entry of this.markerBtnPool.values()) {
        entry.btn.style.display = 'none';
      }
      return;
    }

    layer.classList.remove('hidden');
    for (const entry of this.markerBtnPool.values()) {
      entry.seen = false;
    }

    for (let i = 0; i < markers.length; i++) {
      const m = markers[i];
      let entry = this.markerBtnPool.get(m.key);
      if (!entry) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = m.isPeer ? 'winch-marker peer' : 'winch-marker world';
        const dot = document.createElement('span');
        dot.className = 'winch-marker-dot';
        const labelEl = document.createElement('span');
        const distEl = document.createElement('span');
        distEl.className = 'winch-marker-dist';
        btn.appendChild(dot);
        btn.appendChild(labelEl);
        btn.appendChild(distEl);
        const markerKey = m.key;
        btn.addEventListener('pointerdown', (e) => {
          e.stopPropagation();
        });
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.cb.onWinchPickMarker(markerKey);
        });
        layer.appendChild(btn);
        entry = { btn, dot, labelEl, distEl, seen: true };
        this.markerBtnPool.set(m.key, entry);
      }

      entry.seen = true;
      entry.btn.style.display = 'inline-flex';
      entry.btn.style.transform = `translate3d(${m.screenX.toFixed(1)}px, ${m.screenY.toFixed(1)}px, 0) translate(-50%, -50%)`;
      entry.btn.className = m.isPeer ? 'winch-marker peer' : 'winch-marker world';
      entry.dot.style.background = m.color;
      entry.labelEl.textContent = m.label;
      entry.distEl.textContent = `${Math.round(m.distM)} m`;
    }

    for (const [key, entry] of this.markerBtnPool.entries()) {
      if (!entry.seen) {
        entry.btn.remove();
        this.markerBtnPool.delete(key);
      }
    }
  }

  update(phys: VehiclePhysics, handbrake = false, lightsOn = false): void {
    const speedStr = Math.round(phys.speedKmh).toString();
    if (speedStr !== this.lastSpeedText) {
      this.lastSpeedText = speedStr;
      this.elSpeed.textContent = speedStr;
    }

    const gearText = phys.gear === -1 ? 'R' : (phys.manualTrans ? `M${phys.gear}` : `D${phys.gear}`);
    if (gearText !== this.lastGearText) {
      this.lastGearText = gearText;
      this.elGear.textContent = gearText;
    }

    const rpmRounded = Math.round(phys.rpm / 10) * 10;
    const rpmStr = `${rpmRounded} RPM`;
    if (rpmStr !== this.lastRpmText) {
      this.lastRpmText = rpmStr;
      this.elRpm.textContent = rpmStr;
    }

    const rpmPct = Math.round(Math.min(100, Math.max(5, ((phys.rpm - 600) / (phys.spec.redlineRpm - 600)) * 100)));
    if (rpmPct !== this.lastRpmPct) {
      this.lastRpmPct = rpmPct;
      this.elRpmBar.style.width = `${rpmPct}%`;
    }

    this.setLamp(0, phys.rearDiffLock);
    this.setLamp(1, phys.frontDiffLock);
    this.setLamp(2, phys.hdcEnabled);
    this.setLamp(3, handbrake);
    this.setLamp(4, lightsOn);
    this.setLamp(5, phys.absActive);
    this.setLamp(6, phys.engineFlooded);
    this.setLamp(8, phys.tractionControlActive || !phys.tractionControl);
    this.setLamp(7, phys.coolantTempC > 112);
    const shown = Math.round(phys.coolantTempC);
    if (shown !== this.lastTemp) {
      this.lastTemp = shown;
      this.elTemp.textContent = `${shown} °C`;
    }
    const shifting = phys.shiftInProgress;
    if (shifting !== this.lastShifting) {
      this.lastShifting = shifting;
      this.elGear.classList.toggle('shifting', shifting);
    }

    const surf = phys.getDominantSurface();
    const profile = SOIL_PROFILES[surf];
    if (profile.labelTr !== this.lastSurfLabel) {
      this.lastSurfLabel = profile.labelTr;
      this.elSurfName.textContent = profile.labelTr;
      if (this.elSurfDot) this.elSurfDot.style.background = profile.badgeColor;
      this.psiForGround = PSI_FOR_GROUND[surf];
      this.showPsiHint();
    }

    const pitchRounded = Math.round(phys.pitchDeg);
    if (pitchRounded !== this.lastPitchRounded) {
      this.lastPitchRounded = pitchRounded;
      this.elPitch.textContent = `${pitchRounded > 0 ? '+' : ''}${pitchRounded}°`;
      this.drawInclinometer(this.pitchCtx, pitchRounded, 'pitch');
    }

    const rollRounded = Math.round(phys.rollDeg);
    if (rollRounded !== this.lastRollRounded) {
      this.lastRollRounded = rollRounded;
      this.elRoll.textContent = `${rollRounded > 0 ? '+' : ''}${rollRounded}°`;
      this.drawInclinometer(this.rollCtx, rollRounded, 'roll');
    }

    if (phys.driveMode !== this.lastDriveMode) {
      this.lastDriveMode = phys.driveMode;
      this.elWmTcase.textContent = phys.driveMode;
    }
    this.elWmFdiff.classList.toggle('locked', phys.frontDiffLock);
    this.elWmRdiff.classList.toggle('locked', phys.rearDiffLock);

    for (let i = 0; i < 4; i++) {
      const w = phys.wheels[i];
      const box = this.elWheelBoxes[i];
      box.classList.toggle('airborne', !w.grounded);
      const fill = box.querySelector('.wm-fill') as HTMLElement;
      const defEl = box.querySelector('.wm-def') as HTMLElement;
      const slipEl = box.querySelector('.wm-slip') as HTMLElement;

      const compPct = w.grounded ? Math.round(w.compressionRatio * 100) : 0;
      fill.style.width = `${compPct}%`;
      const absSlip = Math.abs(w.slipRatio);
      const defCm = (w.deformation.maxDeflectionM * 100).toFixed(1);
      fill.style.background = !w.grounded
        ? '#f59e0b'
        : w.deformation.maxDeflectionM > 0.085
          ? '#38bdf8'
          : absSlip > 0.45
            ? '#ef4444'
            : '#22c55e';

      if (defEl) defEl.textContent = `${defCm}cm`;
      if (slipEl) slipEl.textContent = `${Math.round(absSlip * 100)}%`;
    }

    const flDef = phys.wheels[0].deformation;
    const patchCm = Math.round(flDef.contactPatchLengthM * 100);
    const bulgePct = Math.round(flDef.sidewallBulge * 100);
    const patchStr = `${patchCm} cm • Yanak ${bulgePct}%`;
    if (patchStr !== this.lastPatchText) {
      this.lastPatchText = patchStr;
      this.elPatch.textContent = patchStr;
    }

    if (this.elSoilRut) {
      let maxRut = 0;
      let maxMud = 0;
      for (let i = 0; i < 4; i++) {
        const w = phys.wheels[i];
        const depth = Math.max(w.rutDepth, w.sinkage);
        if (depth > maxRut) maxRut = depth;
        if (w.mudCoat > maxMud) maxMud = w.mudCoat;
      }
      const rutCm = (maxRut * 100).toFixed(1);
      const mudPct = Math.round(maxMud * 100);
      const soilStr = `${rutCm} cm • %${mudPct}`;
      if (soilStr !== this.lastSoilText) {
        this.lastSoilText = soilStr;
        this.elSoilRut.textContent = soilStr;
        this.elSoilRut.style.color = maxRut > 0.22 ? '#f97316' : maxRut > 0.08 ? '#facc15' : '#f1f5f9';
      }
    }

    const torqueStr = `${phys.turboBoostBar.toFixed(1)} bar • ${Math.round(phys.engineTorqueNm)} Nm`;
    if (torqueStr !== this.lastTorqueText) {
      this.lastTorqueText = torqueStr;
      this.elTorque.textContent = torqueStr;
    }
  }

  private drawInclinometer(ctx: CanvasRenderingContext2D, deg: number, kind: 'pitch' | 'roll'): void {
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    ctx.clearRect(0, 0, w, h);

    const cx = w / 2;
    const cy = h / 2 + 4;
    const r = 24;

    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(8, cy);
    ctx.lineTo(w - 8, cy);
    ctx.stroke();

    const danger = Math.abs(deg) > 26;
    const warn = Math.abs(deg) > 18;
    const color = danger ? '#ef4444' : warn ? '#f59e0b' : '#38bdf8';

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((-deg * Math.PI) / 180);
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;

    if (kind === 'pitch') {
      ctx.fillRect(-16, -6, 32, 7);
      ctx.fillRect(-5, -13, 13, 7);
      ctx.beginPath();
      ctx.arc(-10, 3, 4, 0, Math.PI * 2);
      ctx.arc(10, 3, 4, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillRect(-13, -11, 26, 13);
      ctx.fillRect(-10, -17, 20, 6);
      ctx.fillRect(-14, 2, 5, 5);
      ctx.fillRect(9, 2, 5, 5);
    }
    ctx.restore();
  }
}
