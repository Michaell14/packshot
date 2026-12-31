import type * as THREE from 'three'
import { type Outline, type ProfilePoint, arc, facet, inset, loft, merge, screenSurface } from '../kit/geometry'
import type { Light } from './parts'
import { CRYSTAL_GAP, type CaseShape } from './shape'

/**
 * The screen reaches this far past the lit area. Refraction moves the edge of
 * the picture with the viewer, so the glass above the border must be able to
 * show it (see panel.ts).
 */
const OVERLAP = 1.3

/** Seam between crystal and metal, plus the raised rim where there is one. Local z, inside to outside. */
export function frontEdge(shape: CaseShape): { profile: ProfilePoint[]; from: number; light: Light } {
  const f = shape.spec.front
  if (f.kind === 'rim') {
    const inner = f.reach + f.rim
    const deep = shape.z(0.5)
    return {
      from: 0.12,
      profile: [
        ...facet(inner, shape.z(0.7), inner, shape.z(0.07)),
        ...arc(inner - 0.07, shape.z(0.07), 0.07, 180, 90, 4),
        ...arc(f.reach + 0.12, shape.z(0.12), 0.12, 90, 0, 5),
      ],
      light: (_x, _y, z) => (z < deep ? 0.04 : 1),
    }
  }
  const from = f.seam + 0.07
  const d = shape.insetAt(from)
  const deep = shape.z(from + 0.1)
  return {
    from,
    profile: facet(d + 0.3, shape.z(from + 0.12), d, shape.z(from)),
    // Light fades out in the gap next to the crystal.
    light: (_x, _y, z) => (z < deep ? 0.04 : 0.35),
  }
}

/** Glass around the screen up to the seam, and the dark gap that follows it. */
export function crystalBorder(shape: CaseShape): { glass: ProfilePoint[]; gap: ProfilePoint[] } {
  const { front, active } = shape.spec
  const from = active.inset - OVERLAP
  if (front.kind === 'rim') {
    const edge = front.reach + front.rim + CRYSTAL_GAP
    const z = shape.z(front.recess)
    return {
      glass: [...facet(from, z, edge + 0.12, z), ...arc(edge + 0.12, z - 0.12, 0.12, 90, 0, 4)],
      gap: [...facet(edge, z - 0.12, edge, z - 0.4), ...facet(edge, z - 0.4, edge - 0.3, z - 0.4)],
    }
  }
  const edge = front.kind === 'wrap' ? shape.insetAt(front.seam) : CRYSTAL_GAP
  // A dome turns vertical at its edge, so its rows crowd there.
  const glass = crystalRows(shape, from, edge, 14, front.kind === 'dome' ? 3 : 1.6)
  const { z } = glass[glass.length - 1]
  return { glass, gap: facet(edge, z, edge, z - 0.4) }
}

function crystalRows(shape: CaseShape, from: number, to: number, count: number, crowd = 1): ProfilePoint[] {
  return Array.from({ length: count + 1 }, (_, i) => {
    const d = to + (from - to) * (1 - i / count) ** crowd
    const { depth, slope } = shape.crystalAt(d)
    const len = Math.hypot(slope, 1)
    return { inset: d, z: shape.z(depth), nx: slope / len, nz: 1 / len }
  })
}

/**
 * Screen that follows the crystal, from its flat middle out to the overlap
 * with the border. Takes the outline of the case, so no light leaks through
 * the joint.
 */
export function screenGeometry(shape: CaseShape, outline: Outline): THREE.BufferGeometry {
  const { active, front, halfW } = shape.spec
  const to = active.inset - OVERLAP
  const flat = front.kind === 'rim' ? to : front.kind === 'wrap' ? front.roll.reach : halfW - 3
  const z = shape.z(shape.crystalAt(flat).depth)
  const core = screenSurface(inset(outline, flat), active.w, active.h, z)
  if (front.kind === 'rim') return core
  const bend = loft(outline, crystalRows(shape, flat, to, front.kind === 'dome' ? 16 : 10))
  const p = bend.getAttribute('position')
  const uv = bend.getAttribute('uv')
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / active.w + 0.5, p.getY(i) / active.h + 0.5)
  return merge([core, bend])
}
