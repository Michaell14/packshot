import { type TextLayer, TextLayer as Schema } from '@packshot/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** Fonts of a page whose connection fails for as long as `broken`. */
const page = vi.hoisted(() => {
  const page = { broken: true, asked: 0, faces: [{ family: '"Fraunces Variable"' }] }
  const fonts = {
    [Symbol.iterator]: () => page.faces[Symbol.iterator](),
    load: async () => {
      page.asked++
      if (page.broken) throw new DOMException('A network error occurred.', 'NetworkError')
      return page.faces
    },
    check: () => !page.broken,
  }
  Object.assign(globalThis, { document: { fonts, styleSheets: [], querySelectorAll: () => [] } })
  return page
})

type Fonts = typeof import('@/engine/layers/fonts')
let fonts: Fonts
const text = (words = 'Hello', font = 'Fraunces'): TextLayer => Schema.parse({ id: 'a', type: 'text', text: words, font })

beforeEach(async () => {
  vi.useFakeTimers()
  vi.resetModules()
  Object.assign(page, { broken: true, asked: 0 })
  fonts = await import('@/engine/layers/fonts')
})
afterEach(() => vi.useRealTimers())

describe('a font that does not download', () => {
  it('is asked for more than once, and an export waits for that', async () => {
    const waiting = fonts.loadLayerFont(text())
    await vi.dynamicImportSettled()
    expect(page.asked).toBe(1)
    page.broken = false
    await vi.advanceTimersByTimeAsync(1000)
    await waiting
    expect(page.asked).toBe(2)
    expect(fonts.failedFonts([text()])).toEqual([])
  })

  it('leaves its words on stage in another font meanwhile, and says so in the end', async () => {
    const redraw = vi.fn()
    expect(fonts.fontReady(text(), redraw)).toBe(false)
    await vi.dynamicImportSettled()
    await vi.advanceTimersByTimeAsync(100)
    expect(redraw).toHaveBeenCalled()
    expect(fonts.fontReady(text(), redraw)).toBe(true)
    expect(fonts.failedFonts([text()])).toEqual([])
    await vi.advanceTimersByTimeAsync(5000)
    expect(page.asked).toBe(3)
    expect(fonts.failedFonts([text(), text('Other')])).toEqual(['Fraunces'])
  })

  it('is not asked for with every frame, but again with the next export', async () => {
    fonts.fontReady(text(), () => {})
    await vi.dynamicImportSettled()
    await vi.advanceTimersByTimeAsync(5000)
    for (let i = 0; i < 5; i++) fonts.fontReady(text(), () => {})
    await vi.advanceTimersByTimeAsync(1000)
    expect(page.asked).toBe(3)
    page.broken = false
    const before = fonts.fontEpoch()
    await fonts.loadLayerFont(text())
    expect(fonts.fontEpoch()).toBeGreaterThan(before)
    expect(fonts.failedFonts([text()])).toEqual([])
  })

  it('comes back when somebody asks for it', async () => {
    void fonts.loadLayerFont(text())
    await vi.dynamicImportSettled()
    await vi.advanceTimersByTimeAsync(5000)
    page.broken = false
    await fonts.retryFonts()
    expect(fonts.failedFonts([text()])).toEqual([])
  })

  it('is told apart from one that is only a name', () => {
    expect(fonts.bringsFont('Fraunces')).toBe(true)
    expect(fonts.bringsFont('Acme Grotesk')).toBe(false)
    expect(fonts.fontReady(text('Hello', 'Acme Grotesk'), () => {})).toBe(true)
  })
})
