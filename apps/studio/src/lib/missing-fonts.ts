import type { Shot, TextLayer } from '@packshot/core'
import { bringsFont, failedFonts } from '@/engine/layers/fonts'
import { isInstalled } from './installed-fonts'

/** Says when a text is not in the font somebody chose, which is easy to overlook and hard to explain later. */

const textsOf = (shots: readonly Shot[]) =>
  shots.flatMap((s) => s.layers.filter((l): l is TextLayer => l.type === 'text' && l.visible && !!l.text.trim()))

const listed = (names: string[]) => names.join(', ').replace(/, ([^,]*)$/, ' and $1')

export interface MissingFonts {
  /** Fonts that did not download. Asking again may help. */
  failed: string[]
  /** Fonts that are named, and neither in the project nor on this computer. */
  absent: string[]
}

export function missingFonts(shots: readonly Shot[]): MissingFonts {
  const texts = textsOf(shots)
  const named = [...new Set(texts.map((l) => l.font))]
  return { failed: failedFonts(texts), absent: named.filter((f) => !bringsFont(f) && !isInstalled(f)) }
}

const them = (names: string[]) => (names.length > 1 ? 'their texts are' : 'its text is')

/** A sentence for each kind of missing font. */
export const fontNotes = ({ failed, absent }: MissingFonts): string[] => [
  ...(failed.length ? [`${listed(failed)} could not be loaded, so ${them(failed)} in another font for now.`] : []),
  ...(absent.length
    ? [`${listed(absent)} ${absent.length > 1 ? 'are' : 'is'} not on this computer, so ${them(absent)} in another font.`]
    : []),
]
