import type { Shot } from '@packshot/core'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useEditor } from '@/store/store'
import { smallSize } from '../shots/small'
import { BAR, type Frame, nearest, PITCH, useFilm, want } from './film'
import { moves } from './recording'
import s from './timeline.module.css'
import { useView } from './view'

/** Width of a picture in a bar. */
export function useFrameWidth() {
  return useEditor((x) => {
    const [width, height] = smallSize(x.project.canvas, BAR * 2)
    return Math.round((width / height) * BAR)
  })
}

/** How far beyond the visible lanes pictures are kept ready, so scrolling does not outrun them. */
const MARGIN = PITCH * 2

interface FramesProps {
  shot: Shot
  /** Where the bar begins, how wide it is, and the part of it that belongs to the words. */
  left: number
  width: number
  words: readonly [number, number]
  pps: number
}

/** What a shot looks like, along its bar: its first frame, then another one wherever there is room. */
export function ShotFrames({ shot, left, width, words, pps }: FramesProps) {
  const frames = useFilm((x) => x.frames[shot.id])
  const moving = useEditor((x) => moves(x.project, shot))
  const size = useFrameWidth()
  // In steps, or every pixel of scrolling would lay the bar out again.
  const from = useView((v) => Math.floor((v.scrollX - left) / PITCH) * PITCH - MARGIN)
  const to = useView((v) => Math.ceil((v.scrollX + v.lanes - left) / PITCH) * PITCH + MARGIN)
  const [start, end] = words
  const step = PITCH / pps

  const places = useMemo(() => {
    const all: number[] = []
    for (let x = Math.max(0, Math.ceil(from / PITCH)) * PITCH; x <= Math.min(to, width); x += PITCH)
      if (x === 0 || (x > start && x + size < end)) all.push(x)
    return all
  }, [from, to, width, start, end, size])
  const timeOf = (x: number) => (moving ? Math.min(shot.duration, x / pps) : 0)
  const times = [...new Set(places.map(timeOf))]

  useEffect(() => want(shot.id, { times, step }), [shot, times.join(), step])

  return places.map((x) => {
    const frame = nearest(frames, timeOf(x))
    return frame && <Still key={x} frame={frame} x={x} width={size} />
  })
}

function Still({ frame: { canvas: picture }, x, width }: { frame: Frame; x: number; width: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const to = canvas.current!
    to.width = picture.width
    to.height = picture.height
    to.getContext('2d')!.drawImage(picture, 0, 0)
  }, [picture])
  return <canvas ref={canvas} className={s.still} style={{ left: x, width }} aria-hidden="true" />
}
