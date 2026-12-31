import type { Canvas } from '@packshot/core'
import { create } from 'zustand'
import type { Bitrate, Codec, StillFormat, VideoFormat } from '@/engine/export'
import { storage } from '@/lib/storage'

export interface ImageSettings {
  scope: 'shot' | 'all'
  format: StillFormat
  /** Multiple of the canvas, or `custom` for an exact width. */
  scale: '1' | '2' | '3' | '4' | 'custom'
  width: number
  detail: 'draft' | 'high' | 'ultra'
  quality: number
  transparent: boolean
}

export interface VideoSettings {
  format: VideoFormat
  /** Short side in pixels. */
  size: '720' | '1080' | '1440' | '2160'
  /** Long side of a GIF. */
  gifSize: '480' | '640' | '960' | '1280'
  fps: string
  gifFps: string
  codec: Codec
  bitrate: Bitrate
  samples: string
  transparent: boolean
  sound: boolean
}

interface Settings {
  image: ImageSettings
  video: VideoSettings
}

const DEFAULTS: Settings = {
  image: { scope: 'shot', format: 'png', scale: '2', width: 3840, detail: 'high', quality: 0.92, transparent: false },
  video: {
    format: 'mp4',
    size: '1080',
    gifSize: '640',
    fps: '',
    gifFps: '25',
    codec: 'avc',
    bitrate: 'high',
    samples: '16',
    transparent: false,
    sound: true,
  },
}

function load(): Settings {
  try {
    const saved = JSON.parse(storage.get('export') ?? '{}') as Partial<Settings>
    return { image: { ...DEFAULTS.image, ...saved.image }, video: { ...DEFAULTS.video, ...saved.video } }
  } catch {
    return DEFAULTS
  }
}

/** Choices are kept between visits. */
export const useSettings = create<Settings>()(load)
useSettings.subscribe((s) => storage.set('export', JSON.stringify(s)))

export const setImage = (change: Partial<ImageSettings>) =>
  useSettings.setState(({ image }) => ({ image: { ...image, ...change } }))
export const setVideo = (change: Partial<VideoSettings>) =>
  useSettings.setState(({ video }) => ({ video: { ...video, ...change } }))

interface AlsoState {
  projectId: string
  names: string[]
  /** The launch kit, in place of the project's own format and all others. */
  kit: boolean
}

const NONE: AlsoState = { projectId: '', names: [], kit: false }

/** Formats to export besides the project's own. Forgotten with the tab, so nobody gets five films by surprise. */
export const useAlso = create<AlsoState>()(() => NONE)
export const alsoFor = (id: string) => (s: AlsoState) => (s.projectId === id ? s : NONE)

export function toggleAlso(projectId: string, name: string) {
  const { names, kit } = alsoFor(projectId)(useAlso.getState())
  useAlso.setState({ projectId, kit, names: names.includes(name) ? names.filter((n) => n !== name) : [...names, name] })
}

export function toggleKit(projectId: string) {
  const { names, kit } = alsoFor(projectId)(useAlso.getState())
  useAlso.setState({ projectId, names, kit: !kit })
}

/** Longest side of any image. WebP counts to 16383. */
const maxSide = (format: StillFormat) => (format === 'webp' ? 16383 : 16384)
/** Longest side of a film. More is for banners, and few computers draw it in one piece. */
const LONGEST_FILM = 8192
export const IMAGE_SAMPLES = { draft: 16, high: 64, ultra: 256 }

const even = (v: number) => Math.max(2, Math.round(v / 2) * 2)

export const largestWidth = ({ width, height }: Size, format: StillFormat = 'png') =>
  Math.floor(maxSide(format) * Math.min(1, width / height))

export interface Size {
  width: number
  height: number
}

/** Pixels of an image. A width of one's own is that of `main`, the canvas of the project. */
export function imageSize(canvas: Size, { scale, width, format }: ImageSettings, main: Size = canvas): Size {
  const factor = scale === 'custom' ? width / main.width : Number(scale)
  const w = Math.min(largestWidth(canvas, format), Math.max(16, Math.round(canvas.width * factor)))
  return { width: w, height: Math.max(1, Math.round((w * canvas.height) / canvas.width)) }
}

const SIZES = ['720', '1080', '1440', '2160'] as const
/** How far a canvas may be from one of the usual sizes to take its place. */
const NEAR = 1.2

/** Pixels on the short side. A canvas of nearly that size is filmed as it is, pixel for pixel. */
function linesOf({ width, height }: Size, size: VideoSettings['size']): number {
  const short = Math.min(width, height)
  const off = (s: string) => Math.max(short / Number(s), Number(s) / short)
  const nearest = SIZES.reduce((a, b) => (off(b) < off(a) ? b : a))
  return nearest === size && off(size) <= NEAR ? short : Number(size)
}

/** "1080p", or what that is for a canvas of its own size. */
export function sizeLabel(canvas: Size, size: VideoSettings['size']): string {
  const lines = linesOf(canvas, size)
  return lines === 2160 ? '4K' : `${lines}p`
}

export function videoSize({ width, height }: Size, { format, size, gifSize }: VideoSettings): Size {
  const [short, long] = [Math.min(width, height), Math.max(width, height)]
  const k =
    format === 'gif' ? Number(gifSize) / long : Math.min(linesOf({ width, height }, size) / short, LONGEST_FILM / long)
  return { width: even(width * k), height: even(height * k) }
}

const RATES = ['24', '25', '30', '50', '60']

/** Frame rate of the film. Starts out as the project's own. */
export function videoFps(canvas: Canvas, { format, fps, gifFps }: VideoSettings): string {
  if (format === 'gif') return gifFps
  if (RATES.includes(fps)) return fps
  return RATES.includes(String(canvas.fps)) ? String(canvas.fps) : '30'
}

export const fpsOptions = (format: VideoFormat) => (format === 'gif' ? ['10', '15', '20', '25', '50'] : RATES)

export function formatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB']
  let i = 0
  let v = bytes
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000
    i++
  }
  return `${v >= 100 || i === 0 ? Math.round(v) : Number(v.toPrecision(2))} ${units[i]}`
}

/** "8 s", "2 min", "1 h 20 min". Rounded the way people talk about waiting. */
export function formatWait(seconds: number): string {
  if (seconds < 1.5) return '1 s'
  if (seconds < 50) return `${seconds < 10 ? Math.round(seconds) : Math.round(seconds / 5) * 5} s`
  const minutes = Math.max(1, Math.round(seconds / 60))
  if (minutes < 60) return `${minutes} min`
  const rest = Math.round((minutes % 60) / 5) * 5
  const hours = Math.floor(minutes / 60) + (rest === 60 ? 1 : 0)
  return rest % 60 ? `${hours} h ${rest} min` : `${hours} h`
}
