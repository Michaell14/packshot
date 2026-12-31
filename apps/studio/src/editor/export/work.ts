import { type Project, exportTitle, finished, shapeOf } from '@packshot/core'
import {
  Eta,
  type ExportProgress,
  type ExportResult,
  exportStill,
  exportStills,
  exportVideo,
  fileName,
  shotsAt,
  shotStills,
  type StillJob,
} from '@/engine/export'
import { missingNotes } from '@/lib/missing-media'
import { whenEngine } from '@/store/engine'
import { ratioName } from '../studio/sizes'
import { askFolder, askWhere, copyImage, download, newFile } from './files'
import { type FilmPlan, type ImagePlan, type Output, stillName } from './plan'
import type { VideoSettings } from './settings'
import type { Done, Job, Part } from './useJob'
import { projectIn } from './usePreview'

/** What happens between the button and the finished files, step by step. */

type Work = (job: Job) => Promise<Omit<Done, 'at' | 'files'> | void>

const MIME = { mp4: 'video/mp4', webm: 'video/webm', gif: 'image/gif', png: 'application/zip' }

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)

/** "9:16", or the size of a canvas nobody has a name for. */
const ratioOf = ({ canvas }: Project, { shape }: Output) =>
  shape.name || ratioName(shapeOf(canvas)) || `${canvas.width} × ${canvas.height}`

/** "Launch 9x16", or just "Launch" when there is only one. Colons are not for file names. */
function nameFor(project: Project, output: Output, many: boolean, kind: 'image' | 'video') {
  const title = exportTitle(project, kind)
  return fileName(many ? `${title} ${ratioOf(project, output).replace(/ ?[:×] ?/, 'x')}` : title)
}

interface StillOrder {
  project: Project
  time: number
  plan: ImagePlan
  quality: number
  samples: number
  /** The pictures are the launch kit. */
  kit: boolean
  /** Shows the picture as far as it is. `index` says which of several. */
  onPicture(picture: CanvasImageSource, index: number): void
}

/** Passes progress on, and the pictures in it to where they are shown. */
const watched =
  ({ onPicture }: StillOrder, { signal, report }: Job) =>
  (p: ExportProgress) => {
    const index = p.frame - 1
    if (p.picture && !signal.aborted) onPicture(p.picture, index)
    report(p, index)
  }

const optionsFor = ({ plan, quality, samples }: StillOrder) => ({
  format: plan.format,
  quality,
  samples,
  transparent: plan.cut,
})

/** The export waited for files and fonts and asked for them more than once. What is missing now is missing in the file. */
const missingNote = (shots: Project['shots']) => missingNotes(shots).join(' ') || undefined

/** One picture, or a zip of every shot in every format. */
export const makeStills = (order: StillOrder): Work =>
  async (job) => {
    const { signal, begin, add, print } = job
    const { project, time, plan, kit } = order
    const parts = partsOf(order)
    begin(parts)
    const engine = await whenEngine()
    const [{ width, height }] = plan.outputs
    const options = optionsFor(order)
    const report = watched(order, job)
    if (plan.count === 1) {
      const name = stillName(project, time)
      const result = await exportStill(engine, project, { ...options, name, width, height, view: { time } }, signal, report)
      add(result)
      download(result)
      return { note: missingNote(shotsAt(project, { time })) }
    }
    const many = plan.outputs.length > 1
    const jobs: StillJob[] = []
    const prints: ExportResult[] = []
    for (const output of plan.outputs) {
      const size = { width: output.width, height: output.height }
      const own = await projectIn(project, output.shape)
      const name = nameFor(project, output, many, 'image')
      if (plan.all) jobs.push(...shotStills(own, size, many ? `${name}/` : ''))
      else jobs.push({ ...size, project: own, view: { time }, name })
    }
    const title = exportTitle(project, 'image')
    const name = kit ? `${title} launch kit` : title
    const result = await exportStills(engine, jobs, { ...options, name }, signal, report, (still) => {
      prints.push(still)
      print(still)
    })
    add(result)
    download(result)
    return { prints, parts, note: missingNote(plan.all ? project.shots : shotsAt(project, { time })) }
  }

/** What the pictures of an export are, in the order they are made. */
function partsOf({ project, plan }: StillOrder): Part[] {
  if (plan.count === 1) return []
  const many = plan.outputs.length > 1
  return plan.outputs.flatMap((output) => {
    const { width, height, shape } = output
    const part = { width, height, shape: shape.name }
    const ratio = ratioOf(project, output)
    if (!plan.all) return [{ ...part, name: ratio }]
    return project.shots.map((shot) => ({ ...part, name: many ? `${ratio}, ${shot.name}` : shot.name }))
  })
}

export const copyStill = (order: StillOrder): Work =>
  async (job) => {
    const { signal, begin, add } = job
    begin()
    const { project, time, plan } = order
    const [{ width, height }] = plan.outputs
    const report = watched(order, job)
    const options = { ...optionsFor(order), format: 'png' as const, name: stillName(project, time), width, height, view: { time } }
    const made = whenEngine().then((engine) => exportStill(engine, project, options, signal, report))
    // Handed over right away, while the click still counts as permission.
    const copied = await copyImage(made.then((r) => r.blob!)).then(
      () => true,
      () => false,
    )
    add(await made)
    return copied
      ? { copied, note: missingNote(shotsAt(project, { time })) }
      : { unsaved: true, note: 'The browser did not allow copying yet. Press Copy again.' }
  }

interface FilmOrder extends Pick<VideoSettings, 'bitrate'> {
  project: Project
  plan: FilmPlan
  samples: number
  /** Shows a frame while the film is made, at the shape of the film. */
  onPicture(picture: CanvasImageSource, output: Output): void
  /** The first frame of a format, until there is a finished one. */
  glances: ReadonlyMap<string, OffscreenCanvas>
}

/** A film in every format, straight to disk where the browser can. Each is safe as soon as it is finished. */
export const makeFilms = ({ project, plan, bitrate, samples, onPicture, glances }: FilmOrder): Work =>
  async ({ signal, begin, report, add }) => {
    const { format, codec, fps, sound, cut, outputs } = plan
    const many = outputs.length > 1
    const extension = format === 'png' ? 'zip' : format
    const folder = many ? await askFolder() : undefined
    const file = many ? undefined : await askWhere(`${nameFor(project, outputs[0], many, 'video')}.${extension}`, MIME[format])
    if (folder === null || file === null || signal.aborted) return
    begin(outputs.map((o) => ({ name: ratioOf(project, o), shape: o.shape.name, width: o.width, height: o.height })))
    const engine = await whenEngine()
    const eta = new Eta()
    const weights = outputs.map((o) => o.width * o.height)
    for (const [i, output] of outputs.entries()) {
      const { width, height } = output
      const own = await projectIn(project, output.shape)
      const name = nameFor(project, output, many, 'video')
      const target = folder ? await newFile(folder, `${name}.${extension}`) : file
      const show = (picture: CanvasImageSource | undefined) => picture && !signal.aborted && onPicture(picture, output)
      show(glances.get(output.shape.name))
      const progress = (p: ExportProgress) => {
        show(p.picture)
        const done = (sum(weights.slice(0, i)) + weights[i] * p.done) / sum(weights)
        report({ ...p, done, remaining: p.phase === 'rendering' ? eta.update(done) : null }, i)
      }
      const options = { width, height, fps, format, codec, bitrate, samples, sound, transparent: cut, name, file: target }
      const result = await exportVideo(engine, finished(own, fps), options, signal, progress)
      if (!target) download(result)
      // Reading it back from disk is what the person will get.
      add(target ? { ...result, blob: await target.getFile().catch(() => undefined) } : result)
    }
    return { folder: folder?.name, chosen: !!file, note: missingNote(project.shots) }
  }
