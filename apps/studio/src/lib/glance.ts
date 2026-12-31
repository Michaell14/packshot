import { type Asset, DETAIL } from '@packshot/core'

/** What a glance at a picture tells about how to show it. Everything but `glance` itself works on bare pixels. */

type Pixels = Pick<ImageData, 'data' | 'width' | 'height'>

const luma = (data: ArrayLike<number>, i: number) => 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]
const hexAt = (data: ArrayLike<number>, i: number) =>
  `#${[0, 1, 2].map((c) => data[i + c].toString(16).padStart(2, '0')).join('')}`

/** Share of a picture that has to be clear for it to be an outline. The corners of a rounded one are less. */
const CLEAR = 0.08

export function isCutout({ data, width, height }: Pixels): boolean {
  let clear = 0
  for (let i = 3; i < data.length; i += 4) clear += 1 - data[i] / 255
  return clear > CLEAR * width * height
}

/** Places down the sides whose colour is kept. */
const SIDES = 8

export function sidesOf({ data, width, height }: Pixels): string[] {
  const row = height / SIDES
  return Array.from({ length: SIDES }, (_, k) => {
    // The one in the middle of its kind, so that a line or a button at the edge does not tint the page.
    const seen = Array.from({ length: row * 2 }, (_, n) => ((k * row + (n >> 1)) * width + (n % 2 ? width - 1 : 0)) * 4)
    return hexAt(data, seen.sort((a, b) => luma(data, a) - luma(data, b))[row])
  })
}

/** Families that colours are sorted into around the wheel. */
const HUES = 12
/** Difference between the strongest and the weakest channel from which there is a colour. */
const COLOURFUL = 70

/** The colour that stands out: strong, and more than a speck. */
export function accentOf({ data }: Pixels): string | undefined {
  const weight = new Float64Array(HUES)
  const best = new Int32Array(HUES).fill(-1)
  const strength = (i: number) => Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2])
  for (let i = 0; i < data.length; i += 4) {
    const chroma = strength(i)
    if (chroma < COLOURFUL) continue
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]]
    const turn = Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b) / (2 * Math.PI)
    const hue = Math.floor(((turn + 1) % 1) * HUES)
    weight[hue] += chroma * chroma
    if (best[hue] < 0 || chroma > strength(best[hue])) best[hue] = i
  }
  const top = weight.indexOf(Math.max(...weight))
  return best[top] < 0 ? undefined : hexAt(data, best[top])
}

/** Average change from one pixel to the next that counts as full. */
const BUSY = 32
/** Changes that are shading or noise. */
const STILL = 3

/** Where something is on a wide picture, as `Asset.detail` says it. */
export function detailOf({ data, width, height }: Pixels): string {
  const { columns, rows } = DETAIL
  const sum = new Float64Array(columns * rows)
  const count = new Float64Array(columns * rows)
  for (let y = 0; y + 1 < height; y++)
    for (let x = 0; x + 1 < width; x++) {
      const i = (y * width + x) * 4
      const change = Math.abs(luma(data, i) - luma(data, i + 4)) + Math.abs(luma(data, i) - luma(data, i + width * 4))
      const cell = Math.floor((y * rows) / height) * columns + Math.floor((x * columns) / width)
      sum[cell] += change > STILL ? change : 0
      count[cell]++
    }
  // A strip that is much wider than tall has cells without a pixel in them, and nothing happens there.
  return [...sum].map((v, i) => Math.min(9, Math.round(9 * Math.sqrt(v / (count[i] || 1) / BUSY)))).join('')
}

/** Places along a row where the colour jumps: where a sidebar ends, and a panel. Words have dozens. */
const JUMPS = 4
const JUMP = 24
/** Rows that have to be calm together. From afar a pixel covers a few, and would draw the feet of letters out. */
const RUN = 5

/** The first row of a strip that little happens along, there and right behind it, or -1. `up` looks from its last row. */
export function calmRow({ data, width, height }: Pixels, up = false): number {
  const isCalm = (y: number) => {
    let jumps = 0
    for (let x = 1; x < width; x++) {
      const i = (y * width + x) * 4
      if (Math.max(...[0, 1, 2].map((c) => Math.abs(data[i + c] - data[i + c - 4]))) > JUMP) jumps++
    }
    return jumps <= JUMPS
  }
  let run = 0
  for (let n = 0; n < height; n++) {
    run = isCalm(up ? height - 1 - n : n) ? run + 1 : 0
    if (run === RUN) return up ? height - 1 - n + (RUN - 1) : n - (RUN - 1)
  }
  return -1
}

/** Pixels a picture is looked at in, each way. */
const LOOK = 48
/** The same for its colours and what is on it, across and at most down. */
const CLOSER = [240, 480] as const
/** Share of the height at both ends that a calm row is looked for in, and the pixels that takes. */
const ENDS = 0.05
const STRIP = [256, 40] as const

/** Looks at a decoded picture. One that is a shape of its own, like a logo, has no sides to go on from. */
export function glance(picture: ImageBitmap | HTMLCanvasElement | HTMLImageElement): Pick<Asset, 'cutout' | 'sides' | 'calm' | 'accent' | 'detail'> {
  const { width: w, height: h } = picture
  const part = (y: number, high: number, width: number, height: number): Pixels => {
    const canvas = document.createElement('canvas')
    Object.assign(canvas, { width, height })
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(picture, 0, y, w, high, 0, 0, width, height)
    return ctx.getImageData(0, 0, width, height)
  }
  const small = part(0, h, LOOK, LOOK)
  if (isCutout(small)) return { cutout: true }
  const [across, most] = CLOSER
  const closer = part(0, h, across, Math.max(8, Math.min(most, Math.round((across * h) / w))))
  const end = h * ENDS
  const [first, last] = [calmRow(part(0, end, ...STRIP)), calmRow(part(h - end, end, ...STRIP), true)]
  const at = (row: number) => Number(((row / STRIP[1]) * ENDS).toFixed(4))
  const accent = accentOf(closer)
  return {
    cutout: false,
    sides: sidesOf(small),
    ...(first >= 0 && last >= 0 && { calm: [at(first), 1 - at(STRIP[1] - 1 - last)] }),
    ...(accent && { accent }),
    ...(w > h && { detail: detailOf(closer) }),
  }
}
