import { breathe } from './pacing'
import type { Pixels } from './pixels'

/**
 * A streaming PNG encoder. Unlike a 2D canvas it has no size limit, keeps
 * transparent pixels exact and says which colour space it is in.
 */

const CRC = new Int32Array(256)
for (let n = 0; n < 256; n++) {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1
  CRC[n] = c
}

function chunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(data.length + 12)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  let c = -1
  const end = data.length + 8
  for (let i = 4; i < end; i++) c = CRC[(c ^ out[i]) & 255] ^ (c >>> 8)
  view.setInt32(end, ~c)
  return out
}

/** Big-endian 32-bit words. */
function words(...values: number[]): Uint8Array {
  const out = new Uint8Array(values.length * 4)
  const view = new DataView(out.buffer)
  for (const [i, v] of values.entries()) view.setUint32(i * 4, v)
  return out
}

const paeth = (a: number, b: number, c: number) => {
  const pa = Math.abs(b - c)
  const pb = Math.abs(a - c)
  const pc = Math.abs(a + b - c - c)
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c
}

/** Predicts each byte from its neighbours with the filter that leaves the least to compress. */
function filterRow(row: Uint8Array, above: Uint8Array, bpp: number, tries: Uint8Array[], out: Uint8Array, at: number) {
  const n = row.length
  const [sub, up, pth] = tries
  let s = 0
  let u = 0
  let p = 0
  for (let i = 0; i < n; i++) {
    const v = row[i]
    const a = i >= bpp ? row[i - bpp] : 0
    const b = above[i]
    const c = i >= bpp ? above[i - bpp] : 0
    const x = (sub[i] = v - a)
    const y = (up[i] = v - b)
    const z = (pth[i] = v - paeth(a, b, c))
    // Bytes wrap around, so 255 is as good as 1.
    s += Math.abs((x << 24) >> 24)
    u += Math.abs((y << 24) >> 24)
    p += Math.abs((z << 24) >> 24)
  }
  const best = p <= s && p <= u ? 2 : u <= s ? 1 : 0
  out[at] = [1, 2, 4][best]
  out.set(tries[best], at + 1)
}

const ROWS = 32

export async function encodePng({ width, height, data, opaque }: Pixels, signal?: AbortSignal): Promise<Blob> {
  const bpp = opaque ? 3 : 4
  const stride = width * bpp
  const parts: Uint8Array<ArrayBuffer>[] = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])]
  const header = new Uint8Array(13)
  header.set(words(width, height))
  header.set([8, opaque ? 2 : 6, 0, 0, 0], 8)
  parts.push(chunk('IHDR', header))
  parts.push(chunk('sRGB', new Uint8Array([0])))
  // For readers that do not know sRGB: its gamma and primaries.
  parts.push(chunk('gAMA', words(45455)))
  parts.push(chunk('cHRM', words(31270, 32900, 64000, 33000, 30000, 60000, 15000, 6000)))

  const deflate = new CompressionStream('deflate')
  const writer = deflate.writable.getWriter()
  const reader = deflate.readable.getReader()
  const packed = (async () => {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return
      parts.push(chunk('IDAT', value))
    }
  })()

  const tries = [0, 1, 2].map(() => new Uint8Array(stride))
  let row = new Uint8Array(stride)
  let above = new Uint8Array(stride)
  try {
    for (let y = 0; y < height; y += ROWS) {
      signal?.throwIfAborted()
      const rows = Math.min(ROWS, height - y)
      const block = new Uint8Array(rows * (stride + 1))
      for (let k = 0; k < rows; k++) {
        const from = (y + k) * width * 4
        if (opaque) {
          for (let i = 0, o = from; i < stride; i += 3, o += 4) {
            row[i] = data[o]
            row[i + 1] = data[o + 1]
            row[i + 2] = data[o + 2]
          }
        } else row.set(data.subarray(from, from + stride))
        filterRow(row, above, bpp, tries, block, k * (stride + 1))
        ;[row, above] = [above, row]
      }
      await writer.ready
      // Errors surface when closing.
      writer.write(block).catch(() => {})
      await breathe()
    }
    await writer.close()
    await packed
  } catch (err) {
    packed.catch(() => {})
    void writer.abort(err).catch(() => {})
    throw err
  }
  parts.push(chunk('IEND', new Uint8Array(0)))
  return new Blob(parts, { type: 'image/png' })
}
