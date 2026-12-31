import type { EncodedAudioPacketSource, VideoSampleSource } from 'mediabunny'
import type { CodedSound } from './coded-sound'
import { videoBitrate } from './codecs'
import type { GifRequest } from './gif.worker'
import { type Pace, meanOf, peakOf, shareAt } from './pace'
import type { Pixels } from './pixels'
import { encodePng } from './png'
import { discard, openSink, ZipFile } from './sink'
import type { Bitrate, Codec } from './types'
import { setLength, withLength } from './webm'
import { VIDEO_COLOUR } from './yuv'

/** Turns finished frames into a file, one after another. */
export interface FrameWriter {
  /** Takes frame `n`. Resolves when there is room for the next. */
  add(n: number): Promise<void>
  /** Completes the file. Resolves to it when it was kept in memory. */
  finish(): Promise<Blob | undefined>
  /** Stops and leaves nothing behind. */
  cancel(): Promise<void>
}

export interface FilmSpec {
  width: number
  height: number
  fps: number
  frames: number
  transparent: boolean
  file?: FileSystemFileHandle
}

export interface CodedSpec extends FilmSpec {
  format: 'mp4' | 'webm'
  codec: Codec
  bitrate: Bitrate
  /** Where the film needs more bits than that, and where in it this one starts. */
  pace: Pace
  start: number
  sound: CodedSound | null
}

/** Bits per second that no moment of a film goes beyond, for the sake of players. */
const MOST = 120e6

/** Seconds between frames a player can jump to. */
const KEYFRAMES = 2

/** MP4 and WebM. `read` hands over the current frame, ready for the encoder. */
export async function writeCoded(
  spec: CodedSpec,
  read: (timestamp: number, duration: number) => Promise<VideoFrame>,
): Promise<FrameWriter> {
  const { width, height, fps, frames, transparent, file, format, codec, bitrate, pace, start, sound } = spec
  const mb = await import('./writing')
  const seconds = frames / fps
  const stream = await file?.createWritable()
  const target = stream
    ? new mb.StreamTarget(format === 'webm' ? withLength(stream, seconds) : stream, { chunked: true })
    : new mb.BufferTarget()
  // The index goes first, so the video starts playing before it has loaded completely.
  const container =
    format === 'mp4'
      ? new mb.Mp4OutputFormat({ fastStart: file ? 'reserve' : 'in-memory' })
      : new mb.WebMOutputFormat()
  const output = new mb.Output({ format: container, target })
  const calm = videoBitrate(codec, bitrate, width, height, fps)
  const most = Math.min(MOST, calm * peakOf(pace, bitrate))
  const rate = {
    at: (time: number) => Math.round(Math.min(most, calm * shareAt(pace, bitrate, start + time))),
    mean: Math.round(Math.min(most, calm * meanOf(pace, bitrate))),
  }
  const fits = () => {
    const quality = new mb.Quality({ bitrate: Math.round(most) })
    return mb.canEncodeVideo(codec, { width, height, frameRate: fps, quality })
  }
  // A see-through film takes two encoders, which only stay together at one rate.
  const varies = most > calm && !transparent && (await fits())
  const video: VideoSampleSource = new mb.VideoSampleSource({
    codec,
    quality: new mb.Quality({ bitrate: varies ? Math.round(most) : rate.mean, bitrateMode: 'variable' }),
    ...(varies && { onEncoderConfig: mb.pacedBy(rate) }),
    keyFrameInterval: KEYFRAMES,
    latencyMode: 'quality',
    alpha: transparent ? 'keep' : 'discard',
    onEncodedPacket(_, meta) {
      // Encoders keep the colours they are given but do not always say so. Firefox leaves out half of it for VP9.
      if (meta?.decoderConfig) meta.decoderConfig.colorSpace = VIDEO_COLOUR
    },
  })
  output.addVideoTrack(video, { frameRate: fps, maximumPacketCount: frames })
  let audio: EncodedAudioPacketSource | undefined
  if (sound) {
    audio = new mb.EncodedAudioPacketSource(sound.codec)
    output.addAudioTrack(audio, { maximumPacketCount: sound.packets.length })
  }
  let heard = 0

  /** Keeps sound a second ahead of the picture, so players can read both together. */
  const addSound = async (until: number) => {
    while (audio && sound) {
      const packet = sound.packets[heard]
      if (!packet) {
        audio.close()
        audio = undefined
      } else if (packet.timestamp > until + 1) return
      else await audio.add(packet, heard++ ? undefined : sound.meta)
    }
  }

  await output.start()
  return {
    async add(n) {
      const sample = new mb.VideoSample(await read(n / fps, 1 / fps))
      try {
        await addSound(n / fps)
        await video.add(sample)
      } finally {
        sample.close()
      }
    },
    async finish() {
      await addSound(Infinity)
      video.close()
      await output.finalize()
      if (!(target instanceof mb.BufferTarget)) return undefined
      if (format === 'webm') setLength(new Uint8Array(target.buffer!), seconds)
      return new Blob([target.buffer!], { type: container.mimeType })
    },
    async cancel() {
      await output.cancel().catch(() => {})
      if (file) await discard(file)
    },
  }
}

export async function writeGif(spec: FilmSpec, read: () => Promise<Pixels>): Promise<FrameWriter> {
  const { width, height, fps, transparent, file } = spec
  const sink = await openSink('image/gif', file)
  const worker = new Worker(new URL('./gif.worker.ts', import.meta.url), { type: 'module' })
  const send = (message: GifRequest, transfer: Transferable[] = []) => worker.postMessage(message, transfer)
  const answer = () =>
    new Promise<Uint8Array>((ok, fail) => {
      worker.onmessage = ({ data }) => ok(data)
      worker.onerror = (e) => fail(new Error(e.message || 'The GIF encoder stopped'))
    })
  send({ width, height, fps, transparent })
  let pending: Promise<void> = Promise.resolve()
  return {
    async add() {
      const { data } = await read()
      // One frame is encoded while the next renders.
      await pending
      const bytes = answer()
      send({ frame: data }, [data.buffer])
      pending = bytes.then((b) => sink.write(b))
      pending.catch(() => {})
    },
    async finish() {
      await pending
      const bytes = answer()
      send('finish')
      await sink.write(await bytes)
      worker.terminate()
      return sink.close()
    },
    async cancel() {
      worker.terminate()
      await sink.abort()
    },
  }
}

/** PNG files compressing at the same time. */
const PARALLEL = 3

export async function writePngs(
  spec: FilmSpec,
  name: string,
  read: () => Promise<Pixels>,
  signal: AbortSignal,
): Promise<FrameWriter> {
  const sink = await openSink('application/zip', spec.file)
  const zip = new ZipFile(sink)
  const digits = Math.max(4, String(spec.frames).length)
  const queue: Promise<void>[] = []
  let last: Promise<void> = Promise.resolve()
  return {
    async add(n) {
      const pixels = await read()
      const png = encodePng(pixels, signal).then(async (blob) => new Uint8Array(await blob.arrayBuffer()))
      const before = last
      // Compressed side by side, stored in order.
      last = (async () => {
        const [data] = await Promise.all([png, before])
        await zip.add(`${name}/${String(n + 1).padStart(digits, '0')}.png`, data)
      })()
      last.catch(() => {})
      queue.push(last)
      if (queue.length >= PARALLEL) await queue.shift()
    },
    async finish() {
      await last
      return zip.close()
    },
    async cancel() {
      await last.catch(() => {})
      await sink.abort()
    },
  }
}
