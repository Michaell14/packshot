import { curveFrom, sampleKeys, strokesAfter } from './anim'
import { playedTime, screenTiming, startAt } from './clip'
import { retimed } from './formats'
import { createId } from './ids'
import { bringsBack } from './layer-times'
import { SHORTEST_MOVE, isMotionPath, isPlanned } from './motion'
import { isCounted, nameAfter, renumbered } from './names'
import { type Keyframe, LONGEST, type Project, type ScreenSettings, type Shot, type Tracks, type Transition } from './schema'
import { overlap } from './timeline'
import { clamp } from './vec'

/** Timeline edits on whole shots. Pure, and careful never to lose animation. */

const mapTracks = (tracks: Tracks, fn: (keys: Keyframe[], path: string) => Keyframe[]): Tracks =>
  Object.fromEntries(Object.entries(tracks).map(([path, keys]) => [path, fn(keys, path)]))

/** A copy with fresh ids throughout, so two shots never share a video playhead or a track. */
export function cloneShot(shot: Shot): Shot {
  const ids = new Map<string, string>([
    ...shot.devices.map((d) => [d.id, createId('dev')] as const),
    ...shot.layers.map((l) => [l.id, createId('layer')] as const),
  ])
  const renamed = (id: string) => ids.get(id) ?? id
  const renamedKeys = <T>(record: Record<string, T>) =>
    Object.fromEntries(Object.entries(record).map(([path, v]) => [path.split('.').map(renamed).join('.'), v]))
  return {
    ...shot,
    id: createId('shot'),
    devices: shot.devices.map((d) => ({ ...d, id: renamed(d.id) })),
    layers: shot.layers.map((l) => ({ ...l, id: renamed(l.id) })),
    focus: { ...shot.focus, deviceId: shot.focus.deviceId && renamed(shot.focus.deviceId) },
    motion: {
      ...shot.motion,
      areas: shot.motion.areas.map((a) => ({ ...a, id: createId('area'), deviceId: renamed(a.deviceId) })),
    },
    tracks: renamedKeys(shot.tracks),
    compositions: shot.compositions.map((c) => ({
      ...c,
      layers: renamedKeys(c.layers),
      fits: c.fits && renamedKeys(c.fits),
      tracks: renamedKeys(c.tracks),
    })),
  }
}

/** Keys of the field `path` from `at` onwards, starting mid-curve where the cut falls. */
function cutKeys(keys: Keyframe[], at: number, path: string): Keyframe[] {
  const next = keys.findIndex((k) => k.t > at + 1e-6)
  if (next === 0) return keys.map((k) => ({ ...k, t: k.t - at }))
  const a = keys[(next < 0 ? keys.length : next) - 1]
  if (next < 0) return [{ ...a, t: 0 }]
  const b = keys[next]
  // A key a rounding error after the cut counts as reached.
  const x = Math.max(0, (at - a.t) / (b.t - a.t))
  const curve = curveFrom(keys, next - 1, path)
  const strokes = x < 1e-6 ? [{ from: x, ease: curve }] : strokesAfter(curve, x)
  const cut = strokes.map(({ from, ease }): Keyframe => {
    const t = a.t + (b.t - a.t) * from
    return { t: from > x ? t - at : 0, v: sampleKeys(keys, t, path) ?? a.v, ease }
  })
  // On its way back from beyond the next key a move has another direction than all of it, and what flows on would follow.
  const isBack = Number(b.v) > Number(a.v) !== Number(b.v) > Number(cut.at(-1)!.v)
  const after = keys.slice(next).map((key, i) => ({
    ...key,
    t: key.t - at,
    ...(isBack && !i && { ease: curveFrom(keys, next, path) }),
  }))
  return [...cut, ...after]
}

/** The areas of a shot that begins `cut` seconds later. One that the camera rests on by then keeps what is left of that. */
function cutAreas({ motion }: Shot, cut: number): Shot['motion'] {
  const areas = motion.areas.flatMap((a) => {
    if (a.at === null) return a
    const { at, hold } = a
    if (at >= cut) return { ...a, at: at - cut }
    // It leaves sooner than it was asked to where the next one comes too soon.
    const leaves = motion.areas.flatMap((b) => (b.at !== null && b.at > at ? b.at - SHORTEST_MOVE : []))
    const left = Math.min(at + hold, ...leaves) - cut
    return left > 1e-3 ? { ...a, at: 0, hold: left } : []
  })
  return { ...motion, areas }
}

/**
 * Moves the start of a shot by `by` seconds while the rest stays put. Positive
 * cuts into it, negative adds time in front. Screen recordings keep their sync
 * and moving backdrops their phase.
 */
export function trimStart(shot: Shot, by: number): Shot {
  const cut = clamp(by, shot.duration - LONGEST, shot.duration - 0.1)
  /** Seconds of each recording that have played by then, under the path of its start. */
  const played = new Map<string, number>()
  const wound = (screen: ScreenSettings, path: string): ScreenSettings => {
    if (!screen.assetId) return screen
    const { videoStart, videoSpeed, videoLoopStart } = screen
    const gone = playedTime(shot.tracks[`${path}.videoSpeed`], videoSpeed, cut)
    played.set(`${path}.videoStart`, gone)
    return {
      ...screen,
      videoStart: videoStart + gone,
      videoLoopStart: videoLoopStart ?? Math.max(0, startAt(shot, path, screen, cut)),
    }
  }
  const devices = shot.devices.map((d) => ({
    ...d,
    screen: wound(d.screen, `devices.${d.id}.screen`),
    ...(d.screen2 && { screen2: wound(d.screen2, `devices.${d.id}.screen2`) }),
  }))
  const shifted = (keys: Keyframe[], path: string) => {
    const next = cut > 0 ? cutKeys(keys, cut, path) : keys.map((k) => ({ ...k, t: k.t - cut }))
    const gone = played.get(path)
    return gone ? next.map((k) => ({ ...k, v: (k.v as number) + gone })) : next
  }
  return {
    ...shot,
    duration: clamp(shot.duration - cut, 0.1, LONGEST),
    elapsed: Math.max(0, shot.elapsed + cut),
    ...retimed(shot, (tracks) => mapTracks(tracks, shifted)),
    motion: cutAreas(shot, cut),
    devices,
  }
}

/** Cuts a shot in two. Played back to back they look exactly like the original. */
export function splitShot(shot: Shot, at: number): [Shot, Shot] {
  const areas = shot.motion.areas.flatMap((a) => {
    if (a.at === null) return a
    return a.at < at ? { ...a, hold: Math.min(a.hold, at - a.at) } : []
  })
  const first = { ...shot, duration: at, motion: { ...shot.motion, areas }, transition: { ...shot.transition, type: 'cut' as const } }
  return [first, cloneShot(trimStart(shot, at))]
}

/** Shortest shot to work with, in seconds. */
export const SHORTEST = 0.2

/** The shots with one of them cut in two. */
export function splitIn(shots: Shot[], shot: Shot, at: number): Shot[] {
  const [first, second] = splitShot(shot, at)
  const name = isCounted(shot.name) ? shot.name : nameAfter(shot.name, shots)
  return renumbered(shots.toSpliced(shots.indexOf(shot), 1, first, { ...second, name }))
}

/** Changes the length and slows or speeds up the animation to match. */
export function stretchShot(shot: Shot, duration: number): Shot {
  const k = duration / shot.duration
  const stretched = (keys: Keyframe[]) => keys.map((key) => ({ ...key, t: key.t * k }))
  const areas = shot.motion.areas.map((a) => (a.at === null ? a : { ...a, at: a.at * k }))
  return { ...shot, duration, motion: { ...shot.motion, areas }, ...retimed(shot, (tracks) => mapTracks(tracks, stretched)) }
}

/** Keys this close to the end of a shot, in seconds, are at its end. */
const AT_END = 0.03

/** Whether keys follow each other in a rhythm, like a sway. Anything else was timed by hand. */
function isEven(keys: readonly Keyframe[]): boolean {
  const gaps = keys.slice(1).map((k, i) => k.t - keys[i].t)
  return keys[0].t < AT_END && Math.max(...gaps) <= Math.min(...gaps) * 2.1
}

/** Least time between a key that stays and one that is pulled in after it. */
const CLOSEST = 0.1

/** Whether the last two keys of a layer take it away again. They belong to the end, wherever that is. */
function isExit(keys: readonly Keyframe[], path: string): boolean {
  const [before, from, to] = [keys.at(-3), keys.at(-2), keys.at(-1)]
  return path.startsWith('layers.') && !!from && to!.v !== from.v && (before ? before.v === from.v : from.t > AT_END)
}

/**
 * Gives a shot another end. What moved until the old one moves until the new
 * one: later, or the camera would stop dead before the cut, and earlier, or it
 * would be cut off halfway. A rhythm and a move that fills the shot change
 * their pace as a whole. Between keys timed by hand only the last moves, and
 * where there is no room for that they stay as they are.
 */
export function setLength(shot: Shot, duration: number): Shot {
  const next = { ...shot, duration }
  if (duration === shot.duration) return next
  const longer = duration > shot.duration
  const planned = isPlanned(shot)
  const ended = (keys: Keyframe[], path: string) => {
    const last = keys.at(-1)
    // What lies further out was cut off before, and is all there again once the shot is as long as it was.
    const ends = !!last && last.t >= shot.duration - AT_END && (longer ? last.t < duration : last.t <= shot.duration + AT_END)
    // Planned moves rest at their end, and the speed of a recording has nothing to do with the length.
    if (!ends || keys.length < 2 || (planned && isMotionPath(path)) || path.endsWith('.videoSpeed')) return keys
    // A layer is back when there is room for it, wherever the end is.
    if (bringsBack(shot, path, keys)) return keys
    if (isExit(keys, path)) {
      const by = duration - last.t
      const [before, from] = [keys.at(-3)?.t ?? 0, keys.at(-2)!.t]
      return from + by < before ? keys : [...keys.slice(0, -2), ...keys.slice(-2).map((k) => ({ ...k, t: k.t + by }))]
    }
    const k = duration / last.t
    if (isEven(keys)) return keys.map((key) => ({ ...key, t: key.t * k }))
    return keys.at(-2)!.t > duration - CLOSEST ? keys : [...keys.slice(0, -1), { ...last, t: duration }]
  }
  return { ...next, ...retimed(shot, (tracks) => mapTracks(tracks, ended)) }
}

/** The fields that are still on their way when a shot ends, with the value they get to. */
export function cutMoves(shot: Shot): { path: string; at: Keyframe['v'] }[] {
  return Object.entries(shot.tracks).flatMap(([path, keys]) => {
    const last = keys.at(-1)
    if (!last || last.t <= shot.duration + AT_END) return []
    const at = sampleKeys(keys, shot.duration, path)!
    if (typeof at === 'string' || typeof last.v === 'string') return at === last.v ? [] : [{ path, at }]
    const values = keys.map((k) => k.v as number)
    const range = Math.max(...values) - Math.min(...values)
    return Math.abs(last.v - at) > range * 0.02 ? [{ path, at }] : []
  })
}

/**
 * The shot with everything that is cut off sped up until it fits, or only what comes after `from`. The fields of a
 * planned move stay in step with each other.
 */
export function fitMoves(shot: Shot, from = 0): Shot {
  const { duration } = shot
  const cut = new Set(cutMoves(shot).map((c) => c.path))
  const inMove = (path: string) => isPlanned(shot) && isMotionPath(path)
  const ends = Object.entries(shot.tracks).flatMap(([path, keys]) => (inMove(path) ? [keys[keys.length - 1].t] : []))
  const move = [...cut].some(inMove) ? Math.max(...ends) : 0
  const sped = (keys: Keyframe[], path: string) => {
    const end = inMove(path) ? move : cut.has(path) ? keys[keys.length - 1].t : 0
    if (end <= duration) return keys
    return keys.map((key) => (key.t > from ? { ...key, t: from + ((key.t - from) * (duration - from)) / (end - from) } : key))
  }
  return { ...shot, ...retimed(shot, (tracks) => mapTracks(tracks, sped)) }
}

/** Whether a looping recording starts over between two moments of a shot, a hair before the first one included. */
export function startsOver({ assets }: Pick<Project, 'assets'>, shot: Shot, from: number, to: number): boolean {
  return shot.devices.some((d) =>
    (['screen', 'screen2'] as const).some((slot) => {
      const screen = d[slot]
      const asset = assets.find((a) => a.id === screen?.assetId)
      if (!screen?.videoLoop || asset?.kind !== 'video') return false
      const round = (t: number) => {
        const { start, played } = screenTiming(shot, `devices.${d.id}.${slot}`, screen, t)
        return Math.floor(played / Math.max(1e-3, asset.duration - start))
      }
      return round(to) > round(from - 0.01)
    }),
  )
}

/** The shot with a transition, longer by what it shares with the one that follows. `alone` is what it had to itself. */
function handedOver(project: Project, shot: Shot, transition: Transition, alone: number, following: Shot | undefined): Shot {
  // Half of a shot is the most a transition takes, and that half is counted once it has grown.
  const shared = !following || transition.type === 'cut' ? 0 : Math.min(transition.duration, alone, following.duration / 2)
  // A shot that ends with its recording has never grown, so there is nothing to take back from it either.
  const whole = startsOver(project, shot, shot.duration, shot.duration + 0.02)
  const fixed = whole || (shared > 0 && startsOver(project, shot, alone, alone + shared))
  return { ...setLength(shot, fixed ? shot.duration : clamp(Number((alone + shared).toFixed(6)), 0.1, LONGEST)), transition }
}

/**
 * Changes how a shot hands over to the next one. While it does, both are on
 * screen, so the first one lasts that much longer: the film keeps its length,
 * the music stays on its cuts, and a recording that runs on through a cut runs
 * on through a crossfade. Only where a recording would start over instead the
 * shot stays as it is, and the film gets shorter.
 */
export function changeTransition(project: Project, shotId: string, patch: Partial<Transition>): Project {
  const { shots } = project
  const i = shots.findIndex((s) => s.id === shotId)
  if (i < 0) return project
  const [shot, following] = [shots[i], shots[i + 1]]
  const alone = shot.duration - overlap(shot, following)
  return { ...project, shots: shots.with(i, handedOver(project, shot, { ...shot.transition, ...patch }, alone, following)) }
}

/** Gives every cut of the film the transition of one shot. */
export function shareTransition(project: Project, shotId: string): Project {
  const { shots } = project
  const from = shots.find((s) => s.id === shotId)
  if (!from) return project
  const alone = shots.map((s, i) => s.duration - overlap(s, shots[i + 1]))
  // From the end, because a transition can only be half as long as the shot after it.
  const next = [...shots]
  for (let i = shots.length - 2; i >= 0; i--) next[i] = handedOver(project, shots[i], from.transition, alone[i], next[i + 1])
  return { ...project, shots: next }
}
