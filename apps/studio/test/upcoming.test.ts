import { type Project, createProject, locate, totalDuration } from '@packshot/core'
import { describe, expect, it } from 'vitest'
import { laneOf, upcoming } from '@/engine/upcoming'

const fade = { type: 'fade', duration: 0.5 }
const film = (count: number, loop: object | null = null): Project =>
  createProject({ shots: Array.from({ length: count }, (_, i) => ({ id: `s${i}`, duration: 2, transition: fade })), loop } as never)

describe('the shot to make ready', () => {
  it('is the next one, from the moment it is seen', () => {
    expect(upcoming(film(3), 0)).toMatchObject({ shot: { id: 's1' }, at: 1.5 })
    const cut = film(2)
    cut.shots[0].transition.type = 'cut'
    expect(upcoming(cut, 0)).toMatchObject({ shot: { id: 's1' }, at: 2 })
  })

  it('is the first one after the last', () => {
    expect(upcoming(film(5), 4)).toMatchObject({ shot: { id: 's0' }, at: 2 })
    const loops = film(5, fade)
    expect(upcoming(loops, 4)).toMatchObject({ shot: { id: 's0' }, at: 1.5 })
    // The very shot that the end of the film turns into, so nothing is worked out twice.
    expect(upcoming(loops, 4)!.shot).toBe(locate(loops, totalDuration(loops) - 0.1)!.to!.shot)
  })

  it('is none where a single shot starts over', () => {
    expect(upcoming(film(1), 0)).toBe(null)
    expect(upcoming(film(1, { ...fade, type: 'cut' }), 0)).toBe(null)
    expect(upcoming(film(1, fade), 0)).toMatchObject({ at: 1.5 })
  })
})

describe('the players of a recording', () => {
  it.each([2, 3, 4, 5, 6, 7])('are never shared by two of %i shots that follow each other', (count) => {
    const lanes = Array.from({ length: count }, (_, i) => laneOf(i, count, false))
    lanes.forEach((lane, i) => expect(lane).not.toBe(lanes[(i + 1) % count]))
  })

  it('go on from the beginning that a loop turns into', () => {
    for (const count of [2, 3, 4, 5]) expect(laneOf(-1, count, false)).toBe(laneOf(0, count, false))
    // A single shot blends into itself, and goes on with the player that waited for it.
    for (const turned of [false, true]) {
      expect(laneOf(-1, 1, turned)).not.toBe(laneOf(0, 1, turned))
      expect(laneOf(0, 1, !turned)).toBe(laneOf(-1, 1, turned))
    }
  })
})
