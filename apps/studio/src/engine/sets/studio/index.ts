import type { Shot } from '@packshot/core'
import * as THREE from 'three'
import type { SetBuilder, SetContext, SetModel } from '../../contracts'
import { footprint } from '../kit/stage-set'
import { Aside } from './aside'
import { OVERHEAD, furnish } from './furniture'
import { KICKER, type RoomUniforms, formFactor, roomUniforms, setBlocks } from './light'
import { diffuserMaterial, paperMaterial, thingsMaterial } from './materials'
import { SheetMirror } from './mirror'
import { rolled, sheet } from './paper'
import { type Lamp, type Plan, aimLamp, planOf, v3, viewer } from './plan'
import { StandingLamp } from './softbox'

const RAD = Math.PI / 180
const UP = v3(0, 1, 0)

/** The key light: a large softbox at arm's length. */
const KEY = { half: [3.7, 4.7] as const, depth: 3.9, distance: 12.6 }
/** The strip and the overhead hang where the `studio` rig has its panels and shine as bright as those. */
const STRIP = { half: [0.85, 5] as const, depth: 1.5, distance: 11, azimuth: -122, elevation: 12, level: 4.6 }
const TOP = { at: [0, 14.6, -0.6], toward: [0, 0, 3.4], level: 2.7 } as const
/** How bright the front of a lamp is drawn. Its true brightness is far beyond white and would lose all shape. */
const FACE = 1.05

/** How bright the sheet is as a lamp for the room, next to the part under the devices. */
const UPRIGHT = 0.8
/** A light on the floor behind the sheet lifts the wall, so the set stands clear of it. */
const WASH = 20
/**
 * A small warm lamp far to the left, out of the picture: colour for the spare rolls, an edge for what is black.
 * Across and along the floor it is measured from the rack.
 */
const EDGE = { at: [-7.55, 5, 8.9], toward: [2.45, -1.5, 3.4], half: [1.2, 1.7] as const, light: v3(34, 28, 19) } as const
/**
 * A tall narrow strip to the left of the camera on the tripod and beyond it, in the frame of that camera. It draws the
 * edges of a black thing in front of the dark: those of the body from above, those of the legs from below.
 */
const RIM = { at: [-3.6, 0.5, -4.8], half: [0.7, 4.6] as const, light: v3(58, 62, 70) } as const
/**
 * How much the frame takes in, whatever its format and from whichever side, next to the width of the sheet: up to the
 * first it is a picture of the devices, from the second on, where the sheet begins to end in it, one of the studio.
 */
const OPEN = [0.51, 0.54] as const
const WHITE = v3(1, 1, 1)
/** Light from the part of the sheet on the table that reaches the part behind it. */
const BOUNCE = 0.45
const AIR = new THREE.Color(0.0085, 0.0115, 0.019)

/**
 * A working studio with the devices in the middle of it. Close up only the
 * sheet is in view and it looks endless. From further away there is the table
 * it lies on, the roll it comes from, the lamps and everything that holds
 * them. The big softbox is the key light: it stands where that is set to.
 */
class Studio implements SetModel {
  readonly root = new THREE.Group()
  private uniforms: RoomUniforms = roomUniforms()
  private color = { value: new THREE.Color() }
  private sheet = { uColor: this.color, uBounce: { value: 0 }, uDepth: { value: 1 } }
  private subject = { value: new THREE.Vector2(0.1, 0.2) }
  private faces = [{ value: v3() }, { value: v3() }, { value: v3() }]
  private things = thingsMaterial(this.uniforms, this.color, this.subject)
  private paper: THREE.ShaderMaterial
  private diffusers = this.faces.map((face) => diffuserMaterial(this.uniforms, face))
  private lamps: Lamp[] = this.uniforms.uLampAt.value.map((at, i) => ({
    at,
    u: this.uniforms.uLampU.value[i],
    v: this.uniforms.uLampV.value[i],
  }))
  private plan!: Plan
  /** Sizes that the furniture was built for. */
  private built = ''
  private meshes: THREE.Mesh[] = []
  private standing: StandingLamp[] = []
  private aside!: Aside
  private mirror: SheetMirror | undefined
  private centre = v3()
  /** All that the light depends on, as it was last set. */
  private lit: number[] = []

  constructor(private ctx: SetContext) {
    this.paper = paperMaterial(this.uniforms, this.sheet, ctx.shadow)
  }

  update(shot: Shot, ctx: SetContext) {
    this.ctx = ctx
    const { set } = shot
    const foot = footprint(shot, ctx)
    this.color.value.set(set.color)
    this.root.position.set(foot.x, ctx.groundY, foot.z)
    this.root.rotation.y = set.rotation * RAD
    this.root.updateMatrixWorld(true)
    this.uniforms.uToSet.value.copy(this.root.matrixWorld).invert()
    this.centre.set(0, Math.min(foot.height / 2, 3), 0)
    const reach = Math.max(foot.width / 1.5, foot.height)
    this.subject.value.set(foot.width, foot.height).multiplyScalar(0.27 / Math.max(reach, 0.1))
    const plan = planOf(foot, set.scale)
    const { size, apart, over, table, paper } = plan
    const now = [size, apart, over, table.front, paper.back].join()
    if (now !== this.built) this.build(plan)
    this.built = now
    this.lit = []
  }

  private build(plan: Plan) {
    this.clear()
    this.plan = plan
    const { size, paper, rack, room: wide } = plan
    const [, , top, upright, wash, edge] = this.lamps
    // It keeps its height above the roll, because its boom reaches over that.
    top.at.set(...TOP.at).multiplyScalar(size)
    top.at.y += paper.top - 9.4 * size
    aimLamp(top, v3(...TOP.toward).multiplyScalar(size), [OVERHEAD.half[0] * size, OVERHEAD.half[1] * size])
    upright.at.set(0, paper.top * 0.55, paper.back + 0.02)
    aimLamp(upright, upright.at.clone().setZ(1e3), [paper.half, paper.top * 0.42])
    wash.at.set(0, -1.5 * wide, paper.back - 3 * wide)
    aimLamp(wash, wash.at.clone().setZ(-1e3), [4 * wide, 1.6 * wide])
    // The rack does not grow with the set, so neither does the lamp that is there for it.
    edge.at.set(rack[0] + EDGE.at[0], EDGE.at[1], rack[1] + EDGE.at[2])
    aimLamp(edge, v3(rack[0] + EDGE.toward[0], EDGE.toward[1], rack[1] + EDGE.toward[2]), EDGE.half)

    const { at, aim, grow } = viewer(plan)
    const rim = this.lamps[KICKER]
    rim.at.set(...RIM.at).applyMatrix4(aim)
    aimLamp(rim, at, [RIM.half[0] * grow, RIM.half[1] * grow])
    const room = furnish(plan, top)
    setBlocks(this.uniforms, room.blocks)
    const surface = sheet(plan)
    const fixed = [
      new THREE.Mesh(room.fixed, this.things),
      new THREE.Mesh(surface, this.paper),
      new THREE.Mesh(rolled(plan), this.paper),
    ]
    const face = new THREE.PlaneGeometry(1, 1).applyMatrix4(frontOf(top))
    const hanging = [new THREE.Mesh(room.overhead, this.things), new THREE.Mesh(face, this.diffusers[2])]
    const loose = room.loose.map((g) => new THREE.Mesh(g, this.things))
    this.meshes = [...fixed, ...hanging, ...loose]
    for (const m of this.meshes) m.frustumCulled = false
    this.standing = [KEY, STRIP].map(
      ({ half, depth }, i) => new StandingLamp(half, depth, plan.floor, this.things, this.diffusers[i]),
    )
    const things = [new THREE.Group().add(...hanging), ...loose, ...this.standing.map((l) => l.root)]
    this.aside = new Aside(this.root, plan, things)
    this.root.add(...fixed, ...things)
    this.mirror = new SheetMirror(new THREE.Mesh(surface, this.paper), this.color.value)
  }

  /** Puts the lamps where the light comes from and sets the exposure. `turn` is the rotation of the rig. */
  private light(turn: number, level: number) {
    const { key, direction } = this.ctx.light
    const { size, apart } = this.plan
    const { color } = this
    const now = [direction.x, direction.y, direction.z, key.intensity, key.color.r, key.color.g, key.color.b]
    now.push(turn, level, color.value.r, color.value.g, color.value.b, this.ctx.groundY)
    if (now.every((v, i) => v === this.lit[i])) return
    this.lit = now

    const [main, strip] = this.lamps
    toward.copy(direction).transformDirection(this.uniforms.uToSet.value)
    main.at.copy(this.centre).addScaledVector(toward, KEY.distance * apart)
    aimLamp(main, this.centre, [KEY.half[0] * size, KEY.half[1] * size])
    const a = STRIP.azimuth * RAD + turn - this.root.rotation.y
    const e = STRIP.elevation * RAD
    toward.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e))
    strip.at.copy(this.centre).addScaledVector(toward, STRIP.distance * apart)
    aimLamp(strip, this.centre, [STRIP.half[0] * size, STRIP.half[1] * size])
    this.standing.forEach((l, i) => l.place(this.lamps[i].at, this.lamps[i].u, this.lamps[i].v, size, 9.6 * apart))
    this.aside.settle()

    // The softbox gives the devices as much light as the key light that stands in for it.
    toward.subVectors(main.at, this.centre).normalize()
    const { uLampLight, uAir } = this.uniforms
    const bright = key.intensity / Math.PI / Math.max(formFactor(main, this.centre, toward), 1e-3)
    uLampLight.value[0].set(key.color.r, key.color.g, key.color.b).multiplyScalar(bright)
    uLampLight.value[1].setScalar(STRIP.level * level)
    uLampLight.value[2].setScalar(TOP.level * level)
    let table = 0
    for (let i = 0; i < 3; i++) table += luminance(uLampLight.value[i]) * formFactor(this.lamps[i], origin, UP)
    // Exposed for the sheet, so where the devices stand it shows its colour as picked.
    const exposure = level / Math.max(table, 1e-3)
    for (let i = 0; i < 3; i++) {
      const light = uLampLight.value[i].multiplyScalar(exposure)
      const peak = Math.max(light.x, light.y, light.z)
      this.faces[i].value.copy(light).multiplyScalar(peak > 0 ? (FACE * Math.min(1, peak)) / peak : 0)
    }
    uLampLight.value[3].set(color.value.r, color.value.g, color.value.b).multiplyScalar(UPRIGHT * level)
    uLampLight.value[4].set(color.value.r, color.value.g, color.value.b).lerp(WHITE, 0.6).multiplyScalar(WASH * level)
    uLampLight.value[5].copy(EDGE.light).multiplyScalar(level)
    uLampLight.value[KICKER].copy(RIM.light).multiplyScalar(level)
    this.sheet.uBounce.value = BOUNCE * level
    this.sheet.uDepth.value = this.plan.table.front - this.plan.paper.back
    uAir.value.set(AIR.r, AIR.g, AIR.b).multiplyScalar(level)
  }

  beforeRender(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    // Lighting hangs the picture of the rig back whenever anything has changed. Until it does, nothing here has either.
    if (this.mirror && !this.mirror.shows(scene)) {
      this.light(scene.environmentRotation.y, scene.environmentIntensity)
      from.copy(this.centre).applyMatrix4(this.root.matrixWorld)
      this.mirror.hang(renderer, scene, this.root.matrixWorld, from, this.lit)
    }
    this.aside.clear(camera, this.ctx.now, this.ctx.lens, this.openness(camera))
    // Sub-samples carry on where the last one stopped, so together they ask every part of a lamp.
    const { uRays, uSeed } = this.uniforms
    const refining = camera.view?.enabled ?? false
    uRays.value = refining ? 4 : 8
    uSeed.value = refining ? (uSeed.value + uRays.value) % 4096 : 0
  }

  /** Whether a picture is one of the devices, which is 0, or of the studio around them, which is 1. */
  private openness({ fov, aspect }: THREE.PerspectiveCamera): number {
    const seen = (Math.tan((fov / 2) * RAD) * Math.sqrt(aspect) * this.ctx.lens.target) / this.plan.paper.half
    return THREE.MathUtils.smoothstep(seen, ...OPEN)
  }

  private clear() {
    for (const m of this.meshes) m.geometry.dispose()
    for (const l of this.standing) l.dispose()
    this.mirror?.dispose()
    this.root.clear()
  }

  dispose() {
    this.clear()
    for (const m of [this.things, this.paper, ...this.diffusers]) m.dispose()
  }
}

const toward = v3()
const from = v3()
const origin = v3()
const luminance = ({ x, y, z }: THREE.Vector3) => x * 0.2126 + y * 0.7152 + z * 0.0722

/** Places a square of size one over the front of a lamp. */
function frontOf({ at, u, v }: Lamp): THREE.Matrix4 {
  const n = v3().crossVectors(u, v).normalize()
  return new THREE.Matrix4().makeBasis(u.clone().multiplyScalar(2), v.clone().multiplyScalar(2), n).setPosition(at)
}

export const studio: SetBuilder = (ctx) => new Studio(ctx)
