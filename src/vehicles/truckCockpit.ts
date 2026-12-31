import * as THREE from 'three';
import { clamp, Kit, lerp, Look, rounded, Sink, smooth, Surface, V2, V3 } from './panelMesher';
import { CHROME, GLOSS, PLASTIC_DARK, pointOn, SATIN } from './truckBody';
import { TruckShape } from './truckShape';
import { amarokArtQuads, amarokConsole, amarokDashboard, amarokMats, amarokOverhead, amarokScreen, amarokSeatSeams, amarokVisorLabel, amarokWheel, SILVER, type ArtQuad, type CabinFrame } from './amarokCockpit';

/**
 * The driver's workplace. The interior in truckBody.ts is what others see through the glass; this one replaces it in the
 * cockpit view only, modelled for an eye half a metre away. Heights are metres above the ground, z from the centre of
 * gravity, x to the left, like the rest of the body.
 */

export interface CockpitLayout {
  /** driver's eye */
  eye: V3;
  /** steering wheel hub, and how far the rim leans towards the windscreen at the top */
  wheel: V3;
  wheelTilt: number;
  /** centre, tilt and size of the instrument face and of the centre display */
  cluster: { at: V3; tilt: number; w: number; h: number };
  screen: { at: V3; tilt: number; w: number; h: number };
  /** lit prints elsewhere in the cabin */
  art?: ArtQuad[];
}

/** Where the lamp in the headliner sits */
function domeZ(T: TruckShape): number {
  return lerp(T.zC(T.roofH) + 0.03, pointOn(T.glassFront, 0, T.roofH - 0.035)[2] - 0.020, 0.86);
}

const UP: V3 = [0, 1, 0];
const BACK: V3 = [0, 0, -1];
const DOWN: V3 = [0, -1, 0];

export function cockpitLayout(T: TruckShape): CockpitLayout {
  const R = T.isRanger;
  const zd = T.zF - (R ? 0.50 : 0.49);
  const hd = T.hb;
  const x = 0.385;
  const A = T.id === 'amarok';
  return {
    eye: [x, hd + (R ? 0.325 : 0.330), T.doorSplit + (R ? 0.225 : 0.225)],
    wheel: [x, hd - 0.026, zd - 0.318],
    wheelTilt: 0.42,
    cluster: { at: [x, hd + 0.016, zd - 0.160], tilt: 0.30, w: 0.316, h: 0.116 },
    ...(A ? { art: amarokArtQuads(hd, zd, T.sill + 0.06, T.roofH, domeZ(T)) } : {}),
    screen: A ? amarokScreen(hd, zd) : { at: [0, hd - (R ? 0.030 : 0.034), zd - 0.208], tilt: 0.16, w: R ? 0.216 : 0.226, h: R ? 0.1296 : 0.1356 }
  };
}

/** Rounded, continuous section swept across the cab: padded parts without a facet to be seen. */
function pad(k: Kit, prof: V2[], x0: number, x1: number, out: V3, nx: number, nv: number, bend?: (x: number, p: V3) => void): void {
  const c = new THREE.CatmullRomCurve3(prof.map((p) => new THREE.Vector3(p[0], p[1], 0)), false, 'centripetal');
  const q = new THREE.Vector3();
  k.patch(nx, nv, (u, v, o) => {
    c.getPoint(clamp(v, 0, 1), q);
    o[0] = lerp(x0, x1, u);
    o[1] = q.y;
    o[2] = q.x;
    if (bend) bend(o[0], o);
  }, out);
}

/** `cg` is the height of the body's origin above the ground, which the caller's transform has already taken off. */
export function buildCockpit(k: Kit, cabin: Sink, wheel: Sink, T: TruckShape, cg: number): void {
  const R = T.isRanger, J = T.id === 'rubicon', H = T.id === 'hilux', A = T.id === 'amarok';
  const L = cockpitLayout(T);
  const fl = T.sill + 0.06;
  const zf = T.zF - 0.42;
  const zb = T.cabRear + 0.045;
  const zd = T.zF - (R ? 0.50 : 0.49);
  const hd = T.hb;
  const top = T.roofH - 0.055;
  const dx = L.wheel[0];

  const SOFT: Look = { color: R ? 0x34373c : 0x303338, rough: 0.92, metal: 0, dirt: 0 };
  const HARD: Look = { color: R ? 0x42464c : 0x3a3e44, rough: 0.80, metal: 0, dirt: 0 };
  const DARK: Look = { color: 0x1d1f22, rough: 0.86, metal: 0, dirt: 0 };
  const LINER: Look = { color: J ? 0x54575b : R ? 0xb3ada1 : 0xa9a8a4, rough: 0.96, metal: 0, dirt: 0 };
  const CLOTH: Look = { color: A ? 0x232427 : R ? 0x3a3d43 : 0x33363b, rough: A ? 0.58 : 0.94, metal: 0, dirt: 0 };
  const INSERT: Look = { color: A ? 0x3d3c3d : R ? 0x4d535b : 0x4c525a, rough: 0.96, metal: 0, dirt: 0 };
  const STITCH: Look = { color: J ? 0xb8231f : R ? 0xc8741c : H || A ? 0x8d9299 : 0x7f9ab8, rough: 0.8, metal: 0, dirt: 0 };
  const LEATHER: Look = { color: 0x26282b, rough: 0.60, metal: 0, dirt: 0 };
  const TRIM: Look = A ? SILVER : J ? { color: 0x8c1613, rough: 0.42, metal: 0.25, dirt: 0 } : R || H ? { color: 0x8f959c, rough: 0.36, metal: 0.8, dirt: 0 } : { color: 0x15171a, rough: 0.22, metal: 0.1, dirt: 0 };
  const LEGEND: Look = { color: 0xc9d0d6, rough: 0.7, metal: 0, dirt: 0 };

  k.to(cabin, DARK);
  k.occ = 0.85;

  // --- Floor, firewall, rear wall ---
  const plate = (a: V2, b: V2, out: V3): void => k.patch(6, 3, (u, v, o) => { o[0] = lerp(-0.86, 0.86, u); o[1] = lerp(a[1], b[1], v); o[2] = lerp(a[0], b[0], v); }, out);
  plate([zf - 0.25, fl], [zb, fl], UP);
  plate([zf + 0.02, fl + 0.14], [zf - 0.25, fl], UP);
  plate([zf + 0.12, hd - 0.08], [zf + 0.02, fl + 0.14], BACK);
  k.use(CLOTH);
  plate([zb - 0.01, hd + 0.05], [zb, fl], [0, 0, 1]);

  // --- Headliner: a shallow dome with a rolled front edge above the glass ---
  const half = pointOn(T.cab, -0.3, top)[0] - 0.032;
  k.use(LINER);
  const front = (x: number): number => pointOn(T.glassFront, x, T.roofH - 0.035)[2] - 0.020;
  const back = T.zC(T.roofH) + 0.03;
  k.patch(18, 16, (u, v, o) => {
    const a = lerp(-1, 1, u);
    const x = a * half;
    o[0] = x;
    o[2] = lerp(back, front(x), v);
    o[1] = T.roofH - 0.040 - 0.052 * Math.abs(a) ** 7 + 0.016 * (1 - a * a) - 0.016 * smooth(0.90, 1, v) ** 2;
  }, DOWN);
  // Seam down the middle, dome lamp, grab handles
  k.use(DARK);
  const zl = domeZ(T);
  if (A) amarokOverhead(k, LINER, DARK, T.roofH, zl);
  else k.at(0, T.roofH - 0.034, zl, () => {
    k.use(HARD).pillow(0.150, 0.022, 0.120, 0.012, 1);
    k.use(LEGEND);
    for (const s of [-1, 1]) k.at(s * 0.034, -0.010, 0.012, () => k.pillow(0.050, 0.006, 0.050, 0.003, 1));
    k.use(DARK).box(0.10, 0.004, 0.016, 0, -0.012, -0.036, 0.002);
  });

  // --- Sun visors folded up against the liner ---
  for (const x of [-0.37, 0.37]) {
    k.use(LINER);
    const zv = front(x) - 0.112;
    k.at(x, T.roofH - 0.054, zv, () => {
      k.pillow(0.40, 0.014, 0.150, 0.006, 1);
      if (A && x < 0) amarokVisorLabel(k);
      else k.use({ ...LINER, color: 0x8f8b83 }).box(0.11, 0.002, 0.050, 0, -0.0075, -0.01, 0.001);
      k.use(HARD).cyl(0.006, 0.40, 0, 0.002, 0.070, 'x', 8);
    }, 0.04);
  }

  // --- Pillars and doors, both sides ---
  const inner = (z: number, h: number): number => pointOn(T.cab, z, h)[0] - 0.040;
  k.sym(() => {
    const liner = (a: (h: number) => number, b: (h: number) => number, h0: number, h1: number, bulge: number): void =>
      k.patch(6, 10, (u, v, o) => {
        const h = lerp(h0, h1, v);
        const z = lerp(a(h), b(h), u);
        o[0] = inner(z, h) - bulge * Math.sin(u * Math.PI);
        o[1] = h;
        o[2] = z;
      }, [-1, 0, 0]);
    k.use(LINER);
    // A-pillar: padded, wrapping round to the glass
    const zA = (h: number): number => T.zA(h);
    k.patch(8, 14, (u, v, o) => {
      const h = lerp(hd - 0.03, top + 0.03, v);
      const g = pointOn(T.glassFront, T.wsHalf(h) - 0.034, h);
      const z0 = zA(h) - 0.088;
      const a: V3 = [inner(z0, h) + 0.020, h, z0];
      const c: V3 = [inner(zA(h) - 0.03, h) - 0.052, h, zA(h) - 0.030];
      const q = 1 - u;
      for (let i = 0; i < 3; i++) o[i] = q * q * a[i] + 2 * q * u * c[i] + u * u * g[i];
      o[2] -= u * u * 0.010;
    }, [-1, 0, -0.4]);
    liner(() => T.doorSplit - 0.060, () => T.doorSplit + 0.060, hd - 0.02, top + 0.02, 0.022);
    liner((h) => T.zC(h) + 0.01, (h) => T.doorRear + 0.05 + (h - hd) * 0.30, hd, top + 0.02, 0.02);
    // Cant rail above the door glass
    k.patch(16, 3, (u, v, o) => {
      const z = lerp(T.zC(T.roofH) + 0.02, T.zA(T.roofH) + 0.05, u);
      const h = lerp(T.roofH - 0.118, T.roofH - 0.066, v);
      o[0] = inner(z, h) + 0.012 - 0.022 * v;
      o[1] = h;
      o[2] = z;
    }, [-1, -0.4, 0]);
    // Belt with its top anchor on the B-pillar
    const zp = T.doorSplit;
    k.use(HARD);
    k.at(inner(zp, top - 0.10) - 0.026, top - 0.10, zp, () => k.pillow(0.022, 0.075, 0.050, 0.008, 1));
    k.use({ ...DARK, color: 0x303338 });
    k.patch(1, 8, (u, v, o) => {
      const h = lerp(fl + 0.30, top - 0.11, v);
      o[0] = inner(zp, Math.max(h, hd)) - 0.034 - 0.02 * (1 - v);
      o[1] = h;
      o[2] = zp + lerp(-0.024, 0.024, u) - 0.05 * (1 - v);
    }, [-1, 0, 0]);
    // Grab handle above the door
    k.use(HARD);
    const zg = T.doorSplit + 0.23;
    const xg = inner(zg, T.roofH - 0.08) - 0.018;
    k.tube([[xg + 0.012, T.roofH - 0.074, zg - 0.10], [xg - 0.018, T.roofH - 0.098, zg - 0.078], [xg - 0.018, T.roofH - 0.098, zg + 0.078], [xg + 0.012, T.roofH - 0.074, zg + 0.10]], 0.0095, 8, { smooth: 14 });

    // Door cards: padded waist, armrest with the switches, map pocket
    for (const [z0, z1, frontDoor] of [[T.doorSplit + 0.03, T.doorFront - 0.015, 1], [T.doorRear, T.doorSplit - 0.03, 0]] as Array<[number, number, number]>) {
      const skin = (z: number, h: number): number => {
        const e = smooth(z0, z0 + 0.05, z) * smooth(z1, z1 - 0.05, z);
        return 0.842 + 0.022 * smooth(hd - 0.05, hd, h) - 0.020 * smooth(hd - 0.16, hd - 0.10, h) * smooth(hd + 0.0, hd - 0.05, h) * e - 0.012 * smooth(hd - 0.36, hd - 0.42, h) * e;
      };
      const strip = (h0: number, h1: number, look: Look, nv: number): void => {
        k.use(look).patch(10, nv, (u, v, o) => { const z = lerp(z0, z1, u); const h = lerp(h0, h1, v); o[0] = skin(z, h); o[1] = h; o[2] = z; }, [-1, 0, 0]);
      };
      strip(hd - 0.115, hd + 0.006, SOFT, 8);
      strip(hd - 0.385, hd - 0.115, HARD, 6);
      strip(fl, hd - 0.385, DARK, 4);
      k.use(STITCH).tube([[skin(z0 + 0.06, hd - 0.030) - 0.0012, hd - 0.030, z0 + 0.05], [skin(z1 - 0.06, hd - 0.030) - 0.0012, hd - 0.030, z1 - 0.05]], 0.0011, 4);
      const zm = lerp(z0, z1, frontDoor ? 0.50 : 0.55);
      const len = (z1 - z0) * 0.62;
      const ha = hd - 0.225;
      k.use(SOFT);
      k.at(0.796, ha, zm, () => k.pillow(0.105, 0.060, len, 0.024, 2, (q) => { q[1] += 0.022 * smooth(-0.1, len / 2, q[2]); q[0] += 0.024 * smooth(len * 0.25, len / 2, Math.abs(q[2])); }));
      // Window switches on the armrest, pull handle, latch
      k.use(GLOSS);
      k.at(0.789, ha + 0.041, zm + len * 0.24, () => {
        k.pillow(0.060, 0.008, frontDoor ? 0.150 : 0.070, 0.004, 1);
        k.use(HARD);
        for (const z of frontDoor ? [-0.040, 0.0, 0.040] : [0]) k.box(0.020, 0.007, 0.026, 0, 0.006, z, 0.002, 0.15);
      }, -0.05);
      k.use(A ? DARK : TRIM);
      const xs = skin(zm + len * 0.36, hd - 0.075) - 0.012;
      k.at(xs, hd - 0.082, zm + len * 0.34, () => {
        k.pillow(0.012, 0.050, 0.120, 0.006, 1);
        k.use(CHROME).box(0.010, 0.016, 0.074, -0.010, 0, -0.008, 0.004, 0, 0.12);
      });
      // Speaker and pocket
      k.use(DARK);
      k.at(skin(zm, fl + 0.16) - 0.004, fl + 0.17, zm + (z1 - z0) * 0.24, () => { k.lathe([[0.080, 0], [0.076, 0.010], [0, 0.012]], 24); }, 0, -Math.PI / 2, 0);
      k.use(HARD).at(0.822, fl + 0.10, zm - 0.10, () => k.pillow(0.05, 0.15, (z1 - z0) * 0.5, 0.02, 1));
    }
    // Sill plate between the seats and the doors
    k.use(SOFT).patch(1, 1, (u, v, o) => { o[0] = 0.868; o[1] = lerp(fl - 0.02, hd, v); o[2] = lerp(zb, zf + 0.12, u); }, [-1, 0, 0]);
  });

  // =================================================== Dashboard ===================================================
  k.occ = 1;
  // Ends sweep back into the doors; the whole top stays below the glass
  const bend = (x: number, p: V3): void => {
    const e = Math.min(1, Math.abs(x) / 0.85);
    p[2] += 0.075 * e ** 4;
    // Follow the foot of the glass instead of being cut off by it
    const g = pointOn(T.glassFront, clamp(x, -0.80, 0.80), hd + 0.012)[2] - 0.012;
    const b0 = zd - 0.05;
    if (p[2] > b0) p[2] = b0 + (p[2] - b0) * Math.min(1, (g - b0) / (0.39 + 0.075 * e ** 4));
    p[1] -= 0.010 * e ** 6;
  };
  const W = 0.880;
  const frame = (): CabinFrame => ({ L, zd, hd, fl, bend, pad, C: { SOFT, HARD, DARK, LINER, LEATHER, TRIM, LEGEND, STITCH } });
  if (A) amarokDashboard(k, frame());
  else {
  // Upper pad
  k.use(SOFT);
  pad(k, [[zd + 0.34, hd - 0.014], [zd + 0.16, hd + 0.008], [zd - 0.02, hd + 0.010], [zd - 0.110, hd + 0.000], [zd - 0.152, hd - 0.022], [zd - 0.166, hd - 0.052]], -W, W, [0, 1, -0.4], 28, 14, bend);
  k.use(STITCH);
  const seam: V3[] = [];
  for (let i = 0; i <= 24; i++) { const p: V3 = [lerp(-0.82, 0.82, i / 24), hd + 0.0022, zd - 0.108]; bend(p[0], p); seam.push(p); }
  k.tube(seam, 0.0011, 4);
  // Trim band set back between the pads, then the lower pad and knee bolster
  k.use(TRIM);
  pad(k, [[zd - 0.166, hd - 0.052], [zd - 0.158, hd - 0.056], [zd - 0.157, hd - 0.104], [zd - 0.164, hd - 0.108]], -W, W, BACK, 20, 8, bend);
  k.use(HARD);
  pad(k, [[zd - 0.160, hd - 0.106], [zd - 0.170, hd - 0.122], [zd - 0.166, hd - 0.180], [zd - 0.140, hd - 0.255], [zd - 0.085, hd - 0.335], [zd + 0.02, hd - 0.40], [zd + 0.16, hd - 0.43]], -W, W, BACK, 24, 14, bend);
  // Glove box: a shut line and its latch on the passenger side
  k.use(DARK);
  const gb = rounded([[-0.74, -0.135, 0.02], [-0.225, -0.135, 0.02], [-0.225, -0.262, 0.02], [-0.74, -0.262, 0.02]], 4);
  const gp = gb.map((q): V3 => { const p: V3 = [q[0], hd + q[1], zd - (q[1] > -0.2 ? 0.1705 : 0.1395)]; bend(p[0], p); return p; });
  k.tube(gp, 0.0022, 4, { closed: true });
  k.use(TRIM);
  k.at(-0.48, hd - 0.160, zd - 0.158, () => k.pillow(0.090, 0.022, 0.014, 0.006, 1), -0.08);
  // Defroster slot along the glass
  k.use(DARK);
  for (const s of [-1, 1]) k.box(0.52, 0.004, 0.022, s * 0.34, hd + 0.0125, zd + 0.045, 0.002, 0.05);

  // --- Air vents ---
  const vent = (x: number): void => {
    const p: V3 = [x, hd - 0.050, zd - 0.168];
    bend(x, p);
    const yaw = -0.30 * Math.sign(x) * smooth(0.5, 0.8, Math.abs(x));
    k.at(p[0], p[1], p[2], () => {
      if (R || H) {
        k.use(TRIM);
        k.tube(rounded([[-0.062, -0.036, 0.012], [0.062, -0.036, 0.012], [0.056, 0.036, 0.012], [-0.056, 0.036, 0.012]], 4).map((q): V3 => [q[0], q[1], 0]), 0.0048, 6, { closed: true });
        k.use(DARK).box(0.112, 0.062, 0.014, 0, 0, 0.012, 0.003);
        k.use(HARD);
        for (const y of [-0.022, -0.0073, 0.0073, 0.022]) k.box(0.110, 0.0028, 0.016, 0, y, 0.002, 0.001, 0.25);
        k.use(DARK).box(0.010, 0.012, 0.008, 0, 0, -0.008, 0.003);
      } else {
        k.use(CHROME).tube(Array.from({ length: 24 }, (_, i): V3 => [Math.cos((i / 24) * 6.2832) * 0.043, Math.sin((i / 24) * 6.2832) * 0.043, -0.001]), 0.0036, 6, { closed: true });
        k.use(DARK).cyl(0.041, 0.02, 0, 0, 0.014, 'z', 24);
        k.use(HARD);
        for (const y of [-0.022, 0, 0.022]) k.box(0.078 * Math.sqrt(1 - (y / 0.045) ** 2), 0.003, 0.014, 0, y, 0.002, 0.001, 0.2);
        k.use(J ? CHROME : TRIM).cyl(0.009, 0.010, 0, 0, -0.006, 'z', 12);
      }
    }, 0, yaw);
  };
  for (const x of [0.745, -0.745]) vent(x);
  if (!R && !H) for (const x of [0.165, -0.165]) vent(x);
  else for (const x of [0.158, -0.158]) k.at(x, hd - 0.046, zd - 0.186, () => {
    k.use(TRIM).pillow(0.058, 0.118, 0.014, 0.008, 1);
    k.use(DARK).box(0.044, 0.102, 0.010, 0, 0, -0.004, 0.003);
    k.use(HARD);
    for (let i = -3; i <= 3; i++) k.box(0.042, 0.0026, 0.012, 0, i * 0.0142, -0.007, 0.001, 0.25);
  }, 0.10);

  // --- Centre stack ---
  const S = L.screen;
  k.use(DARK);
  k.at(0, hd - 0.145, zd - 0.168, () => k.pillow(R ? 0.268 : 0.262, 0.33, 0.060, 0.022, 2, (q) => { q[2] += 0.10 * smooth(0.0, -0.17, q[1]); }), 0.10);
  k.at(S.at[0], S.at[1], S.at[2], () => {
    k.use(GLOSS);
    k.at(0, 0, 0.0135, () => k.pillow(S.w + 0.030, S.h + 0.026, 0.024, 0.010, 1));
    if (H) {
      // Free-standing tablet with a row of keys down each side
      k.use(LEGEND);
      for (const s of [-1, 1]) for (let i = -2; i <= 2; i++) k.box(0.0055, 0.0016, 0.001, s * (S.w / 2 + 0.008), i * S.h * 0.19, 0.0010, 0.0004);
    } else if (R) {
      k.use(TRIM);
      for (const s of [-1, 1]) k.at(s * (S.w / 2 + 0.007), 0, -0.001, () => k.box(0.004, S.h * 0.8, 0.004, 0, 0, 0, 0.0015));
    }
  }, S.tilt);
  // Climate panel: two knobs, a row of keys with white legends
  const hk = hd - (R ? 0.162 : 0.165);
  k.at(0, hk, zd - 0.206, () => {
    k.use(HARD).at(0, -0.004, 0.012, () => k.pillow(0.236, 0.078, 0.020, 0.010, 1));
    for (const x of [-0.084, 0.084]) {
      k.use(CHROME).cyl(0.0245, 0.006, x, 0.002, 0.000, 'z', 28);
      k.use(LEATHER).cyl(0.0215, 0.024, x, 0.002, -0.010, 'z', 28);
      k.use(LEGEND).box(0.0024, 0.010, 0.002, x, 0.014, -0.0225, 0.0008);
    }
    for (let j = 0; j < 2; j++) for (let i = -1; i <= 1; i++) {
      k.use(LEATHER).box(0.031, 0.024, 0.008, i * 0.0345, 0.016 - j * 0.030, -0.001, 0.003);
      k.use(LEGEND).box(0.012 - 0.004 * ((i + j + 2) % 2), 0.0022, 0.001, i * 0.0345, 0.016 - j * 0.030, -0.0055, 0.0004);
    }
  }, -0.05);
  // Locker, hill descent and hazard keys below
  k.at(0, hk - 0.070, zd - 0.186, () => {
    k.use(HARD).pillow(0.214, 0.034, 0.016, 0.006, 1);
    for (let i = -2; i <= 2; i++) {
      k.use(i === 0 ? { color: 0x8c1512, rough: 0.6, metal: 0, dirt: 0 } : LEATHER).box(0.034, 0.024, 0.006, i * 0.0395, 0, -0.010, 0.003);
      k.use(LEGEND).box(0.014, 0.0024, 0.001, i * 0.0395, 0.002, -0.0134, 0.0004);
    }
  }, -0.30);

  if (J) {
    // Grab bar in front of the passenger, bolted to the dashboard; bright bolts along the red panel
    k.use(LEATHER).tube([[-0.300, hd - 0.076, zd - 0.158], [-0.318, hd - 0.074, zd - 0.212], [-0.360, hd - 0.072, zd - 0.226], [-0.590, hd - 0.072, zd - 0.222], [-0.632, hd - 0.074, zd - 0.206], [-0.645, hd - 0.076, zd - 0.150]], 0.0135, 10, { smooth: 26 });
    k.use(CHROME);
    for (const x of [-0.255, 0.225, 0.60]) k.cyl(0.0055, 0.006, x, hd - 0.080, zd - 0.161, 'z', 8);
    // Padded sport bars under the roof
    k.use(DARK);
    k.sym(() => k.tube([[half - 0.045, T.roofH - 0.105, front(0.6) - 0.05], [half - 0.050, T.roofH - 0.100, T.doorSplit], [half - 0.045, T.roofH - 0.108, back + 0.02]], 0.030, 10, { smooth: 10 }));
    k.tube([[-half + 0.05, T.roofH - 0.100, T.doorSplit], [0, T.roofH - 0.088, T.doorSplit], [half - 0.05, T.roofH - 0.100, T.doorSplit]], 0.030, 10, { smooth: 10 });
  }

  }

  // --- Instrument binnacle: a hood over the face, open towards the driver ---
  const C = L.cluster;
  k.at(C.at[0], C.at[1], C.at[2], () => {
    k.use(DARK);
    // Bezel around the face, sloping in
    const w = C.w / 2;
    const h = C.h / 2;
    const face = rounded([[-w, -h, 0.018], [w, -h, 0.018], [w * 0.985, h, 0.040], [-w * 0.985, h, 0.040]], 6);
    const N = face.length;
    const ring = (gx: number, gy: number, z: number, i: number): V3 => { const p = face[i % N]; return [p[0] * gx, p[1] * gy + (gy - 1) * 0.004, z]; };
    k.patch(N, 1, (u, v, o) => {
      const t = clamp(u, 0, 1) * N;
      const i = Math.min(N - 1, Math.floor(t));
      const a = ring(lerp(1, 1.050, v), lerp(1, 1.13, v), lerp(0.002, -0.028, v), i);
      const b = ring(lerp(1, 1.050, v), lerp(1, 1.13, v), lerp(0.002, -0.028, v), i + 1);
      for (let q = 0; q < 3; q++) o[q] = lerp(a[q], b[q], t - i);
    }, BACK, undefined, Array.from({ length: N + 1 }, (_, i) => i / N), [0, 1]);
    // Hood: arch from one side over the top to the other
    k.use(SOFT);
    const arch = (a: number, g: number): V2 => {
      const c = Math.cos(a);
      const s = Math.sin(a);
      const n = 3.0;
      const q = (Math.abs(c) ** n + Math.abs(s) ** n) ** (-1 / n);
      return [c * q * (w * 1.055 + g), -h * 1.0 + s * q * (h * 2.13 + g)];
    };
    const A0 = -0.02;
    const A1 = Math.PI + 0.02;
    const prof: Array<[number, number]> = [[0.0, -0.028], [0.003, -0.040], [0.010, -0.0455], [0.018, -0.040], [0.022, -0.020], [0.026, 0.06], [0.020, 0.17]];
    k.patch(30, 12, (u, v, o) => {
      const t = clamp(v, 0, 1) * (prof.length - 1);
      const i = Math.min(prof.length - 2, Math.floor(t));
      const g = lerp(prof[i][0], prof[i + 1][0], t - i);
      const z = lerp(prof[i][1], prof[i + 1][1], t - i);
      const p = arch(lerp(A0, A1, u), g);
      const topness = smooth(0, h * 1.5, p[1]);
      o[0] = p[0];
      o[1] = p[1] - 0.045 * smooth(0.02, 0.17, z) * topness;
      // The brow reaches further back than its cheeks
      o[2] = z - 0.022 * topness * smooth(0.06, -0.03, z);
    }, [0, 0.6, -1]);
    k.use(STITCH);
    k.tube(Array.from({ length: 22 }, (_, i): V3 => { const p = arch(lerp(0.35, Math.PI - 0.35, i / 21), 0.0245); return [p[0], p[1] - 0.001, 0.012]; }), 0.0010, 4);
  }, C.tilt);
  // Column shroud with the stalks
  const Wh = L.wheel;
  k.at(Wh[0], Wh[1], Wh[2], () => {
    k.use(DARK);
    k.at(0, -0.006, 0.118, () => k.pillow(0.110, 0.098, 0.150, 0.030, 2));
    k.at(0, -0.010, 0.215, () => k.pillow(0.150, 0.120, 0.10, 0.030, 2));
    k.use(HARD);
    for (const s of [-1, 1]) {
      k.tube([[s * 0.050, 0.018, 0.075], [s * 0.115, 0.034, 0.070], [s * 0.168, 0.046, 0.060]], 0.0082, 8, { smooth: 6, sy: 1.5 });
      k.use(LEGEND).box(0.020, 0.0022, 0.001, s * 0.142, 0.041, 0.0525, 0.0004, 0, s * 0.18, s * 0.24);
      k.use(HARD);
    }
  }, L.wheelTilt);
  // Light switch by the door
  k.at(0.625, hd - (A ? 0.205 : 0.150), zd - 0.170 + 0.075 * (0.625 / 0.85) ** 4, () => {
    k.use(DARK).pillow(0.100, 0.060, 0.012, 0.006, 1);
    k.use(CHROME).cyl(0.0195, 0.006, 0.014, 0, -0.006, 'z', 24);
    k.use(LEATHER).cyl(0.017, 0.016, 0.014, 0, -0.012, 'z', 24);
    k.use(LEGEND).box(0.0022, 0.009, 0.001, 0.014, 0.009, -0.0206, 0.0005);
    k.use(HARD);
    for (const y of [-0.013, 0.013]) k.box(0.020, 0.017, 0.007, -0.030, y, -0.006, 0.002);
  });
  // Pedals
  k.use(DARK);
  for (const [x, w, y] of [[dx + 0.02, 0.095, 0.17], [dx - 0.115, 0.050, 0.15]]) {
    k.box(w, 0.075, 0.012, x, fl + y, zf - 0.075, 0.004, -0.55);
    k.tube([[x, fl + y + 0.02, zf - 0.065], [x, fl + 0.42, zf - 0.02]], 0.009, 6);
  }

  // =================================================== Console =====================================================
  if (A) {
    amarokConsole(k, frame());
    amarokMats(k, frame(), zf);
  } else {
  const hc = fl + 0.36;
  const zs = zd - 0.40;
  k.use(HARD);
  k.at(0, fl + 0.165, zd - 0.42, () => k.pillow(0.236, 0.34, 0.72, 0.030, 2, (q) => { q[1] += 0.055 * smooth(-0.1, 0.33, q[2]) * smooth(-0.1, 0.17, q[1]); }));
  k.at(0, hc + 0.012, zs, () => {
    k.use(TRIM).pillow(0.150, 0.016, 0.250, 0.007, 1);
    k.use(DARK);
    k.at(0.030, 0.007, -0.010, () => k.pillow(0.050, 0.008, 0.190, 0.003, 1));
    // Selector gate legend and the transfer case dial
    k.use(LEGEND);
    for (let i = 0; i < 4; i++) k.box(0.007, 0.001, 0.007, 0.064, 0.0085, 0.065 - i * 0.034, 0.0004);
    k.use(CHROME).cyl(0.0285, 0.006, -0.036, 0.010, -0.052, 'y', 28);
    k.use(LEATHER).cyl(0.025, 0.026, -0.036, 0.021, -0.052, 'y', 28);
    k.use(LEGEND).box(0.0026, 0.001, 0.014, -0.036, 0.0345, -0.041, 0.0004);
    // Gear lever
    k.use(SATIN).tube([[0.030, 0.005, 0.000], [0.030, 0.095, -0.012]], 0.0072, 8);
    k.use(LEATHER).at(0.030, 0.128, -0.016, () => k.pillow(0.044, 0.080, 0.056, 0.020, 2, (q) => { q[2] -= 0.010 * smooth(0, 0.04, q[1]); }));
    k.use(CHROME).at(0.030, 0.156, -0.014, () => k.pillow(0.030, 0.010, 0.036, 0.004, 1));
  }, -0.10);
  // Hand brake beside the selector, cup holders, armrest box
  k.use(LEATHER).tube([[-0.058, hc + 0.000, zs - 0.33], [-0.058, hc + 0.040, zs - 0.20], [-0.058, hc + 0.060, zs - 0.12]], 0.0145, 10, { smooth: 6 });
  k.use(CHROME).cyl(0.007, 0.014, -0.058, hc + 0.064, zs - 0.108, 'z', 10);
  k.use(DARK);
  for (const z of [zs - 0.19, zs - 0.275]) {
    k.at(0.046, hc - 0.012, z, () => k.lathe([[0.036, 0.018], [0.033, 0.020], [0.031, -0.05], [0, -0.05]], 20), -Math.PI / 2);
  }
  k.use(SOFT).at(0, fl + 0.375, zd - 0.80, () => k.pillow(0.225, 0.090, 0.30, 0.030, 2));
  k.use(STITCH);
  for (const s of [-1, 1]) k.tube([[s * 0.088, fl + 0.4195, zd - 0.92], [s * 0.088, fl + 0.4195, zd - 0.68]], 0.0011, 4);

  }

  // =================================================== Seats =======================================================
  const seat = (x: number, z: number): void => {
    const cy = fl + 0.33;
    k.use(CLOTH);
    k.at(x, cy, z + 0.14, () => k.pillow(0.50, 0.15, 0.50, 0.055, 3, (q) => { q[1] += 0.030 * smooth(0.14, 0.24, Math.abs(q[0])) * smooth(-0.02, 0.05, q[1]); }), -0.08);
    k.use(INSERT);
    k.at(x, cy + 0.016, z + 0.15, () => { k.pillow(0.28, 0.14, 0.46, 0.04, 2); if (A) amarokSeatSeams(k, false); }, -0.08);
    k.use(CLOTH);
    k.at(x, cy + 0.36, z - 0.135, () => {
      k.pillow(0.485, 0.62, 0.14, 0.055, 3, (q) => {
        q[2] += 0.045 * smooth(0.13, 0.23, Math.abs(q[0])) * smooth(0.0, 0.05, q[2]) * smooth(0.28, 0.1, q[1]);
        q[0] *= 1 - 0.16 * smooth(0.02, 0.31, q[1]);
      });
      k.use(INSERT).at(0, -0.02, 0.012, () => k.pillow(0.265, 0.52, 0.135, 0.04, 2));
      if (A) amarokSeatSeams(k, true);
      k.use(STITCH);
      for (const s of [-1, 1]) k.tube([[s * 0.136, -0.24, 0.080], [s * 0.136, 0.0, 0.083], [s * 0.130, 0.23, 0.076]], 0.0022, 4);
      k.use(SATIN);
      for (const s of [-0.05, 0.05]) k.cyl(0.006, 0.10, s, 0.33, 0, 'y', 8);
      k.use(CLOTH).at(0, 0.425, 0.012, () => k.pillow(0.27, 0.175, 0.11, 0.045, 3));
    }, -0.24);
    k.use(DARK).box(0.42, 0.16, 0.44, x, fl + 0.13, z + 0.08, 0.02);
  };
  for (const s of [-1, 1]) seat(s * 0.385, T.doorSplit + 0.040);
  k.use(CLOTH);
  k.at(0, fl + 0.33, zb + 0.36, () => k.pillow(1.36, 0.15, 0.48, 0.05, 2), -0.05);
  k.at(0, fl + 0.64, zb + 0.10, () => k.pillow(1.34, 0.58, 0.14, 0.05, 2), -0.12);
  k.use(INSERT);
  for (const x of [-0.42, 0.42]) {
    k.at(x, fl + 0.63, zb + 0.112, () => k.pillow(0.34, 0.50, 0.14, 0.04, 2), -0.12);
    k.at(x, fl + 0.345, zb + 0.37, () => k.pillow(0.34, 0.14, 0.44, 0.04, 2), -0.05);
  }
  k.use(CLOTH);
  for (const x of [-0.42, 0, 0.42]) k.at(x, fl + 0.985, zb + 0.075, () => k.pillow(0.25, x ? 0.14 : 0.09, 0.09, 0.035, 2));

  // --- Rear-view mirror ---
  const m = pointOn(T.glassFront, 0, T.roofH - 0.115);
  k.use(PLASTIC_DARK);
  k.tube([[0, m[1] + 0.045, m[2] - 0.030], [0, m[1] + 0.018, m[2] - 0.055], [0, m[1] - 0.004, m[2] - 0.085]], 0.009, 8, { smooth: 6 });
  k.at(0, m[1] + 0.034, m[2] - 0.026, () => k.pillow(0.085, 0.050, 0.030, 0.012, 1), -0.8);
  k.at(0, m[1] - 0.014, m[2] - 0.098, () => {
    k.pillow(0.246, 0.066, 0.026, 0.012, 1, (q) => { q[1] *= 1 - 0.18 * smooth(0.06, 0.123, Math.abs(q[0])); });
    k.use({ color: 0xaab4bd, rough: 0.05, metal: 1, dirt: 0 });
    const f: Surface = (u, v, o) => { o[0] = u; o[1] = v; o[2] = -0.0136; };
    k.panel(f, rounded([[-0.113, -0.024, 0.014], [0.113, -0.024, 0.014], [0.113, 0.024, 0.014], [-0.113, 0.024, 0.014]], 4), { du: 0.3, dv: 0.3, r: 0, depth: 0, out: BACK });
  }, 0.10, -0.28);

  // The footwells are dark; daylight comes from the glass above the waist line
  for (let i = 0, n = cabin.count; i < n; i++) {
    const h = cabin.pos[i * 3 + 1] + cg;
    const f = lerp(0.60, 1, smooth(fl + 0.05, hd - 0.02, h));
    cabin.prm[i * 4 + 3] *= f;
  }
  k.occ = 1;

  steeringWheel(k, wheel, T, cg, { SOFT, LINER, LEATHER, HARD, DARK, STITCH, TRIM, LEGEND });
}

/** Built round its own hub, the spokes in the x-y plane, the driver looking along +z. */
function steeringWheel(k: Kit, sink: Sink, T: TruckShape, cg: number, C: Record<'SOFT' | 'LINER' | 'LEATHER' | 'HARD' | 'DARK' | 'STITCH' | 'TRIM' | 'LEGEND', Look>): void {
  const R = T.isRanger;
  const r = 0.188;
  const A = T.id === 'amarok';
  k.occ = 1;
  const rim = (a: number): V3 => {
    let x = Math.cos(a) * r;
    let y = Math.sin(a) * r;
    if (!R) y = Math.max(y, (A ? -0.174 : -0.158) - 0.004 * Math.cos(x * 12)); // flat bottom
    return [x, y, 0];
  };
  k.push(new THREE.Matrix4().makeTranslation(0, cg, 0), () => {
    k.to(sink, C.LEATHER);
    const N = 56;
    const S = 12;
    const base = sink.count;
    // The rim swells into thumb rests at ten to two
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      const p = rim(a);
      const l = Math.hypot(p[0], p[1]);
      const ux = p[0] / l;
      const uy = p[1] / l;
      const g = Math.exp(-(((Math.abs(Math.atan2(uy, Math.abs(ux))) - 0.42) / 0.20) ** 2)) * (uy > 0 ? 1 : 0.1);
      const rr = 0.0152 + 0.0032 * g;
      for (let j = 0; j < S; j++) {
        const t = (j / S) * Math.PI * 2;
        const c = Math.cos(t);
        const s = Math.sin(t);
        k.vert(p[0] + ux * c * rr, p[1] + uy * c * rr, s * rr * 1.12, ux * c, uy * c, s);
      }
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < S; j++) {
      const a = base + i * S + j;
      const b = base + ((i + 1) % N) * S + j;
      const j1 = j === S - 1 ? 1 - S : 1;
      k.quad(a, b, b + j1, a + j1);
    }
    // Sewn seams where the leather ends, and a centre mark to read the lock by
    k.use(C.STITCH);
    for (const a of [Math.PI / 2 - 0.055, Math.PI / 2 + 0.055, 0.12, Math.PI - 0.12]) {
      const p = rim(a);
      const l = Math.hypot(p[0], p[1]);
      k.at(p[0], p[1], 0, () => k.tube(Array.from({ length: 12 }, (_, i): V3 => [Math.cos((i / 12) * 6.2832) * 0.0162, 0, Math.sin((i / 12) * 6.2832) * 0.0178]), 0.0011, 4, { closed: true }), 0, 0, Math.atan2(p[1] / l, p[0] / l));
    }
    if (A) { amarokWheel(k, C); return; }
    // Airbag cover
    k.use(C.DARK);
    k.at(0, -0.006, 0.010, () => k.pillow(R ? 0.150 : 0.128, R ? 0.112 : 0.118, 0.052, 0.026, 3, (q) => {
      const t = q[1] / 0.064;
      q[0] *= R ? 1 - 0.16 * smooth(0, -1, t) : 1 - 0.05 * Math.abs(t);
      q[2] -= 0.008 * (1 - (q[0] / 0.075) ** 2) * smooth(0, -0.026, q[2]);
    }));
    // Spokes with a satin blade and the key pods
    for (const s of [-1, 1]) {
      k.use(C.HARD);
      k.at(s * 0.118, 0.004, 0.012, () => k.pillow(0.130, R ? 0.052 : 0.046, 0.024, 0.010, 1, (q) => { q[1] *= 1 - 0.22 * smooth(0, 0.065, s * q[0]); }));
      k.use(C.TRIM);
      k.at(s * 0.128, -0.026, 0.006, () => k.pillow(0.104, 0.009, 0.018, 0.004, 1), 0, 0, s * 0.10);
      k.use(C.DARK);
      k.at(s * 0.108, 0.006, -0.0022, () => k.pillow(0.060, 0.034, 0.010, 0.004, 1));
      for (const [bx, by, bw, bh] of [[-0.016, 0.0075, 0.018, 0.010], [-0.016, -0.0075, 0.018, 0.010], [0.004, 0, 0.014, 0.022], [0.021, 0, 0.012, 0.022]]) {
        k.use(C.LEATHER).box(bw, bh, 0.005, s * 0.108 + s * bx, 0.006 + by, -0.0082, 0.002);
        k.use(C.LEGEND).box(bw * 0.4, 0.0016, 0.0006, s * 0.108 + s * bx, 0.006 + by, -0.0108, 0.0003);
      }
    }
    if (R) {
      // Two lower spokes
      for (const s of [-1, 1]) {
        k.use(C.TRIM).at(s * 0.046, -0.112, 0.008, () => k.pillow(0.026, 0.115, 0.018, 0.008, 1), 0, 0, s * 0.30);
        k.use(C.DARK).at(s * 0.034, -0.112, 0.010, () => k.pillow(0.012, 0.110, 0.018, 0.005, 1), 0, 0, s * 0.30);
      }
      // Oval badge
      const oval = (rx: number, ry: number): V3[] => Array.from({ length: 28 }, (_, i): V3 => [Math.cos((i / 28) * 6.2832) * rx, Math.sin((i / 28) * 6.2832) * ry, 0]);
      k.at(0, 0.004, -0.0232, () => {
        k.use(CHROME).tube(oval(0.0315, 0.0128), 0.0019, 6, { closed: true });
        k.use({ color: 0x173f96, rough: 0.25, metal: 0.2, dirt: 0 });
        k.patch(28, 1, (u, v, o) => { const a = u * 6.2832; o[0] = Math.cos(a) * 0.0315 * v; o[1] = Math.sin(a) * 0.0128 * v; o[2] = 0.0002; }, BACK, undefined, undefined, [0.02, 1]);
        k.use(CHROME).tube([[0.017, -0.003, -0.0008], [0.008, 0.004, -0.0008], [0.001, -0.003, -0.0008], [-0.008, 0.003, -0.0008], [-0.018, -0.002, -0.0008]], 0.0011, 5, { smooth: 14 });
      });
    } else if (T.id === 'hilux' || T.id === 'rubicon') {
      const J = T.id === 'rubicon';
      k.use(J ? C.HARD : C.TRIM).at(0, -0.114, 0.008, () => k.pillow(0.056, 0.100, 0.020, 0.008, 1, (q) => { q[0] *= 1 + 0.16 * smooth(0, 0.05, q[1]); }));
      k.at(0, 0.004, -0.0236, () => {
        k.use(CHROME);
        if (J) {
          // Seven slots between two round lamps
          for (let i = -3; i <= 3; i++) k.box(0.0026, 0.017, 0.0016, i * 0.0052, 0, 0, 0.0006);
          for (const s of [-1, 1]) k.cyl(0.0052, 0.0016, s * 0.0245, 0.002, 0, 'z', 16);
          return;
        }
        const oval = (rx: number, ry: number, y: number, r: number): void => k.tube(Array.from({ length: 24 }, (_, i): V3 => [Math.cos((i / 24) * 6.2832) * rx, y + Math.sin((i / 24) * 6.2832) * ry, 0]), r, 5, { closed: true });
        oval(0.0270, 0.0178, 0, 0.0019);
        oval(0.0080, 0.0165, 0.0003, 0.0016);
        oval(0.0190, 0.0064, 0.0096, 0.0016);
      });
    } else if (T.id === 'l200') {
      k.use(C.TRIM).at(0, -0.114, 0.008, () => k.pillow(0.060, 0.100, 0.020, 0.008, 1, (q) => { q[0] *= 1 - 0.18 * smooth(0, 0.05, q[1]); }));
      // Three diamonds
      k.at(0, 0.000, -0.0236, () => {
        k.use(CHROME);
        for (const t of [0, 2.0944, -2.0944]) k.patch(1, 1, (u, v, o) => {
          const a = 0.0118;
          const p = u * a, q = v * a;
          const x = (p - q) * 0.5, y = (p + q) * 0.866;
          o[0] = x * Math.cos(t) - y * Math.sin(t);
          o[1] = x * Math.sin(t) + y * Math.cos(t);
          o[2] = 0;
        }, BACK);
      });
    } else {
      k.use(C.TRIM).at(0, -0.114, 0.008, () => k.pillow(0.050, 0.100, 0.020, 0.008, 1, (q) => { q[0] *= 1 + 0.20 * smooth(0, 0.05, q[1]); }));
      // Round badge with the two letters, or a plain S
      k.at(0, 0.004, -0.0232, () => {
        const c = Array.from({ length: 28 }, (_, i): V3 => [Math.cos((i / 28) * 6.2832) * 0.0225, Math.sin((i / 28) * 6.2832) * 0.0225, 0]);
        if (T.id === 'jimny') {
          k.use(CHROME).tube([[-0.016, 0.011, 0], [0.001, 0.021, 0], [0.016, 0.012, 0], [-0.016, -0.012, 0], [-0.001, -0.021, 0], [0.016, -0.011, 0]], 0.0024, 5);
          return;
        }
        k.use(CHROME).tube(c, 0.0019, 6, { closed: true });
        k.tube([[-0.0085, 0.0195, 0], [0, 0.0045, 0], [0.0085, 0.0195, 0]], 0.0013, 5);
        k.tube([[-0.0205, 0.0075, 0], [-0.0088, -0.0185, 0], [0, -0.0030, 0], [0.0088, -0.0185, 0], [0.0205, 0.0075, 0]], 0.0013, 5);
      });
    }
  });
}
