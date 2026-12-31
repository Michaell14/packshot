import { leavePictures, ownKind } from './remember'
import { runFilms } from './wall/films'
import { lookCloser } from './wall/look'
import { byTaste, heightsOf, styleOf } from './wall/views'

const kinds = [...document.querySelectorAll<HTMLInputElement>('.filter input')]
const names = kinds.map((k) => k.value)
const pieces = [...document.querySelectorAll<HTMLAnchorElement>('.piece')]
const collections = [...document.querySelectorAll<HTMLElement>('.collection')]
const homes = new Map(pieces.map((p) => [p, { wall: p.parentElement!, style: p.getAttribute('style')! }]))
const found = document.querySelector<HTMLElement>('.found')!
const foundWall = found.querySelector<HTMLElement>('.wall')!

/** What hangs at the moment, in the order it hangs in. */
const hanging = () => [...document.querySelectorAll<HTMLAnchorElement>(found.hidden ? '.collection .piece' : '.found .piece')]

/** One kind of device hangs together on a wall of its own, composed anew. Everything goes back to its collection. */
function show(kind: string) {
  const all = kind === 'all'
  for (const section of collections) section.hidden = !all
  found.hidden = all
  for (const [piece, { wall, style }] of homes) {
    piece.setAttribute('style', style)
    wall.append(piece)
  }
  if (all) return
  const chosen = pieces.filter((p) => p.dataset.kind === kind)
  const ratios = new Map(chosen.map((p) => [p.dataset.id!, Number(p.dataset.ratio)]))
  const hangs = byTaste([...ratios.keys()], (id) => ratios.get(id)!, () => kind === 'multi')
  for (const [name, value] of heightsOf(hangs)) foundWall.style.setProperty(name, value)
  for (const piece of chosen) for (const [name, value] of styleOf(hangs, piece.dataset.id!)) piece.style.setProperty(name, value)
  foundWall.append(...chosen)
  const name = kinds.find((k) => k.value === kind)!.nextElementSibling!.textContent
  found.querySelector('h2')!.textContent = `${chosen.length} ${chosen.length > 1 ? 'pictures' : 'picture'} of ${name.toLowerCase()}`
}

/** The choice is part of the address, so a link to the laptops stays a link to the laptops. */
function read() {
  const wanted = new URLSearchParams(location.search).get('show') ?? 'all'
  const kind = names.includes(wanted) ? wanted : 'all'
  for (const input of kinds) input.checked = input.value === kind
  show(kind)
}

/** Where the visitor was among all pictures, before they looked at one kind. */
let place = 0

for (const input of kinds) {
  input.addEventListener('change', () => {
    if (found.hidden) place = scrollY
    history.replaceState(null, '', input.value === 'all' ? location.pathname : `?show=${input.value}`)
    const change = () => {
      show(input.value)
      scrollTo({ top: input.value === 'all' ? place : 0, behavior: 'instant' })
    }
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    if (still || !document.startViewTransition) change()
    // The next choice ends a change that is still under way, which is no fault.
    else document.startViewTransition(change).ready.catch(() => {})
  })
}
if (location.search) read()
lookCloser(hanging, runFilms({ byHand: true }))
leavePictures()
if (ownKind()) {
  const door = document.querySelector<HTMLAnchorElement>('.bar .button')!
  void import('./wall/door').then(({ carryOwn }) => carryOwn(door)).catch(() => {})
}
