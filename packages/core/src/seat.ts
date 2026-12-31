import { deviceInfo } from './catalog'
import type { DeviceFamily } from './devices/types'
import { isClosed, screenSize } from './framing'
import { type Asset, type DeviceInstance, type Project, ScreenSettings } from './schema'
import { type Screen, type Size, familyFor, fitFor, roomOn } from './suit'
import { groundFor, lightness } from './tone'

/** How a picture sits on a screen that it was not made for. */

/** What is known of a picture beyond its size. */
export type Looks = Partial<Pick<Asset, 'sides' | 'calm' | 'accent' | 'detail'>>

type Crop = ScreenSettings['crop']
const FULL: Crop = { x: 0, y: 0, w: 1, h: 1 }
const { background: BLACK } = ScreenSettings.parse({})

const shapeOf = ({ width, height }: Size) => width / height

/** Beyond this a screen has room around whatever was made for a hand. The one outside on a flip phone does not. */
const WIDE = 1.3
/** Corners of what is held in a hand or worn on it, as a share of the width of its screen. */
const CORNER: Partial<Record<DeviceFamily, number>> = { phone: 0.13, tablet: 0.03, watch: 0.22 }

/** Fit `inset`: a picture with a margin and round corners, like a phone mirrored to a desktop. */
export const INSET = {
  /** Share of the screen that it fills at the most. */
  size: 0.88,
  /** The shape of a phone. Of anything longer it shows a part. */
  narrowest: 0.44,
  corner: (size: Size) => CORNER[familyFor(size)] ?? 0.03,
}

/** Whether a screen has room for two panes side by side. */
export const roomForTwo = (screen: Size) => shapeOf(screen) > WIDE

/** Whether a picture was made for something held upright, so that the width of this screen is no use to it. */
export const isMirrored = (size: Size, screen: Screen) =>
  roomForTwo(screen) && shapeOf(size) < 0.9 && !!CORNER[familyFor(size)]

/** Share of the second pane that has to be more than the first one shows. With less the two look the same. */
const FRESH = 0.3

/** Whether a page goes on far enough below one pane of a screen to fill another. */
const goesOn = (size: Size, screen: Size) => shapeOf(screen) / 2 / shapeOf(size) - 1 > FRESH

/** How many times over a picture as wide as a screen, or as one of its panes, fills it. Above 1 it can scroll. */
export const lengthOn = (size: Size, screen: Size, fit?: ScreenSettings['fit']) =>
  // Two panes are half as wide each, and show twice as much of a page between them.
  shapeOf(screen) / shapeOf(size) / (fit === 'split' ? 4 : 1)

/** Columns and rows that `detail` was measured in. */
export const DETAIL = { columns: 12, rows: 8 }
/** What a cut through something costs, compared to showing as much of something else. */
const CUT = 1.5

/** Where a part `share` as wide as the picture shows most of what is on it, as the place of its left edge. */
function busiest(detail: string, share: number): number {
  const { columns, rows } = DETAIL
  // The top counts most, because that is what a page is known by.
  const down = Array.from({ length: columns }, (_, x) =>
    Array.from({ length: rows }, (_, y) => Number(detail[y * columns + x]) * (1 - (0.5 * y) / rows)).reduce((a, b) => a + b),
  )
  const seen = (from: number) =>
    down.reduce((sum, v, x) => sum + v * Math.max(0, Math.min(x + 1, (from + share) * columns) - Math.max(x, from * columns)), 0)
  let best = 0
  let most = -1
  for (let x = 0; x <= columns; x += 0.5) {
    const from = Math.min(1 - share, x / columns)
    const at = from * columns
    // Cutting into an empty column, or where a column begins, hurts nobody.
    const through = from ? Math.min(down[Math.max(0, Math.ceil(at) - 1)], down[Math.min(columns - 1, Math.floor(at))]) : 0
    const score = seen(from) - through * CUT
    if (score > most + 1e-6) [best, most] = [from, score]
  }
  return best
}

export interface Seat extends Looks {
  /** Pixels of the whole picture. */
  size: Size
  crop?: Crop
  device: Pick<DeviceInstance, 'model' | 'orientation'> & Partial<DeviceInstance>
  /** On the second screen of the device. */
  second?: boolean
  /** How much wider than the screen a picture may be to be shown whole. Beyond that it would be a strip. */
  most?: number
}

/** The same in a template, where the picture has to do as much for the design as the one before it. */
export const DESIGNED = 1.35
const MOST = 1.9

/**
 * Puts a picture on a screen so that nothing of it is lost: it fills a screen of its shape, a wider one is shown whole
 * and goes on where it ends, and one made for a hand stands in the middle of a wide screen like a phone on a desktop.
 * A foldable shows it the way it shows its own apps: that of a phone in a pane on either side of the fold, that of a tablet
 * all across, as well as one that is too short for two panes. What would be a strip fills the screen with the part where most happens.
 */
export function seated({ size, crop = FULL, device, second, most = MOST, sides, calm, accent, detail }: Seat): Partial<ScreenSettings> {
  const outside = second || isClosed(device)
  const screen = screenSize(device, outside)
  const shown = { ...size, width: size.width * crop.w, height: size.height * crop.h }
  const plain = { crop, background: sides?.[0] ?? BLACK, offsetX: 0 }
  if (!(shown.width > 0 && shown.height > 0)) return plain
  if (isMirrored(shown, screen)) {
    const folds = !outside && deviceInfo(device.model).family === 'foldable'
    const family = familyFor(shown)
    if (folds && family !== 'watch') {
      if (family === 'tablet' || !goesOn(shown, screen)) return { ...plain, fit: 'cover' }
      // Only a line between two panes is seen of it, which is no place for a colour.
      return { ...plain, fit: 'split', background: sides ? groundFor(sides[0]) : BLACK }
    }
    return { ...plain, fit: 'inset', background: sides ? groundFor(sides[0], accent) : BLACK }
  }
  if (fitFor(shown, screen) === 'cover') return { ...plain, fit: 'cover' }
  const over = shapeOf(shown) / shapeOf(roomOn(shown, screen))
  if (over > most) {
    const from = detail && crop.w === 1 ? busiest(detail, 1 / over) : 0
    return { ...plain, fit: 'cover', offsetX: Number((((1 - 1 / over) / 2 - from) * over).toFixed(4)) + 0 }
  }
  if (!calm) return { ...plain, fit: 'contain' }
  const [top, bottom] = [Math.max(crop.y, calm[0]), Math.min(crop.y + crop.h, calm[1])]
  return { ...plain, fit: 'extend', crop: { ...crop, y: top, h: bottom - top } }
}

/** The part of a picture somebody chose to show, without the rows a seat took off for the edges to go on. */
export function chosenCrop({ calm }: Looks, { crop, fit }: ScreenSettings): Crop {
  const seat = fit === 'extend' && !crop.x && crop.w === 1 && crop.y === calm?.[0]
  return seat && Math.abs(crop.y + crop.h - calm[1]) < 1e-6 ? FULL : crop
}

/** The finish of a browser window for the page in it: light around a light one. Other hardware is no part of a picture. */
export function windowFor(model: string, { sides }: Looks): string | undefined {
  if (model !== 'browser' || !sides?.length) return
  return lightness(sides[0]) > 0.6 ? 'light' : 'dark'
}

const FIELDS = ['fit', 'crop', 'offsetX'] as const

/**
 * Seats the pictures on a device again that has just become other hardware, and gives a browser window the finish for its
 * page unless it has one already (`dressed`). `before` is the project with the old hardware. What somebody has laid out by
 * hand stays that way.
 */
export function reseated(project: Project, before: Project, deviceId: string, dressed = false): Project {
  const shots = project.shots.map((shot, i) => {
    const devices = shot.devices.map((d) => {
      const old = before.shots[i]?.devices.find((x) => x.id === deviceId)
      if (d.id !== deviceId || !old || (old.model === d.model && old.orientation === d.orientation)) return d
      let next = d
      for (const slot of ['screen', 'screen2'] as const) {
        const settings = d[slot]
        const asset = settings && project.assets.find((a) => a.id === settings.assetId)
        if (!asset || asset.src || asset.cutout || old[slot]?.assetId !== asset.id) continue
        const crop = chosenCrop(asset, settings)
        const seat = (device: DeviceInstance, most: number) =>
          seated({ ...asset, size: asset, crop, device, second: slot === 'screen2', most })
        const most = [MOST, DESIGNED].find((k) => {
          const was = seat(old, k)
          return FIELDS.every((f) => JSON.stringify(was[f]) === JSON.stringify(settings[f]))
        })
        if (most) next = { ...next, [slot]: { ...settings, ...seat(d, most) } }
        if (slot === 'screen' && !dressed) next = { ...next, finish: windowFor(d.model, asset) ?? next.finish }
      }
      return next
    })
    return devices.some((d, k) => d !== shot.devices[k]) ? { ...shot, devices } : shot
  })
  return shots.some((s, i) => s !== project.shots[i]) ? { ...project, shots } : project
}
