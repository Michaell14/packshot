import { createProject } from '@packshot/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const kept = new Map<string, string>()
  const localStorage = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  }
  Object.assign(globalThis, { location: { origin: 'http://localhost' }, localStorage })
})

const { MOST_COLOURS, toggleColour, useSavedColours } = await import('@/lib/brand')
const { projectColours, telling } = await import('@/editor/studio/palette')
const { copyName } = await import('@/editor/names')

const KEY = 'packshot:colours'

describe('saved colours', () => {
  beforeEach(() => localStorage.setItem(KEY, '[]'))

  it('are kept in order, and a second time takes one away', () => {
    for (const c of ['#ff0000', '#00ff00', '#0000ff', '#00ff00']) toggleColour(c)
    expect(useSavedColours.getState().colours).toEqual(['#ff0000', '#0000ff'])
    expect(localStorage.getItem(KEY)).toBe('["#ff0000","#0000ff"]')
  })

  it('takes over what another tab saved, and nothing that is no colour', () => {
    localStorage.setItem(KEY, JSON.stringify(['#111111', 'url(x)', 7, '#111111']))
    toggleColour('#222222')
    expect(useSavedColours.getState().colours).toEqual(['#111111', '#222222'])
    expect(MOST_COLOURS).toBeGreaterThan(2)
  })
})

describe('colours of a project', () => {
  it('are the ones that show, those of the open shot first', () => {
    const project = createProject({
      shots: [
        { id: 'one', background: { type: 'color', color: '#AA0000' } },
        {
          id: 'two',
          background: { type: 'gradient', color: '#bbbbbb', gradient: { stops: [{ color: '#0000aa', pos: 0 }, { color: '#aa0000', pos: 1 }] } },
          layers: [{ id: 't', type: 'text', color: '#00aa00' }],
        },
      ],
    })
    expect(projectColours(project, 'two')).toEqual(['#0000aa', '#aa0000', '#00aa00'])
    expect(projectColours(project, 'one')[0]).toBe('#aa0000')
  })
})

describe('colours of a screenshot', () => {
  it('are exact, and a small accent counts more than another grey', () => {
    const pixel = (r: number, g: number, b: number, n: number) => Array.from({ length: n }, () => [r, g, b, 255]).flat()
    const screen = [...pixel(250, 250, 250, 700), ...pixel(248, 249, 251, 80), ...pixel(94, 106, 210, 60), ...pixel(120, 120, 120, 90)]
    const [first, second] = telling(screen, 6)
    expect([first, second].toSorted()).toEqual(['#5e6ad2', '#fafafa'])
  })
})

describe('the name of a copy', () => {
  it('is new, and copies of copies do not pile up', () => {
    expect(copyName('Launch', new Set(['Launch']))).toBe('Launch copy')
    expect(copyName('Launch copy', new Set(['Launch', 'Launch copy']))).toBe('Launch copy 2')
    expect(copyName('Launch copy 2', new Set(['Launch copy', 'Launch copy 2']))).toBe('Launch copy 3')
    expect(copyName('', new Set())).toBe('Untitled copy')
  })
})
