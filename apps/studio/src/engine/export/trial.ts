import type { Project } from '@packshot/core'
import type { Engine, View } from '../engine'
import { capture, type Pixels, SHARP } from './pixels'
import { shotsAt, takeOver, withoutBackdrop } from './session'
import type { StillFormat, VideoFormat } from './types'

/** Measured speed of this computer with this picture, in milliseconds. */
export interface Speed {
  /** Per sample, whatever the size. */
  base: number
  /** Per sample and megapixel. */
  perPixel: number
}

export interface TrialOptions {
  view: View
  width: number
  height: number
  /** Longest side of the preview. */
  edge: number
  transparent?: boolean
}

/** Milliseconds to spend on polishing the preview, and again on timing a large frame. */
const PATIENCE = 1200
const TRIAL_PIXELS = 2e6

const mega = (width: number, height: number) => (width * height) / 1e6

/**
 * Draws a small version of an export, first quickly and then properly, and
 * times it. A larger trial frame then tells how cost grows with size.
 */
export async function runTrial(
  engine: Engine,
  project: Project,
  { view, width, height, edge, transparent }: TrialOptions,
  signal: AbortSignal,
  onPicture: (pixels: Pixels) => void,
): Promise<Speed> {
  const scene = transparent ? withoutBackdrop(project) : project
  const sized = (k: number) => ({ width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) })

  /** Renders at a scale. The first of two runs pays for everything that is only set up once. */
  const shoot = (k: number, runs: number[]) => {
    const size = sized(k)
    return takeOver(engine, { ...size, project: scene, canvas: false }, signal, async () => {
      await engine.prepare(shotsAt(scene, view), true, signal)
      let pixels!: Pixels
      let perSample = 0
      for (const samples of runs) {
        const start = performance.now()
        const count = perSample ? Math.min(samples, Math.max(4, Math.round(PATIENCE / perSample))) : samples
        pixels = await capture(engine, view, size.width, size.height, { samples: count, signal })
        perSample = (performance.now() - start) / count
        if (samples === 1) onPicture(pixels)
      }
      return { pixels, perSample, at: mega(size.width, size.height) }
    })
  }

  const small = await shoot(Math.min(1, edge / Math.max(width, height)), [1, 32])
  onPicture(small.pixels)
  const flat = { base: 0, perPixel: small.perSample / small.at }
  const k = Math.min(1, Math.sqrt(TRIAL_PIXELS / (width * height)))
  const target = mega(width * k, height * k)
  // Not worth the wait when it would be about the same size or take very long.
  if (target < small.at * 1.5 || flat.perPixel * target * 6 > PATIENCE * 2) return flat
  const large = await shoot(k, [2, 4])
  const perPixel = Math.max(0, (large.perSample - small.perSample) / (large.at - small.at))
  return { base: Math.max(0, large.perSample - perPixel * large.at), perPixel }
}

/** A small picture of a moment, only to see how it looks. Nothing is timed. */
export function glance(
  engine: Engine,
  project: Project,
  { view, width, height, transparent }: Omit<TrialOptions, 'edge'>,
  signal: AbortSignal,
): Promise<Pixels> {
  const scene = transparent ? withoutBackdrop(project) : project
  return takeOver(engine, { width, height, project: scene, canvas: false }, signal, async () => {
    await engine.prepare(shotsAt(scene, view), true, signal)
    return capture(engine, view, width, height, { samples: 12, signal })
  })
}

/** Milliseconds to compress a megapixel. */
const PACK = { png: 90, jpeg: 12, webp: 60, avif: 400 } satisfies Record<StillFormat, number>
const PACK_FRAME = { mp4: 6, webm: 15, gif: 90, png: 40 } satisfies Record<VideoFormat, number>
/** Setting up an export and closing the file. */
const SETUP = 400

const render = ({ base, perPixel }: Speed, mp: number, samples: number) =>
  // Large frames come in tiles that overlap.
  samples * (base + perPixel * mp) * (mp > 9 ? 1.15 : 1)

/** Seconds a still will take. */
export const stillTime = (speed: Speed, width: number, height: number, samples: number, format: StillFormat) =>
  (SETUP + render(speed, mega(width, height), samples) + PACK[format] * mega(width, height)) / 1000

/** Seconds a film will take. One sample stands for no motion blur. */
export const filmTime = (
  speed: Speed,
  width: number,
  height: number,
  samples: number,
  frames: number,
  format: VideoFormat,
) => (SETUP + frames * (render(speed, mega(width, height), Math.max(SHARP, samples)) + PACK_FRAME[format] * mega(width, height))) / 1000

/** Larger pictures have more smooth area per pixel, so files grow more slowly than sizes. */
export const grown = (bytes: number, from: { width: number; height: number }, width: number, height: number) =>
  bytes * ((width * height) / (from.width * from.height)) ** 0.85

/** Bytes of a still, judged by compressing its preview. */
export async function stillBytes(
  preview: Pixels,
  width: number,
  height: number,
  format: StillFormat,
  quality: number,
): Promise<number> {
  const { encodeImage } = await import('./image')
  return grown((await encodeImage(preview, format, quality)).size, preview, width, height)
}

/** Bytes per frame of a GIF or PNG sequence, judged by compressing the preview. */
export async function frameBytes(preview: Pixels, width: number, height: number, format: 'gif' | 'png') {
  if (format === 'png') return stillBytes(preview, width, height, 'png', 1)
  const { GifWriter } = await import('./gif')
  const frame = new GifWriter(preview.width, preview.height, 25, !preview.opaque).add(preview.data)
  // Pixels that stand still are not stored again.
  return grown(frame.length * (preview.opaque ? 0.6 : 1), preview, width, height)
}
