import { evaluateShot } from './anim'
import { deviceInfo } from './catalog'
import {
  type Area,
  type Box,
  MIDDLE,
  SLIGHT,
  areaOf,
  around,
  coverage,
  layerArea,
  onDevices,
  outline,
  reach,
  shared,
  showsDevice,
} from './coverage'
import { deviceToWorld, lowest, standing } from './framing'
import { isPlanned } from './motion'
import type { Asset, DeviceInstance, Shot, Vec3 } from './schema'
import { adjust, canLie, isLying, readableZoom, reframe, shifted, tidied } from './swap'
import { RAD, add, clamp, dot } from './vec'

/** Room for what is added to a shot: text and pictures where nothing else is, another device beside the first. */

/** Where a new glass shape goes: near the foot of the picture, clear of the middle of the device. */
export const LOW = 0.86

/** Room kept to the edge of the picture and to whatever is next to it. */
const MARGIN = 0.06
const GAP = 0.04

/** Inside the margins, also for a device that reaches far past them. */
const kept = (v: number) => clamp(v, MARGIN, 1 - MARGIN)

const isInPicture = ({ x0, y0, x1, y1 }: Area) => x0 < 1 && x1 > 0 && y0 < 1 && y1 > 0

const wider = ({ x0, y0, x1, y1 }: Area, by: number): Area => ({ x0: x0 - by, y0: y0 - by, x1: x1 + by, y1: y1 + by })

const moves = (shot: Shot) => Object.keys(shot.tracks).some((p) => p.startsWith('camera.') || p.startsWith('devices.'))

/** A picture lies on the shot like a print. One that is mostly its own outline, such as a logo, is printed on it. */
export const pictureShadow = ({ cutout, mime }: Partial<Pick<Asset, 'cutout' | 'mime'>>) =>
  cutout === false || mime === 'image/jpeg' ? 0.3 : 0

/** What each visible device covers at a moment. */
function devicesAt(shot: Shot, aspect: number, t: number): Area[] {
  return shot.devices
    .filter((d) => d.visible)
    .map((d) => areaOf(coverage({ ...shot, devices: shot.devices.map((o) => ({ ...o, visible: o === d })) }, aspect, t)))
}

/** Moments that stand for a shot from one on. */
const momentsFrom = (shot: Shot, from: number) =>
  moves(shot) ? [0, 0.25, 0.5, 0.75, 1].map((k) => from + k * (shot.duration - from)) : [0]

/** What the devices cover at some moments, or over the whole shot. */
const devicesIn = (shot: Shot, aspect: number, times = momentsFrom(shot, 0)): Area[] =>
  times.flatMap((t) => devicesAt(shot, aspect, t))

export interface TextPlace {
  /** With another camera when there was no room before. */
  shot: Shot
  x: number
  y: number
  align: 'left' | 'center'
  /** Where lines wrap, so that longer words stay off the device too. */
  width: number
  /** False when nothing keeps the words off a device or another layer. */
  clear: boolean
  /** When there is room, in seconds from the start of the shot. Left out when there always is. */
  from?: number
  to?: number
  /** From when on there is room again until the end, after `to`. */
  back?: number
}

/** Moments a moving shot is looked at. */
const LOOKS = 32
/** Least time words need to be read, and the time that is enough to leave the camera alone for. */
const READ = 1.2
const ENOUGH = 2.4
/** Words that were gone for less than this only seem to blink. */
const APART = 1
/** The same as a share of the shot. */
const SHARE = 0.35
/** A device that reaches this far from the middle runs past the picture. */
const PAST = 1.04
/** The lowest that devices start under words that they made room for. */
const LOWEST = 0.5

/**
 * Where a new text goes: above the devices, beside them in a wide picture, or
 * below. In a shot that has room only some of the time, such as one that starts
 * on a detail, the place comes with that time. Where there is too little of
 * either, the camera steps back far enough to make some: in a move only from
 * the key on from which the words are there, so the opening stays as it was
 * framed, and by the same step all along its way where that is not possible.
 * A move between focus areas steps back where it rests before the first one.
 * `moment` is when somebody looks at the shot. `taken` is what the other
 * layers cover. A camera that is so close that a device runs past the picture
 * stays there, unless `anyway` says that the words matter more.
 */
export function placeText(
  shot: Shot,
  aspect: number,
  size: number,
  taken: Area[],
  moment = shot.duration,
  anyway = false,
): TextPlace {
  // Headlines grow. A second line should not end up on the device either.
  const height = size * 2.1
  const at = (areas: Area[]): TextPlace | null => {
    const free = (area: Area) => [...areas, ...taken].every((o) => !shared(area, wider(o, GAP / 2)))
    const box = areas.length ? merged(areas) : null
    // One that is past the picture altogether is in nobody's way.
    const device = box && isInPicture(box) ? box : null
    /** The first free height in a strip, in its middle as long as nothing is there yet. */
    const within = (x: number, width: number, from: number, to: number) => {
      if (to - from < height) return null
      const middle = (from + to) / 2
      const ys = [middle]
      for (let y = from + height / 2; y <= to - height / 2; y += 0.01) ys.push(y)
      return ys.find((y) => free(around(x, y, width, height))) ?? null
    }
    const strip = (above: number, below: number): TextPlace | null => {
      const width = 1 - 2 * MARGIN
      const y = within(0.5, width, kept(above), kept(below))
      return y === null ? null : { shot, x: 0.5, y, align: 'center', width, clear: true }
    }
    const column = (left: number, right: number): TextPlace | null => {
      const [from, to] = [kept(left), kept(right)]
      const width = Math.min(0.5, to - from)
      if (aspect < 1.2 || width < 0.24) return null
      const y = within(from + width / 2, width, MARGIN, 1 - MARGIN)
      return y === null ? null : { shot, x: from, y, align: 'left', width, clear: true }
    }
    // Where the top is taken, the rest of such a picture is still free.
    if (!device) return strip(MARGIN, 0.5) ?? (box && strip(MARGIN, 1 - MARGIN))
    return (
      strip(MARGIN, device.y0 - GAP) ??
      column(MARGIN, device.x0 - GAP) ??
      column(device.x1 + GAP, 1 - MARGIN) ??
      strip(device.y1 + GAP, 1 - MARGIN)
    )
  }
  // What is at the top already stays there, and the new words go under it.
  const start = taken
    .toSorted((a, b) => a.y0 - b.y0)
    .reduce((y, o) => (o.y0 < y + height + GAP && o.y1 > y ? o.y1 + GAP : y), MARGIN)
  const top = start + height + GAP
  const rolls = shot.camera.roll || shot.tracks['camera.roll']?.some((k) => k.v)
  const roomy = top <= LOWEST
  // A move between focus areas has its own framing, and is planned again with every change to them.
  const steps = roomy && !rolls && !isPlanned(shot)
  const below = (y0: number) => boxOf({ x0: MARGIN, x1: 1 - MARGIN, y0, y1: 1 - MARGIN * 0.7 })
  const whole = momentsFrom(shot, 0)
  const always = at(devicesIn(shot, aspect, whole)) ?? underWords(shot, aspect, size, taken)
  if (always) return tidy(always)

  const still = whole.length === 1
  const some = still ? null : longest(shot, aspect, at, moment)
  const time = some ? some.to - some.from : 0
  if (some && time >= Math.min(ENOUGH, shot.duration * SHARE)) return tidy(ending(some, shot, aspect, height))

  const [y, width] = [start + height / 2, 1 - 2 * MARGIN]
  /** The camera further away from a key on, and the words with it. */
  const stepped = (from: number, room = below(top)): TextPlace | null => {
    const times = still ? whole : momentsFrom(shot, from)
    if (!steps || !shot.devices.some((d) => d.visible)) return null
    // Whoever fills the picture with a detail wants it that way.
    if (!anyway && times.some((t) => reach(coverage(shot, aspect, t)) > PAST)) return null
    const back = stepBack(shot, aspect, room, times)
    const next = from > 0 ? joined(shot, back, from) : back
    // Words that were beside the device are not to end up on it.
    const covered = (by: Shot, o: Area) => (onDevices(by, aspect, o)?.share ?? 0) > SLIGHT
    if (taken.some((o) => covered(next, o) && !covered(shot, o))) return null
    return { shot: next, x: 0.5, y, align: 'center', width, clear: true, ...(from > 0 && { from }) }
  }
  /** The same for a move that takes the whole shot. It is all but there long before its last key, and further away sooner. */
  const arriving = (key: number): TextPlace | null => {
    for (let more = 0; more < 0.12; more += 0.02) {
      const place = stepped(key, below(top + more))
      if (!place) return null
      const from = freeUntil(place.shot, aspect, around(0.5, y, width, height), key)
      if (from <= late) return { ...place, from }
    }
    return null
  }
  const late = shot.duration - READ
  const keys = [...new Set((shot.tracks['camera.zoom'] ?? []).map((k) => k.t))].filter((t) => t > 0)
  const first = (from: number[], place: (key: number) => TextPlace | null) =>
    from.reduce<TextPlace | null>((found, key) => found ?? place(key), null)
  const early = first(keys.filter((t) => t <= late), (key) => stepped(key))
  if (early) return tidy(early)
  if (some && time >= READ) return tidy(ending(some, shot, aspect, height))
  const place = stepped(0) ?? first(keys.filter((t) => t > late), arriving)
  if (place) return tidy(place)
  for (let more = 0; more < 0.12 && !still && roomy; more += 0.02) {
    const rested = restingBack(shot, aspect, below(top + more), anyway)
    const before = rested && longest(rested, aspect, at, 0)
    if (!rested || !before) break
    if (before.to - before.from >= READ) return tidy(ending(before, rested, aspect, height))
  }
  // On a device it can still be read. On another text neither can.
  const alone = taken.length ? at([]) : null
  return tidy({ ...(alone ?? { shot, x: 0.5, y: 0.14, align: 'center', width: 1 - 2 * MARGIN }), clear: false })
}

/** Letters that fit on the shortest line of new words, and the average width of one in heights. */
const LINE = 14
const LETTER = 0.52

/**
 * In line with words that stand beside a device: right under them, or else right above. The outline of a device leaves
 * more room there than the box around it.
 */
function underWords(shot: Shot, aspect: number, size: number, taken: Area[]): TextPlace | null {
  const height = size * 2.1
  const least = Math.max(0.16, (LINE * LETTER * size) / aspect)
  const widths = Array.from({ length: 18 }, (_, i) => 0.5 - i * 0.02).filter((w) => w >= least)
  const beside = taken.filter((o) => o.x0 >= MARGIN / 2 && Math.abs(o.x0 + o.x1 - 1) > 0.04)
  const spots = [
    ...beside.toSorted((a, b) => b.y1 - a.y1).map((o) => ({ x: o.x0, y: o.y1 + GAP * 0.6 + height / 2 })),
    ...beside.toSorted((a, b) => a.y0 - b.y0).map((o) => ({ x: o.x0, y: o.y0 - GAP * 0.6 - height / 2 })),
  ]
  for (const { x, y } of spots)
    for (const width of widths) {
      const area = around(x + width / 2, y, width, height)
      const inside = area.y0 >= MARGIN && area.y1 <= 1 - MARGIN && area.x1 <= 1 - MARGIN
      if (!inside || taken.some((o) => shared(area, wider(o, GAP / 4))) || onDevices(shot, aspect, area)) continue
      return { shot, x, y, align: 'left', width, clear: true }
    }
  return null
}

type Finds = (areas: Area[]) => TextPlace | null

/** The longest time in which one place stays free. Of two about as long it is the one somebody looks at. */
function longest(shot: Shot, aspect: number, at: Finds, moment: number): (TextPlace & { from: number; to: number }) | null {
  const step = shot.duration / LOOKS
  const covered = Array.from({ length: LOOKS + 1 }, (_, i) => devicesAt(shot, aspect, i * step))
  let best: (TextPlace & { from: number; to: number }) | null = null
  let most = 0
  for (let i = 0; i < LOOKS; i++) {
    let found: TextPlace | null = null
    let k = i
    for (; k <= LOOKS; k++) {
      const next = at(covered.slice(i, k + 1).flat())
      if (!next) break
      found = next
    }
    if (!found) continue
    const [from, to] = [i * step, (k - 1) * step]
    const worth = to - from + (moment >= from && moment <= to ? step * 2 : 0)
    if (worth <= most) continue
    most = worth
    best = { ...found, from, to }
  }
  return best
}

/** The moment from which on a part of the picture stays free until a later one. */
function freeUntil(shot: Shot, aspect: number, area: Area, until: number): number {
  const step = shot.duration / LOOKS
  let from = until
  while (from > 0 && devicesAt(shot, aspect, Math.max(0, from - step)).every((o) => !shared(area, wider(o, GAP / 2))))
    from = Math.max(0, from - step)
  return from
}

/** Without a time where that is the end of the shot anyway, and with a second one where the camera comes back for it. */
function ending({ from, to, ...place }: TextPlace & { from: number; to: number }, shot: Shot, aspect: number, height: number): TextPlace {
  const { duration } = shot
  const goes = to < duration - 1e-3
  const middle = place.align === 'left' ? place.x + place.width / 2 : place.x
  const back = goes && !from ? freeUntil(shot, aspect, around(middle, place.y, place.width, height), duration) : duration
  const again = duration - back >= READ && back - to >= APART
  return { ...place, shot, ...(from > 0 && { from }), ...(goes && { to }), ...(again && { back }) }
}

/** One camera until a key and another one from it on. The way between them is the one there was, to another end. */
function joined(before: Shot, after: Shot, from: number): Shot {
  const tracks = { ...before.tracks }
  const zoom = before.tracks['camera.zoom']
  const last = zoom[zoom.findIndex((k) => k.t >= from) - 1]
  for (const field of ['zoom', 'panX', 'panY', 'panZ'] as const) {
    const path = `camera.${field}`
    const [old, next] = [before.tracks[path], after.tracks[path]]
    const [v, w] = [before.camera[field], after.camera[field]]
    if (old) tracks[path] = old.map((k, i) => (k.t < from ? k : next[i]))
    // What stood still until now goes there while the zoom does.
    else if (v !== w) tracks[path] = [{ t: last?.t ?? 0, v, ease: last?.ease ?? 'smooth' }, { t: from, v: w, ease: 'smooth' }]
  }
  return { ...before, tracks }
}

/** How far a planned move drifts while it rests, as a share of the zoom and in units. */
const DRIFT = { zoom: 0.03, pan: 0.01 }

/**
 * A move between focus areas that starts from further away and comes back to
 * there. What it looks at in between stays. Null for one that starts on a
 * detail, or has a framing that is not its own to change.
 */
function restingBack(shot: Shot, aspect: number, room: Box, anyway: boolean): Shot | null {
  const { camera } = evaluateShot(shot, 0)
  if (!isPlanned(shot) || camera.roll || !shot.devices.some((d) => d.visible)) return null
  if (!anyway && reach(coverage(shot, aspect, 0)) > PAST) return null
  const fields = ['zoom', 'panX', 'panY', 'panZ'] as const
  const free = Object.entries(shot.tracks).filter(([path]) => !path.startsWith('camera.'))
  const next = stepBack({ ...shot, camera, tracks: Object.fromEntries(free) }, aspect, room).camera
  const tracks = { ...shot.tracks }
  for (const field of fields) {
    const [was, is] = [camera[field], next[field]]
    const keys = tracks[`camera.${field}`]
    if (!keys && Math.abs(is - was) > 1e-3) return null
    if (!keys) continue
    const rests = keys.map(({ v }) =>
      field === 'zoom' ? Math.abs((v as number) / was - 1) < DRIFT.zoom : Math.abs((v as number) - was) < DRIFT.pan,
    )
    const [leaves, returns] = [rests.indexOf(false), rests.lastIndexOf(false)]
    if (leaves < 0) return null
    tracks[`camera.${field}`] = keys.map((k, i) =>
      i >= leaves && i <= returns ? k : { ...k, v: field === 'zoom' ? round(((k.v as number) * is) / was) : is },
    )
  }
  return { ...shot, camera: { ...shot.camera, ...Object.fromEntries(fields.map((f) => [f, next[f]])) }, tracks }
}

const round = (v: number) => Number(v.toFixed(4))
const tidy = (p: TextPlace): TextPlace => ({ ...p, x: round(p.x), y: round(p.y), width: round(p.width) })

const merged = (areas: Area[]): Area => ({
  x0: Math.min(...areas.map((a) => a.x0)),
  y0: Math.min(...areas.map((a) => a.y0)),
  x1: Math.max(...areas.map((a) => a.x1)),
  y1: Math.max(...areas.map((a) => a.y1)),
})

/** The camera moved back and shifted until the devices are inside a part of the picture at some moments. */
function stepBack(shot: Shot, aspect: number, room: Box, times = [0]): Shot {
  let next = shot
  for (let i = 0; i < 12; i++) {
    const box = boxOf(merged(times.map((t) => areaOf(coverage(next, aspect, t)))))
    const shrink = Math.min(1, room.halfWidth / box.halfWidth, room.halfHeight / box.halfHeight)
    const spare = Math.max(0, room.halfWidth - box.halfWidth * shrink)
    const dx = box.x - clamp(box.x, room.x - spare, room.x + spare)
    const dy = box.y - room.y
    if (shrink > 0.999 && Math.abs(dx) + Math.abs(dy) < 1e-3) break
    next = adjust(next, 'camera.zoom', (v) => Math.max(0.05, v * shrink))
    next = shifted(next, aspect, dx, dy, times[0])
  }
  return tidied(next)
}

/** As the camera and the screen see it, from the middle outwards. */
const boxOf = ({ x0, y0, x1, y1 }: Area): Box => ({ x: x0 + x1 - 1, y: 1 - (y0 + y1), halfWidth: x1 - x0, halfHeight: y1 - y0 })

/** The largest part of the picture that is left beside some layers. Null when that is too little for devices. */
function besides(layers: Area[]): Area | null {
  const size = ({ x0, y0, x1, y1 }: Area) => Math.max(0, x1 - x0) * Math.max(0, y1 - y0)
  const left = layers.reduce<Area>(
    (room, l) =>
      [
        { ...room, y0: Math.max(room.y0, l.y1 + GAP) },
        { ...room, y1: Math.min(room.y1, l.y0 - GAP) },
        { ...room, x0: Math.max(room.x0, l.x1 + GAP) },
        { ...room, x1: Math.min(room.x1, l.x0 - GAP) },
      ].reduce((best, next) => (size(next) > size(best) ? next : best)),
    { x0: MARGIN / 2, y0: MARGIN / 2, x1: 1 - MARGIN / 2, y1: 1 - MARGIN / 2 },
  )
  return left.x1 - left.x0 > 0.35 && left.y1 - left.y0 > 0.35 ? left : null
}

/**
 * Where a new picture goes: next to the last one, or else at the top or in a
 * corner, wherever nothing is yet. `w` and `h` are its size in the frame.
 */
export function placePicture(
  shot: Shot,
  aspect: number,
  { w, h }: { w: number; h: number },
  taken: Area[],
  last?: Area,
): { x: number; y: number } {
  const [left, right] = [MARGIN + w / 2, 1 - MARGIN - w / 2]
  const [top, bottom] = [MARGIN + h / 2, 1 - MARGIN - h / 2]
  const beside = last ? (last.y0 + last.y1) / 2 : 0
  const spots: [number, number][] = [
    ...(last
      ? ([
          [last.x1 + GAP + w / 2, beside],
          [last.x0 - GAP - w / 2, beside],
          [(last.x0 + last.x1) / 2, last.y1 + GAP + h / 2],
        ] as [number, number][])
      : []),
    [0.5, top],
    [left, top],
    [right, top],
    [left, bottom],
    [right, bottom],
    [0.5, bottom],
    [left, 0.5],
    [right, 0.5],
  ]
  const others = [...devicesIn(shot, aspect), ...taken]
  const inside = ([x, y]: [number, number]) => {
    const a = around(x, y, w, h)
    return a.x0 > 0.01 && a.y0 > 0.01 && a.x1 < 0.99 && a.y1 < 0.99
  }
  const hidden = ([x, y]: [number, number]) => others.reduce((sum, o) => sum + shared(around(x, y, w, h), wider(o, 0.01)), 0)
  const inFrame = spots.filter(inside)
  let best: [number, number] = [0.5, top]
  let least = Number.POSITIVE_INFINITY
  for (const spot of inFrame) {
    const covers = hidden(spot)
    if (covers < least - 1e-9) [best, least] = [spot, covers]
  }
  return { x: round(best[0]), y: round(best[1]) }
}

/** From one end of some points to the other along a direction. */
function span(points: Vec3[], axis: Vec3): [number, number] {
  const along = points.map((p) => dot(p, axis))
  return [Math.min(...along), Math.max(...along)]
}

/**
 * Adds a device to the right of the others as the camera sees them, not as the
 * world lies: from the side, to the right along the world is behind the first
 * one, small and out of focus. It faces the way they do, a little in front of
 * what is deeper. The camera takes a step back if all of them were in sight,
 * and keeps them off the texts and pictures they were off before.
 */
export function addBeside(shot: Shot, device: DeviceInstance, aspect: number, turned = false): Shot {
  const [first] = shot.devices
  if (!first) return { ...shot, devices: [device] }
  const now = evaluateShot(shot, 0)
  const yaw = now.camera.yaw * RAD
  const right: Vec3 = [Math.cos(yaw), 0, -Math.sin(yaw)]
  const nearer: Vec3 = [Math.sin(yaw), 0, Math.cos(yaw)]
  const placed = standing(now)
  const lies = isLying(first) && canLie(device.model)
  const rotation: Vec3 = turned ? device.rotation : lies ? first.rotation : isLying(first) ? [0, yaw / RAD, 0] : [0, first.rotation[1], 0]
  const fresh = { ...device, rotation, position: [0, 0, 0] as Vec3 }
  const points = (d: DeviceInstance) => outline(d.model, d.pose).map((p) => deviceToWorld(d, p))
  const own = points(fresh)
  const [ownLeft, ownRight] = span(own, right)
  const [, edge] = span(placed.filter((d) => d.visible || d.id === first.id).flatMap(points), right)
  const gap = Math.max(0.2, (ownRight - ownLeft) * 0.15)
  const middle = (d: DeviceInstance) => dot(deviceToWorld(d, deviceInfo(d.model).anchor), nearer)
  // Something thin next to something deep stands a little forward, where a hand would put it.
  const forward = (d: DeviceInstance) => middle(d) + (span(points(d), nearer)[1] - middle(d)) * 0.35
  const depth = forward(placed[0]) - forward(fresh)
  const [x, , z] = add(add([0, 0, 0], right, edge + gap - ownLeft), nearer, depth)
  const height = device.grounded ? 0 : Math.min(...placed.map(lowest)) - lowest(fresh)
  const position = [x, height, z].map((v) => Number(v.toFixed(3)) + 0) as Vec3
  const next = { ...shot, devices: [...shot.devices, { ...fresh, position }] }
  const was = showsDevice(shot) ? coverage(shot, aspect) : MIDDLE
  // Whoever looks at a detail stays there, and a move between focus areas has its own framing. A copy of a hidden device
  // is as hidden.
  if (isPlanned(shot) || reach(was) > 1.1 || !showsDevice(next)) return next
  const framed = reach(coverage(next, aspect)) <= 0.94 ? next : reframe(next, aspect, was)
  if (moves(shot)) return framed
  const layers = shot.layers.filter((l) => l.visible && l.type !== 'glass').map((l) => layerArea(l, aspect))
  const covers = (s: Shot, layer: Area) => devicesAt(s, aspect, 0).some((d) => shared(d, layer))
  const clear = layers.filter((l) => !covers(shot, l))
  const room = clear.some((l) => covers(framed, l)) ? besides(clear) : null
  const { camera } = room ? stepBack(framed, aspect, boxOf(room)) : framed
  return { ...framed, camera: { ...camera, zoom: camera.zoom === shot.camera.zoom ? camera.zoom : readableZoom(camera.zoom) } }
}
