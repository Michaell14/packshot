import { type Area, SLIGHT, layerArea, outlinesAt } from './coverage'
import { type Point, shareOf } from './hull'
import { type GivenEnds, givenEnds, layerSpan, whileRoom, withoutEnds } from './layer-times'
import { isPlanned } from './motion'
import type { Shot, TextLayer } from './schema'

/** Words that were there first, and a camera that comes too close for them later. */

export interface WordTime {
  id: string
  /** Seconds in the shot between which a device leaves room for the words. */
  from?: number
  to?: number
  /** From when on it does so again until the end. */
  back?: number
}

export interface TimedWords {
  shot: Shot
  /** Words that had no time before and got one, or that got another end. */
  timed: WordTime[]
  /** Words that a device is under all through the shot now, and was not before. */
  covered: string[]
}

/** Moments a moving shot is looked at, and how often the time between two of them is halved. */
const LOOKS = 32
const HALVES = 5
/** Least time words need to be read. */
const READ = 1.2
/** Words that were gone for less than this only seem to blink. */
const APART = 1
/** Words that touch a device in the first or last frame may do so by this much more in between. */
const MORE = 0.04
/** With less than this of the words on a device they can stay, however long the shot goes on. */
const MUCH = 0.25

type Covers = (area: Area, t: number) => number

/** Tells how much of a part of the picture is on a device at a moment. */
function covers(shot: Shot, aspect: number): Covers {
  const known = new Map<number, Point[][]>()
  return (area, t) => {
    if (!known.has(t)) known.set(t, outlinesAt(shot, aspect, t))
    return Math.min(1, known.get(t)!.reduce((sum, points) => sum + shareOf(area, points), 0))
  }
}

/** When some words are clear of the devices. Null when they always are, `'never'` when there is no time to give them. */
function roomIn(share: (t: number) => number, from: number, to: number): Omit<WordTime, 'id'> | 'never' | null {
  const at = (i: number) => from + (i * (to - from)) / LOOKS
  const shares = Array.from({ length: LOOKS + 1 }, (_, i) => share(at(i)))
  if (Math.max(...shares) <= MUCH) return null
  const [first, last] = [shares[0], shares[LOOKS]]
  const slight = Math.max(SLIGHT, first <= MUCH ? first + MORE : 0, last <= MUCH ? last + MORE : 0)
  const clear = shares.map((s) => s <= slight)
  /** The moment between two looks at which it changes. */
  const change = (a: number, b: number) => {
    let [free, taken] = [at(a), at(b)]
    for (let i = 0; i < HALVES; i++) {
      const middle = (free + taken) / 2
      if (share(middle) <= slight) free = middle
      else taken = middle
    }
    return free
  }
  const [meets, leaves] = [clear.indexOf(false), clear.lastIndexOf(false)]
  if (meets < 0) return null
  const since = leaves < LOOKS ? change(leaves + 1, leaves) : to
  const again = to - since >= READ
  if (!meets) return again ? { from: since } : 'never'
  if (to - from <= READ) return 'never'
  // Better read while the camera sets off than not read at all.
  const until = Math.max(from + READ, change(meets - 1, meets))
  return { to: until, ...(again && since - until >= APART && { back: since }) }
}

const isWords = (l: Shot['layers'][number]): l is TextLayer =>
  l.type === 'text' && l.visible && l.depth === 'front' && l.opacity > 0.02 && !!l.text.trim()

/** What the words of a shot can be given, looking at each of them without the ends in `without`. */
function reader(shot: Shot, aspect: number, areaOf: (l: TextLayer) => Area) {
  const covered = covers(shot, aspect)
  return (layer: TextLayer, without: GivenEnds | null) => {
    const { from, comes } = layerSpan(shot, layer.id)
    const start = without?.from ? 0 : from + comes
    const area = areaOf(layer)
    return roomIn((t) => covered(area, t), start, shot.duration)
  }
}

/** Words this close to the time they would be given have it from here, in seconds. */
const SAME = 0.05

/**
 * Times the words of a shot whose camera or devices just got another move, so that none of them lies on a screen while
 * the camera is close. Words that come or go by themselves already do so when somebody wanted it, and words that were on
 * a device `before` are meant to be there. Whatever this wrote moves along with the next change, until somebody touches it.
 */
export function timeWords(
  before: Shot,
  after: Shot,
  aspect: number,
  { fps = 60, areaOf = (l) => layerArea(l, aspect) }: { fps?: number; areaOf?: (l: TextLayer) => Area } = {},
): TimedWords {
  const done: TimedWords = { shot: after, timed: [], covered: [] }
  const words = after.layers.filter(isWords)
  if (!words.length) return done
  const [was, is] = [reader(before, aspect, areaOf), reader(after, aspect, areaOf)]
  const first = isPlanned(after) && !isPlanned(before)
  for (const layer of words) {
    const known = endsOf(before, layer, was)
    const { from, to } = layerSpan(before, layer.id)
    // Only its way in may be somebody's own: the words can still go before the camera comes.
    if (!known && (to < before.duration || (!from && fades(before, layer.id)))) continue
    const meant = !known && !!was(layer, null)
    if (meant && !first) continue
    const free = known ? withoutEnds(done.shot, layer.id, known, fps) : done.shot
    const room = is(layer, known)
    // An entrance of somebody's own stays when it is.
    const never = room === 'never' || (room?.from !== undefined && from > 0 && !known?.from)
    if (never && !meant) done.covered.push(layer.id)
    const time = never || !room ? null : (room as Omit<WordTime, 'id'>)
    // They could have come back before as well, and somebody did not want that.
    if (time && known?.to && !known.back && (was(layer, known) as Omit<WordTime, 'id'> | null)?.back) delete time.back
    done.shot = time ? whileRoom(free, layer.id, time, fps) : free
    if (time && (!known || known.from !== (time.from !== undefined))) done.timed.push({ id: layer.id, ...time })
  }
  return done
}

const fades = ({ tracks }: Shot, id: string) => ['opacity', 'reveal'].some((field) => tracks[`layers.${id}.${field}`])

/** The ends of words that came from here. In a project from a file they are told by being where they would be put again. */
function endsOf(shot: Shot, layer: TextLayer, read: ReturnType<typeof reader>): GivenEnds | null {
  const known = givenEnds(shot, layer.id)
  if (known) return known
  const span = layerSpan(shot, layer.id)
  const { away } = span
  const side = away || span.leave === 'fade-rise' ? 'to' : span.leave === 'cut' && span.enter === 'fade-rise' ? 'from' : null
  if (!side) return null
  const ends: GivenEnds = { from: side === 'from', to: side === 'to', ...(away && { back: true }) }
  const room = read(layer, ends)
  if (!room || room === 'never') return null
  const near = (a: number | undefined, b: number) => Math.abs((a ?? Infinity) - b) < SAME
  return near(room[side], away?.from ?? span[side]) && (!away || near(room.back, away.to)) ? ends : null
}
