import { type GradientStop, type Shot, mixColor } from '@packshot/core'
import { original } from 'immer'
import { Trash2 } from 'lucide-react'
import { type PointerEvent as ReactPointerEvent, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { type EditorState, currentShot, useEditor, valueAt } from '@/store/store'
import { holdPointer, IconButton } from '@/ui'
import { ColorRow, NumberRow, percent } from '../controls'
import { Gesture } from '../viewport/gesture'
import { addColour, pickColours, rewriteShot } from './colours'
import s from './studio.module.css'

const PATH = 'background.gradient.stops'
const MAX = 8

const byPosition = (stops: readonly GradientStop[]) => [...stops].sort((a, b) => a.pos - b.pos)
/** Places of stops in the order they stand in. */
const inOrder = (stops: readonly GradientStop[]) => [...stops.keys()].sort((a, b) => stops[a].pos - stops[b].pos)

/** The stops as they are at the playhead, where each can be on its way somewhere: position and colour in turn. */
const now = (x: EditorState) =>
  currentShot(x).background.gradient.stops.flatMap((_, i) => [valueAt(x, `${PATH}.${i}.pos`), valueAt(x, `${PATH}.${i}.color`)])

function useStops(): GradientStop[] {
  const values = useEditor(useShallow(now))
  return Array.from({ length: values.length / 2 }, (_, i) => ({
    pos: values[2 * i] as number,
    color: values[2 * i + 1] as string,
  }))
}

/** Colour of the gradient at a position, as the renderer blends it. */
function colorAt(stops: GradientStop[], pos: number): string {
  const next = stops.findIndex((x) => x.pos >= pos)
  if (next === 0) return stops[0].color
  if (next < 0) return stops[stops.length - 1].color
  const [a, b] = [stops[next - 1], stops[next]]
  return mixColor(a.color, b.color, (pos - a.pos) / Math.max(1e-6, b.pos - a.pos))
}

/** Click the bar to add a colour, drag to move it, drag it off the bar to remove it. */
export function GradientEditor() {
  const stops = useStops()
  const [active, setActive] = useState(0)
  const bar = useRef<HTMLDivElement>(null)
  const index = Math.min(active, stops.length - 1)
  const { setValue } = useEditor.getState()

  const positionOf = (clientX: number) => {
    const r = bar.current!.getBoundingClientRect()
    return Number(Math.min(1, Math.max(0, (clientX - r.left) / r.width)).toFixed(3))
  }

  const add = (e: ReactPointerEvent) => {
    if (e.button !== 0 || e.target !== bar.current || stops.length >= MAX) return
    const pos = positionOf(e.clientX)
    const added = { pos, color: colorAt(byPosition(stops), pos) }
    const order = inOrder([...stops, added])
    // Only once it is let go, since a finger may just be scrolling past.
    holdPointer(bar.current!, e.pointerId, () => {}, (cancelled) => {
      if (cancelled) return
      rewriteShot((x) => pickColours(addColour(x, PATH, added), PATH, order))
      setActive(order.indexOf(stops.length))
    })
  }

  const without = (i: number) => (x: Shot) => pickColours(x, PATH, [...stops.keys()].filter((k) => k !== i))

  const remove = (i: number) => {
    if (stops.length <= 2) return
    rewriteShot(without(i))
    setActive(Math.max(0, i - 1))
  }

  const drag = (e: ReactPointerEvent<HTMLElement>, i: number) => {
    if (e.button !== 0) return
    // The bar follows the pointer, since a colour dragged off it takes its handle along.
    const el = bar.current!
    setActive(i)
    const gesture = new Gesture()
    const { shotId } = useEditor.getState()
    /** Rewrites the shot as part of the drag, from how it is or else from how it was before. */
    const rewrite = (change: (x: Shot) => Shot, afresh = false) =>
      gesture.commit((p, before) => {
        const at = p.shots.findIndex((x) => x.id === shotId)
        const from = afresh ? before.shots.find((x) => x.id === shotId) : p.shots[at] && original(p.shots[at])
        if (at >= 0 && from) p.shots[at] = change(from)
      })
    let current = stops
    let off = false
    const move = (ev: PointerEvent) => {
      // A click only chooses the colour.
      if (current === stops && Math.abs(ev.clientX - e.clientX) < 3 && Math.abs(ev.clientY - e.clientY) < 3) return
      const r = el.getBoundingClientRect()
      const out = stops.length > 2 && Math.abs(ev.clientY - (r.top + r.height / 2)) > 44
      if (out !== off) rewrite(out ? without(i) : (was) => was, true)
      off = out
      const pos = positionOf(ev.clientX)
      current = stops.map((x, k) => (k === i ? { ...x, pos } : x))
      if (!off) gesture.set({ [`${PATH}.${i}.pos`]: pos })
    }
    holdPointer(el, e.pointerId, move, (cancelled) => {
      if (cancelled || current === stops) return gesture.cancel()
      const order = inOrder(current)
      if (!off) rewrite((x) => pickColours(x, PATH, order))
      setActive(off ? Math.max(0, i - 1) : order.indexOf(i))
      gesture.end()
    })
  }

  const css = byPosition(stops)
    .map((x) => `${x.color} ${x.pos * 100}%`)
    .join(', ')
  return (
    <>
      <div
        ref={bar}
        className={s.gradient}
        style={{ backgroundImage: `linear-gradient(to right in srgb-linear, ${css})` }}
        onPointerDown={add}
      >
        {stops.map((x, i) => (
          <button
            // Stops have no identity beyond their place in the list.
            key={i}
            type="button"
            aria-label={`Colour ${i + 1} at ${percent(x.pos)}`}
            aria-pressed={i === index}
            // On its way it can be beyond the ends of the bar, but its handle has to stay within reach.
            style={{ left: `${Math.min(1, Math.max(0, x.pos)) * 100}%`, background: x.color }}
            onPointerDown={(e) => drag(e, i)}
            onClick={() => setActive(i)}
            onKeyDown={(e) => {
              if (e.key === 'Backspace' || e.key === 'Delete') {
                e.preventDefault()
                remove(i)
              }
              const d = e.key === 'ArrowRight' ? 0.01 : e.key === 'ArrowLeft' ? -0.01 : 0
              if (!d) return
              e.preventDefault()
              setValue(`${PATH}.${i}.pos`, Math.min(1, Math.max(0, x.pos + d * (e.shiftKey ? 10 : 1))))
            }}
          />
        ))}
      </div>
      <div className={s.stop}>
        <ColorRow key={index} path={`${PATH}.${index}.color`} label={`Colour ${index + 1}`} />
        <IconButton label="Remove colour" disabled={stops.length <= 2} onClick={() => remove(index)}>
          <Trash2 size={14} />
        </IconButton>
      </div>
      <NumberRow path={`${PATH}.${index}.pos`} label="Position" min={0} max={1} />
    </>
  )
}
