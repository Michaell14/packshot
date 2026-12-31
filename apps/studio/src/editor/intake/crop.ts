/** A frame in source pixels. */
export interface Frame {
  x: number
  y: number
  w: number
  h: number
}

/** Which sides a handle moves: -1 left or top, 1 right or bottom, 0 neither. */
export type Pull = readonly [-1 | 0 | 1, -1 | 0 | 1]

export interface CropRules {
  /** Size of the source. */
  width: number
  height: number
  /** Fixed width over height, or null for any shape. */
  aspect: number | null
}

const MIN = 16
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi))

export function moveFrame(f: Frame, dx: number, dy: number, { width, height }: CropRules): Frame {
  return { ...f, x: clamp(f.x + dx, 0, width - f.w), y: clamp(f.y + dy, 0, height - f.h) }
}

/** One axis of a free resize: the far side stays put. */
function stretch(at: number, size: number, pull: number, d: number, limit: number): [number, number] {
  if (pull > 0) return [at, clamp(size + d, Math.min(MIN, limit), limit - at)]
  if (pull < 0) {
    const next = clamp(at + d, 0, at + size - Math.min(MIN, limit))
    return [next, at + size - next]
  }
  return [at, size]
}

/** Drags a handle. With a fixed shape the opposite side or corner stays put and the frame grows around it. */
export function resizeFrame(f: Frame, [px, py]: Pull, dx: number, dy: number, rules: CropRules): Frame {
  const { width, height, aspect } = rules
  if (!aspect) {
    const [x, w] = stretch(f.x, f.w, px, dx, width)
    const [y, h] = stretch(f.y, f.h, py, dy, height)
    return { x, y, w, h }
  }
  const wide = f.w + px * dx
  const tall = (f.h + py * dy) * aspect
  const wanted = px && py ? Math.max(wide, tall) : px ? wide : tall
  const room = (at: number, size: number, pull: number, limit: number) =>
    pull > 0 ? limit - at : pull < 0 ? at + size : 2 * Math.min(at + size / 2, limit - at - size / 2)
  const w = clamp(wanted, MIN, Math.min(room(f.x, f.w, px, width), room(f.y, f.h, py, height) * aspect))
  const h = w / aspect
  const place = (at: number, size: number, next: number, pull: number) =>
    pull > 0 ? at : pull < 0 ? at + size - next : at + (size - next) / 2
  return { x: place(f.x, f.w, w, px), y: place(f.y, f.h, h, py), w, h }
}

/** The largest frame of the required shape inside `f`, around the same centre. */
export function fitAspect(f: Frame, aspect: number): Frame {
  const w = Math.min(f.w, f.h * aspect)
  // Back and forth through a division, the height can come out a hair above what it was.
  const h = Math.min(f.h, w / aspect)
  return { x: f.x + (f.w - w) / 2, y: f.y + (f.h - h) / 2, w, h }
}

const share = (v: number, of: number) => clamp(v / of, 0, 1)

/** A frame in fractions of the picture, as a project stores it. Rounding never carries it outside. */
export function cropOf({ x, y, w, h }: Frame, width: number, height: number) {
  return { x: share(x, width), y: share(y, height), w: share(w, width), h: share(h, height) }
}
