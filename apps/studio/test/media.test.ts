import 'fake-indexeddb/auto'
import type { Asset } from '@packshot/core'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { sniff } from '@/lib/media-type'
import { isMoving } from '@/lib/moving-picture'
import { svgSize, textureFit } from '@/lib/read-media'
import { isBundled } from '@/lib/sources'

const bytes = (...parts: (string | number[])[]) =>
  Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)))

describe('media types', () => {
  it.each([
    ['png', bytes([0x89], 'PNG\r\n')],
    ['jpg', bytes([0xff, 0xd8, 0xff, 0xe0])],
    ['gif', bytes('GIF89a')],
    ['webp', bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 ')],
    ['wav', bytes('RIFF', [0, 0, 0, 0], 'WAVEfmt ')],
    ['avif', bytes([0, 0, 0, 32], 'ftypavif')],
    ['heic', bytes([0, 0, 0, 32], 'ftypheic')],
    ['mp4', bytes([0, 0, 0, 32], 'ftypisom')],
    ['mov', bytes([0, 0, 0, 20], 'ftypqt  ')],
    ['m4a', bytes([0, 0, 0, 32], 'ftypM4A ')],
    ['webm', bytes([0x1a, 0x45, 0xdf, 0xa3])],
    ['mp3', bytes('ID3', [4, 0])],
    ['svg', bytes('<?xml version="1.0"?>\n<!-- made by hand -->\n<svg xmlns="http://www.w3.org/2000/svg">')],
  ])('recognises %s', (ext, data) => {
    expect(sniff(data)?.ext).toBe(ext)
  })

  it.each([
    ['html', bytes('<!doctype html><svg>')],
    ['pdf', bytes('%PDF-1.7')],
    ['nothing', bytes()],
  ])('refuses %s', (_, data) => {
    expect(sniff(data)).toBeNull()
  })
})

describe('texture size', () => {
  it('leaves images that fit alone', () => {
    expect(textureFit(2880, 1800, 8192)).toEqual({ scale: 1, rows: 1800 })
    expect(textureFit(8192, 8192, 8192)).toEqual({ scale: 1, rows: 8192 })
  })

  it('brings large ones within the limit', () => {
    const { scale, rows } = textureFit(9000, 6000, 8192)
    expect(9000 * scale).toBeCloseTo(8192)
    expect(rows).toBe(6000)
  })

  it('cuts the end off a long page, and never touches its columns', () => {
    expect(textureFit(1179, 20000, 16384)).toEqual({ scale: 1, rows: 16384 })
    expect(textureFit(2880, 30000, 8192)).toEqual({ scale: 1, rows: 8192 })
  })

  it('makes a page smaller first that is wider than any screen shows it', () => {
    // At 3145 columns all of it fits.
    expect(textureFit(5760, 30000, 16384).rows).toBe(30000)
    const { scale, rows } = textureFit(5760, 90000, 16384)
    expect(5760 * scale).toBe(2880)
    expect(rows * scale).toBe(16384)
  })
})

describe('the size of an SVG', () => {
  it.each([
    ['both sides', '300', '150px', 100, 100, 300, 150],
    ['only its box', null, null, 640, 480, 640, 480],
    ['only a height', null, '24', 400, 100, 96, 24],
    ['only a width', '200', null, 400, 100, 200, 50],
    ['a width of all there is', '100%', '50', 400, 100, 200, 50],
    ['sizes of letters', '1em', '1em', 24, 24, 24, 24],
    ['nothing', null, null, Number.NaN, Number.NaN, 1024, 1024],
  ])('is right with %s', (_, wide, high, across, down, width, height) => {
    expect(svgSize(wide, high, across, down)).toEqual({ width, height })
  })
})

describe('an animation', () => {
  /** A picture of one pixel: its place, colours of its own, and a block of data. */
  const frame = [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 0, 2, 2, 0x44, 1, 0]
  const gif = (...blocks: number[][]) => bytes('GIF89a', [1, 0, 1, 0, 0x80, 0, 0, 0, 0, 0, 0, 0, 0], ...blocks, [0x3b])
  const comment = [0x21, 0xfe, 2, 0x2c, 0x2c, 0]
  const webp = (flags: number) => bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8X', [10, 0, 0, 0, flags])

  it.each([
    ['a GIF of two pictures', gif(comment, frame, comment, frame), true],
    ['a GIF of one', gif(comment, frame), false],
    ['a GIF that ends in the middle', gif(frame).slice(0, 30), false],
    ['an animated WebP', webp(0x02), true],
    ['a WebP with transparency', webp(0x10), false],
    ['an animated PNG', bytes([0x89], 'PNG\r\n', [0x1a, 0x0a, 0, 0, 0, 8], 'acTL'), true],
    ['a JPEG', bytes([0xff, 0xd8, 0xff, 0xe0]), false],
  ])('is told from a still: %s', async (_, data, moves) => {
    expect(await isMoving(new Blob([data]), sniff(data)!)).toBe(moves)
  })
})

describe('asset addresses', () => {
  it.each(['samples/desk.png', '/samples/a/b_c-1.webm', 'textures/oak 2.jpg'])('follows %s', (src) => {
    expect(isBundled(src)).toBe(true)
  })

  it.each([
    'https://example.com/samples/a.png',
    '//example.com/samples/a.png',
    'samples//example.com/a.png',
    'samples/../../a.png',
    'samples/%2e%2e/a.png',
    'samples/a.png?x=1',
    '\\\\example.com\\samples\\a.png',
    'samples:a.png',
    'data:image/svg+xml,<svg/>',
    'blob:https://example.com/1',
    'javascript:alert(1)',
    'other/a.png',
    'samples',
  ])('refuses %s', (src) => {
    expect(isBundled(src)).toBe(false)
  })
})

describe('resolveAsset', () => {
  let media: typeof import('@/lib/media')
  beforeAll(async () => {
    vi.stubGlobal('location', { origin: 'http://localhost' })
    media = await import('@/lib/media')
  })

  const asset = (more: Partial<Asset>): Asset => ({
    id: 'a',
    kind: 'image',
    name: 'Picture',
    mime: '',
    width: 0,
    height: 0,
    duration: 0,
    bytes: 0,
    ...more,
  })

  it('serves bundled files from the app', async () => {
    expect(await media.resolveAsset(asset({ src: '/samples/desk.png' }))).toBe('http://localhost/samples/desk.png')
  })

  it('never follows an address from a project', async () => {
    await expect(media.resolveAsset(asset({ src: 'https://example.com/a.png' }))).rejects.toThrow('outside Packshot')
  })

  it('returns stored bytes by id', async () => {
    const id = await media.storeBlob(new Blob(['pixels'], { type: 'image/png' }))
    expect(await media.storeBlob(new Blob(['pixels'], { type: 'image/png' }))).toBe(id)
    const blob = (await media.resolveAsset(asset({ id }))) as Blob
    expect(await blob.text()).toBe('pixels')
  })

  it('says when media is missing', async () => {
    await expect(media.resolveAsset(asset({ id: 'gone' }))).rejects.toThrow('not stored')
  })
})
