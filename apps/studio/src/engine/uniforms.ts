import * as THREE from 'three'

/**
 * Uniforms shared by reference across every scene material. The accumulation
 * renderer moves `lens` over the aperture disk between sub-samples, and each
 * vertex shifts by its own circle of confusion. That gives true depth of field
 * (correct occlusion, no halo) and still supports a sharp range.
 */
export const lensUniforms = {
  /** xy: aperture sample in clip units, already divided by aspect. */
  uLens: { value: new THREE.Vector2(0, 0) },
  /** x: strength, y: range, z: focus distance (world units along the view axis). */
  uFocus: { value: new THREE.Vector3(0, 0, 1) },
}

/** Tells screens which curve the picture is developed with, so that they come out of it unchanged. */
export const filmUniforms = {
  uPhoto: { value: 0 },
}

export const LENS_PARS = /* glsl */ `
uniform vec2 uLens;
uniform vec3 uFocus;
vec2 lensShift(float depth) {
  float d = depth - uFocus.z;
  float beyond = max(0.0, abs(d) - uFocus.y * 0.5);
  return uLens * (sign(d) * beyond * uFocus.x * 0.04 / max(depth, 1e-4));
}
`

/** The shift in clip space grows evenly with depth, so it also holds for vertices behind the camera. */
export const LENS_PROJECT = /* glsl */ `
if (uFocus.x > 0.0) {
  float beyond = -mvPosition.z - uFocus.z;
  beyond -= clamp(beyond, -uFocus.y * 0.5, uFocus.y * 0.5);
  gl_Position.xy += uLens * (beyond * uFocus.x * 0.04);
}
`

/**
 * Bounds what a single spot may emit. A polished edge thinner than a pixel can
 * mirror a lamp a hundred times brighter than white, and the pixels it happens
 * to hit turn into a dotted line. Up to `BRIGHT` nothing changes.
 */
const BRIGHT = '4.0'
const LIMIT = '12.0'
const LIMIT_HIGHLIGHTS = /* glsl */ `
{
  float peak = max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b));
  float held = ${BRIGHT} + (${LIMIT} - ${BRIGHT}) * (1.0 - exp((${BRIGHT} - peak) / (${LIMIT} - ${BRIGHT})));
  if (peak > ${BRIGHT}) gl_FragColor.rgb *= held / peak;
  gl_FragColor.rgb = max(gl_FragColor.rgb, 0.0);
}
`

/** Adds lens support and a ceiling for highlights to a built-in material. Every scene material needs this. */
export function withLens<T extends THREE.Material>(material: T): T {
  const previous = material.onBeforeCompile
  const previousKey = material.customProgramCacheKey
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer)
    shader.uniforms.uLens = lensUniforms.uLens
    shader.uniforms.uFocus = lensUniforms.uFocus
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${LENS_PARS}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${LENS_PROJECT}`)
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `#include <opaque_fragment>\n${LIMIT_HIGHLIGHTS}`,
    )
  }
  material.customProgramCacheKey = function () {
    return `${previousKey.call(this)}|lens`
  }
  return material
}
