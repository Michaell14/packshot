import { type FocusArea, type Shot } from '@packshot/core'
import { type KeyboardEvent, type PointerEvent, useEffect } from 'react'
import { currentShot, useEditor } from '@/store/store'
import { announce } from '../announce'
import { goToAdder } from '../keep-place'
import {
  type Block,
  beginSession,
  blocksOf,
  endSession,
  findStops,
  follow,
  openArea,
  pinned,
  reachOf,
  removeArea,
  selectArea,
  stopsOf,
  timeArea,
  useAreas,
} from '../overlays/motion'
import { seconds } from '../units'
import { shotStart } from './keys'
import { magnets } from './magnets'
import s from './timeline.module.css'
import { PAD, ROW, RULER, STRIP, followPointer, onFrameGrid, snap, usePps, useView } from './view'

/** Milliseconds a change may take to be worked out by whoever made it. */
const PATIENCE = 250

type Part = 'whole' | 'end'

const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, v))

/** Where a block goes when it, or its end, is moved by some seconds. */
function movedBy(shot: Shot, blocks: Block[], index: number, part: Part, by: number): Block {
  const block = blocks[index]
  const reach = reachOf(shot, blocks, index)
  if (part === 'end') return { ...block, to: clamp(onFrameGrid(block.to + by), reach.to) }
  const from = clamp(onFrameGrid(block.from + by), reach.from)
  return { ...block, from, to: from + block.to - block.from }
}

/**
 * The focus areas of the shot, as blocks over the time the camera rests on
 * them. Its keyframes follow from these, so they stand above them.
 */
export function AreaRow() {
  const shot = useEditor(currentShot)
  const start = useEditor(shotStart)
  const pps = usePps()
  const schedule = useAreas((x) => x.schedule)
  const selected = useAreas((x) => x.selected)
  const editing = useEditor((x) => x.tool === 'areas')
  const { areas } = shot.motion
  const stops = stopsOf(shot, schedule)
  const blocks = blocksOf(shot, schedule)

  // Opened, undone or changed elsewhere.
  useEffect(() => {
    if (stops) return
    const timer = setTimeout(() => void findStops(shot.id), PATIENCE)
    return () => clearTimeout(timer)
  }, [shot.id, shot.motion, shot.duration, stops])

  /** Blocks and areas as they are now. Null while the camera move is still being worked out. */
  const settled = () => (stops ? { before: pinned(areas, stops), blocks: blocks as Block[] } : null)

  const drag = (e: PointerEvent<HTMLElement>, area: FocusArea, index: number, part: Part) => {
    e.stopPropagation()
    if (e.button !== 0) return
    const now = settled()
    const { time } = useEditor.getState()
    const targets = magnets(shot, start)
    let begun = false
    const finish = (keep: boolean) => {
      useView.setState({ guide: null })
      if (!begun) return
      void endSession(keep)
      if (!keep) useEditor.getState().setTime(time)
    }
    followPointer(e, {
      rolls: true,
      move: (ev, dx) => {
        if (!now) return
        if (!begun) {
          begun = true
          selectArea(area.id)
          void beginSession()
          follow(area.id)
        }
        const by = dx / pps
        const edge = part === 'end' ? now.blocks[index].to : now.blocks[index].from
        const magnet = ev.metaKey || ev.ctrlKey ? { by: 0, at: null } : snap([edge + by], targets)
        const next = movedBy(shot, now.blocks, index, part, by + magnet.by)
        void timeArea(area.id, next, now.before, 'time')
        const held = part === 'end' ? next.to : next.from
        useView.setState({ guide: magnet.at !== null && Math.abs(held - magnet.at) < 0.02 ? start + magnet.at : null })
      },
      end: (moved) => {
        finish(true)
        if (!moved && part === 'whole') openArea(area.id)
      },
      cancel: () => finish(false),
    })
  }

  const nudge = (e: KeyboardEvent, area: FocusArea, index: number, part: Part) => {
    const arrow = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    const now = settled()
    if (!arrow) return false
    if (!now) return true
    const by = (arrow * (e.shiftKey ? 10 : 1)) / useEditor.getState().project.canvas.fps
    const next = movedBy(shot, now.blocks, index, part, by)
    selectArea(area.id)
    follow(area.id)
    void timeArea(area.id, next, now.before, `${part}:${area.id}`)
    if (part === 'whole') announce(`Area ${index + 1} at ${seconds(next.from)}`)
    return true
  }

  const key = (e: KeyboardEvent<HTMLElement>, area: FocusArea, index: number) => {
    const arrow = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    const go = (id?: string) =>
      (e.currentTarget.closest('[role=group]')?.querySelector(`[data-block="${id}"]`) as HTMLElement | null)?.focus()
    if (arrow && e.altKey) nudge(e, area, index, 'whole')
    else if (arrow) go(areas[index + arrow]?.id)
    else if (e.key === 'Delete' || e.key === 'Backspace') {
      const next = areas[index + 1] ?? areas[index - 1]
      if (next) go(next.id)
      else goToAdder('area', 'key')
      void removeArea(area.id)
    } else return
    e.preventDefault()
    e.stopPropagation()
  }

  /** The one block that Tab stops at. */
  const stop = areas.find((a) => a.id === selected)?.id ?? areas[0]?.id
  return (
    <div className={s.areaRow} style={{ top: RULER + STRIP, height: ROW }}>
      <div className={s.areaHead}>
        <button
          type="button"
          className={s.labelName}
          title="Show the areas on the picture"
          aria-pressed={editing}
          onClick={() => useEditor.getState().setTool(editing ? 'orbit' : 'areas')}
        >
          Focus areas
        </button>
      </div>
      <div className={s.blocks} role="group" aria-label="Focus areas">
        {areas.map((area, index) => {
          const block = blocks[index]
          if (!block) return null
          const { from, to, leaves, hurried } = block
          const name = `Area ${index + 1}, ${seconds(from)} to ${seconds(to)}`
          const why = hurried ? 'Little time to get here, so the move is a short one.' : ''
          return (
            <div
              key={area.id}
              className={s.block}
              data-active={area.id === selected || undefined}
              style={{
                left: PAD + (start + from) * pps,
                width: Math.max(18, (to - from) * pps),
                // The camera stays until the next move has to begin.
                ['--stays' as string]: `${Math.max(0, leaves - to) * pps}px`,
              }}
            >
              <button
                type="button"
                data-block={area.id}
                tabIndex={area.id === stop ? 0 : -1}
                aria-pressed={area.id === selected}
                aria-label={why ? `${name}. ${why}` : name}
                title={why || undefined}
                onPointerDown={(e) => drag(e, area, index, 'whole')}
                onClick={(e) => e.detail === 0 && openArea(area.id)}
                onKeyDown={(e) => key(e, area, index)}
              >
                <b>{index + 1}</b>
                {hurried && <span>Short move</span>}
              </button>
              <div
                className={s.edge}
                data-edge="end"
                role="slider"
                tabIndex={area.id === selected ? 0 : -1}
                aria-label={`Rest on area ${index + 1}`}
                aria-valuemin={0.1}
                aria-valuemax={shot.duration}
                aria-valuenow={Number((to - from).toFixed(3))}
                aria-valuetext={seconds(to - from)}
                onPointerDown={(e) => drag(e, area, index, 'end')}
                onKeyDown={(e) => {
                  // Delete is about the area here as well, and not about a layer that is chosen somewhere else.
                  if (!nudge(e, area, index, 'end')) return key(e, area, index)
                  e.preventDefault()
                  e.stopPropagation()
                }}
              />
            </div>
          )
        })}
      </div>
    </div>
  )
}
