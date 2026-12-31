import { type TextLayer, Layer } from '@packshot/core'
import { describe, expect, it } from 'vitest'
import { inField, inText, placeAt, typed, wrapped } from '@/editor/viewport/wrapped'

/** Every letter is half an em wide. */
const measure = (text: string) => [...text].length * 50
const text = (words: string, width = 0) =>
  Layer.parse({ id: 'w', type: 'text', text: words, size: 0.1, width, tracking: 0, leading: 1, align: 'left' }) as TextLayer
/** Lines of ten letters in a square frame. */
const TEN = 0.5

describe('text in a field on the picture', () => {
  it('breaks where the picture does', () => {
    expect(wrapped(text('night shifts, sorted'), 1, measure).shown).toBe('night shifts, sorted')
    expect(wrapped(text('night shifts, sorted', TEN), 1, measure).shown).toBe('night\nshifts,\nsorted')
    expect(wrapped(text('one\n\ntwo', TEN), 1, measure)).toEqual({ shown: 'one\n\ntwo', breaks: [] })
    const chinese = wrapped(text('夜班排班整理好了再来一次看看吧', TEN), 1, (t) => [...t].length * 100)
    expect(chinese.shown.replaceAll('\n', '')).toBe('夜班排班整理好了再来一次看看吧')
    expect(chinese.breaks.every((b) => b.stands === '')).toBe(true)
  })

  it('gives back what was typed, without the breaks of the picture', () => {
    const before = wrapped(text('night shifts, sorted', TEN), 1, measure)
    const type = (shown: string, caret: number) => typed(before, shown, caret).text
    expect(type('nights\nshifts,\nsorted', 6)).toBe('nights shifts, sorted')
    expect(type('night\nshifts,\nsorted now', 24)).toBe('night shifts, sorted now')
    // Return in the middle of a word, and beside a break that is only shown.
    expect(type('night\nshi\nfts,\nsorted', 10)).toBe('night shi\nfts, sorted')
    expect(type('night\n\nshifts,\nsorted', 6)).toBe('night\n shifts, sorted')
    // Taking a break away joins the words.
    expect(type('nightshifts,\nsorted', 5)).toBe('nightshifts, sorted')
    expect(type('x', 1)).toBe('x')
    expect(type('', 0)).toBe('')
  })

  it('keeps the caret where it was between two characters', () => {
    const layer = text('夜班排班整理好了', TEN)
    const lines = wrapped(layer, 1, () => 200)
    expect(lines.breaks.length).toBeGreaterThan(0)
    for (let i = 0; i <= layer.text.length; i++) expect(inText(lines, inField(lines, i))).toBe(i)
  })

  it('finds the letter under the pointer', () => {
    const layer = text('night shifts, sorted', TEN)
    expect(placeAt(layer, 1, measure, 0, 0.5)).toBe(0)
    expect(placeAt(layer, 1, measure, 1.1, 1.5)).toBe('night\nsh'.length)
    expect(placeAt(layer, 1, measure, 99, 99)).toBe('night\nshifts,\nsorted'.length)
  })
})
