import 'fake-indexeddb/auto'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { listenToExtension } from '@/editor/intake/extension'
import { takeFiles } from '@/editor/intake/place'

/** The browser extension, run against a stand-in for Chrome. */

vi.mock('@/editor/intake/place', () => ({ takeFiles: vi.fn() }))

const EDITOR = 'https://studio.example/editor/'
const listeners = () => {
  const all: ((...args: any[]) => unknown)[] = []
  return { all, addListener: (f: (typeof all)[number]) => void all.push(f) }
}

/** Two connected ends. What one posts, the other hears a moment later. */
function ports(sender: object) {
  const ends = [0, 1].map(() => ({ onMessage: listeners(), onDisconnect: listeners(), sender, name: 'handoff' }))
  let open = true
  return ends.map((end, i) => ({
    ...end,
    postMessage(message: unknown) {
      if (!open) throw new Error('Attempting to use a disconnected port object')
      setTimeout(() => ends[1 - i].onMessage.all.forEach((f) => f(message)))
    },
    disconnect() {
      open = false
    },
  }))
}

const session: Record<string, unknown> = {}
const tab = { id: 1, windowId: 10, active: true, status: 'complete', url: EDITOR, title: 'Page' }
const connections = listeners()
const messages = listeners()

const chrome = {
  runtime: { id: 'packshot', onMessage: messages, onConnect: connections },
  permissions: { request: vi.fn(async () => true) },
  action: new Proxy({}, { get: () => async () => {} }),
  storage: {
    session: {
      get: async (defaults: object) => ({ ...defaults, ...session }),
      set: async (patch: object) => void Object.assign(session, patch),
    },
    local: { get: async () => ({ editor: EDITOR }) },
  },
  windows: { update: async () => {} },
  scripting: { executeScript: vi.fn(async (_: any): Promise<unknown[]> => []) },
  tabs: {
    get: vi.fn(async () => ({ ...tab })),
    query: async () => [tab],
    update: async () => {},
    captureVisibleTab: vi.fn(),
    connect() {
      const [ours, theirs] = ports({ id: chrome.runtime.id })
      for (const connected of connections.all) connected(theirs)
      return ours
    },
  },
}

const page = Object.assign(new EventTarget(), {
  postMessage(data: unknown) {
    const event = Object.assign(new Event('message'), { data: structuredClone(data), source: page, origin: location.origin })
    setTimeout(() => page.dispatchEvent(event))
  },
})

vi.stubGlobal('chrome', chrome)
vi.stubGlobal('window', page)
vi.stubGlobal('location', { origin: new URL(EDITOR).origin })

afterEach(() => void vi.clearAllMocks())

describe('hand-off to the editor', () => {
  let shared: typeof import('../../extension/shared.js')
  const picture = { name: 'a.png', type: 'image/png', blob: new Blob(['picture']), density: 3 }
  // Longer than one message can carry.
  const film = { name: 'b.mp4', type: 'video/mp4', blob: new Blob([new Uint8Array(7_000_000).fill(5)]) }

  const open = async (message: object = { do: 'openInPackshot' }) => {
    session.busy = 'Asked'
    for (const receive of messages.all) receive({ to: 'background', ...message }, { id: 'packshot' })
    await expect.poll(() => session.busy, { timeout: 5000 }).toBe('')
  }
  const waiting = async () => (await shared.captures.all()).map((c: { name: string }) => c.name)

  beforeAll(async () => {
    shared = await import('../../extension/shared.js')
    await import('../../extension/background.js')
    await import('../../extension/page/handoff.js')
  })

  beforeEach(async () => {
    await shared.captures.clear()
    for (const capture of [picture, film]) await shared.captures.add(capture)
    const stop = listenToExtension()
    return stop
  })

  it('delivers every capture as it was and lets go of it', async () => {
    vi.mocked(takeFiles).mockImplementation(async (files) => files.length)
    await open()
    const [files] = vi.mocked(takeFiles).mock.calls[0]
    expect(files.map((f) => [f.name, f.type, f.size])).toEqual([
      ['a.png', 'image/png', 7],
      ['b.mp4', 'video/mp4', 7_000_000],
    ])
    expect(files.map((f) => (f as { density?: number }).density)).toEqual([3, undefined])
    expect(await files[0].text()).toBe('picture')
    expect(new Uint8Array(await files[1].arrayBuffer()).every((b) => b === 5)).toBe(true)
    expect(session.error).toBe('')
    expect(await waiting()).toEqual([])
  })

  it('goes on once Chrome was told to allow it, and says why captures stay when it was not', async () => {
    const ask = { do: 'askAndOpen', origin: 'https://studio.example/*', host: 'studio.example' }
    vi.mocked(takeFiles).mockImplementation(async (files) => files.length)
    chrome.permissions.request.mockResolvedValueOnce(false)
    await open(ask)
    expect(session.error).toMatch(/^Without access to studio\.example the captures stay here\. .*choose Allow/)
    expect(takeFiles).not.toHaveBeenCalled()
    expect(await waiting()).toEqual(['a.png', 'b.mp4'])
    await open(ask)
    expect(chrome.permissions.request).toHaveBeenLastCalledWith({ origins: ['https://studio.example/*'] })
    expect(session.error).toBe('')
    expect(await waiting()).toEqual([])
  })

  it('believes only what a density can be', async () => {
    vi.mocked(takeFiles).mockImplementation(async (files) => files.length)
    const file = (density: unknown) => ({ name: 'a.png', type: 'image/png', buffer: new ArrayBuffer(4), density })
    const post = (step: string, more = {}) => page.postMessage({ channel: 'packshot-handoff', step, nonce: 'd', ...more })
    post('hello')
    post('files', { files: [file(2), file('3'), file(-1), file(NaN), file(1e9)] })
    await expect.poll(() => vi.mocked(takeFiles).mock.calls.length).toBe(1)
    const [files] = vi.mocked(takeFiles).mock.calls[0]
    expect(files.map((f) => (f as { density?: number }).density)).toEqual([2, undefined, undefined, undefined, undefined])
  })

  it('is told while a long recording is stored, so that Chrome does not end it meanwhile', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const heard = vi.fn()
    const { connect } = chrome.tabs
    chrome.tabs.connect = () => {
      const port = connect()
      port.onMessage.addListener(heard)
      return port
    }
    vi.mocked(takeFiles).mockImplementation(async (files) => {
      vi.advanceTimersByTime(30_000)
      await new Promise((ok) => setTimeout(ok, 20))
      return files.length
    })
    await open()
    vi.useRealTimers()
    chrome.tabs.connect = connect
    expect(heard.mock.calls.map(([m]) => m)).toEqual([...Array(3).fill({ step: 'storing' }), { count: 2 }])
    expect(session.error).toBe('')
    expect(await waiting()).toEqual([])
  })

  it('keeps the captures when the editor could not read one', async () => {
    vi.mocked(takeFiles).mockResolvedValue(1)
    await open()
    expect(session.error).toContain('still here')
    expect(await waiting()).toEqual(['a.png', 'b.mp4'])
  })

  it('keeps the captures when they get lost on the way', async () => {
    const decode = atob
    let pieces = 0
    const broken = vi.spyOn(globalThis, 'atob').mockImplementation((text) => {
      // The last one, when everything else is there and the end is already on its way.
      if (++pieces === 4) throw new Error('Out of memory')
      return decode(text)
    })
    await open()
    broken.mockRestore()
    expect(session.error).toBe('Out of memory')
    await new Promise((ok) => setTimeout(ok, 100))
    expect(takeFiles).not.toHaveBeenCalled()
    expect(await waiting()).toEqual(['a.png', 'b.mp4'])
  })

  it('still takes buffers from an older extension', async () => {
    vi.mocked(takeFiles).mockImplementation(async (files) => files.length)
    const post = (step: string, more = {}) => page.postMessage({ channel: 'packshot-handoff', step, nonce: 'n', ...more })
    post('hello')
    post('files', { files: [{ name: 'a.png', type: 'image/png', buffer: new ArrayBuffer(4) }, { name: 'b.png' }] })
    await expect.poll(() => vi.mocked(takeFiles).mock.calls[0]?.[0].map((f) => f.size)).toEqual([4])
  })
})

describe('captures of a whole page', () => {
  let capture: typeof import('../../extension/capture.js').capture
  let cancel: () => void
  const canvases: { width: number; height: number }[] = []
  const view = { width: 1000, height: 800, density: 2 }
  let total = 0
  /** Height the page turns out to have while it is captured. */
  let settled = Infinity
  /** The person has gone to another page, or loaded this one again. */
  let left = false
  const scrolled: { to: number; last: boolean }[] = []
  const restored = vi.fn()

  const inPage: Record<string, (arg: any) => unknown> = {
    prepare: () => ({ ...view, total, pane: { x: 0, y: 0, width: view.width, height: view.height } }),
    scroll: (step) => (scrolled.push(step), Math.min(step.to, settled - view.height)),
    restore: restored,
  }

  /** Waits between pictures pass at once. */
  const run = async () => {
    const result = capture({ ...tab }, 'page', undefined, () => {}).then(
      (value: unknown) => ({ value }) as any,
      (error: Error) => ({ error: error.message }),
    )
    await vi.runAllTimersAsync()
    return result
  }

  beforeAll(async () => {
    ;({ capture, cancel } = await import('../../extension/capture.js'))
  })

  beforeEach(() => {
    vi.useFakeTimers()
    scrolled.length = canvases.length = 0
    Object.assign(tab, { active: true, windowId: 10 })
    Object.assign(view, { width: 1000, height: 800, density: 2 })
    left = false
    // Chrome reports null for a page that no longer has the script in it.
    chrome.scripting.executeScript.mockImplementation(async ({ args }) => [
      { result: args && !left ? { value: inPage[args[0]](args[1]) } : null },
    ])
    chrome.tabs.captureVisibleTab.mockResolvedValue('data:image/png,')
    vi.stubGlobal('createImageBitmap', async () => ({
      width: view.width * view.density,
      height: view.height * view.density,
      close() {},
    }))
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        constructor(
          public width: number,
          public height: number,
        ) {
          canvases.push(this)
        }
        getContext = () => ({ drawImage() {} })
        convertToBlob = async () => new Blob()
      },
    )
    return () => void vi.useRealTimers()
  })

  it('takes a page that fits to its end', async () => {
    total = 2000
    const { value } = await run()
    expect(value).toMatchObject({ shortened: false, picture: { width: 2000, height: 4000 } })
    expect(scrolled.map((s) => [s.to, s.last])).toEqual([[0, false], [798, false], [1200, true]])
  })

  it('stops where the picture is full, and says so', async () => {
    total = 1_000_000
    const { value } = await run()
    expect(value).toMatchObject({ shortened: true, picture: { width: 2000, height: 16_384 } })
    expect(scrolled.at(-1)).toMatchObject({ to: 8192 - view.height, last: true })
    expect(scrolled.length).toBeLessThan(13)
  })

  it('takes more of a page that Packshot makes smaller anyway', async () => {
    Object.assign(view, { width: 1920, height: 1080, density: 2 })
    total = 1_000_000
    const { width, height } = (await run()).value.picture
    expect(width).toBe(3840)
    expect(Math.abs((height * 2880) / width - 16_384)).toBeLessThan(4)
  })

  it('says how dense the pixels are', async () => {
    total = 900
    Object.assign(view, { width: 393, height: 852, density: 2.65 })
    expect((await run()).value.picture.density).toBeCloseTo(2.65, 1)
  })

  it('ends where the page ends when it lost height on the way', async () => {
    total = 2000
    settled = 1500
    const { value } = await run()
    settled = Infinity
    expect(value).toMatchObject({ shortened: false, picture: { width: 2000, height: 3000 } })
  })

  it('gives up when the page is left', async () => {
    total = 8000
    chrome.tabs.captureVisibleTab.mockImplementation(async () => ((left = true), 'data:image/png,'))
    expect((await run()).error).toBe('The page changed before the capture was done. Try again.')
    expect(scrolled).toHaveLength(1)
  })

  it('never pictures another tab', async () => {
    total = 8000
    chrome.tabs.captureVisibleTab.mockImplementation(async () => {
      if (chrome.tabs.captureVisibleTab.mock.calls.length === 3) tab.active = false
      return 'data:image/png,'
    })
    expect((await run()).error).toBe('Stay on the tab while it is captured.')
    expect(scrolled).toHaveLength(3)
    expect(restored).toHaveBeenCalledOnce()
  })

  it('follows a tab to another window', async () => {
    total = 2000
    chrome.tabs.captureVisibleTab.mockImplementation(async () => ((tab.windowId = 11), 'data:image/png,'))
    await run()
    expect(chrome.tabs.captureVisibleTab.mock.calls.map(([id]) => id)).toEqual([10, 11, 11])
  })

  it('can be cancelled, and puts the page back', async () => {
    total = 8000
    chrome.tabs.captureVisibleTab.mockImplementation(async () => {
      if (chrome.tabs.captureVisibleTab.mock.calls.length === 2) cancel()
      return 'data:image/png,'
    })
    expect((await run()).value).toBeNull()
    expect(scrolled).toHaveLength(2)
    expect(restored).toHaveBeenCalledOnce()
  })
})
