import * as THREE from 'three'
import { arc, circle, facet, fill, loft } from '../kit/geometry'
import { Sheet } from '../kit/surface'
import { Parts, smooth } from './parts'
import type { CrownSpec } from './specs'

export type CrownSlot = 'crown' | 'accent'

/** Radius of the knurled wheel at an angle, with real grooves so light rakes across every tooth. */
function wheel({ r, teeth }: CrownSpec): { angle: number; radius: number }[] {
  const pitch = (Math.PI * 2) / teeth.count
  const out: { angle: number; radius: number }[] = []
  const scoop = teeth.shape === 'scoop'
  // Flutes leave soft lands between them, slots leave square ones.
  const soft = scoop ? 0.16 : 0.02
  const cut = (g: number) => soft + (teeth.depth - soft) * (scoop ? (1 - g * g) ** 0.6 : (1 - g ** 8) ** 0.5)
  // Samples sit where the groove bends: its two shoulders and its floor.
  const inside = scoop ? 12 : 7
  for (let t = 0; t < teeth.count; t++) {
    for (let i = 0; i <= inside; i++) {
      const g = -Math.cos((i / inside) * Math.PI)
      out.push({ angle: (t + (g * teeth.groove) / 2) * pitch, radius: r - cut(g) })
    }
    for (const f of [0.08, 0.24, 0.5, 0.76, 0.92]) {
      const angle = (t + teeth.groove / 2 + (1 - teeth.groove) * f) * pitch
      out.push({ angle, radius: r - soft * Math.abs(2 * f - 1) ** 2.5 })
    }
  }
  return out
}

/** Crown with its face at z = 0, pointing to +Z. */
export function buildCrown(spec: CrownSpec): Parts<CrownSlot> {
  const parts = new Parts<CrownSlot>()
  const { r, disc, ring, cap = 0 } = spec
  const depth = spec.depth + cap
  const face = ring?.outer ?? disc + 0.06

  // The edges are turned on a lathe, so they round the lands and leave the
  // grooves alone.
  const teeth = wheel(spec)
  const edge = Math.min(0.3, spec.teeth.depth * 0.8)
  const sheet = new Sheet()
  const p = new THREE.Vector3()
  const n = new THREE.Vector3()
  const count = teeth.length
  const normals = teeth.map((_, i) => {
    const a = teeth[(i + count - 1) % count]
    const b = teeth[(i + 1) % count]
    const dx = Math.cos(b.angle) * b.radius - Math.cos(a.angle) * a.radius
    const dy = Math.sin(b.angle) * b.radius - Math.sin(a.angle) * a.radius
    return new THREE.Vector3(dy, -dx, 0).normalize()
  })
  const rows = [
    ...arc(edge, -cap - edge, edge, 90, 0, 5),
    ...arc(edge, -depth + edge, edge, 0, -90, 3),
    { inset: r / 2, z: -depth, nx: 0, nz: -1 },
  ]
  let above: number[] | null = null
  let v = 0
  rows.forEach((row, k) => {
    if (k > 0) v += Math.hypot(row.inset - rows[k - 1].inset, row.z - rows[k - 1].z)
    const line = Array.from({ length: count + 1 }, (_, i) => {
      const t = teeth[i % count]
      const limit = r - row.inset
      const turned = t.radius > limit - 1e-6
      const radius = Math.min(t.radius, limit)
      const c = Math.cos(t.angle)
      const s = Math.sin(t.angle)
      p.set(c * radius, s * radius, row.z)
      const flat = row.inset > spec.teeth.depth || t.radius > r - spec.teeth.depth * 0.3
      if (turned && flat) n.set(c * row.nx, s * row.nx, row.nz)
      else n.copy(normals[i % count])
      const groove = THREE.MathUtils.smoothstep(r - t.radius, spec.teeth.depth * 0.2, spec.teeth.depth)
      return sheet.vertex(p, n, (i === count ? Math.PI * 2 + teeth[0].angle : t.angle) * r, v, 1 - 0.6 * groove)
    })
    if (above) for (let i = 0; i < count; i++) sheet.quad(above[i], above[i + 1], line[i], line[i + 1])
    above = line
  })

  // Flat land between the teeth and the round inlay.
  n.set(0, 0, 1)
  const land = (radius: (t: { radius: number }) => number) =>
    teeth.map((t) => {
      p.set(Math.cos(t.angle) * radius(t), Math.sin(t.angle) * radius(t), -cap)
      return sheet.vertex(p, n, p.x, p.y)
    })
  const outer = land((t) => Math.min(t.radius, r - edge))
  const inner = land(() => face)
  for (let i = 0; i < count; i++) sheet.quad(inner[i], inner[(i + 1) % count], outer[i], outer[(i + 1) % count])
  parts.add('crown', sheet)
  // The stem closes the view between the wheel and the case.
  parts.add('crown', loft(circle(r * 0.72, 48), facet(0, -depth, 0, -depth - 1)), 0.15)

  parts.add('crown', loft(circle(face, 96), facet(0, -cap - 0.22, 0, -cap)), 0.3)
  parts.add('crown', fill(circle(face, 48), -cap - 0.25), 0.02)
  if (ring) {
    const width = ring.outer - ring.inner
    const bead = smooth([
      [width - 0.04, -0.09],
      [width * 0.5, -0.04],
      [0.05, -0.06],
      [0, -0.12],
      [0, -0.3],
    ])
    parts.add(ring.accent ? 'accent' : 'crown', loft(circle(ring.outer - 0.04, 96), bead))
  }
  const button = cap
    ? smooth([
        [disc, 0],
        [disc * 0.8, -0.012],
        [disc * 0.6, -0.05],
        [disc * 0.4, -0.115],
        [disc * 0.22, -0.2],
        [0.32, -0.28],
        [0.12, -0.38],
        [0.02, -0.52],
        [0, -0.7],
        [0, -cap - 0.3],
      ])
    : smooth([
        [disc, 0],
        [disc * 0.7, -0.006],
        [disc * 0.4, -0.022],
        [disc * 0.18, -0.04],
        [0.12, -0.055],
        [0.03, -0.09],
        [0, -0.16],
        [0, -0.3],
      ])
  parts.add('crown', loft(circle(disc, 96), button))
  return parts
}
