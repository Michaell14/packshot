import { Vector4 } from 'three'
import { describe, expect, it, vi } from 'vitest'
import type { Rect } from '@/editor/overlays/detail'
import { type Look, findMoments } from '@/editor/overlays/moments'

vi.stubGlobal('location', { origin: 'http://localhost' })
vi.stubGlobal('matchMedia', () => ({ matches: false }))
vi.stubGlobal('document', { documentElement: { addEventListener: () => {} } })
const { onScreen, restsOf } = await import('@/editor/overlays/look-through')

const [WIDTH, HEIGHT] = [160, 100]
type Box = [x: number, y: number, w: number, h: number]

/** Ten seconds of a white page, four looks a second. `boxes` says what is dark at a time. */
function recording(boxes: (time: number) => Box[], length = 10): Look[] {
  return Array.from({ length: length * 4 }, (_, i) => {
    const pixels = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(255)
    for (const [x, y, w, h] of boxes(i / 4))
      for (let row = y; row < y + h; row++) pixels.fill(20, (row * WIDTH + x) * 4, (row * WIDTH + x + w) * 4)
    return { time: i / 4, pixels }
  })
}
/** `stands` is what stands out on a page at a time. */
const find = (boxes: (time: number) => Box[], length?: number, stands: (time: number) => Rect[] = () => [], since = 0) =>
  findMoments(recording(boxes, length), WIDTH, async (time) => stands(time), { since })

describe('moments of a recording', () => {
  it('are where something changes for good, from the last look before it', async () => {
    const [moment, ...others] = await find((t) => (t >= 4 ? [[20, 20, 50, 30]] : []))
    expect(others).toEqual([])
    expect(moment.from).toBe(3.75)
    expect(moment.x).toBeLessThan(20 / WIDTH)
    expect(moment.x + moment.w).toBeGreaterThan(70 / WIDTH)
    expect(moment.y + moment.h).toBeGreaterThan(50 / HEIGHT)
    expect(moment.w).toBeLessThan(0.5)
  })

  it('leave out a pointer that wanders over the page', async () => {
    expect(await find((t) => [[Math.floor(t * 14), 40, 2, 3]])).toEqual([])
  })

  it('leave out a large pointer that moves a little', async () => {
    expect(await find((t) => [[40 + Math.floor(t * 4), 40, 4, 4]])).toEqual([])
  })

  it('are what stands out on each page that stays, a little after it has come', async () => {
    const whole: Box = [0, 0, WIDTH, HEIGHT]
    const pages = (t: number): Box[] => (t < 3 ? [] : t < 4 ? [whole] : t < 7 ? [[0, 0, WIDTH, 40]] : [[0, 30, WIDTH, 70]])
    const asked: number[] = []
    const found = await find(pages, 12, (t) => {
      asked.push(t)
      return t < 3 ? [] : [{ x: 0.1, y: 0.4, w: 0.4, h: 0.08 }]
    })
    // The page in between is gone too soon, and nothing stands out on the first.
    expect(found.map((m) => m.from)).toEqual([4.5, 7.5])
    expect(asked.sort((a, b) => a - b)).toEqual([1.375, 5.375, 9.5])
    // A line of type is shown as one, with a little room around it.
    expect(found[0]).toMatchObject({ x: expect.closeTo(0.06), y: expect.closeTo(0.36), w: expect.closeTo(0.48), h: expect.closeTo(0.16) })
  })

  it('leave the first page to a headline, and come later to one that stays', async () => {
    const whole: Box = [0, 0, WIDTH, HEIGHT]
    const stands = () => [{ x: 0.1, y: 0.4, w: 0.4, h: 0.08 }]
    const from = async (first: number, since: number) =>
      (await find((t) => (t < first ? [] : [whole]), 10, stands, since)).map((m) => m.from)
    expect(await from(3, 0)).toEqual([0.5, 3.5])
    expect(await from(3, 2.6)).toEqual([3.5])
    expect(await from(5, 2.6)).toEqual([2.6, 5.5])
  })

  it('leave a page that was scrolled its whole blocks', async () => {
    // Lines of words that go up, which is far less than half of the picture.
    const words = (by: number): Box[] => Array.from({ length: 10 }, (_, i) => [30, 4 + i * 10 - by, 100, 2] as Box).filter(([, y]) => y >= 0)
    const [cut, heading] = [{ x: 0.1, y: 0, w: 0.6, h: 0.2 }, { x: 0.2, y: 0.5, w: 0.5, h: 0.1 }]
    const found = await find((t) => words(t < 4 ? 0 : 5), 10, (t) => (t < 4 ? [] : [cut, heading]))
    expect(found.map((m) => m.from)).toEqual([4.5])
    expect(found[0].y).toBeCloseTo(0.46)
  })

  it('do not show a page again that comes back', async () => {
    const found = await find((t) => (t >= 3 && t < 6 ? [[0, 0, WIDTH, HEIGHT]] : []), 10, () => [{ x: 0.1, y: 0.4, w: 0.4, h: 0.08 }])
    // It is there for longer the second time.
    expect(found.map((m) => m.from)).toEqual([3.5, 6.5])
  })

  it('prefer what happens on a page to what stands there', async () => {
    const found = await find((t) => (t >= 5 ? [[90, 50, 50, 40]] : []), 10, () => [{ x: 0.1, y: 0.1, w: 0.4, h: 0.08 }])
    expect(found.map((m) => m.from)).toEqual([4.75])
  })

  it('show what comes, and not that it goes again', async () => {
    const found = await find((t) => (t >= 2 && t < 7 ? [[100, 60, 40, 20]] : []))
    expect(found.map((m) => m.from)).toEqual([1.75])
  })

  it('go to the largest of several changes, at the time that one begins', async () => {
    const [moment] = await find((t) => [...(t >= 3 ? [[4, 4, 12, 6] as Box] : []), ...(t >= 3.5 ? [[90, 50, 50, 40] as Box] : [])])
    expect(moment.from).toBe(3.25)
    expect(moment.x).toBeGreaterThan(0.4)
  })

  it('are the block that stands out where a change goes over the whole width', async () => {
    // A number that counts up over a list that fills.
    const filled = (t: number): Box[] => (t < 3 ? [] : [[10, 8, 60, 20], [10, 30, 140, 24]])
    const [number, list] = [{ x: 0.06, y: 0.08, w: 0.4, h: 0.2 }, { x: 0.06, y: 0.3, w: 0.88, h: 0.24 }]
    const [moment, ...others] = await find(filled, 10, () => [{ x: 0.6, y: 0.1, w: 0.3, h: 0.1 }, number, list])
    expect(others).toEqual([])
    expect(moment).toMatchObject({ from: 2.75 })
    expect([moment.x, moment.y]).toEqual([expect.closeTo(0.02), expect.closeTo(0.04)])
    expect(moment.w).toBeLessThan(0.6)
    // Where it is all one thing, that is what there is to see.
    expect((await find(filled, 10, () => [list]))[0].w).toBeGreaterThan(0.85)
  })

  it('are the four that matter most, in their order, with time between them', async () => {
    const at = (t: number, box: Box) => (time: number) => (time >= t ? [box] : [])
    const all = [
      at(2, [0, 0, 40, 30]),
      at(5, [110, 0, 40, 30]),
      at(6.5, [70, 40, 12, 6]),
      at(8, [0, 60, 40, 30]),
      at(11, [110, 60, 40, 30]),
      at(14, [60, 80, 10, 6]),
    ]
    const found = await find((t) => all.flatMap((box) => box(t)), 18)
    expect(found.map((m) => m.from)).toEqual([1.75, 4.75, 7.75, 10.75])
  })

  it('do not come with the end of the film', async () => {
    expect(await find((t) => (t >= 9.5 ? [[20, 20, 50, 30]] : []))).toEqual([])
    expect(await findMoments([], WIDTH, async () => [])).toEqual([])
  })
})

describe('the camera at those moments', () => {
  it('has time to get there, stays until all is there, and leaves in time for the next', () => {
    expect(restsOf([{ from: 0.25, to: 0.5 }])).toEqual([{ at: 1, hold: 1 }])
    expect(restsOf([{ from: 3, to: 4.5 }, { from: 12, to: 20 }])).toEqual([{ at: 3, hold: 2.3 }, { at: 12, hold: 3 }])
    expect(restsOf([{ from: 3, to: 6 }, { from: 5.5, to: 6 }])[0]).toEqual({ at: 3, hold: 1.3 })
  })

  it('finds the part on the screen, whatever is cut off', () => {
    // The left half of the recording fills the screen.
    const half = new Vector4(0.5, 1, 0, 0)
    expect(onScreen({ x: 0.1, y: 0.2, w: 0.2, h: 0.3 }, half)).toEqual({
      x: 0.2,
      y: 0.2,
      w: expect.closeTo(0.4, 5),
      h: expect.closeTo(0.3, 5),
    })
    expect(onScreen({ x: 0.45, y: 0, w: 0.4, h: 1 }, half)).toBeNull()
  })

  it('finds it in the pane that shows it', () => {
    // Twice as long as a pane: the left one has the upper half, the right one the lower.
    const [left, right] = [new Vector4(2, 0.5, 0, 0), new Vector4(2, 0.5, -1, 0.5)]
    const low = { x: 0.2, y: 0.7, w: 0.4, h: 0.1 }
    expect(onScreen(low, left, [0, 0.5])).toBeNull()
    expect(onScreen(low, right, [0.5, 1])).toEqual({
      x: expect.closeTo(0.6, 5),
      y: expect.closeTo(0.4, 5),
      w: expect.closeTo(0.2, 5),
      h: expect.closeTo(0.2, 5),
    })
  })
})
