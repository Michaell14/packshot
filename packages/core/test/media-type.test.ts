import { describe, expect, it } from 'vitest'
import { sniff } from '../src'

const bytes = (...parts: (string | number[])[]) =>
  Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)))

const LICENCE = `<!--${' A long licence text.'.repeat(150)} -->`

describe('sniff', () => {
  it.each([
    ['a comment and a doctype', '<?xml version="1.0"?>\n<!-- made by hand -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN">\n<svg>'],
    ['a long licence', `${LICENCE}\n<svg width="10">`],
    ['a byte order mark', '\xef\xbb\xbf\n<svg\nwidth="10">'],
  ])('recognises an SVG after %s', (_, text) => {
    expect(sniff(bytes(text))?.mime).toBe('image/svg+xml')
  })

  it('answers at once when comments lead nowhere', () => {
    const start = performance.now()
    expect(sniff(bytes('<!---->'.repeat(140), 'nothing'))).toBeNull()
    expect(performance.now() - start).toBeLessThan(100)
  })

  it('tells AVIF from HEIC when the main brand is shared', () => {
    expect(sniff(bytes([0, 0, 0, 32], 'ftypmif1', [0, 0, 0, 0], 'mif1avifmiaf'))?.ext).toBe('avif')
    expect(sniff(bytes([0, 0, 0, 32], 'ftypmif1', [0, 0, 0, 0], 'mif1heic'))?.ext).toBe('heic')
  })

  it('tells fonts from films that begin with the same length', () => {
    expect(sniff(bytes([0, 1, 0, 0, 0, 12]))).toMatchObject({ kind: 'font', mime: 'font/ttf' })
    expect(sniff(bytes('OTTO', [0, 12]))?.mime).toBe('font/otf')
    expect(sniff(bytes('wOF2', [0, 1, 0, 0]))?.mime).toBe('font/woff2')
    expect(sniff(bytes([0, 1, 0, 0], 'moov'))?.mime).toBe('video/quicktime')
  })

  it('tells sound from text in UTF-16', () => {
    expect(sniff(bytes([0xff, 0xfb, 0x90, 0x64]))?.mime).toBe('audio/mpeg')
    expect(sniff(bytes([0xff, 0xf1, 0x50, 0x80]))?.mime).toBe('audio/aac')
    expect(sniff(bytes([0xff, 0xfe], 't\0o\0k\0e\0n\0'))).toBeNull()
  })
})
