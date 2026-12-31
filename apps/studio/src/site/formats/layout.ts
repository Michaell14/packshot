import type { Format } from './places'

/** Where things are in a frame of any shape. Plain arithmetic, no DOM. */

/**
 * Something in a frame: across and down as fractions of it, and a length as a fraction of the side of a square with the
 * same area. Measured like that, nothing changes its size only because a frame gets flatter.
 */
export type Place = [x: number, y: number, size: number]

/** A box in the pixels of a file. */
export type Cell = [x: number, y: number, w: number, h: number]

export interface Frame {
  ratio: number
  /** Middle of the front of the phone, and its height. */
  phone: Place
  /** Goes up by one where the words change sides, from beside the phone to above it. */
  side: number
}

export interface Layout extends Frame {
  /** Upper left corner of the words, and one em. */
  words: Place
  /** Which of `lines` the words are broken into. */
  lines: number
}

/** What `scripts/site-formats.mjs` finds out about the picture while it renders it. */
export interface Measured {
  /** The picture as Packshot lays it out for each format, from the widest to the tallest. */
  formats: Layout[]
  /** Ways to break the words into lines: where the base line of each word starts, in ems from the corner. */
  lines: [x: number, y: number][][]
  /** The words as one picture. */
  letters: {
    /** Pixels in one em. */
    em: number
    /** The box of each word, and the start of its base line in it. */
    cells: { box: Cell; at: [x: number, y: number] }[]
  }
  /** What the paint of the letters leaves of the light on the wall. */
  ink: string
  /** Pictures without the words, along the way from the widest format to the tallest. */
  frames: Frame[]
}

export interface Picture extends Measured {
  formats: (Layout & Format)[]
}

/** Neighbouring formats that have something in common: the first of them and the last. */
export type Run = [first: number, last: number]

export const mix = (a: number, b: number, k: number) => a + (b - a) * k
export const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v))
export const mixed = (a: Place, b: Place, k: number): Place => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)]
/** How far a shape is on its way from one to another. Twice as wide is as far as twice as tall. */
export const along = (from: number, to: number, ratio: number) => Math.log(ratio / from) / Math.log(to / from)

/** The format whose shape is the closest. */
export function closest(formats: { ratio: number }[], ratio: number): number {
  const far = (i: number) => Math.abs(Math.log(formats[i].ratio / ratio))
  return formats.reduce((best, _, i) => (far(i) < far(best) ? i : best), 0)
}

/** The formats around the closest one that share a trait with it. */
export function runAt(formats: Layout[], ratio: number, trait: 'side' | 'lines'): Run {
  let first = closest(formats, ratio)
  let last = first
  const same = formats[first][trait]
  while (formats[first - 1]?.[trait] === same) first--
  while (formats[last + 1]?.[trait] === same) last++
  return [first, last]
}

/**
 * Where something is in a frame of this shape, going by the formats of a run. Beyond the last of them it stays where it
 * was, and small enough to fit both ways.
 */
export function placeAt(formats: Layout[], key: 'phone' | 'words', [first, last]: Run, ratio: number): Place {
  let i = first
  while (i < last - 1 && formats[i + 1].ratio > ratio) i++
  const [a, b] = [formats[i], formats[Math.min(i + 1, last)]]
  if (ratio <= a.ratio && ratio >= b.ratio) return a === b ? a[key] : mixed(a[key], b[key], along(a.ratio, b.ratio, ratio))
  const end = ratio > a.ratio ? a : b
  const [x, y, size] = end[key]
  return [x, y, size * Math.exp(-Math.abs(Math.log(ratio / end.ratio)) / 2)]
}

/** The base line of every word in a frame of this shape, broken into lines like in the formats of a run. */
export function wordsAt({ formats, lines }: Picture, run: Run, ratio: number): Place[] {
  const [x, y, em] = placeAt(formats, 'words', run, ratio)
  const flat = Math.sqrt(ratio)
  return lines[formats[run[0]].lines].map(([right, down]) => [x + (right * em) / flat, y + down * em * flat, em])
}
