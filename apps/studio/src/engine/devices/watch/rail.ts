import * as THREE from 'three'
import { type Outline, polygon } from '../kit/geometry'

export interface RailPoint {
  x: number
  y: number
  nx: number
  ny: number
}

export type RailSide = 'right' | 'top' | 'left' | 'bottom'

const CORNER_STEPS = 256

/**
 * The outline of a case as a smooth function of arc length: straight sides
 * joined by superellipse corners, or a circle when the corners meet. Counter-
 * clockwise from above, starting at the seam.
 */
export class Rail {
  readonly length: number
  private points: RailPoint[] = []
  private at: number[] = [0]
  /** Raw arc length of the seam, measured from the middle of the right side. */
  private seam = 0
  private known = new Map<number, RailPoint>()

  constructor(halfW: number, halfH: number, box: number, n: number) {
    const quarter: RailPoint[] = [{ x: halfW, y: 0, nx: 1, ny: 0 }]
    for (let i = 0; i <= CORNER_STEPS; i++) {
      const a = (i / CORNER_STEPS) * (Math.PI / 2)
      const c = Math.cos(a) ** (2 / n)
      const s = Math.sin(a) ** (2 / n)
      const gx = c ** (n - 1)
      const gy = s ** (n - 1)
      const g = Math.hypot(gx, gy)
      quarter.push({ x: halfW - box + c * box, y: halfH - box + s * box, nx: gx / g, ny: gy / g })
    }
    const half = [...quarter, ...quarter.toReversed().map((p) => ({ ...p, x: -p.x, nx: -p.nx }))]
    const all = [...half, ...half.map((p) => ({ x: -p.x, y: -p.y, nx: -p.nx, ny: -p.ny }))]
    for (const p of all) {
      const last = this.points.at(-1)
      const d = last ? Math.hypot(p.x - last.x, p.y - last.y) : 1
      if (d < 1e-6) continue
      if (last) this.at.push(this.at[this.at.length - 1] + d)
      this.points.push(p)
    }
    const end = this.points[this.points.length - 1]
    if (Math.hypot(end.x - halfW, end.y) > 1e-6) {
      this.points.push(this.points[0])
      this.at.push(this.at[this.at.length - 1] + Math.hypot(end.x - halfW, end.y))
    }
    this.length = this.at[this.at.length - 1]
  }

  /** Moves the start of the outline to a spot where nothing is cut. */
  startAt(side: RailSide, c: number): this {
    this.seam += this.find(side, c)
    this.known.clear()
    return this
  }

  /** Smooth position and normal at arc length `u`. Wraps around. Surfaces ask for the same columns over and over. */
  sample(u: number): RailPoint {
    let p = this.known.get(u)
    if (!p) this.known.set(u, (p = this.interpolate(u)))
    return p
  }

  private interpolate(u: number): RailPoint {
    const w = (((u + this.seam) % this.length) + this.length) % this.length
    let lo = 0
    let hi = this.at.length - 1
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (this.at[mid] <= w) lo = mid
      else hi = mid
    }
    const a = this.points[lo]
    const b = this.points[hi]
    const h = this.at[hi] - this.at[lo]
    const t = (w - this.at[lo]) / h
    // Cubic Hermite through both points along their tangents.
    const t2 = t * t
    const t3 = t2 * t
    const p0 = 2 * t3 - 3 * t2 + 1
    const m0 = (t3 - 2 * t2 + t) * h
    const p1 = 3 * t2 - 2 * t3
    const m1 = (t3 - t2) * h
    const nx = a.nx + (b.nx - a.nx) * t
    const ny = a.ny + (b.ny - a.ny) * t
    const len = Math.hypot(nx, ny)
    return {
      x: a.x * p0 - a.ny * m0 + b.x * p1 - b.ny * m1,
      y: a.y * p0 + a.nx * m0 + b.y * p1 + b.nx * m1,
      nx: nx / len,
      ny: ny / len,
    }
  }

  /** Arc length where a side reaches a height (left, right) or a width (top, bottom). */
  find(side: RailSide, c: number): number {
    const q = this.length / 4
    const start = { right: -q, top: 0, left: q, bottom: 2 * q }[side]
    const horizontal = side === 'top' || side === 'bottom'
    const rising = side === 'right' || side === 'bottom'
    let lo = start - this.seam
    let hi = lo + 2 * q
    for (let i = 0; i < 48; i++) {
      const mid = (lo + hi) / 2
      const p = this.interpolate(mid)
      if ((horizontal ? p.x : p.y) < c === rising) lo = mid
      else hi = mid
    }
    return ((((lo + hi) / 2) % this.length) + this.length) % this.length
  }

  /** The outline at the given arc lengths, for lofts that must meet a skin. */
  outline(us: number[]): Outline {
    const list = us.map((u) => this.sample(u))
    const o = polygon(list.map((p) => new THREE.Vector2(p.x, p.y)))
    o.normals = list.map((p) => new THREE.Vector2(p.nx, p.ny))
    return o
  }

  /** Arc lengths spaced `tight` around the corners and up to `loose` on the straights. */
  bends(tight: number, loose: number): number[] {
    const out = [0]
    let along = 0
    while (along < this.length - tight * 0.5) {
      const p = this.sample(along)
      const q = this.sample(along + loose)
      const turn = Math.acos(Math.min(1, p.nx * q.nx + p.ny * q.ny))
      along += turn < 0.01 ? loose : Math.max(tight, Math.min(loose, (loose * 0.065) / turn))
      out.push(along)
    }
    out[out.length - 1] = this.length
    return out
  }
}
