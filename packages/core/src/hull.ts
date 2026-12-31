import type { Area } from './coverage'

export type Point = [x: number, y: number]

/** The smallest outline around some points, in order. */
export function hull(points: Point[]): Point[] {
  const sorted = points.toSorted((a, b) => a[0] - b[0] || a[1] - b[1])
  const half = (from: Point[]) => {
    const line: Point[] = []
    for (const p of from) {
      while (line.length > 1) {
        const [a, b] = [line[line.length - 2], line[line.length - 1]]
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break
        line.pop()
      }
      line.push(p)
    }
    return line.slice(0, -1)
  }
  return [...half(sorted), ...half(sorted.reverse())]
}

/** What an outline encloses. */
export function surface(points: Point[]): number {
  const twice = points.reduce((sum, [x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length]
    return sum + x * ny - nx * y
  }, 0)
  return Math.abs(twice) / 2
}

/** How much of an area lies inside an outline, 0 to 1. */
export function shareOf({ x0, y0, x1, y1 }: Area, outlined: Point[]): number {
  const cut = (points: Point[], axis: 0 | 1, at: number, way: 1 | -1) =>
    points.flatMap((p, i) => {
      const next = points[(i + 1) % points.length]
      const [a, b] = [(p[axis] - at) * way, (next[axis] - at) * way]
      const k = a / (a - b)
      const crossing: Point[] = a * b < 0 ? [[p[0] + (next[0] - p[0]) * k, p[1] + (next[1] - p[1]) * k]] : []
      return a >= 0 ? [p, ...crossing] : crossing
    })
  const inside = cut(cut(cut(cut(outlined, 0, x0, 1), 0, x1, -1), 1, y0, 1), 1, y1, -1)
  return surface(inside) / Math.max(1e-9, (x1 - x0) * (y1 - y0))
}
