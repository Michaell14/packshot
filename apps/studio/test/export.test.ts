import { playedTime, sourceTime } from '@packshot/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { canEncodeAvif } from '@/engine/export/avif'
import { GifWriter } from '@/engine/export/gif'
import { Eta } from '@/engine/export/pacing'
import { encodePng } from '@/engine/export/png'
import { fileName } from '@/engine/export/session'
import { videoBitrate } from '@/engine/export/codecs'
import { PlayClock } from '@/engine/media/timing'
import { planTiles } from '@/engine/pipeline/tiles'
import { formatBytes, formatWait } from '@/editor/export/settings'

describe('planTiles', () => {
  it('keeps a frame that fits in one piece', () => {
    expect(planTiles(1920, 1080, 40, 9e6, 8192)).toHaveLength(1)
  })
  it.each([
    [9000, 5000, 60],
    [16384, 9216, 130],
    [3001, 2003, 33],
    [16384, 400, 200],
  ])('covers %i x %i exactly once, with margins', (w, h, reach) => {
    const tiles = planTiles(w, h, reach, 2e6, 4096)
    expect(tiles.reduce((n, { inner }) => n + inner.w * inner.h, 0)).toBe(w * h)
    for (const { region: r, inner: i } of tiles) {
      expect(r.w).toBeLessThanOrEqual(4096)
      expect(r.h).toBeLessThanOrEqual(4096)
      expect(r.x + r.w).toBeLessThanOrEqual(w)
      expect(r.y + r.h).toBeLessThanOrEqual(h)
      // A margin on every side that is not the edge of the picture.
      if (i.x > 0) expect(i.x - r.x).toBeGreaterThanOrEqual(reach)
      if (i.y > 0) expect(i.y - r.y).toBeGreaterThanOrEqual(reach)
      if (i.x + i.w < w) expect(r.x + r.w - i.x - i.w).toBeGreaterThanOrEqual(reach)
      if (i.y + i.h < h) expect(r.y + r.h - i.y - i.h).toBeGreaterThanOrEqual(reach)
    }
    for (const a of tiles) {
      for (const b of tiles) {
        if (a === b) continue
        const apart =
          a.inner.x + a.inner.w <= b.inner.x || b.inner.x + b.inner.w <= a.inner.x ||
          a.inner.y + a.inner.h <= b.inner.y || b.inner.y + b.inner.h <= a.inner.y
        expect(apart).toBe(true)
      }
    }
  })
})

describe('video time', () => {
  const at = (played: number, loop = true, start = 1) => sourceTime({ start, loop, speed: 1, played }, 3)
  it('starts where asked and loops back to the start', () => {
    expect(at(0)).toBeCloseTo(1, 2)
    expect(at(1.5)).toBeCloseTo(2.5, 2)
    expect(at(2.5)).toBeCloseTo(1.5, 2)
  })
  it('holds the last frame without looping', () => {
    expect(at(10, false)).toBeLessThanOrEqual(3)
    expect(at(10, false)).toBeGreaterThan(2.9)
  })
  it('adds up an animated speed', () => {
    const keys = [{ t: 0, v: 1, ease: 'linear' as const }, { t: 2, v: 3, ease: 'linear' as const }]
    expect(playedTime(keys, 1, 2)).toBeCloseTo(4, 2)
  })
  it('tells playing from scrubbing', () => {
    const clock = new PlayClock()
    for (let i = 0; i < 6; i++) clock.observe(i * 0.016, i * 16)
    expect(clock.playing).toBe(true)
    clock.observe(3, 112)
    expect(clock.playing).toBe(false)
  })
})

describe('files', () => {
  it('writes a valid PNG', async () => {
    const data = new Uint8ClampedArray(40 * 50 * 4).map((_, i) => (i * 31) % 256)
    const bytes = new Uint8Array(await (await encodePng({ width: 40, height: 50, data, opaque: false })).arrayBuffer())
    expect([...bytes.slice(1, 4)]).toEqual([80, 78, 71])
    expect(new DataView(bytes.buffer).getUint32(16)).toBe(40)
  })
  it('keeps GIF time in step', () => {
    const gif = new GifWriter(4, 4, 30, false)
    let total = 0
    for (let n = 0; n < 30; n++) {
      const b = gif.add(new Uint8ClampedArray(64).fill(n * 8))
      const at = b.findIndex((v, i) => v === 0x21 && b[i + 1] === 0xf9)
      total += b[at + 4] | (b[at + 5] << 8)
    }
    expect(total).toBe(100)
  })
  it('makes safe names', () => {
    expect(fileName('a/b: "c"  ')).toBe('a b c')
    expect(fileName('...')).toBe('Packshot')
  })
})

describe('AVIF', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('is not asked for where the question alone would end the tab', async () => {
    const isConfigSupported = vi.fn(async () => ({ supported: false }))
    vi.stubGlobal('VideoEncoder', { isConfigSupported })
    expect(await canEncodeAvif(14000, 14000)).toBe(false)
    expect(isConfigSupported).not.toHaveBeenCalled()
    await canEncodeAvif(16384, 9216)
    expect(isConfigSupported).toHaveBeenCalled()
  })
})

describe('numbers', () => {
  it('scales bitrate sensibly', () => {
    expect(videoBitrate('avc', 'high', 1920, 1080, 30)).toBe(10e6)
    expect(videoBitrate('avc', 'high', 3840, 2160, 60)).toBeLessThan(60e6)
    expect(videoBitrate('av1', 'compact', 1280, 720, 30)).toBeGreaterThan(0.8e6)
  })
  it('estimates the time left', () => {
    const eta = new Eta()
    let left: number | null = null
    for (let i = 1; i <= 50; i++) left = eta.update(i / 100, i * 100)
    expect(left).toBeCloseTo(5, 1)
  })
  it('speaks plainly', () => {
    expect([formatBytes(950), formatBytes(6_940_000), formatBytes(123e6)]).toEqual(['950 B', '6.9 MB', '123 MB'])
    expect([0.3, 7.6, 43, 100, 3600, 7100].map(formatWait)).toEqual(['1 s', '8 s', '45 s', '2 min', '1 h', '2 h'])
  })
})
