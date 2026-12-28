import * as THREE from 'three';

/** Display-referred horizon colour. Fog uses the same value, so distant terrain melts into the sky. */
export const HORIZON_SRGB = new THREE.Vector3(0.745, 0.815, 0.875);

const FRAG = `
uniform vec3 uSun; uniform vec3 uMoon; uniform vec3 uHorizon; uniform vec3 uZenith; uniform vec3 uWarm; uniform vec3 uGlow;
uniform vec3 uCloudLit; uniform vec3 uCloudDark; uniform vec4 uSkyP; uniform vec3 uCloudP;
uniform float uTime; uniform float uLinear; uniform sampler2D uNoise;
varying vec3 vDir;
// uSkyP: warm haze around the sun, sun disc, stars, moon.  uCloudP: cover threshold, opacity, haze that hides the sky
float n2(vec2 p) { return texture2D(uNoise, p / 256.0).r; }
float fbm(vec2 p, int n) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < n; i++) { s += a * n2(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 17.3; a *= 0.5; }
  return s;
}
float starField(vec3 d) {
  vec3 q = d * 105.0, c = floor(q);
  vec3 h = fract(sin(vec3(dot(c, vec3(127.1, 311.7, 74.7)), dot(c, vec3(269.5, 183.3, 246.1)), dot(c, vec3(113.5, 271.9, 124.6)))) * 43758.5453);
  float r = length(fract(q) - 0.25 - h * 0.5);
  return h.x > 0.955 ? smoothstep(0.16 * (0.5 + h.y), 0.0, r) * (0.25 + h.z * h.z) * (0.85 + 0.15 * sin(uTime * 3.0 + h.y * 40.0)) : 0.0;
}
void main() {
  vec3 d = normalize(vDir);
  float y = max(d.y, 0.0);
  float sd = max(dot(d, uSun), 0.0);
  vec3 col = mix(uHorizon, uZenith, 1.0 - exp(-y * 4.2));
  col = mix(col, uWarm, pow(sd, 7.0) * uSkyP.x * (1.0 - y * 0.5));
  col += uGlow * pow(sd, 180.0) * 0.35;
  float cloudA = 0.0;

  if (uSkyP.w > 0.001) {
    float md = dot(d, uMoon);
    col += vec3(0.10, 0.13, 0.19) * uSkyP.w * (pow(max(md, 0.0), 260.0) + 0.25 * pow(max(md, 0.0), 18.0));
  }
  if (d.y > 0.02) {
    vec2 p = d.xz / (d.y + 0.14) * 3.1 + uTime * vec2(0.010, 0.004);
    float f = fbm(p, 5);
    float cover = smoothstep(uCloudP.x, uCloudP.x + 0.22, f);
    float lit = fbm(p + uSun.xz * 0.35, 3) + 0.047;
    float shade = clamp(0.62 + (f - lit) * 3.2, 0.0, 1.0);
    vec3 cloud = mix(uCloudDark, uCloudLit, shade);
    cloud += uWarm * pow(sd, 10.0) * uSkyP.x * 0.6;
    cloudA = cover * smoothstep(0.02, 0.20, d.y) * uCloudP.y;
    if (uSkyP.z > 0.001 && cloudA < 0.95) col += vec3(0.85, 0.92, 1.0) * starField(d) * uSkyP.z * smoothstep(0.02, 0.25, d.y);
    if (uSkyP.w > 0.001) {
      float md = dot(d, uMoon);
      vec3 e = normalize(cross(uMoon, vec3(0.0, 1.0, 0.0)));
      float sea = 0.80 + 0.20 * smoothstep(0.35, 0.6, n2(vec2(dot(d, e), d.y - uMoon.y) * 420.0 + 30.0));
      float lim = smoothstep(0.99962, 0.99970, md);
      col = mix(col, vec3(0.90, 0.92, 0.95) * sea, lim * uSkyP.w);
    }
    col = mix(col, cloud, cloudA);
  }
  col += vec3(1.0, 0.97, 0.90) * smoothstep(0.99955, 0.99985, sd) * uSkyP.y * (1.0 - cloudA * 0.8);
  col = mix(col, uHorizon, uCloudP.z * (1.0 - 0.25 * smoothstep(0.1, 0.9, d.y)));
  if (d.y < 0.0) col = mix(uHorizon, vec3(0.42, 0.38, 0.32), smoothstep(0.0, 0.12, -d.y) * uLinear);

  if (uLinear > 0.5) {
    col = pow(clamp(col, 0.0, 1.0), vec3(2.2)) * 1.25;
    col += vec3(1.0, 0.88, 0.70) * smoothstep(0.985, 0.999, sd) * 18.0;
  }
  // A little noise: the smooth evening sky would show steps otherwise
  gl_FragColor = vec4(col + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0, 1.0);
}`;

function noiseTexture(): THREE.DataTexture {
  const data = new Uint8Array(256 * 256);
  let s = 1234567;
  for (let i = 0; i < data.length; i++) {
    s = Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9;
    data[i] = (s >>> 16) & 255;
  }
  const t = new THREE.DataTexture(data, 256, 256, THREE.RedFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export interface SkyUniforms {
  uSun: { value: THREE.Vector3 };
  uMoon: { value: THREE.Vector3 };
  uHorizon: { value: THREE.Vector3 };
  uZenith: { value: THREE.Vector3 };
  uWarm: { value: THREE.Vector3 };
  uGlow: { value: THREE.Vector3 };
  uCloudLit: { value: THREE.Vector3 };
  uCloudDark: { value: THREE.Vector3 };
  uSkyP: { value: THREE.Vector4 };
  uCloudP: { value: THREE.Vector3 };
  uTime: { value: number };
}

export interface SkyRig {
  mesh: THREE.Mesh;
  uniforms: SkyUniforms;
  environment: THREE.Texture;
  update(timeSec: number): void;
}

export function createSkyRig(renderer: THREE.WebGLRenderer, sunDir: THREE.Vector3): SkyRig {
  const uniforms = {
    uSun: { value: sunDir.clone() },
    uMoon: { value: new THREE.Vector3(0, -1, 0) },
    uHorizon: { value: HORIZON_SRGB.clone() },
    uZenith: { value: new THREE.Vector3(0.165, 0.375, 0.690) },
    uWarm: { value: new THREE.Vector3(1.0, 0.90, 0.74) },
    uGlow: { value: new THREE.Vector3(1.0, 0.93, 0.80) },
    uCloudLit: { value: new THREE.Vector3(1.0, 0.985, 0.96) },
    uCloudDark: { value: new THREE.Vector3(0.62, 0.69, 0.78) },
    uSkyP: { value: new THREE.Vector4(0.30, 1.2, 0, 0) },
    uCloudP: { value: new THREE.Vector3(0.50, 0.88, 0) },
    uTime: { value: 0 },
    uNoise: { value: noiseTexture() }
  };
  const make = (linear: boolean) =>
    new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uLinear: { value: linear ? 1 : 0 } },
      vertexShader: linear
        ? 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
        : // Pinned to the far plane and to the camera: no scaling or re-centring needed.
          'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      toneMapped: false,
      fog: false
    });

  const geo = new THREE.BoxGeometry(2, 2, 2);
  const mesh = new THREE.Mesh(geo, make(false));
  mesh.frustumCulled = false;
  // Drawn after the opaque scene so hidden sky pixels are rejected by the depth test.
  mesh.renderOrder = 100;

  const envScene = new THREE.Scene();
  const envMat = make(true);
  const envMesh = new THREE.Mesh(new THREE.BoxGeometry(40, 40, 40), envMat);
  envScene.add(envMesh);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromScene(envScene, 0.02).texture;
  pmrem.dispose();
  envMat.dispose();
  envMesh.geometry.dispose();

  return {
    mesh,
    uniforms,
    environment,
    update(t) {
      uniforms.uTime.value = t;
    }
  };
}
