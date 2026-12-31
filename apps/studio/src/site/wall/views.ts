import { arrange, type Crowded, type Taste } from './arrange'
import { type Gaps, type Hang, hang, type Nail } from './hang'

/**
 * A wall is hung three times, for three widths. All of them are in the page and the style sheet picks one,
 * so nothing moves when scripts arrive or the window changes.
 */
export const VIEWS = ['wide', 'mid', 'slim'] as const
export type View = (typeof VIEWS)[number]

/** Media queries for `sizes`. `wall.css` has the same two numbers. */
export const FROM: Record<View, string> = { wide: '(min-width: 1100px)', mid: '(min-width: 600px)', slim: '' }

const GAPS: Record<View, Gaps> = {
  wide: { x: 0.021, y: 0.034 },
  mid: { x: 0.03, y: 0.062 },
  slim: { x: 0.041, y: 0.112 },
}

const TASTE: Record<View, Taste> = {
  wide: { low: 0.3, high: 0.56, least: 0.17, most: 4 },
  mid: { low: 0.42, high: 0.85, least: 0.26, most: 3 },
  slim: { low: 0.55, high: 1.75, least: 0.42, most: 2 },
}

export type Hangs = Record<View, Hang>

/** Pictures have one shape, words may have another in every view. */
export const byHand = (nails: Record<View, Nail[]>, ratio: (id: string, view: View) => number): Hangs =>
  each((view) => hang(nails[view], (id) => ratio(id, view), GAPS[view]))

export const byTaste = (ids: string[], ratio: (id: string) => number, crowded: Crowded): Hangs =>
  each((view) => hang(arrange(ids, ratio, GAPS[view], TASTE[view], crowded), ratio, GAPS[view]))

const each = (make: (view: View) => Hang): Hangs => ({ wide: make('wide'), mid: make('mid'), slim: make('slim') })

const percent = (v: number) => `${Number((v * 100).toFixed(3))}%`

/** Places as custom properties: `--wide-x`, `--mid-w` and so on. Heights are fractions of the height of the wall. */
export const styleOf = (hangs: Hangs, id: string): [name: string, value: string][] =>
  VIEWS.flatMap((view) => {
    const { height, places } = hangs[view]
    const { x, y, w, h } = places.get(id)!
    const names: [string, number][] = [['x', x], ['y', y / height], ['w', w], ['h', h / height]]
    return names.map(([name, value]) => [`--${view}-${name}`, percent(value)] as [string, string])
  })

export const heightsOf = (hangs: Hangs): [name: string, value: string][] =>
  VIEWS.map((view) => [`--${view}-ratio`, String(Number((1 / hangs[view].height).toFixed(5)))])
