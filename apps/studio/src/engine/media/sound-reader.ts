import type { Asset } from '@packshot/core'
import type { AudioBufferSink, Input } from 'mediabunny'

/** Samples per second of everything Packshot mixes. */
export const RATE = 48000

export type Stereo = [left: Float32Array<ArrayBuffer>, right: Float32Array<ArrayBuffer>]

export const silence = (length: number): Stereo => [new Float32Array(length), new Float32Array(length)]

/** Whether a recording has sound. Undefined when it cannot be told from here. */
export async function hasSound(blob: Blob): Promise<boolean | undefined> {
  const { ALL_FORMATS, BlobSource, Input } = await import('./reading')
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) })
  try {
    return !!(await input.getPrimaryAudioTrack())
  } catch {
    return undefined
  } finally {
    input.dispose()
  }
}

/** Seconds decoded ahead of a chunk. Lossy codecs need what came before to get the first samples right. */
const RUN_UP = 0.1
/** Seconds of sound kept decoded. */
const KEEP = 60

/** The sound of a file: any part of it, at `RATE` and in stereo. Decodes a second at a time. */
export class SoundReader {
  private chunks = new Map<number, Promise<Stereo>>()

  private constructor(
    private decode: (from: number, length: number) => Promise<Stereo>,
    readonly dispose: () => void,
  ) {}

  /** Resolves to null when the file has no sound, and fails when this browser cannot decode it. */
  static async open(blob: Blob): Promise<SoundReader | null> {
    const { ALL_FORMATS, AudioBufferSink, BlobSource, Input } = await import('./reading')
    const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) })
    try {
      const track = await input.getPrimaryAudioTrack()
      if (!track) {
        input.dispose()
        return null
      }
      if (await track.canDecode()) return SoundReader.streaming(input, new AudioBufferSink(track), await track.getCodec())
    } catch {
      /* Not a container this library reads. The browser may still know it. */
    }
    input.dispose()
    return SoundReader.whole(blob)
  }

  private static streaming(input: Input, sink: AudioBufferSink, codec: string | null) {
    const decode = async (from: number, length: number) => {
      const out = silence(length)
      let native: Native | null = null
      const [start, end] = [from / RATE, (from + length) / RATE]
      for await (const { buffer, timestamp } of sink.buffers(Math.max(0, start - RUN_UP), end + 0.01)) {
        native ??= new Native(buffer.sampleRate, start - 0.01, end + 0.01)
        native.write(stereo(buffer, codec), timestamp)
      }
      native?.resample(from, out)
      return out
    }
    return new SoundReader(decode, () => input.dispose())
  }

  /** For browsers that cannot decode sound piece by piece. */
  private static async whole(blob: Blob): Promise<SoundReader> {
    const all = stereo(await new OfflineAudioContext(2, 1, RATE).decodeAudioData(await blob.arrayBuffer()))
    const decode = async (from: number, length: number) => {
      const out = silence(length)
      out.forEach((to, c) => to.set(all[c].subarray(from, from + length)))
      return out
    }
    return new SoundReader(decode, () => {})
  }

  /** `length` samples from sample `from`. Silence before the beginning and after the end. */
  async read(from: number, length: number): Promise<Stereo> {
    const out = silence(length)
    const last = Math.floor((from + length - 1) / RATE)
    for (let i = Math.max(0, Math.floor(from / RATE)); i <= last; i++) {
      const chunk = await this.chunk(i)
      const at = i * RATE - from
      const [a, b] = [Math.max(0, -at), Math.min(RATE, length - at)]
      if (b > a) for (const c of [0, 1]) out[c].set(chunk[c].subarray(a, b), at + a)
    }
    return out
  }

  private chunk(i: number): Promise<Stereo> {
    let chunk = this.chunks.get(i)
    if (!chunk) {
      chunk = this.decode(i * RATE, RATE)
      this.chunks.set(i, chunk)
      chunk.catch(() => this.chunks.delete(i))
      for (const old of this.chunks.keys()) if (this.chunks.size > KEEP) this.chunks.delete(old)
    }
    return chunk
  }
}

/** Readers of the sound in recordings, each opened once. */
export class SoundLibrary {
  private readers = new Map<string, Promise<SoundReader | null>>()

  constructor(private resolve: (asset: Asset) => Promise<Blob | string>) {}

  open(asset: Asset): Promise<SoundReader | null> {
    let reader = this.readers.get(asset.id)
    if (!reader) {
      reader = this.resolve(asset)
        .then((source) => (typeof source === 'string' ? fetch(source).then((r) => r.blob()) : source))
        .then(SoundReader.open)
      this.readers.set(asset.id, reader)
      // A file that is missing now may turn up later.
      reader.catch(() => this.readers.delete(asset.id))
    }
    return reader
  }

  /** Lets go of every recording but these. */
  keep(ids: ReadonlySet<string>) {
    for (const [id, reader] of this.readers) {
      if (ids.has(id)) continue
      this.readers.delete(id)
      reader.then((r) => r?.dispose()).catch(() => {})
    }
  }
}

/**
 * The channels each side gets besides its own. Files begin with left and right, then comes the centre, where the voices
 * are, then the bass, and what is behind comes last. Four are two in front and two behind.
 */
const SIDES: Record<number, [left: number[], right: number[]]> = {
  1: [[], []],
  2: [[], []],
  3: [[2], [2]],
  4: [[2], [3]],
  5: [[2, 3], [2, 4]],
  6: [[2, 4], [2, 5]],
}
/** Four channels in AAC are left, right, centre and one behind. */
const AAC_FOUR: (typeof SIDES)[number] = [[2, 3], [2, 3]]

/** Left and right of a buffer with any number of channels. */
export function stereo(buffer: Pick<AudioBuffer, 'numberOfChannels' | 'getChannelData'>, codec?: string | null): Float32Array[] {
  const n = buffer.numberOfChannels
  const sides = n === 4 && codec === 'aac' ? AAC_FOUR : SIDES[Math.min(6, n)]
  return sides.map((others, side) => {
    const front = buffer.getChannelData(Math.min(side, n - 1))
    if (!others.length) return front
    const more = others.map((c) => buffer.getChannelData(c))
    return front.map((v, i) => v + 0.707 * more.reduce((sum, data) => sum + data[i], 0))
  })
}

/** A stretch of decoded sound at the rate of its file. */
class Native {
  private from: number
  private data: Stereo

  constructor(
    private rate: number,
    start: number,
    end: number,
  ) {
    // Room for the widest filter on either side.
    this.from = Math.floor(start * rate) - TAPS * 8
    this.data = silence(Math.ceil(end * rate) + TAPS * 8 - this.from)
  }

  write(sound: Float32Array[], timestamp: number) {
    const at = Math.round(timestamp * this.rate) - this.from
    const skip = Math.max(0, -at)
    const count = Math.min(sound[0].length - skip, this.data[0].length - at - skip)
    if (count > 0) sound.forEach((from, c) => this.data[c].set(from.subarray(skip, skip + count), at + skip))
  }

  /** Writes the samples at `RATE` that follow sample `from` of the file. */
  resample(from: number, out: Stereo) {
    const step = divisor(this.rate, RATE)
    const [num, den] = [this.rate / step, RATE / step]
    const cutoff = Math.min(1, RATE / this.rate)
    const half = Math.ceil(TAPS / cutoff)
    const kernels = new Map<number, Float32Array>()
    for (let i = 0; i < out[0].length; i++) {
      const n = (from + i) * num
      const phase = n % den
      const base = (n - phase) / den - this.from
      if (!phase && cutoff === 1) {
        out.forEach((to, c) => (to[i] = this.data[c][base]))
        continue
      }
      let kernel = kernels.get(phase)
      if (!kernel) kernels.set(phase, (kernel = sinc(phase / den, half, cutoff)))
      for (const c of [0, 1]) {
        const data = this.data[c]
        let sum = 0
        for (let k = 0; k < kernel.length; k++) sum += kernel[k] * data[base - half + 1 + k]
        out[c][i] = sum
      }
    }
  }
}

const divisor = (a: number, b: number): number => (b ? divisor(b, a % b) : a)

/** Zero crossings of the resampling filter on either side. */
const TAPS = 16

/** Weights for reading `phase` of a sample past one, without what the new rate cannot hold. */
function sinc(phase: number, half: number, cutoff: number): Float32Array {
  const out = new Float32Array(half * 2)
  let sum = 0
  for (let k = 0; k < out.length; k++) {
    const x = k - half + 1 - phase
    const wave = x ? Math.sin(Math.PI * x * cutoff) / (Math.PI * x * cutoff) : 1
    const window = Math.cos((Math.PI / 2) * Math.min(1, Math.abs(x) / half)) ** 2
    sum += out[k] = wave * window
  }
  return out.map((v) => v / sum)
}
