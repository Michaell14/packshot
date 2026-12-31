import {
  type PreviewInput,
  type Project,
  type Shot,
  exportTitle,
  finished,
  formatNote,
  segments,
  targetShot,
  totalDuration,
} from '@packshot/core'
import type { Engine, View } from '@/engine'
import {
  type Bitrate,
  type ExportResult,
  type OnProgress,
  type StillFormat,
  type VideoFormat,
  exportStill,
  exportVideo,
} from '@/engine/export'
import { useEditor } from '@/store/store'
import { otherShapes } from '../export/plan'
import { IMAGE_SAMPLES } from '../export/settings'
import { inFormat } from '../formats'

/** Pictures and films for the AI tool. The canvas of the person never changes while these render. */

interface Moment {
  view: View
  /** "Shot 2 "Macro" at 1.5 s" */
  label: string
  shot: Shot
  /** Says so when the time asked for is past the end. */
  late: string
}

/** The moment asked for, or what the person is looking at. */
function momentOf(project: Project, { shot: ref, time }: PreviewInput): Moment {
  const { shotId, time: playhead } = useEditor.getState()
  const at = (shot: Shot, t: number) =>
    `Shot ${project.shots.indexOf(shot) + 1} "${shot.name}" at ${Number(t.toFixed(2))} s`
  const lateFor = (what: string, end: number) =>
    time !== undefined && time > end + 0.005 ? ` ${what} ends at ${Number(end.toFixed(2))} s, so this is its last picture.` : ''
  if (ref !== undefined) {
    const shot = targetShot(project, { shot: ref }, { shotId })
    const t = Math.min(time ?? 0, shot.duration)
    return { view: { shotId: shot.id, time: t }, label: at(shot, t), shot, late: lateFor('The shot', shot.duration) }
  }
  const end = totalDuration(project)
  const t = Math.min(time ?? playhead, end)
  const { shot, start } = segments(project.shots).findLast((s) => s.start <= t)!
  return { view: { time: t }, label: at(shot, t - start), shot, late: lateFor('The film', end) }
}

const sizeFor = ({ canvas }: Project, width = canvas.width) => ({
  width,
  height: Math.max(1, Math.round((width * canvas.height) / canvas.width)),
})

/** The project laid out for another ratio, "9:16" or "9:16 whole", or as it is. The one in the editor does not change. */
function inRatio(project: Project, ratio = ''): Promise<Project> | Project {
  const [name, as] = ratio.split(' ')
  const { width, height } = otherShapes(project.canvas).find((s) => s.name === name) ?? project.canvas
  const crop = as === 'closer' || as === 'whole' ? as : undefined
  return crop || width !== project.canvas.width || height !== project.canvas.height
    ? inFormat(project, { width, height }, crop)
    : project
}

export interface Rendered {
  file: File
  summary: string
}

/** What the layout for another ratio could not keep apart, in the shots that are shown. */
const ratioNote = (project: Project, ratio = '', shots?: Shot[]) =>
  formatNote(useEditor.getState().project, project, { shots: shots?.map((s) => s.id), asked: ratio.includes(' ') })

function finish({ blob, name, mime, width, height }: ExportResult, summary: string, notes = ''): Rendered {
  if (!blob) throw new Error('The export produced no file.')
  return { file: new File([blob], name, { type: mime }), summary: `${summary}, ${width} x ${height}.${notes}` }
}

/** Enough samples to judge light and focus without waiting. */
const PREVIEW_SAMPLES = 24
/** Enough to see where things are. */
const QUICK_SAMPLES = 8
/** Pixels along the longer side, so that a picture for a store page is no larger to look at than a wide one. */
const PREVIEW_SIZE = 960

const previewWidth = ({ canvas: { width, height } }: Project) =>
  Math.max(1, Math.round((PREVIEW_SIZE * width) / Math.max(width, height)))

export async function renderPreview(
  engine: Engine,
  input: PreviewInput,
  signal: AbortSignal,
  onProgress: OnProgress,
): Promise<Rendered> {
  const project = await inRatio(useEditor.getState().project, input.ratio)
  const { view, label, shot, late } = momentOf(project, input)
  // The person can go on working while this renders.
  const notes = late + ratioNote(project, input.ratio, [shot])
  const result = await exportStill(
    engine,
    project,
    {
      view,
      ...sizeFor(project, input.width ?? previewWidth(project)),
      format: shot.background.type === 'transparent' ? 'png' : 'jpeg',
      quality: 0.9,
      samples: input.quick ? QUICK_SAMPLES : PREVIEW_SAMPLES,
      name: 'preview',
    },
    signal,
    onProgress,
  )
  return finish(result, label, notes)
}

type Quality = 'draft' | 'high' | 'best'

/** Pictures averaged into one still. The same steps as in the export dialog. */
const STILL = { draft: IMAGE_SAMPLES.draft, high: IMAGE_SAMPLES.high, best: IMAGE_SAMPLES.ultra }

/** One sample stands for no motion blur, which takes a quarter of the time. */
const FILM: Record<Quality, { samples: number; bitrate: Bitrate }> = {
  draft: { samples: 1, bitrate: 'compact' },
  high: { samples: 16, bitrate: 'high' },
  best: { samples: 32, bitrate: 'master' },
}

export interface ImageInput extends PreviewInput {
  format?: StillFormat
  quality?: Quality
  transparent?: boolean
}

export async function renderImage(
  engine: Engine,
  input: ImageInput,
  signal: AbortSignal,
  onProgress: OnProgress,
): Promise<Rendered> {
  const project = await inRatio(useEditor.getState().project, input.ratio)
  const { view, label, shot, late } = momentOf(project, input)
  const { format = 'png', quality = 'high', transparent } = input
  const name = exportTitle(project, 'image')
  const options = { view, ...sizeFor(project, input.width), format, samples: STILL[quality], transparent, name }
  const notes = late + ratioNote(project, input.ratio, [shot])
  const result = await exportStill(engine, project, options, signal, onProgress)
  return finish(result, label, notes)
}

export interface VideoInput {
  format?: VideoFormat
  quality?: Quality
  ratio?: string
  width?: number
  fps?: number
  transparent?: boolean
  sound?: boolean
}

export async function renderVideo(
  engine: Engine,
  { format = 'mp4', quality = 'high', ratio, width, fps, transparent, sound }: VideoInput,
  signal: AbortSignal,
  onProgress: OnProgress,
): Promise<Rendered> {
  if (transparent && format === 'mp4') throw new Error('MP4 has no transparency. Use a path that ends in .webm, or .zip for PNGs.')
  const project = await inRatio(useEditor.getState().project, ratio)
  const size = sizeFor(project, width)
  const name = exportTitle(project, 'video')
  const options = { ...size, ...FILM[quality], format, fps: fps ?? project.canvas.fps, transparent, sound, name }
  const notes = ratioNote(project, ratio)
  // As many a second as a GIF is written with.
  const film = finished(project, format === 'gif' ? Math.min(50, options.fps) : options.fps)
  const result = await exportVideo(engine, film, options, signal, onProgress)
  const draft = quality === 'draft' ? ', a draft without motion blur' : ''
  return finish(result, `${Number(totalDuration(project).toFixed(2))} s of ${format.toUpperCase()}${draft}`, notes)
}
