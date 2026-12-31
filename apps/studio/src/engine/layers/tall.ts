import { MathUtils } from 'three'
import type { Half, Placed, Rect } from './arrange'

/** How words and a wide device share the height of a tall frame. All lengths count in half the short side of the frame. */

const { clamp } = MathUtils

/** Pages that cover less of a tall frame leave it empty. */
export const EMPTY = 1 / 3
/** Highest a device may be in a layout that is about width: for its width, or in a very tall frame for that. */
export const HIGHEST = { wide: 1.2, tall: 0.62 }
/** A laptop that runs out of the frame: how wide its screen is, how much of the keyboard is seen, what the page gains. */
export const CUT = { w: 0.88, least: 0.45, most: 0.7, gain: 1.4 }
/** Least room between words and a device, and at the ends of the frame. */
const SPACE = { gap: 0.16, edge: 0.22 }
/**
 * Share of the room above a device without words. One that stands is low in the picture. One seen lying, or on a shelf with
 * as much wall under it as over it, is in the middle. Several of them with `words` over them sit a little low together.
 */
export const ABOVE_IT = { standing: 0.64, middle: 0.54, words: 0.56 }

/** Small print in a corner of the frame, by the measure `arrange` leaves it there. */
export const isCorner = ({ x0, y0, x1, y1 }: Rect, { w, h }: Half) =>
  x1 - x0 < 0.7 * w && y1 - y0 < 0.24 * h && Math.min(x0 + w, w - x1) < 0.3 && Math.min(y0 + h, h - y1) < 0.3

/**
 * Shares out the height of a tall frame among words, what stands under them and more words below. Says where the words
 * start and where the middle of the device is, from the top down, and how much smaller it has to be. With a `deck` it
 * runs out of the frame at the bottom, with part of that to be seen. `alone` is the share of the room above it when
 * there are no words.
 */
export function columnOf(full: number, over: number, height: number, under: number, deck: number, alone: number) {
  const gaps = Number(over > 0) + Number(under > 0)
  const room = full - over - under - SPACE.gap * gaps - SPACE.edge * (deck ? 1 : 2)
  const seen = deck && deck * clamp((room - height) / deck, CUT.least, CUT.most)
  const scale = Math.min(1, room / (height + seen))
  const left = full - over - under - (height + seen) * scale
  const gap = deck ? left / 2 : clamp(0.22 * left, SPACE.gap, 0.1 * full)
  // Under words both together sit a little high.
  const share = deck ? 1 : gaps ? (under ? 0.5 : 0.45) : alone
  const top = (left - gap * gaps) * share
  const start = top + (over && over + gap)
  return { over: top, middle: start + (height * scale) / 2, under: start + height * scale + gap, scale }
}

/* --------------------------------------------------------------- closer */

/** Shares of a wide page that stay in the picture when a side of it leaves: at least, by itself, and when asked for. */
export const KEEPS = { least: 0.64, most: 0.78, asked: 0.9, step: 0.02 }

/** The shares to try, the closest first. Only where none leaves room for the words they may begin higher. */
export function sharesFrom(needed: number, most: number): [share: number, high: boolean][] {
  const first = Math.max(KEEPS.least, needed)
  const steps = Math.max(0, Math.ceil((most - first) / KEEPS.step))
  const shares = Array.from({ length: steps + 1 }, (_, i) => Math.min(most, first + i * KEEPS.step))
  return [false, true].flatMap((high) => shares.map((share): [number, boolean] => [share, high]))
}

/** What carries a page: the keyboard of a laptop, the foot of a display, or nothing. */
export type Below = 'deck' | 'foot' | 'nothing'

/**
 * Room over the words, and between them and the device, as shares of the height: the least and the best. Apps lay their
 * controls over the top of a story, so words that begin higher than `clear` cost more than a little of the page.
 */
const OVER = { least: 0.065, clear: 0.105, best: 0.115 }
const GAP = { least: 0.045, best: 0.065 }

export interface Close {
  full: number
  /** Heights of the words over and under the device, 0 for none. */
  over: number
  under: number
  /** Height of the page, and of what is below it. */
  page: number
  rest: number
  below: Below
  /** Seen lying from above, which looks best in the middle of its room. */
  lying: boolean
  /** Height at the top that small print has for itself. */
  taken: number
  /** Whether words may begin a little higher than they should. */
  high: boolean
}

/** Where the words start and the page does, from the top down, or null where all of it is too high. */
export function closeColumn({ full, over, under, page, rest, below, lying, taken, high }: Close) {
  const [least, most] = {
    deck: [0.16 * page, 0.72 * rest],
    foot: [0.6 * rest, rest + 0.05 * full],
    nothing: [0.065 * full, 0.1 * full],
  }[below]
  const foot = OVER.least * full
  const head = (over ? (high ? OVER.least : OVER.clear) : GAP.least) * full
  const end = under ? rest + GAP.least * full + under + foot : least
  const first = Math.max(taken && taken + GAP.least * full, head)
  let spare = full - first - (over && over + GAP.least * full) - page - end
  if (spare < 0) return null
  const take = (wanted: number) => {
    const taken = clamp(wanted, 0, spare)
    spare -= taken
    return taken
  }
  let top = first + (over && take(OVER.best * full - first))
  let gap = over && GAP.least * full + take((GAP.best - GAP.least) * full)
  if (!under) take(most - least)
  if (over) {
    top += spare * (below === 'deck' ? 0.6 : 0.45)
    gap += spare * (below === 'deck' ? 0.4 : 0.2)
  } else top += spare * (under ? 0.5 : below !== 'nothing' ? 1 : lying ? 0.5 : 0.62)
  return { over: top, page: top + over + gap, under: full - foot - under - (under && spare * 0.3) }
}

/** Where a block of words starts and how high it is. */
export function blockOf(items: Placed[]) {
  const y0 = Math.min(...items.map((i) => i.y - i.h / 2))
  return items.length ? { y0, h: Math.max(...items.map((i) => i.y + i.h / 2)) - y0 } : { y0: 0, h: 0 }
}
