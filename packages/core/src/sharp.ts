import { evaluateShot } from './anim'
import { lensToFov } from './camera'
import { deviceInfo } from './catalog'
import { deviceToWorld, projector, shotFraming, standing } from './framing'
import type { Shot } from './schema'

/** How much blur the words on a screen can take. */

/** Height of a line of small print on any screen, in world units. Phones show it at 15 points, laptops at 13 pixels. */
const PRINT = 0.025
/** Largest radius of blur at which it can be read, as a share of its height. */
const LEGIBLE = 0.14
/** Radius of the blur a strength of 1 gives something twice as far away as the focus, as a share of the frame's height. */
const PER_STRENGTH = 0.02
const CORNERS = [-0.9, 0.9]

/**
 * Limits the blur of the lens so that the small print in every corner of a
 * screen can be read. What is further behind stays soft. A close-up without all
 * of the screen is there for its blur, and what is animated or painted on is
 * meant as well.
 */
export function readable(shot: Shot, deviceId: string, aspect: number): Shot {
  const { focus } = shot
  if (!focus.enabled || focus.mode !== 'lens' || shot.tracks['focus.strength']) return shot
  const now = evaluateShot(shot, 0)
  const device = standing(now).find((d) => d.id === deviceId)
  if (!device) return shot
  const framing = shotFraming(shot, aspect)
  const project = projector(now.camera, framing)
  const { size, anchor, family } = deviceInfo(device.model)
  const [w, h, d] = size.map((v) => v / 200)
  // A laptop shows its screen at the back of its box, everything else at the front.
  const z = anchor[2] + (family === 'laptop' ? -d : d)
  const at = (x: number, y: number) => project(deviceToWorld(device, [anchor[0] + x * w, anchor[1] + y * h, z]))
  const corners = CORNERS.flatMap((x) => CORNERS.map((y) => at(x, y)))
  if (corners.some((p) => p.depth <= 0 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1)) return shot
  const sharp = focus.target === 'distance' ? focus.distance * framing.radius : at(0, 0).depth
  const slope = Math.tan(lensToFov(now.camera.lens) / 2)
  const most = corners.map(({ depth }) => {
    const print = PRINT / (2 * slope * depth)
    const off = Math.max(0, Math.abs(depth - sharp) - (focus.range * framing.radius) / 2) / depth
    return (LEGIBLE * print) / (PER_STRENGTH * off)
  })
  const strength = Math.floor(Math.min(focus.strength, ...most) * 10) / 10
  return strength < focus.strength ? { ...shot, focus: { ...focus, strength } } : shot
}
