import type { Asset } from '@packshot/core'
import { pictureSize } from '@/engine/media/size'
import { hasSound } from '@/engine/media/sound-reader'
import { isWebKit } from '@/engine/media/webkit'
import { glance } from './glance'
import { type MediaType, sniffBlob } from './media-type'
import { isMoving } from './moving-picture'
import { PlainError } from './notices'

/** A file checked, measured and ready to store. */
export type ReadMedia = Pick<
  Asset,
  'kind' | 'mime' | 'width' | 'height' | 'duration' | 'sound' | 'cutout' | 'sides' | 'calm' | 'accent' | 'detail' | 'font'
> & {
  blob: Blob
  /** Share of a long page that is in it, from the top. Left out when that is all of it. */
  kept?: number
  /** It is the first picture of an animation. */
  stopped?: boolean
}

/** Every GPU can hold a texture this large. */
export const SAFE_TEXTURE = 8192

/** Milliseconds a recording may take to answer. Safari on phones sometimes never does, and says nothing either. */
const PATIENCE = 30_000

const loaded = (el: HTMLMediaElement, event: 'loadedmetadata' | 'loadeddata' | 'seeked') =>
  new Promise<void>((ok, fail) => {
    // A browser may put off loading in a tab nobody sees.
    const giveUp = () => (document.hidden ? wait() : fail(new Error(`No ${event} from the recording`)))
    let timer = 0
    const wait = () => (timer = window.setTimeout(giveUp, PATIENCE))
    wait()
    const settle = (done: () => void) => () => {
      clearTimeout(timer)
      done()
    }
    el.addEventListener(event, settle(ok), { once: true })
    el.addEventListener('error', settle(() => fail(el.error)), { once: true })
  })

export async function encode(canvas: HTMLCanvasElement, mime = 'image/png', quality?: number): Promise<Blob> {
  const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, mime, quality))
  if (!blob) throw new Error('The browser could not encode the image')
  return blob
}

export function canvasOf(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return { canvas, ctx: canvas.getContext('2d')! }
}

const damaged = (name: string) =>
  new PlainError(`${name} could not be read. The file may be damaged.`, {
    reason: 'damaged',
    text: (count, names) => `${count} files could not be read and may be damaged: ${names}.`,
  })

/** Pixels in the largest picture that is read at all. It takes four bytes for each before it can be made smaller. */
const MOST_READ = 300e6

/** Pixels iPhones and iPads have memory for in a canvas. Their own photos can be larger. */
const LEAST_CANVAS = 16e6

/** Scale that brings an image within what the GPU can hold. 1 when it already fits. */
function textureScale(width: number, height: number, limit: number): number {
  // A long page may use the full side of a large GPU, but never more pixels than an 8K square.
  const area = Math.sqrt((SAFE_TEXTURE * SAFE_TEXTURE) / (width * height))
  return Math.min(1, limit / Math.max(width, height), area)
}

/** A picture this many times taller than wide is a page captured from top to bottom. No screen has that shape. */
const PAGE = 2.5
/** Columns a page keeps. That is what the sharpest laptop shows it in. */
const SHARP = 2880

/**
 * Size and rows of a picture for the GPU. A page that is too long loses its
 * end, because made smaller as a whole nobody could read it any more. Every
 * other picture is made smaller.
 */
export function textureFit(width: number, height: number, limit: number): { scale: number; rows: number } {
  const whole = textureScale(width, height, limit)
  if (height < width * PAGE) return { scale: whole, rows: height }
  const scale = Math.max(whole, Math.min(1, SHARP / width))
  const most = Math.min(limit, (SAFE_TEXTURE * SAFE_TEXTURE) / (width * scale))
  return { scale, rows: Math.min(height, Math.floor(most / scale)) }
}

async function readImage(blob: Blob, type: MediaType, name: string, limit: number): Promise<ReadMedia> {
  let bitmap: ImageBitmap
  try {
    const claimed = await pictureSize(blob)
    if (claimed.width * claimed.height > MOST_READ)
      throw new PlainError(`${name} is too large to open. Make it smaller than ${MOST_READ / 1e6} megapixels.`)
    bitmap = await createImageBitmap(blob)
  } catch (error) {
    if (error instanceof PlainError) throw error
    throw type.ext === 'heic'
      ? new PlainError(`This browser cannot open HEIC photos. Convert ${name} to JPEG or PNG and add it again.`, {
          reason: 'heic',
          text: (count, names) =>
            `This browser cannot open HEIC photos. Convert these ${count} to JPEG or PNG and add them again: ${names}.`,
        })
      : damaged(name)
  }
  const { width, height } = bitmap
  const { scale, rows } = textureFit(width, height, limit)
  // HEIC only opens in some browsers, so it is converted while one that can is at hand.
  if (scale === 1 && rows === height && type.ext !== 'heic') {
    const looks = glance(bitmap)
    bitmap.close()
    return { kind: 'image', mime: type.mime, width, height, duration: 0, ...looks, blob }
  }
  const mime = type.ext === 'jpg' || type.ext === 'heic' ? 'image/jpeg' : 'image/png'
  const draw = async (k: number) => {
    const { canvas, ctx } = canvasOf(width * k, rows * k)
    if (k < 1) {
      bitmap.close()
      const size = { resizeWidth: canvas.width, resizeHeight: canvas.height, resizeQuality: 'high' } as const
      bitmap = await createImageBitmap(blob, 0, 0, width, rows, size)
    }
    ctx.drawImage(bitmap, 0, 0)
    bitmap.close()
    return { canvas, out: await encode(canvas, mime, 0.95) }
  }
  const { canvas, out } = await draw(scale).catch((error) => {
    const smaller = Math.sqrt(LEAST_CANVAS / (width * rows))
    if (smaller >= scale) throw error
    return draw(smaller)
  })
  const kept = rows < height ? { kept: rows / height } : {}
  return { kind: 'image', mime, width: canvas.width, height: canvas.height, duration: 0, ...glance(canvas), ...kept, blob: out }
}

/** A length as a number of pixels, more or less. Shares of what is around it and sizes of letters say nothing here. */
const LENGTH = /^\s*\+?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?(px|pt|pc|cm|mm|in|q)?\s*$/i

/** The size of an SVG from what its root says, `across` and `down` being those of its `viewBox`. One side gives the other. */
export function svgSize(wide: string | null, high: string | null, across: number, down: number) {
  const [w, h] = [wide, high].map((text) => (LENGTH.test(text ?? '') ? Number.parseFloat(text!) : 0))
  const shape = across > 0 && down > 0 ? across / down : 0
  return {
    width: w || (shape && (h ? h * shape : across)) || 1024,
    height: h || (shape && (w ? w / shape : down)) || 1024,
  }
}

/** Reads the size of an SVG and writes it on the root: without one, some browsers draw nothing. */
async function readSvg(blob: Blob, name: string): Promise<ReadMedia> {
  const doc = new DOMParser().parseFromString(await blob.text(), 'image/svg+xml')
  const svg = doc.documentElement
  if (svg.localName !== 'svg') throw damaged(name)
  const [, , across, down] = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  const { width, height } = svgSize(svg.getAttribute('width'), svg.getAttribute('height'), across, down)
  if (!svg.hasAttribute('viewBox')) svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
  svg.setAttribute('width', String(width))
  svg.setAttribute('height', String(height))
  const out = new Blob([new XMLSerializer().serializeToString(doc)], { type: 'image/svg+xml' })
  return { kind: 'image', mime: 'image/svg+xml', width, height, duration: 0, cutout: true, blob: out }
}

async function measure(blob: Blob): Promise<{ width: number; height: number; duration: number }> {
  const video = document.createElement('video')
  const url = URL.createObjectURL(blob)
  try {
    video.preload = 'metadata'
    video.muted = true
    video.src = url
    await loaded(video, 'loadedmetadata')
    return { width: video.videoWidth, height: video.videoHeight, duration: video.duration }
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
}

async function readTimed(blob: Blob, type: MediaType, name: string): Promise<ReadMedia> {
  try {
    let size = await measure(blob)
    if (!Number.isFinite(size.duration) || size.duration === 0) {
      // Browser recordings are written without a length, which also makes them impossible to seek.
      const { rewrite } = await import('./rewrite-video')
      blob = await rewrite(blob)
      size = await measure(blob)
    }
    const kind = size.width ? 'video' : 'audio'
    const sound = kind === 'video' ? await hasSound(blob) : undefined
    const mime = kind === type.kind ? type.mime : type.mime.replace('video/', 'audio/')
    return { ...size, ...(sound !== undefined && { sound }), kind, mime, blob }
  } catch {
    const way = type.kind === 'audio' ? 'as MP3' : 'as MP4 (H.264)'
    throw new PlainError(`This browser cannot play ${name}. Export it ${way} and add it again.`, {
      reason: `play ${type.kind}`,
      text: (count, names) => `This browser cannot play ${count} of these files. Export them ${way} and add them again: ${names}.`,
    })
  }
}

/** Checks a file, reads its size and prepares it for the renderer. Throws a `PlainError` when it cannot be used. */
export async function readMedia(file: Blob, name: string, limit = SAFE_TEXTURE): Promise<ReadMedia> {
  const type = await sniffBlob(file)
  if (!type)
    throw new PlainError(`${name} is not an image, video, audio or font file Packshot can read.`, {
      reason: 'type',
      text: (count, names) => `${count} files are not images, videos, sounds or fonts Packshot can read: ${names}.`,
    })
  // The type a file claims to have decides how browsers treat it, so replace it with the real one.
  const blob = file.slice(0, file.size, type.mime)
  if (type.ext === 'svg') return readSvg(blob, name)
  if (type.kind === 'font') return (await import('./read-font')).readFont(blob, type, name)
  if (type.kind !== 'image') return readTimed(blob, type, name)
  const [picture, stopped] = [await readImage(blob, type, name, limit), await isMoving(blob, type)]
  return stopped ? { ...picture, stopped } : picture
}

/** Safari on phones loads no more than the length of a recording until it is told to. */
export function loadPicture(video: HTMLVideoElement) {
  if (isWebKit()) video.load()
}

/** A still from a video, scaled to fit `side`. */
export async function videoFrame(url: string, at: number, side: number): Promise<HTMLCanvasElement> {
  const video = document.createElement('video')
  try {
    video.crossOrigin = 'anonymous'
    video.muted = true
    video.preload = 'auto'
    video.src = url
    loadPicture(video)
    await loaded(video, 'loadeddata')
    const seeked = loaded(video, 'seeked')
    video.currentTime = Math.min(at, (video.duration || 0) / 2)
    await seeked
    const k = Math.min(1, side / Math.max(video.videoWidth, video.videoHeight))
    const { canvas, ctx } = canvasOf(video.videoWidth * k, video.videoHeight * k)
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    return canvas
  } finally {
    video.removeAttribute('src')
    video.load()
  }
}
