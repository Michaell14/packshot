import * as THREE from 'three'
import { circle, loft } from '../../kit/geometry'
import { steps } from '../../kit/surface'
import { Parts, smooth } from '../parts'
import type { StrapSpec } from '../specs'
import { type Loop, ROOT } from '../strap'
import type { BandDesign, BandSlot } from './index'
import { slab } from './slab'

const { smoothstep } = THREE.MathUtils

/** Widens a strap to the lug along a trumpet curve that starts at the corner of the case. */
export const flare = (strap: StrapSpec, halfW: number, length: number, e = 2.1) => (s: number) => {
  // Leaves the lug gently, or its corner would show as a kink.
  const t = Math.min(1, Math.hypot(Math.max(0, s + 5) / length, 0.14) - 0.14)
  // Inside the case the lug tapers, so it never breaks through the corner of the slot.
  return halfW + (strap.lug.halfW - halfW) * (1 - t) ** e - 0.45 * smoothstep(-s, 4.4, 6.5)
}

/** Shape of a moulded band. `halfW` is where the flare from the case ends, `tail` where the halves meet at the pin. */
interface Mould {
  halfW: number
  tail: number
  thickness: number
  flare: number
}

/**
 * Smooth moulded band. The short half carries a metal pin near its tip and a
 * wide opening behind it. The long half goes over the pin, then its tail
 * dives through the opening and hides against the wrist.
 */
export function sportBand(strap: StrapSpec, loop: Loop, o: Mould): BandDesign {
  const pin = 58
  const seat = loop.length - pin
  const wide = flare(strap, o.halfW, o.flare)
  // Both halves are as wide as each other where they meet.
  const taper = (meet: number) => (s: number) =>
    wide(s) - (o.halfW - o.tail) * smoothstep(s, o.flare * 0.5, meet)
  const lug = strap.lug.thickness
  const thickness = (s: number) => lug + (o.thickness - lug) * smoothstep(s, -3, o.flare)
  // A full round, as tight as the strap is thin.
  const edge = { reach: 1.05, p: 2.15 }
  // The lug is as flat as the slot it slides into.
  const arch = 0.32
  const crown = (s: number) => arch * smoothstep(s, 0, o.flare)
  // The sweep out of the case bends fastest at its start.
  const rows = steps(-5, 9, 0.6)

  const slot = pin - 11.5
  const short = pin + 8
  const top = new Parts<BandSlot>()
  const upperW = taper(pin)
  const thin = (s: number) => thickness(s) - 0.55 * smoothstep(s, slot - 14, slot - 4)
  const upper = slab({
    from: -ROOT,
    to: short,
    halfW: (s) => upperW(s) + 2.1 * smoothstep(s, slot - 19, slot - 1) * (1 - smoothstep(s, slot + 1, slot + 15)),
    tip: 8.5,
    thickness: thin,
    edge,
    crown,
    step: 1.3,
    rows,
    holes: [{ x: 0, s: slot, a: o.tail + 0.35, b: 3, r: 2.4, lip: 0.45 }],
    underside: 0.75,
  })
  top.add('strap', upper.body).add('strap', upper.edge)
  const under = thin(pin) / 2
  const stud = under + o.thickness + arch * 1.9
  const post: [number, number][] = [
    [2.75, stud + 0.95],
    [2.2, stud + 0.94],
    [1.4, stud + 0.87],
    [0.7, stud + 0.7],
    [0.2, stud + 0.42],
    [0.02, stud + 0.1],
    [0.1, stud - 0.15],
    [0.5, stud - 0.35],
    [1.3, stud - 0.5],
    [1.4, 0],
  ]
  const base: [number, number][] = [
    [0, -under + 0.1],
    [0, -under - 0.12],
    [0.12, -under - 0.32],
    [0.4, -under - 0.4],
    [2, -under - 0.44],
    [4.4, -under - 0.46],
  ]
  top.add('hardware', loft(circle(2.75, 48), smooth(post)).translate(0, pin, 0))
  top.add('pin', loft(circle(4.4, 64), smooth(base)).translate(0, pin, 0))

  // Holes are spaced so that one of them always meets the pin.
  const holes = [-3, -2, -1, 0, 1, 2, 3].map((k) => ({ x: 0, s: seat + k * 6.5, a: 1.95, b: 1.5, lip: 0.28 }))
  const long = seat + 3 * 6.5 + 14
  const bottom = new Parts<BandSlot>()
  const lower = slab({
    from: -ROOT,
    to: long,
    halfW: taper(seat),
    tip: 9,
    thickness,
    edge,
    crown,
    step: 1.3,
    rows,
    holes,
    underside: 0.75,
  })
  bottom.add('strap', lower.body).add('strap', lower.edge)

  const lift = (o.thickness + thin(pin)) / 2 + arch
  const dive = loop.length - slot
  return {
    top: { parts: top, length: short, rise: () => 0 },
    bottom: {
      parts: bottom,
      length: long,
      rise: (s) => lift * (smoothstep(s, dive - 34, dive - 22) - 2 * smoothstep(s, dive - 5.5, dive + 5.5)),
    },
  }
}
