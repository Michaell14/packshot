/** Prints `from` up to `to`, hung at one height. */
export interface WallRow {
  from: number
  to: number
  height: number
}

/** A row may be this much higher than planned before its prints stop filling the width. */
const TALLEST = 1.5

/**
 * Hangs prints of any shape in rows that fill the width, each row at one
 * height and as close to `height` as they can all be together.
 */
export function hang(ratios: readonly number[], width: number, height: number, gap: number): WallRow[] {
  const n = ratios.length
  /** The least any way to hang the prints from here on strays, and where its first row ends. */
  const best = Array.from({ length: n + 1 }, () => ({ off: 0, to: n, height }))
  for (let from = n - 1; from >= 0; from--) {
    let sum = 0
    best[from].off = Number.POSITIVE_INFINITY
    for (let to = from + 1; to <= n; to++) {
      sum += ratios[to - 1]
      const fits = (width - gap * (to - from - 1)) / sum
      const off = Math.log(fits / height) ** 2 + best[to].off
      if (off < best[from].off) best[from] = { off, to, height: Math.min(fits, height * TALLEST) }
      // More prints only make the row lower still.
      if (fits < height / 3) break
    }
  }
  const rows: WallRow[] = []
  for (let from = 0; from < n; from = best[from].to) rows.push({ from, to: best[from].to, height: best[from].height })
  return rows
}
