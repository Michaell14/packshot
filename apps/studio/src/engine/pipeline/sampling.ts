/** Where each sub-sample of the accumulation renderer sits on the lens, the light, the pixel and the shutter. */

/** `stride` reorders the digits. Large bases need that, or their first points line up on a diagonal. */
export function halton(index: number, base: number, stride = 1): number {
  let f = 1
  let r = 0
  let i = index
  while (i > 0) {
    f /= base
    r += f * (((i % base) * stride) % base)
    i = Math.floor(i / base)
  }
  return r
}

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))

/** Uniform point on a disk. */
function onDisk(u: number, v: number): [number, number] {
  const r = Math.sqrt(u)
  const t = v * Math.PI * 2
  return [Math.cos(t) * r, Math.sin(t) * r]
}

/** Moves a point of the unit disk into a regular polygon with one corner on top, keeping the spread even. */
export function throughBlades([x, y]: readonly [number, number], blades: number): [number, number] {
  if (blades < 3) return [x, y]
  const half = Math.PI / blades
  const side = (Math.atan2(y, x) - Math.PI / 2) / (2 * half)
  // Across one side of the polygon, equal areas lie at equal steps of the tangent.
  const a = Math.atan(((side - Math.floor(side)) * 2 - 1) * Math.tan(half))
  const angle = Math.PI / 2 + (Math.floor(side) * 2 + 1) * half + a
  const reach = (Math.hypot(x, y) * Math.cos(half)) / Math.cos(a)
  return [Math.cos(angle) * reach, Math.sin(angle) * reach]
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)

/**
 * Point `i` of `total` on the aperture. All of them form a sunflower, the
 * evenest way to fill a disk, visited in strides so that any run of them
 * already covers it. `spread` is the order that goes with the pixel offsets of `throughPoint`: together the two
 * leave a fifth less of a stair on a slightly blurred edge than the other order does.
 */
export function aperturePoint(i: number, total: number, blades: number, spread = false): [number, number] {
  let stride = Math.max(1, Math.round(total * (spread ? 0.145 : 0.81)))
  while (gcd(stride, total) > 1) stride++
  const k = (i * stride) % total
  const r = Math.sqrt((k + 0.5) / total)
  const t = k * GOLDEN_ANGLE + (spread ? Math.PI / 2 : 0)
  return throughBlades([Math.cos(t) * r, Math.sin(t) * r], blades)
}

/**
 * Lens blur every sub-sample gets on its own, as a share of its circle of
 * confusion: enough to close the gap to the neighbouring points of the aperture.
 */
export const lensGap = (total: number) => Math.min(0.6, 2 / Math.sqrt(total))

/** Shrinks the aperture by what the blur of `gap` adds, so the size of a blur does not depend on the sample count. */
export const lensShrink = (gap: number) => Math.sqrt(1 - (gap * gap * 2) / 3)

export interface SubSample {
  /** Sub-pixel offset in pixels, to the right and down. */
  aa: [number, number]
  /** Part of that offset which stands in for multisampling, and which shading does not follow. */
  point: [number, number]
  /** Aperture position, unit disk. */
  lens: [number, number]
  /** Position on the light source, unit disk. */
  light: [number, number]
  /** Position inside the shutter interval, 0..1. */
  shutter: number
}

/**
 * Whether a picture has so many sub-samples that none of them needs to be smooth by itself. Those leave out
 * multisampling, which shades most pixels of a finely tessellated device several times.
 */
export const isPlenty = (total: number) => total >= 48

/** `spread` moves the samples themselves over the four points that multisampling would have covered. */
export function subSample(i: number, total: number, blades = 0, spread = false): SubSample {
  const n = i + 1
  const lens = aperturePoint(i, total, blades, spread)
  const shrink = lensShrink(lensGap(total))
  return {
    ...(spread ? throughPoint(i) : { aa: betweenPoints(i), point: [0, 0] }),
    lens: [lens[0] * shrink, lens[1] * shrink],
    light: onDisk(halton(n, 5, 2), halton(n, 7, 3)),
    shutter: (0.5 + n * 0.6180339887498949) % 1,
  }
}

/** Point of a Sobol sequence, the evenest way to fill a square step by step. `x` and `y` shift it, bit by bit. */
export function sobol(i: number, x = 0, y = 0): [number, number] {
  let a = 0x80000000
  let b = 0x80000000
  for (let n = i; n > 0; n >>>= 1) {
    if (n & 1) {
      x ^= a
      y ^= b
    }
    a >>>= 1
    b ^= b >>> 1
  }
  return [(x >>> 0) / 2 ** 32, (y >>> 0) / 2 ** 32]
}

/** Half width of the pixel filter. */
const FILTER = 0.8

/**
 * A tent in place of the square pixel of a plain average. As sharp to the eye,
 * but thin bright lines fade from one pixel row to the next instead of stepping.
 */
const tent = (u: number) => (u < 0.5 ? Math.sqrt(2 * u) - 1 : 1 - Math.sqrt(2 - 2 * u)) * FILTER

/**
 * Offset of a multisampled sub-sample. The steps are the best of a long search, together with the four points that
 * each covers: a bright line much thinner than a pixel beats a fifth less than with a Halton sequence.
 */
const betweenPoints = (i: number): [number, number] => [
  tent((0.433 + i * 0.8749) % 1),
  tent((0.8564 + i * 0.4747) % 1),
]

/** Where multisampling covers a pixel. */
const POINTS: [number, number][] = [
  [-0.125, -0.375],
  [0.375, -0.125],
  [-0.375, 0.125],
  [0.125, 0.375],
]

/**
 * A place in the tents around all four points, and the point it belongs to.
 * The places are laid out first, because edges are only as smooth as those are even.
 */
function throughPoint(i: number): Pick<SubSample, 'aa' | 'point'> {
  // The best of a hundred thousand shifts: edges of parts and of pictures come out smooth at any angle.
  const [x, y] = sobol(i, 0x5ad54fa6, 0x62430720).map(widened)
  const near = POINTS.map(([px, py]) => Math.max(0, FILTER - Math.abs(x - px)) * Math.max(0, FILTER - Math.abs(y - py)))
  let left = ((0.6851 + i * 0.7548776662) % 1) * near.reduce((a, b) => a + b)
  const point = POINTS[Math.max(0, near.findIndex((share) => (left -= share) < 0))]
  return { aa: [x, y], point }
}

/** Turns even numbers into places in four tents, one around each point. The points take turns along both axes. */
function widened(u: number): number {
  let low = -FILTER - 0.375
  let high = -low
  while (high - low > 1e-5) {
    const x = (low + high) / 2
    let share = 0
    for (const [p] of POINTS) {
      const t = Math.min(1, Math.max(-1, (x - p) / FILTER))
      share += (t < 0 ? (1 + t) ** 2 / 2 : 1 - (1 - t) ** 2 / 2) / 4
    }
    if (share < u) low = x
    else high = x
  }
  return (low + high) / 2
}
