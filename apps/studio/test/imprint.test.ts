import { createShot } from '@packshot/core'
import { describe, expect, it } from 'vitest'
import type { SetContext } from '@/engine/contracts'
import { Imprint } from '@/engine/sets/kit/imprint'
import type { Footprint } from '@/engine/sets/kit/stage-set'

/** Two panels that rise from a hinge along z, as steep as a half-open foldable on its back. */
const wings = (at = 0) => {
  const points: number[] = []
  for (const side of [-1, 1])
    for (let i = 0; i <= 20; i++) for (const z of [-0.7, 0.7]) points.push(at + (side * i) / 28, i / 28, z)
  return points
}

const lay = (points: number[], f: Partial<Footprint> = {}) =>
  new Imprint(createShot({}), { groundY: 0, points: () => [points] } as unknown as SetContext, {
    x: 0, z: 0, width: 1.5, depth: 1.4, height: 0.8, across: 2, moving: false, ...f,
  })

describe('the ground under a device', () => {
  it('stays below raised wings and swells up freely next to them', () => {
    const print = lay(wings())
    for (const x of [-0.6, -0.3, 0, 0.3, 0.6]) expect(print.under(x, 0, 1)).toBeLessThan(Math.abs(x) + 0.03)
    expect(print.under(0.5, 0, 0.05)).toBe(0.05)
    expect(print.under(1.2, 0, 1)).toBe(1)
  })

  it('only touches where a device comes down to it', () => {
    const print = lay(wings())
    expect(print.distance(0, 0)).toBeLessThan(0)
    expect(print.distance(0.5, 0)).toBeGreaterThan(0.3)
    expect(print.reach).toBeCloseTo(Math.hypot(20 / 28, 0.7))
  })

  it('is laid again for another pose, not for a device that takes it along', () => {
    const print = lay(wings())
    expect(lay(wings(3), { x: 3 }).matches(print)).toBe(true)
    expect(lay(wings(0.2)).matches(print)).toBe(false)
    expect(print.matches(null)).toBe(false)
  })
})
