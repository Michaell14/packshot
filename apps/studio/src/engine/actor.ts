import { type DeviceInstance, type DevicePose, deviceInfo, isTurned } from '@packshot/core'
import * as THREE from 'three'
import type { DeviceModel } from './contracts'
import { CasterBatch } from './lighting/caster-batch'
import { DEVICE_CASTERS, markCasters } from './lighting/casters'
import { adoptMaterials } from './lighting/light-shader'
import { measureEdges } from './lighting/measure-edges'
import { type Pane, panesOf } from './lighting/sheen'
import type { MaterialKit } from './materials'
import { Silhouette } from './silhouette'

const RAD = Math.PI / 180

const samePose = (a: DevicePose, b: DevicePose) =>
  a.lid === b.lid && a.unfold === b.unfold && a.strap === b.strap && a.tilt === b.tilt

const sameTriple = (a: readonly number[], b: readonly number[]) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2]

/** Rotation about the axis that faces the viewer. Landscape adds a quarter turn, top edge to the left. */
const roll = (d: DeviceInstance) => d.rotation[2] + (isTurned(d) ? 90 : 0)

const samePlace = (a: DeviceInstance, b: DeviceInstance) =>
  a.visible === b.visible &&
  a.scale === b.scale &&
  a.orientation === b.orientation &&
  sameTriple(a.position, b.position) &&
  sameTriple(a.rotation, b.rotation)

/** The points of a model in one pose. */
class Shape {
  /** Those that stand out furthest, each in its own direction. */
  readonly hull: THREE.Vector3[] = []
  /** Many more as x, y, z. One of them is the lowest, whichever way the model is turned. */
  readonly points: number[] = []

  measure(silhouette: Silhouette) {
    silhouette.measure(this.hull, this.points)
  }

  lowest({ elements: e }: THREE.Matrix4): number {
    const { points } = this
    let low = Number.POSITIVE_INFINITY
    for (let i = 0; i < points.length; i += 3)
      low = Math.min(low, e[1] * points[i] + e[5] * points[i + 1] + e[9] * points[i + 2])
    return low + e[13]
  }
}

/** Space a device takes up in the world. */
export class Extent {
  readonly box = new THREE.Box3()
  /** Holds the device whichever way it spins, so lights fitted to it stay calm. */
  readonly sphere = new THREE.Sphere()
  private local = new THREE.Box3()

  /** `shape` lies in the frame of `placement`. */
  fit(shape: Shape, placement: THREE.Matrix4) {
    const { hull } = shape
    this.box.makeEmpty()
    this.local.setFromPoints(hull)
    const { center } = this.sphere
    if (this.local.isEmpty()) center.set(0, 0, 0)
    else this.local.getCenter(center)
    let reach = 0
    for (const p of hull) {
      reach = Math.max(reach, p.distanceToSquared(center))
      this.box.expandByPoint(point.copy(p).applyMatrix4(placement))
    }
    // Contact has to be exact, and the hull only is where it knew which way is down.
    if (hull.length) this.box.min.y = shape.lowest(placement)
    center.applyMatrix4(placement)
    this.sphere.radius = Math.sqrt(reach) * placement.getMaxScaleOnAxis()
  }
}
const point = new THREE.Vector3()

/**
 * One device on the stage: its model, wearing a finish and a look, in a pose
 * and in its place. It only touches what differs from the last call.
 */
export class Actor {
  /** Id of the hardware this was built for. */
  readonly type: string
  /** Places the upright hardware. Its matrix is the frame that focus points live in. */
  readonly group = new THREE.Group()
  /** Where the device is now. */
  readonly now = new Extent()
  /** Where the document puts it, without animation. The ground is measured against this. */
  readonly rest = new Extent()
  private silhouette: Silhouette
  private batch: CasterBatch
  /** In the pose shown now. The same as `restShape` unless the pose is animated. */
  private shape: Shape
  private restShape = new Shape()
  private posedShape = new Shape()
  /** The place that belongs to `rest`. */
  readonly restPlace = new THREE.Group()
  /** Its screens in the resting pose, in its own frame. */
  panes: Pane[] = []
  private clay: THREE.MeshPhysicalMaterial
  /** What the finish painted, while a look covers it. */
  private covered = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>()
  /** Added to the height in the document, for a device that stands on the ground. */
  lift = 0
  /** Whether it keeps its feet on the ground while an animation bends or turns it. */
  private stays = false
  private screens: Set<THREE.Object3D>
  private look: DeviceInstance['look'] = 'real'
  private shown: DeviceInstance | null = null
  private base: DeviceInstance | null = null
  private finish: string

  constructor(
    readonly model: DeviceModel,
    d: DeviceInstance,
    private kit: MaterialKit,
  ) {
    this.finish = d.finish
    this.type = d.model
    this.shape = this.restShape
    this.group.add(model.root)
    this.clay = kit.clay()
    this.screens = new Set(model.screens.flatMap((s) => [s.mesh, ...(s.cutouts ?? [])]))
    for (const s of model.screens) for (const c of s.cutouts ?? []) c.traverse(lift)
    const { screen, screen2 = screen } = deviceInfo(d.model)
    for (const [i, slot] of model.screens.entries()) {
      const { notch = 0, height } = i ? screen2 : screen
      slot.roof = notch / height
    }
    this.settle()
    this.silhouette = new Silhouette(model.root)
    this.batch = new CasterBatch(model.root)
  }

  /** Whether the hardware lies on its side. */
  get turned() {
    return !!this.shown && isTurned(this.shown)
  }

  get visible() {
    return this.group.visible
  }

  /** How far above its `position` it is drawn, with its feet on the ground. */
  get raised() {
    return this.shown ? this.group.position.y - this.shown.position[1] : 0
  }

  /**
   * `base` is the device without animation. With `stays` its lowest point keeps its height however the device
   * bends and turns. Returns whether anything that casts a shadow changed.
   */
  sync(d: DeviceInstance, base: DeviceInstance, stays = false): boolean {
    const before = this.shown
    // Documents are never edited in place, so the same object means the same device.
    if (d === before && base === this.base && stays === this.stays) return false
    const refitted = this.dress(d)
    const reposed = this.pose(d.pose, base.pose, refitted)
    const rebased = reposed || !this.base || !samePlace(base, this.base)
    const moved = rebased || stays !== this.stays || !before || !samePlace(d, before)
    this.shown = d
    this.base = base
    this.stays = stays
    if (rebased) this.putRest(base)
    if (moved) this.put(d, base)
    return moved
  }

  /**
   * Sets the device down on a ground at that height, or leaves it where the
   * document puts it. Its pose and place at rest decide, so an animation can
   * still take it off the ground. Returns whether it moved.
   */
  stand(ground: number | null): boolean {
    const { shown, base } = this
    if (!shown || !base) return false
    const lift = ground === null ? 0 : ground - this.rest.box.min.y + this.lift + base.position[1]
    if (Math.abs(lift - this.lift) < 1e-6) return false
    this.lift = lift
    this.putRest(base)
    this.put(shown, base)
    return true
  }

  /** Points on it where the document puts it, as x, y, z. */
  restPoints(): number[] {
    const out = [...this.restShape.points]
    for (let i = 0; i < out.length; i += 3)
      point.fromArray(out, i).applyMatrix4(this.restPlace.matrixWorld).toArray(out, i)
    return out
  }

  private putRest(base: DeviceInstance) {
    place(this.restPlace, base, this.lift)
    this.rest.fit(this.restShape, this.restPlace.matrixWorld)
  }

  private put(d: DeviceInstance, base: DeviceInstance) {
    place(this.group, d, this.lift)
    if (this.stays) {
      const sunk = d.position[1] - base.position[1] + this.rest.box.min.y - this.shape.lowest(this.group.matrixWorld)
      if (Math.abs(sunk) > 1e-6) place(this.group, d, this.lift + sunk)
    }
    this.now.fit(this.shape, this.group.matrixWorld)
  }

  /** Depth of the part closest to a camera at `eye` that looks along `forward`. */
  nearest(eye: THREE.Vector3, forward: THREE.Vector3): number {
    let depth = Number.POSITIVE_INFINITY
    for (const p of this.shape.hull)
      depth = Math.min(depth, point.copy(p).applyMatrix4(this.group.matrixWorld).sub(eye).dot(forward))
    return depth
  }

  /**
   * Finish and look. A look covers whatever the finish painted, including
   * parts that only this finish has, so the two are always applied in order.
   * Materials with `userData.ownLook` belong to the picture and stay.
   * Returns whether the finish, and with it possibly the shape, changed.
   */
  private dress(d: DeviceInstance): boolean {
    this.clay.color.set(d.clayColor)
    const refit = d.finish !== this.finish
    if (!refit && d.look === this.look) return false
    for (const [mesh, material] of this.covered) mesh.material = material
    this.covered.clear()
    if (refit) this.model.setFinish(d.finish)
    if (d.look !== 'real') {
      const cover = d.look === 'clay' ? this.clay : this.kit.clear()
      this.model.root.traverse((o) => {
        const mesh = o as THREE.Mesh
        if (!mesh.isMesh || this.screens.has(mesh) || (mesh.material as THREE.Material).userData?.ownLook) return
        this.covered.set(mesh, mesh.material)
        mesh.material = cover
      })
    }
    this.finish = d.finish
    this.look = d.look
    this.settle()
    return refit
  }

  /** Registers new meshes and materials with the lights. */
  private settle() {
    adoptMaterials(this.model.root)
    measureEdges(this.model.root)
    markCasters(this.model.root, DEVICE_CASTERS)
  }

  /** Bends the model and measures it, both as it is now and at rest. */
  private pose(now: DevicePose, rest: DevicePose, refitted: boolean): boolean {
    const fresh = refitted || !this.shown || !this.base
    const restMoved = fresh || !samePose(rest, this.base!.pose)
    const nowMoved = fresh || !samePose(now, this.shown!.pose)
    if (!restMoved && !nowMoved) return false
    const animated = !samePose(now, rest)
    if (restMoved || !animated) this.bend(rest)
    if (restMoved) this.panes = panesOf(this.model, this.group)
    if (fresh) {
      this.silhouette.refresh()
      this.batch.refresh()
    }
    if (restMoved) this.restShape.measure(this.silhouette)
    if (animated) {
      this.bend(now)
      this.posedShape.measure(this.silhouette)
    }
    this.shape = animated ? this.posedShape : this.restShape
    this.batch.check()
    return true
  }

  private bend(pose: DevicePose) {
    this.model.setPose(pose)
    this.group.updateMatrixWorld(true)
  }

  dispose() {
    this.group.removeFromParent()
    this.batch.dispose()
    this.model.dispose()
    this.clay.dispose()
  }
}

/** How far cutouts are lifted off the picture, in world units. */
const LIFT = 0.004

/**
 * Cutouts float a few hundredths of a millimetre above the picture, and the
 * depth of their thinnest triangles is off by more than that once they are
 * smaller than a pixel. So they are drawn closer to the camera, shrunk towards
 * it by the same amount: they win the depth test and cover the same pixels.
 */
function lift(o: THREE.Object3D) {
  const real = new THREE.Matrix4()
  o.onBeforeRender = (_renderer, _scene, camera) => {
    real.copy(o.matrixWorld)
    if (!(camera as THREE.PerspectiveCamera).isPerspectiveCamera) return
    point.setFromMatrixPosition(camera.matrixWorld)
    const k = 1 - LIFT / Math.max(LIFT * 10, point.distanceTo(origin.setFromMatrixPosition(real)))
    toward.makeScale(k, k, k).setPosition(point.multiplyScalar(1 - k))
    o.matrixWorld.premultiply(toward)
  }
  o.onAfterRender = () => void o.matrixWorld.copy(real)
}
const origin = new THREE.Vector3()
const toward = new THREE.Matrix4()

function place(group: THREE.Group, d: DeviceInstance, lift: number) {
  group.visible = d.visible
  group.position.set(...d.position)
  group.position.y += lift
  group.rotation.set(d.rotation[0] * RAD, d.rotation[1] * RAD, roll(d) * RAD, 'YXZ')
  group.scale.setScalar(d.scale)
  group.updateMatrixWorld(true)
}
