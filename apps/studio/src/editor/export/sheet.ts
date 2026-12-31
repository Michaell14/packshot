import type { Size } from './settings'

/** Hangs pictures of any shape in rows, as large as the room allows and in the order they came. */

export interface Hung {
  /** Indices of the pictures in each row. */
  rows: number[][]
  /** Height of the pictures in each row. */
  heights: number[]
}

/** A caption needs this much width under a picture, as a share of its height. */
export const NARROWEST = 0.72
/** With more pictures than this, only rows of about the same length are tried. */
const FEW = 11

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)

/** Every way to break `n` things into rows. */
function* breaks(n: number): Generator<number[][]> {
  for (let mask = 0; mask < 2 ** (n - 1); mask++) {
    const rows: number[][] = [[0]]
    for (let i = 1; i < n; i++) {
      if ((mask >> (i - 1)) & 1) rows.push([i])
      else rows.at(-1)!.push(i)
    }
    yield rows
  }
}

/** One way for each number of rows, filled up to the same length. */
function* evenly(widths: number[]): Generator<number[][]> {
  const total = sum(widths)
  for (let count = 1; count <= widths.length; count++) {
    const rows: number[][] = Array.from({ length: count }, () => [])
    let before = 0
    widths.forEach((w, i) => {
      rows[Math.min(count - 1, Math.floor(((before + w / 2) / total) * count))].push(i)
      before += w
    })
    yield rows.filter((r) => r.length)
  }
}

/** `ratios` are widths over heights. `gap` lies between pictures and rows, `caption` is what each row needs below it. */
export function hang(ratios: number[], { width, height }: Size, gap: number, caption: number): Hung {
  const widths = ratios.map((r) => Math.max(r, NARROWEST))
  let best: (Hung & { area: number }) | undefined
  for (const rows of ratios.length > FEW ? evenly(widths) : breaks(ratios.length)) {
    const free = height - rows.length * caption - (rows.length - 1) * gap
    if (free <= 0) continue
    const full = rows.map((row) => (width - (row.length - 1) * gap) / sum(row.map((i) => widths[i])))
    const k = Math.min(1, free / sum(full))
    const heights = full.map((h) => h * k)
    // The smallest counts as much as all of them together, or a banner would push the others into a corner.
    const areas = rows.flatMap((row, n) => row.map((i) => ratios[i] * heights[n] ** 2))
    const area = sum(areas) * Math.min(...areas)
    if (!best || area > best.area) best = { rows, heights, area }
  }
  return best ?? { rows: [ratios.map((_, i) => i)], heights: [0] }
}
