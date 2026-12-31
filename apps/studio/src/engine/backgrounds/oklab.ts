import * as THREE from 'three'

const scratch = new THREE.Color()

/** Hex colour to OKLab, where straight mixes stay clean instead of passing through grey. */
export function toOklab(hex: string, out: THREE.Vector3): THREE.Vector3 {
  const { r, g, b } = scratch.set(hex)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return out.set(
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  )
}

export const FROM_OKLAB = /* glsl */ `
vec3 fromOklab(vec3 c) {
  vec3 k = vec3(c.x + 0.3963377774 * c.y + 0.2158037573 * c.z,
                c.x - 0.1055613458 * c.y - 0.0638541728 * c.z,
                c.x - 0.0894841775 * c.y - 1.2914855480 * c.z);
  k *= k * k;
  return max(vec3( 4.0767416621 * k.x - 3.3077115913 * k.y + 0.2309699292 * k.z,
                  -1.2684380046 * k.x + 2.6097574011 * k.y - 0.3413193965 * k.z,
                  -0.0041960863 * k.x - 0.7034186147 * k.y + 1.7076147010 * k.z), 0.0);
}
`
