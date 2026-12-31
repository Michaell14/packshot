import { describe, expect, it } from 'vitest'
import { LOOK, blockAt, blocksIn } from '../src/editor/overlays/detail'

/** A white page with things drawn on it, as `[x, y, width, height, lines]`: rows of letters. Small ones are grey from afar. */
function page(things: [number, number, number, number, number][], height = 480) {
  const data = new Uint8ClampedArray(LOOK * height * 4).fill(255)
  for (const [x, y, w, h, lines] of things) {
    const line = h / lines
    const ink = line < 10 ? 170 : 20
    for (let v = y; v < y + h; v++)
      for (let u = x; u < x + w; u++) {
        const letters = Math.floor((v - y) % line) < line * 0.7 && Math.floor((u - x) / Math.max(1, line / 4)) % 2 === 0
        if (letters) data.fill(ink, (v * LOOK + u) * 4, (v * LOOK + u) * 4 + 3)
      }
  }
  return { data, width: LOOK, height }
}
const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(0.035)

describe('the detail a move opens on', () => {
  it('is the headline, all of it', () => {
    const [first] = blocksIn(page([[24, 60, 160, 28, 1], [24, 160, 190, 60, 10], [24, 300, 60, 6, 1]]))
    near(first.x, 24 / LOOK)
    near(first.y, 60 / 480)
    near(first.w, 160 / LOOK)
    near(first.h, 28 / 480)
  })

  it('takes a page apart that is too full to be told apart at first', () => {
    // Rows closer together than two cells, which run into one from top to bottom.
    const rows = Array.from({ length: 28 }, (_, i): [number, number, number, number, number] => [10, 20 + i * 16, 210, 8, 1])
    const found = blocksIn(page(rows))
    expect(found.length).toBeGreaterThan(5)
    for (const { h } of found) expect(h).toBeLessThanOrEqual(0.45)
  })

  it('is one line of large type between rules from edge to edge', () => {
    const image = page([[12, 104, 200, 40, 1]])
    // Bars above and below, a hair away from the letters.
    for (const y of [95, 147, 200, 250])
      for (let u = 0; u < LOOK * 3; u++) image.data.fill(0, (y * LOOK + u) * 4, (y * LOOK + u) * 4 + 3)
    const [first] = blocksIn(image)
    near(first.y, 104 / 480)
    near(first.w, 200 / LOOK)
  })

  it('is not the wide button at the foot of a page, however loud it is', () => {
    const image = page([[24, 60, 100, 20, 1]])
    for (let v = 400; v < 432; v++) image.data.fill(90, (v * LOOK + 12) * 4, (v * LOOK + 228) * 4)
    const [first, second] = blocksIn(image)
    near(first.y, 60 / 480)
    // It can still be pointed at.
    near(second.y, 400 / 480)
  })

  it('is nothing on an empty page, and what somebody pointed at when they did', () => {
    expect(blocksIn(page([]))).toEqual([])
    const blocks = blocksIn(page([[24, 60, 160, 28, 1], [24, 380, 60, 16, 1]]))
    near(blockAt(blocks, 0.3, 0.8)!.y, 380 / 480)
    expect(blockAt([], 0.3, 0.8)).toBeUndefined()
  })
})
