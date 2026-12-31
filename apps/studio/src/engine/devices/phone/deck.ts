import * as THREE from 'three'
import { GRAIN_TILE } from '../kit/assembly'
import {
  type Outline,
  type ProfilePoint,
  arc,
  facet,
  fill,
  inset,
  loft,
  mm,
  roundedRect,
  translate,
} from '../kit/geometry'
import { at } from '../kit/profile'
import { type Spot, divide } from './seats'

/**
 * Camera decks: the raised part of the back that carries the lenses. Built in
 * the back frame (x right seen from behind, z = 0 on the back face, z up is
 * away from the phone).
 */

export interface DeckShape {
  x: number
  y: number
  width: number
  height: number
  /** Corner radius in mm. */
  corner: number
  smoothing?: number
  /** Height above the back face in mm. */
  rise: number
}

export const deckOutline = (s: DeckShape): Outline =>
  translate(roundedRect(mm(s.width), mm(s.height), mm(s.corner), s.smoothing ?? 0.42, 28), mm(s.x), mm(s.y))

/** Flat top with openings for lenses and windows, and a crisp rounded rim that ends at `turn` degrees. */
function top(o: Outline, rise: number, rim: number, turn: number, holes: Outline[]): THREE.BufferGeometry[] {
  return [fill(inset(o, rim), rise, 1, holes), loft(o, tucked(arc(rim, rise - rim, rim, 90, turn, 5)))]
}

/**
 * Runs an edge a little way under the flat face it borders. The triangulator
 * drops points along straight lines, and this keeps the background from
 * glinting through the joins.
 */
export function tucked(edge: ProfilePoint[]): ProfilePoint[] {
  const [first] = edge
  return [{ ...first, inset: first.inset + mm(0.2), z: first.z - mm(0.006) }, ...edge]
}

/** Free-standing block with straight walls. `lip` leaves a small ledge at the base. */
export function blockDeck(s: DeckShape, edge: number, holes: Outline[], lip?: { width: number; height: number }) {
  const o = deckOutline(s)
  const rise = mm(s.rise)
  const r = mm(edge)
  const profile: ProfilePoint[] = tucked(arc(r, rise - r, r, 90, 0, 8))
  if (lip) {
    const w = mm(lip.width)
    const h = mm(lip.height)
    const e = mm(0.12)
    profile.push(...facet(0, rise - r, 0, h), ...facet(0, h, -w + e, h), ...arc(-w + e, h - e, e, 90, 0, 4))
    profile.push({ inset: -w, z: mm(-0.1), nx: 1, nz: 0 })
  } else profile.push({ inset: 0, z: mm(-0.1), nx: 1, nz: 0 })
  return [fill(inset(o, r), rise, 1, holes), loft(o, profile)]
}

/** Distance from a point to an outline, assuming the point is inside. */
function depthInside(o: Outline, x: number, y: number): number {
  let best = Number.POSITIVE_INFINITY
  const n = o.points.length
  for (let i = 0; i < n; i++) {
    const a = o.points[i]
    const b = o.points[(i + 1) % n]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const t = THREE.MathUtils.clamp(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1)
    best = Math.min(best, Math.hypot(a.x + dx * t - x, a.y + dy * t - y))
  }
  return best
}

export interface Flare {
  /** How far the skirt reaches out from the top edge, per direction, in mm. */
  side: number
  up: number
  down: number
  /**
   * Antenna let into the skirt: a short wall under the rim, then a cove of
   * plastic that runs all the way round. Without it the skirt is one sweep.
   */
  cove?: { wall: number; width: number; drop: number }
}

/** Row of a skirt's cross-section. `x` runs outwards from the deck's outline, the normal is (nx, nz). */
interface Rung {
  x: number
  z: number
  nx: number
  nz: number
  /** Starts a new surface, so no faces reach back to the rung before. */
  fresh?: boolean
  band?: boolean
}

const slopeOf = (degrees: number) => Math.tan(THREE.MathUtils.degToRad(degrees))

/** Curve between two points that leaves and arrives along the given directions, as rungs with exact normals. */
function curve(
  from: [x: number, z: number],
  leave: [x: number, z: number],
  arrive: [x: number, z: number],
  to: [x: number, z: number],
  steps: number,
): Rung[] {
  const [p1, p2] = [
    [from[0] + leave[0], from[1] + leave[1]],
    [to[0] - arrive[0], to[1] - arrive[1]],
  ]
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps
    const u = 1 - t
    const [x, z] = [0, 1].map(
      (k) => u * u * u * from[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * to[k],
    )
    const [dx, dz] = [0, 1].map(
      (k) => 3 * u * u * (p1[k] - from[k]) + 6 * u * t * (p2[k] - p1[k]) + 3 * t * t * (to[k] - p2[k]),
    )
    const len = Math.hypot(dx, dz)
    return { x, z, nx: -dz / len, nz: dx / len, fresh: i === 0 }
  })
}

/** Cross-section from the rim at height `start` to the foot, where it lands along the slope of the body. */
function section(start: number, reach: number, foot: number, slope: number, cove: Flare['cove']): Rung[] {
  if (!cove) {
    const pull = (start - foot) * 0.56
    const steep = THREE.MathUtils.degToRad(64)
    const flat = reach * 0.56
    return curve(
      [0, start],
      [Math.cos(steep) * pull, -Math.sin(steep) * pull],
      [flat, slope * flat],
      [reach, foot],
      18,
    )
  }
  const ledge = start - mm(cove.wall)
  const crest: [number, number] = [mm(cove.width), ledge - mm(cove.drop)]
  const fall = -slopeOf(16)
  const lean = mm(cove.width) * 0.62
  const roll = (reach - crest[0]) * 0.42
  return [
    { x: 0, z: start, nx: 1, nz: 0, fresh: true },
    { x: 0, z: ledge, nx: 1, nz: 0 },
    ...curve([0, ledge], [mm(0.08), -mm(cove.drop) * 0.6], [lean, lean * fall], crest, 7).map((r) => ({
      ...r,
      band: true,
    })),
    ...curve(crest, [roll, roll * fall], [roll, roll * slope], [reach, foot], 14),
  ]
}

export interface Skirt {
  /** Surfaces in body material. */
  body: THREE.BufferGeometry
  /** Surfaces in antenna plastic. */
  band?: THREE.BufferGeometry
  top: THREE.BufferGeometry[]
}

/**
 * Deck that grows out of the back. The skirt lands tangent to the body, even
 * where the body itself is already rounding off, so light runs over the join
 * unbroken. With `blend`, V runs from 0 at the top to 1 at the foot for
 * materials that fade. `crossing` is where a side antenna runs up to the deck.
 */
export function flaredDeck(
  s: DeckShape,
  flare: Flare,
  body: { outline: Outline; back: ProfilePoint[]; half: number },
  holes: Outline[],
  { crossing, blend }: { crossing?: { y: number; width: number }; blend?: boolean } = {},
): Skirt {
  const spots: Spot[] = crossing
    ? (['left', 'right'] as const).flatMap((side) =>
        [-0.5, 0.5].map((k) => ({ side, at: mm(crossing.y + k * crossing.width) })),
      )
    : []
  const o = divide(deckOutline(s), spots, [], mm(6))
  const rise = mm(s.rise)
  const rim = mm(0.16)
  const n = o.points.length
  // `back` runs from the side wall inwards; reversed it reads like any other edge.
  const edge = body.back.map((p) => ({ ...p, z: -p.z, nz: -p.nz })).reverse()
  const ground = (x: number, y: number) => at(edge, depthInside(body.outline, x, y)).z - body.half

  const pos: number[] = []
  const nor: number[] = []
  const uv: number[] = []
  // Keeps the foot clear of the back it lies on.
  const lift = mm(0.012)
  let rungs: Rung[] = []
  for (let c = 0; c <= n; c++) {
    const p = o.points[c % n]
    const d = o.normals[c % n]
    const reach = mm(flare.side + ((d.y > 0 ? flare.up : flare.down) - flare.side) * d.y * d.y)
    const [fx, fy] = [p.x + d.x * reach, p.y + d.y * reach]
    const e = mm(0.12)
    const slope = (ground(fx + d.x * e, fy + d.y * e) - ground(fx - d.x * e, fy - d.y * e)) / (2 * e)
    rungs = section(rise - rim, reach, ground(fx, fy), slope, flare.cove)
    rungs.forEach(({ x, z, nx, nz }, r) => {
      const t = r / (rungs.length - 1)
      pos.push(p.x + d.x * x, p.y + d.y * x, z + lift * t)
      nor.push(d.x * nx, d.y * nx, nz)
      uv.push(o.lengths[c], blend ? mm(GRAIN_TILE) * t : x + rise - z)
    })
  }

  const index = { body: [] as number[], band: [] as number[] }
  const rows = rungs.length
  for (let c = 0; c < n; c++) {
    const mid = (o.points[c].y + o.points[(c + 1) % n].y) / 2
    const crossed = crossing && Math.abs(mid - mm(crossing.y)) < mm(crossing.width) / 2
    for (let r = 1; r < rows; r++) {
      if (rungs[r].fresh) continue
      const i = c * rows + r - 1
      index[crossed || rungs[r].band ? 'band' : 'body'].push(i, i + 1, i + rows, i + rows, i + 1, i + rows + 1)
    }
  }
  const surface = (faces: number[]) => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setIndex(faces)
    return g
  }
  return {
    body: surface(index.body),
    band: index.band.length ? surface(index.band) : undefined,
    top: top(o, rise, rim, flare.cove ? 0 : 20, holes),
  }
}
