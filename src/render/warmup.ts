import * as THREE from 'three';
import type { WeatherPrograms } from './atmosphere';

/**
 * renderer.compile() skips the depth materials of the shadow pass, so they used to be compiled inside the first frame
 * and froze the game for about half a second. This makes every compile() of `scene` include them: the caller already
 * waits for the materials it returns. The wet-weather variants of the ground
 * and the roads follow afterwards, one by one.
 */
export function compileEverything(renderer: THREE.WebGLRenderer, scene: THREE.Scene, weather: WeatherPrograms): void {
  const compile = renderer.compile.bind(renderer) as unknown as (s: THREE.Object3D, c: THREE.Camera, t?: THREE.Scene | null) => Set<THREE.Material>;
  const side = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide } as const;
  const target = new THREE.WebGLRenderTarget(4, 4);
  const shared = new Map<string, THREE.Material>();

  // A newly loaded map is in the scene while its programs are still compiling, and the game loop keeps running: drawing
  // it then would block until the last one is linked (two seconds on the large map). The last picture stays instead.
  let waiting: Set<THREE.Material> | null = null;
  let deadline = 0;
  const busy = (): boolean => {
    if (!waiting) return false;
    for (const m of waiting) {
      const program = (renderer.properties.get(m) as { currentProgram?: { isReady(): boolean } }).currentProgram;
      if (!program || program.isReady()) waiting.delete(m);
    }
    if (waiting.size > 0 && performance.now() < deadline) return true;
    waiting = null;
    return false;
  };
  const render = renderer.render.bind(renderer);
  renderer.render = (s, c) => {
    if (s !== scene) return render(s, c);
    if (busy()) return;
    render(s, c);
    weather.compileNext((host) => {
      compile(host, c, scene);
      const m = (host as THREE.Mesh).material as THREE.Material;
      return (renderer.properties.get(m) as { currentProgram?: { isReady(): boolean } }).currentProgram;
    });
  };
  const watch = (all: Set<THREE.Material>): Set<THREE.Material> => {
    waiting = new Set(all);
    deadline = performance.now() + 8000;
    return all;
  };

  // Same settings as WebGLShadowMap.getDepthMaterial(), or three.js would look for a different program.
  const depthOf = (m: THREE.Mesh): THREE.Material => {
    const src = m.material as THREE.MeshStandardMaterial;
    const cut = Boolean(src.map && src.alphaTest > 0);
    const s = src.shadowSide ?? side[src.side as keyof typeof side];
    let d = m.customDepthMaterial as THREE.MeshDepthMaterial | undefined;
    if (!d) {
      const key = `${s}/${cut ? src.uuid : ''}`;
      d = shared.get(key) as THREE.MeshDepthMaterial | undefined;
      if (!d) shared.set(key, (d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })));
      d.map = src.map;
      d.alphaTest = src.alphaTest;
    }
    d.side = s;
    return d;
  };

  (renderer as unknown as { compile: typeof compile }).compile = (s, c, t) => {
    if (s === scene) weather.prepare();
    const pending = compile(s, c, t);
    if (s !== scene) return pending;
    weather.collect(scene);
    if (!renderer.shadowMap.enabled) return watch(pending);
    const casters: THREE.Mesh[] = [];
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.castShadow && !Array.isArray(m.material)) casters.push(m);
    });
    const before = renderer.getRenderTarget();
    // The shadow pass knows no fog and no environment.
    const { fog, environment } = scene;
    scene.fog = scene.environment = null;
    renderer.setRenderTarget(target);
    for (const m of casters) {
      const real = m.material, depth = depthOf(m), kids = m.children;
      m.material = depth;
      m.children = [];
      for (const d of compile(m, c, scene)) pending.add(d);
      m.material = real;
      m.children = kids;
    }
    renderer.setRenderTarget(before);
    scene.fog = fog;
    scene.environment = environment;
    return watch(pending);
  };
}
