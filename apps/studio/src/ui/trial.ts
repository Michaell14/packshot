import { type PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef } from 'react'

/** Milliseconds on a choice until it shows, so that nothing flickers while the pointer passes over the others. */
const PAUSE = 150

/** Shows what a choice would do. Returns how to take that back. */
export type Try<V> = (value: V) => () => void

/**
 * Lets a mouse try choices by resting on them. Leaving or Escape takes a trial
 * back, and a click keeps it. A finger has no way to rest without choosing.
 */
export function useTrial<V>(start?: Try<V>) {
  const latest = useRef(start)
  latest.current = start
  const { stop, over } = useMemo(() => {
    let timer = 0
    let end: (() => void) | null = null
    const stop = () => {
      clearTimeout(timer)
      window.removeEventListener('keydown', escape, true)
      end?.()
      end = null
    }
    /** Ahead of the popover around it, which would close, and of what Escape means in the editor. */
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      stop()
    }
    const over = (e: ReactPointerEvent, value: V) => {
      stop()
      if (e.pointerType !== 'mouse' || e.buttons) return
      timer = window.setTimeout(() => {
        end = latest.current?.(value) ?? null
        if (end) window.addEventListener('keydown', escape, true)
      }, PAUSE)
    }
    return { stop, over }
  }, [])
  useEffect(() => stop, [stop])

  /** Goes on the button of a choice. What it shows already has nothing to try. */
  return (value: V, chosen: boolean, choose: () => void) => ({
    onPointerEnter: start && !chosen ? (e: ReactPointerEvent) => over(e, value) : undefined,
    onPointerLeave: start ? stop : undefined,
    onClick: () => {
      choose()
      // Only now, so that the picture goes from the trial to the choice without the old one in between.
      stop()
    },
  })
}
