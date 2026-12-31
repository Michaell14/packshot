import type { Project } from '@packshot/core'
import { getEngine } from '@/store/engine'

/** Twice the size of a tile, for sharp displays. */
const HEIGHT = 96
const WIDEST = 288

export function smallSize({ width, height }: Project['canvas'], tall = HEIGHT): [number, number] {
  const k = Math.min(tall / height, (tall * (WIDEST / HEIGHT)) / width)
  return [Math.max(1, Math.round(width * k)), Math.max(1, Math.round(height * k))]
}

export function sheet(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return { canvas, ctx: canvas.getContext('2d')! }
}

/** Copies the live picture. Only valid in the task that drew it, which is where `onFrame` calls. */
export function copyLive({ canvas: format }: Project): HTMLCanvasElement | undefined {
  const engine = getEngine()
  if (!engine) return
  const size = smallSize(format)
  const { canvas, ctx } = sheet(...size)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(engine.renderer.domElement, 0, 0, ...size)
  return canvas
}
