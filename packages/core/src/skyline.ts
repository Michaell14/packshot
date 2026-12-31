import { evaluateShot } from './anim'
import { resolveCamera } from './camera'
import { outline } from './coverage'
import { deviceToWorld, groundHeight, shotFraming, standing } from './framing'
import type { View } from './inside'
import type { Shot, Vec3 } from './schema'
import { RAD, clamp, smoothstep } from './vec'

/** A sky that was painted in the backdrop down to where the ground ends, and other hardware in front of it. */

/** How far behind what it looks at the camera sees, and how much of that the ground takes. */
const DEPTH = 80
const REACH = 0.9
/** Water in a studio ends sooner, at a wall this many sizes of the devices behind them. */
const WALL = 9
/** From low above it the water goes on: below the first slope all the way, from the second on not at all. */
const LOW_WATER = [0.01, 0.05] as const

/** Slope below the level of the camera at which the wall behind the water stands on it. */
function wallAt(now: Shot, [x, , z]: Vec3, height: number): number {
  const points = standing(now).flatMap((d) => (d.visible ? outline(d.model).map((p) => deviceToWorld(d, p)) : []))
  if (!points.length) return 0
  const spans = [0, 1, 2].map((k) => points.map((p) => p[k])).map((v) => [Math.min(...v), Math.max(...v)])
  const [across, up, back] = spans.map(([from, to]) => to - from)
  const [midX, , midZ] = spans.map(([from, to]) => (from + to) / 2)
  const slope = height / (Math.hypot(x - midX, z - midZ) + WALL * Math.max(Math.hypot(across, back), up))
  return slope * smoothstep(...LOW_WATER, slope)
}

/** Where the ground ends in the picture `t` seconds in, from 0 at the top. The renderer has the same numbers in its sets. */
export function groundEnd(shot: Shot, aspect: number, t = 0): number {
  const now = evaluateShot(shot, t)
  const { anchor, radius } = shotFraming(shot, aspect)
  const { position, distance, fov } = resolveCamera(now.camera, anchor, radius, aspect)
  const height = position[1] - groundHeight(now)
  const far = Math.max(0, height) / (REACH * (distance + DEPTH))
  const slope = now.set.id === 'water' ? Math.max(far, wallAt(now, position, height)) : far
  return 0.5 + (0.5 * Math.tan(Math.atan(slope) - now.camera.pitch * RAD)) / Math.tan(fov / 2)
}

/** As close to the end of the ground as a colour is that was put there. */
const ON_IT = 0.03

/** Whether the sky in the backdrop was painted down to where the ground ends. */
export function meetsGround(shot: Shot, aspect: number, t = 0): boolean {
  const { type, gradient } = shot.background
  if (type !== 'gradient' || gradient.kind !== 'linear' || gradient.angle !== 180 || shot.set.id === 'none') return false
  const end = groundEnd(shot, aspect, t)
  return gradient.stops.some(({ pos }) => pos > 0 && pos < 1 && Math.abs(pos - end) < ON_IT)
}

/** Smaller shifts of the horizon than this nobody sees. */
const SAME = 0.004

/**
 * A sky that ended where the ground does in `before` still ends there in `after`, wherever the camera went for other
 * hardware. The colours above and below spread over the room they have now. `t` and `now` are the moments the two are
 * judged at.
 */
export function skyKept(before: View, { shot, aspect }: View, t = 0, now = t): Shot {
  if (shot.set.id === 'none' || !meetsGround(before.shot, before.aspect, t)) return shot
  const was = groundEnd(before.shot, before.aspect, t)
  const is = clamp(groundEnd(shot, aspect, now), 0.05, 0.95)
  const { gradient } = before.shot.background
  const moved = (pos: number) => Number((pos < was ? (pos * is) / was : 1 - ((1 - pos) * (1 - is)) / (1 - was)).toFixed(4))
  const stops = Math.abs(is - was) < SAME ? gradient.stops : gradient.stops.map((s) => ({ ...s, pos: moved(s.pos) }))
  if (stops.every((s, i) => s.pos === shot.background.gradient.stops[i]?.pos)) return shot
  return { ...shot, background: { ...shot.background, gradient: { ...shot.background.gradient, stops } } }
}
