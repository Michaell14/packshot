import type { Canvas } from '@packshot/core'
import { type ImageSettings, type VideoSettings, sizeLabel, videoFps } from './settings'

/** What makes a long export shorter, for people who did not come to wait for hours. */

/** Seconds from which a wait needs advice. */
const LONG = { film: 15 * 60, image: 3 * 60 }
/** Shares of the wait an idea has to get it down to, to be worth a word. */
const WORTH = 0.7
/** More than this is a menu. */
const MOST = 2

export interface Idea<Change> {
  label: string
  change: Change
  /** Seconds it takes then. */
  wait: number
}

/**
 * The strongest ideas. Where none of them alone is enough, all of them together are one press, because nobody wants to
 * find out how far three rounds of advice get them.
 */
function best<C extends object>(wait: number, long: number, ideas: Idea<C>[], waitWith: (change: C) => number): Idea<C>[] {
  const worth = ideas.filter((i) => i.wait <= wait * WORTH).sort((a, b) => a.wait - b.wait)
  if (worth.length < 2 || worth[0].wait < long) return worth.slice(0, MOST)
  const change = Object.assign({}, ...worth.map((i) => i.change)) as C
  const [first, ...rest] = worth.map((i) => i.label)
  const label = [first, ...rest.map((l) => l.charAt(0).toLowerCase() + l.slice(1))].join(', ')
  return [{ label, change, wait: waitWith(change) }, worth[0]]
}

const SMALLER = { '2160': '1080', '1440': '1080', '1080': '720' } as const

/** Changes to a film that shorten the wait, the strongest first. `waitWith` tells how long it takes after one. */
export function quickerFilm(
  wait: number,
  canvas: Canvas,
  settings: VideoSettings,
  waitWith: (change: Partial<VideoSettings>) => number,
): Idea<Partial<VideoSettings>>[] {
  if (wait < LONG.film) return []
  const ideas: Idea<Partial<VideoSettings>>[] = []
  const add = (label: string, change: Partial<VideoSettings>) => ideas.push({ label, change, wait: waitWith(change) })
  if (Number(settings.samples) > 8 && waitWith({ samples: '8' }) < LONG.film) add('8 samples', { samples: '8' })
  else if (settings.samples !== '1') add('No motion blur', { samples: '1' })
  if (settings.format !== 'gif') {
    if (Number(videoFps(canvas, settings)) > 30) add('30 fps', { fps: '30' })
    const size = settings.size !== '720' && SMALLER[settings.size]
    if (size) add(sizeLabel(canvas, size), { size })
  }
  return best(wait, LONG.film, ideas, waitWith)
}

/** The same for pictures. */
export function quickerImage(
  wait: number,
  settings: ImageSettings,
  waitWith: (change: Partial<ImageSettings>) => number,
): Idea<Partial<ImageSettings>>[] {
  if (wait < LONG.image) return []
  const ideas: Idea<Partial<ImageSettings>>[] = []
  const add = (label: string, change: Partial<ImageSettings>) => ideas.push({ label, change, wait: waitWith(change) })
  if (settings.detail === 'ultra') add('High detail', { detail: 'high' })
  else if (settings.detail === 'high') add('Draft detail', { detail: 'draft' })
  if (Number(settings.scale) > 1) {
    const scale = settings.scale === '2' ? '1' : '2'
    add(`${scale}× size`, { scale })
  }
  return best(wait, LONG.image, ideas, waitWith)
}
