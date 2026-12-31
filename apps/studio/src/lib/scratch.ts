/**
 * Room on disk for what is too large for the memory of a tab: a recording
 * while it runs, and while it is written anew. The browser keeps these files
 * to itself. Where it has no such place, everything stays in memory.
 */

/** Other apps at the same address share this place, and what is in this folder is thrown away. */
const FOLDER = 'packshot-scratch'

/** The part of the file system API that some browsers have and TypeScript describes only in parts. */
type Folder = FileSystemDirectoryHandle & { keys(): AsyncIterable<string> }

const root = async () => (await (await navigator.storage.getDirectory()).getDirectoryHandle(FOLDER, { create: true })) as Folder

/** A folder of its own for every visit, so that cleaning up never takes from a tab that still runs. */
const mine = globalThis.crypto?.randomUUID?.() ?? String(Date.now())
let folder: Promise<FileSystemDirectoryHandle> | undefined
let count = 0

/** Files made here, by what they are read as. */
const files = new WeakMap<Blob, string[]>()

const ownFolder = () => (folder ??= root().then((r) => r.getDirectoryHandle(mine, { create: true })))

/**
 * Lets `write` fill a new file on disk and close it. Resolves to undefined
 * where that is not possible or there is no room. Nothing is left of the file
 * then.
 */
export async function onDisk(
  type: string,
  write: (to: FileSystemWritableFileStream) => Promise<unknown>,
): Promise<Blob | undefined> {
  const name = String(count++)
  let handle: FileSystemFileHandle
  let stream: FileSystemWritableFileStream
  try {
    handle = await (await ownFolder()).getFileHandle(name, { create: true })
    stream = await handle.createWritable()
  } catch {
    return undefined
  }
  try {
    await write(stream)
    const file = await handle.getFile()
    const typed = file.slice(0, file.size, type)
    files.set(typed, [name])
    return typed
  } catch (error) {
    console.warn(error)
    await stream.abort().catch(() => {})
    await forget([name])
    return undefined
  }
}

async function forget(names: string[]) {
  const own = await ownFolder().catch(() => undefined)
  await Promise.all(names.map((name) => own?.removeEntry(name).catch(() => {})))
}

/** Frees the disk that `blob` takes. For when it is stored elsewhere, because it cannot be read any more. */
export function discard(blob: Blob) {
  const names = files.get(blob)
  if (names) void forget(names)
  files.delete(blob)
}

/** Removes what earlier visits left behind, for example when the browser was closed during a recording. */
export async function clearLeftovers() {
  try {
    const all = await root()
    for await (const name of all.keys()) if (name !== mine) await all.removeEntry(name, { recursive: true })
  } catch {
    /* No such place here, so there is nothing in it. */
  }
}

/** Bytes kept in memory before they move to disk. */
const PIECE = 32e6

export interface Spool {
  add(chunk: Blob): void
  /** Everything that was added, in one piece. */
  end(type: string): Promise<Blob>
}

/** Collects a recording piece by piece. A piece the disk refuses stays in memory, so nothing is ever lost. */
export function spool(piece = PIECE): Spool {
  const pieces: Blob[] = []
  let loose: Blob[] = []
  let size = 0
  let work = Promise.resolve()
  return {
    add(chunk) {
      loose.push(chunk)
      size += chunk.size
      if (size < piece) return
      const whole = new Blob(loose)
      const at = pieces.push(whole) - 1
      loose = []
      size = 0
      work = work.then(async () => {
        const file = await onDisk('', (to) => to.write(whole).then(() => to.close()))
        if (file) pieces[at] = file
      })
    },
    async end(type) {
      await work
      const all = new Blob([...pieces, ...loose], { type })
      files.set(all, pieces.flatMap((p) => files.get(p) ?? []))
      return all
    },
  }
}
