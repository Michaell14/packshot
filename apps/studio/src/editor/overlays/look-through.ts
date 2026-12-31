import {
  type Asset,
  type DeviceInstance,
  type Findings,
  type FocusArea,
  type Recording,
  type ScreenSettings,
  type Shot,
  createId,
  deviceInfo,
  evaluateShot,
  isTurned,
  recordingsIn,
  roomOn,
  screenSize,
  screenTiming,
  sourceTime,
} from '@packshot/core'
import { Vector4 } from 'three'
import { FrameDecoder } from '@/engine/media/decoder'
import { screenFrame } from '@/engine/screens'
import { resolveAsset } from '@/lib/media'
import type { EditorState } from '@/store/store'
import { LOOK, blocksIn } from './detail'
import { type Look, type Moment, findMoments } from './moments'

/** Finds focus areas by looking through the recording on a device, the way the shot plays it. */

/** Seconds from one look to the next, and how many there are at most. */
const STEP = 0.25
const MOST = 240
/** Pixels of one look. Enough to tell a button, too few for a pointer. */
const PIXELS = 16_000
/** Seconds the camera takes to get to the first area. */
const ARRIVAL = 1
/** The same where the shot begins with words, so that they can be read before it sets off. */
const HEADLINE = 2.6
/** Seconds between two rests that a calm move needs. */
const WAY = 1.2

/** The recording that would be looked through: on the device in hand, or on the first one that shows any. */
export function recordingOf({ project, selection }: EditorState, shot: Shot): Recording | null {
  const showing = recordingsIn(project, shot)
  return showing.find(({ device }) => device.id === selection.deviceId) ?? showing[0] ?? null
}

/** Null when this browser cannot read the recording picture by picture, or when nobody waits for it any more. */
async function momentsIn(
  { shot, device, asset }: Recording,
  signal: AbortSignal,
  onProgress: (share: number) => void,
): Promise<Moment[] | null> {
  const source = await resolveAsset(asset)
  const decoder = await FrameDecoder.open(typeof source === 'string' ? await (await fetch(source)).blob() : source)
  if (!decoder) return null
  try {
    /** Small pictures of the recording at moments of the shot. */
    const reader = (width: number, height: number) => {
      const canvas = Object.assign(document.createElement('canvas'), { width, height })
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!
      ctx.imageSmoothingQuality = 'high'
      return async (time: number) => {
        const timing = screenTiming(shot, `devices.${device.id}.screen`, device.screen, time)
        const frame = await decoder.at(sourceTime(timing, decoder.duration))
        signal.throwIfAborted()
        frame?.draw(ctx, 0, 0, width, height)
        return ctx.getImageData(0, 0, width, height)
      }
    }
    const k = Math.sqrt(PIXELS / (asset.width * asset.height))
    const [width, height] = [asset.width, asset.height].map((v) => Math.max(1, Math.round(v * k)))
    const read = reader(width, height)
    const step = Math.max(STEP, shot.duration / MOST)
    const looks: Look[] = []
    for (let time = 0; time < shot.duration; time += step) {
      looks.push({ time, pixels: (await read(time)).data })
      onProgress(time / shot.duration)
    }
    const readLarge = reader(LOOK, Math.max(8, Math.round((LOOK * asset.height) / asset.width)))
    const find = (since: number) => findMoments(looks, width, async (time) => blocksIn(await readLarge(time)), { since })
    const headline = evaluateShot(shot, 0).layers.some((l) => l.type === 'text' && l.visible && l.opacity > 0.5 && l.text.trim())
    const later = headline ? await find(HEADLINE) : []
    return later.length ? later : await find(0)
  } finally {
    decoder.dispose()
  }
}

/** Where a part of a recording is on the screen at that moment. Null when most of it is not on there. */
export function onScreen(
  { x, y, w, h }: Pick<Moment, 'x' | 'y' | 'w' | 'h'>,
  /** Scale and offset from the screen to the picture on it. */
  { x: sx, y: sy, z: ox, w: oy }: Vector4,
  /** The columns of the screen that this holds for, when it is split. */
  [from, to]: readonly [number, number] = [0, 1],
): Pick<FocusArea, 'x' | 'y' | 'w' | 'h'> | null {
  const cut = (v: number, least = 0, most = 1) => Math.min(most, Math.max(least, v))
  const [left, right] = [cut((x - ox) / sx, from, to), cut((x + w - ox) / sx, from, to)]
  const [top, bottom] = [cut((y - oy) / sy), cut((y + h - oy) / sy)]
  const seen = ((right - left) * sx * (bottom - top) * sy) / (w * h)
  return seen > 0.5 ? { x: left, y: top, w: right - left, h: bottom - top } : null
}

/** How long the camera stays: until all is there and a moment longer, but not when the next area is waiting. */
export function restsOf(moments: readonly Pick<Moment, 'from' | 'to'>[]): Pick<FocusArea, 'at' | 'hold'>[] {
  const tidy = (v: number) => Number(v.toFixed(3))
  const starts = moments.map(({ from }) => Math.max(ARRIVAL, from))
  return moments.map(({ to }, i) => {
    const at = starts[i]
    const free = (starts[i + 1] ?? Number.POSITIVE_INFINITY) - at - WAY
    return { at: tidy(at), hold: tidy(Math.max(0.3, Math.min(3, free, Math.max(1, to - at + 0.8)))) }
  })
}

/** The share of the screen that a picture leaves to the camera at its top. */
function roofOn({ model, orientation, cutout }: DeviceInstance, { width, height }: Asset, { fit, crop }: ScreenSettings): number {
  const { screen } = deviceInfo(model)
  if (!cutout || fit === 'fill' || isTurned({ model, orientation })) return 0
  return 1 - roomOn({ width: width * crop.w, height: height * crop.h }, screen).height / screen.height
}

/** Looks through a recording for the moments the camera should visit, each with its time. */
export async function lookThrough(
  recording: Recording,
  signal: AbortSignal,
  onProgress: (share: number) => void,
): Promise<Findings> {
  const { shot, device, asset } = recording
  const moments = await momentsIn(recording, signal, onProgress)
  if (!moments) return { shot, found: null, hidden: 0 }
  const { width, height } = screenSize(device)
  const frame = new Vector4()
  const seen = moments.flatMap((moment) => {
    const { screen } = evaluateShot(shot, moment.from).devices.find((d) => d.id === device.id)!
    const roof = roofOn(device, asset, screen)
    const look = (second: boolean) => screenFrame(width / height, asset.width, asset.height, screen, frame, roof, second)
    const rect =
      screen.fit === 'split'
        ? (onScreen(moment, look(false), [0, 0.5]) ?? onScreen(moment, look(true), [0.5, 1]))
        : onScreen(moment, look(false))
    return rect ? [{ moment, rect }] : []
  })
  const rests = restsOf(seen.map(({ moment }) => moment))
  const found = seen.map(({ moment, rect }, i) => ({
    id: createId('area'),
    deviceId: device.id,
    ...rect,
    ...rests[i],
    still: !!moment.still,
  }))
  return { shot, found, hidden: moments.length - found.length }
}
