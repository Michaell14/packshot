import type { Camera, ProjectInput, Shot } from '@packshot/core'
import { deviceToWorld, fitDistance, lensToFov, shotFraming } from '@packshot/core'
import type { Still } from './compositor'
import type { Fit } from './screen'
import { FINISH, assemble, laptopParts, phoneParts } from './still'

/**
 * The photographs on the page as project files. The compositor, the 3D engine,
 * the link into the studio and the script that renders the plates all start
 * from these, so they show the same thing.
 */

/** Width over height of the plates. */
export const PLATE = 1.25
/** Narrower frames than these step back instead of cutting into the devices. */
const NARROWEST = { phone: 1, laptop: 1.2 }
/** Wider ones come closer, and show as much of the paper as the still of this shape that is cut to fit them. */
const WIDEST = { phone: 1.6, laptop: 2.1 }

export type Kind = 'phone' | 'laptop'

const camera = (over: Partial<Camera>): Camera => ({
  yaw: 0,
  pitch: 13,
  roll: 0,
  zoom: 0.9,
  panX: 0,
  panY: 0,
  panZ: 0,
  lens: 85,
  shake: 0,
  ...over,
})

const upright = { scale: 1, orientation: 'portrait' as const }

const SETS = {
  phone: {
    camera: camera({ pitch: 12, zoom: 0.9, panX: 0.42, panY: -0.01 }),
    devices: [
      { ...upright, id: 'front', model: 'iphone-17', finish: 'sage', position: [-0.36, 0, 0], rotation: [0, 26, 0] },
      { ...upright, id: 'back', model: 'iphone-17', finish: 'lavender', position: [0.9, 0, -1.5], rotation: [0, 210, 0] },
    ],
  },
  laptop: {
    camera: camera({ pitch: 14, lens: 102.4, zoom: 1.081 }),
    devices: [
      { ...upright, id: 'front', model: 'macbook-pro-14', finish: 'silver', position: [0, 0, 0], rotation: [0, 24, 0], pose: { lid: 112 } },
    ],
  },
} satisfies Record<Kind, { camera: Camera; devices: object[] }>

/** The lamp of the softbox rig stands at this angle when nothing is turned. */
const RIG = -40
const LAMP = { elevation: 24, softness: 0.14, intensity: 2.4 }
/** Share of the light on the paper that comes from the lamp and not from the room, measured on renders. */
const SHARE = 0.37
/**
 * How strong the blur is away from the spot in focus. Someone who brings a screenshot wants to read all of it, so for
 * that the lens is closed down far enough for one device to be sharp from corner to corner.
 */
const STRENGTH = { phone: 5, laptop: 6 }
const OWN = 2.2
export const strengthOf = (kind: Kind, own: boolean) => (own ? OWN : STRENGTH[kind])

export interface Look {
  kind: Kind
  /** Where the lamp stands, in degrees from the camera round to the right. */
  light: number
  paper: string
  /** Spot in focus: on a device, in its own frame, or at a distance from the camera in world units. */
  focus: { deviceId: string; point: [number, number, number] } | { distance: number }
}

export const PAPERS = [
  { name: 'Periwinkle', color: '#a9b8d8' },
  { name: 'Celadon', color: '#b9cbbd' },
  { name: 'Bone', color: '#d9d7cf' },
  { name: 'Tomato', color: '#d2552f' },
  { name: 'Forest', color: '#234c3b' },
]

/** What is sharp at first, on each device: where the title of a screenshot tends to be. */
export const SCREEN_POINT: Record<Kind, [number, number, number]> = {
  phone: [-0.1, 0.3, 0.0398],
  laptop: [0, 1.14, -0.476],
}

/** How the page opens. */
export const OPENING: Look = {
  kind: 'phone',
  light: 215,
  paper: PAPERS[0].color,
  focus: { deviceId: 'front', point: SCREEN_POINT.phone },
}

/** Lamp positions there is a plate for, evenly round the subject. */
export const LIGHTS = 12

/** Stands in for a parsed shot where only cameras, devices and the lamp matter. Parsing would cost the page 60 kB. */
const bare = (kind: Kind) => ({ ...SETS[kind], lighting: { key: LAMP }, tracks: {} }) as unknown as Shot

/** The device behind a body of the still, which run from back to front. */
export const deviceOf = (kind: Kind, body: number) => bare(kind).devices.toReversed()[body]

/** Where the lens is asked to focus, for a spot that sits on a device. */
export function worldOf(kind: Kind, focus: { deviceId: string; point: [number, number, number] }) {
  return deviceToWorld(bare(kind).devices.find((d) => d.id === focus.deviceId)!, focus.point)
}

export function stillOf(kind: Kind): Still {
  const shot = bare(kind)
  const parts =
    kind === 'phone'
      ? [phoneParts(deviceOf(kind, 0), 'back'), phoneParts(deviceOf(kind, 1), 'front')]
      : [laptopParts(deviceOf(kind, 0))]
  return assemble(shot, PLATE, parts, SHARE)
}

/** How far to step back on film of this shape, or below 1 how much closer to come. */
export const stepBack = (aspect: number, kind: Kind) =>
  Math.max(NARROWEST[kind] / aspect, Math.min(1, WIDEST[kind] / aspect))

/** What goes on the screen, and how. Without a `src` the studio looks for the file under its `id`. */
export interface Screen extends Fit {
  id: string
  name: string
  src?: string
  /** Its size in pixels. The studio cannot cut a picture without it. */
  width?: number
  height?: number
}

/** A project that says how large its picture is. */
export type Sized = ProjectInput & { canvas: { width: number; height: number } }

export function projectOf(look: Look, aspect: number, { fit, background, ...screen }: Screen, own = false): Sized {
  const { kind, light, paper, focus } = look
  const set = SETS[kind]
  const { radius } = shotFraming(bare(kind), aspect)
  const k = stepBack(aspect, kind)
  const lens = set.camera.lens / k
  // Another lens and another frame, but the camera stays where it is.
  const distance = fitDistance(radius, lensToFov(set.camera.lens), PLATE) / set.camera.zoom
  const zoom = fitDistance(radius, lensToFov(lens), aspect) / distance
  const height = 1600
  return {
    canvas: { width: Math.round((height * aspect) / 20) * 20, height },
    assets: [{ kind: 'image', ...screen }],
    shots: [
      {
        id: 'print',
        camera: { ...set.camera, lens, zoom },
        devices: set.devices.map((d) => ({
          ...d,
          position: d.position as [number, number, number],
          rotation: d.rotation as [number, number, number],
          screen: { assetId: d.id === 'front' ? screen.id : null, fit, background, glow: 0 },
        })),
        focus: {
          enabled: true,
          strength: strengthOf(kind, own) / k,
          ...('point' in focus
            ? { target: 'point', ...focus }
            : { target: 'distance', distance: focus.distance / radius }),
        },
        background: { color: paper },
        set: { id: 'cyclorama', color: paper },
        lighting: { rig: 'softbox', rotation: light - RIG, key: { ...LAMP, azimuth: RIG } },
        effects: FINISH,
      },
    ],
  }
}
