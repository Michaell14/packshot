import { locate, type Project } from '@packshot/core'
import type { Engine, View } from '../engine'
import { encodeImage, EXTENSION, MIME } from './image'
import { Eta, stayAwake } from './pacing'
import { capture } from './pixels'
import { fileName, shotsAt, takeOver, withoutBackdrop } from './session'
import { openSink, ZipFile } from './sink'
import type { ExportProgress, ExportResult, OnProgress, StillOptions } from './types'

const SAMPLES = 64
const QUALITY = 0.92

const whole = (v: number) => Math.max(1, Math.round(v))

/**
 * A frame beyond the GPU's largest texture is never complete in one place, so
 * it cannot show two shots at once. It gets the one that dominates.
 */
function single(engine: Engine, project: Project, view: View, size: number): View {
  if ('shotId' in view || size <= engine.maxFrame) return view
  const at = locate(project, view.time)
  if (!at?.to) return view
  const { shot, t } = at.mix > 0.5 ? at.to : at.from
  return { shotId: shot.id, time: t }
}

/** Renders one moment of the project to an image file. */
export async function exportStill(
  engine: Engine,
  project: Project,
  options: StillOptions,
  signal?: AbortSignal,
  onProgress?: OnProgress,
): Promise<ExportResult> {
  const { format, samples = SAMPLES, quality = QUALITY, transparent } = options
  const width = whole(options.width)
  const height = whole(options.height)
  const view = single(engine, project, options.view, Math.max(width, height))
  const scene = transparent ? withoutBackdrop(project) : project
  const eta = new Eta()
  const report = (phase: 'preparing' | 'rendering' | 'finishing', done: number, more: Partial<ExportProgress> = {}) =>
    onProgress?.({ phase, done, frame: 1, frames: 1, remaining: phase === 'rendering' ? eta.update(done) : null, ...more })
  return stayAwake(async () => {
    report('preparing', 0)
    const pixels = await takeOver(engine, { width, height, project: scene, canvas: false }, signal, async () => {
      await engine.prepare(shotsAt(scene, view), true, signal)
      const watch = developing(samples, (k, more) => report('rendering', k * 0.97, more), !!onProgress)
      return capture(engine, view, width, height, { samples, signal, ...watch })
    })
    report('finishing', 0.97)
    const blob = await encodeImage(pixels, format, quality, signal)
    return {
      name: `${fileName(options.name ?? project.name)}.${EXTENSION[format]}`,
      mime: MIME[format],
      bytes: blob.size,
      width,
      height,
      blob,
    }
  })
}

/** Tells how far a still is, with a picture of it each time it got finer. */
function developing(samples: number, report: (k: number, more: Partial<ExportProgress>) => void, watched: boolean) {
  let k = 0
  const tell = (picture?: OffscreenCanvas) =>
    report(k, { exposure: { n: Math.max(1, Math.round(k * samples)), of: samples }, picture })
  return {
    onProgress(done: number) {
      k = done
      tell()
    },
    ...(watched && { onPicture: tell }),
  }
}

/** One picture of a set. */
export interface StillJob extends Pick<StillOptions, 'view' | 'width' | 'height'> {
  project: Project
  /** Where it goes in the zip, without extension. */
  name: string
}

/** A picture of every shot, numbered in their order. */
export function shotStills(project: Project, size: Pick<StillJob, 'width' | 'height'>, folder = ''): StillJob[] {
  const digits = Math.max(2, String(project.shots.length).length)
  return project.shots.map((shot, i) => ({
    ...size,
    project,
    // An animated shot is judged by its middle: the start is often still empty.
    view: { shotId: shot.id, time: Object.keys(shot.tracks).length ? shot.duration / 2 : 0 },
    name: `${folder}${String(i + 1).padStart(digits, '0')} ${fileName(shot.name)}`,
  }))
}

/**
 * Renders a set of pictures and packs them into one zip, ready for an app store listing or a week of posts. `onStill`
 * gets each of them by itself as soon as it is finished, in the order of the jobs.
 */
export async function exportStills(
  engine: Engine,
  jobs: StillJob[],
  options: Omit<StillOptions, 'view' | 'width' | 'height' | 'name'> & { name: string },
  signal?: AbortSignal,
  onProgress?: OnProgress,
  onStill?: (still: ExportResult) => void,
): Promise<ExportResult> {
  const { format, samples = SAMPLES, quality = QUALITY, transparent } = options
  const zip = new ZipFile(await openSink('application/zip'))
  const eta = new Eta()
  const weights = jobs.map((j) => j.width * j.height)
  const total = weights.reduce((a, b) => a + b, 0)
  let before = 0
  return stayAwake(async () => {
    for (const [i, job] of jobs.entries()) {
      const report = (k: number, more: Partial<ExportProgress> = {}) => {
        const done = (before + k * weights[i]) / total
        onProgress?.({ phase: 'rendering', done, frame: i + 1, frames: jobs.length, remaining: eta.update(done), ...more })
      }
      report(0)
      const [width, height] = [whole(job.width), whole(job.height)]
      const view = single(engine, job.project, job.view, Math.max(width, height))
      const scene = transparent ? withoutBackdrop(job.project) : job.project
      const pixels = await takeOver(engine, { width, height, project: scene, canvas: false }, signal, async () => {
        await engine.prepare(shotsAt(scene, view), !i, signal)
        return capture(engine, view, width, height, { samples, signal, ...developing(samples, report, !!onProgress) })
      })
      const blob = await encodeImage(pixels, format, quality, signal)
      const name = `${job.name}.${EXTENSION[format]}`
      await zip.add(name, new Uint8Array(await blob.arrayBuffer()))
      onStill?.({ name: name.replaceAll('/', ' '), mime: MIME[format], bytes: blob.size, width, height, blob })
      before += weights[i]
    }
    const blob = (await zip.close())!
    const [{ width, height }] = jobs
    return { name: `${fileName(options.name)}.zip`, mime: 'application/zip', bytes: blob.size, width, height, blob }
  })
}
