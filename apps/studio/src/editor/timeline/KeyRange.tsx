import type { Shot } from '@packshot/core'
import type { KeyboardEvent, PointerEvent } from 'react'
import { useEditor } from '@/store/store'
import { spokenTime } from './clock'
import { pickedKeys, scaleKeys, select, selection } from './keys'
import { magnets } from './magnets'
import { type Row, pathsOf } from './names'
import s from './timeline.module.css'
import { type Edit, PAD, ROW, followPointer, snap, startEdit, usePps, useView } from './view'

/** Room between the outer keys and the handles, so that both can be picked up. */
const APART = 9

/**
 * A frame around two or more moments that are selected. Its sides pull the keys
 * apart or together, which makes a part of a move slower or faster.
 */
export function KeyRange({ rows, shot, start }: { rows: Row[]; shot: Shot; start: number }) {
  const selected = useView((v) => v.selected)
  const { scrollX, scrollY } = useView()
  const fps = useEditor((x) => x.project.canvas.fps)
  const pps = usePps()
  const picked = selected.size > 1 ? pickedKeys(shot, selected) : []
  if (!picked.length) return null
  const [from, to] = [picked[0].key.t, picked[picked.length - 1].key.t]
  if (to - from < 1 / fps / 2) return null
  const paths = new Set(picked.map((p) => p.path))
  const inside = rows.flatMap((row, i) => (pathsOf(row).some((p) => paths.has(p)) ? [i] : []))
  const [top, bottom] = [inside[0] * ROW - scrollY, (inside[inside.length - 1] + 1) * ROW - scrollY]

  /** Moves one end to a moment, away from the other or towards it. */
  const pull = (edit: Pick<Edit, 'project' | 'set'>, ids: Iterable<string>, end: 'start' | 'end', at: number) => {
    const [pivot, held] = end === 'start' ? [to, from] : [from, to]
    select(scaleKeys(edit, ids, pivot, (at - pivot) / (held - pivot)))
  }

  const drag = (e: PointerEvent<HTMLElement>, end: 'start' | 'end') => {
    e.stopPropagation()
    if (e.button !== 0) return
    const ids = selection()
    const targets = magnets(shot, start)
    let edit: Edit | null = null
    followPointer(e, {
      rolls: true,
      move: (ev, dx) => {
        edit ??= startEdit()
        const at = (end === 'start' ? from : to) + dx / pps
        const magnet = ev.metaKey || ev.ctrlKey ? { by: 0, at: null } : snap([at], targets)
        pull(edit, ids, end, at + magnet.by)
        useView.setState({ guide: magnet.at === null ? null : start + magnet.at })
      },
      end: () => {
        useView.setState({ guide: null })
        edit?.end()
      },
      cancel: () => {
        useView.setState({ guide: null })
        edit?.cancel()
        select(ids)
      },
    })
  }

  const key = (e: KeyboardEvent, end: 'start' | 'end') => {
    const arrow = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (!arrow) return
    e.preventDefault()
    e.stopPropagation()
    const { project, commit } = useEditor.getState()
    const set: Edit['set'] = (recipe) => commit(recipe, { merge: `pull:${end}` })
    pull({ project, set }, selection(), end, (end === 'start' ? from : to) + (arrow * (e.shiftKey ? 10 : 1)) / fps)
  }

  return (
    <div
      className={s.range}
      style={{ left: PAD + (start + from) * pps - scrollX - APART, width: (to - from) * pps + APART * 2, top, height: bottom - top }}
    >
      {(['start', 'end'] as const).map((end) => (
        <div
          key={end}
          className={s.pull}
          data-end={end}
          role="slider"
          tabIndex={0}
          title="Drag to make this part faster or slower"
          aria-label={end === 'start' ? 'Start of the selected keyframes' : 'End of the selected keyframes'}
          aria-valuemin={0}
          aria-valuemax={shot.duration}
          aria-valuenow={Number((end === 'start' ? from : to).toFixed(3))}
          aria-valuetext={spokenTime(end === 'start' ? from : to, fps)}
          onPointerDown={(e) => drag(e, end)}
          onKeyDown={(e) => key(e, end)}
        />
      ))}
    </div>
  )
}
