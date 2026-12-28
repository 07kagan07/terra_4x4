import * as THREE from 'three';
import { Kit, lerp, Look, Sink, smooth, V2, V3 } from './panelMesher';
import { VehicleSpec } from './specs';

/** Ladder frame, drivetrain and suspension. Moving assemblies are bones of one skinned mesh: a single draw call. */

const FRAME: Look = { color: 0x191b1e, rough: 0.62, metal: 0.35, dirt: 0.9 };
const CAST: Look = { color: 0x4a4f55, rough: 0.55, metal: 0.75, dirt: 0.8 };
const FORGED: Look = { color: 0x2c3036, rough: 0.48, metal: 0.7, dirt: 0.8 };
const STEEL: Look = { color: 0x787f87, rough: 0.38, metal: 0.95, dirt: 0.6 };
const PIPE: Look = { color: 0x6d665e, rough: 0.5, metal: 0.85, dirt: 0.8 };
const POLISHED: Look = { color: 0xe4e8ec, rough: 0.10, metal: 1, dirt: 0.2 };
const BOOT: Look = { color: 0x0c0d0f, rough: 0.88, metal: 0, dirt: 0.6 };
const TANK: Look = { color: 0x141518, rough: 0.8, metal: 0, dirt: 1 };

export interface FrontCorner {
  side: 1 | -1;
  lca: THREE.Group;
  uca: THREE.Group;
  knuckle: THREE.Group;
  spring: THREE.Group;
  damperBody: THREE.Group;
  damperRod: THREE.Group;
  tieRod: THREE.Group;
  cv: THREE.Group;
  lcaHinge: THREE.Vector3;
  ucaHinge: THREE.Vector3;
  clevis: number;
  shockTop: THREE.Vector3;
  rackEnd: THREE.Vector3;
  diffOut: THREE.Vector3;
}

export interface RearCorner {
  side: 1 | -1;
  leafFront: THREE.Group;
  leafRear: THREE.Group;
  shackle: THREE.Group;
  damperBody: THREE.Group;
  damperRod: THREE.Group;
  frontAnchor: THREE.Vector3;
  rearAnchor: THREE.Vector3;
  shockTop: THREE.Vector3;
}

export interface ChassisLayout {
  bones: THREE.Group[];
  front: FrontCorner[];
  rear: RearCorner[];
  rearAxle: THREE.Group;
  driveshaft: THREE.Group;
  driveshaftTube: THREE.Group;
  transferCase: THREE.Vector3;
  leafX: number;
  /** Beam front axle; its corners then carry links, coils and dampers instead of wishbones. */
  frontAxle?: THREE.Group;
}

interface Dims {
  R: boolean;
  zF: number;
  zR: number;
  hubY: number;
  bellyY: number;
  frameY: number;
  nose: number;
  tail: number;
}

function dims(spec: VehicleSpec): Dims {
  const zF = spec.wheelbase * (1 - spec.frontWeightBias);
  const zR = -spec.wheelbase * spec.frontWeightBias;
  const bellyY = -spec.cgHeight + spec.groundClearance;
  return {
    R: spec.id === 'ranger', zF, zR, hubY: -spec.cgHeight + spec.tireRadius, bellyY, frameY: bellyY + 0.13,
    nose: zF + spec.frontOverhang, tail: zR - spec.rearOverhang
  };
}

const LEAF_X = 0.55;
/** Where links, coils and dampers sit on the beam axles, measured from the axle centre */
export const BEAM = { linkX: 0.40, coilX: 0.51, damperX: 0.55, rearCoilX: 0.345, diffX: 0.20 } as const;
const squash = (s: VehicleSpec): number => (s.wheelbase < 2.6 ? 0.7 : 1);

/** Creates the articulated groups under `parent`. Bone order matches the indices used by buildChassis. */
export function createChassisLayout(spec: VehicleSpec, parent: THREE.Object3D): ChassisLayout {
  const d = dims(spec);
  const bones: THREE.Group[] = [];
  const add = (to: THREE.Object3D = parent): THREE.Group => {
    const g = new THREE.Group();
    to.add(g);
    bones.push(g);
    return g;
  };
  add();
  const ht = spec.trackFront * 0.5;
  const front = ([1, -1] as const).map((side): FrontCorner => {
    const lcaHinge = new THREE.Vector3(side * 0.34, d.hubY - 0.115, d.zF);
    const ucaHinge = new THREE.Vector3(side * 0.40, d.hubY + 0.165, d.zF - 0.01);
    const c: FrontCorner = {
      side, lca: add(), uca: add(), knuckle: add(), spring: add(), damperBody: add(), damperRod: add(), tieRod: add(), cv: add(),
      lcaHinge, ucaHinge,
      clevis: Math.max(0.24, ht - 0.145 - 0.34) * 0.68,
      shockTop: new THREE.Vector3(side * 0.45, d.hubY + 0.34, d.zF),
      rackEnd: new THREE.Vector3(side * 0.36, d.hubY - 0.04, d.zF - 0.145),
      diffOut: new THREE.Vector3(side * 0.20, d.hubY - 0.02, d.zF)
    };
    c.lca.position.copy(lcaHinge);
    c.uca.position.copy(ucaHinge);
    return c;
  });
  const rearAxle = add();
  const rear = ([1, -1] as const).map((side): RearCorner => ({
    side, leafFront: add(), leafRear: add(), shackle: add(), damperBody: add(), damperRod: add(),
    frontAnchor: new THREE.Vector3(side * LEAF_X, d.frameY - 0.07, d.zR + 0.62 * squash(spec)),
    rearAnchor: new THREE.Vector3(side * LEAF_X, d.frameY - 0.03, d.zR - 0.60 * squash(spec)),
    shockTop: new THREE.Vector3(side * 0.48, d.bellyY + 0.44, d.zR - 0.14)
  }));
  const driveshaft = new THREE.Group();
  parent.add(driveshaft);
  const driveshaftTube = add(driveshaft);
  const frontAxle = spec.frontSpringBase ? add() : undefined;
  if (frontAxle) for (const c of front) {
    const s = c.side;
    c.lcaHinge.set(s * 0.40, d.frameY - 0.06, d.zF - 0.72);
    c.shockTop.set(s * 0.50, d.hubY + 0.46, d.zF - 0.12);
    c.rackEnd.set(0.40, d.hubY + 0.13, d.zF + 0.02);
  }
  if (spec.rearCoils) for (const c of rear) c.frontAnchor.set(c.side * 0.43, d.frameY - 0.05, d.zR + 0.66);
  return { bones, front, rear, rearAxle, driveshaft, driveshaftTube, transferCase: new THREE.Vector3(0, d.frameY + 0.01, -0.22 * squash(spec)), leafX: LEAF_X, frontAxle };
}

function link(k: Kit, a: V3, b: V3, r: number, seg = 8): void {
  k.tube([a, b], r, seg);
}

function damper(k: Kit, body: number, rod: number, len: number, r: number, color: number): void {
  k.onBone(body, () => {
    k.use({ color, rough: 0.28, metal: 0.65, dirt: 0.4 }).cyl(r, len, 0, len / 2, 0, 'y', 14);
    k.use(FORGED).cyl(0.018, 0.038, 0, 0, 0, 'x', 10);
    k.cyl(r * 1.13, 0.022, 0, len, 0, 'y', 14);
    k.use({ color: 0xd9dde1, rough: 0.5, metal: 0, dirt: 0.4 }).cyl(r * 1.015, 0.07, 0, len * 0.55, 0, 'y', 14);
  });
  k.onBone(rod, () => {
    k.use(POLISHED).cyl(r * 0.42, len, 0, len / 2, 0, 'y', 10);
    k.use(FORGED).cyl(0.018, 0.038, 0, 0, 0, 'x', 10);
    k.use(BOOT).cyl(r * 0.74, 0.04, 0, 0.055, 0, 'y', 10);
  });
}

/** Unit coil along Y, `y0` at its lower end. */
function coil(k: Kit, r: number, wire: number, turns: number, y0: number): void {
  const n = turns * 12;
  k.tube(Array.from({ length: n + 1 }, (_, j): V3 => { const t = j / n, a = t * turns * Math.PI * 2; return [Math.cos(a) * r, y0 + t, Math.sin(a) * r]; }), wire, 5);
}

/** One side of the beam front axle: control arm, coil, damper, steering links. Bones b..b+7. */
function beamCorner(k: Kit, b: number, side: 1 | -1): void {
  const bar = (r: number, sy = 1): void => {
    k.use(FORGED).tube([[0, 0, 0], [0, 1, 0]], r, 10, { sy });
    k.use(BOOT);
    for (const y of [0, 1]) k.cyl(r * 1.5, r * 2.8, 0, y, 0, 'x', 12);
  };
  k.onBone(b, () => bar(0.026));
  k.onBone(b + 1, () => {
    if (side < 0) return bar(0.019);
    // Front propshaft beside the gearbox
    k.use(STEEL).tube([[0, 0.05, 0], [0, 0.95, 0]], 0.026, 12);
    k.use(FORGED);
    for (const y of [0.03, 0.97]) k.box(0.066, 0.09, 0.066, 0, y, 0, 0.010);
  });
  k.onBone(b + 2, () => {
    k.use(CAST);
    k.tube([[-side * 0.158, -0.125, 0], [-side * 0.130, -0.05, 0.004], [-side * 0.130, 0.05, 0.004], [-side * 0.158, 0.125, 0]], 0.032, 10, { smooth: 10, sy: 1.3 });
    k.cyl(0.066, 0.10, -side * 0.095, 0, 0, 'x', 16);
    k.tube([[-side * 0.135, -0.030, -0.02], [-side * 0.140, 0.000, -0.09], [-side * 0.135, 0.010, -0.145]], 0.018, 8, { smooth: 5 });
  });
  k.onBone(b + 3, () => { k.use({ color: 0x15171a, rough: 0.4, metal: 0.2, dirt: 0.5 }); coil(k, 0.062, 0.0085, 7, -0.5); });
  damper(k, b + 4, b + 5, 0.32, 0.030, 0xb01c1c);
  k.onBone(b + 6, () => { k.use(STEEL).tube([[0, -0.5, 0], [0, 0.5, 0]], side > 0 ? 0.017 : 0.015, 8); });
}

function beamAxle(k: Kit, spec: VehicleSpec): void {
  const h = spec.trackFront * 0.5 - 0.16, X = BEAM.diffX;
  k.onBone(29, () => {
    k.use(FRAME).cyl(0.040, h * 2, 0, 0, 0, 'x', 16);
    k.use(CAST);
    k.at(X, 0, 0, () => k.pillow(0.25, 0.27, 0.26, 0.12, 3));
    k.at(X, 0, 0.122, () => k.lathe([[0, 0.034], [0.070, 0.030], [0.100, 0.012], [0.112, 0], [0.120, 0], [0.120, -0.014]], 20));
    k.at(X, 0.012, -0.135, () => k.lathe([[0, 0.075], [0.042, 0.075], [0.046, 0.05], [0.070, -0.05]], 16), 0, Math.PI, 0);
    k.use(STEEL);
    for (let i = 0; i < 10; i++) k.cyl(0.007, 0.010, X + Math.cos(i * 0.6283) * 0.113, Math.sin(i * 0.6283) * 0.113, 0.127, 'z', 6);
    k.sym(() => {
      k.use(CAST);
      // Yoke that holds the ball joints of the knuckle
      k.tube([[h - 0.055, -0.115, 0], [h - 0.085, -0.05, 0], [h - 0.085, 0.05, 0], [h - 0.055, 0.115, 0]], 0.028, 8, { smooth: 8, sy: 1.4 });
      k.use(FORGED);
      k.cyl(0.074, 0.016, BEAM.coilX, 0.058, 0, 'y', 16);
      k.box(0.09, 0.05, 0.09, BEAM.coilX, 0.034, 0, 0.008);
      k.box(0.05, 0.09, 0.07, BEAM.linkX, -0.040, -0.050, 0.006);
      k.box(0.045, 0.075, 0.08, BEAM.damperX, 0.005, -0.075, 0.006);
    });
  });
}

export function buildChassis(k: Kit, sink: Sink, spec: VehicleSpec): void {
  const d = dims(spec);
  const { R, hubY, bellyY, frameY } = d;
  // The parts between the axles sit at fixed places of a pickup's frame; a short car has them drawn together.
  const Q = squash(spec), zF = d.zF / Q, zR = d.zR / Q, nose = d.nose / Q, tail = d.tail / Q;
  const beam = !!spec.frontSpringBase, coils = !!spec.rearCoils;
  k.to(sink, FRAME);
  k.plainRounds = true;

  k.onBone(0, () => k.push(new THREE.Matrix4().makeScale(1, 1, Q), () => {
    const upY = bellyY + (R ? 0.43 : 0.40);
    k.sym(() => {
      // Boxed rails: drop under the cab, rise over the rear axle and stop short of the bumpers
      const zs = [nose - 0.13, zF + 0.35, zF - 0.45, zF - 0.75, zR + 0.85, zR + 0.45, zR - 0.35, zR - 0.65, tail + 0.12];
      const ys = [frameY + 0.05, frameY + 0.05, frameY + 0.03, frameY, frameY, frameY + 0.10, frameY + 0.12, frameY + 0.08, frameY + 0.08];
      // Rails kick up over a beam axle in front and make room for coils behind
      if (beam) for (const i of [0, 1, 2]) ys[i] += 0.20;
      if (coils) for (const i of [5, 6, 7, 8]) ys[i] += 0.07;
      void upY;
      const xs = [0.40, 0.39, 0.39, 0.41, 0.45, 0.45, 0.45, 0.46, 0.46];
      const sec: V2[] = [[-0.040, -0.066], [0.040, -0.066], [0.040, 0.066], [-0.040, 0.066]];
      for (let i = 0; i < 4; i++) {
        const a = sec[i];
        const b = sec[(i + 1) % 4];
        k.patch(1, zs.length - 1, (u, v, o) => {
          const t = v * (zs.length - 1);
          const j = Math.min(zs.length - 2, Math.floor(t));
          const w = t - j;
          o[0] = lerp(xs[j], xs[j + 1], w) + lerp(a[0], b[0], u);
          o[1] = lerp(ys[j], ys[j + 1], w) + lerp(a[1], b[1], u);
          o[2] = lerp(zs[j], zs[j + 1], w);
        }, [i === 1 ? 1 : i === 3 ? -1 : 0, i === 0 ? -1 : i === 2 ? 1 : 0, 0]);
      }
      // Coil tower, spring hangers, body mounts
      if (beam) {
        // The rail passes over the axle; spring and damper towers stand on it
        k.box(0.20, 0.04, 0.16, 0.50, hubY + 0.340, zF, 0.015);
        k.box(0.10, 0.05, 0.08, 0.49, hubY + 0.46, zF - 0.12, 0.012);
        k.box(0.05, 0.26, 0.09, 0.44, hubY + 0.36, zF - 0.12, 0.012);
        k.box(0.07, 0.14, 0.09, 0.40, frameY - 0.05, zF - 0.72, 0.012);
      } else {
        k.box(0.10, 0.36, 0.15, 0.43, hubY + 0.20, zF, 0.02);
        k.cyl(0.075, 0.03, 0.45, hubY + 0.335, zF, 'y', 16);
      }
      if (coils) {
        k.box(0.18, 0.04, 0.16, 0.36, frameY + 0.225, zR, 0.012);
        k.box(0.07, 0.14, 0.09, 0.43, frameY - 0.04, zR + 0.66, 0.012);
      } else {
        k.box(0.075, 0.13, 0.08, LEAF_X - 0.03, frameY - 0.03, zR + 0.62, 0.012);
        k.box(0.075, 0.10, 0.08, LEAF_X - 0.03, frameY + 0.03, zR - 0.60, 0.012);
      }
      for (const z of [0.55, -0.35, -1.0]) k.box(0.20, 0.03, 0.10, 0.52, frameY + 0.05, z, 0.008);
      k.use(BOOT);
      for (const z of [0.55, -0.35, -1.0]) k.cyl(0.035, 0.05, 0.58, frameY + 0.085, z, 'y', 10);
      k.use(FRAME);
    });
    for (const z of [zF + 0.30, zF - 0.26, 0.12, zR + 0.70, zR - 0.62]) k.cyl(0.036, 0.84, 0, frameY + (z < zR ? (coils ? 0.15 : 0.08) : beam && z > 0.5 ? 0.22 : 0.01), z, 'x', 10);
    k.box(0.92, 0.09, 0.07, 0, frameY + 0.07, tail + 0.13, 0.012);

    // Tow hitch
    k.use(FRAME).box(0.07, 0.07, 0.14, 0, bellyY + 0.215, tail + 0.05, 0.008);
    k.use(POLISHED).cyl(0.0245, 0.05, 0, bellyY + 0.275, tail - 0.025, 'y', 14);
    k.at(0, bellyY + 0.31, tail - 0.025, () => k.lathe([[0, 0.025], [0.0125, 0.0217], [0.0217, 0.0125], [0.025, 0], [0.0217, -0.0125], [0.0125, -0.0217]], 14), -Math.PI / 2);

    // Engine sump, gearbox, transfer case
    k.use(CAST);
    k.at(0, frameY + (beam ? 0.27 : 0.05), zF - (beam ? 0.28 : 0.16), () => k.pillow(0.42, 0.26, 0.62, 0.05, 2, (q) => { q[0] *= 1 - 0.30 * smooth(0.02, -0.13, q[1]); }));
    k.at(0, frameY + 0.04, 0.36, () => k.pillow(0.33, 0.25, 0.86, 0.07, 2, (q) => { const t = smooth(0.43, -0.43, q[2]); q[0] *= 1 - 0.35 * t; q[1] *= 1 - 0.20 * t; }));
    k.at(0.04, frameY + 0.015, -0.20, () => k.pillow(0.40, 0.24, 0.27, 0.06, 2));
    for (let i = 0; i < 5; i++) k.box(0.27 - i * 0.012, 0.012, 0.014, 0, frameY - 0.085 + i * 0.004, 0.62 - i * 0.12, 0.003);

    // Fuel tank with straps (left), silencer and pipework (right)
    k.use(TANK);
    k.at(0.20, frameY + 0.03, -0.93, () => k.pillow(0.36, 0.23, 1.00, 0.05, 2));
    k.use(STEEL);
    for (const z of [-0.66, -1.20]) k.box(0.372, 0.242, 0.035, 0.20, frameY + 0.03, z, 0.02);
    k.use(PIPE);
    k.tube([[-0.17, frameY + 0.0, zF - 0.45], [-0.22, frameY - 0.03, 0.55], [-0.24, frameY - 0.03, -0.55]], 0.030, 10, { smooth: 8 });
    k.at(-0.24, frameY - 0.005, -0.88, () => k.pillow(0.23, 0.155, 0.62, 0.065, 2));
    k.tube([[-0.24, frameY, -1.15], [-0.30, frameY + 0.05, zR + 0.34], [-0.36, frameY + 0.235, zR + 0.05], [-0.62, frameY + 0.20, zR - 0.36], [-0.68, frameY + 0.05, zR - 0.62], [-0.66, frameY + 0.02, tail + 0.24]], 0.029, 10, { smooth: 16 });
    k.use(POLISHED);
    const tip = (x: number): void => k.at(x, frameY + 0.012, tail + 0.17, () => k.lathe([[0.034, -0.10], [0.036, 0.13], [0.039, 0.135], [0.042, 0.13], [0.042, -0.10]].reverse() as V2[], 16), 0, Math.PI, 0);
    if (spec.id !== 'l200') tip(-0.66); // the L200 hides a plain pipe behind the bumper
    if (spec.id === 'amarok') {
      k.use(PIPE).tube([[-0.40, frameY + 0.03, tail + 0.42], [0.2, frameY + 0.05, tail + 0.40], [0.62, frameY + 0.02, tail + 0.34], [0.66, frameY + 0.012, tail + 0.24]], 0.027, 10, { smooth: 18 });
      k.use(POLISHED);
      tip(0.66);
    }

    // Front differential, propshaft and steering rack
    if (beam) return;
    k.use(CAST);
    k.at(0.05, hubY - 0.02, zF, () => k.pillow(0.30, 0.22, 0.27, 0.09, 2));
    k.cyl(0.045, 0.40, 0, hubY - 0.02, zF, 'x', 14);
    k.use(STEEL);
    link(k, [0.06, frameY + 0.01, -0.12], [0.05, hubY - 0.02, zF - 0.14], 0.026, 10);
    k.use(FORGED).cyl(0.030, 0.66, 0, hubY - 0.04, zF - 0.145, 'x', 14);
    k.use(BOOT);
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) k.cyl(0.027 - i * 0.0018, 0.018, s * (0.32 + i * 0.019), hubY - 0.04, zF - 0.145, 'x', 10);
  }));

  // --- Front corners: bones 1..8 left, 9..16 right ---
  const ht = spec.trackFront * 0.5;
  ([1, -1] as const).forEach((side, i) => {
    const b = 1 + i * 8;
    if (beam) return beamCorner(k, b, side);
    const arm = (bone: number, span: number, spread: number, r: number, lower: boolean): void =>
      k.onBone(bone, () => {
        const ax = side * span;
        k.use(FORGED);
        for (const s of [-1, 1]) {
          k.tube([[0, 0, s * spread], [ax * 0.45, 0.004, s * spread * 0.72], [ax * 0.86, 0, s * 0.045], [ax, 0, 0]], r, 8, { smooth: 6, sy: lower ? 1.35 : 1.1 });
        }
        k.cyl(r * 1.6, 0.05, ax, 0, 0, 'y', 12);
        k.use(BOOT);
        for (const s of [-1, 1]) k.cyl(r * 1.45, 0.075, 0, 0, s * spread, 'z', 12);
        k.cyl(r * 1.25, 0.03, ax, lower ? 0.036 : -0.036, 0, 'y', 10, r * 0.8);
        if (lower) {
          const cx = ax * 0.68;
          k.use(FORGED).box(span * 0.26, r * 1.1, spread * 0.86, cx, -0.008, 0, 0.006);
          for (const z of [-0.028, 0.028]) k.box(0.055, 0.060, 0.010, cx, 0.028, z, 0.003);
          k.use(STEEL).cyl(0.009, 0.080, cx, 0.036, 0, 'z', 8);
        }
      });
    arm(b, Math.max(0.24, ht - 0.145 - 0.34), 0.21, 0.021, true);
    arm(b + 1, Math.max(0.20, ht - 0.175 - 0.40), 0.16, 0.016, false);
    k.onBone(b + 2, () => {
      k.use(CAST);
      k.tube([[-side * 0.150, -0.125, 0], [-side * 0.128, -0.05, 0.006], [-side * 0.135, 0.05, 0.004], [-side * 0.172, 0.155, 0]], 0.030, 10, { smooth: 10, sy: 1.3 });
      k.cyl(0.062, 0.10, -side * 0.095, 0, 0, 'x', 16);
      k.tube([[-side * 0.135, -0.040, -0.02], [-side * 0.138, -0.045, -0.09], [-side * 0.135, -0.042, -0.145]], 0.016, 8, { smooth: 5 });
    });
    k.onBone(b + 3, () => {
      k.use({ color: R ? 0xe0660c : 0x2f7fc4, rough: 0.4, metal: 0.1, dirt: 0.5 });
      const pts: V3[] = [];
      const turns = 6.5;
      const n = Math.round(turns * 12);
      for (let j = 0; j <= n; j++) {
        const t = j / n;
        const a = t * turns * Math.PI * 2;
        const e = Math.min(t, 1 - t) * turns;
        pts.push([Math.cos(a) * 0.058, (t - 0.5) * (e < 0.6 ? 1 : 1), Math.sin(a) * 0.058]);
      }
      k.tube(pts, 0.0105, 5);
    });
    damper(k, b + 4, b + 5, R ? 0.33 : 0.30, 0.028, R ? 0xc9962e : 0x2563a8);
    k.onBone(b + 6, () => {
      k.use(STEEL).tube([[0, -0.5, 0], [0, 0.5, 0]], 0.011, 8);
    });
    k.onBone(b + 7, () => {
      k.use(STEEL).tube([[0, 0, 0], [0, 1, 0]], 0.017, 10);
      k.use(BOOT);
      for (const [y, s] of [[0.10, 1], [0.90, -1]]) {
        for (let j = 0; j < 5; j++) k.cyl(0.046 - j * 0.0045, 0.028, 0, y + s * j * 0.030, 0, 'y', 12, 0.046 - j * 0.0045);
      }
    });
  });

  if (beam) beamAxle(k, spec);

  // --- Live rear axle: bone 17 ---
  k.onBone(17, () => {
    k.use(FRAME);
    k.cyl(0.046, spec.trackRear * 0.88, 0, 0, 0, 'x', 16);
    k.use(CAST);
    k.at(0, 0, 0, () => k.pillow(0.29, 0.30, 0.30, 0.13, 3));
    k.at(0, 0, -0.140, () => k.lathe([[0, 0.030], [0.075, 0.026], [0.108, 0.010], [0.118, 0], [0.128, 0], [0.128, -0.014]], 20), 0, Math.PI, 0);
    k.use(STEEL);
    for (let i = 0; i < 10; i++) k.cyl(0.0075, 0.012, Math.cos((i / 10) * Math.PI * 2) * 0.121, Math.sin((i / 10) * Math.PI * 2) * 0.121, -0.143, 'z', 6);
    k.use(CAST);
    k.at(0, 0.012, 0.150, () => k.lathe([[0.0, 0.075], [0.044, 0.075], [0.048, 0.05], [0.075, -0.05]], 16));
    k.sym(() => {
      k.use(FORGED);
      if (coils) {
        k.cyl(0.074, 0.016, BEAM.rearCoilX, 0.054, 0, 'y', 16);
        k.box(0.05, 0.10, 0.08, 0.43, -0.045, 0.045, 0.006);
      } else {
        k.box(0.09, 0.05, 0.14, LEAF_X, 0.052, 0, 0.008);
        k.box(0.085, 0.022, 0.13, LEAF_X, -0.060, 0, 0.006);
        k.use(STEEL);
        for (const z of [-0.048, 0.048]) k.tube([[LEAF_X - 0.036, -0.09, z], [LEAF_X - 0.036, 0.085, z], [LEAF_X, 0.112, z], [LEAF_X + 0.036, 0.085, z], [LEAF_X + 0.036, -0.09, z]], 0.007, 6);
      }
      k.use(CAST).cyl(spec.rimRadius * 0.64, 0.014, spec.trackRear * 0.44, 0, 0, 'x', 24);
      k.use(FORGED).box(0.045, 0.075, 0.055, 0.61, -0.045, -0.075, 0.006);
      k.use(BOOT).tube([[0.10, 0.10, -0.06], [0.30, 0.066, -0.052], [0.62, 0.062, -0.05]], 0.006, 5, { smooth: 6 });
    });
  });

  // --- Leaf packs: bones 18..22 left, 23..27 right ---
  [18, 23].forEach((b, i) => {
    void i;
    if (coils) {
      k.onBone(b, () => { k.use({ color: 0x15171a, rough: 0.4, metal: 0.2, dirt: 0.5 }); coil(k, 0.064, 0.0085, 6, 0); });
      k.onBone(b + 1, () => k.use(FORGED).tube([[0, 0, 0], [0, 1, 0]], 0.026, 10));
      return damper(k, b + 3, b + 4, 0.24, 0.028, 0xb01c1c);
    }
    for (const [bone, dir] of [[b, -1], [b + 1, 1]]) {
      k.onBone(bone, () => {
        k.use(FORGED);
        k.box(0.062, 1.0, 0.011, 0, 0.5, 0, 0.003);
        k.box(0.062, 0.80, 0.010, 0, 0.60, dir * 0.0125, 0.003);
        k.box(0.062, 0.58, 0.010, 0, 0.71, dir * 0.0245, 0.003);
        k.box(0.062, 0.36, 0.013, 0, 0.82, dir * 0.0380, 0.003);
        k.use(STEEL).box(0.074, 0.030, 0.036, 0, 0.40, dir * 0.010, 0.004);
        k.use(BOOT).cyl(0.021, 0.072, 0, 0, 0, 'x', 12);
      });
    }
    k.onBone(b + 2, () => {
      k.use(FORGED);
      for (const x of [-0.040, 0.040]) k.box(0.009, 0.115, 0.034, x, 0, 0, 0.003);
    });
    damper(k, b + 3, b + 4, R ? 0.24 : 0.22, 0.027, R ? 0xc9962e : 0x2563a8);
  });

  // --- Propshaft: bone 28, unit length along +Y ---
  k.onBone(28, () => {
    k.use(STEEL).tube([[0, 0.03, 0], [0, 0.97, 0]], 0.033, 14);
    k.use(POLISHED).box(0.012, 0.05, 0.070, 0, 0.30, 0, 0.002);
    k.use(FORGED);
    for (const y of [0.028, 0.972]) {
      k.box(0.074, 0.050, 0.030, 0, y, 0, 0.006);
      k.box(0.030, 0.050, 0.074, 0, y, 0, 0.006);
    }
  });
}
