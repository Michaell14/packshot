import { describe, expect, it } from 'vitest'
import { changeSong, pulses, tapped } from '../src'

const track = { trim: 0, loop: true, beat: { tempo: 120, at: 0, bar: 4 } }

describe('beats', () => {
  it('are where the music has them, with every fourth stronger', () => {
    const found = pulses(track, 8, 3)
    expect(found.map((p) => p.t)).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3])
    expect(found.filter((p) => p.strong).map((p) => p.t)).toEqual([0, 2])
  })

  it('go along with where the music starts', () => {
    const found = pulses({ ...track, trim: 0.7 }, 8, 2)
    expect(found[0].t).toBeCloseTo(0.3)
    expect(found.find((p) => p.strong)!.t).toBeCloseTo(1.3)
  })

  it('begin anew with every round, and end with music that does not repeat', () => {
    // Two and a half beats long, so the second round is off the grid of the first.
    expect(pulses(track, 1.25, 3).map((p) => Number(p.t.toFixed(3)))).toEqual([0, 0.5, 1, 1.25, 1.75, 2.25, 2.5, 3])
    expect(pulses({ ...track, loop: false }, 1.25, 3)).toHaveLength(3)
    expect(pulses({ ...track, beat: null }, 8, 3)).toEqual([])
  })

  it('do not stay when the music is another', () => {
    const with_ = { ...track, assetId: 'a', volume: 0.5, fadeIn: 0, fadeOut: 0 }
    expect(changeSong(with_, 'b')).toMatchObject({ volume: 0.5, beat: null })
  })
})

describe('a beat that was tapped', () => {
  /** Ten seconds of short sounds, a hundred values a second. */
  const clicks = (step: number, first: number) => {
    const peaks = new Float32Array(1000)
    for (let t = first; t < 10; t += step) for (let i = 0; i < 6; i++) peaks[Math.round(t * 100) + i] = 1 - i / 6
    return peaks
  }

  it('is found where the sounds begin, although the hand came late', () => {
    const [step, first] = [60 / 96, 0.31]
    const late = [0.06, 0.03, 0.08, 0.05, 0.07, 0.04]
    const beat = tapped([late.map((d, i) => first + i * step + d)], clicks(step, first))!
    expect(beat.tempo).toBe(96)
    expect(Math.abs(beat.at - first)).toBeLessThan(0.02)
  })

  it('is found in a film that starts over before there are enough taps', () => {
    // A beat a second in a film of three seconds.
    expect(tapped([[0.2, 1.2, 2.2], [1.22, 2.22], [0.21, 1.21]])).toMatchObject({ tempo: 60, bar: 4 })
    expect(tapped([[0.2, 1.2, 2.2], [1.22, 2.22], [0.21, 1.21]])!.at).toBeCloseTo(0.208, 2)
    // Single taps say nothing about how fast it is.
    expect(tapped([[0.2], [0.7], [0.2], [0.7]])).toBeNull()
  })

  it('needs a few taps, and works without anything to listen to', () => {
    expect(tapped([[0, 0.5, 1]])).toBeNull()
    expect(tapped([[0.2, 0.7, 1.2, 1.7]])).toEqual({ tempo: 120, at: 0.2, bar: 4 })
  })
})
