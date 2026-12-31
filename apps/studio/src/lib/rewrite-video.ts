import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
  Quality,
  StreamTarget,
  type Target,
  WebMOutputFormat,
} from 'mediabunny'
import { onDisk } from './scratch'

export interface TrimRange {
  start: number
  end: number
}

/** Bytes that are quicker to write in memory than on disk. */
const SMALL = 48e6

/**
 * Writes a recording into a fresh container with a length and an index, and
 * optionally keeps only a part of it. Frames are copied untouched unless the
 * cut falls between two key frames. A long one is written on disk where the
 * browser can, and may be `discard`ed once it is stored.
 */
export async function rewrite(blob: Blob, trim?: TrimRange): Promise<Blob> {
  const type = blob.type.includes('webm') ? 'video/webm' : 'video/mp4'
  if (blob.size > SMALL) {
    const file = await onDisk(type, (to) => convert(blob, new StreamTarget(to, { chunked: true }), false, trim))
    if (file) return file
  }
  const target = new BufferTarget()
  await convert(blob, target, 'in-memory', trim)
  return new Blob([target.buffer!], { type })
}

async function convert(blob: Blob, target: Target, fastStart: false | 'in-memory', trim?: TrimRange) {
  const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS })
  try {
    const webm = blob.type.includes('webm')
    const output = new Output({ format: webm ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart }), target })
    const conversion = await Conversion.init({
      input,
      output,
      trim,
      copy: { boundaryTolerance: 0.05 },
      video: { quality: new Quality('very-high') },
      showWarnings: false,
    })
    await conversion.execute()
  } finally {
    input.dispose()
  }
}
