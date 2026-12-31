import { worldToDevice } from '@packshot/core'
import { keepOwn, keptOwn, note, noted, ownKind } from '../remember'
import { barHeight } from '../reveal/bar'
import { steady } from '../steady'
import { swap } from '../swap'
import type { Frame, Still } from './compositor'
import { createChooser } from './choose'
import { createDial, sideOf } from './dial'
import { calm, el, glide, near, part, thrifty } from './dom'
import { Easel } from './easel'
import { createFinish, type FinishOptions } from './finish'
import { glimpse } from './glimpse'
import { handoff, type Work } from './handoff'
import { NotAPicture, type Shown, readPicture, sampled, theirs } from './intake'
import { cornersOf } from './flat'
import { reshape } from './optics'
import { type Outline, distanceTo, outlineOf, pickSpot } from './pick'
import { loadPicture, loadPlates } from './plates'
import {
  type Kind,
  LIGHTS,
  type Look,
  OPENING,
  PAPERS,
  PLATE,
  SCREEN_POINT,
  type Screen,
  deviceOf,
  projectOf,
  stepBack,
  stillOf,
  strengthOf,
  worldOf,
} from './scenes'
import { COVER, type Fit, PANELS, fitOn, layOn, overlay, screenPicture } from './screen'
import { createWait } from './wait'
import { wear as showAll } from './wearing'

/**
 * A screenshot and the photograph made of it, which the visitor can relight,
 * refocus and put another picture into. Mounts onto two pictures that already
 * say the same without scripts:
 *
 *   <div class="print-live">
 *     <figure class="print-flat">
 *       <img src="plant-log-900.webp" data-sample="samples/plant-log.webp" width="1206" height="2622" alt="…" />
 *       <figcaption>The screenshot</figcaption>
 *       <div class="print-own"></div>
 *     </figure>
 *     <figure class="print-photo">
 *       <div class="print-view"><picture>…<img src="print-1600.webp" width="1600" height="1000" alt="…" /></picture></div>
 *       <figcaption>The photograph</figcaption>
 *     </figure>
 *     <div class="print-bench"></div>
 *   </div>
 *
 * `data-sample` is the address the studio knows the screenshot by. The empty
 * elements are filled here. Their height is reserved in `hands.css`, and stays
 * reserved only where scripts run.
 */

export interface PrintOptions {
  /** Folder with the plates, ending in a slash. */
  plates: string
  /** Address of the studio, ending in a slash. */
  studio: string
  engine?: FinishOptions['engine']
}

/** Pixels a pointer may wander during a click. */
const STILL = 6
/** Turning a full width of the picture moves the lamp this far. */
const SWEEP = 220
/** Pixels between the header and a photograph that was brought into the window. */
const AIR = 12
/** Nearest and furthest place to focus on, next to the distance of the subject. */
const REACH = [0.82, 1.55]
const NO_WEBGL = 'The lamp and the focus need WebGL, and it is switched off in this browser.'

export interface Print {
  /**
   * Puts a file on the screen, everywhere on the page. Answers with a sentence if it is no picture, and with an empty one
   * if there is nothing to say because another file has come since.
   */
  take: (file: File) => Promise<string | null>
  /** Brings the photograph into the window with everything that works on it, unless it is there. */
  bring: () => void
  /** Puts the sample back everywhere. */
  remove: () => void
  /** The photograph as it is set now, for other doors than its own. */
  out: Work
}

export function mountPrint(root: HTMLElement, options: PrintOptions): Print {
  const flat = part<HTMLImageElement>(root, '.print-flat img')
  const view = part(root, '.print-view')
  const photo = part<HTMLImageElement>(root, '.print-view img')
  const sample = { src: flat.currentSrc || flat.src, srcset: flat.srcset, alt: flat.alt, photo: photo.alt }

  let look: Look = { ...OPENING, ...noted<Look>('look') }
  /** Distance in focus on show, which follows the one asked for. */
  let focused = 0
  /** What the visitor put on the screen. It is here before there is a camera to photograph it. */
  let own: Shown | null = null
  let screenshot: HTMLImageElement | null = null
  /** The device there are plates for at the moment. */
  let set: Kind | null = null
  let easel: Easel | null = null
  const stills: Record<Kind, Still> = { phone: stillOf('phone'), laptop: stillOf('laptop') }
  let still = stills[look.kind]
  let outline: Outline | null = null
  let stopPull = () => {}

  const wanted = (): Kind => own?.kind ?? OPENING.kind
  /** The same light and paper with the device that fits the picture. A spot in focus stays only on the same one. */
  function turned(): Look {
    const kind = wanted()
    return kind === look.kind ? look : { ...look, ...sharp(kind) }
  }
  const sharp = (kind: Kind) => ({ kind, focus: { deviceId: 'front', point: SCREEN_POINT[kind] } })

  /* --------------------------------------------------------------- picture */

  const shape = () => {
    const { width, height } = view.getBoundingClientRect()
    return width / height || PLATE
  }
  const frame = (): Frame => {
    const aspect = easel?.aspect ?? shape()
    const kind = still === stills.laptop ? 'laptop' : 'phone'
    const k = stepBack(aspect, kind)
    const eye = reshape(still.view, PLATE, aspect, k)
    return { view: eye, aspect, focus: { strength: strengthOf(kind, !!own) / k, distance: focused, range: 0 } }
  }
  const asked = () => {
    const { focus } = look
    return 'distance' in focus ? focus.distance : distanceTo(frame(), worldOf(look.kind, focus))
  }

  /** Loads what a kind of device needs and swaps it in when it is complete. */
  async function lay(kind: Kind) {
    if (set === kind) return
    const names = Array.from({ length: LIGHTS }, (_, i) => String(i).padStart(2, '0'))
    const url = (name: string) => `${options.plates}${kind}-${name}.webp`
    const plates = await loadPlates({ lights: names.map(url), bounce: url('bounce'), matte: url('matte') }, (share) => {
      if (!root.classList.contains('is-live')) wait(share * 0.8)
    })
    if (!easel) return
    still = stills[kind]
    outline = outlineOf(plates.matte)
    easel.compositor.setStill(still, plates)
    set = kind
  }
  const sits = (image: HTMLImageElement, kind: Kind) => fitOn(image, image.naturalWidth, image.naturalHeight, kind)
  /** Puts the picture on the device that has been laid out for it. */
  function dress() {
    look = turned()
    const image = own?.image ?? screenshot!
    const { naturalWidth: w, naturalHeight: h } = image
    const { canvas, margin } = screenPicture(image, w, h, PANELS[look.kind], sits(image, look.kind))
    easel?.compositor.setScreen(canvas, margin)
    focused = asked()
    showFocus()
  }

  async function open() {
    wait(0)
    try {
      easel = new Easel(view, frame, () => {
        root.classList.remove('is-live')
        forget()
        void ready()
      })
    } catch {
      // Without WebGL the still stays, and nothing pretends that it can be changed.
      root.classList.add('is-still')
      finish.fail(NO_WEBGL, true)
      wait(1)
      return
    }
    try {
      const [picture] = await Promise.all([screenshot ?? loadPicture(sample.src), lay(wanted())])
      // The visitor may have changed the picture meanwhile.
      while (easel && set !== wanted()) await lay(wanted())
      if (!easel) return
      screenshot = picture
      dress()
      easel.compositor.setPaper(look.paper)
      easel.compositor.setLight(look.light)
      const before = look
      wait(0.9)
      await easel.open()
      if (look !== before) easel.drawNow()
      root.classList.add('is-live')
      stand()
      wait(1)
      finish.withdraw()
      finish.settle()
    } catch {
      easel?.dispose()
      forget()
      wait(1)
      finish.fail('The pictures did not arrive. Change something to try again.')
    }
  }
  const { strip, wait } = createWait('The camera needs longer on this machine. The paper can be changed already.')
  /** Makes the next change start from nothing. */
  function forget() {
    easel = null
    set = null
    opened = null
  }
  let opened: Promise<void> | null = null
  const ready = () => (opened ??= open())
  const finish = createFinish({
    root,
    engine: options.engine ?? 'auto',
    easel: () => easel,
    ready,
    project: () => project({ id: 'screen', src: (own?.image ?? screenshot!).src, name: 'Screenshot' }),
  })

  /** Something changed: show it, and take the engine's older picture away. */
  function change(next: Partial<Look>) {
    look = { ...look, ...next }
    note('look', look)
    if (easel) finish.withdraw()
    void ready()
    finish.settle()
  }

  /* -------------------------------------------------------------- controls */

  const lampLabel = el('span', { class: 'hands-label', id: 'print-lamp' }, 'Lamp')
  const lampValue = el('output', { class: 'hands-value' })
  const { dial, set: setDial } = createDial({ labelledBy: 'print-lamp', onInput: (light) => relight(light) })
  function showLamp() {
    setDial(look.light)
    lampValue.textContent = `${Math.round(look.light)}° ${sideOf(look.light)}`
  }
  function relight(light: number) {
    if (look.light === light) return
    change({ light })
    // Until the camera is there, the lamp in the plan waits for the one in the picture.
    if (!root.classList.contains('is-live')) return void ready().then(showLamp)
    showLamp()
    easel?.compositor.setLight(light)
    easel?.draw()
  }

  const focusValue = el('output', { class: 'hands-value', for: 'print-focus' })
  const focusSlider = el('input', {
    id: 'print-focus',
    class: 'hands-range',
    type: 'range',
    step: 0.5,
    input: () => {
      stopPull()
      change({ focus: { distance: Number(focusSlider.value) / 10 } })
      focused = asked()
      showFocus()
      easel?.draw()
    },
  })
  steady(focusSlider)
  function showFocus() {
    const cm = Math.round(asked() * 10)
    const [least, most] = REACH.map((k) => String(Math.round(still.view.distance * k * 10)))
    focusSlider.min = least
    focusSlider.max = most
    focusSlider.value = String(cm)
    focusSlider.setAttribute('aria-valuetext', `${cm} centimetres from the camera`)
    focusValue.textContent = `${cm} cm`
  }
  /** Pulls focus the way a lens does, through everything in between. */
  function pull(focus: Look['focus']) {
    change({ focus })
    showFocus()
    stopPull()
    const [from, to] = [1 / focused, 1 / asked()]
    const swift = !!easel?.compositor.swift
    stopPull = glide(swift ? 420 : 0, (k) => {
      focused = 1 / (from + (to - from) * k)
      easel?.draw()
    })
  }

  const paperName = el('output', { class: 'hands-value' })
  const papers = PAPERS.map(({ name, color }) =>
    el('label', { class: 'print-swatch', style: `--swatch: ${color}`, title: name },
      el('input', { type: 'radio', name: 'print-paper', value: color, 'aria-label': name, change: () => repaper(color) }),
    ),
  )
  function repaper(paper: string) {
    paperName.textContent = PAPERS.find((p) => p.color === paper)?.name ?? ''
    for (const label of papers) {
      const input = label.firstElementChild as HTMLInputElement
      input.checked = input.value === paper
    }
    document.documentElement.style.setProperty('--cast', paper)
    if (look.paper === paper) return
    // The still of this paper is there before the camera is, and all there is where the camera never comes.
    change({ paper })
    if (!shows(wanted())) void hang()
    easel?.compositor.setPaper(paper)
    easel?.draw()
  }

  /** Whether the camera has this device in front of it already. */
  const shows = (kind: Kind) => !!easel?.canvas.isConnected && set === kind

  /** Which device is in the picture that hangs there. */
  let hung: Kind = OPENING.kind
  /** Done when the picture that was asked for last is up. */
  let hanging = Promise.resolve()
  /** Puts up the picture that was rendered of this device on this paper, and theirs on its screen. */
  async function hang() {
    const { paper } = look
    const kind = wanted()
    const middle = paper === OPENING.paper ? '' : `${PAPERS.find((p) => p.color === paper)!.name.toLowerCase()}-`
    const device = kind === 'laptop' ? 'laptop-' : ''
    const file = (any: string) => any.replaceAll(/(?:laptop-)?(wide|tall)-(?:[a-z]+-)?(?=\d)/g, `${device}$1-${middle}`)
    const up = await swap(part(view, 'picture'), file, () => look.paper === paper && wanted() === kind)
    if (!up) return
    hung = kind
    stand()
  }

  /** Their picture cut to the screen, and where the corners of that are in a photograph of this size. */
  function laidOut({ image }: Shown, w: number, h: number) {
    const kind = wanted()
    const eye = reshape(stills[kind].view, PLATE, w / h, stepBack(w / h, kind))
    const panel = stills[kind].bodies.find((b) => b.screen)!.screen!
    const { naturalWidth, naturalHeight } = image
    return {
      picture: screenPicture(image, naturalWidth, naturalHeight, PANELS[kind], sits(image, kind)),
      corners: cornersOf(panel, eye, w, h),
    }
  }

  let cover: HTMLCanvasElement | null = null
  /** Lays the visitor's picture on that one, until the camera can photograph it. */
  function stand() {
    const kind = wanted()
    // The picture of another device has its screen somewhere else. What was there before stays until the right one is up.
    if (!shows(kind) && hung !== kind) return
    root.classList.toggle('is-wide', kind === 'laptop')
    cover?.remove()
    cover = null
    const waiting = !!own && !shows(kind)
    if (easel) easel.canvas.style.visibility = waiting ? 'hidden' : ''
    if (!own || !waiting) return
    const { picture, corners } = laidOut(own, view.clientWidth, view.clientHeight)
    cover = overlay(picture, corners)
    strip.before(cover)
  }

  /** The photograph as it hangs there, small. */
  const seenNow = () =>
    glimpse(shape(), (c, w, h) => {
      if (root.classList.contains('is-final')) return c.drawImage(finish.canvas, 0, 0, w, h)
      if (easel && !cover) return easel.copyTo(c, w, h)
      const { naturalWidth, naturalHeight } = photo
      const k = Math.max(w / naturalWidth, h / naturalHeight)
      const [across, down] = [naturalWidth * k, naturalHeight * k]
      c.drawImage(photo, (w - across) / 2, (h - down) / 2, across, down)
      if (!own || hung !== wanted()) return
      const { picture, corners } = laidOut(own, w, h)
      layOn(c, picture, corners)
    })

  /* ------------------------------------------------------- their screenshot */

  const ownButton = createChooser(async (file) => {
    const answer = await take(file)
    if (answer) ownNote.textContent = answer
    else if (answer === null) bring()
  })
  const back = el('button', { class: 'hands-link', type: 'button', hidden: true, click: remove }, 'Back to the sample')
  const ownNote = el('p', { class: 'hands-note', role: 'status' })
  const touch = matchMedia('(pointer: coarse)').matches
  const KEPT = 'It stays in this browser.'
  const INVITE = touch ? KEPT : 'You can also drop or paste one anywhere on this page.'
  const hint = el('span', { class: 'print-hint' }, `${touch ? 'Tap' : 'Click'} to focus, drag to move the lamp.`)

  /** Counts what the visitor asked for. A large file takes a while to read, and by then they may want something else. */
  let latest = 0
  async function take(file: File) {
    const mine = ++latest
    try {
      const next = await readPicture(file)
      if (mine === latest) {
        void wear(next)
        return null
      }
      next.release()
    } catch (error) {
      if (mine === latest) return error instanceof NotAPicture ? error.message : 'That did not work. Try another file.'
    }
    return ''
  }
  function remove() {
    latest++
    void wear(null)
  }
  /** From the photograph to the last control. The caption lies under the photograph even while that sticks to the header. */
  const whole = () => ({
    top: caption.getBoundingClientRect().top - view.offsetHeight,
    bottom: root.getBoundingClientRect().bottom,
  })
  const fits = ({ top, bottom }: { top: number; bottom: number }) => bottom - top <= innerHeight - barHeight()
  async function bring(smooth = true) {
    // The picture of another device has another shape, and everything below it another place.
    await hanging
    const all = whole()
    const { top, bottom } = fits(all) ? all : view.getBoundingClientRect()
    if (top >= barHeight() && bottom <= innerHeight) return
    const way = all.top - barHeight() - AIR
    // From far away it is just there. A smooth way through the opening would play the whole film.
    const far = Math.abs(way) > innerHeight * 1.5
    scrollBy({ top: way, behavior: !smooth || far || calm() ? 'instant' : 'smooth' })
  }
  // By itself a browser puts a small control in the middle of the window, and what it changes half out of it.
  root.addEventListener('focusin', ({ target }) => {
    const keyed = (target as Element).matches(':focus-visible')
    if (keyed && fits(whole())) requestAnimationFrame(() => bring(false))
  })

  let turn = 0
  /** Shows their screenshot everywhere it goes, with what is there already. */
  function put(next: Shown | null) {
    const mine = ++turn
    finish.withdraw()
    own?.release()
    own = next
    flat.srcset = next ? '' : sample.srcset
    flat.src = next?.url ?? sample.src
    flat.alt = next ? 'Your screenshot' : sample.alt
    // First comes their screenshot, and then what to do with it.
    ownButton.classList.toggle('is-main', !next)
    link.classList.toggle('is-main', !!next)
    photo.alt = next ? `Your screenshot on a ${wanted()}, photographed` : sample.photo
    back.hidden = !next
    openNote.textContent = ''
    ownNote.textContent = next ? KEPT : INVITE
    showAll(next)
    if (!shows(wanted())) hanging = hang()
    return mine
  }

  async function wear(next: Shown | null) {
    // Areas belong to the picture they were drawn on.
    if ([own, next].some((shown) => shown?.kind === 'laptop')) note('marks', null)
    const mine = put(next)
    // Whatever the lens was on before, their own screen arrives sharp.
    if (next) {
      stopPull()
      look = { ...look, ...sharp(next.kind) }
      note('look', look)
    }
    void keepOwn(next).catch(() => {})
    // Dropped somewhere else on the page. The camera gets ready when somebody comes to look at it.
    if (!opened && !seen) return
    const kind = wanted()
    try {
      await ready()
      await lay(kind)
    } catch {
      ownNote.textContent = 'The connection dropped, so the lamp and the focus do not answer yet. Try again.'
      wait(1)
      return
    }
    // Without a camera their picture stays where it was laid.
    if (mine !== turn || !easel || !screenshot) return
    dress()
    easel.drawNow()
    stand()
    finish.settle()
  }

  function project(file: Omit<Screen, keyof Fit>) {
    const fit = own ? sits(own.image, own.kind) : COVER
    return projectOf(turned(), easel?.aspect ?? shape(), { ...fit, ...file }, !!own)
  }

  /* ---------------------------------------------------------------- pointer */

  const mark = el('span', { class: 'print-mark', 'aria-hidden': true })
  const place = (e: PointerEvent) => {
    const r = view.getBoundingClientRect()
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
  }
  let aimed = {}
  function aim(e: PointerEvent) {
    const { x, y } = place(e)
    mark.style.left = `${x * 100}%`
    mark.style.top = `${y * 100}%`
    mark.classList.remove('is-on')
    mark.classList.add('is-held')
    const mine = (aimed = {})
    void ready().then(() => {
      // Of several clicks on a camera that is not ready, the last one counts.
      if (mine !== aimed) return
      mark.classList.remove('is-held')
      if (!easel || !outline) return
      void mark.offsetWidth
      mark.classList.add('is-on')
      const { body, point, distance } = pickSpot(still, outline, frame(), x * 2 - 1, 1 - y * 2)
      const device = body === null ? null : deviceOf(look.kind, body)
      pull(device ? { deviceId: device.id, point: worldToDevice(device, point) } : { distance })
    })
  }
  let grip: { id: number; x: number; y: number; light: number; turning: boolean } | null = null
  view.addEventListener('pointerdown', (e) => {
    if (e.button || !e.isPrimary || root.classList.contains('is-still')) return
    grip = { id: e.pointerId, x: e.clientX, y: e.clientY, light: look.light, turning: false }
  })
  view.addEventListener('pointermove', (e) => {
    if (!grip || grip.id !== e.pointerId) return
    const [dx, dy] = [e.clientX - grip.x, e.clientY - grip.y]
    if (!grip.turning) {
      if (Math.hypot(dx, dy) < STILL) return
      grip.turning = true
      grip.x = e.clientX
      view.setPointerCapture(e.pointerId)
      view.classList.add('is-turning')
      return
    }
    // The near edge of the shadow goes with the hand, as if the sheet were a turntable.
    const light = grip.light + (dx / view.clientWidth) * SWEEP
    relight(Math.round(((light % 360) + 360) % 360))
  })
  const letGo = (e: PointerEvent) => {
    if (grip?.id !== e.pointerId) return
    if (!grip.turning && e.type === 'pointerup') aim(e)
    grip = null
    view.classList.remove('is-turning')
  }
  for (const type of ['pointerup', 'pointercancel'] as const) view.addEventListener(type, letGo)

  /* --------------------------------------------------------------- assembly */

  const link = el('a', { class: 'hands-button', href: options.studio }, 'Open in the studio')
  const openNote = el('p', { class: 'hands-note', role: 'status' })
  const out: Work = {
    project: (id) => project(own ? theirs(own.image, id) : sampled(flat, 'Plant log')),
    file: () => own?.file ?? null,
    picture: seenNow,
    onLost: () => {
      openNote.textContent = 'This browser stores nothing. Add your screenshot again over there.'
    },
  }
  handoff(link, out)

  const caption = part(root, '.print-photo figcaption')
  view.append(finish.canvas, strip, mark)
  caption.append(hint, finish.controls)
  part(root, '.print-own').replaceChildren(ownButton, back, ownNote)
  // The paper comes first. It is the only one that cannot be changed in the photograph itself.
  part(root, '.print-bench').replaceChildren(
    el('div', { class: 'print-tool print-paper', role: 'radiogroup', 'aria-labelledby': 'print-paper' },
      el('div', {}, el('span', { class: 'hands-label', id: 'print-paper' }, 'Paper'), paperName),
      el('div', { class: 'print-swatches' }, ...papers),
    ),
    el('div', { class: 'print-tool print-lamp' }, dial, el('div', {}, lampLabel, lampValue)),
    el('div', { class: 'print-tool print-focus' },
      el('div', {}, el('label', { class: 'hands-label', for: 'print-focus' }, 'Sharp at'), focusValue),
      focusSlider,
    ),
    el('div', { class: 'print-tool print-out' }, link, openNote),
  )
  ownNote.textContent = INVITE
  ownButton.classList.add('is-main')
  showLamp()
  repaper(look.paper)
  if (look.paper !== OPENING.paper) void hang()
  showFocus()

  let seen = false
  const watch = new IntersectionObserver(([entry]) => (seen = entry.isIntersecting), { threshold: 0.2 })
  watch.observe(view)
  const sizes = new ResizeObserver(() => cover && stand())
  sizes.observe(view)
  if (ownKind()) {
    void keptOwn()
      .then((file) => file && readPicture(file))
      .then((picture) => picture && !own && put(picture))
      .catch(() => {})
  }
  // People who save data get the pictures with their first touch, everyone else when the section comes near.
  if (!thrifty()) near(root, () => void ready())

  return { take, bring, remove, out }
}
