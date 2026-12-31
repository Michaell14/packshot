import { along, closest, type Picture, type Place } from './layout'
import type { Plates } from './plates'

/** One moment: a frame of `w` by `h` pixels of the page, and where things are in it. */
export interface Moment {
  w: number
  h: number
  phone: Place
  /** Where the base line of each word starts, and one em. */
  words: Place[]
  /** From 0 to 1 how much of the words is to be seen, while they go to other lines. */
  inked: number
  /** Which side the words are on, and from 0 to 1 how much of that is to be seen after they changed it. */
  side: number
  arrived: number
  /** The finished picture of a format on top, once the frame has its shape. */
  still: CanvasImageSource | null
  stillness: number
}

/**
 * The arms of the small angles on the wall, which show where the corner can come to rest, in pixels of the page. In a
 * narrow room some of them are so close to each other that they would touch.
 */
const ARM = 11

/**
 * Paints the picture in any shape. The frames next to that shape are laid on each other phone on phone, so that nothing
 * is seen twice, and the words are printed on the wall between it and the phone.
 */
export class Painter {
  private readonly context: CanvasRenderingContext2D
  /** The words alone, cut out where the phone or the board stands before them. */
  private readonly print = document.createElement('canvas').getContext('2d')!
  private density = 1
  private arm = ARM
  /** The corners of all formats, and the colour they are drawn in. */
  private rests: { w: number; h: number }[] = []
  private pencil = ''

  constructor(
    canvas: HTMLCanvasElement,
    private readonly picture: Picture,
    private readonly plates: Plates,
  ) {
    this.context = canvas.getContext('2d')!
  }

  resize(width: number, height: number, rests: { w: number; h: number }[]) {
    this.rests = rests
    this.pencil = getComputedStyle(this.context.canvas).color
    // More would cost time that shows and add sharpness that does not.
    this.density = Math.min(devicePixelRatio, 2, 2880 / Math.max(width, height))
    this.arm = Math.min(ARM, width / 45)
    for (const { canvas } of [this.context, this.print]) {
      canvas.width = Math.round(width * this.density)
      canvas.height = Math.round(height * this.density)
    }
  }

  paint(now: Moment) {
    const c = this.context
    const w = Math.round(now.w * this.density)
    const h = Math.round(now.h * this.density)
    c.clearRect(0, 0, c.canvas.width, c.canvas.height)
    this.corners()
    c.save()
    c.beginPath()
    c.rect(0, 0, w, h)
    c.clip()
    if (now.stillness < 1) {
      if (now.arrived < 1) this.scene(now, w, h, now.side ? 0 : 1, 1)
      this.scene(now, w, h, now.side, now.arrived)
      this.words(now, w, h)
    }
    if (now.still && now.stillness > 0) {
      c.globalAlpha = now.stillness
      c.drawImage(now.still, 0, 0, w, h)
    }
    c.restore()
  }

  private corners() {
    const c = this.context
    const [thick, arm] = [Math.round(1.5 * this.density), this.arm * this.density]
    c.fillStyle = this.pencil
    for (const { w, h } of this.rests) {
      const [x, y] = [Math.round(w * this.density), Math.round(h * this.density)]
      c.fillRect(x - arm, y - thick, arm, thick)
      c.fillRect(x - thick, y - arm, thick, arm)
    }
  }

  /** The two frames on either side of this shape. */
  private scene({ phone }: Moment, w: number, h: number, side: number, alpha: number) {
    const { frames } = this.picture
    const ratio = w / h
    const own = [...frames.keys()].filter((i) => frames[i].side === side)
    const at = own.findIndex((i) => frames[i].ratio <= ratio)
    const below = at < 0 ? own[own.length - 1] : own[at]
    const above = at < 0 ? below : own[Math.max(0, at - 1)]
    const c = this.context
    c.globalAlpha = alpha
    lay(c, this.plates.frames[above], frames[above], phone, w, h)
    if (above !== below) {
      c.globalAlpha = alpha * along(frames[above].ratio, frames[below].ratio, ratio)
      lay(c, this.plates.frames[below], frames[below], phone, w, h)
    }
    c.globalAlpha = 1
  }

  private words({ words, inked, phone }: Moment, w: number, h: number) {
    const { letters, ink, formats } = this.picture
    const p = this.print
    p.globalCompositeOperation = 'source-over'
    p.clearRect(0, 0, p.canvas.width, p.canvas.height)
    for (const [i, { box, at }] of letters.cells.entries()) {
      const [x, y, em] = words[i]
      const scale = (em * Math.sqrt(w * h)) / letters.em
      p.drawImage(this.plates.letters, ...box, x * w - at[0] * scale, y * h - at[1] * scale, box[2] * scale, box[3] * scale)
    }
    p.globalCompositeOperation = 'source-in'
    p.fillStyle = ink
    p.fillRect(0, 0, w, h)
    p.globalCompositeOperation = 'destination-out'
    const near = closest(formats, w / h)
    lay(p, this.plates.fronts[near], formats[near], phone, w, h)
    const c = this.context
    // Paint on a wall takes a share of the light on it, in the shadow of the phone as well.
    c.globalCompositeOperation = 'multiply'
    c.globalAlpha = inked
    c.drawImage(p.canvas, 0, 0)
    c.globalAlpha = 1
    c.globalCompositeOperation = 'source-over'
  }
}

/**
 * Lays a picture so that its phone is where it should be, and as high. Next to a picture that is now too narrow or too
 * flat, the wall and the board go on as they were at its rim.
 */
function lay(c: CanvasRenderingContext2D, image: ImageBitmap, own: { ratio: number; phone: Place }, phone: Place, w: number, h: number) {
  const side = (phone[2] / own.phone[2]) * Math.sqrt(w * h)
  const [width, height] = [side * Math.sqrt(own.ratio), side / Math.sqrt(own.ratio)]
  const x = phone[0] * w - own.phone[0] * width
  const y = phone[1] * h - own.phone[1] * height
  for (const [sy, sh, ty, th] of strips(image.height, y, height, h))
    for (const [sx, sw, tx, tw] of strips(image.width, x, width, w)) c.drawImage(image, sx, sy, sw, sh, tx, ty, tw, th)
}

/** One side of a picture that lies from `start` on: what comes before it, the picture, and what comes after it. */
function strips(pixels: number, start: number, length: number, end: number) {
  const all: [from: number, pixels: number, to: number, size: number][] = [[0, pixels, start, length]]
  if (start > 0) all.push([0, 1, 0, start])
  if (start + length < end) all.push([pixels - 1, 1, start + length, end - start - length])
  return all
}
