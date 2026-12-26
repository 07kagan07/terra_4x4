/**
 * Street-level detail for the built-up part of the Konyaaltı map: real building outlines, named shops, crossings,
 * traffic lights, bus stops, trees, parks and lane counts from OpenStreetMap.
 *
 *   node scripts/buildCityDetail.mjs [saved-overpass-answer.json]
 *
 * Needs public/maps/konyaalti_feslikan.json (see fetchKonyaaltiMap.mjs) and writes public/maps/konyaalti_city.json.
 * Coordinates are whole decimetres in the same local frame.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'maps');
const map = JSON.parse(fs.readFileSync(path.join(dir, 'konyaalti_feslikan.json'), 'utf8'));
const BBOX = '36.838,30.545,36.888,30.652';
const REACH = 900; // m from the route

async function load() {
  if (process.argv[2]) return JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const keys = ['highway', 'building', 'leisure', 'landuse', 'amenity', 'shop', 'natural'].map((k) => `way["${k}"](${BBOX});`).join('');
  const q = `[out:json][timeout:120];(${keys}node(${BBOX})[~"^(highway|shop|amenity|tourism|office|natural|craft|healthcare|leisure)$"~"."];);out body;>;out skel qt;`;
  const r = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    headers: { 'User-Agent': 'osm-extract/1.0', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `data=${encodeURIComponent(q)}`
  });
  if (!r.ok) throw new Error(`Overpass: HTTP ${r.status}`);
  return r.json();
}

const els = (await load()).elements;
const { originLat, originLon } = map.meta;
const mLon = 111320 * Math.cos((originLat * Math.PI) / 180);
const nodes = new Map(), points = [], ways = [];
for (const e of els) {
  if (e.type === 'node') {
    const p = { x: (e.lon - originLon) * mLon, z: -(e.lat - originLat) * 111132.92, id: e.id };
    nodes.set(e.id, p);
    if (e.tags) points.push({ ...p, t: e.tags });
  } else if (e.type === 'way' && e.tags) ways.push(e);
}
for (const w of ways) w.p = w.nodes.map((n) => nodes.get(n)).filter(Boolean);

const route = [];
for (let i = 0; i < map.route.length; i += 3) route.push({ x: map.route[i], z: map.route[i + 2] });
function onLine(line, x, z) {
  let best = { d: Infinity };
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], b = line[i + 1], dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
    if (l2 < 1e-6) continue;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2)), d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
    if (d < best.d) { const l = Math.sqrt(l2); best = { d, tx: dx / l, tz: dz / l, i, x: a.x + dx * t, z: a.z + dz * t }; }
  }
  return best;
}
const near = (p) => onLine(route, p.x, p.z).d < REACH;
const dm = (v) => Math.round(v * 10);
const flat = (ps) => ps.flatMap((p) => [dm(p.x), dm(p.z)]);
const area = (ps) => { let s = 0; for (let i = 0, j = ps.length - 1; i < ps.length; j = i++) s += ps[j].x * ps[i].z - ps[i].x * ps[j].z; return s / 2; };
const mid = (ps) => ({ x: ps.reduce((s, p) => s + p.x, 0) / ps.length, z: ps.reduce((s, p) => s + p.z, 0) / ps.length });

/** Closed outline without the repeated last point and without points on straight walls; always the same winding. */
function outline(ps, eps = 0.35) {
  let r = ps.slice();
  if (r.length > 1 && r[0].id === r[r.length - 1].id) r.pop();
  for (let changed = true; changed && r.length > 3;) {
    changed = false;
    for (let i = 0; i < r.length && r.length > 3; i++) {
      const a = r[(i + r.length - 1) % r.length], b = r[i], c = r[(i + 1) % r.length], l = Math.hypot(c.x - a.x, c.z - a.z);
      if (Math.hypot(b.x - a.x, b.z - a.z) < 0.4 || Math.abs((c.x - a.x) * (b.z - a.z) - (c.z - a.z) * (b.x - a.x)) / (l || 1) < eps) { r.splice(i, 1); changed = true; }
    }
  }
  return area(r) < 0 ? r.reverse() : r;
}

// --- roads: lane counts for the network the game already has -------------------------------------------------------
const hw = ways.filter((w) => w.tags.highway && w.p.length > 1);
const drivable = hw.filter((w) => /^(trunk|primary|secondary|tertiary|unclassified|residential|living_street|service)/.test(w.tags.highway));
const one = (t) => t.oneway === 'yes' || t.oneway === '1' || t.junction === 'roundabout';
function lanesOf(t) {
  const n = parseInt(t.lanes, 10);
  if (n > 0) return Math.min(5, n);
  return one(t) ? (/^(trunk|primary)$/.test(t.highway) ? 3 : /secondary$/.test(t.highway) ? 2 : /link/.test(t.highway) ? 1 : 1) : 2;
}
const boxes = drivable.map((w) => ({ w, x0: Math.min(...w.p.map((p) => p.x)) - 15, x1: Math.max(...w.p.map((p) => p.x)) + 15, z0: Math.min(...w.p.map((p) => p.z)) - 15, z1: Math.max(...w.p.map((p) => p.z)) + 15 }));
function match(x, z, tx, tz, reach = 9) {
  let best = null, bd = reach;
  for (const b of boxes) {
    if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
    const h = onLine(b.w.p, x, z);
    if (h.d < bd && Math.abs(h.tx * tx + h.tz * tz) > 0.8) { bd = h.d; best = b.w; }
  }
  return best;
}
const roadLanes = {};
map.roads.forEach((r, i) => {
  if (r.c === 3) return;
  const n = r.pts.length / 3, k = Math.max(0, Math.floor((n - 1) / 2)), a = k * 3, b = a + 3;
  const dx = r.pts[b] - r.pts[a], dz = r.pts[b + 2] - r.pts[a + 2], l = Math.hypot(dx, dz) || 1;
  const w = match((r.pts[a] + r.pts[b]) / 2, (r.pts[a + 2] + r.pts[b + 2]) / 2, dx / l, dz / l);
  if (w) roadLanes[i] = lanesOf(w.tags) * (one(w.tags) ? -1 : 1); // negative = one-way
});
const routeLanes = route.map((p, i) => {
  const a = route[Math.max(0, i - 1)], b = route[Math.min(route.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  const w = match(p.x, p.z, (b.x - a.x) / l, (b.z - a.z) / l);
  return w ? lanesOf(w.tags) * (one(w.tags) ? -1 : 1) : 0;
});
const service = hw.filter((w) => w.tags.highway === 'service' && near(mid(w.p)) && w.p.length > 1 && !/tunnel/.test(Object.keys(w.tags).join()))
  .map((w) => flat(w.p));

// --- buildings ------------------------------------------------------------------------------------------------------
const poisIn = [];
for (const p of points) if (p.t.shop || p.t.amenity || p.t.office || p.t.tourism || p.t.healthcare || p.t.craft || p.t.leisure) if (near(p)) poisIn.push(p);
for (const w of ways) if ((w.tags.shop || w.tags.amenity || w.tags.tourism || w.tags.office) && w.tags.name && w.p.length > 2 && near(mid(w.p))) poisIn.push({ ...mid(w.p), t: w.tags, big: true });

function kindOf(t, a) {
  const b = t.building;
  if (b === 'greenhouse') return 2;
  if (b === 'mosque' || (t.amenity === 'place_of_worship' && t.religion !== 'christian')) return 4;
  if (/school|college|university|public|hospital|civic|government|kindergarten/.test(b) || /school|police|townhall|hospital|university|college/.test(t.amenity || '')) return 5;
  if (/industrial|warehouse|hangar/.test(b)) return 3;
  if (/retail|commercial|supermarket/.test(b) || (t.shop && a > 250)) return 6;
  if (b === 'roof' || b === 'carport') return 7;
  return -1;
}
const buildings = [];
for (const w of ways) {
  if (!w.tags.building || w.p.length < 4 || !near(mid(w.p))) continue;
  const ring = outline(w.p), a = Math.abs(area(ring)), t = w.tags;
  if (ring.length < 3 || a < 14) continue;
  const levels = parseFloat(t['building:levels']), given = parseFloat(t.height), seed = Math.abs(w.id) % 1000 / 1000;
  let k = kindOf(t, a);
  if (k < 0) k = t.building === 'apartments' || t.building === 'hotel' || levels > 3 || a > 150 ? 0 : 1;
  let h;
  if (given > 2.5) h = given;
  else if (levels > 0) h = levels * 3.05 + (k === 0 ? 0.6 : 0);
  // Four to six storeys is the usual zoning along the coast here; small footprints are houses and sheds.
  else h = [0, 0, 3.6, 7.5, 9, 9.6, 7, 4.2][k] || (k === 0 ? (a > 900 ? 4 : 4 + Math.floor(seed * 3)) * 3.05 + 0.6 : a < 45 ? 3.1 : seed > 0.55 ? 6.3 : 3.4);
  const b = { p: flat(ring), h: dm(Math.min(h, 60)), k };
  if (t.building === 'hotel') b.hotel = 1;
  buildings.push({ b, ring, c: mid(ring), r: Math.max(...ring.map((p) => Math.hypot(p.x - mid(ring).x, p.z - mid(ring).z))) });
}

// --- shops: every one is put on the wall it most likely belongs to ------------------------------------------------
const label = {
  supermarket: 'MARKET', convenience: 'MARKET', bakery: 'FIRIN', hairdresser: 'KUAFÖR', butcher: 'KASAP', clothes: 'GİYİM', pharmacy: 'ECZANE',
  restaurant: 'RESTORAN', cafe: 'CAFE', fast_food: 'BÜFE', bank: 'BANKA', kiosk: 'BÜFE', hardware: 'NALBUR', optician: 'OPTİK', estate_agent: 'EMLAK',
  mobile_phone: 'TELEFON', greengrocer: 'MANAV', florist: 'ÇİÇEKÇİ', beauty: 'GÜZELLİK', pet: 'PET SHOP', veterinary: 'VETERİNER', car_repair: 'OTO SERVİS'
};
const group = (t) => {
  const s = t.shop, a = t.amenity;
  if (a === 'pharmacy') return 1;
  if (a === 'bank' || a === 'atm') return 2;
  if (/restaurant|cafe|fast_food|bar|pub|ice_cream/.test(a || '') || s === 'coffee' || s === 'bakery' || s === 'pastry' || s === 'confectionery') return 3;
  if (/supermarket|convenience|greengrocer|butcher|kiosk/.test(s || '')) return 4;
  return 5;
};
const shops = [], taken = [];
for (const p of poisIn) {
  const t = p.t, kind = t.shop || t.amenity || t.office || t.craft || '';
  if (!(t.shop || t.craft || t.office || /^(pharmacy|bank|restaurant|cafe|fast_food|bar|pub|ice_cream|veterinary|clinic|dentist|doctors|post_office)$/.test(t.amenity || ''))) continue;
  const name = (t.name || label[kind] || '').trim().slice(0, 30);
  if (!name) continue;
  let best = null;
  for (const { b, ring, c, r } of buildings) {
    if (b.k === 2 || b.k === 4 || Math.hypot(c.x - p.x, c.z - p.z) > r + 30) continue;
    for (let i = 0; i < ring.length; i++) {
      const u = ring[i], v = ring[(i + 1) % ring.length], l = Math.hypot(v.x - u.x, v.z - u.z);
      if (l < 3.2) continue;
      const h = onLine([u, v], p.x, p.z), nx = (v.z - u.z) / l, nz = -(v.x - u.x) / l;
      // Shops face the street
      let road = 60;
      const mx = (u.x + v.x) / 2 + nx * 2, mz = (u.z + v.z) / 2 + nz * 2;
      for (const bx of boxes) {
        if (mx < bx.x0 - 30 || mx > bx.x1 + 30 || mz < bx.z0 - 30 || mz > bx.z1 + 30) continue;
        const q = onLine(bx.w.p, mx, mz);
        if (q.d < road && (q.x - mx) * nx + (q.z - mz) * nz > q.d * 0.5) road = q.d;
      }
      const score = h.d + road * 0.6;
      if (h.d < 30 && (!best || score < best.score)) best = { score, h, nx, nz, u, l, b };
    }
  }
  if (!best) continue;
  const w = Math.min(best.l - 0.4, p.big ? 14 : group(t) === 4 && t.shop === 'supermarket' ? 9 : 5.5), dx = -best.nz, dz = best.nx;
  let s = Math.max(w / 2 + 0.2, Math.min(best.l - w / 2 - 0.2, (best.h.x - best.u.x) * dx + (best.h.z - best.u.z) * dz));
  // Neighbours share a wall instead of a spot
  let ok = false;
  for (const off of [0, w, -w, 2 * w, -2 * w]) {
    const q = s + off;
    if (q < w / 2 || q > best.l - w / 2) continue;
    const x = best.u.x + dx * q, z = best.u.z + dz * q;
    if (taken.some((o) => Math.hypot(o.x - x, o.z - z) < (o.w + w) / 2 - 0.2)) continue;
    taken.push({ x, z, w });
    shops.push({ x: dm(x), z: dm(z), nx: Math.round(best.nx * 1000), nz: Math.round(best.nz * 1000), w: dm(w), n: name, g: group(t) });
    ok = true;
    break;
  }
  if (ok && best.b.k === 1 && best.b.h < 40) best.b.h = 40;
}

// --- crossings, lights, furniture ------------------------------------------------------------------------------------
const signals = points.filter((p) => p.t.highway === 'traffic_signals' && near(p));
const crossings = [];
for (const p of points) {
  if (p.t.highway !== 'crossing' || p.t.crossing === 'informal' || !near(p)) continue;
  const lit = /traffic_signals/.test(p.t.crossing || '') || signals.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < 16);
  crossings.push([dm(p.x), dm(p.z), lit ? 1 : 0]);
}
const pick = (f) => points.filter((p) => f(p.t) && near(p)).flatMap((p) => [dm(p.x), dm(p.z)]);
const pts = {
  signal: signals.flatMap((p) => [dm(p.x), dm(p.z)]),
  tree: pick((t) => t.natural === 'tree'),
  bench: pick((t) => t.amenity === 'bench'),
  fountain: pick((t) => t.amenity === 'fountain'),
  playground: [...pick((t) => t.leisure === 'playground'), ...ways.filter((w) => w.tags.leisure === 'playground' && near(mid(w.p))).flatMap((w) => flat([mid(w.p)]))],
  taxi: pick((t) => t.amenity === 'taxi')
};
const stops = points.filter((p) => p.t.highway === 'bus_stop' && near(p)).map((p) => ({ x: dm(p.x), z: dm(p.z), n: (p.t.name || 'DURAK').slice(0, 26) }));
const fuel = [...points.filter((p) => p.t.amenity === 'fuel' && near(p)).map((p) => ({ ...p, n: p.t.name || p.t.brand })), ...ways.filter((w) => w.tags.amenity === 'fuel' && near(mid(w.p))).map((w) => ({ ...mid(w.p), n: w.tags.name || w.tags.brand }))]
  .map((p) => ({ x: dm(p.x), z: dm(p.z), n: (p.n || 'AKARYAKIT').slice(0, 20) }));

// --- areas ----------------------------------------------------------------------------------------------------------
const closed = (w) => w.p.length > 3 && w.nodes[0] === w.nodes[w.nodes.length - 1];
const areas = [];
const area1 = (k, f) => {
  for (const w of ways) if (closed(w) && f(w.tags) && near(mid(w.p))) {
    const r = outline(w.p, 0.6), a = Math.abs(area(r));
    if (a > 25 && a < 120000) areas.push({ k, p: flat(r) });
  }
};
area1('park', (t) => t.leisure === 'park' || t.leisure === 'garden' || t.landuse === 'grass' || t.landuse === 'recreation_ground' || t.landuse === 'cemetery' || t.amenity === 'grave_yard');
area1('parking', (t) => t.amenity === 'parking' && t.parking !== 'underground');
area1('plaza', (t) => t.highway === 'pedestrian' || t.amenity === 'marketplace' || t.amenity === 'fuel');
area1('pitch', (t) => t.leisure === 'pitch' && !/tennis|basketball/.test(t.sport || ''));
area1('court', (t) => t.leisure === 'pitch' && /tennis|basketball/.test(t.sport || ''));
area1('playground', (t) => t.leisure === 'playground');
area1('pool', (t) => t.leisure === 'swimming_pool');
area1('orchard', (t) => t.landuse === 'orchard');
area1('island', (t) => t.junction === 'roundabout');

const paths = hw.filter((w) => /^(footway|pedestrian|path|cycleway|steps)$/.test(w.tags.highway) && !closed(w) && w.tags.footway !== 'crossing' && near(mid(w.p)))
  .map((w) => flat(w.p));

const out = {
  meta: { source: 'OpenStreetMap contributors (ODbL), via Overpass', generatedAt: new Date().toISOString() },
  roadLanes, routeLanes, service, buildings: buildings.map((x) => x.b), shops, crossings, pts, stops, fuel, areas, paths
};
const text = JSON.stringify(out);
fs.writeFileSync(path.join(dir, 'konyaalti_city.json'), text);
console.log(`${(text.length / 1024).toFixed(0)} KB`, Object.fromEntries(Object.entries(out).map(([k, v]) => [k, Array.isArray(v) ? v.length : Object.keys(v).length])));
const kinds = {}; for (const { b } of buildings) kinds[b.k] = (kinds[b.k] || 0) + 1;
const ak = {}; for (const a of areas) ak[a.k] = (ak[a.k] || 0) + 1;
console.log('building kinds', kinds, 'areas', ak, 'lanes on the route', routeLanes.slice(0, 60).join(' '));
