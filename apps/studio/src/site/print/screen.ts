import { type Point, projection, spread } from '../reveal/view'

/** What a screen shows: a picture, fitted and cut to the shape of the panel. */

/** Longest side. Larger screenshots gain nothing at the size of the page. */
const LIMIT = 3024
/** Empty pixels around the picture. Reduced versions of it, as blur reads them, must not touch the edge. */
const RIM = 32

interface Shape {
  /** Millimetres. */
  width: number
  height: number
  corners: [top: number, bottom: number]
  /** Cutout for the camera: its size, corner radius and distance from the top. */
  camera: { width: number; height: number; radius: number; top: number }
}

export const PANELS = {
  phone: {
    width: 66.57,
    height: 144.73,
    corners: [10.4, 10.4],
    camera: { width: 20.74, height: 6.07, radius: 3.035, top: 2.3 },
  },
  laptop: {
    width: 302.4,
    height: 196.4,
    corners: [3.9, 0],
    camera: { width: 36.8, height: 6.4, radius: 2.2, top: -3 },
  },
} satisfies Record<string, Shape>

/** Halves a picture until it is nearly small enough. A browser that does it in one step skips most of the pixels. */
export function reduced(from: HTMLCanvasElement, k: number): HTMLCanvasElement {
  const step = Math.max(0.5, Math.min(1, k))
  const to = document.createElement('canvas')
  to.width = Math.round(from.width * step)
  to.height = Math.round(from.height * step)
  const context = to.getContext('2d')!
  context.imageSmoothingQuality = 'high'
  context.drawImage(from, 0, 0, to.width, to.height)
  return k < 0.5 ? reduced(to, k / step) : to
}

export interface ScreenPicture {
  canvas: HTMLCanvasElement
  /** Share of each side taken by the rim. */
  margin: [number, number]
}

/** A panel may take this much off the two sides of a picture together. Most screenshots only lose their corners. */
const TRIM = 0.02

/** How a picture goes on a panel, in the words of the studio. */
export interface Fit {
  fit: 'cover' | 'contain'
  /** What shows above and below a picture that is wider than the panel, and through one that is clear in places. */
  background: string
}

/** How a picture sits on the screen it was made for. */
export const COVER: Fit = { fit: 'cover', background: '#000000' }

/** Covers the panel, with tall pages starting at the top. A picture that would lose its sides is shown whole instead. */
export function fitOn(source: CanvasImageSource, w: number, h: number, kind: keyof typeof PANELS): Fit {
  const { width, height } = PANELS[kind]
  const whole = (w / h) * (height / width) > 1 + TRIM
  return whole ? { fit: 'contain', background: edgeOf(source, w, h) } : COVER
}

/** The colour along the upper edge, which is what a window in full screen would go on with. */
function edgeOf(source: CanvasImageSource, w: number, h: number) {
  const c = new OffscreenCanvas(1, 1).getContext('2d')!
  c.drawImage(source, 0, 0, w, Math.max(1, h * 0.004), 0, 0, 1, 1)
  return `#${[...c.getImageData(0, 0, 1, 1).data.slice(0, 3)].map((v) => v.toString(16).padStart(2, '0')).join('')}`
}

export function screenPicture(source: CanvasImageSource, w: number, h: number, shape: Shape, { fit, background }: Fit): ScreenPicture {
  const aspect = shape.width / shape.height
  // The part of the picture that the panel frames. It is higher than the picture where that is shown whole.
  const crop = w / h > aspect && fit === 'cover' ? { w: h * aspect, h } : { w, h: w / aspect }
  const k = Math.min(1, LIMIT / Math.max(crop.w, crop.h))
  const [width, height] = [Math.round(crop.w * k), Math.round(crop.h * k)]
  const canvas = document.createElement('canvas')
  canvas.width = width + 2 * RIM
  canvas.height = height + 2 * RIM
  const c = canvas.getContext('2d')!
  c.translate(RIM, RIM)
  const mm = width / shape.width
  const [top, bottom] = shape.corners.map((r) => r * mm)
  c.beginPath()
  c.roundRect(0, 0, width, height, [top, top, bottom, bottom])
  c.clip()
  c.imageSmoothingQuality = 'high'
  // Behind a picture that is clear in places the panel is dark, not whatever it showed before.
  c.fillStyle = background
  c.fillRect(0, 0, width, height)
  if (fit === 'contain') {
    const high = (h / crop.h) * height
    c.drawImage(source, 0, (height - high) / 2, width, high)
  } else c.drawImage(source, (w - crop.w) / 2, 0, crop.w, crop.h, 0, 0, width, height)
  const { camera } = shape
  c.globalCompositeOperation = 'destination-out'
  c.beginPath()
  c.roundRect(
    (width - camera.width * mm) / 2,
    camera.top * mm,
    camera.width * mm,
    (camera.height + Math.max(0, -camera.top)) * mm,
    camera.radius * mm,
  )
  c.fill()
  return { canvas, margin: [RIM / canvas.width, RIM / canvas.height] }
}

/** The picture for a screen laid flat on a photograph, between the four corners the panel has there, in pixels. */
export function overlay({ canvas, margin }: ScreenPicture, corners: Point[]): HTMLCanvasElement {
  const [[ax, ay], [bx, by], , [dx, dy]] = corners
  const size = Math.max(
    Math.hypot(dx - ax, dy - ay) / (canvas.height * (1 - 2 * margin[1])),
    Math.hypot(bx - ax, by - ay) / (canvas.width * (1 - 2 * margin[0])),
  )
  const shown = reduced(canvas, size * devicePixelRatio)
  const [x, y] = [margin[0] * shown.width, margin[1] * shown.height]
  shown.className = 'own-screen'
  shown.style.transform = spread(corners, { x, y, w: shown.width - 2 * x, h: shown.height - 2 * y })
  return shown
}

/** So many strips lie flat one beside the other, and look like one screen that leans back. */
const STRIPS = 256

/** The same on a canvas, which can only lay a picture flat. */
export function layOn(c: CanvasRenderingContext2D, { canvas, margin }: ScreenPicture, corners: Point[]) {
  const [across, down, depth] = projection(corners)
  const at = (u: number, v: number) => {
    const [x, y, z] = [across, down, depth].map(([a, b, c]) => a * u + b * v + c)
    return [x / z, y / z]
  }
  const [left, top] = [margin[0] * canvas.width, margin[1] * canvas.height]
  const wide = (canvas.width - 2 * left) / STRIPS
  for (let i = 0; i < STRIPS; i++) {
    // A little wider than its place, so that no paper is seen between two of them.
    const more = i < STRIPS - 1 ? 1.5 : 1
    const [[x, y], [rx, ry], [dx, dy]] = [at(i / STRIPS, 0), at((i + more) / STRIPS, 0), at(i / STRIPS, 1)]
    c.setTransform(rx - x, ry - y, dx - x, dy - y, x, y)
    c.drawImage(canvas, left + i * wide, top, more * wide, canvas.height - 2 * top, 0, 0, 1, 1)
  }
  c.resetTransform()
}
