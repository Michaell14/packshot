import { sampleKeys } from './anim'
import type { Keyframe, ScreenSettings, Shot } from './schema'
import { clamp } from './vec'

/** Which moment of a recording a screen shows. */

export interface ClipTiming {
  /** Source time a loop starts over from. */
  start: number
  loop: boolean
  /** Seconds of source that have gone by since `start`. Negative while the shot waits for the recording. */
  played: number
  /** Current speed, for playback in the editor. */
  speed: number
}

/** Steps per second when integrating an animated speed. */
const GRID = 120
const integrals = new WeakMap<readonly Keyframe[], number[]>()

/**
 * Source seconds played after `t` seconds of a shot, negative before its
 * start. An animated speed is integrated on a fixed grid, so ramps are
 * continuous and cuts, the editor and exports agree.
 */
export function playedTime(keys: readonly Keyframe[] | undefined, speed: number, t: number): number {
  if (!keys?.length) return speed * t
  const at = (s: number) => sampleKeys(keys, s) as number
  if (t < 0) return at(0) * t
  let sums = integrals.get(keys)
  if (!sums) integrals.set(keys, (sums = [0]))
  const steps = Math.floor(t * GRID)
  for (let i = sums.length; i <= steps; i++) sums.push(sums[i - 1] + at((i - 0.5) / GRID) / GRID)
  const from = steps / GRID
  return sums[steps] + at((from + t) / 2) * (t - from)
}

/** Where the recording on a screen starts, as it is `t` seconds into a shot. It can have keyframes like any other number. */
export function startAt({ tracks }: Shot, path: string, { videoStart }: ScreenSettings, t: number): number {
  const field = `${path}.videoStart`
  const keys = tracks[field]
  return keys?.length ? (sampleKeys(keys, t, field) as number) : videoStart
}

/** How `screen` plays `t` seconds into a shot. `base` is the shot without animation, `path` where the screen is in it. */
export function screenTiming(base: Shot, path: string, screen: ScreenSettings, t: number): ClipTiming {
  const { videoLoopStart, videoLoop, videoSpeed } = screen
  const videoStart = startAt(base, path, screen, t)
  const start = videoLoopStart ?? Math.max(0, videoStart)
  const played = videoStart - start + playedTime(base.tracks[`${path}.videoSpeed`], videoSpeed, t)
  return { start, loop: videoLoop, played, speed: start + played < 0 ? 0 : videoSpeed }
}

/** Where to read a source that lasts `duration` seconds. */
export function sourceTime({ start, loop, played }: ClipTiming, duration: number): number {
  // The recording may have been swapped for a shorter one.
  const from = start < duration ? start : 0
  // Without the nudge, 2.9999999 of 3 seconds would show the last frame instead of the first.
  const at = from + played + 1e-6
  if (!loop || at < duration || !duration) return clamp(from + played, 0, duration)
  return from + ((at - from) % (duration - from))
}
