import {
  type Camera,
  type DeviceInstance,
  type Shot,
  type Vec3,
  cornersOf,
  deviceInfo,
  deviceToWorld,
  isTurned,
  projector,
  resolveCamera,
  shotFraming,
  standing,
} from '@packshot/core'
import { MathUtils, Vector3 } from 'three'
import type { Half, Rect } from './arrange'

/** Where the devices of a shot are in a frame, and the camera that has them somewhere else in another. */

const { clamp, DEG2RAD } = MathUtils

/** Half the frame in units of half its short side. */
export const halfOf = (aspect: number): Half => ({ w: Math.max(1, aspect), h: Math.max(1, 1 / aspect) })

/** The angle of the lid laptops are measured at in the catalogue. */
const NATURAL_LID = 108

/** Corners of the parts of a device, the one with the screen first, in world space. Most are a single block. */
export function partsOf(d: DeviceInstance): Vec3[][] {
  const { anchor, family, ...info } = deviceInfo(d.model)
  const size = info.size.map((v) => v / 100)
  const world = (points: number[][]) => points.map((p) => deviceToWorld(d, p as Vec3))
  if (family !== 'laptop') {
    const signs = Array.from({ length: 8 }, (_, i) => [0, 1, 2].map((k) => ((i >> k) & 1) - 0.5))
    return [world(signs.map((s) => anchor.map((v, k) => v + s[k] * size[k])))]
  }
  // Laptops stand on their origin, and open around a hinge a little above it.
  const [width, height, depth] = size
  const natural = NATURAL_LID * DEG2RAD
  const lid = d.pose.lid * DEG2RAD
  const hinge = 0.05 * height
  const length = (height - hinge) / Math.sin(natural)
  const front = depth + length * Math.cos(natural) - 0.08
  const across = (...edges: [y: number, z: number][]) =>
    world(edges.flatMap(([y, z]) => [-0.5, 0.5].map((side) => [side * width, y, z])))
  return [across([hinge + length * Math.sin(lid), length * Math.cos(lid)], [hinge, 0]), across([0, 0], [0, front])]
}

/** Whether a panel stands on a foot, which is a lot narrower than the box around both. */
export const hasFoot = ({ model }: DeviceInstance) => deviceInfo(model).family === 'display' || model === 'tv'

/** `partsOf` for measuring how large something is in the picture. Nothing is there beside a foot. */
export const bodyOf = (d: DeviceInstance): Vec3[][] => (hasFoot(d) ? [cornersOf(d)] : partsOf(d))

export type Point = [x: number, y: number]

export function lens(shot: Shot, camera: Camera, aspect: number, t: number) {
  const { w, h } = halfOf(aspect)
  const project = projector(camera, shotFraming(shot, aspect), t)
  return (p: Vec3): Point => {
    const { x, y } = project(p)
    return [x * w, -y * h]
  }
}

export function boundsOf(points: Point[]): Rect {
  const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])]
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }
}

/** Outline around points, counted off anticlockwise. */
export function hull(points: Point[]): Point[] {
  const sorted = points.toSorted((a, b) => a[0] - b[0] || a[1] - b[1])
  const half = (list: Point[]) => {
    const out: Point[] = []
    for (const p of list) {
      while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop()
      out.push(p)
    }
    return out.slice(0, -1)
  }
  return [...half(sorted), ...half(sorted.toReversed())]
}
/** Twice what a triangle covers, with a sign for the way around it. */
export const turn = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
const within = (outline: Point[], p: Point) =>
  outline.every((a, i) => turn(a, outline[(i + 1) % outline.length], p) >= 0)

/** The part of an outline that is in the frame. */
export function clipped(outline: Point[], { w, h }: Half): Point[] {
  const sides: [axis: 0 | 1, limit: number, sign: 1 | -1][] = [[0, -w, 1], [0, w, -1], [1, -h, 1], [1, h, -1]]
  return sides.reduce((points, [axis, limit, sign]) => {
    const inside = (p: Point) => (p[axis] - limit) * sign >= 0
    return points.flatMap((b, i): Point[] => {
      const a = points.at(i - 1)!
      if (inside(a) === inside(b)) return inside(b) ? [b] : []
      const k = (limit - a[axis]) / (b[axis] - a[axis])
      const cut: Point = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]
      return inside(b) ? [cut, b] : [cut]
    })
  }, outline)
}

export interface Presence {
  /** What is seen of the outlines. Where they leave the frame it goes on to their end. */
  box: Rect
  /** Whether they leave the frame at the left, top, right and bottom. */
  leaves: [boolean, boolean, boolean, boolean]
}

/** Share of an edge outlines have to cross to leave the frame there. A corner that touches it does not. */
const CROSSING = 0.12
/** Most that is taken to be missing of outlines, as a multiple of what is seen. */
const HIDDEN = 1.5

export function presence(outlines: Point[][], frame: Half): Presence {
  const whole = boundsOf(outlines.flat())
  const seen = outlines.flatMap((o) => clipped(o, frame))
  if (!seen.length) return { box: whole, leaves: [false, false, false, false] }
  const box = boundsOf(seen)
  const crosses = (axis: 0 | 1, edge: number) => {
    const along = seen.flatMap((p) => (Math.abs(p[axis] - edge) < 1e-6 ? [p[1 - axis]] : []))
    return Math.max(...along) - Math.min(...along) > CROSSING * 2 * (axis ? frame.w : frame.h)
  }
  const leaves: Presence['leaves'] = [crosses(0, -frame.w), crosses(1, -frame.h), crosses(0, frame.w), crosses(1, frame.h)]
  const [left, top, right, bottom] = leaves
  // What reaches past the camera has no end. Beyond this it makes no difference how much is missing.
  const [w, h] = [HIDDEN * (box.x1 - box.x0), HIDDEN * (box.y1 - box.y0)]
  return {
    box: {
      x0: left ? Math.max(whole.x0, box.x0 - w) : box.x0,
      y0: top ? Math.max(whole.y0, box.y0 - h) : box.y0,
      x1: right ? Math.min(whole.x1, box.x1 + w) : box.x1,
      y1: bottom ? Math.min(whole.y1, box.y1 + h) : box.y1,
    },
    leaves,
  }
}

/** What the devices of an evaluated shot cover, in units of `Half`. */
export const outlinesOf = (shot: Shot, aspect: number, t: number): Point[][] =>
  standing(shot)
    .filter((d) => d.visible)
    .flatMap(partsOf)
    .map((points) => hull(points.map(lens(shot, shot.camera, aspect, t))))

/** Share of a box that lies on any of the outlines. */
export function covered({ x0, y0, x1, y1 }: Rect, outlines: Point[][]): number {
  const steps = [0.1, 0.3, 0.5, 0.7, 0.9]
  const points = steps.flatMap((i) => steps.map((k): Point => [x0 + (x1 - x0) * i, y0 + (y1 - y0) * k]))
  return points.filter((p) => outlines.some((o) => within(o, p))).length / points.length
}

/**
 * Moves the target and the distance until the devices are where they should
 * be. Sides that leave the frame only have to do that, not how far. `scale` is
 * how much larger things should get.
 */
export function aim(
  shot: Shot,
  camera: Camera,
  from: Half,
  to: Half,
  t: number,
  parts: Vec3[][],
  wanted: Presence,
  scale: number,
): Camera {
  const [before, aspect] = [from.w / from.h, to.w / to.h]
  const framing = shotFraming(shot, aspect)
  const { anchor, radius } = framing
  // World length of one unit of the frame at the target.
  const unit = ({ fov, distance }: { fov: number; distance: number }, a: number) =>
    (distance * Math.tan(fov / 2) * Math.min(1, a)) / radius
  const rig = (cam: Camera, a: number) => resolveCamera(cam, anchor, radius, a, t)
  const limited = (zoom: number) => clamp(zoom, 0.05, 40)
  const wider = unit(rig(camera, aspect), aspect) / unit(rig(camera, before), before)
  let cam = { ...camera, zoom: limited(camera.zoom * scale * wider) }
  const [left, top, right, bottom] = wanted.leaves
  for (let i = 0; i < 16; i++) {
    const see = lens(shot, cam, aspect, t)
    const { box } = presence(parts.map((points) => hull(points.map(see))), to)
    const ratios = [
      ...(left || right ? [] : [(wanted.box.x1 - wanted.box.x0) / (box.x1 - box.x0)]),
      ...(top || bottom ? [] : [(wanted.box.y1 - wanted.box.y0) / (box.y1 - box.y0)]),
    ]
    const k = ratios.length ? Math.min(...ratios) : 1
    const shift = (a: number, b: number, loose: boolean, other: boolean) =>
      loose === other ? (a + b) / 2 : loose ? b : a
    const dx = shift(wanted.box.x0 - box.x0, wanted.box.x1 - box.x1, left, right)
    const dy = shift(wanted.box.y0 - box.y0, wanted.box.y1 - box.y1, top, bottom)
    if (Math.abs(k - 1) < 1e-3 && Math.hypot(dx, dy) < 1e-3) break
    const now = rig(cam, aspect)
    const above = new Vector3(...now.up)
    const across = new Vector3(...now.target).sub(new Vector3(...now.position)).cross(above).normalize()
    const length = unit(now, aspect)
    const pan = above.multiplyScalar(dy * length).addScaledVector(across, -dx * length)
    cam = {
      ...cam,
      zoom: limited(cam.zoom * k),
      panX: cam.panX + pan.x,
      panY: cam.panY + pan.y,
      panZ: cam.panZ + pan.z,
    }
  }
  return cam
}

/** What some outlines cover. */
export const surfaceOf = (outlines: Point[][]) => {
  const inside = (o: Point[]) => o.reduce((sum, a, i) => sum + turn(a, o[(i + 1) % o.length], [0, 0]), 0)
  return outlines.reduce((sum, o) => sum + Math.abs(inside(o)) / 2, 0)
}

/** Two sides of the page a device shows, from its lower left corner, in world space. */
export function pageOf(d: DeviceInstance): [corner: Vec3, right: Vec3, up: Vec3] {
  const [face] = bodyOf(d)
  if (hasFoot(d)) return [face[1], face[5], face[0]]
  if (deviceInfo(d.model).family === 'laptop') return [face[2], face[3], face[0]]
  return isTurned(d) ? [face[6], face[4], face[7]] : [face[4], face[5], face[6]]
}
