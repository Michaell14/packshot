/** Where the opening move puts things on the page. Plain arithmetic, no DOM. */

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export type Point = [x: number, y: number]
export type Place = [x: number, y: number, z: number]

/** Three rows of four: how far across the picture a place is, how far down, and how far away. */
export type Camera = number[]

/** Where a camera sees something, in fractions of the picture. */
export const through = (camera: Camera) => (p: Place): Point => {
  const row = (r: number) => camera[r * 4] * p[0] + camera[r * 4 + 1] * p[1] + camera[r * 4 + 2] * p[2] + camera[r * 4 + 3]
  const depth = row(2)
  return [row(0) / depth, row(1) / depth]
}

/** The move as `build/moves.ts` writes it into the page: a camera for every frame, and the places it looks at. */
export interface Track {
  /** Width by height of every frame. */
  ratio: number
  duration: number
  fps: number
  /** Seconds on the timeline. */
  times: number[]
  cameras: Camera[]
  /** Top, middle and foot of the phone. */
  phone: Place[]
  /** Corners of the first frame, carried back to the paper. */
  words: Place[]
  /** Corners of the front of the phone. */
  body: Place[]
  /** The sheet of paper: its left and right edge, and its way from the roll to the hem as [height, depth]. */
  sheet: { sides: [left: number, right: number]; line: [y: number, z: number][] }
  /** The same for the underside of the roll, which the sheet hides almost everywhere. */
  under: [y: number, z: number][]
  /** Corners of the display on the back of the camera, which shows the sheet. */
  display: Place[]
}

/** One frame: everything the track knows, as this camera sees it. */
export interface Frame {
  t: number
  /** Middle and height of the phone. */
  x: number
  y: number
  size: number
  words: Point[]
  body: Point[]
  /** The small screen on the back of the camera. */
  display: Point[]
  /** Outline of the sheet: down its left side from the roll, then up the right one. */
  sheet: Point[]
}

export interface Move {
  ratio: number
  duration: number
  fps: number
  frames: Frame[]
  /** How far down the sheet the points of its outline are, from 0 at the roll to 1 at the hem. */
  along: number[]
  track: Track
}

export function follow(track: Track): Move {
  const { ratio, duration, fps, times, cameras, phone, words, body } = track
  const { sides, line } = track.sheet
  const [left, right] = sides.map((x) => line.map(([y, z]): Place => [x, y, z]))
  /** The roll hides what is behind its highest point. The outline starts there. */
  const outline = (view: (p: Place) => Point) => {
    const [down, up] = [left.map(view), right.map(view)]
    const top = down.reduce((best, [, y], i) => (y < down[best][1] ? i : best), 0)
    for (const side of [down, up]) side.fill(side[top], 0, top)
    return [...down, ...up.reverse()]
  }
  const lengths = line.map(([y, z], i) => (i ? Math.hypot(y - line[i - 1][0], z - line[i - 1][1]) : 0))
  const whole = lengths.reduce((a, b) => a + b)
  let sum = 0
  const along = lengths.map((length) => (sum += length) / whole)
  const frames = cameras.map((camera, i) => {
    const view = through(camera)
    const [top, [x, y], foot] = phone.map(view)
    let sheet: Point[] | undefined
    return {
      t: times[i],
      x,
      y,
      size: foot[1] - top[1],
      words: words.map(view),
      body: body.map(view),
      display: track.display.map(view),
      // Most of the work, and at first only a few frames are asked for it.
      get sheet() {
        return (sheet ??= outline(view))
      },
    }
  })
  return { ratio, duration, fps, frames, along, track }
}

/**
 * Which part of a picture stays when the window has another shape: the phone and its ground in the first, the lamps
 * and the rolls in the last. `landing.css` has the same for the stills.
 */
const KEEP = { first: 0.6, last: 0.15 }
/** From this shape on, people change the paper with the rolls at the left end of the last picture. None may be cut off. */
const ROLLS = 5 / 4
/** Where the ground in front of the phone ends in the first tall picture. It always stays in the window. */
const GROUND = 0.901

/** Where a picture of this ratio lies when it covers the stage. `along` is how far the move has come, 0 to 1. */
export function cover(ratio: number, width: number, height: number, along: number): Rect {
  const w = Math.max(width, height * ratio)
  const h = w / ratio
  const y = (height - h) * KEEP.first
  const first = ratio < 1 ? Math.min(0, y, height - h * GROUND) : y
  const side = ratio > 1 && width / height >= ROLLS ? 0 : 0.5
  return { x: (width - w) * mix(0.5, side, along), y: mix(first, (height - h) * KEEP.last, along), w, h }
}

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
export const mix = (a: number, b: number, k: number) => a + (b - a) * k
export const smooth = (k: number) => k * k * (3 - 2 * k)

/** A moment between two frames. */
export function between(frames: Frame[], f: number): Frame {
  const i = Math.min(frames.length - 1, Math.floor(f))
  const [a, b] = [frames[i], frames[i + 1]]
  const k = f - i
  if (!b || k <= 0) return a
  const points = (from: Point[], to: Point[]) => from.map(([x, y], n): Point => [mix(x, to[n][0], k), mix(y, to[n][1], k)])
  return {
    t: mix(a.t, b.t, k),
    x: mix(a.x, b.x, k),
    y: mix(a.y, b.y, k),
    size: mix(a.size, b.size, k),
    words: points(a.words, b.words),
    body: points(a.body, b.body),
    display: points(a.display, b.display),
    sheet: points(a.sheet, b.sheet),
  }
}

/** The frame that shows a moment of the timeline. */
export function frameAt(frames: Frame[], t: number): number {
  const i = frames.findIndex((frame) => frame.t >= t)
  if (i === 0) return 0
  if (i < 0) return frames.length - 1
  const from = frames[i - 1].t
  return i - 1 + (t - from) / (frames[i].t - from)
}

/** The rows of the projection that spreads a square of one by one between four corners, clockwise from the top left. */
export function projection([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]: Point[]): [a: number, b: number, c: number][] {
  const [ax, ay, bx, by] = [x1 - x2, y1 - y2, x3 - x2, y3 - y2]
  const [sx, sy] = [x0 - x1 + x2 - x3, y0 - y1 + y2 - y3]
  const det = ax * by - bx * ay
  const g = (sx * by - bx * sy) / det
  const i = (ax * sy - sx * ay) / det
  return [
    [x1 - x0 + g * x1, x3 - x0 + i * x3, x0],
    [y1 - y0 + g * y1, y3 - y0 + i * y3, y0],
    [g, i, 1],
  ]
}

/** The same for the rectangle `from`, as a CSS transform. */
export function spread(corners: Point[], from: Rect): string {
  const [r, s, t] = projection(corners).map(([a, b, c]) => [a / from.w, b / from.h, c - (a * from.x) / from.w - (b * from.y) / from.h])
  return `matrix3d(${[r[0], s[0], 0, t[0], r[1], s[1], 0, t[1], 0, 0, 1, 0, r[2], s[2], 0, t[2]].map((v) => v.toFixed(8)).join()})`
}

/** Points in fractions of a picture, as pixels of the page it covers. */
export const onPage = (points: Point[], { x, y, w, h }: Rect) => points.map(([u, v]): Point => [x + u * w, y + v * h])

/** Keeps something that lay flat on the opening picture flat on the paper, as a CSS transform for the whole stage. */
export const onPaper = ({ words }: Frame, first: Rect, now: Rect) => spread(onPage(words, now), first)
