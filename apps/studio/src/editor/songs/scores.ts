import { SONG_PRESETS, type SongPreset } from '@packshot/core'
import type { Band } from './band'

/**
 * Music for people who have none at hand, written for Packshot and played by the instruments in `band.ts`. Every piece
 * ends where it begins, so it can go round for as long as a film needs.
 */
export interface Song extends SongPreset {
  play(band: Band): void
}

/** Notes of a tune: beat within the bar, pitch, length in beats. */
type Tune = [beat: number, note: string, length: number][]

type Play = Song['play']

const split = (notes: string) => notes.split(' ')

const slowMorning: Play = (band) => {
  const bars: [bass: string, chord: string, tune: Tune][] = [
    ['F2', 'A3 C4 E4 G4', [[1.5, 'G5', 1], [2.5, 'E5', 1.5]]],
    ['E2', 'G3 B3 D4 G4', [[2, 'D5', 1.5]]],
    ['D2', 'F3 A3 C4 E4', [[1.5, 'E5', 0.5], [2, 'C5', 2]]],
    ['C2', 'E3 G3 B3 D4', [[2.5, 'B4', 0.5], [3, 'D5', 1]]],
    ['F2', 'A3 C4 E4 G4', [[1.5, 'G5', 1], [2.5, 'A5', 1.5]]],
    ['G2', 'B3 D4 E4 A4', [[2, 'B5', 1], [3, 'A5', 1]]],
    ['A2', 'C4 E4 G4 B4', [[1.5, 'G5', 0.5], [2, 'E5', 2]]],
    ['G2', 'G3 C4 D4 G4', [[2, 'D5', 1], [3, 'G4', 1]]],
  ]
  bars.forEach(([bass, chord, tune], bar) => {
    const start = bar * 4
    const notes = split(chord)
    band.bass(start, bass, 3.4, 0.6)
    band.pad(start, notes, 4, 0.6)
    // A hand never lands on all keys at once.
    notes.forEach((note, i) => band.keys(start + i * 0.04, note, 2.6, 0.32))
    notes.slice(1, 3).forEach((note) => band.keys(start + 2.5, note, 1.4, 0.22))
    for (const [beat, note, length] of tune) band.keys(start + beat, note, length, 0.5)
    for (const beat of [0.5, 1.5, 2.5, 3.5]) band.shaker(start + beat, 0.2)
  })
}

const windowSeat: Play = (band) => {
  const bars: [bass: string, chord: string, tune: Tune][] = [
    ['D2', 'D4 F#4 A4 D5 E5', []],
    ['C#2', 'C#4 E4 A4 C#5 E5', []],
    ['B1', 'B3 D4 F#4 A4 D5', []],
    ['G2', 'B3 D4 G4 A4 D5', [[3, 'A5', 0.5], [3.5, 'E5', 0.5]]],
    ['D2', 'D4 F#4 A4 D5 E5', [[0, 'F#5', 1], [1.5, 'E5', 0.5], [2, 'D5', 1]]],
    ['F#2', 'A3 C#4 E4 F#4 C#5', [[0.5, 'C#5', 0.5], [1, 'E5', 1.5], [3, 'A4', 0.5]]],
    ['G2', 'B3 D4 G4 B4 D5', [[0, 'B4', 0.5], [0.5, 'D5', 0.5], [1.5, 'G5', 1], [3, 'F#5', 0.5]]],
    ['A2', 'A3 C#4 E4 A4 C#5', [[0, 'E5', 1.5], [2, 'C#5', 1], [3.5, 'A4', 0.5]]],
  ]
  const steps = [0, 2, 1, 3, 2, 4, 3, 2]
  bars.forEach(([bass, chord, tune], bar) => {
    const start = bar * 4
    const notes = split(chord)
    steps.forEach((step, i) => band.marimba(start + i / 2, notes[step], i % 3 ? 0.42 : 0.62))
    for (const [beat, length] of [[0, 1], [1.5, 0.5], [2.5, 0.5], [3.5, 0.5]]) band.bass(start + beat, bass, length, 0.62)
    band.pad(start, notes.slice(0, 3), 4, 0.3)
    for (const [beat, note, length] of tune) band.bell(start + beat, note, length, 0.4)
    band.kick(start, 0.55)
    band.kick(start + 2.5, 0.45)
    for (const beat of [1, 3]) band.clap(start + beat, 0.3)
    for (let i = 0; i < 8; i++) band.shaker(start + i / 2, i % 2 ? 0.42 : 0.2)
  })
}

const nightTram: Play = (band) => {
  const bars: [bass: string, chord: string][] = [
    ['E2', 'G3 B3 D4 F#4'],
    ['E2', 'G3 B3 D4 F#4'],
    ['C2', 'G3 B3 D4 E4'],
    ['C2', 'G3 B3 D4 E4'],
    ['G2', 'G3 B3 D4 A4'],
    ['G2', 'G3 B3 D4 A4'],
    ['D2', 'F#3 A3 D4 E4'],
    ['D2', 'F#3 A3 D4 E4'],
    ['A1', 'G3 B3 C4 E4'],
    ['A1', 'G3 B3 C4 E4'],
    ['B1', 'F#3 A3 B3 D4'],
    ['F#2', 'F#3 A3 D4 E4'],
  ]
  bars.forEach(([bass, chord], bar) => {
    const start = bar * 4
    const notes = split(chord)
    band.pad(start, notes, 4, 0.75)
    for (let i = 0; i < 8; i++) band.synth(start + i / 2, bass, 0.42, i % 2 ? 0.75 : 0.5)
    // Three against four, so the figure starts elsewhere in each bar.
    for (let i = 0; i < 16; i++) {
      const step = bar * 16 + i
      if (step % 3 !== 2) band.pluck(start + i / 4, notes[step % notes.length], step % 3 ? 0.22 : 0.4)
    }
    for (let beat = 0; beat < 4; beat++) {
      band.kick(start + beat, 0.9)
      band.hat(start + beat + 0.5, 0.34, true)
      band.hat(start + beat + 0.25, 0.14)
      band.hat(start + beat + 0.75, 0.18)
      if (beat % 2) band.clap(start + beat, 0.42)
    }
  })
  band.pump()
}

const paperBoat: Play = (band) => {
  const bars: [bass: string, chord: string, tune: Tune][] = [
    ['G2', 'B3 D4 G4', [[0, 'D5', 1], [1, 'G5', 1], [2, 'B5', 1]]],
    ['E2', 'B3 E4 G4', [[0, 'G5', 2]]],
    ['C3', 'C4 E4 G4', [[0, 'E5', 1], [1, 'G5', 1], [2, 'A5', 1]]],
    ['D3', 'A3 D4 F#4', [[0, 'F#5', 2], [2, 'D5', 1]]],
    ['G2', 'B3 D4 G4', [[0, 'D5', 1], [1, 'G5', 1], [2, 'B5', 1]]],
    ['B2', 'A3 D#4 F#4', [[0, 'A5', 1.5], [1.5, 'F#5', 0.5], [2, 'D#5', 1]]],
    ['E2', 'B3 E4 G4', [[0, 'E5', 2]]],
    ['C3', 'C4 E4 G4', [[0, 'G5', 0.5], [0.5, 'E5', 0.5], [1, 'C5', 1], [2, 'E5', 1]]],
    ['A2', 'C4 E4 A4', [[0, 'A4', 1], [1, 'C5', 1], [2, 'E5', 1]]],
    ['D3', 'C4 D4 F#4', [[0, 'D5', 1], [1, 'F#5', 1], [2, 'A5', 1]]],
    ['G2', 'B3 D4 G4', [[0, 'G5', 2.5]]],
    ['D2', 'C4 D4 F#4', [[1, 'F#4', 0.5], [1.5, 'A4', 0.5], [2, 'C5', 1]]],
  ]
  bars.forEach(([bass, chord, tune], bar) => {
    const start = bar * 3
    band.bass(start, bass, 0.8, 0.7)
    for (const beat of [1, 2]) split(chord).forEach((note) => band.pluck(start + beat, note, beat > 1 ? 0.24 : 0.32))
    band.pad(start, split(chord), 3, 0.22)
    for (const [beat, note, length] of tune) band.bell(start + beat, note, length, 0.5)
    for (const beat of [1, 2]) band.shaker(start + beat, 0.26)
  })
}

const PLAY: Record<(typeof SONG_PRESETS)[number]['id'], Play> = {
  'slow-morning': slowMorning,
  'window-seat': windowSeat,
  'paper-boat': paperBoat,
  'night-tram': nightTram,
}

export const SONGS: readonly Song[] = SONG_PRESETS.map((song) => ({ ...song, play: PLAY[song.id] }))
