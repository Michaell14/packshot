import type { FrameStats } from '@/engine'

/** Fires after each frame the preview draws. Overlays use it to follow the camera without React. */
const listeners = new Set<(stats: FrameStats) => void>()

export function onFrame(fn: (stats: FrameStats) => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/** The same for what is laid over the picture in pixels, which also moves when the picture changes its size without a frame. */
export function onPlace(over: Element, fn: () => void): () => void {
  const stop = onFrame(fn)
  const sizes = new ResizeObserver(fn)
  sizes.observe(over)
  return () => {
    stop()
    sizes.disconnect()
  }
}

export function emitFrame(stats: FrameStats) {
  for (const fn of listeners) fn(stats)
}

/** Settles once the first picture is on screen. Whatever that picture does not need waits for it. */
export let pictureShown: () => void
export const firstPicture = new Promise<void>((ok) => (pictureShown = ok))

/** Samples gathered before the idle image counts as finished. */
export const REFINE = 64
