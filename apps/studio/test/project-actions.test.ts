import 'fake-indexeddb/auto'
import { createProject } from '@packshot/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { packProject } from '@/lib/project-file'

vi.mock('@/engine/media/size', async (load) => ({
  ...(await load<object>()),
  pictureSize: async (blob: Blob) => (blob.size > 100 ? { width: 30_000, height: 30_000 } : { width: 40, height: 80 }),
}))
vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }))
vi.stubGlobal('window', globalThis)
vi.stubGlobal('location', { origin: 'http://localhost', href: 'http://localhost/', hash: '', hostname: 'localhost' })

const showSaveFilePicker = vi.fn()
vi.stubGlobal('showSaveFilePicker', showSaveFilePicker)

const { openProjectBlob, saveProjectFile } = await import('@/editor/project-actions')
const { database } = await import('@/lib/db')
const { useNotices } = await import('@/lib/notices')
const { useEditor } = await import('@/store/store')

it('leaves out a picture that is too large to decode, and says so', async () => {
  const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  const part = (length: number) => new Blob([new Uint8Array([...PNG, ...Array(length).fill(1)])], { type: 'image/png' })
  const files: Record<string, Blob> = { small: part(10), huge: part(1000) }
  const assets = Object.keys(files).map((id) => ({ id, kind: 'image' as const, name: id, mime: 'image/png' }))
  const project = createProject({
    assets,
    shots: [{ devices: assets.map((a) => ({ id: `on-${a.id}`, screen: { assetId: a.id } })) }],
  })
  await openProjectBlob(await packProject(project, async (a) => files[a.id]))
  const opened = useEditor.getState().project
  expect(opened.shots[0].devices).toHaveLength(2)
  const db = await database()
  const stored = await Promise.all(opened.assets.map(async (a) => [a.name, !!(await db.getMedia(a.id))]))
  expect(Object.fromEntries(stored)).toEqual({ small: true, huge: false })
  expect(useNotices.getState().notices.find((n) => n.id === 'file')?.text).toContain('1 picture is too large to open.')
})

describe('saving to a file again', () => {
  /** A place for a file. `lost` is what it says once it is out of reach. */
  const place = (name: string) => {
    const handle = {
      name,
      lost: '',
      saved: 0,
      getFile: async () => new File([], name),
      requestPermission: async () => 'granted',
      createWritable: async () => {
        if (handle.lost) throw new DOMException('', handle.lost)
        return { write: async () => void handle.saved++, close: async () => {} }
      },
    }
    return handle
  }
  const notice = () => useNotices.getState().notices.find((n) => n.id === 'file')

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    showSaveFilePicker.mockReset()
    useEditor.getState().replace(createProject(), { history: false })
  })

  it('goes to the same place, and asks for another when that is gone', async () => {
    const [first, second] = [place('first.packshot'), place('second.packshot')]
    showSaveFilePicker.mockResolvedValueOnce(first).mockResolvedValueOnce(second)
    await saveProjectFile()
    await saveProjectFile()
    expect([first.saved, showSaveFilePicker.mock.calls.length]).toEqual([2, 1])

    first.lost = 'NotFoundError'
    await saveProjectFile()
    expect(notice()?.text).toContain('first.packshot could not be saved.')
    notice()!.actions!.find((a) => a.label === 'Choose another place')!.onSelect()
    await vi.waitFor(() => expect(notice()?.text).toBe('Saved second.packshot.'))
    await saveProjectFile()
    expect([second.saved, showSaveFilePicker.mock.calls.length]).toEqual([2, 2])
  })

  it('asks before it writes to a file that was only opened', async () => {
    const opened = { ...place('mine.packshot'), requestPermission: vi.fn(async () => 'denied') }
    await openProjectBlob(await packProject(createProject(), async () => null), opened as never)
    await saveProjectFile()
    expect(opened.requestPermission).toHaveBeenCalledWith({ mode: 'readwrite' })
    expect(opened.saved).toBe(0)
    expect(notice()?.actions?.map((a) => a.label)).toEqual(['Choose another place'])
  })
})
