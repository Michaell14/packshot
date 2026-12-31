/** What people would call a colour, so that a row of them can be told apart without seeing them. */

/** Lightness, chroma and hue in OKLCH, where equal steps look equal. */
function perceived(hex: string): [lightness: number, chroma: number, hue: number] {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  const hue = (Math.atan2(y, x) * 180) / Math.PI
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(x, y), (hue + 360) % 360]
}

/** Where each hue ends, in degrees. */
const HUES: [until: number, name: string][] = [
  [12, 'pink'],
  [34, 'red'],
  [68, 'orange'],
  [100, 'yellow'],
  [125, 'lime'],
  [170, 'green'],
  [205, 'teal'],
  [240, 'sky blue'],
  [272, 'blue'],
  [300, 'violet'],
  [330, 'purple'],
  [361, 'pink'],
]

/** Dark or muted, these go by names of their own. */
const DARKER: Record<string, string> = { orange: 'brown', yellow: 'olive', lime: 'olive', 'sky blue': 'blue' }

export function colourName(hex: string): string {
  const [l, c, h] = perceived(hex)
  const say = (name: string) => name[0].toUpperCase() + name.slice(1)
  if (l > 0.985 && c < 0.01) return 'White'
  if (l < 0.18) return 'Black'
  // A pale orange is what a wall or a sheet of paper is painted in.
  if (l > 0.8 && c > 0.01 && c < 0.06 && h > 45 && h < 100) return 'Beige'
  if (c < 0.022) return l > 0.88 ? 'Light grey' : l > 0.55 ? 'Grey' : l > 0.3 ? 'Dark grey' : 'Near black'
  let hue = HUES.find(([until]) => h < until)![1]
  if (l < 0.58 && DARKER[hue]) hue = DARKER[hue]
  if (l > 0.86 && c < 0.13) return say(`pale ${hue}`)
  if (l < 0.4) return say(`dark ${hue}`)
  if (c < 0.07) return say(`greyish ${hue}`)
  return say(l > 0.76 && hue !== 'yellow' && hue !== 'lime' ? `light ${hue}` : hue)
}

/** Whether a mark on it has to be dark to be seen. */
export const isLight = (hex: string) => perceived(hex)[0] > 0.68
