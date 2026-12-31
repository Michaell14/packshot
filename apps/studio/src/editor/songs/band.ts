import { secondsIn } from '@packshot/core'
import type { Song } from './scores'

/**
 * A few instruments and the room they play in, worked out sample by sample. Time goes round in a circle here: whatever
 * still rings at the end of a piece rings on at its start, so nobody hears where it begins again.
 */

export const RATE = 44100
/** Loudness of every piece in LUFS, which leaves its beats room, and the highest any sample may get. */
const LOUD = -16
const PEAK = 0.89

const TAU = Math.PI * 2
const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

/** Vibrations per second of a note such as "F#4". */
export function pitch(note: string): number {
  const [, letter, sharp, octave] = /^([A-G])(#?)(\d)$/.exec(note)!
  return 440 * 2 ** ((STEPS[letter] + (sharp ? 1 : 0) + 12 * (Number(octave) + 1) - 69) / 12)
}

/* ------------------------------------------------------------ building blocks */

const cents = (f: number, by: number) => f * 2 ** (by / 1200)

const sine = (f: number) => (t: number) => Math.sin(TAU * f * t)

/** A saw whose jump is rounded over two samples, which keeps it from whistling. */
function saw(f: number) {
  const step = f / RATE
  let p = 0.5
  return () => {
    p += step
    if (p >= 1) p -= 1
    if (p < step) return 2 * p - 1 + (1 - p / step) ** 2
    if (p > 1 - step) return 2 * p - 1 - (1 - (1 - p) / step) ** 2
    return 2 * p - 1
  }
}

/** Hiss that is the same every time, so a piece is always the same file. */
function hiss(seed: number) {
  let state = seed
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2 ** 31 - 1
  }
}

/** Lets low, middle or high frequencies through. */
function filter(kind: 'low' | 'band' | 'high', q: number) {
  const k = 1 / q
  let a = 0
  let b = 0
  let last = 0
  let g = 0
  return (x: number, cutoff: number) => {
    if (cutoff !== last) g = Math.tan((Math.PI * Math.min(cutoff, 18000)) / RATE)
    last = cutoff
    const v = (a + g * (x - b)) / (1 + g * (g + k))
    const low = b + g * v
    a = 2 * v - a
    b = 2 * low - b
    return kind === 'low' ? low : kind === 'band' ? v * k : x - k * v - low
  }
}

/** Up within `attack`, then dying away, faster once the note is let go at `end`. */
const struck = (attack: number, decay: number, end = Infinity, release = 0.1) => (t: number) =>
  Math.min(1, t / attack) * Math.exp(-Math.max(0, t - attack) / decay) * (t > end ? Math.exp((end - t) / release) : 1)

/* ----------------------------------------------------------------------- band */

type Sides = [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>]

interface Place {
  /** From -1, left, to 1. */
  pan?: number
  /** How much of the room is heard. */
  room?: number
  /** Makes way for the kick drum. */
  soft?: boolean
}

export class Band {
  /** Samples until the piece starts over. */
  private length: number
  private dry: Sides
  private soft: Sides
  private room: Sides
  private kicks: number[] = []
  /** What was played before is not worked out again. */
  private sounds = new Map<string, Float32Array>()

  constructor(
    private beat: number,
    seconds: number,
  ) {
    this.length = Math.round(seconds * RATE)
    const pair = (): Sides => [new Float32Array(this.length), new Float32Array(this.length)]
    this.dry = pair()
    this.soft = pair()
    this.room = pair()
  }

  /** Plays a sound of `seconds`. `make` is asked once for each `key` and returns the sample at a time. */
  private play(beat: number, key: string, seconds: number, make: () => (t: number) => number, { pan = 0, room = 0.2, soft }: Place = {}) {
    let sound = this.sounds.get(key)
    if (!sound) {
      const at = make()
      this.sounds.set(key, (sound = Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => at(i / RATE))))
    }
    const start = Math.round(beat * this.beat * RATE)
    const bus = soft ? this.soft : this.dry
    for (const side of [0, 1]) {
      const loud = Math.cos(((side ? 1 - pan : 1 + pan) * Math.PI) / 4)
      const [out, wet] = [bus[side], this.room[side]]
      for (let i = 0; i < sound.length; i++) {
        const v = sound[i] * loud
        const to = (start + i) % this.length
        out[to] += v
        wet[to] += v * room
      }
    }
  }

  /** Low notes sit left and high ones right, as on a piano. */
  private seat = (note: string) => Math.max(-0.45, Math.min(0.45, Math.log2(pitch(note) / 330) * 0.22))

  /** Electric piano: one tone bends another, less and less while it rings. */
  keys(beat: number, note: string, length: number, force: number) {
    const f = pitch(note)
    const end = length * this.beat
    const make = () => {
      const [ring, tine, bend] = [struck(0.004, 1.1, end, 0.12), struck(0.002, 0.07), sine(f)]
      const tip = sine(f * 7)
      return (t: number) =>
        force * 0.34 * ring(t) * Math.sin(TAU * f * t + (force * 3 * Math.exp(-t / 0.5) + 0.2) * bend(t)) +
        force * 0.12 * tine(t) * tip(t)
    }
    this.play(beat, `keys ${note} ${length} ${force}`, end + 0.8, make, { pan: this.seat(note), room: 0.3 })
  }

  marimba(beat: number, note: string, force: number) {
    const f = pitch(note)
    const make = () => {
      const [bar, over, tick] = [struck(0.003, 0.17), struck(0.002, 0.045), struck(0.001, 0.012)]
      const [a, b, c] = [sine(f), sine(f * 3.93), sine(f * 9.6)]
      return (t: number) => force * (0.46 * bar(t) * a(t) + 0.24 * over(t) * b(t) + 0.16 * tick(t) * c(t))
    }
    this.play(beat, `marimba ${note} ${force}`, 1.2, make, { pan: this.seat(note), room: 0.24 })
  }

  bell(beat: number, note: string, length: number, force: number) {
    const f = pitch(note)
    const ring = 0.22 + length * this.beat * 0.35
    const make = () => {
      const parts = [[1, 0.28, 1], [2.76, 0.12, 0.4], [5.4, 0.06, 0.16]].map(
        ([times, loud, share]) => [sine(f * times), loud, struck(0.002, ring * share)] as const,
      )
      return (t: number) => force * parts.reduce((sum, [tone, loud, level]) => sum + loud * level(t) * tone(t), 0)
    }
    this.play(beat, `bell ${note} ${length} ${force}`, ring * 7, make, { pan: 0.18, room: 0.5 })
  }

  /** A short string, bright when it is struck. */
  pluck(beat: number, note: string, force: number) {
    const f = pitch(note)
    const make = () => {
      const [a, b, veil, level] = [saw(cents(f, -4)), saw(cents(f, 5)), filter('low', 1.2), struck(0.003, 0.15)]
      return (t: number) => force * 0.36 * level(t) * veil(a() + b(), f * (1.8 + (1 + force * 22) * Math.exp(-t / 0.09)))
    }
    this.play(beat, `pluck ${note} ${force}`, 1, make, { pan: -this.seat(note), room: 0.34, soft: true })
  }

  /** Slow strings under everything. */
  pad(beat: number, notes: string[], length: number, force: number) {
    const end = length * this.beat
    notes.forEach((note, i) => {
      const f = pitch(note)
      const make = () => {
        const [a, b, veil] = [saw(cents(f, -9)), saw(cents(f, 7)), filter('low', 0.6)]
        const level = struck(0.45, Infinity, end - 0.1, 0.28)
        return (t: number) => force * 0.05 * level(t) * veil(a() + b(), 2000)
      }
      this.play(beat, `pad ${note} ${length} ${force}`, end + 1.8, make, { pan: i % 2 ? 0.55 : -0.55, room: 0.5, soft: true })
    })
  }

  /** Round and warm, for quiet pieces. */
  bass(beat: number, note: string, length: number, force: number) {
    const f = pitch(note)
    const end = length * this.beat
    const make = () => {
      const level = struck(0.012, 0.8, end, 0.06)
      const [a, b, c] = [sine(f), sine(f * 2), sine(f * 3)]
      // Small speakers only play what lies above the note itself.
      return (t: number) => force * 0.27 * level(t) * (a(t) + 0.45 * b(t) + 0.2 * c(t))
    }
    this.play(beat, `bass ${note} ${length} ${force}`, end + 0.4, make, { room: 0.04 })
  }

  /** A bass with an edge, for fast ones. */
  synth(beat: number, note: string, length: number, force: number) {
    const f = pitch(note)
    const end = length * this.beat
    const make = () => {
      const [a, b, edge, level] = [saw(f), sine(f), filter('low', 2.5), struck(0.006, 0.5, end, 0.03)]
      return (t: number) => force * 0.27 * level(t) * (edge(a(), 260 + force * 2400 * Math.exp(-t / 0.11)) + 0.4 * b(t))
    }
    this.play(beat, `synth ${note} ${length} ${force}`, end + 0.2, make, { room: 0.03, soft: true })
  }

  kick(beat: number, force: number) {
    this.kicks.push(beat)
    const make = () => {
      const [level, click, noise, veil] = [struck(0.002, 0.11), struck(0.001, 0.006), hiss(5), filter('low', 0.7)]
      let turn = 0
      return (t: number) => {
        turn += (47 + 103 * Math.exp(-t / 0.028)) / RATE
        return force * (0.5 * level(t) * Math.sin(TAU * turn) + 0.4 * click(t) * veil(noise(), 3200))
      }
    }
    this.play(beat, `kick ${force}`, 0.8, make, { room: 0.02 })
  }

  hat(beat: number, force: number, open = false) {
    const make = () => {
      const [level, noise, bright, soft] = [struck(0.001, open ? 0.06 : 0.016), hiss(11), filter('high', 0.7), filter('low', 0.6)]
      return (t: number) => force * 0.7 * level(t) * soft(bright(noise(), 6200), 10500)
    }
    this.play(beat, `hat ${force} ${open}`, open ? 0.4 : 0.12, make, { pan: 0.22, room: 0.06 })
  }

  shaker(beat: number, force: number) {
    const make = () => {
      const [level, noise, grains] = [struck(0.018, 0.026), hiss(17), filter('band', 0.8)]
      return (t: number) => force * 0.7 * level(t) * grains(noise(), 6200)
    }
    this.play(beat, `shaker ${force}`, 0.2, make, { pan: -0.28, room: 0.12 })
  }

  clap(beat: number, force: number) {
    const make = () => {
      const [noise, palms] = [hiss(23), filter('band', 0.9)]
      // Several hands, a hundredth of a second apart.
      const hands = [[0, 0.006], [0.011, 0.006], [0.023, 0.055]].map(([late, decay]) => [late, struck(0.001, decay)] as const)
      const level = (t: number) => hands.reduce((sum, [late, one]) => sum + (t > late ? one(t - late) : 0), 0)
      return (t: number) => force * 0.9 * level(t) * palms(noise(), 1500)
    }
    this.play(beat, `clap ${force}`, 0.45, make, { pan: 0.05, room: 0.3 })
  }

  /** Strings and synths duck under every kick, which is what makes a piece push. */
  pump() {
    const [first, ...rest] = this.kicks.map((beat) => Math.round(beat * this.beat * RATE)).toSorted((a, b) => a - b)
    const at = [first, ...rest, first + this.length]
    for (let n = 0; n < at.length - 1; n++) {
      for (let i = at[n]; i < at[n + 1]; i++) {
        const t = (i - at[n]) / RATE
        const gain = 1 - 0.7 * Math.min(1, t / 0.008) * Math.exp(-Math.max(0, t - 0.05) / 0.11)
        for (const side of this.soft) side[i % this.length] *= gain
      }
    }
  }

  /** Everything together, in its room and at the loudness all pieces share. */
  mix(): Sides {
    const sides = [0, 1].map((side) => {
      const out = echo(this.room[side], side)
      const [dry, soft] = [this.dry[side], this.soft[side]]
      for (let i = 0; i < out.length; i++) out[i] += dry[i] + soft[i]
      return out
    }) as Sides
    level(sides)
    return sides
  }
}

/** Ways through the room, in samples, there and back. No two share a rhythm. */
const WAYS = [1557, 1617, 1491, 1422, 1277, 1356, 1188, 1116]
const SPREADERS = [225, 556, 441, 341]
/** How much longer everything takes to the right ear. */
const APART = 23

/** The room, after Schroeder: delays that feed themselves, and others that blur what comes out. */
function echo(input: Float32Array, side: number): Float32Array<ArrayBuffer> {
  const ways = WAYS.map((n) => ({ line: new Float32Array(n + side * APART), at: 0, dull: 0 }))
  const spreaders = SPREADERS.map((n) => ({ line: new Float32Array(n + side * APART), at: 0 }))
  const out = new Float32Array(input.length)
  // The first time round only fills the room.
  for (let i = 0; i < input.length * 2; i++) {
    const x = input[i % input.length]
    let sum = 0
    for (const way of ways) {
      const v = way.line[way.at]
      way.dull = v * 0.65 + way.dull * 0.35
      way.line[way.at] = x + way.dull * 0.86
      way.at = (way.at + 1) % way.line.length
      sum += v
    }
    for (const spreader of spreaders) {
      const v = spreader.line[spreader.at]
      const next = sum + v * 0.5
      spreader.line[spreader.at] = next
      spreader.at = (spreader.at + 1) % spreader.line.length
      sum = v - next * 0.5
    }
    out[i % input.length] = sum * 0.14
  }
  return out
}

/** How loud ears find it, in LUFS after ITU-R BS.1770: what is very deep hardly counts, what is bright counts for more. */
export function loudness(sides: readonly Float32Array[]): number {
  let power = 0
  for (const side of sides) {
    const [deep, middle, bright] = [filter('high', 0.5), filter('band', 0.707), filter('high', 0.707)]
    for (const v of side) {
      const heard = deep(v, 38)
      power += (heard + 0.259 * middle(heard, 1682) + 0.585 * bright(heard, 1682)) ** 2
    }
  }
  return 10 * Math.log10(power / sides[0].length) - 0.691
}

/** Brings a piece to its loudness and rounds off the few peaks that stick out. */
function level(sides: Sides) {
  const gain = 10 ** ((LOUD - loudness(sides)) / 20)
  const knee = PEAK * 0.7
  for (const side of sides) {
    for (let i = 0; i < side.length; i++) {
      const v = side[i] * gain
      const over = Math.abs(v) - knee
      side[i] = over > 0 ? Math.sign(v) * (knee + (PEAK - knee) * Math.tanh(over / (PEAK - knee))) : v
    }
  }
}

/** Plays a piece from start to end, left and right. */
export function perform(song: Song): Sides {
  const band = new Band(60 / song.tempo, secondsIn(song))
  song.play(band)
  return band.mix()
}
