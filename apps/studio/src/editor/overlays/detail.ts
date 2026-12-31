import type { FocusArea } from '@packshot/core'

/** Finds what stands out in a picture: a headline, a card, a chart. All of it works on bare pixels. */

type Pixels = Pick<ImageData, 'data' | 'width' | 'height'>
export type Rect = Pick<FocusArea, 'x' | 'y' | 'w' | 'h'>

/** Pixels across that a picture is looked at in, and of one cell. A line of small print is about a cell high. */
export const LOOK = 240
const CELL = 4
/** Average change within a cell from which something is there. */
const MARK = 5
/**
 * Cells of nothing across and down that may lie between things that belong together, and what a block found that way is
 * worth. Smaller cells tell large type from the rules around it. The letters of a line are closer than two lines are.
 */
const GAPS = [
  { cell: CELL, across: 2, down: 2, worth: 1 },
  { cell: CELL, across: 1, down: 1, worth: 0.6 },
  { cell: CELL / 2, across: 5, down: 0, worth: 0.4 },
  { cell: CELL, across: 0, down: 0, worth: 0.3 },
] as const
/** A block that can be shown whole and still be a detail, as shares of the picture. */
const WIDEST = 0.94
const TALLEST = 0.45
const LEAST = 0.12
/** What ends above this is the clock and the battery, or the bar of a window. */
const BAR = 0.075
/** So is what begins above the one and ends above the other in a picture that is wider than tall, such as the menu of a website. */
const MENU = [0.045, 0.14] as const
/** What begins below this is the line to swipe up from. */
const FOOT = 0.965
/** Cells of two sizes end up to this far apart around the same thing. */
const SAME = 0.01
/** Narrower than this for its height it is part of a letter. */
const SLIM = 0.8
/**
 * The wide button of a page is the loudest thing on it and says the least. It is at least this wide and at most this high,
 * both in widths of the picture, and this share of it is of one colour. Next to other blocks it counts for `worth`.
 */
const BUTTON = { wide: 0.6, high: 0.2, plain: 0.5, worth: 0.3 }
/** Difference in brightness within one colour, and from which it is another than that of the page. */
const [EVEN, OTHER] = [8, 12]

const luma = (data: ArrayLike<number>, i: number) => 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]

/** How much happens in each cell, and how much each differs from the ones beside it, which small print does not. */
function busyness({ data, width, height }: Pixels, size: number) {
  const [columns, rows] = [Math.floor(width / size), Math.floor(height / size)]
  const cells = new Float32Array(columns * rows)
  const mean = new Float32Array(columns * rows)
  for (let y = 0; y < rows * size - 1; y++)
    for (let x = 0; x < columns * size - 1; x++) {
      const i = (y * width + x) * 4
      const change = Math.abs(luma(data, i) - luma(data, i + 4)) + Math.abs(luma(data, i) - luma(data, i + width * 4))
      const at = Math.floor(y / size) * columns + Math.floor(x / size)
      cells[at] += change / (size * size)
      mean[at] += luma(data, i) / (size * size)
    }
  const steps = mean.map((v, i) => Math.abs(v - (mean[i + 1] ?? v)) + Math.abs(v - (mean[i + columns] ?? v)))
  return { cells, steps, mean, columns, rows }
}

interface Block extends Rect {
  strength: number
}

/** Groups of cells with nothing around them, some cells of nothing across and down aside. */
function groups({ cells, steps, columns, rows }: ReturnType<typeof busyness>, across: number, down: number): Block[] {
  const seen = new Uint8Array(cells.length)
  const found: Block[] = []
  for (let first = 0; first < cells.length; first++) {
    if (seen[first] || cells[first] < MARK) continue
    seen[first] = 1
    const open = [first]
    let [x0, y0, x1, y1, sum] = [columns, rows, -1, -1, 0]
    for (let at = open.pop(); at !== undefined; at = open.pop()) {
      const [x, y] = [at % columns, Math.floor(at / columns)]
      ;[x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)]
      sum += steps[at]
      for (let v = Math.max(0, y - down - 1); v <= Math.min(rows - 1, y + down + 1); v++)
        for (let u = Math.max(0, x - across - 1); u <= Math.min(columns - 1, x + across + 1); u++) {
          const next = v * columns + u
          if (seen[next] || cells[next] < MARK) continue
          seen[next] = 1
          open.push(next)
        }
    }
    const [w, h] = [x1 + 1 - x0, y1 + 1 - y0]
    // Large letters and fields count for more than small print, and a large block for more than a speck.
    found.push({ x: x0 / columns, y: y0 / rows, w: w / columns, h: h / rows, strength: sum / Math.sqrt(w * h) })
  }
  return found
}

/** Whether a block is a low field of another colour than the page, with a few letters on it. */
function isButton({ mean, columns, rows }: ReturnType<typeof busyness>, { x, y, w, h }: Rect): boolean {
  if (w < BUTTON.wide || (h * rows) / columns > BUTTON.high) return false
  const [x0, x1, y0, y1] = [x * columns, (x + w) * columns, y * rows, (y + h) * rows].map(Math.round)
  const row = (at: number) => mean.subarray(at * columns + x0, at * columns + x1)
  const field = Float32Array.from(Array.from({ length: y1 - y0 }, (_, i) => [...row(y0 + i)]).flat())
  const middle = (values: Float32Array) => values.toSorted()[values.length >> 1]
  const fill = middle(field)
  const plain = field.filter((v) => Math.abs(v - fill) < EVEN).length
  return y0 > 0 && plain >= BUTTON.plain * field.length && Math.abs(fill - middle(row(y0 - 1))) > OTHER
}

/**
 * The blocks of a picture that can be framed whole, the strongest first. What
 * lies too close to its neighbours to be told apart from afar is looked at
 * again with less room between things.
 */
export function blocksIn(image: Pixels): Rect[] {
  const busy = { [CELL]: busyness(image, CELL), [CELL / 2]: busyness(image, CELL / 2) }
  const shape = image.height / image.width
  const isBar = (y: number, end: number) => end <= BAR || (shape < 1 && y < MENU[0] && end < MENU[1])
  const fits = ({ y, w, h }: Rect) =>
    !isBar(y, y + h) && y < FOOT && w <= WIDEST && h <= TALLEST && w >= LEAST && w >= h * shape * SLIM
  const inside = (a: Rect, b: Rect) =>
    a.x >= b.x - SAME && a.y >= b.y - SAME && a.x + a.w <= b.x + b.w + SAME && a.y + a.h <= b.y + b.h + SAME
  const found: Block[] = []
  for (const { cell, across, down, worth } of GAPS)
    for (const block of groups(busy[cell], across, down))
      // A block has more of the smaller cells in it.
      if (fits(block) && !found.some((f) => inside(block, f))) {
        const says = isButton(busy[CELL], block) ? BUTTON.worth : 1
        found.push({ ...block, strength: (block.strength * worth * says * cell) / CELL })
      }
  return found.sort((a, b) => b.strength - a.strength).map(({ x, y, w, h }) => ({ x, y, w, h }))
}

/** The block at a spot, or the closest one to it. */
export function blockAt(blocks: readonly Rect[], x: number, y: number): Rect | undefined {
  const off = (r: Rect) => Math.hypot(Math.max(r.x - x, 0, x - r.x - r.w), Math.max(r.y - y, 0, y - r.y - r.h))
  return blocks.reduce<Rect | undefined>((best, r) => (!best || off(r) < off(best) ? r : best), undefined)
}
