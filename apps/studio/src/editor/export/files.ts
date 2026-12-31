import type { ExportResult } from '@/engine/export'

interface Pickers {
  showSaveFilePicker?(options: {
    suggestedName: string
    types: { description: string; accept: Record<string, string[]> }[]
  }): Promise<FileSystemFileHandle>
  showDirectoryPicker?(options: { id: string; mode: 'readwrite'; startIn: 'videos' }): Promise<FileSystemDirectoryHandle>
}
const pickers = window as Pickers

/** Whether a long film can go straight to disk instead of filling the memory. */
export const writesToDisk = () => !!pickers.showSaveFilePicker

/**
 * Shows one of the browser's dialogs. Call from a click. Resolves to undefined
 * where there is none, and to null when the person closed it.
 */
async function ask<T>(show: (() => Promise<T>) | undefined): Promise<T | undefined | null> {
  if (!show) return undefined
  try {
    return await show()
  } catch (err) {
    // Pages inside other pages may not open it. The browser's own download still works there.
    if (err instanceof DOMException && err.name === 'SecurityError') return undefined
    return null
  }
}

/** Asks where to save, so a long film goes straight to disk. */
export function askWhere(name: string, mime: string): Promise<FileSystemFileHandle | undefined | null> {
  const extension = name.slice(name.lastIndexOf('.'))
  const types = [{ description: extension.slice(1).toUpperCase(), accept: { [mime]: [extension] } }]
  return ask(pickers.showSaveFilePicker && (() => pickers.showSaveFilePicker!({ suggestedName: name, types })))
}

/** Asks for a folder to put several films in. */
export const askFolder = (): Promise<FileSystemDirectoryHandle | undefined | null> =>
  ask(
    pickers.showDirectoryPicker &&
      (() => pickers.showDirectoryPicker!({ id: 'export', mode: 'readwrite', startIn: 'videos' })),
  )

/** A new file in a folder. What is there already stays, the new one gets a number. */
export async function newFile(folder: FileSystemDirectoryHandle, name: string): Promise<FileSystemFileHandle> {
  const dot = name.lastIndexOf('.')
  for (let n = 1; ; n++) {
    const free = n === 1 ? name : `${name.slice(0, dot)} ${n}${name.slice(dot)}`
    const taken = await folder.getFileHandle(free).then(
      () => true,
      (err: DOMException) => {
        if (err.name === 'NotFoundError') return false
        // A folder of that name. Anything else is about the place and would be the same for every name.
        if (err.name === 'TypeMismatchError') return true
        throw err
      },
    )
    if (!taken) return folder.getFileHandle(free, { create: true })
  }
}

export function download({ blob, name }: ExportResult) {
  if (!blob) return
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  // The browser reads the file after the click, large ones take a while.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Browsers only accept PNG on the clipboard. */
async function asPng(blob: Blob): Promise<Blob> {
  if (blob.type === 'image/png') return blob
  const image = await createImageBitmap(blob)
  const canvas = new OffscreenCanvas(image.width, image.height)
  canvas.getContext('2d')!.drawImage(image, 0, 0)
  image.close()
  return canvas.convertToBlob({ type: 'image/png' })
}

/** Handing over a promise keeps the click valid while the picture is still being made. */
export const copyImage = (image: Promise<Blob> | Blob) =>
  navigator.clipboard.write([new ClipboardItem({ 'image/png': Promise.resolve(image).then(asPng) })])

export const canCopy = () => typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write
