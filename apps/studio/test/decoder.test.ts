import { expect, it, vi } from 'vitest'
import { FrameDecoder } from '@/engine/media/decoder'

/** Frames that were handed over and not closed yet. */
const open = new Set<number>()
/** Lets the frame through that is being read. */
let arrive = () => {}

vi.mock('@/engine/media/reading', () => ({
  ALL_FORMATS: [],
  BlobSource: class {},
  Input: class {
    getPrimaryVideoTrack = async () => ({ canDecode: async () => true, computeDuration: async () => 9 })
    dispose() {}
  },
  VideoSampleSink: class {
    async *samples(from: number) {
      for (let n = Math.floor(from); ; n++) {
        await new Promise<void>((ok) => (arrive = ok))
        open.add(n)
        yield { timestamp: n, close: () => open.delete(n) }
      }
    }
  },
}))

/** Lets everything through until `work` is done. */
async function flowing<T>(work: Promise<T>): Promise<T> {
  let isDone = false
  void work.finally(() => (isDone = true))
  while (!isDone) {
    arrive()
    await new Promise((ok) => setTimeout(ok))
  }
  return work
}

it('lets go of a frame that arrives after the recording was closed', async () => {
  const decoder = (await FrameDecoder.open(new Blob(['film'])))!
  expect((await flowing(decoder.at(2)))?.timestamp).toBe(2)
  expect(open.size).toBe(2)
  const late = decoder.at(3)
  await new Promise((ok) => setTimeout(ok))
  decoder.dispose()
  expect(await flowing(late)).toBeNull()
  expect(open.size).toBe(0)
})

it('reads for one after the other when playback and an export ask at the same time', async () => {
  const decoder = (await FrameDecoder.open(new Blob(['film'])))!
  /** What was asked for, and whether it could still be drawn. */
  const seen: [number, boolean][] = []
  const look = async (time: number) => {
    const { timestamp } = (await decoder.at(time))!
    seen.push([timestamp, open.has(timestamp)])
  }
  await flowing(Promise.all([look(5), look(2), look(3), look(7)]))
  expect(seen).toEqual([[5, true], [2, true], [3, true], [7, true]])
  decoder.dispose()
  expect(open.size).toBe(0)
})
