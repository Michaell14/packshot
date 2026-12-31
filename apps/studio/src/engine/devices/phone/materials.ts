import * as THREE from 'three'
import type { MaterialKit } from '../../materials'
import { GRAIN_TILE } from '../kit/assembly'
import { COATED, borderGlass, clearGlass } from '../kit/coated-glass'
import { anodised, etchedGlass } from '../kit/finishes'
import { type Grille, grilleMetal } from '../kit/holes'
import { lensMaterial } from '../kit/lens'
import type { PhoneFinish } from './finishes'
import type { Role } from './parts'

/** How the metal frame is worked. Each one answers light in its own way. */
export type Surface = 'blasted' | 'satin' | 'polished'

const shade = (hex: string, k: number) => `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`

/** Walls of ports and holes. Light dies off within a millimetre, so the metal darkens with depth (V). */
function boreWall(kit: MaterialKit, frame: string) {
  return kit.custom(`phone-bore:${frame}`, () => {
    const m = new THREE.MeshPhysicalMaterial({ color: shade(frame, 0.08), metalness: 1, roughness: 0.45 })
    m.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vDepth;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDepth = uv.y;')
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vDepth;')
        .replace('#include <color_fragment>', `diffuseColor.rgb *= exp(vDepth * ${(-GRAIN_TILE / 0.6).toFixed(1)});`)
    }
    m.customProgramCacheKey = () => 'phone-bore'
    return m
  })
}

const DECK_ROUGHNESS = 0.16
const BACK_ROUGHNESS = 0.4

/** Sweep between a glossy deck and the etched back, which are one piece of glass. V runs from top to foot. */
function fadingGlass(kit: MaterialKit, deck: string, back: string) {
  return kit.custom(`phone-skirt:${deck}:${back}`, () => {
    const m = new THREE.MeshPhysicalMaterial({ color: deck, roughness: DECK_ROUGHNESS, ior: 1.4 })
    const foot = { value: new THREE.Color(back) }
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uFoot = foot
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vFoot;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFoot = uv.y;')
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vFoot;\nuniform vec3 uFoot;')
        .replace(
          '#include <color_fragment>',
          'float fade = smoothstep(0.25, 1.0, vFoot);\ndiffuseColor.rgb = mix(diffuseColor.rgb, uFoot, fade);',
        )
        .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix(roughness, ${BACK_ROUGHNESS}, fade);`)
    }
    m.customProgramCacheKey = () => 'phone-skirt'
    return m
  })
}

/** Woven steel behind speaker and microphone openings, in millimetres. */
export const MESH: Grille = { columns: 400, rows: 400, pitch: [0.3, 0.26], diameter: 0.19 }

/** Resolves every role of a phone to a material for one finish. */
export function phoneMaterial(kit: MaterialKit, role: Role, finish: PhoneFinish, surface: Surface): THREE.Material {
  const metal = (color: string) => {
    if (surface === 'blasted') return anodised(kit, color, 0.32, 0.22)
    if (surface === 'satin') return anodised(kit, color, 0.27, 0.16)
    return kit.metal({ color, roughness: 0.09 })
  }
  switch (role) {
    case 'frame':
    case 'stylus':
      return metal(finish.frame)
    case 'button':
      return kit.metal({ color: finish.frame, roughness: surface === 'polished' ? 0.12 : 0.24 })
    case 'trim':
      return finish.trim || surface === 'polished'
        ? kit.metal({ color: finish.trim ?? finish.frame, roughness: 0.12 })
        : anodised(kit, finish.frame, 0.2, 0.1)
    case 'key':
      return kit.metal({ color: shade(finish.frame, 0.8), roughness: 0.2 })
    case 'band':
      return kit.plastic({ color: finish.band, roughness: 0.42 })
    case 'bore':
      return boreWall(kit, finish.frame)
    case 'back':
      return etchedGlass(kit, finish.back, BACK_ROUGHNESS)
    case 'deck':
      return etchedGlass(kit, finish.deck ?? finish.back, DECK_ROUGHNESS)
    case 'skirt':
      return fadingGlass(kit, finish.deck ?? finish.back, finish.back)
    case 'bezel':
      return borderGlass(kit)
    case 'sensor':
      return kit.glass({ color: '#050506', roughness: 0.1, envMapIntensity: 0.5 })
    case 'thermal':
      return kit.glass({ color: '#4a4c52', roughness: 0.14 })
    case 'gasket':
      return kit.glass({ color: '#050506', roughness: 0.6, envMapIntensity: 0.12 })
    case 'fabric':
      return kit.plastic({ color: '#0a0a0b', roughness: 0.95 })
    case 'mesh':
      return grilleMetal(kit, MESH, { color: shade(finish.frame, 0.7), roughness: 0.36, grain: 0.05 })
    case 'lens':
      return lensMaterial(kit)
    case 'cover':
      return clearGlass(kit, '#ffffff', 0.02, COATED)
    case 'flash':
      return kit.plastic({ color: '#e9e7e2', roughness: 0.3 })
    case 'diode':
      return kit.plastic({ color: '#ead9a4', roughness: 0.5 })
    case 'steel':
      return kit.metal({ color: shade(finish.frame, 0.7), roughness: 0.22 })
    case 'contact':
      return kit.metal({ color: '#d9b36a', roughness: 0.3 })
    case 'void':
      return kit.void()
  }
}
