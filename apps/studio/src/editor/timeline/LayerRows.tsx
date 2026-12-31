import {
  type Layer,
  type LayerSpan,
  type Shot,
  WAYS,
  type Way,
  layerMoveApplies,
  layerSpan,
  moveLayerSpan,
  setLayerSpan,
  wayName,
} from '@packshot/core'
import { ChevronDown } from 'lucide-react'
import { type KeyboardEvent, type PointerEvent } from 'react'
import { currentShot, useEditor } from '@/store/store'
import { Menu, type MenuEntry } from '@/ui'
import { announce } from '../announce'
import { layerTitle } from '../subject/edit'
import { seconds } from '../units'
import { select, shotStart } from './keys'
import { magnets } from './magnets'
import { rehearse } from './rehearse'
import s from './timeline.module.css'
import { PAD, ROW, type Edit, followPointer, onFrameGrid, snap, startEdit, usePps, useView } from './view'

/** When each layer is there. The keyframes that bring it in and take it away stand below, and follow. */

type Part = 'whole' | 'start' | 'end'
type Change = Partial<Pick<LayerSpan, 'from' | 'to' | 'enter' | 'leave'>>

const write = (id: string, change: Change, fps: number) => (shot: Shot) => setLayerSpan(shot, id, change, fps)

const fpsNow = () => useEditor.getState().project.canvas.fps

/** Puts what `next` makes of the shot in its place. */
const replace = (from: Shot, next: (shot: Shot) => Shot) => {
  const changed = next(from)
  return (p: { shots: Shot[] }) => {
    const i = p.shots.findIndex((x) => x.id === changed.id)
    if (i >= 0) p.shots[i] = changed
  }
}

/** How a layer comes or goes once its bar no longer begins or ends with the shot. Popping up is for those who ask for it. */
const usual = (layer: Layer): Way => (layerMoveApplies(layer, 'fade-rise') ? 'fade-rise' : 'fade')

/** The shot after a bar, or one of its ends, was moved by some seconds. */
const movedBy = (layer: Layer, part: Part, by: number, fps: number) => (shot: Shot) =>
  part === 'whole' ? moveLayerSpan(shot, layer.id, by, fps) : write(layer.id, endMovedBy(shot, layer, part, by), fps)(shot)

function endMovedBy(shot: Shot, layer: Layer, part: 'start' | 'end', by: number): Change {
  const span = layerSpan(shot, layer.id)
  const { duration } = shot
  const at = onFrameGrid((part === 'start' ? span.from : span.to) + by)
  if (part === 'start') return { from: at, ...(span.from <= 0 && span.enter === 'cut' && at > 0 && { enter: usual(layer) }) }
  // The end of a shot can lie between two frames.
  const goes = at < duration - 0.5 / fpsNow()
  return { to: at, ...(span.to >= duration && span.leave === 'cut' && goes && { leave: usual(layer) }) }
}

const timesOf = ({ from, to, away }: LayerSpan) =>
  away
    ? `${seconds(from)} to ${seconds(away.from)} and ${seconds(away.to)} to ${seconds(to)}`
    : `${seconds(from)} to ${seconds(to)}`

function WayMenu({ layer, shot, span, out, stop }: { layer: Layer; shot: Shot; span: LayerSpan; out: boolean; stop: boolean }) {
  const way = out ? span.leave : span.enter
  /** There from the first frame, or up to the last one, which is nothing to read about. */
  const none = way === 'cut' && (out ? span.to >= shot.duration : span.from <= 0)
  const plan = (id: Way): ((shot: Shot) => Shot) => write(layer.id, out ? { leave: id } : { enter: id }, fpsNow())
  const items = WAYS.filter((w) => w.id === 'cut' || w.id === 'fade' || layerMoveApplies(layer, w.id)).map(
    (w): MenuEntry => ({
      label: out ? w.leaves : w.enters,
      checked: w.id === way,
      preview: () =>
        rehearse(() => {
          const next = plan(w.id)(currentShot(useEditor.getState()))
          const { from, to, comes, goes } = layerSpan(next, layer.id)
          return out
            ? { shot: next, from: Math.max(0, to - goes - 0.4), to: Math.min(next.duration, to + 0.1) }
            : { shot: next, from: Math.max(0, from - 0.1), to: from + comes + 0.4 }
        }),
      onSelect: () => {
        select([])
        useEditor.getState().commit(replace(currentShot(useEditor.getState()), plan(w.id)))
      },
    }),
  )
  const label = `${out ? 'How it goes' : 'How it comes'}: ${wayName(way, out)}`
  return (
    <span className={s.way} data-end={out ? 'end' : 'start'}>
      <Menu
        align={out ? 'end' : 'start'}
        trigger={
          <button type="button" aria-label={label} title={label} tabIndex={stop ? 0 : -1} onPointerDown={(e) => e.stopPropagation()}>
            {!none && <span>{wayName(way, out)}</span>}
            <ChevronDown size={12} />
          </button>
        }
        items={items}
      />
    </span>
  )
}

function Bar({ layer, shot, start, stop }: { layer: Layer; shot: Shot; start: number; stop: boolean }) {
  const pps = usePps()
  const selected = useEditor((x) => x.selection.layerId === layer.id)
  const span = layerSpan(shot, layer.id)
  const title = layerTitle(layer)

  const drag = (e: PointerEvent<HTMLElement>, part: Part) => {
    e.stopPropagation()
    if (e.button !== 0) return
    const targets = magnets(shot, start, layer.id)
    const fps = fpsNow()
    let edit: Edit | null = null
    followPointer(e, {
      rolls: true,
      move: (ev, dx) => {
        if (!edit) {
          select([])
          useEditor.getState().select({ layerId: layer.id })
          edit = startEdit()
        }
        const by = dx / pps
        const edges = part === 'whole' ? [span.from + by, span.to + by] : [(part === 'start' ? span.from : span.to) + by]
        const magnet = ev.metaKey || ev.ctrlKey ? { by: 0, at: null } : snap(edges, targets)
        edit.set(replace(shot, movedBy(layer, part, by + magnet.by, fps)))
        useView.setState({ guide: magnet.at === null ? null : start + magnet.at })
      },
      end: (moved) => {
        useView.setState({ guide: null })
        edit?.end()
        if (!moved) useEditor.getState().select({ layerId: layer.id })
      },
      cancel: () => {
        useView.setState({ guide: null })
        edit?.cancel()
      },
    })
  }

  const nudge = (e: KeyboardEvent, part: Part) => {
    const arrow = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!arrow) return false
    e.preventDefault()
    e.stopPropagation()
    const fps = fpsNow()
    const next = movedBy(layer, part, (arrow * (e.shiftKey ? 10 : 1)) / fps, fps)
    select([])
    useEditor.getState().commit(replace(shot, next), { merge: `span:${layer.id}:${part}` })
    announce(timesOf(layerSpan(next(shot), layer.id)))
    return true
  }

  const edge = (part: 'start' | 'end') => (
    <div
      className={s.edge}
      data-edge={part}
      role="slider"
      tabIndex={selected ? 0 : -1}
      aria-label={part === 'start' ? `When ${title} comes` : `When ${title} goes`}
      aria-valuemin={0}
      aria-valuemax={shot.duration}
      aria-valuenow={Number((part === 'start' ? span.from : span.to).toFixed(3))}
      aria-valuetext={seconds(part === 'start' ? span.from : span.to)}
      onPointerDown={(e) => drag(e, part)}
      onKeyDown={(e) => void nudge(e, part)}
    />
  )
  return (
    <div
      className={s.span}
      data-active={selected || undefined}
      data-hidden={!layer.visible || undefined}
      style={{
        left: PAD + (start + span.from) * pps,
        width: Math.max(18, (span.to - span.from) * pps),
        ['--comes' as string]: `${span.comes * pps}px`,
        ['--goes' as string]: `${span.goes * pps}px`,
      }}
    >
      <button
        type="button"
        data-bar={layer.id}
        tabIndex={stop ? 0 : -1}
        aria-pressed={selected}
        aria-label={`${title}, ${timesOf(span)}`}
        onPointerDown={(e) => drag(e, 'whole')}
        onClick={(e) => e.detail === 0 && useEditor.getState().select({ layerId: layer.id })}
        onKeyDown={(e) => {
          if (nudge(e, 'whole')) return
          const way = { ArrowUp: -1, ArrowDown: 1 }[e.key]
          if (!way) return
          e.preventDefault()
          e.stopPropagation()
          const bars = [...(e.currentTarget.closest('[role=group]')?.querySelectorAll<HTMLElement>('[data-bar]') ?? [])]
          bars[bars.indexOf(e.currentTarget) + way]?.focus()
        }}
      />
      <WayMenu layer={layer} shot={shot} span={span} out={false} stop={selected} />
      <WayMenu layer={layer} shot={shot} span={span} out stop={selected} />
      {span.away && (
        <i
          className={s.away}
          style={{ left: (span.away.from - span.from) * pps, width: (span.away.to - span.away.from) * pps }}
          aria-hidden="true"
        />
      )}
      {edge('start')}
      {edge('end')}
    </div>
  )
}

/** A bar for each layer, from when it comes to when it goes. The one on top in the picture comes first, as in the panel. */
export function LayerRows() {
  const shot = useEditor(currentShot)
  const start = useEditor(shotStart)
  const selected = useEditor((x) => x.selection.layerId)
  const layers = [...shot.layers].reverse()
  const stop = layers.find((l) => l.id === selected)?.id ?? layers[0]?.id
  return (
    <div className={s.spans} role="group" aria-label="When layers are there">
      {layers.map((layer) => (
        <div key={layer.id} className={s.spanRow} style={{ height: ROW }}>
          <div className={s.areaHead}>
            <button
              type="button"
              className={s.labelName}
              title={layerTitle(layer)}
              aria-pressed={layer.id === selected}
              onClick={() => useEditor.getState().select({ layerId: layer.id })}
            >
              {layerTitle(layer)}
            </button>
          </div>
          <div className={s.blocks}>
            <Bar layer={layer} shot={shot} start={start} stop={layer.id === stop} />
          </div>
        </div>
      ))}
    </div>
  )
}
