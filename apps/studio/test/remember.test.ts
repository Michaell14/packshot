import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearOld, keepOwn, keptOwn, ownKind } from '../src/site/remember'

describe('the screenshot a tab keeps', () => {
  const files = new Map<string, Blob>()
  /** Lets the file arrive that is being written, once there is one. */
  let write: (() => void) | null

  beforeEach(() => {
    files.clear()
    write = null
    const notes = new Map<string, string>()
    vi.stubGlobal('sessionStorage', {
      getItem: (name: string) => notes.get(name) ?? null,
      setItem: (name: string, value: string) => notes.set(name, value),
      removeItem: (name: string) => notes.delete(name),
    })
    const cache = {
      keys: async () => [...files.keys()].map((url) => ({ url })),
      match: async (url: string) => files.has(url) && new Response(files.get(url)),
      delete: async (url: string) => files.delete(url),
      put: async (url: string, response: Response) => {
        const file = await response.blob()
        await new Promise<void>((resolve) => (write = resolve))
        files.set(url, file)
      },
    }
    vi.stubGlobal('caches', { open: async () => cache, has: async () => true })
  })
  afterEach(() => vi.unstubAllGlobals())

  const writing = () => vi.waitFor(() => expect(write).not.toBeNull())
  const own = { file: new File(['mine'], 'mine.png'), kind: 'phone' as const }

  it('is there again after a reload', async () => {
    const kept = keepOwn(own)
    await writing()
    write!()
    await kept
    expect(ownKind()).toBe('phone')
    const file = (await keptOwn())!
    expect([file.name, await file.text()]).toEqual(['mine.png', 'mine'])
  })

  it('stays away when it is removed before it has been written', async () => {
    const kept = keepOwn(own)
    await writing()
    await keepOwn(null)
    write!()
    await kept
    expect(ownKind()).toBeNull()
    expect(files.size).toBe(0)
  })

  it('is cleared away by the first visit after a day, but never the one of this tab', async () => {
    const day = 86_400_000
    const now = vi.spyOn(Date, 'now')
    now.mockReturnValue(10 * day)
    const kept = keepOwn(own)
    await writing()
    write!()
    await kept
    now.mockReturnValue(11.5 * day)
    files.set(`/own-screenshot/${10 * day + 1}`, new Blob(['of a tab that is gone']))
    files.set(`/own-screenshot/${11 * day}`, new Blob(['of another tab']))
    await clearOld()
    now.mockRestore()
    expect([...files.keys()]).toEqual([`/own-screenshot/${10 * day}`, `/own-screenshot/${11 * day}`])
  })
})
