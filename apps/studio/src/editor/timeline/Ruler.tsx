import { totalDuration } from '@packshot/core'
import { type KeyboardEvent, type PointerEvent, type RefObject, useEffect, useRef } from 'react'
import { getEngine } from '@/store/engine'
import { useEditor } from '@/store/store'
import { IconButton } from '@/ui'
import { seek, stepFrame } from '../playback'
import { spokenTime } from './clock'
import { landmarks } from './keys'
import { isMarked, toggleMarker } from './markers'
import { type Palette, usePainter } from './paint'
import s from './timeline.module.css'
import { PAD, followPointer, pixelAt, snap, timeAt, usePps, useView } from './view'

/** Steps between labelled marks, in seconds. Below a second they are frames. */
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600]
const LABEL_SPACE = 64

function paintRuler(g: CanvasRenderingContext2D, w: number, h: number, css: Palette, pps: number, fps: number) {
  const byFrame = [1, 2, 5, 10, 15, 30].map((f) => f / fps).filter((t) => t < 0.99)
  const major = [...byFrame, ...STEPS].find((t) => t * pps >= LABEL_SPACE) ?? 600
  const minor = [...byFrame, ...STEPS].findLast((t) => t * pps >= 7 && t < major && isWhole(major / t)) ?? major
  const first = Math.max(0, Math.floor(timeAt(0) / minor))
  g.font = `450 10.5px ${css.mono}`
  g.textBaseline = 'middle'
  for (let i = first; ; i++) {
    const t = i * minor
    const x = Math.round(pixelAt(t)) + 0.5
    // Asked this way round, it also ends where there is no scale to go by.
    if (!(x <= w)) break
    const labelled = isWhole(t / major)
    g.fillStyle = labelled ? css.text3 : css.lineStrong
    g.fillRect(x - 0.5, labelled ? h - 8 : h - 5, 1, labelled ? 8 : 5)
    if (labelled) {
      const text = label(t, fps, major < 1)
      g.fillStyle = css.text2
      // Clear of the playhead when it rests on the mark, and never cut off at the end.
      if (x + 8 + g.measureText(text).width <= w) g.fillText(text, x + 8, h / 2 - 1)
    }
  }
}

/** Little pegs that point at the moments somebody marked. */
function paintMarkers(g: CanvasRenderingContext2D, w: number, h: number, css: Palette, markers: readonly number[]) {
  g.fillStyle = css.text
  for (const t of markers) {
    const x = Math.round(pixelAt(t)) + 0.5
    if (x < -PEG || x > w + PEG) continue
    g.beginPath()
    g.moveTo(x - PEG, h - 10)
    g.lineTo(x + PEG, h - 10)
    g.lineTo(x + PEG, h - 5)
    g.lineTo(x, h - 1)
    g.lineTo(x - PEG, h - 5)
    g.fill()
  }
}
/** Pixels to either side of the moment. */
const PEG = 3.5

const isWhole = (v: number) => Math.abs(v - Math.round(v)) < 1e-6

function label(t: number, fps: number, frames: boolean): string {
  const s = Math.floor(t + 1e-6)
  const f = Math.round((t - s) * fps)
  if (frames && f) return `${f}f`
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** Tells assistive technology where the playhead is. It changes every frame, so it skips React. */
export function usePlayheadValue(slider: RefObject<HTMLElement | null>) {
  const { fps } = useEditor((x) => x.project.canvas)
  useEffect(() => {
    const show = (time: number) => {
      slider.current?.setAttribute('aria-valuenow', time.toFixed(2))
      slider.current?.setAttribute('aria-valuetext', spokenTime(time, fps))
    }
    show(useEditor.getState().time)
    return useEditor.subscribe((x, before) => x.time !== before.time && show(x.time))
  }, [slider, fps])
}

/** Arrow keys go frame by frame, ten at a time with Shift. */
export function playheadKeys(e: KeyboardEvent, total: number) {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
  if (step) stepFrame(step * (e.shiftKey ? 10 : 1))
  else if (e.key === 'Home') seek(0)
  else if (e.key === 'End') seek(total)
  else return
  e.preventDefault()
  e.stopPropagation()
}

/** Sets a marker at the playhead without a keyboard, also while it plays, and takes away the one that is there. */
export function MarkerButton() {
  const there = useEditor((x) => !x.playing && isMarked(x))
  return (
    <IconButton label={there ? 'Remove marker' : 'Set marker'} shortcut="M" side="top" onClick={toggleMarker}>
      <svg width="14" height="14" viewBox="0 0 14 14" fill={there ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.25" aria-hidden="true">
        <path d="M3.5 2h7v5.5L7 11.5 3.5 7.5z" strokeLinejoin="round" />
      </svg>
    </IconButton>
  )
}

/** Pixels around a whole second or a marker that count as it, as long as seconds are this many pixels apart. */
const NEAR = 4
const APART = 24
/** The same around a marker for a finger that taps. */
const TAP = 12

/**
 * Time scale. Press or drag to move the playhead. It likes markers and whole seconds, with
 * Shift also cuts, keyframes and beats, and with Command or Control none of them.
 */
export function Ruler() {
  const pps = usePps()
  const { fps } = useEditor((x) => x.project.canvas)
  const total = useEditor((x) => totalDuration(x.project))
  const markers = useEditor((x) => x.project.markers)
  const canvas = usePainter((g, w, h, css) => {
    paintRuler(g, w, h, css, pps, fps)
    paintMarkers(g, w, h, css, markers)
  })
  const root = useRef<HTMLDivElement>(null)

  usePlayheadValue(root)

  const press = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const left = e.currentTarget.getBoundingClientRect().left
    const marks = landmarks()
    const to = (
      { clientX: x, shiftKey, ctrlKey, metaKey }: Pick<MouseEvent, 'clientX' | 'shiftKey' | 'ctrlKey' | 'metaKey'>,
      reach = NEAR,
    ) => {
      const time = timeAt(Math.min(useView.getState().lanes, Math.max(0, x - left)))
      const cut = shiftKey ? snap([time], marks) : null
      const free = ctrlKey || metaKey
      const marker = free ? null : snap([time], markers, reach)
      const second = pps >= APART && !free ? snap([time], [Math.round(time)], NEAR) : null
      seek(time + (cut?.by || marker?.by || second?.by || 0))
    }
    const done = () => getEngine()?.setLive(useEditor.getState().playing)
    getEngine()?.setLive(true)
    to(e, e.pointerType === 'touch' ? TAP : NEAR)
    followPointer(e, { rolls: true, move: (at) => to(at), end: done })
  }

  return (
    <div
      ref={root}
      className={s.ruler}
      role="slider"
      tabIndex={0}
      aria-label="Playhead"
      aria-valuemin={0}
      aria-valuemax={Number(total.toFixed(2))}
      aria-valuenow={0}
      onPointerDown={press}
      onKeyDown={(e) => playheadKeys(e, total)}
    >
      <canvas ref={canvas} aria-hidden="true" />
    </div>
  )
}

/** The red line. Follows the store directly: it moves on every frame. */
export function Playhead() {
  const line = useRef<HTMLDivElement>(null)
  const guide = useRef<HTMLDivElement>(null)
  const pps = usePps()

  useEffect(() => {
    const place = () => {
      const { lanes, guide: at, scrollX } = useView.getState()
      const put = (el: HTMLElement | null, t: number | null) => {
        if (!el) return
        const x = t === null ? -1 : PAD + t * pps - scrollX
        el.hidden = x < 0 || x > lanes
        el.style.transform = `translateX(${x}px)`
      }
      put(line.current, useEditor.getState().time)
      put(guide.current, at)
    }
    place()
    const stops = [useEditor.subscribe((x, before) => x.time !== before.time && place()), useView.subscribe(place)]
    return () => {
      for (const stop of stops) stop()
    }
  }, [pps])

  return (
    <div className={s.playheadLayer} aria-hidden="true">
      <div ref={guide} className={s.guide} hidden />
      <div ref={line} className={s.playhead} />
    </div>
  )
}
