import { type DeviceInfo, type DeviceInstance, type Shot, type StageSet, deviceInfo, isTurned } from '@packshot/core'
import * as THREE from 'three'
import type { SetContext, SetModel } from '../../contracts'
import { lightUniforms } from '../../lighting/light-shader'
import { PlanarReflection } from './reflection'
import { SolidShadow } from './solid-shadow'
import { Solids } from './solids'
import { SurfaceMaterial, type SurfaceOptions } from './surface-material'
import { textures } from './textures'

const RAD = Math.PI / 180

/** Where the devices stand, measured once per layout. */
export interface Footprint {
  x: number
  z: number
  /** Extents along the axes of the turned set, rounded up so small moves do not rebuild geometry. */
  width: number
  depth: number
  height: number
  /** Diameter of the circle that holds the devices, whichever way the set is turned. */
  across: number
  /** Devices or the set turn or travel during the shot, so this is the room they need. */
  moving: boolean
}

/**
 * Shared life cycle of all sets. A set places its parts in `layout`. This
 * class keeps materials, set shadows and the planar reflection in step.
 */
export abstract class StageModel implements SetModel {
  readonly root = new THREE.Group()
  protected readonly mirror = new PlanarReflection()
  protected readonly solids = new Solids()
  protected options!: StageSet
  /** Parts that lie in the mirror plane or below it. */
  protected readonly sunken: THREE.Object3D[] = []
  /** The surface whose own polish decides how much is mirrored. */
  protected abstract readonly face: SurfaceMaterial
  private solidShadow: SolidShadow | undefined
  private materials: SurfaceMaterial[] = []

  constructor(protected ctx: SetContext) {
    this.root.add(this.solids.group)
  }

  /** Creates a material wired to this set's shadows and reflection. */
  protected surface(
    options: Omit<SurfaceOptions, 'mirror' | 'solids' | 'solidShadow'>,
    shaded = false,
  ): SurfaceMaterial {
    if (shaded) this.solidShadow ??= new SolidShadow()
    const m = new SurfaceMaterial(this.ctx, {
      ...options,
      mirror: this.mirror,
      ...(shaded && { solids: this.solids, solidShadow: this.solidShadow }),
    })
    this.materials.push(m)
    return m
  }

  /** Positions and, when sizes changed, rebuilds the parts of the set. */
  protected abstract layout(shot: Shot, ctx: SetContext): void

  /** What casts shadows inside the set. */
  protected get casters(): THREE.Object3D {
    return this.solids.group
  }

  /** Part of the casters worth a shadow, when they are too large for one map. */
  protected get stage(): THREE.Sphere | undefined {
    return undefined
  }

  update(shot: Shot, ctx: SetContext) {
    this.ctx = ctx
    this.options = shot.set
    this.root.rotation.y = shot.set.rotation * RAD
    this.layout(shot, ctx)
    this.root.updateMatrixWorld(true)
    this.solids.sync()
    this.solidShadow?.fit(this.casters, this.stage)
  }

  beforeRender(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    for (const m of this.materials) m.sync(this.ctx, scene.environmentIntensity)
    this.aim(camera)
    // Even steps, a different one for every sub-sample, and never 0.
    const seed = camera.view?.enabled ? (lightUniforms.uShadowSpin.value + 0.5) % 1 : null
    textures.sharpen(renderer, seed !== null)
    this.solidShadow?.render(renderer, this.casters, this.ctx.light.key, seed)
    const { min, max } = this.ctx.bounds
    const touch = 0.04 * Math.max(1, min.distanceTo(max) / 2) ** 0.5
    this.mirror.uniforms.uMirrorFade.value.set(this.face.mirrorFade(this.options) / Math.max(max.y - min.y, 0.1), touch)
    const strength = this.face.mirrorStrength(this.options)
    const many = lightUniforms.uShadowTaps.value.y === 1
    this.mirror.render(renderer, scene, camera, this.ctx.groundY, strength, seed ?? 0, many, this.sunken)
  }

  /** Chance to adapt to the camera before anything is drawn. */
  protected aim(_camera: THREE.PerspectiveCamera) {}

  dispose() {
    this.mirror.dispose()
    this.solidShadow?.dispose()
    this.solids.dispose()
    for (const m of this.materials) m.dispose()
  }
}

const step = (v: number, size: number) => Math.ceil(v / size - 1e-6) * size

/**
 * Space the devices take up on the ground. Measured, unless something moves
 * them: then it is worked out from their sizes and from where they are half
 * way through the shot, so the set neither slides nor changes shape.
 */
export function footprint(shot: Shot, { bounds }: SetContext): Footprint {
  const moving = Object.keys(shot.tracks).some((path) => /^devices\..*\.(position|rotation|scale|pose)/.test(path))
  const box = moving ? reachOf(shot, bounds) : bounds
  const w = box.max.x - box.min.x
  const d = box.max.z - box.min.z
  const c = Math.abs(Math.cos(shot.set.rotation * RAD))
  const s = Math.abs(Math.sin(shot.set.rotation * RAD))
  const across = step(Math.hypot(w, d), 0.1)
  const spinning = 'set.rotation' in shot.tracks
  return {
    x: (box.min.x + box.max.x) / 2,
    z: (box.min.z + box.max.z) / 2,
    width: spinning ? across : step(w * c + d * s, 0.1),
    depth: spinning ? across : step(w * s + d * c, 0.1),
    height: step(box.max.y - box.min.y, 0.1),
    across,
    moving: moving || spinning,
  }
}

/** Size and centre of a device the way it is held. Lying on its side, its top edge is on the left. */
function held(d: DeviceInstance): Pick<DeviceInfo, 'size' | 'anchor'> {
  const { size, anchor } = deviceInfo(d.model)
  if (!isTurned(d)) return { size, anchor }
  return { size: [size[1], size[0], size[2]], anchor: [-anchor[1], anchor[0], anchor[2]] }
}

/** Room that holds every device in any pose its animation could give it. */
function reachOf({ devices, tracks, duration }: Shot, fallback: THREE.Box3): THREE.Box3 {
  const reach = new THREE.Box3()
  const point = new THREE.Vector3()
  const half = new THREE.Vector3()
  for (const d of devices) {
    if (!d.visible) continue
    const keys = (path: string) => tracks[`devices.${d.id}.${path}`] ?? []
    const { size, anchor } = held(d)
    const scales = keys('scale').map((k) => Number(k.v))
    const scale = scales.length ? Math.max(...scales) : d.scale

    const posed = Object.keys(tracks).some((path) => path.startsWith(`devices.${d.id}.pose`))
    const turned = (axis: number) => keys(`rotation.${axis}`).length > 0 || d.rotation[axis] !== 0
    const tumbles = posed || turned(0) || turned(2)
    if (tumbles) half.setScalar(Math.hypot(...size))
    else if (turned(1)) half.set(Math.hypot(size[0], size[2]), size[1], Math.hypot(size[0], size[2]))
    else half.set(...size)
    half.multiplyScalar(scale / 200)

    d.position.forEach((still, axis) => {
      let at = still
      let distance = Number.POSITIVE_INFINITY
      for (const k of keys(`position.${axis}`)) {
        const away = Math.abs(k.t - duration / 2)
        if (away >= distance || typeof k.v !== 'number') continue
        distance = away
        at = k.v
      }
      point.setComponent(axis, at + anchor[axis] * scale)
    })
    reach.expandByPoint(point.add(half))
    reach.expandByPoint(point.addScaledVector(half, -2))
  }
  return reach.isEmpty() ? fallback : reach
}

/** Half the width of level ground. Reaches past the far plane of a camera that frames a large display. */
export const GROUND_EXTENT = 400

/** Slope below the horizon at which level ground at `y` reaches the limit of what the camera draws. */
export const horizon = ({ position, far }: THREE.PerspectiveCamera, y: number) =>
  Math.max(0.002, (position.y - y) / (0.9 * Math.min(far, GROUND_EXTENT)))

/** Level ground as a grid that is dense around the origin, where depth of field needs vertices. */
export function groundGrid(cells = 64): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(2, 2, cells, cells).rotateX(-Math.PI / 2)
  const p = g.getAttribute('position')
  const spread = (v: number) => Math.sign(v) * Math.abs(v) ** 3 * GROUND_EXTENT
  for (let i = 0; i < p.count; i++) p.setXYZ(i, spread(p.getX(i)), 0, spread(p.getZ(i)))
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Number.POSITIVE_INFINITY)
  return g
}
