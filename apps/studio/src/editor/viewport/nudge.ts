import { projector, shapeOf, shotFraming } from '@packshot/core'
import { type EditorState, currentLayer, currentShot, useEditor, valueAt } from '@/store/store'
import { announce } from '../announce'
import { degrees, percent, times } from '../controls'
import { layerTitle } from '../subject/edit'
import { moveFocus } from './focus'
import { cameraPaths, currentView, orbit, pan, zoomAt } from './navigate'
import { facing } from './in-words'

/** What the keys do on the picture. Each says how things are afterwards, for people who cannot see it. */

export const ARROWS: Record<string, [x: number, y: number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

/** The picture itself, which can have the focus. */
export const PICTURE = 'data-picture'

const s = () => useEditor.getState()

/**
 * Whether these keys are for the picture. Anywhere else they belong to what
 * has the focus: a camera that turns with an arrow key on some button turns
 * without anybody having asked for it.
 */
export function isForPicture(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  if (!el?.closest || el === document.body || el === document.documentElement) return true
  return el.hasAttribute(PICTURE) || el.matches('[data-row="layer"][aria-current]')
}

/** The name of the picture, with what the arrows do on it at the moment. */
export function pictureName(x: EditorState): string {
  const layer = currentLayer(x)
  const does = x.tool === 'focus' ? 'move the focus' : layer ? `move ${layerTitle(layer)}` : 'turn the camera'
  return `Picture. Arrows ${does}, plus and minus zoom, Shift with arrows goes further`
}

/** Moves the selected layer by a pixel of the final image, or turns the camera. With the focus tool out it moves the focus. */
export function nudge(e: KeyboardEvent) {
  const [x, y] = ARROWS[e.key]
  if (s().tool === 'focus') {
    const by = e.shiftKey ? 0.05 : 0.01
    return moveFocus(x * by, y * by)
  }
  if (currentLayer(s())) return nudgeLayer(x, y, e.shiftKey ? 10 : 1)
  const by = e.shiftKey ? 40 : 6
  const { yaw, pitch } = orbit(currentView(), x * by, y * by)
  if (x) s().setValue('camera.yaw', yaw)
  else s().setValue('camera.pitch', pitch)
  const now = currentView()
  announce(`${facing(now.yaw)}, height ${degrees(now.pitch)}`)
}

function nudgeLayer(x: number, y: number, by: number) {
  const layer = currentLayer(s())!
  const { width, height } = s().project.canvas
  const path = `layers.${layer.id}`
  const at = (f: string) => valueAt(s(), `${path}.${f}`) as number
  if (x) s().setValue(`${path}.x`, Number((at('x') + (x * by) / width).toFixed(5)))
  if (y) s().setValue(`${path}.y`, Number((at('y') + (y * by) / height).toFixed(5)))
  announce(`${layerTitle(layer)}, ${percent(at('x'))} across, ${percent(at('y'))} down`)
}

/** Slides the picture the way the arrow points. */
export function slide(e: KeyboardEvent) {
  const [x, y] = ARROWS[e.key]
  const { canvas } = s().project
  const by = e.shiftKey ? 0.1 : 0.01
  s().setValues(cameraPaths(pan(currentView(), x * by, y * by, shapeOf(canvas))), { merge: 'slide' })
  const shot = currentShot(s())
  const framing = shotFraming(shot, shapeOf(canvas))
  const middle = projector({ ...shot.camera, ...currentView() }, framing)(framing.anchor)
  announce(`Middle of the device ${percent((middle.x + 1) / 2)} across, ${percent((1 - middle.y) / 2)} down`)
}

const ZOOM_STEP = 1.1

export function zoomBy(steps: number) {
  const view = currentView()
  const { zoom } = zoomAt(view, view.zoom * ZOOM_STEP ** steps, 0, 0, shapeOf(s().project.canvas))
  s().setValue('camera.zoom', zoom)
  announce(`Zoom ${times(zoom!)}`)
}

export function rollBy(by: number) {
  const roll = Math.round((currentView().roll + by) * 10) / 10
  s().setValue('camera.roll', roll)
  announce(`Rolled ${degrees(roll)}`)
}
