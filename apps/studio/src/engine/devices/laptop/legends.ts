import geist from '@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?url'
import * as THREE from 'three'
import type { MaterialKit } from '../../materials'

/**
 * Key legends. Letters are set in Geist and symbols are drawn from our own
 * paths, all into one single-channel atlas. The shader sharpens the coverage
 * edge when a macro shot magnifies it, so legends stay crisp without the cost
 * of a distance field.
 */

/** Keys from left to right as `code` or `code:width`, where 1 is a letter key. */
export type KeyRow = string[]

interface Mark {
  text?: string
  glyph?: string
  /** Cap height of text or box size of a glyph, in millimetres. */
  size: number
  weight?: number
  /** Position on the key, from its centre. */
  x: number
  y: number
  align?: 'left' | 'right'
}

const FAMILY = 'Packshot Keycaps'
const CAP_HEIGHT = 0.71
/** Atlas pixels per millimetre of key. */
const DENSITY = 34
const ATLAS_WIDTH = 2048
const PAD = 5

// Awaited while this module loads, so a keyboard is never built with a fallback font.
await new FontFace(FAMILY, `url(${geist})`, { weight: '100 900' }).load().then(
  (f) => document.fonts.add(f),
  () => undefined,
)

/** Stroked symbols on a 24 unit grid, y down. A leading `*` fills the path instead. */
const GLYPHS: Record<string, string> = {
  dim:
    'M12 8.2a3.8 3.8 0 1 0 0 7.6a3.8 3.8 0 0 0 0-7.6zM12 3.8v.01M17.8 6.2v.01' +
    'M20.2 12v.01M17.8 17.8v.01M12 20.2v.01M6.2 17.8v.01M3.8 12v.01M6.2 6.2v.01',
  bright:
    'M12 7.8a4.2 4.2 0 1 0 0 8.4a4.2 4.2 0 0 0 0-8.4zM12 2v2.4M19 5l-1.7 1.7' +
    'M22 12h-2.4M19 19l-1.7-1.7M12 22v-2.4M5 19l1.7-1.7M2 12h2.4M5 5l1.7 1.7',
  windows: 'M2.5 5h9.5v6H2.5zM5.5 14.5H12v4.5H5.5zM15.5 5h6v14h-6z',
  search: 'M10.4 4.2a6.2 6.2 0 1 0 0 12.4a6.2 6.2 0 0 0 0-12.4zM15 15l5.4 5.4',
  mic:
    'M12 2.8a3 3 0 0 1 3 3v5.4a3 3 0 0 1-6 0V5.8a3 3 0 0 1 3-3z' +
    'M5.8 11a6.2 6.2 0 0 0 12.4 0M12 17.2v3.6M8.6 20.8h6.8',
  moon: 'M19.6 14.4A8 8 0 1 1 9.6 4.4a6.6 6.6 0 0 0 10 10z',
  back: 'M10.8 7L2.6 12l8.2 5zM20.8 7l-8.2 5 8.2 5z',
  forward: 'M13.2 7l8.2 5-8.2 5zM3.2 7l8.2 5-8.2 5z',
  play: 'M3 7l9 5-9 5zM16 7v10M20 7v10',
  mute: 'M4 9.6h3.2L12 5.6v12.8l-4.8-4H4zM3.4 3.4l16.8 16.8',
  quiet: 'M5 9.6h3.2L13 5.6v12.8l-4.8-4H5zM16.4 9.4a4 4 0 0 1 0 5.2',
  loud:
    'M2 9.6h3.2L10 5.6v12.8l-4.8-4H2zM13.4 9.4a4 4 0 0 1 0 5.2' +
    'M16.4 7a7.6 7.6 0 0 1 0 10M19.4 4.8a11 11 0 0 1 0 14.4',
  screen: 'M3 5h18v11.5H3zM8.5 20h7',
  delete: 'M9 5.6h10.4a1.6 1.6 0 0 1 1.6 1.6v9.6a1.6 1.6 0 0 1-1.6 1.6H9L3 12zM11.9 9.3l5.4 5.4M17.3 9.3l-5.4 5.4',
  tab: 'M2.5 12h14.6M12 6.8l5.2 5.2-5.2 5.2M20.8 6v12',
  shift: 'M12 4L3.8 12.6h4.4v6.8h7.6v-6.8h4.4z',
  caps: 'M12 2.6l-8.2 8.6h4.4v4.6h7.6v-4.6h4.4zM8.2 19.8h7.6',
  return: 'M19.8 5.6v5.6a2 2 0 0 1-2 2H4.2M8.8 8.4l-4.6 4.8 4.6 4.8',
  globe:
    'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM3 12h18M12 3v18' +
    'M12 3c-5.4 5-5.4 13 0 18M12 3c5.4 5 5.4 13 0 18M4.6 7.2h14.8M4.6 16.8h14.8',
  caret: 'M5.6 14.8L12 8.2l6.4 6.6',
  option: 'M2.8 6.6h5.4L15 17.4h6.2M14.6 6.6h6.6',
  command:
    'M9 9h6v6H9zM9 9V6.4A2.6 2.6 0 1 0 6.4 9zM15 9h2.6A2.6 2.6 0 1 0 15 6.4z' +
    'M15 15v2.6a2.6 2.6 0 1 0 2.6-2.6zM9 15H6.4A2.6 2.6 0 1 0 9 17.6z',
  super: 'M12 4.4l7.6 7.6-7.6 7.6L4.4 12z',
  power: 'M12 3v8.6M7.2 6a8 8 0 1 0 9.6 0',
  dot: '*M12 4a8 8 0 1 0 0 16a8 8 0 0 0 0-16z',
  up: '*M12 6.5l6 11H6z',
  down: '*M12 17.5l6-11H6z',
  left: '*M6.5 12l11 6V6z',
  right: '*M17.5 12l-11 6V6z',
}

const SHIFTED: Record<string, string> = {
  '`': '~', '1': '!', '2': '@', '3': '#', '4': '$', '5': '%', '6': '^', '7': '&', '8': '*', '9': '(', '0': ')',
  '-': '_', '=': '+', '[': '{', ']': '}', '\\': '|', ';': ':', "'": '"', ',': '<', '.': '>', '/': '?',
}

const FUNCTION_ROW = {
  mac: ['dim', 'bright', 'windows', 'search', 'mic', 'moon', 'back', 'play', 'forward', 'mute', 'quiet', 'loud'],
  pc: ['mute', 'quiet', 'loud', 'mic', 'dim', 'bright', 'screen', 'moon', 'search', 'back', 'play', 'forward'],
}

/** What is printed on a key of the given size. */
export function marks(code: string, w: number, h: number, style: 'mac' | 'pc'): Mark[] {
  const edge = 3
  const low = -h / 2 + 4.2
  const word = (text: string, align: 'left' | 'right' = 'left'): Mark => ({
    text, size: 2, weight: 420, align, x: (align === 'left' ? -1 : 1) * (w / 2 - edge), y: low,
  })
  const symbol = (glyph: string, align: 'left' | 'right', y = low): Mark => ({
    glyph, size: 4.1, align, x: (align === 'left' ? -1 : 1) * (w / 2 - edge + 0.3), y,
  })
  if (/^[a-z]$/.test(code)) return [{ text: code.toUpperCase(), size: 4, weight: 350, x: 0, y: 0 }]
  if (SHIFTED[code]) {
    const digit = /\d/.test(code)
    return [
      { text: SHIFTED[code], size: digit ? 2.8 : 3.3, weight: 350, x: 0, y: 3.4 },
      { text: code, size: digit ? 3.8 : 3.3, weight: 350, x: 0, y: -3.4 },
    ]
  }
  if (/^f\d+$/.test(code))
    return [
      { glyph: FUNCTION_ROW[style][Number(code.slice(1)) - 1], size: 4, x: 0, y: 2.2 },
      { text: code.toUpperCase(), size: 1.5, weight: 560, x: 0, y: -4.3 },
    ]
  const [name, side = 'left'] = code.split('-') as [string, ('left' | 'right')?]
  switch (name) {
    case 'esc':
      return [word('esc')]
    case 'delete':
    case 'return':
      return [symbol(name, 'right')]
    case 'tab':
      return [symbol(name, 'left')]
    case 'shift':
      return [symbol(name, side)]
    case 'caps':
      return [symbol(name, 'left'), { glyph: 'dot', size: 1.5, x: -w / 2 + 3.6, y: h / 2 - 3.8 }]
    case 'fn':
      return style === 'mac' ? [symbol('globe', 'left'), word('fn', 'right')] : [word('fn')]
    case 'control':
      return style === 'mac' ? [symbol('caret', 'left', 3.3), word('control')] : [word('ctrl')]
    case 'option':
    case 'command':
      return [symbol(name, side, 3.3), word(name, side)]
    case 'alt':
      return [word('alt', side)]
    case 'super':
      return [{ glyph: 'super', size: 4.6, x: 0, y: 0 }]
    case 'power':
      return [{ glyph: 'power', size: 4.4, x: 0, y: 0 }]
    case 'up':
    case 'down':
    case 'left':
    case 'right':
      return [{ glyph: name, size: 2.5, x: 0, y: 0 }]
    default:
      return []
  }
}

/** Printed area of one mark: atlas rectangle, size on the key and offset from the mark's position. */
interface Region {
  uv: [u0: number, v0: number, u1: number, v1: number]
  w: number
  h: number
  dx: number
  dy: number
}

const keyOf = (m: Mark) => `${m.text ?? ''}|${m.glyph ?? ''}|${m.size}|${m.weight ?? 400}|${m.align ?? ''}`

export interface Atlas {
  texture: THREE.DataTexture
  region(m: Mark): Region
}

/** Draws every distinct mark once and packs them into shelves. */
function draw(all: Mark[]): Atlas {
  const canvas = document.createElement('canvas')
  canvas.width = ATLAS_WIDTH
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const font = (m: Mark) => `${m.weight ?? 400} ${(m.size / CAP_HEIGHT) * DENSITY}px "${FAMILY}", system-ui, sans-serif`
  const boxes = [...new Map(all.map((m) => [keyOf(m), m]))].map(([key, m]) => {
    if (m.glyph) {
      const px = (m.size + 0.5) * DENSITY
      const shift = m.align ? ((m.align === 'left' ? 1 : -1) * m.size) / 2 : 0
      return { key, m, w: px, h: px, dx: shift, dy: 0, left: px / 2, base: px / 2 }
    }
    ctx.font = font(m)
    const t = ctx.measureText(m.text!)
    const left = t.actualBoundingBoxLeft + PAD
    const w = left + t.actualBoundingBoxRight + PAD
    const base = t.actualBoundingBoxAscent + PAD
    const h = base + t.actualBoundingBoxDescent + PAD
    const dx = m.align ? ((m.align === 'left' ? 1 : -1) * (w - PAD * 2)) / 2 : 0
    // Text keeps its baseline. Marks that float above it are centred on their ink instead.
    const dy = /^[~`*^"']$/.test(m.text!) ? 0 : base - h / 2 - (m.size * DENSITY) / 2
    return { key, m, w, h, dx: dx / DENSITY, dy: dy / DENSITY, left, base }
  })
  boxes.sort((a, b) => b.h - a.h)
  let x = PAD
  let y = PAD
  let shelf = 0
  const placed = boxes.map((b) => {
    if (x + b.w + PAD > ATLAS_WIDTH) {
      x = PAD
      y += shelf + PAD
      shelf = 0
    }
    const spot = { ...b, px: x, py: y }
    x += Math.ceil(b.w) + PAD
    shelf = Math.max(shelf, Math.ceil(b.h))
    return spot
  })
  const height = Math.min(ATLAS_WIDTH, Math.ceil((y + shelf + PAD) / 4) * 4)
  canvas.height = height
  ctx.fillStyle = ctx.strokeStyle = '#fff'
  ctx.lineCap = ctx.lineJoin = 'round'
  const regions = new Map<string, Region>()
  for (const b of placed) {
    ctx.save()
    ctx.translate(b.px + b.left, b.py + b.base)
    if (b.m.glyph) {
      const path = GLYPHS[b.m.glyph]
      const k = (b.m.size * DENSITY) / 24
      ctx.scale(k, k)
      ctx.translate(-12, -12)
      ctx.lineWidth = 1.55
      if (path.startsWith('*')) ctx.fill(new Path2D(path.slice(1)))
      else ctx.stroke(new Path2D(path))
    } else {
      ctx.font = font(b.m)
      ctx.fillText(b.m.text!, 0, 0)
    }
    ctx.restore()
    regions.set(b.key, {
      uv: [b.px / ATLAS_WIDTH, b.py / height, (b.px + b.w) / ATLAS_WIDTH, (b.py + b.h) / height],
      w: b.w / DENSITY,
      h: b.h / DENSITY,
      dx: b.dx,
      dy: b.dy,
    })
  }
  const pixels = ctx.getImageData(0, 0, ATLAS_WIDTH, height).data
  const coverage = new Uint8Array(ATLAS_WIDTH * height)
  for (let i = 0; i < coverage.length; i++) coverage[i] = pixels[i * 4 + 3]
  const texture = new THREE.DataTexture(coverage, ATLAS_WIDTH, height, THREE.RedFormat)
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.anisotropy = 16
  texture.needsUpdate = true
  return { texture, region: (m) => regions.get(keyOf(m))! }
}

const atlases = new Map<string, Atlas>()

/** Atlases live as long as the page: they are small and every laptop shares them. */
export function atlasFor(style: 'mac' | 'pc', all: () => Mark[]): Atlas {
  let a = atlases.get(style)
  if (!a) {
    a = draw(all())
    atlases.set(style, a)
  }
  return a
}

/** Paint for legends. `glow` stands in for a backlight. */
export const legendPaint = (kit: MaterialKit, atlas: Atlas, style: string, color: string, glow: number) =>
  kit.custom(`legend:${style}:${color}:${glow}`, () => {
    const m = new THREE.MeshPhysicalMaterial({
      color,
      roughness: 0.6,
      emissive: color,
      emissiveIntensity: glow,
      transparent: true,
      depthWrite: false,
      // No slope factor: on caps seen edge-on it would lift the print in front of the lid.
      polygonOffset: true,
      polygonOffsetUnits: -4,
    })
    m.onBeforeCompile = (shader) => {
      shader.uniforms.tLegend = { value: atlas.texture }
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vLegend;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLegend = uv;')
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D tLegend;\nvarying vec2 vLegend;')
        .replace(
          '#include <alphamap_fragment>',
          /* glsl */ `
float ink = texture2D(tLegend, vLegend).r;
vec2 texels = vLegend * vec2(textureSize(tLegend, 0));
float perPixel = max(length(dFdx(texels)), length(dFdy(texels)));
if (perPixel < 1.0) ink = clamp((ink - 0.5) / perPixel + 0.5, 0.0, 1.0);
diffuseColor.a *= ink;`,
        )
    }
    m.customProgramCacheKey = () => 'legend'
    return m
  })
