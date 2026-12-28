import * as THREE from 'three';
import { asVehicleId, VEHICLE_SPECS, type VehicleId } from '../vehicles/specs';
import { createVehicleVisual, type RemoteVehicleVisualPose, type VehicleVisualRig } from '../vehicles/vehicleModels';
import type { MapId } from '../world/worldTypes';

/** Seconds between two stored positions; one is 16 bytes. */
const EVERY = 0.4, SIZE = 16, MAX = 12000;
interface Saved { v: VehicleId; t: number; d: string }
const key = (m: MapId): string => `terra_ghost_v1_${m}`;

/** Records the timed lap and shows the best one so far as a glass truck. */
export class Ghost {
  on = true;
  private rec = new DataView(new ArrayBuffer(MAX * SIZE));
  private n = 0;
  private best: { v: VehicleId; t: number; data: DataView; n: number } | null = null;
  private rig: VehicleVisualRig | null = null;
  private map: MapId | null = null;
  private readonly qa = new THREE.Quaternion();
  private readonly qb = new THREE.Quaternion();
  private readonly pose: RemoteVehicleVisualPose = {
    position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), hubLocalY: [-0.39, -0.39, -0.39, -0.39], steerAngle: 0, spinAngle: [0, 0, 0, 0], mudCoat: [0, 0, 0, 0],
    tireDeflection: [0.02, 0.02, 0.02, 0.02], tirePsi: 22, braking: false, inReverse: false, lightsOn: false, groundY: 0, driveshaftAngle: 0, skipTireDeform: true
  };
  constructor(private readonly scene: THREE.Scene) {
    try { this.on = localStorage.getItem('terra_ghost_on') !== '0'; } catch { /* stays on */ }
  }

  get bestTime(): number | null { return this.best?.t ?? null; }

  toggle(): void {
    this.on = !this.on;
    try { localStorage.setItem('terra_ghost_on', this.on ? '1' : '0'); } catch { /* only for now */ }
    if (!this.on) this.hide();
  }

  load(map: MapId | null): void {
    this.hide();
    this.map = map;
    this.best = null;
    if (!map) return;
    try {
      const s = JSON.parse(localStorage.getItem(key(map)) ?? 'null') as Saved | null;
      if (!s || !(s.t > 0)) return;
      const raw = atob(s.d), b = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) b[i] = raw.charCodeAt(i);
      this.best = { v: asVehicleId(s.v), t: s.t, data: new DataView(b.buffer), n: Math.floor(b.length / SIZE) };
    } catch { /* damaged: no ghost */ }
  }

  private hide(): void {
    if (!this.rig) return;
    this.scene.remove(this.rig.root);
    this.rig.dispose();
    this.rig = null;
  }

  /** `time` of the running lap, null while none is running */
  update(time: number | null, p: THREE.Vector3, q: THREE.Quaternion, ground: (x: number, z: number) => number): void {
    if (time === null) { this.n = 0; if (this.rig) this.hide(); return; }
    while (this.n < MAX && this.n * EVERY <= time) {
      const o = this.n++ * SIZE, r = this.rec;
      r.setFloat32(o, p.x); r.setFloat32(o + 4, p.y); r.setFloat32(o + 8, p.z);
      r.setInt8(o + 12, Math.round(q.x * 127)); r.setInt8(o + 13, Math.round(q.y * 127)); r.setInt8(o + 14, Math.round(q.z * 127)); r.setInt8(o + 15, Math.round(q.w * 127));
    }
    const b = this.best;
    if (!this.on || !b) return;
    const f = time / EVERY, i = Math.min(b.n - 2, Math.floor(f)), k = Math.min(1, f - i);
    if (i < 0) return;
    if (!this.rig) {
      this.rig = createVehicleVisual(VEHICLE_SPECS[b.v], '#8fd6ff', { disableSpotLights: true, isRemote: true });
      this.rig.setXRay(true);
      this.rig.root.traverse((m) => { m.castShadow = false; });
      this.scene.add(this.rig.root);
    }
    const at = (j: number, w: number): number => b.data.getFloat32(j * SIZE + w * 4), quat = (j: number, t: THREE.Quaternion) => t.set(b.data.getInt8(j * SIZE + 12), b.data.getInt8(j * SIZE + 13), b.data.getInt8(j * SIZE + 14), b.data.getInt8(j * SIZE + 15)).normalize();
    const s = this.pose, mix = (w: number): number => at(i, w) + (at(i + 1, w) - at(i, w)) * k;
    s.position.set(mix(0), mix(1), mix(2));
    s.quaternion.slerpQuaternions(quat(i, this.qa), quat(i + 1, this.qb), k);
    const spec = VEHICLE_SPECS[b.v], hub = -spec.cgHeight + spec.tireRadius, dist = Math.hypot(at(i + 1, 0) - at(i, 0), at(i + 1, 2) - at(i, 2));
    for (let w = 0; w < 4; w++) { s.hubLocalY[w] = hub; s.spinAngle[w] = (s.spinAngle[w] + (dist / EVERY / spec.tireRadius) * 0.016) % 6.2832; }
    // On top of the player it would only be in the way
    this.rig.root.visible = s.position.distanceToSquared(p) > 20;
    if (this.rig.root.visible && s.position.distanceToSquared(p) < 250000) {
      s.groundY = ground(s.position.x, s.position.z);
      this.rig.syncFromRemotePose(s);
    } else this.rig.root.visible = false;
  }

  /** The lap is over: keeps it if nothing faster is stored. */
  finish(time: number, v: VehicleId): void {
    if (!this.map || this.n < 20 || this.n >= MAX || (this.best && this.best.t <= time)) return;
    const b = new Uint8Array(this.rec.buffer.slice(0, this.n * SIZE));
    let s = '';
    for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
    try { localStorage.setItem(key(this.map), JSON.stringify({ v, t: time, d: btoa(s) } satisfies Saved)); } catch { /* storage full: the lap still counts */ }
    this.load(this.map);
  }
}
