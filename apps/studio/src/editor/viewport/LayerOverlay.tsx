import { type Layer, evaluateShot, projector, shotFraming, standing } from '@packshot/core'
import { type PointerEvent as ReactPointerEvent, type RefObject, useEffect, useRef, useState } from 'react'
import { hull, partsOf } from '@/engine/layers/compose'
import { fontEpoch } from '@/engine/layers/fonts'
import { getEngine } from '@/store/engine'
import { currentDevice, currentLayer, currentShot, localTime, useEditor } from '@/store/store'
import { holdPointer } from '@/ui'
import { onFrame } from './frames'
import { Gesture } from './gesture'
import { type Box, type Guide, boxOf, layerAt, layerNow, snap } from './layer-box'
import { TextOnPicture } from './TextOnPicture'
import { useDragging, useTyping } from './typing'
import { space } from './useNavigation'
import s from './viewport.module.css'

const SNAP_PX = 6
const CORNERS = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const

/** Sides that can be dragged. Glass stretches every way, text wraps at the sides it does not hang from. */
function edgesOf(layer: Layer): (readonly [number, number])[] {
  if (layer.type === 'glass')
    return [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]
  if (layer.type === 'image') return []
  return [layer.align !== 'right' && ([1, 0] as const), layer.align !== 'left' && ([-1, 0] as const)].filter((x) => !!x)
}

/** Words behind a device were moved to where it leaves them free, so their place is part of their setting. */
const settingOf = (l: Layer) =>
  l.type === 'text' ? { size: l.size, width: l.width, ...(l.depth === 'behind' && { y: l.y }) } : {}

const round = (v: number) => Number(v.toFixed(5))

/** What the pointer is on: `layer:` or `device:` and its id. */
type Over = `${'layer' | 'device'}:${string}` | null

/** Follows the pointer over the picture. Fingers have nothing to hover with. */
function useOver(root: RefObject<HTMLElement | null>, on: boolean): Over {
  const [over, setOver] = useState<Over>(null)
  useEffect(() => {
    if (!on) return
    const host = root.current!.closest<HTMLElement>('[data-tool]')!
    let frame = 0
    let at = { x: 0, y: 0 }
    const look = () => {
      frame = 0
      const r = root.current!.getBoundingClientRect()
      const [x, y] = [(at.x - r.left) / r.width, (at.y - r.top) / r.height]
      const inside = x >= 0 && x <= 1 && y >= 0 && y <= 1
      setOver(inside && !host.dataset.grip && !useEditor.getState().playing ? thingAt(x, y, r.width / r.height) : null)
    }
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || e.buttons) return
      at = { x: e.clientX, y: e.clientY }
      frame ||= requestAnimationFrame(look)
    }
    const leave = () => {
      cancelAnimationFrame(frame)
      frame = 0
      setOver(null)
    }
    host.addEventListener('pointermove', move)
    host.addEventListener('pointerleave', leave)
    return () => {
      leave()
      host.removeEventListener('pointermove', move)
      host.removeEventListener('pointerleave', leave)
    }
  }, [root, on])
  return over
}

/** What a click at a point of the picture would choose, and nothing where it would choose what is chosen already. */
function thingAt(x: number, y: number, aspect: number): Over {
  const state = useEditor.getState()
  const layer = layerAt(x, y, aspect)
  if (layer) return `layer:${layer}`
  const { devices } = currentShot(state)
  if (devices.length < 2 && !state.selection.layerId) return null
  const id = getEngine()?.pick(x, y)?.deviceId
  return id && (state.selection.layerId || id !== currentDevice(state)?.id) ? `device:${id}` : null
}

/** Share of the picture from which on a layer is the ground of it. A drag there turns the camera until it is chosen. */
const GROUND = 0.5

/** Marks what is under the pointer and what is selected, with handles and alignment guides. */
export function LayerOverlay() {
  const root = useRef<HTMLDivElement>(null)
  const { width, height } = useEditor((x) => x.project.canvas)
  const orbiting = useEditor((x) => x.tool === 'orbit')
  const over = useOver(root, orbiting)
  const [what, id] = over?.split(':') ?? []
  const chosen = useEditor(currentLayer)
  const under = useEditor((x) => (what === 'layer' ? currentShot(x).layers.find((l) => l.id === id) : undefined))
  // Subscribes to the playhead only while there is something to follow.
  useEditor((x) => ((chosen || over) && Object.keys(currentShot(x).tracks).length ? x.time : 0))
  // Text changes size when its font arrives, which only the next frame reveals.
  const [, setFonts] = useState(0)
  useEffect(() => onFrame(() => setFonts(fontEpoch())), [])
  if (!orbiting) return null
  const shown = [chosen, under !== chosen && under].filter((l) => !!l)
  return (
    <div ref={root} className={s.overlay}>
      {what === 'device' && <DeviceOutline id={id} aspect={width / height} />}
      {shown.map((l) => (
        // The same element before and after a press has chosen it, so the drag goes on.
        <LayerBox key={l.id} root={root} raw={l} chosen={l === chosen} aspect={width / height} />
      ))}
    </div>
  )
}

/** The shape of a device in the picture, as far as its corners tell. */
function DeviceOutline({ id, aspect }: { id: string; aspect: number }) {
  const shot = useEditor(currentShot)
  const time = useEditor(localTime)
  const now = evaluateShot(shot, time)
  const device = standing(now).find((d) => d.id === id)
  if (!device) return null
  const project = projector(now.camera, shotFraming(now, aspect), time)
  const points = hull(partsOf(device).flatMap((part) => part.map((p): [number, number] => [project(p).x, -project(p).y])))
  const outline = points.map((p) => p.map(round).join()).join(' ')
  return (
    <svg className={s.outline} viewBox="-1 -1 2 2" preserveAspectRatio="none">
      <polygon points={outline} />
      <polygon points={outline} />
    </svg>
  )
}

interface LayerBoxProps {
  root: RefObject<HTMLDivElement | null>
  raw: Layer
  chosen: boolean
  aspect: number
}

/** A layer under the pointer or selected. Both are moved by dragging them, and a selected one has handles as well. */
function LayerBox({ root, raw, chosen: selected, aspect }: LayerBoxProps) {
  const [guides, setGuides] = useState<Guide[]>([])
  const typing = useTyping((x) => x.id === raw.id)
  const layer = layerNow(useEditor.getState(), raw)
  const box = boxOf(layer, aspect)
  const path = (field: string) => `layers.${raw.id}.${field}`

  // From here on the setting is what a hand gave to these words.
  const chosen = raw.type === 'text' && raw.fit !== null && raw.fit !== raw.text ? { ...settingOf(layer), fit: raw.text } : {}

  /** Runs one drag. `onMove` gets the pointer in frame heights and how far it has come. */
  const track = (
    e: ReactPointerEvent<HTMLElement>,
    onMove: (at: { x: number; y: number; dx: number; dy: number }, ev: PointerEvent) => Record<string, number | string>,
  ) => {
    // Right-drag, middle-drag and Space still move the camera through the layer.
    if (e.button !== 0 || space.held) return
    e.stopPropagation()
    ;(document.activeElement as HTMLElement | null)?.blur()
    const el = e.currentTarget
    const r = root.current!.getBoundingClientRect()
    const from = { x: e.clientX, y: e.clientY }
    let gesture: Gesture | null = null
    if (!selected) useEditor.getState().select({ layerId: raw.id })
    const move = (ev: PointerEvent) => {
      if (!gesture && Math.hypot(ev.clientX - from.x, ev.clientY - from.y) < 3) return
      gesture ??= new Gesture()
      useDragging.setState({ on: true })
      const at = {
        x: (ev.clientX - r.left) / r.height,
        y: (ev.clientY - r.top) / r.height,
        dx: (ev.clientX - from.x) / r.height,
        dy: (ev.clientY - from.y) / r.height,
      }
      const values = onMove(at, ev)
      gesture.set(Object.fromEntries(Object.entries(values).map(([k, v]) => [path(k), typeof v === 'number' ? round(v) : v])))
    }
    holdPointer(el, e.pointerId, move, (cancelled) => {
      if (cancelled) gesture?.cancel()
      else gesture?.end()
      useDragging.setState({ on: false })
      setGuides([])
    })
  }

  const drag = (e: ReactPointerEvent<HTMLElement>) => {
    const state = useEditor.getState()
    const others = currentShot(state)
      .layers.filter((l) => l.id !== raw.id && l.visible)
      .map((l) => boxOf(layerNow(state, l), aspect))
    const reach = SNAP_PX / root.current!.clientHeight
    track(e, ({ dx, dy }, ev) => {
      if (ev.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0
        else dx = 0
      }
      const moved: Box = { ...box, x: box.x + dx, y: box.y + dy }
      const free = ev.metaKey || ev.ctrlKey
      const { x, y, guides } = free ? { ...moved, guides: [] } : snap(moved, others, aspect, reach)
      setGuides(guides)
      return { ...(raw.depth === 'behind' && chosen), x: layer.x + (x - box.x) / aspect, y: layer.y + y - box.y }
    })
  }

  const resize = (e: ReactPointerEvent<HTMLElement>, sx: number, sy: number) => {
    const a = (-box.rotation * Math.PI) / 180
    // The anchor stays put: the middle, or the edge that aligned text hangs from.
    const hang = layer.x * aspect - box.x
    track(e, (at, ev) => {
      const dx = at.x - box.x
      const dy = at.y - box.y
      const x = dx * Math.cos(a) - dy * Math.sin(a) - hang
      const y = dx * Math.sin(a) + dy * Math.cos(a)
      const from = { x: (sx * box.w) / 2 - hang, y: (sy * box.h) / 2 }
      return { ...chosen, ...resized(layer, box, { x, y }, from, aspect, ev.shiftKey) }
    })
  }

  const rotate = (e: ReactPointerEvent<HTMLElement>) =>
    track(e, (at, ev) => {
      const angle = (Math.atan2(at.x - box.x, box.y - at.y) * 180) / Math.PI
      const step = ev.shiftKey ? 15 : 1
      const turned = Math.round(angle / step) * step
      return { rotation: Math.abs(turned) < 2 ? 0 : turned }
    })

  const handles = selected && !typing
  const ground = !selected && (box.w / aspect) * box.h > GROUND
  return (
    <>
      <div
        className={s.box}
        data-layer-box={ground ? undefined : ''}
        data-ground={ground || undefined}
        style={{
          left: `${(box.x / aspect) * 100}%`,
          top: `${box.y * 100}%`,
          width: `${(box.w / aspect) * 100}%`,
          height: `${box.h * 100}%`,
          rotate: `${box.rotation}deg`,
        }}
        onPointerDown={drag}
      >
        {typing && layer.type === 'text' && <TextOnPicture layer={layer} box={box} aspect={aspect} />}
        {handles && <span className={s.spin} data-grip="spin" onPointerDown={rotate} />}
        {handles && CORNERS.map(([x, y]) => (
          <span
            key={`${x}${y}`}
            className={s.handle}
            style={{ left: `${50 + x * 50}%`, top: `${50 + y * 50}%`, cursor: x === y ? 'nwse-resize' : 'nesw-resize' }}
            onPointerDown={(e) => resize(e, x, y)}
          />
        ))}
        {handles && edgesOf(layer).map(([x, y]) => (
          <span
            key={`${x}${y}`}
            className={s.edge}
            data-axis={x ? 'x' : 'y'}
            style={{ left: `${50 + x * 50}%`, top: `${50 + y * 50}%` }}
            onPointerDown={(e) => resize(e, x, y)}
          />
        ))}
      </div>
      {guides.map((g) => (
        <span
          key={g.axis}
          className={s.guide}
          data-axis={g.axis}
          style={g.axis === 'x' ? { left: `${(g.at / aspect) * 100}%` } : { top: `${g.at * 100}%` }}
        />
      ))}
    </>
  )
}

type Point = { x: number; y: number }

/** Shortest and longest side of a glass panel, as in the schema. */
const GLASS = [0.005, 4] as const

/** New size fields once the handle that was at `from` is dragged to `to`, both measured from the layer's anchor. */
function resized(layer: Layer, box: Box, to: Point, from: Point, aspect: number, keep: boolean): Record<string, number> {
  const along = Math.max(0.02, (to.x * from.x + to.y * from.y) / Math.max(1e-6, from.x ** 2 + from.y ** 2))
  const side = from.y === 0
  if (layer.type === 'text' && side) return { width: Math.min(2, Math.max(0.02, (box.w * along) / aspect)) }
  if (layer.type !== 'glass') return { size: Math.min(layer.type === 'text' ? 1 : 4, Math.max(0.005, layer.size * along)) }
  const [least, most] = GLASS
  if (keep) {
    // Both sides stop together, or the shape would not be kept.
    const k = Math.min(most / Math.max(box.w, box.h), Math.max(least / Math.min(box.w, box.h), along))
    return { w: box.w * k, h: box.h * k }
  }
  const within = (v: number) => Math.min(most, Math.max(least, v))
  return {
    ...(from.x && { w: within(box.w * (to.x / from.x)) }),
    ...(from.y && { h: within(box.h * (to.y / from.y)) }),
  }
}
