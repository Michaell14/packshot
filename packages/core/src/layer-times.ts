import { type LayerWay, MOVE_ROOM, type MoveTarget, layerKeys, layerMoveApplies } from './moves'
import type { Keyframe, Layer, Shot, Tracks } from './schema'
import { clamp } from './vec'

/**
 * When a layer comes and when it goes. This is nothing of its own in the
 * project: it is read from the keyframes that bring the layer in and take it
 * away, and written as such, so everything else that works with keyframes goes
 * on working with them.
 */

/** `cut` is there from one frame to the next. The others are `LAYER_MOVES`, and their reverse at the end. */
export type Way = 'cut' | LayerWay

export const WAYS: { id: Way; enters: string; leaves: string; only?: Layer['type'] }[] = [
  { id: 'cut', enters: 'Cut', leaves: 'Cut' },
  { id: 'fade', enters: 'Fade in', leaves: 'Fade out' },
  { id: 'fade-rise', enters: 'Fade and rise', leaves: 'Fade and sink' },
  { id: 'words', enters: 'Word by word', leaves: 'Word by word away', only: 'text' },
  { id: 'focus-in', enters: 'From blur', leaves: 'Into blur' },
]

export interface LayerSpan {
  /** Seconds in the shot. */
  from: number
  to: number
  enter: Way
  leave: Way
  /** Seconds the layer takes to come and to go. */
  comes: number
  goes: number
  /** While it is gone in between, from the moment it left to the one it begins to come back. */
  away?: Away
}

export interface Away {
  from: number
  to: number
}

/** Least time a layer is there. */
export const SHORTEST_SPAN = 0.2

const GONE = 0.02
const SAME = 1e-3
const FADES = ['opacity', 'reveal'] as const
/** Fields the ways are made of. Whatever else moves at the same time goes along, and stays when the way is another. */
const OWN = /\.(opacity|reveal|y|blur)$/
/** Those that are at nothing while a layer is gone. */
const SHOWS = /\.(opacity|reveal)$/
/** What takes longer than this many times the fade is a movement of its own. */
const ALONG = 3

const num = (k: Keyframe) => k.v as number
const prefix = (id: string) => `layers.${id}.`

/** The keys at one end of a layer: two of each field that changes on its way in or out. */
interface End {
  way: Way
  /** Where the layer begins to be there, or is gone. */
  at: number
  length: number
  /** Paths whose first or last two keys belong to it. */
  paths: string[]
}

/** The first two keys of a track, in time, or the last two with the one that is further out in front. */
const pairOf = (keys: readonly Keyframe[] | undefined, out: boolean) => {
  if (!keys || keys.length < 2) return null
  return out ? [keys[keys.length - 1], keys[keys.length - 2]] : [keys[0], keys[1]]
}

function endOf(tracks: Tracks, id: string, out: boolean): End | null {
  const at = prefix(id)
  const fadeOf = (out: boolean) => {
    const hidden = FADES.flatMap((field) => {
      const pair = pairOf(tracks[at + field], out)
      return pair && num(pair[0]) < GONE && num(pair[1]) >= GONE ? [pair] : []
    })
    // Where a field of both kinds is hidden, the layer is only there once the later one shows it.
    return hidden.length ? hidden.reduce((a, b) => ((out ? b[0].t < a[0].t : b[0].t > a[0].t) ? b : a)) : null
  }
  const fade = fadeOf(out)
  if (!fade) return null
  const [far, near] = fade
  const opposite = fadeOf(!out)?.[0].t ?? Number.NaN
  const paths = Object.keys(tracks).filter((path) => {
    const other = path.startsWith(at) && pairOf(tracks[path], out)
    if (!other || other[0].v === other[1].v || Math.abs(other[0].t - far.t) > SAME) return false
    // Two keys from one end of a brief layer to the other belong to one of them. It comes from below and out of a blur.
    const grows = num(other[0]) < num(other[1])
    if (Math.abs(other[1].t - opposite) < SAME && OWN.test(path) && grows !== SHOWS.test(path)) return false
    return Math.abs(other[1].t - far.t) <= Math.abs(near.t - far.t) * ALONG + SAME
  })
  const has = (field: string) => paths.includes(at + field)
  const first = out ? near : far
  if (first.ease === 'hold') return { way: 'cut', at: out ? far.t : near.t, length: 0, paths }
  const way = has('reveal') ? 'words' : has('blur') ? 'focus-in' : has('y') ? 'fade-rise' : 'fade'
  const length = Math.max(...paths.map((path) => Math.abs(pairOf(tracks[path], out)![1].t - far.t)))
  return { way, at: far.t, length, paths }
}

/** The four keys of each field that take a layer away and bring it back. */
interface Gap extends Away {
  /** Where each path has the first of them. */
  paths: Record<string, number>
}

function gapOf(tracks: Tracks, id: string): Gap | null {
  const hidden = (k: Keyframe | undefined) => !!k && num(k) < GONE
  for (const field of FADES) {
    const keys = tracks[prefix(id) + field] ?? []
    const at = keys.findIndex((k, i) => i > 1 && hidden(keys[i - 1]) && hidden(k) && !hidden(keys[i - 2]) && !!keys[i + 1] && !hidden(keys[i + 1])) - 2
    if (at < 0) continue
    const [from, to] = [keys[at + 1].t, keys[at + 2].t]
    const paths = Object.entries(tracks).flatMap(([path, own]): [string, number][] => {
      const first = own.findIndex((k, i) => Math.abs(k.t - from) <= SAME && !!own[i + 1] && Math.abs(own[i + 1].t - to) <= SAME) - 1
      return path.startsWith(prefix(id)) && OWN.test(path) && first >= 0 && own[first + 3] ? [[path, first]] : []
    })
    return { from, to, paths: Object.fromEntries(paths) }
  }
  return null
}

/** Whether the last two of the keys of a field bring a layer back that was gone for a while. */
export function bringsBack({ tracks }: Shot, path: string, keys: readonly Keyframe[]): boolean {
  const [group, id] = path.split('.')
  const gap = group === 'layers' && OWN.test(path) ? gapOf(tracks, id) : null
  return !!gap && Math.abs((keys.at(-2)?.t ?? 0) - gap.to) <= SAME
}

/** Tracks of a layer that is not gone in between any more: there all the time, or only before or after. */
function withoutGap(tracks: Tracks, gap: Gap | null, keep: 'all' | 'before' | 'after'): Tracks {
  if (!gap) return tracks
  const next = { ...tracks }
  for (const [path, first] of Object.entries(gap.paths)) {
    const keys = tracks[path]
    const [before, after] = [keys.slice(0, first), keys.slice(first + 4)]
    const kept = {
      all: [...before, ...after],
      before: keys.slice(0, first + 2),
      after: keys.slice(first + 2),
    }[keep]
    if (kept.length > 1) next[path] = kept
    else delete next[path]
  }
  return next
}

/** The shot with a layer that is only there until it goes for the first time, or from when it is back. */
const ended = (shot: Shot, id: string, keep: 'before' | 'after' = 'before') =>
  mapped(shot, id, (tracks) => withoutGap(tracks, gapOf(tracks, id), keep))

/** When a layer is there, and how it comes and goes. One without keyframes for that is there all the time. */
export function layerSpan(shot: Shot, id: string): LayerSpan {
  const [enter, leave] = [endOf(shot.tracks, id, false), endOf(shot.tracks, id, true)]
  const from = Math.min(shot.duration, enter?.at ?? 0)
  const gap = gapOf(shot.tracks, id)
  // A shot that got shorter can end before the layer is back.
  if (gap && gap.to >= shot.duration) return layerSpan(ended(shot, id), id)
  return {
    from,
    to: Math.max(from, Math.min(shot.duration, leave?.at ?? shot.duration)),
    enter: enter?.way ?? 'cut',
    leave: leave?.way ?? 'cut',
    comes: enter?.length ?? 0,
    goes: leave?.length ?? 0,
    ...(gap && { away: { from: gap.from, to: gap.to } }),
  }
}

/**
 * Tracks without one end of a layer. What a field rests at stays as its first or last key while there are others. The
 * other end may have been written by now, so what goes is told by the tracks from before.
 */
function without(tracks: Tracks, was: Tracks, end: End | null, out: boolean): Tracks {
  if (!end) return tracks
  const next = { ...tracks }
  for (const path of end.paths) {
    if (!OWN.test(path) || !next[path]) continue
    const kept = next[path].filter((k) => k !== was[path].at(out ? -1 : 0))
    if (kept.length > 1) next[path] = kept
    else delete next[path]
  }
  return next
}

const between = (keys: readonly Keyframe[], add: Keyframe[]): Keyframe[] => {
  const [from, to] = [add[0].t, add[add.length - 1].t]
  return [...keys.filter((k) => k.t < from - SAME || k.t > to + SAME), ...add].sort((a, b) => a.t - b.t)
}

/** Keys with those of an end. Nothing happens beyond it, where the layer is gone. */
const ending = (keys: readonly Keyframe[], add: Keyframe[], out: boolean): Keyframe[] =>
  out ? [...keys.filter((k) => k.t < add[0].t - SAME), ...add] : [...add, ...keys.filter((k) => k.t > add[add.length - 1].t + SAME)]

interface Rest {
  layer: Layer
  /** Differs from format to format. */
  y: number
  fps: number
}

/** The two keys of an end a frame apart at least, and `most` seconds at most. The one where the layer is gone stays. */
function spaced([first, last]: Keyframe[], out: boolean, most: number, fps: number): Keyframe[] {
  const length = last.t - first.t
  const fair = clamp(length, 1 / fps, Math.max(1 / fps, most))
  if (Math.abs(fair - length) < SAME) return [first, last]
  return out ? [{ ...first, t: last.t - fair }, last] : [first, { ...last, t: first.t + fair }]
}

/** The keys of one end, written anew. `room` is the time they should take at most, and `most` what there is of it. */
function ends(way: Way, at: number, [room, most]: [number, number], out: boolean, { layer, y, fps }: Rest): Tracks {
  if (way === 'cut') {
    const frame = 1 / fps
    const shown: Keyframe = { t: out ? at - frame : at, v: layer.opacity || 1, ease: 'hold' }
    const gone: Keyframe = { t: out ? at : at - frame, v: 0, ease: 'hold' }
    return { [`${prefix(layer.id)}opacity`]: out ? [shown, gone] : [gone, { ...shown, ease: 'smooth' }] }
  }
  const keys = Object.entries(layerKeys(way, layer, { y, at, room, out, fps }))
  return Object.fromEntries(keys.map(([path, pair]) => [path, spaced(pair, out, most, fps)]))
}

/**
 * The two keys of a cut at another moment, a frame apart. What was there from long before it goes keeps the key from
 * which on it was.
 */
function cutAt([first, last]: Keyframe[], out: boolean, at: number, fps: number): Keyframe[] {
  const [before, t] = [Math.max(0, Math.round(at * fps) - 1) / fps, Math.round(at * fps) / fps]
  const isLong = last.t - first.t > 1.5 / fps
  return [{ ...first, t: out && isLong ? Math.min(first.t, before) : before }, { ...last, t }]
}

/** Moves the keys of one end, and brings them closer together where there is less time. `was` are the tracks it is an end of. */
function shifted(tracks: Tracks, was: Tracks, end: End, out: boolean, to: number, [room, most]: [number, number], fps: number): Tracks {
  const next = { ...tracks }
  const k = end.length > room ? room / end.length : 1
  for (const path of end.paths) {
    const pair = out ? was[path].slice(-2) : was[path].slice(0, 2)
    // The key between two ends that follow each other at once belongs to both, so the other one keeps it.
    const isShared = was[path].length === 3 && was[path][0].v === was[path][2].v
    const own = isShared ? [pair[out ? 1 : 0]] : pair
    const others = (tracks[path] ?? []).filter((key) => !own.includes(key))
    const there = pair.map((key) => ({ ...key, t: Math.round((to + (key.t - end.at) * k) * fps) / fps }))
    const moved = end.way === 'cut' ? cutAt(pair, out, to, fps) : spaced(there, out, most, fps)
    next[path] = ending(others, moved, out)
  }
  return next
}

export type SpanChange = Partial<Pick<LayerSpan, 'from' | 'to' | 'enter' | 'leave'>> & {
  /** Null for a layer that stays in between. */
  away?: Away | null
}

/**
 * The shot with a layer that comes and goes at other times, or in another way,
 * in every format it has been composed for. Where it is gone in between, an end
 * that is moved up to there or across takes what lies beyond with it.
 */
export function setLayerSpan(shot: Shot, id: string, change: SpanChange, fps = 60): Shot {
  const layer = shot.layers.find((l) => l.id === id)
  if (!layer) return shot
  const gap = gapOf(shot.tracks, id)
  if (gap && gap.to >= shot.duration) return setLayerSpan(ended(shot, id), id, change, fps)
  if (gap && change.away === undefined) {
    const { from = Number.NEGATIVE_INFINITY, to = Number.POSITIVE_INFINITY } = change
    if (to < gap.to + SHORTEST_SPAN) return setLayerSpan(ended(shot, id), id, { ...change, to: Math.min(to, gap.from) }, fps)
    if (from > gap.from - SHORTEST_SPAN)
      return setLayerSpan(ended(shot, id, 'after'), id, { ...change, from: Math.max(from, gap.to) }, fps)
  }
  const now = layerSpan(shot, id)
  const grid = (t: number) => Math.round(t * fps) / fps
  const least = Math.min(SHORTEST_SPAN, shot.duration)
  const from = grid(Math.min(shot.duration - least, Math.max(0, change.from ?? now.from)))
  const last = Math.max(from + least, Math.min(shot.duration, change.to ?? now.to))
  // A shot whose cut is on a beat ends between two frames. What is there until then is not gone in its last one.
  const to = shot.duration - last < 0.5 / fps ? shot.duration : grid(last)
  // Each gets its share of a bar that has become too short for both.
  const [comes, goes] = [now.comes, now.goes]
  const share = comes + goes > to - from ? (to - from) / (comes + goes) : 1

  const rewrite = (before: Tracks, y: number): Tracks => {
    const tracks = change.away === undefined ? before : withoutGap(before, gapOf(before, id), 'all')
    let next = tracks
    const rest = { layer, y, fps }
    const [enter, leave] = [endOf(tracks, id, false), endOf(tracks, id, true)]
    for (const out of [false, true]) {
      const end = out ? leave : enter
      const [at, was] = out ? [to, now.to] : [from, now.from]
      const way = (out ? change.leave : change.enter) ?? end?.way ?? 'cut'
      const facing = (out ? (change.enter ?? enter?.way) : (change.leave ?? leave?.way)) ?? 'cut'
      const most = to - from - (facing === 'cut' ? 0 : 1 / fps)
      const edge = out ? shot.duration : 0
      if (end && end.way === way) {
        if (way === 'cut' && Math.abs(at - edge) < SAME) next = without(next, tracks, end, out)
        else if (at !== was || share < 1) next = shifted(next, tracks, end, out, at, [(out ? goes : comes) * share, most], fps)
        continue
      }
      next = without(next, tracks, end, out)
      if (way === 'cut' && Math.abs(at - edge) < SAME) continue
      const other = out ? comes : goes
      const written = ends(way, at, [Math.max(SHORTEST_SPAN / 2, to - from - other * share), most], out, rest)
      for (const path in written) next = { ...next, [path]: ending(next[path] ?? [], written[path], out) }
    }
    const { away } = change
    // It has to be there for a while before and after, and gone in between.
    if (!away) return next
    const [first, second] = [away.from - from, to - away.to]
    if (Math.min(first, away.to - away.from, second) < SHORTEST_SPAN / 2) return next
    const left = ends('fade-rise', away.from, [first, first], true, rest)
    const back = ends('fade-rise', away.to, [second, second], false, rest)
    for (const path in left) next = { ...next, [path]: between(next[path] ?? [], [...left[path], ...back[path]]) }
    return next
  }
  return mapped(shot, id, rewrite)
}

/** The shot with a layer that is there as long, but `by` seconds later or earlier, as far as the shot has room for it. */
export function moveLayerSpan(shot: Shot, id: string, by: number, fps = 60): Shot {
  const { from, to, away } = layerSpan(shot, id)
  const start = Math.round((from + clamp(by, -from, shot.duration - to)) * fps) / fps
  const shift = start - from
  const moved = (tracks: Tracks): Tracks => {
    const ends = [endOf(tracks, id, false), endOf(tracks, id, true)].flatMap((end) => end?.paths ?? [])
    const paths = new Set([...ends, ...Object.keys(gapOf(tracks, id)?.paths ?? {})])
    const later = (k: Keyframe) => ({ ...k, t: Math.max(0, k.t + shift) })
    return Object.fromEntries(Object.entries(tracks).map(([path, keys]) => [path, paths.has(path) ? keys.map(later) : keys]))
  }
  // The two ends alone cannot tell where a layer is gone in between, so that goes ahead with all of its keys.
  return setLayerSpan(away ? mapped(shot, id, moved) : shot, id, { from: start, to: to + shift }, fps)
}

/** The shot with other tracks for one of its layers, in every format. */
function mapped(shot: Shot, id: string, change: (tracks: Tracks, y: number) => Tracks): Shot {
  const { y: home } = shot.layers.find((l) => l.id === id)!
  return {
    ...shot,
    tracks: change(shot.tracks, home),
    compositions: shot.compositions.map((c) => {
      const y = c.layers[id]?.y
      const path = `${prefix(id)}y`
      if (y === undefined && !c.tracks[path]) return c
      // A format has keys of its own for the place alone. The rest it shares with the others.
      const keys = change({ ...shot.tracks, ...c.tracks }, y ?? home)[path]
      const { [path]: _, ...others } = c.tracks
      return { ...c, tracks: keys ? { ...others, [path]: keys } : others }
    }),
  }
}

/** The ends of a layer that nobody chose: they were written because of what the camera does. */
export interface GivenEnds {
  from: boolean
  to: boolean
  /** They leave at `to` and come back later. */
  back?: boolean
}

/** Those ends by the keys they were written with. Whoever changes a key makes another list, and from then on it is theirs. */
const given = new WeakMap<readonly Keyframe[], GivenEnds>()

const ownKeys = ({ tracks }: Shot, id: string) =>
  Object.entries(tracks).flatMap(([path, keys]) => (path.startsWith(prefix(id)) && OWN.test(path) ? [keys] : []))

/** Which ends of a layer `whileRoom` wrote, for as long as nobody has touched them. */
export function givenEnds(shot: Shot, id: string): GivenEnds | null {
  const [ends, ...others] = ownKeys(shot, id).map((keys) => given.get(keys))
  if (!ends || others.some((e) => e !== ends)) return null
  const { enter, leave, away } = layerSpan(shot, id)
  return (!ends.from || enter === 'fade-rise') && (!ends.to || (ends.back ? away : leave === 'fade-rise')) ? ends : null
}

/** Brings words in when there is room for them, takes them away before there is none, and `back` when there is again. */
export function whileRoom(
  shot: Shot,
  id: string,
  { from, to, back }: { from?: number; to?: number; back?: number },
  fps = 60,
): Shot {
  if (from === undefined && to === undefined) return shot
  const leaves: SpanChange =
    to === undefined ? {} : back === undefined ? { to, leave: 'fade-rise' } : { away: { from: to, to: back } }
  const next = setLayerSpan(shot, id, { ...(from !== undefined && { from, enter: 'fade-rise' }), ...leaves }, fps)
  const ends = { from: from !== undefined, to: to !== undefined, ...(back !== undefined && { back: true }) }
  for (const keys of ownKeys(next, id)) given.set(keys, ends)
  return next
}

/** The layer there from the first moment to the last, or only without the ends that are named. */
export function withoutEnds(shot: Shot, id: string, { from, to, back }: GivenEnds = { from: true, to: true }, fps = 60): Shot {
  if (!from && !to) return shot
  const stays: SpanChange = !to ? {} : back ? { away: null } : { to: shot.duration, leave: 'cut' }
  return setLayerSpan(shot, id, { ...(from && { from: 0, enter: 'cut' }), ...stays }, fps)
}

/** What an end is called in a list. */
export const wayName = (way: Way, out: boolean) => WAYS.find((w) => w.id === way)![out ? 'leaves' : 'enters']

/** The shot with an entrance for one of its layers. One it had before makes way. */
export function applyLayerMove(
  shot: Shot,
  id: string,
  layerId: string,
  { at = 0, fps = 60 }: Pick<MoveTarget, 'at' | 'fps'> = {},
): Shot {
  const layer = shot.layers.find((l) => l.id === layerId)
  if (!layer || !layerMoveApplies(layer, id)) return shot
  const from = layerSpan(shot, layerId).to - at > MOVE_ROOM ? at : 0
  return setLayerSpan(shot, layerId, { from, enter: id as Way }, fps)
}
