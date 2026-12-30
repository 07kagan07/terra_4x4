import * as THREE from 'three';
import { TREAD_PRINT_GLSL } from '../vehicles/treads';
import { weatherSurface } from './atmosphere';
import { roadStones } from './groundLayers';
import { FAR_CUT } from './groundMaterial';

/**
 * Tarmac for every road of the open world. The texture only carries the stones; lanes, lines, worn wheel tracks,
 * patches, cracks and crumbling edges are drawn from the position on the road, so they fit any width and lane count.
 *
 * Vertex attribute aLane: metres from the centre line (right positive), half width, lanes (negative = one-way, 0 = no
 * lines), 1 where lines may be drawn, plus 2 where kerbs hold the edge. aAlong: metres along the road.
 */
export const ASPHALT_TILE = 2.5;

export interface RoadMaterialOptions {
  /** depth offset; more negative wins where ribbons overlap */
  units: number;
  /** worn village road instead of a maintained main road */
  old?: boolean;
  tread: { value: THREE.Texture };
  treadAt: { value: THREE.Texture };
  print: { value: THREE.Texture };
  treadRect: { value: THREE.Vector3 };
  /** All tracks far around, see TrackMap */
  trackMap: THREE.Texture;
  farCut: THREE.Vector3;
}

export function createRoadMaterial(o: RoadMaterialOptions): THREE.MeshStandardMaterial {
  const m = weatherSurface(new THREE.MeshStandardMaterial({
    // One texture for both: RG = normal, B = root of the brightness of the stones
    map: roadStones(), normalMap: roadStones(), normalScale: new THREE.Vector2(0.75, 0.75), roughness: 0.9, metalness: 0,
    // No slope factor: at grazing angles it dragged the buried skirts through the ground.
    polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: o.units
  }), 'road');
  m.customProgramCacheKey = () => (o.old ? 'road-old' : 'road-main');
  m.onBeforeCompile = (s) => {
    s.uniforms.uTread = o.tread;
    s.uniforms.uTreadAt = o.treadAt;
    s.uniforms.uPrint = o.print;
    s.uniforms.uNRect = o.treadRect;
    s.uniforms.uTrk = { value: o.trackMap };
    s.uniforms.uFarCut = { value: o.farCut };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aLane; attribute float aAlong; varying vec4 vLane; varying float vAlong; varying vec2 vRoadXZ;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvRoadXZ = (modelMatrix * vec4(transformed, 1.0)).xz; vLane = aLane; vAlong = aAlong;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vLane; varying float vAlong; varying vec2 vRoadXZ;
        uniform sampler2D uTread; uniform sampler2D uTrk; uniform vec3 uNRect; uniform vec3 uFarCut;
        ${TREAD_PRINT_GLSL}
        float rdRough; float rdFlat; vec3 rdStone;
        float band(float x, float w, float aa) { return 1.0 - smoothstep(w - aa, w + aa, abs(x)); }`)
      .replace('#include <map_fragment>', `
        // Beyond the streamed chunks only the lower backdrop is left; roads would hang in the air there.
        if (distance(vRoadXZ, uFarCut.xy) > ${FAR_CUT.toFixed(1)}) discard;
        float rdD = length(vViewPosition), rdNear = 1.0 - smoothstep(25.0, 90.0, rdD);
        float lat = vLane.x, hw = vLane.y, al = abs(lat), lanes = abs(vLane.z), aaL = max(fwidth(lat) * 0.8, 0.004), aaV = max(fwidth(vAlong) * 0.8, 0.01);
        rdStone = texture2D(map, vMapUv).rgb;
        vec3 stone = vec3(rdStone.b * rdStone.b * 0.6);
        // The same stones once more, larger and turned, so that the tile does not repeat visibly.
        float big = texture2D(map, vMapUv.yx * 0.37 + 0.31).b;
        stone = mix(stone, vec3(big * big * 0.6), 0.3);
        float broad = wxNoise(vRoadXZ * 0.045), mid = wxNoise(vRoadXZ * 0.31), fine = wxNoise(vRoadXZ * 2.3);
        vec3 c = stone * (${o.old ? '1.02' : '0.80'} + 0.22 * (broad - 0.5) + 0.12 * (mid - 0.5) + 0.10 * (fine - 0.5) * rdNear);
        c = mix(c, c * vec3(1.07, 1.0, 0.90), broad * 0.5);
        float kerbed = step(1.5, vLane.w), mark = vLane.w - 2.0 * kerbed;
        rdRough = 0.93; rdFlat = 0.0;
        float n = lanes > 0.5 ? lanes : 2.0, lw = 2.0 * hw / n, lane = floor((lat + hw) / lw), inLane = (fract((lat + hw) / lw) - 0.5) * lw;
        // Tyres polish two tracks per lane; oil drips between them.
        float track = exp(-pow((abs(inLane) - 0.80) / 0.30, 2.0)) * step(al, hw), oil = exp(-pow(inLane / 0.28, 2.0)) * step(al, hw);
        c *= 1.0 - track * ${o.old ? '0.10' : '0.15'} * (0.6 + 0.4 * mid) - oil * 0.13 * mid;
        rdRough -= track * 0.13;
        // Repairs: rectangles of fresher tarmac with a sealed joint, sometimes across the whole lane.
        float cellL = ${o.old ? '11.0' : '23.0'}, pc = floor(vAlong / cellL), ph = wxHash(vec2(pc, lane + 3.0));
        if (ph < ${o.old ? '0.30' : '0.14'}) {
          float pl = 1.2 + 3.5 * fract(ph * 71.0), pw = mix(0.45, 0.5, fract(ph * 13.0)) * lw * (fract(ph * 31.0) > 0.5 ? 1.0 : 0.55);
          vec2 q = vec2(inLane - (0.5 * lw - pw) * sign(fract(ph * 7.0) - 0.5), (fract(vAlong / cellL) - 0.5) * cellL);
          float dEdge = min(pw - abs(q.x), pl - abs(q.y));
          float patchK = smoothstep(-0.01, 0.02, dEdge);
          c = mix(c, stone * (0.52 + 0.3 * fract(ph * 97.0)), patchK * 0.85);
          c *= 1.0 - 0.45 * band(dEdge, 0.035, 0.012) * rdNear;
        }
        // Cracks: thin ridges of slow noise, some of them sealed with black bitumen.
        if (rdNear > 0.01) {
          float zone = smoothstep(${o.old ? '0.42, 0.62' : '0.64, 0.80'}, wxNoise(vRoadXZ * 0.11 + 31.0));
          if (zone > 0.01) {
            vec2 w = vRoadXZ + 0.35 * vec2(wxNoise(vRoadXZ * 1.7), wxNoise(vRoadXZ * 1.7 + 9.0));
            float ridge = min(abs(wxNoise(w * 0.62) - 0.5), abs(wxNoise(w * 1.45 + 17.0) - 0.5) * 1.6);
            float crack = (1.0 - smoothstep(0.003, 0.013, ridge)) * zone * rdNear;
            c *= 1.0 - crack * ${o.old ? '0.55' : '0.40'};
          }
          // Expansion joint across the road now and then
          c *= 1.0 - 0.35 * band((fract(vAlong / 37.0) - 0.5) * 37.0 + (mid - 0.5) * 0.12, 0.018, 0.01) * rdNear;
        }
        float worn = smoothstep(0.18, 0.55, fine * 0.55 + mid * 0.45) * 0.45 + 0.55;
        // Thermoplastic paint
        if (lanes > 0.5 && mark > 0.02) {
          float paint = band(al - (hw - 0.22), 0.065, aaL);
          float dash = 1.0 - smoothstep(1.5 - aaV, 1.5 + aaV, abs((fract(vAlong / 7.5) - 0.5) * 7.5));
          if (vLane.z > 0.0) {
            // Two-way: broken line on the open road, solid pair where it is wider
            if (hw > 4.6) paint = max(paint, max(band(lat - 0.13, 0.055, aaL), band(lat + 0.13, 0.055, aaL)));
            else paint = max(paint, band(lat, 0.06, aaL) * dash);
            if (lanes > 2.5) { float k = (lat + hw) / lw; paint = max(paint, band((k - floor(k + 0.5)) * lw, 0.055, aaL) * dash * step(0.5, floor(k + 0.5)) * step(floor(k + 0.5), lanes - 0.5) * step(0.4, al)); }
          } else if (lanes > 1.5) {
            float k = (lat + hw) / lw, e = floor(k + 0.5);
            paint = max(paint, band((k - e) * lw, 0.055, aaL) * dash * step(0.5, e) * step(e, lanes - 0.5));
          }
          paint *= smoothstep(0.35, 0.65, mark) * worn * (1.0 - track * 0.35);
          // Seen flat, a line narrower than a pixel only tints it.
          c = mix(c, vec3(0.80, 0.80, 0.77) * (0.86 + 0.2 * stone.r), min(1.0, paint * min(1.0, 0.065 / aaL + 0.35)));
          rdRough = mix(rdRough, 0.62, paint);
        }
        // The edge crumbles into gravel; nothing of this is left where a kerb holds it.
        float rag = (wxNoise(vRoadXZ * 1.9) - 0.35) * 0.30 + (wxNoise(vRoadXZ * 6.0) - 0.5) * 0.10, verge = smoothstep(-0.05, 0.07, al - hw + rag * ${o.old ? '1.6' : '1.0'}) * (1.0 - kerbed);
        float dust = smoothstep(hw - 0.9, hw + 0.1, al) * (0.25 + 0.5 * mid) * (1.0 - kerbed * (1.0 - 0.3 * mark));
        c = mix(c, vec3(0.235, 0.190, 0.138), dust * 0.55 * (1.0 - verge));
        vec3 grit = mix(vec3(0.19, 0.150, 0.105), vec3(0.33, 0.285, 0.225), wxNoise(vRoadXZ * 9.0) * 0.6 + mid * 0.4) * (0.75 + stone.r * 2.2);
        c = mix(c, grit, verge);
        diffuseColor.rgb = c;
        vec2 tr = texture2D(uTread, vRoadXZ / 48.0).rg, rd = abs(vRoadXZ - uNRect.xy), rdPx = fwidth(vRoadXZ);
        if (max(rd.x, rd.y) < uNRect.z) {
          if (max(tr.r, tr.g) > 0.02 && rdD < 45.0) { float pr = treadPrint(vRoadXZ, max(rdPx.x, rdPx.y)).x; tr *= vec2(mix(0.4, 1.0, pr), mix(0.2, 1.0, pr)); }
          diffuseColor.rgb *= 1.0 - tr.r * 0.72;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.056, 0.032), tr.g * 0.9);
        }
        float seen = (1.0 - smoothstep(135.0, 165.0, max(rd.x, rd.y))) * smoothstep(uNRect.z - 2.0, uNRect.z, max(rd.x, rd.y));
        if (seen > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.085, 0.056, 0.032), texture2D(uTrk, vRoadXZ / 384.0).r * seen * 0.6);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rdRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(tbn * vec3((rdStone.xy * 2.0 - 1.0) * normalScale, 1.0));');
  };
  return m;
}

/** Frees the video memory; the next map with roads uploads the picture again. */
export function disposeRoadTextures(): void {
  roadStones().dispose();
}
