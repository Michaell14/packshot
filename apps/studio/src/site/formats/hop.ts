import { mixed, type Place } from './layout'

/** Long enough to see where something goes, and over before the hand has pulled much further. */
const LONG = 320

/**
 * Moves something to a new place that it cannot get to bit by bit, like a phone that goes from beside the words to below
 * them. What is left of the way is added to wherever it belongs now, so the frame can change its shape at the same time.
 */
export class Hop {
  private left: Place = [0, 0, 0]
  private start = -LONG

  /** It was seen at `seen` and belongs at `now`. */
  from(seen: Place, now: Place, time: number) {
    this.left = [seen[0] - now[0], seen[1] - now[1], seen[2] - now[2]]
    this.start = time
  }

  /** 0 at the start and 1 when it has arrived. */
  done(time: number) {
    const x = Math.min(1, Math.max(0, (time - this.start) / LONG))
    return 1 - (1 - x) ** 3
  }

  apply(now: Place, time: number): Place {
    const [x, y, size] = this.left
    return mixed(now, [now[0] + x, now[1] + y, now[2] + size], 1 - this.done(time))
  }
}
