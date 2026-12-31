import { breath } from '../breath'
import type { Shown } from '../print/intake'
import { whenWorn } from '../print/wearing'
import { swap } from '../swap'
import { inside, type Places } from './deck'
import { known, moveNow } from './known'
import { mediaOf } from './media'
import { chosen, followPaper, onSheet, type Shape, shape, wide } from './paper'
import { cover, type Rect } from './view'

const take = document.querySelector<HTMLElement>('#take')!

/** No room for scenes that fill the window. The first script in the page and the end of `landing.css` have the same. */
const small = matchMedia('(max-height: 319px), (max-width: 559px) and (max-height: 449px)')

/** The camera move, or three stills for everyone the first script in the page decided on. */
export async function startOpening() {
  const { classList } = document.documentElement
  if (!known) classList.remove('motion')
  if (!known || !classList.contains('motion')) return startStills()
  const { open } = await import('./opening')
  await breath()
  const { places } = known
  let close = () => {}
  const start = () => {
    close()
    close = open(moveNow()!, `${import.meta.env.BASE_URL}site/pull/${shape()}`, places[shape()])
  }
  wide.addEventListener('change', start)
  start()
  // Somebody has enlarged the page.
  const settle = () => {
    wide.removeEventListener('change', start)
    close()
    classList.remove('motion')
    startStills()
  }
  small.addEventListener('change', settle, { once: true })
}

function startStills() {
  const find = (selector: string) => take.querySelector<HTMLElement>(selector)!
  for (const [scene, words, ground] of [['.scene-picture', '.words', 'light'], ['.scene-room', '.room-words', 'dark']]) {
    const el = find(scene)
    Object.assign(el.dataset, { bar: 'picture', ground })
    el.querySelector(words)!.classList.add('goes-behind')
  }
  delete take.dataset.bar
  const room = find('.scene-room picture')
  const hang = (id: string) => void swap(room, (file) => onSheet(file, id), () => id === chosen())
  followPaper(hang)
  if (chosen()) hang(chosen())
  if (known) wearOnStills(known.places, [find('.scene-picture .plate'), room, find('.screen')])
}

/** The visitor's app on the first picture, on the last, and on the last once more where the editor shows it. */
function wearOnStills(places: Record<Shape, Places>, [first, last, screen]: HTMLElement[]) {
  let own: Shown | null = null
  let shown: HTMLElement[] = []
  async function lay() {
    const { appOf } = await import('../app')
    for (const el of shown) el.remove()
    shown = []
    const app = appOf(own)
    if (!own || !app) return
    const { ratio, frames } = moveNow()!
    const now = places[shape()]
    const all = ({ clientWidth: w, clientHeight: h }: HTMLElement): Rect => ({ x: 0, y: 0, w, h })
    const covered = (el: HTMLElement, along: number) => cover(ratio, el.clientWidth, el.clientHeight, along)
    const pictures: [HTMLElement, number, Rect][] = [
      [first, 0, covered(first, 0)],
      [last, frames.length - 1, covered(last, 1)],
      [screen, frames.length - 1, inside(now.picture, all(screen))],
    ]
    shown = pictures.map(([el, i, full]) => el.appendChild<HTMLElement>(app.on(frames[i].body, full)))
    const media = mediaOf(own, now)
    screen.append(...media)
    shown.push(...media)
  }
  whenWorn((next) => {
    if (next === own) return
    own = next
    void lay()
  })
  new ResizeObserver(() => own && void lay()).observe(take)
}
