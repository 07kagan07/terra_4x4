import { ROAD, SEA } from './bigMap';
import type { MapPainter } from './mapPainter';
import type { MapNavData } from '../world/worldTypes';

export interface GpsFriendMarker {
  x: number;
  z: number;
  color: string;
  name: string;
}

export interface GpsHudStats {
  altM: number;
  remainingKm: number;
  progressPct: number;
  landmarkName: string;
  /** In a region: metres to the nearest place, instead of the rest of the way */
  nearM?: number;
}

export class GpsMiniMap {
  private ctx: CanvasRenderingContext2D | null;
  private nav: MapNavData | null = null;
  private lastRouteHintIdx = 0;
  private cssW = 156;
  private cssH = 156;

  constructor(private readonly canvas: HTMLCanvasElement | null, private readonly land: () => MapPainter | null = () => null) {
    this.ctx = canvas ? canvas.getContext('2d') : null;
    if (canvas) {
      this.cssW = canvas.width || 156;
      this.cssH = canvas.height || 156;
      this.ensureHiDpi();
    }
  }

  private ensureHiDpi(): void {
    if (!this.canvas || !this.ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    // The style sheet decides how large it is shown; everything is drawn in units of the first size
    const shown = this.canvas.clientWidth || this.cssW;
    const targetW = Math.round(shown * dpr);
    const targetH = Math.round(shown * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
    this.ctx.setTransform(targetW / this.cssW, 0, 0, targetH / this.cssH, 0, 0);
  }

  setNavData(data: MapNavData | null): void {
    this.nav = data;
    this.lastRouteHintIdx = 0;
  }

  update(
    px: number,
    py: number,
    pz: number,
    headingRad: number,
    friends: ReadonlyArray<GpsFriendMarker>,
    /** Way to the goal of a job: x and z in turn */
    guide: ReadonlyArray<number> = [],
    shops: ReadonlyArray<{ x: number; z: number }> = []
  ): GpsHudStats {
    const nav = this.nav;
    if (!nav || !this.ctx || !this.canvas) {
      return {
        altM: Math.round(py),
        remainingKm: 0,
        progressPct: 0,
        landmarkName: ''
      };
    }

    this.ensureHiDpi();
    const ctx = this.ctx;
    const W = this.cssW;
    const H = this.cssH;
    const cx = W * 0.5;
    const cy = H * 0.54;

    // Zone-adaptive zoom: tighter in Konyaaltı urban streets, wider on Taurus mountain climb
    const viewRadiusM = py < 55 ? 270 : py < 420 ? 370 : 480;
    const scale = (W * 0.48) / viewRadiusM;

    // Heading-up transform: vehicle forward (+sinH, +cosH in XZ) points straight UP (-Y on canvas)
    const sinH = Math.sin(headingRad);
    const cosH = Math.cos(headingRad);
    const toScreenX = (wx: number, wz: number) => {
      const dx = wx - px;
      const dz = wz - pz;
      return cx + (-dx * cosH + dz * sinH) * scale;
    };
    const toScreenY = (wx: number, wz: number) => {
      const dx = wx - px;
      const dz = wz - pz;
      return cy - (dx * sinH + dz * cosH) * scale;
    };

    ctx.clearRect(0, 0, W, H);

    // Circular dark radar clip
    ctx.save();
    ctx.beginPath();
    ctx.arc(W * 0.5, H * 0.5, W * 0.485, 0, Math.PI * 2);
    ctx.clip();

    // The same picture of the land as on the big map; a plain colour until it is there
    ctx.fillStyle = '#777a60';
    ctx.fillRect(0, 0, W, H);
    const land = this.land();
    if (land) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.transform(-cosH, -sinH, sinH, -cosH, 0, 0);
      land.under(ctx, (x) => (x - px) * scale, (z) => (z - pz) * scale, scale, W);
      ctx.restore();
    }

    // Draw Mediterranean Sea tint south-east of real OSM coastline when near coast
    if (nav.coastline && nav.coastline.length > 0 && py < 220) {
      ctx.save();
      ctx.strokeStyle = ctx.fillStyle = SEA;
      ctx.lineWidth = 2.0;
      for (const poly of nav.coastline) {
        if (poly.length < 4) continue;
        // Quick range check
        let anyClose = false;
        const maxR = viewRadiusM + 1400;
        const maxR2 = maxR * maxR;
        for (let i = 0; i < poly.length; i += 2) {
          const dx = poly[i] - px;
          const dz = poly[i + 1] - pz;
          if (dx * dx + dz * dz < maxR2) {
            anyClose = true;
            break;
          }
        }
        if (!anyClose) continue;
        ctx.beginPath();
        ctx.moveTo(toScreenX(poly[0], poly[1]), toScreenY(poly[0], poly[1]));
        for (let i = 2; i < poly.length; i += 2) {
          ctx.lineTo(toScreenX(poly[i], poly[i + 1]), toScreenY(poly[i], poly[i + 1]));
        }
        // Extend to south-east corner (sea side of Konyaaltı coast) to fill water softly
        const lastX = poly[poly.length - 2];
        const lastZ = poly[poly.length - 1];
        const firstX = poly[0];
        const firstZ = poly[1];
        ctx.lineTo(toScreenX(lastX, lastZ + 20000), toScreenY(lastX, lastZ + 20000));
        ctx.lineTo(toScreenX(firstX, firstZ + 20000), toScreenY(firstX, firstZ + 20000));
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(toScreenX(poly[0], poly[1]), toScreenY(poly[0], poly[1]));
        for (let i = 2; i < poly.length; i += 2) {
          ctx.lineTo(toScreenX(poly[i], poly[i + 1]), toScreenY(poly[i], poly[i + 1]));
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    // Draw Boğaçay & waterways
    if (nav.waterways && nav.waterways.length > 0) {
      ctx.strokeStyle = '#3d7f93';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const ww of nav.waterways) {
        const pts = ww.pts;
        if (pts.length < 4) continue;
        ctx.lineWidth = Math.max(1.8, Math.min(5.0, ww.w * scale * 0.9));
        ctx.beginPath();
        ctx.moveTo(toScreenX(pts[0], pts[1]), toScreenY(pts[0], pts[1]));
        for (let i = 2; i < pts.length; i += 2) {
          ctx.lineTo(toScreenX(pts[i], pts[i + 1]), toScreenY(pts[i], pts[i + 1]));
        }
        ctx.stroke();
      }
    }

    // Range rings
    const ringM = viewRadiusM > 320 ? 250 : 150;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, ringM * scale, 0, Math.PI * 2);
    ctx.stroke();

    const maxSq = (viewRadiusM + 180) * (viewRadiusM + 180);

    // Roads of a region by level; closed places stay open gaps
    for (const way of nav.ways ?? []) {
      if (way.shut?.()) continue;
      for (const p of way.parts) {
        if (!p.pts.some((v, i) => !(i & 1) && (v - px) ** 2 + (p.pts[i + 1] - pz) ** 2 <= maxSq)) continue;
        ctx.strokeStyle = ROAD;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        for (let i = 0; i < p.pts.length; i += 2) ctx.lineTo(toScreenX(p.pts[i], p.pts[i + 1]), toScreenY(p.pts[i], p.pts[i + 1]));
        ctx.stroke();
      }
    }

    // Draw nearby OSM roads
    for (let r = 0; r < (nav.ways ? 0 : nav.roads.length); r++) {
      const road = nav.roads[r];
      const pts = road.pts;
      if (pts.length < 6) continue;
      let visible = false;
      for (let i = 0; i < pts.length; i += 6) {
        const dx = pts[i] - px;
        const dz = pts[i + 2] - pz;
        if (dx * dx + dz * dz <= maxSq) {
          visible = true;
          break;
        }
      }
      if (!visible) {
        const dx = pts[pts.length - 3] - px;
        const dz = pts[pts.length - 1] - pz;
        if (dx * dx + dz * dz > maxSq) continue;
      }

      ctx.strokeStyle = ROAD;
      ctx.lineWidth = road.roadClass <= 1 ? 2.2 : 1.2;
      ctx.beginPath();
      ctx.moveTo(toScreenX(pts[0], pts[2]), toScreenY(pts[0], pts[2]));
      for (let i = 3; i < pts.length; i += 3) {
        ctx.lineTo(toScreenX(pts[i], pts[i + 2]), toScreenY(pts[i], pts[i + 2]));
      }
      ctx.stroke();
    }

    // Draw primary Konyaaltı -> Feslikan route spine
    const rp = nav.routePts;
    if (rp.length >= 6 && !nav.ways) {
      ctx.strokeStyle = ROAD;
      ctx.lineWidth = 2.6;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      let started = false;
      const rSq = (viewRadiusM + 320) * (viewRadiusM + 320);
      for (let i = 0; i < rp.length; i += 3) {
        const rx = rp[i];
        const rz = rp[i + 2];
        if ((rx - px) * (rx - px) + (rz - pz) * (rz - pz) > rSq) {
          started = false;
          continue;
        }
        const sx = toScreenX(rx, rz);
        const sy = toScreenY(rx, rz);
        if (!started) {
          ctx.moveTo(sx, sy);
          started = true;
        } else {
          ctx.lineTo(sx, sy);
        }
      }
      ctx.stroke();
    }

    if (guide.length >= 4) {
      ctx.strokeStyle = '#ffb02e';
      ctx.lineWidth = 4;
      ctx.beginPath();
      for (let i = 0; i < guide.length; i += 2) ctx.lineTo(toScreenX(guide[i], guide[i + 1]), toScreenY(guide[i], guide[i + 1]));
      ctx.stroke();
    }

    // Compute progress & remaining distance along 37 km route
    let bestIdx = this.lastRouteHintIdx;
    let bestD2 = Infinity;
    const vertCount = rp.length / 3;
    for (let i = 0; i < vertCount; i++) {
      const rx = rp[i * 3];
      const rz = rp[i * 3 + 2];
      const d2 = (rx - px) * (rx - px) + (rz - pz) * (rz - pz);
      if (d2 < bestD2) {
        bestD2 = d2;
        bestIdx = i;
      }
    }
    this.lastRouteHintIdx = bestIdx;

    let remM = 0;
    for (let i = bestIdx; i < vertCount - 1; i++) {
      remM += Math.hypot(rp[(i + 1) * 3] - rp[i * 3], rp[(i + 1) * 3 + 2] - rp[i * 3 + 2]);
    }
    const lastCp = nav.checkpoints[nav.checkpoints.length - 1];
    const totalKm = Math.max(1, lastCp?.distKm ?? 37);
    const remainingKm = Math.max(0, remM / 1000);
    const progressPct = Math.max(0, Math.min(100, Math.round((1 - remainingKm / totalKm) * 100)));

    // Find next checkpoint ahead
    const traveledKm = totalKm - remainingKm;
    let nextCpIdx = nav.checkpoints.length - 1;
    for (let i = 0; i < nav.checkpoints.length; i++) {
      if (nav.checkpoints[i].distKm > traveledKm + 0.15) {
        nextCpIdx = i;
        break;
      }
    }

    // Draw checkpoint flags within range (+ clamped arrow for next checkpoint)
    for (let i = 0; i < nav.checkpoints.length; i++) {
      const cp = nav.checkpoints[i];
      let sx = toScreenX(cp.x, cp.z);
      let sy = toScreenY(cp.x, cp.z);
      const dx = sx - W * 0.5;
      const dy = sy - H * 0.5;
      const d = Math.hypot(dx, dy);
      const maxR = W * 0.43;
      if (d > maxR) {
        if (i !== nextCpIdx || nav.ways) continue;
        sx = W * 0.5 + (dx / d) * maxR;
        sy = H * 0.5 + (dy / d) * maxR;
      }
      ctx.fillStyle = i === nav.checkpoints.length - 1 ? '#22c55e' : '#f59e0b';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(sx, sy, i === nextCpIdx ? 4.4 : 3.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Workshops in sight
    for (const s of shops) {
      const sx = toScreenX(s.x, s.z), sy = toScreenY(s.x, s.z);
      if (Math.hypot(sx - W * 0.5, sy - H * 0.5) > W * 0.44) continue;
      ctx.fillStyle = '#dc2626';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(sx, sy, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = '7px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🔧', sx, sy + 0.5);
    }

    // Draw online multiplayer friends (clamped to radar edge if far away)
    for (let i = 0; i < friends.length; i++) {
      const f = friends[i];
      let sx = toScreenX(f.x, f.z);
      let sy = toScreenY(f.x, f.z);
      const dx = sx - W * 0.5;
      const dy = sy - H * 0.5;
      const maxR = W * 0.43;
      const d = Math.hypot(dx, dy);
      if (d > maxR) {
        sx = W * 0.5 + (dx / d) * maxR;
        sy = H * 0.5 + (dy / d) * maxR;
      }
      ctx.fillStyle = f.color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(sx, sy, f.name === 'Hedef' ? 6.5 : 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Player chevron in center
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 7.5);
    ctx.lineTo(cx + 5.5, cy + 5.5);
    ctx.lineTo(cx, cy + 2.5);
    ctx.lineTo(cx - 5.5, cy + 5.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // True North "K" badge (North is -Z in world coords!)
    const northDist = W * 0.41;
    const nx = W * 0.5 - sinH * northDist;
    const ny = H * 0.5 + cosH * northDist;
    ctx.fillStyle = 'rgba(11, 17, 24, 0.7)';
    ctx.beginPath();
    ctx.arc(nx, ny, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff6b6b';
    ctx.font = 'bold 10px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('K', nx, ny);

    ctx.restore();

    // Outer progress ring border
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(W * 0.5, H * 0.5, W * 0.485, 0, Math.PI * 2);
    ctx.stroke();

    if (progressPct > 0 && !nav.ways) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(
        W * 0.5,
        H * 0.5,
        W * 0.485,
        -Math.PI / 2,
        -Math.PI / 2 + (Math.PI * 2 * progressPct) / 100
      );
      ctx.stroke();
    }

    // Nearest checkpoint name
    let nearName = nav.checkpoints[0]?.nameTr ?? 'Konyaaltı';
    let bestCpD2 = Infinity;
    for (const cp of nav.checkpoints) {
      const d2 = (cp.x - px) * (cp.x - px) + (cp.z - pz) * (cp.z - pz);
      if (d2 < bestCpD2) {
        bestCpD2 = d2;
        nearName = cp.nameTr;
      }
    }

    return {
      nearM: nav.ways ? Math.sqrt(bestCpD2) : undefined,
      altM: Math.round(py),
      remainingKm,
      progressPct,
      landmarkName: nearName
    };
  }
}
