import {
  type Project,
  type Shot,
  evaluateShot,
  projector,
  returning,
  segments,
  shotFraming,
  standing,
  totalDuration,
} from '@packshot/core'
import { partsOf } from '../layers/compose'
import { LEVEL } from './codecs'
import type { Bitrate } from './types'

/**
 * How many bits each moment of a film deserves. Encoders share them out evenly, so a fast move of the camera eats what
 * was saved up and the words it lands on stay a smear. All moves are known before the first frame, so they get more.
 */
export interface Pace {
  /**
   * Bits a moment needs to stay clear, against what a film of high quality has while it is calm. 0 where the usual rate
   * will do. One entry for every `STEP`.
   */
  needs: number[]
  /** Nothing moves there. */
  still: boolean[]
}

/** Seconds between two looks at the film. */
export const STEP = 1 / 12

/** From these speeds on, in half the short side of the frame a second, a picture needs this much. */
const FAST = { speed: 1, need: 3.4 }
const BRISK = { speed: 0.3, need: 1.7 }
/** Slower than this nobody sees a thing move. */
const STILL = 0.01
/** Grain finer than this is lost in coding and costs nothing. From about twice as much on it takes all there is. */
const FINE_GRAIN = 0.08
/** Seconds the picture has to become clear after a move, and after a cut. */
const SETTLING = 0.3

type Point = [x: number, y: number]

/** Points spread over the devices, where they are in the frame. */
function pointsIn(shot: Shot, aspect: number, t: number): Point[] {
  const now = evaluateShot(shot, t)
  const project = projector(now.camera, shotFraming(now, aspect), t)
  const [w, h] = [Math.max(1, aspect), Math.max(1, 1 / aspect)]
  return standing(now)
    .filter((d) => d.visible)
    .flatMap(partsOf)
    .flatMap((corners) =>
      corners.flatMap((a, i) => corners.slice(i).map((b) => a.map((v, k) => (v + b[k]) / 2) as [number, number, number])),
    )
    .map((p) => {
      const { x, y } = project(p)
      return [x * w, y * h]
    })
}

/** How fast the devices cross the frame, judged by what is seen of them. */
function speedOf(shot: Shot, aspect: number, t: number): number {
  const [from, to] = [pointsIn(shot, aspect, t), pointsIn(shot, aspect, t + STEP)]
  if (!from.length || from.length !== to.length) return 0
  const [w, h] = [Math.max(1, aspect), Math.max(1, 1 / aspect)]
  const out = ([x, y]: Point) => Math.max(Math.abs(x) / w, Math.abs(y) / h)
  const steps = from.map((p, i) => ({ out: Math.min(out(p), out(to[i])), length: Math.hypot(to[i][0] - p[0], to[i][1] - p[1]) }))
  const seen = steps.filter((s) => s.out <= 1)
  // From very close none of the points may be in the frame. The closest one is moving about as much as the picture.
  if (!seen.length) return steps.reduce((a, b) => (b.out < a.out ? b : a)).length / STEP
  return seen.reduce((sum, s) => sum + s.length, 0) / seen.length / STEP
}

const known = new WeakMap<Project, Pace>()

export function paceOf(project: Project): Pace {
  let pace = known.get(project)
  if (!pace) known.set(project, (pace = measure(project)))
  return pace
}

function measure({ shots, assets, canvas, loop }: Project): Pace {
  const films = new Set(assets.filter((a) => a.kind === 'video').map((a) => a.id))
  const plays = (id: string | null | undefined) => !!id && films.has(id)
  const count = Math.max(1, Math.ceil(totalDuration({ shots }) / STEP))
  const needs: number[] = Array(count).fill(0)
  const still: boolean[] = Array(count).fill(true)
  const aspect = canvas.width / canvas.height
  /** The picture changes between two moments. What comes after may take as much, until it is clear. */
  const moves = (from: number, to: number, need = 0, after = need ? SETTLING : 0) => {
    for (let i = Math.max(0, Math.floor(from / STEP)); i < Math.min(count, Math.ceil((to + after) / STEP)); i++) {
      needs[i] = Math.max(needs[i], need)
      if (i * STEP < to) still[i] = false
    }
  }
  segments(shots).forEach(({ shot, start, end }, n) => {
    if (n) moves(start, start + STEP, BRISK.need)
    // The end of a film that loops blends into its beginning.
    const last = n === shots.length - 1
    const blend = last ? returning({ shots, loop }) : shot.transition.type === 'cut' ? 0 : shot.transition.duration
    if (blend) moves(end - blend, end, FAST.need)
    const alive =
      shot.background.type === 'animated' ||
      (shot.effects.grain.enabled && shot.effects.grain.amount > FINE_GRAIN) ||
      shot.camera.shake > 0 ||
      shot.devices.some((d) => d.visible && (plays(d.screen.assetId) || plays(d.screen2?.assetId)))
    if (alive) moves(start, end)
    const tracks = Object.entries(shot.tracks).filter(([, keys]) => keys.length > 1)
    for (const [path, keys] of tracks) {
      // Words that fly in are small. Whatever else is keyed changes little from one frame to the next.
      moves(start + keys[0].t, start + keys.at(-1)!.t, path.startsWith('layers.') ? BRISK.need : 0, 0)
    }
    if (!tracks.some(([path]) => /^(camera|devices)\./.test(path)) && !shot.camera.shake) return
    for (let t = 0; t < shot.duration; t += STEP) {
      const speed = speedOf(shot, aspect, t)
      if (speed <= STILL) continue
      const { need } = [FAST, BRISK].find((s) => speed >= s.speed) ?? { need: 0 }
      moves(start + t, start + Math.min(shot.duration, t + STEP), need)
    }
  })
  return { needs, still }
}

/** Times the usual rate of a film at this level that each moment gets. */
const share = (need: number, level: Bitrate) => Math.max(1, need / LEVEL[level])
const sharesOf = ({ needs }: Pace, level: Bitrate) => needs.map((n) => share(n, level))

export const shareAt = ({ needs }: Pace, level: Bitrate, time: number): number =>
  share(needs[Math.min(needs.length - 1, Math.max(0, Math.floor(time / STEP)))], level)

/** The most any moment gets, and the average. */
export const peakOf = (pace: Pace, level: Bitrate) => sharesOf(pace, level).reduce((a, b) => Math.max(a, b))
export const meanOf = (pace: Pace, level: Bitrate) =>
  sharesOf(pace, level).reduce((a, b) => a + b) / pace.needs.length

/** Share of the usual rate that goes into a picture which stays the same. */
const AT_REST = 0.15

/** Seconds of the usual rate a film will take up on disk. */
export const secondsOf = (pace: Pace, level: Bitrate): number =>
  sharesOf(pace, level).reduce((sum, share, i) => sum + (pace.still[i] ? AT_REST : share), 0) * STEP
