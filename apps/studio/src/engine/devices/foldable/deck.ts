import * as THREE from 'three'
import { type Outline, arc, fill, inset, loft, polygon, roundedRect, translate } from '../kit/geometry'
import type { FoldableSpec } from './specs'

const ROWS = 16
const RIM = 0.16

function contains(o: Outline, x: number, y: number): boolean {
  let inside = false
  const n = o.points.length
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const a = o.points[i]
    const b = o.points[j]
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

/** Distance along a ray until it leaves an outline, up to `limit`. */
function room(o: Outline, p: THREE.Vector2, d: THREE.Vector2, limit: number): number {
  let low = 0
  let high = limit
  for (let i = 0; i < 14; i++) {
    const mid = (low + high) / 2
    if (contains(o, p.x + d.x * mid, p.y + d.y * mid)) low = mid
    else high = mid
  }
  return low
}

/** Smooth minimum, so the foot of the slope has no corner where it meets the edge of the glass. */
const blend = (a: number, b: number, k: number) => {
  const h = Math.max(0, k - Math.abs(a - b)) / k
  return Math.min(a, b) - h * h * k * 0.25
}

/** Height of the slope at `t`: lands flat on the glass, arrives at the top still climbing. */
const rise = (t: number) => {
  const u = t ** 1.15
  return u * u * (3 - 2 * u) + 0.45 * (u ** 3 - u * u)
}

/**
 * Camera deck that swells out of the back glass. Modelled facing +Z with the
 * glass at `z`. `face` is the flat part of that glass, which the slope must
 * not leave. Returns the slope, the top (open where cameras sink into it) with
 * its edge, and the opening the deck needs in the glass.
 */
export function deck(spec: NonNullable<FoldableSpec['deck']>, face: Outline, centre: THREE.Vector2, z: number) {
  const top = translate(roundedRect(spec.across, spec.height, spec.height / 2 - 0.02, 0, 28), centre.x, centre.y)
  const n = top.points.length
  const crest = spec.rise - RIM
  const reach = top.points.map((p, i) => {
    const free = room(face, p, top.normals[i], spec.flare * 3) - 0.08
    return blend(spec.flare, free, 3)
  })
  const at = (i: number, t: number, out: THREE.Vector3) => {
    const p = top.points[i]
    const d = top.normals[i]
    const away = reach[i] * (1 - t)
    return out.set(p.x + d.x * away, p.y + d.y * away, z + crest * rise(t))
  }

  const position: number[] = []
  const normal: number[] = []
  const uv: number[] = []
  const index: number[] = []
  const p = new THREE.Vector3()
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const across = new THREE.Vector3()
  for (let r = 0; r <= ROWS; r++) {
    const t = r / ROWS
    for (let c = 0; c <= n; c++) {
      const i = c % n
      at(i, t, p)
      position.push(p.x, p.y, p.z)
      uv.push(top.lengths[c], reach[i] * (1 - t))
      const e = 1e-3
      at(i, Math.min(1, t + e), a).sub(at(i, Math.max(0, t - e), b))
      across.copy(a)
      at((i + 1) % n, t, a).sub(at((i + n - 1) % n, t, b))
      // Up the slope is inwards, so this order points out of the glass.
      p.crossVectors(a, across).normalize()
      normal.push(p.x, p.y, p.z)
      if (r < ROWS && c < n) {
        const k = r * (n + 1) + c
        index.push(k, k + 1, k + n + 2, k, k + n + 2, k + n + 1)
      }
    }
  }
  const slope = new THREE.BufferGeometry()
  slope.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  slope.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  slope.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  slope.setIndex(index)

  const height = z + spec.rise
  return {
    slope,
    top: (wells: Outline[]) => fill(inset(top, RIM), height, 1, wells),
    edge: loft(top, arc(RIM, height - RIM, RIM, 90, 12, 5)),
    foot: polygon(top.points.map((q, i) => q.clone().addScaledVector(top.normals[i], reach[i]))),
  }
}
