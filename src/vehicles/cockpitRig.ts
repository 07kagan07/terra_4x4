import * as THREE from 'three';
import type { ControlInput, VehiclePhysics } from '../physics/vehiclePhysics';
import { CockpitInstruments, InstrumentReadings, LAMP } from './cockpitInstruments';
import { Kit, Sink } from './panelMesher';
import { VehicleSpec } from './specs';
import { buildCockpit, CockpitLayout, cockpitLayout } from './truckCockpit';
import { createCabinMaterial } from './truckMaterials';
import { squeezer } from './jimnyShape';
import { TruckShape, truckShape } from './truckShape';

interface CockpitGeometry {
  layout: CockpitLayout;
  cabin: THREE.BufferGeometry;
  wheel: THREE.BufferGeometry;
}
const cache = new Map<string, CockpitGeometry>();

export function getCockpitGeometry(spec: VehicleSpec, shape?: TruckShape): CockpitGeometry {
  const hit = cache.get(spec.id);
  if (hit) return hit;
  const T = shape ?? truckShape(spec);
  const cabin = new Sink({ color: true, prm: true });
  const wheel = new Sink({ color: true, prm: true });
  const k = new Kit([cabin, wheel]);
  k.at(0, -spec.cgHeight, 0, () => buildCockpit(k, cabin, wheel, T, spec.cgHeight));
  const squeeze = squeezer(spec.id);
  if (squeeze) for (let i = 0; i < cabin.pos.length; i += 3) cabin.pos[i] = squeeze(cabin.pos[i]);
  const g = { layout: cockpitLayout(T), cabin: cabin.toGeometry(), wheel: wheel.toGeometry() };
  cache.set(spec.id, g);
  return g;
}

export class CockpitRig {
  readonly group = new THREE.Group();
  /** Driver's eye in body space. */
  readonly eye = new THREE.Vector3();
  private readonly wheel: THREE.Mesh;
  private readonly mat = createCabinMaterial();
  private readonly instruments: CockpitInstruments;
  private readonly readings: InstrumentReadings = {
    rpm: 0, speedKmh: 0, gearText: 'D1', driveMode: '', manual: false, sport: false, shifting: false, pitchDeg: 0, rollDeg: 0,
    tirePsi: 0, boostBar: 0, waterDepthM: 0, coolantTempC: null
  };
  private lastGear = 0;
  private lastLever = '';

  constructor(private readonly spec: VehicleSpec) {
    const { layout: L, cabin, wheel } = getCockpitGeometry(spec);
    this.eye.set(L.eye[0], L.eye[1] - spec.cgHeight, L.eye[2]);
    const add = (m: THREE.Mesh, parent: THREE.Object3D): THREE.Mesh => {
      // Always around the camera, and drawn before anything else so that it hides the world behind it
      m.frustumCulled = false;
      m.renderOrder = -20;
      parent.add(m);
      return m;
    };
    add(new THREE.Mesh(cabin, this.mat), this.group).receiveShadow = true;
    const column = new THREE.Group();
    column.position.set(L.wheel[0], L.wheel[1] - spec.cgHeight, L.wheel[2]);
    column.rotation.x = L.wheelTilt;
    this.group.add(column);
    this.wheel = add(new THREE.Mesh(wheel, this.mat), column);
    this.wheel.receiveShadow = true;
    this.instruments = new CockpitInstruments(spec, L, spec.cgHeight);
    add(this.instruments.mesh, this.group);
    this.group.visible = false;
  }

  /** `steer` is the mean angle of the front wheels, positive to the left. */
  update(phys: VehiclePhysics, ctrl: ControlInput, steer: number, lightsOn: boolean, dt: number): void {
    this.wheel.rotation.z = -steer * this.spec.steerRatio;
    const r = this.readings;
    r.rpm = phys.rpm;
    r.speedKmh = Math.abs(phys.forwardSpeedMs) * 3.6;
    if (phys.gear !== this.lastGear || phys.lever !== this.lastLever || r.driveMode === '') {
      this.lastGear = phys.gear;
      this.lastLever = phys.lever;
      r.gearText = phys.gear === -1 ? 'R' : `${phys.lever}${phys.gear}`;
    }
    r.driveMode = phys.driveMode;
    r.manual = phys.manualTrans;
    r.sport = phys.inSport;
    r.shifting = phys.shiftInProgress;
    r.pitchDeg = phys.pitchDeg;
    r.rollDeg = phys.rollDeg;
    r.tirePsi = phys.tirePsi;
    r.boostBar = phys.turboBoostBar;
    r.waterDepthM = phys.waterDepthM;
    r.coolantTempC = phys.coolantTempC;
    const L = this.instruments.lamps;
    L[LAMP.rearLock] = phys.rearDiffLock ? 1 : 0;
    L[LAMP.frontLock] = phys.frontDiffLock ? 1 : 0;
    L[LAMP.hdc] = phys.hdcEnabled ? 1 : 0;
    L[LAMP.fourByFour] = phys.driveMode === '2H' ? 0 : 1;
    L[LAMP.lights] = lightsOn ? 1 : 0;
    L[LAMP.handbrake] = ctrl.handbrake ? 1 : 0;
    L[LAMP.engine] = phys.engineFlooded ? 1 : 0;
    L[LAMP.abs] = phys.absActive ? 1 : 0;
    L[LAMP.temp] = phys.coolantTempC > 112 ? 1 : 0;
    L[LAMP.winch] = phys.winch.active ? 1 : 0;
    this.instruments.update(r, lightsOn, dt);
  }

  dispose(): void {
    this.mat.dispose();
    this.instruments.dispose();
  }
}
