import { ANIMATED_PRESETS } from '../presets/backgrounds'
import { RIG_PRESETS } from '../presets/lighting'
import { SET_PRESETS } from '../presets/sets'
import { type Lighting, StageSet } from '../schema'

/**
 * What a preset brings along when it is picked. The panels and the AI tools
 * share it, so the same pick gives the same picture either way.
 */

/** The key light a rig was designed with. */
export const rigKey = (id: string) => RIG_PRESETS.find((r) => r.id === id)?.key

/** Below this height, in degrees, the shadow of a window or a leaf is drawn out into streaks. */
const LOWEST = 26
/** From a larger source it has no shape left. */
const SOFTEST = 0.28

/** Whether a key light draws the pattern in front of it so that people can tell what it is. */
export const drawsPattern = ({ elevation, softness }: Pick<Lighting['key'], 'elevation' | 'softness'>) =>
  elevation >= LOWEST && softness <= SOFTEST

/** Another rig with its own key light. A pattern stays only where that light can draw it. */
export function withRig(lighting: Lighting, id: string): Lighting {
  const key = { ...lighting.key, ...rigKey(id) }
  const gobo = drawsPattern(key) ? lighting.gobo : { ...lighting.gobo, pattern: 'none' as const }
  return { ...lighting, rig: id, key, gobo }
}

/** The palette a moving backdrop looks best in. */
export const backdropColors = (id: string) => ANIMATED_PRESETS.find((p) => p.id === id)?.colors

const STOCK = StageSet.parse({})
const stockOf = (id: string) => ({ ...STOCK, ...SET_PRESETS.find((p) => p.id === id)?.defaults, id })

/** The options a set looks best with. Whatever was changed by hand on the one before stays. */
export function withSet(set: StageSet, id: string): StageSet {
  const before = stockOf(set.id)
  const fresh = Object.entries(stockOf(id)).filter(([k]) => set[k as keyof StageSet] === before[k as keyof StageSet])
  return { ...set, ...Object.fromEntries(fresh), id }
}
