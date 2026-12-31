import { deviceInfo } from '@packshot/core'
import { useEffect, useState } from 'react'
import { getEngine } from '@/store/engine'
import { currentDevice, currentShot, useEditor } from '@/store/store'
import s from './intake.module.css'
import { free, here, holdsOwn, takeAddress, takeFiles } from './place'

interface Target {
  label: string
  /** The screen that will take the file. */
  outline?: Outline
}

interface Outline {
  canvas: DOMRect
  /** Corners of the screen relative to the canvas, for an SVG polygon. */
  points: string
}

/** A tile of the strip of shots under the pointer: the id of its shot, or "new" for the one that adds. */
const tileAt = (e: DragEvent) => (e.target as Element | null)?.closest?.<HTMLElement>('[data-drop-shot]') ?? null

const canvasBox = () => getEngine()?.renderer.domElement.getBoundingClientRect()

/**
 * The device of the shot on screen under the pointer, if the pointer is over the
 * canvas and one is there. While the engine draws the small picture of another
 * shot it answers for that one, whose devices are nowhere to be seen.
 */
function deviceAt(x: number, y: number): string | undefined {
  const engine = getEngine()
  const box = canvasBox()
  if (!engine || !box) return undefined
  const u = (x - box.left) / box.width
  const v = (y - box.top) / box.height
  if (u < 0 || u > 1 || v < 0 || v > 1) return undefined
  const id = engine.pick(u, v)?.deviceId
  return currentShot(useEditor.getState()).devices.some((d) => d.id === id) ? id : undefined
}

function outlineOf(deviceId: string): Outline | undefined {
  const engine = getEngine()
  const canvas = canvasBox()
  if (!engine || engine.busy || !canvas) return undefined
  const corners = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ].map(([u, v]) => {
    const region = engine.region(deviceId, u, v, 0, 0)
    const p = region && engine.project2d(region.center)
    return p && p.depth > 0 ? `${p.x * canvas.width},${p.y * canvas.height}` : ''
  })
  return corners.every(Boolean) ? { canvas, points: corners.join(' ') } : undefined
}

function outlineTile(tile: HTMLElement): Outline {
  const canvas = tile.getBoundingClientRect()
  const { width: w, height: h } = canvas
  return { canvas, points: `0,0 ${w},0 ${w},${h} 0,${h}` }
}

function describe(items: DataTransferItem[], deviceId: string | undefined, tile: HTMLElement | null): Target {
  const files = items.filter((i) => i.kind === 'file')
  const state = useEditor.getState()
  if (tile) {
    const { dropShot } = tile.dataset
    const name = state.project.shots.find((x) => x.id === dropShot)?.name
    const more = files.length > 1 ? ` ${files.length} new shots` : ' a new shot'
    return { label: name ? `Show in ${name}` : `Add as${more}`, outline: outlineTile(tile) }
  }
  const shot = currentShot(state)
  if (files.length && files.every((i) => i.type.startsWith('audio/'))) return { label: 'Use as soundtrack' }
  if (files.length && files.every((i) => i.type.startsWith('font/'))) return { label: 'Use for texts' }
  const open = shot.devices.filter((d) => !holdsOwn(d))
  if (files.length > 1 && !open.length) return { label: `Add ${files.length} new shots after this one` }
  if (files.length > 1) {
    const first = open.find((d) => d.id === deviceId)
    return {
      label: `Add ${files.length} files, starting ${first ? 'here' : 'with the first device'}`,
      outline: first && outlineOf(first.id),
    }
  }
  const device = shot.devices.find((d) => d.id === deviceId) ?? currentDevice(state)
  if (!device) return { label: 'Add to a new device' }
  // Its size is a secret until it is dropped, and with it the device that will show it.
  const label = free(device) ? 'Show in this picture' : `Show on ${deviceInfo(device.model).name}`
  return { label, outline: outlineOf(device.id) }
}

const wanted = (e: DragEvent) => e.dataTransfer?.types.some((t) => t === 'Files' || t === 'text/uri-list') ?? false

/** Lets files and pictures be dropped anywhere in the window. A device under the pointer takes them directly. */
export function DropZone() {
  const [target, setTarget] = useState<Target | null>(null)

  useEffect(() => {
    // Dragging something that is already in the editor is not an import.
    let internal = false
    let frame = 0
    const leave = () => {
      cancelAnimationFrame(frame)
      frame = 0
      setTarget(null)
    }
    const over = (e: DragEvent) => {
      if (internal || e.defaultPrevented || !wanted(e)) return
      e.preventDefault()
      e.dataTransfer!.dropEffect = 'copy'
      const items = [...e.dataTransfer!.items]
      const { clientX, clientY } = e
      const tile = tileAt(e)
      frame ||= requestAnimationFrame(() => {
        frame = 0
        setTarget(describe(items, deviceAt(clientX, clientY), tile))
      })
    }
    const drop = (e: DragEvent) => {
      leave()
      if (internal || e.defaultPrevented || !wanted(e)) return
      e.preventDefault()
      const { dropShot } = tileAt(e)?.dataset ?? {}
      // Whoever drops on a shot wants to see it.
      if (dropShot && dropShot !== 'new') useEditor.getState().selectShot(dropShot)
      const target = { ...here(dropShot ? undefined : deviceAt(e.clientX, e.clientY)), fresh: dropShot === 'new' ? ('last' as const) : undefined }
      const files = [...e.dataTransfer!.files]
      const address = e.dataTransfer!.getData('text/uri-list').split('\n')[0]
      if (files.length) takeFiles(files, target)
      else if (/^https?:/.test(address)) takeAddress(address, target)
    }
    const listeners: [string, (e: DragEvent) => void][] = [
      ['dragstart', () => (internal = true)],
      ['dragend', () => (internal = false)],
      ['dragover', over],
      // Only leaving the window counts, not moving between elements inside it.
      ['dragleave', (e) => e.relatedTarget === null && leave()],
      ['drop', drop],
    ]
    for (const [type, fn] of listeners) window.addEventListener(type, fn as EventListener)
    return () => {
      leave()
      for (const [type, fn] of listeners) window.removeEventListener(type, fn as EventListener)
    }
  }, [])

  if (!target) return null
  const { label, outline } = target
  return (
    <div className={s.drop}>
      {outline && (
        <svg
          aria-hidden="true"
          width={outline.canvas.width}
          height={outline.canvas.height}
          style={{ left: outline.canvas.left, top: outline.canvas.top }}
        >
          <polygon points={outline.points} />
        </svg>
      )}
      <p>{label}</p>
    </div>
  )
}
