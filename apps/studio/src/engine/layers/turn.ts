import type { Rect } from './arrange'

/**
 * Finds a small turn of the camera that lets a device fill a frame of another
 * shape. One that lies there reaches across a wide picture from corner to
 * corner. In a tall one the same angle leaves it small and low, while from a
 * little further round it reaches up. Knows nothing but what the device looks
 * like from each side.
 */

/** Degrees the camera goes around, up and over. */
export interface Turn {
  yaw: number
  pitch: number
  roll: number
}

/** What a device looks like from somewhere, in any one unit of length. */
export interface Sight {
  box: Rect
  /** What its outline covers. */
  area: number
  /** How large the page on its screen is where it is squeezed most. Negative from behind. */
  read: number
  /** How far the lines on that page climb, in degrees. */
  slope: number
}

/** What a scene allows. */
export interface Freedom {
  /** Whether the camera may look down from higher up. */
  rise: boolean
  /** Whether it may lean. */
  lean: boolean
}

const YAWS = Array.from({ length: 21 }, (_, i) => (i - 10) * 2)
const PITCHES = [0, 4, 8]
const ROLLS = [0, -3, 3]
/** What a degree has to gain in area, as a share of it. */
const COST = { yaw: 0.012, pitch: 0.02, roll: 0.03 }
/** Least of its slant that a page keeps. Without any, a picture taken from the side turns into a plan. */
const SLANT = 0.3

/** How much larger something gets in a room, up to the first side it touches. */
const growth = ({ x0, y0, x1, y1 }: Rect, [w, h]: readonly [number, number]) => Math.min(w / (x1 - x0), h / (y1 - y0))

/**
 * The turn that shows a device largest in a room of some width and height, or
 * null when that is the way it is. Its page is never harder to read than before,
 * at none of the moments that `sights` answers for.
 */
export function bestTurn(
  sights: (turn: Turn) => Sight[],
  room: readonly [number, number],
  { rise, lean }: Freedom,
): Turn | null {
  const start = sights({ yaw: 0, pitch: 0, roll: 0 })
  // A picture of the back has no page to go by.
  if (start.some((s) => s.read <= 0)) return null
  const first = start.map((s) => growth(s.box, room))
  let best: { turn: Turn; score: number } | null = null
  for (const pitch of rise ? PITCHES : [0]) {
    for (const roll of lean ? ROLLS : [0]) {
      for (const yaw of YAWS) {
        const turn = { yaw, pitch, roll }
        const now = sights(turn)
        const k = now.map((s) => growth(s.box, room))
        const holds = now.every((s, i) => {
          const was = start[i]
          return s.read * k[i] >= was.read * first[i] && Math.abs(s.slope) <= Math.abs(was.slope) + 0.5
        })
        if (!holds || now[0].slope * Math.sign(start[0].slope) < SLANT * Math.abs(start[0].slope)) continue
        const gain = Math.log((now[0].area * k[0] ** 2) / (start[0].area * first[0] ** 2))
        const score = gain - COST.yaw * Math.abs(yaw) - COST.pitch * pitch - COST.roll * Math.abs(roll)
        if (score > (best?.score ?? 0)) best = { turn, score }
      }
    }
  }
  return best?.turn ?? null
}
