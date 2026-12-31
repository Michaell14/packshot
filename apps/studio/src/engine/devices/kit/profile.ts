import * as THREE from 'three'
import { type ProfilePoint, arc } from './geometry'

/**
 * Edge cross-sections for `loft`, listed from the middle of the front face
 * outwards and down (+Z to -Z), like every other profile in the kit.
 */

/** Natural cubic through `values` at `knots`, with the end slopes fixed. */
function clampedSpline(knots: number[], values: number[], slope0: number, slope1: number) {
  const n = knots.length - 1
  const h = knots.slice(1).map((k, i) => k - knots[i])
  const d = values.slice(1).map((v, i) => (v - values[i]) / h[i])
  // Thomas algorithm on the second derivatives.
  const c = [0.5]
  const r = [(3 * (d[0] - slope0)) / h[0]]
  for (let i = 1; i < n; i++) {
    const m = 2 * (h[i - 1] + h[i]) - h[i - 1] * c[i - 1]
    c.push(h[i] / m)
    r.push((6 * (d[i] - d[i - 1]) - h[i - 1] * r[i - 1]) / m)
  }
  const second = new Array<number>(n + 1)
  second[n] = (6 * (slope1 - d[n - 1]) - h[n - 1] * r[n - 1]) / (h[n - 1] * (2 - c[n - 1]))
  for (let i = n - 1; i >= 0; i--) second[i] = r[i] - c[i] * second[i + 1]
  return (i: number, s: number): [value: number, slope: number] => {
    const t = s * h[i]
    const b = d[i] - (h[i] * (2 * second[i] + second[i + 1])) / 6
    const k = (second[i + 1] - second[i]) / (6 * h[i])
    return [values[i] + t * (b + t * (second[i] / 2 + t * k)), b + t * (second[i] + 3 * k * t)]
  }
}

/**
 * Curvature-continuous edge through measured `[inset, z]` points. Starts flat
 * with the face and ends flush with the side wall, so reflections flow across
 * the whole edge without a visible seam.
 */
export function spline(points: [inset: number, z: number][], steps = 6): ProfilePoint[] {
  const knots = [0]
  for (let i = 1; i < points.length; i++)
    knots.push(knots[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]))
  const inset = clampedSpline(knots, points.map((p) => p[0]), -1, 0)
  const height = clampedSpline(knots, points.map((p) => p[1]), 0, -1)
  const out: ProfilePoint[] = []
  for (let i = 0; i < points.length - 1; i++) {
    for (let s = i === 0 ? 0 : 1; s <= steps; s++) {
      const [x, dx] = inset(i, s / steps)
      const [z, dz] = height(i, s / steps)
      const len = Math.hypot(dx, dz)
      out.push({ inset: x, z, nx: -dz / len, nz: -dx / len })
    }
  }
  return out
}

/** Flat lip of width `lip`, then a circular fillet of radius `r` down to the side wall. */
export function fillet(lip: number, z: number, r: number, steps = 8): ProfilePoint[] {
  return [{ inset: lip, z, nx: 0, nz: 1 }, ...arc(r, z - r, r, 90, 0, steps)]
}

/** Point on a profile at a given inset. Insets must decrease along the profile. */
export function at(profile: ProfilePoint[], inset: number): ProfilePoint {
  if (inset >= profile[0].inset) return { ...profile[0], inset }
  const i = profile.findIndex((p) => p.inset <= inset)
  if (i < 1) return profile[profile.length - 1]
  const a = profile[i - 1]
  const b = profile[i]
  const t = (a.inset - inset) / (a.inset - b.inset)
  const nx = a.nx + (b.nx - a.nx) * t
  const nz = a.nz + (b.nz - a.nz) * t
  const len = Math.hypot(nx, nz)
  return { inset, z: a.z + (b.z - a.z) * t, nx: nx / len, nz: nz / len }
}

/** Point on a profile at a given height. Past the ends it stays on the last point, which suits a straight wall. */
export function atHeight(profile: ProfilePoint[], z: number): ProfilePoint {
  const i = profile.findIndex((p, k) => k > 0 && (p.z - z) * (profile[k - 1].z - z) <= 0)
  if (i < 0) {
    const ends = [profile[0], profile[profile.length - 1]]
    const near = Math.abs(ends[0].z - z) < Math.abs(ends[1].z - z) ? ends[0] : ends[1]
    return { ...near, z }
  }
  const a = profile[i - 1]
  const b = profile[i]
  const t = a.z === b.z ? 0 : (a.z - z) / (a.z - b.z)
  const nx = a.nx + (b.nx - a.nx) * t
  const nz = a.nz + (b.nz - a.nz) * t
  const len = Math.hypot(nx, nz)
  return { inset: a.inset + (b.inset - a.inset) * t, z, nx: nx / len, nz: nz / len }
}

/** Part of a profile between two insets. */
export function between(profile: ProfilePoint[], inner: number, outer: number): ProfilePoint[] {
  return [
    at(profile, inner),
    ...profile.filter((p) => p.inset < inner - 1e-6 && p.inset > outer + 1e-6),
    at(profile, outer),
  ]
}

/** The same edge on the back of the body. */
export function mirrored(profile: ProfilePoint[]): ProfilePoint[] {
  return profile.map((p) => ({ ...p, z: -p.z, nz: -p.nz })).reverse()
}

const angle = (p: ProfilePoint) => THREE.MathUtils.radToDeg(Math.atan2(p.nz, p.nx))

/**
 * Finishes the inner rim of a frame with a tiny rounded lip. Real parts never
 * meet in a perfect knife edge, and the thin highlight this leaves is what
 * makes a seam read as two parts.
 */
export function rimIn(profile: ProfilePoint[], r: number): ProfilePoint[] {
  const inner = profile[0].inset
  const p = at(profile, inner - r)
  return [
    ...arc(p.inset + p.nx * r, p.z - p.nz * r, r, 180, angle(p), 4),
    ...profile.filter((q) => q.inset < inner - r),
  ]
}

/** Finishes the outer rim of a glass pane the same way. */
export function rimOut(profile: ProfilePoint[], r: number): ProfilePoint[] {
  const outer = profile[profile.length - 1].inset
  const p = at(profile, outer + r)
  return [
    ...profile.filter((q) => q.inset > outer + r),
    ...arc(p.inset + p.nx * r, p.z - p.nz * r, r, angle(p), 0, 4),
  ]
}

/**
 * Walls that run from either rim down into the gap between them. They sit in
 * the dark, which the environment map does not know, so they need a dark
 * material of their own.
 */
export function gap(rim: ProfilePoint[], side: 'in' | 'out', depth: number): ProfilePoint[] {
  if (side === 'in') {
    const top = { ...rim[0], nx: -1, nz: 0 }
    return [{ ...top, z: top.z - depth }, top]
  }
  const top = { ...rim[rim.length - 1], nx: 1, nz: 0 }
  return [top, { ...top, z: top.z - depth }]
}

/** Running length down a profile, one value per point. */
export function profileLengths(profile: ProfilePoint[]): number[] {
  let v = 0
  return profile.map((p, i) => {
    if (i) v += Math.hypot(p.inset - profile[i - 1].inset, p.z - profile[i - 1].z)
    return v
  })
}

export const lerpPoint = (a: ProfilePoint, b: ProfilePoint, t: number): ProfilePoint => {
  const nx = a.nx + (b.nx - a.nx) * t
  const nz = a.nz + (b.nz - a.nz) * t
  const len = Math.hypot(nx, nz) || 1
  return { inset: a.inset + (b.inset - a.inset) * t, z: a.z + (b.z - a.z) * t, nx: nx / len, nz: nz / len }
}

/** Point of a profile that falls from +Z to -Z at height `z`. */
export function profileAt(profile: ProfilePoint[], z: number): ProfilePoint {
  for (let i = 1; i < profile.length; i++) {
    const a = profile[i - 1]
    const b = profile[i]
    if (z >= b.z && a.z - b.z > 1e-9) return lerpPoint(a, b, THREE.MathUtils.clamp((a.z - z) / (a.z - b.z), 0, 1))
  }
  return profile[profile.length - 1]
}

/**
 * Edges whose curvature grows from nothing, like the ones on milled cases. A
 * circular arc jumps to full curvature, and reflections show that as a line.
 */
const SOFT = 2.4
const SOFT_REACH = 1.167

/** Size of a soft edge that looks as large as a circular one of this radius. */
export const softReach = (radius: number, limit = Infinity) => Math.min(radius * SOFT_REACH, limit)

/** Soft edge between a face and a wall, starting `across` in from the wall. */
export const softArc = (z: number, across: number, down: number, from: number, to: number, steps = 14) =>
  ellipticArc(across, z, across, down, from, to, steps, SOFT)

/** Quarter ellipse in profile space, for edges that are wider than they are tall. `power` above 2 squares it off. */
export function ellipticArc(
  centerInset: number,
  centerZ: number,
  across: number,
  down: number,
  from: number,
  to: number,
  steps = 10,
  power = 2,
): ProfilePoint[] {
  const bend = (v: number, p: number) => Math.sign(v) * Math.abs(v) ** p
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = THREE.MathUtils.degToRad(from + ((to - from) * i) / steps)
    // Exactly 0 at the ends, so faces meet the edge without a sliver.
    const c = Math.abs(Math.cos(a)) < 1e-9 ? 0 : Math.cos(a)
    const s = Math.abs(Math.sin(a)) < 1e-9 ? 0 : Math.sin(a)
    const nx = bend(c, 2 - 2 / power) / across
    const nz = bend(s, 2 - 2 / power) / down
    const len = Math.hypot(nx, nz)
    return {
      inset: centerInset - bend(c, 2 / power) * across,
      z: centerZ + bend(s, 2 / power) * down,
      nx: nx / len,
      nz: nz / len,
    }
  })
}
