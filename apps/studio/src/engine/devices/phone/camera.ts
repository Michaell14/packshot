import * as THREE from 'three'
import {
  arc,
  circle,
  facet,
  fill,
  inset,
  loft,
  merge,
  mm,
  turned,
} from '../kit/geometry'
import { type Optics, type Prism, lensGlass } from '../kit/lens'
import { gap, rimIn } from '../kit/profile'
import type { Parts } from './parts'

/** Position in the back view, in mm from the centre of the phone. */
export interface Placed {
  x: number
  y: number
}

export interface Lens extends Placed {
  /** Outer diameter of the trim ring. */
  ring: number
  /** Diameter of the cover glass. */
  glass: number
  /** Height of the cover glass above the surface the lens stands on. */
  rise: number
  /** How far the glass stands proud of its ring. Negative sinks it. */
  proud: number
  /** Radius of the ring's shoulder. */
  shoulder: number
  /** Omit for a sensor behind plain black glass. */
  optics?: Optics
}

/** Every circle of a lens shares one count, so neighbouring facets line up and edges stay clean. */
const ROUND = 96

/** Rounded glass disc without a back, top face at `z`. */
function pane(radius: number, z: number, edge: number, segments = 72): THREE.BufferGeometry {
  const o = circle(radius, segments)
  return merge([fill(inset(o, edge), z), loft(o, arc(edge, z - edge, edge, 90, 0, 5))])
}

/** Trim ring and the cover glass with everything you can see through it. */
export function lens(parts: Parts, l: Lens, at: THREE.Matrix4) {
  const R = mm(l.ring / 2)
  const g = mm(l.glass / 2)
  const rise = mm(l.rise)
  const lip = rise - mm(l.proud)
  const sh = mm(l.shoulder)
  const seat = mm(0.14)
  const top = [{ inset: R - g - mm(0.05), z: lip, nx: 0, nz: 1 }, ...arc(sh, lip - sh, sh, 90, 0, 10)]
  const rim = rimIn(top, mm(0.08))
  const outer = circle(R, ROUND)
  parts.add('trim', loft(outer, [...rim, ...facet(0, lip - sh, 0, seat)]), at)
  parts.add('gasket', loft(outer, gap(rim, 'in', mm(0.6))), at)
  parts.add('bore', loft(outer, [...facet(0, seat, seat, seat), ...facet(seat, seat, seat, 0)]), at)

  const glass = l.glass - 0.06
  const edge = 0.13
  parts.add('gasket', loft(circle(mm(glass / 2), ROUND), facet(0, rise - mm(edge), 0, lip - mm(0.7))), at)
  const cover = lensGlass({ glass, edge, optics: l.optics, segments: ROUND }).translate(0, 0, l.rise)
  parts.add('lens', cover.scale(mm(1), mm(1), mm(1)), at)
}

export type Periscope = Placed & Prism

/** Flush light: a clear pane over a moulded optic with the diodes behind its centre. */
export function flash(parts: Parts, diameter: number, at: THREE.Matrix4) {
  const r = mm(diameter / 2)
  const floor = mm(-0.9)
  const eye = r * 0.2
  parts.add('diode', turned([[0, floor + mm(0.06)], [eye * 0.7, floor + mm(0.03)], [eye, floor - mm(0.03)]], 32), at)
  parts.add(
    'flash',
    turned(
      [
        [eye, floor - mm(0.03)],
        [r * 0.3, floor + mm(0.14)],
        [r * 0.44, floor + mm(0.02)],
        [r * 0.62, floor + mm(0.04)],
        [r * 0.72, floor + mm(0.2)],
        [r * 0.78, floor + mm(0.16)],
        [r * 0.95, mm(-0.2)],
      ],
      64,
    ),
    at,
  )
  parts.add('gasket', turned([[r * 0.95, mm(-0.2)], [r + mm(0.03), mm(-0.02)]], 64), at)
  parts.add('cover', pane(r - mm(0.03), mm(-0.02), mm(0.08), 56), at)
}

/** Flush black window for depth and focus sensors. */
export function sensor(parts: Parts, diameter: number, at: THREE.Matrix4, tone: 'black' | 'grey' = 'black') {
  parts.add(tone === 'grey' ? 'thermal' : 'sensor', pane(mm(diameter / 2 - 0.04), mm(-0.02), mm(0.08), 56), at)
}
