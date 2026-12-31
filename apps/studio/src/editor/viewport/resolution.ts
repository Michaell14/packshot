import type { Engine, FrameStats } from '@/engine'

/** Slowest frame that still feels immediate, in milliseconds. */
const BUDGET = 20
const FLOOR = 0.35
/** A little sharper than last time. Should that be too much, the first reading takes it back. */
const HOPE = 1.12
/** Frames per reading. The slowest one is left out, as it may be a one-off such as a shader compiling. */
const WINDOW = 4
/** Still for this long, and this many screen refreshes, means the person has stopped to look. */
const REST = 160
const REST_TICKS = 6

/**
 * Keeps interaction fluid on slow graphics hardware. While frames keep coming
 * and take too long, the canvas renders fewer pixels. Once the picture rests it
 * returns to full resolution.
 */
export class Resolution {
  private width = 0
  private height = 0
  private scale = 1
  /** Scale that was fast enough last time, to begin with as soon as frames keep coming again. */
  private known = 1
  private probe = 0
  private lastProbe = 0
  private lastDraw = 0
  private drew = false
  private idle = 0
  private gaps: number[] = []
  /** Frame time that led to a drop in resolution, until the next reading shows what the drop was worth. */
  private costBefore = 0
  /** Set once fewer pixels turned out not to help, for example when the browser caps the frame rate. */
  private capped = false

  constructor(private engine: Engine) {}

  /** Full size in device pixels. */
  resize(width: number, height: number) {
    if (width === this.width && height === this.height) return
    this.width = width
    this.height = height
    this.apply()
  }

  onFrame({ samples }: FrameStats) {
    if (samples !== 1) return
    this.drew = true
    this.lastDraw = performance.now()
    if (this.probe) return
    this.lastProbe = 0
    this.idle = 0
    this.gaps = []
    this.costBefore = 0
    this.probe = requestAnimationFrame(this.measure)
  }

  /** The gap between animation frames is the only honest reading of GPU load. */
  private measure = (now: number) => {
    // Counting refreshes too, because on very slow hardware a single frame can outlast the rest period.
    this.idle = this.drew ? 0 : this.idle + 1
    if (this.idle >= REST_TICKS && now - this.lastDraw > REST) {
      this.probe = 0
      if (this.scale === 1) return
      this.known = Math.min(1, this.scale * HOPE)
      this.rescale(1)
      return
    }
    if (this.drew && this.lastProbe) this.gaps.push(now - this.lastProbe)
    if (this.gaps.length && this.scale > this.known) {
      this.rescale(this.known)
      this.gaps = []
    }
    this.drew = false
    this.lastProbe = now
    if (this.gaps.length === WINDOW) this.judge()
    this.probe = requestAnimationFrame(this.measure)
  }

  private judge() {
    const cost = (this.gaps.reduce((a, b) => a + b) - Math.max(...this.gaps)) / (WINDOW - 1)
    this.gaps = []
    const wasted = this.costBefore > 0 && cost > this.costBefore * 0.9
    this.costBefore = 0
    if (cost <= BUDGET || this.capped) return
    if (wasted) {
      this.capped = true
      this.known = 1
      this.rescale(1)
    } else if (this.scale > FLOOR) {
      this.costBefore = cost
      // Cost follows pixel count, so the side length follows its square root.
      this.rescale(Math.max(FLOOR, Math.min(0.8, Math.sqrt((BUDGET * 0.8) / cost)) * this.scale))
    }
  }

  private rescale(scale: number) {
    this.scale = scale
    this.apply()
  }

  private apply() {
    const w = Math.max(1, Math.round(this.width * this.scale))
    const h = Math.max(1, Math.round(this.height * this.scale))
    // An export or an AI preview keeps the canvas until it is done. The engine applies the size after it.
    this.engine.resize(w, h)
  }

  dispose() {
    cancelAnimationFrame(this.probe)
  }
}
