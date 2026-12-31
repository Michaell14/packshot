import { ease, evaluateShot, sampleKeys } from './anim'
import { resolveCamera } from './camera'
import { deviceInfo } from './catalog'
import { type Curve, fitEase, handles, pointOn, tabulate, tangents } from './curves'
import {
  type MotionFraming,
  type MotionRegion,
  facing,
  frameRegion,
  projectRegion,
  projector,
  raised,
  worldToDevice,
} from './framing'
import { type MotionStyle, motionStyle } from './presets/motion'
import type { Camera, Keyframe, Shot, Tracks, Vec3 } from './schema'
import { RAD, add, clamp, cross, dot, lerp, smoothstep, sub, unit } from './vec'

/**
 * Auto-motion: turns a list of areas on a screen into a camera move.
 *
 * It works the way a motion designer does. First the angles: where the camera
 * leans for each area. Then the framing: distance and target are solved for
 * the angle the camera really has at that moment, so the area fills the frame
 * even while the move is still settling. Focus follows a beat behind. The
 * result is ordinary keyframes with ordinary curves.
 */

/* ------------------------------------------------------------------ timing */

export interface MotionOptions {
  /** Overrides `motion.pullOut` of the shot. */
  pullOut?: boolean
}

const returns = (shot: Shot, options?: MotionOptions) => options?.pullOut ?? shot.motion.pullOut

/** Time spent on the opening frame before the first move, and on the last one after it. */
const OPEN = 0.5
const CLOSE = 0.6

/** Somewhere the camera rests, from one moment to another. */
interface Stop {
  region: MotionRegion | null
  from: number
  to: number
  yaw: number
  pitch: number
  roll: number
  lens: number
  zoom: number
  target: Vec3
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

/** How far apart two views feel, combining zoom, distance across the frame and turning. */
function perceived(a: Stop, b: Stop, radius: number): number {
  const zoom = Math.log(b.zoom / a.zoom)
  const slide = 2 * Math.log1p((Math.hypot(...sub(b.target, a.target)) / radius) * Math.sqrt(a.zoom * b.zoom))
  const turn = Math.hypot(b.yaw - a.yaw, b.pitch - a.pitch) * RAD
  return Math.hypot(zoom, slide * 0.8, turn * 0.9)
}

/** Picks angles for every stop. Framing at this point is a first estimate, refined once timing is known. */
function planStops(shot: Shot, framing: MotionFraming, regions: readonly MotionRegion[], pullOut: boolean): Stop[] {
  const style = motionStyle(shot.motion.style)
  const { drama, fill } = shot.motion
  const base = shot.camera
  const { anchor, radius, floor } = framing
  const home: Stop = {
    region: null,
    from: 0,
    to: 0,
    yaw: base.yaw,
    pitch: base.pitch,
    roll: base.roll,
    lens: base.lens,
    zoom: base.zoom,
    target: add(anchor, [base.panX, base.panY, base.panZ], radius),
  }
  const stops = [home]
  let lean = 0
  regions.forEach((region, i) => {
    const prev = stops[stops.length - 1]
    const front = facing(region, prev.yaw)
    const right = cross(region.up, region.normal)
    const from = sub(region.center, region.screen?.center ?? anchor)
    const sx = clamp(dot(from, right) / ((region.screen?.width ?? radius * 2) / 2), -1, 1)
    const sy = clamp(dot(from, region.up) / ((region.screen?.height ?? radius * 2) / 2), -1, 1)

    // Areas off to one side decide where to lean from. Central ones alternate, starting from the side we are on.
    const across = Math.abs(sx) > 0.15 ? Math.sign(sx) * (style.side === 'with' ? 1 : -1) : 0
    const sideways = across || (lean ? -Math.sign(lean) : Math.sign(base.yaw - front.yaw) || 1)
    lean = sideways * style.yaw * drama * (0.55 + 0.45 * Math.abs(sx))
    if (style.side === 'sweep') {
      const start = clamp(base.yaw - front.yaw, -40, 40)
      const direction = start > 4 ? -1 : 1
      lean = lerp(start, direction * style.yaw * drama, (i + 1) / (regions.length + (pullOut ? 1 : 0.35)))
    }
    const upward = style.pitch < 0 ? style.pitch * drama : (0.25 - 0.75 * sy) * style.pitch * drama
    const level = front.roll * (1 - smoothstep(25, 60, Math.abs(front.roll)))
    const travel = Math.sign(dot(sub(region.center, prev.target), right))
    const stop: Stop = {
      ...prev,
      region,
      yaw: front.yaw + lean,
      pitch: clamp(front.pitch + upward, -85, 89),
      roll: level * (style.yaw ? 0.7 : 1) - travel * style.bank * drama,
      lens: style.lens ?? base.lens,
    }
    const place = () => {
      const view: Camera = { ...base, yaw: stop.yaw, pitch: stop.pitch, roll: stop.roll, lens: stop.lens }
      const cam = frameRegion(region, framing, view, fill)
      stop.zoom = cam.zoom
      stop.target = add(anchor, [cam.panX, cam.panY, cam.panZ], radius)
      return resolveCamera(cam, anchor, radius, framing.aspect).position[1]
    }
    let height = place()
    if (floor !== undefined) {
      const clear = floor + radius * 0.1
      // No room underneath: come in from above instead, and climb until the ground is out of the way.
      if (height < clear && upward < -8) {
        stop.pitch = clamp(front.pitch - upward * 0.6, -85, 89)
        height = place()
      }
      while (height < clear && stop.pitch < 80) {
        stop.pitch += 4
        height = place()
      }
    }
    stops.push(stop)
  })
  if (pullOut) {
    const last = stops[stops.length - 1]
    const yaw = style.side === 'sweep' ? last.yaw + (last.yaw - stops[stops.length - 2].yaw) * 0.6 : base.yaw
    stops.push({ ...home, yaw })
  }
  return stops
}

/** Seconds a move from one stop to another wants, before fitting the shot. */
const travelTime = (a: Stop, b: Stop, style: MotionStyle, radius: number) =>
  clamp(style.pace * perceived(a, b, radius) ** 0.6, ...style.travel) + (style.settle?.time ?? 0)

/** How much faster and slower a move gets to fit in, as shares of the time it wants. */
const PACE = [0.55, 1.35] as const
/** Seconds that are left for a move at the very least. */
export const SHORTEST_MOVE = 0.3
/** Seconds the whole picture has to stay for a visit in between two areas. */
const VISIT = 1

const travelOf =
  (shot: Shot, { radius }: MotionFraming): Travel =>
  (from, to) =>
    travelTime(from, to, motionStyle(shot.motion.style), radius)

const travelTimes = (stops: Stop[], travel: Travel) => stops.slice(1).map((s, i) => travel(stops[i], s))

/** Whether some areas say when the camera is to be there. */
export const isTimed = (areas: readonly { at?: number | null }[]) => areas.some((a) => typeof a.at === 'number')

type Travel = (from: Stop, to: Stop) => number

/**
 * Visits areas of which some say when the camera is to be there. It leaves for them just in time, and rests for as long
 * as it was asked to unless the next one comes too soon. In a long gap it goes back to the whole picture.
 */
function visits(stops: Stop[], travel: Travel, sweeps: boolean): Stop[] {
  const [home] = stops
  const out = [home]
  for (const s of stops) {
    if (!s.region) continue
    const last = out[out.length - 1]
    const first = last === home
    const wanted = travel(last, s)
    const soonest = last.from + (first ? 1 : 2) * SHORTEST_MOVE
    s.from = Math.max(soonest, s.region.at ?? last.to + (first ? OPEN : 0) + wanted)
    s.to = s.from + s.region.hold
    const [back, forth] = first ? [0, 0] : [travel(last, home), travel(home, s)]
    if (!first && s.from - last.to >= back + VISIT + forth) {
      const yaw = sweeps ? (last.yaw + s.yaw) / 2 : home.yaw
      out.push({ ...home, yaw, from: last.to + back, to: s.from - forth })
    } else last.to = clamp(last.to, s.from - wanted * PACE[1], s.from - SHORTEST_MOVE)
    out.push(s)
  }
  return out
}

/** How long a shot has to be for its areas to play at a comfortable speed. */
export function motionLength(
  shot: Shot,
  framing: MotionFraming,
  regions: readonly MotionRegion[],
  options?: MotionOptions,
): number {
  if (!regions.length) return 0
  const pullOut = returns(shot, options)
  const stops = planStops(shot, framing, regions, pullOut)
  const travel = travelOf(shot, framing)
  if (isTimed(regions)) {
    const last = visits(stops, travel, false).at(-1)!
    return Math.ceil((last.to + (pullOut ? travel(last, stops[0]) + CLOSE : 0)) * 10) / 10
  }
  const moving = sum(travelTimes(stops, travel))
  const resting = OPEN + sum(regions.map((r) => r.hold)) + (pullOut ? CLOSE : 0)
  return Math.ceil((resting + moving) * 10) / 10
}

/** Spreads stops over the shot. Rests keep their length; moves flex; only then does everything squeeze. */
function schedule(stops: Stop[], travels: number[], duration: number, pullOut: boolean, frame: (t: number) => number) {
  const holds = stops.map((s, i) => s.region?.hold ?? (i === 0 ? OPEN : CLOSE))
  const rest = sum(holds)
  const move = sum(travels)
  const flex = clamp((duration - rest) / move, ...PACE)
  const squeeze = Math.min(1, duration / (rest + move * flex))
  const spare = Math.max(0, duration - rest - move * flex)
  let t = 0
  stops.forEach((s, i) => {
    s.from = frame(t)
    t += holds[i] * squeeze
    if (i === 0) t += Math.min(spare * 0.3, 0.5)
    s.to = frame(t)
    t += (travels[i] ?? 0) * flex * squeeze
  })
  const last = stops[stops.length - 1]
  if (!pullOut) last.from = Math.min(last.from, frame(duration - last.region!.hold * squeeze))
  last.to = frame(duration)
}

/** The same for areas that say when. The camera does not leave for one that comes after the end of the shot. */
function scheduleTimed(
  stops: Stop[],
  travel: Travel,
  sweeps: boolean,
  duration: number,
  pullOut: boolean,
  frame: (t: number) => number,
): Stop[] {
  const within = stops.filter(({ region }) => !region || (region.at ?? 0) < duration)
  const out = visits(within, travel, sweeps)
  const last = out[out.length - 1]
  const back = travel(last, stops[0])
  const room = duration - last.to
  if (pullOut && room >= back * PACE[0])
    out.push({ ...stops[stops.length - 1], from: last.to + clamp(room - CLOSE, back * PACE[0], back), to: duration })
  else last.to = Math.max(last.to, duration)
  for (const s of out) [s.from, s.to] = [frame(s.from), frame(s.to)]
  return out
}

const frameGrid =
  (fps = 60) =>
  (t: number) =>
    Math.round(t * fps) / fps

/** When the camera rests on a region. */
export interface MotionStop {
  from: number
  to: number
  /** The camera gets here faster than it should, because there is no more time. */
  hurried: boolean
}

/** When the camera rests on each region, for seeking to an area and for showing it on a timeline. */
export function motionStops(
  shot: Shot,
  framing: MotionFraming,
  regions: readonly MotionRegion[],
  options?: MotionOptions,
): MotionStop[] {
  if (!regions.length) return []
  const travel = travelOf(shot, framing)
  const stops = plannedStops(shot, framing, regions, returns(shot, options))
  return regions.map((region) => {
    const i = stops.findIndex((s) => s.region === region)
    if (i < 0) return { from: region.at!, to: region.at! + region.hold, hurried: false }
    const [before, { from, to }] = [stops[i - 1], stops[i]]
    // A frame more or less is rounding.
    return { from, to, hurried: from - before.to < travel(before, stops[i]) * PACE[0] - 0.05 }
  })
}

function plannedStops(shot: Shot, framing: MotionFraming, regions: readonly MotionRegion[], pullOut: boolean): Stop[] {
  const stops = planStops(shot, framing, regions, pullOut)
  const travel = travelOf(shot, framing)
  const frame = frameGrid(framing.fps)
  const sweeps = motionStyle(shot.motion.style).side === 'sweep'
  if (isTimed(regions)) return scheduleTimed(stops, travel, sweeps, shot.duration, pullOut, frame)
  schedule(stops, travelTimes(stops, travel), shot.duration, pullOut, frame)
  return stops
}

/* ------------------------------------------------------------------ curves */

/** One channel of a stop: its values when the rest begins and ends. */
interface Rest {
  from: number
  to: number
  a: number
  b: number
}

const rate = (r: Rest) => (r.to > r.from ? (r.b - r.a) / (r.to - r.from) : 0)

/**
 * Writes a curve as as few keys as possible. A single bezier covers most
 * moves; where it would miss by more than `tolerance` the curve is split at
 * its turning point, or halfway.
 */
function trace(
  value: Curve,
  from: number,
  to: number,
  rates: [number, number],
  tolerance: number,
  weight: Curve | undefined,
  frame: (t: number) => number,
  depth = 0,
): Keyframe[] {
  const span = to - from
  const v0 = value(0)
  const dv = value(1) - v0
  const w = weight ?? (() => 1)
  let peak = 0
  let at = 0.5
  for (let i = 1; i < 32; i++) {
    const x = i / 32
    const beyond = Math.max(Math.min(v0, v0 + dv) - value(x), value(x) - Math.max(v0, v0 + dv)) * w(x)
    if (beyond > peak) {
      peak = beyond
      at = x
    }
  }
  const straight = Math.abs(dv) < 1e-6
  if (straight && peak < tolerance) return [{ t: from, v: v0, ease: 'linear' }]
  if (!straight) {
    const slopes: [number, number] = [clamp((rates[0] * span) / dv, -4, 4), clamp((rates[1] * span) / dv, -4, 4)]
    const curve = fitEase((x) => (value(x) - v0) / dv, slopes, weight)
    let miss = 0
    for (let i = 1; i < 32; i++) {
      const [x, y] = pointOn(curve, i / 32)
      miss = Math.max(miss, Math.abs(v0 + dv * y - value(x)) * w(x))
    }
    if (miss < tolerance || depth === 2 || span < 0.25) return [{ t: from, v: v0, ease: curve }]
  }
  const mid = frame(from + span * (peak > tolerance ? at : 0.5))
  const x = (mid - from) / span
  // Also where it takes no time at all, and `x` is not a number.
  if (!(x > 0.02 && x < 0.98)) return [{ t: from, v: v0, ease: 'smooth' }]
  const e = 1e-3
  const speed = (value(x + e) - value(x - e)) / (2 * e * span)
  const part = (lo: number, hi: number) => (f: Curve) => (u: number) => f(lo + (hi - lo) * u)
  const first = part(0, x)
  const second = part(x, 1)
  return [
    ...trace(first(value), from, mid, [rates[0], speed], tolerance, weight && first(weight), frame, depth + 1),
    ...trace(second(value), mid, to, [speed, rates[1]], tolerance, weight && second(weight), frame, depth + 1),
  ]
}

type Weight = (i: number, x: number) => number

/** Joins the rests of one channel with moves that keep its speed continuous. `path` is the shape in between. */
function channel(
  rests: Rest[],
  path: (i: number) => Curve,
  tolerance: number,
  frame: (t: number) => number,
  weight?: Weight,
): Keyframe[] {
  const keys: Keyframe[] = []
  rests.forEach((r, i) => {
    if (r.to > r.from) keys.push({ t: r.from, v: r.a, ease: 'linear' })
    const next = rests[i + 1]
    if (!next) {
      keys.push({ t: r.to, v: r.b, ease: 'smooth' })
      return
    }
    const span = next.from - r.to
    const shape = path(i)
    const value: Curve = (x) => shape(x) + span * tangents(rate(r), rate(next), x)
    const heft: Curve | undefined = weight && ((x) => weight(i, x))
    keys.push(...trace(value, r.to, next.from, [rate(r), rate(next)], tolerance, heft, frame))
  })
  return keys
}

/* ------------------------------------------------------------------- focus */

/** The focus of a wide picture keeps to the inner part of a screen, this much of it. */
const INNER = 0.6
/** Cosine to the camera from which there is a screen to see. */
const FACING = 0.04

/**
 * What a picture from the camera `cam` is sharp on: the spot on a screen closest to the middle of the frame, like the
 * renderer focuses when nobody says where. `depth` is how far the screen reaches into the picture, or 0 for one that is
 * not all there: up close, blur is part of the picture. Null when no screen faces the camera.
 */
function glassInView(cam: Camera, framing: MotionFraming, regions: readonly MotionRegion[]) {
  const { position, target } = resolveCamera(cam, framing.anchor, framing.radius, framing.aspect)
  const aim = unit(sub(target, position))
  const project = projector(cam, framing)
  let best: { spot: Vec3; depth: number; off: number } | null = null
  for (const { normal, up, screen } of regions) {
    if (!screen || -dot(aim, normal) < FACING) continue
    const { center, width, height } = screen
    const right = cross(up, normal)
    const away = dot(sub(center, position), normal) / dot(aim, normal)
    const hit = sub(add(position, aim, away), center)
    const within = (axis: Vec3, size: number) => clamp(dot(hit, axis), (-INNER * size) / 2, (INNER * size) / 2)
    const spot = add(add(center, right, within(right, width)), up, within(up, height))
    const { x, y } = project(spot)
    const off = Math.hypot(x * framing.aspect, y)
    if (best && best.off <= off) continue
    const box = projectRegion(cam, framing, { center, normal, up, width, height })
    const whole = Math.max(-box.left, box.right, -box.bottom, box.top) <= 1
    best = { spot, depth: whole ? box.far - box.near : 0, off }
  }
  return best
}

/* -------------------------------------------------------------- auto-motion */

const MOTION_PATH = /^(camera\.(yaw|pitch|roll|zoom|panX|panY|panZ|lens|shake)|focus\.(point\.\d|range|strength))$/

/** Tracks auto-motion writes, and therefore replaces. */
export const isMotionPath = (path: string) => MOTION_PATH.test(path)

/** Whether auto-motion directs the camera of a shot. */
export const isPlanned = ({ motion, tracks }: Pick<Shot, 'motion' | 'tracks'>) =>
  motion.areas.length > 0 && !!tracks['focus.point.0']

const unplanned = (tracks: Tracks): Tracks =>
  Object.fromEntries(Object.entries(tracks).filter(([path]) => !isMotionPath(path)))

/**
 * The shot without any animation. Focus areas go with the move that was made for them, and the focus finds its own way
 * again where a move had taken it along. A point that somebody chose before stays the one.
 */
export function withoutAnimation(shot: Shot): Shot {
  const { focus, motion } = shot
  const device = shot.devices.find((d) => d.id === focus.deviceId)
  const same = (a: Vec3) => a.every((v, i) => Math.abs(v - focus.point[i]) < 1e-3)
  const led = focus.target === 'point' && !!shot.tracks['focus.point.0'] && (!device || same([0, 0, 0]) || same(deviceInfo(device.model).anchor))
  // Ready moves close a lens they had opened for themselves as they land.
  const lent = motion.blurred || shot.tracks['focus.strength']?.at(-1)?.v === 0
  return {
    ...shot,
    motion: { ...motion, areas: [], blurred: false },
    focus: { ...focus, ...(led && { target: 'auto' as const }), ...(lent && { enabled: false }) },
    tracks: {},
    compositions: shot.compositions.map((c) => ({ ...c, tracks: {} })),
  }
}

/** When the devices have finished moving. Areas are measured with them at rest. */
export function settledAt(shot: Shot): number {
  const moving = Object.keys(shot.tracks).filter((p) => /^devices\.[^.]+\.(pose|position|rotation|scale)/.test(p))
  return Math.min(shot.duration, Math.max(0, ...moving.map((p) => shot.tracks[p].at(-1)?.t ?? 0)))
}

/**
 * Camera and focus keyframes that open on the shot's own composition, visit
 * every region in order and optionally return. Measure the regions with the
 * devices as they are at `settledAt(shot)`.
 */
export function autoMotion(
  shot: Shot,
  framing: MotionFraming,
  regions: readonly MotionRegion[],
  options?: MotionOptions,
): Tracks {
  if (!regions.length) return {}
  const pullOut = returns(shot, options)
  const { radius } = framing
  const { fill, drama } = shot.motion
  const style = motionStyle(shot.motion.style)
  const base = shot.camera
  const frame = frameGrid(framing.fps)
  const stops = plannedStops(shot, framing, regions, pullOut)
  const progress = tabulate((x) => ease(handles(0, 0, style.out, style.in), x), 256)
  const bump = (x: number) => 4 * progress(x) * (1 - progress(x))

  /* Angles. They overlap the move: turning starts early and settles late. */

  const turning = (pick: (s: Stop) => number, swing: number, arc = 0) => {
    const rests = stops.map((s, i): Rest => {
      const hold = s.to - s.from
      const before = i ? s.from - stops[i - 1].to : 0
      const after = i < stops.length - 1 ? stops[i + 1].from - s.to : 0
      const from = frame(s.from + Math.min(style.follow * before, hold * 0.4))
      const to = frame(s.to - Math.min(style.lead * after, hold * 0.3))
      const v = pick(s)
      // Keep turning the way we came, a little.
      const way = s.region && i ? Math.sign(v - pick(stops[i - 1])) : 0
      const half = (way * swing * drama * 2 * Math.sqrt(hold)) / 2
      return { from, to, a: v - half, b: v + half }
    })
    const path = (i: number) => (x: number) => lerp(rests[i].b, rests[i + 1].a, progress(x)) + arc * drama * bump(x)
    return channel(rests, path, 0.6, frame)
  }
  const sweeping = () => {
    // A single spline through the middle of every rest, so the turn never stops.
    const middle = (s: Stop, i: number) => (i === 0 ? 0 : i === stops.length - 1 ? s.to : (s.from + s.to) / 2)
    const knots = stops.map((s, i) => ({ t: middle(s, i), v: s.yaw }))
    const slope = (i: number) => {
      const a = knots[Math.max(0, i - 1)]
      const b = knots[Math.min(knots.length - 1, i + 1)]
      const k = (b.v - a.v) / Math.max(1e-6, b.t - a.t)
      return i === 0 || i === knots.length - 1 ? k * 0.6 : k
    }
    return knots.map((k, i): Keyframe => {
      const next = knots[i + 1]
      if (!next || Math.abs(next.v - k.v) < 1e-6) return { t: frame(k.t), v: k.v, ease: 'smooth' }
      const m = (next.t - k.t) / (next.v - k.v)
      return { t: frame(k.t), v: k.v, ease: handles(slope(i) * m, slope(i + 1) * m) }
    })
  }
  const yaw = style.side === 'sweep' ? sweeping() : turning((s) => s.yaw, style.swing)
  const pitch = turning((s) => s.pitch, style.swing * 0.4, style.pitch < 0 ? style.arc : style.arc * 0.7)
  const roll = turning((s) => s.roll, 0)
  const lens = turning((s) => s.lens, 0)

  /* Framing, solved for the angle the camera has at each moment. */

  const view = (t: number): Camera => ({
    ...base,
    yaw: sampleKeys(yaw, t) as number,
    pitch: clamp(sampleKeys(pitch, t) as number, -89, 89),
    roll: sampleKeys(roll, t) as number,
    lens: sampleKeys(lens, t, 'camera.lens') as number,
  })
  interface Framed {
    from: number
    to: number
    a: Camera
    b: Camera
  }
  const frames: Framed[] = []
  stops.forEach((s, i) => {
    const hold = s.to - s.from
    if (!s.region) {
      const near = { ...base, zoom: base.zoom * (1 + style.creep * 0.6 * Math.min(1, hold)) }
      frames.push({ from: s.from, to: s.to, a: i ? near : base, b: i < stops.length - 1 ? near : base })
      return
    }
    const creep = style.creep * Math.sqrt(hold)
    const region = s.region
    const across = sub(s.target, stops[i - 1].target)
    const way = Math.sign(dot(across, cross(region.up, region.normal))) || 1
    const slip = way * style.slip * Math.sqrt(hold)
    if (style.settle) {
      const t = frame(s.from - style.settle.time * Math.min(1, (s.from - stops[i - 1].to) / (style.settle.time * 2)))
      const miss = style.settle.shift * way
      const cam = frameRegion(region, framing, view(t), fill * style.settle.zoom, [-miss, miss * 0.5])
      if (t > stops[i - 1].to && t < s.from) frames.push({ from: t, to: t, a: cam, b: cam })
    }
    frames.push({
      from: s.from,
      to: s.to,
      a: frameRegion(region, framing, view(s.from), fill * (1 - creep / 2), [slip / 2, 0]),
      b: frameRegion(region, framing, view(s.to), fill * (1 + creep / 2), [-slip / 2, 0]),
    })
  })

  const place = (c: Camera): Vec3 => [c.panX * radius, c.panY * radius, c.panZ * radius]
  const widest = Math.log(Math.min(base.zoom, ...frames.map((f) => f.a.zoom)))
  const moves = frames.slice(1).map((next, i) => {
    const prev = frames[i]
    const l0 = Math.log(prev.b.zoom)
    const l1 = Math.log(next.a.zoom)
    const apart = (Math.hypot(...sub(place(next.a), place(prev.b))) / radius) * Math.exp(Math.max(l0, l1))
    const room = Math.max(0, Math.min(l0, l1) - widest)
    // Corrections after landing are too small to pull back for.
    const correcting = prev.to === prev.from
    const lift = correcting ? 0 : Math.min(style.lift * Math.log1p(apart * 0.7), room)
    // Logarithms throughout, because zoom keys ease by ratio: 1 to 2 takes as long as 2 to 4.
    const closeness = (x: number) => lerp(l0, l1, progress(x)) - lift * bump(x)
    const zoom = (x: number) => Math.exp(closeness(x))
    // The target crosses the frame at an even pace too, so it covers less ground while close in.
    const steps = 48
    const covered = [0]
    for (let k = 1; k <= steps; k++) {
      covered.push(covered[k - 1] + (progress(k / steps) - progress((k - 1) / steps)) / zoom((k - 0.5) / steps))
    }
    const pan = (x: number) => {
      const k = Math.min(steps - 1, Math.floor(x * steps))
      return lerp(covered[k], covered[k + 1], x * steps - k) / covered[steps]
    }
    return { closeness, zoom, pan }
  })
  const zoomAt: Weight = (i, x) => moves[i].zoom(x)
  const framed = (pick: (c: Camera) => number) =>
    frames.map((f): Rest => ({ from: f.from, to: f.to, a: pick(f.a), b: pick(f.b) }))
  const panning = (pick: (c: Camera) => number) => {
    const rests = framed(pick)
    return channel(rests, (i) => (x) => lerp(rests[i].b, rests[i + 1].a, moves[i].pan(x)), 0.05, frame, zoomAt)
  }

  /* Focus, a beat behind the camera. It opens and ends on the glass, for what the camera turns around may be a palm rest. */

  const deviceId = motionDevice(shot, regions)
  const settled = evaluateShot(shot, settledAt(shot)).devices.find((d) => d.id === deviceId)
  const lift = regions.find((r) => r.deviceId === deviceId)?.lift ?? 0
  const device = settled && raised(settled, lift)
  const pulling = stops.map((s) => {
    const lag = Math.min(style.lag, (s.to - s.from) / 3)
    const cam = view((s.from + s.to) / 2)
    const wide = s.region ? null : glassInView({ ...cam, shake: 0 }, framing, regions)
    const world = s.region?.center ?? wide?.spot ?? s.target
    let { range, strength } = shot.focus
    if (wide) range = Math.max(range, (wide.depth / radius) * 0.8)
    if (s.region) {
      // Enough depth to read the area, no more.
      const box = projectRegion(frameRegion(s.region, framing, cam, fill), framing, s.region)
      range = Math.max(range, ((box.far - box.near) / radius) * 0.8)
      strength = Math.min(40, strength * (style.blur ?? 1))
    }
    return {
      from: s === stops[0] ? 0 : frame(s.from + lag),
      to: s === stops[stops.length - 1] ? s.to : frame(s.to + lag),
      range,
      strength,
      point: device ? worldToDevice(device, world) : world,
    }
  })
  const pull = (pick: (p: (typeof pulling)[number]) => number) => {
    const rests = pulling.map((p): Rest => ({ from: p.from, to: p.to, a: pick(p), b: pick(p) }))
    return channel(rests, (i) => (x) => lerp(rests[i].b, rests[i + 1].a, progress(x)), 0.02, frame)
  }

  const tracks: Tracks = {}
  const write = (path: string, planned: Keyframe[], rest: number | null) => {
    // A move in too little time can leave the same frame that it arrives in. The key that goes on from there counts.
    const keys = planned.filter((k, i) => !planned[i + 1] || planned[i + 1].t - k.t > 1e-4)
    const values = keys.map((k) => k.v as number)
    const same = (i: number, j: number) => Math.abs(values[i] - values[j]) < 1e-4
    // A key between two equal ones says nothing.
    const telling = keys.filter((_, i) => (i > 0 && !same(i, i - 1)) || (i < keys.length - 1 && !same(i, i + 1)))
    if (!telling.length && rest !== null && Math.abs(values[0] - rest) < 1e-4) return
    tracks[path] = (telling.length ? telling : keys.slice(0, 1)).map((k) => ({
      ...k,
      v: Math.round((k.v as number) * 1e5) / 1e5,
    }))
  }
  write('camera.yaw', yaw, base.yaw)
  write('camera.pitch', pitch, base.pitch)
  write('camera.roll', roll, base.roll)
  const zoom = channel(framed((c) => Math.log(c.zoom)), (i) => moves[i].closeness, 0.045, frame)
  write('camera.zoom', zoom.map((k) => ({ ...k, v: Math.exp(k.v as number) })), base.zoom)
  write('camera.panX', panning((c) => c.panX), base.panX)
  write('camera.panY', panning((c) => c.panY), base.panY)
  write('camera.panZ', panning((c) => c.panZ), base.panZ)
  write('camera.lens', lens, base.lens)
  const shake = Math.max(base.shake, style.shake ?? 0)
  write('camera.shake', [{ t: 0, v: shake, ease: 'smooth' }], base.shake)
  for (const i of [0, 1, 2]) write(`focus.point.${i}`, pull((p) => p.point[i]), null)
  write('focus.range', pull((p) => p.range), shot.focus.range)
  write('focus.strength', pull((p) => p.strength), shot.focus.strength)
  return tracks
}

/** The device focus points are attached to. */
const motionDevice = (shot: Shot, regions: readonly MotionRegion[]) =>
  regions.find((r) => r.deviceId)?.deviceId ?? shot.devices[0]?.id ?? null

/** The shot with its camera work replaced. With no regions, the camera goes back to its own composition. */
export function withAutoMotion(
  shot: Shot,
  framing: MotionFraming,
  regions: readonly MotionRegion[],
  options?: MotionOptions,
): Shot {
  const kept = unplanned(shot.tracks)
  // Moves planned for another shape of frame are out of date now. They are planned again when it returns.
  const compositions = shot.compositions.map((c) => ({ ...c, tracks: unplanned(c.tracks) }))
  if (!regions.length) {
    const { focus, motion } = shot
    const found = focus.target === 'point' ? { ...focus, target: 'auto' as const } : focus
    return {
      ...shot,
      motion: { ...motion, blurred: false },
      focus: motion.blurred ? { ...found, enabled: false } : found,
      tracks: kept,
      compositions,
    }
  }
  const first = !shot.tracks['focus.point.0']
  // Someone who changed the opening frame of an earlier plan meant it to stay that way.
  const planned = first ? shot : { ...shot, camera: evaluateShot(shot, 0).camera }
  return {
    ...planned,
    motion: { ...shot.motion, pullOut: returns(shot, options), blurred: first ? !shot.focus.enabled : shot.motion.blurred },
    focus: {
      ...shot.focus,
      // Switch lens blur on once. After that, off means off.
      ...(first ? { enabled: true, mode: 'lens' as const } : {}),
      target: 'point',
      deviceId: motionDevice(shot, regions),
    },
    tracks: { ...kept, ...autoMotion(planned, framing, regions, options) },
    compositions,
  }
}
