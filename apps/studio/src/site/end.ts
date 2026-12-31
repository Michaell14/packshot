import { appOf } from './app'
import { picker } from './drop'
import type { Shown } from './print/intake'
import { COVER, type Fit, overlay, PANELS, screenPicture } from './print/screen'
import { whenWorn } from './print/wearing'
import { known, moveNow } from './reveal/known'
import { chosen, onSheet, rolls } from './reveal/paper'
import { outlineOf, panelOf, rimOf } from './reveal/phone'
import { cover, onPage, type Point, type Rect } from './reveal/view'
import { swap } from './swap'

/** The last picture: the phone of the opening on the paper the visitor has chosen, waiting for a screenshot. */

const section = document.querySelector<HTMLElement>('.end')!
const plate = section.querySelector<HTMLElement>('.plate')!
const picture = plate.querySelector('img')!
const line = section.querySelector<HTMLElement>('.end-own')!
const touch = matchMedia('(pointer: coarse)').matches

/** Millimetres between the metal and the line around it. */
const AROUND = 1.2

let own: Shown | null = null
/** The words lie on the blank screen of the picture. */
const CLEAR: Fit = { ...COVER, background: 'transparent' }

/** What is on the screen: the visitor's app, or the words that ask for it. */
let shown: HTMLCanvasElement | null = null
let words: HTMLCanvasElement | null = null

/** The phone as a button. The glass answers to a mouse and to a file, the line around it is for the keyboard. */
const phone = document.createElement('button')
phone.type = 'button'
phone.className = 'end-phone'
phone.innerHTML = '<svg aria-hidden="true"><polygon class="glass" /><polygon class="line" /></svg>'

const draw = (part: string, points: Point[], { x, y }: Rect) =>
  phone.querySelector(part)!.setAttribute('points', points.map(([px, py]) => `${(px - x).toFixed(1)},${(py - y).toFixed(1)}`).join(' '))

/** The picture has the camera of the first one, so what is known of that holds here. */
function place() {
  shown?.remove()
  shown = null
  const { ratio, frames, track } = moveNow()!
  const [{ body }] = frames
  const full = cover(ratio, plate.clientWidth, plate.clientHeight, 0)
  const outline = onPage(outlineOf(track, AROUND), full)
  const [xs, ys] = [0, 1].map((i) => outline.map((p) => p[i]))
  const [x, y] = [Math.min(...xs), Math.min(...ys)]
  const box = { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
  Object.assign(phone.style, { left: `${x}px`, top: `${plate.offsetTop + y}px`, width: `${box.w}px`, height: `${box.h}px` })
  const phoneEdge = onPage(outlineOf(track, 0), full).map((p) => p.map((v) => `${v.toFixed(1)}px`).join(' '))
  plate.style.setProperty('--phone', [...phoneEdge, phoneEdge[0]].join())
  draw('.line', outline, box)
  draw('.glass', onPage(rimOf(body), full), box)
  const app = appOf(own)
  if (app) shown = app.on(body, full)
  else if (words) shown = overlay(screenPicture(words, words.width, words.height, PANELS.phone, CLEAR), onPage(panelOf(body), full))
  // On a slow line they would hang in the air without the phone.
  if (shown && picture.complete && picture.naturalWidth) plate.append(shown)
}

/** The blank screen asks for a screenshot itself, in the letters of the page. */
async function ask() {
  // A phone shows them at a third of their size, which is too little for a small line.
  const [lines, how] = touch
    ? [['Tap to put', 'your screenshot', 'here'], '']
    : [['Drop a', 'screenshot'], 'or click to choose one']
  const canvas = Object.assign(document.createElement('canvas'), { width: 1206, height: 2622 })
  const c = canvas.getContext('2d')!
  const [large, small] = ['440 150px "Special Gothic"', '430 76px "Special Gothic"']
  await Promise.all([large, small].map((font) => document.fonts.load(font)))
  c.fillStyle = '#171b45'
  c.font = large
  c.letterSpacing = '-0.026em'
  lines.forEach((text, i) => c.fillText(text, 96, 1250 + 150 * i))
  c.font = small
  c.letterSpacing = '0px'
  c.fillText(how, 96, 1530)
  words = canvas
  place()
}

function say(next: Shown | null) {
  own = next?.kind === 'phone' ? next : null
  phone.classList.toggle('is-own', !!own)
  phone.ariaLabel = own ? 'Put another screenshot on the phone' : 'Put your screenshot on the phone'
  line.textContent = own ? `The studio opens with it. ${touch ? 'Tap' : 'Click'} the phone to change it.` : ''
  if (next && !own) {
    const link = document.createElement('a')
    link.href = '#print'
    link.textContent = 'on a laptop'
    line.replaceChildren('That one is wide, so it went ', link, '.')
  }
  place()
}

/** The papers that ask for white words, as `own.css` has them. */
const STRONG = ['vermilion', 'cobalt', 'sage']

/** On another paper the words, the footer and the header have another colour, so they only change with the picture. */
async function hang(lookAgain: () => void) {
  const id = chosen()
  const up = await swap(plate, (file) => onSheet(file, id), () => id === chosen())
  if (!up) return
  document.body.dataset.end = id
  section.dataset.ground = STRONG.includes(id) ? 'dark' : 'light'
  lookAgain()
}

/**
 * Makes the phone take a file. `take` puts it on every screen of the page. `lookAgain` tells the header that it lies on
 * something else.
 */
export function mountEnd(take: (file: File) => void, lookAgain: () => void) {
  rolls.addEventListener('change', () => void hang(lookAgain))
  if (chosen()) void hang(lookAgain)
  if (!known) return
  phone.addEventListener('click', picker(take))
  section.append(phone)
  whenWorn(say)
  void ask()
  picture.addEventListener('load', place)
  new ResizeObserver(place).observe(section)
}
