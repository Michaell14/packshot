import { closeSync, openSync, readSync } from 'node:fs'

/** Width in pixels of a WebP file, from its header, so that a page never promises more pixels than a file has. */
export function widthOf(file: URL): number {
  const head = Buffer.alloc(30)
  const handle = openSync(file, 'r')
  readSync(handle, head, 0, 30, 0)
  closeSync(handle)
  const kind = head.toString('latin1', 12, 16)
  if (kind === 'VP8X') return 1 + head.readUIntLE(24, 3)
  if (kind === 'VP8L') return 1 + (head.readUInt32LE(21) & 0x3fff)
  if (kind === 'VP8 ') return head.readUInt16LE(26) & 0x3fff
  throw new Error(`${file.pathname} is not a WebP file`)
}
