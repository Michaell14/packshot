import { TEMPLATES } from '@packshot/core'
import { describe, expect, it } from 'vitest'
import { matches } from '@/editor/templates/find'
import { hang } from '@/editor/templates/wall'
import { KINDS } from '@/lib/kinds'

describe('hanging prints', () => {
  const widthOf = (ratios: number[], row: { from: number; to: number; height: number }, gap: number) =>
    ratios.slice(row.from, row.to).reduce((sum, r) => sum + r * row.height, 0) + gap * (row.to - row.from - 1)

  it('fills every row and keeps the order', () => {
    const ratios = [1, 1.6, 0.8, 1.5, 1.5, 1.33, 0.56, 1.78, 1, 0.8]
    const rows = hang(ratios, 1050, 230, 14)
    expect(rows[0].from).toBe(0)
    expect(rows.at(-1)!.to).toBe(ratios.length)
    rows.slice(1).forEach((row, i) => expect(row.from).toBe(rows[i].to))
    for (const row of rows) {
      expect(widthOf(ratios, row, 14)).toBeLessThanOrEqual(1050.01)
      expect(row.height).toBeGreaterThan(170)
      expect(row.height).toBeLessThan(320)
    }
  })

  it('does not blow up a print that hangs alone', () => {
    expect(hang([0.56], 1050, 230, 14)).toEqual([{ from: 0, to: 1, height: 230 * 1.5 }])
    expect(hang([], 1050, 230, 14)).toEqual([])
  })

  it('never makes a print wider than a phone', () => {
    for (const row of hang([2.05, 1.9, 1.78], 358, 168, 14)) expect(row.to - row.from).toBe(1)
    for (const row of hang([2.05, 1.9], 358, 168, 14)) expect(row.height * 1.9).toBeLessThanOrEqual(358.01)
  })
})

describe('finding a template', () => {
  const found = (query: string, device?: Parameters<typeof matches>[2]) =>
    TEMPLATES.filter((t) => matches(t, query, device)).map((t) => t.id)

  it('shows everything until something is asked for', () => {
    expect(found('  ')).toHaveLength(TEMPLATES.length)
  })

  it('knows names, moods, devices, shapes and collections', () => {
    expect(found('yellow')).toContain('yellow-sheet')
    expect(found('YELLOW she')).toEqual(['yellow-sheet'])
    expect(found('macbook').length).toBeGreaterThan(3)
    expect(found('story').length).toBeGreaterThan(2)
    expect(found('film phone').every((id) => TEMPLATES.find((t) => t.id === id)!.kind === 'video')).toBe(true)
    expect(found('after dark')).toEqual(expect.arrayContaining(['neon-canal']))
    expect(found('zebra crossing')).toEqual([])
  })

  it('keeps to one kind of device', () => {
    const watches = found('', 'watch')
    expect(watches.length).toBeGreaterThan(1)
    expect(watches.every((id) => TEMPLATES.find((t) => t.id === id)!.category === 'watch')).toBe(true)
  })

  it('finds every kind by the name that the website and the editor give it', () => {
    for (const { id, name } of KINDS.slice(1)) expect(found(name), name).toEqual(expect.arrayContaining(found('', id)))
    expect(TEMPLATES.every((t) => KINDS.some((k) => k.id === t.category))).toBe(true)
  })
})
