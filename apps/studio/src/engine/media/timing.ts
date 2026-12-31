/**
 * Added before looking up a frame. Containers round timestamps, WebM to whole
 * milliseconds, so a frame can start slightly later than its exact time.
 */
export const FRAME_NUDGE = 0.00075

/** Tells playback from scrubbing by comparing project time with the wall clock. */
export class PlayClock {
  private time = 0
  private wall = 0
  private streak = 0

  /** Reports the time on screen. `now` is in milliseconds. */
  observe(time: number, now: number) {
    const dt = time - this.time
    const dw = (now - this.wall) / 1000
    if (dt === 0) {
      // The page may draw the same moment twice while playing. A longer rest means paused.
      if (dw > 0.12) this.streak = 0
      return
    }
    this.streak = dt > 0 && dt > dw * 0.4 && dt < dw * 2.5 ? this.streak + 1 : 0
    this.time = time
    this.wall = now
  }

  get playing() {
    return this.streak >= 2
  }
}
