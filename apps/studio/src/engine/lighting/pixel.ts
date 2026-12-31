import * as THREE from 'three'

/**
 * Multisampling covers a pixel at four points, but shades it once, in its
 * middle. Sub-samples that go without look through one of those four points and
 * then shade the middle all the same. So textures, thin highlights and edges
 * come out as they do with multisampling, for a quarter of the memory traffic.
 */
export const pixelUniforms = {
  /** Way from the point a sub-sample looks through to the middle of its pixel, in pixels to the right and up. */
  uToMiddle: { value: new THREE.Vector2() },
  /** Height of a pixel in clip space. */
  uPixel: { value: 0 },
  /** The least width of an edge in pixels. */
  uThinnest: { value: 1 },
}

const PIXEL_PARS = /* glsl */ `
uniform vec2 uToMiddle;
vec2 atMiddle(vec2 v) { return v + dFdx(v) * uToMiddle.x + dFdy(v) * uToMiddle.y; }
vec3 atMiddle(vec3 v) { return v + dFdx(v) * uToMiddle.x + dFdy(v) * uToMiddle.y; }
vec4 atMiddle(vec4 v) { return v + dFdx(v) * uToMiddle.x + dFdy(v) * uToMiddle.y; }
`

const NORMAL_PARS = /* glsl */ `
#include <normal_pars_fragment>
#ifndef FLAT_SHADED
  #define vNormal atMiddle(vNormal)
#endif
`

/** Reads everything that `fragment` gets from the vertex shader in the middle of the pixel. */
export function shadeMiddle(fragment: string): string {
  return (
    PIXEL_PARS +
    fragment
      .replace(/^([ \t]*varying vec[234] (\w+);)/gm, '$1\n#define $2 atMiddle($2)')
      .replace('#include <normal_pars_fragment>', NORMAL_PARS)
  )
}
