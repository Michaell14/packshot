import { Pause, Play } from 'lucide-react'
import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react'
import { allStored } from '@/lib/media'
import { notify, report, whileBusy } from '@/lib/notices'
import { canvasOf, loadPicture } from '@/lib/read-media'
import type { TrimRange } from '@/lib/rewrite-video'
import { discard as free } from '@/lib/scratch'
import { Button, Dialog } from '@/ui'
import { download } from '../project-actions'
import { type Recording, record } from './capture'
import s from './intake.module.css'
import { takeFiles } from './place'
import { useIntake } from './state'

const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`

const stamp = () => new Date().toTimeString().slice(0, 5).replace(':', '.')
const fileFor = (blob: Blob) => new File([blob], `Recording ${stamp()}.${blob.type.includes('webm') ? 'webm' : 'mp4'}`)

/** Whatever goes wrong with it afterwards, the recording itself can still be had. */
function rescue(text: string, blob: Blob) {
  const file = fileFor(blob)
  notify({
    id: 'recording',
    text,
    actions: [{ label: 'Download recording', onSelect: () => download(file, file.name) }],
    seconds: 0,
  })
}

/** The browser asks before the page goes, for as long as there is something to lose. */
function useGuard(on: boolean) {
  useEffect(() => {
    if (!on) return
    const ask = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [on])
}

type Phase = 'ready' | 'recording' | 'preparing'

/**
 * Records a window or tab, then hands over to `Trim`. Once it runs, a click
 * beside the dialog does nothing, and closing the dialog ends the recording
 * the same way as the button.
 */
export function Recorder({ stream }: { stream: MediaStream }) {
  const preview = useRef<HTMLVideoElement>(null)
  const recording = useRef<Recording>(null)
  const [phase, setPhase] = useState<Phase>('ready')
  const [startedAt, setStartedAt] = useState(0)
  useGuard(phase !== 'ready')

  const release = () => {
    for (const track of stream.getTracks()) track.stop()
  }
  const close = () => {
    release()
    useIntake.setState({ stream: null })
  }
  const start = () => {
    try {
      recording.current = record(stream)
      // An encoder that gives up leaves what it has written so far, which beats a clock that runs on.
      void recording.current.stopped.then(() => ended.current())
      setStartedAt(Date.now())
      setPhase('recording')
    } catch (error) {
      report(error, 'This browser could not record the window.')
      close()
    }
  }
  const finish = async () => {
    const current = recording.current
    if (!current) {
      // While the recording is being prepared there is nothing left to stop.
      if (phase === 'ready') close()
      return
    }
    recording.current = null
    setPhase('preparing')
    let raw: Blob | null = null
    try {
      raw = await current.finish()
      release()
      const { rewrite } = await import('@/lib/rewrite-video')
      useIntake.setState({ take: await rewrite(raw) })
      free(raw)
    } catch (error) {
      if (raw?.size) {
        console.error(error)
        rescue('The recording could not be prepared for the studio.', raw)
      } else report(error, 'The recording could not be read.')
    }
    close()
  }

  const ended = useRef(finish)
  ended.current = finish
  useEffect(() => {
    preview.current!.srcObject = stream
    // Also reached through the browser's own "Stop sharing" button.
    const [track] = stream.getVideoTracks()
    const end = () => void ended.current()
    track.addEventListener('ended', end)
    return () => track.removeEventListener('ended', end)
  }, [stream])

  return (
    <Dialog open sticky={phase !== 'ready'} onClose={() => void finish()} title="Record a window or tab" width={640}>
      <div className={s.recorder}>
        <video ref={preview} autoPlay muted playsInline />
        <div className={s.recorderBar}>
          {phase === 'ready' && <p>Switch to the window after you start. You can trim both ends later.</p>}
          {phase === 'recording' && <Elapsed since={startedAt} />}
          {phase === 'preparing' && <p role="status">Preparing the recording</p>}
          {phase === 'ready' ? (
            <Button autoFocus data-first variant="solid" onClick={start}>
              <span className={s.dot} aria-hidden="true" />
              Record
            </Button>
          ) : (
            <Button variant="solid" disabled={phase === 'preparing'} onClick={() => void finish()}>
              Stop
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  )
}

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(since)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 100)
    return () => clearInterval(timer)
  }, [])
  return (
    <p className={s.elapsed} role="timer">
      <span className={s.dot} aria-hidden="true" />
      {clock((now - since) / 1000)}
    </p>
  )
}

/* ------------------------------------------------------------------- trim */

const MIN_LENGTH = 0.2

/** Keeps the part of a recording worth showing. It only goes away once the recording has arrived, or with a way back. */
export function Trim({ take }: { take: Blob }) {
  const video = useRef<HTMLVideoElement>(null)
  const [url, setUrl] = useState('')
  const [duration, setDuration] = useState(0)
  const [range, setRange] = useState<TrimRange>({ start: 0, end: 0 })
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [adding, setAdding] = useState(false)
  useGuard(true)

  useEffect(() => {
    const next = URL.createObjectURL(take)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [take])

  // The element reports time four times a second, which is too coarse for the marker and for stopping at the end.
  useEffect(() => {
    if (!playing) return
    let frame = requestAnimationFrame(function follow() {
      const el = video.current!
      if (el.currentTime >= range.end || el.ended) {
        el.currentTime = range.start
        el.play()
      }
      setTime(el.currentTime)
      frame = requestAnimationFrame(follow)
    })
    return () => cancelAnimationFrame(frame)
  }, [playing, range])

  const show = (t: number) => {
    video.current!.currentTime = t
    setTime(t)
  }
  const toggle = () => {
    const el = video.current!
    if (playing) el.pause()
    else {
      if (el.currentTime < range.start || el.currentTime >= range.end) el.currentTime = range.start
      el.play()
    }
    setPlaying(!playing)
  }
  const close = () => useIntake.setState({ take: null })
  const discard = () => {
    if (adding) return
    close()
    const undo = () => useIntake.setState({ take })
    notify({
      id: 'recording',
      text: 'Recording discarded.',
      actions: [{ label: 'Undo', onSelect: undo }],
      seconds: 15,
      onExpire: () => free(take),
    })
  }
  const use = async () => {
    video.current?.pause()
    setPlaying(false)
    setAdding(true)
    try {
      const whole = range.start < 0.05 && range.end > duration - 0.05
      const { rewrite } = await import('@/lib/rewrite-video')
      const blob = whole ? take : await whileBusy('Trimming the recording', rewrite(take, range))
      if (await takeFiles([fileFor(blob)])) {
        if (allStored()) for (const made of new Set([take, blob])) free(made)
        return close()
      }
    } catch (error) {
      console.error(error)
    }
    setAdding(false)
    rescue('The recording could not be added. It is still here.', take)
  }

  return (
    <Dialog open sticky onClose={discard} title="Trim recording" width={640}>
      <div className={s.recorder}>
        <video
          ref={video}
          src={url || undefined}
          playsInline
          onLoadedMetadata={(e) => {
            setDuration(e.currentTarget.duration)
            setRange({ start: 0, end: e.currentTarget.duration })
          }}
        />
        {duration > 0 && (
          <TrimTrack
            url={url}
            duration={duration}
            range={range}
            time={time}
            onRange={(next, at) => {
              setRange(next)
              show(at)
            }}
          />
        )}
        <div className={s.recorderBar}>
          <Button aria-label={playing ? 'Pause' : 'Play'} onClick={toggle}>
            {playing ? <Pause size={14} /> : <Play size={14} />}
          </Button>
          <p className={s.elapsed}>{clock(range.end - range.start)}</p>
          <Button variant="ghost" disabled={adding} onClick={discard}>
            Discard
          </Button>
          <Button variant="solid" disabled={adding || !duration} onClick={() => void use()}>
            Use recording
          </Button>
        </div>
      </div>
    </Dialog>
  )
}

interface TrimTrackProps {
  url: string
  duration: number
  range: TrimRange
  time: number
  /** `at` is the moment to show while a handle moves. */
  onRange(range: TrimRange, at: number): void
}

function TrimTrack({ url, duration, range, time, onRange }: TrimTrackProps) {
  const track = useRef<HTMLDivElement>(null)
  const move = (side: keyof TrimRange, t: number) => {
    const value =
      side === 'start'
        ? Math.min(Math.max(0, t), range.end - MIN_LENGTH)
        : Math.max(Math.min(duration, t), range.start + MIN_LENGTH)
    onRange({ ...range, [side]: value }, value)
  }
  const handle = (side: keyof TrimRange, label: string) => (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={duration}
      aria-valuenow={range[side]}
      aria-valuetext={`${range[side].toFixed(1)} seconds`}
      className={s.trimHandle}
      style={{ left: `${(range[side] / duration) * 100}%` }}
      onPointerDown={(e: PointerEvent<HTMLDivElement>) => e.currentTarget.setPointerCapture(e.pointerId)}
      onPointerMove={(e: PointerEvent<HTMLDivElement>) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const box = track.current!.getBoundingClientRect()
        move(side, ((e.clientX - box.left) / box.width) * duration)
      }}
      onKeyDown={(e: KeyboardEvent) => {
        const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
        if (!d) return
        e.preventDefault()
        move(side, range[side] + d * (e.shiftKey ? 1 : 0.1))
      }}
    />
  )
  return (
    <div ref={track} className={s.trim}>
      <Filmstrip url={url} duration={duration} />
      <div className={s.trimCut} style={{ left: 0, width: `${(range.start / duration) * 100}%` }} />
      <div className={s.trimCut} style={{ right: 0, width: `${(1 - range.end / duration) * 100}%` }} />
      <div className={s.trimTime} style={{ left: `${(time / duration) * 100}%` }} />
      {handle('start', 'Start')}
      {handle('end', 'End')}
    </div>
  )
}

const FRAMES = 10

/** Stills along the recording, drawn one by one as they decode. */
function Filmstrip({ url, duration }: { url: string; duration: number }) {
  const host = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const video = document.createElement('video')
    let next = 0
    const seek = () => {
      video.currentTime = ((next + 0.5) / FRAMES) * duration
    }
    video.muted = true
    video.src = url
    loadPicture(video)
    video.onloadeddata = seek
    video.onseeked = () => {
      const target = host.current?.getContext('2d')
      if (!target) return
      const { width, height } = target.canvas
      const cell = width / FRAMES
      const k = Math.max(cell / video.videoWidth, height / video.videoHeight)
      // Drawn small first: a retina frame straight into a tiny cell would shimmer.
      const { canvas, ctx } = canvasOf(cell, height)
      const w = video.videoWidth * k
      const h = video.videoHeight * k
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(video, (cell - w) / 2, (height - h) / 2, w, h)
      target.drawImage(canvas, next * cell, 0)
      if (++next < FRAMES) seek()
    }
    return () => {
      video.onseeked = null
      video.removeAttribute('src')
      video.load()
    }
  }, [url, duration])
  return <canvas ref={host} width={1200} height={96} />
}
