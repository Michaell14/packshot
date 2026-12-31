import { GifWriter } from './gif'

export type GifRequest =
  | { width: number; height: number; fps: number; transparent: boolean }
  | { frame: Uint8ClampedArray<ArrayBuffer> }
  | 'finish'

const post = (data: Uint8Array<ArrayBuffer>) =>
  (self as unknown as { postMessage(m: unknown, t: Transferable[]): void }).postMessage(data, [data.buffer])

let writer: GifWriter

self.onmessage = ({ data }: MessageEvent<GifRequest>) => {
  if (data === 'finish') post(writer.finish())
  else if ('frame' in data) post(writer.add(data.frame))
  else writer = new GifWriter(data.width, data.height, data.fps, data.transparent)
}
