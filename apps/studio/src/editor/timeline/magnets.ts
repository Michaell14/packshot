import { type Pulse, type Shot, layerSpan, pulses, totalDuration } from '@packshot/core'
import { type EditorState, localTime, useEditor } from '@/store/store'
import { pixelsPerSecond, useView } from './view'

/** What things that are dragged in the timeline like to land on. */

/** Pixels between two beats from which each of them can be aimed at. */
const APART = 14

let known: { track: unknown; length: number; total: number; found: Pulse[] } | null = null

/** Beats of the music, in seconds of the film or of one that goes on until `end`. None while nobody knows them. */
export function beatsOf({ project }: Pick<EditorState, 'project'>, end = 0): Pulse[] {
  const { soundtrack: track } = project
  if (!track?.beat) return []
  const length = project.assets.find((a) => a.id === track.assetId)?.duration ?? 0
  const total = Math.max(end, totalDuration(project))
  if (known?.track !== track || known.length !== length || known.total !== total)
    known = { track, length, total, found: pulses(track, length, total) }
  return known.found
}

/** The beats that are far enough apart at a scale: all, only the strong ones, or none. */
export function apart(beats: Pulse[], tempo: number, bar: number, pps: number, least = APART): Pulse[] {
  const step = (60 / tempo) * pps
  if (step >= least) return beats
  return step * bar >= least ? beats.filter((b) => b.strong) : []
}

/**
 * Marks in the film between two moments: the beats, or whole seconds in a film without any, counted from `zero`. And
 * what somebody marked there.
 */
export function marks(from: number, to: number, zero = 0): number[] {
  const { markers } = useEditor.getState().project
  return [...evenMarks(from, to, zero), ...markers].filter((t) => t > from && t < to)
}

function evenMarks(from: number, to: number, zero: number): number[] {
  const state = useEditor.getState()
  const beat = state.project.soundtrack?.beat
  const beats = beat ? apart(beatsOf(state, to), beat.tempo, beat.bar, pixelsPerSecond(useView.getState(), state.project)) : []
  if (beats.length) return beats.map(({ t }) => t)
  const first = Math.floor(from - zero)
  return Array.from({ length: Math.max(0, Math.ceil(to - zero) - first) }, (_, i) => zero + first + i)
}

/** Moments of the current shot, which starts at `start`: its ends, the playhead, marks, and where layers come and go. */
export function magnets(shot: Shot, start: number, except?: string): number[] {
  // Whole seconds count from the start of the shot, because that is what its keyframes are read by.
  const beats = beatsOf(useEditor.getState()).length > 0
  const inside = marks(start, start + shot.duration, beats ? 0 : start).map((t) => t - start)
  const spans = shot.layers.flatMap(({ id }) => {
    if (id === except) return []
    const { from, to, away } = layerSpan(shot, id)
    return [from, to, ...(away ? [away.from, away.to] : [])]
  })
  return [0, shot.duration, localTime(useEditor.getState()), ...inside, ...spans]
}
