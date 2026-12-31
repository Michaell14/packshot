import { evaluateShot } from './anim'
import { deviceInfo } from './catalog'
import { deviceToWorld, isClosed, isTurned, placedBy, projector, shotFraming, standing } from './framing'
import { type Point, hull, shareOf, surface } from './hull'
import type { Camera, DeviceInstance, DevicePose, Layer, Shot, Vec3 } from './schema'
import { RAD, lerp } from './vec'

/** What the devices and layers of a shot take up in the picture. Estimates, for whoever has no renderer. */

/** Lid angle a laptop is measured with, how far the lid then leans back for its height, and the height of the hinge. */
const MEASURED = 108
const LEAN = 0.34
const HINGE = 0.15

/**
 * Heights of an open strap around the loop it makes when it is closed: from the front over the top to the two tips, which
 * meet at the back, and along the longer half to the front again. It is this much narrower than the case, and lies this
 * deep.
 */
const FLAT = [0, 0.26, 0.6, 0.88, -1.46, -1, -0.6, -0.26]
const NARROW = 0.53
const DEEP = -0.12

/** Points that hold a device between them, on the hardware. A laptop has them where its lid is, a watch where its strap is. */
export function outline(model: string, { lid = MEASURED, strap = 1 }: Partial<DevicePose> = {}): Vec3[] {
  const { size, anchor, family } = deviceInfo(model)
  const [w, h, d] = size.map((v) => v / 200)
  const at = (x: number, y: number, z: number): Vec3 => [anchor[0] + x * w, anchor[1] + y * h, anchor[2] + z * d]
  const sides = [-1, 1]
  // Nothing is above a keyboard, and the origin is under the hinge, not where the camera looks.
  if (family === 'laptop') {
    const long = (2 * h - HINGE) / Math.sin(MEASURED * RAD)
    const front = 2 * d - 2 * h * LEAN
    const top: [number, number] = [Math.max(0, HINGE + long * Math.sin(lid * RAD)), long * Math.cos(lid * RAD)]
    return sides.flatMap((x): Vec3[] => [
      [x * w, ...top],
      [x * w, 0, 0],
      [x * w, 0, front],
    ])
  }
  // The panel of a display is thin over a deep foot.
  if (family === 'display' || model === 'tv')
    return sides.flatMap((x) => [at(x, 1, 0), at(x, -0.7, 0), at(x * 0.35, -1, -1), at(x * 0.35, -1, 1)])
  // A closed strap is a loop, with nothing in the corners of its box.
  if (family === 'watch')
    return sides.flatMap((x) =>
      FLAT.map((y, i) => {
        const [worn, onStrap] = [at(x, Math.sin((i * Math.PI) / 4), Math.cos((i * Math.PI) / 4)), i > 1 && i < 7]
        const open: Vec3 = [onStrap ? worn[0] * NARROW : worn[0], y, onStrap ? DEEP : worn[2]]
        return worn.map((v, k) => lerp(open[k], v, strap)) as Vec3
      }),
    )
  return sides.flatMap((x) => sides.flatMap((y) => sides.map((z) => at(x, y, z))))
}

/** A box in the picture, which goes from -1 to 1 both ways. `y` points up. */
export interface Box {
  x: number
  y: number
  halfWidth: number
  halfHeight: number
}

/** The middle of the picture, for the camera to aim at what has no place in it yet. */
export const MIDDLE: Box = { x: 0, y: 0, halfWidth: 0, halfHeight: 0 }

/** The camera further back, or closer. What it shows stays at its spot in the picture. */
export const steppedTo = (camera: Camera, zoom: number): Camera => ({
  ...camera,
  zoom: camera.zoom * zoom,
  panX: camera.panX / zoom,
  panY: camera.panY / zoom,
  panZ: camera.panZ / zoom,
})

/** Whether there is a device to be seen. Without one there is nothing that a camera could be moved for. */
export const showsDevice = ({ devices }: Pick<Shot, 'devices'>) => devices.some((d) => d.visible)

/**
 * Where the devices are in the picture at the start of a shot, or `t` seconds in through another `camera`. Not a number
 * without any, see `showsDevice`.
 */
export function coverage(shot: Shot, aspect: number, t = 0, camera = (c: Camera) => c): Box {
  const now = evaluateShot(shot, t)
  const project = projector(camera(now.camera), shotFraming(shot, aspect))
  const shown = standing(now).filter((d) => d.visible)
  return boxAround(shown.flatMap((d) => outline(d.model, d.pose).map(placedBy(d)).map((p) => project(p))))
}

function boxAround(points: { x: number; y: number }[]): Box {
  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  const [left, right] = [Math.min(...xs), Math.max(...xs)]
  const [bottom, top] = [Math.min(...ys), Math.max(...ys)]
  return { x: (left + right) / 2, y: (bottom + top) / 2, halfWidth: (right - left) / 2, halfHeight: (top - bottom) / 2 }
}

const GRID = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1]

/** The side a device faces people with, as it is in the picture at the start of a shot, and how much of it, 0 to 1. */
export function face(shot: Shot, deviceId: string, aspect: number): { box: Box; share: number } | null {
  const now = evaluateShot(shot, 0)
  const device = standing(now).find((d) => d.id === deviceId)
  if (!device) return null
  const { size, anchor, family } = deviceInfo(device.model)
  const [w, h, d] = size.map((v) => v / 200)
  // A laptop shows its screen at the back of its box, everything else at the front.
  const z = anchor[2] + (family === 'laptop' ? -d : d)
  const project = projector(now.camera, shotFraming(shot, aspect))
  const points = GRID.flatMap((x) =>
    GRID.map((y) => project(deviceToWorld(device, [anchor[0] + x * w, anchor[1] + y * h, z]))),
  )
  const inside = points.filter((p) => Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1)
  return { box: boxAround(points), share: inside.length / points.length }
}

/** The lower left, lower right and upper left corner of the page a device shows, in the world. Estimates, like `outline`. */
function pageOn(d: DeviceInstance): [Vec3, Vec3, Vec3] {
  const points = outline(d.model, d.pose).map(placedBy(d))
  const { family } = deviceInfo(d.model)
  if (family === 'laptop') return [points[1], points[4], points[0]]
  if (family === 'display' || d.model === 'tv') return [points[1], points[5], points[0]]
  return isTurned(d) ? [points[3], points[1], points[7]] : [points[1], points[5], points[3]]
}

/** Moments a film is looked at for its page, as shares of it. */
const LOOKS = [0, 0.25, 0.5, 0.75, 1]
/** Steps across and down a page. */
const STEPS = Array.from({ length: 41 }, (_, i) => i / 40)

/**
 * How much of the page of a shot with a single device leaves the picture at each side, 0 to 1, when most of it is in
 * there. Null for several devices, for a watch, and while nobody can see the page.
 */
export function pageCut(shot: Shot, aspect: number): Record<'left' | 'right' | 'top' | 'bottom', number> | null {
  const views = (moves(shot) ? LOOKS : [0]).flatMap((k) => {
    const now = evaluateShot(shot, k * shot.duration)
    const [device, second] = standing(now).filter((d) => d.visible)
    if (!device || second || isClosed(device) || deviceInfo(device.model).family === 'watch') return []
    const [corner, right, up] = pageOn(device)
    const project = projector(now.camera, shotFraming(shot, aspect), k * shot.duration)
    const isIn = (x: number, y: number) => {
      const p = project(corner.map((c, i) => c + (right[i] - c) * x + (up[i] - c) * y) as Vec3)
      return Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1
    }
    const across = STEPS.filter((x) => isIn(x, 0.5))
    const down = STEPS.filter((y) => isIn(across.length ? (across[0] + across.at(-1)!) / 2 : 0.5, y))
    if (!across.length || !down.length) return []
    return [{ left: across[0], right: 1 - across.at(-1)!, bottom: down[0], top: 1 - down.at(-1)! }]
  })
  const lost = ({ left, right, top, bottom }: (typeof views)[number]) => left + right + top + bottom
  return views.length ? views.reduce((a, b) => (lost(b) < lost(a) ? b : a)) : null
}

/** How far a box reaches from the middle of the picture, where 1 is the edge. */
export const reach = ({ x, y, halfWidth, halfHeight }: Box) => Math.max(Math.abs(x) + halfWidth, Math.abs(y) + halfHeight)

/** Part of the picture, in fractions of the frame from its top left corner. */
export interface Area {
  x0: number
  y0: number
  x1: number
  y1: number
}

/** The part around a point. */
export const around = (x: number, y: number, w: number, h: number): Area => ({ x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2 })

/** Roughly what a layer covers, for whoever cannot measure text. */
export function layerArea(l: Layer, aspect: number, picture = 1): Area {
  if (l.type === 'glass') return around(l.x, l.y, l.w / aspect, l.h)
  if (l.type === 'image') return around(l.x, l.y, (l.size * picture) / aspect, l.size)
  const em = l.size / aspect
  const linesOf = (text: string) => text.split('\n').map((line) => line.length * em * 0.52)
  const rowsOf = (widths: number[]) => widths.reduce((n, w) => n + (l.width ? Math.max(1, Math.ceil(w / l.width)) : 1), 0)
  const lines = linesOf(l.text)
  // Words that shrink to fit take little more room than the ones the size was chosen for.
  const most = l.fit === null ? Infinity : Math.max(2, rowsOf(linesOf(l.fit)) * 1.25)
  const rows = l.fit === l.text ? rowsOf(lines) : Math.min(rowsOf(lines), most)
  const w = l.width ? Math.min(l.width, Math.max(...lines)) : Math.max(...lines)
  const x = l.align === 'left' ? l.x + w / 2 : l.align === 'right' ? l.x - w / 2 : l.x
  return around(x, l.y, w, rows * l.size * l.leading)
}

/** How much two parts of the picture have in common. */
export const shared = (a: Area, b: Area) =>
  Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0))

/** How much of each visible device is inside the picture at a moment, 0 to 1. */
export function seenDevices(shot: Shot, aspect: number, t: number): { device: DeviceInstance; share: number }[] {
  const whole = { x0: 0, y0: 0, x1: 1, y1: 1 }
  const shown = shot.devices.filter((d) => d.visible)
  return outlinesAt(shot, aspect, t).map((points, i) => ({ device: shown[i], share: shareOf(whole, points) / Math.max(1e-9, surface(points)) }))
}

/** Whether the camera or a device moves in a shot. */
export const moves = (shot: Shot) => Object.keys(shot.tracks).some((p) => p.startsWith('camera.') || p.startsWith('devices.'))

/** A box as a part of the picture. */
export const areaOf = ({ x, y, halfWidth, halfHeight }: Box): Area => ({
  x0: (1 + x - halfWidth) / 2,
  x1: (1 + x + halfWidth) / 2,
  y0: (1 - y - halfHeight) / 2,
  y1: (1 - y + halfHeight) / 2,
})

/** The outline of each visible device in the picture, in fractions of the frame. */
export function outlinesAt(shot: Shot, aspect: number, t: number): Point[][] {
  const now = evaluateShot(shot, t)
  const project = projector(now.camera, shotFraming(shot, aspect), t)
  return standing(now)
    .filter((d) => d.visible)
    .map((d) => outline(d.model, d.pose).map(placedBy(d)).map(project))
    .map((points) => hull(points.map(({ x, y }): Point => [(1 + x) / 2, (1 - y) / 2])))
}

/**
 * How much of a part of the picture the devices share, at the moment they do most, and what they cover then. Moments that
 * do not count are left out. Null when they stay off it.
 */
export function onDevices(
  shot: Shot,
  aspect: number,
  area: Area,
  counts = (_: number) => true,
): { share: number; devices: Area; t: number } | null {
  const at = (t: number) => {
    const met = outlinesAt(shot, aspect, t).flatMap((points) => {
      const share = shareOf(area, points)
      return share ? [{ points, share }] : []
    })
    return { share: Math.min(1, met.reduce((sum, d) => sum + d.share, 0)), corners: met.flatMap((d) => d.points), t }
  }
  const moments = (moves(shot) ? [0, 0.25, 0.5, 0.75, 1] : [0]).map((k) => k * shot.duration).filter(counts).map(at)
  if (!moments.some((m) => m.share)) return null
  const { share, corners, t } = moments.reduce((a, b) => (b.share > a.share ? b : a))
  const [xs, ys] = [corners.map(([x]) => x), corners.map(([, y]) => y)]
  return { share, devices: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }, t }
}

/** As much of words or a picture on a device goes unmentioned: it is a guess, and corners are round. */
export const SLIGHT = 0.08

/** Whether a layer can be seen at a moment of a shot. */
export const isSeen = (shot: Shot, id: string) => {
  if (!shot.tracks[`layers.${id}.opacity`]) return () => true
  return (t: number) => evaluateShot(shot, t).layers.find((l) => l.id === id)!.opacity > 0.1
}

/** The words that lie on a device while they can be seen. Those behind one are there to be cut into. */
export const wordsOnDevices = (shot: Shot, aspect: number): Layer[] => layersOnDevices(shot, aspect, (l) => (l.type === 'text' ? 1 : null))

/** The same for all layers with a `picture`, which answers with the width over the height of an image. */
export const layersOnDevices = (shot: Shot, aspect: number, picture: (l: Layer) => number | null): Layer[] =>
  shot.layers.filter((l) => {
    const shape = l.visible && l.depth !== 'behind' && l.type !== 'glass' ? picture(l) : null
    return shape !== null && (onDevices(shot, aspect, layerArea(l, aspect, shape), isSeen(shot, l.id))?.share ?? 0) > SLIGHT
  })
