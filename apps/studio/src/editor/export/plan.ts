import {
  type Canvas,
  type Project,
  TEMPLATES,
  exportTitle,
  returning,
  sameShape,
  sampleTexts,
  shapeOf,
  totalDuration,
} from '@packshot/core'
import {
  AUDIO_BITRATE,
  CARRIES,
  type Codec,
  type StillFormat,
  type VideoFormat,
  fileName,
  keepsAlpha,
  type Pace,
  paceOf,
  secondsOf,
  shotsAt,
  videoBitrate,
} from '@/engine/export'
import { makesSound } from '@/engine/media/sound'
import { isExact } from '../studio/sizes'
import { type ImageSettings, type Size, type VideoSettings, imageSize, videoFps, videoSize } from './settings'

/**
 * What an export will be: the choices of a person, bent to what this browser
 * can do. Everything the dialog says about a file comes from here, before a
 * single frame is rendered.
 */

const BANNER = '3:1'

/** Formats people post in besides the one they work in. */
const SHAPES: Shape[] = [
  { name: '16:9', width: 1920, height: 1080 },
  { name: '1:1', width: 1080, height: 1080 },
  { name: '4:5', width: 1080, height: 1350 },
  { name: '9:16', width: 1080, height: 1920 },
  { name: BANNER, width: 1500, height: 500 },
]

export interface Shape extends Size {
  /** "9:16" or "X header", empty for the project's own. */
  name: string
}

/** What a launch needs on one day, at the size each place asks for. */
export const KIT: Shape[] = [
  { name: 'Post', width: 1080, height: 1080 },
  { name: 'Portrait', width: 1080, height: 1350 },
  { name: 'Story', width: 1080, height: 1920 },
  { name: 'Wide', width: 1920, height: 1080 },
  { name: 'Product Hunt', width: 1270, height: 760 },
  { name: 'Link preview', width: 1200, height: 630 },
  { name: 'X header', width: 1500, height: 500 },
  { name: 'LinkedIn cover', width: 1584, height: 396 },
]

/** The other formats, in the pixels feeds show them at, whatever the canvas of the project measures. */
export const otherShapes = (canvas: Canvas): Shape[] =>
  SHAPES.filter((s) => !sameShape(shapeOf(s), shapeOf(canvas)))

/** Those of a film. No place plays one in a banner. */
export const filmShapes = (canvas: Canvas): Shape[] => otherShapes(canvas).filter((s) => s.name !== BANNER)

/** One picture size or film to make. */
export interface Output extends Size {
  shape: Shape
}

const withOthers = (canvas: Canvas, others: Shape[], also: readonly string[]): Shape[] => [
  { name: '', width: canvas.width, height: canvas.height },
  ...others.filter((s) => also.includes(s.name)),
]

const isEmpty = (shots: Project['shots']) => shots.some((s) => s.background.type === 'transparent')

/** Words nobody wrote for this picture, which are easily overlooked in the shots that are not open. */
function sampleNote(shots: Project['shots']): string[] {
  const texts = new Set(sampleTexts(shots, TEMPLATES).map(({ layer }) => layer.text.replace(/\s+/g, ' ').trim()))
  if (!texts.size) return []
  const [first] = texts
  const rest = texts.size - 1
  if (!rest) return [`"${first}" is still sample text.`]
  return [`"${first}" and ${rest} more ${rest > 1 ? 'texts are' : 'text are'} still sample text.`]
}

/* ----------------------------------------------------------------- images */

/** Formats this browser can write. Undefined until it has answered. */
export interface StillSupport {
  avif?: boolean
  webp?: boolean
}

/** Formats of a picture besides the project's own: some of them, or the launch kit instead of all of them. */
export type Also = readonly string[] | 'kit'

export const imageOutputs = (canvas: Canvas, settings: ImageSettings, also: Also): Output[] =>
  also === 'kit'
    ? KIT.map((shape) => ({ shape, width: shape.width, height: shape.height }))
    : withOthers(canvas, otherShapes(canvas), also).map((shape) => ({ shape, ...imageSize(shape, settings, canvas) }))

/** The format that is written: the chosen one, or the closest that works here. */
export function stillFormat(chosen: StillFormat, { avif, webp }: StillSupport): StillFormat {
  if (chosen === 'avif' && avif === false) return webp === false ? 'png' : 'webp'
  return chosen === 'webp' && webp === false ? 'png' : chosen
}

/** A picture of one shot among several says which. */
export function stillName(project: Project, time: number): string {
  const [shot] = shotsAt(project, { time })
  const title = exportTitle(project, 'image')
  const named = project.shots.length > 1 && shot && shot.name !== project.name
  return fileName(named ? `${title} ${shot.name}` : title)
}

export interface ImagePlan {
  format: StillFormat
  outputs: Output[]
  /** Every shot, not only the moment at the playhead. */
  all: boolean
  /** Files that come out. */
  count: number
  /** Leave the backdrop out. */
  cut: boolean
  /** Some of the picture is see-through. */
  clear: boolean
  notes: string[]
}

export function planImage(
  project: Project,
  time: number,
  settings: ImageSettings,
  also: Also,
  support: StillSupport,
): ImagePlan {
  const { canvas, shots } = project
  const format = stillFormat(settings.format, support)
  const outputs = imageOutputs(canvas, { ...settings, format }, also)
  const all = settings.scope === 'all' && shots.length > 1
  const shown = all ? shots : shotsAt(project, { time })
  const empty = isEmpty(shown)
  const cut = format !== 'jpeg' && settings.transparent
  const notes = sampleNote(shown)
  if (format !== settings.format) {
    const size = settings.format === 'avif' ? ' at this size' : ''
    notes.push(`This browser cannot save ${NAMES[settings.format]}${size}, so ${NAMES[format]} is used.`)
  }
  if (empty && format === 'jpeg') notes.push('JPEG has no transparency, so empty areas turn white.')
  const [{ width, height }] = outputs
  if (also !== 'kit' && isExact(canvas) && (width !== canvas.width || height !== canvas.height)) {
    notes.push(`The App Store takes this picture at ${canvas.width} × ${canvas.height} only. Choose 1× for that.`)
  }
  return {
    format,
    outputs,
    all,
    count: outputs.length * (all ? shots.length : 1),
    cut,
    clear: format !== 'jpeg' && (cut || empty),
    notes,
  }
}

/* ------------------------------------------------------------------ films */

/** What this browser can write at the sizes in question. */
export interface FilmSupport {
  mp4: Codec[]
  webm: Codec[]
  /** How sound is stored, null when it cannot be. */
  sound: { mp4: 'aac' | 'opus' | null; webm: 'aac' | 'opus' | null }
}

/** What this computer allows. */
export interface Limits {
  /** Longest side of a picture the GPU holds in one piece. */
  maxFrame: number
  /** Films go straight to disk. */
  toDisk: boolean
}

export const isCoded = (format: VideoFormat): format is 'mp4' | 'webm' => format === 'mp4' || format === 'webm'

export const filmOutputs = (canvas: Canvas, settings: VideoSettings, also: readonly string[]): Output[] =>
  withOthers(canvas, filmShapes(canvas), also).map((shape) => ({ shape, ...videoSize(shape, settings) }))

/** Whether a film would have see-through parts, if its format can store them. */
export const wantsAlpha = (project: Project, settings: VideoSettings) => settings.transparent || isEmpty(project.shots)

export interface FilmPlan {
  format: VideoFormat
  outputs: Output[]
  fps: number
  seconds: number
  frames: number
  codec: Codec
  /** Codecs the format can hold for this film, and those that work here. Undefined while unknown. */
  codecs: readonly Codec[]
  works: Codec[] | undefined
  /** Where the film needs more bits, and where next to none. */
  pace: Pace
  /** Whether there is anything to hear, and whether it goes into the file. */
  hasSound: boolean
  sound: boolean
  cut: boolean
  clear: boolean
  /** It cannot be made. The notes say why and what can. */
  blocked: boolean
  notes: string[]
}

/** Browsers hide their encoders from pages that anyone on the way could have changed. */
function whyNoFilm() {
  if (globalThis.isSecureContext === false) {
    return 'Browsers only write video for addresses that start with https. GIF and PNGs work here.'
  }
  if (!('VideoEncoder' in globalThis)) return 'This browser cannot write video. GIF and PNGs work.'
  return 'This browser cannot write video at this size. GIF and PNGs work, or try a smaller size.'
}

export function planFilm(
  project: Project,
  settings: VideoSettings,
  also: readonly string[],
  support: FilmSupport | undefined,
  { maxFrame }: Pick<Limits, 'maxFrame'>,
): FilmPlan {
  const { canvas } = project
  const outputs = filmOutputs(canvas, settings, also)
  const fps = Number(videoFps(canvas, settings))
  const seconds = totalDuration(project)
  const hasSound = makesSound(project)
  const alpha = wantsAlpha(project, settings)
  const notes = sampleNote(project.shots)

  // When a choice does not work here, the closest one that does takes its place.
  let { format } = settings
  if (support && isCoded(format) && !support[format].length) {
    const other = format === 'mp4' ? 'webm' : 'mp4'
    if (support[other].length && !(alpha && format === 'webm')) {
      notes.push(`This browser cannot write ${NAMES[format]} at this size, so ${NAMES[other]} is used.`)
      format = other
    }
  }
  const coded = isCoded(format)
  const clear = alpha && format !== 'mp4'
  const codecs = isCoded(format) ? CARRIES[format].filter((c) => !clear || keepsAlpha(c)) : []
  const works = support && isCoded(format) ? support[format].filter((c) => codecs.includes(c)) : undefined
  const choice = codecs.includes(settings.codec) ? settings.codec : codecs[0]
  const codec = works?.length && !works.includes(choice) ? works[0] : choice
  if (works?.length && codec !== choice) {
    notes.push(`This browser cannot write ${NAMES[choice]} at this size, so ${NAMES[codec]} is used.`)
  }

  // Coded films are packed into one picture of one and a half times the height.
  const large = outputs.some((o) => Math.max(o.width, o.height * (coded ? 1.5 : 1)) > maxFrame)
  const refused = coded && works?.length === 0
  if (large) notes.push('This is more than your graphics card can draw at once. Choose a smaller size.')
  else if (refused && clear) notes.push('This browser cannot write a transparent WebM at this size. PNGs keep the transparency.')
  else if (refused) notes.push(whyNoFilm())

  const how = support && isCoded(format) ? support.sound[format] : undefined
  const sound = hasSound && settings.sound && coded && how !== null
  if (hasSound && settings.sound && how === null) notes.push('This browser cannot write sound, so the film will be silent.')
  if (sound && format === 'mp4' && how === 'opus') {
    notes.push('Sound is stored as Opus here. QuickTime and some phones play such files silently. WebM is a safer choice.')
  }
  if (format === 'mp4' && isEmpty(project.shots)) notes.push('MP4 has no transparency, so empty areas turn black.')
  if (clear && format === 'gif') {
    notes.push('GIF cannot store soft edges, so shadows become a fine dot pattern. WebM keeps them smooth.')
  }
  return {
    format,
    outputs,
    fps,
    seconds,
    frames: Math.max(1, Math.round(seconds * fps)),
    codec,
    codecs,
    works,
    pace: paceOf(project),
    hasSound,
    sound,
    cut: format !== 'mp4' && settings.transparent,
    clear,
    blocked: large || refused,
    notes,
  }
}

/** Bytes of a coded film. Its rates are planned, so this is close from the start. */
export const filmBytes = (
  { codec, fps, seconds, pace, sound }: FilmPlan,
  bitrate: VideoSettings['bitrate'],
  { width, height }: Size,
) => (secondsOf(pace, bitrate) * videoBitrate(codec, bitrate, width, height, fps) + (sound ? seconds * AUDIO_BITRATE : 0)) / 8

/** Grain finer than this drowns in the few colours of a GIF. */
const FINE_GRAIN = 0.1

/** Frames that differ from the one before. A GIF with a backdrop stores next to nothing for the others. */
export function movingFrames(project: Project, fps: number): number {
  const { shots, assets } = project
  const films = new Set(assets.filter((a) => a.kind === 'video').map((a) => a.id))
  const plays = (id: string | null | undefined) => !!id && films.has(id)
  return shots.reduce((frames, shot, i) => {
    const moves =
      shot.background.type === 'animated' ||
      (shot.effects.grain.enabled && shot.effects.grain.amount > FINE_GRAIN) ||
      Object.keys(shot.tracks).length > 0 ||
      shot.devices.some((d) => d.visible && (plays(d.screen.assetId) || plays(d.screen2?.assetId)))
    const blend = i === shots.length - 1 ? returning(project) : shot.transition.type !== 'cut' ? shot.transition.duration : 0
    return frames + Math.max(1, Math.round((moves ? shot.duration : blend) * fps))
  }, 0)
}

/** Bytes a tab can be trusted to keep in memory. */
const ROOM = 2e9

/** What to say when a file may outgrow the memory of the tab. */
export const memoryNote = (bytes: number, { toDisk }: Pick<Limits, 'toDisk'>) =>
  toDisk || bytes < ROOM
    ? null
    : 'This browser keeps the whole file in memory until it is done, which may be too much. Choose a smaller size, or export in Chrome or Edge, which write straight to disk.'

export const NAMES: Record<Codec | StillFormat | VideoFormat, string> = {
  avc: 'H.264',
  hevc: 'HEVC',
  av1: 'AV1',
  vp9: 'VP9',
  png: 'PNG',
  jpeg: 'JPEG',
  webp: 'WebP',
  avif: 'AVIF',
  mp4: 'MP4',
  webm: 'WebM',
  gif: 'GIF',
}
