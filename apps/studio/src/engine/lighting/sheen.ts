import { type Shot, resolveCamera, shotFraming } from '@packshot/core'
import * as THREE from 'three'
import type { DeviceModel } from '../contracts'
import type { MaterialKit } from '../materials'
import { screenRegion } from '../screens'

/**
 * The card that glass looks at.
 *
 * Black glass shows nothing but its surroundings, so a product photographer
 * hangs a large graduated card exactly where the glass mirrors it into the
 * lens. This does the same. The place of each card follows from the resting
 * camera and the glass that faces it. Animated devices and cameras then move
 * past a card that stays where it is, and the sheen travels across the glass.
 *
 * While a person orbits, the card comes along but only most of the way, which
 * lets the reflection slide over the glass and never leaves it empty. Behind
 * one card hangs the next, so a fast turn does not run out of light either.
 *
 * Nobody lights a display that is on like one that is off. The card in front of
 * it is moved out until only its edge crosses a corner of the glass, and turned
 * down until black in the picture stays black.
 */

export interface Sheen {
  /**
   * fall: a wide box that dims towards one side. strip: a narrow light with a
   * clean edge. panes: a window. ring: a ring around the lens.
   */
  kind: 'fall' | 'strip' | 'panes' | 'ring'
  /** Radiance at the bright edge and between the lights. */
  level: number
  floor: number
  color?: THREE.ColorRepresentation
  floorColor?: THREE.ColorRepresentation
  /** Way the light falls off across the glass in degrees: 0 is to the right, -90 down. */
  angle: number
  /** Width of the soft edge as a share of the distance between two lights. */
  lip: number
  /** Distance between two lights. The glass spans 2 from corner to corner. */
  period: number
  /** Where the bright edge is when the camera looks straight at the glass, as a share of `period` before the corner. */
  lead?: number
}

const MAX_CARDS = 4
const KINDS = { fall: 0, strip: 1, panes: 2, ring: 3 } as const
/** How far a reflection slides for each degree of orbit, in half diagonals of the glass. */
const SLIDE = 0.046
/**
 * A ring in short half sides of the glass: its radius, half its width, where its
 * middle is, and how far it slides per degree. It hangs around the lens and is
 * larger than what it lights, so only an arc of it runs through a corner of the
 * glass and the interface stays free. All of it shows in the small lenses.
 */
const RING = 2.3
const RING_BAND = 0.11
const RING_AT = [-0.55, -0.35]
const RING_SLIDE = 0.012
/** How far lights reach to each side, in half diagonals of the glass. */
const REACH = 7
const DEG = 180 / Math.PI

const vectors = () => Array.from({ length: MAX_CARDS }, () => new THREE.Vector4())

export const sheenUniforms = {
  uSheenCount: { value: 0 },
  /** xyz: spot on the wall that the middle of the glass mirrors, w: its coordinate across the lights. */
  uSheenAt: { value: vectors() },
  /** Planes that turn a spot on the wall into coordinates on the card. */
  uSheenAcross: { value: vectors() },
  uSheenAlong: { value: vectors() },
  /** 1 for glass with a picture behind it. */
  uSheenLit: { value: new Array<number>(MAX_CARDS).fill(0) },
  uSheenLight: { value: new THREE.Color() },
  uSheenDark: { value: new THREE.Color() },
  /** x: kind, y: soft edge, z: amount, w: how many lights hang to each side. */
  uSheenShape: { value: new THREE.Vector4() },
}

export const SHEEN_PARS = /* glsl */ `
uniform int uSheenCount;
uniform vec4 uSheenAt[${MAX_CARDS}], uSheenAcross[${MAX_CARDS}], uSheenAlong[${MAX_CARDS}];
uniform float uSheenLit[${MAX_CARDS}];
uniform vec3 uSheenLight, uSheenDark;
uniform vec4 uSheenShape;

float edges(float from, float to, float soft, float x) {
  return smoothstep(from - soft, from + soft, x) * (1.0 - smoothstep(to - soft, to + soft, x));
}

/**
 * Light of the cards at a spot on the wall. x: brightness between dark and light, y: how much of a card is there,
 * z: whether it hangs in front of a picture.
 */
vec3 sheenCard(vec3 wall, float footprint, float blur) {
  int best = 0;
  float near = -1.0;
  for (int i = 0; i < uSheenCount; i++) {
    float d = dot(wall, uSheenAt[i].xyz);
    if (d > near) {
      near = d;
      best = i;
    }
  }
  vec4 across = uSheenAcross[best], along = uSheenAlong[best];
  vec2 p = vec2(dot(wall, across.xyz) + across.w, dot(wall, along.xyz) + along.w);
  float soft = length(across.xyz) * (footprint + blur);
  float lip = min(0.5 * uSheenShape.y + soft, 0.5);
  float there = smoothstep(0.1, 0.45, near);
  if (uSheenShape.x > 2.5) {
    float r = length(p);
    float ring = edges(${(RING - RING_BAND).toFixed(2)}, ${(RING + RING_BAND).toFixed(2)}, lip, r);
    float around = 1.0 - smoothstep(${(RING + 1).toFixed(1)}, ${(RING + 3).toFixed(1)}, r);
    return vec3(ring, there * around, uSheenLit[best]);
  }
  there *= 1.0 - smoothstep(0.7 * uSheenShape.w, uSheenShape.w, abs(p.x - uSheenAt[best].w));
  there *= 1.0 - smoothstep(2.5, 6.0, abs(p.y));
  float f = fract(p.x);
  #ifdef LENS_GLASS
    // Clear glass over a camera has to stay black. One narrow strip off its middle shows that it is glass.
    return vec3(0.9 * (1.0 - smoothstep(0.016, 0.026 + soft, abs(fract(p.x + 0.36) - 0.5))), there, uSheenLit[best]);
  #endif
  float light;
  if (uSheenShape.x < 0.5) {
    // Wraps from dark to bright at the edge of a box, and dims away from it.
    float d = f > 0.5 ? f - 1.0 : f;
    float edge = smoothstep(-lip, lip, d);
    float inside = pow(1.0 - f, 1.8);
    light = d < 0.0 ? mix(inside, 1.0, edge) : inside * edge;
    // On satin it is one slow gradient from corner to corner. An edge would leave most of a lid level.
    light = mix(light, 0.6 + 0.4 * cos(PI * p.x), smoothstep(0.02, 0.1, blur));
  } else if (uSheenShape.x < 1.5) {
    light = edges(0.0, 0.3, lip, f) + edges(1.0, 1.3, lip, f);
    light *= 1.0 - 1.6 * min(f, 0.34) * (1.0 - smoothstep(0.45, 0.9, f));
    light *= 1.0 - 0.3 * smoothstep(0.0, 1.8, abs(p.y));
  } else {
    vec2 cell = vec2((f > 0.875 ? f - 1.0 : f) * 4.0, p.y * 1.25 + 0.5);
    vec2 pane = abs(fract(cell) - 0.5);
    float bar = 0.455, s = clamp(4.0 * lip, 0.01, 0.4);
    light = (1.0 - smoothstep(bar - s, bar + s, pane.x)) * (1.0 - smoothstep(bar - s, bar + s, pane.y));
    light *= edges(0.0, 3.0, s, cell.x) * (1.0 - 0.18 * cell.x);
    // Blasted metal and etched glass blur the window until its bars are gone and one soft brightness is left.
    light = mix(light, 0.5 + 0.34 * cos(2.0 * PI * (f - 0.36)), smoothstep(0.02, 0.08, blur));
  }
  // Lights closer together than a pixel, or the blur of a rough surface, melt into their average.
  return vec3(mix(light, 0.4, smoothstep(0.35, 1.0, soft)), there, uSheenLit[best]);
}
`

/** Lights the cards. `level` is the brightness of the rig. The slider for reflections works without cards too. */
export function lightSheen(sheen: Sheen | undefined, level: number, amount: number) {
  const { uSheenLight, uSheenDark, uSheenShape } = sheenUniforms
  uSheenShape.value.z = amount
  if (!sheen) return
  uSheenLight.value.set(sheen.color ?? '#ffffff').multiplyScalar(sheen.level * level)
  uSheenDark.value.set(sheen.floorColor ?? '#ffffff').multiplyScalar(sheen.floor * level)
  uSheenShape.value.set(KINDS[sheen.kind], sheen.lip, amount, REACH / sheen.period)
}

/** A flat piece of glass: its middle and the way to its right and upper edge. */
export interface Pane {
  center: THREE.Vector3
  right: THREE.Vector3
  up: THREE.Vector3
  /** Whether its other side is one more piece of glass, or of metal. */
  back: boolean
  /** Whether there is a picture behind it. */
  lit(): boolean
}

const dark = () => false

/** The screens and panels of a device as it stands now, in the frame of `group`. */
export function panesOf({ screens, panels = [] }: DeviceModel, group: THREE.Object3D): Pane[] {
  const local = group.matrixWorld.clone().invert()
  const lights = screens.map((slot, i) => {
    const { center, normal, up, width, height } = screenRegion(slot, false, 0, 0, 1, 1)
    const top = new THREE.Vector3(...up)
    const right = top.clone().cross(new THREE.Vector3(...normal))
    const middle = new THREE.Vector3(...center)
    const reach = (v: THREE.Vector3, k: number) =>
      v.multiplyScalar(k / 2).add(middle).applyMatrix4(local).sub(middle.clone().applyMatrix4(local))
    const { screen } = (slot.mesh.material as ReturnType<MaterialKit['screen']>).userData
    const lit = () => screen.uHasMap.value > 0 || luma(screen.uFill.value) * screen.uBrightness.value > LIT
    const back = i === 0 && !panels.length
    return { right: reach(right, width), up: reach(top, height), center: middle.clone().applyMatrix4(local), back, lit }
  })
  const plain = panels.map((panel) => {
    panel.updateWorldMatrix(true, false)
    const place = new THREE.Matrix4().multiplyMatrices(local, panel.matrixWorld)
    const [right, up, center] = [0, 1, 3].map((n) => new THREE.Vector3().setFromMatrixColumn(place, n))
    return { right, up, center, back: false, lit: dark }
  })
  return [...lights, ...plain]
}

/** Luminance from which a plain colour on a screen counts as a picture. */
const LIT = 0.005
const luma = (c: THREE.Color) => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722

/** What the cards need to know of a device. */
export interface Glazed {
  readonly visible: boolean
  readonly panes: Pane[]
  /** Where it stands at rest. */
  readonly restPlace: THREE.Object3D
}

interface Card extends Omit<Pane, 'lit' | 'back'> {
  normal: THREE.Vector3
  lit: boolean
}

/** One side of a pane that the camera sees. */
interface Side extends Card {
  /** Whether no other side of the device faces the camera more. */
  first: boolean
}

const newCard = (): Card => ({
  center: new THREE.Vector3(),
  right: new THREE.Vector3(),
  up: new THREE.Vector3(),
  normal: new THREE.Vector3(),
  lit: false,
})

/** Hangs the cards for one stage. */
export class SheenCards {
  private cards = Array.from({ length: MAX_CARDS }, newCard)
  private count = 0
  private sides: Side[] = []
  private eye = new THREE.Vector3()
  private base: Shot | null = null
  private aspect = 0

  /** `room` is the wall that the cards hang on. */
  update(base: Shot, aspect: number, devices: Iterable<Glazed>, room: THREE.Vector4, sheen: Sheen | undefined) {
    sheenUniforms.uSheenCount.value = 0
    if (!sheen) return
    if (base !== this.base || aspect !== this.aspect) {
      this.base = base
      this.aspect = aspect
      const { anchor, radius } = shotFraming(base, aspect)
      this.eye.set(...resolveCamera({ ...base.camera, shake: 0 }, anchor, radius, aspect).position)
    }
    eye.copy(this.eye)
    this.collect(devices)
    for (let i = 0; i < this.count; i++) this.hang(this.cards[i], i, room, sheen, base.lighting.rotation)
    sheenUniforms.uSheenCount.value = this.count
  }

  /** One card for each way that glass faces, for every side of a device that the camera sees. */
  private collect(devices: Iterable<Glazed>) {
    const { sides } = this
    let seen = 0
    for (const { visible, panes, restPlace } of devices) {
      if (!visible) continue
      let first = seen
      let most = 0
      for (const { center, right, up, back, lit } of panes)
        for (let way = 1; way >= (back ? -1 : 1); way -= 2) {
          const next = (sides[seen] ??= { ...newCard(), first: false })
          next.center.copy(center).applyMatrix4(restPlace.matrixWorld)
          next.right.copy(right).multiplyScalar(way).add(center).applyMatrix4(restPlace.matrixWorld).sub(next.center)
          next.up.copy(up).add(center).applyMatrix4(restPlace.matrixWorld).sub(next.center)
          next.normal.crossVectors(next.right, next.up).normalize()
          next.lit = way > 0 && lit()
          next.first = false
          const facing = toward.subVectors(eye, next.center).normalize().dot(next.normal)
          if (facing <= 0.02) continue
          if (facing > most) first = seen
          most = Math.max(most, facing)
          seen++
        }
      if (first < seen) sides[first].first = true
    }
    this.count = 0
    // Every device has a card before a foldable gets one for its other half.
    for (let i = 0; i < seen; i++) if (sides[i].first) this.add(sides[i])
    for (let i = 0; i < seen; i++) if (!sides[i].first) this.add(sides[i])
  }

  private add(pane: Card) {
    for (let i = 0; i < this.count; i++)
      if (this.cards[i].normal.dot(pane.normal) > 0.97) return join(this.cards[i], pane)
    if (this.count < MAX_CARDS) copy(pane, this.cards[this.count++])
  }

  private hang(card: Card, i: number, room: THREE.Vector4, sheen: Sheen, rotation: number) {
    const { center, right, up, normal } = card
    mirrored(middle, card, room, right, 0)
    side.subVectors(mirrored(a, card, room, right, 1), mirrored(b, card, room, right, -1)).multiplyScalar(0.5)
    top.subVectors(mirrored(a, card, room, up, 1), mirrored(b, card, room, up, -1)).multiplyScalar(0.5)
    // Planes that read 1 at the right and upper edge of the glass and 0 along the other direction.
    face.crossVectors(side, top)
    toRight.crossVectors(top, face).divideScalar(side.dot(toRight))
    toTop.crossVectors(face, side).divideScalar(top.dot(toTop))
    const wide = right.length()
    const high = up.length()
    const short = Math.min(wide, high)
    toward.subVectors(eye, center)
    const turn = Math.atan2(toward.dot(right) / wide, toward.dot(normal)) * DEG
    const tilt = Math.atan2(toward.dot(up) / high, toward.dot(normal)) * DEG

    sheenUniforms.uSheenLit.value[i] = card.lit ? 1 : 0
    const at = sheenUniforms.uSheenAt.value[i]
    const across = sheenUniforms.uSheenAcross.value[i]
    const along = sheenUniforms.uSheenAlong.value[i]
    at.set(middle.x, middle.y, middle.z, 0)
    if (sheen.kind === 'ring') {
      plane(across, wide / short, 0, -RING_AT[0] - turn * RING_SLIDE)
      plane(along, 0, high / short, -RING_AT[1] - tilt * RING_SLIDE)
      return
    }
    const c = Math.cos(sheen.angle / DEG)
    const s = Math.sin(sheen.angle / DEG)
    const span = (Math.abs(c) * wide + Math.abs(s) * high) * sheen.period
    at.w = (sheen.lead ?? 0.08) + (1 - SLIDE * (turn * c + tilt * s)) / sheen.period - rotation / 120
    plane(across, (c * wide) / span, (s * high) / span, at.w)
    plane(along, (-s * wide) / short, (c * high) / short, 0)
  }
}

/** Spot on the wall that the eye sees in a point of the glass, `k` half sizes `along` from its middle. */
function mirrored(out: THREE.Vector3, { center, normal }: Card, room: THREE.Vector4, along: THREE.Vector3, k: number) {
  out.copy(center).addScaledVector(along, k)
  ray.subVectors(out, eye).normalize().reflect(normal)
  // The same bend that the shader gives its lookups, see `towardWall`.
  from.set(out.x - room.x, out.y - room.y, out.z - room.z).divideScalar(room.w)
  from.multiplyScalar(Math.min(1, 0.7 / Math.max(from.length(), 1e-4)))
  const b = from.dot(ray)
  return out.copy(from).addScaledVector(ray, Math.sqrt(b * b + 1 - from.lengthSq()) - b)
}

/** Plane that reads `shift` where the middle of the glass looks, and `x` and `y` more at its right and upper edge. */
function plane(out: THREE.Vector4, x: number, y: number, shift: number) {
  ray.copy(toRight).multiplyScalar(x).addScaledVector(toTop, y)
  out.set(ray.x, ray.y, ray.z, shift - ray.dot(middle))
}

function copy(from: Card, to: Card) {
  to.center.copy(from.center)
  to.right.copy(from.right)
  to.up.copy(from.up)
  to.normal.copy(from.normal)
  to.lit = from.lit
}

/** Stretches a card over one more piece of glass, up to a size where each still gets a good part of the gradient. */
function join(card: Card, pane: Card) {
  card.lit ||= pane.lit
  for (const key of ['right', 'up'] as const) {
    const half = card[key].length()
    axis.copy(card[key]).divideScalar(half)
    const at = axis.dot(offset.subVectors(pane.center, card.center))
    const reach = Math.abs(axis.dot(pane.right)) + Math.abs(axis.dot(pane.up))
    const low = Math.min(-half, at - reach)
    const high = Math.max(half, at + reach)
    card.center.addScaledVector(axis, (low + high) / 2)
    card[key].copy(axis).multiplyScalar(Math.min((high - low) / 2, Math.max(half, reach * 1.8)))
  }
}

const eye = new THREE.Vector3()
const ray = new THREE.Vector3()
const from = new THREE.Vector3()
const toward = new THREE.Vector3()
const middle = new THREE.Vector3()
const side = new THREE.Vector3()
const top = new THREE.Vector3()
const face = new THREE.Vector3()
const toRight = new THREE.Vector3()
const toTop = new THREE.Vector3()
const a = new THREE.Vector3()
const b = new THREE.Vector3()
const axis = new THREE.Vector3()
const offset = new THREE.Vector3()
