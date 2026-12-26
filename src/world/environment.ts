import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { OffroadTerrain } from './terrain';
import { createBoulderMaterial, createContactShadowTexture } from './terrainMaterial';

export type GraphicsQuality = 'low' | 'medium' | 'high';

export interface WorldEnvironment {
  sunLight: THREE.DirectionalLight;
  sunDir: THREE.Vector3;
  checkpointMeshes: THREE.Mesh[];
  winchLine: THREE.Line;
  winchRing: THREE.Mesh;
  applyQuality: (q: GraphicsQuality, renderer: THREE.WebGLRenderer) => void;
  updateSunFollow: (targetPos: THREE.Vector3) => void;
  updateVisuals: (time: number, terrain: OffroadTerrain, hookPos: THREE.Vector3, anchorPos: THREE.Vector3 | null) => void;
}

function createBarkTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#332217';
  ctx.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 360; i++) {
    const x = Math.random() * 128;
    const y = Math.random() * 256;
    ctx.fillStyle = Math.random() > 0.5 ? '#20140d' : '#4a3324';
    ctx.fillRect(x, y, 2 + Math.random() * 4, 14 + Math.random() * 34);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Hand-painted organic conifer branch / pine bough texture with irregular feathery silhouette!
 * Replaces geometric cones completely — looks like real alpine spruce/pine branches!
 */
function createPineBranchAlphaTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  // Central woody stem + radiating organic side twigs with dense needle clusters
  const drawNeedleCluster = (cx: number, cy: number, radius: number, count: number) => {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const dist = Math.random() * radius;
      const len = 8 + Math.random() * 16;
      const x1 = cx + Math.cos(a) * dist * 0.5;
      const y1 = cy + Math.sin(a) * dist * 0.5;
      const x2 = x1 + Math.cos(a + (Math.random() - 0.5) * 0.5) * len;
      const y2 = y1 + Math.sin(a + (Math.random() - 0.5) * 0.5) * len;
      const shade = Math.random();
      ctx.strokeStyle =
        shade > 0.72 ? '#3e592d' :
        shade > 0.35 ? '#283f22' : '#182916';
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
  };

  // Sculpt realistic asymmetrical spruce tier silhouette (tapered near top, wider feathery skirt below)
  for (let row = 0; row < 11; row++) {
    const t = row / 10; // 0 = top, 1 = bottom
    const y = 26 + t * 204;
    const span = 14 + Math.pow(t, 0.85) * 98;
    const blobs = 2 + Math.floor(t * 7);
    for (let b = 0; b < blobs; b++) {
      const bt = blobs === 1 ? 0 : (b / (blobs - 1)) * 2 - 1;
      const bx = 128 + bt * span + (Math.random() - 0.5) * 14;
      const by = y + Math.abs(bt) * 14 + (Math.random() - 0.5) * 10;
      drawNeedleCluster(bx, by, 18 + t * 14, 24);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds a single merged 3-card + angled-canopy BufferGeometry for one realistic alpine spruce tree
 * (renders 160 detailed trees in ONE InstancedMesh draw call!)
 */
function buildMergedPineCanopyGeometry(): THREE.BufferGeometry {
  const planes: THREE.PlaneGeometry[] = [];
  // 3 vertical radial crossed bough cards at 0, 60, 120 deg
  for (let i = 0; i < 3; i++) {
    const p = new THREE.PlaneGeometry(5.6, 8.2);
    p.translate(0, 5.4, 0);
    p.rotateY((i * Math.PI) / 3);
    planes.push(p);
  }
  // 2 gently tilted horizontal umbrella bough layers so tree looks full even from above!
  for (let k = 0; k < 2; k++) {
    const p = new THREE.PlaneGeometry(4.4 - k * 1.1, 4.4 - k * 1.1);
    p.rotateX(-Math.PI / 2 + 0.12);
    p.rotateY(k * 1.1);
    p.translate(0, 3.6 + k * 2.4, 0);
    planes.push(p);
  }

  // Merge planes into one indexed BufferGeometry
  let totalVerts = 0;
  let totalIdx = 0;
  for (const p of planes) {
    totalVerts += p.attributes.position.count;
    totalIdx += p.index!.count;
  }
  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const idx = new Uint16Array(totalIdx);

  let vOff = 0;
  let iOff = 0;
  for (const p of planes) {
    const pPos = p.attributes.position.array as Float32Array;
    const pNorm = p.attributes.normal.array as Float32Array;
    const pUv = p.attributes.uv.array as Float32Array;
    const pIdx = p.index!.array;
    pos.set(pPos, vOff * 3);
    // Point normals slightly upward/outward for soft volumetric foliage lighting!
    for (let j = 0; j < p.attributes.position.count; j++) {
      const vx = pPos[j * 3];
      const vy = pPos[j * 3 + 1] - 4.5;
      const vz = pPos[j * 3 + 2];
      const inv = 1 / Math.max(0.01, Math.hypot(vx, vy + 2.5, vz));
      norm[(vOff + j) * 3] = vx * inv;
      norm[(vOff + j) * 3 + 1] = (vy + 2.5) * inv;
      norm[(vOff + j) * 3 + 2] = vz * inv;
    }
    uv.set(pUv, vOff * 2);
    for (let j = 0; j < pIdx.length; j++) {
      idx[iOff + j] = pIdx[j] + vOff;
    }
    vOff += p.attributes.position.count;
    iOff += pIdx.length;
    p.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

function createGrassTuftTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  for (let i = 0; i < 30; i++) {
    const bx = 18 + Math.random() * 92;
    const h = 40 + Math.random() * 72;
    const lean = (Math.random() - 0.5) * 36;
    const grad = ctx.createLinearGradient(bx, 128, bx + lean, 128 - h);
    grad.addColorStop(0, '#1e2813');
    grad.addColorStop(0.58, Math.random() > 0.4 ? '#424d26' : '#5c582f');
    grad.addColorStop(1, '#7c7442');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 2.6 + Math.random() * 2.0;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx, 128);
    ctx.quadraticCurveTo(bx + lean * 0.4, 128 - h * 0.55, bx + lean, 128 - h);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createCloudDomeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 256);
  for (let i = 0; i < 55; i++) {
    const cx = Math.random() * 512;
    const cy = 24 + Math.random() * 140;
    const rx = 24 + Math.random() * 72;
    const ry = 8 + Math.random() * 20;
    const g = ctx.createRadialGradient(cx, cy, rx * 0.1, cx, cy, rx);
    g.addColorStop(0, 'rgba(255,244,230,0.48)');
    g.addColorStop(0.55, 'rgba(235,230,224,0.20)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function createTrailSignTexture(title: string, sub: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#2d1c11';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#b47438';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 42px Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(title, 256, 62);
  ctx.fillStyle = '#f59e0b';
  ctx.font = 'bold 22px Segoe UI, sans-serif';
  ctx.fillText(sub, 256, 100);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildWorldEnvironment(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  terrain: OffroadTerrain
): WorldEnvironment {
  // === 1. GOLDEN-HOUR ALPINE SKY + PMREM IBL ===
  const sky = new Sky();
  sky.scale.setScalar(900);
  scene.add(sky);

  const skyUniforms = sky.material.uniforms;
  skyUniforms['turbidity'].value = 5.4;
  skyUniforms['rayleigh'].value = 2.0;
  skyUniforms['mieCoefficient'].value = 0.007;
  skyUniforms['mieDirectionalG'].value = 0.85;

  // Dramatic 18 deg late-afternoon golden sun -> rich shadows, sculpted body reflections!
  const phi = THREE.MathUtils.degToRad(90 - 18);
  const theta = THREE.MathUtils.degToRad(48);
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, phi, theta).normalize();
  skyUniforms['sunPosition'].value.copy(sunDir);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = new Sky();
  envSky.scale.setScalar(100);
  envSky.material.uniforms['turbidity'].value = 5.4;
  envSky.material.uniforms['rayleigh'].value = 2.0;
  envSky.material.uniforms['mieCoefficient'].value = 0.007;
  envSky.material.uniforms['mieDirectionalG'].value = 0.85;
  envSky.material.uniforms['sunPosition'].value.copy(sunDir);
  envScene.add(envSky);
  const envGround = new THREE.Mesh(
    new THREE.SphereGeometry(50, 14, 7, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
    new THREE.MeshBasicMaterial({ color: 0x4b4032, side: THREE.BackSide })
  );
  envScene.add(envGround);
  const envRT = pmrem.fromScene(envScene, 0.04);
  scene.environment = envRT.texture;
  pmrem.dispose();

  scene.fog = new THREE.FogExp2(0xbdcbd6, 0.0028);

  const cloudDome = new THREE.Mesh(
    new THREE.SphereGeometry(420, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.48),
    new THREE.MeshBasicMaterial({
      map: createCloudDomeTexture(),
      transparent: true,
      opacity: 0.72,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false
    })
  );
  scene.add(cloudDome);

  // Distant misty alpine mountain ridge
  const mtnGeo = new THREE.CylinderGeometry(285, 315, 84, 64, 2, true);
  const mPos = mtnGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < mPos.count; i++) {
    const y = mPos.getY(i);
    if (y > 0) {
      const ang = Math.atan2(mPos.getZ(i), mPos.getX(i));
      const ridge = Math.sin(ang * 5) * 18 + Math.cos(ang * 11 + 1.2) * 10 + Math.sin(ang * 23) * 5;
      mPos.setY(i, y + ridge);
    }
  }
  mtnGeo.computeVertexNormals();
  const mtnRing = new THREE.Mesh(
    mtnGeo,
    new THREE.MeshStandardMaterial({ color: 0x52616e, roughness: 0.96, side: THREE.DoubleSide })
  );
  mtnRing.position.y = 14;
  scene.add(mtnRing);

  // === 2. HIGH-CONTRAST GOLDEN SUN & COOL SKY FILL ===
  const hemi = new THREE.HemisphereLight(0xb8d4f0, 0x453827, 0.55);
  scene.add(hemi);

  const sunLight = new THREE.DirectionalLight(0xffe6bd, 3.2);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024); // crisp & 4x faster than 2048!
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 140;
  const d = 24; // tighter frustum around vehicle -> ultra-sharp shadows on truck & trail!
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.04;
  scene.add(sunLight);
  scene.add(sunLight.target);

  scene.add(terrain.mesh);
  scene.add(terrain.waterMesh);

  // === 3. SCULPTED MOSSY GRANITE BOULDERS + ROADSIDE ROCK SCATTER ===
  const rockGeo = new THREE.IcosahedronGeometry(1, 2);
  const rPos = rockGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < rPos.count; i++) {
    const x = rPos.getX(i);
    const y = rPos.getY(i);
    const z = rPos.getZ(i);
    const scale = 1 + Math.sin(y * 7.5 + x * 2.1) * 0.055 + Math.sin(x * 4.7 + z * 3.8) * Math.cos(y * 5.2) * 0.09;
    rPos.setXYZ(i, x * scale, y * scale, z * scale);
  }
  rockGeo.computeVertexNormals();
  const rockMat = createBoulderMaterial();

  terrain.boulders.forEach((b, idx) => {
    const m = new THREE.Mesh(rockGeo, rockMat);
    m.scale.set(b.rx, b.ry, b.rz);
    m.position.set(b.x, b.y, b.z);
    m.rotation.y = (idx * 1.7) % (Math.PI * 2);
    m.castShadow = true;
    m.receiveShadow = true;
    scene.add(m);

    if (b.rx >= 2.3) {
      terrain.winchAnchors.push({
        id: `rock-${idx}`,
        position: new THREE.Vector3(b.x, b.y + b.ry * 0.55, b.z),
        kind: 'rock'
      });
    }
  });

  // === 4. ORGANIC ALPHA-BRANCH ALPINE SPRUCE TREES (ONLY 2 DRAW CALLS FOR 175 TREES!) ===
  const barkMat = new THREE.MeshStandardMaterial({ map: createBarkTexture(), roughness: 0.94 });
  const branchTex = createPineBranchAlphaTexture();
  const canopyMat = new THREE.MeshStandardMaterial({
    map: branchTex,
    alphaTest: 0.36,
    side: THREE.DoubleSide,
    roughness: 0.88,
    metalness: 0.02
  });

  const trunkGeo = new THREE.CylinderGeometry(0.08, 0.28, 4.8, 7);
  const canopyGeo = buildMergedPineCanopyGeometry();

  const treeTransforms: Array<{ x: number; y: number; z: number; scale: number; rotY: number; tint: number }> = [];
  const registerTree = (x: number, z: number, scale: number, rotY: number, isAnchor: boolean) => {
    const sample = terrain.sampleGround(x, z);
    if (sample.waterDepth > 0.08) return;
    treeTransforms.push({ x, y: sample.height - 0.15, z, scale, rotY, tint: 0.78 + ((Math.abs(x * 13 + z * 7) % 100) / 100) * 0.36 });
    if (isAnchor) {
      terrain.winchAnchors.push({
        id: `tree-${Math.round(x)}-${Math.round(z)}`,
        position: new THREE.Vector3(x, sample.height + 0.9 * scale, z),
        kind: 'tree'
      });
    }
  };

  const strategicTrees: Array<[number, number, number]> = [
    [34, -46, 1.05], [44, -68, 1.15], [38, -88, 1.0], [76, -44, 1.1],
    [82, -66, 1.18], [78, -92, 1.05], [58, -104, 1.12], [56, -34, 0.96],
    [-10, -106, 1.1], [16, -106, 1.05], [28, -108, 1.16], [-22, -138, 1.12],
    [6, -142, 1.18], [26, -144, 1.06], [-44, -120, 1.1], [48, -126, 1.05],
    [-28, -42, 1.0], [-34, -76, 1.12], [-92, -48, 1.08], [-88, -86, 1.15],
    [-58, 56, 1.02], [-74, 72, 1.12], [-84, 86, 1.06], [-98, 102, 1.2],
    [-112, 86, 1.08], [-72, 106, 1.08],
    [-22, 14, 1.1], [22, 16, 1.05], [-20, -10, 1.0], [24, -12, 1.08]
  ];
  strategicTrees.forEach(([x, z, s], i) => registerTree(x, z, s, i * 1.1, true));

  let seed = 42;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 150; i++) {
    const x = (rand() * 2 - 1) * 168;
    const z = (rand() * 2 - 1) * 168;
    if (Math.hypot(x, z - 6) < 26) continue;
    if (Math.hypot(x - 85, z - 80) < 46) continue;
    if (Math.hypot(x - 58, z + 68) < 26) continue;
    if (Math.hypot(x + 62, z + 55) < 28) continue;
    registerTree(x, z, 0.80 + rand() * 0.65, rand() * Math.PI * 2, false);
  }

  const count = treeTransforms.length;
  const dummy = new THREE.Object3D();
  const tmpCol = new THREE.Color();

  const trunkIM = new THREE.InstancedMesh(trunkGeo, barkMat, count);
  trunkIM.castShadow = true;
  trunkIM.receiveShadow = true;

  const canopyIM = new THREE.InstancedMesh(canopyGeo, canopyMat, count);
  canopyIM.castShadow = false; // uses baked ground contact AO below -> huge FPS gain!
  canopyIM.receiveShadow = true;

  const treeShadowGeo = new THREE.PlaneGeometry(5.8, 5.8).rotateX(-Math.PI / 2);
  const treeShadowMat = new THREE.MeshBasicMaterial({
    map: createContactShadowTexture(),
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1
  });
  const treeShadowIM = new THREE.InstancedMesh(treeShadowGeo, treeShadowMat, count);

  for (let i = 0; i < count; i++) {
    const t = treeTransforms[i];
    dummy.position.set(t.x, t.y + 2.35 * t.scale, t.z);
    dummy.rotation.set(0, t.rotY, 0);
    dummy.scale.setScalar(t.scale);
    dummy.updateMatrix();
    trunkIM.setMatrixAt(i, dummy.matrix);

    dummy.position.set(t.x, t.y, t.z);
    dummy.updateMatrix();
    canopyIM.setMatrixAt(i, dummy.matrix);
    tmpCol.setRGB(t.tint, t.tint * 1.03, t.tint * 0.92);
    canopyIM.setColorAt(i, tmpCol);

    dummy.position.set(t.x, t.y + 0.22, t.z);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    treeShadowIM.setMatrixAt(i, dummy.matrix);
  }
  scene.add(trunkIM, canopyIM, treeShadowIM);

  // === 5. INSTANCED WILD ALPINE GRASS TUFTS + ROADSIDE SMALL ROCKS ===
  const grassTex = createGrassTuftTexture();
  const q1 = new THREE.PlaneGeometry(0.95, 0.72);
  q1.translate(0, 0.34, 0);
  const q2 = q1.clone();
  q2.rotateY(Math.PI * 0.5);
  const grassGeo = new THREE.BufferGeometry();
  const p1 = q1.attributes.position.array as Float32Array;
  const p2 = q2.attributes.position.array as Float32Array;
  const uv1 = q1.attributes.uv.array as Float32Array;
  const uv2 = q2.attributes.uv.array as Float32Array;
  const n1 = q1.attributes.normal.array as Float32Array;
  const n2 = q2.attributes.normal.array as Float32Array;
  const gPos = new Float32Array(p1.length + p2.length);
  gPos.set(p1, 0); gPos.set(p2, p1.length);
  const gUv = new Float32Array(uv1.length + uv2.length);
  gUv.set(uv1, 0); gUv.set(uv2, uv1.length);
  const gNorm = new Float32Array(n1.length + n2.length);
  gNorm.set(n1, 0); gNorm.set(n2, n1.length);
  const idx1 = Array.from(q1.index!.array);
  const idx2 = Array.from(q2.index!.array).map((v) => v + 4);
  grassGeo.setAttribute('position', new THREE.BufferAttribute(gPos, 3));
  grassGeo.setAttribute('uv', new THREE.BufferAttribute(gUv, 2));
  grassGeo.setAttribute('normal', new THREE.BufferAttribute(gNorm, 3));
  grassGeo.setIndex([...idx1, ...idx2]);
  q1.dispose(); q2.dispose();

  const grassMat = new THREE.MeshStandardMaterial({
    map: grassTex,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
    roughness: 0.90
  });

  const grassTransforms: Array<{ x: number; y: number; z: number; s: number; rot: number }> = [];
  for (let i = 0; i < 850; i++) {
    const x = (rand() * 2 - 1) * 140;
    const z = (rand() * 2 - 1) * 140;
    if (Math.hypot(x, z - 6) < 12) continue;
    const s = terrain.sampleGround(x, z);
    if (s.waterDepth > 0.02 || s.surface === 'sand' || s.surface === 'mud' || s.surface === 'rock') continue;
    grassTransforms.push({ x, y: s.height - 0.04, z, s: 0.72 + rand() * 0.85, rot: rand() * Math.PI });
  }

  const grassIM = new THREE.InstancedMesh(grassGeo, grassMat, grassTransforms.length);
  grassTransforms.forEach((gt, i) => {
    dummy.position.set(gt.x, gt.y, gt.z);
    dummy.rotation.set(0, gt.rot, 0);
    dummy.scale.set(gt.s, gt.s, gt.s);
    dummy.updateMatrix();
    grassIM.setMatrixAt(i, dummy.matrix);
    const shade = 0.75 + rand() * 0.35;
    tmpCol.setRGB(shade, shade * 1.02, shade * 0.88);
    grassIM.setColorAt(i, tmpCol);
  });
  scene.add(grassIM);

  // Small scattered trail rocks (adds immediate ground scale & grit!)
  const smallRockCount = 120;
  const smallRockIM = new THREE.InstancedMesh(rockGeo, rockMat, smallRockCount);
  let srPlaced = 0;
  for (let i = 0; i < 240 && srPlaced < smallRockCount; i++) {
    const x = (rand() * 2 - 1) * 135;
    const z = (rand() * 2 - 1) * 135;
    if (Math.hypot(x, z - 6) < 10) continue;
    const s = terrain.sampleGround(x, z);
    const sx = 0.32 + rand() * 0.65;
    const sy = 0.18 + rand() * 0.32;
    const sz = 0.30 + rand() * 0.60;
    dummy.position.set(x, s.height - sy * 0.3, z);
    dummy.rotation.set(rand() * 0.5, rand() * Math.PI * 2, rand() * 0.5);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    smallRockIM.setMatrixAt(srPlaced++, dummy.matrix);
  }
  smallRockIM.count = srPlaced;
  smallRockIM.receiveShadow = true;
  scene.add(smallRockIM);

  // === 6. WINCH RECOVERY POSTS & BASECAMP ARCHWAY ===
  const postMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.42, metalness: 0.45 });
  const postReflectMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfbbf24, emissiveIntensity: 0.45, roughness: 0.2 });
  const postCoords: Array<[number, number]> = [
    [58, -56], [62, -78], [-64, -44], [-82, 76], [70, 62]
  ];
  for (const [px, pz] of postCoords) {
    const s = terrain.sampleGround(px, pz);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 1.7, 10), postMat);
    post.position.set(px, s.height + 0.85, pz);
    post.castShadow = true;
    scene.add(post);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.22, 10), postReflectMat);
    band.position.set(px, s.height + 1.48, pz);
    scene.add(band);
    terrain.winchAnchors.push({ id: `post-${px}-${pz}`, position: new THREE.Vector3(px, s.height + 1.25, pz), kind: 'post' });
  }

  // Timber Trailhead Archway + Basecamp Wooden Log Stack
  const archGroup = new THREE.Group();
  const campSample = terrain.sampleGround(0, -10);
  archGroup.position.set(0, campSample.height, -10);
  const pL = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 4.8, 10), barkMat);
  pL.position.set(-4.2, 2.4, 0);
  pL.castShadow = true;
  const pR = pL.clone();
  pR.position.x = 4.2;
  const signTex = createTrailSignTexture('TERRA 4×4 OFF-ROAD', 'ÇAMUR • KAYA • KUM • NEHİR');
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.65 });
  const beam = new THREE.Mesh(new THREE.BoxGeometry(9.4, 1.15, 0.26), [barkMat, barkMat, barkMat, barkMat, signMat, signMat]);
  beam.position.set(0, 4.4, 0);
  beam.castShadow = true;
  archGroup.add(pL, pR, beam);
  scene.add(archGroup);

  // Stacked timber logs near camp
  const logGeo = new THREE.CylinderGeometry(0.18, 0.20, 4.2, 8).rotateZ(Math.PI / 2);
  const logBase = terrain.sampleGround(-8.5, 4);
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3 - row; col++) {
      const log = new THREE.Mesh(logGeo, barkMat);
      log.position.set(-8.5, logBase.height + 0.18 + row * 0.30, 3.2 + col * 0.38 + row * 0.19);
      log.rotation.y = 0.22;
      log.castShadow = true;
      scene.add(log);
    }
  }

  // === 7. CHECKPOINT BEACONS & WINCH LINE ===
  const checkpointMeshes: THREE.Mesh[] = [];
  const cpGeo = new THREE.CylinderGeometry(2.6, 2.6, 6.2, 20, 1, true);
  for (const cp of terrain.checkpoints) {
    const s = terrain.sampleGround(cp.x, cp.z);
    const cpMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false });
    const m = new THREE.Mesh(cpGeo, cpMat);
    m.position.set(cp.x, s.height + 3.1, cp.z);
    scene.add(m);
    checkpointMeshes.push(m);
  }

  const winchGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const winchLine = new THREE.Line(winchGeo, new THREE.LineBasicMaterial({ color: 0xfacc15 }));
  winchLine.visible = false;
  winchLine.frustumCulled = false;
  scene.add(winchLine);

  const winchRing = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.06, 8, 18), new THREE.MeshBasicMaterial({ color: 0x22c55e }));
  winchRing.rotation.x = Math.PI / 2;
  winchRing.visible = false;
  scene.add(winchRing);

  return {
    sunLight,
    sunDir,
    checkpointMeshes,
    winchLine,
    winchRing,
    applyQuality(q: GraphicsQuality, r: THREE.WebGLRenderer) {
      if (q === 'low') {
        r.setPixelRatio(Math.min(window.devicePixelRatio, 1.0));
        r.shadowMap.enabled = false;
        sunLight.castShadow = false;
        grassIM.visible = false;
        canopyIM.castShadow = false;
      } else if (q === 'medium') {
        r.setPixelRatio(Math.min(window.devicePixelRatio, 1.35));
        r.shadowMap.enabled = true;
        sunLight.castShadow = true;
        sunLight.shadow.mapSize.set(1024, 1024);
        if (sunLight.shadow.map) { sunLight.shadow.map.dispose(); sunLight.shadow.map = null; }
        grassIM.visible = true;
        canopyIM.castShadow = false;
      } else {
        r.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
        r.shadowMap.enabled = true;
        sunLight.castShadow = true;
        sunLight.shadow.mapSize.set(2048, 2048);
        if (sunLight.shadow.map) { sunLight.shadow.map.dispose(); sunLight.shadow.map = null; }
        grassIM.visible = true;
        canopyIM.castShadow = true;
      }
      r.setSize(window.innerWidth, window.innerHeight);
    },
    updateSunFollow(targetPos: THREE.Vector3) {
      if (!sunLight.castShadow) return;
      sunLight.position.copy(targetPos).addScaledVector(sunDir, 58);
      sunLight.target.position.copy(targetPos);
      sunLight.target.updateMatrixWorld();
    },
    updateVisuals(time: number, terr: OffroadTerrain, hookPos: THREE.Vector3, anchorPos: THREE.Vector3 | null) {
      cloudDome.rotation.y = time * 0.0035;
      terr.updateWater(time, sunDir);

      for (let i = 0; i < terr.checkpoints.length; i++) {
        const cp = terr.checkpoints[i];
        const m = checkpointMeshes[i];
        const mat = m.material as THREE.MeshBasicMaterial;
        if (cp.reached) {
          mat.color.setHex(0x22c55e);
          mat.opacity = 0.06;
        } else {
          mat.color.setHex(0xf59e0b);
          mat.opacity = 0.15 + Math.sin(time * 3.0 + i) * 0.05;
        }
      }

      if (anchorPos) {
        winchLine.visible = true;
        winchRing.visible = true;
        const posArr = winchLine.geometry.attributes.position as THREE.BufferAttribute;
        posArr.setXYZ(0, hookPos.x, hookPos.y, hookPos.z);
        posArr.setXYZ(1, anchorPos.x, anchorPos.y, anchorPos.z);
        posArr.needsUpdate = true;
        winchRing.position.copy(anchorPos);
        winchRing.scale.setScalar(1 + Math.sin(time * 6) * 0.12);
      } else {
        winchLine.visible = false;
        winchRing.visible = false;
      }
    }
  };
}
