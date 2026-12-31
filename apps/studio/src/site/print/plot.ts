import { type Shot, sampleKeys } from '@packshot/core'
import type { Plan } from './film'

/**
 * The plan as a drawing: when the camera rests on each area, and how zoom, turn
 * and focus run in between. A pure function, so the page can print the opening
 * plan into its HTML and the visitor's own plan replaces it in place.
 */

const LANES = [
  { path: 'camera.zoom', name: 'Zoom' },
  { path: 'camera.yaw', name: 'Turn' },
  { path: 'focus', name: 'Focus' },
] as const

/** Height of a lane, in units of a box 1000 wide that stretches to fit. */
const LANE = 100
const PAD = 14

/** So fine that straight lines pass for curves. */
const STEPS = 240

/** Focus is a point in space. How far across the screen it has moved says it best. */
function values(shot: Shot, path: (typeof LANES)[number]['path']): number[] {
  const track = path === 'focus' ? 'focus.point.0' : path
  const keys = shot.tracks[track]
  return Array.from({ length: STEPS + 1 }, (_, i) => {
    const v = keys ? (sampleKeys(keys, (i / STEPS) * shot.duration, track) as number) : 0
    return keys && path === 'camera.zoom' ? Math.log(v) : v
  })
}

function curve(points: number[]): string {
  const [low, high] = [Math.min(...points), Math.max(...points)]
  const size = high - low
  const y = (v: number) => (size < 1e-4 ? LANE / 2 : PAD + (1 - (v - low) / size) * (LANE - 2 * PAD))
  return points.map((v, i) => `${i ? 'L' : 'M'}${((i / (points.length - 1)) * 1000).toFixed(1)} ${y(v).toFixed(1)}`).join('')
}

const percent = (t: number, duration: number) => `${((t / duration) * 100).toFixed(3)}%`

/** Markup of the plot, without its playhead. */
export function plot({ shot, stops }: Plan): string {
  const { duration } = shot
  const rests = stops
    .map(({ from, to }, i) => {
      const width = percent(to - from, duration)
      return `<li style="left:${percent(from, duration)};width:${width}"><b>${i + 1}</b></li>`
    })
    .join('')
  const lanes = LANES.map(({ path, name }) => {
    const line = `<svg viewBox="0 0 1000 ${LANE}" preserveAspectRatio="none" aria-hidden="true"><path d="${curve(values(shot, path))}"/></svg>`
    return `<div class="move-lane"><span>${name}</span>${line}</div>`
  }).join('')
  return `<ol class="move-rests">${rests}</ol>${lanes}`
}
