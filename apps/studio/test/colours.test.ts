import { type Shot, createShot } from '@packshot/core'
import { describe, expect, it, vi } from 'vitest'

vi.stubGlobal('matchMedia', () => ({ matches: false }))
const { addColour, pickColours, relist } = await import('@/editor/studio/colours')

const STOPS = 'background.gradient.stops'
const key = (v: number | string) => [{ t: 0, v, ease: 'flow' as const }]
const colours = (shot: Shot) => shot.background.gradient.stops.map((x) => x.color)

const shot = createShot({
  background: {
    type: 'gradient',
    gradient: { stops: ['#000000', '#111111', '#222222'].map((color, i) => ({ color, pos: i / 2 })) },
  },
  tracks: { 'camera.yaw': key(4), [`${STOPS}.1.color`]: key('#aaaaaa'), [`${STOPS}.2.pos`]: key(0.9) },
})

describe('the colours of a gradient with keyframes', () => {
  it('take them along when their order changes', () => {
    const next = pickColours(shot, STOPS, [2, 0, 1])
    expect(colours(next)).toEqual(['#222222', '#000000', '#111111'])
    expect(next.tracks).toEqual({ 'camera.yaw': key(4), [`${STOPS}.2.color`]: key('#aaaaaa'), [`${STOPS}.0.pos`]: key(0.9) })
  })

  it('take them along when they go, and leave those of the others alone', () => {
    const next = pickColours(shot, STOPS, [0, 2])
    expect(colours(next)).toEqual(['#000000', '#222222'])
    expect(next.tracks).toEqual({ 'camera.yaw': key(4), [`${STOPS}.1.pos`]: key(0.9) })
  })

  it('make room for another one, which has none', () => {
    const next = pickColours(addColour(shot, STOPS, { color: '#ff0000', pos: 0.2 }), STOPS, [0, 3, 1, 2])
    expect(colours(next)).toEqual(['#000000', '#ff0000', '#111111', '#222222'])
    expect(next.tracks).toEqual({ 'camera.yaw': key(4), [`${STOPS}.2.color`]: key('#aaaaaa'), [`${STOPS}.3.pos`]: key(0.9) })
  })

  it('drop them when all of them are new', () => {
    const list = 'background.animated.colors'
    const next = relist({ ...shot, tracks: { [`${list}.0`]: key('#123456') } }, list, ['#ffffff', '#000000'], [])
    expect(next.background.animated.colors).toEqual(['#ffffff', '#000000'])
    expect(next.tracks).toEqual({})
  })
})
