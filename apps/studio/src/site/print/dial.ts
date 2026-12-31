import { el } from './dom'

const wrap = (v: number) => ((v % 360) + 360) % 360

const SIDES = ['in front', 'front right', 'right', 'behind right', 'behind', 'behind left', 'left', 'front left']
export const sideOf = (azimuth: number) => SIDES[Math.round(wrap(azimuth) / 45) % 8]

/** The set from above. The camera looks up from the bottom, and the lamp goes round the ring. */
const PLAN = `<svg viewBox="-50 -50 100 100" aria-hidden="true">
  <circle class="ring" r="39"/>
  <path class="subject" d="M-9 -3.5L6 3.5M-1 -13L13 -7"/>
  <path class="camera" d="M-4 33h8v7h-8zM-2 33l-2 -4h8l-2 4"/>
  <g class="lamp"><path class="beam" d="M-10 37L0 3L10 37"/><rect x="-11" y="36" width="22" height="7"/></g>
</svg>`

/** Pixels a finger may wander during a tap. */
const STILL = 10

/**
 * A slider that goes round. Degrees run from the camera to the right. It asks for a place with `onInput`, and stands there
 * once `set` says so. A finger turns it by the lamp or taps where the lamp should go. Anything else scrolls the page.
 */
export function createDial(options: { labelledBy: string; onInput: (azimuth: number) => void }) {
  const dial = el('div', {
    class: 'print-dial',
    role: 'slider',
    tabindex: 0,
    'aria-labelledby': options.labelledBy,
    'aria-valuemin': 0,
    'aria-valuemax': 359,
  })
  dial.innerHTML = PLAN
  const lamp = dial.querySelector<SVGGElement>('.lamp')!
  const grip = el('i', { class: 'print-grip' })
  dial.append(grip)
  let value = 0

  const set = (azimuth: number) => {
    value = Math.round(wrap(azimuth)) % 360
    lamp.setAttribute('transform', `rotate(${-value})`)
    grip.style.transform = `rotate(${-value}deg)`
    dial.setAttribute('aria-valuenow', String(value))
    dial.setAttribute('aria-valuetext', `${value} degrees, ${sideOf(value)}`)
  }
  const turn = (to: number) => options.onInput(Math.round(wrap(to)) % 360)

  const STEPS: Record<string, number> = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5, PageUp: 30, PageDown: -30 }
  dial.addEventListener('keydown', (e) => {
    if (e.key === 'Home') turn(0)
    else if (e.key === 'End') turn(180)
    else if (STEPS[e.key]) turn(value + STEPS[e.key] * (e.shiftKey ? 3 : 1))
    else return
    e.preventDefault()
  })
  const follow = (e: PointerEvent) => {
    const r = dial.getBoundingClientRect()
    turn((Math.atan2(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) * 180) / Math.PI)
  }
  let tap: { x: number; y: number } | null = null
  dial.addEventListener('pointerdown', (e) => {
    if (e.button) return
    tap = null
    if (e.pointerType === 'touch' && e.target !== grip) {
      tap = { x: e.clientX, y: e.clientY }
      return
    }
    dial.setPointerCapture(e.pointerId)
    if (e.pointerType !== 'touch') follow(e)
  })
  dial.addEventListener('pointermove', (e) => dial.hasPointerCapture(e.pointerId) && follow(e))
  dial.addEventListener('pointerup', (e) => {
    if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < STILL) follow(e)
    tap = null
  })
  dial.addEventListener('pointercancel', () => (tap = null))
  return { dial, set }
}
