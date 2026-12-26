import * as THREE from 'three';
import type { GameWorld } from '../world/worldTypes';

export interface CableRenderRequest {
  id: string;
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  restLength: number;
  tensionRatio: number;
}

const POOL_SIZE = 10;
const SEGMENTS = 16;
const RING_COUNT = SEGMENTS + 1;
const SIDES = 4;
const VERT_COUNT = RING_COUNT * SIDES;
const ROPE_RADIUS = 0.012;
const GROUND_CLEARANCE_M = 0.045;

interface CableSlot {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  positions: Float32Array;
  shackleStart: THREE.Mesh;
  shackleEnd: THREE.Mesh;
}

export class WinchCableVisualManager {
  private readonly slots: CableSlot[] = [];
  private readonly sharedShackleGeo: THREE.TorusGeometry;
  private readonly sharedShackleMat: THREE.MeshStandardMaterial;

  // Pre-allocated curve & frame scratch buffers (zero per-frame allocations)
  private readonly ptsX = new Float32Array(RING_COUNT);
  private readonly ptsY = new Float32Array(RING_COUNT);
  private readonly ptsZ = new Float32Array(RING_COUNT);
  private readonly _tan = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _up = new THREE.Vector3();
  private readonly _worldUp = new THREE.Vector3(0, 1, 0);
  private readonly _altUp = new THREE.Vector3(1, 0, 0);
  private readonly _zAxis = new THREE.Vector3(0, 0, 1);

  private readonly _colorLow = new THREE.Color('#cbd5e1');
  private readonly _colorMid = new THREE.Color('#f59e0b');
  private readonly _colorHigh = new THREE.Color('#ef4444');
  private readonly _colorEmissive = new THREE.Color('#ef4444');

  constructor(
    private readonly scene: THREE.Scene,
    private world: GameWorld
  ) {
    this.sharedShackleGeo = new THREE.TorusGeometry(0.048, 0.014, 6, 10);
    this.sharedShackleMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.42,
      metalness: 0.88
    });

    const indices = new Uint16Array(SEGMENTS * SIDES * 6);
    let ptr = 0;
    for (let i = 0; i < SEGMENTS; i++) {
      const r0 = i * SIDES;
      const r1 = (i + 1) * SIDES;
      for (let s = 0; s < SIDES; s++) {
        const sn = (s + 1) % SIDES;
        const a = r0 + s;
        const b = r0 + sn;
        const c = r1 + sn;
        const d = r1 + s;
        indices[ptr++] = a;
        indices[ptr++] = b;
        indices[ptr++] = c;
        indices[ptr++] = a;
        indices[ptr++] = c;
        indices[ptr++] = d;
      }
    }
    const sharedIndexAttr = new THREE.BufferAttribute(indices, 1);

    for (let i = 0; i < POOL_SIZE; i++) {
      const positions = new Float32Array(VERT_COUNT * 3);
      const normals = new Float32Array(VERT_COUNT * 3);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      geometry.setIndex(sharedIndexAttr);

      const material = new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        roughness: 0.36,
        metalness: 0.85,
        emissive: 0x000000,
        emissiveIntensity: 0
      });

      const mesh = new THREE.Mesh(geometry, material);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      this.scene.add(mesh);

      const shackleStart = new THREE.Mesh(this.sharedShackleGeo, this.sharedShackleMat);
      shackleStart.visible = false;
      shackleStart.frustumCulled = false;
      this.scene.add(shackleStart);

      const shackleEnd = new THREE.Mesh(this.sharedShackleGeo, this.sharedShackleMat);
      shackleEnd.visible = false;
      shackleEnd.frustumCulled = false;
      this.scene.add(shackleEnd);

      this.slots.push({
        mesh,
        geometry,
        material,
        positions,
        shackleStart,
        shackleEnd
      });
    }
  }

  setWorld(world: GameWorld): void {
    this.world = world;
  }

  update(requests: ReadonlyArray<CableRenderRequest>): void {
    const count = Math.min(POOL_SIZE, requests.length);

    for (let s = 0; s < count; s++) {
      const req = requests[s];
      const slot = this.slots[s];
      const sx = req.startPos.x;
      const sy = req.startPos.y;
      const sz = req.startPos.z;
      const ex = req.endPos.x;
      const ey = req.endPos.y;
      const ez = req.endPos.z;

      const dx = ex - sx;
      const dy = ey - sy;
      const dz = ez - sz;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 0.05) {
        slot.mesh.visible = false;
        slot.shackleStart.visible = false;
        slot.shackleEnd.visible = false;
        continue;
      }

      const tRatio = Math.max(0, Math.min(1, req.tensionRatio));
      const slack = Math.max(0, req.restLength - dist);
      const sag = Math.min(1.4, slack * 0.48 + (1 - tRatio) * Math.min(0.28, dist * 0.018));

      const px = this.ptsX;
      const py = this.ptsY;
      const pz = this.ptsZ;
      for (let i = 0; i <= SEGMENTS; i++) {
        const t = i / SEGMENTS;
        const x = sx + dx * t;
        const z = sz + dz * t;
        let y = sy + dy * t - 4 * t * (1 - t) * sag;
        const groundY = this.world.sampleGround(x, z).height + GROUND_CLEARANCE_M;
        if (y < groundY) y = groundY;
        px[i] = x;
        py[i] = y;
        pz[i] = z;
      }

      // Build 4-sided 3D steel rope vertices along curve
      const pos = slot.positions;
      const rDiag = ROPE_RADIUS;
      for (let i = 0; i <= SEGMENTS; i++) {
        const i0 = i === 0 ? 0 : i - 1;
        const i1 = i === SEGMENTS ? SEGMENTS : i + 1;
        this._tan.set(px[i1] - px[i0], py[i1] - py[i0], pz[i1] - pz[i0]);
        const tLen = this._tan.length();
        if (tLen > 1e-5) {
          this._tan.divideScalar(tLen);
        } else {
          this._tan.set(0, 0, 1);
        }

        const refUp = Math.abs(this._tan.y) > 0.92 ? this._altUp : this._worldUp;
        this._right.crossVectors(refUp, this._tan).normalize();
        this._up.crossVectors(this._tan, this._right).normalize();

        const cx = px[i];
        const cy = py[i];
        const cz = pz[i];
        const rx = this._right.x * rDiag;
        const ry = this._right.y * rDiag;
        const rz = this._right.z * rDiag;
        const ux = this._up.x * rDiag;
        const uy = this._up.y * rDiag;
        const uz = this._up.z * rDiag;

        const base = i * SIDES * 3;
        // 4-sided cross section: +right, +up, -right, -up
        pos[base] = cx + rx;
        pos[base + 1] = cy + ry;
        pos[base + 2] = cz + rz;

        pos[base + 3] = cx + ux;
        pos[base + 4] = cy + uy;
        pos[base + 5] = cz + uz;

        pos[base + 6] = cx - rx;
        pos[base + 7] = cy - ry;
        pos[base + 8] = cz - rz;

        pos[base + 9] = cx - ux;
        pos[base + 10] = cy - uy;
        pos[base + 11] = cz - uz;
      }

      slot.geometry.attributes.position.needsUpdate = true;
      slot.geometry.computeVertexNormals();

      // Tension color shift: #cbd5e1 -> #f59e0b -> #ef4444 + red emissive above 0.65
      const mat = slot.material;
      if (tRatio < 0.5) {
        mat.color.lerpColors(this._colorLow, this._colorMid, tRatio * 2);
      } else {
        mat.color.lerpColors(this._colorMid, this._colorHigh, (tRatio - 0.5) * 2);
      }
      if (tRatio > 0.65) {
        mat.emissive.copy(this._colorEmissive);
        mat.emissiveIntensity = ((tRatio - 0.65) / 0.35) * 0.85;
      } else {
        mat.emissiveIntensity = 0;
      }

      // Position & orient twin forged D-shackles along start & end tangents
      this._tan.set(px[1] - px[0], py[1] - py[0], pz[1] - pz[0]);
      if (this._tan.lengthSq() > 1e-8) {
        this._tan.normalize();
        slot.shackleStart.position.set(px[0], py[0], pz[0]);
        slot.shackleStart.quaternion.setFromUnitVectors(this._zAxis, this._tan);
        slot.shackleStart.visible = true;
      } else {
        slot.shackleStart.visible = false;
      }

      this._tan.set(px[SEGMENTS] - px[SEGMENTS - 1], py[SEGMENTS] - py[SEGMENTS - 1], pz[SEGMENTS] - pz[SEGMENTS - 1]);
      if (this._tan.lengthSq() > 1e-8) {
        this._tan.normalize();
        slot.shackleEnd.position.set(px[SEGMENTS], py[SEGMENTS], pz[SEGMENTS]);
        slot.shackleEnd.quaternion.setFromUnitVectors(this._zAxis, this._tan);
        slot.shackleEnd.visible = true;
      } else {
        slot.shackleEnd.visible = false;
      }

      slot.mesh.visible = true;
    }

    // Hide unused pooled slots
    for (let s = count; s < POOL_SIZE; s++) {
      const slot = this.slots[s];
      slot.mesh.visible = false;
      slot.shackleStart.visible = false;
      slot.shackleEnd.visible = false;
    }
  }

  dispose(): void {
    for (let i = 0; i < this.slots.length; i++) {
      const slot = this.slots[i];
      this.scene.remove(slot.mesh);
      this.scene.remove(slot.shackleStart);
      this.scene.remove(slot.shackleEnd);
      slot.geometry.dispose();
      slot.material.dispose();
    }
    this.slots.length = 0;
    this.sharedShackleGeo.dispose();
    this.sharedShackleMat.dispose();
  }
}
