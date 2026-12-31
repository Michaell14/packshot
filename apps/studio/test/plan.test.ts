import { type Shot, createProject, evaluateShot } from '@packshot/core'
import { describe, expect, it } from 'vitest'
import { type Hold, coneOf, depthAfter, freeSpot, holdAt, planOf, planeAt, steps } from '@/editor/studio/plan/geometry'
import { lampsOf } from '@/editor/studio/plan/lamps'

const ASPECT = 1.6
const shot = (camera: object, more: object = {}): Shot =>
  createProject({
    shots: [{ devices: [{ id: 'd', model: 'iphone-17-pro' }], camera: { lens: 85, ...camera }, ...more }],
  } as never).shots[0]
const plan = (camera: object, more?: object) => {
  const one = shot(camera, more)
  return planOf(one, evaluateShot(one, 0), ASPECT)
}
const middle = (points: [number, number][]) => points.reduce((sum, [x]) => sum + x, 0) / points.length

describe('the studio from above', () => {
  it('has the camera closer for a closer picture, by the same step for the same change', () => {
    const [far, mid, near] = [0.5, 1, 2].map((zoom) => plan({ zoom }).camera)
    expect(far).toBeGreaterThan(mid)
    expect(mid - near).toBeCloseTo(far - mid, 5)
  })

  it('leaves a hand room to be exact: one percent for a pixel', () => {
    expect(steps(1)).toBeCloseTo(1.01, 2)
    expect(steps(80)).toBe(2)
    expect(steps(-80)).toBe(0.5)
  })

  it('brings a raised camera over the device, and closes what it takes in', () => {
    const tall = (points: [number, number][]) => Math.max(...points.map(([, y]) => y)) - Math.min(...points.map(([, y]) => y))
    const [level, raised, flat] = [0, 50, 89.9].map((pitch) => plan({ pitch }))
    expect(level.camera).toBeCloseTo(level.reach, 5)
    expect(raised.camera).toBeCloseTo(raised.reach * Math.cos((50 * Math.PI) / 180), 5)
    expect(flat.camera).toBeLessThan(1)
    const [far, near, picture] = [level, raised, flat].map((p) => coneOf(p, ASPECT, 84))
    expect(Math.min(...far.map(([, y]) => y))).toBeCloseTo(-84, 5)
    expect(tall(near)).toBeLessThan(tall(far))
    // Straight above, it is the picture itself.
    expect(tall(picture)).toBeCloseTo((2 * flat.half) / ASPECT, 0)
    expect(Math.max(...picture.map(([x]) => x))).toBeCloseTo(flat.half, 0)
  })

  it('has what a level camera takes in end between the ends of the paper', () => {
    for (const camera of [{ zoom: 0.1 }, { zoom: 1, lens: 14 }, { zoom: 6, lens: 14 }]) {
      const p = plan(camera)
      expect((p.half * (p.reach + 30)) / p.reach).toBeLessThanOrEqual(122.001)
    }
  })

  it('shows from the side how a device lies or stands', () => {
    const size = (rotation: number[]) => {
      const points = plan({}, { devices: [{ id: 'd', model: 'iphone-17-pro', rotation }] }).side!.parts.flat()
      return [0, 1].map((k) => Math.max(...points.map((p) => p[k])) - Math.min(...points.map((p) => p[k])))
    }
    const [[across, up], [along, thick]] = [size([0, 0, 0]), size([-90, 0, 0])]
    expect(up).toBeGreaterThan(across * 5)
    expect(along).toBeGreaterThan(thick * 5)
  })

  it('shows a device between the edges of the picture exactly when it is in it', () => {
    const inside = plan({ zoom: 1 })
    const reach = (p: typeof inside) => Math.max(...p.devices[0].parts.flat().map(([x]) => Math.abs(x)))
    expect(reach(inside)).toBeLessThan(inside.half)
    const cut = plan({ zoom: 6 })
    expect(reach(cut)).toBeGreaterThan(cut.half)
  })

  it('keeps left on the left, from wherever the camera looks', () => {
    const pair = { devices: [{ id: 'a', model: 'iphone-17-pro' }, { id: 'b', model: 'iphone-17-pro', position: [1, 0, 0] }] }
    const order = (yaw: number) => {
      const [a, b] = plan({ yaw }, pair).devices.map((d) => middle(d.parts[0] as [number, number][]))
      return b - a
    }
    expect(order(0)).toBeGreaterThan(0)
    expect(order(180)).toBeLessThan(0)
  })

  it('turns lights that stand in the room the other way than the camera, and not those that follow it', () => {
    expect(plan({ yaw: 30 }, { lighting: { rig: 'softbox' } }).turn).toBe(-30)
    expect(plan({ yaw: 30 }, { lighting: { rig: 'softbox', followCamera: true, rotation: 10 } }).turn).toBe(10)
  })

  it('moves the focus by what the hand moved it', () => {
    const p = plan({ zoom: 1, pitch: 20 })
    const [before, after] = [p.distance, depthAfter(p, p.distance, 8)].map((depth) => planeAt(p, depth, 66).y)
    expect(before).toBeCloseTo(0, 5)
    expect(after).toBeCloseTo(8, 5)
  })
})

describe('a hand on the plan', () => {
  const spot = (name: string, x: number, y: number): Hold<string> => ({ name, lines: [[[x, y]]], size: 8, reach: 16 })
  const across: Hold<string> = { name: 'focus', lines: [[[-60, 0], [60, 0]]], size: 0, reach: 9 }

  it('gets what has its middle closest, not what was drawn last', () => {
    const holds = [spot('camera', 0, 40), spot('light', 6, 30)]
    expect(holdAt([6, 29], holds)).toBe('light')
    expect(holdAt([6, 29], holds.toReversed())).toBe('light')
    expect(holdAt([0, 41], holds)).toBe('camera')
    expect(holdAt([-14, 44], holds)).toBe('camera')
  })

  it('gets a spot and not the line that runs through it, and the line everywhere else', () => {
    const holds = [across, spot('light', 20, 3)]
    expect(holdAt([20, 0], holds)).toBe('light')
    expect(holdAt([33, 1], holds)).toBe('focus')
    expect(holdAt([-50, 4], holds)).toBe('focus')
  })

  it('gets nothing in between, unless it is a finger', () => {
    expect(holdAt([30, 12], [across])).toBe(null)
    expect(holdAt([30, 12], [across], true)).toBe('focus')
  })
})

it('puts a label in the first place that is free, or in the least crowded one', () => {
  const [a, b, c] = [0, 50, 100].map((x) => ({ x, y: 0, w: 30, h: 12 }))
  expect(freeSpot([a, b, c], [])).toBe(a)
  expect(freeSpot([a, b, c], [[10, 5]])).toBe(b)
  expect(freeSpot([a, b], [[10, 5], [20, 5], [60, 5]])).toBe(b)
})

describe('the lamps of a rig', () => {
  it('stand where the engine hangs them, in their colour', () => {
    const [left, right] = lampsOf('neon')
    expect([left, right].map((l) => Math.round(l.azimuth)).sort((a, b) => a - b)).toEqual([-96, 98])
    expect(new Set([left.color, right.color])).toEqual(new Set(['#ff2f8e', '#1fa2ff']))
  })

  it('are few, without the ones above the set', () => {
    for (const id of ['softbox', 'gallery', 'window', 'overhead']) {
      expect(lampsOf(id).length).toBeGreaterThan(0)
      expect(lampsOf(id).length).toBeLessThanOrEqual(8)
      expect(lampsOf(id).every((l) => l.elevation < 72)).toBe(true)
    }
  })
})
