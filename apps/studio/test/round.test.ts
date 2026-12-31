import { createProject } from '@packshot/core'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RATE, type SoundReader, silence } from '@/engine/media/sound-reader'

/**
 * The hand-over from one round of a loop to the next in the editor. The sound card is one that only writes down what it
 * is asked to play.
 */

interface Played {
  at: number
  offset: number
  buffer: { duration: number; length: number }
  stopped: number
}
let clock = 0
const played: Played[] = []
const volume = () => ({ setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} })
class Node {
  gain = volume()
  connect<T>(to: T) {
    return to
  }
  disconnect() {}
}
class Source extends Node {
  private mine: Played
  constructor(_: unknown, { buffer }: { buffer: Played['buffer'] }) {
    super()
    this.mine = { at: 0, offset: 0, buffer, stopped: Number.POSITIVE_INFINITY }
  }
  start(at: number, offset = 0) {
    played.push(Object.assign(this.mine, { at, offset }))
  }
  stop(at: number) {
    this.mine.stopped = at
  }
}
class Card {
  state = 'suspended'
  baseLatency = 0.01
  destination = new Node()
  get currentTime() {
    return clock
  }
  async resume() {
    this.state = 'running'
  }
}
class Sound {
  length: number
  duration: number
  constructor({ length }: { length: number }) {
    this.length = length
    this.duration = length / RATE
  }
  copyToChannel() {}
}

let draw = () => {}
vi.stubGlobal('location', { origin: 'http://localhost' })
vi.stubGlobal('matchMedia', () => ({ matches: false }))
vi.stubGlobal('window', { addEventListener: () => {} })
vi.stubGlobal('document', { documentElement: { addEventListener: () => {} }, addEventListener: () => {} })
vi.stubGlobal('requestAnimationFrame', (next: () => void) => {
  draw = next
  return 1
})
vi.stubGlobal('cancelAnimationFrame', () => {})
vi.stubGlobal('AudioContext', Card)
vi.stubGlobal('GainNode', Node)
vi.stubGlobal('WaveShaperNode', Node)
vi.stubGlobal('AudioBufferSourceNode', Source)
vi.stubGlobal('AudioBuffer', Sound)

const song = new Sound({ length: 3 * RATE }) as unknown as AudioBuffer
vi.mock('@/editor/timeline/audio', () => ({ decoded: () => song, loadAudio: async () => song }))
const reader = { read: async (_: number, length: number) => silence(length) } as unknown as SoundReader
vi.mock('@/lib/sound', () => ({ library: { open: async () => reader, keep: () => {} } }))

const { useEditor } = await import('@/store/store')
await import('@/editor/playback')

const settled = () => new Promise((ok) => setTimeout(ok, 0))
/** Frames of a screen until so many seconds have passed. */
async function pass(seconds: number) {
  for (const end = clock + seconds; clock < end; clock += 0.02) {
    draw()
    await settled()
  }
}
const media = { bytes: 1, width: 9, height: 16, src: 'samples/x' }
const recording = { ...media, id: 'rec', kind: 'video' as const, name: 'rec', mime: 'video/mp4', duration: 9, sound: true }
const music = { ...media, id: 'song', kind: 'audio' as const, name: 'song', mime: 'audio/wav', duration: 3 }

beforeEach(() => {
  const base = createProject({ shots: [{ duration: 3 }], soundtrack: { assetId: 'song', fadeOut: null }, loop: { type: 'fade', duration: 0.5 } } as never)
  const [shot] = base.shots
  const [device] = shot.devices
  const screen = { ...device.screen, assetId: 'rec', sound: true, videoStart: 1 }
  const project = { ...base, assets: [recording, music], shots: [{ ...shot, devices: [{ ...device, screen }] }] }
  useEditor.getState().replace(project)
})

describe('the sound of the next round', () => {
  it('is set up before this one ends, and begins on the sample', async () => {
    useEditor.getState().setPlaying(true)
    await pass(0.1)
    const songs = () => played.filter((p) => p.buffer === (song as unknown as Played['buffer']))
    const recordings = () => played.filter((p) => p.buffer !== (song as unknown as Played['buffer']))
    const [first] = songs()
    // The card plays 10 ms late, so it was asked for what the film shows by then.
    const zero = first.at - first.offset
    await pass(2.7)
    const [, second] = songs()
    expect(songs()).toHaveLength(2)
    expect(clock).toBeLessThan(zero + 3)
    // It comes in with the last 20 ms of the song, which is what leads into its beginning.
    expect(second.at).toBeCloseTo(zero + 3 - 0.02, 6)
    expect(second.offset).toBeCloseTo(3 - 0.02, 6)
    expect(first.stopped).toBeCloseTo(zero + 3, 6)
    expect(recordings().some((p) => Math.abs(p.at - zero - 3) < 1e-6 && !p.offset)).toBe(true)

    // And once it has begun nothing is started over.
    const asked = songs().length
    await pass(1)
    expect(useEditor.getState().time).toBeLessThan(1)
    expect(songs()).toHaveLength(asked)
    expect(second.stopped).toBe(Number.POSITIVE_INFINITY)
    useEditor.getState().setPlaying(false)
  })

  it('falls silent with the rest when somebody stops the film', async () => {
    played.length = 0
    useEditor.getState().setTime(0)
    useEditor.getState().setPlaying(true)
    await pass(2.8)
    const waiting = played.filter((p) => p.buffer === (song as unknown as Played['buffer'])).at(-1)!
    expect(waiting.at).toBeGreaterThan(clock)
    useEditor.getState().setPlaying(false)
    expect(waiting.stopped).toBeLessThan(waiting.at + 0.1)
  })
})
