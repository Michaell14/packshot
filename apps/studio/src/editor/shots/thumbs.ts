import type { Shot } from '@packshot/core'
import { create } from 'zustand'
import { currentShot, useEditor } from '@/store/store'
import { onFrame, REFINE } from '../viewport/frames'
import { whileIdle } from './idle'
import { copyLive, smallSize } from './small'

/**
 * Small pictures of the shots, as they really look. The shot on screen is
 * copied off the canvas whenever it has settled, which costs nothing. The
 * others are drawn while nobody is working.
 */

export interface Thumb {
  /** What the picture shows. A shot that was changed is another object. */
  of: Shot
  canvas: HTMLCanvasElement
}

export const useThumbs = create<{ thumbs: Record<string, Thumb> }>()(() => ({ thumbs: {} }))

/** Milliseconds after a change until pictures are drawn again. */
const REST = 900
/** The same when the shot in hand has to start over anyway. */
const SOON = 60

const keep = (of: Shot, canvas: HTMLCanvasElement) =>
  useThumbs.setState(({ thumbs }) => ({ thumbs: { ...thumbs, [of.id]: { of, canvas } } }))

/** An unchanged shot of the same shape has nothing new to show. */
function fresh(shot: Shot, [width, height]: [number, number]): boolean {
  const thumb = useThumbs.getState().thumbs[shot.id]
  return thumb?.of === shot && thumb.canvas.width === width && thumb.canvas.height === height
}

/** Keeps the pictures up to date until the returned function is called. */
export function watchThumbs(): () => void {
  let settled = false
  const idle = whileIdle(
    (project) => smallSize(project.canvas),
    ({ shots, canvas }) => {
      const { shotId } = useEditor.getState()
      const size = smallSize(canvas)
      const shot = shots.find((s) => s.id !== shotId && !fresh(s, size))
      if (!shot) return null
      // An animated shot is judged by its middle: the start is often still empty.
      const time = Object.keys(shot.tracks).length ? shot.duration / 2 : 0
      return { shot, time, keep: (picture) => keep(shot, picture) }
    },
  )
  const stops = [
    onFrame(({ samples }) => {
      if (samples === 1) settled = false
      const { project } = useEditor.getState()
      const early = samples >= 8 && !fresh(currentShot(useEditor.getState()), smallSize(project.canvas))
      if (!early && (settled || samples < REFINE)) return
      settled = samples >= REFINE
      const canvas = copyLive(project)
      if (canvas) keep(currentShot(useEditor.getState()), canvas)
    }),
    useEditor.subscribe(({ project }, { project: before }) => {
      if (project === before) return
      const alive = new Set(project.shots.map((s) => s.id))
      const { thumbs } = useThumbs.getState()
      const kept = Object.entries(thumbs).filter(([id]) => alive.has(id))
      if (kept.length < Object.keys(thumbs).length) useThumbs.setState({ thumbs: Object.fromEntries(kept) })
      idle.plan(project.id === before.id && project.shots.length === before.shots.length ? REST : SOON)
    }),
    idle.stop,
  ]
  idle.plan(SOON)
  return () => {
    for (const stop of stops) stop()
  }
}
