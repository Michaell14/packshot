import type { Shot } from '@packshot/core'
import * as THREE from 'three'
import type { SetBuilder, SetContext } from '../contracts'
import { StageModel, footprint, groundGrid, horizon } from './kit/stage-set'
import type { SurfaceMaterial } from './kit/surface-material'

/**
 * Bright backdrops go on below the devices. What is polished black next to them shows no light but theirs, and that
 * is what puts them on a floor instead of in front of a picture.
 */
const SHADE = {
  pars: /* glsl */ `
/** Room the devices take up on the floor. xy: middle, zw: half the size. */
uniform vec4 uStand;
uniform float uShadeReach;
`,
  light: /* glsl */ `
vec2 fromStand = max(abs(vWorld.xz - uStand.xy) - uStand.zw, 0.0) / uShadeReach;
float shade = 0.7 * near * exp(-dot(fromStand, fromStand));
rgb *= 1.0 - shade;
alpha += (1.0 - alpha) * shade;
`,
}

/** A polished floor under a moving backdrop. It mirrors that as well, so only the devices have to be drawn. */
class Mirror extends StageModel {
  protected readonly face: SurfaceMaterial
  private plane: THREE.Mesh
  private stand = { value: new THREE.Vector4() }
  private reach = { value: 1 }

  constructor(ctx: SetContext) {
    super(ctx)
    this.face = this.surface({
      ground: true,
      catcher: true,
      hook: { ...SHADE, body: '', uniforms: { uStand: this.stand, uShadeReach: this.reach } },
    })
    this.face.opacity = 0
    this.plane = new THREE.Mesh(groundGrid(), this.face.material)
    this.plane.renderOrder = -10
    this.root.add(this.plane)
    this.sunken.push(this.plane)
  }

  protected layout(shot: Shot, ctx: SetContext) {
    const { set, background } = shot
    this.root.position.y = ctx.groundY
    const f = footprint(shot, ctx)
    this.stand.value.set(f.x, f.z, f.width / 2, f.depth / 2)
    this.reach.value = 0.25 * Math.max(f.across, f.height)
    // Between white and the two colours that most of these floors are made of.
    const [base, second] = background.animated.colors
    const tint = this.mirror.uniforms.uMirrorTint.value.set(base).lerp(other.set(second), 0.5)
    tint.multiplyScalar(1 / Math.max(tint.r, tint.g, tint.b, 0.01)).lerp(white, 0.4)
    this.face.apply('polish', set)
  }

  protected aim(camera: THREE.PerspectiveCamera) {
    const last = horizon(camera, this.ctx.groundY)
    this.face.fade(last, last + 0.05)
  }

  dispose() {
    this.plane.geometry.dispose()
    super.dispose()
  }
}

const other = new THREE.Color()
const white = new THREE.Color(1, 1, 1)

export const mirror: SetBuilder = (ctx) => new Mirror(ctx)
