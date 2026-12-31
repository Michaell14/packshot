import { GIFEncoder, type Palette, quantize } from 'gifenc'

/** Palette slot for "leave this pixel alone" or, in transparent GIFs, for "nothing here". */
const CLEAR = 255
/** Steps out of 255 a pixel may drift before it is drawn again. Hides noise that would bloat the file. */
const STILL = 3
/** GIF pixels are either there or not. This pattern turns soft shadows into a fine screen instead of a black patch. */
const SCREEN = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => v * 16 + 8)

/** Finds the closest palette colour, remembering answers for similar colours. */
function matcher(palette: Palette) {
  const known = new Int16Array(1 << 16).fill(-1)
  return (r: number, g: number, b: number): number => {
    const key = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)
    if (known[key] >= 0) return known[key]
    let best = 0
    let least = Infinity
    for (let i = 0; i < palette.length; i++) {
      const p = palette[i]
      // The eye is most sensitive to green and least to blue.
      const d = 3 * (p[0] - r) ** 2 + 6 * (p[1] - g) ** 2 + 2 * (p[2] - b) ** 2
      if (d < least) {
        least = d
        best = i
      }
    }
    return (known[key] = best)
  }
}

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v)

/**
 * Encodes frames one by one. Every frame gets the best palette for what moved
 * in it, and error diffusion spreads what the palette cannot express.
 */
export class GifWriter {
  private encoder = GIFEncoder()
  private shown: Uint8ClampedArray | null = null
  private frames = 0

  constructor(
    private width: number,
    private height: number,
    private fps: number,
    private transparent: boolean,
  ) {}

  /** Encodes a frame and returns the bytes to append to the file. */
  add(data: Uint8ClampedArray): Uint8Array<ArrayBuffer> {
    const { width, height, encoder, transparent } = this
    const draw = this.changes(data)
    let count = 0
    for (const d of draw) count += d
    const used = new Uint8Array(Math.max(1, count) * 4)
    for (let i = 0, o = 0; i < draw.length; i++) {
      if (!draw[i]) continue
      used[o++] = data[i * 4]
      used[o++] = data[i * 4 + 1]
      used[o++] = data[i * 4 + 2]
      used[o++] = 255
    }
    const palette = quantize(used, CLEAR, { format: 'rgb565' })
    const index = this.dither(data, draw, palette)
    // Times are hundredths of a second, so rounding is carried from frame to frame.
    const at = (n: number) => Math.round((n * 100) / this.fps)
    const delay = (at(this.frames + 1) - at(this.frames)) * 10
    this.frames++
    encoder.stream.reset()
    encoder.writeFrame(index, width, height, {
      palette,
      delay,
      transparent: true,
      transparentIndex: CLEAR,
      dispose: transparent ? 2 : 1,
    })
    return encoder.bytes()
  }

  finish(): Uint8Array<ArrayBuffer> {
    this.encoder.stream.reset()
    this.encoder.finish()
    return this.encoder.bytes()
  }

  /** Marks the pixels this frame has to draw. */
  private changes(data: Uint8ClampedArray): Uint8Array {
    const draw = new Uint8Array(this.width * this.height)
    if (this.transparent) {
      const { width } = this
      for (let i = 0; i < draw.length; i++) {
        const row = Math.floor(i / width)
        draw[i] = data[i * 4 + 3] > SCREEN[(row & 3) * 4 + ((i - row * width) & 3)] ? 1 : 0
      }
      return draw
    }
    const { shown } = this
    if (!shown) {
      this.shown = data.slice()
      return draw.fill(1)
    }
    for (let i = 0, o = 0; i < draw.length; i++, o += 4) {
      const same =
        Math.abs(data[o] - shown[o]) <= STILL &&
        Math.abs(data[o + 1] - shown[o + 1]) <= STILL &&
        Math.abs(data[o + 2] - shown[o + 2]) <= STILL
      if (same) continue
      draw[i] = 1
      shown[o] = data[o]
      shown[o + 1] = data[o + 1]
      shown[o + 2] = data[o + 2]
    }
    return draw
  }

  /** Floyd-Steinberg, turning around at every row so the pattern has no direction. */
  private dither(data: Uint8ClampedArray, draw: Uint8Array, palette: Palette): Uint8Array {
    const { width, height } = this
    const index = new Uint8Array(width * height).fill(CLEAR)
    const nearest = matcher(palette)
    // One spare pixel on both sides saves the bounds checks.
    let here = new Float32Array((width + 2) * 3)
    let below = new Float32Array((width + 2) * 3)
    for (let y = 0; y < height; y++) {
      const step = y & 1 ? -1 : 1
      for (let k = 0, x = step > 0 ? 0 : width - 1; k < width; k++, x += step) {
        const i = y * width + x
        if (!draw[i]) continue
        const e = (x + 1) * 3
        const r = clamp(data[i * 4] + here[e])
        const g = clamp(data[i * 4 + 1] + here[e + 1])
        const b = clamp(data[i * 4 + 2] + here[e + 2])
        const best = nearest(r, g, b)
        index[i] = best
        const p = palette[best]
        const ahead = e + step * 3
        const behind = e - step * 3
        for (let c = 0; c < 3; c++) {
          const err = ((c === 0 ? r : c === 1 ? g : b) - p[c]) / 16
          here[ahead + c] += err * 7
          below[behind + c] += err * 3
          below[e + c] += err * 5
          below[ahead + c] += err
        }
      }
      ;[here, below] = [below, here]
      below.fill(0)
    }
    return index
  }
}
