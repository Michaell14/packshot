import type { Shown } from './print/intake'
import { type Fit, fitOn, layOn, overlay, PANELS, type ScreenPicture, screenPicture } from './print/screen'
import { panelOf } from './reveal/phone'
import { onPage, type Point, type Rect, spread } from './reveal/view'
import { type Worn, wornWith } from './reveal/worn'

/**
 * The visitor's app, ready for the phone that stands at both ends of the page. `full` is where a picture of that phone
 * lies, and `body` where the phone stands in it.
 */
export interface App {
  /** How the studio has to put the screenshot on the screen, so that it looks the same there. */
  sits: Fit
  /** A canvas to lay on the picture. */
  on: (body: Point[], full: Rect) => HTMLCanvasElement
  /** Moves such a canvas along with the camera. */
  follow: (canvas: HTMLCanvasElement, body: Point[], full: Rect) => void
  /** Draws it on a copy of the picture. */
  draw: (c: CanvasRenderingContext2D, body: Point[], full: Rect) => void
  /** What lays it on the frames of the film, or null where there is no WebGL. */
  worn: () => Worn | null
}

/** Width of the black line around the panel and in the cutout for the camera, in millimetres. */
const HAIR = 0.8

let last: { own: Shown; app: App } | null = null

/** Null for a wide screenshot, which goes on a laptop. */
export function appOf(own: Shown | null): App | null {
  if (own?.kind !== 'phone') return null
  if (last?.own === own) return last.app
  const { naturalWidth: w, naturalHeight: h } = own.image
  const sits = fitOn(own.image, w, h, 'phone')
  const cut = framed(screenPicture(own.image, w, h, PANELS.phone, sits))
  const app: App = {
    sits,
    on: (body, full) => overlay(cut, onPage(panelOf(body), full)),
    follow(canvas, body, full) {
      const [x, y] = [cut.margin[0] * canvas.width, cut.margin[1] * canvas.height]
      canvas.style.transform = spread(onPage(panelOf(body), full), { x, y, w: canvas.width - 2 * x, h: canvas.height - 2 * y })
    },
    draw: (c, body, full) => layOn(c, cut, onPage(panelOf(body), full)),
    worn: () => wornWith(cut),
  }
  last = { own, app }
  return app
}

/** With a hair of black glass at every edge. The app in the photograph would otherwise show there as a line of colour. */
function framed({ canvas, margin }: ScreenPicture): ScreenPicture {
  const { width, height } = canvas
  const [x, y] = [margin[0] * width, margin[1] * height]
  const { width: across, corners, camera } = PANELS.phone
  const mm = (width - 2 * x) / across
  const next = Object.assign(document.createElement('canvas'), { width, height })
  const c = next.getContext('2d')!
  c.lineWidth = 2 * HAIR * mm
  c.beginPath()
  c.roundRect(x, y, width - 2 * x, height - 2 * y, corners[0] * mm)
  c.roundRect((width - camera.width * mm) / 2, y + camera.top * mm, camera.width * mm, camera.height * mm, camera.radius * mm)
  c.stroke()
  c.drawImage(canvas, 0, 0)
  return { canvas: next, margin }
}
