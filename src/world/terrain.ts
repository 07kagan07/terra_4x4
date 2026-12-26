import * as THREE from 'three';
import { SurfaceType } from '../physics/terramechanics';
import { createSplattedTerrainMaterial, createTerrainTextureBundle } from './terrainMaterial';
import { createRealisticWaterMaterial } from './waterShader';

export interface SpawnPoint {
  id: string;
  nameTr: string;
  x: number;
  z: number;
  headingRad: number;
}

export interface WinchAnchor {
  id: string;
  position: THREE.Vector3;
  kind: 'tree' | 'rock' | 'post';
}

export interface Checkpoint {
  id: number;
  nameTr: string;
  x: number;
  z: number;
  radius: number;
  reached: boolean;
}

export interface BoulderCollider {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
}

export interface GroundSample {
  height: number;
  normal: THREE.Vector3;
  surface: SurfaceType;
  waterDepth: number; // >0 if submerged
  rutDepth: number;
}

// Deterministic pseudo-noise helpers for rich natural terrain
function hash2(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise(x: number, z: number): number {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi);
  const b = hash2(xi + 1, zi);
  const c = hash2(xi, zi + 1);
  const d = hash2(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x: number, z: number, octaves = 4): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    val += amp * (valueNoise(x * freq, z * freq) * 2 - 1);
    freq *= 2.05;
    amp *= 0.48;
  }
  return val;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function gauss2(x: number, z: number, cx: number, cz: number, rx: number, rz: number): number {
  const dx = (x - cx) / rx;
  const dz = (z - cz) / rz;
  return Math.exp(-(dx * dx + dz * dz));
}

export class OffroadTerrain {
  readonly size = 380; // 380m x 380m world
  readonly halfSize = 190;
  readonly segments = 220; // 221x221 vertices (~1.72m spacing) -> crisp & fast on mobile!
  readonly waterLevel = -0.32;

  readonly mesh: THREE.Mesh;
  readonly waterMesh: THREE.Mesh;
  readonly updateWater: (time: number, sunDir: THREE.Vector3) => void;
  readonly geometry: THREE.PlaneGeometry;
  readonly baseHeights: Float32Array;
  readonly rutGrid: Float32Array;
  readonly surfaceGrid: Uint8Array; // 0..5 enum index
  readonly boulders: BoulderCollider[] = [];
  readonly winchAnchors: WinchAnchor[] = [];
  readonly checkpoints: Checkpoint[] = [];

  private dirtyRutVertices = false;
  private dirtyMinIdx = Infinity;
  private dirtyMaxIdx = -1;
  private biomeAAttr!: THREE.BufferAttribute;
  private biomeBAttr!: THREE.BufferAttribute;

  readonly spawns: Record<string, SpawnPoint> = {
    camp: { id: 'camp', nameTr: 'Ana Kamp', x: 0, z: 8, headingRad: Math.PI },
    mud: { id: 'mud', nameTr: 'Çamur Bataklığı', x: 42, z: -24, headingRad: Math.PI * 0.88 },
    rocks: { id: 'rocks', nameTr: 'Kaya Parkuru', x: -34, z: -22, headingRad: -Math.PI * 0.78 },
    sand: { id: 'sand', nameTr: 'Kum Tepeleri', x: 44, z: 42, headingRad: Math.PI * 0.28 },
    river: { id: 'river', nameTr: 'Nehir Geçişi', x: 10, z: -96, headingRad: Math.PI },
    hill: { id: 'hill', nameTr: 'Dik Tırmanış', x: -46, z: 40, headingRad: -Math.PI * 0.25 }
  };

  private static readonly SURFACE_LIST: SurfaceType[] = [
    'packed_dirt',
    'gravel',
    'mud',
    'sand',
    'rock',
    'water_bed'
  ];

  constructor() {
    const vertsPerSide = this.segments + 1;
    const totalVerts = vertsPerSide * vertsPerSide;
    this.baseHeights = new Float32Array(totalVerts);
    this.rutGrid = new Float32Array(totalVerts);
    this.surfaceGrid = new Uint8Array(totalVerts);

    // Pre-generate rock crawling boulders so height queries & visuals share exact colliders
    this.generateBoulders();

    // Build terrain geometry
    this.geometry = new THREE.PlaneGeometry(this.size, this.size, this.segments, this.segments);
    this.geometry.rotateX(-Math.PI / 2);

    const posAttr = this.geometry.attributes.position as THREE.BufferAttribute;
    const biomeA = new Float32Array(totalVerts * 4); // dirt, grass, mud, sand
    const biomeB = new Float32Array(totalVerts * 4); // rock, wetness, rutFactor, macroShade

    for (let iz = 0; iz <= this.segments; iz++) {
      for (let ix = 0; ix <= this.segments; ix++) {
        const idx = iz * vertsPerSide + ix;
        const x = posAttr.getX(idx);
        const z = posAttr.getZ(idx);

        const h = this.evaluateAnalyticalHeight(x, z);
        const surf = this.evaluateSurfaceType(x, z, h);
        this.baseHeights[idx] = h;
        this.surfaceGrid[idx] = OffroadTerrain.SURFACE_LIST.indexOf(surf);
        posAttr.setY(idx, h);

        this.computeBiomeWeights(x, z, h, biomeA, biomeB, idx * 4);
      }
    }

    this.biomeAAttr = new THREE.BufferAttribute(biomeA, 4);
    this.biomeBAttr = new THREE.BufferAttribute(biomeB, 4);
    this.geometry.setAttribute('aBiomeA', this.biomeAAttr);
    this.geometry.setAttribute('aBiomeB', this.biomeBAttr);
    this.geometry.computeVertexNormals();

    // Multi-biome procedural PBR splatted shader material
    const texBundle = createTerrainTextureBundle();
    const mat = createSplattedTerrainMaterial(texBundle);

    this.mesh = new THREE.Mesh(this.geometry, mat);
    this.mesh.receiveShadow = true;

    // Animated Fresnel river water ribbon (covers ONLY the river valley corridor -> eliminates 80% overdraw!)
    const waterGeo = new THREE.PlaneGeometry(this.size, 84, 48, 16);
    waterGeo.rotateX(-Math.PI / 2);
    const waterShader = createRealisticWaterMaterial();
    this.waterMesh = new THREE.Mesh(waterGeo, waterShader.material);
    this.waterMesh.position.set(0, this.waterLevel, -124);
    this.updateWater = waterShader.update;

    this.setupCheckpoints();
  }

  private distToSegmentSq(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
    const abx = bx - ax;
    const abz = bz - az;
    const apx = px - ax;
    const apz = pz - az;
    const abLenSq = abx * abx + abz * abz;
    const t = Math.max(0, Math.min(1, (apx * abx + apz * abz) / Math.max(0.0001, abLenSq)));
    const dx = px - (ax + abx * t);
    const dz = pz - (az + abz * t);
    return dx * dx + dz * dz;
  }

  private trailRibbonWeight(x: number, z: number): number {
    // Winding dirt off-road loop connecting Basecamp -> Mud -> River -> Rocks -> Hill -> Sand
    const pts: Array<[number, number]> = [
      [0, 12], [0, -14], [12, -26], [36, -34], [54, -52], [62, -88], [40, -112],
      [10, -124], [-22, -112], [-48, -82], [-62, -52], [-44, -22], [-18, -6], [0, 8],
      [-24, 24], [-58, 48], [-86, 82], [-40, 62], [22, 34], [58, 56], [86, 84]
    ];
    let minD2 = Infinity;
    for (let i = 0; i < pts.length - 1; i++) {
      const d2 = this.distToSegmentSq(x, z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
      if (d2 < minD2) minD2 = d2;
    }
    const dist = Math.sqrt(minD2);
    return 1 - smoothstep(2.6, 7.2, dist);
  }

  private computeBiomeWeights(
    x: number,
    z: number,
    h: number,
    outA: Float32Array,
    outB: Float32Array,
    offset: number
  ): void {
    const campW = gauss2(x, z, 0, 6, 20, 18);
    const trailW = this.trailRibbonWeight(x, z);
    const mudW = smoothstep(0.14, 0.46, gauss2(x, z, 58, -68, 32, 36));
    const sandW = smoothstep(0.12, 0.44, gauss2(x, z, 85, 80, 50, 47));
    const rockZoneW = smoothstep(0.16, 0.46, gauss2(x, z, -62, -55, 34, 34));
    const hillW = gauss2(x, z, -96, 96, 46, 46);
    const rCenter = this.riverCenterZ(x);
    const riverBankW = 1 - smoothstep(5, 19, Math.abs(z - rCenter));

    // Organic grass vs dirt noise across valley meadows
    const nGrass = fbm(x * 0.032, z * 0.032, 3) * 0.5 + 0.5;

    let wMud = mudW;
    let wSand = sandW;
    let wRock = Math.min(1, rockZoneW + smoothstep(8.0, 15.5, h) * 0.85 + hillW * 0.50);
    let wDirt = Math.min(1, campW * 0.92 + trailW * 0.96 + riverBankW * 0.72 + hillW * 0.45 + (1 - nGrass) * 0.28);
    let wGrass = Math.max(0, (nGrass * 1.2 + 0.15) * (1 - campW * 0.82) * (1 - trailW * 0.92) * (1 - mudW) * (1 - sandW) * (1 - rockZoneW) * (1 - riverBankW * 0.88));

    // Normalize weights
    const sum = Math.max(0.001, wDirt + wGrass + wMud + wSand + wRock);
    wDirt /= sum;
    wGrass /= sum;
    wMud /= sum;
    wSand /= sum;
    wRock /= sum;

    // Wetness near river shoreline & deep mud pits
    const waterWet = 1 - smoothstep(this.waterLevel - 0.05, this.waterLevel + 0.65, h);
    const mudWet = wMud * (0.48 + smoothstep(0.15, -0.35, h) * 0.52);
    const wetness = Math.max(waterWet, mudWet);

    // Subtle trail-edge AO darkening + macro valley shade
    const macroShade = 0.86 + fbm(x * 0.02, z * 0.02, 2) * 0.22 - trailW * 0.06;

    outA[offset] = wDirt;
    outA[offset + 1] = wGrass;
    outA[offset + 2] = wMud;
    outA[offset + 3] = wSand;

    outB[offset] = wRock;
    outB[offset + 1] = wetness;
    outB[offset + 2] = 0; // dynamic rutFactor updated as tires carve tracks!
    outB[offset + 3] = macroShade;
  }

  private generateBoulders(): void {
    // Rock Crawling Trail boulders (around x: -35..-100, z: -25..-95)
    const rockSpecs: Array<[number, number, number, number, number]> = [
      // Entry rock garden
      [-45, -38, 2.2, 0.52, 1.9],
      [-50, -42, 2.4, 0.62, 2.1],
      [-46, -47, 1.9, 0.48, 2.3],
      [-54, -49, 2.8, 0.78, 2.2],
      [-60, -54, 2.3, 0.68, 2.5],
      [-55, -58, 2.0, 0.55, 2.0],
      [-65, -62, 3.0, 0.85, 2.6],
      [-71, -67, 2.5, 0.72, 2.2],
      [-64, -71, 2.6, 0.66, 2.4],
      [-76, -75, 3.2, 0.92, 2.8],
      [-82, -68, 2.4, 0.64, 2.3],
      [-72, -55, 2.2, 0.58, 2.1],
      // Side trail challenge rocks
      [-40, -55, 1.8, 0.44, 1.8],
      [-58, -36, 2.5, 0.72, 2.0],
      [-86, -80, 3.4, 0.98, 3.0],
      // Riverbank stones
      [18, -118, 1.8, 0.45, 1.7],
      [-4, -124, 2.1, 0.48, 1.9],
      [26, -126, 2.2, 0.52, 2.0],
      // Hill climb embedded rock ledges
      [-70, 68, 2.8, 0.55, 2.2],
      [-86, 84, 3.0, 0.62, 2.4]
    ];

    for (const [x, z, rx, ry, rz] of rockSpecs) {
      const baseH = this.evaluateAnalyticalHeight(x, z, false);
      this.boulders.push({ x, y: baseH - ry * 0.22, z, rx, ry, rz });
    }
  }

  private setupCheckpoints(): void {
    const pts: Array<[string, number, number, number]> = [
      ['1. Ana Kamp Çıkışı', 10, -24, 7.5],
      ['2. Çamur Bataklığı Girişi', 54, -48, 8.5],
      ['3. Derin Çamur Geçidi', 62, -88, 9.0],
      ['4. Nehir Sığ Geçit', 8, -124, 9.5],
      ['5. Kaya Bahçesi & Artikülasyon', -58, -56, 9.0],
      ['6. Kaya Zirvesi', -80, -22, 8.5],
      ['7. 32° Dik Tepe Tırmanışı', -92, 92, 10.0],
      ['8. Kum Tepesi Sırtı', 86, 84, 10.0]
    ];
    pts.forEach(([nameTr, x, z, radius], i) => {
      this.checkpoints.push({ id: i + 1, nameTr, x, z, radius, reached: false });
    });
  }

  private riverCenterZ(x: number): number {
    return -124 + Math.sin(x * 0.025) * 16 + Math.cos(x * 0.011) * 8;
  }

  /**
   * Computes smooth base terrain elevation before ruts (optionally including boulder tops)
   */
  evaluateAnalyticalHeight(x: number, z: number, includeBoulders = true): number {
    // Base gentle rolling hills
    let h = fbm(x * 0.012, z * 0.012, 4) * 3.8 + fbm(x * 0.045, z * 0.045, 2) * 0.45;

    // 1. Base Camp flat staging area around (0, 6)
    const campWeight = gauss2(x, z, 0, 6, 26, 24);
    h = h * (1 - campWeight * 0.92) + 0.65 * (campWeight * 0.92);

    // 2. Deep Mud Bog basin around (58, -68)
    const mudWeight = gauss2(x, z, 58, -68, 34, 38);
    if (mudWeight > 0.01) {
      const mudPit = -0.52 + Math.sin(x * 0.22) * 0.18 + Math.cos(z * 0.19) * 0.22 + fbm(x * 0.09, z * 0.09, 2) * 0.25;
      h = h * (1 - mudWeight) + mudPit * mudWeight;
    }

    // 3. Rock Crawling Park & Cross-Axle Articulation Moguls around (-62, -55)
    const rockWeight = gauss2(x, z, -62, -55, 36, 36);
    if (rockWeight > 0.01) {
      // Cross-axle alternating moguls (çapraz teker askı çukurları!)
      const mogulZone = gauss2(x, z, -44, -28, 16, 16);
      const moguls = Math.sin(x * 0.72) * Math.cos(z * 0.72) * 0.58 * mogulZone;
      const rockShelf = 1.6 + Math.floor((fbm(x * 0.04, z * 0.04, 2) + 1) * 3.2) * 0.42 + fbm(x * 0.16, z * 0.16, 2) * 0.35;
      h = h * (1 - rockWeight * 0.85) + rockShelf * (rockWeight * 0.85) + moguls;
    }

    // 4. Sand Dunes around (85, 80)
    const sandWeight = gauss2(x, z, 85, 80, 52, 48);
    if (sandWeight > 0.01) {
      const duneWave =
        Math.sin(x * 0.075 + z * 0.045) * 3.4 +
        Math.sin(x * 0.15 - z * 0.11) * 1.15 +
        Math.abs(Math.sin(x * 0.04 + z * 0.05)) * 2.2;
      h = h * (1 - sandWeight) + (2.5 + duneWave) * sandWeight;
    }

    // 5. Steep Hill Climb Mountain around (-96, 96) — realistic 24°–33° sustained climb!
    const hillWeight = gauss2(x, z, -96, 96, 46, 46);
    if (hillWeight > 0.005) {
      const summit = 22.5 * hillWeight;
      // Add rocky washboard ruts along the face
      const scree = fbm(x * 0.11, z * 0.11, 2) * 0.48 * hillWeight;
      h += summit + scree;
    }

    // 6. River Channel meandering across northern valley z ~ -124
    const rCenter = this.riverCenterZ(x);
    const distRiver = Math.abs(z - rCenter);
    if (distRiver < 24) {
      const bankT = 1 - smoothstep(5, 22, distRiver);
      // Shallow ford near x = 0..20 (~50cm deep), deeper channel around x = -35 and x = +55 (~92cm deep!)
      const fordFactor = gauss2(x, z, 8, rCenter, 18, 22);
      const bedDepth = this.waterLevel - (0.94 - fordFactor * 0.44);
      const cobble = fbm(x * 0.25, z * 0.25, 2) * 0.07;
      h = h * (1 - bankT) + (bedDepth + cobble) * bankT;
    }

    // Gentle outer mountain rim to naturally frame the proving ground
    const edgeDist = Math.max(Math.abs(x), Math.abs(z));
    if (edgeDist > 152) {
      const rim = smoothstep(152, 188, edgeDist);
      h += rim * 18;
    }

    // Include smooth analytical boulder domes for accurate tire climbing over rocks
    if (includeBoulders && this.boulders.length > 0) {
      for (let i = 0; i < this.boulders.length; i++) {
        const b = this.boulders[i];
        const dx = (x - b.x) / b.rx;
        const dz = (z - b.z) / b.rz;
        const r2 = dx * dx + dz * dz;
        if (r2 < 1.0) {
          // Smooth flat-ish boulder dome profile
          const dome = b.y + b.ry * Math.pow(1 - r2, 0.58);
          if (dome > h) h = dome;
        }
      }
    }

    return h;
  }

  evaluateSurfaceType(x: number, z: number, h: number): SurfaceType {
    // Check if on top of a boulder
    for (let i = 0; i < this.boulders.length; i++) {
      const b = this.boulders[i];
      const dx = (x - b.x) / b.rx;
      const dz = (z - b.z) / b.rz;
      if (dx * dx + dz * dz < 0.96) return 'rock';
    }

    // River channel
    const rCenter = this.riverCenterZ(x);
    if (Math.abs(z - rCenter) < 13.5 && h < this.waterLevel + 0.35) {
      return 'water_bed';
    }

    // Mud Bog
    if (gauss2(x, z, 58, -68, 30, 34) > 0.28) {
      return 'mud';
    }

    // Sand Dunes
    if (gauss2(x, z, 85, 80, 48, 45) > 0.24) {
      return 'sand';
    }

    // Rock Crawling Park
    if (gauss2(x, z, -62, -55, 32, 32) > 0.28) {
      return 'rock';
    }

    // Steep Hill Scree / Gravel
    if (gauss2(x, z, -96, 96, 44, 44) > 0.22) {
      return h > 11 ? 'rock' : 'gravel';
    }

    // Basecamp & trails
    if (gauss2(x, z, 0, 6, 24, 24) > 0.25) {
      return 'packed_dirt';
    }

    // Natural gravel patches vs packed dirt
    const n = fbm(x * 0.03, z * 0.03, 2);
    return n > 0.22 ? 'gravel' : 'packed_dirt';
  }

  private computeVertexColor(
    x: number,
    z: number,
    h: number,
    surf: SurfaceType,
    rutDepth: number,
    out: THREE.Color
  ): void {
    const variation = fbm(x * 0.08, z * 0.08, 2) * 0.06;
    switch (surf) {
      case 'packed_dirt':
        out.setRGB(0.42 + variation, 0.34 + variation * 0.8, 0.22 + variation * 0.5);
        // Subtle green grass tufts on higher flat outskirts
        if (h > 1.2 && gauss2(x, z, 0, 6, 22, 22) < 0.2) {
          const grassMix = Math.min(0.65, Math.max(0, (fbm(x * 0.05, z * 0.05, 2) + 0.4) * 0.65));
          out.lerp(new THREE.Color(0.24, 0.34, 0.16), grassMix);
        }
        break;
      case 'gravel':
        out.setRGB(0.49 + variation, 0.47 + variation, 0.43 + variation);
        break;
      case 'mud':
        out.setRGB(0.22 + variation * 0.5, 0.15 + variation * 0.4, 0.09 + variation * 0.3);
        break;
      case 'sand':
        out.setRGB(0.76 + variation, 0.63 + variation * 0.8, 0.39 + variation * 0.6);
        break;
      case 'rock':
        out.setRGB(0.43 + variation, 0.44 + variation, 0.46 + variation);
        break;
      case 'water_bed':
        out.setRGB(0.26 + variation * 0.5, 0.28 + variation * 0.5, 0.25 + variation * 0.4);
        break;
    }

    // Wet shoreline darkening near water level
    if (h < this.waterLevel + 0.45) {
      const wet = 1 - smoothstep(this.waterLevel - 0.1, this.waterLevel + 0.45, h);
      out.multiplyScalar(1 - wet * 0.32);
    }

    // Tire rut darkening in mud & sand
    if (rutDepth > 0.004) {
      const dark = Math.min(0.48, rutDepth * 2.6);
      out.multiplyScalar(1 - dark);
    }
  }

  /**
   * Bilinear sample of rut depth at world (x, z)
   */
  private sampleRutDepth(x: number, z: number): number {
    const u = ((x + this.halfSize) / this.size) * this.segments;
    const v = ((z + this.halfSize) / this.size) * this.segments;
    const ix = Math.max(0, Math.min(this.segments - 1, Math.floor(u)));
    const iz = Math.max(0, Math.min(this.segments - 1, Math.floor(v)));
    const fx = Math.max(0, Math.min(1, u - ix));
    const fz = Math.max(0, Math.min(1, v - iz));
    const stride = this.segments + 1;
    const r00 = this.rutGrid[iz * stride + ix];
    const r10 = this.rutGrid[iz * stride + ix + 1];
    const r01 = this.rutGrid[(iz + 1) * stride + ix];
    const r11 = this.rutGrid[(iz + 1) * stride + ix + 1];
    const r0 = r00 + (r10 - r00) * fx;
    const r1 = r01 + (r11 - r01) * fx;
    return r0 + (r1 - r0) * fz;
  }

  /**
   * Carve a realistic tire rut into mud/sand in real time
   */
  carveRut(x: number, z: number, targetRutDepth: number): void {
    if (targetRutDepth < 0.015) return;
    const u = ((x + this.halfSize) / this.size) * this.segments;
    const v = ((z + this.halfSize) / this.size) * this.segments;
    const cx = Math.round(u);
    const cz = Math.round(v);
    const stride = this.segments + 1;
    const posAttr = this.geometry.attributes.position as THREE.BufferAttribute;

    for (let dz = -1; dz <= 1; dz++) {
      const iz = cz + dz;
      if (iz < 0 || iz > this.segments) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const ix = cx + dx;
        if (ix < 0 || ix > this.segments) continue;
        const idx = iz * stride + ix;
        const surf = OffroadTerrain.SURFACE_LIST[this.surfaceGrid[idx]];
        if (surf !== 'mud' && surf !== 'sand') continue;

        const dist = Math.hypot(ix - u, iz - v);
        if (dist > 1.15) continue;
        const falloff = 1 - dist / 1.15;
        const desired = Math.min(0.22, targetRutDepth * falloff);
        if (desired > this.rutGrid[idx] + 0.002) {
          this.rutGrid[idx] = desired;
          const baseH = this.baseHeights[idx];
          posAttr.setY(idx, baseH - desired);
          // Darken & add wet sheen in shader via aBiomeB.z!
          this.biomeBAttr.setZ(idx, Math.min(1, desired * 5.2));

          this.dirtyRutVertices = true;
          if (idx < this.dirtyMinIdx) this.dirtyMinIdx = idx;
          if (idx > this.dirtyMaxIdx) this.dirtyMaxIdx = idx;
        }
      }
    }
  }

  flushRutUpdates(): void {
    if (!this.dirtyRutVertices) return;
    const posAttr = this.geometry.attributes.position as THREE.BufferAttribute;
    posAttr.needsUpdate = true;
    this.biomeBAttr.needsUpdate = true;
    this.dirtyRutVertices = false;
    this.dirtyMinIdx = Infinity;
    this.dirtyMaxIdx = -1;
  }

  /**
   * Fast O(1) bilinear heightfield sample + local boulder elevation (10x faster than re-evaluating FBM 7500x/sec!)
   */
  private sampleHeightFast(x: number, z: number): { height: number; rutDepth: number; surfIdx: number } {
    const u = ((x + this.halfSize) / this.size) * this.segments;
    const v = ((z + this.halfSize) / this.size) * this.segments;
    const ix = Math.max(0, Math.min(this.segments - 1, Math.floor(u)));
    const iz = Math.max(0, Math.min(this.segments - 1, Math.floor(v)));
    const fx = Math.max(0, Math.min(1, u - ix));
    const fz = Math.max(0, Math.min(1, v - iz));
    const stride = this.segments + 1;
    const i00 = iz * stride + ix;
    const i10 = i00 + 1;
    const i01 = i00 + stride;
    const i11 = i01 + 1;

    const h00 = this.baseHeights[i00] - this.rutGrid[i00];
    const h10 = this.baseHeights[i10] - this.rutGrid[i10];
    const h01 = this.baseHeights[i01] - this.rutGrid[i01];
    const h11 = this.baseHeights[i11] - this.rutGrid[i11];
    const h0 = h00 + (h10 - h00) * fx;
    const h1 = h01 + (h11 - h01) * fx;
    let height = h0 + (h1 - h0) * fz;

    const r0 = this.rutGrid[i00] + (this.rutGrid[i10] - this.rutGrid[i00]) * fx;
    const r1 = this.rutGrid[i01] + (this.rutGrid[i11] - this.rutGrid[i01]) * fx;
    const rutDepth = r0 + (r1 - r0) * fz;

    // Nearest grid surface index (O(1)!)
    const nx = fx > 0.5 ? ix + 1 : ix;
    const nz = fz > 0.5 ? iz + 1 : iz;
    let surfIdx = this.surfaceGrid[nz * stride + nx];

    // Exact analytical boulder dome override so tires climb smooth rock curves!
    for (let i = 0; i < this.boulders.length; i++) {
      const b = this.boulders[i];
      const dx = x - b.x;
      if (dx > b.rx || dx < -b.rx) continue;
      const dz = z - b.z;
      if (dz > b.rz || dz < -b.rz) continue;
      const ndx = dx / b.rx;
      const ndz = dz / b.rz;
      const r2 = ndx * ndx + ndz * ndz;
      if (r2 < 1.0) {
        const dome = b.y + b.ry * Math.pow(1 - r2, 0.58);
        if (dome > height) {
          height = dome;
          surfIdx = 4; // 'rock'
        }
      }
    }

    return { height, rutDepth, surfIdx };
  }

  /**
   * High-speed, high-precision ground sample for 120Hz wheel & chassis physics
   */
  sampleGround(x: number, z: number, outNormal?: THREE.Vector3): GroundSample {
    const cx = Math.max(-this.halfSize + 1, Math.min(this.halfSize - 1, x));
    const cz = Math.max(-this.halfSize + 1, Math.min(this.halfSize - 1, z));

    const c = this.sampleHeightFast(cx, cz);
    const eps = 0.28;
    const hx = this.sampleHeightFast(cx + eps, cz).height;
    const hz = this.sampleHeightFast(cx, cz + eps).height;

    const normal = outNormal ?? new THREE.Vector3();
    normal.set(c.height - hx, eps, c.height - hz).normalize();

    const surface = OffroadTerrain.SURFACE_LIST[c.surfIdx] ?? 'packed_dirt';
    const waterDepth = Math.max(0, this.waterLevel - c.height);

    return {
      height: c.height,
      normal,
      surface,
      waterDepth,
      rutDepth: c.rutDepth
    };
  }
}
