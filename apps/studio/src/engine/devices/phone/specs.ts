import { type Optics, tele, ultraWide, wide } from '../kit/lens'
import type { Lens, Periscope } from './camera'
import type { DeckShape, Flare } from './deck'
import type { FrontSpec } from './front'
import type { Surface } from './materials'
import type { Side } from './seats'

/**
 * Measurements for every phone, in millimetres. Adding a phone means adding an
 * entry here, its finishes in `finishes.ts` and its line in the catalogue.
 *
 * Distances on the back are taken from the top-left corner as seen from the
 * back, the way manufacturers dimension their drawings. Distances along the
 * sides run from the top edge. Positions along the top and bottom edges are
 * measured from the centre line, seen from the front.
 *
 * Sources: Apple's accessory dimensional drawings, Samsung's web AR model and
 * Google's orthographic product renders. Hardware follows the US versions, so
 * iPhones and the Pixel have no SIM tray.
 */
export interface PhoneSpec {
  width: number
  height: number
  depth: number
  corner: number
  smoothing: number
  surface: Surface
  edge: {
    /** Cross-section from the flat of the glass to the side wall, as [inset, height above mid-plane]. */
    front: EdgeCurve
    /** Defaults to a mirror image of the front. */
    back?: EdgeCurve
  }
  front: FrontSpec
  back: {
    /** Where metal ends and glass begins. Omit when the shell is metal all the way. */
    seam?: [metal: number, glass: number]
    /** Glass panel let into a metal back. */
    window?: { left: number; top: number; width: number; height: number; corner: number }
  }
  deck?: DeckShape & {
    /** `glass` is one piece with the back pane, `metal` with the frame. */
    material: 'glass' | 'metal'
    flare?: Flare
    /** Straight-sided decks: radius of the top edge and an optional ledge around the foot. */
    block?: { edge: number; lip?: { width: number; height: number } }
    /** Black glass covering part of the deck, with the lenses behind it. */
    visor?: DeckShape
  }
  lenses: (Lens & { on: 'deck' | 'back' })[]
  /** Lenses that sit under the visor instead of in rings of their own. */
  behindVisor?: {
    round: { x: number; y: number; rim: number; optics: Optics }[]
    periscope?: Periscope
    mic?: { x: number; y: number; diameter: number }
  }
  flash: { x: number; y: number; diameter: number; on: 'deck' | 'back' }
  sensor?: { x: number; y: number; diameter: number; on: 'deck' | 'back'; tone?: 'black' | 'grey' }
  mic?: { x: number; y: number; diameter: number }
  buttons: { side: 'left' | 'right'; top: number; length: number; width: number; flush?: boolean }[]
  /** Clearance around raised buttons. */
  gap: number
  /** `z` shifts a port towards the screen, away from the middle of the frame. */
  usb: { width: number; height: number; z?: number }
  screws?: { x: number[]; diameter: number; z?: number }
  /** Round holes along the bottom and top edges. */
  holes: { side: 'top' | 'bottom'; x: number[]; diameter: number; bevel: number; z?: number }[]
  slots?: { side: 'top' | 'bottom'; x: number; length: number; width: number }[]
  tray?: { side: 'top' | 'bottom'; x: number; length: number; width: number }
  /** Antenna breaks. `at` runs from the top on the sides, from the centre line on top and bottom. */
  bands: { side: Side; at: number; width: number }[]
  /** Flush antenna window in the top edge. */
  antenna?: { length: number; width: number }
  /** Stylus silo on the bottom edge. */
  stylus?: { x: number; width: number; height: number; proud: number }
}

/** Measured points, or a plain fillet of `radius` that ends `lip` in from the side. */
export type EdgeCurve = { points: [inset: number, z: number][] } | { radius: number; lip: number }

const corner = { corner: 13, smoothing: 0.42 }

const island = (fromTop: number, width: number, cameraX: number): FrontSpec['cutout'] => ({
  fromTop,
  width,
  height: 6.07,
  camera: { x: cameraX, rim: 3.5, lens: 1.9 },
})

/* ----------------------------------------------------- iPhone 17 and 18 Pro */

interface ProGeneration {
  ring: number
  glass: number
  /** Height of the lens glass above the deck. */
  rise: number
  teleX: number
  deck: { inset: number; height: number; rise: number }
  flash: number
  lidar: number
  mic: number
  receiver: FrontSpec['receiver']
  /** Blades of the main camera's variable aperture. */
  blades?: number
}

/** Shared by the Pro and Pro Max of both generations: one aluminium shell, two sizes. */
function pro(max: boolean, g: ProGeneration, cutout: FrontSpec['cutout']): PhoneSpec {
  const width = max ? 77.98 : 71.85
  const height = max ? 163.43 : 150.01
  const lens = { ring: g.ring, glass: g.glass, rise: g.rise, proud: 0.2, shoulder: 0.42, on: 'deck' as const }
  const pitch = 2.255
  const holes = Array.from({ length: max ? 6 : 5 }, (_, i) => (max ? 12.32 : 11.5) + i * pitch)
  return {
    width,
    height,
    depth: 8.75,
    ...corner,
    surface: 'blasted',
    edge: {
      front: { points: [[2.61, 4.375], [1.2, 4.29], [0.9, 4.2], [0.15, 2.99], [0, 1.6]] },
      back: { points: [[3.79, 4.375], [2.35, 4.35], [0.97, 4.01], [0.17, 2.86], [0, 1.6]] },
    },
    front: { bezel: max ? 2.56 : 2.64, seam: [0.92, 1.2], receiver: g.receiver, cutout },
    back: { window: { left: 3.84, top: 48.8, width: width - 7.67, height: height - 52.63, corner: 10 } },
    deck: {
      x: width / 2,
      y: 23.99,
      width: width - g.deck.inset,
      height: g.deck.height,
      corner: 9.63,
      rise: g.deck.rise,
      material: 'metal',
      flare: { side: 4.1, up: 4.1, down: 4.84, cove: { wall: 0.55, width: 1.5, drop: 0.55 } },
    },
    lenses: [
      { ...lens, x: 14.37, y: 14.37, optics: ultraWide(11, 5.6) },
      { ...lens, x: 14.37, y: 33.61, optics: wide(9.8, 7, g.blades) },
      { ...lens, x: g.teleX, y: 23.99, optics: tele(9.2, 8) },
    ],
    flash: { x: width - 13.82, y: 13.82, diameter: g.flash, on: 'deck' },
    sensor: { x: width - 13.82, y: 34.16, diameter: g.lidar, on: 'deck' },
    mic: { x: width - 13.82, y: 23.99, diameter: g.mic },
    buttons: [
      { side: 'left', top: 34.28, length: 6.9, width: 2.66 },
      { side: 'left', top: 48.43, length: 11.2, width: 2.66 },
      { side: 'left', top: 62.63, length: 11.2, width: 2.66 },
      { side: 'right', top: 55.53, length: 17.7, width: 2.66 },
      { side: 'right', top: height - 51.61, length: 17.1, width: 3.03, flush: true },
    ],
    gap: 0.2,
    usb: { width: 9, height: 3.14 },
    screws: { x: [-6.925, 6.925], diameter: 1.5 },
    holes: [{ side: 'bottom', x: [...holes.map((x) => -x), ...holes], diameter: 1.3, bevel: 0.105 }],
    antenna: { length: 27.4, width: 4.5 },
    bands: (['left', 'right'] as const).flatMap((side) =>
      [16.18, height - 16.18].map((at) => ({ side, at, width: 1.5 })),
    ),
  }
}

/** Decks measure from the rim line, 0.23 mm outside the flat top. */
const PRO_17: ProGeneration = {
  ring: 16.2,
  glass: 13.84,
  rise: 1.88,
  teleX: 32.36,
  deck: { inset: 9.71, height: 38.26, rise: 2.55 },
  flash: 6.8,
  lidar: 6.65,
  mic: 1.05,
  receiver: { width: 27.38, from: 0.94, to: 1.6 },
}

const PRO_18: ProGeneration = {
  ring: 16.58,
  glass: 14.26,
  rise: 2.11,
  teleX: 32.49,
  deck: { inset: 9.76, height: 38.2, rise: 2.78 },
  flash: 6.9,
  lidar: 6.9,
  mic: 1.15,
  receiver: { width: 26.58, from: 1.14, to: 1.6 },
  blades: 6,
}

/* ------------------------------------------------------------- lens rings */

const ring17 = { ring: 16, glass: 13.84, rise: 1.67, proud: 0.2, shoulder: 0.36, on: 'deck' as const }
const ringS26 = { ring: 16.92, glass: 15.34, rise: 1.63, proud: -0.16, shoulder: 0.2, on: 'deck' as const }
const smallRingS26 = { ring: 9.4, glass: 8.34, rise: 1.37, proud: -0.16, shoulder: 0.2, on: 'back' as const }

/* ------------------------------------------------------------------- table */

export const PHONE_SPECS: Record<string, PhoneSpec> = {
  'iphone-18-pro': pro(false, PRO_18, island(7.99, 15.66, 4.8)),
  'iphone-18-pro-max': pro(true, PRO_18, island(7.91, 15.68, 4.8)),
  'iphone-17-pro': pro(false, PRO_17, island(7.99, 20.76, 7.34)),
  'iphone-17-pro-max': pro(true, PRO_17, island(7.91, 20.76, 7.34)),

  'iphone-17': {
    width: 71.45,
    height: 149.61,
    depth: 7.95,
    corner: 12.83,
    smoothing: 0.42,
    surface: 'satin',
    edge: { front: { points: [[2.41, 3.975], [1.27, 3.93], [0.7, 3.78], [0.27, 3.39], [0.05, 2.85], [0, 2.1]] } },
    front: {
      bezel: 2.44,
      seam: [0.86, 1],
      receiver: { width: 14.46, from: 0.94, to: 1.4 },
      cutout: island(7.79, 20.74, 7.34),
    },
    back: { seam: [0.9, 1] },
    deck: {
      x: 13.62,
      y: 22.48,
      width: 19.66,
      height: 37.02,
      corner: 9.83,
      smoothing: 0,
      rise: 1.78,
      material: 'glass',
      flare: { side: 2.61, up: 2.61, down: 2.61 },
    },
    lenses: [
      { ...ring17, x: 13.62, y: 13.62, optics: wide(9.8, 6.8) },
      { ...ring17, x: 13.62, y: 31.34, optics: ultraWide(10.6, 5.4) },
    ],
    flash: { x: 30.41, y: 22.48, diameter: 6.28, on: 'back' },
    mic: { x: 20.54, y: 22.48, diameter: 1 },
    buttons: [
      { side: 'left', top: 34.08, length: 6.9, width: 2.66 },
      { side: 'left', top: 48.23, length: 11.2, width: 2.66 },
      { side: 'left', top: 62.43, length: 11.2, width: 2.66 },
      { side: 'right', top: 55.32, length: 17.7, width: 2.66 },
      { side: 'right', top: 98.2, length: 17.1, width: 3.03, flush: true },
    ],
    gap: 0.2,
    usb: { width: 9, height: 3.14 },
    screws: { x: [-6.925, 6.925], diameter: 1.5 },
    holes: [
      {
        side: 'bottom',
        x: [-16.015, -13.755, -11.505, 11.505, 13.755, 16.015, 18.265, 20.525],
        diameter: 1.35,
        bevel: 0.16,
      },
    ],
    bands: [
      { side: 'left', at: 15.98, width: 1 },
      { side: 'right', at: 15.98, width: 1 },
      { side: 'left', at: 133.61, width: 1 },
      { side: 'right', at: 133.61, width: 1 },
      { side: 'top', at: 20.245, width: 1 },
      { side: 'bottom', at: -20.245, width: 1 },
    ],
  },

  'iphone-air': {
    width: 74.7,
    height: 156.18,
    depth: 5.64,
    ...corner,
    surface: 'polished',
    edge: { front: { points: [[2.58, 2.82], [1.49, 2.79], [0.47, 2.44], [0.02, 1.62], [0, 1.4]] } },
    front: {
      bezel: 2.58,
      seam: [0.94, 1.14],
      receiver: { width: 14.02, from: 1.08, to: 1.54 },
      cutout: island(8.92, 20.76, -7.34),
    },
    back: { seam: [0.98, 1.08] },
    deck: {
      x: 37.35,
      y: 16.29,
      width: 65.17,
      height: 23.53,
      corner: 11.76,
      smoothing: 0,
      rise: 3.03,
      material: 'glass',
      flare: { side: 3.6, up: 3.35, down: 6.1 },
    },
    lenses: [
      {
        x: 16.29,
        y: 16.29,
        ring: 15.82,
        glass: 13.46,
        rise: 2.65,
        proud: 0.32,
        shoulder: 0.6,
        on: 'deck',
        optics: wide(9.2, 6.2),
      },
    ],
    flash: { x: 58.42, y: 16.29, diameter: 6.3, on: 'deck' },
    mic: { x: 51.34, y: 16.29, diameter: 2.3 },
    buttons: [
      { side: 'left', top: 34.08, length: 6.9, width: 2.35 },
      { side: 'left', top: 48.23, length: 11.2, width: 2.35 },
      { side: 'left', top: 62.43, length: 11.2, width: 2.35 },
      { side: 'right', top: 55.33, length: 17.8, width: 2.35 },
      { side: 'right', top: 104.77, length: 17.1, width: 2.53, flush: true },
    ],
    gap: 0.12,
    usb: { width: 8.6, height: 2.7, z: -0.22 },
    screws: { x: [-7.345, 7.345], diameter: 1.5, z: -0.11 },
    holes: [{ side: 'bottom', x: [-13.01, -11.02, 11.03, 13.01], diameter: 1.1, bevel: 0.12, z: -0.11 }],
    bands: [
      { side: 'left', at: 16.25, width: 1 },
      { side: 'right', at: 16.25, width: 1 },
      { side: 'left', at: 139.93, width: 1 },
      { side: 'right', at: 139.93, width: 1 },
    ],
  },

  'galaxy-s26-ultra': {
    width: 78.1,
    height: 163.6,
    depth: 7.9,
    corner: 7.6,
    smoothing: 0.08,
    surface: 'satin',
    edge: { front: { radius: 0.75, lip: 2.48 } },
    front: {
      bezel: 2.48,
      seam: [1.06, 1.12],
      receiver: { width: 12, from: 1.12, to: 1.45 },
      cutout: { fromTop: 6.4, width: 3.75, height: 3.75, camera: { x: 0, rim: 2.64, lens: 1.5 } },
    },
    back: { seam: [1.06, 1.12] },
    deck: {
      x: 14.86,
      y: 33.07,
      width: 20.95,
      height: 57.35,
      corner: 10.47,
      smoothing: 0,
      rise: 2.65,
      material: 'glass',
      block: { edge: 0.5, lip: { width: 0.23, height: 1.25 } },
    },
    lenses: [
      { ...ringS26, x: 14.88, y: 14.88, optics: ultraWide(8.4, 5.4) },
      { ...ringS26, x: 14.88, y: 33.08, optics: wide(9, 7.2) },
      { ...ringS26, x: 14.88, y: 51.29, optics: tele(8.6, 7.6) },
      { ...smallRingS26, x: 32.88, y: 14.88 },
      { ...smallRingS26, x: 32.88, y: 33.08, optics: tele(5.4, 4.4) },
    ],
    flash: { x: 32.88, y: 24.02, diameter: 3.9, on: 'back' },
    buttons: [
      { side: 'right', top: 40.98, length: 20.01, width: 2.5 },
      { side: 'right', top: 67.16, length: 13.36, width: 2.5 },
    ],
    gap: 0.1,
    usb: { width: 8.38, height: 2.57 },
    holes: [
      { side: 'bottom', x: [7.24], diameter: 1.2, bevel: 0.06 },
      { side: 'top', x: [13.79, 16.79], diameter: 1.2, bevel: 0.06 },
    ],
    slots: [{ side: 'bottom', x: -17.5, length: 10, width: 1.2 }],
    tray: { side: 'bottom', x: 17.54, length: 14.32, width: 2.5 },
    bands: [
      { side: 'top', at: -12.1, width: 1 },
      { side: 'left', at: 14.88, width: 1 },
      { side: 'right', at: 14.88, width: 1 },
      { side: 'right', at: 148.73, width: 1 },
      { side: 'bottom', at: -26.07, width: 1 },
      { side: 'bottom', at: 26.07, width: 1 },
    ],
    stylus: { x: -33.03, width: 5.36, height: 4.15, proud: 0.4 },
  },

  'pixel-10-pro': {
    width: 72,
    height: 152.8,
    depth: 8.6,
    corner: 12.2,
    smoothing: 0.2,
    surface: 'polished',
    edge: { front: { radius: 1, lip: 3.15 } },
    front: {
      bezel: 3.15,
      seam: [1.42, 1.5],
      receiver: { width: 39, from: 1.38, to: 1.82 },
      cutout: { fromTop: 8.4, width: 4.75, height: 4.75, camera: { x: 0, rim: 2.9, lens: 1.7 } },
    },
    back: { seam: [1.26, 1.34] },
    deck: {
      x: 36,
      y: 25.4,
      width: 64.9,
      height: 23,
      corner: 11.5,
      smoothing: 0,
      rise: 3.5,
      material: 'metal',
      block: { edge: 0.45 },
      visor: { x: 28.3, y: 25.4, width: 47.9, height: 21.2, corner: 10.6, smoothing: 0, rise: 0 },
    },
    lenses: [],
    behindVisor: {
      round: [
        { x: 13.7, y: 25.4, rim: 6.9, optics: ultraWide(6.2, 4.6) },
        { x: 29.2, y: 25.4, rim: 10.6, optics: wide(9.4, 6.8) },
      ],
      mic: { x: 19.9, y: 31.7, diameter: 0.6 },
      periscope: { x: 41.75, y: 25.4, width: 7.4, height: 10.1, corner: 2, depth: 2.4 },
    },
    flash: { x: 58.7, y: 20.9, diameter: 6.1, on: 'deck' },
    sensor: { x: 58.6, y: 29.9, diameter: 6.2, on: 'deck', tone: 'grey' },
    buttons: [
      { side: 'right', top: 48.8, length: 12, width: 3.6 },
      { side: 'right', top: 72.3, length: 21, width: 3.6 },
    ],
    gap: 0.12,
    usb: { width: 9, height: 3.2 },
    holes: [{ side: 'top', x: [18.3], diameter: 1, bevel: 0.06 }],
    slots: [
      { side: 'bottom', x: -18, length: 14, width: 1.7 },
      { side: 'bottom', x: 18, length: 14, width: 1.7 },
    ],
    bands: [
      { side: 'top', at: 0, width: 1.4 },
      { side: 'left', at: 25.5, width: 1.4 },
      { side: 'right', at: 25.5, width: 1.4 },
      { side: 'left', at: 137.2, width: 1.4 },
      { side: 'right', at: 137.2, width: 1.4 },
      { side: 'bottom', at: 8.5, width: 1.4 },
    ],
  },
}
