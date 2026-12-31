import type { Project } from '@packshot/core'
import { type RefObject, useEffect, useState } from 'react'
import { type Pixels, glance, runTrial, type Speed, takeTurn } from '@/engine/export'
import { whenEngine } from '@/store/engine'
import { useEditor } from '@/store/store'
import { inFormat } from '../formats'
import type { Shape } from './plan'
import type { Size } from './settings'

/** Longest side of the preview in pixels, and of those of the other formats. */
const EDGE = 720
const SMALL_EDGE = 560

export function paint(canvas: HTMLCanvasElement | null, picture: CanvasImageSource, width: number, height: number) {
  if (!canvas) return
  const k = Math.min(1, EDGE / Math.max(width, height))
  const w = Math.max(1, Math.round(width * k))
  const h = Math.max(1, Math.round(height * k))
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, w, h)
  ctx.drawImage(picture, 0, 0, w, h)
}

/** Fills a small canvas. The picture is scaled down here, because browsers skip pixels when a style sheet asks for it. */
export function paintSmall(canvas: HTMLCanvasElement, picture: CanvasImageSource, { width, height }: Size) {
  const k = Math.min(1, (canvas.clientWidth * devicePixelRatio) / width)
  if (!k) return
  canvas.width = Math.round(width * k)
  canvas.height = Math.round(height * k)
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(picture, 0, 0, canvas.width, canvas.height)
}

export function toCanvas({ width, height, data }: Pixels): OffscreenCanvas {
  const image = new OffscreenCanvas(width, height)
  image.getContext('2d')!.putImageData(new ImageData(data, width, height), 0, 0)
  return image
}

export interface Preview {
  pixels: Pixels | null
  speed: Speed | null
}

/** Renders the frame at `time` into `canvas` and times it. */
export function usePreview(
  canvas: RefObject<HTMLCanvasElement | null>,
  time: number,
  size: Size,
  cut: boolean,
  paused: boolean,
): Preview {
  const project = useEditor((s) => s.project)
  const [result, setResult] = useState<Preview>({ pixels: null, speed: null })
  // Only the shape matters for the picture. Cost at other sizes follows from the measurement.
  const { width, height } = size
  const shape = (width / height).toFixed(3)

  useEffect(() => {
    if (paused) return
    const stop = new AbortController()
    const show = (pixels: Pixels) => {
      if (stop.signal.aborted) return
      paint(canvas.current, toCanvas(pixels), pixels.width, pixels.height)
      setResult((r) => ({ ...r, pixels }))
    }
    whenEngine()
      .then((engine) =>
        runTrial(engine, project, { view: { time }, width, height, edge: EDGE, transparent: cut }, stop.signal, show),
      )
      .then((speed) => setResult((r) => ({ ...r, speed })))
      .catch((err) => {
        if (!stop.signal.aborted) console.error(err)
      })
    return () => stop.abort()
  }, [project, time, cut, shape, paused])

  return result
}

/** By size, so a post of the launch kit and a square share one layout. */
const laidOut = new WeakMap<Project, Map<string, Promise<Project>>>()

/** The project in another format. What was previewed is what gets exported. */
export function projectIn(project: Project, { name, width, height }: Shape): Promise<Project> {
  if (!name) return Promise.resolve(project)
  let formats = laidOut.get(project)
  if (!formats) laidOut.set(project, (formats = new Map()))
  const key = `${width}x${height}`
  let next = formats.get(key)
  if (!next) {
    next = whenEngine().then((engine) => takeTurn(engine, undefined, () => inFormat(project, { width, height })))
    formats.set(key, next)
    next.catch(() => formats.delete(key))
  }
  return next
}

/** The frame at `time` in other formats, one after another once `ready`. The old ones stay up until then. */
export function useGlances(
  shapes: Shape[],
  time: number,
  cut: boolean,
  ready: boolean,
): ReadonlyMap<string, OffscreenCanvas> {
  const project = useEditor((s) => s.project)
  const [glances, setGlances] = useState<ReadonlyMap<string, OffscreenCanvas>>(new Map())
  const key = shapes.map((s) => s.name).join()

  useEffect(() => {
    if (!ready) return
    const stop = new AbortController()
    const { signal } = stop
    const draw = async () => {
      const engine = await whenEngine()
      for (const shape of shapes) {
        const own = await projectIn(project, shape)
        const k = SMALL_EDGE / Math.max(shape.width, shape.height)
        const size = { width: Math.round(shape.width * k), height: Math.round(shape.height * k) }
        const pixels = await glance(engine, own, { view: { time }, ...size, transparent: cut }, signal)
        if (signal.aborted) return
        setGlances((all) => new Map(all).set(shape.name, toCanvas(pixels)))
      }
    }
    draw().catch((err) => {
      if (!signal.aborted) console.error(err)
    })
    return () => stop.abort()
  }, [project, time, key, cut, ready])

  return glances
}
