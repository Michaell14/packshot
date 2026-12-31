import { describe, expect, it } from 'vitest'
import { accentOf, calmRow, detailOf, isCutout, sidesOf } from '../src/lib/glance'

type Colour = [number, number, number, number?]

/** A picture painted by a function of the place. */
function paint(width: number, height: number, at: (x: number, y: number) => Colour) {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [r, g, b, a = 255] = at(x, y)
      data.set([r, g, b, a], (y * width + x) * 4)
    }
  return { data, width, height }
}
const WHITE: Colour = [255, 255, 255]
const INK: Colour = [20, 20, 24]
/** Letters, more or less. */
const words = (x: number, y: number): Colour => ((x * 7 + y * 13) % 5 < 2 ? INK : WHITE)

describe('a glance at a picture', () => {
  it('tells an outline from a picture with round corners', () => {
    expect(isCutout(paint(48, 48, (x, y) => ((x - 24) ** 2 + (y - 24) ** 2 < 400 ? INK : [0, 0, 0, 0])))).toBe(true)
    expect(isCutout(paint(48, 48, (x, y) => (x + y < 6 ? [0, 0, 0, 0] : WHITE)))).toBe(false)
  })

  it('knows the colours down the sides, whatever touches the edge here and there', () => {
    const sides = sidesOf(paint(48, 48, (x, y) => (y < 24 ? WHITE : y === 30 && x === 0 ? [255, 0, 0] : [16, 32, 48])))
    expect(sides).toEqual([...Array(4).fill('#ffffff'), ...Array(4).fill('#102030')])
  })

  it('finds the colour that stands out, not a speck of a stronger one', () => {
    const page = paint(100, 60, (x, y) => (x === 0 && y === 0 ? [255, 0, 0] : x > 70 && y > 40 ? [91, 52, 214] : WHITE))
    expect(accentOf(page)).toBe('#5b34d6')
    expect(accentOf(paint(100, 60, (x) => (x % 9 ? WHITE : INK)))).toBeUndefined()
  })

  it('has a number for every place, even in a banner that is one pixel high', () => {
    expect(detailOf(paint(96, 1, words))).toMatch(/^\d+$/)
    expect(detailOf(paint(1, 96, words))).toMatch(/^\d+$/)
  })

  it('finds where most happens on a wide page', () => {
    const detail = detailOf(paint(240, 150, (x, y) => (x > 90 && x < 160 ? words(x, y) : WHITE)))
    expect(detail).toHaveLength(96)
    expect(detail).toMatch(/^\d+$/)
    // Columns 5 to 7 of 12 are full of words.
    for (let row = 0; row < 8; row++) expect(detail.slice(row * 12, row * 12 + 12)).toMatch(/^0{4}[0-9][5-9]{3}0{4}$/)
  })

  it('finds a row to go on from past a line of words', () => {
    const strip = paint(256, 40, (x, y) => (y < 12 ? words(x, y) : x < 60 ? [240, 240, 244] : WHITE))
    expect(calmRow(strip)).toBe(12)
    expect(calmRow(strip, true)).toBe(39)
    expect(calmRow(paint(256, 40, words))).toBe(-1)
    // A gap between two lines is no place to go on from.
    expect(calmRow(paint(256, 40, (x, y) => (y < 12 && y !== 5 ? words(x, y) : WHITE)))).toBe(12)
  })
})
