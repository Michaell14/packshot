import { DEVICES, deviceInfo } from './catalog'
import type { DeviceFamily, DeviceInfo } from './devices/types'
import { canTurn, isTurned, screenSize } from './framing'
import type { DeviceInstance } from './schema'

/** Which hardware a picture or recording was made for, told from its size, and its density where that is known. */

export interface Size {
  width: number
  height: number
  /** Pixels per point. Only the browser extension tells, so what has it is a page or a part of one. */
  density?: number
}

export interface Suit {
  model: string
  orientation: DeviceInstance['orientation']
}

/** Pixels across the phones people take screenshots on. Pages captured in one go keep the width. */
const IPHONES = [640, 750, 828, 1125, 1170, 1179, 1206, 1242, 1260, 1284, 1290, 1320]
const ANDROIDS = [720, 1080, 1280, 1344]
/** Phones that are as wide as many a website, with their heights. */
const SHARED: Record<number, number[]> = {
  1280: [2560, 2772, 2800, 2832, 2856],
  1440: [2560, 2880, 2960, 3040, 3088, 3120, 3168, 3200],
}
/** Tablets by their short and long side. Only these, because a window has any shape. */
const TABLETS = [
  [1488, 2266],
  [1536, 2048],
  [1600, 2560],
  [1620, 2160],
  [1640, 2360],
  [1668, 2224],
  [1668, 2388],
  [1668, 2420],
  [2048, 2732],
  [2064, 2752],
]
/** Held sideways one of them has the size of many laptop screens, and of the windows people record. */
const WIDE_TABLETS = TABLETS.filter(([width]) => width !== 1600)
/** Icons are square and small too, but come in these sizes. */
const ICONS = [64, 128, 192, 256, 512]
/** Points across tablets that are held upright. */
const TABLET_PAGE = [700, 900]

const near = (a: number, b: number) => Math.abs(a - b) <= 2

/** The size as it is, and in the pixels of the screen for pictures that were scaled down to points. */
const scales = ({ width, height }: Size): Size[] => [1, 2, 3].map((k) => ({ width: width * k, height: height * k }))

const isPhone = ({ width, height, density }: Size) => {
  const aspect = width / height
  if (aspect > 0.6) return false
  const [across, down] = [width / (density ?? 1), height / (density ?? 1)]
  if (density || width <= 480) return across <= 480 && down >= 480
  if (SHARED[width]) return SHARED[width].includes(height)
  return IPHONES.includes(width) || ANDROIDS.includes(width) || (width < 900 && aspect > 0.4)
}

/** Phones held sideways. Little else is that wide and exactly as high as a phone is across. */
const isWidePhone = ({ width, height }: Size) =>
  width / height > 1.9 && width / height < 2.45 && isPhone({ width: height, height: width }) && (height <= 480 || height >= 720)

/** Whose phone a screenshot shows, or null when it might be either. The status bar gives it away to everybody else. */
function maker({ width, height, density }: Size): 'iphone' | 'android' | null {
  if (density) return null
  const [short, long] = [Math.min(width, height), Math.max(width, height)]
  if (short !== 640 && IPHONES.includes(short)) return 'iphone'
  if (SHARED[short]) return SHARED[short].includes(long) ? 'android' : null
  // A small iPhone is 1080 by 2340, and films made for phones 1080 by 1920.
  return ANDROIDS.includes(short) && long >= short * 2.2 ? 'android' : null
}

const madeBy = (model: string, who: 'iphone' | 'android' | null) =>
  !who || model.startsWith('iphone') === (who === 'iphone')

const isTablet = ({ width, height }: Size, sizes = TABLETS) =>
  scales({ width, height }).some((s) => sizes.some(([w, h]) => near(s.width, w) && near(s.height, h)))

const flip = ({ width, height }: Size): Size => ({ width: height, height: width })

/** The kind of hardware, and whether it was held sideways. */
function kind(size: Size): { family: DeviceFamily; turned?: boolean; model?: string } {
  const { width, height, density } = size
  const aspect = width / height
  if (isPhone(size)) return { family: 'phone' }
  if (density) {
    const [from, to] = TABLET_PAGE.map((points) => points * density)
    if (aspect < 0.79 && width >= from && width <= to) return { family: 'tablet' }
  } else {
    if (isWidePhone(size)) return { family: 'phone', turned: true }
    if (isTablet(size)) return { family: 'tablet' }
    if (isTablet(flip(size), WIDE_TABLETS)) return { family: 'tablet', turned: true }
    if (Math.max(width, height) <= 560 && Math.min(width, height) >= 160 && !ICONS.includes(width)) {
      if (aspect > 0.77 && aspect < 0.89) return { family: 'watch' }
      if (Math.abs(aspect - 1) < 0.02) return { family: 'watch', model: 'pixel-watch-4' }
    }
  }
  // Too narrow for a window of its own: a page, captured from top to bottom.
  if (aspect < 0.58) return { family: 'laptop' }
  if (aspect < 0.79) return { family: 'tablet' }
  if (aspect < 0.92) return { family: 'flat', model: 'card' }
  if (aspect < 1.12) return { family: 'flat', model: 'slab-square' }
  // Laptops are a little taller than the 16:9 of films, slides and big displays.
  return { family: aspect < 1.68 ? 'laptop' : 'display' }
}

/** The kind of hardware a picture was made for. */
export const familyFor = (size: Size): DeviceFamily => kind(size).family

/** How far two shapes are apart, whichever is wider. */
const apart = (a: Size, b: Size) => Math.abs(Math.log(a.width / a.height / (b.width / b.height)))

/** Whether a picture looks right on a screen as it is: the same shape, or a page that goes on below the edge. */
function suits(size: Size, device: DeviceInstance): boolean {
  const screen = screenSize(device)
  const { family, turned } = kind(size)
  const own = deviceInfo(device.model).family
  // Bare panels are no particular hardware, so anything of roughly their shape belongs there.
  if (own === 'flat') return apart(size, screen) < 0.35
  const shaped = apart(size, screen) < 0.08
  if (family === 'phone' && own === 'phone' && !madeBy(device.model, maker(size))) return false
  // An iPad held sideways and a laptop have nearly the same shape.
  if (shaped && (own === 'foldable' || (family === 'tablet') === (own === 'tablet'))) return true
  const same = own === family || (own === 'foldable' && (family === 'phone' || family === 'tablet'))
  // Much wider than the screen, there would be bars above and below it.
  const over = size.width / size.height / (screen.width / screen.height)
  return same && !!turned === isTurned(device) && over < 1.08
}

/**
 * Better hardware for a picture than the device it is on, or null when that is
 * fine. A device that only has to be turned stays the same.
 */
export function suitFor(size: Size, device: DeviceInstance): Suit | null {
  if (!size.width || !size.height || suits(size, device)) return null
  const { family, turned = false, model } = kind(size)
  const own = deviceInfo(device.model).family
  const orientation = turned ? 'landscape' : 'portrait'
  const who = family === 'phone' ? maker(size) : null
  if (own === family && turned !== isTurned(device) && canTurn(device.model) && madeBy(device.model, who))
    return { model: device.model, orientation }
  if (model) return model === device.model ? null : { model, orientation }
  const held = turned ? flip(size) : size
  const made = ({ screen }: DeviceInfo) => scales(held).some((s) => near(s.width, screen.width) && near(s.height, screen.height))
  // In steps, so shapes that look the same count as equal and the order of the catalogue decides. Phones are more alike.
  const step = family === 'phone' ? 40 : 12
  const distance = (d: DeviceInfo) => (made(d) ? -1 : Math.round(apart(d.screen, held) * step))
  const best = DEVICES.filter((d) => d.family === family && madeBy(d.id, who))
    // Half of all windows have the size of the laptop without a name, and of a 4K display. That says nothing.
    .filter((d) => d.id !== 'ultrabook-14' && d.id !== 'monitor-32')
    .sort((a, b) => distance(a) - distance(b))[0]
  // Another phone, or the same kind of thing in the same shape, is no better.
  const alike = own === family && madeBy(device.model, who)
  if (alike && (family === 'phone' || distance(best) >= distance(deviceInfo(device.model)))) return null
  return { model: best.id, orientation }
}

/** A screen, with the height that belongs to a camera at its top. */
export type Screen = DeviceInfo['screen']

/** How far the shape of a picture may be off for it to come from such a screen. Phones differ, and all leave the top free. */
const MADE = 0.02
const MADE_FOR_PHONES = 0.25

/** Whether a picture was taken on a screen of this shape, and leaves room for the camera by itself. */
export function isMadeFor(size: Size, screen: Size): boolean {
  const phone = screen.width / screen.height < 0.6
  const off = Math.abs((size.width * screen.height) / (size.height * screen.width) - 1)
  return off <= (phone ? MADE_FOR_PHONES : MADE)
}

/** The part of a screen that a picture has to itself: what is below the camera, unless it was made for the whole. */
export function roomOn(size: Size, screen: Screen): Size {
  const { width, height, notch = 0 } = screen
  return { width, height: isMadeFor(size, screen) ? height : height - notch }
}

/** How much wider a picture may be than its room. A logo or an icon at the edge of a page is further in than half of this. */
const TRIM = 1.02

/** How to show a picture on a screen: filled, or whole where filling would cut off its sides. */
export function fitFor(size: Size, screen: Screen): 'cover' | 'contain' {
  const room = roomOn(size, screen)
  return size.width / size.height > (room.width / room.height) * TRIM ? 'contain' : 'cover'
}
