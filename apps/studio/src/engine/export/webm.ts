import type { StreamTargetChunk } from 'mediabunny'

/**
 * The length a WebM file says it has. What writes the file counts in the sound that players skip at the beginning, and
 * some players stand still for as long before they start over. These put it right once the file is done.
 */

/** The element that holds it: a name of two bytes, and that eight more follow. */
const LENGTH = [0x44, 0x89, 0x88]
/** It comes before everything else but a few names. */
const HEAD = 4096

const lengthIn = (file: Uint8Array) => {
  const head = file.subarray(0, HEAD)
  const at = head.findIndex((_, i) => LENGTH.every((byte, k) => head[i + k] === byte))
  return at < 0 ? null : at + LENGTH.length
}

const written = (seconds: number) => {
  const bytes = new Uint8Array(8)
  new DataView(bytes.buffer).setFloat64(0, seconds * 1000)
  return bytes
}

export function setLength(file: Uint8Array, seconds: number) {
  const at = lengthIn(file)
  if (at !== null) file.set(written(seconds), at)
}

/** Writes on to `file` and puts its length right at the end. */
export function withLength(file: FileSystemWritableFileStream, seconds: number): WritableStream<StreamTargetChunk> {
  let at: number | null = null
  return new WritableStream({
    async write(chunk) {
      if (!chunk.position) at = lengthIn(chunk.data) ?? at
      await file.write(chunk)
    },
    async close() {
      if (at !== null) await file.write({ type: 'write', position: at, data: written(seconds) })
      await file.close()
    },
    abort: (reason) => file.abort(reason),
  })
}
