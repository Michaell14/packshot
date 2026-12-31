import { type Asset, createProject } from '@packshot/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** What people are told and offered when a file has landed, and how files come out of the clipboard. */

vi.stubGlobal('location', { origin: 'http://localhost' })
vi.stubGlobal('matchMedia', () => ({ matches: false }))
vi.stubGlobal('navigator', { platform: '', vendor: 'Apple Computer, Inc.', clipboard: { read: vi.fn() } })
class Field {
  isContentEditable = false
  constructor(
    readonly tagName: string,
    readonly readOnly = false,
  ) {}
}
vi.stubGlobal('HTMLElement', Field)
const page = Object.assign(new EventTarget(), { document: { documentElement: new EventTarget() } })
vi.stubGlobal('window', globalThis)
vi.stubGlobal('document', page.document)
vi.stubGlobal('addEventListener', page.addEventListener.bind(page))
vi.stubGlobal('removeEventListener', page.removeEventListener.bind(page))

const incoming: { assets: Asset[]; after: Promise<unknown> } = { assets: [], after: Promise.resolve() }
vi.mock('@/lib/media', async (load) => ({
  ...(await load<object>()),
  importFiles: vi.fn(async () => (await incoming.after, incoming.assets)),
}))
vi.mock('@/editor/intake/inspect', () => ({ inspect: async () => undefined }))

const { useEditor } = await import('@/store/store')
const { useNotices } = await import('@/lib/notices')
const { importFiles } = await import('@/lib/media')
const { placeAssets, takeFiles } = await import('@/editor/intake/place')
const { packProject } = await import('@/lib/project-file')
const { paste } = await import('@/editor/intake/paste')

const asset = (id: string, width = 1206, height = 2622): Asset => ({
  id,
  kind: 'image',
  name: id,
  mime: 'image/png',
  width,
  height,
  duration: 0,
  bytes: 1,
})

const take = (...assets: Asset[]) => {
  Object.assign(incoming, { assets, after: Promise.resolve() })
  return takeFiles([new File(['x'], 'x.png')])
}
const editor = () => useEditor.getState()
const notice = () => useNotices.getState().notices.find((n) => n.id === 'placed')
const offers = () => notice()?.actions?.map((a) => a.label)
const press = (label: string) => notice()!.actions!.find((a) => a.label === label)!.onSelect()
const onScreen = () => editor().project.shots.flatMap((s) => s.devices.map((d) => d.screen.assetId))

beforeEach(() => {
  const screen = { assetId: 'old.png' }
  const project = createProject({
    assets: [asset('old.png')],
    shots: [{ devices: [{ id: 'd', model: 'iphone-17-pro', screen }] }],
  })
  editor().replace(project, { history: false })
  useNotices.setState({ notices: [] })
})

describe('a single picture', () => {
  it('says what it replaced, and takes it back', async () => {
    await take(asset('new.png'))
    expect(onScreen()).toEqual(['new.png'])
    expect(notice()?.text).toBe('Replaced old.png.')
    expect(offers()).toEqual(['Keep both', 'Undo'])
    press('Undo')
    expect(onScreen()).toEqual(['old.png'])
    expect(notice()).toBeUndefined()
  })

  it('offers undo only for as long as it takes back this and nothing else', async () => {
    await take(asset('new.png'))
    editor().commit((p) => void (p.name = 'Later'))
    expect(offers()).toEqual(['Keep both'])
  })

  it('says where it is when there was nothing before', async () => {
    editor().commit((p) => void (p.shots[0].devices[0].screen.assetId = null))
    await take(asset('new.png'))
    expect(notice()?.text).toBe('new.png is on an iPhone 17 Pro.')
    expect(offers()).toEqual(['Undo'])
    editor().commit((p) => void (p.name = 'Later'))
    expect(notice()).toBeUndefined()
  })
})

/** The first device of the first shot has a picture the person brought. */
const own = (id: string, width?: number, height?: number) => {
  editor().commit((p) => {
    p.assets = [asset(id, width, height)]
    p.shots[0].devices[0].screen.assetId = id
  })
}

describe('what is done after a picture has landed', () => {
  it('stays when both are kept', async () => {
    await take(asset('new.png'))
    editor().commit((p) => {
      p.name = 'Later'
      p.shots[0].background.color = '#123456'
      p.shots[0].devices[0].screen.brightness = 0.5
    })
    press('Keep both')
    await vi.waitFor(() => expect(onScreen()).toEqual(['old.png', 'new.png']))
    const { name, shots } = editor().project
    expect(name).toBe('Later')
    expect(shots[0].background.color).toBe('#123456')
  })

  it('stays when a website and an app are put in one picture', async () => {
    own('site.png', 2880, 1800)
    await take(asset('app.png'))
    expect(offers()).toEqual(['Put both in one picture', 'Make two shots'])
    editor().commit((p) => {
      p.name = 'Later'
      p.shots[0].background.color = '#123456'
      p.shots.push({ ...p.shots[0], id: 'mine', name: 'Mine' })
    })
    press('Put both in one picture')
    const { name, shots } = editor().project
    expect(name).toBe('Later')
    expect(shots.map((s) => s.id)).toContain('mine')
    expect(shots[0].background.color).toBe('#123456')
    expect(shots[0].devices.map((d) => d.screen.assetId)).toEqual(['site.png', 'app.png'])
  })
})

describe('several pictures on a device that shows one already', () => {
  it('leave a device of the new shot chosen', async () => {
    await take(asset('a.png'), asset('b.png'))
    const { project, shotId, selection } = editor()
    const shot = project.shots.find((s) => s.id === shotId)!
    expect(shot.devices[0].screen.assetId).toBe('a.png')
    expect(selection.deviceId).toBe(shot.devices[0].id)
  })
})

describe('files for something that is gone', () => {
  it('go to another screen when the device with the cover display was deleted', async () => {
    const { project, shotId } = editor()
    await placeAssets([asset('new.png')], { projectId: project.id, shotId, deviceId: 'gone', slot: 'screen2' })
    expect(onScreen()).toEqual(['new.png'])
  })

  it('that came with a project wait to be asked for', async () => {
    const other = await packProject(createProject({ name: 'Other' }), async () => null)
    const project = new File([other], 'other.packshot')
    await takeFiles([project, new File(['x'], 'x.png')])
    expect(editor().project.name).toBe('Other')
    const left = useNotices.getState().notices.find((n) => n.id === 'rest')
    expect(left?.text).toBe('x.png came with the project and was left out.')
    expect(left?.actions?.map((a) => a.label)).toEqual(['Add it'])
  })
})

it('has the browser ask before the page goes while a file is on its way', async () => {
  const stays = () => page.dispatchEvent(new Event('beforeunload', { cancelable: true }))
  let arrive = () => {}
  Object.assign(incoming, { assets: [asset('new.png')], after: new Promise<void>((ok) => (arrive = ok)) })
  const work = takeFiles([new File(['x'], 'x.png')])
  expect(stays()).toBe(false)
  arrive()
  await work
  expect(stays()).toBe(true)
})

describe('a picture on the clipboard of WebKitGTK', () => {
  const event = (types: string[], text = '') =>
    ({ target: null, preventDefault: vi.fn(), clipboardData: { files: [], types, getData: () => text } }) as unknown as ClipboardEvent
  const read = vi.mocked(navigator.clipboard.read)
  const item = { types: ['text/html', 'image/png'], getType: async (type: string) => new Blob(['pixels'], { type }) }
  beforeEach(() => {
    vi.mocked(importFiles).mockClear()
    read.mockReset().mockResolvedValue([item as unknown as ClipboardItem])
  })

  it.each([[[]], [['text/html']]])('is found although the event only tells of %j', async (types) => {
    paste(event(types))
    // Later than this the browser refuses.
    expect(read).toHaveBeenCalledOnce()
    await vi.waitFor(() => expect(importFiles).toHaveBeenCalledOnce())
    const [file] = vi.mocked(importFiles).mock.calls[0][0] as File[]
    expect(file).toMatchObject({ name: 'Pasted image.png', type: 'image/png', size: 6 })
  })

  it('is not looked for when there is text', () => {
    paste(event(['text/plain'], 'Some words'))
    expect(read).not.toHaveBeenCalled()
  })
})

describe('words that were copied with a picture of them', () => {
  const picture = new File(['pixels'], 'image.png', { type: 'image/png' })
  const into = (target: Field | null, text: string) => {
    const e = { target, preventDefault: vi.fn(), clipboardData: { files: [picture], types: ['Files'], getData: () => text } }
    paste(e as unknown as ClipboardEvent)
    return e.preventDefault.mock.calls.length ? 'picture' : 'words'
  }

  it('are words in a field, and a picture anywhere else', () => {
    expect(into(new Field('TEXTAREA'), 'Know the water')).toBe('words')
    expect(into(null, 'Know the water')).toBe('picture')
    expect(into(new Field('INPUT', true), 'Know the water')).toBe('picture')
  })

  it('are none when there is only a picture, or a file with its name', () => {
    expect(into(new Field('TEXTAREA'), '')).toBe('picture')
    expect(into(new Field('TEXTAREA'), 'image.png')).toBe('picture')
  })
})
