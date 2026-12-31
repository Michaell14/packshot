import { segments, totalDuration } from '@packshot/core'
import { type PointerEvent, useEffect, useRef } from 'react'
import { getEngine } from '@/store/engine'
import { useEditor } from '@/store/store'
import { holdPointer } from '@/ui'
import { seek } from '../playback'
import { playheadKeys, usePlayheadValue } from './Ruler'
import s from './timeline.module.css'

/**
 * The whole film as one line above the tabs of a phone. With it the playhead
 * moves while any control is open, so setting two keys of a value takes one tab.
 */
export function Scrubber() {
  const shots = useEditor((x) => x.project.shots)
  const shotId = useEditor((x) => x.shotId)
  const total = totalDuration({ shots })
  const root = useRef<HTMLDivElement>(null)
  usePlayheadValue(root)

  useEffect(() => {
    const place = (time: number) => root.current?.style.setProperty('--at', String(Math.min(1, time / total)))
    place(useEditor.getState().time)
    return useEditor.subscribe((x, before) => x.time !== before.time && place(x.time))
  }, [total])

  const press = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const { left, width } = e.currentTarget.getBoundingClientRect()
    const to = (x: number) => seek(Math.min(1, Math.max(0, (x - left) / width)) * total)
    useEditor.getState().setPlaying(false)
    getEngine()?.setLive(true)
    to(e.clientX)
    holdPointer(e.currentTarget, e.pointerId, (ev) => to(ev.clientX), () => getEngine()?.setLive(false))
  }
  return (
    <div className={s.scrubber}>
      <div
        ref={root}
        role="slider"
        tabIndex={0}
        aria-label="Moment of the film"
        aria-valuemin={0}
        aria-valuemax={Number(total.toFixed(2))}
        aria-valuenow={0}
        onPointerDown={press}
        onKeyDown={(e) => playheadKeys(e, total)}
      >
        {segments(shots).map(({ shot, start, end }) => (
          <i
            key={shot.id}
            data-active={shot.id === shotId || undefined}
            style={{ left: `${(start / total) * 100}%`, right: `${(1 - end / total) * 100}%` }}
          />
        ))}
        <b />
      </div>
    </div>
  )
}
