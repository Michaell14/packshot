import type { Beat, Soundtrack } from './schema'

/** The beats of the music, for cuts and moves that fall on them. */

export interface Pulse {
  /** Second of the film. */
  t: number
  /** Begins a bar. */
  strong: boolean
}

const NEAR = 1e-6

/** Beats while the film runs. `length` is that of the music's file, which starts over from its trim. */
export function pulses({ beat, trim, loop }: Pick<Soundtrack, 'beat' | 'trim' | 'loop'>, length: number, total: number): Pulse[] {
  if (!beat) return []
  const step = 60 / beat.tempo
  const round = length - trim
  const found: Pulse[] = []
  if (round < step) return found
  for (let begun = 0; begun < total; begun += round) {
    for (let n = Math.ceil((trim - beat.at) / step - NEAR); ; n++) {
      const t = begun + beat.at + n * step - trim
      if (t >= begun + round - NEAR || t > total) break
      found.push({ t: Math.max(0, t), strong: ((n % beat.bar) + beat.bar) % beat.bar === 0 })
    }
    if (!loop) break
  }
  return found
}

/** How far a beat may be from where it was tapped, in seconds, and how much the tempo may be off. */
const LATE = 0.12
const OFF = 0.02
/** Taps it takes to know a tempo. */
export const TAPS = 4

/**
 * The beat somebody tapped along to, in one run or in several, because a short film starts over with its music. A hand
 * is never quite on time, so the taps only say about where it is: `peaks` is how loud the file is, `perSecond` times a
 * second, and the beat goes to where sounds begin. The first tap counts as the first beat of a bar.
 */
export function tapped(runs: readonly (readonly number[])[], peaks: ArrayLike<number> = [], perSecond = 100): Beat | null {
  const count = runs.reduce((n, taps) => n + taps.length, 0)
  if (count < TAPS) return null
  // Lines of one slope through all of them, which one late tap does not bend much.
  const middles = runs.map((taps) => [(taps.length - 1) / 2, taps.reduce((a, b) => a + b, 0) / taps.length])
  let [rises, spread] = [0, 0]
  runs.forEach((taps, r) =>
    taps.forEach((t, i) => {
      rises += (i - middles[r][0]) * (t - middles[r][1])
      spread += (i - middles[r][0]) ** 2
    }),
  )
  const step = rises / spread
  if (!(step > 0.2 && step < 3)) return null
  // Where each run says the first beat is, give or take whole beats.
  const [begun] = middles.map(([mi, mt]) => mt - mi * step)
  const first = middles.reduce((sum, [mi, mt], r) => {
    const off = mt - mi * step - begun
    return sum + ((off - Math.round(off / step) * step) * runs[r].length) / count
  }, begun)
  const mi = middles[0][0]

  const rise = (t: number) => {
    const i = Math.round(t * perSecond)
    return Math.max(0, (peaks[i + 1] ?? 0) - (peaks[i - 1] ?? 0))
  }
  let best = { step, first, score: 0 }
  const beats = peaks.length ? Math.floor((peaks.length / perSecond - first) / step) : 0
  for (let k = -20; k <= 20; k++) {
    const s = step * (1 + (k / 20) * OFF)
    for (let d = -LATE; d <= LATE; d += 1 / perSecond) {
      // Around the middle of the taps, so that another tempo does not move the first beat away.
      const f = first + mi * (step - s) + d
      let score = 0
      for (let i = 0; i < beats; i++) score += rise(f + i * s)
      if (score > best.score * 1.0001) best = { step: s, first: f, score }
    }
  }
  const round = (v: number, by: number) => Math.round(v * by) / by
  const tempo = 60 / best.step
  // Most music has a whole number of beats in a minute.
  const whole = Math.abs(tempo - Math.round(tempo)) < 0.35 ? Math.round(tempo) : round(tempo, 100)
  return { tempo: whole, at: round(best.first, 1000), bar: 4 }
}
