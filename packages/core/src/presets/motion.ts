import type { Preset } from './types'

/** How a style of camera work behaves. `autoMotion` turns these numbers into moves. */
export interface MotionStyle extends Preset {
  /** Seconds to cover one unit of perceived distance, and the limits either side. */
  pace: number
  travel: [number, number]
  /** How long the move takes to get going and to settle, as curve handle lengths. */
  out: number
  in: number
  /** Lean away from facing the screen, in degrees at full drama. */
  yaw: number
  pitch: number
  /** `counter` turns to an area from the middle, `with` leans over from its own side, `sweep` never stops turning. */
  side: 'counter' | 'with' | 'sweep'
  /** What keeps moving while the camera rests: closing in, turning, sliding past. Per second. */
  creep: number
  swing: number
  slip: number
  /** Pulls back on the way between areas, more the further apart they are. */
  lift: number
  /** Rise over the subject halfway through a move, in degrees at full drama. */
  arc: number
  /** Roll against the direction of travel. */
  bank: number
  /** Turning starts before the move and settles after it, as a fraction of the travel time. */
  lead: number
  follow: number
  /** Seconds the focus puller runs behind. */
  lag: number
  /** Arrive slightly wrong, then correct. */
  settle?: { time: number; zoom: number; shift: number }
  lens?: number
  /** Multiplies lens blur while on an area. */
  blur?: number
  shake?: number
}

const STYLES: MotionStyle[] = [
  {
    id: 'glide',
    name: 'Glide',
    description: 'Long soft arcs from area to area. The safe, polished choice.',
    pace: 0.95,
    travel: [0.8, 2.4],
    out: 0.55,
    in: 0.7,
    yaw: 34,
    pitch: 14,
    side: 'counter',
    creep: 0.03,
    swing: 2,
    slip: 0,
    lift: 0.5,
    arc: 7,
    bank: 3,
    lead: 0.1,
    follow: 0.22,
    lag: 0.12,
  },
  {
    id: 'front',
    name: 'Straight on',
    description: 'Clean pans and zooms facing the screen. Best for demos where people read along.',
    pace: 0.8,
    travel: [0.6, 1.7],
    out: 0.6,
    in: 0.75,
    yaw: 0,
    pitch: 0,
    side: 'counter',
    creep: 0.012,
    swing: 0,
    slip: 0,
    lift: 0.45,
    arc: 0,
    bank: 0,
    lead: 0,
    follow: 0,
    lag: 0.06,
  },
  {
    id: 'punch',
    name: 'Punch',
    description: 'Fast cuts of movement that land hard and hold still. For launch clips with a beat.',
    pace: 0.42,
    travel: [0.3, 0.65],
    out: 0.7,
    in: 0.85,
    yaw: 18,
    pitch: 8,
    side: 'counter',
    creep: 0.012,
    swing: 0.4,
    slip: 0,
    lift: 0,
    arc: 0,
    bank: 0,
    lead: 0,
    follow: 0,
    lag: 0.04,
    settle: { time: 0.3, zoom: 1.07, shift: 0 },
  },
  {
    id: 'orbit',
    name: 'Orbit',
    description: 'One continuous turn around the device that visits each area on the way.',
    pace: 1.15,
    travel: [1, 2.8],
    out: 0.45,
    in: 0.5,
    yaw: 52,
    pitch: 16,
    side: 'sweep',
    creep: 0.02,
    swing: 0,
    slip: 0,
    lift: 0.35,
    arc: 6,
    bank: 1.5,
    lead: 0,
    follow: 0,
    lag: 0.15,
  },
  {
    id: 'macro',
    name: 'Macro drift',
    description: 'A long lens sliding slowly past the pixels at a steep angle. Shallow focus, lots of texture.',
    pace: 1.6,
    travel: [1.4, 3.4],
    out: 0.5,
    in: 0.55,
    yaw: 78,
    pitch: 30,
    side: 'with',
    creep: 0.02,
    swing: 2.5,
    slip: 0.07,
    lift: 0.15,
    arc: 0,
    bank: 2,
    lead: 0.12,
    follow: 0.2,
    lag: 0.3,
    lens: 110,
    blur: 1.8,
  },
  {
    id: 'handheld',
    name: 'Handheld',
    description: 'An operator finding the shot: quick reframes, small corrections, a living frame.',
    pace: 0.8,
    travel: [0.6, 1.5],
    out: 0.4,
    in: 0.7,
    yaw: 30,
    pitch: 12,
    side: 'with',
    creep: 0.01,
    swing: 1.2,
    slip: 0,
    lift: 0.1,
    arc: 4,
    bank: 6,
    lead: 0.05,
    follow: 0.3,
    lag: 0.26,
    settle: { time: 0.45, zoom: 0.94, shift: 0.07 },
    lens: 50,
    shake: 0.4,
  },
  {
    id: 'flyover',
    name: 'Flyover',
    description: 'Low over the interface with a wide lens, climbing between areas and diving into the next.',
    pace: 1.15,
    travel: [1.1, 2.8],
    out: 0.55,
    in: 0.6,
    yaw: 18,
    pitch: -48,
    side: 'with',
    creep: 0.045,
    swing: 2.5,
    slip: 0.03,
    lift: 1,
    arc: 26,
    bank: 9,
    lead: 0.06,
    follow: 0.12,
    lag: 0.18,
    lens: 32,
  },
]

/** Camera styles for auto-motion, as shown in the UI. */
export const MOTION_STYLES: Preset[] = STYLES.map(({ id, name, description }) => ({ id, name, description }))

export const motionStyle = (id: string) => STYLES.find((s) => s.id === id) ?? STYLES[0]
