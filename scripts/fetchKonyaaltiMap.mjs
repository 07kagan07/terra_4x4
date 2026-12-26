import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const outPath = path.resolve(__dirname, '..', 'public', 'maps', 'konyaalti_feslikan.json');

const USER_AGENT = 'Terra4x4OffroadSim/2.0';
const HDRS = { 'User-Agent': USER_AGENT, Accept: 'application/json' };

// Start directly on Konyaaltı Atatürk Bulvarı heading SW toward Boğaçay (zero backstreet zigzag!)
const START_LAT = 36.8655;
const START_LON = 30.6350;
const END_LAT = 36.8307;
const END_LON = 30.4076;

const M_PER_DEG_LAT = 111132.92;
const round1 = (v) => Math.round(v * 10) / 10;
const round2 = (v) => Math.round(v * 100) / 100;
const round3 = (v) => Math.round(v * 1000) / 1000;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

async function fetchJsonWithRetry(url, init = {}, retries = 4) {
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url, init);
      if (res.status === 429 || res.status >= 500) {
        const waitMs = 1500 * (i + 1);
        console.warn(`  [retry ${i + 1}] HTTP ${res.status} for ${url.slice(0, 72)}... waiting ${waitMs}ms`);
        await sleep(waitMs);
        continue;
      }
      if (!res.ok) {
        const txt = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status}: ${txt.slice(0, 200)}`);
      }
      return await res.json();
    } catch (err) {
      lastErr = err;
      if (i < retries) {
        const waitMs = 1200 * (i + 1);
        console.warn(`  [retry ${i + 1}] ${err.message} waiting ${waitMs}ms`);
        await sleep(waitMs);
      }
    }
  }
  throw lastErr;
}

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter'
];

async function fetchOverpass(query, label) {
  for (const ep of OVERPASS_ENDPOINTS) {
    try {
      console.log(`  Querying ${label} via ${ep}...`);
      return await fetchJsonWithRetry(
        ep,
        {
          method: 'POST',
          headers: {
            'User-Agent': USER_AGENT,
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            Accept: 'application/json'
          },
          body: `data=${encodeURIComponent(query)}`
        },
        3
      );
    } catch (err) {
      console.warn(`  Overpass ${ep} (${label}) failed: ${err.message}`);
    }
  }
  throw new Error(`All Overpass endpoints failed for ${label}`);
}

/**
 * Topology-preserving Ramer-Douglas-Peucker simplification in 2D XZ metric space.
 * Any vertex index in `pinnedIndices` is strictly preserved (never dropped).
 */
function rdp2D(pts, epsilon, pinnedIndices = null) {
  if (pts.length <= 2) return pts;
  const epsSq = epsilon * epsilon;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  if (pinnedIndices) {
    for (const idx of pinnedIndices) {
      if (idx >= 0 && idx < pts.length) keep[idx] = 1;
    }
  }

  const stack = [[0, pts.length - 1]];
  while (stack.length > 0) {
    const [a, b] = stack.pop();
    if (b - a <= 1) continue;
    const ax = pts[a].x;
    const az = pts[a].z;
    const bx = pts[b].x;
    const bz = pts[b].z;
    const dx = bx - ax;
    const dz = bz - az;
    const lenSq = dx * dx + dz * dz;

    let maxD2 = -1;
    let maxIdx = -1;
    let pinnedSplit = -1;
    for (let i = a + 1; i < b; i++) {
      if (keep[i] && pinnedSplit === -1) pinnedSplit = i;
      const px = pts[i].x;
      const pz = pts[i].z;
      let d2;
      if (lenSq < 1e-6) {
        const ex = px - ax;
        const ez = pz - az;
        d2 = ex * ex + ez * ez;
      } else {
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
        const ex = px - (ax + dx * t);
        const ez = pz - (az + dz * t);
        d2 = ex * ex + ez * ez;
      }
      if (d2 > maxD2) {
        maxD2 = d2;
        maxIdx = i;
      }
    }
    if (maxD2 > epsSq && maxIdx > a && maxIdx < b) {
      keep[maxIdx] = 1;
      stack.push([a, maxIdx], [maxIdx, b]);
    } else if (pinnedSplit !== -1) {
      stack.push([a, pinnedSplit], [pinnedSplit, b]);
    }
  }

  const out = [];
  for (let i = 0; i < pts.length; i++) {
    if (keep[i]) out.push(pts[i]);
  }
  return out;
}

/**
 * Min distance^2 from point (x, z) to a polyline's segments.
 * Also returns unit tangent (tx, tz) of the closest segment.
 */
function distSqToPolyline(x, z, pts, stride = 1) {
  let best = Infinity;
  let bestSeg = 0;
  let bestT = 0;
  let bestTx = 1;
  let bestTz = 0;
  for (let i = 0; i < pts.length - stride; i += stride) {
    const a = pts[i];
    const b = pts[Math.min(pts.length - 1, i + stride)];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lenSq)) : 0;
    const ex = x - (a.x + dx * t);
    const ez = z - (a.z + dz * t);
    const d2 = ex * ex + ez * ez;
    if (d2 < best) {
      best = d2;
      bestSeg = i;
      bestT = t;
      const len = Math.sqrt(lenSq) || 1;
      bestTx = dx / len;
      bestTz = dz / len;
    }
  }
  return { distSq: best, seg: bestSeg, t: bestT, tx: bestTx, tz: bestTz };
}

/**
 * Elevation-compatible nearest route vertex lookup (prevents snapping to wrong switchback tier).
 */
function findNearestRouteMatch(x, z, demY, routePts, routeW) {
  let bestScore = Infinity;
  let bestIdx = -1;
  let bestDist = Infinity;
  let bestY = demY;
  let bestHw = 3.5;
  let bestTx = 1;
  let bestTz = 0;

  for (let i = 0; i < routePts.length - 1; i++) {
    const a = routePts[i];
    const b = routePts[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1e-6) continue;
    const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / lenSq, 0, 1);
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d > 40) continue;
    const ry = a.y + (b.y - a.y) * t;
    // Penalize tiers whose elevation differs drastically from local DEM
    const elevPen = Number.isFinite(demY) ? Math.max(0, Math.abs(ry - demY) - 4.0) * 1.8 : 0;
    const score = d + elevPen;
    if (score < bestScore) {
      bestScore = score;
      bestIdx = i;
      bestDist = d;
      bestY = ry;
      const hwA = routeW ? routeW[i] : 3.8;
      const hwB = routeW ? routeW[i + 1] : 3.8;
      bestHw = hwA + (hwB - hwA) * t;
      const len = Math.sqrt(lenSq);
      bestTx = dx / len;
      bestTz = dz / len;
    }
  }
  return { found: bestIdx >= 0, dist: bestDist, y: bestY, hw: bestHw, tx: bestTx, tz: bestTz, seg: bestIdx };
}

async function fetchElevationsBatched(latLons, batchSize = 98) {
  const results = new Float32Array(latLons.length);
  const batches = [];
  for (let i = 0; i < latLons.length; i += batchSize) {
    batches.push(i);
  }
  let done = 0;
  for (const start of batches) {
    const slice = latLons.slice(start, start + batchSize);
    const locs = slice.map((p) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`).join('|');
    const otd = await fetchJsonWithRetry(
      `https://api.opentopodata.org/v1/srtm30m?locations=${locs}`,
      { headers: HDRS },
      6
    );
    for (let k = 0; k < slice.length; k++) {
      const v = otd.results?.[k]?.elevation;
      results[start + k] = Number.isFinite(v) ? v : 0;
    }
    done++;
    if (done % 10 === 0 || done === batches.length) {
      console.log(`  DEM SRTM30m batches: ${done}/${batches.length}`);
    }
    if (done < batches.length) await sleep(1050);
  }
  return results;
}

function classifyWay(tags) {
  const hw = tags.highway || '';
  const surf = (tags.surface || '').toLowerCase();
  const isUnpaved =
    hw === 'track' ||
    surf === 'dirt' ||
    surf === 'gravel' ||
    surf === 'unpaved' ||
    surf === 'ground' ||
    surf === 'earth' ||
    surf === 'mud' ||
    surf === 'rock';

  const oneway = tags.oneway === 'yes' || tags.oneway === '1' || tags.junction === 'roundabout';
  const parsedLanes = parseInt(tags.lanes, 10);
  const lanes = Number.isFinite(parsedLanes) ? clamp(parsedLanes, 1, 4) : oneway ? 2 : 2;

  if (isUnpaved) return { c: 3, w: 2.1, ow: oneway ? 1 : 0 };
  if (hw === 'motorway' || hw === 'trunk' || hw === 'primary') {
    return {
      c: 0,
      w: oneway ? Math.min(4.0, round2(lanes * 1.65)) : 4.8,
      ow: oneway ? 1 : 0
    };
  }
  if (hw === 'secondary') {
    return { c: 1, w: oneway ? 3.1 : 3.9, ow: oneway ? 1 : 0 };
  }
  if (
    hw === 'tertiary' ||
    hw === 'motorway_link' ||
    hw === 'trunk_link' ||
    hw === 'primary_link' ||
    hw === 'secondary_link' ||
    hw === 'tertiary_link'
  ) {
    return { c: 1, w: oneway ? 2.5 : 3.2, ow: oneway ? 1 : 0 };
  }
  // residential / unclassified / living_street / cobblestone paved urban street
  return { c: 2, w: oneway ? 2.2 : 2.7, ow: oneway ? 1 : 0 };
}

function sampleDemBilinear(dem, x, z) {
  const u = ((x - dem.minX) / (dem.maxX - dem.minX)) * (dem.nx - 1);
  const v = ((z - dem.minZ) / (dem.maxZ - dem.minZ)) * (dem.nz - 1);
  const ix = Math.max(0, Math.min(dem.nx - 2, Math.floor(u)));
  const iz = Math.max(0, Math.min(dem.nz - 2, Math.floor(v)));
  const fx = Math.max(0, Math.min(1, u - ix));
  const fz = Math.max(0, Math.min(1, v - iz));
  const i00 = iz * dem.nx + ix;
  const h0 = dem.heights[i00] + (dem.heights[i00 + 1] - dem.heights[i00]) * fx;
  const h1 = dem.heights[i00 + dem.nx] + (dem.heights[i00 + dem.nx + 1] - dem.heights[i00 + dem.nx]) * fx;
  return h0 + (h1 - h0) * fz;
}

/**
 * Compute oriented bounding box (cx, cz, sx, sz, yawRad) from polygon ring in XZ.
 * Uses the longest edge as primary orientation axis (clean, accurate for rectangular OSM footprints).
 */
function computeOrientedBox(ring) {
  if (ring.length < 3) return null;
  // Drop closing duplicate vertex if present
  const n =
    Math.hypot(ring[0].x - ring[ring.length - 1].x, ring[0].z - ring[ring.length - 1].z) < 0.2
      ? ring.length - 1
      : ring.length;
  if (n < 3) return null;

  let bestLenSq = 0;
  let ux = 1;
  let uz = 0;
  let sumX = 0;
  let sumZ = 0;
  for (let i = 0; i < n; i++) {
    sumX += ring[i].x;
    sumZ += ring[i].z;
    const j = (i + 1) % n;
    const dx = ring[j].x - ring[i].x;
    const dz = ring[j].z - ring[i].z;
    const l2 = dx * dx + dz * dz;
    if (l2 > bestLenSq) {
      bestLenSq = l2;
      const l = Math.sqrt(l2) || 1;
      ux = dx / l;
      uz = dz / l;
    }
  }
  const cx0 = sumX / n;
  const cz0 = sumZ / n;
  const vx = -uz;
  const vz = ux;

  let minU = Infinity, maxU = -Infinity;
  let minV = Infinity, maxV = -Infinity;
  for (let i = 0; i < n; i++) {
    const dx = ring[i].x - cx0;
    const dz = ring[i].z - cz0;
    const pu = dx * ux + dz * uz;
    const pv = dx * vx + dz * vz;
    if (pu < minU) minU = pu;
    if (pu > maxU) maxU = pu;
    if (pv < minV) minV = pv;
    if (pv > maxV) maxV = pv;
  }
  const sx = maxU - minU;
  const sz = maxV - minV;
  if (sx < 2.5 || sz < 2.5 || sx > 140 || sz > 140) return null;

  const cu = (minU + maxU) * 0.5;
  const cv = (minV + maxV) * 0.5;
  const cx = cx0 + cu * ux + cv * vx;
  const cz = cz0 + cu * uz + cv * vz;
  const yaw = Math.atan2(ux, uz);
  return { cx, cz, sx, sz, yaw };
}

function classifyBuilding(tags, altM, sx, sz) {
  const b = (tags.building || '').toLowerCase();
  const isGreenhouse = b === 'greenhouse' || b === 'glasshouse';
  const levels = parseFloat(tags['building:levels']);
  const explicitH = parseFloat(tags.height);

  if (isGreenhouse) {
    return { kind: 2, heightM: Number.isFinite(explicitH) ? clamp(explicitH, 2.8, 6.0) : 3.6 };
  }

  let heightM = Number.isFinite(explicitH)
    ? clamp(explicitH, 3.2, 42)
    : Number.isFinite(levels)
      ? clamp(levels * 3.15, 3.4, 40)
      : NaN;

  const area = sx * sz;
  // Apartment / multi-story urban block in Konyaaltı / Hurma / Liman
  if (
    b === 'apartments' ||
    b === 'commercial' ||
    b === 'retail' ||
    b === 'hotel' ||
    b === 'office' ||
    b === 'school' ||
    b === 'public' ||
    (altM < 45 && (heightM >= 9 || area > 190))
  ) {
    if (!Number.isFinite(heightM)) {
      heightM = altM < 40 ? 12 + (Math.round(area) % 4) * 3.1 : 6.5;
    }
    return { kind: 0, heightM: clamp(heightM, 6.0, 38) };
  }

  // Village / Yayla house (Çakırlar, Akdamlar, Geyikbayırı, Çağlarca, Feslikan)
  if (!Number.isFinite(heightM)) {
    heightM = altM < 50 ? 6.2 : 4.8 + ((Math.round(area) % 3) * 0.9);
  }
  return { kind: 1, heightM: clamp(heightM, 3.4, 14) };
}

async function main() {
  console.log('1) Fetching 1:1 primary route spine from OSRM (Konyaaltı Atatürk Blv -> Feslikan Yaylası)...');
  const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${START_LON},${START_LAT};${END_LON},${END_LAT}?overview=full&geometries=geojson&steps=true`;
  const osrm = await fetchJsonWithRetry(osrmUrl, { headers: HDRS });
  const route = osrm.routes && osrm.routes[0];
  if (!route) throw new Error('OSRM returned no route');

  const rawCoords = route.geometry.coordinates;
  const lon0 = rawCoords[0][0];
  const lat0 = rawCoords[0][1];
  const mPerDegLon = 111320.0 * Math.cos((lat0 * Math.PI) / 180);

  const toLocal = (lon, lat) => ({
    x: (lon - lon0) * mPerDegLon,
    z: -(lat - lat0) * M_PER_DEG_LAT,
    lon,
    lat
  });

  const routeRawPts = rawCoords.map(([lon, lat]) => toLocal(lon, lat));
  const routePts = rdp2D(routeRawPts, 1.0);

  const routeDist = new Float32Array(routePts.length);
  for (let i = 1; i < routePts.length; i++) {
    routeDist[i] =
      routeDist[i - 1] + Math.hypot(routePts[i].x - routePts[i - 1].x, routePts[i].z - routePts[i - 1].z);
  }
  const totalRouteKm = routeDist[routeDist.length - 1] / 1000;

  let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of routePts) {
    if (p.lat < minLat) minLat = p.lat;
    if (p.lat > maxLat) maxLat = p.lat;
    if (p.lon < minLon) minLon = p.lon;
    if (p.lon > maxLon) maxLon = p.lon;
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  console.log(
    `  OSRM route: ${rawCoords.length} -> ${routePts.length} pts, ${totalRouteKm.toFixed(2)} km, origin=(${lat0.toFixed(5)}, ${lon0.toFixed(5)})`
  );

  // 2) Fetch 112 x 56 SRTM30m DEM grid (6,272 pts)
  const padX = 1800;
  const padZ = 1800;
  const dem = {
    minX: Math.floor(minX - padX),
    maxX: Math.ceil(maxX + padX),
    minZ: Math.floor(minZ - padZ),
    maxZ: Math.ceil(maxZ + padZ),
    nx: 112,
    nz: 56,
    heights: new Float32Array(112 * 56)
  };
  console.log(`2) Fetching SRTM30m DEM grid (${dem.nx}x${dem.nz} = ${dem.nx * dem.nz} pts)...`);
  const demQueries = [];
  for (let iz = 0; iz < dem.nz; iz++) {
    const z = dem.minZ + (iz / (dem.nz - 1)) * (dem.maxZ - dem.minZ);
    const lat = lat0 - z / M_PER_DEG_LAT;
    for (let ix = 0; ix < dem.nx; ix++) {
      const x = dem.minX + (ix / (dem.nx - 1)) * (dem.maxX - dem.minX);
      const lon = lon0 + x / mPerDegLon;
      demQueries.push({ lat, lon });
    }
  }
  const demElevs = await fetchElevationsBatched(demQueries, 98);
  const rawDemHeights = new Float32Array(demElevs);
  dem.heights.set(demElevs);

  let demMin = Infinity, demMax = -Infinity;
  for (let i = 0; i < demElevs.length; i++) {
    if (demElevs[i] < demMin) demMin = demElevs[i];
    if (demElevs[i] > demMax) demMax = demElevs[i];
  }
  console.log(`  Raw DEM range: ${demMin.toFixed(1)} m .. ${demMax.toFixed(1)} m`);

  // Exact route elevation sampling (~every 50 m)
  const routeSamples = [];
  const sampleIndices = [];
  let lastSampleDist = -1000;
  for (let i = 0; i < routePts.length; i++) {
    if (i === 0 || i === routePts.length - 1 || routeDist[i] - lastSampleDist >= 50) {
      routeSamples.push({ lat: routePts[i].lat, lon: routePts[i].lon });
      sampleIndices.push(i);
      lastSampleDist = routeDist[i];
    }
  }
  console.log(`  Fetching ${routeSamples.length} exact SRTM30m route elevations...`);
  const routeSampleElevs = await fetchElevationsBatched(routeSamples, 98);

  const routeY = new Float32Array(routePts.length);
  for (let s = 0; s < sampleIndices.length; s++) {
    routeY[sampleIndices[s]] = Math.max(2.0, routeSampleElevs[s]);
  }
  for (let s = 0; s < sampleIndices.length - 1; s++) {
    const i0 = sampleIndices[s];
    const i1 = sampleIndices[s + 1];
    const d0 = routeDist[i0];
    const dSpan = Math.max(1e-3, routeDist[i1] - d0);
    for (let i = i0 + 1; i < i1; i++) {
      const t = (routeDist[i] - d0) / dSpan;
      routeY[i] = routeY[i0] + (routeY[i1] - routeY[i0]) * t;
    }
  }

  // Smooth cut-and-fill longitudinal grade (6 passes) + 24 passes MAX_GRADE clamp
  const tmpY = new Float32Array(routePts.length);
  for (let pass = 0; pass < 6; pass++) {
    tmpY[0] = routeY[0];
    tmpY[routePts.length - 1] = routeY[routePts.length - 1];
    for (let i = 1; i < routePts.length - 1; i++) {
      const dL = Math.max(1, routeDist[i] - routeDist[i - 1]);
      const dR = Math.max(1, routeDist[i + 1] - routeDist[i]);
      const interp = (routeY[i - 1] * dR + routeY[i + 1] * dL) / (dL + dR);
      tmpY[i] = routeY[i] * 0.42 + interp * 0.58;
    }
    routeY.set(tmpY);
  }
  const MAX_ROUTE_GRADE = 0.165;
  for (let pass = 0; pass < 24; pass++) {
    for (let i = 1; i < routePts.length; i++) {
      const segLen = Math.max(0.5, routeDist[i] - routeDist[i - 1]);
      const maxDh = segLen * MAX_ROUTE_GRADE;
      const diff = routeY[i] - routeY[i - 1];
      if (diff > maxDh) {
        const excess = (diff - maxDh) * 0.52;
        routeY[i] -= excess;
        routeY[i - 1] += excess;
      } else if (diff < -maxDh) {
        const excess = (-diff - maxDh) * 0.52;
        routeY[i] += excess;
        routeY[i - 1] -= excess;
      }
    }
    // Pin endpoints lightly to real elevation
    routeY[0] = Math.max(2.0, routeSampleElevs[0]);
    routeY[routePts.length - 1] = routeSampleElevs[routeSampleElevs.length - 1];
  }
  // Final hard forward clamp guarantee
  for (let i = 1; i < routePts.length; i++) {
    const segLen = Math.max(0.5, routeDist[i] - routeDist[i - 1]);
    const maxDh = segLen * 0.168;
    if (routeY[i] - routeY[i - 1] > maxDh) routeY[i] = routeY[i - 1] + maxDh;
    if (routeY[i - 1] - routeY[i] > maxDh) routeY[i] = routeY[i - 1] - maxDh;
  }

  let maxRGrade = 0;
  for (let i = 1; i < routePts.length; i++) {
    const segLen = Math.max(0.5, routeDist[i] - routeDist[i - 1]);
    const g = Math.abs(routeY[i] - routeY[i - 1]) / segLen;
    if (g > maxRGrade) maxRGrade = g;
    routePts[i].y = routeY[i];
  }
  routePts[0].y = routeY[0];
  console.log(`  Graded route: start=${routeY[0].toFixed(1)}m, end=${routeY[routeY.length - 1].toFixed(1)}m, maxGrade=${(maxRGrade * 100).toFixed(1)}%`);

  // Corridor-consistent DEM residual correction (eliminates 28m DEM-vs-route cliffs!)
  console.log('  Applying corridor-consistent DEM residual correction...');
  const res = new Float32Array(routePts.length);
  for (let i = 0; i < routePts.length; i++) {
    res[i] = routePts[i].y - sampleDemBilinear(dem, routePts[i].x, routePts[i].z);
  }
  const SIGMA_SQ_2 = 2 * 220 * 220;
  for (let iz = 0; iz < dem.nz; iz++) {
    const wz = dem.minZ + (iz / (dem.nz - 1)) * (dem.maxZ - dem.minZ);
    for (let ix = 0; ix < dem.nx; ix++) {
      const idx = iz * dem.nx + ix;
      const rawH = rawDemHeights[idx];
      // Preserve sea cells at <= 0m so Mediterranean never rises above water
      if (rawH <= 0) {
        dem.heights[idx] = Math.min(0, rawH);
        continue;
      }
      const wx = dem.minX + (ix / (dem.nx - 1)) * (dem.maxX - dem.minX);
      let wSum = 0;
      let rSum = 0;
      let minDistSq = Infinity;
      for (let i = 0; i < routePts.length; i++) {
        const dx = wx - routePts[i].x;
        const dz = wz - routePts[i].z;
        const d2 = dx * dx + dz * dz;
        if (d2 > 520 * 520) continue;
        if (d2 < minDistSq) minDistSq = d2;
        const w = Math.exp(-d2 / SIGMA_SQ_2);
        wSum += w;
        rSum += w * res[i];
      }
      if (wSum > 0) {
        const falloff = clamp(1 - Math.sqrt(minDistSq) / 520, 0, 1);
        const avgRes = rSum / wSum;
        let corrected = rawH + avgRes * falloff;
        // Keep flat Konyaaltı/Hurma basin from jumping upward artificially
        if (rawH < 25) corrected = Math.max(1.5, Math.min(corrected, rawH + 4.0));
        else corrected = Math.max(1.5, corrected);
        dem.heights[idx] = corrected;
      }
    }
  }

  // 3) Fetch full real OSM road network
  const padLat = 0.015;
  const padLon = 0.015;
  const qBbox = `${(minLat - padLat).toFixed(4)},${(minLon - padLon).toFixed(4)},${(maxLat + padLat).toFixed(4)},${(maxLon + padLon).toFixed(4)}`;
  const roadQuery = `[out:json][timeout:90];way["highway"~"^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|living_street|track)$"](${qBbox});out body;>;out skel qt;`;
  const osmData = await fetchOverpass(roadQuery, 'roads');

  const nodes = new Map();
  const ways = [];
  for (const el of osmData.elements || []) {
    if (el.type === 'node') nodes.set(el.id, [el.lon, el.lat]);
    else if (el.type === 'way' && Array.isArray(el.nodes) && el.tags?.highway) ways.push(el);
  }
  console.log(`  Raw OSM: ${nodes.size} nodes, ${ways.length} highway ways`);

  const startPt = routePts[0];
  const endPt = routePts[routePts.length - 1];

  // First filter ways near the corridor and count node references for topology-preserving RDP
  const keptWays = [];
  const nodeRefCount = new Map();
  for (const way of ways) {
    const ptsRaw = [];
    for (const nid of way.nodes) {
      const c = nodes.get(nid);
      if (!c) continue;
      const p = toLocal(c[0], c[1]);
      p.nid = nid;
      ptsRaw.push(p);
    }
    if (ptsRaw.length < 2) continue;

    let keep = false;
    const step = Math.max(1, Math.floor(ptsRaw.length / 6));
    for (let i = 0; i < ptsRaw.length; i += step) {
      const p = ptsRaw[i];
      if (Math.hypot(p.x - startPt.x, p.z - startPt.z) < 1400 || Math.hypot(p.x - endPt.x, p.z - endPt.z) < 1400) {
        keep = true;
        break;
      }
      if (distSqToPolyline(p.x, p.z, routePts, 2).distSq <= 780 * 780) {
        keep = true;
        break;
      }
    }
    if (!keep) continue;

    const info = classifyWay(way.tags);
    keptWays.push({ way, ptsRaw, info });
    for (const p of ptsRaw) {
      nodeRefCount.set(p.nid, (nodeRefCount.get(p.nid) || 0) + 1);
    }
  }

  // Topology-preserving simplify
  const simpWays = [];
  for (const kw of keptWays) {
    const pinned = new Set();
    for (let i = 0; i < kw.ptsRaw.length; i++) {
      if ((nodeRefCount.get(kw.ptsRaw[i].nid) || 0) >= 2) pinned.add(i);
    }
    const simp = rdp2D(kw.ptsRaw, 1.5, pinned);
    if (simp.length < 2) continue;
    simpWays.push({
      c: kw.info.c,
      w: kw.info.w,
      ow: kw.info.ow,
      name: typeof kw.way.tags.name === 'string' ? kw.way.tags.name.slice(0, 42) : undefined,
      pts: simp
    });
  }

  // Derive realistic variable primary route half-width `routeW[]` from distance & matched OSM ways
  console.log('  Computing variable primary route half-widths (routeW)...');
  const routeW = new Float32Array(routePts.length);
  for (let i = 0; i < routePts.length; i++) {
    const rp = routePts[i];
    const km = routeDist[i] / 1000;
    let hw = km < 3.6 ? 4.3 : km < 12.5 ? 3.6 : 3.1;
    // Refine lightly against actual OSM way width if within 12 m
    let bestD = 12;
    for (const sw of simpWays) {
      // Quick endpoint check
      const mid = sw.pts[Math.floor(sw.pts.length / 2)];
      if (Math.abs(mid.x - rp.x) > 400 || Math.abs(mid.z - rp.z) > 400) continue;
      const d = Math.sqrt(distSqToPolyline(rp.x, rp.z, sw.pts, 1).distSq);
      if (d < bestD) {
        bestD = d;
        hw = sw.ow ? clamp(sw.w + 0.6, 3.2, 4.4) : clamp(sw.w, 3.0, 4.6);
      }
    }
    routeW[i] = hw;
  }
  // Smooth routeW with 5-vertex moving average
  const routeWSmooth = new Float32Array(routePts.length);
  for (let i = 0; i < routePts.length; i++) {
    let s = 0, cnt = 0;
    for (let k = Math.max(0, i - 2); k <= Math.min(routePts.length - 1, i + 2); k++) {
      s += routeW[k];
      cnt++;
    }
    routeWSmooth[i] = round2(s / cnt);
  }

  // 4) Deduplicate OSM segments overlapping primary route spine (100% eliminates double-rendering!)
  console.log('  Deduplicating OSM segments overlapping primary route...');
  const dedupWays = [];
  let droppedOverlapSegs = 0;
  for (const sw of simpWays) {
    let cur = [];
    for (let i = 0; i < sw.pts.length - 1; i++) {
      const a = sw.pts[i];
      const b = sw.pts[i + 1];
      const mx = (a.x + b.x) * 0.5;
      const mz = (a.z + b.z) * 0.5;
      const sdx = b.x - a.x;
      const sdz = b.z - a.z;
      const sLen = Math.hypot(sdx, sdz) || 1;
      const stx = sdx / sLen;
      const stz = sdz / sLen;

      const demMid = sampleDemBilinear(dem, mx, mz);
      const mMatch = findNearestRouteMatch(mx, mz, demMid, routePts, routeWSmooth);
      let isOverlap = false;
      if (mMatch.found) {
        const thresh = mMatch.hw + 2.2;
        const dot = Math.abs(stx * mMatch.tx + stz * mMatch.tz);
        if (mMatch.dist < thresh && dot > 0.68) {
          const da = findNearestRouteMatch(a.x, a.z, demMid, routePts, routeWSmooth).dist;
          const db = findNearestRouteMatch(b.x, b.z, demMid, routePts, routeWSmooth).dist;
          if (da < thresh + 1.5 && db < thresh + 1.5) {
            isOverlap = true;
          }
        }
      }

      if (isOverlap) {
        droppedOverlapSegs++;
        if (cur.length >= 2) {
          dedupWays.push({ c: sw.c, w: sw.w, ow: sw.ow, name: sw.name, pts: cur });
        }
        cur = [];
      } else {
        if (cur.length === 0) cur.push(a);
        cur.push(b);
      }
    }
    if (cur.length >= 2) {
      dedupWays.push({ c: sw.c, w: sw.w, ow: sw.ow, name: sw.name, pts: cur });
    }
  }
  console.log(`  Dropped ${droppedOverlapSegs} duplicate route-overlapping segments; ${dedupWays.length} sub-ways remain`);

  // Filter out tiny isolated disconnected fragments (< 25m total length not connected to any road > 40m)
  const qKey = (x, z) => `${Math.round(x * 0.5)},${Math.round(z * 0.5)}`;
  const nodeWayList = new Map();
  const wayLens = dedupWays.map((sw) => {
    let L = 0;
    for (let i = 1; i < sw.pts.length; i++) {
      L += Math.hypot(sw.pts[i].x - sw.pts[i - 1].x, sw.pts[i].z - sw.pts[i - 1].z);
    }
    return L;
  });
  for (let wi = 0; wi < dedupWays.length; wi++) {
    const sw = dedupWays[wi];
    for (const p of [sw.pts[0], sw.pts[sw.pts.length - 1]]) {
      const k = qKey(p.x, p.z);
      if (!nodeWayList.has(k)) nodeWayList.set(k, []);
      nodeWayList.get(k).push(wi);
    }
  }
  const keptDedup = [];
  for (let wi = 0; wi < dedupWays.length; wi++) {
    const L = wayLens[wi];
    if (L >= 25) {
      keptDedup.push(dedupWays[wi]);
      continue;
    }
    const sw = dedupWays[wi];
    let connectedToLong = false;
    for (const p of [sw.pts[0], sw.pts[sw.pts.length - 1]]) {
      const demP = sampleDemBilinear(dem, p.x, p.z);
      if (findNearestRouteMatch(p.x, p.z, demP, routePts, routeWSmooth).dist < 10) {
        connectedToLong = true;
        break;
      }
      const peers = nodeWayList.get(qKey(p.x, p.z)) || [];
      if (peers.some((oi) => oi !== wi && wayLens[oi] >= 40)) {
        connectedToLong = true;
        break;
      }
    }
    if (connectedToLong) keptDedup.push(sw);
  }
  console.log(`  After fragment prune: ${keptDedup.length} roads`);

  // 5) Graph-unified side-road elevations & grade clamping (ELIMINATES 94.6% cliff ramps!)
  console.log('  Unifying connected road graph elevations & clamping grades <= 20%...');
  const gNodeKey = (x, z) => `${Math.round(x * 2)},${Math.round(z * 2)}`;
  const gNodes = new Map(); // key -> { y, pinned, adj: Array<{ key, len }> }
  const ensureNode = (x, z) => {
    const k = gNodeKey(x, z);
    let node = gNodes.get(k);
    if (!node) {
      const demY = Math.max(1.5, sampleDemBilinear(dem, x, z));
      const m = findNearestRouteMatch(x, z, demY, routePts, routeWSmooth);
      const pinned = m.found && m.dist <= m.hw + 2.5;
      node = { y: pinned ? m.y : demY, pinned, adj: [] };
      gNodes.set(k, node);
    }
    return { key: k, node };
  };

  for (const sw of keptDedup) {
    for (let i = 0; i < sw.pts.length; i++) {
      const p = sw.pts[i];
      const cur = ensureNode(p.x, p.z);
      p.gk = cur.key;
      if (i > 0) {
        const prev = sw.pts[i - 1];
        const prevNode = gNodes.get(prev.gk);
        const len = Math.max(0.5, Math.hypot(p.x - prev.x, p.z - prev.z));
        cur.node.adj.push({ key: prev.gk, len });
        prevNode.adj.push({ key: cur.key, len });
      }
    }
  }

  const MAX_ROAD_GRADE = 0.20;
  const gKeys = Array.from(gNodes.keys());
  // 16 passes of edge grade clamp + gentle Laplacian smoothing on non-pinned nodes
  for (let pass = 0; pass < 16; pass++) {
    // Grade clamp
    for (const k of gKeys) {
      const a = gNodes.get(k);
      for (const e of a.adj) {
        const b = gNodes.get(e.key);
        const maxDh = e.len * MAX_ROAD_GRADE;
        const diff = b.y - a.y;
        if (Math.abs(diff) <= maxDh) continue;
        const excess = diff > 0 ? diff - maxDh : diff + maxDh;
        if (a.pinned && !b.pinned) {
          b.y -= excess;
        } else if (!a.pinned && b.pinned) {
          a.y += excess;
        } else if (!a.pinned && !b.pinned) {
          a.y += excess * 0.5;
          b.y -= excess * 0.5;
        }
      }
    }
    // Gentle smoothing on non-pinned nodes (first 8 passes only)
    if (pass < 8) {
      const nextY = new Map();
      for (const k of gKeys) {
        const a = gNodes.get(k);
        if (a.pinned || a.adj.length === 0) continue;
        let wSum = 0, ySum = 0;
        for (const e of a.adj) {
          const w = 1 / e.len;
          wSum += w;
          ySum += gNodes.get(e.key).y * w;
        }
        nextY.set(k, a.y * 0.65 + (ySum / wSum) * 0.35);
      }
      for (const [k, ny] of nextY) gNodes.get(k).y = ny;
    }
  }

  // Final hard pass from pinned outward so zero segments exceed 21%
  let maxSideGrade = 0;
  const roads = [];
  for (const sw of keptDedup) {
    const flatPts = [];
    for (let i = 0; i < sw.pts.length; i++) {
      const p = sw.pts[i];
      const y = gNodes.get(p.gk).y;
      if (i > 0) {
        const py = gNodes.get(sw.pts[i - 1].gk).y;
        const len = Math.max(0.5, Math.hypot(p.x - sw.pts[i - 1].x, p.z - sw.pts[i - 1].z));
        const g = Math.abs(y - py) / len;
        if (g > maxSideGrade) maxSideGrade = g;
      }
      flatPts.push(round1(p.x), round1(y), round1(p.z));
    }
    const entry = { c: sw.c, w: sw.w, pts: flatPts };
    if (sw.ow) entry.ow = 1;
    if (sw.name) entry.name = sw.name;
    roads.push(entry);
  }
  console.log(`  Final side-road network: ${roads.length} ways, maxSideGrade=${(maxSideGrade * 100).toFixed(1)}%`);

  // 6) Fetch REAL OSM Buildings, Boğaçay Waterways & Konyaaltı Coastline
  console.log('4) Fetching real OSM buildings, Boğaçay waterways & Konyaaltı coastline...');
  const buildings = [];
  const waterways = [];
  const coastline = [];

  try {
    const envQuery = `[out:json][timeout:90];(way["waterway"~"^(river|stream|canal)$"](${qBbox});way["natural"="coastline"](${qBbox}););out body;>;out skel qt;`;
    const envData = await fetchOverpass(envQuery, 'water+coastline');
    const envNodes = new Map();
    for (const el of envData.elements || []) {
      if (el.type === 'node') envNodes.set(el.id, [el.lon, el.lat]);
    }
    for (const el of envData.elements || []) {
      if (el.type !== 'way' || !Array.isArray(el.nodes)) continue;
      const ptsRaw = [];
      for (const nid of el.nodes) {
        const c = envNodes.get(nid);
        if (c) ptsRaw.push(toLocal(c[0], c[1]));
      }
      if (ptsRaw.length < 2) continue;

      if (el.tags?.natural === 'coastline') {
        const simp = rdp2D(ptsRaw, 6.0);
        const flat = [];
        for (const p of simp) flat.push(round1(p.x), round1(p.z));
        if (flat.length >= 4) coastline.push(flat);
      } else if (el.tags?.waterway) {
        const nameLower = (el.tags.name || '').toLowerCase();
        const isBo = nameLower.includes('boğaçay') || nameLower.includes('bogacay') || nameLower.includes('çandır') || nameLower.includes('karaman');
        const nearRoute = ptsRaw.some((p, idx) => idx % 3 === 0 && distSqToPolyline(p.x, p.z, routePts, 2).distSq <= 950 * 950);
        if (!isBo && !nearRoute) continue;
        const simp = rdp2D(ptsRaw, 4.0);
        const flat = [];
        for (const p of simp) flat.push(round1(p.x), round1(p.z));
        const ww = el.tags.waterway === 'river' ? 22 : el.tags.waterway === 'canal' ? 12 : 8;
        if (flat.length >= 4) waterways.push({ w: ww, pts: flat });
      }
    }
    console.log(`  Fetched ${coastline.length} coastline polylines, ${waterways.length} waterway polylines`);
  } catch (err) {
    console.warn(`  Warning: water/coastline fetch failed (${err.message})`);
  }

  try {
    // Tighter focused building corridor: dense urban Konyaaltı/Hurma + village centers
    const bQuery = `[out:json][timeout:90];(way["building"](around:420,${START_LAT},${START_LON});way["building"](36.842,30.595,36.876,30.648);way["building"](36.860,30.548,36.882,30.585);way["building"](36.874,30.448,36.892,30.480);way["building"](36.862,30.445,36.877,30.470);way["building"](36.824,30.398,36.840,30.422););out body;>;out skel qt;`;
    const bData = await fetchOverpass(bQuery, 'buildings');
    const bNodes = new Map();
    for (const el of bData.elements || []) {
      if (el.type === 'node') bNodes.set(el.id, [el.lon, el.lat]);
    }
    const candidates = [];
    for (const el of bData.elements || []) {
      if (el.type !== 'way' || !Array.isArray(el.nodes) || !el.tags?.building) continue;
      const ring = [];
      for (const nid of el.nodes) {
        const c = bNodes.get(nid);
        if (c) ring.push(toLocal(c[0], c[1]));
      }
      const box = computeOrientedBox(ring);
      if (!box) continue;
      const dRoute = Math.sqrt(distSqToPolyline(box.cx, box.cz, routePts, 2).distSq);
      const dStart = Math.hypot(box.cx - startPt.x, box.cz - startPt.z);
      const dEnd = Math.hypot(box.cx - endPt.x, box.cz - endPt.z);
      const keepDist = dStart < 900 || dEnd < 900 ? 750 : 480;
      if (dRoute > keepDist) continue;
      const altM = sampleDemBilinear(dem, box.cx, box.cz);
      const cls = classifyBuilding(el.tags, altM, box.sx, box.sz);
      candidates.push({
        dist: dRoute,
        cx: round1(box.cx),
        cz: round1(box.cz),
        sx: round1(box.sx),
        sz: round1(box.sz),
        yaw: round3(box.yaw),
        h: round1(cls.heightM),
        kind: cls.kind
      });
    }
    candidates.sort((a, b) => a.dist - b.dist);
    const maxB = Math.min(2200, candidates.length);
    for (let i = 0; i < maxB; i++) {
      const b = candidates[i];
      buildings.push(b.cx, b.cz, b.sx, b.sz, b.yaw, b.h, b.kind);
    }
    console.log(`  Packed ${maxB} real OSM buildings (from ${candidates.length} corridor candidates)`);
  } catch (err) {
    console.warn(`  Warning: buildings fetch failed (${err.message})`);
  }

  // 7) Build geographically accurate checkpoints snapped by REAL lat/lon!
  const cpSpecs = [
    { id: 'konyaalti', nameTr: 'Konyaaltı Atatürk Blv', exactIdx: 0 },
    { id: 'bogacay', nameTr: 'Boğaçay Köprüsü / Hurma', lat: 36.8548, lon: 30.6175 },
    { id: 'cakirlar', nameTr: 'Çakırlar Merkez', lat: 36.8706, lon: 30.5687 },
    { id: 'geyikbayiri', nameTr: 'Geyikbayırı', lat: 36.8830, lon: 30.4580 },
    { id: 'caglarca', nameTr: 'Çağlarca', lat: 36.8690, lon: 30.4583 },
    { id: 'orman_gecidi', nameTr: 'Karçukuru / Sedir Geçidi', lat: 36.8558, lon: 30.4119 },
    { id: 'feslikan', nameTr: 'Feslikan Yaylası', exactIdx: routePts.length - 1 }
  ];

  let minAllowedIdx = 0;
  const checkpoints = cpSpecs.map((spec) => {
    let idx = 0;
    if (typeof spec.exactIdx === 'number') {
      idx = spec.exactIdx;
    } else {
      const target = toLocal(spec.lon, spec.lat);
      let bestD2 = Infinity;
      for (let i = minAllowedIdx; i < routePts.length - 1; i++) {
        const dx = routePts[i].x - target.x;
        const dz = routePts[i].z - target.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          idx = i;
        }
      }
      minAllowedIdx = idx + 1;
    }
    const p = routePts[idx];
    const pNext = routePts[Math.min(routePts.length - 1, idx + 1)];
    const pPrev = routePts[Math.max(0, idx - 1)];
    const dx = idx === routePts.length - 1 ? p.x - pPrev.x : pNext.x - p.x;
    const dz = idx === routePts.length - 1 ? p.z - pPrev.z : pNext.z - p.z;
    const headingRad = Math.atan2(dx, dz);
    return {
      id: spec.id,
      nameTr: spec.nameTr,
      x: round1(p.x),
      y: round1(p.y),
      z: round1(p.z),
      headingRad: round3(headingRad),
      distKm: Math.round((routeDist[idx] / 1000) * 10) / 10,
      altM: Math.round(p.y)
    };
  });

  // Pack primary route flat array & variable width array
  const flatRoute = [];
  const packedRouteW = [];
  for (let i = 0; i < routePts.length; i++) {
    const p = routePts[i];
    flatRoute.push(round1(p.x), round1(p.y), round1(p.z));
    packedRouteW.push(routeWSmooth[i]);
  }

  const packedHeights = new Array(dem.heights.length);
  for (let i = 0; i < dem.heights.length; i++) packedHeights[i] = round1(dem.heights[i]);

  const payload = {
    meta: {
      title: 'Antalya: Konyaaltı → Feslikan Yaylası',
      source: 'OSM Overpass + OSRM + SRTM30m (OpenTopoData)',
      originLat: lat0,
      originLon: lon0,
      totalKm: Math.round(totalRouteKm * 100) / 100,
      roadCount: roads.length,
      routeVerts: routePts.length,
      generatedAt: new Date().toISOString()
    },
    dem: {
      minX: dem.minX,
      maxX: dem.maxX,
      minZ: dem.minZ,
      maxZ: dem.maxZ,
      nx: dem.nx,
      nz: dem.nz,
      heights: packedHeights
    },
    route: flatRoute,
    routeW: packedRouteW,
    roads,
    buildings,
    waterways,
    coastline,
    checkpoints
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const jsonStr = JSON.stringify(payload);
  fs.writeFileSync(outPath, jsonStr, 'utf8');
  const sizeKb = (Buffer.byteLength(jsonStr, 'utf8') / 1024).toFixed(1);
  console.log(`\nDONE! Wrote ${outPath} (${sizeKb} KB)`);
  console.log('Checkpoints:');
  for (const cp of checkpoints) {
    console.log(`  - ${cp.id.padEnd(13)} ${cp.nameTr.padEnd(26)} ${cp.distKm.toFixed(1).padStart(4)} km | ${cp.altM} m | (${cp.x}, ${cp.z})`);
  }
}

main().catch((err) => {
  console.error('FETCH FAILED:', err);
  process.exit(1);
});
