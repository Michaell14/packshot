import { secondsIn } from '@packshot/core'
import { describe, expect, it } from 'vitest'
import { loudness, perform, pitch, RATE } from '@/editor/songs/band'
import { SONGS } from '@/editor/songs/scores'
import { wavOf } from '@/editor/songs/wav'

const steps = (side: Float32Array, from: number, to: number) => {
  let most = 0
  for (let i = from; i < to; i++) most = Math.max(most, Math.abs(side[i % side.length] - side[(i - 1) % side.length]))
  return most
}

describe('the music that comes with Packshot', () => {
  it('knows its notes', () => {
    expect(pitch('A4')).toBe(440)
    expect(pitch('C4')).toBeCloseTo(261.63, 2)
    expect(pitch('F#2')).toBeCloseTo(92.5, 1)
  })

  it('measures loudness the way broadcasters do', () => {
    const tone = (f: number) => Float32Array.from({ length: RATE * 2 }, (_, i) => Math.sin((2 * Math.PI * f * i) / RATE))
    const silence = new Float32Array(RATE * 2)
    // The one reading the standard gives: a full tone on one side.
    expect(loudness([tone(997), silence])).toBeCloseTo(-3.01, 1)
    expect(loudness([tone(40), silence])).toBeLessThan(-8)
    expect(loudness([tone(6000), silence])).toBeCloseTo(0.3, 1)
  })

  it('lasts as long as a short film', () => {
    for (const song of SONGS) {
      expect(secondsIn(song), song.name).toBeGreaterThan(15)
      expect(secondsIn(song), song.name).toBeLessThan(30)
    }
  })

  it('starts over where a bar begins', () => {
    for (const song of SONGS) expect(song.beats % song.bar, song.name).toBe(0)
    expect(SONGS.filter((song) => song.bar === 3).map((song) => song.name)).toEqual(['Paper boat'])
  })

  it.each(SONGS)('plays $name in one circle, as loud as the others and not off centre', (song) => {
    const sides = perform(song)
    expect(loudness(sides)).toBeCloseTo(-16, 1)
    for (const side of sides) {
      const { length } = side
      expect(length).toBe(Math.round(secondsIn(song) * RATE))
      expect(side.every((v) => Math.abs(v) < 0.9)).toBe(true)
      expect(Math.abs(side.reduce((sum, v) => sum + v, 0) / length)).toBeLessThan(0.001)
      // Where it starts over, the wave runs on as smoothly as anywhere else.
      expect(steps(side, length, length + 1)).toBeLessThan(steps(side, 1, length) / 2)
    }
  }, 30_000)

  it('writes a file every player reads', () => {
    const file = new DataView(wavOf([new Float32Array([0, 1]), new Float32Array([-1, 0.5])], RATE))
    const word = (at: number) => String.fromCharCode(...new Uint8Array(file.buffer, at, 4))
    expect([word(0), word(8), word(36)]).toEqual(['RIFF', 'WAVE', 'data'])
    expect(file.getUint32(40, true)).toBe(8)
    expect([0, 2, 4, 6].map((i) => file.getInt16(44 + i, true))).toEqual([0, -32767, 32767, 16384])
  })
})
