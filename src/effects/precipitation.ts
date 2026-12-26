import * as THREE from 'three';

const BOX = new THREE.Vector3(26, 15, 26);
const RAIN_V = new THREE.Vector3(1.1, -9.5, 0.5);
const SNOW_V = new THREE.Vector3(0.7, -1.25, 0.35);

/**
 * Rain streaks or snowflakes in a box that travels with the camera and wraps around, so drops stay where they are
 * in the world while the player drives through them. Everything moves on the GPU; the CPU only sets uniforms.
 */
export class Precipitation {
  readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly fallR = new THREE.Vector3();
  private readonly fallS = new THREE.Vector3();
  private readonly lastCam = new THREE.Vector3();
  private readonly camV = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private lamps: THREE.SpotLight[] = [];
  private lampScan = 0;
  private dt = 0;
  private max = 1500;
  private readonly u = {
    uOff: { value: new THREE.Vector3() },
    uVel: { value: new THREE.Vector3() },
    uTime: { value: 0 },
    uSnow: { value: 0 },
    uAlpha: { value: 0 },
    uLight: { value: new Float32Array([1, 1, 1]) },
    uLampP: { value: new THREE.Vector3() },
    uLampD: { value: new THREE.Vector3(0, 0, 1) },
    uLampI: { value: 0 }
  };

  constructor() {
    const N = 2600, seed = new Float32Array(N * 4);
    let s = 777;
    for (let i = 0; i < seed.length; i++) seed[i] = ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
    const box = `vec3(${BOX.x.toFixed(1)}, ${BOX.y.toFixed(1)}, ${BOX.z.toFixed(1)})`;
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
      vertexShader: `
        attribute vec4 aSeed; uniform vec3 uOff; uniform vec3 uVel; uniform float uTime; uniform float uSnow;
        uniform vec3 uLampP; uniform vec3 uLampD; uniform float uLampI;
        varying vec2 vQ; varying float vA; varying float vL;
        void main() {
          vec3 rel = mod(aSeed.xyz * ${box} + uOff, ${box}) - 0.5 * ${box};
          if (uSnow > 0.5) rel += vec3(sin(uTime * 1.3 + aSeed.w * 40.0), 0.0, cos(uTime * 1.1 + aSeed.w * 23.0)) * 0.16;
          float d = length(rel);
          vec3 p;
          if (uSnow > 0.5) {
            float r = 0.012 + 0.016 * aSeed.w;
            vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
            p = rel + right * position.x * r + (up * (position.y * 2.0 - 1.0)) * r - uVel * (position.y - 0.5) * 0.006;
          } else {
            // Streaks lean with the speed of the camera, as on a windscreen.
            vec3 ax = normalize(uVel), side = normalize(cross(ax, rel));
            float w = max(0.0045, d * 0.0011) * (0.7 + 0.6 * aSeed.w);
            p = rel + side * position.x * w - uVel * position.y * (0.034 + 0.022 * aSeed.w);
          }
          vA = smoothstep(0.9, 2.8, d) * smoothstep(13.0, 8.0, d);
          vec3 l = cameraPosition + rel - uLampP; float ld = length(l);
          vL = uLampI * smoothstep(0.72, 0.93, dot(l / max(ld, 0.1), uLampD)) / (1.0 + ld * ld * 0.018);
          vQ = vec2(position.x, position.y * 2.0 - 1.0);
          gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * p, 1.0);
        }`,
      fragmentShader: `
        uniform float uAlpha; uniform float uSnow; uniform vec3 uLight;
        varying vec2 vQ; varying float vA; varying float vL;
        void main() {
          float a = uSnow > 0.5 ? smoothstep(1.0, 0.35, length(vQ)) * 0.95 : (1.0 - vQ.x * vQ.x) * (1.0 - vQ.y * vQ.y) * 0.55;
          vec3 c = (uSnow > 0.5 ? vec3(0.96, 0.97, 1.0) : vec3(0.80, 0.85, 0.91)) * (uLight + vL);
          gl_FragColor = vec4(min(c, vec3(1.0)), a * vA * uAlpha);
        }`
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 120;
    this.mesh.visible = false;
    this.mesh.name = 'Precipitation';
    this.mesh.onBeforeRender = (_r, _s, cam) => this.follow(cam);
    this.setCount(this.max);
  }

  setCount(n: number): void {
    this.max = n;
    this.geo.instanceCount = n;
  }

  update(time: number, dt: number, rain: number, snow: number, light: Float32Array, scene: THREE.Scene): void {
    const amount = Math.max(rain, snow);
    this.mesh.visible = amount > 0.01;
    if (!this.mesh.visible) return;
    this.dt = dt;
    const u = this.u, asSnow = snow > rain;
    this.geo.instanceCount = Math.round(this.max * (0.25 + 0.75 * amount));
    u.uSnow.value = asSnow ? 1 : 0;
    u.uAlpha.value = Math.min(1, amount * 1.6);
    u.uTime.value = time;
    for (let c = 0; c < 3; c++) u.uLight.value[c] = asSnow ? light[c] : Math.max(0.03, light[c] * 0.95);
    // The headlights are found by looking: they belong to whichever truck is in the scene.
    if ((this.lampScan -= dt) <= 0) {
      this.lampScan = 1.5;
      this.lamps.length = 0;
      scene.traverseVisible((o) => { if ((o as THREE.SpotLight).isSpotLight) this.lamps.push(o as THREE.SpotLight); });
    }
    const lamp = this.lamps[0];
    if (lamp && lamp.intensity > 0) {
      lamp.getWorldPosition(u.uLampP.value);
      lamp.target.getWorldPosition(u.uLampD.value).sub(u.uLampP.value).normalize();
      u.uLampI.value = (1 - Math.min(1, light[1])) * 0.9;
    } else u.uLampI.value = 0;
  }

  private follow(cam: THREE.Camera): void {
    const u = this.u, dt = this.dt, c = this.tmp.setFromMatrixPosition(cam.matrixWorld);
    this.dt = 0;
    if (dt > 0) {
      const v = this.camV, k = Math.min(1, dt * 6);
      this.lastCam.subVectors(c, this.lastCam).divideScalar(dt);
      if (this.lastCam.lengthSq() > 3600) this.lastCam.set(0, 0, 0); // teleport or camera cut
      v.lerp(this.lastCam, k);
      this.lastCam.copy(c);
      this.fallR.addScaledVector(RAIN_V, dt);
      this.fallS.addScaledVector(SNOW_V, dt);
    }
    const snow = u.uSnow.value > 0.5, f = snow ? this.fallS : this.fallR, o = u.uOff.value;
    const wrap = (a: number, m: number): number => ((a % m) + m) % m;
    o.set(wrap(f.x - c.x, BOX.x), wrap(f.y - c.y, BOX.y), wrap(f.z - c.z, BOX.z));
    u.uVel.value.copy(snow ? SNOW_V : RAIN_V).addScaledVector(this.camV, -0.75);
  }
}
