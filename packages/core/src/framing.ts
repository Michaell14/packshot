import { resolveCamera } from './camera'
import { deviceInfo } from './catalog'
import type { DeviceInfo } from './devices/types'
import type { Camera, DeviceInstance, DevicePose, Shot, Vec3 } from './schema'
import { RAD, add, clamp, cross, dot, lerp, sub, unit } from './vec'

/** Where things are in world space, and where the camera has to be to frame them. */

/** Whether a device can be held both ways: phones and tablets, and flip phones, which open tall. */
export function canTurn(model: string): boolean {
  const { family, screen } = deviceInfo(model)
  return family === 'phone' || family === 'tablet' || (family === 'foldable' && screen.height > screen.width)
}

/** Whether the hardware lies on its side, with its top edge to the left. */
export const isTurned = (d: Pick<DeviceInstance, 'model' | 'orientation'>) =>
  d.orientation === 'landscape' && canTurn(d.model)

/** Folded further than this, the cover screen is the one people see. */
const FOLDED = 0.3

/** Whether a foldable shows what is on its main screen on the one outside, because it is closed. */
export const isClosed = ({ model, pose, screen2 }: Pick<DeviceInstance, 'model'> & Partial<DeviceInstance>) =>
  !!deviceInfo(model).screen2 && !screen2 && !!pose && pose.unfold < FOLDED

/** Pixels of a device's screen the way it is held. */
export function screenSize(d: Pick<DeviceInstance, 'model' | 'orientation'>, second = false): DeviceInfo['screen'] {
  const info = deviceInfo(d.model)
  const screen = (second && info.screen2) || info.screen
  return isTurned(d) ? { width: screen.height, height: screen.width } : { ...screen }
}

/** Without a model, a placement is taken to be upright. */
type Placement = Pick<DeviceInstance, 'position' | 'rotation' | 'scale'> &
  Partial<Pick<DeviceInstance, 'model' | 'orientation'>>

const lies = ({ model, orientation }: Placement) => !!model && !!orientation && isTurned({ model, orientation })

/** Columns of a device's rotation matrix, in the engine's YXZ order. */
function deviceAxes(d: Placement): [Vec3, Vec3, Vec3] {
  const [rx, ry, rz] = d.rotation
  const [cx, sx] = [Math.cos(rx * RAD), Math.sin(rx * RAD)]
  const [cy, sy] = [Math.cos(ry * RAD), Math.sin(ry * RAD)]
  const [cz, sz] = [Math.cos(rz * RAD), Math.sin(rz * RAD)]
  const x: Vec3 = [cy * cz + sy * sx * sz, cx * sz, -sy * cz + cy * sx * sz]
  const y: Vec3 = [-cy * sz + sy * sx * cz, cx * cz, sy * sz + cy * sx * cz]
  const z: Vec3 = [sy * cx, -sx, cy * cx]
  // On its side, the right edge of the hardware points up and its top edge to the left.
  return lies(d) ? [y, [-x[0], -x[1], -x[2]], z] : [x, y, z]
}

/** Position on the upright hardware to world space, as the renderer places it. */
export const deviceToWorld = (d: Placement, p: Vec3): Vec3 => placedBy(d)(p)

/** `deviceToWorld` for many positions on one device. */
export function placedBy(d: Placement): (p: Vec3) => Vec3 {
  const [x, y, z] = deviceAxes(d)
  return (p) => add(add(add(d.position, x, p[0] * d.scale), y, p[1] * d.scale), z, p[2] * d.scale)
}

/** World position to the frame of the upright hardware, which is what `focus.point` is stored in. */
export function worldToDevice(d: Placement, p: Vec3): Vec3 {
  const v = sub(p, d.position)
  return deviceAxes(d).map((axis) => dot(v, axis) / d.scale) as Vec3
}

/** A placement that stands `lift` higher than its `position`. */
export function raised<T extends Pick<DeviceInstance, 'position'>>(d: T, lift: number): T {
  const [x, y, z] = d.position
  return lift ? { ...d, position: [x, y + lift, z] } : d
}

/** A rectangle on a device screen, in world space. */
export interface MotionRegion {
  center: Vec3
  normal: Vec3
  up: Vec3
  width: number
  height: number
  /** Seconds to rest here. */
  hold: number
  /** Second of the shot by which the camera is here. */
  at?: number | null
  deviceId?: string
  /** How far standing on the ground raised the device above its `position`. */
  lift?: number
  /** Height of the ground below. */
  floor?: number
  /** The whole screen the area sits on. Lets edge areas lean inwards rather than frame empty space. */
  screen?: { center: Vec3; width: number; height: number }
}

/** What normalised camera units mean for a shot. */
export interface MotionFraming {
  anchor: Vec3
  radius: number
  aspect: number
  /** Ground height. The camera stays above it. */
  floor?: number
  /** Keys land on whole frames of this rate. */
  fps?: number
}

/** Centre and radius of a watch with its strap laid out flat. */
const OPEN_STRAP: { anchor: Vec3; radius: number } = { anchor: [0, -0.25, -0.04], radius: 1.16 }

/** Framing centre and radius of a device in a pose. Only an open strap reaches further than the catalogue says. */
export function deviceFrame({ model, pose }: { model: string; pose: DevicePose }): { anchor: Vec3; radius: number } {
  const { family, anchor, radius } = deviceInfo(model)
  if (family !== 'watch' || pose.strap >= 1) return { anchor, radius }
  return {
    anchor: anchor.map((v, i) => lerp(OPEN_STRAP.anchor[i], v, pose.strap)) as Vec3,
    radius: lerp(OPEN_STRAP.radius, radius, pose.strap),
  }
}

/** Framing centre and radius of a shot: those of its first device, without animation. */
export function shotFraming(shot: Shot, aspect: number): MotionFraming {
  const first = shot.devices[0]
  if (!first) {
    const { anchor, radius } = deviceInfo('')
    return { anchor, radius, aspect }
  }
  const { anchor, radius } = deviceFrame(first)
  return { anchor: deviceToWorld(first, anchor), radius: radius * first.scale, aspect }
}

/** Lowest corner of the box around a device. */
export function lowest(d: DeviceInstance): number {
  const { size, anchor, family } = deviceInfo(d.model)
  // Laptops stand on their origin. The point the camera looks at is not the middle of their box.
  const middle: Vec3 = family === 'laptop' ? [anchor[0], size[1] / 200, anchor[2]] : anchor
  // Along each axis of the hardware one end of the box is the lower one.
  const down = deviceAxes(d).map((axis, k) => axis[1] * middle[k] - (Math.abs(axis[1]) * size[k]) / 200)
  return d.position[1] + (down[0] + down[1] + down[2]) * d.scale
}

/** Where the renderer has the ground while there is no device to put it under. */
const BARE = -0.5

/** What the ground lies under: the first device, and those placed by hand. */
const settled = (devices: readonly DeviceInstance[]) =>
  devices.length ? Math.min(...devices.filter((d, i) => !i || (!d.grounded && d.visible)).map(lowest)) : BARE

/** Height of the ground. Good for estimates, like `standing`. */
export const groundHeight = ({ devices, set }: Pick<Shot, 'devices' | 'set'>) => settled(devices) - set.gap

/**
 * Devices with a `position` that says where they are, also for those that
 * stand on the ground. Good for estimates. The renderer measures the real shape.
 */
export function standing({ devices }: Pick<Shot, 'devices'>): DeviceInstance[] {
  const ground = settled(devices)
  return devices.map((d, i) => (i && d.grounded ? raised(d, ground - lowest(d) + d.position[1]) : d))
}

/** Projects world points to -1..1 across the frame. `y` points up. */
export function projector(cam: Camera, { anchor, radius, aspect }: MotionFraming, t = 0) {
  const { position, target, up, fov } = resolveCamera(cam, anchor, radius, aspect, t)
  const forward = unit(sub(target, position))
  const right = unit(cross(forward, up))
  const slope = Math.tan(fov / 2)
  return (p: Vec3) => {
    const v = sub(p, position)
    const depth = dot(v, forward)
    const half = slope * Math.max(1e-6, depth)
    return { x: dot(v, right) / (half * aspect), y: dot(v, up) / half, depth }
  }
}

type Rect = Pick<MotionRegion, 'center' | 'normal' | 'up' | 'width' | 'height'>

function corners({ center, normal, up, width, height }: Rect): Vec3[] {
  const right = cross(up, normal)
  return [
    [-0.5, 0.5],
    [0.5, 0.5],
    [0.5, -0.5],
    [-0.5, -0.5],
  ].map(([x, y]) => add(add(center, right, x * width), up, y * height))
}

/** Bounding box of a rectangle in frame coordinates, -1..1. */
export function projectRegion(cam: Camera, framing: MotionFraming, region: Rect, t = 0) {
  return bounds(projector(cam, framing, t), region)
}

function bounds(project: ReturnType<typeof projector>, region: Rect) {
  const points = corners(region).map(project)
  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  const ds = points.map((p) => p.depth)
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    bottom: Math.min(...ys),
    top: Math.max(...ys),
    near: Math.min(...ds),
    far: Math.max(...ds),
  }
}

/** Closest the camera goes. Beyond this a screenshot is only pixels. */
const MAX_ZOOM = 32
const MIN_ZOOM = 0.1

/**
 * Solves distance and target so `region` fills `fill` of the frame from the
 * angle and lens in `view`. Areas near a screen edge sit slightly off-centre,
 * using the slack around them to show more device and less emptiness.
 */
export function frameRegion(
  region: MotionRegion,
  framing: MotionFraming,
  view: Camera,
  fill: number,
  shift: [number, number] = [0, 0],
): Camera {
  const { anchor, radius, aspect } = framing
  const right = cross(region.up, region.normal)
  const size = Math.max(region.height, region.width / aspect, 1e-4)
  const cam: Camera = { ...view, shake: 0, zoom: clamp((fill * radius) / size, MIN_ZOOM, MAX_ZOOM) }
  let target = region.center
  let aim = shift
  const place = () => {
    const pan = sub(target, anchor)
    cam.panX = pan[0] / radius
    cam.panY = pan[1] / radius
    cam.panZ = pan[2] / radius
  }
  const solve = () => {
    for (let i = 0; i < 14; i++) {
      place()
      const project = projector(cam, framing)
      const box = bounds(project, region)
      const distance = project(target).depth
      if (box.near < distance * 0.05) {
        cam.zoom *= 0.6
        continue
      }
      const extent = Math.max(box.right - box.left, box.top - box.bottom) / 2
      const zoom = clamp((cam.zoom * fill) / extent, MIN_ZOOM, MAX_ZOOM)
      const dx = (box.left + box.right) / 2 - aim[0]
      const dy = (box.top + box.bottom) / 2 - aim[1]
      const settled = Math.abs(zoom / cam.zoom - 1) < 1e-5 && Math.abs(dx) + Math.abs(dy) < 1e-5
      cam.zoom = zoom
      if (settled) break
      // Slide the target across the surface, so it stays the point the camera turns around.
      const eps = 1e-3 * radius
      const o = project(target)
      const a = project(add(target, right, eps))
      const b = project(add(target, region.up, eps))
      const m = [a.x - o.x, b.x - o.x, a.y - o.y, b.y - o.y].map((v) => v / eps)
      const det = m[0] * m[3] - m[1] * m[2]
      // Seen edge-on there is no surface to slide along.
      if (Math.abs(det) * distance * distance < 0.02) break
      target = add(target, right, (dx * m[3] - dy * m[1]) / det)
      target = add(target, region.up, (dy * m[0] - dx * m[2]) / det)
    }
    place()
  }
  solve()
  if (region.screen && fill < 1) {
    const area = projectRegion(cam, framing, region)
    const screen = projectRegion(cam, framing, { ...region, ...region.screen })
    const reach = (lo: number, hi: number, extent: number) =>
      clamp((Math.max(0, 1 - hi) - Math.max(0, lo + 1)) / 2, -0.6 * (1 - extent), 0.6 * (1 - extent))
    const x = reach(screen.left, screen.right, (area.right - area.left) / 2)
    const y = reach(screen.bottom, screen.top, (area.top - area.bottom) / 2)
    if (Math.abs(x) + Math.abs(y) > 0.01) {
      const centred = { ...cam }
      aim = [shift[0] + x, shift[1] + y]
      solve()
      // From a grazing angle some spots of the frame are out of reach for the area. Then it stays in the middle.
      const { left, right, bottom, top } = projectRegion(cam, framing, region)
      if (Math.abs(Math.max(right - left, top - bottom) / 2 / fill - 1) > 0.02) return centred
    }
  }
  return cam
}

/** Camera angles that look straight at a surface, and the roll that levels it. */
export function facing({ normal, up }: Rect, near: number) {
  const pitch = Math.asin(clamp(normal[1], -1, 1))
  // Lying flat, the normal says nothing about heading. The way the content points does.
  const steep = Math.abs(normal[1]) > 0.94
  const yaw = steep
    ? Math.atan2(-up[0] * Math.sign(normal[1]), -up[2] * Math.sign(normal[1]))
    : Math.atan2(normal[0], normal[2])
  const right: Vec3 = [Math.cos(yaw), 0, -Math.sin(yaw)]
  const level: Vec3 = [-Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch), -Math.cos(yaw) * Math.sin(pitch)]
  const turn = yaw / RAD
  return {
    yaw: turn + Math.round((near - turn) / 360) * 360,
    pitch: pitch / RAD,
    roll: Math.atan2(dot(up, right), dot(up, level)) / RAD,
  }
}
