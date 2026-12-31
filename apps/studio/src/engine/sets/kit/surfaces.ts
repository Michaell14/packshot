import type * as THREE from 'three'
import { brushedDetail, grainDetail, satinDetail, textures } from './textures'

/** How one material looks when it is not told otherwise. */
export interface Surface {
  /** Files in `public/textures`: colour, then slope (red, green) and roughness (blue). */
  map?: string
  detail?: string | (() => THREE.Texture)
  /**
   * Average linear colour of `map`. Lets a painted surface hit the set colour
   * exactly, and keeps veins and chips whole where scattered patches meet.
   */
  mean?: [number, number, number]
  /** World units covered by one repeat. Wood repeats four times as often across the grain. */
  tile: number
  /** How much the blue channel of the detail also darkens hollows. */
  shade?: number
  /** The blue channel is height, from low to high this many tiles. In raking light the grain throws small shadows. */
  height?: number
  /** Repeats a much smaller copy of the relief this many times as often. */
  fine?: number
  /** Most reads per lookup at a glancing angle. A block has no far end that needs as many as a floor. */
  sharp?: number
  /** Painted surfaces take the set colour. Natural ones keep their own and are only tinted by it. */
  painted: boolean
  /** How far a natural surface follows the set colour, 1 if left out. Nobody has green oak. */
  tint?: number
  /** Linear colour of a natural surface without a map, or a correction to its map. */
  color?: [number, number, number]
  /** Scales the roughness map, or is the roughness itself without one. */
  roughness: number
  /** Strength of the highlights. Broken stone has next to none. */
  specular?: number
  /** Strength of the normal map. */
  relief: number
  /**
   * How repeats are hidden. `scatter` blends randomly shifted and turned
   * patches, `boards` joins boards with their own cut of the grain, `drift`
   * lets one part of a slab run slowly into another, and `plain` leaves
   * regular patterns such as a weave alone.
   */
  tiling: 'scatter' | 'boards' | 'drift' | 'plain'
  /** Part of a drifting slab that lies in the middle, in repeats. Picks a place with a vein where one looks first. */
  from?: [number, number]
  /**
   * How bright the map is where nothing is a vein and where all of it is, and how many times as bright the vein is
   * drawn. More than once lights up the veins of a dark stone, less deepens those of a pale one.
   */
  veins?: [ground: number, vein: number, times: number]
  /** Splits into thin sheets: solid parts get ragged edges. */
  riven?: boolean
  metalness?: number
  /** Stretch of the highlight across brush lines. */
  anisotropy?: number
  sheen?: number
  ior?: number
  /** Reflection of the devices that belongs to the material, whatever the slider says. */
  mirror?: number
  /** How much of a reflection is lost over the height of the devices, as a power of e. */
  fade?: number
  /** 0..1 how much a polished top mirrors the backdrop instead of the rig. */
  gloss?: number
  /** Share of the backdrop that shows through level ground, as if the sheet lay on the same paper. */
  clear?: number
  /** Light that travels inside the material: softer shadows and tinted edges. */
  glow?: number
}

export const SURFACES: Record<string, Surface> = {
  matte: { detail: grainDetail, tile: 0.7, painted: true, roughness: 1, relief: 0.05, tiling: 'plain' },
  plaster: {
    map: 'plaster.webp',
    detail: 'plaster-detail.jpg',
    mean: [0.694, 0.687, 0.665],
    tile: 3.4,
    painted: true,
    roughness: 1.05,
    relief: 0.9,
    tiling: 'scatter',
  },
  concrete: {
    map: 'concrete.webp',
    detail: 'concrete-detail.jpg',
    mean: [0.485, 0.485, 0.468],
    tile: 5,
    painted: true,
    roughness: 0.85,
    relief: 0.9,
    tiling: 'scatter',
  },
  'marble-white': {
    map: 'marble-white.webp',
    tile: 8.5,
    painted: false,
    tint: 0.5,
    roughness: 0.2,
    relief: 0,
    tiling: 'drift',
    gloss: 0.8,
  },
  'marble-dark': {
    map: 'marble-dark.webp',
    tile: 5,
    from: [3.5, 1.1],
    veins: [0.03, 0.2, 2.5],
    painted: false,
    tint: 0.5,
    roughness: 0.18,
    relief: 0,
    tiling: 'drift',
    gloss: 0.85,
  },
  oak: {
    map: 'oak.webp',
    detail: 'oak-detail.jpg',
    tile: 6,
    painted: false,
    tint: 0.12,
    roughness: 0.85,
    relief: 1.4,
    tiling: 'boards',
  },
  walnut: {
    map: 'walnut.webp',
    detail: 'walnut-detail.jpg',
    tile: 10,
    painted: false,
    tint: 0.12,
    roughness: 0.75,
    relief: 1.2,
    tiling: 'boards',
  },
  slate: {
    map: 'slate.webp',
    detail: 'slate-detail.jpg',
    tile: 4.5,
    painted: false,
    roughness: 0.95,
    relief: 0.5,
    tiling: 'scatter',
    riven: true,
  },
  aluminium: {
    detail: brushedDetail,
    tile: 2.2,
    painted: false,
    color: [0.78, 0.785, 0.79],
    roughness: 0.62,
    relief: 0.16,
    tiling: 'plain',
    metalness: 1,
    anisotropy: 0.75,
  },
  terrazzo: {
    map: 'terrazzo.webp',
    mean: [0.706, 0.671, 0.634],
    tile: 6,
    painted: false,
    roughness: 0.22,
    relief: 0,
    tiling: 'scatter',
    gloss: 0.7,
  },
  linen: {
    map: 'linen.webp',
    detail: 'linen-detail.jpg',
    mean: [0.55, 0.55, 0.55],
    tile: 1.05,
    painted: true,
    roughness: 1.15,
    relief: 0.45,
    tiling: 'plain',
    sheen: 0.35,
  },
  acrylic: {
    detail: grainDetail,
    tile: 0.9,
    painted: false,
    color: [0.006, 0.006, 0.007],
    roughness: 0.07,
    relief: 0.002,
    tiling: 'plain',
    mirror: 0.55,
    gloss: 1,
    clear: 0.72,
  },
  glass: {
    detail: grainDetail,
    tile: 0.35,
    painted: false,
    color: [0.74, 0.8, 0.785],
    roughness: 0.4,
    relief: 0.06,
    tiling: 'plain',
    mirror: 0.22,
    glow: 0.55,
  },
}

/** Materials that belong to one set and stand in for its default surface. */
export const NATURAL: Record<string, Surface> = {
  rock: {
    map: 'rock.webp',
    detail: 'rock-detail.jpg',
    tile: 2.2,
    fine: 3.1,
    sharp: 6,
    shade: 0.5,
    height: 0.006,
    painted: false,
    tint: 0.5,
    roughness: 1,
    specular: 0.4,
    relief: 1.4,
    tiling: 'plain',
  },
  sand: {
    map: 'sand.webp',
    detail: 'sand-detail.jpg',
    tile: 1.15,
    painted: false,
    tint: 0.2,
    color: [1.12, 0.97, 0.84],
    roughness: 1.1,
    relief: 0.8,
    tiling: 'scatter',
  },
  water: {
    detail: grainDetail,
    tile: 1,
    painted: false,
    color: [0.01, 0.0135, 0.0155],
    roughness: 0.05,
    relief: 0,
    tiling: 'plain',
    mirror: 1,
    gloss: 1,
  },
  polish: {
    detail: grainDetail,
    tile: 1,
    painted: false,
    color: [0.01, 0.01, 0.01],
    roughness: 0.16,
    relief: 0,
    tiling: 'plain',
    mirror: 0.36,
    fade: 2,
    gloss: 1,
  },
  satin: {
    detail: satinDetail,
    tile: 0.32,
    painted: true,
    shade: 0.5,
    roughness: 0.8,
    relief: 0.35,
    tiling: 'plain',
    anisotropy: 0.7,
    ior: 1.7,
  },
}

const OWN: Record<string, string> = { rock: 'rock', dunes: 'sand', fabric: 'satin' }

/** Natural sets bring their own material and wear it until another surface is picked. */
export const surfaceOn = (set: string, surface: string): string => (surface === 'matte' && OWN[set]) || surface

export const surfaceNamed = (id: string): Surface => SURFACES[id] ?? NATURAL[id] ?? SURFACES.matte

/** Resolves once the files of a surface can be drawn. */
export function loadSurface(id: string): Promise<unknown> {
  const { map, detail, sharp } = surfaceNamed(id)
  return Promise.all([
    map && textures.load(map, true, sharp),
    typeof detail === 'string' && textures.load(detail, false, sharp),
  ])
}
