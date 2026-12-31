import { growsByRatio, sampleKeys } from './anim'
import { type MotionStop, isMotionPath } from './motion'
import type { FocusArea, Keyframe, Tracks } from './schema'
import { lerp } from './vec'

/**
 * What somebody corrected by hand in a planned camera move, carried over to the
 * next plan. A correction belongs to its area: it is as far from the new plan
 * as it was from the one it was made in, at the moment the camera arrives there
 * or leaves.
 */

/** A camera move the way it was planned, before anybody touched it. */
export interface Plan {
  tracks: Tracks
  areas: readonly Pick<FocusArea, 'id'>[]
  stops: readonly Pick<MotionStop, 'from' | 'to'>[]
  duration: number
}

const SAME_TIME = 1e-3
const at = (keys: readonly Keyframe[], t: number, path: string) => sampleKeys(keys, t, path) as number
const keyAt = (keys: readonly Keyframe[], t: number) => keys.find((k) => Math.abs(k.t - t) < SAME_TIME)

/** How far one value is from another, and the same distance from a third. By ratio where the field grows that way. */
const apart = (path: string, v: number, from: number) => (growsByRatio(path, v, from) ? Math.log(v / from) : v - from)
const beside = (path: string, v: number, by: number) => (growsByRatio(path, v, 1) ? v * Math.exp(by) : v + by)

const same = (a: readonly Keyframe[], b: readonly Keyframe[]) =>
  a.length === b.length &&
  a.every((k, i) => {
    const o = b[i]
    return Math.abs(k.t - o.t) < SAME_TIME && Math.abs((k.v as number) - (o.v as number)) < 1e-4 && String(k.ease) === String(o.ease)
  })

/** Fields of a move that are not the way they were planned. */
export const changedByHand = (tracks: Tracks, plan: Plan): string[] =>
  [...new Set([...Object.keys(plan.tracks), ...Object.keys(tracks).filter(isMotionPath)])].filter(
    (path) => !tracks[path] || !plan.tracks[path] || !same(tracks[path], plan.tracks[path]),
  )

/** The new plan with the corrections of the old one. `tracks` is the old move as it stands now. */
export function withHandwork(next: Plan, tracks: Tracks, was: Plan): Tracks {
  const out = { ...next.tracks }
  const moved = clock(was, next)
  for (const path of changedByHand(tracks, was)) {
    const [now, old, fresh] = [tracks[path], was.tracks[path], next.tracks[path]]
    // Somebody took the animation away from this field, or gave it one the plan has nothing to say about.
    if (!now) delete out[path]
    else if (!old || !fresh) out[path] ??= now.map((k) => ({ ...k, t: moved(k.t) }))
    else {
      const kept = old.length === fresh.length ? keyByKey(path, now, old, fresh) : byArea(path, now, was, next)
      out[path] = [...kept, ...added(path, now, old, kept, moved)].sort((a, b) => a.t - b.t)
    }
  }
  return out
}

/** Keys the plan never had, as far from the new move as they were from the old one. */
const added = (path: string, now: readonly Keyframe[], old: readonly Keyframe[], kept: readonly Keyframe[], moved: (t: number) => number) =>
  now
    .filter((k) => !keyAt(old, k.t))
    .map((k) => {
      const without = now.filter((o) => keyAt(old, o.t))
      const by = without.length ? apart(path, k.v as number, at(without, k.t, path)) : 0
      return { ...k, t: moved(k.t), v: beside(path, at(kept, moved(k.t), path), by) }
    })
    .filter((k) => !keyAt(kept, k.t))

/** Moments of one plan in another. What happens at an area goes along with it. */
function clock(was: Plan, next: Plan): (t: number) => number {
  const pairs: [number, number][] = [[0, 0]]
  for (const [i, { from, to }] of was.stops.entries()) {
    const there = next.stops[next.areas.findIndex((a) => a.id === was.areas[i].id)]
    if (there && there.from > pairs.at(-1)![1]) pairs.push([from, there.from], [to, there.to])
  }
  pairs.push([was.duration, next.duration])
  return (t) => {
    const after = pairs.findIndex(([at]) => at >= t)
    const i = after < 0 ? pairs.length - 1 : Math.max(1, after)
    const [[a, c], [b, d]] = [pairs[i - 1], pairs[i]]
    return b > a ? lerp(c, d, (t - a) / (b - a)) : d
  }
}

/** Both plans do the same things at other times or places, so every key has its counterpart. */
function keyByKey(path: string, now: readonly Keyframe[], old: readonly Keyframe[], fresh: readonly Keyframe[]): Keyframe[] {
  return old.flatMap((o, i) => {
    const mine = keyAt(now, o.t)
    if (!mine) return []
    // The first key is the opening the plan started from, so what was changed there is in it already.
    const by = i ? apart(path, mine.v as number, o.v as number) : 0
    const ease = String(mine.ease) === String(o.ease) ? fresh[i].ease : mine.ease
    return [{ t: fresh[i].t, v: beside(path, fresh[i].v as number, by), ease }]
  })
}

/**
 * The plans have different keys, so there is no counterpart to each. The
 * corrections stay with the areas that are in both, and fade out on the way to
 * the opening, to new areas, and to the end.
 */
function byArea(path: string, now: readonly Keyframe[], was: Plan, next: Plan): Keyframe[] {
  const [old, fresh] = [was.tracks[path], next.tracks[path]]
  const by = (t: number) => apart(path, at(now, t, path), at(old, t, path))
  const anchors: [t: number, by: number][] = [[fresh[0].t, 0]]
  for (const [i, area] of next.areas.entries()) {
    const { from, to } = next.stops[i]
    const before = was.stops[was.areas.findIndex((a) => a.id === area.id)]
    if (!before) {
      anchors.push([from, 0], [to, 0])
      continue
    }
    // Some fields arrive a little later than others and leave earlier. What counts is where their keys are.
    const times = old.map((k) => k.t).filter((t) => t >= before.from - SAME_TIME && t <= before.to + SAME_TIME)
    const [first, last] = [times[0] ?? before.from, times.at(-1) ?? before.to]
    anchors.push([from, by(first)], [to, by(last)])
  }
  const end = fresh[fresh.length - 1].t
  if (end > anchors.at(-1)![0]) anchors.push([end, by(old[old.length - 1].t)])
  return fresh.map((k) => {
    const i = anchors.findIndex(([t]) => t >= k.t)
    if (i < 1) return { ...k, v: beside(path, k.v as number, i ? anchors.at(-1)![1] : 0) }
    const [[t0, a], [t1, b]] = [anchors[i - 1], anchors[i]]
    return { ...k, v: beside(path, k.v as number, lerp(a, b, (k.t - t0) / Math.max(1e-6, t1 - t0))) }
  })
}
