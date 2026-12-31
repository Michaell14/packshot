import { getPath, sampleKeys } from './anim'
import { coverage, moves, outline, pageCut, reach, wordsOnDevices } from './coverage'
import { deviceToWorld, screenSize } from './framing'
import { looks } from './inside'
import { limitsOf } from './limits'
import { isMotionPath, isPlanned } from './motion'
import {
  type Composition,
  type Crop,
  type DeviceInstance,
  type Keyframe,
  type Layer,
  MOST_SHAPES,
  type Project,
  type Shot,
  type Tracks,
  type Vec3,
} from './schema'
import { clamp } from './vec'

/**
 * One project, any shape of frame. A shot remembers how it was composed in
 * every shape somebody worked on. In all others the camera and the layers are
 * fitted from the one they were last seen in, or from one that is much closer
 * and still up to date (`sourceFor`). Going back always finds everything where
 * it was left. The fitting itself needs to measure text, so the host does it.
 *
 * Which way the camera looks is the same in all of them, except where the frame
 * needs another turn to be filled or somebody turned the camera for one shape
 * alone. Only then a composition has a turn of its own. In the shape the shot
 * was made in, its `home`, a turn by hand takes the others along, and those with
 * a turn of their own keep their distance to it. A new project has a size before
 * anybody chose one. Who goes from there to one that is close, and turns the
 * camera only then, has made the shot in that one.
 *
 * A camera move that auto-motion planned is made for one shape as a whole. Each
 * composition keeps its own, and the host plans the ones that are missing.
 */

const CAMERA = ['panX', 'panY', 'panZ', 'zoom'] as const
const TURN = ['yaw', 'pitch', 'roll'] as const
const LAYER = { text: ['x', 'y', 'size', 'width'], glass: ['x', 'y', 'w', 'h'], image: ['x', 'y', 'size'] } as const
const PLACEMENT = /^(camera\.(pan[XYZ]|zoom)|layers\.[^.]+\.(x|y|size|width|w|h))$/

/** Whether a field says where something sits in the frame. All others but the turn are the same in every format. */
export const isPlacement = (path: string) => PLACEMENT.test(path)

const isTurn = (path: string) => /^camera\.(yaw|pitch|roll)$/.test(path)

export const shapeOf = ({ width, height }: { width: number; height: number }) => width / height

/** 1920 x 1080 and 1280 x 720 are one shape, and so is a size that had to be rounded to whole pixels. */
export const sameShape = (a: number, b: number) => Math.abs(Math.log(a / b)) < 0.004

/** 16:10 and 16:9 are close enough for a layout to look the same in both, and 4:3 is not. */
const isClose = (a: number, b: number) => Math.abs(Math.log(a / b)) < 0.15

/** Points in the world that hold a device between them, for whoever fits one into a frame. */
export const cornersOf = (d: DeviceInstance): Vec3[] => outline(d.model, d.pose).map((p) => deviceToWorld(d, p))

const pick = (from: object, keys: readonly string[]) =>
  Object.fromEntries(keys.map((k) => [k, (from as Record<string, number>)[k]]))

const only = (tracks: Tracks, keep: (path: string) => boolean): Tracks =>
  Object.fromEntries(Object.entries(tracks).filter(([path]) => keep(path)))

/** Whether the camera looks another way in a composition than in the shot. */
const turnsItself = ({ camera }: Pick<Composition, 'camera'>) => 'yaw' in camera

/** Whether each composition of the shot has keyframes of its own for a field, or could have. */
const isOwn = (shot: Shot) => {
  const planned = isPlanned(shot)
  return (path: string) => isPlacement(path) || isTurn(path) || (planned && isMotionPath(path))
}

/** Whether a composition has a camera move of its own that auto-motion planned. */
const isWhole = ({ tracks }: Pick<Composition, 'tracks'>) => 'focus.point.0' in tracks

/** Whether a field has a value of its own in a composition. */
export const isApart = (c: Composition) => (path: string) =>
  isPlacement(path) || (isTurn(path) && (turnsItself(c) || isWhole(c)))

/** What somebody chose for a wide device in a shape of frame, or nothing. */
export const cropIn = ({ crops }: Pick<Shot, 'crops'>, aspect: number) =>
  crops.find((c) => sameShape(c.aspect, aspect))?.as

/** The words each text got its size for. A size says little without them. */
const fitsOf = (layers: readonly Layer[]) =>
  Object.fromEntries(layers.flatMap((l) => (l.type === 'text' && l.fit !== null ? [[l.id, l.fit]] : [])))

/** Where the camera and the layers of a shot are now, and which way it looks. */
export const compositionOf = (shot: Shot, aspect: number): Composition => ({
  aspect,
  camera: pick(shot.camera, [...CAMERA, ...TURN]),
  layers: Object.fromEntries(shot.layers.map((l) => [l.id, pick(l, LAYER[l.type])])),
  fits: fitsOf(shot.layers),
  tracks: only(shot.tracks, isOwn(shot)),
  home: false,
  turned: shot.turned,
})

/** Puts the camera and the layers in their places. Layers the composition does not know stay where they are. */
export function withComposition(shot: Shot, composition: Composition): Shot {
  const { camera, layers, fits = {}, tracks, turned = false } = composition
  const apart = isApart(composition)
  // The names of layers come from a file, and `constructor` is in every object.
  const known = (path: string) => !path.startsWith('layers.') || Object.hasOwn(layers, path.split('.')[1])
  const here = (path: string) => !path.startsWith('layers.') || shot.layers.some((l) => l.id === path.split('.')[1])
  // Whether a text shrinks at all is the same in every shape.
  const placed = (l: Layer): Layer => {
    const next = { ...l, ...layers[l.id] }
    return next.type === 'text' && next.fit !== null && Object.hasOwn(fits, l.id) ? { ...next, fit: fits[l.id] } : next
  }
  const whole = isWhole(composition)
  const replaced = (path: string) => (whole && isMotionPath(path)) || (apart(path) && known(path))
  return {
    ...shot,
    camera: { ...shot.camera, ...camera },
    layers: shot.layers.map((l) => (Object.hasOwn(layers, l.id) ? placed(l) : l)),
    tracks: { ...only(shot.tracks, (p) => !replaced(p)), ...only(tracks, here) },
    turned,
  }
}

/** A composition that no longer follows the turn of the shot, because that is about to become another. */
function heldTurn(c: Composition, shot: Shot): Composition {
  if (turnsItself(c)) return c
  const tracks = isPlanned(shot) || isWhole(c) ? c.tracks : { ...c.tracks, ...only(shot.tracks, isTurn) }
  return { ...c, camera: { ...c.camera, ...pick(shot.camera, TURN) }, tracks }
}

/** A composition that follows the turn of the shot where it has the same one. */
export function sharedTurn(c: Composition, shot: Shot): Composition {
  if (!turnsItself(c) || c.turned || !TURN.every((k) => c.camera[k] === shot.camera[k])) return c
  const whole = isWhole(c)
  if (!whole && !sameTracks(only(c.tracks, isTurn), only(shot.tracks, isTurn))) return c
  const { yaw: _, pitch: __, roll: ___, ...camera } = c.camera
  return { ...c, camera, tracks: whole ? c.tracks : only(c.tracks, (p) => !isTurn(p)) }
}

/** A shot with every one of its compositions changed. */
const recomposed = (shot: Shot, change: (c: Composition, shot: Shot) => Composition): Shot => ({
  ...shot,
  compositions: shot.compositions.map((c) => change(c, shot)),
})

/** The compositions with one of them as the home of the shot: the closest, where nothing says which it was made in. */
const withHome = (compositions: readonly Composition[], aspect: number): Composition[] => {
  if (!compositions.length || compositions.some((c) => c.home)) return [...compositions]
  const home = nearest(compositions, aspect)
  return compositions.map((c) => (c === home ? { ...c, home: true } : c))
}

/** Whether a shot stands in its shape as it was fitted from another one. Without another one there is nothing it came from. */
const isFitted = ({ fitted, compositions }: Shot) => fitted && compositions.length > 0

/** Whether the canvas has the shape the shot was made in. */
export const isHome = (shot: Shot) => !isFitted(shot) && !shot.compositions.some((c) => c.home)

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)

/** Whether nobody moved, resized, added or removed anything in the frame between two versions of a shot. */
export function sameComposition(a: Shot, b: Shot): boolean {
  if (a === b) return true
  const [p, q] = [compositionOf(a, 1), compositionOf(b, 1)]
  // A layer that was deleted leaves the rest as it was.
  for (const c of [p, q])
    for (const id of Object.keys(c.layers))
      if (!b.layers.some((l) => l.id === id)) {
        delete c.layers[id]
        c.tracks = only(c.tracks, (path) => !path.startsWith(`layers.${id}.`))
      }
  return same(p.camera, q.camera) && same(p.layers, q.layers) && sameTracks(p.tracks, q.tracks)
}

const sameTracks = (a: Tracks, b: Tracks) => {
  const paths = Object.keys(a)
  return paths.length === Object.keys(b).length && paths.every((p) => p in b && same(a[p], b[p]))
}

const sameTimes = (a: Keyframe[] = [], b: Keyframe[] = []) =>
  a.length === b.length && a.every((k, i) => Math.abs(k.t - b[i].t) < 1e-4)

/** Fields that compare by ratio. The others compare by distance. */
const RATIO = /\.(zoom|size|w|h|width)$/

/**
 * Movement belongs to the shot, whatever its shape. When keys were added,
 * moved or taken away, the composition for another shape gets the same ones,
 * relative to how it is framed. New values for keys that stay are framing, and
 * so each shape's own. Only a composition that `follows` turns by them too.
 */
function shareMovement(old: Shot, shot: Shot, composition: Composition, follows = false): Composition {
  const tracks = { ...composition.tracks }
  const camera = { ...composition.camera }
  const planned = isPlanned(shot) || isPlanned(old)
  const apart = isApart(composition)
  let changed = false
  for (const path of new Set([...Object.keys(old.tracks), ...Object.keys(shot.tracks)])) {
    const [was, now] = [old.tracks[path], shot.tracks[path]]
    const along = follows && isTurn(path)
    if (was === now || !apart(path) || (!along && sameTimes(was, now)) || (planned && isMotionPath(path))) continue
    const [root, ...rest] = path.split('.')
    const place = root === 'camera' ? composition.camera[rest[0]] : composition.layers[rest[0]]?.[rest[1]]
    const before = getPath(old, path)
    if (place === undefined || typeof before !== 'number') continue
    changed = true
    const own = tracks[path]
    delete tracks[path]
    if (!now) continue
    if (!along && was && own && was.length === now.length && sameTimes(was, own)) {
      tracks[path] = now.map((key, i) => ({ ...key, v: own[i].v }))
      continue
    }
    const [least, most] = limitsOf(path)
    tracks[path] = now.map((key) => {
      const kept = along ? undefined : own?.find((k) => Math.abs(k.t - key.t) < 1e-4)
      if (kept) return { ...key, v: kept.v }
      const here = (own ? sampleKeys(own, key.t, path) : place) as number
      const there = (was ? sampleKeys(was, key.t, path) : before) as number
      const v = key.v as number
      return { ...key, v: clamp(RATIO.test(path) ? (there ? (v * here) / there : here) : here + v - there, least, most) }
    })
  }
  for (const k of follows && turnsItself(composition) ? TURN : []) {
    changed ||= shot.camera[k] !== old.camera[k]
    camera[k] += shot.camera[k] - old.camera[k]
  }
  return changed ? { ...composition, camera, tracks } : composition
}

/** Whether the camera looks the same way in two states of a shot, all along. */
const keepsTurn = (a: Shot, b: Shot) =>
  TURN.every((k) => a.camera[k] === b.camera[k]) && sameTracks(only(a.tracks, isTurn), only(b.tracks, isTurn))

/** The same for two compositions, but for the last digits. */
function looksAlike(a: Composition, b: Composition): boolean {
  const close = (x: unknown, y: unknown) => Math.abs((x as number) - (y as number)) < 1e-4
  return TURN.every((k) => {
    const [p, q] = [a, b].map((c) => c.tracks[`camera.${k}`])
    if (!p && !q) return close(a.camera[k], b.camera[k])
    return !!p && !!q && sameTimes(p, q) && p.every((key, i) => close(key.v, q[i].v))
  })
}

/** Whether the camera was turned, and not by a device that came in place of another. */
const isTurnedByHand = (old: Shot, shot: Shot) =>
  TURN.some((k) => old.camera[k] !== shot.camera[k]) &&
  old.devices.length === shot.devices.length &&
  old.devices.every((d, i) => d.model === shot.devices[i].model)

/**
 * What an edit of a shot does to how it is composed in the other shapes. A turn by hand in the shape it was made in goes
 * for all of them, but for those somebody turned alone. In any other shape it is for that one.
 */
function shareEdit(old: Shot, shot: Shot, aspect: number): Pick<Shot, 'compositions' | 'turned' | 'fitted'> {
  const { compositions, turned } = old
  const { fitted } = shot
  const each = (list: readonly Composition[], follows = (_: Composition) => false) => {
    const next = list.map((c) => shareMovement(old, shot, c, follows(c)))
    const kept = next.length === shot.compositions.length && next.every((c, i) => c === shot.compositions[i])
    return kept ? shot.compositions : next
  }
  if (keepsTurn(old, shot)) return { compositions: each(compositions), turned, fitted }
  const byHand = isTurnedByHand(old, shot)
  if (isHome(old)) return { compositions: each(compositions, (c) => !c.turned), turned: turned || byHand, fitted }
  const held = withHome(compositions, aspect).map((c) => heldTurn(c, old))
  const home = held.find((c) => c.home)!
  // A move goes along as any other does. Only another angle is this shape's own.
  const moved = looksAlike(shareMovement(old, shot, home), shareMovement(old, shot, home, true))
  if (moved) return { compositions: each(compositions), turned, fitted }
  if (home.turned || !byHand || !isClose(home.aspect, aspect)) return { compositions: each(held), turned: true, fitted }
  // This is the home from now on. The one before had only its size, and is laid out again when somebody goes there.
  // Older files do not say which that was, so there all of them stay.
  const rest = compositions.filter((c) => !c.home)
  return { compositions: each(rest, (c) => !c.turned), turned: true, fitted: false }
}

/** The same for an edit that wrote other moves into all compositions, but left their cameras where they were. */
function shareOpening(old: Shot, shot: Shot, aspect: number): Shot {
  const untouched = shot.compositions.every((c, i) => c.camera === old.compositions[i]?.camera)
  if (!untouched || TURN.every((k) => old.camera[k] === shot.camera[k])) return shot
  const still = (s: Shot): Shot => ({ ...s, tracks: {}, compositions: shot.compositions })
  return { ...shot, ...shareEdit(still(old), still(shot), aspect) }
}

/** Moves the camera and the layers of a shot composed for the shape `from` to where they look right in `to`. */
export type Fit = (shot: Shot, from: number, to: number) => Shot

/** In a sliver of a frame a layout wants the camera further away than it can be. */
function withinLimits(shot: Shot): Shot {
  const [least, most] = limitsOf('camera.zoom')
  const held = (v: number) => clamp(v, least, most)
  const keys = shot.tracks['camera.zoom']
  if ([shot.camera.zoom, ...(keys ?? []).map((k) => k.v as number)].every((v) => held(v) === v)) return shot
  return {
    ...shot,
    camera: { ...shot.camera, zoom: held(shot.camera.zoom) },
    tracks: keys ? { ...shot.tracks, 'camera.zoom': keys.map((k) => ({ ...k, v: held(k.v as number) })) } : shot.tracks,
  }
}

const nearest = (compositions: readonly Composition[], aspect: number) =>
  compositions.reduce((a, b) => (Math.abs(Math.log(b.aspect / aspect)) < Math.abs(Math.log(a.aspect / aspect)) ? b : a))

/** How much closer another shape has to be, as a ratio on the scale of logarithms, to be preferred to the last one. */
const CLEARLY = 0.25

/**
 * The composition to lay out another shape from: the last one, which is where the shot was seen before. One of a shape
 * that looks the same or is clearly closer comes first, a portrait for a story for example, unless it is out of date:
 * it has no place for some of the layers, or a device where its words are.
 */
function sourceFor(shot: Shot, aspect: number): Composition {
  const { compositions, layers } = shot
  const whole = compositions.filter((c) => layers.every((l) => !l.visible || l.id in c.layers))
  const all = whole.length ? whole : compositions
  const last = all.at(-1)!
  const near = nearest(all, aspect)
  const [far, close] = [last, near].map((c) => Math.abs(Math.log(c.aspect / aspect)))
  const better = far - close > CLEARLY || (!isClose(last.aspect, aspect) && isClose(near.aspect, aspect))
  if (!better) return last
  const [there, here] = [near, last].map((c) => wordsOnDevices(withComposition(shot, c), c.aspect).map((l) => l.id))
  return there.every((id) => here.includes(id)) ? near : last
}

/** The compositions of what it answers with hold their turn. */
function fitted(shot: Shot, aspect: number, fit: Fit): Shot {
  const from = recomposed({ ...shot, compositions: withHome(shot.compositions, aspect) }, heldTurn)
  const source = sourceFor(from, aspect)
  // What was turned at home is no turn for this shape alone.
  return withinLimits(fit(withComposition(from, source.home ? { ...source, turned: false } : source), source.aspect, aspect))
}

/** Fits a shot nobody has touched in this shape again, after its words or devices changed. */
export function refitShot(shot: Shot, aspect: number, fit: Fit): Shot {
  if (!isFitted(shot)) return shot
  let next = fitted(shot, aspect, fit)
  if (isPlanned(shot)) {
    // The camera has been planned for this shape since.
    const tracks = { ...only(shot.tracks, isMotionPath), ...only(next.tracks, (p) => !isMotionPath(p)) }
    next = { ...next, camera: shot.camera, tracks }
  }
  return sameComposition(shot, next) ? shot : recomposed(next, sharedTurn)
}

/** The compositions a file has room for. The oldest makes way, but never the home. */
function withinRoom(compositions: readonly Composition[]): Composition[] {
  if (compositions.length <= MOST_SHAPES) return [...compositions]
  return compositions.toSpliced(compositions.findIndex((c) => !c.home), 1)
}

/** Takes a shot from one shape of frame to another. */
export function reshapeShot(shot: Shot, from: number, to: number, fit: Fit): Shot {
  const others = shot.compositions.filter((c) => !sameShape(c.aspect, from))
  const kept = isFitted(shot) ? shot.compositions : [...others, { ...compositionOf(shot, from), home: isHome(shot) }]
  const { compositions } = recomposed({ ...shot, compositions: withHome(kept, from) }, heldTurn)
  const known = compositions.find((c) => sameShape(c.aspect, to))
  if (!known) return recomposed(fitted({ ...shot, compositions: withinRoom(compositions), fitted: true }, to, fit), sharedTurn)
  const rest = compositions.filter((c) => c !== known)
  const back = recomposed({ ...withComposition(shot, known), compositions: rest, fitted: false }, sharedTurn)
  // Layers added since then have only ever been placed in the other shape.
  const added = shot.layers.filter((l) => !(l.id in known.layers)).map((l) => l.id)
  if (!added.length) return back
  const laid = withinLimits(fit(shot, from, to))
  const placed = compositionOf(laid, to)
  const ours = (path: string) => added.includes(path.split('.')[1])
  const next = withComposition(back, {
    ...compositionOf(back, to),
    layers: Object.fromEntries(added.map((id) => [id, placed.layers[id]])),
    fits: placed.fits,
    tracks: { ...only(back.tracks, (p) => isOwn(back)(p) && !ours(p)), ...only(placed.tracks, ours) },
  })
  // A framing from before there were words can have no room for them. Then they bring the one they were laid out with.
  const bare = !shot.layers.some((l) => l.type === 'text' && l.id in known.layers)
  const crowded = bare && !isPlanned(shot) && meets(next, to, added) && !meets(laid, to, added)
  return crowded ? recomposed({ ...laid, compositions: rest, fitted: false, turned: false }, sharedTurn) : next
}

/** Whether one of these words lies on a device. */
const meets = (shot: Shot, aspect: number, ids: string[]) => wordsOnDevices(shot, aspect).some((l) => ids.includes(l.id))

/**
 * Keeps every shot composed for the frame it is in after an edit, whoever made
 * it. What people place by hand in a format stays in that format. `start` is
 * the project before the undo step this edit belongs to.
 */
export function keepComposed(before: Project, after: Project, fit: Fit, start = before): Project {
  // While a size is dragged every step is tiny, so what counts is how far it is from where the drag began.
  const sizing = shapeOf(before.canvas) !== shapeOf(after.canvas)
  const [from, to] = [shapeOf((sizing ? start : before).canvas), shapeOf(after.canvas)]
  const moved = !sameShape(from, to)
  let changed = false
  const shots = after.shots.map((shot) => {
    const [old, first] = [before, start].map(({ shots }) => shots.find((s) => s.id === shot.id))
    const next = keep(shot, old, first ?? old)
    changed ||= next !== shot
    return next
  })
  return changed ? { ...after, shots } : after

  function keep(shot: Shot, old: Shot | undefined, first: Shot | undefined): Shot {
    // Shots that arrive together with the format were made for it.
    if (sizing && (!old || !sameComposition(old, shot))) return shot
    if (sizing) {
      const origin = shot === old && first ? first : shot
      return moved ? reshapeShot(origin, from, to, fit) : origin
    }
    if (shot === old) return shot
    if (!shot.compositions.length) return old && !shot.turned && isTurnedByHand(old, shot) ? { ...shot, turned: true } : shot
    // A new shot made from another one may have left its movement behind.
    if (!old || !first) {
      return refitShot({ ...shot, compositions: shot.compositions.map((c) => withoutStale(c, shot)) }, to, fit)
    }
    // An edit that took care of the other compositions knows better.
    if (shot.compositions !== old.compositions) return shareOpening(old, shot, to)
    const mirrored = first.compositions.length === shot.compositions.length ? first : old
    const edit = shareEdit(mirrored, shot, to)
    const kept = edit.compositions === shot.compositions && edit.turned === shot.turned && edit.fitted === shot.fitted
    const next = kept ? shot : { ...shot, ...edit }
    if (!next.fitted) return next
    // Asking for a fresh layout, camera included, is no placement by hand.
    if (!old.fitted) return recomposed(fitted(next, to, fit), sharedTurn)
    return sameComposition(old, next) ? refitShot(next, to, fit) : { ...next, fitted: false }
  }
}

const withoutStale = (c: Composition, shot: Shot): Composition => ({
  ...c,
  tracks: only(c.tracks, (path) => path in shot.tracks),
})

/** The shape of frame whose layout the current one could take over, if somebody has placed things by hand in both. */
export function layoutSource({ canvas, shots }: Project): number | null {
  const shot = shots.find((s) => !s.fitted && s.compositions.length)
  return shot ? sourceFor(recomposed(shot, heldTurn), shapeOf(canvas)).aspect : null
}

/**
 * Forgets what was placed by hand in a format, by default the current one.
 * `keepComposed` lays those shots out again, now or when that format comes.
 */
export function recompose(project: Project, aspect = shapeOf(project.canvas)): Project {
  const here = sameShape(shapeOf(project.canvas), aspect)
  const forget = (s: Shot): Shot => {
    if (here) return { ...s, fitted: s.compositions.length > 0 }
    // Without the shape it came from, a shot is laid out from the way it stands now.
    const compositions = s.compositions.filter((c) => !sameShape(c.aspect, aspect))
    return { ...s, compositions, fitted: s.fitted && compositions.length > 0 }
  }
  return { ...project, shots: project.shots.map(forget) }
}

/** Whether a frame is so much higher than wide that a wide device is small in it unless it leaves the picture. */
export const isTall = (aspect: number) => aspect * 1.2 < 1.001

/** Pages wider than that for their height have a side to spare. */
const WIDE = 1.05
/** Less than that of a page outside is nothing anybody misses. */
export const HAIR = 0.04

/** Whether a shot was laid out for the shape it is in from another one. */
const isLaidOut = (shot: Shot) => shot.compositions.length > 0 && !isHome(shot)

/** Whether a shot has one wide device that can stand in a frame in more than one way. Planned moves go to parts of its page. */
function isCroppable(shot: Shot, aspect: number): boolean {
  const [device, second] = shot.devices.filter((d) => d.visible)
  if (!device || second || isPlanned(shot) || !isTall(aspect)) return false
  const { width, height } = screenSize(device)
  return width / height >= WIDE
}

/**
 * How a wide device stands in a tall frame, for whoever may choose: whole, or so close that a side of its page or a part of
 * its body is outside all along. Null where there is nothing to choose, as in the shape the shot was made in.
 */
export function cropOf(shot: Shot, aspect: number): Crop['as'] | null {
  if (!isLaidOut(shot) || !isCroppable(shot, aspect)) return null
  const cut = pageCut(shot, aspect)
  if (!cut) return null
  const times = moves(shot) ? looks(shot) : [0]
  const isIn = times.some((t) => reach(coverage(shot, aspect, t)) < 1 + HAIR)
  return isIn && cut.left <= HAIR && cut.right <= HAIR ? 'whole' : 'closer'
}

/**
 * Has wide devices stand as somebody wants them in a format, which remembers it. `keepComposed` lays those shots out for
 * it again, now or when that format comes. In the current one those placed by hand stay as they are but for the `ids`.
 */
export function withCrop(project: Project, as: Crop['as'], ids: readonly string[], aspect = shapeOf(project.canvas)): Project {
  const here = sameShape(shapeOf(project.canvas), aspect)
  const other = (c: { aspect: number }) => !sameShape(c.aspect, aspect)
  const chosen = (s: Shot): Shot => {
    const isOpen = here ? isLaidOut(s) && (s.fitted || ids.includes(s.id)) : !s.compositions.some((c) => c.home && !other(c))
    if (!isOpen || !isCroppable(s, aspect)) return s
    const crops = [...s.crops.filter(other), { aspect, as }].slice(-MOST_SHAPES)
    return here ? { ...s, crops, fitted: true } : { ...s, crops, compositions: s.compositions.filter(other) }
  }
  return { ...project, shots: project.shots.map(chosen) }
}

/** The same edit in the time of every composition of a shot. */
export const retimed = (shot: Shot, change: (tracks: Tracks) => Tracks): Pick<Shot, 'tracks' | 'compositions'> => ({
  tracks: change(shot.tracks),
  compositions: shot.compositions.map((c) => ({ ...c, tracks: change(c.tracks) })),
})
