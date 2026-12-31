import * as THREE from 'three'
import type { MaterialKit } from '../../materials'

/**
 * The two finishes large backs are made of. In both the colour lies below a
 * clear layer, dyed oxide or etched glass, and that is where their depth comes
 * from: seen at an angle, light takes a longer way through it, so the tone
 * grows deeper towards the edges instead of paler.
 */

const DEPTH = /* glsl */ `
#ifdef SWELLING
  vec3 ungrained = normal;
#endif
#include <normal_fragment_maps>
#ifdef SWELLING
{
  // Where a surface swells steeply its grain is drawn out like hair. Blasting is even everywhere, so it ends there.
  vec3 px = dFdx(vViewPosition), py = dFdy(vViewPosition);
  vec2 gx = dFdx(vNormalMapUv), gy = dFdy(vNormalMapUv);
  float a = max(length(px), 1e-8), b = dot(py, px) / a, c = max(length(py - px * b / a), 1e-8);
  vec2 along = gx / a, across = (gy - along * b) / c;
  float sum = dot(along, along) + dot(across, across), area = abs(along.x * across.y - along.y * across.x);
  normal = normalize(mix(normal, ungrained, smoothstep(2.5, 5.0, sum / max(2.0 * area, 1e-8))));
}
#endif
{
  float facing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
  diffuseColor.rgb = pow(diffuseColor.rgb, vec3(1.0 / sqrt(1.0 - (1.0 - facing * facing) / 2.0)));
}`

/** Gives a material the depth described above. */
export function deepened<T extends THREE.Material>(m: T): T {
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', DEPTH)
  }
  m.customProgramCacheKey = () => 'deepened'
  return m
}

/**
 * Blasted metal under clear oxide. The pits throw a share of the light in every
 * direction and the oxide adds an untinted sheen that grows towards the edges.
 * Metal alone would stay one flat, saturated tone and read as paint.
 */
export const OXIDE = { metalness: 0.8, clearcoat: 0.35, clearcoatRoughness: 0.42 }

/** Blasted and dyed aluminium. */
export const anodised = (kit: MaterialKit, color: string, roughness: number, grain: number) =>
  kit.custom(`anodised:${color}:${roughness}:${grain}`, () => {
    const m = new THREE.MeshPhysicalMaterial({
      ...OXIDE,
      color,
      roughness,
      normalMap: kit.metal({ color, grain }).normalMap,
    })
    m.normalScale.setScalar(grain)
    return deepened(m)
  })

/** Share of the haze on etched glass that has been through the colour below it. */
const TINTED = 0.55

/** Glass etched on the outside and coloured on the inside. */
export const etchedGlass = (kit: MaterialKit, color: string, roughness = 0.4) =>
  kit.custom(`etched-glass:${color}:${roughness}`, () => {
    const c = new THREE.Color(color)
    const hue = c.clone().multiplyScalar(1 / Math.max(c.r, c.g, c.b, 1e-3))
    return deepened(
      new THREE.MeshPhysicalMaterial({
        color,
        roughness,
        // The pits let less light back out than polished glass of the same kind.
        ior: 1.4,
        specularColor: new THREE.Color(1, 1, 1).lerp(hue, TINTED),
      }),
    )
  })
