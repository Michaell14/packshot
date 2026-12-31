import type { ScreenSettings } from '@packshot/core'
import * as THREE from 'three'
import type { ScreenRegion, ScreenSlot } from '../contracts'
import { PICTURE_AT, type ScreenUniforms } from '../materials'
import type { MediaEntry } from '../media/media'
import { Fullscreen } from '../pipeline/fullscreen'
import { screenRegion } from '../screens'
import { allDevices, depthTarget, drawCasters, projector } from './casters'

/**
 * Light that screens throw on their surroundings.
 *
 * Every lit screen is a rectangular lamp showing a small, mipmapped copy of
 * its own picture. Surfaces get the exact form factor of the rectangle as
 * diffuse light, and a cone-traced reflection of the picture that blurs with
 * roughness and distance. A satin laptop deck mirrors the interface as a soft
 * smear of its real colours, at a fraction of the cost of area light tables.
 *
 * A folded display is two lamps, one on each half. A depth map seen from every
 * lamp keeps its light out of ports, gaps and the far side of other devices.
 *
 * Unlit ground shaders can paste `GLOW_PARS`, add `glowUniforms` and add
 * `screenGlow(worldPosition, worldNormal)` times their albedo.
 */

const MAX_SCREENS = 4
const SIZE = 64
/** Edge of the depth map of one lamp. All of them share an atlas, two to a row. */
const VIEW = 512
/** How far to the side a lamp sees, as a slope. What lies beyond counts as lit. */
const WIDE = 3
const NEAR = 0.012
const FAR = 40
/** Cosine between the halves of a display from which it still passes as flat. */
const FLAT = 0.9998

const vectors = () => Array.from({ length: MAX_SCREENS }, () => new THREE.Vector4())

export const glowUniforms = {
  uGlowCount: { value: 0 },
  uGlowMap: { value: null as THREE.Texture | null },
  /** xyz: centre of the screen, w: strength. */
  uGlowCenter: { value: vectors() },
  /** xyz: unit axis, w: half size along it. */
  uGlowRight: { value: vectors() },
  uGlowUp: { value: vectors() },
  uGlowDepth: { value: null as THREE.Texture | null },
  /** xyz: spot on the lamp that the depth map is seen from, w: blur of that map. */
  uGlowEye: { value: vectors() },
}

export const GLOW_PARS = /* glsl */ `
#ifndef GLOW_PARS
#define GLOW_PARS
uniform int uGlowCount;
uniform sampler2DArray uGlowMap;
uniform vec4 uGlowCenter[${MAX_SCREENS}];
uniform vec4 uGlowRight[${MAX_SCREENS}];
uniform vec4 uGlowUp[${MAX_SCREENS}];
uniform highp sampler2D uGlowDepth;
uniform vec4 uGlowEye[${MAX_SCREENS}];

/** Share of the light of lamp \`i\` that finds its way to a surface. */
float glowReaches(int i, vec3 position, vec3 normal) {
  vec3 u = uGlowRight[i].xyz, v = uGlowUp[i].xyz, n = cross(u, v);
  vec3 d = position + normal * 0.004 - uGlowEye[i].xyz;
  float ahead = dot(d, n);
  if (ahead <= ${NEAR.toFixed(3)}) return 1.0;
  vec2 at = vec2(dot(d, u), dot(d, v)) / (ahead * ${WIDE.toFixed(1)});
  float side = max(abs(at.x), abs(at.y));
  if (side > 0.98) return 1.0;
  float plane = dot(d, normal);
  float turn = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec2 o = vec2(cos(turn), sin(turn)) * uGlowEye[i].w;
  ivec2 tile = ivec2(i & 1, i >> 1) * ${VIEW};
  float lit = 0.0;
  for (int k = 0; k < 4; k++) {
    ivec2 texel = clamp(ivec2(((at + o * (0.4 + 0.2 * float(k))) * 0.5 + 0.5) * ${VIEW}.0), 0, ${VIEW - 1});
    vec2 way = ((vec2(texel) + 0.5) / ${VIEW / 2}.0 - 1.0) * ${WIDE.toFixed(1)};
    float depth = texelFetch(uGlowDepth, tile + texel, 0).r;
    float seen = ${(NEAR * FAR).toFixed(3)} / (${FAR.toFixed(1)} - depth * ${(FAR - NEAR).toFixed(3)});
    // Where a ray through the middle of the texel meets the plane of the surface, so it never shades itself.
    float slope = dot(normal, u * way.x + v * way.y + n);
    float own = slope < -0.02 && plane < 0.0 ? clamp(plane / slope, ahead * 0.6, ahead * 1.6) : ahead;
    lit += step(own * 0.985 - 0.01, seen);
    o = vec2(-o.y, o.x);
  }
  return mix(lit * 0.25, 1.0, smoothstep(0.85, 0.98, side));
}

vec3 glowPicture(int i, vec2 q, float lod) {
  return textureLod(uGlowMap, vec3(clamp(q, -1.0, 1.0) * 0.5 + 0.5, float(i)), lod).rgb;
}
vec3 glowEdge(vec3 a, vec3 b) {
  float c = clamp(dot(a, b), -0.9999, 0.9999);
  return cross(a, b) * (acos(c) / sqrt(1.0 - c * c));
}

/** Light arriving at a point from all screens, divided by pi: multiply by albedo. */
vec3 screenGlow(vec3 position, vec3 normal) {
  vec3 light = vec3(0.0);
  for (int i = 0; i < uGlowCount; i++) {
    vec3 u = uGlowRight[i].xyz, v = uGlowUp[i].xyz;
    vec3 hu = u * uGlowRight[i].w, hv = v * uGlowUp[i].w;
    vec3 to = uGlowCenter[i].xyz - position;
    float ahead = -dot(to, cross(u, v));
    if (ahead <= 0.0) continue;
    vec3 a = normalize(to - hu - hv), b = normalize(to - hu + hv);
    vec3 c = normalize(to + hu + hv), d = normalize(to + hu - hv);
    vec3 f = (glowEdge(a, b) + glowEdge(b, c) + glowEdge(c, d) + glowEdge(d, a)) / 6.2831853;
    float l = length(f);
    float form = max((l * l + dot(f, normal)) / (l + 1.0), 0.0);
    // Nearby surfaces see the colour next to them, distant ones the average.
    vec2 q = -vec2(dot(to, u), dot(to, v)) / vec2(uGlowRight[i].w, uGlowUp[i].w);
    float lod = clamp(3.6 + 2.4 * ahead / uGlowUp[i].w, 0.0, 6.0);
    if (form <= 0.0005) continue;
    form *= glowReaches(i, position, normal);
    light += glowPicture(i, q * 0.8, lod) * (form * uGlowCenter[i].w);
  }
  return light;
}

/** Picture of the screens in a surface of the given roughness, looking along \`ray\`. */
vec3 screenReflection(vec3 position, vec3 ray, float roughness) {
  vec3 light = vec3(0.0);
  float cone = 0.012 + roughness * roughness * 2.0;
  for (int i = 0; i < uGlowCount; i++) {
    vec3 u = uGlowRight[i].xyz, v = uGlowUp[i].xyz;
    vec3 n = cross(u, v);
    vec3 from = position - uGlowCenter[i].xyz;
    float ahead = dot(from, n);
    float facing = -dot(ray, n);
    if (ahead <= 0.0 || facing <= 0.0) continue;
    float reach = ahead / max(facing, 0.02);
    vec3 hit = from + ray * reach;
    vec2 size = vec2(uGlowRight[i].w, uGlowUp[i].w);
    vec2 q = vec2(dot(hit, u), dot(hit, v)) / size;
    vec2 blur = max(vec2(cone * reach) / size, 1e-3);
    // Share of the cone that lands on the screen, per axis.
    vec2 cover = clamp((min(vec2(1.0), q + blur) - max(vec2(-1.0), q - blur)) / (2.0 * blur), 0.0, 1.0);
    cover = cover * cover * (3.0 - 2.0 * cover);
    if (cover.x * cover.y <= 0.001) continue;
    float lod = clamp(log2(max(blur.x, blur.y) * ${SIZE / 2}.0), 0.0, 5.0);
    float share = cover.x * cover.y * smoothstep(0.0, 0.08, facing) * glowReaches(i, position, ray);
    light += glowPicture(i, q, lod) * (share * uGlowCenter[i].w);
  }
  return light;
}
#endif
`

/** Redraws a part of a screen at thumbnail size, with the same framing as the real one. */
const MINIATURE = /* glsl */ `
uniform sampler2D uMap; uniform float uHasMap; uniform vec3 uFill; uniform vec4 uPart;
${PICTURE_AT}
void main() {
  float there;
  vec4 c = texture(uMap, pictureAt(vec2(vUv.x, 1.0 - vUv.y) * uPart.zw + uPart.xy, there));
  outColor = vec4(mix(uFill, c.rgb, c.a * there * uHasMap), 1.0);
}`

/** x, y, width and height of a part of the picture, from its top left. */
type Part = readonly [number, number, number, number]

const WHOLE: Part = [0, 0, 1, 1]
const HALVES: readonly (readonly [Part, Part])[] = [
  [
    [0, 0, 1, 0.5],
    [0, 0.5, 1, 0.5],
  ],
  [
    [0, 0, 0.5, 1],
    [0.5, 0, 0.5, 1],
  ],
]

interface Lamp {
  slot: ScreenSlot
  strength: number
  screen: ScreenUniforms
  entry?: MediaEntry
  part: Part
  /** Where a half of a folded display is. */
  region?: ScreenRegion
}

/** Halves of a display that is folded right now, and how much of their light gets out. */
interface Fold {
  halves: { part: Part; region: ScreenRegion }[]
  open: number
}

const luma = (c: THREE.Color) => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722

/** Displays that bend move their vertices, and say so by the way their buffer is used. */
const bends = ({ mesh }: ScreenSlot) =>
  (mesh.geometry.getAttribute('position') as THREE.BufferAttribute).usage === THREE.DynamicDrawUsage

/** Collects the lit screens of one stage and keeps their miniatures fresh. */
export class ScreenGlow {
  private lamps: Lamp[] = []
  private folds = new Map<ScreenSlot, Fold | null>()
  private pictures: THREE.WebGLArrayRenderTarget | null = null
  private drawn: string[] = []
  private views: THREE.WebGLRenderTarget | null = null
  /** What each depth map was drawn for. */
  private seen: string[] = []
  private pass = new Fullscreen(MINIATURE, {
    uMap: { value: null as THREE.Texture | null },
    uHasMap: { value: 0 },
    uFrame: { value: new THREE.Vector4() },
    uCrop: { value: new THREE.Vector4() },
    uHold: { value: new THREE.Vector4() },
    uPane: { value: new THREE.Vector4() },
    uFill: { value: new THREE.Color() },
    uPart: { value: new THREE.Vector4() },
  })
  private caster = projector(
    {
      uEye: { value: new THREE.Vector3() },
      uRight: { value: new THREE.Vector3() },
      uUp: { value: new THREE.Vector3() },
    },
    'uniform vec3 uEye; uniform vec3 uRight; uniform vec3 uUp;',
    `vec3 d = p.xyz - uEye;
  float ahead = dot(d, cross(uRight, uUp));
  gl_Position = vec4(
    vec2(dot(d, uRight), dot(d, uUp)) / ${WIDE.toFixed(1)},
    (ahead * ${(FAR + NEAR).toFixed(3)} - ${(2 * FAR * NEAR).toFixed(3)}) / ${(FAR - NEAR).toFixed(3)},
    ahead
  );`,
    'void main() { gl_FragColor = vec4(1.0); }',
  )

  begin() {
    this.lamps.length = 0
  }

  add(slot: ScreenSlot, s: ScreenSettings, screen: ScreenUniforms, entry?: MediaEntry) {
    const strength = s.glow * s.brightness
    const lit = luma(entry?.ready ? entry.average : screen.uFill.value)
    if (strength * lit < 0.004) return
    this.lamps.push({ slot, strength, screen, entry, part: WHOLE })
  }

  /** Call when a device moved, before `update`. */
  forget() {
    this.folds.clear()
    this.seen.length = 0
  }

  /** Uploads lamp positions and pictures. World matrices must be current. */
  update(renderer: THREE.WebGLRenderer) {
    const lamps = (this.lamps = this.lamps.flatMap((lamp) => this.unfold(lamp)))
    if (lamps.length > MAX_SCREENS) {
      const power = ({ slot, strength, part }: Lamp) => strength * slot.width * slot.height * part[2] * part[3]
      lamps.sort((a, b) => power(b) - power(a)).length = MAX_SCREENS
    }
    glowUniforms.uGlowCount.value = lamps.length
    if (!lamps.length) return
    this.pictures ??= new THREE.WebGLArrayRenderTarget(SIZE, SIZE, MAX_SCREENS, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
    })
    glowUniforms.uGlowMap.value = this.pictures.texture
    lamps.forEach((lamp, i) => {
      place(lamp, i)
      this.redraw(renderer, this.pictures!, lamp, i)
    })
  }

  private unfold(lamp: Lamp): Lamp | Lamp[] {
    const { slot, screen } = lamp
    if (!bends(slot)) return lamp
    let fold = this.folds.get(slot)
    if (fold === undefined) this.folds.set(slot, (fold = foldOf(slot, screen.uTurned.value > 0)))
    if (!fold) return lamp
    const strength = lamp.strength * fold.open
    return strength < 0.01 ? [] : fold.halves.map((half) => ({ ...lamp, ...half, strength }))
  }

  private redraw(renderer: THREE.WebGLRenderer, target: THREE.WebGLArrayRenderTarget, lamp: Lamp, layer: number) {
    const { uMap, uHasMap, uFrame, uCrop, uHold, uPane, uFill } = lamp.screen
    const f = uFrame.value
    const c = uCrop.value
    const h = uHold.value
    const p = uPane.value
    const picture = uHasMap.value ? `${uMap.value?.id},${uMap.value?.version},${lamp.entry?.video?.currentTime ?? 0}` : ''
    const key = `${picture}|${f.x},${f.y},${f.z},${f.w}|${c.x},${c.y},${c.z},${c.w}|${h.x},${h.y},${h.z},${h.w}|${p.x},${p.z},${p.w}|${uFill.value.getHex()}|${lamp.part}`
    if (this.drawn[layer] === key) return
    this.drawn[layer] = key
    const u = this.pass.uniforms
    u.uMap.value = uMap.value
    u.uHasMap.value = uHasMap.value
    u.uFrame.value.copy(f)
    u.uCrop.value.copy(c)
    u.uHold.value.copy(h)
    u.uPane.value.copy(p)
    u.uFill.value.copy(uFill.value)
    u.uPart.value.set(...lamp.part)
    renderer.setRenderTarget(target, layer)
    this.pass.render(renderer)
    renderer.setRenderTarget(null)
  }

  /**
   * Draws what every lamp sees of the devices in `scene`, right before it is
   * rendered. A realtime frame looks from the middle of the lamp. Sub-samples
   * each pick another spot, which adds up to the soft shadows of a lamp with a size.
   */
  look(renderer: THREE.WebGLRenderer, scene: THREE.Scene, sample: number | null) {
    const spot = (step: number) => (sample === null ? 0 : ((0.5 + sample * step) % 1) * 1.8 - 0.9)
    const x = spot(0.7548776662)
    const y = spot(0.569840291)
    const blur = sample === null ? 0.03 : 0.008
    const { uGlowCenter, uGlowRight, uGlowUp, uGlowEye, uGlowDepth } = glowUniforms
    const { uEye, uRight, uUp } = this.caster.uniforms
    if (!this.lamps.length) return
    const target = (this.views ??= depthTarget(VIEW * 2, (VIEW * MAX_SCREENS) / 2, THREE.UnsignedIntType))
    target.scissorTest = true
    uGlowDepth.value = target.depthTexture
    const before = renderer.getRenderTarget()
    for (let i = 0; i < this.lamps.length; i++) {
      const { x: cx, y: cy, z: cz } = uGlowCenter.value[i]
      const right = uGlowRight.value[i]
      const up = uGlowUp.value[i]
      uRight.value.set(right.x, right.y, right.z)
      uUp.value.set(up.x, up.y, up.z)
      uEye.value.set(cx, cy, cz).addScaledVector(uRight.value, x * right.w).addScaledVector(uUp.value, y * up.w)
      const { x: ex, y: ey, z: ez } = uEye.value
      uGlowEye.value[i].set(ex, ey, ez, blur)
      const key = `${ex},${ey},${ez},${right.x},${right.y},${right.z},${up.x},${up.y},${up.z}`
      if (this.seen[i] === key) continue
      this.seen[i] = key
      target.viewport.set((i & 1) * VIEW, (i >> 1) * VIEW, VIEW, VIEW)
      target.scissor.copy(target.viewport)
      renderer.setRenderTarget(target)
      renderer.clear()
      drawCasters(renderer, scene, allDevices, this.caster)
    }
    renderer.setRenderTarget(before)
  }

  dispose() {
    this.pictures?.dispose()
    this.views?.depthTexture?.dispose()
    this.views?.dispose()
    this.pass.dispose()
    this.caster.dispose()
  }
}

const x = new THREE.Vector3()
const y = new THREE.Vector3()
const z = new THREE.Vector3()
const side = new THREE.Vector4()

/** The two halves of a display across its fold, or null while it lies flat. */
function foldOf(slot: ScreenSlot, turned: boolean): Fold | null {
  let fold: Fold | null = null
  let least = FLAT
  for (const parts of HALVES) {
    const [a, b] = parts.map((part) => ({ part, region: screenRegion(slot, turned, ...part) }))
    const together = x.set(...a.region.normal).dot(y.set(...b.region.normal))
    if (together >= least) continue
    least = together
    // Two sheets that face each other at an angle keep the rest of their light between them.
    fold = { halves: [a, b], open: Math.sqrt(Math.max(0, (1 + together) / 2)) }
  }
  return fold
}

function place({ slot, strength, screen, region }: Lamp, i: number) {
  const center = glowUniforms.uGlowCenter.value[i]
  const right = glowUniforms.uGlowRight.value[i]
  const up = glowUniforms.uGlowUp.value[i]
  if (region) {
    x.crossVectors(y.set(...region.up), z.set(...region.normal))
    right.set(x.x, x.y, x.z, region.width / 2)
    up.set(y.x, y.y, y.z, region.height / 2)
    center.set(...region.center, strength)
    return
  }
  const { mesh, width, height } = slot
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
  mesh.matrixWorld.extractBasis(x, y, z)
  const scale = x.length()
  right.set(x.x / scale, x.y / scale, x.z / scale, (width / 2) * scale)
  up.set(y.x / scale, y.y / scale, y.z / scale, (height / 2) * scale)
  if (screen.uTurned.value) {
    // The axes of the lamp are those of its picture.
    side.copy(right)
    right.set(-up.x, -up.y, -up.z, up.w)
    up.copy(side)
  }
  x.setFromMatrixPosition(mesh.matrixWorld).addScaledVector(z, mesh.geometry.boundingBox!.max.z)
  center.set(x.x, x.y, x.z, strength)
}
