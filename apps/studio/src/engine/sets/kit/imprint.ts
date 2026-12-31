import type { Shot } from '@packshot/core'
import type { SetContext } from '../../contracts'
import type { Footprint } from './stage-set'

const RAD = Math.PI / 180
/** What of a device is lower than this rests on the ground. */
const LOW = 0.12
/** From here up to that height its weight lets go of the ground. */
const FREE = 0.04
/** How far soft ground presses into what lies on it. */
const PRESS = 0.02
/** How gently ground bends away where a device keeps it down. */
const BEND = 0.016

type Point = [x: number, z: number]

/** Convex hull, counter-clockwise. */
function hull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const turn = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const side = (list: Point[]) => {
    const out: Point[] = []
    for (const p of list) {
      while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], p) <= 1e-6) out.pop()
      out.push(p)
    }
    return out.slice(0, -1)
  }
  return [...side(sorted), ...side(sorted.reverse())]
}

/** Signed distance from a point to a convex polygon, negative inside. `near` becomes the closest point of it. */
function distance(points: Point[], x: number, z: number, near: Point): number {
  let inside = true
  let best = Number.POSITIVE_INFINITY
  const n = points.length
  for (let i = 0; i < n; i++) {
    const [ax, az] = points[i]
    const [bx, bz] = points[(i + 1) % n]
    const ex = bx - ax
    const ez = bz - az
    const px = x - ax
    const pz = z - az
    if (ex * pz - ez * px < 0) inside = false
    const t = Math.min(1, Math.max(0, (px * ex + pz * ez) / (ex * ex + ez * ez || 1)))
    const dx = px - ex * t
    const dz = pz - ez * t
    const d = dx * dx + dz * dz
    if (d < best) {
      best = d
      near[0] = ax + ex * t
      near[1] = az + ez * t
    }
  }
  if (!inside) return Math.sqrt(best)
  near[0] = x
  near[1] = z
  return -Math.sqrt(best)
}

/** Slopes along which a device is looked at from below: tilted by these angles to all sides, and level. */
const TILTS: Point[] = []
for (const tilt of [78, 62, 45, 30, 18, 8])
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2
    TILTS.push([Math.cos(a) * Math.tan(tilt * RAD), Math.sin(a) * Math.tan(tilt * RAD)])
  }
TILTS.push([0, 0])

/** The underside of a device. Between two parts that reach down it is taken to be as low as they are. */
class Underside {
  /** Lowest height that a point at x, z of it can have, once for every tilt: a, b, c of a * x + b * z + c. */
  private planes: Float64Array
  private reach = 0

  /** `points` are x, y, z in the frame of the set, with the ground at zero. */
  constructor(points: number[]) {
    this.planes = new Float64Array(TILTS.length * 3)
    TILTS.forEach(([a, b], k) => {
      let c = Number.POSITIVE_INFINITY
      for (let i = 0; i < points.length; i += 3) c = Math.min(c, points[i + 1] - a * points[i] - b * points[i + 2])
      this.planes.set([a, b, c], k * 3)
    })
    for (let i = 0; i < points.length; i += 3) this.reach = Math.max(this.reach, Math.hypot(points[i], points[i + 2]))
  }

  /** Its height above x, z, or anything above `enough` if it is higher than that. */
  at(x: number, z: number, enough: number): number {
    if (x * x + z * z > (this.reach + LOW) ** 2) return Number.POSITIVE_INFINITY
    const p = this.planes
    let y = Number.NEGATIVE_INFINITY
    for (let i = 0; i < p.length && y <= enough; i += 3) y = Math.max(y, p[i] * x + p[i + 1] * z + p[i + 2])
    return y
  }
}

const closest: Point = [0, 0]

/** How far apart ground and device are by its outline alone, where the device rises to `height` at the closest point. */
function lifted(apart: number, height: number): number {
  const free = Math.max(0, height - FREE)
  if (!free) return apart
  const hover = (free * free) / (free + FREE)
  // Neither the outline nor the height at which that was cut may show in the ground as an edge.
  if (apart > 0) return Math.hypot(apart, hover)
  return apart * Math.max(0, 1 - free / (LOW - FREE)) + hover
}

/** Where devices press into soft ground, in the frame of the set. */
export class Imprint {
  /** Distance from the centre to the furthest point above which there is a device. */
  readonly reach: number
  private prints: Point[][]
  private devices: number[][]
  private undersides: Underside[] | undefined
  private lifts: boolean[] | undefined

  constructor(shot: Shot, { groundY, points }: SetContext, f: Footprint) {
    const c = Math.cos(shot.set.rotation * RAD)
    const s = Math.sin(shot.set.rotation * RAD)
    // World to set, which is turned around its own centre.
    this.devices = (f.moving ? [] : points()).map((p) => {
      for (let i = 0; i < p.length; i += 3) {
        const x = p[i] - f.x
        const z = p[i + 2] - f.z
        p[i] = x * c - z * s
        p[i + 1] -= groundY
        p[i + 2] = x * s + z * c
      }
      return p
    })
    // Whatever moves is given the room it needs instead of an outline of its own.
    this.prints = f.moving ? [box(f.width / 2, f.depth / 2)] : this.devices.map(outline)
    let reach = 0
    for (const [x, z] of this.prints.flat()) reach = Math.max(reach, Math.hypot(x, z))
    for (const p of this.devices) for (let i = 0; i < p.length; i += 3) reach = Math.max(reach, Math.hypot(p[i], p[i + 2]))
    this.reach = reach
  }

  /** Made when they are first asked for, since most changes leave the ground as it is. */
  private get bodies(): Underside[] {
    return (this.undersides ??= this.devices.map((p) => new Underside(p)))
  }

  /** Whether a device leaves the ground within its outline. The underside is convex, so its corners tell. */
  private get rises(): boolean[] {
    return (this.lifts ??= this.devices.map((_, i) => this.prints[i].some(([x, z]) => this.bodies[i].at(x, z, FREE) > FREE)))
  }

  /** Whether the ground that was laid for another one still fits. Dragging a device takes its ground along. */
  matches(other: Imprint | null): boolean {
    const near = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 1e-3)
    if (this.devices.length !== other?.devices.length || this.prints.length !== other.prints.length) return false
    // Outlines of things that move are all there is of them. Otherwise they follow from the points.
    if (!this.devices.length) return this.prints.every((p, i) => near(p.flat(), other.prints[i].flat()))
    return this.devices.every((p, i) => near(p, other.devices[i]))
  }

  /** From the outline of the closest device where that touches the ground, negative underneath. */
  distance = (x: number, z: number): number => {
    let d = 1e3
    this.prints.forEach((p, i) => {
      if (p.length < 3) return
      const apart = distance(p, x, z, closest)
      d = Math.min(d, this.rises[i] ? lifted(apart, this.bodies[i].at(closest[0], closest[1], LOW)) : apart)
    })
    return d
  }

  /** The height that ground wants to have, or what the devices leave it. */
  under(x: number, z: number, height: number): number {
    const enough = height + BEND - PRESS
    let most = Number.POSITIVE_INFINITY
    for (const u of this.bodies) most = Math.min(most, u.at(x, z, enough) + PRESS)
    if (height < most - BEND) return height
    const k = Math.min(1, Math.max(0, 0.5 + (height - most) / (2 * BEND)))
    return height + (most - height) * k - BEND * k * (1 - k)
  }
}

/** What of a device touches the ground, or nothing if it hovers. */
function outline(points: number[]): Point[] {
  const low: Point[] = []
  for (let i = 0; i < points.length; i += 3) if (points[i + 1] < LOW) low.push([points[i], points[i + 2]])
  return hull(low)
}

const box = (x: number, z: number): Point[] => [
  [-x, -z],
  [x, -z],
  [x, z],
  [-x, z],
]
