import { type RefObject, useEffect } from 'react'
import { getEngine } from '@/store/engine'
import { currentShot, useEditor, whileUnderway } from '@/store/store'
import { TOUCH } from '@/ui'
import { focusAt } from './focus'
import { Gesture, stopGlide } from './gesture'
import { editText, layerAt } from './layer-box'
import { typeOnPicture } from './typing'
import { type Move, type View, cameraPaths, currentView, orbit, pan, zoomAt } from './navigate'
import { onTrackpadPinch } from './pinch'

/** Pixels a pointer may wander and still count as a click. */
const SLOP = 4
/** Time constant of the zoom glide in milliseconds. */
const GLIDE = 65
const rested = (degrees: number) => Math.round(degrees * 10) / 10

const isText = (id: string) => currentShot(useEditor.getState()).layers.some((l) => l.id === id && l.type === 'text')

/** Space pans while held and plays when tapped. Shared with the shortcuts. */
export const space = { held: false, used: false }

type Grip = 'orbit' | 'pan' | 'roll' | 'pinch'

/** Trackpads report fine, often diagonal steps. Wheels report whole notches of 120. */
function fromTrackpad(e: WheelEvent) {
  const { wheelDeltaY = 0 } = e as WheelEvent & { wheelDeltaY?: number }
  return e.deltaMode === 0 && (e.deltaX !== 0 || wheelDeltaY % 120 !== 0)
}

/**
 * What does something with a press by itself: the box of the selected layer, the outline of an opening, and buttons. A
 * button would never hear of its click otherwise, because that goes to whoever has caught the pointer.
 */
const OWN_PRESS = 'button, [data-layer-box], [data-opening]'

/** Camera, focus and selection by pointer, wheel and touch. */
export function useNavigation(hostRef: RefObject<HTMLElement | null>, frameRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const host = hostRef.current!
    const frame = frameRef.current!
    const pointers = new Map<number, { x: number; y: number }>()
    let grip: Grip | null = null
    let gesture: Gesture | null = null
    // Tracked here during a gesture: the store may lag by the events that share a frame.
    let view: View | null = null
    let origin = { x: 0, y: 0 }
    let axis: 'x' | 'y' | null = null
    let box = frame.getBoundingClientRect()

    const fraction = (e: { clientX: number; clientY: number }) => {
      const r = frame.getBoundingClientRect()
      return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height] as const
    }
    const aspect = () => box.width / box.height
    const live = () => (view ??= currentView())
    const move = (m: Move) => {
      gesture ??= new Gesture()
      view = { ...live(), ...m }
      gesture.set(cameraPaths(m))
    }
    const release = () => {
      // The hand stops anywhere. What it leaves behind are the steps the panel shows.
      if (gesture && view && grip === 'orbit') move({ yaw: rested(view.yaw), pitch: rested(view.pitch) })
      if (gesture && view && grip === 'roll') move({ roll: rested(view.roll) })
      gesture?.end()
      gesture = null
      view = null
      grip = null
      axis = null
      delete host.dataset.grip
    }

    /* ----------------------------------------------------------- pointer */

    const down = (e: PointerEvent) => {
      if (e.button > 2) return
      const { tool } = useEditor.getState()
      const panning = e.button !== 0 || space.held
      // While drawing focus areas, plain drags belong to the overlay.
      if (tool === 'areas' && !panning && e.pointerType !== 'touch') return
      if (!panning && (e.target as Element).closest(OWN_PRESS)) return
      stopGlide()
      settleZoom()
      ;(document.activeElement as HTMLElement | null)?.blur()
      if (space.held) space.used = true
      host.setPointerCapture(e.pointerId)
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      box = frame.getBoundingClientRect()
      if (pointers.size === 1) {
        origin = { x: e.clientX, y: e.clientY }
        grip = panning ? 'pan' : e.altKey ? 'roll' : 'orbit'
      } else grip = 'pinch'
    }

    const drag = (e: PointerEvent) => {
      const last = pointers.get(e.pointerId)
      if (!last || !grip) return
      const dx = e.clientX - last.x
      const dy = e.clientY - last.y
      if (!gesture && grip !== 'pinch' && Math.hypot(e.clientX - origin.x, e.clientY - origin.y) < SLOP) return
      const v = live()
      host.dataset.grip = grip
      if (grip === 'pinch') {
        const [a, b] = [...pointers.values()]
        const before = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) }
        last.x = e.clientX
        last.y = e.clientY
        const after = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) }
        const half = box.height / 2
        const slid = pan(v, (after.x - before.x) / box.height, (after.y - before.y) / box.height, aspect())
        const x = (after.x - box.left - box.width / 2) / half
        const y = -(after.y - box.top - half) / half
        move({ ...slid, ...zoomAt({ ...v, ...slid }, v.zoom * (after.d / Math.max(1, before.d)), x, y, aspect()) })
        return
      }
      last.x = e.clientX
      last.y = e.clientY
      if (grip === 'pan') move(pan(v, dx / box.height, dy / box.height, aspect()))
      else if (grip === 'roll') {
        const cx = box.left + box.width / 2
        const cy = box.top + box.height / 2
        const turn = Math.atan2(e.clientY - cy, e.clientX - cx) - Math.atan2(e.clientY - dy - cy, e.clientX - dx - cx)
        // The picture follows the hand, so the camera turns the other way. Wrapped to the short way round.
        const degrees = (Math.atan2(Math.sin(turn), Math.cos(turn)) * 180) / Math.PI
        move({ roll: Number((v.roll - degrees).toFixed(3)) })
      } else {
        if (e.shiftKey) axis ??= Math.abs(e.clientX - origin.x) > Math.abs(e.clientY - origin.y) ? 'x' : 'y'
        else axis = null
        move(orbit(v, axis === 'y' ? 0 : dx, axis === 'x' ? 0 : dy))
      }
    }

    const up = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return
      if (pointers.size) {
        // Lifting one finger of a pinch leaves the other sliding the picture.
        grip = 'pan'
        return
      }
      const clicked = !gesture && e.type === 'pointerup' && grip === 'orbit'
      release()
      if (clicked) click(e)
    }

    const click = (e: PointerEvent) => {
      const [x, y] = fraction(e)
      const s = useEditor.getState()
      if (s.tool === 'focus') {
        focusAt(x, y)
        return
      }
      const layer = layerAt(x, y, aspect())
      if (layer) {
        s.select({ layerId: layer })
        return
      }
      const hit = getEngine()?.pick(x, y)
      s.select(hit ? { deviceId: hit.deviceId, layerId: null } : { layerId: null })
    }

    const double = (e: MouseEvent) => {
      const { tool } = useEditor.getState()
      const [x, y] = fraction(e)
      if (tool === 'areas' || x < 0 || x > 1 || y < 0 || y > 1) return
      const layer = layerAt(x, y, aspect())
      if (layer && tool === 'orbit' && isText(layer) && !TOUCH.matches) typeOnPicture(layer, { x, y })
      else if (layer) editText(layer)
      else if (tool === 'orbit') focusAt(x, y)
    }

    /* ------------------------------------------------------------- wheel */

    let target = 0
    let cursor = { x: 0, y: 0 }
    let wheelAt = 0
    let trackpad = false
    let loop = 0
    let lastStep = 0
    let arrived = () => {}

    const settleZoom = () => {
      cancelAnimationFrame(loop)
      if (loop) release()
      loop = 0
      arrived()
    }
    const arrive = () => {
      const v = live()
      if (Math.abs(Math.log(target / v.zoom)) > 0.0008) move(zoomAt(v, target, cursor.x, cursor.y, aspect()))
      settleZoom()
    }
    /** Keeps the zoom going for a moment more, and returns the camera it has got to. */
    const keepGoing = () => {
      stopGlide()
      box = frame.getBoundingClientRect()
      wheelAt = performance.now()
      const v = live()
      if (!loop) {
        target = v.zoom
        lastStep = wheelAt
        loop = requestAnimationFrame(step)
        arrived = whileUnderway(arrive)
      }
      return v
    }
    const zoomBy = (v: View, ratio: number, at: { clientX: number; clientY: number }) => {
      cursor = {
        x: (at.clientX - box.left - box.width / 2) / (box.height / 2),
        y: -(at.clientY - box.top - box.height / 2) / (box.height / 2),
      }
      target = zoomAt(v, target * ratio, 0, 0, aspect()).zoom!
    }

    const step = (now: number) => {
      const v = live()
      const gap = Math.log(target / v.zoom)
      const k = 1 - Math.exp(-Math.min(64, now - lastStep) / GLIDE)
      lastStep = now
      const moving = Math.abs(gap) > 0.0008
      if (moving) move(zoomAt(v, v.zoom * Math.exp(gap * k), cursor.x, cursor.y, aspect()))
      if (moving || now - wheelAt < 180) loop = requestAnimationFrame(step)
      else settleZoom()
    }

    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      if (pointers.size) return
      // A streak keeps the device it started with: single events can be ambiguous.
      if (performance.now() - wheelAt > 250) trackpad = fromTrackpad(e)
      const v = keepGoing()
      if (!e.ctrlKey && !e.metaKey && (trackpad || e.shiftKey)) {
        move(pan(v, -e.deltaX / box.height, -e.deltaY / box.height, aspect()))
        return
      }
      const lines = e.deltaMode === 1 ? 16 : 1
      // Browsers report a trackpad pinch as a wheel with Ctrl held, in much finer steps.
      const speed = e.ctrlKey && Math.abs(e.deltaY) < 50 ? 0.01 : 0.0016
      zoomBy(v, Math.exp(-e.deltaY * lines * speed), e)
    }

    const menu = (e: Event) => e.preventDefault()
    host.addEventListener('pointerdown', down)
    host.addEventListener('pointermove', drag)
    host.addEventListener('pointerup', up)
    host.addEventListener('pointercancel', up)
    host.addEventListener('dblclick', double)
    host.addEventListener('wheel', wheel, { passive: false })
    host.addEventListener('contextmenu', menu)
    const pinched = onTrackpadPinch(host, (ratio, at) => {
      if (!pointers.size) zoomBy(keepGoing(), ratio, at)
    })
    return () => {
      settleZoom()
      release()
      host.removeEventListener('pointerdown', down)
      host.removeEventListener('pointermove', drag)
      host.removeEventListener('pointerup', up)
      host.removeEventListener('pointercancel', up)
      host.removeEventListener('dblclick', double)
      host.removeEventListener('wheel', wheel)
      host.removeEventListener('contextmenu', menu)
      pinched()
    }
  }, [hostRef, frameRef])
}
