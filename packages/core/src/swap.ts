import { evaluateShot, getPath, setPath } from './anim'
import { resolveCamera } from './camera'
import { deviceInfo } from './catalog'
import { type Area, type Box, coverage, face, layerArea, outline, reach, steppedTo } from './coverage'
import type { DeviceFamily } from './devices/types'
import { compositionOf, isApart, sharedTurn, withComposition } from './formats'
import { deviceFrame, deviceToWorld, groundHeight, isTurned, lowest, shotFraming } from './framing'
import { type View, keeper, looks, touches, zoomToKeep } from './inside'
import { limitsOf } from './limits'
import type { DeviceInstance, Shot } from './schema'
import { groundEnd, meetsGround, skyKept } from './skyline'
import { RAD, add, clamp, cross, sub, unit } from './vec'

/** Changing the hardware in a shot without spoiling the picture. */

const ON_THEIR_BACK = new Set<DeviceFamily>(['phone', 'foldable', 'tablet', 'flat'])

/** Phones and tablets are laid on a table. Laptops, watches, displays and televisions are photographed as they stand. */
export const canLie = (model: string) => model !== 'tv' && ON_THEIR_BACK.has(deviceInfo(model).family)

/** Leaning back further than this counts as lying: seen from the front there would be nothing but an edge. */
export const isLying = ({ rotation }: Pick<DeviceInstance, 'rotation'>) => rotation[0] <= -45

/** From here up the camera sees the top edge of whatever stands. */
const STEEP = 50
/** Camera height for hardware that has just been stood up. */
const LEVEL = 14
/** Half of the frame, less a margin. */
const ROOM = 0.86
/** How low a camera gets over the ground, as its height over its distance. Seen like this a keyboard is still one. */
const LOW = 0.07

const channels = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16))

/** The finish that looks most like the one before, or the same one where the hardware comes in it. */
export function closestFinish(from: Pick<DeviceInstance, 'model' | 'finish'>, model: string): string {
  const { finishes } = deviceInfo(model)
  if (finishes.some((f) => f.id === from.finish)) return from.finish
  const now = deviceInfo(from.model).finishes.find((f) => f.id === from.finish)
  if (!now) return finishes[0].id
  const wanted = channels(now.swatch)
  const off = (hex: string) => Math.hypot(...channels(hex).map((v, i) => v - wanted[i]))
  return finishes.reduce((a, b) => (off(b.swatch) < off(a.swatch) ? b : a)).id
}

/** Changes a number at every key it has. */
function rekeyed(shot: Shot, path: string, change: (v: number, t: number) => number): Shot {
  const keys = shot.tracks[path]
  if (!keys) return shot
  return { ...shot, tracks: { ...shot.tracks, [path]: keys.map((k) => ({ ...k, v: change(k.v as number, k.t) })) } }
}

/** Changes a number wherever it is stored: the plain value and every key. */
export const adjust = (shot: Shot, path: string, change: (v: number) => number): Shot =>
  rekeyed(setPath(shot, path, change(getPath(shot, path) as number)), path, change)

/** Strength of blur that leaves the whole of a wide screen readable. */
const READABLE = 0.8

/** Limits the blur for a laptop in the place of a phone: what is a soft edge on one is half the page on the other. */
export function sharpened(shot: Shot, from: string, to: string): Shot {
  if (canLie(to) || !canLie(from)) return shot
  return adjust(shot, 'focus.strength', (v) => Math.min(v, READABLE))
}

/** Zooms out until the devices are in the picture again, around the spot they were at. */
export function reframe(shot: Shot, aspect: number, before: Box): Shot {
  let next = shot
  for (let i = 0; i < 8; i++) {
    const box = coverage(next, aspect)
    const shrink = Math.min(1, ROOM / Math.max(box.halfWidth, box.halfHeight))
    const rest = (half: number) => Math.max(0, 0.94 - Math.min(half, ROOM))
    const dx = box.x - clamp(before.x, -rest(box.halfWidth), rest(box.halfWidth))
    const dy = box.y - clamp(before.y, -rest(box.halfHeight), rest(box.halfHeight))
    if (shrink > 0.999 && Math.abs(dx) + Math.abs(dy) < 1e-3) break
    if (shrink < 0.999) next = adjust(next, 'camera.zoom', (v) => Math.max(0.05, v * shrink))
    next = shifted(next, aspect, dx, dy)
  }
  return tidied(next)
}

/** Moves the camera, so that everything goes the other way by that much of half the picture at `t`. */
export function shifted(shot: Shot, aspect: number, dx: number, dy: number, t = 0): Shot {
  // Pan is measured in sizes of the device, which is what a radius of 1 gives.
  const { position, target, up, fov, distance } = resolveCamera(evaluateShot(shot, t).camera, [0, 0, 0], 1, aspect)
  const right = unit(cross(sub(target, position), up))
  const half = Math.tan(fov / 2) * distance
  const shift = add(add([0, 0, 0], right, dx * half * aspect), up, dy * half)
  return ['X', 'Y', 'Z'].reduce((s, axis, k) => adjust(s, `camera.pan${axis}`, (v) => v + shift[k]), shot)
}

/** What a camera is after: how many times larger the devices should be than they are, and how far they then go. */
interface Aim {
  larger(seen: Box): number
  off(seen: Box, zoom: number): [dx: number, dy: number]
}

/** How much larger or smaller one careful step makes things. */
const CAREFUL = 1.2

/**
 * Zooms and pans in `steps` until the devices are where they should be. In a ribbon of a frame something that lies flat
 * would only be large enough with the camera inside it. Then this goes closer bit by bit, as far as it can be seen.
 */
export function approached(shot: Shot, aspect: number, steps: number, { larger, off }: Aim): Shot {
  const step = (s: Shot, most: number) => {
    const seen = coverage(s, aspect)
    const wanted = larger(seen)
    const zoom = wanted > 0 ? clamp(wanted, 1 / most, most) : 1 / most
    return shifted({ ...s, camera: { ...s.camera, zoom: s.camera.zoom * zoom } }, aspect, ...off(seen, zoom))
  }
  const [least, most] = limitsOf('camera.zoom')
  const isSound = (s: Shot) => s.camera.zoom >= least && s.camera.zoom <= most && larger(coverage(s, aspect)) > 0.9
  let next = shot
  for (let i = 0; i < steps; i++) next = step(next, Number.POSITIVE_INFINITY)
  if (isSound(next)) return next
  let best = shot
  next = shot
  for (let i = 0; i < 4 * steps; i++) {
    next = step(next, CAREFUL)
    if (isSound(next)) best = next
  }
  return best
}

/** As few digits as the panel shows, and never larger, or something would touch the edge again. */
export const readableZoom = (zoom: number) => (zoom < 0.1 ? Number(zoom.toFixed(3)) : Math.floor(zoom * 100 + 1e-6) / 100)

/** Zoom and pan with as many digits as somebody would write. */
export const tidied = (shot: Shot) =>
  ['panX', 'panY', 'panZ'].reduce(
    (s, f) => adjust(s, `camera.${f}`, (v) => Number(v.toFixed(3))),
    adjust(shot, 'camera.zoom', readableZoom),
  )

/** Zooms out while what is in the middle of the picture stays there. */
const stepBack = (shot: Shot, zoom: number) =>
  ['panX', 'panY', 'panZ'].reduce(
    (s, f) => adjust(s, `camera.${f}`, (v) => v / zoom),
    adjust(shot, 'camera.zoom', (v) => v * zoom),
  )

/** Middle of what is in the picture of something that reaches `half` to both sides. */
const middle = (at: number, half: number) => (Math.max(at - half, -1) + Math.min(at + half, 1)) / 2

/**
 * Steps back from a detail that shows less of the new hardware than of the old, until it is as much, in the same place.
 * What fills a wide picture with a laptop leaves hardly anything of a phone.
 */
function recrop(before: Shot, after: Shot, deviceId: string, aspect: number): Shot {
  const was = face(before, deviceId, aspect)
  if (!was) return after
  const enough = (shot: Shot) => face(shot, deviceId, aspect)!.share >= was.share - 0.05
  const top = ({ y, halfHeight }: Box) => y + halfHeight
  const foot = ({ y, halfHeight }: Box) => y - halfHeight
  // An upper edge that was in the picture is again.
  const edged = top(was.box) <= 1
  if (enough(after)) {
    const { box } = face(after, deviceId, aspect)!
    const words = evaluateShot(before, 0).layers.filter((l) => l.visible).map((l) => layerArea(l, aspect))
    const covers = words.some((area) => touches(area, box) && !touches(area, was.box))
    // The edge towards the words comes back to where it was, or the new hardware lies over them.
    const edge = edged ? top : foot
    return covers && Math.abs(edge(was.box)) <= 1 ? tidied(shifted(after, aspect, 0, edge(box) - edge(was.box))) : after
  }
  const spot = ({ x, y, halfWidth, halfHeight }: Box) => [middle(x, halfWidth), edged ? y + halfHeight : middle(y, halfHeight)]
  const [x, y] = spot(was.box)
  let next = after
  for (let zoom = 1; zoom > 0.35; zoom -= 0.03) {
    next = stepBack(after, zoom)
    for (let i = 0; i < 4; i++) {
      const [isX, isY] = spot(face(next, deviceId, aspect)!.box)
      next = shifted(next, aspect, isX - x, isY - y)
    }
    if (enough(next)) break
  }
  return tidied(next)
}

/** The part of a box that is in the picture. */
function inFrame({ x, y, halfWidth, halfHeight }: Box): Box {
  const [left, right] = [Math.max(-1, x - halfWidth), Math.min(1, x + halfWidth)]
  const [bottom, top] = [Math.max(-1, y - halfHeight), Math.min(1, y + halfHeight)]
  return { x: (left + right) / 2, y: (bottom + top) / 2, halfWidth: (right - left) / 2, halfHeight: (top - bottom) / 2 }
}

/** Whether nothing of a box is in the picture. */
const isOutside = ({ x, y, halfWidth, halfHeight }: Box) => Math.max(Math.abs(x) - halfWidth, Math.abs(y) - halfHeight) >= 1

/** Share of a device that is missed when the frame cuts it off, and not taken for a crop. */
const SLIVER = 0.06
/** Kept free around words beside a device, in heights of the frame. */
const GAP = 0.05
/** As close to the edge of the frame as a device comes that is whole in the picture. */
const EDGE = 0.92
/** Part of the front of a device that has to be in the picture for it to be of the whole device, not of a detail. */
const WHOLE = 0.5
/** Share of the room that the hardware before took up, below which another one is lost in the picture. */
const LOST = 0.5
/** How far a device may be into the gap around words. The camera does not stop to a hair. */
const TOUCH = 0.01
/** How many times the room of a phone something broader takes up at the most to be as high as that was. */
const BROADER = 2.5

const widened = ({ x0, y0, x1, y1 }: Area, x: number, y: number): Area => ({ x0: x0 - x, y0: y0 - y, x1: x1 + x, y1: y1 + y })

/**
 * Gives other hardware the place in the picture that was made for the hardware `before`: as much of it, around the same
 * spot and no higher up unless it would be lost there, cut off no further, and off the words it was off. `t` is the
 * moment the picture is judged at.
 */
export function takePlace(before: Shot, after: Shot, deviceId: string, aspect: number, t = 0): Shot {
  const was = staged(before)
  const place = placer(was, deviceId, aspect, t)
  const put = (is: Shot) => travelled(was, place(is), deviceId, t)
  const times = wholeIn(was, after, deviceId, aspect)
  const shot = filmed(after, (is) =>
    meetsGround(was, aspect, t)
      ? heldLow({ shot: was, aspect }, { shot: underSky(was, is, put, aspect, t), aspect }, t, times)
      : overGround(was, held(put(is), aspect, t, times), aspect),
  )
  return skyKept({ shot: before, aspect }, { shot, aspect }, t)
}

/** Fields that decide where things are in the picture. */
const STAGING = /^(camera|devices|layers|set)\./
/** A shot without the keys of its colours and light. Working those out at every moment takes most of the time. */
const staged = (shot: Shot): Shot => ({
  ...shot,
  tracks: Object.fromEntries(Object.entries(shot.tracks).filter(([path]) => STAGING.test(path))),
})

/** Gives a shot another camera, which `search` finds looking at nothing but where things are. */
function filmed(shot: Shot, search: (shot: Shot) => Shot): Shot {
  const { camera, tracks } = search(staged(shot))
  return { ...shot, camera, tracks: { ...shot.tracks, ...tracks } }
}

/** `takePlace` as far as the picture goes, for any camera to begin with. It can be under the ground after it. */
function placer(before: Shot, deviceId: string, aspect: number, t: number): (after: Shot) => Shot {
  const then = { ...evaluateShot(before, t), tracks: {} }
  const all = coverage(then, aspect)
  const was = inFrame(all)
  if (!(was.halfWidth > 0 && was.halfHeight > 0) || face(then, deviceId, aspect)!.share < WHOLE) return (after) => after
  const top = was.y + was.halfHeight
  /** Whether the frame cuts off more than `most` of a box, one way or any, given the part that is in it. */
  const cut = (half: number, seen: number, most = 1e-6) => seen < half * (1 - most)
  const whole = (box: Box, seen: Box, most?: number) =>
    !cut(box.halfWidth, seen.halfWidth, most) && !cut(box.halfHeight, seen.halfHeight, most)
  const clear = then.layers
    .filter((l) => l.visible)
    .map((l) => layerArea(l, aspect))
    // With a gap, or without one where there was none.
    .map((area) => [widened(area, GAP / aspect, GAP), area].find((a) => !touches(a, all)))
    .filter((area) => !!area)
  // Something that was cut off a little may be again, but gets no larger than that.
  const [sides, ends] = [cut(all.halfWidth, was.halfWidth), cut(all.halfHeight, was.halfHeight)]
  const wide = sides ? all.halfWidth : Math.max(ROOM, all.halfWidth)
  const high = ends ? all.halfHeight : Math.max(ROOM, all.halfHeight)
  /** Whether nothing but the frame limits how large it gets. */
  const roomy = !sides && !ends && !then.layers.some((l) => l.visible)
  /** Where the middle of a box goes across, and half of what there is beside words. */
  let across = (_half: number) => was.x
  let beside = Infinity
  /** Where the middle of something that is so high goes, and how high something of this shape gets for it. */
  let down = (half: number) => Math.min(was.y, top < 1 ? top - half : 1)
  let hung = (_shape: number) => high
  // What was whole from side to side stays so. Beside words it gains in width where they leave room.
  if (!sides) {
    const words = clear.filter(({ y0, y1 }) => 1 - 2 * y1 < top && 1 - 2 * y0 > all.y - all.halfHeight)
    const stops = words.flatMap(({ x0, x1 }) => [2 * x0 - 1, 2 * x1 - 1])
    const left = Math.max(-Math.max(EDGE, all.halfWidth - all.x), ...stops.filter((x) => x < all.x))
    const right = Math.min(Math.max(EDGE, all.halfWidth + all.x), ...stops.filter((x) => x > all.x))
    beside = (right - left) / 2
    across = (half) => clamp(was.x, left + half, right - half)
  }
  // The same from top to bottom. It hangs from its top, so what it gains in height it gains below.
  if (!ends) {
    const floor = -Math.max(EDGE, all.halfHeight - all.y)
    const least = LOST * was.halfWidth * was.halfHeight
    hung = (shape) => Math.min(high, Math.max((top - floor) / 2, Math.sqrt(least / shape)))
    down = (half) => Math.max(floor + half, Math.min(was.y, top - half))
  }
  return (after) => {
    let next = after
    let most = Infinity
    for (let i = 0; i < 24; i++) {
      const box = coverage(next, aspect, t)
      const is = inFrame(box)
      if (!(is.halfWidth > 0 && is.halfHeight > 0)) return after
      const even = Math.sqrt((was.halfWidth * was.halfHeight) / (is.halfWidth * is.halfHeight))
      // A phone leaves most of a wide picture empty. A laptop with no more room than that would look far away.
      const share = roomy ? clamp(was.halfHeight / is.halfHeight, even, even * Math.sqrt(BROADER)) : even
      // What ran off the frame and no longer does needs a margin. To miss a sliver would look like a mistake.
      const room =
        (sides || ends) && whole(box, is, SLIVER)
          ? ROOM / Math.max(box.halfWidth, box.halfHeight)
          : Math.min(wide / box.halfWidth, hung(box.halfWidth / box.halfHeight) / box.halfHeight)
      const scale = clamp(Math.min(share, room, beside / box.halfWidth, most), 0.5, 2)
      const dx = is.x - across(is.halfWidth * scale)
      const dy = is.y - down(is.halfHeight * scale)
      const covers = clear.some((area) => touches(widened(area, -TOUCH, -TOUCH), box))
      if (Math.abs(scale - 1) < 0.01 && Math.abs(dx) + Math.abs(dy) < 0.01) {
        if (!covers) break
        // It stays this much smaller, or the next round would undo it.
        most = 0.94
      } else if (most < 1) most = 1
      next = shifted(adjust(next, 'camera.zoom', (v) => clamp(v * scale, 0.05, 40)), aspect, dx, dy, t)
    }
    return tidied(next)
  }
}

/** Lets a device that moves by itself go as far across the picture as the one `before`, to where it is at `t`. */
function travelled(before: Shot, shot: Shot, deviceId: string, t: number): Shot {
  const [was, is] = [before, shot].map((s) => evaluateShot(s, t))
  const at = is.devices.find((d) => d.id === deviceId)!.position
  const further = was.camera.zoom / is.camera.zoom
  return at.reduce(
    (s, to, axis) => rekeyed(s, `devices.${deviceId}.position.${axis}`, (v) => Number((to + (v - to) * further).toFixed(4))),
    shot,
  )
}

/** From this zoom on a picture is about a detail, which the camera stays close to. */
export const CLOSE = 2.4
/** So is one of hardware this many times as large as the frame, whatever the zoom, which counts from the short side. */
const LARGE = 1.8
const FRAMING = ['camera.zoom', 'camera.panX', 'camera.panY']

/** Whether the camera is so close to a device that the picture is about a detail of it. */
function isDetail(shot: Shot, aspect: number, t: number): boolean {
  const { halfWidth, halfHeight } = coverage(shot, aspect, t)
  return evaluateShot(shot, t).camera.zoom * Math.min(1, aspect) >= CLOSE || Math.max(halfWidth, halfHeight) >= LARGE
}

/** Brings the keys of a camera closer to the picture it has at `t`, each by the share that `by` has for its moment. */
function drawn(shot: Shot, aspect: number, t: number, by: Map<number, number>): Shot {
  const { zoom } = evaluateShot(shot, t).camera
  const home = coverage(shot, aspect, t)
  let next = rekeyed(shot, 'camera.zoom', (v, at) => v * Math.min(1, zoom / v) ** by.get(at)!)
  for (const [path, axis] of [['camera.panX', 'x'], ['camera.panY', 'y']] as const)
    next = rekeyed(next, path, (v, at) => {
      const { camera } = evaluateShot(next, at)
      const { distance, fov } = resolveCamera(camera, [0, 0, 0], 1, aspect)
      const [half, angle] = axis === 'x' ? [aspect, camera.yaw] : [1, camera.pitch]
      const off = (coverage(next, aspect, at)[axis] - home[axis]) * half * Math.tan(fov / 2) * distance
      return v + (off * by.get(at)!) / Math.max(0.3, Math.cos(angle * RAD))
    })
  return next
}

/**
 * Moments of a film at which other hardware is to be whole in the picture. A phone that runs off the top while the
 * camera backs away from it looks meant, a laptop that runs off a side does not. A film that goes close to a detail is
 * about that, and one that a device comes into from outside begins without it. Those stay as they are.
 */
function wholeIn(before: Shot, after: Shot, deviceId: string, aspect: number): number[] {
  const [from, to] = [before, after].map((s) => s.devices.find((d) => d.id === deviceId)!)
  if (deviceInfo(from.model).family === deviceInfo(to.model).family && isTurned(from) === isTurned(to)) return []
  const times = looks(before)
  return times.some((at) => isDetail(before, aspect, at) || isOutside(coverage(before, aspect, at))) ? [] : times
}

/**
 * Keeps devices whole at some moments of a film in which they are whole at `t`. The camera begins closer to where it is
 * then, by no more than that takes. `settle` is what else has to be done to a camera that moved.
 */
function held(shot: Shot, aspect: number, t: number, moments: number[], settle = (s: Shot) => s): Shot {
  const times = [...new Set(FRAMING.flatMap((path) => (shot.tracks[path] ?? []).map((k) => k.t)))]
  const reached = (s: Shot, at: number) => reach(coverage(s, aspect, at))
  const edge = Math.max(EDGE, reached(shot, t))
  if (!times.length || !moments.length || edge > 1) return shot
  const by = new Map(times.map((at) => [at, 0]))
  let next = shot
  for (let i = 0; i < 20; i++) {
    const out = moments.filter((at) => reached(next, at) > edge + 1e-6)
    const near = new Set(out.map((at) => times.reduce((a, b) => (Math.abs(b - at) < Math.abs(a - at) ? b : a))))
    if ([...near].every((at) => by.get(at) === 1)) break
    for (const at of near) by.set(at, Math.min(1, by.get(at)! + 0.1))
    next = settle(drawn(shot, aspect, t, by))
  }
  return next === shot ? shot : tidied(next)
}

/** The same in front of a painted sky, which the ground goes on to meet as it did `before`. */
function heldLow(before: View, { shot, aspect }: View, t: number, moments: number[]): Shot {
  const next = held(shot, aspect, t, moments, (s) => steadied(shot, s, aspect, t))
  if (next === shot) return shot
  return risen(levelled(before, { shot: next, aspect }, t), aspect, t, Math.min(LOW, clearance(shot, aspect)))
}

/** How far below the end of a sky the ground may end before a gap shows between them. */
const SEAM = 0.004
/** How far below the middle of the picture a device goes for a sky, in halves of its height. */
const SUNK = 0.24

/**
 * `takePlace` in front of a sky that was painted down to where the ground ends. A camera that looks down from higher up
 * moves that end across the picture, so it rises without tilting, as long as the device can go down in the picture for it.
 */
function underSky(before: Shot, after: Shot, put: (shot: Shot) => Shot, aspect: number, t: number): Shot {
  const foot = ({ y, halfHeight }: Box) => y - halfHeight
  const floor = foot(coverage(before, aspect, t))
  const tilt = after.camera.pitch - before.camera.pitch
  const keep = keeper({ shot: before, aspect }, looks(before))
  const least = Math.min(LOW, clearance(before, aspect))
  for (let up = 0; up < 40; up += 0.5) {
    const placed = put(adjust(after, 'camera.pitch', (v) => v - tilt + up))
    const zoom = keep({ shot: placed, aspect }, 0.5, steppedTo)
    const level = steadied(before, stepBack(placed, zoom), aspect, t)
    const next = risen(level, aspect, t, least)
    if (next === level) return level
    const [was, is] = [level, next].map((s) => coverage(s, aspect, t))
    if (foot(is) >= Math.min(foot(was), floor) && is.y >= Math.min(was.y, -SUNK)) return next
  }
  return overGround(before, put(after), aspect)
}

/**
 * Raises the camera without tilting it by a share of its distance, the same one or that of the moment, so that in a film
 * everything goes down in the picture as far at each key. `t` is the moment that counts where nothing moves up or down.
 */
function lifted(shot: Shot, aspect: number, by: number | ((at: number) => number), t: number): Shot {
  const path = 'camera.panY'
  const share = typeof by === 'number' ? () => by : by
  // Pan is measured in sizes of the device, which is what a radius of 1 gives.
  const up = (at: number) => share(at) * resolveCamera(evaluateShot(shot, at).camera, [0, 0, 0], 1, aspect).distance
  return rekeyed(setPath(shot, path, shot.camera.panY + up(t)), path, (v, at) => v + up(at))
}

/**
 * Moves the camera up and down over the length of a film as it did `before`, so that the ground goes on to end in one place.
 * How high a move is depends on the hardware it was made for. What is in the picture at `t` stays where it is.
 */
function steadied(before: Shot, shot: Shot, aspect: number, t: number): Shot {
  const higher = overGroundAt(shot, aspect, t) - overGroundAt(before, aspect, t)
  return lifted(shot, aspect, (at) => overGroundAt(before, aspect, at) + higher - overGroundAt(shot, aspect, at), t)
}

/** How much higher a camera is tried, in shares of its distance, to see what becomes of the horizon. */
const PROBE = 0.01

/**
 * Lets the ground go on to end in one place for a camera that begins closer to a device than it did `before`. Being as
 * high over the ground for its distance does not do then, because the end of the ground does not come closer with it.
 */
function levelled(before: View, { shot, aspect }: View, t: number): Shot {
  const end = (s: Shot, at: number) => groundEnd(s, aspect, at)
  const was = (at: number) => groundEnd(before.shot, before.aspect, at)
  const moved = end(shot, t) - was(t)
  let next = shot
  for (let i = 0; i < 2; i++) {
    const higher = lifted(next, aspect, PROBE, t)
    const by = (at: number) => (was(at) + moved - end(next, at)) / (end(higher, at) - end(next, at))
    next = lifted(next, aspect, (at) => PROBE * clamp(by(at) || 0, -5, 5), t)
  }
  return next
}

/** Lifts the camera until its `clearance` is `least`. */
function risen(shot: Shot, aspect: number, t: number, least: number): Shot {
  let next = shot
  for (let i = 0; i < 4; i++) {
    const short = least - clearance(next, aspect)
    if (short <= 0) break
    // A little too far, because the last digits go.
    next = tidied(lifted(next, aspect, short + 0.001, t))
  }
  return next
}

/** Steps between the lowest and the highest place of a camera that are tried. */
const HEIGHTS = 24

/**
 * Keeps the ground under a painted sky in a frame of another shape. The horizon stays where it is in the picture, while a
 * device that gets smaller goes up and leaves the ground. The camera rises for it, as high as it was `before` at the most
 * and no higher than the ground still ends where the sky does. What was whole in the picture all along still is.
 */
export function groundKept(before: View, after: View, t = 0): Shot {
  const { shot, aspect } = after
  if (!meetsGround(before.shot, before.aspect, t)) return shot
  const end = groundEnd(before.shot, before.aspect, t)
  const short = Math.min(LOW, clearance(before.shot, before.aspect)) - clearance(shot, aspect)
  const heights = Array.from({ length: HEIGHTS + 1 }, (_, i) => Math.max(0, short) - (Math.abs(short) * i) / HEIGHTS)
  const best = heights.find((by) => groundEnd(lifted(shot, aspect, by, t), aspect, t) <= end + SEAM) ?? heights[HEIGHTS]
  const next = tidied(lifted(shot, aspect, best, t))
  const whole = looks(shot).filter((at) => reach(coverage(before.shot, before.aspect, at)) <= 1)
  return heldLow(before, { shot: next, aspect }, t, whole)
}

/** How steeply the camera looks down on the ground under a device: its height over its distance. */
function overGroundAt(shot: Shot, aspect: number, t: number): number {
  const now = evaluateShot(shot, t)
  const { anchor, radius } = shotFraming(now, aspect)
  const { position, distance } = resolveCamera(now.camera, anchor, radius, aspect)
  return (position[1] - groundHeight(now)) / distance
}

/** The same at its lowest. */
const clearance = (shot: Shot, aspect: number) => Math.min(...looks(shot).map((t) => overGroundAt(shot, aspect, t)))

/** Lifts a camera that would now look at a laptop, or at anything on a floor, from under the ground. */
function overGround(before: Shot, after: Shot, aspect: number): Shot {
  const stands = after.devices.some((d) => !canLie(d.model))
  if (!stands && after.set.id === 'none') return after
  const least = stands ? LOW : Math.min(LOW, clearance(before, aspect))
  let next = after
  for (let i = 0; i < 40 && clearance(next, aspect) < least; i++) next = adjust(next, 'camera.pitch', (v) => Math.min(89.9, v + 1))
  return next
}

/** Stands a device up. How far it was spun on the table becomes the way it faces. */
function standUp(shot: Shot, id: string): Shot {
  const path = `devices.${id}.rotation`
  const { [`${path}.0`]: _, [`${path}.2`]: spun, ...tracks } = shot.tracks
  const spin = getPath(shot, `${path}.2`) as number
  let next: Shot = { ...shot, tracks }
  if (spun && !tracks[`${path}.1`]) {
    const facing = getPath(shot, `${path}.1`) as number
    next.tracks = { ...tracks, [`${path}.1`]: spun.map((k) => ({ ...k, v: facing + (k.v as number) })) }
    next = setPath(next, `${path}.1`, facing + spin)
  } else next = adjust(next, `${path}.1`, (v) => v + spin)
  return setPath(setPath(next, `${path}.0`, 0), `${path}.2`, 0)
}

/** Keeps hardware on the ground where a phone unfolded. That one comes down as it folds, and any other would sink in. */
function unsunk(shot: Shot, id: string): Shot {
  const { [`devices.${id}.position.1`]: height, ...tracks } = shot.tracks
  const stands = getPath(shot, `devices.${id}.position.1`) as number
  const follows = `devices.${id}.pose.unfold` in tracks && height?.every((k) => (k.v as number) <= stands)
  return follows ? { ...shot, tracks } : shot
}

/** Left and right end of a device as it stands in the world, and its front and back. */
function footprint(d: DeviceInstance) {
  const points = outline(d.model, { strap: d.pose.strap }).map((p) => deviceToWorld(d, p))
  const span = (axis: 0 | 2) => [Math.min(...points.map((p) => p[axis])), Math.max(...points.map((p) => p[axis]))]
  const [[left, right], [back, front]] = [span(0), span(2)]
  return { left, right, back, front }
}

/** Moves a device that has grown aside, as far as it takes to keep the distance it had to its neighbours. */
function makeRoom(shot: Shot, before: DeviceInstance): Shot {
  const now = shot.devices.find((d) => d.id === before.id)!
  const [old, own] = [footprint(before), footprint(now)]
  let by = 0
  for (const other of shot.devices) {
    if (other === now || !other.visible) continue
    const o = footprint(other)
    if (own.back >= o.front || own.front <= o.back) continue
    if (old.left >= o.right) by = Math.max(by, old.left - own.left)
    else if (old.right <= o.left) by = Math.min(by, old.right - own.right)
  }
  return by ? adjust(shot, `devices.${before.id}.position.0`, (v) => Number((v + by).toFixed(3))) : shot
}

export interface Hardware {
  model: string
  /** Left out, the new hardware comes in the finish closest to the old one. */
  finish?: string
  orientation?: DeviceInstance['orientation']
}

type Held = Pick<DeviceInstance, 'model' | 'orientation'>

/** Whether two devices are the same model, held the same way. */
export const isAlike = (a: Held, b: Held) => a.model === b.model && isTurned(a) === isTurned(b)

/** `swapDevice` for the shape the frame has now. */
export const exchange = (shot: Shot, deviceId: string, hardware: Hardware, aspect: number): Shot => {
  const next = exchanged(shot, deviceId, hardware, aspect)
  const [was, is] = [shot, next].map((s) => s.devices.find((d) => d.id === deviceId))
  if (!was || !is || isAlike(was, is)) return next
  return skyKept({ shot, aspect }, { shot: filmed(next, (s) => overGround(staged(shot), s, aspect)), aspect })
}

function exchanged(shot: Shot, deviceId: string, hardware: Hardware, aspect: number): Shot {
  const before = shot.devices.find((d) => d.id === deviceId)
  if (!before) return shot
  const { model, finish = closestFinish(before, model), orientation = before.orientation } = hardware
  const swapped = { ...before, model, finish, orientation }
  const put = (d: DeviceInstance): Shot => ({ ...shot, devices: shot.devices.map((x) => (x === before ? d : x)) })
  let next = put(swapped)
  if (before.model === model && before.orientation === orientation) return next

  next = unsunk(next, deviceId)
  const { pitch } = evaluateShot(shot, 0).camera
  const tip = `devices.${deviceId}.rotation.0`
  if (isLying(before) && !canLie(model)) {
    next = standUp(next, deviceId)
    if (pitch > LEVEL) next = adjust(next, 'camera.pitch', (v) => clamp(v + LEVEL - pitch, 0, 40))
  } else if (pitch >= STEEP && !canLie(before.model) && canLie(model) && !shot.tracks[tip]) {
    next = setPath(next, tip, -90)
  } else if (shot.set.id !== 'none' && !canLie(model)) {
    // A phone leans in the snow. What has a base of its own stands on it.
    for (const axis of [0, 2]) {
      const lean = `devices.${deviceId}.rotation.${axis}`
      if (!shot.tracks[lean]) next = setPath(next, lean, 0)
    }
  }

  const alone = shot.devices.length < 2
  if (alone) {
    // The camera follows it in sizes of the device, so it travels as many of its own as the one before.
    const grown = deviceFrame(swapped).radius / deviceFrame(before).radius
    for (const [axis, at] of before.position.entries())
      next = rekeyed(next, `devices.${deviceId}.position.${axis}`, (v) => Number((at + (v - at) * grown).toFixed(4)))
    // Around the small table made for a phone a laptop would have lamps and stands in the picture, and a display more.
    if (shot.set.id === 'studio' && grown > 1)
      next = adjust(next, 'set.scale', (v) => (v < 1 ? Number((v * grown).toFixed(2)) : v))
  } else {
    if (!before.grounded) {
      const now = next.devices.find((d) => d.id === deviceId)!
      const lift = Number((lowest(before) - lowest(now)).toFixed(3))
      if (lift) next = adjust(next, `devices.${deviceId}.position.1`, (v) => v + lift)
    }
    next = makeRoom(next, before)
    // The camera measures in sizes of the first device. In a group it stays where it is instead.
    const [from, to] = [shotFraming(shot, aspect), shotFraming(next, aspect)]
    if (from.radius !== to.radius || from.anchor.some((v, i) => v !== to.anchor[i])) {
      next = adjust(next, 'camera.zoom', (v) => (v * to.radius) / from.radius)
      for (const [i, axis] of ['X', 'Y', 'Z'].entries())
        next = adjust(next, `camera.pan${axis}`, (v) => (from.anchor[i] - to.anchor[i] + v * from.radius) / to.radius)
    }
  }

  const { family } = deviceInfo(model)
  if (shot.focus.deviceId === deviceId && shot.focus.target === 'point' && family !== deviceInfo(before.model).family)
    next = { ...next, focus: { ...next.focus, target: 'auto', deviceId: null } }

  const was = coverage(shot, aspect)
  if (reach(was) <= 1.1 && reach(coverage(next, aspect)) > 0.94) next = reframe(next, aspect, was)
  // What fits at the start may still leave the picture as the camera moves, or cover the words beside it.
  const [then, now] = [shot, next].map((s) => ({ shot: staged(s), aspect }))
  const zoom = zoomToKeep(then, now, looks(shot), 0.5, { back: steppedTo })
  const kept = zoom < 1 ? tidied(stepBack(next, zoom)) : next
  const detail = alone && reach(was) > 1.1 && family !== deviceInfo(before.model).family
  // A film that ends with all of a laptop may begin at a corner of it, where there is nothing of a phone.
  const shows = (s: Shot) => face(s, deviceId, aspect)!.share > 0
  return detail && (zoom === 1 || (shows(shot) && !shows(kept))) ? recrop(shot, next, deviceId, aspect) : kept
}

/**
 * Puts other hardware in the place of a device. Media, look and animation
 * carry over. What made sense for the old kind only does not: a laptop is not
 * laid on its back like the phone before it, and what was wholly in the
 * picture still is, in every shape of frame. `aspect` is that of the canvas.
 */
export const swapDevice = (shot: Shot, deviceId: string, hardware: Hardware, aspect: number): Shot =>
  everyShape(shot, aspect, (s, a) => exchange(s, deviceId, hardware, a))

/** Changes a shot, and the camera it has in every other shape of the frame. */
export function everyShape(shot: Shot, aspect: number, change: (shot: Shot, aspect: number) => Shot): Shot {
  const next = change(shot, aspect)
  if (next === shot || !shot.compositions.length) return next
  const compositions = shot.compositions.map((c) => {
    const { camera, tracks } = compositionOf(change(withComposition(shot, c), c.aspect), c.aspect)
    // One that looks the way the shot does goes on doing so. A sky that was painted down to the horizon needs that.
    const apart = isApart(c)
    const own = Object.entries(camera).filter(([field]) => apart(`camera.${field}`))
    const moved = Object.entries(tracks).filter(([path]) => path.startsWith('camera.') && apart(path))
    const changed = { ...c, camera: Object.fromEntries(own), tracks: { ...c.tracks, ...Object.fromEntries(moved) } }
    return sharedTurn(changed, next)
  })
  return { ...next, compositions }
}
