import { type Lighting, type Shot, backdropColors, withRig, withSet } from '@packshot/core'
import { getEngine } from '@/store/engine'
import { currentShot, useEditor } from '@/store/store'
import { reducedMotion } from '../viewport/gesture'
import { tryOut } from '../viewport/trial'

/** Picking a preset takes along what it was designed with. Each pick is one undo step. */

type Gobo = Lighting['gobo']

/** Patterns that a light had no use for. Trying one rig after another brings them back, until somebody picks another. */
const laidAside = new WeakMap<Gobo, Gobo['pattern']>()

const goboNow = () => currentShot(useEditor.getState()).lighting.gobo
const patternNow = () => (goboNow().pattern === 'none' ? (laidAside.get(goboNow()) ?? 'none') : goboNow().pattern)

const toRig = (id: string, pattern: Gobo['pattern']) => (shot: Shot) => {
  shot.lighting = withRig({ ...shot.lighting, gobo: { ...shot.lighting.gobo, pattern } }, id)
}
const toSet = (id: string) => (shot: Shot) => {
  shot.set = withSet(shot.set, id)
}
const toPattern =
  (id: string) =>
  ({ background: { animated }, tracks }: Shot) => {
    animated.preset = id
    animated.colors = [...(backdropColors(id) ?? animated.colors)]
    for (const path of Object.keys(tracks)) if (path.startsWith('background.animated.colors.')) delete tracks[path]
  }

/** Switches rigs and brings along the key light each one was designed with. */
export function chooseRig(id: string) {
  const pattern = patternNow()
  useEditor.getState().shot(toRig(id, pattern))
  if (goboNow().pattern !== pattern) laidAside.set(goboNow(), pattern)
}
export const tryRig = (id: string) => tryOut(toRig(id, patternNow()))

/** Switches sets. What nobody touched on the old one is set to what suits the new one. */
export const chooseSet = (id: string) => useEditor.getState().shot(toSet(id))
export const trySet = (id: string) => tryOut(toSet(id))

/** Hangs other paper behind the devices. It comes down like a sheet from a roll, unless somebody asked for less movement. */
export function choosePaper(values: Record<string, string>) {
  const engine = getEngine()
  const change = () => useEditor.getState().setValues(values)
  if (engine && !reducedMotion.matches) engine.unroll(change)
  else change()
}

/** Every pattern is drawn for its own palette, so the two arrive together. */
export const choosePattern = (id: string) => useEditor.getState().shot(toPattern(id))
export const tryPattern = (id: string) => tryOut(toPattern(id))
