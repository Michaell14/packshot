import { type RefObject, useLayoutEffect } from 'react'

/**
 * Leaves out words of a bar, in the order the style sheet drops them for
 * `data-dropped`, until what is left has room. It goes by what the parts need
 * at this moment, because a name, a font or a connection can be any length.
 * `content` is what the bar shows without having it as text, such as fields.
 */
export function useRoomForWords(bar: RefObject<HTMLElement | null>, steps: number, ...content: unknown[]) {
  useLayoutEffect(() => {
    const el = bar.current
    if (!el) return
    const fit = () => {
      // Every part as wide as it would like to be.
      el.dataset.measuring = ''
      for (let step = 0; step <= steps; step++) {
        el.dataset.dropped = String(step)
        if (el.scrollWidth <= el.clientWidth) break
      }
      delete el.dataset.measuring
    }
    fit()
    const resized = new ResizeObserver(fit)
    resized.observe(el)
    const changed = new MutationObserver(fit)
    changed.observe(el, { childList: true, characterData: true, subtree: true })
    void document.fonts.ready.then(fit)
    return () => {
      resized.disconnect()
      changed.disconnect()
    }
  }, [bar, steps, ...content])
}
