import type { Shot } from '@packshot/core'
import * as THREE from 'three'
import type { SetBuilder, SetContext } from '../contracts'
import { withLens } from '../uniforms'
import { StageModel, footprint } from './kit/stage-set'
import type { SurfaceMaterial } from './kit/surface-material'
import { textures } from './kit/textures'

const ROOM = 'room.webp'

const ROOM_PARS = /* glsl */ `
varying vec3 vToward;
uniform sampler2D tRoom;
uniform float uLevel;
vec3 room(vec3 d) {
  // Product lenses see a sliver of a panorama. Three turns of it around the
  // desk put a whole window or shelf into that view, as if the room were deeper.
  vec2 angle = vec2(atan(d.x, -d.z), asin(d.y)) * 3.0;
  vec2 uv = vec2(angle.x / 6.2831853 + 0.74, 0.5 + clamp(angle.y / 3.14159265, -0.42, 0.24));
  // Stored with a plain gamma curve. Windows go well past white, so they still glow through a blur.
  return pow(textureLod(tRoom, uv, 0.0).rgb, vec3(2.2)) * 2.4;
}
`

/** Resolves once the room behind the desk can be drawn. */
export const loadRoom = () => textures.load(ROOM, false)

/** A table top in a bright room that is far out of focus. */
class Desk extends StageModel {
  protected readonly face: SurfaceMaterial
  private room: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>
  private level = { value: 1 }
  private view = textures.get(ROOM)!
  private built = ''

  constructor(ctx: SetContext) {
    super(ctx)
    this.face = this.surface({ offset: true, boards: true }, true)
    textures.retain(this.view)
    const m = new THREE.MeshBasicMaterial({ side: THREE.BackSide })
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uLevel = this.level
      shader.uniforms.tRoom = { value: this.view }
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vToward;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvToward = position;')
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${ROOM_PARS}`)
        .replace('#include <map_fragment>', 'diffuseColor.rgb = room(normalize(vToward)) * uLevel;')
    }
    m.customProgramCacheKey = () => 'room'
    this.room = new THREE.Mesh(new THREE.SphereGeometry(42, 48, 32), withLens(m))
    this.room.frustumCulled = false
    this.root.add(this.room)
  }

  protected layout(shot: Shot, ctx: SetContext) {
    const { set } = shot
    this.face.apply(set.surface, set)
    const f = footprint(shot, ctx)
    this.root.position.set(f.x, ctx.groundY, f.z)
    this.room.position.y = 4
    const key = `${f.width},${f.depth},${set.scale}`
    if (key === this.built) return
    this.built = key
    const half = Math.max(7, f.width * 0.5 + 3) * set.scale
    const front = f.depth / 2 + 1.7 * set.scale
    const deep = Math.max(3.6, f.depth / 2 + 2.4) * set.scale
    const thick = 0.28 * set.scale
    this.solids.build(
      [{ kind: 'box', center: [0, -thick / 2, front - deep], half: [half, thick / 2, deep], edge: 0.02, corner: 0.08 }],
      this.face.material,
      -1e3,
      0.5,
    )
    this.sunken.splice(0, this.sunken.length, this.solids.group)
  }

  beforeRender(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.level.value = scene.environmentIntensity
    super.beforeRender(renderer, scene, camera)
  }

  dispose() {
    textures.release(this.view)
    this.room.geometry.dispose()
    this.room.material.dispose()
    super.dispose()
  }
}

export const desk: SetBuilder = (ctx) => new Desk(ctx)
