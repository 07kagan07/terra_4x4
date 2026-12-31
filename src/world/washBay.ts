import * as THREE from 'three';
import { weatherSurface } from '../render/atmosphere';
import { canvas, FONT, Heap, plaster, steps, texture, type ShopSolid } from './autoShop';

/** Inside: from side to side and along the truck */
export const WASH = { half: 2.55, long: 4.1 };
const X = WASH.half, Z = WASH.long, TOP = 3.95, BLUE = 0x1668b0, STEEL = 0xb9c2c8;

/**
 * Self-service car wash beside the workshop: concrete with a drain, glass walls left and right, a sign at both ends and
 * an arch with nozzles that runs along the truck. Open above, so that the camera behind the truck sees it. Local frame:
 * origin in the middle of the floor, way in from +z, way out at -z. Five draw calls, one more while the water is on.
 */
export class WashBay {
  readonly root = new THREE.Group();
  readonly solids: ShopSolid[] = [-1, 1].map((e) => ({ x: e * (X + 0.1), z: 0, hx: 0.1, hz: Z, h: 3 }));
  /** Nozzles in the frame of the arch: position, then the way the water goes */
  readonly nozzles: ReadonlyArray<readonly [number, number, number, number]>;
  private readonly arch: THREE.Mesh;
  /** Fans of water at the nozzles */
  private readonly fans: THREE.Mesh;
  private readonly streaks = this.water();
  private readonly trash: Array<{ dispose(): void }> = [];

  constructor() {
    const grime = plaster(), sign = this.sign(), wall = weatherSurface(new THREE.MeshStandardMaterial({ map: grime, vertexColors: true, roughness: 0.6, metalness: 0.05 }));
    const board = new THREE.MeshStandardMaterial({ map: sign, roughness: 0.5, emissive: 0xffffff, emissiveMap: sign, emissiveIntensity: 0.4 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x9fd0e6, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.24, depthWrite: false, side: THREE.DoubleSide });
    this.trash.push(grime, sign, wall, board, glass);
    const O = new Heap(), tone = new THREE.Color();
    // Floor: light at the edge, dark and wet towards the drain
    O.sheet(steps(-X - 0.35, X + 0.35, 0.5), steps(-Z - 0.5, Z + 0.5, 0.5), (x, z) => [x, 0.032, z], [0, 1, 0], (x, _y, z) => tone.setHex(0x8d9092).multiplyScalar(0.45 + 0.5 * Math.min(1, Math.abs(x) / X) + 0.12 * Math.min(1, Math.abs(z) / Z)));
    O.box(0.34, 0.012, Z * 2 - 0.6, 0, 0.032, 0, 0x2a2d30);
    for (let z = -Z + 0.4; z < Z - 0.3; z += 0.09) O.box(0.3, 0.012, 0.035, 0, 0.042, z, 0x6d757b);
    for (const e of [-1, 1]) {
      const x = e * (X + 0.1);
      O.box(0.2, 0.95, Z * 2, x, 0, 0, 0xe9edef).box(0.215, 0.16, Z * 2 + 0.01, x, 0.72, 0, BLUE).box(0.24, 0.05, Z * 2 + 0.04, x, 0.95, 0, STEEL);
      for (const z of [-Z, -Z / 3, Z / 3, Z]) O.box(0.1, Math.abs(z) === Z ? 0.1 : 2.05, 0.1, x, 1, z, STEEL);
      O.box(0.09, 0.08, Z * 2, x, 3, 0, STEEL);
      for (const z of [-Z, Z]) O.box(0.18, TOP, 0.18, x, 0, z, BLUE);
      // Yellow guide for the wheels
      O.box(0.1, 0.1, Z * 2 - 0.4, e * (X - 0.35), 0.03, 0, 0xe0a81c);
    }
    for (const z of [-Z, Z]) O.box(X * 2 + 0.38, 0.62, 0.16, 0, TOP - 0.05, z, BLUE);
    // Coin box at the way in, and the hose with its lance on the wall
    O.box(0.42, 1.25, 0.32, X + 0.62, 0, Z - 0.1, 0x2b3238).box(0.3, 0.26, 0.02, X + 0.62, 0.82, Z + 0.065, 0x9fd0e6).box(0.12, 0.05, 0.02, X + 0.62, 0.62, Z + 0.065, 0xe0a81c);
    for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.283, b = ((i + 1) / 14) * 6.283; O.bar([X + 0.24, 1.55 + Math.sin(a) * 0.26, 1.2 + Math.cos(a) * 0.26], [X + 0.24, 1.55 + Math.sin(b) * 0.26, 1.2 + Math.cos(b) * 0.26], 0.022, 0x1b1d1f, 6); }

    const A = new Heap(), S = new Heap(), G = new Heap(), jets: Array<readonly [number, number, number, number]> = [], w = X - 0.12, h = 3.25;
    for (const e of [-1, 1]) {
      A.bar([e * w, 0.12, 0], [e * w, h, 0], 0.055, BLUE).box(0.2, 0.12, 0.34, e * w, 0.03, 0, 0x2b3238);
      for (let y = 0.35; y < 2.9; y += 0.42) { A.box(0.1, 0.07, 0.07, e * (w - 0.09), y, 0, 0xe0a81c); jets.push([e * (w - 0.15), y + 0.03, -e, 0]); }
      G.add(new THREE.PlaneGeometry(Z * 2, 2.02).rotateY(Math.PI / 2).translate(e * (X + 0.1), 2.0, 0), 0xffffff);
    }
    A.bar([-w, h, 0], [w, h, 0], 0.055, BLUE);
    for (let x = -1.5; x < 1.6; x += 0.6) { A.box(0.07, 0.1, 0.07, x, h - 0.15, 0, 0xe0a81c); jets.push([x, h - 0.18, 0, -1]); }
    this.nozzles = jets;
    for (const e of [-1, 1]) S.add(new THREE.PlaneGeometry(X * 2 + 0.2, 0.56).rotateY(e > 0 ? 0 : Math.PI).translate(0, TOP + 0.26, e * (Z + 0.085)), 0xffffff, [0, 0, 1, 1]);
    this.arch = A.mesh(wall, true);
    const W = new Heap(), tip = new THREE.Vector3(0, 1, 0), way = new THREE.Vector3(), turn = new THREE.Quaternion();
    for (const [x, y, dx, dy] of jets) {
      const l = dx ? 1.15 : 1.0;
      W.add(new THREE.ConeGeometry(0.34, l, 14, 1, true).translate(0, -l / 2, 0).applyQuaternion(turn.setFromUnitVectors(tip, way.set(-dx, -dy, 0))).translate(x, y, 0), 0xffffff, [0, 0, 1, 1]);
    }
    const fan = new THREE.MeshStandardMaterial({ map: this.streaks, color: 0xf2f9ff, roughness: 0.4, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide });
    this.fans = W.mesh(fan, false, false);
    this.fans.renderOrder = 4;
    this.fans.visible = false;
    this.arch.add(this.fans);
    this.trash.push(fan, this.streaks);
    const pane = G.mesh(glass, false, false);
    pane.renderOrder = 3;
    this.root.add(O.mesh(wall, true), S.mesh(board, false, false), pane, this.arch);
    this.root.name = 'WashBay';
    this.run(0);
  }

  /** Where the arch stands, -1 = way out .. 1 = way in; at rest it waits at the far end */
  run(t: number): void { this.arch.position.z = t * (Z - 0.55); }
  /** Water on or off; once per frame, so that it runs */
  jet(on: boolean): void {
    this.fans.visible = on;
    if (on) this.streaks.offset.set(Math.random(), 0);
  }
  get archZ(): number { return this.arch.position.z; }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((o) => { (o as THREE.Mesh).geometry?.dispose(); });
    for (const t of this.trash) t.dispose();
  }

  /** Streaks from the nozzle (top) that fade out where the water breaks up */
  private water(): THREE.CanvasTexture {
    const S = 128, g = canvas(S, S);
    for (let i = 0; i < 90; i++) {
      const x = Math.random() * S, a = 0.25 + Math.random() * 0.6, q = g.createLinearGradient(0, 0, 0, S);
      q.addColorStop(0, `rgba(255,255,255,${a})`); q.addColorStop(0.55, `rgba(255,255,255,${a * 0.6})`); q.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = q; g.fillRect(x, 0, 0.6 + Math.random() * 1.6, S);
    }
    return texture(g, true);
  }

  private sign(): THREE.CanvasTexture {
    const W = 1536, H = 192, g = canvas(W, H), h = H;
    g.fillStyle = '#0f5ea8'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#e9f4fb'; g.fillRect(0, h - 14, W, 6); g.fillRect(0, 8, W, 6);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#ffffff'; g.font = `900 150px ${FONT}`; g.fillText('OTO YIKAMA', W / 2, h / 2 + 6, 980);
    for (const e of [-1, 1]) for (const [x, y, r] of [[560, 118, 34], [640, 74, 24], [700, 128, 18]]) {
      const cx = W / 2 + e * x, cy = y - 14;
      g.fillStyle = '#8fd2f5'; g.beginPath(); g.moveTo(cx, cy - r * 1.5); g.quadraticCurveTo(cx + r * 1.25, cy + r * 0.2, cx, cy + r); g.quadraticCurveTo(cx - r * 1.25, cy + r * 0.2, cx, cy - r * 1.5); g.fill();
    }
    return texture(g);
  }
}
