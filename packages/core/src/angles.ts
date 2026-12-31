import { evaluateShot } from './anim'
import { resolveCamera } from './camera'
import { deviceInfo } from './catalog'
import { showsDevice, steppedTo } from './coverage'
import { groundHeight, shotFraming } from './framing'
import { zoomToKeep } from './inside'
import type { Camera, DeviceInstance, Shot, Vec3 } from './schema'
import { approached, canLie, isLying, tidied } from './swap'
import { RAD, clamp } from './vec'

/** Going to a viewpoint with a name, for the hardware that is in the shot and what it stands on. */

export interface Viewpoint {
  camera: Partial<Camera>
  /**
   * `flat` lays devices on their backs, and `high` leans a phone or tablet back, the way one is photographed on a table.
   * `low` goes as far down as the ground lets it. Without one of them devices stand.
   */
  as?: 'flat' | 'high' | 'low'
}

/** A phone on a table, seen by whoever stands in front of it. */
const ON_TABLE = { tilt: -72, camera: { yaw: -34, pitch: 28 } }
/** How far a camera close to the ground is above it, as its height over its distance. About three degrees. */
const CLOSE_TO_GROUND = 0.052
/** The part of the picture that a device takes up, across and down. In an upright one a laptop needs the width. */
const WIDTH = 0.72
const WIDTH_UPRIGHT = 0.84
const HEIGHT = 0.82

const still = (shot: Shot): Shot => ({ ...shot, tracks: {} })

/** Whether everything in a shot is something that people lay on a table. */
const isHeld = ({ devices }: Shot) => {
  const seen = devices.filter((d) => d.visible)
  return seen.length === 1 && ['phone', 'foldable', 'tablet'].includes(deviceInfo(seen[0].model).family)
}

const tipped = (d: DeviceInstance, tilt: number | null): DeviceInstance => {
  if (!canLie(d.model) || (tilt === null && !isLying(d))) return d
  const [, y, z] = d.rotation
  return d.rotation[0] === (tilt ?? 0) ? d : { ...d, rotation: [tilt ?? 0, y, z] as Vec3 }
}

/** The lowest a camera gets: under the middle of a phone, and never so far that it looks from below at what stands on a desk. */
function lowered(shot: Shot, aspect: number): Shot {
  let { pitch } = shot.camera
  if (shot.devices.some((d) => d.visible && !canLie(d.model))) pitch = Math.max(0, pitch)
  if (shot.set.id !== 'none') {
    const { anchor, radius } = shotFraming(shot, aspect)
    const { distance } = resolveCamera({ ...shot.camera, pitch: 0 }, anchor, radius, aspect)
    const sine = CLOSE_TO_GROUND - (anchor[1] + shot.camera.panY * radius - groundHeight(shot)) / distance
    pitch = Math.max(pitch, Math.asin(clamp(sine, -1, 1)) / RAD)
  }
  return { ...shot, camera: { ...shot.camera, pitch: Number(pitch.toFixed(1)) } }
}

/** Closer to the middle than this, in halves of the picture, nobody sees that something is not. The pan stays 0. */
const CENTRED = 0.04

/** Zooms and pans until the devices fill the middle of the picture. */
function filling(shot: Shot, aspect: number): Shot {
  const width = aspect < 1 ? WIDTH_UPRIGHT : WIDTH
  const off = (v: number) => (Math.abs(v) < CENTRED ? 0 : v)
  const next = approached(shot, aspect, 6, {
    larger: ({ halfWidth, halfHeight }) => Math.min(width / halfWidth, HEIGHT / halfHeight),
    off: ({ x, y }, zoom) => [off(x) * zoom, off(y) * zoom],
  })
  return tidied(next)
}

/**
 * A shot seen from a viewpoint, with its devices posed for it and as large as looks good, unless the viewpoint says how
 * close it is. Words that were clear of the devices still are. What moves is taken as it is at `t`, and stands still.
 */
export function seenFrom(shot: Shot, { camera, as }: Viewpoint, aspect: number, t = 0): Shot {
  const now = still(evaluateShot(shot, t))
  const table = as === 'high' && isHeld(now)
  const tilt = as === 'flat' ? -90 : table ? ON_TABLE.tilt : null
  const centred = { roll: 0, panX: 0, panY: 0, panZ: 0, zoom: 1 }
  let next: Shot = {
    ...now,
    devices: now.devices.map((d) => tipped(d, tilt)),
    camera: { ...now.camera, ...centred, ...camera, ...(table && ON_TABLE.camera) },
  }
  const fits = camera.zoom === undefined && showsDevice(now)
  // How low it may go depends on how far away it is, and how far away on what it sees from there.
  for (let i = 0; i < 3; i++) {
    if (as === 'low') next = lowered({ ...next, camera: { ...next.camera, pitch: camera.pitch ?? 0 } }, aspect)
    if (fits) next = filling(next, aspect)
  }
  if (!fits || !now.layers.some((l) => l.visible)) return next
  const zoom = zoomToKeep({ shot: now, aspect }, { shot: next, aspect }, [0], 0.5, { back: steppedTo })
  return zoom < 1 ? { ...next, camera: steppedTo(next.camera, zoom) } : next
}
