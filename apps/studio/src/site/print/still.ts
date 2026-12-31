import { type Shot, type Vec3, deviceToWorld } from '@packshot/core'
import type { Body, Still } from './compositor'
import { type Panel, type Plane, type View, clamp, project, sub, viewOf } from './optics'
import { type Solid, slab } from './shadow'

/**
 * What the compositor has to know about hardware: which planes face the
 * camera, where the screen sits and what throws the shadow. Sizes in world
 * units of 100 mm, from the specs the renderer builds its models from.
 */

const RAD = Math.PI / 180

/** The finish of these photographs. Nothing that the compositor does not do too, so both come out the same. */
export const FINISH = {
  tone: 'natural' as const,
  bloom: { enabled: false },
  vignette: { enabled: false },
  grain: { enabled: false },
}

type Device = Shot['devices'][number]

/** Something flat on a device, in the frame of the device. */
interface Face {
  center: Vec3
  normal: Vec3
  up: Vec3
}

function onDevice(device: Device, { center, normal, up }: Face): Face {
  const origin = deviceToWorld(device, [0, 0, 0])
  const turn = (v: Vec3) => sub(deviceToWorld(device, v), origin)
  return { center: deviceToWorld(device, center), normal: turn(normal), up: turn(up) }
}

const planeOf = (device: Device, face: Face): Plane => {
  const { center, normal } = onDevice(device, face)
  return { point: center, normal }
}

const panelOf = (device: Device, face: Face, width: number, height: number): Panel => {
  const { center, normal, up } = onDevice(device, face)
  return { point: center, normal, up, width, height }
}

const solidOf = (device: Device, { center, normal, up }: Face, half: Vec3, corner: number): Solid => {
  const right: Vec3 = [
    up[1] * normal[2] - up[2] * normal[1],
    up[2] * normal[0] - up[0] * normal[2],
    up[0] * normal[1] - up[1] * normal[0],
  ]
  return slab(center, [right, up, normal], half, corner).map((p) => deviceToWorld(device, p))
}

interface Parts {
  planes: Plane[]
  solids: Solid[]
  screen?: Panel
}

const PHONE = { half: [0.3573, 0.748, 0.0398] as Vec3, corner: 0.135, screen: [0.6657, 1.4473] as const }

/** iPhone 17, seen from the front or from the back. */
export function phoneParts(device: Device, side: 'front' | 'back'): Parts {
  const upright: Face = { center: [0, 0, 0], normal: [0, 0, 1], up: [0, 1, 0] }
  const front: Face = { ...upright, center: [0, 0, PHONE.half[2]] }
  const back: Face = { ...upright, center: [0, 0, -PHONE.half[2]], normal: [0, 0, -1] }
  const solids = [solidOf(device, upright, PHONE.half, PHONE.corner)]
  if (side === 'back') return { planes: [planeOf(device, back)], solids }
  return { planes: [planeOf(device, front)], solids, screen: panelOf(device, front, ...PHONE.screen) }
}

const LAPTOP = { width: 1.563, half: 1.106, deck: 0.1285, hinge: -0.0195, screen: [3.024, 1.964] as const }

/** MacBook Pro 14: the lid with its screen, and the deck. */
export function laptopParts(device: Device): Parts {
  const lean = (device.pose.lid - 90) * RAD
  const normal: Vec3 = [0, Math.sin(lean), Math.cos(lean)]
  const up: Vec3 = [0, Math.cos(lean), -Math.sin(lean)]
  // Measured at 112 degrees. The barrel of the hinge turns around a point just below the deck.
  const pivot: Vec3 = [0, 0.0875, 0]
  const arm = [1.157, -0.0456]
  const center = pivot.map((p, i) => p + up[i] * arm[0] + normal[i] * arm[1]) as Vec3
  const lid: Face = { center, normal, up }
  const shell = center.map((p, i) => p - up[i] * 0.0705 - normal[i] * 0.0195) as Vec3
  const deck: Face = { center: [0, LAPTOP.deck, LAPTOP.hinge + LAPTOP.half], normal: [0, 1, 0], up: [0, 0, -1] }
  const base: Face = { ...deck, center: [0, 0.0725, deck.center[2]] }
  return {
    planes: [planeOf(device, lid), planeOf(device, deck)],
    solids: [
      solidOf(device, { ...lid, center: shell }, [LAPTOP.width, LAPTOP.half, 0.0195], 0.0935),
      solidOf(device, base, [LAPTOP.width, LAPTOP.half, 0.056], 0.0935),
    ],
    screen: panelOf(device, lid, ...LAPTOP.screen),
  }
}

/** Air around a body on the plates, for rounding and buttons its solids leave out. */
const AIR = 0.025
/** How far the renderer looks behind the target. */
const DEPTH = 80

/** Puts a still together. `parts` run from back to front. */
export function assemble(shot: Shot, aspect: number, parts: Parts[], share: number): Still {
  const view = viewOf(shot, aspect)
  const solids = parts.flatMap((p) => p.solids)
  const points = solids.flat()
  const ground = Math.min(...points.map((p) => p[1]))
  return {
    view,
    bodies: parts.map(({ planes, solids: own, screen }): Body => ({ planes, screen, box: boxOf(view, own.flat()) })),
    solids,
    ground,
    horizon: horizonOf(view, points, ground),
    lamp: { elevation: shot.lighting.key.elevation, softness: shot.lighting.key.softness, share },
  }
}

function boxOf(view: View, points: Vec3[]): Body['box'] {
  const at = points.map((p) => project(view, p))
  const [xs, ys] = [at.map((p) => p.x / 2 + 0.5), at.map((p) => p.y / 2 + 0.5)]
  const inside = (v: number) => clamp(v, 0, 1)
  return [
    inside(Math.min(...xs) - AIR),
    inside(Math.min(...ys) - AIR),
    inside(Math.max(...xs) + AIR),
    inside(Math.max(...ys) + AIR),
  ]
}

/** The cove of a cyclorama starts right behind the devices. */
export function horizonOf({ eye, distance }: View, points: Vec3[], ground: number): [number, number] {
  const range = (axis: 0 | 2) => {
    const values = points.map((p) => p[axis])
    return { middle: (Math.min(...values) + Math.max(...values)) / 2, size: Math.max(...values) - Math.min(...values) }
  }
  const [x, z] = [range(0), range(2)]
  const height = eye[1] - ground
  const last = Math.max(0.002, height / (0.9 * (distance + DEPTH)))
  const slope = height / (Math.hypot(eye[0] - x.middle, eye[2] - z.middle) + x.size)
  return [last, Math.max(last + 0.01, Math.min(0.3, slope * 0.95))]
}
