import { type Area, onDevices, shared } from '../coverage'
import { placeText, type TextPlace } from '../room'
import type { Shot } from '../schema'

/** Room between two texts that belong together, and to the edge of the picture. */
const LINE = 0.024
const MARGIN = 0.06

/**
 * Where new words go. A second text belongs right under the first, not wherever there is room. `anyway` steps back from
 * a detail as well.
 */
export function placeWords(shot: Shot, aspect: number, size: number, taken: Area[], anyway = false): TextPlace {
  const place = placeText(shot, aspect, size, taken, shot.duration, anyway)
  if (place.shot !== shot) return place
  // As much as placeText leaves for a second line.
  const height = size * 2.1
  const x0 = place.align === 'left' ? place.x : place.x - place.width / 2
  const areaAt = (y: number): Area => ({ x0, x1: x0 + place.width, y0: y - height / 2, y1: y + height / 2 })
  const under = taken
    .filter((o) => o.x0 < x0 + place.width && o.x1 > x0)
    .map((o) => Number((o.y1 + LINE + height / 2).toFixed(4)))
    .sort((a, b) => a - b)
    .find((y) => {
      const area = areaAt(y)
      return area.y0 >= 0 && area.y1 <= 1 - MARGIN && !onDevices(shot, aspect, area) && taken.every((o) => !shared(o, area))
    })
  return under === undefined ? place : { ...place, y: under }
}
