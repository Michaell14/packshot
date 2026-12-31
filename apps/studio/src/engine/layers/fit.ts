import type { Layer, Shot, TextLayer } from '@packshot/core'
import { fontEpoch, measureText } from './fonts'
import { type MeasureText, layoutText } from './layout'

/** Sets words of somebody's own in a text that was designed for others, so they keep to the room it was given. */

/** As small as a text gets by itself, as a share of its size. */
const SMALLEST = 0.6
/** A size that is still a headline. Words as large as a poster may come down to it, however far that is. */
const HEADLINE = 0.08
const STEP = 0.0125
/** How much higher than the words before a text may get at its full size, and one that had a single line. */
const HIGHER = 1.25
const SECOND_LINE = 1.6
/** Lines at full size for words nothing was designed for, and at any size for one line behind a device. */
const LINES = 2
/** Kept free at the edge of the frame. */
const MARGIN = 0.04
/** Degrees from which the edge of the frame says nothing about how long a line may be. */
const TURNED = 5

/** Words this close to the middle of the frame, as a share of its height, have no side that a device leaves free. */
const MIDDLE = 0.05

export type Setting = Pick<TextLayer, 'size' | 'width' | 'y'>

/** Width of the longest line, as a fraction of the frame. */
const longestLine = (layer: TextLayer, aspect: number, measure: MeasureText) =>
  (layoutText({ ...layer, width: 0 }, aspect, measure).width * layer.size) / aspect

/** Lines broken by hand that take this much of the width they have are as long as they may be. */
const FULL = 0.9

/** Room for the lines of a text: its width, the column its own line breaks made, or up to the edge of the frame. */
function columnOf(before: TextLayer, aspect: number, measure: MeasureText): number {
  const longest = longestLine(before, aspect, measure)
  const { x, align, width } = before
  if (width) return before.text.includes('\n') && longest > width * FULL ? Math.min(width, longest) : width
  const free = { center: 2 * Math.min(x, 1 - x) - 2 * MARGIN, left: 1 - x - MARGIN, right: x - MARGIN }[align]
  if (Math.abs(before.rotation) > TURNED) return Math.max(longest, 0.1)
  // A line that already ran past the edge was meant to.
  return before.text.includes('\n') ? longest * 1.05 : Math.max(free, longest, 0.1)
}

/** The most a text may take of the height of the frame. */
function heightOf(before: TextLayer, aspect: number, measure: MeasureText): number {
  const line = before.size * before.leading
  const had = before.text ? layoutText(before, aspect, measure).height * before.size : line
  const most = before.text ? had * (Math.round(had / line) <= 1 ? SECOND_LINE : HIGHER) : line * LINES
  if (Math.abs(before.rotation) > TURNED) return most
  // It grows to both sides, and words that were in the picture do not leave it at the top.
  return Math.max(had, Math.min(most, 2 * Math.min(before.y, 1 - before.y) - MARGIN))
}

/**
 * How far words behind a device move so that their outer edge stays where it was. The device covers the inner one, and
 * with it the last line of a longer text.
 */
function outwards({ depth, rotation, y }: TextLayer, had: number, height: number): number {
  if (depth !== 'behind' || Math.abs(rotation) > TURNED || Math.abs(y - 0.5) < MIDDLE) return 0
  return ((height - had) / 2) * Math.sign(0.5 - y)
}

/** The setting a text is drawn in: a longer one than it was made for first breaks, then shrinks. */
export function fitText(layer: TextLayer, aspect: number, measure: MeasureText): Setting {
  const { text, fit, size } = layer
  const set = { size, width: layer.width, y: layer.y }
  if (fit === null || fit === text || !text.trim()) return set
  const before = { ...layer, text: fit }
  const column = columnOf(before, aspect, measure)
  if (longestLine(layer, aspect, measure) > column) set.width = Math.min(2, column)
  const most = heightOf(before, aspect, measure)
  const had = fit ? layoutText(before, aspect, measure).height : layer.leading
  const rows = layer.depth === 'behind' ? Math.max(had, LINES * layer.leading) : Infinity
  const holds = (share: number) => {
    const { words, width, height } = layoutText({ ...layer, ...set, size: size * share }, aspect, measure)
    return (
      height <= rows + 1e-6 && height * size * share <= most + 1e-6 && words.every((w) => w.width <= width + 1e-6)
    )
  }
  const least = Math.min(SMALLEST, HEADLINE / size)
  let share = 1
  while (share > least && !holds(share)) share = Math.max(least, share - STEP)
  const { height } = layoutText({ ...layer, ...set, size: size * share }, aspect, measure)
  return { ...set, size: size * share, y: layer.y + outwards(layer, had * size, height * size * share) }
}

const settings = new WeakMap<TextLayer, Setting & { aspect: number; epoch: number }>()

/**
 * A layer as it is drawn, with its text in the size that fits. `base` is the
 * layer as it is stored, without its animation: words that come flying in are
 * as large on the way as where they stop.
 */
export function fitted<L extends Layer>(layer: L, base: Layer, aspect: number): L {
  if (layer.type !== 'text' || base.type !== 'text' || base.fit === null || base.fit === base.text) return layer
  let set = settings.get(base)
  if (set?.aspect !== aspect || set.epoch !== fontEpoch()) {
    set = { ...fitText(base, aspect, measureText), aspect, epoch: fontEpoch() }
    settings.set(base, set)
  }
  if (set.size === base.size && set.width === base.width && set.y === base.y) return layer
  const size = (layer.size * set.size) / base.size
  return { ...layer, size, width: layer.width === base.width ? set.width : layer.width, y: layer.y + set.y - base.y }
}

/** A shot at a moment with its texts in the size they are drawn in. `base` is the shot as it is stored. */
export function withFittedText(shot: Shot, base: Shot, aspect: number): Shot {
  const layers = shot.layers.map((l, i) => fitted(l, base.layers[i], aspect))
  return layers.some((l, i) => l !== shot.layers[i]) ? { ...shot, layers } : shot
}
