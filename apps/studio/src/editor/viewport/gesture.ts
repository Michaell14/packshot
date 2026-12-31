import { getEngine } from '@/store/engine'
import { Step } from '@/store/step'
import { useEditor, whileUnderway } from '@/store/store'

/**
 * One continuous interaction: a drag, a pinch, a camera move.
 *
 * Writes go through `setValues`, so animated fields get keyframes. However many
 * fields it touches and however long it lasts, it leaves a single undo step, or
 * none when it is cancelled. Pointer events can arrive faster than the display
 * refreshes, so only the first write in a frame is immediate and the rest wait
 * for the next one.
 */
export class Gesture extends Step {
  private pending: Record<string, unknown> | null = null
  private frame = 0

  constructor() {
    super()
    getEngine()?.setLive(true)
  }

  override set(values: Record<string, unknown>) {
    if (this.frame) {
      this.pending = { ...this.pending, ...values }
      return
    }
    super.set(values)
    this.frame = requestAnimationFrame(this.flush)
  }

  /** What still waits goes first, or it would land in what this leaves. */
  override commit(recipe: Parameters<Step['commit']>[0]) {
    if (this.pending) super.set(this.pending)
    this.pending = null
    super.commit(recipe)
  }

  override end() {
    if (this.pending) super.set(this.pending)
    this.rest()
  }

  override cancel() {
    super.cancel()
    this.rest()
  }

  private rest() {
    cancelAnimationFrame(this.frame)
    this.pending = null
    this.frame = 0
    getEngine()?.setLive(useEditor.getState().playing)
  }

  private flush = () => {
    this.frame = 0
    const next = this.pending
    this.pending = null
    if (next) this.set(next)
  }
}

/** The person has asked their system for less movement. */
export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

/** A move that goes on by itself, as one undo step. */
interface Travel {
  /** Ends it where it is. */
  stop(): void
  /** Takes it to its end at once. */
  arrive(): void
}

/** Sets fields of the current shot frame by frame, `at(k)` on the way from 0 to 1 and `end` when it is there. */
export function travel(ms: number, at: (k: number) => Record<string, unknown>, end: Record<string, unknown>): Travel {
  const gesture = new Gesture()
  const start = performance.now()
  let frame = 0
  const stop = () => {
    if (!frame) return
    cancelAnimationFrame(frame)
    frame = 0
    arrived()
    gesture.end()
  }
  const arrive = () => {
    if (frame) gesture.set(end)
    stop()
  }
  const tick = (now: number) => {
    const k = Math.min(1, Math.max(0, (now - start) / ms))
    if (k === 1) return arrive()
    gesture.set(at(k))
    frame = requestAnimationFrame(tick)
  }
  const arrived = whileUnderway(arrive)
  frame = requestAnimationFrame(tick)
  if (reducedMotion.matches) arrive()
  return { stop, arrive }
}

let flight: Travel | null = null

/** Eases fields of the current shot to new values, as one undo step. */
export function glide(from: Record<string, number>, to: Record<string, number>, ms = 420) {
  stopGlide()
  const at = (x: number) => {
    const k = 1 - (1 - x) ** 4
    return Object.fromEntries(Object.keys(to).map((p) => [p, from[p] + (to[p] - from[p]) * k]))
  }
  flight = travel(ms, at, to)
}

/** Hands control back at once when the person grabs the camera mid-move. */
export function stopGlide() {
  flight?.stop()
  flight = null
}
