import { type TextLayer, TextLayer as Schema } from '@packshot/core'
import { describe, expect, it } from 'vitest'
import { fitText } from '@/engine/layers/fit'
import { layoutText } from '@/engine/layers/layout'

/** Every letter is half as wide as the text is high, at the 100 pixels texts are measured at. */
const measure = (text: string, font: string) => ([...text].length * Number(/(\d+)px/.exec(font)![1])) / 2
/** A text that was designed to say `fit`, and what it is drawn like when it says something else. */
const set = (text: string, fields: Partial<TextLayer>) => {
  const layer = Schema.parse({ id: 'a', type: 'text', leading: 1, tracking: 0, size: 0.1, ...fields, text })
  const drawn = { ...layer, ...fitText(layer, 1, measure) }
  const { words, height } = layoutText(drawn, 1, measure)
  return { ...drawn, words, lines: Math.round(height / layer.leading), height: height * drawn.size }
}

describe('words of your own in a designed text', () => {
  it('break in the width it has, and get smaller before they get much higher', () => {
    const start = { fit: 'Your money,\nin plain words', width: 0.8 }
    expect(set('Veg sold here', start)).toMatchObject({ size: 0.1, width: 0.8 })
    const long = set('Vegetables sold before anybody picked them this morning', start)
    expect(long.size).toBeLessThan(0.1)
    expect(long.size).toBeGreaterThanOrEqual(0.06)
    expect(long.height).toBeLessThanOrEqual(0.25 + 1e-6)
  })

  it('are no longer than lines that filled the width they had', () => {
    const words = 'The fastest way to plan'
    expect(set(words, { fit: 'Now in your\npocket too', width: 0.58 }).width).toBeCloseTo(0.55)
    expect(set(words, { fit: 'Now in your\npocket too', width: 0.8 }).width).toBe(0.8)
  })

  it('get the column of the line breaks they replace when nobody set a width', () => {
    const start = { fit: 'Your money,\nin plain words' }
    expect(set('Veg sold before it is picked', start).width).toBeCloseTo(0.14 * 5 * 1.05)
    expect(set('Veg sold', start).width).toBe(0)
  })

  it('stay inside the frame when they had a single line', () => {
    const next = set('Sale until Sunday evening', { fit: 'Sale', x: 0.2, align: 'left' })
    expect(next.width).toBeCloseTo(0.76)
    expect(next.lines).toBe(2)
    expect(next.size).toBeCloseTo(0.08, 2)
  })

  it('never cut a long word, down to the smallest size', () => {
    const next = set('Rindfleischetik', { fit: 'Tax', width: 0.5 })
    expect(next.words[0].width).toBeLessThanOrEqual(0.5 / next.size + 1e-6)
    expect(set('Rindfleischetikettierung', { fit: 'Tax', width: 0.5 }).size).toBeCloseTo(0.06)
  })

  it('turn a word as large as a poster into a headline', () => {
    const next = set('The fastest way to plan your week', { fit: 'PAID', size: 0.31, width: 0.94, y: 0.18 })
    expect(next.lines).toBeLessThanOrEqual(3)
    expect(next.size).toBeGreaterThan(0.09)
    // It hung in the picture and still does.
    expect(next.y - next.height / 2).toBeGreaterThanOrEqual(0)
  })

  it('stay clear of a device in front of them, in two lines at the side it leaves free', () => {
    const design = { fit: 'PAID', size: 0.31, width: 0.94, depth: 'behind' as const }
    const words = 'The fastest way to plan your week'
    for (const [y, side] of [[0.18, -1], [0.82, 1]]) {
      const next = set(words, { ...design, y })
      expect(next.lines).toBe(2)
      expect(next.size).toBeGreaterThanOrEqual(0.08)
      expect(next.y + (side * next.height) / 2).toBeCloseTo(y + (side * 0.31) / 2)
    }
    expect(set(words, { ...design, y: 0.5 }).y).toBe(0.5)
    expect(set(words, { ...design, y: 0.18, depth: 'front' }).y).toBe(0.18)
  })

  it('take two lines at most where nothing was designed', () => {
    expect(set('Know the water', { fit: '', width: 0.8 }).size).toBe(0.1)
    const long = set('Know the water before you go out with the little boat of your uncle', { fit: '', width: 0.8 })
    expect(long.lines).toBeGreaterThan(2)
    expect(long.height).toBeLessThanOrEqual(0.2 + 1e-6)
  })

  it('leave the design alone, and any size that is not to change', () => {
    const wide = { size: 0.4, width: 0.3 }
    expect(set('Overwhelming', { ...wide, fit: 'Overwhelming' })).toMatchObject(wide)
    expect(set('Overwhelming', { ...wide, fit: null })).toMatchObject(wide)
    expect(set('', { ...wide, fit: 'Sale' })).toMatchObject(wide)
  })
})
