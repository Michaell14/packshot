import type { Asset } from '@packshot/core'
import { useEffect, useState } from 'react'
import { resolveAsset } from '@/lib/media'

/** Decoded soundtracks, shared by playback and the waveform. */

/** Enough for one project's music and the one it replaced. An hour of stereo is over a gigabyte. */
const KEEP = 2
const buffers = new Map<string, AudioBuffer>()
const loading = new Map<string, Promise<AudioBuffer>>()

export const decoded = (assetId: string) => buffers.get(assetId)

export function loadAudio(asset: Asset): Promise<AudioBuffer> {
  const ready = buffers.get(asset.id)
  if (ready) return Promise.resolve(ready)
  let work = loading.get(asset.id)
  if (!work) {
    work = decode(asset).finally(() => loading.delete(asset.id))
    loading.set(asset.id, work)
  }
  return work
}

async function decode(asset: Asset): Promise<AudioBuffer> {
  const source = await resolveAsset(asset)
  const bytes = await (typeof source === 'string' ? (await fetch(source)).arrayBuffer() : source.arrayBuffer())
  // An offline context decodes without waiting for a click, which a live one has to.
  const buffer = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(bytes)
  buffers.set(asset.id, buffer)
  for (const id of buffers.keys()) if (buffers.size > KEEP) buffers.delete(id)
  return buffer
}

export const PEAKS_PER_SECOND = 100

/** Loudest sample in each hundredth of a second, 0..1. */
function measurePeaks(buffer: AudioBuffer): Float32Array {
  const step = buffer.sampleRate / PEAKS_PER_SECOND
  const peaks = new Float32Array(Math.ceil(buffer.length / step))
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c)
    // Every fourth sample finds the same shape in a quarter of the time.
    for (let i = 0; i < data.length; i += 4) {
      const k = Math.floor(i / step)
      const v = Math.abs(data[i])
      if (v > peaks[k]) peaks[k] = v
    }
  }
  return peaks
}

const measured = new WeakMap<AudioBuffer, Float32Array>()

export interface Waveform {
  peaks: Float32Array
  duration: number
}

/** The waveform of an audio asset. `null` while loading, `'failed'` when it cannot be read. */
export function useWaveform(asset: Asset | undefined): Waveform | null | 'failed' {
  const [state, setState] = useState<{ id: string; value: Waveform | 'failed' } | null>(null)
  useEffect(() => {
    if (!asset) return
    let alive = true
    loadAudio(asset).then(
      (buffer) => {
        let peaks = measured.get(buffer)
        if (!peaks) measured.set(buffer, (peaks = measurePeaks(buffer)))
        if (alive) setState({ id: asset.id, value: { peaks, duration: buffer.duration } })
      },
      () => alive && setState({ id: asset.id, value: 'failed' }),
    )
    return () => {
      alive = false
    }
  }, [asset])
  return state && state.id === asset?.id ? state.value : null
}
