import '../styles/look.css'
import { ownKind } from '../remember'
import { type Films, playsByItself } from './films'
import type { WithOwn } from './own'

/**
 * The large view. A picture on the wall is a link to the studio. With scripts a click takes it off the wall first, as
 * large as the window allows, with what it is good for, and the studio one click away. The picture is in the address, so
 * a link to it can be sent, Back closes it, and whoever returns from the studio finds it where they left it.
 */

const MARKUP = `
  <button type="button" class="look-close">Close</button>
  <figure></figure>
  <div class="look-foot">
    <div class="look-words" aria-live="polite"><h2 id="look-name"></h2><p></p></div>
    <div class="look-hands">
      <a class="look-plain" hidden>Open it as it is</a>
      <button type="button" class="look-play">Play</button>
      <button type="button" class="look-step" data-by="-1">Previous</button>
      <button type="button" class="look-step" data-by="1">Next</button>
      <a class="button" autofocus></a>
    </div>
  </div>`

/** The room the picture has, as `look.css` gives it. */
const sizesFor = (ratio: number) => `min(100vw, ${(ratio * 100).toFixed(1)}vh)`

/** A finger that travels this far sideways, in pixels, asks for the next picture. */
const SWIPE = 48

/** The kinds of template that a screenshot of the visitor's fits into as it is. */
const SUITS = { phone: ['phone'], laptop: ['laptop', 'display'] }

/** `order`: the pictures as they hang at the moment. */
export function lookCloser(order: () => HTMLAnchorElement[], films: Films) {
  const view = document.createElement('dialog')
  view.className = 'look'
  view.setAttribute('aria-labelledby', 'look-name')
  view.innerHTML = MARKUP
  document.body.append(view)
  const get = <T extends HTMLElement>(selector: string) => view.querySelector<T>(selector)!
  const figure = get('figure')
  const play = get<HTMLButtonElement>('.look-play')
  const studio = get<HTMLAnchorElement>('.button')
  const plain = get<HTMLAnchorElement>('.look-plain')
  const steps = [...view.querySelectorAll<HTMLButtonElement>('.look-step')]
  let shown: HTMLAnchorElement | null = null
  /** On the way back in the history, which takes a moment. */
  let leaving = false
  /** There as soon as the visitor's screenshot is stored for the studio. */
  let withOwn: WithOwn | null = null

  const inAddress = () => order().find((piece) => piece.dataset.id === location.hash.slice(1)) ?? null
  const neighbour = (by: number) => (shown ? order()[order().indexOf(shown) + by] : undefined)

  function pictureOf(piece: HTMLAnchorElement) {
    const small = piece.querySelector('img')!
    const image = new Image()
    image.sizes = sizesFor(Number(piece.dataset.ratio))
    image.srcset = small.srcset
    image.src = small.src
    image.alt = small.alt
    return image
  }

  function fill(piece: HTMLAnchorElement) {
    shown = piece
    const small = piece.querySelector('img')!
    const image = pictureOf(piece)
    // The one from the wall is there already and keeps the place of the large one.
    figure.style.cssText = `--ratio:${piece.dataset.ratio};--piece:${piece.style.getPropertyValue('--piece')}`
    if (small.currentSrc) figure.style.backgroundImage = `url("${small.currentSrc}")`
    figure.replaceChildren(image)
    get('h2').textContent = piece.querySelector('.name')!.textContent
    get('p').textContent = small.alt
    plain.href = piece.href
    plain.dataset.picture = studio.dataset.picture = small.currentSrc
    offer(piece)
    for (const step of steps) step.disabled = !neighbour(Number(step.dataset.by))
    const { film, filmLarge } = piece.dataset
    play.hidden = !film
    if (film) thread(filmLarge ?? film, image)
    image.decode().then(() => {
      const next = neighbour(1)
      if (next && shown === piece) pictureOf(next)
    }, () => null)
  }

  /** Whoever has given the page a screenshot takes it into every template that has a screen of its shape. */
  function offer(piece: HTMLAnchorElement) {
    const kind = ownKind()
    const own = withOwn && kind && SUITS[kind].includes(piece.dataset.kind!) ? withOwn(piece.dataset.id!) : null
    studio.href = own ? piece.href.replace(/#.*$/, own) : piece.href
    studio.textContent = own ? 'Open with your screenshot' : 'Open in the studio'
    plain.hidden = !own
  }

  /** It may be another one than last time. */
  async function takeOwn() {
    withOwn = null
    if (!ownKind()) return
    withOwn = await (await import('./own')).packOwn()
    view.classList.toggle('has-own', !!withOwn)
    if (shown) offer(shown)
  }

  /** The film lies over its picture, dissolves in when it runs, and back at its end. */
  function thread(src: string, image: HTMLImageElement) {
    const film = document.createElement('video')
    Object.assign(film, { muted: true, playsInline: true, src, preload: playsByItself() ? 'auto' : 'none' })
    film.tabIndex = -1
    film.setAttribute('aria-hidden', 'true')
    film.addEventListener('playing', () => film.classList.add('playing'))
    film.addEventListener('ended', () => film.classList.remove('playing'))
    for (const type of ['play', 'pause', 'ended'])
      film.addEventListener(type, () => (play.textContent = film.paused ? 'Play' : 'Pause'))
    play.textContent = 'Play'
    figure.append(film)
    if (playsByItself())
      image
        .decode()
        .then(() => (film.isConnected ? film.play() : undefined))
        .catch(() => null)
  }

  /** The picture travels from its place on the wall to its place in the view, and back. */
  function travel(piece: HTMLAnchorElement, change: () => void, opening: boolean) {
    const small = piece.querySelector('img')!
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    if (still || !document.startViewTransition) return change()
    const [from, to] = opening ? [small, figure] : [figure, small]
    from.style.viewTransitionName = 'picture'
    const { ready, finished } = document.startViewTransition(() => {
      from.style.viewTransitionName = ''
      change()
      to.style.viewTransitionName = 'picture'
    })
    // The next one ends one that is still under way, which is no fault.
    ready.catch(() => {})
    finished.catch(() => {}).then(() => (to.style.viewTransitionName = ''))
  }

  function open(piece: HTMLAnchorElement) {
    films.hold(true)
    // Where nothing can be stored the template opens as it is.
    takeOwn().catch(() => {})
    travel(piece, () => {
      fill(piece)
      view.showModal()
    }, true)
  }

  function close() {
    if (!shown) return
    const piece = shown
    // At once, so that another press finds nothing left to close.
    shown = null
    const back = () => {
      view.close()
      figure.replaceChildren()
      piece.focus({ preventScroll: true })
      const { top, bottom } = piece.getBoundingClientRect()
      // Only after a walk to a picture further on. Otherwise the wall is where it was.
      if (top > innerHeight || bottom < 0) piece.scrollIntoView({ block: 'center', behavior: 'instant' })
      films.hold(false)
    }
    travel(piece, back, false)
  }

  /** What the address says is what is shown. */
  function follow() {
    leaving = false
    const piece = inAddress()
    if (!piece) close()
    else if (view.open) fill(piece)
    else open(piece)
  }

  function step(by: number) {
    const next = neighbour(by)
    if (!next) return
    history.replaceState(history.state, '', `#${next.dataset.id}`)
    fill(next)
  }

  /** Back to the wall is one step back, unless the visitor came straight to the picture. */
  function leave() {
    // The view stays for a moment, and a second press would go back once more and leave the page.
    if (leaving) return
    if (history.state?.look) {
      leaving = true
      return history.back()
    }
    history.replaceState(null, '', location.pathname + location.search)
    close()
  }

  document.addEventListener('click', (event) => {
    const piece = (event.target as Element).closest<HTMLAnchorElement>('.piece')
    // With a key held down a link opens a tab or a window, as everywhere.
    if (!piece || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    history.pushState({ look: true }, '', `#${piece.dataset.id}`)
    open(piece)
  })
  addEventListener('popstate', follow)

  view.addEventListener('cancel', (event) => {
    event.preventDefault()
    leave()
  })
  view.addEventListener('click', ({ target }) => (target === view || target === get('.look-foot')) && leave())
  get('.look-close').addEventListener('click', leave)
  for (const button of steps) button.addEventListener('click', () => step(Number(button.dataset.by)))
  view.addEventListener('keydown', ({ key }) => {
    if (key === 'ArrowLeft') step(-1)
    if (key === 'ArrowRight') step(1)
  })
  play.addEventListener('click', () => {
    const film = figure.querySelector('video')
    if (film?.paused) film.play().catch(() => null)
    else film?.pause()
  })
  let from = 0
  view.addEventListener('touchstart', ({ touches }) => (from = touches.length === 1 ? touches[0].clientX : Number.NaN), { passive: true })
  view.addEventListener('touchend', ({ changedTouches: [touch] }) => {
    const way = touch.clientX - from
    if (Math.abs(way) > SWIPE) step(way > 0 ? -1 : 1)
  })

  if (inAddress()) follow()
}
