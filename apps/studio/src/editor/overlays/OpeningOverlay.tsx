import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { getEngine } from '@/store/engine'
import { currentShot, useEditor } from '@/store/store'
import { followPointer } from '../timeline/view'
import { onPlace } from '../viewport/frames'
import type { Rect } from './detail'
import { fitRect, onStage } from './motion'
import { openOn, useOpening } from './opening'
import s from './overlays.module.css'
import { outline, screenPlane, toScreen } from './plane'

/** Seconds the outline stays when nobody touches it. */
const STAYS = 12

/** What a reveal opens on, outlined on the screen for a while after it was written. Dragged elsewhere, it opens there. */
export function OpeningOverlay() {
  const opening = useOpening((x) => x.opening)
  const current = useEditor((x) => opening !== null && currentShot(x) === opening.after)
  /** Nothing goes away under the hand that is about to move it. */
  const [held, setHeld] = useState(false)
  const hidden = useEditor((x) => x.playing || x.dialog === 'export' || x.tool !== 'orbit')
  useEffect(() => {
    if (opening && !current) useOpening.setState({ opening: null })
  }, [opening, current])
  useEffect(() => {
    if (!opening || hidden || held) return
    const timer = setTimeout(() => useOpening.setState({ opening: null }), STAYS * 1000)
    return () => clearTimeout(timer)
  }, [opening, hidden, held])
  if (!opening || !current || hidden) return null
  return <Outline deviceId={opening.deviceId} rect={opening.rect} hold={setHeld} />
}

function Outline({ deviceId, rect, hold }: { deviceId: string; rect: Rect; hold: (held: boolean) => void }) {
  const root = useRef<SVGSVGElement>(null)
  const [moved, setMoved] = useState<Rect | null>(null)
  const { x, y, w, h } = moved ?? rect
  const place = useRef(() => {})
  place.current = () => {
    const [svg, engine] = [root.current, getEngine()]
    if (!svg || !engine || engine.busy) return
    const plane = onStage(useEditor.getState()) ? screenPlane(engine, deviceId) : null
    const { width, height } = svg.getBoundingClientRect()
    const points = plane ? outline(plane, x, y, w, h).map(([px, py]) => [px * width, py * height]) : []
    svg.style.display = points.length > 2 ? '' : 'none'
    if (points.length < 3) return
    const line = points.map((p) => p.map((v) => v.toFixed(1)).join()).join(' ')
    for (const shape of svg.querySelectorAll('polygon')) shape.setAttribute('points', line)
    const top = Math.min(...points.map((p) => p[1]))
    const [left, right] = [Math.min(...points.map((p) => p[0])), Math.max(...points.map((p) => p[0]))]
    svg.querySelector('text')!.setAttribute('transform', `translate(${((left + right) / 2).toFixed(1)} ${(top - 9).toFixed(1)})`)
  }
  useLayoutEffect(() => place.current())
  useEffect(() => onPlace(root.current!, () => place.current()), [])
  useEffect(() => () => hold(false), [hold])

  return (
    <svg ref={root} data-opening="" className={s.opening} aria-hidden="true">
      <g className={s.area} data-selected="">
        <polygon className={s.shade} />
        <polygon
          className={s.line}
          onPointerEnter={() => hold(true)}
          onPointerLeave={() => hold(false)}
          onPointerDown={(e) => {
            const engine = getEngine()
            const plane = engine && screenPlane(engine, deviceId)
            const box = root.current!.getBoundingClientRect()
            const at = (ev: { clientX: number; clientY: number }) =>
              plane && toScreen(plane, (ev.clientX - box.left) / box.width, (ev.clientY - box.top) / box.height)
            const from = at(e)
            if (e.button !== 0 || !from) return
            let to: Rect | null = null
            followPointer(e, {
              move: (ev) => {
                const now = at(ev)
                if (now) setMoved((to = fitRect({ ...rect, x: rect.x + now[0] - from[0], y: rect.y + now[1] - from[1] })))
              },
              end: () => {
                setMoved(null)
                if (to) openOn(to)
              },
              cancel: () => setMoved(null),
            })
          }}
        >
          <title>Drag to open somewhere else</title>
        </polygon>
        <text className={s.openingLabel}>Opens here</text>
      </g>
    </svg>
  )
}
