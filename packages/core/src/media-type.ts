import type { Asset } from './schema'

export interface MediaType {
  kind: Asset['kind']
  mime: string
  ext: string
}

const type = (kind: MediaType['kind'], mime: string, ext: string): MediaType => ({ kind, mime, ext })

const PNG = type('image', 'image/png', 'png')
const JPEG = type('image', 'image/jpeg', 'jpg')
const GIF = type('image', 'image/gif', 'gif')
const WEBP = type('image', 'image/webp', 'webp')
const AVIF = type('image', 'image/avif', 'avif')
const HEIC = type('image', 'image/heic', 'heic')
const SVG = type('image', 'image/svg+xml', 'svg')
const MP4 = type('video', 'video/mp4', 'mp4')
const MOV = type('video', 'video/quicktime', 'mov')
const WEBM = type('video', 'video/webm', 'webm')
const M4A = type('audio', 'audio/mp4', 'm4a')
const MP3 = type('audio', 'audio/mpeg', 'mp3')
const WAV = type('audio', 'audio/wav', 'wav')
const OGG = type('audio', 'audio/ogg', 'ogg')
const FLAC = type('audio', 'audio/flac', 'flac')
const AAC = type('audio', 'audio/aac', 'aac')
const TTF = type('font', 'font/ttf', 'ttf')
const OTF = type('font', 'font/otf', 'otf')
const WOFF = type('font', 'font/woff', 'woff')
const WOFF2 = type('font', 'font/woff2', 'woff2')

/** Bytes `sniff` looks at. Enough to get past the comments drawing apps put at the top of an SVG. */
export const MEDIA_HEAD = 4096

const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))

/** Brands of the ISO container shared by MP4, QuickTime, AVIF and HEIC. The main one comes first. */
function isoType(brands: string): MediaType {
  const brand = brands.slice(0, 4)
  if (/^avi[fs]/.test(brand) || (/^m[is]f1/.test(brand) && brands.includes('avif'))) return AVIF
  if (/^(hei[cxms]|hev[cxms]|mif1|msf1)/.test(brand)) return HEIC
  if (/^M4[AB]/.test(brand)) return M4A
  return brand === 'qt  ' ? MOV : MP4
}

/**
 * Tells what a file is from its first bytes. Names and declared types are
 * never trusted: they are often wrong, and in a file from a stranger they may
 * be wrong on purpose.
 */
export function sniff(bytes: Uint8Array): MediaType | null {
  const starts = (...head: number[]) => head.every((b, i) => bytes[i] === b)
  if (starts(0x89, 0x50, 0x4e, 0x47)) return PNG
  if (starts(0xff, 0xd8, 0xff)) return JPEG
  if (ascii(bytes, 0, 4) === 'GIF8') return GIF
  if (ascii(bytes, 0, 4) === 'RIFF') {
    const form = ascii(bytes, 8, 12)
    return form === 'WEBP' ? WEBP : form === 'WAVE' ? WAV : null
  }
  if (ascii(bytes, 4, 8) === 'ftyp') return isoType(ascii(bytes, 8, 64))
  // QuickTime files from before `ftyp` existed.
  if (/^(moov|mdat|wide|free)$/.test(ascii(bytes, 4, 8))) return MOV
  if (starts(0x1a, 0x45, 0xdf, 0xa3)) return WEBM
  // After the containers above, which start with a length that may look the same.
  if (starts(0x00, 0x01, 0x00, 0x00) || ascii(bytes, 0, 4) === 'true') return TTF
  if (ascii(bytes, 0, 4) === 'OTTO') return OTF
  if (ascii(bytes, 0, 4) === 'wOFF') return WOFF
  if (ascii(bytes, 0, 4) === 'wOF2') return WOFF2
  if (ascii(bytes, 0, 4) === 'OggS') return OGG
  if (ascii(bytes, 0, 4) === 'fLaC') return FLAC
  if (ascii(bytes, 0, 3) === 'ID3') return MP3
  if (bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0) return AAC
  // Layer III only. UTF-16 text starts like Layer I.
  if (bytes[0] === 0xff && (bytes[1] & 0xe6) === 0xe2) return MP3
  // Two plain searches. A single pattern for all that may precede the root backtracks without end on hostile input.
  const text = ascii(bytes, 0, MEDIA_HEAD).replace(/^\xef\xbb\xbf/, '').trimStart()
  return /^(<\?xml|<!--|<!doctype svg|<svg)/i.test(text) && /<svg[\s>]/i.test(text) ? SVG : null
}
