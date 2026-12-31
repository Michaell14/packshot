import type { View } from '../engine'

export type StillFormat = 'png' | 'jpeg' | 'webp' | 'avif'
export type VideoFormat = 'mp4' | 'webm' | 'gif' | 'png'
export type Codec = 'avc' | 'hevc' | 'av1' | 'vp9'
export type Bitrate = 'compact' | 'high' | 'master'

export interface StillOptions {
  view: View
  width: number
  height: number
  format: StillFormat
  /** Compression of JPEG, WebP and AVIF, 0..1. */
  quality?: number
  /** Images averaged into the result. 16 is a draft, 64 is clean, 256 is flawless. */
  samples?: number
  /** Leaves out the backdrop. JPEG gets white instead. */
  transparent?: boolean
  /** File name without extension. */
  name?: string
}

export interface VideoOptions {
  width: number
  height: number
  fps: number
  format: VideoFormat
  /** Used by MP4, and by WebM for AV1. Falls back to one that works. */
  codec?: Codec
  bitrate?: Bitrate
  /** Images averaged into each frame. They also draw the motion blur. 1 is the preview quality. */
  samples?: number
  /** Leaves out the backdrop. Ignored by MP4, which cannot store it. */
  transparent?: boolean
  /** Part of the timeline in seconds. All of it by default. */
  range?: [start: number, end: number]
  /** Include the soundtrack. On by default. */
  sound?: boolean
  name?: string
  /** Write straight to this file instead of keeping the video in memory. */
  file?: FileSystemFileHandle
}

export interface ExportProgress {
  phase: 'preparing' | 'rendering' | 'finishing'
  /** 0..1 over the whole export. */
  done: number
  /** Frame or image being worked on, starting at 1. */
  frame: number
  frames: number
  /** Seconds left, or null while it is too early to tell. */
  remaining: number | null
  /** A small version of the frame just rendered, a few times a second. Of a still, it as far as it is. */
  picture?: CanvasImageSource
  /** Images averaged into a still by now, and how many it will be. */
  exposure?: { n: number; of: number }
}

export type OnProgress = (progress: ExportProgress) => void

export interface ExportResult {
  /** File name with extension. */
  name: string
  mime: string
  bytes: number
  width: number
  height: number
  /** Missing when the export was written to a file. */
  blob?: Blob
}
