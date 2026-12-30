import * as THREE from 'three';
import { ATMO, HAZE, HAZE_GLSL } from '../render/atmosphere';
import { WATER_LIGHT } from './waterShader';
import { smooth } from './trailCourse';
import type { Stream } from './riverValley';

/** Clear mountain water: the gravel shows through where it is shallow, ripples and foam run with the stream. */

const LIGHT = /* glsl */ `
uniform vec3 uLit; uniform vec3 uSunC; uniform vec3 uFogC; uniform vec2 uFogA; uniform vec3 uSkyZ; uniform vec4 uWake[10]; uniform vec2 uWakeT; uniform vec3 uSunW; uniform vec4 uWx2;
float h21(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float vn(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + 1.0), f.x), f.y); }
${HAZE_GLSL}
vec3 haze(vec3 c, vec3 p) { return airHaze(c, p - cameraPosition, 0.00022 + uFogA.x, mix(vec3(0.745, 0.815, 0.875) * uLit, uFogC, uFogA.y)); }`;

export function waterMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...WATER_LIGHT, ...HAZE, uSunW: ATMO.uSunW, uWx2: ATMO.uWx2 },
    transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec4 aFlow; varying vec4 vFlow; varying vec3 vP; varying float vD;
      void main() { vFlow = aFlow; vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; vec4 m = viewMatrix * w; vD = -m.z; gl_Position = projectionMatrix * m; }`,
    fragmentShader: /* glsl */ `
      ${LIGHT}
      varying vec4 vFlow; varying vec3 vP; varying float vD; // across (m), along (m), depth (m), speed 0..1
      void main() {
        float t = uWakeT.x, fast = max(vFlow.w, 0.0), still = max(-vFlow.w, 0.0), depth = vFlow.z, fade = 1.0 - smoothstep(60.0, 220.0, vD);
        vec2 q = vec2(vFlow.x, vFlow.y - t * (0.9 + fast * 2.6) * (1.0 - still));
        // Long ripples lying across the stream, broken up by a slow drift
        float drift = vn(vec2(vFlow.x * 0.42, vFlow.y * 0.30 - t * 0.35)) * 6.28 + vn(vec2(vFlow.x * 1.1 + 7.0, vFlow.y * 0.8 - t * 0.8)) * 2.5;
        vec2 s = vec2(0.0);
        s += vec2(0.35, 1.0) * cos(q.y * 1.7 + q.x * 0.9 + drift * 1.4) * 0.018;
        s += vec2(-0.8, 1.0) * cos(q.y * 3.1 - q.x * 2.9 + drift * 2.6) * 0.020;
        s += vec2(1.0, 0.6) * cos(q.y * 5.3 + q.x * 6.7 - drift * 3.1) * 0.022 * fade;
        s += vec2(-1.0, 0.5) * cos(q.y * 9.1 - q.x * 11.3 + drift * 4.3) * 0.017 * fade;
        s *= (0.75 + fast * 1.6) * (1.0 - still * 0.7);
        float churn = 0.0;
        if (uWakeT.x - uWakeT.y < 5.0 && vD < 45.0) for (int i = 0; i < 10; i++) {
          float age = uWakeT.x - uWake[i].z;
          if (uWake[i].w <= 0.0 || age > 5.0) continue;
          vec2 d = vP.xz - uWake[i].xy; float l = length(d), r = 0.7 + age * 1.5, k = l - r;
          s += d / max(l, 0.05) * sin(k * 7.0) * uWake[i].w * (1.0 - age / 5.0) * exp(-k * k * 5.0) * 0.34;
          churn += uWake[i].w * exp(-l * l * 1.1) * max(0.0, 1.0 - age * 0.45);
        }
        if (uWx2.x > 0.01 && vD < 26.0) {
          // Rings of falling drops
          vec2 g = vP.xz * 3.6, c = floor(g); float h = h21(c), a = fract(t * 1.3 + h * 9.0); vec2 d = g - c - 0.5; float l = length(d);
          s += d / max(l, 0.02) * sin((l - a * 0.45) * 40.0) * smoothstep(0.09, 0.0, abs(l - a * 0.45)) * (1.0 - a) * 0.25 * uWx2.x * (1.0 - vD / 26.0);
        }
        vec3 N = normalize(vec3(-s.x, 1.0, -s.y)), V = normalize(cameraPosition - vP), R = reflect(-V, N);
        float fr = 0.03 + 0.97 * pow(1.0 - max(0.0, dot(N, V)), 4.5);
        // Near the horizon the wooded slopes are mirrored, above them the sky
        vec3 sky = mix(vec3(0.17, 0.25, 0.15) * uLit, mix(uFogC, uSkyZ, smoothstep(0.2, 1.0, R.y) * 0.65), smoothstep(0.10, 0.34, R.y));
        vec3 body = mix(vec3(0.34, 0.42, 0.33), vec3(0.10, 0.25, 0.23), smoothstep(0.1, 0.95, depth));
        // Bog water: brown and murky, without any current
        body = mix(body, vec3(0.17, 0.13, 0.075), still);
        vec3 col = mix(body * uLit, sky, clamp(fr * 0.9, 0.0, 0.9));
        col += uSunC * vec3(1.0, 0.93, 0.80) * pow(max(0.0, dot(N, normalize(uSunW + V))), 260.0) * 1.6;
        // Foam in rapids, along the shore and behind the wheels
        float n = vn(vec2(q.x * 1.7, q.y * 0.8)) * 0.6 + vn(vec2(q.x * 4.3 + 3.0, q.y * 2.3)) * 0.4;
        float edge = smoothstep(0.16, 0.02, depth) * 0.16;
        float foam = smoothstep(0.80 - fast * 0.50 - edge, 0.98 - fast * 0.36 - edge, n) * (0.30 + 0.60 * fast + edge);
        if (churn > 0.02) foam += min(0.6, churn * 0.6) * smoothstep(0.35, 0.75, n + churn * 0.2);
        foam = clamp(foam, 0.0, 0.92);
        col = mix(col, vec3(0.90, 0.95, 0.95) * uLit, foam);
        foam *= 1.0 - still * 0.9;
        float a = mix(0.24 + still * 0.3, 0.90, smoothstep(0.0, 0.85 - still * 0.5, depth));
        a = clamp(a + fr * 0.75 + foam, 0.0, 0.97) * smoothstep(-0.015, 0.05, depth);
        gl_FragColor = vec4(haze(col, vP), a);
      }`
  });
}

/** Falling water, on a sheet whose uv runs across and down (m) */
function fallMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...WATER_LIGHT, ...HAZE, uSunW: ATMO.uSunW, uWx2: ATMO.uWx2 },
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: 'attribute vec3 aFall; varying vec3 vF; varying vec3 vP; void main() { vF = aFall; vec4 m = modelViewMatrix * vec4(position, 1.0); vP = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * m; }',
    fragmentShader: /* glsl */ `
      ${LIGHT}
      varying vec3 vF; varying vec3 vP; // across (m), down (m), share of the width -1..1
      void main() {
        float t = uWakeT.x, y = vF.y - t * 7.0 - vF.y * vF.y * 0.02;
        float n = vn(vec2(vF.x * 2.6, y * 0.55)) * 0.55 + vn(vec2(vF.x * 6.7 + 9.0, y * 1.1)) * 0.45, strand = vn(vec2(vF.x * 1.1, vF.y * 0.05 + 4.0));
        float a = smoothstep(0.18, 0.62, n * 0.75 + strand * 0.55) * (1.0 - smoothstep(0.55, 1.0, abs(vF.z) + (n - 0.5) * 0.5));
        vec3 col = mix(vec3(0.60, 0.72, 0.74), vec3(0.95, 0.98, 1.0), smoothstep(0.3, 0.8, n)) * uLit;
        gl_FragColor = vec4(haze(col, vP), a * 0.93);
      }`
  });
}

/** Water of all streams, cut into pieces that vanish where the ground is only a coarse backdrop */
export function layWater(show: (x: number, y: number, z: number, m: THREE.Mesh, end: number) => void, river: Stream, brooks: Stream[], bed: (x: number, z: number) => number, fallAt: { x: number; z: number }): { geos: THREE.BufferGeometry[]; mats: THREE.Material[] } {
  const mat = waterMaterial(), geos: THREE.BufferGeometry[] = [], COLS = [-1.3, -1, -0.86, -0.62, -0.3, 0, 0.3, 0.62, 0.86, 1, 1.3];
  [river, ...brooks].forEach((S, n) => {
    const P = S.pts, side = n ? 1.0 : 3.2, C = n ? [-1.3, -0.9, -0.4, 0, 0.4, 0.9, 1.3] : COLS, per = n ? 30 : 24;
    for (let a = 0; a + 1 < P.length; a += per) {
      const b = Math.min(P.length - 1, a + per), pos: number[] = [], flow: number[] = [], idx: number[] = [], mid = P[(a + b) >> 1], W = C.length;
      for (let i = a; i <= b; i++) {
        const p = P[i], q = P[Math.min(P.length - 1, i + 2)], o = P[Math.max(0, i - 2)], fall = (o.level - q.level) / (q.s - o.s || 1);
        const fast = Math.max(smooth(0.012, 0.055, fall), 1 - smooth(5, 22, Math.hypot(p.x - fallAt.x, p.z - fallAt.z)));
        for (const c of C) {
          const l = Math.abs(c) > 1 ? Math.sign(c) * (p.w + side) : c * p.w, x = p.x - p.tz * l, z = p.z + p.tx * l;
          pos.push(x - mid.x, p.level - mid.level, z - mid.z);
          flow.push(l, p.s, p.level - bed(x, z), fast);
        }
        if (i < b) for (let k = 0; k + 1 < W; k++) { const v = (i - a) * W + k; idx.push(v, v + 1, v + W, v + 1, v + W + 1, v + W); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 4));
      g.setIndex(idx);
      geos.push(g);
      const m = new THREE.Mesh(g, mat);
      m.name = 'RiverWater';
      m.renderOrder = 5;
      show(mid.x, mid.level, mid.z, m, n ? 420 : 1080);
    }
  });
  return { geos, mats: [mat] };
}

/** The waterfall itself: two sheets bowing out from the lip, and drifting spray at its foot */
export function layFall(group: THREE.Group, lip: { x: number; y: number; z: number }, dir: { x: number; z: number }, drop: number, width: number): { geos: THREE.BufferGeometry[]; mats: THREE.Material[]; textures: THREE.Texture[] } {
  const mat = fallMaterial(), geos: THREE.BufferGeometry[] = [];
  for (const [push, w, off] of [[3.4, width, 0], [2.4, width * 1.35, 0.4]]) {
    const pos: number[] = [], fall: number[] = [], idx: number[] = [], N = 12, M = 6;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= M; i++) {
      const u = (i / M) * 2 - 1, v = j / N, out = push * Math.sqrt(v) - (1 - v) * 1.4, l = u * w * (0.5 + 0.12 * v);
      pos.push(lip.x + dir.x * out - dir.z * l, lip.y + 0.12 - off - drop * v * v * 0.55 - drop * v * 0.47, lip.z + dir.z * out + dir.x * l);
      fall.push(l + off * 20, v * drop, u);
      if (i < M && j < N) { const a = j * (M + 1) + i; idx.push(a, a + 1, a + M + 1, a + 1, a + M + 2, a + M + 1); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aFall', new THREE.Float32BufferAttribute(fall, 3));
    g.setIndex(idx);
    geos.push(g);
    const m = new THREE.Mesh(g, mat);
    m.name = 'Waterfall';
    m.renderOrder = 6;
    group.add(m);
  }
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!, r = x.createRadialGradient(32, 32, 2, 32, 32, 31);
  r.addColorStop(0, 'rgba(255,255,255,0.75)');
  r.addColorStop(0.5, 'rgba(255,255,255,0.28)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = r;
  x.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c), mist = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.34, depthWrite: false });
  tex.colorSpace = THREE.SRGBColorSpace;
  for (let i = 0; i < 7; i++) {
    const s = new THREE.Sprite(mist), bx = lip.x + dir.x * (4 + (i % 3) * 1.7) - dir.z * (i - 3) * 1.5, bz = lip.z + dir.z * (4 + (i % 3) * 1.7) + dir.x * (i - 3) * 1.5, by = lip.y - drop;
    s.renderOrder = 7;
    s.onBeforeRender = () => {
      const t = (WATER_LIGHT.uWakeT.value[0] * 0.16 + i * 0.37) % 1, l = WATER_LIGHT.uLit.value;
      s.position.set(bx + dir.x * t * 5, by + 0.6 + t * 4.5, bz + dir.z * t * 5);
      s.scale.setScalar(5 + t * 7);
      mist.color.setRGB(l[0], l[1], l[2], THREE.SRGBColorSpace);
    };
    s.position.set(bx, by + 2, bz);
    s.scale.setScalar(8);
    group.add(s);
  }
  return { geos, mats: [mat, mist], textures: [tex] };
}
