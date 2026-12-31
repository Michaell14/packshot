import { clamp } from './layout'

/** Milliseconds for one to go, and as many for the next to come. */
const LONG = 150

/**
 * Two things take turns in one place: the one that is there goes, and only then the next one comes. This is how the
 * words get to other lines. If they moved there, they would run across each other.
 */
export class Relay<T> {
  private start = -2 * LONG

  constructor(
    private now: T,
    private before = now,
  ) {}

  /** What is there at this time, and from 0 to 1 how much of it. */
  at(time: number): { seen: T; share: number } {
    const x = clamp((time - this.start) / LONG, 0, 2)
    return x < 1 ? { seen: this.before, share: 1 - x } : { seen: this.now, share: x - 1 }
  }

  to(next: T, time: number) {
    if (next === this.now) return
    const { seen, share } = this.at(time)
    // One that has not quite gone yet only has to come back.
    this.start = time - (seen === next ? 1 + share : 1 - share) * LONG
    this.before = seen
    this.now = next
  }
}
