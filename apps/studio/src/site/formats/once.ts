import { note, noted } from '../remember'

/** The page has to lie still for this long, in milliseconds. */
const STILL = 450
/** How much of the element has to be in the window. */
const SHARE = 0.9

interface Once {
  /** Under this name the tab remembers it. */
  name: string
  /** What has to be in the window. */
  el: HTMLElement
  /** The part of the page it belongs to. Whatever somebody does there comes first. */
  around: HTMLElement
  play: (stop: AbortSignal) => void
}

/**
 * Lets something play once in the life of a tab: when somebody has come to `el` and stopped there. Nobody who only
 * passes starts it, and it never catches up on them. The first move of a hand, a wheel or a key ends it for good. Who
 * takes hold of something in there before it has begun does not need it any more.
 */
export function playOnce({ name, el, around, play }: Once) {
  if (noted(name)) return
  const over = new AbortController()
  const { signal } = over
  let here = false
  let runs = false
  let timer = 0
  function end() {
    clearTimeout(timer)
    watch.disconnect()
    over.abort()
  }
  /** Something has moved: the wait starts anew. */
  function stir() {
    if (runs) return end()
    clearTimeout(timer)
    if (here) timer = window.setTimeout(start, STILL)
  }
  function start() {
    if (document.hidden) return
    runs = true
    note(name, true)
    play(signal)
  }
  const press = ({ target }: Event) => {
    const taken = target instanceof Element && around.contains(target) && target.closest('a, button, [tabindex]')
    if (taken) end()
    else stir()
  }
  const watch = new IntersectionObserver(
    ([entry]) => {
      here = entry.isIntersecting
      stir()
    },
    { threshold: SHARE },
  )
  watch.observe(el)
  // Before anybody else hears of it, so that whoever takes hold of the thing has it to themselves.
  const first = { signal, capture: true, passive: true }
  around.addEventListener('pointerdown', press, first)
  addEventListener('keydown', press, first)
  // A page that moves under a mouse is not a mouse that moves.
  around.addEventListener('pointermove', ({ movementX, movementY }) => void ((movementX || movementY) && stir()), first)
  around.addEventListener('wheel', stir, first)
  addEventListener('scroll', stir, first)
  document.addEventListener('visibilitychange', stir, { signal })
}
