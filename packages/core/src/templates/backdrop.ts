import type { Shot } from '../schema'
import type { Looks } from '../seat'
import { backdropFor, groundFor, isColourful } from '../tone'

/** What a backdrop drawn for the sample of a template becomes behind another picture, on other hardware. */

/** Screens a page has to fill for it to scroll. Below this there is nothing to see of that. */
export const MOVES = 1.15

/**
 * Stripes that travel with a page belong to that page. Behind another one the backdrop has a single colour: that of the
 * page beside it, wherever it has scrolled to, or its accent where that is black, white or grey.
 */
export function plainBehind(shot: Shot, id: string, { sides, accent }: Looks, length: number): Shot {
  const stripes = Object.keys(shot.tracks).filter((path) => path.startsWith('background.gradient.stops.'))
  const scroll = shot.tracks[`devices.${id}.screen.scroll`]
  if (!stripes.length || !scroll) return shot
  const tracks = Object.fromEntries(Object.entries(shot.tracks).filter(([path]) => !stripes.includes(path)))
  const plain = (color: string, keys?: Shot['tracks'][string]): Shot => ({
    ...shot,
    background: { ...shot.background, type: 'color', color },
    tracks: keys ? { ...tracks, 'background.color': keys } : tracks,
  })
  const { stops } = shot.background.gradient
  if (!sides?.length) return plain(stops[stops.length >> 1].color)
  /** The colour halfway down the screen. The window would be lost in front of its own grey. */
  const beside = (at: number) => {
    const y = (Math.max(0, length - 1) * at + 0.5) / Math.max(1, length)
    const side = sides[Math.min(sides.length - 1, Math.floor(y * sides.length))]
    if (isColourful(side)) return side
    return accent ? backdropFor(side, accent) : groundFor(side)
  }
  const keys = scroll.map((k) => ({ ...k, v: beside(k.v as number) }))
  const still = length < MOVES || keys.every((k) => k.v === keys[0].v)
  return plain(keys[0].v, still ? undefined : keys)
}
