import * as THREE from 'three';
import type { VehicleSpec } from '../vehicles/specs';
import type { SurfaceType } from './terramechanics';
import type { WheelState } from './vehiclePhysics';
import { HeightQueryWorld, TIRE_ARC_MAX_RAD, TIRE_ARC_SAMPLES } from './tireContactTypes';

// Precomputed lower-arc radial contact table (-66° rear .. 0° bottom .. +66° front)
const ARC_STEP_RAD = (2 * TIRE_ARC_MAX_RAD) / (TIRE_ARC_SAMPLES - 1);
const ARC_ANGLES = new Float32Array(TIRE_ARC_SAMPLES);
const ARC_SIN = new Float32Array(TIRE_ARC_SAMPLES);
const ARC_COS = new Float32Array(TIRE_ARC_SAMPLES);
for (let k = 0; k < TIRE_ARC_SAMPLES; k++) {
  const a = -TIRE_ARC_MAX_RAD + k * ARC_STEP_RAD;
  ARC_ANGLES[k] = a;
  ARC_SIN[k] = Math.sin(a);
  ARC_COS[k] = Math.cos(a);
}
/** How far below its round shape the ground may still be tracked in the tyre outline (m). */
export const ARC_FREE = -0.06;
/** Share of a heap's height that carries the wheel; the rest is loose and gives way. */
const HEAP_FIRM = 0.35;

/** The wheel stands on its tread above this lean (cosine to the ground), and lies on its side below that one */
const STANDS = 0.62, LIES = 0.3;

/** Tyre data that only depends on pressure; filled in once per step. */
export interface CarcassParams {
  kBase: number;
  cMax: number;
  maxSidewall: number;
  rimGuardStart: number;
  rimZone: number;
  smoothAlpha: number;
  bulgeBoost: number;
}

/** Multi-ray footprint of one wheel: finds the ground under the tread and turns it into a carcass load. */
export class WheelContact {
  readonly up = new THREE.Vector3();
  readonly fwd = new THREE.Vector3();
  readonly left = new THREE.Vector3();
  readonly hub = new THREE.Vector3();
  /** Results of solve(): force along the wheel's up / forward axis (N), its slope and damping. */
  fUp = 0;
  fFwd = 0;
  kTan = 0;
  cTire = 0;
  sumF = 0;
  /** 1 = carried by the tread .. 0 = lies on its side, where the tyre is held as a plain body instead */
  stands = 1;
  maxIndent = 0;
  waterDepth = 0;
  /** World height of the water surface over this wheel; far below ground when dry. */
  waterY = -1e9;
  priorRut = 0;
  layer: number | undefined = undefined;
  soilWet: number | undefined = undefined;
  rutStep = 0;
  rutDepth = 0;
  /** Load-weighted ground normal. */
  readonly normal = new THREE.Vector3(0, 1, 0);
  /** 0 on flat ground and plain slopes, 1 where the tread rests on a step or a stone. */
  step = 0;
  private deepest = 6;
  private readonly cp = new THREE.Vector3();
  private readonly _sampleNormal = new THREE.Vector3();
  private readonly _latNormal = new THREE.Vector3();
  private readonly _centerH = new Float32Array(TIRE_ARC_SAMPLES);
  private readonly _latMaxH = new Float32Array(TIRE_ARC_SAMPLES);
  private readonly _rawPenY = new Float32Array(TIRE_ARC_SAMPLES);
  private readonly _rawIndents = new Float32Array(TIRE_ARC_SAMPLES);
  private readonly _binNormX = new Float32Array(TIRE_ARC_SAMPLES);
  private readonly _binNormY = new Float32Array(TIRE_ARC_SAMPLES);
  private readonly _binNormZ = new Float32Array(TIRE_ARC_SAMPLES);
  private readonly _binPx = new Float32Array(TIRE_ARC_SAMPLES);
  private readonly _binPy = new Float32Array(TIRE_ARC_SAMPLES);
  private readonly _binPz = new Float32Array(TIRE_ARC_SAMPLES);
  private readonly _binEffH = new Float32Array(TIRE_ARC_SAMPLES);
  private readonly _hardC = new Float32Array(TIRE_ARC_SAMPLES);
  private readonly _latMaxJ = new Float32Array(TIRE_ARC_SAMPLES);
  private readonly _binTilt = new Float32Array(TIRE_ARC_SAMPLES);
  private readonly _edgeL = new Float32Array(TIRE_ARC_SAMPLES);
  private readonly _edgeR = new Float32Array(TIRE_ARC_SAMPLES);
  private readonly _rawC = new Float32Array(TIRE_ARC_SAMPLES);
  private readonly _rawL = new Float32Array(TIRE_ARC_SAMPLES);
  private readonly _rawR = new Float32Array(TIRE_ARC_SAMPLES);
  private readonly _binSurface: SurfaceType[] = new Array<SurfaceType>(TIRE_ARC_SAMPLES).fill('packed_dirt');

  solve(w: WheelState, spec: VehicleSpec, world: HeightQueryWorld, P: CarcassParams): void {
    const tireR = spec.tireRadius;
    const latOff = 0.38 * spec.tireWidth;
    const { kBase: kBaseCarcass, cMax: cTireMax, maxSidewall, rimGuardStart, rimZone } = P;
    const latDx = this.left.x * latOff;
    const latDy = this.left.y * latOff;
    const latDz = this.left.z * latOff;
    let waterY = -1e9;
    let wheelWaterDepth = 0;
    let centerRutDepth = 0;
    let sumD3 = 0;
    let sumD2Cos = 0;
    let sumDCos2 = 0;
    let rawMaxIndent = 0;
    let deepestIdx = 6;
    let priorRut = 1;
    let sideStep = 0;

    let fRadialUp = 0;
    let fRadialFwd = 0;
    let kTireTangent = 0;
    let cTire = 0;
    let sumF = 0;
    let cpX = 0;
    let cpY = 0;
    let cpZ = 0;
    let gnX = 0;
    let gnY = 0;
    let gnZ = 0;

    // A tilted wheel must not meet the ground all at once, deep inside it, when the truck comes back onto its wheels
    this.stands = 1;
    if (this.up.y < STANDS) {
      world.sampleGround(this.hub.x, this.hub.z, this._sampleNormal);
      const t = Math.max(0, Math.min(1, (Math.max(this.up.y, this.up.dot(this._sampleNormal)) - LIES) / (STANDS - LIES)));
      this.stands = t * t * (3 - 2 * t);
    }
    if (this.up.y > 0.15 && this.stands > 0) {
      // Sample 13 lower-arc perimeter bins (-66°..+66°) + 5 key lateral tread pairs (23 samples/wheel)
      // Soft ground: the tyre squash f and the soil's sinkage z come from the same load. Following Bekker, the
      // squashed contact arc is that of a larger wheel, lift(s) = z / (z + f) * rho(s) above the rut floor: flat
      // when the soil is firm (z -> 0), round when the soil gives way long before the tyre does (f -> 0).
      const zSoil = w.sinkage;
      const fTyre = w.deformation.maxDeflectionM + 0.002;
      let arcShift = 0;
      let softBins = 0;
      for (let k = 0; k < TIRE_ARC_SAMPLES; k++) {
        const sA = ARC_SIN[k];
        const cA = ARC_COS[k];
        const px = this.hub.x + this.fwd.x * (tireR * sA) - this.up.x * (tireR * cA);
        const py = this.hub.y + this.fwd.y * (tireR * sA) - this.up.y * (tireR * cA);
        const pz = this.hub.z + this.fwd.z * (tireR * sA) - this.up.z * (tireR * cA);
        this._binPx[k] = px;
        this._binPy[k] = py;
        this._binPz[k] = pz;

        const sC = world.sampleGround(px, pz, this._sampleNormal);
        if (k === 6) {
          centerRutDepth = sC.rutDepth;
          this.layer = sC.layer;
          this.soilWet = sC.wet;
          if (sC.waterDepth > 0) waterY = sC.height + sC.waterDepth;
        }
        const softC = sC.soft ?? 0;
        let hardC = sC.height; // support without the arc: rut floor or firm ground
        let conC = hardC; // height the tread actually rests on
        let tilt = 0;
        let liftK = 0;
        if (softC > 0.002) {
          softBins++;
          if (softBins === 1) {
            const nu = this._sampleNormal.dot(this.up), nf = this._sampleNormal.dot(this.fwd);
            arcShift = (-tireR * nf) / Math.max(0.3, Math.hypot(nu, nf));
          }
          const sArc = Math.max(-0.97 * tireR, Math.min(0.97 * tireR, tireR * sA - arcShift));
          const root = Math.sqrt(tireR * tireR - sArc * sArc);
          liftK = tireR - root;
          const disp = sC.disp ?? 0;
          const m = Math.min(zSoil, softC);
          const q = m / (m + fTyre);
          const floor = sC.height - (disp > 0 ? disp * (1 - HEAP_FIRM) : disp) - m;
          if (floor < hardC) {
            hardC = floor;
            const lifted = floor + q * liftK;
            if (lifted < conC) {
              conC = lifted;
              tilt = (q * sArc) / root;
            }
          }
        }
        let bestH = conC;
        let bnx = this._sampleNormal.x;
        let bny = this._sampleNormal.y;
        let bnz = this._sampleNormal.z;
        let bSurf = sC.surface;
        if (sC.waterDepth > wheelWaterDepth) wheelWaterDepth = sC.waterDepth;

        // Sample outer/inner tread edges at key angles (-44°, -22°, 0°, +22°, +44°)
        if (k === 2 || k === 4 || k === 6 || k === 8 || k === 10) {
          const sL = world.sampleGround(px + latDx, pz + latDz, this._latNormal);
          const freeL = sL.height - latDy;
          const hL = this._contactHeight(sL, zSoil, fTyre, liftK) - latDy;
          this._edgeL[k] = hL - conC;
          let latMax = hL;
          let latJ = this._hardH - latDy;
          if (hL > bestH) {
            bestH = hL;
            bnx = this._latNormal.x;
            bny = this._latNormal.y;
            bnz = this._latNormal.z;
            bSurf = sL.surface;
          }
          const sR = world.sampleGround(px - latDx, pz - latDz, this._latNormal);
          const freeR = sR.height + latDy;
          const hR = this._contactHeight(sR, zSoil, fTyre, liftK) + latDy;
          this._edgeR[k] = hR - conC;
          if (this._hardH + latDy > latJ) latJ = this._hardH + latDy;
          if (k >= 4 && k <= 8) sideStep += freeL - freeR;
          if (hR > latMax) latMax = hR;
          if (hR > bestH) {
            bestH = hR;
            bnx = this._latNormal.x;
            bny = this._latNormal.y;
            bnz = this._latNormal.z;
            bSurf = sR.surface;
          }
          this._latMaxH[k] = latMax;
          this._latMaxJ[k] = latJ;
        }

        this._centerH[k] = conC;
        this._hardC[k] = hardC;
        this._binTilt[k] = tilt;
        if (k === 0 || k === TIRE_ARC_SAMPLES - 1) priorRut = Math.min(priorRut, sC.rutDepth);
        this._binNormX[k] = bnx;
        this._binNormY[k] = bny;
        this._binNormZ[k] = bnz;
        this._binSurface[k] = bSurf;
      }

      // Smoothly interpolate lateral tread-edge elevation to intermediate bins (3, 5, 7, 9)
      this._latMaxH[3] = 0.5 * (this._latMaxH[2] + this._latMaxH[4]);
      this._latMaxH[5] = 0.5 * (this._latMaxH[4] + this._latMaxH[6]);
      this._latMaxH[7] = 0.5 * (this._latMaxH[6] + this._latMaxH[8]);
      this._latMaxH[9] = 0.5 * (this._latMaxH[8] + this._latMaxH[10]);
      for (let k = 3; k <= 9; k += 2) {
        this._latMaxJ[k] = 0.5 * (this._latMaxJ[k - 1] + this._latMaxJ[k + 1]);
        this._edgeL[k] = 0.5 * (this._edgeL[k - 1] + this._edgeL[k + 1]);
        this._edgeR[k] = 0.5 * (this._edgeR[k - 1] + this._edgeR[k + 1]);
      }
      this._edgeL[0] = this._edgeL[1] = this._edgeL[2];
      this._edgeR[0] = this._edgeR[1] = this._edgeR[2];
      this._edgeL[11] = this._edgeL[12] = this._edgeL[10];
      this._edgeR[11] = this._edgeR[12] = this._edgeR[10];
      let jUp = 0;
      let jFwd = 0;

      // Evaluate exact ray-plane radial indentation at each arc bin
      for (let k = 0; k < TIRE_ARC_SAMPLES; k++) {
        const effH = (k >= 2 && k <= 10)
          ? Math.max(this._centerH[k], this._latMaxH[k])
          : this._centerH[k];
        // Step detection looks at the ground without the pressed-in arc, so a wheel in its own rut sees flat ground.
        this._binEffH[k] = (k >= 2 && k <= 10) ? Math.max(this._hardC[k], this._latMaxJ[k]) : this._hardC[k];
        const rawPenY = effH - this._binPy[k];
        this._rawPenY[k] = rawPenY;

        {
          const sA = ARC_SIN[k];
          const cA = ARC_COS[k];
          const rInX = -this.fwd.x * sA + this.up.x * cA;
          const rInY = -this.fwd.y * sA + this.up.y * cA;
          const rInZ = -this.fwd.z * sA + this.up.z * cA;
          const nx = this._binNormX[k];
          const ny = this._binNormY[k];
          const nz = this._binNormZ[k];
          const rInDotN = rInX * nx + rInY * ny + rInZ * nz;
          // Exact ray-plane radial distance: flat ground -> rawPenY / cos(theta) so tread sits 0mm flush;
          // steep rock faces hit head-on (rIn·n ~ 1) -> rawPenY * n.y with zero blowup!
          const projFactor = Math.min(1.45, Math.max(0.25, ny / Math.max(0.45, rInDotN + ny * this._binTilt[k] * sA)));
          const penC = this._centerH[k] - this._binPy[k];
          this._rawC[k] = penC * projFactor;
          this._rawL[k] = (penC + this._edgeL[k]) * projFactor;
          this._rawR[k] = (penC + this._edgeR[k]) * projFactor;
          const penJ = this._binEffH[k] - this._binPy[k];
          if (penJ > 0) {
            jUp += penJ * penJ * cA;
            jFwd -= penJ * penJ * sA;
          }
          if (rawPenY <= 0) {
            this._rawIndents[k] = 0;
            continue;
          }
          const d = rawPenY * projFactor;
          this._rawIndents[k] = d;
          const d2 = d * d;
          sumD3 += d2 * d;
          sumD2Cos += d2 * cA;
          sumDCos2 += d * cA * cA;
          if (d > rawMaxIndent) {
            rawMaxIndent = d;
            deepestIdx = k;
          }
        }
      }

      // Conservative L3 radial carcass spring + per-bin progressive rim-guard bumpstop
      if (sumD3 > 1e-12) {
        const D3 = Math.cbrt(sumD3);
        const invD3 = 1 / D3;
        let sumKRimCos2 = 0;

        for (let k = 0; k < TIRE_ARC_SAMPLES; k++) {
          const d = this._rawIndents[k];
          if (d <= 0) continue;
          const sA = ARC_SIN[k];
          const cA = ARC_COS[k];

          let fBin = kBaseCarcass * d * d * invD3;
          let kRim = 0;
          if (d > rimGuardStart) {
            const rimRatio = (d - rimGuardStart) / rimZone;
            fBin += 12000 * rimRatio * rimRatio;
            kRim = (24000 * rimRatio) / rimZone;
            if (d > maxSidewall) {
              const metalOver = d - maxSidewall;
              fBin += metalOver * 520000;
              kRim += 520000;
            }
          }

          fRadialUp += fBin * cA;
          // Front bins (+theta) push wheel BACKWARD (-wheelFwd) while lifting UP -> authentic rock-climb resistance!
          fRadialFwd -= fBin * sA;
          sumKRimCos2 += kRim * cA * cA;

          // Force-weighted contact point (displaced radially inward onto rock/ground surface) & ground normal
          const dVis = d < maxSidewall ? d : maxSidewall;
          const rInX = -this.fwd.x * sA + this.up.x * cA;
          const rInY = -this.fwd.y * sA + this.up.y * cA;
          const rInZ = -this.fwd.z * sA + this.up.z * cA;
          cpX += (this._binPx[k] + rInX * dVis) * fBin;
          cpY += (this._binPy[k] + rInY * dVis) * fBin;
          cpZ += (this._binPz[k] + rInZ * dVis) * fBin;
          gnX += this._binNormX[k] * fBin;
          gnY += this._binNormY[k] * fBin;
          gnZ += this._binNormZ[k] * fBin;
          sumF += fBin;
        }

        // On soft ground the arc is steeper in front than behind; that part of the push is the soil's rolling
        // resistance, which the terramechanics model already charges. Only real obstacles count here.
        if (softBins > 0 && jUp > 1e-9) fRadialFwd = (fRadialUp * jFwd) / jUp;

        const invD3_4 = invD3 * invD3 * invD3 * invD3;
        kTireTangent = Math.max(0, kBaseCarcass * (2 * sumDCos2 * invD3 - sumD2Cos * sumD2Cos * invD3_4)) + sumKRimCos2;
        cTire = cTireMax * Math.min(1, rawMaxIndent / 0.005);
        // A tyre squashed onto its rim swallows the blow instead of throwing the truck back up.
        if (rawMaxIndent > rimGuardStart) cTire += 13000 * Math.min(1, (rawMaxIndent - rimGuardStart) / rimZone);
      }
    } else {
      for (let k = 0; k < TIRE_ARC_SAMPLES; k++) {
        this._rawPenY[k] = -1;
        this._rawIndents[k] = 0;
        this._rawC[k] = this._rawL[k] = this._rawR[k] = ARC_FREE;
      }
      const sFlip = world.sampleGround(this.hub.x, this.hub.z, this._sampleNormal);
      this._binSurface[6] = sFlip.surface;
      centerRutDepth = sFlip.rutDepth;
      this.layer = sFlip.layer;
      this.soilWet = sFlip.wet;
      wheelWaterDepth = sFlip.waterDepth;
      if (sFlip.waterDepth > 0) waterY = sFlip.height + sFlip.waterDepth;
    }

    const share = this.stands;
    this.fUp = fRadialUp * share;
    this.fFwd = fRadialFwd * share;
    this.kTan = kTireTangent * share;
    this.cTire = cTire * share;
    this.sumF = sumF;
    this.maxIndent = rawMaxIndent;
    this.deepest = deepestIdx;
    this.waterDepth = wheelWaterDepth;
    this.waterY = waterY;
    this.rutDepth = Math.max(0, centerRutDepth);
    this.priorRut = priorRut < 1 ? priorRut : 0;
    this.rutStep = sideStep / 3;
    if (sumF > 1) {
      this.cp.set(cpX / sumF, cpY / sumF, cpZ / sumF);
      this.normal.set(gnX, gnY, gnZ);
      if (this.normal.lengthSq() > 1e-6) this.normal.normalize();
      else this.normal.set(0, 1, 0);
      this.step = this.stepBlend();
    } else {
      this.normal.set(0, 1, 0);
      this.step = 0;
    }
  }

  /** Takes a share off the push of the carcass */
  ease(k: number): void { this.fUp *= k; this.fFwd *= k; this.kTan *= k; }

  /** After the hub has moved up by `dxHub`: tyre shape telemetry, contact point, normal and surface. */
  finish(w: WheelState, spec: VehicleSpec, dxHub: number, P: CarcassParams): void {
    const { maxSidewall, smoothAlpha: indentSmoothAlpha, bulgeBoost: lowPsiBulgeBoost } = P;
    const tireR = spec.tireRadius;
    const def = w.deformation;
    const indArr = def.arcIndents;
    let maxDef = 0;
    let sumDef = 0;
    let sumDefSq = 0;
    let contactCount = 0;
    let firstContactIdx = -1;
    let lastContactIdx = -1;
    let firstRawIdx = -1;
    let lastRawIdx = -1;

    for (let k = 0; k < TIRE_ARC_SAMPLES; k++) {
      if (this._rawPenY[k] - dxHub * this.up.y > 0) {
        if (firstRawIdx < 0) firstRawIdx = k;
        lastRawIdx = k;
      }
      const rawAdj = this._rawIndents[k] > 0
        ? Math.max(0, Math.min(maxSidewall, this._rawIndents[k] - dxHub * ARC_COS[k]))
        : 0;
      const smoothed = indArr[k] + (rawAdj - indArr[k]) * indentSmoothAlpha;
      const cleanVal = smoothed > 1e-5 ? smoothed : 0;
      indArr[k] = cleanVal;
      if (cleanVal > 0) {
        sumDef += cleanVal;
        sumDefSq += cleanVal * cleanVal;
        if (cleanVal > maxDef) maxDef = cleanVal;
        if (cleanVal > 0.0008) {
          if (firstContactIdx < 0) firstContactIdx = k;
          lastContactIdx = k;
          contactCount++;
        }
      }
    }

    const aC = def.arcC!, aL = def.arcL!, aR = def.arcR!;
    for (let k = 0; k < TIRE_ARC_SAMPLES; k++) {
      // Pressing in shows at once (or the round tyre would dig a notch the ground never recovers from); release is eased.
      const back = dxHub * ARC_COS[k];
      const c = Math.max(ARC_FREE, Math.min(maxSidewall, this._rawC[k] - back));
      const l = Math.max(ARC_FREE, Math.min(maxSidewall, this._rawL[k] - back));
      const q = Math.max(ARC_FREE, Math.min(maxSidewall, this._rawR[k] - back));
      aC[k] = c > aC[k] ? c : aC[k] + (c - aC[k]) * indentSmoothAlpha;
      aL[k] = l > aL[k] ? l : aL[k] + (l - aL[k]) * indentSmoothAlpha;
      aR[k] = q > aR[k] ? q : aR[k] + (q - aR[k]) * indentSmoothAlpha;
    }

    def.contactCount = contactCount;
    def.maxDeflectionM = maxDef;
    // Continuous energy-weighted average deflection (C1-smooth across bin entry/exit — zero bin-count jumps!)
    def.avgDeflectionM = sumDef > 1e-5 ? sumDefSq / sumDef : 0;
    // Exact geometric loaded radius (hub center to ground at contact patch bottom)
    def.loadedRadiusM = Math.max(spec.rimRadius + 0.02, tireR - def.maxDeflectionM);

    if (contactCount > 0) {
      const spanStartIdx = firstRawIdx >= 0 ? firstRawIdx : firstContactIdx;
      const spanEndIdx = lastRawIdx >= 0 ? lastRawIdx : lastContactIdx;
      let thetaStart = ARC_ANGLES[spanStartIdx];
      if (spanStartIdx > 0) {
        const pIn = this._rawPenY[spanStartIdx] - dxHub * this.up.y;
        const pOut = this._rawPenY[spanStartIdx - 1] - dxHub * this.up.y;
        if (pIn > 0 && pOut < 0) {
          thetaStart -= ARC_STEP_RAD * (pIn / (pIn - pOut));
        }
      }
      let thetaEnd = ARC_ANGLES[spanEndIdx];
      if (spanEndIdx < TIRE_ARC_SAMPLES - 1) {
        const pIn = this._rawPenY[spanEndIdx] - dxHub * this.up.y;
        const pOut = this._rawPenY[spanEndIdx + 1] - dxHub * this.up.y;
        if (pIn > 0 && pOut < 0) {
          thetaEnd += ARC_STEP_RAD * (pIn / (pIn - pOut));
        }
      }
      def.contactPatchLengthM = tireR * Math.max(0.04, Math.sin(thetaEnd) - Math.sin(thetaStart));
    } else {
      def.contactPatchLengthM = 0;
    }
    if (maxDef > 1e-4) {
      const defRatio = Math.min(1, maxDef / maxSidewall);
      def.sidewallBulge = Math.min(1, Math.pow(defRatio, 0.88) * lowPsiBulgeBoost);
    } else {
      def.sidewallBulge = 0;
    }

    w.waterDepth = this.waterDepth;
    w.rutDepth = this.rutDepth;
    w.priorRut = this.priorRut;
    w.layer = this.layer;
    w.rutStep = this.rutStep;
    if (w.grounded && this.sumF > 1) {
      w.contactPoint.copy(this.cp).addScaledVector(this.up, dxHub);
      // The ground's own slope; on a ledge or stone also the direction the carcass is pushed in, so the tread climbs it.
      const n = w.contactNormal, k = 0.55 * this.step;
      if (k > 0) {
        const inv = 1 / Math.max(1e-3, Math.hypot(this.fUp, this.fFwd));
        n.copy(this.up).multiplyScalar(this.fUp * inv).addScaledVector(this.fwd, this.fFwd * inv);
        n.multiplyScalar(k).addScaledVector(this.normal, 1 - k).normalize();
      } else n.copy(this.normal);
      w.surface = this._binSurface[this.deepest];
    } else {
      w.contactPoint.copy(w.worldHubPos).addScaledVector(this.up, -tireR);
      w.contactNormal.set(0, 1, 0);
      w.surface = this._binSurface[6];
    }
  }

  private stepBlend(): number {
    const d = this.deepest;
    const refX = this._binPx[d], refH = this._binEffH[d], refZ = this._binPz[d];
    const n = this.normal, inv = 1 / Math.max(0.25, n.y);
    let worst = 0;
    for (let k = 0; k < TIRE_ARC_SAMPLES; k++) {
      if (this._rawIndents[k] <= 0) continue;
      const flat = refH - (n.x * (this._binPx[k] - refX) + n.z * (this._binPz[k] - refZ)) * inv;
      const err = Math.abs(this._binEffH[k] - flat);
      if (err > worst) worst = err;
    }
    return Math.min(1, Math.max(0, (worst - 0.003) / 0.017));
  }

  private _hardH = 0;

  /** Height a tread edge rests on; same model as the centre line. Also leaves the arc-free support in _hardH. */
  private _contactHeight(g: { height: number; soft?: number; disp?: number }, z: number, f: number, rho: number): number {
    const h = g.height, soft = g.soft ?? 0;
    this._hardH = h;
    if (soft <= 0.002) return h;
    const d = g.disp ?? 0, m = Math.min(z, soft);
    const floor = h - (d > 0 ? d * (1 - HEAP_FIRM) : d) - m;
    if (floor >= h) return h;
    this._hardH = floor;
    return Math.min(h, floor + (m / (m + f)) * rho);
  }
}
