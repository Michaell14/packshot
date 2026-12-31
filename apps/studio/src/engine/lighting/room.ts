import type { Shot, StageSet } from '@packshot/core'
import * as THREE from 'three'
import { Fullscreen, makeTarget } from '../pipeline/fullscreen'
import type { GroundShadow } from './ground-shadow'
import type { RoomOptions } from './studio'

/**
 * The room as the devices see it.
 *
 * A rig is built from neutral walls and lamps. This swaps the walls for the
 * place in the picture: the backdrop behind, the ground below with the shadow
 * that lies on it. Lamps stay as they are, so a red room turns the edges of a
 * silver phone red without changing the exposure.
 *
 * The colours are kept in one tiny picture of all directions, which costs a
 * single lookup and is only drawn again when backdrop or set change.
 */

const SIZE = 32
const SHADE_SIZE = 256
/** Radiance of a white backdrop or floor as the devices see it, at least. Dark rigs still show their set. */
const LEVEL = 0.3

export const roomUniforms = {
  uRoomMap: { value: null as THREE.Texture | null },
  /** World to the camera's own compass: right, up, towards the camera. */
  uRoomFrame: { value: new THREE.Matrix3() },
  /** Neutral walls of the rig. */
  uRoomTop: { value: new THREE.Color() },
  uRoomHorizon: { value: new THREE.Color() },
  uRoomBottom: { value: new THREE.Color() },
  /** x: how quickly the horizon gives way to ceiling and floor, y: brightness of a white set, z: amount. */
  uRoomMix: { value: new THREE.Vector3(1, 0, 0) },
  uShadeMap: { value: null as THREE.Texture | null },
  /** xy: centre on the ground, z: half extent, w: height. */
  uShadeArea: { value: new THREE.Vector4(0, 0, 1, 0) },
  uShadeAmount: { value: new THREE.Vector2() },
}

export const ROOM_PARS = /* glsl */ `
uniform sampler2D uRoomMap;
uniform mat3 uRoomFrame;
uniform vec3 uRoomTop, uRoomHorizon, uRoomBottom, uRoomMix;
uniform sampler2D uShadeMap;
uniform vec4 uShadeArea;
uniform vec2 uShadeAmount;

/**
 * Where a ray meets the ground. x: light there, 1 on open ground, y: how far
 * away that is, in widths of the shadow. \`spread\` is the slope of the cone.
 */
vec2 groundSeen(vec3 from, vec3 ray, float spread) {
  float down = -ray.y;
  if (down < 0.02) return vec2(1.0, 9.0);
  float reach = max(from.y - uShadeArea.w, 0.0) / down;
  vec2 uv = (from.xz + ray.xz * reach - uShadeArea.xy) / uShadeArea.z * 0.5 + 0.5;
  vec2 edge = smoothstep(vec2(0.0), vec2(0.06), uv) * smoothstep(vec2(0.0), vec2(0.06), 1.0 - uv);
  float lod = log2(1.0 + (0.01 + reach * spread) / uShadeArea.z * ${(SHADE_SIZE / 2).toFixed(1)});
  vec2 open = 1.0 - textureLod(uShadeMap, uv, min(lod, 6.0)).rg * uShadeAmount * edge.x * edge.y;
  return vec2(mix(1.0, mix(0.3, 1.25, open.x) * open.y, smoothstep(0.02, 0.25, down)), length(ray.xz) * reach / uShadeArea.z);
}

/**
 * Trades the neutral wall in \`seen\` for what stands there in the picture.
 * \`ray\` is a direction in the world, \`wide\` 0 for a mirror and 1 for diffuse
 * light, \`ground\` comes from \`groundSeen\`.
 */
vec3 inRoom(vec3 seen, vec3 ray, float wide, vec2 ground) {
  vec3 v = uRoomFrame * ray;
  vec2 uv = 0.5 + 0.25 * v.xy * sqrt(2.0 / max(1.0 - v.z, 0.01));
  vec4 place = textureLod(uRoomMap, uv, log2(1.0 + 5.0 * wide)) * uRoomMix.z;
  // Towards the camera the set ends after a few steps and the neutral studio begins.
  place *= 1.0 - smoothstep(-0.1, 0.5, v.z) * smoothstep(0.1, 0.8, ground.y);
  float height = (envMapRotation * ray).y;
  vec3 wall = mix(uRoomHorizon, height > 0.0 ? uRoomTop : uRoomBottom, pow(abs(height), uRoomMix.x) * (1.0 - 0.4 * wide));
  // What a flag hides stays hidden.
  float there = min(1.0, dot(seen, vec3(1.0)) / max(dot(wall, vec3(1.0)), 1e-4));
  vec3 now = place.rgb * uRoomMix.y + wall * (1.0 - place.a);
  return max(seen + there * (now * mix(1.0, ground.x, uRoomMix.z) - wall), 0.0);
}
`

/** Average colour of surfaces that bring their own, in linear light. The set colour only tints them. Last: how clear they are. */
const NATURAL: Record<string, [r: number, g: number, b: number, clear?: number]> = {
  'marble-white': [0.755, 0.755, 0.751],
  'marble-dark': [0.02, 0.02, 0.02],
  oak: [0.5, 0.3, 0.16],
  walnut: [0.16, 0.08, 0.045],
  slate: [0.09, 0.09, 0.095],
  aluminium: [0.6, 0.605, 0.61],
  terrazzo: [0.706, 0.671, 0.634],
  acrylic: [0.006, 0.006, 0.007, 0.72],
  glass: [0.74, 0.8, 0.785],
  rock: [0.2, 0.17, 0.14],
  dunes: [0.6, 0.43, 0.29],
  water: [0.01, 0.0135, 0.0155],
}
/** How far some of them follow the set colour, as in the surface itself. The others follow it all the way. */
const FOLLOWS: Record<string, number> = {
  'marble-white': 0.5,
  'marble-dark': 0.5,
  oak: 0.12,
  walnut: 0.12,
  rock: 0.5,
  dunes: 0.2,
}
const NEUTRAL = new THREE.Color('#e6e6e4')

/** Holds a colour back until it is `share` of the way between white and itself, in brightness as in hue. */
export function stain(c: THREE.Color, share: number) {
  const light = Math.max(0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b, 1e-3)
  const part = (v: number) =>
    light ** share * THREE.MathUtils.clamp((Math.max(v, 1e-4) / light) ** share, 1 - share, 1 + share)
  c.setRGB(part(c.r), part(c.g), part(c.b))
}

/** Colour of what the devices stand on. Alpha is 0 where that is the backdrop itself. */
function ground({ id, surface, color }: StageSet, out: THREE.Vector4): THREE.Vector4 {
  if (id === 'none') return out.set(0, 0, 0, 0)
  paint.set(color)
  const kind = id === 'water' || (surface === 'matte' && NATURAL[id]) ? id : surface
  const own = NATURAL[kind]
  const pale = Math.min(paint.r / NEUTRAL.r, paint.g / NEUTRAL.g, paint.b / NEUTRAL.b, 1)
  if (own) {
    paint.setRGB(paint.r / NEUTRAL.r, paint.g / NEUTRAL.g, paint.b / NEUTRAL.b)
    if (FOLLOWS[kind]) stain(paint, FOLLOWS[kind])
    paint.setRGB(paint.r * own[0], paint.g * own[1], paint.b * own[2])
  }
  return out.set(paint.r, paint.g, paint.b, 1 - (own?.[3] ?? 0) * pale)
}
const paint = new THREE.Color()

/**
 * All directions on one disc: straight behind the devices in the middle, the
 * camera on the rim. Premultiplied by how much of that direction is in the
 * picture, because the studio behind the camera is neutral.
 */
const PAINT = /* glsl */ `
uniform sampler2D tBackdrop;
uniform vec4 uGround;

vec4 backdrop(vec2 at) {
  vec4 sum = vec4(0.0);
  for (int y = 0; y < 4; y++)
    for (int x = 0; x < 4; x++) {
      vec2 o = (vec2(x, y) - 1.5) * vec2(0.055, 0.05);
      // Film needs more than white to show white. A wall never gets brighter than its paint.
      sum += min(textureLod(tBackdrop, clamp(at + o, 0.02, 0.98), 0.0), 1.2);
    }
  return sum / 16.0;
}
/** Eyes and cameras adapt: dark and strongly coloured rooms count for more than their share of light. */
vec3 adapted(vec3 c) {
  float light = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return c / 0.84 * pow((light + 0.02) / 0.86, -0.35);
}

void main() {
  vec2 q = (vUv - 0.5) * 4.0;
  float r = min(dot(q, q), 3.99);
  vec3 v = vec3(q * sqrt(1.0 - r * 0.25), r * 0.5 - 1.0);
  vec4 behind = backdrop(0.5 + 0.5 * v.xy);
  vec4 below = mix(backdrop(vec2(0.5 + 0.5 * v.x, 0.1)), uGround, uGround.a);
  float down = 1.0 - smoothstep(-0.22, 0.02, v.y);
  float back = 1.0 - smoothstep(-0.45, 0.55, v.z);
  vec4 c = mix(behind * mix(0.3, 1.0, back), below, down);
  outColor = vec4(adapted(c.rgb / max(c.a, 1e-4)) * c.a, c.a);
}`

const SHRINK = /* glsl */ `
uniform sampler2D tInput;
void main() { outColor = texture(tInput, vUv); }`

const mipmapped = {
  generateMipmaps: true,
  minFilter: THREE.LinearMipmapLinearFilter,
} as const

/** Keeps the picture of the room and the shade on its ground up to date. */
export class Room {
  private colors = makeTarget(SIZE, SIZE, mipmapped)
  private shade = makeTarget(SHADE_SIZE, SHADE_SIZE, { ...mipmapped, type: THREE.UnsignedByteType })
  private painted = ''
  private shaded = ''
  private paint = new Fullscreen(PAINT, {
    tBackdrop: { value: null as THREE.Texture | null },
    uGround: { value: new THREE.Vector4() },
  })
  private shrink = new Fullscreen(SHRINK, { tInput: { value: null as THREE.Texture | null } })

  /** Takes in the backdrop. `key` tells one picture from the next. */
  look(renderer: THREE.WebGLRenderer, backdrop: THREE.Texture, key: string, { set }: Shot) {
    roomUniforms.uRoomMap.value = this.colors.texture
    const now = `${key}|${set.id}|${set.surface}|${set.color}`
    if (now === this.painted) return
    this.painted = now
    this.paint.uniforms.tBackdrop.value = backdrop
    ground(set, this.paint.uniforms.uGround.value)
    this.paint.render(renderer, this.colors)
  }

  /** Takes in the ground under the devices and turns the room with the camera. */
  stand(renderer: THREE.WebGLRenderer, shadow: GroundShadow, height: number, camera: THREE.Camera) {
    const { uShadowMap, uShadowArea, uShadowAmount } = shadow.uniforms
    const { x, y, z } = uShadowArea.value
    roomUniforms.uShadeArea.value.set(x, y, z, height)
    roomUniforms.uShadeAmount.value.copy(uShadowAmount.value).multiplyScalar(shadow.samples ? 1 : 0)
    roomUniforms.uShadeMap.value = this.shade.texture
    toward.setFromMatrixColumn(camera.matrixWorld, 2)
    right.setFromMatrixColumn(camera.matrixWorld, 0)
    const yaw = Math.hypot(toward.x, toward.z) > 0.05 ? Math.atan2(toward.x, toward.z) : Math.atan2(-right.z, right.x)
    const c = Math.cos(yaw)
    const s = Math.sin(yaw)
    roomUniforms.uRoomFrame.value.set(c, 0, -s, 0, 1, 0, s, 0, c)
    const now = `${uShadowMap.value?.id}|${shadow.samples}|${x}|${y}|${z}`
    if (now === this.shaded || !shadow.samples) return
    this.shaded = now
    this.shrink.uniforms.tInput.value = uShadowMap.value
    this.shrink.render(renderer, this.shade)
  }

  dispose() {
    for (const o of [this.colors, this.shade, this.paint, this.shrink]) o.dispose()
  }
}
const toward = new THREE.Vector3()
const right = new THREE.Vector3()

/** Tells which part of the light is the neutral walls of a rig, turned up to `brightness`. */
export function setWalls(o: RoomOptions, brightness: number, amount: number) {
  const { uRoomTop, uRoomHorizon, uRoomBottom, uRoomMix } = roomUniforms
  uRoomTop.value.set(o.topColor ?? '#ffffff').multiplyScalar(o.top * brightness)
  uRoomHorizon.value.set(o.horizonColor ?? '#ffffff').multiplyScalar(o.horizon * brightness)
  uRoomBottom.value.set(o.bottomColor ?? '#ffffff').multiplyScalar(o.bottom * brightness)
  uRoomMix.value.set(o.blend ?? 0.7, Math.max(LEVEL, o.bottom) * brightness, amount)
}
