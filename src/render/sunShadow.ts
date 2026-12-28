import * as THREE from 'three';

/**
 * Shadows of the sun and the moon in two maps. The near one follows the truck and is drawn every frame, as before. The
 * far one covers the land around it, trees and hills included, and is only redrawn after driving on for a while.
 *
 * Both are read through the comparison sampler of the GPU: five filtered samples replace the 17 unfiltered ones of
 * three.js, look smoother, and save more than the far map costs.
 */
const FAR_HALF = 170, FAR_SIZE = 2048;
/** How far towards the light something may stand and still throw a shadow */
const REACH = 420;
/** The coarse mesh of the hills stands above the ground in places; lowered like this it never shades itself. */
const SINK = 1.3;
/** Redraw after so many metres, or so many degrees of the sun */
const STEP = 24, TURN = Math.cos(0.3 * THREE.MathUtils.DEG2RAD);

/** The depth texture must reach the uniforms by reference, so three.js must not take it for something it has to clone. */
function depthTarget(size: number): THREE.WebGLRenderTarget {
  const depth = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
  depth.compareFunction = THREE.LessEqualCompare;
  depth.minFilter = depth.magFilter = THREE.LinearFilter;
  (depth as { isTexture: boolean }).isTexture = false;
  return new THREE.WebGLRenderTarget(size, size, { depthTexture: depth, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, format: THREE.RedFormat, generateMipmaps: false });
}

let nearMap: THREE.WebGLRenderTarget | null = null, farMap: THREE.WebGLRenderTarget | null = null;
/** Near texture coordinates to far ones; x of uSunP is the texel of the near map, y switches the far map on */
const uSunFarM = { value: new Float32Array(16) }, uSunP = { value: new Float32Array([1 / 1280, 0]) };

const PARS = /* glsl */ `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
uniform highp sampler2DShadow uSunNear; uniform highp sampler2DShadow uSunFar; uniform mat4 uSunFarM; uniform vec2 uSunP;
float sunFar( vec3 c ) {
  vec3 f = ( uSunFarM * vec4( c, 1.0 ) ).xyz;
  vec2 e = abs( f.xy - 0.5 ); float m = max( e.x, e.y );
  if ( m > 0.495 || f.z > 1.0 ) return 1.0;
  const float t = ${(1 / FAR_SIZE).toFixed(9)};
  float s = textureLod( uSunFar, f + vec3( 0.35, 0.85, 0.0 ) * t, 0.0 ) + textureLod( uSunFar, f + vec3( -0.85, 0.35, 0.0 ) * t, 0.0 )
    + textureLod( uSunFar, f + vec3( -0.35, -0.85, 0.0 ) * t, 0.0 ) + textureLod( uSunFar, f + vec3( 0.85, -0.35, 0.0 ) * t, 0.0 );
  return mix( s * 0.25, 1.0, smoothstep( 0.40, 0.495, m ) );
}
float sunShadow( vec3 c, float bias ) {
  vec2 e = abs( c.xy - 0.5 ); float m = max( e.x, e.y ), t = uSunP.x, s = 1.0;
  if ( m < 0.498 ) {
    vec3 q = vec3( c.xy, c.z + bias );
    s = ( textureLod( uSunNear, q, 0.0 ) + textureLod( uSunNear, q + vec3( 0.45, 1.05, 0.0 ) * t, 0.0 ) + textureLod( uSunNear, q + vec3( -1.05, 0.45, 0.0 ) * t, 0.0 )
      + textureLod( uSunNear, q + vec3( -0.45, -1.05, 0.0 ) * t, 0.0 ) + textureLod( uSunNear, q + vec3( 1.05, -0.45, 0.0 ) * t, 0.0 ) ) * 0.2;
  }
  float k = smoothstep( 0.43, 0.498, m );
  return k > 0.0 && uSunP.y > 0.5 ? mix( s, sunFar( c ), k ) : s;
}
#endif
`;

/** Call before any material compiles. */
export function installSunShadow(): void {
  const chunks = THREE.ShaderChunk as Record<string, string>;
  if (nearMap) return;
  nearMap = depthTarget(1280);
  farMap = depthTarget(FAR_SIZE);
  const uniforms = { uSunNear: { value: nearMap.depthTexture }, uSunFar: { value: farMap.depthTexture }, uSunFarM, uSunP };
  for (const lib of [THREE.ShaderLib.standard, THREE.ShaderLib.physical]) Object.assign(lib.uniforms, uniforms);
  chunks.lights_physical_pars_fragment = PARS + chunks.lights_physical_pars_fragment;
  const from = 'getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] )';
  const patch = (a: string, b: string): void => {
    if (!chunks.lights_fragment_begin.includes(a)) console.warn('shadow patch no longer applies');
    chunks.lights_fragment_begin = chunks.lights_fragment_begin.replace(a, b);
  };
  patch(from, 'sunShadow( vDirectionalShadowCoord[ i ].xyz, directionalLightShadow.shadowBias )');
  // No shadow lookup and no shading where the light is out or behind the surface (leaves are lit from both sides).
  patch('getDirectionalLightInfo( directionalLight, directLight );', `getDirectionalLightInfo( directionalLight, directLight );
		#ifdef WX_LEAF
		directLight.visible = directLight.color.g > 0.0;
		#else
		directLight.visible = directLight.color.g > 0.0 && dot( geometryNormal, directLight.direction ) > 0.0;
		#endif`);
}

/** Hills are drawn with the ground lowered a little */
function sink(this: THREE.Object3D, _r: unknown, o: THREE.Object3D, _c: unknown, shadowCam: THREE.Camera): void {
  const v = shadowCam.matrixWorldInverse.elements, m = o.modelViewMatrix.elements;
  for (let i = 0; i < 3; i++) m[12 + i] -= SINK * v[4 + i];
}

export class SunShadow {
  private size = 1280;
  private half = 22;
  private readonly far = new THREE.DirectionalLight();
  private readonly at = new THREE.Vector3(1e9, 0, 0);
  private readonly dir = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly spot = new THREE.Vector3();
  private readonly m = new THREE.Matrix4();
  private stamp = -1;
  private wait = 0;
  private due = false;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene, private readonly sun: THREE.DirectionalLight, private readonly bench: THREE.Object3D) {
    const { far } = this, cam = far.shadow.camera;
    far.castShadow = true;
    far.shadow.mapSize.set(FAR_SIZE, FAR_SIZE);
    far.shadow.map = farMap;
    cam.left = cam.bottom = -FAR_HALF;
    cam.right = cam.top = FAR_HALF;
    cam.near = 1;
    cam.far = REACH + 260;
    cam.updateProjectionMatrix();
    renderer.initRenderTarget(farMap!);
    const pass = renderer.shadowMap, draw = pass.render.bind(pass);
    // Three.js hands over the list of lights here, in the middle of a frame, when all matrices are up to date.
    pass.render = (lights, s, c) => {
      if (this.due && s === this.scene) this.drawFar((l) => draw(l, s, c));
      draw(lights, s, c);
    };
  }

  set(size: number, half: number): void {
    const { sun } = this, cam = sun.shadow.camera;
    this.size = size;
    this.half = half;
    cam.left = cam.bottom = -half;
    cam.right = cam.top = half;
    cam.near = 1;
    cam.far = REACH + 60;
    cam.updateProjectionMatrix();
    sun.shadow.bias = -0.045 / (cam.far - cam.near);
    sun.shadow.mapSize.set(size, size);
    nearMap!.setSize(size, size);
    sun.shadow.map = nearMap;
    uSunP.value[0] = 1 / size;
  }

  /** Moves both maps. Snapped to whole texels, so that edges stand still while driving. */
  follow(pos: THREE.Vector3, sunDir: THREE.Vector3): void {
    const { sun, far, dir, right, up } = this;
    if (!dir.equals(sunDir)) {
      dir.copy(sunDir);
      right.crossVectors(THREE.Object3D.DEFAULT_UP, dir).normalize();
      up.crossVectors(dir, right).normalize();
    }
    this.aim(sun, pos, (this.half * 2) / this.size, REACH);
    if (!sun.castShadow) { uSunP.value[1] = 0; return; }
    this.wait--;
    if (this.wait <= 0) {
      const stamp = this.count();
      if (Math.hypot(pos.x - this.at.x, pos.y - this.at.y, pos.z - this.at.z) > STEP || stamp !== this.stamp || far.userData.dir?.dot(dir) < TURN) {
        this.stamp = stamp;
        this.at.copy(pos);
        far.userData.dir = dir.clone();
        this.aim(far, pos, (FAR_HALF * 2) / FAR_SIZE, REACH);
        far.shadow.updateMatrices(far);
        this.due = true;
        this.wait = 45;
      }
    }
    sun.shadow.updateMatrices(sun);
    this.m.copy(sun.shadow.matrix).invert().premultiply(far.shadow.matrix);
    // Slack against self-shadowing of trees and houses, whose own texels are coarse here
    this.m.elements[14] -= 0.35 / far.shadow.camera.far;
    this.m.toArray(uSunFarM.value);
    uSunP.value[1] = 1;
  }

  private aim(light: THREE.DirectionalLight, pos: THREE.Vector3, texel: number, dist: number): void {
    const { right, up, dir, spot } = this;
    spot.set(0, 0, 0).addScaledVector(right, Math.round(pos.dot(right) / texel) * texel).addScaledVector(up, Math.round(pos.dot(up) / texel) * texel).addScaledVector(dir, Math.round(pos.dot(dir)));
    light.position.copy(spot).addScaledVector(dir, dist);
    light.target.position.copy(spot);
    light.updateMatrixWorld();
    light.target.updateMatrixWorld();
  }

  private world(): THREE.Object3D {
    return this.bench.visible ? this.bench : this.scene.children.find((o) => o.visible && o.name === 'KonyaaltiFeslikanWorld') ?? this.bench;
  }

  /** Changes when land has been streamed in or taken away */
  private count(): number {
    const w = this.world();
    let n = w.id * 1e5 + w.children.length;
    for (const o of w.children) if ((o as THREE.InstancedMesh).isInstancedMesh && o.name !== 'PoolPinesFar' && !o.name.startsWith('PoolPine')) n += (o as THREE.InstancedMesh).count;
    return n;
  }

  private drawFar(draw: (lights: THREE.Light[]) => void): void {
    this.due = false;
    const world = this.world(), hidden: THREE.Object3D[] = [], extra: THREE.Mesh[] = [];
    // What moves throws its shadow in the near map only.
    for (const o of this.scene.children) if (o !== world && o.visible) { o.visible = false; hidden.push(o); }
    for (const o of world.children) {
      const m = o as THREE.Mesh, i = m as THREE.InstancedMesh;
      if (o.name === 'CityTraffic') { if (o.visible) { o.visible = false; hidden.push(o); } }
      else if (m.isMesh && !m.castShadow && (i.isInstancedMesh ? o.name.startsWith('Pool') || (m.material as THREE.Material).alphaTest > 0 : o.name === '' && m.geometry.attributes.aBiomeA)) {
        // Hills stay in the near map too: low sun behind a ridge must not shine on the truck.
        if (!i.isInstancedMesh) m.onBeforeShadow = sink as unknown as THREE.Mesh['onBeforeShadow'];
        else extra.push(m);
        m.castShadow = true;
      }
    }
    draw([this.far]);
    for (const m of extra) m.castShadow = false;
    for (const o of hidden) o.visible = true;
  }
}
