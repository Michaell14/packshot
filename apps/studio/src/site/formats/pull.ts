import { along, clamp, closest, mix, type Picture } from './layout'

type Formats = Picture['formats']
interface Size {
  w: number
  h: number
}

/** Closer to a format than the first, a frame takes its shape. Up to the second it is on its way out of it. */
const HOLD = 0.022
const LET_GO = 0.055

export const ends = (formats: Formats) => ({ widest: formats[0].ratio, tallest: formats[formats.length - 1].ratio })

/** The frame someone means who pulls its corner to a point: its shape and its area. No format is wider or taller. */
export function pulledTo(x: number, y: number, room: Size, formats: Formats) {
  const { widest, tallest } = ends(formats)
  const [w, h] = [clamp(x, 1, room.w), clamp(y, 1, room.h)]
  const ratio = clamp(w / h, tallest, widest)
  const width = Math.min(w, h * ratio)
  return { ratio: held(ratio, formats), area: width ** 2 / ratio }
}

/** Real formats hold on to the frame for a moment. */
function held(ratio: number, formats: Formats) {
  const format = formats[closest(formats, ratio)].ratio
  const off = Math.log(ratio / format)
  const far = Math.abs(off)
  if (far <= HOLD) return format
  if (far >= LET_GO) return ratio
  return format * Math.exp((Math.sign(off) * (far - HOLD) * LET_GO) / (LET_GO - HOLD))
}

/** Right and up make the frame wider, left and down taller. From between two formats it goes to the next one. */
export function steppedTo(key: string, ratio: number, formats: Formats): number | null {
  const wider = formats.findLast((f) => f.ratio > ratio) ?? formats[0]
  const taller = formats.find((f) => f.ratio < ratio) ?? formats[formats.length - 1]
  if (key === 'ArrowRight' || key === 'ArrowUp') return wider.ratio
  if (key === 'ArrowLeft' || key === 'ArrowDown') return taller.ratio
  if (key === 'Home') return ends(formats).tallest
  if (key === 'End') return ends(formats).widest
  return null
}

/** Pixels of a frame. Between two formats it has as many as lie between theirs. */
export function pixelsOf(ratio: number, formats: Formats): [number, number] {
  const near = formats[closest(formats, ratio)]
  if (ratio === near.ratio) return [near.width, near.height]
  const i = formats.findLastIndex((f) => f.ratio > ratio)
  const [a, b] = [formats[i], formats[i + 1]]
  const high = Math.exp(mix(Math.log(a.height), Math.log(b.height), along(a.ratio, b.ratio, ratio)))
  return [2 * Math.round((high * ratio) / 2), 2 * Math.round(high / 2)]
}
