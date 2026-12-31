import { type Block, type Gaps, heightOf, type Nail, named } from './hang'

/**
 * Composes a hang for any list of pictures, in order. The landing page is hung by hand, this is for the gallery,
 * where collections grow and filters take pictures away.
 *
 * It breaks the list into lines, each filled from edge to edge by one of a few arrangements, and picks the breaks
 * that give every line a good height, no picture too small, and no two neighbouring lines the same rhythm.
 */

export interface Taste {
  /** Heights a line may have, as fractions of the width of the wall: comfortable ones, not limits. */
  low: number
  high: number
  /** Narrowest picture that still reads. */
  least: number
  /** Most pictures in one line. */
  most: number
}

type Ratio = (id: string) => number
/** Whether a picture has several devices. Side by side they need more room before they can be told apart. */
export type Crowded = (id: string) => boolean
const CROWD = 1.8

interface Line {
  block: Block
  /** Width of the line when it does not fill the wall. */
  w: number
  height: number
  kind: string
  cost: number
}

/** How much taller than comfortable a line may be before it gives up the full width. */
const SLACK = 1.25

const over = (v: number, limit: number) => Math.max(0, v - limit) / limit

function widths(block: Block, w: number, ratio: Ratio, gap: Gaps): number[] {
  if (typeof block === 'string') return [w]
  if ('column' in block) return block.column.flatMap((b) => widths(b, w, ratio, gap))
  const h = heightOf(block, w, ratio, gap)
  return block.row.flatMap((b) => {
    // Height grows in a straight line with width, so two samples are enough to turn it round.
    const at0 = heightOf(b, 0, ratio, gap)
    return widths(b, (h - at0) / (heightOf(b, 1, ratio, gap) - at0), ratio, gap)
  })
}

function options(ids: string[], ratio: Ratio): { block: Block; kind: string }[] {
  const [a, b, c, d] = ids
  if (ids.length === 1) return [{ block: a, kind: 'one' }]
  if (ids.length === 2) return [{ block: { row: [a, b] }, kind: ratio(a) > ratio(b) ? 'wide first' : 'wide last' }]
  if (ids.length === 3)
    return [
      { block: { row: [a, b, c] }, kind: 'three' },
      { block: { row: [a, { column: [b, c] }] }, kind: 'stack last' },
      { block: { row: [{ column: [a, b] }, c] }, kind: 'stack first' },
    ]
  return [
    { block: { row: [a, b, c, d] }, kind: 'four' },
    { block: { row: [a, { column: [b, c] }, d] }, kind: 'stack between' },
    { block: { row: [{ column: [a, b] }, { column: [c, d] }] }, kind: 'two stacks' },
    { block: { row: [a, b, { column: [c, d] }] }, kind: 'stack last' },
    { block: { row: [{ column: [a, b] }, c, d] }, kind: 'stack first' },
  ]
}

function judge(block: Block, kind: string, ratio: Ratio, gap: Gaps, { low, high, least }: Taste, crowded: Crowded): Line {
  let w = 1
  let height = heightOf(block, w, ratio, gap)
  // A line that would be far too tall hangs narrower instead, and leaves the rest of the wall empty. One that is
  // a little too tall stays: an edge that is nearly in line with the others looks like a mistake.
  if (height > high * SLACK) {
    w = Math.max(least, w * (high / height))
    height = heightOf(block, w, ratio, gap)
  }
  const needs = named(block).map((id) => Math.min(1, least * (crowded(id) && ratio(id) > 1 ? CROWD : 1)))
  const narrow = widths(block, w, ratio, gap).reduce((sum, p, i) => sum + over(needs[i], Math.max(p, 0.01)), 0)
  const even = kind === 'three' || kind === 'four' ? 0.25 : 0
  return { block, w, height, kind, cost: (over(low, height) + over(height, high)) * 2 + narrow * 6 + (1 - w) * 5 + even }
}

export function arrange(ids: string[], ratio: Ratio, gap: Gaps, taste: Taste, crowded: Crowded): Nail[] {
  /** Best way to hang everything from `i` on, given how the line above looks. */
  const known = new Map<string, { cost: number; lines: Line[] }>()
  const from = (i: number, above: Line | null): { cost: number; lines: Line[] } => {
    if (i >= ids.length) return { cost: 0, lines: [] }
    const key = `${i}|${above?.kind}|${above?.height.toFixed(3)}`
    const hit = known.get(key)
    if (hit) return hit
    let best = { cost: Number.POSITIVE_INFINITY, lines: [] as Line[] }
    for (let n = 1; n <= Math.min(taste.most, ids.length - i); n++) {
      for (const { block, kind } of options(ids.slice(i, i + n), ratio)) {
        const line = judge(block, kind, ratio, gap, taste, crowded)
        const same = above ? (above.kind === kind ? 0.8 : 0) + Math.max(0, 0.3 - Math.abs(above.height - line.height) * 3) : 0
        const rest = from(i + n, line)
        const cost = line.cost + same + rest.cost
        if (cost < best.cost) best = { cost, lines: [line, ...rest.lines] }
      }
    }
    known.set(key, best)
    return best
  }
  // Lines that do not fill the wall lean on alternate sides.
  let side = 0
  return from(0, null).lines.map(({ block, w }) => ({ x: w < 0.999 && side++ % 2 ? 1 - w : 0, w, block }))
}
