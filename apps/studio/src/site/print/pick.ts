import type { Vec3 } from '@packshot/core'
import type { Frame, Still } from './compositor'
import { add, apply, clamp, depthAt, dot, inverseDepth, ontoPlate, rayAt, scale, sub } from './optics'

/** The outline of the devices, small enough to look things up in. */
export interface Outline {
  width: number
  height: number
  covers: (u: number, v: number) => boolean
}

export function outlineOf(matte: HTMLImageElement): Outline {
  const width = 320
  const height = Math.round((width * matte.naturalHeight) / matte.naturalWidth)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const c = canvas.getContext('2d', { willReadFrequently: true })!
  c.drawImage(matte, 0, 0, width, height)
  const { data } = c.getImageData(0, 0, width, height)
  const covers = (u: number, v: number) => {
    const x = clamp(Math.floor(u * width), 0, width - 1)
    const y = clamp(Math.floor((1 - v) * height), 0, height - 1)
    return data[(y * width + x) * 4] > 127
  }
  return { width, height, covers }
}

export interface Spot {
  /** Index of the body that was hit, or null for the paper. */
  body: number | null
  point: Vec3
  /** Distance along the view, which is what a lens is focused at. */
  distance: number
}

/** What lies under a place in the frame, from -1 to 1 with y up. */
export function pickSpot(still: Still, outline: Outline, { view }: Frame, x: number, y: number): Spot {
  const at = (depth: number) => add(view.eye, scale(rayAt(view, x, y), depth))
  for (let i = still.bodies.length - 1; i >= 0; i--) {
    const { planes, box } = still.bodies[i]
    const inverses = planes.map((p) => inverseDepth(view, p))
    const depths = inverses.map((l) => depthAt(l, x, y))
    const plane = depths[1] < depths[0] ? 1 : 0
    const [u, v] = apply(ontoPlate(view, planes[plane], still.view), x, y)
    if (u < box[0] || v < box[1] || u > box[2] || v > box[3] || !outline.covers(u, v)) continue
    return { body: i, point: at(depths[plane]), distance: depths[plane] }
  }
  const down = rayAt(view, x, y)[1]
  const ground = (still.ground - view.eye[1]) / Math.min(down, -1e-4)
  // Nobody wants the horizon in focus.
  const depth = Math.min(ground, view.distance * 1.7)
  return { body: null, point: at(depth), distance: depth }
}

export const distanceTo = ({ view }: Frame, point: Vec3) => dot(sub(point, view.eye), view.forward)
