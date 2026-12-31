import type { Layer } from '@packshot/core'
import { fitted, layerBounds, measureText } from '@/engine/layers'
import { getEngine } from '@/store/engine'
import { type EditorState, assetById, currentShot, useEditor, valueAt } from '@/store/store'
import { showSection } from '../sections'

/**
 * Where layers sit in the frame, for hit testing, handles and snapping.
 * Lengths are in frame heights so shapes keep their proportions while rotated.
 */
export interface Box {
  /** Centre. `x` runs from 0 to the frame's aspect ratio, `y` from 0 to 1. */
  x: number
  y: number
  w: number
  h: number
  /** Degrees, clockwise. */
  rotation: number
}

/** A layer as it is drawn at the playhead: with its animation applied, and its text in the size that fits. */
export function layerNow(s: EditorState, layer: Layer): Layer {
  const prefix = `layers.${layer.id}.`
  const out: Record<string, unknown> = { ...layer }
  for (const path in currentShot(s).tracks)
    if (path.startsWith(prefix)) out[path.slice(prefix.length)] = valueAt(s, path)
  const { width, height } = s.project.canvas
  return fitted(out as Layer, layer, width / height)
}

export function boxOf(layer: Layer, aspect: number, s = useEditor.getState()): Box {
  const picture = layer.type === 'image' ? assetById(s, layer.assetId) : undefined
  const { x, y, w, h } = layerBounds(
    layer,
    aspect,
    measureText,
    picture?.width && picture.height ? picture.width / picture.height : 1,
  )
  return { x: (x + w / 2) * aspect, y: y + h / 2, w: w * aspect, h, rotation: layer.rotation }
}

/** Topmost visible layer under a point given in canvas fractions. */
export function layerAt(fx: number, fy: number, aspect: number): string | null {
  const s = useEditor.getState()
  const { layers } = currentShot(s)
  let device: boolean | undefined
  /** Layers behind the devices can only be reached where no device covers them. */
  const covered = () => (device ??= !!getEngine()?.pick(fx, fy))
  const order = [...layers.filter((l) => l.depth === 'behind'), ...layers.filter((l) => l.depth === 'front')].reverse()
  for (const raw of order) {
    if (!raw.visible) continue
    const layer = layerNow(s, raw)
    if (layer.opacity < 0.02) continue
    const b = boxOf(layer, aspect, s)
    const a = (-b.rotation * Math.PI) / 180
    const dx = fx * aspect - b.x
    const dy = fy - b.y
    const x = dx * Math.cos(a) - dy * Math.sin(a)
    const y = dx * Math.sin(a) + dy * Math.cos(a)
    const slack = 0.006
    if (Math.abs(x) > b.w / 2 + slack || Math.abs(y) > b.h / 2 + slack) continue
    return raw.depth === 'behind' && covered() ? null : raw.id
  }
  return null
}

export const TEXT_FIELD = 'layer-text'

/** Selects a layer and, for text, puts the cursor in its field. */
export function editText(id: string) {
  useEditor.getState().select({ layerId: id })
  showSection('Layers')
  let frames = 30
  const enter = () => {
    const field = document.getElementById(TEXT_FIELD) as HTMLTextAreaElement | null
    // On a phone the section may still be loading.
    if (!field) return void (frames-- && requestAnimationFrame(enter))
    field.select()
    // Selecting brings the caret into view, which can be a single line at the bottom of the panel.
    field.scrollIntoView({ block: 'nearest' })
  }
  requestAnimationFrame(enter)
}

/* ------------------------------------------------------------- snapping */

export interface Guide {
  axis: 'x' | 'y'
  /** Position in frame heights. */
  at: number
}

const MARGIN = 0.05

/**
 * Nudges a dragged box onto nearby alignment lines: the frame's centre, edges
 * and margins, and the centres and edges of other layers.
 */
export function snap(box: Box, others: Box[], aspect: number, reach: number): { x: number; y: number; guides: Guide[] } {
  const guides: Guide[] = []
  const align = (axis: 'x' | 'y') => {
    const at = axis === 'x' ? box.x : box.y
    const half = (axis === 'x' ? box.w : box.h) / 2
    const end = axis === 'x' ? aspect : 1
    const lines = [end / 2, 0, end, MARGIN, end - MARGIN]
    for (const o of others) {
      const c = axis === 'x' ? o.x : o.y
      const s = (axis === 'x' ? o.w : o.h) / 2
      lines.push(c, c - s, c + s)
    }
    let best = reach
    let shift = 0
    let line: number | null = null
    // Rotated boxes align by their centre only: their edges are not on the axes.
    for (const offset of box.rotation % 180 === 0 ? [0, -half, half] : [0])
      for (const l of lines) {
        const d = l - (at + offset)
        if (Math.abs(d) >= best) continue
        best = Math.abs(d)
        shift = d
        line = l
      }
    if (line !== null) guides.push({ axis, at: line })
    return at + shift
  }
  return { x: align('x'), y: align('y'), guides }
}
