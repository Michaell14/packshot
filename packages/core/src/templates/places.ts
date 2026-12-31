import { deviceInfo } from '../catalog'
import type { DeviceFamily } from '../devices/types'
import { isClosed, screenSize } from '../framing'
import type { Asset, DeviceInstance, Project, ScreenSettings, Shot } from '../schema'
import { DESIGNED, chosenCrop } from '../seat'
import { type Size, familyFor } from '../suit'

/** Which of somebody's pictures goes where in a template. */

export type Slot = 'screen' | 'screen2'
export const SLOTS: Slot[] = ['screen', 'screen2']

/** A picture or recording somebody brought, as they had it on a screen. */
export interface Own {
  asset: Asset
  screen: ScreenSettings
  /** The device it is on. */
  device: DeviceInstance
}

/** Bundled files have an address, what people bring has none. */
export const isOwn = (asset: Asset | undefined): asset is Asset => !!asset && !asset.src

/** Everything of their own that people have on a screen, in the order of the film. A picture they replaced must not come back. */
export function ownScreens(project: Project): Own[] {
  const out: Own[] = []
  for (const { devices } of project.shots)
    for (const d of devices)
      for (const slot of SLOTS) {
        const screen = d[slot]
        const asset = screen && project.assets.find((a) => a.id === screen.assetId)
        if (!isOwn(asset) || out.some((o) => o.asset === asset)) continue
        out.push({ asset, screen: { ...screen!, crop: chosenCrop(asset, screen!) }, device: d })
      }
  return out
}

export const shapeOf = ({ width, height }: Size) => (width && height ? width / height : 1)
export const shown = ({ asset: { width, height, density }, screen: { crop } }: Own): Size => ({
  width: width * crop.w,
  height: height * crop.h,
  density,
})

export const isWide = (size: Size) => shapeOf(size) > 1.2

export interface Place {
  /** What the template shows there. The same picture in several shots is one place. */
  key: string
  size: Size
  family: DeviceFamily
  /** The hardware makes way for whatever a picture was made for. */
  open: boolean
  /** The screen of something held in one hand, whatever its shape: a phone, or the outside of one that folds. */
  phone: boolean
}

/** Whether a device may be exchanged for one of another kind. Devices that share a shot are the design. */
const isOpen = ({ devices }: Shot, exchange: boolean) => exchange && devices.length === 1 && !devices[0].screen2

/** The places for a picture in a template, in the order of the film. */
export function placesOf(shots: readonly Shot[], exchange: boolean): Place[] {
  const out: Place[] = []
  for (const shot of shots)
    for (const d of shot.devices)
      for (const slot of SLOTS) {
        const key = d[slot]?.assetId
        if (!key || out.some((p) => p.key === key)) continue
        const { family } = deviceInfo(d.model)
        const outside = slot === 'screen2' || isClosed(d)
        const phone = family === 'phone' || (family === 'foldable' && outside)
        out.push({ key, size: screenSize(d, outside), family, open: isOpen(shot, exchange), phone })
      }
  return out
}

/** Shapes this much apart still go together: a wide window on a wide display, with a margin where it ends. */
export const ALIKE = DESIGNED
/** The same for a wide picture on a phone, which only a game or a film is made for. */
const TURNED = 1.15

/** How far two shapes are apart, whichever is wider. */
const apart = (a: Size, b: Size) => Math.abs(Math.log(shapeOf(a) / shapeOf(b)))

/** Whether a picture does well in a place: it is about the same shape, or a page of which the screen shows a part. */
export function agrees(size: Size, place: Place): boolean {
  if (place.open || apart(size, place.size) <= Math.log(place.phone && isWide(size) ? TURNED : ALIKE)) return true
  const family = familyFor(size)
  const page = shapeOf(size) < shapeOf(place.size)
  return page && (family === 'laptop' ? isWide(place.size) : family === 'phone' && (place.phone || shapeOf(place.size) < 0.6))
}

/** What it costs to have a wide window on a phone or a watch. No app looks like that there. */
const ODD = 1

/** How badly a picture does in a place, 0 for one that was made for it. */
function off(own: Own, place: Place): number {
  const size = shown(own)
  const odd = isWide(size) && (place.phone || !isWide(place.size)) && !agrees(size, place)
  return apart(size, place.size) + (odd ? ODD : 0)
}

/** The pictures that a template has a place for. When none is made for any of its places, those of the kind that comes closest. */
export function suited(places: Place[], own: Own[]): Own[] {
  const some = own.filter((o) => places.some((p) => agrees(shown(o), p)))
  if (some.length) return some
  const least = (o: Own) => Math.min(...places.map((p) => off(o, p)))
  const closest = own.reduce((a, b) => (least(b) < least(a) ? b : a))
  return own.filter((o) => familyFor(shown(o)) === familyFor(shown(closest)))
}

/** The pictures at the front of `left` that find a place together, one for each. */
export function together(places: Place[], left: Own[]): Own[] {
  const free = [...places]
  const batch = left.filter((own) => {
    const [best] = free.filter((p) => agrees(shown(own), p)).sort((a, b) => off(own, a) - off(own, b))
    if (best) free.splice(free.indexOf(best), 1)
    return best
  })
  return batch.length ? batch : left.slice(0, places.length)
}

/**
 * Every picture of `batch` gets the place of its shape that is still free, as far as there is one. Places left over
 * repeat what suits them, evenly.
 */
export function deal(places: Place[], batch: Own[], all: Own[]): Map<string, Own> {
  const out = new Map<string, Own>()
  const uses = new Map<Own, number>()
  const put = (place: Place, own: Own) => {
    out.set(place.key, own)
    uses.set(own, (uses.get(own) ?? 0) + 1)
  }
  const pairs = batch.flatMap((own) => {
    const fitting = places.filter((p) => agrees(shown(own), p))
    return (fitting.length ? fitting : places).map((place) => ({ own, place, off: Math.round(off(own, place) * 20) }))
  })
  // Sorting is stable, so pictures of one shape stay in the order people have them.
  for (const { own, place } of pairs.sort((a, b) => a.off - b.off))
    if (!uses.has(own) && !out.has(place.key)) put(place, own)
  for (const place of places) {
    if (out.has(place.key)) continue
    const fitting = all.filter((o) => agrees(shown(o), place))
    // Where nothing belongs, the closest shape does best, however often it is there already.
    const score = (o: Own) => off(o, place) + (fitting.length ? (uses.get(o) ?? 0) * 0.35 : 0)
    put(place, (fitting.length ? fitting : all).reduce((a, b) => (score(b) < score(a) ? b : a)))
  }
  return out
}
