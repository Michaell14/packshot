import { type Shot, resolveCamera, shotFraming } from '@packshot/core'
import * as THREE from 'three'

/**
 * Light on the studio wall.
 *
 * Paper behind a product is never one flat tone: a lamp hits it in one place
 * and falls off from there. The brightest spot shows the colour as picked, so
 * the edges of the frame are the only thing that gets darker. Near-black paper
 * would swallow that, so there the spot rises a little above the colour.
 *
 * The wall is a sphere around the devices. The spot sits behind them as the
 * resting camera sees it, and an animated camera moves past it.
 */

export interface Pool {
  /** Middle of the spot to the right of the devices and above them, in radii of the subject. */
  x: number
  y: number
  /** Distance at which most of the light is gone. */
  width: number
  height: number
  /** Multiplies how much darker the edges get. */
  depth?: number
  /** How many stops the room lies below the spot, instead of what suits its colour. */
  stops?: number
  /** How suddenly the spot ends. A lens in front of the lamp draws a line, a bare lamp none. */
  edge?: number
  /** Colour of the light that is left around the spot. */
  shade?: THREE.ColorRepresentation
}

const PLAIN: Pool = { x: 0, y: 0.25, width: 3.3, height: 3 }

/** Sets that stand in front of the backdrop. The others bring a sky, a room or water of their own. */
const INDOORS = new Set([
  'cyclorama',
  'floor',
  'plinth',
  'plinth-square',
  'steps',
  'slabs',
  'rock',
  'arch',
  'shelf',
  'fabric',
  'water',
])

/** Distance of the wall in radii of the subject. */
const WALL = 5

export const wallLightUniforms = {
  /** Rays through the frame: middle, and the way to its right and upper edge. */
  uRayMiddle: { value: new THREE.Vector3() },
  uRayRight: { value: new THREE.Vector3() },
  uRayUp: { value: new THREE.Vector3() },
  /** The camera from the middle of the subject, in radii. */
  uWallEye: { value: new THREE.Vector3() },
  /** xyz: middle of the spot on the wall, w: how much light is lost around it. */
  uSpot: { value: new THREE.Vector4() },
  /** xyz: axis over one width, w: rise of the spot above a near-black colour. */
  uSpotAcross: { value: new THREE.Vector4() },
  /** xyz: axis over one height, w: how suddenly the spot ends. */
  uSpotUp: { value: new THREE.Vector4() },
  uSpotShade: { value: new THREE.Color() },
}

export const WALL_LIGHT_PARS = /* glsl */ `
uniform vec3 uWallEye, uSpotShade;
uniform vec4 uSpot, uSpotAcross, uSpotUp;
/** What a colour on the wall, or on paint in front of it, is multiplied with when seen along \`ray\`. */
vec3 wallLight(vec3 ray) {
  if (uSpot.w <= 0.0 && uSpotAcross.w <= 0.0) return vec3(1.0);
  ray = normalize(ray);
  float b = dot(uWallEye, ray);
  vec3 at = uWallEye + ray * (sqrt(max(b * b + ${(WALL * WALL).toFixed(1)} - dot(uWallEye, uWallEye), 0.0)) - b) - uSpot.xyz;
  vec2 away = vec2(dot(at, uSpotAcross.xyz), dot(at, uSpotUp.xyz));
  // Level in the middle, so the colour as picked is not only found behind the devices.
  float lost = 1.0 - exp(-pow(dot(away, away), uSpotUp.w));
  return (1.0 + uSpotAcross.w * (1.0 - lost)) * (1.0 - uSpot.w * lost * uSpotShade);
}
`

const paint = new THREE.Color()
const eye = new THREE.Vector3()
const middle = new THREE.Vector3()
const right = new THREE.Vector3()
const up = new THREE.Vector3()

/** How far the spot moves to the side that the key light comes from. */
const LEAN = 0.6

/**
 * Lights the wall for `shot` with a lamp in the direction of `key`. `base` is
 * the shot without animation, `subject` holds the devices at rest.
 */
export function lightWall(
  shot: Shot,
  base: Shot,
  camera: THREE.PerspectiveCamera,
  subject: THREE.Sphere,
  key: THREE.Vector3,
  pool = PLAIN,
) {
  const u = wallLightUniforms
  const { background: b, set } = shot
  u.uSpot.value.w = u.uSpotAcross.value.w = 0
  if (b.type !== 'color' || !INDOORS.has(set.id)) return
  paint.set(b.color)
  const light = 0.2126 * paint.r + 0.7152 * paint.g + 0.0722 * paint.b
  // White paper is lit until nothing of it is left. Strong and dark colours show the lamp best.
  const depth = THREE.MathUtils.lerp(0.46, 0.17, THREE.MathUtils.smoothstep(light, 0.1, 0.6))
  const white = THREE.MathUtils.smoothstep(light, 0.82, 0.97)
  u.uSpot.value.w = pool.stops ? 1 - 2 ** (pool.stops * (0.5 * white - 1)) : depth * (pool.depth ?? 1) * (1 - white)
  u.uSpotAcross.value.w = 0.8 * Math.exp(-20 * light)
  u.uSpotShade.value.set('#ffffff')
  if (pool.shade) shadeOf(pool.shade, u.uSpotShade.value)

  const { radius, center } = subject
  const slope = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
  camera.matrixWorld.extractBasis(right, up, middle)
  u.uRayMiddle.value.copy(middle).negate()
  u.uRayRight.value.copy(right).multiplyScalar(slope * camera.aspect)
  u.uRayUp.value.copy(up).multiplyScalar(slope)
  // From outside of the sphere a ray still ends on its far side. Only the direction to the camera counts.
  u.uWallEye.value.setFromMatrixPosition(camera.matrixWorld).sub(center).divideScalar(radius)

  const framing = shotFraming(base, camera.aspect)
  eye.set(...resolveCamera({ ...base.camera, shake: 0 }, framing.anchor, framing.radius, camera.aspect).position)
  middle.copy(eye).sub(center).normalize()
  right.set(0, 1, 0).cross(middle)
  if (right.lengthSq() < 1e-4) right.set(1, 0, 0)
  right.normalize()
  up.crossVectors(middle, right)
  middle.multiplyScalar(-WALL).addScaledVector(right, pool.x + LEAN * key.dot(right)).addScaledVector(up, pool.y)
  u.uSpot.value.set(middle.x, middle.y, middle.z, u.uSpot.value.w)
  u.uSpotAcross.value.set(right.x / pool.width, right.y / pool.width, right.z / pool.width, u.uSpotAcross.value.w)
  u.uSpotUp.value.set(up.x / pool.height, up.y / pool.height, up.z / pool.height, pool.edge ?? 1.5)
}

/** What a coloured shade takes away: more of the other colours, at the same brightness. */
function shadeOf(color: THREE.ColorRepresentation, out: THREE.Color) {
  out.set(color)
  const { r, g, b } = out
  const k = 0.2126 * r + 0.7152 * g + 0.0722 * b
  out.setRGB(2 - r / k, 2 - g / k, 2 - b / k)
}
