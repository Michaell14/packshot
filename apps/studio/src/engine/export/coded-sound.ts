import type { EncodedPacket } from 'mediabunny'
import { RATE } from '../media/sound-reader'
import { AUDIO_BITRATE } from './codecs'

/**
 * Sound codecs work in blocks of about 20 ms, and what they decode comes a few milliseconds late. Left to themselves they
 * make the sound of a film longer than its picture, which is a hole at the seam when it plays round and round. A file
 * can say how much to skip at the beginning, but players hardly look for that at the end. So the last block is made to
 * end with the picture, and what does not fit goes to the beginning.
 */

export interface CodedSound {
  codec: 'aac' | 'opus'
  packets: EncodedPacket[]
  meta: EncodedAudioChunkMetadata
}

/**
 * How `length` samples of a film fit into blocks: `lead` samples go in ahead of it, and `count` blocks end with it.
 * `delay` is how many samples late a codec is.
 */
export function layOut(length: number, delay: number, block: number) {
  let lead = (block - ((length + delay) % block)) % block
  // When a block begins just where the film does, Chromium starts over with it and not with the one before, and loses up
  // to 20 ms of every round. So it begins one sample earlier, and the sound ends that much before the picture.
  if ((delay + lead) % block === 0) lead++
  return { lead, count: Math.floor((delay + lead + length) / block) }
}

/**
 * The mix from sample `from` to `to` in pieces of up to a second. Around a film that loops is the film itself, so its
 * end leads into its beginning. Around any other is silence.
 */
export function* around(mix: AudioBuffer, from: number, to: number, loops: boolean): Generator<AudioBuffer> {
  const { length, numberOfChannels, sampleRate } = mix
  for (let at = from; at < to; at += sampleRate) {
    const piece = new AudioBuffer({ length: Math.min(sampleRate, to - at), numberOfChannels, sampleRate })
    for (let i = 0; i < piece.length; ) {
      const round = Math.floor((at + i) / length)
      const n = at + i - round * length
      const count = Math.min(piece.length - i, length - n)
      if (loops || !round) {
        for (let c = 0; c < numberOfChannels; c++) piece.copyToChannel(mix.getChannelData(c).subarray(n, n + count), c, i)
      }
      i += count
    }
    yield piece
  }
}

/** An Opus header with the samples that a player leaves out at the beginning. */
function skipping(meta: EncodedAudioChunkMetadata, samples: number): EncodedAudioChunkMetadata {
  const { description } = meta.decoderConfig!
  if (!description) return meta
  const header = ArrayBuffer.isView(description)
    ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength).slice()
    : new Uint8Array(description).slice()
  new DataView(header.buffer).setUint16(10, samples, true)
  return { ...meta, decoderConfig: { ...meta.decoderConfig!, description: header } }
}

/** Encodes the whole sound of a film, so that it begins and ends with the picture. */
export async function encodeSound(
  mix: AudioBuffer,
  { codec, format, loops }: { codec: CodedSound['codec']; format: 'mp4' | 'webm'; loops: boolean },
  signal?: AbortSignal,
): Promise<CodedSound> {
  const mb = await import('./writing')
  const run = async (pieces: Iterable<AudioBuffer>) => {
    const packets: EncodedPacket[] = []
    let meta: EncodedAudioChunkMetadata | undefined
    const source = new mb.AudioBufferSource({
      codec,
      quality: new mb.Quality({ bitrate: AUDIO_BITRATE }),
      onEncodedPacket(packet, about) {
        packets.push(packet)
        meta ??= about
      },
    })
    const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: false }), target: new mb.NullTarget() })
    output.addAudioTrack(source)
    await output.start()
    try {
      for (const piece of pieces) {
        signal?.throwIfAborted()
        await source.add(piece)
      }
      await output.finalize()
    } catch (err) {
      await output.cancel().catch(() => {})
      throw err
    }
    return { packets, meta: meta! }
  }

  // What a codec does is up to the browser and the system, so a moment of silence tells.
  const { numberOfChannels, sampleRate } = mix
  const [first, second] = (await run([new AudioBuffer({ length: 8192, numberOfChannels, sampleRate })])).packets
  const block = Math.round((second.timestamp - first.timestamp) * RATE)
  const delay = Math.max(0, Math.round(-first.timestamp * RATE))
  const { lead, count } = layOut(mix.length, delay, block)
  const { packets, meta } = await run(around(mix, -lead, mix.length + delay, loops))
  // MP4 has an edit list for what is left out. Chromium would leave out as much again if the header said so too.
  const skip = format === 'webm' ? delay + lead : 0
  return {
    codec,
    packets: packets
      .slice(0, count)
      .map((p, i) => p.clone({ timestamp: (i * block - delay - lead) / RATE, duration: block / RATE })),
    meta: codec === 'opus' ? skipping(meta, skip) : meta,
  }
}
