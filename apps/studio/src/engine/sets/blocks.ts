import type { Shot } from '@packshot/core'
import * as THREE from 'three'
import type { SetBuilder, SetContext } from '../contracts'
import type { Piece } from './kit/solids'
import { type Footprint, StageModel, footprint, groundGrid, horizon } from './kit/stage-set'
import type { SurfaceMaterial } from './kit/surface-material'
import { surfaceNamed } from './kit/surfaces'

/** Bodies of a set around the devices. The plane they stand on is y = 0, centred under them. */
interface Plan {
  pieces: Piece[]
  /** Distance from that plane down to the floor. Without one the set hangs on a wall. */
  drop?: number
  /** Distance back to a wall. */
  wall?: number
  /** Size of the widest gap worth darkening. */
  reach: number
}

type Design = (f: Footprint, scale: number) => Plan

const DEG = Math.PI / 180

/** Half extents of a comfortable base: a margin that grows slower than the device. */
const margin = (size: number) => size * 0.56 + 0.2

/** Block from its top edge down, which is how these sets are drawn up. */
const slab = (
  [x, top, z]: [number, number, number],
  [w, h, d]: [number, number, number],
  edge: number,
  rest: Partial<Piece> = {},
): Piece => ({ kind: 'box', center: [x, top - h / 2, z], half: [w, h / 2, d], edge, ...rest })

const roundPlinth: Design = (f, scale) => {
  const r = margin(f.across) * scale
  const h = (0.26 + r * 0.24) * scale
  return {
    pieces: [slab([0, 0, 0], [r, h, r], 0.022, { kind: 'cylinder' })],
    drop: h,
    reach: 0.5 * h,
  }
}

const squarePlinth: Design = (f, scale) => {
  const x = margin(f.width) * scale
  const z = Math.max(margin(f.depth) * scale, x * 0.78)
  const h = (0.4 + x * 0.42) * scale
  return { pieces: [slab([0, 0, 0], [x, h, z], 0.018)], drop: h, reach: 0.5 * h }
}

/** Four blocks climbing away from the camera. The devices stand on the second one. */
const steps: Design = (f, scale) => {
  const tread = Math.max(0.75, f.depth + 0.36, f.width * 0.2) * scale
  // A row of devices is wide but not deep. Steps made for its depth alone look like planks next to it.
  const rise = (0.2 + Math.max(tread, f.width * 0.34 * scale) * 0.2) * scale
  const width = (f.width * 0.5 + Math.max(0.9, f.width * 0.45)) * scale
  const back = -2.6 * tread
  const pieces = [0, 1, 2, 3].map((i) => {
    const front = (1.55 - i) * tread
    return slab([0, (i - 1) * rise, (front + back) / 2], [width - i * 0.002, rise, (front - back) / 2], 0.012)
  })
  return { pieces, drop: 2 * rise, reach: rise * 0.9 }
}

/** Rough-cut slabs, each a little larger and turned a little further than the one above. */
const slabs: Design = (f, scale) => {
  const w = margin(f.width) * scale
  const d = Math.max(margin(f.depth) * scale, w * 0.7)
  const unit = Math.min(1.6, 0.6 + w * 0.35) * scale
  let top = 0
  const layers: [grow: number, height: number, turn: number, x: number, z: number][] = [
    [1, 0.15, 0, 0, 0],
    [1.1, 0.24, 5, 0.1, -0.05],
    [1.05, 0.13, -7, -0.13, 0.08],
    [1.24, 0.32, 3, 0.05, 0.02],
  ]
  const pieces = layers.map(([grow, height, turn, x, z]) => {
    const h = height * unit
    const p = slab([x * unit, top, z * unit], [w * grow, h, d * grow], 0.012, { turn: turn * DEG, corner: 0.03 })
    top -= h
    return p
  })
  return { pieces, drop: -top, reach: 0.22 * unit }
}

/** Two arches, one inside the other, behind a low round base. */
const arch: Design = (f, scale) => {
  const r = margin(f.across) * 1.1 * scale
  const base = 0.1 * scale + r * 0.05
  const x = Math.max(f.width * 0.62 + 0.42, f.height * 0.5) * scale
  const tall = Math.max(f.height * 1.42 * scale, x * 2.1) + base
  const deep = 0.16 + x * 0.12
  const front = -(f.depth / 2 + 0.24 + x * 0.12)
  const portal = (grow: number, z: number): Piece => ({
    kind: 'arch',
    center: [0, tall * (1 + (grow - 1) * 0.5) * 0.5 - base, z],
    half: [x * grow, tall * (1 + (grow - 1) * 0.5) * 0.5, deep],
    opening: x * grow - x * 0.27,
    edge: 0.02,
  })
  return {
    pieces: [
      slab([0, 0, 0], [r, base, r], 0.02, { kind: 'cylinder' }),
      portal(1, front - deep),
      portal(1.36, front - deep * 3.1),
    ],
    drop: base,
    reach: 0.4 * x,
  }
}

/** A board that floats on the wall. */
const shelf: Design = (f, scale) => {
  const wall = f.depth / 2 + 0.42 * scale
  const front = f.depth / 2 + 0.34 * scale
  const w = (f.width * 0.5 + Math.max(1.3, f.width * 0.4)) * scale
  return {
    pieces: [slab([0, 0, (front - wall) / 2], [w, 0.17 * scale, (front + wall) / 2], 0.012)],
    wall,
    reach: 0.9,
  }
}

/** Solid bodies before an invisible floor or wall that only shows their shadow, so any backdrop fits. */
class Blocks extends StageModel {
  protected readonly face: SurfaceMaterial
  private ground: SurfaceMaterial
  private back: SurfaceMaterial
  private floor: THREE.Mesh
  private wall: THREE.Mesh
  private built = ''

  constructor(
    ctx: SetContext,
    private design: Design,
  ) {
    super(ctx)
    this.face = this.surface({ offset: true }, true)
    this.ground = this.surface({ ground: true, catcher: true }, true)
    this.ground.opacity = 0
    this.back = this.surface({ catcher: true }, true)
    this.back.opacity = 0
    this.floor = new THREE.Mesh(groundGrid(), this.ground.material)
    this.wall = new THREE.Mesh(new THREE.PlaneGeometry(80, 80, 40, 40), this.back.material)
    this.floor.renderOrder = this.wall.renderOrder = -10
    this.root.add(this.floor, this.wall)
  }

  protected layout(shot: Shot, ctx: SetContext) {
    const { set } = shot
    this.face.apply(set.surface, set)
    this.ground.apply('matte', set)
    this.back.apply('matte', set)
    const f = footprint(shot, ctx)
    this.root.position.set(f.x, ctx.groundY, f.z)
    const riven = !!surfaceNamed(set.surface).riven
    const key = `${f.width},${f.depth},${f.height},${f.across},${set.scale},${riven}`
    if (key === this.built) return
    this.built = key
    const plan = this.design(f, set.scale)
    const { drop = 1e3, wall = 0 } = plan
    this.solids.build(plan.pieces, this.face.material, -drop, plan.reach, riven)
    this.floor.visible = plan.drop !== undefined
    this.floor.position.y = -drop
    this.wall.visible = plan.wall !== undefined
    this.wall.position.z = -wall
    this.sunken.splice(0, this.sunken.length, this.floor)
    plan.pieces.forEach(({ center, half }, i) => {
      if (center[1] + half[1] < 0.001) this.sunken.push(this.solids.group.children[i])
    })
  }

  protected aim(camera: THREE.PerspectiveCamera) {
    const last = horizon(camera, this.ctx.groundY + this.floor.position.y)
    this.ground.fade(last, last + 0.06)
  }

  dispose() {
    this.floor.geometry.dispose()
    this.wall.geometry.dispose()
    super.dispose()
  }
}

const blocks =
  (design: Design): SetBuilder =>
  (ctx) =>
    new Blocks(ctx, design)

export const SETS = {
  plinth: blocks(roundPlinth),
  'plinth-square': blocks(squarePlinth),
  steps: blocks(steps),
  slabs: blocks(slabs),
  arch: blocks(arch),
  shelf: blocks(shelf),
}
