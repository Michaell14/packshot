import {
  type DeviceInstance,
  type ScreenSettings,
  type Shot,
  type Vec3,
  deviceInfo,
  resolveCamera,
  shotFraming,
} from '@packshot/core'
import * as THREE from 'three'
import { Actor } from './actor'
import { autoFocus } from './auto-focus'
import type { ScreenRegion, ScreenSlot, SetContext, SetModel } from './contracts'
import { builderFor, loadBuilder } from './devices'
import { SET_CASTERS, markCasters } from './lighting/casters'
import { shadowCatcher } from './lighting/catcher'
import { GroundShadow } from './lighting/ground-shadow'
import { adoptions, adoptMaterials } from './lighting/light-shader'
import { type Environments, Lights, shadowDensity } from './lighting/lighting'
import { rig } from './lighting/rigs'
import { lightWall } from './lighting/wall-light'
import { WallShadow } from './lighting/wall-shadow'
import type { MaterialKit, ScreenUniforms } from './materials'
import type { MediaStore } from './media/media'
import { unseen } from './pipeline/fullscreen'
import { framePicture, screenPoint, screenRegion } from './screens'
import { loadSet, setBuilder, setLoaded, setOf } from './sets'
import { Warmup } from './warmup'

const RAD = Math.PI / 180

/** Size of the invisible ground, relative to the area that shadows are baked for. */
const GROUND = 1.75

/** How far the view reaches behind the target. */
const DEPTH = 80
/** Closest the near plane gets, as a share of the distance to the target. */
const NEAR = 0.015
/** Room for what is not measured: blur moves things in depth of field, sets have parts in the foreground. */
const NEAR_MARGIN = { open: 0.8, set: 0.35 }

/** What a set was last laid out for. Documents are immutable, so identity is enough. */
interface Layout {
  set: Shot['set']
  gobo: Shot['lighting']['gobo']
  devices: Shot['devices']
  tracks: Shot['tracks']
}

/**
 * The 3D scene for one shot. `sync` moves it to match an evaluated shot, doing
 * only the work that changed since the last call.
 */
export class Stage {
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera()
  readonly shadow = new GroundShadow()
  private wall = new WallShadow(this.shadow)
  /** Bounds of the devices as they are now. */
  readonly bounds = new THREE.Box3()
  /** Bounds of the devices where the document puts them, without animation. */
  readonly home = new THREE.Box3()
  focusDistance = 1
  focusRange = 0
  /** Framing radius in world units. Converts to and from normalised camera units. */
  radius = 1
  /** Height of the ground. Devices that float or turn in an animation leave it where it is. */
  groundY = 0
  private devices = new THREE.Group()
  private actors = new Map<string, Actor>()
  /** Those that can be seen. */
  private present: Actor[] = []
  private lights: Lights
  private catcher: THREE.Mesh<THREE.BufferGeometry, THREE.Material>
  private set: { id: string; model: SetModel; layout: Layout | null } | null = null
  private setContext: SetContext
  private clock = { value: new THREE.Vector2() }
  private lens = { strength: 0, distance: 1, target: 1 }
  /** Direction and softness of the light, and the ground, that the shadow is being baked for. */
  private baked = [0, 0, 0, 0, 0]
  private shot: Shot | null = null
  /** Calls to `sync` in a row in which something moved. */
  private restless = 0
  /** Number of the sub-sample that is being lit, or null for a realtime frame. */
  private sample: number | null = null
  /** Holds the devices at rest, for the studio around them. */
  private room = new THREE.Sphere()
  /** Holds the devices now, for shadow maps. */
  private subject = new THREE.Sphere()
  private warmup: Warmup | null = null
  /** Counts the materials that `warmup` has asked for. */
  private adopted = 0

  constructor(
    private kit: MaterialKit,
    private media: MediaStore,
    environments: Environments,
    private invalidate: () => void,
  ) {
    this.lights = new Lights(this.scene, environments)
    this.catcher = shadowCatcher(this.shadow)
    this.scene.add(this.devices, this.catcher, this.wall.mesh)
    const { home: bounds, bounds: now, lens, shadow, lights: light, clock } = this
    const points = () => this.present.map((a) => a.restPoints())
    this.setContext = { kit, groundY: 0, bounds, now, lens, points, shadow, light, clock, invalidate }
    // A set can be ready before the first device is, or stand there without one.
    this.measure()
  }

  /** Loads every module the shot needs. */
  static async load(shot: Shot): Promise<void> {
    await Promise.all([...shot.devices.map((d) => loadBuilder(deviceInfo(d.model).family)), loadSet(setOf(shot), shot.set.surface)])
  }

  /**
   * Does the next piece of work that would hold up `sync`, which is one device at the most. False while there
   * is more to do or to wait for.
   */
  furnish(shot: Shot): boolean {
    let complete = true
    for (const d of shot.devices) {
      if (this.actors.get(d.id)?.type === d.model) continue
      if (this.cast(d)) return false
      complete = false
    }
    const { surface } = shot.set
    if (setLoaded(setOf(shot), surface)) return complete
    loadSet(setOf(shot), surface).then(this.invalidate, () => {})
    return false
  }

  /** `base` is the shot without animation. It fixes the framing anchor, the ground and the studio. */
  sync(shot: Shot, base: Shot, time: number, aspect: number) {
    this.shot = shot
    this.clock.value.set(time, shot.duration)
    this.lights.glow.begin()
    const moved = this.syncDevices(shot, base)
    this.restless = moved ? this.restless + 1 : 0
    if (moved) this.lights.glow.forget()
    const distance = this.syncCamera(shot, base, time, aspect)
    this.lights.update(shot, base, this.room, this.subject, moved)
    this.lights.dress(shot, base, aspect, this.actors.values())
    this.syncSet(shot, base)
    this.syncShadow(shot, moved)
    lightWall(shot, base, this.camera, this.room, this.lights.direction, rig(shot.lighting.rig).pool)
    this.fitDepth(distance)
  }

  /** The shaders of everything on stage. Asks for them where something is new, so call it after `sync`. */
  shaders(renderer: THREE.WebGLRenderer): Warmup {
    if (unseen.size || adoptions !== this.adopted) this.warmup = null
    this.adopted = adoptions
    return (this.warmup ??= new Warmup(renderer, this.scene, this.camera))
  }

  private syncDevices(shot: Shot, base: Shot): boolean {
    let moved = false
    for (const [id, actor] of this.actors) {
      if (shot.devices.some((d) => d.id === id)) continue
      actor.dispose()
      this.actors.delete(id)
      moved = true
    }
    shot.devices.forEach((d, i) => {
      const actor = this.cast(d)
      if (!actor) return
      const rest = base.devices[i] ?? d
      // Without a set, or with a gap to it, a device floats. Keyframes for the height take over, for a jump or a fall.
      const stands = base.set.id !== 'none' && !base.set.gap && (i === 0 || rest.grounded)
      const stays = stands && !shot.tracks[`devices.${d.id}.position.1`]?.length
      if (actor.sync(d, rest, stays)) moved = true
    })
    if (this.setDown(shot, base)) moved = true
    for (const d of shot.devices) {
      const actor = this.actors.get(d.id)
      actor?.model.screens.forEach((slot, n) => {
        for (const c of slot.cutouts ?? []) c.visible = d.cutout
        this.syncScreen(slot, n === 0 ? d.screen : (d.screen2 ?? d.screen), `${d.id}:${n}`, actor)
      })
    }
    if (moved) this.measure()
    return moved
  }

  /** Stands devices on the ground. It lies under the first one and those that are placed by hand. */
  private setDown(shot: Shot, base: Shot): boolean {
    const stands = (i: number) => i > 0 && (base.devices[i] ?? shot.devices[i]).grounded
    let ground = Number.POSITIVE_INFINITY
    let moved = false
    for (let i = 0; i < shot.devices.length; i++) {
      const actor = this.actors.get(shot.devices[i].id)
      if (!actor || stands(i)) continue
      if (actor.stand(null)) moved = true
      if (i === 0 || actor.visible) ground = Math.min(ground, actor.rest.box.min.y)
    }
    if (ground === Number.POSITIVE_INFINITY) return moved
    for (let i = 1; i < shot.devices.length; i++)
      if (stands(i) && this.actors.get(shot.devices[i].id)?.stand(ground)) moved = true
    return moved
  }

  /** The actor for a device. Until its module has loaded, that is the one it replaces, or none. */
  private cast(d: DeviceInstance): Actor | undefined {
    const actor = this.actors.get(d.id)
    if (actor?.type === d.model) return actor
    const info = deviceInfo(d.model)
    const build = builderFor(info.family)
    if (!build) {
      loadBuilder(info.family).then(this.invalidate, () => {})
      return undefined
    }
    actor?.dispose()
    const next = new Actor(build({ info, kit: this.kit }, d.finish), d, this.kit)
    this.devices.add(next.group)
    this.actors.set(d.id, next)
    this.warmup = null
    return next
  }

  private syncScreen(slot: ScreenSlot, s: ScreenSettings, key: string, { turned, visible }: Actor) {
    const material = slot.mesh.material as THREE.MeshPhysicalMaterial
    const u = material.userData.screen as ScreenUniforms
    const entry = this.media.get(s.assetId, key)
    u.uFill.value.set(s.background)
    u.uBrightness.value = s.brightness
    u.uTurned.value = turned ? 1 : 0
    // Fresnel cannot exceed 1, so stronger reflections come from a brighter environment.
    material.envMapIntensity = Math.max(1, s.reflection)
    material.specularIntensity = Math.min(1, s.reflection)
    if (entry?.ready) {
      u.uHasMap.value = 1
      u.uMap.value = entry.texture
      // A long page can be larger than its texture.
      const { width, height } = entry.texture.image as { width: number; height: number }
      u.uTexSize.value.set(width || entry.width, height || entry.height)
      framePicture(slot, turned, entry, s, u)
    } else {
      u.uHasMap.value = 0
      // Its picture may be closed by now, and would be uploaded once more.
      u.uMap.value = null
    }
    if (visible) this.lights.glow.add(slot, s, u, entry)
  }

  private measure() {
    this.bounds.makeEmpty()
    this.home.makeEmpty()
    this.subject.makeEmpty()
    this.present = [...this.actors.values()].filter((a) => a.visible)
    for (const { now, rest } of this.present) {
      this.bounds.union(now.box)
      this.home.union(rest.box)
      this.subject.union(now.sphere)
    }
    if (this.bounds.isEmpty()) {
      this.bounds.min.setScalar(-0.5)
      this.bounds.max.setScalar(0.5)
      this.home.copy(this.bounds)
      this.bounds.getBoundingSphere(this.subject)
    }
    this.home.getBoundingSphere(this.room)
    this.room.radius = Math.max(0.2, this.room.radius)
    this.subject.radius = Math.max(0.2, this.subject.radius)
  }

  /** Returns the distance to the target. */
  private syncCamera(shot: Shot, base: Shot, time: number, aspect: number): number {
    const { anchor, radius } = shotFraming(base, aspect)
    const rig = resolveCamera(shot.camera, anchor, radius, aspect, time)
    const c = this.camera
    c.fov = rig.fov / RAD
    c.aspect = aspect
    c.far = rig.distance + DEPTH
    c.position.set(...rig.position)
    c.up.set(...rig.up)
    c.lookAt(...rig.target)
    c.updateMatrixWorld()

    const f = shot.focus
    this.radius = radius
    this.focusRange = f.range * radius
    if (f.target === 'distance') this.focusDistance = f.distance * radius
    else {
      spot.set(...rig.target)
      const actor = f.target === 'point' && f.deviceId ? this.actors.get(f.deviceId) : undefined
      if (actor) spot.set(...f.point).applyMatrix4(actor.group.matrixWorld)
      const distance = Math.max(0.01, -spot.applyMatrix4(c.matrixWorldInverse).z)
      this.focusDistance = f.enabled && f.target === 'auto' ? autoFocus(this.actors.values(), c, distance) : distance
    }
    this.lens.strength = f.enabled ? f.strength : 0
    this.lens.distance = this.focusDistance
    this.lens.target = rig.distance
    return rig.distance
  }

  /**
   * Moves the near plane up to the first thing in view. Depth precision grows
   * with it, and layers a few hundredths of a millimetre apart depend on that.
   */
  private fitDepth(distance: number) {
    const c = this.camera
    const slope = Math.tan((c.fov / 2) * RAD)
    c.matrixWorld.extractBasis(right, up, forward)
    forward.negate()
    let nearest = distance
    for (const a of this.actors.values()) if (a.visible) nearest = Math.min(nearest, a.nearest(c.position, forward))
    // The ground comes closest in one of the corners of the frame.
    for (let i = 0; i < 4; i++) {
      const x = (i & 1 ? slope : -slope) * c.aspect
      const y = i & 2 ? slope : -slope
      const depth = (c.position.y - this.groundY) / -(forward.y + right.y * x + up.y * y)
      if (depth > 0) nearest = Math.min(nearest, depth)
    }
    c.near = Math.max(0.004, distance * NEAR, nearest * (this.set ? NEAR_MARGIN.set : NEAR_MARGIN.open))
    c.updateProjectionMatrix()
  }

  private syncSet(shot: Shot, base: Shot) {
    const { set, lighting } = shot
    const floor = this.home.min.y - set.gap
    const raised = Math.abs(floor - this.groundY) > 1e-5
    if (raised) this.groundY = this.setContext.groundY = floor

    const id = setOf(shot)
    const build = setBuilder(id)
    if (!build && id !== 'none') loadSet(id, set.surface).then(this.invalidate, () => {})
    if (this.set && (this.set.id !== id || !build)) {
      this.scene.remove(this.set.model.root)
      this.set.model.dispose()
      this.set = null
    }
    if (build && !this.set) {
      this.set = { id, model: build(this.setContext, shot), layout: null }
      this.scene.add(this.set.model.root)
    }
    if (!this.set) return
    // Sets stand under the devices at rest, so an animation does not lay them out again.
    const next: Layout = { set, gobo: lighting.gobo, devices: base.devices, tracks: base.tracks }
    const last = this.set.layout
    if (last && !raised && (Object.keys(next) as (keyof Layout)[]).every((k) => next[k] === last[k])) return
    this.set.layout = next
    const { root } = this.set.model
    this.set.model.update(shot, this.setContext)
    adoptMaterials(root)
    markCasters(root, SET_CASTERS)
    this.lights.recast()
  }

  private syncShadow(shot: Shot, moved: boolean) {
    const { shadow: s, key } = shot.lighting
    const { uShadowAmount, uShadowColor } = this.shadow.uniforms
    uShadowAmount.value.set(s.enabled && key.enabled ? shadowDensity(shot.lighting) : 0, s.enabled ? s.contact : 0)
    uShadowColor.value.set(s.color)
    const { x, y, z } = this.lights.direction
    const now = [x, y, z, key.softness, this.groundY]
    if (moved || now.some((v, i) => Math.abs(v - this.baked[i]) > 1e-4)) {
      this.shadow.reset(this.present, this.bounds, this.groundY, this.lights.direction)
      this.baked = now
    }
    this.catcher.visible = s.enabled && !this.set
    const { extent } = this.shadow
    const { x: cx, y: cz } = this.shadow.uniforms.uShadowArea.value
    this.catcher.position.set(cx, this.groundY - 0.0005, cz)
    this.catcher.scale.set(2 * extent * GROUND, 1, 2 * extent * GROUND)
    this.wall.sync(shot, this.camera, this.bounds, this.subject, this.lights.direction, moved)
  }

  /**
   * Refines the baked ground shadow. Returns true while there is work left.
   * `first` is the light direction that a new shadow starts from.
   */
  bakeShadow(renderer: THREE.WebGLRenderer, budget: number, target = 96, first = 0): boolean {
    if (!this.shot?.lighting.shadow.enabled) return false
    const n = Math.min(budget, target - this.shadow.samples)
    if (n <= 0) return false
    const light = { direction: this.lights.direction, softness: this.shot.lighting.key.softness }
    this.shadow.bake(renderer, this.scene, light, n, first)
    return this.shadow.samples < target
  }

  /** Lights one of `total` sub-samples: a spot on the area of the key light, and some directions for occlusion. */
  lightSample(index: number, total: number, [u, v]: readonly [number, number]) {
    if (!this.shot) return
    this.sample = index
    this.lights.aim(u, v, this.shot.lighting.key.softness, { index, total })
    this.lights.occlude(index, total, this.restless > 1)
  }

  /** Back to the light of a realtime frame. */
  endSamples() {
    this.sample = null
    if (this.shot) this.lights.aim(0, 0, this.shot.lighting.key.softness)
    this.lights.occlude(null)
  }

  /** `backdrop` is the picture behind the devices, and `look` tells it from the next one. */
  beforeRender(renderer: THREE.WebGLRenderer, backdrop: THREE.Texture, look: string) {
    this.lights.room.look(renderer, backdrop, look, this.shot!)
    this.lights.room.stand(renderer, this.shadow, this.groundY, this.camera)
    this.set?.model.beforeRender?.(renderer, this.scene, this.camera)
    this.lights.glow.look(renderer, this.scene, this.sample)
    this.wall.render(renderer, this.scene)
  }

  /* ------------------------------------------------------------ queries */

  raycast(ndc: THREE.Vector2) {
    const ray = new THREE.Raycaster()
    ray.setFromCamera(ndc, this.camera)
    for (const hit of ray.intersectObject(this.devices, true)) {
      const found = [...this.actors].find(([, a]) => a.visible && contains(a.group, hit.object))
      if (!found) continue
      const [deviceId, actor] = found
      const slot = actor.model.screens.find((s) => s.mesh === hit.object)
      const local = hit.point.clone().applyMatrix4(actor.group.matrixWorld.clone().invert())
      const normal = (hit.face?.normal ?? new THREE.Vector3(0, 0, 1)).clone().transformDirection(hit.object.matrixWorld)
      return {
        deviceId,
        point: hit.point.toArray(),
        local: local.toArray(),
        normal: normal.toArray(),
        uv: slot && hit.uv ? screenPoint(hit.uv, actor.turned) : null,
        distance: hit.distance,
      }
    }
    return null
  }

  /** World placement of a rectangle on a screen, or null while the model of `d` is not on stage yet. */
  region(d: DeviceInstance, x: number, y: number, w: number, h: number, screen = 0): ScreenRegion | null {
    const actor = this.actors.get(d.id)
    const slot = actor?.type === d.model ? actor.model.screens[screen] : undefined
    return slot ? { ...screenRegion(slot, actor!.turned, x, y, w, h), lift: actor!.raised, floor: this.groundY } : null
  }

  screen(deviceId: string, n: number): ScreenSlot | undefined {
    return this.actors.get(deviceId)?.model.screens[n]
  }

  /** How far standing on the ground raised a device at rest. */
  lift(deviceId: string): number {
    return this.actors.get(deviceId)?.lift ?? 0
  }

  /** World position of a point on a device, in the frame that focus points live in. */
  worldPoint(deviceId: string, point: Vec3): Vec3 | null {
    const actor = this.actors.get(deviceId)
    return actor ? actor.group.localToWorld(spot.set(...point)).toArray() : null
  }

  /** Frees the shadow buffers of a shot that is not on screen, some 30 MB. They come back by themselves. */
  rest() {
    this.shadow.free()
    this.wall.free()
    this.lights.free()
  }

  dispose() {
    for (const a of this.actors.values()) a.dispose()
    this.set?.model.dispose()
    this.lights.dispose()
    this.shadow.dispose()
    this.wall.dispose()
    this.catcher.geometry.dispose()
    this.catcher.material.dispose()
  }
}

const spot = new THREE.Vector3()
const right = new THREE.Vector3()
const up = new THREE.Vector3()
const forward = new THREE.Vector3()

function contains(group: THREE.Object3D, o: THREE.Object3D | null): boolean {
  for (let at = o; at; at = at.parent) if (at === group) return true
  return false
}
