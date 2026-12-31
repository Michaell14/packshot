import * as THREE from 'three'
import { EM } from './layout'

/** Room above and below the baseline, and around each word for overhang and blur. In ems. */
export const ASCENT = 1.05
const DESCENT = 0.42
export const PAD = 0.4
const ROW = ASCENT + DESCENT + PAD * 2
const MAX_SIDE = 4096
const NATIVE_TRACKING = 'letterSpacing' in (globalThis.CanvasRenderingContext2D?.prototype ?? {})

/** Has glyphs that bring their own colour. */
export const isColorful = (text: string) => /\p{Extended_Pictographic}/u.test(text)

export interface AtlasOptions {
  font: string
  /** In ems. */
  tracking: number
  /** Raster size of one em in pixels. */
  px: number
  direction: CanvasDirection
}

/** Draws text with letter spacing, also where the canvas has no support for it. */
function drawTracked(c: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number) {
  if (NATIVE_TRACKING || !spacing) {
    if (NATIVE_TRACKING) c.letterSpacing = `${spacing}px`
    c.fillText(text, x, y)
    return
  }
  // Measuring each prefix keeps the kerning between letters.
  let before = ''
  let i = 0
  for (const glyph of text) {
    c.fillText(glyph, x + c.measureText(before).width + spacing * i++, y)
    before += glyph
  }
}

/**
 * Every distinct word of a text, drawn once into a texture with space around
 * it. Words can then rise, blur and fade on their own without touching the
 * canvas again.
 */
export class Atlas {
  readonly canvas = document.createElement('canvas')
  readonly texture: THREE.CanvasTexture
  /** Word to its cell in texture coordinates: x, y, width, height. */
  readonly cells = new Map<string, [number, number, number, number]>()
  /** Pixels per em after fitting the texture. */
  readonly px: number
  /** The texture holds real colours, not just coverage. */
  readonly colored: boolean

  constructor(words: Iterable<{ text: string; width: number }>, color: string, o: AtlasOptions) {
    const sizes = new Map<string, number>()
    for (const w of words) sizes.set(w.text, w.width)
    this.colored = [...sizes.keys()].some(isColorful)

    let px = o.px
    let plan = pack(sizes, px)
    while (plan.width > MAX_SIDE || plan.height > MAX_SIDE) plan = pack(sizes, (px *= 0.8))
    this.px = px

    const { canvas } = this
    canvas.width = plan.width
    canvas.height = plan.height
    const c = canvas.getContext('2d')!
    const scale = px / EM
    c.fillStyle = this.colored ? color : '#ffffff'
    c.textRendering = 'geometricPrecision'
    c.fontKerning = 'normal'
    c.textAlign = 'left'
    c.direction = o.direction
    for (const [text, [x, y, w, h]] of plan.places) {
      c.setTransform(scale, 0, 0, scale, x, y)
      c.font = o.font
      drawTracked(c, text, PAD * EM, (PAD + ASCENT) * EM, o.tracking * EM)
      this.cells.set(text, [x / plan.width, y / plan.height, w / plan.width, h / plan.height])
    }
    const t = new THREE.CanvasTexture(canvas)
    t.flipY = false
    t.premultiplyAlpha = true
    t.minFilter = THREE.LinearMipmapLinearFilter
    this.texture = t
  }

  dispose() {
    this.texture.dispose()
  }
}

/** Rows of equal height, filled left to right in a roughly square sheet. */
function pack(sizes: Map<string, number>, px: number) {
  const row = Math.ceil(ROW * px)
  const spans = [...sizes].map(([text, width]) => [text, Math.ceil((width + PAD * 2) * px)] as const)
  const area = spans.reduce((sum, [, w]) => sum + w * row, 0)
  const side = Math.max(...spans.map(([, w]) => w), Math.min(MAX_SIDE, Math.sqrt(area) * 1.15))
  const places = new Map<string, [number, number, number, number]>()
  let x = 0
  let y = 0
  let right = 0
  for (const [text, w] of spans) {
    if (x + w > side) {
      x = 0
      y += row
    }
    places.set(text, [x, y, w, row])
    x += w
    right = Math.max(right, x)
  }
  // Whole multiples of 32 keep the first five mip levels free of resampling error.
  const round = (v: number) => Math.ceil(v / 32) * 32
  return { width: round(right), height: round(y + row), places }
}
