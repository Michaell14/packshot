import * as THREE from 'three'
import { type Outline, polygon } from '../kit/geometry'

/**
 * Places on the faces of a phone, for everything that is set into them:
 * buttons, ports, antenna breaks, lenses. `Seats` hands out their coordinate
 * systems, and `divide` prepares the outline, so that every opening has one
 * segment of wall to itself.
 */

export type Side = 'top' | 'right' | 'bottom' | 'left'

/** A place on the wall, in front-view coordinates: x along top and bottom, y along left and right. */
export interface Spot {
  side: Side
  at: number
}

/** Where a side's local frame (u along the wall, v towards the front, n outwards) sits in front view. */
const SIDES: Record<Side, { u: THREE.Vector3; n: THREE.Vector3 }> = {
  top: { u: new THREE.Vector3(-1, 0, 0), n: new THREE.Vector3(0, 1, 0) },
  right: { u: new THREE.Vector3(0, 1, 0), n: new THREE.Vector3(1, 0, 0) },
  bottom: { u: new THREE.Vector3(1, 0, 0), n: new THREE.Vector3(0, -1, 0) },
  left: { u: new THREE.Vector3(0, -1, 0), n: new THREE.Vector3(-1, 0, 0) },
}
const FRONT = new THREE.Vector3(0, 0, 1)

/**
 * Transforms for parts modelled facing +Z, so a button, a port or a lens is
 * built once in a comfortable frame and then seated on any face of a body.
 */
export class Seats {
  constructor(
    private w: number,
    private h: number,
    private d: number,
  ) {}

  /** Distance from the centre of the body to a side wall. */
  private reach(side: Side): number {
    return side === 'left' || side === 'right' ? this.w / 2 : this.h / 2
  }

  /** The same spot on the outline of the body. */
  point({ side, at }: Spot): THREE.Vector2 {
    const reach = this.reach(side)
    if (side === 'left' || side === 'right') return new THREE.Vector2(side === 'left' ? -reach : reach, at)
    return new THREE.Vector2(at, side === 'bottom' ? -reach : reach)
  }

  wall(spot: Spot, z = 0): THREE.Matrix4 {
    const { u, n } = SIDES[spot.side]
    const { x, y } = this.point(spot)
    return new THREE.Matrix4().makeBasis(u, FRONT, n).setPosition(x, y, z)
  }

  /** `x` runs right as seen from the back, `out` is height above the back face. */
  back(x = 0, y = 0, out = 0): THREE.Matrix4 {
    return new THREE.Matrix4().makeRotationY(Math.PI).setPosition(-x, y, -this.d / 2 - out)
  }
}

const onSide = (p: THREE.Vector2, side: Side) =>
  side === 'left' ? p.x < 0 : side === 'right' ? p.x > 0 : side === 'top' ? p.y > 0 : p.y < 0

const along = (p: THREE.Vector2, side: Side) => (side === 'left' || side === 'right' ? p.y : p.x)

export interface Cut extends Spot {
  /** Hole in the wall's local frame, centred on the spot. */
  shape: Outline
  /** Height of the hole's centre above the mid-plane. */
  z?: number
}

/** Wall kept around an opening before the next cut, in world units. */
const MARGIN = 0.012

const halfWidth = (h: Cut) => Math.max(...h.shape.points.map((p) => Math.abs(p.x)))

interface Stretch {
  side: Side
  from: number
  to: number
}

/** The piece of wall reserved for each opening, never reaching past the middle to its neighbour. */
function stretches(openings: Cut[]): Stretch[] {
  return openings.map((h) => {
    const edge = halfWidth(h)
    const end = (dir: 1 | -1) => {
      const gaps = openings
        .filter((k) => k.side === h.side && (k.at - h.at) * dir > 0)
        .map((k) => Math.abs(k.at - h.at) - halfWidth(k) - edge)
      return h.at + dir * (edge + Math.min(MARGIN, ...gaps.map((g) => g / 2)))
    }
    return { side: h.side, from: end(-1), to: end(1) }
  })
}

/**
 * Adds points to an outline: one at every spot, one on either side of every
 * opening, and enough in between that no segment is longer than `step`. Depth
 * of field bends each vertex, so long unbroken walls would drift away from the
 * finely meshed screen. The stretch that carries an opening stays a single
 * segment, even where a continuous corner has just started to turn.
 */
export function divide(o: Outline, spots: Spot[], openings: Cut[], step: number): Outline {
  const reserved = stretches(openings)
  const cuts = [...spots, ...reserved.flatMap(({ side, from, to }) => [from, to].map((at) => ({ side, at })))]
  const dense: THREE.Vector2[] = []
  const n = o.points.length
  for (let i = 0; i < n; i++) {
    const a = o.points[i]
    const b = o.points[(i + 1) % n]
    const at = [0]
    for (const s of cuts) {
      // Only cut segments that run along this side, not across its far end.
      const run = along(b, s.side) - along(a, s.side)
      if (!onSide(a, s.side) || Math.abs(run) < a.distanceTo(b) / 2) continue
      const t = (s.at - along(a, s.side)) / run
      if (t > 1e-4 && t < 1 - 1e-4 && !at.some((k) => Math.abs(k - t) < 1e-5)) at.push(t)
    }
    for (const t of at.sort((x, y) => x - y)) dense.push(a.clone().lerp(b, t))
  }
  const kept = dense.filter(
    (p) =>
      !reserved.some(({ side, from, to }) => {
        const v = along(p, side)
        return facing(p, side, o) && v > from + 1e-5 && v < to - 1e-5
      }),
  )
  const out: THREE.Vector2[] = []
  kept.forEach((p, i) => {
    const q = kept[(i + 1) % kept.length]
    out.push(p)
    if (openings.some((h) => holds(p, q, h))) return
    const count = Math.ceil(p.distanceTo(q) / step)
    for (let j = 1; j < count; j++) out.push(p.clone().lerp(q, j / count))
  })
  return polygon(out)
}

/** True for points close to the outermost line of a side. */
function facing(p: THREE.Vector2, side: Side, o: Outline): boolean {
  const { n } = SIDES[side]
  const reach = Math.max(...o.points.map((q) => q.x * n.x + q.y * n.y))
  return p.x * n.x + p.y * n.y > reach * 0.98
}

/** True when a spot lies on the wall between two neighbouring outline points. */
function holds(p: THREE.Vector2, q: THREE.Vector2, { side, at }: Spot): boolean {
  const a = along(p, side)
  const b = along(q, side)
  return onSide(p, side) && Math.abs(b - a) > p.distanceTo(q) / 2 && (a - at) * (b - at) < 0
}

/** Segments of an outline whose midpoint lies inside `width` of a spot. */
export function segmentsAt(o: Outline, spot: Spot, width: number): number[] {
  const n = o.points.length
  const mid = new THREE.Vector2()
  return o.points.flatMap((p, i) => {
    mid.copy(p).lerp(o.points[(i + 1) % n], 0.5)
    return onSide(mid, spot.side) &&
      Math.abs(along(mid, spot.side) - spot.at) < width / 2 &&
      Math.abs(along(o.points[(i + 1) % n], spot.side) - along(p, spot.side)) > 1e-6
      ? [i]
      : []
  })
}
