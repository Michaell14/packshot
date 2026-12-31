/** Where a picture is bright and where it is dark, coarse, so the words of the header can be read on it. */
export type Glow = boolean[]

const COLUMNS = 160
const ROWS = 80
/** Luminance at which the blue-black of the header and white can be read equally well. */
const EVEN = 0.2

const light = Float32Array.from({ length: 256 }, (_, v) => (v / 255) ** 2.2)
let context: OffscreenCanvasRenderingContext2D | null = null

export function glowOf(image: CanvasImageSource): Glow {
  context ??= new OffscreenCanvas(COLUMNS, ROWS).getContext('2d', { willReadFrequently: true })!
  context.drawImage(image, 0, 0, COLUMNS, ROWS)
  const { data } = context.getImageData(0, 0, COLUMNS, ROWS)
  return Array.from(
    { length: COLUMNS * ROWS },
    (_, n) => 0.2126 * light[data[n * 4]] + 0.7152 * light[data[n * 4 + 1]] + 0.0722 * light[data[n * 4 + 2]] > EVEN,
  )
}

const cell = (at: number, count: number) => Math.min(count - 1, Math.max(0, Math.floor(at * count)))

/** How much of a part of the picture is bright. The corners are given in fractions of it. */
export function bright(glow: Glow, left: number, top: number, right: number, bottom: number): number {
  let [sum, count] = [0, 0]
  for (let row = cell(top, ROWS); row <= cell(bottom, ROWS); row++) {
    for (let column = cell(left, COLUMNS); column <= cell(right, COLUMNS); column++) {
      if (glow[row * COLUMNS + column]) sum++
      count++
    }
  }
  return sum / count
}
