import type { StageSet } from '@packshot/core'
import * as THREE from 'three'
import type { SetContext } from '../../contracts'
import { remade } from '../../lighting/light-shader'
import { stain } from '../../lighting/room'
import { wallLightUniforms } from '../../lighting/wall-light'
import { filmUniforms, withLens } from '../../uniforms'
import type { PlanarReflection } from './reflection'
import type { SolidShadow } from './solid-shadow'
import {
  FRAGMENT_BRUSH,
  FRAGMENT_KEY,
  FRAGMENT_NORMAL,
  FRAGMENT_OUTPUT,
  FRAGMENT_PARS,
  FRAGMENT_POLISH,
  FRAGMENT_ROUGHNESS,
  FRAGMENT_SURFACE,
  LENS_BEHIND,
  VERTEX_PARS,
  VERTEX_PROJECT,
  YIELD_PARS,
} from './surface-shader'
import type { Solids } from './solids'
import { type Surface, loadSurface, surfaceNamed } from './surfaces'
import { textures } from './textures'

export interface SurfaceOptions {
  /** Level ground: textures project straight down and distance fades into the backdrop. */
  ground?: boolean
  /** Draws only shadow, screen light and reflections over the backdrop. */
  catcher?: boolean
  /** Uneven ground that dissolves with distance. */
  haze?: boolean
  /** The geometry has a `surface` attribute that shifts each part to its own piece of the texture. */
  offset?: boolean
  /** The top is wide enough to be glued up from staves. */
  boards?: boolean
  /** The geometry has an `occlusion` attribute. */
  occlusion?: boolean
  mirror: PlanarReflection
  solids?: Solids
  solidShadow?: SolidShadow
  /** GLSL that may change `diffuseColor`, `setRough` and `setNormal`, and then `rgb` and `alpha`, with its own uniforms. */
  hook?: { pars: string; body: string; light?: string; uniforms: Record<string, THREE.IUniform> }
}

const TILING = { plain: 0, scatter: 1, boards: 2, staves: 3, drift: 4 } as const
/** The set colour that leaves natural surfaces as they are. It is the default in the schema. */
const NEUTRAL = new THREE.Color('#e6e6e4')

/** Writes depth and nothing else, a hair behind the uneven ground that is drawn afterwards and gives way like it. */
export function depthOnly(uniforms: Record<string, THREE.IUniform>): THREE.Material {
  const m = new THREE.MeshBasicMaterial({
    colorWrite: false,
    transparent: true,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 4,
  })
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${YIELD_PARS}`)
      .replace('#include <project_vertex>', `giveWay(transformed);\n#include <project_vertex>\n${LENS_BEHIND}`)
  }
  m.customProgramCacheKey = () => 'depth-only'
  return withLens(m)
}

/**
 * The one material behind every set: any surface, on any shape, lit by the
 * rig, shaded by devices and by the set itself, and able to mirror both.
 */
export class SurfaceMaterial {
  readonly material: THREE.MeshPhysicalMaterial
  private uniforms = {
    tSurface: { value: null as THREE.Texture | null },
    tDetail: { value: null as THREE.Texture | null },
    uMean: { value: new THREE.Vector3(-1, -1, -1) },
    uTint: { value: new THREE.Color() },
    uGrain: { value: new THREE.Vector4(1, 1, 1, 0) },
    uCharacter: { value: new THREE.Vector4(0, 0, 1, 0.8) },
    uHorizon: { value: new THREE.Vector2(-1, -0.99) },
    uPool: { value: new THREE.Vector4() },
    uFalloff: { value: 0.4 },
    uLift: { value: 0 },
    uFlare: { value: 0.5 },
    uHaze: { value: 0 },
    /** x: height of the camera above the ground, y: one over its distance to the devices. */
    uYield: { value: new THREE.Vector2(1, 0) },
    uSun: { value: new THREE.Vector3() },
    uGround: { value: 0 },
    uLevel: { value: 1 },
  }
  /** Opacity and falloff as asked for, before surface and colour have their say. */
  private own = 1
  private lost = 0.4
  private name = ''
  private surface: Surface | null = null
  private held: THREE.Texture[] = []
  private disposed = false
  private color = new THREE.Color()

  constructor(
    private ctx: SetContext,
    private options: SurfaceOptions,
  ) {
    const { ground, catcher, haze, offset, occlusion, mirror, solids, solidShadow, hook } = options
    const m = new THREE.MeshPhysicalMaterial({ metalness: 0 })
    m.defines = {
      ...m.defines,
      TILING: 0,
      ...(ground && { FLAT_GROUND: '' }),
      ...(catcher && { CATCHER: '' }),
      ...(haze && { HAZE: '' }),
      ...(offset && { OFFSET_SURFACE: '' }),
      ...(occlusion && { BAKED_OCCLUSION: '' }),
      ...(solids && solidShadow && { HAS_SOLIDS: '' }),
    }
    if (ground || catcher || haze) {
      m.transparent = true
      m.blending = THREE.CustomBlending
      m.blendSrc = THREE.OneFactor
      m.blendDst = THREE.OneMinusSrcAlphaFactor
    }
    this.uniforms.uSun.value = ctx.light.direction
    m.onBeforeCompile = (shader) => {
      Object.assign(
        shader.uniforms,
        ctx.shadow.uniforms,
        mirror.uniforms,
        solids?.uniforms,
        solidShadow?.uniforms,
        hook?.uniforms,
        wallLightUniforms,
        filmUniforms,
        this.uniforms,
      )
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', VERTEX_PARS)
        .replace('#include <project_vertex>', VERTEX_PROJECT)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <clipping_planes_pars_fragment>', `${FRAGMENT_PARS}\n${hook?.pars ?? ''}`)
        .replace('#include <map_fragment>', FRAGMENT_SURFACE.replace('//SURFACE_HOOK', hook?.body ?? ''))
        .replace('#include <roughnessmap_fragment>', FRAGMENT_ROUGHNESS)
        .replace('#include <normal_fragment_maps>', FRAGMENT_NORMAL)
        .replace('#include <lights_physical_fragment>', FRAGMENT_BRUSH)
        .replace('#include <lights_fragment_begin>', FRAGMENT_KEY)
        .replace('#include <aomap_fragment>', FRAGMENT_POLISH)
        .replace('#include <opaque_fragment>', FRAGMENT_OUTPUT.replace('//LIGHT_HOOK', hook?.light ?? ''))
    }
    m.customProgramCacheKey = () => `surface${hook?.body ?? ''}${hook?.light ?? ''}`
    this.material = withLens(m)
  }

  /** Shows a surface as soon as its textures are there. Until then the previous one stays. */
  apply(name: string, set: StageSet, scale = 1) {
    if (name !== this.name) {
      this.name = name
      const surface = surfaceNamed(name)
      const files = [surface.map, surface.detail].filter((f) => typeof f === 'string')
      if (files.every((f) => textures.get(f))) this.use(surface)
      else
        loadSurface(name).then(
          () => {
            if (this.disposed || this.name !== name) return
            this.use(surface)
            this.tune(set, scale)
            this.ctx.invalidate()
          },
          // Keeps the previous look and tries again on the next change.
          () => {
            if (this.name === name) this.name = ''
          },
        )
    }
    this.tune(set, scale)
  }

  private use(s: Surface) {
    const m = this.material
    const map = s.map ? textures.get(s.map)! : null
    const detail = typeof s.detail === 'string' ? textures.get(s.detail)! : (s.detail?.() ?? null)
    const held = [map, detail].filter((t) => t !== null)
    for (const t of held) textures.retain(t)
    for (const t of this.held) textures.release(t)
    this.held = held
    this.surface = s
    this.uniforms.tSurface.value = map
    this.uniforms.tDetail.value = detail
    const d = { ...m.defines }
    const flag = (key: string, on: unknown) => {
      if (on) d[key] = ''
      else delete d[key]
    }
    flag('HAS_MAP', map)
    flag('HAS_DETAIL', detail)
    flag('PAINTED', s.painted)
    flag('WOOD', s.tiling === 'boards')
    flag('RIVEN', s.riven && this.options.offset)
    flag('CAST', s.height)
    if (s.height) d.CAST = (s.height * s.relief).toFixed(5)
    flag('FINE', s.fine)
    if (s.fine) d.FINE = s.fine.toFixed(2)
    flag('FROM', s.from)
    if (s.from) d.FROM = `vec2(${s.from.map((v) => v.toFixed(2))})`
    flag('VEINS', s.veins)
    if (s.veins) d.VEINS = `vec3(${s.veins.map((v) => v.toFixed(2))})`
    flag('SHADE', s.shade)
    if (s.shade) d.SHADE = s.shade.toFixed(2)
    // Solid parts are cut from one piece each. Only wide level tops are joined from boards.
    const { ground, boards, offset } = this.options
    const wide = ground ? s.tiling : s.tiling === 'boards' ? 'staves' : s.tiling
    d.TILING = TILING[ground || boards || !(offset || s.tiling === 'boards') ? wide : 'plain']
    // In another order they would make another shader.
    m.defines = Object.fromEntries(Object.entries(d).sort(([a], [b]) => (a < b ? -1 : 1)))
    if (s.painted || !s.mean) this.uniforms.uMean.value.setScalar(-1)
    else this.uniforms.uMean.value.set(...s.mean)
    m.ior = s.ior ?? 1.48
    m.specularIntensity = s.specular ?? 1
    m.metalness = s.metalness ?? 0
    m.anisotropy = s.anisotropy ?? 0
    m.sheen = s.sheen ?? 0
    m.sheenRoughness = 0.45
    remade(m)
  }

  private tune(set: StageSet, scale: number) {
    const s = this.surface
    if (!s) return
    const u = this.uniforms
    const tint = u.uTint.value.set(set.color)
    if (s.painted) {
      if (s.mean) tint.setRGB(tint.r / s.mean[0], tint.g / s.mean[1], tint.b / s.mean[2])
      this.material.sheenColor.set(set.color)
    } else {
      tint.setRGB(tint.r / NEUTRAL.r, tint.g / NEUTRAL.g, tint.b / NEUTRAL.b)
      if (s.tint) stain(tint, s.tint)
      if (s.color) tint.setRGB(tint.r * s.color[0], tint.g * s.color[1], tint.b * s.color[2])
    }
    // The slider rests at 0.6: below, everything gets glossier, above, the map fades to fully rough.
    const k = set.roughness
    const up = Math.max(0, (k - 0.6) / 0.4)
    u.uGrain.value.set(1 / (s.tile * scale), s.relief, k < 0.6 ? (k / 0.6) * s.roughness : s.roughness * (1 - up), up)
    const { r, g, b } = this.color.set(set.color)
    const light = 0.2126 * r + 0.7152 * g + 0.0722 * b
    u.uLift.value = s.painted ? 0.8 * Math.exp(-20 * light) : 0
    // White paper is lit until nothing of it is left but the shade of the devices.
    const white = s.painted ? THREE.MathUtils.smoothstep(light, 0.82, 0.97) : 0
    u.uFalloff.value = this.lost * (1 - white)
    tint.multiplyScalar(1 + 0.04 * white)
    u.uFlare.value = s.gloss ? 1.4 : 0.5
    u.uCharacter.value.x = s.gloss ?? 0
    u.uCharacter.value.y = s.glow ?? 0
    // Tinting the sheet makes it opaque.
    const pale = Math.min(r / NEUTRAL.r, g / NEUTRAL.g, b / NEUTRAL.b, 1)
    u.uCharacter.value.z = this.own * (1 - (this.options.ground ? (s.clear ?? 0) * pale : 0))
  }

  /** Strength of the planar reflection this surface wants. */
  mirrorStrength(set: StageSet): number {
    const own = this.surface?.mirror ?? 0
    return own + (1 - own) * set.reflection
  }

  /** How much a reflection fades over the height of the devices, unless somebody asked for a mirror. */
  mirrorFade(set: StageSet): number {
    return (this.surface?.fade ?? 0) * (1 - set.reflection)
  }

  /** 0 hides the ground itself, leaving shadows and reflections on the backdrop. */
  set opacity(v: number) {
    this.own = this.uniforms.uCharacter.value.z = v
  }

  /** 1 always shows the picked colour at its face value, 0 lets the rig over- or underexpose it. */
  set adaptation(v: number) {
    this.uniforms.uCharacter.value.w = v
  }

  /** 0 lights the whole set evenly, 1 leaves nothing but a pool of light around the devices. */
  set falloff(v: number) {
    this.lost = this.uniforms.uFalloff.value = v
  }

  /** Slopes below the horizon at which the ground is gone and fully there. */
  fade(from: number, to: number) {
    this.uniforms.uHorizon.value.set(from, to)
  }

  /** Distances from the camera at which uneven ground starts to dissolve and is gone. */
  dissolve(from: number, to: number) {
    this.uniforms.uHaze.value = from
    this.uniforms.uHorizon.value.set(0, to - from)
  }

  /** Uniforms of `depthOnly` for the same ground. */
  get yielding() {
    return { uYield: this.uniforms.uYield }
  }

  /** Keeps uneven ground below the look of a camera at this height and distance. */
  giveWay(height: number, distance: number) {
    this.uniforms.uYield.value.set(height, 1 / Math.max(distance, 1e-3))
  }

  /** Per-frame state. */
  sync({ groundY, bounds, light }: SetContext, level: number) {
    const size = Math.hypot(bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y, bounds.max.z - bounds.min.z)
    this.uniforms.uPool.value.set(
      (bounds.min.x + bounds.max.x) / 2 + light.direction.x * size * 0.8,
      groundY,
      (bounds.min.z + bounds.max.z) / 2 + light.direction.z * size * 0.8,
      1 / (3 + size * 3),
    )
    this.uniforms.uGround.value = groundY
    this.uniforms.uLevel.value = level
  }

  dispose() {
    this.disposed = true
    for (const t of this.held) textures.release(t)
    this.material.dispose()
  }
}
