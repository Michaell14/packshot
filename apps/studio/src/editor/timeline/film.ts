import type { Shot } from '@packshot/core'
import { create } from 'zustand'
import { useEditor } from '@/store/store'
import { whileIdle } from '../shots/idle'
import { smallSize } from '../shots/small'
import { STRIP } from './view'

/** Pictures along the shots in the timeline: what the film shows at that moment, drawn while nobody is working. */

export interface Frame {
  of: Shot
  time: number
  canvas: HTMLCanvasElement
}

export const useFilm = create<{ frames: Record<string, Frame[]> }>()(() => ({ frames: {} }))

/** Pixels from one picture to the next. */
export const PITCH = 80
/** Height of a bar without its margins. */
export const BAR = STRIP - 7
/** Pictures kept for one shot. Zooming in asks for ever new ones. */
const MOST = 120
/** Milliseconds after a change until pictures are drawn again. */
const REST = 900

interface Wanted {
  times: readonly number[]
  /** Seconds from one to the next. */
  step: number
}
const NOTHING: Wanted = { times: [], step: 0 }

/** What the bars on screen want to show. They say so whenever they are laid out. */
const wanted = new Map<string, Wanted>()

/** The picture nearest to a moment, however old it is. */
export const nearest = (frames: readonly Frame[] | undefined, time: number) =>
  frames?.reduce((best, f) => (Math.abs(f.time - time) < Math.abs(best.time - time) ? f : best), frames[0])

/** The first moment of a shot that has no picture yet. `step` seconds lie between two pictures. */
export function missing(shot: Shot, frames: readonly Frame[], times: readonly number[], step: number): number | null {
  const now = frames.filter((f) => f.of === shot)
  return times.find((t) => !now.some((f) => Math.abs(f.time - t) <= step / 2)) ?? null
}

/** Pictures of the shot as it was before a change stay until there are new ones for all that is on screen. */
export function withNew(frames: readonly Frame[], frame: Frame, { times, step }: Wanted): Frame[] {
  const all = [...frames.filter((f) => f.of === frame.of || Math.abs(f.time - frame.time) > step / 2), frame]
  const done = missing(frame.of, all, times, step) === null
  return (done ? all.filter((f) => f.of === frame.of) : all).slice(-MOST)
}

const add = (frame: Frame) =>
  useFilm.setState(({ frames }) => ({
    frames: {
      ...frames,
      [frame.of.id]: withNew(frames[frame.of.id] ?? [], frame, wanted.get(frame.of.id) ?? NOTHING),
    },
  }))

let look = (_wait?: number) => {}

/** Called by a bar with the moments of its pictures. */
export function want(id: string, what: Wanted) {
  wanted.set(id, what)
  look()
}

/** Keeps the pictures up to date until the returned function is called. */
export function watchFilm(): () => void {
  const idle = whileIdle(
    ({ canvas }) => smallSize(canvas, BAR * 2),
    ({ shots }) => {
      const { shotId } = useEditor.getState()
      const { frames } = useFilm.getState()
      for (const shot of [...shots].sort((a, b) => Number(b.id === shotId) - Number(a.id === shotId))) {
        const { times, step } = wanted.get(shot.id) ?? NOTHING
        const time = missing(shot, frames[shot.id] ?? [], times, step)
        if (time !== null) return { shot, time, keep: (canvas) => add({ of: shot, time, canvas }) }
      }
      return null
    },
  )
  look = idle.plan
  const stop = useEditor.subscribe(({ project }, { project: before }) => {
    if (project === before) return
    const alive = new Set(project.shots.map((s) => s.id))
    for (const id of wanted.keys()) if (!alive.has(id)) wanted.delete(id)
    const { frames } = useFilm.getState()
    const kept = Object.entries(frames).filter(([id]) => alive.has(id))
    // Another shape makes every picture wrong at once.
    const reshaped = project.canvas.width * before.canvas.height !== project.canvas.height * before.canvas.width
    if (reshaped || kept.length < Object.keys(frames).length)
      useFilm.setState({ frames: reshaped ? {} : Object.fromEntries(kept) })
    idle.plan(REST)
  })
  idle.plan(REST)
  return () => {
    look = () => {}
    stop()
    idle.stop()
  }
}
