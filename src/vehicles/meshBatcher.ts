import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface MergeBatchOptions {
  /** Subtrees (objects and all their descendants) excluded from merging */
  skipObjects?: Set<THREE.Object3D>;
  /** When supplied, only meshes using a material in this set keep castShadow = true */
  shadowMaterials?: Set<THREE.Material>;
  /** Fallback castShadow for merged batches when shadowMaterials is not supplied */
  defaultCastShadow?: boolean;
  /** Override receiveShadow for merged batches */
  defaultReceiveShadow?: boolean;
}

function materialUsesUv(mat: THREE.Material): boolean {
  const m = mat as THREE.MeshStandardMaterial & {
    bumpMap?: THREE.Texture | null;
    displacementMap?: THREE.Texture | null;
  };
  return Boolean(
    m.map ||
      m.normalMap ||
      m.roughnessMap ||
      m.metalnessMap ||
      m.bumpMap ||
      m.emissiveMap ||
      m.alphaMap ||
      m.aoMap ||
      m.displacementMap
  );
}

function isInsideSkipped(obj: THREE.Object3D, root: THREE.Object3D, skipSet?: Set<THREE.Object3D>): boolean {
  if (!skipSet || skipSet.size === 0) return false;
  let cur: THREE.Object3D | null = obj;
  while (cur && cur !== root) {
    if (skipSet.has(cur)) return true;
    cur = cur.parent;
  }
  return false;
}

/**
 * Merges static descendant meshes under `root` grouped by identical material reference,
 * dramatically cutting GPU draw calls while preserving exact world-relative transforms,
 * material colors/textures, X-Ray transparency, lights, and animated subtrees.
 */
export function mergeStaticChildrenByMaterial(
  root: THREE.Object3D,
  options: MergeBatchOptions = {}
): number {
  const { skipObjects, shadowMaterials, defaultCastShadow, defaultReceiveShadow } = options;

  root.updateMatrixWorld(true);
  const invRoot = root.matrixWorld.clone().invert();
  const relMat = new THREE.Matrix4();

  const buckets = new Map<THREE.Material, THREE.Mesh[]>();

  const collect = (node: THREE.Object3D) => {
    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i];
      if (skipObjects && skipObjects.has(child)) continue;

      if (child instanceof THREE.Mesh) {
        if (!Array.isArray(child.material) && child.geometry) {
          let list = buckets.get(child.material);
          if (!list) {
            list = [];
            buckets.set(child.material, list);
          }
          list.push(child);
        }
      }

      // Recurse into non-skipped children (some meshes could have attached children, though rare)
      if (child.children.length > 0) {
        collect(child);
      }
    }
  };
  collect(root);

  let mergedSourceCount = 0;

  for (const [mat, meshes] of buckets.entries()) {
    const shouldCastShadow = shadowMaterials
      ? shadowMaterials.has(mat)
      : defaultCastShadow !== undefined
        ? defaultCastShadow
        : meshes.some((m) => m.castShadow);
    const shouldReceiveShadow =
      defaultReceiveShadow !== undefined
        ? defaultReceiveShadow
        : meshes.some((m) => m.receiveShadow);

    // Normalize shadow flags even on single-mesh buckets so tiny trim/interior meshes don't cast shadows
    if (meshes.length === 1) {
      meshes[0].castShadow = shouldCastShadow;
      meshes[0].receiveShadow = shouldReceiveShadow;
      continue;
    }

    const needsUv = materialUsesUv(mat);
    const prepared: THREE.BufferGeometry[] = [];
    const safeToMerge: THREE.Mesh[] = [];

    for (let i = 0; i < meshes.length; i++) {
      const mesh = meshes[i];
      // Skip meshes that carry their own non-skipped children to preserve child transforms
      if (mesh.children.length > 0) {
        mesh.castShadow = shouldCastShadow;
        mesh.receiveShadow = shouldReceiveShadow;
        continue;
      }
      const srcGeo = mesh.geometry;
      if (!srcGeo || !srcGeo.attributes.position || srcGeo.attributes.position.count === 0) continue;

      const g = srcGeo.index ? srcGeo.toNonIndexed() : srcGeo.clone();
      relMat.multiplyMatrices(invRoot, mesh.matrixWorld);
      g.applyMatrix4(relMat);

      if (!g.attributes.normal) {
        g.computeVertexNormals();
      }
      if (needsUv && !g.attributes.uv) {
        const count = g.attributes.position.count;
        g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
      }

      // Keep strictly matching attributes so mergeGeometries never fails
      for (const attrName of Object.keys(g.attributes)) {
        if (attrName === 'position' || attrName === 'normal') continue;
        if (needsUv && attrName === 'uv') continue;
        g.deleteAttribute(attrName);
      }

      prepared.push(g);
      safeToMerge.push(mesh);
    }

    if (prepared.length < 2) {
      for (const g of prepared) g.dispose();
      for (const m of safeToMerge) {
        m.castShadow = shouldCastShadow;
        m.receiveShadow = shouldReceiveShadow;
      }
      continue;
    }

    const mergedGeo = mergeGeometries(prepared, false);
    for (const g of prepared) g.dispose();

    if (!mergedGeo) {
      for (const m of safeToMerge) {
        m.castShadow = shouldCastShadow;
        m.receiveShadow = shouldReceiveShadow;
      }
      continue;
    }

    mergedGeo.computeBoundingSphere();
    const mergedMesh = new THREE.Mesh(mergedGeo, mat);
    mergedMesh.castShadow = shouldCastShadow;
    mergedMesh.receiveShadow = shouldReceiveShadow;
    mergedMesh.userData.mergedBatch = true;
    root.add(mergedMesh);

    const disposedGeos = new Set<THREE.BufferGeometry>();
    for (const srcMesh of safeToMerge) {
      const parent = srcMesh.parent;
      if (parent) parent.remove(srcMesh);
      const sg = srcMesh.geometry;
      if (sg && !sg.userData?.shared && !disposedGeos.has(sg)) {
        disposedGeos.add(sg);
        sg.dispose();
      }
    }
    mergedSourceCount += safeToMerge.length;
  }

  // Prune now-empty non-skipped Group wrappers
  const pruneEmptyGroups = (node: THREE.Object3D) => {
    for (let i = node.children.length - 1; i >= 0; i--) {
      const child = node.children[i];
      if (isInsideSkipped(child, root, skipObjects)) continue;
      if (child instanceof THREE.Group) {
        pruneEmptyGroups(child);
        if (child.children.length === 0) {
          node.remove(child);
        }
      }
    }
  };
  pruneEmptyGroups(root);

  return mergedSourceCount;
}
