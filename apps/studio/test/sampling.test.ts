import { describe, expect, it } from 'vitest'
import { aperturePoint, lensGap, lensShrink, subSample } from '@/engine/pipeline/sampling'

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length

describe('aperture', () => {
  it.each([4, 16, 32, 64, 256])('visits every one of %i points once', (total) => {
    const seen = new Set(Array.from({ length: total }, (_, i) => aperturePoint(i, total, 0).map((v) => v.toFixed(5)).join()))
    expect(seen.size).toBe(total)
  })

  it('stays centred from the first few samples on', () => {
    for (const n of [8, 16, 32, 64]) {
      const points = Array.from({ length: n }, (_, i) => aperturePoint(i, 64, 0))
      expect(Math.hypot(mean(points.map((p) => p[0])), mean(points.map((p) => p[1])))).toBeLessThan(0.12)
    }
  })

  it('fills a polygon evenly and never leaves it', () => {
    const points = Array.from({ length: 2000 }, (_, i) => aperturePoint(i, 2000, 6))
    const inner = Math.cos(Math.PI / 6)
    for (const [x, y] of points)
      for (let side = 0; side < 6; side++) {
        const a = Math.PI / 2 + ((side + 0.5) * Math.PI) / 3
        expect(x * Math.cos(a) + y * Math.sin(a)).toBeLessThanOrEqual(inner + 1e-9)
      }
    const half = points.filter(([x, y]) => Math.hypot(x, y) < inner * Math.SQRT1_2).length
    expect(half / points.length).toBeCloseTo((Math.PI * inner * inner * 0.5) / (3 * Math.sqrt(3) * 0.5), 1)
  })
})

describe('sub-samples', () => {
  it('blur as wide as the whole lens, however many there are', () => {
    // Variance of the points plus that of the soft kernel each of them carries.
    const width = (total: number) => {
      const points = Array.from({ length: total }, (_, i) => subSample(i, total).lens)
      return mean(points.map(([x, y]) => x * x + y * y)) + lensGap(total) ** 2 / 3
    }
    for (const total of [8, 16, 64, 256]) expect(width(total)).toBeCloseTo(0.5, 2)
    expect(lensShrink(0)).toBe(1)
  })

  it('cover a pixel as evenly as multisampling when they do without it', () => {
    const samples = Array.from({ length: 64 }, (_, i) => subSample(i, 64, 0, true))
    for (const axis of [0, 1]) {
      // What a tent around each of the four points adds up to.
      expect(mean(samples.map(({ aa }) => aa[axis]))).toBeCloseTo(0, 1)
      expect(mean(samples.map(({ aa }) => aa[axis] ** 2))).toBeCloseTo(0.8 ** 2 / 6 + (0.125 ** 2 + 0.375 ** 2) / 2, 1)
      expect(mean(samples.map(({ point }) => point[axis]))).toBeCloseTo(0, 1)
      for (const { aa, point } of samples) expect(Math.abs(aa[axis] - point[axis])).toBeLessThanOrEqual(0.8)
    }
  })
})
