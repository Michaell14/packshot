import type { TextLayer } from '@packshot/core'
import { Layers2 } from 'lucide-react'
import { type RefObject, useLayoutEffect, useRef } from 'react'
import { currentLayer, currentShot, useEditor } from '@/store/store'
import { IconButton } from '@/ui'
import { NumberRow, PathColor, useValue } from '../controls'
import { FontSelect } from '../subject/FontPicker'
import { boxOf, layerNow } from './layer-box'
import { PICTURE } from './nudge'
import { useDragging } from './typing'
import s from './viewport.module.css'

/** Pixels between a text and its bar, and between the bar and the edges of the stage. */
const GAP = 12
/** The handle that turns a layer stands above it. */
const HANDLE = 28
/** Height of the tools at the foot of the stage. */
const FOOT = 58

/** What is changed most about a text, right beside it. The panel has the rest. */
export function LayerBar({ stage }: { stage: RefObject<HTMLElement | null> }) {
  const layer = useEditor(currentLayer)
  const orbiting = useEditor((x) => x.tool === 'orbit' && !x.playing)
  const dragging = useDragging((x) => x.on)
  if (layer?.type !== 'text' || !layer.visible || !orbiting || dragging) return null
  return <Bar layer={layer} stage={stage} />
}

function Bar({ layer, stage }: { layer: TextLayer; stage: RefObject<HTMLElement | null> }) {
  const bar = useRef<HTMLDivElement>(null)
  const path = `layers.${layer.id}`
  const color = useValue<string>(`${path}.color`)
  const behind = layer.depth === 'behind'
  // Wherever the words go, the bar goes too.
  useEditor((x) => (Object.keys(currentShot(x).tracks).length ? x.time : 0))
  useEditor((x) => x.project.canvas)

  useLayoutEffect(() => {
    const place = () => {
      const el = bar.current
      const picture = stage.current?.querySelector(`[${PICTURE}]`)?.getBoundingClientRect()
      const all = stage.current?.getBoundingClientRect()
      if (!el || !picture || !all) return
      const state = useEditor.getState()
      const box = boxOf(layerNow(state, layer), picture.width / picture.height)
      const middle = picture.left - all.left + box.x * picture.height
      const [top, bottom] = [-1, 1].map((side) => picture.top - all.top + (box.y + (side * box.h) / 2) * picture.height)
      const [w, h] = [el.offsetWidth, el.offsetHeight]
      const lowest = all.height - FOOT - h
      const [below, above] = [bottom + GAP, top - HANDLE - h]
      const y = below <= lowest ? below : above >= GAP ? above : lowest
      const x = Math.min(all.width - w - GAP, Math.max(GAP, middle - w / 2))
      el.style.translate = `${Math.round(x)}px ${Math.round(Math.max(GAP, y))}px`
    }
    place()
    const sizes = new ResizeObserver(place)
    sizes.observe(stage.current!)
    return () => sizes.disconnect()
  })

  return (
    <div ref={bar} className={s.layerBar} role="toolbar" aria-label="Selected text">
      <div className={s.layerFont}>
        <FontSelect layer={layer} />
      </div>
      <div className={s.layerSize}>
        <NumberRow
          path={`${path}.size`}
          label="Size"
          min={0.01}
          max={0.4}
          hardMin={0.005}
          hardMax={1}
          step={0.001}
          curve={1.6}
          reset={0.08}
        />
      </div>
      <div className={s.layerColour}>
        <PathColor path={`${path}.color`} label="Colour" value={color} along={{ [`${path}.colorChosen`]: true }} />
      </div>
      <IconButton
        label="Behind the devices"
        pressed={behind}
        onClick={() => useEditor.getState().setValue(`${path}.depth`, behind ? 'front' : 'behind')}
      >
        <Layers2 size={14} />
      </IconButton>
    </div>
  )
}
