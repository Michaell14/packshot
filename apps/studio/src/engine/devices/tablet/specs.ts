import type { MetalOptions } from '../../materials'
import { milky } from '../kit/oxide'

/**
 * Measurements in millimetres, portrait, origin at the centre of the body.
 * Rear features are seen from the back, everything else from the front.
 * Heights called `depth` are measured from the cover glass.
 */
export interface TabletSpec {
  /** Body corner: equivalent radius, and where the curve leaves the straight edge. */
  corner: { radius: number; extent: number }
  glassRadius: number
  /** Lit pixels. The black mask starts half a millimetre further out, which no one can tell from black glass. */
  active: { w: number; h: number; radius: number }
  /** The microphone sits at the same place below the middle. */
  frontCamera: { x: number; y: number }
  /** Depth of the centre line of buttons, speakers and the port. */
  midline: number
  top: { x: number; length: number; width: number; sensor?: boolean }
  volume: { y: number[]; length: number; width: number }
  /** Speaker groups as [first hole, number of holes]. The rest follow at `pitch` towards +x. */
  speakers: { diameter: number; pitch: number; top: [number, number][]; bottom: [number, number][] }
  /** Plastic window over the pencil charger, in the middle of the right edge. */
  charger: { length: number; width: number }
  /** Pinhole microphones on the top and right edges. */
  mics?: { top: number; side: number }
  /** Radio window: a plastic strip that leaves the edge at |x| and |y| and follows the corner in between. */
  antenna?: { x: [number, number]; y: [number, number]; inset: [number, number] }
  connector: { y: number; pitch: number; opening: number }
  rear: CameraIsland | CameraTurret
  finishes: TabletFinish[]
}

/** Squircle plate with several sensors. */
export interface CameraIsland {
  kind: 'island'
  x: number
  y: number
  size: number
  radius: number
  height: number
  flare: number
  /** Offsets from the plate's centre. */
  lens: Spot
  lidar: Spot
  flash: Spot
  light: Spot
  mic: Spot
}

/** Single lens on a flared ring. */
export interface CameraTurret {
  kind: 'turret'
  x: number
  y: number
  radius: number
  height: number
  flare: number
  glass: number
  mic: { x: number; y: number; r: number }
}

export interface Spot {
  x: number
  y: number
  r: number
}

export interface TabletFinish {
  id: string
  body: MetalOptions
  /** Radio window and accessory charger, a shade off the metal. */
  plastic: string
  lensRing: string
  sensor: string
}

/** Blasted aluminium. Space black is dense enough to look like bare metal. */
const dark = (color: string): MetalOptions => ({ color, roughness: 0.4, grain: 0.2 })
const light = (color: string): MetalOptions => ({ ...dark(color), ...milky(color) })

const PRO_FINISHES: TabletFinish[] = [
  { id: 'space-black', body: dark('#565457'), plastic: '#2b2a2c', lensRing: '#4b4a4e', sensor: '#101012' },
  { id: 'silver', body: light('#e5e6e7'), plastic: '#cfd0d1', lensRing: '#c4c5c8', sensor: '#101012' },
]

const AIR_FINISHES: TabletFinish[] = [
  { id: 'blue', body: light('#dae7e8'), plastic: '#bccbcd', lensRing: '#d6e2e3', sensor: '#66777b' },
  { id: 'purple', body: light('#e3dee9'), plastic: '#c9c2d0', lensRing: '#e0dae6', sensor: '#746a7e' },
  { id: 'starlight', body: light('#e7e2db'), plastic: '#d2cabf', lensRing: '#e8e2d8', sensor: '#857a6b' },
  { id: 'space-gray', body: light('#767478'), plastic: '#6d6b6f', lensRing: '#8f8d92', sensor: '#1f1f21' },
]

const PRO = {
  corner: { radius: 14.4, extent: 20.5 },
  volume: { length: 10.06, width: 2.26 },
  speakers: { diameter: 1.6, pitch: 2.34 },
  island: {
    kind: 'island',
    size: 26.81,
    radius: 7.8,
    flare: 2.3,
    lens: { x: -6, y: 6.01, r: 5.415 },
    lidar: { x: -6, y: -6.01, r: 4.2 },
    flash: { x: 6.79, y: 0, r: 3.35 },
    light: { x: 6.79, y: 8.11, r: 1.8 },
    mic: { x: 6.79, y: -7.94, r: 0.86 },
  },
} as const

const AIR = {
  corner: { radius: 12.8, extent: 18.7 },
  volume: { length: 10.06, width: 2.56 },
  speakers: { diameter: 1.76, pitch: 2.565 },
  turret: { kind: 'turret', radius: 5.945, height: 2.08, flare: 2.515, glass: 4.93 },
} as const

export const TABLET_SPECS: Record<string, TabletSpec> = {
  'ipad-pro-13': {
    corner: PRO.corner,
    glassRadius: 13.5,
    active: { w: 198.14, h: 264.19, radius: 5.77 },
    frontCamera: { x: 103.06, y: 8.65 },
    midline: 2.59,
    top: { x: 87.75, length: 12.06, width: 2.26 },
    volume: { ...PRO.volume, y: [116.43, 104.37] },
    speakers: {
      ...PRO.speakers,
      top: [[-72.69, 14], [42.28, 14]],
      bottom: [[-72.69, 14], [42.28, 14]],
    },
    charger: { length: 25.53, width: 2.99 },
    mics: { top: 0, side: -116.43 },
    antenna: { x: [31.44, 33.24], y: [126.11, 127.91], inset: [1.86, 3.66] },
    connector: { y: -128.79, pitch: 5.27, opening: 4.26 },
    rear: { ...PRO.island, x: -87.73, y: 120.75, height: 1.69 },
    finishes: PRO_FINISHES,
  },
  'ipad-pro-11': {
    corner: PRO.corner,
    glassRadius: 13.3,
    active: { w: 160.13, h: 232.32, radius: 5.77 },
    frontCamera: { x: 84.05, y: 8.65 },
    midline: 2.65,
    top: { x: 68.74, length: 12.06, width: 2.26 },
    volume: { ...PRO.volume, y: [100.49, 88.43] },
    speakers: {
      ...PRO.speakers,
      top: [[-53.68, 14], [23.27, 14]],
      bottom: [[-53.68, 14], [23.27, 14]],
    },
    charger: { length: 25.51, width: 2.99 },
    mics: { top: 0, side: -100.49 },
    antenna: { x: [12.43, 14.23], y: [110.2, 112], inset: [1.86, 3.66] },
    connector: { y: -112.85, pitch: 5.27, opening: 4.26 },
    rear: { ...PRO.island, x: -68.72, y: 104.81, height: 1.45 },
    finishes: PRO_FINISHES,
  },
  'ipad-air-13': {
    corner: AIR.corner,
    glassRadius: 11.9,
    active: { w: 196.61, h: 262.27, radius: 3.5 },
    frontCamera: { x: 103.28, y: 9.5 },
    midline: 3.07,
    top: { x: 86.25, length: 17.12, width: 4, sensor: true },
    volume: { ...AIR.volume, y: [115.81, 103.75] },
    speakers: {
      ...AIR.speakers,
      top: [[-72, 12], [43.79, 12]],
      bottom: [[-72, 12], [43.79, 12]],
    },
    charger: { length: 25.5, width: 2.99 },
    connector: { y: -128.33, pitch: 4.97, opening: 3.96 },
    rear: { ...AIR.turret, x: -94.81, y: 127.64, mic: { x: -94.81, y: 112.71, r: 0.5 } },
    finishes: AIR_FINISHES,
  },
  'ipad-air-11': {
    corner: AIR.corner,
    glassRadius: 11.9,
    active: { w: 157.44, h: 226.56, radius: 3.5 },
    frontCamera: { x: 84.77, y: 9.5 },
    midline: 3.07,
    top: { x: 68.01, length: 17.12, width: 4, sensor: true },
    volume: { ...AIR.volume, y: [99.3, 87.24] },
    speakers: {
      ...AIR.speakers,
      top: [[-61.04, 12], [32.82, 9]],
      bottom: [[-61.04, 12], [32.82, 12]],
    },
    charger: { length: 25.5, width: 3.11 },
    connector: { y: -111.82, pitch: 4.97, opening: 3.96 },
    rear: { ...AIR.turret, x: -76.57, y: 111.13, mic: { x: -76.57, y: 96.2, r: 0.5 } },
    finishes: AIR_FINISHES,
  },
}
