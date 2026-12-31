import 'fake-indexeddb/auto'
import { applyTemplate, createProject } from '@packshot/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanUp } from '@/lib/autosave'
import { database } from '@/lib/db'
import { categoryOf, loadOwnTemplates, removeOwnTemplate, saveOwnTemplate, useOwnTemplates } from '@/lib/own-templates'

vi.hoisted(() => Object.assign(globalThis, { location: { origin: 'http://localhost' }, window: globalThis }))

const picture = (id: string) => ({ id, kind: 'image' as const, name: id, width: 1206, height: 2622 })

const project = () =>
  createProject({
    name: 'Client look',
    assets: [picture('screen'), picture('replaced'), { id: 'song', kind: 'audio', name: 'song', duration: 20 }],
    shots: [{ devices: [{ model: 'iphone-17-pro', screen: { assetId: 'screen' } }] }],
    soundtrack: { assetId: 'song' },
  })

beforeEach(async () => {
  const db = await database()
  for (const { id } of [...(await db.list()), ...(await db.templates())]) await db.remove(id)
  useOwnTemplates.setState({ templates: null })
  vi.stubGlobal('localStorage', {})
})

describe('templates of your own', () => {
  it('come back as they were saved, newest first, and are no projects', async () => {
    await saveOwnTemplate('First', project(), { poster: 0 })
    await new Promise((ok) => setTimeout(ok, 5))
    await saveOwnTemplate('Second', project(), { poster: 1.5, picture: new Blob(['x']) })
    const own = await loadOwnTemplates()
    // With music in it, a project opens as a film.
    expect(own.map((t) => [t.name, t.poster, t.category, t.kind])).toEqual([
      ['Second', 1.5, 'phone', 'video'],
      ['First', 0, 'phone', 'video'],
    ])
    expect(await (await database()).list()).toEqual([])
  })

  it('protect the media they use, and only that', async () => {
    const db = await database()
    for (const id of ['screen', 'replaced', 'song']) await db.putMedia(id, new Blob([id]))
    await saveOwnTemplate('Kept', project(), { poster: 0 })
    const [record] = await db.templates()
    expect(record.media.toSorted()).toEqual(['screen', 'song'])
    await cleanUp()
    expect(await db.hasMedia('song')).toBe(true)
  })

  it('take in the pictures of another project like any template', async () => {
    await saveOwnTemplate('Kept', project(), { poster: 0 })
    const [template] = await loadOwnTemplates()
    const other = createProject({
      name: 'Other client',
      assets: [picture('other')],
      shots: [{ devices: [{ model: 'iphone-17-pro', screen: { assetId: 'other' } }] }],
    })
    const next = applyTemplate(template, other)
    expect(next.id).toBe(other.id)
    expect(next.name).toBe('Other client')
    expect(next.shots[0].devices[0].screen.assetId).toBe('other')
    expect(next.assets.map((a) => a.id).toSorted()).toEqual(['other', 'song'])
  })

  it('can be brought back after they were deleted', async () => {
    await saveOwnTemplate('Kept', project(), { poster: 0 })
    const [{ id }] = await loadOwnTemplates()
    const removed = await removeOwnTemplate(id)
    expect(removed?.name).toBe('Kept')
    expect(useOwnTemplates.getState().templates).toEqual([])
    await removed!.restore()
    expect(useOwnTemplates.getState().templates?.map((t) => t.id)).toEqual([id])
  })
})

it('files a template under what is in it', () => {
  const of = (...models: string[]) => categoryOf(createProject({ shots: [{ devices: models.map((model) => ({ model })) }] }))
  expect(of('iphone-17-pro')).toBe('phone')
  expect(of('iphone-duo')).toBe('phone')
  expect(of('macbook-pro-14')).toBe('laptop')
  expect(of('iphone-17-pro', 'apple-watch-ultra-3')).toBe('multi')
  expect(of()).toBe('flat')
})
