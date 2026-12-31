import { type Shot, rigFollows } from '@packshot/core'
import * as THREE from 'three'
import { ROUNDED_BOX } from './quad'

const RAD = Math.PI / 180

/** Shadow of a blurred rounded box. The logistic curve stands in for the error function. */
export const BOX_SHADOW = /* glsl */ `
${ROUNDED_BOX}
/** Offset in xy, standard deviation in z, strength in w. */
uniform vec4 uShadow;
float boxShadow(vec2 p, vec2 halfSize, float radius) {
  return uShadow.w / (1.0 + exp(roundedBox(p - uShadow.xy, halfSize, radius).x * 1.7 / uShadow.z));
}
`

/** Points towards the key light as the camera sees it, in the plane of a layer turned by `rotation` degrees, y down. */
export function towardsLight({ lighting, camera }: Shot, rotation: number, out: THREE.Vector2): THREE.Vector2 {
  const { key, rotation: turned, followCamera } = lighting
  const azimuth = (key.azimuth + turned - (followCamera || rigFollows(lighting.rig) ? 0 : camera.yaw)) * RAD
  const elevation = key.elevation * RAD
  const x = Math.sin(azimuth) * Math.cos(elevation)
  const y = -Math.sin(elevation)
  const reach = Math.hypot(x, y) || 1
  const cos = Math.cos(-rotation * RAD) / reach
  const sin = Math.sin(-rotation * RAD) / reach
  return out.set(cos * x - sin * y, sin * x + cos * y)
}

/** Fills in `uShadow` and returns the room it needs around the layer. `soft` is the layer's own blur in pixels. */
export function castShadow(out: THREE.Vector4, light: THREE.Vector2, strength: number, height: number, soft: number): number {
  const drop = height * 0.012
  const spread = height * 0.02 + soft
  out.set(-light.x * drop, -light.y * drop, spread, strength)
  return strength > 0 ? drop + spread * 3 : 0
}
