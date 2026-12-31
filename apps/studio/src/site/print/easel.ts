import { Compositor, type Frame } from './compositor'
import { caughtUp } from './fence'
import { clamp } from './optics'

/**
 * Pixels for each pixel of the display, the best that the budget allows. Small letters on a tilted screen need more than
 * one, or they come out softer than in a picture that was rendered in peace.
 */
const FINE = [2, 1.5, 1]
const MAX_PIXELS = 5_200_000
/** Quiet time before a slow machine starts on the finished picture. */
const REST = 140

/**
 * A canvas that always shows the latest state of a photograph: at once while
 * something changes, and finished as soon as nothing does.
 */
export class Easel {
  readonly canvas = document.createElement('canvas')
  readonly compositor: Compositor
  private raf = 0
  private timer = 0
  private watch: ResizeObserver
  private gone = false
  /** Goes up with every picture, so that work on an older one can tell. */
  private turn = 0

  constructor(
    private host: HTMLElement,
    private frame: () => Frame,
    /** The browser took the GPU back. This easel is gone, and another one may work. */
    onLost: () => void,
  ) {
    const { canvas } = this
    canvas.className = 'hands-canvas'
    canvas.setAttribute('aria-hidden', 'true')
    canvas.hidden = true
    this.compositor = new Compositor(canvas)
    canvas.addEventListener('webglcontextlost', () => {
      if (this.gone) return
      this.dispose()
      onLost()
    })
    this.fit()
    // Another size clears a canvas. Drawn in the next frame only, it would flash black.
    this.watch = new ResizeObserver(() => this.fit() && !canvas.hidden && this.drawNow())
    this.watch.observe(host)
  }

  get aspect() {
    return this.canvas.width / this.canvas.height
  }

  private fit() {
    const { width, height } = this.host.getBoundingClientRect()
    if (!width || !height) return false
    const most = Math.sqrt(MAX_PIXELS / (width * height))
    const dense = clamp(devicePixelRatio, 1, 3)
    const k = FINE.map((fine) => dense * fine).find((density) => density <= most) ?? most
    const [w, h] = [Math.round(width * k), Math.round(height * k)]
    if (this.canvas.width === w && this.canvas.height === h) return false
    this.canvas.width = w
    this.canvas.height = h
    return true
  }

  /** Finishes the first picture out of sight, so nothing flashes when it takes over from the still. */
  async open(): Promise<void> {
    await this.compositor.measure(this.frame())
    if (this.gone) return
    await this.finish()
    if (this.gone) return
    // First in the host: above the still, which is not positioned, and below everything laid over the picture.
    this.host.prepend(this.canvas)
    this.canvas.hidden = false
  }

  /** Shows the present state in the next frame. */
  draw() {
    this.raf ||= requestAnimationFrame(() => {
      this.raf = 0
      this.drawNow()
    })
  }

  drawNow() {
    // Not on the page yet, or not any more.
    if (!this.canvas.isConnected) return
    clearTimeout(this.timer)
    this.turn++
    this.compositor.quick(this.frame())
    if (!this.compositor.swift) this.timer = window.setTimeout(() => void this.finish(), REST)
  }

  /** Finishes the present state out of sight. False when something newer came. */
  complete(): Promise<boolean> {
    clearTimeout(this.timer)
    return this.finish()
  }

  /** Copies what it shows. A browser forgets the pixels of a canvas like this one after every frame, so it draws them again. */
  copyTo(c: CanvasRenderingContext2D, width: number, height: number) {
    this.drawNow()
    c.drawImage(this.canvas, 0, 0, width, height)
  }

  /** Finishes a picture on another canvas. For use while this one is hidden. False when something newer came. */
  async print(frame: Frame, target: HTMLCanvasElement): Promise<boolean> {
    const size = [this.canvas.width, this.canvas.height]
    this.canvas.width = target.width
    this.canvas.height = target.height
    const done = await this.finish(frame)
    if (done) target.getContext('2d')!.drawImage(this.canvas, 0, 0)
    ;[this.canvas.width, this.canvas.height] = size
    return done
  }

  /** Works in strips between frames, and gives up when something newer has to be shown. */
  private async finish(frame = this.frame()): Promise<boolean> {
    const turn = ++this.turn
    for (const _ of this.compositor.develop(frame)) {
      await caughtUp(this.compositor.gl)
      if (turn !== this.turn || this.gone) return false
    }
    return true
  }

  dispose() {
    this.gone = true
    cancelAnimationFrame(this.raf)
    clearTimeout(this.timer)
    this.turn++
    this.watch.disconnect()
    this.canvas.remove()
    this.compositor.dispose()
  }
}
