import type * as THREE from 'three'
import { type Outline, type ProfilePoint, circle, loft, mm } from '../kit/geometry'
import { between, fillet, gap, mirrored, rimIn, spline } from '../kit/profile'
import { loftWhere, piercedWall } from '../kit/walls'
import { tucked } from './deck'
import type { Parts } from './parts'
import { bore, button, glassKey, pill, screw, slot, tray, usb } from './ports'
import { type Cut, type Seats, type Spot, segmentsAt } from './seats'
import type { EdgeCurve, PhoneSpec } from './specs'

/** What every part of the build needs to know about the body. */
export interface Shell {
  spec: PhoneSpec
  parts: Parts
  seats: Seats
  outline: Outline
  /** Face to side wall, seen from the front. */
  front: ProfilePoint[]
  /** Side wall to face, on the back. */
  back: ProfilePoint[]
  half: number
}

/** Turns a measured cross-section into a profile in world units, from the face to the side wall. */
export function edgeProfile(curve: EdgeCurve, depth: number): ProfilePoint[] {
  if ('radius' in curve) return fillet(mm(curve.lip), mm(depth / 2), mm(curve.radius))
  return spline(curve.points.map(([i, z]) => [mm(i), mm(z)]))
}

/** Openings cut into the frame's wall, matching the parts that `fittings` puts in them. */
export function openings(spec: PhoneSpec): Cut[] {
  const grown = (length: number, width: number, gap: number) => pill(mm(length + gap * 2), mm(width + gap * 2))
  const fromTop = (y: number) => mm(spec.height / 2 - y)
  return [
    ...spec.buttons.map((b) => ({
      side: b.side,
      at: fromTop(b.top),
      shape: grown(b.length, b.width, b.flush ? 0 : spec.gap),
    })),
    {
      side: 'bottom' as const,
      at: 0,
      z: mm(spec.usb.z ?? 0),
      shape: pill(mm(spec.usb.width), mm(spec.usb.height), 16),
    },
    ...(spec.screws?.x ?? []).map((x) => ({
      side: 'bottom' as const,
      at: mm(x),
      z: mm(spec.screws!.z ?? 0),
      shape: circle(mm(spec.screws!.diameter / 2), 32),
    })),
    ...spec.holes.flatMap((h) =>
      h.x.map((x) => ({ side: h.side, at: mm(x), z: mm(h.z ?? 0), shape: circle(mm(h.diameter / 2), 28) })),
    ),
    ...(spec.slots ?? []).map((s) => ({ side: s.side, at: mm(s.x), shape: pill(mm(s.length), mm(s.width)) })),
    ...(spec.tray
      ? [{ side: spec.tray.side, at: mm(spec.tray.x), shape: grown(spec.tray.length, spec.tray.width, 0) }]
      : []),
  ]
}

/** Middle of an antenna break along its side. */
const bandCentre = (spec: PhoneSpec, b: PhoneSpec['bands'][number]) =>
  mm(b.side === 'left' || b.side === 'right' ? spec.height / 2 - b.at : b.at)

/** Places where the outline has to be split so breaks start and end cleanly. */
export const bandEdges = (spec: PhoneSpec): Spot[] =>
  spec.bands.flatMap((b) =>
    [-0.5, 0.5].map((k) => ({ side: b.side, at: bandCentre(spec, b) + mm(k * b.width) })),
  )

/** The metal frame between front and back glass, interrupted by its antenna breaks. */
export function frame({ spec, parts, seats, outline, front, back }: Shell, cuts: Cut[]) {
  const band = new Set(
    spec.bands.flatMap((b) => segmentsAt(outline, { side: b.side, at: bandCentre(spec, b) }, mm(b.width))),
  )
  const plastic = (_: THREE.Vector2, segment: number) => band.has(segment)
  const metal = (_: THREE.Vector2, segment: number) => !band.has(segment)
  const holes = cuts.map((c) => ({ at: seats.point(c), z: c.z ?? 0, shape: c.shape }))
  const outer = rimIn(between(front, mm(spec.front.seam[0]), 0), mm(0.06))
  parts.add('gasket', loft(outline, gap(outer, 'in', mm(0.5))))
  const rear = spec.back.seam
    ? rimIn(between(mirrored(back), mm(spec.back.seam[0]), 0), mm(0.06))
    : tucked(mirrored(back))
  if (spec.back.seam) parts.add('gasket', loft(outline, mirrored(gap(rear, 'in', mm(0.5)))))
  const inner = mirrored(rear)
  parts.add('frame', [
    loftWhere(outline, outer, metal),
    piercedWall(outline, front[front.length - 1].z, back[0].z, holes, metal),
    loftWhere(outline, inner, metal),
  ])
  if (band.size) parts.add('band', loftWhere(outline, [...outer, ...inner], plastic))
}

/** Buttons, keys, ports, screws and trays, each seated in its opening. */
export function fittings({ spec, parts, seats }: Shell) {
  for (const b of spec.buttons) {
    const spot = seats.wall({ side: b.side, at: mm(spec.height / 2 - b.top) })
    if (b.flush) {
      glassKey(parts, mm(b.length), mm(b.width), spot)
      continue
    }
    bore(parts, pill(mm(b.length + spec.gap * 2), mm(b.width + spec.gap * 2)), spot, mm(spec.gap * 0.45), mm(0.7))
    button(parts, mm(b.length), mm(b.width), mm(0.45), spot)
  }
  usb(parts, mm(spec.usb.width), mm(spec.usb.height), seats.wall({ side: 'bottom', at: 0 }, mm(spec.usb.z ?? 0)))
  for (const x of spec.screws?.x ?? [])
    screw(parts, mm(spec.screws!.diameter), seats.wall({ side: 'bottom', at: mm(x) }, mm(spec.screws!.z ?? 0)))
  for (const { side, x: places, z = 0, diameter, bevel } of spec.holes)
    for (const x of places)
      bore(parts, circle(mm(diameter / 2), 28), seats.wall({ side, at: mm(x) }, mm(z)), mm(bevel), mm(1.3))
  for (const s of spec.slots ?? [])
    slot(parts, pill(mm(s.length), mm(s.width)), [mm(s.length), mm(s.width)], seats.wall({ side: s.side, at: mm(s.x) }))
  if (spec.tray) {
    const { side, x, length, width } = spec.tray
    tray(parts, mm(length), mm(width), seats.wall({ side, at: mm(x) }))
  }
}
