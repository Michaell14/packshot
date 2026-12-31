import type { Input, VideoSample, VideoSampleSink } from 'mediabunny'
import { FRAME_NUDGE } from './timing'

/** Beyond this gap, in seconds, starting again from a keyframe beats decoding through. */
const JUMP = 2

/** How a recording has to be turned to stand upright, and its size then. Phones store what they film lying on its side. */
export interface Turn {
  /** Quarter turns clockwise, before it is mirrored. */
  turns: number
  flip: boolean
  width: number
  height: number
}

/** What a file says about that. Null when its frames are upright as they are, and when it cannot be read. */
export async function turnOf(blob: Blob): Promise<Turn | null> {
  const { ALL_FORMATS, BlobSource, Input } = await import('./reading')
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) })
  try {
    const track = await input.getPrimaryVideoTrack()
    const [rotation, flip] = track ? await Promise.all([track.getRotation(), track.getFlip()]) : [0, false]
    if (!track || (!rotation && !flip)) return null
    return { turns: rotation / 90, flip, width: await track.getDisplayWidth(), height: await track.getDisplayHeight() }
  } catch {
    return null
  } finally {
    input.dispose()
  }
}

/** Decodes one video by timestamp. Going forward is cheap, any other order works too. */
export class FrameDecoder {
  private frames: AsyncGenerator<VideoSample, void, unknown> | null = null
  private current: VideoSample | null = null
  private next: VideoSample | null = null
  /** Earliest time `current` answers for. The first frame also stands in for any gap before it. */
  private from = 0
  /** Settles when the last frame that was asked for is there. */
  private last: Promise<unknown> = Promise.resolve()
  private disposed = false

  private constructor(
    private input: Input,
    private sink: VideoSampleSink,
    readonly duration: number,
  ) {}

  /** Resolves to null when this browser cannot decode the file frame by frame. */
  static async open(blob: Blob): Promise<FrameDecoder | null> {
    const { ALL_FORMATS, BlobSource, Input, VideoSampleSink } = await import('./reading')
    const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) })
    try {
      const track = await input.getPrimaryVideoTrack()
      if (track && (await track.canDecode())) {
        return new FrameDecoder(input, new VideoSampleSink(track), await track.computeDuration())
      }
    } catch {
      /* Not a container this library reads. The media element may still play it. */
    }
    input.dispose()
    return null
  }

  /**
   * The frame on screen at `time`, null once the recording is closed. It stays valid until the next one is read. Those
   * who ask at the same time, like playback and an export, wait for each other.
   */
  at(time: number): Promise<VideoSample | null> {
    const frame = this.last.then(() => this.tryRead(time))
    this.last = frame.catch(() => {})
    return frame
  }

  /** Browsers take back hardware decoders that sat idle, so the first failure may only mean that. */
  private async tryRead(time: number): Promise<VideoSample | null> {
    if (this.disposed) return null
    try {
      return await this.read(time)
    } catch {
      if (this.disposed) return null
      this.rewind()
      return this.read(time)
    }
  }

  private async read(time: number): Promise<VideoSample | null> {
    const t = time + FRAME_NUDGE
    const behind = t < this.from
    const ahead = this.next && t > this.next.timestamp + JUMP
    if (!this.frames || behind || ahead) {
      this.rewind()
      this.from = t
      this.frames = this.sink.samples(t)
      this.current = await this.pull()
      this.next = await this.pull()
    }
    while (this.next && this.next.timestamp <= t) {
      this.current?.close()
      this.current = this.next
      this.from = this.current.timestamp
      this.next = await this.pull()
    }
    return this.current
  }

  private async pull(): Promise<VideoSample | null> {
    const { frames } = this
    const sample = (await frames?.next())?.value ?? null
    if (frames === this.frames) return sample
    // The recording was closed meanwhile, so nobody else would let go of it.
    sample?.close()
    return null
  }

  private rewind() {
    this.frames?.return().catch(() => {})
    this.frames = null
    this.current?.close()
    this.next?.close()
    this.current = this.next = null
  }

  dispose() {
    this.disposed = true
    this.rewind()
    this.input.dispose()
  }
}
