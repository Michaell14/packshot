import { layerArea, onDevices } from '../coverage'
import { contrast, legible } from '../ink'
import type { Layer, Shot, TextLayer } from '../schema'
import { layerLabel } from './find'
import { joined } from './help'
import { show } from './patch'

/** Words that stay readable when what is behind them changes. */

/** What small print needs. Words whose colour nobody chose get at least this, or the best there is. */
const READABLE = 4.5
/** Below this even a headline is hard to read. A colour somebody chose stays, and they hear about it. */
const HARD = 3
/** Contrast that is lost or won by this factor is seen at once. */
const CLEARLY = 1.25

/** Backdrops whose colours are in the project. What a picture looks like behind the words, nobody here can tell. */
const known = ({ background: { type } }: Shot) => type !== 'image' && type !== 'transparent'

/** Texts whose colour stays the same over time and that lie on the backdrop. Behind the devices there is nothing else. */
const onBackdrop = (shot: Shot, aspect: number) =>
  shot.layers.filter(
    (l): l is TextLayer =>
      l.type === 'text' &&
      l.visible &&
      !shot.tracks[`layers.${l.id}.color`] &&
      (l.depth === 'behind' || (onDevices(shot, aspect, layerArea(l, aspect))?.share ?? 0) < 0.5),
  )

/** Texts in a colour somebody chose that can hardly be read over the backdrop. */
export const hardToRead = (shot: Shot, aspect: number): TextLayer[] =>
  known(shot) ? onBackdrop(shot, aspect).filter((l) => l.colorChosen && contrast(l.color, shot) < HARD) : []

/** What to say about words in a chosen colour that can hardly be read where they are now. */
export function inkNote(shot: Shot, layer: Layer): string {
  if (layer.type !== 'text' || !layer.colorChosen || !layer.visible || !known(shot)) return ''
  const now = contrast(layer.color, shot)
  const better = legible(shot)
  if (now >= HARD || contrast(better, shot) < now * CLEARLY) return ''
  return ` ${layer.color} ${now < 2 ? 'can hardly be read' : 'is weak'} over this backdrop, with a contrast of ${show(Number(now.toFixed(2)))}. ${better} has ${show(Number(contrast(better, shot).toFixed(1)))}.`
}

/** New colours by layer for the texts that a change of the backdrop made harder to read, where nobody chose the old ones. */
export function inkFor(before: Shot, after: Shot, aspect: number): Map<string, string> {
  if (!known(after) || after.background === before.background) return new Map()
  const color = legible(after)
  const lost = onBackdrop(after, aspect).filter((l) => {
    const now = contrast(l.color, after)
    return !l.colorChosen && now < READABLE && now < contrast(l.color, before) && now < contrast(color, after)
  })
  return new Map(lost.map((l) => [l.id, color]))
}

/** The same for commands: the shot with its words in their new colours, and what to say about them. */
export function inkFollows(before: Shot, after: Shot, aspect: number): { shot: Shot; note: string } {
  const inks = inkFor(before, after, aspect)
  const own = after.layers.filter((l) => inks.has(l.id))
  const color = legible(after)
  const lost = known(after) && after.background !== before.background ? onBackdrop(after, aspect).filter((l) => l.colorChosen) : []
  const [hard, weak] = [
    (now: number) => now < HARD,
    (now: number) => now >= HARD && now < READABLE,
  ].map((low) =>
    lost.filter((l) => {
      const [was, now] = [before, after].map((s) => contrast(l.color, s))
      const fell = was > now * CLEARLY || (was >= HARD && now < HARD)
      return low(now) && fell && contrast(color, after) > now * CLEARLY
    }),
  )
  const names = (layers: Layer[]) => joined(layers.map(layerLabel))
  const inksOf = (layers: TextLayer[]) => joined([...new Set(layers.map((l) => l.color))])
  const note = [
    own.length && ` ${names(own)} changed to ${color} to stay readable.`,
    hard.length && ` ${names(hard)} can hardly be read over this now, in ${inksOf(hard)}. ${color} can.`,
    weak.length && ` ${names(weak)} ${weak.length > 1 ? 'are' : 'is'} harder to read over this, in ${inksOf(weak)}. ${color} reads better.`,
  ]
  const layers = after.layers.map((l) => (inks.has(l.id) ? ({ ...l, color } as Layer) : l))
  return { shot: own.length ? { ...after, layers } : after, note: note.filter(Boolean).join('') }
}
