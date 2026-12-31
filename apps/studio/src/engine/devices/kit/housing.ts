import * as THREE from 'three'
import { type Outline, type ProfilePoint, facet, fill, flip, inset, loft, merge, outlineOf } from './geometry'

/**
 * Housings: outlines and fillets with measured continuous corners, and the
 * sockets that sit behind the openings of their walls.
 */

interface CornerPoint {
  /** Position from the corner's centre, 0..1 of its extent. */
  c: number
  s: number
  /** Unit normal. */
  nc: number
  ns: number
}

/**
 * Quarter superellipse that starts `extent` away from the corner and cuts as
 * deep as a circle of `radius`. Points are spaced by equal turns of the normal,
 * so highlights travel evenly around it.
 */
function quarter(radius: number, extent: number, steps: number): CornerPoint[] {
  const p = -1 / Math.log2(1 - (0.29289 * radius) / extent)
  return Array.from({ length: steps + 1 }, (_, i) => {
    if (i === 0) return { c: 1, s: 0, nc: 1, ns: 0 }
    if (i === steps) return { c: 0, s: 1, nc: 0, ns: 1 }
    const turn = (i / steps) * (Math.PI / 2)
    const t = Math.tan(turn) ** (1 / (p - 1))
    const c = (1 + t ** p) ** (-1 / p)
    return { c, s: t * c, nc: Math.cos(turn), ns: Math.sin(turn) }
  })
}

/** Rounded rectangle from a drawing's corner radius and the point where the curve leaves the straight edge. */
export function softRect(w: number, h: number, radius: number, extent = radius, steps = 24): Outline {
  const e = Math.min(extent, w / 2, h / 2)
  const corner = quarter(Math.min(radius, e), e, steps)
  const points: THREE.Vector2[] = []
  const normals: THREE.Vector2[] = []
  for (const [sx, sy] of [[1, 1], [-1, 1], [-1, -1], [1, -1]]) {
    // Counter-clockwise: odd quadrants run from the top or bottom edge to the side.
    for (const k of sx * sy > 0 ? corner : corner.slice().reverse()) {
      const p = new THREE.Vector2(sx * (w / 2 - e + k.c * e), sy * (h / 2 - e + k.s * e))
      if (points.length && p.distanceTo(points[points.length - 1]) < 1e-6) continue
      points.push(p)
      normals.push(new THREE.Vector2(sx * k.nc, sy * k.ns))
    }
  }
  if (points[0].distanceTo(points[points.length - 1]) < 1e-6) {
    points.pop()
    normals.pop()
  }
  return outlineOf(points, normals)
}

/** Rectangle with fully round ends. */
export const stadium = (w: number, h: number, steps = 10): Outline =>
  softRect(w, h, Math.min(w, h) / 2, undefined, steps)

/**
 * Closed counter-clockwise outline from [x, y, radius] corners. Corners may be
 * concave. A radius of 0 keeps a hard crease, which is only safe where concave.
 */
export function filleted(corners: [number, number, number][], degreesPerStep = 5): Outline {
  const points: THREE.Vector2[] = []
  const normals: THREE.Vector2[] = []
  const n = corners.length
  const at = (i: number) => new THREE.Vector2(...(corners[(i + n) % n].slice(0, 2) as [number, number]))
  corners.forEach(([, , radius], i) => {
    const p = at(i)
    const from = p
      .clone()
      .sub(at(i - 1))
      .normalize()
    const to = at(i + 1)
      .sub(p)
      .normalize()
    const start = new THREE.Vector2(from.y, -from.x)
    const turn = Math.atan2(from.cross(to), from.dot(to))
    const side = Math.sign(turn)
    const reach = radius * Math.tan(Math.abs(turn) / 2)
    const centre = p
      .clone()
      .addScaledVector(from, -reach)
      .addScaledVector(start, -side * radius)
    const steps = Math.max(1, Math.ceil(Math.abs(turn) / THREE.MathUtils.degToRad(degreesPerStep)))
    for (let k = 0; k <= steps; k++) {
      const normal = start.clone().rotateAround(new THREE.Vector2(), (turn * k) / steps)
      points.push(centre.clone().addScaledVector(normal, side * radius))
      normals.push(normal)
    }
  })
  return outlineOf(points, normals)
}

/** Corners that make `filleted` follow a circular arc, counter-clockwise, in degrees. */
export function bend(cx: number, cy: number, r: number, from: number, to: number): [number, number, number][] {
  const parts = Math.ceil((to - from) / 80)
  const half = THREE.MathUtils.degToRad(to - from) / parts / 2
  return Array.from({ length: parts }, (_, i) => {
    const a = THREE.MathUtils.degToRad(from) + half * (2 * i + 1)
    return [cx + (Math.cos(a) * r) / Math.cos(half), cy + (Math.sin(a) * r) / Math.cos(half), r]
  })
}

/** Fillet in profile space with the same continuous curvature. `side` 1 is the front edge, -1 the back edge. */
export function softEdge(radius: number, extent: number, z: number, side: 1 | -1, steps = 10): ProfilePoint[] {
  const arc = quarter(radius, extent, steps).map(({ c, s, nc, ns }) => ({
    inset: extent * (1 - c),
    z: z - side * extent * (1 - s),
    nx: nc,
    nz: side * ns,
  }))
  return side === 1 ? arc.reverse() : arc
}

/** Concave quarter that blends a raised part into the surface it stands on. */
export function flare(width: number, height: number, z: number, steps = 12): ProfilePoint[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = (i / steps) * (Math.PI / 2)
    const n = new THREE.Vector2(height * Math.cos(a), width * Math.sin(a)).normalize()
    return { inset: -width * (1 - Math.cos(a)), z: z + height * (1 - Math.sin(a)), nx: n.x, nz: n.y }
  })
}

/**
 * What sits behind an opening, facing +Z with the rim at z = 0: a chamfered
 * lip in the housing's own finish, and a bore that falls off to black. The bore
 * carries vertex colours because nothing else would stop deep metal walls from
 * reflecting the studio.
 */
export function socket(shape: Outline, lip: number, depth: number, daylight = 0.5) {
  const throat = inset(shape, lip)
  const rows = [0, 0.12, 0.3, 0.6, 1].map((t) => ({ z: -lip - t * (depth - lip), light: daylight * (1 - t) ** 3 }))
  const wall = flip(loft(throat, rows.map(({ z }) => ({ inset: 0, z, nx: 1, nz: 0 }))))
  const floor = fill(throat, -depth, 1)
  const cols = throat.points.length + 1
  shade(wall, (i) => rows[Math.floor(i / cols)].light)
  shade(floor, () => 0)
  return { lip: flip(loft(shape, facet(0, 0, lip, -lip))), bore: merge([wall, floor]) }
}

/** Writes a grey vertex colour. */
export function shade(g: THREE.BufferGeometry, level: (vertex: number) => number): THREE.BufferGeometry {
  const n = g.getAttribute('position').count
  const colors = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) colors.fill(level(i), i * 3, i * 3 + 3)
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return g
}

/**
 * Keeps vertex colours within range. Multisampling reads an edge-on triangle
 * beyond its rim, where a steep gradient runs far below black or above white.
 */
export function clampColors<T extends THREE.Material>(m: T): T {
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      'diffuseColor *= clamp(vColor, 0.0, 1.0);',
    )
  }
  m.customProgramCacheKey = () => 'clamped-colors'
  return m
}

/** Button-like solid with continuous-curvature edges: a cap at `height` and a wall down to `base`. */
export function cap(o: Outline, height: number, base: number, radius: number): THREE.BufferGeometry {
  return merge([
    fill(inset(o, radius), height, 1),
    loft(o, [...softEdge(radius * 0.8, radius, height, 1, 6), ...facet(0, height - radius, 0, base)]),
  ])
}
