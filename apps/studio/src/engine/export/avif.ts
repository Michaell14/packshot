import { ExportError } from './error'
import type { Pixels } from './pixels'

/**
 * AVIF without a library: one AV1 keyframe from the browser's own video
 * encoder, wrapped in the image container. Colour is kept at full resolution
 * (4:4:4), which matters for interface text.
 */

const FULL = 'av01.1.31H.08'
const HALF = 'av01.0.31H.08'

const settings = (codec: string, width: number, height: number): VideoEncoderConfig => ({
  codec,
  width,
  height,
  framerate: 1,
  bitrateMode: 'quantizer',
  latencyMode: 'quality',
})

/** Chromium makes room for a whole picture as soon as it is asked for one, and above 170 million pixels that ends the tab. */
const MOST_PIXELS = 160e6

const heard = new Map<string, Promise<boolean>>()

/**
 * Whether the encoder does what the quality asks for. Firefox accepts the
 * setting and then ignores it: every file comes out equally coarse. Two small
 * pictures of noise tell, once per visit.
 */
function listens(codec: string): Promise<boolean> {
  const side = 64
  const noise = Uint8Array.from({ length: side * side * 3 }, (_, i) => (i * i * 31) % 251)
  const size = async (quantizer: number) => (await encodePlanes(noise, codec, side, side, quantizer)).length
  const answer =
    heard.get(codec) ??
    Promise.all([size(4), size(60)]).then(
      ([fine, coarse]) => fine > coarse * 1.5,
      // Some encoders refuse pictures this small, which says nothing about others.
      () => true,
    )
  heard.set(codec, answer)
  return answer
}

async function pickCodec(width: number, height: number): Promise<string | null> {
  if (typeof VideoEncoder === 'undefined' || width * height > MOST_PIXELS) return null
  for (const codec of [FULL, HALF]) {
    const { supported } = await VideoEncoder.isConfigSupported(settings(codec, width, height)).catch(() => ({
      supported: false,
    }))
    if (supported && (await listens(codec))) return codec
  }
  return null
}

export const canEncodeAvif = async (width: number, height: number) => !!(await pickCodec(width, height))

/**
 * Full-range BT.601 planes, the usual choice for sRGB in AVIF. The array rounds
 * and clamps: pure red and blue come out one above the largest byte.
 */
export function toYuv({ width, height, data }: Pixels, half: boolean): Uint8ClampedArray {
  const count = width * height
  const cw = half ? Math.ceil(width / 2) : width
  const ch = half ? Math.ceil(height / 2) : height
  const step = half ? 2 : 1
  const out = new Uint8ClampedArray(count + cw * ch * 2)
  for (let i = 0, o = 0; i < count; i++, o += 4) {
    out[i] = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]
  }
  let u = count
  let v = count + cw * ch
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      let r = 0
      let g = 0
      let b = 0
      let n = 0
      for (let j = y; j < Math.min(height, y + step); j++) {
        for (let i = x; i < Math.min(width, x + step); i++, n++) {
          const o = (j * width + i) * 4
          r += data[o]
          g += data[o + 1]
          b += data[o + 2]
        }
      }
      out[u++] = (-0.168736 * r - 0.331264 * g + 0.5 * b) / n + 128
      out[v++] = (0.5 * r - 0.418688 * g - 0.081312 * b) / n + 128
    }
  }
  return out
}

function alphaPlanes({ width, height, data }: Pixels): Uint8Array {
  const count = width * height
  const out = new Uint8Array(count + Math.ceil(width / 2) * Math.ceil(height / 2) * 2).fill(128, count)
  for (let i = 0; i < count; i++) out[i] = data[i * 4 + 3]
  return out
}

function encodePlanes(planes: Uint8Array | Uint8ClampedArray, codec: string, width: number, height: number, quantizer: number) {
  return new Promise<Uint8Array>((ok, fail) => {
    const encoder = new VideoEncoder({
      output(packet) {
        const data = new Uint8Array(packet.byteLength)
        packet.copyTo(data)
        ok(data)
      },
      error: fail,
    })
    encoder.configure(settings(codec, width, height))
    const frame = new VideoFrame(planes as Uint8Array<ArrayBuffer> | Uint8ClampedArray<ArrayBuffer>, {
      format: codec === FULL ? 'I444' : 'I420',
      codedWidth: width,
      codedHeight: height,
      timestamp: 0,
      colorSpace: { primaries: 'bt709', transfer: 'iec61966-2-1', matrix: 'smpte170m', fullRange: true },
    })
    encoder.encode(frame, { keyFrame: true, av1: { quantizer } })
    frame.close()
    encoder.flush().then(() => encoder.close(), fail)
  })
}

/* -------------------------------------------------------------- container */

const u8 = (...v: number[]) => v
const u16 = (v: number) => [(v >> 8) & 255, v & 255]
const u32 = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]
const text = (s: string) => [...s].map((c) => c.charCodeAt(0))
const box = (type: string, ...parts: number[][]): number[] => {
  const body = parts.flat()
  return [...u32(body.length + 8), ...text(type), ...body]
}
const fullBox = (type: string, version: number, flags: number, ...parts: number[][]) =>
  box(type, u32((version << 24) | flags), ...parts)

/** Splits the leading units off a packet: drops the frame delimiter, finds the sequence header. */
function readSequence(packet: Uint8Array): { header: Uint8Array; image: Uint8Array } {
  let at = 0
  let start = 0
  while (at < packet.length) {
    const type = (packet[at] >> 3) & 15
    let size = 0
    let n = at + 1
    for (let shift = 0; ; shift += 7) {
      const b = packet[n++]
      size |= (b & 127) << shift
      if (!(b & 128)) break
    }
    if (type === 1) return { header: packet.subarray(at, n + size), image: packet.subarray(start) }
    at = n + size
    if (type === 2) start = at
  }
  throw new ExportError('This browser cannot save AVIF')
}

/** Decoder settings, as stated by the stream itself. */
function av1Config(header: Uint8Array, full: boolean): number[] {
  const bits = header.subarray(2)
  const profile = bits[0] >> 5
  // Level and tier follow 24 bits of fixed fields in the headers encoders write for video.
  const level = bits[3] >> 3
  const tier = level > 7 ? (bits[3] >> 2) & 1 : 0
  return [0x81, (profile << 5) | level, (tier << 7) | (full ? 0 : 0b1100), 0, ...header]
}

export async function encodeAvif(pixels: Pixels, quality: number): Promise<Blob> {
  const { width, height, opaque } = pixels
  const codec = await pickCodec(width, height)
  if (!codec) throw new ExportError('This browser cannot save AVIF')
  const quantizer = Math.round(Math.min(63, Math.max(0, (1 - quality) * 100)))
  const color = readSequence(await encodePlanes(toYuv(pixels, codec === HALF), codec, width, height, quantizer))
  const alpha = opaque
    ? null
    : readSequence(await encodePlanes(alphaPlanes(pixels), HALF, width, height, Math.round(quantizer / 2)))
  const items = [color, ...(alpha ? [alpha] : [])]

  const properties = [
    fullBox('ispe', 0, 0, u32(width), u32(height)),
    fullBox('pixi', 0, 0, u8(3, 8, 8, 8)),
    box('av1C', av1Config(color.header, codec === FULL)),
    box('colr', text('nclx'), u16(1), u16(13), u16(6), u8(0x80)),
    ...(alpha
      ? [
          box('av1C', av1Config(alpha.header, false)),
          fullBox('auxC', 0, 0, text('urn:mpeg:mpegB:cicp:systems:auxiliary:alpha\0')),
          fullBox('pixi', 0, 0, u8(1, 8)),
        ]
      : []),
  ]
  // Property numbers per item. The high bit marks those a reader must understand.
  const links = [[1, 2, 0x83, 4], ...(alpha ? [[1, 7, 0x85, 6]] : [])]

  const meta = (offset: number) => {
    let at = offset
    return fullBox(
      'meta',
      0,
      0,
      fullBox('hdlr', 0, 0, u32(0), text('pict'), u32(0), u32(0), u32(0), u8(0)),
      fullBox('pitm', 0, 0, u16(1)),
      fullBox(
        'iloc',
        0,
        0,
        u8(0x44, 0),
        u16(items.length),
        ...items.map(({ image }, i) => {
          const entry = [...u16(i + 1), ...u16(0), ...u16(1), ...u32(at), ...u32(image.length)]
          at += image.length
          return entry
        }),
      ),
      fullBox(
        'iinf',
        0,
        0,
        u16(items.length),
        ...items.map((_, i) => fullBox('infe', 2, i, u16(i + 1), u16(0), text('av01'), u8(0))),
      ),
      ...(alpha ? [fullBox('iref', 0, 0, box('auxl', u16(2), u16(1), u16(1)))] : []),
      box(
        'iprp',
        box('ipco', ...properties),
        fullBox('ipma', 0, 0, u32(links.length), ...links.map((l, i) => [...u16(i + 1), l.length, ...l])),
      ),
    )
  }
  const type = box('ftyp', text('avif'), u32(0), text('avifmif1miaf'), text(codec === FULL ? 'MA1A' : 'MA1B'))
  const size = items.reduce((n, { image }) => n + image.length, 0)
  const offset = type.length + meta(0).length + 8
  const head = new Uint8Array([...type, ...meta(offset), ...u32(size + 8), ...text('mdat')])
  return new Blob([head, ...items.map(({ image }) => image as Uint8Array<ArrayBuffer>)], { type: 'image/avif' })
}
