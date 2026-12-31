import type { GlassOptions, MetalOptions, PlasticOptions } from '../../materials'
import { type Optics, ultraWide, wide } from '../kit/lens'
import type { Flutes } from './flutes'
import type { Edge } from './frame'

/**
 * Foldables as data. Everything is in millimetres.
 *
 * The fold frame is the device lying open with its inner display towards +Z.
 * `x` is the distance from the hinge towards the free edge of either half and
 * `along` runs parallel to the hinge. On a book that is up, on a flip phone it
 * points to the right. The `base` half opens towards +x (right on a book, down
 * on a flip phone) and the `cover` half carries the outer display.
 */

export type HalfName = 'base' | 'cover'

/** A spot on the frame: `free` is the edge opposite the hinge, `head` and `foot` are its two neighbours. */
export interface EdgeSpot {
  half: HalfName
  edge: 'free' | 'head' | 'foot'
  /** Along the hinge for `free`, distance from the hinge otherwise. */
  at: number
  /** Height above the middle of the half, positive towards the inner display. */
  z?: number
}

export interface LensSpec {
  half: HalfName
  x: number
  along: number
  /** Outer diameter of the metal ring, diameter of its inner edge and of the glass set into it. */
  ring: number
  bore: number
  glass: number
  /** Height above the surface it stands on. */
  height: number
  optics: Optics
}

export interface FinishSpec {
  id: string
  frame: MetalOptions
  spine: MetalOptions
  band: PlasticOptions
  /** Rear panel of the base, and the band below a cover display. */
  back: string
  /** Fluted panels are metal instead. */
  shell?: string
  /** Raised camera area and touch-sensitive keys. */
  gloss: GlassOptions
  ring: MetalOptions
}

/** Outside of the hinge: a bar whose cross-section curves in by `inset` over `depth` on either side. */
export interface SpineSpec {
  width: number
  length: number
  inset: number
  depth: number
  /** Superellipse exponent of that curve. */
  power: number
  /** Positions along the hinge where one segment meets the next. */
  joints: number[]
}

export interface FoldableSpec {
  id: string
  axis: 'book' | 'flip'
  /** Hinge to free edge, and length along the hinge. */
  reach: number
  span: number
  /** Half of the gap between the halves when flat. */
  seam: number
  corner: number
  hingeCorner: number
  smoothing: number
  /** Edge towards the back: how far the curve reaches in, and where the glass begins (0 outside, 1 flat). */
  back: Edge & { inset: number; hingeInset: number; glass: number }
  /** Edge towards the inner display: a narrow metal lip. */
  lip: Edge & { inset: number }
  /** Soft raised border that keeps the display halves apart when closed. */
  rim: { from: number; to: number; top: number }
  inner: {
    /** Active area across the fold and along the hinge. */
    across: number
    along: number
    corner: number
    /** Height of the display above the middle of the half. */
    z: number
    roughness: number
    /** Peak normal tilt of the crease. */
    crease: number
    camera: { x: number; along: number; diameter: number; hidden?: boolean }
  }
  cover: {
    across: number
    along: number
    /** Distance of the active area's centre from the hinge. */
    x: number
    corner: number
    hingeCorner: number
    /** Distance from the hinge where the glass ends and a band of the rear panel takes over. */
    chin?: number
    camera?: { x: number; along: number; diameter: number }
    earpiece?: { x: number; length: number }
  }
  /** Relief of the rear panel on the base half. */
  flutes?: Flutes
  hinge: {
    /** Display length on each side of the fold line that is free to bend. */
    free: number
    /** Half the distance between the rims when closed. */
    gap: number
    /** Depth of the spine below the backs when flat, and how far it stands out when closed. */
    sink: number
    setback: number
    spine: SpineSpec
  }
  bands: { width: number; at: EdgeSpot[] }
  buttons: (EdgeSpot & { length: number; width: number; proud: number; glass?: boolean })[]
  /** Drilled holes. `mesh` puts a fine steel gauze behind them. */
  holes: { diameter: number; mesh?: boolean; at: EdgeSpot[] }[]
  screws: { diameter: number; at: EdgeSpot[] }
  usb: EdgeSpot & { length: number; width: number }
  deck?: { half: HalfName; x: number; along: number; across: number; height: number; rise: number; flare: number }
  lenses: LensSpec[]
  flash: { half: HalfName; x: number; along: number; diameter: number }
  microphone?: { half: HalfName; x: number; along: number; length: number; width: number }
  finishes: FinishSpec[]
}

const row = (half: HalfName, edge: EdgeSpot['edge'], z: number, ...at: number[]): EdgeSpot[] =>
  at.map((x) => ({ half, edge, at: x, z }))

const mirrored = (edge: EdgeSpot['edge'], ...at: number[]): EdgeSpot[] => [
  ...row('base', edge, 0, ...at),
  ...row('cover', edge, 0, ...at),
]

const duoLens = { half: 'base', along: 43.65, ring: 16.2, bore: 15.26, glass: 14.06, height: 2.08 } as const
const flipLens = { half: 'cover', x: 73.1, ring: 15, bore: 13.9, glass: 12.9, height: 1.5 } as const

export const FOLDABLE_SPECS: FoldableSpec[] = [
  {
    id: 'iphone-duo',
    axis: 'book',
    reach: 82.3,
    span: 117.8,
    seam: 0.1,
    corner: 12.42,
    hingeCorner: 1.2,
    smoothing: 0.8,
    back: { flat: 0, depth: 2.74, power: 3.4, inset: 2.74, hingeInset: 1.7, glass: 0.49 },
    lip: { flat: 0, depth: 2.48, power: 3, inset: 0.9 },
    rim: { from: 0.97, to: 3.04, top: 2.74 },
    inner: {
      across: 157.7,
      along: 110.9,
      corner: 8.96,
      z: 2.46,
      roughness: 0.3,
      crease: 0.02,
      camera: { x: 33.5, along: 48.35, diameter: 4.32, hidden: true },
    },
    cover: {
      across: 77,
      along: 112.1,
      x: 40.91,
      corner: 9.69,
      hingeCorner: 1.35,
      camera: { x: 71.59, along: 48.28, diameter: 6.07 },
      earpiece: { x: 40.86, length: 13.12 },
    },
    hinge: {
      free: 5.6,
      gap: 0.17,
      sink: 1.71,
      setback: 1.8,
      spine: { width: 8.18, length: 115.34, inset: 2.5, depth: 1.8, power: 2.5, joints: [] },
    },
    bands: {
      width: 1.25,
      at: [...mirrored('head', 15.4, 66.8), ...mirrored('foot', 28.56, 53.27), ...mirrored('free', 43.45, -43.45)],
    },
    buttons: [
      { half: 'base', edge: 'head', at: 42.55, z: -0.07, length: 10.88, width: 2.66, proud: 0.45 },
      { half: 'base', edge: 'head', at: 55.93, z: -0.07, length: 10.88, width: 2.66, proud: 0.45 },
      { half: 'base', edge: 'free', at: 16.03, z: -0.07, length: 18.68, width: 3.06, proud: 0.45 },
      { half: 'base', edge: 'free', at: -26.07, z: -0.07, length: 17.1, width: 2.53, proud: 0.075, glass: true },
    ],
    holes: [
      { diameter: 1.53, at: row('base', 'foot', -0.07, 15.98, 18.23, 20.49, 22.74, 59.05, 61.3, 63.56, 65.81) },
      { diameter: 1.3, mesh: true, at: row('cover', 'head', 0.08, 34.26, 36.91, 39.57, 42.22, 44.88, 47.53) },
    ],
    screws: {
      diameter: 1.5,
      at: [...row('base', 'foot', -0.07, 33.55, 48.24), ...row('cover', 'foot', 0.08, 33.55, 48.24)],
    },
    usb: { half: 'cover', edge: 'foot', at: 40.9, z: 0.08, length: 8.59, width: 2.67 },
    deck: { half: 'base', x: 49.55, along: 43.65, across: 55.62, height: 21.1, rise: 3.64, flare: 8.82 },
    lenses: [
      { ...duoLens, x: 67.05, optics: ultraWide(10.6, 5.4) },
      { ...duoLens, x: 49.32, optics: wide(9.6, 6.8) },
    ],
    flash: { half: 'base', x: 32.72, along: 39.2, diameter: 3.75 },
    microphone: { half: 'base', x: 32.72, along: 47.95, length: 3.32, width: 1.5 },
    finishes: [
      {
        id: 'night-sky',
        frame: { color: '#465365', roughness: 0.1, coat: 0.5 },
        spine: { color: '#465365', roughness: 0.19 },
        band: { color: '#2c333e', roughness: 0.42 },
        back: '#313b49',
        gloss: { color: '#161f2b', roughness: 0.1 },
        ring: { color: '#4b586b', roughness: 0.08, coat: 0.5 },
      },
      {
        id: 'star-white',
        frame: { color: '#d3cec6', roughness: 0.09 },
        spine: { color: '#cfcac2', roughness: 0.17 },
        band: { color: '#98948b', roughness: 0.42 },
        back: '#f6f5f2',
        gloss: { color: '#f2f1ee', roughness: 0.1 },
        ring: { color: '#dedad3', roughness: 0.07 },
      },
    ],
  },
  {
    id: 'flip-phone',
    axis: 'flip',
    reach: 83.5,
    span: 75,
    seam: 0.12,
    corner: 12,
    hingeCorner: 1.2,
    smoothing: 0.8,
    back: { flat: 0.5, depth: 2.8, power: 3, inset: 1.5, hingeInset: 1, glass: 0.45 },
    lip: { flat: 0.5, depth: 2.5, power: 3, inset: 0.9 },
    rim: { from: 0.97, to: 2.9, top: 3.3 },
    inner: {
      across: 160.07,
      along: 68.6,
      corner: 8.9,
      z: 3.04,
      roughness: 0.1,
      crease: 0.035,
      camera: { x: -74.4, along: 0, diameter: 3.7 },
    },
    cover: { across: 56.02, along: 68.2, x: 32.85, corner: 3.2, hingeCorner: 3.2, chin: 62.8 },
    flutes: { pitch: 3.4, depth: 0.5, margin: 0.2 },
    hinge: {
      free: 7,
      gap: 0.2,
      sink: 1.5,
      setback: 1.5,
      spine: { width: 10.2, length: 73.8, inset: 5.1, depth: 1.8, power: 2.2, joints: [-31.5, 31.5] },
    },
    bands: {
      width: 1.1,
      at: [...mirrored('head', 14, 69), ...mirrored('foot', 14, 69)],
    },
    buttons: [
      { half: 'cover', edge: 'head', at: 27, length: 13.5, width: 2.7, proud: 0.4, glass: true },
      { half: 'cover', edge: 'head', at: 49, length: 21, width: 2.5, proud: 0.45 },
    ],
    holes: [
      { diameter: 1.4, at: row('base', 'free', 0, 10.6, 13, 15.4, 17.8, 20.2) },
      { diameter: 1.1, at: [...row('base', 'free', 0, -10.4), ...row('cover', 'free', 0, 12)] },
    ],
    screws: { diameter: 1.4, at: [] },
    usb: { half: 'base', edge: 'free', at: 0, length: 9, width: 3.2 },
    lenses: [
      { ...flipLens, along: -24.6, optics: wide(9, 6.4) },
      { ...flipLens, along: -7.6, optics: ultraWide(9.4, 5) },
    ],
    flash: { half: 'cover', x: 73.1, along: 5.4, diameter: 3.8 },
    finishes: [
      {
        id: 'graphite',
        frame: { color: '#75767a', roughness: 0.3 },
        spine: { color: '#8b8c90', roughness: 0.13 },
        band: { color: '#3b3c40', roughness: 0.5 },
        back: '#3b3c40',
        shell: '#66676c',
        gloss: { color: '#1d1d20', roughness: 0.08 },
        ring: { color: '#a3a4a8', roughness: 0.1 },
      },
      {
        id: 'sand',
        frame: { color: '#e6d5bd', roughness: 0.28 },
        spine: { color: '#efdfc8', roughness: 0.12 },
        band: { color: '#c6b194', roughness: 0.5 },
        back: '#d9c7ae',
        shell: '#f3e3ca',
        gloss: { color: '#bca88b', roughness: 0.08 },
        ring: { color: '#f2e0c8', roughness: 0.09 },
      },
      {
        id: 'sage',
        frame: { color: '#b4c2ad', roughness: 0.28 },
        spine: { color: '#c3d0bd', roughness: 0.12 },
        band: { color: '#97a490', roughness: 0.5 },
        back: '#a4b29d',
        shell: '#c6d5bf',
        gloss: { color: '#8b9a85', roughness: 0.08 },
        ring: { color: '#d3dccd', roughness: 0.09 },
      },
    ],
  },
]
