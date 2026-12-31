import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/** What becomes of a file of another kind than the one that was asked for. */

let chosen: File[] = []
vi.stubGlobal('location', { origin: 'http://localhost' })
vi.stubGlobal('document', {
  createElement: () => {
    const input = { files: chosen, remove: () => {}, onchange: () => {}, click: () => input.onchange() }
    return input
  },
  body: { append: () => {} },
})
vi.mock('@/lib/read-media', async (load) => ({
  ...(await load<object>()),
  readMedia: async (blob: File, name: string) => {
    const [kind, sound] = blob.type.split('/')
    return { kind, mime: blob.type, width: 0, height: 0, duration: 1, ...(sound === 'loud' && { sound: true }), blob, name }
  },
}))

const { pickFiles } = await import('@/lib/media')
const { useNotices } = await import('@/lib/notices')

const file = (name: string, type: string) => new File([name], name, { type })
const said = () => useNotices.getState().notices.map((n) => n.text)
const pick = async (kind: Parameters<typeof pickFiles>[0], ...files: File[]) => {
  chosen = files
  return (await pickFiles(kind, true)).map((a) => a.name)
}

describe('a file picked for one purpose', () => {
  beforeEach(() => useNotices.setState({ notices: [] }))

  it('has to be of that kind', async () => {
    expect(await pick('font', file('logo.png', 'image/png'))).toEqual([])
    expect(said()).toEqual(['logo.png is not a font.'])
  })

  it('is taken although others beside it are not', async () => {
    const files = [file('a.png', 'image/png'), file('b.woff2', 'font/woff2'), file('c.mp4', 'video/loud')]
    expect(await pick('font', ...files)).toEqual(['b.woff2'])
    expect(said()).toEqual(['2 of these files are not fonts.'])
  })

  it('is music too when it is a recording with sound', async () => {
    expect(await pick('audio', file('a.mp4', 'video/loud'), file('b.mp4', 'video/mute'))).toEqual(['a.mp4'])
    expect(said()).toEqual(['b.mp4 is not music.'])
  })
})
