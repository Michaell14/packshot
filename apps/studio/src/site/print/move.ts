import { type Box, FILM, FPS, LAMP, PINK, type Plan, filmProject, filmStill, frameAt, planFilm } from './film'
import { MOST, createBoxes } from './boxes'
import { createChooser } from './choose'
import { calm, el, icon, near, part, thrifty } from './dom'
import { Easel } from './easel'
import { cornersOf, createFlat, drawFlat, lieFlat } from './flat'
import { glimpse } from './glimpse'
import { handoff } from './handoff'
import { type Shown, sampled, theirs } from './intake'
import { clamp } from './optics'
import { loadPicture, loadPlates } from './plates'
import { plot } from './plot'
import { COVER, type Fit, PANELS, fitOn, screenPicture } from './screen'
import { createWait } from './wait'
import { whenWorn } from './wearing'
import { spokenTime } from '../../editor/timeline/clock'
import { createClock } from '../clock'
import { note as remember, noted, ownKind } from '../remember'
import { steady } from '../steady'

/**
 * Boxes on a screenshot, and the film a camera makes of them. Mounts onto a
 * screenshot with areas, a clip and a drawn plan that already belong together:
 *
 *   <div class="move-live">
 *     <figure class="move-sheet">
 *       <div class="move-marks">
 *         <img src="field-mixer-2016.webp" data-sample="samples/field-mixer.webp" width="3024" height="1964" alt="…" />
 *         ${marks(BOXES)}
 *       </div>
 *       <div class="move-tools"></div>
 *     </figure>
 *     <figure class="move-film">
 *       <div class="move-view">
 *         <img loading="lazy" src="film.webp" width="1600" height="1000" alt="" />
 *         <video src="film.mp4" width="1600" height="1000" muted loop playsinline preload="none"></video>
 *       </div>
 *       <div class="move-plot">${plot(planFilm(filmStill(), BOXES))}</div>
 *       <div class="move-bench"></div>
 *     </figure>
 *   </div>
 *
 * `marks` and `plot` are pure, so the page prints them when it is built.
 */

export interface MoveOptions {
  /** Folder with the plates, ending in a slash. */
  plates: string
  /** Address of the studio, ending in a slash. */
  studio: string
  /** Puts a file on the screens of the page, see `Print`. */
  take: (file: File) => Promise<string | null>
}

/** What the clip shows. */
export const BOXES: readonly Box[] = [
  { x: 0.012, y: 0.046, w: 0.32, h: 0.066 },
  { x: 0.478, y: 0.118, w: 0.235, h: 0.125 },
  { x: 0.735, y: 0.652, w: 0.2, h: 0.322 },
]
/** Other parts of the screenshot worth a look. */
const PARTS: readonly Box[] = [
  ...BOXES,
  { x: 0.576, y: 0.638, w: 0.092, h: 0.346 },
  { x: 0.346, y: 0.312, w: 0.52, h: 0.074 },
  { x: 0.652, y: 0.05, w: 0.34, h: 0.058 },
  { x: 0.01, y: 0.638, w: 0.28, h: 0.346 },
  { x: 0.25, y: 0.464, w: 0.252, h: 0.072 },
  { x: 0.004, y: 0.162, w: 0.148, h: 0.45 },
]

const onLaptop = (image: HTMLImageElement, fit: Fit) =>
  screenPicture(image, image.naturalWidth, image.naturalHeight, PANELS.laptop, fit)

/** On a screenshot that has just arrived, nobody has marked anything yet. */
const NONE: readonly Box[] = []

/** Milliseconds a playhead has to stay before a slow machine photographs that moment. */
const REST = 250

export const marks = (boxes: readonly Box[]) =>
  `<ol class="move-boxes">${boxes
    .map(
      ({ x, y, w, h }, i) =>
        `<li style="left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%"><div class="move-box${y < 0.06 ? ' is-high' : ''}"><b>${i + 1}</b></div></li>`,
    )
    .join('')}</ol>`

const PLAY = 'M5 3l12 7l-12 7z'
const PAUSE = 'M6.5 3v14M13.5 3v14'

export function mountMove(root: HTMLElement, options: MoveOptions): () => void {
  const sheet = part(root, '.move-marks')
  const sheetPicture = part<HTMLImageElement>(root, '.move-marks img')
  const view = part(root, '.move-view')
  const clip = part<HTMLVideoElement>(root, '.move-view video')
  const poster = part<HTMLImageElement>(view, 'img')
  const drawing = part(root, '.move-plot')
  const stop = new AbortController()
  const { signal } = stop

  const still = filmStill()
  const screen = still.bodies[0].screen!
  const sample = { src: sheetPicture.src, alt: sheetPicture.alt }
  /** The visitor's screenshot, if it is a wide one. A tall one does not go on a laptop. */
  let own: Shown | null = null
  /** How the present screenshot sits on the laptop. */
  let fit = COVER
  /** The areas that a picture comes with. */
  const home = () => (own ? NONE : BOXES)
  let boxes = home()
  /** Whether the clip is on. It shows the plan the page came with, and also stands in for a film nobody has begun. */
  const untouched = () => boxes === home()
  const planned = () => planFilm(still, untouched() ? BOXES : boxes)
  let plan: Plan = planned()
  /** Their screenshot as soon as the film is about it. Until then that is about the sample. */
  const inFilm = () => (untouched() ? null : own)
  /**
   * The easel shows every other plan. Until it is ready, and wherever it is too slow for a film, the flat screenshot
   * moves in its place.
   */
  let source: 'clip' | 'easel' | 'stills' | 'flat' = 'clip'
  let easel: Easel | null = null
  let time = 0
  let playing = false

  const [shown, whole] = [createClock(FPS), createClock(FPS)]
  const { play, playhead, bench } = deck()
  const lanes = el('div', { class: 'move-lanes' })
  lanes.innerHTML = drawing.innerHTML
  drawing.replaceChildren(lanes, playhead)

  /* ------------------------------------------------------------------ easel */

  let samplePicture: HTMLImageElement
  let dressed: HTMLImageElement | null = null
  /** Puts on the laptop what belongs there now. */
  function dress({ compositor }: Easel) {
    const image = inFilm()?.image ?? samplePicture
    if (dressed === image) return
    dressed = image
    const { canvas, margin } = onLaptop(image, inFilm() ? fit : COVER)
    compositor.setScreen(canvas, margin)
  }

  async function open() {
    let mine: Easel
    wait(0)
    try {
      mine = new Easel(view, () => frameAt(plan, time), () => {
        easel = dressed = opened = null
        if (!untouched()) void present(true)
      })
    } catch {
      trouble = 'This is the move with the flat screenshot. The photograph needs WebGL, and it is switched off in this browser.'
      wait(1)
      return
    }
    try {
      const { compositor } = mine
      const url = (name: string) => `${options.plates}film-${name}.webp`
      const [plates, picture] = await Promise.all([
        loadPlates({ lights: [url('light')], bounce: url('bounce'), matte: url('matte') }, (share) => wait(share * 0.8)),
        loadPicture(sample.src),
      ])
      if (signal.aborted) return mine.dispose()
      samplePicture = picture
      compositor.setStill(still, plates)
      dress(mine)
      compositor.setPaper(PINK)
      compositor.setLight(LAMP)
      wait(0.9)
      await mine.open()
      mine.canvas.hidden = true
      easel = mine
      // They may have changed the picture meanwhile.
      dress(easel)
      // A machine that needs seconds for a picture is still busy with the first one.
      if (moves() || untouched()) wait(1)
    } catch {
      mine.dispose()
      wait(1)
      opened = dressed = null
      trouble = 'The photograph did not arrive, so this is the flat screenshot. Change an area to try again.'
    }
  }
  const { strip, wait } = createWait('The camera needs longer on this machine. The areas and the curves work already.')
  /** Why there is no easel. */
  let trouble = ''
  let opened: Promise<void> | null = null
  const ready = () => (opened ??= open())
  /** Whether a new film can be photographed as fast as it runs. */
  const moves = () => !calm() && !!easel?.compositor.steady

  /* ------------------------------------------------------------------- film */

  function show(next: typeof source) {
    source = next
    clip.hidden = next !== 'clip'
    stills.hidden = next !== 'stills'
    flat.host.hidden = next !== 'flat'
    if (easel) easel.canvas.hidden = next !== 'easel'
  }
  function mark() {
    const { duration } = plan.shot
    playhead.value = String((time / duration) * 100)
    playhead.setAttribute('aria-valuetext', `${spokenTime(time, FPS)} of ${spokenTime(duration, FPS)}`)
    shown.show(time)
    whole.show(duration)
  }
  /** Shows the present moment, with what there is for it now. */
  function look() {
    clearTimeout(pause)
    if (untouched()) return show('clip')
    if (moves()) {
      show('easel')
      return easel!.drawNow()
    }
    show('flat')
    const { width, height } = view.getBoundingClientRect()
    flat.see(frameAt(plan, time).view, width, height)
  }
  let pause = 0
  /** Where a film would be too slow, a moment that somebody stops at is photographed once it stays. */
  function linger() {
    if (!easel || moves() || untouched() || calm()) return
    pause = window.setTimeout(async () => {
      sheetTurn++
      wait(0.9)
      const done = await easel?.complete()
      if (!done || playing) return
      wait(1)
      show('easel')
    }, REST)
  }

  let raf = 0
  let before = 0
  function tick(now: number) {
    raf = requestAnimationFrame(tick)
    if (source === 'clip') time = Math.min(clip.currentTime, plan.shot.duration)
    else {
      // A hiccup should not make the camera jump.
      time += Math.min(0.1, (now - before) / 1000)
      if (time >= plan.shot.duration) {
        // After one round the frames that were photographed meanwhile say more than another one.
        if (laid) return rest()
        time %= plan.shot.duration
      }
      look()
    }
    before = now
    mark()
  }
  function rest() {
    time = plan.shot.duration
    run(false)
    mark()
    show('stills')
  }
  function run(on: boolean) {
    cancelAnimationFrame(raf)
    playing = on
    root.classList.toggle('is-playing', on)
    play.replaceChildren(icon(on ? PAUSE : PLAY), on ? 'Pause' : 'Play')
    if (on && time >= plan.shot.duration) time = 0
    if (on) look()
    if (source === 'clip') {
      // A browser that refuses to play leaves the first picture and the button.
      if (on) clip.play().catch(() => run(false))
      else clip.pause()
    }
    if (!on) return
    before = performance.now()
    raf = requestAnimationFrame(tick)
  }
  function seek(to: number) {
    time = clamp(to, 0, plan.shot.duration)
    look()
    if (source === 'clip') {
      clip.preload = 'auto'
      clip.currentTime = Math.min(time, plan.shot.duration - 0.05)
    } else linger()
    mark()
  }
  const flat = createFlat(screen)
  const fill = ({ dress }: typeof flat) => (inFilm() ? dress(own!.url, fit) : dress(sample.src, COVER))
  flat.host.hidden = true

  /* ----------------------------------------------------------------- stills */

  const stills = el('ol', { class: 'move-stills', hidden: true })
  let sheetTurn = 0
  /** Whether all the frames of the present film are there. */
  let laid = false
  /** The four frames that tell the film: where it rests, and what comes before and after. */
  function moments() {
    const { shot, stops } = plan
    const start = { name: 'The opening', tag: 'Start', at: 0 }
    const end = { name: 'The end', tag: 'End', at: shot.duration }
    const rests = stops.map(({ from, to }, i) => ({ name: `Area ${i + 1}`, tag: String(i + 1), at: (from + to) / 2 }))
    if (rests.length > 3) return rests
    if (rests.length > 2) return [start, ...rests]
    if (rests.length > 1) return [start, ...rests, end]
    return [start, { name: 'On the way in', tag: '', at: stops[0].from / 2 }, ...rests, end]
  }
  /** The film as a storyboard, for those who asked for less motion or whose machine cannot play it. */
  async function lay() {
    const mine = ++sheetTurn
    laid = false
    const { width, height } = view.getBoundingClientRect()
    const k = Math.min(devicePixelRatio, 2) / 2
    const frames = moments().map(({ name, tag, at }) => {
      const canvas = el('canvas', { width: width * k, height: height * k, role: 'img', 'aria-label': name })
      const before = createFlat(screen)
      fill(before)
      before.see(frameAt(plan, at).view, width / 2, height / 2)
      return { canvas, at, cell: el('li', {}, before.host, canvas, ...(tag ? [el('b', {}, tag)] : [])) }
    })
    await ready()
    if (!easel || mine !== sheetTurn) return
    stills.replaceChildren(...frames.map((f) => f.cell))
    wait(0.9)
    for (const { canvas, at } of frames) {
      const done = await easel.print(frameAt(plan, at), canvas)
      if (mine !== sheetTurn) return
      // Somebody took the playhead and waits for another picture.
      if (!done) return
      canvas.classList.add('is-ready')
      wait(1)
      if (!playing) show('stills')
      if (canvas !== frames.at(-1)!.canvas) note.textContent = 'Drawing the frames'
    }
    laid = true
    note.textContent = ''
  }

  /* ------------------------------------------------------------------ areas */

  const KEYS = 'move-keys'
  /** From here on the film is about these areas. */
  function use(next: readonly Box[]) {
    // Without any, a screenshot of their own is where it was when it arrived.
    boxes = next.length ? next : own ? NONE : next
    plan = planned()
    lanes.innerHTML = plot(plan)
    fill(flat)
    if (easel) dress(easel)
    again.hidden = untouched()
    play.disabled = playhead.disabled = !plan.stops.length
    laid = false
    sheetTurn++
    note.textContent = ''
  }

  const editor = createBoxes(sheet, {
    keys: KEYS,
    onSelect: (index) => tools(index),
    onFull: () => {
      note.textContent = 'Four areas is the most here. Move one, or delete one first.'
    },
    onChange: ({ boxes: next, index, done }) => {
      use(next)
      if (done) remember('marks', next.length ? next : null)
      tools(index)
      if (untouched()) return restart()
      run(false)
      onSeen = null
      const rest = plan.stops[index]
      time = rest ? (rest.from + rest.to) / 2 : 0
      mark()
      void present(done, index)
    },
  })

  /** Shows the film of the areas as they are now. While the hand moves, that is the frame the area at `index` makes. */
  async function present(done: boolean, index = 0) {
    const mine = boxes
    look()
    // The move can be watched at once. Real frames take over as soon as there are any, wherever it is by then.
    if (done && mine.length && !calm()) {
      time = index > 0 ? plan.stops[index - 1].to : 0
      run(true)
    }
    await ready()
    if (boxes !== mine) return
    note.textContent = easel ? '' : trouble
    if (!easel) return
    if (moves()) {
      wait(1)
      if (!playing) look()
    } else if (done && mine.length) void lay()
  }

  function begin() {
    if (!untouched()) return void present(true)
    seek(0)
    run(true)
  }
  /** The film runs from the start, as soon as somebody is there to see it. */
  function restart() {
    run(false)
    wait(1)
    time = 0
    mark()
    look()
    onSeen = null
    if (calm()) void lay()
    else if (seen) begin()
    else onSeen = begin
  }
  /** Lays areas on the screenshot that nobody has drawn just now. */
  function lie(next: readonly Box[]) {
    use(next)
    editor.set(boxes, own ? [] : PARTS)
    tools(-1)
  }
  /** Back to the areas the picture came with. */
  function rewind() {
    remember('marks', null)
    lie(home())
    restart()
    // The button that was pressed is gone.
    sheet.focus({ preventScroll: true })
  }

  /** Their wide screenshot takes the place of the sample, or gives it back. */
  function wear(next: Shown | null) {
    const mine = next?.kind === 'laptop' ? next : null
    if (mine === own) return
    const clipOn = untouched()
    own = mine
    fit = own ? fitOn(own.image, own.image.naturalWidth, own.image.naturalHeight, 'laptop') : COVER
    lieFlat(sheetPicture, own?.url ?? sample.src, fit)
    sheetPicture.alt = own ? 'Your screenshot' : sample.alt
    lie(noted<Box[]>('marks') ?? home())
    // The clip goes on until the first area makes another film.
    if (calm() || !clipOn || !untouched()) restart()
  }
  async function take(file: File) {
    const answer = await options.take(file)
    if (answer) note.textContent = answer
    if (answer !== null || own) return
    const there = el('a', { href: '#print' }, 'in the photograph')
    note.replaceChildren('It is tall, so it went on the phone ', there, '. This film takes a wide one.')
  }

  const button = (text: string, click: () => void) => el('button', { class: 'hands-button', type: 'button', click }, text)
  const add = button('Add an area', () => editor.add())
  const earlier = button('Earlier', () => editor.reorder(-1))
  const later = button('Later', () => editor.reorder(1))
  const remove = button('Delete', () => editor.remove())
  const choose = createChooser((file) => void take(file))
  const again = el('button', { class: 'hands-link', type: 'button', hidden: true, click: rewind }, 'Start over')
  const note = el('p', { class: 'hands-note', role: 'status' })
  const keys = el(
    'p',
    { class: 'hands-note move-keys', id: KEYS },
    'Arrow keys move an area, with Alt they change its size. 1 to 4 change its turn, Delete removes it.',
  )
  const touch = matchMedia('(pointer: coarse)').matches
  const HINT = `Draw a box on the screenshot, or ${touch ? 'tap' : 'click'} a part of it.`
  const hint = el('p', { class: 'hands-note move-hint' })
  const turns = el('div', { class: 'move-actions move-turns' }, earlier, later, remove)
  function tools(index: number) {
    const first = !!own && !boxes.length
    turns.hidden = index < 0
    earlier.disabled = index === 0
    later.disabled = index === boxes.length - 1
    add.disabled = boxes.length >= MOST
    hint.hidden = index >= 0 || boxes.length >= MOST
    hint.textContent = first ? 'Draw the first box on your screenshot.' : HINT
    hint.classList.toggle('is-asking', first)
  }

  /* -------------------------------------------------------------------- deck */

  function toggle() {
    run(!playing)
    if (!playing && source === 'flat') linger()
  }
  function deck() {
    const play = el('button', { class: 'hands-button move-play', type: 'button', click: toggle })
    const clock = el('span', { class: 'move-clock' }, shown.face, ' of ', whole.face)
    const playhead = el('input', {
      class: 'move-playhead',
      type: 'range',
      // By key this moves a hundredth, by hand as finely as the pointer.
      ...{ min: 0, max: 100, step: 'any', value: 0 },
      'aria-label': 'Playhead',
      input: () => {
        const to = (Number(playhead.value) / 100) * plan.shot.duration
        run(false)
        seek(to)
      },
    })
    steady(playhead, signal)
    const link = el('a', { class: 'hands-button is-main', href: options.studio }, 'Open in the studio')
    handoff(link, {
      project: (id) => {
        const picture = own ? theirs(own.image, id) : sampled(sheetPicture, 'Field mixer')
        return filmProject(planFilm(still, boxes), boxes, { ...picture, ...fit })
      },
      file: () => own?.file ?? null,
      picture: seenNow,
      onLost: () => {
        note.textContent = 'This browser stores nothing. Add your screenshot again over there.'
      },
    })
    return { play, playhead, bench: [play, clock, link] }
  }
  /** The film as it stands there, small. */
  function seenNow() {
    return glimpse(FILM, (c, w, h) => {
      const first = stills.querySelector('canvas')
      const asTheyGaveIt = own && untouched()
      if (source === 'easel') easel!.copyTo(c, w, h)
      else if (source === 'stills' && first && !asTheyGaveIt) c.drawImage(first, 0, 0, w, h)
      else if (source === 'clip' && !own) c.drawImage(clip.readyState > 1 ? clip : poster, 0, 0, w, h)
      else {
        // The clip is not about their screenshot. The studio opens it with a camera that does not move yet.
        const frame = asTheyGaveIt ? frameAt(planFilm(still, NONE), 0) : frameAt(plan, time)
        c.fillStyle = PINK
        c.fillRect(0, 0, w, h)
        drawFlat(c, onLaptop(own?.image ?? sheetPicture, fit), cornersOf(screen, frame.view, w, h))
      }
    })
  }

  /* ---------------------------------------------------------------- assembly */

  clip.after(stills, flat.host, strip)
  sheet.querySelector('.move-boxes')?.replaceWith(editor.list)
  sheet.tabIndex = -1
  part(root, '.move-tools').replaceChildren(
    el('div', { class: 'move-actions' }, add, choose, again),
    turns,
    note,
    hint,
    keys,
  )
  part(root, '.move-bench').replaceChildren(...bench)
  // Areas get the focus after every drag. Only someone at the keyboard needs to see that, and to know the keys.
  const keyed = (on: boolean) => () => root.toggleAttribute('data-keys', on)
  window.addEventListener('keydown', keyed(true), { capture: true, signal })
  window.addEventListener('pointerdown', keyed(false), { capture: true, signal })
  view.addEventListener('click', () => play.disabled || toggle(), { signal })

  let seen = false
  /** What to go on with when the film comes back into the window. */
  let onSeen: (() => void) | null = null
  const watch = new IntersectionObserver(
    ([entry]) => {
      seen = entry.isIntersecting
      if (seen) {
        onSeen?.()
        onSeen = null
      } else if (playing) {
        onSeen = () => run(true)
        run(false)
      }
    },
    { threshold: 0.3 },
  )
  // Areas somebody has drawn in this tab are there again when they come back from the studio, on their own picture.
  lie((ownKind() !== 'laptop' && noted<Box[]>('marks')) || home())
  run(false)
  mark()
  look()
  whenWorn(wear, signal)
  // The flat screenshot is placed in pixels.
  const sizes = new ResizeObserver(() => source === 'flat' && look())
  sizes.observe(view)
  const unwatch = near(root, () => {
    if (thrifty()) return
    watch.observe(view)
    if (calm()) return void lay()
    onSeen = begin
    void ready()
  })
  if (thrifty()) watch.observe(view)

  return () => {
    stop.abort()
    unwatch()
    watch.disconnect()
    sizes.disconnect()
    clearTimeout(pause)
    cancelAnimationFrame(raf)
    sheetTurn++
    editor.stop()
    clip.pause()
    easel?.dispose()
  }
}
