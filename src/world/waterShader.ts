import * as THREE from 'three';

/**
 * Animated Fresnel River Water Material with dual scrolling procedural normal waves,
 * sunlit specular glints, shoreline darkening & realistic sky reflections!
 */
export interface WaterMaterialOptions {
  shallowColor?: number;
  deepColor?: number;
  fogColor?: number;
  fogDensity?: number;
  waveScale?: number;
  opacityBase?: number;
  transparent?: boolean;
}

const WAKE_RINGS = 10;
let wakeNext = 0;

/** Lets the truck disturb the surface at (x, z). `now` runs on the same clock as wakeClock(). */
export function addWake(x: number, z: number, strength: number, now: number): void {
  WATER_LIGHT.uWake.value.set([x, z, now, strength], wakeNext * 4);
  wakeNext = (wakeNext + 1) % WAKE_RINGS;
  WATER_LIGHT.uWakeT.value[1] = now;
}

/** Set by Weather, shared by all water. uFogA: extra fog density, share of the real horizon colour in the fog. */
export const WATER_LIGHT = {
  uLit: { value: new Float32Array([1, 1, 1]) },
  uSunC: { value: new Float32Array([1, 1, 1]) },
  uFogC: { value: new Float32Array([1, 1, 1]) },
  uFogA: { value: new Float32Array([0, 0]) },
  /** Rings left by the truck: x, z, birth time, strength (0 = unused) */
  uWake: { value: new Float32Array(4 * WAKE_RINGS) },
  uWakeT: { value: new Float32Array([0, 0]) }
};

export function createRealisticWaterMaterial(opts: WaterMaterialOptions = {}): {
  material: THREE.ShaderMaterial;
  update: (time: number, sunDir: THREE.Vector3) => void;
} {
  const waveScale = opts.waveScale ?? 1.0;
  const opacityBase = opts.opacityBase ?? 0.68;
  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.55, 0.42, 0.48).normalize() },
    uSkyColor: { value: new THREE.Color(0x88b3d8) },
    uHorizonColor: { value: new THREE.Color(0xccd8e2) },
    uShallowColor: { value: new THREE.Color(opts.shallowColor ?? 0x275452) },
    uDeepColor: { value: new THREE.Color(opts.deepColor ?? 0x0b222e) },
    uSunColor: { value: new THREE.Color(0xffe6bd) },
    uFogColor: { value: new THREE.Color(opts.fogColor ?? 0xbdcbd6) },
    uFogDensity: { value: opts.fogDensity ?? 0.0028 },
    uWaveScale: { value: waveScale },
    uOpacityBase: { value: opacityBase },
    ...WATER_LIGHT
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: opts.transparent ?? true,
    depthWrite: opts.transparent === false,
    vertexShader: `
      uniform float uTime;
      uniform float uWaveScale;
      varying vec3 vWorldPos;
      varying float vFogDepth;

      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        // Gentle flowing surface ripples
        float w1 = sin(worldPosition.x * 0.42 * uWaveScale + uTime * 1.65) * 0.022;
        float w2 = cos(worldPosition.z * 0.58 * uWaveScale - uTime * 1.3) * 0.018;
        worldPosition.y += w1 + w2;
        vWorldPos = worldPosition.xyz;
        vec4 mvPos = viewMatrix * worldPosition;
        vFogDepth = -mvPos.z;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uWaveScale;
      uniform float uOpacityBase;
      uniform vec3 uSunDir;
      uniform vec3 uSkyColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uShallowColor;
      uniform vec3 uDeepColor;
      uniform vec3 uSunColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      uniform vec3 uLit; uniform vec3 uSunC; uniform vec3 uFogC; uniform vec2 uFogA;
      uniform vec4 uWake[10]; uniform vec2 uWakeT;

      varying vec3 vWorldPos;
      varying float vFogDepth;

      // Multi-wave analytical normal for crisp water sparkles without texture seams
      vec3 computeWaterNormal(vec2 p, float t) {
        vec2 q = p * uWaveScale;
        float dx = 0.0;
        float dz = 0.0;
        // 4 directional flowing wave trains
        float a1 = q.x * 1.15 + q.y * 0.45 + t * 2.1;
        dx += cos(a1) * 0.055; dz += cos(a1) * 0.022;

        float a2 = q.x * 2.3 - q.y * 1.65 + t * 2.8;
        dx += cos(a2) * 0.042; dz -= cos(a2) * 0.030;

        float a3 = q.x * 4.7 + q.y * 3.8 - t * 3.5;
        dx += cos(a3) * 0.028; dz += cos(a3) * 0.024;

        float a4 = q.x * 8.5 - q.y * 7.2 + t * 4.4;
        dx += cos(a4) * 0.016; dz -= cos(a4) * 0.014;

        return normalize(vec3(-dx, 1.0, -dz));
      }

      void main() {
        vec3 N = computeWaterNormal(vWorldPos.xz, uTime);
        float churn = 0.0;
        if (uWakeT.x - uWakeT.y < 5.0 && vFogDepth < 45.0) {
          vec2 s = vec2(0.0);
          for (int i = 0; i < 10; i++) {
            float age = uWakeT.x - uWake[i].z;
            if (uWake[i].w <= 0.0 || age > 5.0) continue;
            vec2 d = vWorldPos.xz - uWake[i].xy; float l = length(d), r = 0.7 + age * 1.5, k = l - r;
            float a = uWake[i].w * (1.0 - age / 5.0) * exp(-k * k * 5.0);
            s += d / max(l, 0.05) * sin(k * 7.0) * a;
            churn += uWake[i].w * exp(-l * l * 1.1) * max(0.0, 1.0 - age * 0.45);
          }
          N = normalize(N + vec3(s.x, 0.0, s.y) * 0.34);
        }
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);

        // Schlick Fresnel reflection
        float NdotV = max(0.0, dot(N, V));
        float fresnel = 0.04 + 0.96 * pow(1.0 - NdotV, 4.2);

        // Sky reflection tint
        vec3 R = reflect(-V, N);
        vec3 skyRefl = mix(uHorizonColor, uSkyColor, smoothstep(0.0, 0.55, max(0.0, R.y)));

        // Water body color
        float rippleMod = sin(vWorldPos.x * 0.6 * uWaveScale + uTime) * 0.5 + 0.5;
        vec3 waterCol = mix(uDeepColor, uShallowColor, 0.35 + rippleMod * 0.2);

        // Crisp sun specular sparkle + broad sun sheen
        vec3 H = normalize(L + V);
        float specTight = pow(max(0.0, dot(N, H)), 240.0) * 2.2;
        float specBroad = pow(max(0.0, dot(N, H)), 28.0) * 0.25;

        vec3 col = mix(waterCol, skyRefl, clamp(fresnel * 0.88 + 0.08, 0.0, 0.92));
        col = col * uLit + uSunColor * uSunC * (specTight + specBroad);

        // Subtle animated current foam streaks
        float foamWave = sin(vWorldPos.x * 1.9 * uWaveScale + sin(vWorldPos.z * 0.8 * uWaveScale) * 2.0 + uTime * 2.2);
        float foam = smoothstep(0.92, 0.99, foamWave) * 0.14;
        if (churn > 0.02) {
          vec2 q = vWorldPos.xz * 5.0;
          foam += min(0.55, churn * 0.5) * smoothstep(-0.4, 1.0, sin(q.x + sin(q.y * 1.3 + uTime)) * sin(q.y * 1.1 - sin(q.x * 0.7)) + churn * 0.5);
        }
        col = mix(col, vec3(0.92, 0.96, 0.98) * uLit, foam);

        // Exponential distance fog matching scene
        float fogFactor = 1.0 - exp(-(uFogDensity + uFogA.x) * (uFogDensity + uFogA.x) * vFogDepth * vFogDepth);
        col = mix(col, mix(uFogColor * uLit, uFogC, uFogA.y), clamp(fogFactor, 0.0, 1.0));

        float alpha = clamp(uOpacityBase + fresnel * 0.28 + foam, uOpacityBase, 0.98);
        gl_FragColor = vec4(col, alpha);
      }
    `
  });

  return {
    material,
    update(time: number, sunDir: THREE.Vector3) {
      uniforms.uTime.value = time;
      uniforms.uSunDir.value.copy(sunDir).normalize();
    }
  };
}
