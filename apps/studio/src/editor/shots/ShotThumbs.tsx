import type { Shot } from '@packshot/core'
import { Copy, PaintRoller, Plus, Trash2 } from 'lucide-react'
import { type KeyboardEvent, type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useThumbnail } from '@/lib/media'
import { useEditor } from '@/store/store'
import { IconButton, Tooltip } from '@/ui'
import { chooseMedia, here } from '../intake/place'
import { keepPlace } from '../keep-place'
import { LookPopover } from '../studio/SharedLook'
import { reducedMotion } from '../viewport/gesture'
import { PICTURE } from '../viewport/nudge'
import { deleteShot, duplicateShot, moveShot } from './actions'
import s from './shots.module.css'
import { useThumbs, watchThumbs } from './thumbs'

/** Longest a finger rests on a tile before it lifts off. Anything shorter is a tap or a scroll. */
const HOLD = 320
const SLOP = 4
/** Pixels at either end where a carried tile scrolls the strip. */
const EDGE = 48

interface Carry {
  id: string
  from: number
  to: number
  dx: number
  /** From one tile to the next. */
  step: number
}

/**
 * The shots of a project under a still picture. Shown as soon as there is more
 * than one, because nothing else in image mode tells that the others exist.
 */
export function ShotThumbs() {
  const shots = useEditor((x) => x.project.shots)
  const shotId = useEditor((x) => x.shotId)
  const { width, height } = useEditor((x) => x.project.canvas)
  const row = useRef<HTMLDivElement>(null)
  const { carry, pickUp } = useCarry(row, shots)
  useEffect(watchThumbs, [])

  const tileOf = (id: string) => row.current?.querySelector<HTMLElement>(`[data-shot="${id}"]`)
  useEffect(() => {
    const behavior = reducedMotion.matches ? 'auto' : 'smooth'
    tileOf(shotId)?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior })
  }, [shotId])

  /** Runs a change and leaves the focus on the shot that is current after it. */
  const andFollow = (change: () => void) => {
    change()
    requestAnimationFrame(() => tileOf(useEditor.getState().shotId)?.focus())
  }
  /** With the last shot but one the whole strip goes, and the picture is what is left. */
  const remove = (id: string) =>
    keepPlace(
      () => deleteShot(id),
      () => tileOf(useEditor.getState().shotId) ?? document.querySelector<HTMLElement>(`[${PICTURE}]`),
    )
  const key = (e: KeyboardEvent, { id }: Shot, index: number) => {
    if (e.metaKey || e.ctrlKey) return
    const last = shots.length - 1
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    const to = by ? index + by : { Home: 0, End: last }[e.key]
    if (to !== undefined && e.altKey) andFollow(() => moveShot(id, to))
    else if (to !== undefined) andFollow(() => shots[to] && useEditor.getState().selectShot(shots[to].id))
    else if (e.key === 'Delete' || e.key === 'Backspace') remove(id)
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  const shift = (index: number) => {
    if (!carry) return undefined
    if (index === carry.from) return `translateX(${carry.dx}px)`
    const over = carry.to > carry.from ? index > carry.from && index <= carry.to : index < carry.from && index >= carry.to
    return over ? `translateX(${carry.to > carry.from ? -carry.step : carry.step}px)` : undefined
  }

  return (
    <div className={s.strip} role="group" aria-label="Shots" style={{ ['--shape' as string]: width / height }}>
      <div ref={row} className={s.row} data-carrying={carry ? '' : undefined}>
        {shots.map((shot, i) => (
          <Tooltip key={shot.id} label={shot.name} side="top">
            <button
              type="button"
              className={s.tile}
              data-shot={shot.id}
              data-drop-shot={shot.id}
              data-carried={carry?.id === shot.id || undefined}
              aria-pressed={shot.id === shotId}
              aria-label={`${shot.name}, ${i + 1} of ${shots.length}`}
              tabIndex={shot.id === shotId ? 0 : -1}
              style={{ transform: shift(i) }}
              onPointerDown={(e) => pickUp(e, shot, i)}
              onClick={() => useEditor.getState().selectShot(shot.id)}
              onKeyDown={(e) => key(e, shot, i)}
            >
              <Picture shot={shot} />
            </button>
          </Tooltip>
        ))}
        <Tooltip label="Add pictures" side="top">
          <button
            type="button"
            className={s.add}
            data-drop-shot="new"
            aria-label="Add pictures, each as a new shot"
            onClick={() => void chooseMedia({ ...here(), fresh: 'last' })}
          >
            <Plus size={16} />
          </button>
        </Tooltip>
      </div>
      <div className={s.tools}>
        <LookPopover
          side="top"
          trigger={
            <IconButton label="Use this look in all shots" side="top">
              <PaintRoller size={14} />
            </IconButton>
          }
        />
        <IconButton label="Duplicate shot" side="top" onClick={() => duplicateShot()}>
          <Copy size={14} />
        </IconButton>
        <IconButton label="Delete shot" side="top" onClick={() => remove(shotId)}>
          <Trash2 size={14} />
        </IconButton>
      </div>
    </div>
  )
}

/** The shot as the engine drew it. Until then, what is on its first screen. */
function Picture({ shot }: { shot: Shot }) {
  const thumb = useThumbs((x) => x.thumbs[shot.id])
  const media = useThumbnail(thumb ? null : (shot.devices[0]?.screen.assetId ?? null))
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    if (!thumb || !canvas.current) return
    canvas.current.width = thumb.canvas.width
    canvas.current.height = thumb.canvas.height
    canvas.current.getContext('2d')!.drawImage(thumb.canvas, 0, 0)
  }, [thumb])
  if (thumb) return <canvas ref={canvas} />
  return media ? <img src={media} alt="" draggable={false} /> : null
}

/** Carries a tile to another place: a mouse at once, a finger after a short rest, so the strip still scrolls. */
function useCarry(row: { current: HTMLDivElement | null }, shots: Shot[]) {
  const [carry, setCarry] = useState<Carry | null>(null)
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])

  const pickUp = (e: PointerEvent<HTMLElement>, { id }: Shot, from: number) => {
    const strip = row.current
    if (e.button !== 0 || !strip || shots.length < 2) return
    const tile = e.currentTarget
    const { clientX: x0, pointerId } = e
    const touch = e.pointerType === 'touch'
    const [a, b] = strip.querySelectorAll<HTMLElement>('[data-shot]')
    const step = b.offsetLeft - a.offsetLeft
    const scrolled = strip.scrollLeft
    let lifted = false
    let x = x0
    let to = from
    let frame = 0

    const place = () => {
      const dx = x - x0 + strip.scrollLeft - scrolled
      const held = Math.min((shots.length - 1 - from) * step, Math.max(-from * step, dx))
      to = from + Math.round(held / step)
      setCarry({ id, from, to, dx: held, step })
    }
    const roll = () => {
      const { left, right } = strip.getBoundingClientRect()
      const over = Math.min(0, x - left - EDGE) || Math.max(0, x - right + EDGE)
      const before = strip.scrollLeft
      strip.scrollLeft += Math.round(over / 5)
      if (strip.scrollLeft !== before) place()
      frame = requestAnimationFrame(roll)
    }
    const lift = () => {
      lifted = true
      tile.setPointerCapture(pointerId)
      place()
      frame = requestAnimationFrame(roll)
    }
    const hold = touch ? window.setTimeout(lift, HOLD) : 0

    const move = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      x = ev.clientX
      if (lifted) place()
      else if (Math.abs(x - x0) > SLOP) {
        // A finger that moves before it has rested is scrolling.
        if (touch) finish()
        else lift()
      }
    }
    const finish = () => {
      clearTimeout(hold)
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', finish)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('touchmove', stay)
      stop.current = null
      setCarry(null)
    }
    const up = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      const moved = lifted
      finish()
      if (moved) moveShot(id, to)
    }
    const key = (ev: globalThis.KeyboardEvent) => {
      if (ev.key !== 'Escape' || !lifted) return
      ev.preventDefault()
      ev.stopPropagation()
      finish()
    }
    /** Without this the browser would start to scroll and take the pointer away. */
    const stay = (ev: TouchEvent) => lifted && ev.cancelable && ev.preventDefault()

    stop.current = finish
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', finish)
    window.addEventListener('keydown', key, true)
    window.addEventListener('touchmove', stay, { passive: false })
  }
  return { carry, pickUp }
}
