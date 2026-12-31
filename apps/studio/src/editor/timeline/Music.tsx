import {
  type Project,
  type Pulse,
  type Soundtrack,
  TAPS,
  musicFades,
  musicRunsOn,
  tapped,
  totalDuration,
} from '@packshot/core'
import { Music as Note, Plus, SlidersHorizontal } from 'lucide-react'
import { type KeyboardEvent, type PointerEvent, useRef, useState } from 'react'
import { assetById, useEditor } from '@/store/store'
import { Button, IconButton, Popover, Toggle } from '@/ui'
import { percent, ProjectNumber, seconds } from '../controls'
import { removeAll } from '../keep-place'
import { beatsPerMinute } from '../units'
import { Songs } from '../songs/Songs'
import { PEAKS_PER_SECOND, type Waveform, useWaveform } from './audio'
import { putCutsOnBeat } from './cuts'
import { apart, beatsOf } from './magnets'
import { type Palette, usePainter } from './paint'
import s from './timeline.module.css'
import { type Edit, followPointer, pixelAt, startEdit, timeAt, usePps } from './view'

const change = (p: Project, patch: Partial<Soundtrack>) => {
  if (p.soundtrack) Object.assign(p.soundtrack, patch)
}

function paintWave(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  css: Palette,
  { wave, project, beats }: { wave: Waveform; project: Project; beats: Pulse[] },
) {
  const track = project.soundtrack!
  const total = totalDuration(project)
  const trim = Math.min(track.trim, Math.max(0, wave.duration - 0.05))
  const length = wave.duration - trim
  const { fadeIn, fadeOut } = musicFades(project)
  const end = track.loop ? total : Math.min(total, length)
  const from = Math.max(0, Math.floor(pixelAt(0)))
  const to = Math.min(w, pixelAt(end))
  g.fillStyle = css.field
  g.beginPath()
  g.roundRect(from, 3, to - from, h - 6, 5)
  g.fill()
  g.fillStyle = css.text3
  const loudest = h / 2 - 5
  for (let x = from; x < to; x += 2) {
    const t = timeAt(x)
    const at = trim + (t % length)
    // The loudest moment under these two pixels, or fast music looks like noise.
    const a = Math.floor(at * PEAKS_PER_SECOND)
    const b = Math.max(a + 1, Math.floor((at + timeAt(x + 2) - t) * PEAKS_PER_SECOND))
    let peak = 0
    for (let i = a; i < b && i < wave.peaks.length; i++) peak = Math.max(peak, wave.peaks[i])
    const fade = Math.min(1, fadeIn ? t / fadeIn : 1, fadeOut ? (total - t) / fadeOut : 1)
    const y = Math.max(0.5, Math.min(1, peak * track.volume) * fade * loudest)
    g.fillRect(x, h / 2 - y, 1.25, y * 2)
  }
  // Beats at the edges, and the ones that begin a bar all the way through.
  for (const { t, strong } of beats) {
    const x = Math.round(pixelAt(t))
    if (x < 0 || x > w) continue
    g.fillStyle = strong ? css.text2 : css.text3
    if (strong) g.fillRect(x, 3, 1, h - 6)
    else {
      g.fillRect(x, 3, 1, 5)
      g.fillRect(x, h - 8, 1, 5)
    }
  }
  // Where a loop starts over.
  if (track.loop && length > 0.5) {
    g.fillStyle = css.lineStrong
    for (let t = length; t < end; t += length) g.fillRect(Math.round(pixelAt(t)), 3, 1, h - 6)
  }
}

/** Least pixels between two marks for beats. */
const FINE = 5

/** Milliseconds after which another tap has nothing to do with the last. */
const PAUSE = 3000

/** Finds the beat of music that nobody knows it of yet, by tapping along. */
function BeatFields({ track, wave, onDone }: { track: Soundtrack; wave: Waveform | null; onDone(): void }) {
  const cuts = useEditor((x) => x.project.shots.length - 1)
  const playing = useEditor((x) => x.playing)
  /** One run after the other, because a short film starts over with its music. */
  const taps = useRef<number[][]>([])
  const last = useRef(0)
  const [count, setCount] = useState(0)
  const tap = () => {
    const { time, setPlaying, commit } = useEditor.getState()
    if (!playing) {
      taps.current = []
      setCount(0)
      setPlaying(true)
      return
    }
    const length = (wave?.duration ?? Number.POSITIVE_INFINITY) - track.trim
    const at = track.trim + (track.loop ? time % length : time)
    const now = performance.now()
    if (now - last.current > PAUSE) taps.current = []
    last.current = now
    const run = taps.current.at(-1)
    if (run && at > run.at(-1)!) run.push(at)
    else taps.current.push([at])
    setCount(taps.current.flat().length)
    const beat = tapped(taps.current, wave?.peaks, PEAKS_PER_SECOND)
    if (beat) commit((p) => change(p, { beat }), { merge: 'beat' })
  }
  const press = (e: PointerEvent) => {
    if (e.button === 0) tap()
  }
  const left = TAPS - count
  const label = !playing
    ? track.beat
      ? 'Tap the beat again'
      : 'Tap the beat'
    : count === 0
      ? 'Now tap along here'
      : left > 0
        ? `${left} more`
        : track.beat
          ? `${track.beat.tempo} a minute`
          : 'Keep tapping'
  return (
    <>
      {track.beat && (
        <>
          <ProjectNumber
            label="Tempo"
            title="Beats per minute. Edges and keyframes snap to them."
            value={track.beat.tempo}
            write={(p, tempo) => p.soundtrack?.beat && Object.assign(p.soundtrack.beat, { tempo })}
            min={40}
            max={200}
            hardMax={300}
            step={0.5}
            format={beatsPerMinute}
          />
          <ProjectNumber
            label="First beat"
            title="Where in the music a bar begins"
            value={track.beat.at}
            write={(p, at) => p.soundtrack?.beat && Object.assign(p.soundtrack.beat, { at })}
            min={0}
            max={4}
            hardMax={3600}
            step={0.01}
            reset={0}
            format={seconds}
          />
        </>
      )}
      <div className={s.pairOfButtons}>
        {/* A click is counted when the button comes up again, which is late for a beat. */}
        <Button title="Marks the beats, for edges and keyframes to snap to" onPointerDown={press} onClick={(e) => e.detail === 0 && tap()}>
          {label}
        </Button>
        {track.beat && !playing && (
          <Button onClick={() => useEditor.getState().commit((p) => change(p, { beat: null }))}>Hide beats</Button>
        )}
      </div>
      {track.beat && !playing && cuts > 0 && (
        <Button
          wide
          title="Each cut goes to the beat or bar nearest to it. The film keeps its length."
          onClick={() => {
            onDone()
            void putCutsOnBeat()
          }}
        >
          {cuts === 1 ? 'Put the cut on the beat' : 'Put the cuts on the beat'}
        </Button>
      )}
    </>
  )
}

function Settings({
  track,
  wave,
  duration,
  onDone,
}: {
  track: Soundtrack
  wave: Waveform | null
  duration: number
  onDone(): void
}) {
  const [choosing, setChoosing] = useState(false)
  const runsOn = useEditor((x) => !!x.project.loop && musicRunsOn(x.project))
  /** Seconds the music fades for when it is left alone. */
  const left = useEditor((x) => musicFades({ ...x.project, soundtrack: { ...track, fadeOut: null } }).fadeOut)
  if (choosing) return <Songs onDone={onDone} />
  return (
    <div className={s.form}>
      <ProjectNumber
        label="Volume"
        value={track.volume}
        write={(p, volume) => change(p, { volume })}
        min={0}
        max={2}
        reset={1}
        format={percent}
      />
      <ProjectNumber
        label="Start at"
        title="Where in the music the video begins"
        value={track.trim}
        write={(p, trim) => change(p, { trim })}
        min={0}
        max={Math.max(0.1, duration - 0.1)}
        step={0.05}
        reset={0}
        format={seconds}
      />
      <ProjectNumber
        label="Fade in"
        value={track.fadeIn}
        write={(p, fadeIn) => change(p, { fadeIn })}
        min={0}
        max={5}
        hardMax={30}
        step={0.05}
        reset={0.2}
        format={seconds}
      />
      <ProjectNumber
        label="Fade out"
        title={runsOn ? 'The music runs on into the beginning. Double-click to leave it at that.' : 'Double-click to let it fit the film.'}
        value={track.fadeOut ?? left}
        // The one that fits goes on fitting when the film gets another length.
        write={(p, fadeOut) => change(p, { fadeOut: fadeOut === left ? null : fadeOut })}
        min={0}
        max={5}
        hardMax={30}
        step={0.05}
        reset={left}
        format={seconds}
      />
      <Toggle label="Repeat until the end" checked={track.loop} onChange={(loop) => useEditor.getState().commit((p) => change(p, { loop }))} />
      <BeatFields track={track} wave={wave} onDone={onDone} />
      <div className={s.pairOfButtons}>
        <Button onClick={() => setChoosing(true)}>Replace</Button>
        <Button
          onClick={() => {
            // The list of songs would open in the place of what is open now.
            onDone()
            removeAll('music', () =>
              useEditor.getState().commit((p) => {
                p.soundtrack = null
              }),
            )
          }}
        >
          Remove
        </Button>
      </div>
    </div>
  )
}

/** Soundtrack row. Drag the waveform to choose where the music starts. */
export function MusicRow() {
  const track = useEditor((x) => x.project.soundtrack)
  const asset = useEditor((x) => assetById(x, x.project.soundtrack?.assetId ?? null))
  const project = useEditor((x) => x.project)
  const wave = useWaveform(asset)
  const pps = usePps()
  const [open, setOpen] = useState(false)
  /** The button that added music is gone. The focus goes on to the one in its place. */
  const [added, setAdded] = useState(false)
  const ready = wave && wave !== 'failed' ? wave : null
  const canvas = usePainter((g, w, h, css) => {
    if (!track || !ready) return
    const { beat } = track
    const beats = beat ? apart(beatsOf(useEditor.getState()), beat.tempo, beat.bar, pps, FINE) : []
    paintWave(g, w, h, css, { wave: ready, project, beats })
  })

  if (!track)
    return (
      <div className={s.music}>
        <div className={s.musicHead}>
          <Popover side="top" label="Add music" open={open} onOpenChange={setOpen} trigger={
            <button type="button" className={s.addMusic} data-adds="music">
              <Plus size={14} />
              Add music
            </button>
          }>
            <Songs
              onDone={() => {
                setOpen(false)
                setAdded(true)
              }}
            />
          </Popover>
        </div>
      </div>
    )

  const latest = Math.max(0, (ready?.duration ?? 0) - 0.1)
  const cue = (trim: number) => Math.min(latest, Math.max(0, Math.round(trim * 100) / 100))

  const slip = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !ready) return
    let edit: Edit | null = null
    followPointer(e, {
      move: (ev, dx) => {
        edit ??= startEdit()
        // Slowly with Alt, as in every number field.
        const trim = cue(track.trim - (dx / pps) * (ev.altKey || ev.ctrlKey || ev.metaKey ? 0.1 : 1))
        edit.set((p) => {
          if (p.soundtrack) p.soundtrack.trim = trim
        })
      },
      end: () => edit?.end(),
      cancel: () => edit?.cancel(),
    })
  }

  const key = (e: KeyboardEvent) => {
    const arrow = { ArrowLeft: 1, ArrowRight: -1 }[e.key]
    if (!arrow) return
    e.preventDefault()
    e.stopPropagation()
    const trim = cue(track.trim + arrow * (e.shiftKey ? 1 : e.altKey ? 0.01 : 0.1))
    useEditor.getState().commit((p) => change(p, { trim }), { merge: 'music' })
  }

  return (
    <div className={s.music}>
      <div className={s.musicHead}>
        <Note size={14} />
        <span title={asset?.name}>{asset?.name ?? 'Missing file'}</span>
        <Popover side="top" label="Music" open={open} onOpenChange={setOpen} trigger={
          <IconButton label="Music settings" side="top" autoFocus={added}>
            <SlidersHorizontal size={14} />
          </IconButton>
        }>
          <Settings track={track} wave={ready} duration={ready?.duration ?? 60} onDone={() => setOpen(false)} />
        </Popover>
      </div>
      <div
        className={s.wave}
        role="slider"
        tabIndex={0}
        aria-label="Where the music starts"
        aria-valuemin={0}
        aria-valuemax={latest}
        aria-valuenow={track.trim}
        aria-valuetext={seconds(track.trim)}
        onPointerDown={slip}
        onKeyDown={key}
      >
        <canvas ref={canvas} aria-hidden="true" />
        {!ready && (
          <span className={s.waveNote}>
            {!asset || wave === 'failed' ? 'This file could not be read. Replace it in settings.' : 'Reading music'}
          </span>
        )}
      </div>
    </div>
  )
}
