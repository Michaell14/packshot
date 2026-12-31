import { type Film, type Shot, locate, overlap, totalDuration } from '@packshot/core'

/**
 * The shot to make ready while the one at `index` plays, and the second of that one from which it is seen. After the
 * last comes the first, as a film may start over. Null when that is the same shot from its beginning.
 */
export function upcoming(film: Film, index: number): { shot: Shot; at: number } | null {
  const { shots } = film
  const [shot, next] = [shots[index], shots[index + 1]]
  if (next) return { shot: next, at: shot.duration - overlap(shot, next) }
  const blend = locate(film, totalDuration(film))?.to
  if (blend) return { shot: blend.shot, at: shot.duration - blend.t }
  return shots.length > 1 ? { shot: shots[0], at: shot.duration } : null
}

/**
 * Which of its players a recording gets in the shot at `index` of `count`. Shots that follow each other never share
 * one, so the next can be made ready while this one plays. The last and the first follow each other as well. -1 is the
 * beginning that a loop turns into: it goes on in the first shot, so it has the players of that one. A single shot
 * follows itself, and its two players swap roles every time it is `turned` over.
 */
export function laneOf(index: number, count: number, turned: boolean): number {
  if (count === 1) return index < 0 === turned ? 0 : 1
  return index > 0 ? index % 2 : count % 2 ? 2 : 0
}
