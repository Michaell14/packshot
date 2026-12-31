import { Zip, ZipPassThrough } from 'fflate'

/** Somewhere to put a file that is written from start to end. */
export interface Sink {
  readonly bytes: number
  write(data: Uint8Array): Promise<void>
  /** Resolves to the file when it was kept in memory. */
  close(): Promise<Blob | undefined>
  /** Leaves nothing behind. */
  abort(): Promise<void>
}

/** Removes a half-written file, where the browser allows it. */
export async function discard(file: FileSystemFileHandle) {
  await (file as FileSystemFileHandle & { remove?(): Promise<void> }).remove?.().catch(() => {})
}

/** Bytes kept as an array before they become a blob, which the browser may move to disk. */
const FOLD = 64 * 2 ** 20

export async function openSink(mime: string, file?: FileSystemFileHandle): Promise<Sink> {
  let bytes = 0
  if (file) {
    const stream = await file.createWritable()
    return {
      get bytes() {
        return bytes
      },
      async write(data) {
        bytes += data.length
        await stream.write(data as Uint8Array<ArrayBuffer>)
      },
      async close() {
        await stream.close()
        return undefined
      },
      async abort() {
        await stream.abort().catch(() => {})
        await discard(file)
      },
    }
  }
  const packed: Blob[] = []
  let loose: Uint8Array<ArrayBuffer>[] = []
  let weight = 0
  return {
    get bytes() {
      return bytes
    },
    async write(data) {
      bytes += data.length
      weight += data.length
      loose.push(data as Uint8Array<ArrayBuffer>)
      if (weight < FOLD) return
      packed.push(new Blob(loose))
      loose = []
      weight = 0
    },
    close: async () => new Blob([...packed, ...loose], { type: mime }),
    async abort() {
      packed.length = loose.length = 0
    },
  }
}

/** Packs finished files into a zip without compressing them again. */
export class ZipFile {
  private writes: Promise<void>[] = []
  private zip: Zip

  constructor(private sink: Sink) {
    this.zip = new Zip((err, data) => {
      if (err) throw err
      this.writes.push(this.sink.write(data))
    })
  }

  async add(name: string, data: Uint8Array) {
    const entry = new ZipPassThrough(name)
    this.zip.add(entry)
    entry.push(data, true)
    await this.flush()
  }

  async close(): Promise<Blob | undefined> {
    this.zip.end()
    await this.flush()
    return this.sink.close()
  }

  private async flush() {
    await Promise.all(this.writes.splice(0))
  }
}
