import * as THREE from 'three'
import { type Outline, polygon } from '../kit/geometry'

/**
 * Surfaces stretched between two outlines.
 *
 * A foldable's halves are lopsided: generous corners and a soft edge on the
 * free side, a tight square edge at the hinge. A plain loft insets every side
 * by the same amount, so here each point of the outer outline travels to its
 * partner on an inner outline instead. Normals stay analytic.
 */

/** One column of a surface: a point on the body outline and where it heads on the front and the back. */
export interface Station {
  /** Arc length along the body outline. */
  s: number
  outer: THREE.Vector2
  front: THREE.Vector2
  back: THREE.Vector2
  /** Unit tangents of the three outlines, counter-clockwise. */
  along: { outer: THREE.Vector2; front: THREE.Vector2; back: THREE.Vector2 }
}

/** One row: `t` runs from the outer outline (0) to the inner one (1), `dt` and `dz` give the slope towards the back. */
export interface Row {
  t: number
  z: number
  dt: number
  dz: number
}

/** Quarter of an edge, from the middle of the side wall to where the face turns flat. */
export interface Edge {
  /** Straight part of the wall above the middle. */
  flat: number
  /** Height of the curve that follows. */
  depth: number
  /** Superellipse exponent. 2 is an ellipse, higher is boxier. */
  power: number
}

const tangent = (n: THREE.Vector2) => new THREE.Vector2(-n.y, n.x)

/** Samples three outlines of equal topology at every vertex, plus any extra arc lengths. */
export function stations(outer: Outline, front: Outline, back: Outline, extra: number[] = []): Station[] {
  const n = outer.points.length
  const total = outer.lengths[n]
  const stops = [
    ...outer.lengths.map((s) => ({ s, extra: false })),
    ...extra.map((s) => ({ s: (s + total) % total, extra: true })),
  ]
    .sort((a, b) => a.s - b.s)
    // Extras make way for vertices of the outline and for an equal extra before them.
    .filter((stop, i, all) => !stop.extra || all.every((o, k) => (o.extra && k >= i) || Math.abs(o.s - stop.s) > 1e-4))
  let i = 0
  return stops.map(({ s }) => {
    while (i < n - 1 && outer.lengths[i + 1] <= s) i++
    const f = (s - outer.lengths[i]) / (outer.lengths[i + 1] - outer.lengths[i])
    const j = (i + 1) % n
    const at = (o: Outline) => o.points[i].clone().lerp(o.points[j], f)
    const along = (o: Outline) => tangent(o.normals[i].clone().lerp(o.normals[j], f).normalize())
    return {
      s,
      outer: at(outer),
      front: at(front),
      back: at(back),
      along: { outer: along(outer), front: along(front), back: along(back) },
    }
  })
}

/** Straight run of stations between two points, for parts that are not closed rings. */
export function straight(from: THREE.Vector2, to: THREE.Vector2, inward: THREE.Vector2, steps: number): Station[] {
  const t = to.clone().sub(from).normalize()
  return Array.from({ length: steps + 1 }, (_, i) => {
    const outer = from.clone().lerp(to, i / steps)
    const inner = outer.clone().add(inward)
    return { s: outer.distanceTo(from), outer, front: inner, back: inner, along: { outer: t, front: t, back: t } }
  })
}

/** The part of a closed ring that passes `keep`, as one continuous run. */
export function run(ring: Station[], keep: (st: Station) => boolean): Station[] {
  const total = ring[ring.length - 1].s
  const loop = ring.slice(0, -1)
  const start = loop.findIndex((st, i) => keep(st) && !keep(loop[(i || loop.length) - 1]))
  const out: Station[] = []
  for (let i = start; i < start + loop.length; i++) {
    const st = loop[i % loop.length]
    if (!keep(st)) break
    out.push(i < loop.length ? st : { ...st, s: st.s + total })
  }
  return out
}

/** Part of a convex outline to the right (`side` 1) or left (-1) of a vertical line. */
export function clip(o: Outline, x: number, side: 1 | -1): Outline {
  const inside = (p: THREE.Vector2) => side * (p.x - x) >= 0
  return polygon(
    o.points.flatMap((a, i) => {
      const b = o.points[(i + 1) % o.points.length]
      const kept = inside(a) ? [a] : []
      return inside(a) === inside(b) ? kept : [...kept, a.clone().lerp(b, (x - a.x) / (b.x - a.x))]
    }),
  )
}

/** Arc length of the point on an outline nearest to (x, y). */
export function arcAt(o: Outline, x: number, y: number): number {
  const p = new THREE.Vector2(x, y)
  let best = Number.POSITIVE_INFINITY
  let s = 0
  o.points.forEach((a, i) => {
    const b = o.points[(i + 1) % o.points.length]
    const d = b.clone().sub(a)
    const t = THREE.MathUtils.clamp(p.clone().sub(a).dot(d) / d.lengthSq(), 0, 1)
    const distance = a.clone().addScaledVector(d, t).distanceTo(p)
    if (distance < best) {
      best = distance
      s = o.lengths[i] + t * d.length()
    }
  })
  return s
}

/** Share of an edge's height that is sampled by height. The rest is sampled by reach, where it turns flat. */
const KNEE = 0.72

/** Row of an edge at height `z` above (`sign` 1) or below (-1) the middle of the wall. */
function rowAt(e: Edge, sign: 1 | -1, z: number): Row {
  if (z <= e.flat) return { t: 0, z: sign * z, dt: 0, dz: -1 }
  const k = (z - e.flat) / e.depth
  return slope(e, sign, 1 - (1 - k ** e.power) ** (1 / e.power), k)
}

function slope(e: Edge, sign: 1 | -1, t: number, k: number): Row {
  const across = k ** (e.power - 1) / e.depth
  const down = (1 - t) ** (e.power - 1)
  const len = Math.hypot(across, down)
  return { t, z: sign * (e.flat + k * e.depth), dt: (-sign * across) / len, dz: -down / len }
}

/** Rows of an edge between two fractions of its reach, ordered from the wall towards the face. */
export function edgeRows(e: Edge, sign: 1 | -1, from: number, to: number, levels: number[] = [], steps = 8): Row[] {
  const knee = rowAt(e, sign, e.flat + KNEE * e.depth).t
  const even: Row[] = []
  if (from < knee) {
    if (e.flat > 0) even.push(rowAt(e, sign, 0))
    for (let i = 0; i < steps; i++) even.push(rowAt(e, sign, e.flat + (KNEE * e.depth * i) / steps))
  }
  const start = Math.max(from, knee)
  for (let i = 0; i <= steps; i++) {
    const t = start + (to - start) * (i / steps) ** 1.3
    even.push(slope(e, sign, t, (1 - (1 - t) ** e.power) ** (1 / e.power)))
  }
  // Openings start and end at exact heights. Regular rows that nearly coincide make way for them.
  const wanted = levels.filter((z) => z > 0.02 && z < e.flat + e.depth * 0.97).map((z) => rowAt(e, sign, z))
  const last = even.length - 1
  return [...even.filter((r, i) => i === 0 || i === last || wanted.every((w) => Math.abs(w.z - r.z) > 0.08)), ...wanted]
    .filter((r) => r.t >= from && r.t <= to)
    .sort((x, y) => sign * (x.z - y.z))
    .filter((r, i, all) => i === 0 || Math.abs(r.z - all[i - 1].z) > 1e-4 || r.t - all[i - 1].t > 1e-4)
}

/** Rounded bar between the two outlines, as rows from its inner foot over the top to its outer foot. */
export function ridgeRows(
  width: number,
  top: number,
  inner: { r: number; foot: number },
  outer: { r: number; foot: number },
): Row[] {
  const rows: Row[] = [{ t: 1, z: inner.foot, dt: 0, dz: 1 }]
  const turn = (r: number, centre: number, from: number, to: number) => {
    for (let i = 0; i <= 6; i++) {
      const a = THREE.MathUtils.degToRad(from + ((to - from) * i) / 6)
      rows.push({
        t: (centre - Math.cos(a) * r) / width,
        z: top - r + Math.sin(a) * r,
        dt: -Math.sin(a) / width,
        dz: -Math.cos(a),
      })
    }
  }
  turn(inner.r, width - inner.r, 180, 90)
  turn(outer.r, outer.r, 90, 0)
  rows.push({ t: 0, z: outer.foot, dt: 0, dz: -1 })
  return rows
}

const T1 = new THREE.Vector3()
const T2 = new THREE.Vector3()

function evaluate(st: Station, row: Row, position: THREE.Vector3, normal: THREE.Vector3) {
  const face = row.z >= 0 ? 'front' : 'back'
  const q = st[face]
  const dx = q.x - st.outer.x
  const dy = q.y - st.outer.y
  position.set(st.outer.x + dx * row.t, st.outer.y + dy * row.t, row.z)
  T1.set(dx * row.dt, dy * row.dt, row.dz)
  const a = st.along.outer
  const b = st.along[face]
  T2.set(a.x + (b.x - a.x) * row.t, a.y + (b.y - a.y) * row.t, 0)
  normal.crossVectors(T1, T2).normalize()
}

/** Accumulates vertices and faces of one geometry. */
class Builder {
  private position: number[] = []
  private normal: number[] = []
  private uv: number[] = []
  private index: number[] = []
  private light: number[] = []

  /** `light` darkens a vertex. Use it on all vertices of a surface or on none. */
  vertex(p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, light?: number): number {
    if (light !== undefined) this.light.push(light, light, light)
    this.position.push(p.x, p.y, p.z)
    this.normal.push(n.x, n.y, n.z)
    this.uv.push(u, v)
    return this.position.length / 3 - 1
  }

  quad(a: number, b: number, c: number, d: number) {
    this.index.push(a, b, c, a, c, d)
  }

  triangle(a: number, b: number, c: number) {
    this.index.push(a, b, c)
  }

  get empty() {
    return !this.index.length
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    if (this.light.length) g.setAttribute('color', new THREE.Float32BufferAttribute(this.light, 3))
    g.setIndex(this.index)
    return g
  }
}

type CellTarget = 'body' | 'band' | 'none'

/** Turns stations and rows into quads. `pick` routes each cell to a geometry or leaves it out. */
function grid(
  track: Station[],
  rows: Row[],
  builders: { body: Builder; band: Builder },
  pick: (c: number, r: number) => CellTarget,
) {
  const p = new THREE.Vector3()
  const n = new THREE.Vector3()
  let v = 0
  const heights = rows.map((row, i) => {
    if (i) v += Math.hypot(row.z - rows[i - 1].z, (row.t - rows[i - 1].t) * track[0].outer.distanceTo(track[0].front))
    return v
  })
  const known = { body: new Map<number, number>(), band: new Map<number, number>() }
  const at = (target: 'body' | 'band', c: number, r: number) => {
    const key = r * track.length + c
    let i = known[target].get(key)
    if (i === undefined) {
      evaluate(track[c], rows[r], p, n)
      i = builders[target].vertex(p, n, track[c].s, heights[r])
      known[target].set(key, i)
    }
    return i
  }
  for (let r = 0; r < rows.length - 1; r++) {
    if (Math.abs(rows[r].t - rows[r + 1].t) < 1e-7 && Math.abs(rows[r].z - rows[r + 1].z) < 1e-7) continue
    for (let c = 0; c < track.length - 1; c++) {
      const target = pick(c, r)
      if (target === 'none') continue
      builders[target].quad(at(target, c, r), at(target, c, r + 1), at(target, c + 1, r + 1), at(target, c + 1, r))
    }
  }
}

/** Plain surface over a run of stations. */
export function sweep(track: Station[], rows: Row[]): THREE.BufferGeometry {
  const body = new Builder()
  grid(track, rows, { body, band: body }, () => 'body')
  return body.build()
}

/** Pill-shaped hole in the side wall. */
export interface Opening {
  s: number
  /** Height of its centre above the middle of the wall. */
  z: number
  /** Overall length along the wall and width across it. Equal values make a round hole. */
  length: number
  width: number
  depth: number
  /** Broken edge that catches a thin ring of light. */
  bevel: number
}

export interface FrameOptions {
  outlines: { body: Outline; front: Outline; back: Outline }
  front: Edge & { end: number; drop: number }
  back: Edge & { end: number; drop: number }
  openings: Opening[]
  bands: { s: number; width: number }[]
  /** Leaves the front of the wall open, for the side the display folds over. */
  open(a: Station, b: Station): boolean
}

export interface Frame {
  body: THREE.BufferGeometry
  bands: THREE.BufferGeometry | null
  /** Walls of the openings, with vertex colours that fall into darkness. */
  bores: THREE.BufferGeometry | null
  floors: THREE.BufferGeometry | null
  /** Coordinate system of a spot on the wall: x along it, y towards the front, z outwards. */
  seat(s: number, z: number, out?: number): THREE.Matrix4
}

/** Clearance between a hole and the regular mesh around it, as a share of its radius. */
const ROOM = 0.3

/** Side wall of a body with real openings and antenna breaks. */
export function frame(o: FrameOptions): Frame {
  const { body } = o.outlines
  const extra: number[] = []
  for (const b of o.bands) extra.push(b.s - b.width / 2, b.s + b.width / 2)
  const blocks = o.openings.map((h) => {
    const r = h.width / 2
    const room = r * ROOM
    const half = (h.length - h.width) / 2
    const steps = h.width > 2 ? 9 : 6
    for (let i = 0; i <= steps; i++) {
      const reach = (r + room) * (i / steps)
      if (half > 0) extra.push(h.s - half - reach, h.s + half + reach)
      else extra.push(h.s - reach, h.s + reach)
    }
    return { from: h.s - half - r - room, to: h.s + half + r + room, low: h.z - r - room, high: h.z + r + room }
  })
  const track = stations(body, o.outlines.front, o.outlines.back, extra)
  const rows: Row[] = [
    { t: o.front.end, z: 0, dt: 0, dz: 1 },
    ...edgeRows(o.front, 1, 0, o.front.end, blocks.map((b) => b.high)).reverse(),
    ...edgeRows(o.back, -1, 0, o.back.end, blocks.map((b) => -b.low)).slice(1),
    { t: o.back.end, z: 0, dt: 0, dz: 1 },
  ]
  // Close both rims with a short wall that drops into the gap beside the glass.
  const first = rows[1]
  const last = rows[rows.length - 2]
  rows[0].z = first.z - o.front.drop
  rows.splice(1, 0, { ...rows[0], z: first.z })
  rows[rows.length - 1].z = last.z + o.back.drop
  rows.splice(rows.length - 1, 0, { ...rows[rows.length - 1], z: last.z })

  const inBlock = (c: number, r: number) => {
    const s = (track[c].s + track[c + 1].s) / 2
    const z = (rows[r].z + rows[r + 1].z) / 2
    return blocks.some((b) => s > b.from && s < b.to && z > b.low && z < b.high && r > 1 && r < rows.length - 3)
  }
  const builders = { body: new Builder(), band: new Builder() }
  grid(track, rows, builders, (c, r) => {
    if (rows[r].z > 0 && o.open(track[c], track[c + 1])) return 'none'
    if (inBlock(c, r)) return 'none'
    const s = (track[c].s + track[c + 1].s) / 2
    return o.bands.some((b) => Math.abs(b.s - s) < b.width / 2) ? 'band' : 'body'
  })

  /** Station at any arc length, for points between the columns. */
  const between = (s: number): Station => {
    const i = Math.max(0, track.findIndex((st) => st.s > s) - 1)
    const a = track[i]
    const b = track[i + 1]
    const f = (s - a.s) / (b.s - a.s)
    const mix = (k: 'outer' | 'front' | 'back') => a[k].clone().lerp(b[k], f)
    return { s, outer: mix('outer'), front: mix('front'), back: mix('back'), along: a.along }
  }
  const surface = (s: number, z: number, p: THREE.Vector3, n: THREE.Vector3) =>
    evaluate(between(s), rowAt(z >= 0 ? o.front : o.back, z >= 0 ? 1 : -1, Math.abs(z)), p, n)
  const seat = (s: number, z: number, out = 0) => {
    const st = between(s)
    const t = st.along.outer
    const n = new THREE.Vector3(t.y, -t.x, 0)
    return new THREE.Matrix4()
      .makeBasis(new THREE.Vector3(t.x, t.y, 0), new THREE.Vector3(0, 0, 1), n)
      .setPosition(st.outer.x + n.x * out, st.outer.y + n.y * out, z)
  }

  const bores = new Builder()
  const floors = new Builder()
  o.openings.forEach((h, k) => {
    const b = blocks[k]
    const cols = track.filter((st) => st.s > b.from - 1e-4 && st.s < b.to + 1e-4).map((st) => st.s)
    const zs = rows.slice(2, -2).map((r) => r.z).filter((z) => z > b.low - 1e-4 && z < b.high + 1e-4)
    const contour = [
      ...cols.map((s) => [s, zs[zs.length - 1]]),
      ...zs.slice(1, -1).reverse().map((z) => [cols[cols.length - 1], z]),
      ...cols.slice().reverse().map((s) => [s, zs[0]]),
      ...zs.slice(1, -1).map((z) => [cols[0], z]),
    ]
    cutHole(h, contour, builders.body, bores, floors, surface, seat(h.s, h.z))
  })
  return {
    body: builders.body.build(),
    bands: builders.band.empty ? null : builders.band.build(),
    bores: bores.empty ? null : bores.build(),
    floors: floors.empty ? null : floors.build(),
    seat,
  }
}

/** Fills the space between a rectangular gap in the wall and a pill-shaped hole, then sinks the hole. */
function cutHole(
  h: Opening,
  contour: number[][],
  body: Builder,
  bores: Builder,
  floors: Builder,
  surface: (s: number, z: number, p: THREE.Vector3, n: THREE.Vector3) => void,
  seat: THREE.Matrix4,
) {
  const p = new THREE.Vector3()
  const n = new THREE.Vector3()
  const half = (h.length - h.width) / 2
  const r = h.width / 2
  const rings = contour.map(([s, z]) => {
    const x = s - h.s
    const y = z - h.z
    const cx = THREE.MathUtils.clamp(x, -half, half)
    const d = new THREE.Vector2(x - cx, y).normalize()
    surface(s, z, p, n)
    const outside = body.vertex(p, n, s, z)
    surface(h.s + cx + d.x * r, h.z + d.y * r, p, n)
    const rim = body.vertex(p, n, h.s + cx + d.x * r, h.z + d.y * r)
    // The bevel starts on the curved wall, everything below it is straight.
    const slant = n.clone().addScaledVector(new THREE.Vector3(-d.x, -d.y, 0).transformDirection(seat), 1).normalize()
    const lip = bores.vertex(p, slant, s, 0, 0.9)
    const inside = new THREE.Vector3(-d.x, -d.y, 0).transformDirection(seat)
    const local = (depth: number) => p.set(cx + d.x * (r - h.bevel), d.y * (r - h.bevel), -depth).applyMatrix4(seat)
    const sunk = 0.02 + h.bevel
    const edge = bores.vertex(local(sunk), slant, s, h.bevel, 0.7)
    const top = bores.vertex(local(sunk), inside, s, h.bevel, 0.32)
    const bottom = bores.vertex(local(h.depth), inside, s, h.depth, 0)
    const out = new THREE.Vector3(0, 0, 1).transformDirection(seat)
    const floor = floors.vertex(local(h.depth), out, x, y)
    return { outside, rim, lip, edge, top, bottom, floor }
  })
  n.set(0, 0, 1).transformDirection(seat)
  const centre = floors.vertex(p.set(0, 0, -h.depth).applyMatrix4(seat), n, 0, 0)
  rings.forEach((a, i) => {
    const b = rings[(i + 1) % rings.length]
    body.quad(a.outside, b.outside, b.rim, a.rim)
    bores.quad(a.lip, b.lip, b.edge, a.edge)
    bores.quad(a.top, b.top, b.bottom, a.bottom)
    floors.triangle(centre, a.floor, b.floor)
  })
}
