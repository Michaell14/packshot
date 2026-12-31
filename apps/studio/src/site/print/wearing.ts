import type { Shown } from './intake'

/** The visitor's own screenshot, for whatever on the page can show it. */

let own: Shown | null = null
const seats = new Set<(own: Shown | null) => void>()

/** Tells `seat` what there is now, null for the sample, and again whenever that changes, until the signal ends it. */
export function whenWorn(seat: (own: Shown | null) => void, signal?: AbortSignal) {
  seats.add(seat)
  signal?.addEventListener('abort', () => seats.delete(seat))
  seat(own)
}

export function wear(next: Shown | null) {
  own = next
  for (const seat of seats) seat(next)
}
