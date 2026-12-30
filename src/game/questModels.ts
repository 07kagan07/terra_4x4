import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PEOPLE_MATERIAL } from './people';

/** Things of the missions, built of simple parts in one vertex-coloured mesh each. Nose along +z, the ground at y = 0. */
class Kit {
  private readonly parts: THREE.BufferGeometry[] = [];
  put(g: THREE.BufferGeometry, hex: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): this {
    const c = new THREE.Color(hex), q = g.index ? g.toNonIndexed() : g, n = q.attributes.position.count, a = new Float32Array(n * 3);
    q.deleteAttribute('uv');
    q.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
    // A little uneven, so that large faces do not look like plastic
    const p = q.attributes.position;
    for (let i = 0; i < n; i++) { const t = 0.94 + 0.06 * Math.sin(p.getX(i) * 5.1 + p.getZ(i) * 3.7 + p.getY(i) * 7.3); a.set([c.r * t, c.g * t, c.b * t], i * 3); }
    q.setAttribute('color', new THREE.BufferAttribute(a, 3));
    this.parts.push(q);
    return this;
  }
  box(w: number, h: number, d: number, hex: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): this { return this.put(new THREE.BoxGeometry(w, h, d), hex, x, y, z, rx, ry, rz); }
  /** Lying across (along x) unless turned */
  rod(r: number, l: number, hex: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, n = 14): this { return this.put(new THREE.CylinderGeometry(r, r, l, n), hex, x, y, z, rx, ry, rz); }
  /** Side view [z, y] drawn out to a width, with a small bevel */
  side(pts: Array<[number, number]>, w: number, hex: number, bevel = 0.05): this {
    const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
    const g = new THREE.ExtrudeGeometry(s, { depth: w - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2, curveSegments: 6 });
    g.translate(0, 0, -(w - bevel * 2) / 2).rotateY(-Math.PI / 2);
    return this.put(g, hex);
  }
  wheel(x: number, z: number, r: number, w = 0.26): this { return this.rod(r, w, 0x1c1c1d, x, r, z, 0, 0, Math.PI / 2, 22).rod(r * 0.55, w + 0.02, 0xa9adb0, x, r, z, 0, 0, Math.PI / 2, 14).rod(r * 0.16, w + 0.06, 0x55595c, x, r, z, 0, 0, Math.PI / 2, 8); }
  mesh(): THREE.Mesh {
    const g = mergeGeometries(this.parts, false)!, m = new THREE.Mesh(g, PEOPLE_MATERIAL);
    for (const p of this.parts) p.dispose();
    m.castShadow = m.receiveShadow = true;
    return m;
  }
}
const GLASS = 0x1b2830, DARK = 0x26292b;

/** Village minibus, 6 m long */
export function minibus(paint = 0xe8b23a): THREE.Mesh {
  const k = new Kit();
  k.side([[-2.95, 0.5], [2.6, 0.5], [2.95, 0.62], [2.98, 1.15], [2.72, 1.42], [2.1, 2.36], [1.8, 2.46], [-2.8, 2.46], [-2.98, 2.3]], 2.04, paint, 0.07);
  k.side([[-2.99, 0.86], [2.99, 0.86], [2.99, 1.02], [-2.99, 1.02]], 2.07, 0xf3efe4, 0);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) k.box(0.02, 0.62, 0.92, GLASS, s * 1.03, 1.78, -2.2 + i * 1.04);
    k.box(0.02, 0.6, 0.62, GLASS, s * 1.03, 1.74, 1.86);
    k.box(0.03, 1.5, 0.02, DARK, s * 1.03, 1.35, 1.42).box(0.05, 0.05, 0.16, 0xc8c8c4, s * 1.05, 1.2, 1.25);
    k.box(0.12, 0.2, 0.09, DARK, s * 1.16, 1.62, 2.35);
    k.rod(0.12, 0.05, 0xf7f2dc, s * 0.72, 0.86, 2.97, Math.PI / 2).box(0.16, 0.3, 0.04, 0xb7201a, s * 0.88, 1.15, -2.98);
  }
  k.box(1.7, 0.86, 0.03, GLASS, 0, 1.9, 2.42, -0.58).box(1.6, 0.62, 0.02, GLASS, 0, 1.8, -2.98);
  k.box(1.9, 0.16, 0.14, 0x3b3e40, 0, 0.5, 2.98).box(1.9, 0.16, 0.14, 0x3b3e40, 0, 0.5, -2.98).box(0.9, 0.2, 0.03, DARK, 0, 0.86, 3);
  for (const x of [-0.7, 0.7]) k.box(0.05, 0.1, 3.6, 0x8a8d8e, x, 2.6, -0.6);
  for (let i = 0; i < 4; i++) k.box(1.5, 0.05, 0.05, 0x8a8d8e, 0, 2.62, -2.1 + i);
  k.box(0.9, 0.32, 0.7, 0x7a4a2c, -0.1, 2.8, -1.4).box(0.6, 0.26, 0.5, 0x2f5d8a, 0.2, 2.78, -0.4);
  for (const x of [-0.9, 0.9]) for (const z of [-1.9, 1.95]) k.wheel(x, z, 0.36);
  return k.mesh();
}

/** Old lorry with a bed of logs, 7.4 m */
export function lorry(): THREE.Mesh {
  const k = new Kit(), red = 0xa33a2a;
  k.box(0.9, 0.24, 7, DARK, 0, 0.78, -0.2);
  k.side([[1.3, 0.8], [3.55, 0.8], [3.62, 1.6], [3.35, 1.72], [2.75, 1.82], [2.45, 2.62], [1.4, 2.68], [1.3, 2.6]], 2.1, red, 0.08);
  k.box(1.76, 0.62, 0.03, GLASS, 0, 2.2, 2.66, -0.36);
  for (const s of [-1, 1]) {
    k.box(0.02, 0.55, 0.72, GLASS, s * 1.06, 2.2, 1.95).box(0.35, 0.5, 1.3, 0x7e2c20, s * 1.0, 1, 2.85).rod(0.15, 0.06, 0xf7f2dc, s * 0.72, 1.3, 3.64, Math.PI / 2).box(0.1, 0.28, 0.2, DARK, s * 1.22, 2.2, 2.6);
    k.box(0.08, 0.55, 4.5, 0x6d5136, s * 1.1, 1.4, -1.3);
    for (let i = 0; i < 4; i++) k.box(0.1, 1.3, 0.1, 0x3f4345, s * 1.12, 1.75, -3.2 + i * 1.3);
    k.wheel(s * 0.95, 2.85, 0.5, 0.3).wheel(s * 0.92, -1.6, 0.5, 0.42).wheel(s * 0.92, -2.75, 0.5, 0.42);
  }
  k.box(1.3, 0.5, 0.05, 0xc9c4b6, 0, 1.25, 3.64).box(2.2, 0.22, 0.16, 0x9a9d9f, 0, 0.75, 3.72).box(2.2, 0.12, 4.6, 0x5c4630, 0, 1.08, -1.3).box(2.1, 0.2, 0.16, 0x9a9d9f, 0, 0.72, -3.7);
  for (const [x, y] of [[-0.72, 1.42], [-0.24, 1.42], [0.24, 1.42], [0.72, 1.42], [-0.48, 1.84], [0, 1.84], [0.48, 1.84]]) k.rod(0.235, 4.7, 0x6b4a2f, x, y, -1.35, Math.PI / 2, 0, 0, 12).rod(0.22, 4.74, 0xc79a62, x, y, -1.35, Math.PI / 2, 0, 0, 12);
  return k.mesh();
}

/** A small wooden house on two log skids; the door looks to +z */
export function house(): THREE.Mesh {
  const k = new Kit(), W = 4.6, D = 3.8, H = 2.4;
  for (const x of [-1.6, 1.6]) k.rod(0.2, D + 1.2, 0x5d422b, x, 0.2, 0.1, Math.PI / 2);
  for (let i = 0; i < 4; i++) k.box(W, 0.12, 0.2, 0x6a4c32, 0, 0.44, -1.5 + i);
  for (let i = 0; i < 9; i++) for (const s of [-1, 1]) {
    const y = 0.62 + i * 0.26, c = i % 2 ? 0x8a6340 : 0x7d5838;
    k.rod(0.14, D + 0.3, c, s * W / 2, y, 0, Math.PI / 2, 0, 0, 8);
    if (s < 0) k.rod(0.14, W + 0.3, c, 0, y, -D / 2, 0, 0, Math.PI / 2, 8);
    else for (const [x, w] of (i < 7 ? [[-1.45, 1.7], [1.5, 1.6]] : [[0, W + 0.3]]) as Array<[number, number]>) k.rod(0.14, w, c, x, y, D / 2, 0, 0, Math.PI / 2, 8);
  }
  k.box(0.98, 1.86, 0.08, 0x3f6b5a, 0.05, 1.42, D / 2 + 0.05).box(0.07, 0.07, 0.07, 0xd8b24a, 0.4, 1.4, D / 2 + 0.12);
  for (const [x, z, r] of [[-1.5, D / 2 + 0.13, 0], [W / 2 + 0.13, 0, Math.PI / 2], [-W / 2 - 0.13, 0, Math.PI / 2]] as Array<[number, number, number]>) {
    k.box(0.96, 0.96, 0.06, 0xf0ead8, x, 1.75, z, 0, r).box(0.8, 0.8, 0.08, 0xf2c56a, x, 1.75, z, 0, r).box(0.05, 0.84, 0.1, 0xf0ead8, x, 1.75, z, 0, r).box(0.84, 0.05, 0.1, 0xf0ead8, x, 1.75, z, 0, r);
    k.box(r ? 0.18 : 0.9, 0.14, r ? 0.9 : 0.18, 0x7a4a2c, x * (r ? 1.03 : 1), 1.2, z * (r ? 1 : 1.03)).box(r ? 0.14 : 0.8, 0.12, r ? 0.8 : 0.14, 0xc9362c, x * (r ? 1.03 : 1), 1.32, z * (r ? 1 : 1.03));
  }
  // Gables and roof
  for (const z of [-D / 2, D / 2]) k.put(new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-W / 2, 0), new THREE.Vector2(W / 2, 0), new THREE.Vector2(0, 1.35)]), { depth: 0.12, bevelEnabled: false }), 0x7d5838, 0, H + 0.45, z - 0.06);
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) k.box(0.66, 0.07, D + 1, i % 2 ? 0x8d3b2a : 0x7f3425, s * (0.3 + i * 0.53), H + 1.83 - i * 0.312, 0, 0, 0, -s * 0.53);
  k.box(0.45, 1.3, 0.45, 0x8c8a84, 1.1, H + 1.7, -0.7).box(0.55, 0.12, 0.55, 0x6c6a66, 1.1, H + 2.38, -0.7);
  k.box(1.4, 0.4, 0.36, 0x7a5a3a, -1.4, 0.65, D / 2 + 0.6);
  return k.mesh();
}

/** Excavator: tracks and cab; the arm is a part of its own that swings around its foot */
export function digger(): { root: THREE.Group; arm: THREE.Group } {
  const k = new Kit(), Y = 0xe2a21c;
  for (const s of [-1, 1]) {
    k.side([[-1.7, 0.15], [-1.45, 0], [1.45, 0], [1.7, 0.15], [1.85, 0.42], [1.6, 0.78], [-1.6, 0.78], [-1.85, 0.42]], 0.5, 0x232425, 0.04);
    const p = (k as unknown as { parts: THREE.BufferGeometry[] }).parts; p[p.length - 1].translate(s * 0.95, 0, 0);
    for (let i = 0; i < 5; i++) k.rod(0.2, 0.53, 0x5a5d5f, s * 0.95, 0.38, -1.2 + i * 0.6, 0, 0, Math.PI / 2);
  }
  k.box(1.5, 0.3, 1.9, DARK, 0, 0.75, 0).rod(0.7, 0.24, 0x3b3e40, 0, 0.98, 0);
  k.box(2.3, 0.75, 2.4, Y, 0, 1.5, -0.45).box(2.32, 0.6, 0.7, 0x2f3234, 0, 1.45, -1.72).box(0.5, 0.5, 0.05, 0x1a1a1a, 0.6, 1.5, -2.08);
  k.box(1.02, 1.5, 1.4, Y, -0.6, 2.3, 0.3).box(0.9, 0.95, 0.03, GLASS, -0.6, 2.4, 1.01).box(0.03, 0.9, 1.1, GLASS, -1.12, 2.4, 0.3).box(0.03, 0.9, 1.1, GLASS, -0.08, 2.4, 0.3).box(1.12, 0.08, 1.5, 0xf3efe4, -0.6, 3.08, 0.3);
  k.rod(0.06, 0.8, 0x2a2a2a, 0.8, 2.2, -1).box(0.4, 0.3, 0.16, 0xf7f2dc, 0.7, 2, 0.8);
  const a = new Kit();
  a.side([[0, -0.15], [1.4, 1.5], [3.1, 1.75], [3.2, 1.4], [1.7, 1.05], [0.35, -0.25]], 0.36, Y, 0.03);
  a.side([[2.9, 1.8], [3.3, 1.65], [3.7, 0.1], [3.45, 0]], 0.28, Y, 0.03);
  a.side([[3.3, 0.15], [3.8, 0.2], [4.15, -0.4], [3.95, -0.85], [3.35, -0.75], [3.2, -0.3]], 0.9, 0x55585a, 0.03);
  for (let i = 0; i < 4; i++) a.box(0.09, 0.09, 0.24, 0x8d9092, -0.35 + i * 0.23, -0.82, 3.24);
  a.rod(0.07, 1.6, 0xb8bcbe, 0, 0.75, 1.35, 1);
  const root = new THREE.Group(), arm = new THREE.Group();
  arm.add(a.mesh());
  arm.position.set(0.3, 1.6, 0.7);
  root.add(k.mesh(), arm);
  return { root, arm };
}

/** Water wheel, 1.5 m in radius, standing on its rim; the axle lies along x and is the origin */
export function millWheel(): THREE.Mesh {
  const k = new Kit(), R = 1.5, N = 12;
  for (const x of [-0.42, 0.42]) {
    k.put(new THREE.TorusGeometry(R - 0.08, 0.08, 6, 36), 0x6b4a2f, x, 0, 0, 0, Math.PI / 2);
    for (let i = 0; i < 6; i++) k.box(0.1, R * 1.94, 0.13, 0x83603d, x, 0, 0, (i / 6) * Math.PI);
  }
  for (let i = 0; i < N; i++) { const a = (i / N) * Math.PI * 2; k.box(0.96, 0.05, 0.42, 0x9a7449, 0, Math.cos(a) * (R - 0.2), Math.sin(a) * (R - 0.2), a + 0.5 + Math.PI / 2); }
  k.rod(0.16, 1.3, 0x4a3420, 0, 0, 0, 0, 0, Math.PI / 2).rod(0.2, 0.14, 0x3d4043, -0.5, 0, 0, 0, 0, Math.PI / 2).rod(0.2, 0.14, 0x3d4043, 0.5, 0, 0, 0, 0, Math.PI / 2);
  return k.mesh();
}

/** Glass box with a baby wrapped in a blanket */
export function incubator(): THREE.Mesh {
  const k = new Kit();
  k.box(0.7, 0.3, 1.1, 0xdfe5e8, 0, 0.15, 0).box(0.72, 0.06, 1.12, 0x3c7fa6, 0, 0.3, 0).box(0.6, 0.06, 0.95, 0xf6f3ee, 0, 0.35, 0);
  k.rod(0.11, 0.42, 0xf2b7c1, 0, 0.44, -0.08, Math.PI / 2, 0, 0, 10).put(new THREE.SphereGeometry(0.095, 12, 8), 0xe2b193, 0, 0.45, 0.21).put(new THREE.SphereGeometry(0.1, 12, 6, 0, 6.3, 0, 1.4), 0xffffff, 0, 0.46, 0.22);
  for (const x of [-0.33, 0.33]) for (const z of [-0.52, 0.52]) k.box(0.03, 0.4, 0.03, 0xb9c2c6, x, 0.52, z);
  for (const x of [-0.33, 0.33]) k.box(0.03, 0.03, 1.07, 0xb9c2c6, x, 0.72, 0);
  for (const z of [-0.52, 0.52]) k.box(0.69, 0.03, 0.03, 0xb9c2c6, 0, 0.72, z);
  k.box(0.2, 0.14, 0.02, 0x46c36b, 0.18, 0.14, 0.56).box(0.08, 0.14, 0.02, 0xd8482a, -0.2, 0.14, 0.56);
  return k.mesh();
}
export function generator(): THREE.Mesh {
  const k = new Kit();
  k.box(0.75, 0.1, 1.15, DARK, 0, 0.05, 0).box(0.66, 0.45, 0.6, 0xd8482a, 0, 0.34, -0.2).rod(0.2, 0.42, 0x3b3f42, 0, 0.32, 0.34, Math.PI / 2).box(0.6, 0.2, 0.5, 0x2c2f31, 0, 0.66, -0.2).rod(0.045, 0.4, 0x777b7d, 0.26, 0.72, -0.42);
  for (const x of [-0.37, 0.37]) { k.box(0.04, 0.9, 0.04, 0xe2a21c, x, 0.5, -0.56).box(0.04, 0.9, 0.04, 0xe2a21c, x, 0.5, 0.56).box(0.04, 0.04, 1.16, 0xe2a21c, x, 0.95, 0); }
  return k.mesh();
}
/** White box with a red cross for the bed of a pickup */
export function cross(w: number, l: number): THREE.Mesh {
  const k = new Kit();
  k.side([[-l / 2, 0], [l / 2, 0], [l / 2 - 0.08, 0.95], [-l / 2, 0.95]], w, 0xf4f3ee, 0.05);
  for (const s of [-1, 1]) { k.box(0.02, 0.5, 0.16, 0xc4201c, s * (w / 2 + 0.005), 0.5, 0).box(0.02, 0.16, 0.5, 0xc4201c, s * (w / 2 + 0.005), 0.5, 0); k.box(0.02, 0.08, l, 0xc4201c, s * (w / 2 + 0.005), 0.12, 0); }
  k.box(0.5, 0.16, 0.02, 0xc4201c, 0, 0.5, -l / 2 - 0.05).box(0.16, 0.5, 0.02, 0xc4201c, 0, 0.5, -l / 2 - 0.05).box(0.7, 0.12, 0.2, 0x2d6fd0, 0, 1.02, l / 2 - 0.3);
  return k.mesh();
}
/** Long table for a feast, with a cloth, food and tea */
export function table(l = 5): THREE.Mesh {
  const k = new Kit();
  k.box(1.05, 0.05, l, 0xf4efe2, 0, 0.78, 0).box(1.08, 0.18, l + 0.03, 0xc9362c, 0, 0.68, 0).box(0.35, 0.05, l, 0xc9362c, 0, 0.785, 0);
  for (const x of [-0.42, 0.42]) for (const z of [-l / 2 + 0.3, l / 2 - 0.3]) k.box(0.08, 0.72, 0.08, 0x6b4a2f, x, 0.36, z);
  for (let i = 0; i * 0.62 < l - 0.6; i++) {
    const z = -l / 2 + 0.45 + i * 0.62;
    for (const x of [-0.36, 0.36]) k.rod(0.11, 0.02, 0xffffff, x, 0.82, z).rod(0.03, 0.09, 0xa8441c, x * 0.55, 0.85, z + 0.16, 0, 0, 0, 8);
    k.rod(0.14, 0.09, [0xd9a441, 0x5f8f3e, 0xb5482c, 0xe6d3a2][i % 4], 0, 0.85, z, 0, 0, 0, 16);
  }
  for (const x of [-0.95, 0.95]) k.box(0.32, 0.05, l, 0x7a5a3a, x, 0.45, 0).box(0.06, 0.44, 0.3, 0x5d422b, x, 0.22, -l / 2 + 0.4).box(0.06, 0.44, 0.3, 0x5d422b, x, 0.22, l / 2 - 0.4);
  return k.mesh();
}
/** Wooden wedge under a wheel, cones and shovels of a road crew */
export function roadworks(): THREE.Mesh {
  const k = new Kit();
  for (let i = 0; i < 5; i++) k.put(new THREE.ConeGeometry(0.19, 0.6, 12), 0xe2571c, (i - 2) * 1.1, 0.32, 0).rod(0.13, 0.1, 0xffffff, (i - 2) * 1.1, 0.34, 0).box(0.42, 0.04, 0.42, 0x222222, (i - 2) * 1.1, 0.02, 0);
  k.box(0.9, 0.5, 1.3, 0x3f6b3a, 2.6, 0.5, 1.4).rod(0.25, 0.1, 0x1c1c1d, 2.6, 0.25, 2.2, 0, 0, Math.PI / 2);
  for (const x of [-0.4, 0]) k.rod(0.02, 1.3, 0x8a6a45, 2.6 + x, 0.9, 1.4, 0.4).box(0.2, 0.28, 0.03, 0x9a9d9f, 2.6 + x, 0.42, 1.1, 0.4);
  return k.mesh();
}
