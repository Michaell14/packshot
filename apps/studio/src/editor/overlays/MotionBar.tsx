import { type FocusArea, MOTION_STYLES, type Recording, isTimed } from '@packshot/core'
import { Maximize, Plus, ScanSearch, SlidersHorizontal, Trash2 } from 'lucide-react'
import { type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from 'react'
import { notify } from '@/lib/notices'
import { currentShot, useEditor } from '@/store/store'
import { Button, IconButton, Popover, Scrub, type ScrubWork, Select, Toggle, useRove } from '@/ui'
import { announce } from '../announce'
import { percent, seconds } from '../controls'
import { goToAdder } from '../keep-place'
import { followPointer } from '../timeline/view'
import { lookThrough, recordingOf } from './look-through'
import {
  addArea,
  beginSession,
  changeArea,
  chosenTime,
  endSession,
  moveArea,
  previewArea,
  removeArea,
  selectArea,
  showOpening,
  spaceEvenly,
  updateMotion,
  useAreas,
  visit,
} from './motion'
import s from './overlays.module.css'

const STYLES = MOTION_STYLES.map((m) => ({ value: m.id, label: m.name }))

/** Width of a number in the order strip, gap included. */
const PITCH = 28

/** The areas in the order the camera visits them. Drag to reorder. */
function Order({ areas }: { areas: FocusArea[] }) {
  const selected = useAreas((x) => x.selected)
  const [drag, setDrag] = useState<{ id: string; dx: number; to: number } | null>(null)

  const press = (e: PointerEvent<HTMLButtonElement>, id: string, index: number) => {
    if (e.button !== 0) return
    selectArea(id)
    let to = index
    followPointer(e, {
      move: (_, dx) => {
        to = Math.min(areas.length - 1, Math.max(0, index + Math.round(dx / PITCH)))
        setDrag({ id, dx, to })
      },
      end: (moved) => {
        setDrag(null)
        if (!moved) void previewArea(id)
        else if (to !== index) void moveArea(id, to)
      },
      cancel: () => setDrag(null),
    })
  }

  const key = (e: KeyboardEvent, id: string, index: number) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (by && e.altKey) void moveArea(id, index + by)
    else if (e.key === 'Delete' || e.key === 'Backspace') {
      const chips = e.currentTarget.parentElement!.children
      const other = (chips[index + 1] ?? chips[index - 1]) as HTMLElement | undefined
      if (other) other.focus()
      else goToAdder('area')
      void removeArea(id)
    } else return
    e.preventDefault()
    e.stopPropagation()
  }

  /** Neighbours step aside for the number being dragged. */
  const shift = (id: string, index: number) => {
    if (!drag) return 0
    if (drag.id === id) return drag.dx
    const from = areas.findIndex((a) => a.id === drag.id)
    if (index > from && index <= drag.to) return -PITCH
    if (index < from && index >= drag.to) return PITCH
    return 0
  }

  return (
    <div className={s.order} role="group" aria-label="Order of areas">
      {areas.map((a, i) => (
        <button
          key={a.id}
          type="button"
          className={s.chip}
          aria-pressed={a.id === selected}
          aria-label={`Show area ${i + 1} of ${areas.length}`}
          data-moving={drag?.id === a.id || undefined}
          style={{ transform: `translateX(${shift(a.id, i)}px)` }}
          onPointerDown={(e) => press(e, a.id, i)}
          onFocus={() => selectArea(a.id)}
          onClick={(e) => {
            if (e.detail !== 0) return
            selectArea(a.id)
            void previewArea(a.id)
          }}
          onKeyDown={(e) => key(e, a.id, i)}
        >
          {i + 1}
        </button>
      ))}
    </div>
  )
}

/** One drag, or one visit to a field, is one undo step. */
function session(by: 'drag' | 'keys'): ScrubWork {
  void beginSession(by === 'drag')
  return { end: () => void endSession(), cancel: () => void endSession(false) }
}

/** How the camera moves: applies to every area of the shot. */
function MoveSettings() {
  const shot = useEditor(currentShot)
  const { style, fill, drama, pullOut } = shot.motion
  const set = (key: 'fill' | 'drama', value: number) =>
    void updateMotion(
      (x) => {
        x.motion[key] = value
      },
      { latest: key },
    )
  return (
    <div className={s.settings}>
      <Select
        label="Style"
        value={style}
        options={STYLES}
        onChange={(id) =>
          void updateMotion((x) => {
            x.motion.style = id
          })
        }
      />
      <p>{MOTION_STYLES.find((m) => m.id === style)?.description}</p>
      <Scrub
        label="Fill"
        title="How much of the frame an area takes up"
        value={fill}
        onChange={(v) => set('fill', v)}
        onBegin={session}
        min={0.2}
        max={1.2}
        hardMin={0.1}
        hardMax={1.5}
        reset={0.7}
        format={percent}
      />
      <Scrub
        label="Drama"
        title="How far the camera leans off its straight path"
        value={drama}
        onChange={(v) => set('drama', v)}
        onBegin={session}
        min={0}
        max={1}
        reset={0.5}
        format={percent}
      />
      <Toggle
        label="Pull back out at the end"
        checked={pullOut}
        onChange={(on) =>
          void updateMotion((x) => {
            x.motion.pullOut = on
          })
        }
      />
      {isTimed(shot.motion.areas) && (
        <Button wide onClick={() => void spaceEvenly()}>
          Space areas evenly
        </Button>
      )}
      <Button wide onClick={() => void updateMotion(() => {}, { length: 'fit' })}>
        Fit shot length to the move
      </Button>
      <Button wide onClick={() => void updateMotion(() => {}, { afresh: true })}>
        Plan the move again
      </Button>
    </div>
  )
}

/** Looks through a recording for what happens in it, and has the camera be there. */
function useMoments() {
  /** Share of the recording that has been looked through. Null when nobody asked for it. */
  const [looked, setLooked] = useState<number | null>(null)
  const search = useRef<AbortController | null>(null)
  useEffect(() => () => search.current?.abort(), [])
  const find = async (recording: Recording) => {
    const { signal } = (search.current = new AbortController())
    useEditor.getState().setPlaying(false)
    setLooked(0)
    announce('Looking through the recording')
    const found = await lookThrough(recording, signal, setLooked).then((x) => x.found, () => null)
    if (signal.aborted) return
    setLooked(null)
    // Whoever changed the shot meanwhile knows better.
    if (currentShot(useEditor.getState()) !== recording.shot) return
    if (found?.length) return void visit(found.map(({ still: _, ...area }) => area))
    const why = found ? 'Nothing stands out in this recording.' : 'This browser cannot look through the recording.'
    notify({ id: 'moments', text: `${why} Drag over what the camera should show.` })
  }
  return { looked, find }
}

/** The areas of a shot and how the camera visits them, floating over the preview. */
export function MotionBar() {
  const shot = useEditor(currentShot)
  const deviceId = useEditor((x) => x.selection.deviceId)
  const selected = useAreas((x) => x.selected)
  const missed = useAreas((x) => x.missed)
  const { areas, style } = shot.motion
  const area = areas.find((a) => a.id === selected)
  const at = useEditor((x) => (x.playing ? null : chosenTime(x)))
  const assets = useEditor((x) => x.project.assets)
  const recording = useMemo(
    () => (areas.length ? null : recordingOf(useEditor.getState(), shot)),
    [areas.length, shot, assets, deviceId],
  )
  const { looked, find } = useMoments()
  const rove = useRove()

  const add = () => {
    const device = shot.devices.find((d) => d.id === deviceId) ?? shot.devices[0]
    // Each new one starts a little lower, so they do not hide each other.
    if (device) void addArea(device.id, { x: 0.2, y: 0.12 + ((areas.length * 0.17) % 0.68), w: 0.6, h: 0.16 })
  }

  return (
    <div className={s.bar} role="toolbar" aria-label="Move between focus areas" {...rove}>
      {areas.length === 0 ? (
        <>
          <p className={s.hint}>
            {looked !== null
              ? `Looking through the recording, ${percent(looked)}`
              : missed
                ? 'Start on the screen'
                : at === null
                  ? 'Drag over each part of the screen the camera should visit'
                  : `Drag over what the camera should show at ${seconds(at)}`}
          </p>
          {recording && looked === null && (
            <Button onClick={() => void find(recording)}>
              <ScanSearch size={14} />
              Find the moments
            </Button>
          )}
        </>
      ) : (
        <>
          {missed && <p className={s.hint}>Start on the screen</p>}
          <Popover
            label="Camera move"
            trigger={
              <Button variant="ghost" aria-label="Camera move settings">
                <SlidersHorizontal size={14} />
                {MOTION_STYLES.find((m) => m.id === style)?.name ?? 'Style'}
              </Button>
            }
          >
            <MoveSettings />
          </Popover>
          <i />
          <IconButton label="Show opening frame" onClick={showOpening}>
            <Maximize size={14} />
          </IconButton>
          <Order areas={areas} />
        </>
      )}
      <IconButton label="Add area" data-adds="area" disabled={!shot.devices.length} onClick={add}>
        <Plus size={16} />
      </IconButton>
      {area && (
        <div className={s.one}>
          <i />
          <div className={s.rest}>
            <Scrub
              label="Rest"
              title="Seconds the camera rests on this area"
              value={area.hold}
              onChange={(hold) => void changeArea(area.id, { hold }, { length: 'grow', latest: 'rest' })}
              onBegin={session}
              min={0}
              max={5}
              hardMax={60}
              step={0.05}
              reset={1}
              format={seconds}
            />
          </div>
          <IconButton
            label="Delete area"
            onClick={() => {
              goToAdder('area')
              void removeArea(area.id)
            }}
          >
            <Trash2 size={14} />
          </IconButton>
        </div>
      )}
    </div>
  )
}
