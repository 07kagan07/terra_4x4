import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { VEHICLE_SPECS, type VehicleId } from '../vehicles/specs';
import { truckShape } from '../vehicles/truckShape';

let shape: THREE.BufferGeometry | null = null;
let rubber: THREE.MeshStandardMaterial | null = null;

/** A bath duck 34 cm long, beak at +z, standing on y = 0 */
function build(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], add = (g: THREE.BufferGeometry, hex: number): void => {
    const q = g.index ? g.toNonIndexed() : g, c = new THREE.Color(hex), n = q.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    q.setAttribute('color', new THREE.BufferAttribute(a, 3));
    q.deleteAttribute('uv');
    parts.push(q);
  };
  const body = new THREE.SphereGeometry(1, 28, 20), p = body.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), tail = Math.max(0, -z - 0.45) ** 1.6;
    // Flat underneath, the tail points up
    p.setXYZ(i, x * 0.125 * (1 - tail * 0.7), Math.max(0, 0.1 + y * 0.1 + tail * 0.15), z * 0.165);
  }
  body.computeVertexNormals();
  add(body, 0xf6c21a);
  add(new THREE.SphereGeometry(0.083, 24, 18).translate(0, 0.262, 0.075), 0xf6c21a);
  for (const e of [-1, 1]) {
    add(new THREE.SphereGeometry(1, 16, 12).scale(0.028, 0.05, 0.085).rotateY(e * 0.12).rotateX(-0.25).translate(e * 0.118, 0.125, -0.015), 0xe9ae0e);
    add(new THREE.SphereGeometry(0.0155, 12, 10).translate(e * 0.043, 0.285, 0.139), 0x15130f);
    add(new THREE.SphereGeometry(0.005, 8, 6).translate(e * 0.0405, 0.2905, 0.1535), 0xffffff);
  }
  add(new THREE.SphereGeometry(1, 16, 10).scale(0.045, 0.0125, 0.05).rotateX(-0.12).translate(0, 0.253, 0.163), 0xee6a1c);
  add(new THREE.SphereGeometry(1, 16, 10).scale(0.036, 0.009, 0.036).rotateX(0.18).translate(0, 0.236, 0.156), 0xcf5411);
  return mergeGeometries(parts, false)!;
}

/** Sits on the roof of whoever fell over last */
export class Duck {
  readonly mesh: THREE.Mesh;
  private sway = 0;
  private speed = 0;
  private readonly floor: number;
  constructor(body: THREE.Group, vehicle: VehicleId) {
    shape ??= build();
    shape.userData.shared = true;
    rubber ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0 });
    rubber.userData.shared = true;
    this.mesh = new THREE.Mesh(shape, rubber);
    this.mesh.castShadow = true;
    const s = VEHICLE_SPECS[vehicle], T = truckShape(s), at = new Float64Array(3) as unknown as Parameters<typeof T.roof>[2], z = (T.zA(T.roofH) + T.zC(T.roofH)) / 2 + 0.25;
    T.roof(0, z, at);
    this.floor = (at as unknown as number[])[1] - s.cgHeight - 0.004;
    this.mesh.position.set(0, this.floor, z);
    body.add(this.mesh);
  }
  /** Wobbles after a knock */
  update(dt: number, knock: number): void {
    // A basket or a tent on the roof lifts it, see truckDress
    this.mesh.position.y = this.floor + ((this.mesh.parent?.userData.roofTop as number | undefined) ?? 0);
    this.speed += knock * 0.5 - (this.sway * 160 + this.speed * 5) * dt;
    this.speed = Math.max(-6, Math.min(6, this.speed));
    this.sway = Math.max(-0.35, Math.min(0.35, this.sway + this.speed * dt));
    this.mesh.rotation.set(this.sway * 0.4, 0, this.sway);
  }
  dispose(): void { this.mesh.removeFromParent(); }
}
