import { describe, expect, it } from 'vitest'
import { hang, NARROWEST } from '@/editor/export/sheet'
import { KIT } from '@/editor/export/plan'

const ratios = KIT.map((k) => k.width / k.height)

describe('hanging the pictures of an export', () => {
  it.each([
    [466, 420],
    [466, 220],
    [340, 260],
  ])('keeps all of them, in their order, in a room of %i by %i', (width, height) => {
    const { rows, heights } = hang(ratios, { width, height }, 14, 38)
    expect(rows.flat()).toEqual(ratios.map((_, i) => i))
    const total = heights.reduce((a, b) => a + b, 0) + rows.length * 38 + (rows.length - 1) * 14
    expect(total).toBeLessThanOrEqual(height + 1e-6)
    rows.forEach((row, n) => {
      const wide = row.reduce((sum, i) => sum + heights[n] * Math.max(ratios[i], NARROWEST), 0) + (row.length - 1) * 14
      expect(wide).toBeLessThanOrEqual(width + 1e-6)
    })
  })

  it('does not make one of them tiny for the sake of the others', () => {
    const { rows, heights } = hang(ratios, { width: 466, height: 420 }, 14, 38)
    const areas = rows.flatMap((row, n) => row.map((i) => ratios[i] * heights[n] ** 2))
    expect(Math.max(...areas) / Math.min(...areas)).toBeLessThan(8)
  })

  it('copes with a hundred pictures and with no room at all', () => {
    expect(hang(Array(100).fill(1.6), { width: 466, height: 420 }, 14, 0).rows.flat()).toHaveLength(100)
    expect(hang(ratios, { width: 0, height: 0 }, 14, 38).heights).toEqual([0])
  })
})
