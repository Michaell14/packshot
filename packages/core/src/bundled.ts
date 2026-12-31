import { usedAssets } from './assets'
import { deviceInfo } from './catalog'
import { isTurned, screenSize } from './framing'
import { SAMPLES, type Sample } from './samples'
import { Asset, type DeviceInstance, type Project, type ScreenSettings, type Shot } from './schema'
import { isAlike } from './swap'

/** Which of the bundled screens goes on which device. */

const bySrc = new Map(SAMPLES.map((s) => [s.src, s]))

/** The bundled screen an asset shows, whatever id a template gave it. */
export const sampleOf = ({ src }: { src?: string }): Sample | undefined => (src ? bySrc.get(src) : undefined)

export const sampleAsset = ({ type, ...sample }: Sample): Asset => Asset.parse({ ...sample, kind: type })

interface Size {
  width: number
  height: number
}

/** How far two shapes are apart. Hardware on its side has the shape it has upright. */
const apart = (a: Size, b: Size) => {
  const [x, y] = [a, b].map(({ width, height }) => Math.abs(Math.log(width / height)))
  return Math.abs(x - y)
}

/** A sample as it was drawn for the shape closest to `screen`. */
export function versionFor(sample: Sample, screen: Size): Sample {
  const first = sample.of ?? sample.id
  const versions = SAMPLES.filter((s) => (s.of ?? s.id) === first)
  return versions.reduce((a, b) => (apart(b, screen) < apart(a, screen) ? b : a))
}

/** Beyond this a sample loses so much at its sides that another one looks better. */
const FAR = 0.25

/** What to show instead of a sample on a device it was not drawn for: the one that fills its screen best. */
function standIn(sample: Sample, device: DeviceInstance, second: boolean): Sample {
  const held = screenSize(device, second)
  const off = ({ width, height }: Size) => Math.abs(Math.log(width / height / (held.width / held.height)))
  const own = versionFor(sample, held)
  const { family } = deviceInfo(device.model)
  // The cover screen of a foldable has the shape of a tablet, but what it shows was drawn for a phone.
  const small = family === 'tablet' && own.kind === 'phone'
  if (sample.kind === 'page' || (off(own) < FAR && !small)) return own
  const watch = family === 'watch'
  return SAMPLES.filter((s) => s.type === sample.type && s.kind !== 'page' && (s.kind === 'watch') === watch)
    .map((s) => versionFor(s, held))
    .reduce((a, b) => (off(b) < off(a) ? b : a), own)
}

type Slot = 'screen' | 'screen2'

const uncut = ({ x, y, w, h }: ScreenSettings['crop']) => !x && !y && w === 1 && h === 1

/** Keys that move the picture across its screen. A screen that lights up or goes dark shows any picture. */
const PLACES = /^(zoom|offset[XY]|scroll|crop\.)/

/** Nobody has placed the picture on the screen yet, so another one can take its place. */
const asItCame = ({ tracks }: Shot, d: DeviceInstance, slot: Slot) => {
  const { fit, zoom, offsetX, offsetY, scroll } = d[slot]!
  const placed = (fit !== 'cover' && fit !== 'extend') || zoom !== 1 || offsetX || offsetY || scroll
  const own = `devices.${d.id}.${slot}.`
  return !placed && !Object.keys(tracks).some((path) => path.startsWith(own) && PLACES.test(path.slice(own.length)))
}

/** A sample as it was on a device before somebody began to try other hardware. */
interface First {
  asset: Asset
  fit: ScreenSettings['fit']
  device: DeviceInstance
  /** Whether another one could take its place. */
  loose: boolean
}

/**
 * What the samples on devices stand in for, by the asset that does and the screen it is on. `exchangeDevice` has a
 * memory of the whole picture, which ends when somebody moves the camera. The one of the screen must not end with it.
 */
const firsts = new WeakMap<Asset, Map<string, { first: First; given: ScreenSettings }>>()
const placeOf = (shot: Shot, d: DeviceInstance, slot: Slot) => [shot.id, d.id, d.model, isTurned(d), slot].join()

/** The sample that the one on a device stands in for, unless somebody has chosen or placed one since. */
function standsFor(asset: Asset, shot: Shot, d: DeviceInstance, slot: Slot, loose: boolean): First | undefined {
  const { first, given } = firsts.get(asset)?.get(placeOf(shot, d, slot)) ?? {}
  if (first?.loose !== loose) return
  const placed = (['fit', 'zoom', 'offsetX', 'offsetY', 'scroll'] as const).some((f) => given![f] !== d[slot]![f])
  return placed ? undefined : first
}

function remember(first: First, shot: Shot, d: DeviceInstance, slot: Slot, asset: Asset) {
  const known = firsts.get(asset) ?? new Map()
  firsts.set(asset, known.set(placeOf(shot, d, slot), { first, given: d[slot]! }))
}

/** Wider than the screen by more than this, the sides of a sample are missed. */
const WIDER = 1.04

/** Samples go on where they end, which all of them do in plain colour. */
const fitOf = (sample: Sample, { width, height }: Size) =>
  sample.width / sample.height > (width / height) * WIDER ? 'extend' : 'cover'

/**
 * Shows the bundled screens of a project in the version made for the device
 * they are on. Media people brought is left alone, and so is a sample they
 * cropped. With `changed`, only that device is looked at. It just became other
 * hardware than it was in `before`, so a sample drawn for another kind of
 * screen gives way to one that fits, and comes back with its hardware. An end
 * card has the device of the shot it was made from, which may still be the old
 * one there.
 */
export function fitSamples(project: Project, changed?: string, before = project): Project {
  const assets = [...project.assets]
  const replaced = new Set<string>()
  const was = new Map(before.shots.map((s) => [s.id, s]))
  const isChanged = (shot: Shot) => before === project || was.get(shot.id) !== shot
  const fit = (shot: Shot, d: DeviceInstance, slot: Slot): DeviceInstance => {
    const old = changed ? was.get(shot.id)?.devices.find((o) => o.id === changed) : undefined
    const settings = d[slot]
    const asset = settings && assets.find((a) => a.id === settings.assetId)
    if (!asset || !sampleOf(asset) || !uncut(settings.crop)) return d
    const second = slot === 'screen2'
    const screen = screenSize(d, second)
    const loose = !!changed && asItCame(shot, d, slot)
    const exchanged = !!old?.[slot] && !isAlike(old, d)
    const known = exchanged ? standsFor(asset, shot, old, slot, loose) : undefined
    const first = known ?? { asset, fit: settings.fit, device: old ?? d, loose }
    const back = known && isAlike(known.device, d)
    const sample = sampleOf(first.asset)!
    const best = back ? sample : loose ? standIn(sample, d, second) : versionFor(sample, screen)
    const way = loose && !back ? fitOf(best, screen) : first.fit
    const next = [asset, first.asset, ...assets].find((a) => a.src === best.src) ?? sampleAsset(best)
    // In its place in the list, so that the way back leads to the same project.
    if (!assets.some((a) => a.id === next.id)) assets.splice(assets.indexOf(asset) + 1, 0, next)
    if (next !== asset) replaced.add(asset.id)
    const same = next === asset && way === settings.fit
    const given = same ? d : { ...d, [slot]: { ...settings, fit: way, assetId: next.id } }
    if (exchanged) remember(first, shot, given, slot, next)
    return given
  }
  const shots = project.shots.map((shot) => {
    if (!isChanged(shot)) return shot
    const devices = shot.devices.map((d) =>
      changed && d.id !== changed ? d : fit(shot, fit(shot, d, 'screen'), 'screen2'),
    )
    return devices.some((d, i) => d !== shot.devices[i]) ? { ...shot, devices } : shot
  })
  if (shots.every((s, i) => s === project.shots[i])) return project
  const next = { ...project, shots, assets }
  const used = usedAssets(next)
  return { ...next, assets: assets.filter((a) => !replaced.has(a.id) || used.includes(a)) }
}
