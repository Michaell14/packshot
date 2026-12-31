import { type Keyframe, type Shot, passing, sampleKeys } from '@packshot/core'
import { isBeyond, keyId } from './keys'
import { type Row, pathsOf } from './names'
import type { Palette } from './paint'
import { ROW, pixelAt, timeAt, useView } from './view'

/** The rows of keyframes: curves, keys, and what is selected. */

export interface Marquee {
  x0: number
  y0: number
  x1: number
  y1: number
}

interface Tracks {
  rows: Row[]
  shot: Shot
  /** Start of the shot in the film. */
  start: number
  marquee: Marquee | null
  /** The row the arrow keys are in, or -1. */
  cursor: number
}

function diamond(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.beginPath()
  g.moveTo(x, y - r)
  g.lineTo(x + r, y)
  g.lineTo(x, y + r)
  g.lineTo(x - r, y)
  g.closePath()
}

/** Round, for keys a value passes without a stop. */
function dot(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.beginPath()
  g.arc(x, y, r * 0.86, 0, Math.PI * 2)
  g.closePath()
}

/** The value over time as a faint line, so the shape of a move is visible at a glance. */
function paintCurve(
  g: CanvasRenderingContext2D,
  path: string,
  keys: Keyframe[],
  y: number,
  w: number,
  start: number,
  css: Palette,
) {
  if (keys.length < 2 || typeof keys[0].v !== 'number') return
  const from = Math.max(0, pixelAt(start + keys[0].t))
  const to = Math.min(w, pixelAt(start + keys[keys.length - 1].t))
  const points: [number, number][] = []
  let lo = Number.POSITIVE_INFINITY
  let hi = Number.NEGATIVE_INFINITY
  for (let x = from; x <= to; x += 2) {
    const v = sampleKeys(keys, timeAt(x) - start, path) as number
    points.push([x, v])
    lo = Math.min(lo, v)
    hi = Math.max(hi, v)
  }
  const flat = hi - lo < 1e-6
  g.beginPath()
  for (const [x, v] of points) g.lineTo(x, y + ROW / 2 + (flat ? 0 : (0.5 - (v - lo) / (hi - lo)) * (ROW - 10)))
  g.strokeStyle = css.lineStrong
  g.lineWidth = 1.25
  g.stroke()
}

/** Keys after the end of the shot never play. An arrow says that there are some, and how many. */
function paintBeyond(g: CanvasRenderingContext2D, count: number, end: number, y: number, w: number, css: Palette) {
  g.font = `500 10px ${css.mono}`
  g.textAlign = 'right'
  g.textBaseline = 'middle'
  const text = String(count)
  const width = g.measureText(text).width + 12
  const right = Math.min(w - 2, end + width + 4)
  g.fillStyle = css.panel
  g.fillRect(right - width - 2, y + 4, width + 4, ROW - 8)
  g.fillStyle = css.text2
  g.fillText(text, right, y + ROW / 2 + 0.5)
  const x = right - width + 2
  g.beginPath()
  g.moveTo(x, y + ROW / 2 - 3.5)
  g.lineTo(x + 4, y + ROW / 2)
  g.lineTo(x, y + ROW / 2 + 3.5)
  g.closePath()
  g.fill()
}

export function paintTracks(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  css: Palette,
  { rows, shot, start, marquee, cursor }: Tracks,
) {
  const { scrollX, scrollY, selected } = useView.getState()
  const [from, end] = [pixelAt(start), pixelAt(start + shot.duration)]
  g.fillStyle = css.field
  g.globalAlpha = 0.35
  g.fillRect(from, 0, end - from, h)
  g.globalAlpha = 1
  const first = Math.max(0, Math.floor(scrollY / ROW))
  const last = Math.min(rows.length - 1, Math.floor((scrollY + h) / ROW))
  for (let i = first; i <= last; i++) {
    const row = rows[i]
    const y = i * ROW - scrollY
    if (i === cursor) {
      g.fillStyle = css.fill
      g.fillRect(0, y, w, ROW)
    }
    if (row.kind === 'group') {
      g.fillStyle = css.line
      g.fillRect(0, y, w, 1)
    } else paintCurve(g, row.path, shot.tracks[row.path], y, w, start, css)
    // A group shows each moment once, however many fields change then.
    const seen = new Map<number, { on: boolean; flows: boolean }>()
    const beyond = new Set<number>()
    for (const path of pathsOf(row)) {
      const keys = shot.tracks[path] ?? []
      for (const [at, k] of keys.entries()) {
        const x = Math.round(pixelAt(start + k.t))
        if (isBeyond(shot, k.t)) {
          beyond.add(x)
          continue
        }
        const on = (seen.get(x)?.on ?? false) || selected.has(keyId(path, k.t))
        seen.set(x, { on, flows: row.kind === 'track' && passing(keys, at, path) !== 0 })
      }
    }
    for (const [x, { on, flows }] of seen) {
      if (x < -8 || x > w + 8) continue
      const r = row.kind === 'group' ? 4.5 : 5
      const mark = flows ? dot : diamond
      mark(g, x, y + ROW / 2, r + 1.5)
      g.fillStyle = css.panel
      g.fill()
      mark(g, x, y + ROW / 2, on ? r + 0.5 : r)
      g.fillStyle = on ? css.text : css.tally
      g.fill()
    }
    if (beyond.size) paintBeyond(g, beyond.size, end, y, w, css)
  }
  if (marquee) {
    const x = Math.min(marquee.x0, marquee.x1) - scrollX
    const y = Math.min(marquee.y0, marquee.y1) - scrollY
    const [mw, mh] = [Math.abs(marquee.x1 - marquee.x0), Math.abs(marquee.y1 - marquee.y0)]
    g.fillStyle = css.text
    g.globalAlpha = 0.08
    g.fillRect(x, y, mw, mh)
    g.globalAlpha = 0.5
    g.strokeStyle = css.text
    g.lineWidth = 1
    g.strokeRect(x + 0.5, y + 0.5, mw, mh)
    g.globalAlpha = 1
  }
}
