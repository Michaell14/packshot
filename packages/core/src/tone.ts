import type { Shot } from './schema'
import { clamp } from './vec'

/** Colours that go with a picture, worked out where equal steps look equal (OKLCH). */

interface Lch {
  /** 0 black, 1 white. */
  l: number
  /** 0 grey. The strongest colours of a screen reach about 0.3. */
  c: number
  /** Radians. */
  h: number
}

function toLch(hex: string): Lch {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return { l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, c: Math.hypot(x, y), h: Math.atan2(y, x) }
}

function toHex({ l, c, h }: Lch): string {
  const [x, y] = [c * Math.cos(h), c * Math.sin(h)]
  const [p, q, s] = [
    l + 0.3963377774 * x + 0.2158037573 * y,
    l - 0.1055613458 * x - 0.0638541728 * y,
    l - 0.0894841775 * x - 1.291485548 * y,
  ].map((v) => v ** 3)
  const rgb = [
    4.0767416621 * p - 3.3077115913 * q + 0.2309699292 * s,
    -1.2684380046 * p + 2.6097574011 * q - 0.3413193965 * s,
    -0.0041960863 * p - 0.7034186147 * q + 1.707614701 * s,
  ]
  // A screen cannot show every colour at every lightness. The lightness stays.
  if (c > 0.002 && rgb.some((v) => v < -0.002 || v > 1.002)) return toHex({ l, c: c * 0.95, h })
  return `#${rgb
    .map((v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.max(v, 0) ** (1 / 2.4) - 0.055))
    .map((v) => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0'))
    .join('')}`
}

/** How light a colour looks, 0 to 1. */
export const lightness = (hex: string) => toLch(hex).l

/** Below this a colour is a grey with a tint. */
const GREY = 0.04

/** A ground that a picture with this edge stands out from: a quiet relative of its accent, or a grey. */
export function groundFor(edge: string, accent?: string): string {
  const { l } = toLch(edge)
  const { c, h } = toLch(accent ?? edge)
  const chroma = c < GREY ? Math.min(c, 0.01) : Math.min(c, 0.07)
  return toHex({ l: l > 0.55 ? Math.min(0.84, l - 0.12) : Math.max(0.3, l + 0.14), c: chroma, h })
}

/** Lightness between a backdrop and a page in front of it, for the page to have an outline without its shadow. */
const APART = 0.3

/** The accent of a page as the colour behind it, as light or dark as it takes for the page to stand out. */
export function backdropFor(edge: string, accent: string): string {
  const { l: page } = toLch(edge)
  const { l, c, h } = toLch(accent)
  if (Math.abs(l - page) >= APART) return accent
  return toHex({ l: page > 0.5 ? page - APART : page + APART, c, h })
}

/** Whether there is any colour in a colour. */
export const isColourful = (hex: string) => toLch(hex).c >= GREY

/** How far apart two hues can be to be of one kind, in radians. */
const KIN = 0.9
/** The most colour a shadow has. */
const DEEP = 0.12

const apart = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))

/** Where a shot has the colour that its shadow falls on. Null for a picture or a pattern. */
export const groundPath = ({ set, background }: Pick<Shot, 'set' | 'background'>): 'set.color' | 'background.color' | null =>
  set.id !== 'none' ? 'set.color' : background.type === 'color' ? 'background.color' : null

/** Whether a shadow is a deeper tone of its ground, as in daylight. Black, grey and any other colour are not. */
export function isToneOf(shadow: string, ground: string): boolean {
  const [s, g] = [shadow, ground].map(toLch)
  return s.c >= GREY && g.c >= GREY && apart(s.h, g.h) <= KIN
}

/** The colour of such a shadow once its ground gets another one: as light or dark next to that as it was. */
export function shadowOn(shadow: string, ground: string, next: string): string {
  if (ground === next || !isToneOf(shadow, ground)) return shadow
  const [s, g, n] = [shadow, ground, next].map(toLch)
  // On a pale ground it keeps enough colour to be told from grey, and to go along the next time as well.
  const least = n.c < GREY ? 0 : 1.2 * GREY
  return toHex({ l: Math.min(n.l, (s.l * n.l) / g.l), c: Math.min(DEEP, Math.max(least, (s.c * n.c) / g.c)), h: n.h })
}
