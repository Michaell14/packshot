import type { Bitrate, Codec, VideoFormat } from './types'

/** Codecs each container can carry, best supported first. */
export const CARRIES: Record<'mp4' | 'webm', Codec[]> = { mp4: ['avc', 'hevc', 'av1'], webm: ['vp9', 'av1'] }

/** Whether players show the transparency of a film in this codec. Browsers only read it from VP9. */
export const keepsAlpha = (codec: Codec) => codec === 'vp9'

/** Size each codec needs for the same picture, relative to H.264. */
const WEIGHT: Record<Codec, number> = { avc: 1, hevc: 0.65, vp9: 0.7, av1: 0.55 }

/** A compact film of 720p has 3 Mbit/s, below which the words on a screen fall apart as soon as anything moves. */
export const LEVEL: Record<Bitrate, number> = { compact: 0.68, high: 1, master: 2.2 }

/**
 * Bits per second while the picture is calm. Fast moves get more, see `pace.ts`. Anchored at 10 Mbit/s for 1080p30 in
 * H.264. Larger and faster pictures repeat themselves more, so they need less per pixel.
 */
export function videoBitrate(codec: Codec, level: Bitrate, width: number, height: number, fps: number): number {
  const size = ((width * height) / (1920 * 1080)) ** 0.85
  return Math.round(10e6 * size * (fps / 30) ** 0.6 * WEIGHT[codec] * LEVEL[level])
}

export const AUDIO_BITRATE = 192_000

/** Codecs this browser can write into `format` at this size, best supported first. */
export async function writableCodecs(
  format: VideoFormat,
  width: number,
  height: number,
  fps: number,
  transparent = false,
): Promise<Codec[]> {
  if (format !== 'mp4' && format !== 'webm') return []
  const { canEncodeVideo, Quality } = await import('./writing')
  const fitting = CARRIES[format].filter((codec) => !transparent || keepsAlpha(codec))
  const checks = fitting.map(async (codec) => {
    const quality = new Quality({ bitrate: videoBitrate(codec, 'high', width, height, fps) })
    return (await canEncodeVideo(codec, { width, height, frameRate: fps, quality })) ? codec : null
  })
  return (await Promise.all(checks)).filter((c) => c !== null)
}

/** The codec to use for sound. AAC plays everywhere, but not every browser can write it. */
export async function audioCodec(format: 'mp4' | 'webm'): Promise<'aac' | 'opus' | null> {
  const { canEncodeAudio } = await import('./writing')
  const options = { numberOfChannels: 2, sampleRate: 48000, bitrate: AUDIO_BITRATE }
  if (format === 'mp4' && (await canEncodeAudio('aac', options))) return 'aac'
  return (await canEncodeAudio('opus', options)) ? 'opus' : null
}
