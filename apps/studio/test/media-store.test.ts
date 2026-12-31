import { Asset, createShot } from '@packshot/core'
import type * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ExportError } from '@/engine/export/error'
import { MediaStore } from '@/engine/media/media'
import { openPicture } from '@/engine/media/picture'

/** Bitmaps as wide as their file is long, so a test can tell pictures apart. */
const file = (length: number) => new Blob(['x'.repeat(length)])
const size = vi.hoisted(() => ({ of: (blob: Blob) => ({ width: blob.size, height: 1 }) }))
vi.mock('@/engine/media/size', async (load) => ({
  ...(await load<object>()),
  pictureSize: async (blob: Blob) => size.of(blob),
}))
/** Every playhead that was made, in order. */
const clips = vi.hoisted(() => [] as { shows: number[]; freed: number }[])
const damage = vi.hoisted(() => ({ at: Number.NaN }))
vi.mock('@/engine/media/clip', () => ({
  createUnpacker: () => ({}),
  Clip: class {
    shows: number[] = []
    freed = 0
    element = {}
    texture = {}
    duration = 5
    constructor() {
      clips.push(this)
    }
    async load() {}
    async show(time: number) {
      this.shows.push(time)
      if (time === damage.at) throw new DOMException('Decoding error.', 'EncodingError')
    }
    async release() {
      this.freed++
    }
    update() {}
    rest() {}
  },
}))
const image = (over: Partial<Asset>) => Asset.parse({ id: 'a', kind: 'image', ...over })

it('opens a vector file from an address that holds it, because HTML in one locks the canvas otherwise', async () => {
  const opened: string[] = []
  vi.stubGlobal(
    'Image',
    class {
      set src(url: string) {
        opened.push(url)
      }
      decode = async () => {}
    },
  )
  vi.stubGlobal(
    'FileReader',
    class {
      result = ''
      onload = () => {}
      readAsDataURL(blob: Blob) {
        this.result = `data:${blob.type};base64,`
        setTimeout(() => this.onload())
      }
    },
  )
  for (const type of ['image/svg+xml', 'image/png']) await openPicture(new Blob(['<svg/>'], { type }))
  await openPicture('samples/a.svg')
  expect(opened.map((url) => url.split(/[:;]/)[0])).toEqual(['data', 'blob', 'samples/a.svg'])
  vi.unstubAllGlobals()
})

describe('media under the same id', () => {
  beforeEach(() => {
    const context = {
      clearRect() {},
      drawImage() {},
      getImageData: () => ({ data: new Uint8ClampedArray(256) }),
    }
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) })
    vi.stubGlobal('createImageBitmap', async (blob: Blob) => ({ width: blob.size, height: 1 }))
  })
  afterEach(() => vi.unstubAllGlobals())

  const store = (resolve: (a: Asset) => Promise<Blob>, onChange = () => {}) =>
    new MediaStore(resolve, onChange, {} as THREE.WebGLRenderer)

  it('shows the new picture when the address changes', async () => {
    const media = store(async (a) => file(Number(a.src)))
    media.setAssets([image({ src: '3' })])
    media.get('a')
    await media.settled()
    const old = media.get('a')!
    const freed = vi.fn()
    old.texture.addEventListener('dispose', freed)
    expect(old.width).toBe(3)

    media.setAssets([image({ src: '7' })])
    expect(freed).toHaveBeenCalledOnce()
    media.get('a')
    await media.settled()
    expect(media.get('a')).toMatchObject({ width: 7, ready: true })
  })

  it('shows the new picture when the stored bytes change', async () => {
    let stored = file(3)
    const media = store(async () => stored)
    media.setAssets([image({ bytes: 3 })])
    media.get('a')
    await media.settled()
    stored = file(5)
    media.setAssets([image({ bytes: 5 })])
    media.get('a')
    await media.settled()
    expect(media.get('a')?.width).toBe(5)
  })

  it('never decodes a picture that claims more than an import may have', async () => {
    const decode = vi.fn()
    vi.stubGlobal('createImageBitmap', decode)
    vi.spyOn(size, 'of').mockReturnValueOnce({ width: 22000, height: 22000 })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const media = store(async () => file(3))
    media.setAssets([image({})])
    media.get('a')
    await media.settled()
    expect(decode).not.toHaveBeenCalled()
    expect(media.get('a')).toMatchObject({ failed: true, ready: false })
  })

  it('ignores a download that was replaced on the way', async () => {
    const answer: Record<string, (b: Blob) => void> = {}
    const changed = vi.fn()
    const media = store((a) => new Promise((ok) => (answer[a.src!] = ok)), changed)
    media.setAssets([image({ src: 'slow' })])
    media.get('a')
    media.setAssets([image({ src: 'fast' })])
    media.get('a')
    answer.fast(file(2))
    await media.settled()
    answer.slow(file(9))
    await new Promise((ok) => setTimeout(ok))
    expect(media.get('a')?.width).toBe(2)
    expect(changed).toHaveBeenCalledOnce()
  })

  it('asks once for a picture that does not come, says so, and asks again when told to', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    let online = false
    const asked = vi.fn(async () => (online ? file(6) : Promise.reject(new Error('Failed to fetch'))))
    const media = store(asked)
    const assets = [image({ name: 'home.png' }), image({ id: 'b' })]
    const shots = [createShot({ devices: [{ screen: { assetId: 'a' } }, { visible: false, screen: { assetId: 'b' } }] })]
    media.setAssets(assets)
    const look = async () => {
      media.cue(shots[0])
      await media.settled()
      return media.missing(shots).map((a) => a.name)
    }
    expect(await look()).toEqual(['home.png'])
    // Every step of a drag brings the assets along.
    media.setAssets([...assets])
    expect(await look()).toEqual(['home.png'])
    expect(asked).toHaveBeenCalledTimes(2)
    online = true
    media.retry()
    expect(await look()).toEqual([])
    expect(media.get('a')).toMatchObject({ width: 6, ready: true })
    media.retry()
    expect(await look()).toEqual([])
    expect(asked).toHaveBeenCalledTimes(4)
  })

  it('keeps what is loaded when only the name changes', async () => {
    const media = store(async () => file(4))
    media.setAssets([image({ src: 'x' })])
    const entry = media.get('a')
    await media.settled()
    media.setAssets([image({ src: 'x', name: 'Poster' })])
    expect(media.get('a')).toBe(entry)
  })

  it('frees the decoder of a recording once its shot is over', async () => {
    const media = store(async () => file(1))
    media.setAssets([Asset.parse({ id: 'v', kind: 'video', duration: 5 })])
    const [first, second] = ['one', 'two'].map((id) => createShot({ devices: [{ id, screen: { assetId: 'v' } }] }))
    media.setOffline(true)
    const moment = async (t: number, ...shots: (typeof first)[]) => {
      await Promise.all(
        shots.map((s) => {
          media.enter(s, s, s === first ? 0 : 1, t)
          return media.seek(s)
        }),
      )
      media.endMoment()
      return clips.map((c) => c.freed)
    }
    expect(await moment(0, first)).toEqual([0])
    // Both are on screen during a transition.
    expect(await moment(1, first, second)).toEqual([0, 0])
    expect(await moment(2, second)).toEqual([0, 0])
    expect(await moment(3, second)).toEqual([1, 0])
    expect(clips.map((c) => c.shows)).toEqual([[0, 1], [1, 2, 3]])
  })

  it('names the recording that stops an export, and the moment', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const media = store(async () => file(1))
    media.setAssets([Asset.parse({ id: 'v', kind: 'video', name: 'demo.mp4', duration: 5 })])
    const shot = createShot({ devices: [{ screen: { assetId: 'v' } }] })
    media.setOffline(true)
    damage.at = 3.25
    const seek = (t: number) => {
      media.enter(shot, shot, 0, t)
      return media.seek(shot)
    }
    await seek(3)
    await expect(seek(3.25)).rejects.toThrow('The picture of demo.mp4 could not be read 3.3 s into it.')
    await expect(seek(3.25)).rejects.toBeInstanceOf(ExportError)
  })
})
