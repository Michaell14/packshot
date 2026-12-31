import 'fake-indexeddb/auto'
import { type Asset, createProject } from '@packshot/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ConflictError, type Database, fingerprint, openIndexedDb, openMemoryDb } from '@/lib/db'

const asset = (id: string, src?: string): Asset => ({
  id,
  src,
  kind: 'image',
  name: id,
  mime: 'image/png',
  width: 1,
  height: 1,
  duration: 0,
  bytes: 1,
})

const text = (value: string) => new Blob([value], { type: 'image/png' })

let run = 0

describe.each([
  ['IndexedDB', () => openIndexedDb(`test-${run++}`)],
  ['memory', async () => openMemoryDb()],
])('%s', (_, open) => {
  let db: Database
  beforeEach(async () => {
    db = await open()
  })

  it('stores, lists and removes projects', async () => {
    const a = createProject({ name: 'A' })
    const b = createProject({ name: 'B' })
    await db.save(a, 0)
    await new Promise((ok) => setTimeout(ok, 5))
    await db.save(b, 0)
    expect((await db.list()).map((p) => p.name)).toEqual(['B', 'A'])
    expect((await db.load(a.id))?.project).toEqual(a)
    await db.remove(a.id)
    expect(await db.load(a.id)).toBeUndefined()
  })

  it('keeps the picture of a project while it is saved again', async () => {
    const a = createProject({ name: 'A' })
    const pictureOf = async () => (await db.load(a.id))?.picture
    expect(await db.picture(a.id, text('nobody stored this project yet'))).toBe(false)
    const seen = await db.save(a, 0)
    expect(await pictureOf()).toBeUndefined()
    expect(await db.picture(a.id, text('1'), true)).toBe(true)
    expect(await pictureOf()).toHaveProperty('size', 1)
    await db.picture(a.id, text('22'))
    await db.save({ ...a, name: 'B' }, seen)
    // A stand-in only fills a gap.
    await db.picture(a.id, text('333'), true)
    expect(await pictureOf()).toHaveProperty('size', 2)
  })

  it('keeps media until the last project that uses it is gone', async () => {
    const a = createProject({ assets: [asset('shared'), asset('only-a')] })
    const b = createProject({ assets: [asset('shared')] })
    for (const id of ['shared', 'only-a']) await db.putMedia(id, text(id))
    await db.save(a, 0)
    await db.save(b, 0)
    await db.remove(a.id)
    // Media added by the same tab is protected in IndexedDB, so look at it as the next visit would.
    const later = db.durable ? await openIndexedDb(`test-${run - 1}`) : db
    await later.sweep(new Set())
    expect(await later.hasMedia('shared')).toBe(true)
    expect(await later.hasMedia('only-a')).toBe(false)
    await later.sweep(new Set())
    expect(await later.hasMedia('shared')).toBe(true)
  })

  it('never sweeps media that is still reachable from the open project', async () => {
    await db.putMedia('undoable', text('x'))
    const later = db.durable ? await openIndexedDb(`test-${run - 1}`) : db
    await later.sweep(new Set(['undoable']))
    expect(await later.hasMedia('undoable')).toBe(true)
  })
})

describe('IndexedDB', () => {
  it('refuses to overwrite what another tab saved', async () => {
    const name = `test-${run++}`
    const first = await openIndexedDb(name)
    const second = await openIndexedDb(name)
    const project = createProject()
    const seen = await first.save(project, 0)
    await second.save({ ...project, name: 'Second' }, seen)
    await expect(first.save({ ...project, name: 'First' }, seen)).rejects.toBeInstanceOf(ConflictError)
    expect((await first.load(project.id))?.name).toBe('Second')
  })

  it('does not sweep media this tab added but has not saved yet', async () => {
    const db = await openIndexedDb(`test-${run++}`)
    await db.putMedia('fresh', text('x'))
    await db.sweep(new Set())
    expect(await db.hasMedia('fresh')).toBe(true)
  })

  it('does not count bundled samples as stored media', async () => {
    const db = await openIndexedDb(`test-${run++}`)
    const project = createProject({ assets: [asset('sample', 'samples/a.png'), asset('own')] })
    await db.save(project, 0)
    expect((await db.load(project.id))?.media).toEqual(['own'])
  })
})

describe('fingerprint', () => {
  it('depends on content only', async () => {
    const a = await fingerprint(new Blob(['same'], { type: 'image/png' }))
    const b = await fingerprint(new Blob(['same'], { type: 'image/jpeg' }))
    expect(a).toBe(b)
    expect(a).toMatch(/^[0-9a-f]{32}$/)
    expect(await fingerprint(new Blob(['other']))).not.toBe(a)
  })

  it('covers every chunk of a large file', async () => {
    const bytes = new Uint8Array(17 * 1024 * 1024)
    const before = await fingerprint(new Blob([bytes]))
    bytes[bytes.length - 1] = 1
    expect(await fingerprint(new Blob([bytes]))).not.toBe(before)
  })
})

it('keeps the bytes of a file where the browser refuses blobs', async () => {
  const { put } = IDBObjectStore.prototype
  const refuse = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
    // The way private windows of Safari do it.
    if (value instanceof Blob) throw new DOMException('Error preparing Blob/File data to be stored in object store', 'UnknownError')
    return put.call(this, value, key)
  })
  const db = await openIndexedDb('private')
  await db.putMedia('a', text('abc'))
  refuse.mockRestore()
  const file = await db.getMedia('a')
  expect(file).toBeInstanceOf(Blob)
  expect(file?.type).toBe('image/png')
  expect(await file?.text()).toBe('abc')
})
