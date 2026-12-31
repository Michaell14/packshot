import 'fake-indexeddb/auto'
import { createProject } from '@packshot/core'
import { forceCloseDatabase } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** A page with its own copy of every module, sharing storage with the ones before it. */
class Page extends EventTarget {
  document = Object.assign(new EventTarget(), {
    visibilityState: 'visible',
    documentElement: new EventTarget(),
  })

  async open(options: { saveFile?: () => void; drawn?: () => Promise<unknown> } = {}) {
    vi.resetModules()
    vi.stubGlobal('document', this.document)
    vi.stubGlobal('addEventListener', this.addEventListener.bind(this))
    vi.stubGlobal('sessionStorage', memory())
    vi.stubGlobal('window', globalThis)
    const { useEditor } = await import('@/store/store')
    const autosave = await import('@/lib/autosave')
    const { QuotaError, database } = await import('@/lib/db')
    const { storeBlob } = await import('@/lib/media')
    const { useNotices } = await import('@/lib/notices')
    await autosave.start(options)
    const notice = (id: string) => useNotices.getState().notices.find((n) => n.id === id)
    const editor = () => useEditor.getState()
    const full = () => Promise.reject(new QuotaError())
    return { ...autosave, editor, db: await database(), storeBlob, notice, full }
  }

  /** The page goes away in the same breath, so nothing asynchronous finishes. */
  close() {
    vi.useFakeTimers()
    const event = new Event('beforeunload', { cancelable: true })
    this.dispatchEvent(event)
    this.dispatchEvent(new Event('pagehide'))
    vi.useRealTimers()
    return !event.defaultPrevented
  }
}

/** Stands in for local storage, which lists its entries as own properties. */
function memory(full = false): Storage {
  const items: Record<string, string> = {}
  const methods = {
    getItem: (key: string) => items[key] ?? null,
    setItem(key: string, value: string) {
      if (full) throw new DOMException('Full', 'QuotaExceededError')
      items[key] = value
    },
    removeItem(key: string) {
      delete items[key]
    },
  }
  for (const [name, value] of Object.entries(methods)) Object.defineProperty(items, name, { value })
  return items as unknown as Storage
}

const rename = (name: string) => (p: { name: string }) => {
  p.name = name
}

const unsaved = () => Object.keys(localStorage).filter((k) => k.includes('unsaved'))
const never = () => new Promise<never>(() => {})
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms))

/** A project with a picture on its device. */
const showing = (id: string, more: object = {}) =>
  createProject({
    assets: [{ id, kind: 'image', name: id }],
    shots: [{ devices: [{ screen: { assetId: id } }] }],
    ...more,
  })

beforeEach(() => {
  vi.stubGlobal('localStorage', memory())
  vi.stubGlobal('location', { origin: 'http://localhost' })
})
afterEach(() => vi.restoreAllMocks())

describe('closing the page', () => {
  it('keeps a change made just before', async () => {
    const page = new Page()
    const { editor, startWith } = await page.open()
    await startWith(createProject({ name: 'First' }))
    const { id } = editor().project
    editor().commit(rename('Last words'))
    expect(page.close()).toBe(true)

    const next = await new Page().open()
    expect(next.editor().project).toMatchObject({ id, name: 'Last words' })
    expect(unsaved()).toEqual([])
  })

  it('keeps a project that was never saved', async () => {
    const page = new Page()
    const { editor } = await page.open()
    editor().commit(rename('Brand new'))
    page.close()
    expect((await new Page().open()).editor().project.name).toBe('Brand new')
  })

  it('keeps a project whose only change was taken back at once', async () => {
    const page = new Page()
    const { editor, startFresh } = await page.open()
    await startFresh(createProject({ name: 'From a link' }))
    const { id } = editor().project
    editor().commit(rename('Something else'))
    editor().undo()
    expect(page.close()).toBe(true)
    expect((await new Page().open()).editor().project).toMatchObject({ id, name: 'From a link' })
  })

  it('leaves an untouched project out of storage', async () => {
    const page = new Page()
    const { editor } = await page.open()
    const { id } = editor().project
    expect(page.close()).toBe(true)
    expect((await new Page().open()).editor().project.id).not.toBe(id)
  })

  it('files the picture that was taken before the first change', async () => {
    const { editor, db, flush, keepPicture } = await new Page().open()
    const { id } = editor().project
    const sizeOf = async () => (await db.load(id))?.picture?.size
    await keepPicture(id, new Blob(['1']), true)
    await keepPicture(id, new Blob(['22']))
    await keepPicture(id, new Blob(['333']), true)
    expect(await sizeOf()).toBeUndefined()
    // A new name leaves the picture as it is, so there will be no other one.
    editor().commit(rename('Launch'))
    await flush()
    expect(await sizeOf()).toBe(2)
    await keepPicture(id, new Blob(['4444']))
    editor().commit(rename('Launch day'))
    await flush()
    expect(await sizeOf()).toBe(4)
  })

  it('never puts an older state over a newer one', async () => {
    const page = new Page()
    const { editor, flush } = await page.open()
    editor().commit(rename('Newer'))
    await flush()
    const key = `packshot:unsaved:${editor().project.id}`
    localStorage.setItem(key, JSON.stringify({ project: { ...editor().project, name: 'Older' }, revision: 0 }))
    expect((await new Page().open()).editor().project.name).toBe('Newer')
    expect(localStorage.getItem(key)).toBeNull()
  })

  it('asks people to stay when the last change cannot be kept', async () => {
    const page = new Page()
    const { editor } = await page.open()
    vi.stubGlobal('localStorage', memory(true))
    editor().commit(rename('Too much'))
    expect(page.close()).toBe(false)
  })

  it('keeps a change made while another one was being saved', async () => {
    const page = new Page()
    const { editor, startWith, flush, db } = await page.open()
    await startWith(createProject({ name: 'First' }))
    const { save } = db
    // The save reaches the disk, but the page is gone before it hears of it.
    db.save = (...given) => save(...given).then(never)
    editor().commit(rename('Being saved'))
    flush()
    await wait(20)
    editor().commit(rename('Typed meanwhile'))
    expect(page.close()).toBe(true)

    expect((await new Page().open()).editor().project.name).toBe('Typed meanwhile')
    expect(unsaved()).toEqual([])
  })

  it('keeps that change when only the first save still finishes', async () => {
    const page = new Page()
    const { editor, startWith, flush, db } = await page.open()
    await startWith(createProject({ name: 'First' }))
    const { save } = db
    db.save = (...given) => {
      db.save = never
      const done = save(...given)
      editor().commit(rename('Typed meanwhile'))
      page.close()
      return done
    }
    editor().commit(rename('Being saved'))
    flush()
    await wait(20)
    expect((await new Page().open()).editor().project.name).toBe('Typed meanwhile')
  })

  it('leaves work it cannot read for a later version', async () => {
    const project = { ...createProject(), version: 99 }
    localStorage.setItem(`packshot:unsaved:${project.id}`, JSON.stringify({ project, revision: 0, time: Date.now() }))
    await new Page().open()
    expect(unsaved()).toHaveLength(1)
  })
})

describe('a visit without storage', () => {
  const blocked = async (page: Page) => {
    const open = vi.spyOn(IDBFactory.prototype, 'open').mockImplementation(() => {
      throw new Error('Internal error')
    })
    const visit = await page.open()
    open.mockRestore()
    return visit
  }

  it('shows unsaved work, says what is wrong and leaves the work for the next visit', async () => {
    const page = new Page()
    const { editor, startWith, db } = await page.open()
    await startWith(createProject({ name: 'Old' }))
    db.save = never
    editor().commit(rename('Last words'))
    page.close()

    const second = new Page()
    const bad = await blocked(second)
    expect(bad.editor().project.name).toBe('Last words')
    expect(bad.notice('save')?.text).toContain('blocking storage')
    expect(second.close()).toBe(true)
    const third = await new Page().open()
    expect(third.editor().project.name).toBe('Last words')
    expect(third.notice('lost')).toBeUndefined()
  })

  it('hands changes over to the next one', async () => {
    const page = new Page()
    const { editor, flush } = await blocked(page)
    editor().commit(rename('Made in memory'))
    await flush()
    expect(editor().saved).toBe('unsaved')
    expect(page.close()).toBe(false)
    expect((await new Page().open()).editor().project.name).toBe('Made in memory')
    expect(unsaved()).toEqual([])
  })
})

describe('storage the browser clears', () => {
  const forget = () =>
    new Promise((ok, fail) => Object.assign(indexedDB.deleteDatabase('packshot'), { onsuccess: ok, onerror: fail }))

  it('says so to the next visit, unless there was nothing or it is all still there', async () => {
    await forget()
    const { startWith, notice } = await new Page().open()
    expect(notice('lost')).toBeUndefined()
    await startWith(createProject({ name: 'Work' }))
    expect((await new Page().open()).notice('lost')).toBeUndefined()
    await forget()
    const next = await new Page().open()
    expect(next.notice('lost')?.text).toContain('cleared the projects you had here')
    expect(next.editor().project.name).not.toBe('Work')
  })

  it('gets the open project back at once, and hears which files are gone', async () => {
    const opened = vi.spyOn(IDBFactory.prototype, 'open')
    const { editor, startWith, storeBlob, notice, db } = await new Page().open()
    const [{ value: request }] = opened.mock.results
    const id = await storeBlob(new Blob(['picture']))
    await startWith(showing(id, { name: 'Work' }))
    forceCloseDatabase((request as IDBOpenDBRequest).result as never)
    await forget()
    await vi.waitFor(() => expect(notice('lost')?.text).toContain('missing from "Work"'), 3000)
    expect((await db.load(editor().project.id))?.name).toBe('Work')
    expect(editor().saved).toBe('saved')
  })
})

describe('full storage', () => {
  it('asks before unsaved work makes room for another project', async () => {
    const saveFile = vi.fn()
    const page = new Page()
    const { editor, startWith, startFresh, openStored, notice, db, full } = await page.open({ saveFile })
    await startWith(createProject({ name: 'Other' }))
    const other = editor().project.id
    await startWith(createProject({ name: 'Work' }))
    const { save } = db
    db.save = full
    editor().commit(rename('An hour of work'))

    for (const go of [() => startFresh(createProject()), () => startWith(createProject()), () => openStored(other)]) {
      await go()
      expect(editor()).toMatchObject({ project: { name: 'An hour of work' }, past: [{}] })
    }
    const [file, discard] = notice('save')!.actions!
    file.onSelect()
    expect(saveFile).toHaveBeenCalledOnce()
    expect(page.close()).toBe(false)
    discard.onSelect()
    await vi.waitFor(() => expect(editor().project.name).toBe('Other'))
    expect(page.close()).toBe(true)
    expect(unsaved()).toEqual([])

    db.save = save
    editor().commit(rename('Room again'))
    await startFresh(createProject())
    expect((await db.load(other))?.name).toBe('Room again')
    expect(notice('save')).toBeUndefined()
  })

  it('stores media once there is room, and is not saved before that', async () => {
    const page = new Page()
    const { editor, startWith, flush, cleanUp, storeBlob, notice, db, full } = await page.open()
    const { putMedia } = db
    db.putMedia = full
    const id = await storeBlob(new Blob(['recording'], { type: 'video/mp4' }))
    await startWith(showing(id))
    expect(editor().saved).toBe('unsaved')
    expect(notice('save')).toBeDefined()
    expect(page.close()).toBe(false)

    db.putMedia = putMedia
    await cleanUp()
    expect(editor().saved).toBe('saved')
    expect(await db.hasMedia(id)).toBe(true)
    expect(notice('save')).toBeUndefined()
    await flush()
    expect(page.close()).toBe(true)
  })

  it('does not wait for media that was replaced', async () => {
    const { editor, startWith, storeBlob, db, full } = await new Page().open()
    db.putMedia = full
    const id = await storeBlob(new Blob(['too long']))
    await startWith(createProject({ assets: [{ id, kind: 'video' }] }))
    expect(editor().saved).toBe('saved')
  })
})

describe('several tabs', () => {
  /** Web Locks as the tabs of one browser share them. */
  const held = new Set<{ name: string; mode?: string }>()
  beforeEach(() => {
    held.clear()
    const request = async (name: string, { mode }: LockOptions, callback: (lock: object | null) => unknown) => {
      if ([...held].some((l) => l.name === name && mode !== 'shared')) return callback(null)
      const lock = { name, mode }
      held.add(lock)
      await callback(lock)
      held.delete(lock)
    }
    vi.stubGlobal('navigator', { locks: { request, query: async () => ({ held: [...held] }) } })
  })
  afterEach(() => vi.stubGlobal('navigator', {}))

  it('never free media another tab has just added', async () => {
    const one = await new Page().open()
    const id = await one.storeBlob(new Blob(['first tab']))
    const two = await new Page().open()
    await two.cleanUp()
    expect(await one.db.hasMedia(id)).toBe(true)
  })

  it('free media once there is only one, except what unsaved work needs', async () => {
    const { storeBlob } = await new Page().open()
    const [loose, needed] = [await storeBlob(new Blob(['loose'])), await storeBlob(new Blob(['needed']))]
    const project = { ...showing(needed), version: 99 }
    localStorage.setItem(`packshot:unsaved:${project.id}`, JSON.stringify({ project, revision: 0, time: 0 }))
    held.clear()
    const { cleanUp, db } = await new Page().open()
    await cleanUp()
    expect(await db.hasMedia(loose)).toBe(false)
    expect(await db.hasMedia(needed)).toBe(true)
  })

  it('keeps the media of a deleted project for as long as it can come back', async () => {
    const { editor, startWith, storeBlob } = await new Page().open()
    const [a, b] = [await storeBlob(new Blob(['a'])), await storeBlob(new Blob(['b']))]
    await startWith({ ...showing(a), name: 'A' })
    const first = editor().project.id
    await startWith({ ...showing(b), name: 'B' })
    const second = editor().project.id
    await startWith(createProject())
    // What was added since the page opened is never freed, so this takes another visit.
    held.clear()
    const { removeStored, cleanUp, db } = await new Page().open()
    const [one, two] = [await removeStored(first, createProject), await removeStored(second, createProject)]
    expect([one!.name, two!.name]).toEqual(['A', 'B'])
    // The offer for A lapses while the one for B is still on screen.
    one!.release()
    await cleanUp()
    expect([await db.hasMedia(a), await db.hasMedia(b)]).toEqual([false, true])
    await two!.restore()
    await cleanUp()
    expect((await db.load(second))?.name).toBe('B')
    expect(await db.hasMedia(b)).toBe(true)
  })

  it('leave a project to others once they show another one', async () => {
    const one = await new Page().open()
    await one.startWith(createProject({ name: 'Shared' }))
    const { id } = one.editor().project
    const two = await new Page().open()
    expect(two.editor().project).toMatchObject({ name: 'Shared copy' })

    await one.startFresh(createProject())
    await two.openStored(id)
    expect(two.editor().project).toMatchObject({ id, name: 'Shared' })
  })

  it('do not take a project that another tab is still opening for one that never opened', async () => {
    const { editor, startWith } = await new Page().open()
    await startWith(createProject({ name: 'Large' }))
    const { id } = editor().project
    held.clear()
    // Nothing is drawn in the first one, as in a tab that nobody has looked at yet.
    const one = await new Page().open({ drawn: never })
    const two = await new Page().open({ drawn: never })
    expect(one.editor().project.id).toBe(id)
    expect(two.editor().project).toMatchObject({ name: 'Large copy' })
    expect(two.notice('stuck')).toBeUndefined()
    // The first one goes down after all.
    held.clear()
    expect((await new Page().open({ drawn: never })).notice('stuck')).toBeDefined()
  })
})

it('keeps two tabs apart where there are no locks', async () => {
  const one = await new Page().open()
  await one.startWith(createProject({ name: 'Shared' }))
  const { id } = one.editor().project
  const page = new Page()
  const two = await page.open()
  one.editor().commit(rename('From one'))
  await one.flush()
  two.editor().commit(rename('From two'))
  page.close()
  await two.flush()
  expect(two.editor().project.name).toBe('From two copy')
  const { db } = await new Page().open()
  expect((await db.load(id))?.name).toBe('From one')
})

describe('opening a project', () => {
  it('keeps what was changed while the last one was loading', async () => {
    const { editor, startWith } = await new Page().open()
    await startWith(createProject({ name: 'Last' }))
    const last = editor().project.id
    const opening = new Page().open()
    const { useEditor } = await import('@/store/store')
    const { get } = IDBObjectStore.prototype
    vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementationOnce(function (this: IDBObjectStore, id) {
      useEditor.getState().commit(rename('Quicker'))
      return get.call(this, id)
    })
    const { project, past } = (await opening).editor()
    expect(project.name).toBe('Quicker')
    expect(project.id).not.toBe(last)
    expect(past).toHaveLength(1)
  })

  it('saves what was changed while it was loading', async () => {
    const { editor, startWith, openStored, db } = await new Page().open()
    await startWith(createProject({ name: 'Target' }))
    const target = editor().project.id
    await startWith(createProject({ name: 'Work' }))
    const work = editor().project.id
    const { save } = db
    db.save = (...given) => {
      db.save = save
      editor().commit(rename('Even more'))
      return save(...given)
    }
    const opening = openStored(target)
    editor().commit(rename('More work'))
    await opening
    expect(editor().project.id).toBe(target)
    expect((await db.load(work))?.name).toBe('Even more')
  })

  it('forgets media that was replaced', async () => {
    const page = new Page()
    const { editor, startWith } = await page.open()
    const assets = ['with-names', 'clean'].map((id) => ({ id, kind: 'image', name: id }))
    await startWith(showing('clean', { assets }))
    expect(editor().project.assets).toHaveLength(2)
    expect((await new Page().open()).editor().project.assets.map((a) => a.name)).toEqual(['clean'])
  })
})

describe('a last project that takes the page down', () => {
  const stored = async () => {
    const page = await new Page().open()
    await page.startWith(createProject({ name: 'Too much' }))
    return page.editor().project.id
  }

  it('is left alone on the next visit, and opens when somebody asks for it', async () => {
    const id = await stored()
    // Nothing is ever drawn, and the page goes away without a word.
    expect((await new Page().open({ drawn: never })).editor().project.id).toBe(id)
    const { editor, notice, db } = await new Page().open({ drawn: never })
    expect(editor().project.id).not.toBe(id)
    expect((await db.list()).map((p) => p.id)).toContain(id)
    const { text, actions } = notice('stuck')!
    expect(text).toContain('list of recent projects')
    await actions![0].onSelect()
    expect(editor().project.id).toBe(id)
  })

  it('comes back when there was a picture of it, or when somebody left before that', async () => {
    const id = await stored()
    await new Page().open({ drawn: async () => {} })
    const hasty = new Page()
    expect((await hasty.open({ drawn: never })).editor().project.id).toBe(id)
    hasty.close()
    expect((await new Page().open({ drawn: never })).editor().project.id).toBe(id)
  })

  it('is not the one before it', async () => {
    await stored()
    const { startWith, editor } = await new Page().open({ drawn: never })
    await startWith(createProject({ name: 'Another' }))
    const { id } = editor().project
    expect((await new Page().open({ drawn: never })).editor().project.id).toBe(id)
  })
})

it('reopens an animated project in video mode', async () => {
  const page = new Page()
  const { startWith } = await page.open()
  await startWith(createProject({ shots: [{ tracks: { 'camera.yaw': [{ t: 0, v: 0 }] } }] }))
  expect((await new Page().open()).editor().mode).toBe('video')
})
