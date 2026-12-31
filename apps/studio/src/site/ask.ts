/** How much of the film has to be in the window before it runs, or how much of the window it has to fill. */
const ENOUGH = 0.5

/**
 * The second picture of the conversation comes out of the first one: a film of the same project that starts on what is
 * above it and ends on what is below it. It runs once, when the picture is reached, and again for who asks. Without it
 * the picture simply hangs there, which is also what people see who want less motion or less data.
 */
export function mountChange(turn: HTMLElement) {
  const film = turn.querySelector('video')!
  const again = turn.querySelector<HTMLButtonElement>('.again')!
  // Not every browser paints the first frame before it plays. This is the same picture.
  film.poster = turn.previousElementSibling!.querySelector('img')!.currentSrc
  again.hidden = false

  const lift = () => film.classList.remove('on')
  const run = () => {
    film.currentTime = 0
    film.classList.add('on')
    film.play().catch(lift)
  }
  film.addEventListener('ended', lift)
  film.addEventListener('error', () => {
    film.remove()
    again.remove()
  })
  again.addEventListener('click', run)
  if (!document.documentElement.classList.contains('motion')) return

  // It is only put up while nobody can see that. Who gets there before the film does keeps the finished picture.
  let seen = false
  const watch = new IntersectionObserver(
    ([{ intersectionRect: part, boundingClientRect: whole, rootBounds }]) => {
      if (part.height > 0) seen = true
      if (part.height < ENOUGH * Math.min(whole.height, rootBounds?.height ?? Infinity)) return
      watch.disconnect()
      if (film.classList.contains('on')) run()
    },
    { threshold: Array.from({ length: 21 }, (_, i) => i / 20) },
  )
  watch.observe(film)
  film.addEventListener('canplaythrough', () => seen || film.classList.add('on'), { once: true })
  film.preload = 'auto'
  film.load()
}
