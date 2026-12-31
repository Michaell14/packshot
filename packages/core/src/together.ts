import { MIDDLE, coverage } from './coverage'
import { deviceInfo } from './catalog'
import type { DeviceFamily } from './devices/types'
import { compositionOf, isHome, sharedTurn, withComposition } from './formats'
import { zoomToKeep } from './inside'
import { addBeside } from './room'
import type { Camera, DeviceInstance, Shot, Vec3 } from './schema'
import { type Size, familyFor } from './suit'
import { reframe, readableZoom } from './swap'
import { RAD, clamp } from './vec'

/** The picture everybody makes for a launch: the same product on a big screen, with a small one in front of it. */

/** Hardware that shares a picture, from the back to the front. */
const DEPTH: DeviceFamily[] = ['display', 'laptop', 'tablet', 'phone']

/** How far in front the hardware of a picture stands. -1 for what does not share a picture. */
export const standsAt = (size: Size) => DEPTH.indexOf(familyFor(size))

/** Whether two pictures were made for hardware of different sizes, like a website and a phone screenshot. */
export function goTogether(a: Size, b: Size): boolean {
  const [one, two] = [standsAt(a), standsAt(b)]
  return one >= 0 && two >= 0 && one !== two && Math.min(one, two) <= DEPTH.indexOf('laptop')
}

const depthOf = ({ model }: DeviceInstance) => DEPTH.indexOf(deviceInfo(model).family)

/** Angles this picture is good from. */
const YAW = 30
const PITCH = [7, 15] as const
/** Most blur that leaves the words on both screens readable. */
const SOFTEST = 0.8

const moves = ({ tracks }: Shot) => Object.keys(tracks).some((p) => p.startsWith('camera.') || p.startsWith('devices.'))

/**
 * Adds a device to a shot of one other, the smaller of them standing in front
 * of a lower corner of the bigger, where it hides least of what that one shows.
 * Backdrop, light and words stay as they are. The camera goes to a height both
 * look good from and shows them as large as they fit. A shot that moves keeps
 * its camera and gets the device beside the other.
 */
export function standTogether(shot: Shot, added: DeviceInstance, aspect: number): Shot {
  const [first] = shot.devices
  if (!first || shot.devices.length > 1 || moves(shot) || depthOf(first) === depthOf(added)) return addBeside(shot, added, aspect)
  // They stand for one side to look from. A turn that filled a frame with the first of them is not it.
  const home = shot.compositions.find((c) => c.home)
  const { camera } = home ? withComposition(shot, home) : shot
  const next = { ...composed(shot, added, aspect, camera), turned: isHome(shot) && shot.turned }
  const compositions = shot.compositions.map((c) => {
    const { camera: own } = compositionOf(composed(withComposition(shot, c), added, c.aspect, camera), c.aspect)
    return sharedTurn({ ...c, camera: own, turned: c.home && c.turned }, next)
  })
  return { ...next, compositions }
}

function composed(shot: Shot, added: DeviceInstance, aspect: number, from: Camera): Shot {
  const [back, front] = [shot.devices[0], added].toSorted((a, b) => depthOf(a) - depthOf(b))
  const turn = clamp(from.yaw - 360 * Math.round(from.yaw / 360), -YAW, YAW)
  // The far end of the big screen is the smaller half of it in the picture. That is the one to give away.
  const side = turn > 0 ? -1 : 1
  const devices = [
    { ...back, position: [0, 0, 0] as Vec3, rotation: [0, 0, 0] as Vec3 },
    { ...front, position: corner(back, front, side, turn), rotation: [0, turn * 0.7, 0] as Vec3, grounded: true },
  ]
  const camera = { ...shot.camera, yaw: turn, pitch: clamp(from.pitch, ...PITCH), roll: 0, zoom: 0.5, panX: 0, panY: 0, panZ: 0 }
  // Both have to be read, and one is well in front of the other.
  const focus = { ...shot.focus, target: 'auto' as const, deviceId: null, strength: Math.min(shot.focus.strength, SOFTEST) }
  const loose: Shot = { ...shot, devices, camera, focus }
  const { halfWidth, halfHeight } = coverage(loose, aspect)
  const close = { ...loose, camera: { ...camera, zoom: (0.9 * camera.zoom) / Math.max(halfWidth, halfHeight) } }
  const framed = reframe(close, aspect, MIDDLE)
  const zoom = zoomToKeep({ shot, aspect }, { shot: framed, aspect }, [0], 0.5)
  return zoom < 1 ? { ...framed, camera: { ...framed.camera, zoom: readableZoom(framed.camera.zoom * zoom) } } : framed
}

/** In front of a lower corner of the big device. */
function corner(back: DeviceInstance, front: DeviceInstance, side: 1 | -1, yaw: number): Vec3 {
  const [big, small] = [back, front].map((d) => deviceInfo(d.model))
  const [w, , d] = big.size.map((v) => (v / 100) * back.scale)
  const width = (small.size[0] / 100) * front.scale
  // Laptops stand on their hinge, with the keyboard in front of it. Under a display there is room beside the foot.
  const laptop = big.family === 'laptop'
  // From the side the two drift apart, although they stand as close as before.
  const x = side * (laptop ? w / 2 - width * (0.2 + 1.3 * Math.abs(Math.sin(yaw * RAD))) : w * 0.34)
  const z = (laptop ? big.anchor[2] * back.scale + d / 2 : d / 2) + width * 0.45
  return [x, 0, z].map((v) => Number(v.toFixed(3)) + 0) as Vec3
}
