import * as THREE from 'three'
import { type Surface, surface } from '../kit/surface'
import { Rail } from './rail'
import type { CaseSpec, Roll } from './specs'

/** Hairline between crystal and metal. */
export const CRYSTAL_GAP = 0.05

const { clamp, smoothstep } = THREE.MathUtils

/** Depth reached by a superellipse roll of height 1 at a given inset. */
export const rollDepth = (r: Roll, inset: number) => (1 - (1 - clamp(inset / r.reach, 0, 1)) ** r.p) ** (1 / r.p)

const rollInset = (r: Roll, share: number) => r.reach * (1 - (1 - Math.min(1, share) ** r.p) ** (1 / r.p))

/** The body of a watch as a set of functions. Heights are local: z = 0 is the middle of the body. */
export class CaseShape {
  readonly rail: Rail

  constructor(readonly spec: CaseSpec) {
    this.rail = new Rail(spec.halfW, spec.halfH, spec.box, spec.n).startAt(...spec.seam)
  }

  /** From depth below the front plane to local z. */
  z(depth: number) {
    return this.spec.depth / 2 - depth
  }

  /** How far the side sits inside the outline at a depth. */
  insetAt(depth: number): number {
    const { front, waist, back } = this.spec
    if (depth > waist) return rollInset(back, (depth - waist) / (this.spec.depth - waist))
    if (front.kind === 'rim') {
      const t = Math.min(1, (waist - depth) / (waist - front.wall))
      return front.reach * smoothstep(t ** 1.12, 0, 1)
    }
    if (front.kind === 'wrap') return rollInset(front.roll, (waist - depth) / waist)
    return 0
  }

  /** Depth of the back at an inset from the outline. */
  backAt(inset: number): number {
    const { waist, depth, back } = this.spec
    return waist + (depth - waist) * rollDepth(back, inset)
  }

  /** Depth of the crystal at an inset from the outline, and how steeply it rises from there. */
  crystalAt(inset: number): { depth: number; slope: number } {
    const { front, waist, halfW } = this.spec
    if (front.kind === 'rim') return { depth: front.recess, slope: 0 }
    const wrap = front.kind === 'wrap'
    const span = wrap ? front.roll.reach : halfW - CRYSTAL_GAP
    const p = wrap ? front.roll.p : front.p
    const height = wrap ? waist : front.seam - front.sag
    const sag = wrap ? 0 : front.sag
    // Superellipse over a very shallow bowl; t is 1 at the outside.
    const t = clamp(1 - (inset - (wrap ? 0 : CRYSTAL_GAP)) / span, 0, 1)
    const rest = Math.max(1 - t ** p, 1e-9)
    return {
      depth: sag * t * t + height * (1 - rest ** (1 / p)),
      slope: (2 * sag * t + height * rest ** (1 / p - 1) * t ** (p - 1)) / span,
    }
  }

  /**
   * Wall around the case: `u` along the outline, `v` in depth. Swells up to
   * the crown guard, but stays clear of the crown.
   */
  readonly side: Surface = surface((u, v, p) => {
    const r = this.rail.sample(u)
    const d = this.insetAt(v)
    p.set(r.x - r.nx * d, r.y - r.ny * d, this.z(v))
    const g = this.spec.guard
    if (!g || p.x < 0) return
    const along = Math.max(0, Math.abs(p.y) - (g.half - g.halfWidth))
    const across = v - g.z
    const reach = Math.hypot(along, across)
    const width = g.skirt.side + ((g.skirt.end - g.skirt.side) * along * along) / (reach * reach || 1)
    const away = smoothstep(Math.hypot(p.y - g.crown, across), g.scoop - 1.1, g.scoop + 1)
    p.x += g.skirt.rise * away * (1 - clamp((reach - g.halfWidth) / width, 0, 1)) ** 2.4
  })

  /** The back as seen from the wrist, in x and y. Exact along the middle of each side. */
  readonly back: Surface = surface((x, y, p) => {
    const d = Math.min(this.spec.halfW - Math.abs(x), this.spec.halfH - Math.abs(y))
    p.set(x, y, this.z(this.backAt(d)))
  })

  /** The back around a spot near a corner, where the outline is close to a circle. */
  backNear(x: number, y: number): Surface {
    const { rail } = this
    const count = 720
    const at = (k: number) => rail.sample((k / count) * rail.length)
    let near = 0
    let best = Infinity
    for (let k = 0; k < count; k++) {
      const d = Math.hypot(at(k).x - x, at(k).y - y)
      if (d < best) [near, best] = [k, d]
    }
    const a = at(near - 1)
    const b = at(near + 1)
    const q = at(near)
    const r = (2 * rail.length) / count / Math.asin(a.nx * b.ny - a.ny * b.nx)
    return surface((u, v, p) => {
      const inset = r - Math.hypot(u - q.x + q.nx * r, v - q.y + q.ny * r)
      p.set(u, v, this.z(this.backAt(inset)))
    })
  }
}
