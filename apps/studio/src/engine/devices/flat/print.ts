import type * as THREE from 'three'

/**
 * Turns pixels into ink. A print does not shine by itself, so a little of the
 * light that falls on the paper shows in the picture: it is a shade deeper
 * where the board turns away or meets the ground. Colours stay within a few
 * percent of the original as long as the rig is not a dark one. A shadow or a
 * pattern in front of the key light falls on it as on any other paper.
 */

/** Reflectance that three lights for us. Only the result matters, so any value above black will do. */
const PAPER = 0.5
/** Brightness in full darkness, and what light adds to it. White paper in a softbox (0.9) ends up at 1. */
const PRINT = /* glsl */ `
float paper = dot(totalDiffuse, vec3(0.2126, 0.7152, 0.0722)) / ${PAPER.toFixed(1)};
float open = paper + keyMissed;
float shade = (0.8 + 0.32 * open * open / (open * open + 0.5)) * mix(1.0, paper / max(open, 1e-3), 0.85);
vec3 outgoingLight = totalSpecular + totalEmissiveRadiance * shade;
`
const SUM = 'vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;'

export function printed(material: THREE.MeshPhysicalMaterial) {
  material.color.setScalar(PAPER)
  // Asks the lights for `keyMissed`.
  material.defines = { ...material.defines, PRINTED: '' }
  const compile = material.onBeforeCompile
  const key = material.customProgramCacheKey
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer)
    if (!shader.fragmentShader.includes(SUM)) throw new Error('three sums up its light differently, update print.ts')
    shader.fragmentShader = shader.fragmentShader.replace(SUM, PRINT)
  }
  material.customProgramCacheKey = function () {
    return `${key.call(this)}|print`
  }
}
