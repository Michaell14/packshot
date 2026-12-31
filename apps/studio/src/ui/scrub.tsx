import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import s from './kit.module.css'
import { type Curve, type Unit, bare, tidy } from './number'
import { holdPointer } from './press'

/** One drag, or one visit to the field with the keyboard. Whatever happens in between is undone as one thing. */
export interface ScrubWork {
  end(): void
  /** Escape, or the system taking the pointer away: back to how it was. */
  cancel(): void
}

export interface ScrubProps {
  /** Shown on hover when the label alone is not enough. */
  title?: string
  label: string
  value: number
  onChange(value: number): void
  /** Called before the first change of a drag or a visit. Without it, cancelling writes the old value again. */
  onBegin?(by: 'drag' | 'keys'): ScrubWork
  /** Called with the first character of a number, which counts only later. */
  onType?(): void
  min: number
  max: number
  step?: number
  /** Value restored by a double click, or by Enter in an empty field. */
  reset?: number
  /** Allow typing beyond the slider's ends. */
  hardMin?: number
  hardMax?: number
  /** How the value is written, and what typed numbers mean. */
  format?: Unit
  /** Skew above 1 gives small values more travel. */
  curve?: number
  disabled?: boolean
  /** Marks a value that is not the one of the preset any more. */
  marked?: boolean
  /** What it changes, for others to point at the row. */
  path?: string
}

const between = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
/** No blur at all is written as an endless f-number, which no screen reader can read out. */
const finite = (v: number) => (Number.isFinite(v) ? v : undefined)
const AS_STORED: Curve = { to: (v) => v, from: (v) => v }

/** Whether a value is on its way, in a drag or in a film, and for a moment after. */
function useMoving(value: number) {
  const last = useRef(value)
  const [moving, setMoving] = useState(false)
  useEffect(() => {
    if (last.current === value) return
    last.current = value
    setMoving(true)
    const timer = setTimeout(setMoving, 300, false)
    return () => clearTimeout(timer)
  }, [value])
  return moving
}

/** Pixels a press may wander and still be a click. A finger that scrolls the panel wanders more. */
const SLOP = 3
const TOUCH_SLOP = 6

/** Steps per key. With Shift ten times as far, with Alt a tenth. */
const KEYS: Record<string, number> = { ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10 }

/**
 * Label, value and slider in one row. Drag anywhere, with Shift in big steps
 * and with Alt slowly. Click to type, sums included. Double-click to reset.
 */
export function Scrub({
  label,
  value,
  onChange,
  onBegin,
  onType,
  min,
  max,
  step = 0.01,
  reset,
  hardMin = min,
  hardMax = max,
  format,
  curve = 1,
  disabled,
  marked,
  path,
  title,
}: ScrubProps) {
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  /** Typed, but not applied yet. */
  const [draft, setDraft] = useState<string | null>(null)
  const [focused, setFocused] = useState(false)
  const [wrong, setWrong] = useState(false)
  /** This visit has changed the value, so Escape has something to take back. */
  const [changed, setChanged] = useState(false)
  const visit = useRef<ScrubWork | null>(null)
  const drag = useRef<((cancelled: boolean) => void) | null>(null)
  /** The press that a click belongs to was a drag, so the click means nothing. */
  const dragged = useRef(false)
  const byPointer = useRef(false)
  const moving = useMoving(value)

  const unit = format ?? bare(Math.max(0, Math.ceil(-Math.log10(step) - 1e-9)))
  // Where the slider moves evenly. Mostly that is the value as it is stored.
  const { to, from } = unit.slide ?? AS_STORED
  const [start, end] = [to(min), to(max)]
  const toPos = (at: number) => ((between(at, start, end) - start) / (end - start)) ** (1 / curve)
  const pos = toPos(to(value))
  const zero = start < 0 && end > 0 ? toPos(0) : 0
  const limit = (v: number) => between(tidy(v), hardMin, hardMax)
  const onGrid = (v: number, grid: number) => from(Math.round(to(v) / grid) * grid)

  const begin = (by: 'drag' | 'keys'): ScrubWork => onBegin?.(by) ?? { end: () => {}, cancel: () => onChange(value) }

  /* ------------------------------------------------------------ dragging */

  const press = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !e.isPrimary) return
    dragged.current = false
    if (focused && e.target === input.current) return
    e.preventDefault()
    // Another field may still hold something typed, and nothing else takes its focus away.
    const other = document.activeElement as HTMLElement | null
    if (other?.matches('input, textarea')) other.blur()
    const el = root.current!
    const { pointerId, pointerType, clientX: x0, clientY: y0 } = e
    const touch = pointerType === 'touch'
    const slop = touch ? TOUCH_SLOP : SLOP
    const width = el.clientWidth
    // A typed value may lie beyond the slider. The drag starts from there all the same.
    const [lo, hi] = [Math.min(start, to(value)), Math.max(end, to(value))]
    let p = ((to(value) - lo) / (hi - lo)) ** (1 / curve)
    let sent = value
    let x: number | null = null
    let work: ScrubWork | undefined

    const move = (ev: PointerEvent) => {
      if (x === null) {
        const dx = ev.clientX - x0
        if (Math.abs(dx) < slop || (touch && Math.abs(dx) < Math.abs(ev.clientY - y0))) return
        x = x0 + Math.sign(dx) * slop
        dragged.current = true
        work = begin('drag')
      }
      const slow = ev.altKey || ev.ctrlKey || ev.metaKey
      p = between(p + ((ev.clientX - x) / width) * (slow ? 0.1 : 1), 0, 1)
      x = ev.clientX
      const at = from(lo + p ** curve * (hi - lo))
      const v = limit(between(onGrid(at, ev.shiftKey ? step * 10 : step), from(lo), from(hi)))
      if (v !== sent) onChange((sent = v))
    }
    drag.current = holdPointer(el, pointerId, move, (cancelled) => {
      drag.current = null
      if (cancelled) {
        dragged.current = true
        work?.cancel()
      } else work?.end()
    })
  }

  const click = (e: ReactMouseEvent) => {
    if (dragged.current || focused) return
    byPointer.current = true
    // On a phone the page has to make room for the keyboard. With a mouse it should stay where it is.
    const mouse = (e.nativeEvent as PointerEvent).pointerType === 'mouse'
    input.current?.focus({ preventScroll: mouse })
  }

  /* -------------------------------------------------------------- typing */

  /** The newest value, known before it is drawn: Enter also leaves the field, which must not write it once more. */
  const latest = useRef(value)
  latest.current = value
  const change = (v: number, typed = false) => {
    // Typing what is there already means that it should be so at this moment, which can be a keyframe.
    if (v === latest.current && !typed) return
    latest.current = v
    visit.current ??= begin('keys')
    setChanged(true)
    onChange(v)
  }

  /** Applies what is typed. False when it cannot be read. */
  const apply = (entered = false): boolean => {
    if (draft === null) return true
    const empty = !draft.trim()
    const v = empty && entered ? (reset ?? value) : unit.read(draft, value)
    if (v === null) return empty
    change(limit(v), !empty)
    return true
  }

  const settle = () => {
    visit.current?.end()
    visit.current = null
    setDraft(null)
    setWrong(false)
    setChanged(false)
  }

  const key = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      if (!apply(true)) {
        setWrong(true)
        input.current?.select()
        return
      }
      settle()
      // Who came with the keyboard keeps their place. Who clicked gets the shortcuts of the editor back.
      if (byPointer.current) input.current?.blur()
    } else if (e.key === 'Escape') {
      const touched = draft !== null || changed
      visit.current?.cancel()
      visit.current = null
      settle()
      if (touched) e.stopPropagation()
      if (byPointer.current || !touched) input.current?.blur()
    } else if (KEYS[e.key]) {
      e.preventDefault()
      const by = KEYS[e.key] * step * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1)
      const typed = draft === null ? null : unit.read(draft, value)
      const now = typed ?? value
      change(limit(from(to(unit.exact(now) ? now : onGrid(now, step)) + by)))
      setDraft(null)
      setWrong(false)
    }
  }

  // The text follows the value until somebody types, and stays selected so typing replaces it.
  const untouched = focused && draft === null
  useLayoutEffect(() => {
    if (untouched) input.current?.select()
  }, [untouched, value])

  // A popover can close around a field. What was typed counts, and a drag has to let go.
  const leave = useRef(() => {})
  leave.current = () => {
    drag.current?.(false)
    apply()
    visit.current?.end()
    visit.current = null
  }
  useEffect(() => () => leave.current(), [])

  return (
    <div
      ref={root}
      className={s.scrub}
      title={title}
      data-path={path}
      data-disabled={disabled || undefined}
      data-editing={draft !== null || changed || undefined}
      onPointerDown={press}
      onMouseDown={(e) => {
        if (!focused || e.target !== input.current) e.preventDefault()
      }}
      onClick={click}
      onDoubleClick={(e) => {
        if (reset === undefined || e.target === input.current) return
        setDraft(null)
        change(reset)
        settle()
        input.current?.blur()
      }}
    >
      <div
        className={s.scrubFill}
        style={{ left: `${Math.min(zero, pos) * 100}%`, width: `${Math.abs(pos - zero) * 100}%` }}
      />
      <span className={s.scrubLabel}>
        {label}
        {marked && <i className={s.changed} />}
      </span>
      <input
        ref={input}
        className={s.scrubInput}
        aria-label={label}
        role="spinbutton"
        aria-valuenow={finite(unit.shown(value))}
        aria-valuemin={finite(Math.min(unit.shown(hardMin), unit.shown(hardMax)))}
        aria-valuemax={finite(Math.max(unit.shown(hardMin), unit.shown(hardMax)))}
        aria-valuetext={unit(value)}
        aria-description={marked ? 'Changed from the preset' : undefined}
        aria-invalid={wrong || undefined}
        // The number pad of a phone has no minus sign.
        inputMode={hardMin < 0 ? 'text' : 'decimal'}
        enterKeyHint="done"
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        value={draft ?? (focused ? unit.edit(value) : moving ? unit.moving(value) : unit(value))}
        onFocus={() => setFocused(true)}
        onChange={(e) => {
          if (draft === null) onType?.()
          setDraft(e.target.value)
          setWrong(false)
        }}
        onBlur={() => {
          apply()
          settle()
          setFocused(false)
          byPointer.current = false
        }}
        onKeyDown={key}
      />
    </div>
  )
}
