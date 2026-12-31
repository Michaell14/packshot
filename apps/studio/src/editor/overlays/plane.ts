import type { Engine } from '@/engine'

/**
 * A device screen as the camera sees it. Perspective is linear in homogeneous
 * coordinates, so three projected points give the exact mapping both ways.
 */

type Vec3 = readonly [number, number, number]
/** Row-major 3x3: `[x·w, y·w, w] = m · [u, v, 1]`. */
type Mat3 = readonly number[]

export interface Plane {
  toFrame: Mat3
  toScreen: Mat3
}

const times = (m: Mat3, x: number, y: number): Vec3 => [
  m[0] * x + m[1] * y + m[2],
  m[3] * x + m[4] * y + m[5],
  m[6] * x + m[7] * y + m[8],
]

function invert([a, b, c, d, e, f, g, h, i]: Mat3): Mat3 | null {
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
  // Zero is a screen seen edge-on, negative one seen from behind.
  if (!(det > 1e-9)) return null
  return [
    (e * i - f * h) / det,
    (c * h - b * i) / det,
    (b * f - c * e) / det,
    (f * g - d * i) / det,
    (a * i - c * g) / det,
    (c * d - a * f) / det,
    (d * h - e * g) / det,
    (b * g - a * h) / det,
    (a * e - b * d) / det,
  ]
}

/** The plane of a device's screen, or `null` when it cannot be seen. */
export function screenPlane(engine: Engine, deviceId: string): Plane | null {
  const r = engine.region(deviceId, 0, 0, 1, 1)
  if (!r) return null
  const [u, n] = [r.up, r.normal]
  const right = [u[1] * n[2] - u[2] * n[1], u[2] * n[0] - u[0] * n[2], u[0] * n[1] - u[1] * n[0]]
  const at = (x: number, y: number): Vec3 | null => {
    const p = r.center.map((c, i) => c + right[i] * (x - 0.5) * r.width - u[i] * (y - 0.5) * r.height)
    const v = engine.project2d(p as [number, number, number])
    return v && [v.x * v.depth, v.y * v.depth, v.depth]
  }
  const [o, a, b] = [at(0, 0), at(1, 0), at(0, 1)]
  if (!o || !a || !b) return null
  const m = [0, 1, 2].flatMap((i) => [a[i] - o[i], b[i] - o[i], o[i]])
  const inverse = invert(m)
  return inverse && { toFrame: m, toScreen: inverse }
}

/** Screen UV under a point of the frame. Both have their origin at the top left. */
export function toScreen(plane: Plane, x: number, y: number): [number, number] | null {
  const [u, v, w] = times(plane.toScreen, x, y)
  return w > 0 ? [u / w, v / w] : null
}

/** Outline of a rectangle on the screen in frame fractions, cut off where it passes the camera. */
export function outline(plane: Plane, x: number, y: number, w: number, h: number): [number, number][] {
  const corners = [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ].map(([u, v]) => times(plane.toFrame, u, v))
  const near = 1e-3 * Math.max(...corners.map((c) => Math.abs(c[2])))
  return corners
    .flatMap((a, i): Vec3[] => {
      const b = corners[(i + 1) % 4]
      const inside = a[2] > near
      if (inside === b[2] > near) return inside ? [a] : []
      const k = (near - a[2]) / (b[2] - a[2])
      const cut: Vec3 = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, near]
      return inside ? [a, cut] : [cut]
    })
    .map(([px, py, pw]) => [px / pw, py / pw])
}

/** Points on a round corner. */
const STEPS = 5

/** Outline of the whole screen in frame fractions, with corners as round as shares of its width and height. */
export function screenOutline(plane: Plane, rx: number, ry: number): [number, number][] {
  const points = [0, 1, 2, 3].flatMap((corner) =>
    Array.from({ length: STEPS + 1 }, (_, i) => {
      const angle = (Math.PI / 2) * (corner + 2 + i / STEPS)
      const [cx, cy] = [corner === 1 || corner === 2 ? 1 - rx : rx, corner > 1 ? 1 - ry : ry]
      return times(plane.toFrame, cx + rx * Math.cos(angle), cy + ry * Math.sin(angle))
    }),
  )
  if (points.some((p) => p[2] <= 0)) return outline(plane, 0, 0, 1, 1)
  return points.map(([x, y, w]) => [x / w, y / w])
}
