import type { TextLayer } from '@packshot/core'
import { fontStack } from '@packshot/core'
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { measureText } from '@/engine/layers'
import { EM, fontOf } from '@/engine/layers/layout'
import { Step } from '@/store/step'
import type { Box } from './layer-box'
import { PICTURE } from './nudge'
import { stopTyping, useTyping } from './typing'
import { inField, inText, placeAt, typed, wrapped } from './wrapped'
import s from './viewport.module.css'

/** Milliseconds after which the next letter is an undo step of its own while typing. */
const PHRASE = 700
/** The picture centres lines on their capitals, half of which are this high. See `layoutText`. */
const HALF_CAP = 0.355

let pen: CanvasRenderingContext2D | null = null
/** How far below the middle of a line a browser puts the letters, in ems. */
function middleOf(font: string): number {
  pen ??= document.createElement('canvas').getContext('2d')
  if (!pen) return HALF_CAP
  pen.font = font
  const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = pen.measureText('')
  return (up - down) / 2 / EM
}

interface Props {
  layer: TextLayer
  /** Where it is, in the units of `boxOf`. */
  box: Box
  aspect: number
}

/**
 * A field without a look of its own over a text: the letters are those of the
 * picture, and the browser brings the caret, the selection and the keyboard.
 */
export function TextOnPicture({ layer, box, aspect }: Props) {
  const field = useRef<HTMLTextAreaElement>(null)
  const [step] = useState(() => new Step())
  /** Letters that are still being put together, such as an accent or a Chinese syllable. */
  const [composing, setComposing] = useState<string | null>(null)
  /** Place in the text the caret goes to once the picture has set its lines. */
  const caret = useRef<number>(null)
  const history = useRef({ past: [] as { text: string; at: number }[], future: [] as { text: string; at: number }[], last: 0 })
  const lines = wrapped(layer, aspect, measureText)

  useEffect(() => {
    const el = field.current!
    el.focus({ preventScroll: true })
    const { at } = useTyping.getState()
    if (!at) return el.select()
    const turn = (-box.rotation * Math.PI) / 180
    const [dx, dy] = [at.x * aspect - box.x, at.y - box.y]
    const x = dx * Math.cos(turn) - dy * Math.sin(turn) + box.w / 2
    const y = dx * Math.sin(turn) + dy * Math.cos(turn) + box.h / 2
    const place = placeAt(layer, aspect, measureText, x / layer.size, y / layer.size)
    el.setSelectionRange(place, place)
    // Where it goes is settled once, when the text is opened.
  }, [])

  useLayoutEffect(() => {
    if (caret.current === null || composing !== null) return
    const at = inField(lines, caret.current)
    field.current!.setSelectionRange(at, at)
    caret.current = null
  })

  const write = (text: string, at: number) => {
    caret.current = at
    step.set({ [`layers.${layer.id}.text`]: text })
  }

  const change = (shown: string, at: number) => {
    const next = typed(lines, shown, at)
    const now = performance.now()
    const h = history.current
    if (now - h.last > PHRASE || !h.past.length) h.past.push({ text: layer.text, at: inText(lines, field.current!.selectionStart) })
    h.last = now
    h.future = []
    write(next.text, next.caret)
  }

  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      field.current!.blur()
      // The next arrow key is about where the words stand.
      document.querySelector<HTMLElement>(`[${PICTURE}]`)?.focus({ preventScroll: true })
      return
    }
    const letter = e.key.toLowerCase()
    if (!(e.metaKey || e.ctrlKey) || (letter !== 'z' && letter !== 'y')) return
    // The field is filled again after every letter, which its own undo does not survive.
    e.preventDefault()
    e.stopPropagation()
    const h = history.current
    const [from, to] = letter === 'y' || e.shiftKey ? [h.future, h.past] : [h.past, h.future]
    const last = from.pop()
    if (!last) return
    to.push({ text: layer.text, at: inText(lines, field.current!.selectionStart) })
    h.last = 0
    write(last.text, last.at)
  }

  const middle = middleOf(fontOf(layer))
  return (
    <textarea
      ref={field}
      className={s.words}
      data-align={layer.align}
      aria-label="Text on the picture"
      dir="auto"
      spellCheck={false}
      value={composing ?? lines.shown}
      onChange={(e) => {
        if ((e.nativeEvent as InputEvent).isComposing) setComposing(e.target.value)
        else change(e.target.value, e.target.selectionStart)
      }}
      onCompositionEnd={(e) => {
        const { value, selectionStart } = e.currentTarget
        setComposing(null)
        change(value, selectionStart)
      }}
      onKeyDown={key}
      onBlur={stopTyping}
      // Both the box around it and the camera would take the pointer.
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        fontFamily: fontStack(layer.font),
        fontWeight: Math.round(layer.weight),
        fontStyle: layer.italic ? 'italic' : undefined,
        fontSize: `${(layer.size / aspect) * 100}cqw`,
        lineHeight: layer.leading,
        letterSpacing: `${layer.tracking}em`,
        textAlign: layer.align,
        caretColor: layer.color,
        translate: `0 ${HALF_CAP - middle}em`,
      }}
    />
  )
}
