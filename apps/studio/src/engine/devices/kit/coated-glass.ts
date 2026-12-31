import * as THREE from 'three'
import type { MaterialKit } from '../../materials'
import { circle, loft, turned } from './geometry'

/** Cameras, sensors and the coated glass in front of them. Dimensions in millimetres, facing +Z. */

/** Flat disc of tinted bands, from [outer radius, colour] pairs. Reads as a sensor behind glass. */
export function bands(stops: [number, string][], z = 0, segments = 48): THREE.BufferGeometry {
  const profile: [number, number][] = []
  const colors: number[] = []
  stops.forEach(([r, hex], i) => {
    const inner = i ? stops[i - 1][0] : 0
    profile.push([inner, z], [r, z])
    const c = new THREE.Color(hex)
    for (let k = 0; k < (segments + 1) * 2; k++) colors.push(c.r, c.g, c.b)
  })
  const g = turned(profile, segments)
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  return g
}

/** Refractive index that reflects as little as glass with an anti-reflective coating, about 1.9 percent. */
export const COATED = 1.32

/** Black printed border around a display. */
export const borderGlass = (kit: MaterialKit) =>
  kit.custom('border-glass', () => new THREE.MeshPhysicalMaterial({ color: '#010102', roughness: 0.05, ior: COATED }))

/** Same gloss as cover glass, coloured by `bands`. */
export const bandGlass = (kit: MaterialKit, ior = 1.52) =>
  kit.custom(`band-glass:${ior}`, () => new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.05, ior }))

/**
 * Clear glass that keeps its full reflection. Ordinary opacity would fade the
 * highlight together with the body, which is what makes most 3D lenses look dull.
 */
export const clearGlass = (kit: MaterialKit, coating = '#ffffff', density = 0.06, ior = 1.52, roughness = 0.02) =>
  kit.custom(`clear-glass:${coating}:${density}:${ior}:${roughness}`, () => {
    const m = new THREE.MeshPhysicalMaterial({
      color: '#000000',
      roughness,
      ior,
      specularColor: coating,
      transparent: true,
      opacity: density,
      depthWrite: false,
    })
    m.blending = THREE.CustomBlending
    m.blendSrc = THREE.OneFactor
    m.blendDst = THREE.OneMinusSrcAlphaFactor
    return m
  })

/** Front element of a lens: near black, with the coloured sheen of an anti-reflective coating. */
export const coatedElement = (kit: MaterialKit, coating = '#7d6bff') =>
  kit.custom(`coated-element:${coating}`, () => {
    const m = new THREE.MeshPhysicalMaterial({ color: '#030305', roughness: 0.03, ior: 2.1, specularColor: coating })
    m.iridescence = 0.6
    m.iridescenceIOR = 1.7
    m.iridescenceThicknessMinimum = m.iridescenceThicknessMaximum = 260
    return m
  })

/** Spherical cap of radius `r` rising by `height` from `z`. A negative height makes a bowl. */
export function dome(r: number, height: number, z: number, segments = 48, rings = 10): THREE.BufferGeometry {
  const sphere = (r * r + height * height) / (2 * Math.abs(height))
  const turn = Math.sign(height)
  const reach = Math.asin(r / sphere)
  return loft(
    circle(r, segments),
    Array.from({ length: rings + 1 }, (_, i) => {
      const a = (i / rings) * reach
      const [sin, cos] = [Math.sin(a), Math.cos(a)]
      return { inset: r - sin * sphere, z: z + height - turn * sphere * (1 - cos), nx: sin * turn, nz: cos }
    }),
  )
}
