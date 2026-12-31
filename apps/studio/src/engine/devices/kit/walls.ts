import * as THREE from 'three'
import {
  type Outline,
  type ProfilePoint,
  facet,
  fill,
  flip,
  loft,
  merge,
  outlineOf,
  polygon,
  roundedRect,
  translate,
} from './geometry'
import { profileAt, profileLengths } from './profile'

/**
 * Walls with real openings, in two kinds that share no geometry:
 *
 * `piercedWall` is upright and follows any outline. A hole turns the segment
 * it lies in into a flat sheet with an outline cut out, and the edges above
 * and below are lofts of their own. Phones, tablets and displays use it.
 *
 * `shell` is a whole body in one piece. A hole may cut through the curved edge
 * as well, so its rim has to follow the profile and share every vertex with the
 * wall around it. Laptops need that for the thumb scoop and the wedge-shaped
 * sides, and it only knows rounded rectangles.
 */

/* ------------------------------------------------------------------ shell */

/**
 * Dimensions in millimetres, like everything that ends up in an `Assembly`.
 *
 * A shell is a rounded rectangle swept through an edge profile, like `loft`,
 * but its four straight sides know where they are cut. Ports, slots and
 * scoops are real openings that share every vertex with the wall around them,
 * so there are no cracks and highlights run undisturbed past a socket.
 *
 * Wall coordinates: `s` runs along the side in outline order, `v` is the
 * distance down the profile. Heights are plain `z` and get mapped to `v`.
 */

export type SideName = 'back' | 'left' | 'front' | 'right'

const SIDES: SideName[] = ['back', 'left', 'front', 'right']

export interface Opening {
  /** Hole seen from outside: x along the wall from its middle, y is height in shell space. */
  hole?: Outline
  /** Part of the wall that is left out. Defaults to the bounds of `hole` plus a margin. */
  block?: { x0: number; x1: number; z0: number; z1: number }
  /** Extra columns through this opening, measured like `hole`. */
  columns?: number[]
}

export interface Wall {
  /** Maps x along the wall, y up and z out of it to shell space. The origin is the middle of the side at z = 0. */
  matrix: THREE.Matrix4
  length: number
}

export interface Shell {
  geometry: THREE.BufferGeometry
  /** Outline with every column of the wall, for caps that must meet it without cracks. */
  outline: Outline
  walls: Record<SideName, Wall>
  profile: ProfilePoint[]
  /** Indices into `outline` covered by a side, in outline order. */
  span: Record<SideName, [number, number]>
}

/** Inserts rows at the given heights, so openings line up with rows of the wall. */
function withHeights(profile: ProfilePoint[], heights: number[]): ProfilePoint[] {
  const out = [...profile]
  for (const z of heights) {
    if (out.some((p) => Math.abs(p.z - z) < 1e-6)) continue
    const i = out.findIndex((p) => p.z < z)
    if (i > 0) out.splice(i, 0, profileAt(out, z))
  }
  return out
}

/** Wall kept around a hole, so its patch never touches the rows above and below. */
const MARGIN = 0.3

const blockOf = (o: Opening) => {
  if (o.block) return o.block
  const b = new THREE.Box2().setFromPoints(o.hole!.points)
  return { x0: b.min.x - MARGIN, x1: b.max.x + MARGIN, z0: b.min.y - MARGIN, z1: b.max.y + MARGIN }
}

/** Rounded box wall swept through `profile`, with openings in its straight sides. */
export function shell(options: {
  width: number
  height: number
  radius: number
  smoothing: number
  profile: ProfilePoint[]
  openings?: Partial<Record<SideName, Opening[]>>
  /** Longest stretch without a column. Keeps lens blur and long highlights accurate. */
  step?: number
  segments?: number
}): Shell {
  const { width: w, height: h, radius, smoothing, step = 14, segments = 20 } = options
  const base = roundedRect(w, h, radius, smoothing, segments)
  const corner = segments + 1
  const extent = w / 2 - Math.abs(base.points[segments].x)
  const openings = SIDES.map((s) => options.openings?.[s] ?? [])
  const profile = withHeights(
    options.profile,
    openings.flat().flatMap((o) => [blockOf(o).z0, blockOf(o).z1]),
  )

  const points: THREE.Vector2[] = []
  const normals: THREE.Vector2[] = []
  const walls = {} as Record<SideName, Wall>
  const span = {} as Record<SideName, [number, number]>
  SIDES.forEach((side, q) => {
    const out = new THREE.Vector2([0, -1, 0, 1][q], [1, 0, -1, 0][q])
    const along = new THREE.Vector2(-out.y, out.x)
    const reach = q % 2 === 0 ? h / 2 : w / 2
    const length = (q % 2 === 0 ? w : h) - extent * 2
    for (let i = 0; i < corner; i++) {
      points.push(base.points[q * corner + i])
      normals.push(base.normals[q * corner + i])
    }
    normals[normals.length - 1] = out.clone()
    const cuts = new Set([-length / 2, length / 2])
    for (const o of openings[q]) for (const x of [blockOf(o).x0, blockOf(o).x1, ...(o.columns ?? [])]) cuts.add(x)
    const stops = [...cuts].sort((a, b) => a - b)
    const columns: number[] = []
    stops.forEach((x, i) => {
      if (i === 0) return
      const from = stops[i - 1]
      const n = Math.max(1, Math.ceil((x - from) / step - 1e-6))
      for (let k = 1; k <= n; k++) columns.push(k === n ? x : from + ((x - from) * k) / n)
    })
    span[side] = [points.length - 1, points.length - 1 + columns.length]
    // The last column is the first point of the next corner.
    for (const x of columns.slice(0, -1)) {
      points.push(new THREE.Vector2().addScaledVector(out, reach).addScaledVector(along, x))
      normals.push(out.clone())
    }
    walls[side] = {
      length,
      matrix: new THREE.Matrix4()
        .makeBasis(
          new THREE.Vector3(along.x, along.y, 0),
          new THREE.Vector3(0, 0, 1),
          new THREE.Vector3(out.x, out.y, 0),
        )
        .setPosition(out.x * reach, out.y * reach, 0),
    }
  })
  for (const side of SIDES) {
    const last = span[side][1]
    normals[last % points.length] = normals[last - 1].clone()
  }

  const outline = outlineOf(points, normals)
  const { lengths } = outline

  const geometry = loft(outline, profile)
  const patches: { side: number; opening: Opening }[] = []
  const skip = new Set<number>()
  openings.forEach((list, q) => {
    const [first, last] = span[SIDES[q]]
    const origin = -walls[SIDES[q]].length / 2
    const x = (c: number) => origin + lengths[c] - lengths[first]
    for (const o of list) {
      const b = blockOf(o)
      for (let c = first; c < last; c++) {
        const mid = (x(c) + x(c + 1)) / 2
        if (mid < b.x0 || mid > b.x1) continue
        for (let r = 0; r < profile.length - 1; r++) {
          const z = (profile[r].z + profile[r + 1].z) / 2
          if (z > b.z0 && z < b.z1) skip.add(r * points.length + c)
        }
      }
      if (o.hole) patches.push({ side: q, opening: o })
    }
  })
  cull(geometry, points.length, skip)

  const v = profileLengths(profile)
  const position = Array.from(geometry.getAttribute('position').array)
  const normal = Array.from(geometry.getAttribute('normal').array)
  const uv = Array.from(geometry.getAttribute('uv').array)
  const index = Array.from(geometry.getIndex()!.array)
  const at = new THREE.Vector3()
  for (const { side, opening } of patches) {
    const b = blockOf(opening)
    const { matrix, length } = walls[SIDES[side]]
    const [first, last] = span[SIDES[side]]
    const rows = profile.filter((p) => p.z <= b.z1 + 1e-6 && p.z >= b.z0 - 1e-6).map((p) => p.z)
    const cols: number[] = []
    for (let c = first; c <= last; c++) {
      const x = lengths[c] - lengths[first] - length / 2
      if (x >= b.x0 - 1e-6 && x <= b.x1 + 1e-6) cols.push(x)
    }
    const contour = [
      ...cols.map((x) => new THREE.Vector2(x, b.z0)),
      ...rows.slice(1, -1).reverse().map((z) => new THREE.Vector2(b.x1, z)),
      ...cols.slice().reverse().map((x) => new THREE.Vector2(x, b.z1)),
      ...rows.slice(1, -1).map((z) => new THREE.Vector2(b.x0, z)),
    ]
    const hole = opening.hole!.points.slice().reverse()
    const start = position.length / 3
    for (const p of [...contour, ...hole]) {
      const row = profileAt(profile, p.y)
      at.set(p.x, row.z, -row.inset).applyMatrix4(matrix)
      position.push(at.x, at.y, at.z)
      at.set(0, row.nz, row.nx).transformDirection(matrix)
      normal.push(at.x, at.y, at.z)
      const i = profile.findIndex((q) => q.z <= p.y)
      uv.push(lengths[first] + p.x + length / 2, v[Math.max(0, i)] - (p.y - profile[Math.max(0, i)].z))
    }
    for (const f of THREE.ShapeUtils.triangulateShape(contour, [hole])) index.push(...f.map((i) => i + start))
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.setIndex(index)
  return { geometry, outline, walls, profile, span }
}

/** Drops the quads of a loft listed as `row * columns + column`. */
function cull(g: THREE.BufferGeometry, columns: number, skip: Set<number>) {
  if (!skip.size) return
  const index = g.getIndex()!
  const kept: number[] = []
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i)
    const b = index.getX(i + 1)
    const c = index.getX(i + 2)
    const low = Math.min(a, b, c)
    const row = Math.floor(low / (columns + 1))
    const column = Math.min(a % (columns + 1), b % (columns + 1), c % (columns + 1))
    if (!skip.has(row * columns + column)) kept.push(a, b, c)
  }
  g.setIndex(kept)
}

/* ---------------------------------------------------------- straight walls */

/** Adds points to long straight runs so that no segment exceeds `step`. */
export function divide(o: Outline, step: number): Outline {
  const n = o.points.length
  const points: THREE.Vector2[] = []
  const normals: THREE.Vector2[] = []
  o.points.forEach((p, i) => {
    const q = o.points[(i + 1) % n]
    points.push(p)
    normals.push(o.normals[i])
    const parts = Math.ceil(p.distanceTo(q) / step - 1e-6)
    const side = new THREE.Vector2(q.y - p.y, p.x - q.x).normalize()
    for (let k = 1; k < parts; k++) {
      points.push(p.clone().lerp(q, k / parts))
      normals.push(side.clone())
    }
  })
  return outlineOf(points, normals)
}

/** Adds vertices where an outline crosses a line, so that materials can change there. */
export function split(o: Outline, axis: 'x' | 'y', ...positions: number[]): Outline {
  const points: THREE.Vector2[] = []
  const normals: THREE.Vector2[] = []
  o.points.forEach((a, i) => {
    const j = (i + 1) % o.points.length
    const b = o.points[j]
    points.push(a)
    normals.push(o.normals[i])
    positions
      .map((at) => (at - a[axis]) / (b[axis] - a[axis]))
      .filter((t) => t > 1e-4 && t < 1 - 1e-4)
      .sort((s, t) => s - t)
      .forEach((t) => {
        points.push(a.clone().lerp(b, t))
        normals.push(o.normals[i].clone().lerp(o.normals[j], t).normalize())
      })
  })
  return outlineOf(points, normals)
}

/**
 * Turns the stretch of outline around `at` into one straight segment, so that a
 * button or port can sit across the start of a corner. The normals at both ends
 * are kept, which hides the change in the shading.
 */
export function straighten(o: Outline, at: THREE.Vector2, halfSpan: number): Outline {
  const n = o.points.length
  const i = nearestSegment(o, at)
  const middle = o.lengths[i] + o.points[i].distanceTo(closestOn(o, i, at))
  const ends = [middle - halfSpan, middle + halfSpan]
  const points: THREE.Vector2[] = []
  const normals: THREE.Vector2[] = []
  for (let k = 0; k < n; k++) {
    const [from, to] = [o.lengths[k], o.lengths[k + 1]]
    if (from <= ends[0] || from >= ends[1]) {
      points.push(o.points[k])
      normals.push(o.normals[k])
    }
    for (const s of ends) {
      if (s <= from + 1e-4 || s >= to - 1e-4) continue
      const t = (s - from) / (to - from)
      points.push(o.points[k].clone().lerp(o.points[(k + 1) % n], t))
      normals.push(
        o.normals[k]
          .clone()
          .lerp(o.normals[(k + 1) % n], t)
          .normalize(),
      )
    }
  }
  return outlineOf(points, normals)
}

export type SegmentTest = (middle: THREE.Vector2, segment: number) => boolean

const middles = (o: Outline) => o.points.map((p, i) => p.clone().lerp(o.points[(i + 1) % o.points.length], 0.5))

/** A loft over the outline segments that pass `keep`. */
export function loftWhere(o: Outline, profile: ProfilePoint[], keep: SegmentTest): THREE.BufferGeometry {
  const g = loft(o, profile)
  const cols = o.points.length + 1
  const wanted = middles(o).map(keep)
  const index = g.getIndex()!
  const kept: number[] = []
  for (let i = 0; i < index.count; i += 3) {
    const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]
    if (wanted[Math.min(...t.map((v) => v % cols))]) kept.push(...t)
  }
  g.setIndex(kept)
  return g
}

/** A hole in a straight wall. `at` is a point on the outline, `z` the height of the hole's centre. */
export interface Hole {
  at: THREE.Vector2
  z: number
  /** Seen from outside: x runs counter-clockwise along the wall, y towards +Z. */
  shape: Outline
}

/** Closest point to `at` on segment `i`. */
function closestOn(o: Outline, i: number, at: THREE.Vector2): THREE.Vector2 {
  const a = o.points[i]
  const ab = o.points[(i + 1) % o.points.length].clone().sub(a)
  const t = at.clone().sub(a).dot(ab) / (ab.lengthSq() || 1)
  return a.clone().addScaledVector(ab, THREE.MathUtils.clamp(t, 0, 1))
}

function nearestSegment(o: Outline, at: THREE.Vector2): number {
  const distances = o.points.map((_, i) => closestOn(o, i, at).distanceTo(at))
  return distances.indexOf(Math.min(...distances))
}

/** Local frame on a wall: +Z points out of the housing, +Y along the housing's Z axis. */
export function wallFrame(o: Outline, at: THREE.Vector2, z: number): THREE.Matrix4 {
  const i = nearestSegment(o, at)
  const along = o.points[(i + 1) % o.points.length].clone().sub(o.points[i]).normalize()
  const p = closestOn(o, i, at)
  return new THREE.Matrix4()
    .makeBasis(
      new THREE.Vector3(along.x, along.y, 0),
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(along.y, -along.x, 0),
    )
    .setPosition(p.x, p.y, z)
}

/** Straight side wall between two heights with real holes in it. */
export function piercedWall(
  o: Outline,
  front: number,
  back: number,
  holes: Hole[],
  keep: SegmentTest = () => true,
): THREE.BufferGeometry {
  const mids = middles(o)
  const bySegment = new Map<number, Hole[]>()
  for (const h of holes) {
    const i = nearestSegment(o, h.at)
    bySegment.set(i, [...(bySegment.get(i) ?? []), h])
  }
  const panels = [...bySegment].map(([i, list]) => {
    const half = mids[i].distanceTo(o.points[i])
    const along = mids[i].clone().sub(o.points[i]).normalize()
    const sheet = polygon([
      new THREE.Vector2(-half, back),
      new THREE.Vector2(half, back),
      new THREE.Vector2(half, front),
      new THREE.Vector2(-half, front),
    ])
    const cut = list.map((h) => translate(h.shape, h.at.clone().sub(mids[i]).dot(along), h.z))
    const g = fill(sheet, 0, 1, cut)
    const position = g.getAttribute('position')
    const next = o.normals[(i + 1) % o.normals.length]
    const normals = Array.from({ length: position.count }, (_, k) =>
      o.normals[i].clone().lerp(next, position.getX(k) / half / 2 + 0.5),
    )
    g.applyMatrix4(wallFrame(o, mids[i], 0))
    normals.forEach((v, k) => g.getAttribute('normal').setXYZ(k, v.x, v.y, 0))
    return g
  })
  const plain = loftWhere(o, facet(0, front, 0, back), (m, i) => keep(m, i) && !bySegment.has(i))
  return merge([plain, ...panels])
}

/* ---------------------------------------------------------------- pockets */

/**
 * Wall of a pocket cut into the plane z = 0, with a broken edge that catches
 * light. `outline` is the pocket itself; the face around it needs a hole
 * `lip` larger. `rows` divides the wall for vertex shading.
 */
export function pocket(outline: Outline, depth: number, lip = 0.12, steps = 3, rows = 1): THREE.BufferGeometry {
  const profile: ProfilePoint[] = []
  for (let i = 0; i <= steps; i++) {
    const a = ((i / steps) * Math.PI) / 2
    profile.push({ inset: -lip * (1 - Math.sin(a)), z: -lip * (1 - Math.cos(a)), nx: Math.sin(a), nz: -Math.cos(a) })
  }
  for (let i = 1; i <= rows; i++) profile.push({ inset: 0, z: -lip - ((depth - lip) * i) / rows, nx: 1, nz: 0 })
  return flip(loft(outline, profile))
}
