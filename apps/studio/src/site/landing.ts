import { catchFiles } from './drop'
import { mountFirst } from './first'
import { keepPlace } from './place'
import { idle } from './print/dom'
import type { Shown } from './print/intake'
import type { Print } from './print/print'
import { whenWorn } from './print/wearing'
import { barHeight, type Ground, groundsOn, setAllOn, setBar, setOn, type Strip } from './reveal/bar'
import { type Glow, glowOf } from './reveal/glow'
import { chosen, rolls } from './reveal/paper'
import { startOpening } from './reveal/start'
import { clearOld, leavePictures, ownKind } from './remember'
import { runFilms } from './wall/films'

document.documentElement.classList.add('ready')
startOpening()
const films = runFilms()
keepPlace([...document.querySelectorAll<HTMLElement>('main > *')])

const site = `${import.meta.env.BASE_URL}site/`
const studio = `${import.meta.env.BASE_URL}editor/`
/** Milliseconds until a part of the page that could not be fetched is asked for again. */
const AGAIN = 5000

const opening = document.querySelector<HTMLElement>('#take')!
const yours = document.querySelector<HTMLElement>('#print')!
const end = document.querySelector<HTMLElement>('.end')!

/* ------------------------------------------------------------------------------- the visitor's screenshot */

let print: Promise<Print> | null = null
/** The live print. Whatever the visitor gives to the page goes through it, and `whenWorn` tells everybody else. */
const printing = () =>
  (print ??= import('./print/print')
    .then(({ mountPrint }) => mountPrint(yours, { plates: `${site}print/`, studio }))
    .catch((error) => {
      // The next file tries again. The line may have been down for a moment only.
      print = null
      throw error
    }))
const soon = () => void printing().catch(() => {})
const LOST = 'This part of the page could not be loaded. Reload the page and try again.'
const take = (file: File): Promise<string | null> =>
  printing().then(
    (print) => print.take(file),
    () => LOST,
  )
let own: Shown | null = null

/** There are phones at both ends of the page. They take a file while they are what the visitor looks at. */
const inOpening = () => opening.getBoundingClientRect().bottom > innerHeight / 2
const atEnd = () => end.getBoundingClientRect().top < innerHeight / 2
const receive = catchFiles(
  () => {
    if (inOpening()) return { el: opening, says: 'Drop it here to put it on the phone' }
    if (atEnd()) return { el: end, says: 'Drop it on the phone' }
    const { top, bottom } = yours.getBoundingClientRect()
    const near = top < innerHeight * 0.75 && bottom > innerHeight * 0.25
    const device = yours.classList.contains('is-wide') ? 'laptop' : 'phone'
    return { el: yours, says: near ? `Drop it on the ${device}` : 'Drop it here to see it on a device' }
  },
  async (file) => {
    const [first, last] = [inOpening(), atEnd()]
    const answer = await take(file)
    if (answer !== null || last || (first && own?.kind === 'phone')) return answer
    ;(await printing()).bring()
    return first ? 'That one is wide, so it went on a laptop' : null
  },
)
mountFirst({ take: receive, remove: () => void printing().then((print) => print.remove()), soon })

let doors: typeof import('./doors') | null = null
let carrying = false
/** Once something in the opening is the visitor's own, the doors to the studio have to know. */
async function ownDoors() {
  doors ??= await import('./doors')
  if (!own || carrying) return
  carrying = true
  doors.carry((await printing()).out)
}
rolls.addEventListener('change', () => void ownDoors().catch(() => {}))
if (chosen()) void ownDoors().catch(() => {})
whenWorn((next) => {
  own = next
  if (own) void ownDoors().catch(() => {})
})
const first = document.querySelector<HTMLImageElement>('.scene-picture .plate img')!
leavePictures(({ dataset }) => {
  if (dataset.picture !== undefined || !('scene' in dataset)) return dataset.picture
  return chosen() ? doors?.sceneNow() : first.currentSrc
})

if (ownKind()) soon()
when('#print', printing, () => {})
when('.end', () => import('./end'), ({ mountEnd }) => mountEnd(receive, follow))
when('.pictures .wall', () => import('./wall/look'), ({ lookCloser }) =>
  lookCloser(() => [...document.querySelectorAll<HTMLAnchorElement>('.piece')], films),
)
when('#move', () => import('./print/move'), ({ mountMove }, el) => mountMove(el, { plates: `${site}print/`, studio, take }))
// Without motion all formats hang next to each other.
if (document.documentElement.classList.contains('motion')) {
  when('#formats', () => import('./formats/formats'), ({ mountFormats }, el) => mountFormats(el, `${site}formats/`))
}
when('.devices', () => import('./devices'), ({ mountDevices }, el) => mountDevices(el))
when('.turn.run', () => import('./ask'), ({ mountChange }, el) => mountChange(el))
idle(() => void clearOld().catch(() => {}))

document.querySelector<HTMLButtonElement>('.copy')?.addEventListener('click', async ({ currentTarget }) => {
  const button = currentTarget as HTMLButtonElement
  const command = button.previousElementSibling!
  try {
    await navigator.clipboard.writeText(command.textContent)
    button.textContent = 'Copied'
    setTimeout(() => (button.textContent = 'Copy'), 2000)
  } catch {
    // Not every browser lets a page write to the clipboard. Then the command is at least selected.
    getSelection()!.selectAllChildren(command)
  }
})

/** Gets a part of the page going one screen before it is reached. Until then it is plain pictures and words. */
function when<T>(selector: string, load: () => Promise<T>, mount: (part: T, el: HTMLElement) => void) {
  const el = document.querySelector<HTMLElement>(selector)!
  const watch = new IntersectionObserver(
    (entries) => {
      // After a jump far down the page there may be two: not near yet, and near.
      if (!entries.some((entry) => entry.isIntersecting)) return
      watch.disconnect()
      load().then(
        (part) => mount(part, el),
        // The line is down. It tries again for as long as somebody is near.
        () => setTimeout(() => watch.observe(el), AGAIN),
      )
    },
    { rootMargin: '100%' },
  )
  watch.observe(el)
}

/** Outside the opening the header is a solid strip in the colour of whatever it lies on, and on yellow paper nothing. */
const bar = document.querySelector('.bar')!
const glows = new Map<string, Glow>()
function follow() {
  bar.classList.toggle('on-its-way', scrollY > innerHeight * 0.4)
  const line = barHeight() / 2
  // Looked for each time, because the opening gives its place to the three pictures in it when it becomes stills.
  const under = [...document.querySelectorAll<HTMLElement>('[data-bar]')].find((el) => {
    const { top, bottom } = el.getBoundingClientRect()
    return top <= line && bottom > line
  })
  // One long scroll can take the words of a picture out from behind the header, and the next section under it.
  for (const words of document.querySelectorAll<HTMLElement>('.goes-behind')) {
    if (!under?.contains(words)) words.style.removeProperty('--behind')
  }
  const { bar: back = 'wall', ground } = under?.dataset ?? {}
  if (back !== 'picture') setBar(back as Strip)
  // The opening looks after itself.
  else if (!ground) return
  // Words of two colours would be one too many on a paper that has an ink of its own.
  else if (under === end && document.body.dataset.end) setAllOn(ground as Ground, document.body.dataset.end)
  else if (!lieOn(under!.querySelector('.plate img')!)) setAllOn(ground as Ground)
  // Where there is no strip that the words of a picture could go behind, they end where one would.
  const words = under?.querySelector<HTMLElement>('.goes-behind')
  words?.style.setProperty('--behind', `${Math.max(0, barHeight() - words.getBoundingClientRect().top)}px`)
}
addEventListener('scroll', follow, { passive: true })
// Right after the browser has laid the page out for the first time, which this would otherwise make it do twice.
requestAnimationFrame(follow)

/** Reads what is behind every word of the header in a picture that covers its section. False until it is there. */
function lieOn(image: HTMLImageElement): boolean {
  const { complete, currentSrc, naturalWidth, naturalHeight } = image
  if (!complete || !naturalWidth) return false
  const glow = glows.get(currentSrc) ?? glowOf(image)
  glows.set(currentSrc, glow)
  const box = image.getBoundingClientRect()
  const scale = Math.max(box.width / naturalWidth, box.height / naturalHeight)
  const [w, h] = [naturalWidth * scale, naturalHeight * scale]
  const place = getComputedStyle(image).objectPosition.split(' ')
  const [x, y] = [box.width - w, box.height - h].map((free, i) => (place[i].endsWith('%') ? free / 100 : 1) * parseFloat(place[i]))
  setOn(groundsOn(glow, (px) => (px - box.left - x) / w, (px) => (px - box.top - y) / h))
  return true
}
