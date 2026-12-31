import type { Shot } from '@packshot/core'
import type { SetBuilder } from '../contracts'
import { loadSurface, surfaceOn } from './kit/surfaces'

/**
 * What devices stand on without a set, in front of a moving backdrop that is
 * water or open sky. Nothing can throw a shadow on those, so without a
 * reflection they would hang in front of a picture.
 */
const GROUNDS: Record<string, string> = {
  ripples: 'pond',
  stars: 'mirror',
  aurora: 'mirror',
  beams: 'mirror',
  dawn: 'mirror',
  horizon: 'mirror',
  chrome: 'mirror',
}

/** The set that a shot is drawn with. */
export const setOf = ({ set, background: b }: Pick<Shot, 'set' | 'background'>): string =>
  (set.id === 'none' && b.type === 'animated' && GROUNDS[b.animated.preset]) || set.id

/** Sets are loaded on demand, like devices. `none` draws only a shadow catcher. */
const loaders: Record<string, () => Promise<SetBuilder>> = {
  cyclorama: () => import('./ground').then((m) => m.cyclorama),
  studio: () => import('./studio').then((m) => m.studio),
  floor: () => import('./ground').then((m) => m.floor),
  plinth: () => import('./blocks').then((m) => m.SETS.plinth),
  'plinth-square': () => import('./blocks').then((m) => m.SETS['plinth-square']),
  steps: () => import('./blocks').then((m) => m.SETS.steps),
  slabs: () => import('./blocks').then((m) => m.SETS.slabs),
  arch: () => import('./blocks').then((m) => m.SETS.arch),
  shelf: () => import('./blocks').then((m) => m.SETS.shelf),
  rock: () => import('./rock').then((m) => m.rock),
  desk: () => import('./desk').then((m) => m.loadRoom().then(() => m.desk)),
  water: () => import('./water').then((m) => m.water),
  pond: () => import('./water').then((m) => m.pond),
  mirror: () => import('./mirror').then((m) => m.mirror),
  fabric: () => import('./landscape').then((m) => m.fabric),
  dunes: () => import('./landscape').then((m) => m.sand),
}

const ready = new Map<string, SetBuilder>()
const pending = new Map<string, Promise<void>>()
/** Sets that were loaded together with a surface. */
const complete = new Set<string>()

export const SETS = Object.keys(loaders)

export const setBuilder = (id: string) => ready.get(id)

/** Whether a set can be built and its surface drawn. */
export const setLoaded = (id: string, surface: string) => !loaders[id] || complete.has(`${id}|${surface}`)

/** Resolves when a set can be built and its surface drawn. */
export async function loadSet(id: string, surface: string): Promise<void> {
  const load = loaders[id]
  if (!load) return
  let p = pending.get(id)
  if (!p) {
    p = load().then((build) => void ready.set(id, build))
    p.catch(() => pending.delete(id))
    pending.set(id, p)
  }
  await Promise.all([p, loadSurface(surfaceOn(id, surface))])
  complete.add(`${id}|${surface}`)
}
