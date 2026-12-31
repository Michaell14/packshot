import { useEffect, useState } from 'react'
import { frameBytes, type Pixels, stillBytes, type StillFormat } from '@/engine/export'
import type { Size } from './settings'

export type Packing =
  | { kind: 'still'; format: StillFormat; quality: number }
  | { kind: 'frame'; format: 'gif' | 'png' }
  | null

/** Bytes of a picture or frame at a size, judged by compressing its preview. Null until that is done. */
export function usePacked(pixels: Pixels | null, { width, height }: Size, packing: Packing, look: string): number | null {
  // The last answer stays up while a sharper preview is measured again.
  const key = JSON.stringify([packing, look, width, height])
  const [weight, setWeight] = useState({ of: '', bytes: 0 })
  useEffect(() => {
    if (!pixels || !packing) return
    let current = true
    const work =
      packing.kind === 'still'
        ? stillBytes(pixels, width, height, packing.format, packing.quality)
        : frameBytes(pixels, width, height, packing.format)
    work.then(
      (bytes) => current && setWeight({ of: key, bytes }),
      () => {},
    )
    return () => {
      current = false
    }
  }, [pixels, key])
  return weight.of === key ? weight.bytes : null
}
