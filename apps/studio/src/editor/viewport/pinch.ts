/** What Safari sends for a pinch. No other browser knows these events. */
interface GestureEvent extends UIEvent {
  /** How far the fingers have come apart since the pinch began, as a factor. */
  scale: number
  clientX: number
  clientY: number
}

/**
 * Hears of a pinch on a trackpad in Safari, which zooms the page unless
 * somebody takes it. Other browsers send a wheel with Ctrl held instead.
 * iPhones send these events for fingers on the glass as well, which arrive as
 * pointers and touches too.
 */
export function onTrackpadPinch(el: HTMLElement, zoom: (ratio: number, at: { clientX: number; clientY: number }) => void) {
  const events = new AbortController()
  const options = { passive: false, signal: events.signal }
  let last = 1
  const start = (e: Event) => {
    e.preventDefault()
    last = 1
  }
  const change = (e: Event) => {
    e.preventDefault()
    const { scale, clientX, clientY } = e as GestureEvent
    if (!(scale > 0)) return
    zoom(scale / last, { clientX, clientY })
    last = scale
  }
  el.addEventListener('gesturestart', start, options)
  el.addEventListener('gesturechange', change, options)
  el.addEventListener('gestureend', start, options)
  return () => events.abort()
}
