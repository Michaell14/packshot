import { describe, expect, it } from 'vitest'
import {
  type Shot,
  type ShotInput,
  applyLayerMove,
  applyMove,
  coverage,
  createShot,
  deviceToWorld,
  evaluateShot,
  givenEnds,
  layerArea,
  layerSpan,
  placeText,
  setLayerSpan,
  shotFraming,
  stillWritten,
  timeWords,
  whileRoom,
  withAutoMotion,
  withoutEnds,
} from '../src'

const FRAMES = { wide: 16 / 9, square: 1, tall: 9 / 16, portrait: 4 / 5 }
const SIZE = 0.08
const ASPECT = 16 / 9

/** A phone with a headline where the editor puts one. */
function titled(aspect = ASPECT, more: ShotInput = {}): Shot {
  const bare = createShot({ duration: 8, devices: [{ id: 'd', model: 'iphone-17-pro' }], ...more })
  const { shot, clear: _, from: _from, to: _to, ...place } = placeText(bare, aspect, SIZE, [])
  return createShot({ ...shot, layers: [{ id: 'words', type: 'text', text: 'Reviews in half the time', size: SIZE, ...place }] })
}

/** The shot with a move over spots on the screen, reached at some moments. */
function filmed(shot: Shot, times: (number | null)[], aspect = ASPECT): Shot {
  const areas = times.map((at, i) => ({ id: `a${i}`, deviceId: 'd', x: 0.2, y: 0.45, w: 0.5, h: 0.1, hold: 1, at }))
  const regions = areas.map(({ at, hold }) => ({
    center: deviceToWorld(shot.devices[0], [0, 0, 0.05]),
    normal: [0, 0, 1] as [number, number, number],
    up: [0, 1, 0] as [number, number, number],
    width: 0.5,
    height: 0.2,
    hold,
    at,
  }))
  return withAutoMotion({ ...shot, motion: { ...shot.motion, areas } }, { ...shotFraming(shot, aspect), fps: 60 }, regions)
}

/** How much of the words the phone is under at a moment. */
function under(shot: Shot, t: number, aspect = ASPECT): number {
  const { x, y, halfWidth, halfHeight } = coverage(shot, aspect, t)
  const words = layerArea(shot.layers[0], aspect)
  const w = Math.min(words.x1, (1 + x + halfWidth) / 2) - Math.max(words.x0, (1 + x - halfWidth) / 2)
  const h = Math.min(words.y1, (1 - y + halfHeight) / 2) - Math.max(words.y0, (1 - y - halfHeight) / 2)
  return (Math.max(0, w) * Math.max(0, h)) / ((words.x1 - words.x0) * (words.y1 - words.y0))
}

const span = (shot: Shot) => layerSpan(shot, 'words')
/** When the words leave, for good or for a while. */
const left = (shot: Shot) => span(shot).away?.from ?? span(shot).to
const plan = (before: Shot, times: (number | null)[]) => timeWords(before, filmed(before, times), ASPECT)

describe('words that were there before the camera moved', () => {
  it.each(Object.entries(FRAMES))('go before it comes close in a %s frame', (_, aspect) => {
    const before = titled(aspect)
    const { shot, timed, covered } = timeWords(before, filmed(before, [4], aspect), aspect)
    const { from, away } = span(shot)
    expect(timed).toHaveLength(1)
    expect(covered).toEqual([])
    expect(from).toBe(0)
    expect(away!.from).toBeGreaterThan(1.2)
    expect(under(shot, away!.from, aspect)).toBeLessThan(0.1)
    expect(under(shot, 4, aspect)).toBeGreaterThan(0.5)
    expect(under(shot, away!.to, aspect)).toBeLessThan(0.1)
  })

  it('are back once it has gone far enough again, where there is time to read them', () => {
    const { shot, timed } = plan(titled(), [4])
    const { away, to, leave } = span(shot)
    expect(timed).toEqual([{ id: 'words', to: expect.closeTo(away!.from, 1), back: expect.closeTo(away!.to, 1) }])
    expect([to, leave]).toEqual([8, 'cut'])
    const seen = (t: number) => (evaluateShot(shot, t).layers[0] as { opacity: number }).opacity
    expect([1, 4, 7.5].map(seen)).toEqual([1, 0, 1])
    const { shot: late, timed: once } = plan(titled(), [6])
    expect(once).toEqual([{ id: 'words', to: expect.closeTo(span(late).to, 1) }])
    expect(span(late)).toMatchObject({ leave: 'fade-rise' })
    expect(span(late).away).toBeUndefined()
  })

  it('stay away when somebody did not want them back', () => {
    const now = plan(titled(), [4]).shot
    const without = whileRoom(withoutEnds(now, 'words', givenEnds(now, 'words')!), 'words', { to: left(now) })
    for (const was of [without, structuredClone(without)]) {
      const { shot } = plan(was, [3])
      expect(span(shot).away).toBeUndefined()
      expect(span(shot).to).toBeLessThan(span(without).to - 0.5)
    }
  })

  it('stay long enough to be read when it leaves at once', () => {
    const { shot, timed } = plan(titled(), [0.6, 5])
    expect(timed).toEqual([{ id: 'words', to: 1.2, back: expect.any(Number) }])
    expect(left(shot)).toBeCloseTo(1.2, 1)
  })

  it('come once a move that starts close has made room', () => {
    const before = titled()
    const { shot, timed } = timeWords(before, applyMove(before, 'reveal', { aspect: ASPECT }), ASPECT)
    expect(timed[0].from).toBeGreaterThan(0.5)
    expect(timed[0].to).toBeUndefined()
    expect(under(shot, span(shot).from)).toBeLessThan(0.1)
  })

  it('are left alone by a move that stays where they are free', () => {
    const before = titled()
    const after = applyMove(before, 'push-in', { aspect: ASPECT })
    expect(timeWords(before, after, ASPECT)).toEqual({ shot: after, timed: [], covered: [] })
  })

  it('move along with the camera, also in a project from a file, and are mentioned once', () => {
    const first = plan(titled(), [3]).shot
    for (const now of [first, structuredClone(first)]) {
      const { shot, timed } = plan(now, [6])
      expect(timed).toEqual([])
      expect(left(shot)).toBeGreaterThan(left(now) + 0.5)
    }
  })

  it('are there all the time again when the camera stays', () => {
    const now = plan(titled(), [3]).shot
    expect(plan(now, []).shot.tracks).toEqual({})
  })

  it('keep the time somebody gave them', () => {
    const now = setLayerSpan(plan(titled(), [3]).shot, 'words', { away: null, to: 4, leave: 'fade-rise' })
    const all = setLayerSpan(now, 'words', { to: 8, leave: 'cut' })
    expect(span(plan(now, [6]).shot).to).toBe(4)
    expect(span(plan(all, [6]).shot).to).toBe(8)
  })

  it('keep an entrance and an end of their own', () => {
    const entering = applyLayerMove(titled(), 'words', 'words', { at: 0.2 })
    const { shot } = plan(entering, [5])
    expect(span(shot)).toMatchObject({ from: span(entering).from, enter: 'words', away: { from: expect.any(Number) } })
    expect(shot.tracks['layers.words.reveal']).toEqual(entering.tracks['layers.words.reveal'])
    const leaving = setLayerSpan(titled(), 'words', { to: 6, leave: 'fade' })
    expect(plan(leaving, [4])).toMatchObject({ timed: [], covered: [] })
  })

  it('stay on a device they were put on', () => {
    const now = titled()
    const on = { ...now, layers: now.layers.map((l) => ({ ...l, x: 0.5, y: 0.5 })) } as Shot
    expect(plan(on, [4])).toMatchObject({ timed: [], covered: [] })
  })

  it('are said to be covered when there is no time to give them', () => {
    const before = titled()
    const close = { ...before, camera: { ...before.camera, zoom: 6 } }
    expect(timeWords(before, close, ASPECT)).toEqual({ shot: close, timed: [], covered: ['words'] })
  })

  it('leave a move that is written again with another length', () => {
    const before = titled()
    const written = (now: Shot, length: number) => {
      const after = applyMove(now, 'reveal', { aspect: ASPECT, length })
      return stillWritten(after, timeWords(now, after, ASPECT).shot)
    }
    expect(written(written(before, 2), 4)).toEqual(written(before, 4))
  })
})
