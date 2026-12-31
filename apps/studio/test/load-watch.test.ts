import { type Asset, createProject } from '@packshot/core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { watchMedia } from '@/editor/intake/load-watch'
import { emitFrame } from '@/editor/viewport/frames'
import type { Engine, FrameStats } from '@/engine'
import { mediaNotes } from '@/lib/missing-media'
import { useNotices } from '@/lib/notices'
import { setEngine } from '@/store/engine'
import { useEditor } from '@/store/store'

const page = new EventTarget()
const engine = { missing: vi.fn((): Partial<Asset>[] => []), retryMedia: vi.fn() }
const frame = () => emitFrame({} as FrameStats)
const notices = () => useNotices.getState().notices
let stop = () => {}

beforeEach(() => {
  for (const name of ['addEventListener', 'removeEventListener'] as const) vi.stubGlobal(name, page[name].bind(page))
  useEditor.getState().replace(createProject(), { history: false })
  setEngine(engine as unknown as Engine)
  stop = watchMedia()
})
afterEach(() => {
  stop()
  setEngine(null)
  vi.unstubAllGlobals()
})

it('says which picture did not come until it does, and asks again by hand or once online', () => {
  engine.missing.mockReturnValue([{ name: 'home.png', src: 'samples/home.png' }, { name: 'own.png' }])
  frame()
  // A file without an address is missing from storage, which is said when the project opens.
  expect(notices().map((n) => n.text)).toEqual(['home.png could not be loaded, so its place is empty.'])

  useNotices.setState({ notices: [] })
  frame()
  expect(notices()).toEqual([])

  page.dispatchEvent(new Event('online'))
  expect(engine.retryMedia).toHaveBeenCalledOnce()
  frame()
  expect(notices()).toHaveLength(1)

  notices()[0].actions![0].onSelect()
  expect(engine.retryMedia).toHaveBeenCalledTimes(2)
  engine.missing.mockReturnValue([])
  frame()
  expect(notices()).toEqual([])
})

it('counts files where there are several', () => {
  expect(mediaNotes([])).toEqual([])
  expect(mediaNotes(['a.png', 'b.mp4'])).toEqual(['2 files could not be loaded, so their places are empty.'])
})
