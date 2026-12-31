import type { MediaType } from './media-type'

const word = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))

/** Bytes of a colour table, from the flags of whatever it belongs to. */
const table = (flags: number) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0)

/** Goes from block to block of a GIF until there is a second picture. */
function isMovingGif(bytes: Uint8Array): boolean {
  let at = 13 + table(bytes[10])
  let pictures = 0
  while (at < bytes.length) {
    const kind = bytes[at]
    // A picture has its size, perhaps colours of its own, and a byte ahead of its data. An extension has its label.
    if (kind === 0x2c) {
      if (++pictures > 1) return true
      at += 11 + table(bytes[at + 9])
    } else if (kind === 0x21) at += 2
    else return false
    while (bytes[at]) at += bytes[at] + 1
    at++
  }
  return false
}

/** Whether a picture file holds more than one, as animations do. Only the first of them can be shown. */
export async function isMoving(blob: Blob, { ext }: MediaType): Promise<boolean> {
  if (ext === 'gif') return isMovingGif(new Uint8Array(await blob.arrayBuffer()))
  const head = new Uint8Array(await blob.slice(0, 4096).arrayBuffer())
  if (ext === 'webp') return word(head, 12) === 'VP8X' && !!(head[20] & 2)
  if (ext === 'avif') return word(head, 8) === 'avis'
  // The chunk that announces an animated PNG comes before its picture.
  return ext === 'png' && head.some((_, i) => word(head, i) === 'acTL')
}
