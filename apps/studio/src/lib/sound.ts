import type { Asset } from '@packshot/core'
import { useEffect, useState } from 'react'
import { SoundLibrary } from '@/engine/media/sound-reader'
import { resolveAsset } from './media'

/** The sound of the recordings in the open project, shared by everything that plays it. */
export const library = new SoundLibrary(resolveAsset)

/** Recordings added before sound was looked for, with what was found. */
const found = new Map<string, boolean>()

/** Whether a recording has sound this browser can play. False until that is known. */
export function useHasSound(asset: Asset): boolean {
  const [, refresh] = useState(0)
  useEffect(() => {
    if (asset.sound !== undefined || found.has(asset.id)) return
    let mounted = true
    library.open(asset).then(
      (reader) => {
        found.set(asset.id, !!reader)
        if (mounted) refresh((n) => n + 1)
      },
      // It may turn up later, for example after an undo.
      () => {},
    )
    return () => {
      mounted = false
    }
  }, [asset])
  return asset.sound ?? found.get(asset.id) ?? false
}
