import type { Camera, Vec3 } from './schema'

const RAD = Math.PI / 180

/** Vertical field of view for a full-frame equivalent focal length. */
export const lensToFov = (mm: number) => 2 * Math.atan(12 / mm)

export interface CameraRig {
  position: Vec3
  target: Vec3
  up: Vec3
  /** Vertical field of view in radians. */
  fov: number
  distance: number
}

/** Distance at which a sphere of radius `r` fits the frame. */
export function fitDistance(r: number, fovY: number, aspect: number): number {
  const half = fovY / 2
  const limit = aspect >= 1 ? half : Math.atan(Math.tan(half) * aspect)
  return r / Math.sin(limit)
}

/** Smooth, seedless handheld drift. */
function drift(t: number, seed: number) {
  return (
    Math.sin(t * 0.9 + seed) * 0.5 + Math.sin(t * 1.7 + seed * 2.3) * 0.3 + Math.sin(t * 3.1 + seed * 5.1) * 0.12
  )
}

/**
 * Turns normalised camera settings into world space.
 * `anchor` is the framing centre and `radius` the framing radius of the first device.
 */
export function resolveCamera(cam: Camera, anchor: Vec3, radius: number, aspect: number, t = 0): CameraRig {
  const fov = lensToFov(cam.lens)
  const distance = fitDistance(radius, fov, aspect) / cam.zoom
  const wobble = cam.shake * 1.2
  const yaw = (cam.yaw + drift(t, 1.3) * wobble) * RAD
  const pitch = (cam.pitch + drift(t, 4.7) * wobble * 0.7) * RAD
  const roll = (cam.roll + drift(t, 8.9) * wobble * 0.35) * RAD
  const cp = Math.cos(pitch)
  const dir: Vec3 = [Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp]
  const target: Vec3 = [
    anchor[0] + cam.panX * radius,
    anchor[1] + cam.panY * radius,
    anchor[2] + cam.panZ * radius,
  ]
  const position: Vec3 = [
    target[0] + dir[0] * distance,
    target[1] + dir[1] * distance,
    target[2] + dir[2] * distance,
  ]
  // Camera basis from yaw and pitch, then rolled.
  const right: Vec3 = [Math.cos(yaw), 0, -Math.sin(yaw)]
  const up0: Vec3 = [-Math.sin(yaw) * Math.sin(pitch), cp, -Math.cos(yaw) * Math.sin(pitch)]
  const c = Math.cos(roll)
  const s = Math.sin(roll)
  const up: Vec3 = [up0[0] * c + right[0] * s, up0[1] * c + right[1] * s, up0[2] * c + right[2] * s]
  return { position, target, up, fov, distance }
}
