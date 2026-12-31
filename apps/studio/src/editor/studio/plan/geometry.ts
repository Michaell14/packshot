import {
  type Shot,
  type Vec3,
  deviceInfo,
  resolveCamera,
  rigFollows,
  shotFraming,
  standing,
} from '@packshot/core'
import { hull, partsOf } from '@/engine/layers/compose'

/**
 * A shot seen from above, the way photographers draw a set. The camera is
 * always at the bottom, so left in the plan is left in the picture. Lengths are
 * pixels, `x` to the right and `y` down, from the spot the camera aims at.
 *
 * Devices, their distances from each other and the edges of the picture beside
 * them are to scale. How far away the camera stands is not, or a long lens
 * would make everything else a speck: twice as far is always the same step.
 * From above, a raised camera is closer to the device, and over it for a flat lay.
 */
export interface Plan {
  /** Pixels per unit of the scene. */
  scale: number
  /** How far the camera is from the middle, and how much of that is left when it is seen from above. */
  reach: number
  camera: number
  /** Degrees above the floor it looks from. */
  pitch: number
  /** Half the width of the picture where the camera aims. */
  half: number
  /** Distance of the camera from there, and the size it is measured in. */
  distance: number
  radius: number
  devices: { id: string; color: string; parts: Point[][] }[]
  /** The device in the middle from its right side, around its own middle: towards the camera and down, in sizes of it. */
  side: { color: string; parts: Point[][] } | null
  /** What the lights are turned by in the plan. */
  turn: number
}
export type Point = [x: number, y: number]

const RAD = Math.PI / 180
/** Half of the first device, in pixels, when the picture is about as wide as it. */
const DEVICE = 33
/** Where the ends of the paper are. What the camera takes in goes between them, or it would seem to look past it. */
export const PAPER = { half: 122, y: -30 }
/** Where the camera stands, for the least and the greatest distance in sizes of the device. */
const NEAR = { sizes: 1, at: 30 }
const FAR = { sizes: 30, at: 94 }
const PER_LOG = (FAR.at - NEAR.at) / Math.log(FAR.sizes / NEAR.sizes)

const between = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))

/** Twice as far away takes this many pixels. The drawing moves less than the hand, so that the hand can be exact. */
const DOUBLE = 80

/** How many times as far away the camera is after a hand has moved it by `pixels`. */
export const steps = (pixels: number) => 2 ** (pixels / DOUBLE)

/** `now` is the shot at the moment that is drawn. */
export function planOf(shot: Shot, now: Shot, aspect: number): Plan {
  const framing = shotFraming(shot, aspect)
  const { radius } = framing
  const { target, fov, distance } = resolveCamera({ ...now.camera, shake: 0 }, framing.anchor, radius, aspect)
  const wide = Math.tan(fov / 2) * aspect * distance
  const reach = between(NEAR.at + PER_LOG * Math.log(distance / radius / NEAR.sizes), NEAR.at, FAR.at)
  const scale = Math.min(DEVICE / radius, (PAPER.half * reach) / (reach - PAPER.y) / wide)
  const yaw = now.camera.yaw * RAD
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)]
  const above = ([px, , pz]: Vec3): Point => {
    const [x, z] = [px - target[0], pz - target[2]]
    return [(x * cos - z * sin) * scale, (x * sin + z * cos) * scale]
  }
  const { rotation, followCamera, rig } = now.lighting
  const { pitch } = now.camera
  const devices = standing(now)
    .filter((d) => d.visible)
    .map((d) => {
      const { finishes } = deviceInfo(d.model)
      const { swatch } = finishes.find((f) => f.id === d.finish) ?? finishes[0]
      return { id: d.id, color: swatch, parts: partsOf(d) }
    })
  const along = followCamera ? now.camera.yaw : rigFollows(rig) ? shot.camera.yaw : 0
  return {
    scale,
    reach,
    camera: reach * Math.cos(pitch * RAD),
    pitch,
    half: wide * scale,
    distance,
    radius,
    devices: devices.map(({ parts, ...d }) => ({ ...d, parts: parts.map((points) => hull(points.map(above))) })),
    side: devices[0] ? { color: devices[0].color, parts: fromTheSide(devices[0].parts, sin, cos) } : null,
    turn: rotation + along - now.camera.yaw,
  }
}

/** Parts of a device as somebody sees them who stands to the right of the camera, in a circle of one. */
function fromTheSide(parts: Vec3[][], sin: number, cos: number): Point[][] {
  const seen = parts.map((points) => hull(points.map(([x, y, z]): Point => [x * sin + z * cos, -y])))
  const [xs, ys] = [0, 1].map((k) => seen.flat().map((p) => p[k]))
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const size = Math.hypot(right - left, bottom - top) / 2 || 1
  return seen.map((points) => points.map(([x, y]) => [(x - (left + right) / 2) / size, (y - (top + bottom) / 2) / size]))
}

/**
 * The floor the camera takes in, up to `end` above the middle. Level with the
 * device it sees all the way to the backdrop. The higher it is, the sooner its
 * picture ends on the floor, and from straight above it is the picture.
 */
export function coneOf({ reach, camera, half, pitch }: Plan, aspect: number, end: number): Point[] {
  const up = Math.abs(pitch) * RAD
  const high = reach * Math.sin(up)
  const corners = [-1, 1].flatMap((side) => {
    // A corner of the picture where the camera aims, and how many times as far its ray goes.
    const tall = (half / aspect) * side
    const [y, z] = [-tall * Math.sin(up), tall * Math.cos(up)]
    const floor = high > z ? high / (high - z) : Infinity
    const far = Math.min(floor, camera > y ? (camera + end) / (camera - y) : Infinity)
    return [-1, 1].map((x): Point => [x * half * far, camera + (y - camera) * far])
  })
  return hull([[0, camera], ...corners])
}

/** Raised further than this, a plane that faces the camera lies almost flat, and one line stands for it. */
const FLAT = 0.4
/** How close to the camera the line of the focus gets, and what it has to itself under a camera overhead. */
const APART = 14
const UNDER = 24

/** Where a plane in front of the lens crosses the plan. `depth` is measured from the camera. */
export function planeAt({ scale, reach, camera, half, distance, pitch }: Plan, depth: number, room: number) {
  const cos = Math.cos(pitch * RAD)
  // Seen from above, a plane that faces a raised camera is further from the middle than along the view.
  const y = between(((distance - depth) * scale) / Math.max(FLAT, cos), -room, Math.max(camera - APART, UNDER))
  return { y, half: (half * (reach - y * cos)) / reach }
}

/** The depth a plane has after a move of `pixels` towards the camera. */
export const depthAfter = ({ scale, distance, pitch }: Plan, depth: number, pixels: number) =>
  between(depth - (pixels / scale) * Math.max(FLAT, Math.cos(pitch * RAD)), distance * 0.05, distance * 4)

/* ------------------------------------------------------------------- hands */

/** Something to take hold of: a spot, or lines. */
export interface Hold<Name> {
  name: Name
  lines: (readonly (readonly [number, number])[])[]
  /** Half of what is seen of it. Everything inside is it, and nothing behind it. */
  size: number
  /** How far off it a pointer still has it. */
  reach: number
}

function away([x, y]: readonly [number, number], line: Hold<unknown>['lines'][number]): number {
  let least = Infinity
  line.forEach(([ax, ay], i) => {
    const [bx, by] = line[i + 1] ?? line[i]
    const [dx, dy] = [bx - ax, by - ay]
    const along = between(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1)
    least = Math.min(least, Math.hypot(x - ax - dx * along, y - ay - dy * along))
  })
  return least
}

/** Fingers are wider than arrows. */
const FINGER = 1.6

/** What a pointer has: the closest, and of two that cover each other the one with its middle closer. */
export function holdAt<Name>(at: readonly [number, number], holds: Hold<Name>[], finger = false): Name | null {
  let [found, edge, middle]: [Name | null, number, number] = [null, Infinity, Infinity]
  for (const { name, lines, size, reach } of holds) {
    const far = Math.min(...lines.map((line) => away(at, line)))
    // A line is all edge. Where one runs through a spot, the spot is meant, as the line goes on elsewhere.
    const off = size ? Math.max(0, far - size) : far + 1
    if (far > reach * (finger ? FINGER : 1) || off > edge || (off === edge && far >= middle)) continue
    ;[found, edge, middle] = [name, off, far]
  }
  return found
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** The first of some places for a label with nothing in it. Where all have something, the one with the least. */
export function freeSpot<B extends Box>(places: B[], taken: readonly (readonly [number, number])[], gap = 3): B {
  const inside = ({ x, y, w, h }: Box) =>
    taken.filter(([px, py]) => px > x - gap && px < x + w + gap && py > y - gap && py < y + h + gap).length
  const counts = places.map(inside)
  return places[counts.indexOf(Math.min(...counts))]
}
