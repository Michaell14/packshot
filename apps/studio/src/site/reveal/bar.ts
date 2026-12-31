import { bright, type Glow } from './glow'
import type { Rect } from './view'

const bar = document.querySelector<HTMLElement>('.bar')!
const theme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')!
/** The home link, the other links and the button. Each is as dark or as light as the place it lies on asks for. */
const items = [...bar.children] as HTMLElement[]
/** A word is cut where the ground under it changes. The button has a ground of its own and is never cut. */
const slices = items.map((el) => (el.matches('.button') ? 1 : 24))

/** What a browser on a phone paints its own bars with: the solid colours of `landing.css`, and the top of the pictures. */
const AROUND = { wall: '#e6e8ea', cast: '#cad3e2', dark: '#151516', red: '#cf4119', light: '#dfc06c', deep: '#1d2126' }
/** The same for the last picture on the papers of the visitor. */
const PAPERS: Record<string, string> = { vermilion: '#bd3d29', cobalt: '#2a46ad', sage: '#3f725f', chalk: '#dfd8cd' }

/** The colours of a solid bar in `landing.css`. */
export type Strip = 'wall' | 'cast' | 'dark' | 'red'

export function setBar(back: Strip) {
  if (bar.dataset.back === back) return
  bar.dataset.back = back
  bar.style.background = ''
  for (const item of items) delete item.dataset.on
  theme.content = AROUND[back]
}

/** What an item lies on from left to right, and where each part ends, as a share of its width. */
type Part = [ground: Ground, end: number]

function lay(item: HTMLElement, parts: Part[]) {
  // A narrow window hides a link, and then nothing is under it.
  if (!parts.length) return
  const [[first]] = parts
  const cut = parts.some(([ground]) => ground !== first)
  item.dataset.on = cut ? 'both' : first
  if (!cut) return
  const stops = parts.map(([ground, end], n) => `var(--on-${ground}) ${(parts[n - 1]?.[1] ?? 0) * 100}% ${end * 100}%`)
  item.style.setProperty('--cut', `linear-gradient(90deg, ${stops.join()})`)
  item.style.setProperty('--first', `var(--on-${first})`)
}

/** No bar at all: the words lie on the picture itself. `grounds` says from left to right what is under each item. */
export function setOn(grounds: Ground[][]) {
  bar.dataset.back = 'none'
  bar.style.background = ''
  items.forEach((item, i) => {
    const under = grounds[i]
    lay(item, under.map((ground, n) => [ground, (n + 1) / under.length]))
  })
  theme.content = grounds[0][0] === 'light' ? AROUND.light : AROUND.deep
}

/** The same ground under everything, which may be a paper by name. */
export function setAllOn(ground: Ground, paper = '') {
  setOn(items.map(() => [ground]))
  if (paper) theme.content = PAPERS[paper]
}

/** The window that the picture shrinks into, and the size of the tab that stands on its top left corner. */
export interface Window extends Rect {
  tab: { w: number; h: number }
}

/**
 * While the picture shrinks into the editor the header has the wall, the dark window and in it the picture behind it,
 * which starts at `picture`. The header paints the first two itself, exactly where they are. Nobody sees that, but the
 * words in the window pass behind it. A side of the window cuts the words that it runs through, so that they can be
 * read on both sides. Its top would cut all of them lengthwise. They change as a whole when it is half way up.
 */
export function setEdges({ x, y, w, tab }: Window, picture: number) {
  const { clientHeight: height, clientWidth: width } = bar
  if (y >= height) return setBar('wall')
  const [top, body] = [Math.max(0, y), Math.min(height, Math.max(0, y + tab.h))]
  const block = (colour: string, left: number, from: number, right: number, to: number) => {
    const [a, b] = [Math.max(0, left), Math.min(width, right)]
    return b > a && to > from
      ? [`linear-gradient(var(${colour}) 0 0) ${a}px ${from}px / ${b - a}px ${to - from}px no-repeat`]
      : []
  }
  bar.dataset.back = 'edge'
  // Edges rarely fall on whole pixels. The wall reaches one further, or the picture would show in a hairline between two.
  bar.style.background = [
    ...block('--dark', x, top, x + tab.w, body + 1),
    ...block('--dark', x, body, x + w, Math.min(height, picture)),
    ...block('--wall', 0, 0, width, top + 1),
    ...block('--wall', x + tab.w - 1, top, width, body + 1),
    ...block('--wall', 0, top, x + 1, height),
    ...block('--wall', x + w - 1, body, width, height),
  ].join()
  const half = height / 2
  const [onTab, onBody]: Ground[] = [y, y + tab.h].map((edge) => (edge < half ? 'dark' : 'light'))
  const under: Part[] = [['light', x], [onTab, x + tab.w], [onBody, x + w], ['light', Infinity]]
  measure()
  items.forEach((item, i) => {
    const [from, to] = spans[i]
    const middle = (from + to) / 2
    if (slices[i] === 1) return lay(item, [[under.find(([, end]) => end > middle)![0], 1]])
    const behind = under.filter(([, end], n) => end > from && (under[n - 1]?.[1] ?? 0) < to)
    lay(item, behind.map(([ground, end]) => [ground, Math.min(1, (end - from) / (to - from))]))
  })
  theme.content = y > 0 ? AROUND.wall : AROUND.dark
}

export const barHeight = () => bar.offsetHeight

export type Ground = 'light' | 'dark'

/** Half the height of the words in the header. What is above and below them does not matter. */
const HALF = 8
/** Words change a little after half of what they lie on has, and change back a little later too, so they never flicker. */
const SLACK = 0.08

/** Left and right end of everything in the header, read again when something in it has changed its size. */
let spans: [from: number, to: number][] = []
const sizes = new ResizeObserver(() => (spans = []))
for (const el of [bar, ...items]) sizes.observe(el)
const measure = () => {
  if (!spans.length) spans = items.map((el) => el.getBoundingClientRect()).map((r) => [r.left, r.right])
}

let grounds: Ground[][] = slices.map((count) => Array<Ground>(count).fill('light'))

/**
 * What is under each item of the header, which lies on a picture. `across` and `down` turn a place on the page into one
 * in the picture. The button hides what is right behind it, so whoever knows the picture may say what it lies on.
 */
export function groundsOn(glow: Glow, across: (px: number) => number, down: (px: number) => number, button?: Ground) {
  measure()
  const middle = bar.offsetHeight / 2
  const [top, bottom] = [down(middle - HALF), down(middle + HALF)]
  grounds = spans.map(([from, to], i) => {
    if (button && slices[i] === 1) return [button]
    const slice = (to - from) / slices[i]
    return grounds[i].map((before, n): Ground => {
      const share = bright(glow, across(from + n * slice), top, across(from + (n + 1) * slice), bottom)
      return share > 0.5 + (before === 'light' ? -SLACK : SLACK) ? 'light' : 'dark'
    })
  })
  return grounds
}

/** The middle of the button, which is not there on the first screen of a phone. */
export function buttonAt(): [x: number, y: number] {
  const { left, width } = items.at(-1)!.getBoundingClientRect()
  return width ? [left + width / 2, bar.offsetHeight / 2] : [bar.clientWidth * 0.8, bar.offsetHeight / 2]
}
