import type { Outlined } from '../kit/surface'
import type { BandId, ClothColors } from './bands'
import type { MetalLook } from './materials'
import type { RailSide } from './rail'

/**
 * Everything that tells one watch from another. All lengths are millimetres.
 * `x` points right and `y` up as seen from the front; `z` is depth, measured
 * from the front-most plane towards the wrist.
 */

/** Superellipse quarter, `reach` deep into the case with exponent `p`. */
export interface Roll {
  reach: number
  p: number
}

export interface CaseSpec {
  /** Half extents of the body, without crown and guard. */
  halfW: number
  halfH: number
  /** Size and exponent of the corner superellipse. A circle has a box as large as the case and exponent 2. */
  box: number
  n: number
  /** Front plane to back plane, without the sensor dome. */
  depth: number
  /** Depth at which the case is widest. */
  waist: number
  back: Roll
  front:
    /** Raised rim around flat glass. A straight `wall` behind it, then an S-curve to the waist. */
    | { kind: 'rim'; wall: number; reach: number; rim: number; recess: number }
    /** Glass that rolls over the edge down to a seam. */
    | { kind: 'wrap'; roll: Roll; seam: number }
    /** Glass that is one full dome. */
    | { kind: 'dome'; sag: number; p: number; seam: number }
  /** Where the outline starts: a spot without openings. */
  seam: [side: RailSide, at: number]
  active: ActiveSpec
  /** Inlay around the case for the antennas, open where the crown guard is. */
  antenna?: { from: number; to: number; gap: number }
  guard?: GuardSpec
}

/** The lit area. */
export interface ActiveSpec {
  /** Border between the case outline and the lit area. */
  inset: number
  w: number
  h: number
  /** Size and exponent of its corner superellipse. */
  box: number
  n: number
  /** Depth of the panel below the front plane, how far it curves away at the edge, and the glass on top. */
  below: number
  sag: number
  ior: number
}

/** Raised plateau that protects the crown: a stadium with a crisp edge, scooped out around the crown. */
export interface GuardSpec {
  face: number
  half: number
  z: number
  halfWidth: number
  /** Middle and radius of the scoop. */
  crown: number
  scoop: number
  /** The case swells up around the plateau: width at its sides (short of the back) and its ends, and height. */
  skirt: { side: number; end: number; rise: number }
}

export interface CrownSpec {
  y: number
  z: number
  /** Distance of the crown's face from the centre of the case. */
  face: number
  r: number
  depth: number
  /** `groove` is the share of the pitch that is cut away. */
  teeth: { count: number; depth: number; groove: number; shape: 'scoop' | 'slot' }
  /** Radii of the ring and the disc inside it. */
  ring?: { inner: number; outer: number; accent: boolean }
  disc: number
  /** Height of a domed cap in the middle of the wheel. Flush unless set. */
  cap?: number
  /** Seat cut into the case around the crown. */
  /** Well it sits in. Without one the case runs on underneath. */
  seat?: { a: number; b: number; depth: number }
}

export interface ButtonSpec extends Outlined {
  side: 'left' | 'right'
  /** Gap around the cap. */
  gap: number
  proud: number
  /** Width of the bevel around the top. */
  bevel: number
  accent?: boolean
  /** Half extents of a shallow groove in the top. */
  groove?: { a: number; b: number }
}

export interface PortSpec {
  side: 'left' | 'right'
  y: number
  z: number
  a: number
  b: number
  /** Border on the surface around the opening. */
  margin: number | [number, number]
  depth: number
}

export interface DomeSpec {
  r: number
  step: number
  rise: number
  e: number
}

export interface BackSpec {
  /** Inset at which the metal ends and the back crystal begins. Leave out for a metal back. */
  crystal?: number
  /** Sensor dome: a step up from the back plane, then a bulge of the given exponent. */
  dome: DomeSpec
  windows: { r: number; at: [number, number][] }
  /** Small light sources between the windows. */
  leds: { r: number; at: [number, number][] }
  /** Two half rings. `tab` is the half width of a strip that runs on to the edge of the dome. */
  electrodes: { inner: number; outer: number; split: number; tab?: number }
  screws?: { r: number; at: [number, number][] }
  release?: { a: number; b: number; y: number }
}

export interface StrapSpec {
  /** Where the strap leaves the case, in the middle, and its lean towards the wrist in degrees. */
  z: number
  angle: number
  lug: { halfW: number; thickness: number }
  /** Size of the closed loop: height of its top, and depth of its top and back measured from the lug. */
  loop: { height: number; crest: number; back: number }
}

export interface FinishSpec {
  id: string
  metal: MetalLook
  /** Colour of the antenna inlay and other moulded parts. */
  polymer?: string
  /** Colour of the back crystal. */
  ceramic: string
  accent?: string
  band: BandId
  color: string
  /** Extra yarns of a woven band. */
  cloth?: ClothColors
  hardware: MetalLook
}

export interface WatchSpec {
  id: string
  case: CaseSpec
  crown: CrownSpec
  buttons: ButtonSpec[]
  ports: PortSpec[]
  /** Grids of holes too small to cut one by one. */
  dots?: { side: 'left' | 'right'; r: number; at: [y: number, z: number][] }
  /** Moulded strip with a speaker slot, set flush into the side, and the metal contacts on it. */
  strip?: Outlined & { side: 'left' | 'right'; slot: { a: number; b: number } }
  contacts?: (Outlined & { side: 'left' | 'right' })[]
  /** Sliding covers of the strap slots, flush with the side. */
  covers?: (Outlined & { side: 'left' | 'right' })[]
  back: BackSpec
  strap: StrapSpec
  finishes: FinishSpec[]
}

/** A case finish, shared by every band it comes with. */
const shell = (
  color: string,
  surface: MetalLook['surface'],
  extra: { polymer?: string; accent?: string; ceramic?: string } = {},
) => {
  const metal: MetalLook = { color, surface }
  return { metal, ceramic: '#141414', hardware: metal, ...extra }
}

const ORANGE = '#e8702a'
const NATURAL_TITANIUM = shell('#c1b8ad', 'blasted', { polymer: '#938f85', accent: ORANGE, ceramic: '#cdc9be' })
const BLACK_TITANIUM = shell('#4a4645', 'satin', { polymer: '#4d4845', accent: ORANGE, ceramic: '#1e1d1d' })

const square = (d: number): [number, number][] => [
  [d, d],
  [-d, d],
  [-d, -d],
  [d, -d],
]

const cross = (d: number): [number, number][] => [
  [d, 0],
  [0, d],
  [-d, 0],
  [0, -d],
]

const ULTRA_SPEAKER: PortSpec[] = Array.from({ length: 7 }, (_, k) => {
  const y = 11.08 - k * 0.885
  const rows = k % 2 === 0 ? [6.24] : [4.645, 7.835]
  return rows.map((z): PortSpec => ({ side: 'left', y, z, a: 0.66, b: 0.66, margin: [0.225, 0.1375], depth: 1.6 }))
}).flat()

const ULTRA: WatchSpec = {
  id: 'apple-watch-ultra-3',
  case: {
    halfW: 20.95,
    halfH: 24.57,
    box: 15.2,
    n: 2.35,
    depth: 12,
    waist: 6.1,
    back: { reach: 8.34, p: 2.4 },
    front: { kind: 'rim', wall: 1.04, reach: 1.72, rim: 1.31, recess: 0.15 },
    // Under the crown guard.
    seam: ['right', -4],
    active: { inset: 4.49, w: 32.92, h: 40.09, box: 11.9, n: 3, below: 1.25, sag: 0, ior: 1.76 },
    antenna: { from: 1.07, to: 2.25, gap: 12.98 },
    guard: {
      face: 22.37,
      half: 13.81,
      z: 6.24,
      halfWidth: 3.5,
      crown: 6.44,
      scoop: 5.02,
      skirt: { side: 1.05, end: 2.4, rise: 1.15 },
    },
  },
  crown: {
    y: 6.44,
    z: 6.24,
    face: 23.2,
    r: 4.71,
    depth: 3,
    teeth: { count: 19, depth: 0.62, groove: 0.66, shape: 'scoop' },
    ring: { inner: 3.07, outer: 3.655, accent: true },
    disc: 3.05,
  },
  buttons: [
    { side: 'right', u: -7.31, v: 6.24, a: 5.12, b: 2.125, gap: 0.33, proud: 0.55, bevel: 0.56 },
    {
      side: 'left',
      u: -4.155,
      v: 6.24,
      a: 6.78,
      b: 2.165,
      gap: 0.3,
      proud: 0.5,
      bevel: 0.6,
      accent: true,
      groove: { a: 5.64, b: 1.04 },
    },
  ],
  ports: [
    ...ULTRA_SPEAKER,
    { side: 'left', y: 17.49, z: 6.24, a: 0.685, b: 0.43, margin: 0.3, depth: 1.4 },
    { side: 'left', y: -13.85, z: 6.24, a: 0.755, b: 0.755, margin: 0.3, depth: 1.4 },
    { side: 'right', y: -0.31, z: 6.24, a: 0.43, b: 0.43, margin: 0.2, depth: 1.2 },
    { side: 'right', y: 17.49, z: 6.24, a: 0.685, b: 0.43, margin: 0.22, depth: 1.4 },
    { side: 'right', y: -17.49, z: 6.24, a: 0.685, b: 0.43, margin: 0.22, depth: 1.4 },
  ],
  back: {
    crystal: 2.55,
    dome: { r: 13.65, step: 0.84, rise: 2.44, e: 0.7 },
    windows: { r: 2.08, at: square(3.22) },
    leds: { r: 0.36, at: cross(4.6) },
    electrodes: { inner: 9.5, outer: 12.4, split: 0.5 },
    screws: {
      r: 1.575,
      at: [
        [12.93, 16.77],
        [-12.93, 16.77],
        [-12.93, -16.77],
        [12.93, -16.77],
      ],
    },
    release: { a: 4.15, b: 1.065, y: 19.48 },
  },
  strap: {
    z: 6.7,
    angle: 20,
    lug: { halfW: 17.83, thickness: 3.21 },
    loop: { height: 36.5, crest: 21, back: 49 },
  },
  finishes: [
    { id: 'natural-ocean', ...NATURAL_TITANIUM, band: 'ocean', color: '#2f3f55' },
    { id: 'black-ocean', ...BLACK_TITANIUM, band: 'ocean', color: '#1d1d1f' },
    {
      id: 'natural-trail',
      ...NATURAL_TITANIUM,
      band: 'trail',
      color: '#34456a',
      cloth: { edge: '#4f86c0', ladder: '#e4e2da', tab: '#4f86c0' },
    },
    {
      id: 'black-trail',
      ...BLACK_TITANIUM,
      band: 'trail',
      color: '#2b2c2f',
      cloth: { edge: '#4b4c50', ladder: '#a9aaab', tab: '#4b4c50' },
    },
    { id: 'natural-sport', ...NATURAL_TITANIUM, band: 'sport', color: '#cbc5bb' },
    { id: 'black-sport', ...BLACK_TITANIUM, band: 'sport', color: '#1f1f21' },
  ],
}

const SERIES_SPEAKER: [number, number][] = [
  { z: 5.4, from: 0.94, count: 12 },
  { z: 5.9, from: 0.65, count: 13 },
  { z: 6.39, from: 0.94, count: 12 },
].flatMap(({ z, from, count }) =>
  Array.from({ length: count }, (_, i) => from + i * 0.58).flatMap((y): [number, number][] => [
    [y, z],
    [-y, z],
  ]),
)

/** Aluminium cases carry a steel pin in the band, titanium ones match it. */
const aluminium = (color: string, pin: string, surface: MetalLook['surface'] = 'anodised') => ({
  ...shell(color, surface),
  hardware: { color: pin, surface: 'polished' } as MetalLook,
})

const SERIES_11: WatchSpec = {
  id: 'apple-watch-series-11',
  case: {
    halfW: 19.88,
    halfH: 23,
    box: 14.4,
    n: 2.6,
    depth: 9.7,
    waist: 4.85,
    back: { reach: 6.83, p: 2.45 },
    front: { kind: 'wrap', roll: { reach: 6.83, p: 2.45 }, seam: 1.84 },
    seam: ['left', -13],
    active: { inset: 3.655, w: 32.45, h: 38.69, box: 11.6, n: 3.15, below: 1.05, sag: 0, ior: 1.52 },
  },
  crown: {
    y: 8.66,
    z: 5.07,
    face: 21.75,
    r: 3.625,
    depth: 2.2,
    teeth: { count: 30, depth: 0.45, groove: 0.27, shape: 'slot' },
    ring: { inner: 2.475, outer: 2.75, accent: false },
    disc: 2.44,
    seat: { a: 3.78, b: 3.05, depth: 0.55 },
  },
  buttons: [{ side: 'right', u: -6.24, v: 5.09, a: 6.095, b: 2.01, gap: 0.06, proud: 0.02, bevel: 0.14 }],
  ports: [{ side: 'right', y: 2.46, z: 5.07, a: 0.43, b: 0.43, margin: 0.35, depth: 1.2 }],
  dots: { side: 'left', r: 0.2, at: SERIES_SPEAKER },
  back: {
    dome: { r: 13.3, step: 0.84, rise: 2.44, e: 0.7 },
    windows: { r: 2.08, at: square(3.2) },
    leds: { r: 0.36, at: cross(4.6) },
    electrodes: { inner: 9.4, outer: 12.2, split: 0.5 },
    release: { a: 4.15, b: 1.165, y: 17.41 },
  },
  strap: {
    z: 5.85,
    angle: 20,
    lug: { halfW: 17.55, thickness: 3.21 },
    loop: { height: 34.5, crest: 20, back: 47 },
  },
  finishes: [
    { id: 'silver-sport', ...aluminium('#e0e0e2', '#d9d8d6'), band: 'sport', color: '#9fabb7' },
    { id: 'jet-black-sport', ...aluminium('#121214', '#d0cfce', 'gloss'), band: 'sport', color: '#1d1d1f' },
    { id: 'rose-gold-sport', ...aluminium('#e8c3b3', '#e6bba8'), band: 'sport', color: '#dcc4bd' },
    { id: 'space-gray-sport', ...aluminium('#9a9695', '#d0cfce'), band: 'sport', color: '#232325' },
    {
      id: 'natural-loop',
      ...shell('#c4baad', 'polished'),
      band: 'trail',
      color: '#b9ab97',
      cloth: { edge: '#a3937d', tab: '#a3937d' },
    },
    { id: 'gold-sport', ...shell('#dcbd98', 'polished'), band: 'sport', color: '#cbc5bb' },
    { id: 'slate-sport', ...shell('#736d68', 'polished'), band: 'sport', color: '#2a2b2e' },
  ],
}

/** The strip in the side is black on every finish. */
const PIXEL_STRIP = { polymer: '#0d0d0e' }
const MATTE_BLACK = shell('#343436', 'anodised', PIXEL_STRIP)

const PIXEL_4: WatchSpec = {
  id: 'pixel-watch-4',
  case: {
    halfW: 22.5,
    halfH: 22.5,
    box: 22.5,
    n: 2,
    depth: 10.7,
    waist: 7,
    back: { reach: 3.9, p: 2.1 },
    front: { kind: 'dome', sag: 0.45, p: 4.3, seam: 4.5 },
    seam: ['left', -13.4],
    active: { inset: 3.45, w: 38.1, h: 38.1, box: 19.05, n: 2, below: 1, sag: 0.9, ior: 1.5 },
  },
  crown: {
    y: 0,
    z: 6.1,
    face: 25.1,
    r: 3.5,
    depth: 1.75,
    teeth: { count: 32, depth: 0.28, groove: 0.5, shape: 'slot' },
    disc: 3.1,
    cap: 0.45,
    seat: { a: 2.95, b: 1.3, depth: 0.4 },
  },
  buttons: [{ side: 'right', u: 9.8, v: 6.8, a: 4.6, b: 1.25, gap: 0.08, proud: 0.1, bevel: 0.3 }],
  ports: [{ side: 'right', y: -7.9, z: 7.5, a: 0.42, b: 0.42, margin: 0.3, depth: 1.2 }],
  strip: { side: 'left', u: 0, v: 7.5, a: 9.75, b: 1.1, slot: { a: 6, b: 0.36 } },
  contacts: [
    { side: 'left', u: 8.1, v: 7.5, a: 1.5, b: 0.6 },
    { side: 'left', u: -8.1, v: 7.5, a: 1.5, b: 0.6 },
  ],
  covers: [
    { side: 'right', u: -15.05, v: 7.4, a: 1.55, b: 2.2, r: 1.3 },
    { side: 'left', u: 15.05, v: 7.4, a: 1.55, b: 2.2, r: 1.3 },
  ],
  back: {
    crystal: 3.5,
    dome: { r: 18.7, step: 0.28, rise: 3.4, e: 0.95 },
    windows: { r: 1.05, at: cross(4.1) },
    leds: {
      r: 0.62,
      at: [[0, 0], ...square(2.9)],
    },
    electrodes: { inner: 6.5, outer: 14.8, split: 1.8, tab: 1.1 },
  },
  strap: {
    z: 7.55,
    angle: 8,
    lug: { halfW: 15, thickness: 4 },
    loop: { height: 34, crest: 21, back: 47 },
  },
  finishes: [
    { id: 'polished-silver-active', ...shell('#dadada', 'polished', PIXEL_STRIP), band: 'active', color: '#cdc7bd' },
    { id: 'matte-black-active', ...MATTE_BLACK, band: 'active', color: '#232426' },
    { id: 'satin-moonstone-active', ...shell('#949bae', 'satin', PIXEL_STRIP), band: 'active', color: '#798295' },
    {
      id: 'matte-black-loop',
      ...MATTE_BLACK,
      band: 'trail',
      color: '#4d5a50',
      cloth: { edge: '#39443c', tab: '#39443c' },
    },
  ],
}

export const SPECS: WatchSpec[] = [ULTRA, SERIES_11, PIXEL_4]
