import * as THREE from 'three'
import type { Outline } from '../kit/geometry'

/** Rounded ribs worked into a flat panel, side by side and running along X. */
export interface Flutes {
  /** Width of one rib. Rounded so that a whole number fits. */
  pitch: number
  /** How far the valleys sink below the panel. */
  depth: number
  /** Flat border around the ribs. */
  margin: number
}

const FACETS = 6
/** Length over which a rib rises out of the flat border. */
const RUNOUT = 2.6
const SLOPE = [0, 0.15, 0.3, 0.45, 0.6, 0.8, 1]

/** Extent along X of a convex outline at height `y`. */
function chord({ points }: Outline, y: number): [number, number] {
  let from = Number.POSITIVE_INFINITY
  let to = Number.NEGATIVE_INFINITY
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length]
    if (Math.min(a.y, b.y) > y || Math.max(a.y, b.y) < y) return
    const x = a.y === b.y ? a.x : a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)
    from = Math.min(from, x, a.y === b.y ? b.x : x)
    to = Math.max(to, x, a.y === b.y ? b.x : x)
  })
  return [from, to]
}

/**
 * Panel at height `z` facing +Z whose surface is a row of shallow ribs, the way
 * fluted glass and luggage shells are. Every rib carries its own gradient, so a
 * large plain face gets something to do with the light.
 */
export function fluted(outline: Outline, z: number, { pitch, depth, margin }: Flutes): THREE.BufferGeometry {
  const top = Math.max(...outline.points.map((p) => p.y))
  const half = top - margin
  const count = Math.round((2 * half) / pitch)
  const width = (2 * half) / count
  const env = (d: number) => THREE.MathUtils.smoothstep(d, margin, margin + RUNOUT)
  const sideways = (y: number) => THREE.MathUtils.smoothstep(half - Math.abs(y), 0, width * 0.7)

  // Valleys are creases, so they appear once for the rib on either side.
  const columns: { y: number; rib: number }[] = []
  for (let rib = 0; rib < count; rib++)
    for (let i = 0; i <= FACETS; i++) columns.push({ y: -half + (rib + i / FACETS) * width, rib })
  const ribAt = (y: number) => THREE.MathUtils.clamp(Math.floor((y + half) / width), 0, count - 1)
  for (const y of new Set(outline.points.map((p) => p.y)))
    if (columns.every((c) => Math.abs(c.y - y) > 1e-4)) columns.push({ y, rib: ribAt(y) })
  columns.sort((a, b) => a.y - b.y || a.rib - b.rib)

  const position: number[] = []
  const normal: number[] = []
  const uv: number[] = []
  const index: number[] = []
  const ends = SLOPE.map((t) => margin + t * RUNOUT)
  const rows = 2 * (ends.length + 1)
  const n = new THREE.Vector3()
  columns.forEach(({ y, rib }, c) => {
    const [from, to] = chord(outline, y)
    const t = THREE.MathUtils.clamp(((y + half) / width - rib) * 2 - 1, -1, 1)
    const side = sideways(y)
    const e = 1e-3
    const turn = (sideways(y + e) - sideways(y - e)) / (2 * e)
    const stops = [from, ...ends.map((d) => from + d), ...ends.map((d) => to - d).reverse(), to]
    stops.forEach((x, r) => {
      const along = (at: number) => env(at - from) * env(to - at)
      const rise = along(x)
      const bend = (along(x + e) - along(x - e)) / (2 * e)
      position.push(x, y, z - depth * t * t * side * rise)
      n.set(depth * t * t * side * bend, depth * rise * ((4 * t * side) / width + t * t * turn), 1).normalize()
      normal.push(n.x, n.y, n.z)
      uv.push(x, y)
      if (!c || !r || y - columns[c - 1].y < 1e-6) return
      const i = c * rows + r
      index.push(i - rows - 1, i - rows, i, i - rows - 1, i, i - 1)
    })
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  return g
}
