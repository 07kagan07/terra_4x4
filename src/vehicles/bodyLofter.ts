import * as THREE from 'three';

/**
 * Multi-Station 3D Automotive Surface Lofter
 * Generates museum-grade compound-curved vehicle shells:
 *  - True sculpted open wheel-arch cutouts (semicircular Ranger / angular trapezoidal Amarok)
 *    with inward-folded sheet-metal fender return lips (zero solid body clipping through tires!)
 *  - Hood power-dome sculpting & plan-view nose taper
 *  - True hollow open pickup cargo bed (separate painted outer quarter panels + lowered ribbed bedliner floor + tailgate)
 *  - Curved wrap-around automotive windshield & recessed inner fender liners
 *  - High-res baked automotive panel shutlines, character creases & lower trail-dust roughness maps
 */

export interface LoftStation {
  z: number;
  halfWidthBottom: number;  // rocker / lower bumper width
  halfWidthMid: number;     // shoulder / fender flare width
  halfWidthTop: number;     // upper hood / bed rail / roof edge width
  yBottom: number;          // bottom edge height
  yMid: number;             // character crease height
  yTopEdge: number;         // outer edge of hood / roof / bed rail
  yCenterTop: number;       // center crown of hood / roof
  hoodRidgeBoost?: number;  // optional raised twin power-dome shoulders on hood (m)
}

export interface WheelArchCutout {
  zCenter: number;
  radius: number;           // longitudinal half-opening radius around wheel center
  yBase: number;            // base height where arch rises from rocker sill
  yCrown: number;           // peak opening height above wheel (clears full suspension bump!)
  shape: 'round' | 'trapezoid';
}

export interface LoftShellOptions {
  arches?: WheelArchCutout[];
  capRear?: boolean;
  capFront?: boolean;
  fenderLipDepth?: number;  // inward sheet-metal return flange at bottom edge (m)
  closedBottom?: boolean;   // if true, closes underside smoothly (used for roof shell)
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-5, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Evaluates the exact arch opening height at longitudinal coordinate z.
 * Returns -Infinity outside the arch cutout span.
 */
export function evaluateWheelArchY(z: number, arch: WheelArchCutout): number {
  const dz = Math.abs(z - arch.zCenter);
  if (dz >= arch.radius) return -Infinity;
  const u = dz / arch.radius; // 0 at center, 1 at arch rim edge
  const h = arch.yCrown - arch.yBase;

  if (arch.shape === 'round') {
    // Classic smooth circular/elliptical Ford Ranger wheel arch opening
    const profile = Math.sqrt(Math.max(0, 1 - u * u));
    return arch.yBase + h * profile;
  }

  // Iconic VW Amarok crisp trapezoidal wheel arch with subtly filleted top corners
  const flatHalf = 0.44;
  if (u <= flatHalf) {
    // Gentle crown dome across flat top so reflections roll cleanly
    const t = u / flatHalf;
    return arch.yBase + h * (1.0 - 0.03 * t * t);
  }
  const rampT = (u - flatHalf) / (1 - flatHalf); // 0..1 down angled trapezoid leg
  // Smooth corner shoulder near top, crisp diagonal drop to sill
  const eased = Math.pow(rampT, 1.32);
  return arch.yBase + h * (0.97 * (1 - eased));
}

function interpolateStation(stations: LoftStation[], z: number): LoftStation {
  if (z <= stations[0].z) return { ...stations[0], z };
  const last = stations[stations.length - 1];
  if (z >= last.z) return { ...last, z };

  for (let i = 0; i < stations.length - 1; i++) {
    const a = stations[i];
    const b = stations[i + 1];
    if (z >= a.z && z <= b.z) {
      const t = (z - a.z) / Math.max(1e-5, b.z - a.z);
      const lerp = (v0: number, v1: number) => v0 + (v1 - v0) * t;
      return {
        z,
        halfWidthBottom: lerp(a.halfWidthBottom, b.halfWidthBottom),
        halfWidthMid: lerp(a.halfWidthMid, b.halfWidthMid),
        halfWidthTop: lerp(a.halfWidthTop, b.halfWidthTop),
        yBottom: lerp(a.yBottom, b.yBottom),
        yMid: lerp(a.yMid, b.yMid),
        yTopEdge: lerp(a.yTopEdge, b.yTopEdge),
        yCenterTop: lerp(a.yCenterTop, b.yCenterTop),
        hoodRidgeBoost: lerp(a.hoodRidgeBoost ?? 0, b.hoodRidgeBoost ?? 0)
      };
    }
  }
  return { ...last, z };
}

/**
 * Inserts densely sampled stations across every wheel arch cutout so the open arch curve
 * is razor-smooth with zero faceted stair-stepping.
 */
function densifyStationsForArches(baseStations: LoftStation[], arches: WheelArchCutout[]): LoftStation[] {
  if (!arches.length) return baseStations;
  const zMin = baseStations[0].z;
  const zMax = baseStations[baseStations.length - 1].z;

  const zSet: number[] = baseStations.map((s) => s.z);
  for (const arch of arches) {
    const samples = arch.shape === 'round' ? 16 : 14;
    // Slight margin just outside arch edges for crisp crease transition
    const zL = arch.zCenter - arch.radius - 0.025;
    const zR = arch.zCenter + arch.radius + 0.025;
    if (zL > zMin + 0.005 && zL < zMax - 0.005) zSet.push(zL);
    if (zR > zMin + 0.005 && zR < zMax - 0.005) zSet.push(zR);

    for (let i = 0; i <= samples; i++) {
      // Cosine spacing puts extra density on steep arch sides!
      const u = i / samples;
      const cosU = -Math.cos(u * Math.PI); // -1..+1
      const z = arch.zCenter + cosU * arch.radius;
      if (z > zMin + 0.005 && z < zMax - 0.005) {
        zSet.push(z);
      }
    }
  }

  zSet.sort((a, b) => a - b);
  const mergedZ: number[] = [];
  for (const z of zSet) {
    if (mergedZ.length === 0 || z - mergedZ[mergedZ.length - 1] > 0.012) {
      mergedZ.push(z);
    }
  }
  // Always keep exact endpoints
  if (Math.abs(mergedZ[0] - zMin) > 1e-4) mergedZ.unshift(zMin);
  if (Math.abs(mergedZ[mergedZ.length - 1] - zMax) > 1e-4) mergedZ.push(zMax);

  return mergedZ.map((z) => interpolateStation(baseStations, z));
}

/**
 * Builds a smooth compound-curved lofted automotive shell from ordered Z stations,
 * with real open wheel-arch cutouts and inward-folded sheet-metal fender return flanges!
 */
export function buildLoftedShell(
  baseStations: LoftStation[],
  zMin: number,
  zMax: number,
  yMin: number,
  yMax: number,
  options: LoftShellOptions = {}
): THREE.BufferGeometry {
  const arches = options.arches ?? [];
  const capRear = options.capRear ?? true;
  const capFront = options.capFront ?? true;
  const lipDepth = options.fenderLipDepth ?? 0.048;
  const closedBottom = options.closedBottom ?? false;

  const stations = densifyStationsForArches(baseStations, arches);
  const numStations = stations.length;

  // 15 cross-section points wrapping:
  // Right inner return lip -> Right lower -> Right mid -> Right upper -> Right top -> Right hood ridge -> Center crown
  // -> Left hood ridge -> Left top -> Left upper -> Left mid -> Left lower -> Left inner return lip
  const ringPts = 15;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const getStationRing = (st: LoftStation): Array<[number, number]> => {
    let archY = -Infinity;
    for (const arch of arches) {
      const ay = evaluateWheelArchY(st.z, arch);
      if (ay > archY) archY = ay;
    }

    const inArch = archY > st.yBottom + 0.002;
    // Lift bottom sill cleanly up to the open wheel arch curve (stay safely below top shoulder edge)
    const yBot = inArch ? Math.min(archY, st.yTopEdge - 0.065) : st.yBottom;

    // Smoothly compress lower/mid contour points above yBot so mesh NEVER folds or pinches,
    // while preserving exact authored curvature on thin shells (such as roof panels)!
    const availH = Math.max(0.005, st.yTopEdge - yBot);
    const yLower = yBot + availH * 0.24;
    const yMid = Math.max(st.yMid, yBot + availH * 0.50);
    const yUpper = yMid + (st.yTopEdge - yMid) * 0.64;

    // Slight muscular fender flare swell right around the wheel arch rim
    const archSwell = inArch ? smoothstep(st.yBottom, st.yBottom + 0.22, yBot) * 0.022 : 0;
    const xBot = (inArch ? st.halfWidthMid * 0.99 : st.halfWidthBottom) + archSwell;
    const xMid = st.halfWidthMid + archSwell * 0.8;
    const xTop = st.halfWidthTop;
    const yTop = st.yTopEdge;
    const yCen = st.yCenterTop;
    const ridge = st.hoodRidgeBoost ?? 0;

    // Inward return flange (gives solid automotive sheet-metal thickness around open wheel wells!)
    const xLip = closedBottom ? 0.001 : Math.max(0.05, xBot - lipDepth);
    const yLip = closedBottom ? yBot : yBot + (inArch ? 0.016 : 0.006);

    return [
      [-xLip, yLip],                                            // 0: Right inner return flange
      [-xBot, yBot],                                            // 1: Right outer bottom edge / arch lip
      [-(xBot * 0.45 + xMid * 0.55), yLower],                   // 2: Right lower barrel curve
      [-xMid, yMid],                                            // 3: Right character crease
      [-xMid * 0.96, yUpper],                                   // 4: Right upper shoulder tumblehome
      [-xTop, yTop],                                            // 5: Right hood/roof outer edge
      [-xTop * 0.52, yTop + (yCen - yTop) * 0.68 + ridge],      // 6: Right hood power-dome / roof shoulder
      [0, yCen],                                                // 7: Center crown
      [xTop * 0.52, yTop + (yCen - yTop) * 0.68 + ridge],       // 8: Left hood power-dome / roof shoulder
      [xTop, yTop],                                             // 9: Left hood/roof outer edge
      [xMid * 0.96, yUpper],                                    // 10: Left upper shoulder tumblehome
      [xMid, yMid],                                             // 11: Left character crease
      [xBot * 0.45 + xMid * 0.55, yLower],                      // 12: Left lower barrel curve
      [xBot, yBot],                                             // 13: Left outer bottom edge / arch lip
      [xLip, yLip]                                              // 14: Left inner return flange
    ];
  };

  for (let s = 0; s < numStations; s++) {
    const st = stations[s];
    const ring = getStationRing(st);
    const u = (st.z - zMin) / Math.max(0.01, zMax - zMin);
    for (let r = 0; r < ringPts; r++) {
      const [x, y] = ring[r];
      positions.push(x, y, st.z);
      const v = (y - yMin) / Math.max(0.01, yMax - yMin);
      uvs.push(u, v);
    }
  }

  for (let s = 0; s < numStations - 1; s++) {
    const rowA = s * ringPts;
    const rowB = (s + 1) * ringPts;
    for (let r = 0; r < ringPts - 1; r++) {
      const a = rowA + r;
      const b = rowA + r + 1;
      const c = rowB + r + 1;
      const d = rowB + r;
      indices.push(a, d, c);
      indices.push(a, c, b);
    }
  }

  const addEndCap = (stationIdx: number, flip: boolean) => {
    const st = stations[stationIdx];
    const ring = getStationRing(st);
    const centerIdx = positions.length / 3;
    const cy = (st.yBottom + st.yTopEdge) * 0.5;
    positions.push(0, cy, st.z);
    uvs.push(flip ? 1 : 0, (cy - yMin) / Math.max(0.01, yMax - yMin));
    const base = positions.length / 3;
    for (let r = 0; r < ringPts; r++) {
      positions.push(ring[r][0], ring[r][1], st.z);
      uvs.push(flip ? 1 : 0, (ring[r][1] - yMin) / Math.max(0.01, yMax - yMin));
    }
    for (let r = 0; r < ringPts - 1; r++) {
      if (flip) {
        indices.push(centerIdx, base + r + 1, base + r);
      } else {
        indices.push(centerIdx, base + r, base + r + 1);
      }
    }
    if (flip) {
      indices.push(centerIdx, base, base + ringPts - 1);
    } else {
      indices.push(centerIdx, base + ringPts - 1, base);
    }
  };

  if (capRear) addEndCap(0, false);
  if (capFront) addEndCap(numStations - 1, true);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds an open-top sculpted painted double-cab lower door shell (left + right barrel-curved body sides,
 * inward rocker return lips, narrow top window-sill ledges, and painted outer lower rear bulkhead facing the bed).
 * Leaves the cabin waist completely hollow so zero painted exterior sheet metal cuts through the dark interior!
 */
export function buildOpenTopSideShell(
  stations: LoftStation[],
  zMinUV: number,
  zMaxUV: number,
  yMinUV: number,
  yMaxUV: number,
  wallThickness = 0.08,
  capRearLower = true
): THREE.BufferGeometry {
  const nS = stations.length;
  const lipDepth = 0.050;
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];

  const pushSide = (side: -1 | 1) => {
    const ringLen = 7;
    const baseVertex = pos.length / 3;
    for (let s = 0; s < nS; s++) {
      const st = stations[s];
      const yBot = st.yBottom;
      const availH = Math.max(0.005, st.yTopEdge - yBot);
      const yLower = yBot + availH * 0.24;
      const yMid = Math.max(st.yMid, yBot + availH * 0.50);
      const yUpper = yMid + (st.yTopEdge - yMid) * 0.64;

      const xBot = st.halfWidthBottom;
      const xMid = st.halfWidthMid;
      const xTop = st.halfWidthTop;
      const xInnerSill = Math.max(0.25, xTop - wallThickness);
      const xLip = Math.max(0.08, xBot - lipDepth);

      const raw: Array<[number, number]> = [
        [side * xLip, yBot + 0.006],
        [side * xBot, yBot],
        [side * (xBot * 0.45 + xMid * 0.55), yLower],
        [side * xMid, yMid],
        [side * (xMid * 0.96), yUpper],
        [side * xTop, st.yTopEdge],
        [side * xInnerSill, st.yTopEdge - 0.004]
      ];
      if (side === 1) raw.reverse();

      const u = (st.z - zMinUV) / Math.max(0.01, zMaxUV - zMinUV);
      for (let r = 0; r < ringLen; r++) {
        const [x, y] = raw[r];
        pos.push(x, y, st.z);
        uvs.push(u, (y - yMinUV) / Math.max(0.01, yMaxUV - yMinUV));
      }
    }

    for (let s = 0; s < nS - 1; s++) {
      const rowA = baseVertex + s * ringLen;
      const rowB = baseVertex + (s + 1) * ringLen;
      for (let r = 0; r < ringLen - 1; r++) {
        const a = rowA + r;
        const b = rowA + r + 1;
        const c = rowB + r + 1;
        const d = rowB + r;
        idx.push(a, d, c);
        idx.push(a, c, b);
      }
    }
  };

  pushSide(-1);
  pushSide(1);

  if (capRearLower && nS > 0) {
    const stRear = stations[0];
    const zR = stRear.z;
    const uR = (zR - zMinUV) / Math.max(0.01, zMaxUV - zMinUV);
    const vBot = (stRear.yBottom - yMinUV) / Math.max(0.01, yMaxUV - yMinUV);
    const vMid = (stRear.yMid - yMinUV) / Math.max(0.01, yMaxUV - yMinUV);
    const vTop = (stRear.yTopEdge - yMinUV) / Math.max(0.01, yMaxUV - yMinUV);

    const addQuad = (
      p0: [number, number, number],
      p1: [number, number, number],
      p2: [number, number, number],
      p3: [number, number, number],
      uv0: [number, number],
      uv1: [number, number],
      uv2: [number, number],
      uv3: [number, number]
    ) => {
      const b = pos.length / 3;
      pos.push(...p0, ...p1, ...p2, ...p3);
      uvs.push(...uv0, ...uv1, ...uv2, ...uv3);
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    };

    // Lower painted rear cab bulkhead facing -Z into the 3.5cm cab-to-bed pickup gap
    addQuad(
      [-stRear.halfWidthBottom, stRear.yBottom, zR],
      [-stRear.halfWidthMid, stRear.yMid, zR],
      [stRear.halfWidthMid, stRear.yMid, zR],
      [stRear.halfWidthBottom, stRear.yBottom, zR],
      [uR, vBot], [uR, vMid], [uR, vMid], [uR, vBot]
    );
    addQuad(
      [-stRear.halfWidthMid, stRear.yMid, zR],
      [-stRear.halfWidthTop, stRear.yTopEdge, zR],
      [stRear.halfWidthTop, stRear.yTopEdge, zR],
      [stRear.halfWidthMid, stRear.yMid, zR],
      [uR, vMid], [uR, vTop], [uR, vTop], [uR, vMid]
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

export interface HollowPickupBedResult {
  outerPaintGeo: THREE.BufferGeometry;
  innerBedlinerGeo: THREE.BufferGeometry;
}

/**
 * Builds a REAL HOLLOW OPEN PICKUP CARGO BED:
 *  - outerPaintGeo: left & right sculpted painted quarter panels with true open rear wheel-arch cutouts,
 *    inward sheet-metal fender return lips, sculpted bed rails, outer front bulkhead, and outer tailgate panel!
 *  - innerBedlinerGeo: lowered corrugated spray-in bedliner cargo floor, inner vertical bed side walls,
 *    inner wheelhouse tubs protruding cleanly inside the cargo box, inner front bulkhead, and inner tailgate!
 */
export function buildHollowPickupBed(
  baseStations: LoftStation[],
  zMinUV: number,
  zMaxUV: number,
  yMinUV: number,
  yMaxUV: number,
  rearArch: WheelArchCutout,
  bedFloorY: number,
  wallThickness = 0.125
): HollowPickupBedResult {
  const stations = densifyStationsForArches(baseStations, [rearArch]);
  const nS = stations.length;
  const lipDepth = 0.048;

  // === 1. OUTER PAINTED SHELL (Right Quarter + Left Quarter + Outer Tailgate + Outer Front Bulkhead) ===
  const oPos: number[] = [];
  const oUvs: number[] = [];
  const oIdx: number[] = [];

  const pushSideLoft = (side: -1 | 1) => {
    const ringLen = 7;
    const baseVertex = oPos.length / 3;

    for (let s = 0; s < nS; s++) {
      const st = stations[s];
      const ay = evaluateWheelArchY(st.z, rearArch);
      const inArch = ay > st.yBottom + 0.002;
      const yBot = inArch ? Math.min(ay, st.yTopEdge - 0.07) : st.yBottom;
      const availH = Math.max(0.06, st.yTopEdge - yBot);
      const yLower = yBot + availH * 0.26;
      const yMid = Math.max(st.yMid, yBot + availH * 0.52);
      const yUpper = yMid + (st.yTopEdge - yMid) * 0.65;

      const archSwell = inArch ? smoothstep(st.yBottom, st.yBottom + 0.22, yBot) * 0.022 : 0;
      const xBot = (inArch ? st.halfWidthMid * 0.99 : st.halfWidthBottom) + archSwell;
      const xMid = st.halfWidthMid + archSwell * 0.8;
      const xTop = st.halfWidthTop;
      const xInnerRail = Math.max(0.25, xTop - wallThickness);
      const xLip = Math.max(0.08, xBot - lipDepth);
      const yLip = yBot + (inArch ? 0.016 : 0.006);

      // Right (-1): wrap inner-lip -> bottom -> mid -> top -> inner-rail (upward along outer face!)
      // Left (+1): wrap inner-rail -> top -> mid -> bottom -> inner-lip (downward along outer face -> outward normals!)
      const raw: Array<[number, number]> = [
        [side * xLip, yLip],
        [side * xBot, yBot],
        [side * (xBot * 0.45 + xMid * 0.55), yLower],
        [side * xMid, yMid],
        [side * (xMid * 0.96), yUpper],
        [side * xTop, st.yTopEdge],
        [side * xInnerRail, st.yTopEdge + 0.004]
      ];
      if (side === 1) raw.reverse();

      const u = (st.z - zMinUV) / Math.max(0.01, zMaxUV - zMinUV);
      for (let r = 0; r < ringLen; r++) {
        const [x, y] = raw[r];
        oPos.push(x, y, st.z);
        oUvs.push(u, (y - yMinUV) / Math.max(0.01, yMaxUV - yMinUV));
      }
    }

    for (let s = 0; s < nS - 1; s++) {
      const rowA = baseVertex + s * ringLen;
      const rowB = baseVertex + (s + 1) * ringLen;
      for (let r = 0; r < ringLen - 1; r++) {
        const a = rowA + r;
        const b = rowA + r + 1;
        const c = rowB + r + 1;
        const d = rowB + r;
        oIdx.push(a, d, c);
        oIdx.push(a, c, b);
      }
    }
  };

  pushSideLoft(-1);
  pushSideLoft(1);

  // Helper to add a flat sculpted painted quad panel (rear tailgate outer face + front cab-gap bulkhead)
  const addQuad = (
    posArr: number[],
    uvArr: number[],
    idxArr: number[],
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number],
    uv0: [number, number],
    uv1: [number, number],
    uv2: [number, number],
    uv3: [number, number]
  ) => {
    const b = posArr.length / 3;
    posArr.push(...p0, ...p1, ...p2, ...p3);
    uvArr.push(...uv0, ...uv1, ...uv2, ...uv3);
    idxArr.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };

  // Sculpted Rear Tailgate outer face (facing -Z at stations[0])
  const stRear = stations[0];
  const zTg = stRear.z;
  const tgTopY = stRear.yTopEdge;
  const tgMidY = stRear.yMid;
  const tgBotY = stRear.yBottom;
  const uRear = (zTg - zMinUV) / Math.max(0.01, zMaxUV - zMinUV);
  const vBot = (tgBotY - yMinUV) / Math.max(0.01, yMaxUV - yMinUV);
  const vMid = (tgMidY - yMinUV) / Math.max(0.01, yMaxUV - yMinUV);
  const vTop = (tgTopY - yMinUV) / Math.max(0.01, yMaxUV - yMinUV);

  // Lower half of outer tailgate (slight inward tuck toward bumper)
  addQuad(
    oPos, oUvs, oIdx,
    [-stRear.halfWidthBottom, tgBotY, zTg + 0.015],
    [-stRear.halfWidthMid, tgMidY, zTg - 0.008],
    [stRear.halfWidthMid, tgMidY, zTg - 0.008],
    [stRear.halfWidthBottom, tgBotY, zTg + 0.015],
    [uRear, vBot], [uRear, vMid], [uRear, vMid], [uRear, vBot]
  );
  // Upper half of outer tailgate
  addQuad(
    oPos, oUvs, oIdx,
    [-stRear.halfWidthMid, tgMidY, zTg - 0.008],
    [-stRear.halfWidthTop, tgTopY, zTg + 0.010],
    [stRear.halfWidthTop, tgTopY, zTg + 0.010],
    [stRear.halfWidthMid, tgMidY, zTg - 0.008],
    [uRear, vMid], [uRear, vTop], [uRear, vTop], [uRear, vMid]
  );
  // Tailgate top painted sill lip
  addQuad(
    oPos, oUvs, oIdx,
    [-stRear.halfWidthTop, tgTopY, zTg + 0.010],
    [-stRear.halfWidthTop, tgTopY + 0.004, zTg + 0.095],
    [stRear.halfWidthTop, tgTopY + 0.004, zTg + 0.095],
    [stRear.halfWidthTop, tgTopY, zTg + 0.010],
    [uRear, vTop], [uRear, vTop], [uRear, vTop], [uRear, vTop]
  );

  // Outer Front Bulkhead face (facing +Z toward cab rear wall at stations[nS-1])
  const stFront = stations[nS - 1];
  const zFr = stFront.z;
  const uFr = (zFr - zMinUV) / Math.max(0.01, zMaxUV - zMinUV);
  const vFBot = (stFront.yBottom - yMinUV) / Math.max(0.01, yMaxUV - yMinUV);
  const vFTop = (stFront.yTopEdge - yMinUV) / Math.max(0.01, yMaxUV - yMinUV);
  addQuad(
    oPos, oUvs, oIdx,
    [stFront.halfWidthBottom, stFront.yBottom, zFr],
    [stFront.halfWidthTop, stFront.yTopEdge, zFr],
    [-stFront.halfWidthTop, stFront.yTopEdge, zFr],
    [-stFront.halfWidthBottom, stFront.yBottom, zFr],
    [uFr, vFBot], [uFr, vFTop], [uFr, vFTop], [uFr, vFBot]
  );

  const outerPaintGeo = new THREE.BufferGeometry();
  outerPaintGeo.setAttribute('position', new THREE.Float32BufferAttribute(oPos, 3));
  outerPaintGeo.setAttribute('uv', new THREE.Float32BufferAttribute(oUvs, 2));
  outerPaintGeo.setIndex(oIdx);
  outerPaintGeo.computeVertexNormals();

  // === 2. HOLLOW INNER BEDLINER TUB (Lowered Floor + Inner Side Walls + Inner Wheelhouse Tubs + Bulkheads) ===
  const iPos: number[] = [];
  const iUvs: number[] = [];
  const iIdx: number[] = [];

  const zBedBack = zTg + 0.092;
  const zBedFront = zFr - 0.075;
  const bedZSteps = 18;

  // Inner cross-section U-channel: 10 points from Right top rail -> Right inner wall -> Right wheelhouse bump
  // -> Corrugated floor across center -> Left wheelhouse bump -> Left inner wall -> Left top rail
  const innerRingPts = 10;
  for (let s = 0; s <= bedZSteps; s++) {
    const tZ = s / bedZSteps;
    const z = zBedBack + (zBedFront - zBedBack) * tZ;
    const st = interpolateStation(baseStations, z);
    const xInner = Math.max(0.42, st.halfWidthTop - wallThickness);
    const yRail = st.yTopEdge + 0.002;

    // Realistic sculpted inner wheelhouse tub hump inside the bed right above the rear axle!
    const dzWheel = Math.abs(z - rearArch.zCenter);
    const whInfluence = dzWheel < rearArch.radius * 0.92
      ? Math.sqrt(Math.max(0, 1 - Math.pow(dzWheel / (rearArch.radius * 0.92), 2)))
      : 0;
    const whH = whInfluence * 0.21;
    const whW = whInfluence * 0.16;

    const ring: Array<[number, number]> = [
      [-xInner, yRail],                                         // 0: Right inner rail top
      [-xInner, bedFloorY + whH + 0.02],                        // 1: Right inner wall
      [-(xInner - whW), bedFloorY + whH],                       // 2: Right wheelhouse tub inner crest
      [-(xInner - whW - 0.02), bedFloorY],                      // 3: Right floor edge
      [-xInner * 0.36, bedFloorY],                              // 4: Floor right-center
      [xInner * 0.36, bedFloorY],                               // 5: Floor left-center
      [xInner - whW - 0.02, bedFloorY],                         // 6: Left floor edge
      [xInner - whW, bedFloorY + whH],                          // 7: Left wheelhouse tub inner crest
      [xInner, bedFloorY + whH + 0.02],                         // 8: Left inner wall
      [xInner, yRail]                                           // 9: Left inner rail top
    ];

    for (let r = 0; r < innerRingPts; r++) {
      iPos.push(ring[r][0], ring[r][1], z);
      iUvs.push(r / (innerRingPts - 1) * 2.0, tZ * 2.5);
    }
  }

  for (let s = 0; s < bedZSteps; s++) {
    const rowA = s * innerRingPts;
    const rowB = (s + 1) * innerRingPts;
    for (let r = 0; r < innerRingPts - 1; r++) {
      const a = rowA + r;
      const b = rowA + r + 1;
      const c = rowB + r + 1;
      const d = rowB + r;
      iIdx.push(a, d, c);
      iIdx.push(a, c, b);
    }
  }

  // Inner Front Bulkhead Wall (facing -Z into the cargo bed)
  const xInFr = Math.max(0.42, stFront.halfWidthTop - wallThickness);
  const yRailFr = stFront.yTopEdge + 0.002;
  addQuad(
    iPos, iUvs, iIdx,
    [-xInFr, bedFloorY, zBedFront],
    [-xInFr, yRailFr, zBedFront],
    [xInFr, yRailFr, zBedFront],
    [xInFr, bedFloorY, zBedFront],
    [0, 0], [0, 1], [2, 1], [2, 0]
  );
  // Top cap of front bed bulkhead
  addQuad(
    iPos, iUvs, iIdx,
    [-xInFr, yRailFr, zBedFront],
    [-stFront.halfWidthTop, stFront.yTopEdge, zFr],
    [stFront.halfWidthTop, stFront.yTopEdge, zFr],
    [xInFr, yRailFr, zBedFront],
    [0, 0], [0, 0.2], [2, 0.2], [2, 0]
  );

  // Inner Tailgate Face (facing +Z into the cargo bed)
  const xInRr = Math.max(0.42, stRear.halfWidthTop - wallThickness);
  const yRailRr = stRear.yTopEdge + 0.002;
  addQuad(
    iPos, iUvs, iIdx,
    [xInRr, bedFloorY, zBedBack],
    [xInRr, yRailRr, zBedBack],
    [-xInRr, yRailRr, zBedBack],
    [-xInRr, bedFloorY, zBedBack],
    [0, 0], [0, 1], [2, 1], [2, 0]
  );

  const innerBedlinerGeo = new THREE.BufferGeometry();
  innerBedlinerGeo.setAttribute('position', new THREE.Float32BufferAttribute(iPos, 3));
  innerBedlinerGeo.setAttribute('uv', new THREE.Float32BufferAttribute(iUvs, 2));
  innerBedlinerGeo.setIndex(iIdx);
  innerBedlinerGeo.computeVertexNormals();

  return { outerPaintGeo, innerBedlinerGeo };
}

/**
 * Builds a recessed dark inner wheelhouse fender liner arch spanning behind the open wheel arch cutout.
 * Bridges cleanly from outer fender return lip inward toward the frame apron while leaving the bottom
 * and suspension bay completely open so coilovers, A-arms & calipers remain clearly visible!
 */
export function buildWheelWellLiner(
  arch: WheelArchCutout,
  outerX: number,
  innerX: number,
  side: -1 | 1
): THREE.BufferGeometry {
  const segs = 16;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const xOut = side * outerX;
  const xIn = side * innerX;
  const rInner = arch.radius + 0.02;

  for (let i = 0; i <= segs; i++) {
    const t = i / segs; // 0 (rear) -> 1 (front)
    const cosU = -Math.cos(t * Math.PI); // -1..+1
    const zOut = arch.zCenter + cosU * (arch.radius + 0.015);
    const zIn = arch.zCenter + cosU * rInner;

    const yArch = evaluateWheelArchY(arch.zCenter + cosU * (arch.radius * 0.995), arch);
    const yOut = Number.isFinite(yArch) ? yArch + 0.018 : arch.yBase + 0.01;
    // Liner arches slightly higher inside the fender cavity for maximum bump clearance!
    const yIn = yOut + 0.055 * Math.sin(t * Math.PI);

    // Order outer -> inner so normals face downward into wheel well
    if (side === 1) {
      positions.push(xOut, yOut, zOut, xIn, yIn, zIn);
    } else {
      positions.push(xIn, yIn, zIn, xOut, yOut, zOut);
    }
    uvs.push(t, 0, t, 1);
  }

  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 3;
    const d = a + 2;
    indices.push(a, d, c, a, c, b);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a compound-curved automotive windshield mesh bowing gently forward in the center
 * so it sits 100% flush with curved roof headers and aerodynamic raked A-pillars!
 */
export function buildCurvedWindshield(
  halfWidthBot: number,
  halfWidthTop: number,
  yBot: number,
  yTop: number,
  zBot: number,
  zTop: number,
  centerBowZ = 0.055,
  centerCrownY = 0.022
): THREE.BufferGeometry {
  const segX = 12;
  const segY = 4;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= segY; iy++) {
    const v = iy / segY; // 0 = cowl bottom, 1 = roof header top
    const hw = halfWidthBot + (halfWidthTop - halfWidthBot) * v;
    const yBase = yBot + (yTop - yBot) * v;
    const zBase = zBot + (zTop - zBot) * v;
    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX; // 0 (-X) -> 1 (+X)
      const s = u * 2 - 1; // -1..+1
      const x = s * hw;
      const archFactor = 1 - s * s; // 1 at center, 0 at A-pillar edges
      const z = zBase + archFactor * centerBowZ;
      const y = yBase + archFactor * centerCrownY * (0.4 + 0.6 * v);
      positions.push(x, y, z);
      uvs.push(u, v);
    }
  }

  const stride = segX + 1;
  for (let iy = 0; iy < segY; iy++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = a + stride + 1;
      const d = a + stride;
      // Front-facing (+Z / +Y outward normal)
      indices.push(a, b, c, a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates baked automotive panel-line, door-seam, fuel-cap, character-crease & lower trail-dust texture!
 * Multiplied with paintMaterial.color so changing car paint color preserves crisp black panel gaps & subtle dirt!
 */
export function createBodyPanelDetailTexture(isRanger: boolean): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const W = 1024;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;

  // Pure white base so material paint color shines accurately
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  // Subtle automotive studio side-body vertical highlight & shadow curve (makes sculpted steel pop!)
  const bodyGrad = ctx.createLinearGradient(0, 0, 0, H);
  bodyGrad.addColorStop(0.0, '#ffffff');
  bodyGrad.addColorStop(0.24, '#f8fafc');
  bodyGrad.addColorStop(0.35, '#d6dce3'); // sculpted upper shoulder crease shadow
  bodyGrad.addColorStop(0.41, '#ffffff'); // crisp sunlit highlight under character line
  bodyGrad.addColorStop(0.74, '#e6ebf0');
  bodyGrad.addColorStop(0.89, '#bdb5a7'); // subtle lower rocker trail dust
  bodyGrad.addColorStop(1.0, '#857766');  // light off-road dust film at very bottom sill
  ctx.fillStyle = bodyGrad;
  ctx.fillRect(0, 0, W, H);

  const drawSeam = (u1: number, v1: number, u2: number, v2: number, width = 3, alpha = 0.72) => {
    ctx.strokeStyle = `rgba(14, 18, 24, ${alpha})`;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(u1 * W, (1 - v1) * H);
    ctx.lineTo(u2 * W, (1 - v2) * H);
    ctx.stroke();
  };

  // Cab-to-bed vertical gap (aligned to exact cabRearZ / bedFrontZ pickup gap at u = 0.32)
  drawSeam(0.32, 0.04, 0.32, 0.96, 5.5, 0.90);

  // Rear door & front door vertical panel shutlines (U=0 rear, U=1 front)
  drawSeam(0.493, 0.08, 0.493, 0.92, 3.0, 0.72); // B-pillar door split (aligned to exact B-pillar Z)
  drawSeam(0.720, 0.08, 0.715, 0.92, 3.0, 0.72); // Front door / front fender seam
  // Hood shutline along front fender upper shoulder
  drawSeam(0.715, 0.87, 0.975, 0.77, 2.8, 0.68);
  // Subtle lower rocker sculpt crease across cab doors
  drawSeam(0.33, 0.17, 0.71, 0.17, 2.4, 0.42);

  // Subtle realistic trail dust speckle along very bottom rocker panel
  let seed = isRanger ? 1337 : 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 650; i++) {
    const x = rand() * W;
    const y = H * (0.80 + rand() * 0.20);
    const a = (y / H - 0.78) * 0.55;
    ctx.fillStyle = `rgba(92, 76, 56, ${a.toFixed(2)})`;
    ctx.fillRect(x, y, 2 + rand() * 4.5, 1.5 + rand() * 2.8);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  // Matching Roughness Map: mirror clearcoat on top (~0.18), dusty matte along bottom rocker (~0.78)
  const rc = document.createElement('canvas');
  rc.width = 256;
  rc.height = 128;
  const rctx = rc.getContext('2d')!;
  const rg = rctx.createLinearGradient(0, 0, 0, 128);
  rg.addColorStop(0.0, '#2a2a2a');
  rg.addColorStop(0.76, '#323232');
  rg.addColorStop(0.91, '#9c9c9c');
  rg.addColorStop(1.0, '#d2d2d2');
  rctx.fillStyle = rg;
  rctx.fillRect(0, 0, 256, 128);
  const roughnessMap = new THREE.CanvasTexture(rc);

  return { map, roughnessMap };
}
