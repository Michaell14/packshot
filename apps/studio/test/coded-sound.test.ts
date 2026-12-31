import { beforeAll, describe, expect, it, vi } from 'vitest'
import { around, encodeSound, layOut } from '@/engine/export/coded-sound'
import { setLength, withLength } from '@/engine/export/webm'
import { RATE } from '@/engine/media/sound-reader'

/** An encoder with blocks of 20 ms that comes 312 samples late, like Opus. A packet holds the samples that come out. */
const DELAY = 312
const BLOCK = 960

interface Packet {
  timestamp: number
  duration: number
  data: number[]
  clone(change: Partial<Packet>): Packet
}
const packet = (p: Omit<Packet, 'clone'>): Packet => ({ ...p, clone: (change) => packet({ ...p, ...change }) })

vi.mock('@/engine/export/writing', () => {
  const header = Uint8Array.from({ length: 19 }, (_, i) => i)
  class AudioBufferSource {
    private samples: number[] = Array(DELAY).fill(0)
    private sent = 0
    constructor(private options: { onEncodedPacket(p: Packet, meta: unknown): void }) {}
    async add(buffer: AudioBuffer) {
      this.samples.push(...buffer.getChannelData(0))
      for (; this.samples.length >= (this.sent + 1) * BLOCK; this.sent++) this.send()
    }
    send() {
      const data = this.samples.slice(this.sent * BLOCK, (this.sent + 1) * BLOCK)
      const meta = { decoderConfig: { codec: 'opus', description: header } }
      this.options.onEncodedPacket(packet({ timestamp: (this.sent * BLOCK - DELAY) / RATE, duration: BLOCK / RATE, data }), meta)
    }
  }
  class Output {
    source?: AudioBufferSource
    addAudioTrack(source: AudioBufferSource) {
      this.source = source
    }
    async start() {}
    async finalize() {
      this.source?.send()
    }
    async cancel() {}
  }
  return { AudioBufferSource, Output, Quality: class {}, NullTarget: class {}, Mp4OutputFormat: class {} }
})

beforeAll(() => {
  class Sound {
    numberOfChannels: number
    sampleRate: number
    length: number
    private data: Float32Array[]
    constructor({ length, numberOfChannels, sampleRate }: AudioBufferOptions) {
      this.numberOfChannels = numberOfChannels!
      this.sampleRate = sampleRate
      this.length = length
      this.data = Array.from({ length: numberOfChannels! }, () => new Float32Array(length))
    }
    getChannelData = (c: number) => this.data[c]
    copyToChannel = (from: Float32Array, c: number, at = 0) => this.data[c].set(from, at)
  }
  vi.stubGlobal('AudioBuffer', Sound)
})

/** Sample `i` is `i + 1`, so silence stands out. */
function counting(length: number): AudioBuffer {
  const mix = new AudioBuffer({ length, numberOfChannels: 2, sampleRate: RATE })
  for (const c of [0, 1]) mix.copyToChannel(Float32Array.from({ length }, (_, i) => i + 1), c)
  return mix
}

describe('the sound in a file', () => {
  it.each([
    [96000, 312, 960],
    [94000, 312, 960],
    [97600, 312, 960],
    [96000, 1024, 1024],
    [96000, 2112, 1024],
    [500, 312, 960],
    [96000, 0, 960],
  ])('of %i samples ends with the picture, %i samples late in blocks of %i', (length, delay, block) => {
    const { lead, count } = layOut(length, delay, block)
    // One sample earlier where a block would begin with the film.
    expect(count * block - delay - lead).toBe(length % block ? length : length - 1)
    expect((delay + lead) % block).not.toBe(0)
    expect(lead).toBeLessThanOrEqual(block)
  })

  it('has the film itself around one that loops, and silence around any other', () => {
    const all = (loops: boolean) => [...around(counting(100), -30, 150, loops)].flatMap((p) => [...p.getChannelData(1)])
    expect(all(true)).toEqual(Array.from({ length: 180 }, (_, i) => ((i + 70) % 100) + 1))
    expect(all(false)).toEqual(Array.from({ length: 180 }, (_, i) => (i < 30 || i >= 130 ? 0 : i - 29)))
  })

  it.each([
    ['webm', 94000],
    ['mp4', 94000],
    ['mp4', 96000],
  ] as const)('is in place to the sample in a %s of %i samples', async (format, length) => {
    const { packets, meta } = await encodeSound(counting(length), { codec: 'opus', format, loops: true })
    const last = packets.at(-1)!
    expect(Math.round((last.timestamp + last.duration) * RATE)).toBe(length % BLOCK ? length : length - 1)
    for (const { timestamp, data } of packets as unknown as Packet[]) {
      const at = Math.round(timestamp * RATE)
      for (const i of [0, 500, BLOCK - 1]) if (at + i >= 0) expect(data[i]).toBe(at + i + 1)
    }
    const skip = new DataView((meta.decoderConfig!.description as Uint8Array).buffer).getUint16(10, true)
    expect(skip).toBe(format === 'webm' ? Math.round(-packets[0].timestamp * RATE) : 0)
  })

  it('stops when told to', async () => {
    const stop = AbortSignal.abort()
    await expect(encodeSound(counting(96000), { codec: 'opus', format: 'mp4', loops: false }, stop)).rejects.toThrow()
  })
})

describe('the length of a WebM file', () => {
  const file = () => {
    const bytes = new Uint8Array(64)
    bytes.set([0x44, 0x89, 0x88], 20)
    return bytes
  }
  const lengthOf = (bytes: Uint8Array) => new DataView(bytes.buffer).getFloat64(23)

  it('is that of the picture', () => {
    const bytes = file()
    setLength(bytes, 2)
    expect(lengthOf(bytes)).toBe(2000)
    const other = new Uint8Array(64)
    setLength(other, 2)
    expect(other.every((v) => v === 0)).toBe(true)
  })

  it('is put right on disk as well, after everything else', async () => {
    const disk = new Uint8Array(200)
    let state = 'open'
    const stream = {
      async write({ position, data }: { position: number; data: Uint8Array }) {
        disk.set(data, position)
      },
      async close() {
        state = 'closed'
      },
      async abort() {
        state = 'gone'
      },
    } as unknown as FileSystemWritableFileStream
    const writer = withLength(stream, 7.5).getWriter()
    await writer.write({ type: 'write', position: 0, data: file() })
    await writer.write({ type: 'write', position: 64, data: Uint8Array.of(0x44, 0x89, 0x88, 1) })
    // Whoever writes a file goes back to its head at the end.
    await writer.write({ type: 'write', position: 23, data: new Uint8Array(8) })
    await writer.close()
    expect(lengthOf(disk)).toBe(7500)
    expect([...disk.subarray(64, 68)]).toEqual([0x44, 0x89, 0x88, 1])
    expect(state).toBe('closed')
    await withLength(stream, 1).getWriter().abort()
    expect(state).toBe('gone')
  })
})
