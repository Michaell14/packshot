import type { ProjectInput } from '@packshot/core'
import { part } from '../print/dom'
import { handoff } from '../print/handoff'
import { Hop } from './hop'
import { clamp, closest, mix, type Picture, placeAt, runAt, wordsAt } from './layout'
import { playOnce } from './once'
import { Painter } from './painter'
import { loadPlates } from './plates'
import { ends, pixelsOf, pulledTo, steppedTo } from './pull'
import { Relay } from './relay'
import { sizeIn } from './travel'

/** The smallest frame, as a share of the size it settles at. */
const SMALLEST = 0.4
/** Milliseconds the finished picture takes to appear on a frame that has come to rest. */
const APPEAR = 180
/** When the frame shows by itself what it can do, it takes this many times as long as when somebody picks a format. */
const SLOW = 2.8
/** Milliseconds it rests in each format then. */
const REST = 700

/** A picture in a frame whose corner can be pulled. It is laid out again for every shape on the way. */
export async function mountFormats(root: HTMLElement, folder: string) {
  const picture: Picture = JSON.parse(part(root, '#formats-picture').textContent)
  const { formats } = picture
  const room = part(root, '.formats-room')
  const rest = part<HTMLImageElement>(room, 'img')
  const corner = part(room, '.formats-corner')
  const label = part(room, '.formats-size')
  const names = [...root.querySelectorAll<HTMLButtonElement>('.formats-names button')]

  let size = { w: room.clientWidth, h: room.clientHeight }
  const fit = (shape: number) => sizeIn(size, ends(formats), shape)
  const density = () => Math.min(devicePixelRatio, 2)
  rest.loading = 'eager'
  const [plates, projects] = await Promise.all([
    loadPlates(picture, folder, fit(1).w * density()),
    fetch(`${folder}projects.json`).then((r): Promise<Record<string, ProjectInput>> => r.json()),
    rest.decode(),
  ])
  const painter = new Painter(part<HTMLCanvasElement>(room, 'canvas'), picture, plates)

  // What the page shows from the start. In a copy, because a phone that is turned loads another file into the page.
  const opening = new Image()
  opening.src = rest.currentSrc
  await opening.decode()
  const first = formats.findIndex(({ id }) => opening.src.includes(`/${id}-`))
  // The shape of the frame, and its size as a share of the one it settles at.
  let { ratio } = formats[first]
  let share = 1
  let glide: { from: [number, number]; to: number; start: number; long: number } | null = null
  let grip: { id: number; dx: number; dy: number } | null = null

  const phones = new Hop()
  let sides = runAt(formats, ratio, 'side')
  /** The formats that break the words into the same lines, by the first of them. */
  const lines = new Relay(runAt(formats, ratio, 'lines')[0])

  const stills = new Map([[first, opening]])
  /** When everything had come to rest, or the finished picture of that shape arrived. */
  let settled = -APPEAR
  /** The name that is underlined. */
  let named = ''
  let raf = 0
  const wake = () => (raf ||= requestAnimationFrame(tick))

  function tick(time: number) {
    raf = 0
    if (glide) {
      const x = clamp((time - glide.start) / glide.long, 0, 1)
      const k = x * x * (3 - 2 * x)
      ratio = x < 1 ? Math.exp(mix(Math.log(glide.from[0]), Math.log(glide.to), k)) : glide.to
      share = mix(glide.from[1], 1, k)
      if (x === 1) glide = null
    }
    if (draw(time) || glide) wake()
  }

  /** Paints the frame as it is now. Returns whether something in it still moves. */
  function draw(time: number): boolean {
    const phone = () => placeAt(formats, 'phone', sides, ratio)
    const seen = phones.apply(phone(), time)
    const next = runAt(formats, ratio, 'side')
    if (next[0] !== sides[0]) {
      sides = next
      phones.from(seen, phone(), time)
    }
    lines.to(runAt(formats, ratio, 'lines')[0], time)
    const words = lines.at(time)
    const moves = phones.done(time) < 1 || words.share < 1
    if (moves || glide || grip) settled = time
    const { w, h } = fit(ratio)
    const at = closest(formats, ratio)
    const still = settled < time && ratio === formats[at].ratio ? stillOf(at) : null
    const stillness = still ? clamp((time - settled) / APPEAR, 0, 1) : 0
    painter.paint({
      w: w * share,
      h: h * share,
      phone: phones.apply(phone(), time),
      words: wordsAt(picture, runAt(formats, formats[words.seen].ratio, 'lines'), ratio),
      inked: words.share,
      side: formats[sides[0]].side,
      arrived: phones.done(time),
      still,
      stillness,
    })
    say(at, w * share, h * share)
    return moves || (settled === time && !grip) || (!!still && stillness < 1)
  }

  /** The finished picture in this format, in as many pixels as it needs. Null until it is there. */
  function stillOf(i: number): HTMLImageElement | null {
    const had = stills.get(i)
    if (had) return had.complete && had.naturalWidth ? had : null
    const { w, h } = fit(formats[i].ratio)
    const image = new Image()
    stills.set(i, image)
    image.src = fileOf(i, Math.max(w, h) * density() > 1250 ? 2200 : 1100)
    const shown = () => {
      settled = performance.now()
      wake()
    }
    image.decode().then(shown, () => {})
    return null
  }

  const fileOf = (i: number, long: number) =>
    `${folder}${formats[i].id}-${2 * Math.round((long * Math.min(1, formats[i].ratio)) / 2)}.webp`

  function say(at: number, w: number, h: number) {
    const name = ratio === formats[at].ratio ? formats[at].name : ''
    const [wide, high] = pixelsOf(ratio, formats)
    room.style.setProperty('--w', `${w}px`)
    room.style.setProperty('--h', `${h}px`)
    label.textContent = `${name} ${wide} × ${high}`.trim()
    corner.setAttribute('aria-valuenow', String(formats.length - 1 - at))
    corner.setAttribute('aria-valuetext', `${name && `${name}, `}${wide} by ${high} pixels`)
    if (name === named) return
    named = name
    for (const [i, button] of names.entries()) button.setAttribute('aria-pressed', String(!!name && i === at))
  }

  /** The frame goes to a shape by itself, and to the size it settles at. Answers with the time that takes. */
  function goTo(to: number, slow = 1) {
    const far = Math.abs(Math.log(to / ratio)) + Math.abs(1 - share)
    const long = slow * (240 + 460 * Math.min(1, far))
    glide = { from: [ratio, share], to, start: performance.now(), long }
    wake()
    return long
  }

  corner.addEventListener('pointerdown', (e) => {
    if (e.button) return
    corner.setPointerCapture(e.pointerId)
    const { left, top } = room.getBoundingClientRect()
    const { w, h } = fit(ratio)
    grip = { id: e.pointerId, dx: left + w * share - e.clientX, dy: top + h * share - e.clientY }
    glide = null
    root.classList.add('is-pulled')
  })
  corner.addEventListener('pointermove', (e) => {
    if (e.pointerId !== grip?.id) return
    const { left, top } = room.getBoundingClientRect()
    const pulled = pulledTo(e.clientX + grip.dx - left, e.clientY + grip.dy - top, size, formats)
    ratio = pulled.ratio
    const { w, h } = fit(ratio)
    share = Math.max(SMALLEST, Math.sqrt(pulled.area / (w * h)))
    wake()
  })
  const letGo = (e: PointerEvent) => {
    if (e.pointerId !== grip?.id) return
    grip = null
    root.classList.remove('is-pulled')
    goTo(ratio)
  }
  corner.addEventListener('pointerup', letGo)
  corner.addEventListener('pointercancel', letGo)
  corner.addEventListener('keydown', (e) => {
    const next = steppedTo(e.key, glide?.to ?? ratio, formats)
    if (next === null) return
    e.preventDefault()
    goTo(next)
  })
  for (const [i, button] of names.entries()) button.addEventListener('click', () => goTo(formats[i].ratio))

  const measure = () => {
    size = { w: room.clientWidth, h: room.clientHeight }
    painter.resize(size.w, size.h, formats.map((f) => fit(f.ratio)))
    draw(performance.now())
  }
  new ResizeObserver(measure).observe(room)
  measure()
  root.classList.add('is-live')

  /** The format on show, or the one the frame is on its way to. Of a shape between two, the closer one. */
  const nearest = () => closest(formats, glide?.to ?? ratio)
  handoff(part(root, '.formats-open'), {
    project: () => projects[formats[nearest()].id],
    picture: () => fileOf(nearest(), 1100),
  })

  // Once, the frame shows by itself that it can be pulled: through a square and a story, and back to where it was.
  const show = (stop: AbortSignal) => {
    const way = ['square', 'story', formats[first].id]
    let timer = 0
    const next = () => {
      const format = formats.find(({ id }) => id === way[0])
      way.shift()
      if (format) timer = window.setTimeout(next, goTo(format.ratio, SLOW) + REST)
    }
    next()
    stop.addEventListener('abort', () => {
      clearTimeout(timer)
      if (glide) goTo(formats[closest(formats, ratio)].ratio)
    })
  }
  playOnce({ name: 'formats-shown', el: room, around: root, play: show })
}
