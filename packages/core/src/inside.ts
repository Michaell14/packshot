import { evaluateShot } from './anim'
import { type Area, type Box, coverage, layerArea, reach } from './coverage'
import type { Camera, Shot } from './schema'

/** What stays in the picture while the camera moves, or while the frame takes another shape. */

/** A shot in a frame of some shape. */
export interface View {
  shot: Shot
  aspect: number
}

/** Steps back by turning the zoom alone, which draws everything towards the middle. */
const zoomed = (camera: Camera, zoom: number): Camera => ({ ...camera, zoom: camera.zoom * zoom })

/** What each layer of an evaluated shot covers, in their order. Null for one that cannot be seen. */
export type Measure = (now: Shot, aspect: number) => (Area | null)[]

const estimate: Measure = ({ layers }, aspect) =>
  layers.map((l) => (l.visible && l.opacity > 0.05 ? layerArea(l, aspect) : null))

/** Devices get this close to the edge at most, where 1 is the edge itself. */
const EDGE = 0.94

/** Moments a whole shot is looked at. */
export const looks = ({ duration }: Pick<Shot, 'duration'>) => Array.from({ length: 9 }, (_, i) => (i / 8) * duration)

/** Whether part of the picture is under a box. */
export const touches = ({ x0, y0, x1, y1 }: Area, { x, y, halfWidth, halfHeight }: Box) =>
  2 * x0 - 1 < x + halfWidth && 2 * x1 - 1 > x - halfWidth && 1 - 2 * y1 < y + halfHeight && 1 - 2 * y0 > y - halfHeight

/**
 * How much of its zoom a shot can keep, from 1 down to `least`. Devices that were wholly in the picture `before` still
 * are at the same moments, and words they were clear of are not covered. `back` says how the camera steps back.
 */
export const zoomToKeep = (
  before: View,
  after: View,
  times: number[],
  least: number,
  { measure = estimate, back = zoomed } = {},
): number => keeper(before, times, measure)(after, least, back)

/** `zoomToKeep` for many shots that come after the same one. */
export function keeper({ shot, aspect }: View, times: number[], measure = estimate) {
  const moments = times.flatMap((t) => {
    const was = coverage(shot, aspect, t)
    return reach(was) <= 1 ? [{ t, was, there: measure(evaluateShot(shot, t), aspect) }] : []
  })
  return (after: View, least: number, back = zoomed): number => {
    const wanted = moments.map(({ t, was, there }) => {
      const here = there.length ? measure(evaluateShot(after.shot, t), after.aspect) : []
      const clear = here.filter((area, i) => area && there[i] && !touches(there[i], was)) as Area[]
      return { t, edge: Math.max(EDGE, reach(was)), clear }
    })
    const holds = (zoom: number) =>
      wanted.every(({ t, edge, clear }) => {
        const is = coverage(after.shot, after.aspect, t, (camera) => back(camera, zoom))
        return reach(is) <= edge && !clear.some((area) => touches(area, is))
      })
    for (let zoom = 1; zoom > least; zoom -= 0.02) if (holds(zoom)) return zoom
    return least
  }
}
