import { spokenTime } from '../../editor/timeline/clock'
import { createClock } from '../clock'
import { steady } from '../steady'
import { clamp01, frameAt, type Move, mix, type Rect } from './view'

export type Box = [x: number, y: number, w: number, h: number]

/** Where things are in the picture of the editor, in fractions of it. Written by `scripts/site-editor.mjs`. */
export interface Places {
  picture: Box
  clock: Box
  play: Box
  /** The bar of the shot, from the first moment to the last. */
  shot: Box
  /** Everything the playhead runs over. */
  lanes: Box
  /** The small picture of the file on the phone, and the line with its name and size. */
  media?: Box | null
  file?: Box | null
}

export const inside = ([x, y, w, h]: Box, r: Rect): Rect => ({
  x: r.x + x * r.w,
  y: r.y + y * r.h,
  w: w * r.w,
  h: h * r.h,
})

/** Width of the part of the playhead that can be grabbed. */
const GRIP = 44

/** The live parts of the editor's picture: a playhead to drag, a play button and the clock. */
export class Deck {
  /** Position on the timeline, 0 to 1, and where it is going. */
  at = 1
  private goal = 1
  private started = 0
  private readonly clock: HTMLOutputElement
  private readonly time: ReturnType<typeof createClock>
  private readonly play: HTMLButtonElement
  private readonly playhead: HTMLInputElement

  constructor(
    readonly root: HTMLElement,
    private readonly places: Places,
    private readonly move: Move,
    wake: () => void,
    signal: AbortSignal,
  ) {
    this.clock = root.querySelector('output')!
    this.time = createClock(move.fps)
    this.clock.replaceChildren(this.time.face)
    this.play = root.querySelector('button')!
    this.playhead = root.querySelector('input')!
    const { play, playhead } = this
    steady(playhead, signal)
    playhead.addEventListener('input', () => {
      this.stop()
      this.goal = Number(playhead.value) / 1000
      wake()
    }, { signal })
    play.addEventListener('click', () => {
      if (this.started) return this.stop()
      this.started = performance.now() - (this.at < 1 ? this.at * move.duration * 1000 : 0)
      play.setAttribute('aria-pressed', 'true')
      wake()
    }, { signal })
  }

  place(width: number, height: number) {
    const page = { x: 0, y: 0, w: width, h: height }
    const lanes = inside(this.places.lanes, page)
    const shot = inside(this.places.shot, page)
    set(this.clock, inside(this.places.clock, page))
    this.clock.style.fontSize = `${this.places.clock[3] * height * 0.78}px`
    set(this.play, inside(this.places.play, page))
    // The middle of the grip runs from the first moment of the shot to the last.
    set(this.playhead, { x: shot.x - GRIP / 2, y: lanes.y, w: shot.w + GRIP, h: lanes.h })
    this.root.hidden = false
  }

  /** Back to the last frame, which is the one the page itself has arrived at. */
  rest() {
    if (this.started) this.stop()
    this.goal = 1
  }

  /** Returns whether there is still something moving. */
  tick(now: number, ease: number): boolean {
    if (this.started) {
      this.goal = this.at = clamp01((now - this.started) / 1000 / this.move.duration)
      if (this.at === 1) this.stop()
    }
    this.at = mix(this.at, this.goal, ease)
    if (Math.abs(this.at - this.goal) < 1e-4) this.at = this.goal
    return this.started > 0 || this.at !== this.goal
  }

  /** The frame under the playhead. */
  frame() {
    return this.at === 1 ? this.move.frames.length - 1 : frameAt(this.move.frames, this.at * this.move.duration)
  }

  /** Playhead and clock always say where the picture is. The hand that drags is ahead of it for a moment. */
  show() {
    const seconds = this.at * this.move.duration
    const value = String(Math.round(this.goal * 1000))
    if (this.playhead.value !== value) this.playhead.value = value
    this.playhead.setAttribute('aria-valuetext', spokenTime(seconds, this.move.fps))
    this.time.show(seconds)
  }

  private stop() {
    this.started = 0
    this.play.setAttribute('aria-pressed', 'false')
  }
}

const set = (el: HTMLElement, { x, y, w, h }: Rect) =>
  Object.assign(el.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` })
