import { type Project, totalDuration } from '@packshot/core'
import { flushSync } from 'react-dom'
import { create } from 'zustand'
import { storage } from '@/lib/storage'
import { getEngine } from '@/store/engine'
import { Step } from '@/store/step'
import { useEditor } from '@/store/store'
import { holdPointer } from '@/ui'
import { reducedMotion } from '../viewport/gesture'
import { onTrackpadPinch } from '../viewport/pinch'

/** How the timeline is looked at: zoom, scroll, selection. None of it belongs to the project. */
export interface ViewState {
  /** Pixels per second. `null` keeps the whole project in view. */
  scale: number | null
  /** Visible width of the lanes, and of the names left of them. */
  lanes: number
  gutter: number
  scrollX: number
  scrollY: number
  /** Selected keyframes of the current shot, as `keyId`s. */
  selected: ReadonlySet<string>
  /** The row the arrow keys are in, by `rowId`. Null while they go through all of them. */
  row: string | null
  /** Folded groups. */
  closed: ReadonlySet<string>
  /** Line shown while something snaps, in project time. */
  guide: number | null
  /** Whether the curve editor is open. */
  easing: boolean
}

export const useView = create<ViewState>()(() => ({
  scale: null,
  lanes: 800,
  gutter: 200,
  scrollX: 0,
  scrollY: 0,
  selected: new Set<string>(),
  row: null,
  closed: new Set<string>(),
  guide: null,
  easing: false,
}))

/* Heights in pixels, shared by layout and hit testing. */

/** Bars and rows for a finger are taller. The style sheet makes the same choice. */
const FINGER = matchMedia('(pointer: coarse)').matches
export const RULER = FINGER ? 32 : 24
export const STRIP = FINGER ? 51 : 34
export const ROW = FINGER ? 44 : 24
export const MUSIC = FINGER ? 45 : 32

/** Space before zero and after the end, so keys on the edge can be grabbed. */
export const PAD = 14

const LIMITS = [2, 1200] as const

export function pixelsPerSecond(v: ViewState, project: Project): number {
  return v.scale ?? Math.max(LIMITS[0], (v.lanes - PAD * 2) / Math.max(0.5, totalDuration(project)))
}

export const usePps = () => {
  const project = useEditor((s) => s.project)
  return useView((v) => pixelsPerSecond(v, project))
}

const pps = () => pixelsPerSecond(useView.getState(), useEditor.getState().project)

/** Width of everything in the lanes. */
export const contentWidth = (total: number, scale: number) => PAD * 2 + total * scale

/** Project time under a pixel of the visible lanes, and back. */
export const timeAt = (x: number) => (x + useView.getState().scrollX - PAD) / pps()
export const pixelAt = (t: number) => PAD + t * pps() - useView.getState().scrollX

/** The scrolling element. Zoom has to move it in the same frame it changes the scale. */
export const scroller: { current: HTMLDivElement | null } = { current: null }

/** Zooms by a factor, keeping the time under `at` in place: the playhead if it is in sight, or else the middle. */
export function zoomBy(factor: number, at?: number) {
  const v = useView.getState()
  const playhead = pixelAt(useEditor.getState().time)
  const x = at ?? (playhead >= 0 && playhead <= v.lanes ? playhead : v.lanes / 2)
  const t = timeAt(x)
  const { project } = useEditor.getState()
  const fit = pixelsPerSecond({ ...v, scale: null }, project)
  const scale = Math.min(LIMITS[1], pps() * factor)
  stopFitting()
  if (scale <= fit) {
    useView.setState({ scale: null })
    return
  }
  // The content has to be as wide as it will be before it can scroll there, all before the next frame is drawn.
  flushSync(() => useView.setState({ scale }))
  scrollTo(PAD + t * scale - x)
}

function scrollTo(left: number) {
  const el = scroller.current
  if (!el) return
  el.scrollLeft = left
  useView.setState({ scrollX: el.scrollLeft })
}

export const fitAll = () => {
  stopFitting()
  useView.setState({ scale: null })
}

let fitting = 0
/** Ends the glide back to the whole project where it was going. */
function stopFitting() {
  if (!fitting) return
  cancelAnimationFrame(fitting)
  fitting = 0
  useView.setState({ scale: null })
}

/** Milliseconds the scale takes to show the whole project again. */
const REFIT = 180

/** Holds the scale still while an edit changes the project's length. Returns a function that lets go. */
export function freezeScale() {
  stopFitting()
  if (useView.getState().scale !== null) return () => {}
  const held = pps()
  useView.setState({ scale: held })
  return () => {
    const fit = () => pixelsPerSecond({ ...useView.getState(), scale: null }, useEditor.getState().project)
    if (reducedMotion.matches || Math.abs(fit() - held) < 0.01) return useView.setState({ scale: null })
    const start = performance.now()
    const step = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - start) / REFIT))
      fitting = k < 1 ? requestAnimationFrame(step) : 0
      useView.setState({ scale: k < 1 ? held + (fit() - held) * (1 - (1 - k) ** 3) : null })
    }
    fitting = requestAnimationFrame(step)
  }
}

/* ----------------------------------------------------------------- height */

/** Height of the buttons above the ruler. */
const TRANSPORT = 40
const PLAIN = 220
/** Rows in sight when the timeline opens. The half one tells that there are more. */
const ROWS = 6.5

/** Everything but the rows. */
const BARS = TRANSPORT + RULER + STRIP + MUSIC

/** Remembered here as well, for browsers that keep nothing. */
let chosen = 0
const chosenHeight = () => chosen || Number(storage.get('timeline-height'))
export function keepHeight(height: number) {
  chosen = height
  storage.set('timeline-height', String(height))
}

/** The height somebody chose, or else one that shows what there is without taking the picture's place. */
export function openingHeight(rows: number): number {
  const needed = BARS + Math.min(ROWS, rows) * ROW
  return chosenHeight() || Math.max(PLAIN, Math.min(innerHeight * 0.4, needed))
}

/** The height once there are more rows. It grows only once, because the picture above gives way for it. */
export function grownHeight(height: number, rows: number): number {
  if (chosenHeight() || BARS + rows * ROW <= height) return height
  return Math.max(height, openingHeight(ROWS))
}

/* ------------------------------------------------------------------- time */

export const onFrameGrid = (t: number) => {
  const { fps } = useEditor.getState().project.canvas
  return Math.round(t * fps) / fps
}

/** How close, in pixels, counts as touching. */
const MAGNET = 7

/**
 * Nudges `times` so one of them lands on the nearest target, if any is within
 * reach. Returns the shift and where it landed.
 */
export function snap(
  times: readonly number[],
  targets: readonly number[],
  pixels = MAGNET,
): { by: number; at: number | null } {
  const reach = pixels / pps()
  let by = 0
  let at: number | null = null
  let best = reach
  for (const t of times) {
    for (const target of targets) {
      const d = target - t
      if (Math.abs(d) < best) {
        best = Math.abs(d)
        by = d
        at = target
      }
    }
  }
  return { by, at }
}

/* ------------------------------------------------------------------ edits */

/**
 * A drag that changes the project many times and undoes as one step. Every
 * change is computed from `project`, how things were when it began. While
 * `live` the preview stays quick instead of refining.
 */
export function startEdit(live = true) {
  const step = new Step()
  const settle = () => getEngine()?.setLive(useEditor.getState().playing)
  if (live) getEngine()?.setLive(true)
  return {
    project: useEditor.getState().project,
    set: (recipe: (draft: Project) => void) => step.commit(recipe),
    end: settle,
    cancel() {
      step.cancel()
      settle()
    },
  }
}

export type Edit = ReturnType<typeof startEdit>

interface PointerWork {
  /** Near the ends of the lanes, roll them along. */
  rolls?: boolean
  /** `dx` and `dy` count from where the press began, and `dx` includes what the lanes have scrolled since. */
  move(e: PointerEvent, dx: number, dy: number): void
  end(moved: boolean): void
  /** Escape, or the system taking the pointer away. */
  cancel?(): void
}

/** Pixels a pointer may wander and still count as a click. */
const SLOP = 3
const TOUCH_SLOP = 6

/** Width of the zone at either end that scrolls the lanes, and the most they scroll in a frame. */
const ROLL = 28
const FASTEST = 18

/** Takes back every press under way, for when a second finger makes it a pinch. */
const underWay = new Set<(cancelled: boolean) => void>()

interface Press {
  currentTarget: Element
  clientX: number
  clientY: number
  pointerId: number
  pointerType?: string
}

/** Follows one press until it ends. Moves arrive once it is clearly a drag. */
export function followPointer(e: Press, work: PointerWork) {
  const el = e.currentTarget
  const { clientX, clientY, pointerId } = e
  const slop = e.pointerType === 'touch' ? TOUCH_SLOP : SLOP
  const lanes = scroller.current
  const from = lanes?.scrollLeft ?? 0
  let moved = false
  let last: PointerEvent
  let frame = 0
  const move = (ev: PointerEvent) => {
    const dx = ev.clientX - clientX
    const dy = ev.clientY - clientY
    if (!moved && Math.hypot(dx, dy) < slop) return
    moved = true
    last = ev
    work.move(ev, dx + (lanes?.scrollLeft ?? 0) - from, dy)
    if (work.rolls) frame ||= requestAnimationFrame(roll)
  }
  const roll = () => {
    frame = 0
    if (!lanes) return
    const v = useView.getState()
    const x = last.clientX - lanes.getBoundingClientRect().left - v.gutter
    const way = last.clientX - clientX
    // Only the way the hand went: what is picked up at the very edge should not run off.
    const over = way < 0 ? Math.min(0, x - ROLL) : Math.max(0, x - v.lanes + ROLL)
    const before = lanes.scrollLeft
    if (over) scrollTo(before + Math.min(FASTEST, Math.max(-FASTEST, over / 3)))
    if (lanes.scrollLeft !== before) move(last)
  }
  const stop = holdPointer(el, pointerId, move, (cancelled) => {
    underWay.delete(stop)
    cancelAnimationFrame(frame)
    if (cancelled && work.cancel) work.cancel()
    else work.end(moved)
  })
  underWay.add(stop)
}

/** Two fingers zoom the lanes and move them along. A trackpad scrolls by itself, so there they only zoom. */
export function followPinch(el: HTMLElement): () => void {
  let last: { x: number; gap: number } | null = null
  const read = ({ touches: [a, b] }: TouchEvent) => ({
    x: (a.clientX + b.clientX) / 2 - el.getBoundingClientRect().left - useView.getState().gutter,
    gap: Math.max(24, Math.abs(a.clientX - b.clientX)),
  })
  const start = (e: TouchEvent) => {
    if (e.touches.length !== 2) return
    for (const stop of [...underWay]) stop(true)
    last = read(e)
  }
  const move = (e: TouchEvent) => {
    if (!last || e.touches.length !== 2) return
    e.preventDefault()
    const now = read(e)
    zoomBy(now.gap / last.gap, last.x)
    scrollTo(el.scrollLeft + last.x - now.x)
    last = now
  }
  const end = () => {
    last = null
  }
  const pinched = onTrackpadPinch(el, (ratio, at) => {
    if (!last) zoomBy(ratio, at.clientX - el.getBoundingClientRect().left - useView.getState().gutter)
  })
  el.addEventListener('touchstart', start, { passive: true })
  el.addEventListener('touchmove', move, { passive: false })
  el.addEventListener('touchend', end)
  el.addEventListener('touchcancel', end)
  return () => {
    el.removeEventListener('touchstart', start)
    el.removeEventListener('touchmove', move)
    el.removeEventListener('touchend', end)
    el.removeEventListener('touchcancel', end)
    pinched()
  }
}
