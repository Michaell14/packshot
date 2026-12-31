import { type Point, spread } from '../reveal/view'
import { el } from './dom'
import { type Panel, type View, add, cross, project, scale } from './optics'
import { type Fit, type ScreenPicture, layOn } from './screen'

/** Where the corners of a panel are seen, clockwise from the top left, in pixels of a picture of this size. */
export function cornersOf({ point, normal, up, width: w, height: h }: Panel, view: View, width: number, height: number): Point[] {
  const right = cross(up, normal)
  return [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => {
    const at = project(view, add(point, add(scale(right, (x * w) / 2), scale(up, (y * h) / 2))))
    return [(at.x / 2 + 0.5) * width, (0.5 - at.y / 2) * height]
  })
}

/** Has an image element show a picture the way it sits on a screen of the same shape. */
export function lieFlat(image: HTMLImageElement, src: string, { fit, background }: Fit) {
  if (image.getAttribute('src') !== src) image.src = src
  const place = fit === 'cover' ? 'top' : 'center'
  Object.assign(image.style, { objectFit: fit, objectPosition: place, background })
}

/** Size of the card in pixels, before it is moved. Large enough to stay sharp when the camera is close. */
const WIDTH = 1512
/** What `hands.css` has around the card as a shadow. */
const RIM = { width: 27, color: '#0b0b0c' }

/** The same card on a canvas, between these corners. */
export function drawFlat(c: CanvasRenderingContext2D, picture: ScreenPicture, corners: Point[]) {
  const [[ax, ay], [bx, by]] = corners
  c.beginPath()
  for (const [x, y] of corners) c.lineTo(x, y)
  c.closePath()
  c.strokeStyle = c.fillStyle = RIM.color
  c.lineJoin = 'round'
  c.lineWidth = (2 * RIM.width * Math.hypot(bx - ax, by - ay)) / WIDTH
  c.stroke()
  c.fill()
  layOn(c, picture, corners)
}

/**
 * The screenshot as a flat card where the camera will see the screen. It stands in for the film while there are no real
 * frames, and shows the same move: the plan is there at once, only its light and depth of field take longer.
 */
export function createFlat(screen: Panel) {
  const height = Math.round((WIDTH * screen.height) / screen.width)
  const image = el('img', { alt: '' })
  const card = el('div', { class: 'move-card', style: `width:${WIDTH}px;height:${height}px` }, image)
  const host = el('div', { class: 'move-flat' }, card)
  return {
    host,
    dress: (src: string, fit: Fit) => lieFlat(image, src, fit),
    /** Shows it as this camera sees it, in a picture of this size. */
    see(view: View, w: number, h: number) {
      card.style.transform = spread(cornersOf(screen, view, w, h), { x: 0, y: 0, w: WIDTH, h: height })
    },
  }
}
