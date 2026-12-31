/**
 * Keeps the keyboard where it was when the thing under it goes away. Without
 * this the browser starts over at the top of the page after every removal.
 */

/** Lists whose rows can be removed. A row has `data-row` and `data-id`, and what adds to a list has `data-adds`. */
type List = 'device' | 'layer' | 'shot' | 'area' | 'media' | 'key' | 'music'

/** A closing menu has the focus until it is gone. This is how long to wait for one, in milliseconds. */
const PATIENCE = 600

let byKeys = false

/** Notes what somebody works with. Called once, when the editor opens. */
export function watchHands() {
  const keys = () => (byKeys = true)
  const pointer = () => (byKeys = false)
  window.addEventListener('keydown', keys, true)
  window.addEventListener('pointerdown', pointer, true)
  return () => {
    window.removeEventListener('keydown', keys, true)
    window.removeEventListener('pointerdown', pointer, true)
  }
}

const find = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)]
const rowsOf = (list: List) => find(`[data-row="${list}"]`)
const adder = (list: List) => find(`[data-adds="${list}"]`).find((el) => el.getClientRects().length)
/** What is left of a list to go to. */
const rest = (list: List) => rowsOf(list).at(-1) ?? adder(list)

/** Does something that may take the focus along, and then puts it on `next`. A mouse needs no place to come back to. */
export function keepPlace(change: () => void, next: () => HTMLElement | null | undefined) {
  const held = document.activeElement
  change()
  if (!byKeys || !held || held === document.body) return
  const until = performance.now() + PATIENCE
  const look = () => {
    if (document.querySelector('[role=menu]') && performance.now() < until) return void requestAnimationFrame(look)
    const now = document.activeElement
    if (!now || now === document.body) next()?.focus()
  }
  requestAnimationFrame(look)
}

/** Removes a row. The focus goes to the one that takes its place, else to the last one, else to what adds another. */
export function removeRow(list: List, id: string | null, remove: () => void) {
  const at = rowsOf(list).findIndex((row) => row.dataset.id === id)
  keepPlace(remove, () => rowsOf(list)[at] ?? rest(list))
}

/** Goes with the row of what is chosen after a change, such as a copy. A row that is chosen can be another button than before. */
export const followRow = (list: List, chosen: () => string | null, change: () => void) =>
  keepPlace(change, () => rowsOf(list).find((row) => row.dataset.id === chosen()))

/** For steps back and forth, which may take away what the keyboard is on. */
export function keepNear(change: () => void) {
  const { row, adds } = document.activeElement?.closest<HTMLElement>('[data-row], [data-adds]')?.dataset ?? {}
  const list = (row ?? adds) as List | undefined
  keepPlace(change, () => list && rest(list))
}

/** For what is not one of several rows. */
export const removeAll = (list: List, remove: () => void) => keepPlace(remove, () => rest(list))

/** Goes on to what adds to a list, before the last of it is gone. The first of several lists that has such a thing on show. */
export const goToAdder = (...lists: List[]) => lists.map(adder).find(Boolean)?.focus()
