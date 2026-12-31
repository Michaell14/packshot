/** Pixels along the longer side. The studio shows it for a moment only, and it goes through the storage of the tab. */
const LONG = 1600

/**
 * A small copy of what somebody has just seen, as an address. The studio shows it until it has a picture of its own.
 * `draw` lays the picture on a canvas of this size.
 */
export function glimpse(aspect: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void): string {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(LONG * Math.min(1, aspect))
  canvas.height = Math.round(LONG / Math.max(1, aspect))
  const c = canvas.getContext('2d')!
  c.imageSmoothingQuality = 'high'
  draw(c, canvas.width, canvas.height)
  // Safari would make a PNG of a WebP, which is too much for that storage.
  return canvas.toDataURL('image/jpeg', 0.85)
}
