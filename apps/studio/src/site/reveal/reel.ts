/**
 * The frames of the move. They arrive coarse first: every sixteenth, then every eighth, so there is a whole move after
 * a few hundred kilobytes. The ones between wait until the camera has moved, because many visitors never move it.
 * Files stay packed in memory. Only the frames near the camera are unpacked, plus a few along the whole way for jumps.
 */

const AT_ONCE = 5
const FIRST_PASSES = 8
/** One in this many stays unpacked. */
const COARSE = 8
/** Unpacked frames kept on either side. */
const NEAR = 5

export class Reel {
  private files = new Map<number, Blob>()
  private frames = new Map<number, ImageBitmap>()
  private busy = new Set<number>()
  private aimed = 0
  private moved = () => {}
  private readonly motion = new Promise<void>((resolve) => (this.moved = resolve))
  private stopped = false

  constructor(
    private readonly count: number,
    private readonly url: (i: number) => string,
    /** A frame can be drawn that could not be before. */
    private readonly ready: (i: number, frame: ImageBitmap) => void,
  ) {}

  /** The first and last frame are left out, the page has them as large stills. */
  async load() {
    const seen = new Set<number>()
    for (let step = 16; step >= 1; step /= 2) {
      if (step < FIRST_PASSES) await this.motion
      const pass: number[] = []
      for (let i = step; i < this.count - 1; i += step) if (!seen.has(i)) pass.push(i)
      for (const i of pass) seen.add(i)
      // From where the camera is outwards, so a fast scroll does not wait for the far end.
      pass.sort((a, b) => Math.abs(b - this.aimed) - Math.abs(a - this.aimed))
      await Promise.all(Array.from({ length: AT_ONCE }, () => this.collect(pass)))
    }
  }

  private async collect(pass: number[]) {
    for (let i = pass.pop(); i !== undefined && !this.stopped; i = pass.pop()) {
      const response = await fetch(this.url(i), { priority: 'low' }).catch(() => null)
      // A missing frame is no harm: its neighbours stand in.
      if (!response?.ok) continue
      this.files.set(i, await response.blob())
      if (this.wanted(i)) this.unpack(i)
    }
  }

  stop() {
    this.stopped = true
    for (const frame of this.frames.values()) frame.close()
    this.frames.clear()
  }

  aim(f: number) {
    this.aimed = f
    if (f > 0) this.moved()
    for (const [i, frame] of this.frames) {
      if (this.wanted(i, 2)) continue
      frame.close()
      this.frames.delete(i)
    }
    for (let i = Math.floor(f) - NEAR; i <= f + NEAR; i++) this.unpack(i)
  }

  /** The closest frames on either side that can be drawn now. */
  around(f: number): [below: number | null, above: number | null] {
    let below: number | null = null
    let above: number | null = null
    for (const i of this.frames.keys()) {
      if (i <= f && (below === null || i > below)) below = i
      if (i >= f && (above === null || i < above)) above = i
    }
    return [below, above]
  }

  get(i: number) {
    return this.frames.get(i)
  }

  private wanted(i: number, slack = 0) {
    return i % COARSE === 0 || Math.abs(i - this.aimed) <= NEAR + slack
  }

  private async unpack(i: number) {
    const file = this.files.get(i)
    if (!file || this.busy.has(i) || this.frames.has(i)) return
    this.busy.add(i)
    const frame = await createImageBitmap(file).catch(() => null)
    this.busy.delete(i)
    if (!frame) return
    if (this.stopped || !this.wanted(i, 2)) return frame.close()
    this.frames.set(i, frame)
    this.ready(i, frame)
  }
}
