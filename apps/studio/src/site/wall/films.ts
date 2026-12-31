import { note, noted } from '../remember'

/**
 * Plays the films on a wall, without sound and one at a time. A film dissolves in from its picture and back into it, so
 * that nothing jumps, rests, and then the next one in view has its turn. A picture stays a picture until its film can
 * really play. For people who asked for less motion or less data nothing starts by itself.
 */
export interface Films {
  /** Keeps every film still while something else has the attention. */
  hold(still: boolean): void
}

/** How much of a picture has to be in the window before its film starts, and how little before it stops. */
const [ENOUGH, LITTLE] = [0.6, 0.25]
/** Milliseconds on the picture: before the next film, before the only one in view starts again, and after scrolling. */
const [REST, AGAIN, SETTLED] = [1200, 4000, 250]
/** As long as the dissolve in `wall.css`. */
const DISSOLVE = 500

/** Whether films start by themselves for this visitor, unless they say otherwise. */
export function playsByItself(): boolean {
  const { connection, hardwareConcurrency: cores = 4 } = navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string }
  }
  const slow = connection?.saveData || /2g/.test(connection?.effectiveType ?? '') || cores < 3
  return noted<boolean>('films') ?? !(slow || matchMedia('(prefers-reduced-motion: reduce)').matches)
}

/** `byHand`: where there is a pointer, a film waits for it or for the focus. Elsewhere the films take turns. */
export function runFilms({ byHand = false } = {}): Films {
  const pieces = [...document.querySelectorAll<HTMLElement>('.piece[data-film]')]
  const waits = byHand && matchMedia('(hover: hover)').matches
  const inView = new Set<HTMLElement>()
  const lastTurn = new Map<HTMLElement, number>()
  let runs = playsByItself()
  let held = false
  let now: HTMLElement | null = null
  let timer = 0

  const fromMiddle = (piece: HTMLElement) => {
    const { top, bottom } = piece.getBoundingClientRect()
    return Math.abs((top + bottom - innerHeight) / 2)
  }

  function nextTurn(wait: number) {
    clearTimeout(timer)
    if (now || waits || held || !runs) return
    timer = window.setTimeout(() => {
      // Whoever had the last turn longest ago, and of those the one nearest to the middle of the window.
      const [first] = [...inView].sort(
        (a, b) => (lastTurn.get(a) ?? 0) - (lastTurn.get(b) ?? 0) || fromMiddle(a) - fromMiddle(b),
      )
      if (first) start(first)
    }, wait)
  }

  async function start(piece: HTMLElement) {
    if (piece === now || held || !runs || !piece.querySelector('img')!.complete) return
    if (now) stop(now)
    now = piece
    lastTurn.set(piece, performance.now())
    const film = piece.querySelector('video') ?? hang(piece)
    film.currentTime = 0
    await film.play().catch(() => null)
    if (now !== piece) film.pause()
    // Should it not play, another one may.
    else if (film.paused) stop(piece)
  }

  function stop(piece: HTMLElement) {
    if (now !== piece) return
    now = null
    clearTimeout(timer)
    piece.classList.remove('playing')
    setTimeout(() => now !== piece && piece.querySelector('video')?.pause(), DISSOLVE)
    nextTurn(inView.size > 1 || !inView.has(piece) ? REST : AGAIN)
  }

  function hang(piece: HTMLElement) {
    const film = document.createElement('video')
    Object.assign(film, { muted: true, playsInline: true, disablePictureInPicture: true, src: piece.dataset.film! })
    film.tabIndex = -1
    film.setAttribute('aria-hidden', 'true')
    film.addEventListener('playing', () => now === piece && piece.classList.add('playing'))
    film.addEventListener('ended', () => {
      const { droppedVideoFrames: lost, totalVideoFrames: all } = film.getVideoPlaybackQuality()
      // A machine that cannot keep up shows pictures from here on.
      if (lost > all / 2) runs = false
      stop(piece)
    })
    piece.querySelector('img')!.after(film)
    return film
  }

  const watch = new IntersectionObserver(
    (entries) => {
      for (const { target, intersectionRatio: seen } of entries) {
        const piece = target as HTMLElement
        if (seen >= ENOUGH) inView.add(piece)
        else inView.delete(piece)
        if (seen < LITTLE) stop(piece)
      }
      nextTurn(SETTLED)
    },
    { threshold: [LITTLE, ENOUGH] },
  )
  /** Two screens away a film gives back its memory. */
  const far = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) if (!isIntersecting) target.querySelector('video')?.remove()
    },
    { rootMargin: '200%' },
  )
  for (const piece of pieces) {
    watch.observe(piece)
    far.observe(piece)
    piece.addEventListener('pointerenter', ({ pointerType }) => pointerType === 'mouse' && start(piece))
    piece.addEventListener('focus', () => piece.matches(':focus-visible') && start(piece))
    if (waits) for (const type of ['pointerleave', 'blur']) piece.addEventListener(type, () => stop(piece))
  }

  const button = document.querySelector<HTMLButtonElement>('.films')
  const label = () => (button!.textContent = runs ? 'Pause the films' : 'Play the films')
  if (button && !waits) {
    button.hidden = false
    label()
    button.addEventListener('click', () => {
      runs = !runs
      note('films', runs)
      label()
      if (!runs && now) stop(now)
      nextTurn(0)
    })
  }

  return {
    hold(still) {
      held = still
      if (still && now) stop(now)
      nextTurn(REST)
    },
  }
}
