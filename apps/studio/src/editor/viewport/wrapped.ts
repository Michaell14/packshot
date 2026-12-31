import type { TextLayer } from '@packshot/core'
import { type MeasureText, EM, fontOf, isRightToLeft, layoutText } from '@/engine/layers/layout'

/**
 * Text with its line breaks spelled out, for a field that lies on the picture.
 * The picture sets lines of even length, which no browser does the same way, so
 * the field is told where each of them ends.
 */
export interface Wrapped {
  /** What the field holds: the words, with a break where the picture starts a new line. */
  shown: string
  /** The breaks that are not in the text itself, and the space each stands for. That is empty between two Chinese characters. */
  breaks: { at: number; stands: string }[]
}

export function wrapped(layer: TextLayer, aspect: number, measure: MeasureText): Wrapped {
  const { text } = layer
  // Lines that run right to left are set by the browser as a whole.
  if (layer.width <= 0 || isRightToLeft(text)) return { shown: text, breaks: [] }
  const breaks: Wrapped['breaks'] = []
  let shown = ''
  let from = 0
  let row = Number.NaN
  for (const word of layoutText(layer, aspect, measure).words) {
    const at = text.indexOf(word.text, from)
    if (at < 0) return { shown: text, breaks: [] }
    const gap = text.slice(from, at)
    if (word.y !== row && !Number.isNaN(row) && !gap.includes('\n')) {
      const stands = gap.slice(-1)
      shown += gap.slice(0, gap.length - stands.length)
      breaks.push({ at: shown.length, stands })
      shown += '\n'
    } else shown += gap
    shown += word.text
    row = word.y
    from = at + word.text.length
  }
  return { shown: shown + text.slice(from), breaks }
}

/** A place in the field as a place in the text. */
export const inText = ({ breaks }: Wrapped, at: number) => at - breaks.filter((b) => !b.stands && b.at < at).length

/** A place in the text as a place in the field. */
export function inField({ breaks }: Wrapped, at: number): number {
  let out = at
  for (const b of breaks) if (!b.stands && b.at < out) out++
  return out
}

/** The text after somebody typed in the field, which now holds `shown` with the caret at `caret`. */
export function typed(before: Wrapped, shown: string, caret: number): { text: string; caret: number } {
  const [a, b] = [before.shown, shown]
  const longer = b.length - a.length
  // What stands behind the caret was there before. That tells two equal characters beside each other apart.
  let tail = 0
  const most = Math.min(a.length, b.length - caret)
  while (tail < most && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++
  const end = a.length - tail
  let head = 0
  while (head < Math.min(end, b.length - tail) && a[head] === b[head]) head++
  let text = ''
  let from = 0
  let place = caret
  for (const { at, stands } of before.breaks) {
    if (at >= head && at < end) continue
    const now = at < head ? at : at + longer
    text += b.slice(from, now) + stands
    if (!stands && now < caret) place--
    from = now + 1
  }
  text += b.slice(from)
  // Between two Chinese characters there is nothing a break could stand for, so taking one away is meant for the character.
  const lost = longer === -1 && before.breaks.some(({ at, stands }) => !stands && at >= head && at < end)
  return lost ? { text: text.slice(0, place - 1) + text.slice(place), caret: place - 1 } : { text, caret: place }
}

/** The place in the field nearest to a point of the text block, both in ems from its top left corner. */
export function placeAt(layer: TextLayer, aspect: number, measure: MeasureText, x: number, y: number): number {
  const { shown } = wrapped(layer, aspect, measure)
  const { width } = layoutText(layer, aspect, measure)
  const font = fontOf(layer)
  const widthOf = (s: string) => measure(s, font) / EM + layer.tracking * [...s].length
  const lines = shown.split('\n')
  const row = Math.min(lines.length - 1, Math.max(0, Math.floor(y / layer.leading)))
  const line = lines[row]
  const start = (width - widthOf(line)) * { left: 0, center: 0.5, right: 1 }[layer.align]
  let best = 0
  for (let i = 1; i <= line.length; i++) if (Math.abs(start + widthOf(line.slice(0, i)) - x) < Math.abs(start + widthOf(line.slice(0, best)) - x)) best = i
  return lines.slice(0, row).reduce((sum, l) => sum + l.length + 1, 0) + best
}
