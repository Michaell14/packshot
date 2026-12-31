import {
  type Asset,
  type Film,
  type Project,
  type ScreenSettings,
  type Shot,
  returning,
  screenTiming,
  segments,
  sourceTime,
} from '@packshot/core'
import { RATE, type SoundReader, type Stereo, silence } from './sound-reader'

/**
 * The sound of recordings on screens, in step with their pictures. The editor
 * and the exports play the same samples. A recording that runs faster or slower
 * keeps its pitch: pieces of it are left out or repeated where they fit best.
 */

/** Length of one piece, and of the blend between two that do not follow each other. */
const HOP = 960
/** How far the sound may run ahead of the picture or behind before it is put back in step. */
const SLACK = 480
/** Samples of the blend on either side of a cut, too short to hear and long enough not to click. */
const EDGE = 128
/** Samples handed out at a time. */
const PIECE = 25 * HOP

/** Seconds a recording may be off at the seam of a loop and still count as running on. The ear takes it for one. */
const CLOSE = 0.03

/** One recording that can be heard, and when. All times are samples on the timeline. */
export interface Recording {
  asset: Asset
  from: number
  to: number
  /** Second of the file that is on screen, or null while the picture stands still. */
  at(sample: number): number | null
  gain(sample: number): number
}

const sounding = (screen: ScreenSettings | undefined) => (screen?.sound && screen.assetId ? screen : null)

/** Samples in which a recording comes or goes. Two that blend are as loud together as each of them is alone. */
interface Slope {
  from: number
  to: number
  blend: boolean
}

/** A recording in one shot. */
interface Part extends Pick<Recording, 'asset' | 'at'> {
  comes: Slope
  goes: Slope
  /** Second of the file from which it starts over at its end, or null when it stops there. */
  round: number | null
}

/** Every recording of a project whose sound is on. The same one on several devices is heard once. */
export function recordings({ shots, assets, loop }: Film & Pick<Project, 'assets'>): Recording[] {
  const all = segments(shots)
  const lead = returning({ shots, loop })
  const film = all.map(({ shot, start, end }, i) => {
    const slopes = slopesOf(start, end, all[i - 1]?.end, all[i + 1]?.start ?? (lead ? end - lead : undefined))
    const heard = new Map<string, Part>()
    for (const device of shot.devices.filter((d) => d.visible)) {
      for (const slot of ['screen', 'screen2'] as const) {
        const screen = sounding(device[slot])
        const asset = screen && assets.find((a) => a.id === screen.assetId && a.kind === 'video')
        if (!screen || !asset || asset.sound === false) continue
        const path = `devices.${device.id}.${slot}`
        const { videoStart, videoLoopStart, videoLoop, videoSpeed } = screen
        const keys = [shot.tracks[`${path}.videoStart`], shot.tracks[`${path}.videoSpeed`]]
        const same = [asset.id, videoStart, videoLoopStart, videoLoop, videoSpeed, ...keys]
        const { start: first } = screenTiming(shot, path, screen, 0)
        const round = videoLoop ? (first < asset.duration ? first : 0) : null
        heard.set(JSON.stringify(same), { asset, at: course(shot, path, screen, asset.duration, start), round, ...slopes })
      }
    }
    return [...heard.values()]
  })
  const parts = loop && film.length ? goingRound(film, samples(all.at(-1)!.end), samples(lead)) : film.flat()
  return parts.map(({ asset, at, comes, goes }) => {
    return { asset, at, from: comes.from, to: goes.to, gain: (n) => up(comes, n) * down(goes, n) }
  })
}

/** Follows the picture through trims, loops and changes of speed. */
function course(shot: Shot, path: string, screen: ScreenSettings, duration: number, start: number) {
  const first = Math.round(start * RATE)
  return (sample: number) => {
    const timing = screenTiming(shot, path, screen, (sample - first) / RATE)
    const at = timing.start + timing.played
    return at < 0 || (!timing.loop && at >= duration) ? null : sourceTime(timing, duration)
  }
}

const samples = (t: number) => Math.round(t * RATE)
const through = ({ from, to }: Slope, n: number) => (n >= to ? 1 : Math.max(0, (n - from) / (to - from)))
const up = (slope: Slope, n: number) => (slope.blend ? Math.sin((Math.PI / 2) * through(slope, n)) : through(slope, n))
const down = (slope: Slope, n: number) => (slope.blend ? Math.cos((Math.PI / 2) * through(slope, n)) : 1 - through(slope, n))

/**
 * Shots that blend into each other sound that way too. `before` is where the
 * shot in front of this one ends, and `after` where the next one starts. At a
 * cut each reaches a little into the other, so a recording that runs on does.
 */
function slopesOf(start: number, end: number, before?: number, after?: number): Pick<Part, 'comes' | 'goes'> {
  const [a, b] = [samples(start), samples(before ?? start)]
  const [c, d] = [samples(after ?? end), samples(end)]
  const from = before === undefined ? a : a - EDGE
  const to = after === undefined ? d : d + EDGE
  return {
    comes: b > a ? { from: a, to: b, blend: true } : { from, to: from + 2 * EDGE, blend: false },
    goes: d > c ? { from: c, to: d, blend: true } : { from: to - 2 * EDGE, to, blend: false },
  }
}

/**
 * The end of a film that loops turns into its beginning, `lead` samples long when the shots blend. While the last shot
 * goes, what comes in is the sound right before the first moment of the film, as far as the file has any, and the
 * beginning goes on from there. A recording that ends up where it began just runs on.
 */
function goingRound(film: Part[][], end: number, lead: number): Part[] {
  const [first, last] = [film[0], film.at(-1)!]
  const leads: Part[] = []
  for (const part of first) {
    const { asset, at, round } = part
    const start = at(0)
    if (start === null) continue
    const same = last.find((l) => l.asset === asset && meets(l.at(end), start, round, asset.duration))
    const length = same ? HOP : Math.max(lead, 2 * EDGE)
    const before = (n: number) => {
      const t = start + (n - end) / RATE
      if (same && round !== null && t < round) return t - round + asset.duration
      return t < 0 ? null : t
    }
    if (before(end - 1) === null) continue
    const seam = { from: end - length, to: end, blend: !same && lead > 0 }
    leads.push({ asset, at: before, round, comes: seam, goes: { from: end, to: end, blend: false } })
    part.comes = { from: 0, to: 0, blend: false }
    if (same) same.goes = seam
  }
  return [...film.flat(), ...leads]
}

/** Whether a recording that is at `at` goes on from `start`, straight away or because it starts over there. */
function meets(at: number | null, start: number, round: number | null, duration: number) {
  if (at === null) return false
  const off = Math.abs(at - start)
  return off < CLOSE || (round !== null && Math.abs(duration - round - off) < CLOSE)
}

/** Reads one recording from start to end, in pieces that follow the picture. */
class Voice {
  private piece: Stereo = silence(0)
  /** Samples of `piece` that were handed out. */
  private used = 0
  /** Where the file would go on if nothing but this happened, and where the picture was last. */
  private next: number | null = null
  private last = 0

  constructor(
    private recording: Recording,
    private reader: SoundReader,
  ) {}

  /** Adds what is heard from sample `from` on. Calls have to follow each other. */
  async mix(out: Stereo, from: number) {
    const { recording } = this
    const end = Math.min(from + out[0].length, recording.to)
    for (let n = Math.max(from, recording.from); n < end; ) {
      if (this.used === this.piece[0].length) {
        this.piece = await this.pull(n)
        this.used = 0
      }
      const count = Math.min(end - n, this.piece[0].length - this.used)
      for (let i = 0; i < count; i++) {
        const gain = recording.gain(n + i)
        for (const c of [0, 1]) out[c][n - from + i] += this.piece[c][this.used + i] * gain
      }
      this.used += count
      n += count
    }
  }

  /** Samples until the picture starts to move, no more than a piece. */
  private pause(n: number): number {
    if (this.recording.at(n + HOP) === null) return HOP
    let [still, moving] = [0, HOP]
    while (moving - still > 1) {
      const middle = (still + moving) >> 1
      if (this.recording.at(n + middle) === null) still = middle
      else moving = middle
    }
    return moving
  }

  private async pull(n: number): Promise<Stereo> {
    const { next, last, reader } = this
    const at = this.recording.at(n)
    const wanted = at === null ? null : Math.round(at * RATE)
    this.last = wanted ?? 0
    if (wanted === null) {
      this.next = null
      return next === null ? silence(this.pause(n)) : ramp(await reader.read(next, HOP), -1)
    }
    if (next === null) {
      this.next = wanted + HOP
      const piece = await reader.read(wanted, HOP)
      // At its very beginning a recording fades in by itself.
      return n === this.recording.from ? piece : ramp(piece, 1)
    }
    const onward = await reader.read(next, HOP)
    if (Math.abs(wanted - next) <= SLACK) {
      this.next = next + HOP
      return onward
    }
    // A loop starts over exactly where it should. Speed has some play, so the waves can meet.
    const jump = wanted < last || wanted - last > 9 * HOP
    const start = jump ? wanted : wanted - SLACK
    const around = await reader.read(start, HOP + (jump ? 0 : 2 * SLACK))
    const shift = jump ? 0 : likeness(onward, around)
    this.next = start + shift + HOP
    return onward.map((old, c) =>
      old.map((v, i) => {
        const k = (i + 0.5) / HOP
        return v * (1 - k) + around[c][shift + i] * k
      }),
    ) as Stereo
  }
}

/** Fades the beginning in, or all of it out. */
function ramp(piece: Stereo, direction: 1 | -1): Stereo {
  for (const data of piece) {
    for (let i = 0; i < (direction > 0 ? EDGE : HOP); i++) data[i] *= direction > 0 ? i / EDGE : 1 - i / HOP
  }
  return piece
}

/** Offset at which `around` looks most like `piece`, so a blend of both neither cancels out nor stutters. */
function likeness(piece: Stereo, around: Stereo): number {
  const mono = (s: Stereo) => s[0].map((v, i) => v + s[1][i])
  const [a, b] = [mono(piece), mono(around)]
  const score = (shift: number, step: number) => {
    let sum = 0
    let energy = 1e-9
    for (let i = 0; i < HOP; i += step) {
      sum += a[i] * b[shift + i]
      energy += b[shift + i] ** 2
    }
    return sum / Math.sqrt(energy)
  }
  const best = (from: number, to: number, every: number, step: number) => {
    let [at, top] = [from, Number.NEGATIVE_INFINITY]
    for (let shift = Math.max(0, from); shift <= Math.min(2 * SLACK, to); shift += every) {
      const s = score(shift, step)
      if (s > top) [at, top] = [shift, s]
    }
    return at
  }
  const rough = best(0, 2 * SLACK, 8, 8)
  return best(rough - 8, rough + 8, 1, 2)
}

/** The sound of all recordings from sample `from` to `to`, piece by piece. Pieces nothing sounds in are left out. */
export async function* mixRecordings(
  project: Film & Pick<Project, 'assets'>,
  open: (asset: Asset) => Promise<SoundReader | null>,
  from: number,
  to: number,
): AsyncGenerator<{ at: number; sound: Stereo }> {
  const voices = new Map<Recording, Voice | null>()
  const list = recordings(project)
  for (let at = from; at < to; at += PIECE) {
    const sound = silence(Math.min(PIECE, to - at))
    let heard = false
    for (const r of list) {
      if (r.from >= at + PIECE || r.to <= at) continue
      if (!voices.has(r)) {
        const reader = await open(r.asset)
        voices.set(r, reader && new Voice(r, reader))
      }
      const voice = voices.get(r)
      await voice?.mix(sound, at)
      heard ||= !!voice
    }
    if (heard) yield { at, sound }
  }
}

/** A fade of music up to here only keeps the speaker from clicking, see `musicFades`. */
const CLICK = 0.02

/**
 * Seconds at the end of a film that loops in which its music blends into what comes before its first moment, so it runs
 * on from there without the small dip of two fades. 0 when it comes to an end like other music.
 */
export const musicSeam = ({ loop }: Pick<Project, 'loop'>, fadeIn: number, fadeOut: number) =>
  loop && fadeIn <= CLICK && fadeOut <= CLICK ? fadeOut : 0

/** Whether a project makes any sound. */
export const makesSound = (project: Project) =>
  project.assets.some((a) => a.id === project.soundtrack?.assetId) || recordings(project).length > 0

/** Puts a piece of sound into a buffer the browser can play. */
export function toBuffer([left, right]: Stereo): AudioBuffer {
  const buffer = new AudioBuffer({ length: left.length, numberOfChannels: 2, sampleRate: RATE })
  buffer.copyToChannel(left, 0)
  buffer.copyToChannel(right, 1)
  return buffer
}

/**
 * Where recordings and music meet. Together they can be louder than a file can
 * hold, so the loudest moments are rounded off. Everything else passes as it is.
 */
export function createBus(ctx: BaseAudioContext): { input: AudioNode; output: AudioNode } {
  const input = new GainNode(ctx, { gain: 1 / HEADROOM })
  const output = new WaveShaperNode(ctx, { curve: SOFT })
  input.connect(output)
  return { input, output }
}
const HEADROOM = 4
const KNEE = 0.85
const SOFT = Float32Array.from({ length: 8193 }, (_, i) => {
  const x = (i / 4096 - 1) * HEADROOM
  const loud = Math.abs(x)
  return loud <= KNEE ? x : Math.sign(x) * (KNEE + (1 - KNEE) * Math.tanh((loud - KNEE) / (1 - KNEE)))
})
