import { type Camera, fitDistance, lensToFov, projector, shotFraming, type Vec3, type Viewpoint } from '@packshot/core'
import { getEngine } from '@/store/engine'
import { type EditorState, currentShot, useEditor, valueAt } from '@/store/store'

/**
 * Camera moves in the document's own units: degrees and frame radii.
 * Everything here is pure, so the same maths serves mouse, touch and keys.
 */

const RAD = Math.PI / 180
const FIELDS = ['yaw', 'pitch', 'roll', 'zoom', 'panX', 'panY', 'panZ', 'lens'] as const

export type View = Pick<Camera, (typeof FIELDS)[number]>
export type Move = Partial<View>

export const ZOOM = { min: 0.1, max: 24 }

/** The camera as it looks at the playhead, animation included. */
export function currentView(s: EditorState = useEditor.getState()): View {
  return Object.fromEntries(FIELDS.map((f) => [f, valueAt(s, `camera.${f}`)])) as View
}

export const viewOf = (camera: Camera): View => Object.fromEntries(FIELDS.map((f) => [f, camera[f]])) as View

/** Prefixes fields so they can be written with `setValue`. */
export const cameraPaths = (move: Move) =>
  Object.fromEntries(Object.entries(move).map(([k, v]) => [`camera.${k}`, v])) as Record<string, number>

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
/** Six digits keep files readable without ever being visible. */
const tidy = (v: number) => Number(v.toFixed(6)) + 0

/** Screen axes in world space, matching `resolveCamera`. */
function axes({ yaw, pitch, roll }: View) {
  const y = yaw * RAD
  const p = pitch * RAD
  const c = Math.cos(roll * RAD)
  const s = Math.sin(roll * RAD)
  const right = [Math.cos(y), 0, -Math.sin(y)]
  const up = [-Math.sin(y) * Math.sin(p), Math.cos(p), -Math.cos(y) * Math.sin(p)]
  return {
    right: right.map((r, i) => r * c - up[i] * s),
    up: up.map((u, i) => u * c + right[i] * s),
  }
}

/** Distance to the target, and half the frame height there, in frame radii. */
function reach(v: View, aspect: number) {
  const fov = lensToFov(v.lens)
  const distance = fitDistance(1, fov, aspect) / v.zoom
  return { distance, half: distance * Math.tan(fov / 2) }
}

function shift(v: View, x: number, y: number): Move {
  const { right, up } = axes(v)
  const [panX, panY, panZ] = [v.panX, v.panY, v.panZ].map((p, i) => tidy(p + right[i] * x + up[i] * y))
  return { panX, panY, panZ }
}

/** `dx` and `dy` are screen pixels. Close-ups turn more slowly, so details stay easy to frame. */
export function orbit(v: View, dx: number, dy: number): Move {
  const speed = 0.32 / Math.max(1, v.zoom) ** 0.6
  return { yaw: tidy(v.yaw - dx * speed), pitch: tidy(clamp(v.pitch + dy * speed, -89.9, 89.9)) }
}

/** Slides the picture by a fraction of the frame height, one to one with the pointer. */
export function pan(v: View, dx: number, dy: number, aspect: number): Move {
  const { half } = reach(v, aspect)
  return shift(v, -dx * 2 * half, dy * 2 * half)
}

/**
 * Zooms while whatever is under the cursor stays under it, at any depth.
 * `x` and `y` run from the centre of the frame in half heights, y up.
 */
export function zoomAt(v: View, zoom: number, x: number, y: number, aspect: number): Move {
  const next = clamp(zoom, ZOOM.min, ZOOM.max)
  const a = reach(v, aspect)
  const b = reach({ ...v, zoom: next }, aspect)
  return { zoom: tidy(next), ...shift(v, x * (a.half - b.half), y * (a.half - b.half)) }
}

/** Zoom and pan that show everything from the current angle. */
export function fit(v: View): Move {
  const shot = currentShot(useEditor.getState())
  const centred = { zoom: 1, panX: 0, panY: 0, panZ: 0 }
  const scene = getEngine()?.framing()
  // Zoom 1 is defined as a comfortable fit of the first device.
  if (!scene || shot.devices.filter((d) => d.visible).length < 2) return centred
  const { min, max } = scene.bounds
  const corners = Array.from({ length: 8 }, (_, i): Vec3 => [i & 1, i & 2, i & 4].map((b, k) => (b ? max : min)[k]) as Vec3)
  const framing = shotFraming(shot, scene.aspect)
  const pans = min.map((m, i) => ((m + max[i]) / 2 - framing.anchor[i]) / framing.radius)
  let next = { ...v, ...centred, panX: pans[0], panY: pans[1], panZ: pans[2] }
  for (let i = 0; i < 8; i++) {
    const project = projector({ ...shot.camera, ...next }, framing)
    const points = corners.map(project)
    const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)]
    const [left, right, bottom, top] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    const { half } = reach(next, scene.aspect)
    next = { ...next, ...shift(next, ((left + right) / 2) * half * scene.aspect, ((bottom + top) / 2) * half) }
    next.zoom *= 0.86 / Math.max((right - left) / 2, (top - bottom) / 2)
  }
  const { zoom, panX, panY, panZ } = next
  return { zoom: tidy(zoom), panX, panY, panZ }
}

export interface Angle {
  id: string
  name: string
  view: Move
  /** What it does with the devices and the ground under them. */
  as?: Viewpoint['as']
}

export const ANGLES: Angle[] = [
  { id: 'front', name: 'Front', view: { yaw: 0, pitch: 0 } },
  { id: 'left', name: 'Left', view: { yaw: -32, pitch: 12 } },
  { id: 'right', name: 'Right', view: { yaw: 32, pitch: 12 } },
  { id: 'side', name: 'Side', view: { yaw: 72, pitch: 4 } },
  { id: 'high', name: 'High', view: { yaw: 0, pitch: 48 }, as: 'high' },
  { id: 'low', name: 'Low', view: { yaw: 24, pitch: -14 }, as: 'low' },
  { id: 'macro', name: 'Macro', view: { yaw: 38, pitch: 16, zoom: 3.4, lens: 100 } },
  { id: 'flat', name: 'Flat lay', view: { yaw: 0, pitch: 89.9 }, as: 'flat' },
]
