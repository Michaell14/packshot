import type { Asset, Project } from './schema'

/**
 * The media a project refers to. Pictures and music that were replaced stay in `assets` for undo, but have no
 * business in a file or on a screen again. What is only hidden counts, because switching it on must bring it back.
 * Font files count while a text is set in their family.
 */
export function usedAssets({ assets, shots, soundtrack }: Project): Asset[] {
  const ids = new Set<unknown>()
  const families = new Set<unknown>()
  // Goes by the name of the field. A place left out of a list here would cost people the media they put there.
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return
    for (const [key, value] of Object.entries(node)) {
      if (key === 'assetId') ids.add(value)
      else if (key === 'font') families.add(value)
      else walk(value)
    }
  }
  walk({ shots, soundtrack })
  return assets.filter((a) => ids.has(a.id) || (a.font && families.has(a.font.family)))
}
