import * as THREE from 'three';
import { installAtmosphere } from './atmosphere';

/**
 * Two changes to three.js' standard lighting that matter on integrated GPUs. Call before any material compiles.
 *
 * 1. three.js evaluates the full BRDF for every spot light on every pixel, even when the lamp is off or the pixel is
 *    outside its cone. The headlights are always in the scene (removing them would recompile every shader on
 *    toggle), so that was two wasted light evaluations across the whole screen.
 * 2. Diffuse sky light comes from two colours instead of PMREM lookups, and only surfaces that are smooth enough to
 *    show a reflection look the sky up at all. Both follow the time of day and the weather (see atmosphere.ts).
 */
export function installLightCulling(): void {
  installAtmosphere();
  const chunks = THREE.ShaderChunk as Record<string, string>;
  const patch = (name: string, from: string, to: string): void => {
    if (chunks[name].includes(to)) return;
    if (!chunks[name].includes(from)) console.warn(`lighting patch no longer applies to ${name}`);
    chunks[name] = chunks[name].split(from).join(to);
  };
  patch('lights_fragment_begin', 'RE_Direct( directLight,', 'if ( directLight.visible ) RE_Direct( directLight,');
  patch(
    'lights_fragment_maps',
    'iblIrradiance += getIBLIrradiance( geometryNormal );',
    'iblIrradiance += PI * envMapIntensity * mix( uAmbGnd, uAmbSky, 0.5 + 0.5 * inverseTransformDirection( geometryNormal, viewMatrix ).y );'
  );
  patch(
    'lights_fragment_maps',
    'radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );',
    'radiance += material.roughness < 0.62 ? envMapIntensity * skyMirror( geometryViewDir, geometryNormal, material.roughness ) : iblIrradiance * RECIPROCAL_PI;'
  );
}
