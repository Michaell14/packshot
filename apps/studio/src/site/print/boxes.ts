import { el } from './dom'
import type { Box } from './film'
import { clamp } from './optics'

/** Areas on the flat screenshot: drawn, moved, resized, put in order and deleted, by hand or by key. */

export const MOST = 4
const LEAST = 0.045
/** Pixels a pointer may wander during a click. Fingers wander more. */
const STILL = 6
const STILL_TOUCH = 12
/** Milliseconds without a key after which an area counts as placed. */
const PAUSE = 700

type Corner = 'nw' | 'ne' | 'sw' | 'se'
const CORNERS: Corner[] = ['nw', 'ne', 'sw', 'se']

export interface BoxChange {
  boxes: Box[]
  /** The one that is selected. */
  index: number
  /** False while the hand is still moving. */
  done: boolean
}

/** Where an area goes on a picture that nobody knows. */
const ANYWHERE: readonly Box[] = [
  { x: 0.05, y: 0.08, w: 0.32, h: 0.26 },
  { x: 0.55, y: 0.2, w: 0.32, h: 0.26 },
  { x: 0.12, y: 0.6, w: 0.32, h: 0.26 },
  { x: 0.6, y: 0.66, w: 0.32, h: 0.26 },
]

interface Options {
  /** Id of the text that explains the keys. */
  keys: string
  onChange: (change: BoxChange) => void
  onSelect: (index: number) => void
  onFull: () => void
}

const percent = (v: number) => `${Math.round(v * 100)}%`
const holds = (b: Box, x: number, y: number) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h
const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))

/** Keeps a box on the screenshot and large enough to be a picture. */
function tidy({ x, y, w, h }: Box): Box {
  const size = { w: clamp(w, LEAST, 1), h: clamp(h, LEAST, 1) }
  return { x: clamp(x, 0, 1 - size.w), y: clamp(y, 0, 1 - size.h), ...size }
}
const between = (ax: number, ay: number, bx: number, by: number): Box => {
  const [l, t, r, b] = [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)].map((v) => clamp(v, 0, 1))
  return { x: l, y: t, w: r - l, h: b - t }
}

export function createBoxes(sheet: HTMLElement, { keys, onChange, onSelect, onFull }: Options) {
  const list = el('ol', { class: 'move-boxes', 'aria-label': 'Focus areas, in the order the camera visits them' })
  let boxes: Box[] = []
  /** Places worth marking. A tap picks the one under the finger. */
  let parts: readonly Box[] = []
  let selected = -1

  /* ------------------------------------------------------------------- drawing */

  function item(index: number) {
    const box = el('div', {
      class: 'move-box',
      role: 'group',
      tabindex: 0,
      'aria-roledescription': 'area',
      'aria-describedby': keys,
      focus: () => select([...list.children].indexOf(box.parentElement!)),
      keydown: (e: KeyboardEvent) => press(e),
    })
    box.append(el('b', {}, String(index + 1)), ...CORNERS.map((c) => el('i', { class: 'move-grip', 'data-corner': c })))
    return el('li', {}, box)
  }

  function render() {
    while (list.children.length > boxes.length) list.lastElementChild!.remove()
    while (list.children.length < boxes.length) list.append(item(list.children.length))
    boxes.forEach(({ x, y, w, h }, i) => {
      const li = list.children[i] as HTMLElement
      const box = li.firstElementChild!
      li.style.cssText = `left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%`
      box.classList.toggle('is-selected', i === selected)
      box.classList.toggle('is-high', y < 0.06)
      const place = `${percent(x)} from the left, ${percent(y)} from the top, ${percent(w)} wide, ${percent(h)} high`
      box.setAttribute('aria-label', `Area ${i + 1} of ${boxes.length}, ${place}`)
    })
  }

  function select(index: number) {
    if (selected === index) return
    selected = index
    render()
    onSelect(index)
  }
  let settle = 0
  function commit(done: boolean) {
    clearTimeout(settle)
    render()
    onChange({ boxes, index: selected, done })
  }
  const replace = (index: number, box: Box, done: boolean) => {
    boxes = boxes.with(index, box)
    commit(done)
  }
  const focus = (index: number) => (list.children[index]?.firstElementChild as HTMLElement | undefined)?.focus({ preventScroll: true })

  /* ------------------------------------------------------------------- actions */

  function add(box: Box, done = true) {
    if (boxes.length >= MOST) {
      onFull()
      return false
    }
    boxes = [...boxes, box]
    selected = boxes.length - 1
    commit(done)
    onSelect(selected)
    return true
  }
  /** Adds a part that has no area yet. */
  function suggest() {
    const taken = (p: Box) => Math.max(0, ...boxes.map((b) => overlap(b, p) / (p.w * p.h)))
    const places = parts.length ? parts : ANYWHERE
    if (add(places.toSorted((a, b) => taken(a) - taken(b))[0])) focus(selected)
  }
  function remove(index = selected) {
    if (!boxes[index]) return
    boxes = boxes.toSpliced(index, 1)
    selected = Math.min(index, boxes.length - 1)
    commit(true)
    onSelect(selected)
    if (selected >= 0) focus(selected)
    else sheet.focus({ preventScroll: true })
  }
  /** Gives the selected area another turn. */
  function reorder(to: number) {
    if (!boxes[selected] || !boxes[to] || to === selected) return
    const box = boxes[selected]
    boxes = boxes.toSpliced(selected, 1).toSpliced(to, 0, box)
    selected = to
    commit(true)
    onSelect(selected)
  }

  function press(e: KeyboardEvent) {
    const box = boxes[selected]
    if (!box || e.ctrlKey || e.metaKey) return
    // The same keys as on an area in the editor.
    const step = e.shiftKey ? 0.05 : 0.01
    const [dx, dy] = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key] ?? [0, 0]
    if (dx || dy) {
      const moved = { ...box, x: box.x + dx, y: box.y + dy }
      const sized = { ...box, w: Math.min(box.w + dx, 1 - box.x), h: Math.min(box.h + dy, 1 - box.y) }
      replace(selected, tidy(e.altKey ? sized : moved), false)
      // The film should not start over at every press.
      settle = window.setTimeout(() => commit(true), PAUSE)
    } else if (e.key === 'Delete' || e.key === 'Backspace') remove()
    else if (/^[1-4]$/.test(e.key)) {
      reorder(Number(e.key) - 1)
      focus(selected)
    } else return
    e.preventDefault()
  }

  /* ------------------------------------------------------------------- pointer */

  type Grab = { id: number; x: number; y: number; moved: boolean; before: { boxes: Box[]; selected: number } } & (
    | { kind: 'draw' }
    | { kind: 'move'; index: number; from: Box }
    | { kind: 'size'; index: number; from: Box; corner: Corner }
  )
  let grab: Grab | null = null

  const place = (e: PointerEvent) => {
    const r = sheet.getBoundingClientRect()
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
  }

  sheet.addEventListener('pointerdown', (e) => {
    if (e.button || !e.isPrimary) return
    const target = e.target as Element
    const index = [...list.children].findIndex((li) => li.contains(target))
    const at = { id: e.pointerId, ...place(e), moved: false, before: { boxes, selected } }
    if (index < 0) grab = { ...at, kind: 'draw' }
    else {
      const corner = (target as HTMLElement).dataset?.corner as Corner | undefined
      select(index)
      grab = corner ? { ...at, kind: 'size', index, from: boxes[index], corner } : { ...at, kind: 'move', index, from: boxes[index] }
    }
  })
  sheet.addEventListener('pointermove', (e) => {
    if (grab?.id !== e.pointerId) return
    const { x, y } = place(e)
    const [dx, dy] = [x - grab.x, y - grab.y]
    if (!grab.moved) {
      const [across, down] = [Math.abs(dx * sheet.clientWidth), Math.abs(dy * sheet.clientHeight)]
      const touch = e.pointerType === 'touch'
      if (Math.hypot(across, down) < (touch ? STILL_TOUCH : STILL)) return
      // Up and down belongs to the page, which will take the finger from here.
      if (touch && grab.kind === 'draw' && down > across) return
      grab.moved = true
      if (grab.kind === 'draw' && !add(between(grab.x, grab.y, x, y), false)) {
        grab = null
        return
      }
      sheet.setPointerCapture(e.pointerId)
    }
    if (grab.kind === 'draw') return replace(selected, between(grab.x, grab.y, x, y), false)
    const { from, index } = grab
    if (grab.kind === 'move') return replace(index, tidy({ ...from, x: from.x + dx, y: from.y + dy }), false)
    const [w, n] = [grab.corner.includes('w'), grab.corner.includes('n')]
    const [left, top] = [from.x + (w ? dx : 0), from.y + (n ? dy : 0)]
    const [right, bottom] = [from.x + from.w + (w ? 0 : dx), from.y + from.h + (n ? 0 : dy)]
    replace(index, between(left, top, right, bottom), false)
  })
  const letGo = (e: PointerEvent) => {
    if (grab?.id !== e.pointerId) return
    const { kind, moved, x, y, before } = grab
    grab = null
    if (moved && e.type === 'pointercancel') {
      boxes = before.boxes
      selected = before.selected
      commit(true)
    } else if (moved) {
      replace(selected, tidy(boxes[selected]), true)
      focus(selected)
    } else if (kind === 'draw' && e.type === 'pointerup') {
      const under = parts.filter((p) => holds(p, x, y)).sort((a, b) => a.w * a.h - b.w * b.h)[0]
      if (add(under ?? tidy({ x: x - 0.12, y: y - 0.1, w: 0.24, h: 0.2 }))) focus(selected)
    }
  }
  sheet.addEventListener('pointerup', letGo)
  sheet.addEventListener('pointercancel', letGo)

  return {
    list,
    add: suggest,
    remove,
    reorder: (by: number) => reorder(selected + by),
    stop: () => clearTimeout(settle),
    /** Shows these areas, on a picture with these parts if anybody knows them. */
    set(next: readonly Box[], known: readonly Box[]) {
      clearTimeout(settle)
      boxes = [...next]
      parts = known
      selected = -1
      render()
    },
  }
}
