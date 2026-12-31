import type * as THREE from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Clip, type ClipHost } from '@/engine/media/clip'

const TURN = { turns: 3, flip: false, width: 180, height: 320 }
vi.mock('@/engine/media/decoder', () => ({ turnOf: async () => TURN, FrameDecoder: { open: async () => null } }))

/** A media element that has its first picture as soon as it knows its file. */
const element = () => ({
  videoWidth: 180,
  videoHeight: 320,
  readyState: 4,
  duration: 4,
  onloadeddata: () => {},
  set src(_: string) {
    queueMicrotask(() => this.onloadeddata())
  },
})

/** How the first picture of a clip is turned on its way to the graphics card. */
async function drawn() {
  vi.stubGlobal('document', { createElement: element })
  const uniforms = { tFrame: { value: null }, uTurns: { value: 0 }, uFlip: { value: false } }
  const unpacker = { uniforms, render: vi.fn() } as unknown as ClipHost['unpacker']
  const renderer = { getRenderTarget: () => null, setRenderTarget() {} } as unknown as THREE.WebGLRenderer
  const clip = new Clip({ renderer, unpacker, anisotropy: 1, onFrame() {}, onUpload() {} })
  await clip.load(new Blob(['film']), 4)
  expect(clip.update()).toBe(true)
  expect([clip.width, clip.height]).toEqual([180, 320])
  return uniforms.uTurns.value
}

describe('a recording whose first picture never comes', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  /** Loads one into an element that only calls back after `load`, as on an iPhone. */
  const loading = (load = vi.fn()) => {
    const video = { ...element(), load, play: vi.fn(async () => {}), pause: vi.fn(), paused: true, src: '', error: null }
    vi.stubGlobal('document', { createElement: () => video })
    const clip = new Clip({ onFrame() {} } as unknown as ClipHost)
    return { clip, video, loaded: clip.load(new Blob(['film']), 4) }
  }

  it('is asked for on an iPhone, and left to come by itself elsewhere', async () => {
    const { video } = loading()
    expect(video.load).not.toHaveBeenCalled()
    vi.stubGlobal('GestureEvent', class {})
    const phone = loading(vi.fn(() => queueMicrotask(() => phone.video.onloadeddata())))
    await phone.loaded
    expect(phone.clip.duration).toBe(4)
  })

  it('goes to the decoder in the end', async () => {
    vi.useFakeTimers()
    const { loaded } = loading()
    const told = expect(loaded).rejects.toThrow('Unknown video format')
    await vi.advanceTimersByTimeAsync(60_000)
    await told
  })

  it('may play later on an iPhone once a press has started it', () => {
    const { clip, video } = loading()
    clip.wake()
    expect(video.play).not.toHaveBeenCalled()
    vi.stubGlobal('GestureEvent', class {})
    clip.wake()
    expect(video.play).toHaveBeenCalledOnce()
    expect(video.pause).toHaveBeenCalledOnce()
  })
})

describe('a recording that was filmed on its side', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('is turned here where the browser hands it over as it is stored', async () => {
    vi.stubGlobal('mozInnerScreenX', 0)
    vi.stubGlobal('VideoFrame', class {})
    expect(await drawn()).toBe(3)
  })

  it('is left alone where the browser turns it', async () => {
    expect(await drawn()).toBe(0)
    vi.stubGlobal('mozInnerScreenX', 0)
    vi.stubGlobal(
      'VideoFrame',
      class {
        get rotation() {
          return 0
        }
      },
    )
    expect(await drawn()).toBe(0)
  })
})
