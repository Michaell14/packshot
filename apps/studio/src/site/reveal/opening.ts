import type { App } from '../app'
import { breath } from '../breath'
import type { Shown } from '../print/intake'
import { whenWorn } from '../print/wearing'
import { barHeight, buttonAt, type Ground, groundsOn, setBar, setEdges, setOn, type Window } from './bar'
import { Deck, inside, type Places } from './deck'
import { Dye, within } from './dye'
import { type Fall, Film, type Look } from './film'
import { glowOf } from './glow'
import { mediaOf } from './media'
import { chosen, followPaper, onSheet, shape } from './paper'
import { drawable } from './picture'
import { Reel } from './reel'
import { between, clamp01, cover, type Frame, mix, type Move, onPaper, type Rect, smooth } from './view'

/** Where each part of the way ends, in fractions of the whole. The rests between them are for reading and trying. */
const PULL = 0.44
const ROOM = 0.62
const FOLD = 0.82
/** Middle of each rest. This is where the page goes when the keyboard reaches something in a scene. */
const REST = { room: (PULL + ROOM) / 2, tab: (FOLD + 1) / 2 }

/** The part of the move in which the yellow sheet comes down again for someone who goes back to the first picture. */
const RETURN = { from: 0.95, to: 0.7 }

/** Time constants in milliseconds. The camera has weight, so a turn of a mouse wheel does not arrive as a jerk. */
const GLIDE = 75
const FALL = 850
/** A screen lights up. */
const ARRIVE = 450
/** How often to look whether the pictures of a turned window are there. */
const TURN = 60

/** Fades something that belongs to one scene. What cannot be seen lets clicks through, and the keyboard still finds it. */
const seen = (el: HTMLElement, alpha: number) => {
  el.style.opacity = alpha.toFixed(3)
  el.classList.toggle('is-away', alpha <= 0.6)
}

/** Unpacked away from the main thread, which drawing an `img` would not be. The page has loaded most of them before. */
async function unpack(src: string) {
  const response = await fetch(src, { cache: 'force-cache' })
  if (!response.ok) throw new Error(response.statusText)
  return createImageBitmap(await response.blob())
}

/** The first of `count` numbers for which something holds that then holds for all the others too. */
function firstThat(holds: (i: number) => boolean, count: number): number {
  let [from, to] = [0, count]
  while (from < to) {
    const middle = (from + to) >> 1
    if (holds(middle)) to = middle
    else from = middle + 1
  }
  return from
}

/** Slow at both ends and even in between, so the camera starts and stops without a jolt. */
const paced = (k: number) => mix(k, smooth(k), 0.45)

/** Runs the opening while the page scrolls past it. Returns a function that puts everything back. */
export function open(move: Move, folder: string, places: Places): () => void {
  const take = document.querySelector<HTMLElement>('#take')!
  const find = <T extends Element = HTMLElement>(selector: string) => take.querySelector<T>(selector)!
  const stage = find('.stage')
  const canvas = find<HTMLCanvasElement>('.film')
  const paper = find('.on-paper')
  const act = find('.act')
  const room = find('.room-words')
  const tab = find('.tab-words')
  const scene = find('.scene-tab')
  const frame = find('.window')
  const strip = find('.strip')
  const screen = find('.screen')
  const editor = find<HTMLImageElement>('.editor')
  const hero = find<HTMLImageElement>('.scene-picture img')
  const wide = find<HTMLImageElement>('.scene-room img')

  const undo = new AbortController()
  const { signal } = undo
  const end = move.frames.length - 1
  const deck = new Deck(find('.deck'), places, move, wake, signal)
  const reel = new Reel(
    move.frames.length,
    (i) => `${folder}/${String(i).padStart(3, '0')}.webp`,
    (i, image) => {
      plain.glows.set(i, glowOf(image))
      wake()
    },
  )
  const film = new Film(canvas, move, reel)
  film.first = hero

  /** The scene as it was photographed, and with the sheet the visitor has chosen. Often that is the same. */
  const plain: Look = { last: null, dye: null, glows: new Map() }
  let look = plain
  /** The visitor's screenshot, the app it makes on the phone, and a canvas with that for the opening picture at rest. */
  let own: Shown | null = null
  let app: App | null = null
  let still: HTMLCanvasElement | null = null
  let media: HTMLElement[] = []

  /** Where the page is, and the same with some weight. Everything that is laid over the picture goes by the second. */
  let goal = 0
  let at = -1
  /** The frame the camera is at. It always comes to rest on a whole one, which is sharper than a mix of two. */
  let camera = 0
  /** Whether the header still lies on the opening. Further down it belongs to other sections. */
  let mine = true
  /** Size of the stage, and the place of the picture in the editor. */
  let size = { w: 1, h: 1 }
  let home: Rect = { x: 0, y: 0, w: 1, h: 1 }
  /** Where the window with the editor comes to rest. */
  let rest: Window = { ...home, tab: { w: 0, h: 0 } }
  /** The frame from which on the button of the header has the dark studio behind it. */
  let dark = 0
  let fall: { from: Look; start: number } | null = null
  let request = 0
  let last = 0

  function wake() {
    if (!request && !signal.aborted) request = requestAnimationFrame(tick)
  }

  function measure() {
    size = { w: stage.clientWidth, h: stage.clientHeight }
    film.resize(size.w, size.h)
    const [x, y] = buttonAt()
    const covers = (i: number) => {
      const full = pictureAt(i)
      return within([(x - full.x) / full.w, (y - full.y) / full.h], move.frames[i].sheet)
    }
    dark = firstThat((i) => !covers(i), move.frames.length)
    rest = {
      x: frame.offsetLeft,
      y: frame.offsetTop,
      w: frame.offsetWidth,
      h: frame.offsetHeight,
      tab: { w: strip.offsetWidth, h: strip.offsetHeight },
    }
    const { offsetLeft, offsetTop, offsetWidth: w, offsetHeight: h } = screen
    home = inside(places.picture, { x: rest.x + offsetLeft, y: rest.y + offsetTop, w, h })
    deck.place(w, h)
    lay()
    at = -1
    read()
  }

  /** The canvas of the film has no more pixels than it needs on the move. At rest the app is as sharp as the picture. */
  function lay() {
    still?.remove()
    still = app && app.on(move.frames[0].body, pictureAt(0))
    if (still) canvas.after(still)
  }

  /** The window onto the picture moves up with the camera, from the phone to the lamps above it. */
  const pictureAt = (f: number) => cover(move.ratio, size.w, size.h, smooth(clamp01(f / end)))

  const travel = () => take.offsetHeight - stage.clientHeight

  function read() {
    const { top, bottom } = take.getBoundingClientRect()
    goal = clamp01(-top / travel())
    mine = bottom > barHeight()
    // Three screens ahead of the editor, and only for those who are on their way there.
    if (goal > 0) editor.loading = 'eager'
    // Out of the editor, or out of sight: the timeline is back at its end, and so are the clock and the picture.
    if (goal < FOLD || bottom < 0) deck.rest()
    wake()
  }

  /** How far the page itself has come on the way back from the first picture. */
  const pulled = (where: number) => paced(clamp01(where / PULL))

  function tick(now: number) {
    request = 0
    const ease = 1 - Math.exp(-Math.min(64, now - last || 16) / GLIDE)
    last = now
    const running = deck.tick(now, ease)
    const aim = film.reach(Math.round(goal >= FOLD ? deck.frame() : pulled(goal) * end), look)
    camera = at < 0 ? aim : mix(camera, aim, ease)
    at = at < 0 ? goal : mix(at, goal, ease)
    if (Math.abs(goal - at) < 2e-5) at = goal
    if (Math.abs(aim - camera) < 0.02) camera = aim
    if (fall && now - fall.start >= FALL) fall = null
    draw(now)
    if (at !== goal || camera !== aim || running || fall) wake()
  }

  /** The sheet that is coming down, if there is one, over the one that hangs. */
  function falling(now: number): [under: Look, over: Fall | null] {
    if (fall) return [fall.from, { to: look, k: smooth(clamp01((now - fall.start) / FALL)) }]
    // The opening picture was taken on yellow, so that is what hangs there when the camera comes back to it.
    if (look === plain || goal >= ROOM) return [look, null]
    return [look, { to: plain, k: clamp01((RETURN.from * end - camera) / ((RETURN.from - RETURN.to) * end)) }]
  }

  function draw(now: number) {
    const page = pulled(at)
    const fold = smooth(clamp01((at - ROOM) / (FOLD - ROOM)))
    const shown = between(move.frames, camera)
    const moving = at > 0 || camera > 0
    const first = pictureAt(0)
    const window = shrink(fold)
    const full = pictureAt(fold ? end : camera)
    const rect = fold ? inside(places.picture, screenOf(window)) : full
    const [under, over] = falling(now)

    reel.aim(camera)
    // The picture of the editor has the last frame in it, and shows that until the film has it too.
    canvas.hidden = !moving || (fold > 0 && !plain.last)
    take.classList.toggle('rolling', moving)
    scene.classList.toggle('near', at > ROOM - 0.02)
    if (moving) film.paint(camera, rect, under, over)
    if (still) {
      // Without WebGL, or while a browser has taken it away, the canvas itself goes along.
      still.hidden = moving && !!film.wearing
      if (!still.hidden) app!.follow(still, shown.body, rect)
    }

    // The words lie on the page, not on the film: the playhead of the editor cannot bring them back.
    paper.style.transform = moving && page < 1 ? onPaper(shown, first, full) : ''
    seen(paper, 1 - clamp01((page - 0.34) / 0.14))
    seen(act, 1 - clamp01((page - 0.06) / 0.14))
    // Nothing is said about a studio before it can be seen.
    const there = fold ? 1 : clamp01((camera / end - 0.86) / 0.14)
    seen(room, clamp01((page - 0.86) / 0.14) * there * (1 - clamp01(fold / 0.12)))
    seen(tab, fold ? clamp01(clear(window) / clear(rest)) : 0)
    seen(deck.root, fold === 1 ? 1 : 0)
    deck.show()
    // The name on the tab would be cut in two by the header it comes out from under.
    strip.classList.toggle('is-clear', window.y >= barHeight())
    if (!mine) return
    if (fold) setEdges(window, rect.y)
    else lie(over && over.k > 0.15 ? over.to : under, shown, rect)
  }

  /** Lets the header lie on the film. The frames it knows are not always the one that is shown, only close to it. */
  function lie({ glows }: Look, now: Frame, rect: Rect) {
    let nearest = -1
    for (const i of glows.keys()) if (nearest < 0 || Math.abs(i - camera) < Math.abs(nearest - camera)) nearest = i
    const glow = glows.get(nearest)
    if (!glow) return
    const own = move.frames[nearest]
    const k = now.size / own.size
    // What is behind the button comes and goes, but the studio around the sheet takes over only once.
    const button: Ground = camera >= dark ? 'dark' : 'light'
    setOn(groundsOn(
      glow,
      (px) => own.x + ((px - rect.x) / rect.w - now.x) / k,
      (px) => own.y + ((px - rect.y) / rect.h - now.y) / k,
      button,
    ))
  }

  /** Room between the window and the words that belong to it, which stand below it or on either side. */
  const clear = ({ x, y, w, h }: Rect) =>
    Math.max(tab.offsetTop - y - h, tab.offsetLeft - x - w, x - tab.offsetLeft - tab.offsetWidth)

  /** The picture of the editor, without the strip with the tab above it. */
  const screenOf = ({ x, y, w, h, tab: { h: strip } }: Window) => ({ x, y: y + strip, w, h: h - strip })

  /**
   * Places the window and returns where it is. It starts where its picture lies exactly on the one that is painted,
   * with its edges far outside on every side. They come in by the same share of what they stick out, so all of them
   * can be seen at the same moment, and only then does the window go to its place.
   */
  function shrink(fold: number): Window {
    if (fold === 0 || fold === 1) {
      frame.style.transform = ''
      return rest
    }
    const full = pictureAt(end)
    const largest = full.w / home.w
    const s = largest ** (1 - fold)
    const along = (whole: number, own: number, place: number, from: number) => {
      const out = [-from, from + own * largest - whole]
      const left = whole - own * s
      return left * (left < 0 ? out[0] / (out[0] + out[1]) : place / (whole - own))
    }
    const x = along(size.w, rest.w, rest.x, full.x - (home.x - rest.x) * largest)
    const y = along(size.h, rest.h, rest.y, full.y - (home.y - rest.y) * largest)
    frame.style.transform = `translate(${x - rest.x}px, ${y - rest.y}px) scale(${s})`
    return { x, y, w: rest.w * s, h: rest.h * s, tab: { w: rest.tab.w * s, h: rest.tab.h * s } }
  }

  /** Hangs a sheet: the last picture of the move, photographed on that paper, and the frames before it dyed to match. */
  async function hang(id: string) {
    let next = plain
    if (id) {
      const image = await unpack(onSheet(wide.currentSrc, id)).catch(() => null)
      if (!image || signal.aborted || chosen() !== id) return
      const dye = drawable(plain.last) ? Dye.between(plain.last, image, move) : null
      next = { last: image, dye, glows: new Map([[end, glowOf(image)]]) }
    }
    if (next === look) return
    fall = { from: look, start: performance.now() }
    look = next
    wake()
  }

  /** Puts the visitor's screenshot on the phone, or the first one back. */
  async function wear(next: Shown | null) {
    if (next === own) return
    own = next
    const { appOf } = await import('../app')
    if (signal.aborted || next !== own) return
    app = appOf(own)
    film.worn = app?.worn() ?? null
    if (film.worn) film.worn.onChange = wake
    for (const el of media) el.remove()
    media = own && app ? mediaOf(own, places) : []
    deck.root.before(...media)
    lay()
    still?.animate({ opacity: [0, 1] }, { duration: ARRIVE, easing: 'ease-out' })
    wake()
  }

  /**
   * After a turn of the device a picture is still that of the old shape for as long as the new one takes. Browsers send
   * no event if that never arrives.
   */
  async function turned(image: HTMLImageElement) {
    const old = () => image.currentSrc && !image.currentSrc.includes(`/${shape()}-`)
    while (old() && !signal.aborted) await new Promise((next) => setTimeout(next, TURN))
  }

  /** The large pictures first, then the frames between them. A slow line then still shows both ends of the move. */
  async function load() {
    await Promise.all([hero, wide].map(turned))
    await hero.decode().catch(() => null)
    if (signal.aborted) return
    wide.loading = 'eager'
    const [first, back] = await Promise.all([
      unpack(hero.currentSrc).catch(() => null),
      wide.decode().then(() => unpack(wide.currentSrc)).catch(() => null),
    ])
    if (signal.aborted) return
    if (first) plain.glows.set(0, glowOf((film.first = first)))
    await breath()
    if (back) plain.glows.set(end, glowOf((plain.last = back)))
    wake()
    await breath()
    if (chosen()) await hang(chosen())
    if (!signal.aborted) await reel.load()
  }

  function reach({ target }: FocusEvent) {
    const el = target as HTMLElement
    if (!el.matches(':focus-visible')) return
    const [to, from, until] = paper.contains(el)
      ? [0, 0, 0.02]
      : room.contains(el)
        ? [REST.room, PULL, ROOM]
        : [REST.tab, FOLD, 1]
    if (goal < from || goal > until) scrollTo({ top: take.getBoundingClientRect().top + scrollY + to * travel() })
  }

  addEventListener('scroll', read, { passive: true, signal })
  take.addEventListener('focusin', reach, { signal })
  followPaper((id) => void hang(id), signal)
  whenWorn((next) => void wear(next), signal)
  const watch = new ResizeObserver(measure)
  watch.observe(stage)
  // The first call of an observer comes after the next frame, which would be drawn without a size.
  measure()
  void load()

  return () => {
    undo.abort()
    cancelAnimationFrame(request)
    watch.disconnect()
    reel.stop()
    look.dye?.dispose()
    still?.remove()
    for (const el of media) el.remove()
    canvas.hidden = true
    deck.root.hidden = true
    for (const el of [paper, act, room, tab, deck.root, frame]) {
      el.removeAttribute('style')
      el.classList.remove('is-away')
    }
    strip.classList.remove('is-clear')
    take.classList.remove('rolling')
    scene.classList.remove('near')
    setBar('wall')
  }
}
