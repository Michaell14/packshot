import { CustomVideoEncoder, EncodedPacket, type VideoSample, registerEncoder } from 'mediabunny'

/**
 * An encoder whose rate changes on the way. Each stretch of a film gets the bits it needs, see `pace.ts`. The codecs are
 * those of the browser.
 */

export interface Rate {
  /** Bits per second at a moment of the film. */
  at(time: number): number
  /** For encoders that have to stay at one. */
  mean: number
}

/** The configurations that are paced. */
const rates = new WeakMap<VideoEncoderConfig, Rate>()

/** Hand this to `onEncoderConfig` of a source that should be paced. */
export const pacedBy = (rate: Rate) => (config: VideoEncoderConfig) => void rates.set(config, rate)

/** Frames that wait in the encoder at most. */
const QUEUE = 4

interface Manners {
  /** The rate can change without a new description of the film, which a file has room for only once. */
  steady: boolean
  /** Every picture comes back with the time at which it ends. Firefox does that. */
  late: boolean
}

/** Tries a change of rate on two empty frames. Encoders of some browsers start all over, or lose count. */
async function mannersOf(config: VideoEncoderConfig): Promise<Manners> {
  const { width, height, bitrate = 1e6 } = config
  const chunks: EncodedVideoChunk[] = []
  const descriptions: string[] = []
  let failed = false
  const encoder = new VideoEncoder({
    output(chunk, meta) {
      chunks.push(chunk)
      const about = meta?.decoderConfig?.description
      if (about) descriptions.push(String(ArrayBuffer.isView(about) ? new Uint8Array(about.buffer) : new Uint8Array(about)))
    },
    error: () => {
      failed = true
    },
  })
  try {
    const each = 40_000
    for (const [n, rate] of [bitrate / 2, bitrate].entries()) {
      encoder.configure({ ...config, bitrate: rate })
      const size = { codedWidth: width, codedHeight: height }
      const frame = new VideoFrame(new Uint8Array(width * height * 1.5), { format: 'I420', ...size, timestamp: n * each, duration: each })
      encoder.encode(frame, { keyFrame: !n })
      frame.close()
    }
    await encoder.flush()
    const late = chunks[0]?.timestamp === each
    return { steady: !failed && chunks.length === 2 && new Set(descriptions).size < 2, late }
  } catch {
    return { steady: false, late: false }
  } finally {
    if (encoder.state !== 'closed') encoder.close()
  }
}

class PacedEncoder extends CustomVideoEncoder {
  private encoder!: VideoEncoder
  private manners!: Manners
  private rate = 0
  /** Exact times of the frames under way. Encoders count in whole microseconds. */
  private times = new Map<number, { timestamp: number; duration: number }>()
  /** Browsers close encoders that had nothing to do for long. */
  private reclaimed = false

  static override supports(_: unknown, config: VideoEncoderConfig) {
    return rates.has(config)
  }

  async init() {
    this.manners = await mannersOf(this.config)
    this.start()
  }

  private start() {
    this.reclaimed = false
    this.rate = 0
    this.encoder = new VideoEncoder({
      output: (chunk, meta) => {
        const at = chunk.timestamp - (this.manners.late ? (chunk.duration ?? 0) : 0)
        const time = this.times.get(at)
        this.times.delete(at)
        this.onPacket(EncodedPacket.fromEncodedChunk(chunk).clone(time), meta)
      },
      error: (error) => {
        if (error.name === 'QuotaExceededError') this.reclaimed = true
        else this.onError(error)
      },
    })
  }

  async encode(sample: VideoSample, options: VideoEncoderEncodeOptions) {
    const again = this.reclaimed
    if (again) this.start()
    const { at, mean } = rates.get(this.config)!
    const rate = this.manners.steady ? at(sample.timestamp) : mean
    if (rate !== this.rate) this.encoder.configure({ ...this.config, bitrate: rate })
    this.rate = rate
    const frame = sample.toVideoFrame()
    this.times.set(frame.timestamp, { timestamp: sample.timestamp, duration: sample.duration })
    this.encoder.encode(frame, again ? { ...options, keyFrame: true } : options)
    frame.close()
    // An encoder that fails never gets to the end of its queue, so this looks again now and then.
    while (this.encoder.encodeQueueSize >= QUEUE && this.encoder.state === 'configured') {
      await new Promise((done) => {
        this.encoder.addEventListener('dequeue', done, { once: true })
        setTimeout(done, 100)
      })
    }
  }

  async flush() {
    if (this.encoder.state === 'configured') await this.encoder.flush()
  }

  close() {
    if (this.encoder.state !== 'closed') this.encoder.close()
  }
}

registerEncoder(PacedEncoder)
