import type { Dye } from './dye'
import { type Glow, glowOf } from './glow'
import { grainFor, layGrain } from './grain'
import { rimOf } from './phone'
import { drawable, sizeOf } from './picture'
import type { Reel } from './reel'
import { between, clamp01, mix, type Move, type Point, type Rect } from './view'
import type { Worn } from './worn'

/** Behind everything, should a picture be missing at the edge: paper up close, a dark room beyond. */
const PAPER = '#e9cf7c'
const ROOM = '#0c0c0d'

/** How the scene looks with one sheet on the roll: the last picture photographed on it, and the way there dyed to match. */
export interface Look {
  last: CanvasImageSource | null
  dye: Dye | null
  /** Where the frames that could be drawn so far are bright. */
  glows: Map<number, Glow>
}

/** Another sheet on its way down over the first. `k` runs from 0 to 1. */
export interface Fall {
  to: Look
  k: number
}

/**
 * A frame laid over one from further back ends in the middle of it, so its rim fades out in steps, in fractions of the
 * picture. Neighbours look almost the same. On a slow line there may be nothing between the first picture and the last,
 * and light and lens differ. Then the steps have to be thin.
 */
const RIM = { near: { steps: 4, width: 0.048 }, far: { steps: 36, width: 0.17 } }

/**
 * Longest dissolve from one picture to the next, in frames of the move. Two that are further apart show the edge of the
 * paper in two places. Until those between them have arrived, the one from further back is alone most of the way.
 */
const DISSOLVE = 3

/** The hem that comes down hangs through a little in the middle, in fractions of the sheet, and is still rolled up. */
const SAG = 0.02
/** Height of its curl and of the shadow under it, in fractions of the picture. */
const CURL = 0.026
const SHADE = 0.045

/** Paints the move. Every frame it has is enlarged or reduced to where the camera is, so any few are enough. */
export class Film {
  private readonly context: CanvasRenderingContext2D
  private readonly end: number
  private grain: CanvasPattern | null = null
  /** The large opening picture. */
  first: CanvasImageSource | null = null
  /** The visitor's app, which the phone then shows in every frame. */
  worn: Worn | null = null

  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly move: Move,
    private readonly reel: Reel,
  ) {
    this.context = canvas.getContext('2d')!
    this.end = move.frames.length - 1
  }

  resize(width: number, height: number) {
    // More than two pixels per point costs time that shows and adds sharpness that does not.
    const density = Math.min(devicePixelRatio, 2, 2880 / Math.max(width, height))
    this.canvas.width = Math.round(width * density)
    this.canvas.height = Math.round(height * density)
    this.context.setTransform(density, 0, 0, density, 0, 0)
    this.context.imageSmoothingQuality = 'high'
  }

  /** What can draw that app now. A browser may take the memory for it away, and gives it back later. */
  get wearing() {
    return this.worn?.lost ? null : this.worn
  }

  /** How far the camera can go now. Without a picture from further back there would be nothing around the ones it has. */
  reach(f: number, { last }: Look): number {
    if (drawable(last)) return f
    const [below, above] = this.reel.around(f)
    return above === null ? (below ?? 0) : f
  }

  /** Paints the moment `f` into `rect`. */
  paint(f: number, rect: Rect, look: Look, fall: Fall | null) {
    const c = this.context
    c.clearRect(0, 0, this.canvas.width, this.canvas.height)
    c.save()
    this.window(rect)
    c.fillStyle = f < this.end * 0.3 ? PAPER : ROOM
    c.fillRect(rect.x, rect.y, rect.w, rect.h)
    if (fall && fall.k >= 1) this.scene(f, rect, fall.to, 1)
    else {
      this.scene(f, rect, look, 1)
      if (fall && fall.k > 0) this.drop(f, rect, look, fall)
    }
    if (this.wearing) this.wear(this.wearing, f, rect, fall && fall.k > 0.5 ? fall.to : look)
    // The first and the last picture are fine enough without it.
    if (f > 0 && f < this.end) layGrain(c, (this.grain ??= grainFor(c)), f)
    c.restore()
  }

  private window({ x, y, w, h }: Rect) {
    this.context.beginPath()
    this.context.rect(x, y, w, h)
    this.context.clip()
  }

  private source(i: number, { last, dye, glows }: Look) {
    if (i === this.end) return last
    const image = i === 0 ? this.first : (this.reel.get(i) ?? null)
    if (!dye || !(image instanceof ImageBitmap)) return image
    const dyed = dye.of(i, image)
    if (!glows.has(i)) glows.set(i, glowOf(dyed))
    return dyed
  }

  /** The frames that make up a moment, from the back to the front, and how much of each can be seen. */
  private layers(f: number, { last }: Look): [frame: number, alpha: number][] {
    if (f >= this.end - 1e-3 && drawable(last)) return [[this.end, 1]]
    const [low, high] = this.reel.around(f)
    const below = low ?? 0
    const above = high ?? this.end
    // A frame from further back fills the whole view, one from closer up only its middle. So the far one goes first.
    if (below === above) return [[above, 1]]
    const gone = (f - below) / Math.min(above - below, DISSOLVE)
    return gone < 1 ? [[above, 1], [below, 1 - gone]] : [[above, 1]]
  }

  private scene(f: number, rect: Rect, look: Look, alpha: number) {
    this.layers(f, look).forEach(([i, share], n) => this.place(i, f, rect, look, alpha * share, n > 0))
  }

  /** Where a frame has to lie so that its phone is where the camera sees it at the moment `f`. */
  private laid(i: number, f: number, rect: Rect): Rect & { k: number } {
    const own = this.move.frames[i]
    const now = between(this.move.frames, f)
    const k = now.size / own.size
    return { k, x: rect.x + (now.x - own.x * k) * rect.w, y: rect.y + (now.y - own.y * k) * rect.h, w: rect.w * k, h: rect.h * k }
  }

  /** The app of each frame lies over that of the one behind it, in front of every sheet of paper. */
  private wear(worn: Worn, f: number, rect: Rect, look: Look) {
    const shine = drawable(look.last) ? worn.shineIn(look.last, this.move.frames[this.end].body) : null
    for (const [i, share] of this.layers(f, look)) {
      const image = this.source(i, look)
      if (!drawable(image)) continue
      this.context.globalAlpha = share
      worn.draw(this.context, this.move.frames[i].body, sizeOf(image), this.laid(i, f, rect), shine, i / this.end)
    }
    this.context.globalAlpha = 1
  }

  private place(i: number, f: number, rect: Rect, look: Look, alpha: number, soft = false) {
    if (alpha <= 0.004) return
    const image = this.source(i, look)
    if (!drawable(image)) return
    const c = this.context
    const { k, x, y, w, h } = this.laid(i, f, rect)
    if (!soft || k >= 1) {
      c.globalAlpha = alpha
      c.drawImage(image, x, y, w, h)
      c.globalAlpha = 1
      return
    }
    // Every layer hides the same share of what is still open, so that together they come to `alpha`.
    const apart = clamp01((1 - k) * 2)
    const steps = Math.round(mix(RIM.near.steps, RIM.far.steps, apart))
    const step = (mix(RIM.near.width, RIM.far.width, apart) / steps) * w
    const layer = 1 - (1 - Math.min(alpha, 0.996)) ** (1 / steps)
    for (let n = 0; n < steps; n++) {
      const inset = (n + 0.5) * step
      c.save()
      this.window({ x: x + inset, y: y + inset, w: w - 2 * inset, h: h - 2 * inset })
      c.globalAlpha = layer
      c.drawImage(image, x, y, w, h)
      c.restore()
    }
  }

  /** The sheet comes down over the old one, and its glow on the room changes with it. */
  private drop(f: number, rect: Rect, look: Look, { to, k }: Fall) {
    const c = this.context
    const { x, y, w, h } = rect
    const { sheet, body, display } = between(this.move.frames, f)
    const { along } = this.move
    this.scene(f, rect, to, k)
    const at = (points: Point[]) => {
      const path = new Path2D()
      for (const [px, py] of points) path.lineTo(x + px * w, y + py * h)
      return path
    }
    // Nothing of the new colour may show round the old sheet, not even at its soft edge.
    const rim = 0.003
    const half = along.length
    const old = sheet.map(([px, py], i): Point => {
      const foot = i === half - 1 || i === half
      return [px + (i < half ? -rim : rim), py + (foot ? 2 * rim : 0)]
    })
    c.save()
    c.clip(at(old))
    this.scene(f, rect, look, 1)
    const hem = this.hem(sheet, k)
    const come = along.filter((v) => v < k).length
    c.save()
    c.clip(at([...old.slice(0, come), ...hem, ...old.slice(2 * half - come)]))
    this.scene(f, rect, to, 1)
    c.restore()
    // The phone stands in front of it all.
    const around = new Path2D()
    around.rect(x, y, w, h)
    around.addPath(at(rimOf(body)))
    c.clip(around, 'evenodd')
    // It is still curled when it starts, and lies flat when it has arrived.
    const strength = Math.min(1, k / 0.06) * (1 - k ** 8)
    // It goes on for a little on both sides, where the old sheet is wider further down.
    const beyond = (a: Point, b: Point): Point => [a[0] + (a[0] - b[0]) * 3, a[1] + (a[1] - b[1]) * 3]
    const line = at([beyond(hem[0], hem[1]), ...hem, beyond(hem.at(-1)!, hem.at(-2)!)])
    const stroke = (offset: number, width: number, colour: string) => {
      c.save()
      c.translate(0, offset)
      c.lineWidth = width
      c.strokeStyle = colour
      // Light brightens the paper, but not the black gear that stands before it.
      if (colour.startsWith('rgb(255')) c.globalCompositeOperation = 'overlay'
      c.stroke(line)
      c.restore()
    }
    // The strips of the shadow lie on top of each other, so that no seam shows between them.
    const shade = (SHADE * h) / 16
    for (let n = 1; n <= 16; n++) stroke((n * shade) / 2, n * shade, `rgb(16 11 4 / ${0.055 * strength})`)
    // A tube of paper: bright where it faces the lamps above, dark underneath.
    const curl = (CURL * h) / 12
    for (let n = 0; n < 12; n++) {
      const turn = (n + 0.5) / 12
      const lit = Math.max(0, 1 - Math.abs(turn - 0.38) / 0.3)
      const dark = turn < 0.12 ? 0.22 * (turn / 0.12) : 0.5 * clamp01((turn - 0.55) / 0.45) ** 1.5
      const colour = lit > 0 ? `rgb(255 255 255 / ${0.3 * strength * lit})` : `rgb(16 11 4 / ${strength * dark})`
      stroke((n + 0.5 - 12) * curl, curl, colour)
    }
    c.restore()
    // The camera in front shows one paper or the other.
    c.save()
    c.clip(at(display))
    this.scene(f, rect, k < 0.5 ? look : to, 1)
    c.restore()
  }

  /** The lower edge of a sheet that has come down as far as `k`, from left to right. It keeps to the old one. */
  private hem(sheet: Point[], k: number): Point[] {
    const { along } = this.move
    const last = along.length - 1
    const steps = 24
    return Array.from({ length: steps + 1 }, (_, n) => {
      const s = n / steps
      const v = Math.min(1, k + SAG * (1 - (2 * s - 1) ** 2) * Math.min(1, k / 0.1))
      const i = Math.max(1, along.findIndex((a) => a >= v))
      const part = clamp01((v - along[i - 1]) / (along[i] - along[i - 1]))
      const down = (a: Point, b: Point): Point => [mix(a[0], b[0], part), mix(a[1], b[1], part)]
      const [left, right] = [down(sheet[i - 1], sheet[i]), down(sheet[2 * last + 2 - i], sheet[2 * last + 1 - i])]
      return [mix(left[0], right[0], s), mix(left[1], right[1], s)]
    })
  }
}
