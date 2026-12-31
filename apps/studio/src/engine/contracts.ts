import type { DeviceInfo, DeviceInstance, DevicePose, Layer, Shot, Vec3 } from '@packshot/core'
import type * as THREE from 'three'
import type { GroundShadow } from './lighting/ground-shadow'
import type { MaterialKit } from './materials'
import type { MediaStore } from './media/media'

/**
 * Contracts between the engine and its plug-in modules (devices, rigs, sets,
 * backgrounds, layers). Each module lives in its own folder and is loaded on
 * demand, so the first frame never waits for a laptop keyboard it won't draw.
 */

/* ---------------------------------------------------------------- devices */

export interface ScreenSlot {
  /** The mesh that shows media. Its material must come from `kit.screen()`. */
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>
  /** Active area of the upright hardware in world units, for fitting and glow. */
  width: number
  height: number
  /** Cutout meshes (island, notch, punch hole) toggled by `device.cutout`. */
  cutouts?: THREE.Object3D[]
  /** Share of the height that belongs to a camera at the top. Pictures made for another display start below it. */
  roof?: number
}

export interface DeviceModel {
  /**
   * Root group. Local frame: the device faces +Z, +Y is up, +X is right, and
   * the origin is the centre of the body (laptops: centre of the hinge line on
   * the desk plane; displays: centre of the panel; watches: centre of the case).
   */
  root: THREE.Group
  /** First entry is the main screen. A foldable adds its cover display second. */
  screens: ScreenSlot[]
  /**
   * Flat panels that light should fall across, where the back of the main screen is not one. Empty objects that face
   * +Z, with axes that reach from the middle to the right and upper edge.
   */
  panels?: THREE.Object3D[]
  /** Apply lid angle, fold, tilt or strap. Must be cheap: it runs every frame. */
  setPose(pose: DevicePose): void
  /** Swap finish without rebuilding geometry. */
  setFinish(finish: string): void
  dispose(): void
}

export interface BuildContext {
  info: DeviceInfo
  kit: MaterialKit
}

export type DeviceBuilder = (ctx: BuildContext, finish: string) => DeviceModel

/* --------------------------------------------------------------- lighting */

export interface LightRig {
  id: string
  name: string
  /** Emissive studio geometry around the origin. Rendered once into a PMREM. */
  build(): THREE.Scene
  /** Suggested key light for this rig, used when a user picks it. */
  key?: { azimuth: number; elevation: number; intensity: number; softness: number }
}

/* ------------------------------------------------------------------- sets */

export interface SetContext {
  kit: MaterialKit
  /** Ground height in world units. */
  groundY: number
  /** Bounds of all devices where the document puts them. Animated devices leave them, the set does not follow. */
  bounds: THREE.Box3
  /** Bounds of all devices at the moment on show. */
  readonly now: THREE.Box3
  /** Blur of what is out of focus, 0 for none, and how far away what is sharp is, and what the camera turns around. */
  readonly lens: { strength: number; distance: number; target: number }
  /** Points on each visible device where the document puts it: x, y, z in the world, the lowest one among them. */
  points(): number[][]
  /** Device shadow and occlusion, baked in the plane at `groundY`. */
  shadow: GroundShadow
  /** `key` moves across its area while the image refines, `direction` always points at its centre. */
  light: { readonly key: THREE.DirectionalLight; readonly direction: THREE.Vector3 }
  /** Seconds since the shot began, and how long it is. */
  readonly clock: { readonly value: THREE.Vector2 }
  /** Ask the engine for a new frame, for example after a texture arrives. */
  invalidate(): void
}

export interface SetModel {
  root: THREE.Group
  /** Called when set options, gobo, devices, tracks or ground height change. */
  update(shot: Shot, ctx: SetContext): void
  /** Runs before each camera render. Planar reflections go here. */
  beforeRender?(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera): void
  dispose(): void
}

export type SetBuilder = (ctx: SetContext, shot: Shot) => SetModel

/* ------------------------------------------------------ passes over frame */

export interface FrameInfo {
  width: number
  height: number
  /** Seconds since the shot began, counting what was cut off its start. */
  time: number
  shot: Shot
}

export interface BackgroundPass {
  /** Draw the backdrop, linear HDR with premultiplied alpha, into the current render target. */
  render(renderer: THREE.WebGLRenderer, frame: FrameInfo): void
  /** True when the backdrop changes with time and must be redrawn each frame. */
  animated(shot: Shot): boolean
  dispose(): void
}

export interface LayersPass {
  /** True when anything would be drawn for this depth. */
  has(shot: Shot, depth: Layer['depth']): boolean
  /**
   * Composite layers of one depth over `input` into the current render target.
   * `front` layers run after grading on display-referred colour (encoded sRGB,
   * premultiplied). `behind` layers run on linear colour before the devices.
   */
  render(renderer: THREE.WebGLRenderer, input: THREE.Texture, frame: FrameInfo, depth: Layer['depth']): void
  /** Resolves once fonts and images needed by the shot are ready. */
  prepare(shot: Shot): Promise<void>
  /** Whether every text can be drawn in its own font. Loads those that are missing. */
  ready(shot: Shot): boolean
  dispose(): void
}

export interface ModuleContext {
  media: MediaStore
  invalidate(): void
}

/* ---------------------------------------------------------------- picking */

export interface Pick {
  deviceId: string
  /** World-space hit. */
  point: Vec3
  /** Hit in the frame of the upright hardware, whichever way it is held. */
  local: Vec3
  normal: Vec3
  /** Where on the picture, origin at its top left, when the hit is on a screen. */
  uv: [number, number] | null
  distance: number
}

/** World-space description of a rectangle on a device screen. */
export interface ScreenRegion {
  center: Vec3
  normal: Vec3
  up: Vec3
  width: number
  height: number
  /** How far standing on the ground raised the device above the `position` in the document. */
  lift?: number
  /** Height of the ground, as the stage measured it. */
  floor?: number
}

export type { DeviceInstance, Shot }
