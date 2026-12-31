import {
  type Camera,
  type MotionRegion,
  type ProjectInput,
  type Shot,
  deviceToWorld,
  evaluateShot,
  motionLength,
  motionStops,
  shotFraming,
  withAutoMotion,
} from '@packshot/core'
import type { Focus, Frame, Still } from './compositor'
import { type Panel, add, cross, dot, scale, sub, viewOf } from './optics'
import type { Screen } from './scenes'
import { FINISH, assemble, laptopParts } from './still'

/**
 * The film on the page: one laptop, and a camera that visits the boxes someone
 * drew on its screen. The planner is the one the studio uses.
 */

/** Part of the screenshot, in fractions from its top left. */
export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** Width over height of the film, and of the screenshot it shows. */
export const FILM = 1.6
export const SHEET = 3024 / 1964
export const FPS = 30
export const PINK = '#dba6b4'
/** Where the lamp stands, in degrees from the opening camera round to the right. */
export const LAMP = 124
/** Low and small, for a shadow with an edge that runs out of the picture. The preview in the page draws the same one. */
const KEY = { elevation: 23, softness: 0.06 }
/** What the lamp gives of all the light on the paper. */
const SHARE = 0.36
/** Seconds to rest on a box. */
const HOLD = 1.1

const CAMERA: Camera = {
  yaw: 0,
  pitch: 13,
  roll: 0,
  zoom: 1.08,
  panX: -0.01,
  // Aims at the screen, not at the middle of the laptop, so the film opens with the screen in focus.
  panY: -0.127,
  panZ: -0.463,
  lens: 60,
  shake: 0,
}

const LAPTOP = {
  id: 'laptop',
  model: 'macbook-pro-14',
  finish: 'space-black',
  position: [0, 0, 0] as [number, number, number],
  rotation: [0, -24, 0] as [number, number, number],
  scale: 1,
  orientation: 'portrait' as const,
  pose: { lid: 112 },
}

const FOCUS = { enabled: true, mode: 'lens' as const, strength: 3, range: 0 }
const MOTION = { style: 'glide', fill: 0.74, drama: 0.55, pullOut: true }

/** What the planner reads of a shot. A parsed one would cost the page the whole schema. */
const opening = {
  duration: 1,
  camera: CAMERA,
  devices: [LAPTOP],
  focus: { ...FOCUS, target: 'auto', deviceId: null, point: [0, 0, 0] },
  motion: { ...MOTION, areas: [] },
  lighting: { key: KEY },
  tracks: {},
  compositions: [],
} as unknown as Shot

export const filmStill = (): Still => assemble(opening, FILM, [laptopParts(opening.devices[0])], SHARE)

function regionOf({ point, normal, up, width, height }: Panel, { x, y, w, h }: Box): MotionRegion {
  const right = cross(up, normal)
  const center = add(point, add(scale(right, (x + w / 2 - 0.5) * width), scale(up, (0.5 - y - h / 2) * height)))
  return {
    center,
    normal,
    up,
    width: w * width,
    height: h * height,
    hold: HOLD,
    deviceId: LAPTOP.id,
    screen: { center: point, width, height },
  }
}

export interface Plan {
  shot: Shot
  /** When the camera rests on each box. */
  stops: { from: number; to: number }[]
}

export function planFilm(still: Still, boxes: readonly Box[]): Plan {
  const framing = { ...shotFraming(opening, FILM), floor: still.ground, fps: FPS }
  const regions = boxes.map((box) => regionOf(still.bodies[0].screen!, box))
  if (!regions.length) return { shot: { ...opening, duration: 4 }, stops: [] }
  const duration = Math.ceil(motionLength(opening, framing, regions) * FPS) / FPS
  const shot = { ...opening, duration }
  return { shot: withAutoMotion(shot, framing, regions), stops: motionStops(shot, framing, regions) }
}

/** What the camera sees at a moment, and where it is focused. */
export function frameAt({ shot }: Plan, time: number): Frame {
  const view = viewOf(shot, FILM, time)
  return { view, aspect: FILM, focus: focusAt(shot, view, time) }
}

function focusAt(shot: Shot, view: Frame['view'], time: number): Focus {
  const { focus } = evaluateShot(shot, time)
  const { strength, range, target, point } = focus
  const { radius } = shotFraming(shot, FILM)
  if (target !== 'point') return { strength, range: range * radius, distance: view.distance }
  const spot = deviceToWorld(LAPTOP, point)
  return { strength, range: range * radius, distance: dot(sub(spot, view.eye), view.forward) }
}

export function filmProject({ shot }: Plan, boxes: readonly Box[], { fit, background, ...screen }: Screen): ProjectInput {
  const { target, deviceId, point } = shot.focus
  return {
    canvas: { width: 1920, height: 1200, fps: FPS },
    assets: [{ kind: 'image', ...screen }],
    shots: [
      {
        id: 'film',
        duration: shot.duration,
        camera: CAMERA,
        devices: [{ ...LAPTOP, screen: { assetId: screen.id, fit, background, glow: 0 } }],
        focus: { ...FOCUS, target, deviceId, point },
        background: { color: PINK },
        set: { id: 'cyclorama', color: PINK },
        lighting: { rig: 'softbox', key: { ...KEY, azimuth: LAMP, intensity: 4.5 } },
        effects: FINISH,
        motion: { ...MOTION, areas: boxes.map((b, i) => ({ id: `box-${i + 1}`, deviceId: LAPTOP.id, ...b, hold: HOLD })) },
        tracks: shot.tracks,
      },
    ],
  }
}
