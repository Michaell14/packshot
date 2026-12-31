import { encodeAvif } from './avif'
import { ExportError } from './error'
import type { Pixels } from './pixels'
import { encodePng } from './png'
import type { StillFormat } from './types'

export const MIME: Record<StillFormat, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  avif: 'image/avif',
}
export const EXTENSION: Record<StillFormat, string> = { png: 'png', jpeg: 'jpg', webp: 'webp', avif: 'avif' }

let webp: Promise<boolean> | undefined

/** Whether this browser can write WebP. Safari only reads it. */
export const canEncodeWebp = () =>
  (webp ??= (async () => {
    const canvas = new OffscreenCanvas(8, 8)
    canvas.getContext('2d')
    return (await canvas.convertToBlob({ type: MIME.webp })).type === MIME.webp
  })().catch(() => false))

/** Compresses a picture. `quality` applies to every format but PNG. */
export async function encodeImage(
  pixels: Pixels,
  format: StillFormat,
  quality: number,
  signal?: AbortSignal,
): Promise<Blob> {
  if (format === 'png') return encodePng(pixels, signal)
  if (format === 'avif') return encodeAvif(pixels, quality)
  const { width, height, data, opaque } = pixels
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: !opaque })
  if (!ctx) throw new ExportError('This image is too large for the browser. Try PNG or a smaller size.')
  ctx.putImageData(new ImageData(data, width, height), 0, 0)
  if (format === 'jpeg' && !opaque) {
    ctx.globalCompositeOperation = 'destination-over'
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, width, height)
  }
  const blob = await canvas.convertToBlob({ type: MIME[format], quality })
  signal?.throwIfAborted()
  // Browsers answer with PNG when they cannot write a format or a size.
  if (blob.type !== MIME[format]) throw new ExportError(`This browser cannot save ${format.toUpperCase()} at this size`)
  return format === 'jpeg' ? tagJpeg(blob) : blob
}

/** EXIF with one entry, ColorSpace = sRGB. The way cameras tag their files. */
const EXIF_SRGB = [
  0xff, 0xe1, 0, 52, 69, 120, 105, 102, 0, 0, // APP1, "Exif"
  77, 77, 0, 42, 0, 0, 0, 8, // Big-endian TIFF, first directory at 8
  0, 1, 0x87, 0x69, 0, 4, 0, 0, 0, 1, 0, 0, 0, 26, 0, 0, 0, 0, // Points to the EXIF directory at 26
  0, 1, 0xa0, 0x01, 0, 3, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, // ColorSpace, short, 1
]

/** Puts the colour space tag after the JFIF header. */
async function tagJpeg(blob: Blob): Promise<Blob> {
  const head = new DataView(await blob.slice(0, 6).arrayBuffer())
  const at = head.getUint16(2) === 0xffe0 ? 4 + head.getUint16(4) : 2
  return new Blob([blob.slice(0, at), new Uint8Array(EXIF_SRGB), blob.slice(at)], { type: blob.type })
}
