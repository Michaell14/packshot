import * as THREE from 'three'
import type { MaterialKit } from '../../materials'
import { COATED } from '../kit/coated-glass'
import { type Row, type Station, ridgeRows, straight, sweep } from './frame'
import type { FoldableSpec } from './specs'

/** The soft raised border of the inner display, which keeps the two sides apart when closed. */

export const softRim = (kit: MaterialKit) => kit.plastic({ color: '#1f2022', roughness: 0.55 })

/** Black print between the picture and the soft border. It bends with the display. */
export const displayBorder = (kit: MaterialKit, roughness: number) =>
  kit.custom(
    `display-border:${roughness}`,
    () =>
      new THREE.MeshPhysicalMaterial({
        color: '#030303',
        roughness,
        ior: COATED,
        side: THREE.DoubleSide,
        // It lies a few hundredths of a millimetre under the display. In a wide shot depth is not that fine.
        polygonOffset: true,
        polygonOffsetFactor: 4,
        polygonOffsetUnits: 40,
      }),
  )

/** Cross-section, relative to the middle of the half. */
export function rimRows(s: FoldableSpec, lower = 0): Row[] {
  const foot = s.inner.z - 0.1
  return ridgeRows(s.rim.to - s.rim.from, s.rim.top - lower, { r: 0.16, foot }, { r: 0.4, foot: foot - 0.3 })
}

/** Flexible pieces that carry the border across the fold, with a shallow step at either end. */
export function rimCaps(s: FoldableSpec): THREE.BufferGeometry[] {
  const y = s.span / 2 - s.rim.from
  const inward = s.rim.to - s.rim.from
  const run = (from: number, to: number, top: boolean): Station[] =>
    top
      ? straight(new THREE.Vector2(to, y), new THREE.Vector2(from, y), new THREE.Vector2(0, -inward), 16)
      : straight(new THREE.Vector2(from, -y), new THREE.Vector2(to, -y), new THREE.Vector2(0, inward), 16)
  const { free } = s.hinge
  const step = free * 0.82
  const parts = [true, false].flatMap((top) => [
    sweep(run(-step, step, top), rimRows(s, 0.05)),
    sweep(run(-free, -step, top), rimRows(s, 0.17)),
    sweep(run(step, free, top), rimRows(s, 0.17)),
  ])
  // Heights are measured from the display, which is what bends.
  return parts.map((g) => g.translate(0, 0, -s.inner.z))
}
