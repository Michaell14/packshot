/** What can be cut away from a screenshot, in pixels. */
export interface AutoCrop {
  kind: 'border' | 'browser'
  x: number
  y: number
  w: number
  h: number
}

type Pixels = Pick<ImageData, 'data' | 'width' | 'height'>

/** Largest channel difference between two pixels, given as byte offsets. */
function difference({ data }: Pixels, a: number, b: number): number {
  return Math.max(
    Math.abs(data[a] - data[b]),
    Math.abs(data[a + 1] - data[b + 1]),
    Math.abs(data[a + 2] - data[b + 2]),
    Math.abs(data[a + 3] - data[b + 3]),
  )
}

/* ---------------------------------------------------------------- borders */

/**
 * Finds a plain frame around a picture: transparent margins with or without a
 * window shadow, letterbox bars, or a single-colour border. White space in a
 * page does not count, because the picture must start along a straight edge.
 */
export function findBorder(image: Pixels): AutoCrop | null {
  const { data, width, height } = image
  const at = (x: number, y: number) => (y * width + x) * 4
  const corners = [at(0, 0), at(width - 1, 0), at(0, height - 1), at(width - 1, height - 1)]
  const clear = corners.every((c) => data[c + 3] < 250)
  if (!clear && corners.some((c) => difference(image, corners[0], c) > 8)) return null
  const inside = clear ? (i: number) => data[i + 3] >= 250 : (i: number) => difference(image, corners[0], i) > 8

  /** Share of a row or column that belongs to the picture. */
  const share = (row: boolean, i: number, from: number, to: number) => {
    const step = Math.max(1, Math.floor((to - from) / 400))
    let hits = 0
    let seen = 0
    for (let k = from; k < to; k += step, seen++) if (inside(row ? at(k, i) : at(i, k))) hits++
    return hits / Math.max(1, seen)
  }
  /** Distance from one side to the picture, or null when it has no straight edge there. */
  const reach = (row: boolean, reverse: boolean, from: number, to: number) => {
    const size = row ? height : width
    for (let i = 0; i < size / 2; i++) {
      const covered = share(row, reverse ? size - 1 - i : i, from, to)
      if (covered > 0.8) return i
      // Shadows are part of a transparent margin. In a plain one, stray marks mean it is content.
      if (covered > 0.02 && !clear) return null
    }
    return null
  }
  const [cx, cy] = [Math.floor(width * 0.3), Math.floor(height * 0.3)]
  const left = reach(false, false, cy, height - cy)
  const right = reach(false, true, cy, height - cy)
  const top = reach(true, false, cx, width - cx)
  const bottom = reach(true, true, cx, width - cx)
  if (left === null || right === null || top === null || bottom === null) return null
  const w = width - left - right
  const h = height - top - bottom
  if (w * h > width * height * 0.985 || w * h < width * height * 0.25) return null
  return { kind: 'border', x: left, y: top, w, h }
}

/* ---------------------------------------------------------------- browser */

const COLUMNS = 256

/** Window buttons of macOS, left to right. */
const LIGHTS = [
  [255, 95, 87],
  [254, 188, 46],
  [40, 200, 64],
]

/** Pixels per point, measured from the window buttons, or null when there are none. */
function macScale({ data, width, height }: Pixels): number | null {
  const near = (i: number, c: number[]) => c.every((v, k) => Math.abs(data[i + k] - v) < 26)
  for (let y = 4; y < Math.min(height, 140); y += 2) {
    const starts = [-1, -1, -1]
    for (let x = 0; x < Math.min(width, 420); x++) {
      LIGHTS.forEach((c, k) => {
        if (starts[k] < 0 && near((y * width + x) * 4, c)) starts[k] = x
      })
    }
    const [red, yellow, green] = starts
    const gap = yellow - red
    if (red >= 0 && gap >= 14 && gap <= 80 && Math.abs(green - yellow - gap) <= Math.max(2, gap * 0.12)) return gap / 20
  }
  return null
}

/** Rows of the address bar: a long plain run that differs from both ends of its row. */
function addressBar(image: Pixels, rows: number, share: number): { top: number; bottom: number } | null {
  const { width } = image
  const at = (column: number, y: number) => (y * width + Math.floor(((column + 0.5) * width) / COLUMNS)) * 4
  let top = -1
  let bottom = -1
  for (let y = 0; y < rows; y++) {
    let run = 1
    let best = 0
    let where = 0
    for (let c = 1; c < COLUMNS; c++) {
      run = difference(image, at(c, y), at(c - 1, y)) <= 3 ? run + 1 : 1
      if (run > best) {
        best = run
        where = c
      }
    }
    const differs = (end: number) => difference(image, at(where, y), at(end, y)) >= 4
    if (best < COLUMNS * share || !differs(0) || !differs(COLUMNS - 1)) continue
    if (top < 0) top = y
    // Text interrupts the run, so gaps inside the bar are expected.
    else if (y - bottom > 40) break
    bottom = y
  }
  return top < 0 ? null : { top, bottom }
}

/** First row after `from` where nearly the whole width changes at once, past any hairline. */
function straightEdge(image: Pixels, from: number, to: number): number | null {
  const { width } = image
  const changes = (y: number) => {
    let hits = 0
    for (let c = 0; c < COLUMNS; c++) {
      const x = Math.floor(((c + 0.5) * width) / COLUMNS)
      if (difference(image, (y * width + x) * 4, ((y - 1) * width + x) * 4) >= 3) hits++
    }
    return hits > COLUMNS * 0.88
  }
  for (let y = Math.max(1, Math.round(from)); y < to; y++) {
    if (!changes(y)) continue
    for (let k = 4; k > 0; k--) if (y + k < to && changes(y + k)) return y + k
    return y
  }
  return null
}

/**
 * Finds where the page starts below the tab strip and toolbar of a browser
 * window. `image` is the top of the screenshot; the result is a row in it.
 */
export function findPageTop(image: Pixels): number | null {
  const { width, height } = image
  if (width < 600) return null
  const mac = macScale(image)
  if (mac) {
    const rows = Math.min(height, Math.round(150 * mac))
    const bar = addressBar(image, Math.min(rows, Math.round(110 * mac)), 0.3)
    return straightEdge(image, bar ? bar.bottom + 2 : 26 * mac, rows)
  }
  // Without window buttons, ask for the full pattern: a tab strip of another colour above a wide address bar.
  const bar = addressBar(image, height, 0.42)
  if (!bar) return null
  const tall = bar.bottom - bar.top
  const middle = Math.round((bar.top + bar.bottom) / 2)
  const strip = difference(image, (3 * width + 2) * 4, (middle * width + 2) * 4)
  if (tall < 20 || tall > 130 || bar.top < tall * 0.8 || bar.top > tall * 2.6 || strip < 4) return null
  return straightEdge(image, bar.bottom + 2, Math.min(height, bar.bottom + tall * 2.5))
}

/* ------------------------------------------------------------------ entry */

/** Beyond this, reading every pixel back costs more than the crop is worth. */
const MAX_PIXELS = 24e6

/** Looks for something to cut away from a decoded picture. Null for ordinary screenshots. */
export function findCrop(picture: CanvasImageSource, width: number, height: number): AutoCrop | null {
  if (width * height > MAX_PIXELS || width < 64 || height < 64) return null
  const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(picture, 0, 0, width, height)
  const frame = findBorder(ctx.getImageData(0, 0, width, height))
  // A window shot often has both: a shadow around it and a browser inside.
  const { x, y, w, h } = frame ?? { x: 0, y: 0, w: width, h: height }
  const top = findPageTop(ctx.getImageData(x, y, w, Math.min(Math.round(h * 0.4), 520)))
  return top === null ? frame : { kind: 'browser', x, y: y + top, w, h: h - top }
}
