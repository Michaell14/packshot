import { createProject } from '@packshot/core'
import { describe, expect, it } from 'vitest'
import { filmProject, filmStill, planFilm } from '../src/site/print/film'
import { theirs } from '../src/site/print/intake'
import { project, reshape } from '../src/site/print/optics'
import { type Kind, OPENING, PLATE, projectOf, stepBack, stillOf } from '../src/site/print/scenes'
import { COVER } from '../src/site/print/screen'

describe('the live photograph', () => {
  /** The stills of the page that lie under it, and are cut where the window is lower. */
  const STILLS: Record<Kind, number> = { phone: 1.6, laptop: 2.1 }

  it.each(['phone', 'laptop'] as const)('of a %s only loses paper above and below in a low window', (kind) => {
    const { view, bodies } = stillOf(kind)
    const spot = bodies.find((b) => b.screen)!.screen!.point
    const at = (aspect: number) => project(reshape(view, PLATE, aspect, stepBack(aspect, kind)), spot)
    const [whole, low] = [at(STILLS[kind]), at(STILLS[kind] * 1.2)]
    expect(low.x).toBeCloseTo(whole.x)
    expect(low.y).toBeCloseTo(whole.y * 1.2)
  })

  it('is as large in the studio as the picture somebody can save', () => {
    const { canvas } = projectOf(OPENING, 1.6, { id: 'screen', name: 'Your screenshot', ...COVER }, true)
    expect(canvas).toEqual({ width: 2560, height: 1600 })
  })

  it('takes the size of their screenshot to the studio, which cannot cut it without', () => {
    const screen = theirs({ naturalWidth: 1206, naturalHeight: 2622 } as HTMLImageElement)
    const { assets } = createProject(projectOf(OPENING, 1.6, { ...screen, ...COVER }, true))
    expect(assets[0]).toMatchObject({ name: 'Your screenshot', width: 1206, height: 2622 })
  })
})

describe('the film of a screenshot', () => {
  const screen = { id: 'mine', name: 'Your screenshot', fit: 'contain' as const, background: '#0f4c4a' }
  const open = (boxes: { x: number; y: number; w: number; h: number }[]) =>
    createProject(filmProject(planFilm(filmStill(), boxes), boxes, screen))

  it('goes to the studio with the picture, its areas and the move', () => {
    const [shot] = open([{ x: 0.1, y: 0.1, w: 0.3, h: 0.2 }]).shots
    expect(shot.devices[0].screen).toMatchObject({ assetId: 'mine', fit: 'contain', background: '#0f4c4a' })
    expect(shot.motion.areas).toHaveLength(1)
    expect(shot.tracks['camera.zoom']!.length).toBeGreaterThan(1)
  })

  it('stands still before anybody has drawn an area', () => {
    const [shot] = open([]).shots
    expect(shot.motion.areas).toEqual([])
    expect(shot.tracks).toEqual({})
  })
})
