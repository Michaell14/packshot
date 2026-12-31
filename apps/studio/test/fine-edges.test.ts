import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { plate, roundedRect } from '@/engine/devices/kit/geometry'
import { measureEdges } from '@/engine/lighting/measure-edges'

const RADIUS = 0.004

/** Radius and furthest radius of every vertex that belongs to an edge. */
function edgesOf(geometry: THREE.BufferGeometry): [number, number][] {
  measureEdges(new THREE.Group().add(new THREE.Mesh(geometry, new THREE.MeshPhysicalMaterial())))
  const sizes = geometry.getAttribute('edgeSize')
  if (!sizes) return []
  return Array.from({ length: sizes.count }, (_, i): [number, number] => [sizes.getX(i), sizes.getY(i)]).filter(([r]) => r > 0)
}

describe('measureEdges', () => {
  it('finds the radius of a rounded plate and leaves room to grow', () => {
    const edges = edgesOf(plate(roundedRect(1, 0.6, 0.1), 0.08, RADIUS))
    expect(edges.length).toBeGreaterThan(0)
    for (const [radius, most] of edges) {
      expect(radius).toBeCloseTo(RADIUS, 3)
      expect(most).toBeGreaterThan(radius)
      // The edges on both sides of the wall share it.
      expect(most).toBeLessThan(0.04)
    }
  })

  it('does not grow edges that have no face between them', () => {
    expect(edgesOf(plate(roundedRect(1, 0.6, 0.1), 2 * RADIUS, RADIUS))).toEqual([])
  })

  it('leaves sharp corners alone', () => {
    expect(edgesOf(new THREE.BoxGeometry(1, 0.6, 0.08))).toEqual([])
  })
})
