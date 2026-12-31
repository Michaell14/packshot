import { describe, expect, it } from 'vitest'
import { type Sight, type Turn, bestTurn } from '@/engine/layers/turn'

/** A page that reaches from corner to corner and gets upright, and as large as it can be, 24 degrees further round. */
const page = ({ yaw, roll }: Turn, more: Partial<Sight> = {}): Sight => {
  const off = Math.abs(yaw - 24) / 24
  const [w, h] = [1 + off, 2 - off]
  return { box: { x0: 0, y0: 0, x1: w, y1: h }, area: 1.4, read: 1 - 0.3 * off, slope: 18 * off + Math.abs(roll), ...more }
}
const TALL = [1, 1.6] as const

describe('the best turn', () => {
  it('goes towards what fills the frame, and not all the way', () => {
    const turn = bestTurn((by) => [page(by)], TALL, { rise: false, lean: false })!
    expect(turn).toMatchObject({ pitch: 0, roll: 0 })
    expect(turn.yaw).toBeGreaterThan(8)
    // What is left of its slant keeps it a picture instead of a plan.
    expect(page(turn).slope).toBeGreaterThanOrEqual(0.3 * page({ yaw: 0, pitch: 0, roll: 0 }).slope)
  })

  it('is none when nothing is gained', () => {
    const round = { box: { x0: 0, y0: 0, x1: 1, y1: 1 } }
    expect(bestTurn((by) => [page(by, round)], TALL, { rise: true, lean: true })).toBeNull()
  })

  it('never makes the page harder to read, at any moment of a film', () => {
    const worse = (by: Turn) => page(by, { read: 1 / (1 + Math.abs(by.yaw)) })
    expect(bestTurn((by) => [page(by), worse(by)], TALL, { rise: false, lean: false })).toBeNull()
  })

  it('does not let its lines climb further', () => {
    const steeper = (by: Turn) => page(by, { slope: 10 + Math.abs(by.yaw) })
    expect(bestTurn((by) => [steeper(by)], TALL, { rise: false, lean: false })).toBeNull()
  })

  it('leans and rises only where it may', () => {
    const flat = (by: Turn) => page({ ...by, yaw: 0 }, { area: 1.4 + by.pitch * 0.2 + Math.abs(by.roll) * 0.2, slope: 10 })
    expect(bestTurn((by) => [flat(by)], TALL, { rise: false, lean: false })).toBeNull()
    expect(bestTurn((by) => [flat(by)], TALL, { rise: true, lean: true })).toMatchObject({ yaw: 0, pitch: 8 })
  })
})
