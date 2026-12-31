import * as THREE from 'three'
import type { ProfilePoint } from './geometry'

/**
 * Hard-surface detail on free-form surfaces.
 *
 * A soft case has no flat side to drill into, so holes, wells and buttons are
 * described in the surface's own coordinates and follow its curvature. Every
 * hole shares its vertices with the grid around it and normals come from the
 * surface itself, so highlights run undisturbed past an opening.
 *
 * Seen from outside with `v` pointing down, `u` runs to the right. Both are
 * meant to be close to millimetres, so outlines keep their shape.
 */

/** Writes the position and the outward unit normal at (u, v). */
export type Surface = (u: number, v: number, p: THREE.Vector3, n: THREE.Vector3) => void

/** Derives normals from a smooth position function. */
export function surface(position: (u: number, v: number, p: THREE.Vector3) => void, eps = 2e-3): Surface {
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  return (u, v, p, n) => {
    position(u + eps, v, a)
    position(u - eps, v, b)
    a.sub(b)
    position(u, v + eps, b)
    position(u, v - eps, c)
    b.sub(c)
    n.crossVectors(b, a).normalize()
    position(u, v, p)
  }
}

/** Pill or rounded rectangle on a surface. */
export interface Outlined {
  u: number
  v: number
  /** Half extents along u and v. */
  a: number
  b: number
  /** Corner radius. A full pill unless set. */
  r?: number
  /** Shift along v as a function of position, for outlines that lean with a curved surface. */
  skew?: (du: number, dv: number) => number
}

export interface Opening extends Outlined {
  /** Clear surface between the outline and the regular grid, along u and v. */
  margin: number | [number, number]
  /** Radius of the rounded lip. */
  lip: number
  /** Depth below the centre of the opening. */
  depth: number
  /** Direction pointing out of the hole. The normal at its centre unless set. */
  axis?: THREE.Vector3
  /** Closed at the bottom. Off for holes that meet one from the other side. */
  floor?: boolean
  /** Light left at the bottom, 0..1. */
  light?: number
  /** Segments per quarter turn of the outline. */
  detail?: number
}

/** Growing indexed mesh with position, normal, uv and colour. */
export class Sheet {
  private pos: number[] = []
  private nor: number[] = []
  private uv: number[] = []
  private col: number[] = []
  private idx: number[] = []

  vertex(p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, light = 1): number {
    this.pos.push(p.x, p.y, p.z)
    this.nor.push(n.x, n.y, n.z)
    this.uv.push(u, v)
    this.col.push(light, light, light)
    return this.pos.length / 3 - 1
  }

  /** `a b` is the upper edge and `c d` the lower one, left to right seen from outside. */
  quad(a: number, b: number, c: number, d: number) {
    this.idx.push(a, c, b, b, c, d)
  }

  triangle(a: number, b: number, c: number) {
    this.idx.push(a, b, c)
  }

  /** Copies another sheet into this one. */
  append(other: Sheet): this {
    const base = this.pos.length / 3
    for (const [to, from] of [
      [this.pos, other.pos],
      [this.nor, other.nor],
      [this.uv, other.uv],
      [this.col, other.col],
    ]) {
      for (const v of from) to.push(v)
    }
    for (const i of other.idx) this.idx.push(base + i)
    return this
  }

  /** Projects texture coordinates along z, for textiles that must run on across parts. */
  planar(map: (x: number, y: number) => [u: number, v: number] = (x, y) => [x, y]): this {
    for (let i = 0; i < this.pos.length / 3; i++) {
      ;[this.uv[i * 2], this.uv[i * 2 + 1]] = map(this.pos[i * 3], this.pos[i * 3 + 1])
    }
    return this
  }

  get empty() {
    return this.idx.length === 0
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    g.setIndex(this.idx)
    return g
  }
}

const cornerRadius = (o: Outlined) => o.r ?? Math.min(o.a, o.b)

const margins = (o: Opening): [number, number] => (typeof o.margin === 'number' ? [o.margin, o.margin] : o.margin)

/** Extent of an opening's block of cells along one axis, relative to its centre. */
function reach(o: Opening, axis: 'u' | 'v'): [number, number] {
  const [mu, mv] = margins(o)
  if (axis === 'u') return [-o.a - mu, o.a + mu]
  let lo = 0
  let hi = 0
  if (o.skew) {
    for (let i = -12; i <= 12; i++) {
      const s = o.skew((i / 12) * o.a, 0)
      lo = Math.min(lo, s)
      hi = Math.max(hi, s)
    }
  }
  return [lo - o.b - mv, hi + o.b + mv]
}

/**
 * Grid lines along one axis: `base`, plus the borders of all openings, which
 * are exact. Base lines that would crowd a border are dropped. The outline of
 * an opening brings its own points, so detail stays local.
 */
export function gridLines(base: number[], openings: Opening[], axis: 'u' | 'v', keep: number[] = []): number[] {
  const last = base.length - 1
  const fixed = [base[0], base[last], ...keep]
  for (const o of openings) {
    const c = axis === 'u' ? o.u : o.v
    fixed.push(...reach(o, axis).map((d) => c + d))
  }
  const lines = [...new Set(fixed.map((v) => Math.round(v * 1e6) / 1e6))]
  const exact = lines.length
  for (let i = 1; i < last; i++) {
    const room = Math.min(base[i] - base[i - 1], base[i + 1] - base[i]) * 0.45
    let free = true
    for (let k = 0; k < exact && free; k++) free = Math.abs(lines[k] - base[i]) > room
    if (free) lines.push(base[i])
  }
  return lines.sort((a, b) => a - b)
}

/** Even steps from `a` to `b`. */
export function steps(a: number, b: number, size: number): number[] {
  const n = Math.max(1, Math.round((b - a) / size))
  return Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n)
}

const nearest = (lines: number[], v: number) => {
  let best = 0
  for (let i = 1; i < lines.length; i++) if (Math.abs(lines[i] - v) < Math.abs(lines[best] - v)) best = i
  return best
}

/** Longest straight step along an outline. */
const STRAIGHT = 0.8

/** A point on an outline: the centre it turns around, its outward direction, and its place along the outline. */
interface Ray {
  cx: number
  cy: number
  dx: number
  dy: number
  s: number
}

const CORNERS = [
  [1, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
]

/** Points around an outline, starting at the left end of its upper edge. Straight parts are split to follow curves. */
function rays(o: Outlined, quarter: number): Ray[] {
  const r = cornerRadius(o)
  const out: Ray[] = []
  let s = 0
  CORNERS.forEach(([sx, sy], k) => {
    const [px, py] = CORNERS[(k + 3) % 4]
    const from = { x: px * (o.a - r), y: py * (o.b - r) }
    const to = { x: sx * (o.a - r), y: sy * (o.b - r) }
    const length = Math.hypot(to.x - from.x, to.y - from.y)
    const a = ((k - 1) * Math.PI) / 2
    const parts = Math.ceil(length / STRAIGHT - 1e-6)
    for (let i = 0; i < parts; i++) {
      const t = i / parts
      const [cx, cy] = [from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t]
      out.push({ cx, cy, dx: Math.cos(a), dy: Math.sin(a), s: s + length * t })
    }
    s += length
    for (let i = 0; i < quarter; i++) {
      const turn = a + ((i / quarter) * Math.PI) / 2
      out.push({ cx: to.x, cy: to.y, dx: Math.cos(turn), dy: Math.sin(turn), s: s + (turn - a) * r })
    }
    s += (r * Math.PI) / 2
  })
  return out
}

const perimeter = (o: Outlined) => 4 * (o.a + o.b - 2 * cornerRadius(o)) + 2 * Math.PI * cornerRadius(o)

/** Place along the outline that is closest to a point outside of it. */
function along(o: Outlined, x: number, y: number): number {
  const r = cornerRadius(o)
  const [w, h] = [o.a - r, o.b - r]
  const turn = (r * Math.PI) / 2
  if (Math.abs(x) <= w) return y < 0 ? x + w : 2 * w + 2 * h + 2 * turn + (w - x)
  if (Math.abs(y) <= h) return x > 0 ? 2 * w + turn + (y + h) : 4 * w + 2 * h + 3 * turn + (h - y)
  // Clockwise from the top on screen, where y points down.
  const [dx, dy] = [Math.abs(x) - w, Math.abs(y) - h]
  if (x > 0) return y < 0 ? 2 * w + r * Math.atan2(dx, dy) : 2 * w + 2 * h + turn + r * Math.atan2(dy, dx)
  return y > 0
    ? 4 * w + 2 * h + 2 * turn + r * Math.atan2(dx, dy)
    : 4 * w + 4 * h + 3 * turn + r * Math.atan2(dy, dx)
}

/** Rows down a wall, crowded near the top where the light falls off. */
const WALL_ROWS = [0, 0.35, 1]

/**
 * Meshes a surface over a grid and cuts openings into it, each with a rounded
 * lip, walls and a floor. `sheet` picks the sheet a cell belongs to, for
 * inlays in another material; openings always go to the default one.
 */
export function skin(
  at: Surface,
  us: number[],
  vs: number[],
  openings: Opening[] = [],
  options: { light?: (u: number, v: number) => number; sheet?: (u: number, v: number) => Sheet | undefined } = {},
): Sheet {
  const main = new Sheet()
  const nodes = new Map<Sheet, Map<number, number>>()
  const p = new THREE.Vector3()
  const n = new THREE.Vector3()
  const light = options.light ?? (() => 1)
  const node = (i: number, j: number, sheet: Sheet) => {
    let known = nodes.get(sheet)
    if (!known) nodes.set(sheet, (known = new Map()))
    const key = j * us.length + i
    let id = known.get(key)
    if (id === undefined) {
      at(us[i], vs[j], p, n)
      known.set(key, (id = sheet.vertex(p, n, us[i], vs[j], light(us[i], vs[j]))))
    }
    return id
  }

  const cut = new Set<number>()
  const blocks = openings.map((o) => {
    const [u0, u1] = reach(o, 'u').map((d) => nearest(us, o.u + d))
    const [v0, v1] = reach(o, 'v').map((d) => nearest(vs, o.v + d))
    for (let j = v0; j < v1; j++) for (let i = u0; i < u1; i++) cut.add(j * us.length + i)
    return { o, u0, u1, v0, v1 }
  })
  for (let j = 0; j < vs.length - 1; j++) {
    for (let i = 0; i < us.length - 1; i++) {
      if (cut.has(j * us.length + i)) continue
      const s = options.sheet?.((us[i] + us[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2) ?? main
      s.quad(node(i, j, s), node(i + 1, j, s), node(i, j + 1, s), node(i + 1, j + 1, s))
    }
  }
  for (const { o, u0, u1, v0, v1 } of blocks) {
    const border: [number, number][] = []
    for (let i = u0; i < u1; i++) border.push([i, v0])
    for (let j = v0; j < v1; j++) border.push([u1, j])
    for (let i = u1; i > u0; i--) border.push([i, v1])
    for (let j = v1; j > v0; j--) border.push([u0, j])
    carve(main, at, o, border.map(([i, j]) => ({ id: node(i, j, main), u: us[i], v: vs[j] })), light)
  }
  return main
}

/** A vertex and its place along an outline. */
interface Bead {
  id: number
  s: number
}

/** Fills the strip between two closed rings with different numbers of points, matched by their places. */
function zip(sheet: Sheet, upper: Bead[], lower: Bead[], length: number) {
  const order = (ring: Bead[]) => {
    const first = ring.reduce((best, p, i) => (p.s < ring[best].s ? i : best), 0)
    return [...ring.slice(first), ...ring.slice(0, first), { id: ring[first].id, s: ring[first].s + length }]
  }
  const a = order(upper)
  const b = order(lower)
  let i = 0
  let j = 0
  while (i < a.length - 1 || j < b.length - 1) {
    if (j === b.length - 1 || (i < a.length - 1 && a[i + 1].s <= b[j + 1].s)) {
      sheet.triangle(a[i].id, b[j].id, a[i + 1].id)
      i++
    } else {
      sheet.triangle(a[i].id, b[j].id, b[j + 1].id)
      j++
    }
  }
}

function carve(
  sheet: Sheet,
  at: Surface,
  o: Opening,
  border: { id: number; u: number; v: number }[],
  light: (u: number, v: number) => number,
) {
  const p = new THREE.Vector3()
  const n = new THREE.Vector3()
  const q = new THREE.Vector3()
  const m = new THREE.Vector3()
  const skew = o.skew ?? (() => 0)
  const center = new THREE.Vector3()
  const axis = new THREE.Vector3()
  at(o.u, o.v + skew(0, 0), center, axis)
  if (o.axis) axis.copy(o.axis)
  const wide = { ...o, a: o.a + o.lip, b: o.b + o.lip, r: cornerRadius(o) + o.lip }
  const outline = rays(wide, o.detail ?? 6)
  const link = (upper: number[], lower: number[]) => {
    for (let k = 0; k < upper.length; k++) {
      const l = (k + 1) % upper.length
      sheet.quad(upper[k], upper[l], lower[k], lower[l])
    }
  }

  // Wide margins get rings of their own between the border and the outline.
  const [mu, mv] = margins(o)
  const [low, high] = reach(o, 'v')
  const inside = (x: number, y: number) => {
    const v = y + skew(x, y)
    return Math.abs(x) < o.a + mu && v > low && v < high
  }
  const rim = outline.map(({ cx, cy, dx, dy }) => {
    const x = cx + dx * wide.r
    const y = cy + dy * wide.r
    let near = 0
    let far = 2 * (o.a + mu + high - low)
    for (let i = 0; o.skew && i < 14; i++) {
      const mid = (near + far) / 2
      if (inside(x + dx * mid, y + dy * mid)) near = mid
      else far = mid
    }
    return { x, y, room: o.skew ? near : Math.min(mu, mv) }
  })
  const rings = Math.max(1, Math.min(5, Math.round(Math.max(...rim.map((r) => r.room)) / 0.6)))
  let ring: number[] = []
  for (let k = 1; k <= rings; k++) {
    const next = outline.map(({ dx, dy }, i) => {
      const away = rim[i].room * (1 - k / rings)
      const du = rim[i].x + dx * away
      const dv = rim[i].y + dy * away
      const u = o.u + du
      const v = o.v + dv + skew(du, dv)
      at(u, v, p, n)
      return sheet.vertex(p, n, u, v, light(u, v))
    })
    if (k > 1) link(ring, next)
    else {
      const nodes = border.map(({ id, u, v }) => {
        const x = u - o.u
        // The outline leans, so undo the shift where the border point is.
        let y = v - o.v
        for (let i = 0; o.skew && i < 3; i++) y = v - o.v - skew(x, y)
        return { id, s: along(wide, x, y) }
      })
      zip(sheet, nodes, next.map((id, i) => ({ id, s: outline[i].s })), perimeter(wide))
    }
    ring = next
  }

  // Quarter-round lip, then a straight wall down to the plane of the floor.
  const foot: THREE.Vector3[] = []
  const inward: THREE.Vector3[] = []
  const turns = o.lip > 0.2 ? 5 : 3
  for (let k = 1; k <= turns; k++) {
    const a = (k / turns) * (Math.PI / 2)
    const next = outline.map(({ dx, dy }, i) => {
      const out = o.lip * (Math.sin(a) - 1) + o.lip
      const du = rim[i].x - dx * out
      const dv = rim[i].y - dy * out
      const u = o.u + du
      const v = o.v + dv + skew(du, dv)
      at(u + dx * 0.01, v + dy * 0.01, q, m)
      at(u, v, p, n)
      q.sub(p).normalize()
      p.addScaledVector(n, -o.lip * (1 - Math.cos(a)))
      n.multiplyScalar(Math.cos(a)).addScaledVector(q, -Math.sin(a)).normalize()
      if (k === turns) {
        foot[i] = p.clone()
        inward[i] = q.clone().negate().addScaledVector(axis, q.dot(axis)).normalize()
      }
      return sheet.vertex(p, n, u, v, light(u, v) * (1 - 0.35 * Math.sin(a)))
    })
    link(ring, next)
    ring = next
  }
  const dim = o.light ?? 0.03
  const bottom: THREE.Vector3[] = []
  for (const t of WALL_ROWS) {
    const next = foot.map((f, i) => {
      const drop = Math.max(0, q.copy(f).sub(center).dot(axis) + o.depth)
      p.copy(f).addScaledVector(axis, -drop * t)
      if (t === 1) bottom[i] = p.clone()
      return sheet.vertex(p, inward[i], rim[i].x, drop * t, dim + (0.62 - dim) * (1 - t) ** 1.8)
    })
    if (t > 0) link(ring, next)
    ring = next
  }
  if (o.floor === false) return
  const middle = bottom.reduce((s, b) => s.add(b), new THREE.Vector3()).divideScalar(bottom.length)
  const hub = sheet.vertex(middle, axis, 0, 0, dim)
  const edge = bottom.map((b, i) => sheet.vertex(b, axis, rim[i].x, rim[i].y, dim))
  for (let k = 0; k < edge.length; k++) sheet.triangle(edge[k], hub, edge[(k + 1) % edge.length])
}

/**
 * Raised or sunken pill that follows a surface: a button cap, an inlay, a
 * plug. The profile runs from the middle outwards and down, with `inset`
 * measured from the outline and `z` along the surface normal. Start it at an
 * inset equal to the outline's radius to close the middle.
 */
export function boss(
  sheet: Sheet,
  at: Surface,
  o: Outlined,
  profile: (ProfilePoint & { light?: number })[],
  segments = 64,
) {
  const p = new THREE.Vector3()
  const n = new THREE.Vector3()
  const q = new THREE.Vector3()
  const m = new THREE.Vector3()
  const r = cornerRadius(o)
  const outline = rays(o, Math.max(4, Math.round(segments / 4)))
  let first: number[] | undefined
  let previous: number[] | undefined
  for (const k of profile) {
    const ring = outline.map(({ cx, cy, dx, dy }) => {
      const reach = Math.max(0, r - k.inset)
      const u = o.u + cx + dx * reach
      const v = o.v + cy + dy * reach + (o.skew?.(cx + dx * reach, cy + dy * reach) ?? 0)
      at(u + dx * 0.01, v + dy * 0.01, q, m)
      at(u, v, p, n)
      q.sub(p).normalize()
      p.addScaledVector(n, k.z)
      n.multiplyScalar(k.nz).addScaledVector(q, k.nx).normalize()
      return sheet.vertex(p, n, u, v, k.light ?? 1)
    })
    if (previous) {
      for (let i = 0; i < ring.length; i++) {
        const j = (i + 1) % ring.length
        sheet.quad(ring[i], ring[j], previous[i], previous[j])
      }
    }
    first ??= ring
    previous = ring
  }
  if (!first || Math.min(o.a, o.b) - r < 1e-6) return
  // Tight corners leave a rectangle open in the middle.
  at(o.u, o.v, p, n)
  p.addScaledVector(n, profile[0].z)
  const hub = sheet.vertex(p, n, o.u, o.v, profile[0].light ?? 1)
  for (let i = 0; i < first.length; i++) sheet.triangle(hub, first[(i + 1) % first.length], first[i])
}
