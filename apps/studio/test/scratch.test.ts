import { beforeEach, describe, expect, it, vi } from 'vitest'

/** A disk with room for `room` bytes. */
class Folder {
  entries = new Map<string, Folder | Blob>()
  constructor(readonly disk: { room: number }) {}
  async getDirectoryHandle(name: string) {
    if (!this.entries.has(name)) this.entries.set(name, new Folder(this.disk))
    return this.entries.get(name) as Folder
  }
  async getFileHandle(name: string) {
    this.entries.set(name, new Blob())
    return {
      getFile: async () => this.entries.get(name),
      createWritable: async () => {
        let written: Blob
        return {
          write: async (data: Blob) => {
            if (data.size > this.disk.room) throw new DOMException('', 'QuotaExceededError')
            this.disk.room -= data.size
            written = data
          },
          close: async () => void this.entries.set(name, written),
          abort: async () => {},
        }
      },
    }
  }
  async removeEntry(name: string) {
    this.entries.delete(name)
  }
  async *keys() {
    yield* [...this.entries.keys()]
  }
}

const chunk = (letter: string) => new Blob([letter.repeat(10)])
let disk: { room: number }
let root: Folder
let scratch: typeof import('@/lib/scratch')

beforeEach(async () => {
  disk = { room: 1000 }
  root = new Folder(disk)
  vi.stubGlobal('navigator', { storage: { getDirectory: async () => root } })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.resetModules()
  scratch = await import('@/lib/scratch')
})

const kept = async () => {
  const all = (await root.getDirectoryHandle('packshot-scratch')).entries
  return [...all].map(([, visit]) => (visit as Folder).entries.size)
}

describe('a long recording', () => {
  it('goes to disk in pieces and comes back in one', async () => {
    const spool = scratch.spool(20)
    for (const letter of 'abcde') spool.add(chunk(letter))
    const all = await spool.end('video/mp4')
    expect(all.type).toBe('video/mp4')
    expect(await all.text()).toBe('abcde'.replace(/./g, (c) => c.repeat(10)))
    expect(await kept()).toEqual([2])
    scratch.discard(all)
    await vi.waitFor(async () => expect(await kept()).toEqual([0]))
  })

  it('loses nothing when the disk is full, or when there is none', async () => {
    disk.room = 25
    const full = scratch.spool(20)
    for (const letter of 'abcd') full.add(chunk(letter))
    expect((await full.end('')).size).toBe(40)
    vi.stubGlobal('navigator', {})
    vi.resetModules()
    const none = (await import('@/lib/scratch')).spool(20)
    for (const letter of 'abc') none.add(chunk(letter))
    expect((await none.end('')).size).toBe(30)
  })

  it('leaves nothing behind for the visit after a crash', async () => {
    const spool = scratch.spool(10)
    spool.add(chunk('a'))
    await spool.end('')
    vi.resetModules()
    const next = await import('@/lib/scratch')
    const mine = next.spool(10)
    mine.add(chunk('b'))
    await mine.end('')
    expect(await kept()).toEqual([1, 1])
    await next.clearLeftovers()
    expect(await kept()).toEqual([1])
  })
})
