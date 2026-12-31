import { sampleKeys } from './anim'
import { cutMoves, fitMoves, setLength, startsOver, stretchShot, trimStart } from './edits'
import { cardLeaves } from './end-card'
import { isPlanned } from './motion'
import { pulses } from './rhythm'
import { LONGEST, type Project, type Shot } from './schema'
import { musicRunsOn, overlap, segments, totalDuration } from './timeline'

/** Puts the cuts of a film on the beats of its music. */

export interface OnBeat {
  project: Project
  cuts: number
  /** How many of them are on a beat now, and how many moved. */
  on: number
  moved: number
  /** Seconds the farthest of them went. */
  most: number
}

/** Seconds a shot has to be seen for, or the share of its length for one that was short before. */
const WATCHABLE = 1
const SHORTER = 0.6
/** Beats that a cut goes at most. */
const FAR = 2
/** The first beat of a bar is worth going this much farther for, in beats. */
const STRONG = 0.5
/** What it costs to leave a cut where it is, which is more than any beat within reach. */
const STAYS = FAR + STRONG
/** What moves less than this, in seconds, stays where it is. */
const NEAR = 1e-3

const playsRecording = ({ assets }: Project, { devices }: Shot) =>
  devices.some((d) => [d.screen, d.screen2].some((s) => assets.some((a) => a.id === s?.assetId && a.kind === 'video')))

/** How fast the recordings in a shot play. */
const speedsOf = ({ devices }: Shot) => devices.map((d) => [d.screen.videoSpeed, d.screen2?.videoSpeed]).join()

/**
 * Whether a shot goes on where the one before it stops, as the two halves of one that was split do. An end card takes
 * over the time of the backdrop as well, but holds the picture that was on the screen.
 */
const goesOn = (before: Shot, shot: Shot, gap: number) =>
  shot.elapsed > 0 && Math.abs(shot.elapsed - before.elapsed - gap) < 0.05 && speedsOf(before) === speedsOf(shot)

/** Whether nothing in a shot moves from one moment to another. */
const rests = ({ tracks }: Shot, from: number, to: number) =>
  Object.entries(tracks).every(
    ([path, keys]) => sampleKeys(keys, from, path) === sampleKeys(keys, to, path) && !keys.some((k) => k.t > from && k.t < to),
  )

/** When the camera gets to the last area that somebody chose a time for. */
const lastArrival = (shot: Shot) => (isPlanned(shot) ? Math.max(0, ...shot.motion.areas.map((a) => a.at ?? 0)) : 0)

/**
 * A shot that begins `by` seconds later in what it shows, with another length and everything in it in the same place:
 * moves, loops, areas, and what comes and goes. Next to a recording things stay at the moment of it they were set to,
 * and only what would be cut off gets faster.
 */
function refitted(project: Project, shot: Shot, by: number, duration: number): Shot {
  if (!playsRecording(project, shot)) return { ...stretchShot(shot, duration), elapsed: Math.max(0, shot.elapsed + by) }
  const begun = by ? trimStart(shot, by) : shot
  const next = setLength(begun, duration)
  // What was cut off before is so on purpose.
  return cutMoves(next).length > cutMoves(begun).length ? fitMoves(next, lastArrival(next)) : next
}

/** A way to place the cuts up to one of them. */
interface Way {
  /** Where that one goes. */
  t: number
  /** How far the shot that begins there went, or the first of those it goes on from. */
  shift: number
  cost: number
  before: Way | null
}

const cheapest = (ways: readonly Way[]) => ways.reduce<Way | null>((a, b) => (a && a.cost <= b.cost ? a : b), null)

/**
 * Moves every cut to the beat nearest to it, or to the bar where that is about as near, as long as the shots on either
 * side stay long enough to be seen and no recording starts over. A cut without such a beat stays where it is, and so
 * does the end of the film. The middle of a transition is what counts as its cut. Null when there is nothing to do: no
 * cuts, or nobody knows the beat.
 */
export function cutsOnBeat(project: Project): OnBeat | null {
  const { shots, soundtrack: track, assets, canvas } = project
  const total = totalDuration(project)
  const beats = track ? pulses(track, assets.find((a) => a.id === track.assetId)?.duration ?? 0, total) : []
  if (!track?.beat || !beats.length || shots.length < 2) return null
  const step = 60 / track.beat.tempo

  const segs = segments(shots)
  const shared = shots.map((s, i) => overlap(s, shots[i + 1]))
  const cuts = segs.slice(1).map(({ start }, i) => start + shared[i] / 2)
  /** The cuts between the start and the end of the film. Shot `i` goes from edge `i` to edge `i + 1`. */
  const edges = [0, ...cuts, total]
  const rules = shots.map((shot, i) => {
    const length = edges[i + 1] - edges[i]
    const [before, after] = [shared[i - 1] ?? 0, shared[i]]
    const follows = i > 0 && goesOn(shots[i - 1], shot, segs[i].start - segs[i - 1].start)
    // A move that runs on through a cut would jump there if the cut went elsewhere in it.
    const joined =
      follows &&
      playsRecording(project, shot) &&
      !(rests(shots[i - 1], shots[i - 1].duration - FAR * step, shots[i - 1].duration + FAR * step) && rests(shot, 0, FAR * step))
    return {
      follows,
      joined,
      // A transition takes half of a shot at most.
      least: Math.min(length, Math.max(Math.min(WATCHABLE, length * SHORTER), 2 * Math.max(before, after) - (before + after) / 2)),
      most: Math.max(length, LONGEST - (before + after) / 2),
      // The camera is still to get to its areas in time.
      spare: playsRecording(project, shot) ? (shot.duration - lastArrival(shot)) * (1 - SHORTER) : length,
      // One that has started over already may do so again.
      once: !startsOver(project, shot, 0.02, shot.duration - 0.02),
    }
  })
  const fits = (i: number, from: Way, to: number) => {
    const { least, most, spare, once } = rules[i]
    const [{ duration }, later] = [shots[i], to - edges[i + 1] - from.shift]
    if (to - from.t < least - 1e-6 || to - from.t > most + 1e-6 || later < -spare - 1e-6) return false
    return later < 1e-6 || !once || !startsOver(project, shots[i], duration, duration + later)
  }

  /** Every cut where it was, which is always possible. */
  let still: Way = { t: 0, shift: 0, cost: 0, before: null }
  let ways = [still]
  cuts.forEach((cut, i) => {
    const { follows, joined } = rules[i + 1]
    still = { t: cut, shift: 0, cost: still.cost + (joined ? 0 : STAYS), before: still }
    if (joined) {
      ways = ways.map((before) => ({ ...before, t: cut + before.shift, before })).filter((w) => fits(i, w.before, w.t))
      return
    }
    const places = beats
      .map(({ t, strong }) => ({ t, far: Math.abs(t - cut) / step, strong }))
      .filter(({ far }) => far <= FAR)
      .map(({ t, far, strong }) => ({ t, cost: strong ? far - STRONG : far }))
    const found = [...places, { t: cut, cost: STAYS }].flatMap(({ t, cost }) => {
      const before = cheapest(ways.filter((w) => fits(i, w, t)))
      return before ? [{ t, shift: follows ? before.shift : t - cut, cost: before.cost + cost, before }] : []
    })
    ways = [...found, still]
  })
  const chosen: Way[] = []
  for (let way = cheapest(ways.filter((w) => fits(shots.length - 1, w, total))); way; way = way.before) chosen.unshift(way)

  const placed = chosen.map((w) => w.t)
  const lengths = lengthsBetween([...placed, total], shots, shared)
  const next = shots.map((shot, i) => {
    const duration = Number(lengths[i].toFixed(6))
    const by = Number((placed[i] - edges[i] - chosen[i].shift).toFixed(6))
    return Math.max(Math.abs(duration - shot.duration), Math.abs(by)) > 1e-5 ? refitted(project, shot, by, duration) : shot
  })
  const far = cuts.map((cut, i) => Math.abs(placed[i + 1] - cut))
  return {
    project: next.some((s, i) => s !== shots[i]) ? cardLeaves(project, { ...project, shots: next }) : project,
    cuts: cuts.length,
    // Within half a frame nobody can tell.
    on: placed.slice(1).filter((t) => beats.some((b) => Math.abs(b.t - t) < Math.max(NEAR, 0.5 / canvas.fps))).length,
    moved: far.filter((d) => d > NEAR).length,
    most: Math.max(...far),
  }
}

const tenths = (seconds: number) => `${Number(Math.max(0.01, seconds).toFixed(seconds < 0.1 ? 2 : 1))} s`

/** "Both cuts have", to begin a sentence about all of them. */
export const everyCut = (cuts: number, one: string, several: string) =>
  cuts === 1 ? `The cut ${one}` : `${cuts === 2 ? 'Both' : `All ${cuts}`} cuts ${several}`

/** What came of it, in a sentence or two. */
export function onBeatWords({ cuts, on, moved, most }: OnBeat): string {
  const now = moved ? 'now' : 'already'
  const left = cuts - on
  if (!on) return cuts === 1 ? 'The cut has no beat near enough.' : 'None of the cuts has a beat near enough.'
  const went = !moved ? '' : cuts === 1 ? ` It moved ${tenths(most)}.` : ` The farthest one moved ${tenths(most)}.`
  if (!left) return `${everyCut(cuts, 'is', 'are')} on the beat ${now}.${went}`
  return `${on} of ${cuts} cuts ${on === 1 ? 'is' : 'are'} on the beat ${now}. The other${left === 1 ? ' stays where it is' : 's stay where they are'}.${went}`
}

/** How long shots are that have their cuts at these moments. Each has half of its transitions on top. */
function lengthsBetween(edges: readonly number[], shots: readonly Shot[], shared: readonly number[]): number[] {
  let halves = shared
  // How long a transition is can depend on the shots, and they on it. Each round halves what is still wrong.
  for (let round = 0; ; round++) {
    const lengths = shots.map((_, i) => edges[i + 1] - edges[i] + ((halves[i - 1] ?? 0) + halves[i]) / 2)
    if (round === 32) return lengths
    halves = shots.map((s, i) => overlap({ ...s, duration: lengths[i] }, shots[i + 1] && { ...shots[i + 1], duration: lengths[i + 1] }))
  }
}

/**
 * The film with its last shot a little longer or shorter, so that it ends on a bar of the music, or with all of it, and
 * the music can run on into the beginning. Null where it does that already or nobody knows the beat.
 */
export function endOnBar(project: Project): Project | null {
  const { shots, soundtrack: track, assets } = project
  const [last, total] = [shots.at(-1), totalDuration(project)]
  const length = (assets.find((a) => a.id === track?.assetId)?.duration ?? 0) - (track?.trim ?? 0)
  if (!last || !track?.beat || length <= 0 || musicRunsOn(project)) return null
  const bar = (track.beat.bar * 60) / track.beat.tempo
  const begun = track.loop ? Math.floor(total / length) * length : 0
  const least = total - last.duration + Math.max(Math.min(WATCHABLE, last.duration * SHORTER), 2 * overlap(shots.at(-2) ?? last, last))
  const count = Math.floor((total - begun) / bar)
  const ends = [count, count + 1]
    .map((n) => Math.min(begun + n * bar, begun + length))
    .filter((t) => t > least && last.duration + t - total <= LONGEST)
  const end = ends.reduce<number | null>((a, b) => (a !== null && total - a <= b - total ? a : b), null)
  if (end === null) return null
  const longer = refitted(project, last, 0, Number((last.duration + end - total).toFixed(6)))
  return cardLeaves(project, { ...project, shots: shots.with(-1, longer) })
}
