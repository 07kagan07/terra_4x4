import * as THREE from 'three';
import { ATMO } from './atmosphere';

/** So many trucks can light the road at once; the nearest ones win */
const MOST = 4;
/** Nobody sees a beam that starts further away than this (m) */
const SEEN = 320;

/** Shared by all materials (typed arrays reach them by reference): lamp + reach, direction. Count and brightness are an array too: a plain number would be copied into each material. */
const uPalP = { value: new Float32Array(MOST * 4) }, uPalD = { value: new Float32Array(MOST * 3) }, uPalC = { value: new Float32Array(2) };

const PARS = /* glsl */ `
uniform vec4 uPalP[${MOST}]; uniform vec3 uPalD[${MOST}]; uniform float uPalC[2];
`;
/**
 * Same cone, colour and falloff as the two spot lights of one's own truck, taken as one. No branches and no full
 * reflection model inside the loop: the shader compiler of Windows unrolls it, and took minutes over that.
 */
const BEAMS = /* glsl */ `
#if defined( STANDARD ) && defined( RE_Direct )
	if ( uPalC[ 0 ] > 0.5 ) {
		vec3 palAt = ( vec4( geometryPosition, 0.0 ) * viewMatrix ).xyz + cameraPosition;
		vec3 palN = ( vec4( geometryNormal, 0.0 ) * viewMatrix ).xyz;
		float palSum = 0.0;
		for ( int i = 0; i < ${MOST}; i ++ ) {
			vec3 to = uPalP[ i ].xyz - palAt;
			float d = max( length( to ), 0.5 ), f = min( d / max( uPalP[ i ].w, 1.0 ), 1.0 ), cut = 1.0 - f * f * f * f;
			to /= d;
			#ifdef WX_LEAF
			float face = 0.35 + 0.65 * abs( dot( palN, to ) );
			#else
			float face = max( dot( palN, to ), 0.0 );
			#endif
			palSum += face * smoothstep( 0.79, 0.966, - dot( to, uPalD[ i ] ) ) * cut * cut * exp2( - 1.15 * log2( d ) );
		}
		reflectedLight.directDiffuse += vec3( 1.0, 0.905, 0.672 ) * ( uPalC[ 1 ] * RECIPROCAL_PI * palSum ) * ( material.diffuseColor + 0.3 * material.specularColor );
	}
#endif
`;

/** Call before any material compiles. Real lights would cost every pixel something all the time, and recompile all materials when a friend comes or goes. */
export function installFriendLamps(): void {
  const chunks = THREE.ShaderChunk as Record<string, string>, at = '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )';
  if (chunks.lights_physical_pars_fragment.includes('uPalP')) return;
  for (const lib of [THREE.ShaderLib.standard, THREE.ShaderLib.physical]) Object.assign(lib.uniforms, { uPalP, uPalD, uPalC });
  chunks.lights_physical_pars_fragment = PARS + chunks.lights_physical_pars_fragment;
  if (!chunks.lights_fragment_begin.includes(at)) console.warn('friend lamp patch no longer applies');
  chunks.lights_fragment_begin = chunks.lights_fragment_begin.replace(at, BEAMS + at);
}

function haloTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!, r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [t, a] of [[0, 1], [0.08, 0.75], [0.2, 0.3], [0.45, 0.09], [0.75, 0.02], [1, 0]]) r.addColorStop(t, `rgba(255,244,220,${a})`);
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export interface LitTruck { position: THREE.Vector3; quaternion: THREE.Quaternion; /** lamps in the truck: half distance, height, front */ x: number; y: number; z: number; reach: number }

/** Headlights of the other players: beams on whatever they fall on, and the glare for whoever looks into them. */
export class FriendLamps {
  private readonly halos: Array<{ mat: THREE.SpriteMaterial; pair: THREE.Sprite[] }> = [];
  private readonly lit: Array<{ t: LitTruck; d: number }> = [];
  private readonly p = new THREE.Vector3();
  private readonly f = new THREE.Vector3();
  private readonly e = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    const map = haloTexture();
    for (let i = 0; i < MOST; i++) {
      const mat = new THREE.SpriteMaterial({ map, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true });
      mat.color.setScalar(2.4);
      const pair = [0, 1].map(() => { const s = new THREE.Sprite(mat); s.visible = false; scene.add(s); return s; });
      this.halos.push({ mat, pair });
    }
  }

  begin(): void { this.lit.length = 0; }

  add(t: LitTruck, camera: THREE.Camera): void {
    const d = t.position.distanceTo(camera.position);
    if (d < SEEN) this.lit.push({ t, d });
  }

  end(camera: THREE.Camera): void {
    this.lit.sort((a, b) => a.d - b.d);
    const n = (uPalC.value[0] = Math.min(MOST, this.lit.length)), night = ATMO.uWx2.value[2];
    // In the sun a beam hardly shows on the ground
    uPalC.value[1] = 90 + 190 * night;
    for (let i = 0; i < MOST; i++) {
      const h = this.halos[i];
      if (i >= n) { h.pair[0].visible = h.pair[1].visible = false; uPalP.value[i * 4 + 3] = 0; continue; }
      const t = this.lit[i].t;
      this.p.set(0, t.y, t.z + 0.05).applyQuaternion(t.quaternion).add(t.position);
      uPalP.value.set([this.p.x, this.p.y, this.p.z, t.reach], i * 4);
      // Aimed a little down, as one's own lamps are
      this.f.set(0, -(t.y + 1.45) / 24, 1);
      this.f.y = Math.max(-0.08, Math.min(-0.04, this.f.y));
      this.f.normalize().applyQuaternion(t.quaternion);
      uPalD.value.set([this.f.x, this.f.y, this.f.z], i * 3);
      for (let k = 0; k < 2; k++) {
        const s = h.pair[k];
        s.position.set(k ? t.x : -t.x, t.y, t.z + 0.05).applyQuaternion(t.quaternion).add(t.position);
        const away = this.e.copy(camera.position).sub(s.position), d = away.length() || 1, facing = away.divideScalar(d).dot(this.f);
        s.visible = facing > 0.05;
        if (!s.visible) continue;
        if (k === 0 || !h.pair[0].visible) h.mat.opacity = (0.85 + 0.15 * night) * facing ** 1.5;
        s.position.addScaledVector(away, Math.min(0.35, d * 0.2));
        s.scale.setScalar((1.3 + 0.7 * night) * (1 + d * 0.015));
      }
    }
  }
}
