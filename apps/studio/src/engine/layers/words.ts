import type { Layer } from '@packshot/core'
import type { Half, Item, Rect, Setting } from './arrange'
import { type MeasureText, layoutText } from './layout'
import { type Point, boundsOf } from './view'

/** Layers as things to arrange: which belong together, and how large text is set in the room there is. */

/** Layers that belong together, such as a pill of glass and the words on it. They keep their arrangement. */
export interface Group {
  layers: Layer[]
  boxes: Rect[]
}

const areaOf = (r: Rect) => Math.max(0, r.x1 - r.x0) * Math.max(0, r.y1 - r.y0)
const common = (a: Rect, b: Rect) =>
  areaOf({
    x0: Math.max(a.x0, b.x0),
    y0: Math.max(a.y0, b.y0),
    x1: Math.max(Math.max(a.x0, b.x0), Math.min(a.x1, b.x1)),
    y1: Math.max(Math.max(a.y0, b.y0), Math.min(a.y1, b.y1)),
  })
export const merged = (boxes: Rect[]): Rect => boundsOf(boxes.flatMap((b): Point[] => [[b.x0, b.y0], [b.x1, b.y1]]))

export function groupsOf(layers: Layer[], boxes: Rect[], frame: Half): Group[] {
  const groups = layers.map((l, i): Group => ({ layers: [l], boxes: [boxes[i]] }))
  const wide = (b: Rect) => areaOf(b) > 0.8 * 4 * frame.w * frame.h
  const joined = (a: Group, b: Group) =>
    a.boxes.some((p, i) =>
      b.boxes.some((q, k) => {
        if (wide(p) || wide(q)) return false
        const words = a.layers[i].type === 'text' && b.layers[k].type === 'text'
        return common(p, q) > (words ? 0.4 : 0.1) * Math.min(areaOf(p), areaOf(q))
      }),
    )
  for (let i = 0; i < groups.length; i++) {
    for (let k = i + 1; k < groups.length; k++) {
      if (!joined(groups[i], groups[k])) continue
      groups[i] = { layers: [...groups[i].layers, ...groups[k].layers], boxes: [...groups[i].boxes, ...groups[k].boxes] }
      groups.splice(k, 1)
      k = i
    }
  }
  return groups
}

const HANG = { left: -1, center: 0, right: 1 } as const
export const hangOf = (l: Layer) => (l.type === 'text' ? HANG[l.align] : 0)

/** Lines of a headline. Longer text is copy, and keeps its size. */
const HEADLINE = 4
/** What one more line has to gain in size to be worth it. */
const LINE_COST = 0.12
/** Largest a line grows to on its own in a landscape frame, as a share of the height. */
const LOUDEST = 0.16
/** Shapes of frame that differ by less look alike. */
export const ALIKE = 0.15
/** How much larger words get that have a tall frame to fill, and up to which share of its width. */
const FILLING = { grow: 1.4, most: 0.15 }
/** What lines of uneven length have to gain in size to be worth it then. */
const RAGGED = 0.6

/**
 * Sets text in as few lines as let it stay large, and in no more than it has unless the frame is narrower. Only what
 * was one line can become two next to a device. Words that are `filling` take more room than they need.
 */
export function setText(
  layer: Extract<Layer, { type: 'text' }>,
  frame: Half,
  to: Half,
  measure: MeasureText,
  filling = false,
): Item['fit'] {
  const em = layer.size * 2 * frame.h
  const most = to.w > to.h ? Math.max(1, (LOUDEST * 2 * to.h) / em) : Number.POSITIVE_INFINITY
  /** With an aspect of 1 and a size of 1, `width` is the wrap in ems. */
  const block = (wrap: number) => {
    const probe = { ...layer, size: 1, width: wrap }
    const free = layoutText({ ...probe, width: 0 }, 1, measure)
    if (!wrap) return { width: free.width, lines: Math.round(free.height / layer.leading) }
    return { width: wrap, lines: Math.round(layoutText(probe, 1, measure).height / layer.leading) }
  }
  const home = (layer.width * frame.w) / frame.h / layer.size
  const { lines } = block(home)
  const open = block(0)
  const narrower = Math.log((frame.w * to.h) / (frame.h * to.w)) > ALIKE
  const mostLines = narrower ? HEADLINE : Math.max(lines, open.lines, 2)

  const longest = Math.max(0, ...layoutText({ ...layer, size: 1, width: 0 }, 1, measure).words.map((w) => w.width))

  /** Narrowest wrap that takes no more than `count` lines and cuts no word. */
  const narrowest = (count: number): number => {
    let [lo, hi] = [longest, open.width]
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2
      if (block(mid).lines > count) lo = mid
      else hi = mid
    }
    // A hair wider, so rounding never breaks a line somewhere else.
    return hi * 1.01 + 0.01
  }

  /** How much shorter than the longest line the shortest is, from 0 to 1. */
  const unevenness = (width: number) => {
    const rows = Map.groupBy(layoutText({ ...layer, size: 1, width }, 1, measure).words, (w) => w.y)
    const spans = [...rows.values()].map((row) => row.at(-1)!.x + row.at(-1)!.width - row[0].x)
    return 1 - Math.min(...spans) / Math.max(...spans)
  }

  return (maxWidth, maxHeight, grow) => {
    const setting = (scale: number, width: number, count: number, wraps: boolean): Setting => ({
      scale,
      w: width * em * scale,
      h: count * layer.leading * em * scale,
      wrap: wraps ? width * em * scale : 0,
    })
    if (lines > HEADLINE) {
      const wrap = Math.min(home || open.width, maxWidth / em)
      return setting(1, wrap, block(wrap).lines, true)
    }
    const best = (largest: number, ragged: number, least: number) =>
      Array.from({ length: mostLines + 1 - open.lines }, (_, i) => {
        const count = open.lines + i
        const wraps = i > 0
        const width = wraps ? narrowest(count) : open.width
        const scale = Math.min(largest, most, maxWidth / (width * em), maxHeight / (count * layer.leading * em))
        const cost = LINE_COST * Math.max(0, count - lines) + (ragged && ragged * unevenness(width))
        return { scale, width, count, wraps, score: scale - cost }
      })
        .filter((c) => c.scale >= least)
        .reduce((a, b) => (b.score > a.score + 1e-3 ? b : a))
    const usual = best(grow, 0, 0)
    const full = Math.max(grow, Math.min(grow * FILLING.grow, (FILLING.most * 2 * to.w) / em))
    const set = filling ? best(full, RAGGED, usual.scale) : usual
    return setting(set.scale, set.width, set.count, set.wraps)
  }
}

/** The only layer of a group, if that is text that can be set again. */
export function plainText([only, second]: Layer[]) {
  return !second && only.type === 'text' && !only.rotation ? only : null
}

/** Glass, pictures and groups only change size. */
export const setRigid =
  (box: Rect): Item['fit'] =>
  (maxWidth, maxHeight, grow) => {
    const [w, h] = [box.x1 - box.x0, box.y1 - box.y0]
    const scale = Math.min(grow, maxWidth / w, maxHeight / h)
    return { scale, w: w * scale, h: h * scale, wrap: -1 }
  }

/** Which side of the frame a group keeps to. */
export const leaning = (box: Rect, frame: Half): -1 | 0 | 1 => {
  const [left, right] = [box.x0 + frame.w, frame.w - box.x1]
  if (Math.abs(left - right) < 0.3 * (left + right)) return 0
  return left < right ? -1 : 1
}
