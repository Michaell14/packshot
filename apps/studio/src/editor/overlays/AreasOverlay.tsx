import { type DeviceFamily, type DeviceInstance, type FocusArea, deviceInfo, screenSize } from '@packshot/core'
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { getEngine } from '@/store/engine'
import { currentShot, useEditor } from '@/store/store'
import { announce } from '../announce'
import { goToAdder } from '../keep-place'
import { followPointer } from '../timeline/view'
import { percent } from '../controls'
import { useLooking } from '../viewport/alone'
import { onPlace } from '../viewport/frames'
import { space } from '../viewport/useNavigation'
import { MotionBar } from './MotionBar'
import {
  type Rect,
  addArea,
  beginSession,
  changeArea,
  endSession,
  enterAreas,
  fitRect,
  onStage,
  removeArea,
  selectArea,
  useAreas,
  viewHolds,
} from './motion'
import s from './overlays.module.css'
import { type Plane, outline, screenOutline, screenPlane, toScreen } from './plane'

/** Corners in the order they are drawn, as fractions of an area. */
const CORNERS = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
] as const

/** Smaller than this on the picture was a click, not a drawing. */
const TINY = 8

/** Pixels an outline goes on past the edge of the picture while it fades. The style sheet has the same number. */
const FRINGE = 24

interface Draft extends Rect {
  deviceId: string
}

/** Where an area is begun. */
interface Start {
  deviceId: string
  plane: Plane
  from: number[]
}

/** How round the corners of a screen are, as shares of its width. Roughly, for a line around it. */
const ROUND: Partial<Record<DeviceFamily, number>> = { phone: 0.14, foldable: 0.05, tablet: 0.025, watch: 0.24, laptop: 0.008 }

function edgeOf(plane: Plane, device: DeviceInstance) {
  const { width, height } = screenSize(device)
  const radius = (ROUND[deviceInfo(device.model).family] ?? 0) * Math.min(width, height)
  return screenOutline(plane, radius / width, radius / height)
}

const inside = (k: number) => Math.min(1, Math.max(0, k))

/** Rectangles drawn on device screens. The camera visits them in order. */
export function AreasOverlay() {
  const shot = useEditor(currentShot)
  // An export has the picture somewhere else in time.
  const elsewhere = useEditor((x) => x.playing || x.dialog === 'export')
  const alone = useLooking((x) => x.alone)
  const selected = useAreas((x) => x.selected)
  const [draft, setDraft] = useState<Draft | null>(null)
  const root = useRef<SVGSVGElement>(null)
  const [host, setHost] = useState<Element | null>(null)
  const { areas } = shot.motion
  const missed = useAreas((x) => x.missed)

  useEffect(() => {
    setHost(root.current!.closest('main'))
    // Areas steer a camera move, and only video has one.
    useEditor.getState().setMode('video')
    const leave = enterAreas()
    return () => {
      leave()
      useAreas.setState({ selected: null, missed: false })
    }
  }, [])

  // Follows the camera frame by frame, without React.
  const place = useRef(() => {})
  const again = useRef(0)
  place.current = () => {
    const svg = root.current
    const engine = getEngine()
    if (!svg || !engine) return
    cancelAnimationFrame(again.current)
    // Lent out for a small picture or an export, which has the devices as they are at another moment.
    if (engine.busy) {
      again.current = requestAnimationFrame(() => place.current())
      return
    }
    const { width, height } = pictureOf(svg)
    const seen = onStage(useEditor.getState())
    const planes = new Map<string, Plane | null>()
    for (const el of svg.querySelectorAll<SVGGElement>('[data-screen]')) {
      const device = shot.devices.find((d) => d.id === el.dataset.screen)
      const plane = device && seen ? screenPlane(engine, device.id) : null
      el.style.display = plane ? '' : 'none'
      if (!device || !plane) continue
      planes.set(device.id, plane)
      const line = edgeOf(plane, device).map(([x, y]) => [FRINGE + x * width, FRINGE + y * height].map((v) => v.toFixed(1)).join())
      for (const shape of el.querySelectorAll('polygon')) shape.setAttribute('points', line.join(' '))
    }
    for (const el of svg.querySelectorAll<SVGGElement>('[data-area]')) {
      const id = el.dataset.area!
      const area: Draft | undefined = id === 'draft' ? (draft ?? undefined) : areas.find((a) => a.id === id)
      if (!area) continue
      if (!planes.has(area.deviceId)) planes.set(area.deviceId, seen ? screenPlane(engine, area.deviceId) : null)
      const plane = planes.get(area.deviceId)
      const corners = plane ? outline(plane, area.x, area.y, area.w, area.h) : []
      const points = corners.map(([x, y]) => [FRINGE + x * width, FRINGE + y * height])
      el.style.display = points.length > 2 ? '' : 'none'
      if (points.length < 3) continue
      const line = points.map((p) => p.map((v) => v.toFixed(1)).join()).join(' ')
      for (const shape of el.querySelectorAll('polygon')) shape.setAttribute('points', line)
      const whole = points.length === 4
      for (const dot of el.querySelectorAll<SVGElement>('[data-corner]')) {
        dot.style.display = whole ? '' : 'none'
        if (!whole) continue
        const [x, y] = points[Number(dot.dataset.corner)]
        dot.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`)
      }
    }
  }
  useLayoutEffect(() => place.current())
  useEffect(() => {
    const stop = onPlace(root.current!, () => place.current())
    return () => {
      stop()
      cancelAnimationFrame(again.current)
    }
  }, [])

  useEffect(() => {
    const svg = root.current!
    /** Position in frame fractions. */
    const at = (e: { clientX: number; clientY: number }) => {
      const { left, top, width, height } = pictureOf(svg)
      return [(e.clientX - left) / width, (e.clientY - top) / height] as const
    }

    /** The screen under the pointer, and the spot on it. */
    const under = (e: { clientX: number; clientY: number }): Start | null => {
      const engine = getEngine()
      const hit = engine?.pick(...at(e))
      const plane = hit?.uv && screenPlane(engine!, hit.deviceId)
      return plane ? { deviceId: hit.deviceId, plane, from: hit.uv! } : null
    }

    /** From a spot on a screen, or from beside one. That begins at its edge, once the pointer gets there. */
    const draw = (e: PointerEvent, on: Start | null) => {
      let start = on
      let rect: Rect | null = null
      const arrive = (ev: PointerEvent): Start | null => {
        const reached = under(ev)
        if (!reached) return null
        useEditor.getState().setPlaying(false)
        return { ...reached, from: (toScreen(reached.plane, ...at(e)) ?? reached.from).map(inside) }
      }
      const finish = (keep: boolean, moved = false) => {
        setDraft(null)
        if (rect && start && keep) void addArea(start.deviceId, rect)
        else if (!rect) selectArea(null)
        if (start || !moved) return
        useAreas.setState({ missed: true })
        announce('Start on the screen')
      }
      followPointer(press(e, svg), {
        move: (ev, dx, dy) => {
          start ??= arrive(ev)
          const to = start && toScreen(start.plane, ...at(ev))
          if (!start || !to) return
          const { deviceId, from } = start
          const [u, v] = to.map(inside)
          rect =
            Math.min(Math.abs(dx), Math.abs(dy)) < TINY
              ? null
              : {
                  x: Math.min(from[0], u),
                  y: Math.min(from[1], v),
                  w: Math.abs(u - from[0]),
                  h: Math.abs(v - from[1]),
                }
          setDraft(rect && { deviceId, ...rect })
        },
        end: (moved) => finish(true, moved),
        cancel: () => finish(false),
      })
    }

    const adjust = (e: PointerEvent, area: FocusArea, plane: Plane, corner: number | null) => {
      const from = toScreen(plane, ...at(e))
      if (!from) return
      const areasOnly = !viewHolds(useEditor.getState())
      let last: Rect | null = null
      followPointer(press(e, svg), {
        move: (ev) => {
          const to = toScreen(plane, ...at(ev))
          if (!to) return
          if (!last) void beginSession()
          last = moved(area, corner, to[0] - from[0], to[1] - from[1])
          void changeArea(area.id, last, { areasOnly, latest: 'drag' })
        },
        end: () => {
          if (!last) return
          if (areasOnly) void changeArea(area.id, last)
          void endSession()
        },
        cancel: () => last && void endSession(false),
      })
    }

    const down = (e: PointerEvent) => {
      if (e.button !== 0 || space.held) return
      const engine = getEngine()
      const state = useEditor.getState()
      if (!engine || !onStage(state)) return
      useAreas.setState({ missed: false })
      const target = e.target as Element
      const id = target.closest<SVGElement>('[data-area]')?.dataset.area
      const area = e.altKey ? undefined : currentShot(state).motion.areas.find((a) => a.id === id)
      if (area) {
        const plane = screenPlane(engine, area.deviceId)
        if (!plane) return
        e.stopPropagation()
        selectArea(area.id)
        svg.querySelector<SVGElement>(`[data-area="${area.id}"][role]`)?.focus({ preventScroll: true })
        const corner = target.closest<SVGElement>('[data-corner]')?.dataset.corner
        adjust(e, area, plane, corner === undefined || !target.closest('[data-handle]') ? null : Number(corner))
        return
      }
      const start = under(e)
      if (start) {
        e.stopPropagation()
        state.setPlaying(false)
      } else if (e.pointerType === 'touch') {
        // Fingers turn the camera from beside a screen.
        selectArea(null)
        return
      }
      draw(e, start)
    }
    // Native, so a touch that draws never reaches the camera controls underneath.
    svg.addEventListener('pointerdown', down)
    return () => svg.removeEventListener('pointerdown', down)
  }, [])

  const key = (e: KeyboardEvent, area: FocusArea) => {
    const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (dir) {
      const by = dir.map((v) => v * (e.shiftKey ? 0.05 : 0.01))
      const { x, y, w, h } = area
      const rect = fitRect(e.altKey ? { x, y, w: w + by[0], h: h + by[1] } : { x: x + by[0], y: y + by[1], w, h })
      void changeArea(area.id, rect, { latest: 'nudge' })
      announce(e.altKey ? `${percent(rect.w)} wide, ${percent(rect.h)} high` : `${percent(rect.x)} across, ${percent(rect.y)} down`)
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      // The one that takes its number is next in line.
      const other = areas[areas.indexOf(area) + 1] ?? areas[areas.indexOf(area) - 1]
      if (other) root.current?.querySelector<SVGElement>(`[data-area="${other.id}"][role]`)?.focus({ preventScroll: true })
      else goToAdder('area')
      void removeArea(area.id)
    } else return
    e.preventDefault()
    e.stopPropagation()
  }

  const nameOf = (area: FocusArea) => {
    const device = shot.devices.find((d) => d.id === area.deviceId)
    return device ? deviceInfo(device.model).name : 'missing device'
  }

  // Small areas on top of large ones, the selected one on top of all.
  const stacked = areas
    .map((area, index) => ({ area, index, size: area.id === selected ? -1 : area.w * area.h }))
    .sort((a, b) => b.size - a.size)

  return (
    <>
      <svg
        ref={root}
        className={s.areas}
        data-hidden={elsewhere || alone || undefined}
        data-drawing={draft ? '' : undefined}
        role="group"
        aria-label="Focus areas. Drag on a device screen to draw one."
      >
        {shot.devices.map(
          (d) =>
            d.visible && (
              <g key={d.id} className={s.screen} data-screen={d.id} data-missed={missed || undefined} aria-hidden="true">
                <polygon />
                <polygon />
              </g>
            ),
        )}
        {stacked.map(({ area, index }) => (
          <g
            key={area.id}
            className={s.area}
            data-area={area.id}
            data-selected={area.id === selected || undefined}
            aria-hidden="true"
          >
            <polygon className={s.shade} />
            <polygon className={s.line} />
            <g data-corner="0">
              <circle className={s.badge} r={10} />
              <text className={s.number} y={0.5}>
                {index + 1}
              </text>
            </g>
            {area.id === selected &&
              CORNERS.map((_, i) => (
                <g key={i} className={s.handle} data-corner={i} data-handle="">
                  <circle className={s.reach} r={12} />
                  {i > 0 && <circle className={s.dot} r={4.5} />}
                </g>
              ))}
          </g>
        ))}
        {/* What Tab stops at keeps its order, whatever is painted on top of what. */}
        {areas.map((area, index) => (
          <g
            key={area.id}
            className={s.stop}
            data-area={area.id}
            role="button"
            tabIndex={0}
            aria-label={`Area ${index + 1} on ${nameOf(area)}`}
            aria-description="Arrow keys move it, Alt with arrows changes its size, Delete removes it"
            onFocus={() => selectArea(area.id)}
            onKeyDown={(e) => key(e, area)}
          >
            <polygon />
          </g>
        ))}
        {draft && (
          <g className={s.area} data-area="draft" data-selected="">
            <polygon className={s.shade} />
            <polygon className={s.line} />
          </g>
        )}
      </svg>
      {host && !alone && createPortal(<MotionBar />, host)}
    </>
  )
}

/** Where the picture is on the page. The drawing over it is a little larger. */
function pictureOf(svg: SVGSVGElement) {
  const { left, top, width, height } = svg.getBoundingClientRect()
  return { left: left + FRINGE, top: top + FRINGE, width: width - 2 * FRINGE, height: height - 2 * FRINGE }
}

const press = (e: PointerEvent, el: Element) => ({
  currentTarget: el,
  clientX: e.clientX,
  clientY: e.clientY,
  pointerId: e.pointerId,
})

/** The area after dragging it, or one of its corners, by a distance on the screen. */
function moved(area: Rect, corner: number | null, du: number, dv: number): Rect {
  if (corner === null) return fitRect({ ...area, x: area.x + du, y: area.y + dv })
  const [cx, cy] = CORNERS[corner]
  const span = (from: number, size: number, end: number, by: number) => {
    const fixed = from + size * (1 - end)
    const to = Math.min(1, Math.max(0, from + size * end + by))
    return [Math.min(fixed, to), Math.abs(to - fixed)]
  }
  const [x, w] = span(area.x, area.w, cx, du)
  const [y, h] = span(area.y, area.h, cy, dv)
  return fitRect({ x, y, w, h })
}
