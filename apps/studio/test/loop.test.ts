import { expect, it } from 'vitest'
import { loopsFor } from '@/editor/studio/loop'

it('closes the loop of a backdrop with a speed for the length, or a length for the speed', () => {
  expect(loopsFor(0.5, 4)).toEqual({ closed: false, speed: 2.5, length: 20 })
  expect(loopsFor(1, 4)).toEqual({ closed: false, speed: 2.5, length: 10 })
  expect(loopsFor(1.2, 20)).toMatchObject({ speed: 1, length: expect.closeTo(16.67, 2) })
  for (const [speed, duration] of [[2.5, 4], [0.5, 20], [1, 10], [0, 4]]) expect(loopsFor(speed, duration).closed).toBe(true)
})

it('offers no speed a backdrop does not have, and no length nobody wants', () => {
  expect(loopsFor(1, 1.5).speed).toBe(null)
  expect(loopsFor(1, 2).speed).toBe(5)
  expect(loopsFor(0.1, 4).length).toBe(null)
})
