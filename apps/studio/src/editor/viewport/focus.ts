import type { Vec3 } from '@packshot/core'
import { getEngine } from '@/store/engine'
import { currentShot, useEditor, valueAt } from '@/store/store'
import { announce } from '../announce'
import { percent } from '../controls'
import { Gesture, travel } from './gesture'

const PULL = 320
/** The lens on its way. */
let pull: ReturnType<typeof travel> | null = null
const round = (v: number) => Number(v.toFixed(5))

/** Where the lens is focused, in canvas fractions. Null when it is not on a spot. */
export function focusSpot(): { x: number; y: number } | null {
  const s = useEditor.getState()
  const { focus, devices } = currentShot(s)
  if (!focus.enabled) return null
  const at = (path: string) => valueAt(s, `focus.${path}`) as number
  if (focus.mode === 'radial' || focus.mode === 'tilt') return { x: at('centerX'), y: at('centerY') }
  const device = focus.target === 'point' && devices.find((d) => d.id === focus.deviceId)
  const engine = getEngine()
  if (!device || !engine) return null
  const point = engine.worldPoint(device.id, [0, 1, 2].map((i) => at(`point.${i}`)) as Vec3)
  return point && engine.project2d(point)
}

/** The fields that focus on what is at a point of the frame, or null where there is nothing. */
function fieldsAt(x: number, y: number) {
  const mode = valueAt(useEditor.getState(), 'focus.mode')
  if (mode === 'radial' || mode === 'tilt')
    return { hit: null, fields: { 'focus.enabled': true, 'focus.centerX': round(x), 'focus.centerY': round(y) } }
  const hit = getEngine()?.pick(x, y)
  if (!hit) return null
  const point = Object.fromEntries(hit.local.map((v, i) => [`focus.point.${i}`, round(v)]))
  return { hit, fields: { 'focus.enabled': true, 'focus.target': 'point', 'focus.deviceId': hit.deviceId, ...point } }
}

/** Moves the focus over the picture by fractions of the frame, as far as there is something to focus on. */
export function moveFocus(dx: number, dy: number) {
  const { x, y } = focusSpot() ?? { x: 0.5, y: 0.5 }
  const [u, v] = [x + dx, y + dy].map((k) => Math.min(1, Math.max(0, k)))
  const found = fieldsAt(u, v)
  if (!found) return announce('Nothing to focus on there')
  useEditor.getState().setValues(found.fields, { merge: 'move-focus' })
  announce(`Focus ${percent(u)} across, ${percent(v)} down`)
}

/**
 * Focuses the lens on whatever is at a point of the frame, given in canvas
 * fractions, and keeps it there. The lens travels to its new distance the way
 * a focus ring would.
 */
export function focusAt(x: number, y: number): boolean {
  pull?.arrive()
  const engine = getEngine()
  const s = useEditor.getState()
  const found = fieldsAt(x, y)
  const framing = engine?.framing()
  if (!found) return false
  const { hit, fields: settle } = found
  const to = engine && hit && framing ? (engine.project2d(hit.point)?.depth ?? 0) / framing.radius : 0
  // Animated focus belongs to its keyframes, so only a still lens gets the travel.
  const animated = s.autoKey || Object.keys(currentShot(s).tracks).some((p) => p.startsWith('focus.'))
  if (!framing || animated || to <= 0) {
    const gesture = new Gesture()
    gesture.set(settle)
    gesture.end()
    return true
  }
  const from = framing.focusDistance
  const at = (k: number) => {
    const eased = k * k * (3 - 2 * k)
    return { 'focus.enabled': true, 'focus.target': 'distance', 'focus.distance': from + (to - from) * eased }
  }
  pull = travel(PULL, at, { ...settle, 'focus.distance': round(to) })
  return true
}
