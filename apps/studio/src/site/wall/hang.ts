/**
 * Hangs pictures on a wall.
 *
 * Nothing is ever cropped. A hang only says how wide something is and where it starts, the shape of the pictures
 * decides the rest, and every gap is a fraction of the wall. The result is therefore the same drawing at any size:
 * it is worked out once, when the site is built, and written into the page as percentages.
 */

/** A picture by name, or several joined so that their outer edges line up. A few words can hang like a picture too. */
export type Block = string | { row: Block[] } | { column: Block[] }

/** Something on the wall. It takes the highest place that is free between `x` and `x + w`. */
export interface Nail {
  /** Fractions of the width of the wall. */
  x: number
  w: number
  /** Extra air above. */
  drop?: number
  block: Block
}

/** The words in which a wall that is hung by hand is written down. */
export const row = (...blocks: Block[]): Block => ({ row: blocks })
export const column = (...blocks: Block[]): Block => ({ column: blocks })
export const across = (block: Block): Nail => ({ x: 0, w: 1, block })

export const named = (block: Block): string[] =>
  typeof block === 'string' ? [block] : ('row' in block ? block.row : block.column).flatMap(named)

export interface Gaps {
  x: number
  /** Leaves room for the name under each picture. */
  y: number
}

/** Fractions of the width of the wall, the height too. */
export interface Place {
  x: number
  y: number
  w: number
  h: number
}

export interface Hang {
  height: number
  places: Map<string, Place>
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

/** The height of a block grows in a straight line with its width: `slope * width + rest`. */
function shape(block: Block, ratio: (id: string) => number, gap: Gaps): { slope: number; rest: number } {
  if (typeof block === 'string') return { slope: 1 / ratio(block), rest: 0 }
  if ('column' in block) {
    const parts = block.column.map((b) => shape(b, ratio, gap))
    return { slope: sum(parts.map((p) => p.slope)), rest: sum(parts.map((p) => p.rest)) + gap.y * (parts.length - 1) }
  }
  const parts = block.row.map((b) => shape(b, ratio, gap))
  const slope = 1 / sum(parts.map((p) => 1 / p.slope))
  return { slope, rest: slope * (sum(parts.map((p) => p.rest / p.slope)) - gap.x * (parts.length - 1)) }
}

export const heightOf = (block: Block, width: number, ratio: (id: string) => number, gap: Gaps) => {
  const { slope, rest } = shape(block, ratio, gap)
  return slope * width + rest
}

function put(block: Block, at: Place, ratio: (id: string) => number, gap: Gaps, places: Map<string, Place>) {
  if (typeof block === 'string') {
    places.set(block, at)
    return
  }
  if ('column' in block) {
    let y = at.y
    for (const part of block.column) {
      const h = heightOf(part, at.w, ratio, gap)
      put(part, { x: at.x, y, w: at.w, h }, ratio, gap, places)
      y += h + gap.y
    }
    return
  }
  let x = at.x
  for (const part of block.row) {
    const { slope, rest } = shape(part, ratio, gap)
    const w = (at.h - rest) / slope
    put(part, { x, y: at.y, w, h: at.h }, ratio, gap, places)
    x += w + gap.x
  }
}

export function hang(nails: Nail[], ratio: (id: string) => number, gap: Gaps): Hang {
  const places = new Map<string, Place>()
  const taken: Place[] = []
  for (const { x, w, drop = 0, block } of nails) {
    const under = taken.filter((t) => t.x < x + w - 1e-6 && t.x + t.w > x + 1e-6)
    const y = Math.max(0, ...under.map((t) => t.y + t.h + gap.y)) + drop
    const at = { x, y, w, h: heightOf(block, w, ratio, gap) }
    taken.push(at)
    put(block, at, ratio, gap, places)
  }
  return { height: Math.max(0, ...taken.map((t) => t.y + t.h)) + gap.y, places }
}
