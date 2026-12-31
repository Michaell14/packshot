import { evaluateShot } from './anim'
import { deviceInfo } from './catalog'
import { sameComposition } from './formats'
import type { DeviceInstance, Shot } from './schema'
import { CLOSE, type Hardware, closestFinish, everyShape, exchange, isAlike, takePlace } from './swap'

/** Other hardware for somebody who asks for it, in the panel or through an assistant. */

/** Moves the camera for hardware that is alone in the picture, so that a phone is not lost where a laptop was. */
function inItsPlace(before: Shot, after: Shot, deviceId: string, aspect: number): Shot {
  const t = Object.keys(before.tracks).length ? before.duration / 2 : 0
  if (before.devices.length > 1 || evaluateShot(before, t).camera.zoom >= CLOSE) return after
  return takePlace(before, after, deviceId, aspect, t)
}

/** A lid stops where the hinge does. */
export function withinReach(d: DeviceInstance): DeviceInstance {
  const { maxLid = 180 } = deviceInfo(d.model)
  return d.pose.lid > maxLid ? { ...d, pose: { ...d.pose, lid: maxLid } } : d
}

/**
 * Pictures as they were before their hardware was exchanged, by the camera that was set for the new one. Whoever tries
 * one model after another gives each of them the place of the first. What every change loses would add up otherwise, and
 * the way back to the first model would not lead back to its picture.
 */
const origins = new WeakMap<Shot['camera'], { deviceId: string; before: Shot; after: Shot }>()

/** Tracks that say where devices and camera are, and how large the set around them is. */
const PLACE = /^((camera|devices\.[^.]+\.(position|rotation|scale|pose))\.|set\.scale$)/
const tracksOf = (shot: Shot, place: boolean) =>
  Object.fromEntries(Object.entries(shot.tracks).filter(([path]) => PLACE.test(path) === place))

const stance = ({ model, position, rotation, scale, pose, orientation, grounded }: DeviceInstance) => ({
  model,
  position,
  rotation,
  scale,
  pose,
  orientation,
  grounded,
})
/** All that would have to be undone by hand to get back. */
const staging = (shot: Shot) =>
  JSON.stringify([shot.set.id, shot.devices.map((d) => [d.id, d.visible, stance(d)]), tracksOf(shot, true), shot.compositions])

/** The shot with the hardware it had before somebody began to try others, as long as nothing was moved since. */
function untried(shot: Shot, deviceId: string): Shot {
  const known = origins.get(shot.camera)
  if (known?.deviceId !== deviceId || staging(known.after) !== staging(shot)) return shot
  const { before, after } = known
  const [was, is] = [before, after].map((s) => s.devices.find((d) => d.id === deviceId)!)
  // A window takes its finish from the page in it. Any other that is new was picked.
  const kept = (d: DeviceInstance) => d.finish === is.finish || d.model === 'browser'
  const back = (d: DeviceInstance) => ({
    ...d,
    ...stance(was),
    finish: kept(d) ? was.finish : closestFinish(d, was.model),
  })
  return {
    ...shot,
    camera: before.camera,
    compositions: before.compositions,
    fitted: before.fitted && sameComposition(after, shot),
    turned: before.turned,
    focus: shot.focus === after.focus ? before.focus : shot.focus,
    background: shot.background === after.background ? before.background : shot.background,
    set: shot.set.scale === after.set.scale ? { ...shot.set, scale: before.set.scale } : shot.set,
    devices: shot.devices.map((d) => (d.id === deviceId ? back(d) : d)),
    tracks: { ...tracksOf(shot, false), ...tracksOf(before, true) },
  }
}

/**
 * Exchanges a device in every shape of the frame, and gives the new one its place in the picture. `dress` is what else
 * is to change about it.
 */
export function exchangeDevice(
  shot: Shot,
  deviceId: string,
  hardware: Hardware,
  aspect: number,
  dress = (d: DeviceInstance) => d,
): Shot {
  const now = shot.devices.find((d) => d.id === deviceId)
  if (!now) return shot
  // The way it is held now, which it may not have been when somebody began to try others.
  const wanted = { ...hardware, orientation: hardware.orientation ?? now.orientation }
  const same = isAlike(now, wanted)
  const from = same ? shot : untried(shot, deviceId)
  const known = from.devices.some((d) => d.id === deviceId && isAlike(d, wanted))
  const next = everyShape(from, aspect, (s, a) => {
    const swapped = exchange(s, deviceId, wanted, a)
    const devices = swapped.devices.map((d) => (d.id === deviceId ? withinReach(dress(d)) : d))
    return known ? { ...swapped, devices } : inItsPlace(s, { ...swapped, devices }, deviceId, a)
  })
  if (same) return next
  // Each shape got a camera of its own. To fit this one again from another would move it with the next edit of anything.
  const placed = known ? next : { ...next, fitted: false }
  origins.set(placed.camera, { deviceId, before: from, after: placed })
  return placed
}
