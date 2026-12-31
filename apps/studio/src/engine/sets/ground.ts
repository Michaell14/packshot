import type { Shot } from '@packshot/core'
import * as THREE from 'three'
import type { SetBuilder, SetContext } from '../contracts'
import { StageModel, groundGrid, horizon } from './kit/stage-set'
import type { SurfaceMaterial } from './kit/surface-material'

/** Seamless ground: a cyclorama that dissolves into the backdrop, or a floor that runs to a hazy horizon. */
class Ground extends StageModel {
  protected readonly face: SurfaceMaterial
  private plane: THREE.Mesh

  constructor(
    ctx: SetContext,
    private endless: boolean,
  ) {
    super(ctx)
    this.face = this.surface({ ground: true })
    // A cove is lit evenly and shows its colour as picked, or it would not melt into the backdrop.
    this.face.adaptation = endless ? 0.8 : 1
    this.face.falloff = endless ? 0.3 : 0.14
    this.plane = new THREE.Mesh(groundGrid(), this.face.material)
    this.plane.renderOrder = -10
    this.root.add(this.plane)
    this.sunken.push(this.plane)
  }

  protected layout({ set }: Shot, ctx: SetContext) {
    this.root.position.y = ctx.groundY
    this.face.apply(set.surface, set, set.scale)
  }

  protected aim(camera: THREE.PerspectiveCamera) {
    const { bounds, groundY } = this.ctx
    const height = camera.position.y - groundY
    const last = horizon(camera, groundY)
    const dx = camera.position.x - (bounds.min.x + bounds.max.x) / 2
    const dz = camera.position.z - (bounds.min.z + bounds.max.z) / 2
    const slope = height / Math.max(Math.hypot(dx, dz) + bounds.max.x - bounds.min.x, 1e-3)
    // The cove starts right behind the devices, however steep the camera looks. Open ground takes longer.
    const reach = this.endless ? Math.max(0.05, slope * 0.62) : Math.min(0.3, slope * 0.95)
    this.face.fade(last, last + Math.max(0.01, reach))
  }

  dispose() {
    this.plane.geometry.dispose()
    super.dispose()
  }
}

export const cyclorama: SetBuilder = (ctx) => new Ground(ctx, false)
export const floor: SetBuilder = (ctx) => new Ground(ctx, true)
