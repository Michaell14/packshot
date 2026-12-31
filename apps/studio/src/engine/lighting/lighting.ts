import { Lighting, type Shot, rigFollows } from '@packshot/core'
import * as THREE from 'three'
import { isPlenty } from '../pipeline/sampling'
import { Gobos, aimGobo, goboUniforms } from './gobo'
import { lightUniforms } from './light-shader'
import { Occlusion, occlusionUniforms } from './occlusion'
import { rig } from './rigs'
import { Room, setWalls } from './room'
import { ScreenGlow } from './screen-glow'
import { type Glazed, SheenCards, lightSheen } from './sheen'

const RAD = Math.PI / 180
/** Prefiltered rigs kept on the GPU. Each one is about 16 MB. */
const MAX_RIGS = 4

/** Prefiltered environments, gobo textures and occlusion maps, shared by all stages of one renderer. */
export class Environments {
  readonly gobos: Gobos
  readonly occlusion: Occlusion
  private cache = new Map<string, THREE.WebGLCubeRenderTarget>()
  private pmrem: THREE.PMREMGenerator

  constructor(readonly renderer: THREE.WebGLRenderer) {
    this.pmrem = new THREE.PMREMGenerator(renderer)
    this.gobos = new Gobos(renderer)
    this.occlusion = new Occlusion(renderer)
  }

  get(id: string): THREE.Texture {
    const { id: key, build } = rig(id)
    let t = this.cache.get(key)
    if (t) this.cache.delete(key)
    else {
      const scene = build()
      t = this.pmrem.fromScene(scene, 0, 0.1, 100, { size: 512 })
      scene.traverse((o) => {
        const m = o as THREE.Mesh
        m.geometry?.dispose()
        ;(m.material as THREE.Material | undefined)?.dispose()
      })
    }
    // Re-inserting keeps the map in order of last use.
    this.cache.set(key, t)
    if (this.cache.size > MAX_RIGS) {
      const [oldest, stale] = this.cache.entries().next().value!
      stale.dispose()
      this.cache.delete(oldest)
    }
    return t.texture
  }

  dispose() {
    for (const t of this.cache.values()) t.dispose()
    this.pmrem.dispose()
    this.gobos.dispose()
    this.occlusion.dispose()
  }
}

/** Black-body tint relative to 6500 K at constant luminance, so warming up a light never dims it. */
export function kelvin(k: number, out = new THREE.Color()): THREE.Color {
  const rgb = (kk: number) => {
    const t = kk / 100
    const r = t <= 66 ? 255 : 329.698727446 * (t - 60) ** -0.1332047592
    const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * (t - 60) ** -0.0755148492
    const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307
    return [r, g, b].map((v) => Math.min(255, Math.max(0, v)) / 255)
  }
  const a = rgb(k)
  const n = rgb(6500)
  return even(out.setRGB(a[0] / n[0], a[1] / n[1], a[2] / n[2], THREE.SRGBColorSpace))
}

const brightness = (c: THREE.Color) => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722
const even = (c: THREE.Color) => c.multiplyScalar(1 / brightness(c))

/** A camera's white balance takes away about half of a colour cast, measured on the even scale of mireds. */
const adapted = (k: number) => 1 / (0.55 / 6500 + 0.45 / k)

/** Light that has been around in a sunny room, at the same luminance as the lamp. */
const SHADE = even(new THREE.Color('#fff8ee'))
const paper = new THREE.Color()
const part = new THREE.Color()

/** What stands behind the devices, as one colour. */
function backdropOf({ background: b, set }: Shot, out: THREE.Color) {
  if (b.type === 'gradient') average(b.gradient.stops.length, (i) => b.gradient.stops[i].color, out)
  else if (b.type === 'animated') average(b.animated.colors.length, (i) => b.animated.colors[i], out)
  else out.set(b.type === 'color' ? b.color : set.color)
}

function average(count: number, color: (i: number) => string, out: THREE.Color) {
  out.setRGB(0, 0, 0)
  for (let i = 0; i < count; i++) {
    part.set(color(i))
    out.setRGB(out.r + part.r / count, out.g + part.g / count, out.b + part.b / count)
  }
}

/** Half-angle of the key light as a tangent. The ground shadow uses the same one. */
export const keySpread = (softness: number) => 0.02 + softness * 0.42

/** Opacity of a shadow that nobody has touched. */
const { opacity: PLAIN } = Lighting.parse({}).shadow

/**
 * Share of the key light that devices keep from the ground. At its default the
 * slider leaves that to the lamp. A large box also lights the ground around the
 * device, the sun is all or nothing, and a pattern in front of it blocks the
 * same light, so both leave the same shade.
 */
export function shadowDensity({ key, gobo, shadow: { opacity } }: Shot['lighting']): number {
  const hard = 1 - THREE.MathUtils.smoothstep(key.softness, 0.05, 0.3)
  const own = Math.max(PLAIN + 0.3 * hard, gobo.pattern === 'none' ? 0 : gobo.strength)
  return opacity <= PLAIN ? Math.max(opacity, (opacity / PLAIN) * own) : own + ((opacity - PLAIN) / (1 - PLAIN)) * (1 - own)
}

/** Depth of the key light's shadow volume in radii of the subject. */
const DEPTH = 5.5
/** Room around the subject in shadow maps. */
const MARGIN = 1.15
/** Distance from the subject to the softboxes, in radii of the subject. */
const WALLS = 3.6
/** The same for the lamp behind the key light, which stands further back. */
const LAMP = 5
/** How far around the subject coloured light from two sides takes to change over. */
const WASH = 1.6

/** Key and fill lights, environment, gobo and screen glow for one stage. */
export class Lights {
  readonly key = new THREE.DirectionalLight('#ffffff', 2)
  readonly fill = new THREE.HemisphereLight('#ffffff', '#b8b8b8', 0.3)
  readonly glow = new ScreenGlow()
  readonly room = new Room()
  /** Direction towards the key light. */
  readonly direction = new THREE.Vector3(0, 1, 0)
  private center = new THREE.Vector3()
  private radius = 1
  private aimed = ''
  private side = new THREE.Vector3()
  private up = new THREE.Vector3()
  private toward = new THREE.Vector3()
  private tint = new THREE.Color()
  private lamp = new THREE.Color()
  private sheen = new SheenCards()

  constructor(
    private scene: THREE.Scene,
    private environments: Environments,
  ) {
    this.key.castShadow = true
    this.key.shadow.autoUpdate = false
    this.key.shadow.mapSize.set(2048, 2048)
    scene.add(this.key, this.key.target, this.fill)
  }

  /**
   * `room` is where the document puts the subject: studio and gobo stay with it
   * while devices are animated. `subject` holds the devices as they are now, for
   * shadow maps. `moved` says that something that casts a shadow changed.
   * `base` is the shot without animation.
   */
  update(shot: Shot, base: Shot, room: THREE.Sphere, subject: THREE.Sphere, moved: boolean) {
    const l = shot.lighting
    const { lamp, parallel, wash, vivid, outline = 0, room: walls } = rig(l.rig)
    const turn = l.rotation + (l.followCamera ? shot.camera.yaw : rigFollows(l.rig) ? base.camera.yaw : 0)
    const level = l.brightness / 100
    this.scene.environment = this.environments.get(l.rig)
    // A gobo eats a good part of the lamp, so the lamp is turned up.
    const cut = l.gobo.pattern === 'none' ? 0 : l.gobo.strength
    this.scene.environmentIntensity = level
    this.scene.environmentRotation.set(l.elevation * RAD, turn * RAD, 0, 'YXZ')
    this.fill.intensity = 0.3 * l.ambient * level
    // Switching the light off would change the light count and recompile every material.
    this.key.intensity = l.key.enabled ? l.key.intensity * level * (1 + 0.6 * cut) : 0
    kelvin(adapted(l.temperature), this.tint)
    // What the pattern leaves in shade is lit by the rest of the room, and has the colour of its walls.
    backdropOf(shot, paper)
    lightUniforms.uOutline.value = outline
    lightUniforms.uVivid.value = vivid ? 1 : 0
    // Nobody turns up the lamps for edges that a light backdrop draws already.
    lightUniforms.uEdgeLight.value = 2.3 - 1.8 * THREE.MathUtils.smoothstep(brightness(paper), 0, 0.12)
    this.lamp.copy(SHADE).lerp(even(paper.addScalar(0.05)), 0.25).multiply(this.tint)
    lightUniforms.uLightTint.value.copy(this.tint).lerp(this.lamp, cut)
    this.key.color.set(l.key.color).multiply(this.tint)
    if (lamp) this.key.color.multiply(even(this.lamp.set(lamp)))
    const azimuth = (l.key.azimuth + turn) * RAD
    const elevation = l.key.elevation * RAD
    this.direction.set(
      Math.sin(azimuth) * Math.cos(elevation),
      Math.sin(elevation),
      Math.cos(azimuth) * Math.cos(elevation),
    )
    const { x, y, z } = room.center
    lightUniforms.uStudio.value.set(x, y, z, room.radius * WALLS)
    setWalls(walls, level, l.bounce)
    const { uLamp, uWashLeft, uWashRight, uWashAxis } = lightUniforms
    const far = room.radius * LAMP
    const { x: dx, y: dy, z: dz } = this.direction
    uLamp.value.set(x + dx * far, y + dy * far, z + dz * far, parallel ? 0 : far * far)
    uWashLeft.value.set(wash?.[0] ?? '#ffffff').multiplyScalar(wash?.[2] ?? 1)
    uWashRight.value.set(wash?.[1] ?? '#ffffff').multiplyScalar(wash?.[2] ?? 1)
    const reach = room.radius * WASH
    const [ax, az] = [Math.cos(turn * RAD) / reach, -Math.sin(turn * RAD) / reach]
    uWashAxis.value.set(ax, 0, az, -ax * x - az * z)
    this.center.copy(subject.center)
    this.radius = subject.radius
    if (moved) this.recast()
    this.aim(0, 0, l.key.softness)

    aimGobo(l.gobo, this.direction, room.center, room.radius)
    goboUniforms.uGoboMap.value = this.environments.gobos.get(l.gobo)
    this.glow.update(this.environments.renderer)
  }

  /** Hangs the cards that the glass of `devices` mirrors at the resting camera. */
  dress(shot: Shot, base: Shot, aspect: number, devices: Iterable<Glazed>) {
    const { rig: id, sheen: amount } = shot.lighting
    const { sheen } = rig(id)
    this.sheen.update(base, aspect, devices, lightUniforms.uStudio.value, sheen)
    lightSheen(sheen, this.scene.environmentIntensity, amount)
  }

  /**
   * Points the key light. While sampling, an offset on the unit disk picks a
   * spot on its area, and every `sample` gets its own dither.
   */
  aim(u: number, v: number, softness: number, sample?: { index: number; total: number }) {
    const spread = keySpread(softness)
    const sampling = sample !== undefined
    // Steps of the golden ratio visit all turns evenly, so dither averages out after a few samples.
    lightUniforms.uShadowSpin.value = sample ? (sample.index * 0.6180339887) % 1 : 0
    // Many samples share the taps of the shadow kernel among them.
    if (sample && isPlenty(sample.total)) lightUniforms.uShadowTaps.value.set(sample.index % 4, 1)
    else lightUniforms.uShadowTaps.value.set(0, 4)
    lightUniforms.uKeySize.value = spread * (sampling ? 0.22 : 0.3)
    lightUniforms.uSteady.value = sampling ? 0 : 1
    // So wide that 32 of the sub-samples hit it.
    lightUniforms.uThinnest.value = sample ? Math.min(1, 32 / sample.total) : 1
    // In shadow map units: the map is 2 radii wide and DEPTH radii deep. 0 asks for a tight kernel. Few samples
    // each stand for a good part of the lamp, or their outlines would show side by side like a fan.
    const share = !sample ? 1 : isPlenty(sample.total) ? 0 : 1.3 / Math.sqrt(sample.total)
    this.key.shadow.radius = (share * spread * DEPTH) / 2
    const d = this.direction
    const key = `${d.x},${d.y},${d.z},${u},${v},${spread},${this.radius},${this.center.x},${this.center.y},${this.center.z}`
    if (key !== this.aimed) {
      this.aimed = key
      frame(d, this.side, this.up)
      this.toward.copy(d).addScaledVector(this.side, u * spread).addScaledVector(this.up, v * spread)
      this.point(this.key, this.toward)
    }
  }

  /** Occlusion between parts for one of `total` sub-samples, or none at all for `sample` null. */
  occlude(sample: number | null, total = 1, moving = false) {
    if (sample === null) occlusionUniforms.uOcclusionViews.value = 0
    else this.environments.occlusion.prepare(this.scene, this.center, this.radius * MARGIN, sample, total, moving)
  }

  /** Redraws every shadow after something moved. */
  recast() {
    this.key.shadow.needsUpdate = true
    this.environments.occlusion.forget(this.scene)
  }

  /** Gives the memory of the shadow map back until the next frame needs it. */
  free() {
    this.key.shadow.map?.dispose()
    this.key.shadow.map = null
    this.key.shadow.needsUpdate = true
  }

  private point(light: THREE.DirectionalLight, toward: THREE.Vector3) {
    const r = this.radius * MARGIN
    light.target.position.copy(this.center)
    light.position.copy(toward).normalize().multiplyScalar(r * 3).add(this.center)
    light.target.updateMatrixWorld()
    light.updateMatrixWorld()
    const { shadow } = light
    shadow.normalBias = (3 * r) / shadow.mapSize.x
    shadow.needsUpdate = true
    const c = shadow.camera
    if (c.right === r) return
    c.left = c.bottom = -r
    c.right = c.top = r
    c.near = r * 0.5
    c.far = r * (0.5 + DEPTH)
    c.updateProjectionMatrix()
  }

  dispose() {
    this.key.dispose()
    this.fill.dispose()
    this.glow.dispose()
    this.room.dispose()
  }
}

/** Two axes perpendicular to `d`, the first one horizontal. */
function frame(d: THREE.Vector3, side: THREE.Vector3, up: THREE.Vector3) {
  side.set(0, 1, 0).cross(d)
  if (side.lengthSq() < 1e-4) side.set(1, 0, 0)
  side.normalize()
  up.crossVectors(d, side)
}
