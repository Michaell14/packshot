import {
  type Asset,
  type DeviceInstance,
  type MotionRegion,
  type Shot,
  applyMove,
  deviceToWorld,
  isTurned,
  moveLength,
  standing,
  stillWritten,
} from '@packshot/core'
import { Vector4 } from 'three'
import { create } from 'zustand'
import { openPicture } from '@/engine/media/picture'
import { roofOver, screenFrame } from '@/engine/screens'
import { resolveAsset } from '@/lib/media'
import { videoFrame } from '@/lib/read-media'
import { getEngine } from '@/store/engine'
import { currentShot, useEditor } from '@/store/store'
import { playPart } from '../playback'
import { shotStart } from '../timeline/keys'
import { sheet } from '../shots/small'
import { tellTimed, withTimedWords } from '../subject/words'
import { LOOK, type Rect, blockAt, blocksIn } from './detail'
import { onScreen } from './look-through'
import { screenPlane, toScreen } from './plane'

/** What a reveal opens on: the one thing on the screen worth seeing up close, and all of it. */

/** The tallest part of a long page that is looked at, in widths. */
const TALL = 3

const looked = new Map<string, Promise<Rect[]>>()
const known = new Map<string, Rect[]>()

async function look(asset: Asset): Promise<Rect[]> {
  const source = await resolveAsset(asset)
  let picture: HTMLImageElement | HTMLCanvasElement
  if (asset.kind === 'image') picture = await openPicture(source)
  else {
    const url = typeof source === 'string' ? source : URL.createObjectURL(source)
    try {
      picture = await videoFrame(url, 0, LOOK * 4)
    } finally {
      if (typeof source !== 'string') URL.revokeObjectURL(url)
    }
  }
  const shape = asset.height / asset.width
  const [width, height] = [LOOK, Math.max(8, Math.round(LOOK * Math.min(TALL, shape)))]
  const { ctx } = sheet(width, height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(picture, 0, 0, width, Math.round(LOOK * shape))
  const share = height / Math.round(LOOK * shape)
  return blocksIn(ctx.getImageData(0, 0, width, height)).map((b) => ({ ...b, y: b.y * share, h: b.h * share }))
}

const shownOn = (device: DeviceInstance | undefined) =>
  useEditor.getState().project.assets.find((a) => a.id === device?.screen.assetId && (a.kind === 'image' || a.kind === 'video'))

/** Looks at the picture on a device, once. Nothing is found in one that cannot be read. */
export function lookAt(device: DeviceInstance | undefined): Promise<unknown> {
  const asset = shownOn(device)
  if (!asset) return Promise.resolve()
  let work = looked.get(asset.id)
  if (!work) {
    work = look(asset).catch(() => [])
    looked.set(asset.id, work)
    void work.then((blocks) => known.set(asset.id, blocks))
  }
  return work
}

/** The blocks of the picture where they are on the screen, leaving out what is not on it. */
function blocksOn(device: DeviceInstance): Rect[] {
  const asset = shownOn(device)
  const slot = getEngine()?.screen(device.id)
  const blocks = asset && known.get(asset.id)
  if (!asset || !slot || !blocks || device.screen.fit === 'split') return []
  const turned = isTurned(device)
  const roof = roofOver(slot, turned, asset, device.screen)
  const shape = turned ? slot.height / slot.width : slot.width / slot.height
  const frame = screenFrame(shape, asset.width, asset.height, device.screen, new Vector4(), roof)
  return blocks.flatMap((b) => {
    const rect = onScreen(b, frame)
    // One that goes on past the edge would be cut in half again.
    return rect && rect.w * frame.x > b.w * 0.98 && rect.h * frame.y > b.h * 0.98 ? [rect] : []
  })
}

/** Around a block, so that it does not touch the edge of what is shown as chosen. */
const AIR = 0.012
/** What is shown around a spot on a picture nothing was found in, as a share of the width of the screen. */
const AROUND = 0.4

/**
 * The part of the screen a move opens on. A focus area or a point somebody has in focus says what matters. Otherwise it
 * is what stands out most.
 */
export function detailOn(shot: Shot, deviceId: string): Rect | null {
  const device = shot.devices.find((d) => d.id === deviceId)
  if (!device) return null
  const area = shot.motion.areas.find((a) => a.deviceId === deviceId)
  if (area) return { x: area.x, y: area.y, w: area.w, h: area.h }
  const blocks = blocksOn(device)
  const spot = spotInFocus(shot, device)
  const block = spot ? blockAt(blocks, spot.x, spot.y) : blocks[0]
  if (block) return padded(block)
  if (!spot) return null
  const [w, h] = [AROUND, Math.min(1, AROUND * spot.shape)]
  return { x: Math.min(1 - w, Math.max(0, spot.x - w / 2)), y: Math.min(1 - h, Math.max(0, spot.y - h / 2)), w, h }
}

function padded({ x, y, w, h }: Rect): Rect {
  const [x0, y0] = [Math.max(0, x - AIR), Math.max(0, y - AIR)]
  return { x: x0, y: y0, w: Math.min(1, x + w + AIR) - x0, h: Math.min(1, y + h + AIR) - y0 }
}

/** Where on the screen the point is that somebody has put the focus on. */
function spotInFocus(shot: Shot, device: DeviceInstance) {
  const { focus } = shot
  const engine = getEngine()
  if (!engine || focus.target !== 'point' || focus.deviceId !== device.id || shot.tracks['focus.point.0']) return null
  const plane = screenPlane(engine, device.id)
  const placed = standing(shot).find((d) => d.id === device.id) ?? device
  const seen = engine.project2d(deviceToWorld(placed, focus.point))
  const spot = plane && seen && toScreen(plane, seen.x, seen.y)
  const slot = engine.screen(device.id)
  if (!spot || !slot || spot.some((v) => v < 0 || v > 1)) return null
  const shape = slot.width / slot.height
  return { x: spot[0], y: spot[1], shape: isTurned(device) ? 1 / shape : shape }
}

const regionOf = (deviceId: string, { x, y, w, h }: Rect): MotionRegion | null => {
  const region = getEngine()?.region(deviceId, x, y, w, h)
  return region ? { ...region, hold: 0, deviceId } : null
}

/* ------------------------------------------------------------- chosen again */

export interface Opening {
  deviceId: string
  rect: Rect
  /** The shot without the move, and how it is written. */
  before: Shot
  at: number
  length?: number
  /** The shot with it. Once that has changed, this has nothing to say any more. */
  after: Shot
}

/** The part of the screen the last reveal opens on, for as long as it can be moved. */
export const useOpening = create<{ opening: Opening | null }>()(() => ({ opening: null }))

/** The shot with a reveal that opens on a part of the screen, or on what is found there. */
export function revealed(before: Shot, deviceId: string, at: number, length?: number, rect = detailOn(before, deviceId)) {
  const { width, height, fps } = useEditor.getState().project.canvas
  const detail = rect && regionOf(deviceId, rect)
  return { rect: detail && rect, shot: applyMove(before, 'reveal', { aspect: width / height, deviceId, at, fps, length, detail }) }
}

/** Shows what a reveal that was just written opens on. */
export const showOpening = (opening: Omit<Opening, 'after'>) =>
  useOpening.setState({ opening: { ...opening, after: currentShot(useEditor.getState()) } })

/** Opens the reveal on another part of the screen, and plays it again. */
export function openOn(rect: Rect) {
  const { opening } = useOpening.getState()
  if (!opening) return
  const { deviceId, before, at, length, after } = opening
  const moved = revealed(before, deviceId, at, length, rect).shot
  const shot = stillWritten(moved, withTimedWords(before, moved).shot)
  useEditor.getState().commit((p) => {
    p.shots[p.shots.findIndex((s) => s.id === shot.id)] = shot
  })
  tellTimed(after)
  showOpening({ deviceId, before, at, length, rect })
  const start = shotStart(useEditor.getState())
  playPart(start + at, start + at + moveLength(shot, 'reveal', at, length)!)
}
