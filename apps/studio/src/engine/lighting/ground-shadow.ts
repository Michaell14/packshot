import * as THREE from 'three'
import { Fullscreen, atRest, makeTarget } from '../pipeline/fullscreen'
import { halton } from '../pipeline/sampling'
import { allDevices, drawCasters, projector } from './casters'
import { CONTACT_PARS, Contact, type Standing } from './contact'
import { keySpread } from './lighting'

/**
 * Ground shadows as physics, not a blurred blob.
 *
 * Casters are flattened onto the ground along many light directions and
 * averaged: one set of directions covers the key light's area (soft shadow
 * with contact hardening), another the whole sky (ambient occlusion). The
 * result lives in ground space, so it is independent of the camera. Orbiting
 * is free and the shadow never swims.
 *
 * Each direction stands for a small patch of light and not for a point. Its
 * shadow is blurred as far as that patch would spread it, which grows with the
 * height of whatever is in the way. So a dozen directions already look like a
 * soft shadow instead of a dozen hard ones.
 *
 * Red: key light blocked. Green: sky blocked.
 */

/** Edge of the map in texels while things move, and once they rest. */
const COARSE = 512
const FINE = 1024
/** Lowest directions of the sky, as a sine from straight up. */
const HORIZON = 0.97
/** Lowest sun, as a sine. Below it a shadow would never end. */
const LOWEST = 0.12
/** How far the shade of the sky and of the key light reach, in heights of the subject. */
const SKY_REACH = 1.9
const KEY_REACH = 5
/** Where the directions begin in their sequences: the first eight, which is all that a moving device gets, are very even. */
const FIRST_KEY = 259
const FIRST_SKY = 351

/**
 * Rounds to what a half float holds exactly up to 1, so that a sum of many
 * small numbers loses nothing. Which way it rounds changes from one direction
 * to the next.
 */
const ROUND = /* glsl */ `
uniform float uTurn;
float rounded(float v) {
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + uTurn);
  return floor(v * 2048.0 + grain) / 2048.0;
}`

const ADD = /* glsl */ `
/** x: light blocked, y: how close to the ground the blocker is, 1 touches it. */
uniform sampler2D tMask;
uniform float uWeight;
/** Width in texels of the blur for a blocker at full height. */
uniform float uSpread;
uniform vec2 uShift;
${ROUND}
vec2 look(float width) {
  float lod = log2(max(width, 1.0));
  // The coarse grids of the mip chain lie elsewhere for every direction, or they would show.
  return textureLod(tMask, vUv + uShift * exp2(lod) / vec2(textureSize(tMask, 0)), lod).rg;
}
float blocked() {
  float width = uSpread;
  for (int i = 0; i < 2; i++) {
    vec2 m = look(width);
    if (m.x <= 0.0) return 0.0;
    width = uSpread * (1.0 - m.y / m.x);
  }
  return look(width).x;
}
void main() {
  outColor = vec4(rounded(blocked() * uWeight), 0.0, 0.0, 1.0);
}`

/** Goes on with a sum in one of another size. */
const CARRY = /* glsl */ `
uniform sampler2D tFrom;
uniform float uWeight;
${ROUND}
void main() {
  outColor = vec4(rounded(texture(tFrom, vUv).r * uWeight), 0.0, 0.0, 1.0);
}`

const MEAN = /* glsl */ `
uniform sampler2D tKey;
uniform sampler2D tSky;
uniform float uWeight;
void main() {
  outColor = vec4(vec2(texture(tKey, vUv).r, texture(tSky, vUv).r) * uWeight, 0.0, 1.0);
}`

/** What the shadow of one light is made with. Masks have four channels because some GPUs blend two of them slowly. */
const layer = (size: number) => ({
  size,
  mask: makeTarget(size, size, {
    type: THREE.UnsignedByteType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  }),
  sum: makeTarget(size, size, { type: THREE.HalfFloatType, format: THREE.RedFormat }),
})
type Layer = ReturnType<typeof layer>

/** Holds up to `most` directions. The sky's shadow is soft, so half the size is plenty for it. */
const layers = (size: number, most: number) => ({
  key: layer(size),
  sky: layer(size / 2),
  mean: makeTarget(size, size, { type: THREE.HalfFloatType, format: THREE.RGFormat }),
  weight: 1 / most,
})
type Layers = ReturnType<typeof layers>

export class GroundShadow {
  private contact = new Contact()
  /** Shared with every ground material. */
  readonly uniforms = {
    uShadowMap: { value: null as THREE.Texture | null },
    /** xy: centre on the ground, z: half extent. */
    uShadowArea: { value: new THREE.Vector3(0, 0, 1) },
    /** x: opacity of the key shadow, y: strength of occlusion and contact. */
    uShadowAmount: { value: new THREE.Vector2(0, 0) },
    uShadowColor: { value: new THREE.Color('#000000') },
    ...this.contact.uniforms,
  }
  /** Both sizes stay, because a target that changes its size is a new one. */
  private coarse = layers(COARSE, 32)
  private fine = layers(FINE, 128)
  /** The one of them that holds the shadow. */
  private shown = this.coarse
  private count = 0
  private turn = { value: 0 }
  private add = new Fullscreen(
    ADD,
    {
      tMask: { value: null as THREE.Texture | null },
      uWeight: { value: 1 },
      uSpread: { value: 0 },
      uShift: { value: new THREE.Vector2() },
      uTurn: this.turn,
    },
    { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor },
  )
  private carry = atRest(
    new Fullscreen(CARRY, {
      tFrom: { value: null as THREE.Texture | null },
      uWeight: { value: 1 },
      uTurn: this.turn,
    }),
  )
  private mean = new Fullscreen(MEAN, {
    tKey: { value: null as THREE.Texture | null },
    tSky: { value: null as THREE.Texture | null },
    uWeight: { value: 1 },
  })
  private caster = projector(
    {
      uLight: { value: new THREE.Vector3(0, 1, 0) },
      /** xy: centre on the ground, z: half extent, w: height of the ground. */
      uArea: { value: new THREE.Vector4() },
      uTop: { value: 1 },
    },
    'uniform vec3 uLight; uniform vec4 uArea; uniform float uTop; varying float vAbove;',
    `vAbove = p.y - uArea.w;
  gl_Position = vec4((p.xz - uLight.xz * (max(vAbove, 0.0) / uLight.y) - uArea.xy) / uArea.z, 0.5, 1.0);`,
    `void main() {
  if (vAbove < -0.002) discard;
  gl_FragColor = vec4(1.0, 1.0 - clamp(vAbove / uTop, 0.0, 0.996), 0.0, 1.0);
}`,
    {
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.MaxEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    },
  )
  private toward = new THREE.Vector3()
  private side = new THREE.Vector3()
  private up = new THREE.Vector3()
  private bounds = new THREE.Box3()
  private devices: readonly Standing[] = []
  private ground = 0
  private first = 0

  constructor() {
    this.uniforms.uShadowMap.value = this.shown.mean.texture
  }

  get samples() {
    return this.count
  }

  /** Half the side of the square on the ground that holds the shadow. */
  get extent() {
    return this.uniforms.uShadowArea.value.z
  }

  /** Starts over for `devices` within `bounds`, on the ground at `groundY`, in light that comes from `toward`. */
  reset(devices: readonly Standing[], bounds: THREE.Box3, groundY: number, toward: THREE.Vector3) {
    this.count = 0
    this.devices = devices
    this.bounds.copy(bounds)
    this.ground = groundY
    const { min, max } = bounds
    const height = Math.max(0.05, max.y - groundY)
    // A low sun throws a shadow several times as long as the device, and all of it to one side.
    const around = height * SKY_REACH + 0.2
    const long = 1.1 * height * Math.min(1 / Math.max(LOWEST, toward.y), KEY_REACH / Math.hypot(toward.x, toward.z, 1e-3))
    const span = (axis: 'x' | 'z') => {
      const from = min[axis] + Math.min(-around, -toward[axis] * long)
      const to = max[axis] + Math.max(around, -toward[axis] * long)
      return { middle: (from + to) / 2, half: (to - from) / 2 }
    }
    const { middle: x, half: halfX } = span('x')
    const { middle: z, half: halfZ } = span('z')
    const extent = Math.max(halfX, halfZ)
    this.uniforms.uShadowArea.value.set(x, z, extent)
    this.caster.uniforms.uArea.value.set(x, z, extent, groundY)
    this.caster.uniforms.uTop.value = height
  }

  /**
   * Adds `n` light directions for the devices in `scene`. A new shadow begins
   * at direction `first`: frames that are blended together show different
   * parts of the light and add up to all of it.
   */
  bake(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    light: { direction: THREE.Vector3; softness: number },
    n: number,
    first = 0,
  ) {
    if (this.count === 0) this.first = first
    // While things move every call starts over. The second one in a row is worth full detail.
    const next = this.count > 0 || n >= 32 ? this.fine : this.coarse
    if (this.count === 0 || this.shown !== next) {
      this.contact.render(renderer, this.devices, this.bounds, this.ground, next === this.fine)
      this.begin(renderer, next)
    }
    const { toward, side, up } = this
    const ray = this.caster.uniforms.uLight.value
    toward.copy(light.direction).normalize()
    toward.y = Math.max(LOWEST, toward.y)
    toward.normalize()
    side.set(0, 1, 0).cross(toward)
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0)
    side.normalize()
    up.crossVectors(toward, side)
    const spread = keySpread(light.softness)
    this.add.uniforms.uWeight.value = next.weight

    for (let i = 0; i < n; i++) {
      const k = this.first + ++this.count
      this.turn.value = (k * 0.618033989) % 1
      this.add.uniforms.uShift.value.set(halton(k, 5) - 0.5, halton(k, 7) - 0.5)
      // The more directions there are, the smaller the patch that each of them covers.
      const patch = 1 / Math.sqrt(Math.max(k, 6))
      // Key light: jitter across the source.
      const r = Math.sqrt(halton(k + FIRST_KEY, 2)) * spread
      const a = halton(k + FIRST_KEY, 3) * Math.PI * 2
      ray.copy(toward).addScaledVector(side, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r)
      ray.y = Math.max(0.1, ray.y)
      this.cast(renderer, scene, next.key, spread * patch)
      // Sky: cosine-weighted hemisphere, clipped near the horizon.
      // An additive sequence stays even at every count, where Halton pairs line up into streaks.
      const rs = Math.sqrt(((k + FIRST_SKY) * 0.7548776662) % 1) * HORIZON
      const as = (((k + FIRST_SKY) * 0.569840291) % 1) * Math.PI * 2
      ray.set(Math.cos(as) * rs, Math.sqrt(1 - rs * rs), Math.sin(as) * rs)
      this.cast(renderer, scene, next.sky, patch)
    }
    const { tKey, tSky, uWeight } = this.mean.uniforms
    tKey.value = next.key.sum.texture
    tSky.value = next.sky.sum.texture
    uWeight.value = 1 / (this.count * next.weight)
    this.mean.render(renderer, next.mean)
  }

  /** Shows the maps of `next` from now on, with all that the last ones hold. */
  private begin(renderer: THREE.WebGLRenderer, next: Layers) {
    const last = this.shown
    this.shown = next
    this.uniforms.uShadowMap.value = next.mean.texture
    for (const light of ['key', 'sky'] as const) {
      const { sum } = next[light]
      sum.scissorTest = false
      if (this.count) {
        this.carry.uniforms.tFrom.value = last[light].sum.texture
        this.carry.uniforms.uWeight.value = next.weight / last.weight
        this.carry.render(renderer, sum)
      } else {
        renderer.setRenderTarget(sum)
        renderer.setClearColor(0x000000, 0)
        renderer.clear()
      }
    }
  }

  /** Adds the shadow along the current ray. `patch` is the slope that its light spreads over. */
  private cast(renderer: THREE.WebGLRenderer, scene: THREE.Scene, { mask, sum, size }: Layer, patch: number) {
    const { uLight, uArea, uTop } = this.caster.uniforms
    const { x, y, z } = uLight.value
    renderer.setRenderTarget(mask)
    renderer.setClearColor(0x000000, 0)
    renderer.clear()
    drawCasters(renderer, scene, allDevices, this.caster, true)

    const texels = size / (2 * uArea.value.z)
    const blur = (2 * patch * uTop.value * texels) / y ** 1.5
    // Most of the map is out of reach of a single direction. A blur reads the next step of the mip chain at the most,
    // moved by half a texel of it.
    const margin = 3.5 * Math.max(blur, 1) + 1
    const { min, max } = this.bounds
    const span = (low: number, high: number, slope: number, middle: number): [number, number] => {
      const way = -slope * uTop.value
      const from = Math.floor((low + Math.min(0, way) - middle) * texels + size / 2 - margin)
      const to = Math.ceil((high + Math.max(0, way) - middle) * texels + size / 2 + margin)
      return [Math.max(0, from), Math.min(size, to)]
    }
    const [left, right] = span(min.x, max.x, x / y, uArea.value.x)
    const [near, far] = span(min.z, max.z, z / y, uArea.value.y)
    sum.scissorTest = true
    sum.scissor.set(left, near, right - left, far - near)
    this.add.uniforms.tMask.value = mask.texture
    this.add.uniforms.uSpread.value = blur
    this.add.render(renderer, sum)
  }

  /** Gives the memory back. The next bake starts from nothing. */
  free() {
    for (const { key, sky, mean } of [this.coarse, this.fine])
      for (const t of [key.mask, key.sum, sky.mask, sky.sum, mean]) t.dispose()
    this.contact.free()
    this.count = 0
  }

  dispose() {
    this.free()
    this.caster.dispose()
    for (const pass of [this.add, this.carry, this.mean]) pass.dispose()
    this.contact.dispose()
  }
}

export const GROUND_SHADOW_PARS = /* glsl */ `
uniform sampler2D uShadowMap;
uniform vec3 uShadowArea;
uniform vec2 uShadowAmount;
uniform vec3 uShadowColor;
${CONTACT_PARS}
/** x: key light visible, y: sky visible. */
vec2 groundLight(vec2 xz) {
  vec2 uv = (xz - uShadowArea.xy) / uShadowArea.z * 0.5 + 0.5;
  vec2 edge = smoothstep(vec2(0.0), vec2(0.04), uv) * smoothstep(vec2(0.0), vec2(0.04), 1.0 - uv);
  // A device also takes away what would come from the lamps around it, so its shade is deeper than that of a sky.
  return 1.0 - texture2D(uShadowMap, uv).rg * edge.x * edge.y * min(uShadowAmount * vec2(1.0, 1.4), 1.0);
}
/** Light that is left right next to what touches the ground, \`height\` above it. */
float touchLight(vec2 xz, float height) {
  // At its default the slider closes the last gap almost completely.
  return 1.0 - contactAt(xz, height) * min(1.0, uShadowAmount.y * 1.55);
}
/**
 * What a shadow leaves of a surface with colour \`own\`. Light that reaches the
 * shade has bounced off its surroundings, mostly the surface itself, so the
 * colour gets a little richer. A colour the person picked is used as it is.
 */
vec3 shadowTint(vec3 own, vec3 light) {
  if (uShadowColor != vec3(0.0)) return mix(uShadowColor, vec3(1.0), light);
  float most = max(own.r, max(own.g, own.b));
  return light * pow(max(own, 1e-3) / max(most, 1e-3), 0.4 * (1.0 - light));
}
`
