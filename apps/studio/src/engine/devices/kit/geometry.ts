import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

/**
 * Parametric hard-surface toolkit.
 *
 * Devices are lofts: a 2D outline (usually a rounded rectangle with
 * continuous-curvature corners) swept through a 2D edge profile. Normals are
 * analytic, so highlights roll cleanly over edges at any zoom.
 *
 * Units are world units (1 = 100 mm). Use `mm()` for real dimensions.
 */

export const mm = (v: number) => v / 100

/* --------------------------------------------------------------- outlines */

export interface Outline {
  /** Counter-clockwise points seen from +Z. Closed implicitly. */
  points: THREE.Vector2[]
  /** Outward unit normals, one per point. */
  normals: THREE.Vector2[]
  /** Cumulative arc length, one per point plus the closing length. */
  lengths: number[]
}

/** Outline from points and normals that are already known. */
export function outlineOf(points: THREE.Vector2[], normals: THREE.Vector2[]): Outline {
  const lengths = [0]
  points.forEach((p, i) => lengths.push(lengths[i] + p.distanceTo(points[(i + 1) % points.length])))
  return { points, normals, lengths }
}

function finishOutline(points: THREE.Vector2[]): Outline {
  const n = points.length
  const normals = points.map((_, i) => {
    const a = points[(i + n - 1) % n]
    const b = points[(i + 1) % n]
    return new THREE.Vector2(b.y - a.y, a.x - b.x).normalize()
  })
  return outlineOf(points, normals)
}

/**
 * Rounded rectangle centred on the origin. `smoothing` 0 is a circular arc,
 * 1 a pronounced squircle. Hardware with "continuous corners" sits near 0.6.
 * `r` may be one radius or [topRight, topLeft, bottomLeft, bottomRight].
 */
export function roundedRect(
  w: number,
  h: number,
  r: number | [number, number, number, number],
  smoothing = 0.6,
  segments = 20,
): Outline {
  const radii = Array.isArray(r) ? r : [r, r, r, r]
  const limit = Math.min(w, h) / 2
  const pts: THREE.Vector2[] = []
  const corners: [number, number, number][] = [
    [1, 1, 0],
    [-1, 1, 1],
    [-1, -1, 2],
    [1, -1, 3],
  ]
  for (const [sx, sy, q] of corners) {
    const rad = Math.max(1e-5, Math.min(radii[q], limit))
    const e = Math.min(limit, rad * (1 + 0.5 * smoothing))
    // Superellipse exponent that passes through the same diagonal point as the arc.
    const p = -1 / Math.log2(1 - (0.29289 * rad) / e)
    const cx = sx * (w / 2 - e)
    const cy = sy * (h / 2 - e)
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * (Math.PI / 2)
      const c = Math.cos(a) ** (2 / p)
      const s = Math.sin(a) ** (2 / p)
      // Walk each quadrant counter-clockwise.
      const [ux, uy] = q % 2 === 0 ? [c, s] : [s, c]
      pts.push(new THREE.Vector2(cx + sx * ux * e, cy + sy * uy * e))
    }
  }
  const clean = pts.filter((v, i) => v.distanceTo(pts[(i + pts.length - 1) % pts.length]) > 1e-6)
  return finishOutline(clean)
}

export function circle(r: number, segments = 64): Outline {
  const pts: THREE.Vector2[] = []
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2
    pts.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r))
  }
  return finishOutline(pts)
}

/** Any closed counter-clockwise polygon, for example a plateau or a crown guard. */
export const polygon = (points: THREE.Vector2[]): Outline => finishOutline(points)

/** Moves an outline inwards along its normals. Topology is preserved. */
export function inset(o: Outline, d: number): Outline {
  if (d === 0) return o
  return finishOutline(o.points.map((p, i) => p.clone().addScaledVector(o.normals[i], -d)))
}

export function translate(o: Outline, x: number, y: number): Outline {
  return { ...o, points: o.points.map((p) => new THREE.Vector2(p.x + x, p.y + y)) }
}

/* --------------------------------------------------------------- profiles */

/** One ring of a loft. `nx` points outwards, `nz` along +Z. */
export interface ProfilePoint {
  /** Distance inwards from the outline. Negative values bulge out. */
  inset: number
  z: number
  nx: number
  nz: number
}

/**
 * Circular arc in profile space. Angles in degrees: 0 points outwards, 90
 * points to +Z. Sweep from +Z towards -Z (decreasing angle) for outward faces.
 */
export function arc(
  centerInset: number,
  centerZ: number,
  r: number,
  from: number,
  to: number,
  steps = 8,
): ProfilePoint[] {
  const out: ProfilePoint[] = []
  for (let i = 0; i <= steps; i++) {
    const a = THREE.MathUtils.degToRad(from + ((to - from) * i) / steps)
    const nx = Math.cos(a)
    const nz = Math.sin(a)
    out.push({ inset: centerInset - nx * r, z: centerZ + nz * r, nx, nz })
  }
  return out
}

/** Straight facet between two profile positions with a flat normal. */
export function facet(i0: number, z0: number, i1: number, z1: number): ProfilePoint[] {
  const di = i1 - i0
  const dz = z1 - z0
  const len = Math.hypot(di, dz) || 1
  // Walking from +Z to -Z, outwards is to the left of travel.
  const nx = -dz / len
  const nz = -di / len
  return [
    { inset: i0, z: z0, nx, nz },
    { inset: i1, z: z1, nx, nz },
  ]
}

/** Side wall from `z = depth/2` down to `-depth/2` with rounded front and back edges. */
export function roundedEdge(depth: number, front: number, back = front, steps = 8): ProfilePoint[] {
  const d = depth / 2
  return [...arc(front, d - front, front, 90, 0, steps), ...arc(back, -d + back, back, 0, -90, steps)]
}

/* -------------------------------------------------------------- geometries */

/** Sweeps an outline through a profile. Front faces point outwards. */
export function loft(outline: Outline, profile: ProfilePoint[]): THREE.BufferGeometry {
  const n = outline.points.length
  const cols = n + 1
  const total = outline.lengths[n]
  const pos: number[] = []
  const nor: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  let v = 0
  profile.forEach((p, r) => {
    if (r > 0) v += Math.hypot(p.inset - profile[r - 1].inset, p.z - profile[r - 1].z)
    for (let c = 0; c < cols; c++) {
      const i = c % n
      const pt = outline.points[i]
      const nn = outline.normals[i]
      pos.push(pt.x - nn.x * p.inset, pt.y - nn.y * p.inset, p.z)
      nor.push(nn.x * p.nx, nn.y * p.nx, p.nz)
      uv.push(c === n ? total : outline.lengths[i], v)
    }
  })
  for (let r = 0; r < profile.length - 1; r++) {
    const a = profile[r]
    const b = profile[r + 1]
    if (Math.abs(a.inset - b.inset) < 1e-7 && Math.abs(a.z - b.z) < 1e-7) continue
    for (let c = 0; c < n; c++) {
      const i0 = r * cols + c
      const i1 = i0 + 1
      const j0 = i0 + cols
      const j1 = j0 + 1
      idx.push(i0, j0, i1, i1, j0, j1)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  return g
}

/** Flat face filling an outline, with optional holes. UV is in world units. */
export function fill(outline: Outline, z = 0, facing: 1 | -1 = 1, holes: Outline[] = []): THREE.BufferGeometry {
  const contour = outline.points
  const holePts = holes.map((h) => h.points.slice().reverse())
  const faces = THREE.ShapeUtils.triangulateShape(contour, holePts)
  const all = [...contour, ...holePts.flat()]
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(all.flatMap((p) => [p.x, p.y, z]), 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(all.flatMap(() => [0, 0, facing]), 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(all.flatMap((p) => [p.x, p.y]), 2))
  g.setIndex(faces.flatMap(([a, b, c]) => (facing === 1 ? [a, b, c] : [a, c, b])))
  return g
}

/** Inner wall of a hole through a plate, facing the hole's axis. */
export function holeWall(outline: Outline, z0: number, z1: number): THREE.BufferGeometry {
  const g = loft(outline, [
    { inset: 0, z: Math.max(z0, z1), nx: 1, nz: 0 },
    { inset: 0, z: Math.min(z0, z1), nx: 1, nz: 0 },
  ])
  return flip(g)
}

/** Turns a geometry inside out. */
export function flip(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const index = g.getIndex()!
  for (let i = 0; i < index.count; i += 3) {
    const b = index.getX(i + 1)
    index.setX(i + 1, index.getX(i + 2))
    index.setX(i + 2, b)
  }
  const nrm = g.getAttribute('normal')
  for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, -nrm.getX(i), -nrm.getY(i), -nrm.getZ(i))
  return g
}

/** Closed solid: front cap, rounded side and back cap. Centred on z = 0. */
export function plate(outline: Outline, depth: number, front = 0.004, back = front, steps = 6): THREE.BufferGeometry {
  return merge([
    fill(inset(outline, front), depth / 2, 1),
    loft(outline, roundedEdge(depth, front, back, steps)),
    fill(inset(outline, back), -depth / 2, -1),
  ])
}

/** Rows of vertices from the middle of a display to its longer edge. */
const SCREEN_ROWS = 10

/**
 * Flat display with UV 0..1 across the active area (origin bottom-left), for a
 * convex outline. Rings of vertices run around the middle, evenly tessellated
 * because the lens model moves vertices and not pixels. Every ring has points
 * of its own: spokes from a tight corner to the middle would be needles, and
 * the depth inside a needle is off by more than what lies under a display.
 */
export function screenSurface(outline: Outline, w: number, h: number, z = 0): THREE.BufferGeometry {
  const n = outline.points.length
  const total = outline.lengths[n]
  const step = Math.max(w, h) / 2 / SCREEN_ROWS
  const reach = (axis: 'x' | 'y') => Math.max(...outline.points.map((p) => Math.abs(p[axis])))
  const rings = Math.max(2, Math.round(Math.min(reach('x'), reach('y')) / step))
  const points = outline.points.slice()
  const index: number[] = []
  /** Share of the way around at which each point of a ring lies, closed by 1. */
  let before = { start: 0, at: outline.lengths.map((l) => l / total) }
  for (let r = 1; r < rings; r++) {
    const k = 1 - r / rings
    const count = Math.max(6, Math.round((total * k) / step))
    const ring = { start: points.length, at: Array.from({ length: count + 1 }, (_, i) => i / count) }
    let i = 0
    for (const t of ring.at.slice(0, count)) {
      while (outline.lengths[i + 1] < t * total) i++
      const f = (t * total - outline.lengths[i]) / (outline.lengths[i + 1] - outline.lengths[i])
      points.push(outline.points[i].clone().lerp(outline.points[(i + 1) % n], f).multiplyScalar(k))
    }
    bridge(before, ring, index)
    before = ring
  }
  const centre = points.push(new THREE.Vector2()) - 1
  const last = centre - before.start
  for (let i = 0; i < last; i++) index.push(centre, before.start + i, before.start + ((i + 1) % last))

  const g = new THREE.BufferGeometry()
  const position = points.flatMap((p) => [p.x, p.y, z])
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(points.flatMap(() => [0, 0, 1]), 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(points.flatMap((p) => [p.x / w + 0.5, p.y / h + 0.5]), 2))
  g.setIndex(index)
  return g
}

/** Triangles between two closed rings, the first around the second. Whichever is behind takes the next step. */
function bridge(outer: { start: number; at: number[] }, inner: { start: number; at: number[] }, index: number[]) {
  const [m, n] = [outer.at.length - 1, inner.at.length - 1]
  for (let i = 0, j = 0; i < m || j < n; ) {
    const a = outer.start + (i % m)
    const b = inner.start + (j % n)
    if (j === n || (i < m && outer.at[i + 1] <= inner.at[j + 1])) index.push(a, outer.start + (++i % m), b)
    else index.push(a, inner.start + (++j % n), b)
  }
}

/** Surface of revolution around Z from [radius, z] pairs, with hard creases between segments. */
export function turned(profile: [number, number][], segments = 64): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = []
  for (let i = 0; i < profile.length - 1; i++) {
    const [r0, z0] = profile[i]
    const [r1, z1] = profile[i + 1]
    const dr = r1 - r0
    const dz = z1 - z0
    const len = Math.hypot(dr, dz)
    if (len < 1e-7) continue
    const nr = -dz / len
    const nz = dr / len
    const pos: number[] = []
    const nor: number[] = []
    const uv: number[] = []
    const idx: number[] = []
    for (let s = 0; s <= segments; s++) {
      const a = (s / segments) * Math.PI * 2
      const c = Math.cos(a)
      const n = Math.sin(a)
      for (const [r, z, v] of [
        [r0, z0, 0],
        [r1, z1, len],
      ]) {
        pos.push(c * r, n * r, z)
        nor.push(c * nr, n * nr, nz)
        uv.push(a, v)
      }
      if (s < segments) {
        const k = s * 2
        idx.push(k, k + 1, k + 2, k + 2, k + 1, k + 3)
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setIndex(idx)
    parts.push(g)
  }
  return merge(parts)
}

export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (parts.length === 1) return parts[0]
  const out = mergeGeometries(parts, false)
  if (!out) throw new Error('Geometries are not compatible for merging')
  for (const p of parts) p.dispose()
  return out
}

/** Bakes a transform into a geometry and returns it, for terse assembly code. */
export function place(
  g: THREE.BufferGeometry,
  x = 0,
  y = 0,
  z = 0,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.BufferGeometry {
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz))
  m.setPosition(x, y, z)
  return g.applyMatrix4(m)
}

export function mesh(
  g: THREE.BufferGeometry,
  material: THREE.Material,
  shadows: 'both' | 'cast' | 'receive' | 'none' = 'both',
): THREE.Mesh {
  const m = new THREE.Mesh(g, material)
  m.castShadow = shadows === 'both' || shadows === 'cast'
  m.receiveShadow = shadows === 'both' || shadows === 'receive'
  return m
}

export function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh
    m.geometry?.dispose()
  })
}
