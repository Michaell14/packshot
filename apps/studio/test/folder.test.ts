import { describe, expect, it, vi } from 'vitest'

vi.stubGlobal('window', globalThis)
const { newFile } = await import('@/editor/export/files')

/** A folder with some files and folders in it. `error` is what it says to everything, once it is out of reach. */
function folder(files: string[], folders: string[] = [], error?: string) {
  const getFileHandle = vi.fn(async (name: string, options?: { create: boolean }) => {
    if (error) throw new DOMException('', error)
    if (folders.includes(name)) throw new DOMException('', 'TypeMismatchError')
    if (!files.includes(name) && !options?.create) throw new DOMException('', 'NotFoundError')
    return { name }
  })
  return { getFileHandle } as unknown as FileSystemDirectoryHandle
}

describe('a new file in a folder', () => {
  it('leaves what is there alone', async () => {
    expect(await newFile(folder([]), 'Film.mp4')).toEqual({ name: 'Film.mp4' })
    expect(await newFile(folder(['Film.mp4'], ['Film 2.mp4']), 'Film.mp4')).toEqual({ name: 'Film 3.mp4' })
  })

  it('gives up at once when the folder refuses', async () => {
    const refuses = folder([], [], 'NotAllowedError')
    await expect(newFile(refuses, 'Film.mp4')).rejects.toMatchObject({ name: 'NotAllowedError' })
    expect(refuses.getFileHandle).toHaveBeenCalledOnce()
  })
})
