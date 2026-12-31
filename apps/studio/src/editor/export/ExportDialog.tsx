import { Copy } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { filmTime, grown, stillTime } from '@/engine/export'
import { getEngine } from '@/store/engine'
import { useEditor } from '@/store/store'
import { missingNotes } from '@/lib/missing-media'
import { Button, Dialog, Segmented } from '@/ui'
import { isExact } from '../studio/sizes'
import { ImageChoices, Note, VideoChoices } from './choices'
import { canDragOut, dragOut } from './drag-out'
import s from './export.module.css'
import { canCopy, writesToDisk } from './files'
import { Finished, Next } from './Finished'
import { Formats, Painted } from './Formats'
import { hasMoments, Moment } from './Moment'
import {
  filmBytes,
  filmOutputs,
  filmShapes,
  imageOutputs,
  KIT,
  memoryNote,
  movingFrames,
  otherShapes,
  planFilm,
  planImage,
  wantsAlpha,
} from './plan'
import { Cancel, Progress } from './Progress'
import { quickerFilm, quickerImage } from './quicker'
import { Quicker } from './Quicker'
import {
  alsoFor,
  formatBytes,
  formatWait,
  IMAGE_SAMPLES,
  type ImageSettings,
  setImage,
  type Size,
  setVideo,
  toggleAlso,
  toggleKit,
  useAlso,
  useSettings,
  type VideoSettings,
  videoFps,
} from './settings'
import { useJob } from './useJob'
import { usePacked } from './usePacked'
import { Sheet, type Sheeted } from './Sheet'
import { useFileUrl } from './use-file-url'
import { paint, paintSmall, toCanvas, useGlances, usePreview } from './usePreview'
import { useFilmSupport, useStillSupport } from './useSupport'
import { copyStill, makeFilms, makeStills } from './work'

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)

/** A listing is a set of pictures at exactly the size of its canvas. */
const LISTING = { scale: '1', scope: 'all' } satisfies Partial<ImageSettings>

export function ExportDialog() {
  const project = useEditor((x) => x.project)
  // The moment is chosen again here. Moving it would otherwise move what somebody is working on behind the dialog.
  const [time, setTime] = useState(() => useEditor.getState().time)
  const close = useEditor((x) => x.open)
  const [kind, setKind] = useState(() => useEditor.getState().mode)
  const saved = useSettings()
  const { canvas: frame, shots } = project
  // Choices for a listing end with it: other pictures get back the size they had.
  const [listing, setListing] = useState<Partial<ImageSettings>>(LISTING)
  const image = isExact(frame) ? { ...saved.image, ...listing } : saved.image
  const { video } = saved
  const changeImage = ({ scale, scope, ...rest }: Partial<ImageSettings>) => {
    const where = { ...(scale && { scale }), ...(scope && { scope }) }
    if (isExact(frame)) setListing((l) => ({ ...l, ...where }))
    else setImage(where)
    setImage(rest)
  }

  const canvas = useRef<HTMLCanvasElement>(null)
  const { phase, setPhase, run, cancel, percent } = useJob()
  const choosing = phase.at === 'choose'
  const isImage = kind === 'image'
  const { names: also, kit: kitChosen } = useAlso(alsoFor(project.id))
  const kit = isImage && kitChosen
  const stills = kit ? 'kit' : also
  const shapes = useMemo(() => (isImage ? otherShapes : filmShapes)(frame), [frame, isImage])

  const alpha = wantsAlpha(project, video)
  const film = planFilm(
    project,
    video,
    also,
    useFilmSupport(filmOutputs(frame, video, also), Number(videoFps(frame, video)), alpha),
    { maxFrame: getEngine()?.maxFrame ?? Number.POSITIVE_INFINITY },
  )
  const stillSupport = useStillSupport(imageOutputs(frame, image, stills))
  const still = planImage(project, time, image, stills, stillSupport)
  const plan = isImage ? still : film
  const { outputs, cut, clear } = plan
  const [size] = outputs
  const many = outputs.length > 1

  /* --------------------------------------------------------------- preview */

  // Of the project's own format, whatever is made of it.
  const preview = usePreview(canvas, time, kit ? frame : size, cut, !choosing)
  const glances = useGlances(kit ? KIT : shapes, time, cut, choosing && !!preview.speed)
  /** The format on show in place of the project's own. */
  const [look, setLook] = useState<string | null>(null)
  const seen = choosing ? glances.get(look ?? '') : undefined
  const shape = shapes.find((x) => seen && x.name === look)
  const sized = (names: string[]) => (isImage ? imageOutputs(frame, image, names) : filmOutputs(frame, video, names))
  const pixels = shape ? sized([shape.name]).slice(-1) : outputs
  const live = useRef<HTMLCanvasElement>(null)
  const show = (picture: CanvasImageSource, { width, height }: Size) => paint(canvas.current, picture, width, height)

  /* ------------------------------------------------------------- estimates */

  const samples = isImage ? IMAGE_SAMPLES[image.detail] : Number(video.samples)
  const each = isImage && still.all ? shots.length : 1
  const { speed } = preview
  /** Seconds the export takes with other choices. */
  const imageWait = (change: Partial<ImageSettings> = {}) => {
    const next = { ...image, ...change }
    const all = imageOutputs(frame, next, stills)
    return speed ? each * sum(all.map((o) => stillTime(speed, o.width, o.height, IMAGE_SAMPLES[next.detail], still.format))) : 0
  }
  const filmWait = (change: Partial<VideoSettings> = {}) => {
    const next = { ...video, format: film.format, ...change }
    const frames = Math.max(1, Math.round(film.seconds * Number(videoFps(frame, next))))
    const all = filmOutputs(frame, next, also)
    return speed ? sum(all.map((o) => filmTime(speed, o.width, o.height, Number(next.samples), frames, film.format))) : 0
  }
  const wait = isImage ? imageWait() : filmWait()
  const packing = isImage
    ? ({ kind: 'still', format: still.format, quality: image.quality } as const)
    : film.format === 'gif' || film.format === 'png'
      ? ({ kind: 'frame', format: film.format } as const)
      : null
  const packed = usePacked(preview.pixels, size, packing, String(cut))
  const pictures = isImage ? each : film.format === 'gif' && !clear ? movingFrames(project, film.fps) : film.frames
  const larger = sum(outputs.map((o) => grown(1, size, o.width, o.height)))
  const bytes = packing
    ? packed && packed * pictures * larger
    : sum(outputs.map((o) => filmBytes(film, video.bitrate, o)))
  const heavy = !isImage && bytes ? memoryNote(bytes, { toDisk: writesToDisk() }) : null
  // Asked again with every preview, which waited for files and fonts.
  const missing = useMemo(() => missingNotes(shots), [shots, preview.pixels])
  const notes = [...plan.notes, ...missing, ...(heavy ? [heavy] : [])]

  const stillOrder = {
    project,
    time,
    plan: still,
    quality: image.quality,
    samples,
    kit,
    onPicture(picture: CanvasImageSource, index: number) {
      if (still.count === 1) return show(picture, size)
      // The one before it may still be on show for a moment.
      const { width, height } = outputs[Math.floor(index / each)]
      if (live.current?.dataset.live === String(index)) paintSmall(live.current, picture, { width, height })
    },
  }
  const exportImage = () => run(makeStills(stillOrder), wait)
  const exportFilm = () =>
    run(
      makeFilms({
        project,
        plan: film,
        bitrate: video.bitrate,
        samples,
        glances,
        onPicture: show,
      }),
      wait,
      true,
    )

  /* ------------------------------------------------------------------ view */

  const [shown, setShown] = useState(0)
  const [chosen, setChosen] = useState<number | null>(null)
  const files = phase.at === 'done' ? phase.files : undefined
  const file = files?.[Math.min(shown, files.length - 1)]
  const url = useFileUrl(file && file.mime !== 'application/zip' ? file.blob : undefined)
  const working = phase.at === 'working' ? phase : undefined
  const part = working?.parts[working.part]
  const box = (url && file) || shape || part || size

  // In a low window the picture may be all there is to see, and how it goes lies below it.
  const sides = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!choosing) sides.current!.scrollIntoView({ block: 'nearest' })
  }, [choosing, phase.at])

  const leave = () => {
    if (working) setPhase({ ...working, stopping: true })
    else close(null)
  }

  const status = () => {
    const { progress = null, parts = [] } = working ?? {}
    const which = part && parts.length > 1 ? `${part.name}, film ${working!.part + 1} of ${parts.length}. ` : ''
    if (!progress || progress.phase === 'preparing') return `${which}Getting ready`
    if (progress.phase === 'finishing') return `${which}Finishing the file`
    if (!isImage) return `${which}Frame ${progress.frame} of ${progress.frames}`
    const { exposure } = progress
    const developing = exposure ? `xposure ${exposure.n} of ${exposure.of}` : ''
    if (still.count === 1) return exposure ? `E${developing}` : 'Rendering'
    return [`Image ${progress.frame} of ${progress.frames}`, exposure && `e${developing}`].filter(Boolean).join(', ')
  }

  /** Every picture of the export side by side, before, while and after it is made. Undefined for a single one. */
  const sheet = useMemo((): Sheeted[] | undefined => {
    if (!isImage) return undefined
    if (phase.at === 'choose') {
      if (!kit) return undefined
      return still.outputs.map(({ shape: { name }, width, height }) => ({ name, width, height, glance: glances.get(name) }))
    }
    const own = preview.pixels ? toCanvas(preview.pixels) : undefined
    const list = phase.parts?.map(({ shape: of, ...part }, i) => ({
      ...part,
      // Of the other shots there is no picture yet.
      glance: still.all ? undefined : of ? glances.get(of) : own,
      print: phase.prints?.[i],
    }))
    return list?.length ? list : undefined
  }, [phase, isImage, kit, glances, preview.pixels, project, still.all, image])

  const moments = useMemo(() => hasMoments(project), [project])
  /** While a film is made, the moment of the frame that is on show. */
  const written = !isImage && working?.progress ? ((working.progress.frame - 1) / working.progress.frames) * film.seconds : time
  const label = kit
    ? still.all
      ? `Export ${still.count} images`
      : 'Export launch kit'
    : isImage
    ? still.count > 1
      ? `Export ${still.count} images`
      : 'Export image'
    : many
      ? `Export ${outputs.length} videos`
      : 'Export video'

  return (
    <Dialog open onClose={leave} title="Export" description="Save this project as an image or a video" width={860} steady>
      <div className={s.layout}>
        <div className={s.scroll}>
          <div className={s.stage}>
            <div className={s.view}>
              {sheet && (
                <Sheet
                  pictures={sheet}
                  current={working && (working.progress ? working.part : 0)}
                  live={live}
                  planned={choosing}
                  clear={clear}
                  chosen={chosen}
                  onChoose={(i) => setChosen(i === chosen ? null : i)}
                />
              )}
              <div
                hidden={!!sheet}
                className={s.picture}
                data-transparent={clear || undefined}
                style={{ aspectRatio: `${box.width} / ${box.height}`, ['--aspect' as string]: box.width / box.height }}
              >
                <canvas
                  ref={canvas}
                  role="img"
                  aria-label={choosing ? 'Preview of the export' : 'Frame being rendered'}
                  hidden={!!url || !!seen}
                />
                {seen && <Painted picture={seen} label={`Preview in ${look}`} />}
                {url && file!.mime.startsWith('image/') && (
                  <img src={url} alt="Exported file" {...(canDragOut() && dragOut(file!))} />
                )}
                {url && file!.mime.startsWith('video/') && (
                  // The film was made by the person watching it, there are no captions to offer.
                  <video src={url} controls loop playsInline aria-label="Exported video" />
                )}
              </div>
            </div>
            {moments && !url && <Moment project={project} time={written} disabled={!choosing} onChange={setTime} />}
            {(!sheet || choosing) && (
              <Formats
                shapes={shapes}
                chosen={also}
                outputs={sized(shapes.map((x) => x.name)).slice(1)}
                glances={glances}
                clear={clear}
                disabled={!choosing}
                kit={isImage ? kit : undefined}
                onKit={() => toggleKit(project.id)}
                onToggle={(name) => toggleAlso(project.id, name)}
                onLook={setLook}
              />
            )}
          </div>

          <div ref={sides} className={s.sides}>
            {/* Stays in place while an export runs, so the dialog keeps its size and the choices are there again after. */}
            <div className={s.side} data-away={!choosing || undefined} inert={!choosing}>
              <Segmented<'image' | 'video'>
                label="What to export"
                value={kind}
                onChange={setKind}
                options={[
                  { value: 'image', label: 'Image' },
                  { value: 'video', label: 'Video' },
                ]}
              />
              <div className={s.choices}>
                {isImage ? (
                  <ImageChoices
                    canvas={frame}
                    shots={shots.length}
                    settings={{ ...image, format: still.format }}
                    support={stillSupport}
                    sized={kit}
                    onChange={changeImage}
                  />
                ) : (
                  <VideoChoices canvas={frame} settings={{ ...video, format: film.format }} plan={film} />
                )}
                {notes.map((n) => (
                  <Note key={n}>{n}</Note>
                ))}
                {phase.at === 'choose' && phase.error && (
                  <p className={s.error} role="alert">
                    {phase.error}
                  </p>
                )}
              </div>
              <dl className={s.facts}>
                <dt>Pixels</dt>
                <dd>
                  {kit
                    ? `${outputs.length} sizes`
                    : pixels.map(({ width, height }) => (
                        <span key={`${width}x${height}`}>
                          {width} × {height}
                        </span>
                      ))}
                </dd>
                {!isImage && (
                  <>
                    <dt>Length</dt>
                    <dd>
                      {Number(film.seconds.toFixed(1))} s, {plural(film.frames, 'frame')}
                    </dd>
                  </>
                )}
                <dt>{many && !isImage ? 'Files' : 'File'}</dt>
                <dd>{bytes ? `About ${formatBytes(bytes)}` : 'Measuring'}</dd>
                <dt>Time</dt>
                <dd>{wait ? `About ${formatWait(wait)}` : 'Measuring'}</dd>
              </dl>
              {isImage ? (
                <Quicker ideas={quickerImage(wait, image, imageWait)} onPick={changeImage} />
              ) : (
                <Quicker ideas={quickerFilm(wait, frame, video, filmWait)} onPick={setVideo} />
              )}
            </div>
            {working && <Progress phase={working} percent={percent} status={status()} film={!isImage} />}
            {phase.at === 'done' && (
              <Finished phase={phase} shown={shown} chosen={chosen} onShow={setShown} onChange={setPhase} />
            )}
          </div>
        </div>

        {choosing && (
          <div className={s.actions}>
            {isImage && still.count === 1 && canCopy() && (
              <Button className={s.big} onClick={() => run(copyStill(stillOrder), wait)}>
                <Copy size={14} />
                Copy
              </Button>
            )}
            <Button
              variant="solid"
              wide
              // Enter exports right away, and exports again after one was stopped.
              autoFocus
              className={s.big}
              disabled={(!isImage && film.blocked) || !shots.length}
              onClick={isImage ? exportImage : exportFilm}
            >
              {label}
            </Button>
          </div>
        )}
        {working && (
          <Cancel
            stopping={working.stopping}
            onKeep={() => setPhase({ ...working, stopping: false })}
            onCancel={cancel}
          />
        )}
        {phase.at === 'done' && (
          <Next
            phase={phase}
            onChange={setPhase}
            onAgain={() => {
              setShown(0)
              setChosen(null)
              setPhase({ at: 'choose' })
            }}
            onClose={() => close(null)}
          />
        )}
      </div>
    </Dialog>
  )
}
