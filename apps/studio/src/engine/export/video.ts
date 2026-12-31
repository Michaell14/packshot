import { type Project, segments, totalDuration } from '@packshot/core'
import * as THREE from 'three'
import type { Engine } from '../engine'
import { makesSound } from '../media/sound'
import { makeTarget } from '../pipeline/fullscreen'
import { mixSound } from './audio'
import { type CodedSound, encodeSound } from './coded-sound'
import { audioCodec, writableCodecs } from './codecs'
import { ExportError } from './error'
import { paceOf } from './pace'
import { Eta, Pacer, stayAwake, unlessAborted } from './pacing'
import { type Pixels, readPixels, SHARP, straighten, Thumbnails } from './pixels'
import { fileName, takeOver, withoutBackdrop } from './session'
import { discard } from './sink'
import type { ExportResult, OnProgress, VideoFormat, VideoOptions } from './types'
import { type FilmSpec, type FrameWriter, writeCoded, writeGif, writePngs } from './writers'
import { YuvReader } from './yuv'

const MIME: Record<VideoFormat, string> = {
  mp4: 'video/mp4',
  webm: 'video/webm',
  gif: 'image/gif',
  png: 'application/zip',
}
const EXTENSION: Record<VideoFormat, string> = { mp4: 'mp4', webm: 'webm', gif: 'gif', png: 'zip' }
/** Smooth motion blur without waiting forever. */
const SAMPLES = 16
/** GIF counts in hundredths of a second, and browsers slow down anything faster. */
const GIF_FPS = 50
/** Milliseconds between pictures handed to `onProgress`. */
const PICTURE_EVERY = 250

const even = (v: number) => Math.max(2, Math.round(v / 2) * 2)

/** Encoders of coded films read their planes from one picture of this many times the height. */
const PLANES = 1.5

async function pickCodec({ format, codec }: VideoOptions, { width, height, fps, transparent }: FilmSpec) {
  const works = await writableCodecs(format, width, height, fps, transparent)
  if (!works.length && transparent) {
    throw new ExportError('This browser cannot write a transparent video at this size. A PNG sequence works.')
  }
  if (!works.length) {
    const other = format === 'mp4' ? 'WebM' : 'MP4'
    throw new ExportError(`This browser cannot write ${format.toUpperCase()} at this size. Try ${other} or a smaller size.`)
  }
  return codec && works.includes(codec) ? codec : works[0]
}

/** The sound of `seconds` from `start` on. `loops` when they are a whole film that leads into its beginning. */
async function soundFor(
  engine: Engine,
  project: Project,
  { format, start, seconds, loops }: { format: 'mp4' | 'webm'; start: number; seconds: number; loops: boolean },
  signal: AbortSignal,
): Promise<CodedSound | null> {
  if (!makesSound(project)) return null
  const codec = await audioCodec(format)
  if (!codec) throw new ExportError('This browser cannot write sound. Turn sound off to export the picture.')
  const mix = await unlessAborted(mixSound(project, engine.media.resolve, start, seconds, signal), signal)
  return encodeSound(mix, { codec, format, loops }, signal)
}

/**
 * Renders the timeline, or a range of it, to a film. Every frame is computed
 * for its exact moment, however long that takes. Works in background tabs.
 */
export async function exportVideo(
  engine: Engine,
  project: Project,
  options: VideoOptions,
  signal?: AbortSignal,
  onProgress?: OnProgress,
): Promise<ExportResult> {
  const { format, file, samples = SAMPLES, bitrate = 'high' } = options
  const coded = format === 'mp4' || format === 'webm'
  const width = coded ? even(options.width) : Math.max(1, Math.round(options.width))
  const height = coded ? even(options.height) : Math.max(1, Math.round(options.height))
  const fps = format === 'gif' ? Math.min(GIF_FPS, options.fps) : options.fps
  // Without motion blur the shutter stays closed, and a few samples only smooth the edges.
  const exposure = samples > 1 ? { samples, fps } : { samples: SHARP }
  const longest = Math.max(width, height * (coded ? PLANES : 1))
  if (longest > engine.maxFrame) {
    throw new ExportError(`This computer renders films up to ${engine.maxFrame} pixels a side. Choose a smaller size.`)
  }
  const total = totalDuration(project)
  const [start, end] = options.range ?? [0, total]
  const frames = Math.max(1, Math.round((Math.min(end, total) - start) * fps))
  const empty = project.shots.some((s) => s.background.type === 'transparent')
  const transparent = (empty || !!options.transparent) && format !== 'mp4'
  const scene = options.transparent && transparent ? withoutBackdrop(project) : project
  const base = fileName(options.name ?? project.name)
  // Stops everything that still runs when one part fails.
  const inner = new AbortController()
  const stop = signal ? AbortSignal.any([signal, inner.signal]) : inner.signal
  let writer: FrameWriter | undefined
  // Encoders get their 8 bits from a finer original, so gradients stay smooth.
  const target = makeTarget(width, height, coded ? {} : { type: THREE.UnsignedByteType })
  const yuv = coded ? new YuvReader(engine.renderer, width, height, transparent) : null
  const thumbnails = new Thumbnails(engine.renderer, width, height)

  const report = (phase: 'preparing' | 'rendering' | 'finishing', frame: number, remaining: number | null = null) =>
    onProgress?.({ phase, done: frame / frames, frame: Math.min(frames, frame + 1), frames, remaining })

  const read = async (): Promise<Pixels> => {
    const pixels = await readPixels(engine.renderer, target)
    if (transparent) straighten(pixels.data)
    return { ...pixels, opaque: !transparent }
  }

  const film = async (spec: FilmSpec): Promise<FrameWriter> => {
    if (format === 'gif') return writeGif(spec, read)
    if (format === 'png') return writePngs(spec, base, read, stop)
    const codec = await pickCodec(options, spec)
    const loops = !!project.loop && frames === Math.round(total * fps)
    const part = { format, start, seconds: frames / fps, loops }
    const sound = options.sound === false ? null : await soundFor(engine, project, part, stop)
    return writeCoded({ ...spec, format, codec, bitrate, pace: paceOf(project), start, sound }, (t, d) => yuv!.read(target.texture, t, d))
  }

  const run = async () => {
    report('preparing', 0)
    writer = await film({ width, height, fps, frames, transparent, file })
    const pacer = new Pacer(engine.renderer.getContext() as WebGL2RenderingContext, stop)
    const shots = segments(scene.shots).flatMap((s) => (s.start < end && s.end >= start ? [s.shot] : []))
    await engine.prepare(shots, true, stop)
    const eta = new Eta()
    let pictured = 0
    for (let n = 0; n < frames; n++) {
      // The nudge puts frames that meet a cut on its far side despite rounding.
      const view = { time: start + n / fps + 1e-6 }
      await engine.seek(view)
      for (const _ of engine.render(view, { ...exposure, target })) await pacer.step()
      stop.throwIfAborted()
      const now = performance.now()
      const due = !!onProgress && now - pictured > PICTURE_EVERY
      if (due) pictured = now
      const done = (n + 1) / frames
      const picture = due ? await thumbnails.take(target.texture) : undefined
      onProgress?.({ phase: 'rendering', done, frame: n + 1, frames, remaining: eta.update(done), picture })
      await writer.add(n)
    }
    report('finishing', frames)
    const blob = await writer.finish()
    const bytes = blob ? blob.size : (await file!.getFile()).size
    return { name: file?.name ?? `${base}.${EXTENSION[format]}`, mime: MIME[format], bytes, width, height, blob }
  }

  return stayAwake(async () => {
    try {
      return await takeOver(engine, { width, height, project: scene, canvas: false }, stop, run)
    } catch (err) {
      inner.abort(err)
      if (writer) await writer.cancel()
      else if (file) await discard(file)
      throw err
    } finally {
      // Whoever returns to one of these later would make it anew.
      engine.renderer.setRenderTarget(null)
      target.dispose()
      yuv?.dispose()
      thumbnails.dispose()
    }
  })
}
