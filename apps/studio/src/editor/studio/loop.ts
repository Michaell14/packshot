import { BACKDROP_LOOP_SECONDS } from '@packshot/core'

/** The fastest a backdrop can move. */
export const TOP_SPEED = 5
/** Longer than this, nobody wants a shot to be for the sake of its backdrop. */
const LONGEST_LOOP = 60

/** What closes the loop of a moving backdrop: another speed, or another length for the shot. */
export function loopsFor(speed: number, duration: number) {
  /** The speed at which the pattern goes round once in the shot. */
  const once = BACKDROP_LOOP_SECONDS / duration
  // With some slack: the slowest loop of a very short shot may round to a hair above.
  const most = Math.floor(TOP_SPEED / once + 1e-6)
  const rounds = speed / once
  const length = speed > 0 ? (Math.max(1, Math.round(rounds)) * BACKDROP_LOOP_SECONDS) / speed : Infinity
  return {
    closed: Math.abs(rounds - Math.round(rounds)) < 1e-4,
    speed: most ? Math.min(TOP_SPEED, Math.min(most, Math.max(1, Math.round(rounds))) * once) : null,
    length: length <= LONGEST_LOOP ? length : null,
  }
}
