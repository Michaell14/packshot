import { inflateSync } from 'fflate'

/**
 * Reads a zip by its index, which sits at the end. Entries that were stored as
 * they are come back as parts of the file, so an archive full of recordings
 * opens without going through memory.
 *
 * The index may lie. An entry never reaches past the file, and unpacking never
 * yields more than the size announced for it.
 */

export interface ZipEntry {
  name: string
  /** Bytes it takes up in the file. */
  packed: number
  /** Bytes once unpacked, as announced. */
  size: number
  read(): Promise<Blob>
}

const END = 0x06054b50
const INDEX = 0x02014b50
/** The end record without its comment, the longest comment, and the fixed part of the other two records. */
const SIZES = { end: 22, comment: 0xffff, index: 46, entry: 30 }

const STORED = 0
const DEFLATED = 8

/** Lists what a zip holds. Throws when the file is damaged, or its index longer than `limit` bytes. */
export async function zipEntries(file: Blob, limit: number): Promise<ZipEntry[]> {
  const bytes = async (from: number, length: number) =>
    new DataView(await file.slice(from, from + length).arrayBuffer())

  const start = Math.max(0, file.size - SIZES.end - SIZES.comment)
  const tail = await bytes(start, file.size - start)
  let end = tail.byteLength - SIZES.end
  while (tail.getUint32(end, true) !== END) end--
  const count = tail.getUint16(end + 10, true)
  const length = tail.getUint32(end + 12, true)
  if (length > limit) throw new Error('The index is too long')
  const index = await bytes(tail.getUint32(end + 16, true), length)

  const entries: ZipEntry[] = []
  for (let at = 0; entries.length < count; ) {
    if (index.getUint32(at, true) !== INDEX) throw new Error('The index is damaged')
    const method = index.getUint16(at + 10, true)
    const packed = index.getUint32(at + 20, true)
    const size = index.getUint32(at + 24, true)
    const nameLength = index.getUint16(at + 28, true)
    const from = index.getUint32(at + 42, true)
    const name = new TextDecoder().decode(new Uint8Array(index.buffer, at + SIZES.index, nameLength))
    at += SIZES.index + nameLength + index.getUint16(at + 30, true) + index.getUint16(at + 32, true)
    entries.push({
      name,
      packed,
      size,
      async read() {
        // The entry repeats its name in front of the data, and may do so at another length.
        const head = await bytes(from, SIZES.entry)
        const data = from + SIZES.entry + head.getUint16(26, true) + head.getUint16(28, true)
        const part = file.slice(data, data + packed)
        if (part.size === packed && method === STORED && size === packed) return part
        if (method !== DEFLATED) throw new Error('The entry is damaged')
        const out = inflateSync(new Uint8Array(await part.arrayBuffer()), { out: new Uint8Array(size) })
        return new Blob([out as Uint8Array<ArrayBuffer>])
      },
    })
  }
  return entries
}
