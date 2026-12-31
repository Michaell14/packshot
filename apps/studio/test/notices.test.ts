import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PlainError, reportFiles, useNotices } from '@/lib/notices'
import { warnUnsaved, allKept, setSaveFile } from '@/lib/unsaved'

const texts = () => useNotices.getState().notices.map((n) => n.text)
beforeEach(() => {
  useNotices.setState({ notices: [] })
  allKept()
})

describe('files that cannot be read', () => {
  const heic = (name: string) => ({
    name,
    error: new PlainError(`No HEIC: ${name}`, { reason: 'heic', text: (count, names) => `No HEIC for these ${count}: ${names}.` }),
  })

  it('are told in one line for each reason', () => {
    reportFiles([...['a', 'b', 'c', 'd', 'e'].map(heic), { name: 'x', error: new PlainError('x is damaged.') }])
    expect(texts()).toEqual(['No HEIC for these 5: a, b and 3 more.', 'x is damaged.'])
  })

  it('keep their own words when there is one of them', () => {
    reportFiles([heic('a')])
    expect(texts()).toEqual(['No HEIC: a'])
  })

  it('are listed when nobody expected them to fail', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    reportFiles(['a', 'b'].map((name) => ({ name, error: new Error('?') })))
    expect(texts()).toEqual(['2 files could not be added: a and b.'])
    expect(log).toHaveBeenCalledOnce()
    log.mockRestore()
  })
})

describe('full storage', () => {
  it('has a way to save right on the warning, which stays closed for a while', () => {
    const save = vi.fn()
    setSaveFile(save)
    warnUnsaved('Full')
    useNotices.getState().notices[0].actions![0].onSelect()
    expect(save).toHaveBeenCalled()
    useNotices.setState({ notices: [] })
    warnUnsaved('Full')
    expect(texts()).toEqual([])
    allKept()
    warnUnsaved('Full')
    expect(texts()).toEqual(['Full'])
  })
})
