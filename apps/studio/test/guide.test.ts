import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.stubGlobal('location', { origin: 'http://localhost' })
vi.stubGlobal('matchMedia', () => ({ matches: false }))
const listens = { addEventListener: () => {} }
vi.stubGlobal('document', { ...listens, documentElement: listens })
vi.stubGlobal('window', listens)
vi.stubGlobal('navigator', { platform: 'Win32' })

const { AREA_KEYS, GESTURES, NUMBERS, SHORTCUTS, TIMELINE_GESTURES, TIMELINE_KEYS, printKeys } = await import('@/editor/shortcuts')

const guide = readFileSync(resolve(import.meta.dirname, '../../../docs/GUIDE.md'), 'utf8')

/** The rows under a title, without the marks of the page they stand on. */
function table(title: string): string[][] {
  const [, rows = ''] = guide.split(`| ${title} | |\n| --- | --- |\n`)
  const plain = (cell: string) => cell.replaceAll('</kbd> or <kbd>', ' ').replace(/<\/?kbd>|`/g, '').trim()
  return rows
    .split('\n\n')[0]
    .trim()
    .split('\n')
    .map((row) => row.slice(1, -1).split(/(?<!\\)\|/).map(plain))
}

const printed = (keys: string[]) => keys.map(printKeys).join(' ').replace(/Arrows/g, 'Arrow keys')
const listed = (items: { keys: string[]; label: string }[]) => items.map(({ keys, label }) => [printed(keys), label])

/** The guide has the list the editor shows with `?`. Whoever changes one of them changes both. */
describe('the shortcuts in the guide', () => {
  it.each(['Project', 'Tools', 'Picture', 'Selection', 'Timeline'] as const)('has the keys of "%s"', (group) => {
    expect(table(group)).toEqual(listed(SHORTCUTS.filter((x) => x.group === group)))
  })

  it('has the keys of the timeline and of focus areas', () => {
    expect(table('In the timeline')).toEqual(listed(TIMELINE_KEYS))
    expect(table('On a focus area')).toEqual(listed(AREA_KEYS))
  })

  it('has what a pointer does', () => {
    expect(table('On the picture')).toEqual(GESTURES)
    expect(table('With the pointer in the timeline')).toEqual(TIMELINE_GESTURES)
    expect(table('In a number')).toEqual(NUMBERS)
  })
})
