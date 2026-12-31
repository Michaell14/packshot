import type { Shot } from '@packshot/core'
import * as THREE from 'three'
import type { SetBuilder, SetContext } from '../contracts'
import { boulder } from './kit/boulder'
import type { Piece } from './kit/solids'
import { StageModel, footprint, groundGrid, horizon } from './kit/stage-set'
import type { SurfaceMaterial } from './kit/surface-material'
import { surfaceOn } from './kit/surfaces'

/** A split boulder with a level top. */
class Rock extends StageModel {
  protected readonly face: SurfaceMaterial
  private ground: SurfaceMaterial
  private stone: THREE.Mesh
  private floor: THREE.Mesh
  private built = ''

  constructor(ctx: SetContext) {
    super(ctx)
    this.face = this.surface({ occlusion: true }, true)
    this.ground = this.surface({ ground: true, catcher: true }, true)
    this.ground.opacity = 0
    this.stone = new THREE.Mesh(new THREE.BufferGeometry(), this.face.material)
    this.stone.castShadow = true
    this.floor = new THREE.Mesh(groundGrid(), this.ground.material)
    this.floor.renderOrder = -10
    this.root.add(this.stone, this.floor)
    this.sunken.push(this.stone, this.floor)
  }

  protected get casters() {
    return this.stone
  }

  protected layout(shot: Shot, ctx: SetContext) {
    const { set } = shot
    this.face.apply(surfaceOn(set.id, set.surface), set)
    this.ground.apply('matte', set)
    const f = footprint(shot, ctx)
    this.root.position.set(f.x, ctx.groundY, f.z)
    const flat = (Math.ceil(f.across * 4) / 8) * 1.02
    const key = `${flat},${set.scale}`
    if (key === this.built) return
    this.built = key
    const wide = Math.max(flat * 1.25, (flat * 1.3 + 0.45) * set.scale)
    const drop = (0.55 + wide * 0.34) * set.scale
    this.stone.geometry.dispose()
    this.stone.geometry = boulder({ flat, wide, deep: Math.max(flat * 1.15, wide * 0.84), drop })
    this.floor.position.y = -drop
    // The floor darkens as if a drum of about the same size stood on it.
    const drum: Piece = { kind: 'cylinder', center: [0, -drop / 2, 0], half: [wide * 0.92, drop / 2, wide * 0.92], edge: 0 }
    this.solids.outline([drum], -drop, drop * 0.8)
  }

  protected aim(camera: THREE.PerspectiveCamera) {
    const last = horizon(camera, this.ctx.groundY + this.floor.position.y)
    this.ground.fade(last, last + 0.06)
  }

  dispose() {
    this.stone.geometry.dispose()
    this.floor.geometry.dispose()
    super.dispose()
  }
}

export const rock: SetBuilder = (ctx) => new Rock(ctx)
