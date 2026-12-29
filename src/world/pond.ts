import * as THREE from 'three';
import { smooth } from './trailCourse';

interface Pond { x: number; z: number; r: number; level: number; depth: number; tx: number; tz: number; long: number }

/**
 * Surface of a pool. It is level in the middle, never stands higher above the ground than the pool is deep, and its rim
 * runs into the ground, so no edge hangs in the air where the land falls away.
 */
export function pondSurface(p: Pond, top: (x: number, z: number) => number, flow = false): THREE.BufferGeometry {
  const g = new THREE.RingGeometry(0.01, p.r * 1.35, 44, Math.min(26, Math.ceil(p.r * p.long * 0.7)))
    .rotateX(-Math.PI / 2).scale(p.long, 1, 1).rotateY(-Math.atan2(p.tz, p.tx)).translate(p.x, p.level, p.z);
  const n = g.attributes.position as THREE.BufferAttribute, f = new Float32Array(n.count * 4);
  for (let i = 0; i < n.count; i++) {
    const x = n.getX(i), z = n.getZ(i), dx = x - p.x, dz = z - p.z, ground = top(x, z);
    const out = Math.hypot((dx * p.tx + dz * p.tz) / p.long, -dx * p.tz + dz * p.tx) / (p.r * 1.35), rim = smooth(0.72, 0.99, out);
    n.setY(i, Math.min(p.level, ground + (p.depth + 0.16) * (1 - rim) - 0.06 * rim));
    f.set([dx, dz, n.getY(i) - ground, -1], i * 4);
  }
  if (flow) g.setAttribute('aFlow', new THREE.BufferAttribute(f, 4));
  else g.computeVertexNormals();
  return g;
}
