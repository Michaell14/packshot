import * as THREE from 'three'
import { type Outline, arc, fill, inset, loft, merge, polygon, roundedRect } from '../kit/geometry'
import type { HalfContext } from './half'
import type { SpineSpec } from './specs'

/**
 * The spine that appears on the outside as the phone closes. It stays put
 * while the halves swing around it. Local frame: outside face at z = 0, facing
 * -Z. `support` belongs at the height of the fold line.
 */
export function buildHinge({ spec, kit, assembly }: HalfContext) {
  const group = new THREE.Group()
  group.name = 'hinge'
  const { spine, setback } = spec.hinge
  const inside = setback + 0.5
  assembly.add(bar(spine, inside), (f) => kit.metal(f.spine), group)
  // Support under the fold line. It rides up and down with the display and is
  // wide enough to fill the wedge between the halves when they stand half open,
  // yet short enough to stay behind the rounded ends of the spine when closed.
  const support = new THREE.Group()
  const dark = kit.custom('fold-support', () => {
    const m = new THREE.MeshPhysicalMaterial({ color: '#1d1e20', metalness: 1, roughness: 0.45 })
    // Too close under the display for the depth of a wide shot, like its border.
    return Object.assign(m, { polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 40 })
  })
  const blade = assembly.add(slab(3.8, spine.length - 1.4, 1.8).translate(0, 0, -0.16), dark, support)
  // Keeps the bright inside of the spine from showing past the ends of the support.
  const lid = assembly.add(fill(roundedRect(spine.width, spine.length, 0.4, 0, 2), inside + 0.02), dark, group)
  blade.castShadow = lid.castShadow = false
  group.add(support)
  return { group, support }
}

/**
 * Face and ends of a bar below z = 0. The halves always hide its long sides,
 * and those would do harm: a tall wall right below the display, seen almost
 * edge-on, shows through it as a thin line.
 */
function slab(width: number, length: number, depth: number): THREE.BufferGeometry {
  const end = (side: number) =>
    new THREE.PlaneGeometry(width, depth).rotateX((-side * Math.PI) / 2).translate(0, (side * length) / 2, -depth / 2)
  return merge([new THREE.PlaneGeometry(width, length), end(1), end(-1)])
}

/** Cross-section with the outside at y = 0 and a flat inside at `top`. */
function section({ width, inset: reach, depth, power }: SpineSpec, top: number): Outline {
  const side = Array.from({ length: 17 }, (_, i) => {
    const a = (i / 16) * (Math.PI / 2)
    return new THREE.Vector2(
      width / 2 - reach * (1 - Math.cos(a) ** (2 / power)),
      depth * (1 - Math.sin(a) ** (2 / power)),
    )
  })
  const right = side.reverse().filter((p, i) => i || p.x > 1e-4)
  const left = right.map((p) => new THREE.Vector2(-p.x, p.y)).reverse()
  return polygon([...left, ...right, new THREE.Vector2(width / 2, top), new THREE.Vector2(-width / 2, top)])
}

/** One bar per segment. Their softened ends meet in a groove, the outer two are rounder. */
function bar(spine: SpineSpec, top: number): THREE.BufferGeometry {
  const outline = section(spine, top)
  const end = spine.length / 2
  const stops = [-end, ...spine.joints, end]
  const soft = (at: number) => (Math.abs(at) === end ? 0.5 : 0.14)
  const parts = stops.slice(1).map((to, i) => {
    const from = stops[i]
    const [a, b] = [soft(from), soft(to)]
    return merge([
      fill(inset(outline, b), to, 1),
      loft(outline, [...arc(b, to - b, b, 90, 0, 6), ...arc(a, from + a, a, 0, -90, 6)]),
      fill(inset(outline, a), from, -1),
    ])
  })
  // Modelled lying down: turn the cross-section's height into depth and its extrusion into length.
  return merge(parts).rotateX(Math.PI / 2)
}
