import { type Project, inkFor, shapeOf } from '@packshot/core'

/**
 * Words stay readable when the backdrop changes, whoever changes it and
 * however: those in a colour nobody chose turn white or near black in the same
 * step. `base` is how things were before that step. A drag through many colours
 * is one, so every write starts again from the colour the words had then.
 */
export function keepReadable(before: Project, edited: Project, base: Project): Project {
  const shots = edited.shots.map((shot) => {
    const [now, start] = [before, base].map((p) => p.shots.find((s) => s.id === shot.id))
    if (!now || !start || shot.background === now.background) return shot
    const layers = shot.layers.map((l) => {
      const [last, first] = [now, start].map((s) => s.layers.find((x) => x.id === l.id))
      const same = l.type === 'text' && last?.type === 'text' && first?.type === 'text' && l.color === last.color
      return same && !l.colorChosen && l.color !== first.color ? { ...l, color: first.color } : l
    })
    const inks = inkFor(start, { ...shot, layers }, shapeOf(edited.canvas))
    const next = layers.map((l) => (l.type === 'text' && inks.has(l.id) ? { ...l, color: inks.get(l.id)! } : l))
    return next.every((l, i) => l === shot.layers[i]) ? shot : { ...shot, layers: next }
  })
  return shots.every((s, i) => s === edited.shots[i]) ? edited : { ...edited, shots }
}
