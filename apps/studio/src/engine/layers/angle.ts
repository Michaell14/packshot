import {
  type Camera,
  type DeviceInstance,
  type Shot,
  type Vec3,
  evaluateShot,
  isLying,
  lensToFov,
  projector,
  shotFraming,
  standing,
} from '@packshot/core'
import { MathUtils } from 'three'
import type { Freedom, Sight, Turn } from './turn'
import { type Point, bodyOf, boundsOf, halfOf, hull, pageOf, surfaceOf } from './view'

/** How far a scene lets the camera go around its device, and what that looks like from there. */

const { DEG2RAD } = MathUtils

/** Sets that look alike from all around. The others have an edge, a wall or a lamp that a turn could bring in. */
export const OPEN = new Set(['none', 'cyclorama', 'floor', 'fabric'])
/** Those without a horizon, however low the camera is. */
const SEAMLESS = new Set(['none', 'cyclorama'])
/** Degrees that a horizon stays above the picture for a camera that leans or rises. */
const ABOVE = 3

/** How far the camera may leave the angle it was given, or null if not at all. `now` is the shot at a moment. */
export function freedomOf(now: Shot): Freedom | null {
  const [device, second] = now.devices.filter((d) => d.visible)
  // Some moving backdrops come with a ground of their own, and a horizon.
  if (!device || second || !OPEN.has(now.set.id) || now.background.type === 'animated') return null
  const { pitch, lens: mm } = now.camera
  const level = !SEAMLESS.has(now.set.id) && pitch - lensToFov(mm) / DEG2RAD / 2 < ABOVE
  // Whoever stands upright would fall over in a picture that leans.
  const loose = !level && isLying(device)
  return { rise: loose, lean: loose }
}

/** What the only device of a shot looks like from other angles, at some moments, or as much of it as `part` says. */
export function sightsOf(shot: Shot, aspect: number, times: number[], part = (d: DeviceInstance) => bodyOf(d).flat()) {
  const framing = shotFraming(shot, aspect)
  const { w, h } = halfOf(aspect)
  const moments = times.flatMap((t) => {
    const now = evaluateShot(shot, t)
    const device = standing(now).find((d) => d.visible)
    if (!device) return []
    const page = pageOf(device)
    const [across, up] = [1, 2].map((i) => Math.hypot(...page[i].map((v, k) => v - page[0][k])))
    return [{ t, camera: now.camera, points: part(device), page, across, up }]
  })
  return (by: Turn): Sight[] =>
    moments.map(({ t, camera, points, page, across, up }) => {
      const project = projector(turnedBy(camera, by), framing, t)
      const see = (p: Vec3): Point => {
        const { x, y } = project(p)
        return [x * w, -y * h]
      }
      const outline = hull(points.map(see))
      const [corner, right, top] = page.map(see)
      // What one unit along the lines of the page and one up the page become, and the least that any unit on it does.
      const [ax, ay] = [(right[0] - corner[0]) / across, (right[1] - corner[1]) / across]
      const [ux, uy] = [(corner[0] - top[0]) / up, (corner[1] - top[1]) / up]
      const [size, sum] = [ax * uy - ay * ux, ax * ax + ay * ay + ux * ux + uy * uy]
      const least = Math.sqrt(Math.max(0, (sum - Math.sqrt(Math.max(0, sum * sum - 4 * size * size))) / 2))
      return {
        box: boundsOf(outline),
        area: surfaceOf([outline]),
        read: Math.sign(size) * least,
        slope: Math.atan2(-ay, ax) / DEG2RAD,
      }
    })
}

/** What something looks like when it fills a room, where how large its page is to read counts as much as its outline. */
export function inRoom({ box, area, read, slope }: Sight, [w, h]: readonly [number, number]): Sight {
  const k = Math.min(w / (box.x1 - box.x0), h / (box.y1 - box.y0))
  const at = { x0: box.x0 * k, y0: box.y0 * k, x1: box.x1 * k, y1: box.y1 * k }
  return { box: at, area: area * read ** 2 * k ** 4, read: read * k, slope }
}

export const ZERO: Turn = { yaw: 0, pitch: 0, roll: 0 }
export const turnedBy = <T extends Pick<Camera, keyof Turn>>(camera: T, { yaw, pitch, roll }: Turn): T => ({
  ...camera,
  yaw: camera.yaw + yaw,
  pitch: Math.min(89.9, camera.pitch + pitch),
  roll: camera.roll + roll,
})
