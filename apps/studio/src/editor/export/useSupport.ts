import { useEffect, useState } from 'react'
import { audioCodec, canEncodeAvif, canEncodeWebp, type Codec, writableCodecs } from '@/engine/export'
import type { FilmSupport, StillSupport } from './plan'
import type { Size } from './settings'

/** Changes only when one of the sizes does. */
const keyOf = (sizes: readonly Size[]) => sizes.map((s) => `${s.width}x${s.height}`).join()

/** What this browser can write at all of these sizes. Undefined until it has answered. */
export function useFilmSupport(sizes: readonly Size[], fps: number, transparent: boolean): FilmSupport | undefined {
  const [support, setSupport] = useState<FilmSupport>()
  const key = keyOf(sizes)
  useEffect(() => {
    let current = true
    const writable = async (format: 'mp4' | 'webm', alpha: boolean): Promise<Codec[]> => {
      const each = await Promise.all(sizes.map((s) => writableCodecs(format, s.width, s.height, fps, alpha)))
      return each[0].filter((codec) => each.every((list) => list.includes(codec)))
    }
    Promise.all([writable('mp4', false), writable('webm', transparent), audioCodec('mp4'), audioCodec('webm')]).then(
      ([mp4, webm, a, b]) => current && setSupport({ mp4, webm, sound: { mp4: a, webm: b } }),
      () => current && setSupport({ mp4: [], webm: [], sound: { mp4: null, webm: null } }),
    )
    return () => {
      current = false
    }
  }, [key, fps, transparent])
  return support
}

export function useStillSupport(sizes: readonly Size[]): StillSupport {
  const [support, setSupport] = useState<StillSupport>({})
  const key = keyOf(sizes)
  useEffect(() => {
    let current = true
    Promise.all([canEncodeWebp(), ...sizes.map((s) => canEncodeAvif(s.width, s.height))]).then(
      ([webp, ...avif]) => current && setSupport({ webp, avif: avif.every(Boolean) }),
    )
    return () => {
      current = false
    }
  }, [key])
  return support
}
