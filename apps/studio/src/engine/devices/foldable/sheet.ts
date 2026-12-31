import * as THREE from 'three'
import type { Outline } from '../kit/geometry'

const ROWS = 16
const FOLD_COLUMNS = 40
/** Columns closer to the edge than this are left out. They would be needles, whose depth and shading are noise. */
const NARROW = 0.12

/**
 * Flat sheet for the inner display, meshed for folding: columns run parallel
 * to the hinge and crowd together where the panel bends. `outline` must be
 * symmetric, with x across the fold and y along it.
 *
 * `crease` tilts the normals by a fraction of a degree next to the fold line,
 * enough for a reflection to stumble over it the way it does on the real thing.
 */
export function foldingSheet(
  outline: Outline,
  options: { free: number; height?: number; crease?: number; uv?: (across: number, along: number) => [number, number] },
): THREE.BufferGeometry {
  const { free, height = 0, crease = 0, uv = (x, y) => [x, y] } = options
  const edge = Math.max(...outline.points.map((p) => p.x))
  const upper = outline.points.filter((p) => p.y > 0 && (Math.abs(p.x) > edge - 1e-6 || Math.abs(p.x) < edge - NARROW))
  const top = Math.max(...upper.map((p) => p.y))
  const extents = new Map(upper.map((p) => [p.x, p.y]))
  const corner = Math.min(...upper.filter((p) => p.x > 0).map((p) => p.x))
  const add = (x: number) => {
    if (!extents.has(x)) extents.set(x, top)
  }
  for (let i = 0; i <= FOLD_COLUMNS; i++) add(free * ((i / FOLD_COLUMNS) * 2 - 1))
  for (let i = 1; i < 6; i++) {
    add(free + (corner - free) * (i / 6))
    add(-free - (corner - free) * (i / 6))
  }
  const columns = [...extents].sort((a, b) => a[0] - b[0])

  const position: number[] = []
  const normal: number[] = []
  const map: number[] = []
  const index: number[] = []
  columns.forEach(([x, reach], c) => {
    const k = x / (free * 0.35)
    const tilt = -crease * k * Math.exp((1 - k * k) / 2)
    const len = Math.hypot(1, tilt)
    for (let r = 0; r <= ROWS; r++) {
      const y = reach * ((r / ROWS) * 2 - 1)
      position.push(x, y, height)
      normal.push(tilt / len, 0, 1 / len)
      map.push(...uv(x, y))
      if (c && r) {
        const i = c * (ROWS + 1) + r
        const j = i - ROWS - 1
        index.push(j - 1, i - 1, i, j - 1, i, j)
      }
    }
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(map, 2))
  g.setIndex(index)
  return g
}
