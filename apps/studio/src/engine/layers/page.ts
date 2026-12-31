import { type DeviceInstance, type Shot, DETAIL, screenSize } from '@packshot/core'
import { Vector4 } from 'three'
import { screenFrame } from '../screens'

/**
 * What a page on a wide screen can do without when one side of it leaves the
 * picture. Pages are read from their upper left corner, or from the right one
 * where people write from there, and most have less to say on the far side.
 */

/** Letters of the scripts that are written from right to left. */
const LEFTWARD = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/

/** Whether the words of a shot are written from right to left. The page then most likely is as well. */
export const readsLeftward = ({ layers }: Shot) => layers.some((l) => l.type === 'text' && l.visible && LEFTWARD.test(l.text))

/** Of the average of a page, how much there is at least at the side it is read from. With less it has its content in the middle. */
const BEGINS = 0.55
/** The outer columns of the measured ones that make up that side. */
const MARGIN = 2
/** A picture that takes less of the width of a screen stands in the middle of it. */
const NARROW = 0.8

/** What the host knows of a picture: its width over its height, and where something is on it, as `Asset.detail` says it. */
export interface Picture {
  aspect: number
  detail?: string
}

const frame = new Vector4()

/** Whether a page is about its middle, like a dialog, a form to sign in or a headline between wide margins. */
export function isCentred(device: DeviceInstance, { aspect, detail }: Picture, leftward: boolean): boolean {
  const { width, height } = screenSize(device)
  const { x: across, z: from } = screenFrame(width / height, aspect, 1, device.screen, frame)
  if (across > 1 / NARROW) return true
  if (!detail) return false
  const { columns, rows } = DETAIL
  // The top counts most, because that is what a page is known by.
  const down = Array.from({ length: columns }, (_, x) =>
    Array.from({ length: rows }, (_, y) => Number(detail[y * columns + x]) * (1 - (0.5 * y) / rows)).reduce((a, b) => a + b),
  )
  const shown = Array.from({ length: columns }, (_, i) => down[Math.floor((from + ((i + 0.5) / columns) * across) * columns)] ?? 0)
  const side = leftward ? shown.slice(-MARGIN) : shown.slice(0, MARGIN)
  return Math.max(...side) < (BEGINS * shown.reduce((a, b) => a + b)) / columns
}

/** Room around an area that somebody drew, as a share of the page. */
const AROUND = 0.03

/** How much of a page has to stay from the side it is read from, for all that somebody pointed at on it to be seen. */
export function neededFor({ motion }: Shot, { id }: DeviceInstance, leftward: boolean): number {
  const areas = motion.areas.filter((a) => a.deviceId === id)
  return Math.max(0, ...areas.map(({ x, w }) => (leftward ? 1 - x : x + w) + AROUND))
}
