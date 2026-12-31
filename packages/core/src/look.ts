import { compositionOf, isHome, sameShape, sharedTurn } from './formats'
import { heldAt } from './limits'
import type { Composition, DeviceInstance, ScreenSettings, Shot, Tracks } from './schema'
import { skyKept } from './skyline'
import { canLie, closestFinish, isLying } from './swap'

/** A look: everything about a picture except what is in it. One shot can hand it to others, whole or in parts. */

export const LOOK_PARTS = ['backdrop', 'light', 'set', 'effects', 'finish', 'camera'] as const
export type LookPart = (typeof LOOK_PARTS)[number]

/** What the shots of one film usually share. The camera is left out: another angle is why there is another shot. */
export const SHARED_LOOK: readonly LookPart[] = LOOK_PARTS.filter((p) => p !== 'camera')

const BRANCH = { backdrop: 'background', light: 'lighting', set: 'set', effects: 'effects' } as const

/** Fields of a screen that say how its glass looks, whatever it shows. */
const GLASS = ['reflection', 'glow'] as const satisfies (keyof ScreenSettings)[]
const FINISH_PATH = /^devices\.[^.]+\.(clayColor|screen2?\.(reflection|glow))$/

/** The part of the look a field belongs to, if any. */
export function lookPart(path: string): LookPart | null {
  const [root] = path.split('.')
  if (root === 'camera' || root === 'focus') return 'camera'
  if (FINISH_PATH.test(path)) return 'finish'
  return (Object.keys(BRANCH) as (keyof typeof BRANCH)[]).find((part) => BRANCH[part] === root) ?? null
}

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)

const without = (tracks: Tracks, gone: (path: string) => boolean): Tracks => {
  const kept = Object.entries(tracks).filter(([path]) => !gone(path))
  return kept.length === Object.keys(tracks).length ? tracks : Object.fromEntries(kept)
}

/** The device a look was seen on: the same model, or else the one in the same place. */
const counterpart = ({ devices }: Shot, d: DeviceInstance, i: number): DeviceInstance | undefined =>
  [devices[i], ...devices].find((x) => x?.model === d.model) ?? devices[i] ?? devices[0]

function finished(d: DeviceInstance, from: DeviceInstance): DeviceInstance {
  const glass = Object.fromEntries(GLASS.map((k) => [k, from.screen[k]]))
  return {
    ...d,
    finish: closestFinish(from, d.model),
    look: from.look,
    clayColor: from.clayColor,
    screen: { ...d.screen, ...glass },
    ...(d.screen2 && { screen2: { ...d.screen2, ...glass } }),
  }
}

/** The camera of `now` around the devices of `shot`, in the shape the project has and in every other one. */
function filmed(shot: Shot, now: Shot, aspect: number): Shot {
  const turned = new Set<string>()
  const devices = shot.devices.map((d, i) => {
    const from = counterpart(now, d, i)
    // From above, a phone that stands shows its top edge. A flat lay needs it on its back, and the other way round.
    if (!from || !canLie(d.model) || !canLie(from.model) || isLying(d) === isLying(from)) return d
    turned.add(d.id)
    return { ...d, rotation: from.rotation }
  })
  const seen = now.devices.findIndex((d) => d.id === now.focus.deviceId)
  const held = shot.devices.find((d, i) => counterpart(now, d, i) === now.devices[seen])
  // A spot on one kind of hardware is nowhere in particular on another.
  const loose = now.focus.target === 'point' && held?.model !== now.devices[seen]?.model
  const focus = { ...now.focus, deviceId: loose ? null : (held?.id ?? null), ...(loose && { target: 'auto' as const }) }

  const here = { ...compositionOf(now, aspect), home: isHome(now) }
  // What goes for every shape at the home of one shot is no turn for a single shape of another.
  const isAlone = (from: Composition, atHome: boolean) => from.turned && (atHome || !from.home)
  const other = (c: Composition): Composition => {
    const from = now.compositions.find((p) => sameShape(p.aspect, c.aspect)) ?? here
    const taken = { ...c, camera: from.camera, turned: isAlone(from, c.home), tracks: without(c.tracks, moving) }
    return sharedTurn(taken, { ...now, tracks: {} })
  }
  const moving = (path: string) =>
    lookPart(path) === 'camera' || (/\.rotation\.\d$/.test(path) && turned.has(path.split('.')[1]))
  return {
    ...shot,
    devices: turned.size ? devices : shot.devices,
    camera: now.camera,
    focus,
    // Areas are stops of the move that just went.
    motion: shot.motion.areas.length ? { ...shot.motion, areas: [] } : shot.motion,
    tracks: without(shot.tracks, moving),
    compositions: shot.compositions.length ? shot.compositions.map(other) : shot.compositions,
    fitted: shot.fitted && now.fitted,
    turned: isAlone(here, isHome(shot)),
  }
}

/**
 * Gives `target` the look `source` has at `time`, in the given parts. Its media, words, layout and length stay.
 * What moved in a replaced part stands still afterwards, or the old values would come back on the next frame.
 * Returns the same shot when nothing changes. `aspect` is that of the canvas, and `from` that of the frame `source` was
 * composed in, where it is another one.
 */
export function applyLook(
  source: Shot,
  target: Shot,
  parts: readonly LookPart[] = SHARED_LOOK,
  { aspect = 1, from = aspect, time = 0 }: { aspect?: number; from?: number; time?: number } = {},
): Shot {
  const now = heldAt(source, time)
  let next = target
  for (const part of parts) {
    if (part === 'camera') next = filmed(next, now, aspect)
    else if (part === 'finish') {
      const devices = next.devices.map((d, i) => {
        const from = counterpart(now, d, i)
        return from ? finished(d, from) : d
      })
      next = { ...next, devices, tracks: without(next.tracks, (path) => lookPart(path) === part) }
    } else {
      const branch = BRANCH[part]
      next = { ...next, [branch]: now[branch], tracks: without(next.tracks, (path) => lookPart(path) === part) }
    }
  }
  if (parts.includes('backdrop')) next = skyKept({ shot: now, aspect: from }, { shot: next, aspect }, time, target.duration / 2)
  return same(next, target) ? target : next
}
