import type { Places } from './deck'
import { type Shape, shape } from './paper'
import { follow, type Track } from './view'

/** What the build has written into the page about the pictures of the opening. Null if it found none. */
export const known: { tracks: Record<Shape, Track>; places: Record<Shape, Places> } | null = JSON.parse(
  document.querySelector('#opening')?.textContent ?? 'null',
)

/** The camera move for a window of this shape. The picture at the end of the page has the camera of its first frame. */
export const moveNow = () => known && follow(known.tracks[shape()])
