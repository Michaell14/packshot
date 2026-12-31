import * as THREE from 'three'
import { type Outline, polygon } from '../../devices/kit/geometry'
import { fbm, hash, noise, shatter, smoothstep } from './noise'

/** Distance between vertices around the edge, and between the ledges down its side. */
const ALONG = 0.03
const LEDGE = 0.018

/** The outline with evenly spaced points. */
function resample({ points, lengths }: Outline): Outline {
  const n = points.length
  const total = lengths[n]
  const count = Math.min(900, Math.round(total / ALONG))
  let at = 0
  return polygon(
    Array.from({ length: count }, (_, i) => {
      const s = (i / count) * total
      while (lengths[at + 1] < s) at++
      return points[at].clone().lerp(points[(at + 1) % n], (s - lengths[at]) / (lengths[at + 1] - lengths[at]))
    }),
  )
}

/**
 * The broken edge of a slab that splits into sheets: ledges that run along it,
 * some of them pushed back, and chips off its upper rim. Stands along Z like
 * every loft, from `half` down to `-half`. Also returns where its rims ended
 * up, for the faces that close it.
 */
export function rivenEdge(outline: Outline, half: number, seed: number) {
  const even = resample(outline)
  const n = even.points.length
  const id = Math.round(seed * 10)
  const rows = Math.min(28, Math.max(5, Math.round((2 * half) / LEDGE)))
  const rings: THREE.Vector2[][] = []
  const position: number[] = []
  for (let j = 0; j <= rows; j++) {
    // The first ledge is a hair below the face, which leaves a worn edge between them.
    const z = j === 0 ? half : half - 0.006 - ((2 * half - 0.006) * (j - 1)) / (rows - 1)
    const down = half - z
    const ring = even.points.map((p, i) => {
      const x = p.x + seed
      const y = p.y - seed
      const wander = 0.012 * (0.5 + fbm(x * 1.4, y * 1.4, seed, 4))
      // Every sheet broke off in spans of its own.
      const sheet = Math.floor((down / (2 * half)) * rows * 0.6)
      const span = Math.floor(i * ALONG * 2.3 + (hash(sheet, id, 1) & 63) + 0.5 * noise(x * 6, y * 6, sheet))
      const ledge = 0.02 * ((hash(sheet, span, id) & 255) / 255)
      const grit = 0.012 * shatter(x * 9, y * 9, z * 30)
      const blow = Math.max(0, shatter(x * 1.9, y * 1.9, seed) + 0.25 * shatter(x * 7, y * 7, seed) - 0.16)
      const chip = 0.13 * blow * smoothstep(0.02 + 0.3 * blow, 0, down)
      const d = Math.max(0, wander + ledge + grit + chip) + (j === 0 ? 0.006 : 0)
      return p.clone().addScaledVector(even.normals[i], -d)
    })
    rings.push(ring)
    for (const p of ring) position.push(p.x, p.y, z)
  }
  const index: number[] = []
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * n + i
      const b = j * n + ((i + 1) % n)
      index.push(a, a + n, b + n, a, b + n, b)
    }
  }
  const side = new THREE.BufferGeometry()
  side.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  side.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((position.length / 3) * 2), 2))
  side.setIndex(index)
  side.computeVertexNormals()
  return { side, top: polygon(rings[0]), bottom: polygon(rings[rows]) }
}
