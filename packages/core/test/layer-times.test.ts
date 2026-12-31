import { describe, expect, it } from 'vitest'
import { type Keyframe, Shot as ShotSchema, WAYS, createShot, evaluateShot, layerSpan, moveLayerSpan, setLayerSpan, setLength } from '../src'

const plain = createShot({
  duration: 5,
  devices: [{ id: 'd', model: 'slab' }],
  layers: [{ id: 't', type: 'text', text: 'Night shifts, sorted', y: 0.2 }],
  compositions: [{ aspect: 0.5, layers: { t: { y: 0.4 } } }],
})
/** How much of the words can be seen. */
const seen = (shot: typeof plain, t: number) => {
  const [l] = evaluateShot(shot, t).layers
  return l.type === 'text' ? l.opacity * l.reveal : l.opacity
}

describe('when a layer is there', () => {
  it('is all of the shot as long as no keyframe says otherwise', () => {
    expect(layerSpan(plain, 't')).toEqual({ from: 0, to: 5, enter: 'cut', leave: 'cut', comes: 0, goes: 0 })
  })

  it.each(WAYS)('can be some of it, coming and going with "$enters"', ({ id }) => {
    const shot = setLayerSpan(plain, 't', { from: 1, to: 4, enter: id, leave: id })
    expect(ShotSchema.safeParse(shot).error).toBeUndefined()
    expect(layerSpan(shot, 't')).toMatchObject({ from: 1, to: 4, enter: id, leave: id })
    expect(seen(shot, 0.9)).toBeCloseTo(0, 2)
    expect(seen(shot, 2.5)).toBeCloseTo(1, 3)
    expect(seen(shot, 4.1)).toBeCloseTo(0, 2)
    // Other formats have the same times at a height of their own.
    const upright = setLayerSpan(plain, 't', { from: 1, enter: id }).compositions[0].tracks['layers.t.y']
    if (id === 'fade-rise') expect(upright.at(-1)!.v).toBeCloseTo(0.4, 4)
    else expect(upright).toBeUndefined()
  })

  it('moves as a whole, and gives each end less time where there is too little', () => {
    const shot = setLayerSpan(plain, 't', { from: 1, to: 4, enter: 'fade-rise', leave: 'focus-in' })
    const { comes, goes } = layerSpan(shot, 't')
    const later = layerSpan(moveLayerSpan(shot, 't', 0.5), 't')
    expect(later).toMatchObject({ from: 1.5, to: 4.5 })
    expect(later.comes).toBeCloseTo(comes, 2)
    const brief = setLayerSpan(shot, 't', { from: 2, to: 2.8 })
    const span = layerSpan(brief, 't')
    expect(span).toMatchObject({ enter: 'fade-rise', leave: 'focus-in' })
    expect(span.comes + span.goes).toBeLessThanOrEqual(0.85)
    expect(span.comes / span.goes).toBeCloseTo(comes / goes, 0)
    expect(seen(brief, 1.95)).toBeCloseTo(0, 2)
    expect(seen(brief, 2.85)).toBeCloseTo(0, 2)
  })

  it('changes the way it comes, and leaves no keys behind once it is there from the first frame', () => {
    const shot = setLayerSpan(plain, 't', { from: 1, enter: 'words' })
    const other = setLayerSpan(shot, 't', { enter: 'fade-rise' })
    expect(Object.keys(other.tracks).sort()).toEqual(['layers.t.opacity', 'layers.t.y'])
    expect(setLayerSpan(other, 't', { from: 0, enter: 'cut' }).tracks).toEqual({})
    expect(setLayerSpan(setLayerSpan(plain, 't', { from: 1 }), 't', { from: 0 }).tracks).toEqual({})
  })

  it('takes along what moves with it, and leaves what drifts through the shot', () => {
    const drift = [0, 5].map((t) => ({ t, v: 0.4 + t / 50, ease: 'linear' as const }))
    const shot = setLayerSpan(plain, 't', { from: 1, enter: 'fade-rise' })
    const slid = {
      ...shot,
      tracks: { ...shot.tracks, 'layers.t.x': [{ t: 1, v: 0.3, ease: 'out' as const }, { t: 1.7, v: 0.5, ease: 'smooth' as const }] },
    }
    expect(setLayerSpan(slid, 't', { from: 2 }).tracks['layers.t.x'].map((k) => k.t)).toEqual([2, 2.7])
    const drifting = { ...shot, tracks: { ...shot.tracks, 'layers.t.x': drift } }
    expect(setLayerSpan(drifting, 't', { from: 2 }).tracks['layers.t.x']).toEqual(drift)
  })

  describe('and is gone in between', () => {
    const away = { from: 1.5, to: 3 }
    const gone = setLayerSpan(plain, 't', { away })

    it('leaves and comes back in every format', () => {
      expect(ShotSchema.safeParse(gone).error).toBeUndefined()
      expect(layerSpan(gone, 't')).toEqual({ from: 0, to: 5, enter: 'cut', leave: 'cut', comes: 0, goes: 0, away })
      expect([0.5, 2, 4.5].map((t) => seen(gone, t))).toEqual([1, 0, 1])
      expect(gone.compositions[0].tracks['layers.t.y']).toHaveLength(4)
      expect(setLayerSpan(gone, 't', { away: null })).toEqual(plain)
    })

    it('keeps its other ends, and loses a part that one of them is moved across', () => {
      const both = setLayerSpan(gone, 't', { from: 0.4, enter: 'words', to: 4.6, leave: 'fade' })
      expect(layerSpan(both, 't')).toMatchObject({ from: 0.4, to: 4.6, enter: 'words', leave: 'fade', away })
      expect(layerSpan(setLayerSpan(both, 't', { away: null }), 't').away).toBeUndefined()
      const first = layerSpan(setLayerSpan(gone, 't', { to: 2, leave: 'fade-rise' }), 't')
      expect(first).toMatchObject({ from: 0, to: 1.5, leave: 'fade-rise' })
      expect(first.away).toBeUndefined()
      const second = layerSpan(setLayerSpan(gone, 't', { from: 2, enter: 'fade-rise' }), 't')
      expect(second).toMatchObject({ from: 3, to: 5, enter: 'fade-rise', leave: 'cut' })
    })

    it('is moved as a whole, with the time it is gone and the way it leaves and comes back', () => {
      const bar = setLayerSpan(gone, 't', { from: 0.5, to: 3.6, enter: 'words', leave: 'fade-rise' })
      const slower = (keys: Keyframe[]) => keys.map((k) => (k.t === 1.5 ? { ...k, t: 1.3 } : k))
      const own = { ...bar, tracks: Object.fromEntries(Object.entries(bar.tracks).map(([path, keys]) => [path, slower(keys)])) }
      for (const shot of [bar, own])
        for (const [by, moves] of [[1, 1], [0.2, 0.2], [9, 1.4], [-9, -0.5]]) {
          const moved = moveLayerSpan(shot, 't', by)
          expect(ShotSchema.safeParse(moved).error).toBeUndefined()
          expect(layerSpan(moved, 't').away!.from).toBeCloseTo(layerSpan(shot, 't').away!.from + moves, 5)
          for (let t = 0.02; t < 3.6; t += 0.05) expect(seen(moved, t + moves)).toBeCloseTo(seen(shot, t), 1)
        }
    })

    it('gets ends where it had none when it is moved off the edge of the shot', () => {
      const early = setLayerSpan(gone, 't', { to: 4, leave: 'fade' })
      const moved = moveLayerSpan(early, 't', 0.5)
      expect(layerSpan(moved, 't')).toMatchObject({ from: 0.5, to: 4.5, enter: 'cut', leave: 'fade', away: { from: 2, to: 3.5 } })
      expect(layerSpan(moveLayerSpan(moved, 't', -0.5), 't')).toMatchObject({ from: 0, to: 4, enter: 'cut', leave: 'fade', away })
    })

    it('goes for good in a shot that ends before it is back, and is back in one that does not', () => {
      const short = setLength(gone, 2.5)
      expect(layerSpan(short, 't')).toMatchObject({ to: 1.5, leave: 'fade-rise' })
      expect(layerSpan(setLength(short, 5), 't')).toEqual(layerSpan(gone, 't'))
    })
  })

  it.each([0.1, 0.2, 0.5, 3])('is there when it was asked to be in a shot of %s s, however often it is moved', (duration) => {
    const short = createShot({ duration, layers: plain.layers.map((l) => ({ ...l })) })
    const ways = WAYS.map(({ id }) => id)
    for (const fps of [24, 60])
      for (let i = 0; i < 150; i++) {
        // Steps of the golden ratio come by everything, and in no order.
        const some = (n: number) => ((i * 4 + n) * 0.618034) % 1
        const way = (n: number) => ways[Math.floor(some(n) * ways.length)]
        let shot = short
        for (const change of [
          { from: some(0) * duration, enter: way(1), leave: way(2) },
          { from: some(3) * duration, to: some(1) * duration },
          { to: some(2) * duration, enter: way(0) },
          { from: some(1) * duration, leave: way(3) },
        ]) {
          shot = setLayerSpan(shot, 't', change, fps)
          const said = JSON.stringify([duration, fps, i, change, shot.tracks])
          expect(ShotSchema.safeParse(shot).error, said).toBeUndefined()
          for (const keys of Object.values(shot.tracks)) for (const [n, k] of keys.entries()) if (n) expect(k.t, said).toBeGreaterThan(keys[n - 1].t)
          const { from, to } = layerSpan(shot, 't')
          expect(Math.max(...[0.3, 0.5, 0.7].map((k) => seen(shot, from + (to - from) * k))), said).toBeGreaterThan(0.4)
          for (const t of [from / 2, from - 0.05]) if (t > 0.05) expect(seen(shot, t), said).toBeLessThan(0.02)
          for (const t of [(to + duration) / 2, to + 0.05]) if (t < duration - 0.05) expect(seen(shot, t), said).toBeLessThan(0.02)
        }
      }
  })

  it('cuts within the shot however far apart the keys of a cut were', () => {
    const cut = (...values: [number, number, Keyframe['ease']?][]) => ({
      ...plain,
      tracks: { 'layers.t.opacity': values.map(([t, v, ease = 'smooth']): Keyframe => ({ t, v, ease })) },
    })
    const comes = setLayerSpan(cut([0, 0, 'hold'], [3, 1]), 't', { from: 0.5 })
    const goes = setLayerSpan(cut([0, 0.2], [2, 1, 'hold'], [4.5, 0]), 't', { to: 1.5 })
    for (const shot of [comes, goes]) {
      const times = shot.tracks['layers.t.opacity'].map((k) => k.t)
      expect(Math.min(...times)).toBeGreaterThanOrEqual(0)
      expect(times).toEqual(times.toSorted((a, b) => a - b))
    }
    expect([seen(comes, 0.45), seen(comes, 0.55)]).toEqual([0, 1])
    expect([seen(goes, 1.45), seen(goes, 1.55)]).toEqual([expect.closeTo(1, 1), 0])
  })

  it.each([30, 60])('is there in the last frame of a shot that is cut on a beat, at %i fps', (fps) => {
    const { duration } = createShot({ duration: 3.934426 })
    const shot = setLength(plain, duration)
    const end = duration - 1e-6
    for (const change of [{ from: 1 }, { from: 1, enter: 'fade-rise' as const }, { to: duration }, { to: Math.round(duration * fps) / fps }]) {
      const next = setLayerSpan(shot, 't', change, fps)
      expect(layerSpan(next, 't')).toMatchObject({ to: duration, leave: 'cut' })
      expect(seen(next, end)).toBe(1)
    }
    expect(seen(setLayerSpan(shot, 't', { to: duration - 1 / fps }, fps), end)).toBe(0)
    const leaves = setLayerSpan(shot, 't', { leave: 'fade' }, fps)
    expect(setLayerSpan(leaves, 't', { leave: 'cut' }, fps).tracks).toEqual({})
  })

  it('still ends with the shot when that gets another length', () => {
    const shot = setLayerSpan(plain, 't', { leave: 'fade-rise' })
    for (const length of [3, 8]) expect(layerSpan(setLength(shot, length), 't')).toMatchObject({ to: length, leave: 'fade-rise' })
  })
})
