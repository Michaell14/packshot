import type { Vec3 } from '@packshot/core'

/**
 * The soft shadow of a few solid bodies on level ground, worked out as the
 * studio does it: flatten what stands there along many directions of the light
 * and average. The bodies here are convex, so each flattened shape is the hull
 * of a few points and all directions fit in one draw call.
 */

/** Three of 255 steps for each direction add up to exactly full shade. */
export const DIRECTIONS = 85

/** Corners of a body in world space. */
export type Solid = Vec3[]

function halton(index: number, base: number) {
  let f = 1
  let r = 0
  for (let i = index; i > 0; i = Math.floor(i / base)) {
    f /= base
    r += f * (i % base)
  }
  return r
}

const RAD = Math.PI / 180

/** Direction towards the middle of the lamp. */
export const toLamp = (azimuth: number, elevation: number): Vec3 => [
  Math.sin(azimuth * RAD) * Math.cos(elevation * RAD),
  Math.sin(elevation * RAD),
  Math.cos(azimuth * RAD) * Math.cos(elevation * RAD),
]

/** Directions towards the area of the lamp. `softness` is the setting of the studio. */
export function lampRays(azimuth: number, elevation: number, softness: number): Vec3[] {
  const [a, e] = [azimuth * RAD, elevation * RAD]
  const spread = 0.02 + softness * 0.42
  const toward = toLamp(azimuth, elevation)
  const side: Vec3 = [Math.cos(a), 0, -Math.sin(a)]
  const up: Vec3 = [-Math.sin(a) * Math.sin(e), Math.cos(e), -Math.cos(a) * Math.sin(e)]
  return Array.from({ length: DIRECTIONS }, (_, i) => {
    const r = Math.sqrt(halton(i + 1, 2)) * spread
    const t = halton(i + 1, 3) * Math.PI * 2
    const at = (k: 0 | 1 | 2) => toward[k] + side[k] * Math.cos(t) * r + up[k] * Math.sin(t) * r
    return [at(0), Math.max(0.1, at(1)), at(2)]
  })
}

/** Directions over the whole sky, for the shade where a body meets the ground. */
export const skyRays = (): Vec3[] =>
  Array.from({ length: DIRECTIONS }, (_, i) => {
    const r = Math.sqrt(((i + 1) * 0.7548776662) % 1) * 0.97
    const t = (((i + 1) * 0.569840291) % 1) * Math.PI * 2
    return [Math.cos(t) * r, Math.sqrt(1 - r * r), Math.sin(t) * r]
  })

type Point = [number, number]

function hull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const turn = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const chain = (list: Point[]) => {
    const out: Point[] = []
    for (const p of list) {
      while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop()
      out.push(p)
    }
    out.pop()
    return out
  }
  return [...chain(sorted), ...chain(sorted.reverse())]
}

/** Triangles that cover the shadow of `solid` for each ray, as x and z on the ground. */
export function shadowTriangles(solid: Solid, rays: Vec3[], groundY: number): Float32Array {
  const out: number[] = []
  for (const [x, y, z] of rays) {
    const edge = hull(solid.map((p) => [p[0] - (x * (p[1] - groundY)) / y, p[2] - (z * (p[1] - groundY)) / y]))
    for (let i = 2; i < edge.length; i++) out.push(...edge[0], ...edge[i - 1], ...edge[i])
  }
  return new Float32Array(out)
}

/** A slab with rounded corners, `half` its extents, placed by three axes. */
export function slab(center: Vec3, axes: [Vec3, Vec3, Vec3], half: Vec3, corner: number): Solid {
  const out: Solid = []
  for (const [sx, sy, from] of [
    [1, 1, 0],
    [-1, 1, 1],
    [-1, -1, 2],
    [1, -1, 3],
  ]) {
    for (let i = 0; i <= 4; i++) {
      const t = ((from + i / 4) * Math.PI) / 2
      const u = sx * (half[0] - corner) + Math.cos(t) * corner
      const v = sy * (half[1] - corner) + Math.sin(t) * corner
      for (const w of [-half[2], half[2]]) {
        out.push([0, 1, 2].map((k) => center[k] + axes[0][k] * u + axes[1][k] * v + axes[2][k] * w) as Vec3)
      }
    }
  }
  return out
}
