import { useEffect, useRef } from 'react'
import { currentShot, useEditor } from '@/store/store'
import { focusSpot } from './focus'
import { onFrame } from './frames'
import s from './viewport.module.css'

/** Marks the focused spot while the focus tool is out, and for a moment whenever it moves. */
export function FocusReticle() {
  const el = useRef<HTMLSpanElement>(null)
  const tool = useEditor((x) => x.tool === 'focus')

  useEffect(() => {
    let shown = ''
    let fade = 0
    const place = () => {
      const span = el.current
      if (!span) return
      const st = useEditor.getState()
      const { focus } = currentShot(st)
      const spot = focusSpot()
      span.hidden = !spot
      if (!spot) return
      const centred = focus.mode === 'radial' || focus.mode === 'tilt'
      const key = centred ? `${spot.x},${spot.y}` : `${focus.deviceId}:${focus.point.join()}`
      span.style.left = `${spot.x * 100}%`
      span.style.top = `${spot.y * 100}%`
      if (key === shown) return
      // The first placement only records what was already there.
      if (shown) {
        span.dataset.fresh = ''
        clearTimeout(fade)
        fade = window.setTimeout(() => delete span.dataset.fresh, 900)
      }
      shown = key
    }
    place()
    const stop = onFrame(place)
    return () => {
      stop()
      clearTimeout(fade)
    }
  }, [])

  return <span ref={el} className={s.reticle} data-on={tool || undefined} hidden aria-hidden="true" />
}
