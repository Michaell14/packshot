import type { Rect, Region } from './pipeline'

export interface Tile {
  /** What gets rendered: the tile with a margin. */
  region: Region
  /** The part that ends up in the picture. */
  inner: Rect
}

/** Even origins and sizes keep half-size buffers lined up with those of an untiled frame. */
const even = (v: number) => Math.ceil(v / 2) * 2

interface Span {
  at: number
  size: number
  from: number
  to: number
}

function split(total: number, margin: number, size: number): Span[] {
  if (total <= size) return [{ at: 0, size: total, from: 0, to: total }]
  const spans: Span[] = []
  // Every tile has the same size, so buffers are allocated once. The last one overlaps more instead.
  for (let from = 0; from < total; from = spans[spans.length - 1].to) {
    const at = Math.max(0, Math.min(from - margin, total - size))
    spans.push({ at, size, from, to: at + size >= total ? total : at + size - margin })
  }
  return spans
}

/**
 * Divides a frame into tiles that respect the GPU. `reach` is how far finishing
 * looks past a tile's edge.
 */
export function planTiles(width: number, height: number, reach: number, pixels: number, edge: number): Tile[] {
  if (width * height <= pixels && Math.max(width, height) <= edge) {
    const whole = { x: 0, y: 0, w: width, h: height }
    return [{ region: { width, height, ...whole }, inner: whole }]
  }
  const margin = even(reach)
  // Margins are wasted work, so a tile must be a good deal larger than its two.
  const side = even(Math.min(edge, Math.max(margin * 4, Math.sqrt(pixels))) - 1)
  const columns = split(width, margin, side)
  const rows = split(height, margin, side)
  return rows.flatMap((r) =>
    columns.map((c) => ({
      region: { width, height, x: c.at, y: r.at, w: c.size, h: r.size },
      inner: { x: c.from, y: r.from, w: c.to - c.from, h: r.to - r.from },
    })),
  )
}
