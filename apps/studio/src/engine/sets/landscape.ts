import type { Shot } from '@packshot/core'
import * as THREE from 'three'
import type { SetBuilder, SetContext } from '../contracts'
import { Imprint } from './kit/imprint'
import { fbm, noise, smoothstep } from './kit/noise'
import { StageModel, footprint } from './kit/stage-set'
import { type SurfaceMaterial, depthOnly } from './kit/surface-material'
import { surfaceOn } from './kit/surfaces'
import { type Relief, type Settle, Terrain } from './kit/terrain'

/** Rounded fold at every whole `v` with a broader valley, the way heavier cloth falls. */
const pleat = (v: number) => {
  const c = 0.5 + 0.5 * Math.cos(v * Math.PI * 2)
  return c * c * (0.6 + 0.4 * c)
}

/** Folds that run along one direction, bend together, and swell up and die out along the way. */
function run(x: number, z: number, angle: number, width: number, seed: number) {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  const u = x * c + z * s
  const v = z * c - x * s
  const bent = v + noise(u * 0.16, v * 0.16, seed) * 2.6 + noise(u * 0.4, v * 0.4, seed + 3) * 0.5
  const swell = smoothstep(-0.35, 0.35, noise(u * 0.17 + 9, bent * 0.45, seed + 7))
  return { height: pleat(bent / width) * swell, swell }
}

/** Cloth let fall over a table: broad folds, and lighter ones where those fade. Satin is too smooth to crease. */
const folds: Relief = (x, z, out) => {
  const heavy = run(x, z, 0.45, 1.7, 3.9)
  const light = run(x, z, -0.25, 0.95, 13.1)
  const open = 1 - heavy.swell
  out[0] = heavy.height * 0.5 + light.height * 0.2 * open
  out[1] = run(x, z, 0.12, 0.7, 24.8).height * 0.06 + noise(x * 0.5, z * 0.5, 4.8) * 0.05
}

/**
 * Cloth on a soft table. A device sinks into it by its own weight, the cloth
 * swells up around it, small wrinkles come right up to it and the heavy folds
 * give way.
 */
const press: Settle = (apart, x, z, heavy, light) => {
  // It touches the body all around, before the edge of that rounds away from it.
  if (apart <= 0) return Math.max(-0.02, 0.012 + apart * 0.5)
  const swell = 0.045 * (1 - Math.exp(-apart / 0.07)) * (1 + 0.5 * noise(x * 1.7, z * 1.7, 8.3))
  return 0.012 + swell + heavy * smoothstep(0.02, 0.8, apart) + light * smoothstep(0, 0.22, apart)
}

/** Low dunes with rounded crests that grow taller with distance, so they frame the devices. */
const dunes: Relief = (x, z, out) => {
  const wx = x + noise(x * 0.16, z * 0.16, 6.6) * 2.4
  const wz = z + noise(x * 0.16, z * 0.16, 2.9) * 2.4
  const v = noise(wx * 0.1 + 0.4, wz * 0.21, 7.4) * 2.2
  const away = Math.hypot(x, z)
  // The grid gets coarser with distance and could not follow a crisp crest there.
  const round = 0.08 + away * 0.012
  // Where the noise changes sign lines run and branch like ridges.
  const ridge = Math.max(0, 1 - Math.sqrt(v * v + round * round))
  const swell = fbm(x * 0.12, z * 0.12, 4.4, 2)
  const tall = 0.25 + 0.75 * smoothstep(3, 9, away)
  out[0] = (ridge ** 1.7 * 1.5 + swell * 0.5 - 0.12) * tall
  out[1] = 0.05 * fbm(x * 0.8, z * 0.8, 1.3, 2)
}

/** Loose sand: a device sinks in by a good millimetre and pushes up a crumbling rim that stays below its screen. */
const sink: Settle = (apart, x, z, heavy, light) => {
  if (apart <= 0) return Math.max(-0.02, 0.016 + apart * 0.8)
  const crumbs = noise(x * 5, z * 5, 2.2) + 0.6 * noise(x * 13, z * 13, 6.1)
  const rim = Math.max(0, 0.011 + 0.011 * crumbs) * Math.exp(-(((apart - 0.045) / 0.045) ** 2))
  return 0.012 + rim + heavy * smoothstep(0.1, 3.3, apart) + light * smoothstep(0.05, 0.9, apart)
}

interface Land {
  relief: Relief
  settle: Settle
  /** How far from a device it still shapes the ground. */
  reach: number
  extent: number
  cells: number
  hook?: { pars: string; body: string }
}

/** Wind ripples: a long back and a short steep lee, wandering, and smoothed away next to devices. */
const RIPPLES = {
  pars: /* glsl */ `
float rippleHeight(vec2 p) {
  float wander = softNoise(p * 0.55) * 5.0 + softNoise(p * 1.3 + 9.0) * 1.3 + softNoise(p * 4.1 + 2.0) * 0.35;
  float t = fract((p.y * 13.0 + p.x * 2.2 + wander) / 6.2831853);
  float back = t / 0.72, lee = (1.0 - t) / 0.28;
  float h = min(back, lee);
  // Crests are sharp, troughs are rounded.
  return mix(h * h * (3.0 - 2.0 * h), h, 0.55) * (0.4 + 0.6 * softNoise(p * 0.4 + 31.0));
}
`,
  body: /* glsl */ `
vec2 rp = vSurface.xz;
float seen = (1.0 - smoothstep(0.03, 0.14, length(fwidth(rp)))) * smoothstep(0.35, 1.0, vOcclusion.y);
if (seen > 0.0) {
  float rh = rippleHeight(rp);
  vec2 slope = vec2(rippleHeight(rp + vec2(0.012, 0.0)) - rh, rippleHeight(rp + vec2(0.0, 0.012)) - rh) / 0.012;
  setNormal = normalize(setNormal - vec3(slope.x, 0.0, slope.y) * 0.058 * seen);
  // Coarse, pale grains gather on the crests.
  diffuseColor.rgb *= 1.0 + (0.3 * rh - 0.11) * seen;
}
`,
}

/** Uneven ground that gives way under the devices and dissolves into the backdrop far behind them. */
class Landscape extends StageModel {
  protected readonly face: SurfaceMaterial
  private mesh: THREE.Mesh
  /** Fills depth first, so that distant slopes do not show through the fading ones in front. */
  private front: THREE.Mesh
  private depth: THREE.Material
  private terrain: Terrain | null = null
  private built = ''
  /** What the ground was last laid for. */
  private settled: Imprint | null = null
  private size = 1

  constructor(
    ctx: SetContext,
    private land: Land,
  ) {
    super(ctx)
    const { hook } = land
    this.face = this.surface({ haze: true, occlusion: true, hook: hook && { ...hook, uniforms: {} } }, true)
    this.depth = depthOnly(this.face.yielding)
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.face.material)
    this.front = new THREE.Mesh(this.mesh.geometry, this.depth)
    this.front.renderOrder = -11
    this.mesh.renderOrder = -10
    this.mesh.castShadow = true
    this.root.add(this.front, this.mesh)
    this.sunken.push(this.front, this.mesh)
  }

  protected get casters() {
    return this.mesh
  }

  protected get stage() {
    return new THREE.Sphere(this.root.position, 9 * this.size)
  }

  protected layout(shot: Shot, ctx: SetContext) {
    const { set } = shot
    this.face.apply(surfaceOn(set.id, set.surface), set)
    const f = footprint(shot, ctx)
    this.root.position.set(f.x, ctx.groundY, f.z)
    this.size = Math.max(1, Math.max(f.width, f.height, f.depth) / 1.6)
    const { relief, settle, reach, extent, cells } = this.land
    const s = set.scale
    const wide = extent * Math.max(1, Math.ceil(f.across) / 4)
    const key = `${wide},${s}`
    if (key !== this.built) {
      this.built = key
      this.settled = null
      this.terrain?.dispose()
      const open: Relief = (x, z, out) => {
        relief(x / s, z / s, out)
        out[0] *= s
        out[1] *= s
      }
      this.terrain = new Terrain(open, wide, cells)
      this.mesh.geometry = this.front.geometry = this.terrain.geometry
    }
    const imprint = new Imprint(shot, ctx, f)
    if (imprint.matches(this.settled)) return
    this.settled = imprint
    this.terrain!.settle(imprint.distance, imprint.reach + reach, (apart, x, z, heavy, light) =>
      imprint.under(x, z, settle(apart, x, z, heavy, light)),
    )
  }

  protected aim(camera: THREE.PerspectiveCamera) {
    const { x, z } = this.root.position
    const subject = Math.hypot(camera.position.x - x, camera.position.z - z)
    this.face.giveWay(camera.position.y - this.ctx.groundY, subject)
    this.face.dissolve(subject + 2.5 * this.size, subject + 13 * this.size)
  }

  dispose() {
    this.terrain?.dispose()
    this.depth.dispose()
    super.dispose()
  }
}

export const fabric: SetBuilder = (ctx) =>
  new Landscape(ctx, { relief: folds, settle: press, reach: 0.85, extent: 18, cells: 360 })
export const sand: SetBuilder = (ctx) =>
  new Landscape(ctx, { relief: dunes, settle: sink, reach: 3.4, extent: 30, cells: 300, hook: RIPPLES })
