/** Milliseconds in which a press was still meant for what was in that place before. */
export const SECOND_CLICK = 600

/**
 * Follows a pressed pointer until it is let go. `done` hears whether the drag
 * was called off, by Escape or by the system taking the pointer away. Then
 * whatever it changed has to go back. Returns a function that ends it early.
 */
export function holdPointer(
  el: Element,
  pointerId: number,
  move: (e: PointerEvent) => void,
  done: (cancelled: boolean) => void,
): (cancelled: boolean) => void {
  el.setPointerCapture(pointerId)
  const events = new AbortController()
  const { signal } = events
  const finish = (cancelled: boolean) => {
    if (signal.aborted) return
    events.abort()
    if (el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId)
    done(cancelled)
  }
  const listen = (type: string, use: (e: PointerEvent) => void) =>
    el.addEventListener(type, (e) => (e as PointerEvent).pointerId === pointerId && use(e as PointerEvent), { signal })
  listen('pointermove', move)
  listen('pointerup', () => finish(false))
  listen('pointercancel', () => finish(true))
  // Ahead of everything else that Escape could mean, such as closing what is around it.
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      finish(true)
    },
    { capture: true, signal },
  )
  return finish
}
