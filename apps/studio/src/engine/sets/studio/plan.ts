import * as THREE from 'three'
import type { Footprint } from '../kit/stage-set'

/**
 * Where everything in the room stands. Set space: the devices stand on the
 * origin, +Z is towards the camera and 1 unit is 100 mm, so this is a room
 * with real sizes: a table 75 cm high under a sheet 1.2 m wide.
 */
export interface Plan {
  /** Size of lamps, camera and boards next to real ones. Whoever sets up the shot picks it, devices do not change it. */
  size: number
  /** How far things stand from the middle, next to a table for a phone. Large devices push them away. */
  apart: number
  /** How much more there is to look over than on a table for a phone, in height. */
  over: number
  floor: number
  table: { half: number; back: number; front: number; thick: number }
  /** The sheet runs over the front edge, along the table and up behind it to the roll. */
  paper: { half: number; back: number; bend: number; top: number; lip: number; hem: number }
  roll: { y: number; z: number; radius: number }
  /** Grows with a large set and does not shrink with a small one. */
  room: number
  walls: { back: number; side: number; front: number; height: number }
  /** Where the spare rolls stand on the floor: clear of the table. */
  rack: readonly [x: number, z: number]
}

/** The largest devices that see nothing but paper around them on a table of normal size. */
const ROOMY = { across: 2.6, height: 2.6 }

type Subject = Pick<Footprint, 'across' | 'height'> & Partial<Pick<Footprint, 'depth'>>

export function planOf({ across, height, depth = 0 }: Subject, size: number): Plan {
  const large = Math.max(1, across / ROOMY.across, height / ROOMY.height)
  // Larger devices are looked at from further away, where less paper around them fills the picture.
  const spare = Math.sqrt(large)
  const over = Math.max(0, height - ROOMY.height) * size
  const bend = 2.9 * spare * size
  const flat = Math.max(2 * spare * size, depth / 2 + 0.3)
  const paper = {
    half: (1.3 * large + 5.1 * spare) * size,
    back: -flat - bend,
    bend,
    top: (2.6 + 6.8 * spare) * size + over,
    lip: 0.4,
    hem: -2.5,
  }
  const radius = 0.52
  const room = Math.max(1, spare * size)
  const wide = Math.max(1, large * size)
  return {
    size,
    apart: paper.half / 6.4,
    over,
    floor: -7.4,
    table: {
      half: paper.half + 0.75,
      back: paper.back + 0.4 * size,
      front: Math.max(4.5 * spare * size, depth / 2 + 1.5),
      thick: 0.3,
    },
    paper,
    roll: { y: paper.top + 0.35, z: paper.back - radius, radius },
    room,
    walls: { back: -23 * room, side: 27 * wide, front: 76 * wide, height: 44 * room },
    rack: [Math.min(0, 6.4 - paper.half) - 9.45, Math.min(0, paper.back + 4.9) - 8.4],
  }
}

/** A lamp as a rectangle that shines towards `u` × `v`, both half its size. */
export interface Lamp {
  at: THREE.Vector3
  u: THREE.Vector3
  v: THREE.Vector3
}

export const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)

/** Sheets that wait their turn, from left to right. Deep and pale ones, so the corner reads as colour even in the dark. */
export const SPARE = ['#f3dc8c', '#e0573b', '#2c4fb0', '#5f9c86', '#efe9df']
/** The rack they stand in: how far the rolls are apart, and how far it faces the camera. */
export const RACK = { pitch: 1.46, turn: 0.2, radius: 0.56 }

/** A point in the rack: across it, up from the floor and towards the front. */
export const inRack = ({ floor, rack }: Plan, x: number, y: number, z: number) =>
  v3(x, y, z).applyAxisAngle(v3(0, 1, 0), RACK.turn).add(v3(rack[0], floor, rack[1]))

/** They are as wide as the sheet in use, as long as somebody can still lift them. */
export const spareLength = ({ paper }: Plan) => Math.min(paper.half * 2, 9) + 0.5

/** Foot and head of a spare roll. No two lean quite the same way. */
export function spareRoll(plan: Plan, i: number): [foot: THREE.Vector3, head: THREE.Vector3] {
  const across = (i - (SPARE.length - 1) / 2) * RACK.pitch
  return [
    inRack(plan, across, 0.32, 0.12),
    inRack(plan, across + (((i * 7) % 5) - 2) * 0.03, 0.32 + spareLength(plan), -0.2),
  ]
}

/** The camera on the tripod looks at the devices. Next to a small table stands a small camera. */
export function viewer({ size, apart, over }: Plan): { at: THREE.Vector3; grow: number; aim: THREE.Matrix4 } {
  // Just outside the first picture of the website, and on the way back from it the first thing that comes into view.
  const at = v3(-7.6 * apart, 1.8 * size + over / 2, 11.6 * apart)
  const grow = Math.min(1, 0.45 + 0.55 * size)
  const aim = new THREE.Matrix4().lookAt(at, v3(0, 0.75 * size + over / 2, 0), v3(0, 1, 0)).scale(v3(grow, grow, grow))
  return { at, grow, aim: aim.setPosition(at) }
}

/** The display on its back, in its own space: the middle and both sides. */
export const DISPLAY = { at: [-0.12, -0.04, 0.362], size: [0.88, 0.57] } as const

/** Faces a lamp of the given half size from `at` to `toward`, upright unless it hangs overhead. */
export function aimLamp(lamp: Lamp, toward: THREE.Vector3, [w, h]: readonly [number, number]) {
  normal.subVectors(toward, lamp.at).normalize()
  up.set(0, 1, 0)
  if (Math.abs(normal.y) > 0.995) up.set(0, 0, -1)
  lamp.u.crossVectors(up, normal).normalize()
  lamp.v.crossVectors(normal, lamp.u).multiplyScalar(h)
  lamp.u.multiplyScalar(w)
}
const normal = v3()
const up = v3()
