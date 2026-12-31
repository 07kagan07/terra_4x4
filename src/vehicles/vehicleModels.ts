import * as THREE from 'three';
import { PAINTS } from '../game/style';
import { VEHICLE_SPECS, VehicleSpec } from './specs';
import { WHEEL_OUT } from './amarokKit';
import { VehiclePhysics } from '../physics/vehiclePhysics';
import { TireDeformationTelemetry } from '../physics/tireContactTypes';
import { createContactShadowTexture } from '../world/terrainMaterial';
import {
  computeFallbackDeformation,
  createDefaultDeformationTelemetry,
  createDeformableTireMesh,
  DeformableTireRig
} from './deformableTire';
import { CockpitRig, getCockpitGeometry } from './cockpitRig';
import { Kit, Sink } from './panelMesher';
import { BodySinks, buildBody } from './truckBody';
import { BEAM, buildChassis, createChassisLayout } from './truckChassis';
import { createTruckMaterials, getTruckAtlas } from './truckMaterials';
import { truckShape } from './truckShape';

export interface VehicleInterpPose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  hubPos: THREE.Vector3[];
  spinAngle: number[];
  steerAngle: number[];
  driveshaftAngle?: number;
}

export interface VehicleVisualOptions {
  disableSpotLights?: boolean;
  isRemote?: boolean;
}

export interface RemoteVehicleVisualPose {
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  hubLocalY: [number, number, number, number];
  steerAngle: number;
  spinAngle: [number, number, number, number];
  mudCoat: [number, number, number, number];
  /** Mud on the body; missing = as much as on the tyres */
  bodyDirt?: number;
  tireDeflection: [number, number, number, number];
  tirePsi: number;
  braking: boolean;
  inReverse: boolean;
  lightsOn: boolean;
  groundY: number;
  driveshaftAngle: number;
  /** bit i = half shaft of wheel i is broken */
  brokenAxles?: number;
  skipTireDeform?: boolean;
}

export interface VehicleVisualRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheelPivots: THREE.Group[];
  wheelSpins: THREE.Group[];
  rearAxleGroup: THREE.Group;
  frontArms: Array<{ arm: THREE.Object3D; side: number }>;
  contactShadow: THREE.Mesh;
  paintMaterial: THREE.MeshPhysicalMaterial;
  brakeLightMat: THREE.MeshStandardMaterial;
  reverseLightMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  lightbarMat: THREE.MeshStandardMaterial;
  spotLights: THREE.SpotLight[];
  /** The driver's view of the interior; null for other players' trucks. */
  cockpit: CockpitRig | null;
  /** Swaps the interior seen through the glass for the detailed one around the driver. */
  setCockpitView: (on: boolean) => void;
  setColor: (hex: string) => void;
  /** A paint of the shop over the chosen colour, 0 = none; and a film on the windows */
  setPaint: (n: number) => void;
  setFilm: (n: number) => void;
  setLights: (on: boolean) => void;
  setXRay: (enabled: boolean) => void;
  /** Mud on the body of the own truck, 0..1; null = as much as on the tyres */
  setBodyDirt: (v: number | null) => void;
  dispose: () => void;
  syncFromPhysics: (
    phys: VehiclePhysics,
    braking: boolean,
    inReverse: boolean,
    groundY: number,
    interpPose?: VehicleInterpPose
  ) => void;
  syncFromRemotePose: (pose: RemoteVehicleVisualPose) => void;
}

type WheelWithDeformation = VehiclePhysics['wheels'][number] & {
  deformation?: TireDeformationTelemetry;
  mudCoat?: number;
};

const sharedContactShadow = createContactShadowTexture();

type TruckGeometry = Record<keyof BodySinks | 'partsOutside' | 'decalOutside', THREE.BufferGeometry>;

/** The first `count` indices of a geometry, sharing its buffers. */
function headOf(g: THREE.BufferGeometry, count: number): THREE.BufferGeometry {
  const h = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) h.setAttribute(name, a);
  h.setIndex(g.index);
  h.setDrawRange(0, count);
  h.boundingSphere = g.boundingSphere;
  h.userData.shared = true;
  return h;
}
const truckGeometry = new Map<string, TruckGeometry>();

/** Geometry is modelled once per vehicle type and shared by every instance, including remote players. */
function getTruckGeometry(spec: VehicleSpec): TruckGeometry {
  const hit = truckGeometry.get(spec.id);
  if (hit) return hit;
  const parts = (): Sink => new Sink({ color: true, prm: true });
  const S: BodySinks = {
    paint: new Sink({ prm: true }),
    parts: parts(),
    shell: new Sink({}),
    glass: new Sink({ color: true }),
    decal: new Sink({ uv: true }),
    head: new Sink({}),
    bar: new Sink({}),
    brake: new Sink({}),
    reverse: new Sink({}),
    mech: new Sink({ color: true, prm: true, bone: true })
  };
  const k = new Kit(Object.values(S));
  // The body is modelled in heights above the ground
  const T = truckShape(spec);
  let outside = { parts: 0, decal: 0 };
  k.at(0, -spec.cgHeight, 0, () => { outside = buildBody(k, S, T, getTruckAtlas(spec.id)); });
  buildChassis(k, S.mech, spec);
  const g = Object.fromEntries(Object.entries(S).map(([n, s]) => [n, s.toGeometry()])) as TruckGeometry;
  g.partsOutside = headOf(g.parts, outside.parts);
  g.decalOutside = headOf(g.decal, outside.decal);
  truckGeometry.set(spec.id, g);
  return g;
}

let prewarmed = false;
/** Models the other trucks while the menu is idle, so that switching vehicle does not stall. */
function prewarmOtherTrucks(): void {
  if (prewarmed) return;
  prewarmed = true;
  const build = (): void => Object.values(VEHICLE_SPECS).forEach((s) => { getTruckGeometry(s); getCockpitGeometry(s); });
  if (typeof requestIdleCallback === 'function') requestIdleCallback(build, { timeout: 3000 });
  else setTimeout(build, 600);
}

const SOLID_WHITE = 'eceeec';

/** Lamp brightness: running (lights off), lights on. */
const HEAD_GLOW = [0.9, 4.2] as const;
const BAR_GLOW = [0.05, 3.4] as const;
const TAIL_GLOW = [0.12, 0.42] as const;
const BRAKE_GLOW = 1.7;

export function createVehicleVisual(
  spec: VehicleSpec,
  initialColor?: string,
  options?: VehicleVisualOptions
): VehicleVisualRig {
  const isRanger = spec.id === 'ranger';
  const isRemoteVehicle = Boolean(options?.isRemote);
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const zFront = spec.wheelbase * (1 - spec.frontWeightBias);
  const zRear = -spec.wheelbase * spec.frontWeightBias;
  const frontZ = zFront + spec.frontOverhang;
  const yHubStatic = -spec.cgHeight + spec.tireRadius;
  const hw = spec.width * 0.5 - 0.03;

  const mats = createTruckMaterials(
    initialColor ?? spec.defaultColor,
    getTruckAtlas(spec.id).texture,
    -spec.cgHeight + (isRanger ? 0.47 : spec.id === 'rubicon' ? 0.53 : 0.415),
    zFront,
    zRear
  );
  // The Amarok comes with dark windows
  const stockFilm = spec.id === 'amarok' ? 0.85 : 0;
  mats.film.value = stockFilm;
  const geo = getTruckGeometry(spec);
  prewarmOtherTrucks();

  const addMesh = (g: THREE.BufferGeometry, m: THREE.Material, cast = false, receive = true): THREE.Mesh => {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    bodyGroup.add(mesh);
    return mesh;
  };
  // Outer panels first, so that the depth test rejects whatever they hide
  addMesh(geo.paint, mats.paint).renderOrder = -10;
  const partsMesh = addMesh(geo.parts, mats.parts);
  partsMesh.renderOrder = -9;
  // The dark inner skin follows the outer panels a few centimetres inside and casts the truck's shadow for them
  addMesh(geo.shell, mats.shell, true, false);
  addMesh(geo.head, mats.head, false, false);
  addMesh(geo.bar, mats.bar, false, false);
  addMesh(geo.brake, mats.brake, false, false);
  addMesh(geo.reverse, mats.reverse, false, false);
  const decalMesh = addMesh(geo.decal, mats.decal);
  const glassMesh = addMesh(geo.glass, mats.glass, false, false);
  glassMesh.renderOrder = 2;

  const cockpit = isRemoteVehicle ? null : new CockpitRig(spec);
  if (cockpit) bodyGroup.add(cockpit.group);

  const { paint: paintMaterial, brake: brakeLightMat, reverse: reverseLightMat, head: headlightMat, bar: lightbarMat } = mats;

  // Headlight SpotLights (skipped for remote vehicles)
  const spotLights: THREE.SpotLight[] = [];
  if (!options?.disableSpotLights) {
    for (const sx of [-1, 1]) {
      const spot = new THREE.SpotLight(0xfff4d6, 0, 95, Math.PI * 0.21, 0.6, 1.15);
      spot.position.set(sx * (hw * 0.72), -spec.cgHeight + (isRanger ? 1.02 : 0.96), frontZ + 0.05);
      const target = new THREE.Object3D();
      target.position.set(sx * 1.4, -spec.cgHeight - 0.45, frontZ + 24);
      bodyGroup.add(target);
      spot.target = target;
      bodyGroup.add(spot);
      spotLights.push(spot);
    }
  }

  // === Chassis: one skinned mesh whose bones are the articulated groups ===
  const chassis = createChassisLayout(spec, bodyGroup);
  const mech = new THREE.SkinnedMesh(geo.mech, mats.mech);
  mech.receiveShadow = true;
  bodyGroup.add(mech);
  const skeleton = new THREE.Skeleton(chassis.bones as unknown as THREE.Bone[], chassis.bones.map(() => new THREE.Matrix4()));
  mech.bind(skeleton, new THREE.Matrix4());
  mech.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), spec.length * 0.6);
  const upVec = new THREE.Vector3(0, 1, 0);
  const rearAxleGroup = chassis.rearAxle;
  const leafX = chassis.leafX;
  const tCasePos = chassis.transferCase;
  const frontArms: Array<{ arm: THREE.Object3D; side: number }> = chassis.front.flatMap((c) => [
    { arm: c.lca, side: c.side },
    { arm: c.uca, side: c.side }
  ]);

  // ============================================================================
  // 7. REAL-TIME GPU-DEFORMING WHEELS & NON-SPINNING BRAKE CALIPERS
  // ============================================================================
  const wheelPivots: THREE.Group[] = [];
  const wheelSpins: THREE.Group[] = [];
  const tireRigs: DeformableTireRig[] = [];
  const fallbackDeforms: TireDeformationTelemetry[] = [];

  for (let i = 0; i < 4; i++) {
    const isLeft = i === 0 || i === 2;
    const pivot = new THREE.Group();
    const tireRig = createDeformableTireMesh(spec, isRanger, isLeft, isRemoteVehicle);
    // Spinning tire + alloy rim + slotted rotor attached to wheelSpins[i]
    pivot.add(tireRig.spinGroup);
    // Non-spinning multi-piston brake caliper attached directly to pivot (steers with wheel, NEVER spins!)
    pivot.add(tireRig.caliperGroup);
    if (spec.id === 'amarok') for (const g of [tireRig.spinGroup, tireRig.caliperGroup]) g.position.x = (isLeft ? 1 : -1) * WHEEL_OUT[i >> 1];
    root.add(pivot);

    wheelPivots.push(pivot);
    wheelSpins.push(tireRig.spinGroup);
    tireRigs.push(tireRig);
    fallbackDeforms.push(createDefaultDeformationTelemetry(spec.tireRadius));
  }
  const zeroDeform = createDefaultDeformationTelemetry(spec.tireRadius);

  // Soft Ground Contact Shadow
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(spec.width * 1.46, spec.length * 1.15).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({
      map: sharedContactShadow,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2
    })
  );
  root.add(contactShadow);

  // === X-RAY / ŞASİ İNCELEME MODU: the body turns to glass, chassis and suspension stay solid ===
  const xrayMats: Array<{ mat: THREE.Material; transparent: boolean; depthWrite: boolean; opacity: number; xray: number }> = [
    { mat: mats.paint, transparent: false, depthWrite: true, opacity: 1, xray: 0.15 },
    { mat: mats.parts, transparent: false, depthWrite: true, opacity: 1, xray: 0.055 },
    { mat: mats.shell, transparent: false, depthWrite: true, opacity: 1, xray: 0.012 },
    { mat: mats.decal, transparent: true, depthWrite: true, opacity: 1, xray: 0.25 },
    { mat: mats.glass, transparent: true, depthWrite: false, opacity: 1, xray: 0.25 }
  ];
  const baseColor = paintMaterial.color.clone();
  let coatNow = 0;
  const coat = (n: number): void => {
    const p = PAINTS[n] ?? PAINTS[0];
    coatNow = n;
    if (n) paintMaterial.color.setHex(p.color); else paintMaterial.color.copy(baseColor);
    // Candy White is a solid paint: with metal in it, it would look silver
    paintMaterial.metalness = !n && spec.id === 'amarok' && baseColor.getHexString() === SOLID_WHITE ? 0.04 : p.metal;
    paintMaterial.roughness = p.rough;
    paintMaterial.clearcoat = p.coat;
  };
  coat(0);
  let xrayActive = false;
  let lightsOn = false;
  const applyLights = (on: boolean): void => {
    lightsOn = on;
    headlightMat.emissiveIntensity = HEAD_GLOW[on ? 1 : 0];
    lightbarMat.emissiveIntensity = BAR_GLOW[on ? 1 : 0];
  };
  applyLights(false);

  // === REUSABLE SCRATCH VECTORS (ZERO PER-FRAME GC ALLOCATIONS!) ===
  const invBodyQuat = new THREE.Quaternion();
  const tmpLocalHub = new THREE.Vector3();
  const tmpFwd = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const tmpC = new THREE.Vector3();
  const rlLocal = new THREE.Vector3();
  const rrLocal = new THREE.Vector3();
  const axleMid = new THREE.Vector3();
  const axleQuat = new THREE.Quaternion();
  const zAxis = new THREE.Vector3(0, 0, 1);
  const remoteLocalHubs: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3()
  ];
  const remoteWorldHubs: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3()
  ];
  const halfTrackF = spec.trackFront * 0.5;
  const halfTrackR = spec.trackRear * 0.5;
  let lastRemoteLights = false;
  let brokenAxles = 0;

  const beamMid = new THREE.Vector3(), beamQuat = new THREE.Quaternion(), tab = [new THREE.Vector3(), new THREE.Vector3()] as const;
  /** Solid front axle: the wheels lean with it; coils, dampers, arms and steering links follow. */
  const poseFrontBeam = (axle: THREE.Group, fl: THREE.Vector3, fr: THREE.Vector3, steerL: number, steerR: number): void => {
    beamMid.addVectors(fl, fr).multiplyScalar(0.5);
    const roll = Math.atan2(fl.y - fr.y, Math.max(0.5, fl.x - fr.x));
    beamQuat.setFromAxisAngle(zAxis, roll);
    axle.position.copy(beamMid);
    axle.quaternion.copy(beamQuat);
    const on = (out: THREE.Vector3, x: number, y: number, z: number): THREE.Vector3 => out.set(x, y, z).applyQuaternion(beamQuat).add(beamMid);
    for (let i = 0; i < 2; i++) {
      const c = chassis.front[i], s = c.side, steer = i === 0 ? steerL : steerR;
      c.knuckle.position.copy(i === 0 ? fl : fr);
      c.knuckle.quaternion.copy(beamQuat);
      c.knuckle.rotateY(steer);
      // Pivot = body, lean, steer
      wheelPivots[i].quaternion.copy(bodyGroup.quaternion).multiply(c.knuckle.quaternion);
      if (brokenAxles & (1 << i)) wheelPivots[i].rotateZ(0.055 * s);
      orientUnitBar(c.lca, c.lcaHinge, on(tmpB, s * BEAM.linkX, -0.07, -0.05), false);
      on(tmpB, s * BEAM.coilX, 0.066, 0);
      orientUnitBar(c.spring, tmpB, tmpA.set(s * BEAM.coilX, yHubStatic + 0.32, zFront), true);
      orientTelescopingDamper(c.damperBody, c.damperRod, c.shockTop, on(tmpB, s * BEAM.damperX, 0.01, -0.11));
      tab[i].set(-s * 0.135, 0.010, -0.145).applyQuaternion(c.knuckle.quaternion).add(c.knuckle.position);
    }
    orientUnitBar(chassis.front[0].uca, tmpA.set(0.16, tCasePos.y, tCasePos.z + 0.12), on(tmpB, BEAM.diffX, 0.012, -0.21), false);
    orientUnitBar(chassis.front[1].uca, tmpA.set(0.42, yHubStatic + 0.20, zFront + 0.09), on(tmpB, -0.44, 0.06, 0.09), false);
    orientUnitBar(chassis.front[0].tieRod, tab[0], tab[1], true);
    orientUnitBar(chassis.front[1].tieRod, chassis.front[1].rackEnd, tmpB.copy(tab[1]).setY(tab[1].y + 0.04), true);
  };

  /** Updates contact shadow, front double-wishbone IFS, solid rear axle, leaf springs, shocks & driveshaft */
  const applySharedChassisAndSuspension = (
    bodyPos: THREE.Vector3,
    bodyQuat: THREE.Quaternion,
    flLocal: THREE.Vector3,
    frLocal: THREE.Vector3,
    steerFL: number,
    steerFR: number,
    dsAngle: number,
    braking: boolean,
    inReverse: boolean,
    groundY: number
  ) => {
    bodyGroup.position.copy(bodyPos);
    bodyGroup.quaternion.copy(bodyQuat);

    // Update soft ground contact shadow
    tmpFwd.set(0, 0, 1).applyQuaternion(bodyQuat);
    contactShadow.position.set(bodyPos.x, groundY + 0.04, bodyPos.z);
    contactShadow.rotation.y = Math.atan2(tmpFwd.x, tmpFwd.z);
    const clearanceAboveGround = Math.max(0, bodyPos.y - spec.cgHeight - groundY);
    (contactShadow.material as THREE.MeshBasicMaterial).opacity = Math.max(
      0.12,
      0.80 - clearanceAboveGround * 0.45
    );

    if (chassis.frontAxle) poseFrontBeam(chassis.frontAxle, flLocal, frLocal, steerFL, steerFR);
    // Animate Front Double-Wishbone IFS (0 = FL / side +1, 1 = FR / side -1)
    else for (let i = 0; i < 2; i++) {
      const fs = chassis.front[i];
      const side = fs.side;
      const lHub = i === 0 ? flLocal : frLocal;
      const steerAngle = i === 0 ? steerFL : steerFR;

      // 1. Steering Knuckle moves with wheel hub & steers around kingpin axis!
      fs.knuckle.position.copy(lHub);
      fs.knuckle.rotation.y = steerAngle;

      // 2. Lower & Upper V-Shaped A-Arms pivot cleanly from chassis bushings to ball joints!
      const lbjX = lHub.x - side * 0.145;
      const lbjY = lHub.y - 0.125;
      const lcaDx = Math.abs(lbjX - fs.lcaHinge.x);
      const lcaDy = lbjY - fs.lcaHinge.y;
      const lcaAngle = Math.atan2(lcaDy, Math.max(0.12, lcaDx));
      fs.lca.rotation.z = lcaAngle * side;

      const ubjX = lHub.x - side * 0.175;
      const ubjY = lHub.y + 0.155;
      const ucaDx = Math.abs(ubjX - fs.ucaHinge.x);
      const ucaDy = ubjY - fs.ucaHinge.y;
      const ucaAngle = Math.atan2(ucaDy, Math.max(0.12, ucaDx));
      fs.uca.rotation.z = ucaAngle * side;

      // 3. Helical Coil-Over Spring + Telescoping Shock Absorber locked to rotated Lower A-Arm clevis!
      const cosLca = Math.cos(lcaAngle);
      const sinLca = Math.sin(lcaAngle);
      const shockBotX = fs.lcaHinge.x + side * (fs.clevis * cosLca - 0.036 * sinLca);
      const shockBotY = fs.lcaHinge.y + fs.clevis * sinLca + 0.036 * cosLca;
      tmpB.set(shockBotX, shockBotY, fs.lcaHinge.z);

      orientTelescopingDamper(fs.damperBody, fs.damperRod, fs.shockTop, tmpB);

      // Helical spring spans between upper spring perch (5.5cm down) & lower spring seat (6.8cm up)
      tmpDir.subVectors(tmpB, fs.shockTop);
      const totalShockLen = tmpDir.length();
      if (totalShockLen > 0.16) {
        tmpDir.divideScalar(totalShockLen);
        tmpA.copy(fs.shockTop).addScaledVector(tmpDir, 0.055);
        tmpC.copy(tmpB).addScaledVector(tmpDir, -0.068);
        orientUnitBar(fs.spring, tmpA, tmpC, true);
      }

      // 4. Dynamic Steering Tie-Rod connecting Steering Rack -> Rotated Knuckle Steering Tab!
      const cosSt = Math.cos(steerAngle);
      const sinSt = Math.sin(steerAngle);
      const localTabX = -side * 0.135;
      const localTabZ = -0.145;
      const tabX = lHub.x + localTabX * cosSt + localTabZ * sinSt;
      const tabZ = lHub.z - localTabX * sinSt + localTabZ * cosSt;
      tmpB.set(tabX, lHub.y - 0.042, tabZ);
      orientUnitBar(fs.tieRod, fs.rackEnd, tmpB, true);

      // 5. Dynamic CV Half-Shaft with Rubber Accordion Boots (Front Diff -> Wheel Hub!)
      if (brokenAxles & (1 << i)) tmpB.set(fs.diffOut.x + side * 0.20, fs.diffOut.y - 0.20, fs.diffOut.z + 0.05); // hangs from the differential
      else tmpB.set(lHub.x - side * 0.11, lHub.y, lHub.z);
      orientUnitBar(fs.cv, fs.diffOut, tmpB, false);
    }

    // === ANIMATE SOLID LIVE REAR AXLE, LEAF SPRINGS, OUTBOARD SHOCKS & ROTATING DRIVESHAFT! ===
    axleMid.addVectors(rlLocal, rrLocal).multiplyScalar(0.5);
    const axleRoll = Math.atan2(rlLocal.y - rrLocal.y, Math.max(0.5, rlLocal.x - rrLocal.x));
    axleQuat.setFromAxisAngle(zAxis, axleRoll);
    wheelPivots[2].rotateZ(axleRoll);
    wheelPivots[3].rotateZ(axleRoll);
    // Without its shaft a rear wheel sits loose on the bearing and leans in at the top
    if (brokenAxles & 4) wheelPivots[2].rotateZ(0.055);
    if (brokenAxles & 8) wheelPivots[3].rotateZ(-0.055);

    rearAxleGroup.position.copy(axleMid);
    rearAxleGroup.quaternion.copy(axleQuat);

    // Flexing Multi-Leaf Spring Packs + Outboard Telescoping Rear Shocks
    for (const rs of chassis.rear) {
      const side = rs.side;
      if (spec.rearCoils) {
        tmpB.set(side * BEAM.rearCoilX, 0.062, 0).applyQuaternion(axleQuat).add(axleMid);
        orientUnitBar(rs.leafFront, tmpB, tmpA.set(side * BEAM.rearCoilX, rs.rearAnchor.y + 0.235, zRear), false);
        tmpB.set(side * 0.43, -0.07, 0.05).applyQuaternion(axleQuat).add(axleMid);
        orientUnitBar(rs.leafRear, rs.frontAnchor, tmpB, false);
        orientTelescopingDamper(rs.damperBody, rs.damperRod, rs.shockTop, tmpA.set(side * 0.61, -0.045, -0.075).applyQuaternion(axleQuat).add(axleMid));
        continue;
      }
      tmpB.set(side * leafX, 0.042, 0).applyQuaternion(axleQuat).add(axleMid);

      const droop = Math.max(-0.18, Math.min(0.22, (yHubStatic - tmpB.y)));
      const shackleBottomZ = rs.rearAnchor.z - 0.02 + droop * 0.14;
      tmpC.set(rs.rearAnchor.x, rs.rearAnchor.y - 0.075, shackleBottomZ);
      rs.shackle.position.addVectors(rs.rearAnchor, tmpC).multiplyScalar(0.5);
      rs.shackle.rotation.x = Math.atan2(-(tmpC.z - rs.rearAnchor.z), -(tmpC.y - rs.rearAnchor.y));

      orientUnitBar(rs.leafFront, rs.frontAnchor, tmpB, false);
      orientUnitBar(rs.leafRear, tmpC, tmpB, false);

      tmpA.set(side * 0.61, -0.045, -0.075).applyQuaternion(axleQuat).add(axleMid);
      orientTelescopingDamper(rs.damperBody, rs.damperRod, rs.shockTop, tmpA);
    }

    // Rotating Rear Driveshaft (Transfer Case -> Moving Rear Differential Pinion!)
    tmpB.set(0, 0.015, 0.20).applyQuaternion(axleQuat).add(axleMid);
    orientUnitBar(chassis.driveshaft, tCasePos, tmpB, false);
    chassis.driveshaftTube.rotation.y = dsAngle;

    // Brake & Reverse Light intensities
    brakeLightMat.emissiveIntensity = braking ? BRAKE_GLOW : TAIL_GLOW[lightsOn ? 1 : 0];
    reverseLightMat.emissiveIntensity = inReverse ? 3.0 : 0.02;
  };

  /** Orients a unit-height (0..1 along +Y) group from A to B and scales length to dist(A,B) */
  const orientUnitBar = (obj: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, centered = false) => {
    tmpDir.subVectors(b, a);
    const len = tmpDir.length();
    if (len < 1e-4) return;
    tmpDir.divideScalar(len);
    if (centered) {
      obj.position.addVectors(a, b).multiplyScalar(0.5);
    } else {
      obj.position.copy(a);
    }
    obj.quaternion.setFromUnitVectors(upVec, tmpDir);
    obj.scale.set(1, len, 1);
  };

  /** Orients a telescoping shock body (from A toward B) and chrome piston rod (from B toward A) with zero stretch! */
  const orientTelescopingDamper = (body: THREE.Object3D, rod: THREE.Object3D, top: THREE.Vector3, bot: THREE.Vector3) => {
    tmpDir.subVectors(bot, top);
    const len = tmpDir.length();
    if (len < 1e-4) return;
    tmpDir.divideScalar(len);
    body.position.copy(top);
    body.quaternion.setFromUnitVectors(upVec, tmpDir);
    rod.position.copy(bot);
    tmpDir.negate();
    rod.quaternion.setFromUnitVectors(upVec, tmpDir);
  };

  let bodyDirt: number | null = null;
  return {
    setBodyDirt(v: number | null) { bodyDirt = v; },
    root,
    bodyGroup,
    wheelPivots,
    wheelSpins,
    rearAxleGroup,
    frontArms,
    contactShadow,
    paintMaterial,
    brakeLightMat,
    reverseLightMat,
    headlightMat,
    lightbarMat,
    spotLights,
    cockpit,
    setCockpitView(on: boolean) {
      if (!cockpit || cockpit.group.visible === on) return;
      cockpit.group.visible = on;
      partsMesh.geometry = on ? geo.partsOutside : geo.parts;
      decalMesh.geometry = on ? geo.decalOutside : geo.decal;
      // Clean glass does not dim the view; its reflections belong to the outside
      glassMesh.visible = !on;
    },
    setColor(hex: string) {
      baseColor.set(hex);
      coat(coatNow);
    },
    setPaint: coat,
    setFilm(n: number) { mats.film.value = [stockFilm, 0.62, 0.93][n] ?? stockFilm; },
    setLights(on: boolean) {
      applyLights(on);
      for (const s of spotLights) s.intensity = on ? 170 : 0;
    },
    setXRay(enabled: boolean) {
      if (xrayActive === enabled) return;
      xrayActive = enabled;
      for (const x of xrayMats) {
        x.mat.transparent = enabled || x.transparent;
        x.mat.opacity = enabled ? x.xray : x.opacity;
        x.mat.depthWrite = enabled ? false : x.depthWrite;
        x.mat.needsUpdate = true;
      }
      mats.gloss.value = enabled ? 0.25 : 1;
      // The dark castings need a lift to read through the body
      mats.mech.emissive.setHex(enabled ? 0x20252b : 0x000000);
    },
    dispose() {
      const disposedGeos = new Set<THREE.BufferGeometry>();
      const disposedMats = new Set<THREE.Material>();
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          if (obj.geometry && !obj.geometry.userData?.shared && !disposedGeos.has(obj.geometry)) {
            disposedGeos.add(obj.geometry);
            obj.geometry.dispose();
          }
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m && !m.userData?.shared && !disposedMats.has(m)) {
              disposedMats.add(m);
              m.dispose();
            }
          }
          if (obj.customDepthMaterial && !disposedMats.has(obj.customDepthMaterial)) {
            disposedMats.add(obj.customDepthMaterial);
            obj.customDepthMaterial.dispose();
          }
        }
      });
      cockpit?.dispose();
      skeleton.dispose();
    },
    syncFromPhysics(
      phys: VehiclePhysics,
      braking: boolean,
      inReverse: boolean,
      groundY: number,
      interpPose?: VehicleInterpPose
    ) {
      const bodyPos = interpPose ? interpPose.position : phys.position;
      const bodyQuat = interpPose ? interpPose.quaternion : phys.quaternion;
      invBodyQuat.copy(bodyQuat).invert();

      let mud = 0;
      let steerFL = 0;
      let steerFR = 0;

      // Update all 4 wheels & GPU vertex-deforming tires
      for (let i = 0; i < 4; i++) {
        const w = phys.wheels[i];
        const pivot = wheelPivots[i];
        const spin = wheelSpins[i];

        const hubPos = interpPose ? interpPose.hubPos[i] : w.worldHubPos;
        const spinAngle = interpPose ? interpPose.spinAngle[i] : w.spinAngle;
        const steerAngle = interpPose ? interpPose.steerAngle[i] : w.steerAngle;

        pivot.position.copy(hubPos);
        pivot.quaternion.copy(bodyQuat);
        if (w.isFront) pivot.rotateY(steerAngle);
        spin.rotation.x = spinAngle;

        const wExt = w as WheelWithDeformation;
        const deform =
          wExt.deformation ??
          computeFallbackDeformation(
            fallbackDeforms[i],
            w.normalForce,
            w.grounded,
            phys.tirePsi,
            phys.spec.tireRadius
          );
        const mudCoat = wExt.mudCoat ?? 0;
        tireRigs[i].updateDeformation(spinAngle, deform, mudCoat);
        mud += mudCoat * 0.25;

        tmpLocalHub.copy(hubPos).sub(bodyPos).applyQuaternion(invBodyQuat);
        if (i === 0) {
          remoteLocalHubs[0].copy(tmpLocalHub);
          steerFL = steerAngle;
        } else if (i === 1) {
          remoteLocalHubs[1].copy(tmpLocalHub);
          steerFR = steerAngle;
        } else if (i === 2) {
          rlLocal.copy(tmpLocalHub);
        } else if (i === 3) {
          rrLocal.copy(tmpLocalHub);
        }
      }

      mats.uniforms.uMud.value = Math.min(1, bodyDirt ?? mud);
      brokenAxles = phys.axles.broken;

      const rlSpin = interpPose ? interpPose.spinAngle[2] : phys.wheels[2].spinAngle;
      const rrSpin = interpPose ? interpPose.spinAngle[3] : phys.wheels[3].spinAngle;
      const physDsAngle = (phys as { driveshaftAngle?: number }).driveshaftAngle;
      const dsAngle =
        interpPose?.driveshaftAngle ??
        physDsAngle ??
        0.5 * (rlSpin + rrSpin) * phys.spec.finalDriveRatio;

      applySharedChassisAndSuspension(
        bodyPos,
        bodyQuat,
        remoteLocalHubs[0],
        remoteLocalHubs[1],
        steerFL,
        steerFR,
        dsAngle,
        braking,
        inReverse,
        groundY
      );
    },
    syncFromRemotePose(pose: RemoteVehicleVisualPose) {
      if (pose.lightsOn !== lastRemoteLights) {
        lastRemoteLights = pose.lightsOn;
        applyLights(pose.lightsOn);
      }

      const staticLoadN = spec.massKg * 9.81 * 0.25;
      brokenAxles = pose.brokenAxles ?? 0;
      const psiClamped = Math.max(8, Math.min(42, pose.tirePsi));
      const kTire = 62000 + psiClamped * 5900;
      mats.uniforms.uMud.value = Math.min(1, pose.bodyDirt ?? (pose.mudCoat[0] + pose.mudCoat[1] + pose.mudCoat[2] + pose.mudCoat[3]) * 0.25);

      for (let i = 0; i < 4; i++) {
        const isFront = i < 2;
        const sideX = i % 2 === 0 ? 1 : -1;
        const lHub = remoteLocalHubs[i];
        lHub.set(
          sideX * (isFront ? halfTrackF : halfTrackR),
          pose.hubLocalY[i],
          isFront ? zFront : zRear
        );
        if (i === 2) rlLocal.copy(lHub);
        if (i === 3) rrLocal.copy(lHub);

        const wHub = remoteWorldHubs[i];
        wHub.copy(lHub).applyQuaternion(pose.quaternion).add(pose.position);

        const pivot = wheelPivots[i];
        const spin = wheelSpins[i];
        pivot.position.copy(wHub);
        pivot.quaternion.copy(pose.quaternion);
        if (isFront) pivot.rotateY(pose.steerAngle);
        spin.rotation.x = pose.spinAngle[i];

        if (pose.skipTireDeform) {
          tireRigs[i].updateDeformation(pose.spinAngle[i], zeroDeform, pose.mudCoat[i]);
        } else {
          const defM = Math.max(0, Math.min(spec.tireRadius * 0.24, pose.tireDeflection[i]));
          const equivForce = defM > 0.002 ? Math.max(staticLoadN * 0.35, defM * kTire) : 0;
          const deform = computeFallbackDeformation(
            fallbackDeforms[i],
            equivForce,
            defM > 0.002,
            psiClamped,
            spec.tireRadius
          );
          tireRigs[i].updateDeformation(pose.spinAngle[i], deform, pose.mudCoat[i]);
        }
      }

      applySharedChassisAndSuspension(
        pose.position,
        pose.quaternion,
        remoteLocalHubs[0],
        remoteLocalHubs[1],
        pose.steerAngle,
        pose.steerAngle,
        pose.driveshaftAngle,
        pose.braking,
        pose.inReverse,
        pose.groundY
      );
    }
  };
}
