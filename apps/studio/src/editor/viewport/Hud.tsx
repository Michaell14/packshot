import { Aperture, Expand, Maximize, Rotate3d, ScanEye, Shrink, SquareSplitHorizontal } from 'lucide-react'
import { type KeyboardEvent, useEffect, useRef } from 'react'
import { type Tool, useEditor, valueAt } from '@/store/store'
import { holdPointer, IconButton, Tooltip, useRove } from '@/ui'
import { millimetres, times } from '../controls'
import { useArriving } from '../templates/arriving'
import { ALONE_KEYS, showFlat, toggleAlone, useLooking } from './alone'
import { onFrame, REFINE } from './frames'
import { glide } from './gesture'
import { cameraPaths, currentView, fit } from './navigate'
import s from './viewport.module.css'

const TOOLS: { value: Tool; label: string; key: string; Icon: typeof Rotate3d }[] = [
  { value: 'orbit', label: 'Orbit', key: '1', Icon: Rotate3d },
  { value: 'focus', label: 'Set focus', key: '2', Icon: Aperture },
  { value: 'areas', label: 'Focus areas', key: '3', Icon: ScanEye },
]

/** Centres the devices and shows all of them, keeping the angle and lens. */
export function fitView() {
  const view = currentView()
  glide(cameraPaths(view), cameraPaths(fit(view)))
}

export function Hud() {
  const tool = useEditor((x) => x.tool)
  const zoom = useEditor((x) => valueAt(x, 'camera.zoom') as number)
  const lens = useEditor((x) => valueAt(x, 'camera.lens') as number)
  const alone = useLooking((x) => x.alone)
  const { setTool } = useEditor.getState()
  const rove = useRove()
  return (
    <div className={s.hud} role="toolbar" aria-label="View" {...rove}>
      {TOOLS.map(({ value, label, key, Icon }) => (
        <IconButton
          key={value}
          label={label}
          shortcut={key}
          side="top"
          pressed={tool === value}
          onClick={() => setTool(value)}
        >
          <Icon size={16} />
        </IconButton>
      ))}
      <i />
      <IconButton label="Fit to frame" shortcut="F" side="top" onClick={fitView}>
        <Maximize size={14} />
      </IconButton>
      {/* Plain text: as live regions they would talk through every drag. The panel has the same numbers as fields. */}
      <span className={s.readout} title="Zoom">
        {times(Number(zoom.toFixed(2)))}
      </span>
      <span className={s.readout} title="Lens">
        {millimetres(Math.round(lens))}
      </span>
      <RefineRing />
      <i />
      <FlatButton />
      <IconButton
        label={alone ? 'Bring everything back' : 'Only the picture'}
        shortcut={alone ? 'Esc' : ALONE_KEYS}
        side="top"
        onClick={toggleAlone}
      >
        {alone ? <Shrink size={14} /> : <Expand size={14} />}
      </IconButton>
    </div>
  )
}

/** Shows the screenshot as it came in, for as long as it is held. */
function FlatButton() {
  const flat = useLooking((x) => x.flat)
  const hold = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    e.stopPropagation()
    showFlat(e.type === 'keydown')
  }
  return (
    <IconButton
      label="Hold to see the screenshot"
      shortcut="B"
      side="top"
      data-held={flat || undefined}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        showFlat(true)
        holdPointer(e.currentTarget, e.pointerId, () => {}, () => showFlat(false))
      }}
      onKeyDown={hold}
      onKeyUp={hold}
      onBlur={() => showFlat(false)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <SquareSplitHorizontal size={14} />
    </IconButton>
  )
}

const R = 5.5
const LENGTH = 2 * Math.PI * R

/** Fills while the still image resolves to full quality. Written straight to the DOM, once per frame. */
function RefineRing() {
  const arc = useRef<SVGCircleElement>(null)
  // A template on its way has no samples to count yet, so the ring turns until it has.
  const turning = useArriving((x) => !!x.picture)
  useEffect(
    () =>
      onFrame(({ samples }) => {
        const k = samples <= 1 ? 0 : Math.min(1, samples / REFINE)
        arc.current?.setAttribute('stroke-dashoffset', String(LENGTH * (1 - k)))
        arc.current?.parentElement?.toggleAttribute('data-done', k === 1)
      }),
    [],
  )
  return (
    <Tooltip label="Image quality. Full when the picture has settled." side="top">
      <span className={s.ring} data-turning={turning || undefined} tabIndex={0} role="img" aria-label="Image quality">
        <svg width="16" height="16" viewBox="-0.5 -0.5 16 16" fill="none" strokeWidth="2">
          <circle cx="7.5" cy="7.5" r={R} stroke="var(--fill)" />
          <circle
            ref={arc}
            cx="7.5"
            cy="7.5"
            r={R}
            stroke="currentColor"
            strokeDasharray={LENGTH}
            strokeDashoffset={LENGTH}
            transform="rotate(-90 7.5 7.5)"
          />
        </svg>
      </span>
    </Tooltip>
  )
}
