/** Shapes a segment between two keys: maps progress in time to progress in value. */
export type Curve = (x: number) => number
export type Bezier = [number, number, number, number]

const round = (v: number) => Math.round(v * 1e4) / 1e4

/**
 * A curve described the way animators think: how fast it leaves and arrives
 * (`s0`, `s1`, where 1 is constant speed) and how long each end holds on to
 * that speed (`h0`, `h1`, as a fraction of the segment).
 */
export const handles = (s0: number, s1: number, h0 = 1 / 3, h1 = 1 / 3): Bezier => [
  round(h0),
  round(s0 * h0),
  round(1 - h1),
  round(1 - s1 * h1),
]

/** One step each way along every axis. */
const axes = (n: number, step: number) =>
  Array.from({ length: n * 2 }, (_, k) => {
    const move = Array.from({ length: n }, () => 0)
    move[k >> 1] = k & 1 ? -step : step
    return move
  })

/** A point on a bezier ease by its own parameter, which avoids solving for time. */
export function pointOn([x1, y1, x2, y2]: Bezier, u: number): [x: number, y: number] {
  const a = 3 * (1 - u) * (1 - u) * u
  const b = 3 * (1 - u) * u * u
  const c = u * u * u
  return [a * x1 + b * x2 + c, a * y1 + b * y2 + c]
}

/** A part of a curve, from a share of its time to where the next one begins. */
export interface Stroke<Shape = Bezier> {
  from: number
  ease: Shape
}

/** The part of a bezier ease between two of its own parameters, as an ease. One that ends as high as it began has no shape. */
function partOf([x1, y1, x2, y2]: Bezier, from: number, to: number): Bezier {
  const along = (a: number, b: number, k: number) => a + (b - a) * k
  const point = (p: number, q: number, [i, j, k]: number[]) => {
    const [a, b, c] = [along(0, p, i), along(p, q, i), along(q, 1, i)]
    return along(along(a, b, j), along(b, c, j), k)
  }
  const inside = (p: number, q: number) => {
    const at = [[from, from, from], [from, from, to], [from, to, to], [to, to, to]].map((u) => point(p, q, u))
    const span = at[3] - at[0]
    return at.slice(1, 3).map((v, i) => (Math.abs(span) < 1e-6 ? (i + 1) / 3 : (v - at[0]) / span))
  }
  const [[a, c], [b, d]] = [inside(x1, x2), inside(y1, y2)]
  return [a, b, c, d]
}

/**
 * What is left of a bezier ease after time `x`. A part of a bezier is one itself, so this is exact. Where a curve is so
 * steep in the middle that its handles pass each other, a part can need them outside of its time. Then it becomes two.
 */
export function restOf(curve: Bezier, x: number): Stroke[] {
  let [start, end] = [0, 1]
  for (let i = 0; i < 40; i++) {
    const u = (start + end) / 2
    if (pointOn(curve, u)[0] < x) start = u
    else end = u
  }
  const whole = partOf(curve, end, 1)
  const [x1, , x2] = curve
  const steepest = (2 * x1 - x2) / (1 + 3 * x1 - 3 * x2)
  const isWhole = whole[0] <= 1 && whole[2] >= 0
  const strokes = isWhole
    ? [{ from: x, ease: whole }]
    : [{ from: x, ease: partOf(curve, end, steepest) }, { from: pointOn(curve, steepest)[0], ease: partOf(curve, steepest, 1) }]
  return strokes.map(({ from, ease }) => ({ from, ease: ease.map(round) as Bezier }))
}

/** Precomputes a curve that is about to be read many times. */
export function tabulate(curve: Curve, size = 96): Curve {
  const table = Float64Array.from({ length: size + 1 }, (_, i) => curve(i / size))
  return (x) => {
    const i = Math.min(size - 1, Math.max(0, Math.floor(x * size)))
    return table[i] + (table[i + 1] - table[i]) * (x * size - i)
  }
}

const SAMPLES = 24

/**
 * The bezier closest to an arbitrary curve through (0,0) and (1,1). Lets the
 * maths use any function while the document only ever holds editable handles.
 * Pass the end slopes when they are known, so neighbouring segments join
 * without a jolt, and a weight where some parts matter more than others.
 */
export function fitEase(curve: Curve, slopes?: [number, number], weight?: Curve): Bezier {
  const at = tabulate(curve)
  const heft = weight && tabulate(weight)
  const expand = (p: number[]): Bezier =>
    slopes ? [p[0], slopes[0] * p[0], p[1], 1 - slopes[1] * (1 - p[1])] : [p[0], p[1], p[2], p[3]]
  const error = (p: number[]) => {
    const b = expand(p)
    let sum = 0
    for (let i = 1; i < SAMPLES; i++) {
      const [x, y] = pointOn(b, i / SAMPLES)
      const d = (at(x) - y) * (heft ? heft(x) : 1)
      sum += d * d
    }
    return sum
  }
  const start = slopes ? [0.4, 0.6] : [1 / 3, at(1 / 3), 2 / 3, at(2 / 3)]
  const isTime = (i: number) => slopes !== undefined || i % 2 === 0
  let best = start
  let score = error(best)
  let dir = best.map(() => 0)
  for (let step = 0.2; step > 5e-4; ) {
    const before = best
    // Follow the last improvement first: it crosses diagonal valleys in one stride.
    for (const move of [dir, ...axes(best.length, step)]) {
      const next = best.map((v, i) => (isTime(i) ? Math.min(1, Math.max(0, v + move[i])) : v + move[i]))
      const e = error(next)
      if (e < score - 1e-12) {
        best = next
        score = e
      }
    }
    dir = best.map((v, i) => v - before[i])
    if (best === before) step /= 2
  }
  return expand(best).map(round) as Bezier
}

/** Sum of two curves' worth of end speed, zero at both ends: the cubic Hermite tangents. */
export const tangents = (r0: number, r1: number, x: number) => x * (1 - x) * (r0 * (1 - x) - r1 * x)
