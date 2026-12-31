import { ANIMATED_PRESETS } from './presets/backgrounds'
import type { Shot } from './schema'

/** Colours for words that can be read over the backdrop of a shot. */

type Backdrop = Pick<Shot, 'background'>

const DARK = '#111111'
const LIGHT = '#ffffff'

/** What the contrast formula adds for the light that a screen itself mirrors. */
const GLARE = 0.05

/** Contrast between two luminances, 1 for none to 21. */
const ratio = (a: number, b: number) => (Math.max(a, b) + GLARE) / (Math.min(a, b) + GLARE)

/** Relative luminance as the accessibility guidelines define it, 0 for black to 1 for white. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length

/** Percent of a moving backdrop that a colour fills which its palette did not have. */
const ACCENT = 10

/**
 * Every colour of a moving backdrop counts for as much as there is of it. Averaged as contrast is seen, in steps of
 * equal ratio, or a few highlights would make a dark cloth a light one.
 */
function moving({ preset, colors }: Shot['background']['animated']): number {
  const { shares = [] } = ANIMATED_PRESETS.find((p) => p.id === preset) ?? {}
  const share = colors.map((_, i) => shares[i] ?? ACCENT)
  const steps = colors.reduce((sum, c, i) => sum + Math.log(luminance(c) + GLARE) * share[i], 0)
  return Math.exp(steps / share.reduce((a, b) => a + b)) - GLARE
}

function behind({ background }: Backdrop): number {
  const { type, color, gradient, animated, brightness } = background
  const light = () => {
    if (type === 'gradient') return mean(gradient.stops.map((s) => luminance(s.color)))
    return type === 'animated' ? moving(animated) : luminance(color)
  }
  return Math.min(1, light() * brightness)
}

/** Contrast between a colour and the backdrop, 1 for none to 21, as far as the colours of the backdrop tell. */
export function contrast(color: string, shot: Backdrop): number {
  return ratio(luminance(color), behind(shot))
}

/** Near black or white, whichever is easier to read over most of these colours. For words that lie on a picture. */
export function legibleOver(colors: string[]): string {
  const values = colors.map(luminance)
  const worst = (color: string) => {
    const ink = luminance(color)
    return values.map((v) => ratio(ink, v)).sort((a, b) => a - b)[Math.floor(values.length / 10)] ?? 0
  }
  return worst(DARK) > worst(LIGHT) ? DARK : LIGHT
}

/** Near black or white, whichever reads better over the backdrop. */
export const legible = (shot: Backdrop): string => (contrast(DARK, shot) > contrast(LIGHT, shot) ? DARK : LIGHT)
