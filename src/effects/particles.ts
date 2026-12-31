import * as THREE from 'three';
import { VehiclePhysics } from '../physics/vehiclePhysics';
import { SOIL_PROFILES } from '../physics/terramechanics';
import { UNLIT } from '../render/atmosphere';
import { GROUND } from '../world/groundWetness';
import { addWake, WATER_LIGHT } from '../world/waterShader';
import { createSoftParticleTexture } from '../world/terrainMaterial';

type WheelWithMudCoat = VehiclePhysics['wheels'][number] & {
  mudCoat?: number;
};

// Pre-allocated rich dark mud & bog color palettes (zero per-frame allocations)
const MUD_CLOD_COLORS = [0x2e1d10, 0x3b2616, 0x482f1b, 0x25170c];
const BOG_CLOD_COLORS = [0x1f130a, 0x2a1a0e, 0x362213, 0x24160b];
const BOG_SPLASH_COLORS = [0x2e1e11, 0x3d2817, 0x4b3421, 0x27190d];
const SNOW_POWDER_COLORS = [0xf8fafc, 0xe0f2fe, 0xe2e8f0];

interface Particle {
  alive: boolean;
  age: number;
  life: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  sizeStart: number;
  sizeEnd: number;
  hardness: number;
  r: number;
  g: number;
  b: number;
  baseAlpha: number;
  /** Heavy clods stay lying at this height for a moment instead of falling through the ground */
  floor: number;
}

export class TerrainParticleSystem {
  readonly points: THREE.Points;
  private readonly maxCount = 640;
  private readonly particles: Particle[] = [];
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly alphas: Float32Array;
  private readonly sizes: Float32Array;
  private readonly hardnesses: Float32Array;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly colAttr: THREE.BufferAttribute;
  private readonly alphaAttr: THREE.BufferAttribute;
  private readonly sizeAttr: THREE.BufferAttribute;
  private readonly hardAttr: THREE.BufferAttribute;
  private readonly particleTex: THREE.CanvasTexture;
  private readonly spawnAccum = new Float32Array(4);
  private readonly shedAccum = new Float32Array(4);
  private readonly sprayAccum = new Float32Array(4);
  private readonly wasDeep = new Uint8Array(4);
  private clock = 10;
  private nextWake = 0;
  private readonly tmpSide = new THREE.Vector3();
  private cursor = 0;

  // Reusable scratch objects (zero per-frame GC allocations!)
  private readonly tmpColor = new THREE.Color();
  private readonly tmpFwd = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpKick = new THREE.Vector3();

  constructor() {
    this.positions = new Float32Array(this.maxCount * 3);
    this.colors = new Float32Array(this.maxCount * 3);
    this.alphas = new Float32Array(this.maxCount);
    this.sizes = new Float32Array(this.maxCount);
    this.hardnesses = new Float32Array(this.maxCount);

    for (let i = 0; i < this.maxCount; i++) {
      this.particles.push({
        alive: false,
        age: 0,
        life: 1,
        x: 0,
        y: -999,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: 5.8,
        sizeStart: 0.65,
        sizeEnd: 1.5,
        hardness: 0,
        r: 1,
        g: 1,
        b: 1,
        baseAlpha: 0.75,
        floor: -1e9
      });
      this.positions[i * 3 + 1] = -999;
      this.alphas[i] = 0;
      this.sizes[i] = 0;
      this.hardnesses[i] = 0;
    }

    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3);
    this.colAttr = new THREE.BufferAttribute(this.colors, 3);
    this.alphaAttr = new THREE.BufferAttribute(this.alphas, 1);
    this.sizeAttr = new THREE.BufferAttribute(this.sizes, 1);
    this.hardAttr = new THREE.BufferAttribute(this.hardnesses, 1);

    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('color', this.colAttr);
    geo.setAttribute('aAlpha', this.alphaAttr);
    geo.setAttribute('aSize', this.sizeAttr);
    geo.setAttribute('aHardness', this.hardAttr);

    this.particleTex = createSoftParticleTexture();
    const mat = new THREE.PointsMaterial({
      size: 0.88,
      map: this.particleTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.90,
      depthWrite: false
    });

    mat.customProgramCacheKey = () => 'terra-soft-particles-v3';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uUnlit = UNLIT;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute float aAlpha;
          attribute float aSize;
          attribute float aHardness;
          varying float vAlpha;
          varying float vHardness;`
        )
        .replace(
          'gl_PointSize = size;',
          `vAlpha = aAlpha;
          vHardness = aHardness;
          gl_PointSize = size * aSize;`
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying float vAlpha;
          uniform vec3 uUnlit;
          varying float vHardness;`
        )
        .replace(
          'vec4 diffuseColor = vec4( diffuse, opacity );',
          `if ( vAlpha <= 0.004 ) discard;
          vec4 diffuseColor = vec4( diffuse, opacity * vAlpha );`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          if ( vHardness > 0.02 ) {
            vec2 pc = gl_PointCoord * 2.0 - 1.0;
            float dist = length( pc );
            float ang = dist > 1e-4 ? atan( pc.y, pc.x ) : 0.0;
            // Organic lumpy silhouette for flying mud clods & wet bog droplets
            float clodRad = 0.72 + 0.14 * sin( ang * 3.0 + vHardness * 6.2831 ) + 0.08 * cos( ang * 5.0 - vHardness * 4.1 );
            float clodAlpha = 1.0 - smoothstep( clodRad * 0.56, clodRad, dist );
            float hardA = opacity * vAlpha * clodAlpha;
            diffuseColor.a = mix( diffuseColor.a, hardA, clamp( vHardness, 0.0, 1.0 ) );
            // Subtle sunlit wet specular glint on upper edge of dark mud clods & bog droplets
            float wetSheen = smoothstep( 0.25, 0.90, -pc.y * 0.72 - pc.x * 0.38 ) * clodAlpha * vHardness;
            diffuseColor.rgb += vec3( 0.075, 0.052, 0.032 ) * wetSheen;
          }
          diffuseColor.rgb *= uUnlit;
          if ( diffuseColor.a <= 0.004 ) discard;`
        );
    };

    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
  }

  private spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    colorHex: number,
    life: number,
    baseAlpha: number,
    sizeStart: number,
    sizeEnd: number,
    gravity: number,
    hardness: number
  ): void {
    const idx = this.cursor;
    const p = this.particles[idx];
    this.cursor = (this.cursor + 1) % this.maxCount;
    this.tmpColor.setHex(colorHex);
    p.alive = true;
    p.age = 0;
    p.life = life;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.gravity = gravity;
    p.sizeStart = sizeStart;
    p.sizeEnd = sizeEnd;
    p.hardness = hardness;
    p.r = this.tmpColor.r;
    p.g = this.tmpColor.g;
    p.b = this.tmpColor.b;
    p.baseAlpha = baseAlpha;
    p.floor = -1e9;

    // Write pure dust/mud/water RGB & clod hardness once at spawn (fade handled via aAlpha -> zero black soot!)
    this.colors[idx * 3] = p.r;
    this.colors[idx * 3 + 1] = p.g;
    this.colors[idx * 3 + 2] = p.b;
    this.positions[idx * 3] = x;
    this.positions[idx * 3 + 1] = y;
    this.positions[idx * 3 + 2] = z;
    this.alphas[idx] = 0;
    this.sizes[idx] = sizeStart;
    this.hardnesses[idx] = hardness;
  }

  private dropped = false;
  /** Water of the car wash: a drop, or the mist where it hits */
  drop(x: number, y: number, z: number, vx: number, vy: number, vz: number, color: number, life: number, mist: boolean): void {
    this.dropped = true;
    if (mist) this.spawn(x, y, z, vx, vy, vz, color, life, 0.55, 0.8, 2.6, 0.8, 0);
    else this.spawn(x, y, z, vx, vy, vz, color, life, 0.9, 0.2, 0.42, 6, 0.3);
  }

  /** Bow wave, wake and entry splash in water; spray from wet tarmac and puddles. */
  private emitWaterAndSpray(i: number, dt: number, phys: VehiclePhysics): void {
    const w = phys.wheels[i];
    const speed = Math.hypot(phys.velocity.x, phys.velocity.z);
    const deep = w.grounded && w.waterDepth > 0.08 && w.surface !== 'soupy_bog';
    const cp = w.contactPoint, r = Math.random;
    const side = this.tmpSide.set(1, 0, 0).applyQuaternion(phys.quaternion);
    // +x is the left of the truck; wheels 0 and 2 are on that side
    const out = i % 2 === 0 ? 1 : -1;
    const dir = phys.forwardSpeedMs >= 0 ? 1 : -1;
    const leading = dir > 0 ? i < 2 : i >= 2;

    if (deep) {
      const top = cp.y + w.waterDepth, depth = Math.min(1, w.waterDepth / 0.5);
      if (!this.wasDeep[i] && speed > 1.5) {
        // Hitting the water throws a sheet up and forward.
        const n = Math.min(14, 3 + speed * 1.6);
        for (let k = 0; k < n; k++) {
          const a = (r() - 0.5) * 2.4, f = speed * (0.35 + r() * 0.5) * dir;
          this.spawn(cp.x, top, cp.z, this.tmpFwd.x * f + side.x * (out * 1.4 + a), 1.2 + r() * Math.min(4, speed * 0.55),
            this.tmpFwd.z * f + side.z * (out * 1.4 + a), 0xdceaf2, 0.6 + r() * 0.4, 0.6, 0.22, 0.75, 9.8, 0.35);
        }
      }
      if (speed > 0.8) {
        this.sprayAccum[i] += dt * Math.min(leading ? 34 : 14, speed * (leading ? 6 : 2.5)) * (0.5 + depth);
        while (this.sprayAccum[i] >= 1) {
          this.sprayAccum[i] -= 1;
          if (leading && r() < 0.62) {
            // Bow wave: pushed ahead and rolling outwards
            const f = speed * (0.55 + r() * 0.35) * dir, s = out * (0.5 + speed * (0.18 + r() * 0.22));
            this.spawn(cp.x + side.x * out * 0.16 + this.tmpFwd.x * dir * 0.35, top + 0.03, cp.z + side.z * out * 0.16 + this.tmpFwd.z * dir * 0.35,
              this.tmpFwd.x * f + side.x * s, 0.5 + r() * Math.min(2.6, speed * 0.42), this.tmpFwd.z * f + side.z * s,
              0xd6e6ee, 0.45 + r() * 0.35, 0.5, 0.20 + depth * 0.12, 0.55 + depth * 0.4, 8.5, 0.2);
          } else {
            // Foam that stays behind on the surface and drifts apart
            this.spawn(cp.x + (r() - 0.5) * 0.3, top + 0.02, cp.z + (r() - 0.5) * 0.3, side.x * out * 0.45, 0, side.z * out * 0.45,
              0xe4eef2, 1.3 + r() * 0.9, 0.34, 0.35, 1.5, 0, 0);
          }
        }
      }
    } else if (w.grounded && GROUND.wet > 0.25 && speed > 4.5 && w.surface !== 'mud' && w.surface !== 'snow' && w.surface !== 'soupy_bog') {
      // Water squeezed out of the tread hangs behind the wheels as mist, with heavier drops below it.
      const firm = w.surface === 'asphalt' || w.surface === 'rock';
      const rate = Math.min(56, (speed - 4) * 4) * GROUND.wet * (firm ? 1 : 0.5) * (0.6 + GROUND.puddle * 0.4);
      this.sprayAccum[i] += rate * dt;
      while (this.sprayAccum[i] >= 1) {
        this.sprayAccum[i] -= 1;
        const drop = r() < 0.4, back = -speed * dir * (drop ? 0.18 : 0.05);
        this.spawn(cp.x + (r() - 0.5) * 0.24, cp.y + 0.12 + r() * 0.2, cp.z + (r() - 0.5) * 0.24,
          phys.velocity.x * 0.45 + this.tmpFwd.x * back + (r() - 0.5) * 1.1, (drop ? 1.3 : 0.7) + r() * Math.min(1.8, speed * 0.1),
          phys.velocity.z * 0.45 + this.tmpFwd.z * back + (r() - 0.5) * 1.1,
          firm ? 0xf2f6f9 : 0xb3a48e, drop ? 0.4 + r() * 0.2 : 0.7 + r() * 0.5, drop ? 0.55 : 0.34, drop ? 0.10 : 0.45, drop ? 0.16 : 2.7, drop ? 9.8 : 0.5, drop ? 0.4 : 0);
      }
    } else this.sprayAccum[i] = 0;
    this.wasDeep[i] = deep ? 1 : 0;
  }

  update(dt: number, phys: VehiclePhysics): void {
    if (dt <= 0) return;

    this.tmpFwd.set(0, 0, 1).applyQuaternion(phys.quaternion);
    this.tmpUp.set(0, 1, 0).applyQuaternion(phys.quaternion);

    let anyActive = false;
    this.clock += dt;
    WATER_LIGHT.uWakeT.value[0] = this.clock;
    const p0 = phys.wheels[2], p1 = phys.wheels[3];
    const v = Math.hypot(phys.velocity.x, phys.velocity.z);
    if (v > 0.6 && this.clock > this.nextWake && (p0.waterDepth > 0.08 || p1.waterDepth > 0.08)) {
      // One ring per 1.1 m travelled
      this.nextWake = this.clock + Math.max(0.12, 1.1 / v);
      addWake((p0.contactPoint.x + p1.contactPoint.x) * 0.5, (p0.contactPoint.z + p1.contactPoint.z) * 0.5, Math.min(1, 0.25 + v * 0.14), this.clock);
    }
    const first = this.cursor;
    let spawnedAny = false;

    for (let i = 0; i < 4; i++) {
      const w = phys.wheels[i];
      this.emitWaterAndSpray(i, dt, phys);
      if (!w.grounded) {
        this.spawnAccum[i] = 0;
        this.shedAccum[i] = 0;
        continue;
      }

      const mudCoat = Math.max(0, Math.min(1, (w as WheelWithMudCoat).mudCoat ?? 0));
      const wheelSpeed = Math.abs(w.omega * phys.spec.tireRadius);
      const absSlip = Math.abs(w.slipRatio);
      const slipIntensity = absSlip * wheelSpeed;
      const isSoupyBog = w.surface === 'soupy_bog';
      const isMud = w.surface === 'mud';
      const isSnow = w.surface === 'snow';
      const isMuddySurface = isMud || isSoupyBog;
      const inWater = w.waterDepth > 0.08 && !isSoupyBog;

      // Align kick vector with actual steered wheel rolling axis for front wheels
      this.tmpKick.copy(this.tmpFwd);
      if (w.isFront && Math.abs(w.steerAngle) > 1e-4) {
        this.tmpKick.applyAxisAngle(this.tmpUp, w.steerAngle);
      }
      const kickDir = -Math.sign(w.omega || 1);

      // 1. Primary Surface Emission: Chunky Mud Clods / Soupy Bog Slurry / Water Spray / Dust
      if (isMuddySurface) {
        if (absSlip > 0.15 || wheelSpeed > 2.0) {
          const spinDrive = Math.max(absSlip * Math.max(1.5, wheelSpeed), wheelSpeed * 0.52);
          const emitRate = isSoupyBog
            ? Math.min(72, (spinDrive * 16 + (w.waterDepth > 0.05 ? 14 : 6)) * (0.85 + mudCoat * 0.45))
            : Math.min(58, (spinDrive * 13 + 4) * (0.85 + mudCoat * 0.40));

          this.spawnAccum[i] += emitRate * dt;
          const count = Math.min(4, Math.floor(this.spawnAccum[i]));
          if (count > 0) {
            this.spawnAccum[i] -= count;
            const clodRatio = isSoupyBog ? 0.52 : 0.68;

            for (let k = 0; k < count; k++) {
              const isClod = Math.random() < clodRatio;
              if (isClod) {
                // Heavy dark mud clod flung high off rotating lugs with strong ballistic gravity
                const palette = isSoupyBog ? BOG_CLOD_COLORS : MUD_CLOD_COLORS;
                const colorHex = palette[(Math.random() * palette.length) | 0];
                const speedKick = Math.min(7.8, wheelSpeed * 0.62 + absSlip * 2.4 + 1.1);
                const latSpread = isSoupyBog ? 2.3 : 1.8;
                const vx = this.tmpKick.x * kickDir * speedKick + (Math.random() - 0.5) * latSpread;
                const vy =
                  (isSoupyBog ? 2.8 : 2.4) +
                  Math.min(3.2, wheelSpeed * 0.26 + absSlip * 1.4) +
                  Math.random() * 1.8;
                const vz = this.tmpKick.z * kickDir * speedKick + (Math.random() - 0.5) * latSpread;
                // Now and then a whole lump comes off between the lugs.
                const lump = Math.random() < 0.12 + absSlip * 0.10;
                const sz = lump ? 0.24 + Math.random() * 0.16 : 0.07 + Math.random() ** 2 * 0.17;
                const life = 0.70 + Math.random() * 0.50;
                const hardness = 0.82 + Math.random() * 0.18;

                this.spawn(
                  w.contactPoint.x + this.tmpKick.x * kickDir * 0.14 + (Math.random() - 0.5) * 0.26,
                  w.contactPoint.y + 0.14 + Math.random() * 0.24,
                  w.contactPoint.z + this.tmpKick.z * kickDir * 0.14 + (Math.random() - 0.5) * 0.26,
                  vx,
                  vy,
                  vz,
                  colorHex,
                  life,
                  0.95,
                  sz,
                  sz * 0.72,
                  isSoupyBog ? 12.2 : 13.4,
                  hardness
                );
                this.particles[(this.cursor + this.maxCount - 1) % this.maxCount].floor = w.contactPoint.y + 0.02;
              } else {
                // Dense wet soupy bog splash / mud slurry burst
                const colorHex = isSoupyBog
                  ? BOG_SPLASH_COLORS[(Math.random() * BOG_SPLASH_COLORS.length) | 0]
                  : SOIL_PROFILES[w.surface].particleColor;
                const speedKick = Math.min(6.4, wheelSpeed * 0.50 + absSlip * 1.8 + 0.9);
                const latSpread = isSoupyBog ? 3.0 : 2.2;
                const vx = this.tmpKick.x * kickDir * speedKick + (Math.random() - 0.5) * latSpread;
                const vy = (isSoupyBog ? 2.4 : 1.9) + Math.random() * 2.5;
                const vz = this.tmpKick.z * kickDir * speedKick + (Math.random() - 0.5) * latSpread;
                const sz = (isSoupyBog ? 0.34 : 0.30) + Math.random() * 0.30;
                const life = 0.46 + Math.random() * 0.34;
                const hardness = 0.48 + Math.random() * 0.24;

                this.spawn(
                  w.contactPoint.x + (Math.random() - 0.5) * 0.28,
                  w.contactPoint.y + 0.14 + Math.random() * 0.16,
                  w.contactPoint.z + (Math.random() - 0.5) * 0.28,
                  vx,
                  vy,
                  vz,
                  colorHex,
                  life,
                  0.86,
                  sz * 0.78,
                  sz * 1.28,
                  9.8,
                  hardness
                );
              }
              spawnedAny = true;
              anyActive = true;
            }
          }
        } else {
          this.spawnAccum[i] = 0;
        }
        this.shedAccum[i] = 0;
      } else if (isSnow) {
        // Crisp white & ice-blue alpine snow powder spray kicked up behind spinning wheels
        if (absSlip > 0.12 || wheelSpeed > 1.8) {
          const emitRate = Math.min(62, Math.max(absSlip * 26, wheelSpeed * 6.5));
          this.spawnAccum[i] += emitRate * dt;
          const count = Math.min(4, Math.floor(this.spawnAccum[i]));
          if (count > 0) {
            this.spawnAccum[i] -= count;
            for (let k = 0; k < count; k++) {
              const colorHex = SNOW_POWDER_COLORS[(Math.random() * SNOW_POWDER_COLORS.length) | 0];
              const speedKick = Math.min(6.4, wheelSpeed * 0.50 + absSlip * 2.2 + 0.8);
              const vx = this.tmpKick.x * kickDir * speedKick + (Math.random() - 0.5) * 2.2;
              const vy = 1.6 + Math.min(2.6, wheelSpeed * 0.22 + absSlip * 1.1) + Math.random() * 1.5;
              const vz = this.tmpKick.z * kickDir * speedKick + (Math.random() - 0.5) * 2.2;
              const sz = 0.42 + Math.random() * 0.34;
              const life = 0.65 + Math.random() * 0.45;
              this.spawn(
                w.contactPoint.x + this.tmpKick.x * kickDir * 0.16 + (Math.random() - 0.5) * 0.26,
                w.contactPoint.y + 0.14 + Math.random() * 0.18,
                w.contactPoint.z + this.tmpKick.z * kickDir * 0.16 + (Math.random() - 0.5) * 0.26,
                vx,
                vy,
                vz,
                colorHex,
                life,
                0.78,
                sz * 0.72,
                sz * 1.85,
                6.2,
                0.32
              );
              spawnedAny = true;
              anyActive = true;
            }
          }
        } else {
          this.spawnAccum[i] = 0;
        }
        this.shedAccum[i] = 0;
      } else {
        // Water crossing or dry surfaces (packed_dirt, gravel, sand, rock, water_bed)
        // Loose, dry ground trails dust even without wheelspin; tarmac and turf only smoke when a tyre slides.
        const dustiness = w.surface === 'sand' || w.surface === 'packed_dirt' || w.surface === 'gravel' ? 0.05
          : w.surface === 'forest_soil' ? 0.02 : 0;
        const dry = 1 - Math.min(1, GROUND.wet * 3);
        const shouldEmitPrimary = inWater
          ? wheelSpeed >= 0.8 || phys.speedKmh >= 3
          : slipIntensity >= 0.65 || wheelSpeed >= 4.2;

        if (shouldEmitPrimary) {
          const emitRate = inWater
            ? Math.min(54, (wheelSpeed * 0.28 + phys.speedKmh * 0.035) * 42)
            : Math.min(46, (slipIntensity * 0.25 + dustiness * dry * wheelSpeed) * 38 * (0.35 + 0.65 * dry));

          this.spawnAccum[i] += emitRate * dt;
          const count = Math.min(3, Math.floor(this.spawnAccum[i]));
          if (count > 0) {
            this.spawnAccum[i] -= count;
            const colorHex = inWater ? 0xdff4ff : SOIL_PROFILES[w.surface].particleColor;
            const baseAlpha = inWater ? 0.66 : 0.30;

            for (let k = 0; k < count; k++) {
              const speedKick = Math.min(5.2, wheelSpeed * 0.42 + 0.8);
              const vx = this.tmpKick.x * kickDir * speedKick + (Math.random() - 0.5) * 1.5;
              const vy = inWater ? 1.9 + Math.random() * 1.9 : 0.5 + Math.random() * 0.8;
              const vz = this.tmpKick.z * kickDir * speedKick + (Math.random() - 0.5) * 1.5;
              const life = inWater ? 0.65 + Math.random() * 0.35 : 1.1 + Math.random() * 0.9;
              const baseSize = inWater
                ? 0.60 + Math.random() * 0.35
                : 0.80 + Math.random() * 0.45;

              this.spawn(
                w.contactPoint.x + (Math.random() - 0.5) * 0.25,
                w.contactPoint.y + 0.14,
                w.contactPoint.z + (Math.random() - 0.5) * 0.25,
                vx,
                vy,
                vz,
                colorHex,
                life,
                baseAlpha,
                baseSize * 0.65,
                baseSize * (inWater ? 1.60 : 3.4),
                inWater ? 7.4 : 0.35,
                inWater ? 0.22 : 0.0
              );
              spawnedAny = true;
              anyActive = true;
            }
          }
        } else {
          this.spawnAccum[i] = 0;
        }

        // 2. Dry-Ground Centrifugal Mud Shedding when driving fast (> 6.5 m/s) with mud-coated tires (> 0.15)!
        if (!inWater && wheelSpeed > 6.5 && mudCoat > 0.15) {
          const speedOver = Math.min(14.0, wheelSpeed - 6.5);
          const shedRate = Math.min(36, (4.5 + speedOver * 2.8) * mudCoat);
          this.shedAccum[i] += shedRate * dt;
          const shedCount = Math.min(3, Math.floor(this.shedAccum[i]));
          if (shedCount > 0) {
            this.shedAccum[i] -= shedCount;
            for (let k = 0; k < shedCount; k++) {
              const colorHex = MUD_CLOD_COLORS[(Math.random() * MUD_CLOD_COLORS.length) | 0];
              const speedKick = Math.min(9.0, wheelSpeed * 0.56 + 1.2);
              const vx = this.tmpKick.x * kickDir * speedKick + (Math.random() - 0.5) * 1.45;
              const vy = 2.0 + Math.min(2.8, speedOver * 0.24) + Math.random() * 1.45;
              const vz = this.tmpKick.z * kickDir * speedKick + (Math.random() - 0.5) * 1.45;
              const sz = 0.24 + Math.random() * 0.24;
              const life = 0.48 + Math.random() * 0.36;
              const hardness = 0.85 + Math.random() * 0.15;

              this.spawn(
                w.contactPoint.x + this.tmpKick.x * kickDir * 0.18 + (Math.random() - 0.5) * 0.24,
                w.contactPoint.y + 0.20 + Math.random() * 0.32,
                w.contactPoint.z + this.tmpKick.z * kickDir * 0.18 + (Math.random() - 0.5) * 0.24,
                vx,
                vy,
                vz,
                colorHex,
                life,
                0.92,
                sz,
                sz * 0.70,
                13.6,
                hardness
              );
              spawnedAny = true;
              anyActive = true;
            }
          }
        } else {
          this.shedAccum[i] = 0;
        }
      }
    }

    if (this.cursor !== first || this.dropped) spawnedAny = true;
    this.dropped = false;
    // Framerate- and slow-mo-independent exponential aerodynamic drag (soft dust vs heavy ballistic mud clods)
    const dragSoft = Math.exp(-dt * 1.32);
    const dragHeavy = Math.exp(-dt * 0.40);

    for (let i = 0; i < this.maxCount; i++) {
      const p = this.particles[i];
      if (!p.alive) continue;
      anyActive = true;

      p.age += dt;
      if (p.age >= p.life) {
        p.alive = false;
        this.positions[i * 3 + 1] = -999;
        this.alphas[i] = 0;
        this.sizes[i] = 0;
        continue;
      }

      const drag = dragSoft + (dragHeavy - dragSoft) * p.hardness;
      p.vy -= p.gravity * dt;
      p.vx *= drag;
      p.vz *= drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < p.floor && p.vy < 0) {
        p.y = p.floor;
        p.vx = p.vy = p.vz = 0;
        p.gravity = 0;
        p.life = Math.min(p.life, p.age + 0.35);
        p.floor = -1e9;
      }

      const t = p.age / p.life;
      const fadeIn = t < 0.08 ? t / 0.08 : 1.0;
      const fadeOut = p.hardness > 0.6 ? Math.max(0, 1 - t * t * t) : (1 - t) * (1 - t);

      this.positions[i * 3] = p.x;
      this.positions[i * 3 + 1] = p.y;
      this.positions[i * 3 + 2] = p.z;
      this.alphas[i] = p.baseAlpha * fadeIn * fadeOut;
      this.sizes[i] = p.sizeStart + (p.sizeEnd - p.sizeStart) * t;
    }

    if (anyActive) {
      this.posAttr.needsUpdate = true;
      this.alphaAttr.needsUpdate = true;
      this.sizeAttr.needsUpdate = true;
    }
    if (spawnedAny) {
      this.colAttr.needsUpdate = true;
      this.hardAttr.needsUpdate = true;
    }
  }

  dispose(): void {
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
    this.particleTex.dispose();
  }
}
