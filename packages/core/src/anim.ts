import { type Bezier, type Stroke, fitEase, handles, restOf } from './curves'
import type { Ease, Keyframe, Shot, Tracks } from './schema'
import { clamp } from './vec'

/* ------------------------------------------------------------------ easing */

/** Handles stay within their segment in time. Beyond it a curve would be in two places at one moment. */
export const inTime = ([x1, y1, x2, y2]: Bezier): Bezier => [clamp(x1, 0, 1), y1, clamp(x2, 0, 1), y2]

function bezier(...handles: Bezier) {
  const [x1, y1, x2, y2] = inTime(handles)
  const cx = 3 * x1
  const bx = 3 * (x2 - x1) - cx
  const ax = 1 - cx - bx
  const cy = 3 * y1
  const by = 3 * (y2 - y1) - cy
  const ay = 1 - cy - by
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t
  const sy = (t: number) => ((ay * t + by) * t + cy) * t
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx
  return (x: number) => {
    if (x <= 0) return 0
    if (x >= 1) return 1
    let t = x
    for (let i = 0; i < 6; i++) {
      const err = sx(t) - x
      if (Math.abs(err) < 1e-6) return sy(t)
      const d = dx(t)
      if (Math.abs(d) < 1e-6) break
      t -= err / d
    }
    let lo = 0
    let hi = 1
    t = x
    for (let i = 0; i < 32; i++) {
      const v = sx(t)
      if (Math.abs(v - x) < 1e-6) break
      if (v < x) lo = t
      else hi = t
      t = (lo + hi) / 2
    }
    return sy(t)
  }
}

/** Named curves, tuned for camera work: soft starts, long settles, no snap. */
const NAMED: Record<string, Bezier> = {
  linear: [1 / 3, 1 / 3, 2 / 3, 2 / 3],
  smooth: [0.6, 0, 0.2, 1],
  in: [0.55, 0, 0.9, 0.6],
  out: [0.12, 0.6, 0.25, 1],
  expo: [0.85, 0, 0.1, 1],
  back: [0.34, 1.4, 0.5, 1],
}

const smooth = bezier(...NAMED.smooth)

export const EASES: Record<string, (x: number) => number> = {
  linear: (x) => x,
  smooth,
  // What it runs on from and to are the keys around it. On its own there are none.
  flow: smooth,
  in: bezier(...NAMED.in),
  out: bezier(...NAMED.out),
  expo: bezier(...NAMED.expo),
  back: bezier(...NAMED.back),
  spring: (x) => (x >= 1 ? 1 : 1 - Math.exp(-6.2 * x) * Math.cos(9 * x) * (1 - x)),
  hold: (x) => (x >= 1 ? 1 : 0),
}

const bezierCache = new Map<string, (x: number) => number>()
/** Dragging a curve handle asks for a new curve every frame. */
const MAX_BEZIERS = 512

export function ease(kind: Ease, x: number): number {
  if (typeof kind === 'string') return (EASES[kind] ?? smooth)(x)
  const key = kind.join()
  let fn = bezierCache.get(key)
  if (!fn) {
    // Starting over is cheaper than tracking use: the curves on screen are back within a frame.
    if (bezierCache.size >= MAX_BEZIERS) bezierCache.clear()
    bezierCache.set(key, (fn = bezier(...kind)))
  }
  return fn(x)
}

/* -------------------------------------------------------------- keyframes */

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const toSrgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)

/** Mixes two hex colours in linear light. */
export function mixColor(a: string, b: string, k: number): string {
  const pa = Number.parseInt(a.slice(1), 16)
  const pb = Number.parseInt(b.slice(1), 16)
  let out = 0
  for (const shift of [16, 8, 0]) {
    const ca = toLinear(((pa >> shift) & 255) / 255)
    const cb = toLinear(((pb >> shift) & 255) / 255)
    const c = Math.round(Math.min(1, Math.max(0, toSrgb(ca + (cb - ca) * k))) * 255)
    out |= c << shift
  }
  return `#${out.toString(16).padStart(6, '0')}`
}

/** Fields that feel even when they grow by ratio: going from 1 to 2 looks as far as from 2 to 4. */
const RATIO_PATHS = new Set(['camera.zoom', 'camera.lens'])

export const growsByRatio = (path: string | undefined, a: unknown, b: unknown) =>
  path !== undefined && RATIO_PATHS.has(path) && Number(a) > 0 && Number(b) > 0

/** How much a field changes in a second from one key to the next. Colours have no direction to go on in. */
function pace(a: Keyframe, b: Keyframe, path?: string): number {
  if (typeof a.v !== 'number' || typeof b.v !== 'number') return 0
  return (growsByRatio(path, a.v, b.v) ? Math.log(b.v / a.v) : b.v - a.v) / Math.max(1e-6, b.t - a.t)
}

/** The handles of a curve. Springs and holds have none. */
const bezierOf = (kind: Ease): Bezier | undefined => (typeof kind === 'string' ? NAMED[kind] : inTime(kind))

/** When a spring turns back, as shares of its time. After that it moves less than anybody sees. */
const SWINGS = [0.271, 0.612]

/** What is left of a curve after a share `x` of its time. No bezier swings like a spring, but from one turn to the next it is one. */
export function strokesAfter(kind: Ease, x: number): Stroke<Ease>[] {
  const curve = bezierOf(kind)
  if (kind !== 'spring') return curve && kind !== 'linear' ? restOf(curve, x) : [{ from: x, ease: kind }]
  const { spring } = EASES
  // A stroke that is all but over goes with the next one.
  const times = [x, ...SWINGS.filter((at) => at > x + 0.02), 1]
  return times.slice(0, -1).map((from, i) => {
    const [to, start] = [times[i + 1], spring(from)]
    const stroke = (u: number) => (spring(from + (to - from) * u) - start) / (spring(to) - start)
    return { from, ease: fitEase(stroke, [i ? 0 : stroke(0.01) / 0.01, 0]) }
  })
}

/** How fast a curve leaves and arrives, where 1 is constant speed. Springs and holds are met at rest. */
function speeds(kind: Ease): [leaving: number, arriving: number] {
  const curve = bezierOf(kind)
  if (!curve) return [0, 0]
  const [x1, y1, x2, y2] = curve
  return [x1 > 1e-3 ? y1 / x1 : 0, x2 < 0.999 ? (1 - y2) / (1 - x2) : 0]
}

/**
 * The speed at which a value passes a key, zero where it rests: at either end,
 * where it turns back, and wherever a neighbouring curve comes to rest. Between
 * two that flow it is the mean that never carries a value past its keys.
 */
export function passing(keys: readonly Keyframe[], i: number, path?: string): number {
  const [a, b, c] = [keys[i - 1], keys[i], keys[i + 1]]
  if (!a || !c || (a.ease !== 'flow' && b.ease !== 'flow')) return 0
  const [before, after] = [pace(a, b, path), pace(b, c, path)]
  if (before * after <= 0) return 0
  if (a.ease !== 'flow') return speeds(a.ease)[1] * before
  if (b.ease !== 'flow') return speeds(b.ease)[0] * after
  const [p, q] = [b.t - a.t, c.t - b.t]
  return (3 * (p + q)) / ((2 * q + p) / before + (q + 2 * p) / after)
}

/** The curve from key `i` to the next one. `flow` takes its shape from the keys around it. */
export function curveFrom(keys: readonly Keyframe[], i: number, path?: string): Ease {
  const kind = keys[i].ease
  if (kind !== 'flow' || !keys[i + 1]) return kind
  const own = pace(keys[i], keys[i + 1], path)
  const speed = (at: number) => (own ? clamp(passing(keys, at, path) / own, 0, 3) : 0)
  const [s0, s1] = [speed(i), speed(i + 1)]
  if (!s0 && !s1) return 'smooth'
  // An end at rest holds on a little longer, so that the way in and out is as soft as a move of its own.
  return handles(s0, s1, s0 ? 1 / 3 : 0.45, s1 ? 1 / 3 : 0.5)
}

/**
 * Value of a sorted keyframe list at time `t`. `path` is the field it drives,
 * because zoom and focal length ease by ratio.
 */
export function sampleKeys(keys: readonly Keyframe[], t: number, path?: string): number | string | undefined {
  const n = keys.length
  if (n === 0) return undefined
  if (n === 1 || t <= keys[0].t) return keys[0].v
  if (t >= keys[n - 1].t) return keys[n - 1].v
  let lo = 0
  let hi = n - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (keys[mid].t <= t) lo = mid
    else hi = mid
  }
  const a = keys[lo]
  const b = keys[hi]
  const k = ease(curveFrom(keys, lo, path), (t - a.t) / Math.max(1e-6, b.t - a.t))
  if (typeof a.v === 'number' && typeof b.v === 'number') {
    return growsByRatio(path, a.v, b.v) ? a.v * (b.v / a.v) ** k : a.v + (b.v - a.v) * k
  }
  if (typeof a.v === 'string' && typeof b.v === 'string') return mixColor(a.v, b.v, Math.min(1, Math.max(0, k)))
  return a.v
}

/* ------------------------------------------------------------------ paths */

type Bag = Record<string, unknown>

/** Array segments match an element `id` first, then an index. */
function step(node: unknown, key: string): unknown {
  if (Array.isArray(node)) {
    const byId = node.find((e) => e && typeof e === 'object' && (e as Bag).id === key)
    return byId ?? node[Number(key)]
  }
  if (node && typeof node === 'object' && Object.hasOwn(node, key)) return (node as Bag)[key]
  return undefined
}

export function getPath(root: unknown, path: string): unknown {
  let node = root
  for (const key of path.split('.')) node = step(node, key)
  return node
}

/** Immutable set. Returns `root` unchanged when the path does not exist. */
export function setPath<T>(root: T, path: string, value: unknown): T {
  const walk = (node: unknown, keys: string[]): unknown => {
    const [key, ...rest] = keys
    if (Array.isArray(node)) {
      let i = node.findIndex((e) => e && typeof e === 'object' && (e as Bag).id === key)
      if (i < 0) i = /^\d+$/.test(key) ? Number(key) : -1
      if (i < 0 || i >= node.length) return node
      const next = rest.length ? walk(node[i], rest) : value
      if (next === node[i]) return node
      const copy = node.slice()
      copy[i] = next
      return copy
    }
    if (node && typeof node === 'object' && Object.hasOwn(node, key)) {
      const cur = (node as Bag)[key]
      const next = rest.length ? walk(cur, rest) : value
      return next === cur ? node : { ...(node as Bag), [key]: next }
    }
    return node
  }
  return walk(root, path.split('.')) as T
}

/** The shot as it looks at `t`, with every track applied. */
export function evaluateShot(shot: Shot, t: number): Shot {
  let out = shot
  for (const path in shot.tracks as Tracks) {
    const v = sampleKeys(shot.tracks[path], t, path)
    if (v !== undefined) out = setPath(out, path, v)
  }
  return out
}

/** Adds or replaces the key at `t`, keeping the list sorted. */
export function upsertKey(keys: readonly Keyframe[], key: Keyframe, tolerance = 1e-3): Keyframe[] {
  const out = keys.filter((k) => Math.abs(k.t - key.t) > tolerance)
  out.push(key)
  return out.sort((a, b) => a.t - b.t)
}

/** Makes the way to and from a key flow. Before it, only a curve that would have come to rest there gives way. */
function flowThrough(keys: readonly Keyframe[], i: number): Keyframe[] {
  const gives = (at: number) => at === i || (at === i - 1 && keys[at].ease === 'smooth')
  return keys.map((k, at) => (gives(at) ? { ...k, ease: 'flow' } : k))
}

/**
 * Sets a value at `t` the way a hand does: a key that is there keeps its curve,
 * and a new one is passed without a stop when its neighbours lead the same way.
 */
export function placeKey(keys: readonly Keyframe[], t: number, v: Keyframe['v'], tolerance = 1e-3): Keyframe[] {
  const there = keys.find((k) => Math.abs(k.t - t) <= tolerance)
  if (there) return keys.map((k) => (k === there ? { ...k, v } : k))
  const next = upsertKey(keys, { t, v, ease: 'flow' }, tolerance)
  return flowThrough(next, next.findIndex((k) => k.t === t))
}
