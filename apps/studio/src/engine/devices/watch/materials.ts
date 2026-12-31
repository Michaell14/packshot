import * as THREE from 'three'
import type { MaterialKit } from '../../materials'
import { OXIDE, deepened } from '../kit/finishes'
import { type Pattern, blastNormals, clothColor, clothNormals, rubberNormals } from './textures'

export interface MetalLook {
  color: string
  /** Blasted and satin titanium, matte anodised aluminium, mirror polish, or black gloss. */
  surface: 'blasted' | 'satin' | 'anodised' | 'polished' | 'gloss'
}

const SURFACES: Record<MetalLook['surface'], { roughness: number; grain: number; coat?: number }> = {
  blasted: { roughness: 0.31, grain: 0.17 },
  satin: { roughness: 0.26, grain: 0.13 },
  anodised: { roughness: 0.27, grain: 0.14 },
  polished: { roughness: 0.07, grain: 0 },
  gloss: { roughness: 0.14, grain: 0, coat: 0.7 },
}

/** All watch geometry carries occlusion as vertex colour, so its materials multiply it in. */
export const caseMetal = (kit: MaterialKit, look: MetalLook, knurled = false) =>
  kit.custom(`watch-metal:${look.color}:${look.surface}:${knurled}`, () => {
    const s = SURFACES[look.surface]
    const m = new THREE.MeshPhysicalMaterial({
      color: look.color,
      vertexColors: true,
      metalness: 1,
      roughness: s.roughness,
      clearcoat: s.coat ?? 0,
      clearcoatRoughness: 0.05,
    })
    if (knurled) m.defines = { ...m.defines, KNURLED: '' }
    if (!s.grain) return m
    m.normalMap = blastNormals()
    m.normalScale.setScalar(s.grain)
    m.defines = { ...m.defines, SWELLING: '' }
    m.setValues(OXIDE)
    return deepened(m)
  })

/** Moulded inlays and anodised accents. */
export const inlay = (kit: MaterialKit, color: string, roughness = 0.5, metalness = 0) =>
  kit.custom(
    `watch-inlay:${color}:${roughness}:${metalness}`,
    () => new THREE.MeshPhysicalMaterial({ color, vertexColors: true, roughness, metalness }),
  )

/** Black border of the crystal and the sensor glass. Matches the reflections of `kit.screen()`. */
export const crystal = (kit: MaterialKit, color = '#020203') =>
  kit.custom(
    `watch-crystal:${color}`,
    () => new THREE.MeshPhysicalMaterial({ color, vertexColors: true, roughness: 0.05, ior: 1.5 }),
  )

/** Turned face of a pin. Grooves run around it, which draws the bright bow tie across. */
export const spun = (kit: MaterialKit, color: string) =>
  kit.custom(
    `watch-spun:${color}`,
    () =>
      new THREE.MeshPhysicalMaterial({
        color,
        vertexColors: true,
        metalness: 1,
        roughness: 0.3,
        anisotropy: 0.85,
        anisotropyRotation: Math.PI / 2,
      }),
  )

/** Fluoroelastomer: dense and silky, with a soft highlight that follows its shape and a little bloom at grazing angles. */
export const elastomer = (kit: MaterialKit, color: string) =>
  kit.custom(`watch-elastomer:${color}`, () => {
    // A black band stays black; only the pigment of light ones scatters back.
    const pigment = Math.min(1, new THREE.Color(color).getHSL({ h: 0, s: 0, l: 0 }).l * 2)
    const m = new THREE.MeshPhysicalMaterial({
      color,
      vertexColors: true,
      roughness: 0.45,
      specularIntensity: 0.6,
      sheen: 0.16,
      sheenRoughness: 0.5,
      sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.35 * pigment),
    })
    m.normalMap = rubberNormals()
    m.normalScale.setScalar(0.14)
    return m
  })

/** Woven nylon. The first yarn is the ground, the others belong to the pattern. */
export const cloth = (kit: MaterialKit, pattern: Pattern, yarns: string[]) =>
  kit.custom(`watch-cloth:${pattern}:${yarns}`, () => {
    const m = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.78,
      specularIntensity: 0.5,
      sheen: 0.45,
      sheenRoughness: 0.4,
      sheenColor: new THREE.Color(yarns[0]).lerp(new THREE.Color('#ffffff'), 0.25),
    })
    m.map = clothColor(pattern, yarns)
    m.normalMap = clothNormals(pattern)
    return m
  })
