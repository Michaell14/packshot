import { type Shot, type Vec3, evaluateShot, resolveCamera, shotFraming } from '@packshot/core'

/**
 * The geometry behind a photograph that was taken apart. Every surface in it
 * is close enough to a plane, and on a plane both the depth and the place in
 * another picture follow from a handful of numbers.
 */

export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k]
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** A camera as its rays: `forward + x * right + y * up` for x and y from -1 to 1 across the frame. */
export interface View {
  eye: Vec3
  forward: Vec3
  right: Vec3
  up: Vec3
  /** Distance to the point the camera turns around. */
  distance: number
}

export interface Plane {
  point: Vec3
  normal: Vec3
}

/** A rectangle in space: a screen. */
export interface Panel extends Plane {
  up: Vec3
  width: number
  height: number
}

/** The camera of a shot at a moment, as the renderer places it. */
export function viewOf(shot: Shot, aspect: number, time = 0): View {
  const { anchor, radius } = shotFraming(shot, aspect)
  const { position, target, up, fov, distance } = resolveCamera(
    evaluateShot(shot, time).camera,
    anchor,
    radius,
    aspect,
    time,
  )
  const forward = scale(sub(target, position), 1 / distance)
  const slope = Math.tan(fov / 2)
  return {
    eye: position,
    forward,
    right: scale(cross(forward, up), slope * aspect),
    up: scale(up, slope),
    distance,
  }
}

/** The same viewpoint on film of another shape. `k` steps back from the picture, which is a shorter lens. */
export function reshape(view: View, from: number, to: number, k = 1): View {
  return { ...view, right: scale(view.right, (to / from) * k), up: scale(view.up, k) }
}

export const rayAt = ({ forward, right, up }: View, x: number, y: number): Vec3 =>
  add(forward, add(scale(right, x), scale(up, y)))

/** Where a point lands in the frame, and how deep it lies. */
export function project({ eye, forward, right, up }: View, p: Vec3) {
  const v = sub(p, eye)
  const depth = dot(v, forward)
  return { x: dot(v, right) / dot(right, right) / depth, y: dot(v, up) / dot(up, up) / depth, depth }
}

/** Three weights for (x, y, 1). */
export type Linear = [number, number, number]
/** Three rows of them, which take a place in the frame to a place on a surface once divided by the last. */
export type Projection = [Linear, Linear, Linear]

/** One over the depth of a plane, which is linear across the frame. */
export function inverseDepth({ eye, forward, right, up }: View, { point, normal }: Plane): Linear {
  const height = dot(normal, sub(point, eye))
  return [dot(normal, right) / height, dot(normal, up) / height, dot(normal, forward) / height]
}

export const depthAt = ([x, y, z]: Linear, fx: number, fy: number) => 1 / (x * fx + y * fy + z)

/** Dots the points of a plane, seen through `view`, with an axis that starts at `origin`. */
function along(view: View, inverse: Linear, origin: Vec3, axis: Vec3): Linear {
  const away = dot(axis, sub(view.eye, origin))
  return [
    dot(axis, view.right) + away * inverse[0],
    dot(axis, view.up) + away * inverse[1],
    dot(axis, view.forward) + away * inverse[2],
  ]
}

const blend = (a: Linear, b: Linear, k: number): Linear => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]

/** Finds a plane of the frame again in a picture of it taken as `plate`. Runs 0..1 from the bottom left. */
export function ontoPlate(view: View, plane: Plane, plate: View): Projection {
  const inverse = inverseDepth(view, plane)
  const on = (axis: Vec3) => along(view, inverse, plate.eye, axis)
  const w = on(plate.forward)
  const half = (axis: Vec3) => blend(scale(on(axis), 0.5 / dot(axis, axis)), w, 0.5)
  return [half(plate.right), half(plate.up), w]
}

/** Finds a place on a panel. Runs 0..1 from the top left. */
export function ontoPanel(view: View, panel: Panel): Projection {
  const inverse = inverseDepth(view, panel)
  const { point, normal, up, width, height } = panel
  const across = scale(cross(up, normal), 1 / width)
  const down = scale(up, -1 / height)
  return [
    blend(along(view, inverse, point, across), inverse, 0.5),
    blend(along(view, inverse, point, down), inverse, 0.5),
    inverse,
  ]
}

export function apply([a, b, c]: Projection, x: number, y: number): [number, number] {
  const at = (l: Linear) => l[0] * x + l[1] * y + l[2]
  return [at(a) / at(c), at(b) / at(c)]
}
