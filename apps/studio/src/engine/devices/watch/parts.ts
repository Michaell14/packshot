import * as THREE from 'three'
import { loft, merge, mesh, type Outline, type ProfilePoint } from '../kit/geometry'
import { Sheet } from '../kit/surface'

/** Light reaching a vertex, 0..1. Stands in for the occlusion that image-based light ignores. */
export type Light = number | ((x: number, y: number, z: number) => number)

/** Gathers geometry by material so a whole case or strap ends up as a handful of meshes. */
export class Parts<S extends string> {
  private lists = new Map<S, THREE.BufferGeometry[]>()

  add(slot: S, part: THREE.BufferGeometry | Sheet, light: Light = 1): this {
    if (part instanceof Sheet && part.empty) return this
    const g = part instanceof Sheet ? part.geometry() : part
    if (!g.hasAttribute('color')) {
      const p = g.getAttribute('position')
      const c = new Float32Array(p.count * 3)
      for (let i = 0; i < p.count; i++) {
        c.fill(typeof light === 'number' ? light : light(p.getX(i), p.getY(i), p.getZ(i)), i * 3, i * 3 + 3)
      }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3))
    }
    const list = this.lists.get(slot)
    if (list) list.push(g)
    else this.lists.set(slot, [g])
    return this
  }

  build(material: (slot: S) => THREE.Material): Map<S, THREE.Mesh> {
    const out = new Map<S, THREE.Mesh>()
    for (const [slot, list] of this.lists) out.set(slot, mesh(merge(list), material(slot)))
    return out
  }
}

/** Profile through [inset, z] pairs with normals from the neighbouring points. Runs from the front to the back. */
export function smooth(points: [inset: number, z: number][]): ProfilePoint[] {
  return points.map(([inset, z], i) => {
    const a = points[Math.max(0, i - 1)]
    const b = points[Math.min(points.length - 1, i + 1)]
    const di = b[0] - a[0]
    const dz = b[1] - a[1]
    const len = Math.hypot(di, dz) || 1
    return { inset, z, nx: -dz / len, nz: -di / len }
  })
}

/** Flat black patch a hair above a surface: a hole or gap too small to cut. */
export const darkInset = (r: number): (ProfilePoint & { light: number })[] =>
  [r, 0].map((inset) => ({ inset, z: 0.01, nx: 0, nz: 1, light: 0.02 }))

/** Tube around a flat outline, for rings, wires and buckles. `flat` below 1 squashes it along z. */
export function wire(outline: Outline, r: number, flat = 1, segments = 14): THREE.BufferGeometry {
  const profile: ProfilePoint[] = []
  for (let i = 0; i <= segments; i++) {
    const a = Math.PI / 2 - (i / segments) * Math.PI * 2
    const c = Math.cos(a)
    const s = Math.sin(a)
    const len = Math.hypot(c * flat, s)
    profile.push({ inset: -c * r, z: s * r * flat, nx: (c * flat) / len, nz: s / len })
  }
  return loft(outline, profile)
}
