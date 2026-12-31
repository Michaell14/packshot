import { describe, expect, it } from 'vitest'
import type { ExportResult } from '@/engine/export'
import type { Done } from '@/editor/export/useJob'
import { ended, milestones, started } from '@/editor/export/words'

const file = (name: string): ExportResult => ({ name, mime: 'video/mp4', width: 1920, height: 1080, bytes: 12e6 })
const done = (rest: Partial<Done> = {}): Done => ({ at: 'done', files: [file('Launch.mp4')], ...rest })

describe('what an export says', () => {
  it('begins with how long it will take, in words', () => {
    expect(started(121, true)).toBe(
      'Export started. It takes about 2 minutes. You can switch to another tab. Keep this one open.',
    )
    expect(started(1, false)).toBe('Export started. It takes about 1 second.')
    expect(started(4800, false)).toBe('Export started. It takes about 1 hour 20 minutes.')
    expect(started(0, false)).toBe('Export started.')
  })

  /** Everything said about an export of so many seconds that advances evenly. */
  const said = (seconds: number) => {
    const news = milestones(1000)
    return Array.from({ length: seconds + 1 }, (_, t) =>
      news({ done: t / seconds, remaining: t ? seconds - t : null }, 1000 + t * 1000),
    ).filter(Boolean)
  }

  it('reports every quarter of a long one', () => {
    expect(said(480)).toEqual([
      'A quarter done, about 6 minutes left',
      'Half done, about 4 minutes left',
      'Three quarters done, about 2 minutes left',
    ])
  })

  it('does not report twice within a minute', () => {
    expect(said(50)).toEqual([])
    expect(said(80)).toEqual(['Three quarters done, about 20 seconds left'])
    expect(said(160)).toEqual(['Half done, about 1 minute left'])
  })

  it('leaves out what is not known yet', () => {
    expect(milestones(0)({ done: 0.3, remaining: null }, 90_000)).toBe('A quarter done')
  })

  it('ends with what was exported and where it is', () => {
    expect(ended(done())).toBe('Exported Launch.mp4, 1920 × 1080, 12 MB. It is in the downloads of this browser.')
    expect(ended(done({ chosen: true }))).toBe('Exported Launch.mp4, 1920 × 1080, 12 MB. Saved where you chose.')
    expect(ended(done({ files: [file('a'), file('b')], folder: 'Films' }))).toBe('Exported 2 files in Films.')
    expect(ended(done({ copied: true }))).toBe('Copied, 1920 × 1080, 12 MB.')
  })

  it('puts what went wrong first, and does not call exported what nobody has', () => {
    const note = 'Export stopped. What was finished before that is kept.'
    expect(ended(done({ early: true, note }))).toBe(`${note} ${ended(done())}`)
    expect(ended(done({ unsaved: true, note: 'Press Copy again.' }))).toBe('Press Copy again.')
  })
})
