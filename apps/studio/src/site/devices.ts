import projects from 'virtual:device-projects'
import { handoff } from './print/handoff'
import type { Shown } from './print/intake'
import { whenWorn } from './print/wearing'
import { note, noted } from './remember'

/** How far the sheet moves along while the page scrolls past it, in widths of the window. */
const DRIFT = 0.06
/** Pixels the mouse has to move before it holds the sheet and does not click on it. */
const HOLD = 4
/** How much of its speed a sheet that was let go of keeps for the next millisecond. */
const GLIDE = 0.996

/**
 * The sheet with every device on it. Without this it scrolls sideways, and the names lead to their devices. Now it can
 * also be pulled with the mouse or found by its small copy, and what has been chosen can be taken to the studio.
 */
export function mountDevices(section: HTMLElement) {
  const sheet = section.querySelector<HTMLElement>('.sheet')!
  const band = section.querySelector<HTMLElement>('.band')!
  const line = section.querySelector<HTMLElement>('.names')!
  const names = [...line.querySelectorAll('a')]
  const spots = new Map([...sheet.querySelectorAll<HTMLElement>('.spot')].map((spot) => [`#${spot.id}`, spot]))
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  section.classList.add('is-live')
  line.role = 'toolbar'
  line.ariaLabel = 'Devices on the sheet'

  const caption = document.createElement('div')
  caption.className = 'caption'
  const words = document.createElement('p')
  words.id = 'device-chosen'
  const studio = document.createElement('a')
  const editor = `${import.meta.env.BASE_URL}editor/`
  Object.assign(studio, { href: editor, className: 'button' })
  studio.setAttribute('aria-describedby', words.id)
  caption.append(words, studio)
  let own: Shown | null = null
  const theirs = Object.assign(new Image(), { alt: '' })
  whenWorn((next) => {
    own = next
    studio.textContent = own ? 'See yours on it' : 'Put your screen on it'
    if (!own) return theirs.remove()
    theirs.src = own.url
    caption.prepend(theirs)
  })
  handoff(studio, {
    file: () => own?.file ?? null,
    project(id, { wearing }) {
      const project = projects[chosen!.id.replace('device-', '')]
      return id && own ? wearing(project, id, own.image) : project
    },
  })

  let chosen: HTMLElement | null = null
  let gliding = 0

  function stop() {
    cancelAnimationFrame(gliding)
    removeEventListener('scroll', drift)
  }
  function moveTo(left: number, behavior: ScrollBehavior = calm.matches ? 'instant' : 'smooth') {
    stop()
    sheet.scrollTo({ left, behavior })
  }
  const bringIn = ({ offsetLeft, offsetWidth }: HTMLElement, behavior?: ScrollBehavior) =>
    moveTo(offsetLeft + (offsetWidth - sheet.clientWidth) / 2, behavior)

  /** Puts a frame round a device, without choosing it. */
  function point(spot: HTMLElement | null | undefined) {
    for (const s of spots.values()) s.classList.toggle('is-pointed', s === spot)
  }

  function choose(spot: HTMLElement | null, behavior?: ScrollBehavior) {
    chosen?.classList.remove('is-chosen')
    chosen = spot
    note('device', spot && `#${spot.id}`)
    for (const name of names) {
      if (spot && spots.get(name.hash) === spot) name.setAttribute('aria-current', 'true')
      else name.removeAttribute('aria-current')
    }
    if (!spot) return caption.remove()
    const { name = '', size = '' } = spot.dataset
    const [title, rest] = [document.createElement('b'), document.createElement('span')]
    title.textContent = name
    rest.textContent = size
    words.replaceChildren(title, ' ', rest)
    // The address of the device before.
    studio.href = editor
    spot.classList.add('is-chosen')
    spot.append(caption)
    bringIn(spot, behavior)
  }

  /** Follows a link to a device, from its name or from the picture. The second time it lets go of it. */
  function follow(e: MouseEvent) {
    const link = (e.target as Element).closest<HTMLAnchorElement>('a[href^="#"]')
    if (!link || e.ctrlKey || e.metaKey || e.shiftKey) return
    e.preventDefault()
    const spot = spots.get(link.hash)!
    if (spot === chosen) return choose(null)
    choose(spot)
    // The names can be in the window when the picture is not.
    sheet.scrollIntoView({ block: 'nearest', behavior: calm.matches ? 'instant' : 'smooth' })
    // Whoever does not use a pointer is taken along to what can be done now.
    if (!e.detail) studio.focus({ preventScroll: true })
  }
  line.addEventListener('click', follow)
  sheet.addEventListener('click', (e) => {
    if ((e.target as Element).closest('a')) follow(e)
    else if (!caption.contains(e.target as Node)) choose(null)
  })
  section.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !chosen) return
    const name = names.find((n) => spots.get(n.hash) === chosen)!
    const held = caption.contains(document.activeElement)
    choose(null)
    // What had the focus is gone.
    if (held) name.focus({ preventScroll: true })
  })

  for (const part of [line, sheet]) {
    part.addEventListener('pointerover', ({ target, pointerType }) => {
      const link = (target as Element).closest<HTMLAnchorElement>('a[href^="#"]')
      if (pointerType === 'mouse') point(link && spots.get(link.hash))
    })
    part.addEventListener('pointerleave', () => point(null))
  }

  /** One stop for the tab key. The arrows go from name to name, and the sheet with them. */
  const stopAt = (stop: HTMLElement) => {
    for (const name of names) name.tabIndex = name === stop ? 0 : -1
  }
  stopAt(names[0])
  line.addEventListener('keydown', (e) => {
    const i = names.indexOf(e.target as HTMLAnchorElement)
    const steps: { [key: string]: number } = {
      ArrowRight: i + 1,
      ArrowDown: i + 1,
      ArrowLeft: i - 1,
      ArrowUp: i - 1,
      Home: 0,
      End: names.length - 1,
    }
    if (i < 0 || !(e.key in steps)) return
    e.preventDefault()
    names[(steps[e.key] + names.length) % names.length].focus()
  })
  line.addEventListener('focusin', ({ target }) => {
    const name = target as HTMLAnchorElement
    stopAt(name)
    if (!name.matches(':focus-visible')) return
    const spot = spots.get(name.hash)!
    point(spot)
    bringIn(spot)
  })
  line.addEventListener('focusout', () => point(null))

  pull(sheet, stop, (speed) => {
    if (calm.matches) return
    let last = performance.now()
    const glide = (now: number) => {
      sheet.scrollLeft -= speed * (now - last)
      speed *= GLIDE ** (now - last)
      last = now
      if (Math.abs(speed) > 0.03) gliding = requestAnimationFrame(glide)
    }
    gliding = requestAnimationFrame(glide)
  })

  const find = ({ clientX }: PointerEvent) => {
    const { left, width } = band.getBoundingClientRect()
    moveTo(((clientX - left) / width) * sheet.scrollWidth - sheet.clientWidth / 2, 'instant')
  }
  band.addEventListener('pointerdown', (e) => {
    band.setPointerCapture(e.pointerId)
    find(e)
  })
  band.addEventListener('pointermove', (e) => band.hasPointerCapture(e.pointerId) && find(e))

  function mark() {
    const { scrollLeft, scrollWidth, clientWidth } = sheet
    band.style.setProperty('--from', String(scrollLeft / scrollWidth))
    band.style.setProperty('--share', String(clientWidth / scrollWidth))
  }
  sheet.addEventListener('scroll', mark, { passive: true })
  new ResizeObserver(() => {
    mark()
    if (chosen) bringIn(chosen)
  }).observe(sheet)

  // It moves a little by itself, which says that there is more of it, until the first time that somebody touches it.
  let from: number | undefined
  function drift() {
    const { top, height } = sheet.getBoundingClientRect()
    const along = (innerHeight - top) / (innerHeight + height)
    if (along <= 0 || along >= 1) return
    const moved = along * DRIFT * innerWidth
    // On a slow line somebody can have been here before this script, so it goes on from there.
    from ??= Math.max(0, sheet.scrollLeft - moved)
    sheet.scrollLeft = from + moved
  }
  if (!calm.matches) addEventListener('scroll', drift, { passive: true })
  sheet.addEventListener('pointerdown', stop)
  sheet.addEventListener('keydown', stop)
  sheet.addEventListener('wheel', ({ deltaX }) => deltaX && stop(), { passive: true })

  // Nobody should have to wait for the rest of the sheet once they look at the start of it.
  new IntersectionObserver(([{ isIntersecting }], watch) => {
    if (!isIntersecting) return
    watch.disconnect()
    for (const image of sheet.querySelectorAll('img')) image.loading = 'eager'
  }).observe(sheet)

  // From the address, or from before the visit to the studio.
  const asked = spots.get(location.hash) ?? spots.get(noted<string>('device') ?? '')
  if (asked) choose(asked, 'instant')
}

/** Lets the mouse pull something that scrolls sideways. When it lets go, `onLoose` hears how fast it was, in px per ms. */
function pull(el: HTMLElement, onHold: () => void, onLoose: (speed: number) => void) {
  let from: { x: number; left: number } | null = null
  let speed = 0
  let last = { x: 0, at: 0 }
  el.addEventListener('dragstart', (e) => e.preventDefault())
  el.addEventListener('pointerdown', ({ pointerType, button, clientX: x, timeStamp: at }) => {
    if (pointerType !== 'mouse' || button) return
    from = { x, left: el.scrollLeft }
    last = { x, at }
    speed = 0
  })
  addEventListener('pointermove', ({ clientX: x, timeStamp: at, buttons }) => {
    if (!from) return
    if (!buttons) return letGo()
    if (!el.classList.contains('is-held') && Math.abs(x - from.x) < HOLD) return
    if (!el.classList.contains('is-held')) onHold()
    el.classList.add('is-held')
    el.scrollLeft = from.left + from.x - x
    if (at > last.at) speed = 0.6 * speed + (0.4 * (x - last.x)) / (at - last.at)
    last = { x, at }
  })
  addEventListener('pointerup', ({ timeStamp }) => {
    if (!from) return
    const loose = el.classList.contains('is-held') && timeStamp - last.at < 60
    // The click that belongs to this comes right after it, and must still find the sheet held.
    setTimeout(letGo)
    if (loose) onLoose(speed)
  })
  el.addEventListener('click', (e) => {
    if (!el.classList.contains('is-held')) return
    e.preventDefault()
    e.stopImmediatePropagation()
  }, { capture: true })
  function letGo() {
    from = null
    el.classList.remove('is-held')
  }
}
