/**
 * After a phone was turned or a window resized, the page shows the same place again, and not the same number of pixels
 * from its top. `parts` lie one below the other.
 */
export function keepPlace(parts: HTMLElement[]) {
  let width = innerWidth
  let place: { part: HTMLElement; at: number } | null = null

  function read() {
    // Turning a phone scrolls the page before anyone can say where it was.
    if (innerWidth !== width) return
    const middle = innerHeight / 2
    place = null
    for (const part of parts) {
      const { top, bottom, height } = part.getBoundingClientRect()
      if (top <= middle && bottom > middle) place = { part, at: (middle - top) / height }
    }
  }
  addEventListener('scroll', read, { passive: true })
  addEventListener('resize', () => {
    // The bars of a phone's browser come and go all the time. They only change the height.
    if (innerWidth === width) return
    width = innerWidth
    if (!place || scrollY === 0) return
    const { top, height } = place.part.getBoundingClientRect()
    scrollTo({ top: scrollY + top + place.at * height - innerHeight / 2, behavior: 'instant' })
  })
  read()
}
