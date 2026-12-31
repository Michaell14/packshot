import * as THREE from 'three'

/**
 * No sheet of metal is truly flat. A bow far too small to see in the outline
 * still turns the reflection by some degrees from edge to edge, which is why a
 * photographed lid runs from light to dark and a perfect plane shows one tone.
 *
 * Only normals move. They change evenly across the sheet, so triangles of any
 * shape show the same smooth gradient, and edges follow the face they meet.
 *
 * `reach` is the distance from the origin at which the sheet leans by
 * `degrees`. Faces look along Z, and side walls stay as they are.
 */
export function bulge(g: THREE.BufferGeometry, reach: number, degrees: number): THREE.BufferGeometry {
  const slope = Math.tan(THREE.MathUtils.degToRad(degrees)) / reach
  const p = g.getAttribute('position')
  const n = g.getAttribute('normal')
  for (let i = 0; i < n.count; i++) {
    const k = slope * Math.abs(n.getZ(i))
    n.setXY(i, n.getX(i) + p.getX(i) * k, n.getY(i) + p.getY(i) * k)
  }
  return g
}
