import { type Layer, type TextLayer, fontStack } from '@packshot/core'

/** Width in pixels of `text` set in `font`, a CSS font shorthand. */
export type MeasureText = (text: string, font: string) => number

/** Text is always measured at this size, so a line breaks the same way in the preview and in a 4K export. */
export const EM = 100

/** One word at its place in the block. Units are ems, origin top-left, `y` is the baseline. */
export interface Word {
  text: string
  x: number
  y: number
  width: number
}

export interface TextLayout {
  words: Word[]
  width: number
  height: number
}

export const fontOf = (l: TextLayer) => `${l.italic ? 'italic ' : ''}${Math.round(l.weight)} ${EM}px ${fontStack(l.font)}`

const RTL = /[\u0590-\u08ff\ufb1d-\ufefc]/
/** Holds letters that run right to left. */
export const isRightToLeft = (text: string) => RTL.test(text)
/** The first letter decides which way a mixed text reads. */
export const startsRightToLeft = (text: string) => RTL.test(text.match(/\p{L}/u)?.[0] ?? '')

/** Words, or single CJK characters with the punctuation that must not start a line. */
const TOKENS = /\s+|[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff][\u3001\u3002\uff01\uff0c\uff1f\u300d\u300f\uff09]*|[^\s\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]+/g

/** Lines longer than this are body copy and fill each line. Shorter blocks get lines of even length. */
const BALANCED_LINES = 4
/** Half the height of a capital letter. Centring on capitals looks centred, centring on the em box does not. */
const HALF_CAP = 0.355

interface Token {
  text: string
  width: number
  /** Space before the word, unless it starts a line. */
  gap: number
}

const spanOf = (line: Token[]) => line.reduce((sum, t, i) => sum + t.width + (i ? t.gap : 0), 0)

function breakLines(tokens: Token[], max: number): Token[][] {
  const lines: Token[][] = []
  let line: Token[] = []
  let x = 0
  for (const t of tokens) {
    if (line.length && x + t.gap + t.width > max) {
      lines.push(line)
      line = []
      x = 0
    }
    x += t.width + (line.length ? t.gap : 0)
    line.push(t)
  }
  lines.push(line)
  return lines
}

/** Breaks a paragraph, then narrows the measure as far as it goes without adding a line. */
function balance(tokens: Token[], max: number): Token[][] {
  const lines = breakLines(tokens, max)
  if (lines.length < 2 || lines.length > BALANCED_LINES) return lines
  let lo = 0
  let hi = max
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2
    if (breakLines(tokens, mid).length > lines.length) lo = mid
    else hi = mid
  }
  return breakLines(tokens, hi)
}

/** Where lines wrap, in ems. 0 when they do not. */
export const wrapWidth = (l: TextLayer, aspect: number) => (l.width > 0 ? (l.width * aspect) / l.size : 0)

/** Sets a text layer. `aspect` is the frame's width over its height. */
export function layoutText(layer: TextLayer, aspect: number, measure: MeasureText): TextLayout {
  const font = fontOf(layer)
  const widthOf = (text: string) => measure(text, font) / EM + layer.tracking * [...text].length
  const max = wrapWidth(layer, aspect) || Number.POSITIVE_INFINITY
  const space = widthOf(' ')

  const lines: Token[][] = []
  for (const paragraph of layer.text.split('\n')) {
    const tokens: Token[] = []
    let gap = 0
    for (const [part] of paragraph.matchAll(TOKENS)) {
      if (part.trim() === '') gap = space * part.length
      else {
        tokens.push({ text: part, width: widthOf(part), gap })
        gap = 0
      }
    }
    for (const line of balance(tokens, max)) {
      const text = line.map((t) => (t.gap ? ` ${t.text}` : t.text)).join('').trim()
      // Right-to-left lines stay whole, so the browser can put mixed directions in order.
      lines.push(isRightToLeft(text) ? [{ text, width: widthOf(text), gap: 0 }] : line)
    }
  }

  // Tracking after the last letter of a line is not part of what you see.
  const spans = lines.map((line) => Math.max(0, spanOf(line) - (line.length ? layer.tracking : 0)))
  const width = layer.width > 0 ? max : Math.max(0.1, ...spans)
  const slack = { left: 0, center: 0.5, right: 1 }[layer.align]
  const words: Word[] = []
  lines.forEach((line, i) => {
    let x = (width - spans[i]) * slack
    line.forEach((t, k) => {
      if (k) x += t.gap
      words.push({ text: t.text, x, y: (i + 0.5) * layer.leading + HALF_CAP, width: t.width })
      x += t.width
    })
  })
  return { words, width, height: lines.length * layer.leading }
}

/** A layer's box in fractions of the frame, origin top-left. It is rotated by `layer.rotation` about its centre. */
export interface LayerBox {
  x: number
  y: number
  w: number
  h: number
}

/**
 * Where a layer sits. The anchor is the centre of the box, except that left
 * and right aligned text hangs from its own edge, so it grows away from it.
 * `imageAspect` is the picture's width over its height.
 */
export function layerBounds(layer: Layer, canvasAspect: number, measureText: MeasureText, imageAspect = 1): LayerBox {
  let w: number
  let h: number
  let hang = 0.5
  if (layer.type === 'text') {
    const block = layoutText(layer, canvasAspect, measureText)
    w = (block.width * layer.size) / canvasAspect
    h = block.height * layer.size
    hang = { left: 0, center: 0.5, right: 1 }[layer.align]
  } else if (layer.type === 'glass') {
    w = layer.w / canvasAspect
    h = layer.h
  } else {
    w = (layer.size * imageAspect) / canvasAspect
    h = layer.size
  }
  return { x: layer.x - w * hang, y: layer.y - h / 2, w, h }
}
